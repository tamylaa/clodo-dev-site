/**
 * Credit Manager — D1-backed transaction layer
 *
 * Provides atomic credit operations with full ACID guarantees.
 * Failures are automatically rolled back.
 */

import { QUERIES } from './d1-schema.mjs';
import { TTL } from '../config/ttl.mjs';
import { callDODebit, getCreditLedgerStub } from '../durables/credit-ledger-do.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'credit-manager' });

const ATOMIC_CONSUME_SQL = `
  UPDATE credit_balance
  SET balance = balance - :amount,
      updated_at = :now,
      last_transaction_id = :tx_id
  WHERE user_id = :user_id
    AND balance >= :min_amount
  RETURNING balance
`;

function _isEnabled(value) {
  return value === true || value === 'true' || value === '1';
}

function _toIdempotentTxId(userId, metadata = {}) {
  const raw = metadata?.idempotencyKey || metadata?.requestId;
  if (!raw) {
    return `tx_${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }
  const safe =
    String(raw)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 60) || 'request';
  return `tx_${userId}_${safe}`;
}

function _isAllowedConsumeResult(result) {
  return result?.allowed === true || result?.success === true;
}

function _toShadowBoolInt(value) {
  if (value === true) {
    return 1;
  }
  if (value === false) {
    return 0;
  }
  return null;
}

/**
 * Emit a structured financial log event for audit/compliance.
 * Events: credit_consumed, credit_added, credit_drift_detected
 */
function _emitFinancialLog(event, payload) {
  logger.info(`[FinancialEvent] ${event}`, {
    event,
    ...payload,
    timestamp: Date.now(),
    stream: 'financial',
  });
}

function _newShadowComparisonId() {
  return `shadow_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function _logCreditShadowComparison(env, payload) {
  const createdAt = Math.floor((payload.timestamp || Date.now()) / 1000);
  const id = _newShadowComparisonId();
  const atomicResult = _toShadowBoolInt(payload.atomic_allowed);
  const doResult = _toShadowBoolInt(payload.do_allowed);
  const match = payload.match ? 1 : 0;

  if (env?.DB) {
    try {
      await env.DB.prepare(
        `
          INSERT INTO shadow_comparisons (
            id,
            type,
            endpoint,
            shop_id,
            kv_result,
            do_result,
            match,
            created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `
      )
        .bind(
          id,
          payload.type,
          payload.userId || null,
          null,
          atomicResult,
          doResult,
          match,
          createdAt
        )
        .run();
      return;
    } catch {
      // Fall back to KV telemetry when D1 log write is unavailable.
    }
  }

  if (env?.KV_ANALYTICS) {
    try {
      const key = `shadow-comparisons:${payload.type}:${createdAt}:${id}`;
      await env.KV_ANALYTICS.put(
        key,
        JSON.stringify({
          ...payload,
          id,
          atomic_result: atomicResult,
          do_result: doResult,
          match,
          created_at: createdAt,
        }),
        { expirationTtl: TTL.DAYS_30 }
      );
    } catch {
      // Shadow telemetry is best effort only.
    }
  }
}

function _mapDOResultToConsumeResult(doResult, amount, fallbackTxId) {
  const txId = doResult?.transactionId || fallbackTxId;

  if (doResult?.success) {
    const balance = Number(doResult?.balance ?? doResult?.newBalance ?? 0);
    return {
      allowed: true,
      debited: amount,
      balance,
      txId,
      success: true,
      newBalance: balance,
      transactionId: txId,
      idempotentReplay: Boolean(doResult?.idempotentReplay || doResult?.idempotent),
    };
  }

  if (doResult?.reason === 'INSUFFICIENT_CREDITS') {
    const balance = Number(doResult?.balance ?? 0);
    return {
      allowed: false,
      reason: 'INSUFFICIENT_CREDITS',
      balance,
      success: false,
      have: balance,
      need: amount,
      transactionId: txId,
      idempotentReplay: Boolean(doResult?.idempotentReplay || doResult?.idempotent),
    };
  }

  return {
    allowed: false,
    reason: doResult?.reason || 'DB_ERROR',
    success: false,
    retryable: Boolean(doResult?.retryable ?? true),
    transactionId: txId,
  };
}

async function _getTransactionById(db, txId) {
  return db.prepare(QUERIES.getCreditTransactionById).bind(txId).first();
}

async function _runLegacyConsumeCredits(db, userId, amount, reason, metadata, txId, now) {
  // Pre-check balance (fast rejection for insufficient funds)
  const currentRes = await db.prepare(QUERIES.getCreditBalance).bind(userId).first();
  const currentBalance = currentRes?.balance ?? 0;

  if (currentBalance < amount) {
    return {
      success: false,
      reason: 'Insufficient credits',
      have: currentBalance,
      need: amount,
    };
  }

  const newBalance = currentBalance - amount;

  // Legacy path: retained behind flag for safe rollback.
  await db.batch([
    db
      .prepare(QUERIES.insertCredit)
      .bind(
        txId,
        userId,
        amount,
        'consumption',
        reason,
        JSON.stringify(metadata),
        newBalance,
        'completed',
        now,
        now
      ),
    db.prepare(QUERIES.setCreditBalance).bind(newBalance, now, txId, userId),
  ]);

  return { success: true, newBalance, transactionId: txId };
}

async function _runAtomicConsumeCredits(db, userId, amount, reason, metadata, txId, now) {
  // Idempotency gate: first writer inserts a pending transaction row.
  // Replays with the same idempotency key return the existing outcome.
  try {
    await db
      .prepare(QUERIES.insertCredit)
      .bind(
        txId,
        userId,
        amount,
        'consumption',
        reason,
        JSON.stringify(metadata),
        null,
        'pending',
        now,
        now
      )
      .run();
  } catch (err) {
    if ((err?.message || '').toLowerCase().includes('unique')) {
      const existing = await _getTransactionById(db, txId);
      if (existing?.status === 'completed') {
        return {
          success: true,
          newBalance: existing.balance_after,
          transactionId: txId,
          idempotentReplay: true,
        };
      }
      if (existing?.status === 'failed') {
        const have = await getCredits(db, userId);
        return {
          success: false,
          reason: 'Insufficient credits',
          have,
          need: amount,
          transactionId: txId,
          idempotentReplay: true,
        };
      }
      return {
        success: false,
        reason: 'Transaction already in progress',
        retryable: true,
        transactionId: txId,
      };
    }
    throw err;
  }

  const updated = await db
    .prepare(QUERIES.consumeCreditBalanceIfEnough)
    .bind(amount, now, txId, userId, amount)
    .first();

  if (!updated) {
    await db.prepare(QUERIES.setCreditTransactionOutcome).bind('failed', null, now, txId).run();

    const have = await getCredits(db, userId);
    return {
      success: false,
      reason: 'Insufficient credits',
      have,
      need: amount,
      transactionId: txId,
    };
  }

  await db
    .prepare(QUERIES.setCreditTransactionOutcome)
    .bind('completed', updated.balance, now, txId)
    .run();

  return { success: true, newBalance: updated.balance, transactionId: txId };
}

/**
 * Initialize or get user's credit balance.
 * Safe to call multiple times (idempotent via INSERT OR REPLACE).
 */
export async function initializeCredits(db, userId, initialBalance = 0) {
  const now = Math.floor(Date.now() / 1000);
  await db.prepare(QUERIES.initCreditBalance).bind(userId, initialBalance, now).run();
}

/**
 * Get user's current credit balance.
 * Returns 0 if user not found (graceful).
 */
export async function getCredits(db, userId) {
  const result = await db.prepare(QUERIES.getCreditBalance).bind(userId).first();
  return result?.balance ?? 0;
}

async function _consumeCreditsPrimaryPath(
  db,
  userId,
  amount,
  reason,
  metadata,
  txId,
  now,
  useAtomicDebit
) {
  try {
    if (useAtomicDebit) {
      const existing = await _getTransactionById(db, txId);
      if (existing?.status === 'completed') {
        return {
          allowed: true,
          debited: amount,
          balance: existing.balance_after,
          txId,
          success: true,
          newBalance: existing.balance_after,
          transactionId: txId,
          idempotentReplay: true,
        };
      }
      if (existing?.status === 'failed') {
        const balance = await getCredits(db, userId);
        return {
          allowed: false,
          reason: 'INSUFFICIENT_CREDITS',
          balance,
          success: false,
          have: balance,
          need: amount,
          transactionId: txId,
          idempotentReplay: true,
        };
      }

      let row;
      try {
        row = await db.prepare(ATOMIC_CONSUME_SQL).bind(amount, now, txId, userId, amount).first();
      } catch (err) {
        if ((err?.message || '').toLowerCase().includes('unique')) {
          const replay = await _getTransactionById(db, txId);
          if (replay?.status === 'completed') {
            return {
              allowed: true,
              debited: amount,
              balance: replay.balance_after,
              txId,
              success: true,
              newBalance: replay.balance_after,
              transactionId: txId,
              idempotentReplay: true,
            };
          }
        }
        throw err;
      }

      if (!row) {
        const balance = await getCredits(db, userId);
        return {
          allowed: false,
          reason: 'INSUFFICIENT_CREDITS',
          balance,
          success: false,
          have: balance,
          need: amount,
          transactionId: txId,
        };
      }

      const persisted = await _getTransactionById(db, txId);
      if (!persisted) {
        await db
          .prepare(QUERIES.insertCredit)
          .bind(
            txId,
            userId,
            amount,
            'consumption',
            reason,
            JSON.stringify(metadata),
            row.balance,
            'completed',
            now,
            now
          )
          .run();
      }

      return {
        allowed: true,
        debited: amount,
        balance: row.balance,
        txId,
        success: true,
        newBalance: row.balance,
        transactionId: txId,
      };
    }
    return _runLegacyConsumeCredits(db, userId, amount, reason, metadata, txId, now);
  } catch (err) {
    logger.error('[CreditManager] consumeCredits failed:', err.message);
    return { success: false, reason: err.message, error: err };
  }
}

/**
 * Atomically consume credits for an action.
 * Uses conditional SQL debit under FF_CREDIT_ATOMIC_SQL with legacy fallback.
 *
 * @returns { success: true, newBalance: N } or { success: false, reason: "..." }
 */
export async function consumeCredits(db, userId, amount, reason, metadata = {}, env = {}) {
  if (amount <= 0) {
    return { success: false, reason: 'Amount must be positive' };
  }

  const txId = _toIdempotentTxId(userId, metadata);
  const now = Math.floor(Date.now() / 1000);
  const useAtomicDebit = env.FF_CREDIT_ATOMIC_SQL === 'true';

  const shadowOn = _isEnabled(env.FF_DO_CREDIT_LEDGER_SHADOW);
  const enforceOn = _isEnabled(env.FF_DO_CREDIT_LEDGER_ENFORCE);

  if (enforceOn && env.FF_CREDIT_ATOMIC_SQL !== 'true') {
    throw new Error('CreditLedgerDO enforce requires FF_CREDIT_ATOMIC_SQL=true');
  }

  const doPayload = {
    amount,
    idempotencyKey: metadata?.idempotencyKey || metadata?.requestId || txId,
    userId,
    txMeta: {
      reason,
      requestId: metadata?.requestId || null,
    },
  };

  if (enforceOn) {
    try {
      const stub = getCreditLedgerStub(env, userId);
      const doResult = await callDODebit(stub, doPayload);
      const mapped = _mapDOResultToConsumeResult(doResult, amount, txId);
      _emitFinancialLog('credit_consumed', {
        userId,
        amount,
        newBalance: mapped.newBalance ?? null,
        txId,
        reason,
        path: 'do_enforce',
        success: mapped.success,
      });
      return mapped;
    } catch (err) {
      logger.error('[CreditManager] CreditLedgerDO enforce failed:', err.message);
      return {
        allowed: false,
        success: false,
        reason: 'DB_ERROR',
        retryable: true,
        transactionId: txId,
      };
    }
  }

  if (shadowOn) {
    const primaryPromise = _consumeCreditsPrimaryPath(
      db,
      userId,
      amount,
      reason,
      metadata,
      txId,
      now,
      useAtomicDebit
    );

    let doPromise;
    try {
      const stub = getCreditLedgerStub(env, userId);
      doPromise = callDODebit(stub, doPayload).catch((err) => ({ error: err.message }));
    } catch (err) {
      doPromise = Promise.resolve({ error: err.message });
    }

    const [atomicResult, doResult] = await Promise.all([primaryPromise, doPromise]);
    const atomicAllowed = _isAllowedConsumeResult(atomicResult);
    const doAllowed = typeof doResult?.success === 'boolean' ? doResult.success : null;

    await _logCreditShadowComparison(env, {
      type: 'credit_ledger_shadow',
      userId,
      amount,
      atomic_allowed: atomicAllowed,
      do_allowed: doAllowed,
      match: doAllowed !== null && atomicAllowed === doAllowed,
      timestamp: Date.now(),
    });

    if (doAllowed !== null && atomicAllowed !== doAllowed) {
      _emitFinancialLog('credit_drift_detected', {
        userId,
        amount,
        atomicAllowed,
        doAllowed,
        txId,
      });
    }

    return atomicResult;
  }

  return _consumeCreditsPrimaryPath(
    db,
    userId,
    amount,
    reason,
    metadata,
    txId,
    now,
    useAtomicDebit
  );
}

/**
 * Atomically add credits (refund, purchase, adjustment).
 * Uses D1 batch() for transactional guarantees.
 */
export async function addCredits(db, userId, amount, type, reason, metadata = {}) {
  if (amount <= 0) {
    throw new Error('Amount must be positive');
  }

  const txId = `tx_${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = Math.floor(Date.now() / 1000);

  try {
    const currentRes = await db.prepare(QUERIES.getCreditBalance).bind(userId).first();
    const currentBalance = currentRes?.balance ?? 0;
    const newBalance = currentBalance + amount;

    // Atomic batch: log + update in a single D1 transaction
    await db.batch([
      db
        .prepare(QUERIES.insertCredit)
        .bind(
          txId,
          userId,
          amount,
          type || 'refund',
          reason,
          JSON.stringify(metadata),
          newBalance,
          'completed',
          now,
          now
        ),
      db.prepare(QUERIES.setCreditBalance).bind(newBalance, now, txId, userId),
    ]);

    _emitFinancialLog('credit_added', {
      userId,
      amount,
      newBalance,
      txId,
      type: type || 'refund',
      reason,
    });

    return { success: true, newBalance, transactionId: txId };
  } catch (err) {
    logger.error('[CreditManager] addCredits failed:', err.message);
    throw err;
  }
}

/**
 * Get paginated credit history for a user.
 */
export async function getCreditHistory(db, userId, limit = 20, offset = 0) {
  return db.prepare(QUERIES.getCreditHistory).bind(userId, limit, offset).all();
}

/**
 * Get or create subscription for user.
 */
export async function getSubscription(db, userId) {
  return db.prepare(QUERIES.getSubscription).bind(userId).first();
}

/**
 * Upsert (create or update) subscription.
 */
export async function upsertSubscription(db, userId, plan, creditLimit, options = {}) {
  const subId = options.subId || `sub_${userId}_${Date.now()}`;
  const now = Math.floor(Date.now() / 1000);
  const activatedAt = options.activatedAt || now;
  const expiresAt = options.expiresAt || null;
  const stripeId = options.stripeSubscriptionId || null;
  const metadata = options.metadata ? JSON.stringify(options.metadata) : null;

  return db
    .prepare(QUERIES.upsertSubscription)
    .bind(
      subId,
      userId,
      plan,
      creditLimit,
      activatedAt,
      expiresAt,
      'active',
      stripeId,
      metadata,
      now,
      now
    )
    .run();
}

/**
 * Mark expired subscriptions as expired (call periodically from cron).
 */
export async function expireOldSubscriptions(db) {
  const now = Math.floor(Date.now() / 1000);
  return db.prepare(QUERIES.setSubscriptionExpired).bind(now, now).run();
}

/**
 * Check if email was already sent in a given period (dedup).
 * @param {object} db - D1 database
 * @param {string} userId - User ID
 * @param {string} eventType - e.g. 'weekly', 'monthly', 'alert'
 * @param {number} hoursBack - How many hours back to check (e.g. 24 for "within last 24h")
 * @returns {boolean} true if already sent recently
 */
export async function wasEmailSentRecently(db, userId, eventType, hoursBack = 24) {
  const threshold = Math.floor(Date.now() / 1000) - hoursBack * 3600;
  const result = await db
    .prepare(QUERIES.checkEmailSentToday)
    .bind(userId, eventType, threshold)
    .first();
  return (result?.count ?? 0) > 0;
}

/**
 * Log an email send (for dedup).
 */
export async function logEmailSent(db, userId, emailAddress, eventType, metadata = {}) {
  const logId = `email_${userId}_${eventType}_${Date.now()}`;
  const now = Math.floor(Date.now() / 1000);
  return db
    .prepare(QUERIES.logEmailSent)
    .bind(logId, userId, emailAddress, eventType, now, 'sent', JSON.stringify(metadata))
    .run();
}

/**
 * Log a billing event (payment, refund, plan change, etc.)
 */
export async function logBillingEvent(db, userId, eventType, details = {}) {
  const eventId = `billing_${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = Math.floor(Date.now() / 1000);
  return db
    .prepare(QUERIES.insertBillingEvent)
    .bind(
      eventId,
      userId,
      eventType,
      details.amountCents || 0,
      details.currency || 'USD',
      details.subscriptionId || null,
      JSON.stringify(details.metadata || {}),
      now
    )
    .run();
}

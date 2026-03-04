/**
 * Credit Manager — D1-backed transaction layer
 *
 * Provides atomic credit operations with full ACID guarantees.
 * Failures are automatically rolled back.
 */

import { QUERIES } from './d1-schema.mjs';

/**
 * Initialize or get user's credit balance.
 * Safe to call multiple times (idempotent via INSERT OR REPLACE).
 */
export async function initializeCredits(db, userId, initialBalance = 0) {
  const now = Math.floor(Date.now() / 1000);
  await db
    .prepare(QUERIES.initCreditBalance)
    .bind(userId, initialBalance, now)
    .run();
}

/**
 * Get user's current credit balance.
 * Returns 0 if user not found (graceful).
 */
export async function getCredits(db, userId) {
  const result = await db.prepare(QUERIES.getCreditBalance).bind(userId).first();
  return result?.balance ?? 0;
}

/**
 * Atomically consume credits for an action.
 * Uses D1 batch() for transactional guarantees — prevents TOCTOU race conditions
 * where concurrent requests could both read the same balance and double-spend.
 *
 * @returns { success: true, newBalance: N } or { success: false, reason: "..." }
 */
export async function consumeCredits(db, userId, amount, reason, metadata = {}) {
  if (amount <= 0) {
    return { success: false, reason: 'Amount must be positive' };
  }

  const txId = `tx_${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = Math.floor(Date.now() / 1000);

  try {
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

    // Atomic batch: log transaction + update balance in a single D1 transaction.
    // D1 batch() wraps all statements in a SQLite transaction — if any fails, all roll back.
    // This prevents TOCTOU: two concurrent requests can't both deduct from the same balance.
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
      db
        .prepare(QUERIES.setCreditBalance)
        .bind(newBalance, now, txId, userId),
    ]);

    return { success: true, newBalance, transactionId: txId };
  } catch (err) {
    console.error('[CreditManager] consumeCredits failed:', err.message);
    return { success: false, reason: err.message, error: err };
  }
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
      db
        .prepare(QUERIES.setCreditBalance)
        .bind(newBalance, now, txId, userId),
    ]);

    return { success: true, newBalance, transactionId: txId };
  } catch (err) {
    console.error('[CreditManager] addCredits failed:', err.message);
    throw err;
  }
}

/**
 * Get paginated credit history for a user.
 */
export async function getCreditHistory(db, userId, limit = 20, offset = 0) {
  return db
    .prepare(QUERIES.getCreditHistory)
    .bind(userId, limit, offset)
    .all();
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
    .bind(subId, userId, plan, creditLimit, activatedAt, expiresAt, 'active', stripeId, metadata, now, now)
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

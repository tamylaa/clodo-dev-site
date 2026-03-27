/**
 * Durable Object: CreditLedgerDO
 *
 * Serializes credit mutations per user while keeping D1 as the source of truth.
 */

import { QUERIES } from '../database/d1-schema.mjs';

const IDEM_TTL_SECONDS = 24 * 60 * 60;

const ATOMIC_DEBIT_SQL = `
  UPDATE credit_balance
  SET balance = balance - ?,
      updated_at = ?,
      last_transaction_id = ?
  WHERE user_id = ?
    AND balance >= ?
  RETURNING balance
`;

const ATOMIC_CREDIT_SQL = `
  UPDATE credit_balance
  SET balance = balance + ?,
      updated_at = ?,
      last_transaction_id = ?
  WHERE user_id = ?
  RETURNING balance
`;

const COUNT_HISTORY_SQL = `
  SELECT COUNT(*) AS total
  FROM credits
  WHERE user_id = ?
`;

function _toSafePositiveInt(value, fallback = 1) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) {
        return fallback;
    }
    return Math.floor(num);
}

function _sanitizeUserId(userId) {
    return String(userId || '').trim();
}

function _sanitizeIdempotencyKey(idempotencyKey) {
    const raw = String(idempotencyKey || '').trim();
    if (!raw) {
        return '';
    }
    const safe = raw.replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 80);
    return safe || '';
}

function _buildLedgerTxId(userId, idempotencyKey, epochSeconds = Math.floor(Date.now() / 1000)) {
    const safeUser = _sanitizeUserId(userId).replace(/[^a-zA-Z0-9@._-]/g, '').slice(0, 60) || 'unknown';
    const safeIdem = _sanitizeIdempotencyKey(idempotencyKey);
    if (safeIdem) {
        const bucket = Math.floor(Number(epochSeconds) / IDEM_TTL_SECONDS);
        return `tx_${safeUser}_${safeIdem}_${bucket}`;
    }
    return `tx_${safeUser}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function _normalizeCreditType(rawType) {
    const safeType = String(rawType || '').trim();
    if (safeType === 'purchase' || safeType === 'refund' || safeType === 'adjustment' || safeType === 'trial_bonus') {
        return safeType;
    }
    return 'adjustment';
}

async function _readCachedIdempotentResult(state, key) {
    if (!key) {
        return null;
    }
    try {
        const cached = await state.storage.get(`idem:${key}`);
        return cached || null;
    } catch {
        return null;
    }
}

async function _writeCachedIdempotentResult(state, key, result) {
    if (!key) {
        return;
    }
    await state.storage.put(`idem:${key}`, result, { expirationTtl: IDEM_TTL_SECONDS });
}

export function getCreditLedgerStub(env, userId) {
    if (!env?.CREDIT_LEDGER) {
        throw new Error('CREDIT_LEDGER binding is missing');
    }
    const id = env.CREDIT_LEDGER.idFromName(`credit:${userId}`);
    return env.CREDIT_LEDGER.get(id);
}

export async function callDODebit(stub, payload) {
    const response = await stub.fetch('https://credit-ledger/debit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const message = data?.reason || `CreditLedgerDO debit failed (${response.status})`;
        throw new Error(message);
    }

    return data;
}

export class CreditLedgerDO {
    constructor(state, env) {
        this.state = state;
        this.env = env;
    }

    async fetch(request) {
        const url = new URL(request.url);
        const action = url.pathname.slice(1);
        const body = await request.json().catch(() => ({}));

        if (action === 'debit') {
            return Response.json(await this.debit(body));
        }
        if (action === 'credit') {
            return Response.json(await this.credit(body));
        }
        if (action === 'balance') {
            return Response.json(await this.getBalance(body));
        }
        if (action === 'history') {
            return Response.json(await this.getHistory(body));
        }

        return new Response('Not found', { status: 404 });
    }

    async debit({ amount, idempotencyKey, userId, txMeta }) {
        const db = this.env?.DB;
        const safeUserId = _sanitizeUserId(userId);
        const safeAmount = _toSafePositiveInt(amount, 0);
        const safeIdempotencyKey = _sanitizeIdempotencyKey(idempotencyKey || txMeta?.idempotencyKey || txMeta?.requestId);

        if (!db || !safeUserId || safeAmount <= 0) {
            return { success: false, reason: 'DB_ERROR', retryable: true };
        }

        const cached = await _readCachedIdempotentResult(this.state, safeIdempotencyKey);
        if (cached) {
            return {
                ...cached,
                idempotent: true,
                idempotentReplay: true,
            };
        }

        const now = Math.floor(Date.now() / 1000);
        const txId = _buildLedgerTxId(safeUserId, safeIdempotencyKey, now);

        try {
            const existing = await db.prepare(QUERIES.getCreditTransactionById).bind(txId).first();
            if (existing?.status === 'completed') {
                const replay = {
                    success: true,
                    balance: Number(existing.balance_after ?? 0),
                    debited: safeAmount,
                    transactionId: txId,
                };
                await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, replay);
                return {
                    ...replay,
                    idempotent: true,
                    idempotentReplay: true,
                };
            }
            if (existing?.status === 'failed') {
                const current = await db.prepare(QUERIES.getCreditBalance).bind(safeUserId).first();
                const balance = Number(current?.balance ?? 0);
                const replay = {
                    success: false,
                    reason: 'INSUFFICIENT_CREDITS',
                    balance,
                    requested: safeAmount,
                    transactionId: txId,
                };
                await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, replay);
                return {
                    ...replay,
                    idempotent: true,
                    idempotentReplay: true,
                };
            }

            await db.prepare(QUERIES.initCreditBalance).bind(safeUserId, 0, now).run();

            const currentBalanceRow = await db.prepare(QUERIES.getCreditBalance).bind(safeUserId).first();
            const currentBalance = Number(currentBalanceRow?.balance ?? 0);
            if (currentBalance < safeAmount) {
                const insufficient = {
                    success: false,
                    reason: 'INSUFFICIENT_CREDITS',
                    balance: currentBalance,
                    requested: safeAmount,
                    transactionId: txId,
                };
                await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, insufficient);
                return insufficient;
            }

            try {
                await db
                    .prepare(QUERIES.insertCredit)
                    .bind(
                        txId,
                        safeUserId,
                        safeAmount,
                        'consumption',
                        txMeta?.reason || 'consumption',
                        JSON.stringify({ ...(txMeta || {}), idempotencyKey: safeIdempotencyKey }),
                        null,
                        'pending',
                        now,
                        now
                    )
                    .run();
            } catch (err) {
                if ((err?.message || '').toLowerCase().includes('unique')) {
                    const replay = await db.prepare(QUERIES.getCreditTransactionById).bind(txId).first();
                    if (replay?.status === 'completed') {
                        const result = {
                            success: true,
                            balance: Number(replay.balance_after ?? 0),
                            debited: safeAmount,
                            transactionId: txId,
                        };
                        await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, result);
                        return {
                            ...result,
                            idempotent: true,
                            idempotentReplay: true,
                        };
                    }
                }
                throw err;
            }

            const updated = await db
                .prepare(ATOMIC_DEBIT_SQL)
                .bind(safeAmount, now, txId, safeUserId, safeAmount)
                .first();

            if (!updated) {
                await db
                    .prepare(QUERIES.setCreditTransactionOutcome)
                    .bind('failed', null, now, txId)
                    .run();

                const balanceRow = await db.prepare(QUERIES.getCreditBalance).bind(safeUserId).first();
                const insufficient = {
                    success: false,
                    reason: 'INSUFFICIENT_CREDITS',
                    balance: Number(balanceRow?.balance ?? 0),
                    requested: safeAmount,
                    transactionId: txId,
                };
                await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, insufficient);
                return insufficient;
            }

            await db
                .prepare(QUERIES.setCreditTransactionOutcome)
                .bind('completed', Number(updated.balance), now, txId)
                .run();

            const result = {
                success: true,
                balance: Number(updated.balance),
                debited: safeAmount,
                transactionId: txId,
            };
            await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, result);
            return result;
        } catch {
            return { success: false, reason: 'DB_ERROR', retryable: true };
        }
    }

    async credit({ amount, reason, idempotencyKey, userId, txMeta }) {
        const db = this.env?.DB;
        const safeUserId = _sanitizeUserId(userId);
        const safeAmount = _toSafePositiveInt(amount, 0);
        const safeIdempotencyKey = _sanitizeIdempotencyKey(idempotencyKey || txMeta?.idempotencyKey || txMeta?.requestId);

        if (!db || !safeUserId || safeAmount <= 0) {
            return { success: false, reason: 'DB_ERROR', retryable: true };
        }

        const cached = await _readCachedIdempotentResult(this.state, safeIdempotencyKey);
        if (cached) {
            return {
                ...cached,
                idempotent: true,
                idempotentReplay: true,
            };
        }

        const now = Math.floor(Date.now() / 1000);
        const txId = _buildLedgerTxId(safeUserId, safeIdempotencyKey, now);

        try {
            const existing = await db.prepare(QUERIES.getCreditTransactionById).bind(txId).first();
            if (existing?.status === 'completed') {
                const replay = {
                    success: true,
                    balance: Number(existing.balance_after ?? 0),
                    credited: safeAmount,
                    transactionId: txId,
                };
                await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, replay);
                return {
                    ...replay,
                    idempotent: true,
                    idempotentReplay: true,
                };
            }

            await db.prepare(QUERIES.initCreditBalance).bind(safeUserId, 0, now).run();

            const updated = await db
                .prepare(ATOMIC_CREDIT_SQL)
                .bind(safeAmount, now, txId, safeUserId)
                .first();

            if (!updated) {
                return { success: false, reason: 'DB_ERROR', retryable: true };
            }

            await db
                .prepare(QUERIES.insertCredit)
                .bind(
                    txId,
                    safeUserId,
                    safeAmount,
                    _normalizeCreditType(txMeta?.type),
                    reason || txMeta?.reason || 'credit',
                    JSON.stringify({ ...(txMeta || {}), idempotencyKey: safeIdempotencyKey }),
                    Number(updated.balance),
                    'completed',
                    now,
                    now
                )
                .run();

            const result = {
                success: true,
                balance: Number(updated.balance),
                credited: safeAmount,
                transactionId: txId,
            };
            await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, result);
            return result;
        } catch (err) {
            if ((err?.message || '').toLowerCase().includes('unique')) {
                const replay = await db.prepare(QUERIES.getCreditTransactionById).bind(txId).first();
                if (replay?.status === 'completed') {
                    const result = {
                        success: true,
                        balance: Number(replay.balance_after ?? 0),
                        credited: safeAmount,
                        transactionId: txId,
                        idempotent: true,
                        idempotentReplay: true,
                    };
                    await _writeCachedIdempotentResult(this.state, safeIdempotencyKey, result);
                    return result;
                }
            }
            return { success: false, reason: 'DB_ERROR', retryable: true };
        }
    }

    async getBalance({ userId } = {}) {
        const db = this.env?.DB;
        const safeUserId = _sanitizeUserId(userId);

        if (!db || !safeUserId) {
            return { balance: 0, userId: safeUserId || null, lastUpdated: null };
        }

        const row = await db
            .prepare('SELECT balance, updated_at FROM credit_balance WHERE user_id = ?')
            .bind(safeUserId)
            .first();

        return {
            balance: Number(row?.balance ?? 0),
            userId: safeUserId,
            lastUpdated: row?.updated_at ?? null,
        };
    }

    async getHistory({ userId, limit = 20, offset = 0 } = {}) {
        const db = this.env?.DB;
        const safeUserId = _sanitizeUserId(userId);

        if (!db || !safeUserId) {
            return { entries: [], total: 0 };
        }

        const safeLimit = Math.min(100, Math.max(1, _toSafePositiveInt(limit, 20)));
        const safeOffset = Math.max(0, Number(offset) || 0);

        const [entriesResult, totalRow] = await Promise.all([
            db.prepare(QUERIES.getCreditHistory).bind(safeUserId, safeLimit, safeOffset).all(),
            db.prepare(COUNT_HISTORY_SQL).bind(safeUserId).first(),
        ]);

        return {
            entries: entriesResult?.results || [],
            total: Number(totalRow?.total ?? 0),
        };
    }
}

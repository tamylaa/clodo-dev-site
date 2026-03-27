/**
 * Tests — D1 Credit Manager
 *
 * Unit tests for atomic credit operations with D1.
 * Mocks D1 database behavior.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  initializeCredits,
  getCredits,
  consumeCredits,
  addCredits,
  getCreditHistory,
  getSubscription,
  upsertSubscription,
  wasEmailSentRecently,
  logEmailSent,
} from '../../src/database/credit-manager.mjs';

// ─────────────────────────────────────────────────────────────────
// Mock D1 Database
// ─────────────────────────────────────────────────────────────────

function createMockDB() {
  const data = {
    credit_balance: new Map(),
    credits: [],
    subscriptions: new Map(),
    email_log: [],
  };

  return {
    prepare: vi.fn((sql) => {
      return {
        bind: vi.fn((...args) => {
          return {
            run: vi.fn(async () => {
              // Simulate INSERT
              if (sql.includes('credit_balance') && sql.includes('INSERT')) {
                const [userId, balance, updatedAt] = args;
                // INSERT OR IGNORE: only insert if not already present
                if (!data.credit_balance.has(userId)) {
                  data.credit_balance.set(userId, { balance, updatedAt });
                }
                return { success: true };
              }
              if (sql.includes('INSERT INTO credits')) {
                const [id, userId, amount, type, reason, metadata, balanceAfter, status, createdAt, updatedAt] = args;
                if (data.credits.find((c) => c.id === id)) {
                  throw new Error('UNIQUE constraint failed: credits.id');
                }
                data.credits.push({
                  id,
                  userId,
                  amount,
                  type,
                  reason,
                  metadata,
                  balanceAfter,
                  status,
                  createdAt,
                  updatedAt,
                });
                return { success: true };
              }
              if (sql.includes('UPDATE credit_balance')) {
                const [balance, updatedAt, txId, userId] = args;
                data.credit_balance.set(userId, { balance, updatedAt, txId });
                return { success: true };
              }
              if (sql.includes('UPDATE credits') && sql.includes('SET status')) {
                const [status, balanceAfter, updatedAt, id] = args;
                const tx = data.credits.find((c) => c.id === id);
                if (tx) {
                  tx.status = status;
                  tx.balanceAfter = balanceAfter;
                  tx.updatedAt = updatedAt;
                }
                return { success: true };
              }
              if (sql.includes('INSERT OR REPLACE INTO subscriptions')) {
                const [id, userId, plan, creditLimit, activatedAt, expiresAt, status, stripeId, metadata, createdAt, updatedAt] = args;
                data.subscriptions.set(userId, {
                  id,
                  userId,
                  plan,
                  creditLimit,
                  activatedAt,
                  expiresAt,
                  status,
                  stripeId,
                  metadata,
                  createdAt,
                  updatedAt,
                });
                return { success: true };
              }
              if (sql.includes('INSERT INTO email_log')) {
                const [id, userId, email, eventType, sentAt, status, metadata] = args;
                data.email_log.push({ id, userId, email, eventType, sentAt, status, metadata });
                return { success: true };
              }
              return { success: true };
            }),
            first: vi.fn(async () => {
              // Simulate SELECT ... LIMIT 1
              if (sql.includes('FROM credits') && sql.includes('WHERE id = ?')) {
                const [id] = args;
                const tx = data.credits.find((c) => c.id === id);
                if (!tx) { return null; }
                return {
                  id: tx.id,
                  user_id: tx.userId,
                  amount: tx.amount,
                  type: tx.type,
                  reason: tx.reason,
                  metadata: tx.metadata,
                  balance_after: tx.balanceAfter,
                  status: tx.status,
                  created_at: tx.createdAt,
                  updated_at: tx.updatedAt,
                };
              }
              if (sql.includes('SELECT balance FROM credit_balance')) {
                const [userId] = args;
                const record = data.credit_balance.get(userId);
                return record || null;
              }
              if (sql.includes('SET balance = balance -') && sql.includes('RETURNING balance')) {
                const [amount, updatedAt, txId, userId, minBalance] = args;
                const record = data.credit_balance.get(userId);
                if (!record || record.balance < minBalance) {
                  return null;
                }
                const next = record.balance - amount;
                data.credit_balance.set(userId, { balance: next, updatedAt, txId });
                return { balance: next };
              }
              if (sql.includes('SELECT id, plan')) {
                const [userId] = args;
                return data.subscriptions.get(userId) || null;
              }
              if (sql.includes('SELECT COUNT')) {
                const [userId, eventType, threshold] = args;
                const count = data.email_log.filter(
                  (e) => e.userId === userId && e.eventType === eventType && e.sentAt > threshold
                ).length;
                return { count };
              }
              return null;
            }),
            all: vi.fn(async () => {
              // Simulate SELECT ... with pagination
              if (sql.includes('SELECT COUNT')) {
                const [userId, eventType, threshold] = args;
                const count = data.email_log.filter(
                  (e) => e.userId === userId && e.eventType === eventType && e.sentAt > threshold
                ).length;
                return [{ count }];
              }
              if (sql.includes('SELECT id, amount, type')) {
                const [userId, limit, offset] = args;
                return data.credits
                  .filter((c) => c.userId === userId)
                  .reverse()
                  .slice(offset, offset + limit);
              }
              return [];
            }),
          };
        }),
      };
    }),
    _data: data, // Expose for inspection
    // D1 batch() executes all statements in a single transaction
    batch: vi.fn(async (stmts) => {
      const results = [];
      for (const stmt of stmts) {
        results.push(await stmt.run());
      }
      return results;
    }),
  };
}

// ─────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────

describe('D1 Credit Manager', () => {
  let db;

  beforeEach(() => {
    db = createMockDB();
  });

  describe('initializeCredits', () => {
    it('should initialize user credits', async () => {
      await initializeCredits(db, 'user@test.com', 100);
      // Verify that the DB was called with the right values
      expect(db.prepare).toHaveBeenCalled();
      // The actual check: fetch through getCredits to verify it was stored
      const balance = await getCredits(db, 'user@test.com');
      expect(balance).toBe(100);
    });

    it('should default to 0 credits', async () => {
      await initializeCredits(db, 'user2@test.com');
      // Verify through getCredits
      const balance = await getCredits(db, 'user2@test.com');
      expect(balance).toBe(0);
    });
  });

  describe('getCredits', () => {
    it('should retrieve user balance', async () => {
      db._data.credit_balance.set('user@test.com', { balance: 50 });
      const balance = await getCredits(db, 'user@test.com');
      expect(balance).toBe(50);
    });

    it('should return 0 for unknown user', async () => {
      const balance = await getCredits(db, 'unknown@test.com');
      expect(balance).toBe(0);
    });
  });

  describe('consumeCredits', () => {
    beforeEach(() => {
      db._data.credit_balance.set('user@test.com', { balance: 100 });
    });

    it('should consume credits successfully', async () => {
      const result = await consumeCredits(db, 'user@test.com', 30, 'API call');
      expect(result.success).toBe(true);
      expect(result.newBalance).toBe(70);
      expect(result.transactionId).toBeDefined();
    });

    it('should reject if insufficient balance', async () => {
      const result = await consumeCredits(db, 'user@test.com', 200, 'API call');
      expect(result.success).toBe(false);
      expect(result.reason).toContain('Insufficient');
      expect(result.have).toBe(100);
      expect(result.need).toBe(200);
    });

    it('should reject if amount is not positive', async () => {
      const result = await consumeCredits(db, 'user@test.com', 0, 'API call');
      expect(result.success).toBe(false);
      expect(result.reason).toContain('positive');
    });

    it('should log transaction in credits table', async () => {
      await consumeCredits(db, 'user@test.com', 30, 'API call');
      const tx = db._data.credits[0];
      expect(tx).toEqual(
        expect.objectContaining({
          userId: 'user@test.com',
          amount: 30,
          type: 'consumption',
          reason: 'API call',
          balanceAfter: 70,
          status: 'completed',
        })
      );
    });

    it('should support atomic debit mode via metadata flag', async () => {
      const result = await consumeCredits(
        db,
        'user@test.com',
        20,
        'API call',
        {},
        { FF_CREDIT_ATOMIC_SQL: 'true' }
      );

      expect(result.success).toBe(true);
      expect(result.newBalance).toBe(80);
      expect(db._data.credits).toHaveLength(1);
      expect(db._data.credits[0].status).toBe('completed');
    });

    it('should be idempotent when idempotencyKey is reused', async () => {
      const first = await consumeCredits(
        db,
        'user@test.com',
        15,
        'API call',
        { idempotencyKey: 'req-123' },
        { FF_CREDIT_ATOMIC_SQL: 'true' }
      );
      const second = await consumeCredits(
        db,
        'user@test.com',
        15,
        'API call',
        { idempotencyKey: 'req-123' },
        { FF_CREDIT_ATOMIC_SQL: 'true' }
      );

      expect(first.success).toBe(true);
      expect(second.success).toBe(true);
      expect(second.idempotentReplay).toBe(true);
      expect(second.newBalance).toBe(first.newBalance);
      expect(db._data.credit_balance.get('user@test.com').balance).toBe(85);
      expect(db._data.credits).toHaveLength(1);
    });
  });

  describe('addCredits', () => {
    beforeEach(() => {
      db._data.credit_balance.set('user@test.com', { balance: 100 });
    });

    it('should add credits for refund', async () => {
      const result = await addCredits(db, 'user@test.com', 50, 'refund', 'Refund for failed API');
      expect(result.success).toBe(true);
      expect(result.newBalance).toBe(150);
    });

    it('should add credits for purchase', async () => {
      const result = await addCredits(db, 'user@test.com', 100, 'purchase', 'User purchased credits');
      expect(result.success).toBe(true);
      expect(result.newBalance).toBe(200);
    });

    it('should throw if amount is not positive', async () => {
      await expect(addCredits(db, 'user@test.com', -10, 'test', 'test')).rejects.toThrow();
    });

    it('should log transaction with correct type', async () => {
      await addCredits(db, 'user@test.com', 50, 'adjustment', 'Manual adjustment');
      const tx = db._data.credits[0];
      expect(tx.type).toBe('adjustment');
    });
  });

  describe('getCreditHistory', () => {
    it('should retrieve paginated credit history', async () => {
      db._data.credits.push(
        {
          id: 'tx1',
          userId: 'user@test.com',
          amount: 50,
          type: 'consumption',
        },
        {
          id: 'tx2',
          userId: 'user@test.com',
          amount: 100,
          type: 'purchase',
        }
      );

      const history = await getCreditHistory(db, 'user@test.com', 10, 0);
      expect(history).toHaveLength(2);
    });

    it('should support pagination', async () => {
      for (let i = 0; i < 5; i++) {
        db._data.credits.push({
          id: `tx${i}`,
          userId: 'user@test.com',
          amount: 10,
          type: 'consumption',
        });
      }

      const page1 = await getCreditHistory(db, 'user@test.com', 2, 0);
      const page2 = await getCreditHistory(db, 'user@test.com', 2, 2);

      expect(page1).toHaveLength(2);
      expect(page2).toHaveLength(2);
    });
  });

  describe('Subscriptions', () => {
    it('should upsert subscription', async () => {
      await upsertSubscription(db, 'user@test.com', 'pro', 1000, {
        activatedAt: 1000000,
        expiresAt: 2000000,
      });

      const sub = db._data.subscriptions.get('user@test.com');
      expect(sub).toEqual(
        expect.objectContaining({
          userId: 'user@test.com',
          plan: 'pro',
          creditLimit: 1000,
          status: 'active',
        })
      );
    });

    it('should retrieve subscription', async () => {
      db._data.subscriptions.set('user@test.com', {
        id: 'sub1',
        plan: 'enterprise',
        creditLimit: 10000,
      });

      const sub = await getSubscription(db, 'user@test.com');
      expect(sub.plan).toBe('enterprise');
    });
  });

  describe('Email Dedup', () => {
    it('should log email sent', async () => {
      await logEmailSent(db, 'user@test.com', 'user@test.com', 'weekly', { campaign: 'insights' });
      expect(db._data.email_log).toHaveLength(1);
      expect(db._data.email_log[0].eventType).toBe('weekly');
    });

    it('should detect recently sent emails', async () => {
      const now = Math.floor(Date.now() / 1000);
      db._data.email_log.push({
        id: 'log1',
        userId: 'user@test.com',
        eventType: 'weekly',
        sentAt: now - 3600, // 1 hour ago
      });

      const wasSent = await wasEmailSentRecently(db, 'user@test.com', 'weekly', 24);
      expect(wasSent).toBe(true);
    });

    it('should not find emails sent outside window', async () => {
      const now = Math.floor(Date.now() / 1000);
      db._data.email_log.push({
        id: 'log1',
        userId: 'user@test.com',
        eventType: 'weekly',
        sentAt: now - 86400 * 2, // 2 days ago
      });

      const wasSent = await wasEmailSentRecently(db, 'user@test.com', 'weekly', 24);
      expect(wasSent).toBe(false);
    });
  });
});

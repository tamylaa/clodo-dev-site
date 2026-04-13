/**
 * T1-02 Credit fuzz harness (Suite 3, ideal path)
 * What this tests:
 * - Reproducible mixed add and consume operation stream under concurrent execution.
 * - Atomic debit behavior with FF_CREDIT_ATOMIC_SQL enabled.
 * What this proves:
 * - Final balances remain mathematically consistent with successful operations.
 * - Ledger integrity checks catch duplicate transaction IDs and negative balances.
 * Ticket coverage: T1-02.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { consumeCredits, getCredits } from '../../src/database/credit-manager.mjs';
import {
    addCreditsDeterministic,
    assertLedgerIntegrity,
    clearCreditTables,
    createD1Harness,
    createDeterministicTxId,
    getCreditLedger,
    seedCreditBalance,
} from '../helpers/credit-test-utils.mjs';

const USER_ID = 'test-user-1';
const INITIAL_BALANCE = 500;
const OPERATIONS_COUNT = 200;
const FUZZ_TEST_TIMEOUT_MS = 30_000;

function createSeededPrng(seed = 12345) {
    let state = seed >>> 0;
    return () => {
        state = (1664525 * state + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

describe('T1-02 Suite 3 - mixed add/consume fuzz (ideal path)', () => {
    let harness;
    let db;

    beforeAll(async () => {
        harness = await createD1Harness('DB');
        db = harness.db;
    });

    afterAll(async () => {
        await harness?.mf?.dispose?.();
    });

    beforeEach(async () => {
        await clearCreditTables(db);
    });

    it('maintains ledger and balance invariants across 200 concurrent operations', async () => {
        await seedCreditBalance(db, USER_ID, INITIAL_BALANCE, 1000);

        const rng = createSeededPrng(12345);
        const operations = [];

        for (let i = 0; i < OPERATIONS_COUNT; i += 1) {
            const roll = rng();
            if (roll < 0.6) {
                operations.push({
                    index: i,
                    type: 'consume',
                    amount: 1 + Math.floor(rng() * 20),
                });
            } else {
                operations.push({
                    index: i,
                    type: 'add',
                    amount: 10 + Math.floor(rng() * 41),
                });
            }
        }

        const results = await Promise.all(
            operations.map(async (op) => {
                if (op.type === 'consume') {
                    const txId = createDeterministicTxId('fuzz-consume', op.index + 1);
                    const result = await consumeCredits(db, USER_ID, op.amount, 'fuzz-consume', {
                        idempotencyKey: txId,
                        requestId: txId,
                    }, { FF_CREDIT_ATOMIC_SQL: 'true' });
                    return { ...op, txId, result };
                }

                const txId = createDeterministicTxId('fuzz-add', op.index + 1);
                const result = await addCreditsDeterministic(db, USER_ID, op.amount, txId, 'fuzz-add', 2000 + op.index);
                return { ...op, txId, result };
            })
        );

        const successfulConsumes = results.filter(
            (entry) => entry.type === 'consume' && (entry.result.allowed === true || entry.result.success === true)
        );
        const failedConsumes = results.filter(
            (entry) => entry.type === 'consume' && !(entry.result.allowed === true || entry.result.success === true)
        );
        const successfulAdds = results.filter((entry) => entry.type === 'add' && entry.result.success === true);

        const successfulConsumeTotal = successfulConsumes.reduce((sum, entry) => sum + entry.amount, 0);
        const successfulAddTotal = successfulAdds.reduce((sum, entry) => sum + entry.amount, 0);

        const expectedFinalBalance = INITIAL_BALANCE + successfulAddTotal - successfulConsumeTotal;
        const actualFinalBalance = await getCredits(db, USER_ID);

        expect(actualFinalBalance).toBe(expectedFinalBalance);

        for (const failed of failedConsumes) {
            expect(failed.result.reason).toBe('INSUFFICIENT_CREDITS');
        }

        const ledger = await getCreditLedger(db, USER_ID);
        for (const row of ledger) {
            if (row.balance_after !== null && row.balance_after !== undefined) {
                expect(Number(row.balance_after)).toBeGreaterThanOrEqual(0);
            }
        }

        await assertLedgerIntegrity(db, USER_ID, { initialBalance: INITIAL_BALANCE });
    }, FUZZ_TEST_TIMEOUT_MS);
});

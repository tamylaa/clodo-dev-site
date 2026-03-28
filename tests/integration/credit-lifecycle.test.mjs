import { afterEach, describe, expect, it } from 'vitest';

import {
    addCredits,
    consumeCredits,
    getCreditHistory,
    getCredits,
    initializeCredits,
} from '../../src/database/credit-manager.mjs';
import { createD1Harness } from '../helpers/credit-test-utils.mjs';

describe('T4-02 credit lifecycle integration', () => {
    let harness;

    afterEach(async () => {
        if (harness?.mf?.dispose) {
            await harness.mf.dispose();
        }
        harness = null;
    });

    it('supports atomic idempotent debit and additive credit adjustments', async () => {
        harness = await createD1Harness('DB');
        const { db } = harness;
        const userId = 'credit-lifecycle@example.com';

        await initializeCredits(db, userId, 100);

        const firstDebit = await consumeCredits(
            db,
            userId,
            10,
            'integration-check',
            { idempotencyKey: 'idem-credit-001' },
            { FF_CREDIT_ATOMIC_SQL: 'true' }
        );

        const replayDebit = await consumeCredits(
            db,
            userId,
            10,
            'integration-check',
            { idempotencyKey: 'idem-credit-001' },
            { FF_CREDIT_ATOMIC_SQL: 'true' }
        );

        const adjusted = await addCredits(db, userId, 25, 'adjustment', 'manual-topup', {
            source: 'integration-test',
        });

        const finalBalance = await getCredits(db, userId);
        const history = await getCreditHistory(db, userId, 20, 0);

        expect(firstDebit.success).toBe(true);
        expect(firstDebit.newBalance).toBe(90);
        expect(replayDebit.success).toBe(true);
        expect(replayDebit.idempotentReplay).toBe(true);
        expect(adjusted.success).toBe(true);
        expect(adjusted.newBalance).toBe(115);
        expect(finalBalance).toBe(115);
        expect(history.results.length).toBeGreaterThanOrEqual(2);
        expect(history.results.some((row) => row.type === 'consumption')).toBe(true);
        expect(history.results.some((row) => row.type === 'adjustment')).toBe(true);
    });

    it('rejects debit requests above available balance', async () => {
        harness = await createD1Harness('DB');
        const { db } = harness;
        const userId = 'credit-insufficient@example.com';

        await initializeCredits(db, userId, 5);

        const result = await consumeCredits(
            db,
            userId,
            50,
            'integration-overdraw',
            { idempotencyKey: 'idem-credit-002' },
            { FF_CREDIT_ATOMIC_SQL: 'true' }
        );

        expect(result.success).toBe(false);
        expect(String(result.reason || '')).toMatch(/INSUFFICIENT|Insufficient/i);

        const finalBalance = await getCredits(db, userId);
        expect(finalBalance).toBe(5);
    });
});

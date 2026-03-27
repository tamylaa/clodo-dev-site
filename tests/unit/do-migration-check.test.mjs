import { describe, expect, it } from 'vitest';
import { runDoMigrationCheckWithDb } from '../../scripts/do-migration-check.mjs';

describe('do-migration-check.mjs', () => {
    it('returns NOT-READY for --check=credit-prereqs when FF_CREDIT_ATOMIC_SQL=false', async () => {
        const result = await runDoMigrationCheckWithDb(null, {
            check: 'credit-prereqs',
            env: {
                FF_CREDIT_ATOMIC_SQL: 'false',
            },
        });

        expect(result.ready).toBe(false);
        expect(result.checks).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    name: 'FF_CREDIT_ATOMIC_SQL',
                    ok: false,
                }),
            ])
        );
        expect(result.blockers.some((entry) => entry.includes('FF_CREDIT_ATOMIC_SQL'))).toBe(true);
    });
});

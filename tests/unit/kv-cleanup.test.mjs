import { describe, expect, it, vi } from 'vitest';
import { runKvCleanupWithClient } from '../../scripts/kv-cleanup.mjs';

describe('kv-cleanup.mjs', () => {
    it('--dry-run never deletes keys', async () => {
        const nowMs = Date.UTC(2026, 2, 27, 12, 0, 0);
        const oldMs = nowMs - (40 * 24 * 60 * 60 * 1000);

        const kvClient = {
            list: vi.fn(async ({ binding, prefix }) => {
                if (binding === 'KV_CACHE' && prefix === 'ratelimit:') {
                    return {
                        keys: [
                            {
                                name: 'ratelimit:test-shop',
                                metadata: { lastModified: oldMs },
                            },
                        ],
                    };
                }
                return { keys: [] };
            }),
            get: vi.fn(async () => 'counter-payload'),
            del: vi.fn(async () => { }),
        };

        const result = await runKvCleanupWithClient(kvClient, {
            keyspace: 'ratelimit',
            live: false,
            nowMs,
        });

        expect(result.mode).toBe('dry-run');
        expect(result.wouldDelete).toBeGreaterThanOrEqual(1);
        expect(kvClient.del).toHaveBeenCalledTimes(0);
        expect(result.summaryLine).toMatch(/^DRY RUN: Would delete \d+ keys, preserve \d+ keys$/);
    });
});

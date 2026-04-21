import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    createQueueItem,
    enqueue,
    transitionStatus,
    getItem,
    listActive,
    listPendingApproval,
    listInFlight,
    getLedger,
    computeCumulativeImpact,
    expireStaleItems,
    recordRun,
} from '../../src/agent/execution-queue.mjs';
import {
    EXECUTION_STATUS,
    EXECUTION_ORIGIN,
    RISK_LEVEL,
    QUEUE_LIMITS,
} from '../../src/config/agent-execution-constants.mjs';

// ── KV mock ──────────────────────────────────────────────────────────────

function makeKV(initial = new Map()) {
    const store = new Map(initial);
    return {
        get: vi.fn(async (key, type) => {
            const val = store.get(key);
            if (val === undefined || val === null) return null;
            if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val;
            return val;
        }),
        put: vi.fn(async (key, value) => {
            store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
        }),
        delete: vi.fn(async (key) => {
            store.delete(key);
        }),
        list: vi.fn(async ({ prefix = '', limit } = {}) => {
            const keys = [];
            for (const [k] of store) {
                if (k.startsWith(prefix)) keys.push({ name: k });
                if (limit && keys.length >= limit) break;
            }
            return { keys, list_complete: true };
        }),
        __store: store,
    };
}

// ── Helpers ──────────────────────────────────────────────────────────────

function makeItem(overrides = {}) {
    return createQueueItem({
        scope: 'test@example.com',
        agentAction: 'generate_schema:FAQPage',
        title: 'Add FAQ Schema to /blog/guide',
        description: 'Add FAQ structured data to improve search appearance',
        fix: { action: 'generate_schema:FAQPage', jsonLd: { '@type': 'FAQPage' } },
        insightType: 'entity-authority',
        severity: 'medium',
        projectedImpact: 15,
        riskLevel: RISK_LEVEL.LOW,
        origin: EXECUTION_ORIGIN.INSIGHTS_ENGINE,
        affectedPages: ['/blog/guide'],
        affectedKeywords: ['faq guide'],
        ...overrides,
    });
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('createQueueItem', () => {
    it('creates a well-formed queue item with all required fields', () => {
        const item = makeItem();

        expect(item.id).toBeTruthy();
        expect(item.scope).toBe('test@example.com');
        expect(item.status).toBe(EXECUTION_STATUS.PROPOSED);
        expect(item.agentAction).toBe('generate_schema:FAQPage');
        expect(item.title).toBe('Add FAQ Schema to /blog/guide');
        expect(item.fix.jsonLd['@type']).toBe('FAQPage');
        expect(item.riskLevel).toBe(RISK_LEVEL.LOW);
        expect(item.origin).toBe(EXECUTION_ORIGIN.INSIGHTS_ENGINE);
        expect(item.timeline).toHaveLength(1);
        expect(item.timeline[0].status).toBe(EXECUTION_STATUS.PROPOSED);
        expect(item.rollbackId).toBeNull();
        expect(item.contractId).toBeNull();
        expect(item.outcome).toBeNull();
        expect(item.createdAt).toBeGreaterThan(0);
        expect(item.expiresAt).toBeGreaterThan(item.createdAt);
    });

    it('truncates affectedPages and affectedKeywords to 20 items', () => {
        const pages = Array.from({ length: 30 }, (_, i) => `/page-${i}`);
        const item = makeItem({ affectedPages: pages });
        expect(item.affectedPages).toHaveLength(20);
    });

    it('sanitizes scope to safe characters', () => {
        const item = makeItem({ scope: 'user@Test! Site.com' });
        expect(item.scope).toMatch(/^[a-z0-9:@._-]+$/);
    });
});

describe('enqueue', () => {
    let kv;

    beforeEach(() => {
        kv = makeKV();
    });

    it('enqueues an item and updates the index', async () => {
        const item = makeItem();
        const result = await enqueue(kv, item);

        expect(result.success).toBe(true);
        expect(result.item.id).toBe(item.id);

        // Item stored in KV
        const stored = await getItem(kv, 'test@example.com', item.id);
        expect(stored).toBeTruthy();
        expect(stored.status).toBe(EXECUTION_STATUS.PROPOSED);
    });

    it('rejects duplicate agentAction for the same scope', async () => {
        const item1 = makeItem();
        await enqueue(kv, item1);

        const item2 = makeItem(); // same agentAction
        const result = await enqueue(kv, item2);

        expect(result.success).toBe(false);
        expect(result.reason).toBe('duplicate');
    });

    it('allows same agentAction after first is terminal', async () => {
        const item1 = makeItem();
        await enqueue(kv, item1);
        await transitionStatus(kv, 'test@example.com', item1.id, EXECUTION_STATUS.REJECTED);

        const item2 = makeItem();
        const result = await enqueue(kv, item2);
        expect(result.success).toBe(true);
    });

    it('rejects when queue limit is reached', async () => {
        // Fill the queue
        for (let i = 0; i < QUEUE_LIMITS.MAX_ACTIVE_ITEMS; i++) {
            const item = makeItem({ agentAction: `action_${i}` });
            await enqueue(kv, item);
        }

        const overflow = makeItem({ agentAction: 'overflow_action' });
        const result = await enqueue(kv, overflow);
        expect(result.success).toBe(false);
        expect(result.reason).toBe('limit_reached');
    });
});

describe('transitionStatus', () => {
    let kv;

    beforeEach(() => {
        kv = makeKV();
    });

    it('transitions from PROPOSED to PENDING_APPROVAL', async () => {
        const item = makeItem();
        await enqueue(kv, item);

        const result = await transitionStatus(
            kv,
            'test@example.com',
            item.id,
            EXECUTION_STATUS.PENDING_APPROVAL
        );

        expect(result.success).toBe(true);
        expect(result.item.status).toBe(EXECUTION_STATUS.PENDING_APPROVAL);
        expect(result.item.timeline).toHaveLength(2);
    });

    it('records rollbackId and contractId in meta', async () => {
        const item = makeItem();
        await enqueue(kv, item);

        await transitionStatus(kv, 'test@example.com', item.id, EXECUTION_STATUS.EXECUTING, {
            rollbackId: 'rb-123',
            contractId: 'ct-456',
        });

        const stored = await getItem(kv, 'test@example.com', item.id);
        expect(stored.rollbackId).toBe('rb-123');
        expect(stored.contractId).toBe('ct-456');
    });

    it('prevents transition from terminal state', async () => {
        const item = makeItem();
        await enqueue(kv, item);
        await transitionStatus(kv, 'test@example.com', item.id, EXECUTION_STATUS.REJECTED);

        const result = await transitionStatus(
            kv,
            'test@example.com',
            item.id,
            EXECUTION_STATUS.APPROVED
        );

        expect(result.success).toBe(false);
        expect(result.reason).toBe('already_terminal');
    });

    it('removes item from index on terminal transition', async () => {
        const item = makeItem();
        await enqueue(kv, item);

        await transitionStatus(kv, 'test@example.com', item.id, EXECUTION_STATUS.REJECTED);

        const active = await listActive(kv, 'test@example.com');
        expect(active).toHaveLength(0);
    });

    it('appends to ledger on MEASURED with outcome', async () => {
        const item = makeItem();
        await enqueue(kv, item);
        await transitionStatus(kv, 'test@example.com', item.id, EXECUTION_STATUS.COMPLETED);

        await transitionStatus(kv, 'test@example.com', item.id, EXECUTION_STATUS.MEASURED, {
            outcome: { classification: 'positive', actualDelta: 12 },
        });

        const ledger = await getLedger(kv, 'test@example.com');
        expect(ledger).toHaveLength(1);
        expect(ledger[0].outcome.classification).toBe('positive');
        expect(ledger[0].outcome.actualDelta).toBe(12);
    });

    it('returns not_found for missing item', async () => {
        const result = await transitionStatus(
            kv,
            'test@example.com',
            'nonexistent',
            EXECUTION_STATUS.APPROVED
        );
        expect(result.success).toBe(false);
        expect(result.reason).toBe('not_found');
    });
});

describe('listPendingApproval', () => {
    it('returns only items with PENDING_APPROVAL status', async () => {
        const kv = makeKV();

        const item1 = makeItem({ agentAction: 'action_1' });
        const item2 = makeItem({ agentAction: 'action_2' });
        const item3 = makeItem({ agentAction: 'action_3' });

        await enqueue(kv, item1);
        await enqueue(kv, item2);
        await enqueue(kv, item3);

        await transitionStatus(kv, 'test@example.com', item1.id, EXECUTION_STATUS.PENDING_APPROVAL);
        await transitionStatus(kv, 'test@example.com', item2.id, EXECUTION_STATUS.APPROVED);
        await transitionStatus(kv, 'test@example.com', item3.id, EXECUTION_STATUS.PENDING_APPROVAL);

        const pending = await listPendingApproval(kv, 'test@example.com');
        expect(pending).toHaveLength(2);
        expect(pending.map((i) => i.id)).toContain(item1.id);
        expect(pending.map((i) => i.id)).toContain(item3.id);
    });
});

describe('listInFlight', () => {
    it('returns items in approved/executing/completed states', async () => {
        const kv = makeKV();

        const item1 = makeItem({ agentAction: 'action_1' });
        const item2 = makeItem({ agentAction: 'action_2' });

        await enqueue(kv, item1);
        await enqueue(kv, item2);

        await transitionStatus(kv, 'test@example.com', item1.id, EXECUTION_STATUS.EXECUTING);
        await transitionStatus(kv, 'test@example.com', item2.id, EXECUTION_STATUS.COMPLETED);

        const inFlight = await listInFlight(kv, 'test@example.com');
        expect(inFlight).toHaveLength(2);
    });
});

describe('computeCumulativeImpact', () => {
    it('aggregates ledger entries correctly', () => {
        const ledger = [
            { outcome: { classification: 'positive', actualDelta: 10 } },
            { outcome: { classification: 'positive', actualDelta: 5 } },
            { outcome: { classification: 'neutral', actualDelta: 2 } },
            { outcome: { classification: 'negative', actualDelta: -1 } },
        ];

        const impact = computeCumulativeImpact(ledger);
        expect(impact.totalEntries).toBe(4);
        expect(impact.positiveCount).toBe(2);
        expect(impact.neutralCount).toBe(1);
        expect(impact.negativeCount).toBe(1);
        expect(impact.totalClicksGained).toBe(17);
        expect(impact.successRate).toBe(0.5);
    });

    it('handles empty ledger', () => {
        const impact = computeCumulativeImpact([]);
        expect(impact.totalEntries).toBe(0);
        expect(impact.successRate).toBe(0);
    });
});

describe('expireStaleItems', () => {
    it('expires items past their expiresAt timestamp', async () => {
        const kv = makeKV();

        const item = makeItem();
        // Manually backdate the expiresAt
        item.expiresAt = Date.now() - 1000;
        await enqueue(kv, item);
        await transitionStatus(kv, 'test@example.com', item.id, EXECUTION_STATUS.PENDING_APPROVAL);

        // Update the stored item's expiresAt
        const stored = await getItem(kv, 'test@example.com', item.id);
        stored.expiresAt = Date.now() - 1000;
        await kv.put(`exec:test@example.com:${item.id}`, JSON.stringify(stored));

        const result = await expireStaleItems(kv, 'test@example.com');
        expect(result.expired).toBe(1);
    });
});

describe('recordRun', () => {
    it('stores run metadata in KV', async () => {
        const kv = makeKV();
        await recordRun(kv, 'test@example.com', { proposed: 3, executed: 1 });

        // Verify something was stored with the run prefix
        const keys = [...kv.__store.keys()].filter((k) => k.startsWith('exec-run:'));
        expect(keys).toHaveLength(1);
    });
});

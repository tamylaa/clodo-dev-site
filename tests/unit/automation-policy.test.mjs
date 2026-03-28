import { describe, it, expect } from 'vitest';

import {
    evaluateAutomationPolicy,
    POLICY_REASONS,
} from '../../src/platform/automation-policy.mjs';

function createMockDB({ policyRow, lastAllowedAt = null, dailyCount = 0 } = {}) {
    const statements = [];

    return {
        statements,
        prepare(sql) {
            const compactSql = String(sql).replace(/\s+/g, ' ').trim();
            let bound = [];

            const statement = {
                bind(...params) {
                    bound = params;
                    return statement;
                },
                async first() {
                    if (compactSql.includes('FROM automation_policies')) {
                        return policyRow || null;
                    }
                    if (compactSql.includes('FROM policy_decisions') && compactSql.includes('ORDER BY decided_at DESC')) {
                        return lastAllowedAt == null ? null : { decided_at: lastAllowedAt };
                    }
                    if (compactSql.includes('COUNT(*) as count') && compactSql.includes('FROM policy_decisions')) {
                        return { count: dailyCount };
                    }
                    return null;
                },
                async all() {
                    return { results: [] };
                },
                async run() {
                    statements.push({ sql: compactSql, params: [...bound] });
                    return { success: true };
                },
            };

            return statement;
        },
    };
}

function createPolicyRow(overrides = {}) {
    return {
        id: 'policy-1',
        site_id: 'site-a',
        enabled: 1,
        timezone: 'UTC',
        quiet_hours_start: null,
        quiet_hours_end: null,
        cooldown_minutes: 0,
        max_actions_per_day: null,
        manual_pause_until: null,
        manual_pause_reason: null,
        created_by: 'system',
        updated_by: 'system',
        created_at: 1000,
        updated_at: 1000,
        ...overrides,
    };
}

describe('automation policy engine', () => {
    it('manual pause takes precedence over other gates', async () => {
        const nowSec = 1_725_000_000;
        const db = createMockDB({
            policyRow: createPolicyRow({
                manual_pause_until: nowSec + 3600,
                quiet_hours_start: 0,
                quiet_hours_end: 23,
                cooldown_minutes: 60,
                max_actions_per_day: 1,
            }),
            lastAllowedAt: nowSec - 10,
            dailyCount: 5,
        });

        const decision = await evaluateAutomationPolicy({ DB: db }, {
            siteId: 'site-a',
            workflow: 'full-analytics',
            actionType: 'workflow',
            evaluatedAtMs: nowSec * 1000,
        });

        expect(decision.allowed).toBe(false);
        expect(decision.reason).toBe(POLICY_REASONS.MANUAL_PAUSE);
    });

    it('blocks execution inside quiet hours with overnight window', async () => {
        const at23Utc = Date.UTC(2025, 0, 1, 23, 0, 0);
        const db = createMockDB({
            policyRow: createPolicyRow({
                quiet_hours_start: 22,
                quiet_hours_end: 6,
            }),
        });

        const decision = await evaluateAutomationPolicy({ DB: db }, {
            siteId: 'site-a',
            workflow: 'quick-analysis',
            actionType: 'scheduled-workflow',
            evaluatedAtMs: at23Utc,
        });

        expect(decision.allowed).toBe(false);
        expect(decision.reason).toBe(POLICY_REASONS.QUIET_HOURS);
    });

    it('enforces cooldown using the previous allowed decision timestamp', async () => {
        const nowSec = 1_725_100_000;
        const db = createMockDB({
            policyRow: createPolicyRow({ cooldown_minutes: 30 }),
            lastAllowedAt: nowSec - 120,
        });

        const decision = await evaluateAutomationPolicy({ DB: db }, {
            siteId: 'site-a',
            workflow: 'full-analytics',
            actionType: 'workflow',
            evaluatedAtMs: nowSec * 1000,
        });

        expect(decision.allowed).toBe(false);
        expect(decision.reason).toBe(POLICY_REASONS.COOLDOWN);
        expect(decision.details.cooldownRemainingSeconds).toBeGreaterThan(0);
    });

    it('enforces max actions per day limit', async () => {
        const nowSec = 1_725_200_000;
        const db = createMockDB({
            policyRow: createPolicyRow({ max_actions_per_day: 2 }),
            dailyCount: 2,
        });

        const decision = await evaluateAutomationPolicy({ DB: db }, {
            siteId: 'site-a',
            workflow: 'full-analytics',
            actionType: 'workflow',
            evaluatedAtMs: nowSec * 1000,
        });

        expect(decision.allowed).toBe(false);
        expect(decision.reason).toBe(POLICY_REASONS.DAILY_LIMIT);
    });

    it('allows execution and records a decision when no rule blocks', async () => {
        const nowSec = 1_725_300_000;
        const db = createMockDB({
            policyRow: createPolicyRow({
                quiet_hours_start: 1,
                quiet_hours_end: 2,
                cooldown_minutes: 0,
                max_actions_per_day: null,
            }),
            dailyCount: 0,
        });

        const decision = await evaluateAutomationPolicy({ DB: db }, {
            siteId: 'site-a',
            workflow: 'full-analytics',
            actionType: 'workflow',
            evaluatedAtMs: nowSec * 1000,
        });

        expect(decision.allowed).toBe(true);
        expect(decision.reason).toBe(POLICY_REASONS.ALLOWED);
        expect(typeof decision.decisionId).toBe('string');

        const decisionInsert = db.statements.find((stmt) => stmt.sql.startsWith('INSERT INTO policy_decisions'));
        expect(decisionInsert).toBeDefined();
    });
});

import { describe, it, expect } from 'vitest';
import { buildTenantIsolationSummary } from '../../src/tenancy/tenant-isolation-service.mjs';

describe('tenant-isolation-service', () => {
    it('defaults to strict standalone isolation', () => {
        const summary = buildTenantIsolationSummary({});

        expect(summary.hierarchy.isStandalone).toBe(true);
        expect(summary.privacy.strictIsolation).toBe(true);
        expect(summary.learning.enabled).toBe(false);
    });

    it('summarizes a master tenant with anonymized learning policy', () => {
        const summary = buildTenantIsolationSummary({
            organizationId: 'acme-group',
            tenantRole: 'master',
            subtenantIds: ['acme-us', 'acme-eu'],
            dataIsolationMode: 'shared_aggregates',
            crossTenantLearningMode: 'anonymized_aggregates',
            allowBenchmarking: true,
        });

        expect(summary.hierarchy.isMaster).toBe(true);
        expect(summary.hierarchy.subtenantCount).toBe(2);
        expect(summary.learning.enabled).toBe(true);
        expect(summary.learning.allowBenchmarking).toBe(true);
        expect(summary.privacy.strictIsolation).toBe(false);
    });
});

/**
 * Tenant Isolation Service
 *
 * Produces an operator-friendly summary of master/sub-tenant hierarchy,
 * privacy boundaries, and whether any learning may be shared across tenants.
 */

import {
    CROSS_TENANT_LEARNING_MODE,
    DATA_ISOLATION_MODE,
    TENANT_HIERARCHY_ROLE,
    resolveTenantIsolation,
} from '../config/tenant-isolation.mjs';

function labelize(value = '', fallback = 'Not configured') {
    const text = String(value || fallback).replace(/_/g, ' ').trim();
    return text ? text.replace(/\b\w/g, (char) => char.toUpperCase()) : fallback;
}

export function buildTenantIsolationSummary(config = {}) {
    const tenantIsolation = resolveTenantIsolation(config);
    const learningEnabled = tenantIsolation.crossTenantLearningMode !== CROSS_TENANT_LEARNING_MODE.DISABLED;
    const strictIsolation = tenantIsolation.dataIsolationMode === DATA_ISOLATION_MODE.STRICT;

    const riskFlags = [];
    const nextSteps = [];

    if (tenantIsolation.tenantRole === TENANT_HIERARCHY_ROLE.SUBTENANT && !tenantIsolation.masterTenantId) {
        riskFlags.push('This tenant is marked as a sub-tenant but no master tenant ID is configured.');
        nextSteps.push('Set the master tenant ID before enabling shared benchmarking or learning.');
    }

    if (learningEnabled && !tenantIsolation.requireExplicitConsent) {
        riskFlags.push('Cross-tenant learning is enabled without explicit consent enforcement.');
        nextSteps.push('Require explicit consent or revert learning mode to disabled/anonymized only.');
    }

    if (tenantIsolation.tenantRole === TENANT_HIERARCHY_ROLE.MASTER && tenantIsolation.subtenantIds.length === 0) {
        nextSteps.push('Add approved sub-tenant IDs when you are ready to delegate branded child workspaces.');
    }

    if (!learningEnabled) {
        nextSteps.push('Keep cross-tenant learning disabled unless customers explicitly opt into anonymized sharing.');
    }

    return {
        tenantIsolation,
        hierarchy: {
            role: tenantIsolation.tenantRole,
            roleLabel: labelize(tenantIsolation.tenantRole, 'Standalone'),
            organizationId: tenantIsolation.organizationId,
            masterTenantId: tenantIsolation.masterTenantId,
            subtenantIds: tenantIsolation.subtenantIds,
            subtenantCount: tenantIsolation.subtenantIds.length,
            isStandalone: tenantIsolation.tenantRole === TENANT_HIERARCHY_ROLE.STANDALONE,
            isMaster: tenantIsolation.tenantRole === TENANT_HIERARCHY_ROLE.MASTER,
            isSubtenant: tenantIsolation.tenantRole === TENANT_HIERARCHY_ROLE.SUBTENANT,
        },
        privacy: {
            dataIsolationMode: tenantIsolation.dataIsolationMode,
            dataIsolationLabel: labelize(tenantIsolation.dataIsolationMode, 'Strict'),
            strictIsolation,
            requiresExplicitConsent: tenantIsolation.requireExplicitConsent,
        },
        learning: {
            enabled: learningEnabled,
            mode: tenantIsolation.crossTenantLearningMode,
            modeLabel: labelize(tenantIsolation.crossTenantLearningMode, 'Disabled'),
            allowBenchmarking: tenantIsolation.allowBenchmarking,
        },
        riskFlags,
        nextSteps,
    };
}

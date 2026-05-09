/**
 * Outbound Event Payload Builder
 *
 * Single source of truth for the OUTBOUND_PROSPECT_ENRICHED event shape.
 * Both the admin backfill endpoint and the cron auto-sweep funnel through
 * this so the payload stays consistent — including the capability hook
 * that personalises email copy beyond audit findings.
 *
 * @module src/outbound/outbound-payload
 */

import { pickCapabilityHook } from './capability-catalog.mjs';
import { deriveQualificationBand, deriveIntentBand } from './prospect-scoring.mjs';

/**
 * Safe JSON.parse that returns a fallback on any error.
 * @template T
 * @param {string|null|undefined} raw
 * @param {T} fallback
 * @returns {T}
 */
function _safeJson(raw, fallback) {
    if (!raw) {
        return fallback;
    }
    try {
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
    } catch {
        return fallback;
    }
}

/**
 * Build the OUTBOUND_PROSPECT_ENRICHED payload from a `lead_sources` row.
 *
 * Accepts either a raw D1 row (snake_case, JSON strings) or a pre-normalized
 * prospect object (camelCase). Both shapes produce the same envelope.
 *
 * @param {Object} row
 * @param {Object} [options]
 * @param {string} [options.batchId]  Label for attribution (e.g. 'backfill', 'sweep')
 * @param {Object} [options.authorityContract] Immutable tenant authority context
 * @param {Object} [options.authorityValidation] Enforcement mode/result for audit trails
 * @returns {Object} event payload
 */
export function buildOutboundPayload(row, options = {}) {
    if (!row || typeof row !== 'object') {
        throw new TypeError('buildOutboundPayload: row is required');
    }

    const rawParsed = _safeJson(row.raw_data, {});
    // When the snake_case JSON field is absent (camelCase input), prefer the
    // camelCase array directly rather than silently coercing to an empty list.
    const techParsed = row.tech_stack != null ? _safeJson(row.tech_stack, []) : null;
    const prevTechParsed = row.prev_tech_stack != null ? _safeJson(row.prev_tech_stack, []) : null;

    const techStack = Array.isArray(techParsed)
        ? techParsed
        : Array.isArray(row.techStack)
            ? row.techStack
            : [];

    const prevTechStack = Array.isArray(prevTechParsed)
        ? prevTechParsed
        : Array.isArray(row.prevTechStack)
            ? row.prevTechStack
            : [];

    const angles = Array.isArray(rawParsed.angles)
        ? rawParsed.angles
        : Array.isArray(row.angles)
            ? row.angles
            : [];
    const auditedPages = Array.isArray(rawParsed.auditedPages)
        ? rawParsed.auditedPages.filter((p) => typeof p === 'string' && p.length > 0)
        : Array.isArray(row.auditedPages)
            ? row.auditedPages.filter((p) => typeof p === 'string' && p.length > 0)
            : [];

    const signals = {
        score: row.score ?? null,
        auditScore: rawParsed.auditScore ?? row.auditScore ?? null,
        auditGrade: rawParsed.auditGrade ?? row.auditGrade ?? null,
        issueCount: rawParsed.issueCount ?? row.issueCount ?? 0,
        passCount: rawParsed.passCount ?? row.passCount ?? 0,
        techStack,
        prevTechStack,
        primaryTopic: rawParsed.primaryTopic ?? row.primaryTopic ?? null,
        industry: row.industry ?? rawParsed.industry ?? null,
        angles,
        wordCount: rawParsed.wordCount ?? row.wordCount ?? null,
        auditedPages,
        socialHandles: rawParsed.socialHandles ?? row.socialHandles ?? {},
        employeeRange: row.employee_range ?? row.employeeRange ?? null,
    };

    const capabilityHook = pickCapabilityHook(signals);

    // Derive tech-stack delta boost: if prevTechStack is non-empty AND techStack differs,
    // consider it a tool-churn signal (high intent).
    const hasTechDelta =
        prevTechStack.length > 0 &&
        JSON.stringify(techStack.slice().sort()) !== JSON.stringify(prevTechStack.slice().sort());

    const qualificationBand = deriveQualificationBand(row.score ?? null);
    const intentBand = deriveIntentBand(
        typeof rawParsed.scoring === 'object' && rawParsed.scoring !== null
            ? rawParsed.scoring
            : null,
        hasTechDelta
    );

    const batchId =
        typeof options.batchId === 'string' && options.batchId.length > 0
            ? options.batchId
            : `outbound-${Date.now()}`;

    return {
        prospectId: row.id ?? row.prospectId ?? null,
        domain: row.domain ?? null,
        companyName: row.company_name ?? row.companyName ?? null,
        contactEmail: row.contact_email ?? row.contactEmail ?? null,
        contactName: row.contact_name ?? row.contactName ?? null,
        contactTitle: row.contact_title ?? row.contactTitle ?? null,
        source: row.source ?? null,
        score: row.score ?? null,
        auditScore: signals.auditScore,
        auditGrade: signals.auditGrade,
        issueCount: signals.issueCount,
        passCount: signals.passCount,
        techStack,
        prevTechStack,
        primaryTopic: signals.primaryTopic,
        industry: signals.industry,
        angles,
        wordCount: signals.wordCount,
        auditedPages,
        auditedPagesCount: rawParsed.auditedPagesCount ?? auditedPages.length,
        reportUrl: rawParsed.reportUrl ?? row.reportUrl ?? null,
        contactForms: rawParsed.contactForms ?? row.contactForms ?? [],
        socialHandles: signals.socialHandles,
        capabilityHook,
        qualificationBand,
        intentBand,
        batchId,
        authorityContract: options.authorityContract || null,
        authorityValidation: options.authorityValidation || null,
    };
}

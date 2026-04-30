/**
 * AEO Readiness Evaluator
 *
 * Produces a weighted 0-100 score and actionable findings from
 * already-available cockpit signals. When a signal is unavailable,
 * the evaluator marks it as "Not verifiable" instead of guessing.
 */

import { evaluateSchemaPageParity } from './schema-page-parity.mjs';
import { evaluateFreshnessSlo } from './freshness-slo.mjs';
import { AEO_READINESS } from '../config/aeo-constants.mjs';
import {
    evaluateAeoDimensionAvailability,
    evaluatePillarSourceReadiness,
} from './source-readiness.mjs';
import { SOURCE_MEASUREMENT_STATE } from '../config/pillar-source-contracts.mjs';

const DIMENSIONS = Object.freeze([
    { key: 'directAnswerArchitecture', name: 'Direct-answer architecture', weight: 15 },
    { key: 'contextualCoverage', name: 'Contextual query coverage depth', weight: 10 },
    {
        key: 'structuralExtractability',
        name: 'Structural extractability (question headings, FAQ blocks, TL;DR patterns)',
        weight: 10,
    },
    {
        key: 'structuredDataQuality',
        name: 'Structured data quality (FAQPage, WebPage, ItemList, profile/entity schemas, validity)',
        weight: 12,
    },
    {
        key: 'freshnessRecency',
        name: 'Freshness and recency mechanisms (visible dates, update cadence, stale detection)',
        weight: 12,
    },
    {
        key: 'citationProvenance',
        name: 'Citation/provenance integrity (source links, evidence quality, revision metadata)',
        weight: 12,
    },
    {
        key: 'discoveryInfrastructure',
        name: 'Discovery infrastructure for AI crawlers (sitemap, robots, llms artifacts, canonical consistency)',
        weight: 10,
    },
    {
        key: 'monitoringRigor',
        name: 'Monitoring and verification rigor (contract checks, CI gates, strict thresholds)',
        weight: 10,
    },
    {
        key: 'externalConsensus',
        name: 'External consensus surface readiness (LinkedIn/Reddit/YouTube strategy and instrumentation)',
        weight: 5,
    },
    {
        key: 'volatilityMeasurement',
        name: 'Volatility-ready measurement (trend tracking over time vs snapshots)',
        weight: 4,
    },
]);

const QUESTION_RE = /^(what|why|how|when|where|who|can|does|is|should|will)\b/i;

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function confidenceFromSignals(signalCount) {
    if (signalCount >= 3) return 'High';
    if (signalCount >= 2) return 'Medium';
    return 'Low';
}

function toWeighted(score, weight) {
    return Number(((score / 5) * weight).toFixed(2));
}

const CONFIDENCE_RANK = Object.freeze({
    Low: 1,
    Medium: 2,
    High: 3,
});

function clampConfidence(current, maxAllowed) {
    if (!current || !maxAllowed) {
        return current || maxAllowed || 'Low';
    }
    return CONFIDENCE_RANK[current] <= CONFIDENCE_RANK[maxAllowed] ? current : maxAllowed;
}

function splitReferrerDomain(referrer) {
    if (!referrer) return '';
    try {
        return new URL(referrer).hostname.toLowerCase();
    } catch {
        return String(referrer).toLowerCase();
    }
}

function severityFromScore(score) {
    if (score <= AEO_READINESS.findingThresholds.highSeverityMaxScore) return 'High';
    if (score <= AEO_READINESS.findingThresholds.mediumSeverityMaxScore) return 'Medium';
    return 'Low';
}

function buildDimensionResult(
    def,
    score,
    confidence,
    evidence,
    notVerifiable = false,
    measurementState = SOURCE_MEASUREMENT_STATE.MEASURED,
    missingSourceIds = []
) {
    const safeScore = clamp(
        Number(score) || 0,
        AEO_READINESS.scoreBounds.min,
        AEO_READINESS.scoreBounds.max
    );
    return {
        name: def.name,
        key: def.key,
        weight: def.weight,
        score: Number(safeScore.toFixed(2)),
        weightedScore: toWeighted(safeScore, def.weight),
        confidence,
        evidence,
        measurementState,
        missingSourceIds,
        ...(notVerifiable ? { notVerifiable: true } : {}),
    };
}

function applySourceAwareDimensionCaps(dimension, availability = null) {
    if (!availability) {
        return dimension;
    }

    let cappedScore = Number(dimension.score || 0);
    let confidenceCap = null;
    let markNotVerifiable = Boolean(dimension.notVerifiable);

    if (availability.measurementState === SOURCE_MEASUREMENT_STATE.ESTIMATED) {
        cappedScore = Math.min(cappedScore, AEO_READINESS.confidenceCaps.estimatedDimensionMaxScore);
        confidenceCap = 'Medium';
    } else if (availability.measurementState === SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE) {
        cappedScore = Math.min(cappedScore, AEO_READINESS.confidenceCaps.notVerifiableDimensionMaxScore);
        confidenceCap = 'Low';
        markNotVerifiable = true;
    }

    return {
        ...dimension,
        score: Number(cappedScore.toFixed(2)),
        weightedScore: toWeighted(cappedScore, dimension.weight),
        confidence: clampConfidence(dimension.confidence, confidenceCap),
        measurementState: availability.measurementState,
        missingSourceIds: availability.missingSourceIds || [],
        ...(markNotVerifiable ? { notVerifiable: true } : {}),
    };
}

function evaluateDirectAnswerArchitecture(input) {
    const def = DIMENSIONS[0];
    const queries = input?.consolidatedData?.gsc?.queries || [];
    const diagnosis = input?.diagnosis;
    const pzSamples = Number(input?.ownershipTrendline?.rollups?.daily?.groups?.pz?.samples || 0);

    const questionQueries = queries.filter((q) => QUESTION_RE.test(String(q?.query || '').trim()));
    const questionRatio = queries.length > 0 ? questionQueries.length / queries.length : 0;
    const hasDirectNarrative = Boolean(diagnosis?.headlineText && diagnosis?.diagnosisText);

    const score = clamp(
        (hasDirectNarrative ? 2 : 0.8) + Math.min(2, questionRatio * 8) + (pzSamples > 0 ? 1 : 0),
        0,
        5
    );

    const evidence = [
        hasDirectNarrative
            ? 'Diagnosis includes explicit headline + cause sentence (direct-answer style).'
            : 'Diagnosis headline/cause pattern missing or incomplete.',
        `Question-intent query ratio: ${questionQueries.length}/${queries.length || 0}.`,
        `Position-zero sample coverage: ${pzSamples}.`,
    ];

    return buildDimensionResult(def, score, confidenceFromSignals(3), evidence);
}

function evaluateContextualCoverage(input) {
    const def = DIMENSIONS[1];
    const queries = input?.consolidatedData?.gsc?.queries || [];
    const intent = input?.intentAnalysis?.distribution || {};

    const avgWords =
        queries.length > 0
            ? queries.reduce((sum, q) => sum + String(q?.query || '').trim().split(/\s+/).filter(Boolean).length, 0) /
            queries.length
            : 0;

    const hasIntentMix =
        Number(intent.informational || intent.informational?.count || 0) > 0 &&
        Number(intent.commercial || intent.commercial?.count || 0) > 0;

    const score = clamp(Math.min(3, avgWords / 2) + (hasIntentMix ? 1.5 : 0.5), 0, 5);

    return buildDimensionResult(def, score, confidenceFromSignals(2), [
        `Average query length: ${avgWords.toFixed(2)} words.`,
        `Intent distribution present: ${hasIntentMix ? 'yes' : 'partial/no'}.`,
    ]);
}

function evaluateStructuralExtractability(input) {
    const def = DIMENSIONS[2];
    const queries = input?.consolidatedData?.gsc?.queries || [];
    const pages = Array.isArray(input?.contentAudit?.pages) ? input.contentAudit.pages : [];
    const schemaInsights = (input?.allInsights || []).filter((i) =>
        /faq|schema|question|snippet|tldr/i.test(`${i?.title || ''} ${i?.description || ''}`)
    );

    const contentSignals = pages
        .map((page) => {
            const elements = page?.elements || {};
            const h2s = Array.isArray(elements.h2s) ? elements.h2s : [];
            const questionHeadingCount = h2s.filter((h) => QUESTION_RE.test(String(h || '').trim())).length;
            const schemas = Array.isArray(elements.schemas) ? elements.schemas : [];
            const hasFaqSchema = schemas.some((s) => String(s?.type || '').toLowerCase().includes('faqpage'));

            const openingCandidates = [
                elements.firstParagraph,
                elements.intro,
                elements.summary,
                Array.isArray(elements.paragraphs) ? elements.paragraphs[0] : null,
            ];
            const openingText = openingCandidates.find((value) => typeof value === 'string' && value.trim().length > 0) || '';
            const hasDirectAnswerOpening = /^(in short|tl;dr|the short answer|the answer|to |you can )/i.test(
                openingText.trim()
            );

            return {
                faqExpected: questionHeadingCount >= 2,
                questionHeadingCount,
                hasFaqSchema,
                hasDirectAnswerOpening,
            };
        })
        .filter(Boolean);

    if (!queries.length && !schemaInsights.length && contentSignals.length === 0) {
        return buildDimensionResult(
            def,
            1.5,
            'Low',
            ['Not verifiable: no heading/FAQ extraction telemetry in payload.'],
            true
        );
    }

    const questionQueries = queries.filter((q) => QUESTION_RE.test(String(q?.query || '').trim()));
    const ratio = queries.length > 0 ? questionQueries.length / queries.length : 0;

    const faqExpectedPages = contentSignals.filter((entry) => entry.faqExpected).length;
    const pagesWithFaq = contentSignals.filter((entry) => entry.hasFaqSchema).length;
    const pagesWithQuestionHeadings = contentSignals.filter((entry) => entry.questionHeadingCount >= 2).length;
    const pagesWithDirectOpenings = contentSignals.filter((entry) => entry.hasDirectAnswerOpening).length;

    const questionHeadingCoverage =
        contentSignals.length > 0 ? pagesWithQuestionHeadings / contentSignals.length : 0;
    const faqCoverage =
        faqExpectedPages > 0
            ? contentSignals.filter((entry) => entry.faqExpected && entry.hasFaqSchema).length / faqExpectedPages
            : contentSignals.length > 0
                ? pagesWithFaq / contentSignals.length
                : 0;
    const directOpeningCoverage =
        contentSignals.length > 0 ? pagesWithDirectOpenings / contentSignals.length : 0;

    const score = clamp(
        1 +
        Math.min(1.4, ratio * 2.2) +
        questionHeadingCoverage * 1.3 +
        faqCoverage * 1.2 +
        directOpeningCoverage * 1.1 +
        Math.min(0.6, schemaInsights.length * 0.2),
        0,
        5
    );

    return buildDimensionResult(def, score, confidenceFromSignals(2), [
        `Question-query ratio proxy: ${questionQueries.length}/${queries.length || 0}.`,
        `Question-heading coverage: ${pagesWithQuestionHeadings}/${contentSignals.length || 0} pages.`,
        `FAQ schema coverage on eligible pages: ${faqExpectedPages > 0 ? `${contentSignals.filter((entry) => entry.faqExpected && entry.hasFaqSchema).length}/${faqExpectedPages}` : `${pagesWithFaq}/${contentSignals.length || 0}`}.`,
        `Direct-answer opening block coverage: ${pagesWithDirectOpenings}/${contentSignals.length || 0} pages.`,
        `Extractability-related insight count: ${schemaInsights.length}.`,
    ]);
}

function evaluateStructuredDataQuality(input) {
    const def = DIMENSIONS[3];
    const parity = evaluateSchemaPageParity(input?.contentAudit);
    if (parity.available) {
        const score = clamp(parity.score, 0, 5);
        const evidence = [
            parity.summary,
            `Schema mismatches: ${parity.mismatchCount}.`,
            `Invalid schema blocks: ${parity.invalidSchemaCount}. Placeholder schema blocks: ${parity.placeholderSchemaCount}.`,
        ];
        return buildDimensionResult(
            def,
            score,
            confidenceFromSignals(3),
            evidence,
            !parity.hardGatePass
        );
    }

    const schemaSignals = (input?.allInsights || []).filter((i) =>
        /schema|json-ld|faqpage|howto|breadcrumb/i.test(`${i?.title || ''} ${i?.description || ''}`)
    );

    if (!schemaSignals.length) {
        return buildDimensionResult(
            def,
            1.8,
            'Low',
            ['Not verifiable: no structured-data validation artifact attached to this payload.'],
            true
        );
    }

    const positiveSignals = schemaSignals.filter((i) => !/missing|lack|invalid|error/i.test(i?.description || i?.title || ''));
    const score = clamp(2 + positiveSignals.length * 0.5 - (schemaSignals.length - positiveSignals.length) * 0.25, 0, 5);

    return buildDimensionResult(def, score, confidenceFromSignals(2), [
        `Schema-related signal count: ${schemaSignals.length}.`,
        `Potentially healthy schema signals: ${positiveSignals.length}.`,
    ]);
}

function evaluateFreshnessRecency(input) {
    const def = DIMENSIONS[4];
    const freshness = evaluateFreshnessSlo(input?.contentAudit);
    if (freshness.available) {
        const score = clamp(
            freshness.p90AgeDays <= freshness.thresholdDays
                ? 4.2 + Math.max(0, 0.8 - freshness.p90AgeDays / (freshness.thresholdDays * 2))
                : Math.max(0.8, 3.2 - (freshness.p90AgeDays - freshness.thresholdDays) / 20),
            0,
            5
        );
        return buildDimensionResult(
            def,
            score,
            confidenceFromSignals(3),
            [
                freshness.summary,
                `Freshness hard gate: ${freshness.hardGatePass ? 'pass' : 'fail'} (threshold ${freshness.thresholdDays} days).`,
                `Dated pages: ${freshness.datedPageCount}/${freshness.pageCount}.`,
            ],
            !freshness.hardGatePass
        );
    }

    const lagDays = Number(input?.meta?.dataLagDays);
    const trendDays = Number(input?.kpiTrend?.days?.length || 0);
    const hasTimestamp = Boolean(input?.meta?.timestamp);

    let score = 1.5;
    if (Number.isFinite(lagDays)) {
        if (lagDays <= 2) score += 2.4;
        else if (lagDays <= 7) score += 1.5;
        else if (lagDays <= 14) score += 0.8;
        else score += 0.2;
    }
    if (trendDays >= 28) score += 0.8;
    if (hasTimestamp) score += 0.3;

    return buildDimensionResult(def, clamp(score, 0, 5), confidenceFromSignals(3), [
        `Data lag (days): ${Number.isFinite(lagDays) ? lagDays : 'Not verifiable'}.`,
        `Trend history days: ${trendDays}.`,
        `Snapshot timestamp present: ${hasTimestamp ? 'yes' : 'no'}.`,
    ]);
}

function evaluateCitationProvenance(input) {
    const def = DIMENSIONS[5];
    const aiMeta = input?.aiResultMeta || null;
    const payloadMeta = input?.payloadMeta || null;
    const diagnosis = input?.diagnosis || null;

    const hasSourceMeta = Boolean(aiMeta?.source || aiMeta?.model);
    const hasSchemaMeta = Boolean(payloadMeta?.schemaVersion);
    const hasConfidence = Boolean(diagnosis?.confidence);

    const score = clamp((hasSourceMeta ? 2 : 0.8) + (hasSchemaMeta ? 1.6 : 0.5) + (hasConfidence ? 1.2 : 0.6), 0, 5);

    return buildDimensionResult(def, score, confidenceFromSignals(3), [
        `AI source/model metadata: ${hasSourceMeta ? 'present' : 'missing'}.`,
        `Payload schema metadata: ${hasSchemaMeta ? 'present' : 'missing'}.`,
        `Diagnosis confidence annotation: ${hasConfidence ? 'present' : 'missing'}.`,
    ]);
}

function evaluateDiscoveryInfrastructure(input) {
    const def = DIMENSIONS[6];
    const discovery = input?.discoverySignals || null;

    if (!discovery) {
        return buildDimensionResult(
            def,
            1,
            'Low',
            ['Not verifiable: robots/sitemap/llms artifacts were not fetched for this tenant in payload.'],
            true
        );
    }

    const robots = Boolean(discovery?.robots?.ok);
    const sitemap = Boolean(discovery?.sitemap?.ok);
    const llms = Boolean(
        discovery?.llms?.ok || discovery?.llmsFull?.ok || discovery?.llmsIndex?.ok
    );
    const score = clamp((robots ? 1.8 : 0.2) + (sitemap ? 1.8 : 0.2) + (llms ? 1.4 : 0.2), 0, 5);

    return buildDimensionResult(def, score, confidenceFromSignals(3), [
        `robots.txt reachable: ${robots}.`,
        `sitemap.xml reachable: ${sitemap}.`,
        `llms artifact reachable: ${llms}.`,
    ]);
}

function evaluateMonitoringRigor(input) {
    const def = DIMENSIONS[7];
    const payloadMeta = input?.payloadMeta || null;
    const hasContracts = Boolean(payloadMeta?.schemaVersion);
    const hasOwnershipRollups = Boolean(input?.ownershipTrendline?.rollups?.daily?.groups);
    const hasActionContracts = Array.isArray(input?.ranked) && input.ranked.some((r) => r?.contractHypothesis || r?.contractDueAt);

    const score = clamp((hasContracts ? 2 : 0.6) + (hasOwnershipRollups ? 2 : 0.5) + (hasActionContracts ? 1 : 0.4), 0, 5);

    return buildDimensionResult(def, score, confidenceFromSignals(3), [
        `Payload contract metadata: ${hasContracts ? 'present' : 'missing'}.`,
        `Ownership rollups available: ${hasOwnershipRollups ? 'yes' : 'no'}.`,
        `Action contract traces: ${hasActionContracts ? 'yes' : 'no'}.`,
    ]);
}

function evaluateExternalConsensus(input) {
    const def = DIMENSIONS[8];
    const referrers = input?.siteStats?.cfReferrers || [];

    if (!Array.isArray(referrers) || referrers.length === 0) {
        return buildDimensionResult(
            def,
            1.3,
            'Low',
            ['Not verifiable: no referrer telemetry for LinkedIn/Reddit/YouTube in current payload.'],
            true
        );
    }

    const domains = referrers.map((r) => splitReferrerDomain(r?.referrer || r?.domain || r?.url || ''));
    const hasLinkedIn = domains.some((d) => d.includes('linkedin.'));
    const hasReddit = domains.some((d) => d.includes('reddit.'));
    const hasYouTube = domains.some((d) => d.includes('youtube.') || d.includes('youtu.be'));
    const present = [hasLinkedIn, hasReddit, hasYouTube].filter(Boolean).length;

    return buildDimensionResult(def, clamp(1 + present * 1.3, 0, 5), confidenceFromSignals(2), [
        `LinkedIn evidence: ${hasLinkedIn}.`,
        `Reddit evidence: ${hasReddit}.`,
        `YouTube evidence: ${hasYouTube}.`,
    ]);
}

function evaluateVolatilityMeasurement(input) {
    const def = DIMENSIONS[9];
    const trendDays = Number(input?.kpiTrend?.days?.length || 0);
    const hasDaily = Boolean(input?.ownershipTrendline?.rollups?.daily?.groups);
    const hasWeekly = Boolean(input?.ownershipTrendline?.rollups?.weekly?.groups);
    const hasMonthly = Boolean(input?.ownershipTrendline?.rollups?.monthly?.groups);

    const score = clamp((trendDays >= 28 ? 2 : trendDays >= 7 ? 1 : 0.4) + (hasDaily ? 1.2 : 0.2) + (hasWeekly ? 1 : 0.2) + (hasMonthly ? 0.8 : 0.2), 0, 5);

    return buildDimensionResult(def, score, confidenceFromSignals(3), [
        `Trend days available: ${trendDays}.`,
        `Ownership rollups present (daily/weekly/monthly): ${hasDaily}/${hasWeekly}/${hasMonthly}.`,
    ]);
}

function buildFindings(dimensions) {
    const findings = [];
    let idCounter = 1;

    for (const d of dimensions) {
        if (d.score > AEO_READINESS.findingThresholds.includeMaxScore) continue;
        const severity = severityFromScore(d.score);
        findings.push({
            id: `AEO-${String(idCounter).padStart(3, '0')}`,
            severity,
            dimension: d.name,
            issue:
                d.notVerifiable
                    ? `${d.name} is not verifiable from current telemetry.`
                    : `${d.name} is underperforming (${d.score.toFixed(1)}/5).`,
            evidence: d.evidence,
            impact:
                d.notVerifiable
                    ? 'Blind spot in AEO evaluation may hide regressions and false positives.'
                    : 'This reduces answer extraction reliability and sustained answer-engine visibility.',
            recommendation: d.notVerifiable
                ? 'Add automated instrumentation and contract checks so this dimension can be measured continuously.'
                : 'Add a hard remediation task in the weekly execution queue and enforce pass/fail validation in CI.',
            effort:
                d.notVerifiable || d.score > AEO_READINESS.findingThresholds.lowEffortMaxScore
                    ? 'M'
                    : 'L',
            expected_impact:
                d.score <= AEO_READINESS.findingThresholds.highImpactMaxScore ? 'H' : 'M',
        });
        idCounter += 1;
    }

    const severityOrder = { Critical: 4, High: 3, Medium: 2, Low: 1 };
    return findings.sort((a, b) => severityOrder[b.severity] - severityOrder[a.severity]);
}

function buildPlan() {
    return [
        {
            week: 'Week 1',
            actions: [
                'Implement hard AEO gates: schema validity, freshness SLO, and extraction checks in CI.',
                'Add discovery artifact checks (robots, sitemap, llms) with strict pass/fail output.',
                'Publish top-priority direct-answer pages with opening answer blocks and explicit update dates.',
            ],
            success_criteria: [
                'CI fails on missing required AEO contracts.',
                'Discovery checks report green for robots+sitemap and explicit status for llms artifacts.',
            ],
        },
        {
            week: 'Week 2',
            actions: [
                'Upgrade structural extractability with question-led sections and FAQ schema coverage on high-intent pages.',
                'Resolve all schema/JSON-LD validation failures and align visible content with structured data.',
            ],
            success_criteria: [
                'Question-intent coverage and FAQ extraction signals trend upward week over week.',
                'Zero schema validation errors on target page set.',
            ],
        },
        {
            week: 'Week 3',
            actions: [
                'Enforce freshness cadence and stale detection on claim-bearing pages.',
                'Attach provenance metadata and source integrity checks to AI-generated guidance.',
            ],
            success_criteria: [
                'p90 freshness target achieved for monitored answer pages.',
                'All guidance cards include source/provenance metadata.',
            ],
        },
        {
            week: 'Week 4',
            actions: [
                'Operationalize trend dashboards for mention/citation movement and volatility.',
                'Activate consensus-channel instrumentation for LinkedIn, Reddit, and YouTube.',
            ],
            success_criteria: [
                'Monthly trend dashboard available with retention/churn metrics.',
                'Consensus-channel signals captured and visible in evaluation output.',
            ],
        },
    ];
}

function buildValidationChecks() {
    return [
        'npm run ci:aeo:contracts',
        'npm run ci:aeo:schema-parity',
        'npm run ci:aeo:freshness-slo',
        'npm run ci:cockpit:quality-gates',
        'npm run validate:no-trigger -- --strict-health',
        'Pass criteria: all AEO dimensions computed, weights sum to 100, and no critical contract failures.',
    ];
}

export function evaluateAeoReadiness(input = {}) {
    const schemaParity = evaluateSchemaPageParity(input?.contentAudit);
    const freshnessSlo = evaluateFreshnessSlo(input?.contentAudit);

    const sourceReadiness = evaluatePillarSourceReadiness(input);
    const dimensionAvailability = evaluateAeoDimensionAvailability(sourceReadiness.sourceStates);

    const dimensions = [
        evaluateDirectAnswerArchitecture(input),
        evaluateContextualCoverage(input),
        evaluateStructuralExtractability(input),
        evaluateStructuredDataQuality(input),
        evaluateFreshnessRecency(input),
        evaluateCitationProvenance(input),
        evaluateDiscoveryInfrastructure(input),
        evaluateMonitoringRigor(input),
        evaluateExternalConsensus(input),
        evaluateVolatilityMeasurement(input),
    ].map((dimension) => applySourceAwareDimensionCaps(dimension, dimensionAvailability[dimension.key]));

    const overallScoreRaw = Number(
        dimensions.reduce((sum, d) => sum + d.weightedScore, 0).toFixed(2)
    );

    const aeoPillar = sourceReadiness.pillars.find((pillar) => pillar.id === 'aeo');
    const overallMeasurementState = aeoPillar?.measurementState || SOURCE_MEASUREMENT_STATE.ESTIMATED;
    const availability = {
        measurementState: overallMeasurementState,
        confidenceCap:
            overallMeasurementState === SOURCE_MEASUREMENT_STATE.MEASURED
                ? 'High'
                : overallMeasurementState === SOURCE_MEASUREMENT_STATE.ESTIMATED
                    ? 'Medium'
                    : 'Low',
        overallScoreCap:
            overallMeasurementState === SOURCE_MEASUREMENT_STATE.MEASURED
                ? 100
                : overallMeasurementState === SOURCE_MEASUREMENT_STATE.ESTIMATED
                    ? AEO_READINESS.confidenceCaps.estimatedOverallMaxScore
                    : AEO_READINESS.confidenceCaps.notVerifiableOverallMaxScore,
        missingSourceIds: aeoPillar?.missingSourceIds || [],
    };

    const overallScore = Number(Math.min(overallScoreRaw, availability.overallScoreCap).toFixed(2));

    const readiness =
        overallScore >= AEO_READINESS.readinessThresholds.readyMin
            ? 'Ready'
            : overallScore >= AEO_READINESS.readinessThresholds.partialMin
                ? 'Partially Ready'
                : 'Not Ready';

    const sorted = [...dimensions].sort((a, b) => b.score - a.score);
    const topStrengths = sorted.slice(0, 5).map((d) => `${d.name} (${d.score.toFixed(1)}/5)`);
    const topRisks = [...sorted]
        .reverse()
        .slice(0, 5)
        .map((d) => {
            const stateTag =
                d.measurementState === SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE
                    ? ', Unavailable (source missing)'
                    : d.measurementState === SOURCE_MEASUREMENT_STATE.ESTIMATED
                        ? ', Estimated'
                        : '';
            return `${d.name} (${d.score.toFixed(1)}/5${stateTag})`;
        });

    const findings = buildFindings(dimensions);

    if (schemaParity.available && !schemaParity.hardGatePass) {
        findings.unshift({
            id: AEO_READINESS.criticalGateFindingIds.schemaParity,
            severity: 'Critical',
            dimension: 'Structured data quality',
            issue: 'Schema-page parity hard gate failed.',
            evidence: [schemaParity.summary],
            impact: 'Invalid or placeholder schema can produce incorrect answer snippets and trust loss.',
            recommendation: 'Fix invalid/placeholder schema blocks and ensure FAQ schema parity before rollout.',
            effort: 'M',
            expected_impact: 'H',
        });
    }

    if (freshnessSlo.available && !freshnessSlo.hardGatePass) {
        findings.unshift({
            id: AEO_READINESS.criticalGateFindingIds.freshnessP90,
            severity: 'Critical',
            dimension: 'Freshness and recency mechanisms',
            issue: `Freshness p90 hard gate failed (${freshnessSlo.p90AgeDays}d > ${freshnessSlo.thresholdDays}d).`,
            evidence: [freshnessSlo.summary],
            impact: 'Stale content lowers answer eligibility for recency-sensitive prompts.',
            recommendation: 'Update stale claim-bearing pages and enforce freshness SLO in every publish cycle.',
            effort: 'L',
            expected_impact: 'H',
        });
    }

    const hasContentAuditSource = Boolean(
        sourceReadiness.sourceStates?.contentAudit?.active
    );
    const schemaParitySummary = hasContentAuditSource
        ? schemaParity?.summary || 'Not verifiable'
        : 'Unavailable (source missing)';
    const freshnessSummary = hasContentAuditSource
        ? freshnessSlo?.summary || 'Not verifiable'
        : 'Unavailable (source missing)';

    return {
        frameworkVersion: '2026-04-aeo-v2',
        overallScoreRaw,
        overallScore,
        readiness,
        availability,
        dimensions,
        topStrengths,
        topRisks,
        findings,
        plan30Day: buildPlan(),
        validationChecks: buildValidationChecks(),
        hardGates: {
            schemaParity: {
                pass: hasContentAuditSource ? Boolean(schemaParity?.hardGatePass) : false,
                summary: schemaParitySummary,
                measurementState: hasContentAuditSource
                    ? SOURCE_MEASUREMENT_STATE.MEASURED
                    : SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE,
                missingSourceIds: hasContentAuditSource ? [] : ['contentAudit'],
            },
            freshnessP90: {
                pass: hasContentAuditSource ? Boolean(freshnessSlo?.hardGatePass) : false,
                summary: freshnessSummary,
                measurementState: hasContentAuditSource
                    ? SOURCE_MEASUREMENT_STATE.MEASURED
                    : SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE,
                missingSourceIds: hasContentAuditSource ? [] : ['contentAudit'],
            },
        },
        sourceReadiness,
        coverage: {
            notVerifiableDimensions: dimensions
                .filter((d) => d.measurementState === SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE)
                .map((d) => d.name),
            notVerifiableDimensionKeys: dimensions
                .filter((d) => d.measurementState === SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE)
                .map((d) => d.key),
        },
    };
}

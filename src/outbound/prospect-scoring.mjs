import {
    SCORING_CRITERIA,
    TARGET_INDUSTRIES,
    SEO_RELEVANT_TECH,
    isPersonalEmail,
    QUALIFICATION_BANDS,
    INTENT_BANDS,
    QUALIFICATION_THRESHOLD,
} from '../config/outbound-constants.mjs';

export const SCORING_MODEL_VERSION = 'prospect-scoring-v2';

const SWEET_SPOT_EMPLOYEE_RANGES = new Set(['1-10', '11-50', '51-200']);
const CONTENT_KEYWORDS = ['blog', 'content', 'article', 'guide', 'resource', 'documentation', 'docs'];

const BLOCKED_DISCOVERY_DOMAINS = new Set([
    'google.com',
    'facebook.com',
    'twitter.com',
    'x.com',
    'linkedin.com',
    'instagram.com',
    'youtube.com',
    'wikipedia.org',
    'reddit.com',
    'github.com',
    'producthunt.com',
    'news.ycombinator.com',
    'medium.com',
    'wordpress.com',
    'blogspot.com',
    'tumblr.com',
    'substack.com',
    'mailchimp.com',
]);

function toLowerText(...parts) {
    return parts
        .filter((part) => part !== null && part !== undefined)
        .map((part) => String(part))
        .join(' ')
        .toLowerCase();
}

function parseTechStack(input) {
    if (!input) {
        return [];
    }
    if (Array.isArray(input)) {
        return input.map((value) => String(value).toLowerCase());
    }
    if (typeof input === 'string') {
        const trimmed = input.trim();
        if (!trimmed) {
            return [];
        }
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    return parsed.map((value) => String(value).toLowerCase());
                }
            } catch {
                // Fall through to CSV parsing.
            }
        }
        return trimmed
            .split(',')
            .map((value) => value.trim().toLowerCase())
            .filter(Boolean);
    }
    return [];
}

function isBlockedDiscoveryDomain(domain) {
    if (!domain || typeof domain !== 'string') {
        return true;
    }
    const clean = domain.toLowerCase().replace(/^www\./, '');
    if (BLOCKED_DISCOVERY_DOMAINS.has(clean)) {
        return true;
    }
    for (const blocked of BLOCKED_DISCOVERY_DOMAINS) {
        if (clean.endsWith(`.${blocked}`)) {
            return true;
        }
    }
    return false;
}

function buildConfidence(signalsHit, totalSignals) {
    if (totalSignals <= 0) {
        return 'low';
    }
    const ratio = signalsHit / totalSignals;
    if (ratio >= 0.7) {
        return 'high';
    }
    if (ratio >= 0.4) {
        return 'medium';
    }
    return 'low';
}

function scoreFromComponents(components) {
    let total = 0;
    let signalsHit = 0;
    for (const component of components) {
        if (component.hit) {
            total += component.weight;
            signalsHit++;
        }
    }
    return {
        total,
        signalsHit,
    };
}

export function scoreDiscoveryProspect(prospect) {
    const domain = String(prospect?.domain || '').trim().toLowerCase();
    const corpus = toLowerText(
        prospect?.company_name,
        prospect?.description,
        prospect?.industry,
        prospect?.tech_stack
    );

    const components = [
        {
            id: 'has_website',
            label: 'Has a usable website domain',
            weight: SCORING_CRITERIA.HAS_WEBSITE,
            hit: Boolean(domain) && !isBlockedDiscoveryDomain(domain),
        },
        {
            id: 'target_industry',
            label: 'Matches target SaaS/tech industry',
            weight: SCORING_CRITERIA.IS_SAAS_TECH,
            hit: TARGET_INDUSTRIES.some((kw) => corpus.includes(kw)),
        },
        {
            id: 'sweet_spot_size',
            label: 'In outbound sweet-spot employee range',
            weight: SCORING_CRITERIA.SWEET_SPOT_SIZE,
            hit: SWEET_SPOT_EMPLOYEE_RANGES.has(String(prospect?.employee_range || '')),
        },
        {
            id: 'business_email',
            label: 'Business contact email present',
            weight: SCORING_CRITERIA.HAS_CONTACT_EMAIL,
            hit:
                Boolean(prospect?.contact_email) &&
                !isPersonalEmail(String(prospect?.contact_email || '').toLowerCase()),
        },
        {
            id: 'recent_activity',
            label: 'Recent activity/source evidence present',
            weight: SCORING_CRITERIA.RECENTLY_ACTIVE,
            hit: Boolean(prospect?.source_url),
        },
        {
            id: 'content_signal',
            label: 'Content maturity signal detected',
            weight: SCORING_CRITERIA.HAS_CONTENT,
            hit: CONTENT_KEYWORDS.some((kw) => corpus.includes(kw)),
        },
        {
            id: 'seo_tech_signal',
            label: 'SEO-relevant technology signal detected',
            weight: SCORING_CRITERIA.SEO_TECH_STACK,
            hit: SEO_RELEVANT_TECH.some((tech) => corpus.includes(tech)),
        },
    ];

    const computed = scoreFromComponents(components);
    return {
        score: Math.max(0, Math.min(100, computed.total)),
        confidence: buildConfidence(computed.signalsHit, components.length),
        modelVersion: SCORING_MODEL_VERSION,
        stage: 'discovery',
        signalsHit: computed.signalsHit,
        maxSignals: components.length,
        components,
    };
}

export function scoreEnrichedProspect({
    audit,
    contacts,
    topics,
    angleCount = 0,
    techDeltaBoost = 0,
}) {
    const components = [
        {
            id: 'reachable_website',
            label: 'Website reachable with successful status',
            weight: 15,
            hit: Number(audit?.statusCode) >= 200 && Number(audit?.statusCode) < 400,
        },
        {
            id: 'audit_sweet_spot',
            label: 'Audit severity indicates a strong value proposition',
            weight: 20,
            hit: Number(audit?.score) >= 40 && Number(audit?.score) < 70,
        },
        {
            id: 'audit_high_need',
            label: 'Audit shows high remediation need',
            weight: 15,
            hit: Number(audit?.score) < 40,
        },
        {
            id: 'audit_low_need',
            label: 'Audit still leaves moderate improvement opportunities',
            weight: 10,
            hit: Number(audit?.score) >= 70 && Number(audit?.score) < 90,
        },
        {
            id: 'business_email',
            label: 'Business email extracted',
            weight: 20,
            hit: Boolean(contacts?.best) && !isPersonalEmail(String(contacts?.best || '').toLowerCase()),
        },
        {
            id: 'contact_depth',
            label: 'Multiple contact pages discovered',
            weight: 3,
            hit: Number(contacts?.pagesScanned || 0) >= 2,
        },
        {
            id: 'content_depth',
            label: 'Page has sufficient content depth',
            weight: 5,
            hit: Number(audit?.wordCount || 0) >= 500,
        },
        {
            id: 'schema_present',
            label: 'Structured data already present',
            weight: 3,
            hit: Array.isArray(audit?.schema) && audit.schema.length > 0,
        },
        {
            id: 'content_structure',
            label: 'Content hierarchy maturity detected',
            weight: 3,
            hit: Number(audit?.headings?.h2 || 0) >= 2,
        },
        {
            id: 'topic_relevance',
            label: 'Primary topical relevance detected',
            weight: 5,
            hit: Boolean(topics?.primaryTopic),
        },
        {
            id: 'competitive_niche',
            label: 'Topic competitiveness supports outbound value',
            weight: 5,
            hit: ['high', 'medium'].includes(String(topics?.competitiveness || '').toLowerCase()),
        },
        {
            id: 'topic_gap_opportunity',
            label: 'Topic gaps indicate expansion opportunities',
            weight: 5,
            hit: Number(topics?.missingTopics?.length || 0) > 3,
        },
        {
            id: 'tech_delta_boost',
            label: 'Recent tech stack changes increase outreach timing advantage',
            weight: Math.max(0, Number(techDeltaBoost || 0)),
            hit: Number(techDeltaBoost || 0) > 0,
        },
    ];

    const computed = scoreFromComponents(components);
    let total = computed.total;
    let multiplier = 1;
    if (angleCount >= 3) {
        multiplier = 1.3;
    } else if (angleCount >= 2) {
        multiplier = 1.15;
    }
    total = Math.round(total * multiplier);

    return {
        score: Math.max(0, Math.min(100, total)),
        confidence: buildConfidence(computed.signalsHit, components.length),
        modelVersion: SCORING_MODEL_VERSION,
        stage: 'enrichment',
        signalsHit: computed.signalsHit,
        maxSignals: components.length,
        angleCount,
        angleMultiplier: multiplier,
        components,
    };
}

export function mergeScoringIntoRawData(rawData, scorecard, maxLength = 2048) {
    let parsed = {};
    if (rawData && typeof rawData === 'string') {
        try {
            parsed = JSON.parse(rawData);
        } catch {
            parsed = { rawSnippet: rawData.slice(0, 400) };
        }
    } else if (rawData && typeof rawData === 'object') {
        parsed = rawData;
    }

    const payload = {
        ...parsed,
        scoring: {
            modelVersion: scorecard.modelVersion,
            stage: scorecard.stage,
            score: scorecard.score,
            confidence: scorecard.confidence,
            signalsHit: scorecard.signalsHit,
            maxSignals: scorecard.maxSignals,
            angleCount: scorecard.angleCount ?? null,
            angleMultiplier: scorecard.angleMultiplier ?? null,
            components: scorecard.components.map((component) => ({
                id: component.id,
                weight: component.weight,
                hit: component.hit,
            })),
        },
    };

    const json = JSON.stringify(payload);
    if (json.length <= maxLength) {
        return json;
    }
    // Keep explainability metadata even when truncating original payload details.
    const compact = {
        scoring: payload.scoring,
        truncated: true,
    };
    const compactJson = JSON.stringify(compact);
    if (compactJson.length <= maxLength) {
        return compactJson;
    }
    return compactJson.slice(0, maxLength - 3) + '...';
}

export function normalizeProspectTechStack(rawTechStack) {
    return parseTechStack(rawTechStack);
}

/**
 * Derive a qualification band label from a numeric prospect score.
 * Exported for use in outbound-payload.mjs and ICP scoring adapters.
 * @param {number|null|undefined} score
 * @returns {string}
 */
export function deriveQualificationBand(score) {
    const s = Number(score ?? 0);
    if (s >= 80) return QUALIFICATION_BANDS.HOT;
    if (s >= 60) return QUALIFICATION_BANDS.WARM;
    if (s >= QUALIFICATION_THRESHOLD) return QUALIFICATION_BANDS.QUALIFIED;
    return QUALIFICATION_BANDS.BELOW;
}

/**
 * Derive an intent band label from scoring components and tech stack delta.
 *
 * High intent signals:
 *   - Tech stack churn (had an SEO tool that disappeared)
 *   - Multiple strong scoring components hit (signalsHit / maxSignals >= 0.75)
 *
 * Moderate intent:
 *   - SEO-relevant tech present or content site
 *   - signalsHit / maxSignals >= 0.4
 *
 * Passive: everything else.
 *
 * @param {object|null|undefined} scorecard — Result of scoreEnrichedProspect() or scoreDiscoveryProspect()
 * @param {boolean} [techDeltaBoost=false] — True if prev_tech_stack showed tool churn
 * @returns {string}
 */
export function deriveIntentBand(scorecard, techDeltaBoost = false) {
    if (!scorecard) return INTENT_BANDS.PASSIVE;

    // Tool churn is the strongest single intent signal
    if (techDeltaBoost) return INTENT_BANDS.HIGH;

    const signalsHit = Number(scorecard.signalsHit ?? 0);
    const maxSignals = Number(scorecard.maxSignals ?? 1);
    const ratio = maxSignals > 0 ? signalsHit / maxSignals : 0;

    const components = Array.isArray(scorecard.components) ? scorecard.components : [];
    const seoTechHit = components.some((c) => c.id === 'seo_tech_signal' && c.hit);
    const contentHit = components.some((c) => c.id === 'content_signal' && c.hit);
    const topicHit = components.some((c) => c.id === 'topic_relevance' && c.hit);

    if (ratio >= 0.75) return INTENT_BANDS.HIGH;
    if (ratio >= 0.4 || seoTechHit || contentHit || topicHit) return INTENT_BANDS.MODERATE;
    return INTENT_BANDS.PASSIVE;
}

/**
 * Apply historical conversion-rate feedback to a base prospect score.
 *
 * Uses the outbound:campaign:conversion-summary KV artifact (written weekly
 * by _computeOutboundBatchStats in scheduled-handler.mjs) to up/down-weight
 * prospects based on how well their discovery source has historically converted.
 *
 * Multiplier range: 0.8 (source converts <5%) to 1.2 (source converts >30%).
 * If no conversion data exists, returns the base score unchanged.
 *
 * @param {number} baseScore
 * @param {string} source - prospect discovery source (e.g. 'producthunt', 'reddit', 'hn')
 * @param {Object|null} conversionSummary - Map of source → rate (0-1) from KV
 * @returns {number} Adjusted score clamped to [0, 100]
 */
export function applyConversionRateBoost(baseScore, source, conversionSummary) {
    if (!conversionSummary || typeof conversionSummary !== 'object' || !source) {
        return Math.max(0, Math.min(100, baseScore));
    }

    const rate = conversionSummary[source];
    if (rate === undefined || rate === null || !Number.isFinite(rate)) {
        return Math.max(0, Math.min(100, baseScore));
    }

    const clampedRate = Math.max(0, Math.min(1, rate));
    let multiplier = 1.0;
    if (clampedRate >= 0.3) {
        multiplier = 1.2;
    } else if (clampedRate >= 0.15) {
        multiplier = 1.1;
    } else if (clampedRate < 0.05) {
        multiplier = 0.8;
    } else if (clampedRate < 0.1) {
        multiplier = 0.9;
    }

    return Math.max(0, Math.min(100, Math.round(baseScore * multiplier)));
}

/**
 * Apply ICP pattern boost to prospect score based on industry/tech stack match.
 * If prospect's industry is in topIndustries or tech stack overlaps with topTechStack,
 * apply a 1.1x multiplier (10% boost). If both match, apply 1.2x (20% boost).
 *
 * @param {number} baseScore — Original prospect score (0-100)
 * @param {object|null|undefined} prospect — Prospect with industry and tech_stack fields
 * @param {object|null|undefined} icpPattern — ICP artifact with topIndustries and topTechStack arrays
 * @returns {number} Adjusted score (0-100)
 */
export function applyIcpPatternBoost(baseScore, prospect, icpPattern) {
    if (!icpPattern || !prospect) {
        return Math.max(0, Math.min(100, baseScore));
    }

    let industryMatch = false;
    let techMatch = false;

    // Check industry match
    if (Array.isArray(icpPattern.topIndustries) && icpPattern.topIndustries.length > 0) {
        const prospectIndustry = String(prospect.industry || '').trim().toLowerCase();
        if (prospectIndustry) {
            industryMatch = icpPattern.topIndustries.some((item) => {
                const icpIndustry = String(item?.value || '').trim().toLowerCase();
                return prospectIndustry === icpIndustry;
            });
        }
    }

    // Check tech stack match
    if (Array.isArray(icpPattern.topTechStack) && icpPattern.topTechStack.length > 0) {
        const prospectTech = parseTechStack(prospect.tech_stack);
        if (prospectTech.length > 0) {
            techMatch = icpPattern.topTechStack.some((item) => {
                const icpTech = String(item?.value || '').trim().toLowerCase();
                return prospectTech.some((pt) => pt === icpTech);
            });
        }
    }

    // Apply multiplier based on matches
    let multiplier = 1.0;
    if (industryMatch && techMatch) {
        multiplier = 1.2; // Both match: 20% boost
    } else if (industryMatch || techMatch) {
        multiplier = 1.1; // One match: 10% boost
    }

    return Math.max(0, Math.min(100, Math.round(baseScore * multiplier)));
}

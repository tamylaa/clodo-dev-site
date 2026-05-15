/**
 * Data Health Scoring — Contact Portfolio Analysis
 * 
 * Computes portfolio health across five contact data buckets:
 * - Free: Publicly sourced, zero acquisition cost
 * - Responsive: Generated through engagement cycles
 * - Paid: Purchased from data vendors
 * - Partner: From institutional relationships
 * - Referred: Socially transmitted by individuals
 * 
 * Each bucket has a quality score (0-100) and a volume ceiling indicator.
 * Portfolio score normalizes all buckets into a single 0-100 metric.
 */

/**
 * Dimension scores for a contact bucket
 * Each dimension is scored 0-5 and has a weight in the quality computation
 */
const DIMENSION_SPECS = {
    intentSignal: { weight: 0.30, label: 'Intent Signal', scores: { free: 1, responsive: 4, paid: 1, partner: 3, referred: 5 } },
    accuracy: { weight: 0.25, label: 'Accuracy', scores: { free: 2, responsive: 5, paid: 3, partner: 4, referred: 5 } },
    currentness: { weight: 0.20, label: 'Currentness', scores: { free: 2, responsive: 5, paid: 2, partner: 3, referred: 4 } },
    difficultyValue: { weight: 0.15, label: 'Difficulty Value', scores: { free: 1, responsive: 3, paid: 2, partner: 4, referred: 5 } },
    reachVelocity: { weight: 0.10, label: 'Reach Velocity', scores: { free: 4, responsive: 3, paid: 5, partner: 3, referred: 2 } },
};

/**
 * Dummy content model for UI preview.
 * This is intentional placeholder content until real attribution joins are wired.
 */
const BUCKET_CONTENT = {
    free: {
        title: 'Free Contacts',
        subtitle: 'Zero-cost, publicly sourced',
        narrative: 'Boost coverage with free data.',
        actionLabel: 'Get Free Data',
        displayScore: 84,
    },
    responsive: {
        title: 'Responsive Contacts',
        subtitle: 'Generated via outreach',
        narrative: 'Capture high-quality responsive data.',
        actionLabel: 'Capture Responses',
        displayScore: 45,
    },
    paid: {
        title: 'Paid Contacts',
        subtitle: 'Vendor-purchased, thin signal',
        narrative: 'Expand reach with paid data.',
        actionLabel: 'Buy Data',
        displayScore: 72,
    },
};

/** Portfolio weight multiplier for each bucket type */
const BUCKET_WEIGHTS = {
    free: 0.8,
    responsive: 1.4,
    paid: 0.9,
    partner: 1.1,
    referred: 1.5,
};

/** Volume ceiling ceiling pip count (max 5) for each bucket */
const VOLUME_CEILINGS = {
    free: 5,
    responsive: 3,
    paid: 4,
    partner: 2,
    referred: 1,
};

/** Bucket states */
const BUCKET_STATES = {
    INACTIVE: 'inactive',
    BUILDING: 'building',
    ACTIVE: 'active',
};

/**
 * Source tables behind the Data Health explainability layer.
 * These are the actual persistence surfaces the UI should reference.
 */
const DATA_HEALTH_SOURCE_TABLES = [
    {
        table: 'contact_attribution_touches',
        label: 'Touch provenance',
        role: 'Observed source events',
        strengths: [
            'Captures channel, source, medium, campaign, referrer, country, and confidence per touch.',
            'Provides the rawest signal for recency, reach, and identity quality.',
        ],
        weaknesses: [
            'Only useful when upstream tracking actually writes touches.',
            'Sparse identity or missing UTM/referrer fields reduce explainability.',
        ],
        improve: 'Instrument every outbound and inbound touch, normalize UTMs, and enrich referrer/source capture.',
    },
    {
        table: 'contact_conversion_events',
        label: 'Conversion outcomes',
        role: 'Observed revenue or signup events',
        strengths: [
            'Provides the clearest proof that a contact path led to action.',
            'Supports value, type, and correlation analysis across conversion workflows.',
        ],
        weaknesses: [
            'Misses conversions that are not instrumented at the edge.',
            'Does not capture assisted influence unless a touch chain exists.',
        ],
        improve: 'Write every signup, purchase, and activation event into the conversion table with stable contact keys.',
    },
    {
        table: 'attribution_credit_snapshots',
        label: 'Attribution credit',
        role: 'Model output / explainability trail',
        strengths: [
            'Stores deterministic model outputs for first-touch, last-touch, linear, time-decay, and position-based views.',
            'Makes credit weights auditable and comparable across models.',
        ],
        weaknesses: [
            'Derived data can drift stale when recomputation lags.',
            'Only as accurate as the touch and conversion rows underneath it.',
        ],
        improve: 'Recompute credits on a reliable cadence and surface model freshness directly in the cockpit.',
    },
];

function buildDataHealthSourceProvenance(userData = {}) {
    const measurementReadiness = userData.measurementReadiness || null;
    const attribution = userData.attributionSummary || measurementReadiness?.attribution || null;
    const live = Boolean(attribution?.touches || attribution?.conversions || attribution?.creditedConversions);
    const windowDays = Number(attribution?.windowDays || 30);

    return {
        live,
        source: attribution?.source || 'preview-model',
        windowDays,
        summary: live
            ? `Live attribution summary from the last ${windowDays} days: ${Number(attribution.touches || 0)} touches, ${Number(attribution.conversions || 0)} conversions, ${Number(attribution.creditedConversions || 0)} credited conversions.`
            : 'Preview model only. Live attribution rows are not yet present in the cockpit payload, so the model is using static bucket heuristics.',
        totals: live
            ? {
                touches: Number(attribution.touches || 0),
                highConfidenceTouches: Number(attribution.highConfidenceTouches || 0),
                conversions: Number(attribution.conversions || 0),
                creditedConversions: Number(attribution.creditedConversions || 0),
                conversionCoverage: Number(attribution.conversionCoverage || 0),
                confidenceRatio: Number(attribution.confidenceRatio || 0),
                channelCoverage: Number(attribution.channelCoverage || 0),
            }
            : {
                touches: 0,
                highConfidenceTouches: 0,
                conversions: 0,
                creditedConversions: 0,
                conversionCoverage: 0,
                confidenceRatio: 0,
                channelCoverage: 0,
            },
        topChannels: Array.isArray(attribution?.topChannels) ? attribution.topChannels : [],
        modelMix: Array.isArray(attribution?.modelMix) ? attribution.modelMix : [],
        tables: DATA_HEALTH_SOURCE_TABLES.map((table) => ({
            ...table,
            live,
        })),
        improvementAgenda: live
            ? [
                'Raise source coverage by writing more touches into contact_attribution_touches.',
                'Increase conversion coverage so more outcomes map to a contact key.',
                'Keep attribution snapshots fresh by recomputing credit after major touch or conversion batches.',
            ]
            : [
                'Wire touch ingestion so source events land in contact_attribution_touches.',
                'Write conversion events into contact_conversion_events with stable contact keys.',
                'Recompute attribution credit snapshots once both event tables are populated.',
            ],
    };
}

/**
 * Compute quality score for a single bucket (0-100)
 * Quality = sum(dimension_score * weight) where dimension_score is normalized to 0-1
 */
function computeBucketQuality(bucketType) {
    const specs = DIMENSION_SPECS;
    let totalScore = 0;
    let totalWeight = 0;

    for (const [_dimensionKey, dimensionSpec] of Object.entries(specs)) {
        const dimensionScore = dimensionSpec.scores[bucketType] || 0;
        const normalizedScore = dimensionScore / 5; // Normalize to 0-1
        totalScore += normalizedScore * dimensionSpec.weight;
        totalWeight += dimensionSpec.weight;
    }

    return totalWeight > 0 ? Math.round((totalScore / totalWeight) * 100) : 0;
}

/**
 * Compute portfolio score from bucket states and qualities
 * Portfolio score = sum(bucket_quality * bucket_weight) / sum(active_bucket_weights)
 * Inactive buckets contribute 0, building contributes 50% of their weight
 */
function computePortfolioScore(buckets) {
    let weightedSum = 0;
    let activeWeightSum = 0;

    for (const bucket of buckets) {
        const bucketType = bucket.type; // 'free', 'responsive', etc.
        const state = bucket.state || BUCKET_STATES.INACTIVE;
        const quality = bucket.quality || computeBucketQuality(bucketType);
        const weight = BUCKET_WEIGHTS[bucketType] || 1;

        if (state === BUCKET_STATES.ACTIVE) {
            weightedSum += (quality / 100) * weight;
            activeWeightSum += weight;
        } else if (state === BUCKET_STATES.BUILDING) {
            weightedSum += (quality / 100) * weight * 0.5;
            activeWeightSum += weight * 0.5;
        }
        // INACTIVE contributes nothing
    }

    if (activeWeightSum === 0) {
        return 0;
    }
    return Math.round((weightedSum / activeWeightSum) * 100);
}

/**
 * Identify the primary constraint (highest-value gap)
 * Priority: referred first, responsive, partner, free, paid
 * Within same priority, building ranks above inactive
 */
function identifyPrimaryConstraint(buckets) {
    const priorityOrder = ['referred', 'responsive', 'partner', 'free', 'paid'];
    const stateRank = { active: 3, building: 2, inactive: 1 };

    let bestGap = null;
    let bestScore = -Infinity;

    for (const bucketType of priorityOrder) {
        const bucket = buckets.find(b => b.type === bucketType);
        if (!bucket) {
            continue;
        }

        const state = bucket.state || BUCKET_STATES.INACTIVE;
        const isGap = state !== BUCKET_STATES.ACTIVE;

        if (isGap) {
            const score = priorityOrder.indexOf(bucketType) * 1000 + stateRank[state];
            if (score > bestScore) {
                bestScore = score;
                bestGap = bucket;
            }
        }
    }

    return bestGap;
}

/**
 * Assess portfolio balance
 * Returns: { balanceStatus, rationale }
 * - volume-heavy: intent signal avg < 0.35, volume ceiling avg high
 * - high-quality-dry: intent avg > 0.70, volume avg < 0.35
 * - well-balanced: 4+ buckets active or mixed metrics
 */
function assessPortfolioBalance(buckets) {
    const activeBuckets = buckets.filter(b => b.state === BUCKET_STATES.ACTIVE);

    if (activeBuckets.length === 0) {
        return { status: 'inactive', rationale: 'No active contact sources detected.' };
    }

    if (activeBuckets.length >= 4) {
        return { status: 'well-balanced', rationale: 'Portfolio spans four or more contact sources.' };
    }

    // Compute average intent signal and volume ceiling across active buckets
    const intentSignals = activeBuckets.map(b => {
        const intentScore = DIMENSION_SPECS.intentSignal.scores[b.type] || 0;
        return intentScore / 5;
    });
    const volumeCeilings = activeBuckets.map(b => {
        return VOLUME_CEILINGS[b.type] || 0 / 5;
    });

    const intentAvg = intentSignals.reduce((a, b) => a + b, 0) / Math.max(1, intentSignals.length);
    const volumeAvg = volumeCeilings.reduce((a, b) => a + b, 0) / Math.max(1, volumeCeilings.length);

    if (intentAvg < 0.35) {
        return { status: 'volume-heavy', rationale: 'High reach but low intent signal. Contacts lack readiness indicators.' };
    }
    if (intentAvg > 0.70 && volumeAvg < 0.35) {
        return { status: 'high-quality-dry', rationale: 'High-quality but limited volume. Will deplete quickly.' };
    }

    return { status: 'mixed', rationale: 'Portfolio has mixed intent and volume characteristics.' };
}

/**
 * Generate actionable nudge based on portfolio state
 */
function generateNudge(primaryConstraint, _portfolioScore, _activeBucketCount) {
    if (!primaryConstraint) {
        return {
            title: 'Portfolio Complete',
            copy: 'All five contact sources are active. Focus now on quality and engagement velocity.',
            action: 'Review responsive data capture and outreach velocity.',
            buttonLabel: 'Check cycles',
        };
    }

    const { type: bucketType, state } = primaryConstraint;

    if (state === BUCKET_STATES.INACTIVE) {
        const copies = {
            referred: `Add referred contacts through partnership programs. Each referral carries 1.5× weight in your portfolio.`,
            responsive: `Capture responsive contacts from engagement cycles. These carry the highest accuracy signal (1.4× weight).`,
            partner: `Unlock partner channels through co-marketing or integrations (1.1× weight).`,
            free: `Bootstrap with free sources while building owned channels. Foundation play (0.8× weight).`,
            paid: `Purchase from reputable vendors for volume. Highest velocity acquisition (0.9× weight).`,
        };
        return {
            title: `Activate ${bucketType.charAt(0).toUpperCase() + bucketType.slice(1)} Contacts`,
            copy: copies[bucketType] || 'Activate this contact source.',
            action: `Start ${bucketType} program this week.`,
            buttonLabel: `Activate ${bucketType}`,
        };
    }

    if (state === BUCKET_STATES.BUILDING) {
        const copies = {
            referred: `Referral program is in motion. Systematize the referral capture process to scale quality contacts.`,
            responsive: `Responsive capture is running. Accelerate engagement cycles to increase responsive data volume.`,
            partner: `Partner program launched. Expand partner relationships to increase quality contact flow.`,
            free: `Free data collection started. Establish regular capture cadence to maintain baseline reach.`,
            paid: `Paid vendor relationship initiated. Validate bounce rate and compliance weekly.`,
        };
        return {
            title: `Accelerate ${bucketType.charAt(0).toUpperCase() + bucketType.slice(1)} Capture`,
            copy: copies[bucketType] || 'Accelerate this program.',
            action: `Scale ${bucketType} capture process.`,
            buttonLabel: `Scale process`,
        };
    }

    return {
        title: 'Review Data Quality',
        copy: 'All active sources are now running. Audit contact accuracy and engagement signals weekly.',
        action: 'Review quality metrics and refresh decay.',
        buttonLabel: 'View metrics',
    };
}

function buildPrimaryOutcome(primaryConstraint, sourceProvenance) {
    const liveConfidence = sourceProvenance?.live ? 'measured' : 'inferred';
    if (!primaryConstraint) {
        return {
            title: 'Keep quality ahead of volume',
            summary: 'Your sources are active. Focus on responsive capture and conversion quality this week.',
            actionLabel: 'Review responsive capture',
            action: 'review responsive capture and conversion quality',
            bucketType: 'responsive',
            confidence: liveConfidence,
        };
    }

    if (primaryConstraint.type === 'free') {
        return {
            title: 'Acquire free contacts now',
            summary: 'Add net-new reach quickly, then monitor intent and engagement so quality keeps pace.',
            actionLabel: 'Acquire free data',
            action: 'acquire free data and monitor quality',
            bucketType: 'free',
            confidence: liveConfidence,
        };
    }

    return {
        title: `Activate ${primaryConstraint.type} pipeline`,
        summary: `This bucket is the largest constraint on portfolio quality right now.`,
        actionLabel: `Start ${primaryConstraint.type}`,
        action: `start ${primaryConstraint.type} pipeline`,
        bucketType: primaryConstraint.type,
        confidence: liveConfidence,
    };
}

function buildExecutableRecommendations(primaryConstraint) {
    const recommendations = [];
    if (primaryConstraint?.type === 'free') {
        recommendations.push({ label: 'Acquire free data', action: 'acquire_free_data', bucketType: 'free' });
    }
    recommendations.push({ label: 'Review source chain in AI', action: 'review_source_chain', bucketType: primaryConstraint?.type || 'free' });
    recommendations.push({ label: 'Improve instrumentation next', action: 'improve_instrumentation', bucketType: 'responsive' });
    return recommendations;
}

/**
 * Build complete Data Health scorecard
 * Accepts userData or mock data with optional contact bucket states
 * Returns comprehensive portfolio diagnostics
 */
export function buildDataHealthScorecard(userData = {}) {
    // Default bucket configuration - can be overridden from userData
    const defaultBuckets = [
        { type: 'free', state: BUCKET_STATES.INACTIVE, count: 0 },
        { type: 'responsive', state: BUCKET_STATES.INACTIVE, count: 0 },
        { type: 'paid', state: BUCKET_STATES.BUILDING, count: 0 },
        { type: 'partner', state: BUCKET_STATES.INACTIVE, count: 0 },
        { type: 'referred', state: BUCKET_STATES.INACTIVE, count: 0 },
    ];

    // Allow override from userData if provided
    const contactBuckets = userData.contactDataBuckets || defaultBuckets;

    // Ensure all buckets have quality scores
    const bucketsWithQuality = contactBuckets.map(bucket => ({
        ...bucket,
        quality: bucket.quality !== undefined
            ? bucket.quality
            : (BUCKET_CONTENT[bucket.type]?.displayScore ?? computeBucketQuality(bucket.type)),
        volumeCeiling: VOLUME_CEILINGS[bucket.type] || 0,
        weight: BUCKET_WEIGHTS[bucket.type] || 1,
        title: BUCKET_CONTENT[bucket.type]?.title || `${bucket.type} contact data`,
        subtitle: BUCKET_CONTENT[bucket.type]?.subtitle || '',
        narrative: BUCKET_CONTENT[bucket.type]?.narrative || '',
        actionLabel: BUCKET_CONTENT[bucket.type]?.actionLabel || `Start ${bucket.type}`,
    }));

    const portfolioScore = computePortfolioScore(bucketsWithQuality);
    const primaryConstraint = identifyPrimaryConstraint(bucketsWithQuality);
    const balanceAssessment = assessPortfolioBalance(bucketsWithQuality);
    const nudge = generateNudge(primaryConstraint, portfolioScore, bucketsWithQuality.filter(b => b.state === BUCKET_STATES.ACTIVE).length);
    const sourceProvenance = buildDataHealthSourceProvenance(userData);
    const primaryOutcome = buildPrimaryOutcome(primaryConstraint, sourceProvenance);
    const executableRecommendations = buildExecutableRecommendations(primaryConstraint);

    // Collect dimensions for each bucket for detail view
    const bucketDetails = bucketsWithQuality.map(bucket => {
        const dims = {};
        for (const [key, spec] of Object.entries(DIMENSION_SPECS)) {
            dims[key] = {
                score: spec.scores[bucket.type] || 0,
                max: 5,
                label: spec.label,
            };
        }
        return {
            ...bucket,
            dimensions: dims,
        };
    });

    return {
        isMockData: !sourceProvenance.live,
        dataSource: sourceProvenance.live ? 'attribution-d1' : 'dummy-preview',
        portfolioScore,
        portfolioStatus: portfolioScore < 30 ? 'low' : portfolioScore < 60 ? 'mixed' : 'healthy',
        buckets: bucketDetails,
        primaryConstraint,
        constraintLabel: primaryConstraint ? `${primaryConstraint.type} (${primaryConstraint.weight}× weight)` : 'None',
        balanceAssessment,
        nudge,
        primaryOutcome,
        executableRecommendations,
        metricConfidence: {
            source: sourceProvenance.live ? 'measured' : 'inferred',
            quality: sourceProvenance.live ? 'measured' : 'pending',
            impact: 'pending',
        },
        sourceProvenance,
        dimensionSpecs: DIMENSION_SPECS,
        bucketWeights: BUCKET_WEIGHTS,
    };
}

export { BUCKET_STATES, DIMENSION_SPECS, BUCKET_WEIGHTS, VOLUME_CEILINGS, BUCKET_CONTENT };

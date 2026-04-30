function finiteNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

function roundTo(value, digits) {
    if (!Number.isFinite(value)) {
        return 0;
    }
    const factor = 10 ** Math.max(0, Number(digits) || 0);
    return Math.round(value * factor) / factor;
}

export function buildAeoReadinessViewModel(aeoReadiness, options = {}) {
    if (!aeoReadiness || !Array.isArray(aeoReadiness.dimensions)) {
        return null;
    }

    const overallDigits = Number.isInteger(options.overallDigits) ? options.overallDigits : 1;
    const sourceActionLimit = Number.isInteger(options.sourceActionLimit) ? options.sourceActionLimit : 5;
    const riskLimit = Number.isInteger(options.riskLimit) ? options.riskLimit : 3;
    const findingLimit = Number.isInteger(options.findingLimit) ? options.findingLimit : 5;
    const weakDimensionThreshold = Number(options.weakDimensionThreshold) || 2.5;
    const weakDimensionLimit = Number.isInteger(options.weakDimensionLimit) ? options.weakDimensionLimit : 3;

    const overallScore = finiteNumber(aeoReadiness.overallScore);
    const overallRawScore = finiteNumber(aeoReadiness.overallScoreRaw || aeoReadiness.overallScore);

    return {
        overall: roundTo(overallScore, overallDigits),
        overallRaw: roundTo(overallRawScore, overallDigits),
        readiness: String(aeoReadiness.readiness || 'Not Ready'),
        dimensions: aeoReadiness.dimensions,
        risks: Array.isArray(aeoReadiness.topRisks) ? aeoReadiness.topRisks.slice(0, riskLimit) : [],
        findings: Array.isArray(aeoReadiness.findings) ? aeoReadiness.findings.slice(0, findingLimit) : [],
        availability: {
            measurementState: String(aeoReadiness?.availability?.measurementState || 'estimated'),
            confidenceCap: String(aeoReadiness?.availability?.confidenceCap || 'Medium'),
        },
        sourceActions: Array.isArray(aeoReadiness?.sourceReadiness?.prioritizedActions)
            ? aeoReadiness.sourceReadiness.prioritizedActions.slice(0, sourceActionLimit)
            : [],
        weakDimensions: aeoReadiness.dimensions
            .filter((dimension) => finiteNumber(dimension?.score) <= weakDimensionThreshold)
            .sort((a, b) => finiteNumber(a?.score) - finiteNumber(b?.score))
            .slice(0, weakDimensionLimit),
        hardGates: aeoReadiness?.hardGates || {},
    };
}

export function buildAeoDiscoveryChecks(discoverySignals, keyPrefix) {
    if (!discoverySignals) {
        return [];
    }

    return [
        {
            labelKey: `${keyPrefix}.discoveryRobots`,
            ok: Boolean(discoverySignals?.robots?.ok),
        },
        {
            labelKey: `${keyPrefix}.discoverySitemap`,
            ok: Boolean(discoverySignals?.sitemap?.ok),
        },
        {
            labelKey: `${keyPrefix}.discoveryLlms`,
            ok: Boolean(
                discoverySignals?.llms?.ok ||
                discoverySignals?.llmsFull?.ok ||
                discoverySignals?.llmsIndex?.ok
            ),
        },
    ];
}

export function buildAeoMentionCitationSummary(mentionCitationTelemetry) {
    const available = Boolean(mentionCitationTelemetry?.available);
    return {
        available,
        mentionPct: Math.round(finiteNumber(mentionCitationTelemetry?.mention?.share) * 100),
        citationPct: Math.round(finiteNumber(mentionCitationTelemetry?.citation?.share) * 100),
    };
}

export function buildAeoLocalizedSourceActions(sourceActions, t, options = {}) {
    const metricLimit = Number.isInteger(options.metricLimit) ? options.metricLimit : 2;
    const pillarFallbackKey = options.pillarFallbackKey || 'source.action.pillar.fallback';
    const metricFallbackKey = options.metricFallbackKey || 'source.action.metric.fallback';

    return (Array.isArray(sourceActions) ? sourceActions : []).map((action) => {
        const pillars = (action?.pillarIds || []).map((pillarId) => t(`pillar.label.${pillarId}`)).join(', ');
        const metrics = (action?.blockedMetricI18nKeys || [])
            .slice(0, metricLimit)
            .map((metricKey) => t(metricKey))
            .join(' · ');

        return {
            sourceLabel: t(action?.sourceI18nKey || 'source.label.unknown'),
            blockedMetricCount: Number(action?.blockedMetricCount || 0),
            pillars: pillars || t(pillarFallbackKey),
            metrics: metrics || t(metricFallbackKey),
            setupUrl: action?.setupUrl || '/my/settings',
        };
    });
}

import {
  AEO_DIMENSION_SOURCE_REQUIREMENTS,
  PILLAR_SOURCE_CONTRACTS,
  PILLAR_SOURCE_DEFS,
  PILLAR_SOURCE_ID,
  SOURCE_MEASUREMENT_STATE,
} from '../config/pillar-source-contracts.mjs';

const CONSENSUS_GUARDRAILS = Object.freeze({
  minSignals: 3,
  minDistinctPlatforms: 2,
  dominanceShareMax: 0.9,
  dominanceCheckMinSignals: 5,
});

function normalizeConnectedPlatforms(connectedPlatforms = []) {
  return new Set(
    (Array.isArray(connectedPlatforms) ? connectedPlatforms : [])
      .map((value) => String(value || '').trim().toLowerCase())
      .filter(Boolean)
  );
}

function parseReferrerDomain(referrer) {
  try {
    return new URL(String(referrer || '')).hostname.toLowerCase();
  } catch {
    return String(referrer || '').toLowerCase();
  }
}

function classifyConsensusPlatform(domain = '') {
  if (!domain) return null;
  if (domain.includes('linkedin.')) return 'linkedin';
  if (domain.includes('reddit.')) return 'reddit';
  if (domain.includes('youtube.') || domain.includes('youtu.be')) return 'youtube';
  return null;
}

function evaluateExternalConsensusGuardrails(referrers = []) {
  const platformCounts = new Map();
  let totalSignals = 0;

  for (const entry of Array.isArray(referrers) ? referrers : []) {
    const domain = parseReferrerDomain(entry?.referrer || entry?.domain || entry?.url || '');
    const platform = classifyConsensusPlatform(domain);
    if (!platform) {
      continue;
    }
    totalSignals += 1;
    platformCounts.set(platform, (platformCounts.get(platform) || 0) + 1);
  }

  const distinctPlatforms = platformCounts.size;
  const maxPlatformSignals = [...platformCounts.values()].reduce(
    (max, count) => Math.max(max, count),
    0
  );
  const dominanceShare = totalSignals > 0 ? maxPlatformSignals / totalSignals : 0;

  const hasMinimumSignals = totalSignals >= CONSENSUS_GUARDRAILS.minSignals;
  const hasPlatformDiversity = distinctPlatforms >= CONSENSUS_GUARDRAILS.minDistinctPlatforms;
  const passesDominanceCheck =
    totalSignals < CONSENSUS_GUARDRAILS.dominanceCheckMinSignals ||
    dominanceShare <= CONSENSUS_GUARDRAILS.dominanceShareMax;

  return {
    totalSignals,
    distinctPlatforms,
    platformCounts: Object.fromEntries(platformCounts),
    dominanceShare: Number(dominanceShare.toFixed(4)),
    hasMinimumSignals,
    hasPlatformDiversity,
    passesDominanceCheck,
    active: hasMinimumSignals && hasPlatformDiversity && passesDominanceCheck,
  };
}

function hasAiReferrer(summary = {}) {
  const sourceBuckets = [
    ...(Array.isArray(summary?.trafficSources) ? summary.trafficSources : []),
    ...(Array.isArray(summary?.cfReferrers) ? summary.cfReferrers : []),
  ];
  return sourceBuckets.some((entry) => {
    const raw = `${entry?.source || ''} ${entry?.referrer || ''} ${entry?.domain || ''}`.toLowerCase();
    return /chatgpt|openai|perplexity|gemini|copilot|claude|you\.com/.test(raw);
  });
}

function evaluateMeasurementState(requiredSourceIds, sourceStates) {
  const missingSourceIds = requiredSourceIds.filter((sourceId) => !sourceStates[sourceId]?.active);
  if (missingSourceIds.length === 0) {
    return {
      measurementState: SOURCE_MEASUREMENT_STATE.MEASURED,
      missingSourceIds,
    };
  }
  if (missingSourceIds.length < requiredSourceIds.length) {
    return {
      measurementState: SOURCE_MEASUREMENT_STATE.ESTIMATED,
      missingSourceIds,
    };
  }
  return {
    measurementState: SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE,
    missingSourceIds,
  };
}

function buildSetupUrl(basePath, siteUrl) {
  if (!siteUrl) {
    return basePath;
  }
  return `${basePath}?site=${encodeURIComponent(siteUrl)}`;
}

export function deriveSourceStates(input = {}) {
  const summary = input?.consolidatedData?.summary || {};
  const dimensions = input?.consolidatedData?.metadata?.dimensions || {};
  const connectedPlatforms = normalizeConnectedPlatforms(input?.siteStats?.connectedPlatforms || []);
  const activeSiteUrl =
    input?.meta?.activePropertySiteUrl ||
    input?.meta?.siteUrl ||
    input?.meta?.activePropertyDomain ||
    null;

  const contentAuditPages = Array.isArray(input?.contentAudit?.pages) ? input.contentAudit.pages : [];
  const discoverySignals = input?.discoverySignals || null;
  const mentionCitationTelemetry = input?.mentionCitationTelemetry || null;
  const referrers = Array.isArray(input?.siteStats?.cfReferrers) ? input.siteStats.cfReferrers : [];
  const externalConsensus = evaluateExternalConsensusGuardrails(referrers);

  const sourceStates = {
    [PILLAR_SOURCE_ID.GSC]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.GSC],
      active:
        (Array.isArray(input?.consolidatedData?.gsc?.queries) && input.consolidatedData.gsc.queries.length > 0) ||
        connectedPlatforms.has('google search console') ||
        connectedPlatforms.has('gsc'),
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.GSC].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.BING]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.BING],
      active:
        Number(dimensions?.bingQueries || 0) > 0 ||
        connectedPlatforms.has('bing webmaster tools') ||
        connectedPlatforms.has('bing'),
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.BING].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.CLOUDFLARE]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.CLOUDFLARE],
      active:
        Number(summary?.cfVisitors || 0) > 0 ||
        Number(summary?.cfPageViews || 0) > 0 ||
        Array.isArray(summary?.cfStatusCodes) ||
        connectedPlatforms.has('cloudflare analytics') ||
        connectedPlatforms.has('cloudflare'),
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.CLOUDFLARE].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.PAGE_SPEED]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.PAGE_SPEED],
      active: Boolean(input?.pageSpeed?.summary || input?.pageSpeed?.latest || input?.pageSpeed?.urlMetrics),
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.PAGE_SPEED].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.CONTENT_AUDIT]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.CONTENT_AUDIT],
      active: contentAuditPages.length > 0,
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.CONTENT_AUDIT].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS],
      active: Boolean(discoverySignals?.fetchedAt),
      lastSyncAt: discoverySignals?.fetchedAt || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.CITATION_TELEMETRY]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.CITATION_TELEMETRY],
      active: Boolean(mentionCitationTelemetry?.available),
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.CITATION_TELEMETRY].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.AI_REFERRERS]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.AI_REFERRERS],
      active: hasAiReferrer(summary),
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.AI_REFERRERS].setupPath, activeSiteUrl),
    },
    [PILLAR_SOURCE_ID.EXTERNAL_CONSENSUS]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.EXTERNAL_CONSENSUS],
      active: externalConsensus.active,
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.EXTERNAL_CONSENSUS].setupPath, activeSiteUrl),
      quality: externalConsensus,
    },
    [PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE]: {
      ...PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE],
      active: Boolean(
        input?.ownershipTrendline?.rollups?.daily?.groups ||
          input?.ownershipTrendline?.rollups?.weekly?.groups ||
          input?.ownershipTrendline?.rollups?.monthly?.groups
      ),
      lastSyncAt: input?.meta?.timestamp || null,
      setupUrl: buildSetupUrl(PILLAR_SOURCE_DEFS[PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE].setupPath, activeSiteUrl),
    },
  };

  return sourceStates;
}

function foldPillarMeasurementState(metricStates) {
  if (metricStates.every((metric) => metric.measurementState === SOURCE_MEASUREMENT_STATE.MEASURED)) {
    return SOURCE_MEASUREMENT_STATE.MEASURED;
  }
  if (metricStates.some((metric) => metric.measurementState === SOURCE_MEASUREMENT_STATE.MEASURED || metric.measurementState === SOURCE_MEASUREMENT_STATE.ESTIMATED)) {
    return SOURCE_MEASUREMENT_STATE.ESTIMATED;
  }
  return SOURCE_MEASUREMENT_STATE.NOT_VERIFIABLE;
}

export function evaluatePillarSourceReadiness(input = {}) {
  const sourceStates = deriveSourceStates(input);

  const sourceImpact = new Map();
  const pillars = Object.values(PILLAR_SOURCE_CONTRACTS).map((pillar) => {
    const metricStates = pillar.metrics.map((metric) => {
      const state = evaluateMeasurementState(metric.sources, sourceStates);

      for (const missingSourceId of state.missingSourceIds) {
        const current = sourceImpact.get(missingSourceId) || {
          sourceId: missingSourceId,
          blockedMetricIds: new Set(),
          blockedMetricI18nKeys: new Set(),
          pillarIds: new Set(),
          impactWeight: 0,
          setupUrl: sourceStates[missingSourceId]?.setupUrl || '/my/settings',
          sourceI18nKey: sourceStates[missingSourceId]?.i18nKey || 'source.label.unknown',
        };
        current.blockedMetricIds.add(metric.id);
        current.blockedMetricI18nKeys.add(metric.i18nKey);
        current.pillarIds.add(pillar.id);
        current.impactWeight += Number(metric.impactWeight || 1);
        sourceImpact.set(missingSourceId, current);
      }

      return {
        id: metric.id,
        i18nKey: metric.i18nKey,
        sourceIds: metric.sources,
        measurementState: state.measurementState,
        missingSourceIds: state.missingSourceIds,
      };
    });

    const blockedMetrics = metricStates.filter(
      (metric) => metric.measurementState !== SOURCE_MEASUREMENT_STATE.MEASURED
    );

    return {
      id: pillar.id,
      i18nKey: pillar.i18nKey,
      measurementState: foldPillarMeasurementState(metricStates),
      metrics: metricStates,
      blockedMetricCount: blockedMetrics.length,
      blockedMetrics,
      missingSourceIds: [...new Set(blockedMetrics.flatMap((metric) => metric.missingSourceIds))],
    };
  });

  const prioritizedActions = [...sourceImpact.values()]
    .map((entry) => ({
      sourceId: entry.sourceId,
      sourceI18nKey: entry.sourceI18nKey,
      setupUrl: entry.setupUrl,
      blockedMetricIds: [...entry.blockedMetricIds],
      blockedMetricI18nKeys: [...entry.blockedMetricI18nKeys],
      pillarIds: [...entry.pillarIds],
      blockedMetricCount: entry.blockedMetricIds.size,
      impactWeight: entry.impactWeight,
    }))
    .sort((a, b) => b.impactWeight - a.impactWeight || b.blockedMetricCount - a.blockedMetricCount);

  return {
    sourceStates,
    pillars,
    prioritizedActions,
  };
}

export function evaluateAeoDimensionAvailability(sourceStates = {}) {
  return Object.fromEntries(
    Object.entries(AEO_DIMENSION_SOURCE_REQUIREMENTS).map(([dimensionKey, sourceIds]) => {
      const state = evaluateMeasurementState(sourceIds, sourceStates);
      return [
        dimensionKey,
        {
          sourceIds,
          measurementState: state.measurementState,
          missingSourceIds: state.missingSourceIds,
        },
      ];
    })
  );
}

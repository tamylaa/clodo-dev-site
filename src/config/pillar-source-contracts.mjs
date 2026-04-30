export const SOURCE_MEASUREMENT_STATE = Object.freeze({
  MEASURED: 'measured',
  ESTIMATED: 'estimated',
  NOT_VERIFIABLE: 'not_verifiable',
});

export const PILLAR_SOURCE_ID = Object.freeze({
  GSC: 'gsc',
  BING: 'bing',
  CLOUDFLARE: 'cloudflare',
  PAGE_SPEED: 'pageSpeed',
  CONTENT_AUDIT: 'contentAudit',
  DISCOVERY_ARTIFACTS: 'discoveryArtifacts',
  CITATION_TELEMETRY: 'citationTelemetry',
  AI_REFERRERS: 'aiReferrers',
  EXTERNAL_CONSENSUS: 'externalConsensus',
  OWNERSHIP_TRENDLINE: 'ownershipTrendline',
});

export const PILLAR_SOURCE_DEFS = Object.freeze({
  [PILLAR_SOURCE_ID.GSC]: Object.freeze({
    id: PILLAR_SOURCE_ID.GSC,
    i18nKey: 'source.label.gsc',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.BING]: Object.freeze({
    id: PILLAR_SOURCE_ID.BING,
    i18nKey: 'source.label.bing',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.CLOUDFLARE]: Object.freeze({
    id: PILLAR_SOURCE_ID.CLOUDFLARE,
    i18nKey: 'source.label.cloudflare',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.PAGE_SPEED]: Object.freeze({
    id: PILLAR_SOURCE_ID.PAGE_SPEED,
    i18nKey: 'source.label.pageSpeed',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.CONTENT_AUDIT]: Object.freeze({
    id: PILLAR_SOURCE_ID.CONTENT_AUDIT,
    i18nKey: 'source.label.contentAudit',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS]: Object.freeze({
    id: PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS,
    i18nKey: 'source.label.discoveryArtifacts',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.CITATION_TELEMETRY]: Object.freeze({
    id: PILLAR_SOURCE_ID.CITATION_TELEMETRY,
    i18nKey: 'source.label.citationTelemetry',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.AI_REFERRERS]: Object.freeze({
    id: PILLAR_SOURCE_ID.AI_REFERRERS,
    i18nKey: 'source.label.aiReferrers',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.EXTERNAL_CONSENSUS]: Object.freeze({
    id: PILLAR_SOURCE_ID.EXTERNAL_CONSENSUS,
    i18nKey: 'source.label.externalConsensus',
    setupPath: '/my/settings',
  }),
  [PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE]: Object.freeze({
    id: PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE,
    i18nKey: 'source.label.ownershipTrendline',
    setupPath: '/my/settings',
  }),
});

export const AEO_DIMENSION_SOURCE_REQUIREMENTS = Object.freeze({
  directAnswerArchitecture: Object.freeze([PILLAR_SOURCE_ID.GSC]),
  contextualCoverage: Object.freeze([PILLAR_SOURCE_ID.GSC]),
  structuralExtractability: Object.freeze([PILLAR_SOURCE_ID.CONTENT_AUDIT]),
  structuredDataQuality: Object.freeze([PILLAR_SOURCE_ID.CONTENT_AUDIT]),
  freshnessRecency: Object.freeze([PILLAR_SOURCE_ID.CONTENT_AUDIT]),
  citationProvenance: Object.freeze([PILLAR_SOURCE_ID.CITATION_TELEMETRY]),
  discoveryInfrastructure: Object.freeze([PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS]),
  monitoringRigor: Object.freeze([PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE]),
  externalConsensus: Object.freeze([PILLAR_SOURCE_ID.EXTERNAL_CONSENSUS]),
  volatilityMeasurement: Object.freeze([PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE]),
});

const PILLAR_METRICS = Object.freeze({
  organicSeo: Object.freeze([
    Object.freeze({ id: 'queryCoverage', i18nKey: 'pillar.metric.queryCoverage', sources: [PILLAR_SOURCE_ID.GSC], impactWeight: 3 }),
    Object.freeze({ id: 'crossEngineValidation', i18nKey: 'pillar.metric.crossEngineValidation', sources: [PILLAR_SOURCE_ID.BING], impactWeight: 2 }),
    Object.freeze({ id: 'snippetCtr', i18nKey: 'pillar.metric.snippetCtr', sources: [PILLAR_SOURCE_ID.GSC], impactWeight: 2 }),
  ]),
  technicalSeo: Object.freeze([
    Object.freeze({ id: 'coreWebVitals', i18nKey: 'pillar.metric.coreWebVitals', sources: [PILLAR_SOURCE_ID.PAGE_SPEED], impactWeight: 3 }),
    Object.freeze({ id: 'serverReliability', i18nKey: 'pillar.metric.serverReliability', sources: [PILLAR_SOURCE_ID.CLOUDFLARE], impactWeight: 3 }),
    Object.freeze({ id: 'crawlIntegrity', i18nKey: 'pillar.metric.crawlIntegrity', sources: [PILLAR_SOURCE_ID.CONTENT_AUDIT, PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS], impactWeight: 2 }),
  ]),
  aeo: Object.freeze([
    Object.freeze({ id: 'schemaParityGate', i18nKey: 'pillar.metric.schemaParityGate', sources: [PILLAR_SOURCE_ID.CONTENT_AUDIT], impactWeight: 3 }),
    Object.freeze({ id: 'freshnessGate', i18nKey: 'pillar.metric.freshnessGate', sources: [PILLAR_SOURCE_ID.CONTENT_AUDIT], impactWeight: 3 }),
    Object.freeze({ id: 'discoveryReadiness', i18nKey: 'pillar.metric.discoveryReadiness', sources: [PILLAR_SOURCE_ID.DISCOVERY_ARTIFACTS], impactWeight: 2 }),
    Object.freeze({ id: 'citationShare', i18nKey: 'pillar.metric.citationShare', sources: [PILLAR_SOURCE_ID.CITATION_TELEMETRY], impactWeight: 2 }),
  ]),
  aio: Object.freeze([
    Object.freeze({ id: 'aiReferralShare', i18nKey: 'pillar.metric.aiReferralShare', sources: [PILLAR_SOURCE_ID.AI_REFERRERS], impactWeight: 3 }),
    Object.freeze({ id: 'externalConsensus', i18nKey: 'pillar.metric.externalConsensus', sources: [PILLAR_SOURCE_ID.EXTERNAL_CONSENSUS], impactWeight: 2 }),
    Object.freeze({ id: 'ownershipVolatility', i18nKey: 'pillar.metric.ownershipVolatility', sources: [PILLAR_SOURCE_ID.OWNERSHIP_TRENDLINE], impactWeight: 2 }),
  ]),
});

export const PILLAR_SOURCE_CONTRACTS = Object.freeze({
  organicSeo: Object.freeze({
    id: 'organicSeo',
    i18nKey: 'pillar.label.organicSeo',
    metrics: PILLAR_METRICS.organicSeo,
  }),
  technicalSeo: Object.freeze({
    id: 'technicalSeo',
    i18nKey: 'pillar.label.technicalSeo',
    metrics: PILLAR_METRICS.technicalSeo,
  }),
  aeo: Object.freeze({
    id: 'aeo',
    i18nKey: 'pillar.label.aeo',
    metrics: PILLAR_METRICS.aeo,
  }),
  aio: Object.freeze({
    id: 'aio',
    i18nKey: 'pillar.label.aio',
    metrics: PILLAR_METRICS.aio,
  }),
});

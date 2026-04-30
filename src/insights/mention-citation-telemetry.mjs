import { AEO_TELEMETRY } from '../config/aeo-constants.mjs';

function toLowerWords(str) {
  return String(str || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function deriveBrandTokens(siteDomain, productName) {
  const domainTokens = toLowerWords(siteDomain)
    .filter((t) => t.length >= AEO_TELEMETRY.mentionBrandTokenMinLength)
    .filter((t) => t !== 'www' && t !== 'com' && t !== 'org' && t !== 'net' && t !== 'app');
  const nameTokens = toLowerWords(productName).filter(
    (t) => t.length >= AEO_TELEMETRY.mentionBrandTokenMinLength
  );
  return Array.from(new Set([...domainTokens, ...nameTokens])).slice(0, 8);
}

function matchesAnyToken(text, tokens) {
  const q = String(text || '').toLowerCase();
  return tokens.some((t) => q.includes(t));
}

export function buildMentionCitationTelemetry({
  consolidatedData,
  ownershipTrendline,
  siteDomain,
  productName,
} = {}) {
  const queries = consolidatedData?.gsc?.queries || [];
  const tokens = deriveBrandTokens(siteDomain, productName);

  const total = queries.length;
  const questionQueries = queries.filter((q) =>
    AEO_TELEMETRY.citationQuestionPattern.test(String(q?.query || '').trim())
  );
  const citationEligible = questionQueries.length;
  const citationOwned = questionQueries.filter((q) => Number(q?.position || 0) > 0 && Number(q?.position || 0) <= 3).length;

  const mentionEligible = total;
  const mentionOwned = queries.filter((q) => matchesAnyToken(q?.query || '', tokens)).length;

  const mentionShare = mentionEligible > 0 ? mentionOwned / mentionEligible : 0;
  const citationShare = citationEligible > 0 ? citationOwned / citationEligible : 0;

  const dailyGroups = ownershipTrendline?.rollups?.daily?.groups || null;
  const weeklyGroups = ownershipTrendline?.rollups?.weekly?.groups || null;

  const citationDelta =
    dailyGroups && Number.isFinite(dailyGroups?.aeo?.delta)
      ? Number(dailyGroups.aeo.delta)
      : weeklyGroups && Number.isFinite(weeklyGroups?.aeo?.delta)
        ? Number(weeklyGroups.aeo.delta)
        : 0;

  return {
    available: total > 0,
    tokens,
    mention: {
      owned: mentionOwned,
      eligible: mentionEligible,
      share: Number(mentionShare.toFixed(4)),
    },
    citation: {
      owned: citationOwned,
      eligible: citationEligible,
      share: Number(citationShare.toFixed(4)),
      delta: Number(citationDelta.toFixed(4)),
    },
    summary: {
      mentionVsCitationRatio:
        citationShare > 0 ? Number((mentionShare / citationShare).toFixed(2)) : null,
    },
  };
}

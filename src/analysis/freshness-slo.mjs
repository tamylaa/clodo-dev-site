import { AEO_FRESHNESS } from '../config/aeo-constants.mjs';

function parseDateMaybe(value) {
  if (!value) {
    return null;
  }
  const ts = Date.parse(String(value));
  if (!Number.isFinite(ts)) {
    return null;
  }
  return ts;
}

function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

function ageDaysFromTimestamp(ts) {
  return Math.max(0, (Date.now() - ts) / 86400000);
}

export function evaluateFreshnessSlo(contentAudit, options = {}) {
  const pages = Array.isArray(contentAudit?.pages) ? contentAudit.pages : [];
  const p90ThresholdDays =
    Number(options.p90MaxAgeDays) || AEO_FRESHNESS.p90MaxAgeDays;

  const datedPages = pages
    .map((page) => {
      const ts =
        parseDateMaybe(page?.elements?.lastModifiedBest) ||
        parseDateMaybe(page?.elements?.dateModified) ||
        parseDateMaybe(page?.elements?.lastModifiedHeader) ||
        null;
      return {
        url: page?.url || null,
        ts,
      };
    })
    .filter((p) => p.ts !== null);

  if (datedPages.length === 0) {
    return {
      available: false,
      p90AgeDays: null,
      medianAgeDays: null,
      pageCount: pages.length,
      datedPageCount: 0,
      thresholdDays: p90ThresholdDays,
      hardGatePass: false,
      summary: 'Not verifiable: no parseable freshness dates found.',
    };
  }

  const ages = datedPages.map((p) => ageDaysFromTimestamp(p.ts));
  const p90AgeDays = percentile(ages, 90);
  const medianAgeDays = percentile(ages, 50);
  const hardGateEligible = datedPages.length >= AEO_FRESHNESS.minPagesForGate;
  const hardGatePass = hardGateEligible ? p90AgeDays <= p90ThresholdDays : false;

  return {
    available: true,
    p90AgeDays: Number((p90AgeDays || 0).toFixed(2)),
    medianAgeDays: Number((medianAgeDays || 0).toFixed(2)),
    pageCount: pages.length,
    datedPageCount: datedPages.length,
    thresholdDays: p90ThresholdDays,
    hardGateEligible,
    hardGatePass,
    summary: `Freshness p90 is ${Number((p90AgeDays || 0).toFixed(1))} days across ${datedPages.length} dated pages.`,
  };
}

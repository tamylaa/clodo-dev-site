/**
 * Knowledge Panel Tracker — Detects knowledge panel signals and opportunities
 * from structured data, entity authority, and brand queries.
 *
 * Tracks:
 *   - Organization schema completeness
 *   - Brand-query search behavior in GSC
 *   - Entity self-description signals (sameAs, official links)
 *   - Knowledge Graph eligibility indicators
 *
 * @module insights/knowledge-panel-tracker
 */

/**
 * Track knowledge panel eligibility and optimization opportunities.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - May include {brandName} for brand query detection.
 * @returns {Array<object>} Array of insight objects.
 */
export function trackKnowledgePanelSignals(consolidatedData, options = {}) {
  const insights = [];
  const pages = consolidatedData?.contentAnalysis?.pages || [];
  const queries = consolidatedData?.gsc?.queries || [];
  const brandName = options?.brandName || options?.siteName || '';

  if (!pages.length) {
    return insights;
  }

  // Check for Organization/LocalBusiness schema
  let hasOrgSchema = false;
  let hasSameAs = false;
  let hasLogo = false;
  let hasContactPoint = false;
  let orgSchemaPage = null;

  for (const page of pages) {
    const elms = page.elements || page;
    const schemas = elms.structuredDataTypes || [];
    const rawLD = elms.jsonLd || elms.structuredData || '';

    if (schemas.includes('Organization') || schemas.includes('LocalBusiness')) {
      hasOrgSchema = true;
      orgSchemaPage = page.url || elms.url;

      // Check for key properties in JSON-LD
      const ldStr = typeof rawLD === 'string' ? rawLD : JSON.stringify(rawLD || '');
      hasSameAs = hasSameAs || ldStr.includes('sameAs');
      hasLogo = hasLogo || ldStr.includes('logo');
      hasContactPoint = hasContactPoint || ldStr.includes('contactPoint');
    }
  }

  // Detect brand queries
  let brandQueries = [];
  if (brandName && brandName.length >= 2) {
    const brandRe = new RegExp(`\\b${escapeRegex(brandName)}\\b`, 'i');
    brandQueries = queries.filter((q) => {
      const query = q.query || q.keys?.[0] || '';
      return brandRe.test(query) && (q.impressions || 0) >= 10;
    });
  }

  // Compute knowledge panel readiness signals
  const signals = {
    orgSchema: hasOrgSchema,
    sameAs: hasSameAs,
    logo: hasLogo,
    contactPoint: hasContactPoint,
    brandQueryPresence: brandQueries.length > 0,
    brandQueryCount: brandQueries.length,
  };

  const signalCount = Object.values(signals).filter((v) => v === true).length;
  const totalSignals = 5; // orgSchema, sameAs, logo, contactPoint, brandQueryPresence
  const readiness = signalCount / totalSignals;

  // Only emit insight if there are gaps
  if (readiness >= 1.0) {
    insights.push({
      type: 'knowledge-panel',
      severity: 'low',
      title: 'Knowledge panel signals: all key signals present',
      description:
        'Your site has Organization schema, sameAs links, logo, contact info, and active brand queries. ' +
        'Knowledge panel eligibility appears strong.',
      data: { signals, readiness: 1.0 },
      suggestedAction: 'Monitor knowledge panel display. Keep structured data current.',
      projectedImpact: 0,
      agentAction: 'monitor_knowledge_panel',
    });
    return insights;
  }

  const missing = [];
  if (!hasOrgSchema) {
    missing.push('Organization/LocalBusiness schema');
  }
  if (!hasSameAs) {
    missing.push('sameAs social/authority links');
  }
  if (!hasLogo) {
    missing.push('logo property in schema');
  }
  if (!hasContactPoint) {
    missing.push('contactPoint property');
  }
  if (brandQueries.length === 0) {
    missing.push('brand query presence in GSC');
  }

  const severity = readiness < 0.4 ? 'high' : readiness < 0.7 ? 'medium' : 'low';

  insights.push({
    type: 'knowledge-panel',
    severity,
    title: `Knowledge panel readiness: ${Math.round(readiness * 100)}% (${missing.length} signals missing)`,
    description:
      `${signalCount} of ${totalSignals} knowledge panel eligibility signals detected. ` +
      `Missing: ${missing.join(', ')}.`,
    data: {
      signals,
      readiness: Math.round(readiness * 100) / 100,
      missing,
      brandQueryCount: brandQueries.length,
      topBrandQueries: brandQueries.slice(0, 5).map((q) => ({
        query: q.query || q.keys?.[0],
        impressions: q.impressions,
      })),
      orgSchemaPage,
    },
    suggestedAction: !hasOrgSchema
      ? 'Add Organization schema with logo, sameAs, and contactPoint to your homepage.'
      : `Complete Organization schema: add ${missing.filter((m) => !m.includes('brand')).join(', ')}.`,
    projectedImpact: missing.length,
    agentAction: 'optimize_knowledge_panel',
  });

  return insights;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

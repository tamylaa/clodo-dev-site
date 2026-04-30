import { AEO_SCHEMA_PARITY } from '../config/aeo-constants.mjs';

const QUESTION_RE = /^(what|why|how|when|where|who|is |can |do |does |should |will )/i;

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function hasFaqSchema(schemaEntries) {
  return schemaEntries.some((s) => String(s?.type || '').toLowerCase().includes('faqpage'));
}

function countInvalidSchemas(schemaEntries) {
  return schemaEntries.filter((s) => String(s?.type || '').toLowerCase().includes('invalid')).length;
}

function countPlaceholderSchemas(schemaEntries) {
  return schemaEntries.filter((s) =>
    AEO_SCHEMA_PARITY.placeholderPattern.test(`${s?.summary || ''} ${s?.name || ''}`)
  ).length;
}

export function evaluateSchemaPageParity(contentAudit) {
  const pages = toArray(contentAudit?.pages);
  if (!pages.length) {
    return {
      available: false,
      score: 0,
      summary: 'Not verifiable: no content audit pages available.',
      pageCount: 0,
      mismatchCount: 0,
      invalidSchemaCount: 0,
      placeholderSchemaCount: 0,
      details: [],
      hardGatePass: false,
    };
  }

  const details = [];
  let mismatchCount = 0;
  let invalidSchemaCount = 0;
  let placeholderSchemaCount = 0;

  for (const page of pages) {
    const el = page?.elements || {};
    const h2s = toArray(el.h2s);
    const questionH2Count = h2s.filter((h) => QUESTION_RE.test(String(h || '').trim())).length;
    const schemas = toArray(el.schemas);

    const faqExpected = questionH2Count >= AEO_SCHEMA_PARITY.minQuestionHeadingsForFaqExpectation;
    const faqPresent = hasFaqSchema(schemas);
    const invalidCount = countInvalidSchemas(schemas);
    const placeholderCount = countPlaceholderSchemas(schemas);

    invalidSchemaCount += invalidCount;
    placeholderSchemaCount += placeholderCount;

    const faqMismatch = faqExpected !== faqPresent;
    const hasIssue = faqMismatch || invalidCount > 0 || placeholderCount > 0;
    if (hasIssue) {
      mismatchCount += 1;
      details.push({
        url: page?.url || null,
        faqExpected,
        faqPresent,
        questionH2Count,
        invalidSchemaCount: invalidCount,
        placeholderSchemaCount: placeholderCount,
      });
    }
  }

  const cleanPages = pages.length - mismatchCount;
  const score = pages.length > 0 ? (cleanPages / pages.length) * 5 : 0;
  const hardGatePass =
    invalidSchemaCount <= AEO_SCHEMA_PARITY.maxAllowedInvalidSchemaPerPage &&
    placeholderSchemaCount === 0;

  return {
    available: true,
    score: Number(score.toFixed(2)),
    summary: `${cleanPages}/${pages.length} pages passed schema-page parity checks.`,
    pageCount: pages.length,
    mismatchCount,
    invalidSchemaCount,
    placeholderSchemaCount,
    details,
    hardGatePass,
  };
}

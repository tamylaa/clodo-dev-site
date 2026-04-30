export const AEO_CONTRACTS_FIXTURE = Object.freeze({
  consolidatedData: {
    gsc: {
      queries: [
        { query: 'what is answer engine optimization', impressions: 120, position: 2.1 },
        { query: 'aeo checklist for saas', impressions: 80, position: 4.2 },
        { query: 'how to improve ai answer citations', impressions: 50, position: 3.2 },
      ],
    },
    metadata: {
      extractedAt: new Date().toISOString(),
      dateRange: 'last_28d',
    },
  },
  diagnosis: {
    headlineText: 'Impressions grew but clicks did not follow',
    diagnosisText: 'Snippet mismatch is suppressing click capture.',
    confidence: 'high',
  },
  intentAnalysis: {
    distribution: {
      informational: 12,
      commercial: 5,
      transactional: 2,
    },
  },
  ownershipTrendline: {
    rollups: {
      daily: {
        groups: {
          geo: { share: 0.32, delta: 0.02, samples: 50, confidenceHint: 'medium' },
          aeo: { share: 0.28, delta: 0.01, samples: 40, confidenceHint: 'medium' },
          aio: { share: 0.19, delta: -0.01, samples: 30, confidenceHint: 'low' },
          pz: { share: 0.11, delta: 0.01, samples: 18, confidenceHint: 'low' },
        },
      },
      weekly: {
        groups: {
          geo: { share: 0.31, delta: 0.01, samples: 210 },
          aeo: { share: 0.27, delta: 0.01, samples: 180 },
          aio: { share: 0.18, delta: 0.0, samples: 145 },
          pz: { share: 0.1, delta: 0.0, samples: 88 },
        },
      },
      monthly: {
        groups: {
          geo: { share: 0.3, delta: 0.03, samples: 800 },
          aeo: { share: 0.26, delta: 0.02, samples: 660 },
          aio: { share: 0.17, delta: 0.01, samples: 500 },
          pz: { share: 0.09, delta: 0.01, samples: 320 },
        },
      },
    },
  },
  siteStats: {
    cfReferrers: [
      { referrer: 'https://www.linkedin.com/feed/' },
      { referrer: 'https://www.reddit.com/r/seo/' },
    ],
  },
  meta: {
    timestamp: new Date().toISOString(),
    dataLagDays: 3,
  },
  kpiTrend: {
    days: Array.from({ length: 30 }, (_, i) => `day-${i + 1}`),
  },
  payloadMeta: {
    schemaVersion: '2026-04-slim-consolidated-v2',
  },
  aiResultMeta: {
    source: 'platform',
    model: 'gpt',
  },
});

export const AEO_SCHEMA_PARITY_FIXTURE = Object.freeze({
  pages: [
    {
      url: 'https://example.com/faq',
      elements: {
        h2s: ['What is AEO?', 'How does indexing work?'],
        schemas: [{ type: 'FAQPage', summary: 'FAQPage: AEO FAQ' }],
      },
    },
    {
      url: 'https://example.com/blog',
      elements: {
        h2s: ['How to improve visibility', 'Why this matters'],
        schemas: [{ type: 'FAQPage', summary: 'FAQPage: Visibility questions' }],
      },
    },
  ],
});

export const AEO_FRESHNESS_SLO_FIXTURE = Object.freeze({
  dayMs: 86400000,
  p90MaxAgeDays: 30,
  agesDays: [2, 4, 6, 7, 9, 11, 12, 14, 16, 20],
});

# Visibility Analytics: Visual Guides

## System Architecture Diagram

```
┌───────────────────────────────────────────────────────────────────────┐
│                        VISIBILITY ANALYTICS                           │
│                      Powered by Cloudflare Workers                    │
└───────────────────────────────────────────────────────────────────────┘

                        ┌─────────────────────┐
                        │   External Data     │
                        │     Sources         │
                        ├─────────────────────┤
                        │ • GSC               │
                        │ • Bing              │
                        │ • Cloudflare        │
                        └──────────┬──────────┘
                                   │
                    ┌──────────────┴──────────────┐
                    │ (API Calls)               │ (Scheduled)
                    ↓                            ↓
      ┌──────────────────────────┐    ┌─────────────────────────┐
      │   DATA EXTRACTION        │    │  SCHEDULED HANDLER      │
      ├──────────────────────────┤    ├─────────────────────────┤
      │ • Parse responses        │    │ • Runs every 6 hours    │
      │ • Normalize formats      │    │ • Extracts data         │
      │ • Calculate metrics      │    │ • Coordinates flow      │
      └──────────────────────────┘    │ • Error handling        │
                    ↓                  └─────────────────────────┘
      ┌──────────────────────────┐
      │  DATA CONSOLIDATION      │
      ├──────────────────────────┤
      │ • Merge all sources      │
      │ • Normalize schema       │
      │ • Aggregate metrics      │
      │ • Calculate trends       │
      └──────────────────────────┘
                    ↓
      ┌──────────────────────────┐
      │   AI ANALYSIS ENGINE     │
      ├──────────────────────────┤
      │ Anthropic/OpenAI         │
      │ • Read consolidated data │
      │ • Generate prompt        │
      │ • Get recommendations    │
      │ • Parse results          │
      │ • Structure output       │
      └──────────────────────────┘
                    ↓
      ┌──────────────────────────┐
      │     KV STORAGE           │
      ├──────────────────────────┤
      │ KV_ANALYTICS             │ ← Consolidated data (30d)
      │ KV_CACHE                 │ ← Recommendations (1h)
      │ KV_CONFIG                │ ← Configuration
      └──────────────────────────┘
                    ↓
      ┌──────────────────────────┐
      │    REST API ENDPOINTS    │
      ├──────────────────────────┤
      │ GET /api/analytics-consolidated │
      │ GET /api/recommendations │
      │ GET /api/metrics         │
      │ GET /api/insights        │
      │ POST /extract            │
      │ POST /analyze            │
      └──────────────────────────┘
                    ↑
                    │ (HTTPS Request)
      ┌──────────────────────────┐
      │   CLIENT DASHBOARD       │
      ├──────────────────────────┤
      │ • Fetch latest data      │
      │ • Render metrics         │
      │ • Show recommendations   │
      │ • Filter & interact      │
      │ • Auto-refresh           │
      └──────────────────────────┘
                    ↑
                    │ (Browser)
      ┌──────────────────────────┐
      │    clodo.dev Website     │
      ├──────────────────────────┤
      │ Analytics Page/Component │
      └──────────────────────────┘
```

## Data Extraction Flow

```
┌─────────────────────────────────────┐
│  EXTRACTION START (Scheduled Event) │
└──────────────┬──────────────────────┘
               │
               ├─────────────────────────────────────────┐
               │                                         │
    ┌──────────▼──────────┐              ┌───────────────▼────────┐
    │   GSC Extraction    │              │   Bing Extraction      │
    ├─────────────────────┤              ├────────────────────────┤
    │ 1. Get OAuth token  │              │ 1. Validate API key    │
    │ 2. Query API        │              │ 2. Query API           │
    │ 3. Parse response   │              │ 3. Parse response      │
    │ 4. Extract:         │              │ 4. Extract:            │
    │    • Queries        │              │    • Queries           │
    │    • Pages          │              │    • Pages             │
    │    • CTR/Position   │              │    • Traffic breakdown │
    └─────────────────────┘              └────────────────────────┘
               │                                         │
               │  ┌────────────────────────────────────┘
               │  │
               │  ├─────────────────────────────────────────┐
               │  │                                         │
               │  │  ┌──────────────────────────────────────▼──────────┐
               │  │  │   Cloudflare Extraction                        │
               │  │  ├─────────────────────────────────────────────────┤
               │  │  │ 1. Validate API token                          │
               │  │  │ 2. Query GraphQL API                           │
               │  │  │ 3. Parse response                              │
               │  │  │ 4. Extract:                                    │
               │  │  │    • Traffic metrics                           │
               │  │  │    • Top pages                                 │
               │  │  │    • Cache stats                               │
               │  │  │    • Geographic data                           │
               │  │  └────────────────────────────────────────────────┘
               │  │
    ┌──────────┴──▼───────────────────────────────────────┐
    │   CONSOLIDATION                                     │
    ├─────────────────────────────────────────────────────┤
    │ Merge all extracted data                            │
    │ Normalize into unified structure                    │
    │ Calculate aggregated metrics:                       │
    │ • Top performing pages                              │
    │ • Low performing pages                              │
    │ • Top queries across sources                        │
    │ • Traffic trends                                    │
    │ • Average metrics                                   │
    └──────────────────┬──────────────────────────────────┘
                       │
    ┌──────────────────▼──────────────────────────────────┐
    │   STORE CONSOLIDATED DATA IN KV                     │
    ├─────────────────────────────────────────────────────┤
    │ Key: 'consolidated-latest'                          │
    │ TTL: 30 days                                        │
    │ Size: ~100-500KB depending on metrics              │
    └──────────────────┬──────────────────────────────────┘
                       │
    ┌──────────────────▼──────────────────────────────────┐
    │   AI ANALYSIS                                       │
    ├─────────────────────────────────────────────────────┤
    │ 1. Build prompt with consolidated data             │
    │ 2. Call AI provider (Anthropic/OpenAI)             │
    │ 3. Generate recommendations                        │
    │ 4. Parse structured response                       │
    │ 5. Calculate metrics                               │
    └──────────────────┬──────────────────────────────────┘
                       │
    ┌──────────────────▼──────────────────────────────────┐
    │   STORE AI RESULTS IN KV                            │
    ├─────────────────────────────────────────────────────┤
    │ Key: 'latest-analysis'                              │
    │ TTL: 1 hour                                         │
    │ Size: ~50-200KB                                     │
    └──────────────────┬──────────────────────────────────┘
                       │
               ┌───────▼────────┐
               │ EXTRACTION END │
               └────────────────┘
```

## Client Request Flow

```
┌─────────────────────────────┐
│  USER LOADS DASHBOARD       │
└──────────────┬──────────────┘
               │
    ┌──────────▼──────────────────────┐
    │  Dashboard Component Init        │
    ├─────────────────────────────────┤
    │ 1. Set loading state             │
    │ 2. Configure options:            │
    │    • Worker URL                  │
    │    • Container element           │
    │    • Refresh interval            │
    │ 3. Load data                     │
    └──────────────┬────────────────────┘
                   │
    ┌──────────────▼────────────────────┐
    │  Fetch /api/analytics-consolidated from Worker    │
    ├─────────────────────────────────────┤
    │ GET https://analytics.clodo.dev/   │
    │     api/analytics-consolidated      │
    │ Headers: Accept: application/json   │
    └──────────────┬────────────────────┘
                   │
    ┌──────────────▼────────────────────┐
    │  Worker Receives Request           │
    ├─────────────────────────────────────┤
    │ 1. Match route to /api/analytics-consolidated       │
    │ 2. Check CORS (allow clodo.dev)     │
    │ 3. Query KV_ANALYTICS               │
    │ 4. Query KV_CACHE                   │
    │ 5. Return combined response         │
    └──────────────┬────────────────────┘
                   │
    ┌──────────────▼────────────────────┐
    │  Client Receives Data              │
    ├─────────────────────────────────────┤
    │ • Consolidated metrics              │
    │ • AI recommendations                │
    │ • Analysis metadata                 │
    │ • Timestamp                         │
    └──────────────┬────────────────────┘
                   │
    ┌──────────────▼────────────────────┐
    │  Render Dashboard                  │
    ├─────────────────────────────────────┤
    │ 1. Hide loading state               │
    │ 2. Render header                    │
    │ 3. Display metrics cards            │
    │ 4. List recommendations             │
    │ 5. Add filters                      │
    │ 6. Add event listeners              │
    └──────────────┬────────────────────┘
                   │
    ┌──────────────▼────────────────────┐
    │  Dashboard Ready                   │
    ├─────────────────────────────────────┤
    │ User can:                           │
    │ • View all recommendations          │
    │ • Filter by type/priority           │
    │ • Expand details                    │
    │ • Manually refresh                  │
    │ • Auto-refresh on interval          │
    └───────────────────────────────────┘
```

## Recommendation Generation Process

```
┌─────────────────────────────────────────────────┐
│  AI RECEIVES CONSOLIDATED DATA                  │
└──────────────────┬──────────────────────────────┘
                   │
    ┌──────────────▼───────────────────────┐
    │  BUILD ANALYSIS PROMPT                │
    ├───────────────────────────────────────┤
    │ Include:                              │
    │ • Current CTR metrics                 │
    │ • Average position                    │
    │ • Top performing queries              │
    │ • Low performing pages                │
    │ • Traffic trends                      │
    │ • Cache performance                   │
    │                                       │
    │ Ask AI to generate:                   │
    │ • 5-8 actionable recommendations      │
    │ • Prioritized by impact               │
    │ • Categorized by type                 │
    │ • With specific examples              │
    └──────────────┬───────────────────────┘
                   │
    ┌──────────────▼───────────────────────┐
    │  CALL AI API                          │
    ├───────────────────────────────────────┤
    │ POST to Anthropic/OpenAI              │
    │ • Model: Claude 3.5/GPT-4             │
    │ • Max tokens: 4096                    │
    │ • Temperature: 0.7                    │
    │ • Response format: JSON               │
    └──────────────┬───────────────────────┘
                   │
    ┌──────────────▼───────────────────────┐
    │  RECEIVE AI RESPONSE                  │
    ├───────────────────────────────────────┤
    │ 8 structured recommendations:         │
    │                                       │
    │ [                                     │
    │   {                                   │
    │     "type": "content",                │
    │     "priority": "critical",           │
    │     "title": "...",                   │
    │     "description": "...",             │
    │     "recommendations": [              │
    │       {                               │
    │         "action": "...",              │
    │         "rationale": "...",           │
    │         "expectedImpact": "...",      │
    │         "complexity": "low"           │
    │       }                               │
    │     ]                                 │
    │   },                                  │
    │   ...                                 │
    │ ]                                     │
    └──────────────┬───────────────────────┘
                   │
    ┌──────────────▼───────────────────────┐
    │  PARSE & STRUCTURE RESPONSE           │
    ├───────────────────────────────────────┤
    │ 1. Extract JSON                       │
    │ 2. Validate structure                 │
    │ 3. Map to types                       │
    │ 4. Calculate metrics                  │
    │ 5. Extract insights                   │
    └──────────────┬───────────────────────┘
                   │
    ┌──────────────▼───────────────────────┐
    │  BUILD ANALYSIS RESULT                │
    ├───────────────────────────────────────┤
    │ {                                     │
    │   "timestamp": "...",                 │
    │   "model": "claude-3.5",              │
    │   "recommendations": [...],           │
    │   "insights": {                       │
    │     "topOpportunities": [...],        │
    │     "riskAreas": [...],               │
    │     "successMetrics": [...]           │
    │   },                                  │
    │   "metadata": {                       │
    │     "analysisTimeMs": 1234,           │
    │     "tokensUsed": {                   │
    │       "input": 2000,                  │
    │       "output": 1500                  │
    │     }                                 │
    │   }                                   │
    │ }                                     │
    └──────────────┬───────────────────────┘
                   │
    ┌──────────────▼───────────────────────┐
    │  STORE IN KV                          │
    ├───────────────────────────────────────┤
    │ Key: 'latest-analysis'                │
    │ TTL: 1 hour                           │
    │ Accessible via /api/analytics-consolidated            │
    └───────────────────────────────────────┘
```

## Recommendation Type Matrix

```
┌─────────────┬──────────────┬──────────────┬──────────────┐
│   TYPE      │   EXAMPLES   │   PRIORITY   │   EXAMPLES   │
├─────────────┼──────────────┼──────────────┼──────────────┤
│ CONTENT     │ • Rewrite    │ Critical     │ • High       │
│             │   titles     │ High         │   bounce     │
│             │ • Add        │ Medium       │   pages      │
│             │   keywords   │ Low          │ • Outdated   │
│             │ • Update     │              │   content    │
│             │   headers    │              │ • Missing    │
│             │ • Add video  │              │   sections   │
├─────────────┼──────────────┼──────────────┼──────────────┤
│ SEO         │ • Improve    │ Critical     │ • Low CTR    │
│             │   CTR        │ High         │   pages      │
│             │ • Raise      │ Medium       │ • Poor       │
│             │   position   │ Low          │   positions  │
│             │ • Internal   │              │ • Missing    │
│             │   linking    │              │   keywords   │
├─────────────┼──────────────┼──────────────┼──────────────┤
│ TECHNICAL   │ • Core Web   │ Critical     │ • Slow       │
│             │   Vitals     │ High         │   pages      │
│             │ • Mobile     │ Medium       │ • Mobile     │
│             │   friendly   │ Low          │   issues     │
│             │ • Schema     │              │ • Missing    │
│             │   markup     │              │   schema     │
├─────────────┼──────────────┼──────────────┼──────────────┤
│ VISUAL      │ • Add        │ Critical     │ • No images  │
│             │   images     │ High         │ • No video   │
│             │ • Add video  │ Medium       │ • Cluttered  │
│             │ • Improve    │ Low          │   layout     │
│             │   layout     │              │              │
├─────────────┼──────────────┼──────────────┼──────────────┤
│ PERFORMANCE │ • Optimize   │ Critical     │ • High LCP   │
│             │   images     │ High         │ • Poor CLS   │
│             │ • Cache      │ Medium       │ • FID issue  │
│             │   better     │ Low          │ • Slow TTFB  │
├─────────────┼──────────────┼──────────────┼──────────────┤
│ UX          │ • Improve    │ Critical     │ • High       │
│             │   nav        │ High         │   bounce     │
│             │ • Better     │ Medium       │ • Confusing  │
│             │   CTA        │ Low          │   layout     │
├─────────────┼──────────────┼──────────────┼──────────────┤
│ MESSAGING   │ • Clarify    │ Critical     │ • Vague      │
│             │   value prop │ High         │   messaging  │
│             │ • Better     │ Medium       │ • Poor CTA   │
│             │   headlines  │ Low          │ • Weak value │
└─────────────┴──────────────┴──────────────┴──────────────┘
```

## API Endpoint Usage Flow

```
CLIENT REQUESTS:

1. Get Latest Data & Recommendations
   GET /api/analytics-consolidated
   ↓
   Response: {
     consolidated: {...},
     analysis: {...}
   }

2. Get Specific Recommendations
   GET /api/recommendations?type=seo&priority=high
   ↓
   Response: {
     recommendations: [...]
   }

3. Get Metrics Summary
   GET /api/metrics
   ↓
   Response: {
     metrics: {...}
   }

4. Get Insights
   GET /api/insights
   ↓
   Response: {
     insights: {...},
     recommendationCounts: {...}
   }

5. Health Check
   GET /health
   ↓
   Response: {
     status: 'healthy'
   }


ADMIN OPERATIONS:

1. Manual Data Extraction
   POST /extract
   Headers: Authorization: Bearer <ADMIN_TOKEN>
   ↓
   Triggers extraction from all sources

2. Manual AI Analysis
   POST /analyze
   Headers: Authorization: Bearer <ADMIN_TOKEN>
   ↓
   Triggers AI analysis on latest data

3. Clear Cache
   POST /admin/cache/clear
   Headers: Authorization: Bearer <ADMIN_TOKEN>
   ↓
   Clears all cached data
```

## Caching Strategy

```
DATA LAYER:
┌──────────────────────────────────────────────────┐
│           KV_ANALYTICS (30 days)                 │
│                                                  │
│ • consolidated-latest                           │
│   └─ Holds all consolidated data                │
│   └─ TTL: 30 days                               │
│   └─ Size: ~100-500KB                           │
│                                                  │
│ • last-extraction                               │
│   └─ Extraction metadata                        │
│   └─ TTL: 7 days                                │
└──────────────────────────────────────────────────┘

CACHE LAYER:
┌──────────────────────────────────────────────────┐
│           KV_CACHE (1 hour)                      │
│                                                  │
│ • latest-analysis                               │
│   └─ AI recommendations                         │
│   └─ TTL: 1 hour                                │
│   └─ Size: ~50-200KB                            │
│                                                  │
│ • analysis-status                               │
│   └─ Current analysis state                     │
│   └─ TTL: 6 hours                               │
│                                                  │
│ • last-extraction-time                          │
│   └─ Timestamp of last extraction               │
│   └─ TTL: 30 days                               │
└──────────────────────────────────────────────────┘

HTTP CACHE HEADERS:
┌──────────────────────────────────────────────────┐
│           Response Headers                      │
│                                                  │
│ Cache-Control: public, max-age=3600             │
│ └─ Allows browser/CDN caching for 1 hour       │
│                                                  │
│ ETag: <hash>                                    │
│ └─ Enables conditional requests                │
│                                                  │
│ Content-Type: application/json                  │
│ └─ Specifies response format                    │
└──────────────────────────────────────────────────┘

CACHE HIT FLOW:
┌──────────────────────────────────────────────────┐
│  Browser Cache                                   │
│  (keeps data for 1 hour)                        │
│            ↓                                     │
│  Cloudflare CDN Cache                           │
│  (if available at edge)                         │
│            ↓                                     │
│  Worker KV Cache                                │
│  (always has latest)                            │
│            ↓                                     │
│  Regenerate                                     │
│  (on schedule or manual trigger)                │
└──────────────────────────────────────────────────┘
```

---

**These diagrams help visualize how data flows through the system at each stage.** 

Refer back to these when understanding the architecture or explaining the system to others! 📊

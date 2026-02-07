# Data Strategy — Visibility Analytics

> Comprehensive strategy for historical backfill, incremental extraction, expanded data types, and data lifecycle management.

---

## 1. Data Sources & API Limits

| Source | Max History | Rate Limits | Incremental? | Data Types |
|--------|-----------|-------------|-------------|------------|
| **GSC Search Analytics** | 16 months | 200 req/min | Yes (date ranges) | Queries, pages, countries, devices, trends, search appearance |
| **GSC URL Inspection** | Current state | 2,000 URLs/day | N/A (per-URL) | Indexing status, crawl info, mobile usability, rich results |
| **Bing Webmaster** | ~6 months | Varies | Partial | Queries, pages, traffic, date series, page stats (crawl/index) |
| **Cloudflare Analytics** | 30 days (GraphQL) | 1,200 req/5min | Yes (date ranges) | Traffic, pages, countries, cache, errors, security |

---

## 2. Three-Phase Extraction Model

### Phase A — Historical Backfill (First Run)

Pull maximum available history in **resumable chunks**:

```
GSC:  16 months ÷ 30-day chunks = ~16 chunks (9 API calls each)
Bing: Full available history in one pass
CF:   30 days max (API limitation)
```

Each chunk:
1. Fetch 30-day window of data (all 9 GSC dimension sets)
2. Store raw data to R2 under `{source}/daily/{YYYY-MM-DD}.json`
3. Update catalog with completed date range
4. Save progress → resume on next execution if interrupted

**Resumability**: Backfill state tracked in KV. If Worker times out mid-backfill, the next invocation picks up from the last completed chunk.

### Phase B — Daily Incremental Delta

After backfill completes, daily cron extracts only new data:

```
GSC:  last_extraction_date+1  →  today-2 (2-day data lag)
Bing: Latest available data
CF:   last_extraction_date    →  today
```

Delta data is:
1. Stored to R2 (same daily schema)
2. Merged with historical R2 data for the analysis window
3. Passed to consolidator → AI pipeline

### Phase C — Periodic Re-Validation

Weekly full re-fetch of the last 28 days to catch:
- GSC data corrections (Google revises data up to 3 days retroactively)
- Missed data from API failures
- Data integrity validation

---

## 3. R2 Storage Schema

```
visibility-analytics-data/
├── _catalog.json                        # Master data catalog
│
├── gsc/
│   ├── daily/{YYYY-MM-DD}.json          # Daily metrics aggregate
│   ├── queries/{YYYY-MM-DD}.json        # Full query data
│   ├── pages/{YYYY-MM-DD}.json          # Full page data
│   ├── query-page/{YYYY-MM-DD}.json     # Query×Page mapping
│   ├── query-country/{YYYY-MM-DD}.json  # Query×Country
│   ├── query-device/{YYYY-MM-DD}.json   # Query×Device
│   ├── query-date/{YYYY-MM-DD}.json     # Query×Date trends
│   ├── page-country/{YYYY-MM-DD}.json   # Page×Country
│   ├── page-device/{YYYY-MM-DD}.json    # Page×Device
│   ├── page-date/{YYYY-MM-DD}.json      # Page×Date trends
│   ├── search-appearance/{YYYY-MM-DD}.json
│   ├── indexing/{YYYY-MM-DD}.json       # URL inspection results
│   ├── rollups/
│   │   ├── weekly/{YYYY-Www}.json       # Weekly aggregates
│   │   └── monthly/{YYYY-MM}.json       # Monthly aggregates
│   └── backfill/
│       └── progress.json                # Backfill resumption state
│
├── bing/
│   ├── daily/{YYYY-MM-DD}.json          # Full Bing data snapshot
│   ├── indexing/{YYYY-MM-DD}.json       # Page stats (crawl/index)
│   └── rollups/
│       ├── weekly/{YYYY-Www}.json
│       └── monthly/{YYYY-MM}.json
│
├── cloudflare/
│   ├── daily/{YYYY-MM-DD}.json          # Traffic, pages, countries
│   ├── errors/{YYYY-MM-DD}.json         # 4xx/5xx error tracking
│   ├── security/{YYYY-MM-DD}.json       # Firewall/bot events
│   └── rollups/
│       ├── weekly/{YYYY-Www}.json
│       └── monthly/{YYYY-MM}.json
│
└── consolidated/
    └── daily/{YYYY-MM-DD}.json          # Full consolidated snapshot
```

---

## 4. KV Catalog Keys

```
# Data catalog — what date ranges exist per source
catalog:gsc         → { earliest, latest, totalDays, gaps[], lastUpdated }
catalog:bing        → { earliest, latest, totalDays, gaps[], lastUpdated }
catalog:cloudflare  → { earliest, latest, totalDays, gaps[], lastUpdated }

# Backfill state — resumable progress
backfill:status     → { state, progress%, currentChunk, totalChunks, started, updated }
backfill:gsc        → { completedChunks[], nextStartDate, errors[] }

# Extraction timestamps — per source
extraction:last:gsc         → ISO timestamp of last successful GSC extraction
extraction:last:bing        → ISO timestamp of last successful Bing extraction
extraction:last:cloudflare  → ISO timestamp of last successful CF extraction

# Lifecycle tracking
lifecycle:last-rollup       → ISO timestamp of last rollup execution
lifecycle:last-purge        → ISO timestamp of last purge execution
lifecycle:stats             → { hotDays, warmWeeks, coldMonths, bytesReclaimed }
```

---

## 5. Expanded Data Types

### 5a. GSC URL Inspection (NEW)

Uses the [URL Inspection API](https://developers.google.com/search-console/docs/url-inspection) to get:

| Field | Description |
|-------|-------------|
| `indexingState` | INDEXED, NOT_INDEXED, BLOCKED_BY_ROBOTS, etc. |
| `coverageState` | Submitted and indexed, Crawled but not indexed, etc. |
| `crawlTime` | Last crawl timestamp |
| `crawlStatus` | HTTP status code during crawl |
| `mobileUsability` | MOBILE_FRIENDLY or issues list |
| `richResults` | Structured data detected types |
| `referringUrls` | Internal/external links Google found |

**Strategy**: Inspect the top N pages by impressions (budget: 2,000/day). Prioritize:
1. Pages with declining traffic (potential deindexing)
2. New pages (verify indexing)
3. Pages not inspected in 7+ days (rotation)

### 5b. Bing Crawl & Index Status (EXISTS)

Already extracted via `fetchBingPageStats`:
- `crawledDate`, `httpStatus`, `inIndex`, `issues[]`

**Enhancement**: Store separately as `bing/indexing/{date}.json` for time-series tracking of indexing changes.

### 5c. Cloudflare Error Tracking (NEW)

Via GraphQL, track:
- **4xx errors**: 404 not found, 403 forbidden (broken links, access issues)
- **5xx errors**: 500/502/503 (server health)
- **Security events**: Firewall blocks, bot challenges, DDoS mitigations
- **Performance**: TTFB percentiles, slow URLs

### 5d. Indexing Health Dashboard

Cross-source indexing picture:
- Pages indexed in Google vs Bing vs neither
- Pages in sitemap but not indexed
- Indexing velocity (new pages → indexed timeline)
- Crawl budget utilization

---

## 6. Data Lifecycle Tiers

### Tier 1 — Hot (0–90 days)
- **Granularity**: Full daily data, all dimensions
- **Storage**: Individual R2 files per day per source
- **Use**: Real-time dashboard, trend detection, anomaly alerts, AI analysis

### Tier 2 — Warm (91–365 days)
- **Granularity**: Weekly rollups
- **Content**: Top 200 queries, top 100 pages, device/geo summary, totals
- **Storage**: `rollups/weekly/{YYYY-Www}.json`
- **Use**: Seasonal analysis, YoY comparison baseline, long-term trends

### Tier 3 — Cold (366 days – 3 years)
- **Granularity**: Monthly rollups
- **Content**: Top 100 queries, top 50 pages, summary metrics
- **Storage**: `rollups/monthly/{YYYY-MM}.json`
- **Use**: Annual planning, multi-year trend analysis

### Tier 4 — Archive (3+ years)
- **Granularity**: Yearly summaries
- **Content**: Key metrics only (total clicks, impressions, avg position, page count)
- **Storage**: `rollups/yearly/{YYYY}.json`
- **Use**: Historical baseline, business intelligence

### Purge Rules
- Granular daily data → deleted after confirmed weekly rollup exists (91+ days old)
- Weekly rollups → deleted after confirmed monthly rollup exists (366+ days old)
- Monthly rollups → deleted after confirmed yearly rollup exists (3+ years old)
- Yearly rollups → kept indefinitely

---

## 7. Rollup Computation

### Weekly Rollup (from 7 daily files)
```javascript
{
  period: { start: "2026-01-05", end: "2026-01-11", type: "weekly" },
  gsc: {
    totalClicks, totalImpressions, avgCTR, avgPosition,
    topQueries: [top 200 by impressions],
    topPages: [top 100 by impressions],
    deviceSummary: { mobile: {}, desktop: {}, tablet: {} },
    geoSummary: [top 20 countries],
    searchAppearance: { richResult: n, amp: n, video: n }
  },
  bing: { totalClicks, totalImpressions, topQueries: [top 100] },
  cloudflare: { totalRequests, totalBytes, cacheHitRate, topPages: [top 50] },
  indexing: {
    totalIndexed, totalNotIndexed, newlyIndexed, deindexed,
    crawlErrors: { count, topUrls }
  }
}
```

### Monthly Rollup (from 4-5 weekly files)
Same structure but with reduced detail (fewer top queries/pages).

---

## 8. Implementation Order

1. **Data Catalog** — `src/storage/data-catalog.mjs`
2. **Backfill Manager** — `src/extractors/backfill-manager.mjs`
3. **Delta Merger** — `src/storage/delta-merger.mjs`
4. **GSC URL Inspection** — `src/extractors/gsc-indexing.mjs`
5. **CF Error Tracking** — Enhanced `src/extractors/cloudflare.mjs`
6. **Data Lifecycle** — `src/storage/data-lifecycle.mjs`
7. **Orchestrator Wiring** — Updated extraction + consolidation flow
8. **API Endpoints** — Backfill trigger, lifecycle status, data range queries
9. **Tests** — Unit tests for all new modules

---

## 9. Cron Schedule

```toml
[triggers]
crons = [
  "0 9 * * *",      # Daily extraction + analysis (9 AM UTC)
  "0 3 * * 0",      # Weekly re-validation + lifecycle rollup (3 AM UTC, Sunday)
  "0 4 1 * *"       # Monthly deep cleanup + archive (4 AM UTC, 1st of month)
]
```

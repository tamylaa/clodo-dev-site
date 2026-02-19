# Improvement Records: Technical Specification

> Discussion captured: February 2026
> Context: Detailed spec for the improvement records system — the core differentiating feature.

---

## Why This Is The Product

Every SEO tool says: **"Here's what's wrong."**
Nobody says: **"Here's what you changed, here's what happened, here's the pattern."**

Improvement records transform raw data into a **progress narrative**. They answer:
1. What did we change?
2. Did it work?
3. Should we do it again?
4. What should we do before publishing new content?

---

## System Overview

```
Change Detection → Snapshot + Diff → Wait (14-21 days) → Measure Impact → Pattern Analysis → Recommendations
       ↑                                                                              ↓
  Shopify Webhooks                                                          Predictive Templates
  GSC Data Changes                                                          "Apply to similar" actions
  Manual Annotations                                                        Pre-publish checklists
```

---

## Change Detection Sources

### Automatic Detection

#### 1. Shopify Webhooks
| Event | What We Track |
|-------|---------------|
| `products/update` | Title, description, images, tags, vendor, type |
| `products/create` | New product — baseline snapshot |
| `products/delete` | Removed page — track de-indexing |
| `collections/update` | Collection title, description, products in collection |
| `pages/update` | Static page content changes |
| `articles/update` | Blog post content changes |
| `themes/update` | Theme change — potential site-wide impact |

#### 2. Daily Content Snapshots
- Crawl product/page URLs daily (or 2-3x/week)
- Diff against previous snapshot:
  - Word count change
  - Schema presence/absence
  - Header structure (H1, H2 changes)
  - Image count change
  - Internal link count
  - Meta title/description changes

#### 3. GSC Data Monitoring
- Position changes >3 spots (trigger investigation)
- CTR anomalies (sudden drops/spikes)
- New queries appearing for a URL
- Queries disappearing from a URL

### Manual Annotations
Store owners or agencies can manually log changes:
- "Launched new collection page"
- "Ran site speed optimization"
- "Changed hosting provider"
- "Google algorithm update noted"

These create context anchors in the timeline that help explain data movements.

---

## Attribution Model

### The Lag Problem
Google doesn't re-rank a page instantly. Changes take 7-28 days to show in rankings.

### Attribution Window
```
Change detected at T0
├── Wait period: T0 to T0+14 days (minimum observation)
├── Measurement window: T0+14 to T0+28 days
├── Compare: metrics at T0 vs metrics at T0+14..28
└── Confidence based on:
    ├── Data volume (enough queries/impressions?)
    ├── Confounders (other changes to same URL in window?)
    ├── Seasonality (is this just a normal fluctuation?)
    └── Magnitude (is the change statistically significant?)
```

### Confidence Levels
| Level | Criteria |
|-------|----------|
| **High** | Single change to URL, >100 impressions, >3 position change, no confounders |
| **Medium** | Multiple minor changes, >50 impressions, >2 position change |
| **Low** | Multiple major changes, <50 impressions, or <2 position change |
| **Inconclusive** | Too many confounders, insufficient data, or no measurable change |

### Confounder Handling
- If URL had multiple changes in the window → attribute to ALL changes (shared credit)
- If site-wide change happened (e.g., theme update) → flag all records in that period
- If Google algorithm update detected → annotate timeline, reduce confidence on all records

---

## Data Model (Detailed)

### ImprovementRecord
```javascript
{
  id: "ir_abc123",
  storeId: "store_xyz",
  createdAt: "2026-02-15T10:30:00Z",
  
  // Source of detection
  source: "webhook" | "snapshot_diff" | "gsc_anomaly" | "manual",
  
  // What changed
  change: {
    type: "content" | "schema" | "technical" | "structure" | "meta",
    urls: ["https://store.com/products/blue-widget"],
    pageType: "product" | "collection" | "page" | "blog_post",
    
    details: [
      {
        field: "description",
        before: { value: "A blue widget.", wordCount: 4 },
        after: { value: "Premium handcrafted blue widget...", wordCount: 280 },
        delta: "Description expanded from 4 to 280 words"
      },
      {
        field: "schema",
        before: { present: false, types: [] },
        after: { present: true, types: ["Product", "Review"] },
        delta: "Product + Review schema added"
      }
    ],
    
    summary: "Product description expanded (4→280 words) and schema added"
  },
  
  // Impact measurement
  impact: {
    status: "pending" | "measuring" | "measured" | "inconclusive",
    attributionWindowStart: "2026-03-01T00:00:00Z",
    attributionWindowEnd: "2026-03-15T00:00:00Z",
    
    baseline: {
      avgPosition: 34.2,
      totalClicks: 3,
      totalImpressions: 120,
      avgCtr: 0.025,
      period: "2026-02-01 to 2026-02-14"
    },
    
    measured: {
      avgPosition: 18.5,
      totalClicks: 15,
      totalImpressions: 280,
      avgCtr: 0.054,
      period: "2026-03-01 to 2026-03-14"
    },
    
    delta: {
      positionChange: -15.7,       // negative = improved
      clicksChange: +12,
      impressionsChange: +160,
      ctrChange: +0.029,
      estimatedRevenueImpact: "$45/month"  // if conversion data available
    },
    
    confidence: "high",
    confounders: [],
    summary: "Position improved 16 spots. Clicks increased from 3 to 15/week."
  },
  
  // Pattern matching
  pattern: {
    clusterId: "pattern_desc_expansion",
    clusterLabel: "Description expansion (short → 250+ words)",
    similarRecords: ["ir_def456", "ir_ghi789"],
    avgImpact: { positionChange: -12.3, clicksChange: +8 },
    applicableTo: [
      {
        url: "https://store.com/products/red-widget",
        currentWordCount: 12,
        estimatedImpact: "Position could improve ~12 spots based on similar changes"
      }
    ]
  }
}
```

### ImprovementPattern
```javascript
{
  id: "pattern_desc_expansion",
  storeId: "store_xyz",
  label: "Description expansion (short → 250+ words)",
  changeType: "content",
  pageType: "product",
  
  records: ["ir_abc123", "ir_def456", "ir_ghi789"],
  
  avgImpact: {
    positionChange: -12.3,
    clicksChange: +8,
    ctrChange: +0.021
  },
  
  confidence: "high",    // based on number of records + consistency
  sampleSize: 3,
  
  recommendation: {
    text: "Expand product descriptions to 250-400 words. This has consistently improved rankings by ~12 positions in your store.",
    applicableUrls: [
      "https://store.com/products/red-widget",
      "https://store.com/products/green-widget"
    ],
    estimatedTotalImpact: "+24 position improvements across 2 pages"
  }
}
```

### PrePublishTemplate
```javascript
{
  id: "template_product",
  storeId: "store_xyz",
  pageType: "product",
  updatedAt: "2026-03-01T00:00:00Z",
  
  checklist: [
    {
      field: "description",
      recommendation: "250-400 words",
      benchmark: 310,           // store's best performers average
      evidenceRecords: ["ir_abc123", "ir_def456"],
      impact: "Products with 250+ words rank 12 positions higher in your store"
    },
    {
      field: "images",
      recommendation: "5+ product images",
      benchmark: 6,
      evidenceRecords: ["ir_img001", "ir_img002"],
      impact: "Products with 5+ images have 23% lower bounce rate"
    },
    {
      field: "schema",
      recommendation: "Product + Review schema",
      benchmark: ["Product", "Review"],
      evidenceRecords: ["ir_abc123"],
      impact: "Schema pages have 2.9% higher CTR in your store"
    },
    {
      field: "internalLinks",
      recommendation: "Link from 2-3 collection pages",
      benchmark: 3,
      evidenceRecords: [],
      impact: "Based on top performers — not enough data yet for your store"
    }
  ],
  
  estimatedTimeToRank: {
    weeks: "3-6",
    basis: "Based on your domain authority and previous new product indexing speed"
  }
}
```

---

## Storage Architecture

### R2 Storage Layout (Per Store)
```
r2-bucket/
├── store_xyz/
│   ├── snapshots/
│   │   ├── 2026-02-15.json       # Daily content snapshot
│   │   ├── 2026-02-16.json
│   │   └── ...
│   ├── improvements/
│   │   ├── records/
│   │   │   ├── ir_abc123.json
│   │   │   └── ir_def456.json
│   │   ├── patterns/
│   │   │   └── pattern_desc_expansion.json
│   │   └── templates/
│   │       └── template_product.json
│   ├── gsc/
│   │   ├── 2026-02-15.json       # Daily GSC data
│   │   └── ...
│   └── catalog.json              # Index of all data
```

### KV Storage (Fast Lookups)
```
Key: store_xyz:latest_snapshot     → pointer to latest R2 snapshot
Key: store_xyz:pending_records     → list of records awaiting measurement
Key: store_xyz:active_patterns     → current pattern summaries
Key: store_xyz:templates           → current pre-publish templates
```

---

## Processing Pipeline

### Daily Pipeline (Cron Trigger)
```
1. Fetch GSC data (48-72 hour lag)
2. Fetch latest Shopify product/page data
3. Diff against previous snapshot
4. Create ImprovementRecords for detected changes
5. Check pending records (past attribution window?)
   → If yes: measure impact, calculate delta, assign confidence
6. Re-cluster patterns (new records may change patterns)
7. Regenerate pre-publish templates
8. Store everything to R2
9. Update KV indexes
```

### Event Pipeline (Webhook-Triggered)
```
1. Receive Shopify webhook (product update, etc.)
2. Snapshot the changed content
3. Create ImprovementRecord immediately (impact = pending)
4. Queue for measurement after attribution window
```

---

## UI Components (Shopify Embedded)

### 1. Improvement Timeline (Primary View)
- Chronological list of all changes + impacts
- Filter by: page type, change type, confidence level
- Visual indicators: green (positive impact), red (negative), gray (pending)

### 2. Pattern Summary Cards
- "Description expansion works: avg +12 positions (3 records)"
- "Schema addition works: avg +2.9% CTR (2 records)"
- Action button: "Apply to 5 more pages"

### 3. Pre-Publish Checklist
- Appears when creating/editing a product in Shopify admin
- Shows store-specific recommendations with evidence
- Progress bar: "Your page meets 3/5 criteria"

### 4. Weekly Progress Email
- Summary of changes made + impacts measured
- New patterns detected
- Upcoming recommendations

---

## Success Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| Records created/month | 10+ per active store | Count webhook + diff detections |
| Attribution accuracy | >70% high-confidence records | Manual spot-check against GSC data |
| Pattern detection | 3+ patterns within 3 months | Count distinct clusters |
| User engagement | 3x/week app opens | Shopify app analytics |
| Recommendation adoption | >30% acted on | Track "apply to similar" clicks |

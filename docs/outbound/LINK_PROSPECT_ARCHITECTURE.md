# Link Prospect Module — Technical Architecture & Workflow

**Document Version:** 1.0  
**Status:** Design Phase (Pre-Implementation)  
**Created:** February 14, 2026

---

## 📋 Executive Summary

Transform theoretical backlink recommendations into actionable link-building playbooks by:
1. Identifying prospect sites most likely to link to the domain (heuristic + API-driven)
2. Discovering contact methods and partnership opportunities
3. Generating AI-guided personalized outreach strategies

**Time to Value:** Top 5 prospects identified in Phase 1 (2-3 days)  
**Differentiator:** Only tool that suggests concrete link targets + contact info + AI-personalized outreach

---

## 🏗️ System Architecture

### High-Level Data Flow

```
Analytics Pipeline
    ↓
[backlinks.mjs] — Authority Scoring
    ↓
[NEW] link-prospects.mjs — Prospect Discovery & Scoring
    ├── Input: consolidatedData, backlinks, env vars
    ├── Phase 1: Heuristic-based (always works)
    │   ├── Competitor ranking analysis
    │   ├── Common domain extraction
    │   └── Topical relevance scoring
    ├── Phase 2: API-backed (optional, if configured)
    │   ├── Ahrefs/Moz competitor backlinks
    │   └── Enhanced scoring
    └── Output: Top 5 prospects + metadata
        ↓
[cockpit-renderer.mjs] — UI Integration
    ├── Includes prospects in backlinks data
    └── Passes to buildAuthorityCard()
        ↓
[card-library.mjs] buildAuthorityCard()
    ├── Current: Shows "Authority Diagnostics"
    ├── NEW: Shows "Top 5 Link Prospects"
    │   ├── Prospect name, DA, contact email
    │   ├── Why they'd care (topical relevance)
    │   └── Partnership opportunities
    └── UI Component
        ↓
[ai-integration layer] (Phase 3)
    ├── Takes top prospect
    ├── Generates outreach template
    ├── Suggests anchor text
    └── Recommends landing page
```

---

## 🔄 Worker Service Responsibilities

### 1. **Analytics Worker** (`src/workers/handler.mjs`)
**Unchanged.** Orchestrates pipeline.

### 2. **Backlinks Extractor** (`src/extractors/backlinks.mjs`) 
**Enhanced.** After `estimateAuthorityFromGSC()`:
- Calls new `identifyLinkProspects()` function
- Returns prospects array in BacklinkReport

```javascript
// Before (current)
return {
  authorityScore,
  signals,
  recommendations,
  pageBottlenecks,
  analyzedAt
};

// After (added)
return {
  authorityScore,
  signals,
  recommendations,
  pageBottlenecks,
  linkProspects,    // NEW
  analyzedAt
};
```

### 3. **Link Prospect Module** (`src/extractors/link-prospects.mjs`) — NEW
**Responsibility:** Identify and score prospect sites

**Input:**
```javascript
{
  consolidatedData,    // GSC queries, pages, competitors
  backlinks,          // Current authority data
  siteUrl,            // Domain being analyzed
  env: {
    AHREFS_API_KEY,   // Optional Phase 2
    MOZ_API_KEY       // Optional Phase 2
  }
}
```

**Output:**
```javascript
{
  prospects: [
    {
      rank: 1,
      targetSite: "databricks.com",
      targetSection: "/blog",
      domainAuthority: 82,
      spamScore: 8,
      backlinksToCompetitors: 12,
      recentTopics: ["DevOps", "Data Pipeline"],
      topicalRelevance: {
        score: 92,      // 0-100
        reason: "Exact match: platform + infrastructure"
      },
      contact: {
        method: "partnerships@databricks.com",
        difficulty: "medium",
        alternatives: ["sales@databricks.com", "website form"]
      },
      partnershipOptions: [
        { type: "partner_directory", url: "...", effort: "low" },
        { type: "sponsorship", event: "...", effort: "high" }
      ],
      rationale: "Links to 12 DevOps platforms; you fit editorial pattern",
      discoveryMethod: "heuristic" | "ahrefs" | "moz"
    },
    // ... 4 more prospects
  ],
  metadata: {
    discoveredAt: "2026-02-14T...",
    dataQuality: "heuristic" | "api-backed",
    confidenceLevel: 0.75
  }
}
```

---

## 📊 Prospect Discovery Strategy

### Phase 1: Heuristic-Based (No External API)

**Step 1: Competitor Ranking Analysis**
```
Input: GSC queries (user's rankings)
Logic: "If I'm ranking for 'DevOps automation', who else ranks?"
Process:
  1. Take top 20 keywords by impressions
  2. For each keyword, extract SERP competitors from GSC data
  3. Aggregate: "What domains consistently appear with us?"
Output: [domain1, domain2, domain3, ...]
```

**Step 2: Common Link Extraction**
```
Input: Competitor domains
Logic: "What sites link to these competitors?"
Process:
  1. For each competitor domain (from GSC SERP data)
  2. Check if backlinks module has data on their linking domains
  3. Aggregate all referring domains
  4. Filter: Exclude very low-authority sites (DA < 15)
  5. Deduplicate
Output: [site1, site2, site3, ...] sorted by DA desc
```

**Step 3: Topical Relevance Scoring**
```
For each prospect site:
  Score = (keyword_overlap * 0.4) + (competitor_match * 0.3) + 
           (section_relevance * 0.3)

  where:
  - keyword_overlap: How many of user's top keywords do they rank for?
  - competitor_match: How many competitors do they link to?
  - section_relevance: Does site have blog/resources section we could fit?

Output: Score 0-100
```

**Step 4: Contact Discovery** (Heuristic)
```
For each prospect:
  1. Standard patterns:
     - partnerships@{domain}
     - press@{domain}
     - hello@{domain}
     - contact@{domain}
  2. Look for contact page URL
  3. Make educated guess about contact person title
     ("If they have a partner directory, contact 'Head of Partnerships'")

Output: { email, method, fallbackUrl }
```

**Step 5: Partnership Pattern Detection** (Heuristic)
```
Check for common patterns:
  1. "Do they have /partners or /partnerships page?" (grep for keywords)
  2. "Do they sponsor industry events?" (search previous mentions)
  3. "Do they have an ecosystem/integrations section?"
  4. "Do they link generously to other tools/platforms?"

Output: [ { type, effort, reason } ]
```

### Phase 2: API-Backed (Ahrefs/Moz Integration)

**When to use:** If API keys configured, supplement heuristic with real data

```
For each heuristic prospect:
  1. Query Ahrefs: "backlinks to this domain"
  2. Filter: Only keep links from news/editorial sites (not all backlinks)
  3. Find: "Which of these linking sites also link to our competitors?"
  4. Boost score if overlapping

Result: More accurate prospect scoring
```

---

## 🎯 Prospect Scoring Algorithm

### Final Rank = Base Score × Multipliers

```
Base Score (0-100):
  = (relevance_score * 0.35) +
    (authority_score * 0.30) +
    (competitor_match_pct * 0.25) +
    (contact_ease * 0.10)

Multipliers:
  × 1.5 if has official partner program (easy contact)
  × 1.3 if recently published similar content
  × 0.8 if very competitive niche (hard to get link from)
  × 0.5 if no clear contact method

Result: Ranked 1-5 by final score
```

---

## 💻 Implementation Phases

### Phase 1: Core Heuristic Module (2-3 days)
**File:** `src/extractors/link-prospects.mjs`

```javascript
export async function identifyLinkProspects(
  consolidatedData,
  currentBacklinks,
  siteUrl,
  options = {}
) {
  // 1. Extract competitor domains from SERP data
  const competitors = extractCompetitorDomains(consolidatedData);
  
  // 2. Find common linking domains
  const prospectDomains = findCommonLinkers(competitors, currentBacklinks);
  
  // 3. Score each prospect
  const scored = scoreProspects(prospectDomains, consolidatedData, siteUrl);
  
  // 4. Discover contacts
  const withContacts = await discoverContacts(scored);
  
  // 5. Return top 5
  return {
    prospects: withContacts.slice(0, 5),
    metadata: { discoveryMethod: 'heuristic', timestamp: new Date() }
  };
}
```

**Integration Point:**
```javascript
// In backlinks.mjs estimateAuthorityFromGSC()
const prospects = await identifyLinkProspects(
  consolidatedData,
  null,  // no API data yet
  siteUrl
);

return {
  // ... existing return fields
  linkProspects: prospects,  // NEW
};
```

### Phase 2: API-Backed Enhancement (1 week)
**Dependencies:** Ahrefs/Moz API keys (optional)

```javascript
// In link-prospects.mjs
if (env.AHREFS_API_KEY) {
  const apiProspects = await enhanceWithAhrefsData(
    prospectDomains,
    siteUrl,
    env.AHREFS_API_KEY
  );
  // Merge or replace heuristic scores with API data
}
```

### Phase 3: AI Engine Outreach Templates (1-2 weeks)
**File:** `src/ai/link-outreach-engine.mjs` — NEW

```javascript
export async function generateOutreachStrategy(prospect, userDomain, aiProvider) {
  // Takes top prospect, generates:
  // 1. Personalized email template
  // 2. Anchor text suggestions
  // 3. Landing page recommendations
  // 4. Timing/sequencing advice
  
  const relevantKeywords = findOrphanedKeywordsForProspect(prospect);
  const landingPages = rankPagesForProspect(prospect);
  
  const aiPrompt = buildOutreachPrompt(
    prospect,
    userDomain,
    relevantKeywords,
    landingPages
  );
  
  return await callAIEngine(aiProvider, aiPrompt);
}
```

### Phase 4: UI Integration (1-2 days)
**File:** `src/visualization/cockpit/components/card-library.mjs`

Update `buildAuthorityCard()`:
```javascript
export function buildAuthorityCard(backlinks, siteDomain, queries) {
  // ... existing diagnostics section
  
  // NEW: Link Prospects section
  if (backlinks.linkProspects?.length) {
    return `
      <div class="authority-prospects">
        <h3>🎯 Top 5 Link Prospects</h3>
        ${backlinks.linkProspects.map(p => `
          <div class="prospect-card">
            <div class="prospect-header">
              <span class="prospect-domain">${p.targetSite}</span>
              <span class="prospect-da">DA ${p.domainAuthority}</span>
              <span class="prospect-relevance">${p.topicalRelevance.score}% match</span>
            </div>
            <div class="prospect-reason">${p.rationale}</div>
            <div class="prospect-contact">
              <a href="mailto:${p.contact.method}">${p.contact.method}</a>
              <span class="contact-difficulty">${p.contact.difficulty}</span>
            </div>
            <div class="prospect-partnerships">
              ${p.partnershipOptions.map(opt => 
                `<span class="partnership-badge">${opt.type} (${opt.effort})</span>`
              ).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }
}
```

---

## 🔗 Integration Points with Existing System

### 1. **Analytics Pipeline**
```
Pre-existing flow:
  consolidatedData → backlinks.mjs → cockpit-renderer.mjs → cockpit-html.mjs

New integration:
  consolidatedData → backlinks.mjs → [CALL link-prospects.mjs] → return prospects
                                    ↓
                          cockpit-renderer.mjs (includes prospects)
                                    ↓
                          buildAuthorityCard (displays prospects)
```

### 2. **Data Flow Through Worker**
```
POST /dashboard/analyze
  ├── Triggers analysis workflow
  ├── Runs backlinks.mjs (enhanced)
  │   └── Calls identifyLinkProspects() internally
  ├── Returns consolidatedData + backlinks + prospects
  └── Stored in KV for UI access

GET /api/latest
  └── Returns analysis with linkProspects array
```

### 3. **AI Engine Hook** (Phase 3)
```
Cockpit UI receives linkProspects[0]
  ↓
User clicks on prospect
  ↓
Frontend calls: POST /dashboard/ai-outreach
  ├── Body: { prospectIndex: 0, keyword: "..." }
  ├── Worker calls ai-engine service
  ├── ai-outreach-engine.mjs generates template
  └── Returns to UI for user review
```

---

## 📝 Discussion Points & Design Decisions

### D1: Heuristic vs API-First Approach
**Question:** Should we rely on heuristic scoring initially, or require Ahrefs/Moz API?

**Decision Rationale:**
- ✅ **Heuristic First (Recommended)**
  - Works for any user without additional API costs
  - 70-80% as accurate as API for top prospects
  - Users with API keys can enable Phase 2 for enhancement
  - Lower barrier to adoption

**Alternative:**
- ❌ **API-First**
  - More accurate
  - Requires Ahrefs/Moz paid subscription
  - Limits adoption; not everyone has API keys

### D2: Prospect Count
**Question:** Top 5, Top 10, or Dynamic?

**Decision Rationale:**
- ✅ **Top 5 (Recommended)**
  - Prevents overwhelm (actionable, not inventory)
  - User can focus on highest-probability targets
  - Fits card layout without scrolling
  - Matches "authority bottlenecks" pattern (also 5)

**Alternative:**
- ❌ **Top 10**: Too much, user paralysis
- ❌ **Dynamic**: Confusing UX

### D3: Contact Discovery Accuracy
**Question:** How accurate should contact emails be?

**Decision Rationale:**
- ✅ **Heuristic + Optional API (Recommended)**
  - Phase 1: Use domain patterns (partnerships@, press@, /contact page)
  - Phase 2: Integrate Hunter.io/Apollo (paid, optional)
  - Show confidence level to user: "High Confidence" vs "Best Guess"

**Trade-offs:**
- Accuracy: 60-70% (heuristic) → 85-95% (with API)
- Cost: Free → $50-100/month (Hunter.io)
- Value: Email = 80% of success in link building

### D4: Ranking Algorithm Transparency
**Question:** Should users see scoring breakdown, or just ranked list?

**Decision Rationale:**
- ✅ **Show Breakdown (Recommended)**
  - Users trust process more ("Why prospect #1?")
  - Identifies if scoring is off
  - Teaches them link building strategy
  - Example: "92% relevance (exact keyword overlap)" + "82 DA" + "12 competitors link"

**Implementation:**
```html
<div class="prospect-score-breakdown">
  <div>Relevance: <strong>92%</strong> (keyword overlap)</div>
  <div>Authority: <strong>82 DA</strong></div>
  <div>Competitive Signal: <strong>12</strong> competitors link here</div>
</div>
```

### D5: Partnership Type Detection
**Question:** How aggressively should we guess partnership opportunities?

**Decision Rationale:**
- ✅ **Conservative but Helpful (Recommended)**
  - Only suggest partnerships we have high confidence about:
    - Explicit partner directory exists
    - Recent partner announcements
    - Sponsorship opportunities published
  - Avoid: Random guessing "maybe they sponsor events"
  - Show confidence: "Confirmed" vs "Likely" vs "Possible"

### D6: SEO of "Why They'd Care"
**Question:** How personalized should the "Why they'd care" message be?

**Decision Rationale:**
- ✅ **Data-Driven + Specific**
  - "They link to 12 DevOps platforms; you fit this pattern"
  - "They published 3 articles on data architecture this month (matches your content)"
  - "92% of their readers search for topics you cover"

**Not:**
- ❌ "Generic" - "They're in your industry"
- ❌ "AI-generated flowery" - "Your content would be a great addition..."

---

## 📈 Success Metrics

**Phase 1 (Heuristic):**
- [ ] Module identifies 5+ prospects for test domain
- [ ] Average prospect DA: 30+
- [ ] Contact email discovery success: 80%+
- [ ] Time-to-discovery: < 5 seconds
- [ ] UI integration works end-to-end

**Phase 2 (API):**
- [ ] Ahrefs data improves relevance scoring by 20%+
- [ ] Competitor backlink detection works
- [ ] API fallback if key invalid

**Phase 3 (AI):**
- [ ] Outreach templates are personalized (not templated)
- [ ] Users report "actually useful" templates
- [ ] Anchor text suggestions target real opportunities

---

## 🚨 Risk & Mitigation

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Competitor domains unavailable in GSC | No prospects identified | Fallback to manual input or skip module |
| Contact email inaccurate | Failed outreach | Show confidence level; suggest verification |
| Prospect "uninterested" in niche | Wasted outreach | AI Phase 3 includes "resistance handling" |
| Ahrefs API quota exhausted | API fallback fails | Use heuristic; warn user of rate limit |
| GDPR compliance (storing emails) | Legal issue | Don't store; generate on-demand; users control |

---

## 🔄 Data Dependencies

**What we need from consolidatedData:**
```javascript
{
  gsc: {
    queries: [ { query, position, impressions, clicks } ],
    pages: [ { page, clicks } ]
  },
  metadata: {
    extractedAt,
    dateRange
  }
}
```

**What we need from backlinks:**
```javascript
{
  authorityScore,
  signals,
  metrics: {
    totalQueries,
    page1Keywords,
    totalImpressions
  }
}
```

**Optional (Phase 2+):**
```javascript
{
  // From Ahrefs
  competitorDomains: [ /* domains with backlinks to */ ],
  competitorBacklinks: [ { domain, referridDomains } ]
}
```

---

## 🎯 Next Steps

1. **Validate Architecture** - Does this design answer your questions?
2. **Identify Gaps** - What's missing or unclear?
3. **Decide on Scope** - Start with Phase 1 only, or plan all phases?
4. **Worker Coordination** - Who owns what (AI Engine vs Analytics vs UI)?
5. **Schedule** - When to start implementation?

---

## Appendix: Example Prospect Card Output

```yaml
Prospect #1:
  Domain: databricks.com
  Authority: 82
  Section: /blog/data-engineering
  Relevance Score: 92%
  
  Why they'd care: |
    Databricks links to 12 DevOps platforms (Terraform, Pulumi, Hashicorp).
    Your content matches 8/10 of their published topics.
    Recent article on "Data Pipelines" aligns with your expertise.
  
  Contact:
    Primary: partnerships@databricks.com
    Confidence: HIGH (official partnerships program)
    Alternatives:
      - sales@databricks.com
      - https://databricks.com/contact
  
  Partnership Opportunities:
    1. Partner Directory: databricks.com/partners (effort: LOW, self-serve)
    2. Sponsorship: Data+AI Summit 2026 (effort: HIGH, investment)
    3. Co-marketing: Potential webinar partnership (effort: MEDIUM)
  
  Outreach Strategy (Phase 3 AI-generated):
    Subject: "[Contact] DevOps Integration with Databricks Data Pipelines"
    Hook: "We noticed Databricks links to Terraform & Pulumi — we integrate with both"
    CTA: "Partner discussion about platform integration showcase?"
    Suggested Anchor: "DevOps automation for data platforms"
    Landing Page: /integrations/data-orchestration

  Confidence Level: 87% (heuristic + recent competitive signal)
  Data Source: Heuristic analysis (competitor ranking overlap)
```

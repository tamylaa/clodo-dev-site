# Tactical Implementation Checklist

> Discussion captured: February 2026
> Context: Everything that must be built, in order, with dependencies and ownership clarity.
> This is the execution document — no strategy, just action items.

---

## Legend
- 🔴 Critical — blocks everything downstream
- 🟡 High — needed for MVP launch
- 🟢 Medium — needed for paid tiers
- ⚪ Low — nice-to-have / future

---

## TRACK 1: Platform Refactoring (Weeks 1-4)

> Goal: Make the existing codebase deployable, configurable, and forkable.

### 1.1 Customer Configuration Layer 🔴
- [ ] Create `customer-config.schema.json` (JSON schema for validation)
- [ ] Create `customer-config.json` template with all configurable values
- [ ] Extract hardcoded domain references → read from config
- [ ] Extract hardcoded GSC property → read from config
- [ ] Extract scoring weights → read from config
- [ ] Extract feature flags → read from config
- [ ] Extract branding values (name, colors) → read from config
- [ ] Create config loader utility (`loadConfig()`) used everywhere
- [ ] Add config validation on startup
- [ ] Test: deploy with two different configs → two different instances

### 1.2 Cockpit JS Refactoring 🟡
- [ ] Audit all template string escape issues (regex, quotes, backslashes)
- [ ] Document every place where template literal interpolation creates escape bugs
- [ ] Plan migration path: template strings → proper JS modules served as files
- [ ] Implement: cockpit served as static JS files (not string-generated)
- [ ] Remove `generate_out_cockpit.cjs` workflow
- [ ] Test: cockpit loads and functions identically after refactor

### 1.3 Deploy Automation 🔴
- [ ] Create `deploy.sh` / `deploy.ps1` that takes a config and deploys a working instance
- [ ] Script creates: Worker, R2 bucket, KV namespace
- [ ] Script sets: environment variables, secrets, cron triggers
- [ ] Script deploys: Worker code + static assets
- [ ] Script validates: deployment is reachable and returning data
- [ ] Test: deploy a fresh instance from zero in < 5 minutes

### 1.4 Data Pipeline Hardening 🟡
- [ ] Add retry logic to all API calls (GSC, PageSpeed)
- [ ] Add rate limit awareness and backoff
- [ ] Add cost tracking (count API calls per run)
- [ ] Add error alerting (notify on pipeline failure)
- [ ] Test: pipeline recovers gracefully from API failures

---

## TRACK 2: Shopify Integration (Weeks 3-8)

> Goal: Shopify app that authenticates and shows basic SEO data in admin.

### 2.1 Shopify Partner Setup 🔴
- [ ] Create Shopify Partner account (if not exists)
- [ ] Create development store for testing
- [ ] Register app in Partner dashboard
- [ ] Configure OAuth scopes: `read_products`, `read_content`, `read_themes`
- [ ] Generate API credentials
- [ ] Set up app URL and redirect URIs

### 2.2 App Scaffolding 🔴
- [ ] Initialize Shopify app project (App Bridge + Polaris)
- [ ] Implement OAuth 2.0 flow
- [ ] Implement session token management
- [ ] Create embedded app layout (navigation, header)
- [ ] Implement GDPR compliance endpoints (mandatory):
  - [ ] `customers/data_request`
  - [ ] `customers/redact`
  - [ ] `shop/redact`
- [ ] Set up webhook subscriptions
- [ ] Test: app installs on dev store, shows embedded page

### 2.3 GSC Connection Wizard 🔴
- [ ] Build "Connect Google Search Console" flow in Shopify admin
- [ ] Implement Google OAuth for GSC access
- [ ] Property selection (auto-detect domain match)
- [ ] Store GSC credentials securely (encrypted in KV)
- [ ] Test first data fetch from GSC for the connected property
- [ ] Error handling: invalid credentials, no data, wrong property

### 2.4 Data Sync Pipeline 🟡
- [ ] Pull Shopify products (title, description, URL, images, schema)
- [ ] Pull Shopify collections (title, description, products)
- [ ] Pull Shopify pages and blog posts
- [ ] Pull GSC data for the store's domain
- [ ] Store daily snapshots in R2
- [ ] Build content hash for change detection
- [ ] Set up cron trigger for daily sync
- [ ] Test: data appears correctly after 24-hour cycle

### 2.5 Basic Dashboard 🟡
- [ ] Health score calculation (based on GSC data)
- [ ] Top 10 product opportunities (rank potential)
- [ ] Weekly trend (better/worse/same)
- [ ] "Next best action" recommendation
- [ ] Render using Polaris components (native Shopify look)
- [ ] Test: dashboard loads in < 2 seconds, data is current

---

## TRACK 3: Improvement Records (Weeks 7-12)

> Goal: Track changes, measure impact, detect patterns.

### 3.1 Change Detection 🔴
- [ ] Implement Shopify webhook handlers for product/page/collection updates
- [ ] Build content differ (compare snapshots)
- [ ] Detect: word count changes, schema changes, meta changes, image changes
- [ ] Create ImprovementRecord on each detected change
- [ ] Store records in R2 with KV index
- [ ] Test: update a product → record appears in < 1 minute

### 3.2 Impact Measurement 🔴
- [ ] Build attribution window scheduler (14-21 day delay)
- [ ] Calculate baseline metrics (position, clicks, CTR before change)
- [ ] Calculate post-change metrics (same window after attribution delay)
- [ ] Compute delta with statistical significance check
- [ ] Assign confidence level (high/medium/low/inconclusive)
- [ ] Handle confounders (multiple changes, algorithm updates)
- [ ] Test: after 14+ days, measured impact appears on record

### 3.3 Pattern Detection 🟡
- [ ] Cluster similar changes (by change type + page type)
- [ ] Calculate average impact per cluster
- [ ] Identify repeatable patterns ("description expansion works")
- [ ] Generate "apply to similar" recommendations
- [ ] Test: 3+ similar changes → pattern detected automatically

### 3.4 Timeline UI 🟡
- [ ] Chronological list of all improvement records
- [ ] Color coding: green (positive), red (negative), gray (pending)
- [ ] Filter by: page type, change type, confidence, date range
- [ ] Expand record → see full details + before/after
- [ ] Pattern summary cards at top
- [ ] Test: timeline renders correctly with 50+ records

### 3.5 Manual Annotations 🟢
- [ ] "Add note" button on timeline
- [ ] Predefined categories: content change, technical, algorithm update, other
- [ ] Notes appear as context anchors in timeline
- [ ] Test: add manual note → appears in correct position

---

## TRACK 4: Predictive Templates (Weeks 11-16)

> Goal: Pre-publish guidance based on store's own data.

### 4.1 Template Generation 🟡
- [ ] Analyze all improvement records by page type
- [ ] Calculate optimal benchmarks per field (word count, images, schema)
- [ ] Generate per-page-type templates
- [ ] Store templates in R2, update weekly
- [ ] Test: template generated from 5+ improvement records

### 4.2 Pre-Publish Checklist UI 🟡
- [ ] Detect when user is creating/editing a product
- [ ] Show checklist panel with store-specific recommendations
- [ ] Progress indicator: "3/5 criteria met"
- [ ] Evidence links: "Based on [Blue Widget improvement] which gained +12 positions"
- [ ] Test: checklist appears in product editor, updates as user edits

### 4.3 Estimated Impact Calculator 🟢
- [ ] Based on historical patterns, estimate impact of proposed changes
- [ ] "If you expand this description to 300 words, estimated +10 positions based on 3 similar changes"
- [ ] Confidence indicator on estimates
- [ ] Test: estimate appears and is reasonable

---

## TRACK 5: Growth & Distribution (Weeks 12-20)

### 5.1 Shopify App Store Listing 🟡
- [ ] App name, description, keywords
- [ ] Screenshots (6+ showing key features)
- [ ] Demo video (2-3 minutes)
- [ ] Pricing page
- [ ] Privacy policy + terms of service
- [ ] Submit for Shopify review

### 5.2 Billing Integration 🔴
- [ ] Implement Shopify Billing API (RecurringApplicationCharge)
- [ ] Tier selection UI
- [ ] Free trial flow (14 days)
- [ ] Upgrade/downgrade handling
- [ ] Cancellation flow + data retention policy
- [ ] Test: full billing cycle works end-to-end

### 5.3 Onboarding Flow 🟡
- [ ] Step 1: Install app → welcome screen
- [ ] Step 2: Connect Google Search Console
- [ ] Step 3: First data fetch (show loading + results)
- [ ] Step 4: First recommendation ("Do this first")
- [ ] Step 5: Set notification preferences
- [ ] Time to value: < 5 minutes from install to first insight

### 5.4 Notifications 🟢
- [ ] Weekly email summary (improvement records + recommendations)
- [ ] Alert on significant ranking changes
- [ ] Alert when improvement impact is measured
- [ ] In-app notification badge

---

## TRACK 6: Agency Features (Weeks 16-24)

### 6.1 Multi-Store Dashboard 🟢
- [ ] Agency account type
- [ ] Add/remove client stores
- [ ] Overview: all stores at a glance (health, trends)
- [ ] Drill down: per-store detail view

### 6.2 White-Label 🟢
- [ ] Custom branding per agency
- [ ] Agency logo + colors on client-facing views
- [ ] Custom domain for dashboard
- [ ] Remove our branding

### 6.3 Cross-Store Patterns ⚪
- [ ] Identify patterns that work across multiple stores
- [ ] "This worked for Client A, try it for Client B"
- [ ] Agency-level insights

### 6.4 Automated Reporting ⚪
- [ ] Monthly PDF/email report per client
- [ ] Include: improvement records, impact, next actions
- [ ] Agency can customize template

---

## Dependencies & Sequencing

```
Track 1 (Platform Refactoring)
  ├── Track 2 depends on: 1.1, 1.3
  │     ├── Track 3 depends on: 2.3, 2.4
  │     │     ├── Track 4 depends on: 3.1, 3.2, 3.3
  │     │     └── Track 5 depends on: 2.5, 3.4
  │     └── Track 6 depends on: 3.4, 5.2
  └── 1.2 is independent (can parallelize)
```

---

## Risk Register

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|------------|
| Shopify app review rejection | Medium | High (blocks launch) | Follow Shopify guidelines strictly; use official libraries |
| GSC API rate limits at scale | Medium | Medium | Batch processing, adaptive throttling, daily not real-time |
| Attribution accuracy too low | Medium | High (undermines core value) | Conservative confidence levels, transparency about uncertainty |
| Low conversion from free trial | High | High | Ensure time-to-value < 5 minutes; show immediate insight |
| AI API cost increase | Low | Medium | Cache recommendations, reduce call frequency, use smaller models |
| Feature creep | Very High | Very High | **This checklist is the scope. Nothing else for 6 months.** |
| Cockpit refactoring breaks things | Medium | Medium | Refactor incrementally, keep test suite green |

---

## Definition of Done: MVP

**The MVP is shippable when ALL of these are true:**
- [ ] Shopify app installs cleanly on a real store
- [ ] GSC connects and fetches data within 5 minutes
- [ ] Dashboard shows 10+ opportunities
- [ ] At least 1 improvement record is detected and tracked
- [ ] Billing works (user can subscribe to a paid plan)
- [ ] Onboarding takes < 5 minutes
- [ ] App passes Shopify review

**Target: 90 days from start of Track 2.**

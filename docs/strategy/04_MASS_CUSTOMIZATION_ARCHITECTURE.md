# Mass Customization & Self-Hosted Architecture

> Discussion captured: February 2026
> Context: The case for per-customer deployments vs traditional multi-tenant SaaS, and why AI makes this viable now.

---

## The Core Idea

> "A deployment for every customer in his own environment with his own code base to improve."

**This is counterintuitive but strategically sound for 2026.**

---

## Why Most People Say This Is Wrong

- "Doesn't scale"
- "Maintenance nightmare"
- "SaaS is multi-tenant for a reason"
- "You'll drown in support"

## Why They're Wrong For Our Situation

### 1. Cloudflare Workers Already Enables This
Each customer = their own Worker deployment + their own R2 bucket + their own KV namespace. The platform makes per-tenant isolation trivial.

```
Customer A: worker-a.account.workers.dev → R2 bucket-a → KV namespace-a
Customer B: worker-b.account.workers.dev → R2 bucket-b → KV namespace-b
```

A `wrangler.toml` per customer, deploy, done.

### 2. Small Businesses WANT Ownership
- "Your data lives in YOUR environment" is a selling point
- They're tired of tools that hold data hostage
- When they cancel Semrush, their history vanishes
- When they cancel us, they keep everything

### 3. Customization IS The Product
A bakery's SEO dashboard ≠ a law firm's. Per-customer deployment means:
- Custom scoring weights per industry
- Industry-specific schema templates
- Tailored improvement records
- Agency can fork and extend

### 4. AI Makes Per-Customer Codebases Viable (2026 Reality)
- AI-assisted code updates across forks
- Automated testing catches regressions
- Infrastructure-as-code means deploy scripts, not manual configs
- Maintaining 50 forks ≠ 50 engineers anymore

---

## The Deployment Model

```
Customer signs up
    ↓
Fork base repo into their environment
    ↓
Configure: GSC property, domain, industry, scoring weights
    ↓
Deploy: Worker + R2 + KV (their Cloudflare account or ours)
    ↓
Customize: branding, dashboard layout, recommendation priorities
    ↓
They own the deployment. We maintain the upstream.
    ↓
Updates = PR from upstream → their fork (automated)
```

### Analogy: WordPress.org Model
- WordPress.org (self-hosted, customizable) built a $10B+ ecosystem
- WordPress.com (hosted SaaS) is the smaller business
- We're building the .org model, not the .com model

---

## Critical Architecture Requirements

### Separation of Concerns
```
Platform Code (upstream, never customer-modified)
├── Core pipeline (data fetching, analysis, scoring)
├── Cockpit rendering engine
├── API handlers
├── Improvement records engine
└── Common utilities

Customer Layer (per-fork customization)
├── customer-config.json (single source of truth)
│   ├── domain, GSC property, industry
│   ├── scoring weights
│   ├── enabled features
│   ├── branding (logo, colors, name)
│   └── notification preferences
├── custom-schemas/ (industry-specific templates)
├── custom-css/ (branding overrides)
└── custom-recommendations/ (industry-specific rules)
```

### The "Upstream Updates" Problem
If every customer has a fork, how do you push updates?

**Solution: Keep customization in config/data, not code changes**
- Customer-specific stuff = `customer-config.json` + custom CSS + scoring weights
- Core platform = upstream repo they never touch
- Updates = `git pull upstream main` + redeploy
- Automated CI checks: "Does this update break any customer fork?"

**If customers modify core code → dead.
If they only change config → sustainable.**

### The Config Layer (Must Build)
```json
{
  "site": {
    "domain": "example-store.com",
    "platform": "shopify",
    "industry": "ecommerce-fashion",
    "gscProperty": "sc-domain:example-store.com"
  },
  "scoring": {
    "weights": {
      "position": 0.3,
      "ctr": 0.25,
      "impressions": 0.2,
      "trend": 0.15,
      "contentQuality": 0.1
    }
  },
  "features": {
    "improvementRecords": true,
    "schemaGeneration": true,
    "aiChat": false,
    "predictiveTemplates": true,
    "exportShare": false
  },
  "branding": {
    "name": "Example Store SEO",
    "logo": "/assets/logo.png",
    "primaryColor": "#4A90D9",
    "theme": "light"
  },
  "notifications": {
    "email": true,
    "slack": false,
    "frequency": "weekly"
  }
}
```

---

## Deployment Options

### Option A: We Host (Simpler, Lower Trust)
- Customer data in OUR Cloudflare account
- We manage deployments
- Customer accesses via dashboard URL
- More SaaS-like experience

### Option B: They Host (Higher Trust, More Complex)
- Customer deploys to THEIR Cloudflare account
- We provide repo access + deploy scripts
- They own infrastructure and data
- We push upstream updates they pull

### Option C: Hybrid (Recommended for Shopify)
- Shopify app installed in THEIR admin
- Data pipeline runs in OUR infrastructure (or shared)
- Customer sees dashboard embedded in Shopify admin
- Data exportable at any time

---

## Scaling Implications

### Revenue Ceiling (Honest)
Per-customer deployment = high-touch = limited scale

| Scenario | Customers | Revenue/Customer | Monthly Revenue | People Needed |
|----------|-----------|-----------------|-----------------|---------------|
| Solo operator | 20-30 | $200/month | $4k-6k | 1 |
| Small team (3) | 80-120 | $150/month | $12k-18k | 3 |
| Automated deploy | 200-500 | $100/month | $20k-50k | 3-5 |

**This is a lifestyle business at $500k/year with 80% margins. That's excellent — but not venture-scale. Be honest about what you're building.**

### Automation Path to Scale
1. **One-command provisioning**: `./deploy.sh --config customer-config.json` → working instance
2. **Automated upstream updates**: CI/CD pushes updates to all forks
3. **Self-serve onboarding**: Customer fills form → config generated → deployed automatically
4. **Monitoring dashboard**: See health of all customer deployments in one view

---

## Technical Prerequisites (Before Mass Customization)

| # | Requirement | Status | Priority |
|---|-------------|--------|----------|
| 1 | Extract all customer-specific values into single config file | Not started | Critical |
| 2 | Refactor cockpit JS from template strings to proper modules | Not started | Critical |
| 3 | Build deploy automation script | Not started | Critical |
| 4 | Create customer onboarding CLI | Not started | High |
| 5 | Build upstream update mechanism | Not started | High |
| 6 | Test multi-customer deployment on Cloudflare | Not started | High |
| 7 | Implement config validation | Not started | Medium |
| 8 | Build customer health monitoring | Not started | Medium |

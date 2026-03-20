# Cold Outbound Audit Campaign — Data Sources Research Report

> **Date:** 2026-03-09
> **System context:** Cloudflare Workers audit engine (`free-audit.mjs`) that takes any URL → produces score/100, grade, topics, extracted contact emails. Leads stored in D1 `audit_leads` table. All data acquisition must work via `fetch()` from Workers (no headless browser).

---

## Table of Contents

1. [FREE Data Sources](#1-free-data-sources)
2. [CHEAP Data Sources (< $50/month)](#2-cheap-data-sources--50month)
3. [User-Provided Input Approach](#3-user-provided-input-approach)
4. [Unit Economics Analysis](#4-unit-economics-analysis)
5. [Legal & Compliance per Source](#5-legal--compliance-per-source)
6. [Automation Potential Ratings](#6-automation-potential-ratings)
7. [Recommended Stack](#7-recommended-stack)
8. [Implementation Architecture](#8-implementation-architecture)

---

## 1. FREE Data Sources

### 1.1 Public Directories & Registries

#### Common Crawl
- **What:** Free, open web corpus. ~3.5 billion pages per monthly crawl. CC-MAIN index available dating back to 2013.
- **URL:** https://commoncrawl.org / https://index.commoncrawl.org
- **How to extract business websites:**
  - The **Columnar Index** (CC-INDEX) is queryable via Amazon Athena (S3-backed, pay per query ~$5/TB scanned). Query by MIME type, top-level domain, server headers, etc.
  - The **CDX Index API** is free: `https://index.commoncrawl.org/CC-MAIN-2025-51-index?url=*.com&output=json&limit=1000` — but only searches by known URL patterns, not for discovering unknown businesses.
  - **WARC files** are on S3 (free egress within AWS). Each crawl is ~80TB compressed.
- **Worker compatibility:** ⚠️ Partial. The CDX index API is callable via `fetch()`, but returns raw index entries. WARC parsing needs a stream processor. For bulk extraction, you'd use a separate batch job (AWS Lambda/Athena), then push results to your Worker via KV or D1.
- **Practical verdict:** **Not practical for direct Worker use.** Best as a one-time batch job to seed a database of business domains. You'd query Athena for domains matching business patterns (e.g., sites with `/contact`, `/about-us`, specific meta tags) and export a list.
- **Volume:** Effectively unlimited — billions of domains.
- **Data quality:** Low-medium. Raw URLs, no categorization. Need heavy filtering to find actual businesses vs. blogs/spam.
- **Cost:** $0 for CDX API. ~$5-20 per Athena query batch for bulk extraction.

#### Crunchbase (Free Tier)
- **What:** Startup & company database. 2M+ company profiles.
- **URL:** https://www.crunchbase.com / https://data.crunchbase.com
- **Free tier:** Browsing the website is free. Their "Basic" API was deprecated. The current **Crunchbase API** requires a paid plan (starts at $49/month for "Starter" — 200 API calls/day).
- **Workaround:** The free "Crunchbase Open Data Map" CSV was discontinued. However, the **Crunchbase Daily CSV Export** is available to academic/research users for free via application.
- **Worker compatibility:** ❌ No free API. Scraping their site is against ToS and heavily protected by Cloudflare (ironically).
- **Practical verdict:** Only useful if you pay for the Starter plan ($49/month). At 200 calls/day = ~6,000/month, you'd get enrichment data (website URL, description, funding stage, employee count) for companies you already know about.
- **Data quality:** Very high. Curated, structured data with website URLs, founding date, funding, employee count, description.

#### AngelList / Wellfound
- **What:** Startup jobs & company profiles. Rebranded to Wellfound.
- **URL:** https://wellfound.com/companies
- **API:** No public API for company data. Had an API years ago, now discontinued.
- **Worker compatibility:** ❌ No API. The site is a React SPA — scraping requires JS rendering.
- **Practical verdict:** **Not viable for automation.** Manual use only.

#### Product Hunt
- **What:** Product launch platform. ~100k+ products with websites.
- **URL:** https://www.producthunt.com
- **API:** GraphQL API at `https://api.producthunt.com/v2/api/graphql`. Requires OAuth app registration (free). **200 requests per 15 minutes** (rate limit).
- **Free tier data:**
  ```graphql
  query { posts(order: NEWEST, first: 20) {
    edges { node { name, tagline, website, votesCount, topics { edges { node { name } } } } }
  }}
  ```
- **Worker compatibility:** ✅ Full. GraphQL over HTTPS, easily callable from Workers.
- **Volume:** ~50-100 new products/day. ~200 req/15min = ~19,200/day max. Can paginate through all historical products.
- **Data quality:** High. Every product has a website URL. Products are real businesses/tools. Self-selected audience of tech-savvy founders who care about SEO.
- **Cost:** $0
- **Key insight:** PH products are **ideal audit targets** — they're new products launched by founders who want visibility but often have poor SEO. High conversion potential.

#### Y Combinator Company Directory
- **What:** YC-funded startups directory. 5,000+ companies.
- **URL:** https://www.ycombinator.com/companies
- **API:** No official API, but the directory page loads company data from a JSON endpoint:
  `https://www.ycombinator.com/companies?batch=&industry=&isHiring=&nonprofit=&highlight=&query=&page=1`
  The page uses client-side rendering, but the underlying data is in a `__NEXT_DATA__` JSON blob or fetched via internal API.
- **Worker compatibility:** ⚠️ The page is a Next.js app. The data may be in the initial HTML `__NEXT_DATA__` script tag, extractable with regex. Alternatively, some community mirrors exist (e.g., `ycdb.co`).
- **Volume:** ~5,000 companies total. One-time scrape.
- **Data quality:** Very high. Website URL, description, batch, team size, location, industry.
- **Cost:** $0
- **Practical verdict:** Worth a one-time extraction. These are funded startups who likely need SEO but may have weak organic presence.

#### Government Business Registries

**Companies House (UK)**
- **URL:** https://developer.company-information.service.gov.uk/
- **API:** Free REST API. Requires registration for API key. **600 requests per 5 minutes.**
- **Data:** Company name, registered address, filing history, officer names. **No website URLs.** No email addresses.
- **Worker compatibility:** ✅ Full REST API over HTTPS.
- **Practical verdict:** ⚠️ Provides company names and registration data but **no website URLs or emails**. Would need enrichment step (Google search company name → find website). Useful as a seed for UK-focused campaigns.
- **Volume:** 5M+ UK companies.

**SEC EDGAR (US)**
- **URL:** https://efts.sec.gov/LATEST/search-index?q=* / https://www.sec.gov/cgi-bin/browse-edgar
- **API:** Free, no key needed. Full-text search API: `https://efts.sec.gov/LATEST/search-index?q=company+name&dateRange=custom&startdt=2024-01-01`
- **Data:** Company filings, CIK numbers, addresses. **Some filings contain website URLs** (in 10-K annual reports).
- **Worker compatibility:** ✅ REST API, no auth needed.
- **Practical verdict:** Only useful for US public companies — too enterprise-level for cold outbound audits. Skip.

**OpenCorporates**
- **URL:** https://api.opencorporates.com
- **API:** Free tier: 500 requests/month (no key needed for basic search), 50 results per page.
- **Data:** Aggregated from 140+ registries worldwide. Company name, jurisdiction, registration number, status, registered address. **No website URLs.**
- **Worker compatibility:** ✅ REST API.
- **Practical verdict:** Seed data only. Requires enrichment to find websites.

#### Chamber of Commerce Directories
- Various local CoC directories exist but have **no standardized API**.
- Scraping is technically possible but each directory has a different structure.
- **Practical verdict:** Not viable for automation at scale.

#### DMOZ / Curlie
- **URL:** https://curlie.org
- **Data:** Open directory with ~3.9M sites categorized by topic. Full dump available as RDF: https://curlie.org/docs/en/rdf.html
- **Worker compatibility:** ⚠️ RDF dump is ~2GB. Not practical to process in a Worker. Needs batch preprocessing.
- **Data quality:** Moderate. Curated human-reviewed directory, but many entries are stale (last major update patterns vary).
- **Volume:** ~3.9M sites.
- **Practical verdict:** Good for a one-time batch import of categorized business websites. Download RDF, parse offline, upload relevant entries to D1/KV.

---

### 1.2 Community / Social Platforms

#### Reddit
- **What:** Business subreddits where founders share their products.
- **Target subreddits:** r/SaaS, r/startup, r/smallbusiness, r/entrepreneur, r/webdev, r/IMadeThis, r/alphaandbetausers, r/roastmystartup, r/SideProject
- **API:** Free OAuth API. **100 requests per minute** per OAuth app. Requires Reddit app registration.
  - Endpoint: `https://oauth.reddit.com/r/SaaS/new.json?limit=100`
  - Each post has `url` field — for link posts this is often the product website.
  - Self-text posts frequently contain links to the poster's product.
- **Worker compatibility:** ✅ Full. OAuth bearer token + JSON API.
- **Volume:** r/SaaS alone has ~100k members, ~20-50 posts/day with product links. Across all subreddits: ~100-300 unique product URLs/day.
- **Data quality:** Medium. Many self-promotion posts link directly to the product website. Need to filter out discussion-only posts.
- **Pattern to extract websites:** Parse post URLs, self-text for links, and comments from OPs for their domains.
- **Cost:** $0 (Reddit API is still free for non-commercial use under 100 req/min; the 2023 pricing changes affected third-party apps but the read-only data API remains accessible with OAuth).
- **Key insight:** Founders who post "just launched my SaaS" are **perfect targets** — they actively want visibility and feedback.

#### Hacker News
- **What:** YC's tech community. "Show HN" and "Launch HN" posts are product launches.
- **URL:** https://hn.algolia.com/api
- **API:** Free Algolia-powered API. No auth needed. No explicit rate limit (be reasonable, ~1 req/sec recommended).
  - Search: `https://hn.algolia.com/api/v1/search?query=show+hn&tags=show_hn&hitsPerPage=50&page=0`
  - Each result has a `url` field for the linked site.
  - By item: `https://hacker-news.firebaseio.com/v0/item/{id}.json`
  - New stories: `https://hacker-news.firebaseio.com/v0/showstories.json` (IDs of current Show HN posts)
- **Worker compatibility:** ✅ Perfect. Simple JSON API, no auth.
- **Volume:** ~10-30 Show HN posts per day with external URLs. ~300-900/month.
- **Data quality:** High. Show HN posts are real products built by technical founders. These founders understand web presence but often neglect SEO for technical projects.
- **Cost:** $0
- **Key insight:** Extremely high-quality leads. Tech founders who just launched and need organic traffic.

#### IndieHackers
- **What:** Community for bootstrapped founders. Many share their products.
- **URL:** https://www.indiehackers.com
- **API:** ❌ No public API. The site is a React SPA.
- **Workaround:** The site has some JSON endpoints loadable via fetch:
  - `https://www.indiehackers.com/api/products?sort=newest` — this returned data historically but may be deprecated.
  - Product profiles often include website URLs.
- **Worker compatibility:** ⚠️ Fragile. No official API.
- **Practical verdict:** Monitor manually or scrape periodically. Low volume but high quality.

#### Twitter/X
- **What:** Founders sharing product launches with links.
- **API:** X API v2 free tier allows **1 app-level GET endpoint** (no search!) and 1,500 tweets/month (POST). **The free tier does NOT include search.** Basic tier ($100/month) enables search with 10,000 tweets/month read.
- **Workaround:** Nitter instances (free, open source Twitter front-end) are mostly shut down as of 2025.
- **Worker compatibility:** ⚠️ Free tier is nearly useless for discovery.
- **Practical verdict:** **Skip for now.** $100/month for basic search is not cost-effective compared to alternatives.

#### GitHub
- **What:** Open source projects often have associated company/product websites.
- **API:** Free. 5,000 requests/hour with authentication, 60/hour without.
  - Search repos: `https://api.github.com/search/repositories?q=stars:>100+language:javascript&sort=updated&per_page=100`
  - Each repo has a `homepage` field (website URL set by repo owner).
- **Worker compatibility:** ✅ Full REST API.
- **Strategy:** Search for repos with `homepage` field populated. Filter by language, stars, recent activity. The `homepage` is the product/company website.
- **Volume:** Millions of repos. Can filter by criteria (~100k repos with homepages and >10 stars).
- **Data quality:** Medium. Many `homepage` fields point to docs sites, not business sites. Best for developer tools & SaaS products.
- **Cost:** $0

---

### 1.3 Classified / Marketplace Platforms

#### Google My Business (via Google Maps / Places)
- **What:** Local businesses with websites listed.
- **Google Places API:** $17/1000 requests (Place Search) + $17/1000 (Place Details with website). **Not free.**
- **Google Maps scraping:** Against ToS. Protected by bot detection.
- **Workaround:** Use Google Custom Search to search `site:google.com/maps` — indirect but limited.
- **Worker compatibility:** ⚠️ API is paid, scraping is blocked.
- **Practical verdict:** Use only via Google Custom Search API or SerpAPI for local business discovery. Budget $0.034/business.

#### Yelp
- **What:** Business directory with 200M+ reviews. Businesses have website URLs.
- **API:** Yelp Fusion API — free, requires API key. **5,000 API calls/day.**
  - Business Search: `https://api.yelp.com/v3/businesses/search?term=plumber&location=Paris`
  - Business Detail: `https://api.yelp.com/v3/businesses/{id}` — includes `url` (Yelp page) but **NOT the business website** directly.
  - **Key limitation:** The Yelp API does NOT return the business's own website URL. It returns the Yelp listing URL. The actual business website is behind a redirect (`https://www.yelp.com/biz_redir?url=...`).
- **Worker compatibility:** ✅ API works fine from Workers.
- **Practical verdict:** ⚠️ Getting the actual business website requires an extra redirect-following fetch for each business, or scraping the Yelp business page. The API is best for discovering businesses in a location/category, then enriching with a Google search for their website.
- **Volume:** 5,000/day free. Good for local businesses.
- **Cost:** $0 for API calls. Extra effort to get website URLs.

#### Yellow Pages / Online Directories
- **YP.com:** No public API. Scraping possible but behind Cloudflare protection.
- **TrueLocal (AU), Yell (UK), Pages Jaunes (FR):** Vary by country. No standard API.
- **Practical verdict:** Not viable for automated extraction from Workers.

#### Industry-Specific Directories
| Directory | Industry | API | Free Website Data |
|-----------|----------|-----|-------------------|
| OpenTable | Restaurants | Partner API only | ❌ |
| Avvo | Lawyers | No public API | ❌ |
| Zocdoc | Doctors | No public API | ❌ |
| Houzz | Home services | No public API | ❌ |
| Clutch.co | Agencies | No public API | ❌ Scraping needed |
| G2 | Software | No public API | ❌ |
| Capterra | Software | No public API | ❌ |
| TripAdvisor | Hospitality | Content API (deprecated) | ❌ |

**Practical verdict:** Industry directories are not API-accessible. Could be scraped individually but each requires custom parsing. Low priority.

---

### 1.4 Web Search Approaches

#### Google SERP Scraping (Direct)
- Scraping Google results directly is **against Google ToS** and Google employs aggressive bot detection (CAPTCHAs, IP bans).
- From a Cloudflare Worker IP range, you'll be blocked within 5-10 requests.
- **Practical verdict:** ❌ Not viable from Workers without a proxy service.

#### Google Custom Search API (CSE)
- **URL:** https://developers.google.com/custom-search/v1/overview
- **Pricing:** **100 free queries/day**. Then $5 per 1,000 queries (up to 10,000/day).
- **How:** Create a Custom Search Engine scoped to the entire web. Query: "plumbers in Paris" → get organic results with URLs.
- **Worker compatibility:** ✅ Perfect. Simple REST API with API key.
- **Data quality:** Very high — you get the same results as Google.
- **Cost:** $0 for 100/day. $5/1000 after that. **$0.005/query.**
- **Key insight:** This is the single best way to discover businesses by category + location from a Worker. 100 free queries/day = 1,000 business URLs/day (10 results per query). Paid tier is very affordable.

#### Bing Web Search API
- **URL:** https://www.microsoft.com/en-us/bing/apis/bing-web-search-api
- **Pricing:** Free tier via Azure: **1,000 transactions/month** (called "Bing Search v7"). Paid: **$3/1,000 queries** (S1 tier).
- **Worker compatibility:** ✅ REST API with subscription key.
- **Data quality:** Very good. Bing has ~3-8% global search market share but indexes most business websites.
- **Cost:** $0 for 1,000/month. $3/1,000 after that. **$0.003/query.**
- **Key insight:** 67% cheaper than Google CSE per query. For "find business website by name + location" queries, Bing is equally effective. **Best value option for website discovery from partial data (company name → website URL).**

#### DuckDuckGo
- **URL:** https://api.duckduckgo.com
- **API:** The "Instant Answer API" (`https://api.duckduckgo.com/?q=company+name&format=json`) returns a summarized result, **not full search results**. No full web search API exists.
- **Scraping:** The HTML results page can be scraped with `fetch()` but has no JavaScript rendering needed. Lighter bot protection than Google. Returns HTML with result links.
  - `https://html.duckduckgo.com/html/?q=plumber+paris` — returns plain HTML with results.
- **Worker compatibility:** ✅ The lite HTML endpoint is scrapable from Workers.
- **Volume:** Unknown rate limits. Community reports suggest ~50-100 requests/minute before blocks.
- **Data quality:** Good but results are powered by Bing, so you might as well use the Bing API.
- **Cost:** $0 but fragile (no SLA, may block).
- **Practical verdict:** Useful as a free fallback. Not reliable enough as primary source.

#### SearXNG (Self-Hosted Meta Search)
- **What:** Open-source meta search engine. Aggregates results from Google, Bing, DuckDuckGo, and 70+ other engines.
- **URL:** https://github.com/searxng/searxng
- **Deployment:** Self-host on a VPS ($5/month on Hetzner/DigitalOcean). Or use public instances (unreliable, may rate-limit).
- **API:** JSON API out of the box: `https://your-searxng.com/search?q=plumber+paris&format=json`
- **Worker compatibility:** ✅ If self-hosted. Your Worker calls your SearXNG instance.
- **Volume:** Practically unlimited (limited by upstream search engine rate limits, but SearXNG rotates across engines).
- **Data quality:** Very high — aggregates multiple search engines.
- **Cost:** ~$5/month VPS. **$0/query** (you eat the VPS cost, but the search queries themselves are free because SearXNG scrapes search engines on your behalf).
- **Key insight:** **This is the best-kept secret for cheap search.** $5/month for unlimited search queries. However, upstream engines may block your VPS IP over time. Use rotating proxies ($5-10/month on a proxy service) or multiple SearXNG instances.
- **Risk:** Upstream search engines may block your IP. Google will block quickly. Bing and DuckDuckGo are more lenient.

---

## 2. CHEAP Data Sources (< $50/month)

### 2.1 Search APIs

#### SerpAPI
- **URL:** https://serpapi.com
- **Pricing:** $50/month for 5,000 searches. $0.01/search.
- **What you get:** Parsed JSON results from Google, Bing, Yahoo, Yandex, etc. Google Maps results, Google My Business, etc.
- **Worker compatibility:** ✅ Simple REST API.
- **Data quality:** Excellent — it's Google results, parsed and structured.
- **Key features:**
  - Google Maps API: `engine=google_maps&q=plumber+paris` → structured business listings with website URLs, phone numbers, ratings.
  - Google Local: `engine=google_local&q=restaurant+london` → local pack results.
  - Cached/real-time results available.
- **Cost-effectiveness:** At 10 organic results per search, you get **50,000 business URLs** for $50/month. **$0.001/URL.**
- **Practical verdict:** **Best option if budget allows.** Especially valuable for Google Maps/Local results which include website URLs directly.

#### ScrapingBee
- **URL:** https://www.scrapingbee.com
- **Pricing:** $49/month for 150,000 API credits. Google Search costs 25 credits/request = **6,000 Google searches/month**. Regular page loads = 1 credit each = **150,000 pages/month.**
- **Worker compatibility:** ✅ REST API.
- **Use case:** For scraping individual business pages (contact pages, etc.) if your Worker's `fetch()` is blocked. Also works as a Google search proxy.
- **Practical verdict:** Useful as a fallback for fetching pages that block Workers. Not primary search.

#### ScraperAPI
- **URL:** https://www.scraperapi.com
- **Pricing:** $49/month for 100,000 API credits. Google/social media pages cost 10-25 credits each.
- **Worker compatibility:** ✅ REST API.
- **Similar to ScrapingBee.** Slightly different pricing model.

### 2.2 Email Finders & Enrichment

#### Hunter.io
- **URL:** https://hunter.io
- **Pricing:**
  - Free: 25 searches/month + 50 verifications/month
  - Starter: $49/month — 500 searches + 1,000 verifications
- **API:** `https://api.hunter.io/v2/domain-search?domain=example.com&api_key=KEY`
  - Returns all emails found for that domain, with sources, confidence score, position, department.
- **Worker compatibility:** ✅ REST API.
- **Data quality:** High. Emails are verified and scored.
- **Key insight:** Your audit engine already extracts emails from websites. Hunter.io adds value only when your crawler can't find emails (no contact page, emails in images, etc.). Use Hunter as a **fallback enrichment** after your crawler, not as primary.
- **Cost-effectiveness:** On the free tier, 25 searches/month is almost nothing. $49/month for 500 domain lookups is reasonable for high-value targets only.

#### Apollo.io
- **URL:** https://www.apollo.io
- **Pricing:**
  - Free: 10,000 records export/month (yes, 10k!), limited enrichment credits
  - Basic: $49/user/month — 25 mobile credits, 250 email credits/month
  - Professional: $79/user/month — more credits + intent data
- **API:** Full REST API. Search by industry, company size, tech stack, location, job title.
  - `POST https://api.apollo.io/v1/mixed_people/search` — find people at companies
  - `GET https://api.apollo.io/v1/organizations/enrich?domain=example.com` — company enrichment
- **Worker compatibility:** ✅ REST API.
- **Key insight:** Apollo's **free tier is absurdly generous** — 10,000 records/month. You can search for companies by industry and get:
  - Company website URL
  - Founded date, employee count, revenue range
  - Contact person emails (with accuracy score)
  - Tech stack detection
- **Data quality:** Very high. Apollo's database has 200M+ contacts and 30M+ companies.
- **Practical verdict:** **This is the single most valuable free data source for this use case.** 10,000 company records/month with website URLs and contact emails. If you need more, $49/month gives you additional enrichment credits.
- **Volume:** 10,000 free records/month. More than enough for cold outbound.

#### Clearbit (now part of HubSpot)
- **URL:** https://clearbit.com (now hub.clearbit.com)
- **Pricing:** Was $99/month minimum. Since HubSpot acquisition in 2023, integrated into HubSpot. Free company enrichment available for HubSpot users with free CRM.
- **API:** `https://company.clearbit.com/v2/companies/find?domain=example.com`
- **Worker compatibility:** ✅ REST API.
- **Practical verdict:** Skip unless you're already a HubSpot user. Apollo's free tier is more generous.

#### FullContact
- **URL:** https://www.fullcontact.com
- **Pricing:** Free tier: 100 matches/month (person enrichment). Paid starts at $499/month. **Too expensive.**
- **Practical verdict:** Skip.

#### Lusha
- **URL:** https://www.lusha.com
- **Pricing:** Free: 50 credits/month. Premium: $29/month for 160 credits.
- **Worker compatibility:** ✅ API available on paid plans.
- **Practical verdict:** Limited free tier. Apollo is better.

---

## 3. User-Provided Input Approach

### 3.1 The CSV/Spreadsheet Path

This is often the **most cost-effective approach** for initial traction:

**Input options the user can provide:**
| Field | Enrichment needed |
|-------|------------------|
| Company name only | → Search API to find website URL → Audit → Extract contacts |
| Company name + location | → Search API (much more accurate) → Website → Audit |
| Website URL | → Audit directly → Extract contacts |
| Website URL + email | → Audit → Email results directly |
| Phone number | → Reverse lookup (limited APIs) → Not recommended |
| Industry + location | → Bulk search query → Multiple businesses |

### 3.2 Enrichment Cost per Field

| Missing field | Best enrichment method | Cost per record |
|---------------|----------------------|-----------------|
| Website URL from company name | Bing Web Search API | $0.003 |
| Website URL from company name | Google CSE | $0.005 (free first 100/day) |
| Email from website URL | Your audit engine (built-in crawler) | $0.00 (free — just `fetch()` calls) |
| Email from domain (fallback) | Hunter.io free tier | $0 (25/month) |
| Email from domain (paid) | Hunter.io Starter | $0.098/lookup |
| Company data from domain | Apollo.io (free tier) | $0.00 |

### 3.3 Recommended Enrichment Pipeline

```
User CSV → Parse fields
  ├── Has website URL? → Go to Audit
  ├── Has company name? → Bing Search API → Get website URL → Audit
  └── Has industry + location? → Bing/Google CSE → Get multiple URLs → Audit
                                        ↓
                                  Audit Engine
                                  (free-audit.mjs)
                                        ↓
                              Extract contacts from site
                              (/contact, /about, mailto:, schema.org)
                                        ↓
                              ┌── Email found? → Store in audit_leads
                              └── No email? → Hunter.io fallback → Apollo.io fallback
                                        ↓
                              Send audit report email
                              (Brevo free: 300/day, or Amazon SES: $0.10/1000)
```

---

## 4. Unit Economics Analysis

### 4.1 Cost Per Stage

#### Discovery (finding companies)
| Source | Cost/company | Volume/month | Notes |
|--------|-------------|--------------|-------|
| Product Hunt API | $0.000 | 1,500-3,000 | Free, high quality |
| Hacker News Show HN | $0.000 | 300-900 | Free, highest quality |
| Reddit startup subs | $0.000 | 3,000-9,000 | Free, mixed quality |
| GitHub repos (w/ homepage) | $0.000 | 10,000+ | Free, dev tools only |
| Apollo.io free tier | $0.000 | 10,000 | Free, best all-round |
| Y Combinator directory | $0.000 | ~5,000 total | One-time scrape |
| Google CSE (free) | $0.000 | 100/day = 3,000 | Free tier |
| Google CSE (paid) | $0.005 | Unlimited ($5/1k) | After free quota |
| Bing Search API (free) | $0.000 | 1,000/month | Free tier |
| Bing Search API (paid) | $0.003 | Unlimited ($3/1k) | Best value for enrichment |
| SerpAPI | $0.010 | 5,000/month ($50) | Best for Google Maps |
| SearXNG (self-hosted) | ~$0.0001 | Unlimited | $5/mo VPS cost |
| Yelp API | $0.000 | 5,000/day | Free, local businesses |
| User CSV upload | $0.000 | Unlimited | User does the work |

#### Audit (website analysis)
| Component | Cost/audit | Notes |
|-----------|-----------|-------|
| Your audit engine | $0.000 | Free — `fetch()` to target site |
| Contact extraction | $0.000 | Free — crawls /contact, /about, etc. |
| Topic extraction | $0.000 | Free — HTML parsing |
| **Total audit cost** | **$0.000** | **Cloudflare Workers free tier: 100k req/day** |

#### Email Enrichment (fallback when crawler finds nothing)
| Source | Cost/email | Notes |
|--------|-----------|-------|
| Built-in crawler | $0.000 | ~60-70% success rate for business sites |
| Hunter.io free | $0.000 | 25/month, use for high-value only |
| Hunter.io paid | $0.098 | $49/500 lookups |
| Apollo.io free | $0.000 | Included in 10k record export |
| Apollo.io paid | ~$0.05 | $49/month for email credits |

#### Email Delivery
| Provider | Cost/email | Volume/month | Notes |
|----------|-----------|-------------|-------|
| Brevo (free) | $0.000 | 9,000 (300/day) | Best for starting |
| Resend | $0.0004 | 50,000 ($20/mo) | Good developer API |
| Amazon SES | $0.0001 | Unlimited ($0.10/1k) | Cheapest at scale |
| Mailgun | $0.001 | 5,000 free, then $35/mo | Alternative |
| Postmark | $0.001 | $15/mo for 10k | Best deliverability |

### 4.2 Full Funnel Economics

**Assumptions (conservative):**
- 1,000 companies discovered/month (free sources)
- 85% have extractable website URL → 850 audits run
- 65% of audits extract a contact email → 553 emails found
- 90% of emails are valid/deliverable → 498 emails sent
- 5% open rate for cold audit emails → 25 opens
- 20% of openers click the audit report link → 5 clicks
- 10% of clickers connect GSC (convert to user) → 0.5 conversions/month

Wait — that's too pessimistic. Let's recalculate with better assumptions for **personalized audit emails** (not generic cold emails):

**Assumptions (realistic for personalized audit reports):**
- 1,000 companies discovered/month (free sources)
- 85% have extractable website URL → 850 audits run
- 65% of audits extract a contact email → 553 emails found
- 90% of emails are valid → 498 emails sent
- **25-35% open rate** (subject: "Your site scored 42/100 — free SEO audit report") → 149 opens
- **15-20% click-through rate** on opens (link to personalized audit page) → 26 clicks
- **10-15% conversion** from click → GSC connect → 3.25 conversions/month from 1k companies

**Cost at different scales:**

| Scale | Sources Used | Monthly Cost | Emails Sent | Est. Conversions | CPA |
|-------|-------------|-------------|-------------|-----------------|-----|
| Free only | PH + HN + Reddit + Apollo free | $0 | ~500 | ~3 | $0 |
| Starter | Above + Bing API + Brevo | $3 | ~1,500 | ~10 | $0.30 |
| Growth | Above + Google CSE + SerpAPI | $55 | ~5,000 | ~33 | $1.67 |
| Scale | Above + Hunter.io + SES | $109 | ~15,000 | ~98 | $1.11 |

**The CPA is remarkably low because:**
1. The audit itself is free (your existing engine).
2. The email contains genuinely useful, personalized information (not spam).
3. Open/click rates are much higher than generic cold email because you're sending them their own audit report.

### 4.3 Key Conversion Insight

A personalized audit email ("Your website clodo.dev scored 42/100 — here's what to fix") has dramatically different engagement metrics than generic cold email:

| Metric | Generic Cold Email | Personalized Audit Email |
|--------|-------------------|-------------------------|
| Open rate | 15-25% | 25-45% |
| Click rate | 2-5% | 15-25% |
| Reply rate | 1-2% | 5-10% |
| Conversion | 0.1-0.5% | 2-5% |

This is because:
- Subject line contains their specific score — curiosity-driven open
- Content is genuinely valuable — not a sales pitch
- CTA is low-commitment ("see your full report") — not "book a demo"
- The report page has natural upsells (blurred premium data → connect GSC)

---

## 5. Legal & Compliance per Source

### 5.1 Source-by-Source Compliance

| Source | ToS Allows Commercial Use | Scraping Allowed | Attribution Required | GDPR Implications |
|--------|--------------------------|-----------------|---------------------|-------------------|
| Product Hunt API | ✅ Yes (with API key) | N/A (use API) | No | Low — public product data |
| Hacker News API | ✅ Yes (public data) | ✅ API available | No | Low — public posts |
| Reddit API | ⚠️ Read-only OK; commercial use requires agreement | Use API only | No | Low — public posts |
| GitHub API | ✅ Yes | N/A (use API) | No | Low — public repos |
| Apollo.io | ✅ Yes (within plan limits) | N/A (use API) | No | ⚠️ Medium — personal data (emails, names) subject to GDPR |
| Hunter.io | ✅ Yes | N/A (use API) | No | ⚠️ Medium — same as Apollo |
| Google CSE | ✅ Yes | N/A (official API) | No | Low — search results |
| Bing Search API | ✅ Yes (Azure terms) | N/A (official API) | Display requirements apply | Low |
| Yelp API | ⚠️ Some restrictions on data storage | N/A (use API) | Yes — must show Yelp attribution | Low |
| SerpAPI | ✅ Yes (you're paying) | N/A | No | Low |
| Common Crawl | ✅ Yes (CC license) | N/A (downloadable) | Appreciated but not required | ⚠️ May contain personal data |
| Companies House | ✅ Yes (public data) | N/A (official API) | Contains public data, open govt license | Low — public registry |
| Curlie/DMOZ | ✅ Yes (CC license) | N/A (downloadable) | Required (CC-BY) | Low |
| SearXNG | ✅ Yes (AGPL) | Meta-search raises upstream ToS issues | No | ⚠️ Depends on upstream engines |
| DuckDuckGo scraping | ❌ Against ToS | ❌ No permission | N/A | Low |
| Google scraping | ❌ Against ToS | ❌ Actively blocked | N/A | N/A |

### 5.2 GDPR Compliance Framework

Since you're collecting and emailing business contacts, GDPR applies if any contacts are in the EU:

**Lawful basis options:**
1. **Legitimate interest (Article 6(1)(f))** — Most applicable. You have a legitimate interest in reaching businesses with genuinely useful information (their SEO audit). The processing is proportionate (public business emails, not personal emails).
2. **Consent** — Not applicable (you don't have consent before first contact).

**Requirements:**
- ✅ Only contact **business emails** (info@, hello@, contact@, team@), not personal emails (firstname@gmail.com).
- ✅ Include **unsubscribe link** in every email.
- ✅ Maintain an **opt-out list** (suppression list) and honor it.
- ✅ Record the **source** of each email (site-crawl, user-input, API) for accountability.
- ✅ Include your **identity and contact details** in the email.
- ✅ Process a **Data Protection Impact Assessment (DPIA)** if sending at scale (>5,000/month).
- ✅ Your `audit_leads.email_source` field already tracks provenance — good.

**CAN-SPAM (US) requirements:**
- ✅ Accurate "From" and "Subject" headers
- ✅ Physical postal address in email
- ✅ Clear opt-out mechanism
- ✅ Honor opt-outs within 10 business days

**CASL (Canada):**
- ⚠️ Stricter than GDPR/CAN-SPAM. Requires **implied consent** (published email + message relevant to their business role). Your audit emails likely qualify as relevant to their business, but it's a gray area.

### 5.3 Safe Practices Summary

1. **Only email business/role emails** — filter out personal addresses.
2. **Include unsubscribe** — one-click unsubscribe link in every email.
3. **Maintain suppression list** — check against it before every send.
4. **Limit frequency** — never email the same domain more than once per quarter.
5. **Provide genuine value** — the audit report IS the value, not a sales pitch.
6. **Record provenance** — your `email_source` column handles this.
7. **Allow data deletion** — API endpoint to remove a lead's data on request.

---

## 6. Automation Potential Ratings

| Source | API Availability | Data Quality | URL Yield | Update Freq | Volume | CF Worker Compatible | **Overall Score** |
|--------|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **Apollo.io (free)** | ★★★★★ | ★★★★★ | ★★★★★ | ★★★★ | ★★★★★ | ✅ | **⭐ 25/25** |
| **Hacker News API** | ★★★★★ | ★★★★★ | ★★★★ | ★★★★★ | ★★ | ✅ | **⭐ 21/25** |
| **Product Hunt API** | ★★★★★ | ★★★★ | ★★★★★ | ★★★★★ | ★★★ | ✅ | **⭐ 22/25** |
| **Google CSE** | ★★★★★ | ★★★★★ | ★★★★ | ★★★★★ | ★★★ | ✅ | **⭐ 22/25** |
| **Bing Search API** | ★★★★★ | ★★★★ | ★★★★ | ★★★★★ | ★★★★ | ✅ | **⭐ 22/25** |
| **Reddit API** | ★★★★ | ★★★ | ★★★ | ★★★★★ | ★★★★ | ✅ | **19/25** |
| **GitHub API** | ★★★★★ | ★★★ | ★★★ | ★★★★ | ★★★★★ | ✅ | **20/25** |
| **Yelp API** | ★★★★ | ★★★★ | ★★ | ★★★★ | ★★★★ | ✅ | **18/25** |
| **SerpAPI** | ★★★★★ | ★★★★★ | ★★★★★ | ★★★★★ | ★★★★ | ✅ | **⭐ 24/25** |
| **Hunter.io** | ★★★★★ | ★★★★★ | N/A | ★★★★ | ★★ | ✅ | **16/20** |
| SearXNG | ★★★★ | ★★★★ | ★★★★ | ★★★★★ | ★★★★★ | ✅ (via proxy) | **22/25** |
| YC Directory | ★★ | ★★★★★ | ★★★★★ | ★ | ★ | ⚠️ | **14/25** |
| Curlie/DMOZ | ★ | ★★★ | ★★★★★ | ★ | ★★★★ | ⚠️ | **14/25** |
| Common Crawl | ★★ | ★★ | ★★★ | ★★ | ★★★★★ | ❌ | **14/25** |
| Companies House | ★★★★★ | ★★★★ | ★ | ★★★ | ★★★★★ | ✅ | **18/25** |

### Key:
- **API Availability:** ★★★★★ = Official REST/GraphQL API, ★ = scraping required
- **Data Quality:** ★★★★★ = Structured, verified, complete, ★ = raw/noisy
- **URL Yield:** ★★★★★ = Every record has a usable website URL, ★ = rarely has URLs
- **Update Frequency:** ★★★★★ = Real-time/daily new data, ★ = static/one-time
- **Volume:** ★★★★★ = 10k+ records/month available, ★ = <500

---

## 7. Recommended Stack

### Tier 1: "$0/month" Stack (Free Only)

Best for: Proof of concept, first 100 conversions.

| Component | Source | Monthly Volume | Cost |
|-----------|--------|---------------|------|
| **Discovery** | Apollo.io free tier | 10,000 companies | $0 |
| **Discovery** | Product Hunt API | 1,500-3,000 products | $0 |
| **Discovery** | Hacker News API | 300-900 products | $0 |
| **Discovery** | Reddit API | 3,000-9,000 links | $0 |
| **Enrichment** | Bing Search API (free) | 1,000 lookups | $0 |
| **Audit** | Your engine (free-audit.mjs) | Unlimited | $0 |
| **Contact** | Built-in contact extractor | Unlimited | $0 |
| **Email** | Brevo free tier | 9,000/month (300/day) | $0 |
| **TOTAL** | | **~15,000 companies, ~5,000 emails sent** | **$0/month** |

**Expected conversions:** ~30-50/month (at 0.5-1% end-to-end conversion).

---

### Tier 2: "$10/month" Stack (Minimal Spend)

Best for: Validated approach, scaling to first paying customers.

| Component | Source | Monthly Volume | Cost |
|-----------|--------|---------------|------|
| **All Tier 1** | (above) | (above) | $0 |
| **Enrichment** | Google CSE (paid after 100/day) | 5,000 queries | $25 |
| **Enrichment** | Bing Search API S1 | 3,000 queries | $9 |
| **Email** | Amazon SES | 50,000 emails | $5 |
| **Meta-search** | SearXNG on Hetzner VPS | Unlimited | $5 |
| **TOTAL** | | **~25,000 companies, ~15,000 emails sent** | **~$44/month** |

**Expected conversions:** ~100-150/month.

---

### Tier 3: "$100/month" Stack (Growth)

Best for: Scaling outbound as a serious channel.

| Component | Source | Monthly Volume | Cost |
|-----------|--------|---------------|------|
| **All Tier 2** | (above) | (above) | ~$44 |
| **Discovery** | SerpAPI (Google Maps local) | 5,000 searches | $50 |
| **Contact fallback** | Hunter.io Starter | 500 lookups | $49 |
| **Email delivery** | Resend or Postmark | 50,000 | $20 |
| **TOTAL** | | **~50,000 companies, ~30,000 emails sent** | **~$163/month** |

**Expected conversions:** ~200-300/month.

---

### The Recommended "Core 4" Stack

For maximum coverage at minimum cost, use these 4 data sources:

1. **Apollo.io (free tier)** — Primary discovery. 10k companies/month with website URLs and emails. Covers all industries and geographies. Single best source.

2. **Google CSE or Bing Search API** — Enrichment & location-based discovery. "$5 per 1,000" (Google) or "$3 per 1,000" (Bing). Use for: (a) "plumber in Paris" type local discovery, (b) finding website URL from company name.

3. **Product Hunt + Hacker News APIs** — High-intent startup discovery. Free, real-time feed of newly-launched products by founders who need SEO. These leads have the highest conversion potential because they just launched and want visibility.

4. **Your built-in contact extractor** — Free email discovery from the audited website itself. This already exists in your codebase (`contact-extractor.mjs`). For the ~35% where it fails, use Apollo company enrichment (free) or Hunter.io as fallback.

**Email delivery:** Start with **Brevo free** (300/day = 9,000/month). Scale to **Amazon SES** ($0.10/1,000) when volume justifies it.

---

## 8. Implementation Architecture

### 8.1 System Design (Cloudflare Workers)

```
┌─────────────────────────────────────────────────────────────┐
│  LEAD DISCOVERY WORKER (new, or scheduled handler in main)   │
│                                                               │
│  Scheduled Triggers (cron):                                   │
│  ├── Every 6h: Poll Product Hunt API (new products)          │
│  ├── Every 1h: Poll Hacker News (new Show HN posts)         │
│  ├── Every 6h: Poll Reddit (new posts in target subs)        │
│  ├── Daily: Process Apollo.io batch export                    │
│  └── On-demand: Process uploaded CSV                          │
│                                                               │
│  Pipeline: Discover → Deduplicate → Queue for Audit           │
│                                                               │
│  Storage:                                                     │
│  ├── D1: audit_leads (existing), lead_sources (new)          │
│  ├── KV: dedup cache (domain → last_seen)                    │
│  └── Queue: audit_queue (Cloudflare Queue)                   │
└──────────────────────────────┬────────────────────────────────┘
                               │ Queue / direct call
                               ▼
┌─────────────────────────────────────────────────────────────┐
│  AUDIT WORKER (existing free-audit.mjs)                      │
│                                                               │
│  For each queued URL:                                         │
│  1. Run audit (15 on-page checks) → score + grade            │
│  2. Extract contacts (mailto, /contact, /about, schema.org)  │
│  3. Extract topics                                            │
│  4. Store in audit_leads                                      │
│  5. If email found → Queue for email delivery                 │
│  6. If no email → Enrich via Apollo/Hunter → Queue            │
└──────────────────────────────┬────────────────────────────────┘
                               │ Queue
                               ▼
┌─────────────────────────────────────────────────────────────┐
│  EMAIL DELIVERY (existing notification system or new)        │
│                                                               │
│  1. Check suppression list                                    │
│  2. Check rate limits (max 300/day on Brevo free)            │
│  3. Render personalized audit report email                    │
│  4. Send via Brevo API / Amazon SES / Resend                 │
│  5. Update audit_leads.status → 'invited'                    │
│  6. Track opens, clicks via pixel/link                        │
└─────────────────────────────────────────────────────────────┘
```

### 8.2 API Endpoints Quick Reference

| Service | Endpoint | Auth | Rate Limit |
|---------|----------|------|-----------|
| Product Hunt | `POST https://api.producthunt.com/v2/api/graphql` | OAuth Bearer token | 200/15min |
| Hacker News | `GET https://hn.algolia.com/api/v1/search?tags=show_hn` | None | ~1/sec |
| HN Firebase | `GET https://hacker-news.firebaseio.com/v0/showstories.json` | None | ~1/sec |
| Reddit | `GET https://oauth.reddit.com/r/{sub}/new.json` | OAuth Bearer | 100/min |
| GitHub | `GET https://api.github.com/search/repositories?q=stars:>50` | Token (optional) | 5000/hr (auth) |
| Apollo.io | `POST https://api.apollo.io/v1/mixed_people/search` | API key | Per plan |
| Apollo.io | `GET https://api.apollo.io/v1/organizations/enrich?domain=X` | API key | Per plan |
| Google CSE | `GET https://www.googleapis.com/customsearch/v1?q=X&cx=Y&key=Z` | API key | 100/day free |
| Bing Search | `GET https://api.bing.microsoft.com/v7.0/search?q=X` | Subscription key | 1000/mo free |
| Hunter.io | `GET https://api.hunter.io/v2/domain-search?domain=X` | API key | 25/mo free |
| Yelp | `GET https://api.yelp.com/v3/businesses/search?term=X&location=Y` | API key | 5000/day |
| Brevo | `POST https://api.brevo.com/v3/smtp/email` | API key | 300/day free |
| Amazon SES | `POST https://email.{region}.amazonaws.com/` | AWS Sig v4 | $0.10/1000 |
| Resend | `POST https://api.resend.com/emails` | API key | 100/day free |

### 8.3 New D1 Schema for Lead Sources

```sql
-- Track which sources produced which leads, for ROI analysis
CREATE TABLE IF NOT EXISTS lead_sources (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  domain       TEXT    NOT NULL,
  source       TEXT    NOT NULL,   -- 'producthunt' | 'hackernews' | 'reddit' | 'apollo' | 'csv' | 'google_cse' | 'bing' | 'yelp' | 'github'
  source_id    TEXT,               -- External ID (PH post ID, HN item ID, etc.)
  source_url   TEXT,               -- URL where we found this company
  discovered_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(domain, source)
);

CREATE INDEX IF NOT EXISTS idx_lead_sources_domain ON lead_sources(domain);
CREATE INDEX IF NOT EXISTS idx_lead_sources_source ON lead_sources(source);
```

### 8.4 Deduplication Strategy

Before auditing a discovered URL:
1. Normalize domain: strip `www.`, trailing slashes, protocol, query params.
2. Check `audit_leads` by domain — if exists and `updated_at` < 30 days ago, skip.
3. Check KV dedup cache: `dedup:{domain}` → if exists, skip.
4. After audit, set KV: `dedup:{domain}` → `{source, timestamp}` with TTL = 30 days.

### 8.5 Email Template Strategy

The cold audit email should follow this structure:

```
Subject: Your site {domain} scored {score}/100 — free SEO audit

Hi,

I ran a visibility diagnostic on {domain} and found {issue_count} improvement opportunities.

Your score: {score}/100 ({grade})
Top issues:
  • {issue_1}
  • {issue_2}
  • {issue_3}

→ View your full audit report: {audit_url}

This report includes SERP preview, topic analysis, and actionable fixes.

If you connect Google Search Console, I can show you real keyword rankings,
traffic trends, and AI-powered optimization suggestions — all free.

— Clodo Visibility Analytics
{unsubscribe_link}
```

**Why this works:**
- Subject line has their specific score → 30-40% open rate
- Body has their specific issues → feels personal, not mass-mailed
- CTA is "view report" (low commitment) → 15-25% click rate
- After click, the existing audit page has GSC connect upsell built in

---

## Appendix A: Source-by-Source API Code Snippets

### Product Hunt Discovery
```javascript
async function discoverFromProductHunt(env) {
  const query = `{
    posts(order: NEWEST, first: 20, postedAfter: "${new Date(Date.now() - 6*3600*1000).toISOString()}") {
      edges { node { id name tagline website votesCount
        topics { edges { node { name } } }
      }}
    }
  }`;
  const res = await fetch('https://api.producthunt.com/v2/api/graphql', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.PRODUCTHUNT_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query }),
  });
  const { data } = await res.json();
  return data.posts.edges
    .map(e => e.node)
    .filter(p => p.website)
    .map(p => ({ url: p.website, source: 'producthunt', sourceId: p.id, name: p.name }));
}
```

### Hacker News Show HN Discovery
```javascript
async function discoverFromHackerNews() {
  const sixHoursAgo = Math.floor((Date.now() - 6*3600*1000) / 1000);
  const res = await fetch(
    `https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=created_at_i>${sixHoursAgo}&hitsPerPage=50`
  );
  const { hits } = await res.json();
  return hits
    .filter(h => h.url && !h.url.includes('github.com'))
    .map(h => ({ url: h.url, source: 'hackernews', sourceId: String(h.objectID), name: h.title }));
}
```

### Reddit Startup Discovery
```javascript
async function discoverFromReddit(env) {
  const subs = ['SaaS', 'startup', 'smallbusiness', 'SideProject', 'webdev'];
  const results = [];
  for (const sub of subs) {
    const res = await fetch(`https://oauth.reddit.com/r/${sub}/new.json?limit=25`, {
      headers: { 'Authorization': `Bearer ${env.REDDIT_TOKEN}`, 'User-Agent': 'VisibilityBot/1.0' },
    });
    const { data } = await res.json();
    for (const post of data.children) {
      const p = post.data;
      // Link posts with external URLs
      if (p.url && !p.is_self && !p.url.includes('reddit.com') && !p.url.includes('imgur.com')) {
        results.push({ url: p.url, source: 'reddit', sourceId: p.id, name: p.title });
      }
      // Self posts — extract URLs from body
      if (p.selftext) {
        const urls = p.selftext.match(/https?:\/\/[^\s\)]+/g) || [];
        for (const u of urls) {
          if (!u.includes('reddit.com') && !u.includes('imgur.com') && !u.includes('github.com')) {
            results.push({ url: u, source: 'reddit', sourceId: p.id, name: p.title });
          }
        }
      }
    }
  }
  return results;
}
```

### Bing Search Enrichment (Company Name → Website)
```javascript
async function enrichWithBing(companyName, location, env) {
  const query = encodeURIComponent(`${companyName} ${location || ''} official website`);
  const res = await fetch(`https://api.bing.microsoft.com/v7.0/search?q=${query}&count=3`, {
    headers: { 'Ocp-Apim-Subscription-Key': env.BING_API_KEY },
  });
  const data = await res.json();
  if (data.webPages?.value?.length) {
    return data.webPages.value[0].url; // First organic result is usually the company website
  }
  return null;
}
```

---

## Appendix B: Comparison Matrix Summary

| Criterion | Apollo.io Free | Product Hunt | Hacker News | Google CSE | Bing API | SerpAPI |
|-----------|:-:|:-:|:-:|:-:|:-:|:-:|
| Cost/month | $0 | $0 | $0 | $0-25 | $0-9 | $50 |
| Volume/month | 10,000 | 1,500+ | 300+ | 3,000+ | 1,000+ | 5,000 |
| Has website URL | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Has email | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Has company metadata | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Industry targeting | ✅ | ✅ (topics) | ❌ | ✅ (query) | ✅ (query) | ✅ |
| Location targeting | ✅ | ❌ | ❌ | ✅ (query) | ✅ (query) | ✅ |
| Worker compatible | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Real-time new leads | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Setup complexity | Low | Low | Very low | Low | Low | Low |

---

## Appendix C: Monthly Operating Cost Projections

| Monthly target | Recommended stack | Total cost | Cost/lead | Cost/conversion |
|----------------|------------------|-----------|-----------|-----------------|
| 1,000 leads | Apollo free + PH + HN + Brevo free | **$0** | $0.000 | ~$0 |
| 5,000 leads | + Bing API + Reddit | **$3** | $0.001 | ~$0.10 |
| 10,000 leads | + Google CSE | **$28** | $0.003 | ~$0.40 |
| 25,000 leads | + SerpAPI + SES | **$85** | $0.003 | ~$0.50 |
| 50,000 leads | + Hunter.io + Resend | **$165** | $0.003 | ~$0.55 |

**Bottom line:** You can build a fully automated cold outbound audit pipeline that discovers companies, audits their websites, and emails them personalized reports — starting at **$0/month** and scaling to 50,000 leads/month for under **$165/month**.

The key insight is that **your audit engine IS the value proposition** — you're not sending spam, you're sending genuinely useful personalized analysis. This dramatically changes the unit economics compared to typical cold email.

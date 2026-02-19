# Revenue Model & Commercialization Strategy

> Discussion captured: February 2026
> Context: Pricing, revenue models, go-to-market approach, and honest financial projections.

---

## Core Business Models Evaluated

### Model 1: Direct Shopify App (Primary)

**Who pays:** Individual Shopify store owners
**Distribution:** Shopify App Store
**Revenue type:** Monthly subscription

| Tier | Price | Features |
|------|-------|----------|
| **Starter** | $29/month | Health score, basic opportunities, weekly email |
| **Growth** | $79/month | Improvement records, pattern detection, recommendations |
| **Pro** | $149/month | Predictive templates, priority support, custom scoring |

**Projections (conservative):**
| Timeline | Stores | Avg Revenue | MRR | ARR |
|----------|--------|-------------|-----|-----|
| Month 6 | 20 | $55 | $1,100 | $13,200 |
| Month 12 | 100 | $65 | $6,500 | $78,000 |
| Month 18 | 300 | $70 | $21,000 | $252,000 |
| Month 24 | 500 | $79 | $39,500 | $474,000 |

**Margins:** 70-80% (Cloudflare costs minimal, main cost = support + AI API calls)

**Risks:**
- Shopify takes 20% of first $1M app revenue (then 0% after)
- App store discovery is competitive
- High churn if value isn't demonstrated quickly

---

### Model 2: Agency White-Label (Secondary, Phase 4+)

**Who pays:** Agencies managing multiple Shopify stores
**Distribution:** Direct sales, partnerships
**Revenue type:** Platform fee + per-store pricing

| Agency Size | Monthly Fee | Per-Store Add-on | Typical Revenue |
|-------------|------------|-------------------|-----------------|
| Small (5-15 stores) | $299/month | $20/store | $599/month |
| Medium (15-50 stores) | $799/month | $15/store | $1,549/month |
| Large (50+ stores) | $1,499/month | $10/store | $2,499/month |

**Projections:**
| Timeline | Agencies | Avg Revenue | MRR |
|----------|----------|-------------|-----|
| Month 12 | 5 | $800 | $4,000 |
| Month 18 | 15 | $1,000 | $15,000 |
| Month 24 | 30 | $1,200 | $36,000 |

**Why agencies pay more:**
- "Show clients proof of SEO progress" = their billing justification
- Cross-store pattern analysis saves them time
- Automated reporting = reduced labor cost
- White-label = they look more sophisticated

---

### Model 3: Per-Customer Deployment (Setup + Maintenance)

**Who pays:** Businesses wanting self-hosted, customized instances
**Distribution:** Direct sales, referrals
**Revenue type:** One-time setup + monthly maintenance

| Component | Price |
|-----------|-------|
| Initial setup + customization | $500-2,000 one-time |
| Monthly maintenance + updates | $99-299/month |
| Custom feature development | $100-200/hour |

**Best for:**
- Larger stores wanting data ownership
- Agencies wanting their own branded platform
- Businesses with specific compliance requirements

**Scaling limit:** 20-30 customers per person managing deployments

---

## Cost Structure

### Per-Store Monthly Costs
| Cost Item | Low Estimate | High Estimate |
|-----------|-------------|---------------|
| Cloudflare Workers (compute) | $0.10 | $0.50 |
| R2 storage (daily snapshots) | $0.15 | $1.00 |
| KV operations | $0.05 | $0.20 |
| GSC API calls | Free | Free |
| PageSpeed API calls | Free | Free |
| AI/LLM API calls (recommendations) | $0.50 | $3.00 |
| **Total per store** | **$0.80** | **$4.70** |

### At 500 stores:
- Infrastructure: $400-2,350/month
- Support (1 person part-time): $2,000/month
- AI API costs: $250-1,500/month
- **Total operating cost: $2,650-5,850/month**
- **Revenue at $79 avg: $39,500/month**
- **Gross margin: 85-93%**

### AI API Cost Risk
- If LLM pricing doubles: cost impact = +$250-1,500/month (manageable)
- If LLM pricing 10x: need to reduce AI calls or use smaller models
- Mitigation: Cache recommendations, batch analysis, use local models for simple tasks

---

## Go-To-Market Strategy

### Phase 1: Validation (Months 1-3)
1. Build MVP Shopify app
2. Deploy for 3-5 stores (free or $1/month — prove the concept)
3. Gather feedback on what they actually open and use
4. Iterate on UI and features based on real behavior

### Phase 2: Early Revenue (Months 3-6)
1. Launch on Shopify App Store (Starter tier only: $29/month)
2. Target: 20 paying stores
3. Content marketing: "What we learned tracking SEO improvements for Shopify stores"
4. Build case studies from free beta users

### Phase 3: Growth (Months 6-12)
1. Launch Growth and Pro tiers
2. Begin agency outreach (direct sales)
3. Referral program: existing users → 1 month free for referral
4. Shopify partner program integration

### Phase 4: Expansion (Months 12-18)
1. Agency white-label product
2. Evaluate Webflow as second platform
3. Consider managed deployment model for larger stores

---

## Pricing Psychology

### Why $29 Starter Works
- Lower than Semrush ($129), Ahrefs ($99), Moz ($99)
- Shopify store owners expect $10-50/month for apps
- Low enough to try without approval process
- **But high enough to filter tire-kickers**

### Why $79 Growth Is The Target
- "If my store makes $10k/month and this saves $200/month in ad spend, it's a no-brainer"
- Agency recommendation makes this easier to justify
- Includes the core differentiator (improvement records)

### Why NOT Freemium
- Free tier attracts users who won't upgrade
- Support cost for free users erodes margins
- Better: 14-day free trial → paid conversion
- Exception: Could offer "health score only" as free lead gen

---

## Sales Objection Handling

| Objection | Response |
|-----------|----------|
| "I can see all this in Search Console" | "Can you see what you changed last month and whether it worked? Can Search Console tell you what to do for your next product page based on your own data?" |
| "I already use Yoast/Rank Math" | "Those tell you what's wrong. We tell you what you fixed, whether it worked, and what to do next. They're complementary." |
| "I don't have time for SEO" | "That's exactly the point. We show you the ONE thing to do this week that will have the biggest impact, based on what actually worked for your store." |
| "My agency handles SEO" | "Great — give them access. They'll love showing you proof of their work. And you'll love seeing it." |
| "It's too expensive" | "How much do you spend on ads for traffic you could get organically? If this saves you even $100/month in ad spend, it pays for itself 3x." |

---

## Revenue Milestones

| Milestone | Target | Significance |
|-----------|--------|-------------|
| First $1 | Month 3 | Product-market fit signal |
| $1,000 MRR | Month 6 | Sustainable side project |
| $5,000 MRR | Month 9 | Worth going full-time |
| $10,000 MRR | Month 12 | Real business |
| $25,000 MRR | Month 18 | Hire first person |
| $50,000 MRR | Month 24 | Lifestyle business or raise seed |

---

## The Small Business Mirror Tool Positioning

> "Your SEO progress, visible and understandable. Not another tool to learn — a mirror that shows if things are getting better."

### Why This Resonates

Small businesses have an **agency + tool problem:**
- They pay an agency for SEO
- They pay for tools they don't understand
- They have no way to verify progress
- They feel blind

**Our positioning:** "We're the mirror. Your agency does the work. We show you — in plain language — whether it's working and what to do next."

This is NOT competing with the agency. This is EMPOWERING the client to see progress, which actually makes the agency's job easier (clear communication, proof of value, reduced churn).

# Implementation — Strategic Assessment & Roadmap

> Deep codebase audit, resilience strategy, and prioritized TODO.

---

## Product Maturity Summary

| Dimension | Score | Verdict |
|-----------|-------|---------|
| Constants & Config | 6/10 | ~60% constantified — good foundation, incomplete adoption |
| File Modularity | 6/10 | 32 files over 500 lines — 8 genuine monoliths need splitting |
| Resilience Maturity | 6.5/10 | Above-average; no circuit breakers or SLOs |
| i18n Readiness | 2/10 | ~1,342 hardcoded English strings, zero i18n framework |
| White-Label Architecture | 5/10 | Config schema ready; ~70 hardcoded brand refs in 31 files |
| SSR Scalability | 7/10 | Multi-layer caching excellent; no streaming SSR |
| UX & Visual Experience | 8/10 | Full design system, 13 animations, custom SVG visualizations |
| Habit-Forming Mechanics | 7.5/10 | Strong weekly mission loop; weak streak visibility |
| Human vs Agent Users | 4/10 | Human-first; no OpenAPI spec, no MCP |
| Engineering Balance | 7/10 | Appropriately engineered for stage |
| Remaining Work | 35% | Core product complete; i18n, agent API, circuit breakers remain |
| Pricing Model | 7/10 | Innovative PPP-adjusted; too cheap for market |

**Overall Product Maturity: 6.3/10**

---

## Resilience Strategy

### Core Problem

External operations use arbitrary hardcoded time limits. When limits are hit, the system silently drops data instead of adapting, retrying, or notifying.

### Three Principles

1. **Budget-aware execution** — Each operation gets a budget based on remaining wall-clock time
2. **Observable degradation** — Every timeout/failure produces a structured record
3. **Retry-first for external calls** — All external HTTP calls use retry with backoff

### P0 — Silent Data Loss Issues

| Issue | File | Impact |
|---|---|---|
| GSC fetcher silently drops query dimensions on abort | `src/workers/gsc-fetcher.mjs` | Users see incomplete data with zero indication |
| Workflow runner drops future step groups on timeout | `src/workflows/workflow-runner.mjs` | Workflow appears to have fewer steps than planned |
| OAuth first-connect 8s race condition | `src/workers/oauth-handler.mjs` | Welcome AI analysis silently doesn't happen |

### Key Components to Build

**DeadlineBudget** (`src/utils/deadline.mjs`):
```javascript
export class DeadlineBudget {
  constructor(totalMs, { safetyMarginMs = 2000 } = {}) { /* ... */ }
  get remainingMs() { /* ... */ }
  get isExpired() { /* ... */ }
  createSignal() { return AbortSignal.timeout(this.remainingMs); }
  allocate(fraction = 1.0, minMs = 5000) { /* ... */ }
}
```

**resilientFetch** (`src/utils/resilient-fetch.mjs`):
```javascript
export async function resilientFetch(url, options = {}, {
  maxAttempts = 3, baseDelayMs = 1000,
  retryOn = [429, 500, 502, 503, 504], signal, label
} = {}) { /* exponential backoff with jitter */ }
```

### Target: Unified AI Provider

Single AI client with retry, fallback, cost tracking:
```
AIProvider.complete({ systemPrompt, userPrompt })
  → Try primary provider (Anthropic)
  → On failure, fallback to secondary (OpenAI)
  → Returns { content, tokensUsed, model, provider, costEstimate }
```

---

## File Modularity — Monoliths to Split

| File | Lines | Action |
|------|-------|--------|
| `cockpit-styles.mjs` | 8,634 | Split into 8 view-specific CSS files |
| `insight-engine.mjs` | 1,865 | Split into 5 sub-engines |
| `payment-handler.mjs` | 1,143 | Split into 4 domain modules |
| `api-routes.mjs` | 1,053 | Split by domain (action, analytics, recommendation) |

---

## White-Label Gaps

| Gap | Severity |
|-----|----------|
| Hardcoded `clodo.dev` URLs in 31 files | HIGH |
| `BRAND` constant not loaded from config | HIGH |
| CSS `--accent` not injected from `branding.primaryColor` | MEDIUM |
| `logoUrl` config exists but renderer uses glyph | MEDIUM |
| CORS `publicHosts` hardcoded | MEDIUM |

---

## Agent/API Readiness Gaps

| Gap | Severity |
|-----|----------|
| No OpenAPI/Swagger spec | HIGH |
| No versioned API (`/api/v1/`) | HIGH |
| No webhook subscriptions | HIGH |
| No per-user API key management | MEDIUM |
| No pagination metadata | MEDIUM |
| No MCP server implementation | HIGH |

---

## Pricing Model

| Plan | Price | Model |
|------|-------|-------|
| Free Preview | $0 | Demo access |
| 14-Day Trial | $1 | Full access + 20 credits |
| Cockpit Pro Monthly | $5/mo | Full cockpit, 0 AI credits |
| AI Credits (Starter) | $2/50 | Pay-per-use |
| AI Credits (Growth) | $7/200 | Pay-per-use |
| AI Credits (Pro) | $15/500 | Pay-per-use |
| Shopify App | $29-149/mo | Feature-gated subscription |

Key innovations: PPP-adjusted pricing (25+ countries), BYOK escape hatch, dual-gateway (Stripe + Razorpay).

---

## Strategic Roadmap

### Phase 1: Reliability & Revenue (1-2 weeks)
- Implement `CircuitBreaker` class + wrap external APIs
- Add Stripe recurring subscriptions
- Bundle 100 AI credits into Pro plan
- Parallelize recommendation KV reads
- Migrate `ai-engine-client.mjs` to `resilientFetch`

### Phase 2: Developer & Agent Experience (2-3 weeks)
- Add `/api/v1/` prefix to all API routes
- Create OpenAPI 3.0 spec
- Consistent JSON envelope: `{ data, error, meta }`
- Per-user API key generation
- Webhook subscription system
- MCP server implementation

### Phase 3: White-Label Readiness (2 weeks)
- Create `BRAND` module loaded from tenant config
- Replace 70 hardcoded brand references across 31 files
- Bridge CSS variables from `branding.primaryColor`
- Dynamic CORS from tenant config

### Phase 4: File Modularity Refactor (1-2 weeks)
- Split `cockpit-styles.mjs` into 8 focused files
- Split `insight-engine.mjs` into 5 sub-engines
- Split `payment-handler.mjs` into 4 modules
- Split `api-routes.mjs` by domain

### Phase 5: Constants & TTL Hygiene (3-5 days)
- Migrate remaining 35 raw TTL values to `TTL.*`
- Create `GSC_API`, `CACHE_HEADERS`, `AI_LIMITS` constants

### Phase 6: SSR Performance (1 week)
- Add streaming SSR with `ReadableStream`
- Add ETag + conditional request support
- Extract critical CSS from 9,178-line bundle

### Phase 7: Habit-Forming Enhancements (1 week)
- Surface streak counter on Pulse tab
- Add browser push notifications
- Social proof benchmarking

### Phase 8: Pricing & Growth (1 week)
- Build public `/pricing` page
- Add $19-29/mo Pro tier with bundled credits
- Enterprise inquiry form + tier

### Phase 9: Internationalization (3-4 weeks, when needed)
- Integrate `i18next` framework
- Extract ~1,342 strings into `locales/en.json`
- Priority languages: Hindi, Spanish, Portuguese, French

### Phase 10: Observability (1-2 weeks)
- Define SLIs/SLOs
- Velocity-based alerting
- Migration runner for D1

**Total estimated: 14-20 weeks to reach 95% production-grade.**

---

## Completion by Area

| Area | Complete | Critical Path? |
|------|----------|----------------|
| Core workflow engine | 95% | No |
| Data extraction | 90% | No |
| SSR cockpit UI | 90% | No |
| AI integration | 85% | No |
| Payment/billing | 85% | Yes |
| OAuth/auth | 90% | No |
| Multi-tenancy | 85% | Yes (for scale) |
| Testing | 80% | No |
| Resilience | 65% | Yes |
| i18n | 5% | Yes (for international) |
| Agent/API readiness | 20% | Yes (for enterprise) |
| Monitoring | 40% | Yes |

---

## Dead Code to Remove

| What | File | Action |
|---|---|---|
| Recommendation Engine v1 | `src/ai/recommendation-engine.mjs` | Migrate api-routes to v2, delete v1 |
| `TenantContext.canUseAI()` / `recordAIUsage()` | `src/tenancy/tenant-context.mjs` | Delete — `AIMeter` is the real system |
| `withRetry` private function | `src/ai/analytics-orchestrator.mjs` | Delete after `resilientFetch` is in place |

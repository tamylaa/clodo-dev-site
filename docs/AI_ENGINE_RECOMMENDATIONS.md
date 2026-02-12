# AI Engine — Improvement Recommendations

> Actionable items to harden the AI integration layer.  
> Priority order: P0 (critical reliability) → P3 (refinement).

---

## P0 — Fetch Timeout (AbortController)

**Problem:** Every AI call (`ai-engine-client.mjs` `_fetch()`, `recommendation-engine-v2.mjs` `callAnthropic/callOpenAI/callAzureOpenAI`) has **no timeout**. A hung AI provider stalls the entire Cloudflare Worker until the platform kills it (30s hard cap → user sees 524 timeout with no useful error).

**Files affected:**
| File | Lines |
|------|-------|
| `src/ai/ai-engine-client.mjs` | L23–44 (`_fetch()`) |
| `src/ai/recommendation-engine-v2.mjs` | L139–153 (Anthropic), L170–184 (OpenAI), L212–232 (Azure) |

**Fix:** Add `AbortController` with configurable timeout (default 30 s) to every `fetch()` call:

```js
// In _fetch() or each provider call
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), timeoutMs);
try {
  const response = await fetch(url, { ...options, signal: controller.signal });
  return response;
} finally {
  clearTimeout(timer);
}
```

**Effort:** ~1 hour. Centralise in `_fetch()` for the AI Engine client; add individually to each provider method in `recommendation-engine-v2.mjs`.

---

## P0 — Retry on AI Recommendation Generation

**Problem:** `analytics-orchestrator.mjs` has a well-implemented `withRetry()` helper (L14–29, exponential backoff + jitter) but it's **only used for data extraction**. The AI recommendation call at L393 (`generateRecommendations(enrichedData, this.env)`) is a bare `await` — a single transient Anthropic 500 kills the entire analysis.

**Files affected:**
| File | Lines |
|------|-------|
| `src/ai/analytics-orchestrator.mjs` | L393 (recommendation call), L14–29 (`withRetry` definition) |
| `src/ai/ai-engine-client.mjs` | All methods (single-attempt `try/catch → return null`) |

**Fix:** Wrap the recommendation call in the existing `withRetry()`:

```js
// In analytics-orchestrator.mjs runAnalysis()
const aiResult = await withRetry(
  () => generateRecommendations(enrichedData, this.env),
  { maxAttempts: 3, label: 'ai-recommendations' }
);
```

Also consider wrapping individual `aiEngine.*` calls (clustering, intent classification, anomaly diagnosis) — currently they fail silently which is acceptable but could be made more resilient.

**Effort:** ~30 min. Single-line wrap + test update.

---

## P1 — Response Quality Validation

**Problem:** `ai-engine-client.mjs` does `await response.json()` with zero validation (L70–74). `recommendation-engine-v2.mjs` has JSON parsing fallbacks (strip markdown, regex extract) but no minimum quality checks. An AI response of `{}` or trivially short text silently returns empty recommendations.

**Current validation chain:**
1. `response.ok` check ✓
2. `response.json()` parse ✓ (with fallbacks in v2)
3. `validateRecommendations()` fills defaults for missing fields ✓
4. **Missing:** Minimum content length, minimum recommendation count, required field presence, response coherence check

**Fix:** Add validation after parsing in `recommendation-engine-v2.mjs`:

```js
function validateResponseQuality(parsed) {
  if (!parsed) throw new Error('AI returned empty response');
  const recs = parsed.recommendations || parsed;
  if (!Array.isArray(recs)) throw new Error('AI response missing recommendations array');
  if (recs.length < 1) throw new Error('AI returned zero recommendations');
  // Check each rec has at least title and description
  for (const r of recs) {
    if (!r.title || r.title.length < 5) throw new Error('Recommendation missing title');
    if (!r.description || r.description.length < 10) throw new Error('Recommendation missing description');
  }
  return recs;
}
```

Similarly, `ai-engine-client.mjs` methods should validate returned JSON has expected top-level keys before returning.

**Effort:** ~1–2 hours.

---

## P1 — AI Configuration in Config Manager

**Problem:** `config-manager.mjs` has no AI-specific settings. Temperature, model, timeout, retry count, and budget are either hardcoded or missing entirely. The `performance.timeout: 30000` config exists but is never used by AI calls.

**File:** `src/ai/config-manager.mjs` — `getDefaultConfig()` L7–44

**Fix:** Add an `ai` section to the default config:

```js
ai: {
  provider: 'anthropic',           // 'anthropic' | 'openai' | 'azure'
  model: 'claude-3-5-sonnet-20241022',
  temperature: 0.7,
  maxOutputTokens: 8192,
  retryAttempts: 3,
  fetchTimeoutMs: 30000,
  dailyTokenBudget: 500000,        // input + output tokens per day
  dailyCostCapUsd: 5.00,
  tokenEstimationRatio: 3.5        // chars per token (Claude)
}
```

Then read these values in `recommendation-engine-v2.mjs` and `ai-engine-client.mjs` instead of hardcoding.

**Note:** The config manager also has duplicate method definitions (L95–133 and L299–340) — should be cleaned up.

**Effort:** ~1 hour for config; ~30 min for duplicate cleanup.

---

## P2 — Temperature Configuration

**Problem:** Temperature is not configurable across providers:
- **Anthropic** (`callAnthropic`): No `temperature` parameter at all
- **OpenAI** (`callOpenAI`): No `temperature` parameter
- **Azure** (`callAzureOpenAI`): Hardcoded `temperature: 0.7` at L241

**File:** `src/ai/recommendation-engine-v2.mjs` — L139–248

**Fix:** Read `env.AI_TEMPERATURE` or from config manager, pass to all three provider calls:

```js
const temperature = parseFloat(env.AI_TEMPERATURE) || config.ai?.temperature || 0.7;
// Include in each provider's request body
body: JSON.stringify({ ..., temperature })
```

**Effort:** ~20 min.

---

## P2 — AI Cost Tracking & Budget Enforcement

**Problem:** Token usage IS captured from Anthropic's response (`result.usage.input_tokens, output_tokens`) and stored alongside recommendations in KV — but there's no daily accumulator, no spending cap enforcement, no alerting.

**Current state:**
- `recommendation-engine-v2.mjs` L155–159: Captures token counts from API response
- `analytics-orchestrator.mjs` L399–403: Stores metadata (including tokens) in KV
- **Missing:** Daily total accumulation, budget check before new calls, alert on threshold

**Fix:**

```js
// KV key: ai-cost:YYYY-MM-DD
async function trackAndCheckBudget(env, inputTokens, outputTokens) {
  const today = new Date().toISOString().slice(0, 10);
  const key = `ai-cost:${today}`;
  const stored = await env.KV_ANALYTICS.get(key, 'json') || { input: 0, output: 0, calls: 0 };
  
  stored.input += inputTokens;
  stored.output += outputTokens;
  stored.calls += 1;
  
  await env.KV_ANALYTICS.put(key, JSON.stringify(stored), { expirationTtl: 86400 * 7 });
  
  const totalTokens = stored.input + stored.output;
  const budget = parseInt(env.AI_DAILY_TOKEN_BUDGET) || 500000;
  
  if (totalTokens > budget) {
    console.warn(`[AI Cost] Daily budget exceeded: ${totalTokens} / ${budget} tokens`);
    return { allowed: false, totalTokens, budget };
  }
  return { allowed: true, totalTokens, budget };
}
```

Call this after each AI response, and check before initiating new expensive calls.

**Effort:** ~2 hours (tracking + pre-call budget check + notification on overspend).

---

## P3 — Token Estimation Ratio

**Problem:** `prompt-builder.mjs` L83 uses `/ 4` (4 chars per token). Claude's tokeniser averages ~3.5 chars/token for English technical text. This **underestimates** token count by 12–14%, which could cause silent truncation on large datasets.

**Impact example:** A 10,000-char prompt → estimated 2,500 tokens (current) vs actual ~2,857 tokens (Claude) — 357-token undercount.

**Fix:** Make the ratio provider-aware:

```js
const CHARS_PER_TOKEN = {
  anthropic: 3.5,
  openai: 4.0,
  azure: 4.0,
};
const ratio = CHARS_PER_TOKEN[provider] || 3.75;
const tokenEstimate = Math.ceil(promptLength / ratio);
```

**Effort:** ~15 min.

---

## Implementation Order

| Order | Item | Priority | Effort | Impact |
|-------|------|----------|--------|--------|
| 1 | Fetch timeout (AbortController) | P0 | 1h | Prevents hung workers, graceful timeout errors |
| 2 | Retry on AI generation | P0 | 30m | Survives transient Anthropic/OpenAI failures |
| 3 | Response quality validation | P1 | 1–2h | Catches empty/garbage AI responses before they reach users |
| 4 | AI config in config-manager | P1 | 1h | Central place for all AI settings |
| 5 | Temperature configuration | P2 | 20m | Tunable creativity vs consistency |
| 6 | Cost tracking + budget caps | P2 | 2h | Prevents runaway AI spending |
| 7 | Token estimation ratio | P3 | 15m | Accurate prompt size estimation |

**Total estimated effort:** ~6–7 hours for full implementation.

---

## Current Architecture (Reference)

```
┌───────────────────────────────────────────────────────────┐
│ analytics-orchestrator.mjs                                │
│   executeWorkflow() → withRetry(extraction) → consolidate │
│   → runAnalysis() → generateRecommendations() [NO RETRY] │
│   → notifications                                         │
├───────────────────────────────────────────────────────────┤
│ recommendation-engine-v2.mjs                              │
│   callAnthropic/OpenAI/Azure [NO TIMEOUT] [NO TEMP]      │
│   → parseStructuredResponse → validateRecommendations     │
├───────────────────────────────────────────────────────────┤
│ ai-engine-client.mjs                                      │
│   Service Binding → fetch() [NO TIMEOUT] [NO RETRY]      │
│   Methods: classifyIntents, clusterKeywords, diagnose...  │
├───────────────────────────────────────────────────────────┤
│ prompt-builder.mjs                                        │
│   buildAnalysisPrompt() → tokenEstimate ÷ 4 [INACCURATE] │
├───────────────────────────────────────────────────────────┤
│ config-manager.mjs                                        │
│   getDefaultConfig() → [NO AI SECTION]                    │
└───────────────────────────────────────────────────────────┘
```

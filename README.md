# Visibility Analytics — AI-Powered SEO Analytics Platform

![Tests](https://github.com/tamylaa/visibility-analytics/actions/workflows/test.yml/badge.svg)
![Deploy](https://github.com/tamylaa/visibility-analytics/actions/workflows/deploy.yml/badge.svg)
![E2E](https://github.com/tamylaa/visibility-analytics/actions/workflows/e2e.yml/badge.svg)

Comprehensive SEO analytics system built on Cloudflare Workers, featuring a 4-tab Visibility Cockpit, automated impact measurement feedback loop, multi-channel notifications, and AI-powered recommendations via 6 providers.

## Features

- **Visibility Cockpit:** 4-tab progressive-disclosure dashboard (Pulse, Action, Explore, AI)
- **Measurement Feedback Loop:** Automated 7/14/28-day impact tracking after task completion

## Onboarding Safety

- For high-risk module edits, refer to module-level documentation in `src/*/CLAUDE.md` and `migrations/CLAUDE.md`.
- `src/oauth/CLAUDE.md`, `src/billing/CLAUDE.md`, `migrations/CLAUDE.md`, `src/consolidation/CLAUDE.md`, `src/extractors/CLAUDE.md`.
- `pre-edit.sh` and `post-edit.sh` are in `.claude/hooks/` and should be executable (`chmod +x`).
- **6 AI Providers:** Claude (recommended), OpenAI, Google Gemini, Mistral, DeepSeek, Cloudflare Workers AI (free fallback)
- **7 Data Extractors:** GSC, Bing, Cloudflare, PageSpeed, Content Analysis, Backlinks, Backfill
- **Multi-Channel Notifications:** Email (Brevo/SendGrid/Mailgun/Resend), WhatsApp (Twilio), Slack
- **1,099 Tests:** 56 test files with comprehensive coverage
- **Smart Routing:** Automatic AI model selection based on task complexity and provider availability
- **Deterministic Fallbacks:** All AI features gracefully degrade to rule-based alternatives

## Quick Start

### Option 1: Node.js Scripts (Cross-Platform)

```bash
# Interactive setup (collects API keys, creates .dev.vars, sets up KV, pushes secrets)
npm run setup

# Just check current configuration
npm run setup:check

# Local-only setup (no Cloudflare interaction)
npm run setup:local
```

### Option 2: PowerShell Scripts (Windows)

```powershell
# Interactive setup
npm run setup:ps

# Just check current configuration
npm run setup:ps:check

# Local-only setup
npm run setup:ps:local
```

### Manual Setup

1. **Prerequisites**:
   ```bash
   node --version  # v18+
   npx wrangler --version
   npm install
   ```

2. **Configure Secrets**:
   ```bash
   # Copy template
   cp .dev.vars.example .dev.vars

   # Edit with your API keys
   # AI_ENGINE_TOKEN=your-shared-token
   # ANTHROPIC_API_KEY=sk-ant-api03-...
   # OPENAI_API_KEY=sk-...
   # etc.
   ```

3. **Setup Cloudflare**:
   ```bash
   # Authenticate
   npx wrangler login

   # Create KV namespace
   npm run setup:kv

   # Push secrets
   npx wrangler secret put AI_ENGINE_TOKEN
   npx wrangler secret put ANTHROPIC_API_KEY
   ```

4. **Deploy**:
   ```bash
   npm run deploy
   ```

## API Endpoints

### Cockpit & Dashboard
- `GET /cockpit` - Visibility Cockpit (4-tab progressive dashboard)
- `GET /dashboard` - Legacy dashboard view
- `GET /` or `GET /health` - Health check

### Actions & Feedback
- `POST /api/actions/start` - Start a task
- `POST /api/actions/complete` - Complete a task (captures baseline)
- `POST /api/actions/dismiss` - Dismiss a task
- `POST /api/feedback/dismiss-checkin` - Dismiss an impact check-in
- `POST /api/feedback/apply-to-similar` - Apply learning to similar pages

### AI Capabilities
- `POST /ai/intent-classify` - Classify keyword intents
- `POST /ai/anomaly-diagnose` - Diagnose traffic anomalies
- `POST /ai/embedding-cluster` - Cluster keywords by embeddings
- `POST /ai/chat` - Conversational AI with analytics context
- `POST /ai/content-rewrite` - Rewrite page titles/descriptions
- `POST /ai/recommendation-refine` - Refine SEO recommendations
- `POST /ai/smart-forecast` - Forecast metrics with AI insights

### Discovery
- `GET /ai/capabilities` - List available capabilities
- `GET /ai/providers` - List configured providers
- `GET /ai/usage` - Usage statistics

## Configuration

### Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `AI_ENGINE_TOKEN` | Shared auth token with visibility-analytics | Yes |
| `ANTHROPIC_API_KEY` | Claude API key (recommended) | No* |
| `OPENAI_API_KEY` | OpenAI API key | No |
| `GOOGLE_AI_API_KEY` | Google Gemini API key | No |
| `MISTRAL_API_KEY` | Mistral AI API key | No |
| `DEEPSEEK_API_KEY` | DeepSeek API key | No |
| `AI_PROVIDER` | Default provider: `auto`, `claude`, `openai`, etc. | No |

*At least one provider key required, or Cloudflare Workers AI will be used (free but limited).

### Provider Routing

The `auto` mode routes requests based on:
1. **Task complexity**: Simple → Haiku/Mini/Flash, Standard → Sonnet 4/GPT-4o, Complex → Opus 4/o1
2. **Provider priority**: Claude → OpenAI → Gemini → DeepSeek → Mistral → Cloudflare
3. **Availability**: Skips providers without configured API keys

### Rate Limiting

- **Default**: 120 requests/hour
- **Staging**: 60 requests/hour
- **Production**: 300 requests/hour
- **KV-backed**: Persists across worker instances

## Development

```bash
# Local development
npm run dev

# Run all 1,099 tests
npm test

# Deploy to production
npm run deploy

# Cockpit payload/markup quality gates
npm run ci:cockpit:quality-gates

# Monitor live logs
wrangler tail

# Test cockpit
curl https://visibility-analytics.wetechfounders.workers.dev/cockpit

# Test health
curl https://visibility-analytics.wetechfounders.workers.dev/health
```

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    Cloudflare Worker                            │
│                                                                 │
│  ┌──────────┐    ┌──────────────┐    ┌─────────────────────┐   │
│  │Extractors│───>│Consolidation │───>│  AI + Deterministic │   │
│  │GSC, Bing │    │Data Merge    │    │  Recommendations    │   │
│  │CF, PSI   │    └──────────────┘    └─────────┬───────────┘   │
│  └──────────┘                                  │               │
│                    ┌───────────────────────────┬┘               │
│                    ▼                           ▼                │
│  ┌──────────────────────────┐  ┌──────────────────────────┐   │
│  │   Visibility Cockpit     │  │    Notification System   │   │
│  │ Pulse│Action│Explore│AI  │  │  Email│WhatsApp│Slack    │   │
│  └──────────────────────────┘  └──────────────────────────┘   │
│                    │                                            │
│                    ▼                                            │
│  ┌──────────────────────────┐                                  │
│  │    Feedback Loop         │                                  │
│  │ Baseline → 7/14/28 day  │                                  │
│  │ Impact Measurement       │                                  │
│  └──────────────────────────┘                                  │
│                                                                 │
│  Storage: KV_ANALYTICS │ KV_NOTIFICATIONS │ KV_HISTORY         │
└─────────────────────────────────────────────────────────────────┘
         │                                          │
         ▼                                          ▼
  ┌──────────────────┐                    ┌─────────────────┐
  │   AI Providers   │                    │   External APIs │
  │ Claude, OpenAI,  │                    │ GSC, Bing, CF,  │
  │ Gemini, etc.     │                    │ PageSpeed       │
  └──────────────────┘                    └─────────────────┘
```

## Cockpit Quality Gates

- `npm run ci:cockpit:payload-budget`
   - Enforces max SSR HTML size and max inline `window.__cockpitData` size from `probe-cockpit.html`.
   - Tunable via env vars: `MAX_COCKPIT_HTML_BYTES`, `MAX_COCKPIT_INLINE_JSON_BYTES`, `PAYLOAD_PROBE_FILE`.
   - Also enforces top-level JSON key ceilings: `MAX_KEY_CONSOLIDATED_DATA_BYTES`, `MAX_KEY_RANKED_BYTES`, `MAX_KEY_OPPORTUNITIES_BYTES`, `MAX_KEY_SCATTER_BYTES`, `MAX_KEY_SPARKLINES_BYTES`.
- `npm run ci:cockpit:inline-budget`
   - Enforces budget ceilings for inline `onclick="..."` and `style="..."` attributes under `src/visualization/cockpit/`.
   - Tunable via env vars: `MAX_COCKPIT_INLINE_ONCLICK`, `MAX_COCKPIT_INLINE_STYLE_ATTR`.
- `npm run ci:cockpit:view-budget`
   - Enforces per-view SSR block limits for `view-pulse`, `view-action`, `view-explore`, `view-ai`, `view-growth`, `view-agent` using `probe-cockpit.html`.
   - Tunable via env vars: `MAX_VIEW_PULSE_BYTES`, `MAX_VIEW_ACTION_BYTES`, `MAX_VIEW_EXPLORE_BYTES`, `MAX_VIEW_AI_BYTES`, `MAX_VIEW_GROWTH_BYTES`, `MAX_VIEW_AGENT_BYTES`.
- `npm run ci:cockpit:quality-gates`
   - Runs payload, inline, and per-view gates together.

## Security

- **Secrets**: Never committed, managed via `wrangler secret put`
- **Auth**: Service binding (preferred), bearer token, or dev mode
- **Validation**: All inputs validated, rate limiting enforced
- **Logging**: Usage tracked but no sensitive data logged

## Cost Estimation

Approximate costs per 1K tokens (as of 2025):

| Provider | Model | Input | Output | Notes |
|----------|-------|-------|--------|-------|
| Claude | Sonnet 4 | $3.00 | $15.00 | Best quality |
| OpenAI | GPT-4o | $2.50 | $10.00 | Strong alternative |
| DeepSeek | V3 | $0.14 | $0.28 | Lowest cost |
| Cloudflare | Llama 70B | Free | Free | 10K neurons/day |

## Troubleshooting

### Common Issues

1. **"AI Engine not configured"**
   - Run setup script: `npm run setup`
   - Check secrets: `npm run setup:check`

2. **"Provider not available"**
   - Add API key to `.dev.vars`
   - Push to Cloudflare: `npx wrangler secret put <KEY>`

3. **Rate limited**
   - Check usage: `GET /ai/usage`
   - Increase limits in `wrangler.toml`

4. **KV errors**
   - Create namespace: `npm run setup:kv`
   - Check wrangler.toml has correct ID

### Health Check

```bash
# Production
curl https://visibility-analytics.wetechfounders.workers.dev/health
```

Response includes:
- Service status and version
- Provider availability
- KV connectivity
- Configuration validation

## Project Stats

| Metric | Value |
|--------|-------|
| Source files | 58 |
| Test files | 56 |
| Tests | 1,099 |
| AI providers | 6 |
| Data extractors | 7 |
| Cockpit tabs | 4 |
| Notification channels | 3 |
| KV namespaces | 3 |
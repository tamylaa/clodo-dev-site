# Visibility Analytics - Project Structure

**Organization Status:** ✅ Production-Ready  
**Last Updated:** February 14, 2026  
**Tests:** 56 test files, 1,099 tests passing  
**Deployment:** Cloudflare Workers at https://visibility-analytics.wetechfounders.workers.dev

## Directory Structure

```
visibility-analytics/
├── audit/                            # Audit reports & tracking
│   ├── data-integrity-report.md     # Comprehensive audit findings (15 items)
│   ├── ELEMENT_INVENTORY.md         # Component & data structure catalog
│   └── pulse-content-migration.md   # Content migration tracker
│
├── config/                          # Configuration
│   └── wrangler.toml               # Cloudflare Worker configuration
│
├── docs/                            # Comprehensive documentation
│   ├── ARCHITECTURE.md             # System design and patterns
│   ├── AI_ENGINE_INTEGRATION.md    # AI Engine integration reference
│   ├── AI_ENGINE_RECOMMENDATIONS.md
│   ├── AI_SOPHISTICATION_ASSESSMENT.md
│   ├── ARCHITECTURE_IMPROVEMENTS.md
│   ├── COMPETITIVE_ANALYSIS.md
│   ├── DATA_STRATEGY.md
│   ├── ELEMENT_INVENTORY.md        # Element inventory (copy)
│   ├── INTEGRATION.md             # Integration and deployment guide
│   ├── NOTIFICATION_SETUP.md      # Notification provider setup
│   ├── PROJECT_ASSESSMENT.md
│   ├── QUICKSTART.md              # 10-minute setup guide
│   ├── SELF_IMPROVING_SEO_VISION.md
│   ├── SITE_CONFIGURATION_TEMPLATE.md
│   ├── TESTING.md                 # Test documentation
│   ├── TOP_NOTCH_ENHANCEMENTS.md
│   └── VISUAL_GUIDES.md          # Diagrams and flow charts
│
├── scripts/                        # Setup & utility scripts
│   ├── setup.mjs                  # Interactive setup
│   ├── setup.ps1                  # PowerShell setup
│   ├── check-secrets.mjs         # Secret validation
│   ├── get-gsc-refresh-token.mjs # GSC OAuth helper
│   ├── test-endpoints.mjs        # API endpoint testing
│   └── ...                       # Additional utilities
│
├── src/                           # Production source code
│   ├── workers/                   # Cloudflare Worker handlers
│   │   ├── index.mjs            # Main router + scheduled handler
│   │   ├── extract.mjs          # Data extraction orchestrator
│   │   ├── analyze.mjs          # AI analysis trigger
│   │   ├── api.mjs              # REST API router (actions/feedback/ai/analytics)
│   │   ├── api-routes.mjs       # API route handlers
│   │   ├── admin-routes.mjs     # Admin endpoints
│   │   ├── dashboard-actions.mjs # Dashboard action handlers
│   │   └── index-notification.mjs # Notification cron handler
│   │
│   ├── extractors/               # Data source connectors
│   │   ├── gsc.mjs              # Google Search Console API
│   │   ├── bing.mjs             # Bing Webmaster Tools API
│   │   ├── cloudflare.mjs       # Cloudflare GraphQL API
│   │   ├── pagespeed.mjs        # PageSpeed Insights API
│   │   ├── content-analyzer.mjs # Content & SEO element extraction
│   │   ├── backlinks.mjs        # Backlink analysis
│   │   └── backfill-manager.mjs # Historical data backfill
│   │
│   ├── consolidation/           # Data processing
│   │   └── consolidator.mjs    # Multi-source data normalization
│   │
│   ├── ai/                      # AI integration (11 files)
│   │   ├── ai-engine-client.mjs       # Multi-provider AI client
│   │   ├── analytics-orchestrator.mjs  # Deep analysis pipeline
│   │   ├── recommendation-engine.mjs   # Rule-based recommendations
│   │   ├── recommendation-engine-v2.mjs # Enhanced recommendations
│   │   ├── recommendation-dedup.mjs    # Deduplication logic
│   │   ├── keyword-intent.mjs         # Intent classification
│   │   ├── predictive-analytics.mjs   # Forecasting
│   │   ├── prompt-builder.mjs         # AI prompt construction
│   │   ├── config-manager.mjs         # AI config management
│   │   ├── feature-flags.mjs          # Feature flag system
│   │   └── action-tracker.mjs         # Action tracking
│   │
│   ├── analysis/                # Analysis modules (4 files)
│   │   ├── content-briefs.mjs  # Professional content brief generation
│   │   ├── keyword-clusters.mjs # Keyword clustering
│   │   ├── opportunity-scorer.mjs # Opportunity scoring
│   │   └── trend-detector.mjs  # Trend detection
│   │
│   ├── feedback/                # Feedback & measurement loop (4 files)
│   │   ├── impact-tracker.mjs  # Impact measurement at 7/14/28 days
│   │   ├── quality-scorer.mjs  # Recommendation quality scoring
│   │   ├── learning-context.mjs # Learning context management
│   │   └── anomaly-detector.mjs # Traffic anomaly detection
│   │
│   ├── notifications/           # Notification system
│   │   ├── email-formatter.js  # HTML/text email templates
│   │   ├── email-sender.js     # SendGrid, Brevo, Mailgun, Resend
│   │   ├── whatsapp-sender.js  # Twilio WhatsApp
│   │   ├── slack-sender.js     # Slack webhooks/bots
│   │   └── index.js            # Notification dispatcher
│   │
│   ├── storage/                 # Storage managers
│   │   ├── history-manager.js  # KV history archive
│   │   └── contact-manager.js  # Webmaster contacts
│   │
│   ├── visualization/           # Dashboard UI
│   │   └── cockpit/            # Visibility Cockpit
│   │       ├── cockpit-renderer.mjs  # Main renderer
│   │       ├── cockpit-html.mjs      # HTML assembly
│   │       ├── cockpit-scripts.mjs   # Client-side JS (template literal IIFE)
│   │       ├── cockpit-styles.mjs    # CSS styles
│   │       ├── components/           # View components (7 files)
│   │       │   ├── pulse-view.mjs   # Pulse tab (greeting, narrative, check-ins)
│   │       │   ├── action-view.mjs  # Action tab (daily missions, content briefs)
│   │       │   ├── explore-view.mjs # Explore tab (stats, trends, WoW, health, keywords)
│   │       │   ├── ai-view.mjs      # AI tab (recommendations, content)
│   │       │   ├── card-library.mjs # Shared reusable card builders (8 exports)
│   │       │   ├── header.mjs       # Tab navigation header
│   │       │   └── modals.mjs       # Modal dialogs
│   │       └── utils/               # Utility modules (8 files)
│   │           ├── ranking-engine.mjs # Priority scoring & ranking
│   │           ├── health-scorer.mjs  # Health score calculation
│   │           ├── formatters.mjs     # Dynamic greeting, data formatting
│   │           ├── kpi-calculator.mjs # KPI calculations
│   │           ├── component-renderers.mjs # Reusable UI components
│   │           ├── data-helpers.mjs   # Data utilities
│   │           ├── escaping.mjs       # Safe string escaping
│   │           └── geo-analyzer.mjs   # Geographic analysis
│   │
│   ├── cli/                     # CLI tools
│   │   └── extract.mjs         # CLI extraction
│   │
│   └── types/                   # Type definitions
│       └── index.mjs           # Interface definitions
│
├── tests/                       # Test suites (56 files, 1,099 tests)
│   ├── setup.mjs               # Test configuration
│   ├── helpers/                 # Test helpers
│   ├── unit/                   # 56 unit test files
│   └── integration/            # Integration tests
│
├── dashboard.html              # Standalone dashboard page
├── package.json               # Dependencies + npm scripts
├── vitest.config.mjs          # Test configuration
├── README.md                  # Main documentation hub
└── DOCUMENTATION_INDEX.md     # Documentation navigation
```

## Source Code Summary

| Directory | Files | Purpose |
|-----------|-------|---------|
| workers/ | 8 | Main handlers, routing, API, admin, notifications |
| extractors/ | 7 | GSC, Bing, Cloudflare, PageSpeed, content analysis, backlinks |
| consolidation/ | 1 | Multi-source data normalization |
| ai/ | 11 | AI engine client, recommendations, intent, forecasting |
| analysis/ | 4 | Content briefs, clusters, scoring, trends |
| feedback/ | 4 | Impact tracking, quality scoring, learning, anomaly detection |
| notifications/ | 5 | Email, WhatsApp, Slack |
| storage/ | 2 | KV history, contacts |
| visualization/ | 14 | Cockpit renderer, views, card library, utils |
| cli/ | 1 | CLI extraction |
| types/ | 1 | Type definitions |
| **Total** | **58** | |

## Key Features

### Visibility Cockpit (4 tabs)
- **Pulse:** Dynamic greeting, 3-number narrative, KPI cards, WoW signals, compressed priority card, impact check-ins, ambient progress
- **Action:** Daily mission view (3-item focus), detailed mission cards, content briefs, expandable full list with filters
- **Explore:** Stats bar, traffic trend chart, WoW comparison table, health diagnostic, keyword trends & intelligence, intent distribution, device breakdown, indexing, competitors, keyword opportunity map, geographic reach, mismatches, Core Web Vitals, domain authority
- **AI:** AI recommendations, content generation, forecasting

### Measurement Feedback Loop
- **Completion Confirmation:** Immediate visual feedback when tasks are marked complete
- **Baseline Capture:** Snapshot of relevant metrics at completion time
- **Scheduled Measurement:** Automated impact measurement at 7, 14, and 28 days
- **Check-In Cards:** Before/after metric comparison displayed on Pulse tab
- **Learning System:** Apply successful strategies to similar pages

### API Endpoints
- `GET /cockpit` — Full visibility cockpit dashboard
- `GET /dashboard` — Legacy dashboard
- `GET /health` — Health check
- `POST /api/actions/*` — Action tracking (start, complete, dismiss)
- `POST /api/feedback/*` — Feedback loop (dismiss-checkin, apply-to-similar)
- `POST /api/ai/*` — AI engine capabilities
- `GET /api/*` — Analytics data retrieval

### Notification System
- **Email:** Brevo, SendGrid, Mailgun, Resend
- **WhatsApp:** Twilio integration
- **Slack:** Webhooks and bot tokens

## Production Readiness

### Core Implementation ✅
- [x] Cloudflare Worker handlers with itty-router
- [x] 7 data extractors (GSC, Bing, Cloudflare, PageSpeed, content, backlinks, backfill)
- [x] Multi-source data consolidation
- [x] AI recommendation engine (6 providers: Claude, OpenAI, Gemini, Mistral, DeepSeek, Cloudflare)
- [x] 4-tab visibility cockpit (Pulse, Action, Explore, AI)
- [x] Measurement feedback loop with 7/14/28-day impact tracking
- [x] Notification system (Email, WhatsApp, Slack)
- [x] KV storage (KV_ANALYTICS, KV_NOTIFICATIONS, KV_HISTORY)
- [x] 56 test files with 1,099 passing tests

### Security & Quality ✅
- [x] CORS headers configured
- [x] Security headers implemented
- [x] Error handling throughout
- [x] Environment-based configuration
- [x] API authentication patterns
- [x] Rate limiting (KV-backed)
- [x] Input validation

---
*Updated February 14, 2026*

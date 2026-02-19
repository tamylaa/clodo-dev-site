# Schema Generation Pipeline

End-to-end AI-enhanced schema markup generation, from crawl detection to CMS-specific implementation instructions.

## Architecture

```
Crawl → Content Analyzer → Insight Engine → Schema Generator → AI Engine (optional LLM) → CMS Instructions → Verification
```

### Data Flow

1. **Content Analyzer** (`src/extractors/content-analyzer.mjs`)
   - Extracts page metadata: title, h1, h2s, wordCount, keywords, bodyTextPreview (800 chars)
   - Detects platform signals: `metaGenerator`, `_rawHtmlSignals` (wp-content, cdn.shopify.com, __next, etc.)
   - Tags schema actions with `expectedSchemaTypes` for later verification

2. **Schema Generator** (`src/analysis/schema-generator.mjs`)
   - Deterministic JSON-LD generation — zero LLM cost
   - 6 schema types: Article, FAQPage, HowTo, Review, Product, BreadcrumbList
   - Type inference from page content (H2 patterns, keyword analysis, word count)
   - `detectPlatform(el)` — identifies 9 platforms from HTML signals
   - `getCMSInstructions(platform, schemaType)` — platform-specific paste instructions

3. **Insight Engine** (`src/visualization/insight-engine.mjs`)
   - `buildSchemaOpportunityInsight()` — combines schema analysis with CMS detection
   - Outputs: recommended schema types, JSON-LD markup, platform, CMS instructions, expected types

4. **AI Engine** (`ai-engine/src/capabilities/generate-schema.mjs`)
   - Two-phase capability: deterministic generation + optional LLM enhancement
   - LLM phase (Claude Haiku): fills `[Write 2-3 sentences...]` placeholders using bodyPreview
   - Single batched LLM call for all placeholders across all pages
   - Route: `POST /ai/generate-schema`

5. **Verification** (`src/feedback/impact-tracker.mjs`)
   - `verifySchemaImplementation()` — compares expected vs actual schemas on subsequent crawls
   - Status: `verified` (all found), `partial` (some found), `missing` (none found)
   - Reads baseline data from KV to determine what was recommended

## Platform-Agnostic Design

The pipeline is designed to work with **any** website regardless of CMS or framework:

### Detection Layer
| Platform   | Signals |
|-----------|---------|
| WordPress | `meta[generator*=WordPress]`, `wp-content`, `wp-includes` in HTML |
| Shopify   | `meta[generator*=Shopify]`, `cdn.shopify.com`, `shopify-section` |
| Webflow   | `webflow` in HTML, `wf-page` class |
| Wix       | `meta[generator*=Wix]`, `wix.com`, `wixstatic` |
| Squarespace | `meta[generator*=Squarespace]`, `squarespace` in HTML |
| Astro     | `meta[generator*=Astro]`, `astro-` prefix in HTML |
| Next.js   | `__next`, `_next/static` in HTML |
| Gatsby    | `___gatsby`, `gatsby` in HTML |
| Custom    | Fallback — any site not matching above patterns |

### CMS Instructions
Each platform gets **specific, actionable steps**:
- **WordPress**: Rank Math/Yoast plugin, WPCode snippet, or `wp_head` hook
- **Shopify**: `theme.liquid` injection or JSON-LD for SEO app
- **Webflow**: Page Settings custom code area
- **Wix**: Dev Mode or Wix SEO app
- **Squarespace**: Code Injection in Page Settings
- **Astro/Next/Gatsby**: Component-level `<script type="application/ld+json">` or `<Head>` injection
- **Custom**: Generic `<head>` injection instructions

### Adding New Platforms
1. Add detection rules in `detectPlatform()` in `schema-generator.mjs`
2. Add `case` in `getCMSInstructions()` with platform-specific steps
3. Add test cases in `tests/unit/schema-generator.test.mjs`
4. (Optional) Add HTML signal extraction in `content-analyzer.mjs` `_rawHtmlSignals`

## API Endpoints

### VA: Generate Schema (proxies to AI Engine)
```
POST /api/ai/generate-schema
Body: { pages: [{ url, title, path, h1, h2s, ... }], enhance?: boolean }
```

### AI Engine: Direct
```
POST /ai/generate-schema
Body: { pages: [...], schemaTypes?: string[], enhance?: boolean }
Requires: CAPABILITY_SCHEMA env var enabled
```

## Test Coverage

| Component | File | Tests |
|-----------|------|-------|
| AI Engine capability | `ai-engine/tests/unit/generate-schema.test.mjs` | 37 |
| Schema generator + CMS | `tests/unit/schema-generator.test.mjs` | 38 |
| Impact tracker verification | `tests/unit/impact-tracker.test.mjs` | 33 |
| Full VA suite | 75 files | 1593 |
| Full AI Engine suite | 14 files | 298 |

## Deployment

After fixing Cloudflare OAuth (run `wrangler login` to refresh token):

```bash
# AI Engine
cd ai-engine && npm run deploy

# Visibility Analytics  
cd visibility-analytics && npm run deploy
```

Set `CAPABILITY_SCHEMA=true` in the AI Engine worker's environment variables to enable the capability.

## What This Module Does

Contains the connectors for external data sources (GSC, Bing, Cloudflare GraphQL, PageSpeed, backlinks, content analysis, Shopify data). Converts third-party API responses into internal models.

## Rules for Editing Here

- Never bypass rate limiting and error-backoff paths. Add retries and exponential backoff for external APIs.
- Always update API version and scope requirements when provider contracts change; include new cURL tests if required.
- Dependencies: provider API keys in env vars, `src/storage`, `src/consolidation`, `src/utils/http`.

## Before You Edit Checklist

- Check provider quota and permission requirements (`docs/AI_ENGINE_INTEGRATION.md` and provider docs).
- Add unit tests for edge cases (empty response, 429, malformed payload).
- Ensure API keys are not logged anywhere.

## Tests to Run After Any Change

- `npm run test -- --run tests/unit/gsc.test.mjs`
- `npm run test -- --run tests/unit/bing-extractor.test.mjs`
- `npm run test -- --run tests/unit/cloudflare-extractor.test.mjs`
- `npm run test:e2e` for integrated pipeline (data ingestion path)
- `npm run lint`
- Verify test files exist: `tests/unit/gsc.test.mjs`, `tests/unit/bing-extractor.test.mjs`, `tests/unit/cloudflare-extractor.test.mjs`

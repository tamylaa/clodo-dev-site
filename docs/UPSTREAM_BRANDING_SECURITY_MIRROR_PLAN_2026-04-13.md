# Upstream Branding Security Mirror Plan (2026-04-13)

## Goal
Mirror the branding security hardening implemented in this consumer repo into the source repository for @internal/cloudflare-wl-platform, so downstream products inherit the same policy module and validation behavior.

## Source Of Truth In This Workspace
Use these consumer-repo files as reference implementations:
- src/config/branding-security-policy.mjs
- src/config/config-validator.mjs
- src/workers/user-settings-helpers.mjs
- src/workers/user-settings.mjs
- src/validation/schemas.mjs
- tests/unit/branding-security-policy.test.mjs
- tests/unit/config-validator.test.mjs

Only the platform-repo equivalents below should be changed upstream.

## Upstream Files To Change

### 1) Add new module: src/config/branding-security-policy.mjs
Purpose:
- Centralized branding asset policy.
- Data URI MIME and byte limits per field (logo, favicon, OG image, font).
- SVG active-content checks.
- Vendor watermark heuristics.
- Custom CSS and custom JS guardrails.

Export these symbols:
- BRANDING_ASSET_FIELD_POLICY
- BRANDING_CUSTOM_CODE_LIMITS
- enforceBrandingSecurityPolicy

Implementation notes:
- Keep mode switch behavior:
  - save mode: blocking errors for dangerous payloads.
  - config mode: downgrade to warnings for compatibility with existing configs.
- Preserve warning for very large inline data URIs.

### 2) Update src/config/config-validator.mjs
Current insertion points in platform package:
- validateConfig starts around line 94.
- branding customJs warning block starts around line 333.
- inline data URI warning loop starts around line 349.

Changes:
- Import enforceBrandingSecurityPolicy from new module.
- Replace ad hoc branding customJs/data URI checks with shared policy call.
- Append policy findings into warnings with branding.<field> path prefix.

Expected outcome:
- Config-level policy checks are centralized and consistent.

### 3) Update src/config/customer-config.schema.mjs
Current branding fields are around lines 147 to 156.

Changes:
- Add branding.customJsCspPolicy with default "script-src 'none'".
- Keep existing allowUnsafeCustomJs default false.
- Keep comments explicit that custom JS is trusted opt-in only.

Expected outcome:
- Schema and defaults expose CSP policy needed by consumers that inject custom JS.

### 4) Update src/brand/brand-engine.mjs
Current hotspots:
- brandCSSOverrides around line 212.
- brandScriptOverrides around line 302.
- buildCustomJsCspMetaTag around line 337.

Changes:
- Import enforceBrandingSecurityPolicy.
- In brandCSSOverrides:
  - Validate customCss path via policy (config mode).
  - If policy reports customCss issue, omit customCss injection and keep base CSS overrides.
- In brandScriptOverrides:
  - Validate customJs path via policy in save-like strict mode.
  - If errors exist for customJs, return empty string.
- In buildCustomJsCspMetaTag:
  - Continue honoring customJsCspPolicy default/fallback.

Expected outcome:
- Runtime rendering paths are guarded even when upstream consumers do not enforce save-time checks.

### 5) Update src/index.mjs
Current exports include brand-engine and config-loader only.

Change:
- Export the new policy module from package root:
  - export * from './config/branding-security-policy.mjs'

Expected outcome:
- Consumers can import policy constants and helper directly from package root.

## Upstream Tests To Add/Update

### A) Add tests/unit/branding-security-policy.test.mjs
Test matrix:
- Safe SVG logo is accepted in save mode.
- Active-content SVG is rejected in save mode.
- config mode downgrades blocking customJs findings to warnings.
- Watermark markers produce warnings.

### B) Update tests/unit/platform.test.mjs
Keep existing scaffold tests.
Add two smoke assertions:
- New module export is available from src/index.mjs.
- enforceBrandingSecurityPolicy is importable and callable.

### C) If upstream has config-validator tests, add integration rows
If a dedicated validator test file exists upstream, add:
- warning on branding SVG active content.
- warning on blocked customJs constructs (eval / Function constructor).

## Suggested Commit Split

Commit 1:
- Add src/config/branding-security-policy.mjs
- Export in src/index.mjs
- Add tests/unit/branding-security-policy.test.mjs

Commit 2:
- Wire src/config/config-validator.mjs to shared policy
- Add validator-related tests

Commit 3:
- Wire src/brand/brand-engine.mjs runtime guards
- Add/adjust brand-engine related tests

This split simplifies rollback and review.

## Verification Commands (run in upstream repo)
- npm test
- npm run test:watch (optional local loop)

If the upstream repo also runs consumer-style integration tests, add those in CI after merge.

## Compatibility and Risk Notes
- config mode should remain warning-only to avoid breaking existing tenant configs at load time.
- save mode in consumer repos should remain blocking for dangerous payloads.
- Runtime guard in brand-engine prevents customJs execution from stale/unsafe config values that bypass save-time routes.

## Fast Review Checklist
- New module exists and is exported.
- Validator uses shared policy, no duplicate hardcoded branding checks remain.
- Schema includes customJsCspPolicy default.
- brandScriptOverrides returns empty string when policy flags customJs errors.
- New tests pass.

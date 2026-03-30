# Client-Side Code Migration Plan

## Current State

The cockpit client JS is assembled via 18 `getXxxCode()` string-template functions
in `src/visualization/cockpit/modules/`. These are concatenated by `getCockpitJS()`
in `cockpit-scripts.mjs` into one large IIFE injected into pages at SSR time.

**Code distribution (23,819 lines total):**
| Category | Lines | % | Notes |
|---|---|---|---|
| JS-in-string (client) | 3,857 | 16.2% | `getXxxCode()` functions — no type checks, no source maps |
| HTML-emitter (SSR) | 5,722 | 24.0% | `buildXxx()` functions — acceptable, this is SSR |
| CSS-in-strings | 9,731 | 40.9% | `getXxxCSS()` functions |
| Logic / pure | 4,509 | 18.9% | TypeScript-safe, has test coverage |

The **16.2% JS-in-string zone** is the dangerous one — no linting, no type safety,
no source maps, and bugs like Round 5's annotation offset survive until production.

---

## Phase 1 — esbuild Bridge (DONE ✅)

`scripts/build-client.mjs` assembles the bundle via `getCockpitJS()` then passes it
through `esbuild.transform()`:

```bash
npm run build:client        # minified + external source map → dist/client/
npm run build:client:dev    # readable + inline source map
npm run build:client:analyze  # per-module size breakdown
```

**Win**: The source map from Phase 1 points to `assembled-bundle.js` line numbers —
still not ideal but far better than nothing. Browser devtools can now step through
the minified output.

**What it does NOT fix**: Code still lives in template strings, tooling can't analyse it.

---

## Phase 2 — Convert simplest modules to real ESM (1–2 sprints)

Pick modules with no cross-module state (easiest first):

| #   | Module         | Complexity | Size       |
| --- | -------------- | ---------- | ---------- |
| 1   | `theme.mjs`    | Low        | ~80 lines  |
| 2   | `keyboard.mjs` | Low        | ~60 lines  |
| 3   | `api.mjs`      | Medium     | ~120 lines |
| 4   | `utils.mjs`    | Medium     | ~90 lines  |

### Conversion pattern

**Before** (`modules/theme.mjs`):

```js
export function getThemeCode() {
  return `
    window.applyTheme = function(t) { ... };
  `;
}
```

**After** (`src/client/modules/theme.mjs`):

```js
export function applyTheme(t) { ... }
// No window assignment — esbuild handles exports via entry.mjs
```

Update `src/client/entry.mjs` to import and re-export each converted module.
Delete the corresponding `getXxxCode()` function and remove it from `getCockpitJS()`.

### Test impact

Each converted module automatically gains type-checking, linting, and the existing
`client-bundle-syntax.test.mjs` regression guards. Add unit tests for the converted
functions in `tests/unit/`.

---

## Phase 3 — Full ESM bundle (major refactor, ~2–4 weeks)

Once all 18 modules are converted:

1. Delete `src/visualization/cockpit/cockpit-scripts.mjs` entirely
2. `scripts/build-client.mjs` bundles `src/client/entry.mjs` directly (no string assembly)
3. Source maps point to individual module source files
4. SSR injects `<script src="/cockpit.js">` instead of inline script
5. esbuild watch mode for development

### Alternative: Svelte/Preact Islands

If Phase 3 feels too large, consider converting only the **interactive components**
(chart controls, toggles, KPI cards) to Svelte or Preact islands:

- SSR renders static HTML as-is
- Chart/toggle JS becomes a proper component with typed props
- esbuild compiles the islands, injects at known mount points
- Non-interactive content (tables, text) stays as SSR strings

---

## Current test coverage for the JS-in-string zone

| Test file                                  | What it validates                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `tests/unit/chart-dom.test.mjs`            | Executes real annotation logic in `vm.createContext`, BUG GUARDs for Round 5 |
| `tests/unit/client-bundle-syntax.test.mjs` | Bundle syntax, module completeness, size budget, safety checks               |
| `tests/e2e/chart-structure.spec.mjs`       | Live Playwright tests against deployed site (requires `COOKIE_SESSION`)      |

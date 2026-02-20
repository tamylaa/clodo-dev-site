# Cockpit JS Escape Audit

> WS7 deliverable: Document every interpolation that creates escape bugs.

## Architecture Context

The cockpit uses a "code-as-string" pattern where each module (e.g., `modules/actions.mjs`)
exports a function like `getActionsModule()` that returns a **string** of browser-ready JavaScript.
`cockpit-scripts.mjs` composes these strings into one IIFE via template literal interpolation.

This pattern inherently creates escape fragility at two layers:
1. **Server-side ESM** → Template literal expansion (Node.js)
2. **Browser-side** → The emitted string runs as inline `<script>` content

## Escape Patterns Found

### Category 1: Escaped quotes in onclick handlers (`\\'`)

These are **correct but fragile** — string concatenation builds inline onclick handlers
with quoted JavaScript arguments.

| File | Lines | Pattern | Risk |
|------|-------|---------|------|
| `modules/actions.mjs` | 282, 287, 299, 304, 327 | `onclick="window.toggleStep(\\'' + key + '\\', this)"` | Medium — works but any refactoring could break the escaping |
| `modules/lifecycle.mjs` | 120 | `onclick="document.getElementById(\\'ai-learning-section\\').scrollIntoView(…)"` | Low — static content |
| `modules/period-toggle.mjs` | 163, 183, 192-193 | `Google\\'s`, `You\\'re`, `don\\'t`, `haven\\'t` | Low — apostrophes in text |

### Category 2: Escaped template literals (`\${}`)

These **intentionally** emit browser-side template literals. They are correct but
confusing — any maintainer unfamiliar with the double-interpolation pattern will misread them.

| File | Lines | Pattern | Risk |
|------|-------|---------|------|
| `modules/impact-checkin.mjs` | 20 | `` \`[data-checkin-id="\${checkInId}"]\` `` | Low |
| `modules/full-list.mjs` | 33 | `` \`[data-filter="\${filter}"]\` `` | Low |

### Category 3: Runtime `.replace()` escaping

These escape user-supplied strings at runtime to prevent injection in onclick handlers.

| File | Lines | Pattern | Risk |
|------|-------|---------|------|
| `components/explore-view.mjs` | 798 | `.replace(/'/g, "\\'")` in onclick | Medium |
| `components/ai-view.mjs` | 386, 400 | `.replace(/'/g, "\\'")` for copy buttons | Medium |
| `components/ai-view.mjs` | 540 | Hardcoded `What\\'s` in onclick | Low |

## Recommendations

### Already Done (Phases 1-3)
- Core modules extracted: theme, UI, API, keyboard, navigation, actions
- Each has clear boundaries and single-responsibility
- `generate_out_cockpit.cjs` cleaned up (removed stale double-injection bug)

### Shopify Frontend — Already Proper Pattern ✅
The Shopify embedded app (`shopify-app/src/frontend/app-shell.mjs`) already follows the correct pattern:
- JavaScript emitted via template literals is self-contained
- No cross-module string interpolation
- Event handlers use `addEventListener` instead of inline `onclick`
- User data escaped via `escHtml()` helper

### Remaining Mitigation (No Breaking Changes)
1. **`utils/escaping.mjs`** already exists — ensure all modules use it consistently
2. For the 5 onclick sites in `actions.mjs` and `lifecycle.mjs`, the escaped quotes
   are correct for the current architecture. No changes needed unless migrating
   to a different rendering approach.
3. The `explore-view.mjs` and `ai-view.mjs` `.replace()` sites are defensive escaping —
   correct behavior for the inline-event-handler pattern.

### Future Migration Path
When time permits, migrate remaining cockpit modules to the same pattern as the Shopify
frontend: serve JS as static files from R2 (or inline Workers response) and use
`addEventListener` with `data-` attributes instead of inline onclick with escaped strings.
This eliminates the entire escape fragility class.

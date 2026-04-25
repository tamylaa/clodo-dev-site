# `src/materialization/` — Envelope builders

Layer between extractors/insights and presentation. Builds the JSON envelope
consumed by `src/api/` handlers and `src/render/` SSR.

Files targeted for P1 move from `src/workers/`:
- `cockpit-materialization.mjs`
- `cockpit-ai-normalization.mjs`
- `cockpit-precompute.mjs`
- `cockpit-extraction-state.mjs`

Boundary rules: may import from `insights/`, `analysis/`, `ai/`, `storage/`,
`tenancy/`, `contracts/`. May NOT import from `render/`, `workers/`, `api/`.

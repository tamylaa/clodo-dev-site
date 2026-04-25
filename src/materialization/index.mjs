// Barrel for src/materialization/ — envelope builders.
//
// Pure-ish layer: may read from storage/tenancy, runs insights/analysis/ai,
// and produces the JSON envelope consumed by api/ handlers and render/ SSR.
//
// Target destinations (during P1):
//   cockpit-materialization.mjs     (currently in src/workers/)
//   cockpit-ai-normalization.mjs    (currently in src/workers/)
//   cockpit-precompute.mjs          (currently in src/workers/)
//   cockpit-extraction-state.mjs    (currently in src/workers/)
//
// Forbidden imports: src/render/, src/workers/, src/api/.
export {};

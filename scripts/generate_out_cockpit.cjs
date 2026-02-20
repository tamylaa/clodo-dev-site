const fs = require('fs');
const path = require('path');
/**
 * Generate out_cockpit.js — a pre-built snapshot of the cockpit client-side JS.
 * All modules are already interpolated by getCockpitJS() in cockpit-scripts.mjs.
 * This script just calls it, writes the output, and validates with Acorn.
 */
(async () => {
  const { pathToFileURL } = require('url');
  const mod = await import(pathToFileURL(path.resolve(__dirname, '..', 'src', 'visualization', 'cockpit', 'cockpit-scripts.mjs')).href);
  const out = mod.getCockpitJS();
  fs.writeFileSync(path.resolve(__dirname, '..', 'out_cockpit.js'), out, 'utf8');
  console.log('WROTE out_cockpit.js (length', out.length + ')');
  // quick parse check with Acorn
  const acorn = require('acorn');
  try {
    acorn.parse(out, { ecmaVersion: 'latest', sourceType: 'script' });
    console.log('Parsed OK — no syntax errors');
  } catch (err) {
    console.error('Parse failed ->', err.message);
    process.exit(1);
  }
})();
const fs = require('fs');
const path = require('path');
// Import ESM module by dynamic import
(async () => {
  const { pathToFileURL } = require('url');
  const mod = await import(pathToFileURL(path.resolve(__dirname, '..', 'src', 'visualization', 'cockpit', 'cockpit-scripts.mjs')).href);
  const explore = await import(pathToFileURL(path.resolve(__dirname, '..', 'src', 'visualization', 'cockpit', 'modules', 'explore-charts.mjs')).href);
  const s = mod.getCockpitJS();
  const exploreCode = explore.getExploreChartsCode();
  // Replace the commented placeholder with the actual module code
  const out = s.replace('// ${getExploreChartsCode()}  /* temporarily disabled */', exploreCode);
  fs.writeFileSync(path.resolve(__dirname, '..', 'out_cockpit.js'), out, 'utf8');
  console.log('WROTE out_cockpit.js (length', out.length + ')');
  // quick parse check
  const acorn = require('acorn');
  try {
    acorn.parse(out, { ecmaVersion: 'latest', sourceType: 'script' });
    console.log('Parsed OK');
  } catch (err) {
    console.error('Parse failed ->', err.message);
    process.exit(1);
  }
})();
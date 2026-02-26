/**
 * build-client.mjs — Phase 1 esbuild bridge script
 *
 * ══════════════════════════════════════════════════════════════════════
 * WHY THIS EXISTS
 * ══════════════════════════════════════════════════════════════════════
 * The current client-side JS is assembled server-side via getCockpitJS():
 *   - 18 modules call getXxxCode() → string → injected into <script>
 *   - Result: no source maps, no tree-shaking, no linting on client code
 *
 * Phase 1 (this script): Bridge approach
 *   - getCockpitJS() assembles the full IIFE as it does today
 *   - esbuild processes it (minify + source map generation)
 *   - Output: dist/client.js + dist/client.js.map
 *   - Source maps in DEV mode point back to assembled code
 *   - Minification catches dead code patterns at build time
 *
 * Phase 2 (future):
 *   - Convert each getXxxCode() module to a real ES module
 *   - esbuild bundles src/client/entry.mjs directly
 *   - Source maps map to original module files
 *   - Tree-shaking removes dead code automatically
 *   - See src/client/MIGRATION.md for the module conversion plan
 *
 * Usage:
 *   node scripts/build-client.mjs           → production build (minified)
 *   node scripts/build-client.mjs --dev     → dev build (readable + source maps)
 *   node scripts/build-client.mjs --analyze → print bundle analysis
 * ══════════════════════════════════════════════════════════════════════
 */

import { build, transform } from 'esbuild';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist', 'client');

const isDev = process.argv.includes('--dev');
const isAnalyze = process.argv.includes('--analyze');

// ── Step 1: Assemble the bundle string from current module system ─────────────
console.log('⏳  Assembling client bundle from modules...');

// Dynamic import to get the current assembled JS
const { getCockpitJS } = await import('../src/visualization/cockpit/cockpit-scripts.mjs');
const rawBundle = getCockpitJS();

console.log(`   Raw bundle: ${(rawBundle.length / 1024).toFixed(1)} KB (${rawBundle.split('\n').length} lines)`);

// ── Step 2: Process with esbuild ──────────────────────────────────────────────
console.log(`⏳  esbuild processing (${isDev ? 'dev' : 'production'} mode)...`);

const result = await transform(rawBundle, {
  loader: 'js',
  // In dev: readable + inline source map; in prod: minified + external source map
  minify: !isDev,
  minifyWhitespace: !isDev,
  minifyIdentifiers: false, // keep readable names even in prod (easier debugging)
  minifySyntax: !isDev,
  sourcemap: isDev ? 'inline' : 'external',
  sourcefile: 'cockpit-assembled.js', // virtual filename for source map
  target: ['es2020', 'chrome80', 'firefox75', 'safari13'],
  define: {
    // Allow esbuild to remove dev-only code blocks if any
    'process.env.NODE_ENV': isDev ? '"development"' : '"production"',
  },
  legalComments: 'none',
  charset: 'utf8',
});

if (result.warnings.length > 0) {
  console.warn('\n⚠️  esbuild warnings:');
  result.warnings.forEach(w => console.warn(`   ${w.location?.file}:${w.location?.line} — ${w.text}`));
}

// ── Step 3: Write output ──────────────────────────────────────────────────────
mkdirSync(DIST, { recursive: true });

const outPath = resolve(DIST, 'cockpit.js');
const mapPath = resolve(DIST, 'cockpit.js.map');

let finalCode = result.code;

if (!isDev && result.map) {
  // Append source map reference in production
  writeFileSync(mapPath, result.map);
  finalCode += `\n//# sourceMappingURL=cockpit.js.map`;
  console.log(`   Source map: ${(result.map.length / 1024).toFixed(1)} KB → dist/client/cockpit.js.map`);
}

writeFileSync(outPath, finalCode, 'utf8');

const ratio = ((1 - finalCode.length / rawBundle.length) * 100).toFixed(1);
console.log(`✅  Build complete:`);
console.log(`   Output:      dist/client/cockpit.js`);
console.log(`   Before:      ${(rawBundle.length / 1024).toFixed(1)} KB`);
console.log(`   After:       ${(finalCode.length / 1024).toFixed(1)} KB`);
console.log(`   Reduction:   ${ratio}%`);
console.log(`   Mode:        ${isDev ? 'development (readable + inline source map)' : 'production (minified + external map)'}`);

// ── Step 4: Analyze (optional) ────────────────────────────────────────────────
if (isAnalyze) {
  console.log('\n📊  Bundle analysis (module sizes):');
  const modules = [
    'theme', 'ui', 'api', 'keyboard', 'navigation', 'actions',
    'progressive-loading', 'explore-charts', 'pagespeed',
    'period-toggle', 'ai', 'export', 'content-crawl',
    'lifecycle', 'full-list', 'progress-notes', 'impact-checkin', 'freshness-poll'
  ];

  // Import each module and measure its contribution
  const { getThemeCode } = await import('../src/visualization/cockpit/modules/theme.mjs');
  const { getUICode } = await import('../src/visualization/cockpit/modules/ui.mjs');
  const { getExploreChartsCode } = await import('../src/visualization/cockpit/modules/explore-charts.mjs');
  const { getPeriodToggleCode } = await import('../src/visualization/cockpit/modules/period-toggle.mjs');
  const { getAICode } = await import('../src/visualization/cockpit/modules/ai.mjs');

  const measured = [
    ['theme', getThemeCode()],
    ['ui', getUICode()],
    ['explore-charts', getExploreChartsCode()],
    ['period-toggle', getPeriodToggleCode()],
    ['ai', getAICode()],
  ];

  measured.forEach(([name, code]) => {
    const pct = ((code.length / rawBundle.length) * 100).toFixed(1);
    console.log(`   ${name.padEnd(20)} ${(code.length / 1024).toFixed(1).padStart(6)} KB  (${pct}%)`);
  });

  const knownTotal = measured.reduce((sum, [, c]) => sum + c.length, 0);
  const otherKB = ((rawBundle.length - knownTotal) / 1024).toFixed(1);
  console.log(`   ${'other modules'.padEnd(20)} ${otherKB.padStart(6)} KB`);
  console.log(`   ${'TOTAL'.padEnd(20)} ${(rawBundle.length / 1024).toFixed(1).padStart(6)} KB`);
}

console.log('\n💡  Next step (Phase 2): Convert getXxxCode() modules to real ESM.');
console.log('    See src/client/MIGRATION.md for the conversion plan.\n');

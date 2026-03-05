/**
 * generate-brand-assets.mjs
 *
 * Converts SVG brand assets to PNG at required sizes using @resvg/resvg-js.
 * Run from shopify-app/ root: node scripts/generate-brand-assets.mjs
 *
 * Output sizes:
 *   logo-1200x1200.png  — Shopify App Store icon (required)
 *   logo-512x512.png    — General use
 *   logo-256x256.png    — General use
 *   logo-192x192.png    — PWA / favicon
 *   favicon-32x32.png   — Browser favicon
 */

import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ASSET_IN = join(ROOT, 'assets', 'brand');
const ASSET_OUT = join(ROOT, 'assets', 'brand', 'png');

// Ensure output directory exists
mkdirSync(ASSET_OUT, { recursive: true });

// ── Helper ──────────────────────────────────────────────────────────────────

function renderSvgToPng(svgPath, outputPath, width, height) {
  const svgContent = readFileSync(svgPath, 'utf-8');

  const resvg = new Resvg(svgContent, {
    fitTo: {
      mode: 'width',
      value: width,
    },
    font: {
      // Use system fonts. Falls back to embedded text-as-path if unavailable.
      loadSystemFonts: true,
    },
  });

  const pngData = resvg.render();
  const pngBuffer = pngData.asPng();
  writeFileSync(outputPath, pngBuffer);

  const actualW = pngData.width;
  const actualH = pngData.height;
  console.log(`  ✅  ${outputPath.replace(ROOT, '.')}  (${actualW}×${actualH})`);
}

// ── Asset definitions ────────────────────────────────────────────────────────

const ICON_SVG = join(ASSET_IN, 'logo-icon.svg');

const ICON_SIZES = [
  { name: 'logo-1200x1200.png', width: 1200 }, // App Store required
  { name: 'logo-512x512.png',   width: 512  },
  { name: 'logo-256x256.png',   width: 256  },
  { name: 'logo-192x192.png',   width: 192  },
  { name: 'favicon-32x32.png',  width: 32   },
];

// App Store screenshots — 1280×800 (Shopify requirement)
const SCREENSHOTS = [
  { svg: 'screenshot-01-dashboard.svg',        name: 'screenshot-01-dashboard.png',        width: 1280 },
  { svg: 'screenshot-02-ai-recommendations.svg', name: 'screenshot-02-ai-recommendations.png', width: 1280 },
  { svg: 'screenshot-03-gsc-integration.svg',  name: 'screenshot-03-gsc-integration.png',  width: 1280 },
];

// ── Run ──────────────────────────────────────────────────────────────────────

console.log('\n🎨  Generating brand assets from SVG…\n');

let success = 0;
let fail = 0;

// Icons
console.log('  — App icons —');
for (const { name, width } of ICON_SIZES) {
  const outPath = join(ASSET_OUT, name);
  try {
    renderSvgToPng(ICON_SVG, outPath, width, width);
    success++;
  } catch (err) {
    console.error(`  ❌  Failed to generate ${name}: ${err.message}`);
    fail++;
  }
}

// Screenshots
console.log('\n  — App Store screenshots (1280×800) —');
for (const { svg, name, width } of SCREENSHOTS) {
  const svgPath = join(ASSET_IN, svg);
  const outPath = join(ASSET_OUT, name);
  try {
    renderSvgToPng(svgPath, outPath, width, 800);
    success++;
  } catch (err) {
    console.error(`  ❌  Failed to generate ${name}: ${err.message}`);
    fail++;
  }
}

console.log(`\n🏁  Done — ${success} generated, ${fail} failed.\n`);

if (success > 0) {
  console.log('📦  Files ready for Shopify App Store submission:');
  console.log(`    App Store icon:   assets/brand/png/logo-1200x1200.png`);
  console.log(`    Screenshots (3):  assets/brand/png/screenshot-0*.png`);
  console.log(`    All files:        assets/brand/png/\n`);
}

/**
 * Generate the Open Graph / Twitter preview images the pages already reference.
 *
 * 40+ pages declared og:image: https://clodo.dev/og-image.png and the file had
 * never existed, so every share of clodo.dev rendered without a preview while
 * "Page Preview" crawlers hit the zone ~268 times a day.
 *
 * Run manually after changing the brand or adding a variant:
 *   npm run images:og
 *
 * The PNGs are committed. Do NOT wire this into the build: text is rasterised
 * with whatever fonts the host has, and CI's font set differs from a developer
 * machine's, so a build-time regeneration would silently change the artwork.
 */

import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const W = 1200, H = 630;
const BLUE = '#2563eb', AMBER = '#fbbf24', INK = '#0b1220', MUTED = '#94a3b8';
const FONTS = "Segoe UI, Inter, Helvetica Neue, Arial, DejaVu Sans, Liberation Sans, sans-serif";

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The favicon mark, scaled up and placed at (x, y) with the given side length. */
function mark(x, y, size) {
  const s = size / 32;
  return `<g transform="translate(${x} ${y}) scale(${s})">
      <rect width="32" height="32" rx="4" fill="${BLUE}"/>
      <path d="M8 12h16v2H8v-2zm0 4h12v2H8v-2zm0 4h16v2H8v-2z" fill="white"/>
      <circle cx="24" cy="8" r="3" fill="${AMBER}"/>
    </g>`;
}

function card({ kicker, title, subtitle }) {
  const lines = title.split('\n');
  const titleSpans = lines
    .map((l, i) => `<tspan x="80" dy="${i === 0 ? 0 : 84}">${esc(l)}</tspan>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0b1220"/>
        <stop offset="100%" stop-color="#15213a"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <rect x="0" y="0" width="${W}" height="8" fill="${BLUE}"/>
    <rect x="0" y="8" width="${W}" height="2" fill="${AMBER}" opacity="0.5"/>
    ${mark(80, 72, 64)}
    <text x="164" y="118" font-family="${FONTS}" font-size="30" font-weight="700" fill="#ffffff">Clodo Framework</text>
    <text x="80" y="236" font-family="${FONTS}" font-size="22" font-weight="600" fill="${AMBER}" letter-spacing="3">${esc(kicker.toUpperCase())}</text>
    <text y="316" font-family="${FONTS}" font-size="72" font-weight="800" fill="#ffffff">${titleSpans}</text>
    <text x="80" y="${316 + (lines.length - 1) * 84 + 76}" font-family="${FONTS}" font-size="30" fill="${MUTED}">${esc(subtitle)}</text>
    <text x="80" y="${H - 56}" font-family="${FONTS}" font-size="26" font-weight="600" fill="${BLUE}">clodo.dev</text>
  </svg>`;
}

const targets = [
  { file: 'public/og-image.png', kicker: 'Cloudflare Workers + D1', title: 'Ship services\non the edge', subtitle: 'Enterprise orchestration for Cloudflare Workers' },
  { file: 'public/og-image-pricing.png', kicker: 'Pricing', title: 'Simple, usage\nbased pricing', subtitle: 'Start free. Scale when your traffic does.' },
  { file: 'public/og-image-calculator.png', kicker: 'ROI Calculator', title: 'What the edge\nactually saves', subtitle: 'Compare your stack against Workers + D1' },
  { file: 'public/og-image-workers-guide.png', kicker: 'Guide', title: 'Cloudflare\nWorkers guide', subtitle: 'From first deploy to production patterns' },
  { file: 'public/images/og-product.png', kicker: 'Product', title: 'The Clodo\nFramework', subtitle: 'Generate, deploy and operate Workers services' },
  { file: 'public/images/v8-isolates-guide.jpg', kicker: 'Deep Dive', title: 'V8 isolates,\nend to end', subtitle: 'Why Workers start in under a millisecond' },
];

for (const t of targets) {
  mkdirSync(dirname(t.file), { recursive: true });
  const svg = Buffer.from(card(t));
  const pipeline = sharp(svg, { density: 144 }).resize(W, H, { fit: 'cover' });
  const buf = t.file.endsWith('.jpg')
    ? await pipeline.jpeg({ quality: 88, progressive: true }).toBuffer()
    : await pipeline.png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(t.file, buf);
  console.log(`  wrote ${t.file} (${(buf.length / 1024).toFixed(0)} KB)`);
}

// favicon.ico: a 32x32 PNG wrapped in a single-entry ICO container.
const png32 = await sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
     <rect width="32" height="32" rx="4" fill="${BLUE}"/>
     <path d="M8 12h16v2H8v-2zm0 4h12v2H8v-2zm0 4h16v2H8v-2z" fill="white"/>
     <circle cx="24" cy="8" r="3" fill="${AMBER}"/>
   </svg>`), { density: 384 }).resize(32, 32).png().toBuffer();
const ico = Buffer.alloc(22 + png32.length);
ico.writeUInt16LE(0, 0); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4);   // reserved, type=icon, count=1
ico.writeUInt8(32, 6); ico.writeUInt8(32, 7);                                 // 32x32
ico.writeUInt8(0, 8); ico.writeUInt8(0, 9);
ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12);                          // planes, bpp
ico.writeUInt32LE(png32.length, 14); ico.writeUInt32LE(22, 18);               // size, offset
png32.copy(ico, 22);
writeFileSync('public/favicon.ico', ico);
console.log(`  wrote public/favicon.ico (${(ico.length / 1024).toFixed(1)} KB)`);

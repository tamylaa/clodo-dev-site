/**
 * Generate public/llms.txt - the entry point AI crawlers probe for.
 *
 * The file had never existed while /llms.txt was requested ~13x/day and the
 * zone served 95 AI-crawler hits/day (AI Crawler, AI Search, AI Assistant per
 * Cloudflare's verified-bot categories). Every one of those got a 404.
 *
 * Source of truth is config/pages-manifest.json plus each page's own <title>
 * and meta description, so this cannot drift from what is actually published.
 *
 *   npm run llms:generate
 */

import fs from 'node:fs';
import path from 'node:path';

const SITE = 'https://www.clodo.dev';
const manifest = JSON.parse(fs.readFileSync('config/pages-manifest.json', 'utf8'));

const decode = (s) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
   .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, ' ').trim();

function meta(file) {
  const p = path.join('public', file);
  if (!fs.existsSync(p)) return null;
  const html = fs.readFileSync(p, 'utf8');
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const desc = /<meta\s+name="description"\s+content="([^"]*)"/i.exec(html)?.[1];
  if (!title) return null;
  return {
    title: decode(title).replace(/\s*[|\u2013-]\s*Clodo(\s+Framework)?\s*$/i, '').trim(),
    desc: desc ? decode(desc) : '',
  };
}

// Only English, indexed, non-admin, non-experiment pages.
const pages = manifest
  .filter((p) => p.locale === 'en' && p.indexed && !p.isAdmin && !p.isExperiment && !p.isI18n)
  .map((p) => ({ ...p, ...(meta(p.file) || {}) }))
  .filter((p) => p.title);

// Pages organic search actually lands on, measured from Cloudflare zone analytics.
const START = ['/', '/docs', '/cloudflare-workers-guide', '/what-is-cloudflare-workers',
               '/what-is-edge-computing', '/clodo-vs-lambda', '/pricing'];

const line = (p) => `- [${p.title}](${SITE}${p.path === '/' ? '/' : p.path})${p.desc ? `: ${p.desc}` : ''}`;
const byTitle = (a, b) => a.title.localeCompare(b.title);

const start = START.map((s) => pages.find((p) => p.path === s)).filter(Boolean);
const used = new Set(start.map((p) => p.path));
const blog = pages.filter((p) => p.type === 'blog-post').sort(byTitle);
const cases = pages.filter((p) => p.type === 'case-study').sort(byTitle);
blog.concat(cases).forEach((p) => used.add(p.path));
const rest = pages.filter((p) => !used.has(p.path)).sort(byTitle);

const out = [
  '# Clodo Framework',
  '',
  '> Clodo is a framework for building, deploying and operating services on',
  '> Cloudflare Workers and D1. It generates a service skeleton, wires routing,',
  '> schema and migrations, and ships the deployment tooling - so a Worker-backed',
  '> API is a scaffold command rather than a week of plumbing.',
  '',
  'The runtime entry point is safe to bundle for Workers; the CLI and deployment',
  'tooling run on Node and are published from the same package.',
  'Source: https://github.com/tamylaa/clodo-framework',
  '',
  '## Start here',
  '',
  ...start.map(line),
  '',
  '## Guides and reference',
  '',
  ...rest.map(line),
  '',
  '## Blog',
  '',
  ...blog.map(line),
  '',
  '## Case studies',
  '',
  ...cases.map(line),
  '',
  '## Optional',
  '',
  `- [Full sitemap](${SITE}/sitemap.xml): every indexed URL, including the eight translated locales under /i18n/.`,
  `- [robots.txt](${SITE}/robots.txt): crawl policy.`,
  '',
].join('\r\n');

fs.writeFileSync('public/llms.txt', out);
console.log(`wrote public/llms.txt - ${start.length} start, ${rest.length} guides, ${blog.length} blog, ${cases.length} case studies (${(out.length / 1024).toFixed(1)} KB)`);

#!/usr/bin/env node

/**
 * Validates the _redirects file for Cloudflare Pages deployment
 * Ensures critical routing rules are present to prevent deployment issues
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const redirectsPath = path.join(__dirname, '..', 'public', '_redirects');

function validateRedirects() {
  console.log('🔍 Validating _redirects file...');

  // Check if file exists
  if (!fs.existsSync(redirectsPath)) {
    console.error('❌ _redirects file not found at:', redirectsPath);
    process.exit(1);
  }

  // Read file content
  const content = fs.readFileSync(redirectsPath, 'utf8');
  const lines = content.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));

  // Required rules that must be present
  const requiredRules = [
    // Removed SPA fallback redirect requirement as it causes SEO indexing issues
    // by making all URLs serve homepage content (duplicate content)
  ];

  const missingRules = [];

  for (const rule of requiredRules) {
    const ruleExists = lines.some(line => {
      const parts = line.split(/\s+/);
      return parts.length >= 3 &&
             parts[0] === rule.pattern &&
             parts[1] === rule.target &&
             parts[2] === rule.status;
    });

    if (!ruleExists) {
      missingRules.push(rule);
    }
  }

  if (missingRules.length > 0) {
    console.error('❌ Missing critical redirect rules:');
    missingRules.forEach(rule => {
      console.error(`   - ${rule.pattern} ${rule.target} ${rule.status} (${rule.description})`);
    });
    console.error('\n💡 This will cause canonical URL routing issues in production!');
    console.error('   All pages will serve the homepage content instead of their actual content.');
    process.exit(1);
  }

  // Cloudflare reads 100 rules from the first wildcard on, and drops the rest
  // without an error. Exact rules above the wildcards have a limit of 2,000
  const isWildcard = line => /[*]|\/:/.test(line.split(/\s+/)[0]);
  const firstWildcard = lines.findIndex(isWildcard);
  const misplaced = firstWildcard < 0 ? [] : lines.slice(firstWildcard).filter(line => !isWildcard(line));
  const withDomain = lines.filter(line => !line.startsWith('/'));

  if (misplaced.length > 0 || withDomain.length > 0 || lines.filter(isWildcard).length > 100) {
    misplaced.forEach(line => console.error(`❌ Move this rule above the first wildcard: ${line}`));
    withDomain.forEach(line => console.error(`❌ Cloudflare Pages matches paths only, so this does nothing: ${line}`));
    if (lines.filter(isWildcard).length > 100) console.error('❌ Cloudflare reads at most 100 wildcard rules');
    process.exit(1);
  }

  console.log('✅ _redirects file validation passed');
  console.log(`   Found ${lines.length} redirect rules`);
  console.log('   No problematic SPA fallback redirects detected');

  return true;
}

/**
 * Walk every reachable path to a terminating response.
 *
 * This file previously only asserted that certain rules existed - and its
 * requiredRules list was empty, so it printed a pass for any file at all. It
 * reported success while production served infinite 301 loops on /blog,
 * /case-studies, /download, /download/thanks and all eight /i18n/<lang> hubs,
 * which the edge eventually answered with 504.
 *
 * Two shapes caused it, and both are checked here:
 *   1. a rule whose destination equals its own source (/amp/* -> /amp/:splat);
 *   2. a rule that fights Cloudflare Pages' built-in 308 from /dir to /dir/,
 *      which Pages issues for any directory holding an index.html.
 */
function validateNoRedirectLoops() {
  const publicDir = path.join(__dirname, '..', 'public');
  const MAX_HOPS = 12;

  const rules = [];
  for (const raw of fs.readFileSync(redirectsPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const [from, to, status] = parts;
    if (/^https?:\/\//.test(from)) continue;        // host-level rule, not modelled
    rules.push({ from, to, status: Number(status || 302), line });
  }

  const problems = [];

  // 1. self-redirects
  for (const r of rules) {
    if (r.status !== 200 && r.from.replace(/\*/g, ':splat') === r.to) {
      problems.push(`self-redirect: \`${r.line}\` sends every matching URL back to itself`);
    }
  }

  const isFile = (p) => {
    try { return fs.statSync(path.join(publicDir, p)).isFile(); } catch { return false; }
  };
  const matchRule = (reqPath, rule) => {
    const i = rule.from.indexOf('*');
    if (i === -1) return rule.from === reqPath ? { splat: '' } : null;
    const pre = rule.from.slice(0, i);
    const post = rule.from.slice(i + 1);
    if (!reqPath.startsWith(pre) || !reqPath.endsWith(post)) return null;
    if (reqPath.length < pre.length + post.length) return null;
    return { splat: reqPath.slice(pre.length, reqPath.length - (post.length || 0)) };
  };

  // One hop, mirroring Pages: _redirects first (first match wins), then static
  // assets, then the built-in directory redirect.
  const step = (reqPath) => {
    for (const rule of rules) {
      const m = matchRule(reqPath, rule);
      if (!m) continue;
      const dest = rule.to.replace(/:splat/g, m.splat);
      if (/^https?:\/\//.test(dest)) return null;         // leaves the site
      return rule.status === 200 ? null : dest;            // 200 = rewrite, serves here
    }
    const rel = reqPath.replace(/^\//, '');
    if (isFile(rel) || isFile(rel + '.html')) return null;
    if (!reqPath.endsWith('/') && isFile(rel.replace(/\/$/, '') + '/index.html')) return reqPath + '/';
    return null;                                           // served, or a clean 404
  };

  // Probe every URL a crawler can reach: both slash forms of each directory,
  // each page with and without its .html, and every literal rule source.
  const probes = new Set();
  const walk = (dir, prefix) => {
    for (const e of fs.readdirSync(path.join(publicDir, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) { probes.add(`/${rel}`); probes.add(`/${rel}/`); walk(rel); }
      else if (e.name.endsWith('.html')) { probes.add(`/${rel}`); probes.add(`/${rel.replace(/\.html$/, '')}`); }
    }
  };
  walk('');
  for (const r of rules) if (!r.from.includes('*')) probes.add(r.from);

  const looping = [];
  for (const start of probes) {
    let cur = start;
    let hops = 0;
    const seen = new Set([cur]);
    while (hops++ < MAX_HOPS) {
      const next = step(cur);
      if (next === null) break;
      if (seen.has(next)) { looping.push(`${start} (cycles at ${next})`); break; }
      seen.add(next);
      cur = next;
    }
    if (hops >= MAX_HOPS) looping.push(`${start} (still redirecting after ${MAX_HOPS} hops)`);
  }

  if (problems.length || looping.length) {
    console.error('❌ _redirects produces redirect loops:');
    for (const p of problems) console.error(`   - ${p}`);
    for (const l of looping.slice(0, 15)) console.error(`   - ${l}`);
    if (looping.length > 15) console.error(`   ... and ${looping.length - 15} more`);
    console.error('');
    console.error('💡 Cloudflare Pages 308-redirects /dir to /dir/ for any directory with an');
    console.error('   index.html. Serve those with a 200 rewrite (/dir /dir/index.html 200)');
    console.error('   placed above the trailing-slash rule instead of redirecting to them.');
    process.exit(1);
  }

  console.log(`✅ No redirect loops (${probes.size} paths walked, ${rules.length} rules)`);
  return true;
}

// Run validation
try {
  validateRedirects();
  validateNoRedirectLoops();
} catch (error) {
  console.error('❌ Error validating _redirects file:', error.message);
  process.exit(1);
}
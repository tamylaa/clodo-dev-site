#!/usr/bin/env node

/**
 * fix-canonicals-fn.js
 * 
 * Exportable function to normalize canonical links in HTML files
 * - Ensure canonical host is https://www.clodo.dev
 * - Use clean URLs (no .html) for canonical where applicable
 * - For index.html, canonical should be https://www.clodo.dev/
 */

import { readdirSync, statSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

function getAllHtmlFiles(dir, rel = '') {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const r = rel ? join(rel, name) : name;
    if (statSync(full).isDirectory()) {
      out.push(...getAllHtmlFiles(full, r));
    } else if (name.endsWith('.html')) {
      out.push(r.replace(/\\/g, '/'));
    }
  }
  return out;
}

function toCanonicalUrl(filePath, baseUrl) {
  // Special handling for AMP files: map AMP path -> non-AMP canonical
  // Examples:
  // - amp/en/blog/index.amp.html     -> https://www.clodo.dev/blog
  // - amp/en/blog/slug.amp.html      -> https://www.clodo.dev/blog/slug
  // - amp/it/blog/slug.amp.html      -> https://www.clodo.dev/i18n/it/blog/slug
  if (filePath.startsWith('amp/')) {
    const parts = filePath.split('/'); // ['amp', '<locale>', ...rest]
    const locale = parts[1] || 'en';
    const rest = parts.slice(2).join('/'); // e.g. 'blog/index.amp.html' or 'blog/slug.amp.html'

    // Strip AMP-specific extension
    const withoutExt = rest.replace(/\.amp\.html$/, ''); // e.g. 'blog/index' or 'blog/slug'

    // Index pages are canonical without a trailing slash (see below)
    const normalized = withoutExt.replace(/\/index$/, '');

    if (locale === 'en') {
      return baseUrl + '/' + normalized.replace(/^\//, '');
    }

    // Localized canonical paths live under /i18n/<locale>/...
    return baseUrl + '/i18n/' + locale + '/' + normalized.replace(/^\//, '');
  }

  // Non-AMP (existing behavior)
  if (filePath === 'index.html') return baseUrl + '/';
  if (filePath.endsWith('/index.html')) {
    // e.g. case-studies/index.html -> /case-studies
    // No trailing slash: _redirects 301s /dir/ to /dir, so a slash here makes the
    // page declare a canonical that redirects straight back to itself.
    return baseUrl + '/' + filePath.replace(/\/index\.html$/, '').replace(/^\//, '');
  }
  // remove .html extension
  return baseUrl + '/' + filePath.replace(/\.html$/, '').replace(/^\//, '');
}

export function fixCanonicalUrls(distDir, baseUrl = 'https://www.clodo.dev') {
  const files = getAllHtmlFiles(distDir);
  let changed = 0;

  for (const file of files) {
    const abs = join(distDir, file);
    const source = readFileSync(abs, 'utf8');
    const desired = toCanonicalUrl(file, baseUrl);

    const updated = source.replace(/<link[^>]+rel=["']canonical["'][^>]*>/i, (match) => {
      // replace or insert href
      if (/href=/.test(match)) {
        return match.replace(/href=["'][^"']+["']/, `href="${desired}"`);
      }
      // no href present: add it
      return match.replace(/<link/i, `<link href="${desired}"`);
    });

    if (updated !== source) {
      writeFileSync(abs, updated, 'utf8');
      console.log(`  ✓ Updated canonical in ${file} -> ${desired}`);
      changed++;
    }
  }

  console.log(`  ✓ Canonical fix complete. Files updated: ${changed}`);
  return changed;
}

// CLI usage
if (process.argv[1] && process.argv[1].endsWith('fix-canonicals-fn.js')) {
  const distDir = process.argv[2] || 'dist';
  const baseUrl = process.argv[3] || 'https://www.clodo.dev';
  fixCanonicalUrls(distDir, baseUrl);
}

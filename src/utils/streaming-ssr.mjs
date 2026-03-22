/**
 * Streaming SSR Helper — Progressive HTML delivery for Cloudflare Workers.
 *
 * Instead of buffering the full HTML string before responding, this module
 * lets you stream sections (head, shell, content, script, close) as they
 * become ready. The browser can start parsing <head> and fetching CSS/JS
 * while the server is still computing data-heavy view sections.
 *
 * Benefits:
 *   - TTFB drops from "wait for full render" to "first chunk ready"
 *   - Browser begins CSS/JS downloads while dynamic content renders
 *   - Works within Cloudflare Workers request/response model
 *
 * Usage:
 *   import { streamHTML } from '../utils/streaming-ssr.mjs';
 *
 *   return streamHTML(async function* (ctx) {
 *     yield headChunk(title, cssHash, jsHash);
 *     yield '<body>';
 *     yield buildHeader(data);
 *     yield await buildPulseView(data);
 *     yield await buildActionView(data);
 *     yield scriptChunk(jsonData, jsHash);
 *     yield '</body></html>';
 *   }, { status: 200, headers: { ... } });
 *
 * @module utils/streaming-ssr
 */

// ── Encoder (reusable across requests) ──────────────────────────────────

const encoder = new TextEncoder();

/**
 * Create a streaming HTML Response from an async generator of string chunks.
 *
 * @param {AsyncGeneratorFunction} generatorFn
 *   Async generator yielding HTML string chunks.
 * @param {object} [options]
 * @param {number} [options.status=200]
 * @param {Record<string, string>} [options.headers]
 * @returns {Response}
 */
export function streamHTML(generatorFn, { status = 200, headers = {} } = {}) {
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        // Create the generator lazily on first pull
        if (!this._gen) {this._gen = generatorFn();}
        const { value, done } = await this._gen.next();
        if (done) {
          controller.close();
        } else if (value != null) {
          controller.enqueue(encoder.encode(String(value)));
        }
      } catch (err) {
        // Inject error comment so the browser can surface it
        const errorChunk = `<!-- SSR_ERROR: ${String(err.message || err).replace(/-->/g, '—>')} -->`;
        controller.enqueue(encoder.encode(errorChunk));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Transfer-Encoding': 'chunked',
      ...headers,
    },
  });
}

// ── Pre-built Chunk Helpers ─────────────────────────────────────────────

/**
 * Generate the <head> chunk with resource hints.
 * Browser can begin downloading CSS/JS immediately.
 */
export function headChunk(title, cssHash, jsHash, { lang = 'en', extraHead = '' } = {}) {
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHTML(title)}</title>
  <link rel="stylesheet" href="/cockpit.css?v=${cssHash}">
  <link rel="preload" href="/cockpit.js?v=${jsHash}" as="script">
  ${extraHead}
</head>`;
}

/**
 * Generate the closing script chunk that injects data + deferred JS.
 */
export function scriptChunk(jsonData, jsHash) {
  return `
<script>window.__cockpitData = ${jsonData};</script>
<script src="/cockpit.js?v=${jsHash}" defer></script>`;
}

/**
 * Wrap a content section with a flush-hint comment boundary.
 * Useful for debugging which chunk each section belongs to.
 */
export function sectionChunk(name, html) {
  return `\n<!-- chunk:${name} -->\n${html}`;
}

// ── Utility ─────────────────────────────────────────────────────────────

function escHTML(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

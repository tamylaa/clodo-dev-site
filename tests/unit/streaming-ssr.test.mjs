import { describe, it, expect } from 'vitest';
import {
  streamHTML,
  headChunk,
  scriptChunk,
  sectionChunk,
} from '../../src/utils/streaming-ssr.mjs';

async function collectStream(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    result += decoder.decode(value, { stream: true });
  }
  return result;
}

describe('streaming-ssr.mjs', () => {
  describe('streamHTML', () => {
    it('creates a streaming Response', () => {
      const resp = streamHTML(async function* () {
        yield '<html>';
        yield '</html>';
      });
      expect(resp).toBeInstanceOf(Response);
      expect(resp.status).toBe(200);
      expect(resp.headers.get('Content-Type')).toContain('text/html');
    });

    it('streams chunks in order', async () => {
      const resp = streamHTML(async function* () {
        yield 'A';
        yield 'B';
        yield 'C';
      });
      const html = await collectStream(resp);
      expect(html).toBe('ABC');
    });

    it('accepts custom status code', () => {
      const resp = streamHTML(async function* () { yield ''; }, { status: 404 });
      expect(resp.status).toBe(404);
    });

    it('accepts custom headers', () => {
      const resp = streamHTML(async function* () { yield ''; }, {
        headers: { 'X-Custom': 'test' },
      });
      expect(resp.headers.get('X-Custom')).toBe('test');
    });

    it('handles errors gracefully by injecting HTML comment', async () => {
      const resp = streamHTML(async function* () {
        yield '<html>';
        throw new Error('render failed');
      });
      const html = await collectStream(resp);
      expect(html).toContain('<html>');
      expect(html).toContain('SSR_ERROR');
      expect(html).toContain('render failed');
    });

    it('handles yielded values correctly', async () => {
      const resp = streamHTML(async function* () {
        yield 'A';
        yield 'B';
        yield 'C';
      });
      const html = await collectStream(resp);
      expect(html).toContain('A');
      expect(html).toContain('B');
      expect(html).toContain('C');
    });
  });

  describe('headChunk', () => {
    it('generates valid HTML head', () => {
      const head = headChunk('Test Page', 'abc123', 'def456');
      expect(head).toContain('<!DOCTYPE html>');
      expect(head).toContain('<title>Test Page</title>');
      expect(head).toContain('cockpit.css?v=abc123');
      expect(head).toContain('cockpit.js?v=def456');
    });

    it('accepts lang option', () => {
      const head = headChunk('Test', 'c', 'j', { lang: 'hi' });
      expect(head).toContain('lang="hi"');
    });

    it('includes extraHead content', () => {
      const head = headChunk('Test', 'c', 'j', { extraHead: '<meta name="robots" content="noindex">' });
      expect(head).toContain('noindex');
    });

    it('escapes HTML in title', () => {
      const head = headChunk('<script>alert("xss")</script>', 'c', 'j');
      expect(head).not.toContain('<script>alert');
      expect(head).toContain('&lt;script&gt;');
    });
  });

  describe('scriptChunk', () => {
    it('injects JSON data and script tag', () => {
      const chunk = scriptChunk('{"a":1}', 'hash123');
      expect(chunk).toContain('window.__cockpitData');
      expect(chunk).toContain('{"a":1}');
      expect(chunk).toContain('cockpit.js?v=hash123');
    });
  });

  describe('sectionChunk', () => {
    it('wraps content with debug boundary comment', () => {
      const chunk = sectionChunk('pulse', '<div>content</div>');
      expect(chunk).toContain('<!-- chunk:pulse -->');
      expect(chunk).toContain('<div>content</div>');
    });
  });
});

/**
 * Contact Form & Social Handle Extraction Tests
 *
 * Tests for extractContactForms() and extractSocialHandles() functions
 * added to contact-extractor.mjs for multi-channel outreach.
 */

import { describe, it, expect } from 'vitest';
import { extractContactForms, extractSocialHandles } from '../../src/enrichment/contact-extractor.mjs';

describe('extractContactForms()', () => {
  it('detects a standard contact form with email + message fields', () => {
    const html = `
      <form action="/submit" method="POST">
        <input type="text" name="name" />
        <input type="email" name="email" />
        <textarea name="message"></textarea>
        <button type="submit">Send</button>
      </form>
    `;
    const forms = extractContactForms(html, 'https://example.com/contact');
    expect(forms).toHaveLength(1);
    expect(forms[0].type).toBe('contact');
    expect(forms[0].method).toBe('POST');
    expect(forms[0].fields).toContain('name');
    expect(forms[0].fields).toContain('email');
    expect(forms[0].fields).toContain('message');
    expect(forms[0].action).toBe('https://example.com/submit');
  });

  it('resolves relative action URLs to absolute', () => {
    const html = `
      <form action="/api/contact" method="post">
        <input name="your-name" />
        <input name="your-email" type="email" />
        <textarea name="your-message"></textarea>
      </form>
    `;
    const forms = extractContactForms(html, 'https://acme.com/about');
    expect(forms[0].action).toBe('https://acme.com/api/contact');
  });

  it('skips newsletter forms (email only, no message)', () => {
    const html = `
      <form action="/subscribe" method="POST">
        <input type="email" name="email" />
        <button>Subscribe</button>
      </form>
    `;
    const forms = extractContactForms(html, 'https://example.com');
    expect(forms).toHaveLength(0);
  });

  it('skips login forms (has password field)', () => {
    const html = `
      <form action="/login" method="POST">
        <input type="email" name="email" />
        <input type="password" name="password" />
        <button>Login</button>
      </form>
    `;
    const forms = extractContactForms(html, 'https://example.com');
    expect(forms).toHaveLength(0);
  });

  it('skips search forms', () => {
    const html = `
      <form action="/search" method="GET">
        <input type="search" name="q" />
        <button>Search</button>
      </form>
    `;
    const forms = extractContactForms(html, 'https://example.com');
    expect(forms).toHaveLength(0);
  });

  it('handles multiple forms and only returns contact ones', () => {
    const html = `
      <form action="/subscribe"><input name="email" type="email" /><button>OK</button></form>
      <form action="/search"><input name="q" type="search" /><button>Go</button></form>
      <form action="/contact" method="POST">
        <input name="name" /><input name="email" type="email" /><textarea name="body"></textarea>
      </form>
      <form action="/login"><input name="email" type="email" /><input name="password" type="password" /><button>Login</button></form>
    `;
    const forms = extractContactForms(html, 'https://example.com');
    expect(forms).toHaveLength(1);
    expect(forms[0].action).toBe('https://example.com/contact');
  });

  it('returns empty array for HTML with no forms', () => {
    const html = '<html><body><p>Hello world</p></body></html>';
    const forms = extractContactForms(html, 'https://example.com');
    expect(forms).toHaveLength(0);
  });

  it('detects forms with message-like fields (inquiry, feedback)', () => {
    const html = `
      <form action="/inquiry" method="POST">
        <input name="full-name" />
        <input name="email" type="email" />
        <textarea name="inquiry"></textarea>
      </form>
    `;
    const forms = extractContactForms(html, 'https://example.com');
    expect(forms).toHaveLength(1);
    expect(forms[0].fields).toContain('inquiry');
  });
});

describe('extractSocialHandles()', () => {
  it('extracts Twitter/X links', () => {
    const html = '<a href="https://twitter.com/acme_co">Follow us</a>';
    const handles = extractSocialHandles(html);
    expect(handles.twitter).toBe('https://twitter.com/acme_co');
  });

  it('extracts X.com links', () => {
    const html = '<a href="https://x.com/acme">X</a>';
    const handles = extractSocialHandles(html);
    expect(handles.twitter).toBe('https://x.com/acme');
  });

  it('extracts LinkedIn company page', () => {
    const html = '<a href="https://linkedin.com/company/acme-inc">LinkedIn</a>';
    const handles = extractSocialHandles(html);
    expect(handles.linkedin).toBe('https://linkedin.com/company/acme-inc');
  });

  it('extracts LinkedIn personal profile', () => {
    const html = '<a href="https://linkedin.com/in/john-doe">LinkedIn</a>';
    const handles = extractSocialHandles(html);
    expect(handles.linkedin).toBe('https://linkedin.com/in/john-doe');
  });

  it('extracts GitHub org URL', () => {
    const html = '<a href="https://github.com/acme-org">GitHub</a>';
    const handles = extractSocialHandles(html);
    expect(handles.github).toBe('https://github.com/acme-org');
  });

  it('extracts Facebook page', () => {
    const html = '<a href="https://facebook.com/acme.co">Facebook</a>';
    const handles = extractSocialHandles(html);
    expect(handles.facebook).toBe('https://facebook.com/acme.co');
  });

  it('extracts Instagram profile', () => {
    const html = '<a href="https://instagram.com/acme_co">Instagram</a>';
    const handles = extractSocialHandles(html);
    expect(handles.instagram).toBe('https://instagram.com/acme_co');
  });

  it('ignores Twitter share/intent links', () => {
    const html = '<a href="https://twitter.com/intent/tweet?text=Hello">Tweet this</a>';
    const handles = extractSocialHandles(html);
    expect(handles.twitter).toBeNull();
  });

  it('ignores Facebook sharer links', () => {
    const html = '<a href="https://facebook.com/sharer/sharer.php?u=test">Share</a>';
    const handles = extractSocialHandles(html);
    expect(handles.facebook).toBeNull();
  });

  it('ignores GitHub generic pages (pricing, features)', () => {
    const html = '<a href="https://github.com/features">Features</a>';
    const handles = extractSocialHandles(html);
    expect(handles.github).toBeNull();
  });

  it('falls back to twitter:site meta tag', () => {
    const html = '<meta name="twitter:site" content="@acme_co">';
    const handles = extractSocialHandles(html);
    expect(handles.twitter).toBe('https://x.com/acme_co');
  });

  it('returns all nulls when no social links found', () => {
    const html = '<html><body><p>No social links here</p></body></html>';
    const handles = extractSocialHandles(html);
    expect(handles.twitter).toBeNull();
    expect(handles.linkedin).toBeNull();
    expect(handles.facebook).toBeNull();
    expect(handles.github).toBeNull();
    expect(handles.instagram).toBeNull();
  });

  it('extracts multiple handles from one page', () => {
    const html = `
      <a href="https://twitter.com/acme">Twitter</a>
      <a href="https://linkedin.com/company/acme">LinkedIn</a>
      <a href="https://github.com/acme">GitHub</a>
    `;
    const handles = extractSocialHandles(html);
    expect(handles.twitter).toBe('https://twitter.com/acme');
    expect(handles.linkedin).toBe('https://linkedin.com/company/acme');
    expect(handles.github).toBe('https://github.com/acme');
  });
});

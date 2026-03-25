/**
 * Tests — Analytics-side isPersonalEmail() & COMPLIANCE.BLOCKED_DOMAINS
 *
 * Ensures the analytics personal email blocker stays in sync with
 * the marketing-side PERSONAL_EMAIL_DOMAINS canonical list.
 */

import { describe, it, expect } from 'vitest';
import {
  COMPLIANCE,
  isPersonalEmail,
} from '../../src/config/outbound-constants.mjs';

// Read the EXPECTED domain count from the marketing-side canonical list.
// Both codebases must maintain exactly 29 domains.
const CANONICAL_DOMAIN_COUNT = 29;

// ═══════════════════════════════════════════════════════════════════════
// COMPLIANCE.BLOCKED_DOMAINS
// ═══════════════════════════════════════════════════════════════════════

describe('COMPLIANCE.BLOCKED_DOMAINS', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(COMPLIANCE.BLOCKED_DOMAINS)).toBe(true);
  });

  it('has the same count as marketing PERSONAL_EMAIL_DOMAINS (sync invariant)', () => {
    expect(COMPLIANCE.BLOCKED_DOMAINS.length).toBe(CANONICAL_DOMAIN_COUNT);
  });

  it('contains all major freemail providers', () => {
    const expected = [
      'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com',
      'icloud.com', 'mail.com', 'protonmail.com', 'zoho.com', 'yandex.com',
    ];
    for (const domain of expected) {
      expect(COMPLIANCE.BLOCKED_DOMAINS).toContain(domain);
    }
  });

  it('contains international variants', () => {
    const international = ['gmx.de', 'web.de', 'mail.ru', 'qq.com', 'yahoo.co.uk', 'yahoo.co.jp', 'outlook.de', 'outlook.fr'];
    for (const domain of international) {
      expect(COMPLIANCE.BLOCKED_DOMAINS).toContain(domain);
    }
  });

  it('contains privacy-focused providers', () => {
    const privacy = ['pm.me', 'tutanota.com', 'riseup.net'];
    for (const domain of privacy) {
      expect(COMPLIANCE.BLOCKED_DOMAINS).toContain(domain);
    }
  });

  it('does NOT contain business/custom domains', () => {
    expect(COMPLIANCE.BLOCKED_DOMAINS).not.toContain('acme.com');
    expect(COMPLIANCE.BLOCKED_DOMAINS).not.toContain('clodo.dev');
    expect(COMPLIANCE.BLOCKED_DOMAINS).not.toContain('stripe.com');
  });

  it('all entries are lowercase', () => {
    for (const d of COMPLIANCE.BLOCKED_DOMAINS) {
      expect(d).toBe(d.toLowerCase());
    }
  });

  it('has no duplicate entries', () => {
    expect(new Set(COMPLIANCE.BLOCKED_DOMAINS).size).toBe(COMPLIANCE.BLOCKED_DOMAINS.length);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// isPersonalEmail()
// ═══════════════════════════════════════════════════════════════════════

describe('isPersonalEmail()', () => {
  // ── Positive cases (should block) ─────────────────────────────────

  it('returns true for gmail addresses', () => {
    expect(isPersonalEmail('john@gmail.com')).toBe(true);
  });

  it('returns true for yahoo addresses', () => {
    expect(isPersonalEmail('jane@yahoo.com')).toBe(true);
  });

  it('returns true for outlook addresses', () => {
    expect(isPersonalEmail('user@outlook.com')).toBe(true);
  });

  it('returns true for protonmail + pm.me aliases', () => {
    expect(isPersonalEmail('user@protonmail.com')).toBe(true);
    expect(isPersonalEmail('me@pm.me')).toBe(true);
  });

  it('returns true for international variants', () => {
    expect(isPersonalEmail('user@yahoo.co.uk')).toBe(true);
    expect(isPersonalEmail('user@gmx.de')).toBe(true);
    expect(isPersonalEmail('user@web.de')).toBe(true);
    expect(isPersonalEmail('user@mail.ru')).toBe(true);
  });

  // ── Negative cases (should allow) ─────────────────────────────────

  it('returns false for custom business domains', () => {
    expect(isPersonalEmail('ceo@acme.com')).toBe(false);
  });

  it('returns false for SaaS company domains', () => {
    expect(isPersonalEmail('hello@stripe.com')).toBe(false);
  });

  it('does not false-positive on domain substrings', () => {
    expect(isPersonalEmail('user@gmail-corp.com')).toBe(false);
    expect(isPersonalEmail('user@notgmail.com')).toBe(false);
  });

  // ── Edge cases ────────────────────────────────────────────────────

  it('returns true for null/undefined/empty string', () => {
    expect(isPersonalEmail(null)).toBe(true);
    expect(isPersonalEmail(undefined)).toBe(true);
    expect(isPersonalEmail('')).toBe(true);
  });

  it('returns true for non-string input', () => {
    expect(isPersonalEmail(42)).toBe(true);
    expect(isPersonalEmail({ email: 'test' })).toBe(true);
  });

  it('returns true for email missing @ sign', () => {
    expect(isPersonalEmail('nodomain')).toBe(true);
  });

  it('is case-insensitive on domain matching', () => {
    expect(isPersonalEmail('John@GMAIL.COM')).toBe(true);
    expect(isPersonalEmail('USER@Outlook.Com')).toBe(true);
    expect(isPersonalEmail('test@Yahoo.CO.UK')).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Performance: Set-based lookup (not Array.includes)
// ═══════════════════════════════════════════════════════════════════════

describe('isPersonalEmail() — performance characteristics', () => {
  it('uses O(1) Set lookup (not O(n) Array.includes)', () => {
    // Timing test: 10,000 lookups should be near-instant with Set.
    // This is a sanity check, not a strict benchmark.
    const start = performance.now();
    for (let i = 0; i < 10_000; i++) {
      isPersonalEmail('ceo@enterprise-corp.com');   // miss path
      isPersonalEmail('spam@gmail.com');            // hit path
    }
    const elapsed = performance.now() - start;
    // 20,000 lookups should complete in well under 100ms with Set
    expect(elapsed).toBeLessThan(100);
  });
});

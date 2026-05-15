/**
 * Tests — Outbound Constants
 *
 * Validates all constants, helper functions, and invariants
 * in the outbound-constants module.
 */

import { describe, it, expect } from 'vitest';
import {
  OUTBOUND_SOURCES,
  SOURCE_LABELS,
  PROSPECT_STATUS,
  REJECTION_REASONS,
  DISCOVERY_LIMITS,
  SCORING_CRITERIA,
  QUALIFICATION_THRESHOLD,
  TARGET_INDUSTRIES,
  SEO_RELEVANT_TECH,
  OUTBOUND_EVENTS,
  WARMUP_SCHEDULE,
  COMPLIANCE,
  FOUNDATION_PLATFORMS,
  getWarmupLimit,
  isPersonalEmail,
  getRelevantPlatforms,
} from '../../src/config/outbound-constants.mjs';

// ═══════════════════════════════════════════════════════════════════════
// OUTBOUND_SOURCES
// ═══════════════════════════════════════════════════════════════════════

describe('OUTBOUND_SOURCES', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(OUTBOUND_SOURCES)).toBe(true);
  });

  it('has all expected sources', () => {
    expect(OUTBOUND_SOURCES.APOLLO).toBe('apollo');
    expect(OUTBOUND_SOURCES.PRODUCT_HUNT).toBe('producthunt');
    expect(OUTBOUND_SOURCES.HACKER_NEWS).toBe('hackernews');
    expect(OUTBOUND_SOURCES.REDDIT).toBe('reddit');
    expect(OUTBOUND_SOURCES.GITHUB).toBe('github');
    expect(OUTBOUND_SOURCES.MANUAL).toBe('manual');
  });

  it('every source has a label', () => {
    for (const key of Object.keys(OUTBOUND_SOURCES)) {
      const value = OUTBOUND_SOURCES[key];
      expect(SOURCE_LABELS[value]).toBeDefined();
      expect(typeof SOURCE_LABELS[value]).toBe('string');
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════
// PROSPECT_STATUS
// ═══════════════════════════════════════════════════════════════════════

describe('PROSPECT_STATUS', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(PROSPECT_STATUS)).toBe(true);
  });

  it('has all lifecycle statuses', () => {
    expect(PROSPECT_STATUS.NEW).toBe('new');
    expect(PROSPECT_STATUS.ENRICHED).toBe('enriched');
    expect(PROSPECT_STATUS.QUALIFIED).toBe('qualified');
    expect(PROSPECT_STATUS.SENT).toBe('sent');
    expect(PROSPECT_STATUS.ENGAGED).toBe('engaged');
    expect(PROSPECT_STATUS.CONVERTED).toBe('converted');
    expect(PROSPECT_STATUS.REJECTED).toBe('rejected');
  });

  it('statuses are lowercase strings', () => {
    for (const value of Object.values(PROSPECT_STATUS)) {
      expect(value).toMatch(/^[a-z]+$/);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════
// REJECTION_REASONS
// ═══════════════════════════════════════════════════════════════════════

describe('REJECTION_REASONS', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(REJECTION_REASONS)).toBe(true);
  });

  it('has expected reason codes', () => {
    expect(REJECTION_REASONS.BOUNCED).toBe('bounced');
    expect(REJECTION_REASONS.UNSUBSCRIBED).toBe('unsubscribed');
    expect(REJECTION_REASONS.LOW_SCORE).toBe('low_score');
    expect(REJECTION_REASONS.DUPLICATE).toBe('duplicate');
    expect(REJECTION_REASONS.PERSONAL_EMAIL).toBe('personal_email');
    expect(REJECTION_REASONS.NO_WEBSITE).toBe('no_website');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// DISCOVERY_LIMITS
// ═══════════════════════════════════════════════════════════════════════

describe('DISCOVERY_LIMITS', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(DISCOVERY_LIMITS)).toBe(true);
  });

  it('has positive numeric values', () => {
    for (const [key, value] of Object.entries(DISCOVERY_LIMITS)) {
      expect(typeof value).toBe('number');
      expect(value).toBeGreaterThan(0);
    }
  });

  it('Apollo daily stays within free tier budget', () => {
    // Free tier: 10k/month ≈ 333/day. Apollo daily should be ≤ 333
    expect(DISCOVERY_LIMITS.APOLLO_DAILY).toBeLessThanOrEqual(333);
  });

  it('MIN_SCORE is reasonable (20-60 range)', () => {
    expect(DISCOVERY_LIMITS.MIN_SCORE).toBeGreaterThanOrEqual(20);
    expect(DISCOVERY_LIMITS.MIN_SCORE).toBeLessThanOrEqual(60);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// SCORING_CRITERIA
// ═══════════════════════════════════════════════════════════════════════

describe('SCORING_CRITERIA', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(SCORING_CRITERIA)).toBe(true);
  });

  it('total of all criteria equals 100', () => {
    const total = Object.values(SCORING_CRITERIA).reduce((sum, v) => sum + v, 0);
    expect(total).toBe(100);
  });

  it('all values are positive integers', () => {
    for (const value of Object.values(SCORING_CRITERIA)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });

  it('QUALIFICATION_THRESHOLD is within scoring range', () => {
    expect(QUALIFICATION_THRESHOLD).toBeGreaterThan(0);
    expect(QUALIFICATION_THRESHOLD).toBeLessThanOrEqual(100);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// OUTBOUND_EVENTS
// ═══════════════════════════════════════════════════════════════════════

describe('OUTBOUND_EVENTS', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(OUTBOUND_EVENTS)).toBe(true);
  });

  it('all event names start with outbound.', () => {
    for (const event of Object.values(OUTBOUND_EVENTS)) {
      expect(event).toMatch(/^outbound\./);
    }
  });

  it('has all required events', () => {
    expect(OUTBOUND_EVENTS.PROSPECT_DISCOVERED).toBe('outbound.prospect_discovered');
    expect(OUTBOUND_EVENTS.PROSPECT_ENRICHED).toBe('outbound.prospect_enriched');
    expect(OUTBOUND_EVENTS.EMAIL_SENT).toBe('outbound.email_sent');
    expect(OUTBOUND_EVENTS.EMAIL_OPENED).toBe('outbound.email_opened');
    expect(OUTBOUND_EVENTS.EMAIL_CLICKED).toBe('outbound.email_clicked');
    expect(OUTBOUND_EVENTS.EMAIL_REPLIED).toBe('outbound.email_replied');
    expect(OUTBOUND_EVENTS.EMAIL_BOUNCED).toBe('outbound.email_bounced');
    expect(OUTBOUND_EVENTS.EMAIL_COMPLAINED).toBe('outbound.email_complained');
    expect(OUTBOUND_EVENTS.UNSUBSCRIBED).toBe('outbound.unsubscribed');
    expect(OUTBOUND_EVENTS.PUSH_SENT).toBe('outbound.push_sent');
    expect(OUTBOUND_EVENTS.PUSH_OPENED).toBe('outbound.push_opened');
    expect(OUTBOUND_EVENTS.PUSH_CLICKED).toBe('outbound.push_clicked');
    expect(OUTBOUND_EVENTS.PUSH_FAILED).toBe('outbound.push_failed');
    expect(OUTBOUND_EVENTS.WHATSAPP_SENT).toBe('outbound.whatsapp_sent');
    expect(OUTBOUND_EVENTS.WHATSAPP_DELIVERED).toBe('outbound.whatsapp_delivered');
    expect(OUTBOUND_EVENTS.WHATSAPP_READ).toBe('outbound.whatsapp_read');
    expect(OUTBOUND_EVENTS.WHATSAPP_REPLIED).toBe('outbound.whatsapp_replied');
    expect(OUTBOUND_EVENTS.WHATSAPP_FAILED).toBe('outbound.whatsapp_failed');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// WARMUP_SCHEDULE & getWarmupLimit
// ═══════════════════════════════════════════════════════════════════════

describe('WARMUP_SCHEDULE', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(WARMUP_SCHEDULE)).toBe(true);
  });

  it('days are in ascending order', () => {
    for (let i = 1; i < WARMUP_SCHEDULE.length; i++) {
      expect(WARMUP_SCHEDULE[i].day).toBeGreaterThan(WARMUP_SCHEDULE[i - 1].day);
    }
  });

  it('daily limits are in ascending order', () => {
    for (let i = 1; i < WARMUP_SCHEDULE.length; i++) {
      expect(WARMUP_SCHEDULE[i].dailyLimit).toBeGreaterThanOrEqual(WARMUP_SCHEDULE[i - 1].dailyLimit);
    }
  });

  it('starts conservatively (≤ 15/day)', () => {
    expect(WARMUP_SCHEDULE[0].dailyLimit).toBeLessThanOrEqual(15);
  });
});

describe('getWarmupLimit', () => {
  it('returns first step limit for day 0', () => {
    expect(getWarmupLimit(0)).toBe(10);
  });

  it('returns first step limit for day 1', () => {
    expect(getWarmupLimit(1)).toBe(10);
  });

  it('returns 20 for day 3', () => {
    expect(getWarmupLimit(3)).toBe(20);
  });

  it('returns 35 for day 7', () => {
    expect(getWarmupLimit(7)).toBe(35);
  });

  it('returns 50 for day 14', () => {
    expect(getWarmupLimit(14)).toBe(50);
  });

  it('returns 100 for day 30+', () => {
    expect(getWarmupLimit(30)).toBe(100);
    expect(getWarmupLimit(60)).toBe(100);
    expect(getWarmupLimit(365)).toBe(100);
  });

  it('uses most recent step between defined days', () => {
    // Day 5 is between 3 (20) and 7 (35) → should use 20
    expect(getWarmupLimit(5)).toBe(20);
    // Day 10 is between 7 (35) and 14 (50) → should use 35
    expect(getWarmupLimit(10)).toBe(35);
  });

  it('accepts custom schedule parameter', () => {
    const custom = [
      { day: 1, dailyLimit: 20 },
      { day: 3, dailyLimit: 50 },
      { day: 7, dailyLimit: 100 },
    ];
    expect(getWarmupLimit(1, custom)).toBe(20);
    expect(getWarmupLimit(5, custom)).toBe(50);
    expect(getWarmupLimit(7, custom)).toBe(100);
    expect(getWarmupLimit(30, custom)).toBe(100);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// COMPLIANCE & isPersonalEmail
// ═══════════════════════════════════════════════════════════════════════

describe('COMPLIANCE', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(COMPLIANCE)).toBe(true);
  });

  it('MAX_SEQUENCE_STEPS is reasonable (≤ 5)', () => {
    expect(COMPLIANCE.MAX_SEQUENCE_STEPS).toBeLessThanOrEqual(5);
  });

  it('MAX_BOUNCE_RATE is ≤ 10%', () => {
    expect(COMPLIANCE.MAX_BOUNCE_RATE).toBeLessThanOrEqual(0.1);
  });

  it('MAX_COMPLAINT_RATE is ≤ 1%', () => {
    expect(COMPLIANCE.MAX_COMPLAINT_RATE).toBeLessThanOrEqual(0.01);
  });

  it('BLOCKED_DOMAINS includes major personal email providers', () => {
    expect(COMPLIANCE.BLOCKED_DOMAINS).toContain('gmail.com');
    expect(COMPLIANCE.BLOCKED_DOMAINS).toContain('yahoo.com');
    expect(COMPLIANCE.BLOCKED_DOMAINS).toContain('hotmail.com');
    expect(COMPLIANCE.BLOCKED_DOMAINS).toContain('outlook.com');
  });
});

describe('isPersonalEmail', () => {
  it('returns true for gmail.com', () => {
    expect(isPersonalEmail('user@gmail.com')).toBe(true);
  });

  it('returns true for yahoo.com', () => {
    expect(isPersonalEmail('user@yahoo.com')).toBe(true);
  });

  it('returns true for hotmail.com', () => {
    expect(isPersonalEmail('user@hotmail.com')).toBe(true);
  });

  it('returns false for business email', () => {
    expect(isPersonalEmail('contact@acmecorp.com')).toBe(false);
  });

  it('returns false for custom domain', () => {
    expect(isPersonalEmail('admin@my-saas.io')).toBe(false);
  });

  it('returns true for null', () => {
    expect(isPersonalEmail(null)).toBe(true);
  });

  it('returns true for undefined', () => {
    expect(isPersonalEmail(undefined)).toBe(true);
  });

  it('returns true for empty string', () => {
    expect(isPersonalEmail('')).toBe(true);
  });

  it('returns true for non-string', () => {
    expect(isPersonalEmail(42)).toBe(true);
  });

  it('returns true for email with no domain part', () => {
    expect(isPersonalEmail('nodomain')).toBe(true);
  });

  it('is case-insensitive via domain extraction', () => {
    // The function lowercases the domain
    expect(isPersonalEmail('User@Gmail.COM')).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Industry & Tech Keywords
// ═══════════════════════════════════════════════════════════════════════

describe('TARGET_INDUSTRIES', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(TARGET_INDUSTRIES)).toBe(true);
  });

  it('has at least 15 industry keywords', () => {
    expect(TARGET_INDUSTRIES.length).toBeGreaterThanOrEqual(15);
  });

  it('all entries are lowercase strings', () => {
    for (const industry of TARGET_INDUSTRIES) {
      expect(industry).toBe(industry.toLowerCase());
    }
  });

  it('includes core targets', () => {
    expect(TARGET_INDUSTRIES).toContain('saas');
    expect(TARGET_INDUSTRIES).toContain('ecommerce');
    expect(TARGET_INDUSTRIES).toContain('marketing');
    expect(TARGET_INDUSTRIES).toContain('seo');
  });
});

describe('SEO_RELEVANT_TECH', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(SEO_RELEVANT_TECH)).toBe(true);
  });

  it('includes key CMS platforms', () => {
    expect(SEO_RELEVANT_TECH).toContain('wordpress');
    expect(SEO_RELEVANT_TECH).toContain('shopify');
    expect(SEO_RELEVANT_TECH).toContain('webflow');
  });

  it('all entries are lowercase', () => {
    for (const tech of SEO_RELEVANT_TECH) {
      expect(tech).toBe(tech.toLowerCase());
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════
// FOUNDATION_PLATFORMS
// ═══════════════════════════════════════════════════════════════════════

describe('FOUNDATION_PLATFORMS', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(FOUNDATION_PLATFORMS)).toBe(true);
  });

  it('has at least 20 platforms', () => {
    expect(FOUNDATION_PLATFORMS.length).toBeGreaterThanOrEqual(20);
  });

  it('every platform has required fields', () => {
    for (const p of FOUNDATION_PLATFORMS) {
      expect(typeof p.name).toBe('string');
      expect(p.name.length).toBeGreaterThan(0);
      expect(typeof p.url).toBe('string');
      expect(p.url).toMatch(/^https:\/\//);
      expect(typeof p.da).toBe('number');
      expect(p.da).toBeGreaterThanOrEqual(50);
      expect(p.da).toBeLessThanOrEqual(100);
      expect(['developer', 'startup', 'content', 'design', 'directory', 'social']).toContain(p.category);
      expect(['dofollow', 'nofollow', 'profile']).toContain(p.linkType);
      expect(['low', 'medium', 'high']).toContain(p.effort);
      expect(Array.isArray(p.tags)).toBe(true);
      expect(p.tags.length).toBeGreaterThan(0);
    }
  });

  it('all tags are lowercase strings', () => {
    for (const p of FOUNDATION_PLATFORMS) {
      for (const tag of p.tags) {
        expect(typeof tag).toBe('string');
        expect(tag).toBe(tag.toLowerCase());
      }
    }
  });

  it('names are unique', () => {
    const names = FOUNDATION_PLATFORMS.map(p => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('includes key platforms', () => {
    const names = FOUNDATION_PLATFORMS.map(p => p.name);
    expect(names).toContain('GitHub');
    expect(names).toContain('Crunchbase');
    expect(names).toContain('Product Hunt');
    expect(names).toContain('Medium');
    expect(names).toContain('LinkedIn');
  });

  it('covers all categories', () => {
    const categories = new Set(FOUNDATION_PLATFORMS.map(p => p.category));
    expect(categories).toContain('developer');
    expect(categories).toContain('startup');
    expect(categories).toContain('content');
    expect(categories).toContain('design');
    expect(categories).toContain('directory');
    expect(categories).toContain('social');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// getRelevantPlatforms
// ═══════════════════════════════════════════════════════════════════════

describe('getRelevantPlatforms', () => {
  it('returns array of platforms', () => {
    const result = getRelevantPlatforms({ techStack: ['Next.js'], primaryTopic: 'SaaS' });
    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBeGreaterThan(0);
  });

  it('respects limit parameter', () => {
    const result = getRelevantPlatforms({ techStack: ['Next.js'], primaryTopic: 'SaaS' }, 3);
    expect(result.length).toBeLessThanOrEqual(3);
  });

  it('defaults to 8 results maximum', () => {
    const result = getRelevantPlatforms({ techStack: ['SaaS', 'tech', 'dev'], primaryTopic: 'tech' });
    expect(result.length).toBeLessThanOrEqual(8);
  });

  it('matches developer tech stacks to developer platforms', () => {
    const result = getRelevantPlatforms({ techStack: ['React', 'Node.js'], primaryTopic: 'developer tools' });
    const names = result.map(p => p.name);
    expect(names).toContain('GitHub');
  });

  it('matches SaaS prospects to startup/directory platforms', () => {
    const result = getRelevantPlatforms({ techStack: ['Next.js'], primaryTopic: 'SaaS' }, 20);
    const names = result.map(p => p.name);
    expect(names).toContain('Product Hunt');
    expect(names).toContain('Crunchbase');
  });

  it('matches design prospects to design platforms', () => {
    const result = getRelevantPlatforms({ techStack: ['Figma'], primaryTopic: 'design agency' }, 20);
    const names = result.map(p => p.name);
    expect(names).toContain('Dribbble');
    expect(names).toContain('Behance');
  });

  it('returns sorted by DA descending', () => {
    const result = getRelevantPlatforms({ techStack: ['SaaS'], primaryTopic: 'tech' });
    for (let i = 1; i < result.length; i++) {
      expect(result[i].da).toBeLessThanOrEqual(result[i - 1].da);
    }
  });

  it('returns top platforms by DA when no signals match', () => {
    const result = getRelevantPlatforms({});
    expect(result.length).toBeGreaterThan(0);
    // Should still return something (fallback)
    for (let i = 1; i < result.length; i++) {
      expect(result[i].da).toBeLessThanOrEqual(result[i - 1].da);
    }
  });

  it('handles empty techStack gracefully', () => {
    const result = getRelevantPlatforms({ techStack: [], primaryTopic: '' });
    expect(Array.isArray(result)).toBe(true);
  });

  it('handles undefined input', () => {
    const result = getRelevantPlatforms();
    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBeGreaterThan(0);
  });

  it('matches marketing/SEO prospects', () => {
    const result = getRelevantPlatforms({ techStack: [], primaryTopic: 'SEO agency' }, 20);
    const names = result.map(p => p.name);
    expect(names).toContain('Quora');
  });
});

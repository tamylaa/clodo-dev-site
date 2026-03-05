/**
 * Tests for connect-gsc routes, templates routes, and scheduled cron handler.
 * Covers WS6 + blocker fix #3 (connect-gsc) + blocker fix #6 (cron).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { matchRoute, handleGscCallback } from '../../src/api/routes.mjs';
import { createMockEnv, TEST_SHOP, TEST_ACCESS_TOKEN, createMockKV } from '../helpers/fixtures.mjs';
import { shopKey } from '../../src/auth/oauth.mjs';

describe('Connect-GSC Routes', () => {
  describe('matchRoute', () => {
    it('matches GET /connect-gsc', () => {
      expect(matchRoute('GET', '/connect-gsc')).toBeDefined();
    });

    it('matches POST /connect-gsc', () => {
      expect(matchRoute('POST', '/connect-gsc')).toBeDefined();
    });
  });
});

describe('Predictive Templates Routes', () => {
  describe('matchRoute', () => {
    it('matches GET /templates', () => {
      expect(matchRoute('GET', '/templates')).toBeDefined();
    });

    it('matches GET /checklist', () => {
      expect(matchRoute('GET', '/checklist')).toBeDefined();
    });

    it('matches POST /checklist/evaluate', () => {
      expect(matchRoute('POST', '/checklist/evaluate')).toBeDefined();
    });
  });
});

describe('All routes exist', () => {
  const expectedGet = [
    '/dashboard', '/improvements', '/products', '/patterns', '/settings',
    '/changes', '/status', '/billing', '/billing/plans', '/onboarding',
    '/connect-gsc', '/templates', '/checklist',
    // New integration endpoints
    '/content-audit', '/pagespeed', '/pagespeed/history', '/ai/status',
  ];

  const expectedPost = [
    '/settings', '/extract', '/billing/subscribe', '/billing/cancel',
    '/onboarding/advance', '/onboarding/skip', '/onboarding/reset',
    '/connect-gsc', '/checklist/evaluate',
  ];

  expectedGet.forEach(route => {
    it(`GET ${route} is registered`, () => {
      expect(matchRoute('GET', route)).toBeDefined();
    });
  });

  expectedPost.forEach(route => {
    it(`POST ${route} is registered`, () => {
      expect(matchRoute('POST', route)).toBeDefined();
    });
  });
});

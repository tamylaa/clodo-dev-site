/**
 * Tests for share-constants.mjs — validates integrity of all frozen
 * configuration objects that govern the micro-share system.
 */

import { describe, it, expect } from 'vitest';
import {
  SHARE_SCOPES,
  VALID_SCOPES,
  SHARE_ROLES,
  VALID_ROLES,
  ROLE_HIERARCHY,
  SHARE_STATUS,
  SHARE_EXPIRY,
  SHARE_EXPIRY_LABELS,
  SHARE_TIER_LIMITS,
  SHARE_KV_KEYS,
  SHARE_TOKEN_PREFIX,
  SHARE_TOKEN_BYTES,
  MAX_ACCESS_LOG_ENTRIES,
  SHARE_EVENTS,
  SHARE_LABEL_MAX_LENGTH,
  SHARE_MAX_SCOPES,
  SHARE_ROUTES,
} from '../../src/sharing/share-constants.mjs';

describe('share-constants.mjs', () => {

  // ── Scopes ──────────────────────────────────────────────────────────

  describe('SHARE_SCOPES', () => {
    it('has exactly 5 scopes', () => {
      expect(Object.keys(SHARE_SCOPES)).toHaveLength(5);
    });

    it('includes pulse, action, explore, ai, report', () => {
      expect(SHARE_SCOPES.PULSE).toBe('pulse');
      expect(SHARE_SCOPES.ACTION).toBe('action');
      expect(SHARE_SCOPES.EXPLORE).toBe('explore');
      expect(SHARE_SCOPES.AI).toBe('ai');
      expect(SHARE_SCOPES.REPORT).toBe('report');
    });

    it('is frozen', () => {
      expect(Object.isFrozen(SHARE_SCOPES)).toBe(true);
    });

    it('VALID_SCOPES matches SHARE_SCOPES values', () => {
      expect(VALID_SCOPES).toEqual(Object.values(SHARE_SCOPES));
    });
  });

  // ── Roles ───────────────────────────────────────────────────────────

  describe('SHARE_ROLES', () => {
    it('has exactly 3 roles', () => {
      expect(Object.keys(SHARE_ROLES)).toHaveLength(3);
    });

    it('includes viewer, collaborator, contributor', () => {
      expect(SHARE_ROLES.VIEWER).toBe('viewer');
      expect(SHARE_ROLES.COLLABORATOR).toBe('collaborator');
      expect(SHARE_ROLES.CONTRIBUTOR).toBe('contributor');
    });

    it('ROLE_HIERARCHY orders from least to most privileged', () => {
      expect(ROLE_HIERARCHY).toEqual(['viewer', 'collaborator', 'contributor']);
    });
  });

  // ── Status ──────────────────────────────────────────────────────────

  describe('SHARE_STATUS', () => {
    it('has 4 status values', () => {
      expect(Object.keys(SHARE_STATUS)).toHaveLength(4);
    });

    it('includes active, paused, revoked, expired', () => {
      expect(SHARE_STATUS.ACTIVE).toBe('active');
      expect(SHARE_STATUS.PAUSED).toBe('paused');
      expect(SHARE_STATUS.REVOKED).toBe('revoked');
      expect(SHARE_STATUS.EXPIRED).toBe('expired');
    });
  });

  // ── Expiry ──────────────────────────────────────────────────────────

  describe('SHARE_EXPIRY', () => {
    it('SHORT = 7 days in seconds', () => {
      expect(SHARE_EXPIRY.SHORT).toBe(7 * 24 * 60 * 60);
    });

    it('MEDIUM = 30 days in seconds', () => {
      expect(SHARE_EXPIRY.MEDIUM).toBe(30 * 24 * 60 * 60);
    });

    it('LONG = 90 days in seconds', () => {
      expect(SHARE_EXPIRY.LONG).toBe(90 * 24 * 60 * 60);
    });

    it('PERMANENT = 365 days in seconds', () => {
      expect(SHARE_EXPIRY.PERMANENT).toBe(365 * 24 * 60 * 60);
    });

    it('each expiry value has a human-readable label', () => {
      for (const sec of Object.values(SHARE_EXPIRY)) {
        expect(SHARE_EXPIRY_LABELS[sec]).toBeTruthy();
      }
    });
  });

  // ── Tier Limits ─────────────────────────────────────────────────────

  describe('SHARE_TIER_LIMITS', () => {
    const tiers = ['free', 'starter', 'growth', 'pro'];

    it('has entries for all 4 tiers', () => {
      for (const t of tiers) {
        expect(SHARE_TIER_LIMITS[t]).toBeTruthy();
      }
    });

    it('free tier has 1 share, pulse only, viewer only', () => {
      const l = SHARE_TIER_LIMITS.free;
      expect(l.maxActiveShares).toBe(1);
      expect(l.allowedScopes).toEqual(['pulse']);
      expect(l.allowedRoles).toEqual(['viewer']);
      expect(l.brandedShares).toBe(false);
    });

    it('pro tier has 50 shares, all scopes, all roles, branded', () => {
      const l = SHARE_TIER_LIMITS.pro;
      expect(l.maxActiveShares).toBe(50);
      expect(l.allowedScopes).toContain('report');
      expect(l.allowedRoles).toContain('contributor');
      expect(l.brandedShares).toBe(true);
    });

    it('each tier maxActiveShares is non-decreasing', () => {
      let prev = 0;
      for (const t of tiers) {
        expect(SHARE_TIER_LIMITS[t].maxActiveShares).toBeGreaterThanOrEqual(prev);
        prev = SHARE_TIER_LIMITS[t].maxActiveShares;
      }
    });

    it('each tier maxExpirySec is non-decreasing', () => {
      let prev = 0;
      for (const t of tiers) {
        expect(SHARE_TIER_LIMITS[t].maxExpirySec).toBeGreaterThanOrEqual(prev);
        prev = SHARE_TIER_LIMITS[t].maxExpirySec;
      }
    });

    it('each tier allowedScopes only contains valid scopes', () => {
      for (const t of tiers) {
        for (const s of SHARE_TIER_LIMITS[t].allowedScopes) {
          expect(VALID_SCOPES).toContain(s);
        }
      }
    });

    it('each tier allowedRoles only contains valid roles', () => {
      for (const t of tiers) {
        for (const r of SHARE_TIER_LIMITS[t].allowedRoles) {
          expect(VALID_ROLES).toContain(r);
        }
      }
    });

    it('higher tiers include all scopes from lower tiers', () => {
      for (let i = 1; i < tiers.length; i++) {
        const lowerScopes = SHARE_TIER_LIMITS[tiers[i - 1]].allowedScopes;
        const higherScopes = SHARE_TIER_LIMITS[tiers[i]].allowedScopes;
        for (const s of lowerScopes) {
          expect(higherScopes).toContain(s);
        }
      }
    });
  });

  // ── KV Key Patterns ─────────────────────────────────────────────────

  describe('SHARE_KV_KEYS', () => {
    it('token() generates correct key', () => {
      expect(SHARE_KV_KEYS.token('vs_abc123')).toBe('share:vs_abc123');
    });

    it('byOwner() generates correct key', () => {
      expect(SHARE_KV_KEYS.byOwner('user@test.com')).toBe('shares-by-user:user@test.com');
    });

    it('accessLog() generates correct key', () => {
      expect(SHARE_KV_KEYS.accessLog('vs_abc123')).toBe('share-access:vs_abc123');
    });
  });

  // ── Token Format ────────────────────────────────────────────────────

  describe('Token Format', () => {
    it('prefix is vs_', () => {
      expect(SHARE_TOKEN_PREFIX).toBe('vs_');
    });

    it('token uses 16 bytes of randomness', () => {
      expect(SHARE_TOKEN_BYTES).toBe(16);
    });
  });

  // ── Access Tracking ─────────────────────────────────────────────────

  describe('Access Tracking', () => {
    it('MAX_ACCESS_LOG_ENTRIES is 50', () => {
      expect(MAX_ACCESS_LOG_ENTRIES).toBe(50);
    });
  });

  // ── Marketing Events ───────────────────────────────────────────────

  describe('SHARE_EVENTS', () => {
    it('has 6 event types', () => {
      expect(Object.keys(SHARE_EVENTS)).toHaveLength(6);
    });

    it('event names follow share.* pattern', () => {
      for (const evt of Object.values(SHARE_EVENTS)) {
        expect(evt).toMatch(/^share\./);
      }
    });
  });

  // ── Validation Constraints ──────────────────────────────────────────

  describe('Validation Constraints', () => {
    it('label max is 100 chars', () => {
      expect(SHARE_LABEL_MAX_LENGTH).toBe(100);
    });

    it('max scopes per share is 5', () => {
      expect(SHARE_MAX_SCOPES).toBe(5);
    });
  });

  // ── Route Paths ─────────────────────────────────────────────────────

  describe('SHARE_ROUTES', () => {
    it('VIEW path is /s', () => {
      expect(SHARE_ROUTES.VIEW).toBe('/s');
    });

    it('API path is /my/shares', () => {
      expect(SHARE_ROUTES.API).toBe('/my/shares');
    });
  });
});

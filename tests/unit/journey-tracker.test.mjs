import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  logJourneyEvent,
  getUserJourney,
  getRecentJourneyEvents,
  insertJourneyEvent,
  JOURNEY_EVENTS
} from '../../src/feedback/journey-tracker.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    }),
    put: vi.fn(async (key, val) => store.set(key, typeof val === 'string' ? val : JSON.stringify(val))),
  };
}

function makeEnv(store = new Map()) {
  return { KV_ANALYTICS: makeKV(store) };
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('journey-tracker.mjs', () => {

  describe('logJourneyEvent()', () => {
    it('stores event in user-specific and global KV keys', async () => {
      const env = makeEnv();
      await logJourneyEvent(env, 'user@test.com', JOURNEY_EVENTS.AUTH_GATE_VIEWED, { page: '/my' });

      expect(env.KV_ANALYTICS.put).toHaveBeenCalledTimes(2);
      // First call: user-specific key
      expect(env.KV_ANALYTICS.put.mock.calls[0][0]).toBe('journey:user@test.com');
      // Second call: global recent key
      expect(env.KV_ANALYTICS.put.mock.calls[1][0]).toBe('journey:all:recent');
    });

    it('appends to existing user events', async () => {
      const store = new Map();
      store.set('journey:repeat@user.com', JSON.stringify([
        { event: 'auth_gate_viewed', timestamp: '2025-01-01', ts: 1 }
      ]));
      const env = makeEnv(store);

      await logJourneyEvent(env, 'repeat@user.com', JOURNEY_EVENTS.OAUTH_COMPLETED);

      const events = JSON.parse(store.get('journey:repeat@user.com'));
      expect(events).toHaveLength(2);
      expect(events[1].event).toBe('oauth_completed');
    });

    it('caps user events at 100', async () => {
      const existing = Array.from({ length: 100 }, (_, i) => ({
        event: 'test', timestamp: new Date().toISOString(), ts: i
      }));
      const store = new Map();
      store.set('journey:cap@user.com', JSON.stringify(existing));
      const env = makeEnv(store);

      await logJourneyEvent(env, 'cap@user.com', JOURNEY_EVENTS.COCKPIT_LOADED);

      const events = JSON.parse(store.get('journey:cap@user.com'));
      expect(events).toHaveLength(100); // Old ones pruned
      expect(events[99].event).toBe('cockpit_loaded'); // Newest is last
    });

    it('includes metadata in event', async () => {
      const env = makeEnv();
      await logJourneyEvent(env, 'meta@user.com', JOURNEY_EVENTS.GSC_FETCH_FAILED, {
        error: 'timeout after 15s',
        page: '/my',
        detail: 'AbortController triggered'
      });

      const stored = JSON.parse(env.KV_ANALYTICS.put.mock.calls[0][1]);
      const event = stored[0];
      expect(event.email).toBe('meta@user.com');
      expect(event.event).toBe('gsc_fetch_failed');
      expect(event.error).toBe('timeout after 15s');
      expect(event.detail).toBe('AbortController triggered');
      expect(event.timestamp).toBeTruthy();
    });

    it('does not throw when KV is missing', async () => {
      await logJourneyEvent({}, 'x@x.com', 'test');
      // Should not throw
    });

    it('does not throw when KV put fails', async () => {
      const env = {
        KV_ANALYTICS: {
          get: vi.fn(async () => null),
          put: vi.fn(async () => { throw new Error('KV write failed'); }),
        }
      };
      await logJourneyEvent(env, 'fail@user.com', 'test');
      // Should not throw
    });
  });

  describe('getUserJourney()', () => {
    it('returns events for a specific user', async () => {
      const events = [
        { event: 'auth_gate_viewed', timestamp: '2025-01-01' },
        { event: 'oauth_completed', timestamp: '2025-01-02' },
      ];
      const store = new Map();
      store.set('journey:test@user.com', JSON.stringify(events));
      const env = makeEnv(store);

      const result = await getUserJourney(env, 'test@user.com');
      expect(result).toHaveLength(2);
      expect(result[0].event).toBe('auth_gate_viewed');
    });

    it('returns empty array for unknown user', async () => {
      const result = await getUserJourney(makeEnv(), 'nobody@x.com');
      expect(result).toEqual([]);
    });
  });

  describe('getRecentJourneyEvents()', () => {
    it('returns recent global events', async () => {
      const events = [
        { email: 'a@a.com', event: 'cockpit_loaded' },
        { email: 'b@b.com', event: 'oauth_completed' },
      ];
      const store = new Map();
      store.set('journey:all:recent', JSON.stringify(events));

      const result = await getRecentJourneyEvents(makeEnv(store));
      expect(result).toHaveLength(2);
    });

    it('returns empty array when no events exist', async () => {
      const result = await getRecentJourneyEvents(makeEnv());
      expect(result).toEqual([]);
    });
  });

  describe('JOURNEY_EVENTS constants', () => {
    it('defines all expected event types', () => {
      expect(JOURNEY_EVENTS.AUTH_GATE_VIEWED).toBe('auth_gate_viewed');
      expect(JOURNEY_EVENTS.WELCOME_BACK_VIEWED).toBe('welcome_back_viewed');
      expect(JOURNEY_EVENTS.OAUTH_COMPLETED).toBe('oauth_completed');
      expect(JOURNEY_EVENTS.QUICK_LOGIN).toBe('quick_login');
      expect(JOURNEY_EVENTS.LOADING_PAGE_SHOWN).toBe('loading_page_shown');
      expect(JOURNEY_EVENTS.COCKPIT_LOADED).toBe('cockpit_loaded');
      expect(JOURNEY_EVENTS.COCKPIT_NAV_CLICKED).toBe('cockpit_nav_clicked');
      expect(JOURNEY_EVENTS.COCKPIT_OVERFLOW_OPENED).toBe('cockpit_overflow_opened');
      expect(JOURNEY_EVENTS.TOKEN_EXPIRED).toBe('token_expired');
      expect(JOURNEY_EVENTS.DISCONNECT).toBe('disconnect');
      expect(JOURNEY_EVENTS.FORGET_ME).toBe('forget_me');
    });

    it('defines outbound funnel event types', () => {
      expect(JOURNEY_EVENTS.OUTBOUND_REPORT_VIEWED).toBe('outbound_report_viewed');
      expect(JOURNEY_EVENTS.OUTBOUND_CTA_CLICKED).toBe('outbound_cta_clicked');
      expect(JOURNEY_EVENTS.OUTBOUND_CONVERTED).toBe('outbound_converted');
    });

    it('defines free-audit funnel event types', () => {
      expect(JOURNEY_EVENTS.LEAD_CAPTURED).toBe('lead_captured');
    });
  });

  describe('insertJourneyEvent()', () => {
    function makeDB() {
      const bound = { run: vi.fn(async () => ({})) };
      return {
        prepare: vi.fn(() => ({ bind: vi.fn(() => bound), _bound: bound })),
        _bound: bound,
      };
    }

    it('calls DB.prepare with correct SQL and binds all fields', async () => {
      const db = makeDB();
      const env = { DB: db };

      await insertJourneyEvent(env, {
        event: JOURNEY_EVENTS.OUTBOUND_REPORT_VIEWED,
        visitorId: 'vid-abc',
        email: 'prospect@example.com',
        token: 'or_123456',
        domain: 'example.com',
      });

      expect(db.prepare).toHaveBeenCalledOnce();
      const sql = db.prepare.mock.calls[0][0];
      expect(sql).toContain('INSERT INTO journey_events');
      expect(sql).toContain('visitor_id');
      expect(sql).toContain('email');
      expect(sql).toContain('event');
      expect(sql).toContain('token');
      expect(sql).toContain('domain');
    });

    it('resolves without throwing when DB is undefined', async () => {
      await expect(insertJourneyEvent({}, {
        event: JOURNEY_EVENTS.LEAD_CAPTURED,
        email: 'x@x.com',
      })).resolves.toBeUndefined();
    });

    it('resolves without throwing when env is null', async () => {
      await expect(insertJourneyEvent(null, {
        event: JOURNEY_EVENTS.OUTBOUND_CONVERTED,
      })).resolves.toBeUndefined();
    });

    it('resolves without throwing when DB.prepare throws', async () => {
      const env = {
        DB: { prepare: vi.fn(() => { throw new Error('D1 unavailable'); }) },
      };
      await expect(insertJourneyEvent(env, {
        event: JOURNEY_EVENTS.LEAD_CAPTURED,
        email: 'fail@x.com',
      })).resolves.toBeUndefined();
    });

    it('resolves without throwing when DB run rejects', async () => {
      const env = {
        DB: {
          prepare: vi.fn(() => ({
            bind: vi.fn(() => ({ run: vi.fn(async () => { throw new Error('D1 write error'); }) })),
          })),
        },
      };
      await expect(insertJourneyEvent(env, {
        event: JOURNEY_EVENTS.LEAD_CAPTURED,
        email: 'fail@x.com',
      })).resolves.toBeUndefined();
    });

    it('handles optional fields as null gracefully', async () => {
      const db = makeDB();
      const env = { DB: db };

      await insertJourneyEvent(env, { event: JOURNEY_EVENTS.OUTBOUND_CONVERTED });

      expect(db.prepare).toHaveBeenCalledOnce();
    });
  });
});

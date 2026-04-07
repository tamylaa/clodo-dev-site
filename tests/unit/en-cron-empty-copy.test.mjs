/**
 * en.mjs — cron-gated empty-state copy assertions
 *
 * Verifies that the three explore section copy strings updated in this
 * session correctly communicate that data arrives automatically (cron)
 * rather than requiring user action. These strings drive the empty-state
 * cards shown to first-visit users on the Explore tab.
 *
 * Sections under test:
 *   - explore.empty.intentHeading / intentBody
 *   - explore.empty.indexingHeading / indexingBody
 *   - explore.empty.competitorHeading / competitorBody
 */

import { describe, it, expect } from 'vitest';
import EN from '../../src/i18n/locales/en.mjs';

// ═══════════════════════════════════════════════════════════════════
// Intent Distribution strings
// ═══════════════════════════════════════════════════════════════════

describe('en.mjs — explore.empty.intent copy', () => {
    it('intentHeading exists and is a non-empty string', () => {
        expect(typeof EN['explore.empty.intentHeading']).toBe('string');
        expect(EN['explore.empty.intentHeading'].length).toBeGreaterThan(0);
    });

    it('intentBody communicates automatic population, not user action', () => {
        const body = EN['explore.empty.intentBody'];
        expect(typeof body).toBe('string');
        // Must mention automatic behaviour
        expect(body.toLowerCase()).toMatch(/automatically|scheduled|overnight/);
    });

    it('intentBody does NOT instruct the user to do something', () => {
        const body = EN['explore.empty.intentBody'].toLowerCase();
        // Should not imply a button to press
        expect(body).not.toMatch(/click|press|run analysis|open settings/);
    });

    it('intentBody mentions timing expectation (overnight or first pass)', () => {
        const body = EN['explore.empty.intentBody'].toLowerCase();
        expect(body).toMatch(/overnight|first scheduled|analysis pass/);
    });
});

// ═══════════════════════════════════════════════════════════════════
// Indexing / crawl strings
// ═══════════════════════════════════════════════════════════════════

describe('en.mjs — explore.empty.indexing copy', () => {
    it('indexingHeading exists and is a non-empty string', () => {
        expect(typeof EN['explore.empty.indexingHeading']).toBe('string');
        expect(EN['explore.empty.indexingHeading'].length).toBeGreaterThan(0);
    });

    it('indexingBody communicates automatic scheduling, not user-triggered scan', () => {
        const body = EN['explore.empty.indexingBody'];
        expect(typeof body).toBe('string');
        expect(body.toLowerCase()).toMatch(/automatically|scheduled|schedule/);
    });

    it('indexingBody does NOT contain imperative user-action language', () => {
        const body = EN['explore.empty.indexingBody'].toLowerCase();
        expect(body).not.toMatch(/\bscan\b.*\bpages\b/);       // old CTA text
        expect(body).not.toMatch(/click.*scan|press.*scan/);
    });

    it('indexingBody reassures the user that no action is needed', () => {
        const body = EN['explore.empty.indexingBody'].toLowerCase();
        expect(body).toMatch(/no action needed|no action required|automatically/);
    });

    it('indexingBody mentions a timing expectation (24 hours or scheduled)', () => {
        const body = EN['explore.empty.indexingBody'].toLowerCase();
        expect(body).toMatch(/24 hours?|scheduled run|analysis cycle/);
    });
});

// ═══════════════════════════════════════════════════════════════════
// Competitor leaderboard strings
// ═══════════════════════════════════════════════════════════════════

describe('en.mjs — explore.empty.competitor copy', () => {
    it('competitorHeading exists and is a non-empty string', () => {
        expect(typeof EN['explore.empty.competitorHeading']).toBe('string');
        expect(EN['explore.empty.competitorHeading'].length).toBeGreaterThan(0);
    });

    it('competitorBody communicates nightly automatic data pull', () => {
        const body = EN['explore.empty.competitorBody'];
        expect(typeof body).toBe('string');
        expect(body.toLowerCase()).toMatch(/each night|nightly|automatically|scheduled/);
    });

    it('competitorBody does NOT say "run SERP analysis" or similar user-action copy', () => {
        const body = EN['explore.empty.competitorBody'].toLowerCase();
        expect(body).not.toMatch(/run serp|run analysis|click.*refresh|press.*refresh/);
    });

    it('competitorBody explains what the data will show (outranking)', () => {
        const body = EN['explore.empty.competitorBody'].toLowerCase();
        expect(body).toMatch(/outrank|ranking|competitor/);
    });
});

// ═══════════════════════════════════════════════════════════════════
// Regression guard — other explore copy keys are unchanged
// ═══════════════════════════════════════════════════════════════════

describe('en.mjs — explore copy regression guard', () => {
    it('authorityBody still mentions connecting the source', () => {
        const body = EN['explore.empty.authorityBody'];
        expect(typeof body).toBe('string');
        expect(body.toLowerCase()).toMatch(/connected|imported|connect/);
    });

    it('geoBody still mentions Search Console data', () => {
        const body = EN['explore.empty.geoBody'];
        expect(typeof body).toBe('string');
        expect(body.toLowerCase()).toMatch(/search console|location data|traffic/);
    });
});

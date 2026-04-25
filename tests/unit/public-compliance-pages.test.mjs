import { describe, expect, it, vi } from 'vitest';

import {
    handleChangelogPage,
    handleConsentCapture,
    handleEvidencePage,
    handleMethodologyPage,
    handlePrivacyPage,
    handleSecurityPage,
    handleSecurityTxt,
    handleSitemapXml,
    handleStatusJson,
    handleStatusJsonOptions,
    handleStatusPage,
    handleTrustPage,
} from '../../src/render/marketing/public-compliance-entry.mjs';

function makeRequest(path, init = {}) {
    return new Request(`https://visibility.clodo.dev${path}`, init);
}

describe('public-compliance-pages.mjs', () => {
    it('renders trust, privacy, and security pages with 200 html responses', async () => {
        const env = {};

        const trust = handleTrustPage(makeRequest('/trust'), env, null);
        const privacy = handlePrivacyPage(makeRequest('/privacy'), env, null);
        const security = handleSecurityPage(makeRequest('/security'), env, null);
        const status = handleStatusPage(makeRequest('/status'), env, null);
        const changelog = handleChangelogPage(makeRequest('/changelog'), env, null);
        const methodology = handleMethodologyPage(makeRequest('/methodology'), env, null);
        const evidence = handleEvidencePage(makeRequest('/evidence'), env, null);

        expect(trust.status).toBe(200);
        expect(privacy.status).toBe(200);
        expect(security.status).toBe(200);
        expect(status.status).toBe(200);
        expect(changelog.status).toBe(200);
        expect(methodology.status).toBe(200);
        expect(evidence.status).toBe(200);

        const trustHtml = await trust.text();
        const privacyHtml = await privacy.text();
        const securityHtml = await security.text();
        const statusHtml = await status.text();
        const changelogHtml = await changelog.text();
        const methodologyHtml = await methodology.text();
        const evidenceHtml = await evidence.text();

        expect(trustHtml).toContain('Trust Center');
        expect(trustHtml).toContain('/api/ai/status');
        expect(privacyHtml).toContain('Privacy Policy');
        expect(securityHtml).toContain('Security Overview');
        expect(statusHtml).toContain('Reliability Targets');
        expect(changelogHtml).toContain('Release Cadence');
        expect(methodologyHtml).toContain('How Visibility Engine Generates Guidance');
        expect(evidenceHtml).toContain('Live Verification Checklist');
    });

    it('returns security.txt with policy and contact fields', async () => {
        const resp = handleSecurityTxt(makeRequest('/.well-known/security.txt'), {
            PRIVACY_CONTACT_EMAIL: 'security@example.com',
        });

        expect(resp.status).toBe(200);
        expect(resp.headers.get('Content-Type')).toContain('text/plain');

        const text = await resp.text();
        expect(text).toContain('Contact: mailto:security@example.com');
        expect(text).toContain('Policy: https://visibility.clodo.dev/security');
    });

    it('returns machine-readable status json with origin-scoped CORS policy', async () => {
        const resp = handleStatusJson(
            makeRequest('/status.json', {
                headers: { Origin: 'https://evil.example' },
            }),
            { APP_URL: 'https://visibility.clodo.dev' },
            null
        );

        expect(resp.status).toBe(200);
        expect(resp.headers.get('Content-Type')).toContain('application/json');
        expect(resp.headers.get('Access-Control-Allow-Origin')).toBe('https://visibility.clodo.dev');
        expect(resp.headers.get('Access-Control-Allow-Origin')).not.toBe('*');
        expect(resp.headers.get('Vary')).toBe('Origin');

        const payload = await resp.json();
        expect(payload.schemaVersion).toBe('1.0.0');
        expect(payload.status).toBe('operational');
        expect(payload.policyVersion).toBeTruthy();
        expect(payload.reliabilityTargets?.availabilitySLO).toBe('99.9%');
        expect(payload.endpoints?.statusPage).toContain('/status');
        expect(Array.isArray(payload.incidents)).toBe(true);
    });

    it('echoes trusted origin for status json feed', async () => {
        const resp = handleStatusJson(
            makeRequest('/status.json', {
                headers: { Origin: 'https://visibility.clodo.dev' },
            }),
            { APP_URL: 'https://visibility.clodo.dev' },
            null
        );

        expect(resp.headers.get('Access-Control-Allow-Origin')).toBe('https://visibility.clodo.dev');
    });

    it('returns CORS preflight response for status json feed', async () => {
        const resp = handleStatusJsonOptions(
            makeRequest('/status.json', {
                method: 'OPTIONS',
                headers: { Origin: 'https://evil.example' },
            }),
            { APP_URL: 'https://visibility.clodo.dev' }
        );

        expect(resp.status).toBe(204);
        expect(resp.headers.get('Access-Control-Allow-Origin')).toBe('https://visibility.clodo.dev');
        expect(resp.headers.get('Access-Control-Allow-Methods')).toContain('GET');
    });

    it('returns sitemap.xml with trust and status URLs', async () => {
        const resp = handleSitemapXml(makeRequest('/sitemap.xml'));
        expect(resp.status).toBe(200);
        expect(resp.headers.get('Content-Type')).toContain('application/xml');

        const xml = await resp.text();
        expect(xml).toContain('https://visibility.clodo.dev/trust');
        expect(xml).toContain('https://visibility.clodo.dev/status.json');
        expect(xml).toContain('<urlset');
    });

    it('records consent event in KV when disclosures are accepted', async () => {
        const kvStore = new Map();
        const env = {
            KV_ANALYTICS: {
                get: vi.fn(async (key, type) => {
                    const value = kvStore.get(key);
                    if (value == null) {
                        return null;
                    }
                    if (type === 'json') {
                        return JSON.parse(value);
                    }
                    return value;
                }),
                put: vi.fn(async (key, value) => {
                    kvStore.set(key, value);
                }),
            },
        };

        const req = makeRequest('/api/compliance/consent', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'CF-Connecting-IP': '203.0.113.42',
            },
            body: JSON.stringify({
                disclosuresAccepted: true,
                scope: 'gsc-oauth',
                policyVersion: '2026-04-04',
                page: '/',
            }),
        });

        const resp = await handleConsentCapture(req, env, null);
        expect(resp.status).toBe(200);

        const payload = await resp.json();
        expect(payload.success).toBe(true);
        expect(payload.consentId).toBeTruthy();

        expect(env.KV_ANALYTICS.put).toHaveBeenCalled();
        expect(kvStore.has('compliance:consent:recent')).toBe(true);
    });

    it('normalizes unknown consent scope to default allowlisted scope', async () => {
        const kvStore = new Map();
        const env = {
            KV_ANALYTICS: {
                get: vi.fn(async (key, type) => {
                    const value = kvStore.get(key);
                    if (value == null) {
                        return null;
                    }
                    if (type === 'json') {
                        return JSON.parse(value);
                    }
                    return value;
                }),
                put: vi.fn(async (key, value) => {
                    kvStore.set(key, value);
                }),
            },
        };

        const req = makeRequest('/api/compliance/consent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                disclosuresAccepted: true,
                scope: 'custom-unknown-scope',
            }),
        });

        const resp = await handleConsentCapture(req, env, null);
        expect(resp.status).toBe(200);

        const recent = JSON.parse(kvStore.get('compliance:consent:recent'));
        expect(Array.isArray(recent)).toBe(true);
        expect(recent.at(-1)?.scope).toBe('gsc-oauth');
    });

    it('sets Content-Language header from request locale', async () => {
        const req = makeRequest('/trust', {
            headers: {
                'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
            },
        });

        const resp = handleTrustPage(req, {}, null);
        expect(resp.status).toBe(200);
        expect(resp.headers.get('Content-Language')).toBe('es');
    });

    it('rejects consent payloads that do not accept disclosures', async () => {
        const req = makeRequest('/api/compliance/consent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ disclosuresAccepted: false }),
        });

        const resp = await handleConsentCapture(req, {}, null);
        expect(resp.status).toBe(400);

        const payload = await resp.json();
        expect(payload.success).toBe(false);
    });
});

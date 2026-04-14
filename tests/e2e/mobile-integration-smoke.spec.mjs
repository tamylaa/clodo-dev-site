import { test, expect } from '@playwright/test';

const MOBILE_INTEGRATION_SMOKE = process.env.MOBILE_INTEGRATION_SMOKE === '1';
const ADMIN_BEARER_TOKEN = (process.env.ADMIN_BEARER_TOKEN || process.env.ADMIN_TOKEN || '').trim();
const MOBILE_SMOKE_TENANT_ID = (process.env.MOBILE_SMOKE_TENANT_ID || '').trim();
const MOBILE_SMOKE_APP_HOSTNAME =
    (process.env.MOBILE_SMOKE_APP_HOSTNAME || 'smoke.partner-mobile.test').trim();
const MOBILE_SMOKE_PWA_NAME = (process.env.MOBILE_SMOKE_PWA_NAME || 'Partner Mobile Smoke').trim();
const MOBILE_SMOKE_PWA_SHORT_NAME =
    (process.env.MOBILE_SMOKE_PWA_SHORT_NAME || 'PMobile').trim().slice(0, 12);
const MOBILE_SMOKE_PWA_THEME = (process.env.MOBILE_SMOKE_PWA_THEME || '#0f766e').trim();
const MOBILE_SMOKE_ICON_192 =
    (process.env.MOBILE_SMOKE_ICON_192 || 'https://assets.example.com/mobile-smoke-192.png').trim();
const MOBILE_SMOKE_ICON_512 =
    (process.env.MOBILE_SMOKE_ICON_512 || 'https://assets.example.com/mobile-smoke-512.png').trim();
const MOBILE_SMOKE_HTML_PATH = (process.env.MOBILE_SMOKE_HTML_PATH || '/api-docs').trim();

function authHeaders() {
    return {
        Authorization: `Bearer ${ADMIN_BEARER_TOKEN}`,
        'Content-Type': 'application/json',
    };
}

async function getLatestConfigRevisionId(request) {
    const historyRes = await request.get(
        `/api/partner/tenants/${encodeURIComponent(MOBILE_SMOKE_TENANT_ID)}/config-history?limit=1`,
        {
            headers: authHeaders(),
        }
    );
    expect(historyRes.ok()).toBe(true);
    const body = await historyRes.json();
    return body?.revisions?.[0]?.revisionId || null;
}

async function patchMobileBranding(request, body) {
    const response = await request.patch(
        `/api/partner/tenants/${encodeURIComponent(MOBILE_SMOKE_TENANT_ID)}/branding`,
        {
            headers: authHeaders(),
            data: body,
        }
    );
    expect(response.ok()).toBe(true);
}

async function fetchAudit(request) {
    const response = await request.get(
        `/api/admin/mobile/audit?tenantId=${encodeURIComponent(MOBILE_SMOKE_TENANT_ID)}`,
        {
            headers: {
                Authorization: `Bearer ${ADMIN_BEARER_TOKEN}`,
            },
        }
    );
    expect(response.ok()).toBe(true);
    return response.json();
}

async function rollbackToRevision(request, revisionId) {
    if (!revisionId) {
        return;
    }
    await request.post(
        `/api/partner/tenants/${encodeURIComponent(
            MOBILE_SMOKE_TENANT_ID
        )}/config-history/${encodeURIComponent(revisionId)}/rollback`,
        {
            headers: authHeaders(),
            data: { restoreMode: 'after' },
        }
    );
}

test.describe('Mobile integration smoke', () => {
    test.beforeEach(() => {
        test.skip(
            !MOBILE_INTEGRATION_SMOKE,
            'Set MOBILE_INTEGRATION_SMOKE=1 and BASE_URL to run mobile integration smoke checks.'
        );
        test.skip(!ADMIN_BEARER_TOKEN, 'Set ADMIN_BEARER_TOKEN (or ADMIN_TOKEN) for partner/mobile APIs.');
        test.skip(!MOBILE_SMOKE_TENANT_ID, 'Set MOBILE_SMOKE_TENANT_ID to a dedicated smoke tenant.');
    });

    test('onboarding update drives audit gaps, manifest output, and html meta injection', async ({
        request,
    }) => {
        const baselineRevisionId = await getLatestConfigRevisionId(request);
        test.skip(
            !baselineRevisionId,
            'No config history revision found; refusing mutation without rollback safety.'
        );

        try {
            // Step 1: force an incomplete mobile onboarding state to verify audit gaps.
            await patchMobileBranding(request, {
                mobile: {
                    pwaEnabled: true,
                    platform: 'pwa',
                    pwaName: MOBILE_SMOKE_PWA_NAME,
                    pwaShortName: '',
                    pwaIconUrl192: '',
                    pwaIconUrl512: '',
                    pwaThemeColor: '',
                },
                domainControl: {
                    appHostname: MOBILE_SMOKE_APP_HOSTNAME,
                },
            });

            const gapAudit = await fetchAudit(request);
            expect(gapAudit.ok).toBe(true);
            expect(gapAudit.complete).toBe(false);
            expect(Array.isArray(gapAudit.gaps)).toBe(true);
            expect(gapAudit.gaps.length).toBeGreaterThan(0);
            expect(gapAudit.gaps.some((gap) => String(gap.surface || '').toLowerCase() === 'pwa')).toBe(
                true
            );

            // Step 2: complete onboarding and validate clean audit.
            await patchMobileBranding(request, {
                mobile: {
                    pwaEnabled: true,
                    platform: 'pwa',
                    pwaName: MOBILE_SMOKE_PWA_NAME,
                    pwaShortName: MOBILE_SMOKE_PWA_SHORT_NAME,
                    pwaIconUrl192: MOBILE_SMOKE_ICON_192,
                    pwaIconUrl512: MOBILE_SMOKE_ICON_512,
                    pwaThemeColor: MOBILE_SMOKE_PWA_THEME,
                },
                domainControl: {
                    appHostname: MOBILE_SMOKE_APP_HOSTNAME,
                },
            });

            const completeAudit = await fetchAudit(request);
            expect(completeAudit.ok).toBe(true);
            expect(completeAudit.complete).toBe(true);
            expect(Array.isArray(completeAudit.gaps)).toBe(true);
            expect(completeAudit.gaps).toHaveLength(0);

            // Step 3: manifest reflects onboarding values.
            const manifestRes = await request.get(
                `/manifest.webmanifest?tenantId=${encodeURIComponent(MOBILE_SMOKE_TENANT_ID)}`
            );
            expect(manifestRes.ok()).toBe(true);
            const manifest = await manifestRes.json();
            expect(manifest.name).toBe(MOBILE_SMOKE_PWA_NAME);
            expect(manifest.short_name).toBe(MOBILE_SMOKE_PWA_SHORT_NAME);
            expect(manifest.theme_color).toBe(MOBILE_SMOKE_PWA_THEME);

            // Step 4: HTML response includes mobile partner-origin meta injection.
            const htmlRes = await request.get(MOBILE_SMOKE_HTML_PATH);
            expect(htmlRes.ok()).toBe(true);
            const html = await htmlRes.text();
            expect(html).toMatch(/name=["']x-partner-origin["']/i);
        } finally {
            await rollbackToRevision(request, baselineRevisionId);
        }
    });
});

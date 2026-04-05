import { test, expect } from '@playwright/test';

const DEFAULT_SEED_PATHS = [
    '/',
    '/cockpit',
    '/pricing',
    '/my',
    '/my/settings',
    '/my/billing',
    '/affiliate/apply',
    '/affiliate/portal',
    '/admin/pricing',
];

const PROTECTED_PREFIXES = ['/my', '/admin', '/api'];
const SKIPPED_PROTOCOLS = ['mailto:', 'tel:', 'javascript:', 'data:'];
const MAX_LINKS = Number.parseInt(process.env.LINK_VALIDATION_MAX_LINKS || '500', 10);

function parseSeedPaths() {
    const raw = process.env.LINK_VALIDATION_SEEDS;
    if (!raw) {
        return DEFAULT_SEED_PATHS;
    }

    const custom = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (s.startsWith('/') ? s : `/${s}`));

    return custom.length > 0 ? custom : DEFAULT_SEED_PATHS;
}

function normalizeUrlForValidation(href, baseURL) {
    let parsed;
    try {
        parsed = new URL(href, baseURL);
    } catch {
        return null;
    }

    const protocol = parsed.protocol.toLowerCase();
    if (SKIPPED_PROTOCOLS.includes(protocol)) {
        return null;
    }

    parsed.hash = '';
    return parsed;
}

function isProtectedPath(pathname) {
    return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function classifyResult({ status, pathname }) {
    if (status >= 500) {
        return 'server_error';
    }

    if (status === 404) {
        return 'not_found';
    }

    if ((status === 401 || status === 403) && isProtectedPath(pathname)) {
        return 'graceful_auth_gate';
    }

    if (status >= 400) {
        return 'client_error';
    }

    return 'ok';
}

test.describe('Link validation', () => {
    test('same-origin links resolve without hard failures', async ({ page, request, baseURL }, testInfo) => {
        const seedPaths = parseSeedPaths();
        const base = baseURL || process.env.BASE_URL || 'http://localhost:8787';
        const baseOrigin = new URL(base).origin;

        const discoveredByUrl = new Map();
        const discoveryErrors = [];

        for (const seedPath of seedPaths) {
            try {
                await page.goto(seedPath, { waitUntil: 'domcontentloaded', timeout: 30000 });
            } catch (error) {
                discoveryErrors.push({
                    seedPath,
                    error: error instanceof Error ? error.message : String(error),
                });
                continue;
            }

            const links = await page.$$eval('a[href]', (nodes) => {
                return nodes.map((node) => {
                    const href = node.getAttribute('href') || '';
                    const text = (node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 160);
                    return {
                        href,
                        resolvedHref: node.href,
                        text,
                    };
                });
            });

            const clickTargets = await page.$$eval(
                '[onclick], [data-href], [data-url], [data-target], [formaction]',
                (nodes) => {
                    return nodes.flatMap((node) => {
                        const text = (node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 160);
                        const results = [];

                        const directAttrs = [
                            node.getAttribute('data-href'),
                            node.getAttribute('data-url'),
                            node.getAttribute('data-target'),
                            node.getAttribute('formaction'),
                        ].filter(Boolean);

                        for (const value of directAttrs) {
                            results.push({
                                href: value,
                                text,
                                sourceType: 'data-attr',
                            });
                        }

                        const onclickValue = node.getAttribute('onclick') || '';
                        const onclickMatches = [];
                        const patterns = [
                            /window\.location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/gi,
                            /location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/gi,
                            /window\.open\(\s*['"]([^'"]+)['"]/gi,
                            /open\(\s*['"]([^'"]+)['"]/gi,
                        ];

                        for (const pattern of patterns) {
                            let match;
                            while ((match = pattern.exec(onclickValue)) !== null) {
                                if (match[1]) {
                                    onclickMatches.push(match[1]);
                                }
                            }
                        }

                        for (const value of onclickMatches) {
                            results.push({
                                href: value,
                                text,
                                sourceType: 'onclick',
                            });
                        }

                        return results;
                    });
                }
            );

            for (const link of links) {
                const normalized = normalizeUrlForValidation(link.resolvedHref || link.href, base);
                if (!normalized) {
                    continue;
                }

                if (normalized.origin !== baseOrigin) {
                    continue;
                }

                const key = normalized.toString();
                const existing = discoveredByUrl.get(key);
                if (existing) {
                    if (existing.sources.length < 5) {
                        existing.sources.push({
                            seedPath,
                            text: link.text,
                            href: link.href,
                        });
                    }
                    continue;
                }

                discoveredByUrl.set(key, {
                    url: key,
                    pathname: normalized.pathname,
                    search: normalized.search,
                    sources: [
                        {
                            seedPath,
                            text: link.text,
                            href: link.href,
                        },
                    ],
                });
            }

            for (const target of clickTargets) {
                const normalized = normalizeUrlForValidation(target.href, base);
                if (!normalized) {
                    continue;
                }

                if (normalized.origin !== baseOrigin) {
                    continue;
                }

                const key = normalized.toString();
                const existing = discoveredByUrl.get(key);
                if (existing) {
                    if (existing.sources.length < 5) {
                        existing.sources.push({
                            seedPath,
                            text: target.text,
                            href: target.href,
                            sourceType: target.sourceType,
                        });
                    }
                    continue;
                }

                discoveredByUrl.set(key, {
                    url: key,
                    pathname: normalized.pathname,
                    search: normalized.search,
                    sources: [
                        {
                            seedPath,
                            text: target.text,
                            href: target.href,
                            sourceType: target.sourceType,
                        },
                    ],
                });
            }
        }

        const allDiscovered = Array.from(discoveredByUrl.values());
        const limitedDiscovered = allDiscovered.slice(0, Math.max(MAX_LINKS, 0));

        const results = [];
        for (const candidate of limitedDiscovered) {
            try {
                const response = await request.get(candidate.url, {
                    failOnStatusCode: false,
                    timeout: 30000,
                });

                const status = response.status();
                const finalUrl = response.url();
                const finalPathname = new URL(finalUrl).pathname;
                const category = classifyResult({ status, pathname: finalPathname });

                results.push({
                    ...candidate,
                    status,
                    finalUrl,
                    category,
                });
            } catch (error) {
                results.push({
                    ...candidate,
                    status: 0,
                    finalUrl: candidate.url,
                    category: 'network_error',
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }

        const hardFailures = results.filter((r) =>
            ['network_error', 'server_error', 'not_found', 'client_error'].includes(r.category)
        );

        const report = {
            base,
            seedPaths,
            discoveryErrors,
            discoveredCount: allDiscovered.length,
            validatedCount: limitedDiscovered.length,
            maxLinks: MAX_LINKS,
            counts: {
                ok: results.filter((r) => r.category === 'ok').length,
                graceful_auth_gate: results.filter((r) => r.category === 'graceful_auth_gate').length,
                hard_failures: hardFailures.length,
            },
            hardFailures,
        };

        await testInfo.attach('link-validation-report', {
            contentType: 'application/json',
            body: JSON.stringify(report, null, 2),
        });

        expect(
            hardFailures,
            `Broken same-origin links found: ${JSON.stringify(hardFailures.slice(0, 10), null, 2)}`
        ).toEqual([]);
    });

    test('unknown routes degrade gracefully', async ({ request }) => {
        const response = await request.get('/__e2e__/missing-route-validation', {
            failOnStatusCode: false,
            timeout: 30000,
        });

        expect(response.status()).toBeLessThan(500);
    });
});

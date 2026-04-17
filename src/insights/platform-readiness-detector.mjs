/**
 * Platform Readiness Detector
 *
 * Validates that the prerequisites for meaningful visibility analytics are in
 * place BEFORE the rest of the insight pipeline tries to run. Most first-time
 * users don't understand that "connected" ≠ "collecting data" — GSC requires
 * site ownership verification AND data collection lead time before any
 * impressions appear.
 *
 * This detector surfaces actionable remediation steps so users understand
 * exactly what is blocking the tool, rather than seeing empty dashboards with
 * no explanation.
 *
 * Inputs (via options.platformReadiness):
 *   - sitemapAccessible:  boolean  Was sitemap.xml reachable?
 *   - sitemapTotalUrls:   number   How many <loc> entries were parsed
 *   - gscConnected:       boolean  OAuth token is present
 *   - gscHasRecentData:   boolean  At least one impression in last 28 days
 *   - gscVerificationPresent: boolean  <meta name="google-site-verification"> on homepage
 *   - cloudflareConnected: boolean
 *
 * @module insights/platform-readiness-detector
 */

// Minimum impressions in the last 28-day window to consider GSC "healthy"
const GSC_MIN_IMPRESSIONS_FOR_HEALTHY = 1;

/**
 * @param {Object} consolidatedData
 * @param {Object} [options]
 * @param {Object} [options.platformReadiness]
 * @param {Object} [options.contentAudit]
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectPlatformReadiness(consolidatedData, options = {}) {
    const readiness = options.platformReadiness;
    if (!readiness) {
        return [];
    }

    const insights = [];

    // ── 1. GSC not connected at all ────────────────────────────────────────────
    if (readiness.gscConnected === false) {
        insights.push({
            type: 'platform-readiness',
            severity: 'critical',
            title: 'Google Search Console is not connected',
            why:
                'Without GSC connected, this tool has no source of impression, click, or ranking data. ' +
                'All keyword analysis, CTR insights, and index quality checks will be empty.',
            evidence:
                'No GSC OAuth token was found for this property.',
            actions: [
                'Go to Settings → Data Sources → Google Search Console.',
                "Click 'Connect GSC' and complete the Google OAuth flow.",
                'After connecting, select the matching GSC property for this site.',
                'Allow 24–48 hours for initial data to populate.',
            ],
            projectedImpact: 0,
        });
        // If GSC is not connected at all, the two sub-checks below are moot
        return insights;
    }

    // ── 2. GSC connected but site ownership not verified ───────────────────────
    // We detect this by checking if the homepage has the verification meta tag.
    // If gscVerificationPresent is explicitly false (we fetched the page and it's absent)
    // AND gscHasRecentData is also false, this is almost certainly the root cause.
    const noRecentData = readiness.gscHasRecentData === false;
    const verificationMissing = readiness.gscVerificationPresent === false;

    if (verificationMissing && noRecentData) {
        insights.push({
            type: 'platform-readiness',
            severity: 'critical',
            title: 'GSC ownership verification tag missing — site is not sending data to Google',
            why:
                'GSC is connected (OAuth is authorized) but the site is not returning a ' +
                '<meta name="google-site-verification"> tag on the homepage. ' +
                'Google requires this tag to be present before it will associate the property ' +
                "with your GSC account and start sending impression/click data. " +
                'Until verification is confirmed, GSC shows zero impressions regardless of actual traffic.',
            evidence:
                'Homepage was crawled and no google-site-verification meta tag was found. ' +
                'GSC data shows zero impressions in the last 28 days.',
            actions: [
                'Log in to Google Search Console (search.google.com/search-console).',
                "Open your property → Settings → Ownership Verification → select 'HTML tag' method.",
                'Copy the <meta name="google-site-verification" content="..."> tag shown.',
                'Paste it inside the <head> of your site homepage before any other tags.',
                'Deploy the change, then return to GSC and click Verify.',
                'Impressions will begin appearing within 3–7 days once Google recrawls the page.',
            ],
            projectedImpact: 0,
        });
    } else if (noRecentData && readiness.gscConnected === true) {
        // Connected + no data but we couldn't confirm verification status (didn't crawl homepage)
        insights.push({
            type: 'platform-readiness',
            severity: 'high',
            title: 'GSC connected but no impressions in the last 28 days',
            why:
                'GSC OAuth is authorized but no search impressions have been recorded in the ' +
                'last 28 days. This can mean: (1) the site is newly launched and not yet crawled, ' +
                '(2) GSC property ownership was never verified, or (3) the site has a noindex directive ' +
                'blocking indexing.',
            evidence:
                'GSC data for this property shows zero impressions. GSC site-verification tag status was not checked.',
            actions: [
                'In GSC, confirm the property shows as Verified (not Pending).',
                '  If unverified: add <meta name="google-site-verification"> to your homepage <head>.',
                'Check that your homepage does not have <meta name="robots" content="noindex">.',
                'Check robots.txt does not block Googlebot from crawling your main content paths.',
                'If the site was recently launched, allow 2–4 weeks for first impressions to appear after verification.',
            ],
            projectedImpact: 0,
        });
    }

    // ── 3. Sitemap not accessible ───────────────────────────────────────────────
    if (readiness.sitemapAccessible === false) {
        insights.push({
            type: 'platform-readiness',
            severity: 'high',
            title: 'Sitemap.xml is not accessible',
            why:
                'A fetch of /sitemap.xml returned an error or non-200 status. ' +
                'Without a valid sitemap, Googlebot relies entirely on link discovery — ' +
                'meaning new pages or recently fixed pages may take weeks to be recrawled. ' +
                'Submitting a sitemap in GSC is the fastest way to signal new/updated content.',
            evidence: `${readiness.sitemapError ? `Error: ${readiness.sitemapError}` : 'sitemap.xml returned a non-200 response.'}`,
            actions: [
                'Verify your CMS or build tool is generating /sitemap.xml at the root of your domain.',
                'Navigate to https://yourdomain.com/sitemap.xml in a browser to confirm it loads.',
                'If using a framework (Next.js, Astro, etc.), enable the sitemap plugin and redeploy.',
                'Once accessible, submit it in GSC: Sitemaps → Add a new sitemap → /sitemap.xml.',
            ],
            projectedImpact: 0,
        });
    } else if (readiness.sitemapTotalUrls === 0) {
        insights.push({
            type: 'platform-readiness',
            severity: 'medium',
            title: 'Sitemap.xml is accessible but contains no URLs',
            why:
                'The sitemap.xml file was fetched successfully but contained zero <loc> entries. ' +
                'Google will crawl it, find nothing, and continue to rely on backlink discovery alone.',
            evidence: 'Sitemap parsed: 0 <loc> entries found.',
            actions: [
                'Regenerate your sitemap — your CMS/build tool may not be including content pages.',
                'Ensure post/page routes are included in the sitemap generator configuration.',
                'Redeploy and re-verify by viewing /sitemap.xml directly.',
            ],
            projectedImpact: 0,
        });
    }

    // ── 4. Cloudflare Analytics not connected (informational) ──────────────────
    if (readiness.cloudflareConnected === false) {
        insights.push({
            type: 'platform-readiness',
            severity: 'low',
            title: 'Cloudflare Web Analytics not connected',
            why:
                'Cloudflare Web Analytics provides real-user pageview data, device breakdown, ' +
                'and referral sources as a complement to GSC. Without it, the Pulse traffic section ' +
                'shows only GSC click data (sampled) rather than actual pageview counts.',
            evidence: 'No Cloudflare Analytics token found for this property.',
            actions: [
                'In your Cloudflare dashboard, go to Web Analytics → Add a site.',
                'Copy the JS snippet or use the Cloudflare Worker auto-injection.',
                'In this tool, go to Settings → Data Sources → Cloudflare and paste your token.',
            ],
            projectedImpact: 0,
        });
    }

    // ── 5. About/Contact page presence (E-E-A-T trust signals) ───────────────────
    // Only fire when we have enough data to confirm absence (not just unknown).
    const noAbout = readiness.hasAboutPage === false;
    const noContact = readiness.hasContactPage === false;
    if (noAbout && noContact) {
        insights.push({
            type: 'platform-readiness',
            severity: 'medium',
            title: 'No About or Contact page found — E-E-A-T trust signals absent',
            why:
                'Google\'s Quality Rater Guidelines specifically look for About and Contact pages as ' +
                'indicators of site legitimacy and accountability. Sites without these pages score lower ' +
                'on Trustworthiness (the T in E-E-A-T), particularly for content that can influence ' +
                'user decisions. This is a quick, high-leverage fix for any new or early-stage site.',
            evidence:
                'No page matching /about or /contact was found in the content audit or sitemap.',
            actions: [
                'Create a /about page that identifies who built the site, their credentials, and the methodology behind the data.',
                'Create a /contact page with at least one verifiable contact method (email or form).',
                'Add Organization JSON-LD schema on the homepage with "url", "logo", and "contactPoint" fields.',
                'Link both pages from the site footer so they are crawlable from every page.',
            ],
            projectedImpact: 0,
        });
    } else if (noAbout) {
        insights.push({
            type: 'platform-readiness',
            severity: 'low',
            title: 'No About page found — authoritativeness signal missing',
            why:
                'An About page that describes the organization, team, and methodology is a documented ' +
                'E-E-A-T signal. It is especially important for sites publishing factual or analytical content.',
            evidence: 'No page matching /about was found in the content audit or sitemap.',
            actions: [
                'Create a /about page describing who built the site and the methodology.',
                'Add Organization or Person JSON-LD schema with a "description" and "sameAs" link to a verified profile.',
            ],
            projectedImpact: 0,
        });
    } else if (noContact) {
        insights.push({
            type: 'platform-readiness',
            severity: 'low',
            title: 'No Contact page found — trustworthiness signal missing',
            why:
                'A Contact page demonstrates that the site is operated by an accountable party. ' +
                'Without it, Google quality raters cannot verify site legitimacy.',
            evidence: 'No page matching /contact was found in the content audit or sitemap.',
            actions: [
                'Create a /contact page with a verifiable contact method (email address or form).',
                'Link it from the site footer to ensure crawlability.',
            ],
            projectedImpact: 0,
        });
    }

    return insights;
}

/**
 * Build a platformReadiness payload from available data sources.
 * Called by the scheduling/dashboard layer before the insights engine runs.
 * Reads from consolidatedData where possible to avoid extra fetches.
 *
 * @param {Object} params
 * @param {Object}  params.consolidatedData
 * @param {Object}  [params.sitemapHealth]      - from fetchSitemapHealth()
 * @param {Object}  [params.contentAudit]       - from analyzePages()
 * @param {boolean} [params.gscConnected]
 * @param {boolean} [params.cloudflareConnected]
 * @returns {Object} platformReadiness
 */
export function buildPlatformReadiness({
    consolidatedData,
    sitemapHealth,
    contentAudit,
    gscConnected = false,
    cloudflareConnected = false,
}) {
    // Determine if GSC has recent data
    const totalImpressions = _sumImpressions(consolidatedData);
    const gscHasRecentData = totalImpressions >= GSC_MIN_IMPRESSIONS_FOR_HEALTHY;

    // Check for GSC verification meta-tag presence on homepage
    // We look at the first page in the content audit that looks like the root
    let gscVerificationPresent = null; // null = unknown (no content audit)
    if (contentAudit?.pages?.length > 0) {
        const homePage = _findHomePage(contentAudit.pages);
        if (homePage) {
            gscVerificationPresent = Boolean(homePage.elements?.hasGoogleSiteVerification);
        }
    }

    // Sitemap health summary
    const sitemapAccessible = sitemapHealth
        ? !sitemapHealth.error && (sitemapHealth.totalParsed > 0 || sitemapHealth.checked?.length >= 0)
        : null; // null = unknown (no sitemap fetch attempted)
    const sitemapTotalUrls = sitemapHealth?.totalParsed ?? null;
    const sitemapError = sitemapHealth?.error ?? null;

    return {
        gscConnected,
        gscHasRecentData,
        gscVerificationPresent,
        cloudflareConnected,
        sitemapAccessible,
        sitemapTotalUrls,
        sitemapError,
        hasAboutPage: _hasPagePath(contentAudit, sitemapHealth, /\/about\b/i),
        hasContactPage: _hasPagePath(contentAudit, sitemapHealth, /\/contact\b/i),
    };
}

function _sumImpressions(consolidatedData) {
    if (!consolidatedData) return 0;
    const rows =
        consolidatedData?.gsc?.queryPageMap ||
        consolidatedData?.gscData?.queryPageMap ||
        [];
    return rows.reduce((s, r) => s + (r.impressions || 0), 0);
}

function _findHomePage(pages) {
    // Prefer exact root path, then shortest path
    const sorted = [...pages].sort((a, b) => {
        const pa = _normPath(a.finalUrl || a.url);
        const pb = _normPath(b.finalUrl || b.url);
        if (pa === '/') return -1;
        if (pb === '/') return 1;
        return pa.length - pb.length;
    });
    return sorted[0] || null;
}

function _normPath(url) {
    if (!url) return '/';
    try {
        return new URL(url).pathname.replace(/\/+$/, '') || '/';
    } catch {
        return String(url).split('?')[0].replace(/\/+$/, '') || '/';
    }
}

/**
 * Check whether a page matching the path pattern exists in the content audit or sitemap.
 * @param {Object|null} contentAudit
 * @param {Object|null} sitemapHealth
 * @param {RegExp} pattern
 * @returns {boolean|null} true=found, false=not found, null=unknown (no audit data)
 */
function _hasPagePath(contentAudit, sitemapHealth, pattern) {
    const auditPages = contentAudit?.pages;
    const sitemapEntries = sitemapHealth?.checked;

    if (!auditPages?.length && !sitemapEntries?.length) {
        return null; // unknown — no data to scan
    }

    if (auditPages?.some((p) => pattern.test(p.url || '') || pattern.test(p.finalUrl || ''))) {
        return true;
    }
    if (sitemapEntries?.some((e) => pattern.test(e.loc || ''))) {
        return true;
    }
    return false;
}

/**
 * Core Web Vitals Root-Cause Detector
 *
 * Converts raw CWV metric failures and Lighthouse opportunities into
 * prioritized root causes with direct remediation guidance.
 */

const ROOT_CAUSE_MAP = {
    'render-blocking-resources': {
        rootCause: 'Render-blocking CSS/JS delaying first paint',
        affects: ['lcp', 'fcp'],
        fix: 'Inline critical CSS, defer non-critical CSS/JS, and remove blocking script tags from head.',
    },
    'unused-css-rules': {
        rootCause: 'Excess unused CSS inflating render path',
        affects: ['lcp', 'inp'],
        fix: 'Purge unused CSS and split route-specific stylesheets.',
    },
    'unused-javascript': {
        rootCause: 'Unused JavaScript causing main-thread congestion',
        affects: ['inp', 'lcp'],
        fix: 'Code-split bundles and lazy-load non-critical modules.',
    },
    'offscreen-images': {
        rootCause: 'Offscreen images loading too early',
        affects: ['lcp'],
        fix: 'Lazy-load below-the-fold images and prioritize only above-the-fold media.',
    },
    'uses-optimized-images': {
        rootCause: 'Unoptimized image payloads',
        affects: ['lcp', 'cls'],
        fix: 'Serve modern formats (WebP/AVIF), compress aggressively, and size images to container dimensions.',
    },
    'uses-responsive-images': {
        rootCause: 'Non-responsive image delivery',
        affects: ['lcp'],
        fix: 'Use srcset/sizes to ship right-sized images by viewport.',
    },
    'font-display': {
        rootCause: 'Font loading causing text swap/layout shifts',
        affects: ['cls', 'lcp'],
        fix: 'Set font-display: swap and preload critical font files.',
    },
    'third-party-summary': {
        rootCause: 'Third-party scripts blocking interactivity',
        affects: ['inp', 'lcp'],
        fix: 'Delay non-essential third-party scripts and move them after user interaction.',
    },
    'lcp-lazy-loaded': {
        rootCause: 'LCP element is lazy loaded',
        affects: ['lcp'],
        fix: 'Do not lazy-load hero image/text; preload and mark as high-priority fetch.',
    },
    'prioritize-lcp-image': {
        rootCause: 'LCP image not prioritized in network queue',
        affects: ['lcp'],
        fix: 'Use preload/fetchpriority for hero image and avoid competing large assets early.',
    },
};

/**
 * @param {Object} consolidatedData
 * @param {Object} [options]
 * @param {Object} [options.pageSpeed] - runPageSpeedAudit result shape
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectCWVRootCauses(consolidatedData, options = {}) {
    const pageSpeed = options.pageSpeed;
    const pages = Array.isArray(pageSpeed?.pages) ? pageSpeed.pages : [];
    if (pages.length === 0) {
        return [];
    }

    const failingPages = [];
    const causeScores = new Map();

    for (const page of pages) {
        const cwv = page.cwv || {};
        const lcpPoor = cwv.lcp?.rating === 'poor';
        const inpPoor = cwv.inp?.rating === 'poor';
        const clsPoor = cwv.cls?.rating === 'poor';
        const hasFailure = lcpPoor || inpPoor || clsPoor;
        if (!hasFailure) {
            continue;
        }

        const failedMetrics = [];
        if (lcpPoor) failedMetrics.push('lcp');
        if (inpPoor) failedMetrics.push('inp');
        if (clsPoor) failedMetrics.push('cls');

        failingPages.push({
            url: page.url,
            failedMetrics,
            performanceScore: page.performanceScore ?? null,
            lcp: cwv.lcp?.value ?? null,
            inp: cwv.inp?.value ?? null,
            cls: cwv.cls?.value ?? null,
        });

        const opportunities = Array.isArray(page.opportunities) ? page.opportunities : [];
        for (const opp of opportunities) {
            if (!opp || typeof opp !== 'object') continue;
            const map = ROOT_CAUSE_MAP[opp.id];
            if (!map) {
                continue;
            }
            const overlap = map.affects.some((m) => failedMetrics.includes(m));
            if (!overlap) {
                continue;
            }

            const key = opp.id;
            if (!causeScores.has(key)) {
                causeScores.set(key, {
                    id: key,
                    rootCause: map.rootCause,
                    fix: map.fix,
                    affects: map.affects,
                    count: 0,
                    pages: [],
                    estimatedSavingsMs: 0,
                    severityScore: 0,
                });
            }
            const bucket = causeScores.get(key);
            bucket.count += 1;
            bucket.estimatedSavingsMs += Number(opp.savings || 0);
            bucket.severityScore += opp.severity === 'high' ? 2 : 1;
            if (!bucket.pages.includes(page.url)) {
                bucket.pages.push(page.url);
            }
        }
    }

    if (failingPages.length === 0) {
        return [];
    }

    const topCauses = [...causeScores.values()]
        .sort((a, b) => {
            if (b.severityScore !== a.severityScore) {
                return b.severityScore - a.severityScore;
            }
            return b.count - a.count;
        })
        .slice(0, 5)
        .map((c) => ({
            ...c,
            estimatedSavingsMs: Math.round(c.estimatedSavingsMs),
            pageExamples: c.pages.slice(0, 4),
        }));

    const poorPageRatio = failingPages.length / pages.length;
    const severity =
        poorPageRatio >= 0.5 ? 'high' : poorPageRatio >= 0.25 ? 'medium' : 'low';

    return [
        {
            type: 'cwv-root-cause',
            severity,
            title: `${failingPages.length} page${failingPages.length !== 1 ? 's fail' : ' fails'} Core Web Vitals with clear root causes`,
            description:
                'Poor CWV pages were mapped to concrete Lighthouse root causes. ' +
                'Fixing these bottlenecks improves ranking potential, crawl quality, and user retention.',
            data: {
                auditedPages: pages.length,
                failingPages: failingPages.length,
                poorPageRatio: Number(poorPageRatio.toFixed(2)),
                topRootCauses: topCauses,
                pageExamples: failingPages.slice(0, 8),
            },
            suggestedAction:
                'Start with root causes affecting the most failing pages. Apply the top 2 fixes, rerun PageSpeed audit, and ship only when LCP<2.5s, INP<200ms, CLS<0.1 on priority URLs.',
            projectedImpact: Math.round(failingPages.length * 8 + topCauses.length * 4),
            agentAction: 'run_pagespeed_fix_sprint',
        },
    ];
}

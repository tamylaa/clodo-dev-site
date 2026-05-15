/**
 * Data Health Strip — user-facing trust surface.
 *
 * Shows a concise banner summarizing pipeline health issues that affect
 * what the user sees (stale data, skipped extractors, failed detectors).
 * Visible to every user when there are non-trivial issues — purpose is
 * transparency, not debugging.
 *
 * Design:
 *   - Rendered only when there is at least one issue to surface.
 *   - i18n-friendly copy kept in one `COPY` map for easy overrides.
 *   - No external CSS dependency — self-contained inline styles so it
 *     remains trustworthy even under partial style failures.
 *   - Severity-driven accent color (warn vs info).
 *   - No JS required to display (pure SSR).
 *
 * Consumer: wired into cockpit header area when `d._renderTelemetry` is
 * attached or when `d.consolidatedData.metadata.dataLagDays > threshold`.
 *
 * @module visualization/cockpit/components/data-health-strip
 */

import { esc } from '../utils/escaping.mjs';
import { getRenderTelemetry, ISSUE_KIND } from '../utils/render-telemetry.mjs';
import { t } from '../../../i18n/index.mjs';

/**
 * User-visible copy. Centralized for i18n/white-label overrides.
 * Wording is plain English, non-technical, trust-building.
 */
const COPY = Object.freeze({
    titleWarn: 'Some data is incomplete',
    titleInfo: 'Data health note',
    staleData: (days) =>
        `Your latest data is ${days} day${days === 1 ? '' : 's'} behind. This is usually normal for Search Console, but can mean a cron run was skipped.`,
    extractorSkipped: (sources) =>
        `We could not reach ${sources}. The affected panels use the freshest data available and will refresh on the next run.`,
    extractorFailed: (sources) =>
        `${sources} returned an error on the last run. We kept the last known values for now.`,
    detectorIssue: 'Some insight detectors timed out. A few advanced recommendations may be missing.',
    sourceUnlock: (source, count) => {
        const translated = t('readiness.issue.sourceUnlock', { source, count });
        if (translated && translated !== 'readiness.issue.sourceUnlock') {
            return translated;
        }
        return `Connect ${source} to unlock ${count} blocked metrics.`;
    },
    dismissLabel: 'Dismiss',
});

const STALE_DATA_DAY_THRESHOLD = 3;

function classify(issues) {
    const skipped = new Set();
    const failed = new Set();
    let detectorTrouble = false;

    for (const it of issues) {
        if (it.kind === ISSUE_KIND.EXTRACTOR_SKIPPED && it.detail?.source) {
            skipped.add(String(it.detail.source));
        } else if (it.kind === ISSUE_KIND.EXTRACTOR_FAILED && it.detail?.source) {
            failed.add(String(it.detail.source));
        } else if (
            it.kind === ISSUE_KIND.DETECTOR_TIMEOUT ||
            it.kind === ISSUE_KIND.DETECTOR_FAILED
        ) {
            detectorTrouble = true;
        }
    }

    return {
        skipped: [...skipped],
        failed: [...failed],
        detectorTrouble,
    };
}

function resolveSourceLabel(i18nKey) {
    const key = i18nKey || 'source.label.unknown';
    const translated = t(key);
    if (translated && translated !== key) {
        return translated;
    }

    const fallback = t('source.label.unknown');
    if (fallback && fallback !== 'source.label.unknown') {
        return fallback;
    }
    return 'Unknown source';
}

/**
 * Build the data health strip HTML for a given cockpit data object.
 *
 * @param {object} d - Cockpit data object.
 * @returns {string} HTML string (empty when no notable issues).
 */
export function buildDataHealthStrip(d) {
    if (!d || typeof d !== 'object') {
        return '';
    }

    const messages = [];

    const lagDays = Number(d.consolidatedData?.metadata?.dataLagDays) || 0;
    const hasStaleData = lagDays > STALE_DATA_DAY_THRESHOLD;
    if (hasStaleData) {
        messages.push({ severity: 'warn', text: COPY.staleData(lagDays) });
    }

    const telemetry = getRenderTelemetry(d);
    if (telemetry) {
        const snap = telemetry.snapshot();
        const { skipped, failed, detectorTrouble } = classify(snap.issues || []);
        if (skipped.length > 0) {
            messages.push({
                severity: 'info',
                text: COPY.extractorSkipped(skipped.join(', ')),
            });
        }
        if (failed.length > 0) {
            messages.push({
                severity: 'warn',
                text: COPY.extractorFailed(failed.join(', ')),
            });
        }
        if (detectorTrouble) {
            messages.push({ severity: 'info', text: COPY.detectorIssue });
        }
    }

    const prioritizedActions = Array.isArray(d.aeoReadiness?.sourceReadiness?.prioritizedActions)
        ? d.aeoReadiness.sourceReadiness.prioritizedActions
        : [];
    if (prioritizedActions.length > 0) {
        const topAction = prioritizedActions[0];
        const blockedMetricCount = Number(topAction?.blockedMetricCount || 0);
        if (blockedMetricCount > 0) {
            messages.push({
                severity: 'warn',
                text: COPY.sourceUnlock(
                    resolveSourceLabel(topAction?.sourceI18nKey),
                    blockedMetricCount
                ),
            });
        }
    }

    if (messages.length === 0) {
        return '';
    }

    const hasWarn = messages.some((m) => m.severity === 'warn');
    const title = hasWarn ? COPY.titleWarn : COPY.titleInfo;

    const items = messages
        .map((m) => `<li class="data-health-strip-item">${esc(m.text)}</li>`)
        .join('');

    return `<div class="data-health-strip" data-severity="${hasWarn ? 'warn' : 'info'}" role="status" aria-live="polite">
    <div class="data-health-strip-title">${esc(title)}</div>
    <ul class="data-health-strip-list">${items}</ul>
</div>`;
}

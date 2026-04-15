/**
 * Recommendation Lifecycle Constants
 *
 * Centralized status, action, and copy surfaces for recommendation tracking.
 * This keeps lifecycle semantics consistent across extractors, workers,
 * cockpit ranking, deduplication, and dashboard UI.
 *
 * @module config/recommendation-lifecycle
 */

export const RECOMMENDATION_STATUS = Object.freeze({
    GENERATED: 'generated',
    VIEWED: 'viewed',
    ACTED: 'acted',
    COMPLETED: 'completed',
    VERIFIED: 'verified',
    DISMISSED: 'dismissed',
    EXPIRED: 'expired',
});

export const RECOMMENDATION_ACTION = Object.freeze({
    START: 'start',
    COMPLETE: 'complete',
    VERIFY: 'verify',
    DISMISS: 'dismiss',
    SNOOZE: 'snooze',
    PROGRESS: 'progress',
});

// "Resolved" means no further operator action is expected.
// Proof-driven closure makes VERIFIED the true closed state.
export const RESOLVED_RECOMMENDATION_STATUSES = Object.freeze([
    RECOMMENDATION_STATUS.VERIFIED,
    RECOMMENDATION_STATUS.DISMISSED,
    RECOMMENDATION_STATUS.EXPIRED,
]);

// These should not show up in ranking/weekly-task prioritization.
export const NON_PRIORITIZABLE_RECOMMENDATION_STATUSES = Object.freeze([
    RECOMMENDATION_STATUS.COMPLETED,
    RECOMMENDATION_STATUS.VERIFIED,
    RECOMMENDATION_STATUS.DISMISSED,
    RECOMMENDATION_STATUS.EXPIRED,
]);

// Recommendations in these states should suppress duplicate re-issuance.
export const DEDUP_SKIP_RECOMMENDATION_STATUSES = Object.freeze([
    RECOMMENDATION_STATUS.ACTED,
    RECOMMENDATION_STATUS.COMPLETED,
    RECOMMENDATION_STATUS.VERIFIED,
]);

export const RECOMMENDATION_STATUS_LABELS = Object.freeze({
    [RECOMMENDATION_STATUS.GENERATED]: 'New',
    [RECOMMENDATION_STATUS.VIEWED]: 'Viewed',
    [RECOMMENDATION_STATUS.ACTED]: 'In Progress',
    [RECOMMENDATION_STATUS.COMPLETED]: 'Completed',
    [RECOMMENDATION_STATUS.VERIFIED]: 'Verified',
    [RECOMMENDATION_STATUS.DISMISSED]: 'Dismissed',
    [RECOMMENDATION_STATUS.EXPIRED]: 'Expired',
});

export const RECOMMENDATION_STATUS_ICONS = Object.freeze({
    [RECOMMENDATION_STATUS.GENERATED]: '🆕',
    [RECOMMENDATION_STATUS.VIEWED]: '👁',
    [RECOMMENDATION_STATUS.ACTED]: '🔧',
    [RECOMMENDATION_STATUS.COMPLETED]: '✅',
    [RECOMMENDATION_STATUS.VERIFIED]: '🧪',
    [RECOMMENDATION_STATUS.DISMISSED]: '⏭',
    [RECOMMENDATION_STATUS.EXPIRED]: '⏰',
});

export const RECOMMENDATION_PROOF_COPY = Object.freeze({
    COMPLETE_PROMPT: 'Completion notes (what did you do?):',
    VERIFY_ON_COMPLETE_CONFIRM:
        'Run proof checks now? This validates URL-level evidence before final closure.',
    VERIFY_PROMPT: 'Validation notes (optional):',
    COMPLETE_MESSAGE:
        'Recommendation marked complete. Run proof checks to validate closure, and impact will be measured automatically at 7, 14, and 28 days.',
    VERIFIED_MESSAGE:
        'Recommendation verified with proof checks. Impact will be measured automatically at 7, 14, and 28 days.',
    VERIFY_FAILED_MESSAGE:
        'Proof checks found unresolved blockers. Keep working and verify again.',
    VERIFIED_TIMELINE_LABEL: 'Proof Verified',
    VERIFIED_TIMELINE_DETAIL: 'Verification checks passed',
});

export function isResolvedRecommendationStatus(status) {
    return RESOLVED_RECOMMENDATION_STATUSES.includes(status || RECOMMENDATION_STATUS.GENERATED);
}

export function isNonPrioritizableRecommendationStatus(status) {
    return NON_PRIORITIZABLE_RECOMMENDATION_STATUSES.includes(
        status || RECOMMENDATION_STATUS.GENERATED
    );
}

export function shouldSkipRecommendationDuringDedup(status) {
    return DEDUP_SKIP_RECOMMENDATION_STATUSES.includes(status || RECOMMENDATION_STATUS.GENERATED);
}

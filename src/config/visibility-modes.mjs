/**
 * Visibility Operating Modes
 *
 * Centralized mode profiles for blended SEO + answer-surface prioritization.
 * The profiles are used as non-breaking ranking modifiers on top of the
 * existing impact/ease/confidence formula.
 */

export const OPERATING_MODES = Object.freeze({
    ESSENTIAL: 'essential',
    SURVIVAL: 'survival',
    SUSTENANCE: 'sustenance',
    GROWTH: 'growth',
});

export const MODE_CAPABILITIES = Object.freeze({
    TECHNICAL_RELIABILITY: 'technicalReliability',
    SEMANTIC_CLARITY: 'semanticClarity',
    ANSWERABILITY: 'answerability',
    TRUST_EVIDENCE: 'trustEvidence',
    OPPORTUNITY_ECONOMICS: 'opportunityEconomics',
});

export const MODE_CAPABILITY_KEYS = Object.freeze(Object.values(MODE_CAPABILITIES));

export const MODE_PROFILES = Object.freeze({
    [OPERATING_MODES.ESSENTIAL]: Object.freeze({
        mode: OPERATING_MODES.ESSENTIAL,
        label: 'Essential',
        summary: 'Protect baseline visibility and technical integrity.',
        modeWeights: Object.freeze({
            [MODE_CAPABILITIES.TECHNICAL_RELIABILITY]: 0.4,
            [MODE_CAPABILITIES.SEMANTIC_CLARITY]: 0.1,
            [MODE_CAPABILITIES.ANSWERABILITY]: 0.1,
            [MODE_CAPABILITIES.TRUST_EVIDENCE]: 0.3,
            [MODE_CAPABILITIES.OPPORTUNITY_ECONOMICS]: 0.1,
        }),
        minConfidence: 60,
        maxEffort: 'medium',
        maxReversibilityRisk: 'medium',
    }),
    [OPERATING_MODES.SURVIVAL]: Object.freeze({
        mode: OPERATING_MODES.SURVIVAL,
        label: 'Survival',
        summary: 'Stabilize declines with reliable, fast wins.',
        modeWeights: Object.freeze({
            [MODE_CAPABILITIES.TECHNICAL_RELIABILITY]: 0.35,
            [MODE_CAPABILITIES.SEMANTIC_CLARITY]: 0.1,
            [MODE_CAPABILITIES.ANSWERABILITY]: 0.1,
            [MODE_CAPABILITIES.TRUST_EVIDENCE]: 0.15,
            [MODE_CAPABILITIES.OPPORTUNITY_ECONOMICS]: 0.3,
        }),
        minConfidence: 55,
        maxEffort: 'medium',
        maxReversibilityRisk: 'medium',
    }),
    [OPERATING_MODES.SUSTENANCE]: Object.freeze({
        mode: OPERATING_MODES.SUSTENANCE,
        label: 'Sustenance',
        summary: 'Compound gains with balanced quality and economics.',
        modeWeights: Object.freeze({
            [MODE_CAPABILITIES.TECHNICAL_RELIABILITY]: 0.2,
            [MODE_CAPABILITIES.SEMANTIC_CLARITY]: 0.25,
            [MODE_CAPABILITIES.ANSWERABILITY]: 0.1,
            [MODE_CAPABILITIES.TRUST_EVIDENCE]: 0.2,
            [MODE_CAPABILITIES.OPPORTUNITY_ECONOMICS]: 0.25,
        }),
        minConfidence: 45,
        maxEffort: 'high',
        maxReversibilityRisk: 'high',
    }),
    [OPERATING_MODES.GROWTH]: Object.freeze({
        mode: OPERATING_MODES.GROWTH,
        label: 'Growth',
        summary: 'Accelerate share capture across search and answer surfaces.',
        modeWeights: Object.freeze({
            [MODE_CAPABILITIES.TECHNICAL_RELIABILITY]: 0.1,
            [MODE_CAPABILITIES.SEMANTIC_CLARITY]: 0.25,
            [MODE_CAPABILITIES.ANSWERABILITY]: 0.25,
            [MODE_CAPABILITIES.TRUST_EVIDENCE]: 0.1,
            [MODE_CAPABILITIES.OPPORTUNITY_ECONOMICS]: 0.3,
        }),
        minConfidence: 35,
        maxEffort: 'high',
        maxReversibilityRisk: 'high',
    }),
});

export const DEFAULT_OPERATING_MODE = OPERATING_MODES.SURVIVAL;

const _TIER_TO_MODE = Object.freeze({
    free: OPERATING_MODES.ESSENTIAL,
    starter: OPERATING_MODES.SURVIVAL,
    growth: OPERATING_MODES.SUSTENANCE,
    pro: OPERATING_MODES.GROWTH,
});

/**
 * Normalize arbitrary mode input to a known operating mode.
 * @param {string|null|undefined} mode
 * @returns {string|null}
 */
export function normalizeOperatingMode(mode) {
    if (!mode) {
        return null;
    }
    const key = String(mode).trim().toLowerCase();
    if (MODE_PROFILES[key]) {
        return key;
    }
    return null;
}

/**
 * Returns a safe mode profile for any input.
 * @param {string|null|undefined} mode
 * @returns {object}
 */
export function getModeProfile(mode) {
    const normalized = normalizeOperatingMode(mode) || DEFAULT_OPERATING_MODE;
    return MODE_PROFILES[normalized];
}

/**
 * Resolve operating mode from request/application state.
 * Priority: explicitMode -> appState.operatingMode -> appState.mode -> tier mapping -> fallback.
 *
 * @param {object} [params]
 * @param {string|null} [params.explicitMode]
 * @param {object|null} [params.appState]
 * @param {string|null} [params.fallbackMode]
 * @returns {{mode:string, label:string, summary:string, source:string, rationale:string}}
 */
export function resolveOperatingModeContext({
    explicitMode = null,
    appState = null,
    fallbackMode = DEFAULT_OPERATING_MODE,
} = {}) {
    const fromExplicit = normalizeOperatingMode(explicitMode);
    if (fromExplicit) {
        const profile = MODE_PROFILES[fromExplicit];
        return {
            mode: profile.mode,
            label: profile.label,
            summary: profile.summary,
            source: 'explicit-mode',
            rationale: `Mode set explicitly to ${profile.label}.`,
        };
    }

    const fromAppStateMode =
        normalizeOperatingMode(appState?.operatingMode) || normalizeOperatingMode(appState?.mode);
    if (fromAppStateMode) {
        const profile = MODE_PROFILES[fromAppStateMode];
        return {
            mode: profile.mode,
            label: profile.label,
            summary: profile.summary,
            source: 'app-state',
            rationale: `Mode derived from app state (${profile.label}).`,
        };
    }

    const tier = String(appState?.subscriptionTier || '').toLowerCase();
    const fromTier = _TIER_TO_MODE[tier] || null;
    if (fromTier) {
        const profile = MODE_PROFILES[fromTier];
        return {
            mode: profile.mode,
            label: profile.label,
            summary: profile.summary,
            source: 'subscription-tier',
            rationale: `Mode mapped from subscription tier (${tier || 'unknown'}) to ${profile.label}.`,
        };
    }

    const fallback = MODE_PROFILES[normalizeOperatingMode(fallbackMode) || DEFAULT_OPERATING_MODE];
    return {
        mode: fallback.mode,
        label: fallback.label,
        summary: fallback.summary,
        source: 'fallback',
        rationale: `Mode defaulted to ${fallback.label}.`,
    };
}

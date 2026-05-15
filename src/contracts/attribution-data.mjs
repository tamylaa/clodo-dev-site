/**
 * Attribution data contract helpers used by Data Health attribution surfaces.
 */

export const ATTRIBUTION_MODELS = Object.freeze({
    FIRST_TOUCH: 'first_touch',
    LAST_TOUCH: 'last_touch',
    LINEAR: 'linear',
    TIME_DECAY: 'time_decay',
    POSITION_BASED: 'position_based',
    OBSERVED: 'observed',
});

export const ATTRIBUTION_EVENTS = Object.freeze({
    TOUCH_OBSERVED: 'attribution.touch_observed',
    CONVERSION_OBSERVED: 'attribution.conversion_observed',
    CREDIT_COMPUTED: 'attribution.credit_computed',
});

export const ATTRIBUTION_REQUIRED_FIELDS = Object.freeze({
    [ATTRIBUTION_EVENTS.TOUCH_OBSERVED]: ['touchId', 'tenantId', 'contactKey', 'channel', 'source', 'touchTs'],
    [ATTRIBUTION_EVENTS.CONVERSION_OBSERVED]: ['conversionId', 'tenantId', 'contactKey', 'conversionType', 'conversionTs'],
    [ATTRIBUTION_EVENTS.CREDIT_COMPUTED]: ['tenantId', 'conversionId', 'touchId', 'modelName', 'creditWeight'],
});

export function validateAttributionEventShape(eventType, data = {}) {
    const required = ATTRIBUTION_REQUIRED_FIELDS[eventType] || [];
    const missing = [];
    for (const key of required) {
        const value = data[key];
        if (value === undefined || value === null || value === '') {
            missing.push(key);
        }
    }
    return {
        ok: missing.length === 0,
        missing,
    };
}

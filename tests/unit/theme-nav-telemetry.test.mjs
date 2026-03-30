import { describe, it, expect } from 'vitest';

import { getThemeCode } from '../../src/visualization/cockpit/modules/theme.mjs';

describe('cockpit theme nav telemetry', () => {
    it('emits nav events to the cockpit telemetry endpoint', () => {
        const code = getThemeCode();

        expect(code).toContain("/api/my/nav-event");
        expect(code).toContain('navigator.sendBeacon');
        expect(code).toContain('window.trackCockpitNav');
    });

    it('binds delegated click tracking for overflow actions', () => {
        const code = getThemeCode();

        expect(code).toContain("[data-nav-target]");
        expect(code).toContain('data-nav-destination');
        expect(code).toContain('window.__cockpitNavTrackingBound');
    });
});
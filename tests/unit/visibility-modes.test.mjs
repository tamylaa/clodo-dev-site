import { describe, it, expect } from 'vitest';

import {
    DEFAULT_OPERATING_MODE,
    getModeProfile,
    normalizeOperatingMode,
    resolveOperatingModeContext,
} from '../../src/config/visibility-modes.mjs';

describe('visibility operating modes', () => {
    it('normalizes known mode values', () => {
        expect(normalizeOperatingMode('Growth')).toBe('growth');
        expect(normalizeOperatingMode('  essential ')).toBe('essential');
        expect(normalizeOperatingMode('unknown')).toBeNull();
    });

    it('resolves mode from explicit input first', () => {
        const mode = resolveOperatingModeContext({
            explicitMode: 'growth',
            appState: { subscriptionTier: 'free', operatingMode: 'essential' },
        });

        expect(mode.mode).toBe('growth');
        expect(mode.source).toBe('explicit-mode');
    });

    it('maps subscription tier to progressive operating modes', () => {
        expect(resolveOperatingModeContext({ appState: { subscriptionTier: 'free' } }).mode).toBe(
            'essential'
        );
        expect(resolveOperatingModeContext({ appState: { subscriptionTier: 'starter' } }).mode).toBe(
            'survival'
        );
        expect(resolveOperatingModeContext({ appState: { subscriptionTier: 'growth' } }).mode).toBe(
            'sustenance'
        );
        expect(resolveOperatingModeContext({ appState: { subscriptionTier: 'pro' } }).mode).toBe(
            'growth'
        );
    });

    it('falls back to default operating mode when no inputs are provided', () => {
        const mode = resolveOperatingModeContext();
        expect(mode.mode).toBe(DEFAULT_OPERATING_MODE);
        expect(getModeProfile(mode.mode).label).toBeTruthy();
    });
});

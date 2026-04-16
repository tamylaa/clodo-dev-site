import { describe, it, expect } from 'vitest';

import { computeCockpitData } from '../../src/visualization/cockpit/cockpit-renderer.mjs';
import { buildHeader } from '../../src/visualization/cockpit/components/header.mjs';

describe('cockpit meta and header active property', () => {
    it('computeCockpitData exposes activePropertyDomain in meta', () => {
        const computed = computeCockpitData({
            consolidatedData: {
                summary: { totalClicks: 10, totalImpressions: 100 },
                metadata: { extractedAt: '2026-03-30T00:00:00.000Z', dimensions: {} },
                gsc: { pages: [{ page: 'https://example.com/' }] },
            },
            tenantInfo: {
                domain: 'example.com',
                displayName: 'example.com',
                selectedPropertyDomain: 'blog.example.com',
            },
            branding: { productName: 'Visibility Engine' },
            recommendationBatches: [],
        });

        expect(computed.meta.activePropertyDomain).toBe('blog.example.com');
    });

    it('computeCockpitData exposes selectedPropertySiteUrl and normalized availableProperties', () => {
        const computed = computeCockpitData({
            consolidatedData: {
                summary: { totalClicks: 10, totalImpressions: 100 },
                metadata: { extractedAt: '2026-03-30T00:00:00.000Z', dimensions: {} },
                gsc: { pages: [{ page: 'https://example.com/' }] },
            },
            tenantInfo: {
                domain: 'example.com',
                displayName: 'example.com',
                selectedPropertyDomain: 'blog.example.com',
                selectedPropertySiteUrl: 'sc-domain:blog.example.com',
                availableProperties: [
                    { siteUrl: 'sc-domain:example.com', domain: 'example.com' },
                    { siteUrl: 'sc-domain:blog.example.com' },
                ],
            },
            branding: { productName: 'Visibility Engine' },
            recommendationBatches: [],
        });

        expect(computed.meta.activePropertySiteUrl).toBe('sc-domain:blog.example.com');
        expect(computed.meta.availableProperties).toEqual([
            { siteUrl: 'sc-domain:example.com', domain: 'example.com' },
            { siteUrl: 'sc-domain:blog.example.com', domain: 'blog.example.com' },
        ]);
    });

    it('computeCockpitData exposes operating mode metadata', () => {
        const computed = computeCockpitData({
            consolidatedData: {
                summary: { totalClicks: 10, totalImpressions: 100 },
                metadata: { extractedAt: '2026-03-30T00:00:00.000Z', dimensions: {} },
                gsc: { pages: [{ page: 'https://example.com/' }] },
            },
            appState: {
                subscriptionTier: 'growth',
            },
            recommendationBatches: [],
        });

        expect(computed.meta.operatingMode).toBe('sustenance');
        expect(computed.meta.operatingModeLabel).toBe('Sustenance');
        expect(computed.meta.operatingModeRationale).toContain('subscription tier');
    });

    it('buildHeader renders active property badge when present', () => {
        const html = buildHeader(
            {
                productName: 'Visibility Engine',
                siteUrl: 'https://example.com',
                siteDomain: 'example.com',
                activePropertyDomain: 'blog.example.com',
            },
            { available: true, connectionMethod: 'http' },
            { isAuthenticated: true, logoutUrl: '/my/logout' }
        );

        expect(html).toContain('title="Active property"');
        expect(html).toContain('blog.example.com');
    });

    it('buildHeader omits duplicate active property badge when it matches siteDomain', () => {
        const html = buildHeader(
            {
                productName: 'Visibility Engine',
                siteUrl: 'https://example.com',
                siteDomain: 'example.com',
                activePropertyDomain: 'example.com',
            },
            { available: true, connectionMethod: 'http' },
            { isAuthenticated: true, logoutUrl: '/my/logout' }
        );

        expect(html).not.toContain('title="Active property"');
    });

    it('buildHeader renders a property selector when multiple properties are available', () => {
        const html = buildHeader(
            {
                productName: 'Visibility Engine',
                siteUrl: 'https://example.com',
                siteDomain: 'example.com',
                activePropertyDomain: 'blog.example.com',
                activePropertySiteUrl: 'sc-domain:blog.example.com',
                availableProperties: [
                    { siteUrl: 'sc-domain:example.com', domain: 'example.com' },
                    { siteUrl: 'sc-domain:blog.example.com', domain: 'blog.example.com' },
                ],
            },
            { available: true, connectionMethod: 'http' },
            { isAuthenticated: true, logoutUrl: '/my/logout' }
        );

        expect(html).toContain('id="property-selector"');
        expect(html).toContain('onchange="switchProperty(this.value)"');
        expect(html).toContain('<option value="sc-domain:example.com"');
        expect(html).toContain('<option value="sc-domain:blog.example.com" selected>');
        expect(html).not.toContain('title="Active property"');
    });

    it('buildHeader keeps badge fallback when only one property exists', () => {
        const html = buildHeader(
            {
                productName: 'Visibility Engine',
                siteUrl: 'https://example.com',
                siteDomain: 'example.com',
                activePropertyDomain: 'blog.example.com',
                availableProperties: [{ siteUrl: 'sc-domain:blog.example.com', domain: 'blog.example.com' }],
            },
            { available: true, connectionMethod: 'http' },
            { isAuthenticated: true, logoutUrl: '/my/logout' }
        );

        expect(html).not.toContain('id="property-selector"');
        expect(html).toContain('title="Active property"');
    });

    it('buildHeader omits active property badge when absent', () => {
        const html = buildHeader(
            {
                productName: 'Visibility Engine',
                siteUrl: 'https://example.com',
                siteDomain: 'example.com',
            },
            { available: false },
            { isAuthenticated: true, logoutUrl: '/my/logout' }
        );

        expect(html).not.toContain('title="Active property"');
    });

    it('buildHeader renders operating mode badge when mode metadata is present', () => {
        const html = buildHeader(
            {
                productName: 'Visibility Engine',
                siteUrl: 'https://example.com',
                siteDomain: 'example.com',
                operatingMode: 'survival',
                operatingModeLabel: 'Survival',
                operatingModeRationale: 'Mode mapped from subscription tier (starter) to Survival.',
            },
            { available: true, connectionMethod: 'http' },
            { isAuthenticated: true, logoutUrl: '/my/logout' }
        );

        expect(html).toContain('Mode: Survival');
        expect(html).toContain('mode-badge');
    });

    it('buildHeader tags overflow actions for nav telemetry', () => {
        const html = buildHeader(
            {
                productName: 'Visibility Engine',
                siteUrl: 'https://example.com',
                siteDomain: 'example.com',
            },
            { available: true, connectionMethod: 'http' },
            { isAuthenticated: true, logoutUrl: '/my/logout' }
        );

        expect(html).toContain('data-nav-target="settings"');
        expect(html).toContain('data-nav-target="shares"');
        expect(html).toContain('data-nav-target="refer"');
        expect(html).toContain('data-nav-target="billing"');
        expect(html).toContain('data-nav-target="scan-pages"');
        expect(html).toContain('data-nav-target="export-share"');
    });
});

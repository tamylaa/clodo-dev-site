/**
 * Tests for the scheduled cron handler and app-shell enhancements.
 * Covers WS6 blocker fix #6 (cron) and upgrade prompt UI.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { matchRoute } from '../../src/api/routes.mjs';
import { renderAppShell } from '../../src/frontend/app-shell.mjs';

describe('App Shell Enhancements', () => {
  const env = { SHOPIFY_API_KEY: 'test-key-123' };
  const shop = 'test-store.myshopify.com';

  describe('renderAppShell', () => {
    it('renders full HTML with app bridge', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('shopify-api-key');
      expect(html).toContain('test-key-123');
      expect(html).toContain('app-bridge.js');
    });

    it('includes navigation buttons', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('data-page="dashboard"');
      expect(html).toContain('data-page="products"');
      expect(html).toContain('data-page="improvements"');
      expect(html).toContain('data-page="settings"');
    });

    it('includes upgrade prompt function', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('renderUpgradePrompt');
      expect(html).toContain('upgradeRequired');
      expect(html).toContain('upgradePlan');
    });

    it('includes sparkline chart renderer', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('renderSparkline');
      expect(html).toContain('renderTrendCard');
      expect(html).toContain('<polyline');
    });

    it('includes GSC connection message handler', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('gsc-connected');
      expect(html).toContain('addEventListener');
      expect(html).toContain('message');
    });

    it('handles 403 errors with upgrade prompt on improvements page', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('err.upgradeRequired');
      expect(html).toContain('renderUpgradePrompt');
    });

    it('includes trend grid CSS', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('trend-grid');
    });

    it('includes connectGsc function', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain('function connectGsc()');
      expect(html).toContain('/shopify/api/connect-gsc');
    });

    it('escapes shop name in script', () => {
      const html = renderAppShell(shop, env);
      expect(html).toContain(JSON.stringify(shop));
    });
  });
});

describe('Scheduled Handler Import', () => {
  it('index.mjs exports default with fetch and scheduled', async () => {
    // Dynamic import to verify structure
    const mod = await import('../../src/index.mjs');
    const worker = mod.default;
    expect(worker).toBeDefined();
    expect(typeof worker.fetch).toBe('function');
    expect(typeof worker.scheduled).toBe('function');
  });
});

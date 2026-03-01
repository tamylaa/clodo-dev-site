#!/usr/bin/env node
/**
 * Minimal chart debug — figure out exactly which window functions exist
 * and whether the explore-charts closure D has real data.
 */
import { chromium } from 'playwright';

const browser = await chromium.launch();
const ctx = await browser.newContext({
  storageState: 'tests/e2e/storageState.json',
});
const page = await ctx.newPage();

const errors = [];
page.on('pageerror', err => errors.push(err.message));

await page.goto('https://visibility.clodo.dev/my', { waitUntil: 'load' });
await page.waitForTimeout(3000);

const result = await page.evaluate(() => {
  // Check all relevant window functions
  const fns = {};
  const names = [
    'renderMiniTrendChart', 'setChartRange', 'setChartView',
    'renderExploreCharts', 'annotateTrendChart',
    'initializeProgressiveLoading', 'switchView',
    'renderMiniTrendChart', 'showToast',
  ];
  for (const n of names) fns[n] = typeof window[n];

  // Check D binding  
  const D = window.__cockpitData;
  const dInfo = D ? {
    keys: Object.keys(D).slice(0, 20),
    kpiTrendExists: !!D.kpiTrend,
    kpiTrendHasData: D.kpiTrend?.hasData,
    kpiTrendDays: D.kpiTrend?.days?.length,
  } : 'NOT SET';

  // Check if the IIFE executed by checking closure-scoped vars
  // The explore-charts module defines __chartViewMode but we can't access it.
  // Instead check the wrapper function
  const wrapperBody = window.renderMiniTrendChart?.toString();

  // Try actually calling with error capture
  let callError = null;
  try {
    // Make container visible
    const skeleton = document.getElementById('mini-trend-skeleton');
    const container = document.getElementById('mini-trend-container');
    if (skeleton) skeleton.style.display = 'none';
    if (container) container.style.display = 'block';
    
    // Call render
    if (window.renderMiniTrendChart) window.renderMiniTrendChart();
  } catch (e) {
    callError = e.message;
  }

  const chartEl = document.getElementById('mini-trend-chart');
  
  return {
    fns,
    dInfo,
    wrapperBody: wrapperBody?.substring(0, 300),
    callError,
    chartHtml: chartEl?.innerHTML?.substring(0, 200) || 'EMPTY',
    hasSvg: !!chartEl?.querySelector('svg'),
    errors: [],
  };
});

console.log(JSON.stringify(result, null, 2));
console.log('\nPage errors:', errors);

await browser.close();

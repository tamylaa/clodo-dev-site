#!/usr/bin/env node
import { chromium } from 'playwright';

const storageState = 'tests/e2e/storageState.json';
const url = 'https://visibility.clodo.dev/my';

const browser = await chromium.launch();
const ctx = await browser.newContext({ storageState });
const page = await ctx.newPage();

const consoleMessages = [];
page.on('console', msg => {
  consoleMessages.push(`${msg.type()}: ${msg.text()}`);
});
const pageErrors = [];
page.on('pageerror', err => {
  pageErrors.push(err.message);
});

// Listen for load event and track script execution
await page.goto(url, { waitUntil: 'load' });
// Wait for DOMContentLoaded + defer scripts + progressive loading timeouts
await page.waitForTimeout(3000);

const title = await page.title();
console.log('\n=== PAGE STATE ===');
console.log('Title:', title);

// Check key elements
const hasSvg = await page.$('#mini-trend-chart svg');
console.log('Has #mini-trend-chart svg:', !!hasSvg);

const container = await page.$('#mini-trend-container');
const display = container
  ? await container.evaluate(el => getComputedStyle(el).display)
  : 'NO CONTAINER';
console.log('Container display:', display);

const skeleton = await page.$('#mini-trend-skeleton');
const skelDisplay = skeleton
  ? await skeleton.evaluate(el => getComputedStyle(el).display)
  : 'NO SKELETON';
console.log('Skeleton display:', skelDisplay);

const chartDiv = await page.$('#mini-trend-chart');
const chartHtml = chartDiv
  ? await chartDiv.evaluate(el => el.innerHTML.substring(0, 300))
  : 'NO CHART DIV';
console.log('Chart innerHTML:', chartHtml);

// Check D data
const dCheck = await page.evaluate(() => {
  const D = window.__cockpitData || {};
  return {
    hasD: !!window.__cockpitData,
    kpiTrend: D.kpiTrend ? {
      hasData: D.kpiTrend.hasData,
      daysCount: D.kpiTrend.days?.length || 0,
      firstDay: D.kpiTrend.days?.[0],
    } : null,
    renderFnExists: typeof window.renderMiniTrendChart === 'function',
    initFnExists: typeof window.initializeProgressiveLoading === 'function',
  };
});
console.log('Data check:', JSON.stringify(dCheck, null, 2));

// Check if DOMContentLoaded already fired
const domState = await page.evaluate(() => document.readyState);
console.log('Document readyState:', domState);

// Try manually calling the init function
const manualInit = await page.evaluate(() => {
  if (window.initializeProgressiveLoading) {
    window.initializeProgressiveLoading();
    return 'called';
  }
  return 'not found';
});
console.log('Manual initializeProgressiveLoading:', manualInit);

// Wait for the timeouts to complete (300ms + 500ms + rAF)
await page.waitForTimeout(1500);

// Recheck
const hasSvgAfter = await page.$('#mini-trend-chart svg');
console.log('\n=== AFTER MANUAL INIT ===');
console.log('Has #mini-trend-chart svg:', !!hasSvgAfter);

const containerAfter = await page.$('#mini-trend-container');
const displayAfter = containerAfter
  ? await containerAfter.evaluate(el => getComputedStyle(el).display)
  : 'NO CONTAINER';
console.log('Container display:', displayAfter);

// Try calling renderMiniTrendChart directly and catch errors
const renderResult = await page.evaluate(() => {
  try {
    const D = window.__cockpitData || {};
    const trend = D.kpiTrend;
    const result = {
      trendExists: !!trend,
      hasData: trend?.hasData,
      daysLength: trend?.days?.length,
      firstDay: trend?.days?.[0],
    };
    
    // Try calling the function
    if (window.renderMiniTrendChart) {
      window.renderMiniTrendChart();
      result.renderCalled = true;
    } else {
      result.renderCalled = false;
    }
    
    // Check the container after render
    const el = document.getElementById('mini-trend-chart');
    result.containerExists = !!el;
    result.containerInnerHTML = el ? el.innerHTML.substring(0, 200) : 'NO ELEMENT';
    result.containerParentDisplay = el ? getComputedStyle(el.parentElement).display : 'N/A';
    
    return result;
  } catch (e) {
    return { error: e.message, stack: e.stack?.substring(0, 500) };
  }
});
console.log('Render result:', JSON.stringify(renderResult, null, 2));

// Also try calling _renderMiniTrendSlice directly
const sliceResult = await page.evaluate(() => {
  try {
    const D = window.__cockpitData || {};
    const trend = D.kpiTrend;
    if (!trend || !trend.days) return { error: 'no trend data' };
    
    // Check the container
    const container = document.getElementById('mini-trend-chart');
    if (!container) return { error: 'no container' };

    // Simulate what renderMiniTrendChart does:
    // It calls _renderMiniTrendSlice(trend.days, viewMode)
    // But _renderMiniTrendSlice is a closure inside the IIFE, not accessible.
    // Let's build the SVG manually to see if it works:
    const days = trend.days;
    const w = 400, h = 100, padL = 30, padR = 40, padT = 6, padB = 18;
    let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img">';
    svg += '<text x="50" y="50" fill="white">Debug: ' + days.length + ' days</text>';
    svg += '</svg>';
    container.innerHTML = svg;

    return { 
      manualSvgSet: true,
      svgExists: !!container.querySelector('svg'),
      innerHTML: container.innerHTML.substring(0, 200),
    };
  } catch (e) {
    return { error: e.message };
  }
});
console.log('Manual SVG test:', JSON.stringify(sliceResult, null, 2));

// Now test: does renderMiniTrendChart clear the innerHTML afterward?
const clearTest = await page.evaluate(() => {
  const container = document.getElementById('mini-trend-chart');
  container.innerHTML = '<svg><text>BEFORE</text></svg>';
  const before = container.innerHTML;
  window.renderMiniTrendChart();
  const after = container.innerHTML;
  return { before: before.substring(0, 100), after: after.substring(0, 100), same: before === after };
});
console.log('Clear test:', JSON.stringify(clearTest, null, 2));

// Deep debug: check what _origRenderMiniChart actually is
const closureTest = await page.evaluate(() => {
  // Directly test if the render logic works when called properly
  const D = window.__cockpitData || {};
  const trend = D.kpiTrend;
  const container = document.getElementById('mini-trend-chart');
  
  // Make container visible
  const parent = document.getElementById('mini-trend-container');
  if (parent) parent.style.display = 'block';
  
  if (!trend || !trend.hasData || !trend.days || trend.days.length < 3 || !container) {
    return { error: 'missing data or container', trend: !!trend, hasData: trend?.hasData };
  }
  
  // Recreate _renderMiniTrendSlice logic manually  
  const days = trend.days;
  const w = 400, h = 100, padL = 30, padR = 40, padT = 6, padB = 18;
  const plotW = w - padL - padR;
  const maxClicks = Math.max(...days.map(d => d.clicks)) || 1;
  const maxImpressions = Math.max(...days.map(d => d.impressions)) || 1;
  
  let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;cursor:crosshair" role="img" id="mini-trend-svg">';
  
  // Build click line path
  let clickPath = '';
  days.forEach((d, i) => {
    const x = padL + (i / (days.length - 1)) * plotW;
    const y = h - padB - (d.clicks / maxClicks) * (h - padT - padB);
    clickPath += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
  });
  svg += '<path d="' + clickPath + '" fill="none" stroke="var(--accent,#3b82f6)" stroke-width="1.5"/>';
  svg += '</svg>';
  
  container.innerHTML = svg;
  
  return {
    svgSet: true,
    hasSvgNow: !!container.querySelector('svg'),
    innerHTML: container.innerHTML.substring(0, 200),
  };
});
console.log('Manual render test:', JSON.stringify(closureTest, null, 2));

// Print page errors
console.log('\n=== PAGE ERRORS ===');
pageErrors.forEach(e => console.log('ERROR:', e));

// Test setChartRange directly — it accesses D.kpiTrend through closure
const setRangeTest = await page.evaluate(() => {
  const el = document.getElementById('mini-trend-chart');
  if (!el) return { error: 'no chart element' };
  
  // Make container visible first
  const container = document.getElementById('mini-trend-container');
  if (container) container.style.display = 'block';
  const skeleton = document.getElementById('mini-trend-skeleton');
  if (skeleton) skeleton.style.display = 'none';
  
  // Clear the chart
  el.innerHTML = '';
  
  // Call setChartRange — this uses the closure D, not window.__cockpitData
  if (window.setChartRange) {
    window.setChartRange(90);
  }
  
  return {
    innerHTML: el.innerHTML.substring(0, 200),
    hasSvg: !!el.querySelector('svg'),
    setChartRangeExists: typeof window.setChartRange === 'function',
  };
});
console.log('setChartRange test:', JSON.stringify(setRangeTest, null, 2));

await browser.close();

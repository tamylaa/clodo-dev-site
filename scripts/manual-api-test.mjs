#!/usr/bin/env node
import { spawn } from 'child_process';

const BASE = 'http://127.0.0.1:8787';
const WRANGLER_CMD = 'npx';
const WRANGLER_ARGS = ['wrangler', 'dev', '-c', 'config/wrangler.toml', '--port', '8787'];

function waitForReady(proc, timeout = 30000) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error('Timeout waiting for wrangler')), timeout);
    proc.stdout.on('data', d => { buffer += d.toString(); if (/Ready on/i.test(buffer)) { clearTimeout(timer); resolve(); } });
    proc.stderr.on('data', d => process.stderr.write(d.toString()));
    proc.on('exit', (code) => reject(new Error('wrangler exited: ' + code)));
  });
}

async function run() {
  const proc = spawn(WRANGLER_CMD, WRANGLER_ARGS, { shell: true });
  try {
    await waitForReady(proc, 30000);
    console.log('wrangler ready');

    const seedPayload = { batchId: 'manual-batch-1', recommendations: [{ id: 'manual-rec-1', status: 'generated', title: 'manual', description: 'manual test', category: 'content_optimization', baselineMetrics: { date: new Date(Date.now()-1000*60*60*24*30).toISOString(), impressions: 100, clicks: 5, ctr: 0.05, position: 5 } }] };

    // helper for retrying transient failures
    async function retryFetch(url, opts = {}, retries = 5, baseDelay = 200) {
      for (let i = 0; i < retries; i++) {
        try {
          const res = await fetch(url, opts);
          if (!res.ok) {
            const text = await res.text();
            throw new Error(`HTTP ${res.status}: ${text}`);
          }
          return res;
        } catch (err) {
          console.error(`fetch error (attempt ${i+1}/${retries}) for ${url}:`, err.message || err);
          if (i === retries - 1) throw err;
          await new Promise(r => setTimeout(r, baseDelay * Math.pow(2, i)));
        }
      }
    }

    const s = await retryFetch(`${BASE}/__test/seed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(seedPayload) });
    console.log('seed status', s.status);
    const text = await s.text(); console.log('seed body:', text);

    // small pause to let system settle
    await new Promise(r => setTimeout(r, 300));

    const recs = await retryFetch(`${BASE}/api/actions/recommendations`);
    console.log('recs status', recs.status, await recs.text());

    await retryFetch(`${BASE}/api/actions/view/manual-rec-1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact: 'manual' }) });
    await retryFetch(`${BASE}/api/actions/act/manual-rec-1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'manual', description: 'done' }) });
    await retryFetch(`${BASE}/api/actions/complete/manual-rec-1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes: 'done', completedAt: new Date().toISOString() }) });

    const measure = await retryFetch(`${BASE}/__test/measure`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recId: 'manual-rec-1', baselineMetrics: seedPayload.recommendations[0].baselineMetrics, currentMetrics: { date: new Date().toISOString(), impressions: 150, clicks: 20, ctr: 0.133, position: 3 } }) });
    console.log('measure status', measure.status, await measure.text());

  } catch (err) {
    console.error('Error:', err);
    proc.kill('SIGINT');
    process.exit(2);
  } finally {
    proc.kill('SIGINT');
    process.exit(0);
  }
}

run();

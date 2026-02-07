#!/usr/bin/env node
/**
 * Start wrangler dev, wait for readiness, run `test-endpoints.mjs`, then shut down.
 * Usage: node scripts/start-and-test.mjs
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WRANGLER_CMD = process.env.WRANGLER_CMD || 'npx';
const WRANGLER_ARGS = ['wrangler', 'dev', '-c', 'config/wrangler.toml', '--port', '8787'];
const STARTUP_TIMEOUT = parseInt(process.env.STARTUP_TIMEOUT || '30000', 10);

console.log('Starting wrangler dev...');
const proc = spawn(WRANGLER_CMD, WRANGLER_ARGS, { shell: true });
let ready = false;
let buffer = '';

proc.stdout.on('data', data => {
  const s = data.toString();
  process.stdout.write(s);
  buffer += s;
  // Wrangler prints 'Ready on' when dev server is up
  if (!ready && /Ready on/i.test(buffer)) {
    ready = true;
    runTests();
  }
});
proc.stderr.on('data', data => {
  process.stderr.write(data.toString());
});
proc.on('exit', (code, sig) => {
  console.log(`wrangler exited with ${code || sig}`);
  process.exit(code || 0);
});

// Fail if wrangler doesn't start in time
const timeout = setTimeout(() => {
  if (!ready) {
    console.error('Timeout waiting for wrangler to be ready.');
    proc.kill('SIGINT');
    process.exit(2);
  }
}, STARTUP_TIMEOUT);

async function runTests() {
  clearTimeout(timeout);
  console.log('Running endpoint tests...');
  try {
    const testProc = spawn('node', [path.join(__dirname, 'test-endpoints.mjs')], { stdio: 'inherit' });
    testProc.on('exit', (code) => {
      console.log(`tests finished with code ${code}`);
      // kill wrangler and exit with the test's exit code
      proc.kill('SIGINT');
      setTimeout(() => process.exit(code), 500);
    });
  } catch (err) {
    console.error('Failed to run tests:', err);
    proc.kill('SIGINT');
    process.exit(3);
  }
}

const fs = require('fs');
const path = require('path');

function findFiles(dir, ext) {
  let results = [];
  try {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) results.push(...findFiles(full, ext));
      else if (f.name.endsWith(ext)) results.push(full);
    }
  } catch {}
  return results;
}

// 1. Find onclick handlers in cockpit HTML
const cockpitDir = 'src/visualization/cockpit';
const files = findFiles(cockpitDir, '.mjs');

const onclickRe = /onclick="([^"(]+)\(/g;
const handlers = new Set();
for (const f of files) {
  const content = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = onclickRe.exec(content)) !== null) {
    let fn = m[1].trim();
    // clean up: remove event.preventDefault(); prefixes
    fn = fn.replace(/event\.preventDefault\(\);?\s*/g, '');
    fn = fn.replace(/return false;?\s*/g, '');
    fn = fn.replace(/window\./g, '');
    fn = fn.trim();
    if (fn && !fn.includes('{') && fn.length < 50) {
      handlers.add(fn);
    }
  }
}

// 2. Find defined functions in cockpit-scripts modules
const moduleDir = path.join(cockpitDir, 'modules');
const moduleFiles = findFiles(moduleDir, '.mjs');
const defined = new Set();
const funcDef = /(?:function\s+(\w+)|window\.(\w+)\s*=)/g;
for (const f of moduleFiles) {
  const content = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = funcDef.exec(content)) !== null) {
    defined.add(m[1] || m[2]);
  }
}

console.log('=== onclick handlers referenced in cockpit templates ===');
for (const h of [...handlers].sort()) {
  const exists = defined.has(h) ? 'DEFINED' : 'MISSING?';
  console.log(`  ${exists.padEnd(10)} ${h}`);
}
console.log(`\nTotal handlers: ${handlers.size}`);
console.log(`Defined in modules: ${defined.size}`);

// 3. Find exported functions in src/ that are never imported
console.log('\n=== Checking for unused exports ===');
const srcFiles = findFiles('src', '.mjs');
const jsFiles = findFiles('src', '.js');
const allSrc = [...srcFiles, ...jsFiles];

const exportRe = /export\s+(?:async\s+)?function\s+(\w+)/g;
const allExports = [];
for (const f of allSrc) {
  const content = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = exportRe.exec(content)) !== null) {
    allExports.push({ name: m[1], file: f });
  }
}

// Search for imports of each exported function
let unusedCount = 0;
for (const exp of allExports) {
  let imported = false;
  for (const f of allSrc) {
    if (f === exp.file) continue;
    const content = fs.readFileSync(f, 'utf8');
    if (content.includes(exp.name)) {
      imported = true;
      break;
    }
  }
  if (!imported) {
    // Also check test files
    const testFiles = [...findFiles('tests', '.mjs'), ...findFiles('tests', '.js')];
    for (const f of testFiles) {
      const content = fs.readFileSync(f, 'utf8');
      if (content.includes(exp.name)) {
        imported = true;
        break;
      }
    }
  }
  if (!imported) {
    unusedCount++;
    const rel = exp.file.replace(/\\/g, '/');
    console.log(`  UNUSED: ${exp.name} in ${rel}`);
  }
}
console.log(`\nTotal exported functions: ${allExports.length}`);
console.log(`Unused exports: ${unusedCount}`);

// 4. Check feature flags that are always one value
console.log('\n=== Feature flags in wrangler.toml ===');
const wrangler = fs.readFileSync('config/wrangler.toml', 'utf8');
const varRe = /^(\w+)\s*=\s*"(.+)"/gm;
let vm;
while ((vm = varRe.exec(wrangler)) !== null) {
  const [, key, val] = vm;
  if (val === 'true' || val === 'false') {
    console.log(`  FLAG: ${key} = "${val}"`);
  }
}

// 5. Check env vars referenced in code but not in wrangler
console.log('\n=== Env vars referenced in code but missing from wrangler.toml ===');
const envVarRe = /env\.([A-Z][A-Z_0-9]+)/g;
const codeEnvVars = new Set();
for (const f of allSrc) {
  const content = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = envVarRe.exec(content)) !== null) {
    codeEnvVars.add(m[1]);
  }
}
const wranglerVars = new Set();
// KV bindings
const kvRe = /binding\s*=\s*"(\w+)"/g;
while ((vm = kvRe.exec(wrangler)) !== null) wranglerVars.add(vm[1]);
// vars
const varsRe = /^([A-Z][A-Z_0-9]+)\s*=/gm;
while ((vm = varsRe.exec(wrangler)) !== null) wranglerVars.add(vm[1]);
// services
const svcRe = /binding\s*=\s*"(\w+)"/g;
while ((vm = svcRe.exec(wrangler)) !== null) wranglerVars.add(vm[1]);
// Add known secrets
['ADMIN_TOKEN','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','PAGESPEED_API_KEY','EMAIL_API_KEY',
 'STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET',
 'RAZORPAY_WEBHOOK_SECRET','TEST_KEY'].forEach(s => wranglerVars.add(s));

for (const v of [...codeEnvVars].sort()) {
  if (!wranglerVars.has(v)) {
    console.log(`  MISSING: ${v}`);
  }
}

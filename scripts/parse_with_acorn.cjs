const fs = require('fs');
const acorn = require('acorn');
const src = fs.readFileSync('out_cockpit.js','utf8');
try {
  acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script' });
  console.log('Parsed OK');
} catch (err) {
  console.error('Parse error:', err.message);
  if (err.loc) console.error('at', err.loc.line + ':' + err.loc.column);
  process.exit(1);
}
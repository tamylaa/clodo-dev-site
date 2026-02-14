const fs = require('fs');
const s = fs.readFileSync(require('path').resolve(__dirname, '..', 'out_cockpit.js'), 'utf8');
let state = 'code';
let esc = false;
let stack = [];
let line = 1, col = 0;
for (let i = 0; i < s.length; i++) {
  const ch = s[i];
  if (ch === '\n') { line++; col = 0; }
  col++;
  if (state === 'code') {
    if (ch === "'") { state = 'single'; stack.push({ type: 'single', line, col }); }
    else if (ch === '"') { state = 'double'; stack.push({ type: 'double', line, col }); }
    else if (ch === '`') { state = 'template'; stack.push({ type: 'template', line, col }); }
  } else if (state === 'single') {
    if (esc) { esc = false; }
    else if (ch === '\\') { esc = true; }
    else if (ch === "'") { stack.pop(); state = 'code'; }
  } else if (state === 'double') {
    if (esc) { esc = false; }
    else if (ch === '\\') { esc = true; }
    else if (ch === '"') { stack.pop(); state = 'code'; }
  } else if (state === 'template') {
    if (esc) { esc = false; }
    else if (ch === '\\') { esc = true; }
    else if (ch === '`') { stack.pop(); state = 'code'; }
  }
}
if (stack.length) {
  console.log('Unclosed string(s) detected. First open:', stack[0]);
} else {
  console.log('No unterminated string literals found.');
}

#!/usr/bin/env node

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const ROOT = join(process.cwd(), 'src', 'visualization', 'cockpit');
const MAX_ONCLICK = Number(process.env.MAX_COCKPIT_INLINE_ONCLICK || 700);
const MAX_STYLE_ATTR = Number(process.env.MAX_COCKPIT_INLINE_STYLE_ATTR || 300);

const EXTS = new Set(['.js', '.mjs', '.ts', '.tsx']);

function walk(dir, out = []) {
    for (const entry of readdirSync(dir)) {
        const fullPath = join(dir, entry);
        const st = statSync(fullPath);
        if (st.isDirectory()) {
            walk(fullPath, out);
            continue;
        }
        if (EXTS.has(extname(fullPath))) {
            out.push(fullPath);
        }
    }
    return out;
}

const onclickPattern = /onclick\s*=\s*['"]/g;
const styleAttrPattern = /style\s*=\s*['"]/g;

let totalOnclick = 0;
let totalStyleAttrs = 0;
const offenders = [];

for (const filePath of walk(ROOT)) {
    const text = readFileSync(filePath, 'utf8');
    const onclickCount = (text.match(onclickPattern) || []).length;
    const styleCount = (text.match(styleAttrPattern) || []).length;

    totalOnclick += onclickCount;
    totalStyleAttrs += styleCount;

    if (onclickCount > 0 || styleCount > 0) {
        offenders.push({ filePath, onclickCount, styleCount });
    }
}

offenders.sort(
    (a, b) => b.onclickCount + b.styleCount - (a.onclickCount + a.styleCount)
);

console.log('Cockpit inline budget report');
console.log(`- onclick: ${totalOnclick}/${MAX_ONCLICK}`);
console.log(`- style attributes: ${totalStyleAttrs}/${MAX_STYLE_ATTR}`);
for (const row of offenders.slice(0, 25)) {
    console.log(`- ${row.filePath}: onclick=${row.onclickCount}, style=${row.styleCount}`);
}

if (totalOnclick > MAX_ONCLICK || totalStyleAttrs > MAX_STYLE_ATTR) {
    console.error('ERROR: Cockpit inline budget exceeded.');
    process.exit(1);
}

console.log('Cockpit inline budget gate passed.');

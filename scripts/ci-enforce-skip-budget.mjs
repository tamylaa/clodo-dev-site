#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const TEST_ROOT = join(process.cwd(), 'tests');
const MAX_SKIPS = Number(process.env.MAX_TEST_SKIPS || 45);
const MAX_TODOS = Number(process.env.MAX_TEST_TODOS || 0);

const TEST_EXTS = new Set(['.js', '.mjs', '.ts', '.tsx']);

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        const st = statSync(path);
        if (st.isDirectory()) {
            walk(path, out);
            continue;
        }
        if (TEST_EXTS.has(extname(path)) && (name.includes('.test.') || name.includes('.spec.'))) {
            out.push(path);
        }
    }
    return out;
}

const skipPatterns = [/\b(?:test|it|describe)\.skip\s*\(/g, /\btest\.fixme\s*\(/g];
const todoPatterns = [/\b(?:test|it|describe)\.todo\s*\(/g];

let skips = 0;
let todos = 0;
const offenders = [];

for (const file of walk(TEST_ROOT)) {
    const text = readFileSync(file, 'utf8');

    let fileSkips = 0;
    let fileTodos = 0;

    for (const pattern of skipPatterns) {
        fileSkips += (text.match(pattern) || []).length;
    }
    for (const pattern of todoPatterns) {
        fileTodos += (text.match(pattern) || []).length;
    }

    skips += fileSkips;
    todos += fileTodos;

    if (fileSkips > 0 || fileTodos > 0) {
        offenders.push({ file, skips: fileSkips, todos: fileTodos });
    }
}

console.log(`Skip budget: ${skips}/${MAX_SKIPS}`);
console.log(`Todo budget: ${todos}/${MAX_TODOS}`);

for (const entry of offenders.slice(0, 30)) {
    console.log(`- ${entry.file}: skip=${entry.skips}, todo=${entry.todos}`);
}

if (skips > MAX_SKIPS || todos > MAX_TODOS) {
    console.error('ERROR: Test skip/todo budget exceeded.');
    process.exit(1);
}

console.log('Skip/todo budget gate passed.');

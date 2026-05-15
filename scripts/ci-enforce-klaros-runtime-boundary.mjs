#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const sourceRoot = path.join(root, 'src');
const allowedExtensions = new Set(['.js', '.mjs', '.ts', '.tsx']);

function collectFiles(directory, bucket = []) {
    if (!fs.existsSync(directory)) {
        return bucket;
    }

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const absolutePath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            collectFiles(absolutePath, bucket);
            continue;
        }
        if (!allowedExtensions.has(path.extname(entry.name))) {
            continue;
        }
        bucket.push(absolutePath);
    }

    return bucket;
}

function toRelative(filePath) {
    return path.relative(root, filePath).replace(/\\/g, '/');
}

function isCommentLikeLine(line) {
    const trimmed = line.trim();
    return (
        trimmed.startsWith('//') ||
        trimmed.startsWith('/*') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('*/')
    );
}

const directBindingPattern = /\benv\.(MATRIKZ|GROWTH_AGENT)\s*(?:\?\.)?\s*fetch\s*\(/;
const directFetchUrlPattern = /\b(?:fetch|Request)\s*\([^\n]*https?:\/\/[^'"`\s]*(matrikz|growth-agent)/i;
const directRuntimeEnvPattern = /\benv\.(?:MATRIKZ_URL|MATRIKZ_BASE_URL|GROWTH_AGENT_URL|GROWTH_AGENT_BASE_URL)\b/;

const violations = [];

for (const filePath of collectFiles(sourceRoot)) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (!line || isCommentLikeLine(line)) {
            continue;
        }

        if (directBindingPattern.test(line)) {
            violations.push({
                file: toRelative(filePath),
                line: index + 1,
                rule: 'no-direct-growth-agent-service-binding',
                snippet: line.trim(),
            });
            continue;
        }

        if (directFetchUrlPattern.test(line)) {
            violations.push({
                file: toRelative(filePath),
                line: index + 1,
                rule: 'no-direct-growth-agent-fetch-url',
                snippet: line.trim(),
            });
            continue;
        }

        if (directRuntimeEnvPattern.test(line) && /\b(fetch|Request)\s*\(/.test(line)) {
            violations.push({
                file: toRelative(filePath),
                line: index + 1,
                rule: 'no-direct-growth-agent-runtime-env-routing',
                snippet: line.trim(),
            });
        }
    }
}

if (violations.length > 0) {
    console.error('[ci:klaros:runtime-boundary] FAILED: direct analytics -> growth-agent runtime calls detected.');
    console.error('[ci:klaros:runtime-boundary] Route these interactions through visibility-marketing to avoid runtime circular coupling.');
    for (const violation of violations) {
        console.error(` - ${violation.file}:${violation.line} [${violation.rule}] ${violation.snippet}`);
    }
    process.exit(1);
}

console.log('[ci:klaros:runtime-boundary] Passed: analytics runtime routes through visibility-marketing only.');

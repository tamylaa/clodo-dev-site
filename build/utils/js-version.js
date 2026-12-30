/**
 * Version the imports between our own JS modules.
 *
 * Every *.js file is served with a one-year immutable cache. Entry scripts have
 * a content hash in their name, but the modules they import do not
 * (./ui/navigation-component.js), so a returning visitor could run a new
 * main.js against year-old modules. One version for all of them, made from all
 * of the source, also keeps each module loaded once under one URL.
 */
import { createHash } from 'crypto';
import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const walk = dir => readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]))
    .filter(file => file.endsWith('.js'))
    .sort();

let version;
export function jsVersion() {
    if (!version) {
        const hash = createHash('sha256');
        for (const file of walk(join('public', 'js'))) hash.update(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
        version = hash.digest('hex').slice(0, 8);
    }
    return version;
}

const RELATIVE_IMPORT = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g;

/** Add ?v=<version> to each relative import in a module */
export const versionImports = code => code.replace(RELATIVE_IMPORT, (_, keyword, quote, file) => `${keyword}${quote}${file}?v=${jsVersion()}${quote}`);

/** The same, for every module in a directory */
export function versionImportsIn(dir) {
    for (const file of walk(dir)) {
        const code = readFileSync(file, 'utf8');
        const next = versionImports(code);
        if (next !== code) writeFileSync(file, next, 'utf8');
    }
}

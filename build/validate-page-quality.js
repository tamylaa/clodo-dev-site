#!/usr/bin/env node
/**
 * Page quality gate. Reads the built pages in dist/ and fails on problems that
 * have reached production before:
 *
 *   npm run validate:pages
 *
 *  - commands and packages that do not exist (npx create-clodo-service, @clodo/cli)
 *  - broken text encoding, and JSON or CSS shown as text
 *  - links to "#" or to an id that is not on the page, and ids used twice
 *  - links to a page that does not exist, that redirects, or that lacks the id
 *  - missing or duplicate head tags and JSON-LD
 *  - forms that nothing handles
 *  - claims about certifications, uptime and cold starts that are not true
 *
 * It checks the pages listed in data/seo/page-meta.json, which are the ones we
 * ask search engines to index.
 */
import { existsSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { distFileFor, htmlToText, loadSeoData } from './steps/page-seo.js';

/** [name, pattern, paths where the text may stay and why] */
const TEXT_RULES = [
    // A page may name these to say that they are not ours
    ['package that does not exist', /create-clodo-service|npm (?:create|init) clodo|@clodo\/\w+/g, { '/docs': 1 }],
    ['command that does not exist', /\bnpx clodo(?=\s)|\bclodo-(?:service|cli) (?:init(?!-config)|dev|build|start|migrate|rollback|logs|test|new|generate|monitor)\b|\bclodo (?:init|dev|deploy|migrate|create|build|new)\b/g, {}],
    ['retired Cloudflare command', /npm create cloudflare|create-cloudflare/g, { '/workers-boilerplate': 1 }],
    ['API that does not exist', /\b(?:WranglerDeployer|ClodoAPI|createClodoApp|ClodoApp|defineClodo\w*)\b|clodo\.(?:deploy|create\w*|config\.js)/g, {}],
    ['broken text encoding', /Ã[\u0080-\u00BF¢©¨±³]|â€|ï¸|ðŸ|Â[·©®]|\uFFFD|📝[‘ˆ]|💺🇸/g, {}],
    ['code shown as text', /"@(?:context|type)"\s*:|^\s*["}\]]{2,},?\s|var\(--[\w-]+\)\s*;?\s*"/g, { '/what-is-edge-computing': 1 }],
    ['template placeholder', /GA_MEASUREMENT_ID|YOUR_[A-Z]+_HERE|lorem ipsum/gi, {}],
    ['false claim: cold starts', /\b(?:zero|no|eliminat\w+) cold[- ]starts?\b|\b0 ?ms cold/gi, { '/pricing': 1 }],
    ['false claim: certification', /\b(?:SOC ?2|PCI[- ]DSS|HIPAA)[^.]{0,20}\b(?:certified|compliant)\b/gi, { '/pricing': 1, '/faq': 1, '/cloudflare-workers-enterprise-features': 1 }],
    // Clodo has no customers to name yet. Add a path here together with the evidence
    ['customer claim without evidence', /\b[\d,]{2,}\+ (?:\w+ )?(?:companies|developers|enterprises|teams|deployments|customers|subscribers|users)\b|\btrusted by\b|\bjoin (?:the )?(?:thousands|hundreds|[\d,]+)\b|\bverified user\b|\bour customers (?:say|love|report)\b|\bteams using clodo\b/gi, {}],
    ['out-of-date fact', /\b(?:200|250|275|300|310)\+ (?:data cent(?:er|re)s|edge locations|cities|locations|PoPs)/gi, {}],
];

/** JSON-LD types we write. Anything else came from an old data file */
const SCHEMA_TYPES = new Set([
    'Organization', 'WebSite', 'SoftwareApplication', 'BreadcrumbList', 'WebPage', 'AboutPage', 'CollectionPage',
    'Article', 'TechArticle', 'BlogPosting', 'FAQPage', 'HowTo', 'ImageObject', 'VideoObject', 'Service',
]);

const count = (html, pattern) => (html.match(pattern) ?? []).length;

/** Problems on one page, as readable lines */
export function checkPage(path, html, meta) {
    const problems = [];
    const head = html.slice(0, html.indexOf('</head>'));
    const body = html.slice(html.indexOf('<body')).replace(/<!--[\s\S]*?-->/g, '');
    const markup = body.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '');
    const text = htmlToText(markup);

    for (const [name, pattern, allowed] of TEXT_RULES) {
        if (allowed[path]) continue;
        const found = [...text.matchAll(pattern)];
        if (found.length) problems.push(`${name}: ${[...new Set(found.map(m => `"${text.slice(Math.max(0, m.index - 25), m.index + m[0].length + 20).trim()}"`))].slice(0, 4).join(', ')}${found.length > 4 ? ` and ${found.length - 4} more` : ''}`);
    }

    const once = {
        '<title>': /<title>/g, 'meta description': /<meta name="description"/g, canonical: /<link rel="canonical"/g,
        'og:title': /property="og:title"/g, 'og:image': /property="og:image"/g, 'twitter:card': /name="twitter:card"/g,
    };
    for (const [name, pattern] of Object.entries(once)) {
        const n = count(head, pattern);
        if (n !== 1) problems.push(`${name} appears ${n} times`);
    }
    for (const [tag, pattern] of Object.entries({ h1: /<h1\b/gi, main: /<main\b/gi })) {
        const n = count(markup, pattern);
        if (n !== 1) problems.push(`<${tag}> appears ${n} times`);
    }
    if (/<title>([^<]*)/.exec(head)?.[1].length > 70) problems.push('title is longer than 70 characters');
    if (html.slice(0, 1024).search(/<meta charset/i) < 0) problems.push('<meta charset> is not in the first 1024 bytes');

    const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    if (twice.length) problems.push(`id used twice: ${twice.slice(0, 6).join(', ')}`);
    const dead = [...new Set([...markup.matchAll(/<a\b[^>]*\shref="#([^"]*)"/g)].map(m => m[1]))].filter(id => !ids.includes(decodeURIComponent(id)));
    if (dead.length) problems.push(`link to a missing id: ${dead.slice(0, 8).map(id => `#${id}`).join(', ')}${dead.length > 8 ? ` and ${dead.length - 8} more` : ''}`);

    const levels = [...markup.replace(/<footer\b[\s\S]*?<\/footer>/gi, '').matchAll(/<h([1-6])\b/gi)].map(m => Number(m[1]));
    const skip = levels.findIndex((level, i) => i > 0 && level > levels[i - 1] + 1);
    if (skip > 0) problems.push(`heading level jumps from h${levels[skip - 1]} to h${levels[skip]}`);

    const forms = [...markup.matchAll(/<form\b[^>]*>/gi)].map(m => m[0]).filter(form => /action="#?"/.test(form));
    if (forms.length) problems.push(`form that nothing handles: ${forms[0].slice(0, 80)}`);
    const images = [...markup.matchAll(/<img\b[^>]*>/gi)].map(m => m[0]).filter(img => !/\salt=/.test(img));
    if (images.length) problems.push(`image without alt text: ${images[0].slice(0, 90)}`);

    const types = [];
    for (const [, json] of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
        try { types.push([].concat(JSON.parse(json)['@type']).join('+')); } catch { problems.push('JSON-LD that does not parse'); }
    }
    const repeated = [...new Set(types.filter((type, i) => types.indexOf(type) !== i))];
    if (repeated.length) problems.push(`JSON-LD type used twice: ${repeated.join(', ')}`);
    if (!types.length) problems.push('no JSON-LD');
    const unknown = types.filter(type => !SCHEMA_TYPES.has(type));
    if (unknown.length) problems.push(`JSON-LD type we do not write: ${unknown.join(', ')}`);

    const unhashed = [...html.matchAll(/<script\b[^>]*\ssrc="(\/js\/[^"]+)"/gi)].map(m => m[1]).filter(src => !/\.[0-9a-f]{8}\.js$/.test(src));
    if (unhashed.length) problems.push(`script without a hash in its name, which browsers keep for a year: ${unhashed.join(', ')}`);
    if (!meta) problems.push('not in data/seo/page-meta.json');
    return problems;
}

/**
 * Links from one page to another, as readable lines.
 * @param {string} html
 * @param {(path: string) => Set<string>|null} idsOf  ids on that page, or null when there is no such page
 * @param {Set<string>} redirects  paths that public/_redirects sends elsewhere
 */
export function checkLinks(html, idsOf, redirects = new Set()) {
    const problems = new Set();
    for (const [, href] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<a\b[^>]*\shref="(\/(?!\/)[^"]*)"/g)) {
        const [, path, id] = /^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/.exec(href);
        const clean = path.replace(/(.)\/$/, '$1');
        if (redirects.has(clean)) { problems.add(`link to a page that redirects: ${href}`); continue; }
        const ids = idsOf(clean);
        if (!ids) problems.add(`link to a page that does not exist: ${href}`);
        else if (id && !ids.has(decodeURIComponent(id))) problems.add(`link to a missing section: ${href}`);
    }
    return [...problems];
}

/** Looks pages and files up in dist/, reading each one once */
function idLookup(dist) {
    const cache = new Map();
    return path => {
        if (!cache.has(path)) {
            const file = [path, `${path}.html`, join(path, 'index.html')].map(name => join(dist, name)).find(name => existsSync(name) && statSync(name).isFile());
            cache.set(path, file ? new Set(file.endsWith('.html') ? [...readFileSync(file, 'utf8').matchAll(/\sid="([^"]+)"/g)].map(m => m[1]) : []) : null);
        }
        return cache.get(path);
    };
}

function readRedirects(file) {
    return new Set(readFileSync(file, 'utf8').split(/\r?\n/).map(line => line.trim().split(/\s+/))
        // Status 200 serves the page in place, so it is not a redirect
        .filter(([from, , status]) => from.startsWith('/') && !/[*:]/.test(from) && status !== '200').map(([from]) => from));
}

function main() {
    const { pages } = loadSeoData();
    const idsOf = idLookup('dist');
    const redirects = readRedirects(join('public', '_redirects'));
    let total = 0;
    for (const [path, meta] of Object.entries(pages)) {
        const html = readFileSync(join('dist', distFileFor(path)), 'utf8');
        const problems = [...checkPage(path, html, meta), ...checkLinks(html, idsOf, redirects)];
        total += problems.length;
        if (problems.length) console.log(`\n${path}\n${problems.map(p => `  - ${p}`).join('\n')}`);
    }
    if (total) {
        console.error(`\n❌ ${total} problem(s) on the pages above`);
        process.exit(1);
    }
    console.log(`✅ ${Object.keys(pages).length} pages passed the quality checks`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

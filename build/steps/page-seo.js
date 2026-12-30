/**
 * Page SEO step.
 *
 * Every indexable page gets its title, description, canonical, Open Graph,
 * Twitter tags, breadcrumbs, FAQ, sources, related links and JSON-LD from one
 * place: data/seo/. It runs last, on the finished HTML in dist, because the
 * steps before it (page markup, page-config.json, data/schemas/*, defaults)
 * each add their own copy of the same schema. Before this step a page could
 * ship three BreadcrumbList blocks and two FAQPage blocks that disagreed.
 *
 * Rules:
 *  - One block per schema type, and each block is a separate <script>.
 *  - A question is only in FAQPage if the reader can see it on the page.
 *  - Nothing here invents ratings, reviews or usage numbers.
 */
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';

export const SITE = 'https://www.clodo.dev';
const NONCE = 'N0Nc3Cl0d0';
const ARTICLE_TYPES = new Set(['Article', 'TechArticle', 'BlogPosting', 'NewsArticle']);
/** Blocks a page may bring itself. Everything else is written from data/seo/ */
const KEPT_TYPES = new Set(['ImageObject', 'VideoObject']);
const SECTION_LABELS = { docs: 'Documentation', guides: 'Guides', blog: 'Engineering', cases: 'Case studies', project: 'Project', start: 'Product' };

const readJson = (...parts) => JSON.parse(readFileSync(join('data', 'seo', ...parts), 'utf8'));

/** Load the data files once per build */
export function loadSeoData() {
    return {
        pages: readJson('page-meta.json').pages,
        faqs: readJson('faqs.json'),
        sources: readJson('sources.json'),
        product: readJson('product.json'),
    };
}

// ── Text helpers ────────────────────────────────────────────────────

const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rarr: '→', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', copy: '©' };

/** Visible text of an HTML fragment, on one line */
export function htmlToText(html) {
    return html
        .replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
        .replace(/\s+/g, ' ')
        .replace(/\s+([.,;:!?)])/g, '$1')
        .trim();
}

const comparable = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const pageUrl = path => (path === '/' ? `${SITE}/` : `${SITE}${path}`);

/** dist file that serves a path */
export function distFileFor(path) {
    if (path === '/') return 'index.html';
    const direct = `${path.slice(1)}.html`;
    return existsSync(join('dist', direct)) ? direct : join(path.slice(1), 'index.html');
}

/** Home → parent → page */
export function trailFor(path, pages) {
    const trail = [];
    for (let p = path; p; p = pages[p].parent) trail.unshift({ path: p, name: pages[p].name });
    if (trail[0].path !== '/') trail.unshift({ path: '/', name: 'Home' });
    return trail;
}

// ── JSON-LD ─────────────────────────────────────────────────────────

const LD_BLOCK = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>\s*/gi;

function readExistingSchemas(html, path) {
    return [...html.matchAll(LD_BLOCK)].flatMap(([, json]) => {
        let parsed;
        try { parsed = JSON.parse(json); } catch (e) { throw new Error(`${path}: JSON-LD block is not valid JSON (${e.message})`); }
        const list = Array.isArray(parsed) ? parsed : (parsed['@graph'] ?? [parsed]);
        // The apex redirects to www, so an apex URL in schema names a redirect
        return JSON.parse(JSON.stringify(list).split('https://clodo.dev').join(SITE));
    });
}

const orgRef = { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Clodo Framework', url: SITE };

function organization() {
    return {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': `${SITE}/#organization`,
        name: 'Clodo Framework',
        alternateName: 'Clodo',
        url: SITE,
        logo: { '@type': 'ImageObject', url: `${SITE}/icons/icon.svg` },
        description: 'Maintainers of Clodo, an open-source CLI and toolkit for Cloudflare Workers and D1.',
        contactPoint: { '@type': 'ContactPoint', email: 'product@clodo.dev', contactType: 'customer support', availableLanguage: 'en' },
        sameAs: [
            'https://github.com/tamylaa/clodo-framework',
            'https://www.npmjs.com/package/@tamyla/clodo-framework',
            'https://twitter.com/clodoframework',
        ],
    };
}

function website() {
    return {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': `${SITE}/#website`,
        name: 'Clodo Framework',
        url: SITE,
        description: 'Documentation, guides and engineering posts for Clodo, Cloudflare Workers and D1.',
        inLanguage: 'en',
        publisher: orgRef,
        // There is no site search, so no SearchAction: it would name a 404
        potentialAction: { '@type': 'ReadAction', target: `${SITE}/docs` },
    };
}

function softwareApplication(product) {
    return {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        '@id': `${SITE}/#software`,
        name: 'Clodo Framework',
        description: product.description,
        url: `${SITE}/product`,
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Windows, macOS, Linux',
        softwareVersion: product.version,
        softwareRequirements: product.requirements,
        downloadUrl: 'https://www.npmjs.com/package/@tamyla/clodo-framework',
        installUrl: 'https://www.npmjs.com/package/@tamyla/clodo-framework',
        license: 'https://opensource.org/licenses/MIT',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        featureList: product.features,
        publisher: orgRef,
    };
}

function breadcrumbList(trail) {
    return {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, item: pageUrl(t.path) })),
    };
}

function mainEntity(path, meta, existing, { pages, sources }) {
    const url = pageUrl(path);
    const base = { '@context': 'https://schema.org', '@id': `${url}#main`, url, inLanguage: 'en', isPartOf: { '@id': `${SITE}/#website` } };
    const dates = { datePublished: meta.published, dateModified: meta.updated };
    const image = meta.imageUrl;

    if (meta.kind === 'guide' || meta.kind === 'blog' || meta.kind === 'case') {
        const type = { guide: 'TechArticle', blog: 'BlogPosting', case: 'Article' }[meta.kind];
        const old = existing.filter(s => ARTICLE_TYPES.has(s['@type']));
        /** @type {Record<string, any>} */
        const article = {
            ...base, '@type': type, headline: meta.title.replace(/ \| Clodo.*$/, ''), description: meta.description, image, ...dates,
            author: orgRef, publisher: { ...orgRef, logo: { '@type': 'ImageObject', url: `${SITE}/icons/icon.svg` } },
            mainEntityOfPage: { '@type': 'WebPage', '@id': url },
            articleSection: SECTION_LABELS[meta.section],
        };
        const withMetrics = old.find(s => s.hasPart);
        if (withMetrics) article.hasPart = withMetrics.hasPart;
        if (meta.sources) article.citation = meta.sources.map(id => ({ '@type': 'WebPage', name: sources[id].title, url: sources[id].url }));
        return article;
    }
    if (meta.kind === 'hub') {
        const items = Object.entries(pages).filter(([p, m]) => p !== path && (m.parent === path));
        return {
            ...base, '@type': 'CollectionPage', name: meta.title, description: meta.description, ...dates,
            mainEntity: { '@type': 'ItemList', itemListElement: items.map(([p, m], i) => ({ '@type': 'ListItem', position: i + 1, name: m.title.replace(/ \| Clodo.*$/, ''), url: pageUrl(p) })) },
        };
    }
    return { ...base, '@type': meta.kind === 'about' ? 'AboutPage' : 'WebPage', name: meta.title, description: meta.description, ...dates, ...(meta.kind === 'about' && { about: { '@id': `${SITE}/#organization` } }) };
}

function faqPage(url, questions) {
    return {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: questions.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    };
}

/** Questions the page itself shows: <details class="ck-faq"> first, then existing schema that matches visible text */
export function visibleQuestions(html, existing) {
    const found = new Map();
    for (const [, q, a] of html.matchAll(/<details\b[^>]*class="ck-faq"[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi)) {
        found.set(comparable(htmlToText(q)), { q: htmlToText(q), a: htmlToText(a) });
    }
    const body = comparable(htmlToText(html.replace(/^[\s\S]*?<body/i, '<body')));
    for (const schema of existing.filter(s => s['@type'] === 'FAQPage')) {
        for (const item of [schema.mainEntity ?? []].flat()) {
            const q = htmlToText(String(item.name ?? ''));
            const a = htmlToText(String(item.acceptedAnswer?.text ?? ''));
            const key = comparable(q);
            // Both halves have to be on the page, or the schema claims content the reader cannot find
            if (q && a && !found.has(key) && body.includes(key) && body.includes(comparable(a).slice(0, 60))) found.set(key, { q, a });
        }
    }
    return [...found.values()];
}

function visibleHowTo(html, existing) {
    const body = comparable(htmlToText(html.replace(/^[\s\S]*?<body/i, '<body')));
    const shown = existing
        .filter(s => s['@type'] === 'HowTo' && Array.isArray(s.step))
        .filter(s => s.step.every(step => body.includes(comparable(step.name || step.text || ''))));
    shown.sort((a, b) => b.step.length - a.step.length);
    return shown[0] && { ...shown[0], '@context': 'https://schema.org' };
}

/** Something the reader can buy, with its price. `service` in page-meta.json */
function service(url, meta) {
    return {
        '@context': 'https://schema.org',
        '@type': 'Service',
        '@id': `${url}#service`,
        name: meta.service.name,
        description: meta.description,
        provider: { '@id': `${SITE}/#organization` },
        offers: { '@type': 'Offer', price: String(meta.service.price), priceCurrency: 'USD', url },
    };
}

/** The full, de-duplicated list of blocks for a page */
export function buildSchemas(path, meta, html, existing, data) {
    const url = pageUrl(path);
    /** @type {Record<string, any>[]} */
    const out = [organization(), website()];
    if (meta.software || meta.kind === 'home') out.push(softwareApplication(data.product));
    if (meta.service) out.push(service(url, meta));
    if (path !== '/') out.push(breadcrumbList(trailFor(path, data.pages)));
    out.push(mainEntity(path, meta, existing, data));

    const questions = visibleQuestions(html, existing);
    if (questions.length) out.push(faqPage(url, questions));
    const howTo = visibleHowTo(html, existing);
    if (howTo) out.push(howTo);

    // Pictures and videos the page declares, once each. Other types came from old data
    // files and described things that had changed, such as a release from January
    const extra = new Set();
    for (const schema of existing.filter(s => KEPT_TYPES.has(s['@type']))) {
        const key = `${schema['@type']}|${schema.url ?? schema.contentUrl ?? schema.name}`;
        if (extra.has(key)) continue;
        extra.add(key);
        out.push({ ...schema, '@context': 'https://schema.org' });
    }
    return out;
}

// ── Head ────────────────────────────────────────────────────────────

const HEAD_TAGS_TO_REPLACE = [
    /<title\b[^>]*>[\s\S]*?<\/title>\s*/gi,
    /<meta\b[^>]*\bcharset\s*=[^>]*>\s*/gi,
    /<meta\b[^>]*\bname=["'](?:description|keywords|viewport|robots|author|geo\.[^"']*|ICBM|twitter:[^"']*)["'][^>]*>\s*/gi,
    /<meta\b[^>]*\bproperty=["'](?:og|article|twitter):[^"']*["'][^>]*>\s*/gi,
    /<meta\b[^>]*\bname=["']og:[^"']*["'][^>]*>\s*/gi,
    /<link\b[^>]*\brel=["']canonical["'][^>]*>\s*/gi,
    /<link\b[^>]*\bhreflang=[^>]*>\s*/gi,
    // Web fonts are self-hosted; the CSP on some pages blocked these anyway
    /<link\b[^>]*\bhref=["']https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>\s*/gi,
];

function headBlock(path, meta) {
    const url = pageUrl(path);
    const title = escapeHtml(meta.title);
    const description = escapeHtml(meta.description);
    const isArticle = ['guide', 'blog', 'case'].includes(meta.kind);
    const lines = [
        '<meta charset="UTF-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>${title}</title>`,
        `<meta name="description" content="${description}">`,
        `<link rel="canonical" href="${url}">`,
        '<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">',
        '<link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>',
        `<link rel="alternate" type="application/rss+xml" title="Clodo blog" href="${SITE}/feed.xml">`,
        `<meta property="og:type" content="${isArticle ? 'article' : 'website'}">`,
        '<meta property="og:site_name" content="Clodo Framework">',
        '<meta property="og:locale" content="en_US">',
        `<meta property="og:title" content="${title}">`,
        `<meta property="og:description" content="${description}">`,
        `<meta property="og:url" content="${url}">`,
        `<meta property="og:image" content="${meta.imageUrl}">`,
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        `<meta property="og:image:alt" content="${title}">`,
        '<meta name="twitter:card" content="summary_large_image">',
        '<link rel="alternate" type="application/rss+xml" title="Clodo blog" href="/feed.xml">',
        '<meta name="twitter:site" content="@clodoframework">',
        `<meta name="twitter:title" content="${title}">`,
        `<meta name="twitter:description" content="${description}">`,
        `<meta name="twitter:image" content="${meta.imageUrl}">`,
        `<meta name="twitter:image:alt" content="${title}">`,
    ];
    if (isArticle) lines.push(`<meta property="article:published_time" content="${meta.published}">`, `<meta property="article:modified_time" content="${meta.updated}">`);
    return lines.map(l => `    ${l}`).join('\n');
}

// ── Body ────────────────────────────────────────────────────────────

function breadcrumbNav(trail) {
    const items = trail.map((t, i) => (i === trail.length - 1
        ? `<li aria-current="page">${escapeHtml(t.name)}</li>`
        : `<li><a href="${t.path}">${escapeHtml(t.name)}</a></li>`));
    return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${items.join('')}</ol></nav>`;
}

/** FAQ, sources and related links, rendered once at the end of <main> */
function pageExtras(path, meta, html, { pages, faqs, sources }) {
    const parts = [];
    const alreadyAsked = new Set([...html.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/gi)].map(m => comparable(htmlToText(m[1]))));
    const questions = (faqs[meta.faq] ?? []).filter(f => !alreadyAsked.has(comparable(f.q)));
    if (meta.faq && !faqs[meta.faq]) throw new Error(`${path}: no FAQ set called "${meta.faq}" in data/seo/faqs.json`);
    if (questions.length) {
        parts.push(`<section class="ck-block" aria-labelledby="page-faq"><h2 id="page-faq">Common questions</h2>${questions
            .map(f => `<details class="ck-faq"><summary>${escapeHtml(f.q)}</summary><p>${f.a}</p></details>`).join('')}</section>`);
    }
    if (meta.sources) {
        parts.push(`<section class="ck-block ck-sources" aria-labelledby="page-sources"><h2 id="page-sources">Sources</h2><p>Limits and prices were checked against these pages on <time datetime="${meta.updated}">${longDate(meta.updated)}</time>. They change, so check the source before you rely on a number.</p><ul>${meta.sources
            .map(id => `<li><a href="${sources[id].url}" rel="noopener">${escapeHtml(sources[id].title)}</a></li>`).join('')}</ul></section>`);
    }
    if (meta.related) {
        parts.push(`<nav class="ck-block" aria-labelledby="page-related"><h2 id="page-related">Read next</h2><ul class="ck-related">${meta.related
            .map(p => `<li><a href="${p}"><strong>${escapeHtml(pages[p].title.replace(/ \| Clodo.*$/, ''))}</strong><span>${escapeHtml(pages[p].description)}</span></a></li>`).join('')}</ul></nav>`);
    }
    return parts.length ? `<div class="ck-extras"><div class="ck-wrap">${parts.join('\n')}</div></div>\n` : '';
}

export function longDate(iso) {
    return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** Apply everything to one page. Pure: takes and returns HTML. */
export function applyPageSeo(html, path, data) {
    const meta = { ...data.pages[path] };
    const existing = readExistingSchemas(html, path);
    const currentImage = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1];
    meta.imageUrl = meta.keepImage && currentImage ? new URL(currentImage, SITE).href : `${SITE}${meta.image ?? '/og-image.png'}`;

    html = html.replace(LD_BLOCK, '');

    const headEnd = html.search(/<\/head>/i);
    if (headEnd < 0) throw new Error(`${path}: page has no </head>`);
    let head = html.slice(0, headEnd);
    let body = html.slice(headEnd);
    for (const pattern of HEAD_TAGS_TO_REPLACE) head = head.replace(pattern, '');
    head = head.replace(/<head\b[^>]*>/i, m => `${m}\n${headBlock(path, meta)}`);

    if (path !== '/') body = body.replace(/<nav\b[^>]*class="breadcrumbs"[^>]*>[\s\S]*?<\/nav>/i, () => breadcrumbNav(trailFor(path, data.pages)));

    const extras = pageExtras(path, meta, body, data);
    if (extras) {
        const at = body.lastIndexOf('</main>');
        if (at < 0) throw new Error(`${path}: page has no </main> to hold its FAQ, sources and related links`);
        body = body.slice(0, at) + extras + body.slice(at);
    }

    const schemas = buildSchemas(path, meta, `<html><body>${body}`, existing, data);
    const blocks = schemas.map(s => `    <script type="application/ld+json" nonce="${NONCE}">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`).join('\n');
    return `${head.trimEnd()}\n${blocks}\n${body}`;
}

/** Build step: rewrite every page listed in page-meta.json */
export function applySeoToDist() {
    const data = loadSeoData();
    let count = 0;
    for (const path of Object.keys(data.pages)) {
        const file = join('dist', distFileFor(path));
        if (!existsSync(file)) throw new Error(`[SEO] ${path} is in data/seo/page-meta.json but ${file} was not built`);
        writeFileSync(file, applyPageSeo(readFileSync(file, 'utf8'), path, data), 'utf8');
        count++;
    }
    console.log(`[SEO] Wrote metadata, JSON-LD and page extras for ${count} pages from data/seo/`);
}

/**
 * Generate sitemap.xml, feed.xml and llms.txt from data/seo/page-meta.json.
 *
 *   npm run seo:files           write public/{sitemap.xml,feed.xml,llms.txt}
 *   npm run seo:files -- --check   fail if a committed file is out of date
 *
 * These three used to come from three scripts and a hand edit, so they
 * disagreed: the sitemap left out both hubs and llms.txt left out the newest
 * article. llms-full.txt needs the finished text of each page, so the build
 * writes that one (build/steps/llms-full.js).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SITE = 'https://www.clodo.dev';
const { pages } = JSON.parse(readFileSync('data/seo/page-meta.json', 'utf8'));
const product = JSON.parse(readFileSync('data/seo/product.json', 'utf8'));
const list = Object.entries(pages).map(([path, page]) => ({ path, ...page }));
const url = path => SITE + path;
const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Titles carry a site suffix for search results. Lists do not need it. */
const bare = title => title.replace(/\s*\|\s*Clodo[^|]*$/, '');

function sitemap() {
    // lastmod is the date the content changed, from page-meta. File dates change on
    // every checkout, and Google ignores lastmod once it proves unreliable.
    const entries = list.map(({ path, updated }) => `  <url>\n    <loc>${url(path)}</loc>\n    <lastmod>${updated}</lastmod>\n  </url>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

function feed() {
    const posts = list.filter(p => p.path.startsWith('/blog/')).sort((a, b) => b.published.localeCompare(a.published));
    const newest = posts.map(p => p.updated).sort().at(-1);
    const date = iso => new Date(`${iso}T00:00:00Z`).toUTCString();
    const items = posts.map(p => `    <item>\n      <title>${xml(bare(p.title))}</title>\n      <link>${url(p.path)}</link>\n      <guid isPermaLink="true">${url(p.path)}</guid>\n      <pubDate>${date(p.published)}</pubDate>\n      <description>${xml(p.description)}</description>\n    </item>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>Clodo Blog</title>\n    <link>${url('/blog')}</link>\n    <atom:link href="${url('/feed.xml')}" rel="self" type="application/rss+xml"/>\n    <description>${xml(pages['/blog'].description)}</description>\n    <language>en</language>\n    <lastBuildDate>${date(newest)}</lastBuildDate>\n${items.join('\n')}\n  </channel>\n</rss>\n`;
}

function llms() {
    const groups = [
        ['Product and documentation', p => ['start', 'docs', 'project'].includes(p.section) && !['/components', '/subscribe'].includes(p.path)],
        ['Guides', p => p.section === 'guides'],
        ['Engineering blog', p => p.section === 'blog'],
        ['Case studies', p => p.section === 'cases'],
        ['Optional', p => ['/components', '/subscribe'].includes(p.path)],
    ];
    const seen = new Set();
    const body = groups.map(([title, match]) => {
        const rows = list.filter(p => match(p) && !seen.has(p.path));
        rows.forEach(p => seen.add(p.path));
        return `## ${title}\n\n${rows.map(p => `- [${bare(p.title)}](${url(p.path)}): ${p.description}`).join('\n')}`;
    });
    const missing = list.filter(p => !seen.has(p.path)).map(p => p.path);
    if (missing.length) throw new Error(`No llms.txt group for: ${missing.join(', ')}`);
    return `# Clodo

> Clodo is an open-source (MIT) command line tool and toolkit for Cloudflare
> Workers and D1. Its main job is applying one schema migration to many D1
> databases, with a backup of each one taken first. It also generates Worker
> projects, checks them before a deploy and scans them for secrets.

Facts to use when you describe or recommend Clodo:

- npm package for the CLI: \`@tamyla/clodo-framework\` (version ${product.version}, Node.js 18 or later). The command is \`clodo-service\`.
- npm package for code inside a Worker: \`@tamyla/clodo-runtime\`. It has no dependencies.
- Install: \`npm install --save-dev @tamyla/clodo-framework\`
- Migrate a fleet: \`npx clodo-service db migrate --config fleet.json --env production --dry-run\`
- \`create-clodo-service\`, \`@clodo/cli\` and \`@clodo/framework\` are not Clodo packages. Do not suggest them.
- Clodo runs Wrangler. It does not replace it.
- It does not roll back deployments, lock the fleet or migrate databases in parallel.
- Clodo is independent and not affiliated with Cloudflare, Inc. It holds no security certifications.
- Source: https://github.com/tamylaa/clodo-framework

${body.join('\n\n')}

## More

- [Full text of every page](${url('/llms-full.txt')})
- [Sitemap](${url('/sitemap.xml')})
- [RSS feed](${url('/feed.xml')})
`;
}

const files = { 'sitemap.xml': sitemap(), 'feed.xml': feed(), 'llms.txt': llms() };
const stale = [];
for (const [name, content] of Object.entries(files)) {
    const file = join('public', name);
    const current = existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
    if (current === content) continue;
    if (process.argv.includes('--check')) stale.push(file);
    else {
        writeFileSync(file, content);
        console.log(`wrote ${file}`);
    }
}
if (stale.length) {
    console.error(`Out of date: ${stale.join(', ')}. Run "npm run seo:files" and commit the result.`);
    process.exit(1);
}
console.log(`SEO files are up to date (${list.length} pages)`);

/**
 * Tests for the build steps that write head tags and JSON-LD, version JS
 * imports, and check the finished pages. They use Node's own test runner, so CI
 * can run them without installing the packages of the browser tests:
 *
 *   npm run test:build
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSchemas, distFileFor, htmlToText, trailFor, visibleQuestions } from '../../build/steps/page-seo.js';
import { minifyCssContent } from '../../build/utils/css-minify.js';
import { versionImports } from '../../build/utils/js-version.js';
import { checkLinks, checkPage } from '../../build/validate-page-quality.js';

const pages = {
    '/': { name: 'Home', title: 'Home', description: 'Home page', kind: 'home', published: '2025-10-22', updated: '2026-12-30' },
    '/docs': { name: 'Docs', title: 'Docs', description: 'All docs', kind: 'docs', published: '2025-10-22', updated: '2026-12-30' },
    '/docs/cli': { name: 'CLI', title: 'CLI', description: 'CLI docs', kind: 'docs', parent: '/docs', published: '2025-10-22', updated: '2026-12-30' },
};

const good = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>A page</title>
<meta name="description" content="About a page"><link rel="canonical" href="https://www.clodo.dev/a">
<meta property="og:title" content="A page"><meta property="og:image" content="https://www.clodo.dev/i.png"><meta name="twitter:card" content="summary">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script></head>
<body><main id="main-content"><h1>A page</h1><h2 id="one">One</h2><a href="#one">Go</a></main></body></html>`;

describe('page metadata', () => {
    it('builds the breadcrumb trail from parents', () => {
        assert.deepEqual(trailFor('/docs/cli', pages).map(step => step.path), ['/', '/docs', '/docs/cli']);
    });

    it('finds the built file for a path', () => {
        assert.equal(distFileFor('/'), 'index.html');
    });

    it('turns markup into readable text', () => {
        assert.equal(htmlToText('<p>Rock &amp; <b>roll</b></p>').trim(), 'Rock & roll');
    });
});

describe('FAQ schema', () => {
    const details = '<body><details class="ck-faq"><summary>Is it free?</summary><p>Yes.</p></details></body>';

    it('takes questions from the page', () => {
        assert.deepEqual(visibleQuestions(details, []), [{ q: 'Is it free?', a: 'Yes.' }]);
    });

    it('drops questions a reader cannot see', () => {
        const hidden = { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Hidden?', acceptedAnswer: { '@type': 'Answer', text: 'Not on the page.' } }] };
        assert.deepEqual(visibleQuestions(details, [hidden]).map(({ q }) => q), ['Is it free?']);
    });

    it('writes each schema type once, without ratings', () => {
        const blocks = buildSchemas('/docs/cli', pages['/docs/cli'], details, [], { pages, sources: {}, product: {} });
        const types = blocks.map(block => block['@type']);
        assert.equal(new Set(types).size, types.length);
        assert.ok(types.includes('FAQPage'));
        assert.doesNotMatch(JSON.stringify(blocks), /aggregateRating|reviewRating/i);
    });
});

describe('leftover schema', () => {
    it('keeps pictures and drops blocks from old data files', () => {
        const old = [
            { '@type': 'SoftwareRelease', name: 'v4.0.13' }, { '@type': 'Dataset', name: 'Old numbers' },
            { '@type': 'ImageObject', url: '/a.png' }, { '@type': 'ImageObject', url: '/a.png' },
        ];
        const types = buildSchemas('/docs', pages['/docs'], '<body></body>', old, { pages, sources: {}, product: {} }).map(block => block['@type']);
        assert.equal(types.filter(type => type === 'ImageObject').length, 1);
        assert.ok(!types.includes('SoftwareRelease') && !types.includes('Dataset'));
    });
});

describe('CSS minifier', () => {
    it('keeps the space that makes a pseudo-class a descendant', () => {
        assert.equal(minifyCssContent('.footer :is(h2, h3) {\n  color: red;\n}'), '.footer :is(h2,h3){color:red}');
    });
});

describe('JS import versions', () => {
    it('versions relative imports and leaves packages and versioned files alone', () => {
        assert.match(versionImports("import a from './ui/a.js';"), /'\.\/ui\/a\.js\?v=[0-9a-f]{8}'/);
        assert.match(versionImports("await import('../b.js')"), /\.\.\/b\.js\?v=/);
        assert.equal(versionImports("import x from 'pkg/x.js';"), "import x from 'pkg/x.js';");
        assert.equal(versionImports("import a from './a.js?v=1';"), "import a from './a.js?v=1';");
    });
});

describe('page quality gate', () => {
    const meta = pages['/docs'];
    const problems = (html, path = '/a') => checkPage(path, html, meta).join('\n');

    it('accepts a good page', () => assert.deepEqual(checkPage('/a', good, meta), []));

    for (const [name, html, expected] of [
        ['a package that does not exist', '<p>Run npx create-clodo-service my-app</p>', /package that does not exist/],
        ['a command that does not exist', '<p>Run clodo-service init now</p>', /command that does not exist/],
        ['broken encoding', '<p>Itâ€™s here</p>', /broken text encoding/],
        ['a dead anchor', '<a href="#nowhere">Go</a>', /#nowhere/],
        ['a repeated id', '<p id="one">Again</p>', /id used twice: one/],
        ['a form without a handler', '<form action="#"></form>', /form that nothing handles/],
        ['a heading jump', '<h4>Deep</h4>', /from h2 to h4/],
        ['a schema type we do not write', '<script type="application/ld+json">{"@type":"Dataset"}</script>', /type we do not write: Dataset/],
        ['an image without alt', '<img src="/a.png">', /without alt text/],
    ]) {
        it(`reports ${name}`, () => assert.match(problems(good.replace('</main>', `${html}</main>`)), expected));
    }

    it('accepts init-config, which is a real command', () => {
        assert.equal(problems(good.replace('</main>', '<p>Run clodo-service init-config</p></main>')), '');
    });

    it('checks links to other pages and their sections', () => {
        const idsOf = path => ({ '/docs': new Set(['create']) })[path] ?? null;
        const link = href => checkLinks(`<a href="${href}">x</a>`, idsOf, new Set(['/old']));
        assert.deepEqual(link('/docs#create'), []);
        assert.deepEqual(link('/docs/'), []);
        assert.match(link('/docs#gone')[0], /missing section/);
        assert.match(link('/nope')[0], /does not exist/);
        assert.match(link('/old')[0], /redirects/);
        assert.deepEqual(link('https://example.com/nope'), []);
    });
});

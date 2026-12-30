# clodo.dev

The source of [www.clodo.dev](https://www.clodo.dev), the website and documentation of [Clodo Framework](https://github.com/tamylaa/clodo-framework).

This repository holds the website only. To use the framework:

```bash
npx -p @tamyla/clodo-framework clodo-service create
```

## Work on the site

You need Node.js 20 or later.

```bash
npm ci
node build/build.js     # builds dist/ in about 30 seconds
npm run serve           # http://localhost:8000
```

| Folder | What is in it |
| --- | --- |
| `public/` | Pages, styles, scripts, `_headers` and `_redirects` |
| `templates/` | Shared parts, such as the navigation and the footer |
| `data/seo/` | Titles, descriptions, dates, sources and FAQs. The build writes head tags and JSON-LD from these |
| `build/` | The build steps and the checks |
| `functions/` | Cloudflare Pages Functions: newsletter signup and analytics |
| `tests/` | Playwright, Vitest and Node tests |

`dist/` is generated. Do not edit it and do not include it in a commit.

## Change or add a page

1. Edit or create the HTML file in `public/`. Use the classes in `public/css/kit.css`.
2. Add the page to `data/seo/page-meta.json`, or update its `updated` date. The build adds the title, description, canonical address, social tags, breadcrumbs and JSON-LD. Do not write them by hand.
3. Run `npm run seo:files` to update `sitemap.xml`, `feed.xml` and `llms.txt`.
4. For a blog post, run `npm run generate:amp` and commit the AMP file.
5. Build, then run the checks.

## Checks

```bash
npm run lint && npm run type-check
npm run test:build       # tests of the build steps
npm run validate:pages   # checks the built pages, see build/validate-page-quality.js
npm run check-links
npm run test:e2e         # Playwright, needs `npm run serve`
```

`validate:pages` fails on commands and packages that do not exist, dead links, broken encoding, duplicate head tags, bad JSON-LD, and claims we cannot support.

## Rules for content

- Test each command and code sample before you publish it.
- Link a source for each number, or say how we measured it.
- Do not add ratings, reviews or customer names without permission.

## Deployment

A pull request to `master` runs `.github/workflows/ci.yml`. Merging it deploys the site to Cloudflare Pages through `.github/workflows/deploy.yml`.

## License

MIT

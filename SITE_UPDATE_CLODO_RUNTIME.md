# Updating the site for @tamyla/clodo-runtime

**Status of this document:** written 2026-12-23; updated 2026-12-24, after
`@tamyla/clodo-framework` 4.7.0 was published. The runtime package is at 0.1.3.
The framework's latest is 4.7.0, which is **not** deprecated; the 99 releases up
to and including 4.6.3 are. Every claim below cites a file and line, and says
what was measured rather than what was assumed. Check the citations before
acting on them — some of this contradicts what the site currently says.

---

## 1. What changed, in one paragraph

`@tamyla/clodo-framework` was one package doing two incompatible jobs. Its entry
point reaches `child_process`, which has no polyfill on Cloudflare Workers even
with `nodejs_compat`, so **no published version of it can be bundled for a
Worker** — verified against nine tarballs spanning 1.0.0 to 4.6.3, and measured
again on the published 4.7.0 tarball: bundling its root entry with esbuild under
`--platform=browser --conditions=worker,browser` fails with 180 errors across 23
distinct Node builtins, among them `child_process`, `fs`, `http`, `readline` and
`tty`. The Worker-facing half has been extracted into a new package,
`@tamyla/clodo-runtime`, which has zero dependencies and whose 26 entry points
are checked against the Workers import graph on every build. The 99 framework
releases up to and including 4.6.3 are deprecated with a message naming that
defect. 4.7.0 is not: it is the same Node-side toolchain, published with a README
that states the split and sends Worker code to the runtime package. The framework
name continues to exist for that toolchain (CLI, scaffolding, deployment), which
is a legitimate thing to install — just never inside a Worker.

| | Package | Install for |
| --- | --- | --- |
| Runs inside a Worker | `@tamyla/clodo-runtime` | KV, R2, D1, Queues, Vectorize, Workers AI, Durable Objects, Analytics, Email |
| Runs in Node | `@tamyla/clodo-framework` | CLI, scaffolding, config validation, deployment |

---

## 2. Things on the site that are now wrong

### 2.1 Install instructions are wrong in two different ways

Since 4.7.0 these fall into two groups, and the fix differs.

**Pinned to a deprecated release.** These emit a deprecation warning on every
install, and will keep doing so however long the page sits there, because an
exact pin cannot self-correct:

- `public/product.html:119` — `npm install @tamyla/clodo-framework@4.0.13`
- `public/product.html:137` — same, in a second code block
- `public/product.html:153` — same, in a third

**Unpinned.** These now resolve to 4.7.0 and no longer warn — so the deprecation
half of this problem has gone away on its own. What remains is that each one
accompanies Worker code, and the package they install still cannot be bundled
into a Worker:

- `public/docs.html:168` — `npm install @tamyla/clodo-framework`
- `public/cloudflare-stream-complete-guide.html:1297` and `:1564`
- `public/cloudflare-workers-development-guide.html:968` — `--save-dev`
- `templates/howto-section.html:4` — "Install Clodo Framework"

Both groups need the same edit where the surrounding example is Worker code:
install `@tamyla/clodo-runtime` instead. Keep the framework install only where
the page is genuinely about the CLI or scaffolding.

### 2.2 Worker examples import from the framework root

These are the specific examples that cannot work, because the root entry is what
pulls in `child_process`:

- `public/cloudflare-workers-development-guide.html:670`, `:1022`, `:1042` —
  `import { Clodo } from '@tamyla/clodo-framework';`
- `public/cloudflare-stream-complete-guide.html:749`, `:1310`, `:1345` —
  `import { ClodoWorker, createStreamToken } from '@tamyla/clodo-framework';`
- `public/blog/stackblitz-integration-journey.html:279`, `:282`, `:350`, and the
  AMP copy at `public/amp/en/blog/stackblitz-integration-journey.amp.html:249`,
  `:252`, `:320` — `createService` from the root

### 2.3 Two documented exports do not exist

Checked against the package source: `ClodoWorker` and `createStreamToken` are
**not exported anywhere**. `Clodo` and `createService` do exist, in
`src/index.js`. So the Stream guide's examples would fail on the import line
even in Node, before the bundling question arises. Whatever those snippets were
based on, it was not this package's public surface.

### 2.4 The site's own dependency is on a deprecated version

`package.json` declares `"@tamyla/clodo-framework": "^4.0.12"`, and the
installed copy in `node_modules` is 4.0.12. Nothing in `scripts/`, `functions/`
or `config/` actually imports it — the only hits are in generated test reports —
so this looks like an unused dependency that exists to make the site "use its
own product". If that is the intent, say so explicitly in a comment; if not,
remove it. Either way `^4.0.12` resolves to a deprecated release and will emit a
warning on every `npm install`.

### 2.5 Version numbers disagree with each other and with npm

- `data/schemas/cloudflare-framework-software.json` publishes
  `"softwareVersion": "1.0.0"`
- `public/product.html` says `v4.0.13`
- `package.json` pins `^4.0.12`
- npm's latest is `4.7.0` (not deprecated), and the runtime package is `0.1.3`

Pick one source of truth. The npm registry is the only one that cannot drift.

### 2.6 Two CLI defects the site will expose, both pre-existing

Found by installing the published 4.7.0 from the registry and running it, not by
reading the source. Both are present in 4.6.3 as well, so neither is new — but
the site documents these commands, so the site is where a reader meets them.

**`clodo-security` does not start.** It is one of three binaries declared in
`package.json`. The published `dist/cli/security-cli.js` imports
`'../src/security/SecurityCLI.js'`, but the build flattens `src/` into `dist/`,
so that path resolves to `dist/src/security/SecurityCLI.js`, which is not in the
tarball. Running it exits with `ERR_MODULE_NOT_FOUND`. The site references
`clodo-security` once; drop that reference until the binary works.

Four deployment modules fail to import for the same reason:
`dist/deployment/orchestration/index.js` (missing `EnterpriseOrchestrator.js`),
`dist/lib/deployment/modules/DeploymentOrchestrator.js`,
`dist/lib/deployment/modules/ValidationManager.js` and
`dist/lib/deployment/orchestration/BaseDeploymentOrchestrator.js`. Of the 568
relative imports in the published `dist/`, 20 do not resolve; 15 of those turned
out to be strings inside code-generator templates, and these 5 are real.

**`clodo-service --version` prints `1.0.0`.** `cli/clodo-service.js:34` and
`cli/clodo-simple.js:20` both hardcode `.version('1.0.0')`. The framework repo's
`check:version` gate scans only `src/`, and only for literals that claim to be
the *current* version, so `1.0.0` sitting in `cli/` evades it twice over. The
site uses `clodo-service` in 72 places; any instruction telling a reader to
check their installed version will mislead them.

---

## 3. The structured data has to change, and not only because of versions

This is the most serious item on the list, and it is not a versioning problem.

`schema/schema-generator.js:173-175` hardcodes:

```js
'ratingValue': '4.8',
'ratingCount': '1974',
'reviewCount': '127',
```

and `data/schemas/cloudflare-framework-software.json` carries
`"aggregateRating": { "ratingValue": "4.8", "reviewCount": "200" }` — note that
the two disagree with each other about the count.

`schema/schema-generator.js:152-154` then emits each entry of
`data/blog/blog-data.json` → `testimonials` as a schema.org `Review` with an
`author` and a `reviewRating`. Those entries are:

| Author | Rating | Quote (opening) |
| --- | --- | --- |
| Sarah K. | 5 | "Migrated our auth service from Lambda in a weekend…" |
| Marcus T. | 5 | "The billing model alone saved us $4k/month…" |
| Dev R. | 5 | "Honestly skeptical at first—sounded too good…" |
| Alex M. | 5 | "The instant 'Try Now' button changed everything…" |

Published as `Review` and `AggregateRating` markup, these are representations to
search engines that 1,974 people rated this software 4.8 out of 5 and that four
named individuals gave specific accounts of using it in production. The package
they describe had, across its entire published history, no version that could be
bundled for the runtime it targets. For scale, the npm registry reports 1,276
downloads for it in the month to 2026-12-22 — so the markup claims more
individual ratings (1,974) than the package had downloads in a month, and
downloads are mostly CI and mirrors rather than people.

I did not write any of this content and I am not going to extend or restyle it.
What needs to happen:

1. **Remove `aggregateRating` entirely** unless there is a real, auditable
   source of ratings. There is no partial fix here: a count of 1,974 is either
   true or it is not.
2. **Remove the `Review` markup**, or replace the testimonials with attributed
   quotes from people who agree to be named and have actually used the package.
3. Keep genuine marketing copy if you want it — a testimonial on a page is
   ordinary marketing. The problem is specifically `Review`/`AggregateRating`
   *structured data*, which asserts to Google that these are verified reviews
   and makes the page eligible for star ratings in search results.

Google's own policy on review snippets prohibits self-serving aggregate ratings
for the entity publishing them, so this is also a live search-penalty risk,
independent of whether the numbers are real.

The same scrub applies to `build/inject-schema.js`, `public/js/core/seo.js` and
`public/product.html`, which all carry `aggregateRating`.

---

## 4. Claims to re-check while you are in there

These are not fabrications, but they are unsubstantiated as written and sit in
the schema `featureList` and across several pages:

- "Zero cold starts with sub-50ms response" — appears on
  `public/clodo-vs-lambda.html`, `public/quick-start.html`,
  `public/framework-comparison.html`,
  `public/cloudflare-workers-cold-start-optimization.html`,
  `public/cloudflare-workers-guide.html` and
  `public/cloudflare-workers-development-guide.html`. "Zero cold starts" is a
  property of the Cloudflare Workers platform, not of this package. Attribute it
  to the platform.
- "TypeScript support with 500+ type definitions" — the runtime package ships 84
  `.d.ts` files. If the 500 figure refers to the framework, measure it and cite
  the measurement; otherwise drop the number and say "typed".
- "Multi-tenant SaaS architecture" and "Automated security validation" — these
  map to code that exists but whose rollback path does not: `executeRollback()`
  throws `TypeError: this.stateManager.executeRollback is not a function`. Do
  not describe deployment orchestration as production-ready on the site until
  that is fixed.

---

## 5. Suggested shape of the change

In priority order, because the first two are correctness and the third is
reputational:

1. **Structured data scrub** (section 3). Highest priority, smallest diff:
   `schema/schema-generator.js`, `data/schemas/cloudflare-framework-software.json`,
   `build/inject-schema.js`, `public/js/core/seo.js`, `public/product.html`.
2. **Fix the install and import instructions** (sections 2.1–2.3). Split every
   code sample into "inside a Worker" → `@tamyla/clodo-runtime/<subpath>`, and
   "in your build or CLI" → `@tamyla/clodo-framework`. Delete the `ClodoWorker`
   and `createStreamToken` examples rather than renaming them — they describe an
   API that never existed, so there is nothing to port.
3. **Add a runtime page.** The package README is the current, verified reference
   and covers the binding families, a `wrangler.jsonc` with the binding
   declarations, a method table for 29 classes, and per-subpath bundle sizes:
   <https://www.npmjs.com/package/@tamyla/clodo-runtime>. Do not paraphrase it
   from memory; the previous generation of site copy is how `ClodoWorker` got
   documented.
4. **Unpin versions** (2.5). Reference the npm page rather than a literal.
5. **Decide on the dependency** (2.4).

### Copy you can use for the migration note

> **Building inside a Worker?** Install
> [`@tamyla/clodo-runtime`](https://www.npmjs.com/package/@tamyla/clodo-runtime).
> It has zero dependencies and every entry point is verified to bundle for the
> Workers runtime. `@tamyla/clodo-framework` is the Node-side toolchain — the
> CLI, scaffolding and deployment — and cannot be bundled for a Worker in any
> published version.

The subpaths kept their names, so migration is a one-line change per import:

```diff
- import { KVStorage } from '@tamyla/clodo-framework/utilities/kv';
+ import { KVStorage } from '@tamyla/clodo-runtime/utilities/kv';
```

---

## 6. How to verify you got it right

After editing, these should all hold:

```bash
# No install instruction should name the framework for Worker code.
grep -rn "install @tamyla/clodo-framework" public templates content

# No Worker example should import from the framework root.
grep -rn "from '@tamyla/clodo-framework'" public templates content

# Exports that do not exist should appear nowhere.
grep -rn "ClodoWorker\|createStreamToken" public templates content

# No self-serving rating markup should remain.
grep -rn "aggregateRating" public data schema build
```

Each of those four should return nothing. The first three are mechanical. The
fourth is the one worth a second pair of eyes before it ships.

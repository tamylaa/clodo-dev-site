# Clodo Framework v2 — Router-Agnostic Architecture Roadmap

> **Status:** Proposal  
> **Date:** 2026-02-25  
> **Scope:** `@tamyla/clodo-framework` improvements to support multi-router architectures

---

## 1. Executive Summary

`@tamyla/clodo-framework` currently bundles an `EnhancedRouter` that competes with dedicated HTTP routers like Hono, itty-router, and Worktop. Analysis of production usage in `visibility-analytics` reveals that Hono handles HTTP routing significantly better, while clodo-framework excels at platform concerns (deployment, config, feature flags, service client, lifecycle middleware).

**Recommendation:** Transform clodo-framework from a monolithic framework into a **router-agnostic platform layer** that wraps any HTTP router.

---

## 2. Head-to-Head: Hono vs clodo-framework EnhancedRouter

### Where Hono Wins

| Capability | Hono | clodo-framework |
|---|---|---|
| Route matching | Trie-based (5 strategies: `RegExpRouter`, `TrieRouter`, `SmartRouter`, `LinearRouter`, `PatternRouter`) | Linear O(n) scan over `Map.entries()` |
| Wildcards | `/api/*`, `/dashboard/:slug/*` | None — `_matchRoute` requires exact segment count |
| Path-scoped middleware | `app.use('/admin/*', authMiddleware)` | `.use(fn)` stores to array but **never executes it** |
| Sub-app mounting | `app.route('/api/v1', v1App)` — full router composition | Not supported |
| Context object | `c.json()`, `c.html()`, `c.text()`, `c.redirect()`, `c.env`, `c.req.param()` | Raw `Request` — handlers build `new Response(...)` manually |
| Middleware model | Onion model — `await next()` allows before/after in one function | Lifecycle phases (preprocess/authenticate/validate/postprocess) — separate functions, no cross-phase state |
| Error handling | `app.onError()`, `app.notFound()` global hooks | 404 hardcoded in `handleRequest()`, no error boundary |
| Edge-optimized | 14KB, tree-shakeable, designed for CF Workers | Coupled to D1 + `SchemaManager`, requires `d1Client` in constructor |
| TypeScript | First-class generics, typed routes, typed middleware | Plain JS with JSDoc |

### Where clodo-framework Wins

| Capability | clodo-framework | Hono |
|---|---|---|
| Named lifecycle phases | `preprocess → authenticate → validate → handler → postprocess` — declarative, self-documenting | Single `(c, next)` function — phases are implicit |
| Generic CRUD | Auto-generates REST endpoints from `SchemaManager` models | Manual route registration |
| Service client | `ServiceClient` with circuit breaker, retry, discovery | No inter-service communication |
| Domain routing | `DomainRouter` with multi-domain orchestration | Manual hostname checks |
| Feature flags | `FeatureFlagManager` built-in | No equivalent |
| Deployment tooling | Validators, auditors, rollback manager, CLI scaffolding | No deployment tools |
| Security tooling | `SecurityCLI`, `ConfigurationValidator`, `SecretGenerator` | No security scanning |

### Verdict

Hono = better **HTTP router**. clodo-framework = better **operational platform**. They should compose, not compete.

---

## 3. Proposed Architecture Changes

### 3.1 Router Adapter Interface

**Problem:** `EnhancedRouter` is tightly coupled — constructor requires `d1Client`, auto-registers CRUD routes, middleware `.use()` is stored but never invoked.

**Solution:** Define a `RouterAdapter` interface any router can implement:

```typescript
// src/routing/RouterAdapter.ts
interface RouterAdapter {
  /** Register a route handler */
  on(method: string, path: string, ...handlers: MiddlewareOrHandler[]): void;
  
  /** Register path-scoped middleware */
  use(path: string, ...middleware: MiddlewareOrHandler[]): void;
  use(...middleware: MiddlewareOrHandler[]): void;
  
  /** Mount a sub-router at a prefix */
  mount(prefix: string, subRouter: RouterAdapter): void;
  
  /** Resolve a request to a handler + params */
  match(method: string, path: string): RouteMatch | null;
  
  /** Handle a full request */
  handleRequest(request: Request, env?: any, ctx?: ExecutionContext): Promise<Response>;
}

interface RouteMatch {
  handler: Function;
  params: Record<string, string>;
  middleware: Function[];
}

type MiddlewareOrHandler = 
  | ((ctx: ClodoContext, next: () => Promise<void>) => Promise<Response | void>)
  | { preprocess?: Function; authenticate?: Function; validate?: Function; postprocess?: Function };
```

**Adapters to ship:**

```
src/routing/adapters/
  HonoAdapter.ts      — wraps Hono, translates ClodoContext ↔ Hono Context
  IttyAdapter.ts       — wraps itty-router
  EnhancedAdapter.ts   — wraps existing EnhancedRouter (backwards compat)
  BaseAdapter.ts       — abstract base with shared logic
```

**Key design:** The adapter normalizes middleware signatures. Whether the user writes `(c, next) =>` (onion) or `{ authenticate: (req) => }` (lifecycle), the adapter translates both into the router's native format.

---

### 3.2 Unified Context Object (`ClodoContext`)

**Problem:** `MiddlewareComposer` passes raw `Request` between phases with no way to attach auth results, tenant info, or env bindings.

**Solution:**

```typescript
// src/context/ClodoContext.ts
class ClodoContext {
  readonly request: Request;
  readonly env: Record<string, any>;       // CF Worker bindings
  readonly executionCtx: ExecutionContext;
  readonly params: Record<string, string>;
  readonly query: URLSearchParams;
  
  // State bag — middleware attaches auth results, tenant, etc.
  private state: Map<string, any>;
  set<T>(key: string, value: T): void;
  get<T>(key: string): T | undefined;
  
  // Response helpers (Hono-compatible API for familiarity)
  json(data: any, status?: number): Response;
  html(body: string, status?: number): Response;
  text(body: string, status?: number): Response;
  redirect(url: string, status?: number): Response;
  
  // Auth convenience (populated by auth middleware)
  get user(): SessionUser | null;
  get isAdmin(): boolean;
  get tenant(): TenantContext | null;
}
```

**Migration path:** Existing phases change from `(request) => Response | void` to `(ctx) => Response | void`. Since `ctx.request` is the raw Request, old code that only reads `request.url` still works.

---

### 3.3 Middleware Composer v2

**Problem:** Current Composer has no cross-phase state, no error boundary, no onion support.

**Solution:** Support **both** lifecycle and onion styles:

```typescript
class MiddlewareComposer {
  // EXISTING: Lifecycle-style (backwards compatible)
  static compose(...lifecycleMiddleware: LifecycleMiddleware[]): ComposedMiddleware;
  
  // NEW: Onion-style (Hono/Koa compatible)  
  static chain(...fns: OnionMiddleware[]): ComposedMiddleware;
  
  // NEW: Hybrid — lifecycle phases, then onion chain
  static hybrid(options: {
    lifecycle?: LifecycleMiddleware[];
    onion?: OnionMiddleware[];
    errorHandler?: (err: Error, ctx: ClodoContext) => Response;
  }): ComposedMiddleware;
}
```

**Error boundary:** Wrap entire chain in try/catch, call `errorHandler` if provided.

**Context flow:** `ctx.set('user', session)` in authenticate → `ctx.get('user')` in handler.

---

### 3.4 Fix EnhancedRouter Critical Bugs

| Bug | Fix |
|---|---|
| `.use()` stores middleware but `handleRequest()` never calls it | Execute stored middleware before route handler |
| `_matchRoute` rejects wildcards (different segment counts) | Add `*` glob segment support |
| No error boundary | Wrap `handleRequest` in try/catch → 500 JSON |
| Constructor requires `d1Client` | Make optional — only call `_registerGenericRoutes()` if provided |
| No response helpers | Integrate `ClodoContext` or provide `RouterResponse` utility |

---

### 3.5 Router Strategy Pattern

**Problem:** Users can't choose routing strategy. Hono supports 5 router types. clodo has one (linear scan).

**Solution:**

```typescript
interface RoutingStrategy {
  add(method: string, path: string, handler: Function): void;
  match(method: string, path: string): { handler: Function; params: Record<string, string> } | null;
  readonly name: string;
}

// Implementations:
class LinearStrategy implements RoutingStrategy { }    // Current Map-based (simple)
class TrieStrategy implements RoutingStrategy { }       // Trie-based (fast for many routes)
class RegexStrategy implements RoutingStrategy { }      // Compiled regex (fastest for static)

// Usage:
const router = new EnhancedRouter({
  strategy: 'trie',  // or 'linear', 'regex', or a custom RoutingStrategy
});
```

Default: `TrieStrategy` for production, `LinearStrategy` for dev.

---

### 3.6 Decouple CRUD from Router

**Problem:** `EnhancedRouter` constructor calls `_registerGenericRoutes()` → hard coupling to data layer.

**Solution:** Extract to standalone plugin:

```typescript
class CrudPlugin {
  constructor(d1Client: any, options?: CrudOptions) {}
  
  register(router: RouterAdapter, options?: { prefix?: string; middleware?: Function[] }): void {
    for (const [modelName] of schemaManager.getAllModels()) {
      const handler = this.handlers[modelName];
      router.on('GET',    `${prefix}/${modelName}`,     ...mw, handler.handleList);
      router.on('POST',   `${prefix}/${modelName}`,     ...mw, handler.handleCreate);
      router.on('GET',    `${prefix}/${modelName}/:id`, ...mw, handler.handleGet);
      router.on('PATCH',  `${prefix}/${modelName}/:id`, ...mw, handler.handleUpdate);
      router.on('DELETE', `${prefix}/${modelName}/:id`, ...mw, handler.handleDelete);
    }
  }
}
```

---

### 3.7 Auth Middleware as First-Class Module

**Problem:** clodo ships `Shared.basicAuth` (HTTP Basic only). Real services need session auth, OAuth, API keys, admin tokens, rate limiting. Every service rebuilds these.

**Solution:**

```typescript
// src/middleware/auth/
export const sessionAuth = (opts: { kvBinding: string; cookieName?: string }) => ({
  authenticate: async (ctx) => {
    const session = await getSessionFromCookie(ctx.request, ctx.env[opts.kvBinding]);
    if (!session) return ctx.json({ error: 'Session required' }, 401);
    ctx.set('user', session);
  }
});

export const adminAuth = (opts: { envKey?: string }) => ({
  authenticate: async (ctx) => {
    const token = ctx.request.headers.get('Authorization')?.replace('Bearer ', '');
    if (token !== ctx.env[opts.envKey || 'ADMIN_TOKEN'])
      return ctx.json({ error: 'Admin access required' }, 403);
    ctx.set('isAdmin', true);
  }
});

export const apiKeyAuth = (opts: { kvBinding: string }) => ({
  authenticate: async (ctx) => { /* validate API key from KV */ }
});

export const rateLimit = (opts: { kvBinding: string; limit: number; window: number }) => ({
  preprocess: async (ctx) => { /* check counter */ },
  postprocess: async (ctx, res) => { /* add X-RateLimit headers */ }
});
```

Compose naturally: `MiddlewareComposer.compose(rateLimit({...}), adminAuth())`

---

### 3.8 Worker Factory

**Problem:** `initializeService()` returns a raw context. No way to get a fully-configured worker.

**Solution:**

```typescript
export function createWorker(options: WorkerOptions): ExportedHandler {
  const app = options.router || new Hono();
  
  if (options.healthCheck !== false) app.get('/health', healthHandler);
  if (options.featureFlags) { /* inject FeatureFlagManager */ }
  if (options.auth) { /* apply clodo auth middleware */ }
  
  options.configure(app);
  
  return { fetch: app.fetch, scheduled: options.scheduled };
}

// Usage:
export default createWorker({
  healthCheck: true,
  featureFlags: true,
  auth: { type: 'session', sessionKV: 'KV_SESSIONS' },
  configure(app) {
    app.get('/my', handleCockpit);
    app.use('/admin/*', adminAuth());
    app.get('/admin/dashboard', dashboardHandler);
  },
});
```

---

## 4. Implementation Priority

| Priority | Item | Effort | Impact |
|---|---|---|---|
| **P0** | Fix `.use()` execution + wildcard matching | 1 day | Unblocks all middleware usage |
| **P0** | `ClodoContext` with state bag + response helpers | 2 days | Foundation for everything else |
| **P1** | `RouterAdapter` interface + `HonoAdapter` | 2 days | Proves adapter pattern |
| **P1** | Auth middleware module (session/admin/apiKey) | 2 days | Eliminates #1 pain point |
| **P1** | `MiddlewareComposer` v2 (error boundary + onion) | 1 day | Natural evolution |
| **P2** | `TrieStrategy` for route matching | 2 days | Performance for >20 routes |
| **P2** | Decouple CRUD into `CrudPlugin` | 1 day | Makes router usable without D1 |
| **P2** | `WorkerFactory` convenience | 1 day | Reduces per-service boilerplate |
| **P3** | `IttyAdapter`, `EnhancedAdapter` | 1 day each | More router options |
| **P3** | Router strategy pattern (linear/trie/regex) | 3 days | Opt-in performance tuning |

---

## 5. Target End State

After v2, a clodo service looks like:

```javascript
import { Hono } from 'hono';
import { 
  HonoAdapter, MiddlewareComposer, ClodoContext,
  sessionAuth, adminAuth, rateLimit,
  CrudPlugin, FeatureFlagManager, createWorker
} from '@tamyla/clodo-framework';

export default createWorker({
  configure(app) {
    app.get('/health', healthHandler);
    
    // Session-protected user routes
    app.use('/my/*', sessionAuth({ kvBinding: 'KV_SESSIONS' }));
    app.get('/my', cockpitHandler);
    
    // Admin-protected routes
    app.use('/admin/*', adminAuth());
    app.get('/admin/dashboard', dashboardHandler);
    
    // Rate-limited API with key auth
    const apiGuard = MiddlewareComposer.chain(
      rateLimit({ limit: 100, window: 60, kvBinding: 'KV_RATE' }),
      apiKeyAuth({ kvBinding: 'KV_KEYS' })
    );
    app.use('/api/v1/*', apiGuard);
    
    // Optional: Auto CRUD from schema
    new CrudPlugin(env.DB).register(app, { prefix: '/api/v1' });
  }
});
```

Hono handles HTTP. clodo-framework handles everything else.

---

## 6. Migration Strategy

1. **Phase 1 (non-breaking):** Ship `ClodoContext`, auth middleware, and `HonoAdapter` as new exports. Existing code continues working unchanged.
2. **Phase 2 (soft deprecation):** Mark `EnhancedRouter` direct usage as deprecated. Add migration guide.
3. **Phase 3 (v2 major):** Make `RouterAdapter` the primary routing interface. `EnhancedRouter` becomes one adapter among many.

---

*This document is a living spec. Update as implementation progresses.*

# Visibility-Marketing Worker — Integration Prompt

> **Context**: This prompt describes exactly what `visibility-analytics` (the SEO/analytics Cloudflare Worker) has implemented and what the `visibility-marketing` worker must implement to consume its events and enable the full affiliate-driven growth loop.

---

## 1. Architecture Overview

`visibility-analytics` is a Cloudflare Worker deployed at `visibility.clodo.dev`. It manages:
- SEO analytics (GSC, Cloudflare, Firebase/GA4, Vercel, Netlify)
- User cockpit (authenticated dashboard via Google OAuth)
- Payment processing (Stripe + Razorpay)
- Affiliate tracking (click attribution, conversion recording)
- AI-powered insights (via AI_ENGINE service binding)

`visibility-marketing` will be a **separate Cloudflare Worker** deployed as `visibility-marketing` that receives real-time events from `visibility-analytics` via a **service binding** (`env.MARKETING`). This means zero-latency, no HTTP overhead — the analytics worker calls your fetch handler directly.

### Service Binding Contract

Once `visibility-marketing` is deployed, the analytics worker's `wrangler.toml` will be updated:

```toml
[[services]]
binding = "MARKETING"
service = "visibility-marketing"
```

The analytics worker calls the marketing worker like this:

```javascript
env.MARKETING.fetch(new Request('https://internal/events', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    event: '<event_type>',
    source: 'visibility-analytics',
    timestamp: '2026-02-25T18:00:00.000Z',  // ISO 8601
    data: { /* event-specific payload */ }
  })
}))
```

The URL `https://internal/events` is synthetic — service bindings don't actually make HTTP calls. Your worker receives it as a standard `fetch(request, env)` call.

---

## 2. Event Catalog — What You'll Receive

### 2.1 `affiliate.conversion`

**Emitted by**: `affiliate-handler.mjs → recordAffiliateConversion()`
**When**: A user who was referred by an affiliate completes a purchase.

```typescript
interface AffiliateConversionEvent {
  event: 'affiliate.conversion';
  source: 'visibility-analytics';
  timestamp: string;  // ISO 8601
  data: {
    affiliateCode: string;      // e.g. 'partner-acme'
    userId: string;             // Buyer's email address
    eventType: string;          // e.g. 'subscription.created', 'payment.success'
    amountCents: number;        // Total payment in cents (e.g. 2900 = $29.00)
    commissionCents: number;    // Commission owed to affiliate (e.g. 580 = $5.80)
    plan: string;               // e.g. 'pro', 'base', 'monthly', 'yearly'
  };
}
```

**What you should do**:
1. Update your affiliate leaderboard / CRM
2. Queue commission payout notification to the affiliate
3. Trigger a "thank you" drip email to the affiliate
4. If the affiliate has a Slack/Discord integration, send a real-time notification
5. Track cumulative earnings for tiered commission upgrades

### 2.2 `user.converted`

**Emitted by**: `payment-handler.mjs → fulfillPurchase()`
**When**: Any user completes a purchase (regardless of affiliate attribution).

```typescript
interface UserConvertedEvent {
  event: 'user.converted';
  source: 'visibility-analytics';
  timestamp: string;
  data: {
    userId: string;          // Buyer's email
    purchaseType: string;    // 'base', 'pro', 'enterprise', 'credits'
    plan: string;            // 'monthly', 'yearly', 'pro', 'credits'
    amountCents: number;     // Payment amount in cents
    gateway: string;         // 'stripe' or 'razorpay'
  };
}
```

**What you should do**:
1. Trigger post-purchase onboarding email sequence
2. Move user from "lead" to "customer" in your CRM/segment
3. If the user was on a trial, cancel trial-expiry reminders
4. Track MRR/ARR growth metrics
5. Trigger internal Slack notification for the team

### 2.3 `share.created` (PLG: Awareness)

**Emitted by**: `share-routes.mjs → handleCreateShare()`
**When**: An authenticated user creates a new share link.

```typescript
interface ShareCreatedEvent {
  event: 'share.created';
  source: 'visibility-analytics';
  timestamp: string;
  data: {
    category: 'share';
    plgStage: 'awareness';
    pqlScoreHint: 0;              // Owner action, not recipient PQL
    owner: string;                // Owner's email
    token: string;                // e.g. 'vs_abc123...'
    scopes: string[];             // e.g. ['pulse', 'action']
    role: 'viewer' | 'analyst' | 'collaborator';
    tier: string;                 // Owner's billing tier
  };
}
```

**What you should do**:
1. Track share creation rate per user (engagement metric)
2. If first-ever share, trigger a "power user" onboarding nudge to the owner
3. Store token → owner mapping for downstream attribution

### 2.4 `share.viewed` (PLG: Activation)

**Emitted by**: `share-cockpit.mjs → handleShareCockpit()`
**When**: A non-authenticated recipient opens a share link.

```typescript
interface ShareViewedEvent {
  event: 'share.viewed';
  source: 'visibility-analytics';
  timestamp: string;
  data: {
    category: 'share';
    plgStage: 'activation';
    pqlScoreHint: 5 | 15;         // 5 = first view, 15 = repeat
    token: string;
    accessCount: number;          // Cumulative view count for this link
    scopes: string[];
  };
}
```

**What you should do**:
1. If `accessCount === 1` (first view) — record a new anonymous lead
2. If repeat views — increment PQL score; high repeat views → warm lead
3. Track view-to-engagement conversion rate

### 2.5 `share.engaged` (PLG: Engagement)

**Emitted by**: `share-cockpit.mjs` (client-side dwell tracker → `POST /api/share-cta`)
**When**: Recipient stays on the share page for 30s, 60s, 120s, or 300s (progressive thresholds).

```typescript
interface ShareEngagedEvent {
  event: 'share.engaged';
  source: 'visibility-analytics';
  timestamp: string;
  data: {
    category: 'share';
    plgStage: 'engagement';
    pqlScoreHint: 25 | 35;        // 25 = <120s dwell, 35 = 120s+ dwell
    token: string;
    dwellSeconds: number;         // 30, 60, 120, or 300
  };
}
```

**What you should do**:
1. 30s dwell → "interested" lead status
2. 120s+ dwell → "highly engaged" lead status; consider real-time Slack alert
3. 300s dwell → schedule follow-up outreach email within 24h
4. Track dwell distribution to optimize share page UX

### 2.6 `share.cta_clicked` (PLG: Intent)

**Emitted by**: `share-cockpit.mjs` (client-side CTA click → `POST /api/share-cta`)
**When**: Recipient clicks the "Start Free" / "Try for Free" CTA button.

```typescript
interface ShareCTAClickedEvent {
  event: 'share.cta_clicked';
  source: 'visibility-analytics';
  timestamp: string;
  data: {
    category: 'share';
    plgStage: 'intent';
    pqlScoreHint: 40;
    token: string;
    dwellSeconds: number;         // Time spent before clicking
  };
}
```

**What you should do**:
1. Mark lead as "high intent" — PQL threshold likely crossed
2. If they don't convert within 24h, trigger a drip email
3. Attribute future signup to this share link (see §2.7)

**Note**: This event also sets a `__share_ref={token}` cookie (7-day, HttpOnly) for attribution tracking.

### 2.7 `share.converted` (PLG: Conversion)

**Emitted by**: `oauth-handler.mjs` OAuth callback
**When**: A user signs up via Google OAuth and has a `__share_ref` attribution cookie.

```typescript
interface ShareConvertedEvent {
  event: 'share.converted';
  source: 'visibility-analytics';
  timestamp: string;
  data: {
    category: 'share';
    plgStage: 'conversion';
    pqlScoreHint: 100;
    shareToken: string;           // The attributed share link token
    newUserId: string;            // Email of the newly signed-up user
  };
}
```

**What you should do**:
1. Record share-attributed signup — credit the share link owner
2. Notify the share owner: "Someone you shared with just signed up!"
3. If the owner has referred N users, consider gamification rewards
4. Clear attribution (cookie is already cleared server-side)

### 2.8 `share.revoked` (PLG: Lifecycle)

**Emitted by**: `share-routes.mjs → handleDeleteShare()`
**When**: An owner deletes/revokes a share link.

```typescript
interface ShareRevokedEvent {
  event: 'share.revoked';
  source: 'visibility-analytics';
  timestamp: string;
  data: {
    category: 'share';
    plgStage: 'lifecycle';
    pqlScoreHint: 0;
    owner: string;
    token: string;
  };
}
```

**What you should do**:
1. Mark any leads attributed to this token as "source revoked"
2. Stop any in-progress drip sequences referencing this share link
3. Track revocation rate (churn signal on the owner side)

---

## 2.9 PLG Funnel & PQL Scoring Model

All share events include a `plgStage` field mapping to a six-stage product-led growth funnel:

```
AWARENESS → ACTIVATION → ENGAGEMENT → INTENT → CONVERSION → LIFECYCLE
(created)    (viewed)     (engaged)    (cta)     (converted)  (revoked)
```

Each event also includes a `pqlScoreHint` — a numeric signal (0-100) for Product-Qualified Lead scoring. The **marketing worker owns the definitive scoring model**; these hints are additive suggestions:

| Event | PQL Hint | Score Logic |
|---|---|---|
| `share.created` | 0 | Owner action, not lead signal |
| `share.viewed` (first) | 5 | Baseline activation |
| `share.viewed` (repeat) | 15 | Returning interest |
| `share.engaged` (<120s) | 25 | Moderate dwell |
| `share.engaged` (≥120s) | 35 | Deep engagement |
| `share.cta_clicked` | 40 | High intent |
| `share.converted` | 100 | Actual signup |

**Recommended PQL thresholds** for the marketing worker:
- **Cold lead**: cumulative < 20
- **Warm lead**: cumulative 20-50
- **Hot lead**: cumulative 50-80
- **PQL (Product-Qualified)**: cumulative > 80

### Share Attribution Flow

```
1. Owner creates share → share.created (awareness)
2. Recipient opens link → share.viewed (activation)
3. Recipient stays 30s+ → share.engaged (engagement, progressive: 30/60/120/300s)
4. Recipient clicks CTA → share.cta_clicked (intent) + __share_ref cookie set
5. Recipient signs up → share.converted (conversion) + __share_ref cookie cleared
```

The `__share_ref` cookie uses a 7-day attribution window, HttpOnly, SameSite=Lax, Secure. It is cleared after successful attribution recording in the OAuth callback.

---

## 3. Future Events (Planned, Not Yet Emitted)

The analytics worker is designed to emit additional events as the system matures. Your event router should be forward-compatible (ignore unknown event types gracefully). Planned events include:

| Event Type | Trigger | Planned Data Shape |
|---|---|---|
| `user.churned` | Subscription expires without renewal | `{ userId, previousPlan, daysActive, lastActivity }` |
| `user.milestone` | User completes N tasks or reaches streak | `{ userId, milestoneType, milestoneValue }` |
| `affiliate.click` | Referral link clicked (currently logged to D1 only) | `{ affiliateCode, landingPage, referrer, country }` |
| `insight.generated` | AI generates a diagnostic headline | `{ userId, headlineType, insightCategory }` |

> **Note**: `user.signup` events now include `shareAttribution` when the signup is attributed to a share link (see §2.7).

---

## 4. Affiliate System — D1 Schema Reference

The analytics worker manages these D1 tables that the marketing worker may want to query via the analytics worker's API (or directly if given D1 access):

### `affiliates`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
code TEXT NOT NULL UNIQUE              -- e.g. 'partner-acme'
owner_email TEXT NOT NULL              -- Affiliate's email
label TEXT                             -- Display name
commission_rate REAL DEFAULT 0.20      -- 0.0-1.0 (20% default)
status TEXT DEFAULT 'active'           -- 'active' | 'paused' | 'banned'
total_clicks INTEGER DEFAULT 0
total_conversions INTEGER DEFAULT 0
total_earned_cents INTEGER DEFAULT 0
created_at INTEGER                     -- Unix epoch
```

### `affiliate_clicks`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
affiliate_id INTEGER REFERENCES affiliates(id)
ip_hash TEXT                           -- SHA-256 prefix (privacy)
landing_page TEXT
referrer TEXT
country TEXT                           -- CF-IPCountry header value
clicked_at INTEGER DEFAULT (unixepoch())
```

### `affiliate_conversions`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
affiliate_id INTEGER REFERENCES affiliates(id)
user_id TEXT NOT NULL                  -- Buyer's email
event_type TEXT NOT NULL               -- e.g. 'subscription.created'
plan TEXT
amount_cents INTEGER DEFAULT 0
commission_cents INTEGER DEFAULT 0
converted_at INTEGER DEFAULT (unixepoch())
```

### `affiliate_payouts`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
affiliate_id INTEGER REFERENCES affiliates(id)
amount_cents INTEGER NOT NULL
method TEXT                            -- 'paypal', 'bank_transfer', etc.
reference TEXT                         -- Transaction reference
created_at INTEGER DEFAULT (unixepoch())
```

**Attribution Flow**:
1. User clicks `/ref/partner-acme` → cookie `__aff=partner-acme` set (30-day window)
2. User also gets KV attribution: `affiliate-attribution:{email}` = `partner-acme`
3. When user pays, analytics checks cookie first, then KV (for webhook/no-cookie flows)
4. Commission is calculated at the affiliate's `commission_rate`
5. `affiliate.conversion` event is emitted to your worker

---

## 5. What Visibility-Marketing Should Implement

### 5.1 Worker Entry Point

```javascript
// src/index.mjs
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Service binding events from visibility-analytics
    if (request.method === 'POST' && url.pathname === '/events') {
      return handleEvent(request, env, ctx);
    }

    // Your own marketing API routes
    if (url.pathname.startsWith('/api/')) {
      return handleAPI(request, env, ctx);
    }

    return new Response('Marketing Worker OK', { status: 200 });
  }
};

async function handleEvent(request, env, ctx) {
  try {
    const envelope = await request.json();
    const { event, source, timestamp, data } = envelope;

    // Validate source
    if (source !== 'visibility-analytics') {
      return new Response('Unknown source', { status: 400 });
    }

    // Route by event type
    switch (event) {
      case 'affiliate.conversion':
        ctx.waitUntil(handleAffiliateConversion(env, data, timestamp));
        break;
      case 'user.converted':
        ctx.waitUntil(handleUserConverted(env, data, timestamp));
        break;
      // ── Share PLG events ──
      case 'share.created':
        ctx.waitUntil(handleShareCreated(env, data, timestamp));
        break;
      case 'share.viewed':
        ctx.waitUntil(handleShareViewed(env, data, timestamp));
        break;
      case 'share.engaged':
        ctx.waitUntil(handleShareEngaged(env, data, timestamp));
        break;
      case 'share.cta_clicked':
        ctx.waitUntil(handleShareCTAClicked(env, data, timestamp));
        break;
      case 'share.converted':
        ctx.waitUntil(handleShareConverted(env, data, timestamp));
        break;
      case 'share.revoked':
        ctx.waitUntil(handleShareRevoked(env, data, timestamp));
        break;
      default:
        console.log(`[Marketing] Unknown event: ${event}`, JSON.stringify(data).slice(0, 200));
    }

    return new Response('OK', { status: 200 });
  } catch (e) {
    console.error('[Marketing] Event handler error:', e.message);
    return new Response('Error', { status: 500 });
  }
}
```

### 5.2 Recommended Bindings

```toml
# wrangler.toml for visibility-marketing
name = "visibility-marketing"
main = "src/index.mjs"
compatibility_date = "2024-09-23"

# KV for campaign tracking, drip sequences, affiliate notifications
[[kv_namespaces]]
binding = "KV_MARKETING"
id = "<your-kv-id>"

# D1 for marketing-specific data (campaigns, email history, affiliate CRM)
[[d1_databases]]
binding = "DB"
database_name = "visibility-marketing-db"
database_id = "<your-d1-id>"

# Optional: R2 for email templates, assets
[[r2_buckets]]
binding = "R2_ASSETS"
bucket_name = "marketing-assets"

# Optional: Service binding back to analytics (for querying user data)
[[services]]
binding = "ANALYTICS"
service = "visibility-analytics"

[vars]
FROM_EMAIL = "product@clodo.dev"
FROM_NAME = "Clodo SEO"
```

### 5.3 Recommended Email Sequences

| Trigger Event | Sequence | Timing |
|---|---|---|
| `user.converted` | Post-purchase onboarding | Immediately, +1d, +3d, +7d |
| `user.converted` (trial → paid) | Upgrade celebration | Immediately |
| `affiliate.conversion` | Affiliate commission notification | Immediately |
| `affiliate.conversion` (cumulative > threshold) | Tier upgrade notification | When total_earned > $100, $500, $1000 |
| `user.signup` (future) | Welcome + first task guidance | Immediately, +1d, +3d |
| `user.churned` (future) | Win-back sequence | +1d, +3d, +7d, +14d |
| `share.viewed` (first) | Warm lead welcome | +24h if no conversion |
| `share.engaged` (120s+) | High-engagement nudge to owner | Immediately |
| `share.cta_clicked` → no conversion | CTA dropout re-engagement | +24h, +3d |
| `share.converted` | Share attribution notification to owner | Immediately |

### 5.4 Affiliate Growth Features to Build

1. **Affiliate Portal Page**: Self-service dashboard showing clicks, conversions, earnings, payout status. (The analytics worker already exposes `GET /api/affiliate/me` — you can call this via `env.ANALYTICS.fetch()` if you have the service binding.)

2. **Referral Link Generator**: Generate unique UTM-tagged referral links for affiliates to share.

3. **Commission Tiers**: Implement escalating commission rates based on performance:
   - Starter: 20% (default)
   - Silver: 25% (after 10 conversions)
   - Gold: 30% (after 50 conversions)
   - Platinum: 35% (after 200 conversions)

4. **Payout Processing**: Monthly batch payout workflow — query unpaid conversions, calculate totals, trigger PayPal/bank transfer, record payout in `affiliate_payouts`.

5. **Affiliate Recruitment**: Landing page + signup form for new affiliates. On approval, call the analytics worker's admin endpoint:
   ```javascript
   env.ANALYTICS.fetch(new Request('https://internal/admin/affiliates', {
     method: 'POST',
     headers: {
       'Content-Type': 'application/json',
       'Authorization': 'Bearer <ADMIN_TOKEN>'
     },
     body: JSON.stringify({
       code: 'new-partner',
       name: 'New Partner',
       email: 'partner@example.com',
       commissionRate: 0.20
     })
   }));
   ```

---

## 6. Analytics Worker API Endpoints Available via Service Binding

If `visibility-marketing` has a `[[services]] binding = "ANALYTICS" service = "visibility-analytics"` configuration, it can call these endpoints:

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/health` | None | Worker health check |
| GET | `/api/v1/health` | None | API health with envelope |
| GET | `/api/v1/billing/tiers` | None | Pricing tier info |
| GET | `/api/v1/cockpit` | Bearer/Session | Full cockpit data for user |
| GET | `/api/v1/billing/status` | Bearer/Session | User's subscription/credit status |
| POST | `/admin/affiliates` | Bearer ADMIN_TOKEN | Create/update affiliate |
| GET | `/admin/affiliates` | Bearer ADMIN_TOKEN | Affiliate dashboard data |
| GET | `/admin/migrations` | Bearer ADMIN_TOKEN | D1 migration status |
| POST | `/admin/migrations/run` | Bearer ADMIN_TOKEN | Apply pending D1 migrations |

For service binding calls, use `env.ANALYTICS.fetch(new Request('https://internal/...'))` — the synthetic URL doesn't matter; it routes directly.

---

## 7. Security Considerations

1. **Event Authentication**: Events from the service binding are trusted (same Cloudflare account, no network hops). No additional auth token is needed for `/events`.

2. **Admin Endpoints**: When calling analytics admin endpoints via service binding, include `Authorization: Bearer <ADMIN_TOKEN>` header. The analytics worker's `isServiceBindingOrAdmin()` check recognizes both.

3. **User Data Privacy**: The `userId` in events is the user's email. Handle with care — hash for analytics, encrypt at rest, comply with GDPR/CCPA.

4. **Rate Awareness**: The analytics worker rate-limits external requests but service binding calls bypass this. Don't abuse — if you need to batch-query, implement your own throttling.

---

## 8. Testing Strategy

1. **Unit Tests**: Mock the event envelope and test each handler in isolation.
2. **Integration Tests**: Use Miniflare or Wrangler's `--test` mode to test the full service binding flow.
3. **Smoke Test**: After deployment, send a test event via the admin API:
   ```bash
   curl -X POST https://visibility-marketing.<your-domain>.workers.dev/events \
     -H "Content-Type: application/json" \
     -d '{"event":"user.converted","source":"visibility-analytics","timestamp":"2026-02-25T00:00:00Z","data":{"userId":"test@example.com","purchaseType":"pro","plan":"yearly","amountCents":29900,"gateway":"stripe"}}'
   ```

---

## 9. Deployment Checklist

1. [ ] Create the `visibility-marketing` Cloudflare Worker
2. [ ] Implement the `/events` POST handler with `affiliate.conversion` and `user.converted` support
3. [ ] Set up KV/D1/R2 bindings as needed
4. [ ] Deploy: `npx wrangler deploy`
5. [ ] **Tell analytics team** to uncomment the MARKETING service binding in `config/wrangler.toml`:
   ```toml
   [[services]]
   binding = "MARKETING"
   service = "visibility-marketing"
   ```
6. [ ] Re-deploy analytics worker: `npx wrangler deploy --config config/wrangler.toml`
7. [ ] Verify by making a test purchase and checking marketing worker logs
8. [ ] Set up affiliate recruitment landing page
9. [ ] Implement email sequences (Brevo/SendGrid integration)
10. [ ] Build affiliate payout processing workflow

---

## 10. Quick Reference — Event Envelope Shape

```json
{
  "event": "affiliate.conversion | user.converted | user.signup | ...",
  "source": "visibility-analytics",
  "timestamp": "2026-02-25T18:16:18.240Z",
  "data": { }
}
```

Every event follows this envelope. Route on `event`, trust `source === 'visibility-analytics'`, parse `data` per event type. Unknown events should be logged and ignored (forward compatibility).

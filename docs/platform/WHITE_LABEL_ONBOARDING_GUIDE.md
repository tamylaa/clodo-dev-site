# White-Label Onboarding Guide

**Audience:** Operators provisioning a white-label partner tenant.  
**Basis:** Derived from actual codebase implementation — routes, schemas, UI surfaces, and validation logic.  
**Last updated:** 2026-04-15

---

## Quick Reference: Admin UI Surfaces

| Surface | URL | What it covers |
|---------|-----|----------------|
| Partner portal (admin) | `/partner/admin` | Tenant list, branding, domain-control, mobile icons, offboarding |
| Tenant settings (self-serve) | `/my/settings` | Branding, domain, auth/SSO, communications, isolation, API keys |
| Admin users dashboard | `/admin/users` | Read-only funnel/journey/cost metrics — no provisioning |

**Key distinction:** Sections 1–3 (identity, brand, domain) and parts of section 7 (mobile icons) are accessible in the partner portal. Auth/SSO, billing, communications, compliance, and operations are **API-only or self-serve settings only** — there is no operator-side admin UI for them today.

---

## Provisioning Flow — Step by Step

```
1. POST /api/tenants           → create tenant (minimal fields)
2. PUT  /api/tenants/:id       → apply full branding block
3. PUT  /api/tenants/:id/domain-control → set domain, DNS, email routing
4. PUT  /api/tenants/:id/auth-identity  → configure SSO (if applicable)
5. PUT  /api/tenants/:id/communications → email templates, webhooks
6. PUT  /api/tenants/:id/billing-reseller → billing posture + pricing
7. PUT  /api/tenants/:id/isolation → tenant hierarchy (if multi-tenant)
8. POST /api/tenants/:id/domain-control/reconcile?apply=1 → apply DNS config
9. Run White-Label Gate CI smoke → verify no vendor leaks
10. Confirm operations.environment = production → cert gate passes
```

All 7 PUT routes are fully implemented. Steps 1–3 must happen in order. Steps 4–10 can be done in parallel or deferred until staging is confirmed.

---

## Section-by-Section Reference

---

### SECTION 1 — Tenant Identity

**API:** `POST /api/tenants`  
**Admin UI:** `/partner/admin` (new tenant form)  
**Status:** ✅ Fully implemented

| Field | Required | UI available | Notes |
|-------|----------|-------------|-------|
| `siteId` | **MUST HAVE** | ✅ | Slug — lowercase alphanumeric + hyphens. Permanent. |
| `domain` | **MUST HAVE** | ✅ | Root domain being tracked, e.g. `acme.com`. |
| `hostname` | MUST HAVE (for prod) | ✅ | Custom app hostname. Needed for prod cert gate. |
| `name` | optional | ✅ | Human label. Defaults to domain. |
| `tier` | optional | ✅ | `starter` / `growth` / `pro`. Defaults to `growth`. |

**Validation:**
- Returns `400` if `siteId` or `domain` missing.
- Returns `409` if tenant already active with that `siteId`.

---

### SECTION 2 — Brand & Visual Identity

**API:** `PUT /api/tenants/:id` (raw merge) or `PATCH /api/partner/tenants/:id/branding`  
**Admin UI:** `/partner/admin` (partial fields) + `/my/settings` → Branding tab (full fields)  
**Status:** ✅ UI complete. ⚠️ See security gap below.

#### Must-Have Fields (prod gate requires: `productName` + one of: `appHostname`, `logoUrl`, `primaryColor`)

| Field | UI Available | Char Limit | Notes |
|-------|-------------|-----------|-------|
| `productName` | ✅ Both UIs | 50 | Main product label — UI, emails, exports, reports |
| `primaryColor` | ✅ Both UIs | hex | Buttons, nav, links |
| `supportEmail` | ✅ `/my/settings` | — | Email footers and help links |
| `logoUrl` | ✅ Both UIs | 512 KB | PNG/SVG/WEBP/JPEG/GIF |

#### Recommended Fields

| Field | UI Available | Limit | Notes |
|-------|-------------|-------|-------|
| `tagline` | ✅ `/my/settings` | 120 chars | Branded headers |
| `faviconUrl` | ✅ `/my/settings` | 256 KB | PNG/SVG/ICO |
| `ogImageUrl` | ✅ `/my/settings` | 768 KB | Social preview card |
| `dashboardTitle` | ✅ `/my/settings` | 100 chars | Browser tab title |
| `primaryColor` – `errorColor` | ✅ `/my/settings` | hex | Full color palette, 6 slots |
| `reportFooter` | ✅ `/my/settings` | 160 chars | PDF/export footer |
| `copyrightHolder` | ✅ `/my/settings` | open | Legal footer |

#### Optional / Advanced Fields

| Field | UI Available | Limit | Notes |
|-------|-------------|-------|-------|
| `fontFamily` | ✅ `/my/settings` | 120 chars | CSS font-family string |
| `fontCssImport` | ✅ `/my/settings` | URL | Google Fonts stylesheet |
| `fontUrl` | ✅ `/my/settings` | 1 MB | WOFF/WOFF2/TTF/OTF only |
| `customCss` | ✅ `/my/settings` | 25,000 chars | Scoped to instance |
| `customJs` | ✅ `/my/settings` | 8,000 chars | Requires `allowUnsafeCustomJs=true` |
| `emailHeaderGradient` | ❌ No UI | — | API-only; CSS gradient string |
| `emailFromName` / `emailFromAddr` / `emailReplyTo` | ✅ `/my/settings` (communications tab) | — | Email identity overrides |

#### Media Fields — Exact Accept/Reject Rules

All media fields accept either:
1. An **HTTPS URL** pointing to a hosted asset, OR
2. A **base64 data URI** (file uploaded via the UI file picker)

The file picker converts uploads to data URIs client-side (`FileReader.readAsDataURL`). There is **no multipart upload endpoint** — large files are base64-encoded and sent as JSON strings.

| Field | Max Size | Accepted MIME (data URI) | Accepted Extensions (URL) | Extra |
|-------|----------|--------------------------|--------------------------|-------|
| `logoUrl` | **512 KB** | `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/svg+xml` | `.png .jpg .jpeg .webp .gif .svg` | SVG active-content scan |
| `faviconUrl` | **256 KB** | `image/png`, `image/svg+xml`, `image/x-icon`, `image/vnd.microsoft.icon` | `.png .svg .ico` | SVG active-content scan |
| `ogImageUrl` | **768 KB** | `image/png`, `image/jpeg`, `image/webp`, `image/svg+xml` | `.png .jpg .jpeg .webp .svg` | SVG active-content scan |
| `fontUrl` | **1 MB** | `font/woff`, `font/woff2`, `font/ttf`, `font/otf`, `application/x-font-woff`, `application/octet-stream` | `.woff .woff2 .ttf .otf` | None |

**How rejection works:**
- Client-side: if `file.size` exceeds the limit, browser alert fires and the input is cleared. The form does not submit.
- Server-side: `POST /my/settings` returns HTTP `400` with body:
  ```json
  {
    "error": "Branding payload violates security policy",
    "details": { "branding.logoUrl": ["File exceeds maximum size of 512KB"] }
  }
  ```
- **No pixel dimension validation exists anywhere.** Width/height is not checked.

**SVG active-content scan** — these patterns cause immediate `400` rejection:
- `<script` tag
- `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<meta>`, `<link>` elements
- Any inline event handler (`onclick=`, `onload=`, etc.)
- `javascript:` URI
- `data:text/html` reference

**Watermark heuristic** — warning (not rejection) if URL/SVG contains: `powered by`, `wix`, `squarespace`, `shopify`, `bigcommerce`, `cloudflare`.

#### ⚠️ Security Gap (document for fix)

`PATCH /api/partner/tenants/:id/branding` does **not** apply the branding security policy. `logoUrl` and `faviconUrl` submitted via the partner portal receive only `String()` coercion — no SVG scan, no MIME check, no size limit. An SVG with embedded `<script>` or event handlers can be written to tenant config through this path.

**Impact:** Operator-provisioned tenants (via `/partner/admin`) are at risk. Self-serve tenants (via `/my/settings`) are protected.

---

### SECTION 3 — Domain, DNS & Email Delivery

**API:** `PUT /api/tenants/:id/domain-control`  
**Admin UI:** `/partner/admin` (core fields) + `/my/settings` → Domain tab (full)  
**Status:** ✅ Fully implemented

| Field | Required | UI | Notes |
|-------|----------|----|-------|
| `appHostname` | **MUST HAVE** | ✅ Both | Customer-facing hostname. Must CNAME to edge. Required for prod cert gate. |
| `sendingDomain` | **MUST HAVE (email)** | ✅ `/my/settings` | SPF/DKIM/DMARC alignment domain. |
| `docsUrl` | **MUST HAVE (prod gate)** | ✅ Both | Min one of: docsUrl / helpCenterUrl / onboardingUrl required by prod gate. |
| `supportEmail` | Recommended | ✅ Both | Branded email sender identity. |
| `appOrigin` | Recommended | ✅ `/my/settings` | Full HTTPS origin for links, shares, redirects. |
| `helpCenterUrl` | Optional | ✅ Both | Falls back to docsUrl. |
| `supportPortalUrl` | Optional | ✅ `/my/settings` | Dedicated ticketing URL. |
| `statusPageUrl` | Optional | ✅ `/my/settings` | Partner's uptime page. |
| `incidentReportingUrl` | Optional | ❌ No UI | API-only. |
| `onboardingUrl` | Optional | ✅ Partner portal | Satisfies prod gate `onboarding` check. |
| `domainStatus` | Operator-set | ✅ `/my/settings` | `unconfigured` / `pending` / `active` / `error` |
| `sslStatus` | Operator-set | ✅ `/my/settings` | Same enum. |
| `emailAuthStatus` | Operator-set | ✅ `/my/settings` | Same enum. |
| `dnsTarget` | Operator-set | ✅ `/my/settings` | CNAME destination shown in hand-off docs. |
| `notes` | Operator | ✅ `/my/settings` | Rollout/verification notes. |

**DNS changes the customer must make (provided by operator):**
1. `app.{domain}` → CNAME to edge hostname (from `dnsTarget`)
2. `{sendingDomain}` → SPF record: `v=spf1 include:{our-sending-infra} -all`
3. `{sendingDomain}` → DKIM TXT record (key provided post-Resend setup)
4. `{sendingDomain}` → DMARC TXT: `v=DMARC1; p=quarantine; rua=mailto:dmarc@{sendingDomain}`

**Reconcile command (after DNS propagation):**
```
POST /api/tenants/:id/domain-control/reconcile?apply=1
```
Returns updated `domainStatus`, `sslStatus`, `emailAuthStatus`.

---

### SECTION 4 — Auth & SSO

**API:** `PUT /api/tenants/:id/auth-identity`  
**Admin UI:** `/my/settings` → Auth tab (all fields, self-serve only)  
**Status:** ✅ API complete. ❌ No operator-side UI in `/partner/admin`.

| Field | Required | Notes |
|-------|----------|-------|
| `ssoMode` | Optional | `disabled` (default), `oidc`, `saml` |
| `oidcDiscoveryUrl` | If `ssoMode=oidc` | OIDC well-known endpoint |
| `oidcClientIdSecret` | If `ssoMode=oidc` | Wrangler **secret name** — not the value |
| `oidcClientSecretSecret` | If `ssoMode=oidc` | Wrangler **secret name** — not the value |
| `samlEntryPoint` | If `ssoMode=saml` | IdP SSO URL |
| `samlEntityId` | If `ssoMode=saml` | e.g. `urn:visibility:acme` |
| `samlCertificateSecret` | If `ssoMode=saml` | Wrangler **secret name** |
| `mfaEnforcement` | Optional | `optional` (default) / `required` |
| `loginHostname` | Optional | e.g. `login.acme.com` |
| `passwordResetUrl` | Optional | Branded recovery URL |
| `sessionCookieDomain` | Optional | e.g. `acme.com` (shared subdomains) |
| `roleDefinitions` | Optional | Custom RBAC roles as JSON array |
| `auditExportFormat` | Optional | `jsonl` (default) / `cef` (Splunk/ArcSight) |

**Important — OIDC/SAML secrets are Wrangler secret names, not values.**  
The actual client secret is stored with `wrangler secret put {SECRET_NAME}`. The config stores only the name of the secret so it can be looked up at runtime.

**Default permission catalog** (if no custom roles set):  
`auth.manage`, `branding.manage`, `members.manage`, `tenant.manage`, `tenant.export`, `reports.view`, `reports.export`, `integrations.manage`, `billing.manage`, `audit.view`

---

### SECTION 5 — Communications & Email Templates

**API:** `PUT /api/tenants/:id/communications`  
**Admin UI:** `/my/settings` → Communications tab (all fields, self-serve only)  
**Status:** ✅ API complete. ❌ No operator-side UI in `/partner/admin`.

| Subsection | Key fields | UI |
|-----------|-----------|-----|
| Email sender | `senderDisplayName`, `replyToAddress`, `footerText`, `legalFooterText`, `suppressPlatformFooter` | ✅ |
| Email templates | subject + headline for: `onboarding`, `passwordReset`, `billing`, `alerts` | ✅ |
| In-app messages | `bannerStyle`, `welcomeHeadline`, `setupBannerTitle`, `suppressVendorMessages` | ✅ |
| Webhooks | `eventNamespace`, `eventNameMode`, `publicSenderName`, `hideVendorMetadata` | ✅ |
| Push notifications | `provider`, `senderName`, `iconUrl`, `deepLinkBaseUrl`, `mobileAppId` | ✅ |

**For true white-label:** `suppressPlatformFooter: true` + `hideVendorMetadata: true` + custom `eventNamespace` are the three critical comms flags.

---

### SECTION 6 — Billing & Reseller

**API:** `PUT /api/tenants/:id/billing-reseller`  
Also: `GET/PUT /api/tenants/:id/billing-reseller/pricebook`, invoice export endpoints  
**Admin UI:** ❌ **No UI at all** — API-only.  
**Status:** ✅ API complete. ❌ Missing operator and self-serve UI.

| Field | Required | Notes |
|-------|----------|-------|
| `mode` | **MUST SET** | `direct` / `reseller` / `hybrid` |
| `vendorVisibility` | **MUST SET** | `visible` / `co_branded` / `hidden` — use `hidden` for full white-label |
| `portalMode` | **MUST SET** | `platform` / `external` / `manual` |
| `partnerPortalUrl` | If `portalMode=external` | Partner's own billing portal URL |
| `partnerSupportEmail` | Recommended | Billing support contact on invoices |
| `resellerMarginMode` | Optional | `none` / `fixed_pct` / `fixed_cents` / `custom_pricebook` |
| `defaultMarkupPercent` | If `fixed_pct` | 0–100 |
| `pricingModel` | Optional | `flat` / `per_seat` / `per_usage` / `tiered` |
| `currencyCode` | Optional | ISO 3-letter, default `USD` |
| `productLabel` | Optional | Invoice product name |
| `usageReportingEnabled` | Optional | Activates downstream invoice generation |
| `downstreamInvoiceFormat` | Optional | `none` / `csv` / `json` / `pdf` |

---

### SECTION 7 — Compliance & Data Residency

**API:** Written to `compliance` block via `PUT /api/tenants/:id` (raw merge)  
**Admin UI:** ❌ **No dedicated UI** — API-only.  
**Status:** Schema defined. API accepts. No validation-only route.

| Field | Required | Notes |
|-------|----------|-------|
| `dataResidencyRegion` | Optional | `global` / `eu` / `us` |
| `dpaUrl` | Recommended | Must not reference vendor domain |
| `privacyPolicyUrl` | Recommended | End-client facing |
| `auditLogRetentionDays` | Optional | Default 90 |
| `auditLogExportEnabled` | Optional | Enables `/api/compliance/audit-export` |
| `auditLogSiemFormat` | Optional | `jsonl` / `cef` |
| `auditLogWebhookUrl` | Optional | Push destination for audit events |
| `incidentNotificationEmail` | Optional | DPA breach notification recipient |

---

### SECTION 8 — Mobile / PWA

**API:** `mobile` block via `PUT /api/tenants/:id` or `PATCH /api/partner/tenants/:id/branding`  
**Admin UI:** `/partner/admin` — URL fields only for `pwaIconUrl192` and `pwaIconUrl512`  
**Status:** ⚠️ Partial. Schema is rich; UI exposes 2 of ~20 fields. No upload support.

| Field | UI | Notes |
|-------|-----|-------|
| `pwaIconUrl192` | ✅ Partner portal (URL only) | 192×192 PNG on partner CDN |
| `pwaIconUrl512` | ✅ Partner portal (URL only) | 512×512 PNG on partner CDN |
| All other mobile fields | ❌ No UI | API-only; `pwaName`, `pwaThemeColor`, `appleWebAppTitle`, `pushVapidPublicKey`, `appStoreId`, etc. |

**No validation** on any mobile media field — no MIME check, no size check, no format enforcement. URLs are accepted as-is.

---

### SECTION 9 — Tenant Isolation / Hierarchy

**API:** `PUT /api/tenants/:id/isolation`  
**Admin UI:** `/my/settings` → Isolation section (self-serve only)  
**Status:** ✅ API complete. ❌ No operator UI in `/partner/admin`.

| Field | Required | Notes |
|-------|----------|-------|
| `organizationId` | Recommended | Required to pass prod gate `tenant_management` check |
| `tenantRole` | Optional | `standalone` (default) / `master` / `subtenant` |
| `masterTenantId` | If `subtenant` | Parent siteId |
| `dataIsolationMode` | Optional | `strict` (default) / `master_controlled` / `shared_aggregates` |
| `requireExplicitConsent` | Optional | Default `true` — consent before cross-tenant share |

---

### SECTION 10 — CI / Gate Configuration

**Required before going live:**

| Variable | Set on | Value |
|----------|--------|-------|
| `WHITE_LABEL_EXPECTED_BRAND` | GitHub `staging` env var | Exact `productName` |
| `WHITE_LABEL_EXPECTED_SUPPORT_EMAIL` | GitHub `staging` env var | Configured support email |
| `WHITE_LABEL_EXPECTED_BILLING_URL` | GitHub `staging` env var | `partnerPortalUrl` |
| `WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS` | GitHub `staging` env var | `1` |
| `ADMIN_PROVISIONING_E2E_BASE_URL` | GitHub `staging` env var | `https://app.acme.com` |
| `ADMIN_TOKEN` | GitHub `staging` secret | Active rollover token |

Dispatch gate: `gh workflow run "admin-provisioning-e2e.yml" --ref main --field target_environment=staging`

---

## Production Cert Gate — Hard Blockers

The system will refuse to issue a production certificate unless all four gates pass:

| Gate | What must be set |
|------|-----------------|
| **Onboarding** | At least one of: `docsUrl`, `helpCenterUrl`, `onboardingUrl` |
| **Branding** | `productName` + one of: `appHostname`, `logoUrl`, `primaryColor` |
| **Tenant management** | `organizationId` set, OR session isolation enabled |
| **API integration** | `appHostname` set, OR webhooks configured, OR embed origins set |
| **Environment flag** | `operations.environment = production` (operator confirms) |

---

## Minimum Viable Onboarding (Staging → Production Path)

**Phase 1 — Staging (required to start):**
- Sections 1–3: siteId, domain, hostname, productName, primaryColor, logoUrl, appHostname, sendingDomain, docsUrl

**Phase 2 — Before go-live (required for cert gate):**
- `organizationId` set (section 9)
- `vendorVisibility: hidden` + `suppressPlatformFooter: true` (sections 6 + 5)
- `operations.environment: production`
- DNS propagated + reconcile passed + all statuses `active`
- Gate CI run passing with `WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS=1`

**Phase 3 — Post-launch (can be deferred):**
- SSO/OIDC/SAML (section 4)
- Custom pricing/pricebook (section 6)
- Compliance/DPA URLs (section 7)
- Mobile PWA full config (section 8)
- Full email template customization (section 5)

---

## Gap Summary — What Is Missing Today

| Gap | Impact | Effort to fix |
|-----|--------|--------------|
| `PATCH /partner/branding` has no branding security policy (SVG scan, MIME, size) | **Security** — operator-provisioned tenants can have malicious SVGs written to config | Low — call `enforceBrandingSecurityPolicy` in partner route handler |
| Billing reseller section has no admin or self-serve UI | **Ops friction** — must use raw API calls | Medium — new settings tab |
| Compliance section has no UI | **Ops friction** — must use raw API calls | Low — extend settings form |
| Mobile section exposes only 2 of ~20 fields | **Feature gap** for PWA/push customers | Medium — extend partner portal |
| No dimension validation on image assets | **Quality risk** — wrong-size logos cause broken UI | Low — add in `enforceBrandingSecurityPolicy` |
| `incidentReportingUrl` not in any UI | Minor | Low — add to domain control view |
| OIDC/SAML not accessible from partner portal | **Ops friction** for enterprise SSO onboarding | Medium |
| No operator-side UI for communications, isolation, operations sections | **Ops friction** | Medium |

# Auth & Identity Hardening Backlog — 2026-04-09

## Objective
Close the remaining white-label enterprise auth gaps without mixing concerns across branding, tenancy, and runtime session handling.

## Implemented in this slice
- **Auth identity control-plane added** as first-class tenant config via `authIdentity`.
- **Per-tenant SSO scaffolding** added for `OIDC` and `SAML` settings, secret references, branded login hostnames, and recovery URLs.
- **Tenant RBAC scaffolding** added for custom roles and permission sets, layered on top of default owner/admin/analyst/viewer roles.
- **Session-domain hardening** added for configurable cookie domain and `SameSite` behavior.
- **Exportable auth audit surface** added with JSON/JSONL export at:
  - `GET /api/tenants/:id/auth-events/export`
- **Admin settings UI section** added for auth identity policy, audit exports, and white-label auth rollout notes.

## Remaining high-priority gaps
1. **Full SSO execution path**
   - Implement actual SAML assertion handling and OIDC redirect/callback orchestration per tenant.
   - Add IdP metadata import and secret validation UX.

2. **Owned auth lifecycle**
   - Branded password reset, MFA enrollment, recovery, and unlock flows must be wired to runtime auth pages/endpoints.
   - Add tenant-specific email templates for reset and MFA notices.

3. **Permission enforcement engine**
   - Current slice defines role/permission policy; next phase must enforce it across admin endpoints, cockpit panels, and export actions.

4. **Broader audit coverage**
   - Expand auth export beyond OAuth/session events to include login failures, admin role changes, offboarding, and recovery actions.

5. **Provisioning/offboarding automation**
   - Add self-service SSO onboarding validation and tenant offboarding evidence bundles.

## Sequenced next-phase TODO
1. Implement runtime OIDC tenant adapter and callback validation.
2. Implement SAML metadata/certificate ingestion and assertion verification.
3. Enforce `roleDefinitions` + `customPermissions` across protected routes.
4. Extend auth gate / reset / MFA pages to consume tenant `authIdentity` copy and links.
5. Add auth-event retention/reporting tests for offboarding and compliance exports.

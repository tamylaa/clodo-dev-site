// @ts-check
/**
 * Zod Schemas — Input Validation & Type Safety
 *
 * Centralized schema validation for all public endpoints, KV reads,
 * and critical data structures. Enables clear contracts and early
 * error detection.
 */

import { z } from 'zod';
import { DOMAIN_CONTROL_STATUS, EMAIL_AUTH_STATUS } from '@internal/cloudflare-wl-platform/domain';
import { BRANDING_CUSTOM_CODE_LIMITS } from '../config/branding-security-policy.mjs';

const DomainControlStatusSchema = z
  .literal(DOMAIN_CONTROL_STATUS.UNCONFIGURED)
  .or(z.literal(DOMAIN_CONTROL_STATUS.PENDING_DNS))
  .or(z.literal(DOMAIN_CONTROL_STATUS.PROVISIONING))
  .or(z.literal(DOMAIN_CONTROL_STATUS.ACTIVE))
  .or(z.literal(DOMAIN_CONTROL_STATUS.ERROR));

const EmailAuthStatusSchema = z
  .literal(EMAIL_AUTH_STATUS.UNCONFIGURED)
  .or(z.literal(EMAIL_AUTH_STATUS.PENDING_DNS))
  .or(z.literal(EMAIL_AUTH_STATUS.VERIFYING))
  .or(z.literal(EMAIL_AUTH_STATUS.ACTIVE))
  .or(z.literal(EMAIL_AUTH_STATUS.ERROR));

// ═══════════════════════════════════════════════════════════════
// Core Types
// ═══════════════════════════════════════════════════════════════

export const GoogleAccountSchema = z.object({
  email: z.string().email('Invalid email address'),
  accessToken: z.string().min(1, 'Access token required'),
  refreshToken: z.string().optional(),
  expiresAt: z.number().optional(),
});

export const SiteURLSchema = z
  .string()
  .refine(
    (val) => /^https?:\/\/.+/.test(val) || /^sc-domain:.+/.test(val),
    'Must be a URL (http/https) or Google SC domain property (sc-domain:...)'
  );

export const DateRangeSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD format'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD format'),
});

// ═══════════════════════════════════════════════════════════════
// GSC Data Schemas
// ═══════════════════════════════════════════════════════════════

export const GSCQuerySchema = z.object({
  query: z.string(),
  clicks: z.number().int().gte(0),
  impressions: z.number().int().gte(0),
  ctr: z.number().gte(0).lte(1),
  position: z.number().gte(0),
});

export const GSCPageSchema = z.object({
  page: z.string().url(),
  clicks: z.number().int().gte(0),
  impressions: z.number().int().gte(0),
  ctr: z.number().gte(0).lte(1),
  position: z.number().gte(0),
});

export const GSCConsolidatedDataSchema = z.object({
  summary: z.object({
    totalClicks: z.number().int().gte(0),
    totalImpressions: z.number().int().gte(0),
    avgCtr: z.number().gte(0).lte(1),
    avgPosition: z.number().gte(0),
  }),
  queries: z.array(GSCQuerySchema).default([]),
  pages: z.array(GSCPageSchema).default([]),
  dailyTotals: z
    .array(
      z.object({
        date: z.string(),
        clicks: z.number().int().gte(0),
        impressions: z.number().int().gte(0),
      })
    )
    .default([]),
  metadata: z
    .object({
      extractedAt: z.string().optional(),
      gscEndDate: z.string().optional(),
      dataLagDays: z.number().optional(),
    })
    .optional(),
});

// ═══════════════════════════════════════════════════════════════
// User/Auth Schemas
// ═══════════════════════════════════════════════════════════════

export const UserEmailSchema = z.string().email('Invalid email address');

export const OAuthTokenSchema = z.object({
  accessToken: z.string().min(10),
  refreshToken: z.string().min(10).optional(),
  expiresAt: z.number().int().positive().optional(),
  tokenType: z.string().default('Bearer'),
});

export const SessionUserSchema = z.object({
  email: UserEmailSchema,
  provider: z.enum(['google', 'oauth']),
  connectedAt: z.number().int().positive(),
  lastActive: z.number().int().positive().optional(),
});

// ═══════════════════════════════════════════════════════════════
// Query Parameter Schemas
// ═══════════════════════════════════════════════════════════════

export const CockpitQueryParamsSchema = z.object({
  site: SiteURLSchema.optional(),
  days: z.coerce.number().int().gte(1).lte(365).default(90),
  refresh: z.coerce.boolean().default(false),
});

export const APIQueryParamsSchema = z.object({
  limit: z.coerce.number().int().gte(1).lte(100).default(10),
  offset: z.coerce.number().int().gte(0).default(0),
  sort: z.enum(['created', 'updated', 'name']).default('created'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

// ═══════════════════════════════════════════════════════════════
// Settings Schemas
// ═══════════════════════════════════════════════════════════════

export const UserSettingsSchema = z.object({
  bingApiKey: z.string().optional(),
  cloudflareToken: z.string().optional(),
  cloudflareZoneId: z.string().optional(),
  aiApiKey: z.string().optional(),
  pageSpeedApiKey: z.string().optional(),
  emailNotifications: z.boolean().default(true),
  autoRefresh: z.boolean().default(true),
  theme: z.enum(['light', 'dark']).default('dark'),
  preferredPeriod: z.enum(['7d', '28d', '90d']).default('7d'),
  timezone: z.string().max(50).optional(),
  reportHour: z.number().int().gte(0).lte(23).optional(),
  brandingScope: z.enum(['instance', 'personal']).optional(),
  domainControl: z
    .object({
      appHostname: z.string().max(120).optional(),
      appOrigin: z.string().max(250).optional(),
      docsUrl: z.string().max(250).optional(),
      helpCenterUrl: z.string().max(250).optional(),
      supportPortalUrl: z.string().max(250).optional(),
      supportEmail: z.string().max(100).optional(),
      sendingDomain: z.string().max(120).optional(),
      dnsTarget: z.string().max(200).optional(),
      domainStatus: DomainControlStatusSchema.optional(),
      sslStatus: DomainControlStatusSchema.optional(),
      emailAuthStatus: EmailAuthStatusSchema.optional(),
      notes: z.string().max(500).optional(),
    })
    .optional(),
  emailPrefs: z
    .object({
      lifecycle: z.boolean().optional(),
      productUpdates: z.boolean().optional(),
      seoTips: z.boolean().optional(),
      creditAlerts: z.boolean().optional(),
    })
    .optional(),
  branding: z
    .object({
      productName: z.string().max(50).optional(),
      tagline: z.string().max(120).optional(),
      logoUrl: z.string().max(200000).optional(),
      faviconUrl: z.string().max(200000).optional(),
      ogImageUrl: z.string().max(200000).optional(),
      dashboardTitle: z.string().max(100).optional(),
      reportFooter: z.string().max(160).optional(),
      primaryColor: z.string().optional(),
      secondaryColor: z.string().optional(),
      accentColor: z.string().optional(),
      accentHoverColor: z.string().optional(),
      accentBgColor: z.string().optional(),
      successColor: z.string().optional(),
      errorColor: z.string().optional(),
      supportEmail: z.string().max(100).optional(),
      fontFamily: z.string().max(120).optional(),
      fontCssImport: z.string().max(500).optional(),
      fontUrl: z.string().max(200000).optional(),
      customCss: z.string().max(BRANDING_CUSTOM_CODE_LIMITS.customCssMaxChars).optional(),
      customJs: z.string().max(BRANDING_CUSTOM_CODE_LIMITS.customJsMaxChars).optional(),
      allowUnsafeCustomJs: z.boolean().optional(),
      customJsCspPolicy: z.string().max(300).optional(),
    })
    .optional(),
  personalization: z
    .object({
      branding: z
        .object({
          productName: z.string().max(50).optional(),
          tagline: z.string().max(120).optional(),
          logoUrl: z.string().max(200000).optional(),
          faviconUrl: z.string().max(200000).optional(),
          ogImageUrl: z.string().max(200000).optional(),
          dashboardTitle: z.string().max(100).optional(),
          reportFooter: z.string().max(160).optional(),
          primaryColor: z.string().optional(),
          secondaryColor: z.string().optional(),
          accentColor: z.string().optional(),
          accentHoverColor: z.string().optional(),
          accentBgColor: z.string().optional(),
          successColor: z.string().optional(),
          errorColor: z.string().optional(),
          supportEmail: z.string().max(100).optional(),
          fontFamily: z.string().max(120).optional(),
          fontCssImport: z.string().max(500).optional(),
          fontUrl: z.string().max(200000).optional(),
          customCss: z.string().max(BRANDING_CUSTOM_CODE_LIMITS.customCssMaxChars).optional(),
          customJs: z.string().max(BRANDING_CUSTOM_CODE_LIMITS.customJsMaxChars).optional(),
          allowUnsafeCustomJs: z.boolean().optional(),
          customJsCspPolicy: z.string().max(300).optional(),
        })
        .optional(),
    })
    .optional(),
});

// ═══════════════════════════════════════════════════════════════
// Billing/Credit Schemas
// ═══════════════════════════════════════════════════════════════

export const CreditTransactionSchema = z.object({
  userId: z.string(),
  amount: z.number().int().positive('Credits must be positive'),
  type: z.enum(['purchase', 'consumption', 'refund', 'adjustment']),
  reason: z.string(),
  metadata: z.record(z.any()).optional(),
  timestamp: z.number().int().positive().optional(),
});

export const SubscriptionPlanSchema = z.enum([
  'free',
  'starter',
  'growth',
  'pro',
  'trial',
  'base',
  'enterprise',
]);

export const SubscriptionSchema = z.object({
  userId: z.string(),
  plan: SubscriptionPlanSchema,
  creditLimit: z.number().int().gte(0),
  activatedAt: z.number().int().positive(),
  expiresAt: z.number().int().positive().optional(),
  status: z.enum(['active', 'cancelled', 'expired']).default('active'),
});

// ═══════════════════════════════════════════════════════════════
// KV Cache Schemas (for shape validation on reads)
// ═══════════════════════════════════════════════════════════════

export const CachedConsolidatedDataSchema = z.object({
  data: GSCConsolidatedDataSchema,
  cachedAt: z.number().int().positive(),
  siteUrl: z.string().url(),
  days: z.number().int().gte(1).lte(365),
});

export const CachedAIResultSchema = z.object({
  timestamp: z.string(),
  response: z.string(),
  source: z.enum(['platform', 'user']).default('platform'),
  model: z.string(),
  summary: z.string().optional(),
  recommendations: z
    .array(
      z.object({
        text: z.string(),
        priority: z.enum(['high', 'medium', 'low']),
      })
    )
    .optional(),
});

// ═══════════════════════════════════════════════════════════════
// Request Body Schemas
// ═══════════════════════════════════════════════════════════════

export const SaveSettingsRequestSchema = UserSettingsSchema.strict();

export const ConsumeCreditsRequestSchema = z.object({
  action: z.string(),
  credits: z.number().int().positive(),
  metadata: z.record(z.any()).optional(),
});

export const CheckoutRequestSchema = z.object({
  plan: SubscriptionPlanSchema,
  email: UserEmailSchema,
  returnUrl: z.string().url().optional(),
});

const DistributionSurfaceIdSchema = z.enum([
  'information_presence',
  'discovery_presence',
  'visual_content_presence',
  'conversational_presence',
  'reputational_presence',
  'transactional_presence',
]);

const DistributionSurfaceStatusSchema = z.enum(['active', 'partial', 'not_active']);

const DistributionSurfaceProofStatusSchema = z.enum([
  'pending',
  'verified',
  'failed',
]);

const DistributionSurfaceProofRecordSchema = z.object({
  url: z.string().url(),
  status: DistributionSurfaceProofStatusSchema.default('pending'),
  httpStatus: z.coerce.number().int().gte(0).lte(999).nullable().optional(),
  checkedAt: z.string().datetime().nullable().optional(),
  verifiedAt: z.string().datetime().nullable().optional(),
  finalUrl: z.string().url().nullable().optional(),
  source: z.enum(['manual', 'auto-prefill', 'auto-verify']).optional(),
  error: z.string().max(160).nullable().optional(),
}).strict();

export const DistributionSurfaceEntrySchema = z.object({
  id: DistributionSurfaceIdSchema,
  status: DistributionSurfaceStatusSchema.default('not_active'),
  apiConnectedCount: z.coerce.number().int().gte(0).lte(50).default(0),
  pageUrlCount: z.coerce.number().int().gte(0).lte(1000).default(0),
  proofUrls: z.array(z.string().url()).max(10).optional(),
  proofChecks: z.array(DistributionSurfaceProofRecordSchema).max(24).optional(),
  lastAuditedAt: z.string().datetime().nullable().optional(),
  updatedAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  channelHints: z.array(z.string().max(120)).max(12).optional(),
}).strict();

export const DistributionSurfaceRegistryUpsertSchema = z.object({
  entries: z.array(DistributionSurfaceEntrySchema).max(6),
}).strict();

export const DistributionSurfaceStoredSchema = z.object({
  schemaVersion: z.string().optional(),
  updatedAt: z.string().datetime().nullable().optional(),
  entries: z.array(DistributionSurfaceEntrySchema).default([]),
}).strict();

// ═══════════════════════════════════════════════════════════════
// Helper: Parse and Validate URL Query Params
// ═══════════════════════════════════════════════════════════════

/** @param {*} url @param {*} schema */
export function validateQueryParams(url, schema) {
  try {
    const urlObj = new URL(url);
    const params = Object.fromEntries(urlObj.searchParams);
    return schema.parse(params);
  } catch (err) {
    if (err instanceof z.ZodError) {
      throw new Error(`Invalid query params: ${err.errors.map((e) => e.message).join(', ')}`);
    }
    throw err;
  }
}

// ═══════════════════════════════════════════════════════════════
// Helper: Safe JSON Parse with Schema
// ═══════════════════════════════════════════════════════════════

/** @param {*} json @param {*} schema */
export function parseJSON(json, schema) {
  try {
    const parsed = JSON.parse(json);
    return schema.parse(parsed);
  } catch (err) {
    if (err instanceof z.ZodError) {
      throw new Error(`Invalid JSON: ${err.errors.map((e) => e.message).join(', ')}`);
    }
    if (err instanceof SyntaxError) {
      throw new Error('Invalid JSON syntax');
    }
    throw err;
  }
}

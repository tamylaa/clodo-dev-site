/**
 * OpenAPI 3.1 Specification — Visibility Cockpit API
 *
 * This module exports the OpenAPI spec as a JavaScript object.
 * Served at GET /api/openapi.json for agent users and tooling.
 *
 * Versioning strategy:
 *   - All API routes under /api/v1/* (versioned)
 *   - Legacy /api/* routes remain for backward compatibility
 *   - New agent-facing endpoints use /api/v1/ exclusively
 *
 * @module api/openapi-spec
 */

import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { CACHE_HEADERS } from '../config/api-constants.mjs';

const _host = new URL(PLATFORM_DEFAULTS.siteUrl).hostname;

export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: `${PLATFORM_DEFAULTS.productName} API`,
    version: '1.0.0',
    description:
      'SEO visibility analytics platform API. Provides search performance data, AI-powered insights, billing management, and webhook integrations. Designed for both human dashboard users and autonomous AI agents.',
    contact: {
      name: 'API Support',
      url: `${PLATFORM_DEFAULTS.docsUrl}/api`,
    },
    license: {
      name: 'Proprietary',
    },
  },

  servers: [
    {
      url: '{protocol}://{host}',
      description: 'Multi-tenant instance',
      variables: {
        protocol: { default: 'https', enum: ['https', 'http'] },
        host: { default: _host, description: 'Tenant hostname' },
      },
    },
  ],

  // ── Security Schemes ─────────────────────────────────────────────
  components: {
    securitySchemes: {
      sessionCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'session',
        description: 'Session cookie set after OAuth sign-in',
      },
      bearerToken: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'API Key',
        description: 'API key for agent/programmatic access. Obtain from /my/settings.',
      },
      adminToken: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Admin Token',
        description: 'Admin authentication token for management endpoints',
      },
      webhookSignature: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Razorpay-Signature',
        description: 'HMAC signature for webhook payload verification',
      },
    },

    schemas: {
      // ── Common ────────────────────────────────────────────────────
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string', description: 'Error message' },
        },
        required: ['error'],
      },

      HealthCheck: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['healthy', 'degraded'] },
          version: { type: 'string' },
          checks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                status: { type: 'string', enum: ['healthy', 'degraded', 'not_configured'] },
              },
            },
          },
        },
      },

      // ── Billing ───────────────────────────────────────────────────
      BillingStatus: {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email' },
          plan: { type: 'string', enum: ['free', 'trial', 'base'] },
          period: { type: 'string', enum: ['monthly', 'quarterly', 'annual'], nullable: true },
          active: { type: 'boolean' },
          gateway: { type: 'string', enum: ['razorpay', 'stripe'], nullable: true },
          remainingDays: { type: 'integer' },
          expiresAt: { type: 'string', format: 'date-time', nullable: true },
          expired: { type: 'boolean' },
          credits: {
            type: 'object',
            properties: {
              balance: { type: 'integer' },
              totalPurchased: { type: 'integer' },
              totalUsed: { type: 'integer' },
              lastTopUp: { type: 'string', format: 'date-time', nullable: true },
            },
          },
          trialUsed: { type: 'boolean' },
          tier: {
            type: 'object',
            properties: {
              id: { type: 'string', enum: ['free', 'starter', 'growth', 'pro'] },
              name: { type: 'string' },
              billingModel: { type: 'string', enum: ['prepaid', 'postpaid'] },
              limits: { type: 'object' },
            },
          },
        },
      },

      TierInfo: {
        type: 'object',
        properties: {
          tiers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                tagline: { type: 'string' },
                monthlyUSD: { type: 'integer', description: 'Monthly price in USD cents' },
                badge: { type: 'string', nullable: true },
                limits: { type: 'object' },
                prepaid: { type: 'object' },
              },
            },
          },
          postpaid: { type: 'object' },
          addons: { type: 'object' },
          trial: { type: 'object' },
        },
      },

      // ── Analytics ─────────────────────────────────────────────────
      CockpitData: {
        type: 'object',
        description:
          'Aggregated cockpit data including KPIs, insights, health score, and recommendations',
        properties: {
          health: {
            type: 'object',
            properties: { score: { type: 'number' }, grade: { type: 'string' } },
          },
          kpis: {
            type: 'object',
            properties: {
              clicks: { type: 'integer' },
              impressions: { type: 'integer' },
              ctr: { type: 'number' },
              position: { type: 'number' },
            },
          },
          ranked: { type: 'array', description: 'Prioritized insights/recommendations' },
          quickWins: { type: 'array', description: 'Tasks completable in under 15 minutes' },
          progress: { type: 'object' },
          meta: { type: 'object' },
        },
      },

      // ── AI ────────────────────────────────────────────────────────
      AIRequest: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['chat', 'query', 'rewrite', 'forecast', 'analysis', 'score'],
          },
          prompt: { type: 'string', description: 'User prompt or content to process' },
          context: { type: 'object', description: 'Additional context for the AI request' },
        },
        required: ['action'],
      },

      AIResponse: {
        type: 'object',
        properties: {
          result: { type: 'string', description: 'AI-generated response' },
          creditsUsed: { type: 'integer' },
          creditsRemaining: { type: 'integer' },
          model: { type: 'string' },
        },
      },

      // ── API Key Auth ─────────────────────────────────────────────
      RotateKeyRequest: {
        type: 'object',
        properties: {
          label: {
            type: 'string',
            description: 'Optional display label for the rotated key (stored as metadata).',
          },
          ttlDays: {
            type: 'integer',
            minimum: 1,
            maximum: 365,
            description: 'Optional key lifetime in days. Defaults to 90.',
          },
        },
      },

      RotateKeyResponse: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            description: 'Raw API key, returned only once at rotation time.',
          },
          keyId: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time' },
          rotatedFrom: {
            type: 'string',
            description: 'Previous key id that was revoked during rotation.',
          },
        },
        required: ['key', 'keyId', 'expiresAt', 'rotatedFrom'],
      },

      RevokeKeyRequest: {
        type: 'object',
        properties: {
          keyId: { type: 'string', description: 'Identifier of the key to revoke.' },
        },
        required: ['keyId'],
      },

      RevokeKeyResponse: {
        type: 'object',
        properties: {
          revoked: { type: 'boolean' },
          keyId: { type: 'string' },
          revokedAt: { type: 'string', format: 'date-time' },
        },
        required: ['revoked', 'keyId', 'revokedAt'],
      },

      // ── Actions ───────────────────────────────────────────────────
      ActionEvent: {
        type: 'object',
        properties: {
          insightId: { type: 'string' },
          action: { type: 'string', enum: ['start', 'complete', 'verify', 'dismiss', 'snooze'] },
          notes: { type: 'string' },
        },
        required: ['insightId', 'action'],
      },

      UserSettings: {
        type: 'object',
        properties: {
          userEmail: { type: 'string', format: 'email' },
          siteId: { type: 'string' },
          settings: { type: 'object' },
          emailPrefs: { type: 'object', nullable: true },
          schedule: {
            type: 'object',
            properties: {
              timezone: { type: 'string' },
              reportHour: { type: 'integer', minimum: 0, maximum: 23 },
              updatedAt: { type: 'string', format: 'date-time', nullable: true },
            },
          },
        },
        required: ['userEmail', 'siteId', 'settings'],
      },

      UserSettingsUpdate: {
        type: 'object',
        description: 'Validated update payload for user settings.',
        properties: {
          userEmail: {
            type: 'string',
            format: 'email',
            description: 'Required for admin/service callers',
          },
          siteId: {
            type: 'string',
            description: 'Optional site override for admin/service callers',
          },
          timezone: { type: 'string' },
          reportHour: { type: 'integer', minimum: 0, maximum: 23 },
          emailPrefs: {
            type: 'object',
            properties: {
              lifecycle: { type: 'boolean' },
              productUpdates: { type: 'boolean' },
              seoTips: { type: 'boolean' },
              creditAlerts: { type: 'boolean' },
            },
            additionalProperties: false,
          },
          settings: {
            type: 'object',
            description: 'Additional namespaced settings persisted in user-settings payload',
          },
        },
        additionalProperties: false,
      },

      EnterpriseInquiryRequest: {
        type: 'object',
        properties: {
          userEmail: {
            type: 'string',
            format: 'email',
            description: 'Required for admin/service callers',
          },
          name: { type: 'string' },
          email: {
            type: 'string',
            format: 'email',
            description: 'Optional; defaults to authenticated user email when omitted.',
          },
          phone: { type: 'string' },
          company: { type: 'string' },
          countryCode: { type: 'string' },
        },
        required: ['name', 'phone'],
      },

      BillingCouponValidateRequest: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          purchaseType: { type: 'string', enum: ['trial', 'base', 'tier', 'credits'] },
          period: { type: 'string' },
        },
        required: ['code'],
      },

      BillingCouponValidateResponse: {
        type: 'object',
        properties: {
          valid: { type: 'boolean' },
          code: { type: 'string', nullable: true },
          type: { type: 'string', nullable: true },
          value: { type: 'number', nullable: true },
          description: { type: 'string', nullable: true },
          effect: { type: 'string', nullable: true },
          error: { type: 'string', nullable: true },
        },
        required: ['valid'],
      },

      ShareCreateRequest: {
        type: 'object',
        properties: {
          userEmail: {
            type: 'string',
            format: 'email',
            description: 'Required for admin/service callers',
          },
          siteId: {
            type: 'string',
            description: 'Optional site override for admin/service callers',
          },
          siteDomain: { type: 'string' },
          scopes: { type: 'array', items: { type: 'string' } },
          role: { type: 'string', enum: ['viewer', 'collaborator', 'contributor'] },
          label: { type: 'string' },
          expirySec: { type: 'integer', minimum: 60 },
        },
        required: ['scopes', 'role'],
        additionalProperties: false,
      },

      SharePauseRequest: {
        type: 'object',
        properties: {
          userEmail: {
            type: 'string',
            format: 'email',
            description: 'Required for admin/service callers',
          },
          paused: { type: 'boolean' },
        },
        required: ['paused'],
        additionalProperties: false,
      },

      SharesListResponse: {
        type: 'object',
        properties: {
          shares: { type: 'array', items: { type: 'object' } },
          tier: { type: 'string' },
          limits: { type: 'object' },
        },
      },

      // ── Automation Policy ───────────────────────────────────────
      AutomationPolicy: {
        type: 'object',
        properties: {
          id: { type: 'string', nullable: true },
          siteId: { type: 'string' },
          enabled: { type: 'boolean' },
          timezone: { type: 'string', example: 'UTC' },
          quietHoursStart: { type: 'integer', minimum: 0, maximum: 23, nullable: true },
          quietHoursEnd: { type: 'integer', minimum: 0, maximum: 23, nullable: true },
          cooldownMinutes: { type: 'integer', minimum: 0 },
          maxActionsPerDay: { type: 'integer', minimum: 1, nullable: true },
          manualPauseUntil: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          manualPauseReason: { type: 'string', nullable: true },
          createdAt: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          updatedAt: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          createdBy: { type: 'string', nullable: true },
          updatedBy: { type: 'string', nullable: true },
        },
        required: ['siteId', 'enabled', 'timezone', 'cooldownMinutes'],
      },

      AutomationPolicyUpdate: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Optional for admin/service calls' },
          enabled: { type: 'boolean' },
          timezone: { type: 'string' },
          quietHoursStart: { type: 'integer', minimum: 0, maximum: 23, nullable: true },
          quietHoursEnd: { type: 'integer', minimum: 0, maximum: 23, nullable: true },
          cooldownMinutes: { type: 'integer', minimum: 0 },
          maxActionsPerDay: { type: 'integer', minimum: 1, nullable: true },
          manualPauseUntil: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          manualPauseReason: { type: 'string', nullable: true },
        },
      },

      AutomationPauseRequest: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Optional for admin/service calls' },
          untilEpochSeconds: { type: 'integer', description: 'Pause expiration in epoch seconds' },
          reason: { type: 'string', nullable: true },
        },
        required: ['untilEpochSeconds'],
      },

      AutomationUnpauseRequest: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Optional for admin/service calls' },
        },
      },

      PolicyDecision: {
        type: 'object',
        properties: {
          id: { type: 'string', nullable: true },
          siteId: { type: 'string' },
          policyId: { type: 'string', nullable: true },
          workflow: { type: 'string' },
          actionType: { type: 'string' },
          allowed: { type: 'boolean' },
          reason: { type: 'string' },
          details: { type: 'object', nullable: true },
          decisionDate: { type: 'string' },
          decidedAt: { type: 'integer', description: 'Epoch seconds' },
        },
        required: ['siteId', 'workflow', 'actionType', 'allowed', 'reason', 'decisionDate'],
      },

      ShopLifecycleState: {
        type: 'object',
        properties: {
          shopId: { type: 'string' },
          state: {
            type: 'string',
            enum: ['active', 'uninstalled', 'pending_purge', 'purged', 'reinstalled'],
          },
          uninstalledAt: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          purgeScheduledAt: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          purgedAt: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          reinstalledAt: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          gdprReceivedAt: { type: 'integer', nullable: true, description: 'Epoch seconds' },
          metadata: { type: 'object' },
        },
        required: ['shopId', 'state', 'metadata'],
      },
    },
  },

  // ── Paths ─────────────────────────────────────────────────────────
  paths: {
    // ── Infrastructure ──────────────────────────────────────────────
    '/health': {
      get: {
        tags: ['Infrastructure'],
        summary: 'Health check',
        description: 'Returns service health status and component checks',
        operationId: 'getHealth',
        responses: {
          200: {
            description: 'Service healthy',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/HealthCheck' } },
            },
          },
        },
      },
    },

    '/api/openapi.json': {
      get: {
        tags: ['Infrastructure'],
        summary: 'OpenAPI specification',
        description: 'Returns this OpenAPI 3.1 spec document',
        operationId: 'getOpenAPISpec',
        responses: {
          200: {
            description: 'OpenAPI spec',
            content: { 'application/json': { schema: { type: 'object' } } },
          },
        },
      },
    },

    // ── Billing (legacy — prefer /api/v1/billing/*) ────────────────
    '/api/billing/status': {
      get: {
        tags: ['Billing'],
        summary: 'Get billing status (legacy)',
        description: 'Legacy path — prefer /api/v1/billing/status for envelope format',
        operationId: 'getBillingStatus',
        deprecated: true,
        security: [{ sessionCookie: [] }, { bearerToken: [] }],
        responses: {
          200: {
            description: 'Billing status',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/BillingStatus' } },
            },
          },
          401: {
            description: 'Not authenticated',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
    },

    '/api/billing/tiers': {
      get: {
        tags: ['Billing'],
        summary: 'Get available tiers and pricing (legacy)',
        description: 'Legacy path — prefer /api/v1/billing/tiers for envelope format',
        operationId: 'getTierInfo',
        deprecated: true,
        responses: {
          200: {
            description: 'Tier and pricing info',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/TierInfo' } } },
          },
        },
      },
    },

    '/my/billing/checkout': {
      post: {
        tags: ['Billing'],
        summary: 'Create checkout session',
        description: 'Initiates a payment checkout for a plan, credit pack, or add-on',
        operationId: 'createCheckout',
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  purchaseType: { type: 'string', enum: ['trial', 'base', 'credits'] },
                  period: { type: 'string', enum: ['monthly', 'quarterly', 'annual'] },
                  pack: { type: 'string' },
                  gateway: { type: 'string', enum: ['razorpay', 'stripe'] },
                  coupon: { type: 'string' },
                },
                required: ['purchaseType'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Checkout session created' },
          400: { description: 'Invalid request' },
          401: { description: 'Not authenticated' },
        },
      },
    },

    '/my/billing/coupon': {
      post: {
        tags: ['Billing'],
        summary: 'Validate coupon code',
        operationId: 'validateCoupon',
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  code: { type: 'string' },
                  purchaseType: { type: 'string' },
                  period: { type: 'string' },
                },
                required: ['code'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Coupon validation result' },
        },
      },
    },

    // ── User Cockpit (legacy — prefer /api/v1/cockpit) ──────────────
    '/api/my/cockpit-data': {
      get: {
        tags: ['Cockpit'],
        summary: 'Get cockpit data (legacy)',
        description: 'Legacy path — prefer /api/v1/cockpit for envelope format',
        operationId: 'getCockpitData',
        deprecated: true,
        security: [{ sessionCookie: [] }, { bearerToken: [] }],
        responses: {
          200: {
            description: 'Cockpit data',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/CockpitData' } },
            },
          },
          401: { description: 'Not authenticated' },
        },
      },
    },

    // ── Analytics API (v1 versioned) ──────────────────────────────
    '/api/v1/analytics/consolidated': {
      get: {
        tags: ['Analytics'],
        summary: 'Get consolidated analytics data',
        description:
          'Returns the latest consolidated analytics snapshot wrapped in the standard envelope { ok, data, error, meta }. Supports date range filtering.',
        operationId: 'v1GetConsolidatedAnalytics',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        parameters: [
          {
            name: 'from',
            in: 'query',
            schema: { type: 'string' },
            description: 'Start date (YYYY-MM-DD or relative like -30d)',
          },
          {
            name: 'to',
            in: 'query',
            schema: { type: 'string' },
            description: 'End date (YYYY-MM-DD or "now")',
          },
          {
            name: 'period',
            in: 'query',
            schema: { type: 'string', enum: ['7d', '30d', '90d', '180d', '365d'] },
            description: 'Preset period (overrides from/to)',
          },
        ],
        responses: {
          200: { description: 'Consolidated analytics data in envelope' },
          401: { description: 'Not authenticated' },
        },
      },
    },

    '/api/v1/analytics/recommendations': {
      get: {
        tags: ['Analytics'],
        summary: 'Get SEO recommendations',
        description:
          'Returns current AI-generated and rule-based SEO recommendations wrapped in envelope. Supports pagination.',
        operationId: 'v1GetRecommendations',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        parameters: [
          {
            name: 'page',
            in: 'query',
            schema: { type: 'integer', minimum: 1 },
            description: 'Page number (default: 1)',
          },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 200 },
            description: 'Items per page (default: 50, max: 200)',
          },
          {
            name: 'period',
            in: 'query',
            schema: { type: 'string', enum: ['7d', '30d', '90d', '180d', '365d'] },
            description: 'Data period for recommendation calculation',
          },
        ],
        responses: {
          200: { description: 'Recommendations list in envelope' },
        },
      },
    },

    '/api/v1/analytics/metrics': {
      get: {
        tags: ['Analytics'],
        summary: 'Get performance metrics',
        description:
          'Returns key performance metrics and trends wrapped in envelope. Supports date range filtering.',
        operationId: 'v1GetMetrics',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        parameters: [
          {
            name: 'from',
            in: 'query',
            schema: { type: 'string' },
            description: 'Start date (YYYY-MM-DD or relative like -30d)',
          },
          {
            name: 'to',
            in: 'query',
            schema: { type: 'string' },
            description: 'End date (YYYY-MM-DD or "now")',
          },
          {
            name: 'period',
            in: 'query',
            schema: { type: 'string', enum: ['7d', '30d', '90d', '180d', '365d'] },
            description: 'Preset period',
          },
        ],
        responses: {
          200: { description: 'Performance metrics in envelope' },
        },
      },
    },

    '/api/v1/analytics/insights': {
      get: {
        tags: ['Analytics'],
        summary: 'Get SEO insights',
        description:
          'Returns data-driven SEO insights and opportunities wrapped in envelope. Supports pagination and date filtering.',
        operationId: 'v1GetInsights',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        parameters: [
          {
            name: 'from',
            in: 'query',
            schema: { type: 'string' },
            description: 'Start date (YYYY-MM-DD or relative like -30d)',
          },
          {
            name: 'to',
            in: 'query',
            schema: { type: 'string' },
            description: 'End date (YYYY-MM-DD or "now")',
          },
          {
            name: 'period',
            in: 'query',
            schema: { type: 'string', enum: ['7d', '30d', '90d', '180d', '365d'] },
            description: 'Preset period',
          },
          {
            name: 'page',
            in: 'query',
            schema: { type: 'integer', minimum: 1 },
            description: 'Page number (default: 1)',
          },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 200 },
            description: 'Items per page (default: 50, max: 200)',
          },
        ],
        responses: {
          200: { description: 'Insights list in envelope' },
        },
      },
    },

    // ── V1 Cockpit ──────────────────────────────────────────────────
    '/api/v1/cockpit': {
      get: {
        tags: ['Cockpit'],
        summary: 'Get full cockpit data (v1)',
        description:
          'Returns full cockpit data including KPIs, health score, and recommendations in envelope format',
        operationId: 'v1GetCockpitData',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        responses: {
          200: {
            description: 'Cockpit data in envelope',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/CockpitData' } },
            },
          },
          401: { description: 'Not authenticated' },
        },
      },
    },

    // ── V1 Billing ──────────────────────────────────────────────────
    '/api/v1/billing/status': {
      get: {
        tags: ['Billing'],
        summary: 'Get billing status (v1)',
        description: 'Returns subscription, credits, and tier info in envelope format',
        operationId: 'v1GetBillingStatus',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        responses: {
          200: {
            description: 'Billing status in envelope',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/BillingStatus' } },
            },
          },
          401: { description: 'Not authenticated' },
        },
      },
    },

    '/api/v1/billing/tiers': {
      get: {
        tags: ['Billing'],
        summary: 'Get available tiers (v1, public)',
        description: 'Returns all tiers and pricing in envelope format. No auth required.',
        operationId: 'v1GetTierInfo',
        responses: {
          200: {
            description: 'Tier info in envelope',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/TierInfo' } } },
          },
        },
      },
    },

    '/api/v1/billing/coupons/validate': {
      post: {
        tags: ['Billing'],
        summary: 'Validate billing coupon',
        description: 'Validates coupon eligibility and returns its effect in envelope format.',
        operationId: 'v1ValidateBillingCoupon',
        security: [{ bearerToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/BillingCouponValidateRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Coupon validation result in envelope',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/BillingCouponValidateResponse' },
              },
            },
          },
          400: { description: 'Invalid payload' },
          401: { description: 'Bearer token required' },
        },
      },
    },

    '/api/v1/shop/lifecycle': {
      get: {
        tags: ['Lifecycle'],
        summary: 'Get shop lifecycle state',
        description:
          'Returns lifecycle state and timestamps for uninstall/reinstall/purge workflows. Endpoint disabled unless FF_UNINSTALL_POLICY_ENFORCE is enabled.',
        operationId: 'v1GetShopLifecycle',
        security: [{ bearerToken: [] }],
        parameters: [
          {
            name: 'shopId',
            in: 'query',
            schema: { type: 'string' },
            description: 'Optional shop/site override for admin/service calls',
          },
        ],
        responses: {
          200: {
            description: 'Lifecycle state in envelope',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ShopLifecycleState' },
              },
            },
          },
          401: { description: 'Bearer token required' },
          403: { description: 'Forbidden for cross-shop access' },
          404: { description: 'Endpoint disabled (FF_UNINSTALL_POLICY_ENFORCE=OFF)' },
        },
      },
    },

    '/api/v1/user/settings': {
      get: {
        tags: ['Settings'],
        summary: 'Get user settings',
        description:
          'Returns persisted user settings, email preferences, and schedule metadata. Requires FF_V1_PARITY_ENDPOINTS=ON.',
        operationId: 'v1GetUserSettings',
        security: [{ bearerToken: [] }],
        parameters: [
          {
            name: 'userEmail',
            in: 'query',
            schema: { type: 'string', format: 'email' },
            description: 'Required for admin/service callers',
          },
          {
            name: 'siteId',
            in: 'query',
            schema: { type: 'string' },
            description: 'Optional site override for admin/service callers',
          },
        ],
        responses: {
          200: {
            description: 'Settings in envelope',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UserSettings' },
              },
            },
          },
          400: { description: 'Missing required userEmail for system actor' },
          401: { description: 'Bearer token required' },
          403: { description: 'Forbidden cross-user/site access' },
          404: { description: 'Endpoint disabled (FF_V1_PARITY_ENDPOINTS=OFF)' },
        },
      },
      put: {
        tags: ['Settings'],
        summary: 'Update user settings',
        description:
          'Persists validated user settings and updates schedule/email preference keys where present. Requires FF_V1_PARITY_ENDPOINTS=ON.',
        operationId: 'v1UpdateUserSettings',
        security: [{ bearerToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UserSettingsUpdate' },
            },
          },
        },
        responses: {
          200: { description: 'Settings updated in envelope' },
          400: { description: 'Invalid payload' },
          401: { description: 'Bearer token required' },
          403: { description: 'Forbidden cross-user/site access' },
          404: { description: 'Endpoint disabled (FF_V1_PARITY_ENDPOINTS=OFF)' },
        },
      },
    },

    '/api/v1/enterprise/inquiries': {
      post: {
        tags: ['Enterprise'],
        summary: 'Submit enterprise inquiry',
        description: 'Submits an enterprise contact request. Requires Growth plan or higher.',
        operationId: 'v1CreateEnterpriseInquiry',
        security: [{ bearerToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/EnterpriseInquiryRequest' },
            },
          },
        },
        responses: {
          200: { description: 'Inquiry accepted in envelope' },
          400: { description: 'Invalid payload' },
          401: { description: 'Bearer token required' },
          402: { description: 'Plan tier too low for enterprise inquiry' },
          403: { description: 'Forbidden cross-user access' },
        },
      },
    },

    '/api/v1/shares': {
      get: {
        tags: ['Shares'],
        summary: 'List shares',
        description:
          'Lists share links for the authenticated user and tier limits. Requires FF_V1_PARITY_ENDPOINTS=ON.',
        operationId: 'v1ListShares',
        security: [{ bearerToken: [] }],
        parameters: [
          {
            name: 'userEmail',
            in: 'query',
            schema: { type: 'string', format: 'email' },
            description: 'Required for admin/service callers',
          },
        ],
        responses: {
          200: {
            description: 'Share list in envelope',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SharesListResponse' },
              },
            },
          },
          400: { description: 'Missing required userEmail for system actor' },
          401: { description: 'Bearer token required' },
          403: { description: 'Forbidden cross-user access' },
          404: { description: 'Endpoint disabled (FF_V1_PARITY_ENDPOINTS=OFF)' },
        },
      },
      post: {
        tags: ['Shares'],
        summary: 'Create share',
        description:
          'Creates a share link. Requires Starter plan or higher and FF_V1_PARITY_ENDPOINTS=ON.',
        operationId: 'v1CreateShare',
        security: [{ bearerToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ShareCreateRequest' },
            },
          },
        },
        responses: {
          201: { description: 'Share created in envelope' },
          400: { description: 'Invalid payload' },
          401: { description: 'Bearer token required' },
          402: { description: 'Plan tier too low' },
          403: { description: 'Forbidden cross-user/site access' },
          404: { description: 'Endpoint disabled (FF_V1_PARITY_ENDPOINTS=OFF)' },
        },
      },
    },

    '/api/v1/shares/{token}': {
      delete: {
        tags: ['Shares'],
        summary: 'Revoke share',
        description:
          'Revokes a share token for the authenticated user. Requires FF_V1_PARITY_ENDPOINTS=ON.',
        operationId: 'v1RevokeShare',
        security: [{ bearerToken: [] }],
        parameters: [
          { name: 'token', in: 'path', required: true, schema: { type: 'string' } },
          {
            name: 'userEmail',
            in: 'query',
            schema: { type: 'string', format: 'email' },
            description: 'Required for admin/service callers',
          },
        ],
        responses: {
          200: { description: 'Share revoked in envelope' },
          400: { description: 'Invalid token or query payload' },
          401: { description: 'Bearer token required' },
          403: { description: 'Forbidden cross-user access' },
          404: { description: 'Share not found' },
        },
      },
    },

    '/api/v1/shares/{token}/pause': {
      patch: {
        tags: ['Shares'],
        summary: 'Pause/unpause share',
        description:
          'Toggles pause state for an existing share token. Requires FF_V1_PARITY_ENDPOINTS=ON.',
        operationId: 'v1ToggleSharePause',
        security: [{ bearerToken: [] }],
        parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/SharePauseRequest' },
            },
          },
        },
        responses: {
          200: { description: 'Share pause state updated in envelope' },
          400: { description: 'Invalid token or request body' },
          401: { description: 'Bearer token required' },
          403: { description: 'Forbidden cross-user access' },
          404: { description: 'Share not found' },
        },
      },
    },

    // ── V1 API Key Auth ────────────────────────────────────────────
    '/api/v1/auth/keys/rotate': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate current API key',
        description:
          'Requires a valid current Bearer API key. The new key is returned once in the top-level `key` field and is never retrievable again. If lost, rotate again.',
        operationId: 'v1RotateApiKey',
        security: [{ bearerToken: [] }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RotateKeyRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Key rotated; new key returned once',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RotateKeyResponse' },
              },
            },
          },
          401: { description: 'Missing or invalid Bearer API key' },
          404: { description: 'Endpoint disabled (FF_AGENT_KEY_ROTATION_ENDPOINTS=OFF)' },
        },
      },
    },

    '/api/v1/auth/keys/revoke': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke API key by key id',
        description:
          'Requires valid Bearer API key (own keys) or admin Bearer token (any key). Idempotent: revoking an already-revoked key returns success.',
        operationId: 'v1RevokeApiKey',
        security: [{ bearerToken: [] }, { adminToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RevokeKeyRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Key revoked (or already revoked)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RevokeKeyResponse' },
              },
            },
          },
          401: { description: 'Missing or invalid credentials' },
          403: { description: 'Caller is not allowed to revoke requested key id' },
          404: { description: 'Endpoint disabled (FF_AGENT_KEY_ROTATION_ENDPOINTS=OFF)' },
        },
      },
    },

    // ── V1 AI ───────────────────────────────────────────────────────
    '/api/v1/ai/chat': {
      post: {
        tags: ['AI'],
        summary: 'Chat with your data (v1)',
        description: 'Natural language query over SEO data. Costs 1 AI credit. Returns envelope.',
        operationId: 'v1AiChat',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/AIRequest' } } },
        },
        responses: {
          200: { description: 'AI response in envelope' },
          402: { description: 'Insufficient credits' },
          429: { description: 'Rate limited' },
        },
      },
    },

    '/api/v1/ai/status': {
      get: {
        tags: ['AI'],
        summary: 'AI engine status (v1)',
        description: 'Returns AI engine availability wrapped in envelope',
        operationId: 'v1GetAIStatus',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        responses: {
          200: { description: 'AI status in envelope' },
        },
      },
    },

    // ── V1 Actions & Feedback ───────────────────────────────────────
    '/api/v1/actions/status': {
      post: {
        tags: ['Actions'],
        summary: 'Update action status (v1)',
        description:
          'Mark insight as started/completed/verified/dismissed/snoozed. Returns envelope.',
        operationId: 'v1UpdateActionStatus',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ActionEvent' } } },
        },
        responses: {
          200: { description: 'Status updated in envelope' },
        },
      },
    },

    '/api/v1/feedback/rate': {
      post: {
        tags: ['Feedback'],
        summary: 'Submit feedback (v1)',
        description: 'Rate a recommendation (helpful/not_helpful). Returns envelope.',
        operationId: 'v1SubmitFeedback',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  insightId: { type: 'string' },
                  rating: { type: 'string', enum: ['helpful', 'not_helpful'] },
                  comment: { type: 'string' },
                },
                required: ['insightId', 'rating'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Feedback recorded in envelope' },
        },
      },
    },

    // ── V1 Automation Policy ──────────────────────────────────────
    '/api/v1/automation/policy': {
      get: {
        tags: ['Policy'],
        summary: 'Get automation policy',
        description:
          'Returns the effective automation policy for the resolved tenant/site. Endpoint disabled unless FF_AUTOMATION_POLICY_GATE is enabled.',
        operationId: 'v1GetAutomationPolicy',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        parameters: [
          {
            name: 'siteId',
            in: 'query',
            schema: { type: 'string' },
            description: 'Admin/service only: target site override',
          },
        ],
        responses: {
          200: {
            description: 'Automation policy in envelope',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AutomationPolicy' } },
            },
          },
          403: { description: 'Forbidden for cross-site access' },
          404: { description: 'Endpoint disabled (FF_AUTOMATION_POLICY_GATE=OFF)' },
        },
      },
      put: {
        tags: ['Policy'],
        summary: 'Update automation policy',
        description:
          'Updates automation policy fields. Endpoint disabled unless FF_AUTOMATION_POLICY_GATE is enabled.',
        operationId: 'v1UpdateAutomationPolicy',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AutomationPolicyUpdate' },
            },
          },
        },
        responses: {
          200: {
            description: 'Updated policy in envelope',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AutomationPolicy' } },
            },
          },
          400: { description: 'Invalid payload' },
          403: { description: 'Forbidden for cross-site access' },
          404: { description: 'Endpoint disabled (FF_AUTOMATION_POLICY_GATE=OFF)' },
        },
      },
    },

    '/api/v1/automation/policy/decisions': {
      get: {
        tags: ['Policy'],
        summary: 'List automation policy decisions',
        description:
          'Returns paginated policy decisions for the resolved site. Endpoint disabled unless FF_AUTOMATION_POLICY_GATE is enabled.',
        operationId: 'v1ListAutomationPolicyDecisions',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        parameters: [
          {
            name: 'siteId',
            in: 'query',
            schema: { type: 'string' },
            description: 'Admin/service only: target site override',
          },
          {
            name: 'page',
            in: 'query',
            schema: { type: 'integer', minimum: 1 },
            description: 'Page number',
          },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 200 },
            description: 'Page size (max 200)',
          },
        ],
        responses: {
          200: {
            description: 'Decision list in envelope',
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/PolicyDecision' } },
              },
            },
          },
          403: { description: 'Forbidden for cross-site access' },
          404: { description: 'Endpoint disabled (FF_AUTOMATION_POLICY_GATE=OFF)' },
        },
      },
    },

    '/api/v1/automation/policy/pause': {
      post: {
        tags: ['Policy'],
        summary: 'Pause automation policy execution',
        description:
          'Sets a manual pause window until a specific epoch timestamp. Endpoint disabled unless FF_AUTOMATION_POLICY_GATE is enabled.',
        operationId: 'v1PauseAutomationPolicy',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AutomationPauseRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Updated policy in envelope',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AutomationPolicy' } },
            },
          },
          400: { description: 'Invalid payload' },
          403: { description: 'Forbidden for cross-site access' },
          404: { description: 'Endpoint disabled (FF_AUTOMATION_POLICY_GATE=OFF)' },
        },
      },
    },

    '/api/v1/automation/policy/unpause': {
      post: {
        tags: ['Policy'],
        summary: 'Clear automation policy pause',
        description:
          'Removes manual pause controls immediately. Endpoint disabled unless FF_AUTOMATION_POLICY_GATE is enabled.',
        operationId: 'v1UnpauseAutomationPolicy',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AutomationUnpauseRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Updated policy in envelope',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AutomationPolicy' } },
            },
          },
          403: { description: 'Forbidden for cross-site access' },
          404: { description: 'Endpoint disabled (FF_AUTOMATION_POLICY_GATE=OFF)' },
        },
      },
    },

    // ── V1 Infrastructure ───────────────────────────────────────────
    '/api/v1/openapi.json': {
      get: {
        tags: ['Infrastructure'],
        summary: 'OpenAPI spec (v1)',
        description: 'Returns this OpenAPI 3.1 spec document',
        operationId: 'v1GetOpenAPISpec',
        responses: {
          200: { description: 'OpenAPI spec' },
        },
      },
    },

    '/api/v1/health': {
      get: {
        tags: ['Infrastructure'],
        summary: 'Health check (v1)',
        description: 'Returns service health in envelope format',
        operationId: 'v1GetHealth',
        responses: {
          200: { description: 'Health status in envelope' },
        },
      },
    },

    // ── V1 Admin ────────────────────────────────────────────────────
    '/api/v1/diagnostics/slo': {
      get: {
        tags: ['Admin'],
        summary: 'SLO diagnostics (v1)',
        description: 'Returns SLI/SLO metrics in envelope format. Admin only.',
        operationId: 'v1GetSLODiagnostics',
        security: [{ adminToken: [] }],
        responses: {
          200: { description: 'Diagnostic data in envelope' },
          403: { description: 'Unauthorized' },
        },
      },
    },

    // ── V1 Agent Key Management (additional) ─────────────────────────
    '/api/v1/auth/keys/current': {
      get: {
        tags: ['Agent Auth'],
        summary: 'Get current API key metadata',
        description:
          'Returns metadata about the currently authenticated API key (creation date, permissions, key ID). Does not reveal the key secret.',
        operationId: 'v1GetCurrentKey',
        security: [{ bearerToken: [] }],
        responses: {
          200: { description: 'Key metadata in envelope' },
          401: { description: 'Bearer token not provided or invalid' },
        },
      },
    },

    // ── V1 Click / Event Tracking ──────────────────────────────────
    '/api/v1/events/click': {
      post: {
        tags: ['Events'],
        summary: 'Track a click event',
        description:
          'Records a click/interaction event for journey tracking and engagement analytics.',
        operationId: 'v1TrackClick',
        security: [{ bearerToken: [] }, { sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  target: { type: 'string', description: 'The element or URL clicked' },
                  context: {
                    type: 'string',
                    description: 'Page context (e.g. dashboard, cockpit)',
                  },
                  metadata: { type: 'object', description: 'Additional event metadata' },
                },
                required: ['target'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Click recorded' },
          400: { description: 'Invalid payload' },
        },
      },
    },

    // ── V1 Data Export ──────────────────────────────────────────────
    '/api/v1/data/export': {
      get: {
        tags: ['Agent Data'],
        summary: 'Bulk data export',
        description:
          'Exports user data (credits, sites, recommendations, KV entries) in a single request. Supports filtering via `include` query parameter.',
        operationId: 'v1DataExport',
        security: [{ bearerToken: [] }],
        parameters: [
          {
            name: 'include',
            in: 'query',
            schema: { type: 'string', default: 'credits,sites,recommendations' },
            description:
              'Comma-separated list of data sections to include: credits, sites, recommendations, kv',
          },
          {
            name: 'format',
            in: 'query',
            schema: { type: 'string', default: 'json' },
            description: 'Output format (json)',
          },
        ],
        responses: {
          200: { description: 'Exported data in envelope' },
          401: { description: 'Bearer token required' },
        },
      },
    },

    // ── Legacy Analytics API (pre-v1, backward compatible) ──────────
    '/api/analytics/consolidated': {
      get: {
        tags: ['Analytics'],
        summary: 'Get consolidated analytics (legacy)',
        description: 'Legacy path — prefer /api/v1/analytics/consolidated for envelope format',
        operationId: 'getConsolidatedAnalytics',
        deprecated: true,
        security: [{ bearerToken: [] }, { adminToken: [] }],
        responses: {
          200: { description: 'Consolidated analytics data' },
          401: { description: 'Not authenticated' },
        },
      },
    },

    '/api/recommendations': {
      get: {
        tags: ['Analytics'],
        summary: 'Get SEO recommendations (legacy)',
        description: 'Legacy path — prefer /api/v1/analytics/recommendations',
        operationId: 'getRecommendations',
        deprecated: true,
        security: [{ bearerToken: [] }, { adminToken: [] }],
        responses: {
          200: { description: 'Recommendations list' },
        },
      },
    },

    '/api/metrics': {
      get: {
        tags: ['Analytics'],
        summary: 'Get performance metrics (legacy)',
        description: 'Legacy path — prefer /api/v1/analytics/metrics',
        operationId: 'getMetrics',
        deprecated: true,
        security: [{ bearerToken: [] }, { adminToken: [] }],
        responses: {
          200: { description: 'Performance metrics' },
        },
      },
    },

    '/api/insights': {
      get: {
        tags: ['Analytics'],
        summary: 'Get SEO insights (legacy)',
        description: 'Legacy path — prefer /api/v1/analytics/insights',
        operationId: 'getInsights',
        deprecated: true,
        security: [{ bearerToken: [] }, { adminToken: [] }],
        responses: {
          200: { description: 'Insights list' },
        },
      },
    },

    // ── AI Engine (legacy — prefer /api/v1/ai/*) ───────────────────
    '/api/ai/chat': {
      post: {
        tags: ['AI'],
        summary: 'Chat with your data (legacy)',
        description: 'Legacy path — prefer /api/v1/ai/chat for envelope format. Costs 1 AI credit.',
        operationId: 'aiChat',
        deprecated: true,
        security: [{ sessionCookie: [] }, { bearerToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AIRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'AI response',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AIResponse' } },
            },
          },
          402: { description: 'Insufficient credits' },
          429: { description: 'Rate limited' },
        },
      },
    },

    '/api/ai/rewrite': {
      post: {
        tags: ['AI'],
        summary: 'AI content rewrite (legacy)',
        description: 'Legacy path — no v1 equivalent yet. Costs 3 AI credits.',
        operationId: 'aiRewrite',
        deprecated: true,
        security: [{ sessionCookie: [] }, { bearerToken: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/AIRequest' } } },
        },
        responses: {
          200: { description: 'Rewritten content' },
          402: { description: 'Insufficient credits' },
        },
      },
    },

    '/api/ai/status': {
      get: {
        tags: ['AI'],
        summary: 'AI engine status (legacy)',
        description: 'Legacy path — prefer /api/v1/ai/status for envelope format',
        operationId: 'getAIStatus',
        deprecated: true,
        responses: {
          200: { description: 'AI engine status' },
        },
      },
    },

    // ── Actions (legacy — prefer /api/v1/actions/*) ─────────────────
    '/api/actions/status': {
      post: {
        tags: ['Actions'],
        summary: 'Update action status (legacy)',
        description: 'Legacy path — prefer /api/v1/actions/status for envelope format',
        operationId: 'updateActionStatus',
        deprecated: true,
        security: [{ sessionCookie: [] }, { bearerToken: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ActionEvent' } } },
        },
        responses: {
          200: { description: 'Status updated' },
        },
      },
    },

    '/api/feedback/rate': {
      post: {
        tags: ['Feedback'],
        summary: 'Submit feedback rating (legacy)',
        description: 'Legacy path — prefer /api/v1/feedback/rate for envelope format',
        operationId: 'submitFeedback',
        deprecated: true,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  insightId: { type: 'string' },
                  rating: { type: 'string', enum: ['helpful', 'not_helpful'] },
                  comment: { type: 'string' },
                },
                required: ['insightId', 'rating'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Feedback recorded' },
        },
      },
    },

    // ── Webhooks ────────────────────────────────────────────────────
    '/api/webhooks/stripe': {
      post: {
        tags: ['Webhooks'],
        summary: 'Stripe webhook',
        description: 'Receives Stripe payment events. Verified by signature.',
        operationId: 'stripeWebhook',
        security: [{ webhookSignature: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object' } } },
        },
        responses: {
          200: { description: 'Webhook processed' },
          400: { description: 'Invalid signature' },
        },
      },
    },

    '/api/webhooks/razorpay': {
      post: {
        tags: ['Webhooks'],
        summary: 'Razorpay webhook',
        description: 'Receives Razorpay payment events. Verified by HMAC signature.',
        operationId: 'razorpayWebhook',
        security: [{ webhookSignature: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object' } } },
        },
        responses: {
          200: { description: 'Webhook processed' },
          400: { description: 'Invalid signature' },
        },
      },
    },

    // ── OAuth ───────────────────────────────────────────────────────
    '/api/oauth/google/init': {
      get: {
        tags: ['OAuth'],
        summary: 'Initiate Google OAuth flow',
        description: 'Redirects to Google consent screen for Search Console access',
        operationId: 'initGoogleOAuth',
        responses: {
          302: { description: 'Redirect to Google consent' },
        },
      },
    },

    '/api/oauth/google/callback': {
      get: {
        tags: ['OAuth'],
        summary: 'Google OAuth callback',
        description: 'Handles the OAuth callback from Google, exchanges code for tokens',
        operationId: 'googleOAuthCallback',
        responses: {
          302: { description: 'Redirect to /my on success' },
          400: { description: 'OAuth error' },
        },
      },
    },

    // ── Admin ───────────────────────────────────────────────────────
    '/api/diagnostics/slo': {
      get: {
        tags: ['Admin'],
        summary: 'SLO diagnostic data',
        description: 'Returns SLI/SLO metrics and diagnostic information',
        operationId: 'getSLODiagnostics',
        security: [{ adminToken: [] }],
        responses: {
          200: { description: 'Diagnostic data' },
          403: { description: 'Unauthorized' },
        },
      },
    },

    '/api/tenants': {
      get: {
        tags: ['Admin'],
        summary: 'List tenants',
        description: 'Returns all configured tenants',
        operationId: 'listTenants',
        security: [{ adminToken: [] }],
        responses: {
          200: { description: 'Tenant list' },
          403: { description: 'Unauthorized' },
        },
      },
    },

    // ── Agent / Execution Queue ─────────────────────────────────────────
    '/api/agent/queue': {
      get: {
        tags: ['Agent'],
        summary: 'List execution queue items',
        description:
          'Returns the full agent execution queue state: active, pending approval, in-flight, ledger, and cumulative impact. Filter by status with ?status=pending|inflight.',
        operationId: 'getAgentQueue',
        parameters: [
          {
            name: 'siteId',
            in: 'query',
            required: true,
            schema: { type: 'string' },
            description: 'Site scope identifier',
          },
          {
            name: 'status',
            in: 'query',
            schema: { type: 'string', enum: ['pending', 'inflight'] },
            description: 'Optional filter',
          },
        ],
        responses: {
          200: { description: 'Queue state returned' },
          400: { description: 'Missing siteId' },
        },
      },
    },

    '/api/agent/queue/{id}': {
      get: {
        tags: ['Agent'],
        summary: 'Get single queue item',
        description: 'Returns a specific execution queue item by ID.',
        operationId: 'getAgentQueueItem',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'siteId', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Item returned' },
          404: { description: 'Item not found' },
        },
      },
    },

    '/api/agent/queue/{id}/approve': {
      post: {
        tags: ['Agent'],
        summary: 'Approve a queued action',
        description: 'Approves a pending-approval item and triggers orchestrator execution.',
        operationId: 'approveAgentQueueItem',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'siteId', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Item approved and executed' },
          400: { description: 'Item not actionable or missing scope' },
        },
      },
    },

    '/api/agent/queue/{id}/reject': {
      post: {
        tags: ['Agent'],
        summary: 'Reject a queued action',
        description: 'Rejects a pending-approval item with an optional reason.',
        operationId: 'rejectAgentQueueItem',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'siteId', in: 'query', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { reason: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          200: { description: 'Item rejected' },
          400: { description: 'Item not actionable or missing scope' },
        },
      },
    },

    '/api/agent/queue/{id}/rollback': {
      post: {
        tags: ['Agent'],
        summary: 'Rollback a completed action',
        description: 'Rolls back a previously executed action using its snapshot.',
        operationId: 'rollbackAgentQueueItem',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'siteId', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Rollback executed' },
          400: { description: 'Item not actionable or missing scope' },
        },
      },
    },

    '/api/agent/ledger': {
      get: {
        tags: ['Agent'],
        summary: 'Get execution ledger',
        description: 'Returns the full execution ledger with cumulative impact statistics.',
        operationId: 'getAgentLedger',
        parameters: [{ name: 'siteId', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Ledger and impact returned' },
          400: { description: 'Missing siteId' },
        },
      },
    },

    '/api/agent/orchestrator/run': {
      post: {
        tags: ['Agent'],
        summary: 'Trigger orchestrator run',
        description:
          'Manually triggers the agent orchestrator to process the queue for the given scope.',
        operationId: 'runAgentOrchestrator',
        parameters: [{ name: 'siteId', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Orchestrator run completed' },
          400: { description: 'Missing siteId' },
          500: { description: 'Orchestrator run failed' },
        },
      },
    },

    '/api/agent/mcp': {
      post: {
        tags: ['Agent'],
        summary: 'MCP JSON-RPC endpoint',
        description:
          'Accepts JSON-RPC 2.0 requests for the Model Context Protocol server (14 tools).',
        operationId: 'agentMCP',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['jsonrpc', 'method'],
                properties: {
                  jsonrpc: { type: 'string', enum: ['2.0'] },
                  id: { type: ['string', 'number'] },
                  method: { type: 'string' },
                  params: { type: 'object' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'JSON-RPC response' },
        },
      },
    },
  },

  tags: [
    { name: 'Infrastructure', description: 'Health checks, diagnostics, and system status' },
    { name: 'Auth', description: 'API key and authentication lifecycle endpoints' },
    { name: 'Cockpit', description: 'Cockpit data and rendering' },
    { name: 'Analytics', description: 'SEO analytics data and insights' },
    { name: 'AI', description: 'AI-powered content analysis and rewrites' },
    { name: 'Billing', description: 'Subscription, credits, and payment management' },
    { name: 'Settings', description: 'User settings and preference management' },
    { name: 'Lifecycle', description: 'Shop uninstall lifecycle and purge status' },
    { name: 'Shares', description: 'Share link lifecycle management' },
    { name: 'Enterprise', description: 'Enterprise contact and escalation flows' },
    { name: 'Actions', description: 'Task management and progress tracking' },
    { name: 'Feedback', description: 'User feedback on recommendations' },
    { name: 'Policy', description: 'Automation policy controls and policy decision history' },
    { name: 'OAuth', description: 'OAuth flows for Google Search Console' },
    { name: 'Webhooks', description: 'Payment gateway webhook receivers' },
    { name: 'Admin', description: 'Administrative and management endpoints' },
    { name: 'Agent', description: 'AI agent execution queue, orchestrator, and MCP endpoints' },
  ],
};

/**
 * Build a request-aware OpenAPI spec with the active hostname as the default server.
 * @param {Request|string|null} [request]
 * @returns {object}
 */
/**
 * Build a tenant-aware OpenAPI spec.
 *
 * @param {Request|string|null} [request]
 * @param {object|null} [tenant] - Resolved tenant context (from resolveTenantContext)
 * @returns {object} OpenAPI spec with branding injected from tenant config
 */
export function buildOpenAPISpec(request = null, tenant = null) {
  const spec = JSON.parse(JSON.stringify(OPENAPI_SPEC));

  // Inject tenant branding into the info block
  const brand = tenant?.config?.branding ?? null;
  const domainControl = tenant?.config?.domainControl ?? null;
  const productName =
    (typeof brand?.productName === 'string' && brand.productName.trim()) ||
    PLATFORM_DEFAULTS.productName;
  const productDescription =
    (typeof brand?.productTagline === 'string' && brand.productTagline.trim()) ||
    spec.info.description;
  const docsUrl =
    (typeof domainControl?.docsUrl === 'string' && domainControl.docsUrl.trim()) ||
    PLATFORM_DEFAULTS.docsUrl;
  const supportEmail =
    (typeof domainControl?.supportEmail === 'string' && domainControl.supportEmail.trim()) || '';

  spec.info.title = `${productName} API`;
  spec.info.description = productDescription;
  spec.info.contact = {
    name: `${productName} Support`,
    url: `${docsUrl}/api`,
    ...(supportEmail ? { email: supportEmail } : {}),
  };

  if (!request) {
    return spec;
  }

  try {
    const url = request instanceof Request ? new URL(request.url) : new URL(String(request));
    if (spec?.servers?.[0]?.variables?.host) {
      spec.servers[0].variables.host.default = url.host;
    }
    // Override contact URL with the actual request origin if no branded docs URL
    if (!domainControl?.docsUrl?.trim()) {
      spec.info.contact.url = `${url.origin}/docs`;
    }
    return spec;
  } catch {
    return spec;
  }
}

/**
 * Serve the OpenAPI spec as JSON.
 * @param {Request|string|null} [request]
 * @param {object|null} [tenant]
 * @returns {Response}
 */
export function handleOpenAPISpec(request = null, tenant = null) {
  const spec = buildOpenAPISpec(request, tenant);
  return new Response(JSON.stringify(spec, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': CACHE_HEADERS.PUBLIC_LONG,
      'Access-Control-Allow-Origin': '*',
    },
  });
}

/**
 * Minimal i18n-ready message catalog for API/user-facing responses.
 * English is the current default and fallback locale.
 */

const EN_MESSAGES = Object.freeze({
  INTERNAL_SERVER_ERROR: 'Internal server error',
  INVALID_SIGNATURE: 'Invalid signature',
  WEBHOOK_VALIDATION_NOT_CONFIGURED: 'Webhook validation not configured',
  INVALID_JSON: 'Invalid JSON',
  ACTIVE_PLAN_REQUIRED_AI: 'Active plan required for AI features',
  INSUFFICIENT_AI_CREDITS: 'Insufficient AI credits',
  UNAUTHORIZED_BEARER_OR_DASHBOARD: 'Unauthorized - use Bearer token or access from dashboard',
  RATE_LIMITED_RETRY: 'Rate limited - try again in {seconds}s',
  NOT_AUTHENTICATED: 'Not authenticated',
  AUTHENTICATION_REQUIRED: 'Authentication required',
  UNAUTHORIZED: 'Unauthorized',
  INVALID_JSON_BODY: 'Invalid JSON body',
  INVALID_REQUEST: 'Invalid request',
  INVALID_CHECKOUT_REQUEST: 'Invalid checkout request',
  TRIAL_ALREADY_USED: 'Trial already used. Choose a plan instead.',
  FREE_TIER_NO_PAYMENT: 'Free tier does not require payment',
  INVALID_TIER_OR_PERIOD: "Invalid tier '{tier}' or period '{period}'",
  INVALID_PERIOD: 'Invalid period',
  INVALID_CREDIT_PACK: 'Invalid credit pack',
  INVALID_PURCHASE_TYPE: 'Invalid purchaseType. Use: trial, tier, base, or credits',
  AMOUNT_BELOW_MINIMUM:
    'Amount {amount} is below the minimum charge ({minimum} {currency}). Use a different coupon or contact support.',
  ACTIVATED_WITH_COUPON: 'Activated with coupon!',
  PAYMENT_TEMPORARILY_UNAVAILABLE:
    'Payment service temporarily unavailable. Please try again in a minute.',
  MISSING_VERIFICATION_FIELDS: 'Missing verification fields',
  PAYMENT_VERIFICATION_FAILED: 'Payment verification failed',
  NO_STRIPE_PAYMENT_FOUND: 'No Stripe payment found',
  STRIPE_NOT_CONFIGURED: 'Stripe not configured',
  PORTAL_CREATION_FAILED: 'Portal creation failed',
  NO_CODE_PROVIDED: 'No code provided',
  CHECKOUT_ITEM_TRIAL: '{productName} Trial',
  CHECKOUT_DESC_TRIAL: '{days}-day trial + {credits} AI credits',
  CHECKOUT_ITEM_BASE: '{productName} ({period})',
  CHECKOUT_DESC_BASE: '{months} month access',
  NOT_AVAILABLE: 'Not available',
  MISSING_QUERY_PARAM: 'Missing ?q= parameter',
  NO_REMEMBERED_SESSION: 'No remembered session',
  KV_NOT_BOUND: 'KV not bound',
  NO_INSIGHTS_GENERATED_YET: 'No insights generated yet',
  D1_NOT_BOUND: 'D1 not bound',
  NOT_FOUND: 'Not found',
  SERVER_MISCONFIGURATION: 'Server misconfiguration',
  ACTION_ROUTE_NOT_FOUND: 'Action route not found',
  FEEDBACK_ROUTE_NOT_FOUND: 'Feedback route not found',
  ANALYTICS_ROUTE_NOT_FOUND: 'Analytics route not found',
  X_SHOP_HEADER_REQUIRED: 'X-Shop header required',
  AI_ROUTE_NOT_FOUND: 'AI route not found',
  AI_ENGINE_NOT_CONFIGURED: 'AI Engine not configured',
  AI_NOT_AVAILABLE_CONFIGURE:
    'AI not available. Add your own OpenAI API key in Settings, or contact support.',
  AI_ENGINE_NO_RESPONSE: 'AI Engine did not return a response. It may be temporarily unavailable.',
  AI_ANALYSIS_TEMP_UNAVAILABLE: 'AI analysis temporarily unavailable',
  CONTENT_REWRITES_GENERATED_SUCCESS: 'Content rewrites generated successfully',
  CONTENT_REWRITES_GENERATED_NOT_STORED: 'Generated but failed to store rewrites',
  CONTENT_REWRITES_NO_DATA: 'No content audit data or AI Engine unavailable',
  REWRITE_NOT_FOUND: 'Rewrite not found',
  FAILED_APPROVE_REWRITE: 'Failed to approve rewrite',
  FAILED_REJECT_REWRITE: 'Failed to reject rewrite',
  REWRITE_APPROVED_ACTION_CREATED: 'Rewrite approved and action item created',
  REWRITE_REJECTED: 'Rewrite rejected',
  REWRITE_REJECTED_WITH_FEEDBACK: 'Rewrite rejected with feedback',
  REWRITE_ID_REQUIRED: 'rewriteId is required',
  FORECASTS_GENERATED_SUCCESS: 'Forecasts generated successfully',
  FORECAST_GENERATION_FAILED: 'Forecast generation failed - check AI Engine connection',
  SCHEMA_GENERATION_FAILED: 'Schema generation failed - check AI Engine connection',
  AI_REQUEST_FAILED_CHECK_API_KEY: 'AI request failed. Please check your API key and try again.',
  OAUTH_CONNECTION_EXPIRED_RECONNECT:
    'Your {provider} connection has expired. Please reconnect to continue.',
  OAUTH_SETUP_INCOMPLETE_CONTACT_SUPPORT: 'Connection setup is incomplete. Please contact support.',
  OAUTH_APP_VERIFICATION_FAILED_CONTACT_SUPPORT:
    'This {provider} app configuration could not be verified. Please contact support.',
  OAUTH_SIGNIN_LINK_EXPIRED_RESTART:
    'This sign-in link is no longer valid. Please start the connection again.',
  OAUTH_ACCESS_CANCELLED_RETRY: '{provider} access was canceled. You can retry anytime.',
  OAUTH_PROVIDER_TEMPORARILY_UNAVAILABLE:
    '{provider} is temporarily unavailable. Please try again in a few minutes.',
  OAUTH_EMAIL_PERMISSION_REQUIRED:
    'We could not access your email from {provider}. Please reconnect and allow email access.',
  OAUTH_CONNECTION_FAILED_RETRY:
    'We could not complete the {provider} connection. Please try again.',
  SEO_TITLE_MISSING_TOO_SHORT: 'Missing or too-short SEO title',
  SEO_TITLE_TOO_LONG: 'SEO title too long ({length} chars, max 60)',
  META_DESCRIPTION_MISSING_TOO_SHORT: 'Missing or too-short meta description',
  META_DESCRIPTION_TOO_LONG: 'Meta description too long ({length} chars, max 160)',
  IMAGES_MISSING_ALT_TEXT: '{count} image(s) missing alt text',
  NO_PRODUCT_IMAGES: 'No product images',
  THIN_PRODUCT_DESCRIPTION: 'Thin product description (< 100 words)',

  // Agent Execution Queue
  QUEUE_ITEM_NOT_FOUND: 'Queue item not found',
  QUEUE_ITEM_ID_REQUIRED: 'Queue item ID is required',
  QUEUE_ITEM_APPROVED: 'Action approved',
  QUEUE_ITEM_REJECTED: 'Action rejected',
  QUEUE_ITEM_EXECUTED: 'Action executed successfully',
  QUEUE_ITEM_ROLLED_BACK: 'Action rolled back',
  QUEUE_ITEM_NOT_ACTIONABLE: 'Item is not in an actionable state',
  QUEUE_ITEM_ALREADY_TERMINAL: 'Item has already reached a terminal state',
  QUEUE_LIMIT_REACHED: 'Active queue limit reached ({limit} items)',
  QUEUE_POLICY_DENIED: 'Automation policy denied: {reason}',
  QUEUE_DEDUP_SKIPPED: 'Duplicate action skipped — same fix proposed within {days} days',

  // MCP
  MCP_TOOL_NOT_FOUND: 'Unknown MCP tool: {tool}',
  MCP_INVALID_PARAMS: 'Invalid parameters for tool {tool}',
  MCP_SITE_ID_REQUIRED: 'Site ID is required for this tool',
});

export const MESSAGE_CATALOG = Object.freeze({
  en: EN_MESSAGES,
});

export function getMessage(key, variables = {}, locale = 'en') {
  const language = MESSAGE_CATALOG[locale] || MESSAGE_CATALOG.en;
  const fallback = MESSAGE_CATALOG.en[key] || key;
  const template = language[key] || fallback;

  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_all, variableName) => {
    if (!Object.prototype.hasOwnProperty.call(variables, variableName)) {
      return '';
    }
    const value = variables[variableName];
    return value == null ? '' : String(value);
  });
}

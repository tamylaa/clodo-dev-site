/**
 * Cockpit AI Copy Constants
 *
 * Centralizes user-facing cockpit AI text so behavior can be tuned without
 * scattering literals across SSR templates and client-side runtime code.
 */

export const COCKPIT_AI_COPY = Object.freeze({
  ACCESS_REQUIRED_TOOLTIP: 'Restore AI access in Billing to continue',
  ACTIONS_UNAVAILABLE_TOOLTIP: 'AI actions are unavailable right now',
  ACCESS_REQUIRED_SECTION_HINT:
    'Restore AI access in Billing to use chat, rewrites, schema, and forecast actions.',
  OFFLINE_SECTION_HINT:
    'AI Engine is temporarily unavailable. Saved AI output remains visible while live actions are offline.',
  ACCESS_REQUIRED_INPUT_PLACEHOLDER: 'Open Billing to restore AI chat',
  OFFLINE_INPUT_PLACEHOLDER: 'AI chat is temporarily unavailable',
  ACCESS_REQUIRED_TOAST: 'Restore AI access in Billing to continue.',
  BILLING_INSUFFICIENT_TITLE: 'Insufficient AI credits',
  BILLING_INSUFFICIENT_BODY:
    'Balance: {balance} credits remaining. This action costs {cost} credit{creditSuffix}.',
  BILLING_INSUFFICIENT_TOAST: 'Insufficient AI credits. Top up to continue.',
  BILLING_PLAN_REQUIRED_TITLE: 'Active plan required',
  BILLING_PLAN_REQUIRED_BODY:
    'AI features require an active plan. Open Billing to restore live AI actions.',
  BILLING_PLAN_REQUIRED_TOAST: 'Active plan required for AI features.',
  BILLING_TOP_UP_CTA: 'Top Up Credits',
  BILLING_UPGRADE_CTA: 'Upgrade Plan',
  CREDIT_BALANCE_LABEL: '{balance} credits remaining',
  CREDIT_WARNING_ZERO: 'AI credits exhausted. Top up to continue.',
  CREDIT_WARNING_LOW: '{remaining} AI credit{creditSuffix} remaining.',
  CREDIT_WARNING_EXPIRING: 'Plan expires in {days} day{daySuffix}.',
  FEATURE_CHAT: 'AI chat',
  FEATURE_REWRITES: 'content rewrites',
  FEATURE_FORECASTS: 'AI forecasts',
  FEATURE_SCHEMA: 'schema generation',
  FEATURE_REWRITE_FEEDBACK: 'rewrite feedback',
  STATUS_CONNECTED: 'AI Engine: Connected - {count} capabilities active',
  STATUS_ACCESS_REQUIRED: 'AI Engine: Access required - open Billing to restore live AI actions',
  STATUS_OFFLINE: 'AI Engine: Offline - saved AI output remains available',
  PROACTIVE_FALLBACK_NO_DATA:
    'Based on your current snapshot, your CTR is {ctrPct}%. I can suggest title and description improvements to help lift clicks. Want me to start with the top opportunities?',
  REWRITE_SAVE_FAILED: 'Could not save that rewrite right now. Please try again.',
  REWRITE_FEEDBACK_FAILED: 'Could not submit that feedback right now. Please try again.',
  REWRITE_REQUEST_FAILED: 'AI Engine could not process this request. Please try again in a moment.',
  FORECAST_REQUEST_FAILED:
    'AI Engine could not process this forecast request. Please try again shortly.',
  SCHEMA_REQUEST_FAILED: 'AI Engine could not generate schema right now. Please try again.',
});

# Logging Events

Canonical event names for structured logs in production worker paths.
Add new events here before using them in source.

## Auth Events
- auth_success
- auth_failed
- auth_expired
- key_rotated
- key_revoked

## Credit Events
- credit_consumed
- credit_insufficient
- credit_added
- credit_reconciled
- credit_drift_detected

## AI Events
- ai_call_started
- ai_call_complete
- ai_call_failed
- ai_rate_limited
- ai_cost_recorded

## Workflow Events
- workflow_started
- workflow_complete
- workflow_failed
- workflow_blocked_by_policy
- workflow_deferred

## Lifecycle Events
- shop_installed
- shop_uninstalled
- shop_reinstalled
- shop_gdpr_received
- shop_purged

## Rate Limit Events
- rate_limit_exceeded
- rate_limit_shadow_mismatch

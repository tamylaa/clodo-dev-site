/**
 * OAuth Error Constants
 *
 * Provides stable error-code to i18n-key mapping for user-facing OAuth
 * responses. Keeps copy policy centralized and reusable.
 */

export const OAUTH_DEFAULT_PROVIDER_LABEL = 'Google';

export const OAUTH_ERROR_MESSAGE_KEY_BY_CODE = Object.freeze({
  invalid_grant: 'OAUTH_CONNECTION_EXPIRED_RECONNECT',
  redirect_uri_mismatch: 'OAUTH_SETUP_INCOMPLETE_CONTACT_SUPPORT',
  unauthorized_client: 'OAUTH_APP_VERIFICATION_FAILED_CONTACT_SUPPORT',
  invalid_code: 'OAUTH_SIGNIN_LINK_EXPIRED_RESTART',
  access_denied: 'OAUTH_ACCESS_CANCELLED_RETRY',
  server_error: 'OAUTH_PROVIDER_TEMPORARILY_UNAVAILABLE',
  email_extraction_failed: 'OAUTH_EMAIL_PERMISSION_REQUIRED',
});

export const OAUTH_ERROR_FALLBACK_MESSAGE_KEY = 'OAUTH_CONNECTION_FAILED_RETRY';

/**
 * Shopify OAuth Integration Module
 * 
 * Enables Shopify app to use Google OAuth for:
 * - GSC (Google Search Console) data extraction
 * - Gmail integration (future)
 * - Google Drive integration (future)
 * 
 * Pattern: Used by Shopify app routes for OAuth workflows
 * Transport: Service binding to main worker for OAuth operations
 */

import { jsonResponse, errorResponse } from '../utils/response.mjs';
import { SB_HEADERS } from '../../../shared/contracts.mjs';

/**
 * OAuth integration for Shopify app
 * Handles initiation, status checking, and disconnection
 */
export class ShopifyOAuthClient {
  constructor(env, shop) {
    this.env = env;
    this.shop = shop;
    this.workerUrl = env.WORKER_URL || 'https://visibility-analytics.workers.dev';
  }

  /**
   * Initiate OAuth flow for Shopify app
   */
  async initiateOAuth(provider = 'gsc') {
    try {
      const callbackUrl = `${this.workerUrl}/api/oauth/google/callback`;
      const returnUrl = `/shopify/oauth-complete?provider=${provider}`;

      const url = new URL(`${this.workerUrl}/api/oauth/google/initiate`);
      url.searchParams.set('provider', provider);
      url.searchParams.set('returnUrl', returnUrl);

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          [SB_HEADERS.SHOP_DOMAIN]: this.shop
        }
      });

      if (!response.ok) {
        const error = await response.json();
        return { success: false, error: error.error || 'Failed to initiate OAuth' };
      }

      return {
        success: true,
        ...(await response.json())
      };
    } catch (error) {
      console.error('[ShopifyOAuth] Initiation error:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Check OAuth connection status
   */
  async checkStatus(provider = 'gsc') {
    try {
      const url = new URL(`${this.workerUrl}/api/oauth/google/status`);
      url.searchParams.set('provider', provider);

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          [SB_HEADERS.SHOP_DOMAIN]: this.shop
        }
      });

      if (!response.ok) {
        return { connected: false, error: 'Status check failed' };
      }

      return await response.json();
    } catch (error) {
      console.error('[ShopifyOAuth] Status check error:', error);
      return { connected: false, error: error.message };
    }
  }

  /**
   * Disconnect OAuth
   */
  async disconnect(provider = 'gsc') {
    try {
      const response = await fetch(`${this.workerUrl}/api/oauth/google/disconnect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [SB_HEADERS.SHOP_DOMAIN]: this.shop
        },
        body: JSON.stringify({ provider })
      });

      if (!response.ok) {
        const error = await response.json();
        return { success: false, error: error.error };
      }

      return { success: true, ...(await response.json()) };
    } catch (error) {
      console.error('[ShopifyOAuth] Disconnect error:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Get access token for API calls (for internal use)
   */
  async getAccessToken(provider = 'gsc') {
    try {
      // This would be called internally by extractors
      // Actual token retrieval happens in the main worker
      const status = await this.checkStatus(provider);
      if (!status.connected) {
        throw new Error('OAuth not connected');
      }
      // Token is retrieved by main worker, returned in status
      return status;
    } catch (error) {
      console.error('[ShopifyOAuth] Get token error:', error);
      throw error;
    }
  }
}

/**
 * GET /shopify/api/oauth/gsc/status
 * Check OAuth connection status
 */
export async function handleOAuthStatus(request, env, ctx, auth) {
  const shop = auth.shop;
  const url = new URL(request.url);
  const provider = url.searchParams.get('provider') || 'gsc';

  const client = new ShopifyOAuthClient(env, shop);
  const status = await client.checkStatus(provider);

  return jsonResponse({
    shop,
    provider,
    ...status
  });
}

/**
 * GET /shopify/api/oauth/gsc/initiate
 * Get OAuth authorization URL
 */
export async function handleOAuthInitiate(request, env, ctx, auth) {
  const shop = auth.shop;
  const url = new URL(request.url);
  const provider = url.searchParams.get('provider') || 'gsc';

  const client = new ShopifyOAuthClient(env, shop);
  const result = await client.initiateOAuth(provider);

  if (!result.success) {
    return errorResponse(result.error, 400);
  }

  return jsonResponse({
    shop,
    provider,
    ...result
  });
}

/**
 * POST /shopify/api/oauth/gsc/disconnect
 * Disconnect OAuth account
 */
export async function handleOAuthDisconnect(request, env, ctx, auth) {
  const shop = auth.shop;
  let body = {};
  try {
    body = await request.json();
  } catch {} /* silent: empty body is valid — defaults to provider='gsc' */

  const provider = body.provider || 'gsc';
  const client = new ShopifyOAuthClient(env, shop);
  const result = await client.disconnect(provider);

  if (!result.success) {
    return errorResponse(result.error, 400);
  }

  return jsonResponse({
    shop,
    provider,
    ...result
  });
}

/**
 * POST /shopify/api/oauth/gsc/callback
 * Handle OAuth callback (internal redirect from main worker)
 * This allows the Shopify app to be notified when OAuth completes
 */
export async function handleOAuthCallback(request, env, ctx, auth) {
  const shop = auth.shop;
  const url = new URL(request.url);
  const provider = url.searchParams.get('provider') || 'gsc';
  const success = url.searchParams.get('success') === 'true';
  const error = url.searchParams.get('error');

  if (!success) {
    return errorResponse(error || 'OAuth callback failed', 400);
  }

  return jsonResponse({
    shop,
    provider,
    success: true,
    message: 'OAuth connection successful'
  });
}

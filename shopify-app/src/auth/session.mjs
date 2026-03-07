/**
 * KV-backed session storage for Shopify shop installations.
 * Key pattern: shop-session:{shop} → { accessToken, scope, installedAt, updatedAt }
 * Session TTL: No TTL — persists until app/uninstalled webhook cleans up.
 *
 * NOTE: Prefix is 'shop-session:' (not 'session:') to avoid collision with
 * cockpit user sessions when KV_SESSIONS points to the same physical namespace
 * as KV_ANALYTICS. Both store keys with `list({ prefix })` enumeration.
 */

const SESSION_PREFIX = 'shop-session:';

/**
 * Store a shop session after OAuth completes.
 * @param {string} shop – e.g. "my-store.myshopify.com"
 * @param {{ accessToken: string, scope: string, installedAt: string }} data
 * @param {{ KV_SESSIONS: KVNamespace }} env
 */
export async function createSession(shop, data, env) {
  if (!shop || !data?.accessToken) {
    throw new Error('Cannot create session: missing shop or accessToken');
  }

  const session = {
    shop,
    accessToken: data.accessToken,
    scope: data.scope || '',
    installedAt: data.installedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await env.KV_SESSIONS.put(
    `${SESSION_PREFIX}${shop}`,
    JSON.stringify(session)
    // No TTL — sessions persist until explicit deletion (uninstall)
  );

  return session;
}

/**
 * Retrieve a shop session.
 * @returns {Promise<{ shop, accessToken, scope, installedAt, updatedAt } | null>}
 */
export async function getSession(shop, env) {
  if (!shop) return null;

  const raw = await env.KV_SESSIONS.get(`${SESSION_PREFIX}${shop}`);
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Delete a shop session (called on app/uninstalled webhook).
 */
export async function deleteSession(shop, env) {
  if (!shop) return;
  await env.KV_SESSIONS.delete(`${SESSION_PREFIX}${shop}`);
}

/**
 * Check if a shop has an active session (has installed the app).
 */
export async function hasSession(shop, env) {
  const session = await getSession(shop, env);
  return session !== null;
}

/**
 * Update specific fields on an existing session.
 * Only allows safe fields to be updated — shop, accessToken, and installedAt
 * cannot be overwritten through this method.
 */
export async function updateSession(shop, updates, env) {
  const existing = await getSession(shop, env);
  if (!existing) return null;

  // Only allow specific fields to be updated (deny-list immutable fields)
  const { shop: _s, accessToken: _t, installedAt: _i, ...safeUpdates } = updates || {};

  const updated = {
    ...existing,
    ...safeUpdates,
    updatedAt: new Date().toISOString(),
  };

  await env.KV_SESSIONS.put(
    `${SESSION_PREFIX}${shop}`,
    JSON.stringify(updated)
  );

  return updated;
}

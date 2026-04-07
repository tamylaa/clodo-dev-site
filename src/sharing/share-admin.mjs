/**
 * Share Admin — Admin-only share listing across all users.
 *
 * Provides a cross-user view of all share links stored in KV_ANALYTICS.
 * Useful for platform-level monitoring: who is sharing, how many accesses,
 * expired/paused/active breakdown, etc.
 *
 * Route:
 *   GET /admin/shares?status=active&limit=50&cursor=...
 *
 * KV layout (reads):
 *   share:{token}           → ShareRecord JSON
 *   shares-by-user:{email}  → string[] of token ids
 *
 * @module sharing/share-admin
 */

import { SHARE_KV_KEYS, SHARE_STATUS } from './share-constants.mjs';

/**
 * GET /admin/shares — list all share links across all users.
 *
 * Query params:
 *   status  — optional: 'active' | 'paused' | 'revoked' | 'expired' (filter)
 *   owner   — optional: email address to filter by owner
 *   limit   — optional: max records to return (default 50, max 200)
 *   cursor  — optional: KV list cursor for pagination
 *
 * Strategy:
 *   1. KV list with prefix "shares-by-user:" to enumerate all owners.
 *   2. For each owner, load their token index, then load each share record.
 *   3. Optionally filter by status/owner.
 *
 * @param {Request} request
 * @param {object} env
 * @param {object|null} tenant
 * @returns {Promise<Response>}
 */
export async function handleAdminListShares(request, env, tenant = null) {
  const url = new URL(request.url);
  const statusFilter = url.searchParams.get('status') || null;
  const ownerFilter = url.searchParams.get('owner') || null;
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '50', 10), 200);
  const cursor = url.searchParams.get('cursor') || undefined;

  const kv = tenant
    ? { list: (o) => tenant.kvList(o), get: (k, t) => tenant.kvGet(k, t) }
    : env.KV_ANALYTICS;

  try {
    // Step 1: List all owner index keys via KV prefix scan
    const listResult = await kv.list({
      prefix: 'shares-by-user:',
      limit: 100,
      cursor,
    });

    const allShares = [];

    // Step 2: For each owner, load tokens → load share records
    for (const key of listResult.keys) {
      const ownerEmail = key.name.replace('shares-by-user:', '');

      // If owner filter specified, skip non-matching owners
      if (ownerFilter && ownerEmail !== ownerFilter) {
        continue;
      }

      const tokens = (await kv.get(key.name, 'json')) || [];

      for (const token of tokens) {
        const record = await kv.get(SHARE_KV_KEYS.token(token), 'json');
        if (!record) {
          continue;
        }

        // Mark expired records inline (belt-and-suspenders)
        if (
          record.expiresAt &&
          record.expiresAt < Date.now() &&
          record.status === SHARE_STATUS.ACTIVE
        ) {
          record.status = SHARE_STATUS.EXPIRED;
        }

        // Apply status filter
        if (statusFilter && record.status !== statusFilter) {
          continue;
        }

        allShares.push({
          token: record.token,
          owner: record.owner,
          siteId: record.siteId,
          siteDomain: record.siteDomain,
          scopes: record.scopes,
          role: record.role,
          label: record.label,
          status: record.status,
          tier: record.tier,
          accessCount: record.accessCount || 0,
          lastAccessedAt: record.lastAccessedAt
            ? new Date(record.lastAccessedAt).toISOString()
            : null,
          createdAt: record.createdAt
            ? new Date(record.createdAt).toISOString()
            : null,
          expiresAt: record.expiresAt
            ? new Date(record.expiresAt).toISOString()
            : null,
        });
      }
    }

    // Sort by most recently created (ISO strings sort lexicographically correctly)
    allShares.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    // Truncate to limit
    const page = allShares.slice(0, limit);

    // Summary stats
    const summary = {
      total: allShares.length,
      active: allShares.filter((s) => s.status === SHARE_STATUS.ACTIVE).length,
      paused: allShares.filter((s) => s.status === SHARE_STATUS.PAUSED).length,
      expired: allShares.filter((s) => s.status === SHARE_STATUS.EXPIRED).length,
      revoked: allShares.filter((s) => s.status === SHARE_STATUS.REVOKED).length,
      uniqueOwners: new Set(allShares.map((s) => s.owner)).size,
      totalAccesses: allShares.reduce((sum, s) => sum + (s.accessCount || 0), 0),
    };

    return new Response(
      JSON.stringify({
        ok: true,
        data: {
          shares: page,
          summary,
          pagination: {
            returned: page.length,
            total: allShares.length,
            cursor: listResult.list_complete ? null : listResult.cursor,
            hasMore: !listResult.list_complete,
          },
        },
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    console.error('[AdminShares] Error:', err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Failed to list shares',
        detail: err.message,
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

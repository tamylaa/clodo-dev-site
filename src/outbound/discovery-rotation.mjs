/**
 * Discovery Rotation State — KV-backed rotation for query/subreddit/keyword pools.
 *
 * Each source tracks an index into its rotation pool, advancing once per cron run.
 * This prevents scraping the same queries/subs every hour, maximising pool freshness.
 *
 * KV Keys:
 *   outbound:rotation:hn        — { queryIndex: N }
 *   outbound:rotation:reddit    — { subIndex: N }
 *   outbound:rotation:apollo    — { groupIndex: N }
 *
 * All keys have a 30-day TTL so rotation state is eventually reset.
 *
 * @module outbound/discovery-rotation
 */

import { TTL } from '../config/ttl.mjs';

const KV_PREFIX = 'outbound:rotation:';
const ROTATION_TTL = TTL.OUTBOUND_DISCOVERY || 86400 * 30;

/**
 * Get the current rotation index for a source, then advance it.
 * Returns the index to use THIS run (before increment).
 *
 * @param {object} kv — KV_ANALYTICS namespace
 * @param {string} source — Rotation key (e.g. 'hn', 'reddit', 'apollo')
 * @param {number} poolSize — Total items in the rotation pool
 * @returns {Promise<number>} Index to use for this run
 */
export async function getAndAdvanceIndex(kv, source, poolSize, siteId = null) {
  if (!kv || poolSize <= 0) {
    return 0;
  }

  const scopedSiteId = typeof siteId === 'string' && siteId.trim() ? siteId.trim() : null;
  const key = scopedSiteId ? `${KV_PREFIX}${source}:${scopedSiteId}` : `${KV_PREFIX}${source}`;
  let currentIndex = 0;

  try {
    const raw = await kv.get(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      currentIndex = (parsed.index ?? 0) % poolSize;
    }
  } catch {
    /* start from 0 on parse error */
  }

  // Advance for next run
  const nextIndex = (currentIndex + 1) % poolSize;
  try {
    await kv.put(key, JSON.stringify({ index: nextIndex }), { expirationTtl: ROTATION_TTL });
  } catch {
    /* non-critical — worst case we repeat a query */
  }

  return currentIndex;
}

/**
 * Get the last Reddit `after` cursor for pagination within a subreddit.
 *
 * @param {object} kv — KV_ANALYTICS namespace
 * @param {string} subreddit — Subreddit name
 * @returns {Promise<string|null>} The `after` cursor, or null for page 1
 */
export async function getRedditCursor(kv, subreddit, siteId = null) {
  if (!kv) {
    return null;
  }
  const scopedSiteId = typeof siteId === 'string' && siteId.trim() ? siteId.trim() : null;
  const key = scopedSiteId
    ? `${KV_PREFIX}reddit:cursor:${subreddit}:${scopedSiteId}`
    : `${KV_PREFIX}reddit:cursor:${subreddit}`;
  try {
    return await kv.get(key);
  } catch {
    return null;
  }
}

/**
 * Store the Reddit `after` cursor for a subreddit (for next cron run).
 *
 * @param {object} kv — KV_ANALYTICS namespace
 * @param {string} subreddit — Subreddit name
 * @param {string|null} cursor — The `after` value from Reddit JSON response
 */
export async function setRedditCursor(kv, subreddit, cursor, siteId = null) {
  if (!kv) {
    return;
  }
  const scopedSiteId = typeof siteId === 'string' && siteId.trim() ? siteId.trim() : null;
  const key = scopedSiteId
    ? `${KV_PREFIX}reddit:cursor:${subreddit}:${scopedSiteId}`
    : `${KV_PREFIX}reddit:cursor:${subreddit}`;
  try {
    if (cursor) {
      await kv.put(key, cursor, { expirationTtl: 86400 * 7 }); // 7d TTL
    }
  } catch {
    /* non-critical */
  }
}

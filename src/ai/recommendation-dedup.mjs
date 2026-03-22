/**
 * Recommendation Deduplication & History
 * 
 * Before sending recommendations, checks history to:
 * 1. Skip if identical recommendation was already acted on → measure impact instead
 * 2. Escalate priority if previously recommended but not acted on
 * 3. Merge overlapping recommendations (same page + same category)
 * 4. Prevent "improve your title tags" spam across runs
 */

import { TTL_MS } from '../config/ttl.mjs';

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Deduplicate recommendations against prior history.
 * 
 * @param {Array} newRecs - Freshly generated recommendations
 * @param {Array} priorBatches - Previous recommendation batches from KV
 * @returns {{ recommendations: Array, stats: Object }}
 */
export function deduplicateRecommendations(newRecs, priorBatches = []) {
  // Normalize: ensure newRecs is always an array
  const recsArray = Array.isArray(newRecs) ? newRecs : (newRecs ? [newRecs] : []);
  if (recsArray.length === 0) {
    return { recommendations: [], stats: { total: 0, kept: 0, escalated: 0, skipped: 0, merged: 0 } };
  }

  // Build a history index: key → { rec, status, batchAge }
  const history = buildHistoryIndex(priorBatches);

  const kept = [];
  let escalated = 0;
  let skipped = 0;

  for (const rec of recsArray) {
    const key = recKey(rec);
    const prior = history.get(key);

    if (!prior) {
      // Brand new recommendation — keep as-is
      kept.push(rec);
      continue;
    }

    // Was it acted on or completed?  Skip it — impact measurement handles the rest
    if (prior.status === 'completed' || prior.status === 'acted') {
      skipped++;
      continue;
    }

    // It was previously recommended but NOT acted on → escalate priority
    const escalatedRec = escalate(rec, prior);
    kept.push(escalatedRec);
    escalated++;
  }

  // Merge overlapping recommendations (same page + same category)
  const merged = mergeOverlapping(kept);
  const mergeCount = kept.length - merged.length;

  return {
    recommendations: merged,
    stats: {
      total: recsArray.length,
      kept: merged.length,
      escalated,
      skipped,
      merged: mergeCount
    }
  };
}

// ── History index ──────────────────────────────────────────────────────

function buildHistoryIndex(batches) {
  const index = new Map();

  for (const batch of batches) {
    if (!batch?.recommendations) {continue;}
    const batchAge = daysSince(batch.createdAt);

    for (const rec of batch.recommendations) {
      const key = recKey(rec);
      const existing = index.get(key);

      // Keep the most recent entry for each key
      if (!existing || existing.batchAge > batchAge) {
        index.set(key, {
          rec,
          status: rec.status || 'generated',
          batchAge,
          previousPriority: rec.priority || 'medium',
          timesRecommended: (existing?.timesRecommended || 0) + 1
        });
      } else if (existing) {
        existing.timesRecommended++;
      }
    }
  }

  return index;
}

// ── Key generation ─────────────────────────────────────────────────────

/**
 * Generate a dedup key for a recommendation.
 * Key = category + normalized affected pages + normalized affected keywords
 */
function recKey(rec) {
  const category = (rec.category || 'general').toLowerCase();
  
  const pages = normalizeList(rec.affectedPages || rec.context?.affectedPages || []);
  const keywords = normalizeList(rec.affectedKeywords || rec.context?.affectedQueries || []);

  // If no pages or keywords, fall back to title similarity
  if (pages.length === 0 && keywords.length === 0) {
    return `${category}:title:${normalizeText(rec.title || '')}`;
  }

  return `${category}:${pages.join(',')}:${keywords.join(',')}`;
}

function normalizeList(arr) {
  if (!Array.isArray(arr)) {return [];}
  return arr
    .map(s => normalizeText(String(s)))
    .filter(Boolean)
    .sort();
}

function normalizeText(text) {
  return text.toLowerCase().trim().replace(/\s+/g, ' ');
}

// ── Escalation ─────────────────────────────────────────────────────────

const PRIORITY_ORDER = ['low', 'medium', 'high', 'critical'];

function escalate(rec, prior) {
  const currentIdx = PRIORITY_ORDER.indexOf(rec.priority || 'medium');
  const newIdx = Math.min(currentIdx + 1, PRIORITY_ORDER.length - 1);

  return {
    ...rec,
    priority: PRIORITY_ORDER[newIdx],
    escalated: true,
    escalationReason: `Previously recommended ${prior.timesRecommended} time(s) without action (last status: ${prior.status})`,
    previousPriority: rec.priority || 'medium',
    timesRecommended: (prior.timesRecommended || 0) + 1
  };
}

// ── Merge overlapping ──────────────────────────────────────────────────

function mergeOverlapping(recs) {
  if (recs.length <= 1) {return recs;}

  // Group by category + primary page
  const groups = new Map();

  for (const rec of recs) {
    const category = rec.category || 'general';
    const primaryPage = (rec.affectedPages || rec.context?.affectedPages || [])[0] || '';
    const groupKey = `${category}:${normalizeText(primaryPage)}`;

    if (!groups.has(groupKey)) {
      groups.set(groupKey, []);
    }
    groups.get(groupKey).push(rec);
  }

  const result = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      result.push(group[0]);
      continue;
    }

    // Merge: keep the highest-priority rec, fold others' keywords and evidence in
    group.sort((a, b) => {
      const aIdx = PRIORITY_ORDER.indexOf(a.priority || 'medium');
      const bIdx = PRIORITY_ORDER.indexOf(b.priority || 'medium');
      return bIdx - aIdx; // highest priority first
    });

    const primary = { ...group[0] };

    // Merge affected keywords from all group members
    const allKeywords = new Set(primary.affectedKeywords || primary.context?.affectedQueries || []);
    const allPages = new Set(primary.affectedPages || primary.context?.affectedPages || []);

    for (let i = 1; i < group.length; i++) {
      const other = group[i];
      for (const kw of (other.affectedKeywords || other.context?.affectedQueries || [])) {allKeywords.add(kw);}
      for (const pg of (other.affectedPages || other.context?.affectedPages || [])) {allPages.add(pg);}

      // Append evidence
      if (other.evidence && other.evidence !== primary.evidence) {
        primary.evidence = (primary.evidence || '') + '; ' + other.evidence;
      }
    }

    primary.affectedKeywords = [...allKeywords];
    primary.affectedPages = [...allPages];
    primary.mergedCount = group.length;

    result.push(primary);
  }

  return result;
}

// ── Helpers ────────────────────────────────────────────────────────────

function daysSince(dateStr) {
  if (!dateStr) {return Infinity;}
  const then = new Date(dateStr).getTime();
  const now = Date.now();
  return Math.max(0, (now - then) / TTL_MS.ONE_DAY);
}

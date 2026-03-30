/**
 * Share Metadata — Builds a task→share mapping for cockpit status indicators.
 *
 * Extracts action:{taskId} sub-scopes from a user's share list and aggregates
 * share count + total view count per task. Used by component-renderers to show
 * "Shared · X views" badges on task cards.
 *
 * @module sharing/share-metadata
 */

import { SHARE_STATUS } from './share-constants.mjs';

/**
 * Build a Map of taskId → share metadata from a user's share list.
 *
 * @param {object[]} shares - Array of ShareRecords from listShares()
 * @returns {object} Map of taskId → { shareCount, totalViews, hasCollaborator, lastSharedAt }
 *
 * @example
 *   const shares = await listShares(env, 'alice@example.com');
 *   const meta = buildShareMetadataMap(shares);
 *   // meta['task-42'] → { shareCount: 2, totalViews: 15, hasCollaborator: true, lastSharedAt: 1700000000000 }
 *   // meta._global → { totalShares: 5, totalViews: 42, activeShares: 3 }
 */
export function buildShareMetadataMap(shares) {
  if (!shares || !Array.isArray(shares) || shares.length === 0) {
    return { _global: { totalShares: 0, totalViews: 0, activeShares: 0 } };
  }

  const metadata = {};
  let totalViews = 0;
  let activeShares = 0;

  for (const share of shares) {
    if (!share || !share.scopes) {
      continue;
    }

    const isActive = share.status === SHARE_STATUS.ACTIVE;
    if (isActive) {
      activeShares++;
    }
    totalViews += share.accessCount || 0;

    // Extract task IDs from action:{taskId} sub-scopes
    for (const scope of share.scopes) {
      if (!scope.startsWith('action:')) {
        continue;
      }
      const taskId = scope.split(':')[1];
      if (!taskId) {
        continue;
      }

      if (!metadata[taskId]) {
        metadata[taskId] = {
          shareCount: 0,
          totalViews: 0,
          hasCollaborator: false,
          lastSharedAt: 0,
        };
      }

      metadata[taskId].shareCount++;
      metadata[taskId].totalViews += share.accessCount || 0;
      if (share.role === 'collaborator' || share.role === 'contributor') {
        metadata[taskId].hasCollaborator = true;
      }
      if (share.createdAt > metadata[taskId].lastSharedAt) {
        metadata[taskId].lastSharedAt = share.createdAt;
      }
    }

    // Also track shares with top-level 'action' scope (all tasks)
    if (share.scopes.includes('action')) {
      if (!metadata._allTasks) {
        metadata._allTasks = {
          shareCount: 0,
          totalViews: 0,
          hasCollaborator: false,
          lastSharedAt: 0,
        };
      }
      metadata._allTasks.shareCount++;
      metadata._allTasks.totalViews += share.accessCount || 0;
      if (share.role === 'collaborator' || share.role === 'contributor') {
        metadata._allTasks.hasCollaborator = true;
      }
    }
  }

  // Global summary
  metadata._global = {
    totalShares: shares.length,
    totalViews,
    activeShares,
  };

  return metadata;
}

/**
 * Get share status for a specific task.
 * Returns null if the task has not been shared.
 *
 * @param {object} shareMetadata - Output of buildShareMetadataMap()
 * @param {string} taskId - Task identifier
 * @returns {{ shareCount: number, totalViews: number, hasCollaborator: boolean, lastSharedAt: number } | null}
 */
export function getTaskShareStatus(shareMetadata, taskId) {
  if (!shareMetadata || !taskId) {
    return null;
  }

  // Check task-specific share
  if (shareMetadata[taskId]) {
    return shareMetadata[taskId];
  }

  // Check if all tasks are shared via top-level 'action' scope
  if (shareMetadata._allTasks) {
    return shareMetadata._allTasks;
  }

  return null;
}

/**
 * Render a share status badge for a task card.
 * Returns empty string if no share activity.
 *
 * @param {object} shareMetadata - Output of buildShareMetadataMap()
 * @param {string} taskId - Task identifier
 * @returns {string} HTML badge or empty string
 */
export function renderShareBadge(shareMetadata, taskId) {
  const status = getTaskShareStatus(shareMetadata, taskId);
  if (!status) {
    return '';
  }

  const viewText =
    status.totalViews > 0
      ? ` · ${status.totalViews} view${status.totalViews !== 1 ? 's' : ''}`
      : '';
  const collabIcon = status.hasCollaborator ? ' ✏️' : '';
  const plural = status.shareCount !== 1 ? 's' : '';

  return `<span class="share-status-badge" title="Shared ${status.shareCount} time${plural}${viewText}${status.hasCollaborator ? ' · Has collaborator access' : ''}" aria-label="Share status: ${status.shareCount} share${plural}${viewText}">📤 ${status.shareCount}${viewText}${collabIcon}</span>`;
}

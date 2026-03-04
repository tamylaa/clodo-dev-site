/**
 * Tests for share-metadata.mjs — Share Status Indicators
 *
 * Covers buildShareMetadataMap(), getTaskShareStatus(), and renderShareBadge().
 */

import { describe, it, expect, vi } from 'vitest';

// Mock share-constants before importing
vi.mock('../../src/sharing/share-constants.mjs', () => ({
  SHARE_STATUS: { ACTIVE: 'active', PAUSED: 'paused', REVOKED: 'revoked' },
}));

const { buildShareMetadataMap, getTaskShareStatus, renderShareBadge } = await import(
  '../../src/sharing/share-metadata.mjs'
);

/* ────────────────────────────────────────────── */
/*  buildShareMetadataMap                         */
/* ────────────────────────────────────────────── */

describe('buildShareMetadataMap', () => {
  it('returns empty global summary for null input', () => {
    const result = buildShareMetadataMap(null);
    expect(result._global).toEqual({ totalShares: 0, totalViews: 0, activeShares: 0 });
  });

  it('returns empty global summary for empty array', () => {
    const result = buildShareMetadataMap([]);
    expect(result._global).toEqual({ totalShares: 0, totalViews: 0, activeShares: 0 });
  });

  it('returns empty global summary for undefined', () => {
    const result = buildShareMetadataMap(undefined);
    expect(result._global).toEqual({ totalShares: 0, totalViews: 0, activeShares: 0 });
  });

  it('returns empty global summary for non-array', () => {
    const result = buildShareMetadataMap('not an array');
    expect(result._global).toEqual({ totalShares: 0, totalViews: 0, activeShares: 0 });
  });

  it('extracts task IDs from action: sub-scopes', () => {
    const shares = [
      { scopes: ['action:task-1'], status: 'active', accessCount: 5, role: 'viewer', createdAt: 1000 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['task-1']).toEqual({
      shareCount: 1,
      totalViews: 5,
      hasCollaborator: false,
      lastSharedAt: 1000,
    });
  });

  it('aggregates multiple shares for the same task', () => {
    const shares = [
      { scopes: ['action:task-1'], status: 'active', accessCount: 3, role: 'viewer', createdAt: 1000 },
      { scopes: ['action:task-1'], status: 'active', accessCount: 7, role: 'collaborator', createdAt: 2000 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['task-1'].shareCount).toBe(2);
    expect(result['task-1'].totalViews).toBe(10);
    expect(result['task-1'].hasCollaborator).toBe(true);
    expect(result['task-1'].lastSharedAt).toBe(2000);
  });

  it('tracks separate tasks independently', () => {
    const shares = [
      { scopes: ['action:task-1'], status: 'active', accessCount: 2, role: 'viewer', createdAt: 100 },
      { scopes: ['action:task-2'], status: 'active', accessCount: 8, role: 'viewer', createdAt: 200 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['task-1'].shareCount).toBe(1);
    expect(result['task-2'].shareCount).toBe(1);
    expect(result['task-1'].totalViews).toBe(2);
    expect(result['task-2'].totalViews).toBe(8);
  });

  it('counts active shares in global summary', () => {
    const shares = [
      { scopes: ['action:t1'], status: 'active', accessCount: 1, role: 'viewer', createdAt: 1 },
      { scopes: ['action:t2'], status: 'paused', accessCount: 2, role: 'viewer', createdAt: 2 },
      { scopes: ['action:t3'], status: 'revoked', accessCount: 3, role: 'viewer', createdAt: 3 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result._global.totalShares).toBe(3);
    expect(result._global.activeShares).toBe(1);
    expect(result._global.totalViews).toBe(6);
  });

  it('handles contributor role as collaborator-like', () => {
    const shares = [
      { scopes: ['action:t1'], status: 'active', accessCount: 0, role: 'contributor', createdAt: 1 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['t1'].hasCollaborator).toBe(true);
  });

  it('handles share with top-level action scope (_allTasks)', () => {
    const shares = [
      { scopes: ['action'], status: 'active', accessCount: 12, role: 'collaborator', createdAt: 500 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result._allTasks).toBeDefined();
    expect(result._allTasks.shareCount).toBe(1);
    expect(result._allTasks.totalViews).toBe(12);
    expect(result._allTasks.hasCollaborator).toBe(true);
  });

  it('handles share with both top-level and sub-scope actions', () => {
    const shares = [
      { scopes: ['action', 'action:task-5'], status: 'active', accessCount: 4, role: 'viewer', createdAt: 300 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result._allTasks.shareCount).toBe(1);
    expect(result['task-5'].shareCount).toBe(1);
  });

  it('handles missing accessCount as 0', () => {
    const shares = [
      { scopes: ['action:t1'], status: 'active', role: 'viewer', createdAt: 1 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['t1'].totalViews).toBe(0);
    expect(result._global.totalViews).toBe(0);
  });

  it('skips shares without scopes', () => {
    const shares = [
      { status: 'active', accessCount: 5, role: 'viewer', createdAt: 1 },
      { scopes: ['action:t1'], status: 'active', accessCount: 2, role: 'viewer', createdAt: 2 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result._global.totalShares).toBe(2);
    expect(Object.keys(result).filter(k => !k.startsWith('_'))).toEqual(['t1']);
  });

  it('skips null entries in shares array', () => {
    const shares = [
      null,
      { scopes: ['action:t1'], status: 'active', accessCount: 1, role: 'viewer', createdAt: 1 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['t1'].shareCount).toBe(1);
  });

  it('skips action: scopes with empty task ID', () => {
    const shares = [
      { scopes: ['action:'], status: 'active', accessCount: 1, role: 'viewer', createdAt: 1 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(Object.keys(result).filter(k => !k.startsWith('_'))).toEqual([]);
  });

  it('uses latest createdAt for lastSharedAt', () => {
    const shares = [
      { scopes: ['action:t1'], status: 'active', accessCount: 0, role: 'viewer', createdAt: 3000 },
      { scopes: ['action:t1'], status: 'active', accessCount: 0, role: 'viewer', createdAt: 1000 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['t1'].lastSharedAt).toBe(3000);
  });

  it('handles non-action scopes gracefully', () => {
    const shares = [
      { scopes: ['pulse', 'ai', 'explore'], status: 'active', accessCount: 3, role: 'viewer', createdAt: 1 },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result._global.totalShares).toBe(1);
    expect(Object.keys(result).filter(k => !k.startsWith('_'))).toEqual([]);
  });

  it('handles share with multiple action sub-scopes', () => {
    const shares = [
      {
        scopes: ['action:t1', 'action:t2', 'action:t3'],
        status: 'active',
        accessCount: 6,
        role: 'viewer',
        createdAt: 100,
      },
    ];
    const result = buildShareMetadataMap(shares);
    expect(result['t1'].shareCount).toBe(1);
    expect(result['t2'].shareCount).toBe(1);
    expect(result['t3'].shareCount).toBe(1);
    // Each task gets the same accessCount from the same share
    expect(result['t1'].totalViews).toBe(6);
    expect(result['t2'].totalViews).toBe(6);
    expect(result['t3'].totalViews).toBe(6);
  });
});

/* ────────────────────────────────────────────── */
/*  getTaskShareStatus                            */
/* ────────────────────────────────────────────── */

describe('getTaskShareStatus', () => {
  it('returns null for null metadata', () => {
    expect(getTaskShareStatus(null, 'task-1')).toBeNull();
  });

  it('returns null for null taskId', () => {
    expect(getTaskShareStatus({}, null)).toBeNull();
  });

  it('returns null for empty string taskId', () => {
    expect(getTaskShareStatus({}, '')).toBeNull();
  });

  it('returns task-specific status when present', () => {
    const meta = {
      'task-1': { shareCount: 2, totalViews: 10, hasCollaborator: false, lastSharedAt: 1000 },
      _global: { totalShares: 2, totalViews: 10, activeShares: 2 },
    };
    const status = getTaskShareStatus(meta, 'task-1');
    expect(status.shareCount).toBe(2);
    expect(status.totalViews).toBe(10);
  });

  it('falls back to _allTasks when task not found', () => {
    const meta = {
      _allTasks: { shareCount: 1, totalViews: 5, hasCollaborator: true, lastSharedAt: 500 },
      _global: { totalShares: 1, totalViews: 5, activeShares: 1 },
    };
    const status = getTaskShareStatus(meta, 'unknown-task');
    expect(status.shareCount).toBe(1);
    expect(status.hasCollaborator).toBe(true);
  });

  it('returns null when task not found and no _allTasks', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 3, hasCollaborator: false, lastSharedAt: 100 },
      _global: { totalShares: 1, totalViews: 3, activeShares: 1 },
    };
    expect(getTaskShareStatus(meta, 'task-999')).toBeNull();
  });

  it('prefers task-specific over _allTasks', () => {
    const meta = {
      'task-1': { shareCount: 3, totalViews: 15, hasCollaborator: true, lastSharedAt: 2000 },
      _allTasks: { shareCount: 1, totalViews: 5, hasCollaborator: false, lastSharedAt: 500 },
      _global: { totalShares: 4, totalViews: 20, activeShares: 4 },
    };
    const status = getTaskShareStatus(meta, 'task-1');
    expect(status.shareCount).toBe(3);
    expect(status.totalViews).toBe(15);
  });
});

/* ────────────────────────────────────────────── */
/*  renderShareBadge                              */
/* ────────────────────────────────────────────── */

describe('renderShareBadge', () => {
  it('returns empty string for null metadata', () => {
    expect(renderShareBadge(null, 'task-1')).toBe('');
  });

  it('returns empty string for unknown task', () => {
    const meta = { _global: { totalShares: 0, totalViews: 0, activeShares: 0 } };
    expect(renderShareBadge(meta, 'unknown')).toBe('');
  });

  it('renders badge with share count', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 0, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('share-status-badge');
    expect(html).toContain('📤 1');
  });

  it('renders plural shares text', () => {
    const meta = {
      'task-1': { shareCount: 3, totalViews: 0, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('Shared 3 times');
  });

  it('renders singular share text', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 0, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('Shared 1 time"');
  });

  it('renders view count when present', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 42, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('42 views');
  });

  it('renders singular view text', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 1, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('1 view');
    expect(html).not.toContain('1 views');
  });

  it('omits view text when totalViews is 0', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 0, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).not.toContain('view');
  });

  it('renders collaborator icon when hasCollaborator', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 0, hasCollaborator: true, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('✏️');
    expect(html).toContain('Has collaborator access');
  });

  it('omits collaborator icon when not collaborator', () => {
    const meta = {
      'task-1': { shareCount: 2, totalViews: 5, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).not.toContain('✏️');
    expect(html).not.toContain('collaborator');
  });

  it('includes aria-label for accessibility', () => {
    const meta = {
      'task-1': { shareCount: 2, totalViews: 10, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('aria-label="Share status: 2 shares · 10 views"');
  });

  it('renders correct aria-label for singular share', () => {
    const meta = {
      'task-1': { shareCount: 1, totalViews: 0, hasCollaborator: false, lastSharedAt: 1000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('aria-label="Share status: 1 share"');
  });

  it('renders full badge for complex scenario', () => {
    const meta = {
      'task-1': { shareCount: 5, totalViews: 127, hasCollaborator: true, lastSharedAt: 9000 },
    };
    const html = renderShareBadge(meta, 'task-1');
    expect(html).toContain('share-status-badge');
    expect(html).toContain('📤 5');
    expect(html).toContain('127 views');
    expect(html).toContain('✏️');
    expect(html).toContain('title=');
    expect(html).toContain('aria-label=');
  });
});

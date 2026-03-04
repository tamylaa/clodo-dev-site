/**
 * Content Differ — Tests
 *
 * Validates diffSnapshots() for detecting content changes between snapshots.
 * Covers: null/empty inputs, added/deleted/modified items, word count thresholds,
 * tag changes, status changes, image changes, summary generation.
 */

import { describe, it, expect } from 'vitest';
import { diffSnapshots } from '../../src/analysis/content-differ.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeSnapshot(items = [], date = '2026-03-01', stats = {}) {
  return { date, items, stats };
}

function makeItem(overrides = {}) {
  return {
    type: 'product',
    id: '1',
    handle: 'test-item',
    url: '/products/test-item',
    title: 'Test Item',
    wordCount: 100,
    titleLength: 9,
    contentHash: 'abc123',
    ...overrides,
  };
}

// ── Null / Empty Inputs ──────────────────────────────────────────────────────

describe('diffSnapshots — null/empty inputs', () => {
  it('returns empty changes when previous is null (first snapshot)', () => {
    const result = diffSnapshots(null, makeSnapshot([makeItem()]));
    expect(result.changes).toEqual([]);
    expect(result.summary.totalChanges).toBe(0);
    expect(result.summary.isFirstSnapshot).toBe(true);
  });

  it('returns empty changes when current is null', () => {
    const result = diffSnapshots(makeSnapshot([makeItem()]), null);
    expect(result.changes).toEqual([]);
    expect(result.summary.totalChanges).toBe(0);
  });

  it('returns empty changes when both are null', () => {
    const result = diffSnapshots(null, null);
    expect(result.changes).toEqual([]);
  });

  it('returns empty changes when both have no items', () => {
    const result = diffSnapshots(makeSnapshot([]), makeSnapshot([]));
    expect(result.changes).toEqual([]);
    expect(result.summary.totalChanges).toBe(0);
  });
});

// ── Added Items ──────────────────────────────────────────────────────────────

describe('diffSnapshots — added items', () => {
  it('detects new items in current snapshot', () => {
    const prev = makeSnapshot([]);
    const curr = makeSnapshot([makeItem({ id: '1', title: 'New Product' })]);

    const result = diffSnapshots(prev, curr);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].changeType).toBe('added');
    expect(result.changes[0].title).toBe('New Product');
    expect(result.changes[0].entityType).toBe('product');
  });

  it('detects multiple new items', () => {
    const prev = makeSnapshot([]);
    const curr = makeSnapshot([
      makeItem({ id: '1', type: 'product' }),
      makeItem({ id: '2', type: 'page' }),
    ]);

    const result = diffSnapshots(prev, curr);
    expect(result.changes).toHaveLength(2);
    expect(result.changes.every(c => c.changeType === 'added')).toBe(true);
  });
});

// ── Deleted Items ────────────────────────────────────────────────────────────

describe('diffSnapshots — deleted items', () => {
  it('detects removed items', () => {
    const prev = makeSnapshot([makeItem({ id: '1', title: 'Old Product' })]);
    const curr = makeSnapshot([]);

    const result = diffSnapshots(prev, curr);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].changeType).toBe('deleted');
    expect(result.changes[0].title).toBe('Old Product');
  });
});

// ── Modified Items ───────────────────────────────────────────────────────────

describe('diffSnapshots — modified items', () => {
  it('detects title changes (high severity)', () => {
    const prev = makeSnapshot([makeItem({ id: '1', title: 'Old Title' })]);
    const curr = makeSnapshot([makeItem({ id: '1', title: 'New Title' })]);

    const result = diffSnapshots(prev, curr);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].changeType).toBe('modified');
    expect(result.changes[0].modifications).toContainEqual(expect.objectContaining({
      field: 'title',
      from: 'Old Title',
      to: 'New Title',
      severity: 'high',
    }));
  });

  it('detects content change via hash with >10% word diff', () => {
    const prev = makeSnapshot([makeItem({ id: '1', contentHash: 'aaa', wordCount: 100 })]);
    const curr = makeSnapshot([makeItem({ id: '1', contentHash: 'bbb', wordCount: 120 })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'content');
    expect(mod).toBeDefined();
    expect(mod.wordDiff).toBe(20);
    expect(mod.wordDiffPercent).toBe(20);
    expect(mod.severity).toBe('medium');
  });

  it('marks >30% word diff as high severity', () => {
    const prev = makeSnapshot([makeItem({ id: '1', contentHash: 'aaa', wordCount: 100 })]);
    const curr = makeSnapshot([makeItem({ id: '1', contentHash: 'bbb', wordCount: 165 })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'content');
    expect(mod.severity).toBe('high');
  });

  it('marks small content changes as low severity', () => {
    const prev = makeSnapshot([makeItem({ id: '1', contentHash: 'aaa', wordCount: 100 })]);
    const curr = makeSnapshot([makeItem({ id: '1', contentHash: 'bbb', wordCount: 105 })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'content');
    expect(mod.severity).toBe('low');
  });

  it('detects content change with >50 word absolute diff', () => {
    const prev = makeSnapshot([makeItem({ id: '1', contentHash: 'aaa', wordCount: 1000 })]);
    const curr = makeSnapshot([makeItem({ id: '1', contentHash: 'bbb', wordCount: 1055 })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'content');
    expect(mod).toBeDefined();
    expect(mod.wordDiff).toBe(55);
  });

  it('no modification when hashes match', () => {
    const prev = makeSnapshot([makeItem({ id: '1', contentHash: 'same', wordCount: 100 })]);
    const curr = makeSnapshot([makeItem({ id: '1', contentHash: 'same', wordCount: 100 })]);

    const result = diffSnapshots(prev, curr);
    expect(result.changes).toHaveLength(0);
  });

  it('detects image count changes', () => {
    const prev = makeSnapshot([makeItem({ id: '1', imageCount: 5 })]);
    const curr = makeSnapshot([makeItem({ id: '1', imageCount: 8 })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'imageCount');
    expect(mod).toBeDefined();
    expect(mod.from).toBe(5);
    expect(mod.to).toBe(8);
  });

  it('detects tag changes (added and removed)', () => {
    const prev = makeSnapshot([makeItem({ id: '1', tags: ['seo', 'marketing'] })]);
    const curr = makeSnapshot([makeItem({ id: '1', tags: ['seo', 'growth'] })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'tags');
    expect(mod.added).toContain('growth');
    expect(mod.removed).toContain('marketing');
  });

  it('detects status changes as high severity', () => {
    const prev = makeSnapshot([makeItem({ id: '1', status: 'active' })]);
    const curr = makeSnapshot([makeItem({ id: '1', status: 'draft' })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'status');
    expect(mod.severity).toBe('high');
  });

  it('handles word count from 0 (100% increase)', () => {
    const prev = makeSnapshot([makeItem({ id: '1', contentHash: 'a', wordCount: 0 })]);
    const curr = makeSnapshot([makeItem({ id: '1', contentHash: 'b', wordCount: 200 })]);

    const result = diffSnapshots(prev, curr);
    const mod = result.changes[0].modifications.find(m => m.field === 'content');
    expect(mod.wordDiffPercent).toBe(100);
  });
});

// ── Summary ──────────────────────────────────────────────────────────────────

describe('diffSnapshots — summary', () => {
  it('builds correct byType and byEntity counts', () => {
    const prev = makeSnapshot([
      makeItem({ id: '1', type: 'product' }),
      makeItem({ id: '3', type: 'page' }),
    ]);
    const curr = makeSnapshot([
      makeItem({ id: '1', type: 'product', title: 'Changed' }),
      makeItem({ id: '2', type: 'product' }),
    ]);

    const result = diffSnapshots(prev, curr);
    expect(result.summary.byType.modified).toBe(1);
    expect(result.summary.byType.added).toBe(1);
    expect(result.summary.byType.deleted).toBe(1);
    expect(result.summary.totalChanges).toBe(3);
  });

  it('counts high severity changes', () => {
    const prev = makeSnapshot([makeItem({ id: '1' })]);
    const curr = makeSnapshot([]);

    const result = diffSnapshots(prev, curr);
    expect(result.summary.highSeverityCount).toBe(1); // deleted = high
  });

  it('includes stat changes when stats differ', () => {
    const prev = makeSnapshot([], '2026-02-01', { totalProducts: 10, totalWordCount: 5000 });
    const curr = makeSnapshot([], '2026-03-01', { totalProducts: 12, totalWordCount: 6000 });

    const result = diffSnapshots(prev, curr);
    expect(result.summary.statChanges.totalProducts).toEqual({
      from: 10,
      to: 12,
      diff: 2,
    });
    expect(result.summary.statChanges.totalWordCount).toEqual({
      from: 5000,
      to: 6000,
      diff: 1000,
    });
  });

  it('includes previousDate and currentDate', () => {
    const prev = makeSnapshot([], '2026-02-01');
    const curr = makeSnapshot([], '2026-03-01');

    const result = diffSnapshots(prev, curr);
    expect(result.summary.previousDate).toBe('2026-02-01');
    expect(result.summary.currentDate).toBe('2026-03-01');
  });
});

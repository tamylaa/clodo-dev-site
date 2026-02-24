import { describe, it, expect, vi } from 'vitest';

// Mock the escaping dependency
vi.mock('../../src/visualization/cockpit/utils/escaping.mjs', () => ({
  esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
}));

import {
  isoWeek,
  computeStreak,
  isNewMilestone,
  buildStreakCounter,
  getStreakCSS,
} from '../../src/visualization/cockpit/components/streak-counter.mjs';

describe('streak-counter.mjs', () => {
  describe('isoWeek', () => {
    it('returns ISO week format', () => {
      const result = isoWeek(new Date('2025-01-06')); // Monday, W02
      expect(result).toMatch(/^\d{4}-W\d{2}$/);
    });

    it('handles year boundaries', () => {
      // Dec 31, 2024 is in Week 1 of 2025 per ISO
      const result = isoWeek(new Date('2024-12-30'));
      expect(result).toMatch(/^\d{4}-W\d{2}$/);
    });
  });

  describe('computeStreak', () => {
    it('returns 0 for empty completions', () => {
      const result = computeStreak([]);
      expect(result.current).toBe(0);
      expect(result.best).toBe(0);
    });

    it('counts consecutive weeks', () => {
      const currentWeek = '2025-W05';
      const weeks = ['2025-W03', '2025-W04', '2025-W05'];
      const result = computeStreak(weeks, { currentWeek });
      expect(result.current).toBe(3);
    });

    it('breaks streak on missed week without freeze', () => {
      const currentWeek = '2025-W05';
      // Gap at W03
      const weeks = ['2025-W01', '2025-W02', '2025-W04', '2025-W05'];
      const result = computeStreak(weeks, { currentWeek, freezeUsed: true });
      expect(result.current).toBe(2); // Only W04 and W05
    });

    it('streak freeze allows one missed week', () => {
      const currentWeek = '2025-W05';
      // Gap at W04 — but freeze available
      const weeks = ['2025-W02', '2025-W03', '2025-W05'];
      const result = computeStreak(weeks, { currentWeek });
      // Freeze bridges the gap: W05 + skip W04 + W03 = 3 week streak
      expect(result.current).toBe(3);
      expect(result.freezeAvailable).toBe(false);
    });

    it('tracks personal best', () => {
      const currentWeek = '2025-W10';
      // Old streak of 5, current streak of 2
      const weeks = ['2025-W01', '2025-W02', '2025-W03', '2025-W04', '2025-W05', '2025-W09', '2025-W10'];
      const result = computeStreak(weeks, { currentWeek });
      expect(result.current).toBe(2);
      expect(result.best).toBe(5);
    });

    it('deduplicates completed weeks', () => {
      const currentWeek = '2025-W03';
      const weeks = ['2025-W02', '2025-W02', '2025-W03', '2025-W03'];
      const result = computeStreak(weeks, { currentWeek });
      expect(result.current).toBe(2);
    });

    it('returns milestone when applicable', () => {
      const currentWeek = '2025-W05';
      const weeks = ['2025-W01', '2025-W02', '2025-W03', '2025-W04', '2025-W05'];
      const result = computeStreak(weeks, { currentWeek });
      expect(result.current).toBe(5);
      expect(result.milestone).toBeTruthy();
      expect(result.milestone.weeks).toBe(5);
    });

    it('includes daysUntilExpiry', () => {
      const result = computeStreak([]);
      expect(typeof result.daysUntilExpiry).toBe('number');
      expect(result.daysUntilExpiry).toBeGreaterThanOrEqual(0);
      expect(result.daysUntilExpiry).toBeLessThanOrEqual(7);
    });
  });

  describe('isNewMilestone', () => {
    it('returns true for milestone values', () => {
      expect(isNewMilestone(3)).toBe(true);
      expect(isNewMilestone(5)).toBe(true);
      expect(isNewMilestone(10)).toBe(true);
      expect(isNewMilestone(25)).toBe(true);
      expect(isNewMilestone(50)).toBe(true);
    });

    it('returns false for non-milestone values', () => {
      expect(isNewMilestone(1)).toBe(false);
      expect(isNewMilestone(4)).toBe(false);
      expect(isNewMilestone(7)).toBe(false);
    });
  });

  describe('buildStreakCounter', () => {
    const baseStreak = {
      current: 5,
      best: 10,
      milestone: { weeks: 5, emoji: '⭐', message: 'Momentum!' },
      freezeAvailable: true,
      freezeUsedThisWeek: false,
      daysUntilExpiry: 4,
      weekKey: '2025-W05',
    };

    it('renders HTML with streak data', () => {
      const html = buildStreakCounter(baseStreak);
      expect(html).toContain('streak-counter');
      expect(html).toContain('data-streak="5"');
      expect(html).toContain('5');
    });

    it('includes milestone badge', () => {
      const html = buildStreakCounter(baseStreak);
      expect(html).toContain('⭐');
    });

    it('shows personal best when higher than current', () => {
      const html = buildStreakCounter(baseStreak);
      expect(html).toContain('Best: 10w');
    });

    it('hides personal best when equal to current', () => {
      const html = buildStreakCounter({ ...baseStreak, best: 5 });
      expect(html).not.toContain('Best:');
    });

    it('renders progress dots', () => {
      const html = buildStreakCounter(baseStreak, { completed: 2, total: 3 });
      expect(html).toContain('streak-dot');
      expect((html.match(/streak-dot-filled/g) || []).length).toBe(2);
    });

    it('shows freeze indicator when available and streak ≥ 3', () => {
      const html = buildStreakCounter(baseStreak);
      expect(html).toContain('🧊');
    });

    it('uses singular "week" label for streak of 1', () => {
      const html = buildStreakCounter({ ...baseStreak, current: 1, milestone: null, freezeAvailable: false });
      // The streak-label span should say 'week' not 'weeks'
      expect(html).toContain('<span class="streak-label">week</span>');
    });

    it('shows urgency indicator when close to expiry', () => {
      const html = buildStreakCounter({
        ...baseStreak,
        daysUntilExpiry: 1,
      }, { completed: 0, total: 3 });
      expect(html).toContain('streak-urgency');
    });
  });

  describe('getStreakCSS', () => {
    it('returns CSS string with streak classes', () => {
      const css = getStreakCSS();
      expect(css).toContain('.streak-counter');
      expect(css).toContain('.streak-flame');
      expect(css).toContain('.streak-dot');
      expect(css).toContain('.streak-milestone');
      expect(css).toContain('@keyframes streak-pulse');
    });
  });
});

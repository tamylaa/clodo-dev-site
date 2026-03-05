/**
 * Tests for insight cards SVG generation.
 */
import { describe, it, expect } from 'vitest';
import {
  generateHealthScoreCard,
  generateImprovementCard,
  generateMilestoneCard,
  generateWeeklyProgressCard,
  handleInsightCard,
} from '../../src/sharing/insight-cards.mjs';

describe('Insight Cards', () => {
  describe('generateHealthScoreCard', () => {
    it('generates valid SVG with score', () => {
      const svg = generateHealthScoreCard({ score: 85, grade: 'A', shopName: 'TestStore', productCount: 42 });
      expect(svg).toContain('<svg');
      expect(svg).toContain('85');
      expect(svg).toContain('TestStore');
      expect(svg).toContain('42');
    });

    it('handles zero score', () => {
      const svg = generateHealthScoreCard({ score: 0, grade: 'F', shopName: 'Store' });
      expect(svg).toContain('0');
      expect(svg).toContain('F');
    });

    it('uses green color for score >= 80', () => {
      const svg = generateHealthScoreCard({ score: 80 });
      expect(svg).toContain('#16A34A');
    });

    it('uses red color for low score', () => {
      const svg = generateHealthScoreCard({ score: 15 });
      expect(svg).toContain('#EF4444');
    });

    it('escapes special characters in shop name', () => {
      const svg = generateHealthScoreCard({ shopName: 'A&B <Store>' });
      expect(svg).toContain('A&amp;B');
      expect(svg).toContain('&lt;Store&gt;');
    });
  });

  describe('generateImprovementCard', () => {
    it('generates SVG with improvement stats', () => {
      const svg = generateImprovementCard({
        shopName: 'TestStore',
        improvements: 5,
        regressions: 1,
        topChanges: [{ field: 'title', improved: true, before: 'Old', after: 'New' }],
      });
      expect(svg).toContain('5');
      expect(svg).toContain('1');
      expect(svg).toContain('TestStore');
    });

    it('handles empty topChanges', () => {
      const svg = generateImprovementCard({ topChanges: [] });
      expect(svg).toContain('<svg');
    });

    it('shows positive net score', () => {
      const svg = generateImprovementCard({ improvements: 10, regressions: 2 });
      expect(svg).toContain('+8');
    });
  });

  describe('generateMilestoneCard', () => {
    it('generates milestone SVG', () => {
      const svg = generateMilestoneCard({ milestone: 'Score A!', description: 'Great job', shopName: 'Store' });
      expect(svg).toContain('Score A!');
      expect(svg).toContain('Great job');
      expect(svg).toContain('Store');
    });
  });

  describe('generateWeeklyProgressCard', () => {
    it('generates weekly progress SVG', () => {
      const svg = generateWeeklyProgressCard({
        scoreBefore: 60,
        scoreAfter: 75,
        improvements: 12,
      });
      expect(svg).toContain('+15');
      expect(svg).toContain('12');
      expect(svg).toContain('60');
      expect(svg).toContain('75');
    });

    it('handles negative delta', () => {
      const svg = generateWeeklyProgressCard({ scoreBefore: 80, scoreAfter: 70 });
      expect(svg).toContain('-10');
    });
  });

  describe('handleInsightCard', () => {
    function createMockEnv() {
      const store = new Map();
      return {
        KV_SHOP_DATA: {
          get: async (key) => store.get(key) || null,
          put: async (key, value) => store.set(key, value),
        },
      };
    }

    it('returns SVG content type', async () => {
      const env = createMockEnv();
      const url = new URL('https://test.com/insight-card?type=healthScore');
      const response = await handleInsightCard('test.myshopify.com', url, env);
      expect(response.headers.get('Content-Type')).toBe('image/svg+xml');
    });

    it('returns valid SVG for healthScore type', async () => {
      const env = createMockEnv();
      const url = new URL('https://test.com/insight-card?type=healthScore');
      const response = await handleInsightCard('test.myshopify.com', url, env);
      const body = await response.text();
      expect(body).toContain('<svg');
    });

    it('handles milestone type with params', async () => {
      const env = createMockEnv();
      const url = new URL('https://test.com/insight-card?type=milestone&milestone=ScoreA&description=Nice');
      const response = await handleInsightCard('test.myshopify.com', url, env);
      const body = await response.text();
      expect(body).toContain('ScoreA');
    });
  });
});

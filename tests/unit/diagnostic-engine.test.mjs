import { describe, it, expect } from 'vitest';
import { diagnose, extractDiagnosticSignals, TEMPLATES } from '../../src/analysis/diagnostic-engine.mjs';

// ═══════════════════════════════════════════════════════════════
// FIXTURE HELPERS
// ═══════════════════════════════════════════════════════════════

function baseSignals(overrides = {}) {
  return {
    impressionsDelta: 0,
    clicksDelta: 0,
    positionDelta: 0,
    ctrDelta: 0,
    unindexedPageCount: 0,
    page1Keywords: 0,
    page1ZeroClickKeywords: 0,
    topKeywordSlide: null,
    newKeywordsEnteredTop20: 0,
    newCriticalTechnicalIssues: 0,
    untappedPotentialClicks: 0,
    currentImpressions: 1000,
    currentClicks: 50,
    currentPosition: 12,
    currentCTR: 5,
    topPriorityId: 'test-priority-1',
    ...overrides
  };
}

// ═══════════════════════════════════════════════════════════════
// TEMPLATE LIBRARY TESTS
// ═══════════════════════════════════════════════════════════════

describe('DiagnosticEngine - Template Library', () => {
  it('has exactly 10 templates', () => {
    expect(TEMPLATES).toHaveLength(10);
  });

  it('all templates have required fields', () => {
    for (const tmpl of TEMPLATES) {
      expect(tmpl).toHaveProperty('id');
      expect(tmpl).toHaveProperty('priority');
      expect(tmpl).toHaveProperty('severity');
      expect(tmpl).toHaveProperty('confidence');
      expect(tmpl).toHaveProperty('match');
      expect(tmpl).toHaveProperty('headline');
      expect(tmpl).toHaveProperty('diagnose');
      expect(typeof tmpl.match).toBe('function');
      expect(typeof tmpl.headline).toBe('function');
      expect(typeof tmpl.diagnose).toBe('function');
    }
  });

  it('template IDs are unique', () => {
    const ids = TEMPLATES.map(t => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('fallback template always matches', () => {
    const fallback = TEMPLATES.find(t => t.id === 'no-significant-change');
    expect(fallback).toBeDefined();
    expect(fallback.match({})).toBe(true);
    expect(fallback.priority).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 1 — INDEX COVERAGE DROP
// ═══════════════════════════════════════════════════════════════

describe('Template 1 — Index Coverage Drop', () => {
  it('fires when pages are unindexed AND impressions dropped >15%', () => {
    const result = diagnose(baseSignals({
      unindexedPageCount: 3,
      impressionsDelta: -0.28
    }));
    expect(result.templateId).toBe('index-coverage-drop');
    expect(result.severity).toBe('needs_attention');
    expect(result.confidence).toBe('high');
    expect(result.estimatedFixTime).toBe('15 minutes');
    expect(result.diagnosisText).toContain('3 pages dropped out of Google\'s index');
    expect(result.diagnosisText).toContain('28%');
    expect(result.headlineText).toContain('disappeared from Google');
  });

  it('does NOT fire when only impressions dropped (no unindexed pages)', () => {
    const result = diagnose(baseSignals({
      unindexedPageCount: 0,
      impressionsDelta: -0.30
    }));
    expect(result.templateId).not.toBe('index-coverage-drop');
  });

  it('does NOT fire when only pages are unindexed (impressions stable)', () => {
    const result = diagnose(baseSignals({
      unindexedPageCount: 5,
      impressionsDelta: -0.05
    }));
    expect(result.templateId).not.toBe('index-coverage-drop');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 2 — COVERAGE NARROWING
// ═══════════════════════════════════════════════════════════════

describe('Template 2 — Coverage Narrowing', () => {
  it('fires when position improved but impressions fell', () => {
    const result = diagnose(baseSignals({
      positionDelta: -0.15,
      impressionsDelta: -0.20
    }));
    expect(result.templateId).toBe('coverage-narrowing');
    expect(result.severity).toBe('watch_this');
    expect(result.confidence).toBe('medium');
    expect(result.diagnosisText).toContain('ranking better on fewer keywords');
  });

  it('does NOT fire when both position and impressions improved', () => {
    const result = diagnose(baseSignals({
      positionDelta: -0.15,
      impressionsDelta: 0.20
    }));
    expect(result.templateId).not.toBe('coverage-narrowing');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 3 — PAGE 1 CTR COLLAPSE
// ═══════════════════════════════════════════════════════════════

describe('Template 3 — Page 1 CTR Collapse', () => {
  it('fires when >60% of page-1 keywords have zero clicks', () => {
    const result = diagnose(baseSignals({
      page1Keywords: 20,
      page1ZeroClickKeywords: 15
    }));
    expect(result.templateId).toBe('page1-ctr-collapse');
    expect(result.severity).toBe('needs_attention');
    expect(result.confidence).toBe('high');
    expect(result.headlineText).toContain('zero clicks');
    expect(result.diagnosisText).toContain('20 keywords ranking on page 1');
  });

  it('does NOT fire when fewer than 10 page-1 keywords', () => {
    const result = diagnose(baseSignals({
      page1Keywords: 5,
      page1ZeroClickKeywords: 5
    }));
    expect(result.templateId).not.toBe('page1-ctr-collapse');
  });

  it('does NOT fire when zero-click ratio is below 60%', () => {
    const result = diagnose(baseSignals({
      page1Keywords: 20,
      page1ZeroClickKeywords: 10
    }));
    expect(result.templateId).not.toBe('page1-ctr-collapse');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 4 — TOP KEYWORD SLIDE
// ═══════════════════════════════════════════════════════════════

describe('Template 4 — Top Keyword Position Slide', () => {
  it('fires when top keyword dropped more than 5 positions', () => {
    const result = diagnose(baseSignals({
      topKeywordSlide: {
        keyword: 'best seo tool',
        prevPosition: 3,
        curPosition: 12,
        impressionShare: 0.35
      }
    }));
    expect(result.templateId).toBe('top-keyword-slide');
    expect(result.severity).toBe('needs_attention');
    expect(result.diagnosisText).toContain('best seo tool');
    expect(result.diagnosisText).toContain('position 3');
    expect(result.diagnosisText).toContain('position 12');
    expect(result.diagnosisText).toContain('35%');
  });

  it('does NOT fire when position slide is 5 or less', () => {
    const result = diagnose(baseSignals({
      topKeywordSlide: {
        keyword: 'test',
        prevPosition: 3,
        curPosition: 7,
        impressionShare: 0.2
      }
    }));
    expect(result.templateId).not.toBe('top-keyword-slide');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 5 — NEW TRACTION
// ═══════════════════════════════════════════════════════════════

describe('Template 5 — New Content Gaining Traction', () => {
  it('fires when 5+ new keywords entered top-20 and impressions growing', () => {
    const result = diagnose(baseSignals({
      newKeywordsEnteredTop20: 8,
      impressionsDelta: 0.15
    }));
    expect(result.templateId).toBe('new-traction');
    expect(result.severity).toBe('on_track');
    expect(result.confidence).toBe('medium');
    expect(result.diagnosisText).toContain('8 new searches');
    expect(result.headlineText).toContain('15% up');
  });

  it('does NOT fire when too few new keywords', () => {
    const result = diagnose(baseSignals({
      newKeywordsEnteredTop20: 3,
      impressionsDelta: 0.20
    }));
    expect(result.templateId).not.toBe('new-traction');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 6 — TECHNICAL REGRESSION
// ═══════════════════════════════════════════════════════════════

describe('Template 6 — Technical Health Regression', () => {
  it('fires when new technical issues AND performance dropped', () => {
    const result = diagnose(baseSignals({
      newCriticalTechnicalIssues: 2,
      impressionsDelta: -0.08
    }));
    expect(result.templateId).toBe('technical-regression');
    expect(result.severity).toBe('needs_attention');
    expect(result.diagnosisText).toContain('2 new technical issues');
  });

  it('does NOT fire when technical issues present but performance is fine', () => {
    const result = diagnose(baseSignals({
      newCriticalTechnicalIssues: 2,
      impressionsDelta: 0.10,
      positionDelta: -0.10
    }));
    expect(result.templateId).not.toBe('technical-regression');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 7 — STABLE WITH UNTAPPED POTENTIAL
// ═══════════════════════════════════════════════════════════════

describe('Template 7 — Stable With Untapped Potential', () => {
  it('fires when stable and significant untapped potential exists', () => {
    const result = diagnose(baseSignals({
      impressionsDelta: 0.02,
      positionDelta: -0.01,
      untappedPotentialClicks: 250
    }));
    expect(result.templateId).toBe('stable-untapped');
    expect(result.severity).toBe('on_track');
    expect(result.diagnosisText).toContain('250 additional visitors');
  });

  it('does NOT fire when untapped potential is low', () => {
    const result = diagnose(baseSignals({
      impressionsDelta: 0.01,
      positionDelta: 0.01,
      untappedPotentialClicks: 20
    }));
    expect(result.templateId).not.toBe('stable-untapped');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 8 — IMPRESSION GROWTH WITHOUT CLICK GROWTH
// ═══════════════════════════════════════════════════════════════

describe('Template 8 — Impression Growth Without Click Growth', () => {
  it('fires when impressions grew >15% but clicks grew <5%', () => {
    const result = diagnose(baseSignals({
      impressionsDelta: 0.25,
      clicksDelta: 0.02
    }));
    expect(result.templateId).toBe('impression-click-gap');
    expect(result.severity).toBe('watch_this');
    expect(result.confidence).toBe('high');
    expect(result.diagnosisText).toContain('25%');
    expect(result.headlineText).toContain('snippet gap');
  });

  it('does NOT fire when clicks are growing too', () => {
    const result = diagnose(baseSignals({
      impressionsDelta: 0.25,
      clicksDelta: 0.15
    }));
    expect(result.templateId).not.toBe('impression-click-gap');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 9 — BROAD DECLINE
// ═══════════════════════════════════════════════════════════════

describe('Template 9 — Broad Decline Across All Metrics', () => {
  it('fires when impressions, clicks, and position all declined', () => {
    const result = diagnose(baseSignals({
      impressionsDelta: -0.30,
      clicksDelta: -0.25,
      positionDelta: 0.15  // positive = position worsened
    }));
    expect(result.templateId).toBe('broad-decline');
    expect(result.severity).toBe('needs_attention');
    expect(result.confidence).toBe('low');
    expect(result.diagnosisText).toContain('algorithm update');
    // Low confidence: headline should not assert cause
    expect(result.headlineText).not.toContain('algorithm shift');
  });

  it('does NOT fire when position improved', () => {
    const result = diagnose(baseSignals({
      impressionsDelta: -0.30,
      clicksDelta: -0.25,
      positionDelta: -0.05
    }));
    expect(result.templateId).not.toBe('broad-decline');
  });
});

// ═══════════════════════════════════════════════════════════════
// TEMPLATE 10 — FALLBACK
// ═══════════════════════════════════════════════════════════════

describe('Template 10 — No Significant Change (Fallback)', () => {
  it('fires when no other template matches', () => {
    const result = diagnose(baseSignals());
    expect(result.templateId).toBe('no-significant-change');
    expect(result.severity).toBe('on_track');
    expect(result.confidence).toBeNull();
    expect(result.diagnosisText).toContain('No significant changes');
  });
});

// ═══════════════════════════════════════════════════════════════
// PRIORITY AND SECONDARY DIAGNOSIS
// ═══════════════════════════════════════════════════════════════

describe('Diagnosis Priority and Secondary', () => {
  it('returns highest-priority template when multiple match', () => {
    // Index coverage drop (priority 100) should beat page1 CTR collapse (priority 85)
    const result = diagnose(baseSignals({
      unindexedPageCount: 3,
      impressionsDelta: -0.28,
      page1Keywords: 20,
      page1ZeroClickKeywords: 15
    }));
    expect(result.templateId).toBe('index-coverage-drop');
  });

  it('populates secondary when a second template also matches', () => {
    const result = diagnose(baseSignals({
      unindexedPageCount: 3,
      impressionsDelta: -0.28,
      page1Keywords: 20,
      page1ZeroClickKeywords: 15
    }));
    expect(result.secondary).not.toBeNull();
    expect(result.secondary.templateId).toBe('page1-ctr-collapse');
  });

  it('returns null secondary when only fallback matches', () => {
    const result = diagnose(baseSignals());
    expect(result.secondary).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════
// DiagnosisResult SHAPE
// ═══════════════════════════════════════════════════════════════

describe('DiagnosisResult shape', () => {
  it('has all required fields', () => {
    const result = diagnose(baseSignals({ unindexedPageCount: 2, impressionsDelta: -0.20 }));
    expect(result).toHaveProperty('templateId');
    expect(result).toHaveProperty('headlineText');
    expect(result).toHaveProperty('diagnosisText');
    expect(result).toHaveProperty('severity');
    expect(result).toHaveProperty('confidence');
    expect(result).toHaveProperty('estimatedFixTime');
    expect(result).toHaveProperty('primaryActionId');
    expect(result).toHaveProperty('causeLabel');
    expect(result).toHaveProperty('signals');
    expect(result).toHaveProperty('secondary');
  });

  it('preserves source signals for downstream narrative layers', () => {
    const result = diagnose(baseSignals({
      topKeywordSlide: {
        keyword: 'best seo tool',
        prevPosition: 3,
        curPosition: 12,
        impressionShare: 0.35,
      },
      currentImpressions: 4200,
      currentClicks: 188,
      topPriorityId: 'fix-meta-descriptions',
    }));

    expect(result.templateId).toBe('top-keyword-slide');
    expect(result.signals).toMatchObject({
      topKeywordSlide: {
        keyword: 'best seo tool',
        prevPosition: 3,
        curPosition: 12,
        impressionShare: 0.35,
      },
      currentImpressions: 4200,
      currentClicks: 188,
      topPriorityId: 'fix-meta-descriptions',
    });
  });

  it('severity is one of the three valid values', () => {
    const allSeverities = new Set();

    // Test all templates
    const scenarios = [
      baseSignals({ unindexedPageCount: 3, impressionsDelta: -0.28 }),  // needs_attention
      baseSignals({ positionDelta: -0.15, impressionsDelta: -0.20 }),    // watch_this
      baseSignals({ newKeywordsEnteredTop20: 8, impressionsDelta: 0.15 }), // on_track
    ];

    for (const s of scenarios) {
      const r = diagnose(s);
      allSeverities.add(r.severity);
    }

    for (const sev of allSeverities) {
      expect(['needs_attention', 'watch_this', 'on_track']).toContain(sev);
    }
  });

  it('preserves the topPriorityId in primaryActionId', () => {
    const result = diagnose(baseSignals({ topPriorityId: 'my-action-123' }));
    expect(result.primaryActionId).toBe('my-action-123');
  });
});

// ═══════════════════════════════════════════════════════════════
// SIGNAL EXTRACTION
// ═══════════════════════════════════════════════════════════════

describe('extractDiagnosticSignals', () => {
  it('converts percentage deltas to decimals', () => {
    const signals = extractDiagnosticSignals({
      periodKPIs: {
        impressions: 1000,
        clicks: 50,
        ctr: 5,
        position: 10,
        impressionsDelta: -28,   // -28%
        clicksDelta: -15,
        ctrDelta: 10,
        positionDelta: 5,
        potential: 200
      }
    });
    expect(signals.impressionsDelta).toBeCloseTo(-0.28);
    expect(signals.clicksDelta).toBeCloseTo(-0.15);
    expect(signals.ctrDelta).toBeCloseTo(0.10);
    expect(signals.positionDelta).toBeCloseTo(0.05);
    expect(signals.untappedPotentialClicks).toBe(200);
  });

  it('extracts unindexed page count from indexing results', () => {
    const signals = extractDiagnosticSignals({
      periodKPIs: {},
      indexingResults: { summary: { notIndexed: 5 } }
    });
    expect(signals.unindexedPageCount).toBe(5);
  });

  it('safely defaults all signals when no data provided', () => {
    const signals = extractDiagnosticSignals({});
    expect(signals.impressionsDelta).toBe(0);
    expect(signals.clicksDelta).toBe(0);
    expect(signals.unindexedPageCount).toBe(0);
    expect(signals.page1Keywords).toBe(0);
    expect(signals.topKeywordSlide).toBeNull();
    expect(signals.topPriorityId).toBeNull();
  });
});

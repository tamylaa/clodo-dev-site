/**
 * Copilot View — Human-centric intelligence surface.
 *
 * Consolidates all human-centric UX elements missing from the other views:
 *   1. Founder Anxiety Board  — 8 live signals mapped to real founder questions
 *   2. Dual-Journey Stage Map — Company stage + audience cognitive state, side by side
 *   3. Steering-as-Judgment  — Controls framed as judgment calls, not queue management
 *   4. Emotional Proof Loop  — Proof items with cognitive-state transition narrative
 *   5. Flywheel Momentum     — Persistence, Payoff, Improved Presence gauges
 */

import { esc } from '../utils/escaping.mjs';
import { createDiscoverabilityEngine } from '../../../scoring/templates/discoverability-templates.mjs';
import { globalAuditStore } from '../../../scoring/audit/audit-trail.mjs';
import { buildDataHealthScorer } from './data-health-scorer.mjs';

// ── Constants ────────────────────────────────────────────────────────────────

/** The 8 questions founders and operators actually ask. */
const FOUNDER_ANXIETIES = Object.freeze([
  {
    id: 'found',
    question: 'Are we being found for the right things?',
    dataKey: 'impressions',
    hint: 'impressions',
  },
  {
    id: 'growing',
    question: 'Is our visibility growing or shrinking?',
    dataKey: 'clicksDelta',
    hint: 'click trend',
  },
  {
    id: 'clicking',
    question: 'Are the right people actually clicking?',
    dataKey: 'ctr',
    hint: 'click-through rate',
  },
  {
    id: 'converting',
    question: 'Are we converting interest into action?',
    dataKey: 'converted',
    hint: 'funnel conversions',
  },
  {
    id: 'broken',
    question: 'What\'s working — and what\'s broken?',
    dataKey: 'highSeverity',
    hint: 'high-severity issues',
  },
  {
    id: 'timeline',
    question: 'How long until we see real results?',
    dataKey: 'progress',
    hint: 'completion progress',
  },
  {
    id: 'agent',
    question: 'Is the agent doing the right things?',
    dataKey: 'completedActions',
    hint: 'completed agent actions',
  },
  {
    id: 'lasting',
    question: 'Are we building lasting presence?',
    dataKey: 'learning',
    hint: 'learning loop status',
  },
]);

/**
 * Dual-journey stage map.
 * Each entry pairs a company-side stage with the corresponding
 * audience cognitive state being targeted.
 */
const DUAL_JOURNEY_STAGES = Object.freeze([
  { index: 1, companyStage: 'Inform', audienceState: 'Infer', description: 'Audience first encounters signals about you.' },
  { index: 2, companyStage: 'Intelligence', 'audienceState': 'Ingrain', description: 'Signals repeat; familiarity starts to build.' },
  { index: 3, companyStage: 'Impress', audienceState: 'Interest', description: 'Audience starts actively seeking you out.' },
  { index: 4, companyStage: 'Interact', audienceState: 'Investigate', description: 'Audience evaluates fit and explores detail.' },
  { index: 5, companyStage: 'Impact', audienceState: 'Invest', description: 'Audience takes a meaningful action with you.' },
  { index: 6, companyStage: 'Improve', audienceState: 'Inspire', description: 'Audience becomes an advocate for your brand.' },
]);

/** Judgment-framed control labels (replaces queue-centric framing). */
const JUDGMENT_CONTROLS = Object.freeze({
  approve: {
    fn: 'loopOpenPendingApprovals',
    label: 'Review pending decisions',
    context: 'Agent is awaiting your judgment before proceeding.',
  },
  escalate: {
    fn: 'loopEscalateReview',
    label: 'Flag for human review',
    context: 'Override the default escalation path with your expertise.',
  },
  override: {
    fn: 'loopOverrideDecision',
    label: 'Override agent judgment',
    context: 'Correct a decision that doesn\'t match your strategic intent.',
  },
  pause: {
    fn: 'loopPauseOutbound',
    label: 'Pause outbound',
    context: 'Stop outreach while you reassess strategy.',
  },
  edit: {
    fn: 'loopEditOutboundSettings',
    label: 'Edit outbound settings',
    context: 'Refine targeting rules and content parameters.',
  },
  add_context: {
    fn: 'loopAddContext',
    label: 'Add context for agent',
    context: 'Share strategic intent the agent can\'t infer on its own.',
  },
  mark_irrelevant: {
    fn: 'loopMarkIrrelevant',
    label: 'Mark prospect irrelevant',
    context: 'Exclude this signal from future recommendations.',
  },
});

const DISTRIBUTION_SURFACE_CATALOG = Object.freeze([
  {
    id: 'information_presence',
    title: 'Information presence',
    scoringCategory: 'presence',
    scoringWeight: 1,
    prompt: 'What are we?',
    force: 'Distribution',
    channels: ['Website', 'Blog', 'Wikipedia', 'Press coverage'],
    rationale:
      'Foundation of all discovery. Without this, every other channel sends people to nothing.',
  },
  {
    id: 'discovery_presence',
    title: 'Discovery presence',
    scoringCategory: 'presence',
    scoringWeight: 2,
    prompt: 'Find us when searching',
    force: 'Distribution',
    channels: ['Google Business Profile', 'SEO rankings', 'App stores', 'Product Hunt', 'Directories'],
    rationale:
      'Algorithm-controlled. High intent when triggered — people searching have already named their crisis.',
  },
  {
    id: 'visual_content_presence',
    title: 'Visual and content presence',
    scoringCategory: 'amplification',
    scoringWeight: 2,
    prompt: 'Show, do not tell',
    force: 'Amplification',
    channels: ['YouTube', 'LinkedIn posts', 'Instagram', 'TikTok'],
    rationale:
      'Amplification multiplier. Converts existing content into passive-scroll reach without new distribution infrastructure.',
  },
  {
    id: 'conversational_presence',
    title: 'Conversational presence',
    scoringCategory: 'amplification',
    scoringWeight: 3,
    prompt: 'Talk with us',
    force: 'Amplification',
    channels: ['LinkedIn', 'Twitter/X', 'Reddit', 'Discord', 'Telegram'],
    rationale:
      'Community-controlled. Hardest to build but highest qualification — people who find you here arrive pre-filtered.',
  },
  {
    id: 'reputational_presence',
    title: 'Reputational presence',
    scoringCategory: 'qualification',
    scoringWeight: 1,
    prompt: 'Trust us',
    force: 'Qualification',
    channels: ['G2', 'Trustpilot', 'Google Reviews', 'Glassdoor', 'Clutch'],
    rationale:
      'Others-controlled. Highest trust signal. Zero reviews usually means low credibility for high-intent buyers.',
  },
  {
    id: 'transactional_presence',
    title: 'Transactional presence',
    scoringCategory: 'qualification',
    scoringWeight: 1,
    prompt: 'Buy or sign up here',
    force: 'Qualification',
    channels: ['Product Hunt', 'SaaS directories', 'App stores', 'Marketplaces'],
    rationale:
      'Platform-shared. Pre-qualifies visitors because the context is explicitly purchase intent.',
  },
]);

// ── Helpers ──────────────────────────────────────────────────────────────────

function num(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function pct(part, total) {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.round((part / total) * 100));
}

function trendArrow(delta) {
  const d = Number(delta || 0);
  if (!Number.isFinite(d) || d === 0) return '<span class="cp-trend cp-trend--flat" aria-label="stable">→</span>';
  if (d > 0) return `<span class="cp-trend cp-trend--up" aria-label="up ${d}">&uarr;</span>`;
  return `<span class="cp-trend cp-trend--down" aria-label="down ${Math.abs(d)}">&darr;</span>`;
}

function signalBadge(value, good, warn) {
  if (value >= good) return 'cp-badge--good';
  if (value >= warn) return 'cp-badge--warn';
  return 'cp-badge--low';
}

function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

function normalizeSurfaceStatus(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'active') return 'Active';
  if (value === 'partial') return 'Partial';
  return 'Not active';
}

function statusClass(label) {
  if (label === 'Active') return 'cp-badge--good';
  if (label === 'Partial') return 'cp-badge--warn';
  return 'cp-badge--low';
}

function statusMultiplier(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'active') return 1;
  if (value === 'partial') return 0.5;
  return 0;
}

function toHalfStep(value) {
  return Math.round(Number(value || 0) * 2) / 2;
}

function fmtScore(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function toPercent01(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 100)));
}










function buildDiscoverabilityScorecard(d) {
  // Use scoring engine for consistent, extensible factor computation
  const registryData = Array.isArray(d.distributionSurfaceRegistry)
    ? d.distributionSurfaceRegistry
    : [];
  const userEmail = d.email || 'unknown';
  const userTier = d.tier || 'starter';

  // Select appropriate engine based on user tier/context
  const engineId = userTier === 'enterprise' ? 'discoverability-mature-ecommerce' : 'discoverability-early-stage-saas';
  const engine = createDiscoverabilityEngine(userTier === 'enterprise' ? 'mature-ecommerce' : 'early-stage');

  // Compute score using engine pipeline
  const scoringInput = {
    userId: userEmail,
    factorInput: {
      registryData,
      lastUpdatedAt: getLastRegistryUpdate(registryData),
      qualityAudit: d.qualityAudit || {},
      contextData: {
        outboundStats: d.outboundStats || null,
        loopProof: d.loopProof || null,
        recommendationOutcomes: d.recommendationOutcomes || null,
        impactData: d.impactData || null,
        marketingMetrics: d.marketingMetrics || null,
      },
    },
    guardContext: {
      registry: registryData,
      userTier,
    },
    reason: 'surface_area_reminder_render',
  };

  const scoreResult = engine.computeScore(scoringInput);

  // Record in audit trail with full scoring context
  globalAuditStore.add({
    timestamp: Date.now(),
    engineId,
    userId: userEmail,
    type: 'calculation',
    reason: 'surface_area_reminder_render',
    input: scoringInput,
    factorScores: scoreResult.factorScores,
    guardedScores: scoreResult.factorScores,
    finalScore: scoreResult,
  });

  // Extract per-factor scores
  const presenceFactor = scoreResult.factorScores.find((f) => f.factorId === 'presence');
  const amplificationFactor = scoreResult.factorScores.find((f) => f.factorId === 'amplification');
  const qualificationFactor = scoreResult.factorScores.find((f) => f.factorId === 'qualification');

  const presenceEarned = presenceFactor?.earnedPoints || 0;
  const amplificationEarned = amplificationFactor?.earnedPoints || 0;
  const qualificationEarned = qualificationFactor?.earnedPoints || 0;

  const presenceMax = presenceFactor?.maxPoints || 3;
  const amplificationMax = amplificationFactor?.maxPoints || 5;
  const qualificationMax = qualificationFactor?.maxPoints || 2;

  // Identify primary constraint (lowest % of max)
  const buckets = [
    { key: 'presence', score: presenceEarned, max: presenceMax },
    { key: 'amplification', score: amplificationEarned, max: amplificationMax },
    { key: 'qualification', score: qualificationEarned, max: qualificationMax },
  ];
  buckets.sort((a, b) => (a.score / Math.max(1, a.max)) - (b.score / Math.max(1, b.max)));

  // Count completed (active) and improved (partial) points
  const activeSurfaces = registryData.filter((s) => s.status === 'active').length;
  const partialSurfaces = registryData.filter((s) => s.status === 'partial').length;
  const completedPoints = activeSurfaces;
  const improvedPoints = partialSurfaces;

  const registryById = new Map(
    registryData
      .filter((entry) => entry && typeof entry === 'object' && entry.id)
      .map((entry) => [String(entry.id), entry])
  );

  const distributionSurfaceRows = DISTRIBUTION_SURFACE_CATALOG.map((surface) => {
    const record = registryById.get(surface.id) || null;
    const status = record?.status || 'not_active';
    const earned = statusMultiplier(status);
    return {
      id: surface.id,
      title: surface.title,
      scoringCategory: surface.scoringCategory,
      status: normalizeSurfaceStatus(status),
      earned,
    };
  });

  const distributionCoverageEarned = distributionSurfaceRows.reduce(
    (sum, row) => sum + row.earned,
    0
  );
  const distributionCoverageMax = distributionSurfaceRows.length;
  const distributionCoveragePercent = pct(distributionCoverageEarned, distributionCoverageMax);

  const forceBreakdown = {
    distribution: { earned: 0, max: 0 },
    amplification: { earned: 0, max: 0 },
    qualification: { earned: 0, max: 0 },
  };
  for (const row of distributionSurfaceRows) {
    const force = row.scoringCategory === 'presence'
      ? 'distribution'
      : row.scoringCategory === 'amplification'
        ? 'amplification'
        : 'qualification';
    forceBreakdown[force].earned += row.earned;
    forceBreakdown[force].max += 1;
  }

  const ampComponents = amplificationFactor?.components || {};
  const dataComprehensiveness = toPercent01(ampComponents.dataComprehensionScore);
  const mediumCoverage = toPercent01(
    Number(ampComponents.channelMixCoverage || 0) * 0.6 +
    Number(ampComponents.channelBreadthScore || 0) * 0.4
  );

  const funnel = d?.loopProof?.execution?.funnel || {};
  const sent = num(funnel.sent);
  const engaged = num(funnel.engaged);
  const converted = num(funnel.converted);
  const governanceDecisions = num(d?.loopProof?.learning?.governanceDecisions);
  const priorUpdated = d?.loopProof?.learning?.priorUpdated === true;
  const cycleVelocityRaw = Math.max(
    0,
    Math.min(
      1,
      Math.min(1, sent / 25) * 0.45 +
      Math.min(1, (engaged + converted) / 15) * 0.25 +
      Math.min(1, governanceDecisions / 3) * 0.15 +
      (priorUpdated ? 0.15 : 0)
    )
  );
  const cycleVelocity = Math.round(cycleVelocityRaw * 100);

  const amplificationReadiness = Math.round(
    100 * Math.cbrt(
      Math.max(0, dataComprehensiveness / 100) *
      Math.max(0, mediumCoverage / 100) *
      Math.max(0, cycleVelocity / 100)
    )
  );

  return {
    presenceEarned,
    amplificationEarned,
    qualificationEarned,
    presenceMax,
    amplificationMax,
    qualificationMax,
    overallEarned: scoreResult.score / 10, // Normalize to 10-point scale for display
    overallMax: 10,
    completedPoints,
    improvedPoints,
    primaryConstraint: buckets[0]?.key || 'presence',
    surfaceAreaModel: {
      distribution: {
        earned: distributionCoverageEarned,
        max: distributionCoverageMax,
        percent: distributionCoveragePercent,
        forceBreakdown,
        rows: distributionSurfaceRows,
      },
      amplification: {
        dataComprehensiveness,
        mediumCoverage,
        cycleVelocity,
        readiness: amplificationReadiness,
      },
    },
    scoreResult, // Full score object for audit/drill-down
  };
}

/**
 * Get the most recent update timestamp from registry
 */
function getLastRegistryUpdate(registryData) {
  if (!Array.isArray(registryData) || registryData.length === 0) return new Date();
  const timestamps = registryData
    .map((r) => r.updatedAt || r.lastAuditedAt)
    .filter(Boolean)
    .map((t) => new Date(t).getTime())
    .sort((a, b) => b - a);
  return timestamps.length > 0 ? new Date(timestamps[0]) : new Date();
}

/**
 * Persistent reminder card: asks the two founder questions every visit
 * and answers them from both deterministic and AI (non-deterministic) paths.
 */
function buildSurfaceAreaReminder(d) {
  const scorecard = buildDiscoverabilityScorecard(d);

  return `<section class="cp-panel cp-surface-reminder" aria-labelledby="cp-surface-reminder-title">
  <div class="cp-panel-head">
    <h3 id="cp-surface-reminder-title">Discoverability & Data Health</h3>
  </div>

  <!-- Three-Button Grid: Presence | Data Health | Amplification -->
  <div class="cp-factors-grid cp-factors-grid--three-col">
    <!-- Presence Factor Card -->
    <article class="cp-factor-card" data-scoring-category="presence" role="button" tabindex="0" aria-label="Presence Factor" aria-controls="cp-factor-drilldown-panel" aria-expanded="false">
      <h4>Presence</h4>
      <div class="cp-score-display">
        <span class="cp-score-earned">${esc(fmtScore(scorecard.presenceEarned))}</span>
        <span class="cp-score-sep">/</span>
        <span class="cp-score-max">${esc(String(scorecard.presenceMax))}</span>
      </div>
    </article>

    <!-- Data Health Button -->
    <button class="cp-factor-card cp-data-health-button" type="button" data-component="data-health-toggle" role="button" aria-label="Data Health" aria-expanded="false">
      <h4>Data Health</h4>
      <div class="cp-score-display">
        <span class="cp-score-earned">Portfolio</span>
      </div>
    </button>

    <!-- Amplification Factor Card -->
    <article class="cp-factor-card" data-scoring-category="amplification" role="button" tabindex="0" aria-label="Amplification Factor" aria-controls="cp-factor-drilldown-panel" aria-expanded="false">
      <h4>Amplification</h4>
      <div class="cp-score-display">
        <span class="cp-score-earned">${esc(fmtScore(scorecard.amplificationEarned))}</span>
        <span class="cp-score-sep">/</span>
        <span class="cp-score-max">${esc(String(scorecard.amplificationMax))}</span>
      </div>
    </article>
  </div>

  <!-- Data Health Scorer (toggles visibility) -->
  <div id="cp-data-health-container" class="cp-data-health-container" hidden>
    ${buildDataHealthScorer(d)}
  </div>

  <!-- Factor Drilldown Panel (hidden by default, shown when user clicks Presence/Amplification) -->
  <div id="cp-factor-drilldown-panel" class="cp-panel cp-factor-drilldown cp-drilldown-panel" aria-label="Factor drilldown" hidden>
    <div class="cp-panel-head">
      <button class="cp-drilldown-close" type="button" aria-label="Close drilldown">Close</button>
      <h3 id="cp-drilldown-title">Factor Drill-down</h3>
    </div>
    <div id="cp-drilldown-content" class="cp-drilldown-content">
      <p class="cp-loading">Loading opportunities and history...</p>
    </div>
  </div>

  <div class="cp-surface-actions">
    <button class="cp-control-card cp-control-card--wired" type="button" data-action="callFn" data-fn="switchView" data-arg1="ai">Refine with AI</button>
  </div>
</section>`;
}

function buildDistributionSurfaceRegistry(d) {
  const registryEntries = Array.isArray(d.distributionSurfaceRegistry)
    ? d.distributionSurfaceRegistry
    : [];
  const byId = new Map(
    registryEntries
      .filter((entry) => entry && typeof entry === 'object' && entry.id)
      .map((entry) => [String(entry.id), entry])
  );

  const cards = DISTRIBUTION_SURFACE_CATALOG.map((surface) => {
    const record = byId.get(surface.id) || {};
    const label = normalizeSurfaceStatus(record.status);
    const apiCount = Number(record.apiConnectedCount || 0);
    const urlCount = Number(record.pageUrlCount || 0);
    const lastAudit = firstNonEmptyString(record.lastAuditedAt, record.updatedAt, 'Not audited yet');

    return `<article class="cp-surface-card" aria-label="${esc(surface.title)}" data-surface-id="${esc(surface.id)}" data-scoring-category="${esc(surface.scoringCategory)}">
      <header class="cp-surface-card-head">
        <h4>${esc(surface.title)}</h4>
        <span class="cp-badge ${statusClass(label)}">${esc(label)}</span>
      </header>
      <p class="cp-surface-meta">${esc(surface.force)} · ${esc(lastAudit)}</p>
    </article>`;
  }).join('');

  return `<section class="cp-panel cp-distribution-registry" aria-labelledby="cp-distribution-registry-title">
  <div class="cp-panel-head">
    <h3 id="cp-distribution-registry-title">Distribution Surface Registry</h3>
  </div>

  <div class="cp-surface-grid">
    ${cards}
  </div>
</section>`;
}

// ── Section builders ─────────────────────────────────────────────────────────

/**
 * 1. Founder Anxiety Board
 * Maps the 8 real questions to live data signals.
 */
function buildAnxietyBoard(d) {
  const kpis = d.kpis || {};
  const proof = d.loopProof || {};
  const funnel = proof.execution?.funnel || {};
  const progress = d.progress || {};
  const ranked = Array.isArray(d.ranked) ? d.ranked : [];
  const highSeverity = ranked.filter((r) => r.severity === 'high').length;
  const completedActions = num(proof.decision?.completedActions);
  const progressPct = num(progress.pct);
  const isLearning = proof.learning?.priorUpdated === true;

  const signals = {
    impressions: { value: num(kpis.impressions).toLocaleString(), delta: kpis.impressionsDelta || 0, badge: signalBadge(num(kpis.impressions), 5000, 1000), unit: 'impressions / period' },
    clicksDelta: { value: `${kpis.clicksDelta > 0 ? '+' : ''}${kpis.clicksDelta ?? 0}%`, delta: kpis.clicksDelta || 0, badge: signalBadge(num(kpis.clicks), 200, 50), unit: 'click trend' },
    ctr: { value: `${kpis.ctr ?? 0}%`, delta: kpis.ctrDelta || 0, badge: signalBadge(num(kpis.ctr), 4, 2), unit: 'avg CTR' },
    converted: { value: String(num(funnel.converted)), delta: num(funnel.converted) - num(funnel.engaged), badge: signalBadge(num(funnel.converted), 1, 0), unit: 'funnel conversions' },
    highSeverity: { value: String(highSeverity), delta: -highSeverity, badge: highSeverity === 0 ? 'cp-badge--good' : highSeverity <= 2 ? 'cp-badge--warn' : 'cp-badge--low', unit: 'high-severity issues' },
    progress: { value: `${progressPct}%`, delta: progressPct, badge: signalBadge(progressPct, 60, 30), unit: 'tasks complete' },
    completedActions: { value: String(completedActions), delta: completedActions, badge: signalBadge(completedActions, 3, 1), unit: 'agent actions done' },
    learning: { value: isLearning ? 'Active' : 'Pending', delta: isLearning ? 1 : 0, badge: isLearning ? 'cp-badge--good' : 'cp-badge--low', unit: 'learning loop' },
  };

  return `<section class="cp-panel cp-anxiety-board" aria-labelledby="cp-anxiety-title">
  <div class="cp-panel-head">
    <h3 id="cp-anxiety-title">What this actually means for you</h3>
    <span class="cp-panel-sub">8 live signals mapped to the questions you actually care about</span>
  </div>
  <ul class="cp-anxiety-list" role="list">
    ${FOUNDER_ANXIETIES.map((a) => {
    const sig = signals[a.dataKey] || { value: '—', delta: 0, badge: 'cp-badge--low', unit: '' };
    return `<li class="cp-anxiety-item" aria-label="${esc(a.question)}">
      <div class="cp-anxiety-q">${esc(a.question)}</div>
      <div class="cp-anxiety-signal">
        <span class="cp-badge ${esc(sig.badge)}">${esc(sig.value)}</span>
        ${trendArrow(sig.delta)}
        <span class="cp-anxiety-unit">${esc(sig.unit)}</span>
      </div>
    </li>`;
  }).join('')}
  </ul>
</section>`;
}

/**
 * 2. Dual-Journey Stage Map
 * Company stage and audience cognitive state shown side by side,
 * with the current active stage highlighted.
 */
function buildDualJourneyMap(d) {
  const proof = d.loopProof || {};
  // Map loopStatus to current company stage index (1-based)
  const statusToIndex = {
    observing: 1,
    planned: 1,
    dispatched: 3,
    sent: 4,
    outcome_seen: 5,
    learned: 6,
    needs_attention: 3,
  };
  const activeIndex = statusToIndex[proof.loopStatus] || 1;

  return `<section class="cp-panel cp-journey-map" aria-labelledby="cp-journey-title">
  <div class="cp-panel-head">
    <h3 id="cp-journey-title">Dual-Journey Stage Map</h3>
    <span class="cp-panel-sub">Where you are · Where your audience is</span>
  </div>
  <div class="cp-journey-grid" role="list" aria-label="Journey stages">
    <div class="cp-journey-col-header" aria-hidden="true">
      <span>Your company stage</span>
      <span>Audience cognitive state</span>
    </div>
    ${DUAL_JOURNEY_STAGES.map((stage) => {
    const isActive = stage.index === activeIndex;
    const isPast = stage.index < activeIndex;
    const modifier = isActive ? 'active' : isPast ? 'past' : 'future';
    return `<div class="cp-journey-row cp-journey-row--${esc(modifier)}" role="listitem" aria-current="${isActive ? 'step' : 'false'}">
      <div class="cp-journey-stage cp-journey-stage--company">
        <span class="cp-stage-index" aria-hidden="true">${esc(String(stage.index))}</span>
        <span class="cp-stage-name">${esc(stage.companyStage)}</span>
      </div>
      <div class="cp-journey-arrow" aria-hidden="true">↔</div>
      <div class="cp-journey-stage cp-journey-stage--audience">
        <span class="cp-stage-name">${esc(stage.audienceState)}</span>
      </div>
      ${isActive ? `<p class="cp-journey-desc">${esc(stage.description)}</p>` : ''}
    </div>`;
  }).join('')}
  </div>
</section>`;
}

/**
 * 3. Steering-as-Judgment Panel
 * Controls shown with stage context so you understand
 * *why* this judgment call matters right now.
 */
function buildSteeringPanel(d) {
  const proof = d.loopProof || {};
  const controls = Array.isArray(proof.humanControls) ? proof.humanControls : [];
  const pendingApprovals = num(proof.dispatch?.pendingApprovals);
  const loopStatus = proof.loopStatus || 'observing';

  // Derive a plain-English stage context sentence
  const stageContextMap = {
    observing: 'Agent is gathering signals. No action required yet.',
    planned: 'Strategy is set. Review before the agent acts.',
    dispatched: 'Audience is in the Impress stage. Messaging is going out.',
    sent: 'Audience is Interacting. Check response quality.',
    outcome_seen: 'Audience has reached Impact. Verify the result is what you intended.',
    learned: 'Loop is complete. Agent has updated its approach.',
    needs_attention: 'Something needs your human judgment before the loop continues.',
  };
  const stageContext = stageContextMap[loopStatus] || 'Review the current state and decide.';

  if (!controls.length) {
    return `<section class="cp-panel cp-steering" aria-labelledby="cp-steering-title">
  <div class="cp-panel-head">
    <h3 id="cp-steering-title">Your Judgment Calls</h3>
  </div>
  <p class="cp-empty">No steering actions available yet. The agent is still gathering signals.</p>
</section>`;
  }

  return `<section class="cp-panel cp-steering" aria-labelledby="cp-steering-title">
  <div class="cp-panel-head">
    <h3 id="cp-steering-title">Your Judgment Calls</h3>
    <span class="cp-panel-sub">${pendingApprovals > 0 ? `${pendingApprovals} decision${pendingApprovals !== 1 ? 's' : ''} awaiting your input` : 'No immediate decisions required'}</span>
  </div>
  <div class="cp-stage-context" role="note">
    <span class="cp-context-dot" aria-hidden="true">◉</span>
    <span>${esc(stageContext)}</span>
  </div>
  <div class="cp-control-grid">
    ${controls.map((control) => {
    const action = JUDGMENT_CONTROLS[control] || null;
    if (!action) {
      return `<div class="cp-control-card cp-control-card--disabled">
      <span class="cp-control-label">${esc(control)}</span>
      <span class="cp-control-context">Coming soon</span>
    </div>`;
    }
    return `<button class="cp-control-card cp-control-card--wired" type="button" data-action="callFn" data-fn="${esc(action.fn)}" aria-label="${esc(action.label)}">
      <span class="cp-control-label">${esc(action.label)}</span>
      <span class="cp-control-context">${esc(action.context)}</span>
    </button>`;
  }).join('')}
  </div>
</section>`;
}

/**
 * 4. Emotional Proof Loop
 * Proof items with cognitive-state transition narrative:
 * "Audience moved from Investigate → Invest"
 */
function buildEmotionalProof(d) {
  const proof = d.loopProof || {};
  const funnel = proof.execution?.funnel || {};
  const outcomes = proof.outcome?.recommendationOutcomes || d.recommendationOutcomes || {};
  const smallWins = Array.isArray(proof.smallWins) ? proof.smallWins : [];

  // Build narrative transitions from funnel data
  const transitions = [];

  if (num(funnel.discovered) > 0) {
    transitions.push({ from: 'Infer', to: 'Ingrain', count: num(funnel.discovered), label: 'discovered your signal' });
  }
  if (num(funnel.qualified) > 0) {
    transitions.push({ from: 'Ingrain', to: 'Interest', count: num(funnel.qualified), label: 'matched targeting criteria' });
  }
  if (num(funnel.sent) > 0) {
    transitions.push({ from: 'Interest', to: 'Investigate', count: num(funnel.sent), label: 'received outreach' });
  }
  if (num(funnel.engaged) > 0) {
    transitions.push({ from: 'Investigate', to: 'Invest', count: num(funnel.engaged), label: 'actively engaged' });
  }
  if (num(funnel.converted) > 0) {
    transitions.push({ from: 'Invest', to: 'Inspire', count: num(funnel.converted), label: 'converted and became advocates' });
  }

  const hasProof = transitions.length > 0 || num(outcomes.improved) > 0 || smallWins.length > 0;
  const narrativeLine = transitions.length > 0
    ? `${transitions[0].from} to ${transitions[transitions.length - 1].to}`
    : 'Awareness to advocacy';

  return `<section class="cp-panel cp-proof-loop" aria-labelledby="cp-proof-title">
  <div class="cp-panel-head">
    <h3 id="cp-proof-title">Proof of Audience Progress</h3>
    <span class="cp-panel-sub">Cognitive state transitions your actions produced</span>
  </div>
  <p class="cp-proof-narrative">Narrative arc: <strong>${esc(narrativeLine)}</strong></p>
  ${hasProof ? `
  <ol class="cp-proof-list">
    ${transitions.map((t) => `<li class="cp-proof-item">
      <div class="cp-proof-transition">
        <span class="cp-proof-state cp-proof-state--from">${esc(t.from)}</span>
        <span class="cp-proof-arrow" aria-hidden="true">→</span>
        <span class="cp-proof-state cp-proof-state--to">${esc(t.to)}</span>
      </div>
      <div class="cp-proof-detail">
        <strong>${esc(String(t.count))}</strong> people ${esc(t.label)}
      </div>
    </li>`).join('')}
    ${num(outcomes.improved) > 0 ? `<li class="cp-proof-item cp-proof-item--outcome">
      <div class="cp-proof-transition">
        <span class="cp-proof-state cp-proof-state--from">Considering</span>
        <span class="cp-proof-arrow" aria-hidden="true">→</span>
        <span class="cp-proof-state cp-proof-state--to">Convinced</span>
      </div>
      <div class="cp-proof-detail">
        <strong>${esc(String(num(outcomes.improved)))}</strong> of ${esc(String(num(outcomes.total)))} recommendations produced measurable improvement
      </div>
    </li>` : ''}
  </ol>
  ${smallWins.length > 0 ? `<div class="cp-wins">
    <h4 class="cp-wins-title">Recent Journey Gains</h4>
    <ul class="cp-wins-list">
      ${smallWins.slice(0, 4).map((w) => `<li>${esc(w?.label || w?.type || 'gain')}: <strong>${esc(String(w?.value ?? 0))}</strong></li>`).join('')}
    </ul>
  </div>` : ''}
  ` : `<p class="cp-empty">Proof accumulates as the agent completes cycles. Check back after the next journey loop closes.</p>`}
</section>`;
}

/**
 * 5. Flywheel Momentum Panel
 * Three gauges: Persistence, Payoff, Improved Presence.
 * Derived from learning + outcome + kpi data.
 */
function buildFlywheelPanel(d) {
  const kpis = d.kpis || {};
  const proof = d.loopProof || {};
  const outcomes = proof.outcome?.recommendationOutcomes || d.recommendationOutcomes || {};
  const progress = d.progress || {};

  // Persistence: how consistently the agent has been running
  // Proxy: learning loop active + governance decisions > 0
  const governanceDecisions = num(proof.learning?.governanceDecisions);
  const learningActive = proof.learning?.priorUpdated === true;
  const persistenceScore = Math.min(100, (learningActive ? 50 : 0) + Math.min(50, governanceDecisions * 10));

  // Payoff: recommendation success rate
  const totalOutcomes = num(outcomes.total);
  const improvedOutcomes = num(outcomes.improved);
  const payoffScore = totalOutcomes > 0 ? pct(improvedOutcomes, totalOutcomes) : 0;

  // Improved Presence: positive KPI deltas
  const positiveDelta = (num(kpis.clicksDelta) > 0 ? 1 : 0) + (num(kpis.ctrDelta) > 0 ? 1 : 0) + (kpis.positionDelta < 0 ? 1 : 0); // position: lower is better
  const presenceScore = Math.round((positiveDelta / 3) * 100);

  const gauges = [
    { id: 'persistence', label: 'Persistence', score: persistenceScore, desc: 'How consistently the loop has been running', icon: '⟳' },
    { id: 'payoff', label: 'Payoff', score: payoffScore, desc: 'Recommendations that produced measurable improvement', icon: '◆' },
    { id: 'presence', label: 'Improved Presence', score: presenceScore, desc: 'KPI signals moving in the right direction', icon: '↑' },
  ];

  const flywheelScore = Math.round((persistenceScore + payoffScore + presenceScore) / 3);

  return `<section class="cp-panel cp-flywheel" aria-labelledby="cp-flywheel-title">
  <div class="cp-panel-head">
    <h3 id="cp-flywheel-title">Flywheel Momentum</h3>
    <span class="cp-panel-sub">Overall momentum: <strong class="cp-flywheel-score ${signalBadge(flywheelScore, 60, 30)}">${esc(String(flywheelScore))}%</strong></span>
  </div>
  <p class="cp-momentum-line">Momentum compounds when your judgment and agent execution stay in sync.</p>
  <div class="cp-gauge-row" role="list" aria-label="Flywheel gauges">
    ${gauges.map((g) => {
    const cls = signalBadge(g.score, 60, 30);
    return `<div class="cp-gauge" role="listitem" aria-label="${esc(g.label)}: ${esc(String(g.score))}%">
      <div class="cp-gauge-icon" aria-hidden="true">${esc(g.icon)}</div>
      <div class="cp-gauge-bar-wrap" aria-hidden="true">
        <div class="cp-gauge-bar ${esc(cls)}" style="width:${esc(String(g.score))}%"></div>
      </div>
      <div class="cp-gauge-meta">
        <span class="cp-gauge-label">${esc(g.label)}</span>
        <span class="cp-gauge-score ${esc(cls)}">${esc(String(g.score))}%</span>
      </div>
      <p class="cp-gauge-desc">${esc(g.desc)}</p>
    </div>`;
  }).join('')}
  </div>
</section>`;
}

// ── Main export ──────────────────────────────────────────────────────────────

export function buildCopilotView(d) {
  return `<!-- COPILOT VIEW -->
<section class="view view-copilot active" id="view-copilot" role="tabpanel" aria-labelledby="tab-copilot">
  <div class="view-shell copilot-shell">
    <header class="cp-header">
      <div>
        <p class="cp-eyebrow">Human-centric intelligence</p>
        <h2>Copilot</h2>
        <p class="cp-subtitle">Everything the agent knows, framed the way you think</p>
        <p class="cp-ribbon" role="note">From signal noise to decisions you can defend.</p>
      </div>
    </header>

    ${buildAnxietyBoard(d)}

    ${buildSurfaceAreaReminder(d)}

    <div class="cp-two-col">
      ${buildDualJourneyMap(d)}
      ${buildFlywheelPanel(d)}
    </div>

    ${buildSteeringPanel(d)}

    ${buildEmotionalProof(d)}

  </div>
</section>`;
}

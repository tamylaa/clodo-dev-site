/**
 * Adoption Loop View — compact proof surface for the closed-loop agent workflow.
 */

import { esc } from '../utils/escaping.mjs';

const STATUS_LABELS = Object.freeze({
  observing: 'Observing',
  planned: 'Planned',
  dispatched: 'Dispatched',
  sent: 'Sent',
  outcome_seen: 'Outcome seen',
  learned: 'Learned',
  needs_attention: 'Needs attention',
});

const STEP_STATUS = Object.freeze({
  ready: 'Ready',
  pending: 'Pending',
  active: 'Active',
});

const WIRED_CONTROL_ACTIONS = Object.freeze({
  approve: {
    fn: 'loopOpenPendingApprovals',
    label: 'Open pending queue',
  },
  pause: {
    fn: 'loopPauseOutbound',
    label: 'Pause outbound',
  },
  escalate: {
    fn: 'loopEscalateReview',
    label: 'Escalate review queue',
  },
  edit: {
    fn: 'loopEditOutboundSettings',
    label: 'Edit outbound settings',
  },
  override: {
    fn: 'loopOverrideDecision',
    label: 'Override decision queue',
  },
  add_context: {
    fn: 'loopAddContext',
    label: 'Add context for agent',
  },
  mark_irrelevant: {
    fn: 'loopMarkIrrelevant',
    label: 'Mark prospect irrelevant',
  },
});

const TELEMETRY_FLOW_STAGES = Object.freeze([
  { key: 'signal', label: 'Signal', sourcePath: ['signal', 'source'] },
  { key: 'decision', label: 'Decision', sourcePath: ['decision', 'source'] },
  { key: 'dispatch', label: 'Dispatch', sourcePath: ['dispatch', 'source'] },
  { key: 'execution', label: 'Execution', sourcePath: ['execution', 'source'] },
  { key: 'outcome', label: 'Outcome', sourcePath: ['outcome', 'source'] },
]);

function numberValue(value) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function labelize(value) {
  return String(value || 'pending')
    .replace(/[_-]/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function statusLabel(value) {
  return STATUS_LABELS[value] || labelize(value);
}

function boolLabel(value) {
  return value ? 'Ready' : 'Waiting';
}

function resolveTelemetryHealth(proof, d) {
  return proof?.metadata?.telemetry_health || d?.telemetryHealth || null;
}

function formatPercent(value) {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed)) {
    return '0%';
  }
  return `${Math.round(parsed)}%`;
}

function confidenceClass(score) {
  const parsed = Number(score || 0);
  if (parsed >= 90) {
    return 'ready';
  }
  if (parsed >= 75) {
    return 'attention';
  }
  return 'low';
}

function nestedValue(root, path) {
  return path.reduce((value, key) => value?.[key], root);
}

function fallbackStageObserved(stageKey, proof) {
  const funnel = proof.execution?.funnel || {};
  if (stageKey === 'signal') {
    return Boolean(proof.signal?.evidence?.hasOutboundStats || proof.signal?.evidence?.hasImpactData || proof.signal?.evidence?.hasRecommendationOutcomes);
  }
  if (stageKey === 'decision') {
    return numberValue(proof.decision?.activeActions) > 0 || numberValue(proof.decision?.completedActions) > 0;
  }
  if (stageKey === 'dispatch') {
    return numberValue(proof.dispatch?.pendingApprovals) > 0 || numberValue(funnel.sent) > 0;
  }
  if (stageKey === 'execution') {
    return numberValue(funnel.sent) > 0 || numberValue(funnel.engaged) > 0 || numberValue(funnel.converted) > 0;
  }
  if (stageKey === 'outcome') {
    return numberValue(proof.outcome?.impactCheckIns) > 0 || numberValue(proof.outcome?.smallWinCount) > 0;
  }
  return false;
}

function renderMetric(label, value, modifier = '') {
  return `<div class="al-metric${modifier ? ` al-metric--${esc(modifier)}` : ''}">
    <span class="al-metric-value">${esc(String(value))}</span>
    <span class="al-metric-label">${esc(label)}</span>
  </div>`;
}

function renderEvidenceChips(evidence = {}) {
  const chips = [
    ['Outcome signal', evidence.hasRecommendationOutcomes],
    ['Journey evidence', evidence.hasImpactData],
    ['Reach signal', evidence.hasOutboundStats],
  ];

  return `<div class="al-chip-row">
    ${chips
      .map(
        ([label, value]) =>
          `<span class="al-chip${value ? ' al-chip--ready' : ''}"><span>${esc(label)}</span><strong>${esc(boolLabel(value))}</strong></span>`
      )
      .join('')}
  </div>`;
}

function renderFunnel(funnel = {}) {
  const rows = [
    ['Found', funnel.discovered],
    ['Matched', funnel.qualified],
    ['Reached', funnel.sent],
    ['Interacted', funnel.engaged],
    ['Converted', funnel.converted],
  ];

  return `<div class="al-funnel" aria-label="Execution funnel">
    ${rows
      .map(([label, value]) => `<span><strong>${esc(String(numberValue(value)))}</strong>${esc(label)}</span>`)
      .join('')}
  </div>`;
}

function renderTelemetryConfidence(proof, d) {
  const health = resolveTelemetryHealth(proof, d);
  const confidenceScore = Number(health?.confidenceScore || 0);
  const confidence = formatPercent(confidenceScore);
  const measurementState = health?.measurementState || proof.metadata?.measurement_state || 'pending_staging_proof';
  const autonomyTier = health?.autonomy?.recommendedTier || proof.metadata?.autonomy_tier || 'observe_only';
  const caveats = Array.isArray(health?.caveats)
    ? health.caveats
    : Array.isArray(proof.metadata?.caveats)
      ? proof.metadata.caveats
      : [];
  const gates = health?.autonomy?.gates && typeof health.autonomy.gates === 'object'
    ? Object.entries(health.autonomy.gates)
    : [];
  const readyGateCount = gates.filter(([, value]) => value === true).length;
  const lineage = health?.lineage || {};
  const completeCorrelations = numberValue(lineage.completeCorrelations);
  const correlations = numberValue(lineage.correlations);
  const lineageText = correlations > 0 ? `${completeCorrelations}/${correlations}` : '0/0';
  const topCaveats = caveats.slice(0, 3);

  return `<section class="al-panel al-panel--telemetry" aria-labelledby="al-telemetry-confidence-title">
    <div class="al-panel-head">
      <h3 id="al-telemetry-confidence-title">Telemetry Confidence</h3>
      <span>${esc(labelize(measurementState))}</span>
    </div>
    <div class="al-telemetry-score al-telemetry-score--${esc(confidenceClass(confidenceScore))}">
      <strong>${esc(confidence)}</strong>
      <span>${esc(labelize(autonomyTier))}</span>
    </div>
    <div class="al-telemetry-kpis">
      ${renderMetric('Lineage complete', lineageText)}
      ${renderMetric('Gates ready', gates.length ? `${readyGateCount}/${gates.length}` : '0/0')}
      ${renderMetric('Events', numberValue(health?.totals?.events))}
      ${renderMetric('DLQ', numberValue(health?.totals?.dlq), numberValue(health?.totals?.dlq) > 0 ? 'attention' : '')}
    </div>
    ${topCaveats.length > 0 ? `<ul class="al-telemetry-caveats">${topCaveats.map((caveat) => `<li>${esc(labelize(caveat))}</li>`).join('')}</ul>` : ''}
  </section>`;
}

function renderTelemetryEventFlow(proof, d) {
  const health = resolveTelemetryHealth(proof, d);
  const phases = health?.lineage?.phases || {};
  const sourceWorkers = health?.lineage?.sourceWorkers && typeof health.lineage.sourceWorkers === 'object'
    ? Object.entries(health.lineage.sourceWorkers)
    : [];

  const stages = TELEMETRY_FLOW_STAGES.map((stage) => {
    const phase = phases[stage.key] || {};
    const observed = Boolean(phase.observed || numberValue(phase.events) > 0 || fallbackStageObserved(stage.key, proof));
    const source = nestedValue(proof, stage.sourcePath) || (stage.key === 'outcome' ? 'outcome-events' : 'unknown');
    return `<li class="al-flow-step${observed ? ' al-flow-step--observed' : ''}">
      <span class="al-flow-node">${esc(observed ? 'Seen' : 'Wait')}</span>
      <strong>${esc(stage.label)}</strong>
      <span>${esc(labelize(source))}</span>
      <em>${esc(String(numberValue(phase.events)))} events</em>
    </li>`;
  }).join('');

  const workerChips = sourceWorkers.length > 0
    ? sourceWorkers
      .slice(0, 6)
      .map(([worker, count]) => `<span class="al-source-chip"><strong>${esc(labelize(worker))}</strong>${esc(String(numberValue(count)))} events</span>`)
      .join('')
    : '<span class="al-source-chip al-source-chip--empty"><strong>Peer workers</strong>Waiting for CoreEvent proof</span>';

  return `<section class="al-panel al-panel--event-flow" aria-labelledby="al-event-flow-title">
    <div class="al-panel-head">
      <h3 id="al-event-flow-title">Event Flow Proof</h3>
      <span>${esc(health?.generatedAt ? `Updated ${health.generatedAt}` : 'Current window')}</span>
    </div>
    <ol class="al-flow-list">${stages}</ol>
    <div class="al-source-row" aria-label="Source worker coverage">${workerChips}</div>
  </section>`;
}

function renderStep(index, title, status, body) {
  return `<li class="al-step al-step--${esc(status)}">
    <span class="al-step-index">${esc(String(index))}</span>
    <div class="al-step-body">
      <div class="al-step-head">
        <h3>${esc(title)}</h3>
        <span>${esc(STEP_STATUS[status] || status)}</span>
      </div>
      ${body}
    </div>
  </li>`;
}

function renderSmallWins(smallWins = []) {
  if (!Array.isArray(smallWins) || smallWins.length === 0) {
    return `<p class="al-empty-text">No journey gains recorded yet.</p>`;
  }

  return `<ul class="al-win-list">
    ${smallWins
      .slice(0, 5)
      .map(
        (win) => `<li>
        <span>${esc(win?.label || labelize(win?.type))}</span>
        <strong>${esc(String(win?.value ?? 0))}</strong>
      </li>`
      )
      .join('')}
  </ul>`;
}

function renderControls(controls = []) {
  const safeControls = Array.isArray(controls) ? controls : [];
  if (!safeControls.length) {
    return `<p class="al-empty-text">No journey controls available yet.</p>`;
  }

  return `<div class="al-control-row">
    ${safeControls
      .map((control) => {
        const action = WIRED_CONTROL_ACTIONS[control] || null;
        const baseLabel = labelize(control);
        if (!action) {
          return `<button class="al-control-chip al-control-chip--disabled" type="button" disabled aria-disabled="true" title="${esc(baseLabel)} is coming soon"><span class="al-control-chip-label">${esc(baseLabel)}</span><span class="al-control-chip-meta">Coming soon</span></button>`;
        }

        return `<button class="al-control-chip al-control-chip--wired" type="button" data-action="callFn" data-fn="${esc(action.fn)}"><span class="al-control-chip-label">${esc(action.label)}</span><span class="al-control-chip-meta">Human decision</span></button>`;
      })
      .join('')}
  </div>`;
}

function renderOutcomeSummary(summary) {
  if (!summary || numberValue(summary.total) === 0) {
    return `<p class="al-empty-text">Journey outcome measurement is waiting for more closed-loop events.</p>`;
  }

  const total = numberValue(summary.total);
  const improved = numberValue(summary.improved);
  const pending = numberValue(summary.pending);
  const declined = numberValue(summary.declined);
  const measured = Math.max(0, total - pending);
  const successRate = measured > 0 ? Math.round((improved / measured) * 100) : 0;

  return `<div class="al-outcome-strip">
    ${renderMetric('Recommendations acted on', total)}
    ${renderMetric('Success rate', `${successRate}%`, 'highlight')}
    ${renderMetric('Improved', improved)}
    ${renderMetric('Pending', pending)}
    ${renderMetric('Declined', declined)}
  </div>`;
}

export function buildAdoptionLoopView(d) {
  const proof = d.loopProof || {};
  const funnel = proof.execution?.funnel || {};
  const pendingApprovals = numberValue(proof.dispatch?.pendingApprovals);
  const activeActions = numberValue(proof.decision?.activeActions);
  const completedActions = numberValue(proof.decision?.completedActions);
  const sent = numberValue(funnel.sent);
  const engaged = numberValue(funnel.engaged);
  const converted = numberValue(funnel.converted);
  const smallWins = Array.isArray(proof.smallWins) ? proof.smallWins : [];
  const loopStatus = proof.loopStatus || 'observing';
  const nextMove = proof.nextMove || {};
  const primaryPendingQueueId = numberValue(proof.dispatch?.primaryPendingQueueId);

  const signalStatus = proof.signal?.evidence?.hasOutboundStats || proof.signal?.evidence?.hasImpactData ? 'ready' : 'pending';
  const decisionStatus = activeActions > 0 || completedActions > 0 ? 'active' : 'pending';
  const dispatchStatus = pendingApprovals > 0 || sent > 0 ? 'active' : 'pending';
  const executionStatus = sent > 0 || engaged > 0 || converted > 0 ? 'active' : 'pending';
  const outcomeStatus = smallWins.length > 0 || proof.outcome?.impactCheckIns > 0 ? 'ready' : 'pending';
  const learningStatus = proof.learning?.priorUpdated ? 'ready' : 'pending';

  return `<!-- ADOPTION LOOP VIEW -->
<section class="view view-loop" id="view-loop" role="tabpanel" aria-labelledby="tab-loop" aria-hidden="true">
  <div class="view-shell adoption-loop-shell">
    <header class="al-header">
      <div>
        <p class="al-eyebrow">Agent-led adoption</p>
        <h2>Adoption Loop</h2>
        <p class="al-subtitle">${esc(proof.subjectId || proof.tenantId || d.meta?.siteDomain || 'Current property')}</p>
        ${primaryPendingQueueId > 0 ? `<p class="al-focus-chip" role="note" aria-label="Current queue focus">Queue focus: item #${esc(String(primaryPendingQueueId))}</p>` : ''}
      </div>
      <div class="al-status-pill" data-status="${esc(loopStatus)}">
        <span>Journey status</span>
        <strong>${esc(statusLabel(loopStatus))}</strong>
      </div>
    </header>

    <div class="al-metric-strip">
      ${renderMetric('Reached', sent)}
      ${renderMetric('Interacted', engaged)}
      ${renderMetric('Converted', converted, converted > 0 ? 'highlight' : '')}
      ${renderMetric('Journey gains', smallWins.length)}
      ${renderMetric('Awaiting approvals', pendingApprovals, pendingApprovals > 0 ? 'attention' : '')}
    </div>

    <div class="al-telemetry-layout">
      ${renderTelemetryConfidence(proof, d)}
      ${renderTelemetryEventFlow(proof, d)}
    </div>

    <div class="al-layout">
      <section class="al-panel al-panel--timeline" aria-labelledby="adoption-loop-proof-title">
        <div class="al-panel-head">
          <h3 id="adoption-loop-proof-title">Journey Timeline</h3>
          <span>${esc(proof.generatedAt ? `Updated ${proof.generatedAt}` : 'Live summary')}</span>
        </div>
        <ol class="al-timeline">
          ${renderStep(
    1,
    'Inform',
    signalStatus,
    `<p>${esc(labelize(proof.signal?.source || 'visibility-analytics'))}</p>${renderEvidenceChips(proof.signal?.evidence)}`
  )}
          ${renderStep(
    2,
    'Intelligence',
    decisionStatus,
    `<p>${esc(labelize(proof.decision?.source || 'matrikz'))}</p><div class="al-inline-stats"><span>${esc(String(activeActions))} active recommendations</span><span>${esc(String(completedActions))} completed recommendations</span></div>`
  )}
          ${renderStep(
    3,
    'Impress',
    dispatchStatus,
    `<p>${esc(labelize(proof.dispatch?.status || 'not_configured'))}</p><div class="al-inline-stats"><span>${esc(String(pendingApprovals))} awaiting approval</span><span>${esc(labelize(proof.dispatch?.cadence || 'cadence pending'))}</span></div>`
  )}
          ${renderStep(
    4,
    'Interact',
    executionStatus,
    `<p>${esc(labelize(proof.execution?.channelHealth || 'pending_staging_proof'))}</p>${renderFunnel(funnel)}`
  )}
          ${renderStep(
    5,
    'Impact',
    outcomeStatus,
    `<p>${esc(String(numberValue(proof.outcome?.impactCheckIns)))} journey check-ins</p><div class="al-inline-stats"><span>${esc(String(numberValue(proof.outcome?.smallWinCount)))} journey wins</span></div>`
  )}
          ${renderStep(
    6,
    'Improve',
    learningStatus,
    `<p>${esc(labelize(proof.learning?.evidenceState || 'pending_staging_proof'))}</p><div class="al-inline-stats"><span>${esc(String(numberValue(proof.learning?.governanceDecisions)))} governance updates</span><span>${esc(proof.learning?.priorUpdated === true ? 'Learning applied' : 'Learning pending')}</span></div>`
  )}
        </ol>
      </section>

      <aside class="al-side-stack" aria-label="Loop proof summary">
        <section class="al-panel">
          <div class="al-panel-head"><h3>Next Journey Move</h3></div>
          <div class="al-next-move">
            <span>${esc(labelize(nextMove.owner || 'agent'))}</span>
            <strong>${esc(labelize(nextMove.action || 'continue_observing'))}</strong>
          </div>
        </section>

        <section class="al-panel">
          <div class="al-panel-head"><h3>Small Wins</h3></div>
          ${renderSmallWins(smallWins)}
        </section>

        <section class="al-panel">
          <div class="al-panel-head"><h3>Human Controls</h3></div>
          ${renderControls(proof.humanControls)}
        </section>
      </aside>
    </div>

    <section class="al-panel al-panel--outcomes" aria-labelledby="adoption-loop-outcome-title">
      <div class="al-panel-head"><h3 id="adoption-loop-outcome-title">Journey Outcomes</h3></div>
      ${renderOutcomeSummary(proof.outcome?.recommendationOutcomes || d.recommendationOutcomes)}
    </section>
  </div>
</section>`;
}
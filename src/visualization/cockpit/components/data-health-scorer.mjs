/**
 * Data Health Scorer Component
 * 
 * Renders a consolidated portfolio view with inline detail expansion.
 * Shows:
 * 1. Portfolio score (0-100) with progress bar and status
 * 2. Primary constraint chip
 * 3. Portfolio balance assessment
 * 4. Five bucket summary rows
 * 5. Single nudge card
 * 6. Detail view expands per bucket on interaction
 */

import { esc } from '../utils/escaping.mjs';
import { buildDataHealthScorecard, BUCKET_STATES } from '../../../scoring/data-health/data-health-scoring.mjs';

/**
 * Build Data Health Scorer panel
 */
export function buildDataHealthScorer(userData = {}) {
    const scorecard = buildDataHealthScorecard(userData);
    const encodedScorecard = encodeURIComponent(JSON.stringify(scorecard));
    const primaryBucket = scorecard.primaryOutcome?.bucketType || scorecard.primaryConstraint?.type || 'free';

    return `<div class="cp-data-health-panel" data-component="data-health-scorer" data-scorecard="${esc(encodedScorecard)}">
    ${scorecard.isMockData ? `
    <div class="cp-surface-hint" role="note">
      Preview mode: this Data Health model is currently dummy-backed while attribution pipelines are being wired.
    </div>
    ` : ''}

    <!-- Portfolio Score Header -->
    <div class="cp-dh-header">
      <div class="cp-dh-score-block">
        <div class="cp-dh-score-large">${esc(String(scorecard.portfolioScore))}</div>
        <div class="cp-dh-score-bar" role="progressbar" aria-valuenow="${scorecard.portfolioScore}" aria-valuemin="0" aria-valuemax="100">
          <div class="cp-dh-score-bar-fill" style="width: ${scorecard.portfolioScore}%"></div>
        </div>
        <div class="cp-dh-status-label" data-status="${scorecard.portfolioStatus}">
          ${scorecard.portfolioStatus === 'healthy' ? 'Healthy portfolio' : scorecard.portfolioStatus === 'mixed' ? 'Mixed signals' : 'Limited sources'}
        </div>
      </div>

      <!-- Primary Constraint Chip -->
      ${scorecard.primaryConstraint ? `
      <div class="cp-dh-constraint-chip" data-bucket-type="${scorecard.primaryConstraint.type}">
        <div class="cp-dh-constraint-label">
          <span class="cp-dh-constraint-name">${esc(scorecard.primaryConstraint.type)}</span>
          <span class="cp-dh-constraint-weight">${scorecard.primaryConstraint.weight}× weight</span>
        </div>
        <div class="cp-dh-constraint-reason">
          ${scorecard.primaryConstraint.state === BUCKET_STATES.INACTIVE ? 'Not yet running' : 'Being built'}
        </div>
      </div>
      ` : ''}
    </div>

    <section class="cp-dh-now-card" data-dh-now>
      <div class="cp-dh-now-head">
        <p class="cp-dh-now-kicker">What should I do now?</p>
        <span class="cp-dh-confidence-pill" data-confidence="${esc(scorecard.primaryOutcome?.confidence || 'inferred')}">${esc(scorecard.primaryOutcome?.confidence || 'inferred')}</span>
      </div>
      <h3 class="cp-dh-now-title">${esc(scorecard.primaryOutcome?.title || 'Review Data Health')}</h3>
      <p class="cp-dh-now-copy">${esc(scorecard.primaryOutcome?.summary || 'Use one action to improve portfolio balance this week.')}</p>
      <button class="cp-dh-now-button" type="button" data-action="callFn" data-fn="bucketDetailAction" data-arg1="${esc(primaryBucket)}">
        ${esc(scorecard.primaryOutcome?.actionLabel || 'Review now')}
      </button>
    </section>

    <section class="cp-dh-impact-strip" data-dh-impact-cards>
      <article class="cp-dh-impact-card">
        <div class="cp-dh-impact-label">Acquired since last action</div>
        <div class="cp-dh-impact-value" data-impact-metric="acquired">+0</div>
        <div class="cp-dh-impact-confidence" data-impact-confidence="acquired">pending</div>
      </article>
      <article class="cp-dh-impact-card">
        <div class="cp-dh-impact-label">Engaged since last action</div>
        <div class="cp-dh-impact-value" data-impact-metric="engaged">+0</div>
        <div class="cp-dh-impact-confidence" data-impact-confidence="engaged">pending</div>
      </article>
      <article class="cp-dh-impact-card">
        <div class="cp-dh-impact-label">Converted since last action</div>
        <div class="cp-dh-impact-value" data-impact-metric="converted">+0</div>
        <div class="cp-dh-impact-confidence" data-impact-confidence="converted">pending</div>
      </article>
    </section>

    <!-- Portfolio Balance Assessment -->
    <div class="cp-dh-balance" data-balance="${scorecard.balanceAssessment.status}">
      <p class="cp-dh-balance-text">${esc(scorecard.balanceAssessment.rationale)}</p>
    </div>

    <!-- Source Provenance -->
    <section class="cp-dh-source-provenance" data-source-provenance data-source-mode="${scorecard.sourceProvenance.live ? 'live' : 'preview'}">
      <div class="cp-dh-source-head">
        <div>
          <div class="cp-dh-source-label">Source chain</div>
          <h4 class="cp-dh-source-title">${scorecard.sourceProvenance.live ? 'Live attribution' : 'Preview only'}</h4>
        </div>
        <span class="cp-dh-source-pill">${scorecard.sourceProvenance.live ? `${esc(String(scorecard.sourceProvenance.windowDays))}d` : 'Static'}</span>
      </div>
      <p class="cp-dh-source-copy" data-source-provenance-copy>${esc(scorecard.sourceProvenance.summary)}</p>
      <p class="cp-dh-source-line">Tables: contact_attribution_touches -> contact_conversion_events -> attribution_credit_snapshots</p>
      <div class="cp-dh-source-metrics" data-source-provenance-metrics>
        <span class="cp-dh-source-metric">Touches <strong data-source-metric="touches">${esc(String(scorecard.sourceProvenance.totals.touches))}</strong> <em class="cp-dh-source-confidence">${scorecard.sourceProvenance.live ? 'measured' : 'inferred'}</em></span>
        <span class="cp-dh-source-metric">Conversions <strong data-source-metric="conversions">${esc(String(scorecard.sourceProvenance.totals.conversions))}</strong> <em class="cp-dh-source-confidence">${scorecard.sourceProvenance.live ? 'measured' : 'pending'}</em></span>
        <span class="cp-dh-source-metric">Credited <strong data-source-metric="creditedConversions">${esc(String(scorecard.sourceProvenance.totals.creditedConversions))}</strong> <em class="cp-dh-source-confidence">${scorecard.sourceProvenance.live ? 'measured' : 'pending'}</em></span>
        <span class="cp-dh-source-metric">Coverage <strong data-source-metric="conversionCoverage">${esc(String(Math.round((scorecard.sourceProvenance.totals.conversionCoverage || 0) * 100)))}%</strong> <em class="cp-dh-source-confidence">${scorecard.sourceProvenance.live ? 'measured' : 'inferred'}</em></span>
      </div>
    </section>

    <!-- Bucket Summary Rows -->
    <div class="cp-dh-bucket-list">
      ${scorecard.buckets.map((bucket, idx) => buildBucketRow(bucket, idx, scorecard.metricConfidence?.quality || 'pending')).join('')}
    </div>

    <!-- Nudge Card -->
    <div class="cp-dh-nudge-card">
      <div class="cp-dh-nudge-title">${esc(scorecard.nudge.title)}</div>
      <div class="cp-dh-nudge-copy">${esc(scorecard.nudge.copy)}</div>
      <button class="cp-dh-nudge-button" type="button" data-action="callFn" data-fn="nudgeDataHealth" data-arg1="${scorecard.nudge.action}">
        ${esc(scorecard.nudge.buttonLabel)}
      </button>
    </div>
  </div>`;
}

/**
 * Build a single bucket row in the summary list
 */
function buildBucketRow(bucket, index, qualityConfidence) {
    const stateBadgeClass = {
        [BUCKET_STATES.ACTIVE]: 'cp-dh-state-active',
        [BUCKET_STATES.BUILDING]: 'cp-dh-state-building',
        [BUCKET_STATES.INACTIVE]: 'cp-dh-state-inactive',
    }[bucket.state] || 'cp-dh-state-inactive';

    const volumePips = buildVolumePips(bucket.volumeCeiling);
    const countLabel = Number(bucket.count || 0).toLocaleString('en-US');
    const confidenceLabel = String(qualityConfidence || '').trim();
    const showConfidence = confidenceLabel && confidenceLabel.toLowerCase() !== 'pending';

    return `
    <article class="cp-dh-bucket-row" data-bucket-type="${bucket.type}" role="button" tabindex="0" aria-label="${bucket.type} bucket" aria-expanded="false">
      <div class="cp-dh-bucket-header">
        <h4 class="cp-dh-bucket-name">${esc(bucket.type.charAt(0).toUpperCase() + bucket.type.slice(1))}</h4>
        <p class="cp-dh-bucket-count">${esc(countLabel)} contacts</p>

        <div class="cp-dh-bucket-quality">
          <div class="cp-dh-quality-ring" role="meter" aria-valuenow="${bucket.quality}" aria-valuemin="0" aria-valuemax="100">
            <svg viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="15.5" class="cp-dh-ring-bg" />
              <circle cx="18" cy="18" r="15.5" class="cp-dh-ring-fill" style="stroke-dasharray: ${bucket.quality * 0.97} 97;" />
              <text x="18" y="22" text-anchor="middle" class="cp-dh-ring-text">${bucket.quality}</text>
            </svg>
          </div>
        </div>

        <div class="cp-dh-bucket-state">
          <span class="cp-dh-state-pill ${stateBadgeClass}">${bucket.state === BUCKET_STATES.ACTIVE ? 'Active' : bucket.state === BUCKET_STATES.BUILDING ? 'Building' : 'Inactive'}</span>
          <span class="cp-dh-confidence-mini">${showConfidence ? esc(confidenceLabel) : ''}</span>
        </div>

        <div class="cp-dh-bucket-volume">
          <div class="cp-dh-volume-pips">${volumePips}</div>
        </div>

        <button class="cp-dh-expand-trigger" type="button" aria-label="Expand ${bucket.type} details">
          <span>→</span>
        </button>
      </div>
      <div class="cp-dh-row-detail" data-bucket-inline-detail hidden></div>
    </article>
  `;
}

/**
 * Build volume ceiling pip indicators (1-5 pips)
 */
function buildVolumePips(count) {
    const maxPips = 5;
    const filledPips = Math.min(count, maxPips);
    let html = '';
    for (let i = 0; i < maxPips; i++) {
        html += i < filledPips ? '<span class="cp-dh-pip cp-dh-pip--filled"></span>' : '<span class="cp-dh-pip"></span>';
    }
    return html;
}

/**
 * Build detail expansion panel for a bucket
 */
export function buildBucketDetailPanel(bucket) {
    return `
    <div class="cp-dh-detail-content">
      <div class="cp-dh-detail-header">
        <h3 class="cp-dh-detail-title">${esc(bucket.type.charAt(0).toUpperCase() + bucket.type.slice(1))} Contacts</h3>
        <button class="cp-dh-detail-close" type="button" aria-label="Close">×</button>
      </div>

      <!-- Dimension Scores -->
      <div class="cp-dh-dimensions">
        <h4 class="cp-dh-dimensions-title">Quality Breakdown</h4>
        <button class="cp-dh-expand-btn" aria-expanded="false">View Details</button>
        <div class="cp-dh-dimensions-details" hidden>
          ${Object.entries(bucket.dimensions).map(([key, dim]) => buildDimensionBar(dim)).join('')}
        </div>
      </div>

      <!-- Volume Ceiling -->
      <div class="cp-dh-volume-section">
        <h4 class="cp-dh-volume-title">Growth Ceiling</h4>
        <div class="cp-dh-volume-pips-large">
          ${buildVolumePips(bucket.volumeCeiling)}
        </div>
        <p class="cp-dh-volume-note">Higher ceiling = more volume potential</p>
      </div>

      <!-- Contextual Nudge -->
      <div class="cp-dh-detail-nudge">
        <p class="cp-dh-detail-nudge-text">
          ${getNudgeForBucketState(bucket)}
        </p>
      </div>

      <!-- Action Button -->
      <button class="cp-dh-detail-action" type="button" data-action="callFn" data-fn="bucketDetailAction" data-arg1="${bucket.type}">
        ${getActionButtonLabel(bucket)}
      </button>
    </div>
  `;
}

/**
 * Build a single dimension score bar
 */
function buildDimensionBar(dimension) {
    const percent = (dimension.score / dimension.max) * 100;
    const colorClass = percent >= 80 ? 'cp-dh-bar-good' : percent >= 50 ? 'cp-dh-bar-mixed' : 'cp-dh-bar-low';

    return `
    <div class="cp-dh-dimension-row">
      <div class="cp-dh-dimension-label">${esc(dimension.label)}</div>
      <div class="cp-dh-dimension-bar">
        <div class="cp-dh-bar ${colorClass}" style="width: ${percent}%"></div>
      </div>
      <div class="cp-dh-dimension-score">${dimension.score}/${dimension.max}</div>
    </div>
  `;
}

/**
 * Get contextual nudge text based on bucket state
 */
function getNudgeForBucketState(bucket) {
    const nudges = {
        free: {
            [BUCKET_STATES.INACTIVE]: 'Free data sources bootstrap reach quickly. Set up automated collection to establish baseline coverage.',
            [BUCKET_STATES.BUILDING]: 'Free data collection is underway. Establish a weekly refresh cadence to maintain decay signals.',
            [BUCKET_STATES.ACTIVE]: 'Free sources are active. Supplement with higher-intent buckets to improve conversion signal.',
        },
        responsive: {
            [BUCKET_STATES.INACTIVE]: 'Responsive data is the highest-value asset. Start capturing engagement signals from every outreach cycle.',
            [BUCKET_STATES.BUILDING]: 'Responsive capture is in progress. Increase outreach velocity to accelerate signal generation.',
            [BUCKET_STATES.ACTIVE]: 'Responsive contacts are flowing. Audit engagement velocity and ensure all cycles are captured.',
        },
        paid: {
            [BUCKET_STATES.INACTIVE]: 'Paid data provides immediate volume for cold starts. Budget $500-2000 for vendor testing this month.',
            [BUCKET_STATES.BUILDING]: 'Paid vendor relationship initiated. Monitor bounce rate and sender reputation weekly.',
            [BUCKET_STATES.ACTIVE]: 'Paid sources active. Measure ROI per purchase and plan refresh cycles 60 days out.',
        },
        partner: {
            [BUCKET_STATES.INACTIVE]: 'Partner channels unlock contacts with relational context. Identify co-marketing or integration partners.',
            [BUCKET_STATES.BUILDING]: 'Partner program launching. Build systematic data-share agreements to scale quality contact flow.',
            [BUCKET_STATES.ACTIVE]: 'Partner channels active. Expand to 2-3 additional partners to increase diversity.',
        },
        referred: {
            [BUCKET_STATES.INACTIVE]: 'Referrals convert fastest and carry highest trust. Build a referral program into your GTM this quarter.',
            [BUCKET_STATES.BUILDING]: 'Referral program is starting. Create systematic incentive structure for steady referral flow.',
            [BUCKET_STATES.ACTIVE]: 'Referral contacts are flowing. Amplify referral mechanics to scale quality intake.',
        },
    };

    return esc(nudges[bucket.type]?.[bucket.state] || 'Monitor this bucket for quality and velocity signals.');
}

/**
 * Get action button label based on bucket state
 */
function getActionButtonLabel(bucket) {
    const labels = {
        [BUCKET_STATES.INACTIVE]: `Activate ${bucket.type}`,
        [BUCKET_STATES.BUILDING]: `Accelerate ${bucket.type}`,
        [BUCKET_STATES.ACTIVE]: `Monitor ${bucket.type}`,
    };
    return labels[bucket.state] || 'View details';
}

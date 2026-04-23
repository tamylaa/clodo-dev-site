/**
 * Data formatting utilities
 */

import { t } from '../../../i18n/index.mjs';

export function formatCTR(val) {
  if (!val || val === 0) {
    return '0%';
  }
  if (val < 0.1) {
    return '< 0.1%';
  }
  if (val < 1) {
    return val.toFixed(2) + '%';
  }
  return val.toFixed(1) + '%';
}

export function formatTrendArrow(trafficTrend) {
  if (trafficTrend === 'increasing' || trafficTrend === 'slightly_increasing') {
    return '↑';
  }
  if (trafficTrend === 'decreasing' || trafficTrend === 'slightly_decreasing') {
    return '↓';
  }
  return '→';
}

export function formatTrendWord(trafficTrend) {
  if (trafficTrend === 'increasing') {
    return 'Growing';
  }
  if (trafficTrend === 'slightly_increasing') {
    return 'Slightly Growing';
  }
  if (trafficTrend === 'slightly_decreasing') {
    return 'Slightly Declining';
  }
  if (trafficTrend === 'decreasing') {
    return 'Declining';
  }
  if (trafficTrend === 'no_baseline') {
    return 'New';
  }
  if (trafficTrend === 'insufficient_data') {
    return 'Insufficient Data';
  }
  return 'Stable';
}

export function formatTrendColor(trafficTrend) {
  if (trafficTrend === 'increasing') {
    return 'var(--success)';
  }
  if (trafficTrend === 'slightly_increasing') {
    return 'var(--success)';
  }
  if (trafficTrend === 'slightly_decreasing') {
    return 'var(--sev-medium)';
  }
  if (trafficTrend === 'decreasing') {
    return 'var(--sev-critical)';
  }
  return 'var(--text-tertiary)';
}

export function formatHealthExplain(score) {
  if (score >= 80) {
    return 'People searching for what you offer are finding you and clicking through — keep reinforcing what works.';
  } else if (score >= 65) {
    return 'Searchers can find you, but some are choosing competitors instead. A few targeted fixes will convert attention to action.';
  } else if (score >= 50) {
    return "You're visible but not compelling enough — people see you in results but aren't choosing you. The priorities below target that gap.";
  } else if (score >= 35) {
    return "Many people looking for what you offer can't find you yet. Start with the top priority — it's the biggest lever.";
  }
  return "People are searching for exactly what you offer, but they're finding your competitors instead. Fixing these gaps will change that.";
}

export function formatGreeting(hour) {
  let key;
  if (hour < 12) {
    key = 'pulse.greeting.morning';
  } else if (hour < 17) {
    key = 'pulse.greeting.afternoon';
  } else {
    key = 'pulse.greeting.evening';
  }
  const translated = t(key);
  if (translated && translated !== key) {
    return translated;
  }
  // Fallback if i18n key is missing
  if (hour < 12) {
    return 'Good morning';
  }
  if (hour < 17) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

export function formatDynamicGreeting(hour, kpis, ranked, periodKPIs, meta) {
  const timeGreeting = formatGreeting(hour);

  // Phase D2: read period-over-period deltas directly from periodKPIs
  // (flat `impressionsDelta` / `ctrDelta` fields). This replaces the previous
  // `wowDeltas.{metric}.delta` path now that WoW is deprecated in favor of
  // the canonical timeContext/periodKPIs surface.
  if (periodKPIs) {
    const significantChanges = [];

    if (
      periodKPIs.impressionsDelta != null &&
      Number.isFinite(periodKPIs.impressionsDelta) &&
      Math.abs(periodKPIs.impressionsDelta) >= 20
    ) {
      significantChanges.push({
        type: 'impressions',
        delta: periodKPIs.impressionsDelta,
        direction: periodKPIs.impressionsDelta > 0 ? 'up' : 'down',
      });
    }

    if (
      periodKPIs.ctrDelta != null &&
      Number.isFinite(periodKPIs.ctrDelta) &&
      Math.abs(periodKPIs.ctrDelta) >= 15
    ) {
      significantChanges.push({
        type: 'CTR',
        delta: periodKPIs.ctrDelta,
        direction: periodKPIs.ctrDelta > 0 ? 'up' : 'down',
      });
    }

    if (significantChanges.length > 0) {
      const topChange = significantChanges[0];
      const deltaStr = Math.abs(topChange.delta).toFixed(0);
      const metric = topChange.type;
      const direction = topChange.direction;

      if (metric === 'impressions') {
        return `${timeGreeting}. Impressions ${direction === 'up' ? 'jumped' : 'dropped'} ${deltaStr}% this period — here's what changed.`;
      } else {
        return `${timeGreeting}. Your CTR ${direction === 'up' ? 'improved' : 'dropped'} ${deltaStr}% this period — let's build on that.`;
      }
    }
  }

  // Check for position changes
  if (kpis.positionDelta && Math.abs(kpis.positionDelta) >= 2) {
    const direction = kpis.positionDelta > 0 ? 'slipped' : 'climbed';
    const deltaStr = Math.abs(kpis.positionDelta).toFixed(1);
    return `${timeGreeting}. You ${direction} ${deltaStr} positions in search results — time to respond.`;
  }

  // Check for tasks in progress
  const activeTasks = ranked.filter(
    (r) => r.status === 'in_progress' || r.status === 'active'
  ).length;
  if (activeTasks > 0) {
    return `${timeGreeting}. You have ${activeTasks} task${activeTasks > 1 ? 's' : ''} in progress — let's keep the momentum.`;
  }

  // Check for newly surfaced critical issues
  const criticalIssues = ranked.filter(
    (r) => r.severity === 'critical' && r.status === 'generated'
  ).length;
  if (criticalIssues > 0) {
    return `${timeGreeting}. ${criticalIssues} critical issue${criticalIssues > 1 ? 's emerged' : ' emerged'} overnight — let's address it.`;
  }

  // Check for significant missed opportunities
  const missedClicks = (kpis.impressions || 0) * 0.02 - (kpis.clicks || 0); // Rough estimate of missed clicks
  if (missedClicks > 50) {
    return `${timeGreeting}. You're missing ${Math.round(missedClicks)} potential clicks — here's how to capture them.`;
  }

  // Default: steady state
  return `${timeGreeting}. Steady week — here's where to focus.`;
}

export function getAllIntentCounts(intentDist) {
  return {
    transactional:
      typeof intentDist.transactional === 'number'
        ? intentDist.transactional
        : intentDist.transactional?.count || 0,
    commercial:
      typeof intentDist.commercial === 'number'
        ? intentDist.commercial
        : intentDist.commercial?.count || 0,
    informational:
      typeof intentDist.informational === 'number'
        ? intentDist.informational
        : intentDist.informational?.count || 0,
  };
}

export function formatJourneyStrength(bottomFunnel, topFunnel) {
  return bottomFunnel > topFunnel
    ? 'conversion'
    : topFunnel > bottomFunnel * 2
      ? 'awareness'
      : 'balanced';
}

export function formatJourneyNarrative(journeyStrength) {
  if (journeyStrength === 'conversion') {
    return "Your visibility is strongest where users are ready to act — you're capturing high-intent searchers.";
  } else if (journeyStrength === 'awareness') {
    return 'Most of your visibility is at the awareness stage — users are learning, not yet ready to act. Build content that moves them toward a decision.';
  }
  return 'You have balanced visibility across the user journey — from discovery to decision.';
}

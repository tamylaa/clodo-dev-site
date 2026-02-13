/**
 * Data formatting utilities
 */

export function formatCTR(val) {
  if (!val || val === 0) return '0%';
  if (val < 0.1) return '< 0.1%';
  if (val < 1) return val.toFixed(2) + '%';
  return val.toFixed(1) + '%';
}

export function formatTrendArrow(trafficTrend) {
  return trafficTrend === 'increasing' ? '↑' : trafficTrend === 'decreasing' ? '↓' : '→';
}

export function formatTrendWord(trafficTrend) {
  return trafficTrend === 'increasing' ? 'Growing' : trafficTrend === 'decreasing' ? 'Declining' : 'Stable';
}

export function formatTrendColor(trafficTrend) {
  return trafficTrend === 'increasing'
    ? 'var(--success)'
    : trafficTrend === 'decreasing'
    ? 'var(--sev-critical)'
    : 'var(--text-tertiary)';
}

export function formatHealthExplain(score) {
  if (score >= 80) {
    return 'People searching for what you offer are finding you and clicking through — keep reinforcing what works.';
  } else if (score >= 65) {
    return 'Searchers can find you, but some are choosing competitors instead. A few targeted fixes will convert attention to action.';
  } else if (score >= 50) {
    return 'You\'re visible but not compelling enough — people see you in results but aren\'t choosing you. The priorities below target that gap.';
  } else if (score >= 35) {
    return 'Many people looking for what you offer can\'t find you yet. Start with the top priority — it\'s the biggest lever.';
  }
  return 'People are searching for exactly what you offer, but they\'re finding your competitors instead. Fixing these gaps will change that.';
}

export function formatGreeting(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatDynamicGreeting(hour, kpis, ranked, wowDeltas, meta) {
  const timeGreeting = formatGreeting(hour);
  
  // Check for significant KPI changes (week over week)
  if (wowDeltas) {
    const significantChanges = [];
    
    if (Math.abs(wowDeltas.impressions.delta) >= 20) {
      significantChanges.push({
        type: 'impressions',
        delta: wowDeltas.impressions.delta,
        direction: wowDeltas.impressions.delta > 0 ? 'up' : 'down'
      });
    }
    
    if (Math.abs(wowDeltas.ctr.delta) >= 15) {
      significantChanges.push({
        type: 'CTR',
        delta: wowDeltas.ctr.delta,
        direction: wowDeltas.ctr.delta > 0 ? 'up' : 'down'
      });
    }
    
    if (significantChanges.length > 0) {
      const topChange = significantChanges[0];
      const deltaStr = Math.abs(topChange.delta).toFixed(0);
      const metric = topChange.type;
      const direction = topChange.direction;
      
      if (metric === 'impressions') {
        return `${timeGreeting}. Impressions ${direction === 'up' ? 'jumped' : 'dropped'} ${deltaStr}% this week — here's what changed.`;
      } else {
        return `${timeGreeting}. Your CTR ${direction === 'up' ? 'improved' : 'dropped'} ${deltaStr}% this week — let's build on that.`;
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
  const activeTasks = ranked.filter(r => r.status === 'in_progress' || r.status === 'active').length;
  if (activeTasks > 0) {
    return `${timeGreeting}. You have ${activeTasks} task${activeTasks > 1 ? 's' : ''} in progress — let's keep the momentum.`;
  }
  
  // Check for newly surfaced critical issues
  const criticalIssues = ranked.filter(r => r.severity === 'critical' && r.status === 'generated').length;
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
    transactional: typeof intentDist.transactional === 'number' ? intentDist.transactional : intentDist.transactional?.count || 0,
    commercial: typeof intentDist.commercial === 'number' ? intentDist.commercial : intentDist.commercial?.count || 0,
    informational: typeof intentDist.informational === 'number' ? intentDist.informational : intentDist.informational?.count || 0,
  };
}

export function formatJourneyStrength(bottomFunnel, topFunnel) {
  return bottomFunnel > topFunnel ? 'conversion' : topFunnel > bottomFunnel * 2 ? 'awareness' : 'balanced';
}

export function formatJourneyNarrative(journeyStrength) {
  if (journeyStrength === 'conversion') {
    return 'Your visibility is strongest where users are ready to act — you\'re capturing high-intent searchers.';
  } else if (journeyStrength === 'awareness') {
    return 'Most of your visibility is at the awareness stage — users are learning, not yet ready to act. Build content that moves them toward a decision.';
  }
  return 'You have balanced visibility across the user journey — from discovery to decision.';
}

export function formatWowDelta(d) {
  if (d == null) {
    return '<span class="wow-delta wow-new">New</span>';
  }
  return `<span class="wow-delta ${d >= 0 ? 'positive' : 'negative'}">${d >= 0 ? '+' : ''}${d.toFixed(1)}%</span>`;
}

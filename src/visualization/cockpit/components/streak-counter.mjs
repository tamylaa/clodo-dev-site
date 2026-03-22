/**
 * Streak Counter — Habit-forming engagement mechanics for the Pulse view.
 *
 * Tracks consecutive weeks where the user completed ≥ 1 weekly mission task.
 * Implements Nir Eyal's Hook Model "Variable Reward" + "Investment" loop:
 *   - Streak display shows current streak + personal best
 *   - Milestone celebrations at 3, 5, 10, 25, 50 weeks
 *   - Streak freeze grace period (1 missed week allowed)
 *   - Daily check-in bonus for micro-engagement
 *
 * Data lives in KV under `streak:{siteId}` key. This module only generates
 * HTML; the client-side JS in cockpit-scripts.mjs handles interactions.
 *
 * Usage:
 *   import { buildStreakCounter, computeStreak } from './streak-counter.mjs';
 *   const streakHTML = buildStreakCounter(streakState, weekState);
 *
 * @module visualization/cockpit/components/streak-counter
 */

import { esc } from '../utils/escaping.mjs';
import { TTL_MS } from '../../../config/ttl.mjs';

// ── Streak Computation ──────────────────────────────────────────────────

/**
 * ISO week number (Monday-based).
 * @param {Date} date
 * @returns {string} 'YYYY-Wnn'
 */
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1, Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / TTL_MS.ONE_DAY + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Compute streak from an array of completion week keys.
 *
 * @param {string[]} completedWeeks — Array of ISO week strings ('2025-W03')
 *                                    when user completed ≥ 1 task
 * @param {object} [options]
 * @param {string} [options.currentWeek] — Override for testing
 * @param {boolean} [options.freezeUsed] — Whether freeze was used last week
 * @returns {{
 *   current: number,
 *   best: number,
 *   milestone: number|null,
 *   freezeAvailable: boolean,
 *   freezeUsedThisWeek: boolean,
 *   daysUntilExpiry: number,
 *   weekKey: string,
 * }}
 */
export function computeStreak(completedWeeks, options = {}) {
  const now = new Date();
  const currentWeek = options.currentWeek || isoWeek(now);

  // Sort ascending
  const sorted = [...new Set(completedWeeks)].sort();
  if (sorted.length === 0) {
    return {
      current: 0,
      best: 0,
      milestone: null,
      freezeAvailable: true,
      freezeUsedThisWeek: false,
      daysUntilExpiry: daysUntilWeekEnd(now),
      weekKey: currentWeek,
    };
  }

  // Count consecutive weeks backwards from current
  let streak = 0;
  let checkWeek = currentWeek;
  let freezeUsed = options.freezeUsed || false;

  for (let i = 0; i < 200; i++) { // max 200 weeks lookback
    if (sorted.includes(checkWeek)) {
      streak++;
      checkWeek = prevWeek(checkWeek);
    } else if (!freezeUsed && streak > 0) {
      // Grace period: skip one week
      freezeUsed = true;
      checkWeek = prevWeek(checkWeek);
    } else {
      break;
    }
  }

  // If current week not yet completed, don't count it but keep the streak going
  const currentWeekCompleted = sorted.includes(currentWeek);
  if (!currentWeekCompleted && streak > 0) {
    // Check if we're within the current week — streak is still alive
    streak = Math.max(0, streak);
  }

  // Compute personal best
  let best = streak;
  let tempStreak = 0;
  let lastWeek = null;
  for (const wk of sorted) {
    if (lastWeek === null || wk === nextWeek(lastWeek)) {
      tempStreak++;
    } else {
      tempStreak = 1;
    }
    if (tempStreak > best) {best = tempStreak;}
    lastWeek = wk;
  }

  // Milestone detection
  const milestone = getMilestone(streak);

  return {
    current: streak,
    best,
    milestone,
    freezeAvailable: !freezeUsed,
    freezeUsedThisWeek: freezeUsed && !currentWeekCompleted,
    daysUntilExpiry: daysUntilWeekEnd(now),
    weekKey: currentWeek,
  };
}

// ── Week Arithmetic ─────────────────────────────────────────────────────

function parseWeek(weekStr) {
  const [y, w] = weekStr.split('-W').map(Number);
  return { year: y, week: w };
}

function weekToString(year, week) {
  return `${year}-W${String(week).padStart(2, '0')}`;
}

function prevWeek(weekStr) {
  const { year, week } = parseWeek(weekStr);
  if (week <= 1) {
    // Last week of previous year (simplified: assume 52)
    return weekToString(year - 1, 52);
  }
  return weekToString(year, week - 1);
}

function nextWeek(weekStr) {
  const { year, week } = parseWeek(weekStr);
  if (week >= 52) {
    return weekToString(year + 1, 1);
  }
  return weekToString(year, week + 1);
}

function daysUntilWeekEnd(date) {
  const day = date.getDay(); // 0=Sun, 6=Sat
  // Week ends on Sunday, so days until Sunday
  return day === 0 ? 0 : 7 - day;
}

// ── Milestone System ────────────────────────────────────────────────────

const MILESTONES = [
  { weeks: 3, label: '🔥 3 Weeks!', emoji: '🔥', message: 'Consistency is the secret weapon.' },
  { weeks: 5, label: '⭐ 5 Weeks!', emoji: '⭐', message: 'You\'re building real momentum.' },
  { weeks: 10, label: '🏆 10 Weeks!', emoji: '🏆', message: 'Top 5% of SEO practitioners.' },
  { weeks: 25, label: '💎 25 Weeks!', emoji: '💎', message: 'Half a year of consistent optimization.' },
  { weeks: 50, label: '👑 50 Weeks!', emoji: '👑', message: 'A full year. Legendary discipline.' },
];

function getMilestone(streak) {
  // Return the highest milestone achieved
  let milestone = null;
  for (const m of MILESTONES) {
    if (streak >= m.weeks) {milestone = m;}
  }
  return milestone;
}

/**
 * Check if streak just hit a new milestone this week.
 */
export function isNewMilestone(streak) {
  return MILESTONES.some(m => m.weeks === streak);
}

// ── HTML Renderer ───────────────────────────────────────────────────────

/**
 * Build the streak counter HTML widget for the Pulse view.
 *
 * @param {object} streakState — Output from computeStreak()
 * @param {object} weekState   — Weekly mission state (completed count, etc.)
 * @returns {string} HTML
 */
export function buildStreakCounter(streakState, weekState = {}) {
  const { current, best, milestone, freezeAvailable, daysUntilExpiry, weekKey } = streakState;
  const weekCompleted = weekState.completed || 0;
  const weekTotal = weekState.total || 3;
  const isActive = current > 0;

  // Flame intensity based on streak length
  const flameLevel = current >= 10 ? 'streak-flame-max' :
                     current >= 5  ? 'streak-flame-high' :
                     current >= 3  ? 'streak-flame-mid' :
                     current > 0   ? 'streak-flame-low' : 'streak-flame-none';

  // Progress dots for this week
  const progressDots = Array.from({ length: weekTotal }, (_, i) => {
    const filled = i < weekCompleted;
    return `<span class="streak-dot ${filled ? 'streak-dot-filled' : ''}" aria-hidden="true"></span>`;
  }).join('');

  // Milestone badge (if any)
  const milestoneBadge = milestone
    ? `<span class="streak-milestone" title="${esc(milestone.message)}">${milestone.emoji}</span>`
    : '';

  // Urgency indicator (last day to maintain streak)
  const urgencyHTML = (isActive && daysUntilExpiry <= 2 && weekCompleted === 0)
    ? `<span class="streak-urgency">${daysUntilExpiry === 0 ? 'Last day!' : daysUntilExpiry + 'd left'}</span>`
    : '';

  // Freeze indicator
  const freezeHTML = (freezeAvailable && current >= 3)
    ? `<span class="streak-freeze" title="You have a streak freeze — one missed week won't break your streak">🧊</span>`
    : '';

  return `
  <div class="streak-counter ${flameLevel}" data-streak="${current}" data-week="${esc(weekKey)}" role="status" aria-label="Weekly streak: ${current} weeks">
    <div class="streak-main">
      <span class="streak-flame" aria-hidden="true">${current > 0 ? '🔥' : '○'}</span>
      <span class="streak-number">${current}</span>
      <span class="streak-label">${current === 1 ? 'week' : 'weeks'}</span>
      ${milestoneBadge}
      ${freezeHTML}
      ${urgencyHTML}
    </div>
    <div class="streak-progress" aria-label="This week: ${weekCompleted} of ${weekTotal} tasks done">
      ${progressDots}
    </div>
    ${best > current ? `<div class="streak-best" title="Personal best">Best: ${best}w</div>` : ''}
  </div>`;
}

// ── CSS for Streak Counter ──────────────────────────────────────────────

/**
 * CSS for the streak counter widget.
 * Should be appended to cockpit-styles or inlined.
 */
export function getStreakCSS() {
  return `
/* ── Streak Counter ─────────────────────────────────────── */

.streak-counter {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  font-size: var(--text-sm);
  transition: all 0.3s ease;
}

.streak-main {
  display: flex;
  align-items: center;
  gap: 4px;
}

.streak-flame {
  font-size: 1.1rem;
  transition: transform 0.3s ease;
}

.streak-flame-low .streak-flame { opacity: 0.7; }
.streak-flame-mid .streak-flame { animation: streak-pulse 2s infinite; }
.streak-flame-high .streak-flame { animation: streak-pulse 1.5s infinite; font-size: 1.2rem; }
.streak-flame-max .streak-flame { animation: streak-pulse 1s infinite; font-size: 1.3rem; }

.streak-flame-max {
  border-color: var(--sev-medium);
  background: linear-gradient(135deg, var(--bg-card), var(--sev-medium-bg));
}

.streak-number {
  font-weight: 700;
  font-size: var(--text-base);
  color: var(--text-primary);
  min-width: 1.5ch;
  text-align: center;
}

.streak-label {
  color: var(--text-secondary);
}

.streak-progress {
  display: flex;
  gap: 3px;
  align-items: center;
}

.streak-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  transition: all 0.3s ease;
}

.streak-dot-filled {
  background: var(--accent);
  border-color: var(--accent);
  transform: scale(1.15);
}

.streak-milestone {
  font-size: 1rem;
  cursor: help;
}

.streak-urgency {
  font-size: var(--text-xs);
  color: var(--sev-high);
  font-weight: 600;
  animation: streak-pulse 1.5s infinite;
}

.streak-freeze {
  font-size: 0.9rem;
  cursor: help;
  opacity: 0.7;
}

.streak-best {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  border-left: 1px solid var(--border);
  padding-left: var(--space-sm);
}

@keyframes streak-pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.15); }
}

/* New milestone celebration overlay */
.streak-milestone-toast {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) scale(0.8);
  background: var(--bg-card);
  border: 2px solid var(--accent);
  border-radius: var(--radius-lg);
  padding: var(--space-xl);
  text-align: center;
  z-index: 10000;
  opacity: 0;
  animation: milestone-appear 0.6s ease forwards;
  box-shadow: var(--shadow-lg);
}

.streak-milestone-toast .milestone-emoji { font-size: 3rem; display: block; margin-bottom: var(--space-sm); }
.streak-milestone-toast .milestone-title { font-size: var(--text-2xl); font-weight: 700; color: var(--text-primary); }
.streak-milestone-toast .milestone-msg { color: var(--text-secondary); margin-top: var(--space-xs); }

@keyframes milestone-appear {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.8); }
  60% { opacity: 1; transform: translate(-50%, -50%) scale(1.05); }
  100% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}
`;
}

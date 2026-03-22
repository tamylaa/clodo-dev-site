/**
 * Deadline Budget — Adaptive time budget management.
 *
 * Instead of hardcoded timeouts, operations receive a DeadlineBudget
 * that tracks remaining time and allows intelligent sub-allocation.
 *
 * Usage:
 *   const budget = new DeadlineBudget(60000); // 60s total
 *   const queryBudget = budget.allocate(0.8);  // 80% for queries
 *   if (budget.isExpired) { ... }
 *   const signal = budget.createSignal();      // AbortSignal that fires when expired
 *
 * @module utils/deadline
 */

export class DeadlineBudget {
  /**
   * @param {number} totalMs - Total wall-clock budget in milliseconds
   * @param {object} [options]
   * @param {number} [options.safetyMarginMs=2000] - Reserved margin before hard deadline
   * @param {number} [options.startTime] - Override start timestamp (for testing)
   */
  constructor(totalMs, { safetyMarginMs = 2000, startTime } = {}) {
    this.startTime = startTime ?? Date.now();
    this.totalMs = totalMs;
    this.safetyMarginMs = safetyMarginMs;
  }

  /** Milliseconds remaining (never negative). */
  get remainingMs() {
    return Math.max(0, this.totalMs - (Date.now() - this.startTime) - this.safetyMarginMs);
  }

  /** Elapsed milliseconds since budget start. */
  get elapsedMs() {
    return Date.now() - this.startTime;
  }

  /** True when effective remaining budget is zero. */
  get isExpired() {
    return this.remainingMs <= 0;
  }

  /**
   * Create an AbortSignal that fires when the budget expires.
   * Always returns a valid signal (immediately aborted if already expired).
   * @returns {AbortSignal}
   */
  createSignal() {
    const remaining = this.remainingMs;
    if (remaining <= 0) {return AbortSignal.abort(new Error('DeadlineBudget expired'));}
    return AbortSignal.timeout(remaining);
  }

  /**
   * Allocate a fraction of the remaining budget for a sub-operation.
   *
   * @param {number} [fraction=1.0]  - Fraction of remaining time (0..1)
   * @param {number} [minMs=3000]    - Minimum allocation even if budget is low
   * @returns {number} Allocated milliseconds
   */
  allocate(fraction = 1.0, minMs = 3000) {
    return Math.max(minMs, Math.floor(this.remainingMs * fraction));
  }

  /**
   * Create a child DeadlineBudget from a fraction of the remaining time.
   * Useful for passing budget downward through call stacks.
   *
   * @param {number} [fraction=1.0] - Fraction of remaining time
   * @param {number} [minMs=3000]   - Minimum child budget
   * @returns {DeadlineBudget}
   */
  child(fraction = 1.0, minMs = 3000) {
    const allocated = this.allocate(fraction, minMs);
    return new DeadlineBudget(allocated, { safetyMarginMs: 0 });
  }

  /**
   * Create a DeadlineBudget from a plain timeoutMs value (backward-compat).
   * @param {number|DeadlineBudget} timeoutOrBudget
   * @param {object} [options]
   * @returns {DeadlineBudget}
   */
  static from(timeoutOrBudget, options) {
    if (timeoutOrBudget instanceof DeadlineBudget) {return timeoutOrBudget;}
    return new DeadlineBudget(timeoutOrBudget ?? 120000, options);
  }

  /** Human-readable summary for logging. */
  toString() {
    return `DeadlineBudget(${this.remainingMs}ms remaining of ${this.totalMs}ms)`;
  }
}

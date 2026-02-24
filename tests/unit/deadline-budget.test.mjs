import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DeadlineBudget } from '../../src/utils/deadline.mjs';

describe('DeadlineBudget', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('reports remaining time correctly', () => {
    const now = Date.now();
    const budget = new DeadlineBudget(10000, { safetyMarginMs: 1000, startTime: now });
    // Remaining = 10000 - elapsed - 1000 margin
    const remaining = budget.remainingMs;
    expect(remaining).toBeLessThanOrEqual(9000);
    expect(remaining).toBeGreaterThan(8000); // within 1s of creation
  });

  it('never returns negative remaining', () => {
    const budget = new DeadlineBudget(100, { safetyMarginMs: 0, startTime: Date.now() - 200 });
    expect(budget.remainingMs).toBe(0);
    expect(budget.isExpired).toBe(true);
  });

  it('isExpired is false when budget remains', () => {
    const budget = new DeadlineBudget(60000, { safetyMarginMs: 0 });
    expect(budget.isExpired).toBe(false);
  });

  it('isExpired is true when time exhausted', () => {
    const budget = new DeadlineBudget(0, { safetyMarginMs: 0 });
    expect(budget.isExpired).toBe(true);
  });

  it('allocate returns fraction of remaining', () => {
    const budget = new DeadlineBudget(20000, { safetyMarginMs: 0 });
    const alloc = budget.allocate(0.5);
    // Should be roughly 10000 (half of ~20000 remaining)
    expect(alloc).toBeGreaterThan(9000);
    expect(alloc).toBeLessThanOrEqual(10000);
  });

  it('allocate respects minimum', () => {
    const budget = new DeadlineBudget(100, { safetyMarginMs: 0, startTime: Date.now() - 50 });
    const alloc = budget.allocate(0.5, 5000);
    expect(alloc).toBe(5000);
  });

  it('child creates a new sub-budget', () => {
    const parent = new DeadlineBudget(30000, { safetyMarginMs: 1000 });
    const child = parent.child(0.5);
    expect(child).toBeInstanceOf(DeadlineBudget);
    expect(child.totalMs).toBeLessThanOrEqual(15000);
    expect(child.totalMs).toBeGreaterThan(10000);
  });

  it('createSignal returns an AbortSignal', () => {
    const budget = new DeadlineBudget(30000, { safetyMarginMs: 0 });
    const signal = budget.createSignal();
    expect(signal).toBeDefined();
    expect(signal.aborted).toBe(false);
  });

  it('createSignal returns already-aborted signal when expired', () => {
    const budget = new DeadlineBudget(0, { safetyMarginMs: 0 });
    const signal = budget.createSignal();
    expect(signal.aborted).toBe(true);
  });

  it('from() wraps a raw number', () => {
    const budget = DeadlineBudget.from(5000);
    expect(budget).toBeInstanceOf(DeadlineBudget);
    expect(budget.totalMs).toBe(5000);
  });

  it('from() returns existing DeadlineBudget as-is', () => {
    const original = new DeadlineBudget(5000);
    const same = DeadlineBudget.from(original);
    expect(same).toBe(original);
  });

  it('from() defaults to 120s if null/undefined', () => {
    const budget = DeadlineBudget.from(null);
    expect(budget.totalMs).toBe(120000);
  });

  it('toString includes remaining', () => {
    const budget = new DeadlineBudget(10000);
    const str = budget.toString();
    expect(str).toContain('remaining');
    expect(str).toContain('10000ms');
  });

  it('elapsedMs tracks time since start', () => {
    const budget = new DeadlineBudget(60000, { startTime: Date.now() - 5000 });
    expect(budget.elapsedMs).toBeGreaterThanOrEqual(5000);
    expect(budget.elapsedMs).toBeLessThan(6000);
  });
});

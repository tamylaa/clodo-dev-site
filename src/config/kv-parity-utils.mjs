/**
 * KV Parity Utilities — Phase 2
 *
 * Compares values across two KV sources (e.g. old path vs SafeKvWrite path)
 * to detect drift, verify migration correctness, and gate promotions.
 */

/**
 * Compare two read results for deep equality, ignoring provenance metadata fields.
 * Returns: { equal, diff?, leftValue, rightValue }
 */
export function compareReadResults(left, right) {
  if (!left.ok && !right.ok) {
    return { equal: true, leftValue: null, rightValue: null };
  }
  if (!left.ok || !right.ok) {
    return {
      equal: false,
      diff: `presence mismatch: left.ok=${left.ok}, right.ok=${right.ok}`,
      leftValue: left.value ?? null,
      rightValue: right.value ?? null,
    };
  }

  const PROVENANCE_FIELDS = new Set([
    '_schemaVersion', '_writtenAt', '_writtenBy', '_source', '_sourceTier',
  ]);

  const strip = obj => {
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return obj;
    return Object.fromEntries(
      Object.entries(obj).filter(([k]) => !PROVENANCE_FIELDS.has(k)),
    );
  };

  const l = strip(left.value);
  const r = strip(right.value);

  const ls = JSON.stringify(l, null, 0);
  const rs = JSON.stringify(r, null, 0);
  const equal = ls === rs;

  return {
    equal,
    diff: equal ? undefined : `values differ:\n  left:  ${ls}\n  right: ${rs}`,
    leftValue: l,
    rightValue: r,
  };
}

/**
 * Gate outcome — decides whether migration promotion should proceed.
 *
 * @param {object} comparison - result of compareReadResults
 * @param {object} opts
 * @param {number} [opts.mismatches] - total accumulated mismatches so far
 * @param {number} [opts.threshold=5] - max allowed mismatches before blocking
 * @returns {{ allow: boolean, reason: string }}
 */
export function evaluateParityGate(comparison, opts = {}) {
  const { mismatches = 0, threshold = 5 } = opts;
  if (comparison.equal) {
    return { allow: true, reason: 'parity confirmed' };
  }
  if (mismatches < threshold) {
    return { allow: true, reason: `mismatch logged (${mismatches + 1}/${threshold})` };
  }
  return {
    allow: false,
    reason: `parity gate blocked: ${mismatches + 1} mismatches exceed threshold ${threshold}`,
  };
}

/**
 * Run a batch parity check across multiple read pairs.
 * @param {Array<{ key, leftResult, rightResult }>} pairs
 * @returns {{ passRate, mismatches, failures }}
 */
export function batchParityCheck(pairs) {
  const failures = [];
  for (const { key, leftResult, rightResult } of pairs) {
    const cmp = compareReadResults(leftResult, rightResult);
    if (!cmp.equal) {
      failures.push({ key, diff: cmp.diff });
    }
  }
  return {
    passRate: pairs.length === 0 ? 1 : (pairs.length - failures.length) / pairs.length,
    mismatches: failures.length,
    failures,
  };
}

export default { compareReadResults, evaluateParityGate, batchParityCheck };

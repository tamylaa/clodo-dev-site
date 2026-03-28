const STRICT_THRESHOLDS = {
  AI_ANALYSIS: {
    p95_latency_ms: 3000,
    p99_latency_ms: 8000,
    error_rate: 0.01,
    min_rps: 10,
  },
  CREDIT_CONSUME: {
    p95_latency_ms: 200,
    p99_latency_ms: 500,
    error_rate: 0.001,
    double_spend_rate: 0,
  },
  AUTH: {
    p95_latency_ms: 100,
    error_rate: 0.001,
  },
  WEBHOOK: {
    p95_latency_ms: 500,
    error_rate: 0.001,
  },
};

const SMOKE_THRESHOLDS = {
  AI_ANALYSIS: {
    p95_latency_ms: 4000,
    p99_latency_ms: 10000,
    error_rate: 0.02,
    min_rps: 1,
  },
  CREDIT_CONSUME: {
    p95_latency_ms: 1500,
    p99_latency_ms: 2500,
    error_rate: 0.02,
    double_spend_rate: 0,
  },
  AUTH: {
    p95_latency_ms: 3000,
    error_rate: 0.02,
  },
  WEBHOOK: {
    p95_latency_ms: 800,
    error_rate: 0.01,
  },
};

const profile = (typeof __ENV !== 'undefined' && __ENV.K6_PROFILE
  ? String(__ENV.K6_PROFILE).toLowerCase()
  : 'strict');

export const THRESHOLDS = profile === 'smoke' ? SMOKE_THRESHOLDS : STRICT_THRESHOLDS;

export function toK6Thresholds({
  latencyMetric,
  errorMetric,
  p95,
  p99,
  errorRate,
  extra = {},
}) {
  const result = {
    [latencyMetric]: [`p(95)<${p95}`],
    [errorMetric]: [`rate<${errorRate}`],
    ...extra,
  };

  if (typeof p99 === 'number') {
    result[latencyMetric].push(`p(99)<${p99}`);
  }

  return result;
}

export const THRESHOLDS = {
  AI_ANALYSIS: {
    p95_latency_ms: 3000,
    p99_latency_ms: 8000,
    error_rate: 0.01,
    min_rps: 10,
  },
  CREDIT_CONSUME: {
    p95_latency_ms: 200,
    p99_latency_ms: 500,
    error_rate: 0,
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

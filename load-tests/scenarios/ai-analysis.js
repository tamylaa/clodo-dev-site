import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

import { THRESHOLDS, toK6Thresholds } from '../config/thresholds.js';

const aiLatency = new Trend('ai_analysis_latency', true);
const aiErrors = new Rate('ai_analysis_errors');

const BASE_URL = __ENV.TARGET_URL || 'https://staging.your-domain.workers.dev';
const AI_PATH = __ENV.AI_PATH || '/api/v1/ai/chat';
const API_KEY = __ENV.TEST_API_KEY || '';
const PROFILE = (__ENV.K6_PROFILE || 'strict').toLowerCase();

const AI_RAMP_TARGET = Number(__ENV.AI_RAMP_TARGET || (PROFILE === 'smoke' ? 5 : 50));
const AI_RAMP_UP = __ENV.AI_RAMP_UP || (PROFILE === 'smoke' ? '20s' : '2m');
const AI_HOLD = __ENV.AI_HOLD || (PROFILE === 'smoke' ? '40s' : '5m');
const AI_RAMP_DOWN = __ENV.AI_RAMP_DOWN || (PROFILE === 'smoke' ? '20s' : '1m');

const AI_SPIKE_ENABLED = (__ENV.AI_SPIKE_ENABLED || (PROFILE === 'smoke' ? 'false' : 'true')).toLowerCase() === 'true';
const AI_SPIKE_START = __ENV.AI_SPIKE_START || (PROFILE === 'smoke' ? '90s' : '9m');
const AI_SPIKE_TARGET = Number(__ENV.AI_SPIKE_TARGET || (PROFILE === 'smoke' ? 10 : 200));
const AI_SPIKE_UP = __ENV.AI_SPIKE_UP || (PROFILE === 'smoke' ? '10s' : '30s');
const AI_SPIKE_HOLD = __ENV.AI_SPIKE_HOLD || (PROFILE === 'smoke' ? '20s' : '1m');
const AI_SPIKE_DOWN = __ENV.AI_SPIKE_DOWN || (PROFILE === 'smoke' ? '10s' : '30s');

function buildHeaders() {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (API_KEY) {
    headers.Authorization = `Bearer ${API_KEY}`;
  }

  return headers;
}

function safeJson(response) {
  try {
    return response.json();
  } catch {
    return null;
  }
}

export const options = {
  scenarios: {
    ramp_load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: AI_RAMP_UP, target: AI_RAMP_TARGET },
        { duration: AI_HOLD, target: AI_RAMP_TARGET },
        { duration: AI_RAMP_DOWN, target: 0 },
      ],
      gracefulRampDown: '30s',
    },
    ...(AI_SPIKE_ENABLED
      ? {
        spike: {
          executor: 'ramping-vus',
          startTime: AI_SPIKE_START,
          startVUs: 0,
          stages: [
            { duration: AI_SPIKE_UP, target: AI_SPIKE_TARGET },
            { duration: AI_SPIKE_HOLD, target: AI_SPIKE_TARGET },
            { duration: AI_SPIKE_DOWN, target: 0 },
          ],
          gracefulRampDown: '15s',
        },
      }
      : {}),
  },
  thresholds: {
    ...toK6Thresholds({
      latencyMetric: 'ai_analysis_latency',
      errorMetric: 'ai_analysis_errors',
      p95: THRESHOLDS.AI_ANALYSIS.p95_latency_ms,
      p99: THRESHOLDS.AI_ANALYSIS.p99_latency_ms,
      errorRate: THRESHOLDS.AI_ANALYSIS.error_rate,
    }),
    http_reqs: [`rate>${THRESHOLDS.AI_ANALYSIS.min_rps}`],
  },
};

export default function () {
  const payload = JSON.stringify({
    message: 'Summarize the top SEO risks from current analytics.',
    context: {
      source: 'k6-ai-analysis',
      url: __ENV.TEST_SITE_URL || 'https://example.com',
    },
  });

  const response = http.post(`${BASE_URL}${AI_PATH}`, payload, {
    headers: buildHeaders(),
    timeout: '10s',
  });

  aiLatency.add(response.timings.duration);
  aiErrors.add(response.status >= 400);

  const body = safeJson(response);

  check(response, {
    'status is 200 or 202': (r) => r.status === 200 || r.status === 202,
    'response has envelope': () => body === null || typeof body.ok === 'boolean',
    'request id available when meta exists': () => body === null || !body.meta || typeof body.meta.requestId === 'string',
  });

  sleep(1);
}

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

import { THRESHOLDS, toK6Thresholds } from '../config/thresholds.js';

const creditLatency = new Trend('credit_consume_latency', true);
const creditHardErrors = new Rate('credit_hard_errors');
const creditDoubleSpend = new Rate('credit_double_spend');

const BASE_URL = __ENV.TARGET_URL || 'https://staging.your-domain.workers.dev';
const API_KEY = __ENV.TEST_API_KEY || '';

const CREDIT_SEED_PATH = __ENV.CREDIT_SEED_PATH || '/api/v1/test/credits/seed';
const CREDIT_CONSUME_PATH = __ENV.CREDIT_CONSUME_PATH || '/api/v1/ai/chat';
const CREDIT_BALANCE_PATH = __ENV.CREDIT_BALANCE_PATH || '/api/v1/billing/status';

function authHeaders() {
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

function isInsufficientCredits(responseBody) {
  const message = String(
    responseBody?.error ||
      responseBody?.message ||
      responseBody?.data?.reason ||
      responseBody?.meta?.code ||
      ''
  ).toLowerCase();

  return message.includes('insufficient');
}

export const options = {
  scenarios: {
    concurrent_debits: {
      executor: 'shared-iterations',
      vus: Number(__ENV.CREDIT_VUS || 100),
      iterations: Number(__ENV.CREDIT_ITERATIONS || 100),
      maxDuration: __ENV.CREDIT_MAX_DURATION || '30s',
    },
  },
  thresholds: {
    ...toK6Thresholds({
      latencyMetric: 'credit_consume_latency',
      errorMetric: 'credit_hard_errors',
      p95: THRESHOLDS.CREDIT_CONSUME.p95_latency_ms,
      p99: THRESHOLDS.CREDIT_CONSUME.p99_latency_ms,
      errorRate: THRESHOLDS.CREDIT_CONSUME.error_rate,
    }),
    credit_double_spend: [`rate==${THRESHOLDS.CREDIT_CONSUME.double_spend_rate}`],
  },
};

export function setup() {
  const userEmail = __ENV.CREDIT_TEST_USER || `k6-credit-${Date.now()}@example.com`;
  const seedCredits = Number(__ENV.CREDIT_SEED_AMOUNT || 50);

  if (CREDIT_SEED_PATH && CREDIT_SEED_PATH.toLowerCase() !== 'none') {
    const seedResponse = http.post(
      `${BASE_URL}${CREDIT_SEED_PATH}`,
      JSON.stringify({ userEmail, credits: seedCredits }),
      { headers: authHeaders(), timeout: '10s' }
    );

    check(seedResponse, {
      'seed endpoint accepted request': (r) => r.status >= 200 && r.status < 300,
    });
  }

  return {
    userEmail,
    seedCredits,
  };
}

export default function (data) {
  const payload = JSON.stringify({
    message: 'Run quick AI task for credit concurrency test.',
    userEmail: data.userEmail,
    amount: 1,
    requestId: `k6-${__VU}-${__ITER}`,
  });

  const response = http.post(`${BASE_URL}${CREDIT_CONSUME_PATH}`, payload, {
    headers: authHeaders(),
    timeout: '10s',
  });

  creditLatency.add(response.timings.duration);

  const body = safeJson(response);
  const insufficient = isInsufficientCredits(body);
  const businessExpected = response.status === 200 || response.status === 202 || insufficient;

  creditHardErrors.add(!businessExpected);

  const balance = body?.data?.balance;
  if (typeof balance === 'number' && balance < 0) {
    creditDoubleSpend.add(true);
  } else {
    creditDoubleSpend.add(false);
  }

  check(response, {
    'only success or insufficient-credit responses': () => businessExpected,
    'balance never negative when provided': () => typeof balance !== 'number' || balance >= 0,
  });

  sleep(Number(__ENV.CREDIT_SLEEP_SECONDS || 0));
}

export function teardown(data) {
  if (!CREDIT_BALANCE_PATH || CREDIT_BALANCE_PATH.toLowerCase() === 'none') {
    return;
  }

  const response = http.get(
    `${BASE_URL}${CREDIT_BALANCE_PATH}?userEmail=${encodeURIComponent(data.userEmail)}`,
    { headers: authHeaders(), timeout: '10s' }
  );

  const body = safeJson(response);
  const balance = body?.data?.credits ?? body?.data?.balance;

  check(response, {
    'balance lookup request succeeded': (r) => r.status >= 200 && r.status < 300,
    'final balance non-negative': () => typeof balance !== 'number' || balance >= 0,
  });
}

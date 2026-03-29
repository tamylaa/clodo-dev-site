import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

import { THRESHOLDS, toK6Thresholds } from '../config/thresholds.js';

const authLatency = new Trend('auth_rotation_latency', true);
const authErrors = new Rate('auth_rotation_errors');

const BASE_URL = __ENV.TARGET_URL || 'https://staging.your-domain.workers.dev';
// Use a lightweight authenticated probe by default so rotation SLO reflects
// auth path performance, not full cockpit data hydration cost.
const PROBE_PATH = __ENV.AUTH_PROBE_PATH || '/api/v1/auth/keys/current';
const ROTATE_PATH = __ENV.AUTH_ROTATE_PATH || '/api/v1/auth/keys/rotate';

const INITIAL_API_KEY = __ENV.TEST_API_KEY || '';
const AUTH_VUS = Number(__ENV.AUTH_VUS || 1);

// Module state is per-VU in k6, so this safely carries each VU's latest key.
const currentVuKeys = {};

function getCurrentVuKey() {
  const vu = String(__VU || 0);
  if (!currentVuKeys[vu]) {
    currentVuKeys[vu] = INITIAL_API_KEY;
  }
  return currentVuKeys[vu];
}

function setCurrentVuKey(key) {
  const vu = String(__VU || 0);
  currentVuKeys[vu] = key;
}

function headers(apiKey) {
  const value = apiKey || '';
  return {
    Authorization: `Bearer ${value}`,
    'Content-Type': 'application/json',
  };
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
    auth_rotation: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '1m', target: AUTH_VUS },
        { duration: '3m', target: AUTH_VUS },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    ...toK6Thresholds({
      latencyMetric: 'auth_rotation_latency',
      errorMetric: 'auth_rotation_errors',
      p95: THRESHOLDS.AUTH.p95_latency_ms,
      errorRate: THRESHOLDS.AUTH.error_rate,
    }),
  },
};

export default function () {
  const oldKey = getCurrentVuKey();

  if (!oldKey) {
    authErrors.add(true);
    check(null, {
      'pre-rotation auth works': () => false,
      'rotation returns new key': () => false,
      'new key can authenticate': () => false,
      'old key is rejected': () => false,
    });
    sleep(Number(__ENV.AUTH_SLEEP_SECONDS || 0.2));
    return;
  }

  const before = http.get(`${BASE_URL}${PROBE_PATH}`, {
    headers: headers(oldKey),
    timeout: '10s',
  });
  authLatency.add(before.timings.duration);

  const beforeOk = before.status >= 200 && before.status < 300;

  const rotateResponse = http.post(
    `${BASE_URL}${ROTATE_PATH}`,
    JSON.stringify({ label: `k6-rotation-${__VU}` }),
    {
      headers: headers(oldKey),
      timeout: '10s',
    }
  );
  authLatency.add(rotateResponse.timings.duration);

  const rotateBody = safeJson(rotateResponse);
  const newKey = rotateBody?.key;
  const rotateOk = rotateResponse.status >= 200 && rotateResponse.status < 300 && typeof newKey === 'string' && newKey.length > 10;

  let withNewKeyOk = false;
  let oldKeyRejected = false;

  if (rotateOk) {
    setCurrentVuKey(newKey);

    const withNew = http.get(`${BASE_URL}${PROBE_PATH}`, {
      headers: headers(newKey),
      timeout: '10s',
    });
    authLatency.add(withNew.timings.duration);
    withNewKeyOk = withNew.status >= 200 && withNew.status < 300;

    const withOld = http.get(`${BASE_URL}${PROBE_PATH}`, {
      headers: headers(oldKey),
      timeout: '10s',
    });
    authLatency.add(withOld.timings.duration);
    oldKeyRejected = withOld.status === 401 || withOld.status === 403;
  }

  const success = beforeOk && rotateOk && withNewKeyOk && oldKeyRejected;
  authErrors.add(!success);

  check(rotateResponse, {
    'pre-rotation auth works': () => beforeOk,
    'rotation returns new key': () => rotateOk,
    'new key can authenticate': () => withNewKeyOk,
    'old key is rejected': () => oldKeyRejected,
  });

  sleep(Number(__ENV.AUTH_SLEEP_SECONDS || 0.2));
}

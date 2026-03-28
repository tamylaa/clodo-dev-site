import http from 'k6/http';
import { check, sleep } from 'k6';
import crypto from 'k6/crypto';
import { Rate, Trend } from 'k6/metrics';

import { THRESHOLDS, toK6Thresholds } from '../config/thresholds.js';

const webhookLatency = new Trend('webhook_ingestion_latency', true);
const webhookErrors = new Rate('webhook_ingestion_errors');

const BASE_URL = __ENV.TARGET_URL || 'https://staging.your-domain.workers.dev';
const WEBHOOK_PATH = __ENV.WEBHOOK_PATH || '/webhooks/shopify';
const SHOPIFY_SECRET = __ENV.SHOPIFY_WEBHOOK_SECRET || '';
const SHOP_DOMAIN = __ENV.TEST_SHOP_DOMAIN || 'k6-test-shop.myshopify.com';
const PROFILE = (__ENV.K6_PROFILE || 'strict').toLowerCase();

const DEFAULT_TOPICS = [
  'products/update',
  'app/uninstalled',
  'customers/redact',
  'shop/redact',
  'customers/data_request',
];

const SMOKE_TOPICS = [
  'customers/redact',
  'shop/redact',
  'customers/data_request',
];

function parseTopics(value) {
  if (!value) {
    return [];
  }

  return String(value)
    .split(',')
    .map((topic) => topic.trim())
    .filter(Boolean);
}

const TOPICS = (() => {
  const fromEnv = parseTopics(__ENV.WEBHOOK_TOPICS);
  if (fromEnv.length > 0) {
    return fromEnv;
  }
  return PROFILE === 'smoke' ? SMOKE_TOPICS : DEFAULT_TOPICS;
})();

function buildPayload(topic) {
  const now = Date.now();

  if (topic === 'app/uninstalled') {
    return JSON.stringify({ id: now, domain: SHOP_DOMAIN });
  }

  if (topic === 'products/update') {
    return JSON.stringify({
      id: now,
      title: `k6-product-${__VU}-${__ITER}`,
      handle: `k6-product-${__VU}-${__ITER}`,
    });
  }

  return JSON.stringify({
    shop_domain: SHOP_DOMAIN,
    customer: { id: now },
  });
}

function buildHeaders(topic, payload) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Shopify-Topic': topic,
    'X-Shopify-Shop-Domain': SHOP_DOMAIN,
    'X-Shopify-Webhook-Id': `k6-${topic.replace('/', '-')}-${__VU}-${__ITER}-${Date.now()}`,
  };

  if (SHOPIFY_SECRET) {
    headers['X-Shopify-Hmac-Sha256'] = crypto.hmac('sha256', SHOPIFY_SECRET, payload, 'base64');
  }

  return headers;
}

export const options = {
  scenarios: {
    webhook_burst: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: Number(__ENV.WEBHOOK_BURST_VUS || 100) },
        { duration: '60s', target: Number(__ENV.WEBHOOK_BURST_VUS || 100) },
        { duration: '20s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    ...toK6Thresholds({
      latencyMetric: 'webhook_ingestion_latency',
      errorMetric: 'webhook_ingestion_errors',
      p95: THRESHOLDS.WEBHOOK.p95_latency_ms,
      errorRate: THRESHOLDS.WEBHOOK.error_rate,
    }),
  },
};

export default function () {
  const topic = TOPICS[__ITER % TOPICS.length];
  const payload = buildPayload(topic);

  const response = http.post(`${BASE_URL}${WEBHOOK_PATH}`, payload, {
    headers: buildHeaders(topic, payload),
    timeout: '10s',
  });

  webhookLatency.add(response.timings.duration);

  const ok = response.status >= 200 && response.status < 300;
  webhookErrors.add(!ok);

  check(response, {
    'webhook accepted': () => ok,
  });

  sleep(Number(__ENV.WEBHOOK_SLEEP_SECONDS || 0.05));
}

/**
 * Test fixtures for Shopify app tests.
 */

export const TEST_SHOP = 'test-store.myshopify.com';
export const TEST_API_KEY = 'test-api-key-12345';
export const TEST_API_SECRET = 'test-api-secret-67890';
export const TEST_ACCESS_TOKEN = 'shpat_test_access_token_abc123';
export const TEST_APP_URL = 'https://shopify-seo.test.dev';

/**
 * Create a mock env object with KV and R2 stubs.
 */
export function createMockEnv(overrides = {}) {
  return {
    SHOPIFY_API_KEY: TEST_API_KEY,
    SHOPIFY_API_SECRET: TEST_API_SECRET,
    APP_URL: TEST_APP_URL,
    SHOPIFY_API_VERSION: '2024-01',
    KV_SESSIONS: createMockKV(),
    KV_SHOP_DATA: createMockKV(),
    R2_ANALYTICS: createMockR2(),
    ANALYTICS_ENGINE: createMockServiceBinding(),
    ...overrides,
  };
}

/**
 * In-memory KV namespace mock.
 */
export function createMockKV() {
  const store = new Map();

  return {
    async get(key, options) {
      const entry = store.get(key);
      if (!entry) return null;
      // Check TTL
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async put(key, value, options = {}) {
      const entry = { value };
      if (options.expirationTtl) {
        entry.expiresAt = Date.now() + options.expirationTtl * 1000;
      }
      store.set(key, entry);
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix, limit } = {}) {
      const keys = [];
      for (const [key] of store) {
        if (!prefix || key.startsWith(prefix)) {
          keys.push({ name: key });
          if (limit && keys.length >= limit) break;
        }
      }
      return { keys };
    },
    // Test helper
    _store: store,
    _clear() { store.clear(); },
  };
}

/**
 * In-memory R2 bucket mock.
 */
export function createMockR2() {
  const objects = new Map();

  return {
    async put(key, value) {
      objects.set(key, { key, body: value, uploaded: new Date() });
    },
    async get(key) {
      const obj = objects.get(key);
      if (!obj) return null;
      return {
        key: obj.key,
        body: obj.body,
        async text() { return typeof obj.body === 'string' ? obj.body : JSON.stringify(obj.body); },
        async json() { return typeof obj.body === 'string' ? JSON.parse(obj.body) : obj.body; },
      };
    },
    async delete(key) {
      objects.delete(key);
    },
    async list({ prefix, limit } = {}) {
      const result = [];
      for (const [key, obj] of objects) {
        if (!prefix || key.startsWith(prefix)) {
          result.push({ key: obj.key });
          if (limit && result.length >= limit) break;
        }
      }
      return { objects: result };
    },
    _objects: objects,
  };
}

/**
 * Mock service binding.
 * @param {object} [responseOverride] — optional { status, body } to return
 */
export function createMockServiceBinding(responseOverride = null) {
  const calls = [];
  return {
    async fetch(urlOrRequest, init) {
      const url = typeof urlOrRequest === 'string' ? urlOrRequest : urlOrRequest.url;
      const method = init?.method || (typeof urlOrRequest === 'object' ? urlOrRequest.method : 'GET');
      let reqBody = null;
      if (init?.body) {
        try { reqBody = JSON.parse(init.body); } catch { reqBody = init.body; }
      } else if (typeof urlOrRequest === 'object' && urlOrRequest.body) {
        try { reqBody = await urlOrRequest.clone().json(); } catch { reqBody = null; }
      }
      calls.push({ url, method, body: reqBody });

      if (responseOverride) {
        return new Response(
          JSON.stringify(responseOverride.body || {}),
          { status: responseOverride.status || 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ mock: true, success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    _calls: calls,
  };
}

/**
 * Generate a valid test session token (JWT HS256).
 */
export async function generateTestSessionToken(shop = TEST_SHOP, apiKey = TEST_API_KEY, apiSecret = TEST_API_SECRET) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `https://${shop}/admin`,
    dest: `https://${shop}`,
    aud: apiKey,
    sub: '12345',
    exp: now + 3600,
    nbf: now - 10,
    iat: now,
    jti: 'test-jti-' + Math.random().toString(36).slice(2),
    sid: 'test-session-id',
  };

  const headerB64 = base64UrlEncode(JSON.stringify(header));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  const sigB64 = base64UrlEncodeBytes(new Uint8Array(sig));

  return `${headerB64}.${payloadB64}.${sigB64}`;
}

function base64UrlEncode(str) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeBytes(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Mock product data matching Shopify Admin API shape.
 */
export const MOCK_PRODUCTS = [
  {
    id: 1001,
    title: 'Premium Widget',
    handle: 'premium-widget',
    status: 'active',
    body_html: '<p>A premium widget for all your widgeting needs. High quality materials and excellent craftsmanship.</p>',
    metafields_global_title_tag: 'Premium Widget - Best Quality | TestStore',
    metafields_global_description_tag: 'Shop our premium widget made from high quality materials. Free shipping on orders over $50.',
    images: [
      { id: 1, src: 'https://cdn.shopify.com/1.jpg', alt: 'Premium widget front view' },
      { id: 2, src: 'https://cdn.shopify.com/2.jpg', alt: '' },
    ],
    updated_at: '2025-01-15T10:00:00Z',
  },
  {
    id: 1002,
    title: 'Basic Gadget',
    handle: 'basic-gadget',
    status: 'active',
    body_html: '<p>A basic gadget.</p>',
    metafields_global_title_tag: '',
    metafields_global_description_tag: '',
    images: [
      { id: 3, src: 'https://cdn.shopify.com/3.jpg', alt: '' },
    ],
    updated_at: '2025-01-14T10:00:00Z',
  },
  {
    id: 1003,
    title: 'Super Doohickey',
    handle: 'super-doohickey',
    status: 'active',
    body_html: '<p>The super doohickey is an advanced tool for professionals. Designed with ergonomics in mind.</p>',
    metafields_global_title_tag: 'Super Doohickey - Professional Tool',
    metafields_global_description_tag: 'Professional-grade doohickey built for experts. Ergonomic design with lifetime warranty.',
    images: [
      { id: 4, src: 'https://cdn.shopify.com/4.jpg', alt: 'Super doohickey in action' },
    ],
    updated_at: '2025-01-13T10:00:00Z',
  },
];

/**
 * Mock webhook payload for products/update.
 */
export const MOCK_PRODUCT_WEBHOOK_PAYLOAD = {
  id: 1001,
  title: 'Premium Widget (Updated)',
  handle: 'premium-widget',
  body_html: '<p>Updated description</p>',
  admin_graphql_api_id: 'gid://shopify/Product/1001',
  updated_at: '2025-01-16T10:00:00Z',
};

/**
 * Compute a valid HMAC for testing webhook and OAuth verification.
 */
export async function computeTestHmac(secret, data, format = 'hex') {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));

  if (format === 'base64') {
    return btoa(String.fromCharCode(...new Uint8Array(sig)));
  }
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Test setup for shopify-app Worker tests.
 */
import { vi } from 'vitest';

// Provide global crypto for tests (Node 18+ has crypto.subtle)
if (typeof globalThis.crypto === 'undefined') {
  const { webcrypto } = await import('crypto');
  globalThis.crypto = webcrypto;
}

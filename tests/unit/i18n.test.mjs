import { describe, it, expect, beforeEach } from 'vitest';
import {
  registerLocale,
  hasLocale,
  getRegisteredLocales,
  createTranslator,
  interpolate,
  detectLocale,
} from '../../src/i18n/i18n.mjs';

describe('i18n.mjs', () => {
  beforeEach(() => {
    // Register a test locale
    registerLocale('en', {
      'greeting': 'Hello, {name}!',
      'items': 'You have {count, plural, one {# item} other {# items}}.',
      'simple': 'No params here.',
      'nested.key': 'Nested value.',
    });
  });

  describe('registerLocale & hasLocale', () => {
    it('registers and detects a locale', () => {
      expect(hasLocale('en')).toBe(true);
    });

    it('normalizes locale code', () => {
      registerLocale('pt_BR', { 'hello': 'Olá' });
      expect(hasLocale('pt-br')).toBe(true);
    });

    it('merges new keys into existing locale', () => {
      registerLocale('en', { 'extra': 'Extra key' });
      const t = createTranslator('en');
      expect(t('extra')).toBe('Extra key');
      expect(t('greeting', { name: 'X' })).toBe('Hello, X!'); // Original still there
    });
  });

  describe('getRegisteredLocales', () => {
    it('returns list of registered locales', () => {
      const locales = getRegisteredLocales();
      expect(locales).toContain('en');
    });
  });

  describe('createTranslator', () => {
    it('translates simple keys', () => {
      const t = createTranslator('en');
      expect(t('simple')).toBe('No params here.');
    });

    it('interpolates variables', () => {
      const t = createTranslator('en');
      expect(t('greeting', { name: 'Alice' })).toBe('Hello, Alice!');
    });

    it('returns key itself for unknown keys', () => {
      const t = createTranslator('en');
      expect(t('unknown.key')).toBe('unknown.key');
    });

    it('falls back to fallback locale', () => {
      registerLocale('es', { 'hola': '¡Hola!' });
      const t = createTranslator('es', 'en');
      // Key in 'en' but not in 'es'
      expect(t('simple')).toBe('No params here.');
      // Key in 'es'
      expect(t('hola')).toBe('¡Hola!');
    });

    it('t.has() checks key existence', () => {
      const t = createTranslator('en');
      expect(t.has('greeting')).toBe(true);
      expect(t.has('nonexistent')).toBe(false);
    });

    it('t.locale returns normalized locale', () => {
      const t = createTranslator('EN');
      expect(t.locale).toBe('en');
    });
  });

  describe('interpolate', () => {
    it('replaces simple variables', () => {
      expect(interpolate('Hello {name}!', { name: 'Bob' })).toBe('Hello Bob!');
    });

    it('handles missing variables by keeping placeholder', () => {
      expect(interpolate('{missing}', {})).toBe('{missing}');
    });

    it('handles plural — singular', () => {
      expect(interpolate('{count, plural, one {# item} other {# items}}', { count: 1 }))
        .toBe('1 item');
    });

    it('handles plural — plural', () => {
      expect(interpolate('{count, plural, one {# item} other {# items}}', { count: 5 }))
        .toBe('5 items');
    });

    it('handles zero as plural', () => {
      expect(interpolate('{count, plural, one {# item} other {# items}}', { count: 0 }))
        .toBe('0 items');
    });
  });

  describe('detectLocale', () => {
    it('returns default locale for no request', () => {
      expect(detectLocale(null)).toBe('en');
    });

    it('returns user preference when available', () => {
      registerLocale('es', { 'test': 'prueba' });
      expect(detectLocale(null, { userLocale: 'es' })).toBe('es');
    });

    it('detects from CF-IPCountry header', () => {
      registerLocale('es', { 'test': 'prueba' });
      const request = {
        cf: { country: 'ES' },
        headers: new Map(),
      };
      request.headers.get = (k) => null;
      expect(detectLocale(request)).toBe('es');
    });

    it('detects from Accept-Language header', () => {
      registerLocale('hi', { 'test': 'परीक्षण' });
      const request = {
        cf: {},
        headers: { get: (k) => k === 'Accept-Language' ? 'hi-IN,hi;q=0.9,en;q=0.8' : null },
      };
      expect(detectLocale(request)).toBe('hi');
    });

    it('returns default when locale not registered', () => {
      const request = {
        cf: { country: 'ZZ' },
        headers: { get: () => null },
      };
      expect(detectLocale(request)).toBe('en');
    });
  });
});

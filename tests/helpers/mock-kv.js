export function createMockKV() {
  const store = new Map();

  return {
    async get(key, type) {
      const v = store.get(key);
      if (v === undefined) return null;
      if (type === 'json') return JSON.parse(v);
      return v;
    },
    async put(key, value, opts) {
      // Ensure value is string
      const val = typeof value === 'string' ? value : JSON.stringify(value);
      store.set(key, val);
      return;
    },
    async delete(key) {
      store.delete(key);
      return;
    },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys };
    },
    // helper for tests
    __getStore() { return store; }
  };
}

import { AEO_DISCOVERY } from '../config/aeo-constants.mjs';

function normalizeOrigin(siteUrl) {
  if (!siteUrl) {
    return null;
  }
  const raw = String(siteUrl).trim();
  try {
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      return new URL(raw).origin;
    }
    if (raw.startsWith('sc-domain:')) {
      const host = raw.replace(/^sc-domain:/, '').replace(/\/$/, '');
      return `https://${host}`;
    }
    return new URL(`https://${raw}`).origin;
  } catch {
    return null;
  }
}

async function fetchStatus(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'text/plain,application/json,application/xml,text/xml,*/*',
      },
      signal: controller.signal,
    });
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText || '',
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      statusText: error?.name === 'AbortError' ? 'timeout' : error?.message || 'fetch-failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeDiscoveryArtifacts({ siteUrl, fetchImpl = fetch, timeoutMs } = {}) {
  const origin = normalizeOrigin(siteUrl);
  if (!origin) {
    return {
      origin: null,
      fetchedAt: new Date().toISOString(),
      robots: null,
      sitemap: null,
      llms: null,
      llmsFull: null,
      llmsIndex: null,
      ready: false,
      error: 'invalid-site-url',
    };
  }

  const effectiveTimeout = Number(timeoutMs) || AEO_DISCOVERY.requestTimeoutMs;
  const e = AEO_DISCOVERY.endpoints;

  const [robots, sitemap, llms, llmsFull, llmsIndex] = await Promise.all([
    fetchStatus(fetchImpl, `${origin}${e.robots}`, effectiveTimeout),
    fetchStatus(fetchImpl, `${origin}${e.sitemap}`, effectiveTimeout),
    fetchStatus(fetchImpl, `${origin}${e.llms}`, effectiveTimeout),
    fetchStatus(fetchImpl, `${origin}${e.llmsFull}`, effectiveTimeout),
    fetchStatus(fetchImpl, `${origin}${e.llmsIndex}`, effectiveTimeout),
  ]);

  return {
    origin,
    fetchedAt: new Date().toISOString(),
    robots,
    sitemap,
    llms,
    llmsFull,
    llmsIndex,
    ready: Boolean(robots?.ok && sitemap?.ok),
  };
}

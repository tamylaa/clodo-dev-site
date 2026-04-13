import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resilientFetch } from '../../src/utils/resilient-fetch.mjs';

describe('resilientFetch', () => {
  let fetchSpy;

  beforeEach(() => {
    vi.useRealTimers();
    fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns successful response on first try', async () => {
    fetchSpy.mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const resp = await resilientFetch('https://example.com', {}, { quiet: true });
    expect(resp.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('retries on retryable HTTP status', async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const resp = await resilientFetch('https://example.com', {}, {
      maxAttempts: 3, baseDelayMs: 10, quiet: true,
    });
    expect(resp.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('retries on 429 (rate limit)', async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const resp = await resilientFetch('https://example.com', {}, {
      maxAttempts: 2, baseDelayMs: 10, quiet: true,
    });
    expect(resp.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('does NOT retry on 4xx (non-retryable)', async () => {
    fetchSpy.mockResolvedValueOnce(new Response('not found', { status: 404 }));

    const resp = await resilientFetch('https://example.com', {}, {
      maxAttempts: 3, baseDelayMs: 10, quiet: true,
    });
    expect(resp.status).toBe(404);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('returns last failed response after exhausting attempts', async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(new Response('', { status: 503 }));

    const resp = await resilientFetch('https://example.com', {}, {
      maxAttempts: 2, baseDelayMs: 10, quiet: true,
    });
    expect(resp.status).toBe(503);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('retries on network errors', async () => {
    fetchSpy
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const resp = await resilientFetch('https://example.com', {}, {
      maxAttempts: 2, baseDelayMs: 10, quiet: true,
    });
    expect(resp.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('throws after exhausting retries on network errors', async () => {
    const err = new Error('connection refused');
    fetchSpy.mockRejectedValue(err);

    await expect(
      resilientFetch('https://example.com', {}, { maxAttempts: 2, baseDelayMs: 10, quiet: true })
    ).rejects.toThrow('connection refused');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('does NOT retry on AbortError', async () => {
    const abortError = new DOMException('The operation was aborted', 'AbortError');
    fetchSpy.mockRejectedValueOnce(abortError);

    await expect(
      resilientFetch('https://example.com', {}, { maxAttempts: 3, baseDelayMs: 10, quiet: true })
    ).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does NOT retry on TimeoutError', async () => {
    const timeoutError = new DOMException('The operation timed out', 'TimeoutError');
    fetchSpy.mockRejectedValueOnce(timeoutError);

    await expect(
      resilientFetch('https://example.com', {}, { maxAttempts: 3, baseDelayMs: 10, quiet: true })
    ).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('with maxAttempts=1 never retries', async () => {
    fetchSpy.mockResolvedValueOnce(new Response('', { status: 500 }));

    const resp = await resilientFetch('https://example.com', {}, {
      maxAttempts: 1, baseDelayMs: 10, quiet: true,
    });
    expect(resp.status).toBe(500);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('passes options through to underlying fetch', async () => {
    fetchSpy.mockResolvedValueOnce(new Response('ok'));

    await resilientFetch('https://example.com', {
      method: 'POST',
      headers: { 'X-Custom': 'value' },
      body: 'test',
    }, { quiet: true });

    expect(fetchSpy).toHaveBeenCalledWith('https://example.com', expect.objectContaining({
      method: 'POST',
      headers: { 'X-Custom': 'value' },
      body: 'test',
    }));
  });
});

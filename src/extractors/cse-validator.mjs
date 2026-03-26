/**
 * Google CSE Validator
 *
 * Provides country-safe SERP competitor validation via Google Custom Search.
 * Designed to be lightweight and fail-safe (non-blocking fallback to heuristic).
 */
import { EXTERNAL_URLS, CSE_CONFIG } from '../config/api-constants.mjs';

/**
 * Fetch Google CSE organic results for a query.
 * Returns an array of result objects.
 * Throws on network/API error.
 */
export async function fetchCseResults(query, env) {
    if (!query || !env?.GOOGLE_CSE_API_KEY || !env?.GOOGLE_CSE_ID) {
        throw new Error('CSE credentials missing');
    }

    const url = new URL(EXTERNAL_URLS.GOOGLE_CSE);
    url.searchParams.set('key', env.GOOGLE_CSE_API_KEY);
    url.searchParams.set('cx', env.GOOGLE_CSE_ID);
    url.searchParams.set('q', query);
    url.searchParams.set('num', String(CSE_CONFIG.RESULTS_LIMIT));

    const response = await fetch(url.toString());
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`Google CSE API error ${response.status}: ${body}`);
    }

    const data = await response.json();
    return (data.items || []).map(item => ({
        title: item.title || '',
        link: item.link || '',
        snippet: item.snippet || '',
        displayLink: item.displayLink || '',
        pagemap: item.pagemap || {},
        formattedUrl: item.formattedUrl || ''
    }));
}

/**
 * Determine whether Google CSE is available for this environment.
 */
export function canUseCse(env) {
    return Boolean(env?.GOOGLE_CSE_API_KEY && env?.GOOGLE_CSE_ID);
}

/**
 * Scoring Audit API: Endpoints for audit trail retrieval and drill-down
 */

import { getSessionUser } from '../workers/session.mjs';
import { globalAuditStore, FactorDrilldown } from '../scoring/audit/audit-trail.mjs';
import { loadUserDistributionSurfaceRegistry } from './distribution-surfaces-api.mjs';
import { createDiscoverabilityEngine } from '../scoring/templates/discoverability-templates.mjs';
import { getOutboundSummary } from '../outbound/outbound-funnel-query.mjs';
import { getOutcomeSummary } from '../database/recommendation-outcomes-store.mjs';
import { fetchTenantMarketingMetrics } from './user-cockpit-marketing-metrics.mjs';
import { getAttributionHealthSummary } from '../attribution/attribution-store.mjs';
import { extractOutreachChannels } from '../enrichment/contact-extractor.mjs';
import { isPrivateOrReserved } from '../shared/ssrf-guard.mjs';

const PRESENCE_PREFILL_CACHE_TTL_SECONDS = 6 * 60 * 60;
const PRESENCE_PREFILL_TIMEOUT_MS = 5000;
const PRESENCE_PREFILL_CACHE_VERSION = 'presence-prefill.v1';
const PRESENCE_PREFILL_MAX_PER_SURFACE = 4;
const PRESENCE_RECOMMENDED_OPTION_COUNT = 3;
const PRESENCE_PREFILL_MAX_SAME_DOMAIN_PER_SURFACE = 1;

const PRESENCE_SURFACE_REQUIREMENTS = Object.freeze([
    {
        id: 'information_presence',
        title: 'Core links',
        description: 'Show people who you are before they decide.',
        acceptedProof: 'Website URL, About page, official profile page, or press mention URL',
        actionHint: 'Add one URL that helps someone understand who you are and what you do.',
        proofOptions: [
            {
                label: 'Website homepage',
                example: 'https://yourdomain.com',
            },
            {
                label: 'About or company page',
                example: 'https://yourdomain.com/about',
            },
            {
                label: 'Blog or insights page',
                example: 'https://yourdomain.com/blog',
            },
            {
                label: 'Documentation portal',
                example: 'https://docs.yourdomain.com',
            },
            {
                label: 'Official profile page',
                example: 'https://www.linkedin.com/company/your-brand',
            },
            {
                label: 'Wikipedia page',
                example: 'https://en.wikipedia.org/wiki/Your_Brand',
            },
            {
                label: 'Press or media mention',
                example: 'https://news-site.com/your-brand-story',
            },
            {
                label: 'Podcast appearance',
                example: 'https://podcast-site.com/episodes/your-brand',
            },
            {
                label: 'GitHub organization',
                example: 'https://github.com/your-brand',
            },
            {
                label: 'Stack Overflow company/dev profile',
                example: 'https://stackoverflow.com/collectives/your-brand',
            },
        ],
        inputLabel: 'Proof URL for Information Presence',
        inputPlaceholder: 'https://yourdomain.com/about',
        saveLabel: 'Save',
    },
    {
        id: 'discovery_presence',
        title: 'Discovery links',
        description: 'Show where customers can discover you in search and directories.',
        acceptedProof: 'Google Business listing, Maps listing URL, or relevant directory page',
        actionHint: 'Add one URL that proves people can discover you while searching.',
        proofOptions: [
            {
                label: 'Google Business Profile',
                example: 'https://g.co/kgs/xxxxxx',
            },
            {
                label: 'Google Maps listing',
                example: 'https://maps.google.com/?cid=xxxxxxxx',
            },
            {
                label: 'Product Hunt page',
                example: 'https://www.producthunt.com/products/your-brand',
            },
            {
                label: 'App Store listing (iOS)',
                example: 'https://apps.apple.com/app/id123456789',
            },
            {
                label: 'Google Play listing',
                example: 'https://play.google.com/store/apps/details?id=com.your.brand',
            },
            {
                label: 'Directory listing (Clutch, G2, etc.)',
                example: 'https://www.g2.com/products/your-brand/reviews',
            },
            {
                label: 'Crunchbase profile',
                example: 'https://www.crunchbase.com/organization/your-brand',
            },
            {
                label: 'Knowledge panel / entity page',
                example: 'https://www.google.com/search?q=your+brand',
            },
        ],
        inputLabel: 'Proof URL for Discovery Presence',
        inputPlaceholder: 'https://maps.google.com/?cid=xxxxxxxx',
        saveLabel: 'Save',
    },
    {
        id: 'visual_content_presence',
        title: 'Visual content links',
        description: 'Show, demonstrate, and educate through visual content.',
        acceptedProof: 'A public profile or post URL on visual/content channels',
        actionHint: 'Add links where your audience can consume your content passively.',
        proofOptions: [
            {
                label: 'YouTube channel',
                example: 'https://www.youtube.com/@yourbrand',
            },
            {
                label: 'Instagram profile',
                example: 'https://www.instagram.com/yourbrand',
            },
            {
                label: 'TikTok profile',
                example: 'https://www.tiktok.com/@yourbrand',
            },
            {
                label: 'Pinterest profile/board',
                example: 'https://www.pinterest.com/yourbrand',
            },
            {
                label: 'Snapchat public profile',
                example: 'https://www.snapchat.com/add/yourbrand',
            },
        ],
        inputLabel: 'Proof URL for Visual and Content Presence',
        inputPlaceholder: 'https://www.youtube.com/@yourbrand',
        saveLabel: 'Save',
    },
    {
        id: 'conversational_presence',
        title: 'Conversation links',
        description: 'Two-way channels where people can talk with your team.',
        acceptedProof: 'A public profile, community, or discussion thread URL',
        actionHint: 'Add links where two-way conversation happens regularly.',
        proofOptions: [
            {
                label: 'LinkedIn company page',
                example: 'https://www.linkedin.com/company/your-brand',
            },
            {
                label: 'Twitter/X profile',
                example: 'https://x.com/yourbrand',
            },
            {
                label: 'Facebook page',
                example: 'https://www.facebook.com/yourbrand',
            },
            {
                label: 'Reddit community/profile',
                example: 'https://www.reddit.com/r/yourbrand',
            },
            {
                label: 'Discord invite/server',
                example: 'https://discord.gg/yourbrand',
            },
            {
                label: 'Telegram channel/group',
                example: 'https://t.me/yourbrand',
            },
        ],
        inputLabel: 'Proof URL for Conversational Presence',
        inputPlaceholder: 'https://x.com/yourbrand',
        saveLabel: 'Save',
    },
    {
        id: 'reputational_presence',
        title: 'Trust links',
        description: 'Third-party credibility and review signals.',
        acceptedProof: 'A public review/profile page URL',
        actionHint: 'Add links where external trust signals are visible.',
        proofOptions: [
            {
                label: 'Google Reviews page',
                example: 'https://g.page/r/xxxxxxxx/review',
            },
            {
                label: 'G2 profile',
                example: 'https://www.g2.com/products/your-brand/reviews',
            },
            {
                label: 'Trustpilot profile',
                example: 'https://www.trustpilot.com/review/yourdomain.com',
            },
            {
                label: 'Clutch profile',
                example: 'https://clutch.co/profile/your-brand',
            },
            {
                label: 'Glassdoor profile',
                example: 'https://www.glassdoor.com/Overview/Working-at-Your-Brand',
            },
        ],
        inputLabel: 'Proof URL for Reputational Presence',
        inputPlaceholder: 'https://www.trustpilot.com/review/yourdomain.com',
        saveLabel: 'Save',
    },
    {
        id: 'transactional_presence',
        title: 'Conversion links',
        description: 'Where people can buy, subscribe, or sign up.',
        acceptedProof: 'A live purchase/signup listing URL',
        actionHint: 'Add links where conversion intent can be executed directly.',
        proofOptions: [
            {
                label: 'Primary signup/pricing page',
                example: 'https://yourdomain.com/pricing',
            },
            {
                label: 'Shopify store/product',
                example: 'https://yourbrand.myshopify.com',
            },
            {
                label: 'Amazon listing/storefront',
                example: 'https://www.amazon.com/stores/yourbrand',
            },
            {
                label: 'Marketplace listing',
                example: 'https://marketplace.example.com/apps/your-brand',
            },
            {
                label: 'SaaS directory listing',
                example: 'https://www.capterra.com/p/123456/your-brand',
            },
            {
                label: 'Product Hunt launch page',
                example: 'https://www.producthunt.com/products/your-brand',
            },
        ],
        inputLabel: 'Proof URL for Transactional Presence',
        inputPlaceholder: 'https://yourdomain.com/pricing',
        saveLabel: 'Save',
    },
]);

// ── Response helpers ──────────────────────────────────────────────────────
function json(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

function badRequest(message, status = 400) {
    return json({ error: message }, status);
}

function unauthorized(message = 'Not authenticated') {
    return json({ error: message }, 401);
}

function extractPathParam(request, routePrefix) {
    const pathname = new URL(request.url).pathname;
    const marker = `${routePrefix}/`;
    if (!pathname.startsWith(marker)) {
        return '';
    }
    const raw = pathname.slice(marker.length).split('/')[0] || '';
    try {
        return decodeURIComponent(raw);
    } catch {
        return raw;
    }
}

function normalizeSiteUrl(rawValue) {
    const value = String(rawValue || '').trim();
    if (!value) {
        return null;
    }

    try {
        if (value.startsWith('sc-domain:')) {
            const host = value.slice('sc-domain:'.length).trim().replace(/\/+$/, '');
            if (!host) return null;
            return new URL(`https://${host}`).toString();
        }
        if (!/^https?:\/\//i.test(value)) {
            return new URL(`https://${value}`).toString();
        }
        return new URL(value).toString();
    } catch {
        return null;
    }
}

function normalizeProofUrl(rawValue) {
    const value = String(rawValue || '').trim();
    if (!value) {
        return null;
    }
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        parsed.hash = '';
        if (!parsed.pathname) {
            parsed.pathname = '/';
        }
        if (parsed.pathname !== '/') {
            parsed.pathname = parsed.pathname.replace(/\/+$/, '');
        }
        return parsed.toString();
    } catch {
        return null;
    }
}

function proofUrlKey(rawValue) {
    const normalized = normalizeProofUrl(rawValue);
    if (!normalized) {
        return String(rawValue || '').trim().toLowerCase();
    }
    try {
        const parsed = new URL(normalized);
        const path = parsed.pathname === '/' ? '/' : parsed.pathname.replace(/\/+$/, '');
        const host = normalizeHost(parsed.hostname);
        return `${parsed.protocol}//${host}${path}${parsed.search}`.toLowerCase();
    } catch {
        return normalized.toLowerCase();
    }
}

function classifySurfaceIdForUrl(rawValue) {
    const normalized = normalizeProofUrl(rawValue);
    if (!normalized) {
        return null;
    }

    let host = '';
    let pathname = '';
    try {
        const parsed = new URL(normalized);
        host = String(parsed.hostname || '').toLowerCase();
        pathname = String(parsed.pathname || '').toLowerCase();
    } catch {
        return null;
    }

    if (!host) {
        return null;
    }

    if (
        host.includes('youtube.com') ||
        host.includes('youtu.be') ||
        host.includes('instagram.com') ||
        host.includes('tiktok.com') ||
        host.includes('pinterest.com') ||
        host.includes('snapchat.com')
    ) {
        return 'visual_content_presence';
    }

    if (
        host.includes('x.com') ||
        host.includes('twitter.com') ||
        host.includes('linkedin.com') ||
        host.includes('facebook.com') ||
        host.includes('reddit.com') ||
        host.includes('discord.gg') ||
        host.includes('discord.com') ||
        host.includes('t.me') ||
        host.includes('telegram.me')
    ) {
        return 'conversational_presence';
    }

    if (
        host.includes('trustpilot.com') ||
        host.includes('g2.com') ||
        host.includes('clutch.co') ||
        host.includes('glassdoor.com') ||
        host.includes('capterra.com') ||
        host.includes('yelp.com') ||
        host.includes('g.page')
    ) {
        return 'reputational_presence';
    }

    if (
        host.includes('amazon.com') ||
        host.includes('appstore.com') ||
        host.includes('apps.apple.com') ||
        host.includes('play.google.com') ||
        host.includes('myshopify.com')
    ) {
        return 'transactional_presence';
    }

    if (
        host.includes('maps.google.') ||
        host.includes('google.com') ||
        host.includes('google.') ||
        host.includes('producthunt.com') ||
        host.includes('crunchbase.com')
    ) {
        if (pathname.includes('/maps') || pathname.includes('/search') || host.includes('maps.')) {
            return 'discovery_presence';
        }
        if (host.includes('producthunt.com') || host.includes('crunchbase.com')) {
            return 'discovery_presence';
        }
    }

    if (pathname.includes('/pricing') || pathname.includes('/signup') || pathname.includes('/checkout')) {
        return 'transactional_presence';
    }

    return 'information_presence';
}

function collectUrlStrings(input, collector, depth = 0) {
    if (depth > 4 || !input) {
        return;
    }

    if (typeof input === 'string') {
        const normalized = normalizeProofUrl(input);
        if (normalized) {
            collector(normalized);
        }
        return;
    }

    if (Array.isArray(input)) {
        for (const item of input) {
            collectUrlStrings(item, collector, depth + 1);
        }
        return;
    }

    if (typeof input === 'object') {
        for (const value of Object.values(input)) {
            collectUrlStrings(value, collector, depth + 1);
        }
    }
}

function extractLinksFromHtml(html, baseUrl) {
    const out = [];
    const hrefRe = /href\s*=\s*["']([^"']+)["']/gi;

    for (const match of String(html || '').matchAll(hrefRe)) {
        const rawHref = String(match?.[1] || '').trim();
        if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
            continue;
        }

        try {
            const parsed = new URL(rawHref, baseUrl);
            const normalized = normalizeProofUrl(parsed.toString());
            if (!normalized) continue;
            out.push(normalized);
        } catch {
            // Ignore malformed links.
        }
    }

    return out;
}

function normalizeHost(value) {
    return String(value || '').trim().toLowerCase().replace(/^www\./, '');
}

function isSameTenantDomain(hostname, tenantSiteUrl) {
    if (!hostname || !tenantSiteUrl) {
        return false;
    }

    try {
        const tenantHost = normalizeHost(new URL(tenantSiteUrl).hostname);
        const host = normalizeHost(hostname);
        if (!tenantHost || !host) return false;
        return host === tenantHost || host.endsWith(`.${tenantHost}`) || tenantHost.endsWith(`.${host}`);
    } catch {
        return false;
    }
}

function hostMatchesList(hostname, list = []) {
    const host = normalizeHost(hostname);
    return list.some((entry) => {
        const item = normalizeHost(entry);
        return Boolean(item) && (host === item || host.endsWith(`.${item}`) || host.includes(item));
    });
}

function getSuggestionDiversityMeta(rawUrl, tenantSiteUrl) {
    const normalizedUrl = normalizeProofUrl(rawUrl);
    if (!normalizedUrl) {
        return {
            hostKey: '',
            sameDomain: false,
            channelKey: '',
        };
    }

    try {
        const parsed = new URL(normalizedUrl);
        const hostKey = normalizeHost(parsed.hostname);
        const path = String(parsed.pathname || '/').toLowerCase();
        const sameDomain = isSameTenantDomain(hostKey, tenantSiteUrl);

        if (sameDomain) {
            return {
                hostKey,
                sameDomain,
                channelKey: 'owned-site',
            };
        }

        const full = `${hostKey}${path}`;
        let channelKey = `host:${hostKey}`;

        if (/linkedin\.com/.test(hostKey)) channelKey = 'linkedin';
        else if (/x\.com|twitter\.com/.test(hostKey)) channelKey = 'twitter';
        else if (/facebook\.com/.test(hostKey)) channelKey = 'facebook';
        else if (/reddit\.com/.test(hostKey)) channelKey = 'reddit';
        else if (/discord\./.test(hostKey)) channelKey = 'discord';
        else if (/t\.me|telegram\./.test(hostKey)) channelKey = 'telegram';
        else if (/youtube\.com|youtu\.be/.test(hostKey)) channelKey = 'youtube';
        else if (/instagram\.com/.test(hostKey)) channelKey = 'instagram';
        else if (/tiktok\.com/.test(hostKey)) channelKey = 'tiktok';
        else if (/pinterest\.com/.test(hostKey)) channelKey = 'pinterest';
        else if (/snapchat\.com/.test(hostKey)) channelKey = 'snapchat';
        else if (/github\.com/.test(hostKey)) channelKey = 'github';
        else if (/wikipedia\.org/.test(hostKey)) channelKey = 'wikipedia';
        else if (/producthunt\.com/.test(hostKey)) channelKey = 'producthunt';
        else if (/crunchbase\.com/.test(hostKey)) channelKey = 'crunchbase';
        else if (/g2\.com/.test(hostKey)) channelKey = 'g2';
        else if (/trustpilot\.com/.test(hostKey)) channelKey = 'trustpilot';
        else if (/clutch\.co/.test(hostKey)) channelKey = 'clutch';
        else if (/glassdoor\.com/.test(hostKey)) channelKey = 'glassdoor';
        else if (/amazon\.com/.test(hostKey)) channelKey = 'amazon';
        else if (/myshopify\.com/.test(hostKey)) channelKey = 'shopify';
        else if (/apps\.apple\.com|appstore\.com/.test(hostKey)) channelKey = 'app-store';
        else if (/play\.google\.com/.test(hostKey)) channelKey = 'google-play';
        else if (/maps\.google\.|google\.com\/(maps|search)/.test(full)) channelKey = 'google-search';

        return {
            hostKey,
            sameDomain,
            channelKey,
        };
    } catch {
        return {
            hostKey: '',
            sameDomain: false,
            channelKey: '',
        };
    }
}

function selectDiverseSuggestionsForSurface(surfaceId, suggestions = [], tenantSiteUrl = null, maxItems = PRESENCE_PREFILL_MAX_PER_SURFACE) {
    if (!Array.isArray(suggestions) || !suggestions.length) {
        return [];
    }

    const ranked = suggestions
        .map((item, index) => {
            const normalizedUrl = normalizeProofUrl(item?.url);
            if (!normalizedUrl) return null;
            return {
                url: normalizedUrl,
                source: String(item?.source || 'discovered'),
                label: String(item?.label || ''),
                relevanceScore: Number.isFinite(Number(item?.relevanceScore)) ? Number(item.relevanceScore) : 0,
                index: Number.isFinite(Number(item?.index)) ? Number(item.index) : index,
                diversity: getSuggestionDiversityMeta(normalizedUrl, tenantSiteUrl),
            };
        })
        .filter(Boolean)
        .sort((a, b) => {
            if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
            return a.index - b.index;
        });

    const selected = [];
    const seenHosts = new Set();
    const seenChannels = new Set();
    let sameDomainCount = 0;
    const maxSameDomain = PRESENCE_PREFILL_MAX_SAME_DOMAIN_PER_SURFACE;

    for (const candidate of ranked) {
        if (selected.length >= maxItems) break;
        const diversity = candidate.diversity || {};
        const hostKey = diversity.hostKey;
        if (!hostKey || seenHosts.has(hostKey)) continue;

        if (diversity.sameDomain) {
            if (sameDomainCount >= maxSameDomain) continue;
        } else if (diversity.channelKey && seenChannels.has(diversity.channelKey)) {
            continue;
        }

        seenHosts.add(hostKey);
        if (diversity.sameDomain) {
            sameDomainCount += 1;
        } else if (diversity.channelKey) {
            seenChannels.add(diversity.channelKey);
        }

        selected.push({
            url: candidate.url,
            source: candidate.source,
            label: candidate.label,
        });
    }

    if (!selected.length) {
        for (const candidate of ranked) {
            if (selected.length >= maxItems) break;
            const hostKey = candidate?.diversity?.hostKey;
            if (!hostKey || seenHosts.has(hostKey)) continue;
            seenHosts.add(hostKey);
            selected.push({
                url: candidate.url,
                source: candidate.source,
                label: candidate.label,
            });
        }
    }

    return selected;
}

function toNormalizedSuggestion(url, source, label = '') {
    const normalized = normalizeProofUrl(url);
    if (!normalized) {
        return null;
    }

    return {
        url: normalized,
        source: String(source || 'discovered'),
        label: String(label || ''),
        surfaceId: classifySurfaceIdForUrl(normalized) || 'information_presence',
    };
}

function scorePrefillSuggestion(surfaceId, suggestion, tenantSiteUrl) {
    const normalizedUrl = normalizeProofUrl(suggestion?.url);
    if (!normalizedUrl || !surfaceId) {
        return -999;
    }

    let score = 0;
    const source = String(suggestion?.source || 'discovered').toLowerCase();
    const sourceWeights = {
        enrichment: 80,
        website: 56,
        derived: 48,
        settings: 34,
        'platform-cache': 28,
        discovered: 26,
    };
    score += sourceWeights[source] || 24;

    const classifiedSurface = classifySurfaceIdForUrl(normalizedUrl) || 'information_presence';
    if (classifiedSurface === surfaceId) {
        score += 44;
    } else if (
        (classifiedSurface === 'information_presence' && surfaceId === 'transactional_presence') ||
        (classifiedSurface === 'transactional_presence' && surfaceId === 'information_presence')
    ) {
        score += 8;
    } else {
        score -= 16;
    }

    try {
        const parsed = new URL(normalizedUrl);
        const host = normalizeHost(parsed.hostname);
        const path = String(parsed.pathname || '/').toLowerCase();
        const full = `${host}${path}`;
        const sameDomain = isSameTenantDomain(host, tenantSiteUrl);
        const noisyPathPattern = /\/(wp-admin|admin|login|auth|oauth|api|callback|privacy|terms|cookie|legal|cdn-cgi|static|assets)(\/|$)/i;

        if (sameDomain && (
            surfaceId === 'discovery_presence' ||
            surfaceId === 'transactional_presence'
        )) {
            score += 18;
        }

        if (surfaceId === 'information_presence') {
            if (sameDomain && path === '/') {
                score += 12;
            } else if (sameDomain && /\/(about|company|team|story|mission|contact)(\/|$)/.test(path)) {
                score += 10;
            } else if (sameDomain && /\/(blog|news|insights|docs|documentation|help|support|press|media)(\/|$)/.test(path)) {
                score += 4;
            } else if (sameDomain) {
                const depth = path.split('/').filter(Boolean).length;
                score -= depth > 1 ? 18 : 8;
            } else if (hostMatchesList(host, [
                'linkedin.com',
                'github.com',
                'wikipedia.org',
                'stackoverflow.com',
                'medium.com',
                'substack.com',
                'producthunt.com',
                'crunchbase.com',
            ])) {
                score += 28;
            } else {
                score -= 12;
            }
        }

        if (surfaceId === 'discovery_presence' && /maps\.google\.|google\.com\/search|g2\.com|clutch\.co|capterra\.com|producthunt\.com|crunchbase\.com|apps\.apple\.com|play\.google\.com/.test(full)) {
            score += 24;
        }

        if (surfaceId === 'visual_content_presence' && /youtube\.com|youtu\.be|instagram\.com|tiktok\.com|pinterest\.com|snapchat\.com/.test(full)) {
            score += 24;
        }

        if (surfaceId === 'conversational_presence' && /x\.com|twitter\.com|linkedin\.com|facebook\.com|reddit\.com|discord\.|t\.me|telegram\./.test(full)) {
            score += 24;
        }

        if (surfaceId === 'reputational_presence' && /trustpilot\.com|g2\.com|clutch\.co|glassdoor\.com|yelp\.com|g\.page|google\.com\/(maps|search)|capterra\.com/.test(full)) {
            score += 24;
        }

        if (surfaceId === 'transactional_presence' && (
            /\/(pricing|plans|signup|register|subscribe|checkout|buy|shop|store|book|start)(\/|$)/.test(path) ||
            /amazon\.com|myshopify\.com|capterra\.com|producthunt\.com/.test(full)
        )) {
            score += 24;
        }

        if (noisyPathPattern.test(path)) {
            score -= 35;
        }
        if (parsed.search) {
            score -= 8;
        }
        if (/google\.com\/search\?/.test(normalizedUrl.toLowerCase()) && surfaceId !== 'discovery_presence') {
            score -= 24;
        }
    } catch {
        // Keep source/classification score only.
    }

    return score;
}

function extractSuggestionTokens(url, tenantSiteUrl) {
    const tokens = new Set();
    const normalized = normalizeProofUrl(url);
    if (!normalized) {
        return tokens;
    }

    try {
        const parsed = new URL(normalized);
        const host = normalizeHost(parsed.hostname);
        const path = String(parsed.pathname || '/').toLowerCase();
        const sameDomain = isSameTenantDomain(host, tenantSiteUrl);

        if (sameDomain && (path === '/' || path === '')) tokens.add('homepage');
        if (sameDomain && /\/(about|company|team|story|mission)(\/|$)/.test(path)) tokens.add('about');
        if (sameDomain && /\/(blog|news|insights|resources)(\/|$)/.test(path)) tokens.add('blog');
        if (sameDomain && /\/(docs|documentation|developers|help|support)(\/|$)/.test(path)) tokens.add('docs');
        if (sameDomain && /\/(pricing|plans|signup|register|subscribe|checkout|buy|shop|store)(\/|$)/.test(path)) tokens.add('pricing');

        if (/linkedin\.com/.test(host)) tokens.add('linkedin');
        if (/x\.com|twitter\.com/.test(host)) tokens.add('twitter');
        if (/facebook\.com/.test(host)) tokens.add('facebook');
        if (/reddit\.com/.test(host)) tokens.add('reddit');
        if (/discord\./.test(host)) tokens.add('discord');
        if (/t\.me|telegram\./.test(host)) tokens.add('telegram');
        if (/youtube\.com|youtu\.be/.test(host)) tokens.add('youtube');
        if (/instagram\.com/.test(host)) tokens.add('instagram');
        if (/tiktok\.com/.test(host)) tokens.add('tiktok');
        if (/pinterest\.com/.test(host)) tokens.add('pinterest');
        if (/snapchat\.com/.test(host)) tokens.add('snapchat');
        if (/github\.com/.test(host)) tokens.add('github');
        if (/wikipedia\.org/.test(host)) tokens.add('wikipedia');
        if (/producthunt\.com/.test(host)) tokens.add('producthunt');
        if (/crunchbase\.com/.test(host)) tokens.add('crunchbase');
        if (/maps\.google\.|google\.com\/(maps|search)/.test(`${host}${path}`)) tokens.add('google');
        if (/g2\.com/.test(host)) tokens.add('g2');
        if (/trustpilot\.com/.test(host)) tokens.add('trustpilot');
        if (/clutch\.co/.test(host)) tokens.add('clutch');
        if (/glassdoor\.com/.test(host)) tokens.add('glassdoor');
        if (/amazon\.com/.test(host)) tokens.add('amazon');
        if (/myshopify\.com/.test(host)) tokens.add('shopify');
        if (/apps\.apple\.com|appstore\.com/.test(host)) tokens.add('app-store');
        if (/play\.google\.com/.test(host)) tokens.add('google-play');
        if (/capterra\.com/.test(host)) tokens.add('saas-directory');
    } catch {
        // Ignore malformed URLs.
    }

    return tokens;
}

function scoreProofOptionFromTokens(optionLabel, tokens) {
    const label = String(optionLabel || '').toLowerCase();
    if (!label) return 0;
    let score = 0;

    const add = (token, pattern, weight = 24) => {
        if (tokens.has(token) && pattern.test(label)) {
            score += weight;
        }
    };

    add('homepage', /website homepage|website/i, 22);
    add('about', /about\s+or\s+company\s+page|about\b|company\s+page\b/i, 22);
    add('blog', /blog|insights|news/i, 20);
    add('docs', /documentation|docs/i, 20);
    add('pricing', /pricing|signup|conversion|shop|marketplace|store|buy/i, 22);
    add('linkedin', /linkedin/i, 24);
    add('twitter', /twitter|x profile/i, 24);
    add('facebook', /facebook/i, 24);
    add('reddit', /reddit/i, 24);
    add('discord', /discord/i, 24);
    add('telegram', /telegram/i, 24);
    add('youtube', /youtube/i, 24);
    add('instagram', /instagram/i, 24);
    add('tiktok', /tiktok/i, 24);
    add('pinterest', /pinterest/i, 24);
    add('snapchat', /snapchat/i, 24);
    add('github', /github/i, 22);
    add('wikipedia', /wikipedia/i, 22);
    add('producthunt', /product hunt/i, 22);
    add('crunchbase', /crunchbase/i, 22);
    add('google', /google business|google maps|knowledge panel|google reviews/i, 22);
    add('g2', /\bg2\b|directory|saas directory/i, 22);
    add('trustpilot', /trustpilot/i, 22);
    add('clutch', /clutch/i, 22);
    add('glassdoor', /glassdoor/i, 22);
    add('amazon', /amazon/i, 22);
    add('shopify', /shopify/i, 22);
    add('app-store', /app store|ios/i, 22);
    add('google-play', /google play|play listing/i, 22);
    add('saas-directory', /saas directory|capterra|directory/i, 20);

    return score;
}

function selectRecommendedProofOptions(proofOptions, prefillSuggestions, tenantSiteUrl) {
    const options = Array.isArray(proofOptions) ? proofOptions : [];
    if (!options.length) {
        return {
            recommended: [],
            additional: [],
        };
    }

    const tokens = new Set();
    for (const suggestion of Array.isArray(prefillSuggestions) ? prefillSuggestions : []) {
        for (const token of extractSuggestionTokens(suggestion?.url, tenantSiteUrl)) {
            tokens.add(token);
        }
    }

    const scored = options.map((option, index) => {
        const relevanceScore = scoreProofOptionFromTokens(option?.label, tokens);
        return {
            option,
            index,
            relevanceScore,
        };
    });

    const selectedIndexes = new Set();
    const recommended = [];

    scored
        .filter((item) => item.relevanceScore > 0)
        .sort((a, b) => {
            if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
            return a.index - b.index;
        })
        .slice(0, PRESENCE_RECOMMENDED_OPTION_COUNT)
        .forEach((item) => {
            selectedIndexes.add(item.index);
            recommended.push(item.option);
        });

    if (recommended.length < Math.min(PRESENCE_RECOMMENDED_OPTION_COUNT, options.length)) {
        for (let i = 0; i < options.length; i += 1) {
            if (selectedIndexes.has(i)) continue;
            selectedIndexes.add(i);
            recommended.push(options[i]);
            if (recommended.length >= Math.min(PRESENCE_RECOMMENDED_OPTION_COUNT, options.length)) {
                break;
            }
        }
    }

    const additional = options.filter((_option, index) => !selectedIndexes.has(index));
    return {
        recommended,
        additional,
    };
}

function buildDefaultPrefillSuggestions(siteUrl) {
    const normalizedSite = normalizeSiteUrl(siteUrl);
    if (!normalizedSite) {
        return [];
    }

    const out = [];
    const push = (url, source, label = '') => {
        const suggestion = toNormalizedSuggestion(url, source, label);
        if (!suggestion) return;
        out.push(suggestion);
    };

    try {
        const parsed = new URL(normalizedSite);
        const origin = parsed.origin;
        const domain = parsed.hostname.replace(/^www\./, '');

        push(origin, 'derived', 'Homepage');
        push(`${origin}/about`, 'derived', 'About page');
        push(`${origin}/pricing`, 'derived', 'Pricing page');
        push(`https://www.google.com/search?q=${encodeURIComponent(domain)}`, 'derived', 'Google brand search');
    } catch {
        // Ignore malformed base URLs.
    }

    return out;
}

async function fetchWebsiteLinksForPrefill(siteUrl) {
    const normalizedSite = normalizeSiteUrl(siteUrl);
    if (!normalizedSite) {
        return [];
    }

    try {
        const parsed = new URL(normalizedSite);
        if (isPrivateOrReserved(parsed.hostname)) {
            return [];
        }

        const response = await fetch(normalizedSite, {
            method: 'GET',
            redirect: 'follow',
            headers: {
                'User-Agent': 'VisibilityAnalytics-PresencePrefill/1.0 (+https://visibility.clodo.dev)',
                Accept: 'text/html,application/xhtml+xml,*/*',
            },
            signal: AbortSignal.timeout(PRESENCE_PREFILL_TIMEOUT_MS),
        });

        if (!response.ok) {
            return [];
        }

        const finalUrl = normalizeProofUrl(response.url || normalizedSite) || normalizedSite;
        const finalHost = new URL(finalUrl).hostname;
        if (isPrivateOrReserved(finalHost)) {
            return [];
        }

        const contentType = String(response.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
            return [];
        }

        const html = await response.text();
        const discovered = [];
        const seen = new Set();
        const push = (url, source, label = '') => {
            const suggestion = toNormalizedSuggestion(url, source, label);
            if (!suggestion) return;
            const key = proofUrlKey(suggestion.url);
            if (seen.has(key)) return;
            seen.add(key);
            discovered.push(suggestion);
        };

        push(finalUrl, 'website', 'Homepage');

        const finalParsed = new URL(finalUrl);
        const rootHost = normalizeHost(finalParsed.hostname);
        const internalPathHints = [
            /^\/$/i,
            /^\/(about|company|team|story|mission)(\/|$)/i,
            /^\/(blog|news|insights|resources)(\/|$)/i,
            /^\/(docs|documentation|developers|help|support)(\/|$)/i,
            /^\/(pricing|plans|signup|register|subscribe|checkout|buy|shop|store)(\/|$)/i,
            /^\/(contact|contact-us|about-us)(\/|$)/i,
        ];

        const links = extractLinksFromHtml(html, finalUrl);
        for (const link of links) {
            try {
                const parsedLink = new URL(link);
                if (normalizeHost(parsedLink.hostname) !== rootHost) continue;
                const path = String(parsedLink.pathname || '/');
                if (!internalPathHints.some((pattern) => pattern.test(path))) continue;
                push(parsedLink.toString(), 'website', 'Site page');
            } catch {
                // Ignore malformed links.
            }
        }

        try {
            const channels = await extractOutreachChannels(finalUrl, html);
            const handles = channels?.socialHandles || {};
            push(handles.linkedin, 'enrichment', 'LinkedIn profile');
            push(handles.twitter, 'enrichment', 'X profile');
            push(handles.facebook, 'enrichment', 'Facebook page');
            push(handles.github, 'enrichment', 'GitHub organization');
            push(handles.instagram, 'enrichment', 'Instagram profile');

            const contactForms = Array.isArray(channels?.contactForms) ? channels.contactForms : [];
            for (const form of contactForms) {
                const pageUrl = normalizeProofUrl(form?.pageUrl);
                if (!pageUrl) continue;
                push(pageUrl, 'enrichment', 'Contact page');
            }
        } catch {
            // Non-fatal: fallback to deterministic defaults + internal links.
        }

        return discovered;
    } catch {
        return [];
    }
}

async function loadUserSettingsUrls(env, tenantSiteId, userId) {
    if (!env?.KV_ANALYTICS || !tenantSiteId || !userId) {
        return [];
    }

    try {
        const raw = await env.KV_ANALYTICS.get(`user-settings:${tenantSiteId}:${userId}`, 'json');
        if (!raw || typeof raw !== 'object') {
            return [];
        }

        const urls = [];
        collectUrlStrings(raw, (url) => {
            urls.push(url);
        });

        return urls.map((url) => ({
            url,
            source: 'settings',
            surfaceId: classifySurfaceIdForUrl(url) || 'information_presence',
        }));
    } catch {
        return [];
    }
}

async function loadPlatformCacheUrls(env, tenantSiteId) {
    if (!env?.KV_ANALYTICS || !tenantSiteId) {
        return [];
    }

    const platformIds = ['shopify', 'vercel', 'netlify', 'cloudflare', 'bing', 'firebase'];
    const loaded = await Promise.all(
        platformIds.map(async (platformId) => {
            try {
                const payload = await env.KV_ANALYTICS.get(`cache:${tenantSiteId}:${platformId}`, 'json');
                if (!payload || typeof payload !== 'object') {
                    return [];
                }
                const urls = [];
                collectUrlStrings(payload, (url) => {
                    urls.push(url);
                });
                return urls.map((url) => ({
                    url,
                    source: 'platform-cache',
                    surfaceId: classifySurfaceIdForUrl(url) || 'information_presence',
                }));
            } catch {
                return [];
            }
        })
    );

    return loaded.flat();
}

function groupPrefillSuggestions(suggestions = [], existingProofUrls = [], tenantSiteUrl = null) {
    const existing = new Set((Array.isArray(existingProofUrls) ? existingProofUrls : []).map((url) => proofUrlKey(url)));
    const bySurface = {
        information_presence: [],
        discovery_presence: [],
        visual_content_presence: [],
        conversational_presence: [],
        reputational_presence: [],
        transactional_presence: [],
    };
    const seenBySurface = new Map(Object.keys(bySurface).map((id) => [id, new Set()]));

    for (let index = 0; index < suggestions.length; index += 1) {
        const item = suggestions[index];
        const normalizedUrl = normalizeProofUrl(item?.url);
        if (!normalizedUrl) continue;

        const surfaceId = DISTRIBUTION_SURFACE_REQUIREMENTS_IDS.has(item?.surfaceId)
            ? item.surfaceId
            : classifySurfaceIdForUrl(normalizedUrl) || 'information_presence';
        if (!bySurface[surfaceId]) continue;

        const key = proofUrlKey(normalizedUrl);
        if (existing.has(key)) continue;

        const seen = seenBySurface.get(surfaceId);
        if (seen.has(key)) continue;

        const candidate = {
            url: normalizedUrl,
            source: String(item?.source || 'discovered'),
            label: String(item?.label || ''),
        };
        const relevanceScore = scorePrefillSuggestion(surfaceId, candidate, tenantSiteUrl);
        if (relevanceScore < 52) continue;

        seen.add(key);
        bySurface[surfaceId].push({
            ...candidate,
            relevanceScore,
            index,
        });
    }

    for (const surfaceId of Object.keys(bySurface)) {
        bySurface[surfaceId] = selectDiverseSuggestionsForSurface(
            surfaceId,
            bySurface[surfaceId],
            tenantSiteUrl,
            PRESENCE_PREFILL_MAX_PER_SURFACE
        );
    }

    return bySurface;
}

const DISTRIBUTION_SURFACE_REQUIREMENTS_IDS = new Set(
    PRESENCE_SURFACE_REQUIREMENTS.map((requirement) => requirement.id)
);

async function loadPresencePrefillPayload(env, userId, tenant, registryEntries = []) {
    if (!env?.KV_ANALYTICS || !userId) {
        return { bySurface: {} };
    }

    const tenantSiteId = tenant?.siteId || env.SITE_ID || 'default';
    const cacheKey = `user:${userId}:${tenantSiteId}:${PRESENCE_PREFILL_CACHE_VERSION}`;
    const cached = await env.KV_ANALYTICS.get(cacheKey, 'json').catch(() => null);
    if (cached && typeof cached === 'object' && cached.bySurface && cached.version === PRESENCE_PREFILL_CACHE_VERSION) {
        return cached;
    }

    const tenantSiteUrl =
        normalizeSiteUrl(tenant?.getSiteUrl?.()) ||
        normalizeSiteUrl(tenant?.config?.siteUrl) ||
        normalizeSiteUrl(env.SITE_URL);

    const existingProofUrls = Array.isArray(registryEntries)
        ? registryEntries.flatMap((entry) => (Array.isArray(entry?.proofUrls) ? entry.proofUrls : []))
        : [];

    const [websiteSuggestions, settingsSuggestions, platformSuggestions] = await Promise.all([
        fetchWebsiteLinksForPrefill(tenantSiteUrl),
        loadUserSettingsUrls(env, tenantSiteId, userId),
        loadPlatformCacheUrls(env, tenantSiteId),
    ]);

    const defaultSuggestions = buildDefaultPrefillSuggestions(tenantSiteUrl);
    const bySurface = groupPrefillSuggestions(
        [...defaultSuggestions, ...websiteSuggestions, ...settingsSuggestions, ...platformSuggestions],
        existingProofUrls,
        tenantSiteUrl
    );

    const payload = {
        version: PRESENCE_PREFILL_CACHE_VERSION,
        generatedAt: new Date().toISOString(),
        siteUrl: tenantSiteUrl,
        bySurface,
    };

    await env.KV_ANALYTICS.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: PRESENCE_PREFILL_CACHE_TTL_SECONDS,
    }).catch(() => null);

    return payload;
}

function getLatestProofCheckTimestamp(proofChecks = []) {
    let latestMs = 0;
    for (const record of Array.isArray(proofChecks) ? proofChecks : []) {
        const checkedMs = Date.parse(record?.checkedAt || '');
        if (Number.isFinite(checkedMs) && checkedMs > latestMs) {
            latestMs = checkedMs;
        }
        const verifiedMs = Date.parse(record?.verifiedAt || '');
        if (Number.isFinite(verifiedMs) && verifiedMs > latestMs) {
            latestMs = verifiedMs;
        }
    }
    return latestMs > 0 ? new Date(latestMs).toISOString() : null;
}

function computeVerificationConfidenceWeight({
    status,
    apiConnectedCount,
    proofUrlCount,
    verifiedProofCount,
    pendingProofCount,
    failedProofCount,
    verifiedHostCount,
    uniqueHostCount,
}) {
    const apiCount = Math.max(0, Number(apiConnectedCount || 0));
    const submittedCount = Math.max(0, Number(proofUrlCount || 0));
    const verifiedCount = Math.max(0, Number(verifiedProofCount || 0));
    const pendingCount = Math.max(0, Number(pendingProofCount || 0));
    const failedCount = Math.max(0, Number(failedProofCount || 0));
    const hostVerified = Math.max(0, Number(verifiedHostCount || 0));
    const hostUnique = Math.max(0, Number(uniqueHostCount || 0));

    if (apiCount > 0) {
        return 1;
    }

    if (submittedCount < 1) {
        if (status === 'active') return 0.35;
        if (status === 'partial') return 0.25;
        return 0.12;
    }

    const verifiedRatio = verifiedCount / submittedCount;
    const pendingRatio = pendingCount / submittedCount;
    const failedRatio = failedCount / submittedCount;
    const hostCoverage = hostUnique > 0 ? hostVerified / hostUnique : 0;

    const weighted =
        verifiedRatio * 0.62 +
        pendingRatio * 0.22 +
        hostCoverage * 0.26 -
        failedRatio * 0.2;

    return Math.max(0.15, Math.min(0.98, weighted));
}

function labelVerificationConfidence(weight) {
    if (weight >= 0.8) return 'high';
    if (weight >= 0.5) return 'medium';
    return 'low';
}

function buildPresenceNextAction({
    apiConnectedCount,
    proofUrlCount,
    verifiedProofCount,
    pendingProofCount,
    failedProofCount,
}) {
    const apiCount = Math.max(0, Number(apiConnectedCount || 0));
    const submittedCount = Math.max(0, Number(proofUrlCount || 0));
    const verifiedCount = Math.max(0, Number(verifiedProofCount || 0));
    const pendingCount = Math.max(0, Number(pendingProofCount || 0));
    const failedCount = Math.max(0, Number(failedProofCount || 0));

    if (apiCount > 0) {
        return null;
    }
    if (failedCount > 0) {
        return 'Replace failed links or retry verification to regain confidence.';
    }
    if (pendingCount > 0) {
        return 'Verification is running. Re-open this factor in a moment for updated status.';
    }
    if (submittedCount < 1) {
        return 'Add your first proof URL for this surface.';
    }
    if (verifiedCount < 1) {
        return 'Submit one trusted URL that can be verified successfully.';
    }
    return null;
}

function buildPresenceChecklist(entries = [], options = {}) {
    const prefillBySurface =
        options && options.prefillBySurface && typeof options.prefillBySurface === 'object'
            ? options.prefillBySurface
            : {};
    const tenantSiteUrl = normalizeSiteUrl(options?.siteUrl || '');

    const byId = new Map(
        entries
            .filter((entry) => entry && typeof entry === 'object' && entry.id)
            .map((entry) => [String(entry.id), entry])
    );

    const getUrlHostKey = (rawValue) => {
        const normalized = normalizeProofUrl(rawValue);
        if (!normalized) return '';
        try {
            return normalizeHost(new URL(normalized).hostname);
        } catch {
            return '';
        }
    };

    const dedupeProofUrlsForDisplay = (urls = []) => {
        const out = [];
        const seen = new Set();
        for (const value of Array.isArray(urls) ? urls : []) {
            const normalized = normalizeProofUrl(value);
            if (!normalized) continue;
            const key = proofUrlKey(normalized);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(normalized);
        }
        return out;
    };

    const countUniqueHosts = (urls = []) => {
        const hosts = new Set();
        for (const value of Array.isArray(urls) ? urls : []) {
            const hostKey = getUrlHostKey(value);
            if (hostKey) hosts.add(hostKey);
        }
        return hosts.size;
    };

    const countVerifiedHosts = (proofChecks = []) => {
        const hosts = new Set();
        for (const record of Array.isArray(proofChecks) ? proofChecks : []) {
            if (String(record?.status || '') !== 'verified') continue;
            const hostKey = getUrlHostKey(record?.finalUrl || record?.url);
            if (hostKey) hosts.add(hostKey);
        }
        return hosts.size;
    };

    return PRESENCE_SURFACE_REQUIREMENTS.map((requirement) => {
        const item = byId.get(requirement.id) || {};
        const status = String(item.status || 'not_active');
        const pageUrlCount = Number(item.pageUrlCount || 0);
        const apiConnectedCount = Number(item.apiConnectedCount || 0);
        const proofUrls = dedupeProofUrlsForDisplay(
            Array.isArray(item.proofUrls)
                ? item.proofUrls.filter((url) => typeof url === 'string' && url.trim())
                : []
        );
        const proofChecks = Array.isArray(item.proofChecks)
            ? item.proofChecks
                .filter((record) => record && typeof record === 'object')
                .map((record) => ({
                    url: normalizeProofUrl(record.url) || String(record.url || '').trim(),
                    status: String(record.status || 'pending'),
                    httpStatus: Number.isFinite(Number(record.httpStatus)) ? Number(record.httpStatus) : null,
                    checkedAt: record.checkedAt || null,
                    verifiedAt: record.verifiedAt || null,
                    finalUrl: normalizeProofUrl(record.finalUrl) || null,
                    source: String(record.source || 'manual'),
                    error: record.error ? String(record.error) : null,
                }))
            : [];
        const verifiedProofCount = proofChecks.filter((record) => record.status === 'verified').length;
        const failedProofCount = proofChecks.filter((record) => record.status === 'failed').length;
        const pendingProofCount = proofChecks.filter((record) => record.status === 'pending').length;
        const proofSubmitted = proofUrls.length > 0;

        const verificationState = verifiedProofCount > 0
            ? 'verified'
            : pendingProofCount > 0
                ? 'pending'
                : failedProofCount > 0
                    ? 'failed'
                    : proofSubmitted
                        ? 'pending'
                        : 'none';

        const monitorMode = apiConnectedCount > 0 ? 'api' : pageUrlCount > 0 ? 'url' : 'none';
        const isComplete = status === 'active' || apiConnectedCount > 0 || verifiedProofCount > 0;
        const existingProofKeys = new Set(proofUrls.map((url) => proofUrlKey(url)));
        const existingProofHostKeys = new Set(proofUrls.map((url) => getUrlHostKey(url)).filter(Boolean));
        const prefillCandidates = (Array.isArray(prefillBySurface[requirement.id]) ? prefillBySurface[requirement.id] : [])
            .map((candidate) => ({
                url: normalizeProofUrl(candidate?.url),
                source: String(candidate?.source || 'discovered'),
                label: String(candidate?.label || ''),
            }))
            .filter((candidate) => {
                if (!candidate.url) return false;
                if (existingProofKeys.has(proofUrlKey(candidate.url))) return false;
                const hostKey = getUrlHostKey(candidate.url);
                if (hostKey && existingProofHostKeys.has(hostKey)) return false;
                return true;
            });
        const prefillSuggestions = selectDiverseSuggestionsForSurface(
            requirement.id,
            prefillCandidates,
            tenantSiteUrl,
            PRESENCE_PREFILL_MAX_PER_SURFACE
        );
        const uniqueHostCount = countUniqueHosts(proofUrls);
        const verifiedHostCount = countVerifiedHosts(proofChecks);
        const confidenceWeight = computeVerificationConfidenceWeight({
            status,
            apiConnectedCount,
            proofUrlCount: proofUrls.length,
            verifiedProofCount,
            pendingProofCount,
            failedProofCount,
            verifiedHostCount,
            uniqueHostCount,
        });
        const confidenceLabel = labelVerificationConfidence(confidenceWeight);
        const latestCheckedAt = getLatestProofCheckTimestamp(proofChecks);
        const nextAction = buildPresenceNextAction({
            apiConnectedCount,
            proofUrlCount: proofUrls.length,
            verifiedProofCount,
            pendingProofCount,
            failedProofCount,
        });
        const submittedProofCount = proofUrls.length;
        const coverageRatio = submittedProofCount > 0
            ? Number((verifiedProofCount / submittedProofCount).toFixed(3))
            : 0;

        const proofOptions = Array.isArray(requirement.proofOptions) ? requirement.proofOptions : [];
        const proofOptionGroups = selectRecommendedProofOptions(
            proofOptions,
            prefillSuggestions,
            tenantSiteUrl
        );

        return {
            id: requirement.id,
            title: requirement.title,
            status,
            monitorMode,
            isComplete,
            proofSubmitted,
            pageUrlCount,
            apiConnectedCount,
            proofUrls,
            proofChecks,
            uniqueHostCount,
            verifiedHostCount,
            verifiedProofCount,
            failedProofCount,
            pendingProofCount,
            verificationState,
            verificationSummary: {
                state: verificationState,
                submittedProofCount,
                verifiedProofCount,
                pendingProofCount,
                failedProofCount,
                uniqueHostCount,
                verifiedHostCount,
                coverageRatio,
                confidenceWeight: Number(confidenceWeight.toFixed(3)),
                confidenceLabel,
                latestCheckedAt,
            },
            nextAction,
            description: requirement.description || '',
            acceptedProof: requirement.acceptedProof,
            actionHint: requirement.actionHint,
            proofOptions,
            recommendedProofOptions: proofOptionGroups.recommended,
            additionalProofOptions: proofOptionGroups.additional,
            inputLabel: requirement.inputLabel || `Proof URL for ${requirement.title}`,
            inputPlaceholder: requirement.inputPlaceholder || 'https://example.com/your-profile',
            saveLabel: requirement.saveLabel || 'Add URL',
            prefillSuggestions,
        };
    });
}

function getLatestRegistryUpdate(entries = []) {
    const timestamps = entries
        .map((entry) => {
            const raw = entry?.updatedAt || entry?.lastAuditedAt;
            if (!raw) {
                return null;
            }
            const ms = Date.parse(raw);
            return Number.isFinite(ms) ? ms : null;
        })
        .filter((value) => typeof value === 'number');

    if (!timestamps.length) {
        return new Date();
    }
    return new Date(Math.max(...timestamps));
}

function deriveSiteDomain(siteUrl) {
    if (!siteUrl) {
        return null;
    }
    return String(siteUrl)
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '')
        .toLowerCase();
}

function buildOutboundStatsSnapshot(summary = null) {
    if (!summary || typeof summary !== 'object') {
        return null;
    }

    const discovered = Number(summary.discovered || 0);
    const qualified = Number(summary.qualified || 0);
    const sent = Number(summary.sent || 0);
    const engaged = Number(summary.engaged || 0);
    const converted = Number(summary.converted || 0);

    return {
        status: summary.status || 'inactive',
        discovery_mode: summary.discovery_mode || 'default',
        pending_approvals: Number(summary.pending_approvals || 0),
        pool_qualified: Number(summary.pool_qualified || 0),
        total: discovered + sent + engaged + converted,
        funnel: {
            discovered,
            qualified,
            sent,
            engaged,
            converted,
        },
    };
}

async function resolveMeasurementScope(request, env, userId, tenantContext = null) {
    const url = new URL(request.url);
    const requestedSite = normalizeSiteUrl(url.searchParams.get('site'));

    let selectedSite = null;
    if (!requestedSite && env?.KV_ANALYTICS && userId) {
        selectedSite = normalizeSiteUrl(
            await env.KV_ANALYTICS.get(`user:${userId}:selected-site`).catch(() => null)
        );
    }

    const tenantSite =
        normalizeSiteUrl(tenantContext?.getSiteUrl?.()) ||
        normalizeSiteUrl(tenantContext?.config?.siteUrl) ||
        normalizeSiteUrl(env?.SITE_URL);

    const siteUrl = requestedSite || selectedSite || tenantSite || null;
    const siteDomain = deriveSiteDomain(siteUrl);
    const siteId =
        siteDomain ||
        String(tenantContext?.siteId || '').trim() ||
        String(env?.SITE_ID || '').trim() ||
        userId ||
        'default';

    const source = requestedSite
        ? 'query_site'
        : selectedSite
            ? 'selected_site'
            : tenantSite
                ? 'tenant'
                : 'fallback';

    return {
        siteId,
        siteUrl,
        siteDomain,
        source,
    };
}

async function buildAmplificationContextData({ request, env, userId, tenantContext = null }) {
    const scope = await resolveMeasurementScope(request, env, userId, tenantContext);

    let outboundSummary = null;
    let recommendationOutcomes = null;
    let marketingMetrics = null;
    let attributionSummary = null;

    if (env?.DB && scope.siteId) {
        outboundSummary = await getOutboundSummary(env.DB, scope.siteId).catch(() => null);
        recommendationOutcomes = await getOutcomeSummary(env.DB, scope.siteId).catch(() => null);
    }

    marketingMetrics = await fetchTenantMarketingMetrics({
        env,
        outboundSiteId: scope.siteId,
        windowDays: 30,
        caller: 'visibility-analytics',
    }).catch(() => null);

    attributionSummary = await getAttributionHealthSummary(env, {
        tenantId: scope.siteId,
        siteId: scope.siteId,
        windowDays: 30,
    }).catch(() => null);

    const outboundStats = buildOutboundStatsSnapshot(outboundSummary);
    const contextData = {};

    if (outboundStats) {
        contextData.outboundStats = outboundStats;
    }
    if (recommendationOutcomes) {
        contextData.recommendationOutcomes = recommendationOutcomes;
    }
    if (marketingMetrics) {
        contextData.marketingMetrics = marketingMetrics;
    }
    if (attributionSummary?.available) {
        contextData.attribution = attributionSummary;
    }
    if (outboundStats || recommendationOutcomes) {
        contextData.loopProof = {
            execution: { funnel: outboundStats?.funnel || {} },
            outcome: { recommendationOutcomes: recommendationOutcomes || null },
        };
    }

    return {
        scope,
        contextData,
        attributionSummary,
    };
}

function buildMeasurementReadinessModel(factorScore, attributionSummary = null) {
    const components = factorScore?.components || {};
    const readiness = components.measurementReadiness || {};
    const marketing = components.marketingInteraction || {};
    const funnel = components.outreachFunnel || {};
    const signalDensityScore = Number(components.signalDensityScore || 0);

    const confidence =
        typeof factorScore?.confidence === 'string' && factorScore.confidence
            ? String(factorScore.confidence).toLowerCase()
            : signalDensityScore >= 0.7
                ? 'high'
                : signalDensityScore >= 0.35
                    ? 'medium'
                    : 'low';

    const sourceCoverageRatio = Number(readiness.sourceCoverageRatio || 0);
    const sourceCoveragePercent = Math.round(sourceCoverageRatio * 100);
    const attribution = attributionSummary?.available
        ? {
            source: attributionSummary.source || 'attribution-d1',
            windowDays: Number(attributionSummary.windowDays || 30),
            touches: Number(attributionSummary?.totals?.touches || 0),
            highConfidenceTouches: Number(attributionSummary?.totals?.highConfidenceTouches || 0),
            conversions: Number(attributionSummary?.totals?.conversions || 0),
            creditedConversions: Number(attributionSummary?.totals?.creditedConversions || 0),
            conversionCoverage: Number(attributionSummary?.coverage?.conversionCoverage || 0),
            confidenceRatio: Number(attributionSummary?.coverage?.confidenceRatio || 0),
            channelCoverage: Number(attributionSummary?.coverage?.channelCoverage || 0),
            topChannels: Array.isArray(attributionSummary.byChannel)
                ? attributionSummary.byChannel.slice(0, 5)
                : [],
            modelMix: Array.isArray(attributionSummary.modelMix)
                ? attributionSummary.modelMix
                : [],
        }
        : {
            source: 'attribution-d1',
            windowDays: 30,
            touches: 0,
            highConfidenceTouches: 0,
            conversions: 0,
            creditedConversions: 0,
            conversionCoverage: 0,
            confidenceRatio: 0,
            channelCoverage: 0,
            topChannels: [],
            modelMix: [],
        };

    return {
        sourceCoverageRatio: Number(sourceCoverageRatio.toFixed(3)),
        sourceCoveragePercent,
        signals: [
            { id: 'outbound', label: 'Outbound stats', ready: readiness.hasOutboundStats === true },
            { id: 'loop', label: 'Loop proof', ready: readiness.hasLoopProof === true },
            {
                id: 'outcomes',
                label: 'Recommendation outcomes',
                ready: readiness.hasRecommendationOutcomes === true,
            },
            { id: 'impact', label: 'Impact data', ready: readiness.hasImpactData === true },
            {
                id: 'marketing',
                label: 'Marketing telemetry',
                ready: readiness.hasMarketingMetrics === true,
            },
        ],
        pillarScores: {
            dataComprehension: Number(components.dataComprehensionScore || 0),
            reach: Number(components.reachPillarScore || 0),
            message: Number(components.messageComprehensivenessScore || 0),
        },
        diagnostics: {
            dataComprehensionScore: Number(components.dataComprehensionScore || 0),
            reachBreadthScore: Number(components.reachBreadthScore || 0),
            reachDepthScore: Number(components.reachDepthScore || 0),
            reachPillarScore: Number(components.reachPillarScore || 0),
            messageComprehensivenessScore: Number(components.messageComprehensivenessScore || 0),
            totalChannels: Number(components.totalChannels || 0),
            traditionalChannels: Number(components.traditionalChannels || 0),
            nonTraditionalChannels: Number(components.nonTraditionalChannels || 0),
            ownedChannels: Number(components.ownedChannels || 0),
            evidenceBackedChannels: Number(components.evidenceBackedChannels || 0),
            missingProvisionChannels: Number(components.missingProvisionChannels || 0),
            dataProvisionCoverage: Number(components.dataProvisionCoverage || 0),
            channelMixCoverage: Number(components.channelMixCoverage || 0),
            messageLibraryCoverage: Number(components.messageLibraryCoverage || 0),
            messageFormatCoverage: Number(components.messageFormatCoverage || 0),
            signalDensityScore: Number(signalDensityScore.toFixed(3)),
            confidence,
            totalApiConnections: Number(components.totalApiConnections || 0),
            uniqueHostCount: Number(components.uniqueHostCount || 0),
            verifiedProofCount: Number(components.verifiedProofCount || 0),
            totalProofUrls: Number(components.totalProofUrls || 0),
            attributionTouches: attribution.touches,
            attributionConversions: attribution.conversions,
            attributionCoverage: Number(attribution.conversionCoverage || 0),
            attributionChannelCoverage: Number(attribution.channelCoverage || 0),
            attributionConfidenceRatio: Number(attribution.confidenceRatio || 0),
        },
        marketingInteraction: {
            source: marketing.source || 'none',
            windowDays: Number(marketing.windowDays || 0) || null,
            sent: Number(marketing.sent || 0),
            opened: Number(marketing.opened || 0),
            clicked: Number(marketing.clicked || 0),
            replied: Number(marketing.replied || 0),
            openRate: Number(marketing.openRate || 0),
            clickRate: Number(marketing.clickRate || 0),
            replyRate: Number(marketing.replyRate || 0),
        },
        outreachFunnel: {
            discovered: Number(funnel.discovered || 0),
            qualified: Number(funnel.qualified || 0),
            sent: Number(funnel.sent || 0),
            engaged: Number(funnel.engaged || 0),
            converted: Number(funnel.converted || 0),
        },
        attribution,
        generatedAt: new Date().toISOString(),
    };
}

function computeLiveFactorSnapshot(userId, factorId, registryEntries = [], contextData = {}) {
    const engine = createDiscoverabilityEngine('general');
    const scoreResult = engine.computeScore({
        userId,
        factorInput: {
            registryData: registryEntries,
            lastUpdatedAt: getLatestRegistryUpdate(registryEntries),
            qualityAudit: null,
            contextData,
        },
        guardContext: {
            registry: registryEntries,
        },
        reason: 'factor_drilldown_live_snapshot',
    });

    const factorScore = scoreResult.factorScores?.find((fs) => fs.factorId === factorId) || null;
    if (!factorScore) {
        return null;
    }

    return {
        factorScore,
        scoreResult,
    };
}

/**
 * GET /api/my/scoring/audit
 * Retrieve scoring audit trail for current user
 */
export async function handleGetScoringAudit(request, env, _tenantContext = null) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser?.email) {
            return unauthorized();
        }
        const userId = sessionUser.email;
        const url = new URL(request.url);
        const engineId = url.searchParams.get("engineId") || "discoverability-general";
        const type = url.searchParams.get("type") || "calculation";
        const limit = Math.min(parseInt(url.searchParams.get("limit") || "50"), 200);
        const from = url.searchParams.get("from")
            ? new Date(url.searchParams.get("from")).getTime()
            : Date.now() - 30 * 24 * 60 * 60 * 1000; // Default: last 30 days

        const entries = globalAuditStore
            .query({
                userId,
                engineId,
                type,
                from,
            })
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, limit);

        return json({
            success: true,
            userId,
            engineId,
            type,
            count: entries.length,
            entries: entries.map((e) => ({
                timestamp: e.timestamp,
                type: e.type,
                reason: e.reason,
                score: e.finalScore?.score || null,
                breakdown: e.finalScore?.breakdown || null,
                factors: e.guardedScores?.length || 0,
            })),
        });
    } catch (error) {
        return badRequest(error.message);
    }
}

/**
 * GET /api/my/scoring/factor-timeline/:factorId
 * Get timeline of a specific factor across all scores
 */
export async function handleGetFactorTimeline(request, env, _tenantContext = null) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser?.email) {
            return unauthorized();
        }
        const userId = sessionUser.email;
        const factorId =
            extractPathParam(request, '/api/my/scoring/factor-timeline') || "presence";
        const engineId = new URL(request.url).searchParams.get("engineId") || "discoverability-general";
        const limit = Math.min(
            parseInt(new URL(request.url).searchParams.get("limit") || "20"),
            50
        );

        const timeline = FactorDrilldown.getFactorTimeline(
            globalAuditStore,
            userId,
            engineId,
            factorId,
            limit
        );

        return json({
            success: true,
            userId,
            engineId,
            factorId,
            count: timeline.length,
            timeline,
        });
    } catch (error) {
        return badRequest(error.message);
    }
}

/**
 * GET /api/my/scoring/factor-drilldown/:factorId
 * Get detailed drill-down for a specific factor
 */
export async function handleGetFactorDrilldown(request, env, tenantContext = null) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser?.email) {
            return unauthorized();
        }
        const userId = sessionUser.email;
        const factorId =
            extractPathParam(request, '/api/my/scoring/factor-drilldown') || "presence";
        const engineId = new URL(request.url).searchParams.get("engineId") || "discoverability-general";
        const amplificationContext = factorId === 'amplification'
            ? await buildAmplificationContextData({ request, env, userId, tenantContext })
            : null;
        const registry = await loadUserDistributionSurfaceRegistry(env, userId, {
            request,
            tenantContext,
        }).catch(() => null);
        const registryEntries = Array.isArray(registry?.entries) ? registry.entries : [];
        const prefillPayload = factorId === 'presence'
            ? await loadPresencePrefillPayload(env, userId, tenantContext, registryEntries).catch(() => ({ bySurface: {} }))
            : { bySurface: {} };

        // Get most recent score entry for this user (best effort; in-memory and isolate-local).
        const recentEntry = globalAuditStore
            .query({ userId, engineId, type: "calculation" })
            .sort((a, b) => b.timestamp - a.timestamp)[0] || null;

        let factorScore = recentEntry?.guardedScores?.find(
            (fs) => fs.factorId === factorId
        ) || null;
        let scoreValue = recentEntry?.finalScore?.score || 0;
        let sourceRegistryData = Array.isArray(recentEntry?.input?.factorInput?.registryData)
            ? recentEntry.input.factorInput.registryData
            : registryEntries;
        let timeline = FactorDrilldown.getFactorTimeline(
            globalAuditStore,
            userId,
            engineId,
            factorId,
            10
        );
        let notice = null;

        // Fallback: compute a live factor snapshot from current registry when history is unavailable.
        if (!factorScore) {
            const liveSnapshot = computeLiveFactorSnapshot(
                userId,
                factorId,
                registryEntries,
                amplificationContext?.contextData || {}
            );
            if (!liveSnapshot) {
                return json({
                    success: true,
                    factorId,
                    message: "Factor not found",
                    drilldown: null,
                });
            }

            factorScore = liveSnapshot.factorScore;
            scoreValue = liveSnapshot.scoreResult?.score || 0;
            sourceRegistryData = registryEntries;
            notice = 'Showing live snapshot from your current distribution registry.';

            timeline = [
                {
                    timestamp: liveSnapshot.scoreResult?.timestamp || Date.now(),
                    factorId,
                    earned: factorScore.earnedPoints,
                    max: factorScore.maxPoints,
                    percentage: Math.round(
                        (factorScore.earnedPoints / Math.max(1, factorScore.maxPoints)) * 100
                    ),
                    confidence: factorScore.confidence,
                    components: factorScore.components || {},
                    auditNotes: factorScore.auditNotes || '',
                },
            ];
        }

        const opportunities = FactorDrilldown.getImprovementOpportunities(
            factorScore,
            sourceRegistryData
        );

        const milestone = FactorDrilldown.getNextMilestone(
            scoreValue
        );

        return json({
            success: true,
            userId,
            engineId,
            factorId,
            notice,
            drilldown: {
                current: {
                    earned: factorScore.earnedPoints,
                    max: factorScore.maxPoints,
                    percentage: Math.round(
                        (factorScore.earnedPoints / factorScore.maxPoints) * 100
                    ),
                    confidence: factorScore.confidence,
                    components: factorScore.components,
                    auditNotes: factorScore.auditNotes,
                },
                opportunities,
                presenceChecklist: factorId === 'presence'
                    ? buildPresenceChecklist(registryEntries, {
                        prefillBySurface: prefillPayload.bySurface || {},
                        siteUrl: prefillPayload.siteUrl || null,
                    })
                    : [],
                prefillMeta: factorId === 'presence'
                    ? {
                        generatedAt: prefillPayload.generatedAt || null,
                        siteUrl: prefillPayload.siteUrl || null,
                    }
                    : null,
                milestone,
                timeline,
                attributionInsights: factorId === 'amplification'
                    ? {
                        scope: amplificationContext?.scope || null,
                        summary: amplificationContext?.attributionSummary || null,
                    }
                    : null,
            },
        });
    } catch (error) {
        return badRequest(error.message);
    }
}

/**
 * GET /api/my/scoring/measurement-readiness
 * Returns the tenant-scoped measurement-readiness snapshot powering amplification diagnostics.
 */
export async function handleGetMeasurementReadiness(request, env, tenantContext = null) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser?.email) {
            return unauthorized();
        }

        const userId = sessionUser.email;
        const registry = await loadUserDistributionSurfaceRegistry(env, userId, {
            request,
            tenantContext,
        }).catch(() => ({ entries: [] }));
        const registryEntries = Array.isArray(registry?.entries) ? registry.entries : [];

        const { scope, contextData, attributionSummary } = await buildAmplificationContextData({
            request,
            env,
            userId,
            tenantContext,
        });

        const liveSnapshot = computeLiveFactorSnapshot(
            userId,
            'amplification',
            registryEntries,
            contextData,
        );

        const factorScore = liveSnapshot?.factorScore || null;
        const readiness = buildMeasurementReadinessModel(factorScore, attributionSummary);

        return json({
            success: true,
            userId,
            scope,
            factor: factorScore
                ? {
                    earned: factorScore.earnedPoints,
                    max: factorScore.maxPoints,
                    confidence: factorScore.confidence,
                }
                : null,
            measurementReadiness: readiness,
        });
    } catch (error) {
        return badRequest(error.message);
    }
}

/**
 * GET /api/my/scoring/calibration-history
 * Get calibration history for an engine
 */
export async function handleGetCalibrationHistory(request, env, _tenantContext = null) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser?.email) {
            return unauthorized();
        }
        const engineId = new URL(request.url).searchParams.get("engineId") || "discoverability-general";
        const limit = Math.min(
            parseInt(new URL(request.url).searchParams.get("limit") || "10"),
            50
        );

        const calibrations = globalAuditStore
            .getCalibrationHistory(engineId, limit);

        return json({
            success: true,
            engineId,
            count: calibrations.length,
            calibrations: calibrations.map((c) => ({
                timestamp: c.timestamp,
                reason: c.reason,
                priorWeights: c.priorWeights,
                newWeights: c.newWeights,
                signals: c.signals?.length || 0,
            })),
        });
    } catch (error) {
        return badRequest(error.message);
    }
}

/**
 * GET /api/my/scoring/score-delta
 * Get score change delta over interval
 */
export async function handleGetScoreDelta(request, env, _tenantContext = null) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser?.email) {
            return unauthorized();
        }
        const userId = sessionUser.email;
        const engineId = new URL(request.url).searchParams.get("engineId") || "discoverability-general";
        const intervalHours = Math.min(
            parseInt(new URL(request.url).searchParams.get("intervalHours") || "24"),
            720
        );

        const delta = globalAuditStore.getScoreDelta(
            userId,
            engineId,
            intervalHours
        );

        if (!delta) {
            return json({
                success: true,
                message: "Insufficient history for delta calculation",
                delta: null,
            });
        }

        return json({
            success: true,
            userId,
            engineId,
            delta,
        });
    } catch (error) {
        return badRequest(error.message);
    }
}

/**
 * GET /api/my/scoring/summary
 * Get scoring summary (latest score + recent history)
 */
export async function handleGetScoringSummary(request, env, _tenantContext = null) {
    try {
        const sessionUser = await getSessionUser(request, env);
        if (!sessionUser?.email) {
            return unauthorized();
        }
        const userId = sessionUser.email;
        const engineId = new URL(request.url).searchParams.get("engineId") || "discoverability-general";

        const recentScores = globalAuditStore
            .query({ userId, engineId, type: "calculation" })
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, 5);

        if (recentScores.length === 0) {
            return json({
                success: true,
                userId,
                engineId,
                message: "No scoring history",
                summary: null,
            });
        }

        const current = recentScores[0];
        const delta =
            recentScores.length > 1
                ? (current.finalScore?.score || 0) -
                (recentScores[1].finalScore?.score || 0)
                : 0;

        const milestone = FactorDrilldown.getNextMilestone(
            current.finalScore?.score || 0
        );

        return json({
            success: true,
            userId,
            engineId,
            summary: {
                currentScore: current.finalScore?.score || 0,
                maxScore: 100,
                delta,
                deltaDirection: delta > 0 ? "up" : delta < 0 ? "down" : "stable",
                confidence: current.finalScore?.overallConfidence || "medium",
                lastUpdated: current.timestamp,
                breakdown: current.finalScore?.breakdown || {},
                milestone,
                factorCount: current.guardedScores?.length || 0,
                factors: current.guardedScores?.map((fs) => ({
                    id: fs.factorId,
                    earned: fs.earnedPoints,
                    max: fs.maxPoints,
                    percentage: Math.round(
                        (fs.earnedPoints / fs.maxPoints) * 100
                    ),
                    confidence: fs.confidence,
                })),
            },
        });
    } catch (error) {
        return badRequest(error.message);
    }
}

export default {
    handleGetScoringAudit,
    handleGetFactorTimeline,
    handleGetFactorDrilldown,
    handleGetMeasurementReadiness,
    handleGetCalibrationHistory,
    handleGetScoreDelta,
    handleGetScoringSummary,
};

/**
 * Branding security policy shared by settings routes and config validation.
 *
 * This module centralizes asset MIME/size limits, SVG active-content checks,
 * watermark heuristics, and custom CSS/JS guardrails.
 */

const KB = 1024;

export const BRANDING_ASSET_FIELD_POLICY = Object.freeze({
    logoUrl: Object.freeze({
        maxBytes: 512 * KB,
        allowedMimePatterns: Object.freeze([
            /^image\/(png|jpeg|jpg|webp|gif|svg\+xml)$/i,
        ]),
        allowedFileExtensions: Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']),
    }),
    faviconUrl: Object.freeze({
        maxBytes: 256 * KB,
        allowedMimePatterns: Object.freeze([
            /^image\/(png|svg\+xml|x-icon|vnd\.microsoft\.icon)$/i,
        ]),
        allowedFileExtensions: Object.freeze(['.png', '.svg', '.ico']),
    }),
    ogImageUrl: Object.freeze({
        maxBytes: 768 * KB,
        allowedMimePatterns: Object.freeze([
            /^image\/(png|jpeg|jpg|webp|svg\+xml)$/i,
        ]),
        allowedFileExtensions: Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.svg']),
    }),
    fontUrl: Object.freeze({
        maxBytes: 1024 * KB,
        allowedMimePatterns: Object.freeze([
            /^font\/(woff2?|ttf|otf)$/i,
            /^application\/(x-)?font-woff$/i,
            /^application\/octet-stream$/i,
        ]),
        allowedFileExtensions: Object.freeze(['.woff', '.woff2', '.ttf', '.otf']),
    }),
});

export const BRANDING_CUSTOM_CODE_LIMITS = Object.freeze({
    customCssMaxChars: 25000,
    customJsMaxChars: 8000,
});

const SVG_ACTIVE_CONTENT_PATTERNS = Object.freeze([
    /<script\b/i,
    /<\/?foreignObject\b/i,
    /<(iframe|object|embed|meta|link)\b/i,
    /\son[a-z]+\s*=/i,
    /javascript\s*:/i,
    /data\s*:\s*text\/html/i,
]);

const CUSTOM_JS_BLOCK_PATTERNS = Object.freeze([
    /<script\b/i,
    /<\/script\b/i,
    /javascript\s*:/i,
    /\beval\s*\(/i,
    /\bnew\s+Function\s*\(/i,
]);

const CUSTOM_CSS_BLOCK_PATTERNS = Object.freeze([
    /<script\b/i,
    /<\/style\b/i,
    /javascript\s*:/i,
    /expression\s*\(/i,
]);

const WATERMARK_MARKERS = Object.freeze([
    'powered by',
    'watermark',
    'wix',
    'squarespace',
    'shopify',
    'bigcommerce',
    'cloudflare',
]);

const INLINE_DATA_URI_WARNING_CHARS = 12000;

function sanitizeEmbeddedText(value = '') {
    return String(value || '').replace(/<\/(style|script)/gi, '<\\/$1').replace(/\u0000/g, '');
}

function normalizeMode(mode = 'save') {
    return mode === 'config' ? 'config' : 'save';
}

function parseDataUri(value = '') {
    const trimmed = String(value || '').trim();
    if (!trimmed.startsWith('data:')) {
        return null;
    }

    const commaIndex = trimmed.indexOf(',');
    if (commaIndex < 0) {
        return null;
    }

    const metadata = trimmed.slice(5, commaIndex);
    const payload = trimmed.slice(commaIndex + 1);
    const segments = metadata
        .split(';')
        .map((segment) => segment.trim())
        .filter(Boolean);

    const first = segments[0] || '';
    const mimeType = first && !first.includes('=') ? first.toLowerCase() : '';
    const isBase64 = segments.some((segment) => segment.toLowerCase() === 'base64');

    return { mimeType, isBase64, payload };
}

function estimateDecodedBytesFromBase64(payload = '') {
    const compact = String(payload || '').replace(/\s+/g, '');
    if (!compact) {
        return 0;
    }
    const padding = compact.endsWith('==') ? 2 : compact.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((compact.length * 3) / 4) - padding);
}

function decodeBase64ToText(payload = '') {
    const compact = String(payload || '').replace(/\s+/g, '');
    if (typeof globalThis.atob === 'function') {
        const binary = globalThis.atob(compact);
        const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    }
    const bufferCtor = globalThis.Buffer;
    if (bufferCtor?.from) {
        return bufferCtor.from(compact, 'base64').toString('utf-8');
    }
    return '';
}

function decodeDataUriText(parsed) {
    if (!parsed) {
        return '';
    }

    if (parsed.isBase64) {
        return decodeBase64ToText(parsed.payload);
    }

    try {
        return decodeURIComponent(parsed.payload);
    } catch {
        return parsed.payload;
    }
}

function mimeAllowedForField(mimeType = '', policy) {
    if (!mimeType || !policy?.allowedMimePatterns) {
        return false;
    }
    return policy.allowedMimePatterns.some((pattern) => pattern.test(mimeType));
}

function hasAllowedExtension(url, policy) {
    if (!policy?.allowedFileExtensions?.length) {
        return true;
    }

    const pathname = String(url?.pathname || '').toLowerCase();
    if (!pathname || pathname.endsWith('/')) {
        return true;
    }

    return policy.allowedFileExtensions.some((suffix) => pathname.endsWith(suffix));
}

function collectWatermarkMarkers(content = '') {
    const haystack = String(content || '').toLowerCase();
    return WATERMARK_MARKERS.filter((marker) => haystack.includes(marker));
}

function validateAssetField(field, value, mode) {
    const policy = BRANDING_ASSET_FIELD_POLICY[field];
    if (!policy || typeof value !== 'string' || !value.trim()) {
        return [];
    }

    const issues = [];
    const trimmed = value.trim();

    if (trimmed.startsWith('data:')) {
        const parsed = parseDataUri(trimmed);
        if (!parsed) {
            issues.push({ severity: 'error', field, message: 'Data URI is malformed.' });
            return issues;
        }

        if (!mimeAllowedForField(parsed.mimeType, policy)) {
            issues.push({
                severity: 'error',
                field,
                message: `Data URI MIME type '${parsed.mimeType || 'unknown'}' is not allowed for ${field}.`,
            });
            return issues;
        }

        const decodedBytes = parsed.isBase64
            ? estimateDecodedBytesFromBase64(parsed.payload)
            : new TextEncoder().encode(parsed.payload).length;
        if (decodedBytes > policy.maxBytes) {
            issues.push({
                severity: 'error',
                field,
                message: `${field} exceeds the ${policy.maxBytes} byte inline upload limit.`,
            });
            return issues;
        }

        if (trimmed.length > INLINE_DATA_URI_WARNING_CHARS) {
            issues.push({
                severity: 'warning',
                field,
                message:
                    `${field} contains a large inline data URI. Prefer a hosted object URL to keep config payloads small.`,
            });
        }

        const isSvg = /svg\+xml$/i.test(parsed.mimeType);
        if (isSvg) {
            const svgText = decodeDataUriText(parsed);
            if (SVG_ACTIVE_CONTENT_PATTERNS.some((pattern) => pattern.test(svgText))) {
                issues.push({
                    severity: 'error',
                    field,
                    message:
                        'SVG contains active content (script/events/embedded HTML) and cannot be accepted.',
                });
            }

            const markers = collectWatermarkMarkers(svgText);
            if (markers.length > 0) {
                issues.push({
                    severity: 'warning',
                    field,
                    message: `Potential vendor watermark markers detected: ${markers.join(', ')}.`,
                });
            }
        }

        return issues;
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(trimmed);
    } catch {
        issues.push({ severity: 'error', field, message: `${field} must be a valid URL or data URI.` });
        return issues;
    }

    if (!['https:', 'http:'].includes(parsedUrl.protocol)) {
        issues.push({
            severity: 'error',
            field,
            message: `${field} must use https:// or http:// when not stored as a data URI.`,
        });
    }

    if (parsedUrl.protocol === 'http:') {
        issues.push({
            severity: 'warning',
            field,
            message: `${field} uses http:// and may be blocked by browser mixed-content policy.`,
        });
    }

    if (!hasAllowedExtension(parsedUrl, policy)) {
        issues.push({
            severity: mode === 'save' ? 'error' : 'warning',
            field,
            message: `${field} URL extension does not match the expected asset type.`,
        });
    }

    const markers = collectWatermarkMarkers(`${parsedUrl.hostname} ${parsedUrl.pathname}`);
    if (markers.length > 0) {
        issues.push({
            severity: 'warning',
            field,
            message: `Potential vendor watermark markers detected in asset URL: ${markers.join(', ')}.`,
        });
    }

    return issues;
}

function validateCustomCss(value = '') {
    const content = String(value || '');
    const issues = [];

    if (!content) {
        return issues;
    }

    if (content.length > BRANDING_CUSTOM_CODE_LIMITS.customCssMaxChars) {
        issues.push({
            severity: 'error',
            field: 'customCss',
            message: `customCss exceeds ${BRANDING_CUSTOM_CODE_LIMITS.customCssMaxChars} characters.`,
        });
    }

    if (CUSTOM_CSS_BLOCK_PATTERNS.some((pattern) => pattern.test(content))) {
        issues.push({
            severity: 'error',
            field: 'customCss',
            message: 'customCss contains unsafe CSS/script-injection patterns.',
        });
    }

    return issues;
}

function validateCustomJs(value = '', allowUnsafeCustomJs = false) {
    const content = String(value || '');
    const issues = [];

    if (!content) {
        return issues;
    }

    if (allowUnsafeCustomJs !== true) {
        issues.push({
            severity: 'error',
            field: 'customJs',
            message: 'customJs requires allowUnsafeCustomJs=true and explicit owner review.',
        });
    }

    if (content.length > BRANDING_CUSTOM_CODE_LIMITS.customJsMaxChars) {
        issues.push({
            severity: 'error',
            field: 'customJs',
            message: `customJs exceeds ${BRANDING_CUSTOM_CODE_LIMITS.customJsMaxChars} characters.`,
        });
    }

    if (CUSTOM_JS_BLOCK_PATTERNS.some((pattern) => pattern.test(content))) {
        issues.push({
            severity: 'error',
            field: 'customJs',
            message:
                'customJs contains blocked constructs (script tags, javascript: URLs, eval, or Function constructor).',
        });
    }

    return issues;
}

/**
 * Validate and sanitize branding content.
 *
 * @param {object|undefined|null} branding
 * @param {{ mode?: 'save'|'config', scope?: 'instance'|'personal' }} [options]
 * @returns {{ branding: object|undefined, errors: Array<{field: string, message: string}>, warnings: Array<{field: string, message: string}> }}
 */
export function enforceBrandingSecurityPolicy(branding, options = {}) {
    if (!branding || typeof branding !== 'object') {
        return { branding: undefined, errors: [], warnings: [] };
    }

    const mode = normalizeMode(options.mode);
    const sanitizedBranding = { ...branding };
    const errors = [];
    const warnings = [];

    const issues = [];
    for (const field of Object.keys(BRANDING_ASSET_FIELD_POLICY)) {
        issues.push(...validateAssetField(field, sanitizedBranding[field], mode));
    }

    issues.push(...validateCustomCss(sanitizedBranding.customCss));
    issues.push(...validateCustomJs(sanitizedBranding.customJs, sanitizedBranding.allowUnsafeCustomJs));

    if (typeof sanitizedBranding.customCss === 'string') {
        sanitizedBranding.customCss = sanitizeEmbeddedText(sanitizedBranding.customCss);
    }
    if (typeof sanitizedBranding.customJs === 'string') {
        sanitizedBranding.customJs = sanitizeEmbeddedText(sanitizedBranding.customJs);
    }

    for (const issue of issues) {
        if (issue.severity === 'warning' || mode === 'config') {
            warnings.push({ field: issue.field, message: issue.message });
        } else {
            errors.push({ field: issue.field, message: issue.message });
        }
    }

    return {
        branding: sanitizedBranding,
        errors,
        warnings,
    };
}

import { createAiEngineClient } from '../ai/ai-engine-client.mjs';

const PERSONALIZATION_MODEL_VERSION = 'outbound-personalization-v1';
const DEFAULT_TIMEOUT_MS = 2500;

function sanitizeText(value, fallback = '') {
    return String(value || fallback)
        .replace(/[\r\n]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function fallbackHints({ prospect, audit, topics, angles }) {
    const company = sanitizeText(prospect?.company_name || prospect?.domain || 'this team');
    const topic = sanitizeText(topics?.primaryTopic || 'organic visibility');
    const topAngle = Array.isArray(angles) && angles.length > 0 ? angles[0] : null;
    const issueCount = Number(audit?.issues?.length || 0);
    const score = Number(audit?.score || 0);

    const hooks = [];
    hooks.push(
        sanitizeText(
            topAngle?.hook ||
            `We found clear visibility opportunities for ${company} that can be prioritized this week.`
        )
    );
    hooks.push(
        sanitizeText(
            `Your site is currently at ${score}/100 with ${issueCount} issues, and we can map a fast remediation sequence.`
        )
    );
    hooks.push(
        sanitizeText(
            `Given your focus on ${topic}, we can tailor recommendations to your acquisition goals instead of a generic checklist.`
        )
    );

    return {
        source: 'fallback',
        modelVersion: PERSONALIZATION_MODEL_VERSION,
        confidence: 'medium',
        hooks,
    };
}

function parseAiHooks(rawResult) {
    if (!rawResult || typeof rawResult !== 'object') {
        return [];
    }
    const text =
        rawResult.response ||
        rawResult.answer ||
        rawResult.message ||
        rawResult.text ||
        rawResult.output ||
        '';
    const normalized = sanitizeText(text);
    if (!normalized) {
        return [];
    }

    const bulletParts = normalized
        .split(/\s*\d+[\).]\s+|\s*[-*]\s+/)
        .map((part) => sanitizeText(part))
        .filter(Boolean);

    if (bulletParts.length >= 2) {
        return bulletParts.slice(0, 3);
    }

    return normalized
        .split(/[.;!?]\s+/)
        .map((part) => sanitizeText(part))
        .filter((part) => part.length >= 16)
        .slice(0, 3);
}

export async function buildPersonalizationHints(
    env,
    { prospect, audit, topics, angles },
    options = {}
) {
    const fallback = fallbackHints({ prospect, audit, topics, angles });
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;

    try {
        const client = createAiEngineClient(env);
        if (!client?.enabled) {
            return fallback;
        }

        const message = [
            'Generate 3 concise outbound personalization hooks for a cold email.',
            'Requirements: no hype, no guarantees, no percentages, no mention of internal tools.',
            'Output plain bullet points only.',
            `Prospect: ${sanitizeText(prospect?.company_name || prospect?.domain || '')}`,
            `Domain: ${sanitizeText(prospect?.domain || '')}`,
            `Audit score: ${Number(audit?.score || 0)}`,
            `Primary topic: ${sanitizeText(topics?.primaryTopic || '')}`,
            `Top angle: ${sanitizeText(angles?.[0]?.hook || '')}`,
        ].join('\n');

        const aiResult = await Promise.race([
            client.converse(message, {
                channel: 'outbound_personalization',
                domain: prospect?.domain || null,
            }),
            new Promise((resolve) => {
                setTimeout(() => resolve(null), timeoutMs);
            }),
        ]);

        const hooks = parseAiHooks(aiResult);
        if (hooks.length === 0) {
            return fallback;
        }

        return {
            source: 'ai-engine',
            modelVersion: PERSONALIZATION_MODEL_VERSION,
            confidence: hooks.length >= 3 ? 'high' : 'medium',
            hooks,
        };
    } catch (err) {
        console.warn(
            `[Personalization] AI hook fallback for ${prospect?.domain || 'unknown'}: ${err?.message || err}`
        );
        return fallback;
    }
}

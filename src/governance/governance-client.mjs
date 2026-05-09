/**
 * Governance Worker Client
 *
 * Prefers the Cloudflare service binding and falls back to a configured URL.
 * Calls are non-fatal by default so analytics can roll out in observe mode
 * without introducing a hard dependency before the governance worker is live.
 */

function buildHeaders(env, extra = {}) {
    return {
        'Content-Type': 'application/json',
        ...(env?.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
        'cf-worker': 'visibility-analytics',
        ...extra,
    };
}

async function parseJsonSafe(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

export class GovernanceClient {
    constructor(env = {}) {
        this.env = env;
        this.serviceBinding = env.GOVERNANCE;
        this.baseUrl = env.GOVERNANCE_URL;
        this.enabled = Boolean(this.serviceBinding || this.baseUrl);
    }

    async _fetch(path, options = {}) {
        const headers = buildHeaders(this.env, options.headers || {});

        if (this.serviceBinding) {
            return this.serviceBinding.fetch(
                new Request(`https://visibility-governance${path}`, {
                    method: options.method || 'GET',
                    headers,
                    body: options.body,
                })
            );
        }

        if (this.baseUrl) {
            return fetch(`${this.baseUrl}${path}`, {
                method: options.method || 'GET',
                headers,
                body: options.body,
            });
        }

        throw new Error('governance_worker_not_configured');
    }

    async requestDecision(path, payload) {
        const response = await this._fetch(path, {
            method: 'POST',
            body: JSON.stringify(payload),
        });

        const body = await parseJsonSafe(response);
        if (!response.ok || !body?.ok) {
            throw new Error(body?.error?.message || `governance_http_${response.status}`);
        }

        return body.data || null;
    }

    async requestOutboundDecision(payload) {
        return this.requestDecision('/v1/decisions/outbound', payload);
    }

    async requestEnrollmentDecision(payload) {
        return this.requestDecision('/v1/decisions/enrollment', payload);
    }
}

export async function requestGovernanceOutboundDecision(env, payload) {
    const client = new GovernanceClient(env);
    if (!client.enabled) {
        return null;
    }
    return client.requestOutboundDecision(payload);
}

export function mapGovernanceDecisionToLocalLog(decision = {}, contract = {}) {
    return {
        allowed: decision.allowed !== false,
        mode: decision.enforcement || 'observe',
        contract: {
            ...contract,
            decisionId: decision.decisionId || contract.decisionId || null,
        },
        validation: {
            ok: Array.isArray(decision.validation) ? decision.validation.length === 0 : true,
            errors: Array.isArray(decision.validation) ? decision.validation : [],
        },
        enforcement:
            decision.allowed === false && decision.enforcement === 'enforce'
                ? 'blocked'
                : decision.allowed === false
                    ? 'observed_violation'
                    : 'passed',
        reason: decision.reason || null,
        decisionId: decision.decisionId || contract.decisionId || null,
    };
}
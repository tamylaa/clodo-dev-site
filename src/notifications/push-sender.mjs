/**
 * Branded push notification pipeline.
 *
 * This worker does not own a mobile app, so push delivery is delegated to an
 * optional gateway (web push, FCM, OneSignal, etc.) when configured.
 */

import { PUSH_PROVIDER } from '../config/communications.mjs';

function escapePlain(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
}

export function buildPushNotificationPayload(recommendations = [], consolidatedData = {}, communications = {}) {
    const top = recommendations.find((item) => item?.priority === 'critical') || recommendations[0] || {};
    const summary = consolidatedData?.summary || {};
    const senderName = communications?.push?.senderName || communications?.email?.senderDisplayName || 'Analytics';
    const title = escapePlain(top?.title || `${senderName} update ready`);
    const body = escapePlain(
        top?.description ||
        (summary?.trafficTrend ? `Traffic trend is ${summary.trafficTrend}. Open the cockpit for next steps.` : 'Open the cockpit to review the latest recommendations.')
    );

    return {
        title: title.slice(0, 120),
        body: body.slice(0, 220),
        icon: communications?.push?.iconUrl || '',
        senderName,
        deepLinkUrl: communications?.push?.deepLinkBaseUrl || '',
        topic: communications?.push?.topicPrefix || 'partner',
        priority: top?.priority || 'medium',
    };
}

export function buildPushNotificationDescriptor({
    recommendations = [],
    consolidatedData = {},
    communications = {},
    deliveryConfig = {},
} = {}) {
    const payload = buildPushNotificationPayload(recommendations, consolidatedData, communications);
    const pushConfig = communications?.push || {};
    const provider = deliveryConfig.provider || pushConfig.provider || PUSH_PROVIDER.NONE;
    const enabled = deliveryConfig.enabled !== false && pushConfig.enabled !== false;
    const gatewayUrl = String(deliveryConfig.gatewayUrl || '').trim();
    const missing = [];

    if (!enabled) {
        missing.push('push_disabled');
    }
    if (!provider || provider === PUSH_PROVIDER.NONE) {
        missing.push('missing_provider');
    }
    if (!gatewayUrl) {
        missing.push('missing_gateway_url');
    }

    return Object.freeze({
        ready: missing.length === 0,
        reason: missing[0] || null,
        missingRequirements: Object.freeze(missing),
        provider,
        payload,
        request: Object.freeze({
            enabled,
            gatewayUrl,
            apiKey: String(deliveryConfig.apiKey || '').trim(),
            appId: String(deliveryConfig.appId || '').trim() || null,
        }),
    });
}

export async function sendPushNotification(configOrDescriptor = {}, payload = {}) {
    if (isPushDescriptor(configOrDescriptor)) {
        if (!configOrDescriptor.ready) {
            return { success: false, skipped: true, reason: configOrDescriptor.reason || 'not_ready' };
        }
        return sendGatewayPush(configOrDescriptor.request, configOrDescriptor.provider, configOrDescriptor.payload);
    }

    const config = configOrDescriptor;
    if (!config?.enabled) {
        return { success: false, skipped: true, reason: 'push_disabled' };
    }
    if (!config?.gatewayUrl) {
        return { success: false, skipped: true, reason: 'missing_gateway_url' };
    }
    if (!config?.provider || config.provider === PUSH_PROVIDER.NONE) {
        return { success: false, skipped: true, reason: 'missing_provider' };
    }

    return sendGatewayPush(
        {
            gatewayUrl: config.gatewayUrl,
            apiKey: config.apiKey,
            appId: config.appId || null,
        },
        config.provider,
        payload
    );
}

function isPushDescriptor(value) {
    return Boolean(value && typeof value === 'object' && value.request && value.payload && 'ready' in value);
}

async function sendGatewayPush(request = {}, provider, payload = {}) {
    const response = await fetch(request.gatewayUrl, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(request.apiKey ? { Authorization: `Bearer ${request.apiKey}` } : {}),
        },
        body: JSON.stringify({
            provider,
            senderName: payload.senderName,
            icon: payload.icon,
            title: payload.title,
            body: payload.body,
            deepLinkUrl: payload.deepLinkUrl,
            topic: payload.topic,
            priority: payload.priority,
            appId: request.appId || null,
        }),
    });

    if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        throw new Error(`Push gateway error (${response.status}): ${errorBody || response.statusText}`);
    }

    const data = await response.json().catch(() => ({}));
    return {
        success: true,
        provider,
        requestId: data.id || data.requestId || null,
    };
}

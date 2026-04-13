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

export async function sendPushNotification(config = {}, payload = {}) {
    if (!config?.enabled) {
        return { success: false, skipped: true, reason: 'push_disabled' };
    }
    if (!config?.gatewayUrl) {
        return { success: false, skipped: true, reason: 'missing_gateway_url' };
    }
    if (!config?.provider || config.provider === PUSH_PROVIDER.NONE) {
        return { success: false, skipped: true, reason: 'missing_provider' };
    }

    const response = await fetch(config.gatewayUrl, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        },
        body: JSON.stringify({
            provider: config.provider,
            senderName: payload.senderName,
            icon: payload.icon,
            title: payload.title,
            body: payload.body,
            deepLinkUrl: payload.deepLinkUrl,
            topic: payload.topic,
            priority: payload.priority,
            appId: config.appId || null,
        }),
    });

    if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        throw new Error(`Push gateway error (${response.status}): ${errorBody || response.statusText}`);
    }

    const data = await response.json().catch(() => ({}));
    return {
        success: true,
        provider: config.provider,
        requestId: data.id || data.requestId || null,
    };
}

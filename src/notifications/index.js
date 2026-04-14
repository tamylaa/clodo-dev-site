/**
 * Notification dispatcher
 * Routes recommendations to appropriate channels (Email, WhatsApp, Slack)
 */

import { formatEmailNotification, formatEmailNotificationPlainText } from './email-formatter.js';
import { sendEmailNotification } from '@internal/cloudflare-wl-platform/email';
import { formatWhatsAppNotification, sendWhatsAppNotification } from './whatsapp-sender.js';
import { sendSlackNotification } from './slack-sender.js';
import { createActionTracker } from '../ai/action-tracker.mjs';
import { resolveCommunications } from '../config/communications.mjs';
import { buildPushNotificationDescriptor, sendPushNotification } from './push-sender.mjs';

/**
 * Send recommendations via configured notification channels
 * @param {Object} env - Cloudflare environment
 * @param {import('../types/analysis.js').AIRecommendation[]} recommendations
 * @param {import('../types/analysis.js').ConsolidatedData} consolidatedData
 * @param {Object} contacts - Contact configuration
 */
export async function dispatchNotifications(env, recommendations, consolidatedData, contacts = {}) {
  console.log(
    `[Notification] Dispatching to ${recommendations.length} recommendations. Channels: email=${contacts.email?.enabled && contacts.email?.recipient ? 'YES' : 'NO'}, whatsapp=${contacts.whatsapp?.enabled ? 'YES' : 'NO'}, slack=${contacts.slack?.enabled ? 'YES' : 'NO'}`
  );

  const actionTracker = createActionTracker(env);
  const communications = resolveCommunications(
    contacts.communications || {},
    contacts.branding || contacts.brand || {}
  );
  const results = {
    email: null,
    whatsapp: null,
    slack: null,
    push: null,
    errors: [],
  };

  // NOTE: Recommendations are marked 'sent' AFTER at least one channel succeeds.
  // Previously they were marked before dispatch, causing permanently lost recs on failure.
  let anyChannelSucceeded = false;

  // Email notification
  if (contacts.email?.enabled && contacts.email?.recipient) {
    try {
      console.log(
        `[Notification] Preparing email for ${contacts.email.recipient} with ${recommendations.length} recommendations...`
      );

      // Pull branding/email config from contacts (set by caller from customer config)
      const branding = contacts.branding || {};
      const emailIdentity = contacts.emailIdentity || {};

      const htmlBody = formatEmailNotification(recommendations, consolidatedData, branding);
      const textBody = formatEmailNotificationPlainText(
        recommendations,
        consolidatedData,
        branding
      );

      const alertTemplate = communications.email?.templates?.alerts || {};
      const emailConfig = {
        provider: env.EMAIL_PROVIDER || emailIdentity.provider || 'brevo',
        apiKey: env.EMAIL_API_KEY,
        fromAddress: emailIdentity.fromAddress || contacts.email?.fromAddress || '',
        fromName: communications.email?.senderDisplayName || emailIdentity.fromName || '',
        subject:
          alertTemplate.subject ||
          emailIdentity.subject ||
          '',
        replyTo: communications.email?.replyToAddress || emailIdentity.replyTo || '',
      };

      if (!emailConfig.apiKey) {
        throw new Error('EMAIL_API_KEY secret is not set');
      }

      const emailResult = await sendEmailNotification(
        emailConfig,
        contacts.email.recipient,
        htmlBody,
        textBody,
        env
      );

      results.email = {
        success: true,
        recipient: contacts.email.recipient,
        provider: emailConfig.provider,
        messageId: emailResult.messageId,
      };
      anyChannelSucceeded = true;

      console.log(`✅ Email sent to ${contacts.email.recipient}`);
    } catch (error) {
      console.error('❌ Email notification failed:', error.message);
      results.errors.push({
        channel: 'email',
        error: error.message,
      });
    }
  }

  // WhatsApp notification
  if (contacts.whatsapp?.enabled && contacts.whatsapp?.phoneNumber) {
    try {
      const message = formatWhatsAppNotification(recommendations, consolidatedData);

      const whatsappConfig = {
        twilioAccountSid: env.TWILIO_ACCOUNT_SID,
        twilioAuthToken: env.TWILIO_AUTH_TOKEN,
        twilioPhoneNumber: env.TWILIO_WHATSAPP_NUMBER,
      };

      const whatsappResult = await sendWhatsAppNotification(
        whatsappConfig,
        contacts.whatsapp.phoneNumber,
        message
      );

      results.whatsapp = {
        success: true,
        recipient: contacts.whatsapp.phoneNumber,
        provider: 'twilio',
        messageSid: whatsappResult.messageSid,
      };
      anyChannelSucceeded = true;

      console.log(`✅ WhatsApp sent to ${contacts.whatsapp.phoneNumber}`);
    } catch (error) {
      console.error('❌ WhatsApp notification failed:', error.message);
      results.errors.push({
        channel: 'whatsapp',
        error: error.message,
      });
    }
  }

  // Push notification
  if (communications.push?.enabled && contacts.push?.enabled !== false) {
    try {
      const pushDescriptor = buildPushNotificationDescriptor({
        recommendations,
        consolidatedData,
        communications,
        deliveryConfig: {
          enabled: communications.push.enabled,
          provider: communications.push.provider,
          gatewayUrl:
            contacts.push?.gatewayUrl ||
            contacts.push?.endpointUrl ||
            env.PUSH_GATEWAY_URL ||
            '',
          apiKey: contacts.push?.apiKey || env.PUSH_GATEWAY_API_KEY || '',
          appId: communications.push.mobileAppId || contacts.push?.appId || '',
        },
      });

      if (!pushDescriptor.ready) {
        results.push = {
          success: false,
          skipped: true,
          provider: pushDescriptor.provider,
          reason: pushDescriptor.reason,
        };
      } else {
        const pushResult = await sendPushNotification(pushDescriptor);

        results.push = {
          success: true,
          provider: pushDescriptor.provider,
          senderName: pushDescriptor.payload.senderName,
          requestId: pushResult.requestId || null,
        };
        anyChannelSucceeded = true;

        console.log(`✅ Push notification sent via ${pushDescriptor.provider}`);
      }
    } catch (error) {
      console.error('❌ Push notification failed:', error.message);
      results.errors.push({
        channel: 'push',
        error: error.message,
      });
    }
  }

  // Slack notification
  if (contacts.slack?.enabled && contacts.slack?.webhookUrl) {
    try {
      await sendSlackNotification(contacts.slack.webhookUrl, recommendations, consolidatedData, {
        channel: contacts.slack.channel || '#analytics',
      });

      results.slack = {
        success: true,
        channel: contacts.slack.channel || '#analytics',
        provider: 'slack',
      };
      anyChannelSucceeded = true;

      console.log(`✅ Slack notification sent to ${contacts.slack.channel || '#analytics'}`);
    } catch (error) {
      console.error('❌ Slack notification failed:', error.message);
      results.errors.push({
        channel: 'slack',
        error: error.message,
      });
    }
  }

  // Mark recommendations as sent ONLY if at least one channel succeeded
  if (anyChannelSucceeded) {
    for (const rec of recommendations) {
      await actionTracker.updateRecommendationStatus(rec.id, {
        status: 'sent',
        sentAt: new Date().toISOString(),
      });
    }
  } else if (results.errors.length > 0) {
    console.warn(
      `[Notification] All ${results.errors.length} channel(s) failed — recommendations NOT marked as sent (will retry next cycle)`
    );
  }

  return results;
}

/**
 * Parse contacts from environment variables
 */
export function parseContactsFromEnv(env) {
  return {
    email: {
      enabled: env.NOTIFY_EMAIL === 'true',
      recipient: env.WEBMASTER_EMAIL,
    },
    whatsapp: {
      enabled: env.NOTIFY_WHATSAPP === 'true',
      phoneNumber: env.WEBMASTER_WHATSAPP,
    },
    slack: {
      enabled: env.NOTIFY_SLACK === 'true',
      webhookUrl: env.SLACK_WEBHOOK_URL,
      channel: env.SLACK_CHANNEL,
    },
    push: {
      enabled: env.NOTIFY_PUSH === 'true',
      gatewayUrl: env.PUSH_GATEWAY_URL,
      appId: env.PUSH_APP_ID,
    },
  };
}

/**
 * Send test notification to verify setup
 */
export async function sendTestNotification(env, channel = 'all') {
  const testData = {
    timestamp: new Date().toISOString(),
    period: {
      start: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      end: new Date().toISOString().split('T')[0],
    },
    summary: {
      topPerformingPages: ['/blog/cloudflare-workers', '/docs/api'],
      lowPerformingPages: ['/pricing', '/about'],
      topQueries: ['cloudflare workers', 'api documentation'],
      trafficTrend: 'increasing',
      avgCTR: 0.034,
      avgPosition: 5.2,
    },
  };

  const testRecommendations = [
    {
      type: 'seo',
      priority: 'high',
      title: 'Test: Improve title tags for high-impression queries',
      description: 'You have 8 queries with high impressions but low CTR',
      context: {},
      recommendations: [
        {
          action: 'Update title tags to include target keyword',
          rationale: 'Better CTR',
          expectedImpact: '+15% CTR',
          complexity: 'low',
        },
      ],
    },
  ];

  const contacts = parseContactsFromEnv(env);

  if (channel === 'all' || channel === 'email') {
    console.log('📧 Sending test email...');
    try {
      await dispatchNotifications(env, testRecommendations, testData, {
        email: contacts.email,
      });
      console.log('✅ Test email sent');
    } catch (error) {
      console.error('❌ Test email failed:', error.message);
    }
  }

  if (channel === 'all' || channel === 'whatsapp') {
    console.log('💬 Sending test WhatsApp...');
    try {
      await dispatchNotifications(env, testRecommendations, testData, {
        whatsapp: contacts.whatsapp,
      });
      console.log('✅ Test WhatsApp sent');
    } catch (error) {
      console.error('❌ Test WhatsApp failed:', error.message);
    }
  }

  if (channel === 'all' || channel === 'slack') {
    console.log('🔔 Sending test Slack...');
    try {
      await dispatchNotifications(env, testRecommendations, testData, {
        slack: contacts.slack,
      });
      console.log('✅ Test Slack sent');
    } catch (error) {
      console.error('❌ Test Slack failed:', error.message);
    }
  }
}

export default {
  dispatchNotifications,
  parseContactsFromEnv,
  sendTestNotification,
};

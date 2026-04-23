/**
 * Share Email — Server-side email sharing for task share links.
 *
 * Uses the existing email-sender infrastructure (Brevo/SendGrid/Mailgun/Resend)
 * to send a branded share notification to a specified recipient.
 *
 * @module sharing/share-email
 */

import { sendEmailNotification } from '@internal/cloudflare-wl-platform/email';
import { t } from '../i18n/index.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { emitShareEvent } from './share-events.mjs';

/**
 * Handle POST /api/share-email
 *
 * Requires authenticated session. Sends a share link via email.
 *
 * @param {Request} request
 * @param {object} env
 * @param {string} userEmail - Authenticated sender email
 * @returns {Response}
 */
export async function handleShareEmail(request, env, userEmail, ctx = null) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
    }
    const { to, shareUrl, taskTitle, taskId } = body;

    // Validate inputs
    if (!to || !to.includes('@')) {
      return Response.json({ ok: false, error: 'Valid email address required' }, { status: 400 });
    }
    if (!shareUrl) {
      return Response.json({ ok: false, error: 'Share URL required' }, { status: 400 });
    }

    // Rate limit: max 10 share emails per hour per user
    const rateLimitKey = `share-email:${userEmail}:${Math.floor(Date.now() / 3600000)}`;
    const kv = env.KV_ANALYTICS || env.ANALYTICS_KV;
    const count = parseInt((await kv?.get(rateLimitKey)) || '0', 10);
    if (count >= 10) {
      return Response.json(
        { ok: false, error: 'Email rate limit reached. Try again later.' },
        { status: 429 }
      );
    }
    await kv?.put(rateLimitKey, String(count + 1), { expirationTtl: 3600 });

    // Build email
    const senderName = userEmail.split('@')[0];
    const subject = t('share.channel.emailSubject', {
      title: (taskTitle || 'SEO Task').substring(0, 60),
    });

    // Send via configured provider — use brand defaults for verified sender address
    const brand = resolveBrand(env);
    const htmlBody = buildShareEmailHTML(senderName, userEmail, taskTitle, shareUrl, brand);
    const textBody = buildShareEmailText(senderName, taskTitle, shareUrl, brand);
    const emailConfig = {
      provider: env.EMAIL_PROVIDER || 'brevo',
      apiKey: env.EMAIL_API_KEY,
      fromAddress: env.EMAIL_FROM || brand.emailFromAddr || `noreply@${new URL(shareUrl).hostname}`,
      fromName: env.EMAIL_FROM_NAME || brand.emailFromName || 'AXEO',
      subject,
      tags: ['share', 'task-share'],
    };

    if (!emailConfig.apiKey) {
      return Response.json({ ok: false, error: 'Email not configured' }, { status: 503 });
    }

    // Offload delivery + event tracking out of the response critical path
    const deliverAndTrack = () =>
      sendEmailNotification(emailConfig, to, htmlBody, textBody, env).then(() =>
        emitShareEvent(env, 'share.email_sent', {
          sender: userEmail,
          recipient: to,
          taskId: taskId || null,
          taskTitle: (taskTitle || '').substring(0, 80),
          shareUrl,
        }).catch(() => {
          /* non-critical */
        })
      );

    if (ctx?.waitUntil) {
      ctx.waitUntil(
        deliverAndTrack().catch((err) =>
          console.error('[share-email] Async delivery failed:', err.message)
        )
      );
    } else {
      await deliverAndTrack();
    }

    return Response.json({ ok: true });
  } catch (err) {
    console.error('[share-email] Failed:', err.message);
    return Response.json({ ok: false, error: 'Email delivery failed' }, { status: 500 });
  }
}

/**
 * Build branded HTML email for share notification.
 */
function buildShareEmailHTML(senderName, senderEmail, taskTitle, shareUrl, brand = resolveBrand()) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
<div style="max-width:520px;margin:32px auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
  <div style="padding:24px 32px;border-bottom:1px solid #eee;">
    <div style="font-size:24px;font-weight:700;color:#1a1a1a;">📊 Task Shared With You</div>
  </div>
  <div style="padding:28px 32px;">
    <p style="margin:0 0 8px;color:#666;font-size:14px;">${escHTML(senderName)} shared an SEO task with you:</p>
    <div style="margin:16px 0;padding:16px 20px;background:#f8fafc;border-left:4px solid #3b82f6;border-radius:4px;">
      <div style="font-weight:600;font-size:16px;color:#1a1a1a;">${escHTML(taskTitle || 'SEO Task')}</div>
    </div>
    <a href="${escHTML(shareUrl)}" style="display:inline-block;margin:20px 0 16px;padding:12px 28px;background:#3b82f6;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;font-size:15px;">View Task →</a>
    <p style="margin:20px 0 0;font-size:12px;color:#999;">Or copy this link: <a href="${escHTML(shareUrl)}" style="color:#3b82f6;word-break:break-all;">${escHTML(shareUrl)}</a></p>
  </div>
  <div style="padding:16px 32px;background:#f8fafc;border-top:1px solid #eee;font-size:11px;color:#999;">
    Sent by ${escHTML(senderEmail)} via ${escHTML(brand.productName || brand.emailFromName || 'your branded workspace')}
  </div>
</div>
</body>
</html>`;
}

/**
 * Build plain text email for share notification.
 */
function buildShareEmailText(senderName, taskTitle, shareUrl, brand = resolveBrand()) {
  return `${senderName} shared an SEO task with you:

${taskTitle || 'SEO Task'}

View the task here:
${shareUrl}

---
Sent via ${brand.productName || 'Visibility Engine'}`;
}

/** HTML-escape helper */
function escHTML(s) {
  if (!s) {
    return '';
  }
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

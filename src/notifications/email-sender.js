/**
 * Email sender integration with SendGrid / Brevo / Mailgun
 * Sends formatted email notifications to webmaster
 */

/**
 * Send email notification
 * @param {Object} config - Email configuration
 * @param {string} config.provider - 'sendgrid' | 'brevo' | 'mailgun' | 'smtp'
 * @param {string} config.apiKey - Provider API key
 * @param {string} [config.fromAddress] - Sender email address
 * @param {string} [config.fromName] - Sender display name
 * @param {string} [config.subject] - Email subject line
 * @param {string} recipientEmail - Email to send to
 * @param {string} htmlBody - HTML email body
 * @param {string} textBody - Plain text email body
 * @param {Object} env - Cloudflare environment
 */
export async function sendEmailNotification(config, recipientEmail, htmlBody, textBody, _env) {
  const senderConfig = {
    fromAddress: config.fromAddress || '',
    fromName: config.fromName || '',
    subject: config.subject || '',
  };

  if (!senderConfig.fromAddress) {
    console.warn('[EmailSender] No fromAddress configured — email may be rejected by provider');
  }
  try {
    switch (config.provider?.toLowerCase()) {
      case 'sendgrid':
        return await sendViaSendGrid(config.apiKey, recipientEmail, htmlBody, textBody, senderConfig);
      case 'brevo':
        return await sendViaBrevo(config.apiKey, recipientEmail, htmlBody, textBody, senderConfig);
      case 'mailgun':
        return await sendViaMailgun(config.apiKey, config.domain, recipientEmail, htmlBody, textBody, senderConfig);
      case 'resend':
        return await sendViaResend(config.apiKey, recipientEmail, htmlBody, textBody, senderConfig);
      default:
        throw new Error(`Unknown email provider: ${config.provider}`);
    }
  } catch (error) {
    console.error(`Email send failed: ${error.message}`);
    throw error;
  }
}

/**
 * Send via SendGrid API
 */
async function sendViaSendGrid(apiKey, recipientEmail, htmlBody, textBody, sender = {}) {
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      personalizations: [{
        to: [{ email: recipientEmail }],
        subject: sender.subject || 'Analytics Report'
      }],
      from: {
        email: sender.fromAddress || 'noreply@' + (recipientEmail.split('@')[1] || 'example.com'),
        name: sender.fromName || 'Analytics'
      },
      content: [
        { type: 'text/plain', value: textBody },
        { type: 'text/html', value: htmlBody }
      ],
      trackingSettings: {
        clickTracking: { enable: true },
        openTracking: { enable: true }
      }
    })
  });

  if (!response.ok) {
    throw new Error(`SendGrid error: ${response.statusText}`);
  }

  return { success: true, provider: 'sendgrid', messageId: response.headers.get('X-Message-Id') };
}

/**
 * Send via Brevo API
 */
async function sendViaBrevo(apiKey, recipientEmail, htmlBody, textBody, sender = {}) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      to: [{ email: recipientEmail }],
      sender: {
        name: sender.fromName || 'Analytics',
        email: sender.fromAddress || 'noreply@' + (recipientEmail.split('@')[1] || 'example.com')
      },
      subject: sender.subject || 'Analytics Report',
      htmlContent: htmlBody,
      textContent: textBody,
      tags: sender.tags || ['analytics', 'notification'],
      trackingEnabled: true
    })
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => 'no body');
    throw new Error(`Brevo error (${response.status}): ${response.statusText} — ${errorBody}`);
  }

  const data = await response.json();
  return { success: true, provider: 'brevo', messageId: data.messageId };
}

/**
 * Send via Mailgun API
 */
async function sendViaMailgun(apiKey, domain, recipientEmail, htmlBody, textBody, sender = {}) {
  const formData = new FormData();
  formData.append('from', `${sender.fromName || 'Analytics'} <${sender.fromAddress || ('noreply@' + domain)}>`);
  formData.append('to', recipientEmail);
  formData.append('subject', sender.subject || 'Analytics Report');
  formData.append('text', textBody);
  formData.append('html', htmlBody);
  formData.append('o:tracking', 'yes');
  formData.append('o:tracking-clicks', 'yes');
  formData.append('o:tracking-opens', 'yes');

  const response = await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${btoa(`api:${apiKey}`)}`
    },
    body: formData
  });

  if (!response.ok) {
    throw new Error(`Mailgun error: ${response.statusText}`);
  }

  const data = await response.json();
  return { success: true, provider: 'mailgun', messageId: data.id };
}

/**
 * Send via Resend API (modern, simple alternative)
 */
async function sendViaResend(apiKey, recipientEmail, htmlBody, textBody, sender = {}) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: `${sender.fromName || 'Analytics'} <${sender.fromAddress || 'noreply@' + (recipientEmail.split('@')[1] || 'example.com')}>`,
      to: recipientEmail,
      subject: sender.subject || 'Analytics Report',
      html: htmlBody,
      text: textBody,
      tags: [
        { name: 'category', value: 'analytics' },
        { name: 'type', value: 'recommendations' }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`Resend error: ${response.statusText}`);
  }

  const data = await response.json();
  return { success: true, provider: 'resend', messageId: data.id };
}

export default {
  sendEmailNotification,
  sendViaSendGrid,
  sendViaBrevo,
  sendViaMailgun,
  sendViaResend
};

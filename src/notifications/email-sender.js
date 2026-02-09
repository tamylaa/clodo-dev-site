/**
 * Email sender integration with SendGrid / Brevo / Mailgun
 * Sends formatted email notifications to webmaster
 */

/**
 * Send email notification
 * @param {Object} config - Email configuration
 * @param {string} config.provider - 'sendgrid' | 'brevo' | 'mailgun' | 'smtp'
 * @param {string} config.apiKey - Provider API key
 * @param {string} recipientEmail - Email to send to
 * @param {string} htmlBody - HTML email body
 * @param {string} textBody - Plain text email body
 * @param {Object} env - Cloudflare environment
 */
export async function sendEmailNotification(config, recipientEmail, htmlBody, textBody, _env) {
  try {
    switch (config.provider?.toLowerCase()) {
      case 'sendgrid':
        return await sendViaSendGrid(config.apiKey, recipientEmail, htmlBody, textBody);
      case 'brevo':
        return await sendViaBrevo(config.apiKey, recipientEmail, htmlBody, textBody);
      case 'mailgun':
        return await sendViaMailgun(config.apiKey, config.domain, recipientEmail, htmlBody, textBody);
      case 'resend':
        return await sendViaResend(config.apiKey, recipientEmail, htmlBody, textBody);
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
async function sendViaSendGrid(apiKey, recipientEmail, htmlBody, textBody) {
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      personalizations: [{
        to: [{ email: recipientEmail }],
        subject: '📊 Daily SEO Analytics Report - Clodo'
      }],
      from: {
        email: 'analytics@clodo.dev',
        name: 'Clodo Analytics'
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
async function sendViaBrevo(apiKey, recipientEmail, htmlBody, textBody) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      to: [{ email: recipientEmail }],
      sender: {
        name: 'Clodo Analytics',
        email: 'analytics@clodo.dev'
      },
      subject: '📊 Daily SEO Analytics Report - Clodo',
      htmlContent: htmlBody,
      textContent: textBody,
      tags: ['analytics', 'daily-report'],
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
async function sendViaMailgun(apiKey, domain, recipientEmail, htmlBody, textBody) {
  const formData = new FormData();
  formData.append('from', 'Clodo Analytics <analytics@' + domain + '>');
  formData.append('to', recipientEmail);
  formData.append('subject', '📊 Daily SEO Analytics Report - Clodo');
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
async function sendViaResend(apiKey, recipientEmail, htmlBody, textBody) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: 'Clodo Analytics <analytics@clodo.dev>',
      to: recipientEmail,
      subject: '📊 Daily SEO Analytics Report - Clodo',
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

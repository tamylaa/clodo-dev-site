/**
 * WhatsApp notification sender via Twilio
 * Sends formatted recommendations to WhatsApp
 */

/**
 * Send WhatsApp notification via Twilio
 * @param {Object} config - Twilio configuration
 * @param {string} config.twilioAccountSid - Twilio Account SID
 * @param {string} config.twilioAuthToken - Twilio Auth Token
 * @param {string} config.twilioPhoneNumber - Twilio WhatsApp number (format: whatsapp:+1234567890)
 * @param {string} recipientPhoneNumber - Recipient WhatsApp number (format: whatsapp:+1234567890)
 * @param {string} message - Message text
 */
export async function sendWhatsAppNotification(config, recipientPhoneNumber, message) {
  const { twilioAccountSid, twilioAuthToken, twilioPhoneNumber } = config;

  if (!twilioAccountSid || !twilioAuthToken) {
    throw new Error('Twilio credentials not configured');
  }

  const auth = btoa(`${twilioAccountSid}:${twilioAuthToken}`);

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        From: twilioPhoneNumber,
        To: recipientPhoneNumber,
        Body: message
      }).toString()
    }
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Twilio error: ${error.message}`);
  }

  const data = await response.json();
  return { 
    success: true, 
    provider: 'twilio-whatsapp',
    messageSid: data.sid,
    status: data.status
  };
}

/**
 * Format recommendations for WhatsApp (concise, mobile-friendly)
 */
export function formatWhatsAppNotification(recommendations, consolidatedData) {
  const { summary } = consolidatedData;
  
  // Get top issues and wins
  const critical = recommendations.filter(r => r.priority === 'critical').slice(0, 2);
  const high = recommendations.filter(r => r.priority === 'high').slice(0, 2);
  
  let message = `📊 *Weekly SEO Report*\n\n`;
  
  message += `📈 *Performance*\n`;
  message += `CTR: ${(summary.avgCTR * 100).toFixed(1)}% | Position: #${summary.avgPosition.toFixed(1)}\n`;
  message += `Trend: ${summary.trafficTrend}\n\n`;

  if (critical.length > 0) {
    message += `🚨 *Critical (Fix Now)*\n`;
    critical.forEach(r => {
      message += `• ${r.title}\n`;
    });
    message += '\n';
  }

  if (high.length > 0) {
    message += `⚠️ *High Priority*\n`;
    high.forEach(r => {
      message += `• ${r.title}\n`;
    });
    message += '\n';
  }

  message += `👉 Check email for full details & action items`;

  return message;
}

/**
 * Send multi-part WhatsApp messages with templates
 */
export async function sendWhatsAppTemplateNotification(config, recipientPhoneNumber, templateName, variables) {
  const { twilioAccountSid, twilioAuthToken } = config;

  if (!twilioAccountSid || !twilioAuthToken) {
    throw new Error('Twilio credentials not configured');
  }

  const auth = btoa(`${twilioAccountSid}:${twilioAuthToken}`);

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        From: config.twilioPhoneNumber,
        To: recipientPhoneNumber,
        ContentSid: templateName,  // Twilio content template SID
        ContentVariables: JSON.stringify(variables)
      }).toString()
    }
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Twilio error: ${error.message}`);
  }

  const data = await response.json();
  return {
    success: true,
    provider: 'twilio-whatsapp-template',
    messageSid: data.sid,
    status: data.status
  };
}

export default {
  sendWhatsAppNotification,
  formatWhatsAppNotification,
  sendWhatsAppTemplateNotification
};

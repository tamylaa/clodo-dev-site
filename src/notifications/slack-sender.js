/**
 * Slack notification sender
 * Sends recommendations to Slack channel or user DM
 */

/**
 * Send Slack notification
 * @param {string} webhookUrl - Slack webhook URL or bot token
 * @param {Object} recommendations - AI recommendations
 * @param {Object} consolidatedData - Consolidated analytics data
 * @param {Object} options - Options (channel, threadTs, etc.)
 */
export async function sendSlackNotification(webhookUrl, recommendations, consolidatedData, options = {}) {
  const { summary, period } = consolidatedData;

  // Build Slack message blocks
  const blocks = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: '📊 Weekly SEO Recommendations',
        emoji: true
      }
    },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `*Period:* ${period.start} to ${period.end}`
        }
      ]
    },
    {
      type: 'divider'
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*📈 Current Metrics*\n• *CTR:* ${(summary.avgCTR * 100).toFixed(2)}%\n• *Avg Position:* #${summary.avgPosition.toFixed(1)}\n• *Trend:* ${getTrendEmoji(summary.trafficTrend)} ${summary.trafficTrend}`
      }
    }
  ];

  // Add critical recommendations
  const critical = recommendations.filter(r => r.priority === 'critical');
  if (critical.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*🚨 Critical Issues*`
      }
    });
    
    critical.slice(0, 5).forEach(rec => {
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*${rec.title}*\n${rec.description}\n_Type: ${rec.type}_`
        }
      });
    });
  }

  // Add high priority recommendations
  const high = recommendations.filter(r => r.priority === 'high');
  if (high.length > 0) {
    blocks.push({
      type: 'divider'
    });
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*⚠️ High Priority (${high.length} items)*`
      }
    });

    high.slice(0, 3).forEach(rec => {
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `• ${rec.title}`
        }
      });
    });

    if (high.length > 3) {
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `_+${high.length - 3} more high priority items_`
        }
      });
    }
  }

  // Add action button
  blocks.push({
    type: 'divider'
  });
  blocks.push({
    type: 'section',
    text: {
      type: 'mrkdwn',
      text: '💡 Check your email for detailed recommendations and action items.'
    }
  });

  // Build the request
  const payload = {
    blocks,
    text: 'Weekly SEO Recommendations', // Fallback text
    ...options
  };

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Slack error: ${response.statusText}`);
  }

  return {
    success: true,
    provider: 'slack',
    channel: options.channel || 'webhook'
  };
}

/**
 * Send direct message to Slack user
 */
export async function sendSlackDirectMessage(botToken, userId, consolidatedData, recommendations) {
  // Open direct message channel
  const openDmResponse = await fetch('https://slack.com/api/conversations.open', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${botToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ users: userId })
  });

  if (!openDmResponse.ok) {
    throw new Error('Failed to open Slack DM');
  }

  const dmData = await openDmResponse.json();
  if (!dmData.ok) {
    throw new Error(`Slack API error: ${dmData.error}`);
  }

  const channelId = dmData.channel.id;

  // Send message
  return sendSlackNotification(botToken, recommendations, consolidatedData, {
    channel: channelId,
    asUser: true
  });
}

/**
 * Get trend emoji
 */
function getTrendEmoji(trend) {
  switch (trend) {
    case 'increasing': return '📈';
    case 'decreasing': return '📉';
    default: return '➡️';
  }
}

/**
 * Format recommendations as plain text for Slack message
 */
export function formatSlackText(recommendations, _consolidatedData) {
  const critical = recommendations.filter(r => r.priority === 'critical');
  const high = recommendations.filter(r => r.priority === 'high');
  
  let text = '📊 Weekly SEO Report\n';
  
  if (critical.length > 0) {
    text += `\n🚨 Critical (${critical.length}): `;
    text += critical.slice(0, 2).map(r => r.title).join(', ');
  }
  
  if (high.length > 0) {
    text += `\n⚠️ High Priority (${high.length}): Check email for details`;
  }
  
  return text;
}

export default {
  sendSlackNotification,
  sendSlackDirectMessage,
  formatSlackText
};

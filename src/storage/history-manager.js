/**
 * History manager for KV storage
 * Stores analysis results and notification history
 */

import { TTL } from '../config/ttl.mjs';

/**
 * Store analysis result in KV
 * @param {Object} kv - Cloudflare KV binding
 * @param {import('../types/analysis.js').AIAnalysisResult} analysisResult
 * @param {Object} options - Storage options
 * @returns {Promise<string>} - Result ID
 */
export async function storeAnalysisResult(kv, analysisResult, options = {}) {
  const {
    namespace: _namespace = 'analytics',
    ttl = TTL.ACTIONS  // 30 days default
  } = options;

  const resultId = analysisResult.consolidatedDataId || generateId();
  const key = `analysis:${resultId}`;

  const metadata = {
    ...analysisResult,
    storedAt: new Date().toISOString(),
    recommendationCount: analysisResult.recommendations.length
  };

  await kv.put(key, JSON.stringify(metadata), {
    expirationTtl: ttl,
    metadata: {
      type: 'analysis-result',
      timestamp: new Date().toISOString(),
      model: analysisResult.model
    }
  });

  return resultId;
}

/**
 * Retrieve analysis result from KV
 */
export async function getAnalysisResult(kv, resultId) {
  const key = `analysis:${resultId}`;
  const result = await kv.get(key, 'json');
  return result;
}

/**
 * Store notification delivery record
 */
export async function storeNotificationRecord(kv, notificationRecord, options = {}) {
  const {
    ttl = TTL.PAGESPEED_HISTORY  // 90 days
  } = options;

  const recordId = generateId();
  const key = `notification:${recordId}`;

  const record = {
    ...notificationRecord,
    recordedAt: new Date().toISOString(),
    id: recordId
  };

  await kv.put(key, JSON.stringify(record), {
    expirationTtl: ttl,
    metadata: {
      type: 'notification',
      channel: notificationRecord.channel,
      status: notificationRecord.status
    }
  });

  return recordId;
}

/**
 * Get delivery history for a specific channel
 */
export async function getNotificationHistory(kv, channel, limit = 10) {
  // This is a simplified version - Cloudflare KV doesn't support complex queries
  // In production, consider using Durable Objects or a database for querying
  const prefix = `notification:`;
  const list = await kv.list({ prefix, limit: 100 });

  const results = [];
  for (const item of list.keys) {
    const record = await kv.get(item.name, 'json');
    if (record && record.channel === channel) {
      results.push(record);
    }
    if (results.length >= limit) {break;}
  }

  return results.sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));
}

/**
 * Store consolidated data snapshot
 */
export async function storeConsolidatedData(kv, consolidatedData, options = {}) {
  const {
    ttl = TTL.CONSOLIDATED_DATA,  // 7 days
    asLatest = true
  } = options;

  const dataId = generateId();
  const timestamp = new Date().toISOString();

  const data = {
    ...consolidatedData,
    dataId,
    timestamp
  };

  // Store timestamped version
  const key = `consolidated:${dataId}`;
  await kv.put(key, JSON.stringify(data), {
    expirationTtl: ttl,
    metadata: {
      type: 'consolidated-data',
      timestamp,
      sourceCount: consolidatedData.metadata.sourceCount
    }
  });

  // Optionally store as "latest" for quick retrieval
  if (asLatest) {
    await kv.put('consolidated:latest', JSON.stringify(data), {
      expirationTtl: ttl,
      metadata: {
        type: 'consolidated-data-latest',
        timestamp
      }
    });
  }

  return dataId;
}

/**
 * Get latest consolidated data
 */
export async function getLatestConsolidatedData(kv) {
  return await kv.get('consolidated:latest', 'json');
}

/**
 * Store execution log entry
 */
export async function logExecution(kv, executionLog, options = {}) {
  const {
    ttl = TTL.ACTIONS  // 30 days
  } = options;

  const logId = generateId();
  const key = `execution:${logId}`;

  const log = {
    ...executionLog,
    logId,
    timestamp: new Date().toISOString()
  };

  await kv.put(key, JSON.stringify(log), {
    expirationTtl: ttl,
    metadata: {
      type: 'execution-log',
      status: executionLog.status,
      timestamp: log.timestamp
    }
  });

  return logId;
}

/**
 * Get execution history
 */
export async function getExecutionHistory(kv, limit = 20) {
  const list = await kv.list({ prefix: 'execution:', limit: 100 });
  const results = [];

  for (const item of list.keys) {
    const log = await kv.get(item.name, 'json');
    if (log) {
      results.push(log);
    }
    if (results.length >= limit) {break;}
  }

  return results.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}

/**
 * Get summary statistics
 */
export async function getSummaryStats(kv) {
  const stats = {
    totalAnalyses: 0,
    totalNotifications: 0,
    notificationsByChannel: {},
    lastExecution: null,
    storageUsed: 0
  };

  try {
    // Count analyses
    const analyses = await kv.list({ prefix: 'analysis:', limit: 1000 });
    stats.totalAnalyses = analyses.keys.length;

    // Count notifications
    const notifications = await kv.list({ prefix: 'notification:', limit: 1000 });
    stats.totalNotifications = notifications.keys.length;

    // Get last execution
    const executions = await kv.list({ prefix: 'execution:', limit: 1 });
    if (executions.keys.length > 0) {
      const latest = await kv.get(executions.keys[0].name, 'json');
      stats.lastExecution = latest?.timestamp;
    }
  } catch (error) {
    console.error('Error getting stats:', error.message);
  }

  return stats;
}

/**
 * Clear old data (maintenance)
 */
export async function cleanupExpiredData(kv, options = {}) {
  const { dryRun = false } = options;
  
  const stats = {
    deleted: 0,
    errors: 0,
    dryRun
  };

  // KV handles expiration automatically, but we can implement manual cleanup if needed
  console.log(`Cleanup ${dryRun ? 'simulated' : 'executed'}`);
  
  return stats;
}

/**
 * Generate unique ID
 */
function generateId() {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export default {
  storeAnalysisResult,
  getAnalysisResult,
  storeNotificationRecord,
  getNotificationHistory,
  storeConsolidatedData,
  getLatestConsolidatedData,
  logExecution,
  getExecutionHistory,
  getSummaryStats,
  cleanupExpiredData
};

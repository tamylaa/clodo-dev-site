export class AnalyticsConfigManager {
  constructor(env) {
    this.env = env;
    this.storage = env.KV_CONFIG || env.KV_ANALYTICS;
  }

  getDefaultConfig() {
    return {
      siteUrl: '',
      notificationChannels: {
        email: true,
        whatsapp: false,
        slack: false
      },
      dataSources: {
        gsc: true,
        bing: true,
        cloudflare: true
      },
      thresholds: {
        minImpressions: 1000,
        minClicks: 10,
        ctrThreshold: 0.01,
        positionThreshold: 20
      },
      schedule: {
        frequency: 'weekly',
        time: '09:00',
        timezone: 'UTC'
      },
      contacts: [],
      features: {
        predictiveAnalytics: true,
        trendAnalysis: true,
        competitiveAnalysis: false,
        realTimeUpdates: false
      },
      performance: {
        cacheEnabled: true,
        cacheTtl: 3600,
        parallelProcessing: true,
        timeout: 30000
      }
    };
  }

  async getConfig(siteId) {
    try {
      const configKey = `config:${siteId}`;
      const configData = await this.storage.get(configKey);
      if (!configData) {
        return null;
      }
      return JSON.parse(configData);
    } catch (error) {
      console.error('Error loading config:', error);
      return null;
    }
  }

  async updateConfig(siteId, updates) {
    try {
      const existingConfig = await this.getConfig(siteId) || this.getDefaultConfig();
      const updatedConfig = { ...existingConfig, ...updates };

      const configKey = `config:${siteId}`;
      await this.storage.put(configKey, JSON.stringify(updatedConfig));

      return updatedConfig;
    } catch (error) {
      console.error('Error updating config:', error);
      throw error;
    }
  }

  async setConfig(siteId, config) {
    try {
      const configKey = `config:${siteId}`;
      await this.storage.put(configKey, JSON.stringify(config));
      return config;
    } catch (error) {
      console.error('Error setting config:', error);
      throw error;
    }
  }

  async deleteConfig(siteId) {
    try {
      const configKey = `config:${siteId}`;
      await this.storage.delete(configKey);
      return true;
    } catch (error) {
      console.error('Error deleting config:', error);
      throw error;
    }
  }

  async listConfigs() {
    // KV doesn't support listing keys directly, so we'll return a known set
    return ['default-site'];
  }

  // Helper methods for common config access
  async getSiteConfig(siteId) {
    const config = await this.getConfig(siteId);
    return config || this.getDefaultConfig();
  }

  async getNotificationChannels(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.notificationChannels;
  }

  async getDataSources(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.dataSources;
  }

  async getThresholds(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.thresholds;
  }

  async getSchedule(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.schedule;
  }

  async getContacts(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.contacts;
  }

  async getFeatures(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.features;
  }

  async getPerformanceSettings(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.performance;
  }

  // Dynamic configuration updates
  async updateNotificationChannels(siteId, channels) {
    return await this.updateConfig(siteId, { notificationChannels: channels });
  }

  async updateDataSources(siteId, sources) {
    return await this.updateConfig(siteId, { dataSources: sources });
  }

  async updateThresholds(siteId, thresholds) {
    return await this.updateConfig(siteId, { thresholds });
  }

  async updateSchedule(siteId, schedule) {
    return await this.updateConfig(siteId, { schedule });
  }

  async addContact(siteId, contact) {
    const config = await this.getSiteConfig(siteId);
    const contacts = [...config.contacts, contact];
    return await this.updateConfig(siteId, { contacts });
  }

  async removeContact(siteId, contactIndex) {
    const config = await this.getSiteConfig(siteId);
    const contacts = config.contacts.filter((_, index) => index !== contactIndex);
    return await this.updateConfig(siteId, { contacts });
  }

  async updateFeatures(siteId, features) {
    return await this.updateConfig(siteId, { features });
  }

  async updatePerformanceSettings(siteId, performance) {
    return await this.updateConfig(siteId, { performance });
  }

  // Validation helpers
  async validateConfig(config) {
    // Basic validation
    const requiredFields = ['siteUrl'];
    for (const field of requiredFields) {
      if (!config[field]) {
        return false;
      }
    }
    return true;
  }

  async isValidSiteConfig(siteId) {
    try {
      const config = await this.getConfig(siteId);
      return config && await this.validateConfig(config);
    } catch (error) {
      return false;
    }
  }

  // Bulk operations
  async bulkUpdateConfigs(updates) {
    const results = [];
    for (const [siteId, update] of Object.entries(updates)) {
      try {
        const result = await this.updateConfig(siteId, update);
        results.push({ siteId, success: true, result });
      } catch (error) {
        results.push({ siteId, success: false, error: error.message });
      }
    }
    return results;
  }

  async exportConfigs(siteIds = null) {
    const configs = {};
    const ids = siteIds || await this.listConfigs();

    for (const siteId of ids) {
      configs[siteId] = await this.getConfig(siteId);
    }

    return configs;
  }

  async importConfigs(configs) {
    const results = [];
    for (const [siteId, config] of Object.entries(configs)) {
      try {
        await this.setConfig(siteId, config);
        results.push({ siteId, success: true });
      } catch (error) {
        results.push({ siteId, success: false, error: error.message });
      }
    }
    return results;
  }

  // Configuration templates
  getConfigTemplates() {
    return {
      basic: {
        ...this.getDefaultConfig(),
        notificationChannels: { email: true, whatsapp: false, slack: false },
        dataSources: { gsc: true, bing: false, cloudflare: false },
        features: { predictiveAnalytics: false, trendAnalysis: false, competitiveAnalysis: false, realTimeUpdates: false }
      },
      advanced: {
        ...this.getDefaultConfig(),
        notificationChannels: { email: true, whatsapp: true, slack: true },
        dataSources: { gsc: true, bing: true, cloudflare: true },
        features: { predictiveAnalytics: true, trendAnalysis: true, competitiveAnalysis: true, realTimeUpdates: true }
      },
      enterprise: {
        ...this.getDefaultConfig(),
        notificationChannels: { email: true, whatsapp: true, slack: true },
        dataSources: { gsc: true, bing: true, cloudflare: true },
        thresholds: { minImpressions: 10000, minClicks: 100, ctrThreshold: 0.02, positionThreshold: 10 },
        features: { predictiveAnalytics: true, trendAnalysis: true, competitiveAnalysis: true, realTimeUpdates: true },
        performance: { cacheEnabled: true, cacheTtl: 1800, parallelProcessing: true, timeout: 60000 }
      }
    };
  }

  async applyTemplate(siteId, templateName) {
    const templates = this.getConfigTemplates();
    const template = templates[templateName];

    if (!template) {
      throw new Error(`Template '${templateName}' not found`);
    }

    return await this.setConfig(siteId, template);
  }

  // Helper methods for common config access
  async getSiteConfig(siteId) {
    const config = await this.getConfig(siteId);
    return config || this.getDefaultConfig();
  }

  async getNotificationChannels(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.notificationChannels;
  }

  async getDataSources(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.dataSources;
  }

  async getThresholds(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.thresholds;
  }

  async getSchedule(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.schedule;
  }

  async getContacts(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.contacts;
  }

  async getFeatures(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.features;
  }

  async getPerformanceSettings(siteId) {
    const config = await this.getSiteConfig(siteId);
    return config.performance;
  }

  // Dynamic configuration updates
  async updateNotificationChannels(siteId, channels) {
    return await this.updateConfig(siteId, { notificationChannels: channels });
  }

  async updateDataSources(siteId, sources) {
    return await this.updateConfig(siteId, { dataSources: sources });
  }

  async updateThresholds(siteId, thresholds) {
    return await this.updateConfig(siteId, { thresholds });
  }

  async updateSchedule(siteId, schedule) {
    return await this.updateConfig(siteId, { schedule });
  }

  async addContact(siteId, contact) {
    const config = await this.getSiteConfig(siteId);
    const contacts = [...config.contacts, contact];
    return await this.updateConfig(siteId, { contacts });
  }

  async removeContact(siteId, contactIndex) {
    const config = await this.getSiteConfig(siteId);
    const contacts = config.contacts.filter((_, index) => index !== contactIndex);
    return await this.updateConfig(siteId, { contacts });
  }

  async updateFeatures(siteId, features) {
    return await this.updateConfig(siteId, { features });
  }

  async updatePerformanceSettings(siteId, performance) {
    return await this.updateConfig(siteId, { performance });
  }

  // Validation helpers
  async validateConfig(config) {
    return await this.configManager.validateConfig(config);
  }

  async isValidSiteConfig(siteId) {
    try {
      const config = await this.getConfig(siteId);
      return config && await this.validateConfig(config);
    } catch (error) {
      return false;
    }
  }

  // Bulk operations
  async bulkUpdateConfigs(updates) {
    const results = [];
    for (const [siteId, update] of Object.entries(updates)) {
      try {
        const result = await this.updateConfig(siteId, update);
        results.push({ siteId, success: true, result });
      } catch (error) {
        results.push({ siteId, success: false, error: error.message });
      }
    }
    return results;
  }

  async exportConfigs(siteIds = null) {
    const configs = {};
    const ids = siteIds || await this.listConfigs();

    for (const siteId of ids) {
      configs[siteId] = await this.getConfig(siteId);
    }

    return configs;
  }

  async importConfigs(configs) {
    const results = [];
    for (const [siteId, config] of Object.entries(configs)) {
      try {
        await this.setConfig(siteId, config);
        results.push({ siteId, success: true });
      } catch (error) {
        results.push({ siteId, success: false, error: error.message });
      }
    }
    return results;
  }

  // Configuration templates
  getConfigTemplates() {
    return {
      basic: {
        ...this.getDefaultConfig(),
        notificationChannels: { email: true, whatsapp: false, slack: false },
        dataSources: { gsc: true, bing: false, cloudflare: false },
        features: { predictiveAnalytics: false, trendAnalysis: false, competitiveAnalysis: false, realTimeUpdates: false }
      },
      advanced: {
        ...this.getDefaultConfig(),
        notificationChannels: { email: true, whatsapp: true, slack: true },
        dataSources: { gsc: true, bing: true, cloudflare: true },
        features: { predictiveAnalytics: true, trendAnalysis: true, competitiveAnalysis: true, realTimeUpdates: true }
      },
      enterprise: {
        ...this.getDefaultConfig(),
        notificationChannels: { email: true, whatsapp: true, slack: true },
        dataSources: { gsc: true, bing: true, cloudflare: true },
        thresholds: { minImpressions: 10000, minClicks: 100, ctrThreshold: 0.02, positionThreshold: 10 },
        features: { predictiveAnalytics: true, trendAnalysis: true, competitiveAnalysis: true, realTimeUpdates: true },
        performance: { cacheEnabled: true, cacheTtl: 1800, parallelProcessing: true, timeout: 60000 }
      }
    };
  }

  async applyTemplate(siteId, templateName) {
    const templates = this.getConfigTemplates();
    const template = templates[templateName];

    if (!template) {
      throw new Error(`Template '${templateName}' not found`);
    }

    return await this.setConfig(siteId, template);
  }
}

export function createAnalyticsConfigManager(env) {
  return new AnalyticsConfigManager(env);
}
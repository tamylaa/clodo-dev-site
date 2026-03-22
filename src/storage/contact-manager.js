/**
 * Contact manager
 * Manages webmaster contacts and notification preferences
 */

/**
 * Store contact information in KV
 */
export async function storeContact(kv, contactId, contactData, options = {}) {
  const {
    ttl = null  // Contacts don't expire
  } = options;

  const contact = {
    ...contactData,
    contactId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  const key = `contact:${contactId}`;
  const putOptions = {
    metadata: {
      type: 'contact',
      name: contactData.name,
      email: contactData.email
    }
  };

  if (ttl) {
    putOptions.expirationTtl = ttl;
  }

  await kv.put(key, JSON.stringify(contact), putOptions);
  return contactId;
}

/**
 * Get contact by ID
 */
export async function getContact(kv, contactId) {
  const key = `contact:${contactId}`;
  return await kv.get(key, 'json');
}

/**
 * List all contacts
 */
export async function listContacts(kv) {
  const list = await kv.list({ prefix: 'contact:', limit: 200 });
  const contacts = [];

  for (const item of list.keys) {
    const contact = await kv.get(item.name, 'json');
    if (contact) {
      contacts.push(contact);
    }
  }

  return contacts;
}

/**
 * Update contact notification preferences
 */
export async function updateContactPreferences(kv, contactId, preferences) {
  const contact = await getContact(kv, contactId);
  if (!contact) {
    throw new Error(`Contact not found: ${contactId}`);
  }

  contact.preferences = {
    ...contact.preferences,
    ...preferences,
    updatedAt: new Date().toISOString()
  };

  const key = `contact:${contactId}`;
  await kv.put(key, JSON.stringify(contact));
  return contact;
}

/**
 * Get all active contacts for a channel
 */
export async function getContactsByChannel(kv, channel) {
  const contacts = await listContacts(kv);
  return contacts.filter(c => 
    c.preferences?.enabled !== false && 
    c.preferences?.[channel]?.enabled === true
  );
}

/**
 * Delete contact
 */
export async function deleteContact(kv, contactId) {
  const key = `contact:${contactId}`;
  await kv.delete(key);
  return true;
}

/**
 * Parse contacts from environment
 */
export function parseContactsFromEnv(env) {
  const contacts = [];

  // Parse comma-separated emails
  if (env.WEBMASTER_EMAILS) {
    const emails = env.WEBMASTER_EMAILS.split(',').map(e => e.trim()).filter(Boolean);
    emails.forEach((email, idx) => {
      contacts.push({
        id: `email-${idx}`,
        type: 'email',
        address: email,
        enabled: true,
        preferences: {
          email: { enabled: true },
          frequency: env.NOTIFICATION_FREQUENCY || 'weekly'
        }
      });
    });
  }

  // Parse WhatsApp numbers
  if (env.WEBMASTER_WHATSAPP_NUMBERS) {
    const numbers = env.WEBMASTER_WHATSAPP_NUMBERS.split(',').map(n => n.trim()).filter(Boolean);
    numbers.forEach((number, idx) => {
      contacts.push({
        id: `whatsapp-${idx}`,
        type: 'whatsapp',
        address: number,
        enabled: true,
        preferences: {
          whatsapp: { enabled: true },
          frequency: env.NOTIFICATION_FREQUENCY || 'weekly'
        }
      });
    });
  }

  // Parse Slack channels
  if (env.SLACK_CHANNELS) {
    const channels = env.SLACK_CHANNELS.split(',').map(c => c.trim()).filter(Boolean);
    channels.forEach((channel, idx) => {
      contacts.push({
        id: `slack-${idx}`,
        type: 'slack',
        address: channel,
        enabled: true,
        preferences: {
          slack: { enabled: true },
          frequency: env.NOTIFICATION_FREQUENCY || 'weekly'
        }
      });
    });
  }

  return contacts;
}

/**
 * Validate contact data
 */
export function validateContact(contact) {
  const errors = [];

  if (!contact.id) {errors.push('Contact ID is required');}
  if (!contact.type) {errors.push('Contact type is required');}
  if (!contact.address) {errors.push('Contact address is required');}

  if (contact.type === 'email') {
    if (!isValidEmail(contact.address)) {
      errors.push('Invalid email address');
    }
  } else if (contact.type === 'whatsapp') {
    if (!isValidPhoneNumber(contact.address)) {
      errors.push('Invalid phone number');
    }
  } else if (contact.type === 'slack') {
    if (!contact.address.startsWith('#') && !contact.address.startsWith('@')) {
      errors.push('Slack channel must start with # or @');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Validate email format
 */
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Validate phone number format (basic check)
 */
function isValidPhoneNumber(phone) {
  // Check if it's a valid WhatsApp format (optional + country code + number)
  return /^whatsapp:\+\d{1,15}$/.test(phone) || /^\+\d{1,15}$/.test(phone);
}

/**
 * Format contact for notification sending
 */
export function formatContactForNotification(contact) {
  if (contact.type === 'email') {
    return {
      email: {
        enabled: contact.preferences?.email?.enabled !== false,
        recipient: contact.address
      }
    };
  } else if (contact.type === 'whatsapp') {
    return {
      whatsapp: {
        enabled: contact.preferences?.whatsapp?.enabled !== false,
        phoneNumber: contact.address
      }
    };
  } else if (contact.type === 'slack') {
    return {
      slack: {
        enabled: contact.preferences?.slack?.enabled !== false,
        channel: contact.address
      }
    };
  }
}

export default {
  storeContact,
  getContact,
  listContacts,
  updateContactPreferences,
  getContactsByChannel,
  deleteContact,
  parseContactsFromEnv,
  validateContact,
  formatContactForNotification
};

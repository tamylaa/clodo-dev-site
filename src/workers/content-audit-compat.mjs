export const CONTENT_AUDIT_SCHEMA_VERSION = 2;

export function isContentAuditCompatible(audit) {
  if (!audit || typeof audit !== 'object') {
    return false;
  }
  if (!Array.isArray(audit.pages)) {
    return false;
  }
  if ((audit.schemaVersion || 0) < CONTENT_AUDIT_SCHEMA_VERSION) {
    return false;
  }
  return true;
}

export function stampContentAuditSchemaVersion(audit) {
  if (!audit || typeof audit !== 'object') {
    return audit;
  }
  return { ...audit, schemaVersion: CONTENT_AUDIT_SCHEMA_VERSION };
}

export function normalizeContentAuditForRead(audit) {
  return isContentAuditCompatible(audit) ? audit : null;
}

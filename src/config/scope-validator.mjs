/**
 * ScopeValidator — Phase 4
 *
 * Enforces scope isolation: prevents cross-tenant key access and ensures
 * key format matches the declared family and scope rules.
 *
 * Key naming convention enforced:
 *   user:<email>:<family>[:variant]
 *   tenant:<family>[:variant]
 *   admin:<family>
 */

export const SCOPE_TYPES = Object.freeze({
  USER:   'user',
  TENANT: 'tenant',
  ADMIN:  'admin',
});

const KEY_PATTERNS = {
  user:   /^user:[^:]+:[^:]+(?::[^:]+)?$/,
  tenant: /^tenant:[^:]+(?::[^:]+)?$/,
  admin:  /^admin:[^:]+$/,
};

/**
 * Validate that a key matches its declared scope.
 * Returns { valid, scope, error? }
 */
export function validateKeyScope(key) {
  if (!key || typeof key !== 'string') {
    return { valid: false, scope: null, error: 'key must be a non-empty string' };
  }

  const [scopePrefix] = key.split(':');
  const pattern = KEY_PATTERNS[scopePrefix];
  if (!pattern) {
    return { valid: false, scope: scopePrefix ?? null, error: `Unknown scope prefix: "${scopePrefix}"` };
  }
  if (!pattern.test(key)) {
    return { valid: false, scope: scopePrefix, error: `Key "${key}" does not match ${scopePrefix} format` };
  }
  return { valid: true, scope: scopePrefix };
}

/**
 * Enforce that the requester's email matches the email in the user-scoped key.
 * EDGE CASE: tenant-scoped keys are accessible to all authenticated users.
 */
export function enforceUserScopeIsolation(key, requestingEmail) {
  if (!key || !requestingEmail) {
    return { allowed: false, reason: 'key and requestingEmail are required' };
  }

  const { valid, scope } = validateKeyScope(key);
  if (!valid) {
    return { allowed: false, reason: `invalid key format: ${key}` };
  }

  if (scope === SCOPE_TYPES.TENANT || scope === SCOPE_TYPES.ADMIN) {
    return { allowed: true, reason: `${scope}-scoped key is unrestricted` };
  }

  // user-scoped: extract email from key  user:<email>:<family>
  const parts = key.split(':');
  const keyEmail = parts[1];

  if (keyEmail === requestingEmail) {
    return { allowed: true, reason: 'email matches key owner' };
  }

  return {
    allowed: false,
    reason: `Cross-scope violation: key belongs to ${keyEmail}, requested by ${requestingEmail}`,
  };
}

/**
 * Batch validate a set of { key, requestingEmail } pairs.
 * Stops at first violation when strict=true, collects all when strict=false.
 */
export function validateBatchScope(pairs, { strict = true } = {}) {
  const violations = [];
  for (const { key, requestingEmail } of pairs) {
    const result = enforceUserScopeIsolation(key, requestingEmail);
    if (!result.allowed) {
      violations.push({ key, requestingEmail, reason: result.reason });
      if (strict) break;
    }
  }
  return { valid: violations.length === 0, violations };
}

export default { validateKeyScope, enforceUserScopeIsolation, validateBatchScope, SCOPE_TYPES };

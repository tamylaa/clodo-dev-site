/**
 * Automation Policy Engine
 *
 * Central policy checks for workflow/scheduled automation.
 * Rules are tenant-scoped and stored in D1.
 */

const DEFAULT_TIMEZONE = 'UTC';
const MAX_DECISION_PAGE_SIZE = 200;

export const POLICY_REASONS = Object.freeze({
    ALLOWED: 'allowed',
    POLICY_DISABLED: 'policy-disabled',
    MANUAL_PAUSE: 'manual-pause',
    QUIET_HOURS: 'quiet-hours',
    COOLDOWN: 'cooldown',
    DAILY_LIMIT: 'daily-limit',
});

function _isEnabled(value) {
    return value === true || value === 'true' || value === '1';
}

function _isInteger(value) {
    return Number.isInteger(value) && Number.isFinite(value);
}

function _safeSiteId(siteId) {
    const normalized = String(siteId || '').trim();
    return normalized || 'default';
}

function _safeText(value, maxLen = 500) {
    if (value == null) {
        return null;
    }
    const text = String(value).trim();
    if (!text) {
        return null;
    }
    return text.slice(0, maxLen);
}

function _isValidTimezone(timezone) {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
        return true;
    } catch {
        return false;
    }
}

function _safeTimezone(timezone) {
    const normalized = _safeText(timezone, 100) || DEFAULT_TIMEZONE;
    return _isValidTimezone(normalized) ? normalized : DEFAULT_TIMEZONE;
}

function _defaultPolicy(siteId) {
    const resolvedSiteId = _safeSiteId(siteId);
    return {
        id: null,
        siteId: resolvedSiteId,
        enabled: true,
        timezone: DEFAULT_TIMEZONE,
        quietHoursStart: null,
        quietHoursEnd: null,
        cooldownMinutes: 0,
        maxActionsPerDay: null,
        manualPauseUntil: null,
        manualPauseReason: null,
        createdAt: null,
        updatedAt: null,
        createdBy: null,
        updatedBy: null,
    };
}

function _mapPolicyRow(row, siteIdFallback) {
    if (!row) {
        return _defaultPolicy(siteIdFallback);
    }

    const siteId = _safeSiteId(row.site_id || siteIdFallback);

    return {
        id: _safeText(row.id, 120),
        siteId,
        enabled: Number(row.enabled) === 1,
        timezone: _safeTimezone(row.timezone),
        quietHoursStart: row.quiet_hours_start == null ? null : Number(row.quiet_hours_start),
        quietHoursEnd: row.quiet_hours_end == null ? null : Number(row.quiet_hours_end),
        cooldownMinutes: row.cooldown_minutes == null ? 0 : Number(row.cooldown_minutes),
        maxActionsPerDay: row.max_actions_per_day == null ? null : Number(row.max_actions_per_day),
        manualPauseUntil: row.manual_pause_until == null ? null : Number(row.manual_pause_until),
        manualPauseReason: _safeText(row.manual_pause_reason),
        createdAt: row.created_at == null ? null : Number(row.created_at),
        updatedAt: row.updated_at == null ? null : Number(row.updated_at),
        createdBy: _safeText(row.created_by, 200),
        updatedBy: _safeText(row.updated_by, 200),
    };
}

function _normalizePolicyPatch(patch = {}) {
    const normalized = {};

    if (Object.prototype.hasOwnProperty.call(patch, 'enabled')) {
        const enabled = patch.enabled;
        if (enabled === true || enabled === false) {
            normalized.enabled = enabled;
        } else if (enabled === 'true' || enabled === '1') {
            normalized.enabled = true;
        } else if (enabled === 'false' || enabled === '0') {
            normalized.enabled = false;
        } else {
            throw new Error('enabled must be a boolean');
        }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'timezone')) {
        const timezone = _safeText(patch.timezone, 100);
        if (!timezone || !_isValidTimezone(timezone)) {
            throw new Error('timezone must be a valid IANA timezone');
        }
        normalized.timezone = timezone;
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'quietHoursStart')) {
        const start = patch.quietHoursStart;
        if (start == null || start === '') {
            normalized.quietHoursStart = null;
        } else {
            const numeric = Number(start);
            if (!_isInteger(numeric) || numeric < 0 || numeric > 23) {
                throw new Error('quietHoursStart must be an integer between 0 and 23');
            }
            normalized.quietHoursStart = numeric;
        }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'quietHoursEnd')) {
        const end = patch.quietHoursEnd;
        if (end == null || end === '') {
            normalized.quietHoursEnd = null;
        } else {
            const numeric = Number(end);
            if (!_isInteger(numeric) || numeric < 0 || numeric > 23) {
                throw new Error('quietHoursEnd must be an integer between 0 and 23');
            }
            normalized.quietHoursEnd = numeric;
        }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'cooldownMinutes')) {
        const cooldown = Number(patch.cooldownMinutes);
        if (!_isInteger(cooldown) || cooldown < 0) {
            throw new Error('cooldownMinutes must be a non-negative integer');
        }
        normalized.cooldownMinutes = cooldown;
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'maxActionsPerDay')) {
        const limit = patch.maxActionsPerDay;
        if (limit == null || limit === '') {
            normalized.maxActionsPerDay = null;
        } else {
            const numeric = Number(limit);
            if (!_isInteger(numeric) || numeric < 1) {
                throw new Error('maxActionsPerDay must be an integer greater than 0');
            }
            normalized.maxActionsPerDay = numeric;
        }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'manualPauseUntil')) {
        if (patch.manualPauseUntil == null || patch.manualPauseUntil === '') {
            normalized.manualPauseUntil = null;
        } else {
            const pauseUntil = normalizeEpochSeconds(patch.manualPauseUntil, null);
            if (!_isInteger(pauseUntil) || pauseUntil <= 0) {
                throw new Error('manualPauseUntil must be a positive epoch seconds value');
            }
            normalized.manualPauseUntil = pauseUntil;
        }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'manualPauseReason')) {
        normalized.manualPauseReason = _safeText(patch.manualPauseReason, 1000);
    }

    return normalized;
}

function _validatePolicy(policy) {
    if (typeof policy.enabled !== 'boolean') {
        throw new Error('enabled must be a boolean');
    }

    const timezone = _safeTimezone(policy.timezone);
    if (!_isValidTimezone(timezone)) {
        throw new Error('timezone must be valid');
    }

    const start = policy.quietHoursStart;
    const end = policy.quietHoursEnd;
    const hasStart = start !== null && start !== undefined;
    const hasEnd = end !== null && end !== undefined;
    if (hasStart !== hasEnd) {
        throw new Error('quiet hours require both quietHoursStart and quietHoursEnd');
    }
    if (hasStart) {
        if (!_isInteger(start) || start < 0 || start > 23) {
            throw new Error('quietHoursStart must be between 0 and 23');
        }
        if (!_isInteger(end) || end < 0 || end > 23) {
            throw new Error('quietHoursEnd must be between 0 and 23');
        }
    }

    if (!_isInteger(policy.cooldownMinutes) || policy.cooldownMinutes < 0) {
        throw new Error('cooldownMinutes must be a non-negative integer');
    }

    if (policy.maxActionsPerDay != null) {
        if (!_isInteger(policy.maxActionsPerDay) || policy.maxActionsPerDay < 1) {
            throw new Error('maxActionsPerDay must be a positive integer');
        }
    }

    if (policy.manualPauseUntil != null) {
        if (!_isInteger(policy.manualPauseUntil) || policy.manualPauseUntil <= 0) {
            throw new Error('manualPauseUntil must be a positive epoch value');
        }
    }
}

async function _safeLastAllowedDecision(db, siteId, workflow, actionType) {
    try {
        const row = await db
            .prepare(
                `SELECT decided_at
         FROM policy_decisions
         WHERE site_id = ?
           AND workflow = ?
           AND action_type = ?
           AND allowed = 1
         ORDER BY decided_at DESC
         LIMIT 1`
            )
            .bind(siteId, workflow, actionType)
            .first();

        if (!row || row.decided_at == null) {
            return null;
        }
        return Number(row.decided_at);
    } catch {
        return null;
    }
}

async function _safeDecisionCountForDate(db, siteId, workflow, actionType, decisionDate) {
    try {
        const row = await db
            .prepare(
                `SELECT COUNT(*) as count
         FROM policy_decisions
         WHERE site_id = ?
           AND workflow = ?
           AND action_type = ?
           AND allowed = 1
           AND decision_date = ?`
            )
            .bind(siteId, workflow, actionType, decisionDate)
            .first();

        return Number(row?.count || 0);
    } catch {
        return 0;
    }
}

async function _persistPolicyDecision(db, payload) {
    const decisionId = payload.id || crypto.randomUUID();

    try {
        await db
            .prepare(
                `INSERT INTO policy_decisions (
          id,
          site_id,
          policy_id,
          workflow,
          action_type,
          allowed,
          reason,
          details_json,
          decision_date,
          decided_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
                decisionId,
                payload.siteId,
                payload.policyId,
                payload.workflow,
                payload.actionType,
                payload.allowed ? 1 : 0,
                payload.reason,
                payload.detailsJson,
                payload.decisionDate,
                payload.decidedAt,
            )
            .run();
        return decisionId;
    } catch {
        return null;
    }
}

export function isAutomationPolicyGateEnabled(env) {
    return _isEnabled(env?.FF_AUTOMATION_POLICY_GATE);
}

export function resolveAutomationPolicySiteId({ tenant = null, env = null, explicitSiteId = null } = {}) {
    const candidate = _safeText(explicitSiteId, 150)
        || _safeText(tenant?.siteId, 150)
        || _safeText(env?.SITE_ID, 150);
    return _safeSiteId(candidate);
}

export function normalizeEpochSeconds(value, fallback = Math.floor(Date.now() / 1000)) {
    if (value == null || value === '') {
        return fallback;
    }

    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        return fallback;
    }

    if (numeric > 1e12) {
        return Math.floor(numeric / 1000);
    }

    return Math.floor(numeric);
}

export function getLocalHour(epochMs, timezone = DEFAULT_TIMEZONE) {
    const resolvedTimezone = _safeTimezone(timezone);
    const hour = Number(
        new Intl.DateTimeFormat('en-US', {
            timeZone: resolvedTimezone,
            hour: 'numeric',
            hour12: false,
        }).format(new Date(epochMs))
    );

    if (!Number.isFinite(hour)) {
        return new Date(epochMs).getUTCHours();
    }

    return hour === 24 ? 0 : hour;
}

export function getLocalDateKey(epochMs, timezone = DEFAULT_TIMEZONE) {
    const resolvedTimezone = _safeTimezone(timezone);
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: resolvedTimezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date(epochMs));

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;

    if (!year || !month || !day) {
        return new Date(epochMs).toISOString().slice(0, 10);
    }

    return `${year}-${month}-${day}`;
}

export function isHourWithinQuietWindow(hour, quietHoursStart, quietHoursEnd) {
    if (!_isInteger(hour) || hour < 0 || hour > 23) {
        return false;
    }
    if (!_isInteger(quietHoursStart) || !_isInteger(quietHoursEnd)) {
        return false;
    }

    if (quietHoursStart === quietHoursEnd) {
        return true;
    }

    if (quietHoursStart < quietHoursEnd) {
        return hour >= quietHoursStart && hour < quietHoursEnd;
    }

    return hour >= quietHoursStart || hour < quietHoursEnd;
}

export async function getAutomationPolicy(env, { siteId, createIfMissing = true } = {}) {
    const resolvedSiteId = resolveAutomationPolicySiteId({ env, explicitSiteId: siteId });
    const fallbackPolicy = _defaultPolicy(resolvedSiteId);

    if (!env?.DB) {
        return fallbackPolicy;
    }

    try {
        const row = await env.DB
            .prepare(
                `SELECT
          id,
          site_id,
          enabled,
          timezone,
          quiet_hours_start,
          quiet_hours_end,
          cooldown_minutes,
          max_actions_per_day,
          manual_pause_until,
          manual_pause_reason,
          created_by,
          updated_by,
          created_at,
          updated_at
         FROM automation_policies
         WHERE site_id = ?
         LIMIT 1`
            )
            .bind(resolvedSiteId)
            .first();

        if (row) {
            return _mapPolicyRow(row, resolvedSiteId);
        }

        if (!createIfMissing) {
            return fallbackPolicy;
        }

        const nowSec = Math.floor(Date.now() / 1000);
        const policyId = crypto.randomUUID();

        await env.DB
            .prepare(
                `INSERT INTO automation_policies (
          id,
          site_id,
          enabled,
          timezone,
          quiet_hours_start,
          quiet_hours_end,
          cooldown_minutes,
          max_actions_per_day,
          manual_pause_until,
          manual_pause_reason,
          created_by,
          updated_by,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(site_id) DO NOTHING`
            )
            .bind(
                policyId,
                resolvedSiteId,
                1,
                DEFAULT_TIMEZONE,
                null,
                null,
                0,
                null,
                null,
                null,
                'system',
                'system',
                nowSec,
                nowSec,
            )
            .run();

        return {
            ...fallbackPolicy,
            id: policyId,
            createdAt: nowSec,
            updatedAt: nowSec,
            createdBy: 'system',
            updatedBy: 'system',
        };
    } catch {
        return fallbackPolicy;
    }
}

export async function upsertAutomationPolicy(env, { siteId, patch = {}, actor = 'system' } = {}) {
    const resolvedSiteId = resolveAutomationPolicySiteId({ env, explicitSiteId: siteId });
    const existing = await getAutomationPolicy(env, { siteId: resolvedSiteId, createIfMissing: true });
    const normalizedPatch = _normalizePolicyPatch(patch || {});

    const merged = {
        ...existing,
        ...normalizedPatch,
        siteId: resolvedSiteId,
        timezone: normalizedPatch.timezone || existing.timezone || DEFAULT_TIMEZONE,
    };

    if (merged.manualPauseUntil == null) {
        merged.manualPauseReason = null;
    }

    _validatePolicy(merged);

    const nowSec = Math.floor(Date.now() / 1000);
    const createdAt = existing.createdAt || nowSec;
    const createdBy = existing.createdBy || 'system';
    const updatedBy = _safeText(actor, 200) || 'system';
    const policyId = existing.id || crypto.randomUUID();

    if (!env?.DB) {
        return {
            ...merged,
            id: policyId,
            createdAt,
            updatedAt: nowSec,
            createdBy,
            updatedBy,
        };
    }

    await env.DB
        .prepare(
            `INSERT INTO automation_policies (
        id,
        site_id,
        enabled,
        timezone,
        quiet_hours_start,
        quiet_hours_end,
        cooldown_minutes,
        max_actions_per_day,
        manual_pause_until,
        manual_pause_reason,
        created_by,
        updated_by,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(site_id) DO UPDATE SET
        enabled = excluded.enabled,
        timezone = excluded.timezone,
        quiet_hours_start = excluded.quiet_hours_start,
        quiet_hours_end = excluded.quiet_hours_end,
        cooldown_minutes = excluded.cooldown_minutes,
        max_actions_per_day = excluded.max_actions_per_day,
        manual_pause_until = excluded.manual_pause_until,
        manual_pause_reason = excluded.manual_pause_reason,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at`
        )
        .bind(
            policyId,
            resolvedSiteId,
            merged.enabled ? 1 : 0,
            merged.timezone,
            merged.quietHoursStart,
            merged.quietHoursEnd,
            merged.cooldownMinutes,
            merged.maxActionsPerDay,
            merged.manualPauseUntil,
            merged.manualPauseReason,
            createdBy,
            updatedBy,
            createdAt,
            nowSec,
        )
        .run();

    return {
        ...merged,
        id: policyId,
        createdAt,
        updatedAt: nowSec,
        createdBy,
        updatedBy,
    };
}

export async function setAutomationPause(env, {
    siteId,
    untilEpochSeconds,
    reason = null,
    actor = 'system',
} = {}) {
    const pauseUntil = normalizeEpochSeconds(untilEpochSeconds, null);
    if (!_isInteger(pauseUntil) || pauseUntil <= 0) {
        throw new Error('untilEpochSeconds must be a positive epoch seconds value');
    }

    return upsertAutomationPolicy(env, {
        siteId,
        actor,
        patch: {
            manualPauseUntil: pauseUntil,
            manualPauseReason: _safeText(reason, 1000),
        },
    });
}

export async function clearAutomationPause(env, { siteId, actor = 'system' } = {}) {
    return upsertAutomationPolicy(env, {
        siteId,
        actor,
        patch: {
            manualPauseUntil: null,
            manualPauseReason: null,
        },
    });
}

export async function listPolicyDecisions(env, {
    siteId,
    page = 1,
    limit = 50,
} = {}) {
    const resolvedSiteId = resolveAutomationPolicySiteId({ env, explicitSiteId: siteId });
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(MAX_DECISION_PAGE_SIZE, Math.max(1, Number(limit) || 50));

    if (!env?.DB) {
        return { items: [], total: 0, page: safePage, limit: safeLimit };
    }

    const offset = (safePage - 1) * safeLimit;
    const [countRow, rows] = await Promise.all([
        env.DB
            .prepare('SELECT COUNT(*) as count FROM policy_decisions WHERE site_id = ?')
            .bind(resolvedSiteId)
            .first(),
        env.DB
            .prepare(
                `SELECT
          id,
          site_id,
          policy_id,
          workflow,
          action_type,
          allowed,
          reason,
          details_json,
          decision_date,
          decided_at
         FROM policy_decisions
         WHERE site_id = ?
         ORDER BY decided_at DESC
         LIMIT ? OFFSET ?`
            )
            .bind(resolvedSiteId, safeLimit, offset)
            .all(),
    ]);

    const items = (rows?.results || []).map((row) => {
        let details = null;
        if (row.details_json) {
            try {
                details = JSON.parse(row.details_json);
            } catch {
                details = null;
            }
        }

        return {
            id: _safeText(row.id, 120),
            siteId: _safeSiteId(row.site_id),
            policyId: _safeText(row.policy_id, 120),
            workflow: _safeText(row.workflow, 200),
            actionType: _safeText(row.action_type, 100),
            allowed: Number(row.allowed) === 1,
            reason: _safeText(row.reason, 120),
            details,
            decisionDate: _safeText(row.decision_date, 20),
            decidedAt: row.decided_at == null ? null : Number(row.decided_at),
        };
    });

    return {
        items,
        total: Number(countRow?.count || 0),
        page: safePage,
        limit: safeLimit,
    };
}

export async function evaluateAutomationPolicy(env, {
    siteId,
    workflow = 'unknown',
    actionType = 'automation',
    evaluatedAtMs = Date.now(),
    metadata = null,
} = {}) {
    const resolvedSiteId = resolveAutomationPolicySiteId({ env, explicitSiteId: siteId });
    const nowSec = normalizeEpochSeconds(evaluatedAtMs);
    const policy = await getAutomationPolicy(env, { siteId: resolvedSiteId, createIfMissing: true });

    const normalizedWorkflow = _safeText(workflow, 200) || 'unknown';
    const normalizedActionType = _safeText(actionType, 100) || 'automation';
    const timezone = _safeTimezone(policy.timezone || DEFAULT_TIMEZONE);
    const details = {
        timezone,
        source: metadata?.source || null,
    };

    let allowed = true;
    let reason = POLICY_REASONS.ALLOWED;

    if (!policy.enabled) {
        reason = POLICY_REASONS.POLICY_DISABLED;
    }

    if (allowed && policy.enabled && policy.manualPauseUntil != null && nowSec < policy.manualPauseUntil) {
        allowed = false;
        reason = POLICY_REASONS.MANUAL_PAUSE;
        details.pauseUntil = policy.manualPauseUntil;
    }

    const currentHour = getLocalHour(evaluatedAtMs, timezone);
    if (
        allowed
        && policy.enabled
        && isHourWithinQuietWindow(currentHour, policy.quietHoursStart, policy.quietHoursEnd)
    ) {
        allowed = false;
        reason = POLICY_REASONS.QUIET_HOURS;
        details.currentHour = currentHour;
        details.quietHoursStart = policy.quietHoursStart;
        details.quietHoursEnd = policy.quietHoursEnd;
    }

    if (allowed && policy.enabled && policy.cooldownMinutes > 0 && env?.DB) {
        const lastAllowedAt = await _safeLastAllowedDecision(env.DB, resolvedSiteId, normalizedWorkflow, normalizedActionType);
        if (lastAllowedAt != null) {
            const elapsed = nowSec - lastAllowedAt;
            const cooldownSeconds = policy.cooldownMinutes * 60;
            if (elapsed >= 0 && elapsed < cooldownSeconds) {
                allowed = false;
                reason = POLICY_REASONS.COOLDOWN;
                details.cooldownRemainingSeconds = cooldownSeconds - elapsed;
            }
        }
    }

    const decisionDate = getLocalDateKey(evaluatedAtMs, timezone);
    if (allowed && policy.enabled && policy.maxActionsPerDay && env?.DB) {
        const decisionCount = await _safeDecisionCountForDate(
            env.DB,
            resolvedSiteId,
            normalizedWorkflow,
            normalizedActionType,
            decisionDate,
        );
        details.dailyCount = decisionCount;
        if (decisionCount >= policy.maxActionsPerDay) {
            allowed = false;
            reason = POLICY_REASONS.DAILY_LIMIT;
        }
    }

    const decisionPayload = {
        id: crypto.randomUUID(),
        siteId: resolvedSiteId,
        policyId: policy.id,
        workflow: normalizedWorkflow,
        actionType: normalizedActionType,
        allowed,
        reason,
        detailsJson: JSON.stringify(details),
        decisionDate,
        decidedAt: nowSec,
    };

    const decisionId = env?.DB
        ? await _persistPolicyDecision(env.DB, decisionPayload)
        : null;

    return {
        decisionId,
        siteId: resolvedSiteId,
        policyId: policy.id,
        workflow: normalizedWorkflow,
        actionType: normalizedActionType,
        allowed,
        reason,
        evaluatedAt: nowSec,
        decisionDate,
        details,
        policy,
    };
}

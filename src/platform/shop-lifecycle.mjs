import { clearAutomationPause, setAutomationPause } from './automation-policy.mjs';
import { emitPlatformEvent } from './event-bus.mjs';
import { SB_HEADERS } from '../../shared/contracts.mjs';
import { createLogger, toStructuredConsole } from './logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const _log = toStructuredConsole(
  createLogger({ service: SERVICE_NAMES.CORE, component: 'shop-lifecycle' })
);

const PURGE_GRACE_DAYS = 30;
const PURGE_GRACE_SECONDS = PURGE_GRACE_DAYS * 24 * 60 * 60;
const DEFAULT_PURGE_SCAN_LIMIT = 200;
/** Shops stuck in PENDING_PURGE for longer than this are self-healed (purged directly). */
const PENDING_PURGE_SELF_HEAL_SECONDS = 3 * 24 * 60 * 60; // 3 days

const SHOP_LIFECYCLE_STATES = Object.freeze({
  ACTIVE: 'active',
  UNINSTALLED: 'uninstalled',
  PENDING_PURGE: 'pending_purge',
  PURGED: 'purged',
  REINSTALLED: 'reinstalled',
});

function _isEnabled(value) {
  return value === true || value === 'true' || value === '1';
}

function _safeShopId(shopId) {
  const normalized = String(shopId || '').trim();
  return normalized || null;
}

function _normalizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }
  return metadata;
}

function _toEpochSeconds(value) {
  return Math.floor(Number(value) / 1000);
}

function _safeJsonParse(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') {
    return fallback;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function _safeAllResults(result) {
  if (!result) {
    return [];
  }
  if (Array.isArray(result)) {
    return result;
  }
  if (Array.isArray(result.results)) {
    return result.results;
  }
  return [];
}

export function isUninstallPolicyEnforced(env) {
  return _isEnabled(env?.FF_UNINSTALL_POLICY_ENFORCE);
}

export class ShopLifecycle {
  constructor(db, kv, shopId, options = {}) {
    this.db = db || null;
    this.kv = kv || null;
    this.shopId = _safeShopId(shopId);
    this.env = options.env || null;
    this.kvSessions = options.kvSessions || options.env?.KV_SESSIONS || null;
    this.r2Analytics = options.r2Analytics || options.env?.R2_ANALYTICS || null;
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
  }

  _nowMs() {
    return Number(this.now()) || Date.now();
  }

  _nowSec() {
    return _toEpochSeconds(this._nowMs());
  }

  _requireShopId() {
    if (!this.shopId) {
      throw new Error('shopId is required for shop lifecycle operations');
    }
  }

  _defaultState() {
    return {
      shopId: this.shopId,
      state: SHOP_LIFECYCLE_STATES.ACTIVE,
      uninstalledAt: null,
      purgeScheduledAt: null,
      purgedAt: null,
      reinstalledAt: null,
      gdprReceivedAt: null,
      metadata: {},
    };
  }

  _mapRow(row) {
    if (!row) {
      return this._defaultState();
    }
    return {
      shopId: row.shop_id,
      state: row.state,
      uninstalledAt: row.uninstalled_at == null ? null : Number(row.uninstalled_at),
      purgeScheduledAt: row.purge_scheduled_at == null ? null : Number(row.purge_scheduled_at),
      purgedAt: row.purged_at == null ? null : Number(row.purged_at),
      reinstalledAt: row.reinstalled_at == null ? null : Number(row.reinstalled_at),
      gdprReceivedAt: row.gdpr_received_at == null ? null : Number(row.gdpr_received_at),
      metadata: _normalizeMetadata(_safeJsonParse(row.metadata, {})),
    };
  }

  async _upsertState(nextState) {
    if (!this.db) {
      return nextState;
    }

    await this.db
      .prepare(
        `INSERT INTO shop_lifecycle (
        shop_id,
        state,
        uninstalled_at,
        purge_scheduled_at,
        purged_at,
        reinstalled_at,
        gdpr_received_at,
        metadata
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(shop_id) DO UPDATE SET
        state = excluded.state,
        uninstalled_at = excluded.uninstalled_at,
        purge_scheduled_at = excluded.purge_scheduled_at,
        purged_at = excluded.purged_at,
        reinstalled_at = excluded.reinstalled_at,
        gdpr_received_at = excluded.gdpr_received_at,
        metadata = excluded.metadata`
      )
      .bind(
        nextState.shopId,
        nextState.state,
        nextState.uninstalledAt,
        nextState.purgeScheduledAt,
        nextState.purgedAt,
        nextState.reinstalledAt,
        nextState.gdprReceivedAt,
        JSON.stringify(_normalizeMetadata(nextState.metadata))
      )
      .run();

    return this.getState();
  }

  async _internalPolicyCall(path, body) {
    if (!this.env?.ANALYTICS_ENGINE) {
      return false;
    }

    try {
      const response = await this.env.ANALYTICS_ENGINE.fetch(
        new Request(`https://internal${path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(this.env.INTERNAL_SECRET ? { 'X-Internal-Secret': this.env.INTERNAL_SECRET } : {}),
            [SB_HEADERS.CF_WORKER]: 'shopify-app',
            [SB_HEADERS.SHOP_DOMAIN]: this.shopId || '',
          },
          body: JSON.stringify(body || {}),
        })
      );
      return response.ok;
    } catch {
      return false;
    }
  }

  async _pauseAutomation(untilEpochSeconds, reason) {
    let internalOk = await this._internalPolicyCall('/api/v1/policy/pause', {
      siteId: this.shopId,
      untilEpochSeconds,
      reason,
    });

    if (!internalOk) {
      internalOk = await this._internalPolicyCall('/api/v1/automation/policy/pause', {
        siteId: this.shopId,
        untilEpochSeconds,
        reason,
      });
    }

    if (internalOk || !this.db) {
      return;
    }

    await setAutomationPause(
      { DB: this.db },
      {
        siteId: this.shopId,
        untilEpochSeconds,
        reason,
        actor: 'shop-lifecycle',
      }
    );
  }

  async _unpauseAutomation() {
    let internalOk = await this._internalPolicyCall('/api/v1/policy/unpause', {
      siteId: this.shopId,
    });

    if (!internalOk) {
      internalOk = await this._internalPolicyCall('/api/v1/automation/policy/unpause', {
        siteId: this.shopId,
      });
    }

    if (internalOk || !this.db) {
      return;
    }

    await clearAutomationPause(
      { DB: this.db },
      {
        siteId: this.shopId,
        actor: 'shop-lifecycle',
      }
    );
  }

  async _setScheduledPauseKV(purgeAt, source) {
    if (!this.kv) {
      return;
    }

    await this.kv.put(
      `shop:${this.shopId}:scheduled_paused`,
      JSON.stringify({
        paused: true,
        source,
        at: new Date(this._nowMs()).toISOString(),
        purgeAt,
      }),
      { expirationTtl: PURGE_GRACE_SECONDS }
    );

    await this.kv.put(
      `shop:${this.shopId}:uninstalled`,
      JSON.stringify({
        at: new Date(this._nowMs()).toISOString(),
        source,
      }),
      { expirationTtl: PURGE_GRACE_SECONDS }
    );
  }

  async _clearScheduledPauseKV() {
    if (!this.kv) {
      return;
    }

    await this.kv.delete(`shop:${this.shopId}:scheduled_paused`).catch(() => { });
    await this.kv.delete(`shop:${this.shopId}:uninstalled`).catch(() => { });
  }

  async _emitLifecycleEvent(eventType, payload) {
    if (this.env?.KV_ANALYTICS) {
      await emitPlatformEvent(
        this.env,
        eventType,
        payload,
        {
          node: 'visibility-analytics',
          shop: this.shopId,
        },
        { kvPersist: true }
      ).catch(() => { });
      return;
    }

    if (!this.env?.ANALYTICS_ENGINE) {
      return;
    }

    await this.env.ANALYTICS_ENGINE.fetch(
      new Request('https://internal/platform/events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.env.INTERNAL_SECRET ? { 'X-Internal-Secret': this.env.INTERNAL_SECRET } : {}),
          [SB_HEADERS.CF_WORKER]: 'shopify-app',
          [SB_HEADERS.SHOP_DOMAIN]: this.shopId || '',
        },
        body: JSON.stringify({
          event: eventType,
          source: 'shopify-app',
          data: payload,
          identity: { shop: this.shopId || null },
        }),
      })
    ).catch(() => { });
  }

  async _purgeShopKv(options = {}) {
    const shopKeys = Array.isArray(options.shopKeys) ? options.shopKeys : [];
    const prefixedKeySet = new Set(shopKeys.map((key) => `shop:${this.shopId}:${key}`));
    prefixedKeySet.add(`shop:${this.shopId}:uninstalled`);
    prefixedKeySet.add(`shop:${this.shopId}:scheduled_paused`);

    if (this.kv?.list) {
      const listed = await this.kv
        .list({ prefix: `shop:${this.shopId}:`, limit: 1000 })
        .catch(() => ({ keys: [] }));
      for (const key of listed?.keys || []) {
        if (key?.name) {
          prefixedKeySet.add(key.name);
        }
      }
    }

    // Purge all customer:* keys for this shop (GDPR requirement)
    if (this.kv?.list) {
      const customerListed = await this.kv
        .list({ prefix: `customer:${this.shopId}:`, limit: 1000 })
        .catch(() => ({ keys: [] }));
      for (const key of customerListed?.keys || []) {
        if (key?.name) {
          prefixedKeySet.add(key.name);
        }
      }
    }

    if (this.kv) {
      await Promise.allSettled([...prefixedKeySet].map((key) => this.kv.delete(key)));
      await this.kv.delete(`subscription:${this.shopId}`).catch(() => { });
    }

    if (this.kvSessions) {
      await this.kvSessions.delete(`shop-session:${this.shopId}`).catch(() => { });
    }

    if (this.r2Analytics) {
      const prefix = `shops/${this.shopId}/`;
      const listed = await this.r2Analytics
        .list({ prefix, limit: 1000 })
        .catch(() => ({ objects: [] }));
      const objects = listed?.objects || [];
      await Promise.allSettled(objects.map((obj) => this.r2Analytics.delete(obj.key)));
    }
  }

  async _buildDataExport(options = {}) {
    const lifecycle = await this.getState();
    const includeKvValues = options.includeKvValues !== false;

    if (!this.kv || !this.kv.list || !includeKvValues) {
      return { shopId: this.shopId, lifecycle, keys: [] };
    }

    const listed = await this.kv
      .list({ prefix: `shop:${this.shopId}:`, limit: 200 })
      .catch(() => ({ keys: [] }));
    const keys = listed?.keys || [];
    const keySnapshots = [];

    for (const key of keys) {
      if (!key?.name) {
        continue;
      }
      const value = await this.kv.get(key.name).catch(() => null);
      keySnapshots.push({
        key: key.name,
        value: _safeJsonParse(value, value),
      });
    }

    return {
      shopId: this.shopId,
      lifecycle,
      keys: keySnapshots,
    };
  }

  async getState() {
    this._requireShopId();

    if (!this.db) {
      return this._defaultState();
    }

    const row = await this.db
      .prepare(
        `SELECT
        shop_id,
        state,
        uninstalled_at,
        purge_scheduled_at,
        purged_at,
        reinstalled_at,
        gdpr_received_at,
        metadata
       FROM shop_lifecycle
       WHERE shop_id = ?
       LIMIT 1`
      )
      .bind(this.shopId)
      .first();

    return this._mapRow(row);
  }

  async onUninstall(reason = 'merchant_action') {
    this._requireShopId();

    const nowSec = this._nowSec();
    const purgeAt = nowSec + PURGE_GRACE_SECONDS;
    const current = await this.getState();

    if (current.state === SHOP_LIFECYCLE_STATES.PURGED) {
      return { state: current.state, purgeAt: null, shopId: this.shopId };
    }

    await this._pauseAutomation(purgeAt, `uninstall:${reason}`);
    if (this.kvSessions) {
      await this.kvSessions.delete(`shop-session:${this.shopId}`).catch(() => { });
    }
    await this._setScheduledPauseKV(purgeAt, reason);

    const updated = await this._upsertState({
      ...current,
      shopId: this.shopId,
      state: SHOP_LIFECYCLE_STATES.UNINSTALLED,
      uninstalledAt: current.uninstalledAt || nowSec,
      purgeScheduledAt: purgeAt,
      metadata: {
        ..._normalizeMetadata(current.metadata),
        reason,
        source: 'onUninstall',
      },
    });

    await this._emitLifecycleEvent('shop.lifecycle.uninstalled', {
      shopId: this.shopId,
      reason,
      purgeAt,
      state: SHOP_LIFECYCLE_STATES.UNINSTALLED,
    });

    // ── Billing reconciliation: snapshot remaining credits before grace-period purge ──
    if (this.db) {
      try {
        const creditRow = await this.db
          .prepare('SELECT balance, updated_at FROM credit_balance WHERE shop_id = ?')
          .bind(this.shopId)
          .first();
        if (creditRow) {
          _log.info(
            `[ShopLifecycle] Billing snapshot before uninstall: shop=${this.shopId} balance=${creditRow.balance}`
          );
          await this._emitLifecycleEvent('shop.billing.uninstall_snapshot', {
            shopId: this.shopId,
            balance: creditRow.balance,
            updatedAt: creditRow.updated_at,
            reason,
          });
        }
      } catch {
        // Non-blocking: billing snapshot failure should not block uninstall
        _log.warn(`[ShopLifecycle] Billing snapshot failed for shop=${this.shopId}`);
      }
    }

    return {
      state: updated.state,
      purgeAt,
      shopId: this.shopId,
    };
  }

  async onGDPRRequest(type, options = {}) {
    this._requireShopId();

    const requestType = String(type || '').trim();
    const nowSec = this._nowSec();
    const current = await this.getState();

    if (requestType === 'shop/redact') {
      await this._purgeShopKv(options);
      const updated = await this._upsertState({
        ...current,
        shopId: this.shopId,
        state: SHOP_LIFECYCLE_STATES.PURGED,
        purgeScheduledAt: null,
        purgedAt: nowSec,
        gdprReceivedAt: nowSec,
        metadata: {
          ..._normalizeMetadata(current.metadata),
          source: 'onGDPRRequest',
          gdprType: requestType,
        },
      });

      await this._emitLifecycleEvent('shop.lifecycle.purged', {
        shopId: this.shopId,
        state: updated.state,
      });

      return {
        state: updated.state,
        purged: true,
        shopId: this.shopId,
      };
    }

    if (requestType === 'customers/redact') {
      const updated = await this._upsertState({
        ...current,
        shopId: this.shopId,
        gdprReceivedAt: nowSec,
        metadata: {
          ..._normalizeMetadata(current.metadata),
          source: 'onGDPRRequest',
          gdprType: requestType,
          customerRedactAt: nowSec,
        },
      });

      await this._emitLifecycleEvent('shop.lifecycle.customer_redact', {
        shopId: this.shopId,
        state: updated.state,
      });

      return {
        state: updated.state,
        customerRedacted: true,
        shopId: this.shopId,
      };
    }

    if (requestType === 'customers/data_request') {
      const updated = await this._upsertState({
        ...current,
        shopId: this.shopId,
        metadata: {
          ..._normalizeMetadata(current.metadata),
          source: 'onGDPRRequest',
          gdprType: requestType,
          lastDataRequestAt: nowSec,
        },
      });

      const dataExport = await this._buildDataExport(options);
      await this._emitLifecycleEvent('shop.lifecycle.data_request', {
        shopId: this.shopId,
        state: updated.state,
      });

      return {
        state: updated.state,
        shopId: this.shopId,
        dataExport,
      };
    }

    throw new Error(`Unsupported GDPR request type: ${requestType}`);
  }

  /**
   * Reinstall path — triggered when a previously uninstalled/purged shop re-installs.
   *
   * Behaviour per prior state:
   *  - ACTIVE → no-op (already active, returns dataRestored=true)
   *  - UNINSTALLED → cancels pending purge, restores automation, moves to REINSTALLED state.
   *    Data is fully intact (purge hasn't run yet), so dataRestored=true.
   *  - PENDING_PURGE → same as UNINSTALLED (purge is cancelled).
   *  - PURGED → moves to REINSTALLED but dataRestored=false — shop data was already deleted;
   *    the merchant starts fresh. UI should prompt the user to re-configure.
   *
   * Side effects:
   *  1. Clears scheduled-pause KV key (cancels purge timer).
   *  2. Unpauses automation policy so crawlers resume.
   *  3. Emits 'shop.lifecycle.reinstalled' platform event.
   */
  async onReinstall() {
    this._requireShopId();

    const nowSec = this._nowSec();
    const current = await this.getState();

    if (current.state === SHOP_LIFECYCLE_STATES.ACTIVE) {
      return { state: SHOP_LIFECYCLE_STATES.ACTIVE, dataRestored: true, shopId: this.shopId };
    }

    let dataRestored = true;
    if (current.state === SHOP_LIFECYCLE_STATES.PURGED) {
      dataRestored = false;
    }

    await this._clearScheduledPauseKV();
    await this._unpauseAutomation();

    const updated = await this._upsertState({
      ...current,
      shopId: this.shopId,
      state: SHOP_LIFECYCLE_STATES.REINSTALLED,
      purgeScheduledAt: null,
      reinstalledAt: nowSec,
      metadata: {
        ..._normalizeMetadata(current.metadata),
        source: 'onReinstall',
        dataRestored,
      },
    });

    await this._emitLifecycleEvent('shop.lifecycle.reinstalled', {
      shopId: this.shopId,
      state: updated.state,
      dataRestored,
    });

    return {
      state: updated.state,
      dataRestored,
      shopId: this.shopId,
    };
  }

  async scheduledPurgeCheck(options = {}) {
    if (!this.db) {
      return { checked: 0, moved: 0, shops: [] };
    }

    const nowSec = this._nowSec();
    const limit = Math.max(1, Number(options.limit || DEFAULT_PURGE_SCAN_LIMIT));

    const pending = await this.db
      .prepare(
        `SELECT
        shop_id,
        state,
        uninstalled_at,
        purge_scheduled_at,
        purged_at,
        reinstalled_at,
        gdpr_received_at,
        metadata
       FROM shop_lifecycle
       WHERE state = ?
         AND purge_scheduled_at IS NOT NULL
         AND purge_scheduled_at < ?
         AND gdpr_received_at IS NULL
       ORDER BY purge_scheduled_at ASC
       LIMIT ?`
      )
      .bind(SHOP_LIFECYCLE_STATES.UNINSTALLED, nowSec, limit)
      .all();

    const rows = _safeAllResults(pending);
    const moved = [];

    for (const row of rows) {
      const existing = this._mapRow(row);
      const lifecycle = new ShopLifecycle(this.db, this.kv, existing.shopId, {
        env: this.env,
        kvSessions: this.kvSessions,
        r2Analytics: this.r2Analytics,
        now: this.now,
      });

      await lifecycle._upsertState({
        ...existing,
        state: SHOP_LIFECYCLE_STATES.PENDING_PURGE,
        metadata: {
          ..._normalizeMetadata(existing.metadata),
          source: 'scheduledPurgeCheck',
          pendingPurgeAt: nowSec,
        },
      });

      moved.push(existing.shopId);

      await lifecycle._emitLifecycleEvent('shop.lifecycle.purge_ready', {
        shopId: existing.shopId,
        state: SHOP_LIFECYCLE_STATES.PENDING_PURGE,
      });
    }

    // ── Phase 2: self-heal shops stuck in PENDING_PURGE ─────────────────
    // If Shopify failed to deliver the shop/redact webhook after PENDING_PURGE_SELF_HEAL_SECONDS,
    // execute the purge directly rather than waiting forever.
    const selfHealCutoff = nowSec - PENDING_PURGE_SELF_HEAL_SECONDS;
    const stuckPending = await this.db
      .prepare(
        `SELECT
        shop_id,
        state,
        uninstalled_at,
        purge_scheduled_at,
        purged_at,
        reinstalled_at,
        gdpr_received_at,
        metadata
       FROM shop_lifecycle
       WHERE state = ?
         AND gdpr_received_at IS NULL
         AND purge_scheduled_at < ?
       ORDER BY purge_scheduled_at ASC
       LIMIT ?`
      )
      .bind(SHOP_LIFECYCLE_STATES.PENDING_PURGE, selfHealCutoff, limit)
      .all();

    const stuckRows = _safeAllResults(stuckPending);
    const selfHealed = [];

    for (const row of stuckRows) {
      const existing = this._mapRow(row);
      const lifecycle = new ShopLifecycle(this.db, this.kv, existing.shopId, {
        env: this.env,
        kvSessions: this.kvSessions,
        r2Analytics: this.r2Analytics,
        now: this.now,
      });
      try {
        await lifecycle._purgeShopKv({});
        await lifecycle._upsertState({
          ...existing,
          state: SHOP_LIFECYCLE_STATES.PURGED,
          purgedAt: nowSec,
          gdprReceivedAt: nowSec,
          metadata: {
            ..._normalizeMetadata(existing.metadata),
            source: 'scheduledPurgeCheck:selfHeal',
            selfHealedAt: nowSec,
          },
        });
        selfHealed.push(existing.shopId);
        await lifecycle._emitLifecycleEvent('shop.lifecycle.purged', {
          shopId: existing.shopId,
          state: SHOP_LIFECYCLE_STATES.PURGED,
          selfHealed: true,
        });
        _log.info(
          `[ShopLifecycle] Self-healed purge for shop ${existing.shopId} (webhook not received)`
        );
      } catch (err) {
        _log.error(
          `[ShopLifecycle] Self-heal purge failed for shop ${existing.shopId}:`,
          err?.message
        );
      }
    }

    return {
      checked: rows.length,
      moved: moved.length,
      shops: moved,
      selfHealed: selfHealed.length,
      selfHealedShops: selfHealed,
    };
  }
}

export async function runScheduledPurgeCheck(env, options = {}) {
  if (!env?.DB) {
    return { checked: 0, moved: 0, shops: [] };
  }
  const lifecycle = new ShopLifecycle(env.DB, env.KV_SHOP_DATA || env.KV_ANALYTICS, null, { env });
  return lifecycle.scheduledPurgeCheck(options);
}

export { SHOP_LIFECYCLE_STATES, PURGE_GRACE_DAYS, PURGE_GRACE_SECONDS };

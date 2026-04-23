/**
 * Share Management Page — UI for creating, viewing, and managing share links.
 *
 * Renders a full HTML page at GET /my/shares with:
 *   - List of existing shares (active, paused, expired)
 *   - Create new share form (scope picker, role selector, expiry, label)
 *   - Copy-to-clipboard for share URLs
 *   - Revoke/pause controls
 *
 * All mutations go through fetch() to the JSON API (/my/shares POST/DELETE/PATCH).
 *
 * @module sharing/share-management-page
 */

import { getSessionUser } from '../workers/session.mjs';
import { checkSubscriptionStatus } from '../workers/payment-handler.mjs';
import { listShares } from './share-token-manager.mjs';
import {
  SHARE_SCOPES,
  SHARE_ROLES,
  SHARE_EXPIRY,
  SHARE_EXPIRY_LABELS,
  SHARE_TIER_LIMITS,
  SHARE_STATUS,
} from './share-constants.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { buildNavLinks } from '../config/page-nav.mjs';
import { escapeHtml, escapeJsString } from '../utils/sanitize.mjs';
import { serveAuthGatePage } from '../workers/auth-gate-page.mjs';
import { resolveEffectiveTier } from '../workers/tier-gate.mjs';

/** Scope display metadata for the UI. */
const SCOPE_META = {
  pulse: { icon: '📊', label: 'Pulse', desc: 'Weekly headline & key metrics' },
  action: { icon: '🎯', label: 'Action', desc: 'Priority tasks & step-by-step actions' },
  explore: { icon: '🔍', label: 'Explore', desc: 'Data tables, charts, keyword drilldowns' },
  ai: { icon: '🤖', label: 'AI', desc: 'AI-powered analysis & recommendations' },
  report: { icon: '📄', label: 'Report', desc: 'Print-optimized summary view' },
};

/** Role display metadata. */
const ROLE_META = {
  viewer: { icon: '👁️', label: 'Viewer', desc: 'Read-only access' },
  collaborator: { icon: '✏️', label: 'Collaborator', desc: 'Can mark actions done & add notes' },
  contributor: { icon: '🔧', label: 'Contributor', desc: 'Full interaction including AI & crawls' },
};

/**
 * Handle GET /my/shares — render the share management page.
 */
export async function handleShareManagementPage(request, env, tenant) {
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser?.email) {
    return serveAuthGatePage(request, {});
  }

  const brand = tenant?.getBrand?.() || tenant?.getBranding?.() || PLATFORM_DEFAULTS;
  const subStatus = await checkSubscriptionStatus(env, sessionUser.email);
  const tier = resolveEffectiveTier(subStatus);
  const limits = SHARE_TIER_LIMITS[tier];
  const shares = await listShares(env, sessionUser.email);
  const activeCount = shares.filter((s) => s.status === SHARE_STATUS.ACTIVE).length;
  const origin = new URL(request.url).origin;

  return new Response(
    renderPage({ shares, tier, limits, activeCount, brand, origin, email: sessionUser.email }),
    {
      headers: {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'private, no-store',
      },
    }
  );
}

// ── Page Renderer ─────────────────────────────────────────────────────

function renderPage({ shares, tier, limits, activeCount, brand, origin, email }) {
  const productName = escapeHtml(brand.productName || PLATFORM_DEFAULTS.productName);
  const primaryColor = brand.primaryColor || '#3b82f6';

  const expiryOptions = Object.entries(SHARE_EXPIRY_LABELS)
    .filter(([sec]) => Number(sec) <= limits.maxExpirySec)
    .map(([sec, label]) => `<option value="${sec}">${escapeHtml(label)}</option>`)
    .join('\n');

  const scopeCheckboxes = Object.entries(SCOPE_META)
    .map(([key, meta]) => {
      const allowed = limits.allowedScopes.includes(key);
      const disabled = allowed ? '' : 'disabled';
      const title = allowed ? '' : `title="Requires a higher tier"`;
      return `
        <label class="scope-option ${disabled ? 'disabled' : ''}" ${title}>
          <input type="checkbox" name="scopes" value="${key}" ${disabled}>
          <span class="scope-icon">${meta.icon}</span>
          <span class="scope-label">${meta.label}</span>
          <span class="scope-desc">${meta.desc}</span>
        </label>`;
    })
    .join('');

  const roleOptions = Object.entries(ROLE_META)
    .map(([key, meta]) => {
      const allowed = limits.allowedRoles.includes(key);
      const disabled = allowed ? '' : 'disabled';
      return `<option value="${key}" ${disabled}>${meta.icon} ${meta.label} — ${meta.desc}</option>`;
    })
    .join('\n');

  const shareRows = shares.map((s) => renderShareRow(s, origin)).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Share Management — ${productName}</title>
  <link rel="stylesheet" href="/cockpit.css">
  <style>
    :root { --primary: ${primaryColor}; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
           margin: 0; background: var(--bg, #f8fafc); color: var(--text, #334155); }
    .container { max-width: 800px; margin: 0 auto; padding: 24px 16px; }
    .header { display: flex; align-items: center; justify-content: space-between;
              margin-bottom: 24px; flex-wrap: wrap; gap: 12px; }
    .header h1 { font-size: 22px; margin: 0; }
    .header .nav-link { color: var(--primary); text-decoration: none; font-size: 14px; }
    .card { background: var(--surface, #fff); border-radius: 12px; padding: 20px;
            box-shadow: 0 1px 4px rgba(0,0,0,0.06); margin-bottom: 20px;
            border: 1px solid var(--border, #e2e8f0); }
    .card h2 { font-size: 16px; margin: 0 0 16px; display: flex; align-items: center; gap: 8px; }
    .tier-badge { background: var(--primary); color: #fff; padding: 2px 10px;
                  border-radius: 9999px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
    .quota { font-size: 13px; color: var(--text-secondary, #64748b); margin-bottom: 16px; }
    .scope-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 16px; }
    .scope-option { display: flex; align-items: center; gap: 8px; padding: 10px 12px;
                    border: 1px solid var(--border, #e2e8f0); border-radius: 8px; cursor: pointer;
                    font-size: 13px; transition: border-color 0.2s; }
    .scope-option:hover:not(.disabled) { border-color: var(--primary); }
    .scope-option.disabled { opacity: 0.5; cursor: not-allowed; }
    .scope-option input { margin: 0; }
    .scope-icon { font-size: 16px; }
    .scope-label { font-weight: 600; }
    .scope-desc { color: var(--text-secondary, #64748b); font-size: 12px; }
    .form-row { display: flex; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
    .form-row label { font-size: 13px; font-weight: 600; display: block; margin-bottom: 4px; }
    .form-row select, .form-row input[type="text"] {
      padding: 8px 12px; border: 1px solid var(--border, #e2e8f0); border-radius: 6px;
      font-size: 14px; background: var(--bg, #f8fafc); width: 100%; }
    .form-group { flex: 1; min-width: 180px; }
    .btn { padding: 8px 20px; border-radius: 8px; border: none; cursor: pointer;
           font-size: 14px; font-weight: 600; transition: background 0.2s; }
    .btn-primary { background: var(--primary); color: #fff; }
    .btn-primary:hover { filter: brightness(0.9); }
    .btn-danger { background: #ef4444; color: #fff; }
    .btn-danger:hover { background: #dc2626; }
    .btn-ghost { background: var(--bg, #f1f5f9); color: var(--text, #334155); border: 1px solid var(--border, #e2e8f0); }
    .btn-sm { padding: 4px 12px; font-size: 12px; }
    .share-list { margin: 0; padding: 0; list-style: none; }
    .share-item { display: flex; align-items: center; justify-content: space-between;
                  padding: 12px 0; border-bottom: 1px solid var(--border, #e2e8f0); gap: 12px;
                  flex-wrap: wrap; }
    .share-item:last-child { border-bottom: none; }
    .share-meta { flex: 1; min-width: 200px; }
    .share-label { font-weight: 600; font-size: 14px; }
    .share-detail { font-size: 12px; color: var(--text-secondary, #64748b); margin-top: 2px; }
    .share-actions { display: flex; gap: 6px; flex-shrink: 0; }
    .status-badge { display: inline-block; padding: 2px 8px; border-radius: 9999px;
                    font-size: 11px; font-weight: 600; text-transform: uppercase; }
    .status-active { background: #dcfce7; color: #166534; }
    .status-paused { background: #fef3c7; color: #92400e; }
    .status-expired { background: #fee2e2; color: #991b1b; }
    .status-revoked { background: #f1f5f9; color: #64748b; }
    .toast { position: fixed; bottom: 20px; right: 20px; background: #1e293b; color: #fff;
             padding: 12px 20px; border-radius: 8px; font-size: 14px; opacity: 0;
             transition: opacity 0.3s; z-index: 9999; pointer-events: none; }
    .toast.show { opacity: 1; }
    .empty-state { text-align: center; padding: 32px; color: var(--text-secondary, #64748b); }
    .empty-state .icon { font-size: 48px; margin-bottom: 12px; }
    @media (max-width: 640px) {
      .scope-grid { grid-template-columns: 1fr; }
      .share-item { flex-direction: column; align-items: flex-start; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🔗 Share Management</h1>
      <div style="display:flex;align-items:center;gap:1rem;">
        <a href="/my" class="nav-link">← Cockpit</a>
        ${buildNavLinks({ activePath: '/my/shares', authenticated: true, items: ['settings', 'billing', 'refer'] }).join('\n        ')}
      </div>
    </div>

    <!-- Create New Share -->
    <div class="card">
      <h2>📤 Create Share Link <span class="tier-badge">${escapeHtml(tier)}</span></h2>
      <p class="quota">${activeCount} of ${limits.maxActiveShares} active shares used</p>

      <form id="create-share-form" onsubmit="return createShare(event)">
        <div class="scope-grid">
          ${scopeCheckboxes}
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="share-role">Role</label>
            <select id="share-role" name="role">
              ${roleOptions}
            </select>
          </div>
          <div class="form-group">
            <label for="share-expiry">Expires</label>
            <select id="share-expiry" name="expirySec">
              ${expiryOptions}
            </select>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="share-label">Label (optional)</label>
            <input type="text" id="share-label" name="label" placeholder="e.g. SEO Writer — March" maxlength="100">
          </div>
        </div>

        <button type="submit" class="btn btn-primary" ${activeCount >= limits.maxActiveShares ? 'disabled title="Share limit reached"' : ''}>
          Create Share Link
        </button>
      </form>
    </div>

    <!-- Existing Shares -->
    <div class="card">
      <h2>📋 Your Shares</h2>
      ${
        shares.length === 0
          ? `<div class="empty-state">
             <div class="icon">🔗</div>
             <p>No share links yet.<br>Create one above to give someone scoped access to your cockpit.</p>
           </div>`
          : `<ul class="share-list">${shareRows}</ul>`
      }
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    function showToast(msg) {
      var t = document.getElementById('toast');
      t.textContent = msg;
      t.classList.add('show');
      setTimeout(function() { t.classList.remove('show'); }, 2500);
    }

    function createShare(e) {
      e.preventDefault();
      var form = e.target;
      var checked = form.querySelectorAll('input[name="scopes"]:checked');
      var scopes = Array.from(checked).map(function(cb) { return cb.value; });
      if (scopes.length === 0) { showToast('Select at least one scope'); return false; }

      var body = {
        scopes: scopes,
        role: form.querySelector('#share-role').value,
        expirySec: Number(form.querySelector('#share-expiry').value),
        label: form.querySelector('#share-label').value || ''
      };

      fetch('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      .then(function(r) { return r.json(); })
      .then(function(res) {
        if (res.ok && res.data && res.data.url) {
          navigator.clipboard.writeText(res.data.url).then(function() {
            showToast('Share link copied to clipboard!');
          }).catch(function() {
            showToast('Share created: ' + res.data.url);
          });
          setTimeout(function() { location.reload(); }, 1500);
        } else {
          showToast(res.error || 'Failed to create share');
        }
      })
      .catch(function(err) { showToast('Error: ' + err.message); });

      return false;
    }

    function copyShareUrl(token) {
      var url = '${escapeJsString(origin)}/s/' + token;
      navigator.clipboard.writeText(url).then(function() {
        showToast('Link copied!');
      }).catch(function() {
        showToast('Copy failed');
      });
    }

    function revokeShareLink(token) {
      if (!confirm('Revoke this share link? Recipients will lose access immediately.')) return;
      fetch('/my/shares/' + token, { method: 'DELETE' })
        .then(function(r) { return r.json(); })
        .then(function(res) {
          if (res.ok) { showToast('Share revoked'); setTimeout(function() { location.reload(); }, 800); }
          else { showToast(res.error || 'Revoke failed'); }
        })
        .catch(function(err) { showToast('Error: ' + err.message); });
    }

    function togglePause(token, paused) {
      fetch('/my/shares/' + token + '/pause', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: paused })
      })
      .then(function(r) { return r.json(); })
      .then(function(res) {
        if (res.ok) { showToast(paused ? 'Share paused' : 'Share resumed'); setTimeout(function() { location.reload(); }, 800); }
        else { showToast(res.error || 'Update failed'); }
      })
      .catch(function(err) { showToast('Error: ' + err.message); });
    }
  </script>
</body>
</html>`;
}

// ── Share Row Renderer ────────────────────────────────────────────────

function renderShareRow(share, origin) {
  const statusClass =
    {
      active: 'status-active',
      paused: 'status-paused',
      expired: 'status-expired',
      revoked: 'status-revoked',
    }[share.status] || 'status-expired';

  const created = new Date(share.createdAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  const expires = new Date(share.expiresAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  const scopeText = share.scopes.map((s) => SCOPE_META[s]?.label || s).join(', ');
  const roleText = ROLE_META[share.role]?.label || share.role;
  const isActive = share.status === SHARE_STATUS.ACTIVE;
  const isPaused = share.status === SHARE_STATUS.PAUSED;

  return `
    <li class="share-item">
      <div class="share-meta">
        <div class="share-label">
          ${escapeHtml(share.label || 'Untitled')}
          <span class="status-badge ${statusClass}">${escapeHtml(share.status)}</span>
        </div>
        <div class="share-detail">
          ${escapeHtml(scopeText)} · ${escapeHtml(roleText)} · Created ${escapeHtml(created)} · Expires ${escapeHtml(expires)}
          ${share.accessCount ? ` · ${share.accessCount} views` : ''}
        </div>
      </div>
      <div class="share-actions">
        ${
          isActive || isPaused
            ? `
          <button class="btn btn-ghost btn-sm" onclick="copyShareUrl('${escapeJsString(share.token)}')">📋 Copy</button>
          <button class="btn btn-ghost btn-sm" onclick="togglePause('${escapeJsString(share.token)}', ${!isPaused})">
            ${isPaused ? '▶️ Resume' : '⏸️ Pause'}
          </button>
          <button class="btn btn-danger btn-sm" onclick="revokeShareLink('${escapeJsString(share.token)}')">🗑️ Revoke</button>
        `
            : ''
        }
      </div>
    </li>`;
}

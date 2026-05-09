/**
 * Pending Approvals Page — SSR component for /my/outbound/pending
 *
 * Renders a paginated table of prospects awaiting approval, with:
 * - Detail inspector panel (click row to inspect)
 * - Approve/Reject buttons (per-row or bulk)
 * - Pagination controls
 *
 * @module render/outbound/pending-approvals-entry
 */

import { escapeHtml } from '../../utils/sanitize.mjs';

/**
 * Render prospect row in the pending approvals table
 */
function _renderProspectRow(prospect) {
    const { id, email, company_name, title, icp_score } = prospect;
    const scoreColor =
        icp_score >= 80 ? '#10b981' : icp_score >= 60 ? '#f59e0b' : '#ef4444';
    const scoreBg =
        icp_score >= 80
            ? '#ecfdf5'
            : icp_score >= 60
                ? '#fffbeb'
                : '#fef2f2';

    return `
    <tr data-prospect-id="${id}" style="border-bottom:1px solid var(--border);cursor:pointer;transition:background 0.15s;" 
        onmouseover="this.style.background='var(--bg)';" onmouseout="this.style.background='transparent';"
        onclick="selectProspectDetail(${id})">
      <td style="padding:0.75rem;text-align:center;">
        <input type="checkbox" class="prospect-checkbox" data-id="${id}" 
          onclick="event.stopPropagation();updateBatchSelection();" style="cursor:pointer;width:18px;height:18px;">
      </td>
      <td style="padding:0.75rem;">
        <div style="font-weight:500;font-size:0.9rem;">${escapeHtml(email)}</div>
        <div style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(company_name || '—')}</div>
      </td>
      <td style="padding:0.75rem;font-size:0.85rem;color:var(--text-muted);">
        ${escapeHtml(title || '—')}
      </td>
      <td style="padding:0.75rem;text-align:center;">
        <span style="display:inline-block;padding:4px 10px;border-radius:6px;background:${scoreBg};color:${scoreColor};font-weight:600;font-size:0.8rem;">
          ${icp_score}
        </span>
      </td>
      <td style="padding:0.75rem;text-align:right;">
        <button class="btn btn-sm btn-outline" onclick="rejectProspect(event, ${id})" style="margin-right:0.5rem;font-size:0.8rem;padding:0.4rem 0.8rem;">
          Reject
        </button>
        <button class="btn btn-sm btn-primary" onclick="approveProspect(event, ${id})" style="font-size:0.8rem;padding:0.4rem 0.8rem;">
          Approve
        </button>
      </td>
    </tr>`;
}

/**
 * Main render function for the pending approvals page
 */
export function renderPendingApprovalsPage({
    workerUrl = '',
    siteParam = '',
    records = [],
    total = 0,
    limit = 25,
    offset = 0,
}) {
    const hasRecords = records.length > 0;
    const currentPage = Math.floor(offset / limit) + 1;
    const totalPages = Math.ceil(total / limit);

    const tableRows = records.map((r) => _renderProspectRow(r)).join('');
    const paginationHtml = hasRecords ? `
          <div class="pagination">
            <button onclick="goToPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>← Previous</button>
            <span>Page ${currentPage} of ${totalPages}</span>
            <button onclick="goToPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>Next →</button>
          </div>` : '';

    return `
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Approve Prospects — Outbound</title>
    <style>
      :root {
        --bg: #ffffff;
        --text: #1f2937;
        --text-muted: #6b7280;
        --border: #e5e7eb;
        --primary: #2563eb;
        --primary-hover: #1d4ed8;
      }
      
      @media (prefers-color-scheme: dark) {
        :root {
          --bg: #111827;
          --text: #f3f4f6;
          --text-muted: #9ca3af;
          --border: #374151;
          --primary: #3b82f6;
          --primary-hover: #2563eb;
        }
      }

      * { box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        margin: 0;
        padding: 0;
        background: var(--bg);
        color: var(--text);
      }

      .container {
        display: grid;
        grid-template-columns: 1fr 380px;
        gap: 0;
        height: 100vh;
      }

      .main-content {
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }

      .header {
        padding: 1.5rem 2rem;
        border-bottom: 1px solid var(--border);
        background: var(--bg);
      }

      .header h1 {
        margin: 0 0 0.5rem;
        font-size: 1.5rem;
        font-weight: 700;
      }

      .header p {
        margin: 0;
        font-size: 0.9rem;
        color: var(--text-muted);
      }

      .table-wrapper {
        flex: 1;
        overflow-y: auto;
        padding: 1.5rem 2rem;
      }

      .table-empty {
        text-align: center;
        padding: 3rem 2rem;
        color: var(--text-muted);
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.9rem;
      }

      th {
        text-align: left;
        padding: 0.75rem;
        font-weight: 600;
        font-size: 0.8rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
        border-bottom: 2px solid var(--border);
        background: var(--bg);
        position: sticky;
        top: 0;
      }

      td {
        padding: 0.75rem;
        vertical-align: middle;
      }

      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0.5rem 1rem;
        border: 1px solid transparent;
        border-radius: 6px;
        font-size: 0.85rem;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.15s;
        text-decoration: none;
      }

      .btn-primary {
        background: var(--primary);
        color: white;
      }

      .btn-primary:hover {
        background: var(--primary-hover);
      }

      .btn-outline {
        background: transparent;
        color: var(--text);
        border-color: var(--border);
      }

      .btn-outline:hover {
        background: var(--border);
      }

      .btn-sm {
        padding: 0.4rem 0.8rem;
        font-size: 0.8rem;
      }

      .detail-panel {
        border-left: 1px solid var(--border);
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }

      .pagination {
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 0.5rem;
        padding: 1.5rem;
        border-top: 1px solid var(--border);
        background: var(--bg);
      }

      .pagination button {
        padding: 0.5rem 0.75rem;
        border: 1px solid var(--border);
        background: transparent;
        color: var(--text);
        cursor: pointer;
        border-radius: 4px;
        font-size: 0.85rem;
      }

      .pagination button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      .pagination span {
        color: var(--text-muted);
        font-size: 0.85rem;
      }

      .batch-actions {
        padding: 1rem 2rem;
        background: var(--border);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
      }

      .batch-count {
        font-size: 0.85rem;
        color: var(--text-muted);
      }

      @media (max-width: 1024px) {
        .container {
          grid-template-columns: 1fr;
        }
        .detail-panel {
          display: none;
        }
      }
    </style>
  </head>
  <body>
    <div class="container">
      <!-- Main Table -->
      <div class="main-content">
        <div class="header">
          <h1>Review Prospects</h1>
          <p>Approve or reject ${total} prospects awaiting your review.</p>
        </div>

        ${hasRecords
            ? `
          <div class="batch-actions">
            <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
              <input type="checkbox" id="select-all" onchange="selectAll(this)" style="width:18px;height:18px;cursor:pointer;">
              <span style="font-size:0.85rem;">Select All</span>
            </label>
            <span class="batch-count" id="batch-count">0 selected</span>
            <div id="batch-buttons" style="display:none;display:flex;gap:0.75rem;">
              <button class="btn btn-outline" onclick="rejectBatch()" style="font-size:0.85rem;">
                Reject All Selected
              </button>
              <button class="btn btn-primary" onclick="approveBatch()" style="font-size:0.85rem;">
                Approve All Selected
              </button>
            </div>
          </div>

          <div class="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th style="width:40px;"></th>
                  <th>Prospect</th>
                  <th style="width:150px;">Title</th>
                  <th style="width:80px;text-align:center;">Score</th>
                  <th style="width:200px;text-align:right;">Action</th>
                </tr>
              </thead>
              <tbody>
                ${tableRows}
              </tbody>
            </table>
          </div>

          ${paginationHtml}
        `
            : `
          <div class="table-empty">
            <h2 style="margin:0 0 0.5rem;color:var(--text);">No prospects awaiting review</h2>
            <p style="margin:0;">All qualified prospects have been approved or rejected. Great work!</p>
          </div>
        `
        }
      </div>

      <!-- Detail Panel -->
      <div class="detail-panel" id="detail-panel">
        <div style="padding:2rem;text-align:center;color:var(--text-muted);">
          <p>Select a prospect to view details</p>
        </div>
      </div>
    </div>

    <script>
      const WORKER_URL = '${escapeHtml(workerUrl)}';
      const SITE_PARAM = '${escapeHtml(siteParam)}';
      const LIMIT = ${limit};
      const OFFSET = ${offset};
      const TOTAL_PAGES = ${totalPages};

      async function selectProspectDetail(prospectId) {
        try {
          const url = WORKER_URL + '/my/outbound/record/' + prospectId + (SITE_PARAM ? '?site=' + encodeURIComponent(SITE_PARAM) : '');
          const res = await fetch(url, {
            credentials: 'same-origin',
            headers: { 'Accept': 'application/json' }
          });
          if (res.ok) {
            const json = await res.json();
            renderDetailPanel(json.data);
          }
        } catch (err) {
          console.error('Failed to fetch prospect detail:', err);
        }
      }

      function renderDetailPanel(p) {
        const scoreColor = p.icp_score >= 80 ? '#10b981' : p.icp_score >= 60 ? '#f59e0b' : '#ef4444';
        const scoreBg = p.icp_score >= 80 ? '#ecfdf5' : p.icp_score >= 60 ? '#fffbeb' : '#fef2f2';
        const discoveredDate = p.discovered_at ? new Date(p.discovered_at).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';

        const html = '<div style="display:flex;flex-direction:column;height:100%;background:var(--bg);border-left:1px solid var(--border);">' +
          '<div style="padding:1.5rem;border-bottom:1px solid var(--border);">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:1rem;">' +
          '<div>' +
          '<h3 style="margin:0 0 0.25rem;font-size:1rem;font-weight:600;">' + escapeHtml(p.email) + '</h3>' +
          '<p style="margin:0;font-size:0.85rem;color:var(--text-muted);">' + escapeHtml(p.company_name || '—') + '</p>' +
          '</div>' +
          '<button onclick="closeDetailPanel()" style="background:transparent;border:none;cursor:pointer;font-size:1.2rem;color:var(--text-muted);padding:0;">×</button>' +
          '</div>' +
          '<span style="display:inline-block;padding:6px 12px;border-radius:8px;background:' + scoreBg + ';color:' + scoreColor + ';font-weight:600;font-size:0.85rem;">' +
          'ICP Score: ' + p.icp_score + '</span>' +
          '</div>' +
          '<div style="flex:1;overflow-y:auto;padding:1.5rem;">' +
          '<div style="margin-bottom:1.5rem;"><label style="display:block;font-size:0.75rem;font-weight:600;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.05em;margin-bottom:0.5rem;">Title</label><p style="margin:0;font-size:0.9rem;">' + escapeHtml(p.title || '—') + '</p></div>' +
          '<div style="margin-bottom:1.5rem;"><label style="display:block;font-size:0.75rem;font-weight:600;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.05em;margin-bottom:0.5rem;">Company</label><p style="margin:0;font-size:0.9rem;">' + escapeHtml(p.company_name || '—') + '</p></div>' +
          '<div style="margin-bottom:1.5rem;"><label style="display:block;font-size:0.75rem;font-weight:600;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.05em;margin-bottom:0.5rem;">Company Size</label><p style="margin:0;font-size:0.9rem;">' + escapeHtml(p.company_size || '—') + '</p></div>' +
          '<div style="margin-bottom:1.5rem;"><label style="display:block;font-size:0.75rem;font-weight:600;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.05em;margin-bottom:0.5rem;">Industry</label><p style="margin:0;font-size:0.9rem;">' + escapeHtml(p.industry || '—') + '</p></div>' +
          '<div style="margin-bottom:1.5rem;"><label style="display:block;font-size:0.75rem;font-weight:600;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.05em;margin-bottom:0.5rem;">Source</label><p style="margin:0;font-size:0.9rem;">' + escapeHtml(p.source || 'platform-default') + '</p></div>' +
          '<div style="margin-bottom:1.5rem;"><label style="display:block;font-size:0.75rem;font-weight:600;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.05em;margin-bottom:0.5rem;">Discovered</label><p style="margin:0;font-size:0.9rem;">' + escapeHtml(discoveredDate) + '</p></div>' +
          '</div>' +
          '<div style="padding:1.5rem;border-top:1px solid var(--border);display:flex;gap:0.75rem;">' +
          '<button class="btn btn-outline" onclick="rejectProspect(event, ' + p.id + ')" style="flex:1;font-size:0.85rem;">Reject</button>' +
          '<button class="btn btn-primary" onclick="approveProspect(event, ' + p.id + ')" style="flex:1;font-size:0.85rem;">Approve</button>' +
          '</div></div>';
        
        document.getElementById('detail-panel').innerHTML = html;
      }

      function escapeHtml(text) {
        if (!text) return '';
        const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
        return String(text).replace(/[&<>"']/g, m => map[m]);
      }

      function closeDetailPanel() {
        document.getElementById('detail-panel').innerHTML = '<div style="padding:2rem;text-align:center;color:var(--text-muted);"><p>Select a prospect to view details</p></div>';
      }

      function updateBatchSelection() {
        const checked = document.querySelectorAll('.prospect-checkbox:checked').length;
        const total = document.querySelectorAll('.prospect-checkbox').length;
        if (document.getElementById('batch-count')) document.getElementById('batch-count').textContent = checked + ' selected';
        if (document.getElementById('batch-buttons')) document.getElementById('batch-buttons').style.display = checked > 0 ? 'flex' : 'none';
        if (document.getElementById('select-all')) document.getElementById('select-all').checked = checked === total && total > 0;
      }

      function selectAll(checkbox) {
        document.querySelectorAll('.prospect-checkbox').forEach(cb => { cb.checked = checkbox.checked; });
        updateBatchSelection();
      }

      async function approveProspect(event, prospectId) {
        event.stopPropagation();
        const btn = event.target;
        btn.disabled = true;
        btn.textContent = 'Approving...';
        try {
          const url = WORKER_URL + '/my/outbound/approve' + (SITE_PARAM ? '?site=' + encodeURIComponent(SITE_PARAM) : '');
          const res = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: prospectId })
          });
          if (res.ok) {
            setTimeout(() => window.location.reload(), 300);
          } else {
            btn.disabled = false;
            btn.textContent = 'Approve';
          }
        } catch (err) {
          console.error('Approve failed:', err);
          btn.disabled = false;
          btn.textContent = 'Approve';
        }
      }

      async function rejectProspect(event, prospectId) {
        event.stopPropagation();
        const btn = event.target;
        btn.disabled = true;
        btn.textContent = 'Rejecting...';
        try {
          const url = WORKER_URL + '/my/outbound/reject' + (SITE_PARAM ? '?site=' + encodeURIComponent(SITE_PARAM) : '');
          const res = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: prospectId })
          });
          if (res.ok) {
            setTimeout(() => window.location.reload(), 300);
          } else {
            btn.disabled = false;
            btn.textContent = 'Reject';
          }
        } catch (err) {
          console.error('Reject failed:', err);
          btn.disabled = false;
          btn.textContent = 'Reject';
        }
      }

      async function approveBatch() {
        const ids = Array.from(document.querySelectorAll('.prospect-checkbox:checked')).map(cb => parseInt(cb.dataset.id, 10));
        if (ids.length === 0) return;
        const btn = event.target;
        btn.disabled = true;
        btn.textContent = 'Approving...';
        try {
          const url = WORKER_URL + '/my/outbound/approve' + (SITE_PARAM ? '?site=' + encodeURIComponent(SITE_PARAM) : '');
          const res = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids })
          });
          if (res.ok) {
            setTimeout(() => window.location.reload(), 300);
          } else {
            btn.disabled = false;
            btn.textContent = 'Approve All Selected';
          }
        } catch (err) {
          console.error('Batch approve failed:', err);
          btn.disabled = false;
          btn.textContent = 'Approve All Selected';
        }
      }

      async function rejectBatch() {
        const ids = Array.from(document.querySelectorAll('.prospect-checkbox:checked')).map(cb => parseInt(cb.dataset.id, 10));
        if (ids.length === 0) return;
        const btn = event.target;
        btn.disabled = true;
        btn.textContent = 'Rejecting...';
        try {
          const url = WORKER_URL + '/my/outbound/reject' + (SITE_PARAM ? '?site=' + encodeURIComponent(SITE_PARAM) : '');
          const res = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids })
          });
          if (res.ok) {
            setTimeout(() => window.location.reload(), 300);
          } else {
            btn.disabled = false;
            btn.textContent = 'Reject All Selected';
          }
        } catch (err) {
          console.error('Batch reject failed:', err);
          btn.disabled = false;
          btn.textContent = 'Reject All Selected';
        }
      }

      function goToPage(page) {
        if (page < 1 || page > TOTAL_PAGES) return;
        const offset = (page - 1) * LIMIT;
        const baseUrl = WORKER_URL + '/my/outbound/pending' + (SITE_PARAM ? '?site=' + encodeURIComponent(SITE_PARAM) : '');
        window.location.href = baseUrl + (SITE_PARAM ? '&' : '?') + 'offset=' + offset + '&limit=' + LIMIT;
      }
    </script>
  </body>
  </html>`;
}

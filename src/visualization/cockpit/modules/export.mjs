/**
 * Cockpit Export/Share Module
 *
 * Provides JSON export, CSV export (keyword/page data), print, and share-link
 * functionality. All exports are client-side — no server storage, no async queues.
 *
 * CSV export serializes the top keyword/page performance data from the D object
 * into a standard CSV that opens cleanly in Excel/Sheets.
 */

export function getExportCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // EXPORT / SHARE
  // ══════════════════════════════════════════════════════════════

  var _exportMenuLastFocused = null;
  var _exportMenuBackgroundTargets = [];

  function _setExportDialogIsolation(enabled) {
    if (!document || !document.body) return;
    if (enabled) {
      document.body.classList.add('export-menu-open');
      document.body.style.overflow = 'hidden';
      _exportMenuBackgroundTargets = Array.prototype.slice
        .call(document.body.children || [])
        .filter(function(el) {
          return el && el.id !== 'export-menu';
        });
      _exportMenuBackgroundTargets.forEach(function(el) {
        if (el.hasAttribute('inert')) {
          el.setAttribute('data-export-prev-inert', '1');
          return;
        }
        el.setAttribute('data-export-prev-inert', '0');
        el.setAttribute('inert', '');
      });
      return;
    }

    document.body.classList.remove('export-menu-open');
    document.body.style.overflow = '';
    _exportMenuBackgroundTargets.forEach(function(el) {
      if (!el) return;
      var prev = el.getAttribute('data-export-prev-inert');
      if (prev === '0') {
        el.removeAttribute('inert');
      }
      el.removeAttribute('data-export-prev-inert');
    });
    _exportMenuBackgroundTargets = [];
  }

  function _getExportMenuFocusable(menu) {
    if (!menu) return [];
    return Array.prototype.slice.call(
      menu.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
    ).filter(function(el) {
      return el.offsetParent !== null;
    });
  }

  window.openExportMenu = function() {
    var menu = document.getElementById('export-menu');
    if (!menu) return;
    var isOpen = menu.style.display !== 'none' && menu.style.display !== '';
    if (isOpen) {
      closeExportMenu();
      return;
    }
    _exportMenuLastFocused = document.activeElement;
    var overflowMenu = document.getElementById('overflow-menu');
    if (overflowMenu) {
      overflowMenu.style.display = 'none';
    }
    _setExportDialogIsolation(true);
    menu.style.display = 'flex';
    menu.setAttribute('aria-hidden', 'false');
    // Move focus to the first focusable item inside the menu.
    var firstBtn = _getExportMenuFocusable(menu)[0];
    if (firstBtn) firstBtn.focus();
    // Close on outside click
    setTimeout(function() {
      document.addEventListener('click', _exportMenuOutsideClick, { once: true, capture: true });
      document.addEventListener('keydown', _exportMenuEscKey);
    }, 0);
  };

  function _exportMenuOutsideClick(e) {
    var menu = document.getElementById('export-menu');
    if (menu && !menu.contains(e.target)) {
      closeExportMenu();
    }
  }

  function _exportMenuEscKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeExportMenu();
      return;
    }
    if (e.key === 'Tab') {
      var menu = document.getElementById('export-menu');
      var focusable = _getExportMenuFocusable(menu);
      if (!focusable.length) {
        e.preventDefault();
        return;
      }
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  window.closeExportMenu = function() {
    var menu = document.getElementById('export-menu');
    if (menu) {
      menu.style.display = 'none';
      menu.setAttribute('aria-hidden', 'true');
    }
    _setExportDialogIsolation(false);
    document.removeEventListener('click', _exportMenuOutsideClick, true);
    document.removeEventListener('keydown', _exportMenuEscKey);
    if (_exportMenuLastFocused && typeof _exportMenuLastFocused.focus === 'function') {
      _exportMenuLastFocused.focus();
    }
    _exportMenuLastFocused = null;
  };

  window.exportPrint = function() {
    closeExportMenu();
    window.print();
  };

  window.exportJSON = function() {
    closeExportMenu();
    var json = JSON.stringify(D, null, 2);
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'visibility-cockpit-' + new Date().toISOString().split('T')[0] + '.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON downloaded');
  };

  /** CSV-escape a cell value: wrap in quotes if it contains comma, quote, or newline. */
  function csvCell(val) {
    if (val == null) return '';
    var s = String(val);
    if (s.indexOf(',') >= 0 || s.indexOf('"') >= 0 || s.indexOf('\\n') >= 0) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  /**
   * Export keyword/page performance data as CSV.
   * P0-2: Bulky query rows are no longer inlined into window.__cockpitData.
   * They are lazy-fetched from /api/analytics-consolidated on first export.
   */
  window.exportCSV = async function() {
    closeExportMenu();
    showToast('Preparing CSV…');

    // Lazy-fetch the full consolidated dataset (rows, pages, gsc) on demand.
    var queryRows = (D.consolidatedData && D.consolidatedData.rows) || [];
    if (!queryRows.length) {
      try {
        var resp = await fetch('/api/analytics-consolidated', {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (resp && resp.ok) {
          var full = await resp.json();
          var fullConsolidated = (full && full.consolidatedData) || full || {};
          queryRows = fullConsolidated.rows || [];
          // Cache on D so AI chat / repeat exports get it without refetch.
          if (D.consolidatedData) {
            D.consolidatedData.rows = queryRows;
            D.consolidatedData.pages = fullConsolidated.pages || D.consolidatedData.pages;
            D.consolidatedData.gsc = fullConsolidated.gsc || D.consolidatedData.gsc;
          }
        }
      } catch (err) {
        // Non-fatal — fall through with empty rows; opportunity fallback below.
      }
    }

    var rows = [];
    var headers = ['Query','Page','Clicks','Impressions','CTR (%)','Position','Change','Opportunity Score'];
    rows.push(headers.join(','));

    for (var i = 0; i < queryRows.length; i++) {
      var r = queryRows[i];
      rows.push([
        csvCell(r.keys ? r.keys[0] : r.query || ''),
        csvCell(r.keys ? r.keys[1] : r.page || ''),
        csvCell(r.clicks != null ? r.clicks : ''),
        csvCell(r.impressions != null ? r.impressions : ''),
        csvCell(r.ctr != null ? (r.ctr * 100).toFixed(2) : ''),
        csvCell(r.position != null ? r.position.toFixed(1) : ''),
        csvCell(r.positionChange != null ? r.positionChange.toFixed(1) : ''),
        csvCell('')
      ].join(','));
    }

    // Supplement with opportunity data if available
    var opps = D.opportunities || [];
    if (Array.isArray(opps)) {
      for (var j = 0; j < opps.length; j++) {
        var o = opps[j];
        // Only add if not already covered by query rows
        if (queryRows.length === 0) {
          rows.push([
            csvCell(o.query || o.keyword || ''),
            csvCell(o.page || o.url || ''),
            csvCell(o.clicks || ''),
            csvCell(o.impressions || ''),
            csvCell(o.ctr != null ? (o.ctr * 100).toFixed(2) : ''),
            csvCell(o.position != null ? o.position.toFixed(1) : ''),
            csvCell(''),
            csvCell(o.score != null ? o.score.toFixed(2) : (o.opportunity || ''))
          ].join(','));
        }
      }
    }

    if (rows.length <= 1) {
      showToast('No data to export');
      return;
    }

    var csvString = rows.join('\\n');
    var bom = '\\uFEFF'; // UTF-8 BOM for Excel compatibility
    var blob = new Blob([bom + csvString], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    var domain = (D.tenantInfo && D.tenantInfo.domain) || 'site';
    a.download = domain + '-keywords-' + new Date().toISOString().split('T')[0] + '.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('CSV downloaded — ' + (rows.length - 1) + ' rows');
  };

  window.shareURL = function() {
    closeExportMenu();
    // If user is authenticated and share management exists, offer it
    if (D.authContext && D.authContext.isAuthenticated) {
      var shareManageUrl = '/my/shares';
      var openManage = confirm('Create a scoped share link?\\n\\nClick OK to open Share Management,\\nor Cancel to just copy the URL.');
      if (openManage) {
        window.location.href = shareManageUrl;
        return;
      }
    }
    navigator.clipboard.writeText(location.href).then(function() {
      showToast('Link copied to clipboard');
    }).catch(function() {
      showToast('Copy failed — URL: ' + location.href);
    });
  };
`;
}

/**
 * Cockpit Export/Share Module
 */

export function getExportCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // EXPORT / SHARE
  // ══════════════════════════════════════════════════════════════

  window.openExportMenu = function() {
    var menu = document.getElementById('export-menu');
    menu.style.display = menu.style.display === 'none' ? 'flex' : 'none';
  };

  window.closeExportMenu = function() {
    document.getElementById('export-menu').style.display = 'none';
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

  window.shareURL = function() {
    closeExportMenu();
    navigator.clipboard.writeText(location.href).then(function() {
      showToast('Link copied to clipboard');
    }).catch(function() {
      showToast('Copy failed — URL: ' + location.href);
    });
  };
`;
}

/**
 * Cockpit Content Crawl Module
 */

export function getContentCrawlCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // CONTENT CRAWL
  // ══════════════════════════════════════════════════════════════

  window.triggerContentCrawl = function() {
    showToast('Scanning pages for SEO issues…');
    callAPI('POST', '/dashboard/crawl-content', null, function(ok) {
      if (ok) {
        showToast('Content scan complete — reloading…');
        setTimeout(function() { location.reload(); }, 1500);
      } else {
        showToast('Content scan failed. Try again.');
      }
    });
  };
`;
}

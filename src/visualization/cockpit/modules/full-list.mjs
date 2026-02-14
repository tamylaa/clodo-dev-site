/**
 * Cockpit Full List Module
 * Toggle and filter full opportunities list
 */

export function getFullListCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // FULL LIST TOGGLE
  // ══════════════════════════════════════════════════════════════

  window.toggleFullList = function() {
    const container = document.getElementById('full-list-container');
    const btn = document.querySelector('.expand-btn');
    if (container.style.display === 'none') {
      container.style.display = 'block';
      if (btn) btn.textContent = '15 more opportunities → Hide list';
    } else {
      container.style.display = 'none';
      if (btn) btn.textContent = '15 more opportunities → See all';
    }
  };

  // Filter functionality for full list
  window.filterOpportunities = function(filter) {
    const rows = document.querySelectorAll('.fl-row');
    const tabs = document.querySelectorAll('.filter-tab');

    // Update active tab
    tabs.forEach(tab => tab.classList.remove('active'));
    document.querySelector(\`[data-filter="\${filter}"]\`).classList.add('active');

    // Filter rows
    rows.forEach(row => {
      if (filter === 'all') {
        row.style.display = 'grid';
      } else {
        row.style.display = row.getAttribute('data-severity') === filter ? 'grid' : 'none';
      }
    });
  };
`;
}

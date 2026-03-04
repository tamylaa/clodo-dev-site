/**
 * Theme Management Module
 */

export function getThemeCode() {
  return `
  (function initTheme() {
    const saved = localStorage.getItem('cockpit-theme');
    if (saved === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  })();

  window.toggleCockpitTheme = function() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('cockpit-theme', 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('cockpit-theme', 'dark');
    }
  };

  window.toggleOverflowMenu = function() {
    const menu = document.getElementById('overflow-menu');
    if (!menu) return;
    const show = menu.style.display === 'none';
    menu.style.display = show ? 'block' : 'none';
    if (show) {
      // Close on outside click
      setTimeout(() => {
        document.addEventListener('click', function closeOverflow(e) {
          if (!e.target.closest('.topbar-overflow')) {
            menu.style.display = 'none';
            document.removeEventListener('click', closeOverflow);
          }
        });
      }, 0);
    }
  };
`;
}

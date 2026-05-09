/**
 * Theme Management Module
 */

export function getThemeCode() {
  return `
  const NAV_EVENT_ENDPOINT = '/api/my/nav-event';

  (function initTheme() {
    const saved = localStorage.getItem('cockpit-theme');
    if (saved === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  })();

  function emitCockpitNavEvent(payload) {
    try {
      const body = JSON.stringify(payload);
      if (navigator.sendBeacon) {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon(NAV_EVENT_ENDPOINT, blob);
        return;
      }
      fetch(NAV_EVENT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        credentials: 'same-origin',
        keepalive: true,
      }).catch(() => {});
    } catch {}
  }

  window.trackCockpitNav = function(target, destination, source) {
    if (!target) return;
    emitCockpitNavEvent({
      target: String(target),
      destination: destination ? String(destination) : '',
      source: source ? String(source) : 'overflow',
    });
  };

  (function bindCockpitNavTracking() {
    if (window.__cockpitNavTrackingBound) return;
    window.__cockpitNavTrackingBound = true;
    document.addEventListener('click', function onCockpitNavClick(event) {
      const target = event.target && event.target.closest
        ? event.target.closest('[data-nav-target]')
        : null;
      if (!target) return;
      window.trackCockpitNav(
        target.getAttribute('data-nav-target'),
        target.getAttribute('data-nav-destination') || target.getAttribute('href') || '',
        target.getAttribute('data-nav-source') || 'overflow'
      );
    });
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

  window.switchProperty = function(nextSiteUrl) {
    if (!nextSiteUrl) return;
    var selected = String(nextSiteUrl);
    var current = (D.meta && D.meta.activePropertySiteUrl) || '';
    if (selected === current) return;

    if (window.trackCockpitNav) {
      window.trackCockpitNav('property-selector', selected, 'header');
    }

    var nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('site', selected);
    nextUrl.searchParams.delete('refresh');
    window.location.assign(nextUrl.toString());
  };

  function syncTopbarOverflowMask() {
    const nav = document.querySelector('.topbar-nav');
    if (!nav) return;
    const isOverflowing = nav.scrollWidth - nav.clientWidth > 4;
    nav.classList.toggle('overflowing', isOverflowing);
  }

  (function initTopbarOverflowMask() {
    if (window.__cockpitOverflowMaskBound) return;
    window.__cockpitOverflowMaskBound = true;

    const runSync = () => {
      if (window.requestAnimationFrame) {
        window.requestAnimationFrame(syncTopbarOverflowMask);
        return;
      }
      syncTopbarOverflowMask();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', runSync, { once: true });
    } else {
      runSync();
    }

    window.addEventListener('resize', runSync);
    window.addEventListener('load', runSync, { once: true });
  })();

  window.toggleOverflowMenu = function() {
    const menu = document.getElementById('overflow-menu');
    if (!menu) return;
    const isHiddenByClass = menu.classList.contains('is-hidden');
    const isHiddenByStyle = (menu.style.display || '').toLowerCase() === 'none';
    const isHiddenByComputed =
      !isHiddenByStyle && typeof window.getComputedStyle === 'function'
        ? window.getComputedStyle(menu).display === 'none'
        : false;
    const show = isHiddenByClass || isHiddenByStyle || isHiddenByComputed;

    menu.classList.toggle('is-hidden', !show);
    menu.style.display = show ? 'block' : 'none';
    if (show && window.trackCockpitNav) {
      window.trackCockpitNav('overflow-menu', 'opened', 'overflow');
    }
    if (show) {
      // Close on outside click
      setTimeout(() => {
        document.addEventListener('click', function closeOverflow(e) {
          if (!e.target.closest('.topbar-overflow')) {
            menu.classList.add('is-hidden');
            menu.style.display = 'none';
            document.removeEventListener('click', closeOverflow);
          }
        });
      }, 0);
    }
  };
`;
}

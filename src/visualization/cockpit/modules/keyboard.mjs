/**
 * Keyboard Shortcuts Module
 */

export function getKeyboardCode() {
  return `
  function _handleTablistNavigation(e) {
    var isTab = e.target && e.target.getAttribute && e.target.getAttribute('role') === 'tab';
    if (!isTab) return false;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return false;

    var tabList = e.target.closest('[role="tablist"]');
    if (!tabList) return false;
    var tabs = Array.prototype.slice.call(tabList.querySelectorAll('[role="tab"][data-view]'));
    if (!tabs.length) return false;

    var current = tabs.indexOf(e.target);
    if (current < 0) return false;

    var next = current;
    if (e.key === 'ArrowRight') next = (current + 1) % tabs.length;
    if (e.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = tabs.length - 1;

    e.preventDefault();
    var nextTab = tabs[next];
    if (!nextTab) return true;
    nextTab.focus();
    var view = nextTab.getAttribute('data-view');
    if (view && window.switchView) window.switchView(view);
    return true;
  }

  document.addEventListener('keydown', function(e) {
    if (_handleTablistNavigation(e)) return;

    // Don't capture when typing in inputs
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === '1') window.switchView('pulse');
    if (e.key === '2') window.switchView('action');
    if (e.key === '3') window.switchView('explore');
    if (e.key === '4') window.switchView('ai');
    if (e.key === 'Escape') {
      var noteModal = document.getElementById('note-modal');
      var actionFlow = document.getElementById('action-flow');
      if (noteModal && noteModal.classList.contains('open')) {
        window.closeNoteModal();
      } else if (actionFlow && actionFlow.style.display !== 'none') {
        window.exitActionView();
      }
    }
  });
`;
}

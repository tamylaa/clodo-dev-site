/**
 * Keyboard Shortcuts Module
 */

export function getKeyboardCode() {
  return `
  document.addEventListener('keydown', function(e) {
    // Don't capture when typing in inputs
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === '1') window.switchView('pulse');
    if (e.key === '2') window.switchView('action');
    if (e.key === '3') window.switchView('explore');
    if (e.key === '4') window.switchView('ai');
    if (e.key === 'Escape') {
      if (document.getElementById('note-modal').classList.contains('open')) {
        window.closeNoteModal();
      } else if (document.getElementById('action-flow').style.display !== 'none') {
        window.exitActionView();
      }
    }
  });
`;
}

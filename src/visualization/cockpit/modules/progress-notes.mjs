/**
 * Cockpit Progress Notes Module
 */

export function getProgressNotesCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // PROGRESS NOTES (mid-task)
  // ══════════════════════════════════════════════════════════════

  window.addProgressNote = function() {
    if (!currentPriority) return showToast('No active task');
    openNoteModal('Add Progress Note', function(text) {
      if (!text) return;
      var noteId = encodeURIComponent(currentPriority.id);
      callAPI('POST', '/dashboard/actions/progress/' + noteId, {
        note: text,
        source: 'cockpit',
        page: currentPageIndex
      }, function(ok) {
        if (ok) showToast('Note saved');
        else showToast('Failed to save note');
      });
    });
  };
`;
}

/**
 * Modal Components — Note modal, accessibility elements
 */

export function buildAccessibilityDIV() {
  return `
<a href="#view-pulse" class="skip-link">Skip to main content</a>
<div id="live-announcer" class="sr-only" aria-live="polite" aria-atomic="true"></div>`;
}

export function buildClinicalsNoteModal() {
  return `<!-- ═══════ NOTE MODAL ═══════ -->
<div class="modal" id="note-modal" style="display:none" role="dialog" aria-modal="true" aria-labelledby="note-modal-title">
  <div class="modal-overlay" onclick="closeNoteModal()"></div>
  <div class="modal-content">
    <div class="modal-header">
      <h2 id="note-modal-title">Add Progress Note</h2>
      <button class="modal-close" onclick="closeNoteModal()" aria-label="Close note modal" title="Close">×</button>
    </div>
    <div class="modal-body">
      <textarea id="note-modal-input" class="note-textarea" placeholder="What did you find? Any blockers? Lessons learned?" maxlength="500"></textarea>
      <div class="note-char-count"><span id="note-count">0</span>/500</div>
    </div>
    <div class="modal-footer">
      <button class="btn-secondary" onclick="closeNoteModal()">Cancel</button>
      <button class="btn-primary" onclick="submitNote()">Save Note</button>
    </div>
  </div>
</div>`;
}

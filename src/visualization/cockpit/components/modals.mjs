/**
 * Modal Components — Note modal, accessibility elements, MCP config modal
 */

export function buildAccessibilityDIV() {
  return `
<a href="#view-pulse" class="skip-link">Skip to main content</a>
<div id="live-announcer" class="sr-only" aria-live="polite" aria-atomic="true"></div>`;
}

export function buildClinicalsNoteModal() {
  return `<!-- ═══════ NOTE MODAL ═══════ -->
<div class="modal is-hidden" id="note-modal" role="dialog" aria-modal="true" aria-labelledby="note-modal-title">
  <div class="modal-overlay" data-action="closeNoteModal"></div>
  <div class="modal-content">
    <div class="modal-header">
      <h2 id="note-modal-title">Add Progress Note</h2>
      <button class="modal-close" data-action="closeNoteModal" aria-label="Close note modal" title="Close">×</button>
    </div>
    <div class="modal-body">
      <textarea id="note-modal-input" class="note-textarea" placeholder="What did you find? Any blockers? Lessons learned?" maxlength="500"></textarea>
      <div class="note-char-count"><span id="note-count">0</span>/500</div>
    </div>
    <div class="modal-footer">
      <button class="btn-secondary" data-action="closeNoteModal">Cancel</button>
      <button class="btn-primary" data-action="submitNote">Save Note</button>
    </div>
  </div>
</div>`;
}

/**
 * MCP Config Self-Service Modal
 *
 * Shows MCP endpoint, API key copy UI, and a ready-to-paste Claude Code config block.
 * The modal loads/generates the key client-side via /api/v1/auth/keys/current (GET)
 * and /api/v1/auth/keys/rotate (POST) — no server-side key is baked into the HTML.
 *
 * @returns {string} HTML string for the modal (hidden by default)
 */
export function buildMcpConfigModal() {
  return `<!-- ═══════ MCP CONFIG MODAL ═══════ -->
<div class="modal is-hidden" id="mcp-config-modal" role="dialog" aria-modal="true" aria-labelledby="mcp-config-modal-title">
  <div class="modal-overlay" data-action="closeMcpConfigModal"></div>
  <div class="modal-content mcp-modal-content">
    <div class="modal-header">
      <h2 id="mcp-config-modal-title">Connect your AI agent</h2>
      <button class="modal-close" data-action="closeMcpConfigModal" aria-label="Close agent connection modal" title="Close">×</button>
    </div>
    <div class="modal-body mcp-modal-body">
      <p class="mcp-intro">
        Use the config below to connect Claude Code, Cursor, or any MCP-compatible agent
        to your site's live data and action queue.
      </p>

      <!-- MCP endpoint row -->
      <div class="mcp-field-group">
        <label class="mcp-field-label" for="mcp-endpoint-display">MCP endpoint</label>
        <div class="mcp-copy-row">
          <input
            id="mcp-endpoint-display"
            class="mcp-field-input"
            type="text"
            readonly
            value=""
            aria-label="MCP endpoint URL"
          />
          <button class="mcp-copy-btn" data-action="callFn" data-fn="copyMcpField" data-arg1="mcp-endpoint-display" aria-label="Copy MCP endpoint">↗ Copy</button>
        </div>
      </div>

      <!-- API key row -->
      <div class="mcp-field-group">
        <label class="mcp-field-label" for="mcp-key-display">API key</label>
        <div class="mcp-copy-row">
          <input
            id="mcp-key-display"
            class="mcp-field-input mcp-key-input"
            type="password"
            readonly
            value=""
            placeholder="Loading…"
            aria-label="API key"
          />
          <button class="mcp-key-toggle-btn icon-btn" data-action="callFn" data-fn="toggleMcpKeyVisibility" aria-label="Show or hide API key" title="Show/hide key">◐</button>
          <button class="mcp-copy-btn" data-action="callFn" data-fn="copyMcpField" data-arg1="mcp-key-display" aria-label="Copy API key">↗ Copy</button>
        </div>
        <div id="mcp-key-status" class="mcp-key-status" role="status" aria-live="polite"></div>
        <button class="mcp-rotate-btn" id="mcp-rotate-key-btn" data-action="callFn" data-fn="rotateMcpKey" aria-label="Generate a new API key">
          ↻ Generate new key
        </button>
      </div>

      <!-- Ready-to-paste Claude Code config block -->
      <div class="mcp-field-group">
        <label class="mcp-field-label" for="mcp-config-block">Claude Code config (paste into <code>~/.claude/claude_desktop_config.json</code>)</label>
        <div class="mcp-config-block-wrap">
          <pre id="mcp-config-block" class="mcp-config-pre" aria-label="Claude Code config JSON"></pre>
          <button class="mcp-copy-btn mcp-copy-config-btn" data-action="callFn" data-fn="copyMcpConfigBlock" aria-label="Copy Claude Code config">↗ Copy config</button>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <a class="mcp-docs-link" href="https://modelcontextprotocol.io/docs" target="_blank" rel="noopener noreferrer">MCP documentation ↗</a>
      <button class="btn-secondary" data-action="closeMcpConfigModal">Close</button>
    </div>
  </div>
</div>`;
}

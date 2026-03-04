/**
 * Restructure the landing page:
 * 1. Add CSS for Sharing, AI Workflow, Product Stats sections
 * 2. Extend animations from 6 to 10 children
 * 3. Add Refer link to topbar
 * 4. Insert HTML sections in correct order
 *
 * File uses literal \\uXXXX escape sequences (NOT actual Unicode) and CRLF line endings.
 */
const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '..', 'src', 'workers', 'auth-gate-page.mjs');
let content = fs.readFileSync(filePath, 'utf8');
console.log('Read file, length:', content.length, 'lines:', content.split('\n').length);

// Helper: find a marker and verify it exists
function assertContains(marker, label) {
  if (!content.includes(marker)) {
    console.error('ERROR: Could not find ' + label + ' marker');
    console.error('Looking for:', JSON.stringify(marker));
    process.exit(1);
  }
}

// ────── Step 1: Add CSS for new sections ──────
// Note: New CSS uses literal \\u2500 to match existing file style
const newCSS = [
  '',
  '    /* \\u2500\\u2500 Sharing & Collaboration \\u2500\\u2500 */',
  '    .collab-section { margin-bottom:var(--space-2xl); }',
  '    .collab-section h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-sm); }',
  '    .collab-section .sub { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }',
  '    .collab-grid { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-sm); }',
  '    @media(max-width:640px) { .collab-grid { grid-template-columns:1fr; } }',
  '    .collab-card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); }',
  '    .collab-card .icon { font-size:1.25rem; margin-bottom:var(--space-xs); display:block; }',
  '    .collab-card .title { font-size:var(--text-sm); font-weight:600; margin-bottom:4px; }',
  '    .collab-card .desc { font-size:var(--text-xs); color:var(--text-tertiary); line-height:var(--leading-normal); }',
  '',
  '    /* \\u2500\\u2500 AI Workflow \\u2500\\u2500 */',
  '    .ai-workflow { margin-bottom:var(--space-2xl); }',
  '    .ai-workflow h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-sm); }',
  '    .ai-workflow .sub { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }',
  '    .ai-flow-steps { display:grid; grid-template-columns:repeat(3, 1fr); gap:var(--space-sm); }',
  '    @media(max-width:640px) { .ai-flow-steps { grid-template-columns:1fr; } }',
  '    .ai-flow-step { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); text-align:center; position:relative; }',
  '    .ai-flow-step .step-num { display:inline-flex; width:24px; height:24px; border-radius:50%; background:rgba(249,115,22,0.1); color:#f97316; font-size:var(--text-xs); font-weight:700; align-items:center; justify-content:center; margin-bottom:var(--space-sm); }',
  '    .ai-flow-step .step-title { font-size:var(--text-sm); font-weight:600; margin-bottom:4px; }',
  '    .ai-flow-step .step-desc { font-size:var(--text-xs); color:var(--text-tertiary); line-height:var(--leading-normal); }',
  '',
  '    /* \\u2500\\u2500 Product Stats \\u2500\\u2500 */',
  '    .stats-section { margin-bottom:var(--space-2xl); }',
  '    .stats-section h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-md); text-align:center; }',
  '    .stats-grid { display:grid; grid-template-columns:repeat(3, 1fr); gap:var(--space-md); }',
  '    @media(max-width:640px) { .stats-grid { grid-template-columns:1fr; } }',
  '    .stat-item { text-align:center; }',
  '    .stat-item .val { font-size:1.75rem; font-weight:700; color:var(--accent); }',
  '    .stat-item .lbl { font-size:var(--text-xs); color:var(--text-tertiary); margin-top:2px; }',
  '',
].join('\r\n');

const errorCSSMarker = '    /* \\u2500\\u2500 Error \\u2500\\u2500 */';
assertContains(errorCSSMarker, 'Error CSS');
content = content.replace(errorCSSMarker, newCSS + errorCSSMarker);
console.log('Step 1: CSS inserted');

// ────── Step 2: Extend animations ──────
const anim6 = '    .page > *:nth-child(6) { animation-delay:0.25s; }';
assertContains(anim6, 'Animation 6');
const animExtended = [
  '    .page > *:nth-child(6) { animation-delay:0.25s; }',
  '    .page > *:nth-child(7) { animation-delay:0.3s; }',
  '    .page > *:nth-child(8) { animation-delay:0.35s; }',
  '    .page > *:nth-child(9) { animation-delay:0.4s; }',
  '    .page > *:nth-child(10) { animation-delay:0.45s; }',
].join('\r\n');
content = content.replace(anim6, animExtended);
console.log('Step 2: Animations extended');

// ────── Step 3: Add Refer link ──────
// The file uses actual → character here (not \\u2192)
const demoLink = 'See Live Demo \u2192</a>';
assertContains(demoLink, 'Demo link');
const demoLinkWithRefer = 'See Live Demo \u2192</a>\r\n      <a href="${workerUrl}${NAV_ITEMS.refer.path}" style="color:var(--text-secondary);font-size:0.85rem;">${NAV_ITEMS.refer.icon}\\u00A0${NAV_ITEMS.refer.label}</a>';
content = content.replace(demoLink, demoLinkWithRefer);
console.log('Step 3: Refer link added');

// ────── Step 4: Insert HTML sections ──────

// 4a: Sharing section before WHAT YOU GET
const sharingHTML = [
  '    <!-- \\u2550\\u2550\\u2550 SHARING & COLLABORATION \\u2550\\u2550\\u2550 -->',
  '    <div class="collab-section">',
  '      <h2>\\uD83D\\uDD17 Share tasks with your team or freelancer</h2>',
  '      <p class="sub">Delegate SEO work with one-click share links. Recipients get a scoped view with full task context \\u2014 no account needed, no data leakage.</p>',
  '      <div class="collab-grid">',
  '        <div class="collab-card">',
  '          <span class="icon">\\uD83D\\uDCE4</span>',
  '          <div class="title">5 channels</div>',
  '          <div class="desc">Copy link, email, WhatsApp, Slack, or download as structured JSON for AI agents. Share via whatever tool your collaborator already uses.</div>',
  '        </div>',
  '        <div class="collab-card">',
  '          <span class="icon">\\uD83D\\uDD12</span>',
  '          <div class="title">Scoped access</div>',
  '          <div class="desc">Share a single task, a view, or a full report. Recipients see only what you allow. Links expire automatically.</div>',
  '        </div>',
  '        <div class="collab-card">',
  '          <span class="icon">\\u2705</span>',
  '          <div class="title">Mark done remotely</div>',
  '          <div class="desc">Collaborators can mark tasks complete from the shared view. Progress writes back to your cockpit in real time.</div>',
  '        </div>',
  '        <div class="collab-card">',
  '          <span class="icon">\\uD83C\\uDFF7\\uFE0F</span>',
  '          <div class="title">White-label ready</div>',
  '          <div class="desc">On Growth and Pro plans, shared views carry your brand colors, logo, and domain. Your clients see your brand, not ours.</div>',
  '        </div>',
  '      </div>',
  '    </div>',
  '',
].join('\r\n');

const viewsMarker = '    <!-- \\u2550\\u2550\\u2550 WHAT YOU GET \\u2550\\u2550\\u2550 -->';
assertContains(viewsMarker, 'WHAT YOU GET');
content = content.replace(viewsMarker, sharingHTML + viewsMarker);
console.log('Step 4a: Sharing section inserted');

// 4b: AI Workflow section
const aiWorkflowHTML = [
  '',
  '    <!-- \\u2550\\u2550\\u2550 AI WORKFLOW \\u2550\\u2550\\u2550 -->',
  '    <div class="ai-workflow">',
  '      <h2>\\u2B21 AI that works with your data, not around it</h2>',
  '      <p class="sub">The AI engine doesn\\u2019t just chat \\u2014 it reads your performance data, diagnoses patterns, and generates actionable output you can apply immediately.</p>',
  '      <div class="ai-flow-steps">',
  '        <div class="ai-flow-step">',
  '          <span class="step-num">1</span>',
  '          <div class="step-title">Ask</div>',
  '          <div class="step-desc">\\u201CWhy did my traffic drop?\\u201D or \\u201CRewrite my meta title for this keyword.\\u201D Natural language, no prompting tricks needed.</div>',
  '        </div>',
  '        <div class="ai-flow-step">',
  '          <span class="step-num">2</span>',
  '          <div class="step-title">Analyze</div>',
  '          <div class="step-desc">The engine cross-references your GSC data, page content, SERP analysis, and keyword intent to build a grounded answer.</div>',
  '        </div>',
  '        <div class="ai-flow-step">',
  '          <span class="step-num">3</span>',
  '          <div class="step-title">Act</div>',
  '          <div class="step-desc">Get a specific rewrite, a schema markup snippet, or a forecast with confidence scores. Copy, apply, and the system measures the result.</div>',
  '        </div>',
  '      </div>',
  '    </div>',
  '',
].join('\r\n');

// 4c: Product Stats section (no fake testimonial)
const statsHTML = [
  '    <!-- \\u2550\\u2550\\u2550 PRODUCT STATS \\u2550\\u2550\\u2550 -->',
  '    <div class="stats-section">',
  '      <h2>Built for founders who ship</h2>',
  '      <div class="stats-grid">',
  '        <div class="stat-item">',
  '          <div class="val">30s</div>',
  '          <div class="lbl">Setup time \\u2014 Google sign-in to first insight</div>',
  '        </div>',
  '        <div class="stat-item">',
  '          <div class="val">3</div>',
  '          <div class="lbl">Tasks per week \\u2014 focused, not overwhelming</div>',
  '        </div>',
  '        <div class="stat-item">',
  '          <div class="val">17</div>',
  '          <div class="lbl">Diagnostic types \\u2014 from a single Google sign-in</div>',
  '        </div>',
  '      </div>',
  '    </div>',
  '',
].join('\r\n');

const footerMarker = '    <!-- \\u2550\\u2550\\u2550 Footer \\u2550\\u2550\\u2550 -->';
assertContains(footerMarker, 'Footer');
content = content.replace(footerMarker, aiWorkflowHTML + statsHTML + footerMarker);
console.log('Step 4b+c: AI Workflow and Product Stats inserted');

// ────── Write file ──────
fs.writeFileSync(filePath, content, 'utf8');
const finalLines = content.split('\n').length;
console.log('\nDone! File saved with ' + finalLines + ' lines (was 754).');

/**
 * UI Utilities Module - Toasts, Modals, Helpers
 */

export function getUICode() {
  return `
  var pendingNoteCallback = null;

  window.openNoteModal = function(title, callback) {
    document.getElementById('note-modal-title').textContent = title || 'Add a note';
    document.getElementById('note-modal-input').value = '';
    document.getElementById('note-modal').classList.add('open');
    document.getElementById('note-modal-input').focus();
    pendingNoteCallback = callback;
  };

  window.closeNoteModal = function() {
    document.getElementById('note-modal').classList.remove('open');
    pendingNoteCallback = null;
  };

  window.submitNote = function() {
    var text = document.getElementById('note-modal-input').value.trim();
    if (pendingNoteCallback) pendingNoteCallback(text);
    closeNoteModal();
  };

  function showToast(msg) {
    var el = document.getElementById('cockpit-toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(function() { el.classList.remove('show'); }, 3000);
  }
  window.showToast = showToast;

  function celebrate() {
    var container = document.getElementById('celebration');
    container.classList.add('active');
    container.innerHTML = '';
    var colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];
    for (var i = 0; i < 40; i++) {
      var conf = document.createElement('div');
      conf.className = 'confetti';
      conf.style.left = (Math.random() * 100) + '%';
      conf.style.top = '-10px';
      conf.style.background = colors[Math.floor(Math.random() * colors.length)];
      conf.style.animationDelay = (Math.random() * 0.5) + 's';
      conf.style.animationDuration = (1 + Math.random()) + 's';
      container.appendChild(conf);
    }
    setTimeout(function() { container.classList.remove('active'); container.innerHTML = ''; }, 2500);
  }
  window.celebrate = celebrate;

  window.copyText = function(btn, text) {
    navigator.clipboard.writeText(text).then(function() {
      var orig = btn.textContent;
      btn.textContent = '✓ Copied';
      setTimeout(function() { btn.textContent = orig; }, 1500);
    }).catch(function() {
      showToast('Copy failed — try manually');
    });
  };

  window.copySibling = function(btn) {
    var container = btn.closest('.apc-compare');
    var box = container ? container.querySelector('.apc-compare-box') : null;
    if (!box) {
      var parent = btn.parentElement;
      box = parent ? parent.querySelector('pre, .apc-code-block') : null;
    }
    if (!box && btn.parentElement) {
      var rwParent = btn.closest('.ai-rw-after');
      if (rwParent) {
        var clone = rwParent.cloneNode(true);
        var btns = clone.querySelectorAll('button');
        btns.forEach(function(b) { b.remove(); });
        var text = clone.textContent.trim();
        if (text) {
          navigator.clipboard.writeText(text).then(function() {
            var orig = btn.textContent;
            btn.textContent = '✓ Copied';
            setTimeout(function() { btn.textContent = orig; }, 1500);
          }).catch(function() {
            showToast('Copy failed — try manually');
          });
          return;
        }
      }
    }
    var text = box ? box.textContent.trim() : '';
    if (!text) { showToast('Nothing to copy'); return; }
    navigator.clipboard.writeText(text).then(function() {
      var orig = btn.textContent;
      btn.textContent = '✓ Copied';
      setTimeout(function() { btn.textContent = orig; }, 1500);
    }).catch(function() {
      showToast('Copy failed — try manually');
    });
  };

  function escH(s) { 
    var d = document.createElement('div'); 
    d.textContent = s || ''; 
    return d.innerHTML; 
  }
  window.escH = escH;

  function rwStr(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || v.title || v.description || JSON.stringify(v);
    return String(v);
  }
  window.rwStr = rwStr;

  window.toggleDataAttribution = function() {
    var tooltip = document.getElementById('data-attribution-tooltip');
    if (tooltip) {
      tooltip.classList.toggle('show');
    }
  };

  window.toggleSiteHealthPanel = function() {
    var panel = document.getElementById('site-health-drilldown');
    var card = panel ? panel.closest('.site-health-card') : null;
    var trigger = card ? card.querySelector('.sh-card-clickable') : null;
    if (!panel) return;
    var isOpen = panel.style.display !== 'none';
    panel.style.display = isOpen ? 'none' : 'block';
    if (trigger) trigger.setAttribute('aria-expanded', String(!isOpen));
    var hint = card ? card.querySelector('.sh-expand-hint') : null;
    if (hint) hint.textContent = isOpen ? '▾' : '▴';
  };
`;
}

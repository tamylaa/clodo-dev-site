/**
 * AI Dashboard Assets — Inlined CSS and JS for AI-enhanced dashboard features
 *
 * Cloudflare Workers have no filesystem, so CSS and JS must be embedded
 * as strings. These assets provide AI-specific styling and functionality.
 */

// ══════════════════════════════════════════════════════════════════════════════
// CSS — AI-specific dashboard styles inlined as a single string
// ══════════════════════════════════════════════════════════════════════════════

export function getAIDashboardCSS() {
  return `/* AI Dashboard Enhancements */
.ai-indicator{position:absolute;top:8px;right:8px;background:linear-gradient(135deg,#8b5cf6 0%,#a855f7 100%);color:#fff;padding:2px 6px;border-radius:12px;font-size:.7rem;font-weight:600;text-transform:uppercase;letter-spacing:.03em;z-index:10}
.ai-powered-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:12px;font-size:.7rem;font-weight:600;background:linear-gradient(135deg,#8b5cf6 0%,#a855f7 100%);color:#fff;margin-left:.5rem}
.ai-powered-badge::before{content:'🤖';font-size:.8rem}
.ai-confidence{display:inline-block;margin-left:.5rem;padding:1px 6px;border-radius:8px;font-size:.65rem;font-weight:600;text-transform:uppercase}
.ai-confidence-high{background:#dcfce7;color:#15803d}
.ai-confidence-medium{background:#fef3c7;color:#a16207}
.ai-confidence-low{background:#fee2e2;color:#dc2626}
.ai-insight-card{background:linear-gradient(135deg,#f8fafc 0%,#f1f5f9 100%);border:1px solid #e2e8f0;border-left:4px solid #8b5cf6;border-radius:8px;padding:1.25rem;margin-bottom:1rem;position:relative}
.ai-insight-card .ai-indicator{background:linear-gradient(135deg,#8b5cf6 0%,#a855f7 100%)}
.ai-reasoning{background:#f8f4ff;border:1px solid #e9d5ff;border-radius:6px;padding:.75rem;margin:.75rem 0;font-size:.85rem;color:#6b46c1}
.ai-reasoning-title{font-weight:600;margin-bottom:.25rem;display:flex;align-items:center;gap:.5rem}
.ai-reasoning-title::before{content:'🧠';font-size:1rem}
.ai-recommendation{background:#f0f9ff;border:1px solid #bfdbfe;border-radius:6px;padding:.75rem;margin:.75rem 0}
.ai-recommendation-title{font-weight:600;color:#1d4ed8;margin-bottom:.25rem;display:flex;align-items:center;gap:.5rem}
.ai-recommendation-title::before{content:'💡';font-size:1rem}
.ai-cluster{background:#fefce8;border:1px solid #fde68a;border-radius:6px;padding:.75rem;margin:.75rem 0}
.ai-cluster-title{font-weight:600;color:#a16207;margin-bottom:.25rem;display:flex;align-items:center;gap:.5rem}
.ai-cluster-title::before{content:'🎯';font-size:1rem}
.ai-anomaly{background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:.75rem;margin:.75rem 0}
.ai-anomaly-title{font-weight:600;color:#dc2626;margin-bottom:.25rem;display:flex;align-items:center;gap:.5rem}
.ai-anomaly-title::before{content:'⚠️';font-size:1rem}
.ai-processing{opacity:.7;pointer-events:none;position:relative}
.ai-processing::after{content:'';position:absolute;top:50%;left:50%;width:20px;height:20px;margin:-10px 0 0 -10px;border:2px solid #8b5cf6;border-top:2px solid transparent;border-radius:50%;animation:ai-spin 1s linear infinite}
@keyframes ai-spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}
.ai-status{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:12px;font-size:.7rem;font-weight:600;margin-left:.5rem}
.ai-status-active{background:#dcfce7;color:#15803d}
.ai-status-active::before{content:'🟢'}
.ai-status-fallback{background:#fef3c7;color:#a16207}
.ai-status-fallback::before{content:'🟡'}
.ai-status-error{background:#fee2e2;color:#dc2626}
.ai-status-error::before{content:'🔴'}
.ai-metrics-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:.75rem;margin:1rem 0}
.ai-metric-card{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:1rem;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.ai-metric-value{font-size:1.2rem;font-weight:700;color:#1d4ed8;margin-bottom:.25rem}
.ai-metric-label{font-size:.8rem;color:#64748b}
.ai-enhanced-section{position:relative}
.ai-enhanced-section::before{content:'AI Enhanced';position:absolute;top:-8px;right:12px;background:linear-gradient(135deg,#8b5cf6 0%,#a855f7 100%);color:#fff;padding:2px 8px;border-radius:12px;font-size:.65rem;font-weight:600;text-transform:uppercase;z-index:5}
.ai-suggestions{background:#f8f9ff;border:1px solid #d1d5ff;border-radius:8px;padding:1rem;margin:1rem 0}
.ai-suggestions-title{font-weight:600;color:#3730a3;margin-bottom:.5rem;display:flex;align-items:center;gap:.5rem}
.ai-suggestions-title::before{content:'🎯';font-size:1rem}
.ai-suggestion-item{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:.75rem;margin-bottom:.5rem;display:flex;justify-content:space-between;align-items:flex-start;gap:1rem}
.ai-suggestion-content{flex:1}
.ai-suggestion-actions{display:flex;gap:.5rem;flex-shrink:0}
.ai-feedback-btn{padding:4px 12px;border-radius:6px;font-size:.8rem;font-weight:600;cursor:pointer;border:1px solid;transition:all .2s}
.ai-feedback-btn:hover{transform:translateY(-1px)}
.ai-feedback-positive{background:#dcfce7;color:#15803d;border-color:#bbf7d0}
.ai-feedback-positive:hover{background:#bbf7d0}
.ai-feedback-negative{background:#fee2e2;color:#dc2626;border-color:#fecaca}
.ai-feedback-negative:hover{background:#fecaca}
.ai-learning-indicator{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:12px;font-size:.7rem;font-weight:600;background:#e0f2fe;color:#0369a1;margin-left:.5rem}
.ai-learning-indicator::before{content:'🧠';font-size:.8rem}
.ai-confidence-bar{display:flex;align-items:center;gap:.5rem;margin:.5rem 0}
.ai-confidence-fill{height:6px;background:#e2e8f0;border-radius:3px;overflow:hidden;flex:1}
.ai-confidence-progress{height:100%;background:linear-gradient(90deg,#22c55e,#4ade80);border-radius:3px;transition:width .3s ease}
.ai-confidence-label{font-size:.75rem;color:#64748b;min-width:60px;text-align:right}`;
}

// ══════════════════════════════════════════════════════════════════════════════
// JS — AI-specific dashboard client-side JavaScript inlined as a single string
// ══════════════════════════════════════════════════════════════════════════════

export function getAIDashboardJS() {
  return `// AI Dashboard Enhancements — Inlined for Cloudflare Workers
function showAIStatus(status, message) {
  const indicator = document.querySelector('.ai-status');
  if (!indicator) return;

  const statusClasses = {
    'active': 'ai-status-active',
    'fallback': 'ai-status-fallback',
    'error': 'ai-status-error'
  };

  // Remove existing status classes
  Object.values(statusClasses).forEach(cls => indicator.classList.remove(cls));

  // Add new status class
  if (statusClasses[status]) {
    indicator.classList.add(statusClasses[status]);
  }

  // Update text content
  const statusText = {
    'active': 'AI Active',
    'fallback': 'AI Fallback',
    'error': 'AI Error'
  };

  indicator.textContent = statusText[status] || status;
  if (message) {
    indicator.title = message;
  }
}

function updateAIConfidence(element, confidence) {
  if (!element || typeof confidence !== 'number') return;

  // Remove existing confidence classes
  element.classList.remove('ai-confidence-high', 'ai-confidence-medium', 'ai-confidence-low');

  let confidenceClass = 'ai-confidence-low';
  if (confidence >= 0.8) confidenceClass = 'ai-confidence-high';
  else if (confidence >= 0.6) confidenceClass = 'ai-confidence-medium';

  element.classList.add(confidenceClass);
  element.textContent = Math.round(confidence * 100) + '%';
}

function showAIProcessing(element, isProcessing) {
  if (!element) return;

  if (isProcessing) {
    element.classList.add('ai-processing');
  } else {
    element.classList.remove('ai-processing');
  }
}

async function submitAIFeedback(recommendationId, feedback, details) {
  try {
    const response = await fetch('/dashboard/ai-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recommendationId,
        feedback,
        details,
        timestamp: new Date().toISOString()
      })
    });

    if (!response.ok) throw new Error('Feedback submission failed');

    const result = await response.json();
    if (result.success) {
      showToast('Thanks for the feedback! This helps improve AI recommendations.', '🙏');
      return true;
    } else {
      throw new Error(result.error || 'Unknown error');
    }
  } catch (error) {
    console.error('AI feedback error:', error);
    showToast('Feedback submission failed: ' + error.message, '❌');
    return false;
  }
}

function initializeAIEnhancements() {
  // Add AI status indicator to header
  const header = document.querySelector('.header');
  if (header && !document.querySelector('.ai-status')) {
    const statusEl = document.createElement('div');
    statusEl.className = 'ai-status ai-status-active';
    statusEl.textContent = 'AI Active';
    statusEl.title = 'AI engine is active and enhancing recommendations';
    header.appendChild(statusEl);
  }

  // Add click handlers for AI feedback buttons
  document.addEventListener('click', function(e) {
    if (e.target.classList.contains('ai-feedback-positive') || e.target.classList.contains('ai-feedback-negative')) {
      e.preventDefault();
      const button = e.target;
      const card = button.closest('.ai-suggestion-item');
      if (!card) return;

      const recommendationId = card.dataset.recommendationId;
      const feedback = button.classList.contains('ai-feedback-positive') ? 'positive' : 'negative';

      if (recommendationId) {
        submitAIFeedback(recommendationId, feedback);
        // Disable buttons after feedback
        card.querySelectorAll('.ai-feedback-btn').forEach(btn => btn.disabled = true);
        card.querySelectorAll('.ai-feedback-btn').forEach(btn => btn.textContent = '✓ Thanks!');
      }
    }
  });

  // Initialize AI confidence bars
  document.querySelectorAll('.ai-confidence-bar').forEach(bar => {
    const progress = bar.querySelector('.ai-confidence-progress');
    const label = bar.querySelector('.ai-confidence-label');
    if (progress && label) {
      const confidence = parseFloat(label.dataset.confidence || 0);
      progress.style.width = (confidence * 100) + '%';
    }
  });

  // Add AI enhancement indicators to relevant sections
  const sectionsToEnhance = [
    { selector: '.section-title', text: 'AI Enhanced' },
    { selector: '.action-plan', text: 'AI Powered' }
  ];

  sectionsToEnhance.forEach(({ selector, text }) => {
    document.querySelectorAll(selector).forEach(section => {
      if (!section.querySelector('.ai-enhanced-section')) {
        const indicator = document.createElement('span');
        indicator.className = 'ai-powered-badge';
        indicator.textContent = text;
        indicator.style.fontSize = '0.7rem';
        section.appendChild(indicator);
      }
    });
  });
}

// Auto-initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeAIEnhancements);
} else {
  initializeAIEnhancements();
}

// Export functions for global access
window.showAIStatus = showAIStatus;
window.updateAIConfidence = updateAIConfidence;
window.showAIProcessing = showAIProcessing;
window.submitAIFeedback = submitAIFeedback;`;
}

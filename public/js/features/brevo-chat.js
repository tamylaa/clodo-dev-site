/**
 * Brevo Chat Integration Module
 *
 * Integrates Brevo live chat widget as an engagement magnet
 * Loads after the first tap, key press or scroll
 */

class BrevoChatManager {
  constructor() {
    this.isLoaded = false;
    this.isEnabled = true; // Feature flag
    this.websiteId = null; // To be set from config
  }

  /**
   * Initialize Brevo Chat
   * @param {Object} config - Configuration object
   */
  init(config = {}) {
    if (!this.isEnabled) {
      console.log('[BrevoChat] Disabled by feature flag');
      return;
    }

    this.websiteId = config.websiteId || '68fe79edfbaca7d0230ae87d'; // Your actual Brevo website ID

    // The widget is 400 KB and keeps a phone busy for a second, so it waits until
    // the visitor does something. Nobody opens a chat before that
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    const start = () => {
      events.forEach(name => window.removeEventListener(name, start));
      (window.requestIdleCallback || setTimeout)(() => this.loadChat());
    };
    events.forEach(name => window.addEventListener(name, start, { passive: true }));
  }

  /**
   * Load Brevo chat widget using the official Brevo Conversations code
   */
  loadChat() {
    if (this.isLoaded) return;

    try {
      // Use the official Brevo Conversations initialization code
      (function(d, w, c) {
        w.BrevoConversationsID = this.websiteId;
        w[c] = w[c] || function() {
          (w[c].q = w[c].q || []).push(arguments);
        };
        var s = d.createElement('script');
        s.async = true;
        s.src = 'https://conversations-widget.brevo.com/brevo-conversations.js';
        
        // Add nonce for CSP compliance
        const nonce = d.querySelector('script[nonce]')?.nonce;
        if (nonce) {
          s.nonce = nonce;
        }
        
        s.onload = () => {
          this.isLoaded = true;
          console.log('[BrevoChat] Widget loaded successfully');
          this.trackEngagement();
        };
        
        s.onerror = (error) => {
          console.error('[BrevoChat] Failed to load widget:', error);
          this.handleFallback();
        };
        
        if (d.head) d.head.appendChild(s);
      }).call(this, document, window, 'BrevoConversations');

    } catch (error) {
      console.error('[BrevoChat] Initialization error:', error);
      this.handleFallback();
    }
  }

  /**
   * Track engagement events
   */
  trackEngagement() {
    // Track chat events if Google Analytics is available
    if (window.gtag) {
      // Listen for Brevo chat events (if exposed)
      // This would need to be customized based on Brevo's event API
    }
  }

  /**
   * Handle fallback when chat fails to load
   */
  handleFallback() {
    // Could show a static contact link or form
    console.log('[BrevoChat] Using fallback contact method');
  }

  /**
   * Manually show/hide chat widget
   */
  show() {
    if (window.BrevoConversations && window.BrevoConversations.show) {
      window.BrevoConversations.show();
    }
  }

  hide() {
    if (window.BrevoConversations && window.BrevoConversations.hide) {
      window.BrevoConversations.hide();
    }
  }
}

// Export for use in main.js
export default BrevoChatManager;
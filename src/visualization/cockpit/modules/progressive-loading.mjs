/**
 * Progressive Loading Module
 * Implements prioritized content loading with skeleton states
 */

export function getProgressiveLoadingCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // PROGRESSIVE LOADING — Prioritized content loading
  // ══════════════════════════════════════════════════════════════

  // Priority 2: Load within 1 second (show skeleton while loading)
  function loadPriority2Content() {
    // Load priority card content
    setTimeout(() => {
      const skeleton = document.getElementById('priority-card-skeleton');
      const content = document.getElementById('priority-cards-container');
      if (skeleton && content) {
        skeleton.style.display = 'none';
        content.style.display = 'block';
      }
    }, 100);

    // Load AI outlook content
    setTimeout(() => {
      const skeleton = document.getElementById('ai-outlook-skeleton');
      const content = document.getElementById('ai-outlook-container');
      if (skeleton && content) {
        skeleton.style.display = 'none';
        content.style.display = 'block';
      }
    }, 200);
  }

  // Priority 3: Load within 3 seconds (show skeleton while loading)
  function loadPriority3Content() {
    // Load mini trend chart — show container first, then render SVG
    // The container must be visible for SVG rendering to work correctly
    // in all browsers. Using setTimeout(500) to ensure DOM is ready.
    setTimeout(function() {
      var skeleton = document.getElementById('mini-trend-skeleton');
      var content = document.getElementById('mini-trend-container');
      if (skeleton && content) {
        skeleton.style.display = 'none';
        content.style.display = 'block';
        // Render SVG after container is visible
        requestAnimationFrame(function() {
          if (window.renderMiniTrendChart) {
            window.renderMiniTrendChart();
          }
        });
      }
    }, 500);

    // Load health score breakdown (if exists)
    setTimeout(() => {
      // Health breakdown loading logic would go here
    }, 1000);

    // Load content rewrites section (if exists)
    setTimeout(() => {
      // Content rewrites loading logic would go here
    }, 1500);
  }

  // Priority 4: Load on demand (only when tab is opened)
  function loadPriority4Content(tabName) {
    switch(tabName) {
      case 'explore':
        // Load keyword opportunity map, geographic reach map, device breakdown
        if (!window.__exploreLoaded) {
          setTimeout(() => {
            // Load traffic trend chart
            const trafficSkeleton = document.getElementById('explore-traffic-trend-skeleton');
            const trafficContent = document.getElementById('explore-traffic-trend-content');
            if (trafficSkeleton && trafficContent) {
              trafficSkeleton.style.display = 'none';
              trafficContent.style.display = 'block';
            }

            // Load keyword opportunity map
            const keywordSkeleton = document.getElementById('keyword-opportunity-skeleton');
            const keywordContent = document.getElementById('keyword-opportunity-content');
            if (keywordSkeleton && keywordContent) {
              keywordSkeleton.style.display = 'none';
              keywordContent.style.display = 'block';
            }

            // Trigger chart rendering if explore charts are enabled
            if (window.renderExploreCharts) {
              window.renderExploreCharts();
            }
            window.__exploreLoaded = true;
          }, 100);
        }
        break;

      case 'ai':
        // Load AI chat history, traffic forecasts
        if (!window.__aiChatLoaded) {
          setTimeout(() => {
            if (window.initializeAIChat) {
              window.initializeAIChat();
            }
            window.__aiChatLoaded = true;
          }, 100);
        }
        break;
    }
  }

  // Priority 5: Never block render (lazy load or defer)
  function loadPriority5Content() {
    // Load content briefs with intersection observer
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const target = entry.target;
            if (target.id === 'content-briefs-placeholder') {
              // Load content briefs
              setTimeout(() => {
                const placeholder = document.getElementById('content-briefs-placeholder');
                const content = document.getElementById('content-briefs-content');
                if (placeholder && content) {
                  placeholder.style.display = 'none';
                  content.style.display = 'block';
                }
              }, 100);
              observer.unobserve(target);
            }
          }
        });
      }, { rootMargin: '50px' });

      // Observe placeholders
      document.querySelectorAll('.lazy-load-placeholder').forEach(el => {
        observer.observe(el);
      });
    } else {
      // Fallback for browsers without IntersectionObserver
      setTimeout(() => {
        document.querySelectorAll('.lazy-load-placeholder').forEach(el => {
          if (el.id === 'content-briefs-placeholder') {
            const placeholder = document.getElementById('content-briefs-placeholder');
            const content = document.getElementById('content-briefs-content');
            if (placeholder && content) {
              placeholder.style.display = 'none';
              content.style.display = 'block';
            }
          }
        });
      }, 2000);
    }
  }

  // Initialize progressive loading
  window.initializeProgressiveLoading = function() {
    // Start loading priority 2 content immediately
    loadPriority2Content();

    // Load priority 3 content after a brief delay
    setTimeout(loadPriority3Content, 300);

    // Load priority 5 content (lazy loading)
    loadPriority5Content();

    // Set up tab change listeners for priority 4 content
    const originalSwitchView = window.switchView;
    window.switchView = function(viewName, ...args) {
      // Call original function
      originalSwitchView.apply(this, [viewName, ...args]);

      // Load priority 4 content for the new tab
      loadPriority4Content(viewName);
    };
  };
  `;
}
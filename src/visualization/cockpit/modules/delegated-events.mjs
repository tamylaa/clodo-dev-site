/**
 * Delegated events for cockpit shell interactions.
 *
 * This provides a CSP-friendly alternative to inline onclick/onchange for
 * shared controls (header, footer, export menu, modals, page detail panel).
 */

export function getDelegatedEventsCode() {
    return `
  function _collectActionArgs(el) {
    var args = [];
    for (var i = 1; i <= 6; i++) {
      var key = 'data-arg' + i;
      if (el && el.hasAttribute && el.hasAttribute(key)) {
        args.push(el.getAttribute(key));
      }
    }
    return args;
  }

  function _invokeWindowFunction(fnName, args, includeElement, el) {
    if (!fnName || typeof window[fnName] !== 'function') {
      return;
    }
    var finalArgs = Array.isArray(args) ? args.slice() : [];
    if (includeElement) {
      finalArgs.unshift(el);
    }
    window[fnName].apply(window, finalArgs);
  }

  function _emitActionTelemetry(action, el) {
    var payload = {
      action: action || 'unknown',
      fn: el && el.getAttribute ? el.getAttribute('data-fn') : null,
      section: el && el.getAttribute ? el.getAttribute('data-section') : null,
      view: el && el.closest ? (el.closest('[id^="view-"]') && el.closest('[id^="view-"]').id) : null,
    };

    if (typeof window.trackCockpitAction === 'function') {
      window.trackCockpitAction(payload);
      return;
    }
    if (typeof window._trackUiAction === 'function') {
      window._trackUiAction(payload);
    }
  }

  window.runDataAction = function(action, el, event) {
    if (!action) {
      return;
    }

    _emitActionTelemetry(action, el);

    switch (action) {
      case 'callFn': {
        _invokeWindowFunction(el && el.getAttribute('data-fn'), _collectActionArgs(el), false, el);
        return;
      }
      case 'callFnWithEl': {
        _invokeWindowFunction(el && el.getAttribute('data-fn'), _collectActionArgs(el), true, el);
        return;
      }
      case 'callFnWithEvent': {
        var eventFnName = el && el.getAttribute('data-fn');
        if (eventFnName && typeof window[eventFnName] === 'function') {
          window[eventFnName].apply(window, [event].concat(_collectActionArgs(el)));
        }
        return;
      }
      case 'callFnWithElAndEvent': {
        var elEventFnName = el && el.getAttribute('data-fn');
        if (elEventFnName && typeof window[elEventFnName] === 'function') {
          window[elEventFnName].apply(window, [el, event].concat(_collectActionArgs(el)));
        }
        return;
      }
      case 'callFnWithArgsAndEl': {
        var argsElFnName = el && el.getAttribute('data-fn');
        if (argsElFnName && typeof window[argsElFnName] === 'function') {
          window[argsElFnName].apply(window, _collectActionArgs(el).concat([el]));
        }
        return;
      }
      case 'callFnWithArgsAndEvent': {
        var argsEventFnName = el && el.getAttribute('data-fn');
        if (argsEventFnName && typeof window[argsEventFnName] === 'function') {
          window[argsEventFnName].apply(window, _collectActionArgs(el).concat([event]));
        }
        return;
      }
      case 'grToggleSignals': {
        var tableId = (el && el.getAttribute('data-table-id')) || '';
        if (tableId && window.grToggleSignals) {
          window.grToggleSignals(tableId);
        }
        return;
      }
      case 'agentApprove': {
        var agentId = (el && el.getAttribute('data-agent-id')) || '';
        if (agentId && window.agentApprove) {
          window.agentApprove(agentId);
        }
        return;
      }
      case 'agentTogglePolicy': {
        if (window.agentTogglePolicy) {
          window.agentTogglePolicy(Boolean(el && Object.prototype.hasOwnProperty.call(el, 'checked') && el.checked));
        }
        return;
      }
      case 'closeAgentDetailOverlay': {
        var overlay = document.getElementById('agent-detail-overlay');
        if (overlay) {
          overlay.style.display = 'none';
        }
        return;
      }
      case 'switchProperty': {
        if (window.switchProperty) {
          window.switchProperty(el && Object.prototype.hasOwnProperty.call(el, 'value') ? el.value : '');
        }
        return;
      }
      default: {
        var fn = window[action];
        if (typeof fn === 'function') {
          fn();
        }
      }
    }
  };

  document.addEventListener('click', function(event) {
    var actionEl = event.target.closest('[data-action]');
    if (!actionEl) {
      return;
    }

    if (actionEl.getAttribute('data-stop-prop') === 'true') {
      event.stopPropagation();
    }
    if (actionEl.getAttribute('data-prevent-default') === 'true') {
      event.preventDefault();
    }
    window.runDataAction(actionEl.getAttribute('data-action'), actionEl, event);
  });

  document.addEventListener('change', function(event) {
    var changeEl = event.target.closest('[data-change-action]');
    if (!changeEl) {
      return;
    }
    window.runDataAction(changeEl.getAttribute('data-change-action'), changeEl, event);
  });

  document.addEventListener('input', function(event) {
    var inputEl = event.target.closest('[data-input-action]');
    if (!inputEl) {
      return;
    }
    window.runDataAction(inputEl.getAttribute('data-input-action'), inputEl, event);
  });

  document.addEventListener('keydown', function(event) {
    var keyEl = event.target.closest('[data-keydown-action]');
    if (!keyEl) {
      return;
    }
    window.runDataAction(keyEl.getAttribute('data-keydown-action'), keyEl, event);
  });
`;
}

(function () {
  function qs(id) { return document.getElementById(id); }

  function setText(el, text) {
    if (el) el.textContent = String(text);
  }

  function updateFromState() {
    try {
      const count = (window.pluginState?.getState()?.userMacros?.list?.length) ?? 0;
      setText(qs('sb-macros-count'), count);
    } catch (e) {
      // noop
    }
  }

  // Public API for other modules
  window.updateStatusBar = function updateStatusBar(payload) {
    if (!payload) return;
    if (typeof payload.macrosCount === 'number') setText(qs('sb-macros-count'), payload.macrosCount);
    if (typeof payload.message === 'string') setText(qs('sb-message'), payload.message);
    if (typeof payload.mode === 'string') setText(qs('sb-mode'), payload.mode);
  };

  // Initial fill when DOM is ready
  if (!window.__StatusBarBound) {
    window.__StatusBarBound = true;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', updateFromState, { once: true });
    } else {
      updateFromState();
    }
  }

  // Optional: listen to simple custom events if present later
  if (!window.__StatusBarListUpdatedBound) {
    window.addEventListener('macros:list:updated', (e) => {
      const n = Array.isArray(e.detail?.list) ? e.detail.list.length : undefined;
      if (typeof n === 'number') setText(qs('sb-macros-count'), n);
    });
    window.__StatusBarListUpdatedBound = true;
  }
})();

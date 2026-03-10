/**
 * ConsoleModeManager
 * Centralizes entering/exiting Console full-view mode (via Activity Bar).
 * Avoids re-entrancy loops and isolates DOM + state updates.
 */
class ConsoleModeManager {
  #pluginState;
  #active = false;
  #inTransition = false;
  #pendingTimer = null;

  constructor(pluginState) {
    this.#pluginState = pluginState;
  }

  isActive() { return this.#active; }

  enterFull() {
    if (this.#active || this.#inTransition) return;
    this.#inTransition = true;
    try {
      const oc = window.__origConsole || console;
      oc.log('[ConsoleMode]', 'enterFull');
      // Suppress capture during DOM flips
      window.__suppressConsoleCapture = true;
      document.body.classList.add('console-view-active');
      oc.log('[ConsoleMode]', 'classApplied', { active: document.body.classList.contains('console-view-active') });

      // Ensure console panel is visible
      const panel = document.getElementById('console-panel');
      if (panel) panel.style.display = 'flex';
      try { window.consoleManager?.flushPending?.(); } catch(_) {}
      oc.log('[ConsoleMode]', 'panelDisplay', { panel: !!panel, display: panel?.style?.display });

      // Update state if needed
      try {
        const state = this.#pluginState?.getState?.();
        if (state && state.console?.isVisible !== true) {
          this.#pluginState.updateState({
            console: { ...(state.console || {}), isVisible: true }
          });
        }
      } catch (_) {}

      this.#active = true;
      oc.log('[ConsoleMode]', 'enterFull:done');
    } finally {
      // Release suppression next tick
      setTimeout(() => { window.__suppressConsoleCapture = false; }, 0);
      this.#inTransition = false;
    }
  }

  exit() {
    if (!this.#active || this.#inTransition) return;
    this.#inTransition = true;
    try {
      const oc = window.__origConsole || console;
      oc.log('[ConsoleMode]', 'exit');
      window.__suppressConsoleCapture = true;
      // Cancel pending delayed entry if any
      if (this.#pendingTimer) {
        clearTimeout(this.#pendingTimer);
        this.#pendingTimer = null;
      }
      document.body.classList.remove('console-view-active');

      // Hide console panel
      const panel = document.getElementById('console-panel');
      if (panel) panel.style.display = 'none';

      // Update state if needed
      try {
        const state = this.#pluginState?.getState?.();
        if (state && state.console?.isVisible !== false) {
          this.#pluginState.updateState({
            console: { ...(state.console || {}), isVisible: false }
          });
        }
      } catch (_) {}

      this.#active = false;
      oc.log('[ConsoleMode]', 'exit:done');
    } finally {
      setTimeout(() => { window.__suppressConsoleCapture = false; }, 0);
      this.#inTransition = false;
    }
  }

  enterFullDelayed(ms = 2000) {
    const oc = window.__origConsole || console;
    oc.log('[ConsoleMode]', 'enterFullDelayed', { ms });
    // Cancel previous request
    if (this.#pendingTimer) {
      clearTimeout(this.#pendingTimer);
      this.#pendingTimer = null;
    }
    // Mark inactive now; show after delay only if user still wants it
    this.#pendingTimer = setTimeout(() => {
      this.#pendingTimer = null;
      oc.log('[ConsoleMode]', 'timerFired');
      // If user navigated away before delay ends, do nothing
      if (document.body.classList.contains('console-view-active')) return; // already active
      this.enterFull();
    }, Math.max(0, ms|0));
  }
}

if (typeof window !== 'undefined') {
  window.ConsoleModeManager = ConsoleModeManager;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ConsoleModeManager;
}

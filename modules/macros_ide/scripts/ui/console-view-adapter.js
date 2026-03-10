/**
 * @fileoverview Presentation adapter for the console panel.
 * Handles DOM manipulation and rendering for the bottom console panel.
 */
class ConsoleViewAdapter {
  #pluginState;
  #consolePanel;
  #logOutput;
  #dragHandle = null;
  #externalToggleBtn = null;
  #pendingLogs = [];
  #flushScheduled = false;
  #maxLogs = 1000;

  /**
   * @param {PluginState} pluginState
   */
  constructor(pluginState) {
    if (!pluginState) {
      throw new Error('ConsoleViewAdapter requires a PluginState instance');
    }
    this.#pluginState = pluginState;
  }

  /**
   * Initialize DOM structure and acquire sidebar references.
   */
  initialize() {
    this.#createConsoleDOM();
  }

  /**
   * Update maximum number of entries retained in the view.
   * @param {number} max
   */
  setMaxLogs(max) {
    if (typeof max === 'number' && max > 0) {
      this.#maxLogs = max;
    }
  }

  /**
   * Handle a captured log entry.
   * @param {{ level: string, args: any[], timestamp: number }} log
   * @param {{ panelHidden?: boolean }} context
   */
  handleEntry(log, context = {}) {
    if (!log) return;

    if (log.level === 'clear') {
      this.clear();
      return;
    }

    try {
      if (typeof log.args?.[0] === 'string' && /^([\[\(]?ConsoleMode\]|\[ActivityBar\]|ConsoleManager)/.test(log.args[0])) {
        return;
      }
    } catch (_) {}

    const panelHidden = !!context.panelHidden;
    if (!this.#logOutput || panelHidden) {
      this.#pendingLogs.push(log);
      return;
    }

    this.#renderLog(log);
    this.#autoScroll();

    // TASK-118: Update PerfectScrollbar after individual log render (double RAF to ensure layout complete)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          window.macroTreeManager?.updateScrollMenu?.();
        } catch (_) {}
      });
    });
  }

  /**
   * Flush buffered logs to DOM.
   */
  flushPending() {
    if (!this.#pendingLogs.length || this.#flushScheduled) return;
    this.#flushScheduled = true;

    const process = () => {
      if (!this.#logOutput) {
        this.#flushScheduled = false;
        return;
      }
      const batch = this.#pendingLogs.splice(0, 100);
      batch.forEach((log) => {
        if (log.level === 'clear') {
          this.clear();
        } else {
          this.#renderLog(log);
        }
      });
      this.#autoScroll();

      // TASK-118: Update PerfectScrollbar after batch processing (double RAF to ensure layout complete)
      if (!this.#pendingLogs.length) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            try {
              window.macroTreeManager?.updateScrollMenu?.();
            } catch (_) {}
          });
        });
        this.#flushScheduled = false;
      } else {
        requestAnimationFrame(process);
      }
    };

    requestAnimationFrame(process);
  }

  /**
   * Clear DOM and pending buffers.
   */
  clear() {
    this.#pendingLogs = [];
    if (this.#logOutput) this.#logOutput.innerHTML = '';

    // TASK-118: Update PerfectScrollbar after clearing logs (double RAF to ensure layout complete)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          window.macroTreeManager?.updateScrollMenu?.();
        } catch (_) {}
      });
    });
  }

  /**
   * Determine if the console panel is currently visible.
   * @returns {boolean}
   */
  isPanelVisible() {
    return this.#consolePanel ? this.#consolePanel.style.display !== 'none' : false;
  }

  /**
   * Show or hide the console panel and associated controls.
   * @param {boolean} visible
   */
  setPanelVisible(visible) {
    if (!this.#consolePanel) return;
    this.#consolePanel.style.display = visible ? 'flex' : 'none';
    if (this.#dragHandle) {
      this.#dragHandle.style.display = visible ? 'block' : 'none';
    }
    if (this.#externalToggleBtn) {
      this.#externalToggleBtn.innerHTML = visible ? '▼' : '▶';
      this.#externalToggleBtn.title = visible ? 'Hide console' : 'Show console';
    }
  }

  /**
   * Toggle panel visibility and return the new state.
   * @returns {boolean} visible state after toggle
   */
  togglePanel() {
    const next = !this.isPanelVisible();
    this.setPanelVisible(next);
    return next;
  }

  /**
   * Update panel height in pixels.
   * @param {number} height
   */
  setPanelHeight(height) {
    if (!this.#consolePanel || typeof height !== 'number' || height <= 0) return;
    this.#consolePanel.style.height = `${height}px`;
  }

  /**
   * Retrieve current panel height in pixels.
   * @returns {number}
   */
  getPanelHeight() {
    if (!this.#consolePanel) return 0;
    const value = parseInt(this.#consolePanel.style.height, 10);
    return Number.isFinite(value) ? value : 0;
  }

  /**
   * Destroy references and clear buffers.
   */
  destroy() {
    this.clear();
    this.#pendingLogs = [];
    this.#flushScheduled = false;
  }

  getPanel() { return this.#consolePanel; }
  getLogOutput() { return this.#logOutput; }
  getDragHandle() { return this.#dragHandle; }
  getToggleButton() { return this.#externalToggleBtn; }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  #createConsoleDOM() {
    const testId = window.TestId
    this.#externalToggleBtn = null;
    this.#dragHandle = null;

    this.#consolePanel = document.createElement('div');
    this.#consolePanel.id = 'console-panel';
    this.#consolePanel.className = 'console-panel';
    this.#consolePanel.style.display = 'none';
    testId?.setTestId?.(this.#consolePanel, 'console-panel');

    this.#logOutput = document.createElement('div');
    this.#logOutput.id = 'console-output';
    this.#logOutput.className = 'console-output';
    testId?.setTestId?.(this.#logOutput, 'console-output');

    const header = document.createElement('div');
    header.id = 'console-header';
    header.className = 'console-header';
    testId?.setTestId?.(header, 'console-header');

    const title = document.createElement('div');
    title.className = 'console-title';
    title.textContent = 'Console';

    const buttonsDiv = document.createElement('div');
    buttonsDiv.className = 'console-buttons';

    const saveBtn = document.createElement('button');
    saveBtn.id = 'console-save-btn';
    saveBtn.className = 'console-btn';
    saveBtn.title = 'Save logs to file';
    testId?.setTestId?.(saveBtn, 'console-save-btn');
    saveBtn.innerHTML = '💾';
    saveBtn.onclick = function () {
      if (window.saveConsoleLogs) {
        window.saveConsoleLogs();
      }
    };

    const clearBtn = document.createElement('button');
    clearBtn.id = 'console-clear-btn';
    clearBtn.className = 'console-btn';
    clearBtn.title = 'Clear console';
    testId?.setTestId?.(clearBtn, 'console-clear-btn');
    clearBtn.innerHTML = '🗑️';
    clearBtn.onclick = function () {
      if (window.clearConsole) {
        window.clearConsole();
      }
    };

    buttonsDiv.appendChild(saveBtn);
    buttonsDiv.appendChild(clearBtn);

    header.appendChild(title);
    header.appendChild(buttonsDiv);

    this.#consolePanel.appendChild(header);
    this.#consolePanel.appendChild(this.#logOutput);

    // Ensure mouse wheel scroll stays within console panel
    const clampWheelPropagation = (event) => {
      const elem = event.currentTarget;
      if (!elem) return;
      const { scrollTop, scrollHeight, clientHeight } = elem;
      const atTop = scrollTop <= 0 && event.deltaY < 0;
      const atBottom = scrollTop + clientHeight >= scrollHeight && event.deltaY > 0;
      const canScroll = scrollHeight > clientHeight;
      if (!canScroll) {
        event.stopPropagation?.();
        return;
      }
      const scrollingDown = event.deltaY > 0;
      const scrollingUp = event.deltaY < 0;
      if ((scrollingDown && atBottom) || (scrollingUp && atTop)) {
        event.stopPropagation?.();
      }
    };
    this.#consolePanel.addEventListener('wheel', clampWheelPropagation, { passive: false });
    this.#logOutput.addEventListener('wheel', clampWheelPropagation, { passive: false });

    document.body.appendChild(this.#consolePanel);
  }

  #renderLog(log) {
    if (!this.#logOutput) return;
    const testId = window.TestId

    const logElement = document.createElement('div');
    logElement.className = `console-log console-${log.level}`;
    const level = testId?.toKebab?.(log.level) || 'info'
    const tsKey = Number.isFinite(log?.timestamp) ? String(log.timestamp) : String(Date.now())
    testId?.setTestId?.(logElement, `console-log-row-${level}-${tsKey}`)
    const time = this.#formatTimestamp(log.timestamp);
    const message = this.#formatArgs(log.args);
    logElement.textContent = `[${time}] [${log.level.toUpperCase()}] ${message}`;

    this.#logOutput.appendChild(logElement);
    while (this.#logOutput.childElementCount > this.#maxLogs) {
      this.#logOutput.removeChild(this.#logOutput.firstChild);
    }

  }

  #autoScroll() {
    if (this.#logOutput) {
      this.#logOutput.scrollTop = this.#logOutput.scrollHeight;
    }
  }

  #formatArgs(args) {
    return (Array.isArray(args) ? args : [args]).map((arg) => {
      if (typeof arg === 'object') {
        try { return JSON.stringify(arg, null, 2); } catch (_) { return String(arg); }
      }
      return String(arg);
    }).join(' ');
  }

  #formatTimestamp(timestamp) {
    return new Date(timestamp).toLocaleTimeString();
  }
}

if (typeof window !== 'undefined') {
  window.ConsoleViewAdapter = ConsoleViewAdapter;
}

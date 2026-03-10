/**
 * @fileoverview Dedicated service responsible for intercepting console output,
 * buffering entries, and notifying subscribers. Separates logging capture from
 * UI responsibilities in alignment with SOLID single-responsibility principle.
 */

const CAPTURE_METHODS = ['log', 'warn', 'error', 'info'];

class ConsoleCaptureService {
  #maxLogs;
  #logs = [];
  #listeners = new Set();
  #originalConsole = {};
  #initialized = false;
  #inCapture = false;

  /**
   * @param {{ maxLogs?: number }} [options]
   */
  constructor(options = {}) {
    this.#maxLogs = typeof options.maxLogs === 'number' ? options.maxLogs : 1000;
  }

  /**
   * Set the maximum number of stored log entries.
   * @param {number} max
   */
  setMaxLogs(max) {
    if (typeof max === 'number' && max > 0) {
      this.#maxLogs = max;
      this.#trimLogs();
    }
  }

  /**
   * Initialize interception of console methods (idempotent).
   * @returns {void}
   */
  initialize() {
    if (this.#initialized) return;

    if (typeof window !== 'undefined' && typeof window.__suppressConsoleCapture === 'undefined') {
      window.__suppressConsoleCapture = false;
    }

    CAPTURE_METHODS.forEach(method => {
      if (typeof console[method] !== 'function') return;
      this.#originalConsole[method] = console[method].bind(console);
      if (typeof window !== 'undefined') {
        window.__origConsole = window.__origConsole || {};
        window.__origConsole[method] = this.#originalConsole[method];
      }
      console[method] = (...args) => {
        if (typeof window !== 'undefined' && window.__suppressConsoleCapture) {
          this.#originalConsole[method](...args);
          return;
        }
        if (this.#inCapture) {
          this.#originalConsole[method](...args);
          return;
        }
        this.#inCapture = true;
        try {
          this.record(method, args, { echo: false });
          this.#originalConsole[method](...args);
        } finally {
          this.#inCapture = false;
        }
      };
    });

    this.#initialized = true;
  }

  /**
   * Restore original console methods and clear listeners.
   * @returns {void}
   */
  dispose() {
    CAPTURE_METHODS.forEach(method => {
      if (this.#originalConsole[method]) {
        console[method] = this.#originalConsole[method];
      }
    });
    this.#listeners.clear();
    this.#initialized = false;
  }

  /**
   * Subscribe to log events.
   * @param {(entry: { level: string, args: any[], timestamp: number }) => void} listener
   * @returns {() => void} unsubscribe callback
   */
  onLog(listener) {
    if (typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Record an entry manually (used by ConsoleManager.addLog).
   * @param {'log'|'warn'|'error'|'info'} level
   * @param {Array<any>} args
   * @param {{ echo?: boolean }} [options]
   * @returns {{ level: string, args: any[], timestamp: number }}
   */
  record(level, args, options = {}) {
    const entry = {
      level,
      args: Array.isArray(args) ? args : [args],
      timestamp: Date.now()
    };
    this.#logs.push(entry);
    this.#trimLogs();
    this.#notify(entry);

    if (options.echo !== false && this.#originalConsole[level]) {
      try {
        this.#originalConsole[level](...entry.args);
      } catch (_) {
        // ignore echo failures
      }
    }

    return entry;
  }

  /**
   * Retrieve a copy of captured logs.
   * @returns {Array<{ level: string, args: any[], timestamp: number }>}
   */
  getLogs() {
    return [...this.#logs];
  }

  /**
   * Clear captured logs.
   * @returns {void}
   */
  clear() {
    this.#logs = [];
    this.#notify({ level: 'clear', args: [], timestamp: Date.now() });
  }

  /**
   * Access to the original console methods (for warnings).
   * @returns {Record<string, Function>}
   */
  getOriginalConsole() {
    return { ...this.#originalConsole };
  }

  #notify(entry) {
    this.#listeners.forEach(listener => {
      try {
        listener(entry);
      } catch (_) {
        // ignore subscriber errors
      }
    });
  }

  #trimLogs() {
    const excess = this.#logs.length - this.#maxLogs;
    if (excess > 0) {
      this.#logs.splice(0, excess);
    }
  }
}

if (typeof window !== 'undefined') {
  window.ConsoleCaptureService = ConsoleCaptureService;
}

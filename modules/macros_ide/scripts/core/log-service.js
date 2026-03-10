(function () {
  /**
   * ADR References:
   * - ADR-027-plugin-logging-architecture
   * - ADR-041-logging-registry-and-rate-limiting
   */
  const DEFAULT_CATEGORY = 'macros';
  const DEFAULT_LEVEL = 'ERROR';
  const CAPTURED_CONSOLE_CATEGORY = 'captured-console';
  const MIN_CONSOLE_LEVEL = DEFAULT_LEVEL;
  const LEVEL_PRIORITY = Object.freeze({
    OFF: -1,
    FATAL: 0,
    ERROR: 1,
    WARN: 2,
    INFO: 3,
    DEBUG: 4,
    TRACE: 5
  });
  const PRIORITY_TO_LEVEL = Object.entries(LEVEL_PRIORITY).reduce((acc, [name, value]) => {
    acc[value] = name;
    return acc;
  }, {});
  const LEVEL_METHOD = {
    OFF: null,
    FATAL: 'fatal',
    ERROR: 'error',
    WARN: 'warn',
    INFO: 'info',
    DEBUG: 'debug',
    TRACE: 'trace'
  };

  function normalizeLevel(level) {
    if (!level) return DEFAULT_LEVEL;
    const upper = String(level).toUpperCase();
    if (upper === 'OFF') return 'OFF';
    return Object.prototype.hasOwnProperty.call(LEVEL_METHOD, upper) ? upper : DEFAULT_LEVEL;
  }

  function normalizeConsoleLevel(level) {
    const normalized = normalizeLevel(level);
    const priority = LEVEL_PRIORITY[normalized] ?? LEVEL_PRIORITY[DEFAULT_LEVEL];
    const minPriority = LEVEL_PRIORITY[MIN_CONSOLE_LEVEL];
    const adjusted = Math.max(priority, minPriority);
    return PRIORITY_TO_LEVEL[adjusted] || MIN_CONSOLE_LEVEL;
  }

  function resolveLog4js() {
    return typeof window !== 'undefined' ? window.log4js : null;
  }

  class LogService {
    constructor() {
      this.#globalLevel = DEFAULT_LEVEL;
      this.#categoryLevels = new Map();
      this.#summaries = new Map();
      try {
        resolveLog4js()?.setGlobalLevel?.(DEFAULT_LEVEL);
        this.#categoryLevels.set('default', DEFAULT_LEVEL);
        resolveLog4js()?.setCategoryLevel?.('default', DEFAULT_LEVEL);
        const consoleLevel = normalizeConsoleLevel(DEFAULT_LEVEL);
        this.#categoryLevels.set(CAPTURED_CONSOLE_CATEGORY, consoleLevel);
        resolveLog4js()?.setCategoryLevel?.(CAPTURED_CONSOLE_CATEGORY, consoleLevel);
      } catch (_) {}
      try {
        this.#syncRegistryLevels();
      } catch (_) {}
      try {
        if (typeof window !== 'undefined') {
          const pending = window.__MacrosPendingLogLevel;
          if (pending) {
            this.setLevel(pending);
          }
        }
      } catch (_) {}
    }

    configure(config = {}) {
      const log4js = resolveLog4js();
      if (log4js && typeof log4js.configure === 'function') {
        log4js.configure(config);
      }
      if (config.level) {
        this.setLevel(config.level);
      }
      if (config.categories && typeof config.categories === 'object') {
        Object.entries(config.categories).forEach(([category, catConfig]) => {
          if (catConfig && catConfig.level) {
            this.setLevel(catConfig.level, category);
          }
        });
      }
    }

    /**
     * Sets the logging level. When category is omitted, global level is applied.
     * @param {string} level
     * @param {string} [category]
     */
    setLevel(level, category) {
      const normalized = normalizeLevel(level);
      const log4js = resolveLog4js();
      if (category) {
        const cat = category || DEFAULT_CATEGORY;
        const appliedLevel = cat === CAPTURED_CONSOLE_CATEGORY
          ? normalizeConsoleLevel(normalized)
          : this.#clampCategoryLevel(normalized);
        this.#categoryLevels.set(cat, appliedLevel);
        log4js?.setCategoryLevel?.(cat, appliedLevel);
      } else {
        this.#globalLevel = normalized;
        log4js?.setGlobalLevel?.(normalized);
        this.#categoryLevels.set('default', normalized);
        log4js?.setCategoryLevel?.('default', normalized);
        const consoleLevel = normalizeConsoleLevel(normalized);
        this.#categoryLevels.set(CAPTURED_CONSOLE_CATEGORY, consoleLevel);
        log4js?.setCategoryLevel?.(CAPTURED_CONSOLE_CATEGORY, consoleLevel);
        this.#categoryLevels.forEach((currentLevel, cat) => {
          if (cat === 'default' || cat === CAPTURED_CONSOLE_CATEGORY) {
            return;
          }
          const adjustedLevel = this.#clampCategoryLevel(currentLevel);
          this.#categoryLevels.set(cat, adjustedLevel);
          log4js?.setCategoryLevel?.(cat, adjustedLevel);
        });
      }
    }

    /**
     * Returns the level currently applied to the category (or global level).
     * @param {string} [category]
     * @returns {string}
     */
    getLevel(category) {
      if (category && this.#categoryLevels.has(category)) {
        return this.#categoryLevels.get(category);
      }
      return this.#globalLevel;
    }

    addAppender(name, fn, categories) {
      const log4js = resolveLog4js();
      if (!log4js || typeof log4js.addAppender !== 'function') return () => {};
      return log4js.addAppender(fn, { name, categories });
    }

    removeAppender(name) {
      const log4js = resolveLog4js();
      log4js?.removeAppender?.(name);
    }

    /**
     * Returns a scoped logger facade backed by the shared pipeline.
     * @param {string} category
     * @returns {{fatal:Function,error:Function,warn:Function,info:Function,debug:Function,trace:Function}}
     */
    createLogger(category) {
      const cat = category || DEFAULT_CATEGORY;
      return {
        fatal: (...args) => this.#emit('FATAL', cat, args),
        error: (...args) => this.#emit('ERROR', cat, args),
        warn: (...args) => this.#emit('WARN', cat, args),
        info: (...args) => this.#emit('INFO', cat, args),
        debug: (...args) => this.#emit('DEBUG', cat, args),
        trace: (...args) => this.#emit('TRACE', cat, args),
        summary: (eventId, context, options) => this.logSummary(cat, eventId, context, options)
      };
    }

    logFatal(category, ...args) { this.#emit('FATAL', category, args); }
    logError(category, ...args) { this.#emit('ERROR', category, args); }
    logWarning(category, ...args) { this.#emit('WARN', category, args); }
    logInfo(category, ...args) { this.#emit('INFO', category, args); }
    logDebug(category, ...args) { this.#emit('DEBUG', category, args); }
    logTrace(category, ...args) { this.#emit('TRACE', category, args); }
    logSummary(category, eventId, context = {}, options = {}) {
      const cat = category || DEFAULT_CATEGORY;
      const key = `${cat}:${eventId || 'summary'}`;
      const bucket = this.#summaries.get(key) || { count: 0, context: {}, timer: null };
      bucket.count += 1;
      bucket.context = { ...bucket.context, ...context };
      const delay = Number.isFinite(options.flushDelay) ? Math.max(50, options.flushDelay) : 500;
      const level = options.level || 'INFO';
      const message = options.message || `Suppressed ${bucket.count} ${eventId || 'events'}`;
      if (!bucket.timer) {
        bucket.timer = setTimeout(() => {
          const payload = {
            count: bucket.count,
            eventId,
            context: bucket.context
          };
          this.#emit(level, cat, [message, payload]);
          clearTimeout(bucket.timer);
          this.#summaries.delete(key);
        }, delay);
      }
      this.#summaries.set(key, bucket);
    }

    onLog(handler) {
      const log4js = resolveLog4js();
      if (!log4js || typeof log4js.onLog !== 'function') return () => {};
      return log4js.onLog(handler);
    }

    consumeBufferedLogs() {
      const log4js = resolveLog4js();
      if (log4js && typeof log4js.consumeBufferedLogs === 'function') {
        return log4js.consumeBufferedLogs();
      }
      return [];
    }

    #emit(levelName, category, args) {
      const cat = category || DEFAULT_CATEGORY;
      const level = normalizeLevel(levelName);
      const method = LEVEL_METHOD[level] || 'info';
      const log4js = resolveLog4js();
      let handled = false;
      if (log4js && typeof log4js.getLogger === 'function') {
        try {
          const logger = log4js.getLogger(cat);
          const fn = logger && logger[method];
          if (typeof fn === 'function') {
            fn.apply(logger, args);
            handled = true;
          }
        } catch (_) {}
      }
      if (!handled) {
        try {
          const consoleMethod = method === 'debug' || method === 'trace' ? 'log' : method;
          const prefix = `[${cat}]`;
          console[consoleMethod]?.(prefix, ...args);
        } catch (_) {}
      }
    }

    #globalLevel;
    #categoryLevels;
    #summaries;

    #clampCategoryLevel(level) {
      const normalized = normalizeLevel(level);
      const globalPriority = LEVEL_PRIORITY[this.#globalLevel] ?? LEVEL_PRIORITY[DEFAULT_LEVEL];
      const requestedPriority = LEVEL_PRIORITY[normalized] ?? globalPriority;
      if (requestedPriority > globalPriority) {
        return this.#globalLevel;
      }
      return normalized;
    }

    #syncRegistryLevels() {
      if (typeof window === 'undefined') return;
      const registry = window.LoggingRegistry;
      const log4js = resolveLog4js();
      if (!registry || typeof registry.getCategoryConfigs !== 'function') return;
      const configs = registry.getCategoryConfigs();
      Object.keys(configs).forEach((category) => {
        const cfg = configs[category] || {};
        const level = this.#clampCategoryLevel(cfg.level || this.#globalLevel);
        this.#categoryLevels.set(category, level);
        log4js?.setCategoryLevel?.(category, level);
      });
    }
  }

  const service = new LogService();

  if (typeof window !== 'undefined') {
    window.LogService = service;
  }
})();

(function () {
  const LEVELS = {
    OFF: 99,
    FATAL: 0,
    ERROR: 1,
    WARN: 2,
    INFO: 3,
    DEBUG: 4,
    TRACE: 5,
    ALL: -1
  };

  const LEVEL_TO_METHOD = {
    TRACE: 'log',
    DEBUG: 'log',
    INFO: 'info',
    WARN: 'warn',
    ERROR: 'error',
    FATAL: 'error'
  };

  const METHOD_TO_LEVEL = {
    log: 'INFO',
    info: 'INFO',
    warn: 'WARN',
    error: 'ERROR',
    debug: 'DEBUG'
  };

  const nativeConsole = {};
  ['log', 'info', 'warn', 'error', 'debug'].forEach(method => {
    if (typeof console !== 'undefined' && typeof console[method] === 'function') {
      nativeConsole[method] = console[method].bind(console);
    }
  });

  let globalLevel = LEVELS.INFO;
  const categoryLevels = new Map(); // category -> numeric level
  const appenders = new Map(); // name -> fn
  const categoryAppenders = new Map(); // category -> Set(names)
  const listeners = new Set();
  const bufferedEvents = [];
  const MAX_BUFFER = 2000;
  const rateLimitState = new Map();
  const loggerCache = new Map()

  let consoleBridgeActive = false;
  let consoleBridgeLock = false;

  function levelFromName(name) {
    if (!name) return null;
    const key = String(name).toUpperCase();
    return Object.prototype.hasOwnProperty.call(LEVELS, key) ? LEVELS[key] : null;
  }

  function clampLevel(levelName) {
    const lvl = levelFromName(levelName);
    return lvl == null ? null : lvl;
  }

  function setGlobalLevel(levelName) {
    const lvl = clampLevel(levelName);
    if (lvl == null) return;
    globalLevel = lvl;
  }

  function setCategoryLevel(category, levelName) {
    const lvl = clampLevel(levelName);
    if (lvl == null) return;
    categoryLevels.set(category || 'default', lvl);
  }

  function getCategoryLevel(category) {
    if (categoryLevels.has(category)) return categoryLevels.get(category);
    if (categoryLevels.has('*')) return categoryLevels.get('*');
    if (categoryLevels.has('default')) return categoryLevels.get('default');
    return globalLevel;
  }

  function ensureCategory(category) {
    const cat = category || 'default';
    if (!categoryAppenders.has(cat)) {
      categoryAppenders.set(cat, new Set(['console']));
    }
    return cat;
  }

  function registerAppender(name, fn) {
    if (!name) return;
    if (typeof fn !== 'function') return;
    appenders.set(name, fn);
  }

  function attachAppender(name, categories) {
    const targets = Array.isArray(categories) && categories.length ? categories : ['*'];
    targets.forEach(cat => {
      const normalized = cat || 'default';
      const existing = categoryAppenders.get(normalized) || new Set();
      existing.add(name);
      categoryAppenders.set(normalized, existing);
    });
  }

  function removeAppender(name) {
    appenders.delete(name);
    categoryAppenders.forEach((set, cat) => {
      if (set.delete(name) && set.size === 0) {
        categoryAppenders.delete(cat);
      }
    });
  }

  function resolveRateLimitConfig(category) {
    try {
      const registry = typeof window !== 'undefined' ? window.LoggingRegistry : null;
      if (registry && typeof registry.getCategoryConfig === 'function') {
        const cfg = registry.getCategoryConfig(category);
        if (cfg && cfg.rateLimit) {
          return cfg.rateLimit;
        }
      }
    } catch (_) {}
    return null;
  }

  function fingerprintEvent(event) {
    try {
      const firstArg = event.data && event.data.length ? event.data[0] : '';
      if (typeof firstArg === 'string') {
        return firstArg.slice(0, 200);
      }
      if (firstArg instanceof Error) {
        return (firstArg.message || firstArg.name || 'Error').slice(0, 200);
      }
      if (firstArg && typeof firstArg === 'object') {
        const message = typeof firstArg.message === 'string' ? firstArg.message : null;
        if (message && message.trim()) return message.slice(0, 200);
        return Object.prototype.toString.call(firstArg).slice(0, 200);
      }
      return String(firstArg).slice(0, 200);
    } catch (_) {
      return String(event.data);
    }
  }

  function processRateLimit(event) {
    if (event?.meta?.skipRateLimit) return event;
    const config = resolveRateLimitConfig(event.category || 'default');
    if (!config) return event;
    const limit = Number.isFinite(config.limit) ? config.limit : 10;
    const interval = Number.isFinite(config.intervalMs) ? config.intervalMs : 1000;
    const key = `${event.category || 'default'}:${event.level}:${fingerprintEvent(event)}`;
    const now = Date.now();
    let bucket = rateLimitState.get(key);
    if (!bucket || (now - bucket.windowStart) > interval) {
      bucket = {
        windowStart: now,
        count: 0,
        suppressed: 0,
        summaryTimer: null,
        sample: event.data
      };
      rateLimitState.set(key, bucket);
    }
    bucket.count += 1;
    bucket.sample = bucket.sample || event.data;
    if (bucket.count <= limit) {
      return event;
    }
    bucket.suppressed += 1;
    if (!bucket.summaryTimer) {
      bucket.summaryTimer = setTimeout(() => {
        if (bucket.suppressed > 0) {
          const summary = createEvent(event.category, 'INFO', [
            `[${event.category}] Suppressed ${bucket.suppressed} similar messages`,
            {
              suppressed: bucket.suppressed,
              sample: bucket.sample
            }
          ]);
          summary.meta.skipRateLimit = true;
          dispatch(summary, { skipRateLimit: true });
        }
        rateLimitState.delete(key);
      }, interval);
    }
    return null;
  }

  function dispatch(event, options = {}) {
    const processedEvent = options.skipRateLimit ? event : processRateLimit(event);
    if (!processedEvent) return;
    bufferedEvents.push(processedEvent);
    if (bufferedEvents.length > MAX_BUFFER) {
      bufferedEvents.splice(0, bufferedEvents.length - MAX_BUFFER);
    }

    const targets = new Set();
    const category = processedEvent.category || 'default';
    const collect = (cat) => {
      const set = categoryAppenders.get(cat);
      if (set) {
        set.forEach(name => targets.add(name));
      }
    };
    collect('*');
    collect('default');
    collect(category);

    if (targets.size === 0) {
      targets.add('console');
    }

    targets.forEach(name => {
      const appender = appenders.get(name);
      if (typeof appender === 'function') {
        try {
          appender(processedEvent);
        } catch (_) {}
      }
    });

    listeners.forEach(listener => {
      try {
        listener(processedEvent);
      } catch (_) {}
    });
  }

  function createEvent(category, levelName, data) {
    return {
      category: category || 'default',
      level: String(levelName || 'INFO').toUpperCase(),
      levelValue: clampLevel(levelName),
      timestamp: Date.now(),
      data: Array.isArray(data) ? data : [data],
      meta: {}
    };
  }

	  function makeLogger(category) {
	    const cat = ensureCategory(category);
	    function isEnabled(levelName) {
	      const lvl = clampLevel(levelName);
	      if (lvl == null) return false;
      const threshold = getCategoryLevel(cat);
      if (threshold === LEVELS.ALL) return true;
      if (threshold === LEVELS.OFF) return false;
      return lvl <= threshold;
    }
    function invoke(levelName, args, fallbackMethod) {
      if (!isEnabled(levelName)) return;
      const event = createEvent(cat, levelName, args);
      dispatch(event);
    }
    return {
      get level() {
        return getCategoryLevel(cat);
      },
      isLevelEnabled: isEnabled,
      trace: (...args) => invoke('TRACE', args, 'log'),
      debug: (...args) => invoke('DEBUG', args, 'log'),
      info: (...args) => invoke('INFO', args, 'info'),
      warn: (...args) => invoke('WARN', args, 'warn'),
      error: (...args) => invoke('ERROR', args, 'error'),
      fatal: (...args) => invoke('FATAL', args, 'error')
	    };
	  }

    function getLogger(category) {
      const cat = ensureCategory(category)
      if (loggerCache.has(cat)) return loggerCache.get(cat)
      const logger = makeLogger(cat)
      loggerCache.set(cat, logger)
      return logger
    }

	  function resolveConsoleOutputLevel() {
	    try {
	      const root = typeof window !== 'undefined'
	        ? window
	        : (typeof globalThis !== 'undefined' ? globalThis : null)
	      const configured = root?.__MacrosConsoleOutputLevel || root?.AppConfig?.logging?.consoleOutputLevel
	      const resolved = levelFromName(configured)
	      return resolved == null ? LEVELS.WARN : resolved
	    } catch (_) {
	      return LEVELS.WARN
	    }
	  }

	  function defaultConsoleAppender(event) {
	    const outputLevel = resolveConsoleOutputLevel()
	    if (outputLevel === LEVELS.OFF) return
	    const eventLevel = typeof event?.levelValue === 'number'
	      ? event.levelValue
	      : (clampLevel(event?.level) ?? LEVELS.INFO)
	    if (outputLevel !== LEVELS.ALL && eventLevel > outputLevel) return

	    const method = LEVEL_TO_METHOD[event.level] || 'log';
	    const fn = nativeConsole[method] || nativeConsole.log || ((...args) => {});
	    try {
	      fn(`[${event.category}]`, ...event.data);
	    } catch (_) {
      try {
        (nativeConsole.log || console.log).call(console, `[${event.category}]`, ...event.data);
      } catch (_) {}
    }
  }

  function addAppender(fn, options = {}) {
    if (typeof fn !== 'function') return () => {};
    const name = options.name || `appender-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    registerAppender(name, fn);
    attachAppender(name, options.categories);
    return () => removeAppender(name);
  }

  function onLog(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function consumeBufferedLogs() {
    return bufferedEvents.splice(0, bufferedEvents.length);
  }

	  function bridgeConsole(options = {}) {
	    if (consoleBridgeActive || typeof console === 'undefined') return;
	    consoleBridgeActive = true;
	    const category = options.category || 'console';
	    const threshold = options.level || 'ERROR';
	    const filter = typeof options.filter === 'function' ? options.filter : null;
	    const passthroughFiltered = options.passthroughFiltered !== false;
	    setCategoryLevel(category, threshold);
	    ensureCategory(category);
	    const logger = getLogger(category);

	    ['log', 'info', 'warn', 'error', 'debug'].forEach(method => {
      const original = nativeConsole[method];
      if (typeof console[method] !== 'function') return;
      console[method] = (...args) => {
        if (consoleBridgeLock) {
          original?.(...args);
          return;
        }
        consoleBridgeLock = true;
        try {
	          const levelName = METHOD_TO_LEVEL[method] || 'INFO';
	          if (filter && filter({
	            level: levelName,
	            method,
	            args
	          }) === true) {
	            if (passthroughFiltered) {
	              original?.(...args);
	            }
	            return;
	          }
	          const logFn = logger[levelName.toLowerCase()];
	          if (typeof logFn === 'function') {
	            logFn(...args);
          } else {
            original?.(...args);
          }
        } catch (_) {
          original?.(...args);
        } finally {
          consoleBridgeLock = false;
        }
      };
    });
  }

  function configure(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    if (cfg.level) setGlobalLevel(cfg.level);
    if (cfg.appenders && typeof cfg.appenders === 'object') {
      Object.entries(cfg.appenders).forEach(([name, appenderCfg]) => {
        if (typeof appenderCfg === 'function') {
          registerAppender(name, appenderCfg);
        } else if (appenderCfg && typeof appenderCfg === 'object') {
          if (appenderCfg.type === 'console') {
            registerAppender(name, defaultConsoleAppender);
          } else if (typeof appenderCfg.appender === 'function') {
            registerAppender(name, appenderCfg.appender);
          }
        }
      });
    }
    if (cfg.categories && typeof cfg.categories === 'object') {
      Object.entries(cfg.categories).forEach(([cat, catCfg]) => {
        const normalized = cat || 'default';
        if (catCfg && Array.isArray(catCfg.appenders)) {
          categoryAppenders.set(normalized, new Set(catCfg.appenders));
        }
        if (catCfg && catCfg.level) {
          setCategoryLevel(normalized, catCfg.level);
        }
      });
    }
  }

  function toComparableString(value) {
    if (typeof value === 'string') return value;
    if (value == null) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (value instanceof Error) return value.message || value.stack || value.toString();
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  }

  function createConsoleNoiseFilter(options = {}) {
    const patterns = options.patterns || [
      /\[RightActivityBar]/i,
      /\[VSCode(Name|SideBar)]/i,
      /\[FeatureFlagService]/i,
      /\[PluginLifecycle]/i,
      /\[MacroDocumentService]/i,
      /\[CodeGraphAnalyzer]/i,
      /\bDevTools failed to load source map\b/i,
      /\bJSZip loaded successfully\b/i,
      /\bGlobal manager instances exported\b/i
    ];
    const dedupeWindow = typeof options.dedupeWindow === 'number' && Number.isFinite(options.dedupeWindow)
      ? Math.max(0, options.dedupeWindow)
      : 1500;
    const recent = new Map();
    return ({ level, args }) => {
      const threshold = getCategoryLevel('captured-console');
      if (typeof threshold === 'number' && threshold <= LEVELS.ERROR) {
        return false;
      }
      if (!Array.isArray(args) || args.length === 0) return false;
      const normalizedLevel = String(level || '').toUpperCase();
      if (!['INFO', 'DEBUG', 'TRACE', 'LOG'].includes(normalizedLevel)) {
        return false;
      }
      const text = args.map(toComparableString).join(' ');
      if (!text || !text.trim()) return false;
      if (patterns.some((pattern) => pattern.test(text))) {
        return true;
      }
      if (dedupeWindow > 0) {
        const key = text.slice(0, 300);
        const now = Date.now();
        const lastSeen = recent.get(key);
        recent.set(key, now);
        if (lastSeen && (now - lastSeen) < dedupeWindow) {
          return true;
        }
      }
      return false;
    };
  }

  registerAppender('console', defaultConsoleAppender);
  categoryAppenders.set('default', new Set(['console']));

  const api = {
    configure,
    getLogger,
    levels: {
      getLevel: levelFromName,
      values: LEVELS
    },
    setGlobalLevel,
    setCategoryLevel,
    addAppender,
    removeAppender,
    onLog,
    consumeBufferedLogs,
    bridgeConsole
  };

	  if (typeof window !== 'undefined') {
	    window.log4js = api;
	    try {
	      const consoleNoiseFilter = createConsoleNoiseFilter();
	      api.bridgeConsole({
	        category: 'captured-console',
	        level: 'ERROR',
	        filter: consoleNoiseFilter,
	        passthroughFiltered: false
	      });
	    } catch (_) {}
	  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();

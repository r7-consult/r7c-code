(function (root) {
  /**
   * ADR References:
   * - ADR-027-plugin-logging-architecture
   * - ADR-041-logging-registry-and-rate-limiting
   */
  if (!root) return
  try {
    if (root.__LoggingRegistryInitialized) return
    root.__LoggingRegistryInitialized = true
  } catch (_) {}
  const DEFAULT_LEVEL = 'ERROR';

  const BASE_CATEGORIES = Object.freeze({
    default: {
      level: DEFAULT_LEVEL
    },
    'captured-console': {
      level: DEFAULT_LEVEL,
      rateLimit: {
        intervalMs: 1000,
        limit: 10,
        strategy: 'summarize'
      }
    },
    toolbar: {
      level: 'WARN',
      rateLimit: {
        intervalMs: 2000,
        limit: 5,
        strategy: 'summarize'
      }
    },
    'macro-analyzer': {
      level: 'WARN',
      rateLimit: {
        intervalMs: 1500,
        limit: 5,
        strategy: 'summarize'
      }
    },
    'settings-manager': {
      level: 'INFO',
      rateLimit: {
        intervalMs: 2000,
        limit: 8,
        strategy: 'summarize'
      }
    },
    'ai-agents': {
      level: 'INFO',
      rateLimit: {
        intervalMs: 2000,
        limit: 20,
        strategy: 'summarize'
      }
    },
    'macro-search': {
      level: 'INFO',
      rateLimit: {
        intervalMs: 1000,
        limit: 20,
        strategy: 'summarize'
      }
    }
  });

  function sanitizeLevel(level) {
    const allowed = ['OFF', 'FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'];
    if (typeof level !== 'string') return null;
    const upper = level.trim().toUpperCase();
    return allowed.includes(upper) ? upper : null;
  }

  function readOverrides() {
    try {
      const store = root.SettingsStore;
      if (store && typeof store.getState === 'function') {
        const state = store.getState();
        if (state && typeof state.loggingCategories === 'object') {
          return { ...state.loggingCategories };
        }
      }
    } catch (_) {}
    return {};
  }

  let cachedConfigs = null

  function buildMergedConfig(overrides) {
    const merged = {}
    Object.keys(BASE_CATEGORIES).forEach((category) => {
      const base = BASE_CATEGORIES[category]
      const override = overrides?.[category]
      const result = { ...base }
      if (override && typeof override === 'object') {
        const level = sanitizeLevel(override.level)
        if (level) result.level = level
        const rateLimit = root.LoggingUtils?.sanitizeRateLimitConfig?.(override.rateLimit) || null
        if (rateLimit) result.rateLimit = rateLimit
      }
      merged[category] = result
    })
    return merged
  }

  function mergeConfig() {
    if (cachedConfigs) return cachedConfigs
    cachedConfigs = buildMergedConfig(readOverrides())
    return cachedConfigs
  }

  function invalidateCache() {
    cachedConfigs = null
  }

  try {
    const store = root.SettingsStore
    if (store && typeof store.subscribe === 'function') {
      store.subscribe(() => invalidateCache())
    }
  } catch (_) {}

  const registryApi = {
    getDefaultLevel() {
      return DEFAULT_LEVEL;
    },
    getCategoryConfig(category) {
      if (!category) return null;
      const configs = mergeConfig();
      if (configs[category]) return configs[category];
      return {
        level: DEFAULT_LEVEL
      };
    },
    getCategoryConfigs() {
      return mergeConfig();
    },
    getKnownCategories() {
      return Object.keys(BASE_CATEGORIES);
    }
  };

  if (typeof root === 'object' && root) {
    root.LoggingRegistry = registryApi;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));

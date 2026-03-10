/* eslint-disable */
(function() {
'use strict';

/**
 * TASK-069: Plugin Reliability Program - Phase 1
 * MODULE_CONTRACT: PluginRegistry - Service Locator for Plugin Namespace Isolation
 *
 * PURPOSE:
 * Centralized registry eliminating global window.* pollution. Provides:
 * - Plugin API registration/retrieval
 * - SDK singleton loading with version conflict detection
 * - Deprecation warnings for legacy access patterns
 *
 * GUARANTEES:
 * - Singleton pattern enforced
 * - SDK version conflicts logged
 * - All operations observable via console logging
 *
 * DEPENDENCIES: None (foundation layer)
 *
 * @module PluginRegistry
 * @since Phase 1 - Namespace Isolation
 */

class PluginRegistry {
  // === SEMANTIC BLOCK 1: Storage ===
  #plugins = new Map();  // pluginId -> { api, registeredAt }
  #sdks = new Map();      // 'sdkName@version' -> { version, instance, loadedAt }
  #pluginManager = null;  // Optional PluginManager integration (Phase 1 foundation)

  // === SEMANTIC BLOCK 2: Plugin Registration ===
  /**
   * Register a plugin's public API
   * @param {string} pluginId - Unique plugin identifier (e.g., 'macros_ide')
   * @param {object} api - Plugin's public API object
   * @throws {Error} If pluginId or api are invalid
   */
  register(pluginId, api) {
    if (!pluginId || typeof pluginId !== 'string') {
      throw new Error('[PluginRegistry] pluginId must be a non-empty string');
    }
    if (!api || typeof api !== 'object') {
      throw new Error('[PluginRegistry] api must be an object');
    }

    if (this.#plugins.has(pluginId)) {
      window.LogService?.logWarning('PluginRegistry', `Overwriting existing plugin: ${pluginId}`);
    }

    this.#plugins.set(pluginId, {
      api,
      registeredAt: new Date().toISOString()
    });

    window.LogService?.logInfo('PluginRegistry', `Registered plugin: ${pluginId}`);
  }

  // === SEMANTIC BLOCK 3: Plugin Retrieval ===
  /**
   * Retrieve a plugin's API
   * @param {string} pluginId - Plugin identifier
   * @returns {object|null} Plugin API or null if not found
   */
  get(pluginId) {
    const entry = this.#plugins.get(pluginId);
    if (!entry) {
      window.LogService?.logWarning('PluginRegistry', `Plugin not found: ${pluginId}`);
      return null;
    }
    return entry.api;
  }

  /**
   * Check if a plugin is registered
   * @param {string} pluginId - Plugin identifier
   * @returns {boolean} True if plugin is registered
   */
  has(pluginId) {
    return this.#plugins.has(pluginId);
  }

  // === SEMANTIC BLOCK 4: SDK Loading ===
  /**
   * Load SDK with singleton guarantee
   * @param {string} sdkName - SDK name (e.g., 'monaco')
   * @param {string} version - SDK version (e.g., '0.45.0')
   * @returns {Promise<any>} SDK instance
   */
  async getOrLoadSDK(sdkName, version) {
    const cacheKey = `${sdkName}@${version}`;

    // Check cache
    if (this.#sdks.has(cacheKey)) {
      window.LogService?.logInfo('PluginRegistry', `Reusing SDK: ${cacheKey}`);
      return this.#sdks.get(cacheKey).instance;
    }

    // Version conflict detection
    const existing = Array.from(this.#sdks.keys())
      .find(key => key.startsWith(`${sdkName}@`));
    if (existing) {
      window.LogService?.logWarning('PluginRegistry', `SDK version conflict: ${existing} vs ${cacheKey}`);
    }

    // Load SDK
    window.LogService?.logInfo('PluginRegistry', `Loading SDK: ${cacheKey}`);
    const instance = await this.#loadSDK(sdkName, version);

    this.#sdks.set(cacheKey, {
      version,
      instance,
      loadedAt: new Date().toISOString()
    });

    window.LogService?.logInfo('PluginRegistry', `Loaded SDK: ${cacheKey}`);
    return instance;
  }

  /**
   * Internal SDK loader (placeholder for future expansion)
   * @private
   * @param {string} sdkName - SDK name
   * @param {string} version - SDK version
   * @returns {Promise<any>} SDK instance
   */
  async #loadSDK(sdkName, version) {
    // Future: Load Monaco, SliderData, etc.
    // For now, return a placeholder
    window.LogService?.logInfo('PluginRegistry', `#loadSDK called for ${sdkName}@${version}`);
    return { name: sdkName, version, loaded: true };
  }

  // === SEMANTIC BLOCK 5: Singleton Pattern ===
  static #instance = null;

  /**
   * Get singleton instance
   * @returns {PluginRegistry}
   */
  static getInstance() {
    if (!PluginRegistry.#instance) {
      PluginRegistry.#instance = new PluginRegistry();
      window.LogService?.logInfo('PluginRegistry', 'Singleton instance created');
    }
    return PluginRegistry.#instance;
  }

  // Prevent direct instantiation
  constructor() {
    if (PluginRegistry.#instance) {
      throw new Error('[PluginRegistry] Use PluginRegistry.getInstance() instead');
    }
  }

  // === SEMANTIC BLOCK 6: PluginManager Integration (Phase 1 Foundation) ===
  /**
   * Set PluginManager instance for advanced plugin lifecycle management
   * @param {PluginManager} pluginManager - PluginManager instance
   */
  setPluginManager(pluginManager) {
    if (this.#pluginManager) {
      window.LogService?.logWarning('PluginRegistry', 'Overwriting existing PluginManager');
    }
    this.#pluginManager = pluginManager;
    window.LogService?.logInfo('PluginRegistry', 'PluginManager integrated');
  }

  /**
   * Get PluginManager instance
   * @returns {PluginManager|null} PluginManager instance or null if not set
   */
  getPluginManager() {
    return this.#pluginManager;
  }

  /**
   * Register a core plugin with PluginManager (if available)
   * Provides bridge between legacy plugin registration and new plugin architecture.
   *
   * @param {string} pluginId - Plugin identifier
   * @param {Function} PluginClass - Plugin class extending BasePlugin
   * @param {Object} manifest - Plugin manifest
   * @returns {boolean} True if registered with PluginManager, false if using legacy registration
   *
   * @example
   * registry.registerCorePlugin('macro-manager', MacroManagerPlugin, {
   *   id: 'macro-manager',
   *   name: 'Macro Manager',
   *   version: '1.0.0',
   *   dependencies: ['plugin-state']
   * });
   */
  registerCorePlugin(pluginId, PluginClass, manifest) {
    if (this.#pluginManager) {
      try {
        this.#pluginManager.registerPlugin(manifest, PluginClass);
        window.LogService?.logInfo('PluginRegistry', `Registered core plugin via PluginManager: ${pluginId}`);
        return true;
      } catch (error) {
        window.LogService?.logError('PluginRegistry', `Failed to register core plugin: ${pluginId}`, error);
        return false;
      }
    } else {
      window.LogService?.logWarning('PluginRegistry', `PluginManager not available, skipping core plugin registration: ${pluginId}`);
      return false;
    }
  }

  /**
   * Get a core plugin instance from PluginManager
   * @param {string} pluginId - Plugin identifier
   * @returns {BasePlugin|null} Plugin instance or null if not found
   */
  getCorePlugin(pluginId) {
    if (this.#pluginManager) {
      return this.#pluginManager.getPlugin(pluginId);
    }
    return null;
  }

  // === SEMANTIC BLOCK 7: Debugging & Introspection ===
  /**
   * Get list of registered plugins
   * @returns {string[]} Array of plugin IDs
   */
  listPlugins() {
    return Array.from(this.#plugins.keys());
  }

  /**
   * Get list of loaded SDKs
   * @returns {string[]} Array of SDK keys (name@version)
   */
  listSDKs() {
    return Array.from(this.#sdks.keys());
  }

  /**
   * Get list of core plugins from PluginManager
   * @returns {string[]} Array of core plugin IDs
   */
  listCorePlugins() {
    if (this.#pluginManager) {
      return this.#pluginManager.listPlugins();
    }
    return [];
  }
}

// === SEMANTIC BLOCK 8: Global Export ===
if (typeof window !== 'undefined') {
  const registry = PluginRegistry.getInstance();
  window.PluginRegistry = registry;
  window.LogService?.logInfo('PluginRegistry', 'Registered as window.PluginRegistry');

  // Attach a lightweight listener for example execution stats so that
  // passed/failed runs are visible in the central log service.
  try {
    const pluginManager = registry.getPluginManager && registry.getPluginManager();
    const logService = window.LogService;
    if (pluginManager && logService && typeof logService.createLogger === 'function') {
      const logger = logService.createLogger('examples');
      const context = pluginManager.getContext && pluginManager.getContext();
      const eventBus = context && context.getService ? context.getService('eventBus') : null;
      if (eventBus && typeof eventBus.on === 'function') {
        eventBus.on('example.executed', (data) => {
          const payload = data || {};
          const message = payload.success
            ? `Example passed: ${payload.name || '(unnamed)'}`
            : `Example failed: ${payload.name || '(unnamed)'} – ${payload.error || 'unknown error'}`;
          try {
            logger.summary('example.executed', payload, {
              message,
              level: payload.success ? 'INFO' : 'ERROR',
              flushDelay: 200
            });
          } catch (_) {}
        });
      }
    }
  } catch (_) {}
}

})();

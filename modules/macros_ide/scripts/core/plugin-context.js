/**
 * @fileoverview PluginContext - Dependency Injection Container for Plugins
 * @description Provides service locator and dependency injection for plugin system.
 *
 * This module manages service registration and retrieval:
 * - Service registration (singleton instances)
 * - Factory registration (lazy initialization)
 * - Parent-child context hierarchy
 * - Disposable service tracking
 *
 * @module core/plugin-context
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * PluginContext - Dependency injection container for plugins
 *
 * Manages services and their lifecycle for the plugin system.
 *
 * @class
 * @example
 * const context = new PluginContext();
 * context.registerService('eventBus', new EventBus());
 * const eventBus = context.getService('eventBus');
 */
class PluginContext {
    /**
     * @private
     * @type {Map<string, any>}
     * @description Registered services
     */
    #services = new Map();

    /**
     * @private
     * @type {Map<string, Function>}
     * @description Service factories for lazy initialization
     */
    #factories = new Map();

    /**
     * @private
     * @type {Set<string>}
     * @description Services that should be disposed on context disposal
     */
    #disposableServices = new Set();

    /**
     * @private
     * @type {PluginContext|null}
     * @description Parent context for hierarchical service lookup
     */
    #parent = null;

    /**
     * @private
     * @type {string|null}
     * @description Plugin ID (for child contexts)
     */
    #pluginId = null;

    /**
     * @param {PluginContext|null} parent - Parent context (for hierarchical lookup)
     * @param {string|null} pluginId - Plugin ID (for child contexts)
     */
    constructor(parent = null, pluginId = null) {
        this.#parent = parent;
        this.#pluginId = pluginId;
    }

    /**
     * Register a service instance
     *
     * @param {string} name - Service name
     * @param {any} instance - Service instance
     * @param {boolean} disposable - Whether service should be disposed on context disposal
     * @example
     * context.registerService('eventBus', new EventBus(), true);
     */
    registerService(name, instance, disposable = false) {
        this.#services.set(name, instance);
        if (disposable) {
            this.#disposableServices.add(name);
        }
        window.LogService?.logDebug('PluginContext', `Service registered: ${name}`);
    }

    /**
     * Register a service factory for lazy initialization
     *
     * @param {string} name - Service name
     * @param {Function} factory - Factory function that creates service
     * @param {boolean} singleton - Whether to cache the created instance
     * @example
     * context.registerFactory('database', () => new Database(), true);
     */
    registerFactory(name, factory, singleton = true) {
        this.#factories.set(name, { factory, singleton, instance: null });
        window.LogService?.logDebug('PluginContext', `Factory registered: ${name}`);
    }

    /**
     * Get a service by name
     *
     * Lookup order:
     * 1. Check local services
     * 2. Check factories (and create if needed)
     * 3. Check parent context (if exists)
     *
     * @param {string} name - Service name
     * @returns {any} Service instance
     * @throws {Error} If service not found
     * @example
     * const eventBus = context.getService('eventBus');
     */
    getService(name) {
        // Check local services
        if (this.#services.has(name)) {
            return this.#services.get(name);
        }

        // Check factories
        if (this.#factories.has(name)) {
            return this.#createFromFactory(name);
        }

        // Check parent context
        if (this.#parent) {
            return this.#parent.getService(name);
        }

        throw new Error(`[PluginContext] Service not found: ${name}`);
    }

    /**
     * Get a service safely (returns null instead of throwing)
     *
     * @param {string} name - Service name
     * @returns {any|null} Service instance or null if not found
     * @example
     * const config = context.getServiceSafe('config') || {};
     */
    getServiceSafe(name) {
        try {
            return this.getService(name);
        } catch (error) {
            return null;
        }
    }

    /**
     * Check if a service exists
     *
     * @param {string} name - Service name
     * @returns {boolean} True if service exists
     */
    hasService(name) {
        return this.#services.has(name) ||
               this.#factories.has(name) ||
               (this.#parent ? this.#parent.hasService(name) : false);
    }

    /**
     * Create service from factory
     *
     * @private
     * @param {string} name - Service name
     * @returns {any} Service instance
     */
    #createFromFactory(name) {
        const factoryEntry = this.#factories.get(name);
        if (!factoryEntry) {
            throw new Error(`[PluginContext] Factory not found: ${name}`);
        }

        const { factory, singleton, instance } = factoryEntry;

        // Return cached instance for singletons
        if (singleton && instance !== null) {
            return instance;
        }

        // Create new instance
        const newInstance = factory();

        // Cache for singletons
        if (singleton) {
            factoryEntry.instance = newInstance;
            this.#factories.set(name, factoryEntry);
        }

        window.LogService?.logDebug('PluginContext', `Service created from factory: ${name}`);
        return newInstance;
    }

    /**
     * Create a child context for a plugin
     *
     * Child contexts inherit services from parent but can override them.
     *
     * @param {string} pluginId - Plugin ID
     * @returns {PluginContext} Child context
     * @example
     * const pluginContext = globalContext.createChildContext('macro-manager');
     */
    createChildContext(pluginId) {
        return new PluginContext(this, pluginId);
    }

    /**
     * Get EventBus service (convenience method)
     *
     * @returns {EventBus|null} EventBus instance or null if not available
     */
    getEventBus() {
        return this.getServiceSafe('eventBus');
    }

    /**
     * Dispose context and cleanup disposable services
     *
     * @async
     * @returns {Promise<void>}
     */
    async dispose() {
        window.LogService?.logDebug('PluginContext', `Disposing context${this.#pluginId ? ` for ${this.#pluginId}` : ''}`);

        // Dispose services in reverse order of registration
        const disposableList = Array.from(this.#disposableServices).reverse();
        for (const serviceName of disposableList) {
            const service = this.#services.get(serviceName);
            if (service && typeof service.dispose === 'function') {
                try {
                    await service.dispose();
                    window.LogService?.logDebug('PluginContext', `Disposed service: ${serviceName}`);
                } catch (error) {
                    window.LogService?.logError('PluginContext', `Failed to dispose service: ${serviceName}`, error);
                }
            }
        }

        this.#services.clear();
        this.#factories.clear();
        this.#disposableServices.clear();
    }

    /**
     * Get list of registered service names
     *
     * @returns {string[]} Service names
     */
    listServices() {
        const localServices = Array.from(this.#services.keys());
        const factoryServices = Array.from(this.#factories.keys());
        const parentServices = this.#parent ? this.#parent.listServices() : [];

        return [...new Set([...localServices, ...factoryServices, ...parentServices])];
    }

    /**
     * Get plugin ID (for child contexts)
     *
     * @returns {string|null} Plugin ID
     */
    getPluginId() {
        return this.#pluginId;
    }
}

// =============================================================================
// MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
    window.PluginContext = PluginContext;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = PluginContext;
}

})();

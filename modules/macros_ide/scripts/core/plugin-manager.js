/**
 * ADR References:
 * - ADR-003-Plugin-Architecture-System
 * - ADR-026-plugin-architecture
 *
 * @fileoverview PluginManager - Dynamic Plugin Lifecycle Management
 * @description Manages plugin registration, activation, dependency resolution, and hot-reload.
 *
 * This module provides dynamic plugin loading with:
 * - Plugin registration with manifests
 * - Dependency resolution via topological sort
 * - Activation in dependency order
 * - Hot-reload capability
 * - Error isolation
 * - Health monitoring
 *
 * @module core/plugin-manager
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * PluginManager - Manages plugin lifecycle and dependencies
 *
 * @class
 * @example
 * const manager = new PluginManager(globalContext);
 * manager.registerPlugin(manifest, PluginClass);
 * await manager.activateAll();
 */
class PluginManager {
    /**
     * @private
     * @type {PluginContext}
     * @description Global plugin context
     */
    #globalContext;

    /**
     * @private
     * @type {Map<string, Object>}
     * @description Registered plugin manifests
     */
    #manifests = new Map();

    /**
     * @private
     * @type {Map<string, Function>}
     * @description Registered plugin classes
     */
    #pluginClasses = new Map();

    /**
     * @private
     * @type {Map<string, BasePlugin>}
     * @description Active plugin instances
     */
    #plugins = new Map();

    /**
     * @private
     * @type {Map<string, PluginContext>}
     * @description Plugin-specific contexts
     */
    #contexts = new Map();

    /**
     * @param {PluginContext} globalContext - Global context with core services
     */
    constructor(globalContext) {
        this.#globalContext = globalContext;
    }

    /**
     * Register a plugin with its manifest
     *
     * @param {Object} manifest - Plugin manifest
     * @param {Function} PluginClass - Plugin class (extends BasePlugin)
     * @example
     * manager.registerPlugin({
     *   id: 'macro-manager',
     *   name: 'Macro Manager',
     *   version: '1.0.0',
     *   dependencies: { services: ['pluginState'], plugins: [] }
     * }, MacroManagerPlugin);
     */
    registerPlugin(manifest, PluginClass) {
        if (!manifest || !manifest.id) {
            throw new Error('[PluginManager] Plugin manifest must have an id');
        }

        if (!PluginClass || typeof PluginClass !== 'function') {
            throw new Error('[PluginManager] PluginClass must be a constructor function');
        }

        this.#manifests.set(manifest.id, manifest);
        this.#pluginClasses.set(manifest.id, PluginClass);

        window.LogService?.logInfo('PluginManager', `Plugin registered: ${manifest.id} (${manifest.name || 'Unnamed'})`);
    }

    /**
     * Activate a single plugin
     *
     * @async
     * @param {string} pluginId - Plugin ID to activate
     * @returns {Promise<BasePlugin>} Activated plugin instance
     * @throws {Error} If plugin not found or activation fails
     */
    async activatePlugin(pluginId) {
        // Check if already active
        if (this.#plugins.has(pluginId)) {
            window.LogService?.logDebug('PluginManager', `Plugin already active: ${pluginId}`);
            return this.#plugins.get(pluginId);
        }

        // Get manifest and class
        const manifest = this.#manifests.get(pluginId);
        const PluginClass = this.#pluginClasses.get(pluginId);

        if (!manifest || !PluginClass) {
            throw new Error(`[PluginManager] Plugin not registered: ${pluginId}`);
        }

        // Check if plugin is enabled
        if (manifest.enabled === false) {
            window.LogService?.logInfo('PluginManager', `Plugin is disabled: ${pluginId}`);
            return null;
        }

        window.LogService?.logInfo('PluginManager', `Activating plugin: ${pluginId}...`);

        try {
            // Create plugin-specific context
            const pluginContext = this.#globalContext.createChildContext(pluginId);
            this.#contexts.set(pluginId, pluginContext);

            // Create plugin instance
            const plugin = new PluginClass(manifest);

            // Activate plugin
            await plugin.activate(pluginContext);

            // Store active plugin
            this.#plugins.set(pluginId, plugin);

            window.LogService?.logInfo('PluginManager', `Plugin activated: ${pluginId}`);
            return plugin;
        } catch (error) {
            window.LogService?.logError('PluginManager', `Failed to activate plugin: ${pluginId}`, error);
            throw error;
        }
    }

    /**
     * Deactivate a single plugin
     *
     * @async
     * @param {string} pluginId - Plugin ID to deactivate
     * @returns {Promise<void>}
     */
    async deactivatePlugin(pluginId) {
        const plugin = this.#plugins.get(pluginId);
        if (!plugin) {
            window.LogService?.logDebug('PluginManager', `Plugin not active: ${pluginId}`);
            return;
        }

        window.LogService?.logInfo('PluginManager', `Deactivating plugin: ${pluginId}...`);

        try {
            await plugin.deactivate();

            // Dispose plugin context
            const context = this.#contexts.get(pluginId);
            if (context) {
                await context.dispose();
            }

            // Remove from active plugins
            this.#plugins.delete(pluginId);
            this.#contexts.delete(pluginId);

            window.LogService?.logInfo('PluginManager', `Plugin deactivated: ${pluginId}`);
        } catch (error) {
            window.LogService?.logError('PluginManager', `Failed to deactivate plugin: ${pluginId}`, error);
            throw error;
        }
    }

    /**
     * Activate all plugins in dependency order
     *
     * @async
     * @returns {Promise<void>}
     */
    async activateAll() {
        const pluginIds = Array.from(this.#manifests.keys());
        const activationOrder = this.#resolveDependencies(pluginIds);

        window.LogService?.logInfo('PluginManager', `Activating ${activationOrder.length} plugins in dependency order...`);

        for (const pluginId of activationOrder) {
            try {
                await this.activatePlugin(pluginId);
            } catch (error) {
                window.LogService?.logError('PluginManager', `Failed to activate ${pluginId}, continuing with others...`, error);
            }
        }

        window.LogService?.logInfo('PluginManager', `Activation complete. Active plugins: ${this.#plugins.size}`);
    }

    /**
     * Deactivate all plugins in reverse dependency order
     *
     * @async
     * @returns {Promise<void>}
     */
    async deactivateAll() {
        const pluginIds = Array.from(this.#plugins.keys());
        const activationOrder = this.#resolveDependencies(pluginIds);
        const deactivationOrder = activationOrder.reverse();

        window.LogService?.logInfo('PluginManager', `Deactivating ${deactivationOrder.length} plugins...`);

        for (const pluginId of deactivationOrder) {
            try {
                await this.deactivatePlugin(pluginId);
            } catch (error) {
                window.LogService?.logError('PluginManager', `Failed to deactivate ${pluginId}, continuing with others...`, error);
            }
        }

        window.LogService?.logInfo('PluginManager', 'Deactivation complete');
    }

    /**
     * Hot-reload a plugin (suspend → reload → reactivate)
     *
     * @async
     * @param {string} pluginId - Plugin ID to reload
     * @returns {Promise<void>}
     */
    async reloadPlugin(pluginId) {
        const plugin = this.#plugins.get(pluginId);
        if (!plugin) {
            throw new Error(`[PluginManager] Plugin not active: ${pluginId}`);
        }

        window.LogService?.logInfo('PluginManager', `Hot-reloading plugin: ${pluginId}...`);

        try {
            // Suspend plugin
            await plugin.suspend();

            // Get context
            const context = this.#contexts.get(pluginId);

            // Reactivate plugin
            await plugin.reactivate(context);

            window.LogService?.logInfo('PluginManager', `Plugin reloaded: ${pluginId}`);
        } catch (error) {
            window.LogService?.logError('PluginManager', `Failed to reload plugin: ${pluginId}`, error);
            throw error;
        }
    }

    /**
     * Get a plugin instance
     *
     * @param {string} pluginId - Plugin ID
     * @returns {BasePlugin|null} Plugin instance or null if not active
     */
    getPlugin(pluginId) {
        return this.#plugins.get(pluginId) || null;
    }

    /**
     * Get plugin health status
     *
     * @param {string} pluginId - Plugin ID
     * @returns {PluginHealth|null} Health status or null if not active
     */
    getPluginHealth(pluginId) {
        const plugin = this.#plugins.get(pluginId);
        return plugin ? plugin.checkHealth() : null;
    }

    /**
     * Get health status for all plugins
     *
     * @returns {Map<string, PluginHealth>} Health status for all plugins
     */
    getHealthStatus() {
        const healthMap = new Map();
        for (const [pluginId, plugin] of this.#plugins) {
            healthMap.set(pluginId, plugin.checkHealth());
        }
        return healthMap;
    }

    /**
     * List all registered plugin IDs
     *
     * @returns {string[]} Plugin IDs
     */
    listPlugins() {
        return Array.from(this.#manifests.keys());
    }

    /**
     * List all active plugin IDs
     *
     * @returns {string[]} Active plugin IDs
     */
    listActivePlugins() {
        return Array.from(this.#plugins.keys());
    }

    /**
     * Dispose the manager and release all plugin resources.
     *
     * @async
     * @returns {Promise<void>}
     */
    async dispose() {
        try {
            await this.deactivateAll();
        } catch (error) {
            window.LogService?.logError('PluginManager', 'Error while deactivating plugins during dispose', error);
        }

        this.#plugins.clear();
        this.#pluginClasses.clear();
        this.#contexts.clear();
        this.#manifests.clear();
        this.#globalContext = null;

        window.LogService?.logInfo('PluginManager', 'Disposed plugin manager resources');
    }

    /**
     * Resolve plugin dependencies and return activation order
     *
     * Uses topological sort to determine correct activation order.
     *
     * @private
     * @param {string[]} pluginIds - Plugin IDs to order
     * @returns {string[]} Ordered plugin IDs
     * @throws {Error} If circular dependency detected
     */
    #resolveDependencies(pluginIds) {
        const graph = new Map();
        const inDegree = new Map();

        // Build dependency graph
        for (const pluginId of pluginIds) {
            const manifest = this.#manifests.get(pluginId);
            if (!manifest) continue;

            graph.set(pluginId, []);
            inDegree.set(pluginId, 0);
        }

        // Add edges for plugin dependencies
        for (const pluginId of pluginIds) {
            const manifest = this.#manifests.get(pluginId);
            if (!manifest) continue;

            const pluginDeps = manifest.dependencies?.plugins || [];
            for (const depId of pluginDeps) {
                if (!graph.has(depId)) {
                    window.LogService?.logWarning('PluginManager', `Dependency not found: ${depId} (required by ${pluginId})`);
                    continue;
                }

                graph.get(depId).push(pluginId);
                inDegree.set(pluginId, inDegree.get(pluginId) + 1);
            }
        }

        // Topological sort (Kahn's algorithm)
        const queue = [];
        const result = [];

        // Find nodes with no incoming edges
        for (const [pluginId, degree] of inDegree) {
            if (degree === 0) {
                queue.push(pluginId);
            }
        }

        // Process queue
        while (queue.length > 0) {
            const pluginId = queue.shift();
            result.push(pluginId);

            const dependents = graph.get(pluginId) || [];
            for (const dependentId of dependents) {
                inDegree.set(dependentId, inDegree.get(dependentId) - 1);
                if (inDegree.get(dependentId) === 0) {
                    queue.push(dependentId);
                }
            }
        }

        // Check for circular dependencies
        if (result.length !== pluginIds.length) {
            const missing = pluginIds.filter(id => !result.includes(id));
            throw new Error(`[PluginManager] Circular dependency detected in plugins: ${missing.join(', ')}`);
        }

        return result;
    }
}

// =============================================================================
// MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
    window.PluginManager = PluginManager;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = PluginManager;
}

})();

/**
 * @fileoverview Plugin Integration Example
 * @description Demonstrates how to use the plugin architecture for macros IDE.
 *
 * This file shows the complete workflow for initializing and using the plugin system:
 * 1. Create global context and EventBus
 * 2. Initialize PluginManager
 * 3. Register core services (pluginState, apiManager)
 * 4. Register plugin classes
 * 5. Activate plugins in dependency order
 * 6. Access services through plugin context
 *
 * **IMPORTANT**: This is an EXAMPLE file showing the integration pattern.
 * The actual integration will be done in MacrosPluginController.
 *
 * @module plugins/plugin-integration-example
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * Example: Initialize Plugin System
 *
 * This function demonstrates the complete plugin system initialization workflow.
 * In production, this logic will be integrated into MacrosPluginController.
 *
 * @async
 * @returns {Promise<Object>} Initialized plugin system with manager and context
 * @example
 * const { pluginManager, globalContext } = await initializePluginSystem();
 * const macroManager = globalContext.getService('macroManager');
 * await macroManager.loadUserMacros();
 */
async function initializePluginSystem() {
    // =========================================================================
    // STEP 1: Create Global Context and EventBus
    // =========================================================================
    console.log('[PluginSystem] Step 1: Creating global context and EventBus...');

    const globalContext = new window.PluginContext();
    const eventBus = new window.EventBus();

    // Register EventBus as core service (available to all plugins)
    globalContext.registerService('eventBus', eventBus);

    // =========================================================================
    // STEP 2: Create PluginManager
    // =========================================================================
    console.log('[PluginSystem] Step 2: Creating PluginManager...');

    const pluginManager = new window.PluginManager(globalContext);

    // Integrate with PluginRegistry for backward compatibility
    window.PluginRegistry.setPluginManager(pluginManager);

    // =========================================================================
    // STEP 3: Register Core Services (Foundation Layer)
    // =========================================================================
    console.log('[PluginSystem] Step 3: Registering core services...');

    // PluginState - Centralized state management
    const pluginState = new window.PluginState();
    globalContext.registerService('pluginState', pluginState);

    // OnlyOfficeAPIManager - API wrapper
    const apiManager = new window.OnlyOfficeAPIManager();
    globalContext.registerService('apiManager', apiManager);

    // LogService - Logging utility (if available)
    if (window.LogService) {
        globalContext.registerService('logService', window.LogService);
    }

    // =========================================================================
    // STEP 4: Register Plugin Classes with Manifests
    // =========================================================================
    console.log('[PluginSystem] Step 4: Registering plugins...');

    // 4.1: MacroManagerPlugin
    pluginManager.registerPlugin(
        {
            id: 'macro-manager',
            name: 'Macro Manager',
            version: '1.0.0',
            enabled: true,
            priority: 10,
            dependencies: {
                services: ['pluginState', 'apiManager', 'eventBus'],
                plugins: []
            },
            provides: {
                services: ['macroManager'],
                commands: ['createMacro', 'executeMacro', 'saveMacro']
            }
        },
        window.MacroManagerPlugin
    );

    // 4.2: EditorPlugin (MonacoEditor)
    pluginManager.registerPlugin(
        {
            id: 'monaco-editor',
            name: 'Monaco Editor',
            version: '1.0.0',
            enabled: true,
            priority: 20,
            dependencies: {
                services: ['eventBus'],
                plugins: []
            },
            provides: {
                services: ['editor', 'monacoEditorManager'],
                commands: ['setValue', 'getValue', 'focus']
            }
        },
        window.EditorPlugin
    );

    // 4.3: TreeUIPlugin
    pluginManager.registerPlugin(
        {
            id: 'tree-ui',
            name: 'Tree UI Manager',
            version: '1.0.0',
            enabled: true,
            priority: 30,
            dependencies: {
                services: ['pluginState', 'macroManager', 'eventBus'],
                plugins: ['macro-manager'] // Depends on MacroManagerPlugin
            },
            provides: {
                services: ['treeManager'],
                commands: ['updateMacrosMenu', 'selectMacro']
            }
        },
        window.TreeUIPlugin
    );

    // 4.4: DragDropManagerPlugin
    pluginManager.registerPlugin(
        {
            id: 'drag-drop-manager',
            name: 'Drag & Drop Manager',
            version: '1.0.0',
            enabled: true,
            priority: 40,
            dependencies: {
                services: ['pluginState', 'treeManager', 'contextMenuManager', 'eventBus'],
                plugins: ['tree-ui'] // Depends on TreeUIPlugin
            },
            provides: {
                services: ['dragDropManager'],
                commands: []
            }
        },
        window.DragDropManagerPlugin
    );

    // =========================================================================
    // STEP 5: Activate All Plugins (in dependency order)
    // =========================================================================
    console.log('[PluginSystem] Step 5: Activating all plugins...');

    await pluginManager.activateAll();

    console.log('[PluginSystem] Plugin system initialized successfully!');
    console.log('[PluginSystem] Active plugins:', pluginManager.listPlugins());

    return { pluginManager, globalContext };
}

/**
 * Example: Access Services from Plugin Context
 *
 * This function demonstrates how to access services registered by plugins.
 *
 * @param {PluginContext} globalContext - Global plugin context
 * @example
 * await usePluginServices(globalContext);
 */
async function usePluginServices(globalContext) {
    console.log('[PluginSystem] Example: Accessing plugin services...');

    // Access MacroManager service
    const macroManager = globalContext.getService('macroManager');
    if (macroManager) {
        console.log('[PluginSystem] MacroManager service available');
        // Example: await macroManager.loadUserMacros();
    }

    // Access Monaco Editor service
    const editor = globalContext.getService('editor');
    if (editor) {
        console.log('[PluginSystem] Monaco Editor service available');
        // Example: editor.setValue('// Sample code');
    }

    // Access Tree UI service
    const treeManager = globalContext.getService('treeManager');
    if (treeManager) {
        console.log('[PluginSystem] Tree UI Manager service available');
        // Example: treeManager.updateMacrosMenu();
    }

    // Access Drag & Drop service
    const dragDropManager = globalContext.getService('dragDropManager');
    if (dragDropManager) {
        console.log('[PluginSystem] Drag & Drop Manager service available');
    }
}

/**
 * Example: Subscribe to Plugin Events
 *
 * This function demonstrates how to use EventBus for inter-plugin communication.
 *
 * @param {PluginContext} globalContext - Global plugin context
 * @example
 * subscribeToPluginEvents(globalContext);
 */
function subscribeToPluginEvents(globalContext) {
    console.log('[PluginSystem] Example: Subscribing to plugin events...');

    const eventBus = globalContext.getService('eventBus');
    if (!eventBus) {
        console.warn('[PluginSystem] EventBus not available');
        return;
    }

    // Subscribe to macro lifecycle events
    eventBus.on('macro.created', (data) => {
        console.log('[PluginSystem] Event: Macro created', data);
    });

    eventBus.on('macro.updated', (data) => {
        console.log('[PluginSystem] Event: Macro updated', data);
    });

    eventBus.on('macro.deleted', (data) => {
        console.log('[PluginSystem] Event: Macro deleted', data);
    });

    eventBus.on('macro.executed', (data) => {
        console.log('[PluginSystem] Event: Macro executed', data);
    });

    // Subscribe to editor events
    eventBus.on('editor.initialized', (data) => {
        console.log('[PluginSystem] Event: Editor initialized', data);
    });

    eventBus.on('editor.contentChanged', (data) => {
        console.log('[PluginSystem] Event: Editor content changed', data);
    });

    // Subscribe to tree UI events
    eventBus.on('tree.updated', (data) => {
        console.log('[PluginSystem] Event: Tree updated', data);
    });

    eventBus.on('tree.itemSelected', (data) => {
        console.log('[PluginSystem] Event: Tree item selected', data);
    });
}

/**
 * Example: Hot Reload a Plugin
 *
 * This function demonstrates hot-reload capability for development workflow.
 *
 * @param {PluginManager} pluginManager - Plugin manager instance
 * @param {string} pluginId - Plugin ID to reload
 * @example
 * await hotReloadPlugin(pluginManager, 'macro-manager');
 */
async function hotReloadPlugin(pluginManager, pluginId) {
    console.log(`[PluginSystem] Example: Hot-reloading plugin: ${pluginId}...`);

    try {
        await pluginManager.reloadPlugin(pluginId);
        console.log(`[PluginSystem] Plugin ${pluginId} reloaded successfully`);
    } catch (error) {
        console.error(`[PluginSystem] Failed to reload plugin ${pluginId}:`, error);
    }
}

/**
 * Example: Check Plugin Health
 *
 * This function demonstrates health monitoring for all plugins.
 *
 * @param {PluginManager} pluginManager - Plugin manager instance
 * @example
 * checkAllPluginHealth(pluginManager);
 */
function checkAllPluginHealth(pluginManager) {
    console.log('[PluginSystem] Example: Checking plugin health...');

    const pluginIds = pluginManager.listPlugins();
    pluginIds.forEach(pluginId => {
        const plugin = pluginManager.getPlugin(pluginId);
        if (plugin && plugin.checkHealth) {
            const health = plugin.checkHealth();
            console.log(`[PluginSystem] ${pluginId} health:`, {
                status: health.status,
                metrics: health.metrics,
                issues: health.issues
            });
        }
    });
}

// ============================================================================
// INTEGRATION INTO MacrosPluginController (PRODUCTION EXAMPLE)
// ============================================================================

/**
 * Example: Integrate Plugin System into MacrosPluginController
 *
 * This is a template showing how to modify MacrosPluginController to use the plugin system.
 * This replaces the current hardcoded manager initialization.
 *
 * @class
 */
class MacrosPluginControllerPluginIntegration {
    /**
     * @private
     * @type {PluginManager}
     */
    #pluginManager = null;

    /**
     * @private
     * @type {PluginContext}
     */
    #globalContext = null;

    /**
     * Initialize plugin system (replaces #initializeModules)
     *
     * @async
     * @returns {Promise<void>}
     */
    async #initializePluginSystem() {
        // Create global context and EventBus
        this.#globalContext = new window.PluginContext();
        const eventBus = new window.EventBus();
        this.#globalContext.registerService('eventBus', eventBus);

        // Create PluginManager
        this.#pluginManager = new window.PluginManager(this.#globalContext);
        window.PluginRegistry.setPluginManager(this.#pluginManager);

        // Register core services
        const pluginState = new window.PluginState();
        const apiManager = new window.OnlyOfficeAPIManager();
        this.#globalContext.registerService('pluginState', pluginState);
        this.#globalContext.registerService('apiManager', apiManager);

        // Register plugins (manifests defined elsewhere)
        this.#registerAllPlugins();

        // Activate all plugins
        await this.#pluginManager.activateAll();

        // Set up global window exports for backward compatibility
        this.#setupLegacyGlobals();
    }

    /**
     * Register all plugins (replaces hardcoded manager instantiation)
     *
     * @private
     */
    #registerAllPlugins() {
        // Register plugins with manifests
        // (See initializePluginSystem() for full examples)
        // this.#pluginManager.registerPlugin(manifest, PluginClass);
    }

    /**
     * Set up legacy global exports (backward compatibility)
     *
     * @private
     */
    #setupLegacyGlobals() {
        // Export services as global window objects for backward compatibility
        window.pluginState = this.#globalContext.getService('pluginState');
        window.macroManager = this.#globalContext.getService('macroManager');
        window.editor = this.#globalContext.getService('editor');
        window.macroTreeManager = this.#globalContext.getService('treeManager');
        // ... etc
    }

    /**
     * Get service from plugin context
     *
     * @param {string} serviceName - Service name
     * @returns {any} Service instance
     */
    getService(serviceName) {
        return this.#globalContext ? this.#globalContext.getService(serviceName) : null;
    }
}

// ============================================================================
// MODULE EXPORTS
// ============================================================================

if (typeof window !== 'undefined') {
    window.PluginSystemExample = {
        initializePluginSystem,
        usePluginServices,
        subscribeToPluginEvents,
        hotReloadPlugin,
        checkAllPluginHealth,
        MacrosPluginControllerPluginIntegration
    };
}

})();

/**
 * USAGE EXAMPLE:
 *
 * // In main.js or initialization code:
 * async function main() {
 *     // Initialize plugin system
 *     const { pluginManager, globalContext } = await window.PluginSystemExample.initializePluginSystem();
 *
 *     // Use services
 *     await window.PluginSystemExample.usePluginServices(globalContext);
 *
 *     // Subscribe to events
 *     window.PluginSystemExample.subscribeToPluginEvents(globalContext);
 *
 *     // Check health
 *     window.PluginSystemExample.checkAllPluginHealth(pluginManager);
 *
 *     // Hot reload (development)
 *     // await window.PluginSystemExample.hotReloadPlugin(pluginManager, 'macro-manager');
 * }
 *
 * main().catch(console.error);
 */

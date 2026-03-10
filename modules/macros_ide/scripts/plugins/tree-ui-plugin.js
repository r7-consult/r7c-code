/**
 * @fileoverview TreeUIPlugin - Plugin Wrapper for MacroTreeManager
 * @description Wraps existing MacroTreeManager class to integrate with new plugin architecture.
 *
 * This plugin provides tree UI functionality through the plugin system:
 * - Loads existing MacroTreeManager as wrapped service
 * - Manages hierarchical tree view for macros and examples
 * - Maintains backward compatibility with existing code
 * - Integrates with EventBus for tree UI events
 *
 * **Architecture Integration:**
 * - Extends BasePlugin for lifecycle management
 * - Wraps MacroTreeManager (preserves existing functionality)
 * - Publishes events: tree.updated, tree.itemSelected, tree.itemExpanded
 * - Consumes services: pluginState, macroManager, eventBus
 *
 * @module plugins/tree-ui-plugin
 * @requires core/plugin-interface
 * @requires ui/macro-tree
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * TreeUIPlugin - Plugin wrapper for MacroTreeManager
 *
 * **Key Responsibilities:**
 * - Initialize MacroTreeManager for tree UI
 * - Manage tree lifecycle and user interactions
 * - Emit events for tree operations
 * - Provide health monitoring for tree UI functionality
 *
 * **Event Emissions:**
 * - tree.initialized: {} - When tree UI is created
 * - tree.updated: { macroCount, exampleCount } - When tree is refreshed
 * - tree.itemSelected: { index, isMacro, name } - When item is clicked
 * - tree.itemExpanded: { categoryName, expanded } - When category expands/collapses
 *
 * **Service Dependencies:**
 * - pluginState (required): Centralized state management
 * - macroManager (required): Macro operations manager
 * - eventBus (required): Event communication bus
 *
 * @class
 * @extends BasePlugin
 * @example
 * // Register plugin
 * pluginManager.registerPlugin({
 *   id: 'tree-ui',
 *   name: 'Tree UI Manager',
 *   version: '1.0.0',
 *   dependencies: ['pluginState', 'macroManager', 'eventBus']
 * }, TreeUIPlugin);
 */
class TreeUIPlugin extends window.BasePlugin {
    /**
     * @private
     * @type {MacroTreeManager}
     * @description Wrapped MacroTreeManager instance
     */
    #treeManager = null;

    /**
     * @private
     * @type {PluginState}
     * @description Centralized state management
     */
    #pluginState = null;

    /**
     * @private
     * @type {MacroManager}
     * @description Macro operations manager
     */
    #macroManager = null;

    /**
     * @private
     * @type {EventBus}
     * @description Event communication bus
     */
    #eventBus = null;

    /**
     * @private
     * @type {number}
     * @description Operation counter for health monitoring
     */
    #operationCount = 0;

    /**
     * @private
     * @type {number}
     * @description Error counter for health monitoring
     */
    #errorCount = 0;

    /**
     * Activate plugin - Initialize MacroTreeManager with dependencies
     *
     * @async
     * @param {PluginContext} context - Plugin context with service access
     * @returns {Promise<void>}
     * @throws {Error} If required services are missing
     */
    async activate(context) {
        await super.activate(context);

        // Get required services from context
        this.#pluginState = context.getService('pluginState');
        this.#macroManager = context.getService('macroManager');
        this.#eventBus = context.getService('eventBus');

        // Validate dependencies
        if (!this.#pluginState) {
            throw new Error('[TreeUIPlugin] pluginState service is required');
        }
        if (!this.#macroManager) {
            throw new Error('[TreeUIPlugin] macroManager service is required');
        }
        if (!this.#eventBus) {
            throw new Error('[TreeUIPlugin] eventBus service is required');
        }

        // Get internal MacroManager instance for backward compatibility
        const internalMacroManager = this.#macroManager._internal_getMacroManager
            ? this.#macroManager._internal_getMacroManager()
            : this.#macroManager;

        // Create MacroTreeManager instance
        if (!window.MacroTreeManager) {
            throw new Error('[TreeUIPlugin] MacroTreeManager class not available');
        }

        this.#treeManager = new window.MacroTreeManager(this.#pluginState, internalMacroManager);
        await this.#treeManager.initialize();

        // Register as service in context
        context.registerService('treeManager', this.#createPublicAPI());

        // Set up event handlers
        this.#setupEventHandlers();

        // Emit initialization event
        this.#eventBus.emit('tree.initialized', {});

        window.LogService?.logInfo('TreeUIPlugin', 'Activated successfully');
    }

    /**
     * Deactivate plugin - Clean up MacroTreeManager
     *
     * @async
     * @returns {Promise<void>}
     */
    async deactivate() {
        // Clean up event handlers
        // (EventBus handles cleanup automatically when plugin is removed)

        this.#treeManager = null;
        this.#pluginState = null;
        this.#macroManager = null;
        this.#eventBus = null;

        await super.deactivate();
        window.LogService?.logInfo('TreeUIPlugin', 'Deactivated successfully');
    }

    /**
     * Suspend plugin - Pause tree UI operations
     *
     * @async
     * @returns {Promise<void>}
     */
    async suspend() {
        await super.suspend();
        window.LogService?.logInfo('TreeUIPlugin', 'Suspended');
    }

    /**
     * Reactivate plugin - Resume tree UI operations
     *
     * @async
     * @param {PluginContext} context - Plugin context
     * @returns {Promise<void>}
     */
    async reactivate(context) {
        await super.reactivate(context);
        window.LogService?.logInfo('TreeUIPlugin', 'Reactivated');
    }

    /**
     * Check plugin health
     *
     * @returns {PluginHealth} Health status
     */
    checkHealth() {
        const baseHealth = super.checkHealth();
        return this._composeServiceHealth(baseHealth, {
            manager: this.#treeManager,
            managerName: 'MacroTreeManager',
            readinessMetricKey: 'treeManagerReady',
            operationCount: this.#operationCount,
            errorCount: this.#errorCount,
            errorRateThreshold: 5
        });
    }

    // =============================================================================
    // PRIVATE METHODS - Public API Construction
    // =============================================================================

    /**
     * Create public API for MacroTreeManager service
     *
     * Wraps MacroTreeManager methods with event emission and error tracking.
     *
     * @private
     * @returns {Object} Public API object
     */
    #createPublicAPI() {
        return {
            // Tree update operations
            updateMacrosMenu: () => this.#wrapOperation('updateMacrosMenu', () => {
                this.#treeManager.updateMacrosMenu();
                const macros = this.#pluginState.getUserMacros();
                const examples = this.#pluginState.getExamples();
                this.#eventBus.emit('tree.updated', {
                    macroCount: macros.length,
                    exampleCount: examples.length
                });
            }),
            updateExamplesMenu: () => this.#wrapOperation('updateExamplesMenu', () => {
                this.#treeManager.updateExamplesMenu();
                const examples = this.#pluginState.getExamples();
                this.#eventBus.emit('tree.updated', {
                    exampleCount: examples.length
                });
            }),

            // Selection operations
            selectMacro: (index) => this.#wrapOperation('selectMacro', () => {
                const macros = this.#pluginState.getUserMacros();
                const name = macros[index]?.name;
                this.#treeManager.selectMacro(index);
                this.#eventBus.emit('tree.itemSelected', { index, isMacro: true, name });
            }),
            selectExample: (index) => this.#wrapOperation('selectExample', () => {
                const examples = this.#pluginState.getExamples();
                const name = examples[index]?.name;
                this.#treeManager.selectExample(index);
                this.#eventBus.emit('tree.itemSelected', { index, isMacro: false, name });
            }),

            // Utility operations
            highlightMacro: (index) => this.#wrapOperation('highlightMacro', () =>
                this.#treeManager.highlightMacro(index)
            ),
            clearHighlight: () => this.#wrapOperation('clearHighlight', () =>
                this.#treeManager.clearHighlight()
            ),

            // Direct access to wrapped manager (for backward compatibility)
            _internal_getTreeManager: () => this.#treeManager
        };
    }

    /**
     * Wrap operation with error tracking and operation counting
     *
     * @private
     * @param {string} operationName - Name of operation for logging
     * @param {Function} operation - Operation function to wrap
     * @returns {any} Operation result
     */
    #wrapOperation(operationName, operation) {
        this.#operationCount++;
        try {
            return operation();
        } catch (error) {
            this.#errorCount++;
            window.LogService?.logError('TreeUIPlugin', `Operation ${operationName} failed`, error);
            throw error;
        }
    }

    /**
     * Set up event handlers for tree operations
     *
     * @private
     */
    #setupEventHandlers() {
        // Subscribe to macro lifecycle events to update tree
        this.#eventBus.on('macro.created', () => {
            if (this.#treeManager && this.#treeManager.updateMacrosMenu) {
                this.#treeManager.updateMacrosMenu();
            }
        });

        this.#eventBus.on('macro.updated', () => {
            if (this.#treeManager && this.#treeManager.updateMacrosMenu) {
                this.#treeManager.updateMacrosMenu();
            }
        });

        this.#eventBus.on('macro.deleted', () => {
            if (this.#treeManager && this.#treeManager.updateMacrosMenu) {
                this.#treeManager.updateMacrosMenu();
            }
        });

        // Future: Subscribe to other tree-related events
    }
}

// =============================================================================
// MODULE EXPORTS - Legacy and Modern Compatibility
// =============================================================================

// Export for plugin system
if (typeof window !== 'undefined') {
    window.TreeUIPlugin = TreeUIPlugin;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = TreeUIPlugin;
}

})();

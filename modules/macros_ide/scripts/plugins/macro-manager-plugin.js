/**
 * @fileoverview MacroManagerPlugin - Plugin Wrapper for MacroManager
 * @description Wraps existing MacroManager class to integrate with new plugin architecture.
 *
 * This plugin provides macro management functionality through the plugin system:
 * - Loads existing MacroManager as wrapped service
 * - Exposes macro operations via plugin context
 * - Maintains backward compatibility with existing code
 * - Integrates with EventBus for macro lifecycle events
 *
 * **Architecture Integration:**
 * - Extends BasePlugin for lifecycle management
 * - Wraps MacroManager (preserves existing functionality)
 * - Publishes events: macro.created, macro.updated, macro.deleted, macro.executed
 * - Consumes services: pluginState, apiManager, eventBus
 *
 * @module plugins/macro-manager-plugin
 * @requires core/plugin-interface
 * @requires managers/macro-manager
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * MacroManagerPlugin - Plugin wrapper for MacroManager
 *
 * **Key Responsibilities:**
 * - Initialize MacroManager with injected dependencies
 * - Expose macro operations through plugin context
 * - Emit events for macro lifecycle actions
 * - Provide health monitoring for macro operations
 *
 * **Event Emissions:**
 * - macro.created: { index, name } - When new macro is created
 * - macro.updated: { index, name, field } - When macro is modified
 * - macro.deleted: { index, name } - When macro is deleted
 * - macro.executed: { index, name, success, error } - When macro runs
 * - macro.saved: { count } - When macros are saved to document
 *
 * **Service Dependencies:**
 * - pluginState (required): Centralized state management
 * - apiManager (required): OnlyOffice API wrapper
 * - eventBus (required): Event communication bus
 *
 * @class
 * @extends BasePlugin
 * @example
 * // Register plugin
 * pluginManager.registerPlugin({
 *   id: 'macro-manager',
 *   name: 'Macro Manager',
 *   version: '1.0.0',
 *   dependencies: ['pluginState', 'apiManager', 'eventBus']
 * }, MacroManagerPlugin);
 *
 * // Use plugin
 * const macroManager = pluginContext.getService('macroManager');
 * await macroManager.createMacro('MyMacro');
 */
class MacroManagerPlugin extends window.BasePlugin {
    /**
     * @private
     * @type {MacroManager}
     * @description Wrapped MacroManager instance
     */
    #macroManager = null;

    /**
     * @private
     * @type {PluginState}
     * @description Centralized state management
     */
    #pluginState = null;

    /**
     * @private
     * @type {OnlyOfficeAPIManager}
     * @description OnlyOffice API wrapper
     */
    #apiManager = null;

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
     * Activate plugin - Initialize MacroManager with dependencies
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
        this.#apiManager = context.getService('apiManager');
        this.#eventBus = context.getService('eventBus');

        // Validate dependencies
        if (!this.#pluginState) {
            throw new Error('[MacroManagerPlugin] pluginState service is required');
        }
        if (!this.#apiManager) {
            throw new Error('[MacroManagerPlugin] apiManager service is required');
        }
        if (!this.#eventBus) {
            throw new Error('[MacroManagerPlugin] eventBus service is required');
        }

        // Create MacroManager instance
        if (!window.MacroManager) {
            throw new Error('[MacroManagerPlugin] MacroManager class not available');
        }

        this.#macroManager = new window.MacroManager(this.#pluginState, this.#apiManager);
        await this.#macroManager.initialize();

        // Register as service in context
        context.registerService('macroManager', this.#createPublicAPI());

        // Set up event listeners for macro operations
        this.#setupEventHandlers();

        window.LogService?.logInfo('MacroManagerPlugin', 'Activated successfully');
    }

    /**
     * Deactivate plugin - Clean up MacroManager
     *
     * @async
     * @returns {Promise<void>}
     */
    async deactivate() {
        // Clean up event handlers
        // (EventBus handles cleanup automatically when plugin is removed)

        this.#macroManager = null;
        this.#pluginState = null;
        this.#apiManager = null;
        this.#eventBus = null;

        await super.deactivate();
        window.LogService?.logInfo('MacroManagerPlugin', 'Deactivated successfully');
    }

    /**
     * Suspend plugin - Pause macro operations
     *
     * @async
     * @returns {Promise<void>}
     */
    async suspend() {
        await super.suspend();
        window.LogService?.logInfo('MacroManagerPlugin', 'Suspended');
    }

    /**
     * Reactivate plugin - Resume macro operations
     *
     * @async
     * @param {PluginContext} context - Plugin context
     * @returns {Promise<void>}
     */
    async reactivate(context) {
        await super.reactivate(context);
        window.LogService?.logInfo('MacroManagerPlugin', 'Reactivated');
    }

    /**
     * Check plugin health
     *
     * @returns {PluginHealth} Health status
     */
    checkHealth() {
        const baseHealth = super.checkHealth();
        return this._composeServiceHealth(baseHealth, {
            manager: this.#macroManager,
            managerName: 'MacroManager',
            readinessMetricKey: 'macroManagerReady',
            operationCount: this.#operationCount,
            errorCount: this.#errorCount,
            errorRateThreshold: 10
        });
    }

    // =============================================================================
    // PRIVATE METHODS - Public API Construction
    // =============================================================================

    /**
     * Create public API for MacroManager service
     *
     * Wraps all MacroManager methods with event emission and error tracking.
     *
     * @private
     * @returns {Object} Public API object
     */
    #createPublicAPI() {
        return {
            // User macro operations
            loadUserMacros: () => this.#wrapOperation('loadUserMacros', () =>
                this.#macroManager.loadUserMacros()
            ),
            createMacro: (baseName) => this.#wrapOperation('createMacro', async () => {
                const index = await this.#macroManager.createMacro(baseName);
                const macros = this.#pluginState.getUserMacros();
                this.#eventBus.emit('macro.created', { index, name: macros[index]?.name });
                return index;
            }),
            updateMacroName: (index, name) => this.#wrapOperation('updateMacroName', async () => {
                await this.#macroManager.updateMacroName(index, name);
                this.#eventBus.emit('macro.updated', { index, name, field: 'name' });
            }),
            updateMacroValue: (index, value) => this.#wrapOperation('updateMacroValue', async () => {
                await this.#macroManager.updateMacroValue(index, value);
                const macros = this.#pluginState.getUserMacros();
                this.#eventBus.emit('macro.updated', { index, name: macros[index]?.name, field: 'value' });
            }),
            deleteMacro: (index) => this.#wrapOperation('deleteMacro', async () => {
                const macros = this.#pluginState.getUserMacros();
                const name = macros[index]?.name;
                await this.#macroManager.deleteMacro(index);
                this.#eventBus.emit('macro.deleted', { index, name });
            }),
            copyMacro: (index) => this.#wrapOperation('copyMacro', async () => {
                const newIndex = await this.#macroManager.copyMacro(index);
                const macros = this.#pluginState.getUserMacros();
                this.#eventBus.emit('macro.created', { index: newIndex, name: macros[newIndex]?.name, source: 'copy' });
                return newIndex;
            }),

            // Execution operations
            executeMacro: (index) => this.#wrapOperation('executeMacro', async () => {
                const macros = this.#pluginState.getUserMacros();
                const name = macros[index]?.name;
                try {
                    const result = await this.#macroManager.executeMacro(index);
                    this.#eventBus.emit('macro.executed', { index, name, success: true });
                    return result;
                } catch (error) {
                    this.#eventBus.emit('macro.executed', { index, name, success: false, error: error.message });
                    throw error;
                }
            }),
            executeExampleMacro: (example) => this.#wrapOperation('executeExampleMacro', async () => {
                try {
                    const result = await this.#macroManager.executeExampleMacro(example);
                    this.#eventBus.emit('example.executed', { name: example.name, success: true });
                    return result;
                } catch (error) {
                    this.#eventBus.emit('example.executed', { name: example.name, success: false, error: error.message });
                    throw error;
                }
            }),
            executeExampleMacroFromSource: (example) => this.#wrapOperation('executeExampleMacroFromSource', async () => {
                try {
                    const result = await this.#macroManager.executeExampleMacroFromSource(example);
                    this.#eventBus.emit('example.executed', { name: example.name, success: true, source: 'editor' });
                    return result;
                } catch (error) {
                    this.#eventBus.emit('example.executed', { name: example.name, success: false, error: error.message, source: 'editor' });
                    throw error;
                }
            }),

            // Save operations
            saveAll: () => this.#wrapOperation('saveAll', async () => {
                const result = await this.#macroManager.saveAll();
                const macros = this.#pluginState.getUserMacros();
                this.#eventBus.emit('macro.saved', { count: macros.length });
                return result;
            }),

            // Example loading operations
            loadExamples: () => this.#wrapOperation('loadExamples', () =>
                this.#macroManager.loadExamples()
            ),
            loadExamplesCategory: (categoryName) => this.#wrapOperation('loadExamplesCategory', () =>
                this.#macroManager.loadExamplesCategory(categoryName)
            ),

            // Utility operations
            createNewMacroFromExample: (example) => this.#wrapOperation('createNewMacroFromExample', async () => {
                const index = await this.#macroManager.createNewMacroFromExample(example);
                const macros = this.#pluginState.getUserMacros();
                this.#eventBus.emit('macro.created', { index, name: macros[index]?.name, source: 'example' });
                return index;
            }),

            // Direct access to wrapped manager (for backward compatibility)
            _internal_getMacroManager: () => this.#macroManager
        };
    }

    /**
     * Wrap operation with error tracking and operation counting
     *
     * @private
     * @param {string} operationName - Name of operation for logging
     * @param {Function} operation - Operation function to wrap
     * @returns {Promise<any>} Operation result
     */
    async #wrapOperation(operationName, operation) {
        this.#operationCount++;
        try {
            return await operation();
        } catch (error) {
            this.#errorCount++;
            window.LogService?.logError('MacroManagerPlugin', `Operation ${operationName} failed`, error);
            throw error;
        }
    }

    /**
     * Set up event handlers (placeholder for future expansion)
     *
     * @private
     */
    #setupEventHandlers() {
        // Future: Subscribe to events from other plugins
        // Example: this.#eventBus.on('editor.saved', this.#handleEditorSaved.bind(this));
    }
}

// =============================================================================
// MODULE EXPORTS - Legacy and Modern Compatibility
// =============================================================================

// Export for plugin system
if (typeof window !== 'undefined') {
    window.MacroManagerPlugin = MacroManagerPlugin;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = MacroManagerPlugin;
}

})();

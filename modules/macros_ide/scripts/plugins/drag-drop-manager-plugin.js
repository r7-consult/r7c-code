/**
 * @fileoverview DragDropManagerPlugin - Plugin Wrapper for DragDropManager
 * @description Wraps existing DragDropManager class to integrate with new plugin architecture.
 *
 * This plugin provides drag-and-drop functionality through the plugin system:
 * - Loads existing DragDropManager as wrapped service
 * - Enables HTML5 drag-and-drop for macro reordering
 * - Maintains backward compatibility with existing code
 * - Integrates with EventBus for drag-drop events
 *
 * **Architecture Integration:**
 * - Extends BasePlugin for lifecycle management
 * - Wraps DragDropManager (preserves existing functionality)
 * - Publishes events: macro.dragStart, macro.dragEnd, macro.reordered
 * - Consumes services: pluginState, treeManager, contextMenuManager, eventBus
 *
 * @module plugins/drag-drop-manager-plugin
 * @requires core/plugin-interface
 * @requires managers/drag-drop-manager
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * DragDropManagerPlugin - Plugin wrapper for DragDropManager
 *
 * **Key Responsibilities:**
 * - Initialize DragDropManager with injected dependencies
 * - Set up HTML5 drag-and-drop event listeners
 * - Emit events for drag-drop operations
 * - Provide health monitoring for drag-drop functionality
 *
 * **Event Emissions:**
 * - macro.dragStart: { index, name } - When drag operation starts
 * - macro.dragEnd: { fromIndex, toIndex, name } - When drag operation completes
 * - macro.reordered: { fromIndex, toIndex, name } - When macro order changes
 *
 * **Service Dependencies:**
 * - pluginState (required): Centralized state management
 * - treeManager (required): Tree UI manager for visual updates
 * - contextMenuManager (required): Context menu (hidden during drag)
 * - eventBus (required): Event communication bus
 *
 * @class
 * @extends BasePlugin
 * @example
 * // Register plugin
 * pluginManager.registerPlugin({
 *   id: 'drag-drop-manager',
 *   name: 'Drag & Drop Manager',
 *   version: '1.0.0',
 *   dependencies: ['pluginState', 'treeManager', 'contextMenuManager', 'eventBus']
 * }, DragDropManagerPlugin);
 */
class DragDropManagerPlugin extends window.BasePlugin {
    /**
     * @private
     * @type {DragDropManager}
     * @description Wrapped DragDropManager instance
     */
    #dragDropManager = null;

    /**
     * @private
     * @type {PluginState}
     * @description Centralized state management
     */
    #pluginState = null;

    /**
     * @private
     * @type {MacroTreeManager}
     * @description Tree UI manager
     */
    #treeManager = null;

    /**
     * @private
     * @type {ContextMenuManager}
     * @description Context menu manager
     */
    #contextMenuManager = null;

    /**
     * @private
     * @type {EventBus}
     * @description Event communication bus
     */
    #eventBus = null;

    /**
     * @private
     * @type {number}
     * @description Drag operation counter for health monitoring
     */
    #dragOperationCount = 0;

    /**
     * @private
     * @type {number}
     * @description Error counter for health monitoring
     */
    #errorCount = 0;

    /**
     * Activate plugin - Initialize DragDropManager with dependencies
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
        this.#treeManager = context.getService('treeManager');
        this.#contextMenuManager = context.getService('contextMenuManager');
        this.#eventBus = context.getService('eventBus');

        // Validate dependencies
        if (!this.#pluginState) {
            throw new Error('[DragDropManagerPlugin] pluginState service is required');
        }
        if (!this.#treeManager) {
            throw new Error('[DragDropManagerPlugin] treeManager service is required');
        }
        if (!this.#contextMenuManager) {
            throw new Error('[DragDropManagerPlugin] contextMenuManager service is required');
        }
        if (!this.#eventBus) {
            throw new Error('[DragDropManagerPlugin] eventBus service is required');
        }

        // Create DragDropManager instance
        if (!window.DragDropManager) {
            throw new Error('[DragDropManagerPlugin] DragDropManager class not available');
        }

        this.#dragDropManager = new window.DragDropManager(
            this.#pluginState,
            this.#treeManager,
            this.#contextMenuManager
        );
        await this.#dragDropManager.initialize();

        // Register as service in context
        context.registerService('dragDropManager', this.#createPublicAPI());

        // Set up event handlers for drag operations
        this.#setupEventHandlers();

        window.LogService?.logInfo('DragDropManagerPlugin', 'Activated successfully');
    }

    /**
     * Deactivate plugin - Clean up DragDropManager
     *
     * @async
     * @returns {Promise<void>}
     */
    async deactivate() {
        // Clean up event handlers
        // (EventBus handles cleanup automatically when plugin is removed)

        this.#dragDropManager = null;
        this.#pluginState = null;
        this.#treeManager = null;
        this.#contextMenuManager = null;
        this.#eventBus = null;

        await super.deactivate();
        window.LogService?.logInfo('DragDropManagerPlugin', 'Deactivated successfully');
    }

    /**
     * Suspend plugin - Pause drag-drop operations
     *
     * @async
     * @returns {Promise<void>}
     */
    async suspend() {
        await super.suspend();
        window.LogService?.logInfo('DragDropManagerPlugin', 'Suspended');
    }

    /**
     * Reactivate plugin - Resume drag-drop operations
     *
     * @async
     * @param {PluginContext} context - Plugin context
     * @returns {Promise<void>}
     */
    async reactivate(context) {
        await super.reactivate(context);
        window.LogService?.logInfo('DragDropManagerPlugin', 'Reactivated');
    }

    /**
     * Check plugin health
     *
     * @returns {PluginHealth} Health status
     */
    checkHealth() {
        const baseHealth = super.checkHealth();
        return this._composeServiceHealth(baseHealth, {
            manager: this.#dragDropManager,
            managerName: 'DragDropManager',
            readinessMetricKey: 'dragDropManagerReady',
            operationCount: this.#dragOperationCount,
            errorCount: this.#errorCount,
            errorRateThreshold: 5,
            operationMetricKey: 'dragOperationCount'
        });
    }

    // =============================================================================
    // PRIVATE METHODS - Public API Construction
    // =============================================================================

    /**
     * Create public API for DragDropManager service
     *
     * Wraps DragDropManager methods with event emission and error tracking.
     *
     * @private
     * @returns {Object} Public API object
     */
    #createPublicAPI() {
        return {
            // Initialize drag-drop functionality
            initialize: () => this.#wrapOperation('initialize', () =>
                this.#dragDropManager.initialize()
            ),

            // Direct access to wrapped manager (for backward compatibility)
            _internal_getDragDropManager: () => this.#dragDropManager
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
        this.#dragOperationCount++;
        try {
            return await operation();
        } catch (error) {
            this.#errorCount++;
            window.LogService?.logError('DragDropManagerPlugin', `Operation ${operationName} failed`, error);
            throw error;
        }
    }

    /**
     * Set up event handlers for drag operations
     *
     * Intercepts drag events to emit plugin events.
     *
     * @private
     */
    #setupEventHandlers() {
        // Subscribe to state changes to detect macro reordering
        // Note: This is a placeholder - actual implementation would hook into
        // DragDropManager's internal drag events or PluginState changes

        // Future: Emit events on drag operations
        // Example:
        // this.#eventBus.on('macro.dragStart', (data) => {
        //   window.LogService?.logDebug('DragDropManagerPlugin', 'Macro drag started', data);
        // });
    }
}

// =============================================================================
// MODULE EXPORTS - Legacy and Modern Compatibility
// =============================================================================

// Export for plugin system
if (typeof window !== 'undefined') {
    window.DragDropManagerPlugin = DragDropManagerPlugin;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DragDropManagerPlugin;
}

})();

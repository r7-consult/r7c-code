/**
 * @fileoverview EditorPlugin - Plugin Wrapper for MonacoEditorManager
 * @description Wraps existing MonacoEditorManager class to integrate with new plugin architecture.
 *
 * This plugin provides Monaco Editor functionality through the plugin system:
 * - Loads existing MonacoEditorManager as wrapped service
 * - Manages editor lifecycle and theme synchronization
 * - Maintains backward compatibility with existing code
 * - Integrates with EventBus for editor events
 *
 * **Architecture Integration:**
 * - Extends BasePlugin for lifecycle management
 * - Wraps MonacoEditorManager (preserves existing functionality)
 * - Publishes events: editor.initialized, editor.contentChanged, editor.themeChanged
 * - Consumes services: eventBus
 *
 * @module plugins/editor-plugin
 * @requires core/plugin-interface
 * @requires ui/monaco-editor
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * EditorPlugin - Plugin wrapper for MonacoEditorManager
 *
 * **Key Responsibilities:**
 * - Initialize MonacoEditorManager for code editing
 * - Manage editor lifecycle (create, dispose)
 * - Synchronize theme with OnlyOffice
 * - Emit events for editor operations
 * - Provide health monitoring for editor functionality
 *
 * **Event Emissions:**
 * - editor.initialized: { containerId, theme } - When editor is created
 * - editor.contentChanged: { value, changeType } - When content changes
 * - editor.themeChanged: { oldTheme, newTheme } - When theme switches
 * - editor.saved: { value } - When content is saved
 *
 * **Service Dependencies:**
 * - eventBus (required): Event communication bus
 *
 * @class
 * @extends BasePlugin
 * @example
 * // Register plugin
 * pluginManager.registerPlugin({
 *   id: 'monaco-editor',
 *   name: 'Monaco Editor',
 *   version: '1.0.0',
 *   dependencies: ['eventBus']
 * }, EditorPlugin);
 */
class EditorPlugin extends window.BasePlugin {
    /**
     * @private
     * @type {MonacoEditorManager}
     * @description Wrapped MonacoEditorManager instance
     */
    #editorManager = null;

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
     * @private
     * @type {string}
     * @description Container ID for editor
     */
    #containerId = 'editor';

    /**
     * Activate plugin - Initialize MonacoEditorManager
     *
     * @async
     * @param {PluginContext} context - Plugin context with service access
     * @returns {Promise<void>}
     * @throws {Error} If required services are missing
     */
    async activate(context) {
        await super.activate(context);

        // Get required services from context
        this.#eventBus = context.getService('eventBus');

        // Validate dependencies
        if (!this.#eventBus) {
            throw new Error('[EditorPlugin] eventBus service is required');
        }

        // Create MonacoEditorManager instance
        if (!window.MonacoEditorManager) {
            throw new Error('[EditorPlugin] MonacoEditorManager class not available');
        }

        this.#editorManager = new window.MonacoEditorManager();

        // Get container ID from configuration (if provided)
        const config = context.getService('config');
        if (config && config.editorContainerId) {
            this.#containerId = config.editorContainerId;
        }

        // Initialize editor
        await this.#editorManager.initialize(this.#containerId);

        // Register as service in context
        context.registerService('editor', this.#createPublicAPI());
        context.registerService('monacoEditorManager', this.#createPublicAPI()); // Backward compatibility

        // Set up event handlers
        this.#setupEventHandlers();

        // Emit initialization event
        this.#eventBus.emit('editor.initialized', {
            containerId: this.#containerId,
            theme: this.#editorManager.getTheme?.() || 'vs-dark'
        });

        window.LogService?.logInfo('EditorPlugin', 'Activated successfully');
    }

    /**
     * Deactivate plugin - Clean up MonacoEditorManager
     *
     * @async
     * @returns {Promise<void>}
     */
    async deactivate() {
        // Dispose editor resources
        if (this.#editorManager && this.#editorManager.dispose) {
            this.#editorManager.dispose();
        }

        this.#editorManager = null;
        this.#eventBus = null;

        await super.deactivate();
        window.LogService?.logInfo('EditorPlugin', 'Deactivated successfully');
    }

    /**
     * Suspend plugin - Pause editor operations
     *
     * @async
     * @returns {Promise<void>}
     */
    async suspend() {
        await super.suspend();
        window.LogService?.logInfo('EditorPlugin', 'Suspended');
    }

    /**
     * Reactivate plugin - Resume editor operations
     *
     * @async
     * @param {PluginContext} context - Plugin context
     * @returns {Promise<void>}
     */
    async reactivate(context) {
        await super.reactivate(context);
        window.LogService?.logInfo('EditorPlugin', 'Reactivated');
    }

    /**
     * Check plugin health
     *
     * @returns {PluginHealth} Health status
     */
    checkHealth() {
        const baseHealth = super.checkHealth();
        return this._composeServiceHealth(baseHealth, {
            manager: this.#editorManager,
            managerName: 'MonacoEditorManager',
            readinessMetricKey: 'editorManagerReady',
            operationCount: this.#operationCount,
            errorCount: this.#errorCount,
            errorRateThreshold: 5
        });
    }

    // =============================================================================
    // PRIVATE METHODS - Public API Construction
    // =============================================================================

    /**
     * Create public API for MonacoEditorManager service
     *
     * Wraps MonacoEditorManager methods with event emission and error tracking.
     *
     * @private
     * @returns {Object} Public API object
     */
    #createPublicAPI() {
        return {
            // Editor operations
            getValue: () => this.#wrapOperation('getValue', () =>
                this.#editorManager.getValue()
            ),
            setValue: (value) => this.#wrapOperation('setValue', () => {
                this.#editorManager.setValue(value);
                this.#eventBus.emit('editor.contentChanged', { value, changeType: 'programmatic' });
            }),
            focus: () => this.#wrapOperation('focus', () =>
                this.#editorManager.focus()
            ),

            // Theme operations
            setTheme: (theme) => this.#wrapOperation('setTheme', () => {
                const oldTheme = this.#editorManager.getTheme?.() || 'vs-dark';
                this.#editorManager.setTheme(theme);
                this.#eventBus.emit('editor.themeChanged', { oldTheme, newTheme: theme });
            }),
            getTheme: () => this.#wrapOperation('getTheme', () =>
                this.#editorManager.getTheme ? this.#editorManager.getTheme() : 'vs-dark'
            ),

            // Configuration operations
            setLanguage: (language) => this.#wrapOperation('setLanguage', () =>
                this.#editorManager.setLanguage(language)
            ),
            updateOptions: (options) => this.#wrapOperation('updateOptions', () =>
                this.#editorManager.updateOptions(options)
            ),

            // Lifecycle operations
            dispose: () => this.#wrapOperation('dispose', () =>
                this.#editorManager.dispose()
            ),

            // Direct access to wrapped manager (for backward compatibility)
            _internal_getMonacoEditorManager: () => this.#editorManager,

            // Direct access to Monaco editor instance
            getEditor: () => this.#editorManager.getEditor ? this.#editorManager.getEditor() : null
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
            window.LogService?.logError('EditorPlugin', `Operation ${operationName} failed`, error);
            throw error;
        }
    }

    /**
     * Set up event handlers for editor operations
     *
     * @private
     */
    #setupEventHandlers() {
        // Subscribe to theme change events
        this.#eventBus.on('theme.changed', (data) => {
            if (this.#editorManager && this.#editorManager.setTheme && data.theme) {
                this.#editorManager.setTheme(data.theme);
            }
        });

        // Future: Subscribe to other editor-related events
        // Example: this.#eventBus.on('macro.selected', this.#handleMacroSelected.bind(this));
    }
}

// =============================================================================
// MODULE EXPORTS - Legacy and Modern Compatibility
// =============================================================================

// Export for plugin system
if (typeof window !== 'undefined') {
    window.EditorPlugin = EditorPlugin;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = EditorPlugin;
}

})();

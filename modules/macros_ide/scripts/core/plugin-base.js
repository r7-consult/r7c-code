/**
 * TASK-129-P0: Plugin Base Class for Debug Features
 *
 * @fileoverview Base class for all debug plugins with shared lifecycle and event handling
 * @description Provides common functionality for registration, feature flags, and event subscriptions.
 * All debug plugins extend this base class to inherit standard behavior.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1357-1480)
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - MacrosEventBus: window.__MacrosEventBus (event system)
 * - FeatureFlags: For enable/disable functionality
 *
 * @module PluginBase
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P0
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P0: Phase 0 Foundation
 */

/**
 * Base class for debug plugins
 *
 * @class PluginBase
 * @description Provides standard lifecycle, event handling, and feature flag integration
 * for all debug plugins. Plugins extend this class and override lifecycle hooks.
 *
 * Key Features:
 * - Automatic event subscription management
 * - Feature flag integration (enable/disable)
 * - Lifecycle hooks (onAnalysis, onEnable, onDisable)
 * - Cleanup on destroy
 *
 * Lifecycle:
 * 1. Constructor: Set plugin ID and name
 * 2. initialize(): Subscribe to events
 * 3. onAnalysis(): Receive analysis results (if enabled)
 * 4. onEnable/onDisable(): React to feature flag changes
 * 5. destroy(): Cleanup listeners
 *
 * @example
 * class CodeCoveragePlugin extends PluginBase {
 *   constructor(coordinator, featureFlags) {
 *     super('code-coverage', 'Code Coverage Highlighting', coordinator, featureFlags);
 *   }
 *
 *   onAnalysis(data) {
 *     // Highlight covered/uncovered code
 *     console.log('API calls:', data.apiCalls);
 *   }
 *
 *   onEnable() {
 *     console.log('Code coverage enabled');
 *   }
 *
 *   onDisable() {
 *     console.log('Code coverage disabled');
 *   }
 * }
 */
class PluginBase {
    /**
     * Plugin unique identifier
     * @private
     * @type {string}
     */
    #id;

    /**
     * Plugin display name
     * @private
     * @type {string}
     */
    #name;

    /**
     * Analysis coordinator instance
     * @private
     * @type {AnalysisCoordinator}
     */
    #coordinator;

    /**
     * Feature flags instance
     * @private
     * @type {FeatureFlags}
     */
    #featureFlags;

    /**
     * Initialization state
     * @private
     * @type {boolean}
     */
    #isInitialized = false;

    /**
     * Event listeners for cleanup
     * @private
     * @type {Array<{event: string, handler: Function}>}
     */
    #listeners = [];

    /**
     * Creates a new PluginBase instance
     * @param {string} id - Plugin unique identifier (e.g., 'code-coverage')
     * @param {string} name - Plugin display name (e.g., 'Code Coverage Highlighting')
     * @param {AnalysisCoordinator} coordinator - Analysis coordinator instance
     * @param {FeatureFlags} featureFlags - Feature flags instance
     * @throws {Error} When required parameters are missing
     */
    constructor(id, name, coordinator, featureFlags) {
        if (!id) throw new Error('PluginBase requires plugin ID');
        if (!name) throw new Error('PluginBase requires plugin name');
        if (!coordinator) throw new Error('PluginBase requires AnalysisCoordinator instance');
        if (!featureFlags) throw new Error('PluginBase requires FeatureFlags instance');

        this.#id = id;
        this.#name = name;
        this.#coordinator = coordinator;
        this.#featureFlags = featureFlags;

        window.debug?.debug('PluginBase', `Plugin ${id} created`);
    }

    /**
     * Initializes the plugin
     * @async
     * @returns {Promise<void>}
     * @description Subscribes to analysis events and feature flag changes
     */
    async initialize() {
        if (this.#isInitialized) {
            window.debug?.debug('PluginBase', `Plugin ${this.#id} already initialized`);
            return;
        }

        try {
            // Validate event bus
            if (!window.__MacrosEventBus) {
                throw new Error('MacrosEventBus not available');
            }

            // Subscribe to analysis events (coordinator publishes to 'analysis:events' channel)
            // TASK-129-PHASE-C-3.2-FIX: Changed from 'analysis:complete' to 'analysis:events' to match coordinator
            const analysisListener = this.#handleAnalysis.bind(this);
            window.__MacrosEventBus.on('analysis:events', analysisListener);
            this.#listeners.push({ event: 'analysis:events', handler: analysisListener });

            // Subscribe to feature flag changes
            const flagListener = this.#handleFlagChange.bind(this);
            window.__MacrosEventBus.on('feature-flag:changed', flagListener);
            this.#listeners.push({ event: 'feature-flag:changed', handler: flagListener });

            this.#isInitialized = true;
            window.debug?.info('PluginBase', `Plugin ${this.#id} initialized`);

        } catch (error) {
            window.debug?.error('PluginBase', `Plugin ${this.#id} initialization failed:`, error);
            throw new Error(`PluginBase initialization failed: ${error.message}`);
        }
    }

    /**
     * Handle analysis complete events
     * @private
     * @param {Object} data - Analysis result data
     * @returns {void}
     */
    #handleAnalysis(data) {
        // Only process if plugin is enabled
        if (!this.#featureFlags.isEnabled(this.#id)) {
            return;
        }

        try {
            if (data?.type === 'analysis:error') {
                this.onError(data);
                return;
            }

            if (data?.type && data.type !== 'analysis:complete') {
                return;
            }

            this.onAnalysis(data);
        } catch (error) {
            window.debug?.error('PluginBase', `Error in ${this.#id} analysis handler:`, error);
        }
    }

    /**
     * Handle feature flag changes
     * @private
     * @param {Object} payload - Flag change payload
     * @param {string} payload.pluginId - Plugin identifier
     * @param {boolean} payload.enabled - New enabled state
     * @returns {void}
     */
    #handleFlagChange({ pluginId, enabled }) {
        // Only respond to changes for this plugin
        if (pluginId !== this.#id) return;

        try {
            if (enabled) {
                this.onEnable();
            } else {
                this.onDisable();
            }
        } catch (error) {
            window.debug?.error('PluginBase', `Error in ${this.#id} flag change:`, error);
        }
    }

    /**
     * Called when analysis completes (override in subclass)
     * @protected
     * @param {Object} data - Analysis result
     * @param {Array} data.apiCalls - Detected API calls
     * @param {Object} data.variableMap - Variable type mappings
     * @param {string} data.tabId - Monaco tab identifier
     * @returns {void}
     */
    onAnalysis(data) {
        window.debug?.debug('PluginBase', `${this.#id}.onAnalysis called (override in subclass)`);
    }

    /**
     * Called when analysis fails (override in subclass)
     * @protected
     * @param {Object} payload
     * @returns {void}
     */
    onError(payload) {}

    /**
     * Called when plugin is enabled (override in subclass)
     * @protected
     * @returns {void}
     */
    onEnable() {
        window.debug?.debug('PluginBase', `${this.#id} enabled`);
    }

    /**
     * Called when plugin is disabled (override in subclass)
     * @protected
     * @returns {void}
     */
    onDisable() {
        window.debug?.debug('PluginBase', `${this.#id} disabled`);
    }

    /**
     * Get plugin ID
     * @public
     * @returns {string} Plugin identifier
     */
    getId() {
        return this.#id;
    }

    /**
     * Get plugin name
     * @public
     * @returns {string} Plugin display name
     */
    getName() {
        return this.#name;
    }

    /**
     * Check if plugin is initialized
     * @public
     * @returns {boolean} True if initialized
     */
    isInitialized() {
        return this.#isInitialized;
    }

    /**
     * Check if plugin is currently enabled
     * @public
     * @returns {boolean} True if enabled
     */
    isEnabled() {
        return this.#featureFlags.isEnabled(this.#id);
    }

    /**
     * Destroy plugin and cleanup
     * @public
     * @returns {void}
     * @description Removes event listeners and resets state
     */
    destroy() {
        // Remove all event listeners
        for (const { event, handler } of this.#listeners) {
            window.__MacrosEventBus.off(event, handler);
        }

        this.#listeners = [];
        this.#isInitialized = false;

        window.debug?.info('PluginBase', `Plugin ${this.#id} destroyed`);
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.PluginBase = PluginBase;
    window.debug?.debug?.('PluginBase', 'PluginBase class loaded successfully', {
      pluginBase: typeof window.PluginBase
    });
} else {
    console.error('Window object not available for PluginBase');
}

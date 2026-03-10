/**
 * TASK-129-P0: Debug Settings Panel for Plugin Management
 *
 * @fileoverview Settings UI for enabling/disabling debug plugins
 * @description Provides user-facing checkbox UI for toggling debug features
 * with localStorage persistence across sessions.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 3344-3505)
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - FeatureFlags: For enable/disable functionality
 * - localStorage: For settings persistence
 *
 * @module DebugSettingsPanel
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P0
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P0: Phase 0 Foundation
 */

/**
 * Debug settings panel for plugin management
 *
 * @class DebugSettingsPanel
 * @description Provides UI for enabling/disabling debug plugins with persistence.
 * Displays checkbox grid in sidebar with visual feedback.
 *
 * Key Features:
 * - Checkbox grid for all plugins
 * - localStorage persistence (fallback to sessionStorage)
 * - Visual feedback (enabled/disabled badges)
 * - Integration with FeatureFlags system
 * - Optimistic UI with error rollback
 *
 * @example
 * const pluginRegistry = [
 *   { id: 'code-coverage', name: 'Code Coverage Highlighting' },
 *   { id: 'api-inspector', name: 'API Usage Inspector' }
 * ];
 * const panel = new DebugSettingsPanel(featureFlags, pluginRegistry);
 * await panel.initialize();
 * panel.mount(document.getElementById('settings-container'));
 */
class DebugSettingsPanel {
    /**
     * Feature flags instance
     * @private
     * @type {FeatureFlags}
     */
    #featureFlags;

    /**
     * Plugin registry
     * @private
     * @type {Array<{id: string, name: string}>}
     */
    #pluginRegistry;

    /**
     * Container element
     * @private
     * @type {HTMLElement|null}
     */
    #container = null;

    /**
     * Checkbox elements map
     * @private
     * @type {Map<string, HTMLInputElement>}
     */
    #checkboxes = new Map();

    /**
     * Initialization state
     * @private
     * @type {boolean}
     */
    #isInitialized = false;

    /**
     * localStorage key
     * @private
     * @type {string}
     */
    #storageKey = 'macros_debug_settings';

    /**
     * Creates a new DebugSettingsPanel instance
     * @param {FeatureFlags} featureFlags - Feature flags instance
     * @param {Array<{id: string, name: string}>} pluginRegistry - List of available plugins
     * @throws {Error} When required parameters are missing
     */
    constructor(featureFlags, pluginRegistry) {
        if (!featureFlags) {
            throw new Error('DebugSettingsPanel requires FeatureFlags instance');
        }

        if (!pluginRegistry || !Array.isArray(pluginRegistry)) {
            throw new Error('DebugSettingsPanel requires pluginRegistry array');
        }

        this.#featureFlags = featureFlags;
        this.#pluginRegistry = pluginRegistry;

        window.debug?.debug('DebugSettingsPanel', 'Instance created');
    }

    /**
     * Initialize settings panel
     * @async
     * @returns {Promise<void>}
     * @description Loads persisted settings and syncs with FeatureFlags
     */
    async initialize() {
        if (this.#isInitialized) {
            window.debug?.warn('DebugSettingsPanel', 'Already initialized');
            return;
        }

        try {
            // Load persisted settings from localStorage
            const savedSettings = this.#loadSettings();

            // Sync FeatureFlags with saved settings
            for (const [pluginId, enabled] of Object.entries(savedSettings)) {
                try {
                    if (typeof this.#featureFlags.setEnabled === 'function') {
                        this.#featureFlags.setEnabled(pluginId, !!enabled);
                    }
                } catch (_) {}
            }

            this.#isInitialized = true;
            window.debug?.info('DebugSettingsPanel', 'Initialized successfully');

        } catch (error) {
            window.debug?.error('DebugSettingsPanel', 'Initialization failed:', error);
            throw new Error(`DebugSettingsPanel initialization failed: ${error.message}`);
        }
    }

    /**
     * Mount panel to container
     * @public
     * @param {HTMLElement} container - DOM element to mount panel into
     * @returns {void}
     * @throws {Error} When container is invalid
     */
    mount(container) {
        console.log('[DEBUG-SETTINGS-PANEL] mount() called with container:', container);

        if (!container) {
            throw new Error('DebugSettingsPanel.mount requires a container element');
        }

        if (!(container instanceof HTMLElement)) {
            throw new Error('DebugSettingsPanel.mount requires an HTMLElement container');
        }

        this.#container = container;
        console.log('[DEBUG-SETTINGS-PANEL] Calling #render()...');
        this.#render();
        console.log('[DEBUG-SETTINGS-PANEL] Calling #attachEventListeners()...');
        this.#attachEventListeners();

        console.log('[DEBUG-SETTINGS-PANEL] Mounted successfully ✅');
        window.debug?.debug('DebugSettingsPanel', 'Mounted successfully');
    }

    /**
     * Render panel HTML
     * @private
     * @returns {void}
     */
    #render() {
        console.log('[DEBUG-SETTINGS-PANEL] #render() called');
        console.log('[DEBUG-SETTINGS-PANEL] this.#container:', this.#container);
        console.log('[DEBUG-SETTINGS-PANEL] this.#pluginRegistry:', this.#pluginRegistry);

        const html = `
            <div class="debug-settings-panel">
                <h3>Debug Features</h3>
                <div class="debug-plugin-actions" style="margin: 8px 0; display:flex; gap:8px;">
                    <button type="button" data-action="enable-all" class="btn-standard">Enable all</button>
                    <button type="button" data-action="disable-all" class="btn-standard">Disable all</button>
                </div>
                <div class="debug-plugin-list">
                    ${this.#renderPluginCheckboxes()}
                </div>
            </div>
        `;
        console.log('[DEBUG-SETTINGS-PANEL] Generated HTML:', html.substring(0, 200) + '...');
        this.#container.innerHTML = html;
        console.log('[DEBUG-SETTINGS-PANEL] #render() complete ✅');
    }

    /**
     * Render plugin checkboxes
     * @private
     * @returns {string} HTML string for checkboxes
     */
    #renderPluginCheckboxes() {
        console.log('[DEBUG-SETTINGS-PANEL] Rendering', this.#pluginRegistry.length, 'plugins:', this.#pluginRegistry);

        const checkboxes = this.#pluginRegistry.map(plugin => {
            const isEnabled = this.#featureFlags.isEnabled(plugin.id);
            console.log(`[DEBUG-SETTINGS-PANEL] Plugin: ${plugin.id}, isEnabled: ${isEnabled}`);
            return `
                <label class="debug-plugin-item" data-plugin-id="${plugin.id}">
                    <input type="checkbox"
                           data-plugin-id="${plugin.id}"
                           ${isEnabled ? 'checked' : ''}>
                    <span class="plugin-name">${plugin.name}</span>
                    <span class="plugin-status ${isEnabled ? 'enabled' : 'disabled'}">
                        ${isEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                </label>
            `;
        }).join('');

        console.log('[DEBUG-SETTINGS-PANEL] Generated HTML length:', checkboxes.length, 'characters');
        return checkboxes;
    }

    /**
     * Attach event listeners
     * @private
     * @returns {void}
     */
    #attachEventListeners() {
        // Delegate checkbox changes
        this.#container.addEventListener('change', (e) => {
            if (e.target.type === 'checkbox') {
                const pluginId = e.target.dataset.pluginId;
                const enabled = e.target.checked;
                this.#handlePluginToggle(pluginId, enabled, e.target);
            }
        });

        // Enable/Disable all handlers
        this.#container.addEventListener('click', (e) => {
            const action = e.target?.dataset?.action;
            if (!action) return;
            const enable = action === 'enable-all';
            this.#toggleAll(enable);
        });

        // SDK configuration has moved to Plugin Settings → SDK tab; no handlers here
    }

    /**
     * Handle plugin toggle
     * @private
     * @param {string} pluginId - Plugin identifier
     * @param {boolean} enabled - New enabled state
     * @param {HTMLInputElement} checkbox - Checkbox element for rollback
     * @returns {void}
     */
    #handlePluginToggle(pluginId, enabled, checkbox) {
        try {
            // 1. Update FeatureFlags
            if (typeof this.#featureFlags.setEnabled === 'function') {
                this.#featureFlags.setEnabled(pluginId, !!enabled);
            }

            // 2. Persist to localStorage
            this.#saveSettings();

            // 3. Update UI status
            this.#updatePluginStatus(pluginId, enabled);

            // 4. Show success feedback
            this.#showFeedback(`Plugin ${enabled ? 'enabled' : 'disabled'} successfully`);

            // 5. Trigger fresh analysis to populate reports immediately
            try { window.debugPluginsIntegration?.getCoordinator?.()?.analyseNow?.() } catch (_) {}

        } catch (error) {
            // Rollback on error
            checkbox.checked = !enabled;
            this.#showError(`Failed to toggle plugin: ${error.message}`);
        }
    }

    // SDK configuration removed from Debug Insights; manage in Plugin Settings → SDK tab

    /**
     * Toggle all plugins on/off and update UI + persistence
     * @private
     * @param {boolean} enable
     */
    #toggleAll(enable) {
        for (const plugin of this.#pluginRegistry) {
            try {
                if (typeof this.#featureFlags.setEnabled === 'function') {
                    this.#featureFlags.setEnabled(plugin.id, !!enable);
                }
                const checkbox = this.#container.querySelector(`input[type="checkbox"][data-plugin-id="${plugin.id}"]`);
                if (checkbox) checkbox.checked = !!enable;
                this.#updatePluginStatus(plugin.id, !!enable);
            } catch (error) {
                window.debug?.warn('DebugSettingsPanel', 'Failed to toggle plugin', { id: plugin.id, error: error?.message });
            }
        }
        this.#saveSettings();
        this.#showFeedback(`All plugins ${enable ? 'enabled' : 'disabled'}`);
        try { window.debugPluginsIntegration?.getCoordinator?.()?.analyseNow?.() } catch (_) {}
    }

    /**
     * Load settings from storage
     * @private
     * @returns {Object} Saved settings object
     */
    #loadSettings() {
        try {
            const stored = localStorage.getItem(this.#storageKey);
            return stored ? JSON.parse(stored) : {};
        } catch (error) {
            window.debug?.warn('DebugSettingsPanel', 'localStorage unavailable, trying sessionStorage');
            return this.#loadFromSessionStorage();
        }
    }

    /**
     * Load settings from sessionStorage (fallback)
     * @private
     * @returns {Object} Saved settings object
     */
    #loadFromSessionStorage() {
        try {
            const stored = sessionStorage.getItem(this.#storageKey);
            return stored ? JSON.parse(stored) : {};
        } catch (error) {
            window.debug?.warn('DebugSettingsPanel', 'sessionStorage also unavailable');
            return {};
        }
    }

    /**
     * Save settings to storage
     * @private
     * @returns {void}
     */
    #saveSettings() {
        const settings = {};

        // Collect current states
        for (const plugin of this.#pluginRegistry) {
            settings[plugin.id] = this.#featureFlags.isEnabled(plugin.id);
        }

        try {
            localStorage.setItem(this.#storageKey, JSON.stringify(settings));
        } catch (error) {
            // Fallback to sessionStorage (quota full)
            window.debug?.warn('DebugSettingsPanel', 'localStorage full, using sessionStorage');
            try {
                sessionStorage.setItem(this.#storageKey, JSON.stringify(settings));
            } catch (sessionError) {
                window.debug?.error('DebugSettingsPanel', 'Failed to persist settings:', sessionError);
            }
        }
    }

    /**
     * Update plugin status badge in UI
     * @private
     * @param {string} pluginId - Plugin identifier
     * @param {boolean} enabled - New enabled state
     * @returns {void}
     */
    #updatePluginStatus(pluginId, enabled) {
        const checkbox = this.#container.querySelector(`[data-plugin-id="${pluginId}"]`);
        if (!checkbox) return;

        const statusSpan = checkbox.closest('.debug-plugin-item')?.querySelector('.plugin-status');
        if (!statusSpan) return;

        statusSpan.className = `plugin-status ${enabled ? 'enabled' : 'disabled'}`;
        statusSpan.textContent = enabled ? 'Enabled' : 'Disabled';
    }

    /**
     * Show success feedback
     * @private
     * @param {string} message - Success message
     * @returns {void}
     */
    #showFeedback(message) {
        window.debug?.info('DebugSettingsPanel', message);
        // Future: Could add toast notification here
    }

    /**
     * Show error feedback
     * @private
     * @param {string} message - Error message
     * @returns {void}
     */
    #showError(message) {
        window.debug?.error('DebugSettingsPanel', message);
        // Future: Could add error toast here
    }

    /**
     * Unmount panel and cleanup
     * @public
     * @returns {void}
     */
    unmount() {
        if (this.#container) {
            this.#container.innerHTML = '';
            this.#container = null;
        }

        this.#checkboxes.clear();
        window.debug?.debug('DebugSettingsPanel', 'Unmounted');
    }

    /**
     * Check if panel is initialized
     * @public
     * @returns {boolean} True if initialized
     */
    isInitialized() {
        return this.#isInitialized;
    }

    /**
     * Refresh panel (re-render)
     * @public
     * @returns {void}
     */
    refresh() {
        if (this.#container) {
            this.#render();
            this.#attachEventListeners();
            window.debug?.debug('DebugSettingsPanel', 'Refreshed');
        }
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.DebugSettingsPanel = DebugSettingsPanel;
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] DebugSettingsPanel class loaded successfully - window.DebugSettingsPanel:`, typeof window.DebugSettingsPanel);
} else {
    console.error('Window object not available for DebugSettingsPanel');
}

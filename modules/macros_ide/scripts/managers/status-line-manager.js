/**
 * ADR References:
 * - ADR-015-status-line-manager
 *
 * @fileoverview Header status line manager for real-time mode and macro information display
 * @description Implements VSCode Command Palette-style persistent status line (TASK-075 Feature 2)
 * @module StatusLineManager
 * @version 2.3.0
 * @see ADR-007 for architectural decisions (once created)
 */

/**
 * Manages persistent header status line with real-time updates
 * @class StatusLineManager
 * @description Displays current mode, selected macro name, and macro count with <5ms update performance
 * @implements {VSCodeParityPhase1Feature2}
 */
class StatusLineManager {
    /** @private @type {PluginState} Plugin state instance */
    #pluginState;

    /** @private @type {HTMLElement|null} Status line container DOM element */
    #statusLineElement = null;

    /** @private @type {HTMLElement|null} Mode display element */
    #modeElement = null;

    /** @private @type {HTMLElement|null} Macro name display element */
    #macroNameElement = null;

    /** @private @type {HTMLElement|null} Macro count display element */
    #macroCountElement = null;

    /** @private @type {HTMLElement|null} Macro run progress container */
    #macroRunElement = null;

    /** @private @type {object|null} Last macro run task snapshot */
    #currentMacroRun = null;

    /** @private @type {boolean} Initialization flag */
    #initialized = false;

    /** @private @type {number|null} Update timer for debounced updates */
    #updateTimer = null;

    /** @private @type {number} Debounce delay in milliseconds (default: 5ms for <5ms target) */
    #debounceDelay = 5;
    /** @private */
    #eventBus = null;
    /** @private @type {Array<{unsubscribe:Function}>} */
    #eventSubscriptions = [];

    /**
     * Mode display names mapping
     * @private
     * @type {Object<number, string>}
     */
    #modeNames = {
        1: 'VBA Mode',
        2: 'Document.JS Mode',
        3: 'Document.JS Mode',
        4: 'VBA Mode',
        5: 'External.JS Mode',
        6: 'VBA Mode'
    };

    /**
     * @param {PluginState} pluginState - Plugin state manager
     * @throws {TypeError} If pluginState is not provided
     */
    constructor(pluginState) {
        if (!pluginState) {
            throw new TypeError('StatusLineManager requires PluginState instance');
        }
        this.#pluginState = pluginState;
        this.#eventBus = this.#resolveEventBus();
    }

    #resolveEventBus() {
        const root = typeof window !== 'undefined'
            ? window
            : (typeof globalThis !== 'undefined'
                ? globalThis
                : (typeof self !== 'undefined' ? self : null));
        if (!root) return null;
        if (root.__OnlyOfficeSharedEventBus) return root.__OnlyOfficeSharedEventBus;
        if (root.eventBus) return root.eventBus;
        return null;
    }

    /**
     * Initializes the status line manager
     * @async
     * @returns {Promise<void>}
     * @throws {UIError} When initialization fails
     * @example
     * await statusLineManager.initialize();
     */
    async initialize() {
        if (this.#initialized) return;

        try {
            this.#createStatusLineDOM();
            this.#setupEventListeners();
            this.#renderStatusLine();
            this.#initialized = true;
        } catch (error) {
            if (window.MacroErrors) {
                const { UIError } = window.MacroErrors;
                throw new UIError('status-line', 'Failed to initialize status line', { error: error.message });
            }
            throw error;
        }
    }

    /**
     * Creates DOM structure for status line
     * @private
     * @description Creates header status line with mode, macro name, and count sections
     */
    #createStatusLineDOM() {
        // Find status line container in index.html
        this.#statusLineElement = document.getElementById('status-line');

        if (!this.#statusLineElement) {
            console.warn('[StatusLineManager] Status line container not found in DOM');
            return;
        }

        // Create status line sections
        this.#statusLineElement.innerHTML = `
            <div class="status-line-section status-line-mode">
                <span class="status-line-icon">📝</span>
                <span class="status-line-text" id="status-line-mode-text">VBA Mode</span>
            </div>
            <div class="status-line-section status-line-macro">
                <span class="status-line-icon">📄</span>
                <span class="status-line-text" id="status-line-macro-text">No macro selected</span>
            </div>
            <div class="status-line-section status-line-count">
                <span class="status-line-icon">📊</span>
                <span class="status-line-text" id="status-line-count-text">0 macros</span>
            </div>
            <div class="status-line-section status-line-macro-run" id="status-line-macro-run">
                <span class="status-line-icon">▶</span>
                <span class="status-line-progress-bar">
                    <span class="status-line-progress-fill" style="width:0%"></span>
                </span>
                <span class="status-line-text" id="status-line-macro-run-text">Macros: idle</span>
            </div>
        `;

        // Cache references to text elements for fast updates
        this.#modeElement = document.getElementById('status-line-mode-text');
        this.#macroNameElement = document.getElementById('status-line-macro-text');
        this.#macroCountElement = document.getElementById('status-line-count-text');
        this.#macroRunElement = document.getElementById('status-line-macro-run');
    }

    /**
     * Sets up event listeners for status line updates
     * @private
     * @description Subscribes to EventBus events for real-time updates (future enhancement)
     * @todo Add EventBus subscriptions when macro events are implemented
     */
    #setupEventListeners() {
        this.#subscribeToEventBus();
    }

    /**
     * Renders status line with current state
     * @private
     * @description Updates all status line sections with latest data from PluginState
     * @performance Target: <5ms update time
     */
    #renderStatusLine() {
        if (!this.#statusLineElement || !this.#modeElement || !this.#macroNameElement || !this.#macroCountElement) {
            return;
        }

        const startTime = performance.now();

        try {
            // Get current state
            const state = this.#pluginState.getState();
            const userMacros = this.#pluginState.getUserMacros();
            const currentItem = this.#pluginState.getCurrentItem();

            // Update mode display
            const modeName = this.#modeNames[state.currentMode] || 'Unknown Mode';
            this.#modeElement.textContent = modeName;

            // Update macro name display
            if (currentItem && currentItem.name) {
                this.#macroNameElement.textContent = currentItem.name;
                this.#macroNameElement.classList.remove('status-line-empty');
            } else {
                this.#macroNameElement.textContent = 'No macro selected';
                this.#macroNameElement.classList.add('status-line-empty');
            }

            // Update macro count display
            const macroCount = userMacros.length;
            const countText = macroCount === 1 ? '1 macro' : `${macroCount} macros`;
            this.#macroCountElement.textContent = countText;

            // Update macro run progress (if any)
            this.#renderMacroRunSection();

            // Performance logging (development only)
            const updateTime = performance.now() - startTime;
            if (updateTime > 5) {
                console.warn(`[StatusLineManager] Update took ${updateTime.toFixed(2)}ms (target: <5ms)`);
            }
        } catch (error) {
            console.error('[StatusLineManager] Render error:', error);
        }
    }

    /**
     * Triggers debounced status line update
     * @public
     * @description Public method for external modules to trigger status line refresh
     * @performance Uses debouncing to prevent excessive updates during rapid changes
     * @example
     * statusLineManager.update();
     */
    update() {
        // Debounce rapid updates to maintain performance
        if (this.#updateTimer) {
            clearTimeout(this.#updateTimer);
        }

        this.#updateTimer = setTimeout(() => {
            this.#renderStatusLine();
            this.#updateTimer = null;
        }, this.#debounceDelay);
    }

    /**
     * Immediately updates status line (bypasses debouncing)
     * @public
     * @description Use for critical updates that need immediate visual feedback
     * @example
     * statusLineManager.forceUpdate();
     */
    forceUpdate() {
        if (this.#updateTimer) {
            clearTimeout(this.#updateTimer);
            this.#updateTimer = null;
        }
        this.#renderStatusLine();
    }

    /**
     * Event handler for macro selection
     * @private
     * @param {Object} event - Event payload with selected macro index
     * @future Will be used when EventBus emissions are added
     */
    #handleMacroSelected(event) {
        this.update();
    }

    /**
     * Event handler for macro creation
     * @private
     * @param {Object} event - Event payload with created macro data
     * @future Will be used when EventBus emissions are added
     */
    #handleMacroCreated(event) {
        this.update();
    }

    /**
     * Event handler for macro deletion
     * @private
     * @param {Object} event - Event payload with deleted macro index
     * @future Will be used when EventBus emissions are added
     */
    #handleMacroDeleted(event) {
        this.update();
    }

    /**
     * Event handler for macro rename
     * @private
     * @param {Object} event - Event payload with renamed macro data
     * @future Will be used when EventBus emissions are added
     */
    #handleMacroRenamed(event) {
        this.update();
    }

    /**
     * Event handler for filter changes
     * @private
     * @param {Object} event - Event payload with filter data
     * @future Will be used when EventBus emissions are added
     */
    #handleFilterChanged(event) {
        // Future enhancement: Show filtered count vs total count
        // e.g., "5 / 20 macros (filtered)"
        this.update();
    }

    /**
     * Cleanup method for destroying the status line manager
     * @public
     * @description Removes event listeners and clears timers
     * @example
     * statusLineManager.destroy();
     */
    destroy() {
        if (this.#updateTimer) {
            clearTimeout(this.#updateTimer);
            this.#updateTimer = null;
        }

        if (this.#eventSubscriptions.length) {
            for (const sub of this.#eventSubscriptions) {
                try { sub?.unsubscribe?.(); } catch (_) {}
            }
            this.#eventSubscriptions = [];
        }

        this.#initialized = false;
    }

    #subscribeToEventBus() {
        if (!this.#eventBus || this.#eventSubscriptions.length) {
            return;
        }
        const subs = [
            this.#eventBus.subscribe('ui:macro:selected', () => this.update(), { priority: 25 }),
            this.#eventBus.subscribe('state:userMacros', () => this.update(), { priority: 15 }),
            this.#eventBus.subscribe('state:changed', (payload) => {
                const keys = payload?.changedKeys || [];
                if (keys.includes('currentMode')) {
                    this.update();
                }
            }, { priority: 10 })
        ];
        try {
            if (typeof window !== 'undefined' && window.__MacroRunProgressBus && typeof window.__MacroRunProgressBus.subscribe === 'function') {
                const sub = window.__MacroRunProgressBus.subscribe('macro-run', (evt) => {
                    try {
                        if (!evt || !evt.payload) return;
                        this.#currentMacroRun = evt.payload;
                        this.update();
                    } catch (_) {}
                });
                if (sub) subs.push(sub);
            }
        } catch (_) {}
        this.#eventSubscriptions.push(...subs);
    }

    #renderMacroRunSection() {
        if (!this.#macroRunElement) return;
        const container = this.#macroRunElement;
        const textEl = document.getElementById('status-line-macro-run-text');
        const bar = container.querySelector('.status-line-progress-bar');
        const fill = bar && bar.querySelector('.status-line-progress-fill');

        const task = this.#currentMacroRun;
        if (!task || !task.taskId || task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
            if (fill) fill.style.width = '0%';
            if (textEl) textEl.textContent = 'Macros: idle';
            return;
        }

        const total = typeof task.total === 'number' && task.total > 0 ? task.total : 1;
        const completed = typeof task.completed === 'number' && task.completed >= 0 ? task.completed : 0;
        const pct = Math.max(0, Math.min(100, Math.round((completed / total) * 100)));
        if (fill) fill.style.width = pct + '%';

        let elapsedText = '';
        try {
            const started = typeof task.startedAt === 'number' ? task.startedAt : Date.now();
            const updated = typeof task.updatedAt === 'number' ? task.updatedAt : Date.now();
            const ms = Math.max(0, updated - started);
            const seconds = Math.round(ms / 1000);
            if (seconds < 60) {
                elapsedText = seconds + 's';
            } else {
                const minutes = Math.floor(seconds / 60);
                const rem = seconds % 60;
                elapsedText = rem ? (minutes + 'm ' + rem + 's') : (minutes + 'm');
            }
        } catch (_) {}

        const name = task.name || 'Macro run';
        const labelParts = ['Running: ' + name];
        labelParts.push('(' + completed + '/' + total + ')');
        if (elapsedText) labelParts.push(elapsedText);
        if (textEl) textEl.textContent = labelParts.join(' ');
    }
}

// Export to window for global access (plugin pattern)
if (typeof window !== 'undefined') {
    window.StatusLineManager = StatusLineManager;
}

// Export for ES6 modules (if used in future)
if (typeof module !== 'undefined' && module.exports) {
    module.exports = StatusLineManager;
}

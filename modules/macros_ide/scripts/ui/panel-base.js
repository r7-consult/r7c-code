/**
 * TASK-129-P0: Panel Base Class for Debug Plugin UIs
 *
 * @fileoverview Base class for debug plugin UI panels with lifecycle management
 * @description Provides common UI panel functionality for mounting, unmounting,
 * showing/hiding, and updating with analysis data.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1481-1580)
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - DOM: For panel rendering and manipulation
 *
 * @module PanelBase
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P0
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P0: Phase 0 Foundation
 */

/**
 * Base class for debug plugin UI panels
 *
 * @class PanelBase
 * @description Provides standard UI panel lifecycle: mount, unmount, show, hide, update.
 * All debug plugin panels extend this class for consistent behavior.
 *
 * Key Features:
 * - Mount/unmount lifecycle
 * - Show/hide visibility control
 * - Update with analysis data
 * - Automatic event listener cleanup
 *
 * Lifecycle:
 * 1. Constructor: Create panel instance
 * 2. mount(container): Render HTML into container
 * 3. show(): Make panel visible
 * 4. update(data): Refresh with new analysis data
 * 5. hide(): Hide panel
 * 6. unmount(): Cleanup and remove from DOM
 *
 * @example
 * class CodeCoveragePanel extends PanelBase {
 *   getHTML() {
 *     return '<div class="coverage-panel">Coverage: <span id="coverage-pct">0%</span></div>';
 *   }
 *
 *   onUpdate(data) {
 *     const pct = this.calculateCoverage(data);
 *     document.getElementById('coverage-pct').textContent = `${pct}%`;
 *   }
 *
 *   attachEventListeners() {
 *     // Attach click handlers, etc.
 *   }
 * }
 */
class PanelBase {
    /**
     * Container element for panel
     * @private
     * @type {HTMLElement|null}
     */
    #container = null;

    /**
     * Visibility state
     * @private
     * @type {boolean}
     */
    #isVisible = false;

    /**
     * Mounted state
     * @private
     * @type {boolean}
     */
    #isMounted = false;

    /**
     * Pending update payload to apply when panel becomes visible
     * @private
     * @type {any}
     */
    #pendingUpdateData = null;

    /**
     * Whether there is a pending update to apply
     * @private
     * @type {boolean}
     */
    #hasPendingUpdate = false;

    /**
     * Creates a new PanelBase instance
     */
    constructor() {
        window.debug?.debug('PanelBase', 'Panel instance created');
    }

    /**
     * Mount panel to container element
     * @public
     * @param {HTMLElement} container - DOM element to mount panel into
     * @returns {void}
     * @throws {Error} When container is invalid
     * @description Renders panel HTML and attaches event listeners
     */
    mount(container) {
        if (!container) {
            throw new Error('PanelBase.mount requires a container element');
        }

        if (!(container instanceof HTMLElement)) {
            throw new Error('PanelBase.mount requires an HTMLElement container');
        }

        if (this.#isMounted && this.#container === container) {
            return;
        }

        if (this.#isMounted) {
            window.debug?.warn('PanelBase', 'Panel already mounted, unmounting first');
            this.unmount();
        }

        this.#container = container;
        this.#render();
        this.#isMounted = true;

        window.debug?.debug('PanelBase', 'Panel mounted successfully');
    }

    /**
     * Unmount panel and cleanup
     * @public
     * @returns {void}
     * @description Removes panel from DOM and resets state
     */
    unmount() {
        if (this.#container) {
            this.#container.innerHTML = '';
            this.#container = null;
        }

        this.#isVisible = false;
        this.#isMounted = false;
        this.#pendingUpdateData = null;
        this.#hasPendingUpdate = false;

        window.debug?.debug('PanelBase', 'Panel unmounted');
    }

    /**
     * Show panel
     * @public
     * @returns {void}
     * @description Makes panel visible
     */
    show() {
        if (!this.#isMounted) {
            window.debug?.warn('PanelBase', 'Cannot show unmounted panel');
            return;
        }

        if (this.#container) {
            const wasVisible = this.#isVisible;
            this.#container.style.display = 'block';
            this.#isVisible = true;
            window.debug?.debug('PanelBase', 'Panel shown');

            if (!wasVisible) {
                this.#applyPendingUpdate();
            }
        }
    }

    /**
     * Hide panel
     * @public
     * @returns {void}
     * @description Hides panel without unmounting
     */
    hide() {
        if (!this.#isMounted) {
            return;
        }

        if (this.#container) {
            this.#container.style.display = 'none';
            this.#isVisible = false;
            window.debug?.debug('PanelBase', 'Panel hidden');
        }
    }

    /**
     * Update panel with new analysis data
     * @public
     * @param {Object} data - Analysis result data
     * @returns {void}
     * @description Calls onUpdate hook if panel is visible
     */
    update(data) {
        if (!this.#isMounted || !this.#container) {
            return;
        }

        this.#pendingUpdateData = data;
        this.#hasPendingUpdate = true;

        if (!this.#isVisible) {
            return;
        }

        this.#applyPendingUpdate();
    }

    /**
     * Apply the latest pending update to the panel UI
     * @private
     * @returns {void}
     */
    #applyPendingUpdate() {
        if (!this.#hasPendingUpdate) {
            return;
        }

        const data = this.#pendingUpdateData;
        this.#pendingUpdateData = null;
        this.#hasPendingUpdate = false;

        try {
            this.onUpdate(data);
        } catch (error) {
            window.debug?.error('PanelBase', 'Error in onUpdate:', error);
        }
    }

    /**
     * Render panel HTML
     * @private
     * @returns {void}
     */
    #render() {
        const html = this.getHTML();

        if (this.#container) {
            this.#container.innerHTML = html;
            this.attachEventListeners();
        }
    }

    /**
     * Get panel HTML (override in subclass)
     * @protected
     * @returns {string} HTML string
     * @description Subclasses override this to provide custom panel HTML
     */
    getHTML() {
        return '<div class="debug-panel">Panel content (override getHTML in subclass)</div>';
    }

    /**
     * Called when panel receives new data (override in subclass)
     * @protected
     * @param {Object} data - Analysis result data
     * @returns {void}
     * @description Subclasses override this to update UI with new data
     */
    onUpdate(data) {
        window.debug?.debug('PanelBase', 'onUpdate called (override in subclass)');
    }

    /**
     * Attach event listeners (override in subclass)
     * @protected
     * @returns {void}
     * @description Subclasses override this to attach DOM event listeners
     */
    attachEventListeners() {
        // Override in subclasses to attach event listeners
    }

    /**
     * Get container element (protected accessor)
     * @protected
     * @returns {HTMLElement|null} Container element
     */
    _getContainer() {
        return this.#container;
    }

    /**
     * Check if panel is visible
     * @protected
     * @returns {boolean} True if visible
     */
    _isVisible() {
        return this.#isVisible;
    }

    /**
     * Check if panel is mounted
     * @public
     * @returns {boolean} True if mounted
     */
    isMounted() {
        return this.#isMounted;
    }

    /**
     * Force re-render
     * @public
     * @returns {void}
     * @description Useful when panel state changes without new analysis data
     */
    refresh() {
        if (this.#isMounted && this.#container) {
            this.#render();
            window.debug?.debug('PanelBase', 'Panel refreshed');
        }
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.PanelBase = PanelBase;
}

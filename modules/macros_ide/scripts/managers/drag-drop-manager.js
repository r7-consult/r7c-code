/**
 * ADR References:
 * - ADR-016-drag-drop-reordering
 * - ADR-020-macro-tree-explorer
 * - ADR-050-macros-explorer-prefix-folders
 *
 * @fileoverview Drag and Drop Manager - Interactive Macro Reordering
 * @description Provides HTML5 drag-and-drop functionality for reordering user macros in tree view.
 *
 * This module implements native HTML5 Drag and Drop API for intuitive macro reordering:
 * - User macros can be dragged and dropped to reorder
 * - Visual feedback during drag operations (dragged class, dragHovered class)
 * - Automatic state synchronization after reordering
 * - Context menu hiding during drag operations
 * - DOM-first approach with state synchronization
 *
 * **Architecture References:**
 * - Project Overview: /CODE_STANDARD.MD section 2.2 (Manager Layer)
 * - Drag State Management: Private #dragState object tracks operation
 * - Integration: Works with MacroTreeManager for UI updates
 *
 * **External Dependencies:**
 * - HTML5 Drag and Drop API: https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API
 *
 * @module managers/drag-drop-manager
 * @requires core/plugin-state
 * @requires ui/macro-tree
 * @requires ui/context-menu
 * @author R7 Team
 * @version 2.3.0
 */

/**
 * DragDropManager - Handles drag-and-drop reordering of user macros
 *
 * **Key Responsibilities:**
 * - Setup HTML5 drag event listeners on macro tree elements
 * - Track drag state (active element, current element, next element, index)
 * - Provide visual feedback during drag operations
 * - Reorder macros in state after successful drop
 * - Update UI through MacroTreeManager after reordering
 * - Hide context menu during drag operations
 *
 * **Drag Flow:**
 * 1. dragstart: Store active element, add visual styling, select macro
 * 2. dragover: Allow drop operation (preventDefault)
 * 3. dragenter/dragleave: Visual hover feedback
 * 4. dragend: Perform DOM reordering, update state, refresh UI
 *
 * **State Management:**
 * - Uses private #dragState object to track operation
 * - Syncs with PluginState after successful reorder
 * - Updates current selection to match new position
 *
 * @class
 * @example
 * // Initialize drag-and-drop manager
 * const dragDropManager = new DragDropManager(pluginState, treeManager, contextMenuManager);
 * await dragDropManager.initialize();
 *
 * // Drag operations are handled automatically through HTML5 events
 */
console.log('DragDropManager class loading...');
class DragDropManager {
    /**
     * @private
     * @type {PluginState}
     * @description Centralized state management instance
     */
    #pluginState;

    /**
     * @private
     * @type {MacroTreeManager}
     * @description Tree UI manager for UI updates after reordering
     */
    #treeManager;

    /**
     * @private
     * @type {ContextMenuManager}
     * @description Context menu manager (hidden during drag operations)
     */
    #contextMenuManager;

    /**
     * @private
     * @type {boolean}
     * @description Initialization flag to prevent multiple setups
     */
    #initialized = false;

    /**
     * @private
     * @type {Object}
     * @description Drag operation state tracking
     * @property {HTMLElement|null} activeElement - Element being dragged
     * @property {HTMLElement|null} currentElement - Current hover target
     * @property {HTMLElement|null} nextElement - Next sibling for insertion
     * @property {number} activeIndex - Original index of dragged macro
     * @property {boolean} isDragging - Drag operation in progress flag
     * @property {string|null} dragType - Type of item being dragged ('macro' only)
     */
    #dragState = {
        activeElement: null,
        currentElement: null,
        nextElement: null,
        activeIndex: 0,
        activeGuid: null,
        nextGuid: null,
        isDragging: false,
        dragType: null // 'macro' only (Custom Functions removed)
    };
    #macrosList = null;
    #listenerDisposers = [];

    /**
     * Creates DragDropManager instance
     * @param {PluginState} pluginState - Centralized state management
     * @param {MacroTreeManager} treeManager - Tree UI manager
     * @param {ContextMenuManager} contextMenuManager - Context menu manager
     */
    constructor(pluginState, treeManager, contextMenuManager) {
        this.#pluginState = pluginState;
        this.#treeManager = treeManager;
        this.#contextMenuManager = contextMenuManager;
    }

    /**
     * Initializes drag and drop functionality with event listeners
     *
     * **Idempotent:** Safe to call multiple times (guards with #initialized flag)
     *
     * @async
     * @returns {Promise<void>}
     * @throws {UIError} If drag-and-drop setup fails
     * @example
     * await dragDropManager.initialize();
     */
    async initialize() {
        if (this.#initialized) return;

        try {
            this.#setupDragListeners();
            this.#initialized = true;
        } catch (error) {
            if (window.MacroErrors) {
                const { UIError} = window.MacroErrors;
                throw new UIError('drag-drop', 'Failed to initialize drag and drop', { error: error.message });
            }
            throw error;
        }
    }

    // =============================================================================
    // PRIVATE METHODS - Event Listener Setup
    // =============================================================================

    /**
     * Sets up drag event listeners on macro tree containers
     *
     * @private
     */
    #setupDragListeners() {
        // Prefer modern slot container → legacy fallbacks
        const macrosList = document.querySelector('[data-tree-slot-container="macros"]')
            || document.getElementById('macros-children')
            || document.getElementById("menu_content_macros");

        if (macrosList) {
            this.#macrosList = macrosList;
            this.#setupMacrosDragListeners(macrosList);
        }
    }

    /**
     * Sets up all drag event listeners for macros list
     *
     * **Events Handled:**
     * - dragstart: Initialize drag operation
     * - dragover: Allow drop operation
     * - dragenter: Visual feedback on hover
     * - dragleave: Remove visual feedback
     * - dragend: Complete reordering operation
     *
     * @private
     * @param {HTMLElement} macrosList - Macros list container element
     */
    #setupMacrosDragListeners(macrosList) {
        // HTML5 Drag and Drop API event handlers
        const onDragStart = (evt) => {
            this.#handleMacrosDragStart(evt);
        };
        const onDragOver = (evt) => {
            this.#handleDragOver(evt);
        };
        const onDragEnter = (evt) => {
            this.#handleDragEnter(evt);
        };
        const onDragLeave = (evt) => {
            this.#handleDragLeave(evt);
        };
        const onDragEnd = (evt) => {
            this.#handleMacrosDragEnd(evt);
        };
        const onDrop = (evt) => {
            this.#handleDrop(evt);
        };
        window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, macrosList, 'dragstart', onDragStart);
        window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, macrosList, 'dragover', onDragOver);
        window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, macrosList, 'dragenter', onDragEnter);
        window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, macrosList, 'dragleave', onDragLeave);
        window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, macrosList, 'dragend', onDragEnd);
        window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, macrosList, 'drop', onDrop);
    }

    // =============================================================================
    // PRIVATE METHODS - Drag Event Handlers
    // =============================================================================

    /**
     * Handles dragstart event for macros
     *
     * **Actions:**
     * - Hides context menu
     * - Sets drag data and effect
     * - Updates drag state with active element
     * - Adds visual styling (.dragged class)
     * - Finds macro index by name matching
     * - Triggers click to select macro
     *
     * @private
     * @param {DragEvent} evt - HTML5 drag event
     */
    #handleMacrosDragStart(evt) {
        // Hide context menu
        if (this.#contextMenuManager) {
            this.#contextMenuManager.hide();
        }

        // Set drag data and allow move operation
        evt.dataTransfer.setData("text", evt.target.id);
        evt.dataTransfer.effectAllowed = "move";

        // Update drag state
        this.#dragState.activeElement = evt.target;
        this.#dragState.isDragging = true;
        this.#dragState.dragType = 'macro';

        // Add drag styling for visual feedback
        evt.target.classList.add('dragged');

        const itemElement = evt.target.closest ? evt.target.closest('.tree-item.tree-item-macro') : evt.target;
        const dataset = itemElement?.dataset || {};
        const rawGuid = dataset.macroGuid || null;
        const rawIndex = dataset.macroIndex !== undefined ? Number.parseInt(dataset.macroIndex, 10) : NaN;
        let resolvedIndex = this.#resolveMacroIndex(rawGuid, Number.isNaN(rawIndex) ? -1 : rawIndex);

        if (!Number.isInteger(resolvedIndex) || resolvedIndex < 0) {
            try {
                const userMacros = this.#pluginState.getUserMacros?.() || [];
                const name = itemElement?.querySelector?.('.tree-item-name')?.textContent?.trim?.();
                if (name) {
                    resolvedIndex = userMacros.findIndex(macro => macro?.name === name);
                }
            } catch (_) {}
        }

        this.#dragState.activeIndex = Number.isInteger(resolvedIndex) ? resolvedIndex : -1;
        this.#dragState.activeGuid = null;
        if (this.#dragState.activeIndex >= 0) {
            try {
                const macro = this.#pluginState.getUserMacros?.()?.[this.#dragState.activeIndex];
                if (macro?.guid) {
                    this.#dragState.activeGuid = macro.guid;
                }
            } catch (_) {}
        }
        if (!this.#dragState.activeGuid && rawGuid) {
            this.#dragState.activeGuid = rawGuid;
        }

        // Trigger click to select item
        if (evt.target.onclick) {
            evt.target.onclick();
        }
    }

    /**
     * Handles dragover event (required to allow drop)
     *
     * **IMPORTANT:** preventDefault() is required to enable drop operation
     *
     * @private
     * @param {DragEvent} evt - HTML5 drag event
     */
    #handleDragOver(evt) {
        evt.preventDefault(); // Allow drop
        evt.dataTransfer.dropEffect = "move";
    }

    /**
     * Handles dragenter event for visual feedback
     *
     * **Visual Feedback:** Adds .dragHovered class to valid drop targets
     *
     * @private
     * @param {DragEvent} evt - HTML5 drag event
     */
    #handleDragEnter(evt) {
        if (this.#isDragTarget(evt.target)) {
            evt.target.classList.add('dragHovered');
            this.#dragState.currentElement = evt.target;
            this.#dragState.nextElement = evt.target.nextElementSibling;
            this.#dragState.nextGuid = this.#dragState.nextElement?.dataset?.macroGuid || null;
        }
    }

    /**
     * Handles dragleave event to remove visual feedback
     *
     * @private
     * @param {DragEvent} evt - HTML5 drag event
     */
    #handleDragLeave(evt) {
        if (this.#isDragTarget(evt.target)) {
            evt.target.classList.remove('dragHovered');
        }
    }

    /**
     * Handles dragend event for macros (completes reordering)
     *
     * **Actions:**
     * - Removes visual styling
     * - Checks if reordering is needed (different position)
     * - Performs DOM reordering with insertBefore
     * - Updates state through #reorderMacros()
     * - Refreshes UI via MacroTreeManager
     * - Resets drag state
     *
     * @private
     * @param {DragEvent} evt - HTML5 drag event
     */
    #handleMacrosDragEnd(evt) {
        // Remove drag styling
        evt.target.classList.remove('dragged');
        this.#removeDragHoverClasses();

        // WORKAROUND: Check if reordering is needed (dropped on itself)
        if (this.#dragState.currentElement === this.#dragState.activeElement) {
            this.#resetDragState();
            return;
        }

        // If a folder-drop rename was handled, skip DOM reordering
        if (this.#dragState && this.#dragState.__renameHandled === true) {
            try {
                this.#treeManager.updateMacrosMenu();
            } catch (_) {}
            this.#resetDragState();
            return;
        }

        try {
            // Perform DOM reordering first
            const macrosList = this.#macrosList || document.querySelector('[data-tree-slot-container="macros"]') || document.getElementById('macros-children') || document.getElementById('menu_content_macros');
            if (macrosList && typeof macrosList.insertBefore === 'function') {
                macrosList.insertBefore(this.#dragState.activeElement, this.#dragState.nextElement);
            }

            // Update state to match DOM
            this.#reorderMacros();

            // Refresh UI
            this.#treeManager.updateMacrosMenu();
        } catch (error) {
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }

        this.#resetDragState();
    }

    /**
     * Handles drop event. Supports dropping a macro onto a folder header to rename as {folder}_{oldName|suffix}.
     * @private
     * @param {DragEvent} evt
     */
    async #handleDrop(evt) {
        try {
            evt.preventDefault();
        } catch (_) {}

        // Resolve potential folder drop target
        const header = evt.target?.closest?.('.agent-folder-node .tree-node-header');
        const folderNode = header ? header.closest('.agent-folder-node') : null;
        const prefix = folderNode?.dataset?.folderPrefix || null;
        if (!prefix) return; // Not a folder-target drop

        // Resolve dragged macro index
        let index = Number.isInteger(this.#dragState.activeIndex) ? this.#dragState.activeIndex : -1;
        if (index < 0 && this.#dragState.activeGuid && typeof this.#pluginState?.getMacroIndexByGuid === 'function') {
            const byGuid = this.#pluginState.getMacroIndexByGuid(this.#dragState.activeGuid);
            if (Number.isInteger(byGuid) && byGuid >= 0) index = byGuid;
        }
        if (!Number.isInteger(index) || index < 0) return;

        // Compute new name: {folder}_{suffix}
        const macros = this.#pluginState.getUserMacros?.() || [];
        const current = macros[index];
        if (!current) return;
        const oldName = String(current.name || '');
        const uPos = oldName.indexOf('_');
        const oldSuffix = uPos > 0 ? oldName.slice(uPos + 1) : oldName;
        let candidate = `${prefix}_${oldSuffix}`;

        // Ensure uniqueness among user macros
        const exists = (name) => macros.some((m, i) => i !== index && String(m?.name || '') === name);
        if (exists(candidate)) {
            let n = 2;
            while (exists(`${candidate} (${n})`)) n++;
            candidate = `${candidate} (${n})`;
        }

        // Rename via MacroManager if available (validation), otherwise update state directly
        try {
            if (window.macroManager && typeof window.macroManager.updateMacroName === 'function') {
                await window.macroManager.updateMacroName(index, candidate);
            } else {
                this.#pluginState.updateMacro(index, { name: candidate });
            }
            this.#dragState.__renameHandled = true;
        } catch (error) {
            try { window.MacroErrors?.ErrorHandler?.handleError?.(error); } catch (_) {}
        }
    }

    // =============================================================================
    // PRIVATE METHODS - State Reordering Logic
    // =============================================================================

    /**
     * Reorders macros in state to match new DOM position
     *
     * **Reordering Algorithm:**
     * 1. Find next element index in macros array
     * 2. Adjust for removal offset if dragging downward
     * 3. Remove macro from original position
     * 4. Insert macro at new position
     * 5. Update current selection to new index
     *
     * @private
     */
    #reorderMacros() {
        const userMacros = this.#pluginState.getUserMacros?.();
        if (!Array.isArray(userMacros) || !userMacros.length) return;

        const macros = [...userMacros];

        let activeIndex = this.#resolveMacroIndex(this.#dragState.activeGuid, this.#dragState.activeIndex);
        if (!Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= macros.length) return;

        let nextIndex = macros.length;
        if (this.#dragState.nextElement) {
            const dataset = this.#dragState.nextElement.dataset || {};
            const nextGuid = dataset.macroGuid || this.#dragState.nextGuid || null;
            const rawIndex = dataset.macroIndex !== undefined ? Number.parseInt(dataset.macroIndex, 10) : NaN;
            nextIndex = this.#resolveMacroIndex(nextGuid, Number.isNaN(rawIndex) ? -1 : rawIndex);
            if (!Number.isInteger(nextIndex) || nextIndex < 0) {
                const name = this.#dragState.nextElement.querySelector?.('.tree-item-name')?.textContent?.trim?.();
                if (name) {
                    nextIndex = macros.findIndex(macro => macro?.name === name);
                }
            }
        }

        if (!Number.isInteger(nextIndex) || nextIndex < 0) {
            nextIndex = macros.length;
        }

        if (activeIndex < nextIndex) {
            nextIndex--;
        }

        if (activeIndex === nextIndex) return;

        const [movedMacro] = macros.splice(activeIndex, 1);
        macros.splice(nextIndex, 0, movedMacro);

        this.#pluginState.setUserMacros(macros);
        this.#pluginState.setCurrentMacro(nextIndex);
    }

    // =============================================================================
    // PRIVATE METHODS - Utility Functions
    // =============================================================================

    /**
     * Checks if element is a valid drag target
     *
     * **Valid Classes:** macros, macrosSelected, function, functionSelected
     *
     * @private
     * @param {HTMLElement} element - Element to check
     * @returns {boolean} True if element has valid drag target class
     */
    #isDragTarget(element) {
        if (!element || !element.classList) return false;
        // Modern macro tree items
        if (element.classList.contains('tree-item') && element.classList.contains('tree-item-macro')) return true;
        // Legacy fallbacks
        return (
            element.classList.contains('macros') ||
            element.classList.contains('macrosSelected') ||
            element.classList.contains('function') ||
            element.classList.contains('functionSelected')
        );
    }

    #resolveMacroIndex(guid, fallbackIndex) {
        if (guid && typeof this.#pluginState?.getMacroIndexByGuid === 'function') {
            const resolved = this.#pluginState.getMacroIndexByGuid(guid);
            if (Number.isInteger(resolved) && resolved >= 0) {
                return resolved;
            }
        }
        if (Number.isInteger(fallbackIndex) && fallbackIndex >= 0) {
            return fallbackIndex;
        }
        return -1;
    }

    /**
     * Removes .dragHovered class from all elements
     *
     * **LEGACY COMPATIBILITY:** Supports both jQuery and vanilla JS
     *
     * @private
     */
    #removeDragHoverClasses() {
        if (typeof $ !== 'undefined') {
            // Legacy jQuery path
            $('.dragHovered').removeClass("dragHovered");
        } else {
            // Modern vanilla JS path
            const elements = document.querySelectorAll('.dragHovered');
            elements.forEach(el => el.classList.remove('dragHovered'));
        }
    }

    /**
     * Releases DOM references and event listeners so the manager can be
     * garbage-collected or re-initialized cleanly.
     * @public
     */
    dispose() {
        try { window.DOMListenerUtils?.disposeAll?.(this.#listenerDisposers) } catch (_) {}
        this.#listenerDisposers = [];
        this.#macrosList = null;
        this.#resetDragState();
        this.#initialized = false;
    }

    /**
     * Resets drag state to initial values
     *
     * @private
     */
    #resetDragState() {
        this.#dragState = {
            activeElement: null,
            currentElement: null,
            nextElement: null,
            activeIndex: 0,
            activeGuid: null,
            nextGuid: null,
            isDragging: false,
            dragType: null
        };
    }
}

// =============================================================================
// MODULE EXPORTS - Legacy and Modern Compatibility
// =============================================================================

// Legacy compatibility: Export for global access
if (typeof window !== 'undefined') {
    window.DragDropManager = DragDropManager;

    /**
     * Legacy makeDragable function for backward compatibility
     * @deprecated Use dragDropManager.initialize() instead
     */
    window.makeDragable = function() {
        if (window.dragDropManager) {
            window.dragDropManager.initialize();
        }
    };
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DragDropManager;
}

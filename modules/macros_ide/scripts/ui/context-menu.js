/**
 * ADR References:
 * - ADR-021-context-menu-manager
 *
 * @fileoverview Context menu manager for macro operations
 * @description Manages right-click context menu for macro rename, copy, delete, and autostart
 * @module ContextMenuManager
 * @version 2.3.0
 */

/**
 * Manages context menu for macro operations
 * @class ContextMenuManager
 * @description Handles context menu display, positioning, and action handlers
 */
class ContextMenuManager {
    /** @private @type {HTMLElement} Context menu DOM element */
    #element;
    /** @private @type {boolean} Visibility state */
    #visible = false;
    /** @private @type {number} Target macro index */
    #targetIndex = 0;
    /** @private @type {string|null} Target macro GUID */
    #targetGuid = null;
    /** @private @type {number} Current mode (1 = Macros) */
    #currentMode = 1;
    /** @private @type {PluginState} Plugin state instance */
    #pluginState;
    /** @private @type {MacroManager} Macro manager instance */
    #macroManager;
    /** @private @type {boolean} Initialization flag */
    #initialized = false;
    /** @private @type {Function[]} Registered listener disposers */
    #listenerDisposers = [];

    /**
     * @param {PluginState} pluginState - Plugin state manager
     * @param {MacroManager} macroManager - Macro operations manager
     */
    constructor(pluginState, macroManager) {
        this.#pluginState = pluginState;
        this.#macroManager = macroManager;
    }

    #normalizeTarget(target) {
        let guid = null;
        let index = -1;

        if (typeof target === 'string') {
            const trimmed = target.trim();
            if (trimmed) {
                guid = trimmed;
                if (typeof this.#pluginState?.getMacroIndexByGuid === 'function') {
                    const resolved = this.#pluginState.getMacroIndexByGuid(trimmed);
                    if (Number.isInteger(resolved) && resolved >= 0) {
                        index = resolved;
                    }
                }
                if (index < 0) {
                    const parsed = Number.parseInt(trimmed, 10);
                    if (Number.isInteger(parsed)) index = parsed;
                }
            }
        } else if (Number.isInteger(target)) {
            index = target;
        } else if (target && typeof target === 'object') {
            if (typeof target.guid === 'string' && target.guid.trim()) {
                guid = target.guid.trim();
            }
            if (Number.isInteger(target.index)) {
                index = target.index;
            } else if (Number.isFinite(target.index)) {
                const parsed = Number(target.index);
                if (Number.isInteger(parsed)) index = parsed;
            }
        }

        if (guid && index < 0 && typeof this.#pluginState?.getMacroIndexByGuid === 'function') {
            const resolved = this.#pluginState.getMacroIndexByGuid(guid);
            if (Number.isInteger(resolved) && resolved >= 0) {
                index = resolved;
            }
        }

        if ((!guid || !guid.trim()) && Number.isInteger(index) && index >= 0) {
            try {
                const macros = this.#pluginState?.getUserMacros?.() || [];
                const macro = macros[index];
                if (macro?.guid) {
                    guid = macro.guid;
                }
            } catch (_) {}
        }

        return {
            index: Number.isInteger(index) ? index : -1,
            guid: guid && guid.trim() ? guid.trim() : null
        };
    }

    #setTarget(target) {
        const normalized = this.#normalizeTarget(target);
        this.#targetIndex = normalized.index;
        this.#targetGuid = normalized.guid;
    }

    #resolveTargetIndex() {
        if (this.#targetGuid && typeof this.#pluginState?.getMacroIndexByGuid === 'function') {
            const resolved = this.#pluginState.getMacroIndexByGuid(this.#targetGuid);
            if (Number.isInteger(resolved) && resolved >= 0) {
                this.#targetIndex = resolved;
                return resolved;
            }
        }
        return this.#targetIndex;
    }

    #ensureTargetGuid() {
        if (this.#targetGuid && this.#targetGuid.trim()) return this.#targetGuid;
        const macros = this.#pluginState?.getUserMacros?.() || [];
        const index = this.#resolveTargetIndex();
        if (Number.isInteger(index) && index >= 0 && index < macros.length) {
            const guid = macros[index]?.guid;
            if (guid) {
                this.#targetGuid = guid;
                return guid;
            }
        }
        return null;
    }

    #getTargetMacro() {
        const macros = this.#pluginState?.getUserMacros?.();
        if (!Array.isArray(macros)) return null;
        const index = this.#resolveTargetIndex();
        if (Number.isInteger(index) && index >= 0 && index < macros.length) {
            return macros[index];
        }
        return null;
    }

    /**
     * Initializes the context menu
     * @async
     * @param {string} [menuId='context-menu-id'] - Menu element ID
     * @returns {Promise<void>}
     * @throws {UIError} When menu element not found
     */
    async initialize(menuId = 'context-menu-id') {
        if (this.#initialized) return;

        try {
            this.#element = document.getElementById(menuId);
            if (!this.#element) {
                throw new Error(`Context menu element with ID '${menuId}' not found`);
            }

            try {
                window.TestId?.setTestId?.(this.#element, 'context-menu-root');
            } catch (_) {}

            this.#setupEventListeners();
            this.#initialized = true;
        } catch (error) {
            if (window.MacroErrors) {
                const { UIError } = window.MacroErrors;
                throw new UIError('context-menu', 'Failed to initialize context menu', { error: error.message });
            }
            throw error;
        }
    }

    /**
     * Shows context menu at specified position
     * @param {number} x - X coordinate
     * @param {number} y - Y coordinate
     * @param {string|number|Object} target - Target macro identifier (guid, index, or descriptor)
     * @param {number} mode - Operation mode (1 = Macros)
     */
    show(x, y, target, mode) {
        if (!this.#element) return;

        if (mode === 1) {
            this.#setTarget(target);
        } else {
            this.#targetIndex = -1;
            this.#targetGuid = null;
        }
        try {
            const key = this.#targetGuid || (Number.isInteger(this.#targetIndex) && this.#targetIndex >= 0 ? String(this.#targetIndex) : 'none');
            window.TestId?.setTestId?.(this.#element, `context-menu-root-target-${key}`);
            this.#element.setAttribute('data-testid-state', 'open');
        } catch (_) {}
        this.#currentMode = mode;
        
        // Update menu visibility based on mode
        const hasMacroTarget = this.#updateMenuVisibility();
        
        // Update autostart button text for macros
        if (hasMacroTarget) {
            this.#updateAutostartButton();
        }

        // Position menu
        this.#element.style.left = x + "px";
        this.#element.style.top = y + "px";
        this.#element.style.opacity = 0;
        this.#element.style.display = "block";

        // Adjust position if menu goes off screen
        if (document.body.clientHeight < y + this.#element.clientHeight) {
            this.#element.style.top = (y - this.#element.clientHeight) + 'px';
        }

        this.#element.style.opacity = 1;
        this.#visible = true;
    }

    /**
     * Hides the context menu
     */
    hide() {
        if (!this.#element) return;
        
        this.#visible = false;
        this.#element.style.display = "none";
        try {
            this.#element.setAttribute('data-testid-state', 'closed');
        } catch (_) {}
    }

    /**
     * Checks if context menu is visible
     * @returns {boolean} True if visible
     */
    isVisible() {
        return this.#visible;
    }

    /**
     * Releases event listeners and DOM references.
     * @public
     */
    dispose() {
        try { window.DOMListenerUtils?.disposeAll?.(this.#listenerDisposers) } catch (_) {}
        this.#listenerDisposers = [];
        this.#element = null;
        this.#visible = false;
        this.#initialized = false;
        try {
            if (this.__usedGlobalContextMenu && typeof window !== 'undefined') {
                if (typeof window.__ContextMenuListenersRefCount !== 'number') window.__ContextMenuListenersRefCount = 0;
                window.__ContextMenuListenersRefCount = Math.max(0, window.__ContextMenuListenersRefCount - 1);
                if (window.__ContextMenuListenersRefCount === 0 && window.__ContextMenuGlobalHandlers) {
                    const h = window.__ContextMenuGlobalHandlers;
                    try { window.removeEventListener('click', h.onWindowClick) } catch (_) {}
                    try { window.removeEventListener('contextmenu', h.onContextMenuDelegate) } catch (_) {}
                    window.__ContextMenuGlobalHandlers = null;
                }
            }
        } catch (_) {}
    }

    /**
     * Handles autostart toggle for macros
     * @async
     * @returns {Promise<void>}
     */
    async handleAutostartToggle() {
        if (this.#currentMode !== 1) return;

        try {
            const index = this.#resolveTargetIndex();
            if (!Number.isInteger(index) || index < 0) return;
            await this.#macroManager.toggleMacroAutostart(index);
            this.#updateAutostartButton();
            
            // Legacy: Update menu display
            if (window.updateMacrosMenu) {
                await window.updateMacrosMenu({ skipModuleViews: true });
            }
        } catch (error) {
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    }

    /**
     * Handles macro execution
     * @async
     * @returns {Promise<void>}
     */
    async handleRun() {
        if (this.#currentMode !== 1) return;

        try {
            const index = this.#resolveTargetIndex();
            if (!Number.isInteger(index) || index < 0) return;
            await this.#macroManager.executeMacro(index);
            this.hide();
        } catch (error) {
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    }

    /**
     * Handles rename operation
     * @async
     * @returns {Promise<void>}
     */
    async handleRename() {
        try {
            // Legacy: Set current item and show rename dialog
            // Only macros supported now
            const index = this.#resolveTargetIndex();
            if (!Number.isInteger(index) || index < 0) return;
            this.#pluginState.setCurrentMacro(index);
            if (window.onItemClick) {
                const guid = this.#ensureTargetGuid();
                window.onItemClick(guid || index, true);
            }

            // Legacy: Show rename dialog
            if (window.showRename) {
                window.showRename();
            }
            
            this.hide();
        } catch (error) {
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    }

    /**
     * Handles delete operation
     * @async
     * @returns {Promise<void>}
     */
    async handleDelete() {
        try {
            // Only macros supported now
            const index = this.#resolveTargetIndex();
            if (!Number.isInteger(index) || index < 0) return;
            await this.#macroManager.deleteMacro(index);
            // Legacy: Update menu display
            if (window.updateMacrosMenu) {
                await window.updateMacrosMenu({ skipModuleViews: true });
            }
            
            this.hide();
        } catch (error) {
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    }

    /**
     * Handles copy operation
     * @async
     * @returns {Promise<void>}
     */
    async handleCopy() {
        try {
            // Only macros supported now
            const index = this.#resolveTargetIndex();
            if (!Number.isInteger(index) || index < 0) return;
            await this.#macroManager.copyMacro(index);
            // Legacy: Update menu display
            if (window.updateMacrosMenu) {
                await window.updateMacrosMenu({ skipModuleViews: true });
            }
            
            // Legacy: Focus editor
            if (window.editor) {
                window.editor.focus();
            }
            
            this.hide();
        } catch (error) {
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    }

    /**
     * Sets up event listeners for context menu
     * @private
     */
    #setupEventListeners() {
        if (typeof window === 'undefined') return;
        // Bind global listeners once across instances (ref-counted)
        this.__usedGlobalContextMenu = true;
        if (typeof window.__ContextMenuListenersRefCount !== 'number') window.__ContextMenuListenersRefCount = 0;
        if (window.__ContextMenuListenersRefCount === 0) {
            const onWindowClick = () => {
                try {
                    if (window.contextMenuManager && typeof window.contextMenuManager.isVisible === 'function') {
                        if (window.contextMenuManager.isVisible()) window.contextMenuManager.hide();
                    }
                } catch (_) {}
            };
            const onContextMenuDelegate = (e) => {
                try {
                    if (window.contextMenuManager && typeof window.contextMenuManager._handleGlobalContextMenu === 'function') {
                        return window.contextMenuManager._handleGlobalContextMenu(e);
                    }
                } catch (_) {}
            };
            try { window.addEventListener('click', onWindowClick) } catch (_) {}
            try { window.addEventListener('contextmenu', onContextMenuDelegate) } catch (_) {}
            window.__ContextMenuGlobalHandlers = { onWindowClick, onContextMenuDelegate };
        }
        window.__ContextMenuListenersRefCount += 1;

        // Local handler used by the delegate
            this._handleGlobalContextMenu = (e) => {
            const target = e.target || e.srcElement;
            const openMacroMenu = (guid, index) => {
                e.preventDefault();
                const mode = 1; // macros
                const payload = guid ? { guid, index } : index;
                this.show(e.pageX, e.pageY, payload, mode);
                if (window.onItemClick) window.onItemClick(guid || index, true);
            };

            // Allow Monaco's native context menu without interference
            try {
                const inMonaco = (node) => {
                    if (!node || !(node instanceof Element)) return false
                    // include Monaco editor roots, overlays, scrollables, inputarea, and existing menu container
                    return !!node.closest?.('.monaco-editor, .monaco-editor-overlay, .monaco-scrollable-element, textarea.inputarea, .context-view, .monaco-menu')
                }
                if (inMonaco(target)) {
                    // Do not preventDefault/stopPropagation here —
                    // let Monaco handle focus + menu entirely.
                    return
                }
            } catch (_) {}

            // Ignore right-clicks on explicit buttons within items
            if (target.closest && target.closest('.tree-item-action-btn')) return;

            // Prefer the macro item container (.tree-item.tree-item-macro) as anchor
            const item = target.closest ? target.closest('.tree-item.tree-item-macro') : null;
            if (item && !item.classList.contains('tree-item-example')) {
                const dataset = item.dataset || {};
                const guid = dataset.macroGuid || null;
                let index = null;
                if (dataset.macroIndex !== undefined) {
                    const parsedDataset = Number.parseInt(dataset.macroIndex, 10);
                    if (!Number.isNaN(parsedDataset)) index = parsedDataset;
                }
                if (index === null) {
                    const id = item.getAttribute('id') || '';
                    if (id.startsWith('macros')) {
                        const parsedId = Number.parseInt(id.slice('macros'.length), 10);
                        if (!Number.isNaN(parsedId)) index = parsedId;
                    }
                }
                if (guid || index !== null) {
                    openMacroMenu(guid, index);
                    return;
                }
            }

            const macrosContainer = document.getElementById('macros-children');
            const isInsideMacros = macrosContainer && macrosContainer.contains(target);
            if (isInsideMacros && (!target.closest || !target.closest('.tree-item.tree-item-macro'))) {
                e.preventDefault();
                this.show(e.pageX, e.pageY, -1, 0);
                return;
            }

            // Backward compatibility: legacy elements with class containing 'mac'
            const className = target && target.getAttribute ? target.getAttribute('class') : '';
            if (className && className.includes('mac')) {
                const parent = target.closest ? target.closest('[data-macro-index], [id^="macros"]') : null;
                if (parent) {
                    const guid = parent.dataset?.macroGuid || null;
                    let index = null;
                    if (parent.dataset?.macroIndex !== undefined) {
                        const parsedParent = Number.parseInt(parent.dataset.macroIndex, 10);
                        if (!Number.isNaN(parsedParent)) index = parsedParent;
                    }
                    if (index === null) {
                        const id = parent.id || '';
                        if (id.startsWith('macros')) {
                            const parsedParentId = Number.parseInt(id.slice('macros'.length), 10);
                            if (!Number.isNaN(parsedParentId)) index = parsedParentId;
                        }
                    }
                    if (guid || index !== null) {
                        openMacroMenu(guid, index);
                        return;
                    }
                }
            }

            // Prevent context menu on generic plugin chrome buttons
            if (target && target.id && (target.id.indexOf("menu_") === 0 || target.id.indexOf("button") === 0)) {
                e.preventDefault();
            }

            // Hide if no relevant target
            if (this.#visible) this.hide();
        };
    }

    /**
     * Updates menu item visibility based on current mode
     * @private
     */
    #updateMenuVisibility() {
        const buttonRun = document.getElementById('menu_run_id');
        const buttonAutoStart = document.getElementById('menu_autostart_id');
        const buttonRename = document.getElementById('menu_rename_id');
        const buttonDelete = document.getElementById('menu_delete_id');
        const buttonCopy = document.getElementById('menu_copy_id');
        const buttonCreate = document.getElementById('menu_create_macro_id');
        const buttonRefresh = document.getElementById('menu_refresh_id');
        
        const macroButtons = [buttonRun, buttonAutoStart, buttonRename, buttonDelete, buttonCopy];
        const backgroundButtons = [buttonCreate, buttonRefresh];

        const targetIndex = this.#resolveTargetIndex();
        const hasMacroTarget = this.#currentMode === 1 && Number.isInteger(targetIndex) && targetIndex >= 0;

        if (hasMacroTarget) {
            macroButtons.forEach(btn => { if (btn) btn.style.display = 'block'; });
            backgroundButtons.forEach(btn => { if (btn) btn.style.display = 'none'; });
        } else {
            macroButtons.forEach(btn => { if (btn) btn.style.display = 'none'; });
            backgroundButtons.forEach(btn => { if (btn) btn.style.display = 'block'; });
        }
        return hasMacroTarget;
    }

    /**
     * Updates autostart button text based on current state
     * @private
     */
    #updateAutostartButton() {
        const buttonAutoStart = document.getElementById('menu_autostart_id');
        if (!buttonAutoStart) return;

        const macro = this.#getTargetMacro();
        
        if (macro && window.Asc && window.Asc.plugin) {
            const isAutostart = macro.autostart;
            const text = isAutostart ? "Unmake autostart" : "Make autostart";
            buttonAutoStart.innerHTML = window.Asc.plugin.tr(text);
        }
    }

    /**
     * Handles create macro operation from empty space context menu
     * @async
     * @returns {Promise<void>}
     */
    async handleCreateMacro() {
        try {
            if (typeof window.createNewMacro === 'function') {
                await window.createNewMacro();
            } else {
                await this.#macroManager.createMacro();
                await window.macroTreeManager?.updateMacrosMenu?.({ skipModuleViews: true });
            }
        } catch (error) {
            console.error('[ContextMenu] Failed to create macro', error);
        } finally {
            this.hide();
        }
    }

    /**
     * Handles refresh operation from empty space context menu
     * @async
     * @returns {Promise<void>}
     */
    async handleRefresh() {
        try {
            if (typeof window.macroTreeManager?.updateMacrosMenu === 'function') {
                await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });
            }
        } catch (error) {
            console.error('[ContextMenu] Failed to refresh macro tree', error);
        } finally {
            this.hide();
        }
    }
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ContextMenuManager;
}

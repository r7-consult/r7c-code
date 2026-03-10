/* eslint-disable */
(function() {
'use strict';

/**
 * ADR References:
 * - ADR-018-right-activity-bar
 * - ADR-020-macro-tree-explorer
 * - ADR-037-code-graph-plugin
 * - ADR-044-activity-pane-chrome-separation
 * - ADR-068-macro-text-search-ai-tool-and-panel
 *
 * TASK-082: VSCode Side Bar Chrome & Layout
 *
 * Resizable side bar component with VSCode-like behavior.
 * METHOD 5: Hybrid Pragmatic (Risk Mitigation)
 *
 * Features:
 * - JS-driven resize with requestAnimationFrame throttle (60fps)
 * - CSS fallback if ResizeObserver not supported
 * - Monaco Editor coordination (debounced 100ms)
 * - Hybrid state management (PluginState + localStorage)
 * - Keyboard shortcuts: Ctrl+[ (shrink), Ctrl+] (expand)
 * - Graceful degradation
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/guides/coding_standards.md
 * - Pattern: VSCodeActivityBar lifecycle pattern
 *
 * @history
 * - 2025-01-18: Created by Dev-Agent - TASK-082: Initial implementation
 */

// =============================================================================
// 1. IMPORTS AND DEPENDENCIES
// =============================================================================
// No external dependencies - vanilla JS

// =============================================================================
// 2. CONSTANTS AND CONFIGURATION
// =============================================================================
const DEFAULT_WIDTH = 300;
const MIN_WIDTH = 160;
const MAX_WIDTH = 600;
const MONACO_RESIZE_DEBOUNCE = 100; // ms
const KEYBOARD_ADJUST_STEP = 50; // px
const RESIZE_HANDLE_WIDTH = 4; // px

// =============================================================================
// 3. MAIN CLASS - VSCodeSideBar
// =============================================================================

/**
 * VSCode-style Side Bar with resizable chrome
 * Implements hybrid approach with JS resize + CSS fallback
 */
class VSCodeSideBar {
    // Private fields
    #pluginState;
    #container;
    #resizeHandle;
    #contentArea;
    #width = DEFAULT_WIDTH;
    #MIN_WIDTH = MIN_WIDTH;
    #MAX_WIDTH = MAX_WIDTH;
    #isResizing = false;
    #resizeStartX = 0;
    #resizeStartWidth = 0;
    #resizeMode = 'js'; // 'js' or 'css-fallback'
    #monacoResizeTimeout = null;
    #resizeObserver = null;
    #keyboardHandler = null;
    /** @private @type {ResourceManager} TASK-069 P1-T2: Resource cleanup manager */
    #resourceManager;
    /** @private @type {boolean} Initialization guard flag */
    #initialized = false;
    #panelLayoutEnabled = false;
    #panelRegistry = new Map();
    #layoutController = null;

    /**
     * Build module context for module view interactions.
     * @private
     * @param {Object} [overrides]
     * @returns {ModuleContext|Object}
     */
    #buildModuleContext(overrides = {}) {
        try {
            if (window.ModuleContextFactory && typeof window.ModuleContextFactory.create === 'function') {
                return window.ModuleContextFactory.create({
                    pluginState: this.#pluginState,
                    ...overrides
                });
            }
        } catch (_) { /* ignore */ }
        return { pluginState: this.#pluginState, ...overrides };
    }

    /**
     * Create VSCodeSideBar instance
     * @param {Object} pluginState - PluginState instance for state management
     * @param {ResourceManager} resourceManager - TASK-069 P1-T2: Resource cleanup manager
     */
    constructor(pluginState, resourceManager) {
        if (!pluginState) {
            throw new Error('[VSCodeSideBar] pluginState is required');
        }
        this.#pluginState = pluginState;
        this.#resourceManager = resourceManager || new window.ResourceManager('VSCodeSideBar');
    }

    /**
     * Initialize the side bar component
     * @returns {Promise<void>}
     */
    async initialize() {
        if (this.#initialized) {
            window.debug?.info('VSCodeSideBar', 'initialize() skipped - already initialized');
            return;
        }
        try {
            window.debug?.info('VSCodeSideBar', 'Initializing side bar');

            this.#panelLayoutEnabled = this.#resolvePanelLayoutFlag();

            // Load saved width
            this.#loadSavedWidth();

            // Create DOM structure
            this.#createDOM();
            this.#setupExplorerPanels();

            // Setup resize functionality (with fallback detection)
            this.#setupResize();

            // Setup keyboard shortcuts
            this.#setupKeyboardShortcuts();

            // Setup event listeners for activity bar integration
            this.#setupEventListeners();

            // Apply initial width
            this.#setWidth(this.#width, false);

            window.debug?.info('VSCodeSideBar', `Initialized with width: ${this.#width}px, mode: ${this.#resizeMode}`);
            this.#initialized = true;
        } catch (error) {
            this.#initialized = false;
            window.LogService?.logError('VSCodeSidebar','[VSCodeSideBar] Initialization failed', error);
            throw error;
        }
    }

    /**
     * Cleanup and destroy the side bar
     */
    destroy() {
        try {
            // TASK-069 P1-T2: Cleanup all tracked resources (event listeners, timers) FIRST
            this.#resourceManager.cleanup();

            // Cleanup resize observer (not tracked by ResourceManager)
            if (this.#resizeObserver) {
                this.#resizeObserver.disconnect();
                this.#resizeObserver = null;
            }

            this.#initialized = false;
            window.debug?.info('VSCodeSideBar', 'Destroyed');
        } catch (error) {
            window.LogService?.logError('VSCodeSidebar','[VSCodeSideBar] Cleanup failed', error);
        }
    }

    #resolvePanelLayoutFlag() {
        try {
            if (window.featureFlagService?.isEnabled) {
                const enabled = window.featureFlagService.isEnabled('EXPLORER_VIEW_PANELS');
                if (typeof enabled === 'boolean') {
                    return enabled;
                }
            }
        } catch (error) {
            window.debug?.warn('VSCodeSideBar', 'Feature flag lookup failed for EXPLORER_VIEW_PANELS', error);
        }
        try {
            if (typeof window.ENABLE_EXPLORER_VIEW_PANELS === 'boolean') {
                return window.ENABLE_EXPLORER_VIEW_PANELS;
            }
        } catch (_) {}
        return false;
    }

    #getLayoutController() {
        if (typeof window === 'undefined') return null;
        if (this.#layoutController && typeof this.#layoutController.registerSlot === 'function') {
            return this.#layoutController;
        }
        const controller = window.explorerLayoutController;
        if (controller && typeof controller.registerSlot === 'function') {
            this.#layoutController = controller;
            return controller;
        }
        return null;
    }

    #markLegacyLayout(menuContent) {
        if (!menuContent) return;
        menuContent.dataset.layout = 'legacy';
        const unifiedTree = menuContent.querySelector('#unified-tree');
        if (unifiedTree) {
            unifiedTree.classList.remove('explorer-view-panels');
            unifiedTree.removeAttribute('data-explorer-panels');
        }
        this.#panelRegistry.clear();
        const controller = this.#getLayoutController();
        if (controller) {
            ['macros', 'examples', 'external-scripts'].forEach((slotId) => {
                try { controller.unregisterSlot(slotId); } catch (_) {}
            });
            try { controller.activateView(null, { reason: 'legacy-layout' }); } catch (_) {}
        }
    }

    #setupExplorerPanels() {
        if (typeof document === 'undefined') return;
        const menuContent = document.getElementById('menu_content');
        if (!menuContent) return;

        if (!this.#panelLayoutEnabled) {
            this.#markLegacyLayout(menuContent);
            return;
        }

        const unifiedTree = menuContent.querySelector('#unified-tree');
        if (!unifiedTree) {
            this.#markLegacyLayout(menuContent);
            return;
        }

        if (menuContent.dataset.layout === 'panels') {
            this.#indexPanels(menuContent);
            const activeView = this.#pluginState?.getState?.()?.activityBar?.activeView
                || menuContent.dataset.activeView
                || 'macros';
            this.#updateActiveViewDataset(activeView);
            return;
        }

        const descriptors = [
            { id: 'macros', slotId: 'macros', selector: '#macros-tree-node', aria: 'Macros' },
            { id: 'examples', slotId: 'examples', selector: '#examples-tree-node', aria: 'Examples' },
            { id: 'external-scripts', slotId: 'external-scripts', selector: '#external-scripts-tree-node', aria: 'External Scripts' }
        ];

        const fragment = document.createDocumentFragment();
        let panelCount = 0;

        descriptors.forEach((descriptor) => {
            const node = unifiedTree.querySelector(descriptor.selector);
            if (!node) return;
            if (node.style) {
                try { node.style.removeProperty('display'); } catch (_) {}
                try { node.style.removeProperty('flex'); } catch (_) {}
                try { node.style.removeProperty('min-height'); } catch (_) {}
                try { node.style.removeProperty('minHeight'); } catch (_) {}
            }

            const panel = document.createElement('section');
            panel.className = 'explorer-view-panel';
            panel.dataset.viewId = descriptor.id;
            panel.dataset.slotId = descriptor.slotId;
            panel.setAttribute('role', 'region');
            panel.setAttribute('aria-label', descriptor.aria);
            try {
                window.TestId?.setTestId?.(panel, `sidebar-panel-${descriptor.id}`);
            } catch (_) {}

            const body = document.createElement('div');
            body.className = 'explorer-view-panel-body';
            body.dataset.viewBody = descriptor.id;
            try {
                window.TestId?.setTestId?.(body, `sidebar-panel-body-${descriptor.id}`);
            } catch (_) {}
            body.appendChild(node);

            panel.appendChild(body);
            fragment.appendChild(panel);
            panelCount += 1;
        });

        if (!panelCount) {
            this.#markLegacyLayout(menuContent);
            return;
        }

        unifiedTree.replaceChildren(fragment);
        unifiedTree.classList.add('explorer-view-panels');
        unifiedTree.setAttribute('data-explorer-panels', 'true');

        menuContent.dataset.layout = 'panels';
        this.#indexPanels(menuContent);

        const initialView = this.#pluginState?.getState?.()?.activityBar?.activeView
            || menuContent.dataset.activeView
            || 'macros';
        this.#updateActiveViewDataset(initialView);
    }

    #indexPanels(menuContent) {
        this.#panelRegistry.clear();
        if (!menuContent) return;
        const panels = menuContent.querySelectorAll('.explorer-view-panel[data-view-id]');
        const controller = this.#getLayoutController();
        panels.forEach((panel) => {
            if (!panel) return;
            const id = panel.dataset.viewId;
            if (!id) return;
            this.#panelRegistry.set(id, panel);

            if (!controller || typeof controller.registerSlot !== 'function') return;

            const panelBody = panel.querySelector('.explorer-view-panel-body') || panel;
            const rootNode = panelBody.querySelector(`[data-tree-slot="${id}"]`) || panelBody.querySelector('[data-tree-slot]') || panelBody.firstElementChild || null;
            let containerNode = panelBody.querySelector(`[data-tree-slot-container="${id}"]`) || null;
            if (!containerNode && rootNode) {
                containerNode = rootNode.querySelector(`[data-tree-slot-container="${id}"]`)
                    || rootNode.querySelector('[data-tree-slot-container]')
                    || rootNode.querySelector('.tree-node-children');
            }
            controller.registerSlot({
                id,
                viewId: id,
                panel,
                panelBody,
                root: rootNode,
                container: containerNode,
                visible: true,
                flex: '1 1 0',
                layoutProfile: 'tree-view',
                meta: Object.assign({}, { layoutProfile: 'tree-view' })
            });
            try {
                controller.requestLayout(id, {
                    reason: 'sidebar:index-panels',
                    hasPanel: !!panel,
                    hasContainer: !!containerNode
                });
            } catch (_) {}
        });
    }

    #updateActivePanelsLegacy(viewId) {
        if (typeof document === 'undefined') return;
        const menuContent = document.getElementById('menu_content');
        if (!menuContent || menuContent.dataset.layout !== 'panels') return;
        if (!this.#panelRegistry.size) {
            this.#indexPanels(menuContent);
        }
        let activeId = null;
        if (viewId && this.#panelRegistry.has(viewId)) {
            activeId = viewId;
        } else if (viewId && typeof ActivitySidebarRegistry?.resolve === 'function') {
            try {
                const meta = ActivitySidebarRegistry.resolve(viewId);
                const targetId = meta?.sideBarId || meta?.treeSlot || viewId;
                if (targetId && this.#panelRegistry.has(targetId)) {
                    activeId = targetId;
                }
            } catch (_) {}
        }
        this.#panelRegistry.forEach((panel, id) => {
            if (!panel) return;
            if (id === activeId) {
                panel.dataset.active = 'true';
                panel.removeAttribute('aria-hidden');
            } else {
                delete panel.dataset.active;
                panel.setAttribute('aria-hidden', 'true');
            }
        });
    }

    #updateActiveViewDataset(viewId) {
        if (typeof document === 'undefined') return;
        const menuContent = document.getElementById('menu_content');
        if (!menuContent) return;
        if (viewId) {
            menuContent.dataset.activeView = viewId;
        } else {
            delete menuContent.dataset.activeView;
        }
        if (this.#panelLayoutEnabled && menuContent.dataset.layout === 'panels') {
            const controller = this.#getLayoutController();
            if (controller && typeof controller.activateView === 'function') {
                controller.activateView(viewId, { reason: 'sidebar:update-active-view' });
            } else {
                this.#updateActivePanelsLegacy(viewId);
            }
        }
    }

    // ==========================================================================
    // PRIVATE METHODS - DOM Creation
    // ==========================================================================

    /**
     * Create DOM structure for side bar
     * @private
     */
    #createDOM() {
        // If a sidebar already exists in the DOM (index.html), reuse it to avoid duplication
        const existingSidebar = document.getElementById('vscode-sidebar');

        if (existingSidebar) {
            this.#container = existingSidebar;
            // Prefer existing content area if present
            this.#contentArea = existingSidebar.querySelector('.vscode-sidebar-content');
            if (!this.#contentArea) {
                // Create content area and move the current tree into it
                this.#contentArea = document.createElement('div');
                this.#contentArea.className = 'vscode-sidebar-content';
                const commonMenu = existingSidebar.querySelector('.common_menu') || document.getElementById('menu_content');
                if (commonMenu) {
                    this.#contentArea.appendChild(commonMenu);
                }
                existingSidebar.appendChild(this.#contentArea);
            }

            // Use existing resize handle if present; otherwise create one
            this.#resizeHandle = existingSidebar.querySelector('.vscode-sidebar-resize-handle');
            if (!this.#resizeHandle) {
                this.#resizeHandle = this.#createResizeHandle();
                existingSidebar.appendChild(this.#resizeHandle);
            }

            // If an external splitter is used, hide the internal handle to prevent double borders
            if (document.getElementById('resizable-splitter')) {
                this.#resizeHandle.style.display = 'none';
            }

            window.debug?.info('VSCodeSideBar', 'Reused existing DOM structure');
            return;
        }

        // Legacy mode: build the sidebar around existing #menu_content
        const menuContent = document.getElementById('menu_content');
        if (!menuContent) {
            throw new Error('[VSCodeSideBar] #menu_content not found in DOM');
        }

        // Create sidebar container
        this.#container = document.createElement('div');
        this.#container.id = 'vscode-sidebar';
        this.#container.className = 'vscode-sidebar';
        this.#container.setAttribute('role', 'complementary');
        this.#container.setAttribute('aria-label', 'Side Bar');

        // Create content area
        this.#contentArea = document.createElement('div');
        this.#contentArea.className = 'vscode-sidebar-content';

        // Move existing menu content into content area
        this.#contentArea.appendChild(menuContent);

        // Create resize handle (may be hidden later if external splitter exists)
        this.#resizeHandle = this.#createResizeHandle();

        // Assemble structure
        this.#container.appendChild(this.#contentArea);
        this.#container.appendChild(this.#resizeHandle);

        // Insert sidebar before editor container (fallback to body)
        const editorContainer = document.querySelector('.editor-container');
        if (editorContainer && editorContainer.parentNode) {
            editorContainer.parentNode.insertBefore(this.#container, editorContainer);
        } else {
            document.body.appendChild(this.#container);
        }

        // Hide handle if external splitter is present
        if (document.getElementById('resizable-splitter')) {
            this.#resizeHandle.style.display = 'none';
        }

        window.debug?.info('VSCodeSideBar', 'DOM structure created');
    }

    /**
     * Create resize handle element
     * @private
     * @returns {HTMLElement}
     */
    #createResizeHandle() {
        const handle = document.createElement('div');
        handle.className = 'vscode-sidebar-resize-handle';
        handle.setAttribute('role', 'separator');
        handle.setAttribute('aria-label', 'Resize side bar');
        handle.setAttribute('aria-valuenow', this.#width);
        handle.setAttribute('aria-valuemin', this.#MIN_WIDTH);
        handle.setAttribute('aria-valuemax', this.#MAX_WIDTH);
        handle.setAttribute('aria-orientation', 'vertical');

        // Mouse event handlers
        // TASK-069 P1-T2: Use ResourceManager.registerEventListener for automatic cleanup
        this.#resourceManager.registerEventListener(handle, 'mousedown', (e) => this.#onResizeStart(e));

        return handle;
    }

    // ==========================================================================
    // PRIVATE METHODS - Resize Functionality
    // ==========================================================================

    /**
     * Setup resize functionality with fallback detection
     * @private
     */
    #setupResize() {
        // Check if ResizeObserver is supported
        if (!window.ResizeObserver) {
            window.debug?.warn('VSCodeSideBar', 'ResizeObserver not supported, using CSS fallback');
            this.#enableCSSFallback();
            return;
        }

        try {
            // Try to create ResizeObserver for CSS fallback mode detection
            this.#resizeObserver = new ResizeObserver((entries) => {
                if (this.#resizeMode === 'css-fallback' && entries.length > 0) {
                    const newWidth = entries[0].contentRect.width;
                    this.#width = Math.max(this.#MIN_WIDTH, Math.min(this.#MAX_WIDTH, newWidth));
                    this.#coordinateMonacoResize();
                    this.#saveWidth();
                }
            });

            // Observe container for CSS resize
            this.#resizeObserver.observe(this.#container);

            window.debug?.info('VSCodeSideBar', 'JS resize mode enabled with ResizeObserver fallback');
        } catch (error) {
            window.LogService?.logError('VSCodeSidebar','[VSCodeSideBar] ResizeObserver setup failed, falling back to CSS', error);
            this.#enableCSSFallback();
        }
    }

    /**
     * Enable CSS fallback resize mode
     * @private
     */
    #enableCSSFallback() {
        this.#resizeMode = 'css-fallback';
        this.#container.classList.add('css-fallback-mode');
        this.#container.style.resize = 'horizontal';
        this.#container.style.overflow = 'auto';
        this.#resizeHandle.style.display = 'none'; // Hide custom handle in CSS mode
        window.debug?.info('VSCodeSideBar', 'CSS fallback mode enabled');
    }

    /**
     * Handle resize start (mousedown on handle)
     * @private
     * @param {MouseEvent} event
     */
    #onResizeStart(event) {
        if (this.#resizeMode === 'css-fallback') return;

        event.preventDefault();
        this.#isResizing = true;
        this.#resizeStartX = event.clientX;
        this.#resizeStartWidth = this.#width;

        // Add global listeners for drag
        // TASK-069 P1-T2: Use ResourceManager.registerEventListener for automatic cleanup
        this.#resourceManager.registerEventListener(document, 'mousemove', this.#onResizeMove);
        this.#resourceManager.registerEventListener(document, 'mouseup', this.#onResizeEnd);

        // Visual feedback
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        window.debug?.info('VSCodeSideBar', 'Resize started');
    }

    /**
     * Handle resize move (mousemove during drag)
     * @private
     */
    #onResizeMove = (event) => {
        if (!this.#isResizing || this.#resizeMode === 'css-fallback') return;

        // requestAnimationFrame throttle for 60fps
        requestAnimationFrame(() => {
            const delta = event.clientX - this.#resizeStartX;
            const newWidth = Math.max(
                this.#MIN_WIDTH,
                Math.min(this.#MAX_WIDTH, this.#resizeStartWidth + delta)
            );

            this.#setWidth(newWidth, false); // false = don't update Monaco yet
        });
    };

    /**
     * Handle resize end (mouseup after drag)
     * @private
     */
    #onResizeEnd = (event) => {
        if (!this.#isResizing || this.#resizeMode === 'css-fallback') return;

        this.#isResizing = false;

        // Remove global listeners
        document.removeEventListener('mousemove', this.#onResizeMove);
        document.removeEventListener('mouseup', this.#onResizeEnd);

        // Reset cursor
        document.body.style.cursor = '';
        document.body.style.userSelect = '';

        // Final width update with Monaco coordination
        this.#setWidth(this.#width, true); // true = update Monaco (debounced)
        this.#saveWidth();

        window.debug?.info('VSCodeSideBar', `Resize ended, final width: ${this.#width}px`);
    };

    /**
     * Set sidebar width
     * @private
     * @param {number} width - New width in pixels
     * @param {boolean} updateMonaco - Whether to trigger Monaco resize
     */
    #setWidth(width, updateMonaco) {
        this.#width = Math.max(this.#MIN_WIDTH, Math.min(this.#MAX_WIDTH, width));
        this.#container.style.width = `${this.#width}px`;

        // Update ARIA
        if (this.#resizeHandle) {
            this.#resizeHandle.setAttribute('aria-valuenow', this.#width);
        }

        if (updateMonaco) {
            this.#coordinateMonacoResize();
        }
    }

    /**
     * Coordinate Monaco Editor resize (debounced)
     * @private
     */
    #coordinateMonacoResize() {
        // Debounce Monaco layout updates (100ms)
        clearTimeout(this.#monacoResizeTimeout);
        // TASK-069 P1-T2: Use ResourceManager.wrapTimer for automatic cleanup
        this.#monacoResizeTimeout = this.#resourceManager.wrapTimer(() => {
            try {
                if (window.editor && typeof window.editor.layout === 'function') {
                    window.editor.layout();
                    window.debug?.info('VSCodeSideBar', 'Monaco Editor layout updated');
                }
            } catch (error) {
                window.LogService?.logWarning('VSCodeSidebar','[VSCodeSideBar] Monaco resize failed (non-critical)', error);
                // Graceful degradation - editor still works, just layout may be off
            }
        }, MONACO_RESIZE_DEBOUNCE, false); // false = setTimeout
    }

    // ==========================================================================
    // PRIVATE METHODS - State Management
    // ==========================================================================

    /**
     * Load saved width from PluginState or localStorage
     * @private
     */
    #loadSavedWidth() {
        try {
            const state = this.#pluginState.getState();

            // Try PluginState first
            if (state.sideBar && typeof state.sideBar.width === 'number') {
                this.#width = state.sideBar.width;
                window.debug?.info('VSCodeSideBar', `Loaded width from PluginState: ${this.#width}px`);
                return;
            }

            // Fallback to localStorage
            const saved = localStorage.getItem('vscode-sidebar-width');
            if (saved) {
                const width = parseInt(saved, 10);
                if (!isNaN(width) && width >= this.#MIN_WIDTH && width <= this.#MAX_WIDTH) {
                    this.#width = width;
                    window.debug?.info('VSCodeSideBar', `Loaded width from localStorage: ${this.#width}px`);
                    return;
                }
            }

            // Use default
            this.#width = DEFAULT_WIDTH;
            window.debug?.info('VSCodeSideBar', `Using default width: ${this.#width}px`);
        } catch (error) {
            window.LogService?.logWarning('VSCodeSidebar','[VSCodeSideBar] Failed to load saved width, using default', error);
            this.#width = DEFAULT_WIDTH;
        }
    }

    /**
     * Save width to PluginState and localStorage
     * @private
     */
    #saveWidth() {
        try {
            // Save to PluginState
            const currentState = this.#pluginState.getState();
            this.#pluginState.updateState({
                sideBar: {
                    ...currentState.sideBar,
                    width: this.#width
                }
            });

            // Save to localStorage with error handling
            try {
                localStorage.setItem('vscode-sidebar-width', this.#width.toString());
                window.debug?.info('VSCodeSideBar', `Width saved: ${this.#width}px`);
            } catch (storageError) {
                if (storageError.name === 'QuotaExceededError') {
                    window.LogService?.logWarning('VSCodeSidebar','[VSCodeSideBar] localStorage quota exceeded, width not persisted to localStorage');
                } else {
                    window.LogService?.logError('VSCodeSidebar','[VSCodeSideBar] localStorage save failed', storageError);
                }
                // Continue - PluginState save succeeded
            }
        } catch (error) {
            window.LogService?.logError('VSCodeSidebar','[VSCodeSideBar] Failed to save width', error);
        }
    }

    // ==========================================================================
    // PRIVATE METHODS - Keyboard Shortcuts
    // ==========================================================================

    /**
     * Setup keyboard shortcuts (Ctrl+[ / Ctrl+])
     * @private
     */
    #setupKeyboardShortcuts() {
        this.#keyboardHandler = (event) => {
            // Ctrl+[ = shrink
            if (event.ctrlKey && event.key === '[') {
                event.preventDefault();
                this.#adjustWidth(-KEYBOARD_ADJUST_STEP);
                window.debug?.info('VSCodeSideBar', `Shrink by ${KEYBOARD_ADJUST_STEP}px via Ctrl+[`);
            }
            // Ctrl+] = expand
            else if (event.ctrlKey && event.key === ']') {
                event.preventDefault();
                this.#adjustWidth(+KEYBOARD_ADJUST_STEP);
                window.debug?.info('VSCodeSideBar', `Expand by ${KEYBOARD_ADJUST_STEP}px via Ctrl+]`);
            }
        };

        // TASK-069 P1-T2: Use ResourceManager.registerEventListener for automatic cleanup
        this.#resourceManager.registerEventListener(document, 'keydown', this.#keyboardHandler);
        window.debug?.info('VSCodeSideBar', 'Keyboard shortcuts enabled (Ctrl+[ / Ctrl+])');
    }

    /**
     * Adjust width by delta
     * @private
     * @param {number} delta - Width change in pixels (can be negative)
     */
    #adjustWidth(delta) {
        const newWidth = Math.max(
            this.#MIN_WIDTH,
            Math.min(this.#MAX_WIDTH, this.#width + delta)
        );

        if (newWidth !== this.#width) {
            this.#setWidth(newWidth, true); // Update with Monaco coordination
            this.#saveWidth();
        }
    }

    // ==========================================================================
    // PRIVATE METHODS - Event Listeners
    // ==========================================================================

    /**
     * Setup event listeners for activity bar integration
     * @private
     */
    #setupEventListeners() {
        // TASK-069 P1-T2: Use ResourceManager.registerEventListener for automatic cleanup
        this.#resourceManager.registerEventListener(window, 'activity-sidebar:view-toggle', this.#handleViewToggle);
        // Rerender hook from modules / data changes
        this.#resourceManager.registerEventListener(window, 'activity-sidebar:request-view', (e) => {
            try {
                const requested = e && e.detail && e.detail.viewId;
                const activeView = this.#pluginState?.getState?.()?.activityBar?.activeView || null;
                const target = requested || activeView;
                if (target) this.#showPanel(target);
            } catch(_) {}
        });
        // Lightweight rerender trigger used by lazy-loaded sections (e.g. Examples)
        this.#resourceManager.registerEventListener(window, 'sidebar:request-rerender', (e) => {
            try {
                const requestedView = e && e.detail && e.detail.viewId;
                const activeView = this.#pluginState?.getState?.()?.activityBar?.activeView || null;
                const targetView = requestedView || activeView;
                if (!targetView) return;

                const moduleView = window.ModuleViews && window.ModuleViews[targetView];
                if (!moduleView || typeof moduleView.update !== 'function') return;

                const context = this.#buildModuleContext();
                const argCount = moduleView.update.length || 0;

                if (argCount >= 2) {
                    moduleView.update(this.#contentArea, context);
                } else if (argCount === 1) {
                    moduleView.update(context);
                } else {
                    moduleView.update();
                }
            } catch (error) {
                window.debug?.warn('VSCodeSideBar', 'Failed to rerender module view', error);
            }
        });
        window.debug?.info('VSCodeSideBar', 'Event listeners setup complete');
    }

    /**
     * Handle view toggle events from activity bar
     * @private
     */
    #handleViewToggle = (event) => {
        try {
            const { viewId, sideBarId, isActive } = event.detail;
            const targetId = sideBarId || viewId;

            if (isActive) {
                this.#showPanel(targetId);
            } else {
                this.#hidePanel();
            }
        } catch (error) {
            window.LogService?.logError('VSCodeSidebar','[VSCodeSideBar] Failed to handle view toggle', error);
        }
    };

    /**
     * Show panel for specific view
     * @private
     * @param {string} viewId - View identifier
     */
    #showPanel(viewId) {
        this.#container.style.display = 'flex';
        try {
            // Attempt module view mount (graceful no-op if not present)
            try {
                const context = this.#buildModuleContext();
                // Unmount any other module views before mounting the new one
                try {
                    if (window.ModuleViews) {
                        Object.keys(window.ModuleViews).forEach((k)=>{
                            if (k !== viewId) {
                                const u = window.ModuleViews[k] && window.ModuleViews[k].unmount;
                                if (typeof u === 'function') u(this.#contentArea, context);
                            }
                        });
                    }
                } catch(_) {}
                const mount = window.ModuleViews && window.ModuleViews[viewId] && window.ModuleViews[viewId].mount;
                if (typeof mount === 'function') {
                    mount(this.#contentArea, context);
                }
            } catch(_) {}
            // Top-level section nodes
            const macrosContainer = document.querySelector('.common_menu');
            const menuContent = document.getElementById('menu_content');
            const macros = document.getElementById('macros-tree-node');
            const examples = document.getElementById('examples-tree-node');
            const external = document.getElementById('external-scripts-tree-node');
            const filterRow = document.querySelector('.tree-pane-filter');
            const searchRoot = document.getElementById('global-search-root');
            const baseMeta = typeof ActivitySidebarRegistry?.resolve === 'function'
                ? ActivitySidebarRegistry.resolve(viewId)
                : null;
            const panelId = baseMeta?.sideBarId || baseMeta?.treeSlot || viewId;

            const showSearch = (panelId === 'search');
            const showFilter = panelId === 'macros' || panelId === 'external-scripts' || panelId === 'examples';

            if (menuContent) {
                this.#updateActiveViewDataset(viewId);
            }

            if (macrosContainer) {
                macrosContainer.style.display = showSearch ? 'none' : '';
            }
            if (searchRoot) {
                searchRoot.style.display = showSearch ? 'flex' : 'none';
            }

            const usingPanels = this.#panelLayoutEnabled && menuContent && menuContent.dataset.layout === 'panels';

            if (!usingPanels) {
                if (macros) macros.style.display = (panelId === 'macros') ? 'block' : 'none';
                if (examples) examples.style.display = (panelId === 'examples') ? 'block' : 'none';
                if (external) external.style.display = (panelId === 'external-scripts') ? '' : 'none';
            } else {
                ['macros-tree-node', 'examples-tree-node', 'external-scripts-tree-node'].forEach((id) => {
                    const node = document.getElementById(id);
                    if (node && node.style) {
                        node.style.display = 'flex';
                        node.style.flex = '1 1 0';
                        node.style.minHeight = '0';
                    }
                });

        const normalizeSlotContainers = (root) => {
            if (!root) return;
            const containers = root.querySelectorAll('[data-tree-slot-container]');
            containers.forEach((container) => {
                container.style.display = 'flex';
                container.style.flex = '1 1 0';
                container.style.minHeight = '0';
                container.style.width = '100%';
                container.style.overflowY = container.style.overflowY || 'auto';
            });

            const slotBodies = root.querySelectorAll('.explorer-view-panel-body');
            slotBodies.forEach((body) => {
                body.style.display = 'flex';
                body.style.flex = '1 1 0';
                body.style.minHeight = '0';
                body.style.width = '100%';
            });
        };

        normalizeSlotContainers(menuContent);

        ['macros-tree-node', 'examples-tree-node', 'external-scripts-tree-node'].forEach((id) => {
            const node = document.getElementById(id);
            if (!node) return;
            const container = node.querySelector('[data-tree-slot-container]');
            if (container) {
                container.style.display = 'flex';
                container.style.flex = '1 1 0';
                container.style.minHeight = '0';
                container.style.width = '100%';
            }
        });
            }

            if (filterRow) {
                filterRow.style.display = showFilter ? '' : 'none';
            }

        } catch (e) {
            window.LogService?.logWarning('VSCodeSidebar','[VSCodeSideBar] Failed to toggle sections for view:', viewId, e?.message || e);
        }
        window.debug?.info('VSCodeSideBar', `Panel shown: ${viewId}`);
    }

    /**
     * Hide panel
     * @private
     */
    #hidePanel() {
        this.#container.style.display = 'none';
        this.#updateActiveViewDataset(null);
        window.debug?.info('VSCodeSideBar', 'Panel hidden');
    }

    // ==========================================================================
    // PUBLIC API
    // ==========================================================================

    /**
     * Get current width
     * @returns {number} Current width in pixels
     */
    getWidth() {
        return this.#width;
    }

    /**
     * Get resize mode
     * @returns {string} 'js' or 'css-fallback'
     */
    getResizeMode() {
        return this.#resizeMode;
    }
}

// =============================================================================
// 7. INITIALIZATION AND STARTUP
// =============================================================================

// Export to window for global access
if (typeof window !== 'undefined') {
    window.VSCodeSideBar = VSCodeSideBar;
}

})();

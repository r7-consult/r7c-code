/**
 * @fileoverview Macro tree UI manager with hierarchical organization and drag-and-drop
 * @description Manages macro tree display, selection, and interactions using inline onclick pattern
 * @module MacroTreeManager
 * @version 2.3.0
 *
 * ADR References:
 * - ADR-020-macro-tree-explorer
 * - ADR-045-macro-identifiers-and-sorted-views
 * - ADR-050-macros-explorer-prefix-folders
 */

/**
 * Manages macro tree UI with hierarchical organization
 * @class MacroTreeManager
 * @description Handles tree view rendering, macro selection, and inline event handlers for button persistence
 */
function logWithTimestamp(...args) {
    // TASK-118: Disabled to prevent log spam
    // Only log if window.DEBUG_MACROTREE flag is set
    if (typeof window !== 'undefined' && window.DEBUG_MACROTREE) {
        try {
            const ts = new Date().toISOString();
            console.log(ts, ...args);
        } catch (_) {
            console.log(...args);
        }
    }
}

class MacroTreeManager {
    /** @private @type {PluginState} Plugin state instance */
    #pluginState;
    /** @private @type {MacroManager} Macro manager instance */
    #macroManager;
    /** @private @type {Object} PerfectScrollbar instances */
    #scrollInstances = {};
    /** @private @type {boolean} Initialization flag */
    #initialized = false;
    /** @private @type {Fuse|null} Fuse.js instance for fuzzy search (TASK-075 Step 3) */
    #fuseInstance = null;
    /** @private */
    #eventBus = null;
    /** @private @type {Array<{unsubscribe:Function}>} */
    #eventSubscriptions = [];
    /** @private */
    #treeRegistry = null;
    /** @private */
    #treeRegistryDisposer = null;
    /** @private */
    #slotDomRefs = null;
    /** @private */
    #externalLibMenuBound = false;
    /** @private */
    #macroExplorerMenuBound = false;
    /** @private */
    #examplesMenuBound = false;
    /** @private */
    #perfectScrollbarConfig = null;
    /** @private */
    #forceNativeExplorerScrollbars = null;
    /** @private */
    #nativeScrollbarKeys = new Set(['macros', 'examples', 'externalScripts']);
    /** @private */
    #nativeWheelHandlers = new WeakMap();
    /** @private */
    #wheelDiagnostics = new WeakMap();
    /** @private */
    #globalWheelListener = null;
    /** @private */
    #windowResizeListener = null;
    /** @private */
    #treeActionKeydownListener = null;
    /** @private */
    #keyboardNavigationItemKeydownListener = null;
    /** @private */
    #keyboardNavigationDocumentKeydownListener = null;
    /** @private */
    /** @private @type {string[]} Tracks current render order of user macro GUIDs */
    #macroDisplayOrder = [];
    /** @private @type {string|null} Signature of last macros render to allow no-op when unchanged */
    #lastMacrosRenderSignature = null;
    /** @private */
    #scrollMenuUpdateScheduled = false;
    /** @private */
    #scrollElementCache = new Map();

    /**
     * @param {PluginState} pluginState - Plugin state manager
     * @param {MacroManager} macroManager - Macro operations manager
     */
    constructor(pluginState, macroManager) {
        this.#pluginState = pluginState;
        this.#macroManager = macroManager;
        this.#eventBus = this.#resolveEventBus();
        this.#treeRegistry = this.#resolveTreeRegistry();

        if (this.#treeRegistry && typeof this.#treeRegistry.register === 'function') {
            try {
                this.#treeRegistryDisposer = this.#treeRegistry.register({
                    id: 'macros',
                    priority: 120,
                    requiresData: false,
                    // Visible for both main Explorer (macros) and Work Macros views
                    activateOnView: ['macros', 'work-macros'],
                    getPresence: (context = {}) => {
                        try {
                            const source = context.pluginState || this.#pluginState;
                            if (source && typeof source.getUserMacros === 'function') {
                                const macros = source.getUserMacros();
                                if (Array.isArray(macros) && macros.length > 0) {
                                    return { hasContent: true };
                                }
                            }
                        } catch (_) {}
                        return { hasContent: true };
                    },
                    factory: () => this.#createTreeContract()
                });
                try {
                    window.treeHostManager?.updateSlot?.('macros', { pluginState: this.#pluginState });
                } catch (_) {}
            } catch (error) {
                console.error('[MacroTreeManager] Failed to register tree contract:', error);
            }
        }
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

    #resolveTreeRegistry() {
        const root = typeof window !== 'undefined'
            ? window
            : (typeof globalThis !== 'undefined'
                ? globalThis
                : (typeof self !== 'undefined' ? self : null));
        if (!root) return null;
        if (root.resolveSharedTreeRegistry) return root.resolveSharedTreeRegistry();
        if (root.treeRegistry) return root.treeRegistry;
        return null;
    }

    #resolveForceNativeExplorerScrollbars() {
        if (this.#forceNativeExplorerScrollbars !== null) {
            return this.#forceNativeExplorerScrollbars;
        }

        let preference;
        try {
            if (typeof window !== 'undefined' && 'forceNativeExplorerScrollbars' in window) {
                preference = !!window.forceNativeExplorerScrollbars;
            } else {
                const state = window?.SettingsStore?.getState?.();
                preference = state?.ui?.nativeExplorerScrollbars;
            }
        } catch (_) {}

        if (typeof preference === 'boolean') {
            this.#forceNativeExplorerScrollbars = preference;
        } else {
            this.#forceNativeExplorerScrollbars = true;
        }
        return this.#forceNativeExplorerScrollbars;
    }

    #shouldForceNativeScrollbar(key) {
        if (!key) return false;
        const resolved = this.#resolveForceNativeExplorerScrollbars();
        return !!resolved && this.#nativeScrollbarKeys.has(key);
    }

    #createTreeContract() {
        return {
            mount: (domRefs) => {
                this.#slotDomRefs = domRefs || null;
                this.#resolveSlotDomRefs({ forceRefresh: true });
                try {
                    this.updateMacrosMenu();
                } catch (error) {
                    console.error('[MacroTreeManager] Slot mount refresh failed', error);
                }
            },
            update: () => {
                try {
                    this.updateMacrosMenu({ skipModuleViews: true });
                } catch (error) {
                    console.error('[MacroTreeManager] Slot update failed', error);
                }
            },
            unmount: () => {
                this.#slotDomRefs = null;
            }
        };
    }

    #resolveSlotDomRefs(options = {}) {
        const { forceRefresh = false } = options || {};
        const hasConnectedDom = this.#slotDomRefs?.container && this.#slotDomRefs.container.isConnected;
        if (!forceRefresh && hasConnectedDom) return this.#slotDomRefs;

        const resolver = typeof window !== 'undefined' ? window : null;
        const sharedEntry = resolver?.resolveExplorerSlot?.('macros') || null;
        if (sharedEntry?.domRefs) {
            const domRefs = sharedEntry.domRefs;
            const { container, root } = domRefs;
            const containerConnected = !!container && container.isConnected;
            const rootConnected = !!root && root.isConnected;
            if (containerConnected || rootConnected) {
                this.#slotDomRefs = domRefs;
                return this.#slotDomRefs;
            }
            logWithTimestamp('[MacroTreeManager] shared slot refs disconnected - falling back', {
                containerConnected,
                rootConnected,
                hasContainer: !!container,
                hasRoot: !!root
            });
            this.#slotDomRefs = null;
            try {
                resolver?.unregisterExplorerSlot?.('macros', domRefs);
            } catch (_) {}
        }

        if (forceRefresh && this.#slotDomRefs) return this.#slotDomRefs;

        const rootNode = document.getElementById('macros-tree-node');
        const containerNode = rootNode?.querySelector('[data-tree-slot-container="macros"]') || document.getElementById('macros-children');
        const headerNode = rootNode?.querySelector('.tree-node-header') || null;
        const countNode = rootNode?.querySelector('[data-tree-slot-count="macros"]') || document.getElementById('macros-count');

        if (containerNode || headerNode || countNode) {
            this.#slotDomRefs = {
                root: rootNode || null,
                container: containerNode || null,
                header: headerNode || null,
                count: countNode || null
            };
            return this.#slotDomRefs;
        }

        return this.#slotDomRefs || null;
    }

    /**
     * Build ModuleContext for module view interactions.
     * @private
     * @param {Object} [overrides]
     * @returns {ModuleContext|Object}
     */
    #buildModuleContext(overrides = {}) {
        try {
            if (window.ModuleContextFactory && typeof window.ModuleContextFactory.create === 'function') {
                return window.ModuleContextFactory.create({
                    pluginState: this.#pluginState,
                    macroManager: this.#macroManager,
                    ...overrides
                });
            }
        } catch (_) { /* no-op */ }
        return { pluginState: this.#pluginState, macroManager: this.#macroManager, ...overrides };
    }

    #ensureLegacySidebarVisible() {
        try {
            const menuContent = document.getElementById('menu_content');
            const usingPanels = !!menuContent && menuContent.dataset && menuContent.dataset.layout === 'panels';
            const toggleTreePane = window.toggleTreePane;
            if (usingPanels && !window.__MacroTreeGuardReported) {
                try {
                    const tgt = window || globalThis;
                    tgt.__ExplorerSlotMetrics = tgt.__ExplorerSlotMetrics || { events: [] };
                    const evts = tgt.__ExplorerSlotMetrics.events;
                    evts.push({
                        eventType: 'guard:skip-inline-style',
                        source: 'macro-tree.ensureLegacySidebarVisible',
                        mode: 'panels',
                        timestamp: new Date().toISOString()
                    });
                    if (evts.length > 200) evts.shift();
                } catch (_) {}
                window.__MacroTreeGuardReported = true;
            }
            const uiState = window.UIGlobalState;
            if (typeof toggleTreePane === 'function' && uiState && uiState.isTreePaneHidden === true) {
                try {
                    toggleTreePane.call(window, true, { preserveView: true });
                    logWithTimestamp('[MacroTreeManager] Restored tree pane via toggleTreePane');
                } catch (error) {
                    console.warn('[MacroTreeManager] toggleTreePane restore failed', error);
                }
            }

            const sidebar = document.getElementById('vscode-sidebar');
            if (sidebar) {
                const sidebarDisplay = window.getComputedStyle(sidebar).display;
                if (sidebarDisplay === 'none') {
                    sidebar.style.display = 'flex';
                    sidebar.style.flex = '0 0 auto';
                    logWithTimestamp('[MacroTreeManager] Sidebar forced visible for legacy macros');
                }
                sidebar.style.minWidth = sidebar.style.minWidth || '160px';
            }

            const menu = sidebar?.querySelector?.('.common_menu') || document.querySelector('.common_menu');
            if (menu) {
                const menuDisplay = window.getComputedStyle(menu).display;
                if (menuDisplay === 'none') {
                    menu.style.display = 'flex';
                    logWithTimestamp('[MacroTreeManager] Legacy menu display restored');
                }
                if (!usingPanels) {
                    menu.style.flex = '1 1 auto';
                    menu.style.minHeight = '0';
                    menu.style.height = '100%';
                    menu.style.flexDirection = 'column';
                }
            }

            const treeContainer = document.getElementById('menu_content');
            if (treeContainer) {
                if (!usingPanels) {
                    treeContainer.style.display = 'flex';
                    treeContainer.style.flex = '1 1 auto';
                    treeContainer.style.flexDirection = 'column';
                    treeContainer.style.minHeight = '0';
                    treeContainer.style.height = '100%';
                }
            }

            const macrosMenu = document.getElementById('menu_macros');
            if (macrosMenu) {
                if (!usingPanels) {
                    macrosMenu.style.display = 'flex';
                    macrosMenu.style.flex = '1 1 auto';
                    macrosMenu.style.flexDirection = 'column';
                    macrosMenu.style.minHeight = '0';
                    macrosMenu.style.height = '100%';
                }
            }

            const resizer = document.querySelector('.resizable-splitter');
            if (resizer && resizer.style.display === 'none') {
                resizer.style.display = 'block';
            }
        } catch (error) {
            console.warn('[MacroTreeManager] ensureLegacySidebarVisible failed', error);
        }
    }

    /**
     * Resolve tree action button factory with legacy fallback.
     * @private
     * @returns {{createButton: Function, createRunButton: Function, createCopyButton: Function}}
     */
    #getTreeActionFactory() {
        const factory = window.UIFactories && window.UIFactories.treeActions;
        if (factory && typeof factory.createButton === 'function') {
            return factory;
        }
        const fallback = {
            createButton: (options = {}) => {
                const {
                    className = '',
                    title,
                    ariaLabel,
                    onClick,
                    tabIndex,
                    iconSrc,
                    iconAlt,
                    iconSize = 14,
                    textContent
                } = options;
                const button = document.createElement('button');
                button.className = ['tree-item-action-btn', className].filter(Boolean).join(' ');
                try {
                    window.TestId?.setTestId?.(button, 'sidebar-tree-macro-action-btn');
                } catch (_) {}
                if (title) button.title = title;
                if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
                if (typeof tabIndex === 'number') button.setAttribute('tabindex', String(tabIndex));
                if (onClick) button.setAttribute('onclick', onClick);
                if (iconSrc) {
                    const img = document.createElement('img');
                    img.src = iconSrc;
                    img.style.cssText = `width: ${iconSize}px; height: ${iconSize}px;`;
                    if (iconAlt) img.setAttribute('alt', iconAlt);
                    button.appendChild(img);
                } else if (textContent !== undefined) {
                    button.textContent = String(textContent);
                }
                return button;
            }
        };
        fallback.createRunButton = (opts = {}) => fallback.createButton({
            ...opts,
            className: ['tree-item-run-btn', opts.className].filter(Boolean).join(' '),
            iconSrc: './modules/macros_ide/resources/img/play.svg',
            iconAlt: 'Run',
            tabIndex: typeof opts.tabIndex === 'number' ? opts.tabIndex : 0
        });
        fallback.createCopyButton = (opts = {}) => fallback.createButton({
            ...opts,
            className: ['tree-item-new-btn', opts.className].filter(Boolean).join(' '),
            iconSrc: './modules/macros_ide/resources/img/plus_dark.svg',
            iconAlt: 'Copy',
            tabIndex: typeof opts.tabIndex === 'number' ? opts.tabIndex : 0
        });
        return fallback;
    }

    /**
     * Initializes the macro tree
     * @async
     * @returns {Promise<void>}
     * @throws {UIError} When initialization fails
     */
    async initialize() {
        if (this.#initialized) return;

        try {
            await this.#initializePerfectScrollbar();
            this.#setupEventListeners();
            this.#subscribeToEventBus();
            this.#initializeFuzzySearch(); // TASK-075 Step 3: Initialize Fuse.js
            this.#injectExplorerTitle();
            this.#setupKeyboardNavigation();
            this.#initialized = true;
        } catch (error) {
            if (window.MacroErrors) {
                const { UIError } = window.MacroErrors;
                throw new UIError('macro-tree', 'Failed to initialize macro tree', { error: error.message });
            }
            throw error;
        }
    }

    /**
     * Injects a VSCode-like Explorer title bar if not present
     * @private
     */
    #injectExplorerTitle() {
        try {
            const container = document.querySelector('.vscode-sidebar .vscode-sidebar-content .common_menu');
            if (!container) return;
            const existingTitle = container.querySelector('.explorer-title');
            if (existingTitle) {
                existingTitle.remove();
            }
        } catch (_) {}
    }

    /** Public: Collapse all top-level explorer sections */
    collapseAllSections() {
        logWithTimestamp('[MacroTreeManager] collapseAllSections invoked');
        try {
            const expanders = document.querySelectorAll('.vscode-sidebar .tree-node-header .tree-node-expand.expanded');
            expanders.forEach(btn => {
                const target = btn.getAttribute('data-target');
                const children = target ? document.getElementById(target) : null;
                if (children) {
                    btn.classList.remove('expanded');
                    btn.classList.add('collapsed');
                    children.classList.remove('expanded');
                    children.classList.add('collapsed');
                }
            });
        } catch(_) {}
    }

    /** Public: Expand all top-level explorer sections */
    expandAllSections() {
        logWithTimestamp('[MacroTreeManager] expandAllSections invoked');
        try {
            const expanders = document.querySelectorAll('.vscode-sidebar .tree-node-header .tree-node-expand.collapsed');
            expanders.forEach(btn => {
                const target = btn.getAttribute('data-target');
                const children = target ? document.getElementById(target) : null;
                if (children) {
                    btn.classList.remove('collapsed');
                    btn.classList.add('expanded');
                    children.classList.remove('collapsed');
                    children.classList.add('expanded');
                }
            });
        } catch(_) {}
    }

    /**
     * Initializes Fuse.js fuzzy search (TASK-075 Step 3)
     * @private
     * @description Configures Fuse.js with optimal settings for macro name searching
     */
    #initializeFuzzySearch() {
        // TASK-075 Step 3: Fuse.js configuration based on Trinity Analysis recommendations
        if (typeof window.Fuse === 'undefined') {
            console.warn('[MacroTreeManager] Fuse.js not loaded - fuzzy search disabled');
            return;
        }

        const fuseOptions = {
            // TASK-075: Threshold 0.3 = 70% similarity required (stricter than default 0.6)
            threshold: 0.3,

            // Match anywhere in string (not location-dependent)
            ignoreLocation: true,

            // Minimum 2 characters to match
            minMatchCharLength: 2,

            // Keys to search (macro name is primary, 70% weight)
            keys: [
                { name: 'name', weight: 0.7 }
            ],

            // Return relevance score and match positions (for highlighting later)
            includeScore: true,
            includeMatches: true,

            // Sort by relevance
            shouldSort: true,

            // Case insensitive
            isCaseSensitive: false,

            // Ignore diacritics (é → e)
            ignoreDiacritics: true,

            // Performance optimization: Stop at first good match
            findAllMatches: false,

            // Distance and location for scoring (ignored with ignoreLocation: true)
            distance: 100,
            location: 0
        };

        // Initialize with empty array (will be re-initialized when macros loaded)
        this.#fuseInstance = new window.Fuse([], fuseOptions);

        window.debug?.info('MacroTreeManager', 'Fuse.js initialized for fuzzy search', {
            threshold: fuseOptions.threshold,
            keys: fuseOptions.keys.map(k => k.name)
        });
    }

    /**
     * Performs fuzzy search on user macros (TASK-075 Step 3)
     * @public
     * @param {string} query - Search query
     * @returns {Array} Filtered macro objects with scores
     * @description Returns fuzzy-matched macros sorted by relevance
     */
    fuzzySearch(query) {
        if (!this.#fuseInstance) {
            // Fallback to exact matching if Fuse not initialized
            console.warn('[MacroTreeManager] Fuse.js not initialized - using fallback exact search');
            const userMacros = this.#pluginState.getUserMacros();
            return userMacros.filter(macro =>
                macro.name.toLowerCase().includes(query.toLowerCase())
            );
        }

        // Re-initialize Fuse with current user macros (data may have changed)
        const userMacros = this.#pluginState.getUserMacros();
        this.#fuseInstance.setCollection(userMacros);

        // Perform fuzzy search
        const results = this.#fuseInstance.search(query);

        // Map results to macro objects with metadata
        return results.map(result => ({
            ...result.item,
            _fuseScore: result.score,       // Relevance score (0 = perfect match, 1 = poor match)
            _fuseMatches: result.matches    // Match positions (for highlighting)
        }));
    }

    /**
     * Updates the macros menu display
     * @async
     * @returns {Promise<void>}
     */
    async updateMacrosMenu(options = {}) {
        try { performance.mark && performance.mark('tree:update:start') } catch (_) {}
        try {
        logWithTimestamp('[MacroTreeManager] updateMacrosMenu:start', options);
        const { skipModuleViews = false, viewOverride = null } = options || {};
        // IMPORTANT: innerHTML replacement destroys event listeners - use inline onclick handlers
        const state = this.#pluginState.getState();
        const userMacros = this.#pluginState.getUserMacros();
        const examples = this.#pluginState.getExamples();

        // TASK-041: Get imported macros by type from unified model
        const externalVBA = this.#pluginState.getImportedMacrosByType('external-vba');
        const documentVBA = this.#pluginState.getImportedMacrosByType('document-vba');
        const documentJS = this.#pluginState.getImportedMacrosByType('document-js');
        const externalJS = this.#pluginState.getImportedMacrosByType('external-js'); // TASK-050: External JS macros
        const documentVBAState = this.#pluginState.getDocumentVBAState();

        const current = state.userMacros.current;
        const currentMode = state.currentMode;
        
        // IMPORTANT: Save current focus/selection before DOM manipulation
        const activeElement = document.activeElement;
        const activeElementId = activeElement?.id;
        const treeContainer = document.getElementById('menu_content');
        const previousScrollTop = treeContainer ? treeContainer.scrollTop : null;
        
        // Data is already separated in new architecture

        // CRITICAL: Adjust current index if needed to prevent out-of-bounds selection
        let adjustedCurrent = current;
        if (currentMode === 1 && (state?.activityBar?.activeView || 'macros') === 'macros') {
            // Only select user macros, not examples
            if (userMacros.length === 0) {
                adjustedCurrent = -1; // No user macros to select
            } else {
                if (adjustedCurrent >= userMacros.length) adjustedCurrent = userMacros.length - 1;
            }
            
            if (adjustedCurrent !== current) {
                this.#pluginState.setCurrentMacro(adjustedCurrent);
            }
        }

        // Enhance section headers (badges/actions)
        this.#enhanceSectionHeaders();

        // CRITICAL: Generate and update user macros content
        // TASK-013 OPTIMIZATION: Use appendChild(DocumentFragment) instead of innerHTML
        const slotDomRefs = this.#resolveSlotDomRefs();
        const macrosContainer = slotDomRefs?.container || document.getElementById("macros-children");
        const treeHost = window.treeHostManager;
        const resolvedView =
            viewOverride
            || state?.activityBar?.activeView
            || treeHost?.getActiveView?.()
            || null;
        const activeViewId = resolvedView || 'macros';
        const isWorkMacrosView = activeViewId === 'work-macros';
        const isMacrosViewActive = activeViewId === 'macros';
        logWithTimestamp('[MacroTreeManager] container resolution', {
            hasSharedRefs: !!slotDomRefs,
            containerId: macrosContainer?.id,
            containerClass: macrosContainer?.className
        });

        // Lightweight signature to skip no-op refreshes for common calls (e.g. skipModuleViews:true).
        // Includes guid + name so renames trigger a refresh, while selection-only changes can remain a no-op.
        // NOTE: The current V2 list does not render autostart state, so autostart toggles should not force a full rebuild.
        let shouldRenderMacros = true;
        try {
            const macroIds = Array.isArray(userMacros)
                ? userMacros.map((m) => {
                    if (!m) return '';
                    const guid = typeof m.guid === 'string' ? m.guid : '';
                    const name = typeof m.name === 'string' ? m.name : '';
                    return `${guid}:${name}`;
                }).join('|')
                : '';
            const signatureParts = [
                macroIds,
                String(currentMode),
                String(activeViewId)
            ];
            const nextSignature = signatureParts.join('#');
            if (nextSignature === this.#lastMacrosRenderSignature) {
                shouldRenderMacros = false;
                if (skipModuleViews) {
                    logWithTimestamp('[MacroTreeManager] updateMacrosMenu: no-op (signature unchanged)', {
                        activeViewId,
                        currentMode,
                        skipModuleViews
                    });
                    return;
                }
            }
            this.#lastMacrosRenderSignature = nextSignature;
        } catch (_) {}
        try {
            const rect = macrosContainer?.getBoundingClientRect?.();
            if ((isMacrosViewActive || isWorkMacrosView) && rect && (rect.width === 0 || rect.height === 0)) {
                logWithTimestamp('[MacroTreeManager] detected collapsed container, ensuring legacy sidebar visibility', {
                    width: rect.width,
                    height: rect.height,
                    activeViewId
                });
                this.#ensureLegacySidebarVisible();
            }
        } catch (_) {}
        if (macrosContainer) {
            logWithTimestamp('[MacroTreeManager] render macros', {
                length: userMacros.length,
                adjustedCurrent,
                activeViewId,
                shouldRenderMacros
            });

            let userMacrosContent = null;
            if (shouldRenderMacros) {
                userMacrosContent = this.#generateUserMacrosContent(userMacros, adjustedCurrent, {
                    workOnly: isWorkMacrosView
                });
                // Bulk DOM writes: suspend explorer observers during rebuild to avoid observer storms
                try { window.explorerScrollManager?.beginBulkMutations?.() } catch (_) {}
                try {
                    // Clear existing content efficiently
                    macrosContainer.textContent = '';
                    // Append DocumentFragment (batch DOM operation)
                    macrosContainer.appendChild(userMacrosContent);
                } finally {
                    try { window.explorerScrollManager?.endBulkMutations?.() } catch (_) {}
                }
                logWithTimestamp('[MacroTreeManager] appended macros', { childCount: macrosContainer.childElementCount });

                // TASK-118: Update PerfectScrollbar after content changes (double RAF to ensure layout complete)
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        try {
                            this.updateScrollMenu?.();
                        } catch (_) {}
                    });
                });

                try {
                    window.treeHostManager?.updateSlotMetadata?.('macros', {
                        childCount: macrosContainer.childElementCount,
                        lastRender: new Date().toISOString(),
                        selectedIndex: adjustedCurrent
                    });
                } catch (error) {
                    console.warn('[MacroTreeManager] Failed to push slot metadata', error?.message || error);
                }

                // When Work Macros view is active, auto-expand and focus the WRK folder if present
                if (isWorkMacrosView) {
                    try {
                        const header = macrosContainer.querySelector('.macros-v2-header[data-folder-prefix="WRK"]')
                            || macrosContainer.querySelector('.macros-v2-header');
                        if (header) {
                            header.classList.remove('collapsed');
                            header.classList.add('expanded');
                            const itemsWrap = header.nextElementSibling;
                            if (itemsWrap) {
                                itemsWrap.classList.remove('collapsed');
                                itemsWrap.classList.add('expanded');
                                itemsWrap.style.display = 'block';
                            }
                            header.scrollIntoView({ block: 'nearest', behavior: 'auto' });
                        }
                    } catch (_) {}
                }
            }

            // Heavy diagnostic logging (container snapshots, computed styles) gated behind dev flag
            let isDevMode = false;
            try {
                isDevMode = typeof window !== 'undefined' &&
                    window.localStorage &&
                    window.localStorage.getItem('developerMode') === 'true';
            } catch (_) {}
            if (isDevMode && window.__MacroTreeDebugVerbose && userMacrosContent) {
                logWithTimestamp(
                    '[MacroTreeManager] example item text',
                    Array.from(userMacrosContent.querySelectorAll('.tree-item-name'))
                        .slice(0, 3)
                        .map(n => n.textContent)
                );
                try {
                    const snapshot = Array.from(macrosContainer.children).slice(0, 5).map(child => ({
                        id: child.id,
                        className: child.className,
                        display: child.style.display || null,
                        datasetFiltered: child.dataset?.filtered || null,
                        text: child.querySelector?.('.tree-item-name')?.textContent || null
                    }));
                    logWithTimestamp('[MacroTreeManager] macros snapshot', JSON.stringify(snapshot));
                    const rect = macrosContainer.getBoundingClientRect();
                    logWithTimestamp('[MacroTreeManager] macros container rect', {
                        width: rect?.width,
                        height: rect?.height,
                        top: rect?.top,
                        left: rect?.left,
                        display: macrosContainer.style.display || null,
                        className: macrosContainer.className
                    });
                    const computed = window.getComputedStyle(macrosContainer);
                    logWithTimestamp('[MacroTreeManager] macros container computed', {
                        display: computed.display,
                        visibility: computed.visibility,
                        opacity: computed.opacity,
                        position: computed.position,
                        flexDirection: computed.flexDirection,
                        flexGrow: computed.flexGrow,
                        flexShrink: computed.flexShrink,
                        flexBasis: computed.flexBasis,
                        height: computed.height,
                        minHeight: computed.minHeight,
                        maxHeight: computed.maxHeight,
                        overflowY: computed.overflowY,
                        offsetParent: macrosContainer.offsetParent?.id || null
                    });
                    const rootRect = slotDomRefs?.root?.getBoundingClientRect?.();
                    if (rootRect) {
                        logWithTimestamp('[MacroTreeManager] macros root rect', {
                            width: rootRect.width,
                            height: rootRect.height,
                            top: rootRect.top,
                            left: rootRect.left,
                            display: slotDomRefs.root.style.display || null,
                            className: slotDomRefs.root.className
                        });
                        const rootComputed = window.getComputedStyle(slotDomRefs.root);
                        logWithTimestamp('[MacroTreeManager] macros root computed', {
                            display: rootComputed.display,
                            visibility: rootComputed.visibility,
                            opacity: rootComputed.opacity,
                            position: rootComputed.position,
                            flexDirection: rootComputed.flexDirection,
                            flexGrow: rootComputed.flexGrow,
                            flexShrink: rootComputed.flexShrink,
                            flexBasis: rootComputed.flexBasis,
                            height: rootComputed.height,
                            minHeight: rootComputed.minHeight,
                            maxHeight: rootComputed.maxHeight,
                            overflowY: rootComputed.overflowY
                        });
                    }
                    const parentStack = [];
                    let walker = macrosContainer;
                    for (let depth = 0; depth < 6 && walker; depth++) {
                        const style = window.getComputedStyle(walker);
                        parentStack.push({
                            depth,
                            tag: walker.tagName,
                            id: walker.id || null,
                            className: walker.className || null,
                            dataset: walker.dataset ? { ...walker.dataset } : null,
                            display: style.display,
                            visibility: style.visibility,
                            position: style.position,
                            flexGrow: style.flexGrow,
                            flexShrink: style.flexShrink,
                            flexBasis: style.flexBasis,
                            height: style.height,
                            minHeight: style.minHeight,
                            maxHeight: style.maxHeight,
                            overflowY: style.overflowY
                        });
                        walker = walker.parentElement;
                    }
                    let parentStackDump;
                    try {
                        parentStackDump = JSON.stringify(parentStack);
                    } catch (error) {
                        parentStackDump = String(parentStack);
                    }
                    logWithTimestamp('[MacroTreeManager] macros parent stack ' + parentStackDump);
                    try {
                        const host = window.treeHostManager || null;
                        if (host) {
                            const hostState = {
                                hasGetActiveView: typeof host.getActiveView === 'function',
                                activeView: typeof host.getActiveView === 'function' ? host.getActiveView() : (host.__activeView || null),
                                sidebarHidden: !!(host.isSidebarHidden?.() || host.__sidebarHidden),
                                mountedSlots: Array.isArray(host.__slots)
                                    ? host.__slots.map((slot) => slot?.id)
                                    : undefined
                            };
                            let hostDump;
                            try {
                                hostDump = JSON.stringify(hostState);
                            } catch (_) {
                                hostDump = String(hostState);
                            }
                            logWithTimestamp('[MacroTreeManager] tree host state ' + hostDump);
                        }
                    } catch (_) {}
                } catch (_) {}
            }
            try {
                const slotRoot = slotDomRefs?.root || document.getElementById('macros-tree-node');
                const expandBtn = slotRoot?.querySelector('.tree-node-expand');
                if (expandBtn) {
                    expandBtn.classList.remove('collapsed');
                    expandBtn.classList.add('expanded');
                }
                const menuContent = document.getElementById('menu_content');
                const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';
                const controller = window.explorerLayoutController;
                const isAnyMacrosView = isMacrosViewActive || isWorkMacrosView;

                if (controller && usingPanels) {
                    try {
                        if (isAnyMacrosView) {
                            controller.showSlot('macros', { reason: 'macro-tree:render' });
                        } else {
                            controller.hideSlot('macros', { reason: 'macro-tree:render' });
                        }
                        controller.requestLayout('macros', {
                            reason: 'macro-tree:render',
                            active: isAnyMacrosView,
                            macroCount: macrosContainer?.childElementCount || 0
                        });
                    } catch (_) {}
                    if (slotRoot) {
                        try { slotRoot.style.removeProperty('display'); } catch (_) {}
                        try { slotRoot.style.removeProperty('flex'); } catch (_) {}
                        try { slotRoot.style.removeProperty('min-height'); } catch (_) {}
                        try { slotRoot.style.removeProperty('height'); } catch (_) {}
                        const parentEl = slotRoot.parentElement;
                        if (parentEl) {
                            try { parentEl.style.removeProperty('display'); } catch (_) {}
                            try { parentEl.style.removeProperty('flex'); } catch (_) {}
                            try { parentEl.style.removeProperty('min-height'); } catch (_) {}
                            try { parentEl.style.removeProperty('height'); } catch (_) {}
                        }
                    }
                    if (macrosContainer) {
                        try { macrosContainer.style.removeProperty('display'); } catch (_) {}
                        try { macrosContainer.style.removeProperty('flex'); } catch (_) {}
                        try { macrosContainer.style.removeProperty('flex-direction'); } catch (_) {}
                        try { macrosContainer.style.removeProperty('flex-basis'); } catch (_) {}
                        try { macrosContainer.style.removeProperty('min-height'); } catch (_) {}
                        try { macrosContainer.style.removeProperty('height'); } catch (_) {}
                        macrosContainer.classList.remove('collapsed');
                        if (isAnyMacrosView) {
                            macrosContainer.classList.add('expanded');
                        } else {
                            macrosContainer.classList.remove('expanded');
                        }
                    }
                } else {
                    if (slotRoot) {
                        if (isAnyMacrosView) {
                            slotRoot.style.display = 'flex';
                            slotRoot.style.flexDirection = 'column';
                            slotRoot.style.alignItems = 'stretch';
                            slotRoot.dataset.active = 'true';
                            slotRoot.style.flex = '1 1 auto';
                            slotRoot.style.minHeight = '0';
                            slotRoot.style.height = '100%';
                            const slotRootParent = slotRoot.parentElement;
                            if (slotRootParent) {
                                slotRootParent.style.display = 'flex';
                                slotRootParent.style.flexDirection = 'column';
                                slotRootParent.style.alignItems = 'stretch';
                                slotRootParent.style.flex = '1 1 auto';
                                slotRootParent.style.minHeight = '0';
                                slotRootParent.style.height = '100%';
                            }
                        } else {
                            slotRoot.style.display = 'none';
                            delete slotRoot.dataset.active;
                        }
                    }
                    if (isAnyMacrosView) {
                        macrosContainer.classList.remove('collapsed');
                        macrosContainer.classList.add('expanded');
                        macrosContainer.style.display = 'flex';
                        macrosContainer.style.flexDirection = 'column';
                        macrosContainer.style.flex = '1 1 auto';
                        macrosContainer.style.flexBasis = 'auto';
                        macrosContainer.style.minHeight = '0';
                        macrosContainer.style.height = '100%';
                    } else {
                        macrosContainer.style.display = 'none';
                        macrosContainer.classList.remove('expanded');
                    }
                }
            } catch (_) {}

            // IMPORTANT: Inline onclick handlers survive because they're set as attributes
        }
        
        const moduleContext = this.#buildModuleContext();
        const moduleActiveView = this.#pluginState?.getState?.()?.activityBar?.activeView || 'macros';

        if (!skipModuleViews) {
            const treeHost = window.treeHostManager;
            const hasModuleViews = window.ModuleViews || {};
            const updateModuleView = (viewId) => {
                const view = hasModuleViews[viewId];
                if (view && typeof view.update === 'function') {
                    try { view.update(moduleContext); } catch (_) {}
                }
            };

            if (treeHost && typeof treeHost.updateSlot === 'function') {
                try {
                    const updated = treeHost.updateSlot('examples', moduleContext);
                    if (updated === false) updateModuleView('examples');
                } catch (_) { updateModuleView('examples'); }
                try {
                    const updated = treeHost.updateSlot('external-scripts', moduleContext);
                    if (updated === false) updateModuleView('external-scripts');
                } catch (_) { updateModuleView('external-scripts'); }
            } else {
                updateModuleView('examples');
                updateModuleView('external-scripts');
            }
        }

        // TASK-041: Update External VBA count
        // IMPORTANT: Update counts (these are safer as they're just text content)
        const macrosCount = slotDomRefs?.count || document.getElementById('macros-count');
        if (macrosCount) {
            macrosCount.textContent = userMacros.length;
        }
        
        // Examples count managed by Examples module view

        // IMPORTANT: Restore focus if possible (helps with user experience)
        if (activeElementId) {
            const restoredElement = document.getElementById(activeElementId);
            if (restoredElement) {
                restoredElement.focus();
            }
        }

        if (treeContainer && typeof previousScrollTop === 'number') {
            treeContainer.scrollTop = previousScrollTop;
        }

        // Do NOT call onItemClick here. Rendering should reflect current selection
        // via 'selected' class without re-triggering selection logic.

        this.#updateScrollMenu();
        } finally {
            try { performance.mark && performance.mark('tree:update:end') } catch (_) {}
            try {
                if (performance.measure) {
                    performance.measure('tree:update', 'tree:update:start', 'tree:update:end')
                }
            } catch (_) {}
        }
    }

    /**
     * Adds VSCode-like badges and actions to section headers (idempotent)
     * @private
     */
    #enhanceSectionHeaders() {
        try {
            const helpers = window.SectionHelpers || {};

            // User Macros header
            const slotDomRefs = this.#resolveSlotDomRefs();
            const macrosHeader = slotDomRefs?.header || document.querySelector('#macros-tree-node .tree-node-header');
            const macrosCount = slotDomRefs?.count || document.getElementById('macros-count');
            if (macrosHeader) {
                macrosHeader.setAttribute('tabindex', '0');
                helpers.addBadge?.(macrosCount);
                macrosHeader.querySelectorAll('.section-actions').forEach(node => node.remove());
            }

            // Examples header badge (actions handled by module view)
            const examplesCount = document.getElementById('examples-count');
            helpers.addBadge?.(examplesCount);

            // External VBA header
            const vbaHeader = document.querySelector('#imported-vba-tree-node .tree-node-header');
            const vbaCount = document.getElementById('imported-vba-count');
            if (vbaHeader) {
                vbaHeader.setAttribute('tabindex', '0');
                helpers.addBadge?.(vbaCount);
                vbaHeader.querySelectorAll('.section-actions').forEach(node => node.remove());
            }

            // External JS header
            const jsHeader = document.querySelector('#imported-js-tree-node .tree-node-header');
            const jsCount = document.getElementById('imported-js-count');
            if (jsHeader) {
                jsHeader.setAttribute('tabindex', '0');
                helpers.addBadge?.(jsCount);
                jsHeader.querySelectorAll('.section-actions').forEach(node => node.remove());
            }

            this.#ensureExternalLibContextMenu();
            this.#ensureMacroExplorerContextMenu();
            this.#ensureExamplesContextMenu();
        } catch (_) {}
    }

    #ensureExternalLibContextMenu() {
        if (this.#externalLibMenuBound) return;

        const root = document.getElementById('external-scripts-tree-node');
        if (!root) return;

        root.addEventListener('contextmenu', (event) => {
            const target = event.target;
            if (!target) return;

            if (target.closest('.tree-item-action-btn')) return;

            const itemNode = target.closest('[data-external-type]');
            if (itemNode) {
                const type = itemNode.getAttribute('data-external-type');
                const rawIndex = itemNode.getAttribute('data-external-index');
                const parsedIndex = rawIndex !== null ? parseInt(rawIndex, 10) : NaN;
                const section = type && type.startsWith('js') ? 'js' : (type === 'document-js' ? 'js' : 'vba');
                const options = this.#buildExternalLibMenuOptions(section, {
                    type,
                    index: Number.isNaN(parsedIndex) ? null : parsedIndex
                });
                if (!options.length) return;
                event.preventDefault();
                event.stopPropagation();
                this.#openExplorerContextMenu(event.pageX, event.pageY, options);
                return;
            }

            const section = target.closest('#imported-js-tree-node')
                ? 'js'
                : target.closest('#imported-vba-tree-node')
                    ? 'vba'
                    : 'root';

            const options = this.#buildExternalLibMenuOptions(section);
            if (!options.length) return;

            event.preventDefault();
            event.stopPropagation();
            this.#openExplorerContextMenu(event.pageX, event.pageY, options);
        });

        this.#externalLibMenuBound = true;
    }

    #openExplorerContextMenu(x, y, options) {
        try {
            if (window.contextMenuManager && typeof window.contextMenuManager.hide === 'function') {
                window.contextMenuManager.hide();
            }

            document.querySelectorAll('.explorer-context-menu').forEach(menu => menu.remove());

            const menu = document.createElement('div');
            menu.className = 'explorer-context-menu';
            menu.style.left = `${x}px`;
            menu.style.top = `${y}px`;

            options.forEach((option) => {
                const item = document.createElement('div');
                item.className = 'menu-item';
                item.textContent = option.label;
                item.addEventListener('click', () => {
                    try {
                        option.action?.();
                    } finally {
                        menu.remove();
                    }
                });
                menu.appendChild(item);
            });

            document.body.appendChild(menu);

            setTimeout(() => {
                document.addEventListener('click', function onDocClick() {
                    menu.remove();
                    document.removeEventListener('click', onDocClick);
                }, { once: true });
            }, 0);
        } catch (error) {
            console.error('[MacroTreeManager] Failed to open explorer context menu', error);
        }
    }

    #buildExternalLibMenuOptions(section, itemContext = null) {
        const options = [];
        const importVBA = typeof window.importVBAFromFile === 'function'
            ? () => window.importVBAFromFile()
            : null;
        const importJS = typeof window.importJSFromFile === 'function'
            ? () => window.importJSFromFile()
            : null;
        const refreshJS = typeof window.refreshDocumentMacros === 'function'
            ? () => window.refreshDocumentMacros()
            : null;
        const translateSelectedVBA = typeof window.translateCurrentVBASelectionToJS === 'function'
            ? () => window.translateCurrentVBASelectionToJS()
            : null;

        const pushIfAvailable = (label, handler) => {
            if (handler) options.push({ label, action: handler });
        };

        if (itemContext && itemContext.type) {
            const { type, index } = itemContext;
            const validIndex = typeof index === 'number' && index >= 0;
            const addItemAction = (label, fn) => {
                if (validIndex && typeof fn === 'function') {
                    options.push({ label, action: () => fn(index) });
                }
            };

            if (type === 'vba-file') {
                addItemAction('View File Info', window.showExternalVBAInfo);
                addItemAction('Remove VBA File', window.removeImportedVBAFile);
            } else if (type === 'vba-module') {
                addItemAction('View VBA Module', window.viewExternalVBAMacro);
                addItemAction('Translate to JavaScript', window.translateVBAToJS);
                addItemAction('Convert VBA to JS Macro (Agent)', window.convertExternalVBAModuleToMacroAgent);
            } else if (type === 'js-file') {
                addItemAction('View File Info', window.showExternalJSInfo);
                addItemAction('Remove JS File', window.removeExternalJSFile);
            } else if (type === 'js-macro') {
                addItemAction('View JS Macro', window.viewExternalJSMacro);
                addItemAction('Run JS Macro', window.runExternalJSMacro);
                addItemAction('Copy to My Macros', window.copyExternalJSMacroToUser);
            } else if (type === 'document-js') {
                addItemAction('View Document Macro', window.viewDocumentJSMacro);
                addItemAction('Run Document Macro', window.runDocumentJSMacro);
                addItemAction('Copy to My Macros', window.copyDocumentJSMacroToUser);
            }
        }

        if (section === 'js') {
            pushIfAvailable('Import Files…', () => window.importJSFromFile && window.importJSFromFile());
            pushIfAvailable('Import JavaScript...', importJS);
            pushIfAvailable('Refresh from document', refreshJS);
            pushIfAvailable('Import VBA...', importVBA);
        } else if (section === 'vba') {
            pushIfAvailable('Translate to JS', translateSelectedVBA);
            pushIfAvailable('Import Files…', () => window.importVBAFromFile && window.importVBAFromFile());
            pushIfAvailable('Import VBA...', importVBA);
            pushIfAvailable('Import JavaScript...', importJS);
            pushIfAvailable('Refresh from document', refreshJS);
        } else {
            pushIfAvailable('Import Files…', () => { if (window.importJSFromFile) window.importJSFromFile(); else if (window.importVBAFromFile) window.importVBAFromFile(); });
            pushIfAvailable('Import VBA...', importVBA);
            pushIfAvailable('Import JavaScript...', importJS);
            pushIfAvailable('Refresh from document', refreshJS);
        }

        return options;
    }

    #ensureMacroExplorerContextMenu() {
        if (this.#macroExplorerMenuBound) return;

        const root = document.getElementById('macros-tree-node');
        if (!root) return;

        root.addEventListener('contextmenu', (event) => {
            const target = event.target;
            if (!target) return;

            if (target.closest('.tree-item-action-btn')) return;
            if (target.closest('.tree-item.tree-item-macro')) return;

            const options = this.#buildMacroExplorerMenuOptions();
            if (!options.length) return;

            event.preventDefault();
            event.stopPropagation();
            this.#openExplorerContextMenu(event.pageX, event.pageY, options);
        });

        this.#macroExplorerMenuBound = true;
    }

    #buildMacroExplorerMenuOptions() {
        const options = [];
        const addIfAvailable = (label, handler) => {
            if (typeof handler === 'function') {
                options.push({ label, action: handler });
            }
        };

        const newMacro = window.createNewMacro;
        const refreshExplorer = window.updateMacrosMenu;
        const collapseAll = window.collapseAllExplorerSections;
        const expandAll = window.expandAllExplorerSections;
        const macroManager = window.macroManager;
        const pluginState = window.pluginState || this.#pluginState;

        let currentIndex = -1;
        try {
            const state = pluginState && typeof pluginState.getState === 'function'
                ? pluginState.getState()
                : null;
            if (state && state.userMacros && typeof state.userMacros.current === 'number') {
                currentIndex = state.userMacros.current;
            }
        } catch (_) {}
        const hasCurrentMacro = Number.isInteger(currentIndex) && currentIndex >= 0;

        const runCurrent = hasCurrentMacro && macroManager && typeof macroManager.executeMacro === 'function'
            ? () => {
                try { pluginState?.setCurrentMacro?.(currentIndex); } catch (_) {}
                try { macroManager.executeMacro(currentIndex); } catch (_) {}
            }
            : null;

        const copyCurrent = hasCurrentMacro && macroManager && typeof macroManager.copyMacro === 'function'
            ? () => {
                try {
                    macroManager.copyMacro(currentIndex);
                    if (typeof window.macroTreeManager?.updateMacrosMenu === 'function') {
                        window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });
                    }
                } catch (_) {}
            }
            : null;

        const renameCurrent = hasCurrentMacro && pluginState
            ? () => {
                try {
                    pluginState.setCurrentMacro?.(currentIndex);
                    const macros = pluginState.getUserMacros?.() || [];
                    const macro = macros[currentIndex];
                    const payload = macro?.guid ? { guid: macro.guid, index: currentIndex } : currentIndex;
                    if (window.onItemClick) {
                        window.onItemClick(payload, true);
                    }
                    if (window.showRename) {
                        window.showRename();
                    }
                } catch (_) {}
            }
            : null;

        const deleteCurrent = hasCurrentMacro && macroManager && typeof macroManager.deleteMacro === 'function'
            ? () => {
                try {
                    macroManager.deleteMacro(currentIndex);
                    if (typeof window.macroTreeManager?.updateMacrosMenu === 'function') {
                        window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });
                    }
                } catch (_) {}
            }
            : null;

        addIfAvailable('New Macro', typeof newMacro === 'function' ? () => newMacro() : null);
        addIfAvailable('Run', runCurrent);
        addIfAvailable('Copy', copyCurrent);
        addIfAvailable('Rename', renameCurrent);
        addIfAvailable('Delete', deleteCurrent);
        addIfAvailable('Refresh Explorer', typeof refreshExplorer === 'function' ? () => refreshExplorer() : null);
        addIfAvailable('Collapse All', typeof collapseAll === 'function' ? () => collapseAll() : null);
        addIfAvailable('Expand All', typeof expandAll === 'function' ? () => expandAll() : null);
        return options;
    }

    #ensureExamplesContextMenu() {
        if (this.#examplesMenuBound) return;

        const root = document.getElementById('examples-tree-node');
        if (!root) return;

        root.addEventListener('contextmenu', (event) => {
            const target = event.target;
            if (!target) return;

            if (target.closest('.tree-item-action-btn')) return;
            const exampleItem = target.closest('.tree-item.tree-item-example');
            if (exampleItem) {
                const id = exampleItem.id || '';
                const index = id.startsWith('example') ? parseInt(id.slice('example'.length), 10) : NaN;
                if (!Number.isNaN(index)) {
                    const itemOptions = this.#buildExamplesMenuOptions(index);
                    if (itemOptions.length) {
                        event.preventDefault();
                        event.stopPropagation();
                        this.#openExplorerContextMenu(event.pageX, event.pageY, itemOptions);
                    }
                    return;
                }
            }

            if (target.closest('.tree-item.tree-item-macro')) return;

            const options = this.#buildExamplesMenuOptions();
            if (!options.length) return;

            event.preventDefault();
            event.stopPropagation();
            this.#openExplorerContextMenu(event.pageX, event.pageY, options);
        });

        this.#examplesMenuBound = true;
    }

    #buildExamplesMenuOptions(exampleIndex) {
        const options = [];
        const addIfAvailable = (label, handler) => {
            if (typeof handler === 'function') {
                options.push({ label, action: handler });
            }
        };

        if (typeof exampleIndex === 'number' && !Number.isNaN(exampleIndex)) {
            const openExample = typeof window.handleExampleClick === 'function'
                ? () => window.handleExampleClick(exampleIndex)
                : null;
            const runExample = typeof window.runExample === 'function'
                ? () => window.runExample(exampleIndex)
                : null;
            const copyExample = typeof window.createNewMacroFromExample === 'function'
                ? () => window.createNewMacroFromExample(exampleIndex)
                : null;

            addIfAvailable('Open Example', openExample);
            addIfAvailable('Run Example', runExample);
            addIfAvailable('Copy to My Macros', copyExample);
        }

        const refreshExamples = typeof window.refreshExamplesView === 'function'
            ? () => window.refreshExamplesView()
            : null;
        const expandAll = typeof window.expandExamplesTree === 'function'
            ? () => window.expandExamplesTree()
            : null;
        const collapseAll = typeof window.collapseExamplesTree === 'function'
            ? () => window.collapseExamplesTree()
            : null;

        addIfAvailable('Refresh Examples', refreshExamples);
        addIfAvailable('Expand All Examples', expandAll);
        addIfAvailable('Collapse All Examples', collapseAll);

        const manager = window.macroManager;
        const manifest = manager && typeof manager.primeExampleFilenames === 'function'
            ? () => manager.primeExampleFilenames({ force: true }).then(() => {
                try {
                    const context = { pluginState: window.pluginState, macroManager: manager };
                    if (window.treeHostManager && typeof window.treeHostManager.updateSlot === 'function') {
                        window.treeHostManager.updateSlot('examples', context);
                    }
                } catch (_) {}
            })
            : null;

        addIfAvailable('Reload Manifest', manifest);

        return options;
    }

    /**
     * Reveals the External Scripts → VBA section and scrolls it into view
     * @public
     */
    revealExternalVBASection() {
        try {
            const outerChild = document.getElementById('external-scripts-children');
            const outerExpander = document.querySelector('[data-target="external-scripts-children"]');
            if (outerChild && outerExpander) {
                outerChild.classList.add('expanded');
                outerExpander.classList.remove('collapsed');
                outerExpander.classList.add('expanded');
            }
            const vbaChild = document.getElementById('imported-vba-children');
            const vbaExpander = document.querySelector('[data-target="imported-vba-children"]');
            if (vbaChild && vbaExpander) {
                vbaChild.classList.add('expanded');
                vbaExpander.classList.remove('collapsed');
                vbaExpander.classList.add('expanded');
                vbaChild.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        } catch (e) {
            // ignore
        }
    }

    /**
     * Handles item click event
     * @async
     * @param {string|number|Object} target - Macro identifier (guid, index, or {guid,index})
     * @param {boolean} isMacro - True if macro (always true for user macros)
     * @returns {Promise<void>}
     */
    async handleItemClick(target, isMacro) {
        const previousFlag = typeof window !== 'undefined' ? window.__suppressMacroSnapshot : undefined;
        if (typeof window !== 'undefined') {
            window.__suppressMacroSnapshot = true;
        }
        try {
            // Defer first selection until MacroDocumentService is fully ready
            try {
                const svc = window.macroDocumentService
                const ready = !!(svc && typeof svc.isReady === 'function' ? svc.isReady() : svc)
                if (svc && !ready) {
                    const reInvoke = () => {
                        try { this.handleItemClick(target, isMacro) } catch (_) {}
                    }
                    const bus = (window.__OnlyOfficeSharedEventBus || window.__MacrosEventBus || window.eventBus)
                    if (bus && typeof bus.subscribe === 'function') {
                        const sub = bus.subscribe('macro-docs:ready', () => { try { sub?.unsubscribe?.() } catch (_) {}; reInvoke() }, { priority: 100 })
                    } else if (typeof window.addEventListener === 'function') {
                        const once = () => { try { window.removeEventListener('macro-docs:ready', once) } catch (_) {}; reInvoke() }
                        window.addEventListener('macro-docs:ready', once, { once: true })
                    }
                    return
                }
            } catch (_) {}
            // Only user macros can be selected (examples are read-only)
            const userMacros = this.#pluginState.getUserMacros();
            let resolvedIndex = -1;
            let resolvedGuid = null;
            if (typeof target === 'string') {
                const trimmed = target.trim();
                if (trimmed) {
                    resolvedIndex = this.#pluginState.getMacroIndexByGuid(trimmed);
                    resolvedGuid = trimmed;
                    if (resolvedIndex < 0) {
                        const numericCandidate = Number.parseInt(trimmed, 10);
                        if (!Number.isNaN(numericCandidate)) {
                            resolvedIndex = numericCandidate;
                            resolvedGuid = userMacros[resolvedIndex]?.guid || null;
                        }
                    }
                }
            } else if (typeof target === 'number') {
                resolvedIndex = target;
                resolvedGuid = userMacros[target]?.guid || null;
            } else if (target && typeof target === 'object') {
                if (typeof target.guid === 'string') {
                    resolvedIndex = this.#pluginState.getMacroIndexByGuid(target.guid);
                    resolvedGuid = target.guid;
                }
                if (resolvedIndex < 0 && typeof target.index === 'number') {
                    resolvedIndex = target.index;
                    resolvedGuid = userMacros[resolvedIndex]?.guid || resolvedGuid;
                }
            }

            if (resolvedIndex >= 0 && resolvedIndex < userMacros.length) {
                // 1) Update state first
                this.#pluginState.setCurrentMacro(resolvedIndex);

                // 2) Update toolbar promptly to reflect the new selection name
                try { window.breadcrumb?.update?.(); } catch(_) {}

                // 3) Update editor content
                this.#updateEditorContent(resolvedIndex, true);
                if (!window.__suppressTabStick) {
                    try {
                        window.tabBar?.openObject?.({
                            type: 'user',
                            guid: resolvedGuid,
                            index: resolvedIndex
                        });
                    } catch(_) {}
                }
                try { window.breadcrumb?.update?.(); } catch(_) {}
            }
        } catch (error) {
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        } finally {
            if (typeof window !== 'undefined') {
                window.__suppressMacroSnapshot = previousFlag;
            }
        }
    }

    /**
     * Loads example category on-demand (lazy loading)
     * @async
     * @param {string} categoryName - Category name to load
     * @returns {Promise<void>}
     */
    async loadCategoryExamples(categoryName) {
        try {
            window.debug?.info('MacroTree', `User clicked to load category: ${categoryName}`);

            // Check if already loaded (safety check)
            if (this.#macroManager.isCategoryLoaded(categoryName)) {
                window.debug?.debug('MacroTree', `Category ${categoryName} already loaded, skipping`);
                return;
            }

            // Load category via macro manager (will update UI automatically)
            await this.#macroManager.loadExampleCategory(categoryName);

            window.debug?.info('MacroTree', `Category ${categoryName} loaded successfully`);
        } catch (error) {
            window.debug?.error('MacroTree', `Failed to load category ${categoryName}`, error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    }

    /**
     * Toggles category expand/collapse state (for loaded categories)
     * @param {string} categoryName - Category name to toggle
     */
    toggleCategoryExpand(categoryName) {
        try {
            let handled = false;

            if (window.ModuleViews?.examples?.toggleCategory) {
                handled = window.ModuleViews.examples.toggleCategory(categoryName) || handled;
            }

            if (!handled) {
                const root = document.querySelector('[data-tree-slot-container="examples"]')
                    || document.querySelector('[data-tree-slot="examples"]')
                    || document.getElementById('examples-tree-node')
                    || document.getElementById('examples-children')
                    || document;

                const escapeCategory = (value) => window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/(["\\])/g, '\\$1');
                const escaped = escapeCategory(categoryName);
                const itemsDiv = root.querySelector(`.examples-category-items[data-category="${escaped}"]`)
                    || root.querySelector(`#category-items-${categoryName}`);
                const categoryDiv = root.querySelector(`.examples-category-header[data-category="${escaped}"]`)
                    || root.querySelector(`#category-${categoryName}`);

                if (!itemsDiv || !categoryDiv) {
                    window.debug?.warn('MacroTree', 'toggleCategoryExpand fallback missing DOM nodes', {
                        category: categoryName,
                        hasItems: !!itemsDiv,
                        hasHeader: !!categoryDiv
                    });
                    return;
                }

                const currentlyExpanded = itemsDiv.classList.contains('expanded') || itemsDiv.style.display !== 'none';
                const nextExpanded = !currentlyExpanded;

                if (nextExpanded) {
                    itemsDiv.classList.add('expanded');
                    itemsDiv.classList.remove('collapsed');
                    itemsDiv.style.display = 'block';
                    categoryDiv.classList.add('expanded');
                    categoryDiv.classList.remove('collapsed');
                } else {
                    itemsDiv.classList.add('collapsed');
                    itemsDiv.classList.remove('expanded');
                    itemsDiv.style.display = 'none';
                    categoryDiv.classList.add('collapsed');
                    categoryDiv.classList.remove('expanded');
                }

                const arrow = categoryDiv.querySelector('.examples-category-arrow') || categoryDiv.querySelector('span');
                if (arrow) {
                    arrow.textContent = nextExpanded ? '▼' : '▶';
                }

                handled = true;
                window.debug?.info('MacroTree', 'toggleCategoryExpand fallback applied', { category: categoryName, expanded: nextExpanded });
            }

            if (handled) {
                try {
                    const stateRoot = document.querySelector('[data-tree-slot-container="examples"]')
                        || document.querySelector('[data-tree-slot="examples"]')
                        || document.getElementById('examples-children');
                    window.ModuleViews?.examples?.storeExpansionState?.(stateRoot);
                } catch (_) {}
                try { refreshTreeSlot('examples'); } catch (_) {}
                window.debug?.debug('MacroTree', `Category ${categoryName} toggled`);
            }
        } catch (error) {
            window.debug?.error('MacroTree', `Failed to toggle category ${categoryName}`, error);
        }
    }

    /**
     * Generates content for user macros using DocumentFragment
     * @private
     * @param {Array} userMacros - User macros array
     * @param {number} current - Current selected index
     * @returns {DocumentFragment} Generated DOM fragment with inline onclick handlers
     */
    #generateUserMacrosContent(userMacros, current, options = {}) {
        const state = this.#pluginState?.getState?.() || null;
        const treeHost = window.treeHostManager;
        const resolvedView =
            options.viewOverride
            || state?.activityBar?.activeView
            || treeHost?.getActiveView?.()
            || null;
        const workOnly = resolvedView === 'work-macros';
        // TASK-013 OPTIMIZATION: Return DocumentFragment instead of string
        const fragment = document.createDocumentFragment();

        if (userMacros.length === 0) {
            this.#macroDisplayOrder = [];
            const emptyDiv = document.createElement('div');
            emptyDiv.className = 'empty-hint';
            emptyDiv.innerHTML = 'No macros yet. Click <b>+</b> to create one.';
            fragment.appendChild(emptyDiv);
            return fragment;
        }

        // Base alphabetical order (case-insensitive), with work-only filtering:
        // - In the main Macros explorer, hide all macros whose names start with "wrk_".
        // - In the Work Macros view, show only "wrk" macros.
        const ordered = userMacros
            .map((macro, index) => {
                const rawName = macro?.name || '';
                const lower = rawName.toLowerCase();
                return { index, rawName, lower };
            })
            .filter((entry) => {
                const isWorkMacro = entry.lower.startsWith('wrk_');
                const isServiceMacro = entry.lower.startsWith('wrk_srv_');
                // Service macros (wrk_srv_*) are always hidden from both main and work explorers
                if (isServiceMacro) {
                    return false;
                }
                if (workOnly) {
                    return isWorkMacro;
                }
                // Main explorer: exclude work macros entirely
                return !isWorkMacro;
            })
            .sort((a, b) => {
                if (a.lower < b.lower) return -1;
                if (a.lower > b.lower) return 1;
                return a.index - b.index;
            })
            .map((entry) => entry.index);

        // Group detection: if two or more macros share the same prefix before first '_'
        // Special case: WRK macros (work folder) only form a dedicated folder in the
        // Work Macros view. In the main Macros explorer they remain flat items and are
        // not grouped under a WRK folder.
        const occurrences = new Map(); // normalizedPrefix -> [globalIndex]
        for (const idx of ordered) {
            const name = String(userMacros[idx]?.name || '');
            const lower = name.toLowerCase();

            let normalizedPrefix = null;
            const uPos = name.indexOf('_');

            if (lower.startsWith('wrk') && workOnly) {
                // Treat any macro starting with "wrk" as part of the WRK group
                // only when rendering the dedicated Work Macros view.
                normalizedPrefix = 'wrk';
            } else if (uPos > 0) {
                const candidatePrefix = name.slice(0, uPos).toLowerCase();
                // In the main Macros explorer, do not create a WRK folder;
                // WRK-prefixed macros remain flat there.
                if (!(candidatePrefix === 'wrk' && !workOnly)) {
                    normalizedPrefix = candidatePrefix;
                }
            }

            if (normalizedPrefix) {
                if (!occurrences.has(normalizedPrefix)) occurrences.set(normalizedPrefix, []);
                occurrences.get(normalizedPrefix).push(idx);
            }
        }
        let groupedPrefixes = Array.from(occurrences.entries())
            .filter(([normalizedPrefix, arr]) => {
                if (normalizedPrefix === 'wrk') {
                    // WRK_ macros always form a dedicated work folder, even with a single macro
                    return Array.isArray(arr) && arr.length >= 1;
                }
                return Array.isArray(arr) && arr.length >= 2;
            })
            .map(([normalizedPrefix, arr]) => ({ prefix: normalizedPrefix, indices: arr }))
            .sort((a, b) => a.prefix.localeCompare(b.prefix, undefined, { sensitivity: 'base' }));

        if (workOnly) {
            groupedPrefixes = groupedPrefixes.filter((group) => String(group.prefix || '').toLowerCase() === 'wrk');
        }

        // Compute ungrouped indices (those not captured by any grouping)
        const indicesInGroups = new Set(groupedPrefixes.flatMap(g => g.indices));
        const ungrouped = workOnly
            ? []
            : ordered.filter(idx => !indicesInGroups.has(idx));

        // Display name overrides for grouped items (Examples-like): "[prefix] suffix"
        const displayNameMap = {};
        for (const group of groupedPrefixes) {
            for (const idx of group.indices) {
                const raw = String(userMacros[idx]?.name || '');
                const pos = raw.indexOf('_');
                const suffix = pos > 0 ? raw.slice(pos + 1) : raw;
                const visualPrefix = String(group.prefix || '').toLowerCase() === 'wrk'
                    ? 'WRK'
                    : group.prefix;
                displayNameMap[idx] = suffix ? `[${visualPrefix}] ${suffix}` : raw;
            }
        }

        // Build final render order (flatten groups, then ungrouped), and maintain #macroDisplayOrder by GUIDs
        const flattened = [];

        // Render groups using the same lightweight style as Examples V2
        const appendV2Item = (sourceIndex, nameOverride) => {
            const macro = userMacros[sourceIndex];
            if (!macro) return;
            const item = document.createElement('div');
            item.className = 'examples-v2-item';
            const macroGuid = typeof macro.guid === 'string' ? macro.guid.trim() : '';
            if (macroGuid) {
                item.dataset.macroGuid = macroGuid;
                item.setAttribute('data-macro-guid', macroGuid);
                try {
                    window.TestId?.setTestId?.(item, `sidebar-tree-macro-item-${macroGuid}`);
                } catch (_) {}
            } else {
                try {
                    window.TestId?.setTestId?.(item, `sidebar-tree-macro-item-${sourceIndex}`);
                } catch (_) {}
            }
            item.dataset.macroIndex = String(sourceIndex);
            item.textContent = nameOverride || macro.name || 'Macro';
            item.setAttribute('onclick', 'window.onItemClick && window.onItemClick(this.dataset.macroGuid || this.dataset.macroIndex, true);');
            fragment.appendChild(item);
        };

        for (const group of groupedPrefixes) {
            // Header like Examples V2 + collapsible behavior
            const header = document.createElement('div');
            header.className = 'examples-v2-category macros-v2-header collapsed';
            const headerLabel = String(group.prefix || '').toLowerCase() === 'wrk'
                ? 'WRK'
                : group.prefix;
            header.textContent = `${headerLabel} (${group.indices.length})`;
            header.setAttribute('data-folder-prefix', headerLabel);
            try {
                window.TestId?.setTestId?.(header, `sidebar-tree-group-${headerLabel}`);
            } catch (_) {}

            // Items container (indented under header)
            const itemsWrap = document.createElement('div');
            itemsWrap.className = 'macros-v2-items collapsed';
            itemsWrap.style.display = 'none';

            // Toggle collapse on header click
            const toggle = () => {
                const collapsed = header.classList.contains('collapsed');
                if (collapsed) {
                    header.classList.remove('collapsed');
                    header.classList.add('expanded');
                    itemsWrap.classList.remove('collapsed');
                    itemsWrap.classList.add('expanded');
                    itemsWrap.style.display = 'block';
                } else {
                    header.classList.remove('expanded');
                    header.classList.add('collapsed');
                    itemsWrap.classList.remove('expanded');
                    itemsWrap.classList.add('collapsed');
                    itemsWrap.style.display = 'none';
                }
            };
            header.addEventListener('click', toggle);

            // In Work Macros view, create second-level folders inside WRK for macros
            // sharing the same base name after the "wrk_" prefix.
            if (workOnly && String(group.prefix || '').toLowerCase() === 'wrk') {
                const subgroups = new Map(); // baseName -> [index]
                for (const idx of group.indices) {
                    const raw = String(userMacros[idx]?.name || '');
                    const lower = raw.toLowerCase();
                    let rest = raw;
                    const firstUnderscore = raw.indexOf('_');
                    if (lower.startsWith('wrk_') && firstUnderscore >= 0) {
                        rest = raw.slice(firstUnderscore + 1); // strip "wrk_"
                    } else if (firstUnderscore >= 0) {
                        rest = raw.slice(firstUnderscore + 1);
                    }
                    const secondUnderscore = rest.indexOf('_');
                    const baseName = (secondUnderscore > 0 ? rest.slice(0, secondUnderscore) : rest).trim() || 'wrk';
                    const key = baseName.toLowerCase();
                    if (!subgroups.has(key)) subgroups.set(key, { label: baseName, indices: [] });
                    subgroups.get(key).indices.push(idx);
                }

                const sortedSubgroups = Array.from(subgroups.values()).sort((a, b) =>
                    a.label.toLowerCase().localeCompare(b.label.toLowerCase())
                );

                for (const subgroup of sortedSubgroups) {
                    const subHeader = document.createElement('div');
                    subHeader.className = 'examples-v2-category macros-v2-header collapsed';
                    subHeader.textContent = `${subgroup.label} (${subgroup.indices.length})`;
                    subHeader.setAttribute('data-work-subfolder', subgroup.label);
                    try {
                        window.TestId?.setTestId?.(subHeader, `sidebar-tree-work-subgroup-${subgroup.label}`);
                    } catch (_) {}

                    const subItemsWrap = document.createElement('div');
                    subItemsWrap.className = 'macros-v2-items collapsed';
                    subItemsWrap.style.display = 'none';

                    const toggleSub = () => {
                        const collapsed = subHeader.classList.contains('collapsed');
                        if (collapsed) {
                            subHeader.classList.remove('collapsed');
                            subHeader.classList.add('expanded');
                            subItemsWrap.classList.remove('collapsed');
                            subItemsWrap.classList.add('expanded');
                            subItemsWrap.style.display = 'block';
                        } else {
                            subHeader.classList.remove('expanded');
                            subHeader.classList.add('collapsed');
                            subItemsWrap.classList.remove('expanded');
                            subItemsWrap.classList.add('collapsed');
                            subItemsWrap.style.display = 'none';
                        }
                    };
                    subHeader.addEventListener('click', toggleSub);

                    const localOrder = [...subgroup.indices].sort((ia, ib) => {
                        const aName = (displayNameMap[ia] || userMacros[ia]?.name || '').toLowerCase();
                        const bName = (displayNameMap[ib] || userMacros[ib]?.name || '').toLowerCase();
                        if (aName < bName) return -1;
                        if (aName > bName) return 1;
                        return ia - ib;
                    });

                    localOrder.forEach((idx) => {
                        const macro = userMacros[idx];
                        if (!macro) return;
                        const item = document.createElement('div');
                        item.className = 'examples-v2-item';
                        const macroGuid = typeof macro.guid === 'string' ? macro.guid.trim() : '';
                        if (macroGuid) {
                            item.dataset.macroGuid = macroGuid;
                            item.setAttribute('data-macro-guid', macroGuid);
                            try {
                                window.TestId?.setTestId?.(item, `sidebar-tree-macro-item-${macroGuid}`);
                            } catch (_) {}
                        } else {
                            try {
                                window.TestId?.setTestId?.(item, `sidebar-tree-macro-item-${idx}`);
                            } catch (_) {}
                        }
                        item.dataset.macroIndex = String(idx);
                        item.textContent = displayNameMap[idx] || macro.name || 'Macro';
                        item.setAttribute('onclick', 'window.onItemClick && window.onItemClick(this.dataset.macroGuid || this.dataset.macroIndex, true);');
                        subItemsWrap.appendChild(item);
                    });

                    itemsWrap.appendChild(subHeader);
                    itemsWrap.appendChild(subItemsWrap);
                    flattened.push(...subgroup.indices);
                }
            } else {
                const localOrder = [...group.indices].sort((ia, ib) => {
                    const aName = (displayNameMap[ia] || userMacros[ia]?.name || '').toLowerCase();
                    const bName = (displayNameMap[ib] || userMacros[ib]?.name || '').toLowerCase();
                    if (aName < bName) return -1;
                    if (aName > bName) return 1;
                    return ia - ib;
                });
                localOrder.forEach((idx) => {
                    const macro = userMacros[idx];
                    if (!macro) return;
                    const item = document.createElement('div');
                    item.className = 'examples-v2-item';
                    const macroGuid = typeof macro.guid === 'string' ? macro.guid.trim() : '';
                    if (macroGuid) {
                        item.dataset.macroGuid = macroGuid;
                        item.setAttribute('data-macro-guid', macroGuid);
                        try {
                            window.TestId?.setTestId?.(item, `sidebar-tree-macro-item-${macroGuid}`);
                        } catch (_) {}
                    } else {
                        try {
                            window.TestId?.setTestId?.(item, `sidebar-tree-macro-item-${idx}`);
                        } catch (_) {}
                    }
                    item.dataset.macroIndex = String(idx);
                    item.textContent = displayNameMap[idx] || macro.name || 'Macro';
                    item.setAttribute('onclick', 'window.onItemClick && window.onItemClick(this.dataset.macroGuid || this.dataset.macroIndex, true);');
                    itemsWrap.appendChild(item);
                });
                flattened.push(...localOrder);
            }

            fragment.appendChild(header);
            fragment.appendChild(itemsWrap);
        }

        // Render ungrouped items at top level (continue alphabetical order)
        if (!workOnly && ungrouped.length) {
            // Optional: keep ungrouped items as a flat list (no header) in V2 style
            ungrouped.forEach((idx) => appendV2Item(idx, null));
            flattened.push(...ungrouped);
        } else if (workOnly && !groupedPrefixes.length) {
            // Work view but no WRK_ macros found
            const emptyDiv = document.createElement('div');
            emptyDiv.className = 'empty-hint';
            emptyDiv.textContent = 'No work macros found. Use names starting with \"wrk_\".';
            fragment.appendChild(emptyDiv);
        }

        // Track GUID order for scroll/diagnostics
        this.#macroDisplayOrder = flattened
            .map((entryIndex) => {
                const guid = userMacros[entryIndex]?.guid;
                return typeof guid === 'string' && guid.trim() ? guid.trim() : null;
            })
            .filter(Boolean);

        return fragment;
    }

    /**
     * Generates individual macro items using DocumentFragment for better performance
     * @private
     * @param {Array} macros - Macros for this section
     * @param {number} current - Current selected index
     * @param {number} baseIndex - Base index for macro numbering
     * @returns {DocumentFragment} Generated DOM fragment with inline onclick handlers
     */
    #generateMacroItems(macros, current, baseIndex, order = null, displayNameMap = null) {
        // TASK-013 OPTIMIZATION: Use DocumentFragment instead of innerHTML string concatenation
        // Inline event handlers are preserved for compatibility with legacy consumers
        const fragment = document.createDocumentFragment();
        logWithTimestamp('[MacroTreeManager] generate items', { count: macros.length });

        const sequence = Array.isArray(order) ? order : macros.map((_, idx) => idx);

        for (let i = 0; i < sequence.length; i++) {
            const sourceIndex = sequence[i];
            const macro = macros[sourceIndex];
            if (!macro) continue;
            const globalIndex = baseIndex + sourceIndex;
            const isSelected = false; // Selection highlight removed (header reflects selection)
            const displayName = (displayNameMap && Object.prototype.hasOwnProperty.call(displayNameMap, sourceIndex))
                ? displayNameMap[sourceIndex]
                : macro.name;
            const escapedName = this.#escapeHtml(displayName);
            const isExample = macro.isExample || false;
            const isReadonly = macro.readonly || false;

            // Create tree item structure using DOM operations
            const itemDiv = document.createElement('div');
            itemDiv.className = `tree-item tree-item-macro ${isExample ? 'tree-item-example' : 'mac'}`;
            itemDiv.style.display = 'flex';
            itemDiv.style.alignItems = 'center';
            try {
                window.TestId?.setTestId?.(itemDiv, isExample ? `sidebar-tree-example-item-${globalIndex}` : `sidebar-tree-macro-item-${globalIndex}`);
            } catch (_) {}

            // Make focusable
            itemDiv.setAttribute('tabindex', '0');

            if (isExample) {
                // Examples have their own click handler and don't set current macro
                itemDiv.id = `example${globalIndex}`;
                itemDiv.setAttribute('onclick', `window.handleExampleClick(${globalIndex});`);
            } else {
                const macroGuid = typeof macro.guid === 'string' ? macro.guid.trim() : '';
                // User macros use the normal click handler
                itemDiv.id = `macros${globalIndex}`;
                if (macroGuid) {
                    itemDiv.dataset.macroGuid = macroGuid;
                    itemDiv.setAttribute('data-macro-guid', macroGuid);
                    try {
                        window.TestId?.setTestId?.(itemDiv, `sidebar-tree-macro-item-${macroGuid}`);
                    } catch (_) {}
                }
                itemDiv.dataset.macroIndex = String(globalIndex);
                itemDiv.setAttribute('onclick', 'window.onItemClick && window.onItemClick(this.dataset.macroGuid || this.dataset.macroIndex, true);');
            }

            if (!isReadonly) {
                itemDiv.setAttribute('draggable', 'true');
            }

            // Add icon
            if (!isExample) {
                const iconDiv = document.createElement('div');
                iconDiv.className = 'tree-item-icon';
                itemDiv.appendChild(iconDiv);
            }

            // Add name
            const nameDiv = document.createElement('div');
            nameDiv.className = 'tree-item-name';
            nameDiv.textContent = escapedName;
            itemDiv.appendChild(nameDiv);

            // Add autostart indicator (only for user macros)
            if (!isExample && macro.autostart === true) {
                const autostartDiv = document.createElement('div');
                autostartDiv.className = 'tree-item-autostart active';
                autostartDiv.textContent = 'A';
                itemDiv.appendChild(autostartDiv);
            }

            fragment.appendChild(itemDiv);
        }

        return fragment;
    }

    /**
     * Creates a collapsible folder node for a given prefix
     * @private
     * @param {string} prefix - Folder name (common macro prefix)
     * @param {number} count - Number of items inside the folder
     * @returns {HTMLElement} Folder node element with header and children container
     */
    #createFolderNodeForPrefix(prefix, count) {
        const node = document.createElement('div');
        node.className = 'tree-node agent-folder-node';
        node.setAttribute('data-folder-prefix', String(prefix));

        const header = document.createElement('div');
        header.className = 'tree-node-header';

        const expander = document.createElement('div');
        expander.className = 'tree-node-expand collapsed';
        expander.setAttribute('data-expanded', 'false');

        const title = document.createElement('div');
        title.className = 'tree-node-title';
        const nameSpan = document.createElement('span');
        // Examples-like header text: "prefix (count)"
        nameSpan.textContent = `${prefix} (${count})`;
        title.appendChild(nameSpan);

        const actions = document.createElement('div');
        actions.className = 'tree-node-actions';

        header.appendChild(expander);
        header.appendChild(title);
        header.appendChild(actions);

        const children = document.createElement('div');
        children.className = 'tree-node-children collapsed';

        // Toggle behavior
        const toggle = () => {
            const isExpanded = expander.classList.contains('expanded');
            if (isExpanded) {
                expander.classList.remove('expanded');
                expander.classList.add('collapsed');
                children.classList.remove('expanded');
                children.classList.add('collapsed');
            } else {
                expander.classList.remove('collapsed');
                expander.classList.add('expanded');
                children.classList.remove('collapsed');
                children.classList.add('expanded');
            }
        };
        header.addEventListener('click', (e) => {
            // Do not toggle if clicking on action buttons area
            if (e.target && e.target.closest && e.target.closest('.tree-node-actions')) return;
            toggle();
        });
        expander.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });

        node.appendChild(header);
        node.appendChild(children);
        return node;
    }

    /**
     * Adds simple ArrowUp/ArrowDown navigation across visible tree items
     * @private
     */
    #setupKeyboardNavigation() {
        try {
            const macrosContainer = this.#resolveSlotDomRefs()?.container || document.getElementById('macros-children');
            const containers = [
                macrosContainer,
                document.getElementById('examples-children'),
                document.getElementById('imported-vba-children'),
                document.getElementById('imported-js-children'),
            ].filter(Boolean);

            const onKey = this.#keyboardNavigationItemKeydownListener || ((e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                const target = e.target?.closest?.('.tree-item');
                if (!target) return;
                e.preventDefault();
                const parent = target.parentElement;
                const items = Array.from(parent.querySelectorAll('.tree-item')).filter(el => el.style.display !== 'none');
                const idx = items.indexOf(target);
                if (idx === -1) return;
                const nextIdx = e.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1);
                items[nextIdx]?.focus();
            });
            this.#keyboardNavigationItemKeydownListener = onKey;

            containers.forEach(c => c.addEventListener('keydown', onKey));

            // Left/Right on focused headers collapse/expand
            const onDocumentKeydown = this.#keyboardNavigationDocumentKeydownListener || ((e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                const header = document.activeElement?.closest?.('.tree-node-header');
                if (!header) return;
                e.preventDefault();
                const expander = header.querySelector('.tree-node-expand');
                if (!expander) return;
                const target = expander.getAttribute('data-target');
                const children = target ? document.getElementById(target) : null;
                if (!children) return;
                const expand = (e.key === 'ArrowRight');
                if (expand) {
                    expander.classList.remove('collapsed');
                    expander.classList.add('expanded');
                    children.classList.remove('collapsed');
                    children.classList.add('expanded');
                } else {
                    expander.classList.remove('expanded');
                    expander.classList.add('collapsed');
                    children.classList.remove('expanded');
                    children.classList.add('collapsed');
                }
            });
            this.#keyboardNavigationDocumentKeydownListener = onDocumentKeydown;
            document.addEventListener('keydown', onDocumentKeydown);
        } catch (_) {}
    }

    /**
     * Generates a macro section with header and items using DocumentFragment
     * @private
     * @param {string} title - Section title
     * @param {Array} macros - Macros for this section
     * @param {number} current - Current selected index
     * @param {number} baseIndex - Base index for macro numbering
     * @returns {DocumentFragment} Generated DOM fragment
     */
    #generateMacroSectionFragment(title, macros, current, baseIndex) {
        // TASK-013 OPTIMIZATION: Use DocumentFragment instead of string concatenation
        const fragment = document.createDocumentFragment();

        const sectionDiv = document.createElement('div');
        sectionDiv.className = 'tree-section';

        const headerDiv = document.createElement('div');
        headerDiv.className = 'tree-section-header';
        headerDiv.textContent = `${title} (${macros.length})`;
        sectionDiv.appendChild(headerDiv);

        const contentDiv = document.createElement('div');
        contentDiv.className = 'tree-section-content';

        const itemsFragment = this.#generateMacroItems(macros, current, baseIndex);
        contentDiv.appendChild(itemsFragment);

        sectionDiv.appendChild(contentDiv);
        fragment.appendChild(sectionDiv);

        return fragment;
    }

    /**
     * Gets status text for VBA state machine (TASK-041)
     * @private
     * @param {string} status - State: IDLE | SCANNING | SUCCESS | NOT_FOUND | ERROR
     * @returns {string} Status text with emoji
     */
    /**
     * Generates Document VBA content with state machine (TASK-041)
     * @private
     * @param {Array} documentVBA - Array of document VBA macro objects
     * @param {Object} state - Document VBA state machine object
     * @returns {DocumentFragment} Generated DOM fragment
     */
/**
     * Generates Document JS macros content (TASK-041: Full JS Macro Support)
     * @private
     * @param {Array} documentJS - Array of document JS macro objects
     * @returns {DocumentFragment} Generated DOM fragment
     */
    #generateDocumentJSContent(documentJS) {
        const fragment = document.createDocumentFragment();

        if (documentJS.length === 0) {
            const emptyDiv = document.createElement('div');
            emptyDiv.className = 'empty-hint';
            emptyDiv.innerHTML = 'No JS macros imported. Click 📂 to import or 🔄 to refresh.';
            fragment.appendChild(emptyDiv);
            return fragment;
        }

        // Generate Document JS macro items (executable, editable)
        documentJS.forEach((macro, index) => {
            const itemDiv = document.createElement('div');
            itemDiv.className = 'tree-item tree-item-macro tree-item-example';
            itemDiv.style.cssText = 'padding: 8px 12px; background: #e8f5e9; border-left: 3px solid #2e7d32; margin: 4px 0; border-radius: 3px;';

            // Macro icon
            const iconDiv = document.createElement('div');
            iconDiv.className = 'tree-item-icon example-icon';
            itemDiv.appendChild(iconDiv);

            // Macro name
            const nameDiv = document.createElement('div');
            nameDiv.className = 'tree-item-name';
            nameDiv.textContent = macro.name;
            nameDiv.style.cssText = 'color: #1b5e20; font-weight: bold;';
            itemDiv.appendChild(nameDiv);

            // Click to view
            itemDiv.setAttribute('onclick', `window.viewDocumentJSMacro(${index});`);

            fragment.appendChild(itemDiv);
        });

        return fragment;
    }

    /**
     * Generates combined JavaScript content (TASK-050: External + Document JS)
     * @private
     * @param {Array} documentJS - Array of document JS macros
     * @param {Array} externalJS - Array of external JS macros (from imported files)
     * @returns {DocumentFragment} Generated DOM fragment
     */
    #generateJavaScriptContent(documentJS, externalJS) {
        const fragment = document.createDocumentFragment();

        // If no macros at all, show empty message
        if (documentJS.length === 0 && externalJS.length === 0) {
            const emptyDiv = document.createElement('div');
            emptyDiv.className = 'tree-empty-message';
            emptyDiv.style.cssText = 'padding: 12px; color: #999; font-style: italic;';
            emptyDiv.textContent = 'No JS macros. Click 📂 to import from file or 🔄 to refresh from document.';
            fragment.appendChild(emptyDiv);
            return fragment;
        }

        // SECTION 1: External JS (imported from files) - Lighter green with blue accents
        if (externalJS.length > 0) {
            // Add section header
            const headerDiv = document.createElement('div');
            headerDiv.className = 'tree-item';
            headerDiv.style.cssText = 'background: #e1f5fe; font-weight: bold; padding: 8px 12px; margin: 4px 0; color: #01579b; border-radius: 3px; border-left: 3px solid #0288d1;';
            headerDiv.textContent = `📂 Imported Files (${externalJS.filter(m => !m.hasSourceCode).length})`;
            fragment.appendChild(headerDiv);

            // Render external JS items (file headers + macros)
            externalJS.forEach((item, index) => {
                if (!item.hasSourceCode) {
                    // File header
                    const fileHeaderDiv = document.createElement('div');
                    fileHeaderDiv.className = 'tree-item';
                    fileHeaderDiv.setAttribute('onclick', `window.showExternalJSInfo(${index});`);

                    const fileName = document.createElement('span');
                    fileName.className = 'tree-item-name';
                    fileName.textContent = `${item.fileName || item.name}`;

                    fileHeaderDiv.appendChild(fileName);

                    fragment.appendChild(fileHeaderDiv);
                } else {
                    // Individual macro
                    const macroDiv = document.createElement('div');
                    macroDiv.className = 'tree-item tree-item-macro';

                    const nameSpan = document.createElement('span');
                    nameSpan.className = 'tree-item-name';
                    nameSpan.textContent = `${item.name}`;

                    macroDiv.appendChild(nameSpan);

                    // Click to view
                    macroDiv.setAttribute('onclick', `window.viewExternalJSMacro(${index});`);

                    fragment.appendChild(macroDiv);
                }
            });
        }

        // SECTION 2: Document JS (from current document) - Darker green
        if (documentJS.length > 0) {
            // Add section header
            const headerDiv = document.createElement('div');
            headerDiv.className = 'tree-item';
            headerDiv.style.cssText = 'background: #e8f5e9; font-weight: bold; padding: 8px 12px; margin: 8px 0 4px 0; color: #2e7d32; border-radius: 3px; border-left: 3px solid #2e7d32;';
            headerDiv.textContent = `📄 Current Document (${documentJS.length})`;
            fragment.appendChild(headerDiv);

            // Render document JS items
            documentJS.forEach((macro, index) => {
                const itemDiv = document.createElement('div');
                itemDiv.className = 'tree-item tree-item-macro tree-item-example';
                itemDiv.style.cssText = 'padding: 8px 12px 8px 24px; background: #e8f5e9; border-left: 3px solid #2e7d32; margin: 2px 0; border-radius: 3px;';

                const nameDiv = document.createElement('div');
                nameDiv.textContent = `⚙️ ${macro.name}`;
                nameDiv.style.cssText = 'color: #1b5e20; font-weight: 500;';
                itemDiv.appendChild(nameDiv);

                // Click to view
                itemDiv.setAttribute('onclick', `window.viewDocumentJSMacro(${index});`);

                fragment.appendChild(itemDiv);
            });
        }

        return fragment;
    }

    #ensureGlobalWheelListener() {
        if (typeof window !== 'undefined' && window.explorerScrollManager) {
            return;
        }
        if (this.#globalWheelListener) return;
        const manager = this;
        this.#globalWheelListener = (event) => {
            const source = event.target instanceof Element ? event.target : null;
            if (!source) return;
            const container = source.closest('[data-tree-slot-container="macros"], #macros-children, #macros-children__legacy, [data-tree-slot-container="examples"], #examples-children, #examples-children__legacy, [data-tree-slot-container="external-scripts"], #external-scripts-children, #external-scripts-children__legacy');
            if (!container) return;
            if (container.classList.contains('ps')) {
                if (manager.#wheelDiagnostics.get(container) !== 'ps') {
                    const timestamp = new Date().toISOString();
                    console.error(`[MacroTreeManager] ${timestamp} wheel event ignored: PerfectScrollbar still active`, { id: container.id, classList: Array.from(container.classList) });
                    manager.#wheelDiagnostics.set(container, 'ps');
                }
                return;
            }
            const handler = manager.#ensureNativeWheelSupport(container);
            if (typeof handler !== 'function') {
                if (manager.#wheelDiagnostics.get(container) !== 'missing') {
                    const timestamp = new Date().toISOString();
                    console.error(`[MacroTreeManager] ${timestamp} wheel handler unavailable (possible stale bundle)`, { id: container.id, classList: Array.from(container.classList) });
                    manager.#wheelDiagnostics.set(container, 'missing');
                }
                return;
            }
            manager.#wheelDiagnostics.set(container, 'ok');
            handler.call(container, event);
        };
        window.addEventListener('wheel', this.#globalWheelListener, { passive: false, capture: true });
    }

    #ensureNativeWheelSupport(element) {
        if (!element) return null;
        if (typeof window !== 'undefined' && window.explorerScrollManager) {
            window.explorerScrollManager.ensureElement?.(element);
            return null;
        }
        const existing = this.#nativeWheelHandlers.get(element);
        if (existing) return existing;
        const onWheel = (event) => {
            try {
                let deltaY = event.deltaY;
                if (!Number.isFinite(deltaY) || deltaY === 0) return;
                if (event.deltaMode === 1) {
                    deltaY *= 16;
                } else if (event.deltaMode === 2) {
                    deltaY *= element.clientHeight || 100;
                }
                const previous = element.scrollTop;
                element.scrollTop += deltaY;
                if (element.scrollTop !== previous) {
                    event.preventDefault();
                    event.stopPropagation();
                }
            } catch (_) {}
        };
        element.addEventListener('wheel', onWheel, { passive: false, capture: true });
        element.addEventListener('wheel', onWheel, { passive: false });
        this.#nativeWheelHandlers.set(element, onWheel);
        return onWheel;
    }

    #resolveScrollbarElement(key, selector) {
        if (typeof document === 'undefined') return null;
        if (key && typeof selector === 'string') {
            const cached = this.#scrollElementCache.get(key);
            if (cached && cached.isConnected) return cached;
        }
        const direct = typeof selector === 'string'
            ? document.querySelector(selector)
            : selector;
        if (direct) {
            if (key && typeof selector === 'string') this.#scrollElementCache.set(key, direct);
            return direct;
        }

        if (!key) return null;

        const fallbackSelectors = [];
        switch (key) {
            case 'macros':
                fallbackSelectors.push('[data-tree-slot-container="macros"]', '#macros-children__legacy');
                break;
            case 'examples':
                fallbackSelectors.push('[data-tree-slot-container="examples"]', '#examples-children__legacy');
                break;
            case 'externalScripts':
                fallbackSelectors.push('[data-tree-slot-container="external-scripts"]', '#external-scripts-children__legacy');
                break;
            default:
                break;
        }
        for (const alt of fallbackSelectors) {
            const node = document.querySelector(alt);
            if (node) {
                this.#scrollElementCache.set(key, node);
                return node;
            }
        }
        this.#scrollElementCache.delete(key);
        return null;
    }

    #activateNativeScrollbar(target, key = null) {
        if (typeof document === 'undefined') return;
        const element = this.#resolveScrollbarElement(key, target);
        if (!element) return;
        if (key && this.#nativeScrollbarKeys.has(key)) {
            this.#ensureGlobalWheelListener();
        }
        this.#ensureNativeWheelSupport(element);
        element.classList.add('native-scroll-fallback');
        try {
            element.style.overflowY = 'auto';
            element.style.overflowX = 'hidden';
        } catch (_) {}
        if (typeof element.classList.remove === 'function') {
            element.classList.remove('ps');
        }
        try {
            element.querySelectorAll('.ps__rail-y, .ps__rail-x').forEach(node => node.remove());
        } catch (_) {}
    }

    #ensurePerfectScrollbarInstance(key, selector, config) {
        if (typeof document === 'undefined') return false;

        if (this.#shouldForceNativeScrollbar(key)) {
            if (this.#scrollInstances && this.#scrollInstances[key] && typeof this.#scrollInstances[key].destroy === 'function') {
                try {
                    this.#scrollInstances[key].destroy();
                } catch (_) {}
            }
            if (this.#scrollInstances) {
                delete this.#scrollInstances[key];
            }
            this.#activateNativeScrollbar(selector, key);
            return false;
        }

        if (typeof PerfectScrollbar === 'undefined') {
            this.#activateNativeScrollbar(selector, key);
            return false;
        }

        const element = this.#resolveScrollbarElement(key, selector);
        if (!element) return false;

        this.#scrollInstances = this.#scrollInstances || {};
        const options = config || this.#perfectScrollbarConfig || {
            suppressScrollX: true,
            suppressScrollY: false,
            wheelSpeed: 1,
            wheelPropagation: false,
            minScrollbarLength: 20
        };

        try {
            if (!this.#scrollInstances[key]) {
                this.#scrollInstances[key] = new PerfectScrollbar(element, options);
                window.debug?.info('MacroTree', `PerfectScrollbar initialized for ${key} view`);
            } else if (typeof this.#scrollInstances[key].update === 'function') {
                this.#scrollInstances[key].update();
            }
            element.classList.remove('native-scroll-fallback');
            try {
                element.style.removeProperty('overflow-y');
                element.style.removeProperty('overflow-x');
            } catch (_) {}
            return true;
        } catch (error) {
            window.debug?.error('MacroTree', `PerfectScrollbar init failed (${key}):`, error.message);
            this.#activateNativeScrollbar(element, key);
            return false;
        }
    }

    /**
     * Initializes PerfectScrollbar for menu areas
     * @private
     * @async
     * @returns {Promise<void>}
     */
    async #initializePerfectScrollbar() {
        const slotTargets = [
            { key: 'macros', selector: '#macros-children' },
            { key: 'examples', selector: '#examples-children' },
            { key: 'externalScripts', selector: '#external-scripts-children' }
        ];

        if (typeof window !== 'undefined' && window.explorerScrollManager) {
            slotTargets.forEach((target) => {
                const element = this.#resolveScrollbarElement(target.key, target.selector);
                window.explorerScrollManager.ensureElement?.(element);
            });
            return;
        }

        const forceNative = this.#resolveForceNativeExplorerScrollbars();

        if (forceNative) {
            window.debug?.info?.('MacroTree', 'Using native explorer scrollbars');
            this.#ensureGlobalWheelListener();
        }

        if (typeof PerfectScrollbar === 'undefined') {
            targets.forEach(target => this.#activateNativeScrollbar(target.selector, target.key));
            window.debug?.warn?.('MacroTree', 'PerfectScrollbar unavailable. Enabled native sidebar scrollbars.');
            return;
        }

        // TASK-118-FIX: Create separate PerfectScrollbar instances for each view
        // This ensures thumb size reflects ONLY the active view's content, not all views combined
        this.#perfectScrollbarConfig = {
            suppressScrollX: true,
            suppressScrollY: false,
            wheelSpeed: 1,
            wheelPropagation: false,
            minScrollbarLength: 20
        };

        this.#scrollInstances = this.#scrollInstances || {};
        targets.forEach(target => this.#ensurePerfectScrollbarInstance(target.key, target.selector, this.#perfectScrollbarConfig));
    }

    /**
     * Updates scroll menu instances
     * @private
     */
    #updateScrollMenu() {
        if (this.#scrollMenuUpdateScheduled) return;
        this.#scrollMenuUpdateScheduled = true;
        const run = () => {
            this.#scrollMenuUpdateScheduled = false;
            this.#updateScrollMenuNow();
        };
        try {
            requestAnimationFrame(run);
        } catch (_) {
            run();
        }
    }

    #updateScrollMenuNow() {
        const targets = [
            { key: 'macros', selector: '#macros-children' },
            { key: 'examples', selector: '#examples-children' },
            { key: 'externalScripts', selector: '#external-scripts-children' }
        ];

        if (typeof window !== 'undefined' && window.explorerScrollManager) {
            targets.forEach((target) => {
                const element = this.#resolveScrollbarElement(target.key, target.selector);
                window.explorerScrollManager.ensureElement?.(element);
            });
            return;
        }

        if (this.#resolveForceNativeExplorerScrollbars()) {
            this.#ensureGlobalWheelListener();
        }

        if (typeof PerfectScrollbar === 'undefined') {
            targets.forEach(target => this.#activateNativeScrollbar(target.selector, target.key));
            return;
        }

        this.#perfectScrollbarConfig = this.#perfectScrollbarConfig || {
            suppressScrollX: true,
            suppressScrollY: false,
            wheelSpeed: 1,
            wheelPropagation: false,
            minScrollbarLength: 20
        };

        this.#scrollInstances = this.#scrollInstances || {};

        targets.forEach(target => this.#ensurePerfectScrollbarInstance(target.key, target.selector, this.#perfectScrollbarConfig));

        // Batch a single update for all instances on next frame to avoid layout thrash
        const list = Object.values(this.#scrollInstances).filter(Boolean)
        if (list.length) {
            try {
                requestAnimationFrame(() => {
                    list.forEach((instance) => {
                        if (instance && typeof instance.update === 'function') {
                            try { instance.update() } catch (_) {}
                        }
                    })
                })
            } catch (_) {
                // Fallback to immediate single update per instance
                list.forEach((instance) => {
                    if (instance && typeof instance.update === 'function') {
                        try { instance.update() } catch (_) {}
                    }
                })
            }
        }
    }

    /**
     * Public method to update scroll menu (for legacy compatibility)
     */
    updateScrollMenu() {
        this.#updateScrollMenu();
    }

    /**
     * Sets up event listeners for window resize and keyboard accessibility
     * @private
     */
    #setupEventListeners() {
        if (this.#windowResizeListener || this.#treeActionKeydownListener) {
            return;
        }

        this.#windowResizeListener = () => {
            this.#updateScrollMenu();
        };
        try {
            if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
                window.addEventListener('resize', this.#windowResizeListener);
            }
        } catch (_) {}

        // METHOD 5: Keyboard accessibility for tree item buttons
        this.#treeActionKeydownListener = (event) => {
            // Check if focused element is a tree item action button
            const target = event.target;
            if (target && target.classList.contains('tree-item-action-btn')) {
                // Handle Enter or Space key
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    target.click();
                }
            }
        };
        try {
            document.addEventListener('keydown', this.#treeActionKeydownListener, { passive: true });
        } catch (_) {}
    }

    #subscribeToEventBus() {
        if (!this.#eventBus || this.#eventSubscriptions.length) {
            return;
        }
        const triggerToolbarUpdate = () => {
            try { window.updateToolbarButtons?.(); } catch (_) {}
        };
        const refreshMacrosView = (payload) => {
            triggerToolbarUpdate();
            try {
                const prevMacros = payload?.previous?.array;
                const nextMacros = payload?.next?.array;
                const macrosChanged = prevMacros !== nextMacros;
                const lengthChanged = (prevMacros?.length ?? 0) !== (nextMacros?.length ?? 0);

                if (!macrosChanged && !lengthChanged) {
                    return;
                }

                const maybePromise = this.updateMacrosMenu({ skipModuleViews: true });
                if (maybePromise && typeof maybePromise.then === 'function') {
                    maybePromise.catch((error) => console.error('[MacroTreeManager] Failed to refresh macros menu from event bus', error));
                }
            } catch (error) {
                console.error('[MacroTreeManager] Exception while refreshing macros menu from event bus', error);
            }
        };
        const subs = [
            this.#eventBus.subscribe('ui:macro:selected', triggerToolbarUpdate, { priority: 30 }),
            this.#eventBus.subscribe('state:userMacros', refreshMacrosView, { priority: 20 })
        ];
        this.#eventSubscriptions.push(...subs);
    }

    /**
     * Updates editor content when item is selected
     * @private
     * @param {number} index - Item index
     * @param {boolean} isMacro - True if macro
     */
    #updateEditorContent(index, isMacro) {
        try {
            const userMacros = this.#pluginState.getUserMacros();
            const item = userMacros[index];
            
            if (!item) {
                console.warn('MacroTree: No macro found at index:', index);
                return;
            }
            
            if (!window.editor) {
                console.warn('MacroTree: Editor not available');
                return;
            }

            if (window.macroDocumentService && typeof window.macroDocumentService.setActiveUserMacro === 'function') {
                window.macroDocumentService.setActiveUserMacro(index, { focus: true });
                return;
            }
            
            // Legacy: Set editor value with proper error handling
            window.isDisable = true;
            try {
                const value = item.value || '';
                console.log('MacroTree: Loading macro content:', { index, name: item.name, valueLength: value.length });
                window.editor.setValue(value, -1);
                window.editor.focus();
                window.editor.clearSelection();

                // TASK-059 ENHANCEMENT: Apply automatic syntax highlighting
                if (window.macroManager && window.macroManager.applyAutoSyntaxHighlighting) {
                    window.macroManager.applyAutoSyntaxHighlighting(index, value);
                }
            } finally {
                window.isDisable = false;
            }
        } catch (error) {
            console.error('MacroTree: Failed to update editor content:', error);
            // TASK-073: window.isDisable reset handled by finally block above
        }
    }

    /**
     * Escapes HTML characters
     * @private
     * @param {string} text - Text to escape
     * @returns {string} Escaped text
     */
    #escapeHtml(text) {
        // SECURITY: Prevent XSS by escaping HTML entities
        if (typeof $ !== 'undefined') {
            return $('<div/>').text(text).html();
        }
        
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Gets autostart style property based on OS
     * @private
     * @returns {string} Style property for vertical alignment
     */
    #getAutostartStyleProp() {
        // WORKAROUND: Different OS platforms require different vertical alignment
        if (navigator.userAgent.indexOf('Macintosh') !== -1) {
            return ' style="top : calc(50% - 6px) !important"';
        } else if (navigator.userAgent.indexOf('Linux') !== -1) {
            return ' style="top : calc(50% - 4px) !important"';
        }
        return '';
    }

    /**
     * Gets menu button image source based on theme
     * @private
     * @returns {string} Image source URL
     */
    #getMenuButtonImageSrc() {
        // UX: Always use high-contrast white dots to ensure visibility
        return `./modules/macros_ide/resources/img/dots_white.svg`;
    }

    /**
     * Disposes tree manager and cleans up PerfectScrollbar resources
     *
     * **MEMORY LEAK FIX:** Properly destroys PerfectScrollbar instances to prevent
     * memory leak. PerfectScrollbar creates event listeners and DOM modifications
     * that must be cleaned up when the component is destroyed.
     *
     * @public
     * @returns {void}
     */
    dispose() {
        try {
            if (this.#eventSubscriptions.length) {
                for (const sub of this.#eventSubscriptions) {
                    try { sub?.unsubscribe?.(); } catch (_) {}
                }
                this.#eventSubscriptions = [];
            }

            if (this.#windowResizeListener) {
                try { window.removeEventListener('resize', this.#windowResizeListener); } catch (_) {}
                this.#windowResizeListener = null;
            }

            if (this.#treeActionKeydownListener) {
                try { document.removeEventListener('keydown', this.#treeActionKeydownListener); } catch (_) {}
                this.#treeActionKeydownListener = null;
            }

            if (this.#keyboardNavigationItemKeydownListener) {
                try {
                    const macrosContainer = this.#resolveSlotDomRefs()?.container || document.getElementById('macros-children');
                    const containers = [
                        macrosContainer,
                        document.getElementById('examples-children'),
                        document.getElementById('imported-vba-children'),
                        document.getElementById('imported-js-children'),
                    ].filter(Boolean);
                    containers.forEach(c => c.removeEventListener('keydown', this.#keyboardNavigationItemKeydownListener));
                } catch (_) {}
                this.#keyboardNavigationItemKeydownListener = null;
            }

            if (this.#keyboardNavigationDocumentKeydownListener) {
                try { document.removeEventListener('keydown', this.#keyboardNavigationDocumentKeydownListener); } catch (_) {}
                this.#keyboardNavigationDocumentKeydownListener = null;
            }

            try { window.__MacroTreeGlobalKeybound = false; } catch (_) {}

            // Destroy PerfectScrollbar instances to prevent memory leaks
            // TASK-118-FIX: Destroy all view-specific scrollbar instances
            if (this.#globalWheelListener) {
                try {
                    window.removeEventListener('wheel', this.#globalWheelListener, { capture: true });
                } catch (_) {}
                this.#globalWheelListener = null;
            }

            if (this.#globalWheelListener) {
                try {
                    window.removeEventListener('wheel', this.#globalWheelListener, true);
                } catch (_) {}
                this.#globalWheelListener = null;
            }

            this.#wheelDiagnostics = new WeakMap();
            // Clear scroll instances object
            this.#scrollInstances = {};

            if (this.#treeRegistryDisposer) {
                try { this.#treeRegistryDisposer(); } catch (error) {
                    console.error('[MacroTreeManager] Tree registry disposer failed', error);
                }
                this.#treeRegistryDisposer = null;
            }

            this.#slotDomRefs = null;

            // Reset initialization flag
            this.#initialized = false;

            window.debug?.info('MacroTree', 'Macro tree cleanup complete');

        } catch (error) {
            window.debug?.error('MacroTree', 'Error during dispose:', error);
        }
    }

    /**
     * Debug helper for host-side lifecycle checks.
     * Returns lightweight metrics about internal scroll state.
     *
     * @returns {{scrollInstancesCount:number, hasGlobalWheelListener:boolean}}
     */
    getDebugState() {
        try {
            const keys = this.#scrollInstances && typeof this.#scrollInstances === 'object'
                ? Object.keys(this.#scrollInstances)
                : [];
            return {
                scrollInstancesCount: keys.length,
                hasGlobalWheelListener: !!this.#globalWheelListener
            };
        } catch (_) {
            return {
                scrollInstancesCount: 0,
                hasGlobalWheelListener: false
            };
        }
    }

}

// LEGACY COMPATIBILITY: Global registration and required window functions
if (typeof window !== 'undefined') {
    window.MacroTreeManager = MacroTreeManager;
    
    // Legacy: Provide original function names for backward compatibility
    window.updateMacrosMenu = function(options) {
        if (window.macroTreeManager) {
            window.macroTreeManager.updateMacrosMenu(options);
        }
    };

    // Optional debug helper for host-side lifecycle checks
    try {
        window.__macroTreeDebug = {
            getState() {
                try {
                    return window.macroTreeManager?.getDebugState?.() || { scrollInstancesCount: 0, hasGlobalWheelListener: false };
                } catch (_) {
                    return { scrollInstancesCount: 0, hasGlobalWheelListener: false };
                }
            }
        };
    } catch (_) {}

    function refreshTreeSlot(slotId, contextOverrides) {
        const treeHost = window.treeHostManager;
        const context = {
            pluginState: window.pluginState,
            macroManager: window.macroManager,
            ...(contextOverrides || {})
        };
        if (treeHost && typeof treeHost.updateSlot === 'function') {
            try {
                treeHost.updateSlot(slotId, context);
            } catch (_) {}
        }
        const view = window.ModuleViews && window.ModuleViews[slotId];
        if (view && typeof view.update === 'function') {
            try { view.update(context); } catch (_) {}
    }

}

    window.revealExternalVBASection = function() {
        if (window.macroTreeManager) {
            window.macroTreeManager.revealExternalVBASection();
        }
    };
    
    window.onItemClick = function(index, isMacro) {
        if (window.macroTreeManager) {
            window.macroTreeManager.handleItemClick(index, true);
            // TASK-049: Update toolbar button states after selection
            if (window.updateToolbarButtons) {
                window.updateToolbarButtons();
            }
        }
    };
    
    window.updateScrollMenu = function() {
        if (window.macroTreeManager && window.macroTreeManager.updateScrollMenu) {
            window.macroTreeManager.updateScrollMenu();
        }
    };
    
    // Title bar action
    window.collapseAllExplorerSections = function() {
        if (window.macroTreeManager && window.macroTreeManager.collapseAllSections) {
            window.macroTreeManager.collapseAllSections();
        }
    };
    window.expandAllExplorerSections = function() {
        if (window.macroTreeManager && window.macroTreeManager.expandAllSections) {
            window.macroTreeManager.expandAllSections();
        }
    };

    // Title 'More' menu
    window.showExplorerMoreMenu = function(ev) {
        try {
            // Remove existing
            document.querySelectorAll('.explorer-context-menu').forEach(m => m.remove());
            const menu = document.createElement('div');
            menu.className = 'explorer-context-menu';
            const rect = ev.currentTarget.getBoundingClientRect();
            menu.style.left = `${rect.left}px`;
            menu.style.top = `${rect.bottom + 4}px`;
            menu.innerHTML = `
              <div class="menu-item" onclick="window.collapseAllExplorerSections(); this.closest('.explorer-context-menu').remove();">Collapse All</div>
              <div class="menu-item" onclick="window.expandAllExplorerSections(); this.closest('.explorer-context-menu').remove();">Expand All</div>
              <div class="menu-item" onclick="window.updateMacrosMenu && window.updateMacrosMenu(); this.closest('.explorer-context-menu').remove();">Refresh All</div>
              <div class="menu-item" onclick="window.importVBAFromFile && window.importVBAFromFile(); this.closest('.explorer-context-menu').remove();">Import VBA…</div>
              <div class="menu-item" onclick="window.importJSFromFile && window.importJSFromFile(); this.closest('.explorer-context-menu').remove();">Import JS…</div>
            `;
            document.body.appendChild(menu);
            setTimeout(() => {
                document.addEventListener('click', function onDoc() {
                    menu.remove();
                    document.removeEventListener('click', onDoc);
                }, { once: true });
            }, 0);
        } catch(_) {}
    };

    window.refreshExamplesView = function() {
        try {
            const context = { pluginState: window.pluginState, macroManager: window.macroManager };
            if (window.ModuleViews?.examples?.update) {
                window.ModuleViews.examples.update(context);
            }
        } catch (error) {
            console.error('[Examples] Failed to refresh examples view', error);
        }
    };

    const getExamplesRoot = () => {
        return document.querySelector('[data-tree-slot-container="examples"]')
            || document.querySelector('[data-tree-slot="examples"]')
            || document.getElementById('examples-tree-node')
            || document.getElementById('examples-children');
    };

    const escapeCategorySelector = (value) => {
        if (typeof window !== 'undefined' && window.CSS && typeof window.CSS.escape === 'function') {
            return window.CSS.escape(value);
        }
        return String(value).replace(/(["\\])/g, '\\$1');
    };

    window.expandExamplesTree = function() {
        const applyStateAndRefresh = () => {
            try {
                const rootForState = document.querySelector('[data-tree-slot-container="examples"]')
                    || document.querySelector('[data-tree-slot="examples"]')
                    || document.getElementById('examples-children');
                window.ModuleViews?.examples?.storeExpansionState?.(rootForState);
            } catch (_) {}

            try {
                const expander = document.querySelector('[data-target="examples-children"]');
                const container = document.getElementById('examples-children');
                if (expander) {
                    expander.classList.remove('collapsed');
                    expander.classList.add('expanded');
                }
                if (container) {
                    container.classList.add('expanded');
                    container.classList.remove('collapsed');
                }
            } catch (_) {}

            refreshTreeSlot('examples');
        };

        try {
            if (window.ModuleViews?.examples?.expandAllIncludingUnloaded) {
                const result = window.ModuleViews.examples.expandAllIncludingUnloaded();
                if (result && typeof result.then === 'function') {
                    result.then(() => {
                        applyStateAndRefresh();
                    });
                    return;
                }
                if (result !== undefined) {
                    applyStateAndRefresh();
                    return;
                }
            } else if (window.ModuleViews?.examples?.expandAllCategories) {
                const changed = window.ModuleViews.examples.expandAllCategories();
                if (changed !== undefined) {
                    applyStateAndRefresh();
                    return;
                }
            }

            const root = getExamplesRoot();
            if (!root) return;

            const expander = document.querySelector('[data-target="examples-children"]');
            const container = document.getElementById('examples-children') || root;

            if (expander) {
                expander.classList.remove('collapsed');
                expander.classList.add('expanded');
            }

            container.classList.add('expanded');
            container.classList.remove('collapsed');

            root.querySelectorAll('.examples-category-header').forEach((header) => {
                header.classList.remove('collapsed');
                header.classList.add('expanded');
                const arrow = header.querySelector('.examples-category-arrow');
                if (arrow) arrow.textContent = '▼';
                const category = header.dataset.category || header.id?.replace(/^category-/, '');
                if (!category) return;
                const escaped = escapeCategorySelector(category);
                const items = root.querySelector(`.examples-category-items[data-category="${escaped}"]`)
                    || root.querySelector(`#category-items-${category}`);
                if (items) {
                    items.classList.add('expanded');
                    items.classList.remove('collapsed');
                    items.style.display = 'block';
                }
            });

            if (window.ModuleViews?.examples?.storeExpansionState) {
                window.ModuleViews.examples.storeExpansionState(root);
            }
            window.debug?.info('MacroTree', 'expandExamplesTree fallback applied');
            try { refreshTreeSlot('examples'); } catch (_) {}
        } catch (error) {
            console.warn('[Examples] expandExamplesTree failed', error?.message || error);
        }
    };

    window.collapseExamplesTree = function() {
        try {
            if (window.ModuleViews?.examples?.collapseAllCategories) {
                const changed = window.ModuleViews.examples.collapseAllCategories();
                if (changed) {
                    try {
                        const rootForState = document.querySelector('[data-tree-slot-container="examples"]')
                            || document.getElementById('examples-children');
                        window.ModuleViews.examples.storeExpansionState(rootForState);
                    } catch (_) {}
                    refreshTreeSlot('examples');
                    return;
                }
            }

            const root = getExamplesRoot();
            if (!root) return;

            const expander = document.querySelector('[data-target="examples-children"]');
            const container = document.getElementById('examples-children') || root;

            if (expander) {
                expander.classList.remove('expanded');
                expander.classList.add('collapsed');
            }

            container.classList.remove('expanded');
            container.classList.add('collapsed');

            root.querySelectorAll('.examples-category-header').forEach((header) => {
                header.classList.remove('expanded');
                header.classList.add('collapsed');
                const arrow = header.querySelector('.examples-category-arrow');
                if (arrow) arrow.textContent = '▶';
                const category = header.dataset.category || header.id?.replace(/^category-/, '');
                if (!category) return;
                const escaped = escapeCategorySelector(category);
                const items = root.querySelector(`.examples-category-items[data-category="${escaped}"]`)
                    || root.querySelector(`#category-items-${category}`);
                if (items) {
                    items.classList.remove('expanded');
                    items.classList.add('collapsed');
                    items.style.display = 'none';
                }
            });

            if (window.ModuleViews?.examples?.storeExpansionState) {
                window.ModuleViews.examples.storeExpansionState(root);
            }
            window.debug?.info('MacroTree', 'collapseExamplesTree fallback applied');
            try { refreshTreeSlot('examples'); } catch (_) {}
        } catch (error) {
            console.warn('[Examples] collapseExamplesTree failed', error?.message || error);
        }
    };

    // CRITICAL: Global handlers for example clicks
    // WARNING: These functions MUST exist or example buttons won't work!
    window.handleExampleClick = function(index) {
        window.debug?.debug('MacroTree', 'Example clicked:', index);
        if (window.pluginState && window.editor) {
            try {
                const examples = window.pluginState.getExamples()
                if (examples[index]) {
                    // Update state so header reflects example selection
                    try {
                        const state = window.pluginState.getState()
                        window.pluginState.updateState({
                            currentMode: 4,
                            examples: { ...(state.examples || {}), current: index }
                        })
                        // Refresh toolbar/header immediately
                        window.updateToolbarButtons && window.updateToolbarButtons()
                    } catch (_) {}

                    // Ensure editor is writable when viewing example code
                    try {
                        if (window.editor && typeof window.editor.clearReadOnlyMode === 'function') {
                            window.editor.clearReadOnlyMode()
                        }
                    } catch (_) {}

                    window.editor.setValue(examples[index].value || '', -1)
                    window.editor.focus()
                    window.editor.clearSelection()

                    if (!window.__suppressTabStick) {
                        try { window.tabBar?.openObject?.('example', index); } catch(_) {}
                    }
                    try { window.breadcrumb?.update?.(); } catch(_) {}
                }
            } catch (error) {
                window.debug?.error('MacroTree', 'Failed to show example', error);
            }
        }
    };
    
    // CRITICAL: Run example handler
    // WARNING: If this function is missing, example run buttons won't work!
    window.runExample = async function(index) {
        if (window.Trial && !window.Trial.enforce('runExample')) { return; }
        if (window.macroManager && window.pluginState) {
            try {
                const examples = window.pluginState.getExamples();
                if (examples[index]) {
                    await window.macroManager.executeExampleMacro(examples[index]);
                }
            } catch (error) {
                console.error('Failed to run example:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };
    
    // CRITICAL: Create new macro from example handler
    // WARNING: If this function is missing, example copy buttons won't work!
    window.createNewMacroFromExample = async function(index) {
        if (window.macroManager && window.pluginState && window.macroTreeManager) {
            try {
                const examples = window.pluginState.getExamples();
                if (examples[index]) {
                    // Create a new user macro based on the example
                    const example = examples[index];
                    const newMacro = {
                        name: `Copy of ${example.name.replace('[Examples] ', '').replace(/^\[.*?\] /, '')}`,
                        value: example.value,
                        autostart: false
                    };
                    const newIndex = window.pluginState.addMacro(newMacro);
                    if (window.macroTreeManager?.updateMacrosMenu) {
                        try { await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true }); } catch (refreshError) {
                            console.error('Failed to refresh macros after copying example:', refreshError);
                        }
                    }

                    // Select the new macro
                    if (window.onItemClick) {
                        const macros = window.pluginState.getUserMacros?.() || [];
                        const macro = macros[newIndex];
                        if (macro?.guid) {
                            window.onItemClick({ guid: macro.guid, index: newIndex }, true);
                        } else {
                            window.onItemClick({ index: newIndex }, true);
                        }
                    }
                }
            } catch (error) {
                console.error('Failed to create macro from example:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };

    // Create workbench macro from example (Examples Health Check / manual use)
    window.cloneExampleToWorkbench = async function(index) {
        if (!window.macroManager || !window.pluginState || !window.macroTreeManager) {
            return null;
        }
        try {
            const examples = window.pluginState.getExamples();
            if (!examples || !examples[index]) return;
            const example = examples[index];
            const category = example.category || 'Examples';
            const rawName = example.name || `Example_${index + 1}`;
            const cleanedName = rawName.replace(/^\[.*?\]\s*/, '').trim();
            const baseName = cleanedName || `Example_${index + 1}`;
            const newName = `WRK_examples_${category}_${baseName}`;

            const newMacro = {
                name: newName,
                value: example.value,
                autostart: false
            };

            const newIndex = window.pluginState.addMacro(newMacro);
            if (window.macroTreeManager?.updateMacrosMenu) {
                try {
                    await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });
                } catch (refreshError) {
                    console.error('Failed to refresh macros after cloning example to workbench:', refreshError);
                }
            }

            // Optionally select the new macro in the explorer
            if (window.onItemClick) {
                const macros = window.pluginState.getUserMacros?.() || [];
                const macro = macros[newIndex];
                if (macro?.guid) {
                    window.onItemClick({ guid: macro.guid, index: newIndex }, true);
                } else {
                    window.onItemClick({ index: newIndex }, true);
                }
            }
            return newName;
        } catch (error) {
            console.error('Failed to clone example to workbench:', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    };
    
    // Context menu handler for tree macro items
    window.showContextMenuForMacro = function(index, event) {
        if (window.contextMenuManager) {
            // Get button position for context menu
            const rect = event.target.getBoundingClientRect();
            const numericIndex = Number.parseInt(index, 10);
            const hasNumericIndex = !Number.isNaN(numericIndex) && numericIndex >= 0;
            const macros = window.pluginState?.getUserMacros?.() || [];
            const macro = hasNumericIndex ? macros[numericIndex] : null;
            const payload = macro?.guid ? { guid: macro.guid, index: hasNumericIndex ? numericIndex : null } : (hasNumericIndex ? numericIndex : null);
            window.contextMenuManager.show(rect.left, rect.bottom + 2, payload, 1);
            
            // Also update current selection
            if (window.onItemClick) {
                window.onItemClick(macro?.guid || (hasNumericIndex ? numericIndex : index), true);
            }
        }
    };
    
    // Run macro handler for tree macro items (user macros only)
    window.runMacro = async function(index) {
        if (window.Trial && !window.Trial.enforce('runMacro')) { return; }
        const numericIndex = Number.parseInt(index, 10);
        const hasNumericIndex = !Number.isNaN(numericIndex) && numericIndex >= 0;
        const macros = window.pluginState?.getUserMacros?.() || [];
        const macro = hasNumericIndex ? macros[numericIndex] : null;
        const payload = macro?.guid ? { guid: macro.guid, index: numericIndex } : (hasNumericIndex ? numericIndex : index);
        // Select the macro first
        if (window.onItemClick) {
            window.onItemClick(payload, true);
        }
        
        // Run the user macro using the manager directly
        if (window.macroManager && window.pluginState) {
            try {
                if (hasNumericIndex) {
                    window.pluginState.setCurrentMacro(numericIndex);
                    await window.macroManager.executeMacro(numericIndex);
                }
            } catch (error) {
                console.error('Failed to run macro:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };
    
    // CRITICAL: Create new macro handler for tree macro items
    // WARNING: If this function is missing, copy buttons won't work!
    window.createNewMacroFrom = async function(index) {
        const numericIndex = Number.parseInt(index, 10);
        const hasNumericIndex = !Number.isNaN(numericIndex) && numericIndex >= 0;
        const macros = window.pluginState?.getUserMacros?.() || [];
        const macro = hasNumericIndex ? macros[numericIndex] : null;
        const payload = macro?.guid ? { guid: macro.guid, index: numericIndex } : (hasNumericIndex ? numericIndex : index);
        // Select the macro first
        if (window.onItemClick) {
            window.onItemClick(payload, true);
        }

        // Create new macro based on current one using copy functionality
        if (window.contextMenuManager) {
            try {
                await window.contextMenuManager.handleCopy();
            } catch (error) {
                console.error('Failed to copy macro:', error);
            }
        }
    };
    
    // CRITICAL: Create completely new macro handler
    // WARNING: If this function is missing, the main + button won't work!
    window.createNewMacro = async function() {
        // Create new empty macro, select it, and show its template in the editor
        if (window.macroManager && window.macroTreeManager && window.pluginState) {
            try {
                const newIndex = await window.macroManager.createMacro();
                await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });

                // Set current selection and update editor view
                try { window.pluginState.setCurrentMacro(newIndex); } catch (e) {}
                const macros = window.pluginState.getUserMacros?.() || [];
                const macro = macros[newIndex];
                const payload = macro?.guid ? { guid: macro.guid, index: newIndex } : newIndex;
                if (window.onItemClick) {
                    window.onItemClick(payload, true);
                } else if (window.macroTreeManager && window.macroTreeManager.handleItemClick) {
                    window.macroTreeManager.handleItemClick(payload, true);
                }
            } catch (error) {
                console.error('Failed to create new macro:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };

    window.translateCurrentVBASelectionToJS = function() {
        try {
            if (!window.pluginState) {
                alert('No selection found. Please choose a VBA module first.');
                return;
            }
            const state = typeof window.pluginState.getState === 'function'
                ? window.pluginState.getState()
                : null;
            const currentIndex = state?.currentMode === 2
                ? state?.importedMacros?.current
                : -1;
            if (typeof currentIndex !== 'number' || currentIndex < 0) {
                alert('Select a VBA module in External Scripts → VBA before translating.');
                return;
            }
            window.translateVBAToJS(currentIndex);
        } catch (error) {
            console.error('[Toolbar] Failed to trigger VBA translation for current selection', error);
            alert('Translation failed to start. Check the console for details.');
        }
    };

    // TASK-051 Phase 3: Convert VBA to JavaScript handler
    // WARNING: If this function is missing, convert buttons won't work!
    window.convertVBAMacro = async function(index) {
        if (window.macroManager) {
            try {
                await window.macroManager.convertVBAMacro(index);
            } catch (error) {
                console.error('Failed to convert VBA macro:', error);
                alert(`Failed to convert macro: ${error.message}`);
            }
        }
    };

    // Run current macro handler for editor button
    window.runCurrentMacro = async function() {
        if (window.Trial && !window.Trial.enforce('runCurrentMacro')) { return; }
        // TASK-062: Enhanced error instrumentation for toolbar button
        try {
            console.log('[Toolbar] Run button clicked');

            // Check if button is disabled
            const runBtn = document.getElementById('toolbar-run-btn');
            if (runBtn && runBtn.disabled) {
                console.warn('[Toolbar] Run button is disabled - no macro selected');
                alert('Please select a macro first');
                return;
            }

            // Validate dependencies
            if (!window.macroManager) {
                throw new Error('MacroManager not initialized');
            }
            if (!window.pluginState) {
                throw new Error('PluginState not initialized');
            }

            // TASK-XXX: Auto-save macros before execution if changes exist
            try {
                const hasChanges = window.pluginState.haveMacrosChanged();
                if (hasChanges) {
                    console.log('[Toolbar] Changes detected - auto-saving before execution');
                    window.debug?.info('RunButton', 'Auto-saving macros before execution');
                    await window.macroManager.saveAll();
                    console.log('[Toolbar] Auto-save completed successfully');
                    window.debug?.info('RunButton', 'Auto-save completed before execution');
                }
            } catch (saveError) {
                // Save failed - log error and block execution to preserve data integrity
                console.error('[Toolbar] Auto-save before execution failed:', saveError);
                window.debug?.error('RunButton', 'Failed to save macros before execution', { error: saveError });
                alert('Failed to save changes before execution. Please save manually first.\n\nError: ' + saveError.message);
                return; // Block execution if save fails
            }

            // Run the currently selected macro
            const state = window.pluginState.getState();
            if (state.currentMode === 1 && state.userMacros.current >= 0) {
                console.log(`[Toolbar] Running user macro at index: ${state.userMacros.current}`);
                try {
                    await window.macroManager.executeMacro(state.userMacros.current);
                    console.log('[Toolbar] Run completed successfully');
                    try { window.editorCommandBridge?.resetHistory?.(); } catch (_) {}
                    toolbarLogging.summary('run-success', { kind: 'user', mode: state.currentMode, index: state.userMacros.current });
                } catch (error) {
                    toolbarLogging.summary('run-failed', { kind: 'user', mode: state.currentMode, index: state.userMacros.current, message: error?.message || String(error) });
                    throw error;
                }
            } else if (state.currentMode === 4 && state.examples.current >= 0) {
                const examples = window.pluginState.getExamples();
                const example = examples && examples[state.examples.current];
                if (!example) {
                    console.warn('[Toolbar] No example found to run');
                    alert('No example selected');
                } else {
                    console.log('[Toolbar] Running example from source:', example.name || '(unnamed)');
                    try {
                        await window.macroManager.executeExampleMacroFromSource(example);
                        console.log('[Toolbar] Example run completed successfully');
                        toolbarLogging.summary('run-success', { kind: 'example', mode: state.currentMode, name: example.name || null });
                    } catch (error) {
                        toolbarLogging.summary('run-failed', { kind: 'example', mode: state.currentMode, name: example.name || null, message: error?.message || String(error) });
                        throw error;
                    }
                }
            } else {
                console.warn('[Toolbar] No macro selected to run');
                alert('No macro selected');
            }
        } catch (error) {
            console.error('[Toolbar] Run button failed:', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            } else {
                alert(`Run failed: ${error.message}`);
            }
        }
    };

    // TASK-049: Additional toolbar button handlers
    window.debugCurrentMacro = async function() {
        // Debug functionality - placeholder for future implementation
        console.log('Debug macro functionality coming soon');
        alert('Debug functionality is not yet implemented');
    };

    window.copyCurrentMacro = async function() {
        // TASK-062: Enhanced error instrumentation for toolbar button
        try {
            console.log('[Toolbar] Copy button clicked');

            // Check if button is disabled
            const copyBtn = document.getElementById('toolbar-copy-btn');
            if (copyBtn && copyBtn.disabled) {
                console.warn('[Toolbar] Copy button is disabled - no macro selected');
                alert('Please select a macro first');
                return;
            }

            // Validate dependencies
            if (!window.macroManager) {
                throw new Error('MacroManager not initialized');
            }
            if (!window.pluginState) {
                throw new Error('PluginState not initialized');
            }

            // Copy the currently selected macro
            const state = window.pluginState.getState();
            if (state.currentMode === 1 && state.userMacros.current >= 0) {
                console.log(`[Toolbar] Copying macro at index: ${state.userMacros.current}`);
                await window.macroManager.copyMacro(state.userMacros.current);
                console.log('[Toolbar] Copy completed successfully');
            } else {
                console.warn('[Toolbar] No macro selected to copy');
                alert('No macro selected');
            }
        } catch (error) {
            console.error('[Toolbar] Copy button failed:', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            } else {
                alert(`Copy failed: ${error.message}`);
            }
        }
    };

    window.deleteCurrentMacro = async function() {
        // TASK-062: Enhanced error instrumentation for toolbar button
        try {
            console.log('[Toolbar] Delete button clicked');

            // Check if button is disabled
            const deleteBtn = document.getElementById('toolbar-delete-btn');
            if (deleteBtn && deleteBtn.disabled) {
                console.warn('[Toolbar] Delete button is disabled - no macro selected');
                alert('Please select a macro first');
                return;
            }

            // Validate dependencies
            if (!window.macroManager) {
                throw new Error('MacroManager not initialized');
            }
            if (!window.pluginState) {
                throw new Error('PluginState not initialized');
            }

            // Delete the currently selected macro with confirmation
            const state = window.pluginState.getState();
            if (state.currentMode === 1 && state.userMacros.current >= 0) {
                const userMacros = window.pluginState.getUserMacros();
                const currentMacro = userMacros[state.userMacros.current];
                if (currentMacro) {
                    console.log(`[Toolbar] Deleting macro "${currentMacro.name}" at index: ${state.userMacros.current}`);
                    const confirmed = confirm(`Delete macro "${currentMacro.name}"?`);
                    if (confirmed) {
                        await window.macroManager.deleteMacro(state.userMacros.current);
                        if (window.macroTreeManager?.updateMacrosMenu) {
                            try { await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true }); } catch (refreshError) {
                                console.error('[Toolbar] Failed to refresh macros menu after delete:', refreshError);
                            }
                        }
                        console.log('[Toolbar] Delete completed successfully');
                    } else {
                        console.log('[Toolbar] Delete cancelled by user');
                    }
                } else {
                    console.warn('[Toolbar] Current macro not found in array');
                    alert('Macro not found');
                }
            } else {
                console.warn('[Toolbar] No macro selected to delete');
                alert('No macro selected');
            }
        } catch (error) {
            console.error('[Toolbar] Delete button failed:', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            } else {
                alert(`Delete failed: ${error.message}`);
            }
        }
    };

    window.toggleAutostart = async function() {
        // TASK-062: Enhanced error instrumentation for toolbar button
        try {
            console.log('[Toolbar] Autostart checkbox clicked');

            // Check if checkbox is disabled
            const checkbox = document.getElementById('toolbar-autostart-checkbox');
            if (checkbox && checkbox.disabled) {
                console.warn('[Toolbar] Autostart checkbox is disabled - no macro selected');
                alert('Please select a macro first');
                return;
            }

            // Validate dependencies
            if (!window.macroManager) {
                throw new Error('MacroManager not initialized');
            }
            if (!window.pluginState) {
                throw new Error('PluginState not initialized');
            }

            // Toggle autostart for the currently selected macro
            const state = window.pluginState.getState();
            if (state.currentMode === 1 && state.userMacros.current >= 0) {
                const userMacros = window.pluginState.getUserMacros();
                const currentMacro = userMacros[state.userMacros.current];
                if (currentMacro) {
                    const newAutostartValue = !currentMacro.autostart;
                    console.log(`[Toolbar] Toggling autostart for "${currentMacro.name}": ${currentMacro.autostart} → ${newAutostartValue}`);
                    await window.macroManager.updateMacro(state.userMacros.current, {
                        autostart: newAutostartValue
                    });
                    // Update checkbox state
                    if (checkbox) {
                        checkbox.checked = newAutostartValue;
                    }
                    console.log('[Toolbar] Autostart toggle completed successfully');
                } else {
                    console.warn('[Toolbar] Current macro not found in array');
                    alert('Macro not found');
                }
            } else {
                console.warn('[Toolbar] No macro selected for autostart toggle');
                alert('No macro selected');
            }
        } catch (error) {
            console.error('[Toolbar] Autostart toggle failed:', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            } else {
                alert(`Autostart toggle failed: ${error.message}`);
            }
        }
    };

    // TASK-049: Update toolbar button states based on selection
    // TASK-062: Added logging for button state changes
    const toolbarLogging = (() => {
        try {
            const service = typeof window !== 'undefined' ? window.LogService : null;
            if (service && typeof service.createLogger === 'function') {
                const logger = service.createLogger('toolbar');
                return {
                    summary: (eventId, context) => {
                        try {
                            logger.summary(eventId, context, {
                                message: `[Toolbar] ${eventId}`,
                                level: 'INFO',
                                flushDelay: 200
                            });
                        } catch (_) {}
                    }
                };
            }
        } catch (_) {}
        return {
            summary: (eventId, context) => {
                try {
                    console.log(`[Toolbar] ${eventId}`, context);
                } catch (_) {}
            }
        };
    })();

    window.updateToolbarButtons = function() {
        if (!window.pluginState) return;

        const state = window.pluginState.getState();
        const hasUserMacroSelected = state.currentMode === 1 && state.userMacros.current >= 0;
        const hasExampleSelected = state.currentMode === 4 && state.examples.current >= 0;
        const hasMacroSelected = hasUserMacroSelected || hasExampleSelected;

        // Get toolbar buttons (excluding debug which is permanently disabled)
        const runBtn = document.getElementById('toolbar-run-btn');
        const saveBtn = document.getElementById('toolbar-save-btn');
        const copyBtn = document.getElementById('toolbar-copy-btn');
        const renameBtn = document.getElementById('toolbar-rename-btn');
        const deleteBtn = document.getElementById('toolbar-delete-btn');
        const autostartCheckbox = document.getElementById('toolbar-autostart-checkbox');

        // Enable/disable buttons based on selection and trial expiry
        const trialExpired = !!(window.Trial && window.Trial.isExpired && window.Trial.isExpired());
        if (runBtn) {
            runBtn.disabled = trialExpired || !hasMacroSelected;
        }
        if (copyBtn) {
            copyBtn.disabled = !hasMacroSelected;
        }
        if (saveBtn) {
            saveBtn.disabled = trialExpired;
        }
        if (renameBtn) {
            renameBtn.disabled = !hasMacroSelected;
        }
        if (deleteBtn) {
            deleteBtn.disabled = trialExpired || !hasMacroSelected;
        }
        if (autostartCheckbox) {
            // Autostart only applies to user macros (mode 1)
            autostartCheckbox.disabled = trialExpired || !hasUserMacroSelected;
            // Update checkbox state
            if (hasUserMacroSelected) {
                const userMacros = window.pluginState.getUserMacros();
                const currentMacro = userMacros[state.userMacros.current];
                autostartCheckbox.checked = currentMacro && currentMacro.autostart;
            } else {
                autostartCheckbox.checked = false;
            }
        }

        toolbarLogging.summary('button-state', {
            mode: state.currentMode,
            currentIndex: state.userMacros.current,
            hasMacroSelected,
            trialExpired,
            run: runBtn ? !runBtn.disabled : null,
            copy: copyBtn ? !copyBtn.disabled : null,
            save: saveBtn ? !saveBtn.disabled : null,
            rename: renameBtn ? !renameBtn.disabled : null,
            delete: deleteBtn ? !deleteBtn.disabled : null,
            autostartEnabled: autostartCheckbox ? !autostartCheckbox.disabled : null,
            autostartChecked: autostartCheckbox ? !!autostartCheckbox.checked : null
        });

        // TASK-065: Update toolbar name display for ALL object types
        const macroNameDisplay = document.getElementById('toolbar-macro-name');
        if (macroNameDisplay) {
            let displayName = '';
            let displayPrefix = '';
            let isPlaceholder = false;

            // User Macros (mode 1)
            if (state.currentMode === 1 && state.userMacros.current >= 0) {
                const userMacros = window.pluginState.getUserMacros();
                const currentMacro = userMacros[state.userMacros.current];
                if (currentMacro && currentMacro.name) {
                    displayName = currentMacro.name;
                    displayPrefix = '📄 ';
                } else {
                    isPlaceholder = true;
                }
            }
            // External VBA (mode 2)
            else if (state.currentMode === 2 && state.importedMacros.current >= 0) {
                const externalVBA = window.pluginState.getImportedMacrosByType('external-vba');
                if (externalVBA && externalVBA[state.importedMacros.current]) {
                    const vbaMacro = externalVBA[state.importedMacros.current];
                    displayName = vbaMacro.name || 'VBA Module';
                    displayPrefix = '🔷 VBA: ';
                    // Add file source if available
                    if (vbaMacro.fileName) {
                        displayName += ` (${vbaMacro.fileName})`;
                    }
                } else {
                    isPlaceholder = true;
                }
            }
            // Document JS (mode 3)
            else if (state.currentMode === 3 && state.importedMacros.current >= 0) {
                const documentJS = window.pluginState.getImportedMacrosByType('document-js');
                if (documentJS && documentJS[state.importedMacros.current]) {
                    const jsMacro = documentJS[state.importedMacros.current];
                    displayName = jsMacro.name || 'Document JS';
                    displayPrefix = '📜 JS: ';
                } else {
                    isPlaceholder = true;
                }
            }
            // Examples (mode 4)
            else if (state.currentMode === 4 && state.examples.current >= 0) {
                const examples = window.pluginState.getExamples();
                if (examples && examples[state.examples.current]) {
                    const example = examples[state.examples.current];
                    displayName = example.name || 'Example';
                    displayPrefix = '💡 Example: ';
                    // Add category if available
                    if (example.category) {
                        displayName = `${example.category} / ${displayName}`;
                    }
                } else {
                    isPlaceholder = true;
                }
            }
            // External JS (mode 5) - TASK-066-FIX
            else if (state.currentMode === 5 && state.importedMacros.current >= 0) {
                const externalJS = window.pluginState.getImportedMacrosByType('external-js');
                if (externalJS && externalJS[state.importedMacros.current]) {
                    const jsMacro = externalJS[state.importedMacros.current];
                    displayName = jsMacro.name || 'External JS';
                    displayPrefix = '📜 JS: ';
                    // Add file source if available
                    if (jsMacro.fileName) {
                        displayName += ` (${jsMacro.fileName})`;
                    }
                } else {
                    isPlaceholder = true;
                }
            } else {
                isPlaceholder = true;
            }

            if (isPlaceholder || !displayName) {
                displayName = 'r7-consult.ru';
                displayPrefix = '';
                macroNameDisplay.classList.add('placeholder');
            } else {
                macroNameDisplay.classList.remove('placeholder');
            }

            macroNameDisplay.textContent = displayPrefix + displayName;
            console.log(`[Toolbar] Object name updated: ${displayPrefix}${displayName}`);
        }
    };

    // =========================================================================
    // LAZY LOADING HANDLERS - Category On-Demand Loading
    // =========================================================================

    /**
     * Loads example category on user click (lazy loading)
     * @param {string} categoryName - Category name to load
     */
    window.loadCategoryExamples = async function(categoryName) {
        if (window.macroTreeManager) {
            try {
                // Force immediate refresh so loading indicator displays
                const context = { pluginState: window.pluginState, macroManager: window.macroManager };
                window.ModuleViews?.examples?.update?.(context);
                await window.macroTreeManager.loadCategoryExamples(categoryName);
                refreshTreeSlot('examples');
            } catch (error) {
                console.error(`Failed to load category ${categoryName}:`, error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };

    /**
     * Toggles category expand/collapse state
     * @param {string} categoryName - Category name to toggle
     */
    window.toggleCategoryExpand = function(categoryName) {
        if (window.macroTreeManager) {
            try {
                window.macroTreeManager.toggleCategoryExpand(categoryName);
                const examplesRoot = document.querySelector('[data-tree-slot-container="examples"]')
                    || document.getElementById('examples-children');
                window.ModuleViews?.examples?.storeExpansionState?.(examplesRoot);
                refreshTreeSlot('examples');
            } catch (error) {
                console.error(`Failed to toggle category ${categoryName}:`, error);
            }
        }
    };

    // =========================================================================
    // TASK-036: IMPORTED MACROS HANDLERS
    // =========================================================================

    /**
     * Views imported macro in editor (read-only)
     * @param {number} fileIndex - File index
     * @param {number} macroIndex - Macro index within file
     */
    window.viewImportedMacro = function(fileIndex, macroIndex) {
        if (window.pluginState && window.editor) {
            try {
                const files = window.pluginState.getImportedFiles();
                const file = files[fileIndex];
                if (file && file.macros[macroIndex]) {
                    const macro = file.macros[macroIndex];
                    // TASK-073: Use try/finally to ensure window.isDisable is always reset
                    window.isDisable = true;
                    try {
                        window.editor.setValue(macro.value, -1);
                        window.editor.focus();
                        window.editor.clearSelection();
                    } finally {
                        window.isDisable = false;
                    }
                }
            } catch (error) {
                window.debug?.error('MacroTree', 'Failed to view imported macro', error);
            }
        }
    };

    /**
     * Runs imported macro
     * @param {number} fileIndex - File index
     * @param {number} macroIndex - Macro index within file
     */
    window.runImportedMacro = async function(fileIndex, macroIndex) {
        if (window.macroManager) {
            try {
                await window.macroManager.executeImportedMacro(fileIndex, macroIndex);
            } catch (error) {
                console.error('Failed to run imported macro:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };

    /**
     * Copies imported macro to user macros
     * @param {number} fileIndex - File index
     * @param {number} macroIndex - Macro index within file
     */
    window.copyImportedMacroToUser = async function(fileIndex, macroIndex) {
        if (window.macroManager && window.macroTreeManager) {
            try {
                const newIndex = await window.macroManager.copyImportedMacroToUser(fileIndex, macroIndex);
                await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });
                refreshTreeSlot('external-scripts');

                // Select the new macro
                if (window.onItemClick) {
                    const macros = window.pluginState.getUserMacros?.() || [];
                    const macro = macros[newIndex];
                    if (macro?.guid) {
                        window.onItemClick({ guid: macro.guid, index: newIndex }, true);
                    } else {
                        window.onItemClick({ index: newIndex }, true);
                    }
                }
            } catch (error) {
                console.error('Failed to copy imported macro:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };

    /**
     * Removes imported file (DEPRECATED - use removeImportedJSFile)
     * @param {number} fileIndex - File index to remove
     */
    window.removeImportedFile = async function(fileIndex) {
        console.warn('removeImportedFile is deprecated, use removeImportedJSFile');
        await window.removeImportedJSFile(fileIndex);
    };

    // =========================================================================
    // TASK-041: UNIFIED IMPORTED MACROS HANDLERS (VBA + JS)
    // =========================================================================

    // -------------------- External VBA Handlers --------------------

    /**
     * Shows External VBA file metadata in alert (TASK-041)
     * @param {number} index - Macro index in unified array
     */
    window.showExternalVBAInfo = function(index) {
        if (window.pluginState) {
            const externalVBA = window.pluginState.getImportedMacrosByType('external-vba');
            const macro = externalVBA[index];
            if (macro) {
                const modules = externalVBA.filter(m => (m.fileName || m.name) === (macro.fileName || macro.name) && m.hasSourceCode);
                alert(`VBA File: ${macro.fileName || macro.name}\n\nSize: ${Math.round((macro.vbaSize||0)/1024)} KB\nImported: ${new Date(macro.importDate).toLocaleString()}\nModules: ${modules.length}\n\nTip: Click module rows below to view code in read-only mode.`);
            }
        }
    };

    /**
     * Triggers external VBA file import via file picker (TASK-041)
     */
    window.importVBAFromFile = function() {
        document.getElementById('vbaFileInput')?.click();
    };

    /**
     * Triggers external JS file import via file picker (TASK-050)
     * @global
     * @function importJSFromFile
     */
    window.importJSFromFile = function() {
        document.getElementById('jsFileInput')?.click();
    };

    /**
     * Removes an external VBA file from imported macros (TASK-041)
     * @param {number} index - Index in the filtered external-vba array
     */
    window.removeImportedVBAFile = async function(index) {
	        const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
        if (useRefactor && window.macroManager) {
            try {
                await window.macroManager.removeImportedVBAFile(index);
                if (window.macroTreeManager) {
                    await window.macroTreeManager.updateMacrosMenu();
                }
                refreshTreeSlot('external-scripts');
            } catch (error) {
                console.error('Failed to remove VBA file (refactor path):', error);
            }
            return;
        }

        if (window.pluginState && window.macroManager) {
            try {
                const externalVBA = window.pluginState.getImportedMacrosByType('external-vba');
                const macro = externalVBA[index];
                if (!macro) return;

                // Find this macro in the unified array using GUID
                const allImported = window.pluginState.getImportedMacros();
                const unifiedIndex = allImported.findIndex(m => m.guid === macro.guid);

                if (unifiedIndex !== -1) {
                    // Remove from state
                    window.pluginState.removeImportedMacro(unifiedIndex);

                    // Update localStorage
                    const remainingVBA = window.pluginState.getImportedMacrosByType('external-vba');
                    localStorage.setItem('macros_plugin_imported_macros', JSON.stringify(remainingVBA));

                    // Refresh tree UI
                    if (window.macroTreeManager) {
                        await window.macroTreeManager.updateMacrosMenu();
                    }
                    refreshTreeSlot('external-scripts');
                }
            } catch (error) {
                console.error('Failed to remove VBA file:', error);
            }
        }
    };

    // -------------------- Document VBA Handlers --------------------

// -------------------- External VBA Handlers --------------------

    /**
     * Views External (imported) VBA module in read-only mode
     * @param {number} index - Index in the filtered external-vba array
     */
    window.viewExternalVBAMacro = function(index) {
        if (window.pluginState && window.editor) {
            // Ensure external VBA never reuses an active user macro model.
            // This keeps MacroDocumentService-owned models isolated from
            // read-only VBA views so user macro buffers aren't overwritten.
            try {
                const svc = window.macroDocumentService;
                if (svc && typeof svc.clearActiveMacro === 'function') {
                    svc.clearActiveMacro({ reason: 'external-vba-view', focus: false });
                }
            } catch (_) {}

            // TASK-066-FIX: Update state to trigger toolbar name display
            window.pluginState.updateState({ currentMode: 2, importedMacros: { current: index } });

            const externalVBA = window.pluginState.getImportedMacrosByType('external-vba');
            const macro = externalVBA[index];
            if (macro && macro.hasSourceCode) {
                const baseLabel = `${macro.fileName || 'External'} • ${macro.name}`;
                const warnings = Array.isArray(macro.metaWarnings) ? macro.metaWarnings : []
                const noSource = warnings.indexOf('decoder:no-source') !== -1
                const hasAnyText = !!(macro.value || macro.valueRaw || macro.valueReconstructed || macro.valueProcedures)

                if (noSource && !hasAnyText && window.editor && typeof window.editor.setVBAReadOnlyMode === 'function') {
                    const version = macro.decoderVersion || (window.VBAExtractor && window.VBAExtractor.DECODER_VERSION) || 'unknown'
                    const cp = macro.decoderCodePage || ''
                    const noteLines = [
                        `' NOTE: VBA source code could not be recovered for this module in the browser environment.'`,
                        `' Decoder version: ${version}${cp ? ', CodePage=' + cp : ''}'`,
                        `' Module: ${macro.name || '(unnamed)'}'`,
                        `' The underlying VBA stream may contain only compiled P-code or an unsupported layout.'`
                    ]
                    const label = `${baseLabel} • Decoder note`
                    window.editor.setVBAReadOnlyMode(noteLines.join('\\n'), label)
                } else {
                    // View mode defaulting policy:
                    // - If explicit localStorage mode set, honor it
                    // - Else if damaged (metaRedactions>0) and procedures-only exists, prefer procedures
                    // - Else if damaged and reconstructed exists, prefer reconstructed
                    // - Else prefer sanitized
                    const lsMode = (typeof localStorage !== 'undefined') ? localStorage.getItem('vba_view_mode') : null
                    let mode = lsMode
                    if (!mode) {
                        if ((macro.metaRedactions || 0) > 0 && macro.valueProcedures) mode = 'procedures'
                        else if ((macro.metaRedactions || 0) > 0 && macro.valueReconstructed) mode = 'reconstructed'
                        else mode = 'sanitized'
                    }
                    if (!['procedures','reconstructed','sanitized','raw'].includes(mode)) mode = 'procedures'

                    let codeToShow = macro.value
                    let suffix = '• Sanitized'
                    if (mode === 'raw') { codeToShow = macro.valueRaw || macro.value; suffix = '• Raw' }
                    else if (mode === 'reconstructed') { codeToShow = macro.valueReconstructed || macro.value; suffix = '• Reconstructed' }
                    else if (mode === 'procedures') { codeToShow = macro.valueProcedures || macro.valueReconstructed || macro.value; suffix = '• Procedures' }

                    const red = Number(macro.metaRedactions || 0)
                    const redNote = (mode === 'reconstructed' && red > 0) ? ` (redactions: ${red})` : ''
                    const label = `${baseLabel} ${suffix}${redNote}`
                    window.editor.setVBAReadOnlyMode(codeToShow, label)
                }
            }

            // TASK-066-FIX: Refresh toolbar to show VBA module name
            if (window.updateToolbarButtons) window.updateToolbarButtons();
            try { window.breadcrumb?.update?.(); } catch(_) {}
            if (!window.__suppressTabStick) {
                try { window.tabBar?.openObject?.('external-vba', index); } catch(_) {}
            }
        }
    };

    // Toggle sanitized/raw VBA view and re-open current external VBA tab if active
    window.toggleVbaSanitizedView = function () {
        try {
            const key = 'vba_show_sanitized'
            const cur = (typeof localStorage !== 'undefined') ? localStorage.getItem(key) : null
            const next = (cur === 'false') ? 'true' : 'false'
            if (typeof localStorage !== 'undefined') localStorage.setItem(key, next)
            const st = window.pluginState?.getState?.()
            if (st?.currentMode === 2 && Number.isInteger(st?.importedMacros?.current) && st.importedMacros.current >= 0) {
                window.viewExternalVBAMacro(st.importedMacros.current)
            }
            window.debug?.info?.('VBAView', `Sanitized view set to ${next}`)
        } catch (e) {}
    }

    // Cycle view mode: procedures -> reconstructed -> sanitized -> raw -> procedures
    window.toggleVbaViewMode = function () {
        try {
            const key = 'vba_view_mode'
            const cur = (typeof localStorage !== 'undefined') ? localStorage.getItem(key) : null
            const order = ['procedures','reconstructed','sanitized','raw']
            const idx = Math.max(0, order.indexOf(cur))
            const next = order[(idx + 1) % order.length]
            if (typeof localStorage !== 'undefined') localStorage.setItem(key, next)
            const st = window.pluginState?.getState?.()
            if (st?.currentMode === 2 && Number.isInteger(st?.importedMacros?.current) && st.importedMacros.current >= 0) {
                window.viewExternalVBAMacro(st.importedMacros.current)
            }
            window.debug?.info?.('VBAView', `Mode set to ${next}`)
        } catch (_) {}
    }

    window.setVbaViewMode = function (mode) {
        try {
            const allowed = ['procedures','reconstructed','sanitized','raw']
            if (!allowed.includes(mode)) return
            localStorage.setItem('vba_view_mode', mode)
            const st = window.pluginState?.getState?.()
            if (st?.currentMode === 2 && Number.isInteger(st?.importedMacros?.current) && st.importedMacros.current >= 0) {
                window.viewExternalVBAMacro(st.importedMacros.current)
            }
        } catch (_) {}
    }

    /**
     * Translates External VBA module to JavaScript (TASK-059)
     * @param {number} index - Index in the filtered external-vba array
     */
    window.translateVBAToJS = async function(index) {
        try {
            console.log('[Toolbar] Translate VBA-to-JS button clicked for index:', index);

            // TASK-063 Phase 2: Comprehensive dependency validation
            console.log('[Toolbar] Validating dependencies...');

            // Check MacroManager
            if (!window.macroManager) {
                console.error('[Toolbar] MacroManager not initialized');
                throw new Error('MacroManager not initialized. Please reload the plugin.');
            }
            console.log('[Toolbar]   - MacroManager: OK');

            // Check PluginState
            if (!window.pluginState) {
                console.error('[Toolbar] PluginState not initialized');
                throw new Error('PluginState not initialized. Please reload the plugin.');
            }
            console.log('[Toolbar]   - PluginState: OK');

            // Check AIStorage (TASK-063: Critical for translation)
            if (!window.AIStorage) {
                console.error('[Toolbar] AIStorage not initialized');
                alert('AI Storage system not initialized. Please reload the plugin.');
                return;
            }
            console.log('[Toolbar]   - AIStorage: OK');

            // Check OpenAIProvider (TASK-063: Critical for translation)
            if (!window.OpenAIProvider) {
                console.error('[Toolbar] OpenAIProvider not loaded');
                alert('OpenAI Provider not loaded. Please reload the plugin.');
                return;
            }
            console.log('[Toolbar]   - OpenAIProvider: OK');

            // Get VBA macro
            const externalVBA = window.pluginState.getImportedMacrosByType('external-vba');
            console.log('[Toolbar]   - External VBA macros count:', externalVBA?.length || 0);

            const macro = externalVBA[index];
            if (!macro) {
                console.error('[Toolbar] VBA module not found at index:', index);
                throw new Error(`VBA module not found at index ${index}`);
            }
            console.log('[Toolbar]   - VBA module found:', macro.name);

            // Validate macro has source code
            if (!macro.hasSourceCode) {
                console.warn('[Toolbar] VBA module has no source code:', macro.name);
                alert(`VBA module "${macro.name}" has no source code to translate.`);
                return;
            }
            console.log('[Toolbar]   - Source code available: YES');

            if (!macro.value || macro.value.trim().length === 0) {
                console.warn('[Toolbar] VBA module has empty source code:', macro.name);
                alert(`VBA module "${macro.name}" is empty. Nothing to translate.`);
                return;
            }
            console.log('[Toolbar]   - Source code length:', macro.value.length);

            console.log('[Toolbar] All dependencies validated, calling translation method...');

            // Call macro manager's translation method
            await window.macroManager.translateVBAModuleToJS(macro, index);

            console.log('[Toolbar] Translation method completed successfully');

            await window.macroTreeManager?.updateMacrosMenu();
            refreshTreeSlot('external-scripts');

        } catch (error) {
            console.error('[Toolbar] Translate VBA-to-JS button failed:', error);
            console.error('[Toolbar] Error details:', {
                name: error.name,
                message: error.message,
                stack: error.stack
            });

            // User-friendly error messages
            let userMessage = 'Translation failed: ';
            if (error.message.includes('not initialized')) {
                userMessage += error.message;
            } else if (error.message.includes('not found')) {
                userMessage += error.message;
            } else if (error.message.includes('API key')) {
                userMessage += 'OpenAI API key issue. Please check Settings.';
            } else {
                userMessage += error.message;
            }

            alert(userMessage);
        }
    };

    // Agentic: Convert External VBA module to JS macro in My Macros.
    // If an implementation already exists (from external-scripts plugin),
    // do not override it so that logging remains consistent.
    if (typeof window.convertExternalVBAModuleToMacroAgent !== 'function') {
        window.convertExternalVBAModuleToMacroAgent = async function(index) {
            try {
                if (!window.AgentJobs || typeof window.AgentJobs.startJob !== 'function' || typeof window.AgentJobs.getJob !== 'function') {
                    alert('AI agent jobs are not available. Please reload the plugin or enable developer mode.');
                    return;
                }
                if (!window.pluginState) {
                    alert('PluginState not initialized. Please reload the plugin.');
                    return;
                }
                const externalVBA = window.pluginState.getImportedMacrosByType('external-vba');
                const macro = externalVBA && externalVBA[index];
                if (!macro) {
                    alert('VBA module not found. Please refresh and try again.');
                    return;
                }
                if (!macro.hasSourceCode || !macro.value || !macro.value.trim().length) {
                    alert(`VBA module "${macro.name || 'Module'}" has no source code to convert.`);
                    return;
                }
                const vbaCode = macro.value;
                const macroName = macro.name || 'ConvertedFromVBA';
                const confirmed = window.confirm(
                    `Convert external VBA module "${macroName}" to a JS macro in My Macros using the agentic pipeline?`
                );
                if (!confirmed) return;

                try {
                    window.debug?.info?.('MacroTree', 'Agentic external VBA conversion invoked', { index, macroName });
                    window.LogService?.logInfo?.('MacroTree', 'agentic-convert-vba-start', { index, macroName });
                    console.log('[MacroTree] Agentic external VBA conversion invoked', { index, macroName });
                } catch (_) {}

                const jobId = window.AgentJobs.startJob('convert-vba', {
                    vbaCode,
                    macroName,
                    apply: true
                });

                const maxAttempts = 60;
                const delayMs = 500;
                let job = null;
                for (let i = 0; i < maxAttempts; i++) {
                    try {
                        job = window.AgentJobs.getJob(jobId);
                    } catch (_) {
                        job = null;
                    }
                    if (job && (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled')) {
                        break;
                    }
                    // eslint-disable-next-line no-await-in-loop
                    await new Promise((resolve) => setTimeout(resolve, delayMs));
                }
                if (!job) {
                    alert('Agentic conversion job did not complete in time.');
                    return;
                }
                if (job.status !== 'completed' || !job.result) {
                    const message = job.error || 'Agentic conversion job failed.';
                    alert(`Agentic conversion failed: ${message}`);
                    return;
                }
                const result = job.result || {};
                if (!result.applied) {
                    alert('Agentic conversion completed but the macro was not applied.');
                    return;
                }
                try {
                    await window.macroTreeManager?.updateMacrosMenu();
                    refreshTreeSlot('external-scripts');
                } catch (_) {}

                // Attempt to focus the newly created macro in My Macros
                try {
                    const targetName = (result.conversion && result.conversion.macroName) || macroName;
                    const macros = window.pluginState.getUserMacros ? window.pluginState.getUserMacros() : [];
                    const idx = macros.findIndex((m) => m && m.name === targetName);
                    if (idx >= 0 && window.onItemClick) {
                        const m = macros[idx];
                        if (m && m.guid) {
                            window.onItemClick({ guid: m.guid, index: idx }, true);
                        } else {
                            window.onItemClick({ index: idx }, true);
                        }
                    }
                } catch (focusError) {
                    window.debug?.warn('MacroTree', 'Failed to focus converted macro', { error: focusError?.message || String(focusError) });
                }
                alert('Agentic conversion completed. The JS macro has been created in My Macros.');
            } catch (error) {
                console.error('[MacroTree] Agentic external VBA conversion failed:', error);
                alert(`Agentic conversion failed: ${error.message || error}`);
            }
        };
    }

// -------------------- Document JS Handlers --------------------

    /**
     * Views Document JS macro in editor (TASK-041)
     * @param {number} index - Macro index in documentJS array
     */
    window.viewDocumentJSMacro = function(index) {
        if (window.pluginState && window.editor) {
            // TASK-066-FIX: Update state to trigger toolbar name display
            window.pluginState.updateState({ currentMode: 3, importedMacros: { current: index } });

            const documentJS = window.pluginState.getImportedMacrosByType('document-js');
            const macro = documentJS[index];
            if (macro) {
                // Clear read-only mode (in case switching from VBA)
                window.editor.clearReadOnlyMode();

                // TASK-073: Use try/finally to ensure window.isDisable is always reset
                window.isDisable = true;
                try {
                    window.editor.setValue(macro.value, -1);
                    window.editor.clearSelection();
                } finally {
                    window.isDisable = false;
                }
            }

            // TASK-066-FIX: Refresh toolbar to show JS macro name
            if (window.updateToolbarButtons) window.updateToolbarButtons();
            try { window.breadcrumb?.update?.(); } catch(_) {}
            if (!window.__suppressTabStick) {
                try { window.tabBar?.openObject?.('document-js', index); } catch(_) {}
            }
        }
    };

    /**
     * Runs Document JS macro (TASK-041)
     * @param {number} index - Macro index in documentJS array
     */
    window.runDocumentJSMacro = async function(index) {
        if (window.macroManager && window.pluginState) {
            const documentJS = window.pluginState.getImportedMacrosByType('document-js');
            const macro = documentJS[index];
            if (macro && macro.hasPreviewOnly) {
                alert(window.Asc?.plugin?.tr?.('Source code for this macro is cached as a preview only. Re-import the current document to run it.') || 'Source code for this macro is cached as a preview only. Re-import the current document to run it.');
                return;
            }
            if (macro && macro.isExecutable) {
                try {
                    // Execute the macro code
                    await window.macroManager.execute(macro.value);
                } catch (error) {
                    console.error('Failed to run document JS macro:', error);
                }
            }
        }
    };

    /**
     * Copies Document JS macro to user macros (TASK-041)
     * @param {number} index - Macro index in documentJS array
     */
    window.copyDocumentJSMacroToUser = async function(index) {
        if (window.macroManager && window.pluginState) {
            const documentJS = window.pluginState.getImportedMacrosByType('document-js');
            const macro = documentJS[index];
            if (macro && macro.hasPreviewOnly) {
                alert(window.Asc?.plugin?.tr?.('This macro comes from a cached preview. Re-import the current document before copying it to My Macros.') || 'This macro comes from a cached preview. Re-import the current document before copying it to My Macros.');
                return;
            }
            if (macro) {
                try {
                    // Create new user macro from imported macro
                    const newIndex = await window.macroManager.createMacroFrom(macro.name, macro.value);
                    await window.macroTreeManager?.updateMacrosMenu();
                    refreshTreeSlot('external-scripts');
                    if (typeof newIndex === 'number') {
                        const macros = window.pluginState.getUserMacros?.() || [];
                        const newMacro = macros[newIndex];
                        if (window.onItemClick) {
                            if (newMacro?.guid) {
                                window.onItemClick({ guid: newMacro.guid, index: newIndex }, true);
                            } else {
                                window.onItemClick({ index: newIndex }, true);
                            }
                        }
                    }
                } catch (error) {
                    console.error('Failed to copy document JS macro:', error);
                }
            }
        }
    };

    /**
     * Imports/refreshes JS macros from current document (TASK-041)
     */
    window.importJSFromDocument = async function() {
        if (window.macroManager) {
            await window.macroManager.importJSFromDocument();
            refreshTreeSlot('external-scripts');
        }
    };

    /**
     * Alias for importJSFromDocument (TASK-041)
     */
    window.refreshJSMacros = window.importJSFromDocument;

    // =========================================================================
    // TASK-050: EXTERNAL JS HANDLERS (Imported from External Files)
    // =========================================================================

    /**
     * Shows External JS file metadata in alert (TASK-050)
     * @param {number} index - Macro index in external-js array
     */
    window.showExternalJSInfo = function(index) {
        if (window.pluginState) {
            const externalJS = window.pluginState.getImportedMacrosByType('external-js');
            const macro = externalJS[index];
            if (macro && !macro.hasSourceCode) {
                const macros = externalJS.filter(m => (m.fileName || m.name) === (macro.fileName || macro.name) && m.hasSourceCode);
                const importDate = new Date(macro.importDate).toLocaleString();
                alert(`JS File: ${macro.fileName || macro.name}\n\nImported: ${importDate}\nMacros: ${macros.length}\n\nSource: jsaProject.bin from XLSX archive\n\nTip: Click macro rows below to view code in editor.`);
            }
        }
    };

    /**
     * Views External JS macro in editor (read-only) (TASK-050)
     * @param {number} index - Macro index in external-js array
     */
    window.viewExternalJSMacro = function(index) {
        if (window.pluginState && window.editor) {
            // Ensure external JS never reuses an active user macro model.
            // This keeps MacroDocumentService-managed buffers isolated from
            // preview-only external script views.
            try {
                const svc = window.macroDocumentService;
                if (svc && typeof svc.clearActiveMacro === 'function') {
                    svc.clearActiveMacro({ reason: 'external-js-view', focus: false });
                }
            } catch (_) {}

            // TASK-066-FIX: Update state to trigger toolbar name display (mode 5 = external JS)
            window.pluginState.updateState({ currentMode: 5, importedMacros: { current: index } });

            const externalJS = window.pluginState.getImportedMacrosByType('external-js');
            const macro = externalJS[index];
            if (macro && macro.hasSourceCode) {
                // Clear read-only mode first
                if (window.editor.clearReadOnlyMode) {
                    window.editor.clearReadOnlyMode();
                }

                // TASK-073: Use try/finally to ensure window.isDisable is always reset
                window.isDisable = true;
                try {
                    window.editor.setValue(macro.value, -1);
                    window.editor.clearSelection();
                } finally {
                    window.isDisable = false;
                }
            }

            // TASK-066-FIX: Refresh toolbar to show external JS macro name
            if (window.updateToolbarButtons) window.updateToolbarButtons();
            try { window.breadcrumb?.update?.(); } catch(_) {}
            if (!window.__suppressTabStick) {
                try { window.tabBar?.openObject?.('external-js', index); } catch(_) {}
            }
        }
    };

    /**
     * Runs External JS macro (TASK-050)
     * @param {number} index - Macro index in external-js array
     */
    window.runExternalJSMacro = async function(index) {
        if (window.macroManager && window.pluginState) {
            const externalJS = window.pluginState.getImportedMacrosByType('external-js');
            const macro = externalJS[index];
            if (macro && macro.hasPreviewOnly) {
                alert(window.Asc?.plugin?.tr?.('Source code for this macro is cached as a preview only. Re-import the original file or document to run it.') || 'Source code for this macro is cached as a preview only. Re-import the original file or document to run it.');
                return;
            }
            if (macro && macro.isExecutable && macro.hasSourceCode) {
                try {
                    await window.macroManager.execute(macro.value);
                } catch (error) {
                    console.error('Failed to run external JS macro:', error);
                    if (window.MacroErrors) {
                        const { ErrorHandler } = window.MacroErrors;
                        ErrorHandler.handleError(error);
                    }
                }
            }
        }
    };

    /**
     * Copies External JS macro to user macros (TASK-050)
     * @param {number} index - Macro index in external-js array
     */
    window.copyExternalJSMacroToUser = async function(index) {
        if (window.macroManager && window.pluginState) {
            const externalJS = window.pluginState.getImportedMacrosByType('external-js');
            const macro = externalJS[index];
            if (macro && macro.hasPreviewOnly) {
                alert(window.Asc?.plugin?.tr?.('This macro comes from a cached preview. Re-import the original file or document before copying it to My Macros.') || 'This macro comes from a cached preview. Re-import the original file or document before copying it to My Macros.');
                return;
            }
            if (macro && macro.hasSourceCode) {
                try {
                    // Create new user macro from external macro
                    const newIndex = (typeof window.macroManager.createMacroFrom === 'function')
                        ? await window.macroManager.createMacroFrom(macro.name, macro.value)
                        : await (async () => {
                            const idx = await window.macroManager.createMacro(macro.name);
                            await window.macroManager.updateMacroValue(idx, macro.value);
                            return idx;
                          })();
                    await window.macroTreeManager?.updateMacrosMenu();
                    refreshTreeSlot('external-scripts');
                    if (typeof newIndex === 'number') {
                        const macros = window.pluginState.getUserMacros?.() || [];
                        const newMacro = macros[newIndex];
                        if (window.onItemClick) {
                            if (newMacro?.guid) {
                                window.onItemClick({ guid: newMacro.guid, index: newIndex }, true);
                            } else {
                                window.onItemClick({ index: newIndex }, true);
                            }
                        }
                    }
                } catch (error) {
                    console.error('Failed to copy external JS macro:', error);
                    if (window.MacroErrors) {
                        const { ErrorHandler } = window.MacroErrors;
                        ErrorHandler.handleError(error);
                    }
                }
            }
        }
    };

    /**
     * Copies External JS macro to repository with a new script name (prompt)
     * @param {number} index - Macro index in external-js array
     */
    window.copyExternalJSToRepositoryWithName = async function(index) {
        if (!window.macroManager || !window.pluginState) return;
        const externalJS = window.pluginState.getImportedMacrosByType('external-js');
        const macro = externalJS[index];
        if (!macro || !macro.hasSourceCode) return;
        if (macro.hasPreviewOnly) {
            alert(window.Asc?.plugin?.tr?.('This macro comes from a cached preview. Re-import the original file or document before copying it to the repository.') || 'This macro comes from a cached preview. Re-import the original file or document before copying it to the repository.');
            return;
        }

        try {
            const suggested = macro.name || 'NewScript';
            const name = (window.prompt && window.prompt('New script name:', suggested)) || '';
            const trimmed = name.trim();
            if (!trimmed) return; // user cancelled or empty

            const newIndex = (typeof window.macroManager.createMacroFrom === 'function')
                ? await window.macroManager.createMacroFrom(trimmed, macro.value)
                : await (async () => {
                    const idx = await window.macroManager.createMacro(trimmed);
                    await window.macroManager.updateMacroValue(idx, macro.value);
                    return idx;
                  })();

            await window.macroTreeManager?.updateMacrosMenu();
            refreshTreeSlot('external-scripts');

            if (typeof newIndex === 'number') {
                const macros = window.pluginState.getUserMacros?.() || [];
                const newMacro = macros[newIndex];
                if (window.onItemClick) {
                    if (newMacro?.guid) {
                        window.onItemClick({ guid: newMacro.guid, index: newIndex }, true);
                    } else {
                        window.onItemClick({ index: newIndex }, true);
                    }
                }
            }

        } catch (error) {
            console.error('Failed to copy to repository:', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    };

    /**
     * Removes External JS file from imported macros (TASK-050)
     * @param {number} index - Index in the filtered external-js array
     */
    window.removeExternalJSFile = async function(index) {
        if (window.pluginState && window.macroManager) {
            try {
                const externalJS = window.pluginState.getImportedMacrosByType('external-js');
                const macro = externalJS[index];
                if (!macro) return;

                const fileName = macro.fileName || macro.name;
                const confirmed = confirm(`Remove imported file "${fileName}" and all its macros?`);
                if (!confirmed) return;

                // Find all macros from this file (header + all macros) using GUID matching
                const allImported = window.pluginState.getImportedMacros();
                const macrosToRemove = externalJS.filter(m => (m.fileName || m.name) === fileName);

                // Remove each macro from unified array
                for (const macroToRemove of macrosToRemove) {
                    const unifiedIndex = allImported.findIndex(m => m.guid === macroToRemove.guid);
                    if (unifiedIndex !== -1) {
                        window.pluginState.removeImportedMacro(unifiedIndex);
                    }
                }

                // Refresh tree UI
                if (window.macroTreeManager) {
                    await window.macroTreeManager.updateMacrosMenu();
                }
                refreshTreeSlot('external-scripts');
            } catch (error) {
                console.error('Failed to remove external JS file:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        }
    };
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = MacroTreeManager;
}

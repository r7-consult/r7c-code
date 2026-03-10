/**
 * @fileoverview Global UI functions for inline onclick handlers
 * @description Provides window-scoped functions for tree pane, filtering, and layout management
 * @module UIGlobalFunctions
 * @version 2.3.0
 */

/**
 * Global UI state for tree pane and filtering
 * @type {Object}
 * @property {boolean} isTreePaneHidden - Tree pane visibility state
 * @property {string} currentFilter - Current filter text
 * @property {number} savedLayoutWidth - Saved panel width percentage (15-85)
 * @property {number|null} filterDebounceTimer - Debounce timer ID for filter input (TASK-075 Step 7)
 * @property {number} filterSelectedIndex - Currently selected macro index for keyboard navigation (TASK-075 Step 9)
 * @property {Array} filterVisibleMacros - Currently visible macro names for keyboard navigation (TASK-075 Step 9)
 */
const UIGlobalState = {
    isTreePaneHidden: false,  // CRITICAL: Must match actual tree pane state
    currentFilter: '',        // CRITICAL: Must match filter input value
    savedLayoutWidth: 30,     // CRITICAL: Must be 15-85 range for proper layout
    filterDebounceTimer: null, // TASK-075 Step 7: Debounce timer for performance optimization
    filterSelectedIndex: -1,  // TASK-075 Step 9: No selection by default
    filterVisibleMacros: [],  // TASK-075 Step 9: Visible macro names for keyboard navigation
    lastActiveSidebarView: null // TASK-129 follow-up: Restore previous view after pane toggles
};

const UIGlobalLifecycle = typeof window !== 'undefined'
    ? (window.__UIGlobalFunctionsLifecycle || (window.__UIGlobalFunctionsLifecycle = { timers: [], disposers: [] }))
    : { timers: [], disposers: [] };

function registerUIGlobalTimer(timerId) {
    if (timerId === null || timerId === undefined) return;
    UIGlobalLifecycle.timers.push(timerId);
}

function registerUIGlobalDisposer(disposer) {
    if (typeof disposer !== 'function') return;
    UIGlobalLifecycle.disposers.push(disposer);
}

const ActivitySidebarRegistryRef = typeof window !== 'undefined' ? window.ActivitySidebarRegistry : null;
const SidebarViewIds = ActivitySidebarRegistryRef?.ids?.MACROS
    ? ActivitySidebarRegistryRef.ids
    : {
        MACROS: 'macros',
        EXAMPLES: 'examples',
        EXTERNAL_SCRIPTS: 'external-scripts'
    };

function getActiveSidebarViewId() {
    try {
        const managerView = window.activityBarManager?.getActiveView?.();
        if (managerView) return managerView;
    } catch (_) {}
    try {
        const stateView = window.pluginState?.getState?.()?.activityBar?.activeView;
        if (stateView) return stateView;
    } catch (_) {}
    if (typeof ActivitySidebarRegistryRef?.getDefaultViewId === 'function') {
        return ActivitySidebarRegistryRef.getDefaultViewId();
    }
    return SidebarViewIds.MACROS;
}

// Broadcast a request for the sidebar to rerender (current or specific view)
function requestSidebarRerender(viewId) {
    const targetView = viewId || getActiveSidebarViewId();
    try {
        window.treeHostManager?.updateSlot?.(targetView, { pluginState: window.pluginState });
    } catch (_) {}
    try {
        window.dispatchEvent(new CustomEvent('sidebar:request-rerender', { detail: { viewId: targetView } }));
    } catch (_) {}
}

function setupEditorCommandButtons() {
    const group = document.getElementById('editor-command-group');
    if (!group) return;

    const buttonIds = {
        newMacro: 'editor-new-macro-btn',
        cut: 'editor-cut-btn',
        copy: 'editor-copy-btn',
        paste: 'editor-paste-btn',
        undo: 'editor-undo-btn',
        redo: 'editor-redo-btn'
    };

    const updateState = (detail = {}) => {
        const hasEditor = !!detail.hasEditor;
        const hasSelection = !!detail.hasSelection;
        const cutButton = document.getElementById(buttonIds.cut);
        const copyButton = document.getElementById(buttonIds.copy);
        const pasteButton = document.getElementById(buttonIds.paste);
        const undoButton = document.getElementById(buttonIds.undo);
        const redoButton = document.getElementById(buttonIds.redo);
        if (cutButton) cutButton.disabled = !hasEditor || !hasSelection;
        if (copyButton) copyButton.disabled = !hasEditor || !hasSelection;
        if (pasteButton) pasteButton.disabled = !hasEditor;
        if (undoButton) undoButton.disabled = !hasEditor || !detail.canUndo;
        if (redoButton) redoButton.disabled = !hasEditor || !detail.canRedo;
    };

    try {
        if (!window.__UIGlobalEditorCommandsStateListener) {
            const onStateChanged = (event) => updateState(event?.detail);
            window.__UIGlobalEditorCommandsStateListener = onStateChanged;
            window.addEventListener('editor-commands:state-changed', onStateChanged);
            registerUIGlobalDisposer(() => {
                try { window.removeEventListener('editor-commands:state-changed', onStateChanged); } catch (_) {}
                try { window.__UIGlobalEditorCommandsStateListener = null; } catch (_) {}
            });
        }
    } catch (_) {}

    const bind = (id, invoke) => {
        const button = document.getElementById(id);
        if (!button || typeof invoke !== 'function') return;
        if (button.dataset.uiEditorCommandBound === 'true') return;
        button.dataset.uiEditorCommandBound = 'true';
        button.addEventListener('click', () => {
            try {
                invoke(window.editorCommandBridge);
            } catch (error) {
                console.warn('[Toolbar] Editor command failed', error);
            }
        });
    };

    bind(buttonIds.newMacro, (bridge) => bridge?.createMacro?.());
    bind(buttonIds.cut, (bridge) => bridge?.cut?.());
    bind(buttonIds.copy, (bridge) => bridge?.copy?.());
    bind(buttonIds.paste, (bridge) => bridge?.paste?.());
    bind(buttonIds.undo, (bridge) => bridge?.undo?.());
    bind(buttonIds.redo, (bridge) => bridge?.redo?.());

    try {
        const bridge = window.editorCommandBridge;
        if (bridge?.registerEditor && window.monacoEditorManager?.getEditor) {
            bridge.registerEditor(window.monacoEditorManager.getEditor());
        }
        if (bridge?.canUndo) {
            updateState({
                hasEditor: bridge.hasEditor?.(),
                hasSelection: bridge.hasSelection?.(),
                canUndo: bridge.canUndo(),
                canRedo: bridge.canRedo?.()
            });
        }
    } catch (error) {
        console.warn('[Toolbar] Failed to initialise editor command bridge', error);
    }
}

function setupSliderFlyout() {
    const button = document.getElementById('slider-flyout');
    if (!button) return;

    const openTarget = () => {
        try { window.open('https://data.slider-ai.ru/?utm_source=r7_code', '_blank', 'noopener'); } catch (_) {}
        button.remove();
    };

    button.addEventListener('click', openTarget);
    button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openTarget();
        }
    });
}

/**
 * Gets saved layout width as percent (15-85) of total width (activity bar + sidebar).
 * Prefers px width key 'vscode-sidebar-width' and converts to percent; falls back
 * to legacy percent key 'macros-panel-split'.
 */
function getSavedLayoutWidth() {
    const ACTIVITY_BAR_PX = 48;
    const MIN_SIDEBAR_PX = 160;
    const MAX_SIDEBAR_PX = 600;
    const containerWidth = document.body.clientWidth || window.innerWidth || 1000;
    try {
        const pxStr = localStorage.getItem('vscode-sidebar-width');
        const px = parseInt(pxStr || '', 10);
        if (!isNaN(px) && px > 0) {
            const clampedPx = Math.max(MIN_SIDEBAR_PX, Math.min(MAX_SIDEBAR_PX, px));
            const boundaryPx = ACTIVITY_BAR_PX + clampedPx;
            const percent = (boundaryPx / containerWidth) * 100;
            return Math.max(15, Math.min(85, percent));
        }

        const savedWidth = localStorage.getItem('macros-panel-split');
        if (savedWidth) {
            const percentage = parseFloat(savedWidth);
            if (!isNaN(percentage) && percentage >= 15 && percentage <= 85) {
                return percentage;
            }
        }
    } catch (e) {
        if (window.MacroErrors) {
            const { UIError, ErrorHandler } = window.MacroErrors;
            ErrorHandler.handleError(new UIError('localStorage', 'Failed to access localStorage', { error: e.message }));
        } else {
            console.error('localStorage error:', e);
        }
    }
    return 30;
}

/**
 * Updates layout dimensions and positions
 * @param {number} percentage - Width percentage for menu (15-85)
 */
function updateLayout(percentage) {
    // Get elements
    const menu = document.querySelector('.common_menu');
    const sideBar = document.getElementById('vscode-sidebar');
    const resizer = document.querySelector('.resizable-splitter');
    const editorWrapper = document.getElementById('editorWrapper');
    
    if (!menu || !resizer || !editorWrapper || !sideBar) {
        if (window.MacroErrors) {
            const { UIError, ErrorHandler } = window.MacroErrors;
            ErrorHandler.handleError(new UIError('layout', 'Layout elements not found for updateLayout'));
        } else {
            console.warn('Layout elements not found for updateLayout');
        }
        return;
    }
    
    // Ensure percentage is within bounds (percentage is total left area: activity bar + sidebar)
    percentage = Math.max(15, Math.min(percentage, 85));

    const ACTIVITY_BAR_PX = 48;
    const MIN_SIDEBAR_PX = 160;
    const MAX_SIDEBAR_PX = 600;
    const containerWidth = document.body.clientWidth || window.innerWidth;

    // Convert the requested percentage into pixel boundary, then clamp the sidebar width
    let boundaryPx = (percentage / 100) * containerWidth;
    let sidebarPx = Math.max(MIN_SIDEBAR_PX, Math.min(MAX_SIDEBAR_PX, boundaryPx - ACTIVITY_BAR_PX));
    boundaryPx = ACTIVITY_BAR_PX + sidebarPx; // recompute actual boundary after clamping
    const actualLeftPercent = (boundaryPx / containerWidth) * 100;

    // Apply styles
    sideBar.style.display = 'flex';
    sideBar.style.width = sidebarPx + 'px';
    // Keep .common_menu filling the sidebar; no need to set its right now
    editorWrapper.style.left = actualLeftPercent + '%';
    resizer.style.left = boundaryPx + 'px';

    // Store the preference using both keys for compatibility
    try {
        localStorage.setItem('macros-panel-split', actualLeftPercent.toString());
        localStorage.setItem('vscode-sidebar-width', Math.round(sidebarPx).toString());
        UIGlobalState.savedLayoutWidth = actualLeftPercent;
    } catch (e) {
        if (window.MacroErrors) {
            const { UIError, ErrorHandler } = window.MacroErrors;
            ErrorHandler.handleError(new UIError('localStorage', 'Failed to access localStorage', { error: e.message }));
        } else {
            console.error('localStorage error:', e);
        }
    }
    
    // Resize editor to fit new dimensions
    if (window.editor && typeof window.editor.resize === 'function') {
        setTimeout(() => {
            window.editor.resize();
        }, 10);
    }
}

/**
 * Toggles the tree pane visibility
 * @global
 * @function toggleTreePane
 */
function toggleTreePane(forceState, options = {}) {
    // IMPORTANT: Called by HTML onclick handlers - must remain as window function
    const preserveView = options.preserveView || null;
    const desired = typeof forceState === 'boolean' ? forceState : null; // true => show, false => hide
    const menu = document.querySelector('.common_menu');
    const sideBar = document.getElementById('vscode-sidebar');
    const resizer = document.querySelector('.resizable-splitter');
    const editorWrapper = document.getElementById('editorWrapper');
    const toggleButton = document.getElementById('toggleTreeButton');

    // CRITICAL: All required DOM elements must exist or button won't work
    if (!menu || !resizer || !editorWrapper || !sideBar) {
        if (window.MacroErrors) {
            const { UIError, ErrorHandler } = window.MacroErrors;
            ErrorHandler.handleError(new UIError('tree-pane', 'Required elements not found for tree pane toggle'));
        } else {
            console.warn('Tree pane toggle: Required elements not found');
        }
        return;
    }

    const currentlyHidden = UIGlobalState.isTreePaneHidden;
    const targetHidden = desired === null ? !currentlyHidden : !desired;

    if (targetHidden === currentlyHidden) {
        return;
    }

    UIGlobalState.isTreePaneHidden = targetHidden;

    if (UIGlobalState.isTreePaneHidden) {
        // Store current layout before hiding
        const currentWidth = getSavedLayoutWidth();
        UIGlobalState.savedLayoutWidth = currentWidth;

        // Hide tree pane (entire sidebar)
        sideBar.style.display = 'none';
        menu.style.display = 'none';
        resizer.style.display = 'none';
        // TASK 1.2: Account for Activity Bar (48px) when tree is hidden
        editorWrapper.style.left = '48px';
        const rightPaneOpen = document.body.classList.contains('right-pane-open')
        editorWrapper.style.right = rightPaneOpen
          ? 'calc(48px + var(--right-pane-width, 450px))'
          : '0'

        // Update toggle button to show "Show" state
        if (toggleButton) {
            const icon = toggleButton.querySelector('.toolbar-icon');
            const label = toggleButton.querySelector('.toolbar-label');
            if (icon) icon.textContent = '▶';
            if (label) label.textContent = 'Show';
            toggleButton.title = 'Show tree pane (Ctrl+B)';
        }
        // Store hidden state
        try {
            localStorage.setItem('macros-tree-pane-hidden', 'true');
        } catch (e) {
            console.error('localStorage error:', e);
        }

        try {
            if (!preserveView) {
                const currentView = window.activityBarManager?.getActiveView?.() || null;
                if (currentView) {
                    UIGlobalState.lastActiveSidebarView = currentView;
                }
                window.activityBarManager?.setActiveView?.(null);
            }
        } catch (_) {}
    } else {
        // Show tree pane (entire sidebar)
        sideBar.style.display = 'flex';
        menu.style.display = 'block';
        resizer.style.display = 'block';

        // Clear inline styles that might conflict
        editorWrapper.style.right = '';

        // Restore the layout based on saved width or default
        const savedWidth = getSavedLayoutWidth();
        updateLayout(savedWidth);

        // Ensure splitter is positioned correctly
        setTimeout(() => {
            const ACTIVITY_BAR_PX = 48;
            const containerWidth = document.body.clientWidth || window.innerWidth;
            const boundaryPx = (savedWidth / 100) * containerWidth;
            resizer.style.left = boundaryPx + 'px';
        }, 50);

        try {
            requestSidebarRerender();
        } catch (_) {}

        // Update toggle button to show "Hide" state
        if (toggleButton) {
            const icon = toggleButton.querySelector('.toolbar-icon');
            const label = toggleButton.querySelector('.toolbar-label');
            if (icon) icon.textContent = '◀';
            if (label) label.textContent = 'Hide';
            toggleButton.title = 'Hide tree pane (Ctrl+B)';
        }
        // Store visible state
        try {
            localStorage.setItem('macros-tree-pane-hidden', 'false');
        } catch (e) {
            console.error('localStorage error:', e);
        }

        try {
            if (!preserveView) {
                const restoreView =
                    UIGlobalState.lastActiveSidebarView
                    || window.pluginState?.getState?.()?.activityBar?.activeView
                    || SidebarViewIds.MACROS;
                window.activityBarManager?.setActiveView?.(restoreView || SidebarViewIds.MACROS);
            }
        } catch (_) {}

        // Preserve view means caller will emit their own toggle event.
    }

    // Emit event for other modules
    if (window.pluginLifecycle && window.pluginLifecycle.getEventBus) {
        const eventBus = window.pluginLifecycle.getEventBus();
        if (eventBus) {
            eventBus.emit('ui:tree-pane-toggled', {
                hidden: UIGlobalState.isTreePaneHidden
            });
        }
    }

    try {
        window.activityBarManager?.syncSidebarToggleIcon?.();
    } catch (_) {}
}

/**
 * Handles filter input changes with debouncing (TASK-075 Step 7: Performance optimization)
 * @global
 * @function handleFilter
 * @param {string} filterText - Filter text from input
 * @description Debounces filter execution by 150ms to prevent excessive fuzzy searches during rapid typing
 */
function handleFilter(filterText) {
    // TASK-075 Step 7: Clear existing debounce timer
    if (UIGlobalState.filterDebounceTimer !== null) {
        clearTimeout(UIGlobalState.filterDebounceTimer);
        UIGlobalState.filterDebounceTimer = null;
    }

    UIGlobalState.currentFilter = filterText.toLowerCase().trim();

    // Show/hide clear button immediately (no debounce for responsive UI)
    const clearBtn = document.getElementById('clearFilter');
    if (clearBtn) {
        clearBtn.style.display = UIGlobalState.currentFilter ? 'block' : 'none';
    }

    // TASK-075 Step 7: Debounce filter execution by 150ms
    UIGlobalState.filterDebounceTimer = setTimeout(() => {
        // Apply filter to tree items
        filterTreeItems();

        // Emit event for other modules
        if (window.pluginLifecycle && window.pluginLifecycle.getEventBus) {
            const eventBus = window.pluginLifecycle.getEventBus();
            if (eventBus) {
                eventBus.emit('ui:filter-changed', {
                    filter: UIGlobalState.currentFilter
                });
            }
        }

        // Clear timer reference
        UIGlobalState.filterDebounceTimer = null;
    }, 150); // 150ms debounce delay (Trinity Analysis recommendation for responsive UX)
}

/**
 * Clears the filter input (TASK-075 Step 7: Cancel pending debounce)
 * @global
 * @function clearFilter
 */
function clearFilter() {
    // TASK-075 Step 7: Cancel any pending debounced filter
    if (UIGlobalState.filterDebounceTimer !== null) {
        clearTimeout(UIGlobalState.filterDebounceTimer);
        UIGlobalState.filterDebounceTimer = null;
    }

    const filterInput = document.getElementById('filterInput');
    const clearBtn = document.getElementById('clearFilter');

    if (filterInput) filterInput.value = '';
    if (clearBtn) clearBtn.style.display = 'none';

    UIGlobalState.currentFilter = '';
    filterTreeItems();

    // Emit event for other modules
    if (window.pluginLifecycle && window.pluginLifecycle.getEventBus) {
        const eventBus = window.pluginLifecycle.getEventBus();
        if (eventBus) {
            eventBus.emit('ui:filter-cleared');
        }
    }
}

/**
 * Filters tree items based on current filter (TASK-075 Step 4: Fuzzy search integration)
 * @private
 */
function filterTreeItems() {
    // TASK-075 Step 4: Filter user macros with fuzzy search
    const macrosContainer = document.getElementById('macros-children');
    const macrosTreeNode = document.getElementById('macros-tree-node');
    const macrosCount = document.getElementById('macros-count');

    const ensureSlotFlex = (node, slotId) => {
        if (!node) return;
        const controller = window.explorerLayoutController;
        if (slotId && controller && typeof controller.requestLayout === 'function') {
            try {
                controller.requestLayout(slotId, {
                    reason: 'filter:ensure-flex'
                });
            } catch (_) {}
            return;
        }
        node.style.display = 'flex';
        node.style.flex = '1 1 0';
        node.style.minHeight = '0';
        node.style.width = '100%';
    };

    if (macrosContainer && macrosTreeNode && macrosCount) {
        const activeView = getActiveSidebarViewId();
        const menuContent = document.getElementById('menu_content');
        const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';
        let visibleMacros = 0;
        let totalMacros = 0;

        // TASK-075 Step 9: Reset keyboard selection when filter changes
        UIGlobalState.filterSelectedIndex = -1;
        UIGlobalState.filterVisibleMacros = [];

        // TASK-075: Use fuzzy search for user macros if MacroTreeManager available and query present
        if (window.macroTreeManager && UIGlobalState.currentFilter) {
            // Get fuzzy search results from MacroTreeManager
            const fuzzyResults = window.macroTreeManager.fuzzySearch(UIGlobalState.currentFilter);

            // Get total macro count from PluginState
            if (window.pluginState) {
                const userMacros = window.pluginState.getUserMacros();
                totalMacros = userMacros.length;
            }

            // TASK-075 Step 8: Build map of macro names → match data for highlighting
            const macroMatchMap = new Map();
            fuzzyResults.forEach(result => {
                macroMatchMap.set(result.name, {
                    isVisible: true,
                    matches: result._fuseMatches || []
                });
            });

            // Show/hide tree items based on fuzzy results with highlighting (TASK-075 Step 8)
            const items = macrosContainer.querySelectorAll('.tree-item');
            items.forEach(item => {
                const nameElement = item.querySelector('.tree-item-name');
                if (!nameElement) return;

                const macroName = nameElement.textContent.trim();
                const matchData = macroMatchMap.get(macroName);

                if (matchData && matchData.isVisible) {
                    // Visible: Apply highlighting (TASK-075 Step 8)
                    const highlightedHTML = highlightMatchedCharacters(macroName, matchData.matches);
                    nameElement.innerHTML = highlightedHTML;
                    item.style.display = 'flex';
                    visibleMacros++;
                    // TASK-075 Step 9: Track visible macro name for keyboard navigation
                    UIGlobalState.filterVisibleMacros.push(macroName);
                } else {
                    // Not visible: Hide item and restore plain text
                    nameElement.textContent = macroName; // Restore plain text (no highlights)
                    item.style.display = 'none';
                }
            });

            // TASK-075 Step 9: Auto-select first result if available
            if (UIGlobalState.filterVisibleMacros.length > 0) {
                UIGlobalState.filterSelectedIndex = 0;
                updateKeyboardSelection();
            }
        } else {
            // No filter or MacroTreeManager unavailable - show all macros (fallback)
            const items = macrosContainer.querySelectorAll('.tree-item');
            items.forEach(item => {
                const nameElement = item.querySelector('.tree-item-name');
                if (!nameElement) return;

                // Restore plain text when no filter active (TASK-075 Step 8: Clear highlights)
                const macroName = nameElement.textContent.trim();
                nameElement.textContent = macroName;
                item.style.display = 'flex';
                visibleMacros++;
            });
            totalMacros = visibleMacros; // When showing all, total = visible
        }

        // Update count display
        macrosCount.textContent = visibleMacros;

        // TASK-075 Step 5: Update search statistics display
        updateSearchStats(visibleMacros, totalMacros);

        // Show/hide macros section based on activity bar view state
        if (usingPanels) {
            ensureSlotFlex(macrosTreeNode, 'macros');
            ensureSlotFlex(macrosContainer, 'macros');
        } else {
            const shouldShowMacros = activeView === SidebarViewIds.MACROS && (visibleMacros > 0 || !UIGlobalState.currentFilter);
            macrosTreeNode.style.display = shouldShowMacros ? 'flex' : 'none';
            if (shouldShowMacros) {
                macrosTreeNode.style.removeProperty('flex');
            }
        }
    }

    // Filter examples (keep existing DOM-based filtering - no fuzzy search needed)
    const examplesContainer = document.getElementById('examples-children');
    const examplesTreeNode = document.getElementById('examples-tree-node');
    const examplesCount = document.getElementById('examples-count');

    if (examplesContainer && examplesTreeNode && examplesCount) {
        const activeView = getActiveSidebarViewId();
        const settings = window.settingsManager?.getSettings?.() || null;
        const examplesEnabled = settings ? settings.showExamples !== false : true;
        const menuContent = document.getElementById('menu_content');
        const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';
        const visibleExamples = filterItems('examples', examplesContainer);
        examplesCount.textContent = visibleExamples;

        // Respect activity bar view + settings toggle before showing examples
        if (usingPanels) {
            const controller = window.explorerLayoutController;
            if (!examplesEnabled) {
                if (controller && typeof controller.hideSlot === 'function') {
                    try { controller.hideSlot('examples', { reason: 'settings:examples-hidden' }); } catch (_) {}
                } else {
                    examplesTreeNode.style.display = 'none';
                    examplesTreeNode.style.removeProperty('flex');
                }
            } else {
                if (controller && typeof controller.showSlot === 'function') {
                    try {
                        controller.showSlot('examples', {
                            reason: 'filter',
                            visibleExamples,
                            filter: UIGlobalState.currentFilter
                        });
                    } catch (_) {}
                }
                ensureSlotFlex(examplesTreeNode, 'examples');
                ensureSlotFlex(examplesContainer, 'examples');
            }
        } else if (!examplesEnabled) {
            examplesTreeNode.style.display = 'none';
            examplesTreeNode.style.removeProperty('flex');
        } else if (activeView === SidebarViewIds.EXAMPLES) {
            const shouldShowExamples = visibleExamples > 0 || !UIGlobalState.currentFilter;
            examplesTreeNode.style.display = shouldShowExamples ? 'flex' : 'none';
            examplesTreeNode.style.removeProperty('flex');
        } else {
            examplesTreeNode.style.display = 'none';
            examplesTreeNode.style.removeProperty('flex');
        }
    }
}

/**
 * Updates search statistics display (TASK-075 Step 5)
 * @param {number} visibleCount - Number of visible macros
 * @param {number} totalCount - Total number of macros
 * @private
 */
function updateSearchStats(visibleCount, totalCount) {
    const searchStats = document.getElementById('search-stats');
    if (!searchStats) return;

    // Only show stats when filtering (not when showing all)
    if (UIGlobalState.currentFilter && totalCount > 0) {
        searchStats.textContent = `${visibleCount} of ${totalCount} macros`;
        searchStats.style.display = 'block';
    } else {
        searchStats.textContent = '';
        searchStats.style.display = 'none';
    }
}

/**
 * Highlights matched characters in text based on Fuse.js match indices (TASK-075 Step 8)
 * @param {string} text - Original text to highlight
 * @param {Array} matches - Fuse.js match objects with indices
 * @returns {string} HTML string with <mark> tags wrapping matched characters
 * @private
 * @description Creates visual highlighting for fuzzy search matches using <mark> tags
 */
function highlightMatchedCharacters(text, matches) {
    if (!matches || matches.length === 0) {
        return text; // No matches, return original text
    }

    // Collect all match indices from Fuse.js matches array
    const allIndices = [];
    matches.forEach(match => {
        if (match.indices && Array.isArray(match.indices)) {
            match.indices.forEach(([start, end]) => {
                allIndices.push({ start, end });
            });
        }
    });

    // Sort indices by start position
    allIndices.sort((a, b) => a.start - b.start);

    // Merge overlapping indices
    const mergedIndices = [];
    let current = null;
    allIndices.forEach(index => {
        if (!current) {
            current = { ...index };
        } else if (index.start <= current.end + 1) {
            // Overlapping or adjacent, merge
            current.end = Math.max(current.end, index.end);
        } else {
            // Gap found, push current and start new
            mergedIndices.push(current);
            current = { ...index };
        }
    });
    if (current) mergedIndices.push(current);

    // Build HTML with <mark> tags for matched regions
    let result = '';
    let lastIndex = 0;
    mergedIndices.forEach(({ start, end }) => {
        // Add unmatched text before this match
        result += text.substring(lastIndex, start);
        // Add matched text wrapped in <mark>
        result += '<mark style="background-color: #ffeb3b; padding: 0; font-weight: bold;">';
        result += text.substring(start, end + 1);
        result += '</mark>';
        lastIndex = end + 1;
    });
    // Add remaining unmatched text
    result += text.substring(lastIndex);

    return result;
}

/**
 * Updates keyboard selection highlighting (TASK-075 Step 9)
 * @private
 * @description Applies visual selection to the currently selected macro in keyboard navigation
 */
function updateKeyboardSelection() {
    const macrosContainer = document.getElementById('macros-children');
    if (!macrosContainer) return;

    // Remove previous selection highlighting from all items
    const items = macrosContainer.querySelectorAll('.tree-item');
    items.forEach(item => {
        item.style.backgroundColor = ''; // Clear selection background
    });

    // Apply selection highlighting to current item
    if (UIGlobalState.filterSelectedIndex >= 0 && UIGlobalState.filterSelectedIndex < UIGlobalState.filterVisibleMacros.length) {
        const selectedMacroName = UIGlobalState.filterVisibleMacros[UIGlobalState.filterSelectedIndex];

        items.forEach(item => {
            const nameElement = item.querySelector('.tree-item-name');
            if (!nameElement) return;

            const macroName = nameElement.textContent.trim() || nameElement.innerHTML.replace(/<[^>]*>/g, '').trim();
            if (macroName === selectedMacroName) {
                item.style.backgroundColor = '#e3f2fd'; // Light blue selection background
                item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
        });
    }
}

/**
 * Navigates filter results with keyboard (TASK-075 Step 9)
 * @param {string} direction - 'up' or 'down'
 * @private
 * @description Moves keyboard selection through visible filtered macros
 */
function navigateFilterResults(direction) {
    if (UIGlobalState.filterVisibleMacros.length === 0) return;

    if (direction === 'down') {
        UIGlobalState.filterSelectedIndex = (UIGlobalState.filterSelectedIndex + 1) % UIGlobalState.filterVisibleMacros.length;
    } else if (direction === 'up') {
        UIGlobalState.filterSelectedIndex = (UIGlobalState.filterSelectedIndex - 1 + UIGlobalState.filterVisibleMacros.length) % UIGlobalState.filterVisibleMacros.length;
    }

    updateKeyboardSelection();
}

/**
 * Executes the currently selected macro (TASK-075 Step 9)
 * @async
 * @private
 * @description Runs the macro selected via keyboard navigation
 */
async function executeSelectedMacro() {
    if (UIGlobalState.filterSelectedIndex < 0 || UIGlobalState.filterSelectedIndex >= UIGlobalState.filterVisibleMacros.length) {
        return; // No selection or invalid index
    }

    const selectedMacroName = UIGlobalState.filterVisibleMacros[UIGlobalState.filterSelectedIndex];

    // Find macro index in PluginState
    if (window.pluginState && window.macroManager) {
        const userMacros = window.pluginState.getUserMacros();
        const macroIndex = userMacros.findIndex(m => m.name === selectedMacroName);

        if (macroIndex !== -1) {
            // Execute macro
            await window.macroManager.executeMacro(macroIndex);

            // Clear filter after execution (VSCode behavior)
            clearFilter();
        }
    }
}

/**
 * Filters items in a container
 * @param {string} type - Type of items (macros, examples)
 * @param {HTMLElement} container - Container element
 * @returns {number} Number of visible items
 * @private
 */
function filterItems(type, container) {
    if (!container) return 0;
    
    const items = container.querySelectorAll('.tree-item');
    let visibleCount = 0;
    
    items.forEach(item => {
        const nameElement = item.querySelector('.tree-item-name');
        if (!nameElement) return;
        
        const name = nameElement.textContent.toLowerCase();
        const isVisible = !UIGlobalState.currentFilter || name.includes(UIGlobalState.currentFilter);
        
        item.style.display = isVisible ? 'flex' : 'none';
        if (isVisible) visibleCount++;
    });
    
    return visibleCount;
}

/**
 * Toggles tree node expand/collapse
 * @global
 * @function toggleTreeNode
 * @param {Event} event - Click event
 */
function toggleTreeNode(event) {
    const expandButton = event.target;
    const target = expandButton.getAttribute('data-target');
    
    if (!target) return;
    
    const children = document.getElementById(target);
    if (!children) return;
    
    const isExpanded = expandButton.classList.contains('expanded');
    
    if (isExpanded) {
        // Collapse
        expandButton.classList.remove('expanded');
        expandButton.classList.add('collapsed');
        children.classList.remove('expanded');
        children.classList.add('collapsed');
    } else {
        // Expand
        expandButton.classList.remove('collapsed');
        expandButton.classList.add('expanded');
        children.classList.remove('collapsed');
        children.classList.add('expanded');
    }
}

/**
 * Initializes UI global functions
 * Called when DOM is ready
 */
function initializeUIGlobalFunctions() {
    if (typeof window !== 'undefined') {
        if (window.__UIGlobalFunctionsBound) return;
        window.__UIGlobalFunctionsBound = true;
    }
    // DO NOT REMOVE: Keep user macros visible on startup after any re-render
    // Some operations rebuild #menu_content which can drop the view-* class. This
    // helper re-applies it safely if user macros exist.
    window.enforceMacrosVisible = function() {
        // No-op: view visibility is owned by VSCodeSideBar based on ActivityBar state.
        // Kept for backward compatibility with legacy callers.
        return;
    };
    // Defensive: deduplicate accidentally created sidebars (legacy vs dynamic)
    (function dedupeSidebars() {
        const sidebars = Array.from(document.querySelectorAll('#vscode-sidebar'));
        if (sidebars.length > 1) {
            const keep = sidebars[0];
            const keepContent = keep.querySelector('.vscode-sidebar-content') || keep;
            for (let i = 1; i < sidebars.length; i++) {
                const sb = sidebars[i];
                try {
                    const moveNode = sb.querySelector('.common_menu') || sb.querySelector('#menu_content');
                    if (moveNode && !keep.contains(moveNode)) {
                        keepContent.appendChild(moveNode);
                    }
                    sb.remove();
                } catch (e) {
                    console.warn('[UIGlobal] Failed to merge duplicate sidebar:', e);
                }
            }
            // Hide internal handle if external splitter exists
            const internalHandle = keep.querySelector('.vscode-sidebar-resize-handle');
            if (internalHandle && document.getElementById('resizable-splitter')) {
                internalHandle.style.display = 'none';
            }
            console.log(`[UIGlobal] Deduplicated sidebars, kept 1 of ${sidebars.length}`);
        }
    })();

    // Force tree pane hidden on startup (delay ensures splitter and DOM are ready)
    registerUIGlobalTimer(setTimeout(() => {
        try {
            const alreadyHidden = UIGlobalState.isTreePaneHidden;
            try { localStorage.setItem('macros-tree-pane-hidden', 'true'); } catch (_) {}
            if (!alreadyHidden) {
                UIGlobalState.isTreePaneHidden = false; // toggleTreePane will flip to true
                toggleTreePane();
            }
        } catch (e) {
            if (window.MacroErrors) {
                const { UIError, ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(new UIError('tree-pane', 'Failed to restore tree pane state', { error: e.message }));
            } else {
                console.error('Failed to restore tree pane state:', e);
            }
        }
    }, 100));
    
    // Setup tree node expand/collapse functionality
    const onDocumentClick = (event) => {
        if (event.target.classList.contains('tree-node-expand')) {
            toggleTreeNode(event);
        }
    };
    document.addEventListener('click', onDocumentClick);
    registerUIGlobalDisposer(() => {
        try { document.removeEventListener('click', onDocumentClick); } catch (_) {}
    });
    
    // Setup keyboard shortcuts
    const onDocumentKeydown = (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'b') {
            event.preventDefault();
            toggleTreePane();
        }
    };
    document.addEventListener('keydown', onDocumentKeydown);
    registerUIGlobalDisposer(() => {
        try { document.removeEventListener('keydown', onDocumentKeydown); } catch (_) {}
    });

    // TASK-075 Step 9: Setup filter input keyboard navigation
    if (!window.__UIGlobalFilterInputKeydownHandler) {
        window.__UIGlobalFilterInputKeydownHandler = (event) => {
            // Arrow Down: Navigate to next result
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                navigateFilterResults('down');
            }
            // Arrow Up: Navigate to previous result
            else if (event.key === 'ArrowUp') {
                event.preventDefault();
                navigateFilterResults('up');
            }
            // Enter: Execute selected macro
            else if (event.key === 'Enter') {
                event.preventDefault();
                executeSelectedMacro();
            }
            // Escape: Clear filter
            else if (event.key === 'Escape') {
                event.preventDefault();
                clearFilter();
            }
        };
    }
    registerUIGlobalTimer(setTimeout(() => {
        const filterInput = document.getElementById('filterInput');
        if (filterInput && filterInput.dataset.uiFilterNavBound !== 'true') {
            filterInput.dataset.uiFilterNavBound = 'true';
            filterInput.addEventListener('keydown', window.__UIGlobalFilterInputKeydownHandler);
        }
    }, 100)); // Wait for DOM to be fully ready
    registerUIGlobalDisposer(() => {
        const filterInput = document.getElementById('filterInput');
        if (filterInput && window.__UIGlobalFilterInputKeydownHandler) {
            try { filterInput.removeEventListener('keydown', window.__UIGlobalFilterInputKeydownHandler); } catch (_) {}
            try { delete filterInput.dataset.uiFilterNavBound; } catch (_) {}
        }
        try { window.__UIGlobalFilterInputKeydownHandler = null; } catch (_) {}
    });

    try { setupEditorCommandButtons(); } catch (error) { console.warn('[UIGlobal] Failed to setup editor command buttons', error); }
    try { setupSliderFlyout(); } catch (error) { console.warn('[UIGlobal] Failed to setup slider flyout', error); }

    window.debug?.info('UIGlobal', 'UI global functions initialized');
}

function teardownUIGlobalFunctions() {
    try {
        if (UIGlobalState.filterDebounceTimer) {
            clearTimeout(UIGlobalState.filterDebounceTimer);
            UIGlobalState.filterDebounceTimer = null;
        }
    } catch (_) {}

    if (Array.isArray(UIGlobalLifecycle.timers) && UIGlobalLifecycle.timers.length) {
        UIGlobalLifecycle.timers.forEach((timerId) => {
            try { clearTimeout(timerId); } catch (_) {}
            try { clearInterval(timerId); } catch (_) {}
        });
        UIGlobalLifecycle.timers.length = 0;
    }

    if (Array.isArray(UIGlobalLifecycle.disposers) && UIGlobalLifecycle.disposers.length) {
        UIGlobalLifecycle.disposers.forEach((dispose) => {
            try { dispose?.(); } catch (_) {}
        });
        UIGlobalLifecycle.disposers.length = 0;
    }

    try { window.__UIGlobalFunctionsBound = false; } catch (_) {}
}

if (typeof window !== 'undefined') {
    if (!window.__UIGlobalFunctionsHandle) {
        window.__UIGlobalFunctionsHandle = {
            start: () => {
                try {
                    initializeUIGlobalFunctions();
                } catch (error) {
                    try { window.__UIGlobalFunctionsBound = false; } catch (_) {}
                }
            },
            dispose: () => {
                try { teardownUIGlobalFunctions(); } catch (_) {}
            }
        };
    }
}

// Initialize when DOM is ready
if (!window.__UIGlobalFunctionsBootstrapped) {
    window.__UIGlobalFunctionsBootstrapped = true;
    if (document.readyState === 'loading') {
        const onReady = () => window.__UIGlobalFunctionsHandle?.start?.();
        document.addEventListener('DOMContentLoaded', onReady, { once: true });
        registerUIGlobalDisposer(() => {
            try { document.removeEventListener('DOMContentLoaded', onReady); } catch (_) {}
        });
    } else {
        window.__UIGlobalFunctionsHandle?.start?.();
    }
}

// =============================================================================
// TASK-036-REVISION: IMPORT MACROS FROM DOCUMENT FUNCTIONS
// =============================================================================

/**
 * Imports macros from currently open document (TASK-036-REVISION)
 * @global
 * @async
 * @function importMacrosFromDocument
 * @description Replaces file upload - reads macros directly from document
 */
async function importMacrosFromDocument() {
    try {
        if (window.macroManager) {
            await window.macroManager.importMacrosFromDocument();
        } else {
            throw new Error('MacroManager not initialized');
        }
    } catch (error) {
        console.error('Failed to import macros from document:', error);
        if (window.MacroErrors) {
            const { ErrorHandler } = window.MacroErrors;
            ErrorHandler.handleError(error);
        }
        alert(`Failed to import macros from document: ${error.message}`);
    }
}

/**
 * Refreshes imported JS macros from document (TASK-050)
 * @global
 * @async
 * @function refreshDocumentMacros
 * @description Manual refresh button handler - re-imports JS macros from current document
 */
async function refreshDocumentMacros() {
    try {
        if (window.macroManager) {
            await window.macroManager.importJSFromDocument();
            // Show success feedback
            window.debug?.info('UIGlobal', 'Document JS macros refreshed successfully');
            window.treeHostManager?.updateSlot?.(SidebarViewIds.EXTERNAL_SCRIPTS, { pluginState: window.pluginState });
        } else {
            throw new Error('MacroManager not initialized');
        }
    } catch (error) {
        console.error('Failed to refresh document JS macros:', error);
        if (window.MacroErrors) {
            const { ErrorHandler } = window.MacroErrors;
            ErrorHandler.handleError(error);
        }
        alert(`Failed to refresh document JS macros: ${error.message}`);
    }
}

// =============================================================================
// TASK-081: NEW/COPY/PASTE HEADER BUTTON HANDLERS
// =============================================================================

/**
 * Creates a new macro (TASK-081)
 * @global
 * @async
 * @function createNewMacro
 * @description Header button handler - creates new macro and updates tree
 */
async function createNewMacro() {
	try {
	if (window.macroManager) {
		await window.macroManager.createMacro();
		// Update tree UI
		if (window.macroTreeManager) {
			await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });
		}
			// Update paste button state after tree changes
			updatePasteButtonState();
			window.debug?.info('UIGlobal', 'New macro created successfully');
		} else {
			throw new Error('MacroManager not initialized');
		}
	} catch (error) {
		console.error('Failed to create new macro:', error);
		if (window.MacroErrors) {
			const { ErrorHandler } = window.MacroErrors;
			ErrorHandler.handleError(error);
		}
		alert(`Failed to create new macro: ${error.message}`);
	}
}

/**
 * Copies selected macro to clipboard (TASK-081)
 * @global
 * @async
 * @function copySelectedMacro
 * @description Header button handler - copies current macro to PluginState clipboard
 */
async function copySelectedMacro() {
	try {
		if (!window.pluginState) {
			throw new Error('PluginState not initialized');
		}

		const state = window.pluginState.getState();
		const currentIndex = state.userMacros.current;

		// Verify a macro is selected
		if (currentIndex < 0 || currentIndex >= state.userMacros.array.length) {
			alert('No macro selected. Please select a macro to copy.');
			return;
		}

		const macro = state.userMacros.array[currentIndex];

		// Copy macro to PluginState clipboard
		window.pluginState.updateState({
			clipboard: {
				macro: {
					name: macro.name,
					value: macro.value,
					guid: macro.guid || null
				},
				timestamp: Date.now()
			}
		});

		// Update paste button state
		updatePasteButtonState();

		// Show success feedback
		window.debug?.info('UIGlobal', `Macro "${macro.name}" copied to clipboard`);

		// Optional: Show brief visual feedback
		const copyBtn = document.getElementById('header-copy-btn');
		if (copyBtn) {
			const originalTitle = copyBtn.title;
			copyBtn.title = 'Copied!';
			setTimeout(() => {
				copyBtn.title = originalTitle;
			}, 1500);
		}
	} catch (error) {
		console.error('Failed to copy macro:', error);
		if (window.MacroErrors) {
			const { ErrorHandler } = window.MacroErrors;
			ErrorHandler.handleError(error);
		}
		alert(`Failed to copy macro: ${error.message}`);
	}
}

/**
 * Pastes macro from clipboard (TASK-081)
 * @global
 * @async
 * @function pasteMacro
 * @description Header button handler - creates new macro from clipboard data
 */
async function pasteMacro() {
	try {
		if (!window.pluginState) {
			throw new Error('PluginState not initialized');
		}

		const state = window.pluginState.getState();
		const clipboardMacro = state.clipboard.macro;

		// Verify clipboard has data
		if (!clipboardMacro || !clipboardMacro.name || !clipboardMacro.value) {
			alert('Clipboard is empty. Copy a macro first.');
			return;
		}

		if (!window.macroManager) {
			throw new Error('MacroManager not initialized');
		}

		// Create new macro with pasted data
		// Generate unique name by appending " (Copy)" or " (Copy N)"
		let newName = clipboardMacro.name + ' (Copy)';
		const userMacros = state.userMacros.array;

		// Check if name already exists, add number if needed
		let copyNum = 1;
		while (userMacros.some(m => m.name === newName)) {
			copyNum++;
			newName = `${clipboardMacro.name} (Copy ${copyNum})`;
		}

		// Create macro with pasted value
		await window.macroManager.createMacro(newName);

		// Update the newly created macro's value
		const newMacroIndex = userMacros.length; // Index of just-created macro
		await window.macroManager.updateMacroValue(newMacroIndex, clipboardMacro.value);

			// Update tree UI
			if (window.macroTreeManager) {
				await window.macroTreeManager.updateMacrosMenu({ skipModuleViews: true });
			}

		// Select the new macro
		window.pluginState.setCurrentMacro(newMacroIndex);

		// Update paste button state
		updatePasteButtonState();

		window.debug?.info('UIGlobal', `Macro pasted as "${newName}"`);
	} catch (error) {
		console.error('Failed to paste macro:', error);
		if (window.MacroErrors) {
			const { ErrorHandler } = window.MacroErrors;
			ErrorHandler.handleError(error);
		}
		alert(`Failed to paste macro: ${error.message}`);
	}
}

/**
 * Updates paste button enabled/disabled state (TASK-081)
 * @global
 * @function updatePasteButtonState
 * @description Enables paste button if clipboard has data, disables otherwise
 */
function updatePasteButtonState() {
	const pasteBtn = document.getElementById('header-paste-btn');
	const copyBtn = document.getElementById('header-copy-btn');

	if (!pasteBtn || !copyBtn) return;

	if (window.pluginState) {
		const state = window.pluginState.getState();
		const hasClipboardData = state.clipboard.macro && state.clipboard.macro.name;
		const hasSelection = state.userMacros.current >= 0;

		// Enable paste button if clipboard has data
		pasteBtn.disabled = !hasClipboardData;

		// Enable copy button if macro is selected
		copyBtn.disabled = !hasSelection;

		window.debug?.info('UIGlobal', 'Button states updated', {
			pasteEnabled: !pasteBtn.disabled,
			copyEnabled: !copyBtn.disabled
		});
	}
}

// TASK-073: Defensive pattern for global exports
// IMPORTANT: Global exports for HTML onclick handlers - DO NOT REMOVE
if (typeof window !== 'undefined') {
    window.UIGlobalState = UIGlobalState;
    window.toggleTreePane = toggleTreePane;
    window.handleFilter = handleFilter;
    window.clearFilter = clearFilter;
    window.updateLayout = updateLayout;
    window.getSavedLayoutWidth = getSavedLayoutWidth;
    window.requestSidebarRerender = requestSidebarRerender;
    window.toggleTreeNode = toggleTreeNode;
    window.importMacrosFromDocument = importMacrosFromDocument; // TASK-036-REVISION
    window.refreshDocumentMacros = refreshDocumentMacros; // TASK-036-REVISION
    // TASK-081: New/Copy/Paste header button handlers
    window.createNewMacro = createNewMacro;
    window.copySelectedMacro = copySelectedMacro;
    window.pasteMacro = pasteMacro;
    window.updatePasteButtonState = updatePasteButtonState;

    // TASK-073: Observable logging for debugging
    window.debug?.info('UIGlobal', 'UI global functions exported successfully', {
        UIGlobalState: !!window.UIGlobalState,
        toggleTreePane: !!window.toggleTreePane,
        handleFilter: !!window.handleFilter,
        clearFilter: !!window.clearFilter,
        updateLayout: !!window.updateLayout,
        getSavedLayoutWidth: !!window.getSavedLayoutWidth,
        requestSidebarRerender: !!window.requestSidebarRerender,
        toggleTreeNode: !!window.toggleTreeNode,
        importMacrosFromDocument: !!window.importMacrosFromDocument,
        refreshDocumentMacros: !!window.refreshDocumentMacros,
        createNewMacro: !!window.createNewMacro, // TASK-081
        copySelectedMacro: !!window.copySelectedMacro, // TASK-081
        pasteMacro: !!window.pasteMacro, // TASK-081
        updatePasteButtonState: !!window.updatePasteButtonState // TASK-081
    });
}

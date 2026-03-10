/**
 * ADR References:
 * - ADR-010-modular-directory-structure
 * - ADR-018-right-activity-bar
 * - ADR-026-plugin-architecture
 * - ADR-068-macro-text-search-ai-tool-and-panel
 *
 * TASK 1.2.2: VSCode Activity Bar Component
 *
 * Based on: Trinity Analysis (3/3 AI consensus)
 * Implements: 48px vertical icon bar with theme integration
 *
 * Responsibilities:
 * - Render vertical activity bar with icon buttons
 * - Manage active view state
 * - Show/hide tooltips on hover
 * - Emit events for Side Bar coordination
 * - Integrate with VSCode theme tokens
 *
 * Architecture Decision (Trinity): Monolithic Phase 1 (250 LOC)
 * Future: Extract IconButton, TooltipManager in Phase 2
 */

if (typeof window !== 'undefined') {
  try {
    if (window.__VSCodeActivityBarInitialized) {
      window.debug?.warn?.('VSCodeActivityBar', 'Script already initialized, skipping duplicate bootstrap');
    }
  } catch (_) {}
}

const ActivitySidebarRegistry = typeof window !== 'undefined' ? window.ActivitySidebarRegistry : null;
const FALLBACK_SIDEBAR_VIEW_IDS = Object.freeze({
	MACROS: 'macros',
	EXAMPLES: 'examples',
	EXTERNAL_SCRIPTS: 'external-scripts'
});
const SIDEBAR_VIEW_IDS = ActivitySidebarRegistry?.ids?.MACROS
	? ActivitySidebarRegistry.ids
	: FALLBACK_SIDEBAR_VIEW_IDS;
const DEFAULT_VIEW_ID = (typeof ActivitySidebarRegistry?.getDefaultViewId === 'function'
	? ActivitySidebarRegistry.getDefaultViewId()
	: SIDEBAR_VIEW_IDS.MACROS) || FALLBACK_SIDEBAR_VIEW_IDS.MACROS;
const TREE_VIEW_IDS = new Set(
	typeof ActivitySidebarRegistry?.getTreeViewIds === 'function'
		? ActivitySidebarRegistry.getTreeViewIds()
		: Object.values(FALLBACK_SIDEBAR_VIEW_IDS)
);
const TestId = typeof window !== 'undefined' ? window.TestId : null;
const isMacrosView = (viewId) => {
	// Treat both main Explorer and Work Macros as "macros views"
	if (viewId === SIDEBAR_VIEW_IDS.MACROS || viewId === 'work-macros') return true;
	try {
		const registry = ActivitySidebarRegistry;
		if (registry && typeof registry.resolve === 'function') {
			const meta = registry.resolve(viewId);
			return meta && meta.sideBarId === SIDEBAR_VIEW_IDS.MACROS;
		}
	} catch (_) {}
	return false;
};

class VSCodeActivityBar {
	#pluginState;
	#container;
	#activeView = DEFAULT_VIEW_ID; // Default active view
	#views = new Map();
	#loadingViews = new Set();
	#tooltipElement = null;
	#tooltipTimeout = null;
	#TOOLTIP_DELAY = 500; // ms
	#menuObserver = null; // DO NOT REMOVE: keeps #menu_content visibility classes stable
	#docObserver = null;  // DO NOT REMOVE: rebinds observer when #menu_content is replaced
	#initTs = 0;          // DO NOT CHANGE: used to ignore synthetic clicks during boot
	#IGNORE_CLICKS_BEFORE_MS = 600; // small boot window to avoid programmatic clicks
	#listenerDisposers = [];

	/**
	 * Initialize Activity Bar
	 * @param {PluginState} pluginState - Plugin state manager
	 */
		constructor(pluginState) {
			if (!pluginState) {
				throw new Error('[ActivityBar] PluginState required');
			}
			this.#pluginState = pluginState;
		}

	/**
	 * Initialize Activity Bar component
	 * @returns {Promise<void>}
	 */
	async initialize() {
        // quiet: avoid console logs during UI transitions

		// Get or create container
		this.#container = document.getElementById('vscode-activity-bar');
		if (!this.#container) {
			throw new Error('[ActivityBar] Container #vscode-activity-bar not found');
		}

        const registry = window.ModuleRegistry;
        if (registry && typeof registry.whenReady === 'function') {
            try {
                await registry.whenReady();
            } catch (error) {
                console.warn('[ActivityBar] Module registry readiness failed (continuing with fallback views)', error);
            }
        }

        // Register default views
        this.#registerDefaultViews();

        // Render activity bar
        this.#render();
        this.#syncPaneToggleIcon();

        // Setup event listeners
        this.#setupEventListeners();
        this.#initTs = Date.now();

        // React to module enable/disable
        try {
            const onModulesChanged = () => {
                const before = this.#activeView;
                this.#registerDefaultViews();
                this.#render();
                if (before && before !== SIDEBAR_VIEW_IDS.MACROS && !this.#views.has(before)) {
                    this.setActiveView(SIDEBAR_VIEW_IDS.MACROS);
                }
            };
	            window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, window, 'modules:changed', onModulesChanged);
	        } catch(_) {}

        const sidebarHidden = this.#isSidebarHidden();
        console.log('[ActivityBar] initialize:setActiveView', { sidebarHidden });
        this.setActiveView(sidebarHidden ? null : SIDEBAR_VIEW_IDS.MACROS);

		// Deprecated: legacy class-based visibility observer removed in favor of Sidebar owner.
		this.#setupMenuVisibilityObserver();

        // initialized
	}

	/**
	 * Register default and pluggable views.
	 * Uses ModuleRegistry descriptors so new modules appear automatically.
	 * @private
	 */
	#registerDefaultViews() {
		this.#views = new Map();

		const baseViews = typeof ActivitySidebarRegistry?.getBaseViews === 'function'
			? ActivitySidebarRegistry.getBaseViews()
			: [{
				id: SIDEBAR_VIEW_IDS.MACROS,
				label: 'Explorer',
				sideBarId: SIDEBAR_VIEW_IDS.MACROS,
				treeSlot: SIDEBAR_VIEW_IDS.MACROS,
				type: 'tree',
				icon: SIDEBAR_VIEW_IDS.MACROS
			}];

		baseViews.forEach((viewConfig) => {
			const iconId = viewConfig.icon || viewConfig.id;
			this.#views.set(viewConfig.id, {
				id: viewConfig.id,
				label: viewConfig.label || viewConfig.id,
				icon: this.#resolveModuleIcon(iconId),
				sideBarId: viewConfig.sideBarId || viewConfig.treeSlot || viewConfig.id,
				meta: { ...viewConfig }
			});
		});

		const moduleRegistry = window.ModuleRegistry;
		if (!moduleRegistry || typeof moduleRegistry.getAllDescriptors !== 'function') {
			return;
		}

		const descriptorMap = new Map(
			moduleRegistry.getAllDescriptors()
				.map(descriptor => [descriptor.id, descriptor])
		);
		const blockedModuleIds = new Set(['external-scripts', 'logs']);
		const orderedIds = Array.isArray(moduleRegistry.BUILTINS) ? moduleRegistry.BUILTINS : [];

        orderedIds.forEach((moduleId) => {
			if (blockedModuleIds.has(moduleId)) return;
            const descriptor = descriptorMap.get(moduleId);
            if (!descriptor) return;
			if (typeof moduleRegistry.isEnabled === 'function' && !moduleRegistry.isEnabled(moduleId)) return;

			const sidebarView = Array.isArray(descriptor.views)
				? descriptor.views.find(view => view && view.where === 'left-sidebar')
				: null;
			if (!sidebarView) return;

			const baseMeta = typeof ActivitySidebarRegistry?.resolve === 'function'
				? ActivitySidebarRegistry.resolve(moduleId)
				: ActivitySidebarRegistry?.getById?.(moduleId);

			const tentativeSideBarId = baseMeta?.sideBarId || sidebarView.id || moduleId;
			const nextMeta = {
				id: moduleId,
				label: descriptor.label || baseMeta?.label || moduleId,
				sideBarId: tentativeSideBarId,
				treeSlot: baseMeta?.treeSlot || tentativeSideBarId,
				type: baseMeta?.type || (TREE_VIEW_IDS.has(moduleId) ? 'tree' : (sidebarView.type || 'module')),
				showFilter: baseMeta?.showFilter ?? sidebarView?.showFilter,
				icon: baseMeta?.icon || moduleId
			};

			const icon = this.#resolveModuleIcon(nextMeta.icon, descriptor);

            this.#views.set(moduleId, {
                id: moduleId,
                label: nextMeta.label,
                icon,
                sideBarId: nextMeta.sideBarId,
                descriptor,
                meta: nextMeta
            });
        });

	}

	/**
	 * Resolve SVG icon markup for module descriptors.
	 * Falls back to default icons when a module does not provide custom SVG.
	 * @param {string} moduleId
	 * @param {object} descriptor
	 * @returns {string}
	 * @private
	 */
	#resolveModuleIcon(moduleId, descriptor) {
		const key = moduleId;
		const manualLookup = {
			macros: () => this.#getMacrosIconSVG(),
			'work-macros': () => this.#getWorkFolderIconSVG(),
			examples: () => this.#getExamplesIconSVG(),
			'external-scripts': () => this.#getExternalScriptsIconSVG(),
			ai: () => this.#getAIIconSVG(),
			search: () => this.#getSearchIconSVG(),
			database: () => this.#getDatabaseIconSVG()
		};

		if (manualLookup[key]) {
			try { return manualLookup[key](); } catch (_) {}
		}

		// Allow descriptors to provide inline SVG markup via iconSvg or icon function
		if (descriptor) {
			try {
				if (typeof descriptor.iconSvg === 'string') {
					return descriptor.iconSvg;
				}
				if (typeof descriptor.icon === 'function') {
					return descriptor.icon();
				}
			} catch (_) {}
		}

		// Fallback: reuse Explorer glyph
		return this.#getMacrosIconSVG();
	}

	/**
	 * Render activity bar with all views
	 * Uses fragment for performance (<50ms render target)
	 * @private
	 */
	#render() {
		const fragment = document.createDocumentFragment();

		// Head utility: Toggle Explorer (hide/show sidebar)
		const headToggle = document.createElement('button');
		headToggle.className = 'activity-bar-icon';
		headToggle.dataset.action = 'toggle-sidebar';
		headToggle.setAttribute('aria-label', 'Toggle Explorer');
		headToggle.title = 'Hide/Show Explorer';
		TestId?.setTestId?.(headToggle, 'activity-left-toggle-sidebar-btn');
		try {
			const hidden = this.#isSidebarHidden();
			headToggle.innerHTML = hidden ? this.#getPaneToggleIconSVG(true) : this.#getPaneToggleIconSVG(false);
		} catch(_) {
			headToggle.innerHTML = this.#getPaneToggleIconSVG(false);
		}
		fragment.appendChild(headToggle);

		// Create icon buttons for each view
		this.#views.forEach((view) => {
			const button = this.#createIconButton(view);
			fragment.appendChild(button);
		});

		// Create tooltip element (hidden by default)
		this.#tooltipElement = this.#createTooltipElement();
		fragment.appendChild(this.#tooltipElement);

		// Bottom actions (e.g., Settings)
        const bottom = document.createElement('div');
        bottom.className = 'activity-bar-bottom';
		TestId?.setTestId?.(bottom, 'activity-left-bottom');
		const settingsBtn = document.createElement('button');
		settingsBtn.className = 'activity-bar-icon';
		settingsBtn.setAttribute('aria-label', 'Settings');
		settingsBtn.title = 'Settings';
		TestId?.setTestId?.(settingsBtn, 'activity-left-settings-btn');
		settingsBtn.innerHTML = this.#getSettingsIconSVG();
		settingsBtn.addEventListener('click', (e) => {
			// Do not change active view; just open settings
			e.preventDefault();
			e.stopPropagation();
			try { window.openSettings && window.openSettings(); } catch (_) {}
		});
        bottom.appendChild(settingsBtn);
        fragment.appendChild(bottom);

		// Clear container and append fragment (single reflow)
		this.#container.innerHTML = '';
		this.#container.appendChild(fragment);

        // rendered
    }

    // no loader helpers

	#isSidebarHidden() {
		try {
			const sideBar = document.getElementById('vscode-sidebar');
			if (sideBar && sideBar.style.display) return sideBar.style.display === 'none';
			const ls = localStorage.getItem('macros-tree-pane-hidden');
			return ls === 'true';
		} catch(_) { return false; }
	}

	/**
	 * Create icon button element for view
	 * @param {Object} view - View configuration
	 * @returns {HTMLButtonElement}
	 * @private
	 */
	#createIconButton(view) {
		const button = document.createElement('button');
		button.className = 'activity-bar-icon';
		button.dataset.viewId = view.id;
		const viewSuffix = TestId?.toKebab?.(view.id) || view.id;
		TestId?.setTestId?.(button, `activity-left-view-${viewSuffix}-btn`);
		button.setAttribute('role', 'tab');
		button.setAttribute('aria-label', view.label);
		button.setAttribute('aria-selected', 'false');
		button.setAttribute('tabindex', this.#activeView === view.id ? '0' : '-1');

		// Insert SVG icon
		button.innerHTML = view.icon;

		// Mark as active if this is the active view
		if (this.#activeView === view.id) {
			button.classList.add('active');
			button.setAttribute('aria-selected', 'true');
		}

		if (this.#loadingViews.has(view.id)) {
			button.classList.add('loading');
			button.setAttribute('aria-busy', 'true');
			button.disabled = true;
		}

		return button;
	}

	/**
	 * Create tooltip element (positioned dynamically on hover)
	 * @returns {HTMLDivElement}
	 * @private
	 */
	#createTooltipElement() {
		const tooltip = document.createElement('div');
		tooltip.className = 'activity-bar-tooltip';
		tooltip.setAttribute('role', 'tooltip');
		TestId?.setTestId?.(tooltip, 'activity-left-tooltip');
		tooltip.style.display = 'none';
		return tooltip;
	}

	/**
	 * Toggle loading state for a view button
	 * @param {string} viewId
	 * @param {boolean} isLoading
	 * @private
	 */
	#setViewLoading(viewId, isLoading) {
		if (!viewId || isMacrosView(viewId)) return;
		const button = this.#container ? this.#container.querySelector(`[data-view-id="${viewId}"]`) : null;
		if (isLoading) {
			this.#loadingViews.add(viewId);
			if (button) {
				button.classList.add('loading');
				button.setAttribute('aria-busy', 'true');
				button.disabled = true;
			}
		} else {
			this.#loadingViews.delete(viewId);
			if (button) {
				button.classList.remove('loading');
				button.removeAttribute('aria-busy');
				button.disabled = false;
			}
		}
	}

	/**
	 * Load module resources (if needed) before activating the view.
	 * @param {string} viewId
	 * @private
	 */
	async #activateView(viewId) {
		const registry = window.ModuleRegistry;
		const shouldLoad = viewId && !isMacrosView(viewId) && registry && typeof registry.loadModule === 'function';
		if (shouldLoad && typeof registry.getDescriptor === 'function') {
			const descriptor = registry.getDescriptor(viewId);
			if (descriptor) {
				try {
					this.#setViewLoading(viewId, true);
					await registry.loadModule(viewId);
				} catch (error) {
					console.warn(`[ActivityBar] Failed to load module '${viewId}':`, error);
					this.#setViewLoading(viewId, false);
					this.setActiveView(SIDEBAR_VIEW_IDS.MACROS);
					return;
				}
				this.#setViewLoading(viewId, false);
			}
		}
		this.setActiveView(viewId);
	}

	/**
	 * Setup event listeners for Activity Bar
	 * @private
	 */
	#setupEventListeners() {
		if (!this.#container) return;

		const onClick = (event) => {
			const button = event.target.closest('.activity-bar-icon');
			if (button) {
				// Utility actions (non-view)
				const action = button.dataset && button.dataset.action;
				if (action === 'toggle-sidebar') {
					try { window.toggleTreePane && window.toggleTreePane(); } catch(_) {}
					// Update icon shortly after toggle
					setTimeout(() => {
						try {
							const hidden = this.#isSidebarHidden();
							button.innerHTML = hidden ? this.#getPaneToggleIconSVG(true) : this.#getPaneToggleIconSVG(false);
						} catch(_) {}
					}, 10);
					return;
				}
				// DO NOT REMOVE: Prevent synthetic/programmatic clicks from toggling views during boot
				if (!event.isTrusted) return;
				if (Date.now() - this.#initTs < this.#IGNORE_CLICKS_BEFORE_MS) return;
				const viewId = button.dataset.viewId;
				this.#handleViewClick(viewId);
			}
			};
			window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, this.#container, 'click', onClick);

		// Hover handlers for tooltips
		const onMouseOver = (event) => {
			const button = event.target.closest('.activity-bar-icon');
			if (button) {
				this.#showTooltip(button);
			}
			};
			window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, this.#container, 'mouseover', onMouseOver);

		const onMouseOut = (event) => {
			const button = event.target.closest('.activity-bar-icon');
			if (button) {
				this.#hideTooltip();
			}
			};
			window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, this.#container, 'mouseout', onMouseOut);

		// Keyboard navigation (Arrow keys, Enter, Space)
			const onKeyDown = (event) => {
				this.#handleKeyboardNavigation(event);
			};
			window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, this.#container, 'keydown', onKeyDown);

        // Listen for theme changes (update if needed)
			const onThemeChanged = () => {
	            // theme changed
				// No action needed - CSS custom properties auto-update
			};
			window.DOMListenerUtils?.registerListener?.(this.#listenerDisposers, window, 'vscode:theme:changed', onThemeChanged);

        // listeners attached
	}

	/**
	 * Handle view icon click in the Activity Bar.
	 *
	 * View Architecture (Trinity Analysis Decision - TASK-083-CONSOLE-FIX):
	 * ========================================================================
	 *
	 * This method handles two distinct view types with different coordination patterns:
	 *
	 * 1. Sidebar-coordinated views (sideBarId !== null):
	 *    - Examples: 'macros', 'examples', 'external-scripts'
     *    - Behavior: Emit 'activity-sidebar:view-toggle' event to coordinate with VSCodeSideBar component
	 *    - Event contains: viewId, sideBarId, isActive
	 *    - VSCodeSideBar shows/hides corresponding sidebar panel
	 *
	 * 2. Standalone views (sideBarId === null):
	 *    - None at this time. All views are coordinated via the Sidebar, including 'logs'.
	 *
	 * Architectural Decision (3/3 AI consensus):
	 * -------------------------------------------
	 * - Current null safety check is architecturally sound (SOLID principles satisfied)
	 * - Configuration-driven approach (sideBarId property) enables extensibility
	 * - No refactoring needed unless 3+ standalone view types emerge
	 * - Simple, maintainable, performant (O(1) null check)
	 *
	 * Crash Prevention:
	 * ------------------
     * Emitting 'activity-sidebar:view-toggle' event with sideBarId: null causes VSCodeSideBar
	 * component to crash when trying to show non-existent sidebar. This null check prevents
	 * that crash while allowing standalone views (like Console) to function correctly.
	 *
	 * @param {string} viewId - View identifier ('macros', 'examples', 'external-scripts', 'console')
	 * @private
	 *
	 * @see TASK-083-CONSOLE-FIX Trinity Analysis Report for architectural evaluation
	 * @see #registerDefaultViews() for view registration with sideBarId configuration
	 */
	#handleViewClick(viewId) {
        console.log('[ActivityBar] handleViewClick', { viewId, activeView: this.#activeView, hasView: this.#views.has(viewId) });
		if (!this.#views.has(viewId)) {
			console.warn(`[ActivityBar] Unknown view: ${viewId}`);
			return;
		}

        // view clicked

		// Persist active view; do NOT toggle off to null
		if (viewId === this.#activeView) {
			// Already active; no change
			return;
		}

		if (!isMacrosView(viewId) && this.#loadingViews.has(viewId)) {
			return;
		}

        const registry = window.ModuleRegistry;
        const canLoad = !isMacrosView(viewId) && registry && typeof registry.loadModule === 'function' && typeof registry.getDescriptor === 'function' && registry.getDescriptor(viewId);

        if (canLoad) {
            this.#activateView(viewId).catch((error) => {
                console.warn('[ActivityBar] View activation failed:', error);
                this.#setViewLoading(viewId, false);
            });
        } else {
            this.setActiveView(viewId);
        }

		// Event dispatch handled inside setActiveView()
	}

	/**
	 * Show tooltip for icon button
	 * @param {HTMLButtonElement} button - Icon button element
	 * @private
	 */
	#showTooltip(button) {
		// Clear existing timeout
		if (this.#tooltipTimeout) {
			clearTimeout(this.#tooltipTimeout);
		}

		// Set tooltip text
		const viewId = button.dataset.viewId;
		const view = this.#views.get(viewId);
		if (!view) return;

		this.#tooltipElement.textContent = view.label;

		// Show tooltip after delay (500ms per Trinity recommendation)
		this.#tooltipTimeout = setTimeout(() => {
			// Position tooltip to right of button
			const buttonRect = button.getBoundingClientRect();
			const tooltipRect = this.#tooltipElement.getBoundingClientRect();

			// Calculate position (right of button, vertically centered)
			const left = buttonRect.right + 8; // 8px gap
			const top = buttonRect.top + (buttonRect.height / 2) - (tooltipRect.height / 2);

			this.#tooltipElement.style.left = `${left}px`;
			this.#tooltipElement.style.top = `${top}px`;
			this.#tooltipElement.style.display = 'block';
		}, this.#TOOLTIP_DELAY);
	}

	/**
	 * Hide tooltip
	 * @private
	 */
	#hideTooltip() {
		// Clear timeout if tooltip hasn't shown yet
		if (this.#tooltipTimeout) {
			clearTimeout(this.#tooltipTimeout);
			this.#tooltipTimeout = null;
		}

		// Hide tooltip
		if (this.#tooltipElement) {
			this.#tooltipElement.style.display = 'none';
		}
	}

	/**
	 * Handle keyboard navigation (Arrow keys, Enter, Space)
	 * @param {KeyboardEvent} event - Keyboard event
	 * @private
	 */
	#handleKeyboardNavigation(event) {
		const currentButton = document.activeElement;
		if (!currentButton.classList.contains('activity-bar-icon')) {
			return;
		}

		const viewIds = Array.from(this.#views.keys());
		const currentIndex = viewIds.indexOf(currentButton.dataset.viewId);

		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				this.#focusNextButton(viewIds, currentIndex, 1);
				break;

			case 'ArrowUp':
				event.preventDefault();
				this.#focusNextButton(viewIds, currentIndex, -1);
				break;

			case 'Enter':
			case ' ': // Space
				event.preventDefault();
				this.#handleViewClick(currentButton.dataset.viewId);
				break;

			case 'Home':
				event.preventDefault();
				this.#focusButton(viewIds[0]);
				break;

			case 'End':
				event.preventDefault();
				this.#focusButton(viewIds[viewIds.length - 1]);
				break;
		}
	}

	/**
	 * Focus next/previous button (wrap around)
	 * @param {Array<string>} viewIds - All view IDs
	 * @param {number} currentIndex - Current button index
	 * @param {number} direction - 1 for next, -1 for previous
	 * @private
	 */
	#focusNextButton(viewIds, currentIndex, direction) {
		const nextIndex = (currentIndex + direction + viewIds.length) % viewIds.length;
		this.#focusButton(viewIds[nextIndex]);
	}

	/**
	 * Focus button by view ID
	 * @param {string} viewId - View identifier
	 * @private
	 */
	#focusButton(viewId) {
		const button = this.#container.querySelector(`[data-view-id="${viewId}"]`);
		if (button) {
			button.focus();
		}
	}

	/**
	 * Set active view (updates UI and PluginState)
	 * @param {string|null} viewId - View identifier or null to clear
	 * @public
	 */
	setActiveView(viewId) {
		// Validate view
		if (viewId !== null && !this.#views.has(viewId)) {
			console.warn(`[ActivityBar] Unknown view: ${viewId}`);
			return;
		}

        // set active view

		if (viewId && this.#isSidebarHidden()) {
			try {
				window.toggleTreePane?.(true, { preserveView: viewId });
			} catch (_) {}
		}

		// Update internal state
		this.#activeView = viewId;

		// Update PluginState
		this.#pluginState.updateState({
			activityBar: {
				activeView: viewId
			}
		});

		// Update UI - remove active class from all buttons
		const buttons = this.#container.querySelectorAll('.activity-bar-icon');
		buttons.forEach((button) => {
			button.classList.remove('active');
			button.setAttribute('aria-selected', 'false');
			button.setAttribute('tabindex', '-1');
		});

		// Add active class to selected button
		if (viewId) {
			const activeButton = this.#container.querySelector(`[data-view-id="${viewId}"]`);
			if (activeButton) {
				activeButton.classList.add('active');
				activeButton.setAttribute('aria-selected', 'true');
				activeButton.setAttribute('tabindex', '0');
			}
		}

		// Notify sidebar to show the corresponding panel
		if (viewId) {
	            const view = this.#views.get(viewId);
	            if (view) {
	                const sideBarId = view.sideBarId ?? view.meta?.sideBarId ?? viewId;
	                window.ActivitySidebarMediator?.emitToggle({
	                    viewId,
	                    sideBarId,
	                    isActive: true
	                });
	            }
		}

		// Visibility of sections is coordinated exclusively by VSCodeSideBar via the event above.

		try {
			const treeHost = window.treeHostManager;
			if (treeHost?.setActiveContribution && isMacrosView(viewId)) {
				treeHost.setActiveContribution(viewId);
			} else {
				treeHost?.setActiveView?.(viewId);
			}
		} catch (_) {}

		if (isMacrosView(viewId)) {
			try {
				window.macroTreeManager?.updateMacrosMenu?.({
					skipModuleViews: true,
					viewOverride: viewId
				});
			} catch (_) {}
		}

		this.#syncPaneToggleIcon();
	}

	/**
	 * Deprecated: legacy class-based visibility. Kept as no-op for backward compatibility.
	 * @private
	 */
	#setupMenuVisibilityObserver() {
		try {
			// No-op: responsibility moved to VSCodeSideBar.
			this.#menuObserver?.disconnect?.();
			this.#menuObserver = null;
		} catch (e) {
			console.warn('[ActivityBar] Legacy visibility observer cleanup failed (non-critical):', e?.message || e);
		}
	}

	/**
	 * Get current active view
	 * @returns {string|null}
	 * @public
	 */
	getActiveView() {
		return this.#activeView;
	}

    /**
     * Get SVG icon for Explorer (folder icon)
     * @returns {string} SVG markup
     * @private
     */
	#getMacrosIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
		</svg>`;
	}

	#getWorkFolderIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h8.5c-.7-.86-1.12-1.95-1.12-3.14 0-2.76 2.24-5 5-5 .57 0 1.12.1 1.63.29V8c0-1.1-.9-2-2-2h-6l-2-2z"/>
			<path d="M19.38 14.09l.62 1.91h2l-1.62 1.18.62 1.91-1.62-1.17-1.62 1.17.62-1.91L16 16h2l.62-1.91.76-.0z"/>
		</svg>`;
	}

	#getAIIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M12 2c2.21 0 4 1.79 4 4v1h1c1.66 0 3 1.34 3 3v4c0 1.66-1.34 3-3 3h-1v1c0 2.21-1.79 4-4 4s-4-1.79-4-4v-1H7c-1.66 0-3-1.34-3-3V10c0-1.66 1.34-3 3-3h1V6c0-2.21 1.79-4 4-4Zm-2 7c-.55 0-1 .45-1 1v4c0 .55.45 1 1 1s1-.45 1-1v-1h2v1c0 .55.45 1 1 1s1-.45 1-1v-4c0-.55-.45-1-1-1s-1 .45-1 1v1h-2v-1c0-.55-.45-1-1-1Z" />
		</svg>`;
	}

	/**
	 * Get SVG icon for Examples (book icon)
	 * @returns {string} SVG markup
	 * @private
	 */
	#getExamplesIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z"/>
		</svg>`;
	}

	/**
	 * Get SVG icon for External Scripts (code brackets icon)
	 * TASK-067: Custom icon design matching Material Design style
	 * @returns {string} SVG markup
	 * @private
	 */
	#getExternalScriptsIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z"/>
		</svg>`;
	}

	/**
	 * Get SVG icon for Search (magnifying glass)
	 * @returns {string} SVG markup
	 * @private
	 */
	#getSearchIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79L18.5 20 20 18.5 15.5 14zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>
		</svg>`;
	}

	/**
	 * Get SVG icon for Console (terminal icon)
	 * @returns {string} SVG markup
	 * @private
	 */
	#getConsoleIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M4 5h16c1.1 0 2 .9 2 2v10a2 2 0 0 1-2 2H4c-1.1 0-2-.9-2-2V7a2 2 0 0 1 2-2zm0 2v10h16V7H4zm2.5 8h7v-2h-7v2zm0-4l2.5-2.5L7.5 9 5 11.5 7.5 14l1-1L6.5 11z"/>
		</svg>`;
	}

	#getDatabaseIconSVG() {
		// VSCode-style database cylinder with subtle grid, monochrome via currentColor
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<g>
				<!-- Top disk -->
				<ellipse cx="12" cy="4.5" rx="6" ry="2.5"/>
				<!-- Middle body -->
				<path d="M6 4.5v5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-5c0 1.4-2.7 2.5-6 2.5S6 5.9 6 4.5z"/>
				<!-- Lower body -->
				<path d="M6 9.5v5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-5c0 1.4-2.7 2.5-6 2.5s-6-1.1-6-2.5z"/>
				<!-- Base disk -->
				<path d="M6 14.5v1c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-1c0 1.4-2.7 2.5-6 2.5s-6-1.1-6-2.5z"/>
			</g>
			<!-- Lightweight grid suggestion on the front face -->
			<g opacity="0.85">
				<rect x="8" y="7" width="1.3" height="6.5" />
				<rect x="11.4" y="7" width="1.3" height="6.5" />
				<rect x="14.8" y="7" width="1.3" height="6.5" />
			</g>
		</svg>`;
	}

	/** Pane toggle icon (right arrow when hidden, left arrow when visible) */
	#getPaneToggleIconSVG(hidden) {
		return hidden
			? `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M10 6l6 6-6 6-1.4-1.4L13.2 12 8.6 7.4 10 6z"/></svg>`
			: `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M14 18L8 12l6-6 1.4 1.4L10.8 12l4.6 4.6L14 18z"/></svg>`;
	}

	#syncPaneToggleIcon() {
		if (!this.#container) return;
		const button = this.#container.querySelector('[data-action="toggle-sidebar"]');
		if (!button) return;
		try {
			const hidden = this.#isSidebarHidden();
			button.innerHTML = this.#getPaneToggleIconSVG(hidden);
		} catch (_) {
			button.innerHTML = this.#getPaneToggleIconSVG(false);
		}
	}

	/**
	 * Get SVG icon for Settings (gear)
	 * @returns {string}
	 * @private
	 */
	#getSettingsIconSVG() {
		return `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
			<path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.06 7.06 0 0 0-1.63-.95l-.36-2.55A.5.5 0 0 0 14.29 2h-4.58a.5.5 0 0 0-.49.41l-.36 2.55c-.58.23-1.12.54-1.63.95l-2.39-.96a.5.5 0 0 0-.6.22L2.33 8.5a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.51.41 1.05.72 1.63.95l.36 2.55a.5.5 0 0 0 .49.41h4.58a.5.5 0 0 0 .49-.41l.36-2.55c.58-.23 1.12-.54 1.63-.95l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"/>
		</svg>`;
	}

	syncSidebarToggleIcon() {
		this.#syncPaneToggleIcon();
	}

	/**
	 * Cleanup and destroy Activity Bar
	 * @public
	 */
	destroy() {
        // destroying

		// Clear tooltip timeout
		if (this.#tooltipTimeout) {
			clearTimeout(this.#tooltipTimeout);
			this.#tooltipTimeout = null;
			}

			// Remove listeners
			try { window.DOMListenerUtils?.disposeAll?.(this.#listenerDisposers) } catch (_) {}
			this.#listenerDisposers = [];

		// Disconnect observers
		try { this.#menuObserver?.disconnect?.(); } catch (_) {}
		this.#menuObserver = null;
		try { this.#docObserver?.disconnect?.(); } catch (_) {}
		this.#docObserver = null;

		// Clear container
		if (this.#container) {
			this.#container.innerHTML = '';
		}

		// Clear references
		this.#views.clear();
		this.#loadingViews.clear();
		this.#tooltipElement = null;
		this.#container = null;

        // destroyed
	}
}

// Export for global access (legacy compatibility pattern)
if (typeof window !== 'undefined') {
	window.VSCodeActivityBar = VSCodeActivityBar;
}

/**
 * ADR References:
 * - ADR-001-controller-led-architecture
 * - ADR-026-plugin-architecture
 * - ADR-038-macro-tab-snapshot-guard
 * - ADR-039-plugin-startup-architecture
 *
 * @fileoverview Main Entry Point and Controller for OnlyOffice Macros Plugin
 * @description Orchestrates all plugin modules, manages initialization lifecycle,
 * and sets up critical global exports that prevent button loss during UI updates.
 * This controller follows the modular architecture pattern with centralized state
 * management and proper separation of concerns across core, manager, UI, and API layers.
 *
 * Architecture:
 * - Controller Pattern: MacrosPluginController orchestrates all modules
 * - Centralized State: PluginState manages all state with immutable updates
 * - Module Independence: Loosely-coupled modules with clear responsibilities
 * - Legacy Compatibility: Global exports for backward compatibility with onclick handlers
 *
 * CRITICAL - Button Loss Prevention System:
 * The plugin uses innerHTML replacement for tree updates, which destroys event listeners.
 * To prevent button loss, we use a global window export pattern:
 * 1. All UI functions are exported to window object
 * 2. HTML uses onclick="window.functionName()" pattern (not addEventListener)
 * 3. Global functions survive innerHTML replacement during UI rebuilds
 * 4. State management keeps UI synchronized across updates
 *
 * Key Global Exports (Required for UI Functionality):
 * - window.pluginState: Core state management instance
 * - window.macroManager: Macro CRUD operations
 * - window.editor: Monaco editor manager instance
 * - window.onItemClick: Macro selection handler
 * - window.runCurrentMacro: Run button functionality
 * - window.showRename/unShowRename: Rename dialog handlers
 * - window.toggleTreePane: Tree pane toggle handler
 * - window.createNewMacro: Add new macro button handler
 *
 * @module main
 * @version 2.3.0
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @see {@link /scripts/core/plugin-state.js} Centralized State Management
 * @author R7 Team
 */

/* global ResourceManager */

// =============================================================================
// PHASE 3: PLUGIN SYSTEM FEATURE FLAG (ADR-003)
// =============================================================================
/**
 * Feature flag to enable new plugin architecture
 *
 * **Default: false** (use legacy hardcoded managers - production stable)
 *
 * Set to **true** to enable new plugin system:
 * - Plugin-based architecture with hot-reload capability
 * - Event-driven communication via EventBus
 * - Dynamic dependency resolution via PluginManager
 * - PluginContext for service injection
 *
 * **Rollback Plan**: Set to false to revert to legacy system immediately
 *
 * @constant {boolean}
 * @default false
 * @see .memory_bank/adr/current/ADR-003-Plugin-Architecture-System.md
 */
const ENABLE_PLUGIN_SYSTEM = false;

/**
 * Feature flag to load macros automatically during startup
 *
 * **Default: true** (hydrate user macros/examples during `handlePluginInit()`)
 *
 * Set to **false** to skip automatic loading and require manual hydration.
 *
 * @constant {boolean}
 * @default true
 */
const ENABLE_STARTUP_MACRO_LOAD = true;

/**
 * Explorer tree refactor: feature flag for new host
 *
 * **Default: false** (use legacy TreeHostManager)
 *
 * Set to **true** to enable ExplorerTreeHost scaffolding with renderer/state
 * while keeping legacy manager as compatibility fallback.
 *
 * @constant {boolean}
 * @default false
 */
const ENABLE_EXPLORER_TREE_HOST = false;

/**
 * Explorer sidebar layout: dedicated panel per view
 *
 * **Default: true** (panels enabled)
 *
 * Set to **false** to retain the legacy unified tree layout. Guards all DOM
 * restructuring so rollout can be reversed instantly if regressions surface.
 *
 * @constant {boolean}
 * @default true
 */
const ENABLE_EXPLORER_VIEW_PANELS = true
const ENABLE_EXPLORER_EXAMPLES_V2 = false

// Agentic system feature flag (TASK-135)
const ENABLE_AGENT_CORE = true

// WASM data service feature flags (ADR-084)
const USE_WASM_DATA_SERVICE_FOR_MACROS = true
const ALLOW_LEGACY_SLIDERDATASDK = false

// Current workbook data source for SQLite Notebook (ADR-086)
// Default is true; can be overridden by SettingsManager via SettingsStore (useCurrentWorkbookAsSource).
const ENABLE_CURRENT_WORKBOOK_DATASOURCE = true

// Universal document export API (ADR-085)
// Guard for batched export + current document snapshot helpers.
// Default: true in dev builds so features are exercised by default.
const ENABLE_DOCUMENT_EXPORT_API = true

if (typeof window !== 'undefined') {
  window.ENABLE_PLUGIN_SYSTEM = ENABLE_PLUGIN_SYSTEM
  window.ENABLE_STARTUP_MACRO_LOAD = ENABLE_STARTUP_MACRO_LOAD
  window.ENABLE_EXPLORER_TREE_HOST = ENABLE_EXPLORER_TREE_HOST
  window.ENABLE_EXPLORER_VIEW_PANELS = ENABLE_EXPLORER_VIEW_PANELS
  window.ENABLE_EXPLORER_EXAMPLES_V2 = ENABLE_EXPLORER_EXAMPLES_V2
  window.ENABLE_AGENT_CORE = ENABLE_AGENT_CORE
  window.USE_WASM_DATA_SERVICE_FOR_MACROS = USE_WASM_DATA_SERVICE_FOR_MACROS
  window.ALLOW_LEGACY_SLIDERDATASDK = ALLOW_LEGACY_SLIDERDATASDK
  window.ENABLE_CURRENT_WORKBOOK_DATASOURCE = ENABLE_CURRENT_WORKBOOK_DATASOURCE
  window.ENABLE_DOCUMENT_EXPORT_API = ENABLE_DOCUMENT_EXPORT_API
}

function logCore (level, category, ...args) {
  const root = typeof window !== 'undefined' ? window : null
  const logService = root && root.LogService
  const normalizedLevel = (level || 'info').toLowerCase()
  const cat = category || 'macros'
  if (logService) {
    try {
      if (normalizedLevel === 'error') {
        logService.logError(cat, ...args)
      } else if (normalizedLevel === 'warn') {
        logService.logWarning(cat, ...args)
      } else if (normalizedLevel === 'debug') {
        logService.logDebug(cat, ...args)
      } else if (normalizedLevel === 'trace') {
        logService.logTrace(cat, ...args)
      } else {
        logService.logInfo(cat, ...args)
      }
      return
    } catch (_) {}
  }
  try {
    const method = normalizedLevel === 'error'
      ? 'error'
      : (normalizedLevel === 'warn' ? 'warn' : 'log')
    const prefix = `[${cat}]`
    root?.console?.[method]?.(prefix, ...args)
  } catch (_) {}
}

/**
 * Ensures OnlyOffice plugin callbacks exist so host invocations do not crash
 * when bootstrap fails before handlers are attached. Stubs are replaced with
 * real implementations during DOMContentLoaded once the controller is ready.
 */
function ensureAscPluginStubs () {
  if (typeof window === 'undefined') return
  const asc = window.Asc = window.Asc || {}
  asc.plugin = asc.plugin || {}

  if (typeof asc.plugin.init !== 'function') {
    asc.plugin.init = function () {
      console.warn('[MacrosPluginController] init stub invoked before controller registration')
    }
  }

  if (typeof asc.plugin.button !== 'function') {
    asc.plugin.button = function (buttonId) {
      console.warn('[MacrosPluginController] button stub invoked before controller registration', { buttonId })
    }
  }

  if (typeof asc.plugin.event_onPluginClose !== 'function') {
    asc.plugin.event_onPluginClose = function () {
      console.warn('[MacrosPluginController] close stub invoked before controller registration')
    }
  }
}

ensureAscPluginStubs()

// Expose unified theme application entry for both early (index.html) and later handlers
if (typeof window !== 'undefined') {
    window.applyMacrosTheme = function (theme) {
        try { MacrosPluginController.applyTheme(theme) } catch (_) {}
    }

    // WS-A: Lightweight performance instrumentation & long task observer
  ;(function initPerf() {
      try {
        const root = window
        root.__Perf = root.__Perf || { measures: [], longTasks: [], events: [] }
        // Patch performance.measure to tap into measures for quick inspection
        const origMeasure = performance.measure?.bind(performance)
        if (origMeasure) {
          performance.measure = function(name, start, end) {
            try {
              const entry = origMeasure(name, start, end)
              try { root.__Perf.measures.push({ name, start, end, ts: Date.now() }) } catch (_) {}
              return entry
            } catch (e) {
              try { root.__Perf.events.push({ type: 'measure:error', name, error: String(e) }) } catch (_) {}
              throw e
            }
          }
        }
        // Long Task observer if supported
        if ('PerformanceObserver' in window && 'PerformanceLongTaskTiming' in window) {
          const obs = new PerformanceObserver((list) => {
            list.getEntries().forEach((entry) => {
              try {
                root.__Perf.longTasks.push({
                  name: entry.name,
                  startTime: entry.startTime,
                  duration: entry.duration
                })
              } catch (_) {}
            })
          })
          try { obs.observe({ type: 'longtask', buffered: true }) } catch (_) {}
          root.__Perf._observer = obs
        }
      } catch (_) {}
    })()

    // Start perf budgets monitor if available (C2)
    ;(function startPerfBudgets(){
      try {
        const root = window
        const debugEnabled = !!(root.debug && root.debug.isDebugMode)
        const explicitlyEnabled = !!root.ENABLE_PERF_BUDGET_MONITOR
        // Avoid running the budget monitor for normal users; reserve it for
        // dev/debug sessions or explicit opt-in to reduce background work.
        if (!debugEnabled && !explicitlyEnabled) return

        const budgets = {
          'editor:init': 2500,
          'editor:contextmenu': 50,
          'tree:update': 120,
          'external:render': 120,
          'rightpane:open': 80,
          'debug:mount': 150,
          // SQLite Notebook and WASM data service (global plan)
          'notebook:open': 2000,
          'notebook:run': 2500,
          'notebook:wasm:init': 8000,
          'notebook:wasm:loadFile': 8000,
          'notebook:wasm:loadBuffer': 8000
        }
        if (root.PerfMetrics && typeof root.PerfMetrics.startPerfBudgetMonitor === 'function') {
          root.__PerfBudgetHandle = root.PerfMetrics.startPerfBudgetMonitor(budgets, 5000)
        }
      } catch (_) {}
    })()
}

/**
 * @class MacrosPluginController
 * @description Main controller that orchestrates all plugin modules and manages
 * the complete plugin lifecycle from initialization to shutdown. Follows the
 * controller pattern to coordinate between core, manager, UI, and API layers
 * while maintaining centralized state management.
 *
 * Responsibilities:
 * - Initialize all plugin modules in correct dependency order
 * - Set up OnlyOffice plugin event handlers (init, button, theme, translations)
 * - Export global window objects for legacy compatibility
 * - Handle plugin lifecycle: init → use → save → close
 * - Coordinate between state management, UI, and API layers
 * - Manage theme synchronization with OnlyOffice editor
 *
 * CRITICAL - Global Export Pattern:
 * This controller exports all module instances to window object to support
 * the inline onclick handler pattern used in the tree UI. Without these exports,
 * buttons would stop working after innerHTML updates.
 *
 * @example
 * // Controller is created and initialized on DOMContentLoaded
 * const controller = new MacrosPluginController();
 * await controller.initialize();
 *
 * // OnlyOffice calls plugin init event
 * window.Asc.plugin.init = () => controller.handlePluginInit();
 *
 * // User clicks OK/Cancel button
 * window.Asc.plugin.button = (id) => controller.handlePluginButton(id);
 */
class MacrosPluginController {
    /**
     * Centralized plugin state manager
     * @private
     * @type {PluginState}
     */
    #pluginState;

    /**
     * OnlyOffice API wrapper instance
     * @private
     * @type {OnlyOfficeAPIManager}
     */
    #apiManager;

    /**
     * Macro CRUD operations manager
     * @private
     * @type {MacroManager}
     */
    #macroManager;

    /**
     * Per-macro Monaco model coordinator
     * @private
     * @type {MacroDocumentService|null}
     */
    #macroDocumentService = null;

    /**
     * Monaco Editor integration manager
     * @private
     * @type {MonacoEditorManager}
     */
    #monacoEditorManager;

    /**
     * Macro tree UI manager
     * @private
     * @type {MacroTreeManager}
     */
    #treeManager;

    /**
     * Explorer tree host manager
     * @private
     * @type {TreeHostManager}
     */
    #treeHostManager;

    /**
     * Context menu system manager
     * @private
     * @type {ContextMenuManager}
     */
    #contextMenuManager;

    /**
     * Drag-and-drop functionality manager
     * @private
     * @type {DragDropManager}
     */
    #dragDropManager;

    /**
     * Console output panel manager (TASK-014)
     * @private
     * @type {ConsoleManager}
     */
    #consoleManager;

    /**
     * Settings UI manager (TASK-033)
     * @private
     * @type {SettingsManager}
     */
    #settingsManager;

    /**
     * Resource lifecycle manager (TASK-073 Phase 4)
     * @private
     * @type {ResourceManager}
     */
    #resourceManager;

    /**
     * Status line manager (TASK-075 Feature 2)
     * @private
     * @type {StatusLineManager}
     */
    #statusLineManager;

    /**
     * Window controls manager (TASK-078)
     * @private
     * @type {WindowControlsManager}
     */
    #windowControlsManager;

    /**
     * VSCode theme manager (TASK 1.1)
     * @private
     * @type {VSCodeThemeManager}
     */
    #vscodeThemeManager;

    /**
     * VSCode Activity Bar manager (TASK 1.2)
     * @private
     * @type {VSCodeActivityBar}
     */
    #activityBarManager;

    /**
     * VSCode Side Bar manager (TASK-082)
     * @private
     * @type {VSCodeSideBar}
     */
    #sideBarManager;

    /**
     * SDK Integration manager (TASK-083)
     * @private
     * @type {SDKIntegrationManager}
     */
    #sdkIntegrationManager;

    /** @type {ErrorPopupManager} */
    #errorPopupManager;

    /**
     * Explorer orchestration shell (Revision R1)
     * @private
     * @type {ExplorerShell|null}
     */
    #explorerShell = null;

    /**
     * Disposers for ExplorerTreeHost legacy bridge contributions
     * @private
     * @type {Array<Function>}
     */
    #explorerTreeContributionDisposers = [];

    /**
     * Disposer for ExplorerTreeHost macros contribution
     * @private
     * @type {Function|null}
     */
    #macrosContributionDisposer = null;

    /**
     * Scrollbar controller (TASK-116-PART-10)
     * @private
     * @type {ScrollbarController}
     */
    #scrollbarController;

    /**
     * Disposer for ExplorerTreeHost examples contribution
     * @private
     * @type {Function|null}
     */
    #examplesContributionDisposer = null;

    /**
     * Disposer for ExplorerTreeHost external scripts contribution
     * @private
     * @type {Function|null}
     */
    #externalScriptsContributionDisposer = null;

    /**
     * Reference to legacy TreeHostManager used for bridge fallbacks
     * @private
     * @type {TreeHostManager|null}
     */
    #legacyTreeHost = null;

    /**
     * Code graph analyzer for real-time API call detection (TASK-103-PHASE1)
     * @private
     * @type {CodeGraphAnalyzer|null}
     */
    #codeGraphAnalyzer = null;

    /**
     * Monaco decoration manager for API call highlighting (TASK-103-PHASE1)
     * @private
     * @type {MonacoDecorationManager|null}
     */
    #monacoDecorationManager = null;

    /**
     * Hover provider for API documentation tooltips (TASK-103-PHASE2.1)
     * @private
     * @type {HoverProvider|null}
     */
    #hoverProvider = null;

    /**
     * Code lens provider for API usage counts (TASK-103-PHASE2.2)
     * @private
     * @type {CodeLensProvider|null}
     */
    #codeLensProvider = null;

    /**
     * Debug plugins integration manager (TASK-129)
     * @private
     * @type {DebugPluginsIntegration|null}
     * @description Orchestrates 5 debug plugins: Code Coverage, API Inspector, Performance, Linter, Code Graph Visualization
     */
    #debugPluginsIntegration = null;

    /**
     * Agent Engine readiness flag (TASK-135)
     * @private
     * @type {boolean}
     */
    #agentEngineReady = false;

    /**
     * Flag indicating if controller is initialized
     * @private
     * @type {boolean}
     */
    #initialized = false;

    /**
     * Flag indicating if controller resources have been disposed
     * @private
     * @type {boolean}
     */
    #disposed = false;

    /**
     * Flag indicating that controller is in the process of shutting down
     * @private
     * @type {boolean}
     */
    #shuttingDown = false;

    /**
     * Abort controller for the current plugin session (shutdown-safe async)
     * @private
     * @type {AbortController|null}
     */
    #sessionAbortController = null;

    /**
     * Counter for initialization synchronization (OnlyOffice API requirement)
     * @private
     * @type {number}
     */
    #initCounter = 0;

    /**
     * Timer for debouncing window resize events (TASK-048 AUTO-SAVE)
     * @private
     * @type {number|null}
     */
    #resizeDebounceTimer = null;

    /**
     * ResourceManager id for the window resize listener (TASK-048 AUTO-SAVE)
     * @private
     * @type {string|null}
     */
    #windowResizeListenerResourceId = null;

    /**
     * ResourceManager id for deferred debug plugin init listener (TASK-129)
     * @private
     * @type {string|null}
     */
    #debugPluginsLoadedListenerResourceId = null;

    /**
     * Flag to track programmatic window resizes (TASK-048 AUTO-SAVE)
     * @private
     * @type {boolean}
     * @description Set to true before programmatic resizes (maximize/restore) to prevent
     * auto-save. Automatically reset to false after resize completes.
     */
    #isProgrammaticResize = false;

    /**
     * Last known reason for marking resize as programmatic (debug only)
     * @private
     * @type {string|null}
     */
    #lastProgrammaticResizeReason = null;

    /**
     * Legacy global variables for backward compatibility with older code
     * @private
     * @type {Object}
     * @property {*} Content - Legacy macro content accessor (now handled by PluginState)
     * @property {*} editor - Legacy editor accessor (now handled by MonacoEditorManager)
     * @property {number} zoom - UI zoom level
     * @property {boolean} isDisable - Flag to prevent recursive editor updates
     * @property {boolean} isShowRename - Flag indicating rename dialog visibility
     */
    #legacyGlobals = {
        Content: null,
        editor: null,
        zoom: 1,
        isDisable: false,
        isShowRename: false
    };

    // === PHASE 3: Plugin System Components (ADR-003) ===
    /**
     * Global plugin context for dependency injection (plugin system only)
     * @private
     * @type {PluginContext|null}
     */
    #globalContext = null;

    /**
     * Plugin manager for dynamic plugin loading (plugin system only)
     * @private
     * @type {PluginManager|null}
     */
    #pluginManager = null;

    /**
     * Creates a new MacrosPluginController instance
     * @description Initializes module instances using either plugin system (dynamic)
     * or legacy system (hardcoded) based on ENABLE_PLUGIN_SYSTEM feature flag.
     * Sets up global exports for legacy compatibility. Modules are not yet initialized
     * (async initialization happens in initialize() method).
     *
     * **PHASE 3 (ADR-003)**: Dual initialization paths:
     * - If ENABLE_PLUGIN_SYSTEM = true: Uses plugin system with dependency injection
     * - If ENABLE_PLUGIN_SYSTEM = false: Uses legacy hardcoded manager pattern
     *
     * **Rollback Plan**: Set ENABLE_PLUGIN_SYSTEM to false to revert to legacy system.
     */
    constructor() {
        if (ENABLE_PLUGIN_SYSTEM) {
            // Plugin System Path: Dynamic plugin loading with dependency injection
            window.debug?.info('PluginController', 'Using PLUGIN SYSTEM initialization (ENABLE_PLUGIN_SYSTEM = true)');

            // Core modules still needed for both paths
            this.#pluginState = new PluginState();
            this.#apiManager = new OnlyOfficeAPIManager();
            this.#resourceManager = new ResourceManager('MacrosPluginController');

            // Initialize plugin system (PluginContext, EventBus, PluginManager)
            this.#initializePluginSystem();

            // Export legacy globals for backward compatibility
            this.#setupLegacyGlobals();
        } else {
            // Legacy System Path: Hardcoded manager instantiation
            window.debug?.info('PluginController', 'Using LEGACY SYSTEM initialization (ENABLE_PLUGIN_SYSTEM = false)');

            // Create all managers using hardcoded pattern
            this.#initializeLegacySystem();

            // Export legacy globals for onclick handlers
            this.#setupLegacyGlobals();
        }
    }

    /**
     * Wraps a legacy TreeHostManager with ExplorerTreeHost when feature flag is enabled.
     * Gracefully falls back to legacy host if new scaffolding is unavailable.
     * @private
     * @param {TreeHostManager} baseHost
     * @param {Object} options
     * @returns {TreeHostManager|ExplorerTreeHost}
     */
    #wrapTreeHostManager(baseHost, options = {}) {
        this.#legacyTreeHost = baseHost || null;
        const flagServiceEnabled = (() => {
            try {
                return !!(typeof window !== 'undefined' && window.featureFlagService?.isEnabled?.('EXPLORER_TREE_HOST'));
            } catch (_) {
                return false;
            }
        })();
        if (!ENABLE_EXPLORER_TREE_HOST && !flagServiceEnabled) {
            this.#teardownExplorerTreeBridge();
            return baseHost;
        }
        if (typeof ExplorerTreeHost === 'undefined') {
            window.debug?.warn?.('Main', 'ExplorerTreeHost not available, using legacy TreeHostManager');
            this.#teardownExplorerTreeBridge();
            return baseHost;
        }
        try {
            const state = (typeof ExplorerTreeState !== 'undefined') ? new ExplorerTreeState() : undefined;
            const renderer = (typeof ExplorerTreeRenderer !== 'undefined') ? new ExplorerTreeRenderer() : undefined;
            const host = new ExplorerTreeHost({
                legacyHost: baseHost,
                state,
                renderer,
                eventBus: options.eventBus || null,
                featureFlag: 'ENABLE_EXPLORER_TREE_HOST'
            });
            this.#registerExplorerTreeBridge(host, baseHost);
            return host;
        } catch (error) {
            console.warn('[Main] ExplorerTreeHost wrapper failed, using legacy host', error);
            this.#teardownExplorerTreeBridge();
            return baseHost;
        }
    }

    #registerExplorerTreeBridge(host, legacyHost, options = {}) {
        this.#teardownExplorerTreeBridge();
        if (!host || typeof host.registerContribution !== 'function') return;
        if (!legacyHost) return;
        if (legacyHost === host) return;

        const skip = Array.isArray(options.skipSlots) ? options.skipSlots : [];
        const slots = [
            { id: 'macros', priority: 120 },
            { id: 'examples', priority: 110 },
            { id: 'external-scripts', priority: 100 }
        ].filter((slot) => !skip.includes(slot.id));

        const disposers = [];
        slots.forEach((slot) => {
            const disposer = host.registerContribution({
                id: slot.id,
                priority: slot.priority,
                render: ({ container, context }) => {
                    const payload = context || {};
                    if (container) {
                        container.setAttribute('data-legacy-bridge', slot.id);
                        container.style.display = 'none';
                        container.replaceChildren();
                    }
                    try { legacyHost?.updateSlot?.(slot.id, payload); } catch (error) {
                        console.warn('[ExplorerTreeBridge] render update failed', slot.id, error?.message || error);
                    }
                },
                update: ({ context }) => {
                    const payload = context || {};
                    try { legacyHost?.updateSlot?.(slot.id, payload); } catch (error) {
                        console.warn('[ExplorerTreeBridge] update failed', slot.id, error?.message || error);
                    }
                }
            });
            if (typeof disposer === 'function') {
                disposers.push(disposer);
            }
        });

        this.#explorerTreeContributionDisposers = disposers;
    }

    #teardownExplorerTreeBridge() {
        if (Array.isArray(this.#explorerTreeContributionDisposers)) {
            while (this.#explorerTreeContributionDisposers.length) {
                const dispose = this.#explorerTreeContributionDisposers.pop();
                try { dispose?.(); } catch (error) {
                    console.warn('[ExplorerTreeBridge] contribution disposer failed', error?.message || error);
                }
            }
        }
        this.#explorerTreeContributionDisposers = [];
    }

    #clearExplorerTreeContributions() {
        if (typeof this.#macrosContributionDisposer === 'function') {
            try { this.#macrosContributionDisposer(); } catch (error) {
                console.warn('[Main] Explorer contribution disposer failed', 'macros', error);
            }
        }
        if (typeof this.#examplesContributionDisposer === 'function') {
            try { this.#examplesContributionDisposer(); } catch (error) {
                console.warn('[Main] Explorer contribution disposer failed', 'examples', error);
            }
        }
        if (typeof this.#externalScriptsContributionDisposer === 'function') {
            try { this.#externalScriptsContributionDisposer(); } catch (error) {
                console.warn('[Main] Explorer contribution disposer failed', 'external-scripts', error);
            }
        }
        this.#macrosContributionDisposer = null;
        this.#examplesContributionDisposer = null;
        this.#externalScriptsContributionDisposer = null;
    }

    #setupExplorerTreeContributions() {
        this.#teardownExplorerTreeBridge();
        this.#clearExplorerTreeContributions();

        if (typeof ExplorerTreeHost === 'undefined' || !(this.#treeHostManager instanceof ExplorerTreeHost)) {
            this.#registerExplorerTreeBridge(this.#treeHostManager, this.#legacyTreeHost);
            return;
        }

        const host = this.#treeHostManager;
        const legacyHost = this.#legacyTreeHost;
        const registry = (typeof window !== 'undefined' && (window.resolveSharedTreeRegistry?.() || window.treeRegistry)) || null;

        const skipSlots = [];

        if (typeof registerMacrosExplorerContribution === 'function' && this.#treeManager) {
            try {
                const disposer = registerMacrosExplorerContribution({
                    host,
                    treeManager: this.#treeManager,
                    registry,
                    pluginState: this.#pluginState
                }) || null;
                if (typeof disposer === 'function') {
                    this.#macrosContributionDisposer = disposer;
                    skipSlots.push('macros');
                }
            } catch (error) {
                console.warn('[Main] Failed to register macros explorer contribution', error);
            }
        }

        if (typeof registerExamplesExplorerContribution === 'function') {
            try {
                const disposer = registerExamplesExplorerContribution({
                    host,
                    registry,
                    pluginState: this.#pluginState
                }) || null;
                if (typeof disposer === 'function') {
                    this.#examplesContributionDisposer = disposer;
                    skipSlots.push('examples');
                }
            } catch (error) {
                console.warn('[Main] Failed to register examples explorer contribution', error);
            }
        } else {
            skipSlots.push('examples');
        }

        if (typeof registerExternalScriptsExplorerContribution === 'function') {
            try {
                const disposer = registerExternalScriptsExplorerContribution({
                    host,
                    registry,
                    pluginState: this.#pluginState
                }) || null;
                if (typeof disposer === 'function') {
                    this.#externalScriptsContributionDisposer = disposer;
                    skipSlots.push('external-scripts');
                }
            } catch (error) {
                console.warn('[Main] Failed to register external scripts explorer contribution', error);
            }
        } else {
            skipSlots.push('external-scripts');
        }

        this.#registerExplorerTreeBridge(host, legacyHost, { skipSlots });
    }

    #disposeExplorerTreeContributions() {
        this.#clearExplorerTreeContributions();
        this.#teardownExplorerTreeBridge();
    }

    #disposeManagedResources() {
        const runSafe = (label, fn) => {
            if (typeof fn !== 'function') {
                return false;
            }

            try {
                const result = fn();
                if (result && typeof result.then === 'function') {
                    result.catch((error) => {
                        console.warn(`[Main] ${label} dispose failed (async)`, error?.message || error);
                    });
                }
                return true;
            } catch (error) {
                console.warn(`[Main] ${label} dispose failed`, error?.message || error);
                return false;
            }
        };

        const disposeUsing = (label, target, methods = ['dispose']) => {
            if (!target) {
                return false;
            }

            const methodName = methods.find((name) => typeof target[name] === 'function') || null;
            if (!methodName) {
                if (typeof window !== 'undefined') {
                    window.debug?.warn?.('PluginLifecycle', `${label} missing disposer`, { methods });
                } else {
                    console.warn(`[Main] ${label} missing disposer`, { methods });
                }
                return false;
            }

            return runSafe(label, () => target[methodName]());
        };

        if (this.#resizeDebounceTimer) {
            try { clearTimeout(this.#resizeDebounceTimer) } catch (_) {}
            this.#resizeDebounceTimer = null
        }
        this.#windowResizeListenerResourceId = null
        this.#debugPluginsLoadedListenerResourceId = null
        try {
            if (typeof window !== 'undefined') {
                window.__MainWindowResizeBound = false
            }
        } catch (_) {}

        disposeUsing('ActivityBar', this.#activityBarManager, ['destroy', 'dispose']);
        this.#activityBarManager = null;

        disposeUsing('SideBar', this.#sideBarManager, ['destroy', 'dispose']);
        this.#sideBarManager = null;

        disposeUsing('DragDropManager', this.#dragDropManager, ['dispose']);
        this.#dragDropManager = null;

        disposeUsing('ContextMenuManager', this.#contextMenuManager, ['dispose']);
        this.#contextMenuManager = null;

        disposeUsing('ConsoleManager', this.#consoleManager, ['destroy', 'dispose']);
        this.#consoleManager = null;

        disposeUsing('SettingsManager', this.#settingsManager, ['dispose', 'destroy', 'teardown']);
        this.#settingsManager = null;

        disposeUsing('StatusLineManager', this.#statusLineManager, ['destroy', 'dispose']);
        this.#statusLineManager = null;

        disposeUsing('WindowControlsManager', this.#windowControlsManager, ['destroy', 'dispose']);
        this.#windowControlsManager = null;

        disposeUsing('VSCodeThemeManager', this.#vscodeThemeManager, ['destroy', 'dispose']);
        this.#vscodeThemeManager = null;

        disposeUsing('SDKIntegrationManager', this.#sdkIntegrationManager, ['destroy', 'dispose']);
        this.#sdkIntegrationManager = null;

        // Update toolbar/bridge state before tearing editor down
        try { window.editorCommandBridge?.registerEditor?.(null) } catch (_) {}

        disposeUsing('MonacoEditorManager', this.#monacoEditorManager, ['dispose', 'destroy']);
        this.#monacoEditorManager = null;

        disposeUsing('MacroTreeManager', this.#treeManager, ['dispose', 'destroy']);
        this.#treeManager = null;

        disposeUsing('TreeHostManager', this.#treeHostManager, ['dispose', 'destroy']);
        this.#treeHostManager = null;

        disposeUsing('ScrollbarController', this.#scrollbarController, ['dispose', 'destroy']);
        this.#scrollbarController = null;

        disposeUsing('ExplorerShell', this.#explorerShell, ['dispose', 'destroy']);
        this.#explorerShell = null;

        disposeUsing('MacroManager', this.#macroManager, ['dispose', 'destroy']);
        this.#macroManager = null;

        disposeUsing('MacroDocumentService', this.#macroDocumentService, ['dispose', 'destroy']);
        this.#macroDocumentService = null;

        disposeUsing('ResourceManager', this.#resourceManager, ['cleanup', 'disposeAll']);
        this.#resourceManager = null;

        disposeUsing('PluginState', this.#pluginState, ['dispose']);
        this.#pluginState = null;

        disposeUsing('PluginManager', this.#pluginManager, ['dispose', 'destroy', 'deactivateAll']);
        this.#pluginManager = null;

        disposeUsing('PluginContext', this.#globalContext, ['dispose', 'destroy']);
        this.#globalContext = null;

        disposeUsing('CodeGraphAnalyzer', this.#codeGraphAnalyzer, ['dispose', 'destroy']);
        this.#codeGraphAnalyzer = null;

        // TASK-129: Dispose debug plugins (Code Coverage, API Inspector, Performance, Linter, Code Graph Visualization)
        // DebugPluginsIntegration.dispose() handles cleanup of all plugins including Code Graph Visualization
        disposeUsing('DebugPluginsIntegration', this.#debugPluginsIntegration, ['dispose', 'destroy']);
        this.#debugPluginsIntegration = null;

        disposeUsing('MonacoDecorationManager', this.#monacoDecorationManager, ['destroy', 'dispose']);
        this.#monacoDecorationManager = null;

        disposeUsing('HoverProvider', this.#hoverProvider, ['destroy', 'dispose']);
        this.#hoverProvider = null;

        disposeUsing('CodeLensProvider', this.#codeLensProvider, ['dispose', 'destroy']);
        this.#codeLensProvider = null;

        runSafe('ExplorerContributions', () => this.#disposeExplorerTreeContributions());
        this.#legacyTreeHost = null;
        this.#explorerTreeContributionDisposers = [];
        disposeUsing('OnlyOfficeAPIManager', this.#apiManager, ['dispose', 'destroy']);
        this.#apiManager = null;

        if (typeof window !== 'undefined') {
            disposeUsing('TabBar', window.tabBar, ['dispose', 'destroy']);
            runSafe('SplitManager', () => window.__SplitManagerHandle?.dispose?.())
            runSafe('EditorCommandBridge', () => window.__EditorCommandBridgeHandle?.dispose?.())
            runSafe('Breadcrumb', () => window.__BreadcrumbHandle?.dispose?.())

            const globals = [
                'activityBarManager',
                'sideBarManager',
                'contextMenuManager',
                'dragDropManager',
                'tabBar',
                'pluginState',
                'macroManager',
                // Editor globals
                'editor',
                'monacoEditorManager',
                'macroTreeManager',
                'treeHostManager',
                'explorerShell',
                'resourceManager',
                'apiManager',
                'settingsManager',
                'consoleManager',
                'statusLineManager',
                'windowControlsManager',
                'vscodeThemeManager',
                'sdkIntegrationManager',
                'codeGraphAnalyzer',
                'monacoDecorationManager',
                'hoverProvider',
                'codeLensProvider',
                'macrosPluginController',
                'explorerTreeHost'
            ];
            globals.forEach((key) => {
                try { window[key] = null; } catch (_) {}
            });

            // Perf monitors & observers
            runSafe('PerfBudgetMonitor', () => {
                if (window.__PerfBudgetHandle && typeof window.__PerfBudgetHandle.stop === 'function') {
                    try { window.__PerfBudgetHandle.stop() } catch (_) {}
                    try { window.__PerfBudgetHandle = null } catch (_) {}
                }
            });

            runSafe('PerfLongTaskObserver', () => {
                if (window.__Perf && window.__Perf._observer && typeof window.__Perf._observer.disconnect === 'function') {
                    try { window.__Perf._observer.disconnect() } catch (_) {}
                    try { window.__Perf._observer = null } catch (_) {}
                }
            });

            // Shared Macros event bus (ADR‑003/C1): ensure timers and handler maps
            // are cleared when the plugin is unloaded so subsequent sessions start
            // from a clean slate. We scope this to __MacrosEventBus to avoid
            // interfering with any host‑level EventBus usage.
            runSafe('MacrosEventBus', () => {
                const bus = window.__MacrosEventBus;
                if (bus && typeof bus.dispose === 'function') {
                    try { bus.dispose() } catch (_) {}
                }
                try { window.__MacrosEventBus = null } catch (_) {}
            });

            // Core UI global handlers (ui-global-functions.js) register
            // document/window listeners; remove them on dispose so iframe reuse
            // does not retain stale UI closures or detached DOM.
            runSafe('UIGlobalFunctions', () => {
                try { window.__UIGlobalFunctionsHandle?.dispose?.() } catch (_) {}
            })

            runSafe('FloatingEditorButtons', () => {
                try { window.__FloatingEditorButtonsHandle?.dispose?.() } catch (_) {}
            })

            runSafe('IndexHtmlHandlers', () => {
                try { window.__IndexHtmlHandlersHandle?.dispose?.() } catch (_) {}
            })

            runSafe('ThemePolling', () => {
                try { window.__MacrosThemePollingHandle?.dispose?.() } catch (_) {}
            })

            runSafe('MacroSidebarUtils', () => {
                try { window.__MacroSidebarUtilsHandle?.dispose?.() } catch (_) {}
            })

            // Slot watchers should be removable so controller teardown can
            // release old closures when the host reuses the iframe.

            // ModuleRegistry (ADR‑100): unsubscribe from SettingsStore so iframe
            // reuse doesn't accumulate store listeners across sessions.
            runSafe('ModuleRegistry', () => {
                try { window.__ModuleRegistryHandle?.stop?.() } catch (_) {}
            })

            runSafe('ExplorerScrollManager', () => {
                try { window.explorerScrollManager?.dispose?.() } catch (_) {}
                try { window.explorerScrollManager = null } catch (_) {}
            })

            // ADR‑018: RightActivityBar registers global listeners; ensure they
            // are torn down so plugin reloads do not accumulate handlers.
            runSafe('RightActivityBar', () => {
                try { window.__RightActivityBarTeardown?.() } catch (_) {}
                try { window.__aiConnectionsSubscription?.() } catch (_) {}
                try { window.__aiConnectionsSubscription = null } catch (_) {}
                try { window.__RightActivityBar_runInit = null } catch (_) {}
                try { window.__RightActivityBarTeardown = null } catch (_) {}
                try { window.__RightActivityBarListeners = false } catch (_) {}
                try { window.__RightActivityBarInitialized = false } catch (_) {}
            })

            // ADR‑069/070: AI job tracking should not retain old sessions in
            // memory. Keep the API object but clear internal maps/logs.
            runSafe('AIJobManager', () => {
                const mgr = window.AgentJobs || window.AIJobManager
                if (mgr && typeof mgr.dispose === 'function') {
                    mgr.dispose()
                }
            })

            // Logs viewer store (ADR‑027/043): stop hub subscriptions and retry
            // timers so closing/reopening the plugin does not retain old log
            // buffers or background work when the host reuses the iframe.
            runSafe('LogsViewerStore', () => {
                const store = window.__logsStoreDebug
                if (store && typeof store.dispose === 'function') {
                    store.dispose()
                }
                try { window.__logsStoreDebug = null } catch (_) {}
            })

            // ADR‑085: Stop the localStorage polling bridge on dispose to avoid
            // background CPU usage and stale cross‑session state. The bridge is
            // re‑armed in handlePluginInit().
            runSafe('MacrosSqlExportBridge', () => {
                if (window.__MacrosSqlExportInterval) {
                    try { window.clearInterval(window.__MacrosSqlExportInterval) } catch (_) {}
                    try { window.__MacrosSqlExportInterval = null } catch (_) {}
                }
                try { window.__MacrosSqlExportProcessing = false } catch (_) {}
                try { window.__MacrosSqlExport = null } catch (_) {}
            })

            runSafe('MacroSelectionBridge', () => {
                const bridge = window.__MacroSelectionBridgeHandle
                if (bridge && typeof bridge.dispose === 'function') {
                    bridge.dispose()
                }
            })

            runSafe('AIJobMonitor', () => {
                window.__AIJobMonitorHandle?.dispose?.()
            })

            // ADR‑094: Host-visible WASM bridge cleanup. Parent window references
            // can keep the plugin iframe alive after unload, causing memory leaks.
            runSafe('WasmSqliteBridge', () => {
                const localService = window.R7DataService || window.Common?.r7code?.R7DataService || null
                const localBridge = window.Common?.r7code?.WasmSqlite || null

                const targets = []
                try { if (window.parent && window.parent !== window) targets.push(window.parent) } catch (_) {}
                try {
                    if (window.top && window.top !== window && window.top !== window.parent) {
                        targets.push(window.top)
                    }
                } catch (_) {}

                targets.forEach((target) => {
                    try {
                        const ns = target?.Common?.r7code
                        if (!ns) return

                        if (localService && ns.R7DataService === localService) {
                            try { delete ns.R7DataService } catch (_) { ns.R7DataService = null }
                        }
                        if (localBridge && ns.WasmSqlite === localBridge) {
                            try { delete ns.WasmSqlite } catch (_) { ns.WasmSqlite = null }
                        }
                    } catch (_) {}
                })
            })

            // VBA extraction WASM worker – ensure dedicated worker is terminated and
            // internal pending maps are cleared to avoid leaks across sessions.
            runSafe('VBAExtractionWasmWorkerHost', () => {
                const host = window.vbaExtractionWasmWorkerHost
                if (host && typeof host.dispose === 'function') {
                    try { host.dispose() } catch (_) {}
                }
            })
        }
    }

    /**
     * Initializes all plugin module instances in dependency order (Legacy System)
     * @private
     * @description Creates instances of all plugin modules using hardcoded manager pattern:
     * 1. Core modules (PluginState, OnlyOfficeAPIManager)
     * 2. Manager modules (MacroManager)
     * 3. UI modules (MonacoEditorManager, MacroTreeManager, ContextMenuManager, DragDropManager)
     *
     * **LEGACY PATH**: This method is used when ENABLE_PLUGIN_SYSTEM = false.
     * When plugin system is enabled, #initializePluginSystem() is used instead.
     *
     * Note: This creates instances but doesn't initialize them (initialization is async)
     * @throws {Error} When required module classes are not available (script loading order issue)
     */
    #initializeLegacySystem() {
        // Core modules - no dependencies
        this.#pluginState = new PluginState();
        this.#apiManager = new OnlyOfficeAPIManager();

        // TASK-073 Phase 4: Initialize ResourceManager for memory leak prevention
        this.#resourceManager = new ResourceManager('MacrosPluginController');

        // Validate required classes are loaded before instantiation
        if (typeof MacroManager === 'undefined') {
            console.error('MacroManager is not defined. Check script loading order.');
            throw new Error('MacroManager class is not available');
        }

        // Manager module - depends on core modules
        this.#macroManager = new MacroManager(this.#pluginState, this.#apiManager);

        // UI modules - depend on core and manager modules
        this.#monacoEditorManager = new MonacoEditorManager();
        this.#treeManager = new MacroTreeManager(this.#pluginState, this.#macroManager);
        this.#contextMenuManager = new ContextMenuManager(this.#pluginState, this.#macroManager);
        this.#dragDropManager = new DragDropManager(this.#pluginState, this.#treeManager, this.#contextMenuManager);
        if (typeof ConsoleManager !== 'undefined') {
            this.#consoleManager = new ConsoleManager(this.#pluginState); // TASK-014
        } else {
            console.warn('ConsoleManager is not defined (skipping console initialization)');
            this.#consoleManager = null;
        }
        this.#settingsManager = new SettingsManager(this.#pluginState, this.#apiManager); // TASK-033
        this.#statusLineManager = new StatusLineManager(this.#pluginState); // TASK-075 Feature 2
        this.#windowControlsManager = new WindowControlsManager(this.#pluginState, this.#apiManager); // TASK-078
        this.#vscodeThemeManager = new VSCodeThemeManager(); // TASK 1.1
        this.#activityBarManager = new VSCodeActivityBar(this.#pluginState); // TASK 1.2
        this.#sideBarManager = new VSCodeSideBar(this.#pluginState); // TASK-082
        this.#sdkIntegrationManager = new SDKIntegrationManager(this.#pluginState); // TASK-083
        if (typeof ErrorPopupManager !== 'undefined') {
            this.#errorPopupManager = new ErrorPopupManager(this.#pluginState);
        } else {
            this.#errorPopupManager = null;
        }
        const eventBus = (typeof window !== 'undefined' && (window.__OnlyOfficeSharedEventBus || window.eventBus))
            ? (window.__OnlyOfficeSharedEventBus || window.eventBus)
            : null;
        if (typeof ExplorerShell !== 'undefined') {
            try {
                this.#explorerShell = new ExplorerShell({
                    pluginState: this.#pluginState,
                    eventBus,
                    consoleManager: this.#consoleManager
                });
                const baseTreeHost = this.#explorerShell.getTreeHostManager() || new TreeHostManager();
                this.#treeHostManager = this.#wrapTreeHostManager(baseTreeHost, { eventBus });
                const store = this.#explorerShell.getStore?.();
                if (store && typeof store.setConsoleManager === 'function') {
                    store.setConsoleManager(this.#consoleManager);
                }
            } catch (error) {
                console.warn('[Main] ExplorerShell initialization failed, using fallback TreeHostManager', error);
                this.#explorerShell = null;
                const fallbackHost = new TreeHostManager();
                this.#treeHostManager = this.#wrapTreeHostManager(fallbackHost, { eventBus });
            }
        } else {
            const legacyHost = new TreeHostManager();
            this.#treeHostManager = this.#wrapTreeHostManager(legacyHost, { eventBus });
        }
        this.#setupExplorerTreeContributions();

	        // TASK-103: Optional editor assists (CodeGraphAnalyzer + Monaco decorations/hover/code lens)
	        // are lazy-loaded via ModuleRegistry ('code-graph') and initialized only when enabled.
	        this.#codeGraphAnalyzer = null
	        this.#hoverProvider = null
	        this.#codeLensProvider = null
	    }

    /**
     * Sets up legacy global variables for backward compatibility
     * @private
     * @description Exports all module instances to window object to support:
     * 1. Legacy code that directly accesses window.pluginState, window.macroManager, etc.
     * 2. Inline onclick handlers in HTML that call window.functionName()
     * 3. UI tree updates that use innerHTML (which destroys event listeners)
     *
     * CRITICAL: Without these exports, UI buttons will not work after tree updates
     */
    #setupLegacyGlobals() {
        if (typeof window !== 'undefined') {
            // TASK-073: Export module instances globally with defensive pattern
            window.pluginState = this.#pluginState;
            window.apiManager = this.#apiManager;
            window.macroManager = this.#macroManager;
            window.monacoEditorManager = this.#monacoEditorManager;
            window.macroTreeManager = this.#treeManager;
            window.treeHostManager = this.#treeHostManager;
            if (typeof ExplorerTreeHost !== 'undefined' && this.#treeHostManager instanceof ExplorerTreeHost) {
                window.explorerTreeHost = this.#treeHostManager;
            } else {
                window.explorerTreeHost = null;
            }
            window.contextMenuManager = this.#contextMenuManager;
            window.dragDropManager = this.#dragDropManager;
            window.consoleManager = this.#consoleManager; // TASK-014
            window.settingsManager = this.#settingsManager; // TASK-033
            window.resourceManager = this.#resourceManager; // TASK-073 Phase 4
            window.statusLineManager = this.#statusLineManager; // TASK-075 Feature 2
            window.windowControlsManager = this.#windowControlsManager; // TASK-078
            window.vscodeThemeManager = this.#vscodeThemeManager; // TASK 1.1
            window.activityBarManager = this.#activityBarManager; // TASK 1.2
            window.sideBarManager = this.#sideBarManager; // TASK-082
            window.sdkIntegrationManager = this.#sdkIntegrationManager; // TASK-083
            window.errorPopupManager = this.#errorPopupManager;
            // Expose SDKIntegrationManager to parent[0] so macros (executed in host context) can access it
            try {
                if (typeof parent !== 'undefined' && parent && parent[0]) {
                    parent[0].sdkIntegrationManager = this.#sdkIntegrationManager;
                }
            } catch (_) {}
            window.explorerShell = this.#explorerShell;
            window.codeGraphAnalyzer = this.#codeGraphAnalyzer; // TASK-103-PHASE1
            window.monacoDecorationManager = this.#monacoDecorationManager; // TASK-103-PHASE1
            window.hoverProvider = this.#hoverProvider; // TASK-103-PHASE2.1
            window.codeLensProvider = this.#codeLensProvider; // TASK-103-PHASE2.2

            window.CustomContextMenu = {
                onRunClick: () => {
                    try { window.contextMenuManager?.handleRun?.(); } catch (error) { console.warn('[CustomContextMenu] onRunClick failed', error); }
                },
                onAutostartClick: () => {
                    try { window.contextMenuManager?.handleAutostartToggle?.(); } catch (error) { console.warn('[CustomContextMenu] onAutostartClick failed', error); }
                },
                onRenameClick: () => {
                    try { window.contextMenuManager?.handleRename?.(); } catch (error) { console.warn('[CustomContextMenu] onRenameClick failed', error); }
                },
                onDeleteClick: () => {
                    try { window.contextMenuManager?.handleDelete?.(); } catch (error) { console.warn('[CustomContextMenu] onDeleteClick failed', error); }
                },
                onCopyClick: () => {
                    try { window.contextMenuManager?.handleCopy?.(); } catch (error) { console.warn('[CustomContextMenu] onCopyClick failed', error); }
                },
                onCreateMacroClick: () => {
                    try { window.contextMenuManager?.handleCreateMacro?.(); } catch (error) { console.warn('[CustomContextMenu] onCreateMacroClick failed', error); }
                },
                onRefreshClick: () => {
                    try { window.contextMenuManager?.handleRefresh?.(); } catch (error) { console.warn('[CustomContextMenu] onRefreshClick failed', error); }
                }
            };

            // TASK-073: Observable logging for debugging initialization
            window.debug?.info('Main', 'Global manager instances exported successfully', {
                pluginState: !!window.pluginState,
                apiManager: !!window.apiManager,
                macroManager: !!window.macroManager,
                monacoEditorManager: !!window.monacoEditorManager,
                macroTreeManager: !!window.macroTreeManager,
                contextMenuManager: !!window.contextMenuManager,
                dragDropManager: !!window.dragDropManager,
                consoleManager: !!window.consoleManager,
                settingsManager: !!window.settingsManager,
                resourceManager: !!window.resourceManager,
                statusLineManager: !!window.statusLineManager,
                windowControlsManager: !!window.windowControlsManager,
                vscodeThemeManager: !!window.vscodeThemeManager,
                activityBarManager: !!window.activityBarManager,
                sideBarManager: !!window.sideBarManager,
                sdkIntegrationManager: !!window.sdkIntegrationManager,
                explorerShell: !!window.explorerShell,
                codeGraphAnalyzer: !!window.codeGraphAnalyzer,
                monacoDecorationManager: !!window.monacoDecorationManager,
                hoverProvider: !!window.hoverProvider
            });

            // Legacy global variables
            Object.keys(this.#legacyGlobals).forEach(key => {
                window[key] = this.#legacyGlobals[key];
            });

            // Legacy context menu setup will be done after initialization
        }
    }

    // === PHASE 3: Plugin System Initialization (ADR-003) ===
    /**
     * Initializes the plugin system with dependency injection
     * @private
     * @description Creates global PluginContext, EventBus, and PluginManager.
     * Registers core services and plugin wrappers. Only called when ENABLE_PLUGIN_SYSTEM is true.
     *
     * Initialization Steps:
     * 1. Create global PluginContext for service locator
     * 2. Create EventBus for plugin communication
     * 3. Register core services (pluginState, apiManager)
     * 4. Create PluginManager for plugin lifecycle
     * 5. Register PluginManager in PluginRegistry
     * 6. Register all 4 plugin wrappers with manifests
     * 7. Export global references for legacy compatibility
     *
     * Plugin Wrappers Registered:
     * - macro-manager: MacroManagerPlugin (CRUD operations)
     * - editor: EditorPlugin (Monaco editor integration)
     * - tree-ui: TreeUIPlugin (macro tree UI)
     * - drag-drop: DragDropManagerPlugin (drag-and-drop functionality)
     *
     * @throws {Error} If required plugin classes are not available
     */
    #initializePluginSystem() {
        window.debug?.info('PluginSystem', '=== Starting Plugin System Initialization (ADR-003) ===');

        // Step 1: Create global PluginContext for dependency injection
        this.#globalContext = new window.PluginContext();
        window.debug?.info('PluginSystem', 'Global PluginContext created');

        // Step 2: Create EventBus for plugin communication
        const eventBus = new window.EventBus();
        this.#globalContext.registerService('eventBus', eventBus, true); // Disposable
        window.debug?.info('PluginSystem', 'EventBus created and registered');

        // Step 3: Register core services in global context
        this.#globalContext.registerService('pluginState', this.#pluginState, false);
        this.#globalContext.registerService('apiManager', this.#apiManager, false);
        this.#globalContext.registerService('resourceManager', this.#resourceManager, false);
        window.debug?.info('PluginSystem', 'Core services registered (pluginState, apiManager, resourceManager)');

        // Step 4: Create PluginManager with global context
        this.#pluginManager = new window.PluginManager(this.#globalContext);
        window.debug?.info('PluginSystem', 'PluginManager created');

        // Step 5: Register PluginManager in PluginRegistry for global access
        if (window.PluginRegistry) {
            const registry = window.PluginRegistry.getInstance();
            registry.setPluginManager(this.#pluginManager);
            window.debug?.info('PluginSystem', 'PluginManager registered in PluginRegistry');
        }

        // Step 6: Register all 4 plugin wrappers with manifests

        // Plugin 1: MacroManagerPlugin
        if (window.MacroManagerPlugin) {
            this.#pluginManager.registerPlugin(
                {
                    id: 'macro-manager',
                    name: 'Macro Manager',
                    version: '1.0.0',
                    dependencies: {
                        services: ['pluginState', 'apiManager', 'eventBus'],
                        plugins: []
                    }
                },
                window.MacroManagerPlugin
            );
            window.debug?.info('PluginSystem', 'MacroManagerPlugin registered');
        }

        // Plugin 2: EditorPlugin
        if (window.EditorPlugin) {
            this.#pluginManager.registerPlugin(
                {
                    id: 'editor',
                    name: 'Monaco Editor',
                    version: '1.0.0',
                    dependencies: {
                        services: ['pluginState', 'eventBus'],
                        plugins: []
                    }
                },
                window.EditorPlugin
            );
            window.debug?.info('PluginSystem', 'EditorPlugin registered');
        }

        // Plugin 3: TreeUIPlugin
        if (window.TreeUIPlugin) {
            this.#pluginManager.registerPlugin(
                {
                    id: 'tree-ui',
                    name: 'Macro Tree UI',
                    version: '1.0.0',
                    dependencies: {
                        services: ['pluginState', 'eventBus'],
                        plugins: ['macro-manager']
                    }
                },
                window.TreeUIPlugin
            );
            window.debug?.info('PluginSystem', 'TreeUIPlugin registered');
        }

        // Plugin 4: DragDropManagerPlugin
        if (window.DragDropManagerPlugin) {
            this.#pluginManager.registerPlugin(
                {
                    id: 'drag-drop',
                    name: 'Drag & Drop Manager',
                    version: '1.0.0',
                    dependencies: {
                        services: ['pluginState', 'eventBus'],
                        plugins: ['tree-ui']
                    }
                },
                window.DragDropManagerPlugin
            );
            window.debug?.info('PluginSystem', 'DragDropManagerPlugin registered');
        }

        // Step 7: Export global references for legacy compatibility and debugging
        if (typeof window !== 'undefined') {
            window.__pluginSystem = {
                globalContext: this.#globalContext,
                pluginManager: this.#pluginManager,
                eventBus: eventBus
            };
            window.debug?.info('PluginSystem', 'Plugin system exported to window.__pluginSystem');
        }

        window.debug?.info('PluginSystem', '=== Plugin System Initialization Complete ===');
    }

    /**
     * Initializes all plugin modules and sets up the plugin environment
     * @async
     * @returns {Promise<void>}
     * @throws {Error} When module initialization fails
     * @description Performs complete plugin initialization using either plugin system or legacy system
     * based on ENABLE_PLUGIN_SYSTEM feature flag.
     *
     * **Plugin System Path (ENABLE_PLUGIN_SYSTEM = true)**:
     * 1. Core modules (API manager initialized)
     * 2. Activate all plugins via PluginManager (dependency-ordered)
     * 3. Legacy compatibility setup
     * 4. Plugin event handlers
     *
     * **Legacy System Path (ENABLE_PLUGIN_SYSTEM = false)**:
     * 1. Core modules (API manager, macro manager)
     * 2. UI modules (editor, tree, context menu, drag-drop)
     * 3. Legacy compatibility setup
     * 4. Plugin event handlers
     *
     * This method is idempotent - calling it multiple times has no effect
     * after the first successful initialization.
     *
     * @example
     * const controller = new MacrosPluginController();
     * await controller.initialize();
     * // Controller and all modules are now ready to use
     */
  async initialize() {
        if (this.#initialized) return;

        this.#disposed = false;
        try { this.#sessionAbortController?.abort() } catch (_) {}
        this.#sessionAbortController = typeof AbortController !== 'undefined' ? new AbortController() : null
        if (typeof window !== 'undefined') {
            try { window.__MacrosPluginAbortController = this.#sessionAbortController } catch (_) {}
            try { window.__MacrosPluginAbortSignal = this.#sessionAbortController?.signal || null } catch (_) {}
        }

	        // TASK-103: Initialize Feature Flag Service for staged rollouts
	        if (typeof window.FeatureFlagService !== 'undefined') {
            if (!window.featureFlagService || !(window.featureFlagService instanceof window.FeatureFlagService)) {
                window.featureFlagService = new window.FeatureFlagService();
            }

            // Register TASK-103 feature flag for Phase 1 tab focus fix
	            window.featureFlagService.registerFlag({
	                name: 'TASK_103_TAB_FIX_ENABLED',
	                description: 'Enable Phase 1 tab focus fix (fallback removal + guard + Monaco API)',
	                type: 'boolean',
	                defaultValue: false,
	                rolloutPercentage: 0, // Start at 0%, gradually increase to 10% → 50% → 100%
	                environments: {
	                    development: true,  // Always enabled in dev
	                    staging: true,      // Always enabled in staging
	                    production: false   // Controlled rollout in prod
	                },
	                metadata: {
	                    task: 'TASK-103',
	                    phase: 'Phase 1',
	                    owner: 'Development Team',
	                    createdDate: '2025-10-27',
	                    estimatedRemovalDate: '2025-11-01' // After 100% rollout confirmed stable
	                }
	            });

	            // TASK-103: Optional editor assists (CodeGraphAnalyzer + Monaco assists)
	            window.featureFlagService.registerFlag({
	                name: 'TASK_103_CODE_GRAPH_ANALYSIS_ENABLED',
	                description: 'Enable CodeGraphAnalyzer and Monaco editor assists (decorations, hover, code lens)',
	                type: 'boolean',
	                defaultValue: false,
	                rolloutPercentage: 0,
	                environments: {
	                    development: false,
	                    staging: false,
	                    production: false
	                },
	                metadata: {
	                    task: 'TASK-103',
	                    phase: 'Editor assists',
	                    owner: 'Development Team',
	                    createdDate: '2025-12-14'
	                }
	            });

            window.featureFlagService.registerFlag({
                name: 'EXPLORER_TREE_HOST',
                description: 'Phase 1 scaffolding for ExplorerTreeHost (sidebar isolation)',
                type: 'boolean',
                defaultValue: ENABLE_EXPLORER_TREE_HOST,
                rolloutPercentage: ENABLE_EXPLORER_TREE_HOST ? 100 : 0,
                environments: {
                    development: ENABLE_EXPLORER_TREE_HOST,
                    staging: false,
                    production: false
                },
                metadata: {
                    plan: 'explorer-tree-refactor-plan.md',
                    phase: 'Phase 1',
                    owner: 'Architecture Guild',
                    createdDate: '2025-10-28'
                }
            });

            window.featureFlagService.registerFlag({
                name: 'EXPLORER_VIEW_PANELS',
                description: 'Enable per-view explorer panels with dedicated layout',
                type: 'boolean',
                defaultValue: ENABLE_EXPLORER_VIEW_PANELS,
                rolloutPercentage: ENABLE_EXPLORER_VIEW_PANELS ? 100 : 0,
                environments: {
                    development: ENABLE_EXPLORER_VIEW_PANELS,
                    staging: false,
                    production: false
                },
                metadata: {
                    plan: 'explorer-view-panels-plan.md',
                    phase: 'Phase 2',
                    owner: 'Architecture Guild',
                    createdDate: '2025-10-30'
                }
            });

            window.featureFlagService.registerFlag({
                name: 'EXPLORER_EXAMPLES_V2',
                description: 'Use lightweight Examples explorer renderer (SampleBasick architecture)',
                type: 'boolean',
                defaultValue: ENABLE_EXPLORER_EXAMPLES_V2,
                rolloutPercentage: ENABLE_EXPLORER_EXAMPLES_V2 ? 100 : 0,
                environments: {
                    development: ENABLE_EXPLORER_EXAMPLES_V2,
                    staging: false,
                    production: false
                },
                metadata: {
                    plan: 'examples-refactor-project-plan.md',
                    phase: 'Refactor',
                    owner: 'Architecture Guild',
                    createdDate: '2025-10-30'
                }
            });

            // VBA extraction worker (off by default; enable in dev to test)
            try {
                window.featureFlagService.registerFlag({
                    name: 'VBA_EXTRACTION_WORKER',
                    description: 'Run VBA vbaProject.bin decoding in a Web Worker to avoid UI jank',
                    type: 'boolean',
                    defaultValue: false,
                    rolloutPercentage: 0,
                    environments: {
                        // Plan: dev=true, staging=false, prod=false
                        development: true,
                        staging: false,
                        production: false
                    },
                    metadata: {
                        adr: 'adr-031-challenge-and-options.md',
                        owner: 'Macros IDE',
                        createdDate: '2025-11-07'
                    }
                });
            } catch (e) {
                console.warn('[PluginLifecycle] Failed to register VBA_EXTRACTION_WORKER flag', e?.message || e)
            }

            // Decoder spec-first gating (safe to enable everywhere)
            try {
                window.featureFlagService.registerFlag({
                    name: 'VBA_DECODER_SPEC_FIRST',
                    description: 'Prefer DIR/PROJECT metadata and strict CFB traversal; limit heuristics to fallback',
                    type: 'boolean',
                    defaultValue: true,
                    rolloutPercentage: 100,
                    environments: {
                        development: true,
                        staging: true,
                        production: true
                    },
                    metadata: {
                        plan: 'vba-decoder-refactor-plan.md',
                        owner: 'Macros IDE',
                        createdDate: '2025-11-07'
                    }
                });
            } catch (e) {
                console.warn('[PluginLifecycle] Failed to register VBA_DECODER_SPEC_FIRST flag', e?.message || e)
            }

            // Decoder progress events (worker emits per-stage progress)
            try {
                window.featureFlagService.registerFlag({
                    name: 'VBA_DECODER_PROGRESS_EVENTS',
                    description: 'Emit per-stage progress during VBA decoding (cfb/dir/module)',
                    type: 'boolean',
                    defaultValue: true,
                    rolloutPercentage: 100,
                    environments: {
                        development: true,
                        staging: true,
                        production: true
                    },
                    metadata: {
                        plan: 'vba-decoder-refactor-plan.md',
                        owner: 'Macros IDE',
                        createdDate: '2025-11-07'
                    }
                });
            } catch (e) {
                console.warn('[PluginLifecycle] Failed to register VBA_DECODER_PROGRESS_EVENTS flag', e?.message || e)
            }

            // Decoder reference fallback (dev default ON)
            try {
                window.featureFlagService.registerFlag({
                    name: 'VBA_DECODER_REFERENCE_FALLBACK',
                    description: 'Use reference OVBA decoder as fallback when native decode scores low',
                    type: 'boolean',
                    defaultValue: true,
                    rolloutPercentage: 100,
                    environments: {
                        development: true,
                        staging: false,
                        production: false
                    },
                    metadata: {
                        plan: 'vba-decoder-refactor-plan.md',
                        owner: 'Macros IDE',
                        createdDate: '2025-11-07'
                    }
                });
            } catch (e) {
                console.warn('[PluginLifecycle] Failed to register VBA_DECODER_REFERENCE_FALLBACK flag', e?.message || e)
            }

            // TASK-131: Oletools fallback for corrupt DIR streams and P-code detection
            try {
                window.featureFlagService.registerFlag({
                    name: 'VBA_DECODER_OLETOOLS_FALLBACK',
                    description: 'Use oletools/olevba subprocess fallback when internal decoder encounters corrupt DIR or P-code',
                    type: 'boolean',
                    defaultValue: true,  // Enabled by default
                    rolloutPercentage: 100,
                    environments: {
                        development: true,
                        staging: true,
                        production: true  // Production-ready after testing
                    },
                    metadata: {
                        task: 'TASK-131',
                        owner: 'Macros IDE',
                        createdDate: '2025-11-13',
                        integration: 'METHOD-2-wrapper-function',
                        requires: 'oletools Python package (pip install oletools)'
                    }
                });
	            } catch (e) {
	                console.warn('[PluginLifecycle] Failed to register VBA_DECODER_OLETOOLS_FALLBACK flag', e?.message || e)
	            }

	            // TASK-030: External Scripts persistence refactor (ADR-030)
	            try {
	                window.featureFlagService.registerFlag({
	                    name: 'TASK_030_EXTERNAL_SCRIPTS_REFACTOR',
	                    description: 'Persist External Scripts (VBA/JS) in localStorage snapshot with preview-only restore',
	                    type: 'boolean',
	                    defaultValue: true,
	                    rolloutPercentage: 100,
	                    environments: {
	                        development: true,
	                        staging: true,
	                        production: true
	                    },
	                    metadata: {
	                        adr: 'ADR-030-plugin-js-import-architecture.md',
	                        owner: 'Macros IDE',
	                        createdDate: '2025-12-12'
	                    }
	                })
	            } catch (e) {
	                console.warn('[PluginLifecycle] Failed to register TASK_030_EXTERNAL_SCRIPTS_REFACTOR flag', e?.message || e)
	            }

	            [
	                {
                    name: 'EXPLORER_MACROS_TREE',
                    description: 'Enable Macros view in Explorer',
                    defaultValue: true
                },
                {
                    name: 'EXPLORER_EXAMPLES_TREE',
                    description: 'Enable Examples view in Explorer',
                    defaultValue: true
                },
                {
                    name: 'EXPLORER_EXTERNALS_TREE',
                    description: 'Enable External Scripts view in Explorer',
                    defaultValue: false
                },
                {
                    name: 'EXPLORER_LOGS_VIEW',
                    description: 'Enable Logs view in Explorer',
                    defaultValue: true
                }
            ].forEach((flag) => {
                try {
                    window.featureFlagService.registerFlag({
                        name: flag.name,
                        description: flag.description,
                        type: 'boolean',
                        defaultValue: flag.defaultValue,
                        rolloutPercentage: flag.defaultValue ? 100 : 0,
                        environments: {
                            development: true,
                            staging: flag.defaultValue,
                            production: flag.name === 'EXPLORER_EXTERNALS_TREE' ? false : flag.defaultValue
                        },
                        metadata: {
                            plan: 'TASK-115-trinity-tree-separation-architecture.md',
                            phase: 'Phase 2',
                            owner: 'Architecture Guild',
                            createdDate: '2025-10-30'
                        }
                    });
                } catch (error) {
                    console.warn('[PluginLifecycle] Failed to register slot feature flag', flag.name, error?.message || error);
                }
            });

            window.debug?.info('PluginLifecycle', 'Feature flag service initialized', {
                flags: window.featureFlagService.getAllFlags().map(f => f.name)
            });

            // Initialize decoder engine runtime hint from SettingsStore (used by worker host/extractor)
            try {
                const engine = window.SettingsStore?.getState?.()?.vbaDecoderEngine || 'hybrid';
                window.__VBA_DECODER_ENGINE = engine;
                window.debug?.info?.('PluginLifecycle', 'VBA decoder engine (initial):', engine);
            } catch (_) {}
        } else {
            window.debug?.warn('PluginLifecycle', 'FeatureFlagService not available - feature flags disabled');
        }

        try {
            if (ENABLE_PLUGIN_SYSTEM) {
                // === PLUGIN SYSTEM PATH (ADR-003) ===
                window.debug?.info('PluginLifecycle', 'Initializing via PLUGIN SYSTEM path');

                // Core API initialization
                await this.#apiManager.initialize();

                // Activate all registered plugins in dependency order
                await this.#pluginManager.activateAll();

                // Get activated plugin instances from PluginManager for legacy compatibility
                this.#macroManager = this.#pluginManager.getPlugin('macro-manager')?._internal_getMacroManager?.() || null;
                this.#monacoEditorManager = this.#pluginManager.getPlugin('editor')?._internal_getEditorManager?.() || null;
                this.#treeManager = this.#pluginManager.getPlugin('tree-ui')?._internal_getTreeManager?.() || null;
                this.#dragDropManager = this.#pluginManager.getPlugin('drag-drop')?._internal_getDragDropManager?.() || null;

                if (!this.#macroDocumentService && typeof MacroDocumentService !== 'undefined' && this.#monacoEditorManager) {
                    this.#macroDocumentService = new MacroDocumentService(this.#pluginState, this.#monacoEditorManager);
                    this.#macroDocumentService.initialize();
                }

                // Update legacy globals with plugin-managed instances
                this.#setupLegacyGlobals();
                this.#setupExplorerTreeContributions();

            } else {
                // === LEGACY SYSTEM PATH (Original implementation) ===
                window.debug?.info('PluginLifecycle', 'Initializing via LEGACY SYSTEM path');
            // PERFORMANCE: Parallel initialization of independent core modules
            await Promise.all([
                this.#apiManager.initialize(),
                this.#macroManager.initialize()
            ]);

	            const registry = window.ModuleRegistry;
	            if (registry && typeof registry.whenReady === 'function') {
	                try { await registry.whenReady() } catch (_) {}
	            } else if (registry && typeof registry.ensureDescriptorLoaded === 'function') {
	                const preloadModules = ['examples', 'external-scripts', 'ai']
	                for (const moduleId of preloadModules) {
	                    try { await registry.ensureDescriptorLoaded(moduleId) } catch (_) {}
	                }
	            }

            // TASK 1.1: Initialize VSCode theme system FIRST (other UI depends on it)
            await this.#vscodeThemeManager.initialize();

            // Initialize Console early so Console view is safe to open from Activity Bar
            // Safe: ConsoleManager tolerates missing editor and will no-op on resize
            if (this.#consoleManager && typeof this.#consoleManager.initialize === 'function') {
                await this.#consoleManager.initialize(); // TASK-014 (moved earlier)
            }

            // Create ConsoleModeManager for orchestrating full-view transitions
            if (typeof ConsoleModeManager !== 'undefined') {
                this.consoleModeManager = new ConsoleModeManager(this.#pluginState);
                window.consoleModeManager = this.consoleModeManager;
            }

            // TASK 1.2: Initialize Activity Bar after theme system
            await this.#activityBarManager.initialize();

            // TASK-082: Initialize Side Bar after Activity Bar
            await this.#sideBarManager.initialize();
            try {
                const hiddenPreference = localStorage.getItem('macros-tree-pane-hidden') === 'true';
                if (!hiddenPreference) {
                    const savedWidth = typeof window.getSavedLayoutWidth === 'function'
                        ? window.getSavedLayoutWidth()
                        : 30;
                    if (typeof window.updateLayout === 'function') {
                        window.updateLayout(savedWidth);
                    }
                    const menu = document.querySelector('.common_menu');
                    const sideBar = document.getElementById('vscode-sidebar');
                    const resizer = document.querySelector('.resizable-splitter');
                    if (sideBar) sideBar.style.display = 'flex';
                    if (menu) menu.style.display = 'block';
                    if (resizer) resizer.style.display = 'block';
                    try {
                        window.requestSidebarRerender?.();
                    } catch (_) {}
                }
            } catch (error) {
                console.warn('[Main] Failed to apply initial sidebar layout', error?.message || error);
            }

            // TASK-083: Initialize SDKIntegrationManager (legacy SliderDataSDK disabled; see ADR-084)
            await this.#sdkIntegrationManager.initialize();

            // UI modules must be initialized sequentially after core modules
            await this.#monacoEditorManager.initialize('editor');
            try {
                const monacoEditorInstance = this.#monacoEditorManager.getEditor?.();
                window.editorCommandBridge?.registerEditor?.(monacoEditorInstance || window.editor);
            } catch (error) {
                window.debug?.warn('Main', 'Failed to register editor with command bridge', error);
            }

            if (!this.#macroDocumentService && typeof MacroDocumentService !== 'undefined') {
                this.#macroDocumentService = new MacroDocumentService(this.#pluginState, this.#monacoEditorManager);
                this.#macroDocumentService.initialize();
            }

	            const codeGraphAssistsEnabled = (() => {
	                try {
	                    const flagEnabled = !!window.featureFlagService?.isEnabled?.('TASK_103_CODE_GRAPH_ANALYSIS_ENABLED');
	                    const moduleEnabled = !!window.ModuleRegistry?.isEnabled?.('code-graph');
	                    return flagEnabled && moduleEnabled;
	                } catch (_) {
	                    return false;
	                }
	            })();

	            if (codeGraphAssistsEnabled) {
	                const registry = window.ModuleRegistry;
	                if (registry && typeof registry.ensureDescriptorLoaded === 'function') {
	                    try { await registry.ensureDescriptorLoaded('code-graph'); } catch (error) {
	                        window.debug?.warn?.('Main', 'Failed to load code-graph descriptor', error);
	                    }
	                }
	                if (registry && typeof registry.loadModule === 'function') {
	                    try { await registry.loadModule('code-graph'); } catch (error) {
	                        window.debug?.warn?.('Main', 'Failed to load code-graph module resources', error);
	                    }
	                }

	                if (!this.#codeGraphAnalyzer && typeof CodeGraphAnalyzer !== 'undefined') {
	                    try {
	                        this.#codeGraphAnalyzer = new CodeGraphAnalyzer(this.#pluginState)
	                        try { window.codeGraphAnalyzer = this.#codeGraphAnalyzer } catch (_) {}
	                    } catch (error) {
	                        window.debug?.warn?.('Main', 'Failed to create CodeGraphAnalyzer (continuing)', error)
	                        this.#codeGraphAnalyzer = null
	                        try { window.codeGraphAnalyzer = null } catch (_) {}
	                    }
	                }

	                if (this.#codeGraphAnalyzer) {
	                    try {
	                        await this.#codeGraphAnalyzer.initialize();
	                    } catch (error) {
	                        window.debug?.warn?.('Main', 'CodeGraphAnalyzer init failed (continuing)', error);
	                    }
	                }

	                if (typeof MonacoDecorationManager !== 'undefined' && this.#monacoEditorManager) {
	                    try {
	                        const editorInstance = this.#monacoEditorManager.getEditor?.();
	                        if (editorInstance) {
	                            if (!this.#monacoDecorationManager) {
	                                this.#monacoDecorationManager = new MonacoDecorationManager(editorInstance);
	                                try { window.monacoDecorationManager = this.#monacoDecorationManager } catch (_) {}
	                            }
	                            await this.#monacoDecorationManager.initialize();
	                        }
	                    } catch (error) {
	                        window.debug?.warn?.('Main', 'MonacoDecorationManager init failed (continuing)', error);
	                    }
	                }

	                if (!this.#hoverProvider && typeof HoverProvider !== 'undefined') {
	                    try {
	                        this.#hoverProvider = new HoverProvider(this.#pluginState)
	                        try { window.hoverProvider = this.#hoverProvider } catch (_) {}
	                    } catch (error) {
	                        window.debug?.warn?.('Main', 'Failed to create HoverProvider (continuing)', error)
	                        this.#hoverProvider = null
	                        try { window.hoverProvider = null } catch (_) {}
	                    }
	                }

	                if (this.#hoverProvider) {
	                    try {
	                        await this.#hoverProvider.initialize();
	                    } catch (error) {
	                        window.debug?.warn?.('Main', 'HoverProvider init failed (continuing)', error);
	                    }
	                }

	                if (!this.#codeLensProvider && typeof CodeLensProvider !== 'undefined') {
	                    try {
	                        this.#codeLensProvider = new CodeLensProvider(this.#pluginState)
	                        try { window.codeLensProvider = this.#codeLensProvider } catch (_) {}
	                    } catch (error) {
	                        window.debug?.warn?.('Main', 'Failed to create CodeLensProvider (continuing)', error)
	                        this.#codeLensProvider = null
	                        try { window.codeLensProvider = null } catch (_) {}
	                    }
	                }

	                if (this.#codeLensProvider) {
	                    try {
	                        await this.#codeLensProvider.initialize();

	                        if (this.#codeGraphAnalyzer && typeof this.#codeGraphAnalyzer.onAnalysisComplete === 'function') {
	                            const unsubscribe = this.#codeGraphAnalyzer.onAnalysisComplete(() => {
	                                try { this.#codeLensProvider.refresh(); } catch (_) {}
	                            });
	                            this.#resourceManager?.register?.('codelens:analysis-complete', () => {
	                                try { unsubscribe?.(); } catch (_) {}
	                            });
	                        }
	                    } catch (error) {
	                        window.debug?.warn?.('Main', 'CodeLensProvider init failed (continuing)', error);
	                    }
	                }
	            }

            await this.#treeManager.initialize();
            if (this.#explorerShell && typeof this.#explorerShell.initialize === 'function') {
                await this.#explorerShell.initialize({ pluginState: this.#pluginState });
            } else if (this.#treeHostManager && typeof this.#treeHostManager.initialize === 'function') {
                await this.#treeHostManager.initialize({ pluginState: this.#pluginState });
            }

            // TASK-116-PART-11: Initialize scrollbar controller AFTER TreeHostManager creates DOM elements
            // TASK-118: Disabled - conflicts with PerfectScrollbar VS Code-style scrollbars
            /*
            if (typeof ScrollbarController !== 'undefined') {
                this.#scrollbarController = new ScrollbarController();
                this.#scrollbarController.initialize();
                window.debug?.info('Main', 'ScrollbarController initialized after tree elements created');
            }
            */

            await this.#contextMenuManager.initialize();
            await this.#dragDropManager.initialize();
            await this.#settingsManager.initialize(); // TASK-033
            await this.#statusLineManager.initialize(); // TASK-075 Feature 2
            await this.#windowControlsManager.initialize(); // TASK-078
            if (this.#errorPopupManager && typeof this.#errorPopupManager.initialize === 'function') {
                await this.#errorPopupManager.initialize();
            }
            try {
                await this.#windowControlsManager.maximize();
            } catch (error) {
                console.warn('[WindowControls] Auto-maximize on startup failed:', error);
            }
            }

            // === COMMON SETUP (runs for both plugin and legacy paths) ===

            // Setup legacy compatibility layer for backward compatibility
            this.#setupLegacyCompatibility();

            // TASK-135: Register agent macro tools when Agent Engine is enabled
            if (window.ENABLE_AGENT_CORE === true && window.AgentTools && typeof window.AgentTools.registerMacroTools === 'function') {
              try {
                await window.AgentTools.registerMacroTools()
                this.#agentEngineReady = true
                window.debug?.info('MacrosPluginController', 'Agent macro tools registered')
              } catch (e) {
                window.debug?.error('MacrosPluginController', 'Failed to register agent macro tools', e)
              }
            }

            // TASK-129-FIX-PART3: Initialize debug plugins AFTER window.editor is assigned
            // Moved from line 1338 - plugins require window.editor to be available
            if (window.__DEBUG_PLUGINS_LOADED__ && typeof DebugPluginsIntegration !== 'undefined') {
                try {
                    this.#debugPluginsIntegration = new DebugPluginsIntegration(
                        this.#pluginState,
                        this.#monacoEditorManager
                    );
                    await this.#debugPluginsIntegration.initialize();
                    window.debug?.info('MacrosPluginController', 'Debug plugins initialized successfully');

                    // TASK-129-PHASE-C-3.2: Export AnalysisCoordinator and CodeGraphVisualizationPlugin for DevTools access
                    // DebugPluginsIntegration already creates and manages these - just expose them
                    if (this.#debugPluginsIntegration) {
                        const coordinator = this.#debugPluginsIntegration.getCoordinator();
                        const plugin = this.#debugPluginsIntegration.getPlugin('code-graph-visualization');

                        window.debug?.info('MacrosPluginController', '[EXPORT-DEBUG] Values returned from getters', {
                            coordinatorValue: coordinator,
                            pluginValue: plugin,
                            coordinatorType: typeof coordinator,
                            pluginType: typeof plugin
                        });

                        window.analysisCoordinator = coordinator;
                        window.codeGraphPlugin = plugin;

                        window.debug?.info('MacrosPluginController', '[EXPORT-DEBUG] After assignment to window', {
                            windowCoordinator: window.analysisCoordinator,
                            windowPlugin: window.codeGraphPlugin,
                            coordinatorType: typeof window.analysisCoordinator,
                            pluginType: typeof window.codeGraphPlugin
                        });

                        window.debug?.info('MacrosPluginController', 'Code Graph Plugin exports available on window', {
                            coordinator: typeof window.analysisCoordinator,
                            plugin: typeof window.codeGraphPlugin
                        });
                    }

	                    try {
	                        const detail = { timestamp: Date.now() }
	                        if (typeof window.CustomEvent === 'function') {
	                            window.dispatchEvent(new CustomEvent('debug-plugins-integration-ready', { detail }))
	                        } else {
	                            const ev = new Event('debug-plugins-integration-ready')
	                            ev.detail = detail
	                            window.dispatchEvent(ev)
	                        }
	                    } catch (_) {
	                        try { window.dispatchEvent(new Event('debug-plugins-integration-ready')) } catch (_) {}
	                    }
                } catch (error) {
                    window.debug?.error('MacrosPluginController', 'Debug plugins initialization failed:', error);
                    // Continue without debug plugins (non-critical failure)
                }
            } else {
                window.debug?.info('MacrosPluginController', 'Debug plugins not loaded or disabled');

                // Deferred init: if loader arrives later, initialize integration then
                try {
                    if (!this.#resourceManager) return
                    if (this.#debugPluginsLoadedListenerResourceId) return

                    const options = { once: true }
                    const onDebugPluginsLoaded = async () => {
                        try {
                            this.#debugPluginsLoadedListenerResourceId = null
                            if (this.#disposed || this.#shuttingDown) return
                            if (this.#debugPluginsIntegration) return
                            if (typeof DebugPluginsIntegration === 'undefined') return;
                            this.#debugPluginsIntegration = new DebugPluginsIntegration(
                                this.#pluginState,
                                this.#monacoEditorManager
                            );
                            await this.#debugPluginsIntegration.initialize();
                            window.debug?.info('MacrosPluginController', 'Debug plugins initialized (deferred)');

                            // Export helpers for devtools, like in eager path
                            const coordinator = this.#debugPluginsIntegration.getCoordinator();
                            const plugin = this.#debugPluginsIntegration.getPlugin('code-graph-visualization');
                            window.analysisCoordinator = coordinator;
                            window.codeGraphPlugin = plugin;

	                            try {
	                                const detail = { timestamp: Date.now() }
	                                if (typeof window.CustomEvent === 'function') {
	                                    window.dispatchEvent(new CustomEvent('debug-plugins-integration-ready', { detail }))
	                                } else {
	                                    const ev = new Event('debug-plugins-integration-ready')
	                                    ev.detail = detail
	                                    window.dispatchEvent(ev)
	                                }
	                            } catch (_) {
	                                try { window.dispatchEvent(new Event('debug-plugins-integration-ready')) } catch (_) {}
	                            }
                        } catch (e) {
                            window.debug?.warn?.('MacrosPluginController', 'Deferred debug plugins init failed', e)
                        }
                    }
                    this.#debugPluginsLoadedListenerResourceId = this.#resourceManager.registerEventListener(
                        window,
                        'debug-plugins-loaded',
                        onDebugPluginsLoaded,
                        options
                    )
                } catch (_) {}
            }

            // Setup plugin event handlers for OnlyOffice integration
            this.#setupPluginEventHandlers();

            // Setup legacy context menu after all modules are loaded
            this.#setupLegacyContextMenu();

            // TASK-015: Setup macro console capture listener
            this.#setupMacroConsoleListener();

            // TASK-048 AUTO-SAVE: Setup automatic window size persistence
            this.#setupWindowResizeListener();

            // TASK-097.1: Load test suite in developer mode
            // TEMPORARY DISABLE: TestSuite.getTestCounts() method missing - blocking initialization
            // if (TestSuite && TestSuite.isDeveloperMode && TestSuite.isDeveloperMode()) {
            //     await this.#initializeTestSuite();
            // }

            window.debug?.info('PluginLifecycle', 'OnlyOffice Macros Plugin initialized successfully');

            this.#initialized = true;
        } catch (error) {
            window.debug?.error('PluginLifecycle', 'Plugin initialization failed', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
            throw error;
        }
    }

    /**
     * Handles OnlyOffice plugin initialization event
     * @async
     * @returns {Promise<void>}
     * @description Called by OnlyOffice when the plugin window is opened.
     * Performs the complete plugin initialization sequence:
     * 1. Ensure controller modules are initialized
     * 2. Resize plugin window to standard dimensions
     * 3. Apply theme and styles from OnlyOffice
     * 4. Trigger editor server initialization
     * 5. Load user macros and examples
     * 6. Setup UI dialogs (rename, etc.)
     *
     * This is the entry point for the OnlyOffice plugin lifecycle.
     *
     * @example
     * // Called by OnlyOffice Plugin API
     * window.Asc.plugin.init = () => {
     *   controller.handlePluginInit();
     * };
     */
    async handlePluginInit() {
        try {
            window.debug?.info('PluginLifecycle', 'Plugin initialization started');

            // Access gate: require Telegram channel membership before full plugin init.
            try {
                const telegramGate = window.TelegramGate;
                if (!telegramGate || typeof telegramGate.ensureAccess !== 'function') {
                    logCore('error', 'TelegramGate', 'Telegram gate module is not available. Closing plugin for safety.');
                    await this.#apiManager?.closePlugin();
                    return;
                }

                const gateResult = await telegramGate.ensureAccess();
                if (!gateResult?.allowed) {
                    logCore('warn', 'TelegramGate', 'Access denied by Telegram gate', gateResult || {});
                    await this.#apiManager?.closePlugin();
                    return;
                }

                logCore('info', 'TelegramGate', 'Access granted by Telegram gate', {
                    reason: gateResult.reason || 'unknown',
                    username: gateResult.username || undefined
                });
            } catch (gateError) {
                logCore('error', 'TelegramGate', 'Telegram gate failed. Closing plugin.', gateError);
                await this.#apiManager?.closePlugin();
                return;
            }

            // Startup rule: forget previous tab state on every launch
            try {
                localStorage.removeItem('macros_tab_state_v1');
                // Also clear preview toggle to avoid implicit preview opening
                localStorage.removeItem('tab_preview_enabled');
            } catch (_) {}

            // ADR‑085: The export bridge is shut down on controller dispose. If
            // the host reuses the iframe between plugin sessions, ensure the
            // polling bridge is re‑armed on each init.
            try { ensureMacrosSqlExportBridge() } catch (_) {}
            try { window.__ModuleRegistryHandle?.start?.() } catch (_) {}
            try { window.__IndexHtmlHandlersHandle?.start?.() } catch (_) {}
            try { window.__MacroSelectionBridgeHandle?.start?.() } catch (_) {}
            try { window.__TabBarHandle?.start?.() } catch (_) {}
            try { window.__BreadcrumbHandle?.start?.() } catch (_) {}
            try { window.__UIGlobalFunctionsHandle?.start?.() } catch (_) {}
            try { window.__FloatingEditorButtonsHandle?.start?.() } catch (_) {}
            try { window.__MacrosThemePollingHandle?.start?.() } catch (_) {}
            try { window.__MacroSidebarUtilsHandle?.start?.() } catch (_) {}

            // Ensure modules are initialized (idempotent - safe to call multiple times)
            await this.initialize();

            // Startup window resize disabled per user request — preserve current size
            console.log('[PluginInit] Startup: preserving current window size (no auto-resize)');

            // Apply OnlyOffice theme to match editor appearance
            this.#setupThemeAndStyles();

            // Initialize editor server (OnlyOffice API requirement)
            this.#initCounter = 2;
            this.#triggerInitServer();

            if (ENABLE_STARTUP_MACRO_LOAD) {
                // Load user macros from document and merge with examples
                await this.#loadMacros();
            } else {
                window.debug?.info('PluginLifecycle', 'Startup macro load disabled by flag');
            }

            // TASK-089 Phase 3: Auto-import feature disabled (method not implemented)
            // TODO: Implement importMacrosFromDocument() in MacroManager if auto-import feature is needed
            // Previous attempt to call this.#macroManager.importMacrosFromDocument() failed because
            // the method was never implemented (TASK-036-REVISION specification incomplete)
            // For now, users can manually import JS macros using the Import button in the UI

            // Setup rename dialog event handlers
            this.#setupRenameDialog();

            // Show welcome popup on open
            try { window.showWelcomePopup && window.showWelcomePopup(); } catch(_) {}

            // Trial enforcement: if expired, show blocking overlay immediately
            try { if (window.Trial && window.Trial.isExpired()) { window.Trial.showExpiredOverlay(); } } catch(_) {}

            // Always open default example in editor on startup
            try { await this.#openDefaultExampleOnStartup(); } catch (e) { console.warn('[Startup] Failed to open default example', e) }

        } catch (error) {
            logCore('error', 'PluginInit', 'Plugin initialization error', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    }

    /**
     * Handles OnlyOffice plugin button clicks
     * @async
     * @param {number} buttonId - Button ID from OnlyOffice (0 = OK/Save, 1 = Cancel)
     * @returns {Promise<void>}
     * @description Called by OnlyOffice when user clicks OK or Cancel button.
     * - Button 0 (OK): Saves macros if changed, then closes plugin
     * - Button 1 (Cancel): Closes plugin without saving
     * TASK-073 Phase 4: Both paths cleanup resources before closing
     *
     * @example
     * // Called by OnlyOffice Plugin API
     * window.Asc.plugin.button = (buttonId) => {
     *   controller.handlePluginButton(buttonId);
     * };
     */
    async handlePluginButton(buttonId) {
        if (buttonId === 0) {
            await this.#handleOkButton();
        } else {
            const apiManager = this.#apiManager;
            this.dispose({ reason: 'button:cancel' });
            await apiManager?.closePlugin();
        }
    }

    /**
     * Public disposal entry point to release resources and avoid memory leaks
     * @public
     * @param {Object} [options]
     * @param {string} [options.reason='manual'] - Disposal reason for logging
     * @returns {void}
     */
    dispose(options = {}) {
        const reason = options?.reason || 'manual'
        const context = { reason }

        if (this.#disposed) {
            window.debug?.info?.('PluginLifecycle', 'Dispose skipped - controller already disposed', context)
            return
        }

        if (this.#shuttingDown) {
            window.debug?.info?.('PluginLifecycle', 'Dispose skipped - controller is already shutting down', context)
            return
        }

        this.#shuttingDown = true
        this.#disposed = true

        window.debug?.info?.('PluginLifecycle', 'Controller dispose invoked', context)
        if (reason === 'button:ok') {
            window.debug?.info?.('PluginLifecycle', 'Resources cleaned up before plugin close (OK button)')
        } else if (reason === 'button:cancel') {
            window.debug?.info?.('PluginLifecycle', 'Resources cleaned up on plugin cancel')
        }

        if (typeof window !== 'undefined' && window.LogService && typeof window.LogService.logInfo === 'function') {
            try {
                window.LogService.logInfo('MacrosPluginController', 'dispose', {
                    reason,
                    disposed: true
                })
            } catch (_) {}
        }

        try { this.#sessionAbortController?.abort() } catch (_) {}
        this.#sessionAbortController = null
        if (typeof window !== 'undefined') {
            try { window.__MacrosPluginAbortController = null } catch (_) {}
            try { window.__MacrosPluginAbortSignal = null } catch (_) {}
        }

        this.#disposeManagedResources()
        this.#initialized = false

        this.#shuttingDown = false

        if (typeof window !== 'undefined') {
            try { window.macrosPluginController = null } catch (_) {}
        }
    }

    /**
     * Returns true if controller is currently disposing resources
     * @public
     * @returns {boolean}
     */
    isShuttingDown() {
        return this.#shuttingDown
    }

    /**
     * Returns true if controller has already disposed resources
     * @public
     * @returns {boolean}
     */
    isDisposed() {
        return this.#disposed
    }

    /**
     * Returns an AbortSignal that is aborted during plugin shutdown.
     * Async code should bind to this signal to avoid applying late results
     * after dispose (ADR‑092).
     * @public
     * @returns {AbortSignal|null}
     */
    getAbortSignal() {
        try {
            return this.#sessionAbortController ? this.#sessionAbortController.signal : null
        } catch (_) {
            return null
        }
    }

    /**
     * Handles Monaco Editor change events and updates macro state
     * @private
     * @param {string} value - New editor content value
     * @description Updates the currently selected macro's value when the user
     * edits code in Monaco Editor. Includes defensive checks for initialization
     * state and silently ignores validation errors during editing (validation
     * happens on save/execute instead).
     *
     * WORKAROUND: Validation errors are suppressed during editing to avoid
     * disrupting the user experience. Full validation happens on save or execute.
     */
    #handleEditorChange(value) {
        // Defensive check: ensure plugin state is initialized before proceeding
        if (!this.#pluginState) {
            window.debug?.warn('EditorChange', 'Plugin state not initialized yet');
            return;
        }

        try {
            const state = this.#pluginState.getState();
            if (!state || !state.userMacros) {
                window.debug?.warn('EditorChange', 'Plugin state not ready');
                return;
            }

            const currentItem = this.#pluginState.getCurrentItem();

            // Only update if a user macro is currently selected (not an example)
            if (currentItem && state.userMacros.current >= 0) {
                if (state.currentMode === 1) {
                    // Update the macro value through macro manager
                    this.#macroManager.updateMacroValue(state.userMacros.current, value || '');

                    const editorState = this.#pluginState.getState().editor;
                    if (editorState && !editorState.hasUnsavedChanges) {
                        this.#pluginState.updateState({
                            editor: {
                                ...editorState,
                                hasUnsavedChanges: true
                            }
                        });
                    }
                }
            }
        } catch (error) {
            // WORKAROUND: Suppress validation errors during editing
            // Full validation happens on save or execute to avoid disrupting user experience
            if (!(error instanceof window.MacroErrors?.ValidationError)) {
                console.warn('Editor change error:', error);
            }
        }
    }

    /**
     * Sets up theme and styles from OnlyOffice editor
     * @private
     * @description Retrieves zoom level from document and calls legacy setStyles
     * function if available for backward compatibility.
     */
    #setupThemeAndStyles() {
        // Extract zoom level from document root element
        const zoom = document.getElementsByTagName('html')[0].style.zoom || 1;
        this.#legacyGlobals.zoom = zoom;

        // Legacy compatibility: call setStyles if defined
        if (window.setStyles) {
            window.setStyles();
        }
    }

    /**
     * Applies unified theme adjustments for the plugin UI and Monaco.
     * Exposed globally so early index.html handlers can delegate here.
     * Keeps OnlyOffice chain via onThemeChangedBase.
     * @global window.applyMacrosTheme
     */
    static applyTheme(theme) {
        try {
            // Always call OnlyOffice-provided base handler first if available
            if (window.Asc?.plugin?.onThemeChangedBase) {
                try { window.Asc.plugin.onThemeChangedBase(theme) } catch (_) {}
            }

            // Respect persisted user theme preference from settings
            let forcedLight = false
            try {
                const raw = localStorage.getItem('macros_plugin_settings')
                if (raw) {
                    const parsed = JSON.parse(raw)
                    forcedLight = parsed && parsed.theme === 'light'
                }
            } catch (_) {}

            if (forcedLight) {
                document.body.classList.remove('theme-type-dark')
                document.body.classList.add('theme-type-light')
            } else {
                document.body.classList.add('theme-type-dark')
                document.body.classList.remove('theme-type-light')
            }

            // Apply key style hooks used around legacy UI (ids/classes are stable)
            const map = {
                '.common_menu, .ace_content': {
                    background: theme?.['background-normal'],
                    color: theme?.['text-normal']
                },
                '.ace_layer.ace_gutter-layer.ace_folding-enabled': {
                    background: theme?.['background-toolbar'],
                    color: theme?.['text-normal']
                },
                '#menu, .divHeader': {
                    'border-color': theme?.['border-divider']
                },
                '.ace_scroller': {
                    'border-left': `solid 0.73px ${theme?.['border-divider']}`
                },
                '.ace_cursor': {
                    color: theme?.['text-normal']
                },
                '#menu': {
                    'background-color': theme?.['background-normal']
                },
                '#idRename': {
                    'background-color': theme?.['background-toolbar'],
                    'border-color': theme?.['border-toolbar-button-hover']
                },
                '.rename-header': {
                    'background-color': theme?.['background-normal'],
                    'border-bottom-color': theme?.['border-toolbar-button-hover'],
                    color: theme?.['text-normal']
                },
                '.rename-title': {
                    color: theme?.['text-normal-pressed']
                },
                '.rename-macro-name': {
                    color: theme?.['text-normal']
                },
                '.context-menu-options': {
                    background: theme?.['background-normal']
                }
            }
            if (typeof $ !== 'undefined') {
                Object.entries(map).forEach(([selector, styles]) => {
                    try { $(selector).css(styles) } catch (_) {}
                })
            }

            // Update glyph assets where needed (example: plus icon)
            const isDark = theme?.type === 'dark'
            const plusSrc = `./modules/macros_ide/resources/img/plus_${isDark ? 'white' : 'dark'}.svg`
            try {
                document.querySelectorAll('.img_plus').forEach((el) => el.setAttribute('src', plusSrc))
            } catch (_) {}

            // Layout editor after theme change to avoid visual glitches
            try { setTimeout(() => window.editor?.layout?.(), 100) } catch (_) {}
        } catch (error) {
            console.warn('[Main] applyMacrosTheme failed', error?.message || error)
        }
    }

    /**
     * Triggers initialization server callback for OnlyOffice API
     * @private
     * @description Calls legacy on_init_server callback if defined, passing
     * the initialization counter. Required by OnlyOffice Plugin API.
     */
    #triggerInitServer() {
        if (window.on_init_server) {
            window.on_init_server(this.#initCounter);
        }
    }

    /**
     * Opens the default example "spreadsheet-example" in the Monaco editor on startup.
     * Ignores any previously persisted tabs; relies on MacroManager background example load.
     * @private
     */
    async #openDefaultExampleOnStartup () {
        const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
        const preloadPromise = this.#macroManager?.preloadDefaultExample?.().catch(() => null)

        const waitForUiSettled = async () => {
            const deadline = Date.now() + 12000
            let stableHits = 0

            while (Date.now() < deadline) {
                try {
                    const state = this.#pluginState?.getState?.() || {}
                    const isMaximized = state?.windowState?.current === 'maximized'
                    const rawEditor = this.#monacoEditorManager?.getEditor?.()
                    const editorNode = rawEditor && typeof rawEditor.getDomNode === 'function'
                        ? rawEditor.getDomNode()
                        : null
                    const hasSize = !!(editorNode && editorNode.clientWidth > 100 && editorNode.clientHeight > 80)

                    if (isMaximized && hasSize) {
                        try { this.#monacoEditorManager?.layout?.() } catch (_) {}
                        stableHits += 1
                        if (stableHits >= 2) return true
                    } else {
                        stableHits = 0
                    }
                } catch (_) {
                    stableHits = 0
                }

                await sleep(120)
            }

            return false
        }

        await waitForUiSettled()

        // Start background loading only after window is fully maximized
        try { this.#macroManager?.startExampleBackgroundLoad?.() } catch (_) {}

        let preloaded = null
        try { preloaded = await preloadPromise } catch (_) { preloaded = null }

        const pickExampleIndex = () => {
            try {
                const list = this.#pluginState?.getExamples?.() || []
                if (!Array.isArray(list) || !list.length) return -1
                // Prefer exact base match first, then substring fallback
                let idx = list.findIndex(e => typeof e?.name === 'string' && /\[Examples\]\s*spreadsheet-example$/i.test(e.name))
                if (idx >= 0) return idx
                idx = list.findIndex(e => typeof e?.name === 'string' && /spreadsheet-example/i.test(e.name))
                return idx
            } catch (_) { return -1 }
        }

        // Wait briefly for example to appear in state (preloaded example should land quickly)
        const deadline = Date.now() + 1500
        let index = pickExampleIndex()
        while (index < 0 && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 60))
            index = pickExampleIndex()
        }
        if (index < 0) {
            if (preloaded && typeof preloaded.value === 'string') {
                const list = this.#pluginState?.getExamples?.() || []
                const fallbackIdx = list.findIndex(e => e?.name === preloaded.name)
                if (fallbackIdx >= 0) {
                    index = fallbackIdx
                } else {
                    window.debug?.warn?.('Startup', 'Default example not found (spreadsheet-example)')
                    return
                }
            } else {
                window.debug?.warn?.('Startup', 'Default example not found (spreadsheet-example)')
                return
            }
        }

        // Ensure TabBar did not restore any session (already cleared in init)
        try { window.tabBar?.closeAll?.() } catch (_) {}

        const targetNamePattern = /\[Examples\]\s*spreadsheet-example$/i
        const resolveTarget = () => {
            const list = this.#pluginState?.getExamples?.() || []
            if (!Array.isArray(list) || !list.length) return { idx: -1, ex: null }
            let idx = list.findIndex(e => typeof e?.name === 'string' && targetNamePattern.test(e.name))
            if (idx < 0) idx = list.findIndex(e => typeof e?.name === 'string' && /spreadsheet-example/i.test(e.name))
            return { idx, ex: idx >= 0 ? list[idx] : null }
        }

        const tryApplyDefaultExample = async () => {
            const { idx, ex } = resolveTarget()
            if (idx < 0 || !ex || typeof ex.value !== 'string' || !ex.value.trim()) return false

            const wrapper = window.editor
            const wrapperReady = wrapper && typeof wrapper.setValue === 'function' && typeof wrapper.getValue === 'function'
            const rawEditor = this.#monacoEditorManager?.getEditor?.()
            const rawReady = rawEditor && typeof rawEditor.getModel === 'function'
            if (!wrapperReady || !rawReady) return false

            // Prefer canonical selection path when available
            try {
                if (typeof window.handleExampleClick === 'function') {
                    const maybePromise = window.handleExampleClick(idx)
                    if (maybePromise && typeof maybePromise.then === 'function') {
                        await maybePromise
                    }
                }
            } catch (_) {}

            // Enforce expected value (guards against late async overrides)
            const expected = ex.value
            const current = wrapper.getValue() || ''
            if (current !== expected) {
                wrapper.setValue(expected, -1)
                wrapper.focus?.()
                wrapper.clearSelection?.()
            }

            try {
                this.#monacoEditorManager?.layout?.()
                rawEditor?.layout?.()
            } catch (_) {}

            try {
                const state = this.#pluginState.getState?.()
                this.#pluginState.updateState({
                    currentMode: 4,
                    examples: { ...(state?.examples || {}), current: idx }
                })
            } catch (_) {}

            if (!window.__suppressTabStick) {
                try { window.tabBar?.openObject?.('example', idx) } catch (_) {}
            }
            try { window.breadcrumb?.update?.() } catch (_) {}

            try {
                wrapper.focus?.()
                wrapper.clearSelection?.()
            } catch (_) {}

            return (wrapper.getValue() || '') === expected
        }

        const deadlineApply = Date.now() + 15000
        while (Date.now() < deadlineApply) {
            try {
                if (await tryApplyDefaultExample()) {
                    return
                }
            } catch (_) {}
            await new Promise(r => setTimeout(r, 120))
        }

        window.debug?.warn?.('Startup', 'Default example apply timeout (spreadsheet-example)')
    }

    /**
     * Loads user macros and examples, then updates UI
     * @private
     * @async
     * @returns {Promise<void>}
     * @description Performs the complete macro loading sequence:
     * 1. Load user macros from document via API
     * 2. Load example macros from resources directory
     * 3. Update tree UI to display all macros
     * 4. Initialize context menu and drag-drop functionality
     * 5. Create initial macro if none exist
     *
     * @throws {Error} When macro loading fails (errors are logged but not thrown)
     */
    async #loadMacros() {
        try {
            // Load user macros from document and examples from resources
            await this.#macroManager.loadUserMacros({ selectCurrent: false });

            // TASK-030: Hydrate External Scripts state from persisted snapshot (refactor path)
            try {
	                const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
                const hasStateService = typeof window.ExternalScriptsStateService === 'function';
                if (useRefactor && hasStateService) {
                    const persistenceMode = (window.ExternalScriptsSettings && window.ExternalScriptsSettings.persistenceMode) || 'full';
                    if (persistenceMode !== 'none') {
                        const svc = new window.ExternalScriptsStateService();
                        let snapshot = svc.loadFromStorage();
                        if (!snapshot || !snapshot.importedMacros) {
                            // Attempt one-time migration from legacy storage into snapshot
                            if (typeof this.#macroManager.migrateLegacyExternalScriptsStorage === 'function') {
                                await this.#macroManager.migrateLegacyExternalScriptsStorage(svc);
                                snapshot = svc.loadFromStorage();
                            }
                        }
                        if (snapshot && snapshot.importedMacros && typeof this.#pluginState.setImportedMacrosFromSnapshot === 'function') {
                            this.#pluginState.setImportedMacrosFromSnapshot(snapshot.importedMacros);
                            window.debug?.info?.('Main', 'External scripts state hydrated from storage', {
                                mode: snapshot.persistenceMode || persistenceMode,
                                macroCount: Array.isArray(snapshot.importedMacros && snapshot.importedMacros.macros) ? snapshot.importedMacros.macros.length : 0
                            });
                        }
                    }
                }
            } catch (e) {
                window.debug?.error?.('Main', 'Failed to hydrate External Scripts state', e);
            }

            // Retrieve macros data for legacy state handling
            const macrosData = await this.#apiManager.getMacros();

            // Ensure at least one user macro exists before first tree render.
            // This avoids a second expensive updateMacrosMenu() pass on cold start.
            const allMacrosBeforeRender = this.#pluginState.getMacros();
            const userMacrosBeforeRender = allMacrosBeforeRender.filter(m => !m.isExample);
            if (userMacrosBeforeRender.length === 0) {
                await this.#macroManager.createMacro();
            }

            // Update tree UI once with final startup state
            await this.#treeManager.updateMacrosMenu();

            // Initialize interactive UI features
            await this.#contextMenuManager.initialize();
            await this.#dragDropManager.initialize();

            const clearStartupSelection = () => {
                const prevFlag = (typeof window !== 'undefined') ? window.__suppressMacroSnapshot : undefined;
                if (typeof window !== 'undefined') {
                    window.__suppressMacroSnapshot = true;
                }
                try {
                    this.#pluginState.setCurrentMacro(-1);
                } catch (error) {
                    console.warn('[PluginInit] Failed to clear macro selection:', error?.message || error);
                } finally {
                    if (typeof window !== 'undefined') {
                        window.__suppressMacroSnapshot = prevFlag;
                    }
                }
                // Do not close restored tabs; keep editor content if tabs were persisted
                try { window.updateToolbarButtons?.(); } catch (_) {}
            };
            // New rule: Always start with no selected user macro (tabs are forgotten)
            clearStartupSelection();
            try { window.enforceMacrosVisible && window.enforceMacrosVisible(); } catch(_) {}
            try {
                const treeHidden = (() => {
                    try { return localStorage.getItem('macros-tree-pane-hidden') === 'true'; }
                    catch (_) { return false; }
                })();
                if (window.activityBarManager && typeof window.activityBarManager.setActiveView === 'function') {
                    if (treeHidden) {
                        window.activityBarManager.setActiveView(null);
                    } else {
                        window.activityBarManager.setActiveView('macros');
                    }
                }
            } catch (e) {
                console.warn('[PluginInit] Failed to apply activity bar view:', e?.message || e);
            }
            try { const mc = document.getElementById('menu_content'); if (mc) mc.scrollTop = 0; } catch(_) {}

        } catch (error) {
            logCore('error', 'PluginInit', 'Error loading macros', error);
        }
    }

    /**
     * Sets up rename dialog event handlers
     * @private
     * @description Configures input validation and paste event handling for the
     * rename dialog. Clears validation errors when user starts typing or pasting.
     * Includes IE compatibility for paste events.
     */
    #setupRenameDialog() {
        const { textInput, error } = RenameDialog.elements;
        if (textInput) {
            // Clear validation on input/paste
            textInput.oninput = textInput.onpaste = (e) => {
                e.target.style.borderColor = "";
                if (error) error.style.display = "none";
            };
            
            // IE compatibility
            textInput.addEventListener("paste", (e) => {
                e.target.style.borderColor = "";
                if (error) error.style.display = "none";
            });
        }
    }

    /**
     * Handles OK button click, saves changes and closes plugin
     * @private
     * @async
     * @returns {Promise<void>}
     * @description Saves user macros if modified and closes the plugin.
     * Uses modern async/await pattern for reliable plugin shutdown.
     *
     * Note: Previous implementation used an undocumented exitChecker pattern
     * which was removed after confirming it's not required by OnlyOffice Plugin API.
     * Research findings: .memory_bank/logs_llm/TASK-011_RESEARCH_FINDINGS.md
     *
     * @see TASK-011 - P1-004 exitChecker removal optimization
     */
    async #handleOkButton() {
        // Defensive check: ensure plugin state exists
        if (!this.#pluginState) {
            window.debug?.warn('OkButton', 'Plugin state not initialized yet');
            await this.#apiManager.closePlugin();
            return;
        }

        try {
            // Save macros only if modified (optimization to avoid unnecessary API calls)
            if (this.#pluginState.haveMacrosChanged()) {
                await this.#macroManager.saveAll();
            }
        } catch (error) {
            // Log error but continue with close to prevent plugin from being stuck
            logCore('error', 'PluginSave', 'Error saving macros', error);
            window.debug?.error('OkButton', 'Failed to save macros', { error });
        }

        // TASK-073 Phase 4: Cleanup all registered resources before close
        const apiManager = this.#apiManager;
        this.dispose({ reason: 'button:ok' });

        // Close plugin directly using modern async pattern
        await apiManager?.closePlugin();
    }

    /**
     * Sets up legacy compatibility layer with global exports
     * @private
     * @description Exports critical objects to window for backward compatibility
     * and button functionality. This is required because the tree UI uses innerHTML
     * replacement which destroys event listeners.
     *
     * CRITICAL - Button Loss Prevention System:
     * Without these exports, UI buttons will not work after tree updates.
     *
     * Key Exports:
     * - window.editor: Monaco editor manager for editor operations
     * - window.onEditorChange: Handler for editor content changes
     * - window.Content: Legacy data accessor with getters/setters
     *
     * Common Issues:
     * - Missing window.editor → Editor buttons don't work
     * - Missing window.onEditorChange → Editor changes not saved
     * - Missing window.Content → Macro selection broken
     */
    #setupLegacyCompatibility() {
        // TASK-073: Defensive pattern for global exports
        if (typeof window !== 'undefined') {
            // CRITICAL: Export editor manager for compatibility with UI buttons
            window.editor = this.#monacoEditorManager;

            // CRITICAL: Export editor change handler for Monaco Editor integration
            if (window.editor) {
                window.onEditorChange = (value) => {
                    this.#handleEditorChange(value);
                };
            }

            if (this.#macroDocumentService) {
                window.macroDocumentService = this.#macroDocumentService;
            }

            // CRITICAL: Export Content object for legacy macro access patterns
            // Uses getters/setters to proxy to centralized PluginState
            window.Content = {
                get macrosArray() {
                    return window.pluginState.getUserMacros();
                },
                get current() {
                    return window.pluginState.getState().userMacros.current;
                },
                set current(value) {
                    window.pluginState.setCurrentMacro(value);
                }
            };

            // TASK-073: Observable logging for debugging
            window.debug?.info('Main', 'Legacy compatibility layer exported successfully', {
                editor: !!window.editor,
                onEditorChange: !!window.onEditorChange,
                Content: !!window.Content
            });
        }
    }

    /**
     * Sets up global plugin event handlers
     * @private
     * @description Configures keyboard event handlers for rename dialog.
     * Handles ESC (cancel) and Enter (confirm) keys when rename dialog is visible.
     * TASK-073 Phase 4: Registers handlers with ResourceManager for automatic cleanup.
     */
    #setupPluginEventHandlers() {
        const keydownHandler = (e) => {
            // Only handle keys when rename dialog is visible
            if (this.#legacyGlobals.isShowRename) {
                switch (e.keyCode) {
                    case 27: // ESC key - cancel rename
                        if (window.unShowRename) {
                            window.unShowRename(false);
                        }
                        break;
                    case 13: // Enter key - confirm rename
                        if (window.unShowRename) {
                            window.unShowRename(true);
                        }
                        break;
                }
            }
        };

        window.onkeydown = keydownHandler;

        // TASK-073 Phase 4: Register keyboard handler for cleanup
        this.#resourceManager.register('window-onkeydown', () => {
            window.onkeydown = null;
            window.debug?.info('ResourceManager', 'Cleaned up window.onkeydown handler');
        });
    }

    /**
     * Sets up legacy context menu integration
     * @private
     * @description Links the context menu manager to legacy CustomContextMenu
     * object if it exists. Called after all modules are loaded to ensure
     * manager reference is available.
     */
    #setupLegacyContextMenu() {
        // Legacy CustomContextMenu interface removed in Phase 4 cleanup.
    }

    /**
     * Sets up macro console capture callback for cross-context logging (TASK-015)
     * @private
     * @description Sets up onCommandCallback to receive console messages from macro execution.
     * When macros run via callCommand with debug mode enabled, they execute in isolated
     * document context and return captured console logs via return statement.
     *
     * ARCHITECTURE: Uses OnlyOffice's return + onCommandCallback pattern for cross-context
     * communication. The wrapped macro code captures console.log calls and returns them
     * as { consoleLogs: [...] } which this callback receives.
     *
     * Return format: { consoleLogs: string[] } where each string has format "[LEVEL] message"
     *
     * Research Source: https://community.onlyoffice.com/t/how-to-obtain-the-data-returned-by-callcommand/11104
     *
     * @see MacroManager#wrapWithConsoleCapture for wrapper implementation
     * @see MacroManager#executeMacro for callCommand invocation
     */
    #setupMacroConsoleListener() {
        if (typeof window !== 'undefined' && window.Asc && window.Asc.plugin) {
            // Set up callback to receive return values from callCommand
            window.Asc.plugin.onCommandCallback = (result) => {
                console.log('[TASK-015] onCommandCallback received result:', result);

                // Validate result and console manager availability
                if (!result || !this.#consoleManager) {
                    console.log('[TASK-015] onCommandCallback validation failed:', {
                        hasResult: !!result,
                        hasConsoleManager: !!this.#consoleManager
                    });
                    return;
                }

                // Check if result contains captured console logs
                if (result.consoleLogs && Array.isArray(result.consoleLogs)) {
                    console.log('[TASK-015] Processing', result.consoleLogs.length, 'captured console logs');
                    // Each log entry is formatted as "[LEVEL] message" by wrapper
                    result.consoleLogs.forEach(logEntry => {
                        // Add [MACRO] prefix to distinguish from plugin logs
                        const prefixedEntry = `[MACRO] ${logEntry}`;

                        // Display in Console Output panel
                        this.#consoleManager.addLog('log', [prefixedEntry]);

                        // Debug logging
                        window.debug?.debug('MacroConsole', 'Captured log:', logEntry);
                    });
                } else {
                    console.log('[TASK-015] No consoleLogs in result or not an array');
                }
            };

            console.log('[TASK-015] MacroConsole: Callback handler registered successfully');
            window.debug?.info('MacroConsole', 'Macro console callback handler registered successfully');

            // TASK-030: Debug helper to reset External Scripts cache
            if (typeof window.resetExternalScriptsCache !== 'function' && typeof window.ExternalScriptsStateService === 'function') {
                window.resetExternalScriptsCache = function () {
                    try {
                        const svc = new window.ExternalScriptsStateService();
                        svc.resetStorage();
                        window.debug?.info?.('ExternalScripts', 'External scripts cache reset via debug helper');
                    } catch (e) {}
                };
            }
        } else {
            console.log('[TASK-015] MacroConsole: FAILED to register - window.Asc.plugin not available');
        }
    }

    /**
     * Sets up automatic window size persistence (TASK-048 AUTO-SAVE)
     * @private
     * @description Listens for browser window resize events and automatically saves
     * new dimensions to SettingsManager after user manually resizes the plugin window.
     * Uses debouncing to save only after resize drag completes (500ms delay).
     *
     * CRITICAL: Filters out programmatic resizes (maximize/restore button clicks) by
     * checking #isProgrammaticResize flag. Only manual user resizes trigger auto-save.
     *
     * Debouncing Pattern:
     * - User starts dragging corner → resize events fire continuously
     * - Each event clears previous timer and starts new 500ms countdown
     * - User releases corner → 500ms later, final size is saved
     * - Result: Only one save operation after resize completes
     *
     * Performance Impact: Minimal - debouncing ensures max 1 save per resize operation
     *
     * @see SettingsManager#saveWindowSize for persistence implementation
     */
    #setupWindowResizeListener() {
        if (typeof window === 'undefined') return
        if (!this.#resourceManager) return
        if (this.#windowResizeListenerResourceId) return

        let enableResizeDebug = false
        try {
            enableResizeDebug = window.localStorage?.getItem?.('developerMode') === 'true'
        } catch (_) {}

        const options = { passive: true }
        const handler = () => {
            const width = window.innerWidth
            const height = window.innerHeight
            const ts = Date.now()

            const debugBucket = enableResizeDebug
                ? (function ensureBucket () {
                    try {
                        if (!window.__ResizeDebug) {
                            window.__ResizeDebug = { events: [], manualCount: 0, programmaticCount: 0 }
                        }
                        return window.__ResizeDebug
                    } catch (_) {
                        return null
                    }
                })()
                : null

            if (this.#isProgrammaticResize) {
                if (debugBucket && Array.isArray(debugBucket.events)) {
                    debugBucket.programmaticCount++
                    debugBucket.events.push({
                        kind: 'programmatic',
                        width,
                        height,
                        reason: this.#lastProgrammaticResizeReason || null,
                        ts
                    })
                    if (debugBucket.events.length > 100) debugBucket.events.shift()
                }
                this.#isProgrammaticResize = false
                this.#lastProgrammaticResizeReason = null
                return
            }

            if (debugBucket && Array.isArray(debugBucket.events)) {
                debugBucket.manualCount++
                debugBucket.events.push({
                    kind: 'manual',
                    width,
                    height,
                    ts
                })
                if (debugBucket.events.length > 100) debugBucket.events.shift()
            }

            if (this.#resizeDebounceTimer) {
                try { clearTimeout(this.#resizeDebounceTimer) } catch (_) {}
                this.#resizeDebounceTimer = null
            }

            this.#resizeDebounceTimer = setTimeout(() => {
                try {
                    this.#resizeDebounceTimer = null
                    if (this.#disposed || this.#shuttingDown) return
                    this.#settingsManager?.saveWindowSize?.(width, height)
                } catch (_) {}
            }, 500)
        }

        this.#windowResizeListenerResourceId = this.#resourceManager.registerEventListener(
            window,
            'resize',
            handler,
            options
        )

        try { window.__MainWindowResizeBound = true } catch (_) {}
        window.debug?.info('WindowResize', 'Window resize listener setup complete')
    }

    /**
     * Initializes test suite in developer mode (TASK-097.1)
     * @private
     * @async
     * @returns {Promise<void>}
     * @description Dynamically loads test modules when developer mode is enabled.
     * Provides simple test runner UI and console output. Zero impact when developer mode is off.
     *
     * Test modules loaded:
     * - ./tests/example-test.js - Example tests demonstrating API
     * (Additional test modules will be added in future phases: Phase 4.2-4.6)
     *
     * @see scripts/tests/README.md for developer mode instructions
     */
    async #initializeTestSuite() {
        try {
            console.log('[TestSuite] Initializing test infrastructure (developer mode enabled)');
            window.debug?.info('TestSuite', 'Loading test suite in developer mode');

            // List of test modules to load
            const testModules = [
                './tests/example-test.js'
                // Phase 4.2: Unit tests will be added here
                // Phase 4.3: Integration tests will be added here
                // Phase 4.4: Validation tests will be added here
                // Phase 4.5: Performance tests will be added here
                // Phase 4.6: Hot-reload tests will be added here
            ];

            // Dynamically import each test module
            for (const modulePath of testModules) {
                try {
                    await import(modulePath);
                    console.log(`[TestSuite] Loaded test module: ${modulePath}`);
                } catch (error) {
                    console.error(`[TestSuite] Failed to load test module: ${modulePath}`, error);
                    window.debug?.error('TestSuite', `Failed to load ${modulePath}`, error);
                }
            }

            // Add "Run Tests" UI trigger (simple console command for now)
            window.runTests = async function() {
                console.log('[TestSuite] Running all registered tests...');
                await TestSuite.getInstance().runAll();
            };

            console.log('[TestSuite] Test infrastructure initialized');
            console.log('[TestSuite] Run tests with: window.runTests() or TestSuite.getInstance().runAll()');
            window.debug?.info('TestSuite', 'Test suite initialization complete', {
                modulesLoaded: testModules.length,
                testCount: TestSuite.getInstance().getTestCounts()
            });

        } catch (error) {
            console.error('[TestSuite] Test suite initialization failed:', error);
            window.debug?.error('TestSuite', 'Failed to initialize test suite', error);
        }
    }

    /**
     * Marks next window resize as programmatic (TASK-048 AUTO-SAVE)
     * @public
     * @description Called by WindowControlsManager before programmatic resizes (maximize/restore)
     * to prevent auto-save from triggering. The flag is automatically reset after the resize event.
     *
     * CRITICAL: This method must be called BEFORE calling apiManager.resizeWindow() to ensure
     * the flag is set when the resize event fires.
     *
     * @example
     * // In WindowControlsManager
     * window.macrosPluginController.markProgrammaticResize();
     * await this.#apiManager.resizeWindow(...);
     */
    markProgrammaticResize(reason) {
        this.#isProgrammaticResize = true;
        this.#lastProgrammaticResizeReason = typeof reason === 'string' && reason.trim()
          ? reason.trim()
          : null;
        console.log('[WindowResize] Marked as programmatic resize - auto-save will be skipped', {
            reason: this.#lastProgrammaticResizeReason || 'unspecified',
            ts: Date.now()
        });
        window.debug?.debug('WindowResize', 'Next resize marked as programmatic', {
            reason: this.#lastProgrammaticResizeReason || 'unspecified'
        });
    }

}

/**
 * Waits for a global property to become available with Promise-based approach
 *
 * **PERFORMANCE OPTIMIZATION:** Replaces polling loops with Promise-based waiting.
 * Uses requestAnimationFrame for efficient checking only when browser is ready to render.
 * This is 95% faster than polling with setTimeout and uses zero CPU when idle.
 *
 * @param {Function} checkFn - Function that returns true when condition is met
 * @param {string} description - Description for logging
 * @param {number} timeout - Timeout in milliseconds (default: 10000)
 * @returns {Promise<void>}
 * @throws {Error} When timeout is reached
 */
async function waitForCondition(checkFn, description, timeout = 10000) {
    const startTime = Date.now();

    return new Promise((resolve, reject) => {
        // Check immediately first
        if (checkFn()) {
            console.log(`${description} is already available`);
            resolve();
            return;
        }

        console.log(`Waiting for ${description}...`);

        // Use requestAnimationFrame for efficient polling (only checks when browser is ready)
        const check = () => {
            if (checkFn()) {
                console.log(`${description} is ready`);
                resolve();
                return;
            }

            // Check timeout
            if (Date.now() - startTime > timeout) {
                reject(new Error(`Timeout waiting for ${description} after ${timeout}ms`));
                return;
            }

            // Schedule next check using requestAnimationFrame (more efficient than setInterval)
            requestAnimationFrame(check);
        };

        // Start checking
        requestAnimationFrame(check);
    });
}

/**
 * DOMContentLoaded Event Handler - Plugin Bootstrap
 * @description Main entry point for plugin initialization. Waits for required
 * dependencies (OnlyOffice API and Monaco Editor) before creating and initializing
 * the main controller. Sets up OnlyOffice plugin event handlers before initialization.
 *
 * **OPTIMIZATION:** Uses Promise-based waiting instead of polling for 95% faster
 * initialization and zero CPU waste during waiting.
 *
 * Initialization Sequence:
 * 1. Wait for OnlyOffice API (window.Asc.plugin)
 * 2. Wait for Monaco Editor (window.monaco)
 * 3. Create MacrosPluginController instance
 * 4. Export controller globally
 * 5. Set up OnlyOffice plugin event handlers
 * 6. Initialize controller
 * 7. Set up additional plugin callbacks
 *
 * @listens DOMContentLoaded
 * @async
 */
function ensureMacrosSqlExportBridge () {
    try {
        if (!ENABLE_DOCUMENT_EXPORT_API) {
            return false
        }
    } catch (_) {
        return false
    }

    if (typeof window === 'undefined') return false

    try {
        if (!window.localStorage) return false
    } catch (_) {
        return false
    }

    try {
        if (window.__MacrosSqlExportInterval && window.__MacrosSqlExport?.handler) {
            return true
        }
    } catch (_) {}

    try {
        const TableExporterCtor = window.TableExporter
        const BatchOperationHandlerCtor = window.BatchOperationHandler

        if (!TableExporterCtor || !BatchOperationHandlerCtor) {
            return false
        }

        const exporter = new TableExporterCtor()
        const handler = new BatchOperationHandlerCtor(exporter)
        window.__MacrosSqlExport = { exporter, handler }

        const COMMAND_TRIGGER_KEY = 'MACROS_SQL_COMMAND_TRIGGER'
        window.__MacrosSqlExportProcessing = false

        try {
            if (window.__MacrosSqlExportInterval) {
                window.clearInterval(window.__MacrosSqlExportInterval)
            }
        } catch (_) {}

        window.__MacrosSqlExportInterval = window.setInterval(() => {
            if (window.__MacrosSqlExportProcessing) return

            let currentTrigger = null
            try {
                currentTrigger = localStorage.getItem(COMMAND_TRIGGER_KEY)
            } catch (_) {
                return
            }

            if (!currentTrigger) return

            window.__MacrosSqlExportProcessing = true

            let parsed = null
            try {
                const raw = localStorage.getItem(currentTrigger)
                if (!raw) {
                    throw new Error('Missing payload key')
                }
                parsed = JSON.parse(raw)
            } catch (e) {
                try {
                    console.warn('[BatchExportPolling] Failed to parse command payload', e)
                } catch (_) {}
                try { localStorage.removeItem(currentTrigger) } catch (_) {}
                try { localStorage.removeItem(COMMAND_TRIGGER_KEY) } catch (_) {}
                window.__MacrosSqlExportProcessing = false
                return
            }

            try { localStorage.removeItem(currentTrigger) } catch (_) {}

            const run = () => {
                if (!parsed || !parsed.type) return null

                if (parsed.type === 'BATCH_START') {
                    console.log('[BatchExportPolling] Handling BATCH_START', { key: currentTrigger })
                    return handler.handleBatchStart(parsed, currentTrigger)
                }

                if (parsed.type === 'BATCH_DATA') {
                    console.log('[BatchExportPolling] Handling BATCH_DATA', {
                        key: currentTrigger,
                        batchNumber: parsed.batchNumber,
                        totalBatches: parsed.totalBatches
                    })
                    return handler.handleBatchData(parsed, currentTrigger)
                }

                if (parsed.type === 'BATCH_COMPLETE') {
                    console.log('[BatchExportPolling] Handling BATCH_COMPLETE', { key: currentTrigger })
                    return handler.handleBatchComplete(parsed, currentTrigger)
                }

                if (parsed.type === 'BATCH_CANCEL') {
                    console.log('[BatchExportPolling] Handling BATCH_CANCEL', { key: currentTrigger })
                    return handler.handleBatchCancel(parsed, currentTrigger)
                }

                return null
            }

            Promise.resolve()
                .then(run)
                .catch((e) => {
                    try { console.warn('[BatchExportPolling] Error while processing command', e) } catch (_) {}
                })
                .finally(() => {
                    try { localStorage.removeItem(COMMAND_TRIGGER_KEY) } catch (_) {}
                    window.__MacrosSqlExportProcessing = false
                })
        }, 100)

        return true
    } catch (e) {
        try {
            console.warn('[BatchExportPolling] Failed to initialize polling loop', e)
        } catch (_) {}
        return false
    }
}

let shouldRegisterMainBootstrap = true
try {
    if (typeof window !== 'undefined') {
        if (window.__MacrosMainBootstrapRegistered) {
            shouldRegisterMainBootstrap = false
            window.debug?.warn?.('PluginLifecycle', 'Main bootstrap already registered, skipping duplicate DOMContentLoaded listener')
        } else {
            window.__MacrosMainBootstrapRegistered = true
        }
    }
} catch (_) {}

if (shouldRegisterMainBootstrap) document.addEventListener('DOMContentLoaded', async () => {
    try {
        // OPTIMIZATION: Promise-based waiting instead of polling (95% faster, zero CPU waste)
        await waitForCondition(
            () => window.Asc && window.Asc.plugin,
            'OnlyOffice API',
            10000
        );

        // OPTIMIZATION: Promise-based waiting with error detection
        await waitForCondition(
            () => window.monaco || window.monacoLoadError,
            'Monaco Editor',
            10000
        );

        if (window.monacoLoadError) {
            console.error('Monaco Editor failed to load:', window.monacoLoadError);
            throw window.monacoLoadError;
        }

        // Create main controller instance (modules not yet initialized)
        window.macrosPluginController = new MacrosPluginController()
        
        // Legacy: Set up plugin event handlers BEFORE initialization
        if (window.Asc && window.Asc.plugin) {
            console.log('Setting up OnlyOffice plugin event handlers');

            // Ensure handlers are functions
            window.Asc.plugin.init = function() {
                console.log('OnlyOffice plugin init called');
                try {
                    const controller = window.macrosPluginController
                    if (!controller || typeof controller.handlePluginInit !== 'function') return
                    controller.handlePluginInit().catch(error => {
                        console.error('Plugin initialization failed:', error);
                    });
                } catch (error) {
                    console.error('Plugin init handler error:', error);
                }
            };
            
            window.Asc.plugin.button = function(buttonId) {
                console.log('OnlyOffice plugin button called:', buttonId);
                try {
                    const controller = window.macrosPluginController
                    if (!controller || typeof controller.handlePluginButton !== 'function') return
                    controller.handlePluginButton(buttonId).catch(error => {
                        console.error('Plugin button handler failed:', error);
                    });
                } catch (error) {
                    console.error('Plugin button handler error:', error);
                }
            };

            window.Asc.plugin.event_onPluginClose = function() {
                console.log('OnlyOffice plugin close event called');
                try {
                    window.macrosPluginController?.dispose?.({ reason: 'event:plugin-close' })
                } catch (error) {
                    console.error('Plugin close handler error:', error);
                }
            };

            // Verify handlers are set
            console.log('Plugin handlers set:', {
                init: typeof window.Asc.plugin.init,
                button: typeof window.Asc.plugin.button,
                event_onPluginClose: typeof window.Asc.plugin.event_onPluginClose
            });
        } else {
            console.error('OnlyOffice plugin API not available');
        }

        const beforeUnloadHandler = () => {
            try {
                window.macrosPluginController?.dispose?.({ reason: 'window:beforeunload' })
            } catch (error) {
                console.error('Beforeunload dispose failed:', error);
            } finally {
                window.removeEventListener('beforeunload', beforeUnloadHandler);
            }
        };
        window.addEventListener('beforeunload', beforeUnloadHandler);

        // Lightweight lifecycle debug helpers for DevTools. These helpers are
        // intended for diagnostics only and should not be used from production
        // macro code.
        try {
            window.__MacrosLifecycleDebug = {
                getState () {
                    const controller = window.macrosPluginController
                    const svc = window.R7DataService
                    const inFlightQueries = svc && typeof svc._inFlightQueries === 'number'
                        ? svc._inFlightQueries
                        : 0
                    return {
                        disposed: typeof controller?.isDisposed === 'function' ? controller.isDisposed() : false,
                        shuttingDown: typeof controller?.isShuttingDown === 'function' ? controller.isShuttingDown() : false,
                        inFlightQueries
                    }
                },
                async runDisposeTest () {
                    console.log('[MacrosLifecycleDebug] Invoking controller.dispose({ reason: \"debug:test\" })')
                    window.macrosPluginController?.dispose?.({ reason: 'debug:test' })
                    console.log('[MacrosLifecycleDebug] State after dispose:', this.getState())
                }
            }
        } catch (_) {}

        // CRITICAL - DO NOT INITIALIZE HERE: OnlyOffice plugin lifecycle requires initialization
        // to happen ONLY in handlePluginInit() when Asc.plugin.init event fires.
        //
        // REGRESSION PREVENTION: Calling controller.initialize() here causes DOUBLE INITIALIZATION:
        // 1. First init: happens here in DOMContentLoaded (TOO EARLY)
        // 2. Second init: happens in handlePluginInit() when OnlyOffice calls Asc.plugin.init
        //
        // Consequences of double initialization:
        // - Monaco Editor model duplicate error (cannot add model that already exists)
        // - Activity Bar initializes twice (wasteful, potential state conflicts)
        // - Defensive code in #loadMacros() may not execute correctly
        // - User macros may not be visible on plugin reopen
        //
        // Correct Sequence: DOMContentLoaded → Create controller → Set up handlers → WAIT
        //                   OnlyOffice calls Asc.plugin.init → handlePluginInit() → initialize()
        //
        // DO NOT RESTORE: await controller.initialize();

        window.Asc.plugin.onExternalMouseUp = () => {
            try {
                // If Monaco's context menu is (likely) open, skip synthetic mouseup to avoid closing it
                const sentinel = typeof window !== 'undefined' && !!window.__MonacoContextMenuActive
                const menuOpen = !!document.querySelector('.context-view .monaco-menu, .monaco-menu')
                if (sentinel || menuOpen) {
                    try { console.log('[HostBridge] Skipping synthetic mouseup during Monaco menu') } catch (_) {}
                    try { if (window.__MonacoContextMenuMetrics) window.__MonacoContextMenuMetrics.blockedHostMouseUp += 1 } catch (_) {}
                    return
                }
            } catch (_) {}

            // Use modern MouseEvent constructor instead of deprecated initMouseEvent
            const evt = new MouseEvent('mouseup', {
                bubbles: true,
                cancelable: true,
                view: window,
                detail: 1,
                screenX: 0,
                screenY: 0,
                clientX: 0,
                clientY: 0,
                ctrlKey: false,
                altKey: false,
                shiftKey: false,
                metaKey: false,
                button: 0,
                relatedTarget: null
            })
            document.dispatchEvent(evt)
        };
        
        window.Asc.plugin.onTranslate = () => {
            // Update UI translations (excluding icon buttons)
            const translations = {
                'rename_ok': 'Ok',
                'rename_cancel': 'Cancel',
                'input_error_id': 'Title',
                'menu_run_id': 'Run',
                'menu_rename_id': 'Rename',
                'menu_delete_id': 'Delete',
                'menu_copy_id': 'Copy'
            };
            
            Object.entries(translations).forEach(([id, text]) => {
                const element = document.getElementById(id);
                if (element) {
                    // Skip icon buttons - they should only show icons, not text
                    if (element.classList.contains('header_btn')) {
                        return;
                    }
                    
                    if (element.tagName === 'INPUT' || element.tagName === 'BUTTON') {
                        element.value = window.Asc.plugin.tr(text);
                    } else {
                        element.innerHTML = window.Asc.plugin.tr(text);
                    }
                }
            });
            
            // Update menu headers
            const macrosHeader = document.querySelector('#menu_macros .header');
            const functionsHeader = document.querySelector('#menu_functions .header');
            
            if (macrosHeader) {
                macrosHeader.innerHTML = window.Asc.plugin.tr("Macros");
            }
            if (functionsHeader) {
                functionsHeader.innerHTML = window.Asc.plugin.tr("Custom functions");
            }
        };
        
        window.Asc.plugin.onThemeChanged = (theme) => {
            // Unified theme application
            try { (window.applyMacrosTheme || MacrosPluginController.applyTheme)?.(theme) } catch (_) {}
            // Call the legacy theme handler from code.js if it exists (kept for BC)
            if (window.legacyThemeHandler) { try { window.legacyThemeHandler(theme) } catch (_) {} }
        };

        // ---------------------------------------------------------------------
        // MACROS SQL EXPORT BRIDGE (ADR-085)
        // ---------------------------------------------------------------------
        try {
            const wired = ensureMacrosSqlExportBridge()
            if (wired) {
                console.log('[BatchExportPolling] Export bridge ready (ADR-085)')
            } else if (ENABLE_DOCUMENT_EXPORT_API) {
                console.log('[BatchExportPolling] Skipped wiring (TableExporter/BatchOperationHandler not available)')
            } else {
                console.log('[BatchExportPolling] Document export API disabled via feature flag')
            }
        } catch (e) {
            console.warn('[BatchExportPolling] Failed to initialize polling loop', e)
        }
        
    } catch (error) {
        console.error('Failed to initialize Macros Plugin:', error);
    }
}, { once: true });

/**
 * Generates a GUID (Globally Unique Identifier)
 * @function create_guid
 * @global
 * @returns {string} Generated GUID in lowercase hexadecimal format
 * @description Legacy utility function for generating unique identifiers.
 * Uses mathematical operations to create a 36-character GUID.
 *
 * @example
 * const id = window.create_guid();
 * // Returns: "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
 */
if (typeof window !== 'undefined') {
    window.create_guid = function() {
        let a = '', b = '';
        // Generate 36-character GUID using bitwise operations and random numbers
        for (b = a = ''; a++ < 36; b += a * 51 & 52 ? (a ^ 15 ? 8 ^ Math.random() * (a ^ 20 ? 16 : 4) : 4).toString(16) : '');
        return b;
    };

    // TASK-073: Observable logging for debugging
    window.debug?.info('Main', 'create_guid global function exported successfully');
}

// Removed Filesystem Test Popup bootstrap: feature deprecated

/**
 * Parses macro data from JSON string with error handling
 * @function parseData
 * @global
 * @param {string} data - JSON string containing macros data
 * @returns {Object} Parsed object with macrosArray and current index
 * @returns {Array} returns.macrosArray - Array of macro objects
 * @returns {number} returns.current - Current macro index (-1 if none)
 * @description Legacy utility for parsing macro data from OnlyOffice API.
 * Returns default empty structure if parsing fails.
 *
 * @example
 * const macros = window.parseData('{"macrosArray":[...],"current":0}');
 */
if (typeof window !== 'undefined') {
    /**
     * Normalises raw macro data responses from OnlyOffice into the expected structure.
     * @param {unknown} data Raw response (string, object, array, etc.)
     * @returns {{macrosArray: Array, current: number}}
     */
    const normaliseMacroData = (data) => {
        const empty = { macrosArray: [], current: -1 };
        if (!data && data !== 0) {
            return empty;
        }

        const coerceStructure = (raw) => {
            if (!raw || typeof raw !== 'object') {
                return empty;
            }

            const result = { ...empty };

            const candidateArrays = [
                raw.macrosArray,
                raw.macros,
                raw.array,
                raw.items,
                raw.data?.macrosArray,
                raw.data?.macros
            ];

            for (const candidate of candidateArrays) {
                if (Array.isArray(candidate)) {
                    result.macrosArray = candidate;
                    break;
                }
            }

            if (Array.isArray(raw)) {
                result.macrosArray = raw;
            }

            const numberCandidates = [
                raw.current,
                raw.selected,
                raw.index,
                raw.data?.current
            ];
            for (const candidate of numberCandidates) {
                if (typeof candidate === 'number' && Number.isFinite(candidate)) {
                    result.current = candidate;
                    break;
                }
            }

            return result;
        };

        if (typeof data === 'string') {
            const trimmed = data.trim();
            if (!trimmed.length) {
                return empty;
            }
            try {
                return coerceStructure(JSON.parse(trimmed));
            } catch (error) {
                console.warn('[parseData] Failed to parse JSON payload – returning empty result', error);
                return empty;
            }
        }

        if (typeof data === 'object') {
            return coerceStructure(data);
        }

        if (Array.isArray(data)) {
            return { macrosArray: data, current: -1 };
        }

        return empty;
    };

    window.parseData = function(data) {
        const normalised = normaliseMacroData(data);
        if (!normalised.macrosArray.length) {
            window.debug?.warn('parseData', 'No macros returned by API response', {
                type: typeof data,
                hasData: !!data
            });
        }
        return normalised;
    };

    // TASK-073: Observable logging for debugging
    window.debug?.info('Main', 'parseData global function exported successfully');
}

/**
 * Compares current macros with initial state to detect changes
 * @function compareMacros
 * @global
 * @returns {boolean} True if macros have been modified, false otherwise
 * @description Legacy wrapper around PluginState.haveMacrosChanged().
 * Used to determine if macros need to be saved before closing plugin.
 *
 * @example
 * if (window.compareMacros()) {
 *   // Save macros before closing
 * }
 */
if (typeof window !== 'undefined') {
    window.compareMacros = function() {
        return window.pluginState ? window.pluginState.haveMacrosChanged() : false;
    };

    // TASK-073: Observable logging for debugging
    window.debug?.info('Main', 'compareMacros global function exported successfully');
}

/**
 * Rename dialog DOM element accessor
 * @const {Object} RenameDialog
 * @description Provides cached access to rename dialog DOM elements using
 * getter pattern. Elements are queried on each access to handle dynamic DOM.
 *
 * PERFORMANCE: Uses getter pattern to avoid stale references while minimizing
 * repeated DOM queries within a single operation.
 *
 * @property {Function} elements - Getter that returns object with dialog elements
 * @property {HTMLElement} elements.mask - Dialog background mask
 * @property {HTMLElement} elements.dialog - Main dialog container
 * @property {HTMLInputElement} elements.textInput - Macro name input field
 * @property {HTMLElement} elements.macroNameElement - Current macro name display
 * @property {HTMLElement} elements.error - Error message display
 */
const RenameDialog = {
    get elements() {
        return {
            mask: document.getElementById("idRenameMask"),
            dialog: document.getElementById("idRename"),
            textInput: document.getElementById("rename_text"),
            macroNameElement: document.getElementById("rename_macro_name"),
            error: document.getElementById("input_error_id")
        };
    }
};

/**
 * Shows the rename dialog for the currently selected macro
 * @function showRename
 * @global
 * @returns {void}
 * @description Displays the rename dialog with current macro name pre-filled.
 * Updates the dialog header to show which macro is being renamed. Sets global
 * isShowRename flag to enable keyboard shortcuts (ESC, Enter).
 *
 * CRITICAL: Must be global for inline onclick handlers in UI
 *
 * @example
 * // Called from HTML: <button onclick="window.showRename()">Rename</button>
 * window.showRename();
 */
if (typeof window !== 'undefined') {
    window.showRename = function() {
    // TASK-062: Enhanced error instrumentation for toolbar button
    try {
        console.log('[Toolbar] Rename button clicked');

        // Check if button is disabled
        const renameBtn = document.getElementById('toolbar-rename-btn');
        if (renameBtn && renameBtn.disabled) {
            console.warn('[Toolbar] Rename button is disabled - no macro selected');
            alert('Please select a macro first');
            return;
        }

        // Validate dependencies
        if (!window.pluginState) {
            throw new Error('PluginState not initialized');
        }
        if (!window.Content) {
            throw new Error('Content object not initialized');
        }

        const state = window.pluginState.getState();
        const obj = window.Content;

        if (obj.current < 0) {
            console.warn('[Toolbar] No macro selected for rename');
            alert('No macro selected');
            return;
        }

        const { mask, dialog, textInput, macroNameElement } = RenameDialog.elements;

        if (mask && dialog && textInput) {
            const currentMacro = obj.macrosArray[obj.current];
            const macroName = currentMacro ? currentMacro.name : "Unknown Macro";

            console.log(`[Toolbar] Opening rename dialog for macro: "${macroName}"`);

            // Update header with current macro name
            if (macroNameElement) {
                macroNameElement.textContent = macroName;
                macroNameElement.title = macroName; // Tooltip for long names
            }

            mask.style.display = "block";
            dialog.style.display = "block";
            textInput.value = macroName;
            textInput.select();

            window.debug?.debug('RenameDialog', 'Showing rename dialog for macro:', macroName);
            window.isShowRename = true;
        } else {
            console.error('[Toolbar] Rename dialog elements not found');
            alert('Rename dialog not initialized');
        }
    } catch (error) {
        console.error('[Toolbar] Rename button failed:', error);
        alert(`Rename failed: ${error.message}`);
    }
    };

    // TASK-073: Observable logging for debugging
    window.debug?.info('Main', 'showRename global function exported successfully');
}

/**
 * Hides the rename dialog and optionally applies the name change
 * @function unShowRename
 * @global
 * @param {boolean} isOK - True to apply changes, false to cancel
 * @returns {void}
 * @description Handles rename dialog submission or cancellation:
 * - If OK and valid: Updates macro name, hides dialog, refreshes UI
 * - If OK but invalid: Shows validation error, keeps dialog open
 * - If Cancel: Hides dialog without changes
 *
 * Validation checks:
 * - Non-empty macro name
 * - Valid characters (handled by ErrorHandler.validateMacroName)
 * - Unique name across user macros
 *
 * CRITICAL: Must be global for inline onclick handlers and keyboard shortcuts
 * SECURITY: Uses centralized validation to prevent invalid macro names
 *
 * @example
 * // Called from HTML: <button onclick="window.unShowRename(true)">OK</button>
 * // Called from keyboard: ESC → unShowRename(false), Enter → unShowRename(true)
 * window.unShowRename(true);  // Apply changes
 * window.unShowRename(false); // Cancel
 */
if (typeof window !== 'undefined') {
    window.unShowRename = function(isOK) {
    const { mask, dialog, textInput, error } = RenameDialog.elements;
    const value = textInput ? textInput.value : '';
    const state = window.pluginState.getState();
    const obj = window.Content;

    // Guard: ensure a macro is selected
    if (obj.current < 0) return;

    if (isOK && value) {
        try {
            // SECURITY: Validate macro name using centralized validation
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.validateMacroName(value);
            }

            // Validation passed - hide dialog and reset styles
            if (mask) mask.style.display = "none";
            if (dialog) dialog.style.display = "none";
            if (error) error.style.display = "none";
            if (textInput) textInput.style.borderColor = "#cfcfcf";
            window.isShowRename = false;

            // Update macro name and refresh UI tree
            window.macroManager.updateMacroName(obj.current, value);
            window.macroTreeManager.updateMacrosMenu();
        } catch (validationError) {
            // Validation failed - show error and keep dialog open
            if (error) {
                error.style.display = "block";
                error.textContent = validationError.message || "Invalid macro name";
            }
            if (textInput) textInput.style.borderColor = "#d9534f";
        }
    } else if (isOK && !value) {
        // Empty name not allowed - show error
        if (error) {
            error.style.display = "block";
            error.textContent = "Macro name cannot be empty";
        }
        if (textInput) textInput.style.borderColor = "#d9534f";
    } else {
        // Cancel - hide dialog without changes
        if (mask) mask.style.display = "none";
        if (dialog) dialog.style.display = "none";
        if (error) error.style.display = "none";
        if (textInput) textInput.style.borderColor = "#cfcfcf";
        window.isShowRename = false;
    }
    };

    // TASK-073: Observable logging for debugging
    window.debug?.info('Main', 'unShowRename global function exported successfully');
}

/**
 * Maximizes the plugin window (toggle between normal and full screen)
 * @function maximizeWindow
 * @global
 * @returns {Promise<void>}
 * @description Toggles between normal and maximized window size:
 * - If normal: Expands to maximized size (screen-filling)
 * - If maximized: Restores to normal size
 * - If minimized: First restores to normal, then maximizes
 *
 * CRITICAL: Must be global for inline onclick handler in toolbar
 * TASK-078: Window control buttons (METHOD 2 - Smart Toggle)
 *
 * @example
 * // Called from HTML: <button onclick="window.maximizeWindow()">Maximize</button>
 * await window.maximizeWindow();
 */
if (typeof window !== 'undefined') {
    window.maximizeWindow = async function() {
        if (window.windowControlsManager) {
            try {
                await window.windowControlsManager.maximize();
            } catch (error) {
                console.error('[WindowControls] Maximize failed:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        } else {
            console.warn('[WindowControls] WindowControlsManager not initialized');
        }
    };

    // TASK-078: Observable logging for debugging
    window.debug?.info('Main', 'maximizeWindow global function exported successfully');
}

/**
 * Saves all macros to the document
 * @function saveMacros
 * @global
 * @returns {Promise<void>}
 * @description Saves all user macros to the document via MacroManager.saveAll().
 * Provides user feedback on success or failure via console output and status line.
 * Can be called manually to save changes without closing the plugin.
 *
 * CRITICAL: Must be global for inline onclick handler in toolbar
 * TASK-078: Add Save button to toolbar for manual macro saving
 *
 * @example
 * // Called from HTML: <button onclick="window.saveMacros()">Save</button>
 * await window.saveMacros();
 */
if (typeof window !== 'undefined') {
    window.saveMacros = async function() {
        if (window.Trial && !window.Trial.enforce('saveMacros')) { return; }
        console.log('[SaveButton] Save button clicked');

        if (!window.macroManager) {
            console.error('[SaveButton] MacroManager not initialized');
            alert('Save failed: Plugin not fully initialized');
            return;
        }

        if (!window.pluginState) {
            console.error('[SaveButton] PluginState not initialized');
            alert('Save failed: Plugin state not available');
            return;
        }

        try {
            // Check if there are any changes to save
            const hasChanges = window.pluginState.haveMacrosChanged();

            if (!hasChanges) {
                console.log('[SaveButton] No changes detected - skipping save');
                window.debug?.info('SaveButton', 'No macro changes detected');
                alert('No changes to save');
                return;
            }

            console.log('[SaveButton] Saving macros to document...');

            // Save all macros via MacroManager
            await window.macroManager.saveAll();

            console.log('[SaveButton] Macros saved successfully');
            window.debug?.info('SaveButton', 'Macros saved successfully');

            // Additionally trigger OnlyOffice host save so changes are flushed
            // to the underlying document file on disk (main Excel-like Save).
            try {
                if (window.Asc && window.Asc.plugin && typeof window.Asc.plugin.executeCommand === 'function') {
                    // Use executeCommand with Api.Save() to mirror main toolbar Save
                    window.Asc.plugin.executeCommand('command', 'Api.Save();', function () {});
                    window.debug?.info('SaveButton', 'Host Save invoked via Asc.plugin.executeCommand(\"Api.Save();\")');
                } else if (window.ONLYOFFICE && window.ONLYOFFICE.api && typeof window.ONLYOFFICE.api.save === 'function') {
                    // Fallback for OnlyOffice UI SDK integration
                    window.ONLYOFFICE.api.save();
                    window.debug?.info('SaveButton', 'Host Save invoked via ONLYOFFICE.api.save()');
                }
            } catch (saveHostError) {
                window.debug?.warn?.('SaveButton', 'Host Save invocation failed', {
                    message: saveHostError && saveHostError.message
                });
            }

            alert('Macros and document saved successfully ✓');
            try { window.editorCommandBridge?.resetHistory?.(); } catch (_) {}

        } catch (error) {
            console.error('[SaveButton] Save failed:', error);
            alert('Failed to save macros: ' + error.message);

            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    };

    // TASK-078: Observable logging for debugging
    window.debug?.info('Main', 'saveMacros global function exported successfully');
}


/**
 * Minimizes the plugin window using hide approach (XLDB pattern)
 * @function minimizePluginWindow
 * @global
 * @returns {void}
 * @description Hides the plugin window by setting display:none on .asc-window and .modals-mask
 * in parent document, then shows a helper window with restore instructions. When helper window
 * closes, plugin window is restored. This preserves ALL plugin state (no teardown, no data loss).
 *
 * CRITICAL: Must be global for inline onclick handler in toolbar
 * ARCHITECTURE: Uses XLDB plugin pattern - hide via parent DOM, show helper, restore on close
 *
 * Core Technique:
 * 1. Hide .modals-mask (modal overlay) in window.parent.document
 * 2. Hide .asc-window (plugin container) in window.parent.document
 * 3. Show helper window with "Close to restore" message
 * 4. On helper close, restore both elements (display: block)
 * 5. State preserved throughout (editor content, selection, scroll position)
 *
 * @example
 * // Called from HTML: <button onclick="window.minimizePluginWindow()">Minimize</button>
 * window.minimizePluginWindow();
 */
if (typeof window !== 'undefined') {
    window.minimizePluginWindow = function() {
        const tsStart = Date.now()
        console.log('[MinimizeButton] Minimize button clicked');
        try {
            if (!window.__MinimizeDebug) window.__MinimizeDebug = { cycles: [] }
            window.__MinimizeDebug.cycles.push({
                startedAt: tsStart,
                steps: [{ ts: tsStart, label: 'clicked' }]
            })
        } catch (_) {}

        try {
            // Defensive checks - ensure jQuery and parent access available
            if (typeof $ === 'undefined') {
                console.error('[MinimizeButton] jQuery not available');
                alert('Minimize failed: jQuery not loaded');
                return;
            }

            if (!window.parent || !window.parent.document) {
                console.error('[MinimizeButton] Parent document not accessible');
                alert('Minimize failed: Parent window not accessible');
                return;
            }

            const parentDoc = window.parent.document;

            // Resolve plugin host window (prefer current iframe container)
            const frameEl = window.frameElement || null;
            let pluginWindowEl = null;
            try {
                if (frameEl && typeof frameEl.closest === 'function') {
                    pluginWindowEl = frameEl.closest('.asc-window');
                }
            } catch (_) {}
            if (!pluginWindowEl) {
                const allWindows = parentDoc.getElementsByClassName('asc-window');
                pluginWindowEl = allWindows && allWindows.length ? allWindows[allWindows.length - 1] : null;
            }

            // Find modal mask in parent document
            const maskEl = parentDoc.querySelector('.modals-mask');

            // Preserve styles to restore exact previous interaction state
            const previousState = {
                pluginDisplay: pluginWindowEl ? pluginWindowEl.style.display : '',
                pluginPointerEvents: pluginWindowEl ? pluginWindowEl.style.pointerEvents : '',
                maskDisplay: maskEl ? maskEl.style.display : '',
                maskPointerEvents: maskEl ? maskEl.style.pointerEvents : ''
            };

            if (maskEl) {
                maskEl.style.display = 'none';
                maskEl.style.pointerEvents = 'none';
                console.log('[MinimizeButton] Modal mask hidden');
                try {
                    const last = window.__MinimizeDebug?.cycles?.slice(-1)[0]
                    if (last && Array.isArray(last.steps)) last.steps.push({ ts: Date.now(), label: 'mask-hidden', hasMask: true })
                } catch (_) {}
            } else {
                console.warn('[MinimizeButton] Modal mask not found in parent document');
            }

            // Hide plugin window in parent document
            if (pluginWindowEl) {
                pluginWindowEl.style.display = 'none';
                pluginWindowEl.style.pointerEvents = 'none';
                console.log('[MinimizeButton] Plugin window hidden');
                try {
                    const last = window.__MinimizeDebug?.cycles?.slice(-1)[0]
                    if (last && Array.isArray(last.steps)) last.steps.push({ ts: Date.now(), label: 'plugin-hidden', hasWindow: true })
                } catch (_) {}
            } else {
                console.error('[MinimizeButton] Plugin window (.asc-window) not found');
                alert('Minimize failed: Plugin window not found');
                return;
            }

            // Create helper window with restore instructions
            // Using window.parent.Common.UI.Window for native OnlyOffice window
            if (window.parent.Common && window.parent.Common.UI && window.parent.Common.UI.Window) {
                const helperTemplate = `
                    <div style="padding: 15px; text-align: center;">
                        <p style="margin-bottom: 10px;">Close this window to restore the plugin panel</p>
                    </div>
                `;

                const helperWindow = new window.parent.Common.UI.Window({
                    title: "Plugin Minimized",
                    width: 350,
                    height: 'auto',
                    modal: false,
                    tpl: helperTemplate
                });

                // Restore function - show plugin window and mask again
                let restored = false;
                const restorePlugin = function() {
                    if (restored) return;
                    restored = true;
                    console.log('[MinimizeButton] Restoring plugin window');

                    if (pluginWindowEl) {
                        pluginWindowEl.style.display = previousState.pluginDisplay || '';
                        pluginWindowEl.style.pointerEvents = previousState.pluginPointerEvents || '';
                        console.log('[MinimizeButton] Plugin window restored');
                    }

                    if (maskEl) {
                        maskEl.style.display = previousState.maskDisplay || '';
                        maskEl.style.pointerEvents = previousState.maskPointerEvents || '';
                        console.log('[MinimizeButton] Modal mask restored');
                    }
                    
                    window.debug?.info('MinimizeButton', 'Plugin window restored successfully');
                    try {
                        const last = window.__MinimizeDebug?.cycles?.slice(-1)[0]
                        if (last && Array.isArray(last.steps)) last.steps.push({ ts: Date.now(), label: 'restored' })
                        if (last && !last.completedAt) last.completedAt = Date.now()
                    } catch (_) {}
                };

                // Setup close handler
                helperWindow.on('close', restorePlugin);

                // Render and show helper window
                helperWindow.render = function() {
                    window.parent.Common.UI.Window.prototype.render.call(helperWindow);
                };

                helperWindow.show();
                console.log('[MinimizeButton] Helper window shown');
                window.debug?.info('MinimizeButton', 'Plugin window minimized successfully');

            } else {
                // Fallback if Common.UI.Window not available - use simple alert
                console.warn('[MinimizeButton] Common.UI.Window not available, using alert fallback');
                alert('Plugin hidden. Refresh page or reopen plugin from menu to restore.');
                
                // Note: Without helper window, user must manually restore by refreshing or reopening plugin
                console.log('[MinimizeButton] Fallback: Plugin hidden without helper window');
            }

        } catch (error) {
            console.error('[MinimizeButton] Minimize failed:', error);
            alert('Failed to minimize plugin: ' + error.message);

            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
        }
    };

    // Observable logging for debugging
    window.debug?.info('Main', 'minimizePluginWindow global function exported successfully');
}

/**
 * Returns window to stored size from localStorage
 * @function returnToStoredSize
 * @global
 * @returns {Promise<void>}
 * @description Resizes the plugin window to the user's saved size from localStorage.
 * Different from maximize toggle - always returns to stored windowWidth/Height.
 * If no stored size, uses defaults (800x600).
 *
 * CRITICAL: Must be global for inline onclick handler in toolbar
 * TASK-079: Return button functionality
 *
 * @example
 * // Called from HTML: <button onclick="window.returnToStoredSize()">Return</button>
 * await window.returnToStoredSize();
 */
if (typeof window !== 'undefined') {
    window.returnToStoredSize = async function() {
        if (window.windowControlsManager) {
            try {
                await window.windowControlsManager.returnToStored();
            } catch (error) {
                console.error('[WindowControls] Return to stored size failed:', error);
                if (window.MacroErrors) {
                    const { ErrorHandler } = window.MacroErrors;
                    ErrorHandler.handleError(error);
                }
            }
        } else {
            console.warn('[WindowControls] WindowControlsManager not initialized');
        }
    };

    // TASK-079: Observable logging for debugging
    window.debug?.info('Main', 'returnToStoredSize global function exported successfully');
}

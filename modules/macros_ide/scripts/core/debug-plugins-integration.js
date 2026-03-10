/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129: Debug Plugins Integration
 *
 * @fileoverview Integration layer for debug plugins with MacrosPluginController
 * @description Provides initialization and lifecycle management for all 4 debug plugins,
 * connecting them to AnalysisCoordinator, FeatureFlags, and the main UI.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md
 * - Main Controller: modules/macros_ide/scripts/main.js
 *
 * Integration Points:
 * - MacrosPluginController.initialize() - Calls initializeDebugPlugins()
 * - AnalysisCoordinator - Centralized analysis coordinator
 * - FeatureFlags - Runtime enable/disable
 * - Monaco Editor - For decorations and markers
 *
 * @module DebugPluginsIntegration
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129
 * @history
 *  - 2025-11-05: Created - TASK-129 Integration layer
 */

/**
 * Debug Plugins Integration Manager
 *
 * @class DebugPluginsIntegration
 * @description Manages initialization and lifecycle of all debug plugins.
 *
 * Plugins Managed:
 * 1. Code Coverage Highlighting
 * 2. API Usage Inspector
 * 3. Performance Estimation
 * 4. Best Practices Linter
 *
 * Responsibilities:
 * - Initialize AnalysisCoordinator
 * - Register debug feature flags
 * - Create plugin instances
 * - Create and mount panel instances
 * - Wire panels to plugins
 * - Export global functions for UI
 *
 * @example
 * // In MacrosPluginController.initialize():
 * const integration = new DebugPluginsIntegration(this.#pluginState, this.#monacoEditorManager);
 * await integration.initialize();
 * this.#debugPluginsIntegration = integration;
 */
class DebugPluginsIntegration {
    /**
     * Plugin state reference
     * @private
     * @type {PluginState}
     */
    #pluginState;

    /**
     * Monaco editor manager reference
     * @private
     * @type {MonacoEditorManager}
     */
    #monacoEditorManager;

    /**
     * Analysis coordinator instance
     * @private
     * @type {AnalysisCoordinator|null}
     */
    #coordinator = null;

    /**
     * Feature flags instance
     * @private
     * @type {FeatureFlags|null}
     */
    #featureFlags = null;

    /**
     * Debug plugins map
     * @private
     * @type {Map<string, PluginBase>}
     */
    #plugins = new Map();

    /**
     * Debug panels map
     * @private
     * @type {Map<string, PanelBase>}
     */
    #panels = new Map();

    /**
     * Settings panel instance
     * @private
     * @type {DebugSettingsPanel|null}
     */
    #settingsPanel = null;

    /**
     * Initialization state
     * @private
     * @type {boolean}
     */
    #initialized = false;
    /** @private */
    __refreshSub = null;

    /**
     * Creates a new DebugPluginsIntegration instance
     * @param {PluginState} pluginState - Plugin state manager
     * @param {MonacoEditorManager} monacoEditorManager - Monaco editor manager
     */
    constructor(pluginState, monacoEditorManager) {
        this.#pluginState = pluginState;
        this.#monacoEditorManager = monacoEditorManager;
        window.debug?.debug('DebugPluginsIntegration', 'Instance created');
    }

    /**
     * Initialize debug plugins system
     * @async
     * @returns {Promise<void>}
     */
    async initialize() {
        if (this.#initialized) {
            window.debug?.warn('DebugPluginsIntegration', 'Already initialized');
            return;
        }

        try {
            try {
                if (window.LogService && typeof window.LogService.logDebug === 'function') {
                    window.LogService.logDebug('DebugPluginsIntegration', 'Starting initialization');
                } else {
                    console.log('[DEBUG-INTEGRATION] 🚀 Starting initialization...');
                }
            } catch (_) {}

            // Step 1: Initialize AnalysisCoordinator
            try { console.log('[DEBUG-INTEGRATION] Step 1: Initialize AnalysisCoordinator'); } catch (_) {}
            await this.#initializeCoordinator();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 1 complete'); } catch (_) {}

            // Step 2: Initialize FeatureFlags
            try { console.log('[DEBUG-INTEGRATION] Step 2: Initialize FeatureFlags'); } catch (_) {}
            this.#initializeFeatureFlags();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 2 complete'); } catch (_) {}

            // Step 3: Register debug feature flags
            try { console.log('[DEBUG-INTEGRATION] Step 3: Register debug feature flags'); } catch (_) {}
            this.#registerFeatureFlags();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 3 complete'); } catch (_) {}

            // Step 3.1: Apply URL/localStorage auto-enables for dev
            try { console.log('[DEBUG-INTEGRATION] Step 3.1: Apply URL/dev auto-enables'); } catch (_) {}
            this.#applyDevAutoEnables();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 3.1 complete'); } catch (_) {}

            // Step 4: Create plugin instances
            try { console.log('[DEBUG-INTEGRATION] Step 4: Create plugin instances'); } catch (_) {}
            this.#createPlugins();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 4 complete'); } catch (_) {}

            // Step 5: Initialize plugins
            try { console.log('[DEBUG-INTEGRATION] Step 5: Initialize plugins'); } catch (_) {}
            await this.#initializePlugins();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 5 complete'); } catch (_) {}

            // Step 6: Create and mount panels
            try { console.log('[DEBUG-INTEGRATION] Step 6: Create and mount panels'); } catch (_) {}
            this.#createPanels();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 6 complete'); } catch (_) {}

            // Step 7: Wire panels to plugins
            try { console.log('[DEBUG-INTEGRATION] Step 7: Wire panels to plugins'); } catch (_) {}
            this.#wirePanelsToPlugins();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 7 complete'); } catch (_) {}

            // Step 8: Create settings panel
            try { console.log('[DEBUG-INTEGRATION] Step 8: Create settings panel'); } catch (_) {}
            this.#createSettingsPanel();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 8 complete'); } catch (_) {}

            // Step 9: Export global functions
            try { console.log('[DEBUG-INTEGRATION] Step 9: Export global functions'); } catch (_) {}
            this.#exportGlobalFunctions();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 9 complete - window.showDebugSettings:', typeof window.showDebugSettings); } catch (_) {}

            // Step 10: Register editor with coordinator
            try { console.log('[DEBUG-INTEGRATION] Step 10: Register editor with coordinator'); } catch (_) {}
            this.#registerEditor();
            try { console.log('[DEBUG-INTEGRATION] ✅ Step 10 complete'); } catch (_) {}

            // Ensure all debug plugins start disabled after plugin load
            try { this.disableAllDebugPlugins(); } catch (_) {}

            this.#initialized = true;
            try {
                if (window.LogService && typeof window.LogService.logInfo === 'function') {
                    window.LogService.logInfo('DebugPluginsIntegration', 'Initialization complete');
                } else {
                    console.log('[DEBUG-INTEGRATION] 🎉 Initialization complete - all 10 steps succeeded');
                    window.debug?.info('DebugPluginsIntegration', 'Initialization complete');
                }
            } catch (_) {}

            // Nudge right activity bar to re-render so the Debug button appears
            try { window.__RightActivityBar_runInit?.('debug-integration'); } catch (_) {}

        } catch (error) {
            try {
                if (window.LogService && typeof window.LogService.logError === 'function') {
                    window.LogService.logError('DebugPluginsIntegration', 'Initialization failed', error);
                } else {
                    console.error('[DEBUG-INTEGRATION] ❌ Initialization failed at step:', error);
                }
                window.debug?.error('DebugPluginsIntegration', 'Initialization failed:', error);
            } catch (_) {}
            throw error;
        }
    }

    /**
     * Initialize AnalysisCoordinator
     * @private
     * @async
     * @returns {Promise<void>}
     */
    async #initializeCoordinator() {
        if (typeof AnalysisCoordinator === 'undefined') {
            throw new Error('AnalysisCoordinator class not loaded');
        }

        // Get or create event bus
        const eventBus = window.__MacrosEventBus || window.eventBus;
        if (!eventBus) {
            throw new Error('Event bus not available (window.__MacrosEventBus or window.eventBus)');
        }

        // Get feature flag service
        const featureFlagService = window.featureFlagService;

        this.#coordinator = new AnalysisCoordinator({
            eventBus,
            featureFlagService,
            flagName: 'TASK_129_ANALYSIS_COORDINATOR_ENABLED'
        });

        window.debug?.info('DebugPluginsIntegration', 'AnalysisCoordinator created');
    }

    /**
     * Initialize FeatureFlags
     * @private
     * @returns {void}
     */
    #initializeFeatureFlags() {
        // Use existing feature flag service if available
        if (window.featureFlagService) {
            this.#featureFlags = window.featureFlagService;
            window.debug?.info('DebugPluginsIntegration', 'Using existing FeatureFlagService');
        } else {
            throw new Error('FeatureFlagService not available (window.featureFlagService)');
        }
    }

    /**
     * Register debug feature flags
     * @private
     * @returns {void}
     */
    #registerFeatureFlags() {
        const flags = [
            {
                name: 'TASK_129_ANALYSIS_COORDINATOR_ENABLED',
                description: 'Enable centralized analysis coordinator for debug plugins',
                type: 'boolean',
                defaultValue: true,
                rolloutPercentage: 100,
                environments: { development: true, staging: true, production: true },
                metadata: { task: 'TASK-129', owner: 'MacrosIDE', createdAt: new Date().toISOString() }
            },
            {
                name: 'code-coverage-highlighting',
                description: 'Enable Code Coverage Highlighting plugin',
                type: 'boolean',
                defaultValue: true,
                rolloutPercentage: 100,
                environments: { development: true, staging: true, production: true },
                metadata: { task: 'TASK-129-P1', plugin: true }
            },
            {
                name: 'api-usage-inspector',
                description: 'Enable API Usage Inspector plugin',
                type: 'boolean',
                defaultValue: true,
                rolloutPercentage: 100,
                environments: { development: true, staging: true, production: true },
                metadata: { task: 'TASK-129-P2', plugin: true }
            },
            {
                name: 'performance-estimation',
                description: 'Enable Performance Estimation plugin',
                type: 'boolean',
                defaultValue: true,
                rolloutPercentage: 100,
                environments: { development: true, staging: true, production: true },
                metadata: { task: 'TASK-129-P3', plugin: true }
            },
            {
                name: 'best-practices-linter',
                description: 'Enable Best Practices Linter plugin',
                type: 'boolean',
                defaultValue: true,
                rolloutPercentage: 100,
                environments: { development: true, staging: true, production: true },
                metadata: { task: 'TASK-129-P4', plugin: true }
            },
            {
                name: 'code-graph-visualization',
                description: 'Enable Code Graph Visualization plugin',
                type: 'boolean',
                defaultValue: true,
                rolloutPercentage: 100,
                environments: { development: true, staging: true, production: true },
                metadata: { task: 'TASK-129-PHASE-C', plugin: true }
            }
        ];

        flags.forEach(flag => {
            if (!this.#featureFlags.isRegistered?.(flag.name)) {
                this.#featureFlags.registerFlag(flag);
                window.debug?.debug('DebugPluginsIntegration', `Registered flag: ${flag.name}`);
            }
            // Special logging for code-graph-visualization
            if (flag.name === 'code-graph-visualization') {
                try {
                    if (window.LogService && typeof window.LogService.logDebug === 'function') {
                        window.LogService.logDebug('DebugPluginsIntegration', 'code-graph-visualization flag registered', flag);
                    } else {
                        console.log('[DEBUG-INTEGRATION] code-graph-visualization flag registered:', flag);
                    }
                } catch (_) {}
            }
        });
    }

    /**
     * Apply developer-friendly auto-enable switches via URL/localStorage
     * ?debug-plugins=true → enable master + all plugins
     * ?debug-coverage=true etc. for per-plugin toggles
     * localStorage.debug_plugins_autostart === 'true' → same as debug-plugins=true
     * @private
     */
    #applyDevAutoEnables() {
        const ff = this.#featureFlags;
        const params = (() => {
            try { return new URLSearchParams(window.location?.search || ''); } catch (_) { return new URLSearchParams(''); }
        })();
        const lsAuto = (() => { try { return localStorage.getItem('debug_plugins_autostart') === 'true'; } catch (_) { return false; } })();

        const on = (name) => { try { ff.setEnabled(name, true); } catch (_) {} };

        const all = params.get('debug-plugins');
        if ((all && all !== 'false') || lsAuto) {
            on('TASK_129_ANALYSIS_COORDINATOR_ENABLED');
            on('code-coverage-highlighting');
            on('api-usage-inspector');
            on('performance-estimation');
            on('best-practices-linter');
        }

        if (params.get('debug-coverage') === 'true') on('code-coverage-highlighting');
        if (params.get('debug-api-usage') === 'true') on('api-usage-inspector');
        if (params.get('debug-performance') === 'true') on('performance-estimation');
        if (params.get('debug-linter') === 'true') on('best-practices-linter');
    }

    /**
     * Create plugin instances
     * @private
     * @returns {void}
     */
    #createPlugins() {
        const pluginClasses = [
            { id: 'code-coverage-highlighting', Class: window.CodeCoveragePlugin },
            { id: 'api-usage-inspector', Class: window.APIUsageInspectorPlugin },
            { id: 'performance-estimation', Class: window.PerformanceEstimationPlugin },
            { id: 'best-practices-linter', Class: window.BestPracticesLinterPlugin },
            { id: 'code-graph-visualization', Class: window.CodeGraphVisualizationPlugin }
        ];

        pluginClasses.forEach(({ id, Class }) => {
            if (!Class) {
                window.debug?.error('DebugPluginsIntegration', `Plugin class not found: ${id}`);
                console.error(`[DEBUG-INTEGRATION] ❌ Plugin class not found: ${id}`);
                return;
            }

            const plugin = new Class(this.#coordinator, this.#featureFlags);
            this.#plugins.set(id, plugin);
            window.debug?.debug('DebugPluginsIntegration', `Created plugin: ${id}`);

            // TASK-129-PHASE-C-3.2-FIX: Register plugin with coordinator
            // Note: Plugins already subscribe to EventBus via PluginBase, but coordinator
            // also maintains its own plugin registry for direct notification
            const descriptor = {
                name: plugin.getName(),
                onAnalysis: (payload) => {
                    // PluginBase.#handleAnalysis already handles feature flag checks
                    // Call onAnalysis directly to avoid duplicate filtering
                    if (plugin.isEnabled()) {
                        plugin.onAnalysis(payload);
                    }
                },
                onError: (payload) => plugin.onError?.(payload),
                dispose: () => plugin.dispose()
            };
            this.#coordinator.registerPlugin(descriptor);
            window.debug?.info('DebugPluginsIntegration', `Registered plugin with coordinator: ${id}`);

            // Special logging for code-graph-visualization
            if (id === 'code-graph-visualization') {
                try {
                    if (window.LogService && typeof window.LogService.logDebug === 'function') {
                        window.LogService.logDebug('DebugPluginsIntegration', 'code-graph-visualization plugin created', { pluginId: id });
                    } else {
                        console.log('[DEBUG-INTEGRATION] code-graph-visualization plugin created ✅:', plugin);
                    }
                } catch (_) {}
            }
        });
    }

    /**
     * Initialize all plugins
     * @private
     * @async
     * @returns {Promise<void>}
     */
    async #initializePlugins() {
        const initPromises = Array.from(this.#plugins.values()).map(plugin => plugin.initialize());
        await Promise.all(initPromises);
        window.debug?.info('DebugPluginsIntegration', `Initialized ${this.#plugins.size} plugins`);
    }

    /**
     * Create panel instances
     * @private
     * @returns {void}
     */
    #createPanels() {
        const panelClasses = [
            { id: 'code-coverage-highlighting', Class: window.CodeCoveragePanel },
            { id: 'api-usage-inspector', Class: window.APIUsageInspectorPanel },
            { id: 'performance-estimation', Class: window.PerformanceEstimationPanel },
            { id: 'best-practices-linter', Class: window.BestPracticesLinterPanel },
            { id: 'code-graph-visualization', Class: window.CodeGraphVisualizationPanel }
        ];

        panelClasses.forEach(({ id, Class }) => {
            if (!Class) {
                window.debug?.error('DebugPluginsIntegration', `Panel class not found: ${id}`);
                return;
            }

            const panel = new Class();
            this.#panels.set(id, panel);
            window.debug?.debug('DebugPluginsIntegration', `Created panel: ${id}`);
        });
    }

    /**
     * Wire panels to plugins
     * @private
     * @returns {void}
     */
    #wirePanelsToPlugins() {
        this.#plugins.forEach((plugin, id) => {
            const panel = this.#panels.get(id);
            if (panel && typeof plugin.setPanel === 'function') {
                plugin.setPanel(panel);
                window.debug?.debug('DebugPluginsIntegration', `Wired panel to plugin: ${id}`);
            }
        });
    }

    /**
     * Create settings panel
     * @private
     * @returns {void}
     */
    #createSettingsPanel() {
        // Configuration UI has moved to Plugin Settings → Debug tab.
        // Keep a null panel to avoid rendering anything inside Debug Insights.
        this.#settingsPanel = null;
        window.debug?.info('DebugPluginsIntegration', 'Settings UI moved to Plugin Settings → Debug tab');
    }

    /**
     * Ensure Debug Insights stylesheet is present
     * @private
     * @returns {void}
     */
    #ensureInsightsStyles() {
        if (typeof document === 'undefined') return;
        const styleId = 'debug-insights-styles';
        if (document.getElementById(styleId)) return;

        try {
            const link = document.createElement('link');
            link.id = styleId;
            link.rel = 'stylesheet';
            link.href = 'modules/macros_ide/resources/css/debug-insights.css';
            document.head?.appendChild?.(link);
        } catch (_) {}
    }

    /**
     * Public: Mount Debug Insights (tabbed UI) into any container
     * @public
     * @param {HTMLElement} container
     */
    mountInsightsInto(container) {
        // Create tabs scaffold only once
        if (container.querySelector('[data-debug-panels-root]')) {
            return;
        }

        // Debug Insights styles are lazy-loaded to avoid pulling CSS into normal sessions.
        this.#ensureInsightsStyles();

        // Build DOM (reports only)
        const root = document.createElement('div');
        root.setAttribute('data-debug-panels-root', '');
        root.innerHTML = `
          <div class="debug-panels">
            <div class="debug-report-cta" data-report-cta style="display:none"></div>
            <div class="debug-panels-tabs" role="tablist">
              <button type="button" data-tab="coverage" aria-selected="true">Coverage</button>
              <button type="button" data-tab="api">API Usage</button>
              <button type="button" data-tab="perf">Performance</button>
              <button type="button" data-tab="linter">Linter</button>
              <button type="button" data-tab="graph">Code Graph</button>
            </div>
            <div class="debug-panels-content">
              <div class="debug-panel-view" data-view="coverage"></div>
              <div class="debug-panel-view" data-view="api"></div>
              <div class="debug-panel-view" data-view="perf"></div>
              <div class="debug-panel-view" data-view="linter"></div>
              <div class="debug-panel-view" data-view="graph"></div>
            </div>
            <div class="debug-report-footer" data-report-footer></div>
          </div>
        `;
        container.appendChild(root);

        const views = {
            coverage: root.querySelector('[data-view="coverage"]'),
            api: root.querySelector('[data-view="api"]'),
            perf: root.querySelector('[data-view="perf"]'),
            linter: root.querySelector('[data-view="linter"]'),
            graph: root.querySelector('[data-view="graph"]')
        };

        const panels = {
            coverage: this.#panels.get('code-coverage-highlighting'),
            api: this.#panels.get('api-usage-inspector'),
            perf: this.#panels.get('performance-estimation'),
            linter: this.#panels.get('best-practices-linter')
        };

        Object.entries(panels).forEach(([key, panel]) => {
            try { panel?.mount?.(views[key]); } catch (_) {}
        });

        const tabs = Array.from(root.querySelectorAll('.debug-panels-tabs button'));
        const VERBOSE = !!(typeof window !== 'undefined' && (window.__DEBUG_INSIGHTS_VERBOSE || (typeof localStorage !== 'undefined' && localStorage.getItem('debug_insights_verbose') === 'true')));

        const mountCodeGraph = () => {
            try {
                const registry = window.ModuleRegistry;
                if (!registry || typeof registry.ensureDescriptorLoaded !== 'function') return;

                registry.ensureDescriptorLoaded('code-graph')
                    .then(() => registry.loadModule?.('code-graph'))
                    .then(() => {
                        // Always re-mount fresh instance so it refreshes each time opened
                        try { this.__codeGraphView?.unmount?.() } catch (_) {}
                        const cgView = window.ModuleViews?.['code-graph-pane'];
                        if (cgView && typeof cgView.mount === 'function') {
                            this.__codeGraphView = cgView;
                            // Pass host: 'debug-insights' to enable embedded UI (no Analyze/Clear buttons)
                            cgView.mount(views.graph, { pluginState: window.pluginState, host: 'debug-insights' });
                        }
                        // Nudge analysis (other panels) and explicitly click the view's Analyze button
                        try { this.#coordinator?.analyseNow?.() } catch (_) {}
                        try { this.__codeGraphView?.analyzeNow?.() } catch (_) {}
                    })
                    .catch((e) => console.warn('[DebugInsights] code-graph load failed', e));
            } catch (_) {}
        };

        const switchTo = (key) => {
            const next = (key && views[key]) ? key : 'coverage';

            tabs.forEach(btn => btn.classList.toggle('active', btn.dataset.tab === next));
            tabs.forEach(btn => btn.setAttribute('aria-selected', btn.dataset.tab === next ? 'true' : 'false'));

            Object.entries(views).forEach(([k, el]) => {
                const isActive = k === next;
                el.classList.toggle('active', isActive);
                try {
                    const panel = panels[k] || null;
                    if (panel) { if (isActive) panel.show?.(); else panel.hide?.(); }

                    // Handle Code Graph embed lifecycle
                    if (k === 'graph' && !isActive) {
                        try { this.__codeGraphView?.unmount?.() } catch (_) {}
                        this.__codeGraphView = null;
                        el.innerHTML = '';
                    }
                } catch (_) {}
            });

            try { localStorage.setItem('debug_insights_active_tab', next); } catch (_) {}
            if (VERBOSE) console.log('[DebugInsights] switch report tab', { tab: next });
            try { window.DebugStore?.setUI?.({ reportTab: next }) } catch (_) {}

            if (next === 'graph') {
                mountCodeGraph();
            }
        };

        tabs.forEach(btn => btn.addEventListener('click', () => switchTo(btn.dataset.tab)));

        // Default to saved tab or Coverage (only if the button exists)
        let initial = 'coverage';
        try {
            const saved = localStorage.getItem('debug_insights_active_tab');
            if (saved && views[saved] && tabs.some(btn => btn.dataset.tab === saved)) initial = saved;
        } catch (_) {}
        switchTo(initial);
        try { window.DebugStore?.setUI?.({ reportTab: initial }) } catch (_) {}

        // Ensure reports have data at mount and kick off an initial analysis
        try { this.#ensureReportsReady(); } catch (_) {}
        try { this.#coordinator?.analyseNow?.() } catch (_) {}

        // CTA banner + footer health bound to DebugStore
        try {
            const ctaHost = root.querySelector('[data-report-cta]')
            const footerHost = root.querySelector('[data-report-footer]')
            const render = (snap) => {
                if (!snap) return
                const anyOn = !!(snap.plugins.coverage || snap.plugins.api || snap.plugins.perf || snap.plugins.linter)
                if (!anyOn) {
                    ctaHost.style.display = 'block'
                    ctaHost.innerHTML = `
                      <div class="cta-title">Plugins are disabled</div>
                      <div>Enable all plugins to populate reports.</div>
                      <div class="cta-actions">
                        <button type="button" data-cta="enable-all">Enable all + Run</button>
                      </div>`
                    const btn = ctaHost.querySelector('[data-cta="enable-all"]')
                    btn?.addEventListener('click', () => {
                        const ff = this.#featureFlags
                        ;['code-coverage-highlighting','api-usage-inspector','performance-estimation','best-practices-linter'].forEach(id => { try { ff?.setEnabled(id, true) } catch (_) {} })
                        try { window.DebugStore?.refreshPlugins?.() } catch (_) {}
                        try { this.#coordinator?.analyseNow?.() } catch (_) {}
                    })
                } else if (snap.parsePath === 'fallback') {
                    ctaHost.style.display = 'block'
                    ctaHost.innerHTML = `
                      <div class="cta-title">Using fallback parser</div>
                      <div>Enable Code Graph bundle for full accuracy.</div>
                      <div class="cta-actions">
                        <button type="button" data-cta="open-graph">Open Code Graph</button>
                      </div>`
                    const btnOpen = ctaHost.querySelector('[data-cta="open-graph"]')
                    btnOpen?.addEventListener('click', () => {
                        try { window.__RightActivityBar_runInit?.('debug-cta') } catch (_) {}
                        try { localStorage.setItem('right_pane_current','code-graph'); localStorage.setItem('right_pane_open','true') } catch(_) {}
                        try { window.__RightActivityBar_runInit?.('activate-code-graph') } catch (_) {}
                    })
                } else {
                    ctaHost.style.display = 'none'
                    ctaHost.innerHTML = ''
                }

                const apiCount = Array.isArray(snap.analysis?.apiCalls) ? snap.analysis.apiCalls.length : 0
                footerHost.textContent = `apiCalls: ${apiCount} • parser: ${snap.parsePath} • last run: ${Math.round(snap.durationMs)} ms`
            }
            // Track subscription so we can dispose in integration.dispose()
            const unsub = window.DebugStore?.subscribe?.(render)
            this.__ctaUnsub = unsub
            try { render(window.DebugStore?.getSnapshot?.()) } catch (_) {}
            // best-effort cleanup if container removed
            const mo = new MutationObserver(() => {
                if (!document.body.contains(root)) { try { unsub && unsub() } catch(_) {} mo.disconnect() }
            })
            mo.observe(document.body, { childList: true, subtree: true })
        } catch (_) {}
    }

    /**
     * Ensure Reports view has data by enabling plugins when nothing is configured.
     * Does a minimal "enable all" only if no prior settings exist.
     * @private
     */
    #ensureReportsReady() {
        const ff = this.#featureFlags;
        if (!ff) return;
        const pluginIds = [
            'code-coverage-highlighting',
            'api-usage-inspector',
            'performance-estimation',
            'best-practices-linter'
        ];
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem('macros_debug_settings') || 'null'); } catch (_) { saved = null; }
        const hasAny = saved && Object.keys(saved).some(k => pluginIds.includes(k));
        if (!hasAny) {
            // First run or no settings present → enable all for meaningful defaults
            pluginIds.forEach(id => {
                try { ff.setEnabled?.(id, true); } catch (_) {}
            });
            // Persist defaults to avoid flipping again
            try {
                const snapshot = {};
                pluginIds.forEach(id => snapshot[id] = true);
                localStorage.setItem('macros_debug_settings', JSON.stringify(snapshot));
            } catch (_) {}
        }
        // Trigger a run so panels populate
        try { this.#coordinator?.analyseNow?.() } catch (_) {}
    }

    /**
     * Export global functions for UI access
     * @private
     * @returns {void}
     */
    #exportGlobalFunctions() {
        // Export debug plugins integration
        window.debugPluginsIntegration = this;
        console.log('[DEBUG-INTEGRATION] Exported window.debugPluginsIntegration:', !!window.debugPluginsIntegration);

        // Export function to show/hide settings panel
        const showDebugSettingsFunc = () => {
            // Redirect to Plugin Settings dialog → Debug tab
            try {
                if (typeof window.openSettings === 'function') {
                    window.openSettings();
                    // Switch to Debug tab after a short tick to ensure DOM is ready
                    setTimeout(() => { try { window.switchSettingsTab && window.switchSettingsTab('debug') } catch (_) {} }, 0);
                    return;
                }
            } catch (_) {}
            console.warn('[DEBUG-INTEGRATION] Settings UI is available in Plugin Settings → Debug tab');
        };

        // Export function to explicitly hide settings panel
        const hideDebugSettingsFunc = () => {
            const container = document.getElementById('debug-settings-container');
            if (container) {
                container.style.display = 'none';
                window.debug?.info('DebugPluginsIntegration', 'Settings panel hidden');
            }
        };

        // Export to window using Object.defineProperty (guard re-definition)
        try {
            if (!Object.getOwnPropertyDescriptor(window, 'showDebugSettings')) {
                Object.defineProperty(window, 'showDebugSettings', {
                    value: showDebugSettingsFunc,
                    writable: true,
                    configurable: false,
                    enumerable: true
                });
            } else if (typeof window.showDebugSettings !== 'function') {
                try { window.showDebugSettings = showDebugSettingsFunc } catch (_) {}
            }
        } catch (e) { console.warn('[DEBUG-INTEGRATION] showDebugSettings export failed:', e?.message || e) }

        try {
            if (!Object.getOwnPropertyDescriptor(window, 'hideDebugSettings')) {
                Object.defineProperty(window, 'hideDebugSettings', {
                    value: hideDebugSettingsFunc,
                    writable: true,
                    configurable: false,
                    enumerable: true
                });
            } else if (typeof window.hideDebugSettings !== 'function') {
                try { window.hideDebugSettings = hideDebugSettingsFunc } catch (_) {}
            }
        } catch (e) { console.warn('[DEBUG-INTEGRATION] hideDebugSettings export failed:', e?.message || e) }

        // NOTE: floating debug launcher removed by request

        // Convenience: manual analysis trigger (guard re-definition)
        try {
            const desc = Object.getOwnPropertyDescriptor(window, 'runDebugAnalysisNow');
            if (!desc) {
                Object.defineProperty(window, 'runDebugAnalysisNow', {
                    value: () => {
                        try {
                            const c = window.debugPluginsIntegration?.getCoordinator?.();
                            c?.analyseNow?.();
                        } catch (e) {
                            window.debug?.error?.('DebugPluginsIntegration', 'runDebugAnalysisNow() failed', e?.message || e);
                        }
                    },
                    writable: false,
                    configurable: false,
                    enumerable: true
                });
            } else if (typeof window.runDebugAnalysisNow !== 'function') {
                // Avoid throwing if non-configurable; attempt a safe assignment
                try { window.runDebugAnalysisNow = () => { try { window.debugPluginsIntegration?.getCoordinator?.()?.analyseNow?.() } catch (_) {} } } catch (_) {}
            }
        } catch (e) {
            console.warn('[DEBUG-INTEGRATION] Could not export runDebugAnalysisNow:', e?.message || e)
        }

        window.debug?.info('DebugPluginsIntegration', 'Global functions exported');
    }

    // NOTE: floating debug FAB removed; retained code deleted for clarity

    /**
     * Register Monaco editor with coordinator
     * @private
     * @returns {void}
     */
    #registerEditor() {
        if (!window.editor) {
            window.debug?.warn('DebugPluginsIntegration', 'Monaco editor not available (window.editor)');
            return;
        }

        try {
            // Try multiple paths to obtain raw Monaco editor (Trinity OPTION 2)
            const candidates = [];
            try { candidates.push(window.editor.getEditor?.()) } catch (_) {}
            try { if (window.editor._editor) candidates.push(window.editor._editor) } catch (_) {}
            try { if (window.editor.editor) candidates.push(window.editor.editor) } catch (_) {}
            try { candidates.push(window.editor) } catch (_) {}
            try { if (window.monacoEditor) candidates.push(window.monacoEditor) } catch (_) {}

            let picked = null;
            for (const c of candidates) {
                if (c && typeof c.getModel === 'function' && typeof c.onDidChangeModelContent === 'function') { picked = c; break; }
                if (c && typeof c.getModel === 'function' && typeof c.onDidChangeContent === 'function') { picked = c; break; }
            }

            if (!picked) {
                window.debug?.error('DebugPluginsIntegration', 'Raw Monaco instance not found via multipath', {
                    tried: candidates.map(c => ({ hasGetModel: !!c?.getModel, hasOnChange: !!(c?.onDidChangeModelContent || c?.onDidChangeContent) }))
                });
                return;
            }

            // Verification guard (Trinity OPTION 1)
            const hasModel = typeof picked.getModel === 'function';
            const changeCb = picked.onDidChangeModelContent || picked.onDidChangeContent;
            const hasChange = typeof changeCb === 'function';
            if (!hasModel || !hasChange) {
                window.debug?.error('DebugPluginsIntegration', 'Verified instance missing expected Monaco methods', { hasModel, hasChange });
                return;
            }

            window.debug?.info('DebugPluginsIntegration', '[REGISTER-DEBUG] Verified raw Monaco instance', {
                hasGetModel: typeof picked.getModel,
                hasOnDidChangeModelContent: typeof picked.onDidChangeModelContent,
                hasOnDidChangeContent: typeof picked.onDidChangeContent
            });

            const descriptor = this.#coordinator.registerEditor(picked);
            window.debug?.info('DebugPluginsIntegration', '[REGISTER-DEBUG] registerEditor returned', {
                descriptorType: typeof descriptor
            });

            this.#coordinator.markEditorActive(picked);
            window.debug?.info('DebugPluginsIntegration', '[REGISTER-DEBUG] markEditorActive completed');

            // Verify registration worked
            const tabManager = this.#coordinator._tabManager;
            if (tabManager) {
                const models = tabManager._models;
                window.debug?.info('DebugPluginsIntegration', '[REGISTER-DEBUG] MonacoTabManager state', {
                    modelsSize: models?.size,
                    activeModelUri: tabManager._activeModelUri
                });
            }

            window.debug?.info('DebugPluginsIntegration', 'Monaco editor registered with coordinator');
        } catch (error) {
            window.debug?.error('DebugPluginsIntegration', 'Failed to register editor:', error);
        }
    }

    /**
     * Get plugin by ID
     * @public
     * @param {string} pluginId - Plugin identifier
     * @returns {PluginBase|null} Plugin instance
     */
    getPlugin(pluginId) {
        return this.#plugins.get(pluginId) || null;
    }

    /**
     * Get panel by ID
     * @public
     * @param {string} panelId - Panel identifier
     * @returns {PanelBase|null} Panel instance
     */
    getPanel(panelId) {
        return this.#panels.get(panelId) || null;
    }

    /**
     * Get coordinator
     * @public
     * @returns {AnalysisCoordinator|null} Coordinator instance
     */
    getCoordinator() {
        return this.#coordinator;
    }

    /**
     * Get settings panel
     * @public
     * @returns {DebugSettingsPanel|null} Settings panel instance
     */
    getSettingsPanel() {
        return this.#settingsPanel;
    }

    /**
     * Check if initialized
     * @public
     * @returns {boolean} True if initialized
     */
    isInitialized() {
        return this.#initialized;
    }

    /**
     * Dispose all plugins and cleanup
     * @public
     * @returns {void}
     */
    dispose() {
        // Dispose coordinator
        if (this.#coordinator) {
            this.#coordinator.dispose();
        }

        // Unmount embedded Code Graph view if present
        try { this.__codeGraphView?.unmount?.() } catch (_) {}
        this.__codeGraphView = null;

        // Unsubscribe UI refresh listener
        try { this.__refreshSub?.unsubscribe?.() } catch (_) {}
        // Unsubscribe CTA/footer binding to DebugStore if present
        try { this.__ctaUnsub && this.__ctaUnsub() } catch (_) {}
        this.__ctaUnsub = null

        // Dispose plugins
        this.#plugins.forEach(plugin => {
            if (typeof plugin.destroy === 'function') {
                plugin.destroy();
            }
        });

        // Unmount panels
        this.#panels.forEach(panel => {
            if (typeof panel.unmount === 'function') {
                panel.unmount();
            }
        });

        // Unmount settings panel
        if (this.#settingsPanel && typeof this.#settingsPanel.unmount === 'function') {
            this.#settingsPanel.unmount();
        }

        this.#plugins.clear();
        this.#panels.clear();
        this.#initialized = false;

        window.debug?.info('DebugPluginsIntegration', 'Disposed');
    }

    /**
     * Public: Disable all debug plugins (do not persist settings)
     */
    disableAllDebugPlugins() {
        const ff = this.#featureFlags; if (!ff) return;
        // Disable the coordinator too so we don't keep parsing on every keystroke
        // when the Debug Insights pane is closed (performance + stability).
        try { ff.setEnabled?.('TASK_129_ANALYSIS_COORDINATOR_ENABLED', false) } catch (_) {}
        ['code-coverage-highlighting','api-usage-inspector','performance-estimation','best-practices-linter','code-graph-visualization']
          .forEach(id => { try { ff.setEnabled?.(id, false) } catch (_) {} })
    }

    /**
     * Public: Apply saved settings (localStorage) when Debug Insights opens
     * Does not overwrite saved values; applies them to FeatureFlags.
     */
    applySavedSettings() {
        const ff = this.#featureFlags; if (!ff) return;
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem('macros_debug_settings') || 'null'); } catch (_) { saved = null; }
        const ids = ['code-coverage-highlighting','api-usage-inspector','performance-estimation','best-practices-linter','code-graph-visualization'];
        if (!saved) {
            // No saved snapshot; keep all disabled
            this.disableAllDebugPlugins();
            return;
        }
        const anyEnabled = ids.some(id => !!saved[id])
        try { ff.setEnabled?.('TASK_129_ANALYSIS_COORDINATOR_ENABLED', anyEnabled) } catch (_) {}
        if (!anyEnabled) {
            this.disableAllDebugPlugins()
            return
        }
        ids.forEach(id => {
            try { ff.setEnabled?.(id, !!saved[id]) } catch (_) {}
        });
        try { this.#coordinator?.analyseNow?.() } catch (_) {}
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.DebugPluginsIntegration = DebugPluginsIntegration;
    // Expose helpers for right-activity-bar integration
    try {
        Object.defineProperty(window, 'applyDebugInsightsSavedSettings', {
            value: function() { try { window.debugPluginsIntegration?.applySavedSettings?.() } catch(_) {} },
            configurable: true
        });
        Object.defineProperty(window, 'disableAllDebugPlugins', {
            value: function() { try { window.debugPluginsIntegration?.disableAllDebugPlugins?.() } catch(_) {} },
            configurable: true
        });
    } catch (_) {}
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] DebugPluginsIntegration class loaded successfully`);
    console.log(`[${timestamp}] window.DebugPluginsIntegration:`, typeof window.DebugPluginsIntegration);
} else {
    console.error('Window object not available for DebugPluginsIntegration');
}

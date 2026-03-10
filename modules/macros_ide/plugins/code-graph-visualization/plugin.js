/**
 * ADR References:
 * - ADR-037-code-graph-plugin
 * - ADR-042-code-graph-analyzer-integration
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129-PHASE-C: Code Graph Visualization Plugin
 *
 * @fileoverview Debug plugin visualizing code dependencies and API call graphs
 * @description Uses onlyoffice-dependency-viz bundle to parse code and generate
 * interactive dependency graphs with D3 + dagre-d3 layouts.
 *
 * Architecture References:
 * - Bundle: modules/macros_ide/plugins/code-graph/lib/onlyoffice-dependency-viz.bundle.js
 * - Base Class: modules/macros_ide/scripts/core/plugin-base.js
 * - Panel: modules/macros_ide/plugins/code-graph-visualization/panel.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PluginBase: Base class for lifecycle and event handling
 * - AnalysisCoordinator: For analysis data
 * - window.OnlyOfficeDependencyViz: Bundle-provided parser and visualizer
 *
 * @module CodeGraphVisualizationPlugin
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-PHASE-C
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-06: Created - TASK-129-PHASE-C: Phase 2 Code Graph Integration
 */

/**
 * Code Graph Visualization Plugin
 *
 * @class CodeGraphVisualizationPlugin
 * @extends PluginBase
 * @description Parses macro code to extract API calls and generates interactive dependency graphs.
 *
 * Features:
 * - Parses JavaScript code using @babel/parser
 * - Extracts API calls and variable dependencies
 * - Generates directed graph with dagre-d3 layout
 * - Interactive D3 SVG visualization with zoom/pan
 * - Color-coded nodes by API category
 *
 * Analysis Metrics:
 * - API calls: Extracted method invocations
 * - Variable map: Type associations for variables
 * - Call assignments: Variable assignments from API calls
 * - Graph structure: Nodes (APIs) and edges (dependencies)
 *
 * Performance:
 * - Target: <50ms per visualization
 * - Lazy-loads bundle (780KB) only when plugin enabled
 * - Uses cached parse results when code unchanged
 *
 * @example
 * const plugin = new CodeGraphVisualizationPlugin(coordinator, featureFlags);
 * await plugin.initialize();
 * // Plugin automatically receives analysis events
 * // and generates graph visualizations when enabled
 */
class CodeGraphVisualizationPlugin extends PluginBase {
    /**
     * Panel instance for displaying graph
     * @private
     * @type {CodeGraphVisualizationPanel|null}
     */
    #panel = null;

    /**
     * Latest graph data
     * @private
     * @type {Object|null}
     */
    #graphData = null;

    /**
     * Bundle loaded flag
     * @private
     * @type {boolean}
     */
    #bundleLoaded = false;

    /**
     * Bundle load promise (dedupes concurrent requests)
     * @private
     * @type {Promise<boolean>|null}
     */
    #bundleLoadPromise = null;

    /**
     * Tracks whether a lazy-load attempt has been made.
     * Prevents noisy error logs during normal startup (bundle is lazy-loaded).
     * @private
     * @type {boolean}
     */
    #bundleLoadAttempted = false;

    /**
     * Dedupe repeated missing-bundle errors.
     * @private
     * @type {boolean}
     */
    #bundleMissingReported = false;

    /**
     * Dependency graph analyzer adapter
     * @private
     * @type {DependencyGraphAnalyzer|null}
     */
    #analyzer = null;

    /**
     * Creates a new CodeGraphVisualizationPlugin instance
     * @param {AnalysisCoordinator} coordinator - Analysis coordinator instance
     * @param {FeatureFlags} featureFlags - Feature flags instance
     * @throws {Error} When required parameters are missing
     */
    constructor(coordinator, featureFlags) {
        super('code-graph-visualization', 'Code Graph Visualization', coordinator, featureFlags);

        // Initialize analyzer adapter
        if (typeof window.DependencyGraphAnalyzer !== 'undefined') {
            this.#analyzer = new window.DependencyGraphAnalyzer();
            window.debug?.debug('CodeGraphVisualizationPlugin', 'DependencyGraphAnalyzer initialized');
        } else {
            window.debug?.warn('CodeGraphVisualizationPlugin', 'DependencyGraphAnalyzer not available');
        }

        window.debug?.debug('CodeGraphVisualizationPlugin', 'Plugin instance created');
    }

    /**
     * Initialize plugin
     * @async
     * @override
     * @returns {Promise<void>}
     */
    async initialize() {
        await super.initialize();
        this.#verifyBundleLoaded();
        window.debug?.info('CodeGraphVisualizationPlugin', 'Initialized successfully');
    }

    /**
     * Lazily loads the code-graph library bundle when the plugin is enabled.
     * @private
     * @returns {Promise<boolean>}
     */
    async #ensureBundleLoaded() {
        if (this.#bundleLoaded) return true;
        if (this.#bundleLoadPromise) return this.#bundleLoadPromise;

        this.#bundleLoadPromise = (async () => {
            this.#bundleLoadAttempted = true;
            const registry = window.ModuleRegistry;
            if (!registry || typeof registry.ensureDescriptorLoaded !== 'function' || typeof registry.loadModule !== 'function') {
                window.debug?.warn('CodeGraphVisualizationPlugin', 'ModuleRegistry not available for lazy-loading code-graph library');
                this.#verifyBundleLoaded();
                return this.#bundleLoaded;
            }

            try {
                await registry.ensureDescriptorLoaded('code-graph');
                await registry.loadModule('code-graph');
            } catch (error) {
                window.debug?.warn('CodeGraphVisualizationPlugin', 'Failed to lazy-load code-graph module resources', error);
            }

            this.#verifyBundleLoaded();
            return this.#bundleLoaded;
        })()
            .catch((error) => {
                window.debug?.warn('CodeGraphVisualizationPlugin', 'Bundle lazy-load failed', error);
                return false;
            })
            .finally(() => {
                this.#bundleLoadPromise = null;
            });

        return this.#bundleLoadPromise;
    }

    /**
     * Verify bundle is loaded
     * @private
     * @returns {void}
     */
    #verifyBundleLoaded() {
        const isEnabled = (() => {
            try { return !!this.isEnabled?.(); } catch (_) { return false; }
        })();

        if (typeof window.OnlyOfficeDependencyViz === 'undefined') {
            const shouldReport = isEnabled && this.#bundleLoadAttempted;
            if (shouldReport && !this.#bundleMissingReported) {
                this.#bundleMissingReported = true;
                window.debug?.error?.('CodeGraphVisualizationPlugin', 'Bundle not loaded: window.OnlyOfficeDependencyViz is undefined');
            } else if (!shouldReport) {
                window.debug?.debug?.('CodeGraphVisualizationPlugin', 'Bundle not loaded yet (lazy)');
            }
            this.#bundleLoaded = false;
            return;
        }

        if (typeof window.OnlyOfficeDependencyViz.parseApiCalls !== 'function') {
            const log = isEnabled ? window.debug?.error : window.debug?.warn;
            log?.('CodeGraphVisualizationPlugin', 'Bundle loaded but parseApiCalls method missing');
            this.#bundleLoaded = false;
            return;
        }

        this.#bundleLoaded = true;
        this.#bundleMissingReported = false;
        window.debug?.info('CodeGraphVisualizationPlugin', 'Bundle verified: parseApiCalls available');
    }

    /**
     * Handle analysis results
     * @override
     * @param {Object} data - Analysis payload
     * @param {string} data.code - Macro code
     * @param {Object} data.analysis - Analysis results
     * @returns {void}
     */
    onAnalysis(data) {
        const isEnabled = (() => {
            try { return !!this.isEnabled?.(); } catch (_) { return false; }
        })();
        const code = typeof data?.code === 'string' ? data.code : null;

        if (code == null) {
            const log = isEnabled ? window.debug?.warn : window.debug?.debug;
            log?.('CodeGraphVisualizationPlugin', 'Invalid analysis data: missing code');
            return;
        }

        if (!code.trim()) {
            this.#graphData = null;
            if (this.#panel) {
                this.#panel.update(null);
            }
            return;
        }

        if (!this.#bundleLoaded) {
            void this.#ensureBundleLoaded();
            window.debug?.debug('CodeGraphVisualizationPlugin', 'Bundle not loaded yet, skipping visualization');
            return;
        }

        if (!this.#analyzer) {
            window.debug?.debug('CodeGraphVisualizationPlugin', 'Analyzer not initialized');
            return;
        }

            const startTime = performance.now();

        try {
            // Use analyzer adapter instead of direct bundle calls
            const result = this.#analyzer.analyze(code);

            if (!result || !result.graph) {
                window.debug?.warn('CodeGraphVisualizationPlugin', 'Analyzer returned invalid result');
                return;
            }

            // Extract graph data from analyzer result
            const graphData = result.graph;
            this.#graphData = graphData;

            // Update panel if available
            if (this.#panel) {
                this.#panel.update(graphData);
            }

            const duration = performance.now() - startTime;
            window.debug?.debug('CodeGraphVisualizationPlugin', `Graph generated in ${duration.toFixed(2)}ms`, {
                nodes: graphData.nodes.length,
                edges: graphData.edges.length,
                apiCalls: result.apiCalls?.length || 0
            });

        } catch (error) {
            window.debug?.error('CodeGraphVisualizationPlugin', 'Error generating graph:', error);
        }
    }

    /**
     * Handle plugin enabled
     * @override
     * @returns {void}
     */
    onEnable() {
        super.onEnable();
        window.debug?.info('CodeGraphVisualizationPlugin', 'Plugin enabled');
        void this.#ensureBundleLoaded();
        // Update panel with current graph if available
        if (this.#graphData && this.#panel) {
            this.#panel.update(this.#graphData);
        }
    }

    /**
     * Handle plugin disabled
     * @override
     * @returns {void}
     */
    onDisable() {
        super.onDisable();
        window.debug?.info('CodeGraphVisualizationPlugin', 'Plugin disabled');
        // Clear panel
        if (this.#panel) {
            this.#panel.update(null);
        }
    }

    /**
     * Set panel instance
     * @param {CodeGraphVisualizationPanel} panel - Panel instance
     * @returns {void}
     */
    setPanel(panel) {
        this.#panel = panel;
        // Update panel with current graph if available
        if (this.#graphData && this.#panel) {
            this.#panel.update(this.#graphData);
        }
    }

    /**
     * Get plugin statistics (for debugging)
     * @returns {Object} Plugin stats
     */
    getStats() {
        return {
            hasGraphData: this.#graphData !== null,
            graphNodes: this.#graphData?.nodes?.length || 0,
            graphEdges: this.#graphData?.edges?.length || 0,
            bundleLoaded: this.#bundleLoaded,
            hasAnalyzer: this.#analyzer !== null,
            hasPanel: this.#panel !== null,
            isEnabled: this.isEnabled()
        };
    }

    /**
     * Reset plugin state
     * @override
     * @returns {void}
     */
    reset() {
        this.#graphData = null;
        if (this.#panel) {
            this.#panel.update(null);
        }
        window.debug?.info('CodeGraphVisualizationPlugin', 'State reset');
    }
}

// Export to window for dynamic loading
if (typeof window !== 'undefined') {
    window.CodeGraphVisualizationPlugin = CodeGraphVisualizationPlugin;
    window.debug?.debug?.('CodeGraphVisualizationPlugin', 'Plugin class loaded', {
      plugin: typeof window.CodeGraphVisualizationPlugin
    });
}

/**
 * TASK-129-PHASE-C-3: Dependency Graph Analyzer Adapter (Renamed to avoid TASK-103 conflict)
 *
 * @fileoverview Adapter layer between AnalysisCoordinator events and code-graph library
 * @description Thin adapter (~50 lines) maintaining separation: library (pure logic) vs integration (framework coupling)
 *
 * Architecture:
 * - Delegates to standalone code-graph library (plugins/code-graph/src/)
 * - Maintains library purity (no framework dependencies)
 * - Accepts duplicate AST parsing for Phase 3 MVP (optimize Phase 4 if needed)
 *
 * Architecture References:
 * - ADR-042: CodeGraphAnalyzer adapter pattern (Option 2 selected)
 * - Library: modules/macros_ide/plugins/code-graph/src/index.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - window.OnlyOfficeDependencyViz.parseApiCalls: Parse code for API calls
 * - window.OnlyOfficeDependencyViz.createDependencyGraph: Generate graph structure
 *
 * @module DependencyGraphAnalyzer
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-PHASE-C-3
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-06: Created - TASK-129-PHASE-C-3 Phase 3.1: Adapter layer for code-graph library integration
 *  - 2025-11-06: Renamed to DependencyGraphAnalyzer to avoid conflict with TASK-103 CodeGraphAnalyzer
 */

/**
 * Dependency Graph Analyzer Adapter
 *
 * @class DependencyGraphAnalyzer
 * @description Bridges AnalysisCoordinator events → code-graph library.
 * Maintains clear separation between pure library logic and framework integration.
 *
 * Design Pattern: Adapter (Bridge)
 * - Plugin receives analysis events (framework-specific)
 * - Adapter translates to library calls (framework-agnostic)
 * - Library remains reusable outside plugin system
 *
 * Benefits:
 * - Testable in isolation
 * - Library remains standalone
 * - Easy to swap parser implementations
 * - Minimal glue code (~50 lines)
 *
 * Trade-offs:
 * - Duplicate AST parsing (coordinator + code-graph both parse)
 * - Extra class layer (acceptable for separation benefits)
 *
 * @example
 * const analyzer = new DependencyGraphAnalyzer();
 * const result = analyzer.analyze('const sheet = Api.GetActiveSheet();');
 * // result: { graph: {nodes, edges}, apiCalls, variableMap, callAssignments }
 */
class DependencyGraphAnalyzer {
    /**
     * Bundle loaded flag
     * @private
     * @type {boolean}
     */
    #bundleReady = false;

    /**
     * Creates a new DependencyGraphAnalyzer instance
     */
    constructor() {
        this.#verifyBundle();
        window.debug?.debug('DependencyGraphAnalyzer', 'Adapter instance created');
    }

    /**
     * Verify bundle availability
     * @private
     * @returns {void}
     */
    #verifyBundle() {
        if (typeof window.OnlyOfficeDependencyViz === 'undefined') {
            window.debug?.debug('DependencyGraphAnalyzer', 'Bundle not loaded yet');
            this.#bundleReady = false;
            return;
        }

        if (typeof window.OnlyOfficeDependencyViz.parseApiCalls !== 'function') {
            window.debug?.error('DependencyGraphAnalyzer', 'parseApiCalls method missing from bundle');
            this.#bundleReady = false;
            return;
        }

        this.#bundleReady = true;
        window.debug?.info('DependencyGraphAnalyzer', 'Bundle verified');
    }

    /**
     * Analyzes JavaScript macro code and generates dependency graph
     *
     * @param {string} code - JavaScript macro code to analyze
     * @returns {{graph: {nodes: Array, edges: Array}, apiCalls: Array<string>, variableMap: Object, callAssignments: Object}}
     * @throws {Error} When bundle not loaded or parsing fails
     *
     * @description
     * Delegates to standalone code-graph library:
     * 1. Parse code → extract API calls (window.OnlyOfficeDependencyViz.parseApiCalls)
     * 2. Generate graph → create nodes/edges (createDependencyGraph logic)
     * 3. Return combined results
     *
     * Graph Structure:
     * - nodes: [{id, label, type, category}]
     * - edges: [{source, target, label}]
     *
     * @example
     * const result = analyzer.analyze('const sheet = Api.GetActiveSheet();');
     * // result.graph.nodes: [{id: 'Api.GetActiveSheet', ...}]
     * // result.apiCalls: ['Api.GetActiveSheet']
     * // result.variableMap: {sheet: 'ApiWorksheet'}
     */
    analyze(code) {
        if (!this.#bundleReady) {
            this.#verifyBundle();
            if (!this.#bundleReady) {
                throw new Error('Code-graph bundle not loaded');
            }
        }

        if (!code || typeof code !== 'string') {
            throw new TypeError('Code must be a non-empty string');
        }

        try {
            // Skip non-JS content (e.g., VBA import views)
            if (/^\s*Attribute\s+VB_/mi.test(code)) {
                window.debug?.debug('DependencyGraphAnalyzer', 'Skipping VBA buffer')
                return { graph: { nodes: [], edges: [], metadata: {} }, apiCalls: [], variableMap: {}, callAssignments: {} }
            }
            // Delegate to standalone library
            const parseResult = window.OnlyOfficeDependencyViz.parseApiCalls(code);

            if (!parseResult) {
                throw new Error('Parser returned null/undefined');
            }

            const {
                apiCalls = [],
                variableMap = {},
                callAssignments = {}
            } = parseResult;

            // Create dependency graph
            const graph = this.#createDependencyGraph(apiCalls, variableMap, callAssignments);

            return {
                graph,
                apiCalls,
                variableMap,
                callAssignments
            };

        } catch (error) {
            window.debug?.error('DependencyGraphAnalyzer', 'Analysis failed:', error);
            throw error;
        }
    }

    /**
     * Create dependency graph from parse results
     *
     * @private
     * @param {Array<string>} apiCalls - API call list
     * @param {Object} variableMap - Variable type mappings
     * @param {Object} callAssignments - Call assignment mappings
     * @returns {{nodes: Array, edges: Array, metadata: Object}}
     *
     * @description
     * Generates directed graph structure:
     * - Nodes: API calls with type categorization
     * - Edges: Dependencies from variable assignments
     * - Metadata: Statistics (counts, unique APIs, etc.)
     */
    #createDependencyGraph(apiCalls, variableMap, callAssignments) {
        const nodes = [];
        const edges = [];
        const nodeSet = new Set();

        // Add API call nodes
        apiCalls.forEach((call) => {
            if (!nodeSet.has(call)) {
                nodeSet.add(call);
                nodes.push({
                    id: call,
                    label: call,
                    type: this.#getApiType(call),
                    category: this.#getApiCategory(call)
                });
            }
        });

        // Add edges from variable dependencies
        Object.entries(variableMap).forEach(([variable, type]) => {
            if (nodeSet.has(type)) {
                // Variable depends on API type
                apiCalls.forEach(call => {
                    if (call.startsWith(type + '.')) {
                        edges.push({
                            source: type,
                            target: call,
                            label: variable
                        });
                    }
                });
            }
        });

        // Add edges from call assignments
        Object.entries(callAssignments).forEach(([call, variables]) => {
            if (!Array.isArray(variables)) return;

            variables.forEach(variable => {
                // Find subsequent uses of this variable
                apiCalls.forEach(subsequentCall => {
                    if (subsequentCall.startsWith(variable + '.')) {
                        if (nodeSet.has(subsequentCall)) {
                            edges.push({
                                source: call,
                                target: subsequentCall,
                                label: variable
                            });
                        }
                    }
                });
            });
        });

        return {
            nodes,
            edges,
            metadata: {
                totalAPICalls: apiCalls.length,
                uniqueAPIs: nodes.length,
                variables: Object.keys(variableMap).length,
                dependencies: edges.length
            }
        };
    }

    /**
     * Get API type category
     *
     * @private
     * @param {string} apiCall - API call string (e.g., 'Api.GetActiveSheet')
     * @returns {string} Type category (e.g., 'Api', 'ApiRange', 'ApiWorksheet')
     */
    #getApiType(apiCall) {
        if (apiCall.startsWith('Api.')) return 'Api';
        if (apiCall.startsWith('ApiRange')) return 'ApiRange';
        if (apiCall.startsWith('ApiWorksheet')) return 'ApiWorksheet';
        if (apiCall.startsWith('ApiChart')) return 'ApiChart';
        if (apiCall.startsWith('ApiComment')) return 'ApiComment';
        if (apiCall.startsWith('ApiWorksheetFunction')) return 'ApiWorksheetFunction';
        return 'Unknown';
    }

    /**
     * Get API category for visualization color coding
     *
     * @private
     * @param {string} apiCall - API call string
     * @returns {string} Category for color grouping
     */
    #getApiCategory(apiCall) {
        const type = this.#getApiType(apiCall);
        // Map types to visualization categories
        const categoryMap = {
            'Api': 'core',
            'ApiRange': 'data',
            'ApiWorksheet': 'structure',
            'ApiChart': 'visualization',
            'ApiComment': 'annotation',
            'ApiWorksheetFunction': 'calculation',
            'Unknown': 'other'
        };
        return categoryMap[type] || 'other';
    }

    /**
     * Check if bundle is ready
     *
     * @public
     * @returns {boolean} True if bundle loaded and ready
     */
    isReady() {
        return this.#bundleReady;
    }
}

// Global registration for plugin usage
if (typeof window !== 'undefined') {
    window.DependencyGraphAnalyzer = DependencyGraphAnalyzer;
    window.debug?.debug?.('DependencyGraphAnalyzer', 'Adapter class loaded successfully', {
      analyzer: typeof window.DependencyGraphAnalyzer
    });
} else {
    console.error('[CODE-GRAPH] Window object not available for DependencyGraphAnalyzer');
}

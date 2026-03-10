/**
 * TASK-103-PHASE1: Code Graph Analyzer for Real-Time API Call Analysis
 *
 * @fileoverview Analyzes JavaScript code for OnlyOffice API calls using code-graph parser library
 * @description Subscribes to Monaco editor code change events, parses code for API calls,
 * updates PluginState with analysis results, and emits analysis-complete events for consumers.
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 * - Trinity Analysis: .memory_bank/logs/archive/llm/TASK-102-TRINITY_ANALYSIS.md
 *
 * External Dependencies:
 * - OnlyOffice Dependency Viz: window.OnlyOfficeDependencyViz.parseApiCalls(code)
 *   Location: modules/macros_ide/plugins/code-graph/lib/onlyoffice-dependency-viz.min.js
 *
 * @module CodeGraphAnalyzer
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-103-PHASE1
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-10-27: Created by Dev-Agent - TASK-103-PHASE1: Initial implementation for MVP Foundation
 */

let latestAnalysisSnapshot = {
    apiCalls: [],
    variableMap: {},
    callAssignments: {},
    timestamp: null
};


/**
 * Analyzes JavaScript code for OnlyOffice API calls in real-time
 *
 * @class CodeGraphAnalyzer
 * @description Integrates with Monaco Editor to parse code changes, extract API call information,
 * and emit analysis results for real-time code highlighting and dependency visualization.
 *
 * Key Features:
 * - Subscribes to Monaco editor code change events (debounced 300ms)
 * - Parses code using window.OnlyOfficeDependencyViz.parseApiCalls()
 * - Updates PluginState with analysis results
 * - Emits codegraph:analysis-complete events for decorations manager
 * - Graceful error handling with empty results fallback
 *
 * Integration Points:
 * - Monaco Editor Manager: Listens to window.__MonacoCodeChangeListeners
 * - Plugin State: Updates state.codeGraphAnalysis
 * - Decoration Manager: Emits codegraph:analysis-complete events
 *
 * @example
 * const analyzer = new CodeGraphAnalyzer(pluginState);
 * await analyzer.initialize();
 * // Automatically analyzes code on editor changes
 */
class CodeGraphAnalyzer {
    #lastAnalysis = {
        apiCalls: [],
        variableMap: {},
        callAssignments: {},
        timestamp: null
    };
    /**
     * Plugin state manager instance
     * @private
     * @type {PluginState}
     */
    #pluginState;

    /**
     * Listener function for code change events
     * @private
     * @type {Function|null}
     */
    #changeListener = null;

    /**
     * Analysis results listeners
     * @private
     * @type {Array<Function>}
     */
    #analysisListeners = [];

    /**
     * Flag indicating if analyzer is initialized
     * @private
     * @type {boolean}
     */
    #isInitialized = false;

    /**
     * Creates a new CodeGraphAnalyzer instance
     * @param {PluginState} pluginState - Centralized plugin state manager
     * @throws {Error} When pluginState is not provided
     */
    constructor(pluginState) {
        if (!pluginState) {
            throw new Error('CodeGraphAnalyzer requires PluginState instance');
        }

        this.#pluginState = pluginState;

        window.debug?.info('CodeGraphAnalyzer', 'Instance created');
    }

    /**
     * Initializes the code graph analyzer
     * @async
     * @returns {Promise<void>}
     * @throws {Error} When initialization fails after max retries
     * @description Sets up event listeners for code changes and registers analysis result emitter.
     * Waits for parser library to become available (max 5 seconds with 100ms polls).
     */
    async initialize() {
        if (this.#isInitialized) {
            window.debug?.warn('CodeGraphAnalyzer', 'Already initialized');
            return;
        }

        try {
            // TASK-123-FIX#8: Use cache-resistant dynamic loader
            // Check if force-load-library.js provided the promise
            if (typeof window.waitForLibraryForceLoad === 'function') {
                window.debug?.info('CodeGraphAnalyzer', 'Using cache-resistant dynamic loader...');
                try {
                    await window.waitForLibraryForceLoad();
                    window.debug?.info('CodeGraphAnalyzer', 'Dynamic load successful');
                } catch (error) {
                    window.debug?.error('CodeGraphAnalyzer', 'Dynamic load failed, falling back to polling:', error.message);
                    // Fall back to polling if dynamic load fails
                }
            }

            // Fallback: Poll for library (for static script load or if dynamic load fails)
            if (!window.OnlyOfficeDependencyViz || typeof window.OnlyOfficeDependencyViz.parseApiCalls !== 'function') {
                window.debug?.info('CodeGraphAnalyzer', 'Polling for library (fallback)...');
                const maxRetries = 50; // 50 * 100ms = 5 seconds max wait
                let retries = 0;

                while (retries < maxRetries) {
                    if (window.OnlyOfficeDependencyViz && typeof window.OnlyOfficeDependencyViz.parseApiCalls === 'function') {
                        // Library is available, proceed with initialization
                        break;
                    }

                    // Wait 100ms before retrying
                    await new Promise(resolve => setTimeout(resolve, 100));
                    retries++;

                    if (retries % 10 === 0) {
                        window.debug?.info('CodeGraphAnalyzer', `Waiting for parser library... (${retries * 100}ms)`);
                    }
                }
            }

            // Final validation
            if (!window.OnlyOfficeDependencyViz || typeof window.OnlyOfficeDependencyViz.parseApiCalls !== 'function') {
                throw new Error('OnlyOfficeDependencyViz parser library not available after timeout (tried dynamic load + 5s polling)');
            }

            window.debug?.info('CodeGraphAnalyzer', 'Parser library available, initializing...');

            // Initialize Monaco code change listeners array if not exists
            if (!window.__MonacoCodeChangeListeners) {
                window.__MonacoCodeChangeListeners = [];
            }

            // Create and register code change listener
            this.#changeListener = this.#handleCodeChange.bind(this);
            window.__MonacoCodeChangeListeners.push(this.#changeListener);

            // Initialize analysis results listeners array
            if (!window.__CodeGraphAnalysisListeners) {
                window.__CodeGraphAnalysisListeners = [];
            }

            this.#isInitialized = true;
            window.debug?.info('CodeGraphAnalyzer', 'Initialized successfully');

        } catch (error) {
            window.debug?.error('CodeGraphAnalyzer', 'Initialization failed:', error);
            throw new Error(`CodeGraphAnalyzer initialization failed: ${error.message}`);
        }
    }

    /**
     * Handles Monaco editor code change events
     * @private
     * @param {Object} payload - Code change event payload
     * @param {string} payload.code - Current editor code content
     * @param {string} payload.language - Programming language (always 'javascript')
     * @param {number} payload.timestamp - Event timestamp
     * @returns {void}
     * @description Parses code for API calls, updates state, emits analysis results
     */
    #handleCodeChange({ code, language, timestamp }) {
        // Skip non-JavaScript models (e.g., VBA view-only documents)
        if (language && language !== 'javascript') {
            window.debug?.debug('CodeGraphAnalyzer', 'Skipping non-JS model', { language, length: code?.length || 0 })
            return
        }
        // Quick guard: if content clearly looks like VBA, skip
        if (typeof code === 'string' && /^\s*Attribute\s+VB_/i.test(code)) {
            window.debug?.debug('CodeGraphAnalyzer', 'Skipping VBA content in analyzer')
            return
        }
        window.debug?.debug('CodeGraphAnalyzer', 'Processing code change', { length: code.length, language });

        try {
            // Parse code for API calls using OnlyOfficeDependencyViz
            const results = window.OnlyOfficeDependencyViz.parseApiCalls(code);

            // Validate parser results
            if (!results || typeof results !== 'object') {
                throw new Error('Parser returned invalid results');
            }

            // Extract API calls and variable map
            const {
                apiCalls = [],
                variableMap = {},
                callAssignments = {}
            } = results;

            this.#lastAnalysis = {
                apiCalls,
                variableMap,
                callAssignments,
                timestamp
            };
            latestAnalysisSnapshot = { ...this.#lastAnalysis };

            // Update plugin state with analysis results
            if (this.#pluginState && typeof this.#pluginState.setCodeGraphAnalysis === 'function') {
                this.#pluginState.setCodeGraphAnalysis({
                    apiCalls,
                    variableMap,
                    callAssignments,
                    timestamp
                });
            }

            // Emit codegraph:analysis-complete event for decorations manager
            this.#emitAnalysisComplete({
                apiCalls,
                variableMap,
                callAssignments,
                timestamp,
                codeLength: code.length
            });

            window.debug?.debug('CodeGraphAnalyzer', 'Analysis complete', {
                apiCallsCount: apiCalls.length,
                variableMapSize: Object.keys(variableMap).length
            });

        } catch (error) {
            // Graceful error handling - emit empty results
            window.debug?.error('CodeGraphAnalyzer', 'Analysis failed, emitting empty results:', error);

            const emptyResults = {
                apiCalls: [],
                variableMap: {},
                timestamp,
                error: error.message
            };

            // Update state with empty results
            if (this.#pluginState && typeof this.#pluginState.setCodeGraphAnalysis === 'function') {
                this.#pluginState.setCodeGraphAnalysis(emptyResults);
            }

            // Emit empty results
            this.#emitAnalysisComplete(emptyResults);
        }
    }

    /**
     * Emits codegraph:analysis-complete event to all listeners
     * @private
     * @param {Object} results - Analysis results
     * @param {Array<string>} results.apiCalls - Array of API call identifiers
     * @param {Object} results.variableMap - Map of variable names to API types
     * @param {number} results.timestamp - Analysis timestamp
     * @returns {void}
     */
    #emitAnalysisComplete(results) {
        if (!window.__CodeGraphAnalysisListeners || window.__CodeGraphAnalysisListeners.length === 0) {
            return;
        }

        // Emit to all registered listeners
        window.__CodeGraphAnalysisListeners.forEach(listener => {
            try {
                listener(results);
            } catch (error) {
                window.debug?.error('CodeGraphAnalyzer', 'Analysis listener error:', error);
            }
        });

        window.debug?.debug('CodeGraphAnalyzer', 'Emitted codegraph:analysis-complete event');
    }

    /**
     * Registers a listener for analysis complete events
     * @public
     * @param {Function} listener - Callback function to receive analysis results
     * @returns {Function} Unsubscribe function
     * @throws {TypeError} When listener is not a function
     * @example
     * const unsubscribe = analyzer.onAnalysisComplete((results) => {
     *   console.log('Analysis results:', results.apiCalls);
     * });
     * // Later: unsubscribe();
     */
    onAnalysisComplete(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('Listener must be a function');
        }

        if (!window.__CodeGraphAnalysisListeners) {
            window.__CodeGraphAnalysisListeners = [];
        }

        window.__CodeGraphAnalysisListeners.push(listener);
        this.#analysisListeners.push(listener);

        // Return unsubscribe function
        return () => {
            if (Array.isArray(window.__CodeGraphAnalysisListeners)) {
                while (true) {
                    const index = window.__CodeGraphAnalysisListeners.indexOf(listener);
                    if (index === -1) break;
                    window.__CodeGraphAnalysisListeners.splice(index, 1);
                }
            }
            while (true) {
                const index = this.#analysisListeners.indexOf(listener);
                if (index === -1) break;
                this.#analysisListeners.splice(index, 1);
            }
        };
    }

    /**
     * Cleans up resources and removes event listeners
     * @public
     * @returns {void}
     * @description Removes code change listener and clears analysis listeners
     */
    destroy() {
        try {
            // Remove code change listener
            if (this.#changeListener && window.__MonacoCodeChangeListeners) {
                const index = window.__MonacoCodeChangeListeners.indexOf(this.#changeListener);
                if (index > -1) {
                    window.__MonacoCodeChangeListeners.splice(index, 1);
                }
                this.#changeListener = null;
            }

            // Remove instance-owned analysis listeners (registered via onAnalysisComplete)
            if (Array.isArray(window.__CodeGraphAnalysisListeners) && this.#analysisListeners.length) {
                this.#analysisListeners.forEach((listener) => {
                    while (true) {
                        const index = window.__CodeGraphAnalysisListeners.indexOf(listener);
                        if (index === -1) break;
                        window.__CodeGraphAnalysisListeners.splice(index, 1);
                    }
                });
            }
            this.#analysisListeners = [];

            this.#isInitialized = false;
            window.debug?.info('CodeGraphAnalyzer', 'Destroyed successfully');

        } catch (error) {
            window.debug?.error('CodeGraphAnalyzer', 'Error during destroy:', error);
        }
    }

    /**
     * Checks if analyzer is initialized
     * @public
     * @returns {boolean} True if initialized, false otherwise
     */
    isInitialized() {
        return this.#isInitialized;
    }
}

CodeGraphAnalyzer.getLatestAnalysis = function() {
    return { ...latestAnalysisSnapshot };
};

// Global registration for backward compatibility
if (typeof window !== 'undefined') {
    window.CodeGraphAnalyzer = CodeGraphAnalyzer;
}

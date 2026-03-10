/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129-P1: Code Coverage Highlighting Plugin
 *
 * @fileoverview Debug plugin showing API call coverage with visual highlighting
 * @description Analyzes macro code to calculate coverage percentage and highlight
 * covered vs uncovered code sections using Monaco decorations.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1580-1770)
 * - Base Class: modules/macros_ide/scripts/core/plugin-base.js
 * - Panel: modules/macros_ide/plugins/code-coverage-highlighting/panel.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PluginBase: Base class for lifecycle and event handling
 * - Monaco Editor: For code decorations
 * - AnalysisCoordinator: For analysis data
 *
 * @module CodeCoveragePlugin
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P1
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P1: Phase 1 First Plugin
 */

/**
 * Code Coverage Highlighting Plugin
 *
 * @class CodeCoveragePlugin
 * @extends PluginBase
 * @description Calculates and visualizes API call coverage in macro code.
 * Highlights covered lines (green) and uncovered lines (yellow/red).
 *
 * Coverage Calculation:
 * - Total lines: All non-empty, non-comment lines in macro
 * - Covered lines: Lines containing OnlyOffice API calls
 * - Coverage %: (covered / total) * 100
 *
 * Visualization:
 * - Green decoration: Line with API call (covered)
 * - Yellow decoration: Code line without API call (uncovered)
 * - No decoration: Comments, empty lines
 *
 * Performance:
 * - Target: <30ms per analysis
 * - Uses efficient line-by-line matching
 * - Decorations applied in batch
 *
 * @example
 * const plugin = new CodeCoveragePlugin(coordinator, featureFlags);
 * await plugin.initialize();
 * // Plugin automatically receives analysis events
 * // and updates decorations when enabled
 */
class CodeCoveragePlugin extends PluginBase {
    /**
     * Monaco editor instance
     * @private
     * @type {monaco.editor.IStandaloneCodeEditor|null}
     */
    #editor = null;

    /**
     * Decorations collection for highlighting
     * @private
     * @type {monaco.editor.IEditorDecorationsCollection|null}
     */
    #decorations = null;

    /**
     * Panel instance for displaying metrics
     * @private
     * @type {CodeCoveragePanel|null}
     */
    #panel = null;

    /**
     * Latest coverage metrics
     * @private
     * @type {Object|null}
     */
    #metrics = null;

    /**
     * Last applied decoration IDs when using deltaDecorations fallback
     * @private
     * @type {string[]}
     */
    #decorationIds = [];

    /**
     * Creates a new CodeCoveragePlugin instance
     * @param {AnalysisCoordinator} coordinator - Analysis coordinator instance
     * @param {FeatureFlags} featureFlags - Feature flags instance
     * @throws {Error} When required parameters are missing
     */
    constructor(coordinator, featureFlags) {
        super('code-coverage-highlighting', 'Code Coverage Highlighting', coordinator, featureFlags);
        window.debug?.debug('CodeCoveragePlugin', 'Plugin instance created');
    }

    /**
     * Initialize plugin
     * @async
     * @override
     * @returns {Promise<void>}
     */
    async initialize() {
        await super.initialize();

        // Get raw Monaco editor instance (not the wrapper)
        this.#editor = (window.editor && typeof window.editor.getEditor === 'function')
            ? window.editor.getEditor()
            : window.editor;
        if (!this.#editor) {
            throw new Error('CodeCoveragePlugin requires Monaco Editor instance (window.editor)');
        }

        // Create decorations collection
        if (typeof this.#editor.createDecorationsCollection === 'function') {
            this.#decorations = this.#editor.createDecorationsCollection();
        } else {
            window.debug?.debug('CodeCoveragePlugin', 'createDecorationsCollection not available, using fallback');
        }

        window.debug?.info('CodeCoveragePlugin', 'Initialized successfully');
    }

    /**
     * Handle analysis results
     * @override
     * @param {Object} data - Analysis payload
     * @param {Array} data.analysis.apiCalls - Detected API calls
     * @param {Object} data.analysis.variableMap - Variable type mappings
     * @returns {void}
     */
    onAnalysis(data) {
        if (!data || !data.analysis) {
            window.debug?.warn('CodeCoveragePlugin', 'Invalid analysis data');
            return;
        }

        const startTime = performance.now();

        try {
            const VERBOSE = !!(typeof window !== 'undefined' && (window.__DEBUG_INSIGHTS_VERBOSE || (typeof localStorage !== 'undefined' && localStorage.getItem('debug_insights_verbose') === 'true')))
            if (VERBOSE) console.log('[Coverage] onAnalysis', { apiCalls: data.analysis?.apiCalls?.length || 0 })
            // Calculate coverage metrics
            const metrics = this.#calculateCoverage(data.analysis);
            this.#metrics = metrics;

            // Apply visual decorations
            this.#applyDecorations(data.analysis);

            // Update panel if available
            if (this.#panel) {
                this.#panel.update(metrics);
            }

            const duration = performance.now() - startTime;
            window.debug?.info('CodeCoveragePlugin', `Coverage calculated in ${duration.toFixed(2)}ms`, metrics);

        } catch (error) {
            window.debug?.error('CodeCoveragePlugin', 'Error processing analysis:', error);
        }
    }

    /**
     * Calculate coverage metrics from analysis
     * @private
     * @param {Object} analysis - Analysis result
     * @param {Array} analysis.apiCalls - Detected API calls
     * @returns {Object} Coverage metrics
     */
    #calculateCoverage(analysis) {
        const model = typeof this.#editor.getModel === 'function'
            ? this.#editor.getModel()
            : null;
        if (!model) {
            return { totalLines: 0, coveredLines: 0, coveragePercent: 0, apiCalls: [] };
        }

        const code = model.getValue();
        const lines = code.split('\n');
        const apiCalls = analysis.apiCalls || [];

        let totalLines = 0;
        let coveredLines = 0;
        const coveredLineNumbers = new Set();

        // Count non-empty, non-comment lines
        lines.forEach((line, index) => {
            const trimmed = line.trim();
            // Skip empty lines and comments
            if (trimmed.length === 0 || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
                return;
            }
            totalLines++;
        });

        // Find lines containing API calls
        apiCalls.forEach(apiCall => {
            lines.forEach((line, index) => {
                if (line.includes(apiCall)) {
                    coveredLineNumbers.add(index + 1);
                }
            });
        });

        coveredLines = coveredLineNumbers.size;
        const coveragePercent = totalLines > 0 ? Math.round((coveredLines / totalLines) * 100) : 0;

        return {
            totalLines,
            coveredLines,
            uncoveredLines: totalLines - coveredLines,
            coveragePercent,
            apiCalls: apiCalls.length,
            apiCallsList: apiCalls
        };
    }

    /**
     * Apply Monaco decorations for coverage highlighting
     * @private
     * @param {Object} analysis - Analysis result
     * @returns {void}
     */
    #applyDecorations(analysis) {
        if (!this.#decorations && !this.#editor) {
            return;
        }

        const model = typeof this.#editor.getModel === 'function'
            ? this.#editor.getModel()
            : null;
        if (!model) return;

        const code = model.getValue();
        const lines = code.split('\n');
        const apiCalls = analysis.apiCalls || [];
        const decorations = [];

        // Build set of covered line numbers
        const coveredLineNumbers = new Set();
        apiCalls.forEach(apiCall => {
            lines.forEach((line, index) => {
                if (line.includes(apiCall)) {
                    coveredLineNumbers.add(index + 1);
                }
            });
        });

        // Create decorations for all code lines
        lines.forEach((line, index) => {
            const lineNumber = index + 1;
            const trimmed = line.trim();

            // Skip empty lines and comments
            if (trimmed.length === 0 || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
                return;
            }

            const isCovered = coveredLineNumbers.has(lineNumber);
            const decorationClass = isCovered ? 'code-coverage-covered' : 'code-coverage-uncovered';
            const hoverMessage = isCovered
                ? 'Covered: Line contains OnlyOffice API call'
                : 'Uncovered: No API calls on this line';

            decorations.push({
                range: new monaco.Range(lineNumber, 1, lineNumber, line.length + 1),
                options: {
                    isWholeLine: true,
                    className: decorationClass,
                    hoverMessage: { value: hoverMessage }
                }
            });
        });

        // Apply decorations
        if (this.#decorations && typeof this.#decorations.set === 'function') {
            this.#decorations.set(decorations);
        } else if (this.#editor && typeof this.#editor.deltaDecorations === 'function') {
            // Fallback for environments without DecorationsCollection
            // Track IDs so we can clear them on disable
            this.#decorationIds = this.#editor.deltaDecorations(this.#decorationIds, decorations);
        }

        window.debug?.debug('CodeCoveragePlugin', `Applied ${decorations.length} decorations`);
    }

    /**
     * Handle plugin enabled
     * @override
     * @returns {void}
     */
    onEnable() {
        window.debug?.info('CodeCoveragePlugin', 'Plugin enabled');
        // Reapply decorations if we have metrics
        if (this.#metrics) {
            this.#applyDecorations({ apiCalls: this.#metrics.apiCallsList });
        }
    }

    /**
     * Handle plugin disabled
     * @override
     * @returns {void}
     */
    onDisable() {
        window.debug?.info('CodeCoveragePlugin', 'Plugin disabled');
        // Clear decorations
        if (this.#decorations && typeof this.#decorations.clear === 'function') {
            this.#decorations.clear();
        } else if (this.#editor && typeof this.#editor.deltaDecorations === 'function' && Array.isArray(this.#decorationIds) && this.#decorationIds.length) {
            try { this.#editor.deltaDecorations(this.#decorationIds, []); } catch (_) {}
            this.#decorationIds = [];
        }
        // Clear panel
        if (this.#panel) {
            this.#panel.update(null);
        }
    }

    /**
     * Set panel instance
     * @public
     * @param {CodeCoveragePanel} panel - Panel instance
     * @returns {void}
     */
    setPanel(panel) {
        this.#panel = panel;
        // Update panel with current metrics if available
        if (this.#metrics && this.#panel) {
            this.#panel.update(this.#metrics);
        }
    }

    /**
     * Get current metrics
     * @public
     * @returns {Object|null} Coverage metrics
     */
    getMetrics() {
        return this.#metrics;
    }
}

// Register CSS for decorations
if (typeof document !== 'undefined') {
    // Guard base stylesheet to avoid duplicates across reopen cycles
    if (!document.getElementById('cov-base-css')) {
        const style = document.createElement('style');
        style.id = 'cov-base-css'
        style.textContent = `
            .code-coverage-covered {
                background-color: rgba(0, 255, 0, 0.1);
                border-left: 3px solid #28a745;
            }

            .code-coverage-uncovered {
                background-color: rgba(255, 165, 0, 0.08);
                border-left: 3px solid #ffc107;
            }
        `;
        document.head.appendChild(style);
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.CodeCoveragePlugin = CodeCoveragePlugin;
    console.log('CodeCoveragePlugin class loaded successfully');
} else {
    console.error('Window object not available for CodeCoveragePlugin');
}

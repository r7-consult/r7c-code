/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129-P3: Performance Estimation Plugin
 *
 * @fileoverview Debug plugin estimating macro execution performance
 * @description Analyzes API call complexity, estimates execution time, identifies
 * bottlenecks, and provides performance optimization suggestions.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1960-2150)
 * - Base Class: modules/macros_ide/scripts/core/plugin-base.js
 * - Panel: modules/macros_ide/plugins/performance-estimation/panel.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PluginBase: Base class for lifecycle and event handling
 * - AnalysisCoordinator: For analysis data
 *
 * @module PerformanceEstimationPlugin
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P3
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P3: Phase 3 Third Plugin
 */

/**
 * Performance Estimation Plugin
 *
 * @class PerformanceEstimationPlugin
 * @extends PluginBase
 * @description Estimates macro execution performance and identifies bottlenecks.
 *
 * Performance Model:
 * - Cheap operations (1-5ms): Simple getters, setters (e.g., GetValue, SetValue)
 * - Moderate operations (10-50ms): Range operations, formatting (e.g., SetBold, AutoFit)
 * - Expensive operations (50-200ms): Complex calculations, sorting, filtering
 * - Very expensive (200ms+): Save, large range operations, complex formulas
 *
 * Estimation Algorithm:
 * 1. Classify each API call by operation type
 * 2. Assign time cost based on complexity
 * 3. Sum total estimated time
 * 4. Identify top 5 most expensive operations
 * 5. Calculate complexity score (0-100)
 *
 * Optimization Suggestions:
 * - Batch operations together
 * - Avoid repeated expensive calls
 * - Cache results when possible
 * - Use efficient API methods
 *
 * Performance:
 * - Target: <30ms per analysis
 * - Uses lookup table for O(1) classification
 * - Minimal computation overhead
 *
 * @example
 * const plugin = new PerformanceEstimationPlugin(coordinator, featureFlags);
 * await plugin.initialize();
 * // Plugin automatically receives analysis events
 * // and estimates performance when enabled
 */
class PerformanceEstimationPlugin extends PluginBase {
    /**
     * Performance cost lookup table (API → milliseconds)
     * @private
     * @type {Object}
     */
    #performanceCosts = {
        // Cheap operations (1-5ms)
        'Api.GetActiveSheet': 2,
        'Api.GetSheets': 3,
        'Api.GetSheet': 2,
        'ApiWorksheet.GetName': 1,
        'ApiWorksheet.GetIndex': 1,
        'ApiRange.GetValue': 2,
        'ApiRange.GetAddress': 1,
        'ApiWorksheet.GetRange': 3,
        'ApiWorksheet.GetUsedRange': 3,

        // Moderate operations (10-50ms)
        'ApiRange.SetValue': 15,
        'ApiRange.SetNumberFormat': 20,
        'ApiFont.SetBold': 12,
        'ApiFont.SetItalic': 12,
        'ApiFont.SetSize': 10,
        'ApiRange.SetFillColor': 15,
        'ApiRange.SetFontColor': 15,
        'ApiRange.SetAlignHorizontal': 12,
        'ApiRange.SetAlignVertical': 12,
        'ApiWorksheet.SetColumnWidth': 18,
        'ApiWorksheet.SetRowHeight': 18,
        'ApiRange.AutoFit': 25,
        'ApiWorksheet.AddChart': 35,
        'ApiChart.SetTitle': 20,

        // Expensive operations (50-200ms)
        'ApiRange.SetFormula': 80,
        'ApiRange.Sort': 120,
        'ApiRange.AutoFilter': 90,
        'ApiWorksheet.GetCells': 70,
        'ApiRange.Copy': 85,
        'ApiRange.Paste': 85,
        'ApiWorksheet.Calculate': 150,
        'ApiRange.Find': 100,
        'ApiRange.Replace': 110,

        // Very expensive operations (200ms+)
        'Api.Save': 300,
        'ApiWorksheet.Delete': 200,
        'ApiWorksheet.Copy': 250,
        'ApiRange.Clear': 180
    };

    /**
     * Default cost for unknown operations
     * @private
     * @type {number}
     */
    #defaultCost = 10;

    /**
     * Panel instance for displaying metrics
     * @private
     * @type {PerformanceEstimationPanel|null}
     */
    #panel = null;

    /**
     * Latest performance metrics
     * @private
     * @type {Object|null}
     */
    #metrics = null;

    /**
     * Creates a new PerformanceEstimationPlugin instance
     * @param {AnalysisCoordinator} coordinator - Analysis coordinator instance
     * @param {FeatureFlags} featureFlags - Feature flags instance
     * @throws {Error} When required parameters are missing
     */
    constructor(coordinator, featureFlags) {
        super('performance-estimation', 'Performance Estimation', coordinator, featureFlags);
        window.debug?.debug('PerformanceEstimationPlugin', 'Plugin instance created');
    }

    /**
     * Initialize plugin
     * @async
     * @override
     * @returns {Promise<void>}
     */
    async initialize() {
        await super.initialize();
        window.debug?.info('PerformanceEstimationPlugin', 'Initialized successfully');
    }

    /**
     * Handle analysis results
     * @override
     * @param {Object} data - Analysis payload
     * @param {Array} data.analysis.apiCalls - Detected API calls
     * @returns {void}
     */
    onAnalysis(data) {
        if (!data || !data.analysis) {
            window.debug?.warn('PerformanceEstimationPlugin', 'Invalid analysis data');
            return;
        }

        const startTime = performance.now();

        try {
            const apiCalls = data.analysis.apiCalls || [];

            // Estimate performance for all API calls
            const metrics = this.#estimatePerformance(apiCalls);
            this.#metrics = metrics;

            // Update panel if available
            if (this.#panel) {
                this.#panel.update(metrics);
            }

            const duration = performance.now() - startTime;
            window.debug?.info('PerformanceEstimationPlugin', `Performance estimated in ${duration.toFixed(2)}ms`, metrics);

        } catch (error) {
            window.debug?.error('PerformanceEstimationPlugin', 'Error processing analysis:', error);
        }
    }

    /**
     * Estimate performance for API calls
     * @private
     * @param {Array<string>} apiCalls - API calls from analysis
     * @returns {Object} Performance metrics
     */
    #estimatePerformance(apiCalls) {
        // Map API calls to costs
        const operationCosts = apiCalls.map(apiCall => {
            const cost = this.#getCost(apiCall);
            const category = this.#getCostCategory(cost);
            return {
                api: apiCall,
                estimatedMs: cost,
                category
            };
        });

        // Calculate totals
        const totalEstimatedMs = operationCosts.reduce((sum, op) => sum + op.estimatedMs, 0);
        const totalCalls = apiCalls.length;

        // Find bottlenecks (top 5 most expensive)
        const bottlenecks = [...operationCosts]
            .sort((a, b) => b.estimatedMs - a.estimatedMs)
            .slice(0, 5);

        // Group by cost category
        const byCostCategory = this.#groupByCostCategory(operationCosts);

        // Calculate complexity score (0-100)
        const complexityScore = this.#calculateComplexityScore(operationCosts, totalCalls);

        // Generate optimization suggestions
        const suggestions = this.#generateSuggestions(operationCosts, bottlenecks, totalEstimatedMs);

        // Calculate performance grade
        const grade = this.#getPerformanceGrade(totalEstimatedMs, complexityScore);

        return {
            totalEstimatedMs,
            totalCalls,
            averageMs: totalCalls > 0 ? Math.round(totalEstimatedMs / totalCalls) : 0,
            bottlenecks,
            byCostCategory,
            complexityScore,
            suggestions,
            grade,
            timestamp: Date.now()
        };
    }

    /**
     * Get cost for API call
     * @private
     * @param {string} apiCall - API call name
     * @returns {number} Estimated milliseconds
     */
    #getCost(apiCall) {
        // Direct lookup
        if (this.#performanceCosts[apiCall]) {
            return this.#performanceCosts[apiCall];
        }

        // Pattern-based estimation
        if (apiCall.includes('.Set')) return 15;
        if (apiCall.includes('.Get')) return 2;
        if (apiCall.includes('.Add')) return 25;
        if (apiCall.includes('.Delete')) return 50;
        if (apiCall.includes('.Calculate')) return 100;
        if (apiCall.includes('.Save')) return 300;

        return this.#defaultCost;
    }

    /**
     * Get cost category
     * @private
     * @param {number} cost - Cost in milliseconds
     * @returns {string} Category name
     */
    #getCostCategory(cost) {
        if (cost <= 5) return 'cheap';
        if (cost <= 50) return 'moderate';
        if (cost <= 200) return 'expensive';
        return 'very-expensive';
    }

    /**
     * Group operations by cost category
     * @private
     * @param {Array} operations - Operation cost list
     * @returns {Object} Counts by category
     */
    #groupByCostCategory(operations) {
        const counts = {
            cheap: 0,
            moderate: 0,
            expensive: 0,
            'very-expensive': 0
        };

        operations.forEach(op => {
            counts[op.category]++;
        });

        return counts;
    }

    /**
     * Calculate complexity score (0-100)
     * @private
     * @param {Array} operations - Operation cost list
     * @param {number} totalCalls - Total API calls
     * @returns {number} Complexity score
     */
    #calculateComplexityScore(operations, totalCalls) {
        if (totalCalls === 0) return 0;

        // Weighted score based on operation costs
        let weightedSum = 0;
        operations.forEach(op => {
            let weight = 1;
            if (op.category === 'moderate') weight = 2;
            if (op.category === 'expensive') weight = 4;
            if (op.category === 'very-expensive') weight = 8;
            weightedSum += weight;
        });

        // Normalize to 0-100 scale
        const maxPossibleScore = totalCalls * 8; // All very-expensive
        return Math.min(100, Math.round((weightedSum / maxPossibleScore) * 100));
    }

    /**
     * Generate optimization suggestions
     * @private
     * @param {Array} operations - Operation cost list
     * @param {Array} bottlenecks - Bottleneck list
     * @param {number} totalMs - Total estimated time
     * @returns {Array<string>} Suggestion messages
     */
    #generateSuggestions(operations, bottlenecks, totalMs) {
        const suggestions = [];

        // Check for expensive operations
        const expensiveOps = operations.filter(op => op.category === 'expensive' || op.category === 'very-expensive');
        if (expensiveOps.length > 5) {
            suggestions.push('⚠️ High number of expensive operations - consider batching or caching');
        }

        // Check for repeated operations
        const apiCounts = new Map();
        operations.forEach(op => {
            apiCounts.set(op.api, (apiCounts.get(op.api) || 0) + 1);
        });

        const repeated = Array.from(apiCounts.entries()).filter(([api, count]) => count > 3);
        if (repeated.length > 0) {
            suggestions.push(`ℹ️ Repeated API calls detected: ${repeated[0][0]} called ${repeated[0][1]} times`);
        }

        // Check total execution time
        if (totalMs > 1000) {
            suggestions.push('⚠️ Estimated execution time > 1 second - optimize for better user experience');
        } else if (totalMs < 100) {
            suggestions.push('✓ Fast execution expected - good performance');
        }

        // Check for Save operations
        const saveOps = operations.filter(op => op.api.includes('Save'));
        if (saveOps.length > 1) {
            suggestions.push('ℹ️ Multiple Save operations - consider consolidating saves');
        }

        // Bottleneck suggestions
        if (bottlenecks.length > 0 && bottlenecks[0].estimatedMs > 200) {
            suggestions.push(`⚠️ Performance bottleneck: ${bottlenecks[0].api} (${bottlenecks[0].estimatedMs}ms)`);
        }

        return suggestions;
    }

    /**
     * Get performance grade
     * @private
     * @param {number} totalMs - Total estimated time
     * @param {number} complexityScore - Complexity score
     * @returns {string} Grade letter
     */
    #getPerformanceGrade(totalMs, complexityScore) {
        // Grade based on time and complexity
        if (totalMs < 50 && complexityScore < 30) return 'A';
        if (totalMs < 200 && complexityScore < 50) return 'B';
        if (totalMs < 500 && complexityScore < 70) return 'C';
        if (totalMs < 1000) return 'D';
        return 'F';
    }

    /**
     * Handle plugin enabled
     * @override
     * @returns {void}
     */
    onEnable() {
        window.debug?.info('PerformanceEstimationPlugin', 'Plugin enabled');
        // Update panel if we have metrics
        if (this.#metrics && this.#panel) {
            this.#panel.update(this.#metrics);
        }
    }

    /**
     * Handle plugin disabled
     * @override
     * @returns {void}
     */
    onDisable() {
        window.debug?.info('PerformanceEstimationPlugin', 'Plugin disabled');
        // Clear panel
        if (this.#panel) {
            this.#panel.update(null);
        }
    }

    /**
     * Set panel instance
     * @public
     * @param {PerformanceEstimationPanel} panel - Panel instance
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
     * @returns {Object|null} Performance metrics
     */
    getMetrics() {
        return this.#metrics;
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.PerformanceEstimationPlugin = PerformanceEstimationPlugin;
    console.log('PerformanceEstimationPlugin class loaded successfully');
} else {
    console.error('Window object not available for PerformanceEstimationPlugin');
}

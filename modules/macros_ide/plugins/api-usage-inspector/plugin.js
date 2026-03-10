/**
 * TASK-129-P2: API Usage Inspector Plugin
 *
 * @fileoverview Debug plugin analyzing OnlyOffice API usage patterns and frequency
 * @description Tracks API call frequency, categorizes by API type (ApiRange, ApiWorksheet, etc.),
 * identifies most-used APIs, and provides usage insights for optimization.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1770-1960)
 * - Base Class: modules/macros_ide/scripts/core/plugin-base.js
 * - Panel: modules/macros_ide/plugins/api-usage-inspector/panel.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PluginBase: Base class for lifecycle and event handling
 * - AnalysisCoordinator: For analysis data
 *
 * @module APIUsageInspectorPlugin
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P2
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P2: Phase 2 Second Plugin
 */

/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * API Usage Inspector Plugin
 *
 * @class APIUsageInspectorPlugin
 * @extends PluginBase
 * @description Analyzes and reports OnlyOffice API usage patterns, frequency, and optimization insights.
 *
 * Features:
 * - Tracks API call frequency (count per API method)
 * - Categorizes by API type (Api, ApiRange, ApiWorksheet, ApiChart, etc.)
 * - Identifies most-used APIs (top 10 list)
 * - Detects usage patterns (chained calls, repeated patterns)
 * - Provides optimization suggestions
 *
 * Analysis Metrics:
 * - Total API calls: Count of all API invocations
 * - Unique APIs: Count of distinct API methods used
 * - API categories: Distribution across OnlyOffice API namespaces
 * - Top APIs: Most frequently called methods
 * - Call patterns: Sequential API usage patterns
 *
 * Performance:
 * - Target: <30ms per analysis
 * - Uses efficient Map-based frequency counting
 * - Incremental pattern detection
 *
 * @example
 * const plugin = new APIUsageInspectorPlugin(coordinator, featureFlags);
 * await plugin.initialize();
 * // Plugin automatically receives analysis events
 * // and updates usage statistics when enabled
 */
class APIUsageInspectorPlugin extends PluginBase {
    /**
     * API call frequency map (API name → count)
     * @private
     * @type {Map<string, number>}
     */
    #frequencyMap = new Map();

    /**
     * API category distribution (category → count)
     * @private
     * @type {Map<string, number>}
     */
    #categoryMap = new Map();

    /**
     * Call sequence history for pattern detection
     * @private
     * @type {Array<string>}
     */
    #callHistory = [];

    /**
     * Detected patterns (pattern → count)
     * @private
     * @type {Map<string, number>}
     */
    #patterns = new Map();

    /**
     * Panel instance for displaying metrics
     * @private
     * @type {APIUsageInspectorPanel|null}
     */
    #panel = null;

    /**
     * Latest usage metrics
     * @private
     * @type {Object|null}
     */
    #metrics = null;

    /**
     * Maximum history size for pattern detection
     * @private
     * @type {number}
     */
    #maxHistorySize = 100;

    /**
     * Creates a new APIUsageInspectorPlugin instance
     * @param {AnalysisCoordinator} coordinator - Analysis coordinator instance
     * @param {FeatureFlags} featureFlags - Feature flags instance
     * @throws {Error} When required parameters are missing
     */
    constructor(coordinator, featureFlags) {
        super('api-usage-inspector', 'API Usage Inspector', coordinator, featureFlags);
        window.debug?.debug('APIUsageInspectorPlugin', 'Plugin instance created');
    }

    /**
     * Initialize plugin
     * @async
     * @override
     * @returns {Promise<void>}
     */
    async initialize() {
        await super.initialize();
        this.#resetMetrics();
        window.debug?.info('APIUsageInspectorPlugin', 'Initialized successfully');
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
            window.debug?.warn('APIUsageInspectorPlugin', 'Invalid analysis data');
            return;
        }

        const startTime = performance.now();

        try {
            const apiCalls = data.analysis.apiCalls || [];

            // Update frequency map
            this.#updateFrequency(apiCalls);

            // Update category distribution
            this.#updateCategories(apiCalls);

            // Update call history and detect patterns
            this.#updatePatterns(apiCalls);

            // Calculate metrics
            const metrics = this.#calculateMetrics();
            this.#metrics = metrics;

            // Update panel if available
            if (this.#panel) {
                this.#panel.update(metrics);
            }

            const duration = performance.now() - startTime;
            window.debug?.info('APIUsageInspectorPlugin', `Usage analyzed in ${duration.toFixed(2)}ms`, metrics);

        } catch (error) {
            window.debug?.error('APIUsageInspectorPlugin', 'Error processing analysis:', error);
        }
    }

    /**
     * Update frequency map with new API calls
     * @private
     * @param {Array<string>} apiCalls - API calls from analysis
     * @returns {void}
     */
    #updateFrequency(apiCalls) {
        apiCalls.forEach(apiCall => {
            const currentCount = this.#frequencyMap.get(apiCall) || 0;
            this.#frequencyMap.set(apiCall, currentCount + 1);
        });
    }

    /**
     * Update category distribution map
     * @private
     * @param {Array<string>} apiCalls - API calls from analysis
     * @returns {void}
     */
    #updateCategories(apiCalls) {
        apiCalls.forEach(apiCall => {
            const category = this.#extractCategory(apiCall);
            const currentCount = this.#categoryMap.get(category) || 0;
            this.#categoryMap.set(category, currentCount + 1);
        });
    }

    /**
     * Extract API category from call name
     * @private
     * @param {string} apiCall - Full API call (e.g., "Api.GetActiveSheet")
     * @returns {string} Category name (e.g., "Api")
     */
    #extractCategory(apiCall) {
        // Extract first part before dot or return full name
        const match = apiCall.match(/^([A-Za-z]+)\./);
        return match ? match[1] : apiCall;
    }

    /**
     * Update call history and detect patterns
     * @private
     * @param {Array<string>} apiCalls - API calls from analysis
     * @returns {void}
     */
    #updatePatterns(apiCalls) {
        // Add new calls to history
        this.#callHistory.push(...apiCalls);

        // Trim history if too large
        if (this.#callHistory.length > this.#maxHistorySize) {
            this.#callHistory = this.#callHistory.slice(-this.#maxHistorySize);
        }

        // Detect sequential patterns (pairs of consecutive calls)
        for (let i = 0; i < apiCalls.length - 1; i++) {
            const pattern = `${apiCalls[i]} → ${apiCalls[i + 1]}`;
            const currentCount = this.#patterns.get(pattern) || 0;
            this.#patterns.set(pattern, currentCount + 1);
        }
    }

    /**
     * Calculate usage metrics
     * @private
     * @returns {Object} Usage metrics
     */
    #calculateMetrics() {
        // Total API calls
        const totalCalls = Array.from(this.#frequencyMap.values()).reduce((sum, count) => sum + count, 0);

        // Unique APIs
        const uniqueAPIs = this.#frequencyMap.size;

        // Top 10 most-used APIs
        const topAPIs = Array.from(this.#frequencyMap.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([api, count]) => ({ api, count, percentage: Math.round((count / totalCalls) * 100) }));

        // Category distribution
        const categories = Array.from(this.#categoryMap.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([category, count]) => ({ category, count, percentage: Math.round((count / totalCalls) * 100) }));

        // Top patterns (limit to 5)
        const topPatterns = Array.from(this.#patterns.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([pattern, count]) => ({ pattern, count }));

        // Calculate diversity score (0-100, higher = more diverse API usage)
        const diversityScore = uniqueAPIs > 0
            ? Math.min(100, Math.round((uniqueAPIs / totalCalls) * 100))
            : 0;

        // Generate insights
        const insights = this.#generateInsights(totalCalls, uniqueAPIs, topAPIs, categories);

        return {
            totalCalls,
            uniqueAPIs,
            topAPIs,
            categories,
            topPatterns,
            diversityScore,
            insights,
            timestamp: Date.now()
        };
    }

    /**
     * Generate usage insights and suggestions
     * @private
     * @param {number} totalCalls - Total API calls
     * @param {number} uniqueAPIs - Unique API count
     * @param {Array} topAPIs - Top API list
     * @param {Array} categories - Category distribution
     * @returns {Array<string>} Insight messages
     */
    #generateInsights(totalCalls, uniqueAPIs, topAPIs, categories) {
        const insights = [];

        // Insight 1: API diversity
        if (uniqueAPIs === 1 && totalCalls > 5) {
            insights.push('⚠️ Low API diversity: Consider using more OnlyOffice API methods');
        } else if (uniqueAPIs > 10) {
            insights.push('✓ Good API diversity: Using wide range of OnlyOffice features');
        }

        // Insight 2: Top API dominance
        if (topAPIs.length > 0 && topAPIs[0].percentage > 50) {
            insights.push(`⚠️ Heavy reliance on ${topAPIs[0].api} (${topAPIs[0].percentage}% of calls)`);
        }

        // Insight 3: Category focus
        if (categories.length === 1) {
            insights.push(`ℹ️ Focused on ${categories[0].category} API only`);
        } else if (categories.length > 5) {
            insights.push('✓ Multi-category usage: Leveraging diverse OnlyOffice capabilities');
        }

        // Insight 4: Total API usage
        if (totalCalls < 5) {
            insights.push('ℹ️ Light API usage: Add more OnlyOffice API calls for richer functionality');
        } else if (totalCalls > 50) {
            insights.push('✓ Heavy API usage: Complex macro with extensive OnlyOffice integration');
        }

        return insights;
    }

    /**
     * Reset all metrics
     * @private
     * @returns {void}
     */
    #resetMetrics() {
        this.#frequencyMap.clear();
        this.#categoryMap.clear();
        this.#callHistory = [];
        this.#patterns.clear();
        this.#metrics = null;
    }

    /**
     * Handle plugin enabled
     * @override
     * @returns {void}
     */
    onEnable() {
        window.debug?.info('APIUsageInspectorPlugin', 'Plugin enabled');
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
        window.debug?.info('APIUsageInspectorPlugin', 'Plugin disabled');
        // Clear panel
        if (this.#panel) {
            this.#panel.update(null);
        }
    }

    /**
     * Set panel instance
     * @public
     * @param {APIUsageInspectorPanel} panel - Panel instance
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
     * @returns {Object|null} Usage metrics
     */
    getMetrics() {
        return this.#metrics;
    }

    /**
     * Clear all accumulated data
     * @public
     * @returns {void}
     */
    clearData() {
        this.#resetMetrics();
        if (this.#panel) {
            this.#panel.update(null);
        }
        window.debug?.info('APIUsageInspectorPlugin', 'Data cleared');
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.APIUsageInspectorPlugin = APIUsageInspectorPlugin;
    console.log('APIUsageInspectorPlugin class loaded successfully');
} else {
    console.error('Window object not available for APIUsageInspectorPlugin');
}

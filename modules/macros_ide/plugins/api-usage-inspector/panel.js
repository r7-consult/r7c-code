/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129-P2: API Usage Inspector Panel UI
 *
 * @fileoverview UI panel displaying API usage statistics and insights
 * @description Shows API call frequency, category distribution, top APIs,
 * usage patterns, and optimization suggestions.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1770-1960)
 * - Base Class: modules/macros_ide/scripts/ui/panel-base.js
 * - Plugin: modules/macros_ide/plugins/api-usage-inspector/plugin.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PanelBase: Base class for panel lifecycle
 * - DOM: For panel rendering
 *
 * @module APIUsageInspectorPanel
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P2
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P2: Phase 2 Second Plugin
 */

/**
 * API Usage Inspector Panel
 *
 * @class APIUsageInspectorPanel
 * @extends PanelBase
 * @description Displays comprehensive API usage analytics with insights.
 *
 * Display Sections:
 * - Summary: Total calls, unique APIs, diversity score
 * - Top APIs: Most frequently used methods with bar charts
 * - Categories: Distribution across API namespaces
 * - Patterns: Common sequential API call patterns
 * - Insights: Actionable suggestions for optimization
 *
 * Visual Elements:
 * - Bar charts for frequency visualization
 * - Percentage badges
 * - Color-coded insights (success/warning/info)
 * - Expandable sections
 *
 * @example
 * const panel = new APIUsageInspectorPanel();
 * panel.mount(document.getElementById('api-inspector-panel'));
 * panel.show();
 * panel.update({
 *   totalCalls: 42,
 *   uniqueAPIs: 15,
 *   topAPIs: [...],
 *   categories: [...],
 *   insights: [...]
 * });
 */
class APIUsageInspectorPanel extends PanelBase {
    /**
     * Current metrics
     * @private
     * @type {Object|null}
     */
    #metrics = null;

    /**
     * Creates a new APIUsageInspectorPanel instance
     */
    constructor() {
        super();
        window.debug?.debug('APIUsageInspectorPanel', 'Panel instance created');
    }

    /**
     * Get panel HTML
     * @override
     * @returns {string} HTML string
     */
    getHTML() {
        if (!this.#metrics) {
            return this.#getEmptyStateHTML();
        }

        const { totalCalls, uniqueAPIs, topAPIs, categories, topPatterns, diversityScore, insights } = this.#metrics;

        return `
            <div class="api-usage-panel">
                <h3 class="panel-title">API Usage Inspector</h3>

                <!-- Summary Section -->
                <div class="usage-summary">
                    <div class="summary-card">
                        <div class="summary-value">${totalCalls}</div>
                        <div class="summary-label">Total API Calls</div>
                    </div>
                    <div class="summary-card">
                        <div class="summary-value">${uniqueAPIs}</div>
                        <div class="summary-label">Unique APIs</div>
                    </div>
                    <div class="summary-card">
                        <div class="summary-value">${diversityScore}%</div>
                        <div class="summary-label">Diversity Score</div>
                    </div>
                </div>

                <!-- Top APIs Section -->
                <div class="section">
                    <h4 class="section-title">Top APIs</h4>
                    <div class="top-apis-list">
                        ${this.#renderTopAPIs(topAPIs)}
                    </div>
                </div>

                <!-- Categories Section -->
                <div class="section">
                    <h4 class="section-title">API Categories</h4>
                    <div class="categories-list">
                        ${this.#renderCategories(categories)}
                    </div>
                </div>

                <!-- Patterns Section -->
                ${topPatterns.length > 0 ? `
                <div class="section">
                    <h4 class="section-title">Common Patterns</h4>
                    <div class="patterns-list">
                        ${this.#renderPatterns(topPatterns)}
                    </div>
                </div>
                ` : ''}

                <!-- Insights Section -->
                ${insights.length > 0 ? `
                <div class="section insights-section">
                    <h4 class="section-title">Insights & Suggestions</h4>
                    <div class="insights-list">
                        ${this.#renderInsights(insights)}
                    </div>
                </div>
                ` : ''}
            </div>
        `;
    }

    /**
     * Render top APIs list with bar charts
     * @private
     * @param {Array} topAPIs - Top API list
     * @returns {string} HTML string
     */
    #renderTopAPIs(topAPIs) {
        if (!topAPIs || topAPIs.length === 0) {
            return '<div class="empty-message">No API calls detected</div>';
        }

        return topAPIs.map((item, index) => `
            <div class="api-item">
                <div class="api-rank">${index + 1}</div>
                <div class="api-details">
                    <div class="api-name">${this.#escapeHTML(item.api)}</div>
                    <div class="api-bar">
                        <div class="bar-fill" style="width: ${item.percentage}%"></div>
                    </div>
                    <div class="api-stats">
                        <span class="api-count">${item.count} calls</span>
                        <span class="api-percent">${item.percentage}%</span>
                    </div>
                </div>
            </div>
        `).join('');
    }

    /**
     * Render category distribution
     * @private
     * @param {Array} categories - Category list
     * @returns {string} HTML string
     */
    #renderCategories(categories) {
        if (!categories || categories.length === 0) {
            return '<div class="empty-message">No categories detected</div>';
        }

        return categories.map(item => `
            <div class="category-item">
                <div class="category-name">${this.#escapeHTML(item.category)}</div>
                <div class="category-bar">
                    <div class="bar-fill" style="width: ${item.percentage}%"></div>
                </div>
                <div class="category-stats">
                    <span class="category-count">${item.count}</span>
                    <span class="category-percent">${item.percentage}%</span>
                </div>
            </div>
        `).join('');
    }

    /**
     * Render common patterns
     * @private
     * @param {Array} patterns - Pattern list
     * @returns {string} HTML string
     */
    #renderPatterns(patterns) {
        return patterns.map(item => `
            <div class="pattern-item">
                <div class="pattern-text">${this.#escapeHTML(item.pattern)}</div>
                <div class="pattern-count">${item.count}x</div>
            </div>
        `).join('');
    }

    /**
     * Render insights with icons
     * @private
     * @param {Array} insights - Insight messages
     * @returns {string} HTML string
     */
    #renderInsights(insights) {
        return insights.map(insight => {
            const type = this.#getInsightType(insight);
            return `
                <div class="insight-item insight-${type}">
                    <span class="insight-icon">${this.#getInsightIcon(type)}</span>
                    <span class="insight-text">${this.#escapeHTML(insight)}</span>
                </div>
            `;
        }).join('');
    }

    /**
     * Get insight type from message
     * @private
     * @param {string} insight - Insight message
     * @returns {string} Insight type (success/warning/info)
     */
    #getInsightType(insight) {
        if (insight.startsWith('✓')) return 'success';
        if (insight.startsWith('⚠️')) return 'warning';
        return 'info';
    }

    /**
     * Get insight icon
     * @private
     * @param {string} type - Insight type
     * @returns {string} Icon character
     */
    #getInsightIcon(type) {
        switch (type) {
            case 'success': return '✓';
            case 'warning': return '⚠';
            case 'info': return 'ℹ';
            default: return '●';
        }
    }

    /**
     * Escape HTML to prevent XSS
     * @private
     * @param {string} text - Text to escape
     * @returns {string} Escaped text
     */
    #escapeHTML(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Get empty state HTML
     * @private
     * @returns {string} HTML string
     */
    #getEmptyStateHTML() {
        return `
            <div class="api-usage-panel empty-state">
                <h3 class="panel-title">API Usage Inspector</h3>
                <div class="empty-message">
                    <p>No API usage data available.</p>
                    <p class="empty-hint">Write code with OnlyOffice API calls to see analysis.</p>
                </div>
            </div>
        `;
    }

    /**
     * Handle panel update
     * @override
     * @param {Object|null} data - Usage metrics
     * @returns {void}
     */
    onUpdate(data) {
        this.#metrics = data;
        this.refresh();
    }
}

// Register CSS for panel
if (typeof document !== 'undefined') {
    const style = document.createElement('style');
    style.textContent = `
        .api-usage-panel {
            padding: 16px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
            background: var(--background-color, #fff);
            border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
        }

        .api-usage-panel .panel-title {
            margin: 0 0 16px 0;
            font-size: 18px;
            font-weight: 600;
            color: var(--text-color, #333);
        }

        /* Summary Cards */
        .usage-summary {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 12px;
            margin-bottom: 20px;
        }

        .summary-card {
            text-align: center;
            padding: 16px;
            background: rgba(0, 123, 255, 0.05);
            border-radius: 8px;
            border: 1px solid rgba(0, 123, 255, 0.2);
        }

        .summary-value {
            font-size: 28px;
            font-weight: bold;
            color: #007bff;
            line-height: 1;
        }

        .summary-label {
            font-size: 12px;
            margin-top: 4px;
            color: var(--text-color, #666);
        }

        /* Sections */
        .section {
            margin-bottom: 20px;
        }

        .section-title {
            margin: 0 0 12px 0;
            font-size: 14px;
            font-weight: 600;
            color: var(--text-color, #555);
            text-transform: uppercase;
            letter-spacing: 0.5px;
        }

        /* Top APIs List */
        .top-apis-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .api-item {
            display: flex;
            align-items: center;
            gap: 12px;
        }

        .api-rank {
            width: 20px;
            height: 20px;
            display: flex;
            align-items: center;
            justify-content: center;
            background: var(--vscode-badge-background, #3a3d41);
            color: var(--vscode-badge-foreground, #d4d4d4);
            border: 1px solid var(--vscode-editorWidget-border, #3c3c3c);
            border-radius: 50%;
            font-size: 12px;
            font-weight: 600;
            line-height: 1;
            flex-shrink: 0;
        }

        .api-details {
            flex: 1;
        }

        .api-name {
            font-size: 13px;
            font-weight: 500;
            color: var(--text-color, #333);
            margin-bottom: 4px;
            font-family: 'Monaco', 'Courier New', monospace;
        }

        .api-bar {
            height: 6px;
            background: rgba(0, 0, 0, 0.1);
            border-radius: 3px;
            overflow: hidden;
            margin-bottom: 4px;
        }

        .bar-fill { height: 100%; background: var(--vscode-focusBorder, #0e639c); transition: width 300ms ease; }

        .api-stats {
            display: flex;
            justify-content: space-between;
            font-size: 11px;
            color: var(--text-color, #666);
        }

        .api-count {
            font-weight: 500;
        }

        .api-percent { font-weight: 600; color: var(--vscode-focusBorder, #0e639c); }

        /* Categories */
        .categories-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .category-item {
            display: flex;
            align-items: center;
            gap: 12px;
        }

        .category-name {
            min-width: 120px;
            font-size: 13px;
            font-weight: 500;
            color: var(--text-color, #333);
        }

        .category-bar {
            flex: 1;
            height: 6px;
            background: rgba(0, 0, 0, 0.1);
            border-radius: 3px;
            overflow: hidden;
        }

        .category-bar .bar-fill {
            background: linear-gradient(90deg, #28a745, #20c997);
        }

        .category-stats {
            display: flex;
            gap: 8px;
            font-size: 11px;
        }

        .category-count {
            color: var(--text-color, #666);
        }

        .category-percent {
            font-weight: 600;
            color: #28a745;
        }

        /* Patterns */
        .patterns-list {
            display: flex;
            flex-direction: column;
            gap: 6px;
        }

        .pattern-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 8px 12px;
            background: rgba(255, 193, 7, 0.08);
            border-left: 3px solid #ffc107;
            border-radius: 4px;
        }

        .pattern-text {
            font-size: 12px;
            font-family: 'Monaco', 'Courier New', monospace;
            color: var(--text-color, #333);
        }

        .pattern-count {
            font-size: 12px;
            font-weight: 600;
            color: #ffc107;
        }

        /* Insights */
        .insights-section {
            border-top: 1px solid rgba(0, 0, 0, 0.1);
            padding-top: 16px;
        }

        .insights-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .insight-item {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            padding: 10px;
            border-radius: 4px;
            font-size: 13px;
        }

        .insight-icon {
            font-size: 16px;
            line-height: 1;
        }

        .insight-text {
            flex: 1;
            line-height: 1.4;
        }

        .insight-success {
            background: rgba(40, 167, 69, 0.08);
            border-left: 3px solid #28a745;
            color: #155724;
        }

        .insight-success .insight-icon {
            color: #28a745;
        }

        .insight-warning {
            background: rgba(255, 193, 7, 0.08);
            border-left: 3px solid #ffc107;
            color: #856404;
        }

        .insight-warning .insight-icon {
            color: #ffc107;
        }

        .insight-info {
            background: rgba(0, 123, 255, 0.08);
            border-left: 3px solid #007bff;
            color: #004085;
        }

        .insight-info .insight-icon {
            color: #007bff;
        }

        /* Empty State */
        .empty-state {
            text-align: center;
            padding: 32px 16px;
        }

        .empty-message {
            margin-top: 16px;
        }

        .empty-message p {
            margin: 8px 0;
            color: var(--text-color, #999);
        }

        .empty-hint {
            font-size: 13px;
            font-style: italic;
        }
    `;
    if (!document.getElementById('api-usage-panel-css')) { style.id = 'api-usage-panel-css'; document.head.appendChild(style) }
}

// Global registration
if (typeof window !== 'undefined') {
    window.APIUsageInspectorPanel = APIUsageInspectorPanel;
    console.log('APIUsageInspectorPanel class loaded successfully');
} else {
    console.error('Window object not available for APIUsageInspectorPanel');
}

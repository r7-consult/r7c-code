/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129-P3: Performance Estimation Panel UI
 *
 * @fileoverview UI panel displaying performance metrics and optimization suggestions
 * @description Shows estimated execution time, complexity score, bottlenecks,
 * performance grade, and actionable optimization recommendations.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1960-2150)
 * - Base Class: modules/macros_ide/scripts/ui/panel-base.js
 * - Plugin: modules/macros_ide/plugins/performance-estimation/plugin.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PanelBase: Base class for panel lifecycle
 * - DOM: For panel rendering
 *
 * @module PerformanceEstimationPanel
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P3
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P3: Phase 3 Third Plugin
 */

/**
 * Performance Estimation Panel
 *
 * @class PerformanceEstimationPanel
 * @extends PanelBase
 * @description Displays macro performance estimation with visual indicators.
 *
 * Display Sections:
 * - Performance Grade: Large letter grade (A-F) with color
 * - Summary: Total time, calls, average time, complexity score
 * - Bottlenecks: Top 5 most expensive operations with time bars
 * - Cost Distribution: Breakdown by cost category (pie chart style)
 * - Suggestions: Optimization recommendations
 *
 * Color Coding:
 * - Grade A (Green): Excellent performance
 * - Grade B (Light Green): Good performance
 * - Grade C (Yellow): Acceptable performance
 * - Grade D (Orange): Poor performance
 * - Grade F (Red): Very poor performance
 *
 * @example
 * const panel = new PerformanceEstimationPanel();
 * panel.mount(document.getElementById('performance-panel'));
 * panel.show();
 * panel.update({
 *   totalEstimatedMs: 250,
 *   grade: 'B',
 *   complexityScore: 45,
 *   bottlenecks: [...],
 *   suggestions: [...]
 * });
 */
class PerformanceEstimationPanel extends PanelBase {
    /**
     * Current metrics
     * @private
     * @type {Object|null}
     */
    #metrics = null;

    /**
     * Creates a new PerformanceEstimationPanel instance
     */
    constructor() {
        super();
        window.debug?.debug('PerformanceEstimationPanel', 'Panel instance created');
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

        const { totalEstimatedMs, totalCalls, averageMs, complexityScore, bottlenecks, byCostCategory, suggestions, grade } = this.#metrics;
        const gradeClass = this.#getGradeClass(grade);
        const gradeColor = this.#getGradeColor(grade);

        return `
            <div class="performance-panel">
                <h3 class="panel-title">Performance Estimation</h3>

                <!-- Performance Grade -->
                <div class="performance-grade ${gradeClass}">
                    <div class="grade-letter">${grade}</div>
                    <div class="grade-label">Performance Grade</div>
                </div>

                <!-- Summary Section -->
                <div class="performance-summary">
                    <div class="summary-item">
                        <div class="summary-value">${totalEstimatedMs}ms</div>
                        <div class="summary-label">Est. Total Time</div>
                    </div>
                    <div class="summary-item">
                        <div class="summary-value">${averageMs}ms</div>
                        <div class="summary-label">Avg. Per Call</div>
                    </div>
                    <div class="summary-item">
                        <div class="summary-value">${complexityScore}/100</div>
                        <div class="summary-label">Complexity</div>
                    </div>
                </div>

                <!-- Bottlenecks Section -->
                ${bottlenecks.length > 0 ? `
                <div class="section">
                    <h4 class="section-title">Performance Bottlenecks</h4>
                    <div class="bottlenecks-list">
                        ${this.#renderBottlenecks(bottlenecks)}
                    </div>
                </div>
                ` : ''}

                <!-- Cost Distribution Section -->
                <div class="section">
                    <h4 class="section-title">Cost Distribution</h4>
                    <div class="cost-distribution">
                        ${this.#renderCostDistribution(byCostCategory, totalCalls)}
                    </div>
                </div>

                <!-- Suggestions Section -->
                ${suggestions.length > 0 ? `
                <div class="section suggestions-section">
                    <h4 class="section-title">Optimization Tips</h4>
                    <div class="suggestions-list">
                        ${this.#renderSuggestions(suggestions)}
                    </div>
                </div>
                ` : ''}
            </div>
        `;
    }

    /**
     * Render bottlenecks list
     * @private
     * @param {Array} bottlenecks - Bottleneck operations
     * @returns {string} HTML string
     */
    #renderBottlenecks(bottlenecks) {
        const maxMs = bottlenecks.length > 0 ? bottlenecks[0].estimatedMs : 1;

        return bottlenecks.map((item, index) => {
            const percentage = Math.round((item.estimatedMs / maxMs) * 100);
            const categoryClass = `cost-${item.category}`;

            return `
                <div class="bottleneck-item">
                    <div class="bottleneck-rank">${index + 1}</div>
                    <div class="bottleneck-details">
                        <div class="bottleneck-name">${this.#escapeHTML(item.api)}</div>
                        <div class="bottleneck-bar">
                            <div class="bar-fill ${categoryClass}" style="width: ${percentage}%"></div>
                        </div>
                        <div class="bottleneck-time">${item.estimatedMs}ms</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Render cost distribution
     * @private
     * @param {Object} byCostCategory - Cost category counts
     * @param {number} totalCalls - Total API calls
     * @returns {string} HTML string
     */
    #renderCostDistribution(byCostCategory, totalCalls) {
        const categories = [
            { key: 'cheap', label: 'Cheap (≤5ms)', color: '#28a745' },
            { key: 'moderate', label: 'Moderate (≤50ms)', color: '#ffc107' },
            { key: 'expensive', label: 'Expensive (≤200ms)', color: '#fd7e14' },
            { key: 'very-expensive', label: 'Very Expensive (>200ms)', color: '#dc3545' }
        ];

        return categories.map(cat => {
            const count = byCostCategory[cat.key] || 0;
            const percentage = totalCalls > 0 ? Math.round((count / totalCalls) * 100) : 0;

            return `
                <div class="cost-item">
                    <div class="cost-label">
                        <span class="cost-dot" style="background: ${cat.color}"></span>
                        ${cat.label}
                    </div>
                    <div class="cost-bar">
                        <div class="bar-fill" style="width: ${percentage}%; background: ${cat.color}"></div>
                    </div>
                    <div class="cost-stats">
                        <span class="cost-count">${count}</span>
                        <span class="cost-percent">${percentage}%</span>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Render suggestions
     * @private
     * @param {Array} suggestions - Suggestion messages
     * @returns {string} HTML string
     */
    #renderSuggestions(suggestions) {
        return suggestions.map(suggestion => {
            const type = this.#getSuggestionType(suggestion);
            return `
                <div class="suggestion-item suggestion-${type}">
                    <span class="suggestion-icon">${this.#getSuggestionIcon(type)}</span>
                    <span class="suggestion-text">${this.#escapeHTML(suggestion)}</span>
                </div>
            `;
        }).join('');
    }

    /**
     * Get suggestion type from message
     * @private
     * @param {string} suggestion - Suggestion message
     * @returns {string} Suggestion type
     */
    #getSuggestionType(suggestion) {
        if (suggestion.startsWith('✓')) return 'success';
        if (suggestion.startsWith('⚠️')) return 'warning';
        return 'info';
    }

    /**
     * Get suggestion icon
     * @private
     * @param {string} type - Suggestion type
     * @returns {string} Icon character
     */
    #getSuggestionIcon(type) {
        switch (type) {
            case 'success': return '✓';
            case 'warning': return '⚠';
            case 'info': return 'ℹ';
            default: return '●';
        }
    }

    /**
     * Get grade CSS class
     * @private
     * @param {string} grade - Performance grade
     * @returns {string} CSS class name
     */
    #getGradeClass(grade) {
        switch (grade) {
            case 'A': return 'grade-a';
            case 'B': return 'grade-b';
            case 'C': return 'grade-c';
            case 'D': return 'grade-d';
            case 'F': return 'grade-f';
            default: return 'grade-c';
        }
    }

    /**
     * Get grade color
     * @private
     * @param {string} grade - Performance grade
     * @returns {string} Color value
     */
    #getGradeColor(grade) {
        switch (grade) {
            case 'A': return '#28a745';
            case 'B': return '#5cb85c';
            case 'C': return '#ffc107';
            case 'D': return '#fd7e14';
            case 'F': return '#dc3545';
            default: return '#6c757d';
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
            <div class="performance-panel empty-state">
                <h3 class="panel-title">Performance Estimation</h3>
                <div class="empty-message">
                    <p>No performance data available.</p>
                    <p class="empty-hint">Write code with API calls to see performance estimation.</p>
                </div>
            </div>
        `;
    }

    /**
     * Handle panel update
     * @override
     * @param {Object|null} data - Performance metrics
     * @returns {void}
     */
    onUpdate(data) {
        this.#metrics = data;
        this.refresh();
    }
}

// Register CSS for panel
if (typeof document !== 'undefined') {
    // Base panel styles (guard against duplicate injection)
    if (!document.getElementById('perf-panel-css')) {
      const style = document.createElement('style');
      style.id = 'perf-panel-css'
      style.textContent = `
        .performance-panel {
            padding: 16px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
            background: var(--background-color, #fff);
            border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
        }

        .performance-panel .panel-title {
            margin: 0 0 16px 0;
            font-size: 18px;
            font-weight: 600;
            color: var(--text-color, #333);
        }

        /* Performance Grade */
        .performance-grade {
            text-align: center;
            padding: 24px;
            border-radius: 8px;
            margin-bottom: 20px;
        }

        .grade-letter {
            font-size: 64px;
            font-weight: bold;
            line-height: 1;
        }

        .grade-label {
            font-size: 14px;
            margin-top: 8px;
            opacity: 0.9;
        }

        .grade-a {
            background: rgba(40, 167, 69, 0.1);
            color: #28a745;
        }

        .grade-b {
            background: rgba(92, 184, 92, 0.1);
            color: #5cb85c;
        }

        .grade-c {
            background: rgba(255, 193, 7, 0.1);
            color: #ffc107;
        }

        .grade-d {
            background: rgba(253, 126, 20, 0.1);
            color: #fd7e14;
        }

        .grade-f {
            background: rgba(220, 53, 69, 0.1);
            color: #dc3545;
        }

        /* Summary */
        .performance-summary {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 12px;
            margin-bottom: 20px;
        }

        .summary-item {
            text-align: center;
            padding: 12px;
            background: rgba(0, 0, 0, 0.02);
            border-radius: 6px;
        }

        .summary-value {
            font-size: 20px;
            font-weight: 600;
            color: var(--text-color, #333);
        }

        .summary-label {
            font-size: 11px;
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

        /* Bottlenecks */
        .bottlenecks-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .bottleneck-item {
            display: flex;
            align-items: center;
            gap: 12px;
        }

        .bottleneck-rank {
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

        .bottleneck-details {
            flex: 1;
        }

        .bottleneck-name {
            font-size: 12px;
            font-family: 'Monaco', 'Courier New', monospace;
            color: var(--text-color, #333);
            margin-bottom: 4px;
        }

        .bottleneck-bar {
            height: 6px;
            background: rgba(0, 0, 0, 0.1);
            border-radius: 3px;
            overflow: hidden;
            margin-bottom: 4px;
        }

        .bottleneck-time { font-size: 11px; font-weight: 600; color: var(--vscode-descriptionForeground, #9b9b9b); }

        .cost-cheap { background: #28a745; }
        .cost-moderate { background: #ffc107; }
        .cost-expensive { background: #fd7e14; }
        .cost-very-expensive { background: #dc3545; }

        /* Cost Distribution */
        .cost-distribution {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .cost-item {
            display: grid;
            grid-template-columns: 140px 1fr 60px;
            align-items: center;
            gap: 8px;
        }

        .cost-label {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 12px;
            color: var(--text-color, #666);
        }

        .cost-dot {
            width: 10px;
            height: 10px;
            border-radius: 50%;
        }

        .cost-bar {
            height: 6px;
            background: rgba(0, 0, 0, 0.1);
            border-radius: 3px;
            overflow: hidden;
        }

        .cost-bar .bar-fill {
            height: 100%;
            transition: width 300ms ease;
        }

        .cost-stats {
            display: flex;
            justify-content: space-between;
            font-size: 11px;
        }

        .cost-count {
            color: var(--text-color, #666);
        }

        .cost-percent {
            font-weight: 600;
        }

        /* Suggestions */
        .suggestions-section {
            border-top: 1px solid rgba(0, 0, 0, 0.1);
            padding-top: 16px;
        }

        .suggestions-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .suggestion-item {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            padding: 10px;
            border-radius: 4px;
            font-size: 13px;
        }

        .suggestion-icon {
            font-size: 16px;
            line-height: 1;
        }

        .suggestion-text {
            flex: 1;
            line-height: 1.4;
        }

        .suggestion-success {
            background: rgba(40, 167, 69, 0.08);
            border-left: 3px solid #28a745;
            color: #155724;
        }

        .suggestion-warning {
            background: rgba(255, 193, 7, 0.08);
            border-left: 3px solid #ffc107;
            color: #856404;
        }

        .suggestion-info {
            background: rgba(0, 123, 255, 0.08);
            border-left: 3px solid #007bff;
            color: #004085;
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
      `
      document.head.appendChild(style)
    }

    // VSCode dark theme overrides when embedded in Debug Insights
    // VSCode dark theme overrides when embedded in Debug Insights (guarded)
    if (!document.getElementById('perf-di-css')) {
      const styleDi = document.createElement('style')
      styleDi.id = 'perf-di-css'
      styleDi.textContent = `
      .debug-panels-content .performance-panel { background: var(--vscode-editorWidget-background, #252526) !important; color: var(--vscode-editor-foreground, #d4d4d4) !important; border: 1px solid var(--vscode-editorWidget-border, #3c3c3c) !important; border-radius: 6px; }
      .debug-panels-content .performance-panel .panel-title { font-size: 14px !important; margin: 0 0 8px 0 !important; }
      .debug-panels-content .performance-panel .performance-grade { padding: 12px !important; margin-bottom: 12px !important; }
      .debug-panels-content .performance-panel .grade-letter { font-size: 14px !important; }
      .debug-panels-content .performance-panel .grade-label { font-size: 11px !important; color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .performance-panel .performance-summary { gap: 8px !important; margin-bottom: 10px !important; }
      .debug-panels-content .performance-panel .summary-item { background: rgba(255,255,255,.04) !important; border: 1px solid var(--vscode-editorWidget-border, #3c3c3c) !important; padding: 8px !important; }
      .debug-panels-content .performance-panel .summary-value { font-size: 13px !important; }
      .debug-panels-content .performance-panel .summary-label { font-size: 11px !important; color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .performance-panel .bottleneck-bar { height: 6px !important; background: rgba(255,255,255,.08) !important; }
      .debug-panels-content .performance-panel .bottleneck-time { font-size: 11px !important; color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .performance-panel .cost-bar { background: rgba(255,255,255,.08) !important; }
      .debug-panels-content .performance-panel .cost-stats { font-size: 11px !important; color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .performance-panel .suggestions-section { border-top: 1px solid var(--vscode-editorWidget-border, #3c3c3c) !important; padding-top: 12px !important; }
      /* High-contrast suggestions on dark background */
      .debug-panels-content .performance-panel .suggestion-success { background: color-mix(in srgb, var(--vscode-testing-iconPassed, #3fb950) 12%, transparent) !important; border-left: 3px solid var(--vscode-testing-iconPassed, #3fb950) !important; color: var(--vscode-editor-foreground, #d4d4d4) !important; }
      .debug-panels-content .performance-panel .suggestion-warning { background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 12%, transparent) !important; border-left: 3px solid var(--vscode-editorWarning-foreground, #cca700) !important; color: var(--vscode-editor-foreground, #d4d4d4) !important; }
      .debug-panels-content .performance-panel .suggestion-info { background: color-mix(in srgb, var(--vscode-editorInfo-foreground, #3794ff) 12%, transparent) !important; border-left: 3px solid var(--vscode-editorInfo-foreground, #3794ff) !important; color: var(--vscode-editor-foreground, #d4d4d4) !important; }
      .debug-panels-content .performance-panel .empty-message p { color: var(--vscode-descriptionForeground, #9b9b9b) !important; font-size: 13px !important; }
      `
      document.head.appendChild(styleDi)
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.PerformanceEstimationPanel = PerformanceEstimationPanel;
    console.log('PerformanceEstimationPanel class loaded successfully');
} else {
    console.error('Window object not available for PerformanceEstimationPanel');
}

/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129-P1: Code Coverage Panel UI
 *
 * @fileoverview UI panel displaying code coverage metrics and statistics
 * @description Shows coverage percentage, covered/uncovered lines, API call count
 * with visual progress indicators and color-coded status.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 1580-1770)
 * - Base Class: modules/macros_ide/scripts/ui/panel-base.js
 * - Plugin: modules/macros_ide/plugins/code-coverage-highlighting/plugin.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PanelBase: Base class for panel lifecycle
 * - DOM: For panel rendering
 *
 * @module CodeCoveragePanel
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P1
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P1: Phase 1 First Plugin
 */

/**
 * Code Coverage Panel
 *
 * @class CodeCoveragePanel
 * @extends PanelBase
 * @description Displays code coverage metrics with visual indicators.
 *
 * Display Elements:
 * - Coverage percentage (large number with color)
 * - Progress bar (green/yellow/red based on percentage)
 * - Statistics table (covered/uncovered/total lines, API calls)
 * - Status indicator (Excellent/Good/Fair/Poor)
 *
 * Color Coding:
 * - Green (80-100%): Excellent coverage
 * - Yellow (50-79%): Good coverage
 * - Orange (25-49%): Fair coverage
 * - Red (0-24%): Poor coverage
 *
 * @example
 * const panel = new CodeCoveragePanel();
 * panel.mount(document.getElementById('coverage-panel'));
 * panel.show();
 * panel.update({
 *   totalLines: 50,
 *   coveredLines: 40,
 *   coveragePercent: 80,
 *   apiCalls: 12
 * });
 */
class CodeCoveragePanel extends PanelBase {
    /**
     * Current metrics
     * @private
     * @type {Object|null}
     */
    #metrics = null;

    /**
     * Creates a new CodeCoveragePanel instance
     */
    constructor() {
        super();
        window.debug?.debug('CodeCoveragePanel', 'Panel instance created');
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

        const { coveragePercent, totalLines, coveredLines, uncoveredLines, apiCalls } = this.#metrics;
        const statusClass = this.#getStatusClass(coveragePercent);
        const statusText = this.#getStatusText(coveragePercent);
        const statusColor = this.#getStatusColor(coveragePercent);

        return `
            <div class="code-coverage-panel">
                <h3 class="panel-title">Code Coverage</h3>

                <!-- Coverage Percentage -->
                <div class="coverage-percentage ${statusClass}">
                    <div class="percentage-value">${coveragePercent}%</div>
                    <div class="percentage-label">Coverage</div>
                </div>

                <!-- Progress Bar -->
                <div class="coverage-progress-bar">
                    <div class="progress-fill ${statusClass}" style="width: ${coveragePercent}%"></div>
                </div>

                <!-- Status -->
                <div class="coverage-status" style="color: ${statusColor}">
                    <span class="status-icon">●</span>
                    <span class="status-text">${statusText}</span>
                </div>

                <!-- Statistics Table -->
                <div class="coverage-stats">
                    <div class="stat-row">
                        <span class="stat-label">Covered Lines:</span>
                        <span class="stat-value stat-covered">${coveredLines}</span>
                    </div>
                    <div class="stat-row">
                        <span class="stat-label">Uncovered Lines:</span>
                        <span class="stat-value stat-uncovered">${uncoveredLines}</span>
                    </div>
                    <div class="stat-row">
                        <span class="stat-label">Total Lines:</span>
                        <span class="stat-value">${totalLines}</span>
                    </div>
                    <div class="stat-row stat-separator">
                        <span class="stat-label">API Calls:</span>
                        <span class="stat-value stat-api">${apiCalls}</span>
                    </div>
                </div>

                <!-- Help Text -->
                <div class="coverage-help">
                    <p>Green lines contain API calls. Yellow lines are uncovered.</p>
                </div>
            </div>
        `;
    }

    /**
     * Get empty state HTML
     * @private
     * @returns {string} HTML string
     */
    #getEmptyStateHTML() {
        return `
            <div class="code-coverage-panel empty-state">
                <h3 class="panel-title">Code Coverage</h3>
                <div class="empty-message">
                    <p>No coverage data available.</p>
                    <p class="empty-hint">Write some code with API calls to see coverage.</p>
                </div>
            </div>
        `;
    }

    /**
     * Handle panel update
     * @override
     * @param {Object|null} data - Coverage metrics
     * @returns {void}
     */
    onUpdate(data) {
        this.#metrics = data;
        this.refresh();
    }

    /**
     * Get status CSS class based on coverage percentage
     * @private
     * @param {number} percent - Coverage percentage
     * @returns {string} CSS class name
     */
    #getStatusClass(percent) {
        if (percent >= 80) return 'status-excellent';
        if (percent >= 50) return 'status-good';
        if (percent >= 25) return 'status-fair';
        return 'status-poor';
    }

    /**
     * Get status text based on coverage percentage
     * @private
     * @param {number} percent - Coverage percentage
     * @returns {string} Status text
     */
    #getStatusText(percent) {
        if (percent >= 80) return 'Excellent Coverage';
        if (percent >= 50) return 'Good Coverage';
        if (percent >= 25) return 'Fair Coverage';
        return 'Poor Coverage';
    }

    /**
     * Get status color based on coverage percentage
     * @private
     * @param {number} percent - Coverage percentage
     * @returns {string} CSS color value
     */
    #getStatusColor(percent) {
        if (percent >= 80) return '#28a745';
        if (percent >= 50) return '#ffc107';
        if (percent >= 25) return '#fd7e14';
        return '#dc3545';
    }
}

// Register CSS for panel
if (typeof document !== 'undefined') {
    const style = document.createElement('style');
    style.textContent = `
        .code-coverage-panel { padding: 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif; background: var(--background-color, #fff); border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }

        .code-coverage-panel .panel-title {
            margin: 0 0 16px 0;
            font-size: 18px;
            font-weight: 600;
            color: var(--text-color, #333);
        }

        /* Coverage Percentage Display */
        .coverage-percentage { text-align:center; padding: 16px; border-radius: 8px; margin-bottom: 12px; }

        .percentage-value { font-size: 40px; font-weight: 700; line-height: 1; }

        .percentage-label { font-size: 12px; margin-top: 4px; opacity: .8; }

        /* Status Classes */
        .status-excellent { background: rgba(40,167,69,.12); color: #28a745; }
        .status-good { background: rgba(204,167,0,.12); color: #cca700; }
        .status-fair { background: rgba(253,126,20,.12); color: #fd7e14; }
        .status-poor { background: rgba(241,76,76,.12); color: #f14c4c; }

        /* Progress Bar */
        .coverage-progress-bar { width:100%; height: 8px; background: rgba(255,255,255,.08); border-radius: 4px; overflow: hidden; margin-bottom: 12px; }

        .progress-fill {
            height: 100%;
            transition: width 300ms ease;
        }

        .progress-fill.status-excellent {
            background: #28a745;
        }

        .progress-fill.status-good {
            background: #ffc107;
        }

        .progress-fill.status-fair {
            background: #fd7e14;
        }

        .progress-fill.status-poor {
            background: #dc3545;
        }

        /* Status Indicator */
        .coverage-status { display:flex; align-items:center; gap:8px; margin-bottom: 16px; font-weight: 600; }

        .status-icon {
            font-size: 12px;
        }

        /* Statistics Table */
        .coverage-stats { border-top: 1px solid rgba(255,255,255,.06); padding-top: 12px; }

        .stat-row { display:flex; justify-content: space-between; align-items:center; padding: 8px 0; font-size: 13px; }

        .stat-row.stat-separator { border-top: 1px solid rgba(255,255,255,.06); margin-top: 4px; padding-top: 12px; }

        .stat-label { color: #9b9b9b; font-size: 11px; text-transform: uppercase; letter-spacing: .3px; }

        .stat-value { font-weight: 600; color: var(--text-color, #d4d4d4); }

        .stat-covered {
            color: #28a745;
        }

        .stat-uncovered {
            color: #ffc107;
        }

        .stat-api { color: #3794ff; }

        /* Help Text */
        .coverage-help { margin-top: 16px; padding: 12px; background: rgba(55,148,255,.06); border-left: 3px solid #3794ff; border-radius: 4px; }

        .coverage-help p {
            margin: 0;
            font-size: 13px;
            color: var(--text-color, #666);
            line-height: 1.5;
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
    if (!document.getElementById('cov-panel-css')) { style.id = 'cov-panel-css'; document.head.appendChild(style) }

    // VSCode dark theme overrides when embedded in Debug Insights
    const styleDi = document.createElement('style')
    styleDi.textContent = `
      .debug-panels-content .code-coverage-panel { background: var(--vscode-editorWidget-background, #252526) !important; color: var(--vscode-editor-foreground, #d4d4d4) !important; border: 1px solid var(--vscode-editorWidget-border, #3c3c3c) !important; border-radius: 6px; }
      .debug-panels-content .code-coverage-panel .panel-title { font-size: 14px !important; margin: 0 0 8px 0 !important; }
      .debug-panels-content .code-coverage-panel .coverage-percentage { padding: 12px !important; }
      .debug-panels-content .code-coverage-panel .percentage-value { font-size: 14px !important; }
      .debug-panels-content .code-coverage-panel .percentage-label { font-size: 11px !important; color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .code-coverage-panel .coverage-progress-bar { background: rgba(255,255,255,.08) !important; height: 6px !important; }
      .debug-panels-content .code-coverage-panel .coverage-status { color: var(--vscode-editor-foreground, #d4d4d4) !important; }
      .debug-panels-content .code-coverage-panel .stat-label { font-size: 11px !important; color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .code-coverage-panel .stat-value { font-size: 13px !important; }
      .debug-panels-content .code-coverage-panel .coverage-stats { border-top: 1px solid var(--vscode-editorWidget-border, #3c3c3c) !important; }
      .debug-panels-content .code-coverage-panel .stat-row.stat-separator { border-top: 1px solid var(--vscode-editorWidget-border, #3c3c3c) !important; }
      .debug-panels-content .code-coverage-panel .coverage-help { background: rgba(55,148,255,.06) !important; border-left: 3px solid #3794ff !important; }
      .debug-panels-content .code-coverage-panel .coverage-help p { color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .code-coverage-panel .empty-message p { color: var(--vscode-descriptionForeground, #9b9b9b) !important; font-size: 13px !important; }
    `
    if (!document.getElementById('cov-di-css')) { styleDi.id = 'cov-di-css'; document.head.appendChild(styleDi) }
}

// Global registration
if (typeof window !== 'undefined') {
    window.CodeCoveragePanel = CodeCoveragePanel;
    console.log('CodeCoveragePanel class loaded successfully');
} else {
    console.error('Window object not available for CodeCoveragePanel');
}

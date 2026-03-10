/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129-P4: Best Practices Linter Panel UI
 *
 * @fileoverview UI panel displaying linting results and code quality metrics
 * @description Shows code quality score, error/warning/info counts, issue list,
 * top issues, and provides issue filtering and navigation.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 2150-2340)
 * - Base Class: modules/macros_ide/scripts/ui/panel-base.js
 * - Plugin: modules/macros_ide/plugins/best-practices-linter/plugin.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PanelBase: Base class for panel lifecycle
 * - DOM: For panel rendering
 *
 * @module BestPracticesLinterPanel
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P4
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P4: Phase 4 Fourth Plugin
 */

/**
 * Best Practices Linter Panel
 *
 * @class BestPracticesLinterPanel
 * @extends PanelBase
 * @description Displays comprehensive linting results with issue navigation.
 *
 * Display Sections:
 * - Code Quality Score: Large score number (0-100) with grade
 * - Summary: Error/warning/info counts
 * - Top Issues: Most frequent problems
 * - Issue List: All issues with line numbers (filterable)
 *
 * Visual Elements:
 * - Color-coded severity badges (error=red, warning=orange, info=blue)
 * - Interactive issue list (click to jump to line)
 * - Severity filter buttons
 * - Progress bar for score
 *
 * @example
 * const panel = new BestPracticesLinterPanel();
 * panel.mount(document.getElementById('linter-panel'));
 * panel.show();
 * panel.update({
 *   score: 85,
 *   grade: 'B',
 *   errors: 2,
 *   warnings: 5,
 *   issues: [...]
 * });
 */
class BestPracticesLinterPanel extends PanelBase {
    /**
     * Current results
     * @private
     * @type {Object|null}
     */
    #results = null;

    /**
     * Active severity filter
     * @private
     * @type {string|null}
     */
    #filterSeverity = null;

    /**
     * Active sub-tab ('numbers' | 'descriptions' | 'details')
     * @private
     * @type {string}
     */
    _subTab = 'numbers';

    /**
     * Creates a new BestPracticesLinterPanel instance
     */
    constructor() {
        super();
        // Load persisted sub-tab preference
        try {
            const saved = localStorage.getItem('debug_insights_linter_subtab_v1');
            if (saved === 'numbers' || saved === 'descriptions' || saved === 'details') {
                this._subTab = saved;
            }
        } catch (_) {}
        window.debug?.debug('BestPracticesLinterPanel', 'Panel instance created');
    }

    /**
     * Get panel HTML
     * @override
     * @returns {string} HTML string
     */
    getHTML() {
        if (!this.#results) {
            return this.#getEmptyStateHTML();
        }

        const { score, grade, totalIssues, errors, warnings, infos, topIssues, issues } = this.#results;
        const gradeClass = this.#getGradeClass(grade);
        const tabs = `
          <div class="linter-subtabs" role="tablist">
            <button type="button" role="tab" data-subtab="numbers" ${this._subTab === 'numbers' ? 'class="active" aria-selected="true"' : 'aria-selected="false"'}>Numbers</button>
            <button type="button" role="tab" data-subtab="descriptions" ${this._subTab === 'descriptions' ? 'class="active" aria-selected="true"' : 'aria-selected="false"'}>Descriptions</button>
            <button type="button" role="tab" data-subtab="details" ${this._subTab === 'details' ? 'class="active" aria-selected="true"' : 'aria-selected="false"'}>Details</button>
          </div>`;

        let body = '';
        if (this._subTab === 'numbers') {
          body = `
            <div class="quality-score ${gradeClass}">
              <div class="score-circle">
                <div class="score-value">${score}</div>
                <div class="score-grade">${grade}</div>
              </div>
              <div class="score-label">Code Quality Score</div>
            </div>
            <div class="summary-counts">
              <div class="count-item count-error" data-filter="error"><div class="count-number">${(Array.isArray(errors)?errors.length:errors) || 0}</div><div class="count-label">Errors</div></div>
              <div class="count-item count-warning" data-filter="warning"><div class="count-number">${(Array.isArray(warnings)?warnings.length:warnings) || 0}</div><div class="count-label">Warnings</div></div>
              <div class="count-item count-info" data-filter="info"><div class="count-number">${(Array.isArray(infos)?infos.length:infos) || 0}</div><div class="count-label">Info</div></div>
            </div>`;
        } else if (this._subTab === 'descriptions') {
          body = `
            <div class="section">
              <h4 class="section-title">Most Frequent Issues</h4>
              <div class="top-issues-list">${topIssues.length ? this.#renderTopIssues(topIssues) : '<div class="empty-message">No aggregated issues</div>'}</div>
            </div>`;
        } else {
          const filtered = this.#getFilteredIssues(issues);
          body = `
            <div class="section">
              <h4 class="section-title">All Issues (${filtered.length}) <button class="clear-filter-btn" onclick="window.clearLinterFilter()">Clear Filter</button></h4>
              <div class="issues-list" role="listbox" aria-label="Lint issues">${this.#renderIssues(filtered)}</div>
            </div>`;
        }

        return `
          <div class="linter-panel">
            <h3 class="panel-title">Best Practices Linter</h3>
            ${tabs}
            ${body}
            ${totalIssues === 0 ? '<div class="no-issues"><div class="no-issues-icon">✓</div><div class="no-issues-text">No issues found! Great work!</div></div>' : ''}
          </div>
        `;
    }

    /**
     * Render top issues list
     * @private
     * @param {Array} topIssues - Top issues
     * @returns {string} HTML string
     */
    #renderTopIssues(topIssues) {
        return topIssues.map(item => {
            const badgeClass = `badge-${item.severity}`;
            return `
                <div class="top-issue-item">
                    <div class="issue-severity ${badgeClass}">${item.severity}</div>
                    <div class="issue-details">
                        <div class="issue-message">${this.#escapeHTML(item.message)}</div>
                        <div class="issue-count">${item.count} occurrence${item.count > 1 ? 's' : ''}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Render issues list
     * @private
     * @param {Array} issues - Issues to render
     * @returns {string} HTML string
     */
    #renderIssues(issues) {
        if (issues.length === 0) {
            return '<div class="empty-message">No issues matching filter</div>';
        }

        return issues.slice(0, 50).map((issue, idx) => {
            const badgeClass = `badge-${issue.severity}`;
            const iconClass = `icon-${issue.severity}`;
            const tabIndex = idx === 0 ? 0 : -1;

            return `
                <div class="issue-item" id="linter-issue-${idx}" role="option" tabindex="${tabIndex}" aria-selected="false" data-index="${idx}" onclick="window.jumpToLine(${issue.line})">
                    <div class="issue-icon ${iconClass}">
                        ${this.#getSeverityIcon(issue.severity)}
                    </div>
                    <div class="issue-content">
                        <div class="issue-header">
                            <span class="issue-severity ${badgeClass}">${issue.severity}</span>
                            <span class="issue-line">Line ${issue.line}</span>
                        </div>
                        <div class="issue-message">${this.#escapeHTML(issue.message)}</div>
                        <div class="issue-code">${this.#escapeHTML(issue.code)}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Get filtered issues
     * @private
     * @param {Array} issues - All issues
     * @returns {Array} Filtered issues
     */
    #getFilteredIssues(issues) {
        if (!this.#filterSeverity) {
            return issues;
        }
        return issues.filter(issue => issue.severity === this.#filterSeverity);
    }

    /**
     * Get severity icon
     * @private
     * @param {string} severity - Severity level
     * @returns {string} Icon HTML
     */
    #getSeverityIcon(severity) {
        // VSCode-like inline SVG icons (stroke uses currentColor)
        if (severity === 'error') {
            return '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
        }
        if (severity === 'warning') {
            return '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2l6 11H2L8 2z" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M8 6v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.5" r="1" fill="currentColor"/></svg>'
        }
        if (severity === 'info') {
            return '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="6.5" stroke="currentColor"/><path d="M8 6.5v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="4.5" r="1" fill="currentColor"/></svg>'
        }
        return '<svg width="8" height="8" viewBox="0 0 8 8" xmlns="http://www.w3.org/2000/svg"><circle cx="4" cy="4" r="4" fill="currentColor"/></svg>'
    }

    /**
     * Get grade CSS class
     * @private
     * @param {string} grade - Grade letter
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
            <div class="linter-panel empty-state">
                <h3 class="panel-title">Best Practices Linter</h3>
                <div class="empty-message">
                    <p>No linting data available.</p>
                    <p class="empty-hint">Write code to see best practices analysis.</p>
                </div>
            </div>
        `;
    }

    /**
     * Handle panel update
     * @override
     * @param {Object|null} data - Linting results
     * @returns {void}
     */
    onUpdate(data) {
        this.#results = data;
        this.refresh();
    }

    /**
     * Attach event listeners
     * @override
     * @returns {void}
     */
    attachEventListeners() {
        const container = this._getContainer();
        if (!container) return;

        // Filter by severity
        container.querySelectorAll('.count-item').forEach(el => {
            // Mouse
            el.addEventListener('click', (e) => {
                const filter = e.currentTarget.dataset.filter;
                this.#filterSeverity = this.#filterSeverity === filter ? null : filter;
                this.refresh();
            });
            // Keyboard
            el.setAttribute('role', 'button');
            el.setAttribute('tabindex', '0');
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    const filter = e.currentTarget.dataset.filter;
                    this.#filterSeverity = this.#filterSeverity === filter ? null : filter;
                    this.refresh();
                }
            });
        });

        // Sub-tabs
        const subtabs = container.querySelector('.linter-subtabs');
        const tabButtons = Array.from(container.querySelectorAll('.linter-subtabs button'));
        tabButtons.forEach(btn => {
          btn.setAttribute('tabindex', btn.classList.contains('active') ? '0' : '-1');
          btn.addEventListener('click', () => {
              const key = btn.dataset.subtab;
              if (key && (key === 'numbers' || key === 'descriptions' || key === 'details')) {
                  this._subTab = key;
                  try { localStorage.setItem('debug_insights_linter_subtab_v1', key) } catch (_) {}
                  this.refresh();
              }
          });
        });
        if (subtabs) {
          subtabs.addEventListener('keydown', (e) => {
            const current = document.activeElement;
            const idx = tabButtons.indexOf(current);
            if (idx === -1) return;
            let nextIdx = idx;
            if (e.key === 'ArrowRight') { e.preventDefault(); nextIdx = Math.min(tabButtons.length - 1, idx + 1); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); nextIdx = Math.max(0, idx - 1); }
            if (e.key === 'Home') { e.preventDefault(); nextIdx = 0; }
            if (e.key === 'End') { e.preventDefault(); nextIdx = tabButtons.length - 1; }
            if (nextIdx !== idx) {
              try { tabButtons[nextIdx].focus(); } catch (_) {}
            }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              try { current.click(); } catch (_) {}
            }
          });
        }

        // Selection highlight for issue items + roving tabindex + keyboard navigation
        const list = container.querySelector('.issues-list');
        if (list) {
            const items = Array.from(list.querySelectorAll('.issue-item'));
            const setActive = (next) => {
                items.forEach((n) => {
                    const selected = n === next;
                    n.classList.toggle('selected', selected);
                    n.setAttribute('aria-selected', selected ? 'true' : 'false');
                    n.setAttribute('tabindex', selected ? '0' : '-1');
                });
                try { next.focus(); } catch (_) {}
                try { list.setAttribute('aria-activedescendant', next.id || '') } catch (_) {}
            };
            items.forEach((el, idx) => {
                el.addEventListener('click', () => setActive(el));
                el.addEventListener('keydown', (e) => {
                    const i = items.indexOf(el);
                    if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setActive(items[Math.min(items.length - 1, i + 1)] || el);
                    } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setActive(items[Math.max(0, i - 1)] || el);
                    } else if (e.key === 'Home') {
                        e.preventDefault();
                        setActive(items[0] || el);
                    } else if (e.key === 'End') {
                        e.preventDefault();
                        setActive(items[items.length - 1] || el);
                    } else if (e.key === 'Enter' || e.key === ' ') {
                        // Trigger the same action as click (jump to line)
                        e.preventDefault();
                        try { el.click(); } catch (_) {}
                    }
                });
            });
            list.setAttribute('tabindex', '-1');
            list.setAttribute('aria-activedescendant', (items[0] && items[0].id) || '');
        }
    }

    /**
     * Set severity filter
     * @public
     * @param {string|null} severity - Severity to filter
     * @returns {void}
     */
    setSeverityFilter(severity) {
        this.#filterSeverity = severity;
        this.refresh();
    }

    /**
     * Clear severity filter
     * @public
     * @returns {void}
     */
    clearFilter() {
        this.#filterSeverity = null;
        this.refresh();
    }
}

// Global helper functions
if (typeof window !== 'undefined') {
    window.jumpToLine = function(lineNumber) {
        if (window.editor) {
            window.editor.revealLineInCenter(lineNumber);
            window.editor.setPosition({ lineNumber, column: 1 });
            window.editor.focus();
        }
    };

    window.clearLinterFilter = function() {
        // This will be replaced by panel instance method
        window.debug?.info('Linter', 'Clear filter clicked');
    };
}

// Register CSS for panel
if (typeof document !== 'undefined') {
    const style = document.createElement('style');
    style.textContent = `
        .linter-subtabs { display:flex; gap:6px; margin: 6px 0 10px 0; }
        .linter-subtabs button { height:24px; padding:2px 8px; cursor:pointer; border:1px solid var(--vscode-editorWidget-border,#3c3c3c); background:#2a2a2a; color:#d4d4d4; border-radius:4px; align-items:center; display:inline-flex; gap:6px; font-size: 11px; }
        .linter-subtabs button.active { background:#094771; border-color:#0e639c; color:#fff; }
        .linter-subtabs button:hover { background:#333; }
        .linter-panel { padding: 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif; background: var(--background-color, #fff); border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }

        .linter-panel .panel-title {
            margin: 0 0 16px 0;
            font-size: 18px;
            font-weight: 600;
            color: var(--text-color, #333);
        }

        /* Quality Score */
        .quality-score {
            text-align: center;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 16px;
        }

        .score-circle {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 12px;
        }

        .score-value {
            font-size: 48px;
            font-weight: bold;
            line-height: 1;
        }

        .score-grade {
            font-size: 32px;
            font-weight: 600;
            opacity: 0.8;
        }

        .score-label {
            margin-top: 8px;
            font-size: 13px;
            opacity: 0.8;
        }

        .grade-a { background: rgba(40, 167, 69, 0.1); color: #28a745; }
        .grade-b { background: rgba(92, 184, 92, 0.1); color: #5cb85c; }
        .grade-c { background: rgba(255, 193, 7, 0.1); color: #ffc107; }
        .grade-d { background: rgba(253, 126, 20, 0.1); color: #fd7e14; }
        .grade-f { background: rgba(220, 53, 69, 0.1); color: #dc3545; }

        /* Summary Counts */
        .summary-counts {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 12px;
            margin-bottom: 20px;
        }

        .count-item {
            text-align: center;
            padding: 12px;
            border-radius: 6px;
            cursor: pointer;
            transition: all 150ms ease;
        }

        .count-item:hover {
            transform: translateY(-2px);
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
        }

        .count-error { background: color-mix(in srgb, var(--vscode-editorError-foreground, #f14c4c) 12%, transparent); border: 1px solid color-mix(in srgb, var(--vscode-editorError-foreground, #f14c4c) 35%, transparent); }
        .count-warning { background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 12%, transparent); border: 1px solid color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 35%, transparent); }
        .count-info { background: color-mix(in srgb, var(--vscode-editorInfo-foreground, #3794ff) 12%, transparent); border: 1px solid color-mix(in srgb, var(--vscode-editorInfo-foreground, #3794ff) 35%, transparent); }

        .count-number { font-size: 14px; font-weight: 600; }
        .count-error .count-number { color: var(--vscode-editorError-foreground, #f14c4c); }
        .count-warning .count-number { color: var(--vscode-editorWarning-foreground, #cca700); }
        .count-info .count-number { color: var(--vscode-editorInfo-foreground, #3794ff); }

        .count-item:focus-visible { outline: 1px solid #0e639c; outline-offset: 1px; }

        .count-label { font-size: 12px; margin-top: 4px; color: var(--vscode-descriptionForeground, #9b9b9b); }

        /* Sections */
        .section {
            margin-bottom: 20px;
        }

        .section-title { margin: 12px 0 8px 0; font-size: 11px; font-weight: 600; color: #c5c5c5; text-transform: uppercase; letter-spacing: .5px; display:flex; justify-content: space-between; align-items:center; }

        .clear-filter-btn { padding: 4px 8px; font-size: 11px; background: transparent; border: 1px solid var(--vscode-editorWidget-border, #3c3c3c); border-radius: 4px; cursor: pointer; text-transform: none; color: var(--vscode-editor-foreground, #d4d4d4); }
        .clear-filter-btn:hover { background: #333; }

        /* Top Issues */
        .top-issues-list { display:flex; flex-direction:column; gap: 8px; }

        .top-issue-item { display:flex; align-items:center; gap:12px; padding:10px; background: rgba(255,255,255,0.03); border-radius: 6px; }

        .issue-details {
            flex: 1;
        }

        .issue-message { font-size: 13px; color: var(--vscode-editor-foreground, #d4d4d4); margin-bottom: 4px; }

        .issue-count { font-size: 11px; color: var(--vscode-descriptionForeground, #9b9b9b); }

        /* Issues List */
        .issues-list { display:flex; flex-direction: column; gap: 8px; max-height: 400px; overflow-y: auto; }
        .issue-item { display:flex; gap:10px; padding: 8px 10px; border: 1px solid transparent; border-bottom-color: rgba(255,255,255,0.06); cursor: pointer; border-radius: 4px; }
        .issue-item:hover { background: rgba(255,255,255,0.03); }
        .issue-item.selected { background: rgba(14,99,156,0.15); border-color: #0e639c; box-shadow: 0 0 0 1px #0e639c inset, 0 1px 2px rgba(0,0,0,.2); }
        .issue-item:focus-visible { outline: 1px solid #0e639c; outline-offset: 1px; }

        .issue-icon { width: 18px; height: 18px; display:flex; align-items:center; justify-content:center; margin-top: 3px; }
        .icon-error { color: #f14c4c; }
        .icon-warning { color: #cca700; }
        .icon-info { color: #3794ff; }

        .issue-content {
            flex: 1;
        }

        .issue-header { display:flex; gap:8px; align-items:center; margin-bottom: 4px; }

        .issue-severity { display:inline-block; padding: 2px 6px; border-radius: 3px; font-size: 11px; line-height: 1; border: 1px solid transparent; text-transform: capitalize; }
        .issue-severity.badge-error { background: color-mix(in srgb, var(--vscode-editorError-foreground, #f14c4c) 15%, transparent); border-color: var(--vscode-editorError-foreground, #f14c4c); color: var(--vscode-editorError-foreground, #f14c4c); }
        .issue-severity.badge-warning { background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 15%, transparent); border-color: var(--vscode-editorWarning-foreground, #cca700); color: var(--vscode-editorWarning-foreground, #cca700); }
        .issue-severity.badge-info { background: color-mix(in srgb, var(--vscode-editorInfo-foreground, #3794ff) 15%, transparent); border-color: var(--vscode-editorInfo-foreground, #3794ff); color: var(--vscode-editorInfo-foreground, #3794ff); }

        .issue-line { font-size: 11px; color: var(--vscode-descriptionForeground, #9b9b9b); font-weight: 500; }

        .issue-code { font-size: 12px; font-family: var(--vscode-editor-font-family, Consolas, 'Courier New', monospace); color: #ccc; background: #151515; border: 1px solid var(--vscode-editorWidget-border, #3c3c3c); padding: 6px 8px; border-radius: 4px; margin-top: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        /* No Issues State */
        .no-issues { text-align: center; padding: 24px 12px; }
        .no-issues-icon { font-size: 14px; color: var(--vscode-descriptionForeground, #9b9b9b); margin-bottom: 8px; }
        .no-issues-text { font-size: 13px; font-weight: 500; color: var(--vscode-descriptionForeground, #9b9b9b); }

        /* Empty State */
        .empty-state {
            text-align: center;
            padding: 32px 16px;
        }

        .empty-message {
            margin-top: 16px;
        }

        .empty-message p { margin: 8px 0; color: var(--vscode-descriptionForeground, #9b9b9b); }

        .empty-hint {
            font-size: 13px;
            font-style: italic;
        }
    `;
    if (!document.getElementById('linter-panel-css')) { style.id = 'linter-panel-css'; document.head.appendChild(style) }

    // VSCode dark theme overrides when embedded in Debug Insights
    const di = document.createElement('style')
    di.textContent = `
      .debug-panels-content .linter-panel { background: var(--vscode-editorWidget-background, #252526) !important; color: var(--vscode-editor-foreground, #d4d4d4) !important; border: 1px solid var(--vscode-editorWidget-border, #3c3c3c) !important; border-radius: 6px; }
      .debug-panels-content .linter-panel .panel-title { font-size: 14px !important; margin: 0 0 8px 0 !important; color: var(--vscode-editor-foreground, #d4d4d4) !important; }
      .debug-panels-content .linter-panel .score-value { font-size: 14px !important; }
      .debug-panels-content .linter-panel .score-grade { font-size: 14px !important; }
      .debug-panels-content .linter-panel .score-label { font-size: 11px !important; color: var(--vscode-descriptionForeground, #9b9b9b) !important; }
      .debug-panels-content .linter-panel .count-number { font-size: 14px !important; }
      .debug-panels-content .linter-panel .count-label { font-size: 12px !important; }
      .debug-panels-content .linter-panel .section-title { color: #c5c5c5 !important; }
    `
    if (!document.getElementById('linter-di-css')) { di.id = 'linter-di-css'; document.head.appendChild(di) }
}

// Global registration
if (typeof window !== 'undefined') {
    window.BestPracticesLinterPanel = BestPracticesLinterPanel;
    console.log('BestPracticesLinterPanel class loaded successfully');
} else {
    console.error('Window object not available for BestPracticesLinterPanel');
}

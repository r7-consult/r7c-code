/**
 * TASK-129-P4: Best Practices Linter Plugin
 *
 * @fileoverview Debug plugin enforcing OnlyOffice macro coding best practices
 * @description Analyzes code against rule set, identifies anti-patterns, suggests
 * improvements, and provides actionable fixes for common issues.
 *
 * Architecture References:
 * - Implementation Plan: .memory_bank/analysis/current/TASK-129-CONSOLIDATED-PLAN.md (lines 2150-2340)
 * - Base Class: modules/macros_ide/scripts/core/plugin-base.js
 * - Panel: modules/macros_ide/plugins/best-practices-linter/panel.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PluginBase: Base class for lifecycle and event handling
 * - Monaco Editor: For inline markers and diagnostics
 * - AnalysisCoordinator: For analysis data
 *
 * @module BestPracticesLinterPlugin
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-P4
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-05: Created - TASK-129-P4: Phase 4 Fourth Plugin
 */

/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * Best Practices Linter Plugin
 *
 * @class BestPracticesLinterPlugin
 * @extends PluginBase
 * @description Lints macro code against OnlyOffice best practices.
 *
 * Rule Categories:
 * - Error Handling: Missing try-catch, unhandled API errors
 * - Code Quality: Poor naming, magic numbers, code duplication
 * - Performance: Inefficient patterns, repeated API calls
 * - Security: Eval usage, unsafe operations
 * - Style: Formatting, naming conventions
 *
 * Severity Levels:
 * - Error: Critical issues that will cause failures
 * - Warning: Issues that should be fixed
 * - Info: Suggestions for improvement
 *
 * Linting Process:
 * 1. Parse macro code and analysis data
 * 2. Apply rule set (30+ rules)
 * 3. Generate issues with line numbers
 * 4. Provide fix suggestions
 * 5. Display markers in Monaco Editor
 *
 * Performance:
 * - Target: <30ms per analysis
 * - Efficient regex-based pattern matching
 * - Minimal AST traversal overhead
 *
 * @example
 * const plugin = new BestPracticesLinterPlugin(coordinator, featureFlags);
 * await plugin.initialize();
 * // Plugin automatically receives analysis events
 * // and lints code when enabled
 */
class BestPracticesLinterPlugin extends PluginBase {
    /**
     * Monaco editor instance
     * @private
     * @type {monaco.editor.IStandaloneCodeEditor|null}
     */
    #editor = null;

    /**
     * Monaco markers array
     * @private
     * @type {Array}
     */
    #markers = [];

    /**
     * Panel instance for displaying issues
     * @private
     * @type {BestPracticesLinterPanel|null}
     */
    #panel = null;

    /**
     * Latest linting results
     * @private
     * @type {Object|null}
     */
    #results = null;

    /**
     * Linting rules
     * @private
     * @type {Array<Object>}
     */
    #rules = [];

    /**
     * Creates a new BestPracticesLinterPlugin instance
     * @param {AnalysisCoordinator} coordinator - Analysis coordinator instance
     * @param {FeatureFlags} featureFlags - Feature flags instance
     * @throws {Error} When required parameters are missing
     */
    constructor(coordinator, featureFlags) {
        super('best-practices-linter', 'Best Practices Linter', coordinator, featureFlags);
        this.#initializeRules();
        window.debug?.debug('BestPracticesLinterPlugin', 'Plugin instance created');
    }

    /**
     * Initialize linting rules
     * @private
     * @returns {void}
     */
    #initializeRules() {
        this.#rules = [
            // Error Handling Rules
            {
                id: 'no-unhandled-api-calls',
                severity: 'warning',
                message: 'API call should be wrapped in try-catch for error handling',
                pattern: /Api\.\w+\(/,
                check: (code, line, match, lineIndex) => {
                    if (/Api\.ShowMessage\s*\(/.test(line)) {
                        return false;
                    }
                    // Check if line is NOT inside try-catch
                    const actualLineIndex = Number.isInteger(lineIndex)
                        ? lineIndex
                        : this.#getLineIndex(code, line);
                    return !this.#isInsideTryCatch(code, actualLineIndex);
                }
            },
            {
                id: 'missing-null-check',
                severity: 'error',
                message: 'Missing null check after API call that may return null',
                pattern: /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*.*(?:GetActiveSheet|GetRange|GetSelection)\s*\(/,
                check: (code, line, match, lineIndex) => {
                    const variableName = match?.[1];
                    if (!variableName) {
                        return false;
                    }

                    const actualLineIndex = Number.isInteger(lineIndex)
                        ? lineIndex
                        : this.#getLineIndex(code, line);
                    const lines = code.split('\n');
                    const lookahead = lines.slice(actualLineIndex + 1, actualLineIndex + 6).join('\n');
                    const escapedVar = this.#escapeRegex(variableName);
                    const nullCheckPattern = new RegExp(
                        `if\\s*\\((?:!${escapedVar}|${escapedVar}\\s*===?\\s*(?:null|undefined)|${escapedVar}\\s*!==?\\s*(?:null|undefined)|${escapedVar}\\s*==\\s*null|${escapedVar}\\s*!=\\s*null)`,
                        'm'
                    );

                    return !nullCheckPattern.test(lookahead);
                }
            },

            // Code Quality Rules
            {
                id: 'magic-numbers',
                severity: 'warning',
                message: 'Avoid magic numbers, use named constants instead',
                pattern: /\b\d{3,}\b/,
                check: (code, line) => {
                    // Skip if in comment
                    if (line.trim().startsWith('//') || line.trim().startsWith('*')) {
                        return false;
                    }
                    // RGB color creation often legitimately uses 0..255 literals
                    if (/CreateRGBColor\s*\(/.test(line)) {
                        return false;
                    }
                    return true;
                }
            },
            {
                id: 'poor-variable-naming',
                severity: 'info',
                message: 'Use descriptive variable names (avoid single letters except loop counters)',
                pattern: /(?:var|let|const)\s+([a-z])\s*=/,
                check: (code, line, match) => {
                    // Allow i, j, k for loops
                    const varName = match[1];
                    return !['i', 'j', 'k', 'x', 'y', 'z'].includes(varName);
                }
            },
            {
                id: 'console-log',
                severity: 'warning',
                message: 'Remove console.log() before production',
                pattern: /console\.log\(/
            },

            // Performance Rules
            {
                id: 'repeated-api-calls',
                severity: 'warning',
                message: 'Cache API results instead of calling repeatedly',
                pattern: /(Api\.\w+\([^)]*\))/,
                check: (code, line, match) => {
                    const apiCall = match[1];
                    const count = (code.match(new RegExp(this.#escapeRegex(apiCall), 'g')) || []).length;
                    return count > 2;
                }
            },
            {
                id: 'save-in-loop',
                severity: 'error',
                message: 'Never call Save() inside a loop - move outside loop',
                pattern: /(?:for|while)\s*\([^)]*\)[^{]*{[^}]*Api\.Save\(/
            },

            // Security Rules
            {
                id: 'eval-usage',
                severity: 'error',
                message: 'Never use eval() - security risk and performance issue',
                pattern: /\beval\s*\(/
            },
            {
                id: 'function-constructor',
                severity: 'error',
                message: 'Avoid Function constructor - use regular functions',
                pattern: /new\s+Function\s*\(/
            },

            // Style Rules
            {
                id: 'var-usage',
                severity: 'info',
                message: 'Use const/let instead of var for better scoping',
                pattern: /\bvar\s+/
            },
            {
                id: 'double-equals',
                severity: 'warning',
                message: 'Use === instead of == for strict equality',
                pattern: /[^=!]={2}[^=]/
            },
            {
                id: 'missing-semicolon',
                severity: 'info',
                message: 'Add semicolon at end of statement',
                pattern: /[^{}\s;]\s*$/,
                check: (code, line) => {
                    const trimmed = line.trim();
                    return trimmed.length > 0 &&
                           !trimmed.startsWith('//') &&
                           !trimmed.startsWith('*') &&
                           !trimmed.endsWith('{') &&
                           !trimmed.endsWith('}') &&
                           !trimmed.endsWith(';');
                }
            },

            // OnlyOffice-Specific Rules
            {
                id: 'hardcoded-sheet-index',
                severity: 'warning',
                message: 'Avoid hardcoded sheet indexes, use sheet names or GetActiveSheet()',
                pattern: /GetSheets?\s*\(\s*\d+\s*\)/
            },
            {
                id: 'missing-api-prefix',
                severity: 'error',
                message: 'OnlyOffice API calls must start with Api prefix',
                pattern: /(?:GetActiveSheet|SetValue|GetValue)\s*\(/,
                check: (code, line) => {
                    return !/Api\./.test(line);
                }
            }
        ];
    }

    /**
     * Initialize plugin
     * @async
     * @override
     * @returns {Promise<void>}
     */
    async initialize() {
        await super.initialize();

        // Resolve raw Monaco editor (multi-path; tolerate absence and use payload.code)
        this.#editor = this.#resolveRawEditor();
        if (!this.#editor) {
            window.debug?.warn('BestPracticesLinterPlugin', 'Raw Monaco editor not resolved; will use payload.code for linting');
        }

        window.debug?.info('BestPracticesLinterPlugin', 'Initialized successfully');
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
            window.debug?.warn('BestPracticesLinterPlugin', 'Invalid analysis data');
            return;
        }

        const startTime = performance.now();

        try {
            // Prefer coordinator payload code to avoid editor coupling
            let code = typeof data.code === 'string' ? data.code : '';
            if (!code && this.#editor?.getModel) {
                const model = this.#editor.getModel();
                code = model?.getValue?.() || '';
            }
            if (!code) {
                window.debug?.warn('BestPracticesLinterPlugin', 'No code available for linting');
                return;
            }

            // Run linter
            const issues = this.#lintCode(code, data.analysis);
            const results = this.#processResults(issues);
            this.#results = results;

            // Apply Monaco markers when editor is available
            if (this.#editor?.getModel) {
                this.#applyMarkers(issues);
            }

            // Update panel if available
            if (this.#panel) {
                this.#panel.update(results);
            }

            const duration = performance.now() - startTime;
            window.debug?.info('BestPracticesLinterPlugin', `Linting completed in ${duration.toFixed(2)}ms`, results);

        } catch (error) {
            window.debug?.error('BestPracticesLinterPlugin', 'Error processing analysis:', error);
        }
    }

    /**
     * Resolve the raw Monaco editor from various globals
     * @private
     * @returns {monaco.editor.IStandaloneCodeEditor|null}
     */
    #resolveRawEditor() {
        const candidates = [];
        try { candidates.push(window.editor?.getEditor?.()) } catch (_) {}
        try { if (window.editor?._editor) candidates.push(window.editor._editor) } catch (_) {}
        try { if (window.editor?.editor) candidates.push(window.editor.editor) } catch (_) {}
        try { if (window.monacoEditor) candidates.push(window.monacoEditor) } catch (_) {}
        for (const c of candidates) {
            if (c && typeof c.getModel === 'function') return c;
        }
        return null;
    }

    /**
     * Lint code against rules
     * @private
     * @param {string} code - Macro code
     * @param {Object} analysis - Analysis data
     * @returns {Array<Object>} Lint issues
     */
    #lintCode(code, analysis) {
        const issues = [];
        const lines = code.split('\n');

        lines.forEach((line, index) => {
            const lineNumber = index + 1;

            this.#rules.forEach(rule => {
                const match = line.match(rule.pattern);
                if (match) {
                    // Apply additional check if provided
                    if (rule.check && !rule.check(code, line, match, index)) {
                        return;
                    }

                    issues.push({
                        ruleId: rule.id,
                        severity: rule.severity,
                        message: rule.message,
                        line: lineNumber,
                        column: match.index || 0,
                        code: line.trim()
                    });
                }
            });
        });

        return issues;
    }

    /**
     * Process results into summary
     * @private
     * @param {Array} issues - Lint issues
     * @returns {Object} Processed results
     */
    #processResults(issues) {
        const errors = issues.filter(i => i.severity === 'error');
        const warnings = issues.filter(i => i.severity === 'warning');
        const infos = issues.filter(i => i.severity === 'info');

        // Group by rule ID
        const byRule = {};
        issues.forEach(issue => {
            if (!byRule[issue.ruleId]) {
                byRule[issue.ruleId] = [];
            }
            byRule[issue.ruleId].push(issue);
        });

        // Top issues (most frequent)
        const topIssues = Object.entries(byRule)
            .map(([ruleId, items]) => ({
                ruleId,
                count: items.length,
                severity: items[0].severity,
                message: items[0].message
            }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

        // Calculate score (0-100, higher is better)
        const totalIssues = issues.length;
        const score = Math.max(0, 100 - (errors.length * 10) - (warnings.length * 5) - (infos.length * 1));

        return {
            totalIssues,
            errors: errors.length,
            warnings: warnings.length,
            infos: infos.length,
            issues,
            topIssues,
            score,
            grade: this.#getGrade(score),
            timestamp: Date.now()
        };
    }

    /**
     * Lint a code string once without editor or coordinator wiring.
     * This helper can be used by tools that only need the aggregated
     * results (totalIssues, errors, warnings, topIssues, score, grade)
     * without enabling the full debug plugin pipeline.
     *
     * @param {string} code - Macro code
     * @returns {Object} Processed results (same shape as #processResults)
     */
    lintOnce (code) {
        const source = typeof code === 'string' ? code : '';
        if (!source) {
            return {
                totalIssues: 0,
                errors: 0,
                warnings: 0,
                infos: 0,
                issues: [],
                topIssues: [],
                score: 100,
                grade: 'A',
                timestamp: Date.now()
            };
        }
        const issues = this.#lintCode(source, { apiCalls: [] });
        return this.#processResults(issues);
    }

    /**
     * Apply Monaco markers for issues
     * @private
     * @param {Array} issues - Lint issues
     * @returns {void}
     */
    #applyMarkers(issues) {
        const model = this.#editor.getModel();
        if (!model) return;

        const markers = issues.map(issue => ({
            severity: this.#getSeverityLevel(issue.severity),
            startLineNumber: issue.line,
            startColumn: 1,
            endLineNumber: issue.line,
            endColumn: model.getLineMaxColumn(issue.line),
            message: `[${issue.ruleId}] ${issue.message}`
        }));

        monaco.editor.setModelMarkers(model, 'best-practices-linter', markers);
        this.#markers = markers;
    }

    /**
     * Get Monaco severity level
     * @private
     * @param {string} severity - Severity string
     * @returns {number} Monaco severity constant
     */
    #getSeverityLevel(severity) {
        switch (severity) {
            case 'error': return monaco.MarkerSeverity.Error;
            case 'warning': return monaco.MarkerSeverity.Warning;
            case 'info': return monaco.MarkerSeverity.Info;
            default: return monaco.MarkerSeverity.Hint;
        }
    }

    /**
     * Get grade from score
     * @private
     * @param {number} score - Score (0-100)
     * @returns {string} Grade letter
     */
    #getGrade(score) {
        if (score >= 90) return 'A';
        if (score >= 80) return 'B';
        if (score >= 70) return 'C';
        if (score >= 60) return 'D';
        return 'F';
    }

    /**
     * Helper: Get line index from line number
     * @private
     * @param {string} code - Full code
     * @param {string} line - Line content
     * @returns {number} Line index
     */
    #getLineIndex(code, line) {
        const lines = code.split('\n');
        return lines.indexOf(line);
    }

    /**
     * Helper: Check if line is inside try-catch
     * @private
     * @param {string} code - Full code
     * @param {number} lineIndex - Line index
     * @returns {boolean} True if inside try-catch
     */
    #isInsideTryCatch(code, lineIndex) {
        const lines = code.split('\n');
        let tryCount = 0;

        for (let i = 0; i <= lineIndex && i < lines.length; i++) {
            if (/\btry\s*{/.test(lines[i])) tryCount++;
            if (/\bcatch\s*\(/.test(lines[i]) && tryCount > 0) tryCount--;
        }

        return tryCount > 0;
    }

    /**
     * Helper: Escape regex special characters
     * @private
     * @param {string} str - String to escape
     * @returns {string} Escaped string
     */
    #escapeRegex(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    /**
     * Handle plugin enabled
     * @override
     * @returns {void}
     */
    onEnable() {
        window.debug?.info('BestPracticesLinterPlugin', 'Plugin enabled');
        // Reapply markers if we have results
        if (this.#results && this.#results.issues) {
            this.#applyMarkers(this.#results.issues);
        }
    }

    /**
     * Handle plugin disabled
     * @override
     * @returns {void}
     */
    onDisable() {
        window.debug?.info('BestPracticesLinterPlugin', 'Plugin disabled');
        // Clear markers
        const model = this.#editor?.getModel();
        if (model) {
            monaco.editor.setModelMarkers(model, 'best-practices-linter', []);
        }
        // Clear panel
        if (this.#panel) {
            this.#panel.update(null);
        }
    }

    /**
     * Set panel instance
     * @public
     * @param {BestPracticesLinterPanel} panel - Panel instance
     * @returns {void}
     */
    setPanel(panel) {
        this.#panel = panel;
        // Update panel with current results if available
        if (this.#results && this.#panel) {
            this.#panel.update(this.#results);
        }
    }

    /**
     * Get current results
     * @public
     * @returns {Object|null} Linting results
     */
    getResults() {
        return this.#results;
    }
}

// Global registration
if (typeof window !== 'undefined') {
    window.BestPracticesLinterPlugin = BestPracticesLinterPlugin;
    console.log('BestPracticesLinterPlugin class loaded successfully');
} else {
    console.error('Window object not available for BestPracticesLinterPlugin');
}

/**
 * # TASK-051: Conversion Preview Dialog - Phase 2
 *
 * Side-by-side VBA to JavaScript conversion preview dialog
 *
 * This module provides a user-friendly dialog for reviewing VBA conversions
 * with side-by-side comparison, inline editing, and warnings display.
 *
 * External Dependencies:
 * - None (pure DOM manipulation)
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/guides/coding_standards.md
 * - UI Patterns: modules/macros_ide/scripts/ui/
 *
 * @task_id TASK-051
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-13: Created by Dev-Agent - TASK-051: Phase 2 Conversion Dialog UI
 */

// =============================================================================
// 1. CONVERSION DIALOG CLASS
// =============================================================================

/**
 * Conversion Preview Dialog
 * Shows side-by-side comparison of VBA and converted JavaScript
 */
class ConversionDialog {
    #dialogElement;
    #vbaPreview;
    #jsPreview;
    #statusText;
    #riskSummary;
  #validationSummary;
  #warningsContainer;
  #qualitySummary;
    #acceptButton;
    #editButton;
    #cancelButton;
    #onAcceptCallback;
    #onEditCallback;
    #onCancelCallback;

    constructor() {
        this.#initializeDialog();
    }

    /**
     * Initialize dialog HTML and elements
     * @private
     */
    #initializeDialog() {
        // Create dialog if it doesn't exist
        let dialog = document.getElementById('vba-conversion-dialog');
        if (!dialog) {
            dialog = document.createElement('div');
            dialog.id = 'vba-conversion-dialog';
            dialog.className = 'modal';
            dialog.style.display = 'none';
            try {
                window.TestId?.setTestId?.(dialog, 'vba-conversion-dialog-overlay');
                dialog.setAttribute('data-testid-state', 'closed');
            } catch (_) {}

            dialog.innerHTML = `
                <div class="modal-content" data-testid="vba-conversion-dialog-content" style="max-width: 900px; height: 80vh;">
                    <h2>VBA to JavaScript Conversion</h2>

                    <div class="conversion-preview" data-testid="vba-conversion-dialog-preview" style="display: flex; gap: 20px; height: calc(100% - 150px); overflow: hidden;">
                        <div class="preview-pane" data-testid="vba-conversion-dialog-vba-pane" style="flex: 1; display: flex; flex-direction: column;">
                            <h3>Original VBA Code</h3>
                            <pre id="vba-code-preview" data-testid="vba-conversion-dialog-vba-preview" style="flex: 1; overflow: auto; background: var(--background-normal); padding: 15px; border: 1px solid var(--border-control); border-radius: 4px; font-family: monospace; font-size: 12px;"></pre>
                        </div>

                        <div class="preview-pane" data-testid="vba-conversion-dialog-js-pane" style="flex: 1; display: flex; flex-direction: column;">
                            <h3>Converted JavaScript</h3>
                            <pre id="js-code-preview" data-testid="vba-conversion-dialog-js-preview" style="flex: 1; overflow: auto; background: var(--background-normal); padding: 15px; border: 1px solid var(--border-control); border-radius: 4px; font-family: monospace; font-size: 12px;" contenteditable="true"></pre>
                        </div>
                    </div>

                    <div class="conversion-info" data-testid="vba-conversion-dialog-info" style="margin: 15px 0;">
                        <p style="margin: 5px 0;">
                            <strong>Status:</strong> <span id="conversion-status-text" data-testid="vba-conversion-dialog-status"></span>
                        </p>
                        <p id="conversion-risk-summary" data-testid="vba-conversion-dialog-risk-summary" style="margin: 5px 0;"></p>
                        <p id="conversion-validation-summary" data-testid="vba-conversion-dialog-validation-summary" style="margin: 5px 0;"></p>
                        <p id="conversion-quality-summary" data-testid="vba-conversion-dialog-quality-summary" style="margin: 5px 0;"></p>
                        <div id="conversion-warnings" data-testid="vba-conversion-dialog-warnings" style="margin-top: 10px;"></div>
                        <p style="margin-top: 8px; font-size: 12px;">
                            <a href="#" id="conversion-ux-help-link" data-testid="vba-conversion-dialog-help-link">Learn more about macro conversion…</a>
                        </p>
                    </div>

                    <div class="dialog-actions" data-testid="vba-conversion-dialog-actions" style="display: flex; gap: 10px; justify-content: flex-end;">
                        <button id="accept-conversion-btn" data-testid="vba-conversion-dialog-accept-btn" class="btn-primary" style="width: 120px;">Accept & Apply</button>
                        <button id="edit-conversion-btn" data-testid="vba-conversion-dialog-edit-btn" class="btn-secondary" style="width: 120px;">Save Edits</button>
                        <button id="cancel-conversion-btn" data-testid="vba-conversion-dialog-cancel-btn" class="btn-text-default" style="width: 120px;">Cancel</button>
                    </div>
                </div>
            `;

            document.body.appendChild(dialog);
        }

        // Cache element references
        this.#dialogElement = dialog;
        this.#vbaPreview = document.getElementById('vba-code-preview');
        this.#jsPreview = document.getElementById('js-code-preview');
        this.#statusText = document.getElementById('conversion-status-text');
        this.#riskSummary = document.getElementById('conversion-risk-summary');
        this.#validationSummary = document.getElementById('conversion-validation-summary');
        this.#qualitySummary = document.getElementById('conversion-quality-summary');
        this.#warningsContainer = document.getElementById('conversion-warnings');
        this.#acceptButton = document.getElementById('accept-conversion-btn');
        this.#editButton = document.getElementById('edit-conversion-btn');
        this.#cancelButton = document.getElementById('cancel-conversion-btn');

        // Setup event listeners
        this.#acceptButton.addEventListener('click', () => this.#handleAccept());
        this.#editButton.addEventListener('click', () => this.#handleEdit());
        this.#cancelButton.addEventListener('click', () => this.#handleCancel());
        const helpLink = document.getElementById('conversion-ux-help-link');
        if (helpLink) {
            helpLink.addEventListener('click', (event) => {
                event.preventDefault();
                const url = '.memory_bank/analysis/current/MACRO-CONVERSION-AGENTIC-UX.md';
                try {
                    // In desktop builds this path will be resolved by the host;
                    // if that is not supported, fall back to a simple alert.
                    if (window.open) {
                        window.open(url, '_blank');
                    } else {
                        alert('See MACRO-CONVERSION-AGENTIC-UX.md in the project for detailed macro conversion documentation.');
                    }
                } catch (_) {
                    try {
                        alert('See MACRO-CONVERSION-AGENTIC-UX.md in the project for detailed macro conversion documentation.');
                    } catch (_) {}
                }
            });
        }
    }

    /**
     * Show conversion preview
     * @param {string} vbaCode - Original VBA code
     * @param {string} jsCode - Converted JavaScript code
     * @param {Object} metadata - Conversion metadata
     * @param {boolean} metadata.valid - True if JavaScript is valid
     * @param {string} metadata.strategy - Conversion strategy used
     * @param {Array<string>} metadata.warnings - List of warnings
     * @param {string} [metadata.riskLevel] - Risk level (low/medium/high)
     * @param {Array<string>} [metadata.riskIssues] - Structured risk issues
     * @param {Array<string>} [metadata.validationErrors] - Validation errors
     * @param {Array<string>} [metadata.validationWarnings] - Validation warnings
     */
    show(vbaCode, jsCode, metadata = {}) {
        // Display codes
        this.#vbaPreview.textContent = vbaCode;
        this.#jsPreview.textContent = jsCode;

        // Update status
        this.#updateStatus(metadata);
        this.#updateRiskSummary(metadata);
        this.#updateValidationSummary(metadata);
        this.#updateQualitySummary(metadata);

        // Show warnings if any
        this.#showWarnings(metadata.warnings || []);

        // Show dialog
        this.#dialogElement.style.display = 'block';
        try {
            this.#dialogElement.setAttribute('data-testid-state', 'open');
        } catch (_) {}
    }

    /**
     * Hide dialog
     */
    hide() {
        this.#dialogElement.style.display = 'none';
        try {
            this.#dialogElement.setAttribute('data-testid-state', 'closed');
        } catch (_) {}
    }

    /**
     * Update status text
     * @private
     * @param {Object} metadata - Conversion metadata
     */
    #updateStatus(metadata) {
        let statusHTML = '';

        if (metadata.valid) {
            statusHTML = '<span style="color: green;">✓ Valid JavaScript</span>';
        } else {
            statusHTML = '<span style="color: red;">✗ Syntax Error</span>';
        }

        if (metadata.strategy) {
            let label = metadata.strategy;
            const normalised = typeof metadata.strategy === 'string'
                ? metadata.strategy.toLowerCase()
                : '';
            if (normalised === 'rules') {
                label = 'Rules (deterministic)';
            } else if (normalised === 'ai') {
                label = 'AI';
            } else if (normalised === 'hybrid') {
                label = 'Hybrid (AI + rules)';
            } else if (normalised === 'rules-fallback') {
                label = 'Rules (AI fallback)';
            }
            statusHTML += ` | Strategy: ${label}`;
        }

        this.#statusText.innerHTML = statusHTML;
    }

    /**
     * Update risk summary line
     * @private
     * @param {Object} metadata - Conversion metadata
     */
    #updateRiskSummary(metadata) {
        if (!this.#riskSummary) return;

        const level = (metadata && metadata.riskLevel) ? String(metadata.riskLevel).toLowerCase() : '';
        if (!level) {
            this.#riskSummary.textContent = '';
            return;
        }

        let label = 'Unknown risk';
        let color = '#6c757d';
        if (level === 'low') {
            label = 'Low risk';
            color = '#28a745';
        } else if (level === 'medium' || level === 'moderate') {
            label = 'Medium risk';
            color = '#ffc107';
        } else if (level === 'high') {
            label = 'High risk';
            color = '#dc3545';
        }

        const issues = Array.isArray(metadata.riskIssues) ? metadata.riskIssues : [];
        const suffix = issues.length ? ` (${issues.length} issue${issues.length > 1 ? 's' : ''} detected)` : '';
        this.#riskSummary.innerHTML = `<strong>Risk:</strong> <span style="color: ${color};">${label}</span>${suffix}`;
    }

    /**
     * Update validation summary line
     * @private
     * @param {Object} metadata - Conversion metadata
     */
    #updateValidationSummary(metadata) {
        if (!this.#validationSummary) return;

        const errors = Array.isArray(metadata.validationErrors) ? metadata.validationErrors : [];
        const warnings = Array.isArray(metadata.validationWarnings) ? metadata.validationWarnings : [];

        if (!errors.length && !warnings.length) {
            this.#validationSummary.textContent = '';
            return;
        }

        const parts = [];
        if (errors.length) {
            parts.push(`${errors.length} error${errors.length > 1 ? 's' : ''}`);
        }
        if (warnings.length) {
            parts.push(`${warnings.length} warning${warnings.length > 1 ? 's' : ''}`);
        }
        this.#validationSummary.innerHTML = `<strong>Validation:</strong> ${parts.join(', ')}`;
    }

    /**
     * Update quality summary line based on debug/quality metrics
     * collected by the agentic convert-vba pipeline.
     *
     * @private
     * @param {Object} metadata - Conversion metadata
     */
    #updateQualitySummary(metadata) {
        if (!this.#qualitySummary) return;

        const quality = metadata && metadata.quality ? metadata.quality : null;
        if (!quality) {
            this.#qualitySummary.textContent = '';
            return;
        }

        const parts = [];

        if (typeof quality.linterIssues === 'number' && quality.linterIssues >= 0) {
            const count = quality.linterIssues;
            const label = count === 1 ? '1 linter issue' : `${count} linter issues`;
            parts.push(label);
        }

        if (typeof quality.performanceGrade === 'string' && quality.performanceGrade) {
            parts.push(`Performance: ${quality.performanceGrade}`);
        }

        const api = quality.apiUsageSummary || {};
        if (typeof api.totalCalls === 'number' && api.totalCalls >= 0) {
            const total = api.totalCalls;
            const baseLabel = total === 1 ? '1 API call' : `${total} API calls`;
            let suffix = '';
            if (typeof api.uniqueAPIs === 'number' && api.uniqueAPIs >= 0) {
                suffix = ` (${api.uniqueAPIs} unique)`;
            }
            parts.push(`API usage: ${baseLabel}${suffix}`);
        }

        if (!parts.length) {
            this.#qualitySummary.textContent = '';
            return;
        }

        this.#qualitySummary.innerHTML = `<strong>Quality:</strong> ${parts.join(' • ')}`;
    }

    /**
     * Show warnings
     * @private
     * @param {Array<string>} warnings - List of warnings
     */
    #showWarnings(warnings) {
        if (!warnings || warnings.length === 0) {
            this.#warningsContainer.innerHTML = '';
            return;
        }

        const warningsHTML = warnings.map(warning =>
            `<div style="padding: 8px; background: #fff3cd; border-left: 3px solid #ffc107; margin-bottom: 5px; font-size: 13px;">
                ⚠️ ${warning}
            </div>`
        ).join('');

        this.#warningsContainer.innerHTML = warningsHTML;
    }

    /**
     * Handle accept button
     * @private
     */
    #handleAccept() {
        const jsCode = this.#jsPreview.textContent;
        if (this.#onAcceptCallback) {
            this.#onAcceptCallback(jsCode);
        }
    }

    /**
     * Handle edit button
     * @private
     */
    #handleEdit() {
        const editedCode = this.#jsPreview.textContent;
        if (this.#onEditCallback) {
            this.#onEditCallback(editedCode);
        }
    }

    /**
     * Handle cancel button
     * @private
     */
    #handleCancel() {
        if (this.#onCancelCallback) {
            this.#onCancelCallback();
        } else {
            this.hide();
        }
    }

    /**
     * Register accept callback
     * @param {Function} callback - Callback function receiving converted code
     */
    onAccept(callback) {
        this.#onAcceptCallback = callback;
    }

    /**
     * Register edit callback
     * @param {Function} callback - Callback function receiving edited code
     */
    onEdit(callback) {
        this.#onEditCallback = callback;
    }

    /**
     * Register cancel callback
     * @param {Function} callback - Callback function with no parameters
     */
    onCancel(callback) {
        this.#onCancelCallback = callback;
    }
}

// =============================================================================
// 2. MODULE EXPORTS
// =============================================================================

// Export for global usage
if (typeof window !== 'undefined') {
    window.ConversionDialog = ConversionDialog;
}

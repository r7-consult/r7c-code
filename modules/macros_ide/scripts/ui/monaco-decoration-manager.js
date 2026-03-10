/**
 * TASK-103-PHASE1: Monaco Decoration Manager for Real-Time API Call Highlighting
 *
 * @fileoverview Manages Monaco Editor decorations for highlighting OnlyOffice API calls
 * @description Subscribes to code analysis events, applies visual decorations to API calls,
 * and manages decoration lifecycle (creation, update, cleanup).
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 * - Trinity Analysis: .memory_bank/logs/archive/llm/TASK-102-TRINITY_ANALYSIS.md
 * - Monaco Editor API: https://microsoft.github.io/monaco-editor/api/index.html
 *
 * External Dependencies:
 * - Monaco Editor: window.monaco (editor decorations API)
 * - Monaco Editor Instance: Passed via constructor
 *
 * @module MonacoDecorationManager
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-103-PHASE1
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-10-27: Created by Dev-Agent - TASK-103-PHASE1: Initial implementation for MVP Foundation
 */

/**
 * Manages Monaco Editor decorations for API call highlighting
 *
 * @class MonacoDecorationManager
 * @description Provides real-time visual feedback for OnlyOffice API calls in the editor.
 * Applies different decoration styles for different API call types:
 * - Blue underline: Api.* calls (direct API object methods)
 * - Green underline: Chained calls (e.g., sheet.GetRange())
 *
 * Key Features:
 * - Subscribes to codegraph:analysis-complete events
 * - Uses Monaco's createDecorationsCollection() API (Monaco 0.30+)
 * - Automatic decoration cleanup before applying new decorations
 * - Graceful error handling
 * - Proper lifecycle management (dispose on editor disposal)
 *
 * Integration Points:
 * - CodeGraphAnalyzer: Receives analysis results
 * - Monaco Editor: Applies decorations to editor instance
 *
 * @example
 * const decorationManager = new MonacoDecorationManager(editorInstance);
 * await decorationManager.initialize();
 * // Automatically applies decorations based on analysis results
 */
class MonacoDecorationManager {
    /**
     * Monaco editor instance
     * @private
     * @type {monaco.editor.IStandaloneCodeEditor}
     */
    #editor;

    /**
     * Current decorations collection
     * @private
     * @type {monaco.editor.IEditorDecorationsCollection|null}
     */
    #decorationsCollection = null;

    /**
     * Analysis complete listener function
     * @private
     * @type {Function|null}
     */
    #analysisListener = null;

    /**
     * Flag indicating if manager is initialized
     * @private
     * @type {boolean}
     */
    #isInitialized = false;

    /**
     * Creates a new MonacoDecorationManager instance
     * @param {monaco.editor.IStandaloneCodeEditor} editor - Monaco editor instance
     * @throws {Error} When editor is not provided or invalid
     */
    constructor(editor) {
        if (!editor) {
            throw new Error('MonacoDecorationManager requires Monaco editor instance');
        }

        this.#editor = editor;

        window.debug?.info('MonacoDecorationManager', 'Instance created');
    }

    /**
     * Initializes the decoration manager
     * @async
     * @returns {Promise<void>}
     * @throws {Error} When initialization fails
     * @description Sets up event listeners for analysis results and creates decorations collection
     */
    async initialize() {
        if (this.#isInitialized) {
            window.debug?.warn('MonacoDecorationManager', 'Already initialized');
            return;
        }

        try {
            // Validate Monaco API availability
            if (!window.monaco || !window.monaco.editor) {
                throw new Error('Monaco Editor API not available');
            }

            // Validate editor instance
            if (!this.#editor || typeof this.#editor.getModel !== 'function') {
                throw new Error('Invalid Monaco editor instance');
            }

            // Initialize analysis listeners array if not exists
            if (!window.__CodeGraphAnalysisListeners) {
                window.__CodeGraphAnalysisListeners = [];
            }

            // Create and register analysis result listener
            this.#analysisListener = this.#handleAnalysisComplete.bind(this);
            window.__CodeGraphAnalysisListeners.push(this.#analysisListener);

            // Create decorations collection (Monaco 0.30+ API)
            if (typeof this.#editor.createDecorationsCollection === 'function') {
                this.#decorationsCollection = this.#editor.createDecorationsCollection([]);
                window.debug?.debug('MonacoDecorationManager', 'Created decorations collection (Monaco 0.30+ API)');
	            } else {
	                // Fallback for older Monaco versions
	                this.#decorationsCollection = null;
	                window.debug?.debug('MonacoDecorationManager', 'createDecorationsCollection() not available, using fallback');
	            }

            this.#isInitialized = true;
            window.debug?.info('MonacoDecorationManager', 'Initialized successfully');

        } catch (error) {
            window.debug?.error('MonacoDecorationManager', 'Initialization failed:', error);
            throw new Error(`MonacoDecorationManager initialization failed: ${error.message}`);
        }
    }

    /**
     * Handles code graph analysis complete events
     * @private
     * @param {Object} results - Analysis results
     * @param {Array<string>} results.apiCalls - Array of API call identifiers
     * @param {Object} results.variableMap - Map of variable names to API types
     * @param {number} results.timestamp - Analysis timestamp
     * @returns {void}
     * @description Processes analysis results and applies decorations to editor
     */
    #handleAnalysisComplete({ apiCalls, variableMap, timestamp }) {
        window.debug?.debug('MonacoDecorationManager', 'Processing analysis results', {
            apiCallsCount: apiCalls.length
        });

        try {
            // Validate editor state
            const model = this.#editor.getModel();
            if (!model) {
                window.debug?.warn('MonacoDecorationManager', 'No editor model available');
                return;
            }

            // Generate decorations from analysis results
            const decorations = this.#generateDecorations(apiCalls, variableMap, model);

            // Apply decorations
            this.#applyDecorations(decorations);

            window.debug?.debug('MonacoDecorationManager', 'Decorations applied', {
                decorationsCount: decorations.length
            });

        } catch (error) {
            window.debug?.error('MonacoDecorationManager', 'Error applying decorations:', error);
        }
    }

    /**
     * Generates decoration objects from API call analysis
     * @private
     * @param {Array<string>} apiCalls - Array of API call identifiers
     * @param {Object} variableMap - Map of variable names to API types
     * @param {monaco.editor.ITextModel} model - Editor model
     * @returns {Array<Object>} Array of decoration objects
     * @description Creates decoration objects with ranges and styling options
     */
    #generateDecorations(apiCalls, variableMap, model) {
        const decorations = [];

        // Sanity check
        if (!apiCalls || apiCalls.length === 0) {
            return decorations;
        }

        const code = model.getValue();

        // Process each API call
        apiCalls.forEach(apiCall => {
            try {
                // Determine decoration type (blue for Api.*, green for chained calls)
                const isDirectApiCall = apiCall.startsWith('Api.');
                const decorationClass = isDirectApiCall ? 'api-call-decoration-blue' : 'api-call-decoration-green';

                // Find all occurrences of this API call in the code
                const regex = new RegExp(apiCall.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
                let match;

                while ((match = regex.exec(code)) !== null) {
                    const startOffset = match.index;
                    const endOffset = startOffset + apiCall.length;

                    // Convert offsets to line/column positions
                    const startPosition = model.getPositionAt(startOffset);
                    const endPosition = model.getPositionAt(endOffset);

                    // Create decoration object
                    decorations.push({
                        range: new monaco.Range(
                            startPosition.lineNumber,
                            startPosition.column,
                            endPosition.lineNumber,
                            endPosition.column
                        ),
                        options: {
                            inlineClassName: decorationClass,
                            hoverMessage: { value: `OnlyOffice API Call: ${apiCall}` }
                        }
                    });
                }

            } catch (error) {
                window.debug?.error('MonacoDecorationManager', 'Error processing API call:', apiCall, error);
            }
        });

        return decorations;
    }

    /**
     * Applies decorations to the editor
     * @private
     * @param {Array<Object>} decorations - Array of decoration objects
     * @returns {void}
     * @description Clears old decorations and applies new decorations
     */
    #applyDecorations(decorations) {
        try {
            if (this.#decorationsCollection && typeof this.#decorationsCollection.set === 'function') {
                // Monaco 0.30+ API
                this.#decorationsCollection.set(decorations);
            } else {
                // Fallback: Use deltaDecorations API
                if (this.#decorationsCollection === null) {
                    this.#decorationsCollection = [];
                }

                // Clear old decorations and apply new ones
                this.#decorationsCollection = this.#editor.deltaDecorations(
                    this.#decorationsCollection,
                    decorations
                );
            }

        } catch (error) {
            window.debug?.error('MonacoDecorationManager', 'Error applying decorations:', error);
        }
    }

    /**
     * Clears all decorations from the editor
     * @public
     * @returns {void}
     * @description Removes all API call decorations from the editor
     */
    clearDecorations() {
        try {
            if (this.#decorationsCollection && typeof this.#decorationsCollection.clear === 'function') {
                // Monaco 0.30+ API
                this.#decorationsCollection.clear();
            } else if (Array.isArray(this.#decorationsCollection)) {
                // Fallback: Clear using deltaDecorations
                this.#decorationsCollection = this.#editor.deltaDecorations(this.#decorationsCollection, []);
            }

            window.debug?.debug('MonacoDecorationManager', 'Decorations cleared');

        } catch (error) {
            window.debug?.error('MonacoDecorationManager', 'Error clearing decorations:', error);
        }
    }

    /**
     * Cleans up resources and removes event listeners
     * @public
     * @returns {void}
     * @description Removes analysis listener, clears decorations, and resets state
     */
    destroy() {
        try {
            // Remove analysis listener
            if (this.#analysisListener && window.__CodeGraphAnalysisListeners) {
                const index = window.__CodeGraphAnalysisListeners.indexOf(this.#analysisListener);
                if (index > -1) {
                    window.__CodeGraphAnalysisListeners.splice(index, 1);
                }
                this.#analysisListener = null;
            }

            // Clear decorations
            this.clearDecorations();

            // Reset state
            this.#decorationsCollection = null;
            this.#isInitialized = false;

            window.debug?.info('MonacoDecorationManager', 'Destroyed successfully');

        } catch (error) {
            window.debug?.error('MonacoDecorationManager', 'Error during destroy:', error);
        }
    }

    /**
     * Checks if manager is initialized
     * @public
     * @returns {boolean} True if initialized, false otherwise
     */
    isInitialized() {
        return this.#isInitialized;
    }
}

// Global registration for backward compatibility
if (typeof window !== 'undefined') {
    window.MonacoDecorationManager = MonacoDecorationManager;
}

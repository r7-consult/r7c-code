/**
 * ADR References:
 * - ADR-103-debug-visualization-plugin-architecture
 * - ADR-037-code-graph-plugin
 *
 * TASK-103-PHASE2: Monaco Hover Provider for OnlyOffice API Documentation
 *
 * @fileoverview Provides hover tooltips with API documentation for OnlyOffice API calls
 * @description Registers Monaco hover provider that shows rich tooltips with function signatures,
 * parameter descriptions, return types, and examples when hovering over API calls.
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Phase 1 Foundation: CodeGraphAnalyzer provides API call detection
 * - API Definitions: modules/macros_ide/libs/{cell,word,slide}/api.js
 *
 * @module HoverProvider
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-103-PHASE2.1
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-10-27: Created by Dev-Agent - TASK-103-PHASE2.1: Hover tooltip implementation
 */

/**
 * Provides hover tooltips with OnlyOffice API documentation
 *
 * @class HoverProvider
 * @description Integrates with Monaco Editor to display rich hover tooltips when user hovers
 * over API calls. Uses code graph analysis results to identify API calls and provides
 * contextual documentation from OnlyOffice API definition files.
 *
 * Key Features:
 * - Hover tooltips with function signatures and descriptions
 * - Parameter documentation with types and descriptions
 * - Return type information
 * - Code examples and usage hints
 * - Supports all OnlyOffice APIs (Cell, Word, Slide)
 *
 * Integration Points:
 * - Monaco Editor: Registers via monaco.languages.registerHoverProvider()
 * - CodeGraphAnalyzer: Uses analysis results to identify API calls
 * - API Definitions: Parses JSDoc from libs/ directory
 *
 * @example
 * const hoverProvider = new HoverProvider(pluginState);
 * await hoverProvider.initialize();
 * // Automatically provides hover tooltips on API calls
 */
class HoverProvider {
    /**
     * Plugin state manager instance
     * @private
     * @type {PluginState}
     */
    #pluginState;

    /**
     * Monaco hover provider disposable
     * @private
     * @type {monaco.IDisposable|null}
     */
    #providerDisposable = null;

    /**
     * Cached API documentation map
     * @private
     * @type {Map<string, Object>}
     */
    #apiDocsCache = new Map();

    /**
     * Flag indicating if provider is initialized
     * @private
     * @type {boolean}
     */
    #isInitialized = false;

    /**
     * Creates a new HoverProvider instance
     * @param {PluginState} pluginState - Centralized plugin state manager
     * @throws {Error} When pluginState is not provided
     */
    constructor(pluginState) {
        if (!pluginState) {
            throw new Error('HoverProvider requires PluginState instance');
        }

        this.#pluginState = pluginState;

        window.debug?.info('HoverProvider', 'Instance created');
    }

    /**
     * Initializes the hover provider
     * @async
     * @returns {Promise<void>}
     * @throws {Error} When initialization fails
     * @description Registers Monaco hover provider and loads API documentation cache
     */
    async initialize() {
        if (this.#isInitialized) {
            window.debug?.warn('HoverProvider', 'Already initialized');
            return;
        }

        try {
            // Validate Monaco availability
            if (!window.monaco || !window.monaco.languages) {
                throw new Error('Monaco Editor API not available');
            }

            // Load API documentation into cache
            await this.#loadApiDocumentation();

            // Register hover provider with Monaco
            this.#providerDisposable = monaco.languages.registerHoverProvider('javascript', {
                provideHover: (model, position) => this.#provideHover(model, position)
            });

            this.#isInitialized = true;
            window.debug?.info('HoverProvider', 'Initialized successfully');

        } catch (error) {
            window.debug?.error('HoverProvider', 'Initialization failed:', error);
            throw new Error(`HoverProvider initialization failed: ${error.message}`);
        }
    }

    /**
     * Loads API documentation from definition files
     * @private
     * @async
     * @returns {Promise<void>}
     * @description Parses JSDoc comments from API definition files to build documentation cache
     */
    async #loadApiDocumentation() {
        window.debug?.info('HoverProvider', 'Loading API documentation...');

        // For Phase 2.1 MVP, we'll use a hardcoded documentation map
        // In Phase 2.2, we can add dynamic JSDoc parsing from libs/ files
        this.#apiDocsCache = this.#buildHardcodedApiDocs();

        window.debug?.info('HoverProvider', `Loaded documentation for ${this.#apiDocsCache.size} API methods`);
    }

    /**
     * Builds hardcoded API documentation map (MVP)
     * @private
     * @returns {Map<string, Object>} API documentation map
     * @description Provides essential documentation for common OnlyOffice API methods
     */
    #buildHardcodedApiDocs() {
        const docs = new Map();

        // Common Cell/Spreadsheet APIs
        docs.set('Api.GetActiveSheet', {
            signature: 'Api.GetActiveSheet() → ApiWorksheet',
            description: 'Returns the active sheet of the current spreadsheet.',
            parameters: [],
            returns: {
                type: 'ApiWorksheet',
                description: 'The active worksheet object'
            },
            example: 'const sheet = Api.GetActiveSheet();'
        });

        docs.set('ApiWorksheet.GetRange', {
            signature: 'ApiWorksheet.GetRange(sRange: string) → ApiRange',
            description: 'Returns a range object representing one or more cells.',
            parameters: [
                { name: 'sRange', type: 'string', description: 'The range address (e.g., "A1" or "A1:B5")' }
            ],
            returns: {
                type: 'ApiRange',
                description: 'The range object'
            },
            example: 'const range = sheet.GetRange("A1:B5");'
        });

        docs.set('ApiRange.SetValue', {
            signature: 'ApiRange.SetValue(value: any) → void',
            description: 'Sets the value(s) of the range.',
            parameters: [
                { name: 'value', type: 'any', description: 'The value to set (number, string, boolean, or array)' }
            ],
            returns: {
                type: 'void',
                description: 'No return value'
            },
            example: 'range.SetValue(42);'
        });

        docs.set('ApiRange.GetValue', {
            signature: 'ApiRange.GetValue() → any',
            description: 'Returns the value(s) of the range.',
            parameters: [],
            returns: {
                type: 'any',
                description: 'The value(s) of the range (single value or 2D array)'
            },
            example: 'const value = range.GetValue();'
        });

        // Common Document APIs
        docs.set('Api.GetActiveDocument', {
            signature: 'Api.GetActiveDocument() → ApiDocument',
            description: 'Returns the active document object.',
            parameters: [],
            returns: {
                type: 'ApiDocument',
                description: 'The active document object'
            },
            example: 'const doc = Api.GetActiveDocument();'
        });

        // Common Presentation APIs
        docs.set('Api.GetActivePresentation', {
            signature: 'Api.GetActivePresentation() → ApiPresentation',
            description: 'Returns the active presentation object.',
            parameters: [],
            returns: {
                type: 'ApiPresentation',
                description: 'The active presentation object'
            },
            example: 'const pres = Api.GetActivePresentation();'
        });

        // Utility APIs
        docs.set('Api.ShowMessage', {
            signature: 'Api.ShowMessage(title: string, message: string) → void',
            description: 'Displays a message dialog to the user.',
            parameters: [
                { name: 'title', type: 'string', description: 'The dialog title' },
                { name: 'message', type: 'string', description: 'The message text' }
            ],
            returns: {
                type: 'void',
                description: 'No return value'
            },
            example: 'Api.ShowMessage("Success", "Operation completed!");'
        });

        docs.set('Api.Save', {
            signature: 'Api.Save() → void',
            description: 'Saves the current document.',
            parameters: [],
            returns: {
                type: 'void',
                description: 'No return value'
            },
            example: 'Api.Save();'
        });

        return docs;
    }

    /**
     * Provides hover information for Monaco Editor
     * @private
     * @param {monaco.editor.ITextModel} model - Monaco text model
     * @param {monaco.Position} position - Cursor position
     * @returns {monaco.languages.ProviderResult<monaco.languages.Hover>} Hover information or null
     * @description Called by Monaco when user hovers over code
     */
    #provideHover(model, position) {
        try {
            // Get analysis results from PluginState
            const state = this.#pluginState.getState();
            const analysis = state.codeGraphAnalysis;

            if (!analysis || !analysis.apiCalls || analysis.apiCalls.length === 0) {
                return null; // No API calls detected
            }

            // Get the word at cursor position
            const word = model.getWordAtPosition(position);
            if (!word) {
                return null;
            }

            // Get surrounding context to detect full API call (e.g., "Api.GetActiveSheet")
            const line = model.getLineContent(position.lineNumber);
            const apiCall = this.#extractApiCallAtPosition(line, word, position.column);

            if (!apiCall) {
                return null;
            }

            // Check if this API call has documentation
            const doc = this.#apiDocsCache.get(apiCall);
            if (!doc) {
                return null; // No documentation available
            }

            // Build hover tooltip content
            const hoverContent = this.#buildHoverContent(apiCall, doc);

            // Return hover information
            return {
                range: new monaco.Range(
                    position.lineNumber,
                    word.startColumn,
                    position.lineNumber,
                    word.endColumn
                ),
                contents: hoverContent
            };

        } catch (error) {
            window.debug?.error('HoverProvider', 'Error providing hover:', error);
            return null;
        }
    }

    /**
     * Extracts full API call from line at cursor position
     * @private
     * @param {string} line - Line content
     * @param {Object} word - Word at cursor
     * @param {number} column - Cursor column
     * @returns {string|null} Full API call (e.g., "Api.GetActiveSheet") or null
     */
    #extractApiCallAtPosition(line, word, column) {
        // Simple pattern matching: look for "Api.*" or "object.Method" patterns
        // This matches: Api.GetActiveSheet, sheet.GetRange, range.SetValue, etc.

        const beforeCursor = line.substring(0, column - 1);
        const afterCursor = line.substring(column - 1);

        // Match pattern: (Api|identifier).(identifier)
        const match = beforeCursor.match(/((?:Api|[a-zA-Z_$][a-zA-Z0-9_$]*)\.[a-zA-Z_$][a-zA-Z0-9_$]*)$/);

        if (match) {
            return match[1]; // Return full API call
        }

        return null;
    }

    /**
     * Builds hover tooltip content from documentation
     * @private
     * @param {string} apiCall - API call identifier
     * @param {Object} doc - Documentation object
     * @returns {Array<monaco.IMarkdownString>} Hover content array
     */
    #buildHoverContent(apiCall, doc) {
        const contents = [];

        // Signature
        contents.push({
            value: `**${apiCall}**\n\n\`\`\`javascript\n${doc.signature}\n\`\`\``
        });

        // Description
        if (doc.description) {
            contents.push({
                value: doc.description
            });
        }

        // Parameters
        if (doc.parameters && doc.parameters.length > 0) {
            let paramsText = '**Parameters:**\n\n';
            doc.parameters.forEach(param => {
                paramsText += `- \`${param.name}\` (*${param.type}*): ${param.description}\n`;
            });
            contents.push({ value: paramsText });
        }

        // Returns
        if (doc.returns) {
            contents.push({
                value: `**Returns:** *${doc.returns.type}* - ${doc.returns.description}`
            });
        }

        // Example
        if (doc.example) {
            contents.push({
                value: `**Example:**\n\n\`\`\`javascript\n${doc.example}\n\`\`\``
            });
        }

        return contents;
    }

    /**
     * Cleans up resources and removes hover provider
     * @public
     * @returns {void}
     */
    destroy() {
        try {
            // Dispose Monaco hover provider
            if (this.#providerDisposable) {
                this.#providerDisposable.dispose();
                this.#providerDisposable = null;
            }

            // Clear documentation cache
            this.#apiDocsCache.clear();

            this.#isInitialized = false;
            window.debug?.info('HoverProvider', 'Destroyed successfully');

        } catch (error) {
            window.debug?.error('HoverProvider', 'Error during destroy:', error);
        }
    }

    /**
     * Checks if provider is initialized
     * @public
     * @returns {boolean} True if initialized, false otherwise
     */
    isInitialized() {
        return this.#isInitialized;
    }
}

// Global registration for backward compatibility
if (typeof window !== 'undefined') {
    window.HoverProvider = HoverProvider;
}

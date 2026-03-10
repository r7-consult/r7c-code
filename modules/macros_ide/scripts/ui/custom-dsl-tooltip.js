/**
 * @fileoverview Custom DSL Tooltip Provider for Monaco Editor
 * @description Provides inline context tooltips for custom DSL syntax in macros
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author R7 Team
 * @version 1.0.0
 */

/**
 * Custom DSL Tooltip Manager for Monaco Editor
 * Provides context-aware tooltips for custom domain-specific language constructs
 */
class CustomDSLTooltipProvider {
    #editor;
    #tooltipElement;
    #currentTooltip = null;
    #hoverTimeout = null;
    #isVisible = false;
    #config;

    constructor(editor) {
        this.#editor = editor;
        this.#config = Object.freeze({
            hoverDelay: 500, // ms
            tooltipClass: 'custom-dsl-tooltip',
            maxWidth: 400,
            hideDelay: 100
        });
        
        this.#initializeTooltip();
        this.#setupEventHandlers();
    }

    /**
     * DSL syntax definitions with tooltip content
     * @private
     */
    #dslDefinitions = {
        // Main R7 Office API Functions
        'Api.GetActiveSheet()': {
            type: 'function',
            description: 'Gets the currently active worksheet in the workbook',
            syntax: 'Api.GetActiveSheet()',
            returns: 'ApiWorksheet',
            example: 'const oSheet = Api.GetActiveSheet();\noSheet.GetRange("A1").SetValue("Hello");',
            category: 'R7 Office API'
        },
        'Api.GetSelection()': {
            type: 'function',
            description: 'Gets the currently selected range in the spreadsheet',
            syntax: 'Api.GetSelection()',
            returns: 'ApiRange',
            example: 'const selection = Api.GetSelection();\nselection.SetValue("Selected");',
            category: 'R7 Office API'
        },
        'Api.GetRange()': {
            type: 'function',
            description: 'Gets a range by address',
            syntax: 'Api.GetRange(sRange)',
            parameters: [
                { name: 'sRange', type: 'string', description: 'Range address (e.g., "A1:C3")' }
            ],
            returns: 'ApiRange',
            example: 'const range = Api.GetRange("A1:C3");\nrange.SetValue("Data");',
            category: 'R7 Office API'
        },
        'Api.GetSheet()': {
            type: 'function',
            description: 'Gets a worksheet by name or index',
            syntax: 'Api.GetSheet(nameOrIndex)',
            parameters: [
                { name: 'nameOrIndex', type: 'string|number', description: 'Sheet name or index' }
            ],
            returns: 'ApiWorksheet',
            example: 'const sheet = Api.GetSheet("Sheet1");\nsheet.SetActive();',
            category: 'R7 Office API'
        },
        'Api.AddSheet()': {
            type: 'function',
            description: 'Adds a new worksheet to the workbook',
            syntax: 'Api.AddSheet(sName)',
            parameters: [
                { name: 'sName', type: 'string', description: 'Name for the new sheet' }
            ],
            returns: 'ApiWorksheet',
            example: 'const newSheet = Api.AddSheet("NewData");\nnewSheet.SetActive();',
            category: 'R7 Office API'
        },
        'Api.CreateColorFromRGB()': {
            type: 'function',
            description: 'Creates a color from RGB values',
            syntax: 'Api.CreateColorFromRGB(r, g, b)',
            parameters: [
                { name: 'r', type: 'number', description: 'Red component (0-255)' },
                { name: 'g', type: 'number', description: 'Green component (0-255)' },
                { name: 'b', type: 'number', description: 'Blue component (0-255)' }
            ],
            returns: 'ApiColor',
            example: 'const red = Api.CreateColorFromRGB(255, 0, 0);\nrange.SetFillColor(red);',
            category: 'R7 Office API'
        },
        'Api.Save()': {
            type: 'function',
            description: 'Saves the current workbook',
            syntax: 'Api.Save()',
            returns: 'void',
            example: 'Api.Save(); // Saves the workbook',
            category: 'R7 Office API'
        },
        'Api.RecalculateAllFormulas()': {
            type: 'function',
            description: 'Recalculates all formulas in the workbook',
            syntax: 'Api.RecalculateAllFormulas(bIsAuto)',
            parameters: [
                { name: 'bIsAuto', type: 'boolean', description: 'Whether to enable auto-calculation' }
            ],
            returns: 'void',
            example: 'Api.RecalculateAllFormulas(true);',
            category: 'R7 Office API'
        },

        // ApiRange Methods
        'SetValue()': {
            type: 'method',
            description: 'Sets the value of a cell or range',
            syntax: 'range.SetValue(value)',
            parameters: [
                { name: 'value', type: 'any', description: 'The value to set (number, string, or formula)' }
            ],
            returns: 'void',
            example: 'range.SetValue("Hello World");\nrange.SetValue(42);\nrange.SetValue("=A1+B1");',
            category: 'ApiRange Methods'
        },
        'GetValue()': {
            type: 'method',
            description: 'Gets the value from a cell or range',
            syntax: 'range.GetValue()',
            returns: 'any',
            example: 'const value = range.GetValue();\nconsole.log("Cell value:", value);',
            category: 'ApiRange Methods'
        },
        'GetFormula()': {
            type: 'method',
            description: 'Gets the formula from a cell',
            syntax: 'range.GetFormula()',
            returns: 'string',
            example: 'const formula = range.GetFormula();\nconsole.log("Formula:", formula);',
            category: 'ApiRange Methods'
        },
        'SetBold()': {
            type: 'method',
            description: 'Sets bold formatting for the range',
            syntax: 'range.SetBold(bBold)',
            parameters: [
                { name: 'bBold', type: 'boolean', description: 'Whether to apply bold formatting' }
            ],
            returns: 'void',
            example: 'range.SetBold(true); // Makes text bold',
            category: 'ApiRange Methods'
        },
        'SetFontSize()': {
            type: 'method',
            description: 'Sets the font size for the range',
            syntax: 'range.SetFontSize(nSize)',
            parameters: [
                { name: 'nSize', type: 'number', description: 'Font size in points' }
            ],
            returns: 'void',
            example: 'range.SetFontSize(14); // Sets font to 14pt',
            category: 'ApiRange Methods'
        },
        'SetFontColor()': {
            type: 'method',
            description: 'Sets the font color for the range',
            syntax: 'range.SetFontColor(oColor)',
            parameters: [
                { name: 'oColor', type: 'ApiColor', description: 'Color object to apply' }
            ],
            returns: 'void',
            example: 'const red = Api.CreateColorFromRGB(255, 0, 0);\nrange.SetFontColor(red);',
            category: 'ApiRange Methods'
        },
        'SetFillColor()': {
            type: 'method',
            description: 'Sets the background fill color for the range',
            syntax: 'range.SetFillColor(oColor)',
            parameters: [
                { name: 'oColor', type: 'ApiColor', description: 'Color object to apply' }
            ],
            returns: 'void',
            example: 'const yellow = Api.CreateColorFromRGB(255, 255, 0);\nrange.SetFillColor(yellow);',
            category: 'ApiRange Methods'
        },
        'GetAddress()': {
            type: 'method',
            description: 'Gets the address of the range',
            syntax: 'range.GetAddress(bAbsolute, bAbsoluteCol, sReferenceStyle, bExternal)',
            parameters: [
                { name: 'bAbsolute', type: 'boolean', description: 'Whether to use absolute row references' },
                { name: 'bAbsoluteCol', type: 'boolean', description: 'Whether to use absolute column references' },
                { name: 'sReferenceStyle', type: 'string', description: 'Reference style ("xlA1" or "xlR1C1")' },
                { name: 'bExternal', type: 'boolean', description: 'Whether to include sheet name' }
            ],
            returns: 'string',
            example: 'const addr = range.GetAddress(true, true, "xlA1", false);\nconsole.log("Address:", addr);',
            category: 'ApiRange Methods'
        },
        'Clear()': {
            type: 'method',
            description: 'Clears the contents and formatting of the range',
            syntax: 'range.Clear()',
            returns: 'void',
            example: 'range.Clear(); // Clears all content and formatting',
            category: 'ApiRange Methods'
        },
        'Copy()': {
            type: 'method',
            description: 'Copies the range to clipboard',
            syntax: 'range.Copy()',
            returns: 'void',
            example: 'range.Copy(); // Copies range to clipboard',
            category: 'ApiRange Methods'
        },
        'Paste()': {
            type: 'method',
            description: 'Pastes clipboard content to the range',
            syntax: 'range.Paste()',
            returns: 'void',
            example: 'range.Paste(); // Pastes from clipboard',
            category: 'ApiRange Methods'
        },

        // ApiWorksheet Methods
        'GetRange()': {
            type: 'method',
            description: 'Gets a range from the worksheet by address',
            syntax: 'worksheet.GetRange(sRange)',
            parameters: [
                { name: 'sRange', type: 'string', description: 'Range address (e.g., "A1:C3")' }
            ],
            returns: 'ApiRange',
            example: 'const range = worksheet.GetRange("A1:C3");\nrange.SetValue("Data");',
            category: 'ApiWorksheet Methods'
        },
        'GetSelection()': {
            type: 'method',
            description: 'Gets the current selection on the worksheet',
            syntax: 'worksheet.GetSelection()',
            returns: 'ApiRange',
            example: 'const selection = worksheet.GetSelection();\nselection.SetBold(true);',
            category: 'ApiWorksheet Methods'
        },
        'SetActive()': {
            type: 'method',
            description: 'Makes this worksheet the active sheet',
            syntax: 'worksheet.SetActive()',
            returns: 'void',
            example: 'worksheet.SetActive(); // Activates the worksheet',
            category: 'ApiWorksheet Methods'
        },
        'GetName()': {
            type: 'method',
            description: 'Gets the name of the worksheet',
            syntax: 'worksheet.GetName()',
            returns: 'string',
            example: 'const name = worksheet.GetName();\nconsole.log("Sheet name:", name);',
            category: 'ApiWorksheet Methods'
        },
        'SetName()': {
            type: 'method',
            description: 'Sets the name of the worksheet',
            syntax: 'worksheet.SetName(sName)',
            parameters: [
                { name: 'sName', type: 'string', description: 'New name for the worksheet' }
            ],
            returns: 'void',
            example: 'worksheet.SetName("DataSheet");\nconsole.log("Sheet renamed");',
            category: 'ApiWorksheet Methods'
        },
        'SetColumnWidth()': {
            type: 'method',
            description: 'Sets the width of specified columns',
            syntax: 'worksheet.SetColumnWidth(nColumn, nWidth)',
            parameters: [
                { name: 'nColumn', type: 'number', description: 'Column index (1-based)' },
                { name: 'nWidth', type: 'number', description: 'Width in points' }
            ],
            returns: 'void',
            example: 'worksheet.SetColumnWidth(1, 100); // Sets column A width to 100pt',
            category: 'ApiWorksheet Methods'
        },
        'SetRowHeight()': {
            type: 'method',
            description: 'Sets the height of specified rows',
            syntax: 'worksheet.SetRowHeight(nRow, nHeight)',
            parameters: [
                { name: 'nRow', type: 'number', description: 'Row index (1-based)' },
                { name: 'nHeight', type: 'number', description: 'Height in points' }
            ],
            returns: 'void',
            example: 'worksheet.SetRowHeight(1, 25); // Sets row 1 height to 25pt',
            category: 'ApiWorksheet Methods'
        },

        // Custom DSL constructs
        '@macro': {
            type: 'annotation',
            description: 'Marks a function as a macro entry point',
            syntax: '@macro(name, description)',
            parameters: [
                { name: 'name', type: 'string', description: 'Macro name' },
                { name: 'description', type: 'string', description: 'Macro description' }
            ],
            example: '@macro("DataProcessor", "Processes spreadsheet data")',
            category: 'DSL Annotations'
        },
        '@param': {
            type: 'annotation',
            description: 'Documents a macro parameter',
            syntax: '@param {type} name - description',
            example: '@param {string} filename - The file to process',
            category: 'DSL Annotations'
        },
        '@return': {
            type: 'annotation',
            description: 'Documents a macro return value',
            syntax: '@return {type} description',
            example: '@return {boolean} True if processing succeeded',
            category: 'DSL Annotations'
        },
        
        // Utility functions
        'CELL()': {
            type: 'function',
            description: 'Creates a cell reference helper',
            syntax: 'CELL(row, col)',
            parameters: [
                { name: 'row', type: 'number', description: 'Row number (1-based)' },
                { name: 'col', type: 'number', description: 'Column number (1-based)' }
            ],
            returns: 'string',
            example: 'const ref = CELL(1, 1); // Returns "A1"',
            category: 'Utility Functions'
        },
        'RANGE()': {
            type: 'function',
            description: 'Creates a range reference helper',
            syntax: 'RANGE(startCell, endCell)',
            parameters: [
                { name: 'startCell', type: 'string', description: 'Start cell reference' },
                { name: 'endCell', type: 'string', description: 'End cell reference' }
            ],
            returns: 'string',
            example: 'const range = RANGE("A1", "C3"); // Returns "A1:C3"',
            category: 'Utility Functions'
        },

        // R7 Office API Practical Examples
        'SetValue_Example': {
            type: 'example',
            description: 'Complete example: Setting values and formulas in cells',
            syntax: 'worksheet.GetRange(address).SetValue(value)',
            example: `// Get active worksheet
let worksheet = Api.GetActiveSheet();
// Set numerical values
worksheet.GetRange("B1").SetValue("2");
worksheet.GetRange("B2").SetValue("2");
// Set text label
worksheet.GetRange("A3").SetValue("2x2=");
// Set formula
worksheet.GetRange("B3").SetValue("=B1*B2");`,
            category: 'R7 Examples'
        },
        'GetSelection_Example': {
            type: 'example',
            description: 'Complete example: Working with selected range',
            syntax: 'Api.GetSelection().SetValue(value)',
            example: `// Get current selection and set value
Api.GetSelection().SetValue("selected");
// Alternative with variable
const selection = Api.GetSelection();
selection.SetBold(true);
selection.SetFontSize(14);`,
            category: 'R7 Examples'
        },
        'GetActiveSheet_Example': {
            type: 'example',
            description: 'Complete example: Working with active worksheet',
            syntax: 'let worksheet = Api.GetActiveSheet()',
            example: `// Get active worksheet
let worksheet = Api.GetActiveSheet();
// Perform operations
worksheet.GetRange("B1").SetValue("2");
worksheet.GetRange("B2").SetValue("2");
worksheet.GetRange("A3").SetValue("2x2=");
worksheet.GetRange("B3").SetValue("=B1*B2");`,
            category: 'R7 Examples'
        },

        // Error Handling Patterns
        'try_catch': {
            type: 'pattern',
            description: 'R7 Office macro error handling pattern',
            syntax: 'try { /* api calls */ } catch (error) { /* handle */ }',
            example: `try {
    const api = Api;
    if (!api) {
        throw new Error('R7 Office API not available');
    }
    // Your macro code here
    console.log('Macro executed successfully');
} catch (error) {
    console.error('Macro execution failed:', error.message);
    // Show error in cell A1
    if (typeof Api !== 'undefined' && Api.GetActiveSheet) {
        const sheet = Api.GetActiveSheet();
        if (sheet) {
            sheet.GetRange('A1').SetValue('Error: ' + error.message);
        }
    }
}`,
            category: 'Error Handling'
        },
        'api_check': {
            type: 'pattern',
            description: 'API availability check pattern',
            syntax: 'const api = Api; if (!api) throw new Error(...)',
            example: `const api = Api;
if (!api) {
    throw new Error('R7 Office API not available');
}
// Safe to use API methods now`,
            category: 'Error Handling'
        },

        // Common Macro Patterns
        'iife_pattern': {
            type: 'pattern',
            description: 'Immediately Invoked Function Expression for macros',
            syntax: '(function() { "use strict"; /* code */ })()',
            example: `(function() {
    'use strict';
    
    try {
        // Your macro code here
        const worksheet = Api.GetActiveSheet();
        worksheet.GetRange("A1").SetValue("Hello R7!");
    } catch (error) {
        console.error('Error:', error.message);
    }
})();`,
            category: 'Macro Patterns'
        },
        'strict_mode': {
            type: 'pattern',
            description: 'Use strict mode in JavaScript macros',
            syntax: '"use strict";',
            example: `(function() {
    'use strict';
    // Strict mode enables better error checking
    // and prevents common JavaScript pitfalls
})();`,
            category: 'Macro Patterns'
        }
    };

    /**
     * Initializes tooltip DOM element
     * @private
     */
    #initializeTooltip() {
        this.#tooltipElement = document.createElement('div');
        this.#tooltipElement.className = this.#config.tooltipClass;
        try {
            window.TestId?.setTestId?.(this.#tooltipElement, 'editor-custom-dsl-tooltip');
        } catch (_) {}
        this.#tooltipElement.style.cssText = `
            position: absolute;
            z-index: 1000;
            background: #2d3142;
            color: #ffffff;
            padding: 12px 16px;
            border-radius: 6px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            font-size: 13px;
            line-height: 1.4;
            max-width: ${this.#config.maxWidth}px;
            word-wrap: break-word;
            border: 1px solid #4a5568;
            display: none;
            pointer-events: none;
        `;

        // Add theme-aware styles
        this.#applyThemeStyles(document.body.classList.contains('theme-type-dark') ? 'dark' : 'light');
        
        document.body.appendChild(this.#tooltipElement);
    }

    #applyThemeStyles(theme) {
        if (!this.#tooltipElement) return;
        if (theme === 'dark') {
            this.#tooltipElement.style.background = '#1a202c';
            this.#tooltipElement.style.color = '#ffffff';
            this.#tooltipElement.style.borderColor = '#2d3748';
            this.#tooltipElement.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.3)';
        } else {
            this.#tooltipElement.style.background = '#ffffff';
            this.#tooltipElement.style.color = '#2d3142';
            this.#tooltipElement.style.borderColor = '#e2e8f0';
            this.#tooltipElement.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.15)';
        }
    }

    /**
     * Sets up event handlers for tooltip interaction
     * @private
     */
    #setupEventHandlers() {
        // Monaco Editor event handlers
        if (this.#editor.onMouseMove) {
            // Monaco Editor
            this.#editor.onMouseMove((e) => {
                this.#handleMouseMove(e);
            });

            this.#editor.onMouseLeave(() => {
                this.#hideTooltip();
            });

            this.#editor.onMouseDown(() => {
                this.#hideTooltip();
            });

            this.#editor.onDidScrollChange(() => {
                this.#hideTooltip();
            });

            this.#editor.onDidChangeModelContent(() => {
                this.#hideTooltip();
            });
        } else {
            // ACE Editor fallback
            this.#editor.on('mousemove', (e) => {
                this.#handleMouseMove(e);
            });

            this.#editor.on('mouseleave', () => {
                this.#hideTooltip();
            });

            this.#editor.on('click', () => {
                this.#hideTooltip();
            });

            if (this.#editor.getSession) {
                this.#editor.getSession().on('changeScrollTop', () => {
                    this.#hideTooltip();
                });

                this.#editor.getSession().on('change', () => {
                    this.#hideTooltip();
                });
            }
        }
    }

    /**
     * Handles mouse move events for tooltip triggering
     * @param {Object} e - Mouse event
     * @private
     */
    #handleMouseMove(e) {
        if (this.#hoverTimeout) {
            clearTimeout(this.#hoverTimeout);
        }

        this.#hoverTimeout = setTimeout(() => {
            try {
                let position, word, context;
                
                if (this.#editor.getTargetAtClientPoint) {
                    // Monaco Editor
                    const target = this.#editor.getTargetAtClientPoint(e.clientX, e.clientY);
                    if (target && target.position) {
                        position = target.position;
                        const model = this.#editor.getModel();
                        if (model) {
                            const line = model.getLineContent(position.lineNumber);
                            const wordAtPosition = model.getWordAtPosition(position);
                            word = wordAtPosition ? wordAtPosition.word : '';
                            context = this.#getContextAroundPositionMonaco(position.lineNumber, position.column, line);
                        }
                    }
                } else if (this.#editor.renderer && this.#editor.getSession) {
                    // ACE Editor
                    position = this.#editor.renderer.screenToTextCoordinates(e.clientX, e.clientY);
                    const session = this.#editor.getSession();
                    const line = session.getLine(position.row);
                    
                    if (line) {
                        const wordRange = session.getWordRange(position.row, position.column);
                        word = session.getTextRange(wordRange);
                        context = this.#getContextAroundPosition(position.row, position.column);
                    }
                }
                
                if (word && context) {
                    this.#showTooltipForContext(word, context, e.clientX, e.clientY);
                }
            } catch (error) {
                // Silently ignore errors in tooltip handling
                console.debug('Tooltip error:', error);
            }
        }, this.#config.hoverDelay);
    }

    /**
     * Gets context around a specific position for better DSL recognition (Monaco Editor)
     * @param {number} lineNumber - Line number (1-based)
     * @param {number} column - Column number (1-based)
     * @param {string} line - Line content
     * @returns {string} Context string
     * @private
     */
    #getContextAroundPositionMonaco(lineNumber, column, line) {
        if (!line) return '';
        
        // Get some characters before and after for context
        const start = Math.max(0, column - 20);
        const end = Math.min(line.length, column + 20);
        
        return line.substring(start, end);
    }

    /**
     * Gets context around a specific position for better DSL recognition (ACE Editor)
     * @param {number} row - Row number
     * @param {number} col - Column number
     * @returns {string} Context string
     * @private
     */
    #getContextAroundPosition(row, col) {
        const session = this.#editor.getSession();
        const line = session.getLine(row);
        
        // Get some characters before and after for context
        const start = Math.max(0, col - 20);
        const end = Math.min(line.length, col + 20);
        
        return line.substring(start, end);
    }

    /**
     * Shows tooltip for recognized DSL context
     * @param {string} word - Word under cursor
     * @param {string} context - Surrounding context
     * @param {number} x - Mouse X position
     * @param {number} y - Mouse Y position
     * @private
     */
    #showTooltipForContext(word, context, x, y) {
        let tooltipData = null;

        // Try exact match first
        if (this.#dslDefinitions[word]) {
            tooltipData = this.#dslDefinitions[word];
        } else {
            // Try pattern matching for more complex constructs
            tooltipData = this.#findPatternMatch(word, context);
        }

        if (tooltipData) {
            this.#showTooltip(tooltipData, x, y);
        } else {
            this.#hideTooltip();
        }
    }

    /**
     * Finds pattern matches for complex DSL constructs
     * @param {string} word - Word under cursor
     * @param {string} context - Surrounding context
     * @returns {Object|null} Tooltip data or null
     * @private
     */
    #findPatternMatch(word, context) {
        // Escape special regex characters in the word
        let escapedWord;
        try {
            escapedWord = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        } catch (error) {
            console.warn('Error escaping word:', error, 'word:', word);
            return null;
        }
        
        // Validate escaped word before using in regex
        if (!escapedWord) {
            console.warn('Unable to escape word for regex:', word);
            return null;
        }
        
        try {
            // Check for function calls with parentheses
            const functionPattern = new RegExp(`\\b${escapedWord}\\s*\\(`);
            if (functionPattern.test(context)) {
                const functionKey = `${word}()`;
                if (this.#dslDefinitions[functionKey]) {
                    return this.#dslDefinitions[functionKey];
                }
            }
        } catch (error) {
            console.warn('Regex error in function pattern matching:', error, 'word:', word);
        }

        try {
            // Check for method calls
            const methodPattern = new RegExp(`\\.\\s*${escapedWord}\\s*\\(`);
            if (methodPattern.test(context)) {
                const methodKey = `${word}()`;
                if (this.#dslDefinitions[methodKey]) {
                    return this.#dslDefinitions[methodKey];
                }
            }
        } catch (error) {
            console.warn('Regex error in method pattern matching:', error, 'word:', word);
        }

        // Check for annotations
        if (word.startsWith('@')) {
            return this.#dslDefinitions[word];
        }

        // Check for OnlyOffice API patterns
        if (word === 'Api' && /Api\.\w+/.test(context)) {
            const match = context.match(/Api\.(\w+)/);
            if (match) {
                const apiMethod = `Api.${match[1]}()`;
                return this.#dslDefinitions[apiMethod];
            }
        }

        // Check for R7 example patterns
        if (word === 'SetValue' && /SetValue.*Example|Example.*SetValue/.test(context)) {
            return this.#dslDefinitions['SetValue_Example'];
        }
        if (word === 'GetSelection' && /GetSelection.*Example|Example.*GetSelection/.test(context)) {
            return this.#dslDefinitions['GetSelection_Example'];
        }
        if (word === 'GetActiveSheet' && /GetActiveSheet.*Example|Example.*GetActiveSheet/.test(context)) {
            return this.#dslDefinitions['GetActiveSheet_Example'];
        }

        // Check for error handling patterns
        if (word === 'try' && /try\s*\{/.test(context)) {
            return this.#dslDefinitions['try_catch'];
        }
        if (word === 'catch' && /catch\s*\(/.test(context)) {
            return this.#dslDefinitions['try_catch'];
        }
        if ((word === 'api' || word === 'Api') && /const\s+api\s*=\s*Api/.test(context)) {
            return this.#dslDefinitions['api_check'];
        }

        // Check for macro patterns
        if (word === 'function' && /\(function\(\)/.test(context)) {
            return this.#dslDefinitions['iife_pattern'];
        }
        if (word === 'strict' && /(use strict|'use strict')/.test(context)) {
            return this.#dslDefinitions['strict_mode'];
        }

        return null;
    }

    /**
     * Shows tooltip with formatted content
     * @param {Object} data - Tooltip data
     * @param {number} x - X position
     * @param {number} y - Y position
     * @private
     */
    #showTooltip(data, x, y) {
        const content = this.#formatTooltipContent(data);
        this.#tooltipElement.innerHTML = content;
        
        // Position tooltip
        this.#positionTooltip(x, y);
        
        this.#tooltipElement.style.display = 'block';
        this.#isVisible = true;
        this.#currentTooltip = data;
    }

    /**
     * Formats tooltip content with HTML
     * @param {Object} data - Tooltip data
     * @returns {string} Formatted HTML content
     * @private
     */
    #formatTooltipContent(data) {
        let html = `
            <div style="margin-bottom: 8px;">
                <strong style="color: #63b3ed;">${data.syntax || data.description}</strong>
                <span style="background: #4a5568; padding: 2px 6px; border-radius: 3px; font-size: 11px; margin-left: 8px;">${data.type}</span>
            </div>
        `;

        if (data.description && data.syntax) {
            html += `<div style="margin-bottom: 8px; color: #a0aec0;">${data.description}</div>`;
        }

        if (data.parameters && data.parameters.length > 0) {
            html += `<div style="margin-bottom: 8px;">
                <strong style="color: #68d391;">Parameters:</strong>
                <ul style="margin: 4px 0 0 16px; padding: 0;">`;
            
            data.parameters.forEach(param => {
                html += `<li style="margin-bottom: 2px;">
                    <code style="background: #4a5568; padding: 1px 4px; border-radius: 2px;">${param.name}</code>
                    <span style="color: #fbb6ce;">{${param.type}}</span> - ${param.description}
                </li>`;
            });
            
            html += `</ul></div>`;
        }

        if (data.returns) {
            html += `<div style="margin-bottom: 8px;">
                <strong style="color: #f6e05e;">Returns:</strong> 
                <span style="color: #fbb6ce;">{${data.returns}}</span>
            </div>`;
        }

        if (data.example) {
            html += `<div style="margin-bottom: 4px;">
                <strong style="color: #9f7aea;">Example:</strong>
                <pre style="background: #1a202c; padding: 8px; border-radius: 4px; margin: 4px 0 0 0; font-size: 12px; overflow-x: auto;"><code>${data.example}</code></pre>
            </div>`;
        }

        if (data.category) {
            html += `<div style="font-size: 11px; color: #718096; margin-top: 8px; border-top: 1px solid #4a5568; padding-top: 4px;">
                Category: ${data.category}
            </div>`;
        }

        return html;
    }

    /**
     * Positions tooltip relative to cursor
     * @param {number} x - X position
     * @param {number} y - Y position
     * @private
     */
    #positionTooltip(x, y) {
        const tooltip = this.#tooltipElement;
        const offset = 10;
        
        // Initial positioning
        tooltip.style.left = `${x + offset}px`;
        tooltip.style.top = `${y + offset}px`;
        
        // Adjust if tooltip goes off screen
        const rect = tooltip.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        
        // Adjust horizontal position
        if (rect.right > viewportWidth) {
            tooltip.style.left = `${x - rect.width - offset}px`;
        }
        
        // Adjust vertical position
        if (rect.bottom > viewportHeight) {
            tooltip.style.top = `${y - rect.height - offset}px`;
        }
    }

    /**
     * Hides the tooltip
     * @private
     */
    #hideTooltip() {
        if (this.#hoverTimeout) {
            clearTimeout(this.#hoverTimeout);
            this.#hoverTimeout = null;
        }

        if (this.#isVisible) {
            this.#tooltipElement.style.display = 'none';
            this.#isVisible = false;
            this.#currentTooltip = null;
        }
    }

    /**
     * Adds custom DSL definition
     * @param {string} key - DSL key/pattern
     * @param {Object} definition - Definition object
     */
    addDSLDefinition(key, definition) {
        this.#dslDefinitions[key] = definition;
    }

    /**
     * Removes DSL definition
     * @param {string} key - DSL key to remove
     */
    removeDSLDefinition(key) {
        delete this.#dslDefinitions[key];
    }

    /**
     * Updates theme styles
     * @param {string} theme - Theme type ('light' or 'dark')
     */
    updateTheme(theme) {
        this.#applyThemeStyles(theme);
    }

    /**
     * Destroys the tooltip provider and cleans up
     */
    destroy() {
        this.#hideTooltip();
        
        if (this.#tooltipElement && this.#tooltipElement.parentNode) {
            this.#tooltipElement.parentNode.removeChild(this.#tooltipElement);
        }
        
        // Remove event listeners (ACE editor will handle this)
        this.#editor = null;
        this.#tooltipElement = null;
    }
}

// Export for global access
if (typeof window !== 'undefined') {
    window.CustomDSLTooltipProvider = CustomDSLTooltipProvider;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CustomDSLTooltipProvider;
}

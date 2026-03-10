/**
 * @fileoverview Monaco Editor Component for OnlyOffice UI SDK
 * @description Advanced code editor component with syntax highlighting and IntelliSense
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * Monaco Editor Component Class
 * Provides advanced code editing capabilities with syntax highlighting and IntelliSense
 */
class MonacoEditor extends ComponentBase {
    #editor = null;
    #monacoLoaded = false;
    #loadingPromise = null;
    #currentTheme = 'vs';
    #apiLibraries = new Map();
    #changeHandler = null;
    #isDisposed = false;

    /**
     * Gets default configuration for Monaco Editor
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            language: 'javascript',
            theme: 'auto',
            fontSize: 14,
            fontFamily: 'Menlo, Monaco, "Courier New", monospace',
            tabSize: 4,
            wordWrap: 'on',
            lineNumbers: 'on',
            minimap: {
                enabled: false
            },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            unicodeHighlight: {
                ambiguousCharacters: false,
                invisibleCharacters: false
            },
            suggest: {
                showKeywords: true,
                showSnippets: true,
                showClasses: true,
                showFunctions: true,
                showVariables: true,
                showModules: true,
                showProperties: true,
                showEvents: true,
                showOperators: true,
                showUnits: true,
                showValues: true,
                showConstants: true,
                showEnums: true,
                showEnumMembers: true,
                showStructs: true,
                showTypeParameters: true
            },
            quickSuggestions: {
                other: true,
                comments: false,
                strings: false
            },
            quickSuggestionsDelay: 100,
            folding: true,
            foldingStrategy: 'indentation',
            showFoldingControls: 'always',
            bracketPairColorization: {
                enabled: true
            },
            guides: {
                bracketPairs: true,
                indentation: true
            },
            matchBrackets: 'always',
            autoClosingBrackets: 'always',
            autoClosingQuotes: 'always',
            autoIndent: 'full',
            formatOnType: true,
            formatOnPaste: true,
            dragAndDrop: true,
            links: true,
            contextmenu: true,
            mouseWheelZoom: true,
            wordBasedSuggestions: true,
            semanticHighlighting: true,
            renderWhitespace: 'selection',
            renderControlCharacters: false,
            renderIndentGuides: true,
            hideCursorInOverviewRuler: false,
            overviewRulerBorder: true,
            overviewRulerLanes: 3,
            cursorBlinking: 'blink',
            cursorSmoothCaretAnimation: true,
            cursorStyle: 'line',
            cursorWidth: 2,
            fontLigatures: true,
            smoothScrolling: true,
            multiCursorModifier: 'ctrlCmd',
            accessibilitySupport: 'auto',
            apiLibraries: {
                enabled: true,
                libraries: [
                    { name: 'cell', url: './libs/cell/api.js' },
                    { name: 'slide', url: './libs/slide/api.js' },
                    { name: 'word', url: './libs/word/api.js' }
                ]
            },
            aceCompatibility: {
                enabled: true,
                setValue: true,
                getValue: true,
                focus: true,
                clearSelection: true,
                getSession: true
            },
            performance: {
                largeFileOptimizations: true,
                maxTokenizationLineLength: 20000,
                maxWorkers: 4
            },
            accessibility: {
                verboseDescriptions: true,
                announceChanges: true
            }
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#loadMonaco();
        await this.#configureMonacoEnvironment();
        await this.#setupStateManagement();
        this.#log('info', 'Monaco Editor initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('Monaco Editor container not set');
        }

        await this.#createEditor();
        await this.#setupEventHandlers();
        await this.#loadApiLibraries();
        await this.#applyTheme();
        
        this.#log('info', 'Monaco Editor rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        if (this.#editor) {
            this.#editor.dispose();
            this.#editor = null;
        }
        
        this.#isDisposed = true;
        this.#apiLibraries.clear();
        this.#log('info', 'Monaco Editor destroyed');
    }

    /**
     * Gets the current editor value
     * @returns {string} Current editor content
     */
    getValue() {
        return this.#editor ? this.#editor.getValue() : '';
    }

    /**
     * Sets the editor value
     * @param {string} value - Content to set
     * @param {number} [cursorPos=-1] - Cursor position (-1 for end)
     * @returns {Promise<void>}
     */
    async setValue(value, cursorPos = -1) {
        if (!this.#editor) {
            await this.getStateManager()?.setState('monacoEditor.pendingValue', value);
            return;
        }

        const content = value || '';
        this.#editor.setValue(content);
        
        if (cursorPos === -1) {
            this.#moveCursorToEnd();
        } else if (cursorPos > 0) {
            this.#setCursorPosition(cursorPos);
        }

        await this.getStateManager()?.setState('monacoEditor.value', content);
        this.emit('editor:value-changed', { value: content });
    }

    /**
     * Gets the current cursor position
     * @returns {Object} Position object with line and column
     */
    getCursorPosition() {
        if (!this.#editor) return { line: 1, column: 1 };

        const position = this.#editor.getPosition();
        return {
            line: position.lineNumber,
            column: position.column
        };
    }

    /**
     * Sets the cursor position
     * @param {number} line - Line number
     * @param {number} column - Column number
     */
    setCursorPosition(line, column) {
        if (this.#editor) {
            this.#editor.setPosition({ lineNumber: line, column: column });
        }
    }

    /**
     * Inserts text at current cursor position
     * @param {string} text - Text to insert
     */
    insertText(text) {
        if (!this.#editor) return;

        const selection = this.#editor.getSelection();
        const id = { major: 1, minor: 1 };
        const op = { 
            identifier: id, 
            range: selection, 
            text: text, 
            forceMoveMarkers: true 
        };
        this.#editor.executeEdits("insert-text", [op]);
    }

    /**
     * Focuses the editor
     */
    focus() {
        if (this.#editor) {
            this.#editor.focus();
        }
    }

    /**
     * Clears the current selection
     */
    clearSelection() {
        if (this.#editor) {
            const position = this.#editor.getPosition();
            this.#editor.setSelection(new monaco.Range(
                position.lineNumber, position.column,
                position.lineNumber, position.column
            ));
        }
    }

    /**
     * Sets the editor language
     * @param {string} language - Language ID
     */
    setLanguage(language) {
        if (this.#editor) {
            monaco.editor.setModelLanguage(this.#editor.getModel(), language);
            this.emit('editor:language-changed', { language });
        }
    }

    /**
     * Gets the current language
     * @returns {string} Current language ID
     */
    getLanguage() {
        return this.#editor ? this.#editor.getModel().getLanguageId() : 'javascript';
    }

    /**
     * Sets read-only mode
     * @param {boolean} readOnly - Whether editor should be read-only
     */
    setReadOnly(readOnly) {
        if (this.#editor) {
            this.#editor.updateOptions({ readOnly });
            this.emit('editor:readonly-changed', { readOnly });
        }
    }

    /**
     * Sets font size
     * @param {number} size - Font size in pixels
     */
    setFontSize(size) {
        if (this.#editor) {
            this.#editor.updateOptions({ fontSize: size });
            this.emit('editor:font-size-changed', { fontSize: size });
        }
    }

    /**
     * Updates editor options
     * @param {Object} options - Options to update
     */
    updateOptions(options) {
        if (this.#editor) {
            this.#editor.updateOptions(options);
            this.emit('editor:options-changed', { options });
        }
    }

    /**
     * Resizes the editor to fit its container
     */
    resize() {
        if (this.#editor) {
            this.#editor.layout();
        }
    }

    /**
     * Gets the Monaco editor instance
     * @returns {monaco.editor.IStandaloneCodeEditor|null} Editor instance
     */
    getEditor() {
        return this.#editor;
    }

    /**
     * Gets a session object (ACE Editor compatibility)
     * @returns {Object} Session-like object
     */
    getSession() {
        return {
            getValue: () => this.getValue(),
            setValue: (value) => this.setValue(value),
            setMode: (mode) => this.setLanguage(mode.replace('ace/mode/', ''))
        };
    }

    /**
     * Adds a custom API library for IntelliSense
     * @param {string} name - Library name
     * @param {string} content - Library content
     * @returns {Promise<void>}
     */
    async addApiLibrary(name, content) {
        if (!this.#monacoLoaded) {
            await this.#loadMonaco();
        }

        const libUri = `inmemory://${name}`;
        monaco.languages.typescript.javascriptDefaults.addExtraLib(content, libUri);
        monaco.editor.createModel(content, 'javascript', monaco.Uri.parse(libUri));
        
        this.#apiLibraries.set(name, content);
        this.emit('editor:api-library-added', { name, libUri });
    }

    /**
     * Removes an API library
     * @param {string} name - Library name
     */
    removeApiLibrary(name) {
        if (this.#apiLibraries.has(name)) {
            this.#apiLibraries.delete(name);
            // Monaco doesn't have a direct way to remove libraries, 
            // but we can track them for future reference
            this.emit('editor:api-library-removed', { name });
        }
    }

    /**
     * Loads Monaco Editor library
     * @private
     */
    async #loadMonaco() {
        if (this.#monacoLoaded) return;
        
        if (this.#loadingPromise) {
            return this.#loadingPromise;
        }

        this.#loadingPromise = new Promise((resolve, reject) => {
            if (typeof monaco !== 'undefined') {
                this.#monacoLoaded = true;
                resolve();
                return;
            }

            // Check if Monaco is being loaded
            if (typeof window !== 'undefined' && window.monaco) {
                this.#monacoLoaded = true;
                resolve();
                return;
            }

            // Wait for Monaco to be loaded
            let timeoutId = null;
            const checkInterval = setInterval(() => {
                if (typeof monaco !== 'undefined') {
                    clearInterval(checkInterval);
                    if (timeoutId) clearTimeout(timeoutId);
                    this.#monacoLoaded = true;
                    resolve();
                } else if (typeof window !== 'undefined' && window.monacoLoadError) {
                    clearInterval(checkInterval);
                    if (timeoutId) clearTimeout(timeoutId);
                    reject(new Error(window.monacoLoadError));
                }
            }, 100);

            // Timeout after 15 seconds
            timeoutId = setTimeout(() => {
                clearInterval(checkInterval);
                reject(new Error('Monaco Editor loading timeout'));
            }, 15000);
        });

        return this.#loadingPromise;
    }

    /**
     * Configures Monaco environment
     * @private
     */
    async #configureMonacoEnvironment() {
        if (typeof window === 'undefined' || !window.location) return;

        const pathToDocument = window.location.pathname.substring(
            0, window.location.pathname.lastIndexOf('/')
        );
        
        const proxy = URL.createObjectURL(new Blob([`
            self.MonacoEnvironment = {
                baseUrl: 'file://${pathToDocument}/modules/macros_ide/vendor/monaco/min/'
            };
            importScripts('file://${pathToDocument}/modules/macros_ide/vendor/monaco/min/vs/base/worker/workerMain.js');
        `], { type: 'text/javascript' }));

        window.MonacoEnvironment = {
            getWorkerUrl: () => proxy
        };
    }

    /**
     * Sets up state management integration
     * @private
     */
    async #setupStateManagement() {
        const stateManager = this.getStateManager();
        if (!stateManager) return;

        // Subscribe to state changes
        stateManager.subscribe('monacoEditor.theme', (theme) => {
            this.#updateTheme(theme);
        });

        stateManager.subscribe('monacoEditor.language', (language) => {
            this.setLanguage(language);
        });

        stateManager.subscribe('monacoEditor.fontSize', (fontSize) => {
            this.setFontSize(fontSize);
        });

        // Initialize state
        await stateManager.setState('monacoEditor.initialized', true);
    }

    /**
     * Creates the Monaco editor instance
     * @private
     */
    async #createEditor() {
        const container = this.getContainer();
        const config = this.getConfig();
        
        // Prepare editor options
        const editorOptions = {
            language: config.language,
            theme: this.#detectTheme(),
            fontSize: config.fontSize,
            fontFamily: config.fontFamily,
            tabSize: config.tabSize,
            wordWrap: config.wordWrap,
            lineNumbers: config.lineNumbers,
            minimap: config.minimap,
            scrollBeyondLastLine: config.scrollBeyondLastLine,
            automaticLayout: config.automaticLayout,
            unicodeHighlight: config.unicodeHighlight,
            suggest: config.suggest,
            quickSuggestions: config.quickSuggestions,
            quickSuggestionsDelay: config.quickSuggestionsDelay,
            folding: config.folding,
            foldingStrategy: config.foldingStrategy,
            showFoldingControls: config.showFoldingControls,
            bracketPairColorization: config.bracketPairColorization,
            guides: config.guides,
            matchBrackets: config.matchBrackets,
            autoClosingBrackets: config.autoClosingBrackets,
            autoClosingQuotes: config.autoClosingQuotes,
            autoIndent: config.autoIndent,
            formatOnType: config.formatOnType,
            formatOnPaste: config.formatOnPaste,
            dragAndDrop: config.dragAndDrop,
            links: config.links,
            contextmenu: config.contextmenu,
            mouseWheelZoom: config.mouseWheelZoom,
            wordBasedSuggestions: config.wordBasedSuggestions,
            renderWhitespace: config.renderWhitespace,
            renderControlCharacters: config.renderControlCharacters,
            renderIndentGuides: config.renderIndentGuides,
            hideCursorInOverviewRuler: config.hideCursorInOverviewRuler,
            overviewRulerBorder: config.overviewRulerBorder,
            overviewRulerLanes: config.overviewRulerLanes,
            cursorBlinking: config.cursorBlinking,
            cursorSmoothCaretAnimation: config.cursorSmoothCaretAnimation,
            cursorStyle: config.cursorStyle,
            cursorWidth: config.cursorWidth,
            fontLigatures: config.fontLigatures,
            smoothScrolling: config.smoothScrolling,
            multiCursorModifier: config.multiCursorModifier,
            accessibilitySupport: config.accessibilitySupport
        };

        // Create editor
        this.#editor = monaco.editor.create(container, editorOptions);
        
        // Apply pending value if exists
        const pendingValue = await this.getStateManager()?.getState('monacoEditor.pendingValue');
        if (pendingValue) {
            this.setValue(pendingValue);
            await this.getStateManager()?.setState('monacoEditor.pendingValue', null);
        }

        this.emit('editor:created', { editor: this.#editor });
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        if (!this.#editor) return;

        // Content change handler
        this.#changeHandler = this.#editor.getModel().onDidChangeContent((event) => {
            if (this.#isDisposed) return;
            
            const value = this.#editor.getValue();
            this.getStateManager()?.setState('monacoEditor.value', value);
            this.emit('editor:content-changed', { value, event });
        });

        // Focus handler
        this.#editor.onDidFocusEditorWidget(() => {
            this.emit('editor:focused');
        });

        // Blur handler
        this.#editor.onDidBlurEditorWidget(() => {
            this.emit('editor:blurred');
        });

        // Cursor position change handler
        this.#editor.onDidChangeCursorPosition((event) => {
            this.emit('editor:cursor-position-changed', {
                position: event.position,
                reason: event.reason
            });
        });

        // Selection change handler
        this.#editor.onDidChangeCursorSelection((event) => {
            this.emit('editor:selection-changed', {
                selection: event.selection,
                reason: event.reason
            });
        });

        // Model language change handler
        this.#editor.onDidChangeModelLanguage((event) => {
            this.emit('editor:language-changed', {
                language: event.newLanguage,
                oldLanguage: event.oldLanguage
            });
        });
    }

    /**
     * Loads API libraries for IntelliSense
     * @private
     */
    async #loadApiLibraries() {
        const config = this.getConfig();
        if (!config.apiLibraries.enabled) return;

        const libraries = config.apiLibraries.libraries || [];
        
        for (const lib of libraries) {
            try {
                const content = await this.#fetchApiLibrary(lib.url);
                await this.addApiLibrary(lib.name, content);
                this.#log('debug', `Loaded API library: ${lib.name}`);
            } catch (error) {
                this.#log('warn', `Failed to load API library ${lib.name}:`, error);
            }
        }
    }

    /**
     * Fetches API library content
     * @param {string} url - Library URL
     * @returns {Promise<string>} Library content
     * @private
     */
    async #fetchApiLibrary(url) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', url, true);
            xhr.onreadystatechange = () => {
                if (xhr.readyState === 4) {
                    if (xhr.status === 200) {
                        resolve(xhr.responseText);
                    } else {
                        reject(new Error(`Failed to load library: ${xhr.status}`));
                    }
                }
            };
            xhr.onerror = () => reject(new Error('Network error loading library'));
            xhr.send();
        });
    }

    /**
     * Detects current theme
     * @returns {string} Monaco theme name
     * @private
     */
    #detectTheme() {
        const config = this.getConfig();
        
        if (config.theme !== 'auto') {
            return config.theme;
        }

        // Detect OnlyOffice theme
        if (typeof window !== 'undefined' && window.Asc?.plugin?.theme) {
            const themeName = window.Asc.plugin.theme.name || window.Asc.plugin.theme.type;
            switch (themeName) {
                case 'theme-dark':
                case 'dark':
                    return 'vs-dark';
                case 'theme-contrast-dark':
                    return 'hc-black';
                case 'theme-light':
                    return 'hc-light';
                default:
                    return 'vs';
            }
        }

        // Detect system theme
        if (typeof window !== 'undefined' && window.matchMedia) {
            const darkMode = window.matchMedia('(prefers-color-scheme: dark)').matches;
            return darkMode ? 'vs-dark' : 'vs';
        }

        return 'vs';
    }

    /**
     * Updates theme
     * @param {string} theme - Theme name
     * @private
     */
    #updateTheme(theme) {
        if (this.#editor && theme && theme !== this.#currentTheme) {
            this.#currentTheme = theme;
            monaco.editor.setTheme(theme);
            this.emit('editor:theme-changed', { theme });
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const theme = this.#detectTheme();
        this.#updateTheme(theme);
    }

    /**
     * Moves cursor to end of content
     * @private
     */
    #moveCursorToEnd() {
        if (!this.#editor) return;

        const model = this.#editor.getModel();
        if (model) {
            const lastLine = model.getLineCount();
            const lastColumn = model.getLineMaxColumn(lastLine);
            this.#editor.setPosition({ lineNumber: lastLine, column: lastColumn });
        }
    }

    /**
     * Sets cursor position by offset
     * @param {number} offset - Character offset
     * @private
     */
    #setCursorPosition(offset) {
        if (!this.#editor) return;

        const model = this.#editor.getModel();
        if (model) {
            const position = model.getPositionAt(offset);
            this.#editor.setPosition(position);
        }
    }

    /**
     * Handles theme change events
     * @param {Object} themeData - Theme data
     * @private
     */
    #handleThemeChange(themeData) {
        const theme = this.#detectTheme();
        this.#updateTheme(theme);
    }

    /**
     * Logs messages with component prefix
     * @param {string} level - Log level
     * @param {string} message - Message to log
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, message, ...args) {
        if (this.getSDK()?.getConfig()?.debug) {
            const prefix = `[MonacoEditor:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export Monaco Editor class
if (typeof window !== 'undefined') {
    window.MonacoEditor = MonacoEditor;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MonacoEditor };
}

export { MonacoEditor };

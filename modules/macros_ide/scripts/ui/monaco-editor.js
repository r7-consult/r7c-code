/**
 * ADR References:
 * - ADR-022-auto-syntax-highlighting
 * - ADR-102-monaco-widget-menu-linux
 * - ADR-105-monaco-overview-ruler-css-class-trigger
 *
 * @fileoverview Monaco Editor integration manager for OnlyOffice Macros Plugin
 * @description Manages Monaco Editor lifecycle, theme synchronization, and IntelliSense integration
 * @module MonacoEditorManager
 * @version 2.3.0
 */

/**
 * Manages Monaco Editor integration with OnlyOffice Plugin environment
 * @class MonacoEditorManager
 * @description Handles editor initialization, theme management, API IntelliSense, and ACE compatibility layer
 */
class MonacoEditorManager {
    /** @private @type {monaco.editor.IStandaloneCodeEditor|null} Monaco editor instance */
    #editor = null;
    /** @private @type {boolean} Initialization status flag */
    #isInitialized = false;
    /** @private @type {string} Current theme identifier */
    #currentTheme = 'vs-dark';
    /** @private @type {string|null} Blob URL for Monaco worker (must be revoked to prevent memory leak) */
    #blobWorkerUrl = null;
    /** @private @type {Object} Default editor configuration */
    #config = {
        language: 'javascript',
        fontSize: 14,
        automaticLayout: true,
        contextmenu: true,
        unicodeHighlight: {
            ambiguousCharacters: false,
        },
        minimap: {
            enabled: true,              // TASK-127 FIX: Enables overview ruler rendering
            size: 'fit',                // Minimal size
            maxColumn: 40,              // Limit width (~14px)
            renderCharacters: false,    // No text rendering (performance)
            showSlider: 'mouseover'     // Hide slider unless hovering
        },
        scrollBeyondLastLine: true,     // TASK-127 ATTEMPT 7: Force bottom padding for artificial overflow
        wordWrap: 'on',
        theme: 'vs',
        // TASK-126-FIX: Force scrollbar to always be visible so overview ruler renders
        // Overview ruler is PART OF the vertical scrollbar - if no scrollbar, no ruler!
        scrollbar: {
            vertical: 'visible',          // CRITICAL: Force vertical scrollbar always visible
            horizontal: 'auto',           // Horizontal can remain auto
            verticalScrollbarSize: 14,    // Standard size for scrollbar
            horizontalScrollbarSize: 10,
            alwaysConsumeMouseWheel: true   // TASK-127 ATTEMPT 7: Force scrollbar rendering
        },
        // TASK-125: Enable overview ruler for error/warning markers in scrollbar
        overviewRulerLanes: 3,        // Number of vertical lanes for markers
        overviewRulerBorder: true,    // Show border around overview ruler
        glyphMargin: true,             // Enable glyph margin for error icons
        // Ensure ruler colors are visible
        rulers: []                     // Vertical column rulers (empty for now)
    };
    /** @private @type {monaco.IDisposable|null} */
    #modelContentDisposable = null;
    /** @private @type {monaco.IDisposable|null} */
    #modelChangeDisposable = null;
    /** RMB controller state (Linux contextmenu reliability) */
    #rmbWaitingNative = false;
    #rmbFallbackArmed = false;
    #rmbMenuActive = false;
    #rmbTimerId = null;
    #rmbPos = { x: 0, y: 0 };
    #suppressNextContextMenu = false;
    #rmbStartTs = 0;

    /** Inline fallback context menu state */
    #inlineMenu = null;
    #inlineMenuDisposers = [];
    #inlineMenuVisible = false;
    #inlineMenuActiveIndex = -1;
    #useWidgetMenu = false;
    #inlineWidget = null;
    #inlineWidgetPosition = null;

    /**
     * Initializes Monaco Editor with configuration
     * @async
     * @param {string} containerId - DOM container ID for editor
     * @param {Object} [options={}] - Additional editor options
     * @returns {Promise<void>}
     * @throws {Error} When initialization fails
     */
    async initialize(containerId, options = {}) {
        if (this.#isInitialized) {
            window.debug?.warn('MonacoEditor', 'Editor already initialized');
            return;
        }

        try {
            try { performance.mark && performance.mark('editor:init:start') } catch (_) {}
            // Configure Monaco environment and language defaults
            await this.#configureMonacoEnvironment();
            this.#configureTypeScriptDefaults();
            this.#registerOnlyOfficeMacroStubs();

            // Merge custom options with defaults
            const editorConfig = { ...this.#config, ...options };

            // Set theme based on OnlyOffice theme
            editorConfig.theme = this.#detectTheme();

            // Create Monaco editor instance
            this.#editor = monaco.editor.create(document.getElementById(containerId), editorConfig);

            // Setup change event handler
            this.#setupEventHandlers();

            // Prepare inline menu listeners (builds lazily on first show)
            this.#prepareInlineMenu();

            // Linux-specific: prefer Monaco content widget menu instead of native portal
            try {
                const isLinux = (() => { try { return /Linux/i.test(navigator?.platform || navigator?.userAgent || '') } catch (_) { return false } })()
                const alwaysOverlay = isLinux && (window.__MonacoAlwaysOverlayOnLinux === true)
                const widgetWanted = isLinux && !alwaysOverlay && (window.__MonacoWidgetMenuOnLinux !== false)
                this.#useWidgetMenu = !!widgetWanted
                if (this.#useWidgetMenu) {
                    this.#editor.updateOptions({ contextmenu: false })
                    this.#editor.onContextMenu?.((e) => {
                        try { e?.event?.preventDefault?.() } catch (_) {}
                        try { e?.event?.stopPropagation?.() } catch (_) {}
                        try { e?.event?.stopImmediatePropagation?.() } catch (_) {}
                        try { this.#editor.focus?.() } catch (_) {}
                        try {
                            const pos = e?.target?.position || this.#editor.getPosition?.()
                            if (pos) this.#showWidgetMenuAtPosition(pos)
                            try { const metrics = window.__MonacoContextMenuMetrics; if (metrics) { metrics.attempts += 1; metrics.overlay = (metrics.overlay || 0) + 1; metrics.fallback += 1 } } catch (_) {}
                        } catch (_) {}
                    })
                }
            } catch (_) {}

            // Ensure editor gains focus on right-click and fallback-open menu if suppressed (Linux quirks)
            // Skip DOM-based orchestrator when using widget menu path
            if (!this.#useWidgetMenu) {
                this.#setupContextMenuFocusGuard();
            }

            // Load OnlyOffice API definitions
            await this.#loadApiDefinitions();

            // TASK-125: Trigger initial validation to ensure scrollbar markers appear
            // METHOD 5: Wait for TypeScript worker and force validation
            await this.#triggerInitialValidation();

            // Register requested context menu actions (Copy, Cut, Comment, Uncomment)
            this.#registerContextMenuActions()
            this.#registerFormattingActions()
            this.#registerSaveKeybinding()
            try {
                if (performance.mark && performance.measure) {
                    performance.mark('editor:init:end')
                    performance.measure('editor:init', 'editor:init:start', 'editor:init:end')
                }
            } catch (_) {}

            // TASK-127 METHOD 1 (Trinity Consensus): Force overview ruler via CSS class trigger
            // Root cause: Monaco's ResizeObserver only fires on CSS class changes, not inline style
            // After 9 failed JavaScript attempts, Trinity Analysis (Sonnet + Gemini + Codex)
            // identified CSS class application as the ONLY reliable solution
            document.body.classList.add('enable-monaco-overview-ruler');
            window.debug?.info('MonacoEditor', 'TASK-127: Applied enable-monaco-overview-ruler CSS class');

            this.#isInitialized = true;
            window.debug?.info('MonacoEditor', 'Editor initialized successfully');

        } catch (error) {
            window.debug?.error('MonacoEditor', 'Failed to initialize editor:', error);
            throw new Error(`Monaco Editor initialization failed: ${error.message}`);
        }
    }

    dispose() {
        try {
            if (this.#modelContentDisposable) {
                this.#modelContentDisposable.dispose();
                this.#modelContentDisposable = null;
            }
        } catch (_) {}
        try {
            if (this.#modelChangeDisposable) {
                this.#modelChangeDisposable.dispose();
                this.#modelChangeDisposable = null;
            }
        } catch (_) {}
        try {
            if (this.#editor) {
                this.#editor.dispose();
                this.#editor = null;
            }
        } catch (_) {}
        try {
            if (this.#blobWorkerUrl) {
                URL.revokeObjectURL(this.#blobWorkerUrl);
                this.#blobWorkerUrl = null;
            }
        } catch (_) {}
        this.#isInitialized = false;
        window.debug?.info('MonacoEditor', 'Editor disposed');
    }

    /**
     * Configures Monaco environment for file:// protocol support
     * @private
     * @async
     * @returns {Promise<void>}
     */
    async #configureMonacoEnvironment() {
        // Wait for Monaco to be loaded
        await this.#waitForMonaco();

        // Get document path for worker configuration
        const pathToDocument = window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/'));

        // WORKAROUND: Configure Monaco environment for file:// protocol using blob URL proxy
        // OPTIMIZATION: Store blob URL reference for cleanup to prevent memory leak
        this.#blobWorkerUrl = URL.createObjectURL(new Blob([`
            self.MonacoEnvironment = {
                baseUrl: 'file://${pathToDocument}/modules/macros_ide/vendor/monaco/min/'
            };
            importScripts('file://${pathToDocument}/modules/macros_ide/vendor/monaco/min/vs/base/worker/workerMain.js');
        `], { type: 'text/javascript' }));

        window.MonacoEnvironment = {
            getWorkerUrl: () => this.#blobWorkerUrl
        };
    }

    /**
     * Configures TypeScript/JavaScript language defaults for Monaco
     * @private
     * @returns {void}
     */
    #configureTypeScriptDefaults() {
        if (!window.monaco?.languages?.typescript) return;

        const { typescript } = monaco.languages;
        const jsDefaults = typescript.javascriptDefaults;
        const tsDefaults = typescript.typescriptDefaults;

        const diagnosticsConfig = {
            noSemanticValidation: false,
            noSyntaxValidation: false,
            diagnosticCodesToIgnore: []
        };

        jsDefaults.setDiagnosticsOptions(diagnosticsConfig);
        tsDefaults.setDiagnosticsOptions(diagnosticsConfig);

        const compilerConfig = {
            allowNonTsExtensions: true,
            allowJs: true,
            checkJs: true,
            target: typescript.ScriptTarget.ES2020,
            module: typescript.ModuleKind.ESNext,
            moduleResolution: typescript.ModuleResolutionKind.NodeJs,
            noLib: false,
            lib: ['es2020', 'dom']
        };

        jsDefaults.setCompilerOptions({ ...compilerConfig });
        tsDefaults.setCompilerOptions({ ...compilerConfig });

        jsDefaults.setEagerModelSync(true);
        tsDefaults.setEagerModelSync(true);
    }

    /**
     * Registers permissive macro API type stubs to reduce false-positive Monaco diagnostics.
     *
     * Why: runtime OnlyOffice API is dynamic and editor-side JS api.js prototypes are stricter
     * than actual macro usage patterns in examples (TS2339/TS2554 noise).
     *
     * @private
     * @returns {void}
     */
    #registerOnlyOfficeMacroStubs() {
        if (!window.monaco?.languages?.typescript) return

        try {
            if (window.__OnlyOfficeMacroStubsLoaded) return

            const stubUri = 'inmemory://onlyoffice-macro-api-stubs.d.ts'
            const stubContent = `
declare global {
  const PARAMS: Record<string, any>;
  const DOCUMENT_PATH: string;

  interface Window {
    CurrentDocumentAPI?: {
      getSnapshot?: (...args: any[]) => Promise<any>;
      [key: string]: any;
    };
    DocumentExportAPI?: {
      exportResultToDocument?: (...args: any[]) => Promise<any>;
      [key: string]: any;
    };
    R7DataService?: {
      ensureBackend?: (...args: any[]) => Promise<any>;
      runQuery?: (...args: any[]) => Promise<any>;
      [key: string]: any;
    };
    [key: string]: any;
  }

  interface ApiRange {
    SetValue(value: any): void;
    GetValue(): any;
    SetFillColor(color: any): void;
    SetFillColor(r: number, g: number, b: number): void;
    SetFillColor(...args: any[]): void;
    [method: string]: any;
  }

  interface ApiWorksheet {
    GetRange(range: string): ApiRange | null;
    GetRange(range1: string | ApiRange, range2: string | ApiRange): ApiRange | null;
    GetRange(range1: string | ApiRange, range2?: string | ApiRange): ApiRange | null;
    GetRange(...args: any[]): ApiRange | null;
    GetSelection(): ApiRange | null;
    [method: string]: any;
  }

  interface ApiRGBColor {
    [method: string]: any;
  }

  interface ApiInterface {
    GetActiveSheet(): ApiWorksheet | null;
    GetSelection(): ApiRange | null;
    GetRange(range: string): ApiRange | null;
    GetRange(range1: string | ApiRange, range2: string | ApiRange): ApiRange | null;
    GetRange(range1: string | ApiRange, range2?: string | ApiRange): ApiRange | null;
    GetRange(...args: any[]): ApiRange | null;
    ShowMessage(title: string, message: string): void;
    AddComment(sText: string, sAuthor?: string): any;
    CreateRGBColor(r: number, g: number, b: number): ApiRGBColor;
    CreateColorFromRGB(r: number, g: number, b: number): ApiRGBColor;
    [method: string]: any;
  }

  const Api: ApiInterface;
}

export {};
`

            const { typescript } = monaco.languages
            typescript.javascriptDefaults.addExtraLib(stubContent, stubUri)
            typescript.typescriptDefaults.addExtraLib(stubContent, stubUri)

            window.__OnlyOfficeMacroStubsLoaded = true
            window.debug?.debug('MonacoEditor', 'OnlyOffice macro type stubs registered')
        } catch (error) {
            window.debug?.warn('MonacoEditor', 'Failed to register macro type stubs:', error)
        }
    }

    /**
     * Trigger initial validation to ensure markers appear immediately
     * TASK-125 - METHOD 5: Monaco Worker Ready Signal + Layout Trigger
     *
     * Waits for TypeScript worker initialization and triggers validation
     * to ensure error/warning markers appear in scrollbar without waiting
     * for Dependency Analyzer or other triggers.
     *
     * Critical: Calls layout() after validation to force overview ruler rendering
     * (markers don't appear until layout() is called, which is why they only showed
     * when Dependency Analyzer opened - it was calling layout())
     *
     * @private
     * @async
     * @returns {Promise<void>}
     */
    async #triggerInitialValidation() {
        const { typescript } = monaco.languages;
        if (!typescript) {
            window.debug?.warn('MonacoEditor', 'TypeScript language service not available');
            return;
        }

        try {
            // Get JavaScript worker (ensures it's initialized)
            const getWorker = await typescript.getJavaScriptWorker();
            const model = this.#editor?.getModel();
            const uri = model?.uri;

            if (uri) {
                // Ensure worker has processed this model
                await getWorker(uri);

                // Trigger validation explicitly by refreshing diagnostics config
                const diagnosticsConfig = typescript.javascriptDefaults.getDiagnosticsOptions();
                typescript.javascriptDefaults.setDiagnosticsOptions({ ...diagnosticsConfig });

                window.debug?.info('MonacoEditor', 'Initial validation triggered (worker ready)');

                // CRITICAL FIX: Force layout to render overview ruler markers
                // Markers don't render until layout() is called AFTER markers are generated
                // Use marker change listener to detect when markers are ready
                const model = this.#editor.getModel();
                if (model) {
                    // Listen for marker changes (indicates validation completed)
                    const markerListener = monaco.editor.onDidChangeMarkers(() => {
                        // Check if our model has markers
                        const markers = monaco.editor.getModelMarkers({ resource: model.uri });
                        if (markers && markers.length > 0) {
                            // Markers generated! Now force layout to render them
                            setTimeout(() => {
                                if (this.#editor) {
                                    this.#editor.layout();
                                    window.debug?.info('MonacoEditor', `Layout triggered after ${markers.length} markers generated - overview ruler should now be visible`);
                                }
                                // Dispose listener after first trigger
                                markerListener.dispose();
                            }, 50);
                        }
                    });

                    // Fallback: If no markers generated within 500ms, force layout anyway
                    setTimeout(() => {
                        if (markerListener) {
                            markerListener.dispose();
                            if (this.#editor) {
                                this.#editor.layout();
                                window.debug?.info('MonacoEditor', 'Layout triggered (fallback timeout) - overview ruler should now be visible');
                            }
                        }
                    }, 500);
                }
            }
        } catch (error) {
            window.debug?.warn('MonacoEditor', 'Worker initialization check failed:', error);
            // Fallback: try simple diagnostics refresh anyway
            try {
                const diagnosticsConfig = typescript.javascriptDefaults.getDiagnosticsOptions();
                typescript.javascriptDefaults.setDiagnosticsOptions({ ...diagnosticsConfig });
                window.debug?.info('MonacoEditor', 'Initial validation triggered (fallback)');

                // Force layout in fallback path too - use same marker-based approach
                const model = this.#editor?.getModel();
                if (model) {
                    const markerListener = monaco.editor.onDidChangeMarkers(() => {
                        const markers = monaco.editor.getModelMarkers({ resource: model.uri });
                        if (markers && markers.length > 0) {
                            setTimeout(() => {
                                if (this.#editor) {
                                    this.#editor.layout();
                                    window.debug?.info('MonacoEditor', `Layout triggered (fallback) after ${markers.length} markers - overview ruler visible`);
                                }
                                markerListener.dispose();
                            }, 50);
                        }
                    });

                    setTimeout(() => {
                        if (markerListener) {
                            markerListener.dispose();
                            if (this.#editor) {
                                this.#editor.layout();
                                window.debug?.info('MonacoEditor', 'Layout triggered (fallback timeout)');
                            }
                        }
                    }, 500);
                }
            } catch (fallbackError) {
                window.debug?.error('MonacoEditor', 'Failed to trigger initial validation:', fallbackError);
            }
        }
    }

    /**
     * Waits for Monaco Editor to be loaded
     * @private
     * @async
     * @returns {Promise<void>}
     * @throws {Error} When Monaco loading fails or times out (10s)
     */
	    async #waitForMonaco() {
	        return new Promise((resolve, reject) => {
	            if (window.monaco) {
	                resolve();
	                return;
	            }
            
            if (window.monacoLoadError) {
                reject(window.monacoLoadError);
                return;
            }
            
            if (window.monacoLoaded) {
                resolve();
                return;
            }
            
	            // Wait for Monaco to load
	            const checkInterval = setInterval(() => {
	                if (window.monaco) {
	                    clearInterval(checkInterval);
	                    clearTimeout(timeoutId);
	                    resolve();
	                } else if (window.monacoLoadError) {
	                    clearInterval(checkInterval);
	                    clearTimeout(timeoutId);
	                    reject(window.monacoLoadError);
	                }
	            }, 100);

	            // Timeout after 10 seconds
	            const timeoutId = setTimeout(() => {
	                clearInterval(checkInterval);
	                reject(new Error('Monaco Editor loading timeout'));
	            }, 10000);
	        });
	    }

    /**
     * Detects OnlyOffice theme and returns corresponding Monaco theme
     * @returns {string} Monaco theme name
     * @private
     */
    #detectTheme() {
        const themeName = window.Asc?.plugin?.info?.theme?.name || '';
        switch (themeName) {
            case 'theme-contrast-dark':
                return 'hc-black';
            case 'theme-light':
                return 'hc-light';
            case 'theme-classic-light':
                return 'vs';
            case 'theme-dark':
            default:
                return 'vs-dark';
        }
    }

    /**
     * Sets up event handlers for editor changes and interactions
     * @private
     */
    #setupEventHandlers() {
        if (!this.#editor) return;

        if (this.#modelContentDisposable) {
            try { this.#modelContentDisposable.dispose(); } catch (_) {}
            this.#modelContentDisposable = null;
        }
        if (this.#modelChangeDisposable) {
            try { this.#modelChangeDisposable.dispose(); } catch (_) {}
            this.#modelChangeDisposable = null;
        }

        // TASK-103-PHASE1: Setup debounced code change emitter for real-time analysis
        let debounceTimer = null;
        const DEBOUNCE_DELAY = 300; // ms

        // Content change handler
        this.#modelContentDisposable = this.#editor.onDidChangeModelContent((event) => {
            // IMPORTANT: Skip programmatic changes to prevent recursive updates
            if (window.isDisable) return;
            if (typeof window !== 'undefined' && window.__suppressEditorPersistence) return;

            const value = this.#editor.getValue();

            // Notify change handlers
            if (window.onEditorChange && typeof window.onEditorChange === 'function') {
                window.onEditorChange(value);
            }

            window.debug?.debug('MonacoEditor', 'Content changed, length:', value.length);

            // TASK-103-PHASE1: Emit debounced monaco:code-changed event for code analysis
            if (this.#hasCodeChangeListeners()) {
                // Clear existing debounce timer
                if (debounceTimer) {
                    clearTimeout(debounceTimer);
                }

                // Set new debounce timer (300ms delay)
                debounceTimer = setTimeout(() => {
                    // Use the actual model language (e.g., 'javascript', 'vb')
                    let lang = 'javascript'
                    try { lang = this.#editor.getModel()?.getLanguageId?.() || 'javascript' } catch (_) {}
                    const payload = {
                        code: value,
                        language: lang,
                        timestamp: Date.now()
                    };

                    this.#notifyCodeChangeListeners(payload);

                    window.debug?.debug('MonacoEditor', 'Emitted monaco:code-changed event (debounced)');
                }, DEBOUNCE_DELAY);
            }
        });

        this.#modelChangeDisposable = this.#editor.onDidChangeModel((event) => {
            const details = {
                newModelUri: event.newModelUrl ? event.newModelUrl.toString() : null,
                oldModelUri: event.oldModelUrl ? event.oldModelUrl.toString() : null
            };
            window.debug?.info?.('MonacoEditor', 'Model switched', details);
            window.LogService?.logInfo?.('MonacoEditor', 'Editor model changed', details);
        });

        // Focus handler
        this.#editor.onDidFocusEditorWidget(() => {
            window.debug?.debug('MonacoEditor', 'Editor focused');
        });

        // Blur handler
        this.#editor.onDidBlurEditorWidget(() => {
            window.debug?.debug('MonacoEditor', 'Editor blurred');
        });
    }

    /**
     * Focus guard + fallback for context menu on Linux
     * - Focus the editor on right-click
     * - If no Monaco menu appears, trigger it programmatically once
     * @private
     */
    #setupContextMenuFocusGuard () {
        // When using Monaco widget menu path, skip DOM-based orchestrator
        if (this.#useWidgetMenu) {
            try { window.debug?.info?.('MonacoEditor', 'Using widget menu path on Linux; DOM orchestrator disabled') } catch (_) {}
            return
        }
        try {
            const ed = this.#editor
            const dom = ed?.getDomNode?.()
            if (!dom) return
            if (dom.__monacoContextGuardV2) return

            const isLinux = (() => { try { return /Linux/i.test(navigator?.platform || navigator?.userAgent || '') } catch (_) { return false } })()
            const isWayland = (() => { try { return /Wayland/i.test(navigator?.userAgent || '') } catch (_) { return false } })()
            const menuCheckDelay = isLinux ? (isWayland ? 150 : 100) : 80

            // Lightweight telemetry (short‑lived)
            const getMetrics = () => {
                try {
                    if (!window.__MonacoContextMenuMetrics) {
                        window.__MonacoContextMenuMetrics = {
                            attempts: 0,
                            native: 0,
                            fallback: 0,
                            overlay: 0,
                            failures: 0,
                            blockedHostMouseUp: 0,
                            times: []
                        }
                    }
                    return window.__MonacoContextMenuMetrics
                } catch (_) { return null }
            }

            if (typeof window.getMonacoContextMenuMetrics !== 'function') {
                window.getMonacoContextMenuMetrics = function () {
                    try { return JSON.parse(JSON.stringify(window.__MonacoContextMenuMetrics || {})) } catch (_) { return {} }
                }
            }
            if (typeof window.resetMonacoContextMenuMetrics !== 'function') {
                window.resetMonacoContextMenuMetrics = function () {
                    try { window.__MonacoContextMenuMetrics = { attempts: 0, native: 0, fallback: 0, overlay: 0, failures: 0, blockedHostMouseUp: 0, times: [] } } catch (_) {}
                }
            }

            const recordDuration = (kind) => {
                try {
                    const m = getMetrics(); if (!m) return
                    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
                    const start = this.#rmbStartTs || now
                    const d = Math.max(0, Math.round(now - start))
                    m.times.push(d)
                    if (m.times.length > 50) m.times.shift()
                    if (kind === 'native') m.native += 1
                    else if (kind === 'fallback') m.fallback += 1
                } catch (_) {}
            }

            const setMenuActive = (active) => {
                this.#rmbMenuActive = !!active
                try { window.__MonacoContextMenuActive = !!active } catch (_) {}
            }

            // Optional window-level capture guard (disabled by default)
            try {
                const guardEnabled = !!window.__EnableMonacoWindowGuard
                if (guardEnabled && !dom.__monacoWinGuard) {
                    const inMonaco = (node) => {
                        try { return !!(node && node.closest && node.closest('.monaco-editor, .monaco-editor-overlay, .monaco-scrollable-element, textarea.inputarea')) } catch (_) { return false }
                    }
                    const winGuard = (e) => {
                        if (!this.#rmbMenuActive) return
                        const t = e.target instanceof Element ? e.target : null
                        if (inMonaco(t)) {
                            try { e.stopImmediatePropagation() } catch (_) {}
                        }
                    }
                    window.addEventListener('mousedown', winGuard, true)
                    window.addEventListener('mouseup', winGuard, true)
                    window.addEventListener('contextmenu', winGuard, true)
                    dom.__monacoWinGuard = true
                }
            } catch (_) {}

            const detectOpen = () => !!document.querySelector('.context-view .monaco-menu, .monaco-menu, [role="menu"].monaco-menu')

            // Minimal bubble-phase orchestrator: native-first, timed fallback (with forced paint chain)
            dom.addEventListener('contextmenu', (event) => {
                try { ed.focus() } catch (_) {}
                try { performance.mark && performance.mark('editor:contextmenu:evt') } catch (_) {}

                // record attempt and baseline
                try { const m = getMetrics(); if (m) m.attempts += 1 } catch (_) {}
                this.#rmbStartTs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
                this.#rmbPos = { x: Number.isFinite(event?.clientX) ? event.clientX : 0, y: Number.isFinite(event?.clientY) ? event.clientY : 0 }

                // Option: force overlay path on Linux
                const forceOverlay = isLinux && (window.__MonacoAlwaysOverlayOnLinux === true)
                if (forceOverlay) {
                    try { event.preventDefault?.() } catch (_) {}
                    try { this.#showInlineMenuAtClientPoint(this.#rmbPos.x, this.#rmbPos.y) } catch (_) {}
                    try { const m = getMetrics(); if (m) { m.overlay = (m.overlay || 0) + 1 } } catch (_) {}
                    // Count as fallback for native vs fallback ratios
                    try {
                        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
                        const start = this.#rmbStartTs || now
                        const d = Math.max(0, Math.round(now - start))
                        const m = getMetrics(); if (m) { m.times.push(d); if (m.times.length > 50) m.times.shift(); m.fallback += 1 }
                    } catch (_) {}
                    setMenuActive(true)
                    setTimeout(() => setMenuActive(false), 600)
                    return
                }

                // After a short delay, if no menu is open, open menu
                setTimeout(() => {
                    const runDecision = () => {
                        if (detectOpen()) {
                            setMenuActive(true)
                            recordDuration('native')
                            try {
                                if (performance.mark && performance.measure) {
                                    performance.mark('editor:contextmenu:open')
                                    performance.measure('editor:contextmenu', 'editor:contextmenu:evt', 'editor:contextmenu:open')
                                }
                            } catch (_) {}
                            setTimeout(() => setMenuActive(false), 600)
                            return
                        }

                        // Fallback path: show inline overlay menu inside editor
                        try {
                            event?.preventDefault?.()
                            const dpr = window.devicePixelRatio || 1
                            const target = ed.getTargetAtClientPoint?.(this.#rmbPos.x * dpr, this.#rmbPos.y * dpr)
                            if (target?.position) ed.setPosition(target.position)
                            this.#showInlineMenuAtClientPoint(this.#rmbPos.x, this.#rmbPos.y)
                            // mark overlay count
                            try { const m = getMetrics(); if (m) { m.overlay = (m.overlay || 0) + 1 } } catch (_) {}
                        } catch (_) {}
                        setMenuActive(true)
                        recordDuration('fallback')
                        setTimeout(() => setMenuActive(false), 600)

                        // Failure detector: if neither native nor inline menu visible, mark as failure
                        setTimeout(() => {
                            try {
                                const anyMenu = detectOpen() || this.#inlineMenuVisible
                                if (!anyMenu) { const m = getMetrics(); if (m) m.failures += 1 }
                            } catch (_) {}
                        }, 200)
                    }

                    // Force a paint/layout chain before deciding
                    try {
                        const n = ed.getDomNode?.()
                        if (n) { void n.offsetHeight }
                        ed.layout?.()
                    } catch (_) {}
                    if (typeof requestAnimationFrame === 'function') {
                        requestAnimationFrame(() => {
                            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(runDecision)
                            else runDecision()
                        })
                    } else {
                        runDecision()
                    }
                }, menuCheckDelay)
            }, { capture: false })

            // Best-effort: observe DOM to set active when menu nodes appear
            try {
                const obs = new MutationObserver(() => { if (detectOpen()) setMenuActive(true) })
                obs.observe(document.body, { childList: true, subtree: true })
            } catch (_) {}

            dom.__monacoContextGuardV2 = true
        } catch (_) {}
    }

    // ===== Inline Context Menu (Editor Overlay) =====
    #prepareInlineMenu () {
        try {
            const ed = this.#editor
            const dom = ed?.getDomNode?.()
            if (!dom) return
            // Build lazily on first show; here we only register global close hooks once
            const onDocClick = (e) => {
                try {
                    const el = this.#inlineMenu
                    if (!el) return
                    if (e && e.target instanceof Element) {
                        if (el.contains(e.target)) return
                    }
                    this.#hideInlineMenu()
                } catch (_) {}
            }
            document.addEventListener('mousedown', onDocClick, true)
            this.#inlineMenuDisposers.push(() => { try { document.removeEventListener('mousedown', onDocClick, true) } catch (_) {} })

            // Suppress host DevTools context menu while inline menu is visible
            const onGlobalContextMenu = (e) => {
                try {
                    if (!this.#inlineMenuVisible) return
                    const t = e.target instanceof Element ? e.target : null
                    const inEditor = !!(t && t.closest && t.closest('.monaco-editor, .monaco-editor-overlay, .monaco-scrollable-element, textarea.inputarea'))
                    const inMenu = !!(t && t.closest && t.closest('.monaco-inline-menu'))
                    if (inEditor || inMenu) {
                        e.preventDefault?.();
                        e.stopImmediatePropagation?.();
                    }
                } catch (_) {}
            }
            window.addEventListener('contextmenu', onGlobalContextMenu, true)
            this.#inlineMenuDisposers.push(() => { try { window.removeEventListener('contextmenu', onGlobalContextMenu, true) } catch (_) {} })

            const onKey = (e) => {
                if (!this.#inlineMenuVisible) return
                try {
                    if (e.key === 'Escape') {
                        this.#hideInlineMenu()
                    } else if (e.key === 'ArrowDown') {
                        this.#moveInlineMenuSelection(1)
                        e.preventDefault()
                    } else if (e.key === 'ArrowUp') {
                        this.#moveInlineMenuSelection(-1)
                        e.preventDefault()
                    } else if (e.key === 'Enter') {
                        this.#activateInlineMenuSelection()
                        e.preventDefault()
                    }
                } catch (_) {}
            }
            window.addEventListener('keydown', onKey, true)
            this.#inlineMenuDisposers.push(() => { try { window.removeEventListener('keydown', onKey, true) } catch (_) {} })
        } catch (_) {}
    }

    #ensureInlineMenu () {
        const ed = this.#editor
        const dom = ed?.getDomNode?.()
        if (!dom) return null
        if (this.#inlineMenu && (this.#useWidgetMenu || this.#inlineMenu.parentElement)) return this.#inlineMenu
        const el = document.createElement('div')
        el.className = 'monaco-inline-menu'
        // For widget path, Monaco controls positioning; for DOM path, we position absolutely
        el.style.position = this.#useWidgetMenu ? 'relative' : 'absolute'
        el.style.minWidth = '180px'
        el.style.maxWidth = '320px'
        el.style.background = 'var(--vscode-menu-background,#1f1f1f)'
        el.style.color = 'var(--vscode-foreground,#d4d4d4)'
        el.style.border = '1px solid var(--vscode-widget-border,#3c3c3c)'
        el.style.borderRadius = '6px'
        el.style.boxShadow = '0 8px 24px rgba(0,0,0,0.4)'
        el.style.zIndex = '10000'
        el.style.padding = '4px'
        el.style.display = 'none'
        el.style.userSelect = 'none'
        el.style.cursor = 'default'
        const list = document.createElement('div')
        list.setAttribute('role', 'menu')
        list.style.display = 'flex'
        list.style.flexDirection = 'column'
        list.style.gap = '2px'
        el.appendChild(list)
        if (!this.#useWidgetMenu) {
            dom.appendChild(el)
        }
        this.#inlineMenu = el
        return el
    }

    #inlineActions () {
        const ed = this.#editor
        const canPaste = true
        const actions = [
            { id: 'cut', label: 'Cut', run: () => ed.trigger('overlay', 'editor.action.clipboardCutAction', null) },
            { id: 'copy', label: 'Copy', run: () => ed.trigger('overlay', 'editor.action.clipboardCopyAction', null) },
            ...(canPaste ? [{ id: 'paste', label: 'Paste', run: () => ed.trigger('overlay', 'editor.action.clipboardPasteAction', { pasteOnNewLine: false }) }] : []),
            { id: 'sep1', separator: true },
            { id: 'comment', label: 'Toggle Line Comment', run: () => ed.trigger('overlay', 'editor.action.commentLine', null) },
            { id: 'blockComment', label: 'Toggle Block Comment', run: () => ed.trigger('overlay', 'editor.action.blockComment', null) },
            { id: 'sep2', separator: true },
            { id: 'format', label: 'Format Document', run: () => ed.trigger('overlay', 'editor.action.formatDocument', null) },
            { id: 'quickFix', label: 'Quick Fix...', run: () => ed.trigger('overlay', 'editor.action.quickFix', null) }
        ]
        return actions
    }

    #renderInlineMenuItems () {
        const el = this.#inlineMenu
        if (!el) return
        const list = el.firstElementChild
        if (!list) return
        list.replaceChildren()
        const actions = this.#inlineActions()
        let idx = 0
        actions.forEach((a) => {
            if (a.separator) {
                const sep = document.createElement('div')
                sep.style.height = '1px'
                sep.style.background = 'var(--vscode-widget-border,#3c3c3c)'
                sep.style.margin = '4px 2px'
                list.appendChild(sep)
                return
            }
            const item = document.createElement('div')
            item.className = 'monaco-inline-menu-item'
            item.setAttribute('role', 'menuitem')
            item.textContent = a.label
            item.style.padding = '6px 10px'
            item.style.borderRadius = '4px'
            item.style.whiteSpace = 'nowrap'
            item.style.outline = 'none'
            item.style.transition = 'background 120ms'
            item.addEventListener('mouseenter', () => this.#setInlineMenuActiveIndex(idx))
            item.addEventListener('mouseleave', () => this.#setInlineMenuActiveIndex(-1))
            item.addEventListener('mousedown', (e) => { e.preventDefault() })
            item.addEventListener('click', () => { try { a.run?.() } catch (_) {} this.#hideInlineMenu() })
            list.appendChild(item)
            idx += 1
        })
        this.#inlineMenuActiveIndex = -1
        this.#applyInlineMenuActive()
    }

    #applyInlineMenuActive () {
        const el = this.#inlineMenu
        if (!el) return
        const list = el.firstElementChild
        if (!list) return
        const items = Array.from(list.querySelectorAll('.monaco-inline-menu-item'))
        items.forEach((it, i) => {
            const active = i === this.#inlineMenuActiveIndex
            it.style.background = active ? 'var(--vscode-list-focusBackground,#094771)' : 'transparent'
            it.style.color = active ? 'var(--vscode-list-focusForeground,#ffffff)' : 'var(--vscode-foreground,#d4d4d4)'
        })
    }

    #setInlineMenuActiveIndex (idx) {
        this.#inlineMenuActiveIndex = idx
        this.#applyInlineMenuActive()
    }

    #moveInlineMenuSelection (delta) {
        const el = this.#inlineMenu
        if (!el) return
        const list = el.firstElementChild
        if (!list) return
        const items = Array.from(list.querySelectorAll('.monaco-inline-menu-item'))
        if (!items.length) return
        let next = this.#inlineMenuActiveIndex + delta
        if (next < 0) next = items.length - 1
        if (next >= items.length) next = 0
        this.#inlineMenuActiveIndex = next
        this.#applyInlineMenuActive()
    }

    #activateInlineMenuSelection () {
        const el = this.#inlineMenu
        if (!el) return
        const list = el.firstElementChild
        if (!list) return
        const items = Array.from(list.querySelectorAll('.monaco-inline-menu-item'))
        if (this.#inlineMenuActiveIndex < 0 || this.#inlineMenuActiveIndex >= items.length) return
        try { items[this.#inlineMenuActiveIndex].click() } catch (_) {}
    }

    #showInlineMenuAtClientPoint (clientX, clientY) {
        const el = this.#ensureInlineMenu()
        const ed = this.#editor
        const dom = ed?.getDomNode?.()
        if (!el || !dom) return
        this.#renderInlineMenuItems()
        if (this.#useWidgetMenu) {
            // For widget path, show via content widget anchored at current position
            const pos = ed.getPosition?.()
            if (pos) this.#showWidgetMenuAtPosition(pos)
        } else {
            const rect = dom.getBoundingClientRect()
            const x = Math.max(0, Math.round(clientX - rect.left))
            const y = Math.max(0, Math.round(clientY - rect.top))
            el.style.left = `${x}px`
            el.style.top = `${y}px`
            el.style.display = 'block'
            this.#inlineMenuVisible = true
        }
    }

    #hideInlineMenu (force = false) {
        const el = this.#inlineMenu
        if (!el) return
        if (!this.#inlineMenuVisible && !force) return
        el.style.display = 'none'
        this.#inlineMenuVisible = false
        try { window.__MonacoContextMenuActive = false } catch (_) {}
    }

    #showWidgetMenuAtPosition (position) {
        try {
            const ed = this.#editor
            if (!ed) return
            const el = this.#ensureInlineMenu()
            if (!el) return
            this.#renderInlineMenuItems()
            // Build content widget lazily
            if (!this.#inlineWidget) {
                const self = this
                this.#inlineWidget = {
                    getId () { return 'macros-inline-menu-widget' },
                    getDomNode () { return self.#inlineMenu },
                    getPosition () { return self.#inlineWidgetPosition }
                }
                try { ed.addContentWidget(this.#inlineWidget) } catch (_) {}
            }
            this.#inlineWidgetPosition = {
                position: position,
                preference: [
                    monaco.editor.ContentWidgetPositionPreference.BELOW,
                    monaco.editor.ContentWidgetPositionPreference.ABOVE
                ]
            }
            try { ed.layoutContentWidget?.(this.#inlineWidget) } catch (_) {}
            el.style.display = 'block'
            this.#inlineMenuVisible = true
            try { window.__MonacoContextMenuActive = true } catch (_) {}
        } catch (_) {}
    }

    /**
     * Register editor context menu actions: Copy, Cut, Comment, Uncomment
     * Visible in the editor right‑click menu
     * @private
     */
    #registerContextMenuActions () {
        try {
            const ed = this.#editor
            if (!ed || !window.monaco?.editor) return
            if (ed._macrosActionsRegistered) return

            // Helper to add an action safely (idempotent in Monaco)
            const add = (cfg) => {
                try { ed.addAction(cfg) } catch (_) {}
            }

            // Cut
            add({
                id: 'macros-cut',
                label: 'Cut',
                contextMenuGroupId: '9_cutcopypaste',
                contextMenuOrder: 1.0,
                run: (editor) => editor.trigger('context', 'editor.action.clipboardCutAction', null)
            })

            // Copy
            add({
                id: 'macros-copy',
                label: 'Copy',
                contextMenuGroupId: '9_cutcopypaste',
                contextMenuOrder: 1.1,
                run: (editor) => editor.trigger('context', 'editor.action.clipboardCopyAction', null)
            })

            // Comment selection/lines
            add({
                id: 'macros-comment',
                label: 'Comment',
                contextMenuGroupId: '1_modification',
                contextMenuOrder: 1.0,
                run: (editor) => editor.trigger('context', 'editor.action.addCommentLine', null)
            })

            // Uncomment selection/lines
            add({
                id: 'macros-uncomment',
                label: 'Uncomment',
                contextMenuGroupId: '1_modification',
                contextMenuOrder: 1.1,
                run: (editor) => editor.trigger('context', 'editor.action.removeCommentLine', null)
            })

            ed._macrosActionsRegistered = true
            window.debug?.info?.('MonacoEditor', 'Context menu actions registered')
        } catch (error) {
            window.debug?.warn?.('MonacoEditor', 'Failed to register context menu actions', error?.message || error)
        }
    }

    /**
     * Register Ctrl+S / Cmd+S keybinding to save macros
     * @private
     */
    #registerSaveKeybinding () {
        try {
            const ed = this.#editor
            if (!ed || !window.monaco?.KeyMod || !window.monaco?.KeyCode) return
            if (ed._macrosSaveKeyRegistered) return

            const handler = () => {
                try {
                    if (typeof window.saveMacros === 'function') {
                        window.saveMacros()
                    }
                } catch (error) {
                    window.debug?.warn?.('MonacoEditor', 'saveMacros invocation from Ctrl+S failed', error?.message || error)
                }
            }

            // Ctrl+S
            ed.addCommand(window.monaco.KeyMod.CtrlCmd | window.monaco.KeyCode.KeyS, handler)

            ed._macrosSaveKeyRegistered = true
            window.debug?.info?.('MonacoEditor', 'Ctrl+S keybinding registered for saveMacros')
        } catch (error) {
            window.debug?.warn?.('MonacoEditor', 'Failed to register Ctrl+S keybinding', error?.message || error)
        }
    }

    /**
     * Helpers for selection transforms and snippet insertion
     * @private
     */
    #getIndentForLine (lineNumber) {
        try {
            const model = this.#editor?.getModel()
            if (!model) return ''
            const line = model.getLineContent(lineNumber) || ''
            const m = line.match(/^\s*/)
            return m ? m[0] : ''
        } catch (_) { return '' }
    }

    #prefixLines (text, prefix) {
        return String(text).split('\n').map(l => prefix + l).join('\n')
    }

    #applyReplaceForSelections (builder) {
        const editor = this.#editor
        const model = editor?.getModel()
        if (!editor || !model) return
        const sels = editor.getSelections() || [editor.getSelection()].filter(Boolean)
        if (!sels || !sels.length) return
        const edits = []
        for (const sel of sels) {
            const range = sel
            const text = model.getValueInRange(range)
            const baseIndent = this.#getIndentForLine(range.startLineNumber)
            const replacement = builder({ text, baseIndent, selection: range })
            if (typeof replacement === 'string') {
                edits.push({ range, text: replacement, forceMoveMarkers: true })
            }
        }
        if (edits.length) {
            editor.pushUndoStop()
            editor.executeEdits('macros-format', edits)
            editor.pushUndoStop()
        }
    }

    #registerFormattingActions () {
        try {
            const ed = this.#editor
            if (!ed) return
            if (ed._macrosFormattingRegistered) return
            const add = (cfg) => { try { ed.addAction(cfg) } catch (_) {} }

            // Wrap with try/catch + console.error(e)
            add({
                id: 'macros-wrap-try-catch',
                label: 'Wrap with try/catch',
                contextMenuGroupId: '2_formatting',
                contextMenuOrder: 1.0,
                run: () => this.#applyReplaceForSelections(({ text, baseIndent }) => {
                    const inner = this.#prefixLines(text, baseIndent + '  ')
                    const lines = [
                        baseIndent + 'try {',
                        inner,
                        baseIndent + '} catch (e) {',
                        baseIndent + '  console.error(e)',
                        baseIndent + '}'
                    ]
                    return lines.join('\n')
                })
            })

            // Surround with OnlyOffice Api guard
            add({
                id: 'macros-wrap-api-guard',
                label: 'Wrap with Api guard',
                contextMenuGroupId: '2_formatting',
                contextMenuOrder: 1.1,
                run: () => this.#applyReplaceForSelections(({ text, baseIndent }) => {
                    const inner = this.#prefixLines(text, baseIndent + '  ')
                    const lines = [
                        baseIndent + "if (typeof Api !== 'undefined') {",
                        inner,
                        baseIndent + '}'
                    ]
                    return lines.join('\n')
                })
            })

            // Insert console.log on the next line using selected text or current word
            add({
                id: 'macros-insert-log',
                label: "Insert console.log('→', name)",
                contextMenuGroupId: '2_formatting',
                contextMenuOrder: 1.2,
                run: () => {
                    const editor = this.#editor
                    const model = editor?.getModel()
                    if (!editor || !model) return
                    const sel = editor.getSelection()
                    const hasSelection = !!sel && !sel.isEmpty()
                    const position = editor.getPosition()
                    let name = 'value'
                    if (hasSelection) {
                        name = model.getValueInRange(sel).trim() || 'value'
                    } else if (position) {
                        const word = model.getWordAtPosition(position)
                        name = (word?.word || 'value')
                    }
                    const line = (sel ? sel.endLineNumber : position.lineNumber)
                    const indent = this.#getIndentForLine(line)
                    const insertText = `\n${indent}console.log('→', ${name});`
                    const insertRange = new monaco.Range(line, model.getLineMaxColumn(line), line, model.getLineMaxColumn(line))
                    editor.pushUndoStop()
                    editor.executeEdits('macros-insert-log', [{ range: insertRange, text: insertText, forceMoveMarkers: true }])
                    editor.pushUndoStop()
                }
            })
            ed._macrosFormattingRegistered = true
        } catch (error) {
            window.debug?.warn?.('MonacoEditor', 'Failed to register formatting actions', error?.message || error)
        }
    }

    /**
     * Loads OnlyOffice API definitions for IntelliSense
     * @private
     * @async
     * @returns {Promise<void>}
     */
    async #loadApiDefinitions() {
        const apiLibraries = [
            { name: 'cell', url: './modules/macros_ide/libs/cell/api.js' },
            { name: 'slide', url: './modules/macros_ide/libs/slide/api.js' },
            { name: 'word', url: './modules/macros_ide/libs/word/api.js' }
        ];

        for (const lib of apiLibraries) {
            try {
                await this.#loadApiLibrary(lib.name, lib.url);
                window.debug?.debug('MonacoEditor', `Loaded API library: ${lib.name}`);
            } catch (error) {
                window.debug?.warn('MonacoEditor', `Failed to load API library ${lib.name}:`, error);
            }
        }
    }

    /**
     * Loads a specific API library for IntelliSense
     * @private
     * @async
     * @param {string} libraryName - Name of the library
     * @param {string} url - URL to the library definition
     * @returns {Promise<void>}
     * @throws {Error} When library loading fails
     */
    async #loadApiLibrary(libraryName, url) {
        return new Promise((resolve, reject) => {
            try {
                const loadedSet = (typeof window !== 'undefined')
                    ? (window.__MonacoApiLibrariesLoaded || (window.__MonacoApiLibrariesLoaded = new Set()))
                    : null
                if (loadedSet && loadedSet.has(libraryName)) {
                    resolve()
                    return
                }
                const libUri = `inmemory://${libraryName}`
                const modelUri = monaco.Uri.parse(libUri)
                const existing = monaco.editor?.getModel?.(modelUri)
                if (existing) {
                    try { loadedSet?.add(libraryName) } catch (_) {}
                    resolve()
                    return
                }
            } catch (_) {}

            const xhr = new XMLHttpRequest();
            xhr.open('GET', url, true);
            xhr.onreadystatechange = () => {
                if (xhr.readyState === 4) {
                    if (xhr.status === 200) {
                        const libUri = `inmemory://${libraryName}`;
                        try {
                            const normalizedSource = this.#normalizeApiLibraryDefinitions(xhr.responseText, libraryName)
                            const modelUri = monaco.Uri.parse(libUri)
                            const existing = monaco.editor?.getModel?.(modelUri)
                            if (!existing) {
                                monaco.languages.typescript.javascriptDefaults.addExtraLib(
                                    normalizedSource,
                                    libUri
                                );
                                monaco.editor.createModel(
                                    normalizedSource,
                                    'javascript',
                                    modelUri
                                );
                            }
                            try { window.__MonacoApiLibrariesLoaded?.add(libraryName) } catch (_) {}
                            resolve();
                        } catch (error) {
                            reject(error)
                        }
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
     * Makes selected API JS declarations permissive for Monaco type-checking.
     * We keep runtime untouched and only relax IntelliSense arity checks.
     * @private
     * @param {string} source
     * @param {string} libraryName
     * @returns {string}
     */
    #normalizeApiLibraryDefinitions(source, libraryName) {
        if (typeof source !== 'string' || !source) return source
        if (libraryName !== 'cell') return source

        let normalized = source

        // Allow worksheet.GetRange("A1:B2") and worksheet.GetRange("A1", "B2")
        normalized = normalized.replace(
            'ApiWorksheet.prototype.GetRange = function (Range1, Range2) { return new ApiRange(); };',
            'ApiWorksheet.prototype.GetRange = function (Range1, Range2 = undefined) { return new ApiRange(); };'
        )

        // Allow Api.AddDefName(name, ref) with optional isHidden
        normalized = normalized.replace(
            'ApiInterface.prototype.AddDefName = function (sName, sRef, isHidden) { return true; };',
            'ApiInterface.prototype.AddDefName = function (sName, sRef, isHidden = false) { return true; };'
        )

        // Allow worksheet.AddDefName(name, ref) with optional isHidden
        normalized = normalized.replace(
            'ApiWorksheet.prototype.AddDefName = function (sName, sRef, isHidden) { return true; };',
            'ApiWorksheet.prototype.AddDefName = function (sName, sRef, isHidden = false) { return true; };'
        )

        return normalized
    }

    /**
     * Gets the current editor content
     * @returns {string} Current editor content
     */
    getValue() {
        return this.#editor ? this.#editor.getValue() : '';
    }

    /**
     * Sets the editor content
     * @param {string} value - Content to set
     * @param {number} [cursorPos] - Cursor position (-1 for end, ACE compatibility)
     */
    setValue(value, cursorPos) {
        if (this.#editor) {
            this.#editor.setValue(value || '');
            // LEGACY COMPATIBILITY: ACE Editor compatibility - move cursor to end if cursorPos is -1
            if (cursorPos === -1) {
                const model = this.#editor.getModel();
                if (model) {
                    const lastLine = model.getLineCount();
                    const lastColumn = model.getLineMaxColumn(lastLine);
                    this.#editor.setPosition({ lineNumber: lastLine, column: lastColumn });
                }
            }

            // TASK-103-PHASE1: Manually trigger code analysis for programmatically loaded content
            // This is needed because onDidChangeContent only fires for user typing, not setValue()
            this.#emitCodeChangeEvent(value || '');
        }
    }

    /**
     * Manually emits code change event for analysis (bypasses debouncing)
     * @private
     * @param {string} code - Code content to analyze
     * @description Used when content is loaded programmatically (setValue) to trigger decorations
     */
    #emitCodeChangeEvent(code) {
        if (!this.#hasCodeChangeListeners()) {
            return;
        }

        const payload = {
            code,
            language: 'javascript',
            timestamp: Date.now()
        };

        this.#notifyCodeChangeListeners(payload);

        window.debug?.debug('MonacoEditor', 'Emitted code change event (programmatic)');
    }

    /**
     * Determine whether code change listeners are registered
     * @private
     * @returns {boolean}
     */
    #hasCodeChangeListeners() {
        return Array.isArray(window.__MonacoCodeChangeListeners) && window.__MonacoCodeChangeListeners.length > 0;
    }

    /**
     * Notify registered code change listeners with the provided payload
     * @private
     * @param {Object} payload - Event payload
     */
    #notifyCodeChangeListeners(payload) {
        if (!this.#hasCodeChangeListeners()) return;
        window.__MonacoCodeChangeListeners.forEach(listener => {
            try {
                listener(payload);
            } catch (error) {
                window.debug?.error('MonacoEditor', 'Code change listener error:', error);
            }
        });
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
     * Sets the editor theme
     * @param {string} theme - Theme name (vs, vs-dark, hc-black, hc-light)
     */
    setTheme(theme) {
        if (this.#editor) {
            this.#currentTheme = theme;
            monaco.editor.setTheme(theme);
            window.debug?.debug('MonacoEditor', 'Theme changed to:', theme);
        }
    }

    /**
     * Updates editor options
     * @param {Object} options - Options to update
     */
    updateOptions(options) {
        if (this.#editor) {
            this.#editor.updateOptions(options);
        }
    }

    /**
     * Sets the editor language
     * @param {string} language - Language ID (javascript, typescript, etc.)
     */
    setLanguage(language) {
        if (this.#editor) {
            monaco.editor.setModelLanguage(this.#editor.getModel(), language);
        }
    }

    /**
     * Sets up VBA language support in Monaco Editor (TASK-041)
     * @private
     * @returns {void}
     * @description Registers VBA language with syntax highlighting
     */
    #setupVBALanguage() {
        if (!monaco) return;

        try {
            if (typeof window !== 'undefined') {
                if (window.__MonacoVBALanguageRegistered) return;
                window.__MonacoVBALanguageRegistered = true;
            }
        } catch (_) {}

        // Register VBA language
        monaco.languages.register({ id: 'vb' });

        // Define VBA syntax highlighting
        monaco.languages.setMonarchTokensProvider('vb', {
            keywords: [
                'Sub', 'Function', 'End', 'Dim', 'As', 'Integer', 'String', 'Long', 'Double',
                'Boolean', 'Variant', 'Object', 'If', 'Then', 'Else', 'ElseIf', 'EndIf',
                'For', 'Next', 'To', 'Step', 'Each', 'In', 'Do', 'Loop', 'While', 'Until',
                'Wend', 'Select', 'Case', 'Call', 'Exit', 'Return', 'GoTo', 'On', 'Error',
                'Resume', 'Public', 'Private', 'Static', 'Const', 'Type', 'With', 'New',
                'Set', 'Let', 'ReDim', 'Preserve', 'Erase', 'Option', 'Explicit', 'Base',
                'ByVal', 'ByRef', 'Optional', 'ParamArray', 'Property', 'Get', 'Let', 'Set',
                'Enum', 'Implements', 'Attribute', 'Module', 'Class', 'True', 'False', 'Nothing',
                'Null', 'Empty', 'And', 'Or', 'Not', 'Xor', 'Mod', 'Is', 'Like'
            ],
            operators: [
                '=', '>', '<', '<=', '>=', '<>', '+', '-', '*', '/', '\\', '^', '&'
            ],
            tokenizer: {
                root: [
                    // Comments
                    [/'.*$/, 'comment'],
                    [/\bREM\b.*$/, 'comment'],

                    // Keywords
                    [/\b(?:Sub|Function|End|Dim|As|If|Then|Else|For|Next|Do|Loop|While|Select|Case)\b/i, 'keyword'],

                    // Identifiers
                    [/[a-zA-Z_]\w*/, {
                        cases: {
                            '@keywords': 'keyword',
                            '@default': 'identifier'
                        }
                    }],

                    // Strings
                    [/"([^"\\]|\\.)*$/, 'string.invalid'],
                    [/"/, 'string', '@string'],

                    // Numbers
                    [/\d+/, 'number'],

                    // Operators
                    [/[=><+\-*\/\\^&]/, 'operator']
                ],
                string: [
                    [/[^\\"]+/, 'string'],
                    [/"/, 'string', '@pop']
                ]
            }
        });

        window.debug?.info('MonacoEditor', 'VBA language support registered');
    }

    /**
     * Sets VBA read-only mode with informative banner (TASK-041)
     * @param {string} vbaCode - VBA source code to display
     * @param {string} macroName - Macro name for banner
     * @returns {void}
     * @description Sets editor to VBA language, read-only mode, and adds banner
     */
    setVBAReadOnlyMode(vbaCode, macroName) {
        if (!this.#editor) return;

        try {
            // Setup VBA language if not already done
            this.#setupVBALanguage();

            // Set VBA code
            this.#editor.setValue(vbaCode || '');

            // Switch to VBA language
            monaco.editor.setModelLanguage(this.#editor.getModel(), 'vb');

            // Enable read-only mode
            this.#editor.updateOptions({ readOnly: true });

            // Add banner decoration at top of file
            const decorations = this.#editor.deltaDecorations([], [
                {
                    range: new monaco.Range(1, 1, 1, 1),
                    options: {
                        isWholeLine: false,
                        className: 'vba-readonly-banner',
                        glyphMarginClassName: 'vba-readonly-glyph',
                        hoverMessage: {
                            value: `📘 **${macroName}** - VBA Code (View Only)\n\nVBA execution not yet supported. To edit VBA code, use Excel (Alt+F11).`
                        },
                        glyphMarginHoverMessage: {
                            value: '📘 Read-only VBA macro'
                        }
                    }
                }
            ]);

            window.debug?.info('MonacoEditor', `VBA read-only mode enabled for: ${macroName}`);

        } catch (error) {
            window.debug?.error('MonacoEditor', 'Failed to set VBA read-only mode:', error);
        }
    }

    /**
     * Clears read-only mode and returns to JavaScript editing (TASK-041)
     * @returns {void}
     * @description Removes VBA mode, clears decorations, enables editing
     */
    clearReadOnlyMode() {
        if (!this.#editor) return;

        try {
            // Disable read-only mode
            this.#editor.updateOptions({ readOnly: false });

            // Clear all decorations (removes banner)
            this.#editor.deltaDecorations(this.#editor.getModel().getAllDecorations().map(d => d.id), []);

            // Switch back to JavaScript language
            monaco.editor.setModelLanguage(this.#editor.getModel(), 'javascript');

            window.debug?.info('MonacoEditor', 'Read-only mode cleared, switched to JavaScript');

        } catch (error) {
            window.debug?.error('MonacoEditor', 'Failed to clear read-only mode:', error);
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
     * Returns current active model
     * @returns {monaco.editor.ITextModel|null}
     */
    getModel() {
        return this.#editor ? this.#editor.getModel() : null;
    }

    

    /**
     * Checks if editor is initialized
     * @returns {boolean} Initialization status
     */
    isInitialized() {
        return this.#isInitialized;
    }

    /**
     * Handles OnlyOffice theme changes
     * @param {Object} theme - OnlyOffice theme object
     */
    onThemeChanged(theme) {
        if (!this.#editor) return;

        const monacoTheme = this.#detectTheme();
        if (monacoTheme !== this.#currentTheme) {
            this.setTheme(monacoTheme);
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
        const op = { identifier: id, range: selection, text: text, forceMoveMarkers: true };
        this.#editor.executeEdits("insert-text", [op]);
    }

    /**
     * Gets current cursor position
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
     * Sets cursor position
     * @param {number} line - Line number
     * @param {number} column - Column number
     */
    setCursorPosition(line, column) {
        if (!this.#editor) return;

        this.#editor.setPosition({ lineNumber: line, column: column });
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
     * Forces Monaco editor layout update
     * TASK-126-FIX: Required for scrollbar markers to render correctly
     * Called by vscode-sidebar and other UI components
     */
    layout() {
        if (this.#editor) {
            this.#editor.layout();
            window.debug?.info('MonacoEditor', 'Layout forced via MonacoEditorManager.layout()');
        }
    }

    /**
     * Clears the current selection (ACE Editor compatibility)
     */
    clearSelection() {
        if (this.#editor) {
            const position = this.#editor.getPosition();
            this.#editor.setSelection(new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column));
        }
    }

    /**
     * Gets the current session (ACE Editor compatibility layer)
     * @returns {Object} Mock session object with ACE-like methods
     */
    getSession() {
        // LEGACY COMPATIBILITY: Mock ACE Editor session API
        return {
            getValue: () => this.getValue(),
            setValue: (value) => this.setValue(value),
            setMode: (mode) => this.setLanguage(mode.replace('ace/mode/', ''))
        };
    }

    /**
     * Sets read-only mode
     * @param {boolean} readOnly - Whether editor should be read-only
     */
    setReadOnly(readOnly) {
        if (this.#editor) {
            this.#editor.updateOptions({ readOnly });
        }
    }

    /**
     * Sets font size
     * @param {number} size - Font size in pixels
     */
    setFontSize(size) {
        if (this.#editor) {
            this.#editor.updateOptions({ fontSize: size });
        }
    }

    /**
     * Disposes editor and cleans up resources to prevent memory leaks
     *
     * **MEMORY LEAK FIX:** Revokes blob URL created for Monaco worker to prevent
     * memory leak. Blob URLs persist in memory until explicitly revoked or page unload.
     *
     * @public
     * @returns {void}
     */
    dispose() {
        try {
            // Inline overlay menu cleanup
            try { this.#hideInlineMenu(true) } catch (_) {}
            if (Array.isArray(this.#inlineMenuDisposers) && this.#inlineMenuDisposers.length) {
                for (const d of this.#inlineMenuDisposers) { try { d?.() } catch (_) {} }
            }
            this.#inlineMenuDisposers = []
            this.#inlineMenu = null
            // Dispose model listeners explicitly for GC friendliness
            if (this.#modelContentDisposable) {
                try { this.#modelContentDisposable.dispose() } catch (_) {}
                this.#modelContentDisposable = null
            }
            if (this.#modelChangeDisposable) {
                try { this.#modelChangeDisposable.dispose() } catch (_) {}
                this.#modelChangeDisposable = null
            }

            // Dispose Monaco editor instance
            if (this.#editor) {
                this.#editor.dispose();
                this.#editor = null;
                window.debug?.info('MonacoEditor', 'Editor instance disposed');
            }

            // CRITICAL: Revoke blob URL to prevent memory leak
            if (this.#blobWorkerUrl) {
                URL.revokeObjectURL(this.#blobWorkerUrl);
                this.#blobWorkerUrl = null;
                window.debug?.info('MonacoEditor', 'Blob worker URL revoked');
            }

            this.#isInitialized = false;
            window.debug?.info('MonacoEditor', 'Monaco editor cleanup complete');

        } catch (error) {
            window.debug?.error('MonacoEditor', 'Error during dispose:', error);
        }
    }
}

// LEGACY COMPATIBILITY: Global registration for backward compatibility
if (typeof window !== 'undefined') {
    window.MonacoEditorManager = MonacoEditorManager;
    console.log('MonacoEditorManager class loaded successfully');
} else {
    console.error('Window object not available for MonacoEditorManager');
}

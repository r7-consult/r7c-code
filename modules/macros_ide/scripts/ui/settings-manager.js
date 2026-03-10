/**
 * ADR References:
 * - ADR-019-settings-manager
 * - ADR-026-plugin-architecture
 * - ADR-032-plugin-ai-chat-and-settings
 * - ADR-036-ai-agent-foundations
 *
 * TASK-033: Settings UI Implementation
 * TASK-048: Automatic Window Size Persistence (removed manual controls)
 *
 * @fileoverview Settings Management UI with Modal Dialog Pattern
 * @description Manages plugin settings with modal dialog UI and persistence via SettingsStore,
 * and theme-aware styling. Provides user-configurable options for:
 * - Show/Hide Examples
 * - Console Capture (always enabled per TASK-031)
 * - Window Size (auto-saved on resize, no manual controls)
 * - Editor Font/Size
 * - Theme Selection
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/guides/coding_standards.md
 * - Modal Dialog Pattern: METHOD 1 from Conductor's 5 proposals
 * - Global Window Export Pattern: Required for onclick handlers (CLAUDE.md)
 *
 * External Dependencies:
 * - OnlyOffice Plugin API: https://api.onlyoffice.com/plugin/basic
 * - Monaco Editor API: https://microsoft.github.io/monaco-editor/api/index.html
 *
 * @task_id TASK-033
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-10: Created by Dev-Agent - TASK-033: Initial implementation with modal dialog pattern
 */

// =============================================================================
// 1. CONSTANTS AND CONFIGURATION
// =============================================================================

/**
 * Default settings configuration
 * @const {Object}
 * @description Window size is automatically saved when user resizes (TASK-048 AUTO-SAVE).
 *              No manual controls in settings dialog.
 */
const SETTINGS_STORE = window.SettingsStore || null;
const FALLBACK_DEFAULT_SETTINGS = Object.freeze({
    showExamples: true,
    consoleCapture: true, // Always enabled per TASK-031
    windowWidth: 800,     // Auto-saved on resize (TASK-048)
    windowHeight: 600,    // Auto-saved on resize (TASK-048)
    editorFontFamily: 'Consolas',
    editorFontSize: 13,
    theme: 'dark', // 'dark' (forced), 'light'
    interactionLoggerEnabled: false,
    translationPrompt: undefined, // TASK-060: Custom translation prompt (undefined = use default)
    loggingLevel: 'INFO', // OFF|FATAL|ERROR|WARN|INFO|DEBUG|TRACE
    consoleOutputLevel: 'WARN', // OFF|FATAL|ERROR|WARN|INFO|DEBUG|TRACE|ALL
    logCheckpointSize: 20,
    modules: { // Pluggable modules (MVP)
        examples: true,
        'external-scripts': true,
        logs: true,
        ai: true
    },
    aiAgentSets: undefined
});

/**
 * Available editor font families
 * @const {Array<string>}
 */
const EDITOR_FONTS = [
    'Consolas',
    'Monaco',
    'Courier New',
    'Menlo',
    'Fira Code',
    'Source Code Pro',
    'Ubuntu Mono'
];

/**
 * Available theme options
 * @const {Array<{value: string, label: string}>}
 */
const THEME_OPTIONS = [
    { value: 'auto', label: 'Auto (Match OnlyOffice)' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' }
];

/**
 * LocalStorage key for settings persistence
 * @const {string}
 */

function getDefaultsSnapshot() {
    if (SETTINGS_STORE && typeof SETTINGS_STORE.getDefaults === 'function') {
        return SETTINGS_STORE.getDefaults();
    }
    return { ...FALLBACK_DEFAULT_SETTINGS };
}

// =============================================================================
// 2. SETTINGS MANAGER CLASS
// =============================================================================

/**
 * @class SettingsManager
 * @description Manages plugin settings UI with modal dialog pattern.
 * Handles settings persistence, validation, and application to plugin state.
 *
 * Key Features:
 * - Modal overlay with focus trap
 * - LocalStorage persistence
 * - Save/Cancel/Reset functionality
 * - Theme-aware styling
 * - Global window export for onclick handlers
 * - ESC key to close
 *
 * @example
 * const settingsManager = new SettingsManager(pluginState, apiManager);
 * await settingsManager.initialize();
 */
class SettingsManager {
    /**
     * Plugin state manager instance
     * @private
     * @type {PluginState}
     */
    #pluginState;

    /**
     * OnlyOffice API manager instance
     * @private
     * @type {OnlyOfficeAPIManager}
     */
    #apiManager;

    /**
     * Current settings (not yet saved)
     * @private
     * @type {Object}
     */
    #currentSettings;

    /**
     * Settings store adapter
     * @private
     * @type {Object|null}
     */
    #settingsStore = null;

    /**
     * Modal dialog elements
     * @private
     * @type {Object}
     */
    #elements = {
        overlay: null,
        modal: null,
        showExamplesCheckbox: null,
        // REMOVED: windowWidthInput, windowHeightInput (TASK-048 AUTO-SAVE)
        editorFontSelect: null,
        editorFontSizeInput: null,
        themeSelect: null,
        logCheckpointSizeInput: null,
        openaiApiKeyInput: null,
        saveButton: null,
        cancelButton: null,
        resetButton: null,
        testConnectionPopup: null,
        testConnectionTitle: null,
        testConnectionMessage: null,
        modExamples: null,
        modExternal: null,
        modLogs: null,
        modAI: null,
        consoleOutputLevelSelect: null,
        interactionLoggerCheckbox: null,
        debugFlagsRoot: null
    };

    #_debugHandlersBound = false;

    /**
     * Registered DOM listener disposers
     * @private
     * @type {Function[]}
     */
    #listenerDisposers = [];

    /**
     * Tracks which selects have custom pickers bound for this SettingsManager instance.
     * Avoids duplicate bindings while still allowing clean re-init after dispose.
     * @private
     * @type {WeakSet<HTMLSelectElement>}
     */
    #customPickerBoundSelects = new WeakSet();

    /**
     * Tracks in-flight AbortControllers for close-safe cancellation.
     * @private
     * @type {Set<AbortController>}
     */
    #inFlightAbortControllers = new Set();

    /**
     * True when the window is closing/hidden; suppress UI feedback.
     * @private
     * @type {boolean}
     */
    #isShuttingDown = false;

    /**
     * Creates a new SettingsManager instance
     * @param {PluginState} pluginState - Plugin state manager
     * @param {OnlyOfficeAPIManager} apiManager - OnlyOffice API manager
     */
    constructor(pluginState, apiManager) {
        this.#pluginState = pluginState;
        this.#apiManager = apiManager;
        this.#settingsStore = SETTINGS_STORE;
        this.#currentSettings = this.#loadSettings();
    }

    /**
     * Get a mutable copy of default settings.
     * @private
     * @returns {Object}
     */
    #getDefaultSettings() {
        try {
            const snapshot = getDefaultsSnapshot();
            if (snapshot) {
                snapshot.modules = this.#sanitizeModules(snapshot.modules);
            }
            return snapshot;
        } catch (error) {
            console.warn('[SettingsManager] Failed to obtain defaults, using fallback:', error);
            const fallback = { ...FALLBACK_DEFAULT_SETTINGS };
            fallback.modules = this.#sanitizeModules(fallback.modules);
            return fallback;
        }
    }

    /**
     * Initializes the settings manager and creates modal UI
     * @async
     * @returns {Promise<void>}
     */
    async initialize() {
        try {
            // Create modal HTML
        this.#createModalHTML();

        // Cache DOM element references
        this.#cacheElements();

        // Populate AI model options (requires OpenAIProvider loaded later in script order)
        this.#populateOpenAIModelOptions();

            // Setup event listeners
            this.#setupEventListeners();

            // Export global functions for onclick handlers
            this.#exportGlobalFunctions();

            // Apply current settings to plugin (skip window resize on startup)
            await this.#applySettings(false);

            window.debug?.info('SettingsManager', 'Initialized successfully');
        } catch (error) {
            console.error('SettingsManager initialization error:', error);
            throw error;
        }
    }

    // =============================================================================
    // 3. MODAL UI CREATION
    // =============================================================================

    /**
     * Creates modal dialog HTML with tabs and appends to document body
     * @private
     */
    #createModalHTML() {
        const modalHTML = `
            <!-- TASK-033: Settings Modal Dialog with Tabs -->
            <div id="settings-modal-overlay" class="settings-modal-overlay" style="display: none;">
                <div id="settings-modal" class="settings-modal">
                    <div class="settings-modal-header">
                        <h3 class="settings-modal-title">Plugin Settings</h3>
                        <button
                            class="settings-modal-close"
                            onclick="window.cancelSettings()"
                            aria-label="Close settings"
                        >
                            ✕
                        </button>
                    </div>

                    <!-- Settings Tabs (Editor + Modules + SDK + Debug + Dev Tools) -->
                    <div class="settings-tabs">
                        <button class="settings-tab-button active" data-tab="editor" onclick="window.switchSettingsTab('editor')">
                            Editor
                        </button>
                        <button class="settings-tab-button" data-tab="modules" onclick="window.switchSettingsTab('modules')">
                            Modules
                        </button>
                        <button class="settings-tab-button" data-tab="debug" onclick="window.switchSettingsTab('debug')">
                            Debug
                        </button>
                        <!-- ADR-034: Development Tools tab (developer-mode-only) -->
                        <button class="settings-tab-button dev-tools-tab" data-tab="dev-tools" onclick="window.switchSettingsTab('dev-tools')" style="display: none;">
                            Development Tools
                        </button>
                    </div>

                    <div class="settings-modal-body">
                        <!-- General tab removed -->

                        <!-- Editor Tab (Default Active) -->
                        <div id="settings-tab-editor" class="settings-tab-content active">
                            <!-- Editor Font -->
                            <div class="settings-row">
                                <label class="settings-label">Editor Font</label>
                                <div class="settings-input-group">
                                    <select id="settings-editor-font">
                                        ${EDITOR_FONTS.map(font =>
                                            `<option value="${font}">${font}</option>`
                                        ).join('')}
                                    </select>
                                    <div class="settings-input-pair">
                                        <label>Size:</label>
                                        <input
                                            type="number"
                                            id="settings-editor-font-size"
                                            min="10"
                                            max="24"
                                            value="13"
                                        />
                                        <span>pt</span>
                                    </div>
                                </div>
                            </div>

                            <!-- Logging Level -->
	                            <div class="settings-row">
	                                <label class="settings-label">Log Level</label>
	                                <select id="settings-log-level">
	                                  <option value="OFF">OFF</option>
	                                  <option value="FATAL">FATAL</option>
	                                  <option value="ERROR">ERROR</option>
	                                  <option value="WARN">WARN</option>
	                                  <option value="INFO">INFO</option>
	                                  <option value="DEBUG">DEBUG</option>
	                                  <option value="TRACE">TRACE</option>
	                                </select>
	                            </div>

	                            <div class="settings-row">
	                                <label class="settings-label">Console Output</label>
	                                <select id="settings-console-output-level">
	                                  <option value="OFF">OFF</option>
	                                  <option value="FATAL">FATAL</option>
	                                  <option value="ERROR">ERROR</option>
	                                  <option value="WARN">WARN</option>
	                                  <option value="INFO">INFO</option>
	                                  <option value="DEBUG">DEBUG</option>
	                                  <option value="TRACE">TRACE</option>
	                                  <option value="ALL">ALL</option>
	                                </select>
	                            </div>

	                            <div class="settings-row">
	                                <label class="settings-label">Checkpoint Lines</label>
	                                <div class="settings-input-group">
	                                    <input
                                        type="number"
                                        id="settings-log-checkpoint-size"
                                        min="1"
                                        max="500"
                                        value="20"
                                    />
                                    <span class="settings-hint">Number of recent log entries shown when Checkpoint mode is active.</span>
                                </div>
                            </div>
                        </div>

                        <!-- Modules Tab -->
                        <div id="settings-tab-modules" class="settings-tab-content">
                            <div class="settings-row">
                                <label class="settings-label">Enable Modules</label>
                                <div class="settings-input-group" style="flex-direction: column; gap: 8px;">
                                    <label><input type="checkbox" id="settings-mod-examples" checked /> Examples</label>
                                    <label><input type="checkbox" id="settings-mod-external" checked /> External Scripts</label>
                                    <label><input type="checkbox" id="settings-mod-logs" checked /> Logs</label>
                                    <label><input type="checkbox" id="settings-mod-ai" checked /> AI Sputnik</label>
                                </div>
                            </div>

                            <div class="settings-row" style="margin-top: 12px;">
                                <label class="settings-label">VBA Decoder Engine</label>
                                <div class="settings-input-group">
                                    <select id="settings-vba-decoder-engine">
                                        <option value="wasm">WASM (C++ core)</option>
                                    </select>
                                    <span class="settings-hint">Engine used for importing VBA from .xlsm (WASM-only)</span>
                                </div>
                            </div>

                            <div class="settings-row" style="margin-top: 16px;">
                                <label class="settings-label">Developer Mode</label>
                                <div class="settings-input-group">
                                    <label>
                                        <input type="checkbox" id="developer-mode-toggle" onchange="window.toggleDeveloperMode()" />
                                        Enable Development Tools tab (requires dialog reopen)
                                    </label>
                                </div>
                            </div>
                        </div>

                        <!-- Debug Plugins Tab -->
                        <div id="settings-tab-debug" class="settings-tab-content">
                            <div class="settings-row" id="settings-form-group-interaction-logger" data-testid="settings-form-group-interaction-logger">
                                <label class="settings-label">Interaction Logger</label>
                                <div class="settings-input-group">
                                    <div class="settings-radio-toggle" role="radiogroup" aria-label="Interaction Logger mode">
                                        <input type="radio" name="settings-interaction-logger-mode" id="settings-interaction-logger-off" value="off" checked />
                                        <input type="radio" name="settings-interaction-logger-mode" id="settings-interaction-logger-on" value="on" />
                                        <span class="settings-radio-toggle-pill" aria-hidden="true"></span>
                                        <label for="settings-interaction-logger-off">Выкл</label>
                                        <label for="settings-interaction-logger-on">Вкл</label>
                                    </div>
                                    <input type="checkbox" id="settings-interaction-logger-enabled" style="display:none" />
                                </div>
                                <span class="settings-hint">Запись действий пользователя для диагностики и воспроизведения сценариев.</span>
                            </div>

                            <div class="settings-row">
                                <label class="settings-label">Debug Plugins</label>
                                <div class="settings-input-group" style="flex-direction: column; gap: 8px; width: 100%;">
                                    <div style="display:flex; gap:8px;">
                                        <button type="button" class="settings-btn settings-btn-secondary" id="debug-enable-all">Enable all</button>
                                        <button type="button" class="settings-btn settings-btn-secondary" id="debug-disable-all">Disable all</button>
                                    </div>
                                    <div id="settings-debug-flags-root" style="width:100%"></div>
                                    <span class="settings-hint">These apply to the Debug Insights tools. Flags persist via FeatureFlagService.</span>
                                </div>
                            </div>
                        </div>

                        <!-- ADR-034: Development Tools Tab -->
                        <div id="settings-tab-dev-tools" class="settings-tab-content">
                            <div class="dev-tools-container">
                                <!-- Control Bar: Category selector + Run/Clear buttons + Status -->
                                <div class="dev-tools-control-bar">
                                    <div class="settings-row">
                                        <label class="settings-label">Test Categories</label>
                                        <select id="dev-tools-categories" multiple size="6" style="min-width: 200px;">
                                            <option value="unit" selected>Unit Tests</option>
                                            <option value="integration" selected>Integration Tests</option>
                                            <option value="validation">Validation Tests</option>
                                            <option value="performance">Performance Tests</option>
                                            <option value="hot-reload">Hot Reload Tests</option>
                                            <option value="wasm-sdk">WASM SDK / Data Service</option>
                                        </select>
                                    </div>
                                    <div class="dev-tools-actions" style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px;">
                                        <button class="settings-btn settings-btn-secondary" onclick="window.runDevToolsTests()">🧪 Run Tests</button>
                                        <button class="settings-btn settings-btn-secondary" onclick="window.clearDevToolsResults()">🗑️ Clear</button>
                                        <button class="settings-btn settings-btn-secondary" onclick="window.runExamplesHealthCheckTests()">🧪 Run Examples HC Tests</button>
                                        <button class="settings-btn settings-btn-secondary" onclick="window.runExamplesHealthCheck()">📚 Run Examples Health Check</button>
                                        <button class="settings-btn settings-btn-secondary" onclick="window.openDevToolsExamplesReport && window.openDevToolsExamplesReport()">📊 Open last audit report</button>
                                        <button class="settings-btn settings-btn-secondary" onclick="window.openExampleFromReportSelection && window.openExampleFromReportSelection()">🔍 Open example from selected report line</button>
                                    </div>
                                    <div class="dev-tools-status-bar" id="dev-tools-status" style="margin-top: 12px; padding: 8px; background: var(--background-secondary, #f5f5f5); border-radius: 4px;">
                                        <span>Ready to run tests</span>
                                    </div>
                                </div>

                                <!-- Results Panel (expandable) -->
                                <div class="dev-tools-results-section" id="dev-tools-results-section" style="display: none; margin-top: 16px;">
                                    <div class="results-toggle" onclick="window.toggleDevToolsResults()" style="cursor: pointer; padding: 8px; background: var(--background-secondary, #f5f5f5); border-radius: 4px; user-select: none;">
                                        <span id="results-toggle-icon">▼</span> <span>View Results</span>
                                    </div>
                                    <div class="results-content" id="dev-tools-results-content" style="display: none; margin-top: 8px; max-height: 300px; overflow-y: auto; padding: 8px; border: 1px solid var(--border-color, #ddd); border-radius: 4px;"></div>
                                </div>

                                <!-- Documentation Button -->
                                <div class="dev-tools-docs-section" style="margin-top: 16px;">
                                    <button class="settings-btn settings-btn-secondary" onclick="window.openDevToolsDocs()">📚 View Test Documentation</button>
                                </div>

                                <!-- Examples Health Check history -->
                                <div class="dev-tools-examples-history-section" style="margin-top: 16px;">
                                    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                                        <span class="settings-label">Examples Health history</span>
                                        <button class="settings-btn settings-btn-secondary" type="button" onclick="window.refreshExamplesHealthHistory && window.refreshExamplesHealthHistory()">🔄 Refresh</button>
                                    </div>
                                    <div id="dev-tools-examples-history" style="margin-top: 6px; font-size: 11px; max-height: 160px; overflow-y: auto;"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="settings-modal-footer">
                        <button
                            id="settings-reset-btn"
                            class="settings-btn settings-btn-secondary"
                            onclick="window.resetSettings()"
                        >
                            Reset to Defaults
                        </button>
                        <div class="settings-btn-group">
                            <button
                                id="settings-cancel-btn"
                                class="settings-btn settings-btn-secondary"
                                onclick="window.cancelSettings()"
                            >
                                Cancel
                            </button>
                            <button
                                id="settings-save-btn"
                                class="settings-btn settings-btn-primary"
                                onclick="window.saveSettings()"
                            >
                                Save
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- TASK-057: Test Connection Result Popup -->
            <div id="test-connection-popup" class="settings-modal-overlay" style="display: none;">
                <div class="settings-modal" style="max-width: 400px;">
                    <div class="settings-modal-header">
                        <h3 class="settings-modal-title" id="test-connection-title">Testing Connection...</h3>
                        <button
                            class="settings-modal-close"
                            onclick="window.closeTestConnectionPopup()"
                            aria-label="Close popup"
                        >
                            ✕
                        </button>
                    </div>
                    <div class="settings-modal-body" id="test-connection-body" style="padding: 20px;">
                        <p id="test-connection-message">Please wait...</p>
                    </div>
                    <div class="settings-modal-footer">
                        <button
                            class="settings-btn settings-btn-primary"
                            onclick="window.closeTestConnectionPopup()"
                        >
                            OK
                        </button>
                    </div>
                </div>
            </div>

            <!-- ADR-034 Phase 3: Test Documentation Viewer -->
            <div id="docs-viewer-modal" class="settings-modal-overlay" style="display: none;">
                <div class="settings-modal" style="max-width: 900px; max-height: 80vh;">
                    <div class="settings-modal-header">
                        <h3 class="settings-modal-title">📚 Test Documentation</h3>
                        <button
                            class="settings-modal-close"
                            onclick="window.closeDocsViewer()"
                            aria-label="Close documentation"
                        >
                            ✕
                        </button>
                    </div>
                    <div class="settings-modal-body" style="padding: 0; display: flex; height: 60vh;">
                        <!-- Documentation Navigation Sidebar -->
                        <div id="docs-nav" style="width: 250px; border-right: 1px solid var(--border-color, #ddd); padding: 16px; overflow-y: auto;">
                            <h4 style="margin-top: 0; font-size: 14px; color: var(--text-secondary, #666);">Documentation</h4>
                            <div id="docs-nav-list" style="display: flex; flex-direction: column; gap: 8px;"></div>
                        </div>
                        <!-- Documentation Content Area -->
                        <div id="docs-content-wrapper" style="flex: 1; overflow-y: auto; padding: 20px;">
                            <div id="docs-loading" style="text-align: center; padding: 40px; color: var(--text-secondary, #666);">
                                Loading documentation...
                            </div>
                            <div id="docs-content" class="markdown-body" style="display: none;"></div>
                        </div>
                    </div>
                    <div class="settings-modal-footer">
                        <button
                            class="settings-btn settings-btn-primary"
                            onclick="window.closeDocsViewer()"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        `;

        // Append to document body
        document.body.insertAdjacentHTML('beforeend', modalHTML);

        // ADR-034 Phase 3: Load showdown.js for markdown rendering
        if (!window.showdown) {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/showdown@2.1.0/dist/showdown.min.js';
            script.onload = () => {
                window.debug?.info('SettingsManager', 'Showdown.js loaded successfully');
            };
            script.onerror = () => {
                console.error('[DevTools] Failed to load showdown.js from CDN');
            };
            document.head.appendChild(script);
        }
    }

    /**
     * Caches DOM element references for performance
     * @private
     */
    #cacheElements() {
        this.#elements.overlay = document.getElementById('settings-modal-overlay');
        this.#elements.modal = document.getElementById('settings-modal');
        // General tab removed: these may be null
        this.#elements.showExamplesCheckbox = document.getElementById('settings-show-examples');
        // Modules toggles
        this.#elements.modExamples = document.getElementById('settings-mod-examples');
        this.#elements.modExternal = document.getElementById('settings-mod-external');
        this.#elements.modLogs = document.getElementById('settings-mod-logs');
        this.#elements.modAI = document.getElementById('settings-mod-ai');
        this.#elements.vbaDecoderEngineSelect = document.getElementById('settings-vba-decoder-engine');
        // REMOVED: windowWidthInput, windowHeightInput (TASK-048 AUTO-SAVE - no manual controls)
        this.#elements.editorFontSelect = document.getElementById('settings-editor-font');
        this.#elements.editorFontSizeInput = document.getElementById('settings-editor-font-size');
        this.#elements.logLevelSelect = document.getElementById('settings-log-level');
        this.#elements.consoleOutputLevelSelect = document.getElementById('settings-console-output-level');
        this.#elements.logCheckpointSizeInput = document.getElementById('settings-log-checkpoint-size');
        this.#elements.themeSelect = document.getElementById('settings-theme');
        this.#elements.openaiApiKeyInput = document.getElementById('settings-openai-api-key');
        this.#elements.openaiModelSelect = document.getElementById('settings-openai-model');
        this.#elements.useResponsesCheckbox = document.getElementById('settings-use-responses');
        this.#elements.enableStreamingCheckbox = document.getElementById('settings-enable-streaming');
        this.#elements.responsesDesktopCheckbox = document.getElementById('settings-responses-desktop');
        this.#elements.enableToolsCheckbox = document.getElementById('settings-enable-tools');
        this.#elements.saveButton = document.getElementById('settings-save-btn');
        this.#elements.cancelButton = document.getElementById('settings-cancel-btn');
        this.#elements.resetButton = document.getElementById('settings-reset-btn');
        this.#elements.testConnectionPopup = document.getElementById('test-connection-popup');
        this.#elements.testConnectionTitle = document.getElementById('test-connection-title');
        this.#elements.testConnectionMessage = document.getElementById('test-connection-message');
        // TASK-060: Custom translation prompt elements
        this.#elements.translationPromptTextarea = document.getElementById('settings-translation-prompt');
        this.#elements.translationPromptCounter = document.getElementById('translation-prompt-counter');
        // ADR-034: Development Tools tab elements
        this.#elements.devToolsTab = document.querySelector('.dev-tools-tab');
        this.#elements.devToolsCategoriesSelect = document.getElementById('dev-tools-categories');
        this.#elements.devToolsStatus = document.getElementById('dev-tools-status');
        this.#elements.devToolsResultsSection = document.getElementById('dev-tools-results-section');
        this.#elements.devToolsResultsContent = document.getElementById('dev-tools-results-content');
        this.#elements.devToolsResultsToggleIcon = document.getElementById('results-toggle-icon');
        this.#elements.developerModeToggle = document.getElementById('developer-mode-toggle');
        this.#elements.interactionLoggerCheckbox = document.getElementById('settings-interaction-logger-enabled');
        // ADR-034 Phase 3: Documentation viewer elements
        this.#elements.docsViewerModal = document.getElementById('docs-viewer-modal');
        this.#elements.docsNavList = document.getElementById('docs-nav-list');
        this.#elements.docsLoading = document.getElementById('docs-loading');
        this.#elements.docsContent = document.getElementById('docs-content');
        // Debug tab roots
        this.#elements.debugFlagsRoot = document.getElementById('settings-debug-flags-root');

        const testId = window.TestId;
        try {
            testId?.setTestId?.(this.#elements.overlay, 'settings-modal-overlay');
            testId?.setTestId?.(this.#elements.modal, 'settings-modal');
            testId?.setTestId?.(this.#elements.saveButton, 'settings-save-btn');
            testId?.setTestId?.(this.#elements.cancelButton, 'settings-cancel-btn');
            testId?.setTestId?.(this.#elements.resetButton, 'settings-reset-btn');

            testId?.setTestId?.(this.#elements.editorFontSelect, 'settings-editor-font-select');
            testId?.setTestId?.(this.#elements.editorFontSizeInput, 'settings-editor-font-size-input');
            testId?.setTestId?.(this.#elements.logLevelSelect, 'settings-log-level-select');
            testId?.setTestId?.(this.#elements.consoleOutputLevelSelect, 'settings-console-output-level-select');
            testId?.setTestId?.(this.#elements.interactionLoggerCheckbox, 'settings-interaction-logger-checkbox');

            testId?.setTestId?.(this.#elements.modExamples, 'settings-mod-examples-checkbox');
            testId?.setTestId?.(this.#elements.modExternal, 'settings-mod-external-checkbox');
            testId?.setTestId?.(this.#elements.modLogs, 'settings-mod-logs-checkbox');
            testId?.setTestId?.(this.#elements.modAI, 'settings-mod-ai-checkbox');

            testId?.setTestId?.(this.#elements.themeSelect, 'settings-theme-select');
            testId?.setTestId?.(this.#elements.openaiApiKeyInput, 'settings-openai-api-key-input');
            testId?.setTestId?.(this.#elements.openaiModelSelect, 'settings-openai-model-select');
            testId?.setTestId?.(this.#elements.useResponsesCheckbox, 'settings-use-responses-checkbox');
            testId?.setTestId?.(this.#elements.enableStreamingCheckbox, 'settings-enable-streaming-checkbox');
            testId?.setTestId?.(this.#elements.responsesDesktopCheckbox, 'settings-responses-desktop-checkbox');
            testId?.setTestId?.(this.#elements.enableToolsCheckbox, 'settings-enable-tools-checkbox');

            testId?.setTestId?.(this.#elements.translationPromptTextarea, 'settings-translation-prompt-textarea');
            testId?.setTestId?.(this.#elements.translationPromptCounter, 'settings-translation-prompt-counter');
            testId?.setTestId?.(this.#elements.vbaDecoderEngineSelect, 'settings-vba-decoder-engine-select');

            testId?.setTestId?.(this.#elements.docsViewerModal, 'settings-docs-viewer-modal');
            testId?.setTestId?.(this.#elements.docsNavList, 'settings-docs-nav-list');
            testId?.setTestId?.(this.#elements.docsLoading, 'settings-docs-loading');
            testId?.setTestId?.(this.#elements.docsContent, 'settings-docs-content');

            testId?.setTestId?.(this.#elements.devToolsTab, 'settings-dev-tools-tab-btn');
            testId?.setTestId?.(this.#elements.devToolsCategoriesSelect, 'settings-dev-tools-categories-select');
            testId?.setTestId?.(this.#elements.devToolsStatus, 'settings-dev-tools-status');
            testId?.setTestId?.(this.#elements.devToolsResultsSection, 'settings-dev-tools-results-section');
            testId?.setTestId?.(this.#elements.devToolsResultsContent, 'settings-dev-tools-results-content');
            testId?.setTestId?.(this.#elements.debugFlagsRoot, 'settings-debug-flags-root');

            const tabButtons = Array.from(document.querySelectorAll('.settings-tab-button'));
            tabButtons.forEach((button) => {
                const tabName = button?.dataset?.tab || 'unknown';
                testId?.setTestId?.(button, `settings-tab-${tabName}-btn`);
            });
            const tabPanels = Array.from(document.querySelectorAll('.settings-tab-content'));
            tabPanels.forEach((panel) => {
                const panelId = panel?.id || '';
                const tabName = panelId.replace('settings-tab-', '') || 'unknown';
                testId?.setTestId?.(panel, `settings-tab-${tabName}-panel`);
            });
        } catch (_) {}
    }

    /**
     * Registers DOM listener with automatic teardown tracking
     * @private
     * @param {EventTarget} target
     * @param {string} type
     * @param {Function} handler
     * @param {Object|boolean} [options]
     */
    #registerListener(target, type, handler, options) {
        if (!target || typeof target.addEventListener !== 'function' || typeof handler !== 'function') {
            return;
        }
        target.addEventListener(type, handler, options);
        this.#listenerDisposers.push(() => {
            try {
                target.removeEventListener(type, handler, options);
            } catch (_) {}
        });
    }

    #syncInteractionLoggerToggleFromCheckbox() {
        const enabled = !!this.#elements.interactionLoggerCheckbox?.checked;
        const offRadio = document.getElementById('settings-interaction-logger-off');
        const onRadio = document.getElementById('settings-interaction-logger-on');
        if (offRadio) offRadio.checked = !enabled;
        if (onRadio) onRadio.checked = enabled;
    }

    #syncInteractionLoggerCheckboxFromToggle() {
        const onRadio = document.getElementById('settings-interaction-logger-on');
        if (!this.#elements.interactionLoggerCheckbox || !onRadio) return;
        this.#elements.interactionLoggerCheckbox.checked = !!onRadio.checked;
    }

    // =============================================================================
    // 4. EVENT LISTENERS
    // =============================================================================

    /**
     * Sets up event listeners for modal interactions
     * @private
     */
    #setupEventListeners() {
        // ESC key to close modal (settings or docs viewer)
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                // Check which modal is open
                if (this.#elements.docsViewerModal && this.#elements.docsViewerModal.style.display !== 'none') {
                    this.#closeDocsViewer();
                } else if (this.#elements.overlay && this.#elements.overlay.style.display !== 'none') {
                    this.#cancelSettings();
                }
            }
        };
        this.#registerListener(document, 'keydown', onKeyDown);

        // Click outside modal to close (settings modal)
        const onOverlayClick = (e) => {
            if (e.target === this.#elements.overlay) {
                this.#cancelSettings();
            }
        };
        this.#registerListener(this.#elements.overlay, 'click', onOverlayClick);

        // Prevent modal close when clicking inside modal
        // BUT allow select elements to function normally
        const onModalClick = (e) => {
            // Check if click is on or within a select element
            const isSelectClick = e.target.tagName === 'SELECT' ||
                                  e.target.closest('select') !== null;

            // Only stop propagation if NOT clicking a select element
            if (!isSelectClick) {
                e.stopPropagation();
            }
        };
        this.#registerListener(this.#elements.modal, 'click', onModalClick);

        // Abort in-flight network requests on close/hide (ONLYOFFICE Desktop hang guard)
        const onShutdown = (reason) => {
            try {
                this.#isShuttingDown = true;
                this.#abortInFlightRequests(reason || 'window-close');
            } catch (_) {}
        };
        this.#registerListener(window, 'beforeunload', () => onShutdown('beforeunload'));
        this.#registerListener(window, 'pagehide', () => onShutdown('pagehide'));
        this.#registerListener(window, 'unload', () => onShutdown('unload'));
        this.#registerListener(document, 'visibilitychange', () => {
            try {
                if (document.hidden) onShutdown('visibilitychange:hidden');
            } catch (_) {}
        });

        // ADR-034 Phase 4: Click outside docs viewer modal to close
        if (this.#elements.docsViewerModal) {
            const onDocsViewerClick = (e) => {
                if (e.target === this.#elements.docsViewerModal) {
                    this.#closeDocsViewer();
                }
            };
            this.#registerListener(this.#elements.docsViewerModal, 'click', onDocsViewerClick);
        }

        // TASK-060: Character counter for translation prompt
        if (this.#elements.translationPromptTextarea) {
            const onPromptInput = () => {
                this.#updateTranslationPromptCounter();
            };
            this.#registerListener(this.#elements.translationPromptTextarea, 'input', onPromptInput);
        }

        const loggerOffRadio = document.getElementById('settings-interaction-logger-off');
        const loggerOnRadio = document.getElementById('settings-interaction-logger-on');
        if (loggerOffRadio) {
            this.#registerListener(loggerOffRadio, 'change', () => this.#syncInteractionLoggerCheckboxFromToggle());
        }
        if (loggerOnRadio) {
            this.#registerListener(loggerOnRadio, 'change', () => this.#syncInteractionLoggerCheckboxFromToggle());
        }
        if (this.#elements.interactionLoggerCheckbox) {
            this.#registerListener(this.#elements.interactionLoggerCheckbox, 'change', () => this.#syncInteractionLoggerToggleFromCheckbox());
            this.#syncInteractionLoggerToggleFromCheckbox();
        }

        // ADR-023: Replace native selects with custom pickers (reliable across Linux/Wayland)
        const attachCustomPicker = (selectEl) => {
            if (!selectEl) return;
            // Avoid duplicate binding per SettingsManager instance (dispose-safe)
            try {
                if (this.#customPickerBoundSelects.has(selectEl)) return;
                this.#customPickerBoundSelects.add(selectEl);
            } catch (_) {}
            this.#registerListener(selectEl, 'mousedown', (e) => {
                try { e.preventDefault(); e.stopPropagation(); } catch (_) {}
                this.#openSelectPicker(selectEl, false);
            }, true);
            this.#registerListener(selectEl, 'keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
                    try { e.preventDefault(); e.stopPropagation(); } catch (_) {}
                    this.#openSelectPicker(selectEl, true);
                }
            });
        };

        // Editor Font select
        attachCustomPicker(this.#elements.editorFontSelect || document.getElementById('settings-editor-font'));
        // Log Level select
        attachCustomPicker(this.#elements.logLevelSelect || document.getElementById('settings-log-level'));
        // Console Output select
        attachCustomPicker(this.#elements.consoleOutputLevelSelect || document.getElementById('settings-console-output-level'));
        // OpenAI Model select (if present)
        attachCustomPicker(this.#elements.openaiModelSelect || document.getElementById('settings-openai-model'));
        // VBA Decoder Engine select (legacy specific hook retained)
        attachCustomPicker(this.#elements.vbaDecoderEngineSelect || document.getElementById('settings-vba-decoder-engine'));

        window.debug?.debug('SettingsManager', 'Event listeners configured');
    }

    // =============================================================================
    // 5. GLOBAL FUNCTION EXPORTS (Required for onclick handlers)
    // =============================================================================

    /**
     * Exports global window functions for onclick handlers
     * @private
     * @description CRITICAL: Required for inline onclick handlers to work.
     * Modal HTML uses onclick="window.functionName()" pattern to survive
     * potential DOM rebuilds.
     */
  #exportGlobalFunctions() {
        window.openSettings = () => this.#openSettings();
        window.saveSettings = () => this.#saveSettings();
        window.cancelSettings = () => this.#cancelSettings();
        window.resetSettings = () => this.#resetSettings();
        window.toggleApiKeyVisibility = () => this.#toggleApiKeyVisibility();
        window.testOpenAIConnection = () => this.#testOpenAIConnection();
        window.closeTestConnectionPopup = () => this.#closeTestConnectionPopup();
        // TASK-060: Custom translation prompt handlers
        window.resetTranslationPrompt = () => this.#resetTranslationPromptUI();
        window.loadDefaultSystemPrompt = () => this.#loadDefaultSystemPrompt();
        window.clearSystemPrompt = () => this.#clearSystemPrompt();
        // Tab switching handler
        window.switchSettingsTab = (tabName) => this.#switchTab(tabName);
        // ADR-034: Development Tools tab handlers
        window.runDevToolsTests = () => this.#runDevToolsTests();
        window.clearDevToolsResults = () => this.#clearDevToolsResults();
        window.toggleDevToolsResults = () => this.#toggleDevToolsResults();
        window.openDevToolsDocs = () => this.#openDevToolsDocs();
        window.runExamplesHealthCheckTests = () => this.#runExamplesHealthCheckTests();
        window.runExamplesHealthCheck = () => {
            try {
                const svc = window.ExamplesHealthCheckService;
                if (!svc || typeof svc.runBatch !== 'function') return;
                svc.runBatch({ timeoutMs: 8000, mode: 'audit' }).then(() => {
                    try { this.#refreshExamplesHealthHistoryUI(); } catch (_) {}
                }).catch(function () {});
            } catch (_) {}
        };
        window.openDevToolsExamplesReport = () => this.#openDevToolsExamplesReport();
        window.refreshExamplesHealthHistory = () => this.#refreshExamplesHealthHistoryUI();
        window.toggleDeveloperMode = () => this.#toggleDeveloperMode();
        // ADR-034 Phase 3: Documentation viewer handlers
        window.closeDocsViewer = () => this.#closeDocsViewer();
        window.loadDoc = (docPath) => this.#loadDoc(docPath);

        // Verify exports
        console.log('[Settings] Global functions exported:', {
            openSettings: typeof window.openSettings,
            saveSettings: typeof window.saveSettings,
            cancelSettings: typeof window.cancelSettings,
            resetSettings: typeof window.resetSettings,
            toggleApiKeyVisibility: typeof window.toggleApiKeyVisibility,
            testOpenAIConnection: typeof window.testOpenAIConnection,
            closeTestConnectionPopup: typeof window.closeTestConnectionPopup,
            resetTranslationPrompt: typeof window.resetTranslationPrompt,
            loadDefaultSystemPrompt: typeof window.loadDefaultSystemPrompt,
            clearSystemPrompt: typeof window.clearSystemPrompt,
            switchSettingsTab: typeof window.switchSettingsTab,
            // ADR-034: Development Tools exports
            runDevToolsTests: typeof window.runDevToolsTests,
            clearDevToolsResults: typeof window.clearDevToolsResults,
            toggleDevToolsResults: typeof window.toggleDevToolsResults,
            openDevToolsDocs: typeof window.openDevToolsDocs,
            runExamplesHealthCheckTests: typeof window.runExamplesHealthCheckTests,
            runExamplesHealthCheck: typeof window.runExamplesHealthCheck,
            openDevToolsExamplesReport: typeof window.openDevToolsExamplesReport,
            toggleDeveloperMode: typeof window.toggleDeveloperMode
        });

        window.debug?.debug('SettingsManager', 'Global functions exported');
    }

    #abortInFlightRequests(reason) {
        try {
            this.#inFlightAbortControllers.forEach((controller) => {
                try { controller.abort(reason || 'aborted'); } catch (_) {}
            });
            this.#inFlightAbortControllers.clear();
        } catch (_) {}
        try { this.#closeTestConnectionPopup(); } catch (_) {}
    }

    #trackAbortController(controller) {
        if (!controller) return () => {};
        try { this.#inFlightAbortControllers.add(controller); } catch (_) {}
        return () => {
            try { this.#inFlightAbortControllers.delete(controller); } catch (_) {}
        };
    }

    /**
     * Generic custom picker for settings selects.
     * @private
     * @param {HTMLSelectElement} selectEl
     * @param {boolean} byKeyboard
     */
    #openSelectPicker(selectEl, byKeyboard = false) {
        if (!selectEl || !(selectEl instanceof HTMLSelectElement)) return;
        // Use per-select id for multiple pickers
        const pickerId = `picker-${selectEl.id || 'generic-select'}`;
        const existing = document.getElementById(pickerId);
        if (existing) {
            try { existing.__cleanup?.() } catch (_) {}
            try { existing.remove(); } catch (_) {}
        }
        const modal = this.#elements.modal || document.getElementById('settings-modal');
        if (!modal) return;

        const rect = selectEl.getBoundingClientRect();
        const modalRect = modal.getBoundingClientRect();
        const picker = document.createElement('div');
        picker.id = pickerId;
        picker.className = 'settings-dropdown';
        picker.style.position = 'absolute';
        picker.style.left = `${Math.max(0, rect.left - modalRect.left)}px`;
        picker.style.top = `${Math.max(0, rect.bottom - modalRect.top + 4)}px`;
        picker.style.minWidth = `${Math.max(rect.width, 220)}px`;
        picker.style.maxHeight = '240px';
        picker.style.overflowY = 'auto';
        picker.style.background = 'var(--color-bg-primary, #1f1f1f)';
        picker.style.color = 'var(--color-text-primary, #d4d4d4)';
        picker.style.border = '1px solid var(--color-border-default, #3c3c3c)';
        picker.style.borderRadius = '6px';
        picker.style.boxShadow = '0 8px 24px rgba(0,0,0,0.4)';
        picker.style.zIndex = '3000';
        picker.style.padding = '4px';

        const list = document.createElement('div');
        list.setAttribute('role', 'listbox');
        list.style.display = 'flex';
        list.style.flexDirection = 'column';
        list.style.gap = '2px';
        picker.appendChild(list);

        const buildItem = (opt) => {
            const item = document.createElement('div');
            item.setAttribute('role', 'option');
            item.tabIndex = 0;
            item.textContent = opt.textContent || opt.value;
            item.dataset.value = opt.value;
            item.style.padding = '6px 10px';
            item.style.borderRadius = '4px';
            item.style.cursor = 'pointer';
            item.style.outline = 'none';
            const isActive = selectEl.value === opt.value;
            item.style.background = isActive ? 'var(--vscode-list-focusBackground,#094771)' : 'transparent';
            item.style.color = isActive ? 'var(--vscode-list-focusForeground,#ffffff)' : 'var(--vscode-foreground,#d4d4d4)';
            item.addEventListener('mouseenter', () => {
                item.style.background = 'var(--vscode-list-hoverBackground, rgba(255,255,255,0.08))';
            });
            item.addEventListener('mouseleave', () => {
                const active = (selectEl.value === opt.value);
                item.style.background = active ? 'var(--vscode-list-focusBackground,#094771)' : 'transparent';
                item.style.color = active ? 'var(--vscode-list-focusForeground,#ffffff)' : 'var(--vscode-foreground,#d4d4d4)';
            });
            const commit = () => {
                try {
                    selectEl.value = opt.value;
                    const ev = new Event('change', { bubbles: true });
                    selectEl.dispatchEvent(ev);
                } catch (_) {}
                try { picker.__cleanup?.() } catch (_) {}
                try { picker.remove() } catch (_) {}
            };
            item.addEventListener('click', commit);
            item.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); });
            return item;
        };

        Array.from(selectEl.options || []).forEach(opt => list.appendChild(buildItem(opt)));
        modal.appendChild(picker);

        const onOutside = (e) => { if (!picker.contains(e.target)) { try { picker.__cleanup?.() } catch (_) {} try { picker.remove() } catch (_) {} } };
        const onKey = (e) => { if (e.key === 'Escape') { try { picker.__cleanup?.() } catch (_) {} try { picker.remove() } catch (_) {} } };
        picker.__cleanup = () => {
            window.removeEventListener('mousedown', onOutside, true);
            window.removeEventListener('keydown', onKey, true);
        };
        window.addEventListener('mousedown', onOutside, true);
        window.addEventListener('keydown', onKey, true);

        if (byKeyboard) {
            const active = list.querySelector('[role="option"]');
            try { active && active.focus && active.focus(); } catch (_) {}
        }
    }

    #clearGlobalFunctions() {
        if (typeof window === 'undefined') return;
        const globals = [
            'openSettings',
            'saveSettings',
            'cancelSettings',
            'resetSettings',
            'toggleApiKeyVisibility',
            'testOpenAIConnection',
            'closeTestConnectionPopup',
            'resetTranslationPrompt',
            'loadDefaultSystemPrompt',
            'clearSystemPrompt',
            'switchSettingsTab',
            'runDevToolsTests',
            'clearDevToolsResults',
            'toggleDevToolsResults',
            'openDevToolsDocs',
            'toggleDeveloperMode',
            'closeDocsViewer',
            'loadDoc'
        ];
        globals.forEach((key) => {
            if (Object.prototype.hasOwnProperty.call(window, key)) {
                try {
                    delete window[key];
                } catch (_) {
                    try { window[key] = undefined; } catch (_) {}
                }
            }
        });
    }

    // =============================================================================
    // 6. TAB MANAGEMENT
    // =============================================================================

    /**
     * Switches between settings tabs
     * @private
     * @param {string} tabName - Name of tab to switch to ('general', 'editor', 'ai')
     */
    #switchTab(tabName) {
        try {
            // Update tab buttons
            const tabButtons = document.querySelectorAll('.settings-tab-button');
            tabButtons.forEach(button => {
                if (button.dataset.tab === tabName) {
                    button.classList.add('active');
                } else {
                    button.classList.remove('active');
                }
            });

            // Update tab content
            const tabContents = document.querySelectorAll('.settings-tab-content');
            tabContents.forEach(content => {
                if (content.id === `settings-tab-${tabName}`) {
                    content.classList.add('active');
                } else {
                    content.classList.remove('active');
                }
            });

            window.debug?.debug('SettingsManager', 'Switched to tab:', tabName);
            // Lazy refresh dynamic tabs
            if (tabName === 'debug') { try { this.#refreshDebugFlags() } catch (_) {} }
        } catch (error) {
            console.error('[Settings] Failed to switch tab:', error);
        }
    }

    // =============================================================================
    // 7. SETTINGS OPERATIONS
    // =============================================================================

    /**
     * Loads settings snapshot
     * @private
     * @returns {Object} Settings object
     */
    #loadSettings() {
        if (this.#settingsStore && typeof this.#settingsStore.getState === 'function') {
            try {
                const snapshot = this.#settingsStore.getState();
                if (snapshot) {
                    snapshot.modules = this.#sanitizeModules(snapshot.modules);
                }
                console.log('[Settings] Loaded from SettingsStore:', snapshot);
                return snapshot;
            } catch (error) {
                console.warn('[Settings] Failed to read SettingsStore, falling back to defaults:', error);
            }
        }
        const defaults = this.#getDefaultSettings();
        console.log('[Settings] Using default settings:', defaults);
        return defaults;
    }

    /**
     * Persist settings via store (with legacy fallback)
     * @private
     * @param {Object} settings - Settings object to save
     */
    #persistSettings(settings) {
        const sanitized = {
            ...settings,
            modules: this.#sanitizeModules(settings?.modules)
        };
        if (this.#settingsStore) {
            try {
                // Prefer non-destructive update when available to avoid wiping nested arrays (e.g., aiConnections)
                if (typeof this.#settingsStore.update === 'function') {
                    this.#settingsStore.update(sanitized);
                } else if (typeof this.#settingsStore.setState === 'function') {
                    // Fallback: setState — merge with current snapshot to preserve unknown fields
                    const current = (typeof this.#settingsStore.getState === 'function') ? (this.#settingsStore.getState() || {}) : {};
                    const merged = { ...current, ...sanitized };
                    // Explicitly preserve aiConnections/aiAgentSets if not present in the form payload
                    if (!Object.prototype.hasOwnProperty.call(sanitized, 'aiConnections') && Array.isArray(current.aiConnections)) {
                        merged.aiConnections = current.aiConnections;
                    }
                    if (!Object.prototype.hasOwnProperty.call(sanitized, 'aiAgentSets') && current.aiAgentSets) {
                        merged.aiAgentSets = current.aiAgentSets;
                    }
                    if (!Object.prototype.hasOwnProperty.call(sanitized, 'loggingCategories') && current.loggingCategories) {
                        merged.loggingCategories = current.loggingCategories;
                    }
                    this.#settingsStore.setState(merged);
                } else {
                    throw new Error('SettingsStore supports neither update() nor setState()');
                }
                window.debug?.info('SettingsManager', 'Settings saved via SettingsStore');
                return;
            } catch (error) {
                console.error('Failed to save settings via SettingsStore:', error);
                throw error;
            }
        }

        throw new Error('SettingsStore is not available; cannot persist settings');
    }

    #sanitizeModules(modules) {
        const source = modules && typeof modules === 'object' ? modules : {};
        return {
            examples: !!source.examples,
            'external-scripts': !!source['external-scripts'],
            logs: source.logs !== undefined ? !!source.logs : true,
            ai: !!source.ai
        };
    }

    /**
     * Ensures Test Connection button exists in the DOM
     * TASK-057: Dynamically adds button if missing (for backwards compatibility)
     * @private
     */
    #ensureTestConnectionButton() {
        // Find the OpenAI API key input field
        const apiKeyInput = document.getElementById('settings-openai-api-key');
        if (!apiKeyInput) return;

        // Find the button container (parent div with Show/Hide button)
        const buttonContainer = apiKeyInput.nextElementSibling;
        if (!buttonContainer || buttonContainer.tagName !== 'DIV') return;

        // Check if Test Connection button already exists
        const buttons = buttonContainer.querySelectorAll('button');
        for (const button of buttons) {
            if (button.textContent.includes('Test Connection')) {
                // Button already exists
                return;
            }
        }

        // Button doesn't exist - add it dynamically
        const testButton = document.createElement('button');
        testButton.className = 'settings-btn settings-btn-secondary';
        testButton.onclick = () => window.testOpenAIConnection();
        testButton.style.flex = '0 0 auto';
        testButton.textContent = '🔌 Test Connection';

        buttonContainer.appendChild(testButton);
        window.debug?.info('SettingsManager', 'Test Connection button added dynamically');
    }

    /**
     * Opens settings modal dialog
     * @private
     */
    #openSettings() {
        // Reload settings snapshot to ensure we have latest values
        this.#currentSettings = this.#loadSettings();
        console.log('[Settings] Opening dialog with current settings:', this.#currentSettings);

        // TASK-057: Ensure Test Connection button exists (for backwards compatibility)
        this.#ensureTestConnectionButton();

        // ADR-034: Toggle Development Tools tab visibility based on developer mode
        this.#updateDeveloperModeVisibility();

        // Load current settings into form
        this.#populateForm(this.#currentSettings);

        // Render dynamic sections on open
        try { this.#refreshDebugFlags() } catch (_) {}

        // Show modal
        this.#elements.overlay.style.display = 'flex';

        // Focus a sensible first input for accessibility
        const focusTarget = this.#elements.editorFontSelect || this.#elements.openaiApiKeyInput || this.#elements.saveButton;
        try { focusTarget && focusTarget.focus && focusTarget.focus(); } catch(_) {}

        window.debug?.info('SettingsManager', 'Settings dialog opened');
    }

    /**
     * Populates form with settings values
     * @private
     * @param {Object} settings - Settings to populate
     */
    #populateForm(settings) {
        console.log('[Settings] Populating form with:', settings);

        // Ensure AI model select has options populated
        this.#populateOpenAIModelOptions();

        if (this.#elements.showExamplesCheckbox) this.#elements.showExamplesCheckbox.checked = settings.showExamples;
        // REMOVED: Window size population (TASK-048 AUTO-SAVE - no manual controls)
        this.#elements.editorFontSelect.value = settings.editorFontFamily;
        this.#elements.editorFontSizeInput.value = settings.editorFontSize;
        if (this.#elements.logLevelSelect) this.#elements.logLevelSelect.value = settings.loggingLevel || 'INFO';
        if (this.#elements.consoleOutputLevelSelect) this.#elements.consoleOutputLevelSelect.value = settings.consoleOutputLevel || 'WARN';
        if (this.#elements.logCheckpointSizeInput) {
            this.#elements.logCheckpointSizeInput.value = Number.isFinite(settings.logCheckpointSize)
                ? settings.logCheckpointSize
                : 20;
        }
        if (this.#elements.interactionLoggerCheckbox) {
            this.#elements.interactionLoggerCheckbox.checked = !!settings.interactionLoggerEnabled;
            this.#syncInteractionLoggerToggleFromCheckbox();
        }

        // Theme dropdown (optional; General tab removed)
        if (this.#elements.themeSelect) {
            console.log('[Settings] Setting theme dropdown to:', settings.theme);
            console.log('[Settings] Theme dropdown element:', this.#elements.themeSelect);

            const availableOptions = Array.from(this.#elements.themeSelect.options).map(o => o.value);
            console.log('[Settings] Available theme options:', availableOptions);

            // Try direct assignment first
            this.#elements.themeSelect.value = settings.theme;

            // Verify the assignment worked
            if (this.#elements.themeSelect.value !== settings.theme) {
                console.warn('[Settings] Direct value assignment failed, trying option selection method');

                // Fallback: Find and select the option manually
                const targetOption = Array.from(this.#elements.themeSelect.options).find(
                    opt => opt.value === settings.theme
                );

                if (targetOption) {
                    targetOption.selected = true;
                    console.log('[Settings] Theme option manually selected:', settings.theme);
                } else {
                    console.error('[Settings] Theme value not found in options:', settings.theme);
                    console.error('[Settings] Falling back to default theme');
                    const defaults = this.#getDefaultSettings();
                    this.#elements.themeSelect.value = defaults.theme;
                }
            }

            console.log('[Settings] Theme dropdown final value:', this.#elements.themeSelect.value);
        }
        // Modules toggles
        try {
            const defaults = this.#getDefaultSettings();
            const mods = this.#sanitizeModules((settings && settings.modules) || defaults.modules);
            if (this.#elements.modExamples) this.#elements.modExamples.checked = !!mods.examples;
            if (this.#elements.modExternal) this.#elements.modExternal.checked = !!mods['external-scripts'];
            if (this.#elements.modLogs) this.#elements.modLogs.checked = mods.logs !== false;
            if (this.#elements.modAI) this.#elements.modAI.checked = !!mods.ai;
        } catch(_) {}

        // VBA Decoder Engine
        if (this.#elements.vbaDecoderEngineSelect) {
            const engine = settings.vbaDecoderEngine || 'wasm';
            this.#elements.vbaDecoderEngineSelect.value = engine;
        }

        // TASK-060: Load custom translation prompt OR default VBA conversion prompt
        if (this.#elements.translationPromptTextarea) {
            if (settings.translationPrompt) {
                // User has custom prompt - load it
                this.#elements.translationPromptTextarea.value = settings.translationPrompt;
            } else if (window.AIInstructionManager) {
                // No custom prompt - load default VBA conversion template for preview/editing
                const defaultTemplate = window.AIInstructionManager.getRawTemplate('vba-conversion');
                if (defaultTemplate) {
                    this.#elements.translationPromptTextarea.value = defaultTemplate;
                    console.log('[Settings] Auto-loaded default VBA→JS prompt for editing');
                }
            }
            this.#updateTranslationPromptCounter();
        }

        // Load OpenAI API key from AIStorage
        this.#loadOpenAIKey();

        // Set OpenAI model from AIConfiguration if available
        try {
            if (this.#elements.openaiModelSelect && window.AIConfiguration) {
                const currentModel = window.AIConfiguration.getDefaultModel('openai');
                if (currentModel) {
                    this.#elements.openaiModelSelect.value = currentModel;
                }
            }
        } catch (e) {
            console.warn('[Settings] Unable to set OpenAI model selection:', e);
        }

        // Set AI API options from AIConfiguration
        try {
            if (window.AIConfiguration) {
                if (this.#elements.useResponsesCheckbox) {
                    this.#elements.useResponsesCheckbox.checked = window.AIConfiguration.getUseResponsesAPI();
                }
                if (this.#elements.enableStreamingCheckbox) {
                    this.#elements.enableStreamingCheckbox.checked = window.AIConfiguration.getEnableStreaming();
                }
                if (this.#elements.responsesDesktopCheckbox) {
                    const strategy = window.AIConfiguration.getResponsesDesktopStrategy();
                    this.#elements.responsesDesktopCheckbox.checked = (strategy === 'nonstream');
                }
                if (this.#elements.enableToolsCheckbox) {
                    this.#elements.enableToolsCheckbox.checked = window.AIConfiguration.getEnableTools();
                }
            }
        } catch (e) {
            console.warn('[Settings] Unable to set AI API options:', e);
        }

        // Verify form was populated correctly
        console.log('[Settings] Form populated. Verifying values:', {
            showExamples: this.#elements.showExamplesCheckbox ? this.#elements.showExamplesCheckbox.checked : '(n/a)',
            // REMOVED: Window size verification (TASK-048 AUTO-SAVE - no manual controls)
            editorFont: this.#elements.editorFontSelect.value,
            editorFontSize: this.#elements.editorFontSizeInput.value,
            loggingLevel: this.#elements.logLevelSelect ? this.#elements.logLevelSelect.value : '(n/a)',
            logCheckpointSize: this.#elements.logCheckpointSizeInput ? this.#elements.logCheckpointSizeInput.value : '(n/a)',
            theme: this.#elements.themeSelect ? this.#elements.themeSelect.value : '(n/a)',
            openaiModel: this.#elements.openaiModelSelect ? this.#elements.openaiModelSelect.value : '(none)'
        });

        // Keep dynamic sections in sync when form populates
        try { this.#refreshDebugFlags() } catch (_) {}
    }

    /**
     * Renders Debug plugin feature flags list and wires handlers
     * @private
     */
    #refreshDebugFlags() {
        const root = this.#elements.debugFlagsRoot
        if (!root) return
        const ff = window.featureFlagService
        if (!ff) { root.innerHTML = '<div style="color:#f14c4c;">Feature flags unavailable</div>'; return }
        const flags = (typeof ff.getAllFlags === 'function') ? ff.getAllFlags() : []
        const pluginFlags = Array.isArray(flags) ? flags.filter(f => f?.metadata?.plugin === true) : []
        if (!pluginFlags.length) {
            root.innerHTML = '<div style="color:var(--text-secondary,#888);">No debug plugins registered yet.</div>'
            return
        }
        const rows = pluginFlags.map(f => {
            const checked = !!ff.isEnabled(f.name)
            return `
              <label style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--vscode-editorWidget-border,#3c3c3c);">
                <input type="checkbox" data-flag-name="${f.name}" ${checked ? 'checked' : ''} />
                <span style="flex:1;">${f.name}</span>
                <span style="color:var(--text-secondary,#888);font-size:12px;">${f.description || ''}</span>
              </label>`
        }).join('')
        root.innerHTML = rows

        if (!this.#_debugHandlersBound) {
            this.#_debugHandlersBound = true
            this.#registerListener(root, 'change', (ev) => {
                const name = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-flag-name')
                if (!name) return
                try { ff.setEnabled(name, !!ev.target.checked) } catch (e) { console.warn('[Settings][Debug] setEnabled failed:', e) }
            })
            const enableAllBtn = document.getElementById('debug-enable-all')
            const disableAllBtn = document.getElementById('debug-disable-all')
            this.#registerListener(enableAllBtn, 'click', () => {
                const list = (typeof ff.getAllFlags === 'function') ? ff.getAllFlags() : []
                list.filter(f => f?.metadata?.plugin === true).forEach(f => { try { ff.setEnabled(f.name, true) } catch (_) {} })
                this.#refreshDebugFlags()
            })
            this.#registerListener(disableAllBtn, 'click', () => {
                const list = (typeof ff.getAllFlags === 'function') ? ff.getAllFlags() : []
                list.filter(f => f?.metadata?.plugin === true).forEach(f => { try { ff.setEnabled(f.name, false) } catch (_) {} })
                this.#refreshDebugFlags()
            })
        }
    }

    /**
     * Reads settings from form inputs
     * @private
     * @returns {Object} Settings object
     */
    #readFormValues() {
        // TASK-060: Read translation prompt, trim whitespace, undefined if empty
        const translationPromptValue = this.#elements.translationPromptTextarea?.value?.trim();
        return {
            showExamples: this.#elements.showExamplesCheckbox ? this.#elements.showExamplesCheckbox.checked : this.#currentSettings.showExamples,
            consoleCapture: this.#currentSettings.consoleCapture,
            // REMOVED: Window size reading (TASK-048 AUTO-SAVE - preserved in storage, not in form)
            windowWidth: this.#currentSettings.windowWidth, // Keep existing value from storage
            windowHeight: this.#currentSettings.windowHeight, // Keep existing value from storage
            editorFontFamily: this.#elements.editorFontSelect.value,
            editorFontSize: parseInt(this.#elements.editorFontSizeInput.value, 10),
            theme: this.#elements.themeSelect ? this.#elements.themeSelect.value : this.#currentSettings.theme,
            vbaDecoderEngine: this.#elements.vbaDecoderEngineSelect ? this.#elements.vbaDecoderEngineSelect.value : (this.#currentSettings.vbaDecoderEngine || 'wasm'),
            translationPrompt: translationPromptValue || undefined, // TASK-060: undefined = use default
            loggingLevel: this.#elements.logLevelSelect ? this.#elements.logLevelSelect.value : (this.#currentSettings.loggingLevel || 'INFO'),
            consoleOutputLevel: this.#elements.consoleOutputLevelSelect
                ? this.#elements.consoleOutputLevelSelect.value
                : (this.#currentSettings.consoleOutputLevel || 'WARN'),
            logCheckpointSize: this.#parseCheckpointSize(),
            interactionLoggerEnabled: this.#elements.interactionLoggerCheckbox
                ? !!this.#elements.interactionLoggerCheckbox.checked
                : !!this.#currentSettings.interactionLoggerEnabled,
            modules: this.#sanitizeModules({
                examples: this.#elements.modExamples ? this.#elements.modExamples.checked : (this.#currentSettings.modules?.examples ?? true),
                'external-scripts': this.#elements.modExternal ? this.#elements.modExternal.checked : (this.#currentSettings.modules?.['external-scripts'] ?? true),
                logs: this.#elements.modLogs ? this.#elements.modLogs.checked : (this.#currentSettings.modules?.logs ?? true),
                ai: this.#elements.modAI ? this.#elements.modAI.checked : (this.#currentSettings.modules?.ai ?? true)
            })
        };
    }

    #parseCheckpointSize() {
        const input = this.#elements.logCheckpointSizeInput;
        const fallback = typeof this.#currentSettings.logCheckpointSize === 'number'
            ? this.#currentSettings.logCheckpointSize
            : 20;
        if (!input) return fallback;
        const value = parseInt(input.value, 10);
        if (!Number.isFinite(value)) return fallback;
        if (value < 1) return 1;
        if (value > 500) return 500;
        return value;
    }

    #parseIntBounded(input, fallback, minValue, maxValue) {
        const fallbackValue = Number.isFinite(fallback) ? fallback : minValue;
        if (!input) return fallbackValue;
        const value = parseInt(input.value, 10);
        if (!Number.isFinite(value)) return fallbackValue;
        if (value < minValue) return minValue;
        if (value > maxValue) return maxValue;
        return value;
    }

    /**
     * Validates settings values
     * @private
     * @param {Object} settings - Settings to validate
     * @returns {boolean} True if valid
     * @throws {Error} Validation error with message
     */
    #validateSettings(settings) {
        // REMOVED: Window size validation from form (TASK-048 AUTO-SAVE)
        // Window size validation is now in saveWindowSize() method for auto-save
        if (settings.editorFontSize < 10 || settings.editorFontSize > 24) {
            throw new Error('Editor font size must be between 10 and 24 points');
        }
        // Validate logging level
        const allowed = ['OFF','FATAL','ERROR','WARN','INFO','DEBUG','TRACE'];
        if (settings.loggingLevel && !allowed.includes(String(settings.loggingLevel).toUpperCase())) {
            throw new Error('Invalid logging level');
        }
        const allowedConsole = ['OFF','FATAL','ERROR','WARN','INFO','DEBUG','TRACE','ALL'];
        if (settings.consoleOutputLevel && !allowedConsole.includes(String(settings.consoleOutputLevel).toUpperCase())) {
            throw new Error('Invalid console output level');
        }
        if (settings.logCheckpointSize < 1 || settings.logCheckpointSize > 500) {
            throw new Error('Checkpoint lines must be between 1 and 500');
        }
        // TASK-060: Validate custom translation prompt
        if (settings.translationPrompt) {
            const MAX_PROMPT_LENGTH = 10000;
            if (settings.translationPrompt.length > MAX_PROMPT_LENGTH) {
                throw new Error(`Custom translation prompt must be ${MAX_PROMPT_LENGTH} characters or less (currently ${settings.translationPrompt.length} characters)`);
            }
        }
        return true;
    }

    /**
     * Saves settings from form and applies them
     * @private
     * @async
     */
    async #saveSettings() {
        console.log('[Settings] Save button clicked');
        try {
            // Read form values
            const newSettings = this.#readFormValues();
            console.log('[Settings] Form values read:', newSettings);

            // Validate settings
            this.#validateSettings(newSettings);
            console.log('[Settings] Validation passed');

            // Save to storage
            this.#persistSettings(newSettings);
            console.log('[Settings] Settings persisted');

            // Save OpenAI API key
            this.#saveOpenAIKey();
            console.log('[Settings] OpenAI API key saved');

            // Save OpenAI default model via AIConfiguration
            try {
                const modelSelect = this.#elements.openaiModelSelect;
                if (modelSelect && window.AIConfiguration) {
                    const selectedModel = modelSelect.value;
                    if (selectedModel) {
                        window.AIConfiguration.setDefaultModel('openai', selectedModel, true);
                        console.log('[Settings] OpenAI default model set to:', selectedModel);
                    }
                }
            } catch (e) {
                console.warn('[Settings] Failed to save OpenAI default model:', e);
            }

            // Save AI API options to AIConfiguration
            try {
                if (window.AIConfiguration) {
                    const useResponses = !!this.#elements.useResponsesCheckbox?.checked;
                    const enableStreaming = !!this.#elements.enableStreamingCheckbox?.checked;
                    const desktopNonstream = !!this.#elements.responsesDesktopCheckbox?.checked;
                    const enableTools = !!this.#elements.enableToolsCheckbox?.checked;
                    window.AIConfiguration.update({
                        useResponsesAPI: useResponses,
                        enableStreaming: enableStreaming,
                        responsesDesktopStrategy: desktopNonstream ? 'nonstream' : 'fallback',
                        enableTools: enableTools
                    }, true);
                    console.log('[Settings] AI API options updated', { useResponses, enableStreaming, desktopNonstream });
                }
            } catch (e) {
                console.warn('[Settings] Failed to update AI API options:', e);
            }

            // Update current settings
            this.#currentSettings = newSettings;

            // Apply settings to plugin
            console.log('[Settings] Applying settings to plugin...');
            await this.#applySettings(false);
            console.log('[Settings] Settings applied successfully');

            try {
                const snapshot = {
                    width: window.innerWidth,
                    height: window.innerHeight,
                    developerMode: localStorage.getItem('developerMode') === 'true'
                };
                window.debug?.info('SettingsManager', 'Settings applied snapshot', snapshot);
                if (!window.__SettingsDebug) window.__SettingsDebug = { saves: [] };
                window.__SettingsDebug.saves.push({
                    ts: Date.now(),
                    window: { width: snapshot.width, height: snapshot.height },
                    developerMode: snapshot.developerMode
                });
                if (window.__SettingsDebug.saves.length > 50) window.__SettingsDebug.saves.shift();
            } catch (_) {}

            // Close modal
            this.#elements.overlay.style.display = 'none';
            console.log('[Settings] Modal closed');

            window.debug?.info('SettingsManager', 'Settings saved and applied');

            // Success notification
            console.log('[Settings] ✓ Settings saved and applied successfully!');
        } catch (error) {
            console.error('[Settings] Failed to save settings:', error);
            console.error('[Settings] Error stack:', error.stack);
            alert(`Settings Error: ${error.message}`);
        }
    }

    /**
     * Populates the OpenAI model select with available models
     * @private
     */
    #populateOpenAIModelOptions() {
        try {
            const select = this.#elements.openaiModelSelect || document.getElementById('settings-openai-model');
            if (!select) return;

            // Build available models list from provider if available
            let models = [];
            if (window.OpenAIProvider) {
                const provider = new window.OpenAIProvider();
                models = provider.getAvailableModels(); // [{id,name,maxTokens}]
            } else {
                // Fallback list
                models = [
                    { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
                    { id: 'gpt-4o', name: 'GPT-4o' },
                    { id: 'gpt-4-turbo', name: 'GPT-4 Turbo' },
                    { id: 'gpt-4', name: 'GPT-4' },
                    { id: 'gpt-3.5-turbo', name: 'GPT-3.5 Turbo' }
                ];
            }

            // Render options (with alias entries)
            const items = [...models];
            // Add user-requested aliases for discoverability
            const hasCodexLatest = items.some(m => m.id === 'codex-mini-latest');
            if (hasCodexLatest && !items.some(m => m.id === 'codex-mini')) {
                items.push({ id: 'codex-mini', name: 'Codex Mini' });
            }
            const hasGpt5Codex = items.some(m => m.id === 'gpt-5-codex');
            if (hasGpt5Codex && !items.some(m => m.id === 'gpt5-5-codex')) {
                items.push({ id: 'gpt5-5-codex', name: 'GPT-5 Codex (alias)' });
            }

            const optionsHtml = items.map(m => {
                const label = m.name ? `${m.name} (${m.id})` : m.id;
                return `<option value="${m.id}">${label}</option>`;
            }).join('');
            select.innerHTML = optionsHtml;

            // Set current default
            let current = '';
            if (window.AIConfiguration) {
                current = window.AIConfiguration.getDefaultModel('openai');
            }
            if (!current && window.OpenAIProvider) {
                const provider = new window.OpenAIProvider();
                current = provider.getDefaultModel();
            }
            if (current) {
                // If exact match not found, try canonical via model normalizer
                const hasExact = Array.from(select.options).some(o => o.value === current);
                if (hasExact) {
                    select.value = current;
                } else if (window.AIModelNormalizer) {
                    try {
                        const normalized = window.AIModelNormalizer.normalize(current, 'openai');
                        const canonical = normalized && normalized.canonical;
                        if (canonical && Array.from(select.options).some(o => o.value === canonical)) {
                            select.value = canonical;
                        }
                    } catch (e) {
                        // ignore
                    }
                }
            }
        } catch (e) {
            console.warn('[Settings] Failed to populate OpenAI model options:', e);
        }
    }

    /**
     * Cancels settings changes and closes dialog
     * @private
     */
    #cancelSettings() {
        try {
            this.#isShuttingDown = true;
            this.#abortInFlightRequests('settings-cancel');
        } catch (_) {}
        // Close modal without saving
        this.#elements.overlay.style.display = 'none';

        window.debug?.info('SettingsManager', 'Settings dialog cancelled');
    }

    /**
     * Resets settings to defaults
     * @private
     */
    #resetSettings() {
        // Populate form with defaults
        this.#populateForm(this.#getDefaultSettings());

        window.debug?.info('SettingsManager', 'Settings reset to defaults');
    }

    // =============================================================================
    // 8. SETTINGS APPLICATION
    // =============================================================================

    /**
     * Applies current settings to plugin state and UI
     * @private
     * @async
     */
    async #applySettings(applyWindowSize = true) {
        try {
            const settings = this.#currentSettings;
            console.log('[Settings] Applying settings:', settings);

            // Apply window size (optional)
            if (applyWindowSize) {
                console.log('[Settings] Applying window size...');
                await this.#applyWindowSize(settings.windowWidth, settings.windowHeight);
                console.log('[Settings] Window size applied');
            } else {
                console.log('[Settings] Skipping window size apply on init');
            }

            // Apply editor font
            console.log('[Settings] Applying editor font...');
            this.#applyEditorFont(settings.editorFontFamily, settings.editorFontSize);
            console.log('[Settings] Editor font applied');

            // Apply theme
            console.log('[Settings] Applying theme...');
            this.#applyTheme(settings.theme);
            console.log('[Settings] Theme applied');

            // Apply examples visibility
            console.log('[Settings] Applying examples visibility...');
            this.#applyExamplesVisibility(settings.showExamples);
            console.log('[Settings] Examples visibility applied');

            // Apply logging level
            console.log('[Settings] Applying logging level...');
            this.#applyLoggingLevel(settings.loggingLevel || 'INFO');
            this.#applyConsoleOutputLevel(settings.consoleOutputLevel || 'WARN');
            // Apply VBA decoder engine to runtime global (worker host will read SettingsStore)
            try {
                window.__VBA_DECODER_ENGINE = settings.vbaDecoderEngine || 'hybrid';
                console.log('[Settings] VBA decoder engine set to:', window.__VBA_DECODER_ENGINE);
            } catch (_) {}
            // Apply modules to registry (icons will update via event)
            try {
                const defaults = this.#getDefaultSettings();
                const modules = this.#sanitizeModules(settings.modules || defaults.modules);
                window.ModuleRegistry?.applySettings?.(modules);
            } catch(_) {}
            try {
                window.InteractionLoggerBootstrap?.applyFromSettings?.();
            } catch (_) {}
            console.log('[Settings] Logging level applied');

            window.debug?.info('SettingsManager', 'Settings applied successfully', settings);
        } catch (error) {
            console.error('[Settings] Failed to apply settings:', error);
            console.error('[Settings] Error details:', error.stack);
            throw error;
        }
    }

    /**
     * Applies logging level to log4js and DebugLogger
     * @private
     * @param {string} level - Level name (OFF,FATAL,ERROR,WARN,INFO,DEBUG,TRACE)
     */
    #applyLoggingLevel(level) {
        try {
            if (window.LogService && typeof window.LogService.setLevel === 'function') {
                window.LogService.setLevel(level);
            } else if (window.log4js && typeof window.log4js.setGlobalLevel === 'function') {
                window.log4js.setGlobalLevel(level);
            }
            // Also sync DebugLogger directly if present
            if (window.debug && typeof window.debug.setMode === 'function') {
                const map = { OFF: 0, FATAL: 0, ERROR: 0, WARN: 1, INFO: 2, DEBUG: 3, TRACE: 4 };
                const num = map[String(level).toUpperCase()] ?? 2;
                window.debug.setMode(true, num);
            }
        } catch (e) {
            console.warn('[Settings] Failed to apply logging level:', e);
        }
    }

    /**
     * Controls what the log4js console appender prints into DevTools.
     * @private
     * @param {string} level - OFF|FATAL|ERROR|WARN|INFO|DEBUG|TRACE|ALL
     */
    #applyConsoleOutputLevel(level) {
        try {
            const normalized = String(level || '').toUpperCase();
            const allowed = ['OFF', 'FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE', 'ALL'];
            if (!allowed.includes(normalized)) return;
            window.__MacrosConsoleOutputLevel = normalized;
        } catch (e) {
            console.warn('[Settings] Failed to apply console output level:', e);
        }
    }

    /**
     * Applies window size via OnlyOffice API
     * @private
     * @async
     * @param {number} width - Window width
     * @param {number} height - Window height
     */
    async #applyWindowSize(width, height) {
        try {
            // Feature detection - check if resizeWindow API exists in this OnlyOffice version
            if (typeof window.Asc?.plugin?.resizeWindow === 'function') {
                await this.#apiManager.resizeWindow(width, height, width, height, 0, 0);
                window.debug?.debug('SettingsManager', 'Window size applied:', { width, height });
            } else {
                // Graceful degradation - API not available in this version
                console.warn('[Settings] resizeWindow API not available in this OnlyOffice version - window size not applied');
            }
        } catch (error) {
            // Log error but don't block settings initialization
            console.warn('[Settings] Failed to apply window size:', error.message || error);
        }
    }

    /**
     * Applies editor font settings to Monaco Editor
     * @private
     * @param {string} fontFamily - Font family name
     * @param {number} fontSize - Font size in points
     */
    #applyEditorFont(fontFamily, fontSize) {
        console.log('[Settings] Attempting to apply editor font:', fontFamily, fontSize);

        if (window.monacoEditorManager && window.monacoEditorManager.getEditor) {
            const editor = window.monacoEditorManager.getEditor();
            console.log('[Settings] Editor instance:', editor ? 'exists' : 'null');

            if (editor) {
                console.log('[Settings] Calling editor.updateOptions...');
                const opts = {
                    fontFamily: fontFamily,
                    fontSize: fontSize
                };
                editor.updateOptions(opts);
                // Also apply to split right editor if present
                try {
                    const right = (typeof window.getSplitRightEditor === 'function') ? window.getSplitRightEditor() : null;
                    if (right && right.updateOptions) {
                        right.updateOptions(opts);
                    }
                } catch (_) {}
                console.log('[Settings] ✓ Editor font applied successfully');
                window.debug?.debug('SettingsManager', 'Editor font applied:', { fontFamily, fontSize });
            } else {
                console.warn('[Settings] Editor instance not available yet - font will be applied on next open');
            }
        } else {
            console.warn('[Settings] monacoEditorManager not available - font will be applied on next open');
        }
    }

    /**
     * Applies theme setting
     * @private
     * @param {string} theme - Theme value ('auto', 'light', 'dark')
     */
    #applyTheme(theme) {
        console.log('[Settings] Applying theme:', theme);

        try {
            const body = document.body;

            switch (theme) {
                case 'light':
                    body.classList.remove('theme-type-dark');
                    body.classList.add('theme-type-light');
                    console.log('[Settings] ✓ Light theme applied (forced)');
                    break;

                case 'dark':
                default:
                    body.classList.remove('theme-type-light');
                    body.classList.add('theme-type-dark');
                    console.log('[Settings] ✓ Dark theme enforced');
                    break;
            }

            // Change Monaco editor theme AND refresh layout
            if (window.monacoEditorManager && window.monacoEditorManager.getEditor) {
                const editor = window.monacoEditorManager.getEditor();
                if (editor) {
                    // Set Monaco's internal theme
                    const monacoTheme = (theme === 'dark' || (theme === 'auto' && body.classList.contains('theme-type-dark')))
                        ? 'vs-dark'
                        : 'vs';

                    if (typeof monaco !== 'undefined' && monaco.editor) {
                        monaco.editor.setTheme(monacoTheme);
                        console.log('[Settings] ✓ Monaco editor theme set to:', monacoTheme);
                    }

                    // Refresh layout
                    if (editor.layout) {
                        setTimeout(() => editor.layout(), 100);
                        console.log('[Settings] ✓ Monaco editor layout refreshed');
                    }
                }
            }

            window.debug?.debug('SettingsManager', 'Theme applied:', theme);
        } catch (error) {
            console.error('[Settings] Failed to apply theme:', error);
        }
    }

    /**
     * Applies examples visibility setting
     * @private
     * @param {boolean} showExamples - Whether to show examples
     */
    #applyExamplesVisibility(showExamples) {
        console.log('[Settings] Applying examples visibility:', showExamples);

        // Find examples section in tree
        const examplesSection = document.getElementById('examples-tree-node');
        console.log('[Settings] Examples section element:', examplesSection ? 'exists' : 'not found');

        const menuContent = document.getElementById('menu_content');
        const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';
        const controller = window.explorerLayoutController;

        if (usingPanels && controller) {
            try {
                if (showExamples) {
                    controller.showSlot('examples', { reason: 'settings-toggle' });
                } else {
                    controller.hideSlot('examples', { reason: 'settings-toggle' });
                }
                controller.requestLayout('examples', {
                    reason: 'settings-toggle',
                    enabled: showExamples
                });
            } catch (error) {
                console.warn('[Settings] ExplorerLayoutController toggle failed', error);
            }
        }

        if (examplesSection) {
            if (!usingPanels || !controller) {
                if (!showExamples) {
                    examplesSection.style.display = 'none';
                } else {
                    examplesSection.style.removeProperty('display');
                }
            } else {
                examplesSection.style.removeProperty('display');
            }
            console.log('[Settings] ✓ Examples section', showExamples ? 'enabled' : 'hidden');
            window.debug?.debug('SettingsManager', 'Examples visibility:', {
                showExamples,
                activeView: window.pluginState?.getState?.()?.activityBar?.activeView || 'macros',
                rendered: showExamples
            });
        } else {
            console.warn('[Settings] Examples section not found in DOM - will be applied when tree renders');
        }
    }

    /**
     * Loads OpenAI API key from AIStorage
     * @private
     */
    #loadOpenAIKey() {
        try {
            if (typeof window !== 'undefined' && window.AIStorage) {
                const apiKey = window.AIStorage.getApiKey('openai');
                if (apiKey && this.#elements.openaiApiKeyInput) {
                    this.#elements.openaiApiKeyInput.value = apiKey;
                    window.debug?.debug('SettingsManager', 'OpenAI API key loaded');
                }
            }
        } catch (error) {
            console.warn('[Settings] Failed to load OpenAI API key:', error);
        }
    }

    /**
     * Saves OpenAI API key to AIStorage
     * @private
     */
    #saveOpenAIKey() {
        try {
            if (typeof window !== 'undefined' && window.AIStorage && this.#elements.openaiApiKeyInput) {
                const apiKey = this.#elements.openaiApiKeyInput.value.trim();
                if (apiKey) {
                    window.AIStorage.setApiKey('openai', apiKey);
                    window.debug?.info('SettingsManager', 'OpenAI API key saved');
                } else {
                    // If key is empty, remove it
                    window.AIStorage.removeApiKey('openai');
                    window.debug?.info('SettingsManager', 'OpenAI API key removed (empty)');
                }
            }
        } catch (error) {
            console.error('[Settings] Failed to save OpenAI API key:', error);
            throw error;
        }
    }

    /**
     * Toggles OpenAI API key visibility (password <-> text)
     * @private
     */
    #toggleApiKeyVisibility() {
        if (this.#elements.openaiApiKeyInput) {
            const input = this.#elements.openaiApiKeyInput;
            input.type = input.type === 'password' ? 'text' : 'password';
            window.debug?.debug('SettingsManager', 'API key visibility toggled:', input.type);
        }
    }

    /**
     * Tests OpenAI API connection
     * TASK-057: Test OpenAI API key button with popup feedback
     * @private
     */
    async #testOpenAIConnection() {
        let controller = null;
        let stopTracking = null;
        let timeoutId = null;
        try {
            this.#isShuttingDown = false;
            // Get API key from settings modal field, fall back to right-pane input
            let apiKey = (this.#elements.openaiApiKeyInput?.value || '').trim();
            if (!apiKey) {
                const rightPaneInput = document.getElementById('ai-right-api-key');
                if (rightPaneInput && typeof rightPaneInput.value === 'string') {
                    apiKey = rightPaneInput.value.trim();
                }
            }
            
            if (!apiKey) {
                this.#showTestPopup('❌ Error', 'Please enter an API key first.', 'error');
                return;
            }

            // Show testing popup
            this.#showTestPopup('🔄 Testing...', 'Please wait while we test your connection...', 'testing');

            controller = new AbortController();
            stopTracking = this.#trackAbortController(controller);
            const timeoutMs = 15000;
            timeoutId = setTimeout(() => {
                try { controller.abort('timeout'); } catch (_) {}
            }, timeoutMs);

            // Create OpenAI provider instance
            if (!window.OpenAIProvider) {
                throw new Error('OpenAI provider not loaded');
            }

            const baseProvider = new window.OpenAIProvider();
            baseProvider.setApiKey(apiKey);

            // TASK-058: Wrap with LoggingAIProvider for request/response logging
            const factory = window.AIProviderFactory;
            let provider = baseProvider;
            if (factory && typeof factory.createProvider === 'function') {
                try {
                    provider = factory.createProvider('openai', { apiKey: apiKey });
                } catch (error) {
                    console.warn('[SettingsManager] Falling back to base OpenAI provider:', error?.message || error);
                    provider = baseProvider;
                }
            }

            // Make a minimal test request
            const testMessages = [
                { role: 'system', content: 'You are a helpful assistant.' },
                { role: 'user', content: 'Say "OK" if you receive this message.' }
            ];

            const requestOptions = {
                model: 'gpt-4o-mini',
                temperature: 0.7,
                max_tokens: 10,
                signal: controller.signal
            };

            // Send test message
            const result = await provider.sendMessage(testMessages, requestOptions);
            void result;
            clearTimeout(timeoutId);
            timeoutId = null;
            stopTracking && stopTracking();
            stopTracking = null;

            // Success
            window.debug?.info('SettingsManager', 'OpenAI connection test successful');
            this.#showTestPopup(
                '✅ Success',
                'Connection successful! Your API key is valid and working.',
                'success'
            );

        } catch (error) {
            try {
                if (timeoutId) clearTimeout(timeoutId);
            } catch (_) {}
            timeoutId = null;
            try { stopTracking && stopTracking(); } catch (_) {}
            stopTracking = null;

            const msg = String(error && error.message ? error.message : error);
            if (this.#isShuttingDown || error?.name === 'AbortError' || /aborted/i.test(msg)) {
                try { this.#closeTestConnectionPopup(); } catch (_) {}
                return;
            }
            // Error - show specific error message
            window.debug?.error('SettingsManager', 'OpenAI connection test failed:', error);

            let errorMessage = 'Connection failed. ';

            if (error.message.includes('401') || error.message.includes('Unauthorized')) {
                errorMessage += 'Invalid API key. Please check your key and try again.';
            } else if (error.message.includes('429') || error.message.includes('rate limit')) {
                errorMessage += 'Rate limit exceeded. Please try again later.';
            } else if (error.message.includes('timeout') || error.message.includes('network')) {
                errorMessage += 'Network error. Please check your internet connection.';
            } else {
                errorMessage += error.message || 'Unknown error occurred.';
            }

            this.#showTestPopup('❌ Error', errorMessage, 'error');
        }
    }

    /**
     * Shows test connection popup with status
     * @private
     * @param {string} title - Popup title
     * @param {string} message - Popup message
     * @param {string} type - Status type: 'testing', 'success', 'error'
     */
    #showTestPopup(title, message, type) {
        if (!this.#elements.testConnectionPopup) return;

        this.#elements.testConnectionTitle.textContent = title;
        this.#elements.testConnectionMessage.textContent = message;

        // Add color styling based on type
        const body = this.#elements.testConnectionMessage.parentElement;
        body.style.color = type === 'success' ? '#4caf50' :
                          type === 'error' ? '#f44336' :
                          '#666';

        this.#elements.testConnectionPopup.style.display = 'flex';
        window.debug?.debug('SettingsManager', 'Test popup shown:', { title, message, type });
    }

    /**
     * Closes test connection popup
     * @private
     */
    #closeTestConnectionPopup() {
        if (this.#elements.testConnectionPopup) {
            this.#elements.testConnectionPopup.style.display = 'none';
            window.debug?.debug('SettingsManager', 'Test popup closed');
        }
    }

    // =============================================================================
    // 8B. CUSTOM TRANSLATION PROMPT (TASK-060)
    // =============================================================================

    /**
     * Updates character counter for translation prompt textarea
     * @private
     */
    #updateTranslationPromptCounter() {
        if (!this.#elements.translationPromptTextarea || !this.#elements.translationPromptCounter) {
            return;
        }

        const currentLength = this.#elements.translationPromptTextarea.value.length;
        const maxLength = 10000;
        const counterText = `${currentLength} / ${maxLength} characters`;

        this.#elements.translationPromptCounter.textContent = counterText;

        // Change color if approaching/exceeding limit
        if (currentLength > maxLength) {
            this.#elements.translationPromptCounter.style.color = '#f44336'; // Red
        } else if (currentLength > maxLength * 0.9) {
            this.#elements.translationPromptCounter.style.color = '#ff9800'; // Orange
        } else {
            this.#elements.translationPromptCounter.style.color = '#666'; // Gray
        }
    }

    /**
     * Resets translation prompt to empty (shows placeholder for default)
     * @private
     */
    #resetTranslationPromptUI() {
        if (this.#elements.translationPromptTextarea) {
            this.#elements.translationPromptTextarea.value = '';
            this.#updateTranslationPromptCounter();
            console.log('[Settings] Translation prompt reset to default');
        }
    }

    /**
     * Loads default VBA→JavaScript system prompt from AIInstructionManager
     * @private
     */
    #loadDefaultSystemPrompt() {
        if (window.AIInstructionManager && this.#elements.translationPromptTextarea) {
            const defaultTemplate = window.AIInstructionManager.getRawTemplate('vba-conversion');
            if (defaultTemplate) {
                this.#elements.translationPromptTextarea.value = defaultTemplate;
                this.#updateTranslationPromptCounter();
                console.log('[Settings] Default VBA→JS system prompt loaded');
            } else {
                console.warn('[Settings] Failed to load default VBA conversion template');
            }
        } else {
            console.warn('[Settings] AIInstructionManager not available or textarea not found');
        }
    }

    /**
     * Clears system prompt textarea
     * @private
     */
    #clearSystemPrompt() {
        if (this.#elements.translationPromptTextarea) {
            this.#elements.translationPromptTextarea.value = '';
            this.#updateTranslationPromptCounter();
            console.log('[Settings] System prompt cleared');
        }
    }

    // =============================================================================
    // 8C. DEVELOPMENT TOOLS TAB (ADR-034)
    // =============================================================================

    /**
     * Updates Development Tools tab visibility based on developer mode
     * @private
     * @description Shows/hides the Development Tools tab button based on
     * localStorage.getItem('developerMode') state
     */
    #updateDeveloperModeVisibility() {
        if (!this.#elements.devToolsTab) return;

        const isDeveloperMode = localStorage.getItem('developerMode') === 'true';

        if (isDeveloperMode) {
            this.#elements.devToolsTab.style.display = '';
        } else {
            this.#elements.devToolsTab.style.display = 'none';
        }

        // Update developer mode toggle checkbox
        if (this.#elements.developerModeToggle) {
            this.#elements.developerModeToggle.checked = isDeveloperMode;
        }

        window.debug?.debug('SettingsManager', 'Developer mode visibility updated:', isDeveloperMode);
    }

    /**
     * Toggles developer mode on/off
     * @private
     * @description Toggles developer mode state in localStorage and updates UI visibility
     */
    #toggleDeveloperMode() {
        const currentState = localStorage.getItem('developerMode') === 'true';
        const newState = !currentState;

        localStorage.setItem('developerMode', String(newState));
        this.#updateDeveloperModeVisibility();

        window.debug?.info('SettingsManager', 'Developer mode toggled:', newState);
        console.log(`[Settings] Developer mode ${newState ? 'enabled' : 'disabled'}`);
    }

    /**
     * Runs selected test categories
     * @private
     * @async
     * @description Executes tests for selected categories using TestSuite framework
     */
    async #runDevToolsTests() {
        try {
            if (!this.#elements.devToolsCategoriesSelect) return;

            // Get selected categories
            const selectedOptions = Array.from(this.#elements.devToolsCategoriesSelect.selectedOptions);
            const selectedCategories = selectedOptions.map(opt => opt.value);

            if (selectedCategories.length === 0) {
                this.#updateDevToolsStatus('⚠️ Please select at least one test category');
                return;
            }

            // Check if TestSuite is available
            if (!window.TestSuite) {
                this.#updateDevToolsStatus('❌ TestSuite framework not available');
                console.error('[DevTools] TestSuite not found in window.TestSuite');
                return;
            }

            // Update status to running
            this.#updateDevToolsStatus('🧪 Running tests...');

            // Get TestSuite instance
            const testSuite = window.TestSuite.getInstance();

            // Clear previous test results before running new tests
            testSuite.clearResults();

            // Run tests for each category
            let allResults = [];
            for (const category of selectedCategories) {
                this.#updateDevToolsStatus(`🧪 Running ${category} tests...`);
                await testSuite.runCategory(category);
            }

            // Get results
            const results = testSuite.results || [];
            const summary = testSuite.getSummary();

            // Display results
            this.#displayDevToolsResults(results, summary);

            // Update status
            const statusEmoji = summary.failed === 0 ? '✅' : '❌';
            this.#updateDevToolsStatus(
                `${statusEmoji} ${summary.passed}/${summary.total} passed (${summary.successRate}% success)`
            );

            window.debug?.info('SettingsManager', 'Dev Tools tests completed:', summary);

        } catch (error) {
            console.error('[DevTools] Failed to run tests:', error);
            this.#updateDevToolsStatus('❌ Test execution failed: ' + error.message);
        }
    }

    /**
     * Convenience wrapper to run only WASM SDK tests from the SDK tab.
     * Uses the same TestSuite infrastructure and results panel as the Dev Tools tab.
     * @private
     */
    async #runWasmSdkTests() {
        try {
            if (!window.TestSuite) {
                const statusEl = document.getElementById('sdk-wasm-tests-status');
                if (statusEl) {
                    statusEl.textContent = '❌ TestSuite framework not available (enable developer mode)';
                }
                console.error('[WASM SDK Tests] TestSuite not found in window.TestSuite');
                return;
            }

            const statusEl = document.getElementById('sdk-wasm-tests-status');
            if (statusEl) {
                statusEl.textContent = '🧪 Running WASM SDK tests…';
            }

            const testSuite = window.TestSuite.getInstance();
            testSuite.clearResults();

            await testSuite.runCategory('wasm-sdk');

            const results = testSuite.results || [];
            const summary = testSuite.getSummary();

            // Reuse Dev Tools results panel if present
            this.#displayDevToolsResults(results, summary);

            const statusEmoji = summary.failed === 0 ? '✅' : '❌';
            if (statusEl) {
                statusEl.textContent = `${statusEmoji} ${summary.passed}/${summary.total} passed (${summary.successRate}% success)`;
            }
            window.debug?.info('SettingsManager', 'WASM SDK tests completed:', summary);
        } catch (error) {
            const statusEl = document.getElementById('sdk-wasm-tests-status');
            if (statusEl) {
                statusEl.textContent = '❌ WASM SDK test execution failed: ' + error.message;
            }
            console.error('[WASM SDK Tests] Failed to run tests:', error);
        }
    }

    /**
     * Convenience wrapper to run only Examples Health Check tests.
     * Uses the same TestSuite infrastructure and results panel as the Dev Tools tab.
     * @private
     */
    async #runExamplesHealthCheckTests() {
        try {
            if (!window.TestSuite) {
                this.#updateDevToolsStatus('❌ TestSuite framework not available (enable developer mode)');
                console.error('[Examples HC Tests] TestSuite not found in window.TestSuite');
                return;
            }

            this.#updateDevToolsStatus('🧪 Running Examples Health Check tests...');

            const testSuite = window.TestSuite.getInstance();
            testSuite.clearResults();

            await testSuite.runCategory('examples-hc');

            const results = testSuite.results || [];
            const summary = testSuite.getSummary();

            this.#displayDevToolsResults(results, summary);

            const statusEmoji = summary.failed === 0 ? '✅' : '❌';
            this.#updateDevToolsStatus(`${statusEmoji} ${summary.passed}/${summary.total} Examples HC tests passed (${summary.successRate}% success)`);
            window.debug?.info('SettingsManager', 'Examples HC tests completed:', summary);
        } catch (error) {
            this.#updateDevToolsStatus('❌ Examples HC test execution failed: ' + error.message);
            console.error('[Examples HC Tests] Failed to run tests:', error);
        }
    }

    /**
     * Refreshes the Dev Tools “Examples Health history” panel
     * @private
     */
    #refreshExamplesHealthHistoryUI() {
        try {
            const host = document.getElementById('dev-tools-examples-history');
            if (!host) return;
            const svc = window.ExamplesHealthCheckService;
            if (!svc || typeof svc.getHistory !== 'function') {
                host.textContent = 'Examples Health Check service not available.';
                return;
            }
            const history = svc.getHistory() || [];
            if (!Array.isArray(history) || !history.length) {
                host.textContent = 'No Examples Health Check runs recorded yet.';
                return;
            }
            host.innerHTML = '';
            history.forEach((run) => {
                if (!run || !run.id) return;
                const row = document.createElement('div');
                row.className = 'dev-tools-examples-history-row';
                row.style.display = 'flex';
                row.style.justifyContent = 'space-between';
                row.style.alignItems = 'center';
                row.style.gap = '8px';
                row.style.padding = '2px 0';
                row.style.cursor = 'pointer';

                const createdAt = typeof run.createdAt === 'number'
                    ? new Date(run.createdAt).toLocaleString()
                    : '(unknown time)';
                const failed = typeof run.failed === 'number' ? run.failed : 0;
                const total = typeof run.total === 'number' ? run.total : 0;
                const outcome = run.outcome || (failed > 0 ? 'issues_found' : 'all_ok');

                const left = document.createElement('span');
                left.textContent = createdAt;
                left.style.flex = '1 1 auto';

                const right = document.createElement('span');
                const label = failed > 0
                    ? `${failed} issue${failed === 1 ? '' : 's'} of ${total}`
                    : `All OK (${total})`;
                right.textContent = label;
                right.style.flex = '0 0 auto';
                right.style.fontSize = '10px';

                if (outcome === 'issues_found') {
                    right.style.color = 'var(--vscode-testing-iconFailed, #ff5555)';
                } else if (outcome === 'all_ok') {
                    right.style.color = 'var(--vscode-testing-iconPassed, #4caf50)';
                }

                row.appendChild(left);
                row.appendChild(right);

                row.addEventListener('click', () => {
                    try {
                        if (typeof window.openExamplesRunReport === 'function') {
                            window.openExamplesRunReport(run.id);
                            this.#updateDevToolsStatus('Opened Examples Run Report tab for batch ' + run.id);
                        } else {
                            this.#openExamplesHealthReport(run.id);
                        }
                    } catch (_) {}
                });

                host.appendChild(row);
            });
        } catch (error) {
            const host = document.getElementById('dev-tools-examples-history');
            if (host) {
                host.textContent = 'Failed to load Examples Health history: ' + (error && error.message ? error.message : 'unknown error');
            }
        }
    }

    /**
     * Opens the latest Examples Run Report from Dev Tools, with guards when
     * no batches are available yet.
     * @private
     */
    #openDevToolsExamplesReport() {
        try {
            console.log('[SettingsManager] Examples report button clicked');
        } catch (_) {}

        const svc = (typeof window !== 'undefined' && window.ExamplesRunReportService) || null;
        if (!svc || typeof svc.getLatestBatchId !== 'function') {
            const msg = 'Examples Run Report service is not available.';
            this.#updateDevToolsStatus(msg);
            try {
                const handler = window.ErrorHandler || window.MacroErrors && window.MacroErrors.ErrorHandler;
                if (handler && typeof handler.showUserMessage === 'function') {
                    handler.showUserMessage(msg, 'info');
                }
            } catch (_) {}
            return;
        }

        let batchId = null;
        try {
            batchId = svc.getLatestBatchId();
        } catch (_) {
            batchId = null;
        }

        if (!batchId) {
            const msg = 'No Examples Health Check runs recorded yet. Run Health Check first.';
            this.#updateDevToolsStatus(msg);
            try {
                const handler = window.ErrorHandler || window.MacroErrors && window.MacroErrors.ErrorHandler;
                if (handler && typeof handler.showUserMessage === 'function') {
                    handler.showUserMessage(msg, 'info');
                } else if (typeof window.alert === 'function') {
                    window.alert(msg);
                }
            } catch (_) {}
            return;
        }

        try {
            if (typeof window.openExamplesRunReport === 'function') {
                window.openExamplesRunReport(batchId);
                this.#updateDevToolsStatus('Opened Examples Run Report tab for batch ' + batchId);
                return;
            }
        } catch (_) {}

        // Fallback: use raw macro content in Dev Tools panel
        this.#openExamplesHealthReport(batchId);
    }

    /**
     * Opens the report macro for the given Examples Health batch id (if available)
     * and displays it in the Dev Tools results panel.
     * @private
     * @param {string} batchId
     */
    #openExamplesHealthReport(batchId) {
        if (!batchId) return;
        const hostSection = this.#elements.devToolsResultsSection;
        const content = this.#elements.devToolsResultsContent;
        const toggleIcon = this.#elements.devToolsResultsToggleIcon;
        const macroWorkspace = (typeof window !== 'undefined' && window.MacroWorkspace) || null;
        if (!macroWorkspace || typeof macroWorkspace.readMacroSourceByName !== 'function') {
            this.#updateDevToolsStatus('Examples report macro not available (MacroWorkspace missing).');
            return;
        }
        const name = 'wrk_srv_examples.run.' + batchId;
        let code = '';
        try {
            const src = macroWorkspace.readMacroSourceByName(name);
            if (src && typeof src.code === 'string') {
                code = src.code;
            }
        } catch (error) {
            this.#updateDevToolsStatus('Failed to read report macro: ' + (error && error.message ? error.message : 'unknown error'));
            return;
        }
        if (!code) {
            this.#updateDevToolsStatus('No report content found for batch ' + batchId);
            return;
        }

        if (!content) return;

        if (hostSection) {
            hostSection.style.display = 'block';
        }

        const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>]/g, (ch) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;'
        }[ch] || ch));

        const safe = escapeHtml(code);
        content.style.display = 'block';
        content.innerHTML = `<pre class="dev-tools-examples-report" style="white-space: pre-wrap; font-family: var(--monaco-font, monospace); font-size: 11px; margin: 0;">${safe}</pre>`;
        if (toggleIcon) {
            toggleIcon.textContent = '▲';
        }
        this.#updateDevToolsStatus('Opened Examples Health Check report for batch ' + batchId);
    }

    /**
     * Updates status bar text
     * @private
     * @param {string} message - Status message
     */
    #updateDevToolsStatus(message) {
        if (this.#elements.devToolsStatus) {
            this.#elements.devToolsStatus.innerHTML = `<span>${message}</span>`;
        }
    }

    /**
     * Displays test results in results panel
     * @private
     * @param {Array} results - Test results array
     * @param {Object} summary - Test summary object
     */
    #displayDevToolsResults(results, summary) {
        if (!this.#elements.devToolsResultsContent) return;

        // Show results section
        if (this.#elements.devToolsResultsSection) {
            this.#elements.devToolsResultsSection.style.display = 'block';
        }

        // Group results by category
        const resultsByCategory = {};
        results.forEach(result => {
            const category = result.category || 'unknown';
            if (!resultsByCategory[category]) {
                resultsByCategory[category] = [];
            }
            resultsByCategory[category].push(result);
        });

        // Build HTML
        let html = '';
        for (const [category, categoryResults] of Object.entries(resultsByCategory)) {
            html += `<div class="dev-tools-result-category" style="margin-bottom: 12px;">`;
            html += `<strong style="font-size: 14px;">${category.toUpperCase()}</strong>`;
            html += `<div style="margin-left: 12px; margin-top: 4px;">`;

            categoryResults.forEach(result => {
                const statusEmoji = result.status === 'PASS' ? '✅' : '❌';
                const duration = result.duration ? `(${result.duration.toFixed(2)}ms)` : '';
                html += `<div style="margin-bottom: 4px;">`;
                html += `${statusEmoji} ${result.name} ${duration}`;

                if (result.error) {
                    html += `<div style="margin-left: 20px; color: #f44336; font-size: 12px;">`;
                    // Show stack trace if available (includes error message), otherwise just show error message
                    if (result.stack) {
                        html += `<pre style="margin: 0; font-size: 11px; overflow-x: auto; white-space: pre-wrap;">${result.stack}</pre>`;
                    } else {
                        html += `Error: ${result.error}`;
                    }
                    html += `</div>`;
                }
                html += `</div>`;
            });

            html += `</div></div>`;
        }

        this.#elements.devToolsResultsContent.innerHTML = html;

        // Auto-expand results
        if (this.#elements.devToolsResultsContent) {
            this.#elements.devToolsResultsContent.style.display = 'block';
        }
        if (this.#elements.devToolsResultsToggleIcon) {
            this.#elements.devToolsResultsToggleIcon.textContent = '▲';
        }
    }

    /**
     * Clears test results
     * @private
     */
    #clearDevToolsResults() {
        if (this.#elements.devToolsResultsContent) {
            this.#elements.devToolsResultsContent.innerHTML = '';
        }

        if (this.#elements.devToolsResultsSection) {
            this.#elements.devToolsResultsSection.style.display = 'none';
        }

        // Clear TestSuite results if available
        if (window.TestSuite) {
            const testSuite = window.TestSuite.getInstance();
            if (testSuite && testSuite.clearResults) {
                testSuite.clearResults();
            }
        }

        this.#updateDevToolsStatus('Ready to run tests');
        window.debug?.info('SettingsManager', 'Dev Tools results cleared');
    }

    /**
     * Toggles results panel expand/collapse
     * @private
     */
    #toggleDevToolsResults() {
        if (!this.#elements.devToolsResultsContent || !this.#elements.devToolsResultsToggleIcon) return;

        const isExpanded = this.#elements.devToolsResultsContent.style.display !== 'none';

        if (isExpanded) {
            // Collapse
            this.#elements.devToolsResultsContent.style.display = 'none';
            this.#elements.devToolsResultsToggleIcon.textContent = '▼';
        } else {
            // Expand
            this.#elements.devToolsResultsContent.style.display = 'block';
            this.#elements.devToolsResultsToggleIcon.textContent = '▲';
        }

        window.debug?.debug('SettingsManager', 'Dev Tools results toggled:', !isExpanded);
    }

    /**
     * Opens test documentation modal
     * @private
     * @description ADR-034 Phase 3: Opens markdown viewer with test documentation
     */
    #openDevToolsDocs() {
        try {
            // Check if showdown.js is loaded
            if (!window.showdown) {
                console.error('[DevTools] Showdown.js not loaded yet');
                alert('Markdown renderer not ready. Please try again in a moment.');
                return;
            }

            // Define available documentation files
            const docs = [
                { name: 'Overview', path: '../scripts/tests/README.md' },
                { name: 'Unit Tests', path: '../scripts/tests/unit/README.md' },
                { name: 'Integration Tests', path: '../scripts/tests/integration/README.md' },
                { name: 'Validation Tests', path: '../scripts/tests/validation/README.md' },
                { name: 'Performance Tests', path: '../scripts/tests/performance/README.md' },
                { name: 'Hot Reload', path: '../scripts/tests/hot-reload/README.md' }
            ];

            // Populate navigation sidebar
            if (this.#elements.docsNavList) {
                const navHTML = docs.map((doc, index) => `
                    <button
                        class="settings-btn settings-btn-secondary"
                        onclick="window.loadDoc('${doc.path}')"
                        style="width: 100%; text-align: left; justify-content: flex-start;"
                    >
                        ${doc.name}
                    </button>
                `).join('');
                this.#elements.docsNavList.innerHTML = navHTML;
            }

            // Show modal
            if (this.#elements.docsViewerModal) {
                this.#elements.docsViewerModal.style.display = 'flex';
            }

            // Load first document
            this.#loadDoc(docs[0].path);

            window.debug?.info('SettingsManager', 'Documentation viewer opened');
        } catch (error) {
            console.error('[DevTools] Failed to open documentation viewer:', error);
            alert('Failed to open documentation: ' + error.message);
        }
    }

    /**
     * Closes documentation viewer modal
     * @private
     * @description ADR-034 Phase 3: Hides documentation viewer
     */
    #closeDocsViewer() {
        if (this.#elements.docsViewerModal) {
            this.#elements.docsViewerModal.style.display = 'none';
        }
        try {
            this.#isShuttingDown = true;
            this.#abortInFlightRequests('docs-viewer-closed');
        } catch (_) {}
        window.debug?.debug('SettingsManager', 'Documentation viewer closed');
    }

    /**
     * Loads and renders a markdown documentation file
     * @private
     * @async
     * @param {string} docPath - Relative path to markdown file
     * @description ADR-034 Phase 3: Fetches markdown file, converts to HTML, and displays
     */
    async #loadDoc(docPath) {
        let stopTracking = null;
        try {
            this.#isShuttingDown = false;
            // Show loading state
            if (this.#elements.docsLoading) {
                this.#elements.docsLoading.style.display = 'block';
            }
            if (this.#elements.docsContent) {
                this.#elements.docsContent.style.display = 'none';
            }

            const controller = new AbortController();
            stopTracking = this.#trackAbortController(controller);

            // Fetch markdown file
            const response = await fetch(docPath, { signal: controller.signal });
            if (!response.ok) {
                throw new Error(`Failed to load ${docPath}: ${response.status} ${response.statusText}`);
            }

            const markdown = await response.text();
            stopTracking && stopTracking();
            stopTracking = null;

            // Convert markdown to HTML using showdown.js
            if (!window.showdown) {
                throw new Error('Showdown.js not loaded');
            }

            const converter = new showdown.Converter({
                tables: true,
                strikethrough: true,
                tasklists: true,
                ghCodeBlocks: true,
                smoothLivePreview: true,
                simplifiedAutoLink: true,
                openLinksInNewWindow: true
            });

            const html = converter.makeHtml(markdown);

            // Display rendered HTML
            if (this.#elements.docsContent) {
                this.#elements.docsContent.innerHTML = html;
                this.#elements.docsContent.style.display = 'block';
            }

            // Hide loading state
            if (this.#elements.docsLoading) {
                this.#elements.docsLoading.style.display = 'none';
            }

            window.debug?.info('SettingsManager', 'Documentation loaded:', docPath);

        } catch (error) {
            try { stopTracking && stopTracking(); } catch (_) {}
            stopTracking = null;

            const msg = String(error && error.message ? error.message : error);
            if (this.#isShuttingDown || error?.name === 'AbortError' || /aborted/i.test(msg)) {
                return;
            }
            console.error('[DevTools] Failed to load documentation:', error);

            // Show error in content area
            if (this.#elements.docsContent) {
                this.#elements.docsContent.innerHTML = `
                    <div style="padding: 20px; color: #f44336;">
                        <h3>❌ Error Loading Documentation</h3>
                        <p>${error.message}</p>
                        <p style="font-size: 12px; color: #666;">File: ${docPath}</p>
                    </div>
                `;
                this.#elements.docsContent.style.display = 'block';
            }

            // Hide loading state
            if (this.#elements.docsLoading) {
                this.#elements.docsLoading.style.display = 'none';
            }
        }
    }


    // =============================================================================
    // 9. PUBLIC API
    // =============================================================================

    /**
     * Gets current settings
     * @returns {Object} Current settings object
     */
    getSettings() {
        return { ...this.#currentSettings };
    }

    /**
     * Opens settings dialog (public method)
     */
    open() {
        this.#openSettings();
    }

    #normalizeProviderId(providerId) {
        if (typeof providerId === 'string' && providerId.trim()) {
            return providerId.trim().toLowerCase();
        }
        return 'openai';
    }

    #cloneProviderPromptMap() {
        const raw = this.#currentSettings.translationPromptByProvider;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            return { ...raw };
        }
        return {};
    }

    #applyProviderPromptMap(map) {
        if (map && typeof map === 'object' && Object.keys(map).length) {
            this.#currentSettings.translationPromptByProvider = map;
        } else {
            this.#currentSettings.translationPromptByProvider = undefined;
        }
    }

    /**
     * Gets custom translation prompt (TASK-060)
     * @returns {string|undefined} Custom prompt or undefined for default
     */
    getTranslationPrompt() {
        return this.getTranslationPromptForProvider('openai');
    }

    /**
     * Gets custom translation prompt for a provider.
     * @param {string} providerId
     * @returns {string|undefined}
     */
    getTranslationPromptForProvider(providerId) {
        const id = this.#normalizeProviderId(providerId);
        const map = this.#cloneProviderPromptMap();
        if (Object.prototype.hasOwnProperty.call(map, id)) {
            return map[id];
        }
        if (id === 'openai') {
            return this.#currentSettings.translationPrompt;
        }
        return undefined;
    }

    /**
     * Sets custom translation prompt (TASK-060)
     * @param {string} text - Custom prompt text
     */
    setTranslationPrompt(text) {
        this.setTranslationPromptForProvider('openai', text);
    }

    /**
     * Sets custom translation prompt for a provider.
     * @param {string} providerId
     * @param {string} text
     */
    setTranslationPromptForProvider(providerId, text) {
        const id = this.#normalizeProviderId(providerId);
        const trimmed = text?.trim();
        const map = this.#cloneProviderPromptMap();
        if (trimmed) {
            map[id] = trimmed;
        } else {
            delete map[id];
        }
        this.#applyProviderPromptMap(map);
        if (id === 'openai') {
            this.#currentSettings.translationPrompt = trimmed || undefined;
        }
        this.#persistSettings(this.#currentSettings);
    }

    /**
     * Resets translation prompt to default (TASK-060)
     */
    resetTranslationPrompt() {
        this.resetTranslationPromptForProvider('openai');
    }

    /**
     * Resets provider-specific translation prompt.
     * @param {string} providerId
     */
    resetTranslationPromptForProvider(providerId) {
        const id = this.#normalizeProviderId(providerId);
        const map = this.#cloneProviderPromptMap();
        delete map[id];
        this.#applyProviderPromptMap(map);
        if (id === 'openai') {
            this.#currentSettings.translationPrompt = undefined;
        }
        this.#persistSettings(this.#currentSettings);
    }

    /**
     * Releases event listeners and global hooks to prevent memory leaks.
     * @public
     */
    dispose() {
        // ADR-023: Ensure any custom picker overlays remove their global listeners.
        try {
            const pickers = document.querySelectorAll('.settings-dropdown[id^="picker-"]');
            pickers.forEach((picker) => {
                try { picker.__cleanup?.(); } catch (_) {}
                try { picker.remove?.(); } catch (_) {}
            });
        } catch (_) {}

        if (Array.isArray(this.#listenerDisposers) && this.#listenerDisposers.length) {
            this.#listenerDisposers.forEach((dispose) => {
                try { dispose?.(); } catch (_) {}
            });
        }
        this.#listenerDisposers = [];
        this.#clearGlobalFunctions();
        Object.keys(this.#elements).forEach((key) => {
            this.#elements[key] = null;
        });
    }

    /**
     * Saves window size to settings (for automatic resize detection)
     * @param {number} width - Window width in pixels
     * @param {number} height - Window height in pixels
     * @description Updates and persists window dimensions when user manually resizes.
     * This method is called by window resize detection to automatically save user's
     * preferred window size.
     */
    saveWindowSize(width, height) {
        try {
            // Validate dimensions
            if (width < 600 || width > 1920 || height < 400 || height > 1080) {
                console.warn('[Settings] Window size out of bounds, not saving:', { width, height });
                return;
            }

            // Update current settings
            this.#currentSettings.windowWidth = width;
            this.#currentSettings.windowHeight = height;

        // Persist to storage
        this.#persistSettings(this.#currentSettings);

            console.log('[Settings] Window size saved automatically:', { width, height });
            window.debug?.info('SettingsManager', 'Window size auto-saved', { width, height });
        } catch (error) {
            console.error('[Settings] Failed to save window size:', error);
        }
    }
}

// =============================================================================
// 10. MODULE EXPORTS
// =============================================================================

// Global export for legacy compatibility
if (typeof window !== 'undefined') {
    window.SettingsManager = SettingsManager;
}

// CommonJS export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SettingsManager;
}

/**
 * ADR References:
 * - ADR-027-plugin-logging-architecture
 * - ADR-041-logging-registry-and-rate-limiting
 *
 * # TASK-014: New Feature - Console Log Window
 * # TASK-014-BUGFIX: Critical Bug Fixes
 *
 * @fileoverview Console Output Panel Manager for OnlyOffice Macros Plugin
 * @description Manages a resizable console output panel at the bottom of the plugin
 * interface to display console.log, console.warn, console.error, and console.info
 * output from executed macros. Routes all logging through the shared log4js
 * facade, providing UI rendering, buffering, auto-scrolling, and resize support.
 *
 * Architecture:
 * - Log4js Bridge: Uses the centralized log4js hub to capture native console output
 * - Modular Design: Follows existing plugin patterns (MacroTreeManager, MonacoEditorManager)
 * - State Management: Integrates with PluginState for height and visibility persistence
 * - Theme Support: Adapts colors for light and dark themes
 * - Performance: Max 1000 log entries with auto-trimming
 *
 * Key Features:
 * - Displays timestamped console output with color coding
 * - Resizable drag handle (min 100px, max 70% viewport, default 200px)
 * - Clear button to clear all console output
 * - Collapse/expand toggle button
 * - Auto-scroll to latest entry
 * - Monaco Editor resize notification when console height changes
 * - Theme-aware styling (light/dark mode)
 *
 * External Dependencies:
 * - OnlyOffice Plugin API: https://api.onlyoffice.com/plugin/basic
 * - PluginState: ./scripts/core/plugin-state.js
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/guides/coding_standards.md
 * - Architectural Decisions: .memory_bank/patterns/
 *
 * @module ui/console-manager
 * @version 2.3.0
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @see {@link /scripts/core/plugin-state.js} Centralized State Management
 * @author R7 Team
 *
 * @task_id TASK-014, TASK-014-BUGFIX, TASK-026, TASK-027, TASK-032
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 * - 2025-10-07: Created by Dev-Agent - TASK-014: Initial implementation of console output panel
 * - 2025-10-07: Modified by Dev-Agent - TASK-014-BUGFIX: Fixed Bug #1 (console capture safety checks)
 * - 2025-10-07: Modified by Dev-Agent - TASK-014-BUGFIX: Fixed Bug #2 (toggle reads DOM state not saved state)
 * - 2025-10-07: Modified by Dev-Agent - TASK-014-BUGFIX: Fixed Bug #3 (drag handle visibility follows console state)
 * - 2025-10-09: Modified by Dev-Agent - TASK-026: Fixed console visibility toggle bug by adding global window.toggleConsole() and window.clearConsole() functions, replacing unreliable addEventListener with inline onclick handlers per CLAUDE.md pattern
 * - 2025-10-09: Modified by Dev-Agent - TASK-027: Implemented METHOD 1 (External Toggle Button) - Created external toggle button outside console panel to remain visible when console is hidden, fixing root cause of toggle visibility bug. Removed internal toggle button from console header.
 * - 2025-10-10: Modified by Conductor-Direct - TASK-032: Added "Save Logs" button with saveLogsToFile() method and window.saveConsoleLogs() global function to export console logs as downloadable text file
 * - 2025-10-21: Modified by Dev-Agent - TASK-LOG4JS: Migrated console pipeline to log4js appenders and removed legacy capture service
 */

// =============================================================================
// 1. IMPORTS AND DEPENDENCIES
// =============================================================================
// No external imports - uses global window objects

// =============================================================================
// 2. CONSTANTS AND CONFIGURATION
// =============================================================================
/** @const {number} Maximum number of log entries to store */
const MAX_LOGS = 1000;

/** @const {number} Default console panel height in pixels */
const DEFAULT_CONSOLE_HEIGHT = 200;

/** @const {number} Minimum console panel height in pixels */
const MIN_CONSOLE_HEIGHT = 100;

/** @const {number} Maximum console panel height as fraction of viewport (0.7 = 70%) */
const MAX_CONSOLE_HEIGHT_RATIO = 0.7;

// =============================================================================
// 3. DATA MODELS AND TYPE DEFINITIONS
// =============================================================================
/**
 * @typedef {Object} LogEntry
 * @property {string} level - Log level (log, warn, error, info)
 * @property {Array<*>} args - Console arguments
 * @property {number} timestamp - Timestamp in milliseconds
 */

/**
 * @typedef {Object} ConsoleState
 * @property {number} height - Panel height in pixels
 * @property {boolean} isVisible - Show/hide state
 * @property {number} maxLogs - Performance limit
 */

// =============================================================================
// 4. UTILITY FUNCTIONS AND HELPERS
// =============================================================================
/**
 * Formats log arguments for display
 * @private
 * @param {Array<*>} args - Console arguments
 * @returns {string} Formatted message string
 */
function formatLogArgs(args) {
    return args.map(arg => {
        if (typeof arg === 'object') {
            try {
                return JSON.stringify(arg, null, 2);
            } catch (e) {
                return String(arg);
            }
        }
        return String(arg);
    }).join(' ');
}

/**
 * Formats timestamp for display
 * @private
 * @param {number} timestamp - Timestamp in milliseconds
 * @returns {string} Formatted time string (HH:MM:SS)
 */
function formatTimestamp(timestamp) {
    return new Date(timestamp).toLocaleTimeString();
}

// =============================================================================
// 5. CORE BUSINESS LOGIC
// =============================================================================
/**
 * @class ConsoleManager
 * @description Manages the console output panel for displaying macro execution logs.
 * Captures global console methods, displays output with color coding, provides
 * resizing functionality, and integrates with plugin state management.
 *
 * Responsibilities:
 * - Capture console.log/warn/error/info output from macros
 * - Display logs with timestamps and color coding
 * - Provide resizable drag handle functionality
 * - Manage console visibility (show/hide)
 * - Clear console output
 * - Auto-scroll to latest entry
 * - Integrate with PluginState for persistence
 * - Notify Monaco Editor of height changes
 *
 * State Management:
 * Console state (height, visibility) is stored in PluginState and persists
 * across plugin sessions.
 *
 * Theme Support:
 * Console automatically adapts to OnlyOffice theme changes (light/dark mode)
 * via CSS variables and theme classes.
 *
 * Performance:
 * Maximum 1000 log entries with automatic trimming to prevent memory issues.
 *
 * @example
 * const consoleManager = new ConsoleManager(pluginState);
 * await consoleManager.initialize();
 *
 * // Console automatically captures:
 * console.log('Hello');  // Appears in console panel
 * console.error('Error'); // Appears in red
 */
class ConsoleManager {
    /**
     * Plugin state manager instance
     * @private
     * @type {PluginState}
     */
    #pluginState;

    /**
     * Subscription disposer for capture service events
     * @private
     * @type {Function|null}
     */
    #logSubscription = null;

    /**
     * Buffered log entries retained for download/export
     * @private
     * @type {Array<{ level: string, args: any[], timestamp: number, category?: string, rawLevel?: string }>}
     */
    #logBuffer = [];

    hasEntries() {
        return Array.isArray(this.#logBuffer) && this.#logBuffer.length > 0;
    }

    getBufferedLogs() {
        return this.#logBuffer.slice();
    }

    /**
     * Maximum number of log entries stored by the service
     * @private
     * @type {number}
     */
    #maxLogs = MAX_LOGS;

    /**
     * Log output container element
     * @private
     * @type {HTMLElement}
     */
    #logOutput;

    /**
     * Drag handle element
     * @private
     * @type {HTMLElement}
     */
    #dragHandle;


    /**
     * View adapter responsible for DOM manipulation
     * @private
     * @type {ConsoleViewAdapter}
     */
    #viewAdapter;

    /**
     * Is currently dragging resize handle
     * @private
     * @type {boolean}
     */
    #isDragging = false;

    /**
     * Creates a new ConsoleManager instance
     * @param {PluginState} pluginState - Plugin state manager
     * @throws {Error} When pluginState is not provided
     */
    constructor(pluginState) {
        if (!pluginState) {
            throw new Error('ConsoleManager requires a PluginState instance');
        }
        this.#pluginState = pluginState;
        if (typeof window === 'undefined' || (!window.LogService && !window.log4js)) {
            throw new Error('Logging hub is unavailable in the current context');
        }
        if (typeof window === 'undefined' || !window.ConsoleViewAdapter) {
            throw new Error('ConsoleViewAdapter is unavailable in the current context');
        }
        this.#viewAdapter = new window.ConsoleViewAdapter(pluginState);
    }

    /**
     * Initializes the console manager
     * @async
     * @returns {Promise<void>}
     * @throws {Error} When DOM elements are not found or initialization fails
     * @description Performs complete initialization:
     * 1. Setup DOM references
     * 2. Capture global console methods
     * 3. Setup resize drag handler
     * 4. Setup button event listeners
     * 5. Restore state from PluginState
     *
     * @example
     * const consoleManager = new ConsoleManager(pluginState);
     * await consoleManager.initialize();
     * // Console is now capturing output
     */
    async initialize() {
        try {
            const loggingHub = window.LogService || window.log4js;

            // Initialize view adapter (creates DOM)
            this.#viewAdapter.setMaxLogs(this.#maxLogs);
            this.#viewAdapter.initialize();
            this.#logOutput = this.#viewAdapter.getLogOutput();
            this.#dragHandle = this.#viewAdapter.getDragHandle();

            // Subscribe to log4js events for live updates
            if (this.#logSubscription) {
                try { this.#logSubscription(); } catch (_) {}
                this.#logSubscription = null;
            }
            if (!loggingHub || typeof loggingHub.onLog !== 'function') {
                throw new Error('logging hub onLog is unavailable');
            }
            this.#logSubscription = loggingHub.onLog((event) => this.#handleLogEvent(event));

            // Rehydrate buffered events emitted before the UI mounted
            try {
                const buffered = typeof loggingHub.consumeBufferedLogs === 'function'
                    ? loggingHub.consumeBufferedLogs()
                    : [];
                if (Array.isArray(buffered) && buffered.length) {
                    buffered.forEach(event => this.#handleLogEvent(event));
                }
            } catch (_) {}

            // Setup resize drag handler
            this.#setupResizeHandler();

            // Setup button event listeners
            this.#setupEventListeners();

            // Restore state from PluginState
            this.#restoreState();

        } catch (error) {
            throw error;
        }
    }

    /**
     * Normalize and render log4js events into the console UI
     * @private
     * @param {{ level: string, data: any[], timestamp: number, category?: string }} event
     */
    #handleLogEvent(event) {
        if (!event) return;
        const entry = this.#normalizeEvent(event);
        if (!entry) return;

        this.#logBuffer.push(entry);
        if (this.#logBuffer.length > this.#maxLogs) {
            this.#logBuffer.splice(0, this.#logBuffer.length - this.#maxLogs);
        }

        const viewEntry = {
            level: entry.level,
            args: [...entry.args],
            timestamp: entry.timestamp
        };

        const panelHidden = !this.#viewAdapter.isPanelVisible();
        this.#viewAdapter.handleEntry(viewEntry, { panelHidden });
    }

    /**
     * Convert a log4js event into the legacy console entry shape
     * @private
     * @param {{ level?: string, data?: any[], timestamp?: number, category?: string }} event
     * @returns {{ level: string, args: any[], timestamp: number, category: string, rawLevel: string }}
     */
    #normalizeEvent(event) {
        const rawLevel = String(event.level || 'INFO').toUpperCase();
        const levelMap = {
            TRACE: 'log',
            DEBUG: 'log',
            INFO: 'info',
            WARN: 'warn',
            ERROR: 'error',
            FATAL: 'error'
        };
        const normalizedLevel = levelMap[rawLevel] || 'log';
        let args = Array.isArray(event.data) ? [...event.data] : [event.data];
        const category = event.category || 'default';
        const displayCategory = category === 'captured-console' ? 'Console' : category;

        args = args.map((value) => {
            if (typeof value !== 'string') return value;
            return value.replace(/\[captured-console\]\s*/gi, '').replace(/^\s+/, '');
        });

        if (args.length === 0) {
            args.push(`[${displayCategory}]`);
        } else if (typeof args[0] === 'string') {
            const prefix = `[${displayCategory}]`;
            if (!args[0].startsWith(prefix)) {
                args[0] = `${prefix} ${args[0]}`;
            }
        } else {
            args.unshift(`[${displayCategory}]`);
        }
        return {
            level: normalizedLevel,
            args,
            timestamp: typeof event.timestamp === 'number' ? event.timestamp : Date.now(),
            category,
            rawLevel
        };
    }

    /**
     * Adds a log entry to the console by forwarding through log4js
     * @param {string} level - Log level (log, warn, error, info)
     * @param {Array<*>} args - Console arguments
     * @returns {void}
     */
    addLog(level, args) {
        const methodMap = {
            log: 'logInfo',
            info: 'logInfo',
            warn: 'logWarning',
            error: 'logError'
        };
        const normalizedMethod = methodMap[level] || 'logInfo';
        const payload = Array.isArray(args) ? args : [args];

        const logService = window.LogService;
        if (logService && typeof logService[normalizedMethod] === 'function') {
            logService[normalizedMethod]('console-manager', ...payload);
            return;
        }

        const log4js = window.log4js;
        if (!log4js || typeof log4js.getLogger !== 'function') return;
        const logger = log4js.getLogger('console-manager');
        const fallbackMethod = {
            logInfo: 'info',
            logWarning: 'warn',
            logError: 'error'
        }[normalizedMethod] || 'info';
        if (typeof logger[fallbackMethod] === 'function') {
            logger[fallbackMethod](...payload);
        }
    }

    /**
     * Flush pending DOM entries in batches to avoid jank
     * @public
     */
    flushPending() {
        this.#viewAdapter.flushPending();
    }

    /**
     * Clears all console output
     * @returns {void}
     * @description Clears log array and removes all DOM elements.
     *
     * @example
     * consoleManager.clearConsole();
     * // Console is now empty
     */
    clearConsole() {
        this.#logBuffer = [];
        this.#viewAdapter.clear();
        try {
            if (window.LogService && typeof window.LogService.logInfo === 'function') {
                window.LogService.logInfo('console-manager', 'Console output cleared');
            } else {
                window.log4js?.getLogger?.('console-manager')?.info?.('Console output cleared');
            }
        } catch (_) {}
    }

    /**
     * Saves console logs to downloadable text file
     * @returns {void}
     * @description Formats all captured logs and triggers browser download.
     * Filename format: macro-logs-YYYYMMDD-HHMMSS.txt
     *
     * TASK-032: Save Logs feature
     *
     * @example
     * consoleManager.saveLogsToFile();
     * // Downloads file with all console logs
     */
    saveLogsToFile() {
        const logs = this.#logBuffer || [];
        if (!logs || logs.length === 0) {
            window.debug?.info('ConsoleManager', 'No logs to save');
            return;
        }

        // Format logs for text file
        const formattedLogs = logs.map(log => {
            const timestamp = new Date(log.timestamp).toISOString().replace('T', ' ').split('.')[0];
            const level = (log.rawLevel || log.level || 'INFO').toUpperCase().padEnd(5);
            const category = log.category ? `[${log.category}] ` : '';
            const message = formatLogArgs(log.args);
            return `[${timestamp}] [${level}] ${category}${message}`;
        }).join('\n');

        // Generate filename with timestamp
        const now = new Date();
        const dateStr = now.toISOString().replace(/[-:]/g, '').replace('T', '-').split('.')[0];
        const filename = `macro-logs-${dateStr}.txt`;

        // Create blob and download
        const blob = new Blob([formattedLogs], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        window.debug?.info('ConsoleManager', 'Logs saved to file', { filename, logCount: logs.length });
    }

    /**
     * Toggles console visibility
     * @returns {void}
     * @description Shows or hides console panel, updates state, updates
     * toggle button icon, hides/shows drag handle, and notifies Monaco Editor to resize.
     *
     * BUGFIX-014: Changed to read actual DOM state instead of saved state to prevent
     * state desynchronization that caused toggle button to fail after first click.
     *
     * TASK-027: Updated to use external toggle button instead of internal button.
     * External button remains visible when console is hidden, fixing the core issue.
     *
     * @example
     * consoleManager.toggleConsole();
     * // Console visibility toggled
     */
    toggleConsole() {
        // BUGFIX-014: Read current actual DOM state instead of saved state
        // This prevents state desync when console visibility is modified elsewhere
        const newVisibility = this.#viewAdapter.togglePanel();

        // Update state to match DOM
        const state = this.#pluginState.getState();
        this.#pluginState.updateState({
            console: {
                ...state.console,
                isVisible: newVisibility
            }
        });

        // Notify Monaco to resize
        this.#notifyEditorResize();

        window.debug?.debug('ConsoleManager', 'Console visibility toggled (TASK-027: using external button)', { isVisible: newVisibility });
    }

    /**
     * Ensures console panel is visible without toggling unnecessarily.
     * @returns {void}
     */
    showConsole() {
        const state = this.#pluginState.getState && this.#pluginState.getState();
        const isVisible = !!(state && state.console && state.console.isVisible);
        if (!isVisible) {
            this.toggleConsole();
        }
    }

    /**
     * Cleans up console manager and restores original console methods
     * @returns {void}
     * @description Restores original console methods and removes event listeners.
     * Called when plugin is destroyed or reloaded.
     *
     * @example
     * consoleManager.destroy();
     * // Original console methods restored
     */
    destroy() {
        if (this.#logSubscription) {
            try { this.#logSubscription(); } catch (_) {}
            this.#logSubscription = null;
        }
        this.#logBuffer = [];
        this.#viewAdapter?.destroy?.();
        window.debug?.info('ConsoleManager', 'Console manager destroyed');
    }

    /**
     * Renders a single log entry to DOM
     * @private
     * @param {LogEntry} log - Log entry to render
     * @description Creates DOM element for log entry with appropriate
     * styling based on log level and appends to output container.
     */
    /**
     * Sets up resize drag handle functionality
     * @private
     * @description Sets up mouse event handlers for drag handle to allow
     * resizing console panel. Enforces min/max height constraints and
     * notifies Monaco Editor of height changes.
     */
    #setupResizeHandler() {
        // Bottom-console resize is disabled when no drag handle exists
        if (!this.#dragHandle) return;
        // Teardown any previous global resize listeners to prevent duplicates
        try { window.__ConsoleResizeTeardown?.() } catch (_) {}
        // Mouse down on drag handle
        this.#dragHandle.addEventListener('mousedown', (e) => {
            this.#isDragging = true;
            e.preventDefault();
            document.body.style.cursor = 'ns-resize';
            document.body.style.userSelect = 'none';
        });

        // Mouse move
        const onMouseMove = (e) => {
            if (!this.#isDragging) return;

            // Calculate new height
            const containerHeight = window.innerHeight;
            const newHeight = containerHeight - e.clientY;

            // Apply constraints
            const minHeight = MIN_CONSOLE_HEIGHT;
            const maxHeight = containerHeight * MAX_CONSOLE_HEIGHT_RATIO;
            const clampedHeight = Math.max(minHeight, Math.min(maxHeight, newHeight));

            // Update panel height
            this.#viewAdapter.setPanelHeight(clampedHeight);

            // Notify Monaco to resize
            this.#notifyEditorResize();

            // Save to state
            this.#saveHeight(clampedHeight);

            e.preventDefault();
        };

        // Mouse up
        const onMouseUp = () => {
            if (!this.#isDragging) return;
            this.#isDragging = false;
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
        // Expose teardown to allow hot-reload or re-init to clean global listeners
        window.__ConsoleResizeTeardown = function () {
            try { document.removeEventListener('mousemove', onMouseMove) } catch (_) {}
            try { document.removeEventListener('mouseup', onMouseUp) } catch (_) {}
            delete window.__ConsoleResizeTeardown
        }
    }

    /**
     * Sets up button event listeners
     * @private
     * @description DEPRECATED (TASK-026): Event listeners replaced with inline onclick
     * handlers for reliability. Buttons now use window.toggleConsole() and
     * window.clearConsole() global functions to prevent event listener loss
     * when DOM is rebuilt.
     *
     * This method is kept as a no-op for backward compatibility but does nothing.
     */
    #setupEventListeners() {
        // TASK-026: No longer needed - buttons use inline onclick handlers
        // Kept as no-op for backward compatibility
        // no-op
    }

    /**
     * Restores console state from PluginState
     * @private
     * @description Restores height and visibility from persisted state,
     * and sets correct initial button icon and drag handle visibility.
     *
     * TASK-027: Updated to use external toggle button instead of internal button.
     */
    #restoreState() {
        const state = this.#pluginState.getState();
        const consoleState = state.console;

        if (consoleState) {
            // Restore height
            const height = consoleState.height || DEFAULT_CONSOLE_HEIGHT;
            this.#viewAdapter.setPanelHeight(height);

            // Restore visibility
            const isVisible = consoleState.isVisible !== undefined ? consoleState.isVisible : true;
            this.#viewAdapter.setPanelVisible(isVisible);

            try {
                if (window.LogService && typeof window.LogService.logDebug === 'function') {
                    window.LogService.logDebug('console-manager', 'Console state restored', { height, isVisible });
                } else {
                    window.log4js?.getLogger?.('console-manager')?.debug?.('Console state restored', { height, isVisible });
                }
            } catch (_) {}
        }
    }

    /**
     * Saves console height to state
     * @private
     * @param {number} height - Height in pixels
     * @description Updates PluginState with new console height.
     */
    #saveHeight(height) {
        const state = this.#pluginState.getState();
        this.#pluginState.updateState({
            console: {
                ...state.console,
                height
            }
        });
    }

    /**
     * Notifies Monaco Editor to resize
     * @private
     * @description Calls Monaco Editor layout() method to adjust to new
     * available space when console height changes.
     */
    #notifyEditorResize() {
        if (window.editor && window.editor.layout) {
            setTimeout(() => {
                window.editor.layout();
            }, 10);
        }
    }

}

// =============================================================================
// 6. API ENDPOINTS AND ROUTES
// =============================================================================
// N/A - This is a client-side UI module

// =============================================================================
// 7. INITIALIZATION AND STARTUP
// =============================================================================
// Export for global access (legacy compatibility)
if (typeof window !== 'undefined') {
    window.ConsoleManager = ConsoleManager;

    /**
     * Global function to toggle console visibility
     * TASK-026: Required for inline onclick handlers following CLAUDE.md pattern
     * @global
     * @function window.toggleConsole
     * @description Toggles console panel visibility (show/hide). Uses global
     * window.consoleManager instance created by MacrosPluginController.
     *
     * @example
     * // Called from HTML button:
     * <button onclick="window.toggleConsole()">Toggle Console</button>
     *
     * // Or programmatically:
     * window.toggleConsole();
     */
    window.toggleConsole = function() {
        if (window.consoleManager && typeof window.consoleManager.toggleConsole === 'function') {
            window.consoleManager.toggleConsole();
        } else {
            console.warn('ConsoleManager not initialized or toggleConsole method not available');
        }
    };

    /**
     * Global function to clear console output
     * TASK-026: Required for inline onclick handlers following CLAUDE.md pattern
     * @global
     * @function window.clearConsole
     * @description Clears all console output. Uses global window.consoleManager
     * instance created by MacrosPluginController.
     *
     * @example
     * // Called from HTML button:
     * <button onclick="window.clearConsole()">Clear Console</button>
     *
     * // Or programmatically:
     * window.clearConsole();
     */
    window.clearConsole = function() {
        if (window.consoleManager && typeof window.consoleManager.clearConsole === 'function') {
            window.consoleManager.clearConsole();
        } else {
            console.warn('ConsoleManager not initialized or clearConsole method not available');
        }
    };

    /**
     * Global function to save console logs to file
     * TASK-032: Save Logs feature
     * @global
     * @function window.saveConsoleLogs
     * @description Saves all captured console logs to downloadable text file.
     * Uses global window.consoleManager instance created by MacrosPluginController.
     *
     * @example
     * // Called from HTML button:
     * <button onclick="window.saveConsoleLogs()">Save Logs</button>
     *
     * // Or programmatically:
     * window.saveConsoleLogs();
     */
    window.saveConsoleLogs = function() {
        if (window.consoleManager && typeof window.consoleManager.saveLogsToFile === 'function') {
            window.consoleManager.saveLogsToFile();
        } else {
            console.warn('ConsoleManager not initialized or saveLogsToFile method not available');
        }
    };

    /**
     * Global helper to ensure console panel is visible.
     * Used by ErrorPopupManager "Details" action to navigate users to logs.
     */
    window.showConsole = function() {
        if (window.consoleManager && typeof window.consoleManager.showConsole === 'function') {
            window.consoleManager.showConsole();
        } else if (window.consoleManager && typeof window.consoleManager.toggleConsole === 'function') {
            window.consoleManager.toggleConsole();
        } else {
            console.warn('ConsoleManager not initialized or showConsole method not available');
        }
    };
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ConsoleManager;
}

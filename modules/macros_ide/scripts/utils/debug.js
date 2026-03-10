/**
 * @fileoverview Debug logging utility with configurable levels and module filtering
 * @description Centralized debug logging system with URL parameter and localStorage support
 * @module DebugLogger
 * @version 2.3.0
 */

/**
 * Debug logging utility with level-based filtering
 * @class DebugLogger
 * @description Provides configurable debug logging with ERROR/WARN/INFO/DEBUG/TRACE levels and module filtering
 */
class DebugLogger {
    /** @static @type {Object} Debug level constants */
    static LEVELS = {
        ERROR: 0,   // Always shown
        WARN: 1,    // Warnings and above
        INFO: 2,    // General info and above
        DEBUG: 3,   // Detailed debug info
        TRACE: 4    // Everything including trace
    };

    /** @private @type {boolean} Debug mode enabled flag */
    #isDebugMode = false;
    /** @private @type {number} Current debug level */
    #debugLevel = DebugLogger.LEVELS.ERROR;
    /** @private @type {Set<string>} Enabled module names */
    #enabledModules = new Set();
    /** @private @type {Array} Log history entries */
    #logHistory = [];
    /** @private @type {number} Maximum history size */
    #maxHistorySize = 1000;
    /** @private @type {Map<string, {count:number, windowStart:number, lastWarn:number}>} Loop detection tracker */
    #loopTracker = new Map();
    /** @private @type {number} Loop detection window in milliseconds */
    #loopWindowMs = 2000;
    /** @private @type {number} Loop detection threshold within the window */
    #loopThreshold = 12;
    /** @private @type {number} Cooldown between loop warnings */
    #loopCooldownMs = 5000;

    constructor() {
        this.#initializeDebugMode();
    }

    /**
     * Initialize debug mode from URL parameters or localStorage
     * @private
     */
    #initializeDebugMode() {
        try {
            // Check URL parameters first
            const urlParams = new URLSearchParams(window.location.search);
            const debugParam = urlParams.get('debug');
            const debugLevel = urlParams.get('debugLevel');
            const debugModules = urlParams.get('debugModules');
            
            // Check localStorage
            const storedDebug = localStorage.getItem('macros-debug-mode');
            const storedLevel = localStorage.getItem('macros-debug-level');
            const storedModules = localStorage.getItem('macros-debug-modules');
            
            // Set debug mode
            this.#isDebugMode = debugParam === 'true' || storedDebug === 'true';
            
            // Set debug level
            if (debugLevel && DebugLogger.LEVELS.hasOwnProperty(debugLevel.toUpperCase())) {
                this.#debugLevel = DebugLogger.LEVELS[debugLevel.toUpperCase()];
            } else if (storedLevel) {
                this.#debugLevel = parseInt(storedLevel) || DebugLogger.LEVELS.ERROR;
            } else {
                this.#debugLevel = this.#isDebugMode ? DebugLogger.LEVELS.DEBUG : DebugLogger.LEVELS.ERROR;
            }
            
            // Set enabled modules
            if (debugModules) {
                this.#enabledModules = new Set(debugModules.split(',').map(m => m.trim()));
            } else if (storedModules) {
                this.#enabledModules = new Set(JSON.parse(storedModules));
            } else if (this.#isDebugMode) {
                // Enable all modules in debug mode
                this.#enabledModules = new Set(['*']);
            }
            
            // Log initialization if debug mode is on
            if (this.#isDebugMode) {
                this.#logInternal('info', `[DEBUG] Debug mode initialized - Level: ${this.#getLevelName(this.#debugLevel)}, Modules: ${Array.from(this.#enabledModules).join(', ')}`);
            }
        } catch (error) {
            this.#logInternal('error', '[DEBUG] Failed to initialize debug mode:', error);
        }
    }

    /**
     * Gets the name of a debug level
     * @param {number} level - Debug level
     * @returns {string} Level name
     * @private
     */
    #getLevelName(level) {
        return Object.keys(DebugLogger.LEVELS).find(key => DebugLogger.LEVELS[key] === level) || 'UNKNOWN';
    }

    /**
     * Checks if logging is enabled for the given level and module
     * @param {number} level - Log level
     * @param {string} module - Module name
     * @returns {boolean} True if logging is enabled
     * @private
     */
    #shouldLog(level, module) {
        // Always show errors
        if (level === DebugLogger.LEVELS.ERROR) return true;
        
        // Check if debug mode is enabled
        if (!this.#isDebugMode) return false;
        
        // Check if level is enabled
        if (level > this.#debugLevel) return false;
        
        // Check if module is enabled
        if (this.#enabledModules.has('*')) return true;
        if (this.#enabledModules.has(module)) return true;
        
        return false;
    }

    /**
     * Formats a log message with timestamp and module info
     * @param {number} level - Log level
     * @param {string} module - Module name
     * @param {string} message - Log message
     * @returns {string} Formatted message
     * @private
     */
    #formatMessage(level, module, message) {
        const timestamp = new Date().toISOString().split('T')[1].split('.')[0];
        const levelName = this.#getLevelName(level);
        return `[${timestamp}][${levelName}][${module}] ${message}`;
    }

    /**
     * Adds a log entry to history
     * @param {number} level - Log level
     * @param {string} module - Module name
     * @param {string} message - Log message
     * @param {Array} args - Additional arguments
     * @private
     */
    #addToHistory(level, module, message, args) {
        const entry = {
            timestamp: Date.now(),
            level,
            module,
            message,
            args: args.length > 0 ? args : null
        };
        
        this.#logHistory.push(entry);
        
        // Keep history size manageable
        if (this.#logHistory.length > this.#maxHistorySize) {
            this.#logHistory = this.#logHistory.slice(-this.#maxHistorySize);
        }

        this.#checkForLoop(entry);
    }

    /**
     * Map internal level numbers to log4js logger method names
     * @param {number} level
     * @returns {string}
     * @private
     */
    #logMethodForLevel(level) {
        switch (level) {
            case DebugLogger.LEVELS.ERROR:
                return 'error';
            case DebugLogger.LEVELS.WARN:
                return 'warn';
            case DebugLogger.LEVELS.INFO:
                return 'info';
            case DebugLogger.LEVELS.DEBUG:
                return 'debug';
            case DebugLogger.LEVELS.TRACE:
                return 'trace';
            default:
                return 'info';
        }
    }

    /**
     * Detect potential log loops (high-frequency identical messages)
     * @param {{timestamp:number,module:string,message:string,level:number,args:Array|null}} entry
     * @private
     */
    #checkForLoop(entry) {
        if (!this.#isDebugMode) return;

        try {
            const baseMessage = typeof entry.message === 'string'
                ? entry.message
                : JSON.stringify(entry.message);
            const key = `${entry.module || 'default'}::${baseMessage}`;
            const now = entry.timestamp;
            let state = this.#loopTracker.get(key);

            if (!state || (now - state.windowStart) > this.#loopWindowMs) {
                state = {
                    count: 0,
                    windowStart: now,
                    lastWarn: 0
                };
            }

            state.count += 1;

            if (
                state.count >= this.#loopThreshold &&
                (now - state.lastWarn) > this.#loopCooldownMs
            ) {
                const duration = Math.max(now - state.windowStart, 1);
                const perSecond = Math.round((state.count / duration) * 1000);
                this.#emitLoopWarning(entry, state.count, duration, perSecond);
                state.lastWarn = now;
                state.windowStart = now;
                state.count = 0;
            }

            // Prevent unbounded growth by trimming occasionally
            if (this.#loopTracker.size > 500) {
                this.#loopTracker.clear();
            } else {
                this.#loopTracker.set(key, state);
            }
        } catch (error) {
            this.#logInternal('error', '[DEBUG] Loop detector error:', error);
        }
    }

    /**
     * Emit a warning about a detected log loop
     * @param {{module:string,message:string,level:number,args:Array|null}} entry
     * @param {number} count
     * @param {number} durationMs
     * @param {number} perSecond
     * @private
     */
    #emitLoopWarning(entry, count, durationMs, perSecond) {
        try {
            const moduleName = entry.module || 'default';
            const levelName = this.#getLevelName(entry.level);
            const summary = `[DEBUG] Potential log loop detected in module "${moduleName}" (level ${levelName}) — ${count} identical entries in ${durationMs}ms (~${perSecond}/s).`;
            const context = {
                module: moduleName,
                message: entry.message,
                args: entry.args || undefined,
                count,
                durationMs,
                perSecond
            };
            this.#logInternal('warn', summary, context);
        } catch (error) {
            this.#logInternal('error', '[DEBUG] Failed to emit loop warning:', error);
        }
    }

    #logServiceMethodForLevel(level) {
        switch (level) {
            case DebugLogger.LEVELS.ERROR:
                return 'logError';
            case DebugLogger.LEVELS.WARN:
                return 'logWarning';
            case DebugLogger.LEVELS.INFO:
                return 'logInfo';
            case DebugLogger.LEVELS.DEBUG:
                return 'logDebug';
            case DebugLogger.LEVELS.TRACE:
                return 'logTrace';
            default:
                return null;
        }
    }

    /**
     * Emit internal diagnostics using log4js when available
     * @param {'trace'|'debug'|'info'|'warn'|'error'} levelName
     * @param {string} message
     * @param {...any} args
     * @private
     */
    #logInternal(levelName, message, ...args) {
        try {
            const logService = window.LogService;
            if (logService && typeof logService.setLevel === 'function') {
                logService.setLevel('ERROR', 'debug-internal');
                const serviceMethod = {
                    trace: 'logTrace',
                    debug: 'logDebug',
                    info: 'logInfo',
                    warn: 'logWarning',
                    error: 'logError'
                }[levelName];
                if (serviceMethod && typeof logService[serviceMethod] === 'function') {
                    logService[serviceMethod]('debug-internal', message, ...args);
                    return;
                }
            }

            const log4js = window.log4js;
            if (log4js && typeof log4js.setCategoryLevel === 'function') {
                log4js.setCategoryLevel('debug-internal', 'ERROR');
            }
            const logger = log4js && typeof log4js.getLogger === 'function'
                ? log4js.getLogger('debug-internal')
                : null;
            if (logger && typeof logger[levelName] === 'function') {
                logger[levelName](message, ...args);
                return;
            }
        } catch (_) {}

        const fallback = (() => {
            switch (levelName) {
                case 'error': return console.error;
                case 'warn': return console.warn;
                case 'debug': return console.debug || console.log;
                case 'trace': return console.trace || console.log;
                case 'info':
                default: return console.log;
            }
        })();
        try {
            fallback.call(console, message, ...args);
        } catch (_) {}
    }

    /**
     * Generic log method
     * @param {number} level - Log level
     * @param {string} module - Module name
     * @param {string} message - Log message
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, module, message, ...args) {
        if (!this.#shouldLog(level, module)) return;
        
        this.#addToHistory(level, module, message, args);

        const method = this.#logMethodForLevel(level);
        const targetModule = module || 'debug';
        const serviceMethod = this.#logServiceMethodForLevel(level);
        try {
            const logService = window.LogService;
            if (logService && typeof logService.setLevel === 'function') {
                const thresholdLevel = this.#isDebugMode ? this.#debugLevel : DebugLogger.LEVELS.ERROR;
                const thresholdName = this.#getLevelName(thresholdLevel);
                logService.setLevel(thresholdName, targetModule);
                if (serviceMethod && typeof logService[serviceMethod] === 'function') {
                    logService[serviceMethod](targetModule, message, ...args);
                    return;
                }
            }

            const log4js = window.log4js;
            if (log4js && typeof log4js.setCategoryLevel === 'function') {
                const thresholdLevel = this.#isDebugMode ? this.#debugLevel : DebugLogger.LEVELS.ERROR;
                const thresholdName = this.#getLevelName(thresholdLevel);
                log4js.setCategoryLevel(targetModule, thresholdName);
            }
            const logger = log4js && typeof log4js.getLogger === 'function'
                ? log4js.getLogger(targetModule)
                : null;
            if (logger && typeof logger[method] === 'function') {
                logger[method](message, ...args);
                return;
            }
        } catch (_) {}

        const formattedMessage = this.#formatMessage(level, targetModule, message);
        switch (level) {
            case DebugLogger.LEVELS.ERROR:
                console.error(formattedMessage, ...args);
                return;
            case DebugLogger.LEVELS.WARN:
                console.warn(formattedMessage, ...args);
                return;
            case DebugLogger.LEVELS.INFO:
                console.info(formattedMessage, ...args);
                return;
            case DebugLogger.LEVELS.DEBUG:
            case DebugLogger.LEVELS.TRACE:
            default:
                console.log(formattedMessage, ...args);
        }
    }

    /**
     * Log error message (always shown)
     * @param {string} module - Module name
     * @param {string} message - Error message
     * @param {...any} args - Additional arguments
     */
    error(module, message, ...args) {
        this.#log(DebugLogger.LEVELS.ERROR, module, message, ...args);
    }

    /**
     * Log warning message
     * @param {string} module - Module name
     * @param {string} message - Warning message
     * @param {...any} args - Additional arguments
     */
    warn(module, message, ...args) {
        this.#log(DebugLogger.LEVELS.WARN, module, message, ...args);
    }

    /**
     * Log info message
     * @param {string} module - Module name
     * @param {string} message - Info message
     * @param {...any} args - Additional arguments
     */
    info(module, message, ...args) {
        this.#log(DebugLogger.LEVELS.INFO, module, message, ...args);
    }

    /**
     * Log debug message
     * @param {string} module - Module name
     * @param {string} message - Debug message
     * @param {...any} args - Additional arguments
     */
    debug(module, message, ...args) {
        this.#log(DebugLogger.LEVELS.DEBUG, module, message, ...args);
    }

    /**
     * Log trace message
     * @param {string} module - Module name
     * @param {string} message - Trace message
     * @param {...any} args - Additional arguments
     */
    trace(module, message, ...args) {
        this.#log(DebugLogger.LEVELS.TRACE, module, message, ...args);
    }

    /**
     * Enable or disable debug mode
     * @param {boolean} enabled - Whether to enable debug mode
     * @param {number} [level] - Debug level to set
     */
    setDebugMode(enabled, level) {
        this.#isDebugMode = enabled;
        if (level !== undefined) {
            this.#debugLevel = level;
        }
        
        // Store in localStorage
        localStorage.setItem('macros-debug-mode', enabled.toString());
        if (level !== undefined) {
            localStorage.setItem('macros-debug-level', level.toString());
        }
        
        this.#logInternal('info', `[DEBUG] Debug mode ${enabled ? 'enabled' : 'disabled'}${level !== undefined ? ` at level ${this.#getLevelName(level)}` : ''}`);
    }

    /**
     * Set enabled modules for debugging
     * @param {Array<string>} modules - Array of module names ('*' for all)
     */
    setEnabledModules(modules) {
        this.#enabledModules = new Set(modules);
        localStorage.setItem('macros-debug-modules', JSON.stringify(Array.from(this.#enabledModules)));
        this.#logInternal('info', `[DEBUG] Debug modules set to: ${Array.from(this.#enabledModules).join(', ')}`);
    }

    /**
     * Get current debug configuration
     * @returns {Object} Debug configuration
     */
    getConfig() {
        return {
            isDebugMode: this.#isDebugMode,
            debugLevel: this.#debugLevel,
            debugLevelName: this.#getLevelName(this.#debugLevel),
            enabledModules: Array.from(this.#enabledModules),
            logHistorySize: this.#logHistory.length
        };
    }

    /**
     * Get log history
     * @param {number} [limit] - Maximum number of entries to return
     * @returns {Array} Log history entries
     */
    getHistory(limit) {
        const history = this.#logHistory.slice();
        return limit ? history.slice(-limit) : history;
    }

    /**
     * Clear log history
     */
    clearHistory() {
        this.#logHistory = [];
        this.#logInternal('info', '[DEBUG] Log history cleared');
    }

    /**
     * Export logs as text
     * @returns {string} Formatted log text
     */
    exportLogs() {
        return this.#logHistory.map(entry => {
            const timestamp = new Date(entry.timestamp).toISOString();
            const levelName = this.#getLevelName(entry.level);
            let line = `${timestamp} [${levelName}][${entry.module}] ${entry.message}`;
            if (entry.args) {
                line += ' ' + entry.args.map(arg => 
                    typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
                ).join(' ');
            }
            return line;
        }).join('\n');
    }
}

// Create global debug logger instance
const debugLogger = new DebugLogger();

// IMPORTANT: Global registration for window.debug API
if (typeof window !== 'undefined') {
    window.DebugLogger = DebugLogger;
    window.debugLogger = debugLogger;
    
    // Add convenient global debug functions
    window.debug = {
        // Debug level constants
        LEVELS: DebugLogger.LEVELS,
        
        // Logging functions
        error: (module, message, ...args) => debugLogger.error(module, message, ...args),
        warn: (module, message, ...args) => debugLogger.warn(module, message, ...args),
        info: (module, message, ...args) => debugLogger.info(module, message, ...args),
        debug: (module, message, ...args) => debugLogger.debug(module, message, ...args),
        trace: (module, message, ...args) => debugLogger.trace(module, message, ...args),
        
        // Configuration functions
        setMode: (enabled, level) => debugLogger.setDebugMode(enabled, level),
        setModules: (modules) => debugLogger.setEnabledModules(modules),
        config: () => debugLogger.getConfig(),
        
        // History functions
        history: (limit) => debugLogger.getHistory(limit),
        clear: () => debugLogger.clearHistory(),
        export: () => debugLogger.exportLogs(),
        
        // Helper function to show usage
        help: () => {
            debugLogger.info('DebugHelp', `
Debug System Usage:
==================

Enable debug mode:
  debug.setMode(true, debug.LEVELS.DEBUG)

Set debug level:
  debug.LEVELS.ERROR   (0) - Only errors
  debug.LEVELS.WARN    (1) - Warnings and above  
  debug.LEVELS.INFO    (2) - Info and above
  debug.LEVELS.DEBUG   (3) - Debug and above
  debug.LEVELS.TRACE   (4) - Everything

Enable modules:
  debug.setModules(['*'])                           // All modules
  debug.setModules(['MacroManager', 'MacroTree'])   // Specific modules

View config and logs:
  debug.config()        // Current configuration
  debug.history(50)     // Last 50 log entries  
  debug.clear()         // Clear log history
  debug.export()        // Export all logs as text

Current config:
`, debugLogger.getConfig());
        }
    };
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { DebugLogger, debugLogger };
}

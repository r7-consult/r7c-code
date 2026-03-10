/**
 * @fileoverview VBA Logger - Configurable logging for VBA extraction (TASK-061)
 * @description Professional log level system: DEBUG, INFO, WARN, ERROR
 * Default level: INFO (suppresses DEBUG spam while preserving important logs)
 *
 * Usage:
 * - VBALogger.debug('Detailed algorithm steps...') // Suppressed by default
 * - VBALogger.info('High-level progress...')        // Shows by default
 * - VBALogger.warn('Recoverable issue...')          // Shows by default
 * - VBALogger.error('Fatal error:', error)          // Always shows
 *
 * Enable debug mode via browser console:
 * - VBALogger.setLevel('DEBUG')  // Show all logs
 * - VBALogger.setLevel('INFO')   // Default (suppress DEBUG)
 * - VBALogger.setLevel('WARN')   // Only warnings and errors
 * - VBALogger.setLevel('ERROR')  // Only errors
 *
 * @module utils/vba-logger
 * @author R7 Team
 * @version 1.0.0
 * @since TASK-061
 */

/**
 * VBALogger - Configurable logging system for VBA operations
 * @class
 */
class VBALogger {
    /**
     * Log levels (numeric for comparison)
     * @constant {Object}
     */
    static LEVELS = {
        DEBUG: 0,  // Detailed algorithm steps, trials, candidates (suppressed by default)
        INFO: 1,   // High-level progress, results, stage transitions
        WARN: 2,   // Recoverable issues, fallbacks, validation warnings
        ERROR: 3   // Fatal errors, extraction failures (always shown)
    };

    /**
     * Current log level (default: INFO)
     * @private
     * @type {number}
     */
    static #currentLevel = VBALogger.LEVELS.INFO;

    /**
     * Log debug message (suppressed by default)
     * Use for: Algorithm details, encoding trials, candidate scoring, per-offset analysis
     * @param {...any} args - Arguments to log
     */
    static debug(...args) {
        if (this.#currentLevel <= this.LEVELS.DEBUG) {
            console.log('[VBA:DEBUG]', ...args);
        }
    }

    /**
     * Log informational message (shown by default)
     * Use for: High-level progress, successful operations, stage completion
     * @param {...any} args - Arguments to log
     */
    static info(...args) {
        if (this.#currentLevel <= this.LEVELS.INFO) {
            console.log('[VBA:INFO]', ...args);
        }
    }

    /**
     * Log warning message (shown by default)
     * Use for: Recoverable issues, missing data with fallback, validation warnings
     * @param {...any} args - Arguments to log
     */
    static warn(...args) {
        if (this.#currentLevel <= this.LEVELS.WARN) {
            console.warn('[VBA:WARN]', ...args);
        }
    }

    /**
     * Log error message (always shown)
     * Use for: Fatal errors, extraction failures, decompression errors
     * @param {...any} args - Arguments to log
     */
    static error(...args) {
        console.error('[VBA:ERROR]', ...args);
    }

    /**
     * Set log level
     * @param {string} level - Level name: 'DEBUG', 'INFO', 'WARN', 'ERROR'
     * @example
     * VBALogger.setLevel('DEBUG');  // Enable all logs
     * VBALogger.setLevel('INFO');   // Default (suppress DEBUG)
     * VBALogger.setLevel('WARN');   // Only warnings and errors
     * VBALogger.setLevel('ERROR');  // Only errors
     */
    static setLevel(level, options = {}) {
        if (typeof level !== 'string') {
            console.warn(`[VBALogger] Invalid level: ${level}. Valid levels: DEBUG, INFO, WARN, ERROR`);
            return;
        }
        const upperLevel = level.trim().toUpperCase();
        if (this.LEVELS[upperLevel] !== undefined) {
            this.#currentLevel = this.LEVELS[upperLevel];
            if (!options?.silent && upperLevel !== 'ERROR') {
                const method = upperLevel === 'WARN' ? 'warn' : 'info';
                const fn = typeof console[method] === 'function' ? console[method] : console.log;
                fn?.call(console, `[VBALogger] Log level set to: ${upperLevel}`);
            }
        } else {
            console.warn(`[VBALogger] Invalid level: ${level}. Valid levels: DEBUG, INFO, WARN, ERROR`);
        }
    }

    /**
     * Get current log level name
     * @returns {string} Current level name
     */
    static getLevel() {
        return Object.keys(this.LEVELS).find(key => this.LEVELS[key] === this.#currentLevel) || 'INFO';
    }

    /**
     * Check if debug logging is enabled
     * @returns {boolean} True if DEBUG level is active
     */
    static isDebugEnabled() {
        return this.#currentLevel <= this.LEVELS.DEBUG;
    }

    /**
     * Check if info logging is enabled
     * @returns {boolean} True if INFO level or lower is active
     */
    static isInfoEnabled() {
        return this.#currentLevel <= this.LEVELS.INFO;
    }
}

// Global export for legacy compatibility
if (typeof window !== 'undefined') {
    if (typeof window.__MacrosPendingLogLevel === 'string') {
        try {
            const raw = String(window.__MacrosPendingLogLevel).trim().toUpperCase()
            const mapped = ({
                OFF: 'ERROR',
                FATAL: 'ERROR',
                ERROR: 'ERROR',
                WARN: 'WARN',
                INFO: 'INFO',
                DEBUG: 'DEBUG',
                TRACE: 'DEBUG',
                ALL: 'DEBUG'
            })[raw] || raw
            VBALogger.setLevel(mapped, { silent: true });
        } catch (_) {}
    }
    window.VBALogger = VBALogger;

    const isDeveloperMode = (() => {
        try {
            return localStorage.getItem('developerMode') === 'true';
        } catch (_) {
            return false;
        }
    })();
    const shouldAnnounce = isDeveloperMode && window.__VBALoggerAnnounced !== true;

    if (shouldAnnounce && VBALogger.isInfoEnabled()) {
        try {
            window.__VBALoggerAnnounced = true;
            console.log(`[VBALogger] Initialized with level: ${VBALogger.getLevel()}`);
            console.log('[VBALogger] To enable debug logs, run: VBALogger.setLevel("DEBUG")');
        } catch (_) {}
    }
}

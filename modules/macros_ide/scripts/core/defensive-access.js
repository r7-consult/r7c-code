/**
 * @fileoverview Defensive Access Helper for Global Dependencies
 * @description Provides 4-level defensive checking for global window dependencies
 * with comprehensive error handling and fallback support. Prevents runtime errors
 * from undefined global variables while maintaining observable error patterns.
 *
 * Standard: Advanced Dependency Management Patterns (4-level defensive checking)
 *
 * 4-Level Defensive Checking:
 * - Level 1: Check existence (window[dep] defined and truthy)
 * - Level 2: Execute operation (try/catch wrapper)
 * - Level 3: Validate result (check for null/undefined return)
 * - Level 4: Handle runtime errors (log and return fallback)
 *
 * @module core/defensive-access
 * @version 2.3.0
 * @see Advanced Dependency Management Patterns (4-level defensive checking for global dependencies)
 * @author R7 Team
 */

/**
 * @class DefensiveAccess
 * @description Utility class for safely accessing global window dependencies with
 * comprehensive 4-level defensive checking. Prevents runtime errors from undefined
 * globals while providing observable logging for debugging initialization issues.
 *
 * Use Cases:
 * - Access manager instances (window.macroManager, window.pluginState)
 * - Call global functions (window.onItemClick, window.runCurrentMacro)
 * - Read global state (window.editor, window.macroTreeManager)
 *
 * Benefits:
 * - Prevents "Cannot read property of undefined" errors
 * - Provides consistent error handling across codebase
 * - Enables graceful degradation with fallback values
 * - Observable logging for debugging initialization order
 *
 * @example
 * // Safe manager access with fallback
 * const macros = DefensiveAccess.safelyAccessDependency(
 *   'macroManager',
 *   (manager) => manager.getUserMacros(),
 *   [],
 *   'MacroTree'
 * );
 *
 * // Safe function call with fallback
 * const result = DefensiveAccess.safelyAccessDependency(
 *   'pluginState',
 *   (state) => state.getState(),
 *   { currentMode: 1 },
 *   'UIGlobal'
 * );
 */
class DefensiveAccess {
    /**
     * Safely access global dependency with comprehensive error handling
     * @static
     * @param {string} dependencyName - Name of window property (e.g., 'macroManager')
     * @param {Function} operation - Operation to perform with dependency
     * @param {*} fallbackValue - Value to return if dependency unavailable or operation fails
     * @param {string} context - Context identifier for logging (module name)
     * @returns {*} Operation result or fallback value
     * @description Implements 4-level defensive checking pattern:
     * 1. Existence: Checks if window[dependencyName] exists and is truthy
     * 2. Execution: Executes operation(dependency) with try/catch
     * 3. Validation: Checks if result is null/undefined
     * 4. Error Handling: Catches runtime errors and returns fallback
     *
     * All failures are logged with context for debugging. Returns fallback value
     * for any failure mode (missing, null result, runtime error).
     *
     * @example
     * // Access manager method safely
     * const state = DefensiveAccess.safelyAccessDependency(
     *   'pluginState',
     *   (state) => state.getState(),
     *   { currentMode: 1, userMacros: { array: [], current: -1 } },
     *   'MacroTree.updateUI'
     * );
     *
     * // Access editor safely
     * const editorValue = DefensiveAccess.safelyAccessDependency(
     *   'editor',
     *   (editor) => editor.getValue(),
     *   '',
     *   'EditorSync'
     * );
     *
     * // Call global function safely
     * DefensiveAccess.safelyAccessDependency(
     *   'macroTreeManager',
     *   (manager) => manager.updateMacrosMenu(),
     *   undefined,
     *   'MacroManager.save'
     * );
     */
    static safelyAccessDependency(dependencyName, operation, fallbackValue, context) {
        // Level 1: Check existence - is dependency defined and truthy?
        if (typeof window[dependencyName] === 'undefined' || !window[dependencyName]) {
            console.warn(`⚠️  [DefensiveAccess:${context}] ${dependencyName} not available, using fallback`);
            window.debug?.warn('DefensiveAccess', `${context}: ${dependencyName} not available`);
            return fallbackValue;
        }

        try {
            // Level 2: Execute operation - call with dependency reference
            const result = operation(window[dependencyName]);

            // Level 3: Validate result - check for undefined (null is valid)
            // NOTE: null is a valid return value; only undefined suggests operation failed
            if (result === undefined) {
                console.warn(`⚠️  [DefensiveAccess:${context}] ${dependencyName} operation returned undefined, using fallback`);
                window.debug?.warn('DefensiveAccess', `${context}: ${dependencyName} operation returned undefined`);
                return fallbackValue;
            }

            return result;
        } catch (error) {
            // Level 4: Handle runtime errors - log and return fallback
            console.error(`❌ [DefensiveAccess:${context}] Error accessing ${dependencyName}:`, error);
            window.debug?.error('DefensiveAccess', `${context}: Error accessing ${dependencyName}`, { error });
            return fallbackValue;
        }
    }

    /**
     * Check if dependency is available without executing operation
     * @static
     * @param {string} dependencyName - Name of window property to check
     * @returns {boolean} True if dependency exists and is truthy
     * @description Lightweight check for dependency availability. Useful for
     * conditional logic without triggering operations or logging.
     *
     * @example
     * if (DefensiveAccess.isDependencyAvailable('macroManager')) {
     *   // Safe to call window.macroManager methods
     *   window.macroManager.loadUserMacros();
     * } else {
     *   console.warn('MacroManager not initialized yet');
     * }
     */
    static isDependencyAvailable(dependencyName) {
        return typeof window[dependencyName] !== 'undefined' && window[dependencyName] !== null;
    }

    /**
     * Wait for dependency to become available with timeout
     * @static
     * @async
     * @param {string} dependencyName - Name of window property to wait for
     * @param {number} [timeout=5000] - Timeout in milliseconds (default: 5000ms)
     * @param {number} [checkInterval=50] - Check interval in milliseconds (default: 50ms)
     * @returns {Promise<Object>} Resolved with dependency when available
     * @throws {Error} When timeout is reached before dependency available
     * @description Polls for dependency availability with configurable timeout and interval.
     * Useful during initialization when dependencies load asynchronously.
     *
     * @example
     * // Wait for MacroManager with 3-second timeout
     * try {
     *   const macroManager = await DefensiveAccess.waitForDependency('macroManager', 3000);
     *   await macroManager.loadUserMacros();
     * } catch (error) {
     *   console.error('MacroManager failed to load:', error);
     * }
     */
    static async waitForDependency(dependencyName, timeout = 5000, checkInterval = 50) {
        const startTime = Date.now();

        return new Promise((resolve, reject) => {
            const check = () => {
                // Check if dependency is available
                if (this.isDependencyAvailable(dependencyName)) {
                    console.log(`✅ [DefensiveAccess] ${dependencyName} is now available`);
                    resolve(window[dependencyName]);
                    return;
                }

                // Check timeout
                if (Date.now() - startTime > timeout) {
                    const errorMsg = `Timeout waiting for ${dependencyName} after ${timeout}ms`;
                    console.error(`❌ [DefensiveAccess] ${errorMsg}`);
                    reject(new Error(errorMsg));
                    return;
                }

                // Schedule next check
                setTimeout(check, checkInterval);
            };

            // Start checking
            check();
        });
    }
}

// Export to window for global access
if (typeof window !== 'undefined') {
    window.DefensiveAccess = DefensiveAccess;
    console.log('✅ [DefensiveAccess] Exported to window');
    window.debug?.info('DefensiveAccess', 'DefensiveAccess helper loaded and exported');
}

// Modern module export (for future ES6 module migration)
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DefensiveAccess;
}

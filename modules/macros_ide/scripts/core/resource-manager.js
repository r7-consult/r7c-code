/**
 * ADR References:
 * - ADR-004-resource-lifecycle-management
 * - ADR-026-plugin-architecture
 *
 * @fileoverview Resource Lifecycle Management for Memory Leak Prevention
 * @description Centralized resource tracking and cleanup to prevent memory leaks
 * from event listeners, timers, Monaco Editor instances, and OnlyOffice API callbacks.
 *
 * Standard: Defensive Programming Standards (Resource Lifecycle Management)
 *
 * Resource Types Managed:
 * - Event Listeners (addEventListener cleanup)
 * - Timers (setTimeout, setInterval cleanup)
 * - Monaco Editor Instances (dispose() calls)
 * - OnlyOffice API Callbacks (handler removal)
 * - Custom Resources (user-defined cleanup)
 *
 * Architecture:
 * - Centralized tracking with Set-based storage
 * - Automatic cleanup on beforeunload event
 * - Individual resource unregister support
 * - Error-tolerant cleanup (one failure doesn't block others)
 *
 * @module core/resource-manager
 * @version 2.3.0
 * @see Defensive Programming Standards (Memory leak prevention through resource lifecycle management)
 * @author R7 Team
 */

/**
 * @class ResourceManager
 * @description Centralized resource lifecycle management to prevent memory leaks.
 * Tracks resources (event listeners, timers, instances) and ensures proper cleanup
 * on page unload or manual disposal.
 *
 * Key Features:
 * - Set-based tracking for O(1) lookup and deletion
 * - Automatic cleanup on beforeunload (prevents memory leaks)
 * - Individual resource unregister for fine-grained control
 * - Error-tolerant cleanup (continues on individual failures)
 * - Context-aware logging for debugging
 *
 * Use Cases:
 * - Event listener cleanup (prevent listener accumulation)
 * - Timer cleanup (prevent orphaned timers)
 * - Monaco Editor disposal (large memory footprint)
 * - OnlyOffice API callback cleanup (prevent stale handlers)
 *
 * @example
 * // Create manager for a component
 * const resourceManager = new ResourceManager('MacroTreeManager');
 *
 * // Register event listener
 * const handler = () => console.log('clicked');
 * element.addEventListener('click', handler);
 * resourceManager.register('tree-click-listener', () => {
 *   element.removeEventListener('click', handler);
 * });
 *
 * // Register timer
 * const timerId = setInterval(() => updateUI(), 1000);
 * resourceManager.register('ui-update-timer', () => {
 *   clearInterval(timerId);
 * });
 *
 * // Register Monaco Editor
 * const editor = monaco.editor.create(element, options);
 * resourceManager.register('monaco-editor', () => {
 *   editor.dispose();
 * });
 *
 * // Cleanup all resources
 * resourceManager.cleanup();
 */
function emitResourceLog(context, level, message, payload) {
    const debug = typeof window !== 'undefined' ? window.debug : null;
    const logService = typeof window !== 'undefined' ? window.LogService : null;
    const normalizedLevel = (level || 'info').toLowerCase();
    const scope = `ResourceManager:${context}`;

    const debugEnabled = (() => {
        if (!debug || typeof debug.getConfig !== 'function') return false;
        try {
            return !!debug.getConfig()?.isDebugMode;
        } catch (_) {
            return false;
        }
    })();

    const forwardToDebug = (method) => {
        if (!debug || typeof debug[method] !== 'function') return;
        if (!debugEnabled && (method === 'info' || method === 'debug' || method === 'trace')) {
            return;
        }
        try { debug[method]('ResourceManager', `${context}: ${message}`, payload); } catch (_) {}
    };

    if (normalizedLevel === 'error') {
        forwardToDebug('error');
        if (logService?.logError) {
            try { logService.logError('ResourceManager', `${scope} → ${message}`, payload || null); } catch (_) {}
        }
        return;
    }

    if (normalizedLevel === 'warn') {
        forwardToDebug('warn');
        if (logService?.logWarning) {
            try { logService.logWarning('ResourceManager', `${scope} → ${message}`, payload || null); } catch (_) {}
        }
        return;
    }

    if (normalizedLevel === 'info') {
        forwardToDebug('info');
        return;
    }

    if (normalizedLevel === 'debug') {
        forwardToDebug('debug');
        return;
    }

    forwardToDebug('trace');
}

class ResourceManager {
    /**
     * Set of resource IDs being tracked
     * @private
     * @type {Set<string>}
     */
    #resources;

    /**
     * Map of resource IDs to cleanup callbacks
     * @private
     * @type {Map<string, Function>}
     */
    #cleanupCallbacks;

    /**
     * Context identifier for logging (module/component name)
     * @private
     * @type {string}
     */
    #context;

    /**
     * Flag indicating if cleanup has been performed
     * @private
     * @type {boolean}
     */
    #isCleanedUp;

    /**
     * Reference to beforeunload handler for removal
     * @private
     * @type {Function}
     */
    #beforeUnloadHandler;

    /**
     * Creates a new ResourceManager instance
     * @param {string} context - Context identifier for logging (e.g., 'MacroTreeManager')
     * @description Initializes resource tracking and sets up automatic cleanup
     * on beforeunload event. Each manager instance is scoped to a specific
     * component or module for better debugging.
     *
     * IMPORTANT: Automatic beforeunload cleanup prevents memory leaks from
     * resources that survive page navigation or plugin close.
     *
     * @example
     * class MacroTreeManager {
     *   #resourceManager;
     *
     *   constructor() {
     *     this.#resourceManager = new ResourceManager('MacroTreeManager');
     *   }
     * }
     */
    constructor(context, options = {}) {
        this.#context = context;
        this.#resources = new Set();
        this.#cleanupCallbacks = new Map();
        this.#isCleanedUp = false;

        const shouldBindBeforeUnload = options.autoCleanupOnUnload !== false;

        // MANDATORY: Auto-cleanup on page unload to prevent memory leaks
        this.#beforeUnloadHandler = shouldBindBeforeUnload ? () => this.cleanup() : null;
        if (shouldBindBeforeUnload && typeof window !== 'undefined' && window.addEventListener) {
            window.addEventListener('beforeunload', this.#beforeUnloadHandler);
        }

        emitResourceLog(this.#context, 'info', 'Initialized with auto-cleanup');
    }

    /**
     * Register resource for lifecycle management
     * @param {string} resourceId - Unique identifier for this resource
     * @param {Function} cleanupCallback - Cleanup function to call on disposal
     * @returns {void}
     * @description Adds resource to tracking system with associated cleanup callback.
     * The callback will be invoked during cleanup() or unregister().
     *
     * Resource ID must be unique within this manager instance. Attempting to
     * register duplicate ID will log warning and replace previous registration.
     *
     * Cleanup callback should be idempotent (safe to call multiple times).
     *
     * @example
     * // Register event listener cleanup
     * const handler = (e) => handleClick(e);
     * element.addEventListener('click', handler);
     * resourceManager.register('button-click', () => {
     *   element.removeEventListener('click', handler);
     * });
     *
     * // Register timer cleanup
     * const intervalId = setInterval(updateData, 5000);
     * resourceManager.register('data-update-interval', () => {
     *   clearInterval(intervalId);
     * });
     */
    register(resourceId, cleanupCallback) {
        if (this.#isCleanedUp) {
            emitResourceLog(this.#context, 'warn', `Register ignored after cleanup (${resourceId})`);
            return;
        }

        if (this.#resources.has(resourceId)) {
            emitResourceLog(this.#context, 'warn', `Resource already registered (replacing) (${resourceId})`);
        }

        this.#resources.add(resourceId);
        this.#cleanupCallbacks.set(resourceId, cleanupCallback);
        emitResourceLog(this.#context, 'debug', `Registered resource (${resourceId})`);
    }

    /**
     * Unregister and cleanup specific resource
     * @param {string} resourceId - Resource identifier to cleanup
     * @returns {void}
     * @description Immediately cleans up specific resource and removes from tracking.
     * Useful for dynamic resources that need cleanup before component disposal.
     *
     * If resource ID not found, logs warning and returns without error.
     * Cleanup failures are logged but don't throw exceptions.
     *
     * @example
     * // Remove specific event listener
     * resourceManager.unregister('button-click');
     *
     * // Resource is now cleaned up and removed from tracking
     */
    unregister(resourceId) {
        if (!this.#resources.has(resourceId)) {
            emitResourceLog(this.#context, 'debug', `Resource not found for unregister (${resourceId})`);
            return;
        }

        try {
            const cleanupCallback = this.#cleanupCallbacks.get(resourceId);
            if (cleanupCallback) {
                cleanupCallback();
                emitResourceLog(this.#context, 'debug', `Cleaned up resource (${resourceId})`);
            }
        } catch (error) {
            emitResourceLog(this.#context, 'error', `Error cleaning resource (${resourceId})`, { error });
        } finally {
            this.#resources.delete(resourceId);
            this.#cleanupCallbacks.delete(resourceId);
        }
    }

    /**
     * Cleanup all registered resources
     * @returns {void}
     * @description Calls cleanup callbacks for all registered resources, then clears
     * tracking maps and sets. Safe to call multiple times (idempotent).
     *
     * Cleanup process:
     * 1. Iterate through all resources
     * 2. Call each cleanup callback (with error handling)
     * 3. Log failures but continue with remaining resources
     * 4. Clear all tracking data structures
     * 5. Set isCleanedUp flag to prevent new registrations
     *
     * Automatic cleanup on beforeunload is registered in constructor.
     *
     * @example
     * // Manual cleanup before component destruction
     * componentWillUnmount() {
     *   this.resourceManager.cleanup();
     * }
     *
     * // Automatic cleanup on page unload (registered in constructor)
     */
    cleanup() {
        if (this.#isCleanedUp) {
            return; // Already cleaned up - idempotent behavior
        }

        emitResourceLog(this.#context, 'info', `Starting cleanup of ${this.#resources.size} resources`);

        for (const resourceId of this.#resources) {
            try {
                const cleanupCallback = this.#cleanupCallbacks.get(resourceId);
                if (cleanupCallback) {
                    cleanupCallback();
                    emitResourceLog(this.#context, 'debug', `Cleaned resource during cleanup (${resourceId})`);
                }
            } catch (error) {
                // Log error but continue cleanup of remaining resources
                emitResourceLog(this.#context, 'error', `Error cleaning resource during cleanup (${resourceId})`, { error });
            }
        }

        this.#resources.clear();
        this.#cleanupCallbacks.clear();
        this.#isCleanedUp = true;

        // Remove beforeunload handler to prevent memory leak of the manager itself
        if (this.#beforeUnloadHandler) {
            window.removeEventListener('beforeunload', this.#beforeUnloadHandler);
            this.#beforeUnloadHandler = null;
        }

        emitResourceLog(this.#context, 'info', 'Cleanup complete');
    }

    /**
     * Get count of registered resources
     * @returns {number} Number of currently registered resources
     * @description Returns current resource count for monitoring and debugging.
     * Useful for detecting resource leaks or verifying cleanup success.
     *
     * @example
     * console.log('Active resources:', resourceManager.getResourceCount());
     * // After cleanup:
     * console.log('Active resources:', resourceManager.getResourceCount()); // 0
     */
    getResourceCount() {
        return this.#resources.size;
    }

    /**
     * Check if resource is registered
     * @param {string} resourceId - Resource identifier to check
     * @returns {boolean} True if resource is registered
     * @description Checks if specific resource ID is currently tracked.
     *
     * @example
     * if (resourceManager.hasResource('monaco-editor')) {
     *   console.log('Editor instance is being tracked');
     * }
     */
    hasResource(resourceId) {
        return this.#resources.has(resourceId);
    }

    /**
     * Get all registered resource IDs
     * @returns {string[]} Array of resource identifiers
     * @description Returns array of all currently registered resource IDs.
     * Useful for debugging and auditing.
     *
     * @example
     * const resources = resourceManager.getAllResourceIds();
     * console.log('Registered resources:', resources);
     * // ['monaco-editor', 'tree-click-listener', 'update-timer']
     */
    getAllResourceIds() {
        return Array.from(this.#resources);
    }

    /**
     * Register and manage an event listener with automatic cleanup.
     * @param {EventTarget} target - Target to attach listener to
     * @param {string} eventName - Event name
     * @param {Function} handler - Event handler
     * @param {Object|boolean} [options] - addEventListener options
     * @returns {string|null} Resource identifier or null if registration failed
     */
    registerEventListener(target, eventName, handler, options) {
        if (!target || typeof target.addEventListener !== 'function' || typeof handler !== 'function') {
            emitResourceLog(this.#context, 'warn', `Invalid event listener registration (${eventName})`);
            return null;
        }

        try {
            target.addEventListener(eventName, handler, options);
        } catch (error) {
            emitResourceLog(this.#context, 'error', `Failed to add event listener (${eventName})`, { error });
            return null;
        }

        const resourceId = `event:${eventName}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
        this.register(resourceId, () => {
            try {
                target.removeEventListener(eventName, handler, options);
            } catch (error) {
                emitResourceLog(this.#context, 'error', `Failed to remove event listener (${eventName})`, { error });
            }
        });

        return resourceId;
    }

    /**
     * Create a timer with optional automatic cleanup.
     * @param {Function} callback - Timer callback
     * @param {number} delay - Delay in ms
     * @param {boolean} [autoCleanup=true] - Whether to auto-clear on cleanup
     * @returns {number} Timer identifier
     */
    wrapTimer(callback, delay = 0, autoCleanup = true) {
        const timerId = window.setTimeout(() => {
            try {
                callback?.();
            } finally {
                if (autoCleanup && this.#resources.has(`timeout:${timerId}`)) {
                    this.unregister(`timeout:${timerId}`);
                }
            }
        }, delay);

        if (autoCleanup === false) {
            return timerId;
        }

        const resourceId = `timeout:${timerId}`;
        this.register(resourceId, () => {
            try {
                clearTimeout(timerId);
            } catch (error) {
                emitResourceLog(this.#context, 'error', 'Failed to clear timeout', { error });
            }
        });

        return timerId;
    }

    /**
     * Create an interval with automatic cleanup.
     * @param {Function} callback - Interval callback
     * @param {number} delay - Delay in ms
     * @param {boolean} [autoCleanup=true] - Whether to auto-clear on cleanup
     * @returns {number} Interval identifier
     */
    wrapInterval(callback, delay = 0, autoCleanup = true) {
        const intervalId = window.setInterval(() => {
            callback?.();
        }, delay);

        if (autoCleanup === false) {
            return intervalId;
        }

        const resourceId = `interval:${intervalId}`;
        this.register(resourceId, () => {
            try {
                clearInterval(intervalId);
            } catch (error) {
                emitResourceLog(this.#context, 'error', 'Failed to clear interval', { error });
            }
        });

        return intervalId;
    }

    /**
     * Dispose of a specific resource immediately (alias for unregister)
     * @param {string} resourceId - Resource to dispose
     * @returns {void}
     * @description Convenience method for disposing individual resources.
     * Identical to unregister() but provides API consistency with dispose() terminology.
     *
     * @example
     * resourceManager.dispose('monaco-editor');
     */
    dispose(resourceId) {
        this.unregister(resourceId);
    }

    /**
     * Dispose of all resources immediately (alias for cleanup)
     * @returns {void}
     * @description Convenience method for disposing all resources.
     * Identical to cleanup() but provides API consistency with dispose() terminology.
     *
     * @example
     * resourceManager.disposeAll();
     */
    disposeAll() {
        this.cleanup();
    }
}

// Export to window for global access
if (typeof window !== 'undefined') {
    window.ResourceManager = ResourceManager;
    if (window.debug?.info) {
        try { window.debug.info('ResourceManager', 'ResourceManager class loaded and exported'); } catch (_) {}
    }
}

// Modern module export (for future ES6 module migration)
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ResourceManager;
}

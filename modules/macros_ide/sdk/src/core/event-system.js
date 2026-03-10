/**
 * @fileoverview IE11-Compatible Event System for OnlyOffice UI SDK
 * @description Event management system using WeakMap-based private properties
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ErrorHandler, ValidationError, ComponentError } from './error-handler.js';
import { createPrivateProperties } from '../utils/private-properties.js';
import '../utils/browser-compatibility.js'; // Load polyfills

/**
 * Event System Class - IE11 Compatible
 * Handles event management and communication between components
 * Uses WeakMap-based private properties for maximum browser compatibility
 */

// Create private properties for browser compatibility
const _private = createPrivateProperties(EventSystem, [
    'listeners',
    'onceListeners', 
    'componentListeners',
    'throttledEvents',
    'debounceTimers',
    'debugMode',
    'eventHistory',
    'maxHistorySize',
    'destroyed',
    'cleanupInterval',
    'errorHandler'
]);

class EventSystem {
    /**
     * Creates a new event system instance
     * @param {Object} config - Event system configuration
     * @param {boolean} [config.debug=false] - Enable debug mode
     * @param {number} [config.maxHistorySize=100] - Maximum event history size
     */
    constructor(config) {
        config = config || {};
        
        try {
            // Initialize private properties for browser compatibility
            _private.listeners.set(this, new Map());
            _private.onceListeners.set(this, new Map());
            _private.componentListeners.set(this, new WeakMap());
            _private.throttledEvents.set(this, new Map());
            _private.debounceTimers.set(this, new Map());
            _private.eventHistory.set(this, []);
            _private.destroyed.set(this, false);
            _private.cleanupInterval.set(this, null);
            
            // ERROR HANDLING: Validate configuration
            var errorHandler = new ErrorHandler({ 
                eventSystem: this,
                logLevel: config.debug ? 'debug' : 'error'
            });
            _private.errorHandler.set(this, errorHandler);
            
            this._validateConfig(config);
            
            _private.debugMode.set(this, config.debug || false);
            _private.maxHistorySize.set(this, config.maxHistorySize || 100);
            
            // MEMORY FIX: Setup automatic cleanup
            this._setupAutomaticCleanup();
            
            this._log('info', 'Event system created with memory leak protection');
        } catch (error) {
            throw new ComponentError('EventSystem', 'constructor', error.message, error);
        }
    }

    /**
     * Initializes the event system
     * @returns {Promise<void>}
     */
    initialize() {
        var self = this;
        
        self._log('info', 'Initializing event system...');
        
        // Setup global error handler
        self._setupGlobalErrorHandler();
        
        // Setup OnlyOffice plugin event integration (return promise for async)
        return self._setupOnlyOfficeIntegration().then(function() {
            self._log('info', 'Event system initialized');
        });
    }

    /**
     * Adds an event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler function
     * @param {Object} [options={}] - Event options
     * @returns {Function} Unsubscribe function
     */
    on(event, handler, options) {
        options = options || {};
        var self = this;
        
        // ERROR HANDLING: Comprehensive parameter validation
        try {
            if (_private.destroyed.get(this)) {
                var error = new ComponentError('EventSystem', 'on', 'Cannot add listener to destroyed event system');
                var errorHandler = _private.errorHandler.get(this);
                if (errorHandler) {
                    errorHandler.handleError(error);
                }
                return function() {}; // Return no-op function
            }

            this._validateEventParameters(event, handler, options);
        } catch (error) {
            var errorHandler = _private.errorHandler.get(this);
            if (errorHandler) {
                errorHandler.handleError(error, { event: event, options: options });
            }
            throw error;
        }

        var once = options.once || false;
        var priority = options.priority || 0;
        var component = options.component || null;
        var throttle = options.throttle || 0;
        var debounce = options.debounce || 0;
        
        var listenerMap = once ? _private.onceListeners.get(this) : _private.listeners.get(this);
        
        if (!listenerMap.has(event)) {
            listenerMap.set(event, []);
        }

        // PERFORMANCE FIX: Wrap handler with throttling/debouncing if needed
        var wrappedHandler = handler;
        if (throttle > 0) {
            wrappedHandler = this._createThrottledHandler(event, handler, throttle);
        } else if (debounce > 0) {
            wrappedHandler = this._createDebouncedHandler(event, handler, debounce);
        }

        var listener = {
            handler: handler,
            wrappedHandler: wrappedHandler,
            priority: priority,
            component: component,
            id: this._generateListenerId(),
            event: event,
            throttle: throttle,
            debounce: debounce
        };

        var listeners = listenerMap.get(event);
        listeners.push(listener);
        
        // Sort by priority (higher priority first)
        listeners.sort(function(a, b) { return b.priority - a.priority; });

        // MEMORY FIX: Track listeners by component for automatic cleanup
        if (component) {
            var componentListeners = _private.componentListeners.get(this);
            if (!componentListeners.has(component)) {
                componentListeners.set(component, new Set());
            }
            componentListeners.get(component).add(listener);
        }

        this._log('debug', 'Added ' + (once ? 'once ' : '') + 'listener for "' + event + 
                 '" with priority ' + priority + 
                 (throttle ? ' (throttled: ' + throttle + 'ms)' : '') + 
                 (debounce ? ' (debounced: ' + debounce + 'ms)' : ''));

        // Return unsubscribe function
        return function() {
            return self.off(event, handler);
        };
    }

    /**
     * Adds a one-time event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler function
     * @param {Object} [options={}] - Event options
     * @returns {Function} Unsubscribe function
     */
    once(event, handler, options) {
        options = options || {};
        options.once = true;
        return this.on(event, handler, options);
    }

    /**
     * Removes an event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler function
     * @returns {boolean} True if listener was removed
     */
    off(event, handler) {
        var removed = false;
        var listeners = _private.listeners.get(this);
        var onceListeners = _private.onceListeners.get(this);

        // Remove from regular listeners
        if (listeners.has(event)) {
            var eventListeners = listeners.get(event);
            for (var i = 0; i < eventListeners.length; i++) {
                if (eventListeners[i].handler === handler) {
                    eventListeners.splice(i, 1);
                    removed = true;
                    if (eventListeners.length === 0) {
                        listeners.delete(event);
                    }
                    break;
                }
            }
        }

        // Remove from once listeners
        if (onceListeners.has(event)) {
            var eventOnceListeners = onceListeners.get(event);
            for (var i = 0; i < eventOnceListeners.length; i++) {
                if (eventOnceListeners[i].handler === handler) {
                    eventOnceListeners.splice(i, 1);
                    removed = true;
                    if (eventOnceListeners.length === 0) {
                        onceListeners.delete(event);
                    }
                    break;
                }
            }
        }

        if (removed) {
            this._log('debug', 'Removed listener for "' + event + '"');
        }

        return removed;
    }

    /**
     * Emits an event
     * @param {string} event - Event name
     * @param {any} data - Event data
     * @param {Object} [options={}] - Emit options
     * @returns {Promise<Array>} Array of handler results
     */
    emit(event, data, options) {
        var self = this;
        options = options || {};
        var async = options.async !== false; // Default to true
        var results = [];

        // Add to event history
        this._addToHistory(event, data);

        this._log('debug', 'Emitting event "' + event + '" with data:', data);

        // Get all listeners for this event
        var regularListeners = _private.listeners.get(this).get(event) || [];
        var onceListeners = _private.onceListeners.get(this).get(event) || [];
        
        // Remove once listeners after getting them
        if (onceListeners.length > 0) {
            _private.onceListeners.get(this).delete(event);
        }

        // Combine and sort by priority
        var allListeners = regularListeners.concat(onceListeners);
        allListeners.sort(function(a, b) { return b.priority - a.priority; });

        // Execute handlers
        function processListeners(index) {
            if (index >= allListeners.length) {
                return Promise.resolve(results);
            }

            var listener = allListeners[index];
            
            try {
                // Use wrappedHandler for throttled/debounced execution
                var handlerToExecute = listener.wrappedHandler || listener.handler;
                var result = self._executeHandler({ 
                    handler: handlerToExecute,
                    context: listener.context 
                }, event, data);
                
                // Handle both sync and async results
                return Promise.resolve(result).then(function(handlerResult) {
                    results.push(handlerResult);
                    
                    // Stop propagation if handler returns false
                    if (handlerResult === false) {
                        self._log('debug', 'Event "' + event + '" propagation stopped');
                        return results;
                    }
                    
                    return processListeners(index + 1);
                });
            } catch (error) {
                // ERROR HANDLING: Comprehensive error handling with context
                var handlerError = new ComponentError(
                    'EventSystem', 
                    'emit', 
                    'Handler failed for event "' + event + '"',
                    error
                );
                
                var errorHandler = _private.errorHandler.get(self);
                if (errorHandler) {
                    errorHandler.handleError(handlerError, {
                        event: event,
                        data: data,
                        listener: {
                            id: listener.id,
                            priority: listener.priority,
                            component: listener.component && listener.component.constructor && listener.component.constructor.name
                        }
                    });
                }
                
                self._log('error', 'Error in event handler for "' + event + '":', error);
                
                // Emit error event (avoid infinite recursion)
                if (event !== 'error' && event !== 'sdk:error') {
                    self.emit('sdk:error', {
                        type: 'handler_error',
                        originalEvent: event,
                        originalData: data,
                        error: handlerError,
                        listener: listener
                    });
                }
                
                return processListeners(index + 1);
            }
        }

        var resultPromise = processListeners(0);
        
        if (async) {
            return resultPromise.then(function(finalResults) {
                self._log('debug', 'Event "' + event + '" emitted to ' + allListeners.length + ' listeners');
                return finalResults;
            });
        } else {
            // For synchronous execution, we need to block (not ideal in modern JS)
            var finalResults = [];
            allListeners.forEach(function(listener, index) {
                try {
                    var handlerToExecute = listener.wrappedHandler || listener.handler;
                    var result = self._executeHandler({ 
                        handler: handlerToExecute,
                        context: listener.context 
                    }, event, data);
                    finalResults.push(result);
                    
                    if (result === false) {
                        return false; // Stop iteration
                    }
                } catch (error) {
                    // Handle error synchronously
                    self._log('error', 'Synchronous error in event handler:', error);
                }
            });
            
            this._log('debug', 'Event "' + event + '" emitted synchronously to ' + allListeners.length + ' listeners');
            return Promise.resolve(finalResults);
        }
    }

    /**
     * Destroys the event system
     * @returns {Promise<void>}
     */
    destroy() {
        var self = this;
        
        self._log('info', 'Destroying event system...');
        
        // Mark as destroyed to prevent new listeners
        _private.destroyed.set(this, true);
        
        // Stop automatic cleanup
        var cleanupInterval = _private.cleanupInterval.get(this);
        if (cleanupInterval) {
            clearInterval(cleanupInterval);
            _private.cleanupInterval.set(this, null);
        }
        
        // Clear all timers
        var debounceTimers = _private.debounceTimers.get(this);
        debounceTimers.forEach(function(timer, key) {
            clearTimeout(timer);
        });
        debounceTimers.clear();
        _private.throttledEvents.get(this).clear();
        
        // Clear all listeners
        _private.listeners.get(this).clear();
        _private.onceListeners.get(this).clear();
        
        // Clear history
        this.clearHistory();
        
        self._log('info', 'Event system destroyed');
        
        return Promise.resolve();
    }

    /**
     * Gets the number of listeners for an event
     * @param {string} event - Event name
     * @returns {number} Number of listeners
     */
    listenerCount(event) {
        var regularCount = 0;
        var onceCount = 0;
        
        var listeners = _private.listeners.get(this);
        var onceListeners = _private.onceListeners.get(this);
        
        if (listeners.has(event)) {
            regularCount = listeners.get(event).length;
        }
        
        if (onceListeners.has(event)) {
            onceCount = onceListeners.get(event).length;
        }
        
        return regularCount + onceCount;
    }

    /**
     * Gets event history
     * @param {number} [limit=10] - Maximum number of events to return
     * @returns {Array} Array of recent events
     */
    getHistory(limit) {
        limit = limit || 10;
        var history = _private.eventHistory.get(this);
        return history.slice(-limit);
    }

    /**
     * Clears event history
     */
    clearHistory() {
        _private.eventHistory.set(this, []);
        this._log('debug', 'Event history cleared');
    }

    // Private methods (using underscore convention for IE11 compatibility)

    /**
     * Sets up global error handler
     */
    _setupGlobalErrorHandler() {
        var self = this;
        
        if (typeof window !== 'undefined') {
            window.addEventListener('error', function(event) {
                self.emit('global:error', {
                    message: event.message,
                    filename: event.filename,
                    lineno: event.lineno,
                    colno: event.colno,
                    error: event.error
                });
            });

            window.addEventListener('unhandledrejection', function(event) {
                self.emit('global:unhandledrejection', {
                    reason: event.reason,
                    promise: event.promise
                });
            });
        }
    }

    /**
     * Sets up OnlyOffice plugin integration
     */
    _setupOnlyOfficeIntegration() {
        var self = this;
        
        return new Promise(function(resolve) {
            if (typeof window !== 'undefined' && window.Asc && window.Asc.plugin) {
                // Wrap OnlyOffice plugin events
                var originalOnThemeChanged = window.Asc.plugin.onThemeChanged;
                window.Asc.plugin.onThemeChanged = function(theme) {
                    self.emit('onlyoffice:theme:changed', theme);
                    if (originalOnThemeChanged) {
                        originalOnThemeChanged(theme);
                    }
                };

                var originalOnExternalMouseUp = window.Asc.plugin.onExternalMouseUp;
                window.Asc.plugin.onExternalMouseUp = function() {
                    self.emit('onlyoffice:external:mouseup');
                    if (originalOnExternalMouseUp) {
                        originalOnExternalMouseUp();
                    }
                };

                self._log('info', 'OnlyOffice plugin integration setup');
            }
            
            resolve();
        });
    }

    /**
     * Executes an event handler
     */
    _executeHandler(listener, event, data) {
        var handler = listener.handler;
        var context = listener.context;
        
        if (context) {
            return handler.call(context, data, event);
        } else {
            return handler(data, event);
        }
    }

    /**
     * Adds event to history
     */
    _addToHistory(event, data) {
        var history = _private.eventHistory.get(this);
        var maxHistorySize = _private.maxHistorySize.get(this);
        
        history.push({
            event: event,
            data: data,
            timestamp: new Date().toISOString()
        });

        // Limit history size
        if (history.length > maxHistorySize) {
            history.shift();
        }
    }

    /**
     * Generates a unique listener ID
     */
    _generateListenerId() {
        return 'listener-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    }

    /**
     * Creates throttled handler
     */
    _createThrottledHandler(event, handler, delay) {
        var throttledEvents = _private.throttledEvents.get(this);
        var throttleKey = event + '_' + handler.toString().substring(0, 50);
        
        return function() {
            var args = Array.prototype.slice.call(arguments);
            var now = Date.now();
            var lastExecution = throttledEvents.get(throttleKey) || 0;
            
            if (now - lastExecution >= delay) {
                throttledEvents.set(throttleKey, now);
                return handler.apply(this, args);
            }
            // Skip execution if within throttle window
        };
    }

    /**
     * Creates debounced handler
     */
    _createDebouncedHandler(event, handler, delay) {
        var debounceTimers = _private.debounceTimers.get(this);
        var debounceKey = event + '_' + handler.toString().substring(0, 50);
        
        return function() {
            var args = Array.prototype.slice.call(arguments);
            var self = this;
            
            // Clear existing timer
            var existingTimer = debounceTimers.get(debounceKey);
            if (existingTimer) {
                clearTimeout(existingTimer);
            }
            
            // Set new timer
            var timer = setTimeout(function() {
                debounceTimers.delete(debounceKey);
                handler.apply(self, args);
            }, delay);
            
            debounceTimers.set(debounceKey, timer);
        };
    }

    /**
     * Sets up automatic cleanup
     */
    _setupAutomaticCleanup() {
        var self = this;
        
        // Run cleanup every 5 minutes
        var interval = setInterval(function() {
            self._performAutomaticCleanup();
        }, 5 * 60 * 1000);
        
        _private.cleanupInterval.set(this, interval);
    }

    /**
     * Performs automatic cleanup
     */
    _performAutomaticCleanup() {
        if (_private.destroyed.get(this)) return;
        
        var cleanedCount = 0;
        var throttledEvents = _private.throttledEvents.get(this);
        var debounceTimers = _private.debounceTimers.get(this);
        
        // Clean up old throttle entries (older than 1 hour)
        var now = Date.now();
        var maxAge = 60 * 60 * 1000; // 1 hour
        
        var throttleEntries = [];
        throttledEvents.forEach(function(timestamp, key) {
            throttleEntries.push({ key: key, timestamp: timestamp });
        });
        
        throttleEntries.forEach(function(entry) {
            if (now - entry.timestamp > maxAge) {
                throttledEvents.delete(entry.key);
                cleanedCount++;
            }
        });
        
        if (cleanedCount > 0) {
            this._log('debug', 'Automatic cleanup removed ' + cleanedCount + ' stale entries');
        }
    }

    /**
     * Validates event system configuration
     */
    _validateConfig(config) {
        var schema = {
            debug: { type: 'boolean' },
            maxHistorySize: { type: 'number', min: 1, max: 10000 }
        };
        
        var errorHandler = _private.errorHandler.get(this);
        if (errorHandler) {
            errorHandler.validateConfig(config, schema, 'EventSystem');
        }
    }

    /**
     * Validates event parameters
     */
    _validateEventParameters(event, handler, options) {
        if (typeof event !== 'string' || event.trim().length === 0) {
            throw new ValidationError('event', event, { type: 'string', minLength: 1 });
        }
        
        if (typeof handler !== 'function') {
            throw new ValidationError('handler', handler, { type: 'function' });
        }
        
        if (options && typeof options !== 'object') {
            throw new ValidationError('options', options, { type: 'object' });
        }
    }

    /**
     * Logs messages with event system prefix
     */
    _log(level, message) {
        var args = Array.prototype.slice.call(arguments, 2);
        var debugMode = _private.debugMode.get(this);
        
        if (debugMode && console && console[level]) {
            var prefix = '[EventSystem]';
            console[level].apply(console, [prefix, message].concat(args));
        }
    }
}

// Export event system class
if (typeof window !== 'undefined') {
    window.EventSystem = EventSystem;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { EventSystem: EventSystem };
}

export { EventSystem };
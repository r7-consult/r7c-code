/**
 * @fileoverview State Manager for OnlyOffice UI SDK
 * @description Centralized state management with reactive updates
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

/**
 * State Manager Class
 * Handles centralized state management with reactive updates
 */
class StateManager {
    #state = {};
    #initialState = {};
    #subscribers = new Map();
    #middleware = [];
    #debugMode = false;
    #stateHistory = [];
    #maxHistorySize = 50;
    #eventSystem = null;

    /**
     * Creates a new state manager instance
     * @param {Object} config - State manager configuration
     * @param {boolean} [config.debug=false] - Enable debug mode
     * @param {number} [config.maxHistorySize=50] - Maximum state history size
     * @param {Object} [config.initialState={}] - Initial state
     * @param {Object} [config.eventSystem=null] - Event system instance
     */
    constructor(config = {}) {
        this.#debugMode = config.debug || false;
        this.#maxHistorySize = config.maxHistorySize || 50;
        this.#initialState = config.initialState || {};
        this.#eventSystem = config.eventSystem || null;
        this.#state = this.#deepClone(this.#initialState);
        
        this.#log('info', 'State manager created');
    }

    /**
     * Initializes the state manager
     * @returns {Promise<void>}
     */
    async initialize() {
        this.#log('info', 'Initializing state manager...');
        
        // Setup state persistence
        await this.#setupStatePersistence();
        
        // Add initial state to history
        this.#addToHistory('INITIALIZE', this.#state);
        
        this.#log('info', 'State manager initialized');
    }

    /**
     * Gets the current state
     * @param {string} [path] - Optional path to specific state property
     * @returns {any} Current state or property value
     */
    getState(path = null) {
        if (path) {
            return this.#getNestedValue(this.#state, path);
        }
        return this.#deepClone(this.#state);
    }

    /**
     * Sets state with optional path
     * @param {string|Object} pathOrState - Path to property or new state object
     * @param {any} [value] - Value to set (when using path)
     * @returns {Promise<void>}
     */
    async setState(pathOrState, value) {
        const prevState = this.#deepClone(this.#state);
        let newState;

        if (typeof pathOrState === 'string') {
            // Path-based update
            newState = this.#deepClone(this.#state);
            this.#setNestedValue(newState, pathOrState, value);
        } else {
            // Object-based update
            newState = this.#mergeState(this.#state, pathOrState);
        }

        // Apply middleware
        for (const middleware of this.#middleware) {
            newState = await middleware(newState, prevState, pathOrState, value);
        }

        // Update state
        this.#state = Object.freeze(newState);
        
        // Add to history
        this.#addToHistory('SET_STATE', this.#state, { pathOrState, value });
        
        // Notify subscribers
        await this.#notifySubscribers(prevState, this.#state);
        
        // Emit state change event
        this.#eventSystem?.emit('state:changed', {
            prevState,
            newState: this.#state,
            path: typeof pathOrState === 'string' ? pathOrState : null,
            value
        });

        this.#log('debug', 'State updated:', { pathOrState, value });
    }

    /**
     * Updates state immutably
     * @param {Function} updater - Function that receives current state and returns new state
     * @returns {Promise<void>}
     */
    async updateState(updater) {
        if (typeof updater !== 'function') {
            throw new Error('Updater must be a function');
        }

        const prevState = this.#deepClone(this.#state);
        const newState = await updater(prevState);
        
        await this.setState(newState);
    }

    /**
     * Subscribes to state changes
     * @param {string|Function} pathOrCallback - Path to watch or callback function
     * @param {Function} [callback] - Callback function (when path is provided)
     * @param {Object} [options={}] - Subscription options
     * @param {boolean} [options.immediate=false] - Call callback immediately
     * @returns {Function} Unsubscribe function
     */
    subscribe(pathOrCallback, callback, options = {}) {
        let subscriberPath = null;
        let subscriberCallback = null;

        if (typeof pathOrCallback === 'function') {
            subscriberCallback = pathOrCallback;
        } else {
            subscriberPath = pathOrCallback;
            subscriberCallback = callback;
        }

        if (typeof subscriberCallback !== 'function') {
            throw new Error('Callback must be a function');
        }

        const subscriberId = this.#generateSubscriberId();
        const subscriber = {
            id: subscriberId,
            path: subscriberPath,
            callback: subscriberCallback,
            options
        };

        if (!this.#subscribers.has(subscriberPath || '*')) {
            this.#subscribers.set(subscriberPath || '*', []);
        }
        
        this.#subscribers.get(subscriberPath || '*').push(subscriber);

        // Call immediately if requested
        if (options.immediate) {
            const currentValue = subscriberPath 
                ? this.getState(subscriberPath)
                : this.getState();
            
            try {
                subscriberCallback(currentValue, undefined, subscriberPath);
            } catch (error) {
                this.#log('error', 'Error in immediate subscriber callback:', error);
            }
        }

        this.#log('debug', `Subscribed to state changes: ${subscriberPath || 'all'}`);

        // Return unsubscribe function
        return () => this.unsubscribe(subscriberId);
    }

    /**
     * Unsubscribes from state changes
     * @param {string} subscriberId - Subscriber ID
     * @returns {boolean} True if unsubscribed successfully
     */
    unsubscribe(subscriberId) {
        for (const [path, subscribers] of this.#subscribers.entries()) {
            const index = subscribers.findIndex(s => s.id === subscriberId);
            if (index !== -1) {
                subscribers.splice(index, 1);
                if (subscribers.length === 0) {
                    this.#subscribers.delete(path);
                }
                this.#log('debug', `Unsubscribed from state changes: ${subscriberId}`);
                return true;
            }
        }
        return false;
    }

    /**
     * Adds middleware to state updates
     * @param {Function} middleware - Middleware function
     */
    addMiddleware(middleware) {
        if (typeof middleware !== 'function') {
            throw new Error('Middleware must be a function');
        }
        this.#middleware.push(middleware);
        this.#log('debug', 'Middleware added');
    }

    /**
     * Removes middleware
     * @param {Function} middleware - Middleware function to remove
     * @returns {boolean} True if removed successfully
     */
    removeMiddleware(middleware) {
        const index = this.#middleware.indexOf(middleware);
        if (index !== -1) {
            this.#middleware.splice(index, 1);
            this.#log('debug', 'Middleware removed');
            return true;
        }
        return false;
    }

    /**
     * Resets state to initial state
     * @returns {Promise<void>}
     */
    async resetState() {
        await this.setState(this.#deepClone(this.#initialState));
        this.#log('info', 'State reset to initial state');
    }

    /**
     * Gets state history
     * @param {number} [limit=10] - Maximum number of history entries
     * @returns {Array} Array of state history entries
     */
    getHistory(limit = 10) {
        return this.#stateHistory.slice(-limit);
    }

    /**
     * Clears state history
     */
    clearHistory() {
        this.#stateHistory = [];
        this.#log('debug', 'State history cleared');
    }

    /**
     * Saves state to localStorage
     * @param {string} key - Storage key
     * @returns {Promise<void>}
     */
    async saveState(key = 'onlyoffice-sdk-state') {
        try {
            const serializedState = JSON.stringify(this.#state);
            localStorage.setItem(key, serializedState);
            this.#log('debug', `State saved to localStorage: ${key}`);
        } catch (error) {
            this.#log('error', 'Failed to save state:', error);
            throw error;
        }
    }

    /**
     * Loads state from localStorage
     * @param {string} key - Storage key
     * @returns {Promise<void>}
     */
    async loadState(key = 'onlyoffice-sdk-state') {
        try {
            const serializedState = localStorage.getItem(key);
            if (serializedState) {
                const loadedState = JSON.parse(serializedState);
                await this.setState(loadedState);
                this.#log('debug', `State loaded from localStorage: ${key}`);
            }
        } catch (error) {
            this.#log('error', 'Failed to load state:', error);
            throw error;
        }
    }

    /**
     * Destroys the state manager
     * @returns {Promise<void>}
     */
    async destroy() {
        this.#log('info', 'Destroying state manager...');
        
        // Clear all subscribers
        this.#subscribers.clear();
        
        // Clear middleware
        this.#middleware = [];
        
        // Clear history
        this.clearHistory();
        
        this.#log('info', 'State manager destroyed');
    }

    /**
     * Sets up state persistence
     * @private
     */
    async #setupStatePersistence() {
        // Auto-save state changes (debounced)
        let saveTimeout;
        this.subscribe((newState) => {
            clearTimeout(saveTimeout);
            saveTimeout = setTimeout(() => {
                this.saveState().catch(error => {
                    this.#log('error', 'Auto-save failed:', error);
                });
            }, 1000);
        });
    }

    /**
     * Notifies subscribers of state changes
     * @param {Object} prevState - Previous state
     * @param {Object} newState - New state
     * @private
     */
    async #notifySubscribers(prevState, newState) {
        for (const [path, subscribers] of this.#subscribers.entries()) {
            for (const subscriber of subscribers) {
                try {
                    let prevValue, newValue;
                    
                    if (path === '*') {
                        prevValue = prevState;
                        newValue = newState;
                    } else {
                        prevValue = this.#getNestedValue(prevState, path);
                        newValue = this.#getNestedValue(newState, path);
                    }

                    // Only notify if value actually changed
                    if (prevValue !== newValue) {
                        await subscriber.callback(newValue, prevValue, path);
                    }
                } catch (error) {
                    this.#log('error', `Error in subscriber callback for ${path}:`, error);
                }
            }
        }
    }

    /**
     * Gets nested value from object using dot notation
     * @param {Object} obj - Object to search
     * @param {string} path - Dot notation path
     * @returns {any} Value at path
     * @private
     */
    #getNestedValue(obj, path) {
        return path.split('.').reduce((current, key) => {
            return current && current[key] !== undefined ? current[key] : undefined;
        }, obj);
    }

    /**
     * Sets nested value in object using dot notation
     * @param {Object} obj - Object to modify
     * @param {string} path - Dot notation path
     * @param {any} value - Value to set
     * @private
     */
    #setNestedValue(obj, path, value) {
        const keys = path.split('.');
        const lastKey = keys.pop();
        
        const target = keys.reduce((current, key) => {
            if (current[key] === undefined) {
                current[key] = {};
            }
            return current[key];
        }, obj);
        
        target[lastKey] = value;
    }

    /**
     * Merges state objects
     * @param {Object} currentState - Current state
     * @param {Object} newState - New state to merge
     * @returns {Object} Merged state
     * @private
     */
    #mergeState(currentState, newState) {
        const result = this.#deepClone(currentState);
        
        Object.keys(newState).forEach(key => {
            if (newState[key] && typeof newState[key] === 'object' && !Array.isArray(newState[key])) {
                result[key] = this.#mergeState(result[key] || {}, newState[key]);
            } else {
                result[key] = newState[key];
            }
        });
        
        return result;
    }

    /**
     * Deep clones an object
     * @param {any} obj - Object to clone
     * @returns {any} Cloned object
     * @private
     */
    #deepClone(obj) {
        if (obj === null || typeof obj !== 'object') {
            return obj;
        }
        
        if (obj instanceof Date) {
            return new Date(obj.getTime());
        }
        
        if (Array.isArray(obj)) {
            return obj.map(item => this.#deepClone(item));
        }
        
        const cloned = {};
        Object.keys(obj).forEach(key => {
            cloned[key] = this.#deepClone(obj[key]);
        });
        
        return cloned;
    }

    /**
     * Adds entry to state history
     * @param {string} action - Action type
     * @param {Object} state - State snapshot
     * @param {Object} [meta={}] - Additional metadata
     * @private
     */
    #addToHistory(action, state, meta = {}) {
        this.#stateHistory.push({
            action,
            state: this.#deepClone(state),
            meta,
            timestamp: new Date().toISOString()
        });

        // Limit history size
        if (this.#stateHistory.length > this.#maxHistorySize) {
            this.#stateHistory.shift();
        }
    }

    /**
     * Generates a unique subscriber ID
     * @returns {string} Unique subscriber ID
     * @private
     */
    #generateSubscriberId() {
        return `subscriber-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Logs messages with state manager prefix
     * @param {string} level - Log level
     * @param {string} message - Message to log
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, message, ...args) {
        if (this.#debugMode) {
            const prefix = '[StateManager]';
            console[level](prefix, message, ...args);
        }
    }
}

// Export state manager class
if (typeof window !== 'undefined') {
    window.StateManager = StateManager;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StateManager };
}

export { StateManager };
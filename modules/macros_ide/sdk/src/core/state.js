/**
 * @fileoverview Simple State Management for OnlyOffice UI SDK
 * @description Basic state management without over-engineering
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

/**
 * Simple State Management
 * Basic state management for OnlyOffice plugin integration
 */
class State {
    constructor() {
        this.data = new Map();
        this.subscribers = new Map();
    }

    /**
     * Set state value
     * @param {string} key - State key
     * @param {any} value - State value
     */
    set(key, value) {
        const oldValue = this.data.get(key);
        this.data.set(key, value);
        
        // Notify subscribers if value changed
        if (oldValue !== value) {
            this._notify(key, value, oldValue);
        }
    }

    /**
     * Get state value
     * @param {string} key - State key
     * @param {any} defaultValue - Default value if key doesn't exist
     * @returns {any} State value
     */
    get(key, defaultValue = undefined) {
        return this.data.has(key) ? this.data.get(key) : defaultValue;
    }

    /**
     * Check if state key exists
     * @param {string} key - State key
     * @returns {boolean} True if key exists
     */
    has(key) {
        return this.data.has(key);
    }

    /**
     * Delete state key
     * @param {string} key - State key
     * @returns {boolean} True if key was deleted
     */
    delete(key) {
        const hadKey = this.data.has(key);
        const oldValue = this.data.get(key);
        
        if (this.data.delete(key)) {
            this._notify(key, undefined, oldValue);
            return true;
        }
        
        return false;
    }

    /**
     * Subscribe to state changes
     * @param {string} key - State key to watch
     * @param {Function} callback - Callback function
     * @returns {Function} Unsubscribe function
     */
    subscribe(key, callback) {
        if (!this.subscribers.has(key)) {
            this.subscribers.set(key, []);
        }
        
        this.subscribers.get(key).push(callback);
        
        // Return unsubscribe function
        return () => this.unsubscribe(key, callback);
    }

    /**
     * Unsubscribe from state changes
     * @param {string} key - State key
     * @param {Function} callback - Callback function
     */
    unsubscribe(key, callback) {
        const callbacks = this.subscribers.get(key);
        if (!callbacks) return;
        
        const index = callbacks.indexOf(callback);
        if (index > -1) {
            callbacks.splice(index, 1);
        }
        
        if (callbacks.length === 0) {
            this.subscribers.delete(key);
        }
    }

    /**
     * Update state with partial object
     * @param {Object} updates - Object with key-value pairs to update
     */
    update(updates) {
        Object.keys(updates).forEach(key => {
            this.set(key, updates[key]);
        });
    }

    /**
     * Get all state as object
     * @returns {Object} All state data
     */
    getAll() {
        const result = {};
        this.data.forEach((value, key) => {
            result[key] = value;
        });
        return result;
    }

    /**
     * Clear all state
     */
    clear() {
        const keys = Array.from(this.data.keys());
        keys.forEach(key => {
            this.delete(key);
        });
    }

    /**
     * Get state keys
     * @returns {string[]} Array of state keys
     */
    keys() {
        return Array.from(this.data.keys());
    }

    /**
     * Get number of state entries
     * @returns {number} Number of state entries
     */
    size() {
        return this.data.size;
    }

    /**
     * Destroy state manager
     */
    destroy() {
        this.data.clear();
        this.subscribers.clear();
    }

    /**
     * Notify subscribers of state change
     * @param {string} key - State key
     * @param {any} newValue - New value
     * @param {any} oldValue - Old value
     * @private
     */
    _notify(key, newValue, oldValue) {
        const callbacks = this.subscribers.get(key);
        if (!callbacks) return;
        
        callbacks.forEach(callback => {
            try {
                callback(newValue, oldValue, key);
            } catch (error) {
                console.error(`[State] Error in subscriber for ${key}:`, error);
            }
        });
    }
}

export { State };
export default State;
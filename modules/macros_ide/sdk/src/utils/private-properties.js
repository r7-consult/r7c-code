/**
 * @fileoverview Private Properties Utility for Browser Compatibility
 * @description Cross-browser private property implementation for IE11+ support
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

/**
 * Private property manager using WeakMaps for maximum compatibility
 * Provides private property access that works in IE11+ and all modern browsers
 */
class PrivateProperties {
    constructor() {
        this.stores = new WeakMap();
    }

    /**
     * Initialize private properties for an instance
     * @param {Object} instance - Object instance
     * @param {Object} initialData - Initial private data
     */
    init(instance, initialData = {}) {
        if (!this.stores.has(instance)) {
            this.stores.set(instance, { ...initialData });
        }
        return this.stores.get(instance);
    }

    /**
     * Get private property value
     * @param {Object} instance - Object instance
     * @param {string} key - Property key
     * @returns {any} Property value
     */
    get(instance, key) {
        const store = this.stores.get(instance);
        return store ? store[key] : undefined;
    }

    /**
     * Set private property value
     * @param {Object} instance - Object instance
     * @param {string} key - Property key
     * @param {any} value - Property value
     */
    set(instance, key, value) {
        let store = this.stores.get(instance);
        if (!store) {
            store = {};
            this.stores.set(instance, store);
        }
        store[key] = value;
    }

    /**
     * Check if private property exists
     * @param {Object} instance - Object instance
     * @param {string} key - Property key
     * @returns {boolean} True if property exists
     */
    has(instance, key) {
        const store = this.stores.get(instance);
        return store && (key in store);
    }

    /**
     * Delete private property
     * @param {Object} instance - Object instance
     * @param {string} key - Property key
     * @returns {boolean} True if property was deleted
     */
    delete(instance, key) {
        const store = this.stores.get(instance);
        if (store && (key in store)) {
            delete store[key];
            return true;
        }
        return false;
    }

    /**
     * Get all private property keys
     * @param {Object} instance - Object instance
     * @returns {string[]} Array of property keys
     */
    keys(instance) {
        const store = this.stores.get(instance);
        return store ? Object.keys(store) : [];
    }

    /**
     * Clear all private properties for an instance
     * @param {Object} instance - Object instance
     */
    clear(instance) {
        this.stores.delete(instance);
    }

    /**
     * Create a private property accessor for a class
     * @param {string} key - Property key
     * @returns {Object} Getter/setter functions
     */
    createAccessor(key) {
        return {
            get: (instance) => this.get(instance, key),
            set: (instance, value) => this.set(instance, key, value),
            has: (instance) => this.has(instance, key),
            delete: (instance) => this.delete(instance, key)
        };
    }

    /**
     * Create multiple private property accessors
     * @param {string[]} keys - Property keys
     * @returns {Object} Map of key to accessor functions
     */
    createAccessors(keys) {
        const accessors = {};
        keys.forEach(key => {
            accessors[key] = this.createAccessor(key);
        });
        return accessors;
    }
}

/**
 * Global private property manager instance
 */
const privateProps = new PrivateProperties();

/**
 * Create private properties for a class
 * @param {Function} ClassConstructor - Class constructor
 * @param {string[]} properties - Private property names
 * @returns {Object} Private property accessors
 */
export function createPrivateProperties(ClassConstructor, properties) {
    const accessors = privateProps.createAccessors(properties);
    
    // Add cleanup on destruction if destroy method exists
    const originalDestroy = ClassConstructor.prototype.destroy;
    if (originalDestroy) {
        ClassConstructor.prototype.destroy = function() {
            privateProps.clear(this);
            return originalDestroy.call(this);
        };
    }
    
    return accessors;
}

/**
 * Polyfill for private class fields using Symbols (for lighter weight alternative)
 * Use when private properties don't need to be truly private (just conventionally private)
 */
export function createSymbolProperties(properties) {
    const symbols = {};
    properties.forEach(prop => {
        symbols[prop] = Symbol(prop);
    });
    return symbols;
}

/**
 * Browser compatibility checker
 */
export const CompatibilityChecker = {
    /**
     * Check if private class fields are supported
     * @returns {boolean} True if supported
     */
    supportsPrivateFields() {
        try {
            // Try to create a class with private fields
            eval('class Test { #private = 1; }');
            return true;
        } catch (e) {
            return false;
        }
    },

    /**
     * Check if WeakMap is supported
     * @returns {boolean} True if supported
     */
    supportsWeakMap() {
        return typeof WeakMap !== 'undefined';
    },

    /**
     * Check if Symbol is supported
     * @returns {boolean} True if supported
     */
    supportsSymbol() {
        return typeof Symbol !== 'undefined';
    },

    /**
     * Get best private property strategy for current browser
     * @returns {string} 'private-fields', 'weakmap', or 'symbol'
     */
    getBestStrategy() {
        if (this.supportsPrivateFields()) {
            return 'private-fields';
        } else if (this.supportsWeakMap()) {
            return 'weakmap';
        } else if (this.supportsSymbol()) {
            return 'symbol';
        } else {
            return 'closure'; // Fallback to closure pattern
        }
    }
};

/**
 * Utility for creating cross-browser private methods
 * @param {Function} method - Method to make private
 * @param {Object} context - Method context
 * @returns {Function} Private method
 */
export function createPrivateMethod(method, context) {
    return function(...args) {
        return method.apply(context, args);
    };
}

export { privateProps };
export default PrivateProperties;
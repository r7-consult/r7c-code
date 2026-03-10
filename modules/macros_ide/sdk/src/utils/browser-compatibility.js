/**
 * @fileoverview Browser Compatibility Layer for IE11+ Support
 * @description Polyfills and compatibility utilities for older browsers
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

/**
 * Check if we need polyfills
 */
const isIE11 = !!(window.MSInputMethodContext && document.documentMode);
const isOldChrome = navigator.userAgent.indexOf('Chrome') > -1 && 
                  parseInt(navigator.userAgent.match(/Chrome\/(\d+)/)[1]) < 74;
const isOldFirefox = navigator.userAgent.indexOf('Firefox') > -1 && 
                    parseInt(navigator.userAgent.match(/Firefox\/(\d+)/)[1]) < 90;
const isOldSafari = navigator.userAgent.indexOf('Safari') > -1 && 
                   !navigator.userAgent.indexOf('Chrome') > -1 &&
                   parseInt(navigator.userAgent.match(/Version\/(\d+)/)[1]) < 14;

const needsPolyfills = isIE11 || isOldChrome || isOldFirefox || isOldSafari;

/**
 * Array.from polyfill for IE11
 */
if (!Array.from) {
    Array.from = function(arrayLike, mapFn, thisArg) {
        const C = this;
        const items = Object(arrayLike);
        if (arrayLike == null) {
            throw new TypeError('Array.from requires an array-like object - not null or undefined');
        }
        const len = parseInt(items.length) || 0;
        const A = typeof C === 'function' ? Object(new C(len)) : new Array(len);
        let k = 0;
        let kValue;
        while (k < len) {
            kValue = items[k];
            if (mapFn) {
                A[k] = typeof thisArg === 'undefined' ? mapFn(kValue, k) : mapFn.call(thisArg, kValue, k);
            } else {
                A[k] = kValue;
            }
            k += 1;
        }
        A.length = len;
        return A;
    };
}

/**
 * Object.assign polyfill for IE11
 */
if (typeof Object.assign !== 'function') {
    Object.assign = function(target) {
        'use strict';
        if (target == null) {
            throw new TypeError('Cannot convert undefined or null to object');
        }
        const to = Object(target);
        for (let index = 1; index < arguments.length; index++) {
            const nextSource = arguments[index];
            if (nextSource != null) {
                for (const nextKey in nextSource) {
                    if (Object.prototype.hasOwnProperty.call(nextSource, nextKey)) {
                        to[nextKey] = nextSource[nextKey];
                    }
                }
            }
        }
        return to;
    };
}

/**
 * String.prototype.includes polyfill for IE11
 */
if (!String.prototype.includes) {
    String.prototype.includes = function(search, start) {
        'use strict';
        if (typeof start !== 'number') {
            start = 0;
        }
        if (start + search.length > this.length) {
            return false;
        } else {
            return this.indexOf(search, start) !== -1;
        }
    };
}

/**
 * String.prototype.startsWith polyfill for IE11
 */
if (!String.prototype.startsWith) {
    String.prototype.startsWith = function(searchString, position) {
        position = position || 0;
        return this.substr(position, searchString.length) === searchString;
    };
}

/**
 * String.prototype.endsWith polyfill for IE11
 */
if (!String.prototype.endsWith) {
    String.prototype.endsWith = function(searchString, length) {
        if (length === undefined || length > this.length) {
            length = this.length;
        }
        return this.substring(length - searchString.length, length) === searchString;
    };
}

/**
 * fetch polyfill for IE11
 * Simplified implementation - for production use a full polyfill like whatwg-fetch
 */
if (!window.fetch) {
    window.fetch = function(url, options) {
        return new Promise(function(resolve, reject) {
            const xhr = new XMLHttpRequest();
            const method = (options && options.method) || 'GET';
            const headers = (options && options.headers) || {};
            const body = options && options.body;

            xhr.open(method, url);

            // Set headers
            for (const header in headers) {
                if (headers.hasOwnProperty(header)) {
                    xhr.setRequestHeader(header, headers[header]);
                }
            }

            xhr.onload = function() {
                const response = {
                    ok: xhr.status >= 200 && xhr.status < 300,
                    status: xhr.status,
                    statusText: xhr.statusText,
                    text: function() {
                        return Promise.resolve(xhr.responseText);
                    },
                    json: function() {
                        return Promise.resolve(JSON.parse(xhr.responseText));
                    }
                };
                resolve(response);
            };

            xhr.onerror = function() {
                reject(new Error('Network Error'));
            };

            xhr.send(body);
        });
    };
}

/**
 * performance.now polyfill for IE11
 */
if (!window.performance || !window.performance.now) {
    if (!window.performance) {
        window.performance = {};
    }
    window.performance.now = function() {
        return Date.now();
    };
}

/**
 * Promise polyfill for IE11 (simplified)
 * For production, use a full polyfill like es6-promise
 */
if (typeof Promise === 'undefined') {
    window.Promise = function(executor) {
        const self = this;
        self.state = 'pending';
        self.value = undefined;
        self.handlers = [];

        function resolve(result) {
            if (self.state === 'pending') {
                self.state = 'fulfilled';
                self.value = result;
                self.handlers.forEach(handle);
                self.handlers = null;
            }
        }

        function reject(error) {
            if (self.state === 'pending') {
                self.state = 'rejected';
                self.value = error;
                self.handlers.forEach(handle);
                self.handlers = null;
            }
        }

        function handle(handler) {
            if (self.state === 'pending') {
                self.handlers.push(handler);
            } else {
                if (self.state === 'fulfilled' && typeof handler.onFulfilled === 'function') {
                    handler.onFulfilled(self.value);
                }
                if (self.state === 'rejected' && typeof handler.onRejected === 'function') {
                    handler.onRejected(self.value);
                }
            }
        }

        self.then = function(onFulfilled, onRejected) {
            return new Promise(function(resolve, reject) {
                handle({
                    onFulfilled: function(result) {
                        try {
                            resolve(onFulfilled ? onFulfilled(result) : result);
                        } catch (ex) {
                            reject(ex);
                        }
                    },
                    onRejected: function(error) {
                        try {
                            resolve(onRejected ? onRejected(error) : error);
                        } catch (ex) {
                            reject(ex);
                        }
                    }
                });
            });
        };

        self.catch = function(onRejected) {
            return self.then(null, onRejected);
        };

        executor(resolve, reject);
    };

    Promise.resolve = function(value) {
        return new Promise(function(resolve) {
            resolve(value);
        });
    };

    Promise.reject = function(error) {
        return new Promise(function(resolve, reject) {
            reject(error);
        });
    };

    Promise.all = function(promises) {
        return new Promise(function(resolve, reject) {
            let count = 0;
            const results = [];
            if (promises.length === 0) {
                resolve(results);
                return;
            }
            promises.forEach(function(promise, index) {
                Promise.resolve(promise).then(function(value) {
                    count++;
                    results[index] = value;
                    if (count === promises.length) {
                        resolve(results);
                    }
                }, reject);
            });
        });
    };
}

/**
 * Console polyfill for IE11
 */
if (!window.console) {
    window.console = {
        log: function() {},
        error: function() {},
        warn: function() {},
        info: function() {},
        debug: function() {},
        group: function() {},
        groupEnd: function() {}
    };
}

/**
 * CustomEvent polyfill for IE11
 */
if (typeof window.CustomEvent !== 'function') {
    function CustomEvent(event, params) {
        params = params || { bubbles: false, cancelable: false, detail: undefined };
        const evt = document.createEvent('CustomEvent');
        evt.initCustomEvent(event, params.bubbles, params.cancelable, params.detail);
        return evt;
    }

    CustomEvent.prototype = window.Event.prototype;
    window.CustomEvent = CustomEvent;
}

/**
 * Element.matches polyfill for IE11
 */
if (!Element.prototype.matches) {
    Element.prototype.matches = Element.prototype.msMatchesSelector || 
                                Element.prototype.webkitMatchesSelector;
}

/**
 * Element.closest polyfill for IE11
 */
if (!Element.prototype.closest) {
    Element.prototype.closest = function(s) {
        let el = this;
        do {
            if (el.matches(s)) return el;
            el = el.parentElement || el.parentNode;
        } while (el !== null && el.nodeType === 1);
        return null;
    };
}

/**
 * NodeList.forEach polyfill for IE11
 */
if (window.NodeList && !NodeList.prototype.forEach) {
    NodeList.prototype.forEach = Array.prototype.forEach;
}

/**
 * WeakMap polyfill for very old browsers
 */
if (typeof WeakMap === 'undefined') {
    window.WeakMap = function() {
        this._data = [];
        
        this.set = function(key, value) {
            const index = this._data.findIndex(item => item.key === key);
            if (index !== -1) {
                this._data[index].value = value;
            } else {
                this._data.push({ key: key, value: value });
            }
            return this;
        };
        
        this.get = function(key) {
            const item = this._data.find(item => item.key === key);
            return item ? item.value : undefined;
        };
        
        this.has = function(key) {
            return this._data.some(item => item.key === key);
        };
        
        this.delete = function(key) {
            const index = this._data.findIndex(item => item.key === key);
            if (index !== -1) {
                this._data.splice(index, 1);
                return true;
            }
            return false;
        };
    };
}

/**
 * Optional chaining and nullish coalescing operator helpers
 * These can't be polyfilled at runtime, so we provide helper functions
 */
export const SafeAccess = {
    /**
     * Safe property access (optional chaining alternative)
     * @param {Object} obj - Object to access
     * @param {string} path - Property path (e.g., 'a.b.c')
     * @param {any} defaultValue - Default value if path doesn't exist
     * @returns {any} Property value or default
     */
    get(obj, path, defaultValue = undefined) {
        if (!obj || typeof path !== 'string') {
            return defaultValue;
        }
        
        const keys = path.split('.');
        let current = obj;
        
        for (let i = 0; i < keys.length; i++) {
            if (current == null || typeof current !== 'object') {
                return defaultValue;
            }
            current = current[keys[i]];
        }
        
        return current !== undefined ? current : defaultValue;
    },

    /**
     * Nullish coalescing alternative
     * @param {any} value - Value to check
     * @param {any} defaultValue - Default value if nullish
     * @returns {any} Value or default
     */
    nullish(value, defaultValue) {
        return value != null ? value : defaultValue;
    },

    /**
     * Safe method call
     * @param {Object} obj - Object containing method
     * @param {string} method - Method name
     * @param {Array} args - Method arguments
     * @param {any} defaultValue - Default return value
     * @returns {any} Method result or default
     */
    call(obj, method, args = [], defaultValue = undefined) {
        if (obj && typeof obj[method] === 'function') {
            try {
                return obj[method].apply(obj, args);
            } catch (error) {
                console.warn('Safe call failed:', error);
                return defaultValue;
            }
        }
        return defaultValue;
    }
};

/**
 * Browser capability detection
 */
export const BrowserSupport = {
    privateFields: needsPolyfills ? false : true,
    optionalChaining: !isIE11 && !isOldChrome && !isOldFirefox,
    nullishCoalescing: !isIE11 && !isOldChrome && !isOldFirefox,
    asyncAwait: !isIE11,
    arrowFunctions: !isIE11,
    classes: !isIE11,
    destructuring: !isIE11,
    modules: !isIE11,
    fetch: !!window.fetch,
    promises: !!window.Promise,
    weakMap: !!window.WeakMap,
    customElements: !!window.customElements,
    shadowDOM: !!Element.prototype.attachShadow,
    
    /**
     * Get recommended feature usage strategy
     * @returns {Object} Strategy recommendations
     */
    getStrategy() {
        return {
            usePrivateFields: this.privateFields,
            useOptionalChaining: this.optionalChaining,
            useNullishCoalescing: this.nullishCoalescing,
            useAsyncAwait: this.asyncAwait,
            transpileRequired: isIE11 || isOldChrome || isOldFirefox,
            polyfillsRequired: needsPolyfills
        };
    }
};

/**
 * Initialize compatibility layer
 */
export function initializeCompatibility() {
    if (needsPolyfills) {
        console.log('[Compatibility] Browser polyfills loaded for IE11+ support');
    }
    
    // Add browser detection to global scope for debugging
    if (typeof window !== 'undefined') {
        window.__SDK_BROWSER_SUPPORT__ = BrowserSupport;
    }
    
    return BrowserSupport;
}

// Auto-initialize when module loads
initializeCompatibility();

export default {
    SafeAccess,
    BrowserSupport,
    initializeCompatibility,
    needsPolyfills,
    isIE11
};
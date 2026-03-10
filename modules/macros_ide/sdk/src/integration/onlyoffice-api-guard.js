/**
 * @fileoverview OnlyOffice API Guard - Robust API availability checking
 * @description Handles OnlyOffice API availability, version checking, and graceful degradation
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 * @created 2024-01-19
 */

import { APIError, ValidationError, ComponentError, createDefaultErrorHandler } from '../core/error-handler.js';

/**
 * OnlyOffice API Guard
 * Provides robust checking for OnlyOffice API availability and compatibility
 * Handles graceful degradation when API is not available
 */
class OnlyOfficeAPIGuard {
    #isAvailable = false;
    #apiVersion = null;
    #editorType = null;
    #capabilities = new Set();
    #initializationPromise = null;
    #eventHandlers = new Map();
    #originalHandlers = new Map();
    #retryAttempts = 0;
    #maxRetries = 5;
    #retryDelay = 1000;
    #errorHandler = null;

    /**
     * Creates a new OnlyOffice API Guard
     * @param {Object} options - Configuration options
     * @param {number} [options.maxRetries=5] - Maximum API detection retries
     * @param {number} [options.retryDelay=1000] - Delay between retries in ms
     * @param {number} [options.timeout=30000] - Maximum time to wait for API
     * @param {boolean} [options.gracefulDegradation=true] - Enable graceful degradation
     */
    constructor(options = {}) {
        try {
            // ERROR HANDLING: Initialize error handler first
            this.#errorHandler = createDefaultErrorHandler(options);
            
            // VALIDATION: Validate configuration
            this.#validateConfig(options);
            
            this.config = {
                maxRetries: 5,
                retryDelay: 1000,
                timeout: 30000,
                gracefulDegradation: true,
                requiredVersion: '6.0.0',
                ...options
            };

            this.#setupAPIDetection();
        } catch (error) {
            throw new ComponentError('OnlyOfficeAPIGuard', 'constructor', error.message, error);
        }
    }

    /**
     * Initializes and waits for OnlyOffice API to be available
     * @returns {Promise<boolean>} True if API is available
     */
    async initialize() {
        if (this.#initializationPromise) {
            return this.#initializationPromise;
        }

        this.#initializationPromise = this.#waitForAPI();
        return this.#initializationPromise;
    }

    /**
     * Checks if OnlyOffice API is currently available
     * @returns {boolean} True if API is available
     */
    isAPIAvailable() {
        return this.#isAvailable;
    }

    /**
     * Gets the detected OnlyOffice API version
     * @returns {string|null} API version or null if not detected
     */
    getAPIVersion() {
        return this.#apiVersion;
    }

    /**
     * Gets the detected editor type
     * @returns {string|null} Editor type (word, cell, slide) or null
     */
    getEditorType() {
        return this.#editorType;
    }

    /**
     * Checks if a specific API capability is available
     * @param {string} capability - Capability to check
     * @returns {boolean} True if capability is available
     */
    hasCapability(capability) {
        return this.#capabilities.has(capability);
    }

    /**
     * Gets all available API capabilities
     * @returns {Array<string>} List of available capabilities
     */
    getCapabilities() {
        return Array.from(this.#capabilities);
    }

    /**
     * Safely calls an OnlyOffice API method with error handling
     * @param {Function} apiCall - Function that calls the OnlyOffice API
     * @param {any} [fallback=null] - Fallback value if API fails
     * @returns {Promise<any>} API result or fallback value
     */
    async safeAPICall(apiCall, fallback = null) {
        // ERROR HANDLING: Validate parameters
        if (typeof apiCall !== 'function') {
            const error = new ValidationError('apiCall', apiCall, { type: 'function' });
            this.#errorHandler?.handleError(error);
            return fallback;
        }
        
        if (!this.#isAvailable) {
            const warning = new APIError('safeAPICall', 'API not available, returning fallback');
            this.#errorHandler?.handleError(warning, { fallback });
            return fallback;
        }

        try {
            // Add timeout protection
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('API call timeout')), this.config.timeout);
            });
            
            return await Promise.race([apiCall(), timeoutPromise]);
        } catch (error) {
            // ERROR HANDLING: Comprehensive API error handling
            const apiError = new APIError('safeAPICall', error.message || 'API call failed', error);
            
            // Attempt recovery if this is a recoverable error
            if (this.#isRecoverableError(error)) {
                apiError.recoverable = true;
                apiError.recovery = async () => {
                    // Wait and retry API detection
                    await this.#delay(this.config.retryDelay);
                    return this.initialize();
                };
            }
            
            const recovered = await this.#errorHandler?.handleError(apiError, {
                apiCall: apiCall.toString().substring(0, 100),
                fallback,
                available: this.#isAvailable
            });
            
            if (!recovered) {
                console.error('[OnlyOffice API Guard] API call failed:', error);
            }
            
            return fallback;
        }
    }

    /**
     * Registers an event handler with conflict prevention
     * @param {string} eventName - OnlyOffice event name
     * @param {Function} handler - Event handler function
     * @param {boolean} [chain=true] - Whether to chain with existing handlers
     */
    registerEventHandler(eventName, handler, chain = true) {
        if (!this.#isAvailable) {
            console.warn(`[OnlyOffice API Guard] Cannot register ${eventName} - API not available`);
            return;
        }

        const plugin = window.Asc?.plugin;
        if (!plugin) return;

        // Store original handler if it exists
        if (plugin[eventName] && !this.#originalHandlers.has(eventName)) {
            this.#originalHandlers.set(eventName, plugin[eventName]);
        }

        // Create chained handler if requested
        if (chain && this.#originalHandlers.has(eventName)) {
            const originalHandler = this.#originalHandlers.get(eventName);
            plugin[eventName] = (...args) => {
                try {
                    // Call original handler first
                    if (originalHandler) {
                        originalHandler(...args);
                    }
                    // Then call our handler
                    handler(...args);
                } catch (error) {
                    console.error(`[OnlyOffice API Guard] Event handler error for ${eventName}:`, error);
                }
            };
        } else {
            plugin[eventName] = handler;
        }

        this.#eventHandlers.set(eventName, handler);
        console.log(`[OnlyOffice API Guard] Registered event handler: ${eventName}`);
    }

    /**
     * Unregisters an event handler and restores original
     * @param {string} eventName - OnlyOffice event name
     */
    unregisterEventHandler(eventName) {
        const plugin = window.Asc?.plugin;
        if (!plugin) return;

        // Restore original handler if it exists
        if (this.#originalHandlers.has(eventName)) {
            plugin[eventName] = this.#originalHandlers.get(eventName);
            this.#originalHandlers.delete(eventName);
        } else {
            delete plugin[eventName];
        }

        this.#eventHandlers.delete(eventName);
        console.log(`[OnlyOffice API Guard] Unregistered event handler: ${eventName}`);
    }

    /**
     * Gets plugin information safely
     * @returns {Object} Plugin information or default values
     */
    getPluginInfo() {
        return this.safeAPICall(() => {
            const plugin = window.Asc?.plugin;
            return {
                guid: plugin?.guid || 'unknown',
                version: plugin?.version || '1.0.0',
                variations: plugin?.variations || [],
                lang: plugin?.lang || 'en'
            };
        }, {
            guid: 'unknown',
            version: '1.0.0', 
            variations: [],
            lang: 'en'
        });
    }

    /**
     * Gets current document selection safely
     * @returns {Promise<any>} Selection data or null
     */
    async getSelection() {
        return this.safeAPICall(async () => {
            const plugin = window.Asc?.plugin;
            if (!plugin?.executeMethod) {
                throw new APIError('getSelection', 'executeMethod not available');
            }

            return new Promise((resolve, reject) => {
                // Add timeout for the API call
                const timeout = setTimeout(() => {
                    reject(new Error('GetSelectedText timeout'));
                }, 5000);
                
                try {
                    plugin.executeMethod('GetSelectedText', [], (result) => {
                        clearTimeout(timeout);
                        resolve(result);
                    });
                } catch (error) {
                    clearTimeout(timeout);
                    reject(error);
                }
            });
        }, null);
    }

    /**
     * Inserts content into document safely
     * @param {any} content - Content to insert
     * @returns {Promise<boolean>} True if successful
     */
    async insertContent(content) {
        return this.safeAPICall(async () => {
            const plugin = window.Asc?.plugin;
            if (!plugin?.executeMethod) return false;

            return new Promise((resolve) => {
                const method = this.#getInsertMethod();
                plugin.executeMethod(method, [content], (result) => {
                    resolve(result !== false);
                });
            });
        }, false);
    }

    /**
     * Destroys the API guard and cleans up
     */
    destroy() {
        // Unregister all event handlers
        for (const eventName of this.#eventHandlers.keys()) {
            this.unregisterEventHandler(eventName);
        }

        // Clear state
        this.#eventHandlers.clear();
        this.#originalHandlers.clear();
        this.#capabilities.clear();
        this.#isAvailable = false;
        this.#initializationPromise = null;

        console.log('[OnlyOffice API Guard] Destroyed and cleaned up');
    }

    /**
     * Sets up API detection
     * @private
     */
    #setupAPIDetection() {
        // Check if API is already available
        if (this.#checkAPIAvailability()) {
            this.#initializeAPIInfo();
            return;
        }

        // Set up polling for API availability
        this.#pollForAPI();
    }

    /**
     * Waits for API to become available with timeout
     * @returns {Promise<boolean>} True if API becomes available
     * @private
     */
    async #waitForAPI() {
        const startTime = Date.now();
        
        while (Date.now() - startTime < this.config.timeout) {
            if (this.#checkAPIAvailability()) {
                this.#initializeAPIInfo();
                return true;
            }
            
            await this.#delay(this.config.retryDelay);
            this.#retryAttempts++;
        }

        console.warn('[OnlyOffice API Guard] API not available after timeout');
        return false;
    }

    /**
     * Polls for API availability
     * @private
     */
    #pollForAPI() {
        const poll = () => {
            if (this.#checkAPIAvailability()) {
                this.#initializeAPIInfo();
                return;
            }

            if (this.#retryAttempts < this.#maxRetries) {
                this.#retryAttempts++;
                setTimeout(poll, this.config.retryDelay);
            } else {
                console.warn('[OnlyOffice API Guard] Max retries reached, API not available');
            }
        };

        setTimeout(poll, 100); // Initial delay
    }

    /**
     * Checks if OnlyOffice API is available
     * @returns {boolean} True if API is available
     * @private
     */
    #checkAPIAvailability() {
        try {
            return !!(
                typeof window !== 'undefined' &&
                window.Asc &&
                window.Asc.plugin &&
                typeof window.Asc.plugin.init === 'function'
            );
        } catch (error) {
            return false;
        }
    }

    /**
     * Initializes API information
     * @private
     */
    #initializeAPIInfo() {
        try {
            this.#isAvailable = true;
            this.#detectAPIVersion();
            this.#detectEditorType();
            this.#detectCapabilities();
            
            console.log('[OnlyOffice API Guard] API initialized:', {
                version: this.#apiVersion,
                editorType: this.#editorType,
                capabilities: this.getCapabilities()
            });
        } catch (error) {
            console.error('[OnlyOffice API Guard] Failed to initialize API info:', error);
            this.#isAvailable = false;
        }
    }

    /**
     * Detects OnlyOffice API version
     * @private
     */
    #detectAPIVersion() {
        try {
            // Try to get version from plugin info
            const plugin = window.Asc?.plugin;
            this.#apiVersion = plugin?.version || 'unknown';
        } catch (error) {
            this.#apiVersion = 'unknown';
        }
    }

    /**
     * Detects editor type (word, cell, slide)
     * @private
     */
    #detectEditorType() {
        try {
            if (typeof Api !== 'undefined') {
                if (Api.GetActiveSheet) {
                    this.#editorType = 'cell';
                } else if (Api.GetDocument) {
                    this.#editorType = 'word';
                } else if (Api.GetPresentation) {
                    this.#editorType = 'slide';
                }
            }
        } catch (error) {
            this.#editorType = 'unknown';
        }
    }

    /**
     * Detects available API capabilities
     * @private
     */
    #detectCapabilities() {
        const plugin = window.Asc?.plugin;
        if (!plugin) return;

        // Check for common capabilities
        const capabilityChecks = {
            'executeMethod': () => typeof plugin.executeMethod === 'function',
            'callCommand': () => typeof plugin.callCommand === 'function',
            'resizeWindow': () => typeof plugin.resizeWindow === 'function',
            'button': () => typeof plugin.button === 'function',
            'getTheme': () => plugin.theme !== undefined,
            'onThemeChanged': () => typeof plugin.onThemeChanged === 'function'
        };

        for (const [capability, check] of Object.entries(capabilityChecks)) {
            try {
                if (check()) {
                    this.#capabilities.add(capability);
                }
            } catch (error) {
                // Capability not available
            }
        }
    }

    /**
     * Gets appropriate insert method based on editor type
     * @returns {string} Insert method name
     * @private
     */
    #getInsertMethod() {
        switch (this.#editorType) {
            case 'word': return 'AddText';
            case 'cell': return 'SetText';
            case 'slide': return 'AddText';
            default: return 'AddText';
        }
    }

    /**
     * Delays execution
     * @param {number} ms - Milliseconds to delay
     * @returns {Promise<void>}
     * @private
     */
    /**
     * Validates API Guard configuration
     * @param {Object} options - Configuration options
     * @throws {ValidationError} If validation fails
     * @private
     */
    #validateConfig(options) {
        if (!options || typeof options !== 'object') {
            return; // Allow empty or undefined options
        }
        
        const schema = {
            maxRetries: { type: 'number', min: 0, max: 20 },
            retryDelay: { type: 'number', min: 100, max: 10000 },
            timeout: { type: 'number', min: 1000, max: 300000 },
            gracefulDegradation: { type: 'boolean' },
            requiredVersion: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' },
            debug: { type: 'boolean' },
            enableTelemetry: { type: 'boolean' }
        };
        
        this.#errorHandler?.validateConfig(options, schema, 'OnlyOfficeAPIGuard');
    }
    
    /**
     * Determines if an error is recoverable
     * @param {Error} error - Error to check
     * @returns {boolean} True if recoverable
     * @private
     */
    #isRecoverableError(error) {
        const recoverableMessages = [
            'timeout',
            'not available',
            'network error',
            'connection',
            'temporary'
        ];
        
        const message = error.message?.toLowerCase() || '';
        return recoverableMessages.some(msg => message.includes(msg));
    }

    #delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

// Export OnlyOffice API Guard
if (typeof window !== 'undefined') {
    window.OnlyOfficeAPIGuard = OnlyOfficeAPIGuard;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = OnlyOfficeAPIGuard;
}

export default OnlyOfficeAPIGuard;

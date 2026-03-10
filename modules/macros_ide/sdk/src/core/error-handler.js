/**
 * @fileoverview Comprehensive Error Handling System for OnlyOffice UI SDK
 * @description Centralized error handling, validation, and recovery mechanisms
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

/**
 * Base SDK Error Class
 * Provides structured error information with context and recovery hints
 */
class SDKError extends Error {
    constructor(message, code = 'SDK_ERROR', context = {}) {
        super(message);
        this.name = 'SDKError';
        this.code = code;
        this.context = context;
        this.timestamp = new Date().toISOString();
        this.recoverable = false;
        
        // Capture stack trace
        if (Error.captureStackTrace) {
            Error.captureStackTrace(this, SDKError);
        }
    }

    /**
     * Creates an error with recovery information
     * @param {string} message - Error message
     * @param {string} code - Error code
     * @param {Object} context - Error context
     * @param {Function} recovery - Recovery function
     * @returns {SDKError} Error instance
     */
    static recoverable(message, code, context = {}, recovery = null) {
        const error = new SDKError(message, code, context);
        error.recoverable = true;
        error.recovery = recovery;
        return error;
    }

    /**
     * Converts error to JSON for logging/telemetry
     * @returns {Object} Error as JSON object
     */
    toJSON() {
        return {
            name: this.name,
            message: this.message,
            code: this.code,
            context: this.context,
            timestamp: this.timestamp,
            recoverable: this.recoverable,
            stack: this.stack
        };
    }
}

/**
 * Configuration Validation Error
 */
class ConfigError extends SDKError {
    constructor(field, message, value = null) {
        super(`Configuration error in field '${field}': ${message}`, 'CONFIG_ERROR', {
            field,
            value,
            suggestion: 'Check the SDK documentation for valid configuration options'
        });
        this.name = 'ConfigError';
    }
}

/**
 * Component Initialization Error
 */
class ComponentError extends SDKError {
    constructor(component, phase, message, cause = null) {
        super(`Component '${component}' failed during ${phase}: ${message}`, 'COMPONENT_ERROR', {
            component,
            phase,
            cause: cause?.message || cause,
            suggestion: 'Verify component dependencies and configuration'
        });
        this.name = 'ComponentError';
    }
}

/**
 * OnlyOffice API Integration Error
 */
class APIError extends SDKError {
    constructor(operation, message, apiResponse = null) {
        super(`OnlyOffice API error during ${operation}: ${message}`, 'API_ERROR', {
            operation,
            apiResponse,
            suggestion: 'Check OnlyOffice API availability and permissions'
        });
        this.name = 'APIError';
        this.recoverable = true;
    }
}

/**
 * Validation Error
 */
class ValidationError extends SDKError {
    constructor(field, value, rules, message = null) {
        const msg = message || `Validation failed for field '${field}' with value '${value}'`;
        super(msg, 'VALIDATION_ERROR', {
            field,
            value,
            rules,
            suggestion: 'Ensure the value meets the specified validation rules'
        });
        this.name = 'ValidationError';
    }
}

/**
 * Centralized Error Handler
 * Provides logging, recovery, and telemetry for all SDK errors
 */
class ErrorHandler {
    #eventSystem = null;
    #config = {
        logLevel: 'error',
        enableTelemetry: false,
        enableRecovery: true,
        maxRecoveryAttempts: 3,
        silentErrors: false
    };
    #recoveryAttempts = new Map();

    /**
     * Creates a new Error Handler
     * @param {Object} options - Configuration options
     * @param {Object} [options.eventSystem] - Event system for error broadcasting
     * @param {string} [options.logLevel='error'] - Minimum log level
     * @param {boolean} [options.enableTelemetry=false] - Enable error telemetry
     * @param {boolean} [options.enableRecovery=true] - Enable automatic recovery
     */
    constructor(options = {}) {
        this.#config = { ...this.#config, ...options };
        this.#eventSystem = options.eventSystem;
        
        // Setup global error handlers
        this.#setupGlobalHandlers();
    }

    /**
     * Handles an error with logging, recovery, and telemetry
     * @param {Error} error - Error to handle
     * @param {Object} [context={}] - Additional context
     * @returns {boolean} True if error was recovered
     */
    async handleError(error, context = {}) {
        const errorInfo = this.#enrichError(error, context);
        
        // Log the error
        this.#logError(errorInfo);
        
        // Emit error event
        this.#emitErrorEvent(errorInfo);
        
        // Attempt recovery if enabled and available
        let recovered = false;
        if (this.#config.enableRecovery && error.recoverable && error.recovery) {
            recovered = await this.#attemptRecovery(error, errorInfo);
        }
        
        // Send telemetry if enabled
        if (this.#config.enableTelemetry) {
            this.#sendTelemetry(errorInfo, recovered);
        }
        
        return recovered;
    }

    /**
     * Validates a configuration object against a schema
     * @param {Object} config - Configuration to validate
     * @param {Object} schema - Validation schema
     * @param {string} [context='configuration'] - Context name for errors
     * @throws {ValidationError} If validation fails
     */
    validateConfig(config, schema, context = 'configuration') {
        if (!config || typeof config !== 'object') {
            throw new ConfigError(context, 'Configuration must be an object', config);
        }

        for (const [field, rules] of Object.entries(schema)) {
            this.#validateField(config, field, rules, context);
        }
    }

    /**
     * Validates a parameter with specified rules
     * @param {any} value - Value to validate
     * @param {Object} rules - Validation rules
     * @param {string} field - Field name for error messages
     * @throws {ValidationError} If validation fails
     */
    validateParameter(value, rules, field) {
        this.#validateValue(value, rules, field);
    }

    /**
     * Creates a safe wrapper for async functions with error handling
     * @param {Function} fn - Function to wrap
     * @param {Object} [options={}] - Wrapper options
     * @returns {Function} Wrapped function
     */
    wrapAsync(fn, options = {}) {
        const { context = 'async operation', fallback = null } = options;
        
        return async (...args) => {
            try {
                return await fn(...args);
            } catch (error) {
                const handled = await this.handleError(error, { context, args });
                
                if (!handled) {
                    if (fallback !== null) {
                        return fallback;
                    }
                    throw error;
                }
                
                return fallback;
            }
        };
    }

    /**
     * Creates a safe wrapper for sync functions with error handling
     * @param {Function} fn - Function to wrap
     * @param {Object} [options={}] - Wrapper options
     * @returns {Function} Wrapped function
     */
    wrapSync(fn, options = {}) {
        const { context = 'sync operation', fallback = null } = options;
        
        return (...args) => {
            try {
                return fn(...args);
            } catch (error) {
                this.handleError(error, { context, args });
                
                if (fallback !== null) {
                    return fallback;
                }
                throw error;
            }
        };
    }

    /**
     * Sets up global error handlers
     * @private
     */
    #setupGlobalHandlers() {
        if (typeof window !== 'undefined') {
            // Handle unhandled promise rejections
            window.addEventListener('unhandledrejection', (event) => {
                const error = new SDKError(
                    'Unhandled promise rejection',
                    'UNHANDLED_REJECTION',
                    { reason: event.reason }
                );
                this.handleError(error, { global: true });
                
                if (!this.#config.silentErrors) {
                    console.error('[SDK] Unhandled promise rejection:', event.reason);
                }
            });

            // Handle global errors
            window.addEventListener('error', (event) => {
                const error = new SDKError(
                    event.message || 'Global error',
                    'GLOBAL_ERROR',
                    {
                        filename: event.filename,
                        lineno: event.lineno,
                        colno: event.colno
                    }
                );
                this.handleError(error, { global: true });
            });
        }
    }

    /**
     * Enriches error with additional context
     * @param {Error} error - Original error
     * @param {Object} context - Additional context
     * @returns {Object} Enriched error information
     * @private
     */
    #enrichError(error, context) {
        return {
            error,
            context,
            timestamp: new Date().toISOString(),
            userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
            url: typeof window !== 'undefined' ? window.location?.href : 'unknown',
            sdkVersion: '1.0.0' // Would come from package.json
        };
    }

    /**
     * Logs error based on configured log level
     * @param {Object} errorInfo - Enriched error information
     * @private
     */
    #logError(errorInfo) {
        const { error } = errorInfo;
        const prefix = '[SDK Error Handler]';
        
        if (this.#config.logLevel === 'debug') {
            console.group(`${prefix} ${error.name}: ${error.message}`);
            console.error('Error:', error);
            console.log('Context:', errorInfo.context);
            console.log('Timestamp:', errorInfo.timestamp);
            if (error.stack) console.log('Stack:', error.stack);
            console.groupEnd();
        } else if (this.#config.logLevel === 'error') {
            console.error(`${prefix} ${error.name}: ${error.message}`, {
                context: errorInfo.context,
                recoverable: error.recoverable
            });
        }
    }

    /**
     * Emits error event through event system
     * @param {Object} errorInfo - Enriched error information
     * @private
     */
    #emitErrorEvent(errorInfo) {
        if (this.#eventSystem) {
            this.#eventSystem.emit('sdk:error', errorInfo);
        }
    }

    /**
     * Attempts error recovery
     * @param {Error} error - Error to recover from
     * @param {Object} errorInfo - Error information
     * @returns {boolean} True if recovery succeeded
     * @private
     */
    async #attemptRecovery(error, errorInfo) {
        const errorKey = `${error.code}_${error.message}`;
        const attempts = this.#recoveryAttempts.get(errorKey) || 0;
        
        if (attempts >= this.#config.maxRecoveryAttempts) {
            console.warn('[SDK Error Handler] Max recovery attempts reached for:', error.message);
            return false;
        }
        
        this.#recoveryAttempts.set(errorKey, attempts + 1);
        
        try {
            if (typeof error.recovery === 'function') {
                await error.recovery(errorInfo);
                console.log('[SDK Error Handler] Recovery successful for:', error.message);
                this.#recoveryAttempts.delete(errorKey); // Reset on success
                return true;
            }
        } catch (recoveryError) {
            console.error('[SDK Error Handler] Recovery failed:', recoveryError);
        }
        
        return false;
    }

    /**
     * Validates a field against rules
     * @param {Object} config - Configuration object
     * @param {string} field - Field name
     * @param {Object} rules - Validation rules
     * @param {string} context - Context for error messages
     * @throws {ValidationError} If validation fails
     * @private
     */
    #validateField(config, field, rules, context) {
        const value = config[field];
        
        // Check required fields
        if (rules.required && (value === undefined || value === null)) {
            throw new ConfigError(field, 'Required field is missing');
        }
        
        // Skip validation if field is not present and not required
        if (value === undefined || value === null) {
            return;
        }
        
        this.#validateValue(value, rules, field);
    }

    /**
     * Validates a value against rules
     * @param {any} value - Value to validate
     * @param {Object} rules - Validation rules
     * @param {string} field - Field name
     * @throws {ValidationError} If validation fails
     * @private
     */
    #validateValue(value, rules, field) {
        // Type validation
        if (rules.type && typeof value !== rules.type) {
            throw new ValidationError(field, value, rules, 
                `Expected ${rules.type}, got ${typeof value}`);
        }
        
        // Enum validation
        if (rules.enum && !rules.enum.includes(value)) {
            throw new ValidationError(field, value, rules,
                `Invalid value. Expected one of: ${rules.enum.join(', ')}`);
        }
        
        // Range validation for numbers
        if (typeof value === 'number') {
            if (rules.min !== undefined && value < rules.min) {
                throw new ValidationError(field, value, rules,
                    `Value ${value} is below minimum ${rules.min}`);
            }
            if (rules.max !== undefined && value > rules.max) {
                throw new ValidationError(field, value, rules,
                    `Value ${value} is above maximum ${rules.max}`);
            }
        }
        
        // String length validation
        if (typeof value === 'string') {
            if (rules.minLength !== undefined && value.length < rules.minLength) {
                throw new ValidationError(field, value, rules,
                    `String length ${value.length} is below minimum ${rules.minLength}`);
            }
            if (rules.maxLength !== undefined && value.length > rules.maxLength) {
                throw new ValidationError(field, value, rules,
                    `String length ${value.length} is above maximum ${rules.maxLength}`);
            }
        }
        
        // Pattern validation
        if (rules.pattern && typeof value === 'string') {
            const regex = new RegExp(rules.pattern);
            if (!regex.test(value)) {
                throw new ValidationError(field, value, rules,
                    `Value does not match required pattern: ${rules.pattern}`);
            }
        }
        
        // Custom validation function
        if (rules.validate && typeof rules.validate === 'function') {
            const result = rules.validate(value);
            if (result !== true) {
                throw new ValidationError(field, value, rules,
                    typeof result === 'string' ? result : 'Custom validation failed');
            }
        }
    }

    /**
     * Sends error telemetry (placeholder for future implementation)
     * @param {Object} errorInfo - Error information
     * @param {boolean} recovered - Whether error was recovered
     * @private
     */
    #sendTelemetry(errorInfo, recovered) {
        // Placeholder for telemetry implementation
        // Would send to analytics service, crash reporting, etc.
        console.debug('[SDK Error Handler] Telemetry:', {
            error: errorInfo.error.code,
            recovered,
            timestamp: errorInfo.timestamp
        });
    }
}

/**
 * Creates a default-configured ErrorHandler instance.
 * Centralizes common constructor options to reduce duplication.
 * @param {Object} [options={}] - Error handler options.
 * @returns {ErrorHandler}
 */
function createDefaultErrorHandler(options = {}) {
    return new ErrorHandler({
        logLevel: options.debug ? 'debug' : 'error',
        enableRecovery: true,
        enableTelemetry: options.enableTelemetry || false,
        eventSystem: options.eventSystem
    });
}

// Export error classes and handler
export {
    ErrorHandler,
    SDKError,
    ConfigError,
    ComponentError,
    APIError,
    ValidationError,
    createDefaultErrorHandler
};

// Default export
export default ErrorHandler;

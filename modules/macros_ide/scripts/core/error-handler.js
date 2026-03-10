/**
 * ADR References:
 * - ADR-005-structured-error-handling
 *
 * @fileoverview Error Handling System for OnlyOffice Macros Plugin
 * @description Provides custom error classes with structured error information
 * and centralized error handling with type-specific behaviors. Includes security
 * validation for macro code to prevent dangerous patterns and injection attacks.
 *
 * Error Class Hierarchy:
 * - PluginError (base): All plugin errors with timestamp and details
 *   - ValidationError: Input validation failures
 *   - SecurityError: Security violations and dangerous patterns
 *   - APIError: OnlyOffice API call failures
 *   - UIError: User interface operation failures
 *
 * Security Features:
 * - Macro code validation against dangerous patterns
 * - Input validation with type checking
 * - Structured error details for debugging
 * - User-friendly error messages
 *
 * @module core/error-handler
 * @version 2.3.0
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @see {@link /scripts/managers/macro-manager.js} Macro Manager (Error Consumer)
 * @author R7 Team
 */

/**
 * @class PluginError
 * @extends Error
 * @description Base error class for all plugin errors. Provides structured
 * error information with error codes, additional details, and timestamps for
 * debugging and logging purposes.
 *
 * All plugin errors extend this base class to provide consistent error handling
 * across the plugin. Each error includes:
 * - name: Error class name (automatically set)
 * - code: Error category code for programmatic handling
 * - details: Additional contextual information
 * - timestamp: ISO 8601 timestamp of error occurrence
 *
 * @example
 * throw new PluginError(
 *   'Operation failed',
 *   'CUSTOM_ERROR',
 *   { operation: 'saveMacro', macroId: 123 }
 * );
 */
class PluginError extends Error {
    /**
     * Creates a new plugin error with structured information
     * @param {string} message - Human-readable error message
     * @param {string} [code='PLUGIN_ERROR'] - Error category code for programmatic handling
     * @param {Object} [details={}] - Additional contextual error details
     */
    constructor(message, code = 'PLUGIN_ERROR', details = {}) {
        super(message);
        this.name = this.constructor.name;
        this.code = code;
        this.details = details;
        this.timestamp = new Date().toISOString();
    }
}

/**
 * @class ValidationError
 * @extends PluginError
 * @description Error thrown when input validation fails. Used for type checking,
 * required field validation, and format validation throughout the plugin.
 *
 * Validation errors are non-critical and typically shown to users as warnings
 * to correct their input before proceeding.
 *
 * @example
 * // Validate macro name
 * if (!macroName || macroName.trim().length === 0) {
 *   throw new ValidationError('name', macroName, 'Macro name cannot be empty');
 * }
 *
 * // Catch and handle
 * try {
 *   validateInput();
 * } catch (error) {
 *   if (error instanceof ValidationError) {
 *     console.log('Field:', error.details.field);
 *     console.log('Value:', error.details.value);
 *   }
 * }
 */
class ValidationError extends PluginError {
    /**
     * Creates a validation error
     * @param {string} field - Name of field that failed validation
     * @param {*} value - Invalid value that was rejected
     * @param {string} message - User-friendly error message explaining the validation failure
     */
    constructor(field, value, message) {
        super(message, 'VALIDATION_ERROR', { field, value });
    }
}

/**
 * @class SecurityError
 * @extends PluginError
 * @description Error thrown when security validation fails. Used to prevent
 * dangerous code execution patterns in macros, such as eval(), Function(),
 * or DOM manipulation that could lead to XSS attacks.
 *
 * SECURITY: Security errors are critical and always block the operation.
 * They are logged for security auditing purposes.
 *
 * @example
 * // Detect dangerous pattern
 * if (/eval\s*\(/.test(macroCode)) {
 *   throw new SecurityError(
 *     'Dangerous pattern detected in macro code',
 *     { pattern: 'eval()' }
 *   );
 * }
 */
class SecurityError extends PluginError {
    /**
     * Creates a security error
     * @param {string} reason - Specific reason for security violation
     * @param {Object} [details={}] - Additional security context (pattern, location, etc.)
     */
    constructor(reason, details = {}) {
        super('Security validation failed', 'SECURITY_ERROR', { reason, ...details });
    }
}

/**
 * @class APIError
 * @extends PluginError
 * @description Error thrown when OnlyOffice Plugin API calls fail. Wraps the
 * original error and provides context about which API method failed.
 *
 * API errors may be retryable depending on the failure reason (timeout vs
 * permission denied).
 *
 * @example
 * try {
 *   await window.Asc.plugin.executeMethod('GetMacros');
 * } catch (originalError) {
 *   throw new APIError('GetMacros', 'Failed to retrieve macros', originalError);
 * }
 */
class APIError extends PluginError {
    /**
     * Creates an API error
     * @param {string} method - Name of API method that failed
     * @param {string} message - Error description
     * @param {Error} [originalError] - Original error object from API for debugging
     */
    constructor(method, message, originalError) {
        super(`API call failed: ${method} - ${message}`, 'API_ERROR', { method, originalError });
    }
}

/**
 * @class UIError
 * @extends PluginError
 * @description Error thrown when UI operations fail. Used for DOM manipulation
 * failures, element not found errors, and UI rendering issues.
 *
 * @example
 * const element = document.getElementById('macro-tree');
 * if (!element) {
 *   throw new UIError('MacroTree', 'Tree container element not found');
 * }
 */
class UIError extends PluginError {
    /**
     * Creates a UI error
     * @param {string} component - Name of UI component that failed
     * @param {string} message - Error description
     * @param {Object} [details={}] - Additional UI context (element ID, operation, etc.)
     */
    constructor(component, message, details = {}) {
        super(`UI error in ${component}: ${message}`, 'UI_ERROR', { component, ...details });
    }
}

/**
 * @class ErrorHandler
 * @description Centralized error handling utility with type-specific error handling,
 * user notification, and validation methods. Provides consistent error handling
 * across the entire plugin.
 *
 * Features:
 * - Type-specific error handling with appropriate logging levels
 * - User-friendly error notifications
 * - Input validation with automatic error throwing
 * - Security validation for macro code
 * - Macro name validation with length and format checks
 *
 * SECURITY: All macro code passes through validateMacroCode() to prevent
 * dangerous patterns like eval(), Function(), and DOM manipulation.
 *
 * @example
 * // Handle errors with type-specific behavior
 * try {
 *   await riskyOperation();
 * } catch (error) {
 *   ErrorHandler.handleError(error);
 * }
 *
 * // Validate macro name
 * ErrorHandler.validateMacroName(userInput);
 *
 * // Validate macro code for security
 * ErrorHandler.validateMacroCode(macroCode);
 */
class ErrorHandler {
    /**
     * Handles errors with type-specific behavior and user notification
     * @param {Error} error - Error object to handle
     * @param {Object} [context={}] - Additional error context for logging
     * @returns {void}
     * @description Provides centralized error handling with different behaviors
     * based on error type:
     * - ValidationError: Log as warning, show user-friendly message
     * - SecurityError: Log as error, show security alert
     * - APIError: Log as error, show operation failed message
     * - UIError: Log as error, show interface error message
     * - Unknown errors: Log as error, show generic error message
     *
     * All errors are logged to console with appropriate severity level.
     *
     * @example
     * try {
     *   await macroManager.saveMacro(macro);
     * } catch (error) {
     *   ErrorHandler.handleError(error, { operation: 'save', macroId: macro.id });
     * }
     */
    static handleError(error, context = {}) {
        const scope = context && context.scope;
        const isMacroExecution = scope === 'macro-execution';

        let userMessage = null;
        let messageType = 'error';

        if (error instanceof ValidationError) {
            console.warn('Validation failed:', error.details);
            userMessage = 'Invalid input: ' + error.message;
            messageType = 'warning';
        } else if (error instanceof SecurityError) {
            // SECURITY: Log security violations for auditing
            console.error('Security violation:', error.details);
            userMessage = 'Security error occurred';
        } else if (error instanceof APIError) {
            console.error('API error:', error.details);
            userMessage = 'Operation failed. Please try again.';
        } else if (error instanceof UIError) {
            console.error('UI error:', error.details);
            userMessage = 'Interface error occurred';
        } else {
            console.error('Unexpected error:', error);
            userMessage = 'An unexpected error occurred';
        }

        if (isMacroExecution) {
            this.#emitMacroExecutionPopup(error, context, userMessage);
        } else if (userMessage) {
            this.showUserMessage(userMessage, messageType);
        }
    }

    /**
     * Shows user-friendly error message
     * @private
     * @param {string} message - Message to display to user
     * @param {string} [type='error'] - Message type (error, warning, info)
     * @returns {void}
     * @description Displays error messages to users. Currently uses alert()
     * for errors and console logging for warnings/info. Can be enhanced with
     * custom notification system in the future.
     *
     * WORKAROUND: Uses alert() instead of custom notifications for simplicity.
     * Future enhancement: Implement custom notification UI.
     *
     * @example
     * ErrorHandler.showUserMessage('Macro saved successfully', 'info');
     * ErrorHandler.showUserMessage('Invalid macro name', 'warning');
     * ErrorHandler.showUserMessage('Failed to save', 'error'); // Shows alert
     */
    static showUserMessage(message, type = 'error') {
        // WORKAROUND: Use alert for errors until custom notification system is implemented
        if (type === 'error') {
            alert(message);
        } else {
            console.log(`${type.toUpperCase()}: ${message}`);
        }
    }
    /**
     * Emits a floating popup for macro execution errors when the popup manager is available.
     * Falls back to legacy user message behavior when no manager is registered.
     * @private
     * @param {Error} error
     * @param {Object} context
     * @param {string} [fallbackMessage]
     */
    static #emitMacroExecutionPopup(error, context, fallbackMessage) {
        const root = typeof window !== 'undefined' ? window : null;
        const manager = root && root.errorPopupManager;

        // When no popup manager is registered, fall back to legacy behavior
        if (!manager || typeof manager.showExecutionError !== 'function') {
            if (fallbackMessage) {
                this.showUserMessage(fallbackMessage, 'error');
            }
            return;
        }

        const macro = context && (context.macro || null);
        const macroId = context && (context.macroId || (macro && macro.guid));
        const macroName = context && (context.macroName || (macro && macro.name));

        let kind = 'runtime';
        let messageKey = null;
        let defaultMessage = fallbackMessage || null;

        if (error instanceof ValidationError) {
            kind = 'validation';
            messageKey = 'macro.error.validationFailed';
            if (!defaultMessage) {
                defaultMessage = error.message || 'Macro failed validation';
            }
        } else if (error instanceof SecurityError) {
            kind = 'security';
            messageKey = 'macro.error.securityBlocked';
            if (!defaultMessage) {
                defaultMessage = 'Macro blocked by security rules';
            }
        } else if (error instanceof APIError) {
            kind = 'api';
            messageKey = 'macro.error.executionFailed';
            if (!defaultMessage) {
                defaultMessage = 'Macro failed to execute';
            }
        } else {
            kind = 'runtime';
            messageKey = 'macro.error.executionFailed';
            if (!defaultMessage) {
                defaultMessage = 'Macro failed to execute';
            }
        }

        const payload = {
            scope: 'macro-execution',
            kind,
            macroId: macroId || null,
            macroName: macroName || null,
            messageKey,
            fallbackMessage: defaultMessage,
            timestamp: new Date().toISOString(),
            correlationId: context && context.correlationId ? context.correlationId : null
        };

        try {
            manager.showExecutionError(payload);
        } catch (popupError) {
            console.error('ErrorPopupManager.showExecutionError failed:', popupError);
            if (defaultMessage) {
                this.showUserMessage(defaultMessage, 'error');
            }
        }
    }

    /**
     * Validates input value against expected type
     * @param {*} value - Value to validate
     * @param {string} field - Field name for error messages
     * @param {string} type - Expected JavaScript type (string, number, object, etc.)
     * @returns {void}
     * @throws {ValidationError} When value is null, undefined, or wrong type
     * @description Generic input validation that checks for presence and type.
     * Throws ValidationError with field and value details for error handling.
     *
     * @example
     * ErrorHandler.validateInput(macroName, 'name', 'string');
     * ErrorHandler.validateInput(macroIndex, 'index', 'number');
     * // Throws: ValidationError if value is wrong type or missing
     */
    static validateInput(value, field, type) {
        if (!value || typeof value !== type) {
            throw new ValidationError(field, value, `${field} must be a ${type}`);
        }
    }

    /**
     * Validates macro name against format and length requirements
     * @param {string} name - Macro name to validate
     * @returns {void}
     * @throws {ValidationError} When name is invalid
     * @description Validates macro names according to requirements:
     * - Must be a string
     * - Cannot be empty or whitespace only
     * - Cannot exceed 50 characters (UI constraint)
     *
     * @example
     * ErrorHandler.validateMacroName('My Macro'); // OK
     * ErrorHandler.validateMacroName('   ');      // Throws: cannot be empty
     * ErrorHandler.validateMacroName('A'.repeat(51)); // Throws: exceeds 50 chars
     * ErrorHandler.validateMacroName(null);       // Throws: must be string
     */
    static validateMacroName(name) {
        if (!name || typeof name !== 'string') {
            throw new ValidationError('name', name, 'Macro name must be a string');
        }
        if (name.trim().length === 0) {
            throw new ValidationError('name', name, 'Macro name cannot be empty');
        }
        // UI constraint: macro names limited to 50 characters for display
        if (name.length > 50) {
            throw new ValidationError('name', name, 'Macro name cannot exceed 50 characters');
        }
    }

    /**
     * Validates macro code for type correctness and security
     * @param {string} code - Macro code to validate
     * @returns {void}
     * @throws {ValidationError} When code type is invalid
     * @throws {SecurityError} When code contains dangerous patterns
     * @description Performs two-stage validation:
     * 1. Type validation: Ensures code is a string
     * 2. Security validation: Scans for dangerous JavaScript patterns
     *
     * SECURITY: Dangerous patterns blocked:
     * - eval(): Code injection risk
     * - Function(): Dynamic code execution
     * - document.write: DOM manipulation vulnerability
     * - innerHTML/outerHTML: XSS attack vector
     *
     * Note: Empty code is allowed during editing (validation skipped)
     *
     * @example
     * ErrorHandler.validateMacroCode('console.log("Hello");'); // OK
     * ErrorHandler.validateMacroCode('');                       // OK (empty allowed)
     * ErrorHandler.validateMacroCode('eval("code")');           // Throws: SecurityError
     * ErrorHandler.validateMacroCode(123);                      // Throws: ValidationError
     */
    static validateMacroCode(code) {
        if (code === null || code === undefined || typeof code !== 'string') {
            throw new ValidationError('code', code, 'Macro code must be a string');
        }

        // Allow empty code during editing - validation only on save/execute
        if (code.trim().length === 0) {
            return;
        }

        // SECURITY: Scan for dangerous JavaScript patterns that could lead to code injection or XSS
        const dangerousPatterns = [
            /eval\s*\(/,       // eval() - direct code injection
            /Function\s*\(/,   // Function() constructor - dynamic code execution
            /document\.write/, // document.write - DOM injection
            /innerHTML\s*=/,   // innerHTML - XSS via DOM manipulation
            /outerHTML\s*=/    // outerHTML - XSS via DOM replacement
        ];

        for (const pattern of dangerousPatterns) {
            if (pattern.test(code)) {
                // SECURITY: Block execution and log security violation
                throw new SecurityError('Dangerous pattern detected in macro code', { pattern: pattern.source });
            }
        }
    }

    /**
     * Validates example macro code with a relaxed policy.
     * Examples are shipped with the plugin and are considered trusted;
     * we only enforce type correctness here so they remain runnable even
     * when they demonstrate APIs that would be blocked for user macros.
     * @param {string} code
     * @returns {void}
     * @throws {ValidationError} When code type is invalid
     */
    static validateExampleCode(code) {
        if (code === null || code === undefined || typeof code !== 'string') {
            throw new ValidationError('code', code, 'Example code must be a string');
        }
        // Empty code is allowed for examples (no-op).
    }
}

// Legacy compatibility: Export for global access
if (typeof window !== 'undefined') {
    window.MacroErrors = {
        PluginError,
        ValidationError,
        SecurityError,
        APIError,
        UIError,
        ErrorHandler
    };
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        PluginError,
        ValidationError,
        SecurityError,
        APIError,
        UIError,
        ErrorHandler
    };
}

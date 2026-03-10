/*
 * ADR References:
 * - ADR-011-openai-integration-patterns
 *
 * TASK-058: OpenAI Request/Response Logging to External Service
 * Security Filter - Sanitizes sensitive data before logging
 *
 * Removes API keys, authorization headers, and other sensitive information
 * from request/response data before sending to external logging service.
 *
 * CRITICAL: This is a security-critical component. All API keys and
 * authorization tokens MUST be removed before logging.
 *
 * @task_id TASK-058
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-14: Created by Claude - TASK-058: Security filtering for logging
 */

// =============================================================================
// 1. CONSTANTS
// =============================================================================

// Sensitive field names to filter (case-insensitive)
const SENSITIVE_FIELD_NAMES = [
    'apikey',
    'api_key',
    'apiKey',
    'authorization',
    'auth',
    'token',
    'secret',
    'password',
    'pass',
    'key'
];

// Replacement value for filtered fields
const REDACTED_VALUE = '[REDACTED]';

// =============================================================================
// 2. SECURITY FILTER CLASS
// =============================================================================

/**
 * AISecurityFilter - Sanitizes sensitive data from logs
 *
 * Static utility class that removes API keys, tokens, and other
 * sensitive information before data is sent to external services.
 */
class AISecurityFilter {
    /**
     * Sanitizes request data before logging
     * Removes API keys, authorization headers, and sensitive fields
     *
     * @param {Object} request - Request data to sanitize
     * @returns {Object} Sanitized copy of request data
     */
    static sanitizeRequest(request) {
        if (!request || typeof request !== 'object') {
            return request;
        }

        // Deep clone to avoid modifying original
        const sanitized = JSON.parse(JSON.stringify(request));

        // Remove API key fields
        this.#removeFieldRecursive(sanitized, SENSITIVE_FIELD_NAMES);

        // Sanitize headers if present
        if (sanitized.headers) {
            sanitized.headers = this.#sanitizeHeaders(sanitized.headers);
        }

        return sanitized;
    }

    /**
     * Sanitizes response data before logging
     * Currently no sensitive data in OpenAI responses, but framework is ready
     *
     * @param {Object} response - Response data to sanitize
     * @returns {Object} Sanitized copy of response data
     */
    static sanitizeResponse(response) {
        if (!response || typeof response !== 'object') {
            return response;
        }

        // Deep clone
        const sanitized = JSON.parse(JSON.stringify(response));

        // Future: Add response-specific sanitization if needed
        // For now, OpenAI responses don't contain sensitive data

        return sanitized;
    }

    /**
     * Sanitizes complete OpenAI interaction (request + response)
     *
     * @param {Object} interaction - Interaction object with ask/answ
     * @param {Object} interaction.ask - Request data
     * @param {Object} interaction.answ - Response data
     * @returns {Object} Sanitized interaction
     */
    static sanitizeInteraction(interaction) {
        return {
            ask: this.sanitizeRequest(interaction.ask),
            answ: this.sanitizeResponse(interaction.answ)
        };
    }

    /**
     * Sanitizes HTTP headers, removing authorization tokens
     * @private
     * @param {Object} headers - Headers object
     * @returns {Object} Sanitized headers
     */
    static #sanitizeHeaders(headers) {
        const sanitized = { ...headers };

        // Remove authorization headers
        const authHeaderNames = [
            'authorization',
            'Authorization',
            'auth',
            'Auth',
            'x-api-key',
            'X-API-Key',
            'x-auth-token',
            'X-Auth-Token'
        ];

        for (const headerName of authHeaderNames) {
            if (sanitized[headerName]) {
                sanitized[headerName] = REDACTED_VALUE;
            }
        }

        return sanitized;
    }

    /**
     * Recursively removes sensitive fields from object
     * @private
     * @param {Object} obj - Object to sanitize
     * @param {Array<string>} sensitiveFields - Field names to remove
     */
    static #removeFieldRecursive(obj, sensitiveFields) {
        if (!obj || typeof obj !== 'object') {
            return;
        }

        // Check arrays
        if (Array.isArray(obj)) {
            for (const item of obj) {
                this.#removeFieldRecursive(item, sensitiveFields);
            }
            return;
        }

        // Check object keys
        for (const key of Object.keys(obj)) {
            // Check if key is sensitive (case-insensitive)
            const lowerKey = key.toLowerCase();
            const isSensitive = sensitiveFields.some(field =>
                lowerKey.includes(field.toLowerCase())
            );

            if (isSensitive) {
                obj[key] = REDACTED_VALUE;
            } else if (typeof obj[key] === 'object') {
                // Recurse into nested objects
                this.#removeFieldRecursive(obj[key], sensitiveFields);
            }
        }
    }

    /**
     * Checks if a value appears to be an API key
     * Uses pattern matching for common API key formats
     *
     * @param {string} value - Value to check
     * @returns {boolean} True if value looks like an API key
     */
    static looksLikeApiKey(value) {
        if (typeof value !== 'string') {
            return false;
        }

        // OpenAI keys: sk-...
        if (/^sk-[a-zA-Z0-9]{20,}$/.test(value)) {
            return true;
        }

        // Generic long alphanumeric strings (likely tokens)
        if (/^[a-zA-Z0-9_-]{32,}$/.test(value)) {
            return true;
        }

        // Bearer tokens
        if (value.startsWith('Bearer ')) {
            return true;
        }

        return false;
    }

    /**
     * Adds custom sensitive field name to filter list
     * @param {string} fieldName - Field name to add
     */
    static addSensitiveField(fieldName) {
        if (!SENSITIVE_FIELD_NAMES.includes(fieldName)) {
            SENSITIVE_FIELD_NAMES.push(fieldName);
        }
    }
}

// =============================================================================
// 3. MODULE EXPORTS
// =============================================================================

// Global export for legacy compatibility
if (typeof window !== 'undefined') {
    window.AISecurityFilter = AISecurityFilter;
}

// ES6 module export (if supported)
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AISecurityFilter;
}

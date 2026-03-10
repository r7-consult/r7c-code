/**
 * ADR References:
 * - ADR-011-openai-integration-patterns
 *
 * TASK-050: AI Provider Error Class Hierarchy
 * TASK-055: OpenAI-only support (removed Claude and Gemini)
 *
 * Comprehensive error class hierarchy replicating official OpenAI SDK patterns.
 * Provides specific error types for different API failure scenarios with proper
 * status codes, request ID tracking, and detailed error information.
 *
 * Architecture References:
 * - OpenAI SDK: https://github.com/openai/openai-node (v6.3.0)
 *
 * @task_id TASK-050, TASK-055
 * @history
 *  - 2025-10-14: Created by dev-agent - TASK-050: Error class hierarchy from official SDK patterns
 *  - 2025-10-14: Updated by Claude - TASK-055: Removed Claude and Gemini SDK references
 */

// =============================================================================
// 1. BASE ERROR CLASS
// =============================================================================

/**
 * Base AI API Error
 *
 * Parent class for all AI provider errors. Provides common properties like
 * HTTP status code and request ID tracking.
 *
 * @extends Error
 */
class AIError extends Error {
    /**
     * @param {string} message - Error message
     * @param {number|null} status - HTTP status code (null for non-HTTP errors)
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, status = null, requestId = null) {
        super(message);
        this.name = this.constructor.name;
        this.status = status;
        this.requestId = requestId;

        // Maintain proper stack trace for debugging
        if (Error.captureStackTrace) {
            Error.captureStackTrace(this, this.constructor);
        }
    }
}

// =============================================================================
// 2. AUTHENTICATION ERRORS (401)
// =============================================================================

/**
 * 401 - Authentication Error
 *
 * Thrown when API key is invalid, missing, or expired.
 * Common causes:
 * - Invalid API key format
 * - Expired or revoked API key
 * - Missing Authorization header
 * - Wrong API key for the environment
 *
 * @extends AIError
 */
class AuthenticationError extends AIError {
    /**
     * @param {string} message - Detailed authentication error message
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, requestId = null) {
        super(message, 401, requestId);
    }
}

// =============================================================================
// 3. RATE LIMITING ERRORS (429)
// =============================================================================

/**
 * 429 - Rate Limit Error
 *
 * Thrown when rate limits are exceeded or quota is insufficient.
 * Can be either temporary rate limiting or permanent quota exhaustion.
 *
 * Error types:
 * - 'rate_limit': Temporary rate limiting (retry after cooldown)
 * - 'insufficient_quota': Quota exceeded (upgrade or wait for reset)
 *
 * @extends AIError
 */
class RateLimitError extends AIError {
    /**
     * @param {string} message - Rate limit error message
     * @param {string|null} requestId - API request ID for debugging
     * @param {string} type - Error type: 'rate_limit' or 'insufficient_quota'
     */
    constructor(message, requestId = null, type = 'rate_limit') {
        super(message, 429, requestId);
        this.errorType = type; // 'rate_limit' or 'insufficient_quota'
    }
}

// =============================================================================
// 4. BAD REQUEST ERRORS (400)
// =============================================================================

/**
 * 400 - Invalid Request Error
 *
 * Thrown when the request is malformed or contains invalid parameters.
 * Common causes:
 * - Missing required parameters
 * - Invalid parameter values
 * - Unsupported model name
 * - Malformed JSON
 * - Invalid message format
 *
 * @extends AIError
 */
class InvalidRequestError extends AIError {
    /**
     * @param {string} message - Detailed validation error message
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, requestId = null) {
        super(message, 400, requestId);
    }
}

// =============================================================================
// 5. SERVER ERRORS (500+)
// =============================================================================

/**
 * 500+ - Internal Server Error
 *
 * Thrown when the API service experiences internal errors.
 * Status codes:
 * - 500: Internal Server Error
 * - 502: Bad Gateway
 * - 503: Service Unavailable
 * - 504: Gateway Timeout
 *
 * These errors are typically transient and can be retried.
 *
 * @extends AIError
 */
class InternalServerError extends AIError {
    /**
     * @param {string} message - Server error message
     * @param {number} status - HTTP status code (500-599)
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, status, requestId = null) {
        super(message, status, requestId);
    }
}

// =============================================================================
// 6. NETWORK/TIMEOUT ERRORS
// =============================================================================

/**
 * API Connection Error
 *
 * Thrown when network connection fails or request times out.
 * Common causes:
 * - Network timeout (exceeded configured timeout)
 * - DNS resolution failure
 * - Connection refused
 * - TLS/SSL errors
 * - No internet connection
 *
 * Note: No HTTP status code (network layer failure before HTTP)
 *
 * @extends AIError
 */
class APIConnectionError extends AIError {
    /**
     * @param {string} message - Connection error message
     */
    constructor(message) {
        super(message, null, null);
    }
}

// =============================================================================
// 7. PERMISSION ERRORS (403)
// =============================================================================

/**
 * 403 - Permission Denied Error
 *
 * Thrown when the API key lacks permissions for the requested operation.
 * Common causes:
 * - API key doesn't have required permissions
 * - Resource not accessible with current credentials
 * - Organization/project restrictions
 * - Beta feature access denied
 *
 * @extends AIError
 */
class PermissionDeniedError extends AIError {
    /**
     * @param {string} message - Permission error message
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, requestId = null) {
        super(message, 403, requestId);
    }
}

// =============================================================================
// 8. NOT FOUND ERRORS (404)
// =============================================================================

/**
 * 404 - Not Found Error
 *
 * Thrown when the requested resource doesn't exist.
 * Common causes:
 * - Invalid model name
 * - Non-existent endpoint
 * - Deleted resource
 * - Wrong API base URL
 *
 * @extends AIError
 */
class NotFoundError extends AIError {
    /**
     * @param {string} message - Not found error message
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, requestId = null) {
        super(message, 404, requestId);
    }
}

// =============================================================================
// 9. CONFLICT ERRORS (409)
// =============================================================================

/**
 * 409 - Conflict Error
 *
 * Thrown when the request conflicts with the current state.
 * Common causes:
 * - Resource already exists
 * - Concurrent modification
 * - State conflict
 *
 * @extends AIError
 */
class ConflictError extends AIError {
    /**
     * @param {string} message - Conflict error message
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, requestId = null) {
        super(message, 409, requestId);
    }
}

// =============================================================================
// 10. UNPROCESSABLE ENTITY ERRORS (422)
// =============================================================================

/**
 * 422 - Unprocessable Entity Error
 *
 * Thrown when the request is well-formed but semantically invalid.
 * Common causes:
 * - Business logic validation failure
 * - Invalid state transition
 * - Unsupported parameter combination
 *
 * @extends AIError
 */
class UnprocessableEntityError extends AIError {
    /**
     * @param {string} message - Validation error message
     * @param {string|null} requestId - API request ID for debugging
     */
    constructor(message, requestId = null) {
        super(message, 422, requestId);
    }
}

// =============================================================================
// 11. GLOBAL EXPORTS
// =============================================================================

/**
 * Export all error classes to window object for browser usage.
 * All AI provider code can access these via window.AIErrors.
 */
if (typeof window !== 'undefined') {
    window.AIErrors = {
        // Base error
        AIError,

        // Authentication errors
        AuthenticationError,

        // Rate limiting errors
        RateLimitError,

        // Request validation errors
        InvalidRequestError,
        BadRequestError: InvalidRequestError, // Alias for clarity

        // Server errors
        InternalServerError,

        // Network errors
        APIConnectionError,

        // Permission errors
        PermissionDeniedError,

        // Resource errors
        NotFoundError,

        // State errors
        ConflictError,
        UnprocessableEntityError
    };
}

/**
 * CommonJS export for Node.js environments (if needed for testing)
 */
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        AIError,
        AuthenticationError,
        RateLimitError,
        InvalidRequestError,
        InternalServerError,
        APIConnectionError,
        PermissionDeniedError,
        NotFoundError,
        ConflictError,
        UnprocessableEntityError
    };
}

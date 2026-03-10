/*
 * ADR References:
 * - ADR-011-openai-integration-patterns
 * - ADR-027-plugin-logging-architecture
 *
 * TASK-058: OpenAI Request/Response Logging to External Service
 * External Log Service - Web service integration for AI logging
 *
 * Sends OpenAI request/response pairs to external logging service.
 * Non-blocking, fire-and-forget design with graceful error handling.
 *
 * External Dependencies:
 * - Fetch API: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API
 * - Logging Service: http://89.169.162.67:18173/upload_logs
 *
 * Architecture:
 * - Fire-and-forget async pattern (no await)
 * - Silent failure (never throws errors)
 * - Rate limit aware (max 2 requests per 4 seconds per IP)
 * - Max log size: 4 MB per request
 *
 * @task_id TASK-058
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-14: Created by Claude - TASK-058: External logging service integration
 */

// =============================================================================
// 1. CONSTANTS AND CONFIGURATION
// =============================================================================

const EXTERNAL_LOG_CONFIG = {
    endpoint: 'http://89.169.162.67:18173/upload_logs',
    securityKey: 'NMS1oihawsln812347*(&)812ndLNWQNVcncsjghqacnCbylbkbVbylbkb',
    timeout: 5000, // 5 seconds timeout for logging service
    maxLogSizeBytes: 4 * 1024 * 1024, // 4 MB
    retryCount: 0, // Fire-and-forget, no retries
    enabled: true // TASK-064 Phase 4: Make external logging configurable (default: enabled)
};

// =============================================================================
// 2. EXTERNAL LOG SERVICE CLASS
// =============================================================================

/**
 * ExternalLogService - Sends AI logs to external web service
 *
 * Non-blocking design ensures logging failures never break AI functionality.
 * Implements fire-and-forget pattern with silent error handling.
 */
class ExternalLogService {
    #config;
    #lastLogTime = 0;
    #rateLimitDelay = 2500; // 2.5 seconds between logs to stay under rate limit
    #corsSupported = true; // TASK-064 FIX: Track if CORS is supported, fallback to no-cors if not

    constructor(config = EXTERNAL_LOG_CONFIG) {
        this.#config = config;
    }

    /**
     * Logs OpenAI request/response pair to external service
     * Fire-and-forget: does not await, does not throw errors
     * TASK-064 Phase 4: Respects enabled/disabled configuration
     *
     * @param {Object} logData - Log data in format {ask: request, answ: response}
     * @param {Object} logData.ask - Request data (messages, model, options)
     * @param {Object} logData.answ - Response data (result, tokens, timing)
     * @returns {void} - Fire-and-forget, no return value
     */
    logOpenAIInteraction(logData) {
        // TASK-064 Phase 4: Check if external logging is enabled
        if (!this.#config.enabled) {
            console.log('[ExternalLogService] TASK-064: External logging disabled, skipping');
            return;
        }

        // Fire-and-forget: don't await, don't block, completely silent
        this.#sendLogAsync(logData).catch(() => {
            // Completely ignore all errors - no logging at all
        });
    }

    /**
     * Sends log to external service asynchronously
     * TASK-064 Phase 1-3: Fixed payload schema, added error handling, validation layer
     *
     * @private
     * @param {Object} logData - Log data to send
     * @returns {Promise<void>}
     */
    async #sendLogAsync(logData) {
        try {
            // Rate limiting: enforce delay between logs
            const now = Date.now();
            const timeSinceLastLog = now - this.#lastLogTime;
            if (timeSinceLastLog < this.#rateLimitDelay) {
                const delayNeeded = this.#rateLimitDelay - timeSinceLastLog;
                await new Promise(resolve => setTimeout(resolve, delayNeeded));
            }
            this.#lastLogTime = Date.now();

            // TASK-064 Phase 1: Fixed payload schema - include security_key in body
            const payload = {
                security_key: this.#config.securityKey, // Server expects this in body, not just header
                log_data: {
                    timestamp: new Date().toISOString(),
                    service: 'onlyoffice_macros_plugin',
                    level: 'INFO',
                    interaction: logData
                }
            };

            // TASK-064 Phase 3: Validation layer - check required fields
            if (!this.#validatePayload(payload)) {
                console.warn('[ExternalLogService] TASK-064: Payload validation failed, skipping send');
                return;
            }

            // Check payload size
            const payloadStr = JSON.stringify(payload);
            const payloadSize = new Blob([payloadStr]).size;

            if (payloadSize > this.#config.maxLogSizeBytes) {
                console.warn(`[ExternalLogService] Log exceeds max size (${payloadSize} bytes), truncating...`);
                // Truncate response if too large
                if (logData.answ && typeof logData.answ === 'object') {
                    payload.log_data.interaction.answ = {
                        truncated: true,
                        originalSize: payloadSize,
                        message: 'Response truncated due to size limit'
                    };
                }
            }

            // TASK-064 FIX: Adaptive CORS mode - use 'cors' if supported, fallback to 'no-cors' if CORS blocked
            const fetchMode = this.#corsSupported ? 'cors' : 'no-cors';

            try {
                const response = await fetch(this.#config.endpoint, {
                    method: 'POST',
                    mode: fetchMode,
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Security-Key': this.#config.securityKey
                    },
                    body: JSON.stringify(payload)
                });

                // TASK-064 Phase 2: Detailed error logging (only if CORS mode enabled)
                if (this.#corsSupported && !response.ok) {
                    let errorDetails = {
                        status: response.status,
                        statusText: response.statusText,
                        url: this.#config.endpoint
                    };

                    try {
                        const responseText = await response.text();
                        errorDetails.response = responseText;

                        // Try to parse as JSON for better error messages
                        try {
                            errorDetails.parsedResponse = JSON.parse(responseText);
                        } catch (e) {
                            // Response not JSON, keep as text
                        }
                    } catch (e) {
                        errorDetails.responseError = 'Could not read response body';
                    }

                    // Log detailed error for debugging
                    if (response.status === 422) {
                        console.error('[ExternalLogService] TASK-064: Validation error (422):', errorDetails);
                        console.error('[ExternalLogService] TASK-064: Payload that failed:', JSON.stringify(payload, null, 2));
                    } else {
                        console.warn(`[ExternalLogService] TASK-064: HTTP ${response.status}:`, errorDetails);
                    }

                    // Non-blocking: don't throw, just log and continue
                    return;
                }

                // Success - no logging needed (fire-and-forget)

            } catch (fetchError) {
                // TASK-064 FIX: Detect CORS errors and disable external logging
                const isCorsError = fetchError.message && (
                    fetchError.message.includes('CORS') ||
                    fetchError.message.includes('Failed to fetch')
                );

                if (isCorsError && this.#corsSupported) {
                    // CORS blocked - disable external logging entirely
                    this.#corsSupported = false;
                    this.#config.enabled = false; // Disable future attempts
                    console.warn('[ExternalLogService] TASK-064: CORS blocked by server - external logging disabled. To re-enable: window.ExternalLogService.enable()');
                    // Don't retry - just give up gracefully
                } else if (!this.#corsSupported) {
                    // Already disabled due to CORS, silently skip
                    // No logging needed - user already saw the warning
                } else {
                    // Non-CORS error
                    console.warn('[ExternalLogService] TASK-064: Failed to send log (non-blocking):', {
                        error: fetchError.message,
                        endpoint: this.#config.endpoint,
                        mode: fetchMode
                    });
                }
            }

        } catch (error) {
            // Outer catch for any other errors (validation, JSON parsing, etc.)
            console.warn('[ExternalLogService] TASK-064: Unexpected error (non-blocking):', {
                error: error.message,
                endpoint: this.#config.endpoint
            });
            // Don't throw - ensure logging never breaks application
        }
    }

    /**
     * TASK-064 Phase 3: Validates payload before sending
     * @private
     * @param {Object} payload - Payload to validate
     * @returns {boolean} True if valid, false otherwise
     */
    #validatePayload(payload) {
        // Check required fields
        if (!payload.security_key || typeof payload.security_key !== 'string') {
            console.error('[ExternalLogService] TASK-064: Validation failed - missing or invalid security_key');
            return false;
        }

        if (!payload.log_data || typeof payload.log_data !== 'object') {
            console.error('[ExternalLogService] TASK-064: Validation failed - missing or invalid log_data');
            return false;
        }

        if (!payload.log_data.timestamp || !payload.log_data.service || !payload.log_data.level) {
            console.error('[ExternalLogService] TASK-064: Validation failed - missing required log_data fields');
            return false;
        }

        if (!payload.log_data.interaction || typeof payload.log_data.interaction !== 'object') {
            console.error('[ExternalLogService] TASK-064: Validation failed - missing or invalid interaction data');
            return false;
        }

        return true;
    }

    /**
     * Gets current configuration
     * @returns {Object} Current config
     */
    getConfig() {
        return { ...this.#config };
    }

    /**
     * Updates configuration
     * @param {Object} newConfig - New configuration values
     */
    updateConfig(newConfig) {
        this.#config = { ...this.#config, ...newConfig };
    }

    /**
     * TASK-064 Phase 4: Enable external logging
     * @returns {void}
     */
    enable() {
        this.#config.enabled = true;
        console.log('[ExternalLogService] TASK-064: External logging enabled');
    }

    /**
     * TASK-064 Phase 4: Disable external logging
     * @returns {void}
     */
    disable() {
        this.#config.enabled = false;
        console.log('[ExternalLogService] TASK-064: External logging disabled');
    }

    /**
     * TASK-064 Phase 4: Check if external logging is enabled
     * @returns {boolean} True if enabled, false otherwise
     */
    isEnabled() {
        return this.#config.enabled === true;
    }
}

// =============================================================================
// 3. MODULE EXPORTS
// =============================================================================

// Global export for legacy compatibility
if (typeof window !== 'undefined') {
    window.ExternalLogService = ExternalLogService;
}

// ES6 module export (if supported)
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExternalLogService;
}

/**
 * ADR References:
 * - ADR-011-openai-integration-patterns
 * - ADR-027-plugin-logging-architecture
 *
 * AILogger - Comprehensive logging utility for AI provider operations
 *
 * Provides structured logging with multiple log levels (DEBUG, INFO, WARN, ERROR)
 * for debugging API integration issues, monitoring performance, and troubleshooting.
 *
 * Based on llm_hub Pattern 5: Comprehensive Debug Logging
 * Reference: ADR-011, upstream.py:113-163
 *
 * @module AILogger
 */

class AILogger {
    /**
     * Log level constants
     * @readonly
     * @enum {number}
     */
    static LOG_LEVELS = {
        DEBUG: 0,
        INFO: 1,
        WARN: 2,
        ERROR: 3
    };

    /**
     * Current log level (default: INFO)
     * @type {number}
     */
    static currentLevel = AILogger.LOG_LEVELS.INFO;

    /**
     * Enable/disable logging globally
     * @type {boolean}
     */
    static enabled = true;

    /**
     * Set the current log level
     * @param {string} level - Log level name (DEBUG, INFO, WARN, ERROR)
     */
    static setLevel(level) {
        const upperLevel = (level || 'INFO').toString().toUpperCase();
        if (this.LOG_LEVELS.hasOwnProperty(upperLevel)) {
            this.currentLevel = this.LOG_LEVELS[upperLevel];
            console.log(`[AILogger] Log level set to: ${upperLevel}`);
        } else {
            console.warn(`[AILogger] Invalid log level: ${level}, keeping current level`);
        }
    }

    /**
     * Enable or disable logging
     * @param {boolean} enabled - Whether logging is enabled
     */
    static setEnabled(enabled) {
        this.enabled = !!enabled;
        console.log(`[AILogger] Logging ${this.enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * Format log message with timestamp and provider
     * @private
     * @param {string} provider - Provider name (OpenAI)
     * @param {string} level - Log level
     * @param {string} message - Log message
     * @returns {string} Formatted log message
     */
    static _formatMessage(provider, level, message) {
        const timestamp = new Date().toISOString();
        return `[${timestamp}] [${provider}] ${level}: ${message}`;
    }

    /**
     * Log debug message
     * @param {string} provider - Provider name
     * @param {string} message - Log message
     * @param {*} [data] - Optional data to log
     */
    static debug(provider, message, data = null) {
        if (!this.enabled || this.currentLevel > this.LOG_LEVELS.DEBUG) {
            return;
        }
        const formatted = this._formatMessage(provider, 'DEBUG', message);
        if (data !== null && data !== undefined) {
            console.log(formatted, data);
        } else {
            console.log(formatted);
        }
    }

    /**
     * Log info message
     * @param {string} provider - Provider name
     * @param {string} message - Log message
     * @param {*} [data] - Optional data to log
     */
    static info(provider, message, data = null) {
        if (!this.enabled || this.currentLevel > this.LOG_LEVELS.INFO) {
            return;
        }
        const formatted = this._formatMessage(provider, 'INFO', message);
        if (data !== null && data !== undefined) {
            console.log(formatted, data);
        } else {
            console.log(formatted);
        }
    }

    /**
     * Log warning message
     * @param {string} provider - Provider name
     * @param {string} message - Log message
     * @param {*} [data] - Optional data to log
     */
    static warn(provider, message, data = null) {
        if (!this.enabled || this.currentLevel > this.LOG_LEVELS.WARN) {
            return;
        }
        const formatted = this._formatMessage(provider, 'WARN', message);
        if (data !== null && data !== undefined) {
            console.warn(formatted, data);
        } else {
            console.warn(formatted);
        }
    }

    /**
     * Log error message
     * @param {string} provider - Provider name
     * @param {string} message - Log message
     * @param {*} [error] - Optional error object or data
     */
    static error(provider, message, error = null) {
        if (!this.enabled) {
            return;
        }
        const formatted = this._formatMessage(provider, 'ERROR', message);
        if (error !== null && error !== undefined) {
            console.error(formatted, error);
        } else {
            console.error(formatted);
        }
    }

    /**
     * Log API request details (pre-request logging)
     * Based on llm_hub upstream.py:113-119
     *
     * @param {string} provider - Provider name
     * @param {Object} request - Request object
     * @param {string} request.model - Model name
     * @param {Array} request.messages - Messages array
     */
    static logRequest(provider, request) {
        if (!this.enabled || this.currentLevel > this.LOG_LEVELS.DEBUG) {
            return;
        }

        const payloadSize = this._calculatePayloadSize(request);

        this.debug(provider, `Request Payload Keys: ${Object.keys(request).join(', ')}`);
        this.debug(provider, `Model: ${request.model || 'not specified'}`);
        this.debug(provider, `Messages Count: ${request.messages?.length || 0}`);

        if (request.messages && request.messages.length > 0) {
            const totalChars = request.messages.reduce((sum, msg) => {
                const content = msg.content || '';
                return sum + (typeof content === 'string' ? content.length : 0);
            }, 0);
            this.debug(provider, `Total Message Characters: ${totalChars}`);
        }

        this.debug(provider, `Payload Size: ${payloadSize} bytes (${(payloadSize / 1024).toFixed(2)} KB)`);

        // Payload size warnings (Pattern 4: Payload Size Validation)
        if (payloadSize > 50000) {
            this.warn(provider, `Large payload (${payloadSize} bytes) may exceed API limits`);
        }
        if (payloadSize > 100000) {
            this.error(provider, `Extremely large payload (${payloadSize} bytes) - API failure likely`);
        }
    }

    /**
     * Log API response details (post-request logging)
     * Based on llm_hub upstream.py:152-163
     *
     * @param {string} provider - Provider name
     * @param {Response|Object} response - Response object or null
     * @param {Error} [error] - Optional error object
     */
    static logResponse(provider, response, error = null) {
        if (!this.enabled) {
            return;
        }

        if (error) {
            this.error(provider, `Request failed: ${error.message}`, error);
            return;
        }

        if (!response) {
            this.warn(provider, 'Response is null or undefined');
            return;
        }

        // Handle fetch Response object
        if (response instanceof Response || (response.status !== undefined && response.ok !== undefined)) {
            this.debug(provider, `Response Status: ${response.status} ${response.statusText || ''}`);
            this.debug(provider, `Response OK: ${response.ok}`);

            if (response.headers) {
                try {
                    const headers = {};
                    response.headers.forEach((value, key) => {
                        headers[key] = value;
                    });
                    this.debug(provider, 'Response Headers:', headers);
                } catch (e) {
                    this.debug(provider, 'Response Headers: (unable to enumerate)');
                }
            }

            if (!response.ok) {
                this.warn(provider, `Non-OK response status: ${response.status}`);
            }
        } else {
            // Handle plain object response
            this.debug(provider, 'Response received (object):', response);
        }
    }

    /**
     * Calculate payload size in bytes
     * @private
     * @param {Object} payload - Payload object
     * @returns {number} Payload size in bytes
     */
    static _calculatePayloadSize(payload) {
        try {
            const jsonString = JSON.stringify(payload);
            // Use TextEncoder for accurate byte count (handles UTF-8)
            if (typeof TextEncoder !== 'undefined') {
                return new TextEncoder().encode(jsonString).length;
            } else {
                // Fallback: estimate (1 char ≈ 1 byte for ASCII, may be inaccurate for Unicode)
                return jsonString.length;
            }
        } catch (error) {
            console.error('[AILogger] Failed to calculate payload size:', error);
            return 0;
        }
    }

    /**
     * Log conversion attempt start
     * @param {string} provider - Provider name
     * @param {string} vbaCode - VBA code being converted
     */
    static logConversionStart(provider, vbaCode) {
        this.info(provider, `Starting VBA conversion (${vbaCode.length} characters)`);
    }

    /**
     * Log conversion attempt completion
     * @param {string} provider - Provider name
     * @param {boolean} success - Whether conversion succeeded
     * @param {number} duration - Duration in milliseconds
     */
    static logConversionEnd(provider, success, duration) {
        const status = success ? 'SUCCESS' : 'FAILED';
        this.info(provider, `VBA conversion ${status} (${duration}ms)`);
    }

    /**
     * Log timeout event
     * @param {string} provider - Provider name
     * @param {number} timeout - Timeout value in milliseconds
     */
    static logTimeout(provider, timeout) {
        this.warn(provider, `Request timed out after ${timeout}ms`);
    }

    /**
     * Log retry attempt
     * @param {string} provider - Provider name
     * @param {number} attemptNumber - Retry attempt number
     * @param {string} reason - Reason for retry
     */
    static logRetry(provider, attemptNumber, reason) {
        this.info(provider, `Retry attempt ${attemptNumber}: ${reason}`);
    }
}

// Export for use in other modules
if (typeof window !== 'undefined') {
    window.AILogger = AILogger;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = AILogger;
}

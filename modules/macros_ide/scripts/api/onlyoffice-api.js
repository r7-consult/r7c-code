/**
 * ADR References:
 * - ADR-007-onlyoffice-api-wrapper
 * - ADR-026-plugin-architecture
 *
 * @fileoverview OnlyOffice Plugin API async wrapper
 * @description Provides async/await interface for OnlyOffice Plugin API with timeout and error handling
 * @module OnlyOfficeAPIManager
 * @version 2.3.0
 */

/**
 * Manages OnlyOffice Plugin API interactions with async patterns
 * @class OnlyOfficeAPIManager
 * @description Wraps OnlyOffice Plugin API with Promise-based async methods and timeout handling
 */
class OnlyOfficeAPIManager {
    /** @private @type {Object} Configuration with timeout settings */
    #config;
    /** @private @type {boolean} Initialization flag */
    #initialized = false;
    /** @private @type {boolean} Dispose flag */
    #disposed = false;
    /** @private @type {Set<Function>} In-flight abort handlers */
    #inflightAbortHandlers = new Set();

    constructor() {
        this.#config = Object.freeze({
            timeout: 10000
        });
    }

    /**
     * Initializes the API manager
     * @param {Object} [config] - Configuration options
     */
    initialize(config = {}) {
        this.#config = Object.freeze({ ...this.#config, ...config });
        this.#initialized = true;
    }

    /**
     * Disposes the manager and aborts any in-flight requests.
     * @returns {void}
     */
    dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#initialized = false;

        const aborters = Array.from(this.#inflightAbortHandlers);
        this.#inflightAbortHandlers.clear();
        aborters.forEach((abort) => {
            try { abort(); } catch (_) {}
        });
    }

    #getAbortSignal() {
        try {
            if (window.AbortUtils && typeof window.AbortUtils.getPluginAbortSignal === 'function') {
                return window.AbortUtils.getPluginAbortSignal();
            }
        } catch (_) {}

        try {
            return window.__MacrosPluginAbortSignal
                || window.__MacrosPluginAbortController?.signal
                || window.macrosPluginController?.getAbortSignal?.()
                || null;
        } catch (_) {
            return null;
        }
    }

    #createShutdownError(methodName) {
        const APIError = window.MacroErrors?.APIError;
        if (APIError) {
            try {
                return new APIError(methodName, 'Plugin is shutting down');
            } catch (_) {}
        }
        const error = new Error('Plugin is shutting down');
        error.code = 'plugin-shutdown';
        error.method = methodName;
        return error;
    }

    #wrapHostCall(methodName, executor) {
        if (this.#disposed) {
            return Promise.reject(this.#createShutdownError(methodName));
        }

        const signal = this.#getAbortSignal();
        if (signal && signal.aborted) {
            return Promise.reject(this.#createShutdownError(methodName));
        }

        return new Promise((resolve, reject) => {
            let settled = false;
            const cleanupFns = [];

            const cleanup = () => {
                while (cleanupFns.length) {
                    const fn = cleanupFns.pop();
                    try { fn(); } catch (_) {}
                }
            };

            const safeResolve = (value) => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(value);
            };

            const safeReject = (error) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(error);
            };

            const timeoutMs = typeof this.#config.timeout === 'number' && Number.isFinite(this.#config.timeout) && this.#config.timeout > 0
                ? this.#config.timeout
                : 0;
            if (timeoutMs) {
                const timeoutId = setTimeout(() => {
                    const APIError = window.MacroErrors?.APIError;
                    if (APIError) {
                        safeReject(new APIError(methodName, 'Operation timed out'));
                    } else {
                        safeReject(new Error('Operation timed out'));
                    }
                }, timeoutMs);
                cleanupFns.push(() => {
                    try { clearTimeout(timeoutId); } catch (_) {}
                });
            }

            const abort = () => safeReject(this.#createShutdownError(methodName));

            this.#inflightAbortHandlers.add(abort);
            cleanupFns.push(() => this.#inflightAbortHandlers.delete(abort));

            if (signal && typeof signal.addEventListener === 'function') {
                try { signal.addEventListener('abort', abort, { once: true }); } catch (_) {}
                cleanupFns.push(() => {
                    try { signal.removeEventListener('abort', abort); } catch (_) {}
                });
            }

            try {
                executor({
                    resolve: safeResolve,
                    reject: safeReject,
                    onCleanup: (fn) => {
                        if (typeof fn === 'function') cleanupFns.push(fn);
                    },
                    isDisposed: () => this.#disposed,
                    isSettled: () => settled
                });
            } catch (error) {
                safeReject(error);
                return;
            }

            if (this.#disposed) {
                abort();
            }
        });
    }

    /**
     * Executes a macro command
     * @async
     * @param {string} code - JavaScript code to execute
     * @param {Function} [onResult] - Optional callback to receive macro return value (TASK-128)
     * @returns {Promise<void>}
     * @throws {APIError} When execution fails or code validation fails
     */
    async executeCommand(code, onResult = null) {
        // SECURITY: Validates macro code before execution
        if (!window.MacroErrors) {
            throw new Error('Error handler not loaded');
        }

        const { APIError, ErrorHandler } = window.MacroErrors;

        if (this.#disposed) {
            throw this.#createShutdownError('executeCommand');
        }

        try {
            ErrorHandler.validateMacroCode(code);
        } catch (error) {
            throw error;
        }

        return this.#wrapHostCall('executeCommand', ({ resolve, reject, isSettled }) => {
            try {
                if (!window.Asc || !window.Asc.plugin) {
                    reject(new APIError('executeCommand', 'OnlyOffice plugin API not available'));
                    return;
                }

                // Legacy: Set recalculate flag for compatibility
                window.Asc.plugin.info.recalculate = true;

                // TASK-128: Use provided callback or empty callback to prevent double-invocation bug
                // Research Trinity Analysis (TASK-018): executeCommand WITHOUT callback triggers
                // double-invoke code path. Adding callback forces "with callback" path.
                const callback = onResult || (() => {});

                window.Asc.plugin.executeCommand("command", code, (result) => {
                    if (isSettled()) return;

                    // TASK-128: Call user-provided callback with macro return value
                    if (onResult && typeof onResult === 'function') {
                        try {
                            onResult(result);
                        } catch (callbackError) {
                            console.warn('[API] Callback error:', callbackError);
                        }
                    }

                    resolve();
                });
            } catch (error) {
                reject(new APIError('executeCommand', error.message, error));
            }
        });
    }

    /**
     * Gets macros from OnlyOffice
     * @async
     * @returns {Promise<Object>} Macros data
     * @throws {APIError} When get fails or timeout
     */
    async getMacros() {
        const { APIError } = window.MacroErrors;

        return this.#wrapHostCall('getMacros', ({ resolve, reject }) => {
            try {
                if (!window.Asc || !window.Asc.plugin || !window.Asc.plugin.executeMethod) {
                    reject(new APIError('getMacros', 'OnlyOffice plugin API not available'));
                    return;
                }

                window.Asc.plugin.executeMethod("GetMacros", [], (data) => {
                    try {
                        const parsedData = window.parseData(data);
                        resolve(parsedData);
                    } catch (error) {
                        reject(new APIError('getMacros', 'Failed to parse macro data', error));
                    }
                });
            } catch (error) {
                reject(new APIError('getMacros', error.message, error));
            }
        });
    }

    /**
     * Gets VBA macros from current document (TASK-041)
     * @async
     * @returns {Promise<string>} XML string with VBA modules or empty string if no VBA
     * @throws {APIError} When API call fails or times out
     * @description Uses GetVBAMacros API to extract VBA source code from document.
     * Returns raw XML string with <Module> tags containing VBA code.
     * Returns empty string if document has no VBA macros.
     * @example
     * const vbaXML = await apiManager.getVBAMacros();
     * if (vbaXML && vbaXML.includes('<Module')) {
     *   // Parse XML to extract VBA code
     * }
     */
    async getVBAMacros() {
        const { APIError } = window.MacroErrors;

        const debugEnabled = (() => {
            try { return !!window.debug?.getConfig?.()?.isDebugMode; } catch (_) { return false; }
        })();

        const debugLog = (level, ...args) => {
            if (!debugEnabled) return;
            try { console[level]?.(...args); } catch (_) {}
	        };

	        return this.#wrapHostCall('getVBAMacros', ({ resolve, reject, onCleanup, isSettled }) => {
	            let variantTimer = null;
	            onCleanup(() => {
	                if (variantTimer) {
	                    try { clearTimeout(variantTimer); } catch (_) {}
	                    variantTimer = null;
	                }
	            });

            const extractXmlFromData = (data) => {
                if (typeof data === 'string') return data;
                if (data && typeof data === 'object') {
                    const fields = ['value', 'data', 'result', 'response', 'text'];
                    for (const f of fields) {
                        if (typeof data[f] === 'string') return data[f];
                    }
                    for (const k of Object.keys(data)) {
                        const v = data[k];
                        if (typeof v === 'string' && v.includes('<Module')) return v;
                    }
                }
                try {
                    if (data instanceof ArrayBuffer) {
                        return new TextDecoder('utf-8').decode(new Uint8Array(data));
                    }
                    if (typeof Uint8Array !== 'undefined' && data instanceof Uint8Array) {
                        return new TextDecoder('utf-8').decode(data);
                    }
                } catch (_) {}
                return '';
            };

            const tryExecute = (argsVariantName, args, onComplete) => {
                debugLog('log', `[GetVBAMacros] Trying variant: ${argsVariantName}`);
                window.Asc.plugin.executeMethod('GetVBAMacros', args, (data) => {
                    if (isSettled()) return;
                    const xml = extractXmlFromData(data);
                    debugLog('log', `[GetVBAMacros] Variant ${argsVariantName} extracted length`, xml ? xml.length : 0);

                    if (typeof xml === 'string' && xml.length > 0) {
                        resolve(xml);
                        return;
                    }
                    onComplete?.(data);
                });
            };

            try {
                if (!window.Asc || !window.Asc.plugin || !window.Asc.plugin.executeMethod) {
                    reject(new APIError('getVBAMacros', 'OnlyOffice plugin API not available'));
                    return;
                }

                const variants = [
                    { name: 'empty-object', value: {} },
                    { name: 'undefined', value: undefined },
                    { name: 'null', value: null },
                    { name: 'empty-array', value: [] },
                    { name: 'array-empty-object', value: [{}] },
                    { name: 'array-json-string', value: [JSON.stringify({})] }
                ];

                let index = 0;

                const next = () => {
                    if (isSettled() || index >= variants.length) {
                        resolve('');
                        return;
                    }

                    const current = variants[index++];

                    if (variantTimer) {
                        try { clearTimeout(variantTimer); } catch (_) {}
                        variantTimer = null;
                    }

                    const onComplete = () => {
                        if (isSettled()) return;
                        next();
                    };

                    tryExecute(current.name, current.value, onComplete);

                    variantTimer = setTimeout(() => {
                        if (!isSettled()) onComplete();
                    }, 200);
                };

                next();
            } catch (error) {
                reject(new APIError('getVBAMacros', error.message, error));
            }
        });
    }

    /**
     * Sets macros in OnlyOffice
     * @async
     * @param {Object} macros - Macros data to save
     * @returns {Promise<void>}
     * @throws {APIError} When set fails or timeout
     */
    async setMacros(macros) {
        const { APIError } = window.MacroErrors;

        return this.#wrapHostCall('setMacros', ({ resolve, reject }) => {
            try {
                if (!window.Asc || !window.Asc.plugin) {
                    reject(new APIError('setMacros', 'OnlyOffice plugin API not available'));
                    return;
                }

                const macrosJson = JSON.stringify(macros);
                window.Asc.plugin.executeMethod("SetMacros", [macrosJson], () => {
                    resolve();
                });
            } catch (error) {
                reject(new APIError('setMacros', error.message, error));
            }
        });
    }

    // Custom Functions API methods removed


    /**
     * Gets OnlyOffice version
     * @async
     * @returns {Promise<string>} Version string
     * @throws {APIError} When get fails or timeout
     */
    async getVersion() {
        const { APIError } = window.MacroErrors;

        return this.#wrapHostCall('getVersion', ({ resolve, reject }) => {
            try {
                if (!window.Asc || !window.Asc.plugin || !window.Asc.plugin.executeMethod) {
                    reject(new APIError('getVersion', 'OnlyOffice plugin API not available'));
                    return;
                }

                window.Asc.plugin.executeMethod("GetVersion", [], (version) => {
                    resolve(version || '');
                });
            } catch (error) {
                reject(new APIError('getVersion', error.message, error));
            }
        });
    }

    /**
     * Closes the plugin
     * @async
     * @returns {Promise<void>}
     * @throws {APIError} When close fails
     */
    async closePlugin() {
        const APIError = window.MacroErrors?.APIError;
        const signal = this.#getAbortSignal();
        const shuttingDown = this.#disposed || !!signal?.aborted;

        return new Promise((resolve, reject) => {
            try {
                if (!window.Asc || !window.Asc.plugin) {
                    if (shuttingDown) {
                        resolve();
                        return;
                    }
                    if (APIError) {
                        reject(new APIError('closePlugin', 'OnlyOffice plugin API not available'));
                    } else {
                        reject(new Error('OnlyOffice plugin API not available'));
                    }
                    return;
                }

                // closePlugin() is intentionally best-effort and should be safe to call
                // even after disposal (common during shutdown paths).
                window.Asc.plugin.executeCommand("close", "");
                resolve();
            } catch (error) {
                if (shuttingDown) {
                    resolve();
                    return;
                }
                if (APIError) {
                    reject(new APIError('closePlugin', error.message, error));
                } else {
                    reject(error);
                }
            }
        });
    }

    /**
     * Resizes the plugin window
     * @async
     * @param {number} width - Window width
     * @param {number} height - Window height
     * @param {number} minWidth - Minimum width
     * @param {number} minHeight - Minimum height
     * @param {number} x - X position
     * @param {number} y - Y position
     * @returns {Promise<void>}
     * @throws {APIError} When resize fails
     */
    async resizeWindow(width, height, minWidth, minHeight, x, y) {
        const { APIError } = window.MacroErrors;

        if (this.#disposed) {
            return Promise.reject(this.#createShutdownError('resizeWindow'));
        }

        return new Promise((resolve, reject) => {
            try {
                if (!window.Asc || !window.Asc.plugin) {
                    reject(new APIError('resizeWindow', 'OnlyOffice plugin API not available'));
                    return;
                }

                window.Asc.plugin.resizeWindow(width, height, minWidth, minHeight, x, y);
                resolve();
            } catch (error) {
                reject(new APIError('resizeWindow', error.message, error));
            }
        });
    }

    // Note: parseData and create_guid functions are available as global functions in main.js
}

// LEGACY COMPATIBILITY: Global registration for backward compatibility
if (typeof window !== 'undefined') {
    window.OnlyOfficeAPIManager = OnlyOfficeAPIManager;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = OnlyOfficeAPIManager;
}

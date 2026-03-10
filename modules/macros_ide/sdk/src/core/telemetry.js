/**
 * @fileoverview Production Telemetry and Monitoring for OnlyOffice UI SDK
 * @description Comprehensive telemetry system for tracking performance, errors, and usage
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ErrorHandler } from './error-handler.js';

/**
 * Telemetry data types
 */
const TelemetryEventType = {
    ERROR: 'error',
    PERFORMANCE: 'performance',
    USAGE: 'usage',
    SECURITY: 'security',
    API: 'api',
    COMPONENT: 'component',
    USER_ACTION: 'user_action'
};

/**
 * Production telemetry and monitoring system
 * Collects and reports SDK usage, performance, and error data
 */
class Telemetry {
    #config = {};
    #isEnabled = false;
    #sessionId = null;
    #buffer = [];
    #flushTimer = null;
    #globalErrorHandler = null;
    #unhandledRejectionHandler = null;
    #collectors = new Map();
    #processors = new Map();
    #reporters = new Set();
    #metrics = new Map();
    #startTime = Date.now();

    /**
     * Creates a new Telemetry instance
     * @param {Object} options - Telemetry configuration
     * @param {boolean} [options.enabled=false] - Enable telemetry collection
     * @param {string} [options.endpoint] - Telemetry endpoint URL
     * @param {string} [options.apiKey] - API key for authentication
     * @param {number} [options.bufferSize=100] - Buffer size before auto-flush
     * @param {number} [options.flushInterval=30000] - Auto-flush interval in ms
     * @param {number} [options.maxRetries=3] - Max retry attempts for failed sends
     * @param {boolean} [options.debug=false] - Enable debug logging
     * @param {Object} [options.sampling] - Sampling configuration
     * @param {Array} [options.excludeEvents] - Event types to exclude
     * @param {Function} [options.consent] - User consent checker
     */
    constructor(options = {}) {
        this.#config = {
            enabled: false,
            endpoint: null,
            apiKey: null,
            bufferSize: 100,
            flushInterval: 30000, // 30 seconds
            maxRetries: 3,
            debug: false,
            sampling: {
                performance: 1.0,    // 100% of performance events
                usage: 1.0,          // 100% of usage events
                error: 1.0,          // 100% of error events
                api: 0.1,            // 10% of API events
                security: 1.0        // 100% of security events
            },
            excludeEvents: [],
            consent: () => true,  // Default: assume consent
            ...options
        };

        this.#sessionId = this.#generateSessionId();
        this.#setupDefaultCollectors();
        this.#setupDefaultProcessors();
        
        if (this.#config.enabled && this.#checkConsent()) {
            this.enable();
        }

        this.#log('info', 'Telemetry initialized', { 
            sessionId: this.#sessionId,
            enabled: this.#isEnabled 
        });
    }

    /**
     * Enables telemetry collection
     */
    enable() {
        if (!this.#checkConsent()) {
            this.#log('warn', 'Telemetry disabled due to consent');
            return false;
        }

        this.#isEnabled = true;
        this.#startAutoFlush();
        this.#setupGlobalErrorTracking();
        this.#setupPerformanceTracking();
        
        this.track(TelemetryEventType.USAGE, 'telemetry_enabled', {
            sessionId: this.#sessionId,
            timestamp: Date.now()
        });

        this.#log('info', 'Telemetry enabled');
        return true;
    }

    /**
     * Disables telemetry collection
     */
    disable() {
        this.#isEnabled = false;
        this.#stopAutoFlush();
        this.#removeGlobalErrorTracking();
        this.flush(); // Send any remaining data
        
        this.#log('info', 'Telemetry disabled');
    }

    /**
     * Tracks a telemetry event
     * @param {string} type - Event type
     * @param {string} event - Event name
     * @param {Object} [data={}] - Event data
     * @param {Object} [context={}] - Additional context
     */
    track(type, event, data = {}, context = {}) {
        if (!this.#isEnabled || !this.#shouldSample(type)) {
            return;
        }

        if (this.#config.excludeEvents.includes(type) || this.#config.excludeEvents.includes(event)) {
            return;
        }

        const telemetryEvent = this.#createEvent(type, event, data, context);
        
        // Process event through processors
        const processedEvent = this.#processEvent(telemetryEvent);
        if (!processedEvent) {
            return; // Event was filtered out
        }

        this.#addToBuffer(processedEvent);
        this.#updateMetrics(type, event);

        this.#log('debug', 'Event tracked', { type, event, data: Object.keys(data) });

        // Auto-flush if buffer is full
        if (this.#buffer.length >= this.#config.bufferSize) {
            this.flush();
        }
    }

    /**
     * Tracks an error event
     * @param {Error} error - Error object
     * @param {Object} [context={}] - Error context
     */
    trackError(error, context = {}) {
        this.track(TelemetryEventType.ERROR, 'sdk_error', {
            message: error.message,
            stack: error.stack,
            name: error.name,
            code: error.code,
            ...context
        });
    }

    /**
     * Tracks a performance event
     * @param {string} operation - Operation name
     * @param {number} duration - Duration in milliseconds
     * @param {Object} [metadata={}] - Additional metadata
     */
    trackPerformance(operation, duration, metadata = {}) {
        this.track(TelemetryEventType.PERFORMANCE, 'performance_metric', {
            operation,
            duration,
            ...metadata
        });
    }

    /**
     * Tracks API usage
     * @param {string} method - API method
     * @param {number} [duration] - Response time
     * @param {boolean} [success=true] - Whether call was successful
     * @param {Object} [metadata={}] - Additional metadata
     */
    trackAPI(method, duration = null, success = true, metadata = {}) {
        this.track(TelemetryEventType.API, 'api_call', {
            method,
            duration,
            success,
            ...metadata
        });
    }

    /**
     * Tracks component usage
     * @param {string} component - Component name
     * @param {string} action - Action performed
     * @param {Object} [metadata={}] - Component metadata
     */
    trackComponent(component, action, metadata = {}) {
        this.track(TelemetryEventType.COMPONENT, 'component_action', {
            component,
            action,
            ...metadata
        });
    }

    /**
     * Tracks user actions
     * @param {string} action - User action
     * @param {string} [target] - Action target
     * @param {Object} [metadata={}] - Action metadata
     */
    trackUserAction(action, target = null, metadata = {}) {
        this.track(TelemetryEventType.USER_ACTION, 'user_action', {
            action,
            target,
            ...metadata
        });
    }

    /**
     * Tracks security events
     * @param {string} event - Security event type
     * @param {string} severity - Event severity (low, medium, high, critical)
     * @param {Object} [details={}] - Event details
     */
    trackSecurity(event, severity, details = {}) {
        this.track(TelemetryEventType.SECURITY, 'security_event', {
            event,
            severity,
            ...details
        });
    }

    /**
     * Times an operation and tracks performance
     * @param {string} operation - Operation name
     * @param {Function} fn - Function to time
     * @param {Object} [metadata={}] - Additional metadata
     * @returns {Promise<any>} Function result
     */
    async timeOperation(operation, fn, metadata = {}) {
        const startTime = performance.now();
        
        try {
            const result = await fn();
            const duration = performance.now() - startTime;
            
            this.trackPerformance(operation, duration, {
                success: true,
                ...metadata
            });
            
            return result;
        } catch (error) {
            const duration = performance.now() - startTime;
            
            this.trackPerformance(operation, duration, {
                success: false,
                error: error.message,
                ...metadata
            });
            
            throw error;
        }
    }

    /**
     * Creates a performance mark
     * @param {string} name - Mark name
     * @param {Object} [metadata={}] - Mark metadata
     */
    mark(name, metadata = {}) {
        if (typeof performance !== 'undefined' && performance.mark) {
            performance.mark(name);
        }
        
        this.track(TelemetryEventType.PERFORMANCE, 'performance_mark', {
            name,
            timestamp: Date.now(),
            ...metadata
        });
    }

    /**
     * Measures performance between two marks
     * @param {string} name - Measure name
     * @param {string} startMark - Start mark name
     * @param {string} [endMark] - End mark name (current time if not provided)
     * @param {Object} [metadata={}] - Measure metadata
     */
    measure(name, startMark, endMark = null, metadata = {}) {
        let duration = 0;
        
        if (typeof performance !== 'undefined' && performance.measure) {
            try {
                performance.measure(name, startMark, endMark);
                const measure = performance.getEntriesByName(name, 'measure')[0];
                duration = measure ? measure.duration : 0;
            } catch (error) {
                this.#log('warn', 'Performance measure failed', { name, error: error.message });
            }
        }
        
        this.trackPerformance(name, duration, {
            startMark,
            endMark,
            ...metadata
        });
    }

    /**
     * Gets current telemetry metrics
     * @returns {Object} Current metrics
     */
    getMetrics() {
        const sessionDuration = Date.now() - this.#startTime;
        
        return {
            session: {
                id: this.#sessionId,
                duration: sessionDuration,
                startTime: this.#startTime
            },
            events: Object.fromEntries(this.#metrics),
            buffer: {
                size: this.#buffer.length,
                maxSize: this.#config.bufferSize
            },
            enabled: this.#isEnabled
        };
    }

    /**
     * Flushes telemetry buffer to reporters
     * @returns {Promise<boolean>} Success status
     */
    async flush() {
        if (this.#buffer.length === 0) {
            return true;
        }

        const events = [...this.#buffer];
        this.#buffer.length = 0;

        this.#log('info', `Flushing ${events.length} telemetry events`);

        const results = await Promise.allSettled(
            Array.from(this.#reporters).map(reporter => 
                this.#sendToReporter(reporter, events)
            )
        );

        const successful = results.filter(r => r.status === 'fulfilled').length;
        const failed = results.length - successful;

        if (failed > 0) {
            this.#log('warn', `Failed to send to ${failed} reporters`);
        }

        return successful > 0;
    }

    /**
     * Adds a custom data collector
     * @param {string} name - Collector name
     * @param {Function} collector - Collector function
     */
    addCollector(name, collector) {
        this.#collectors.set(name, collector);
        this.#log('debug', `Added collector: ${name}`);
    }

    /**
     * Adds a custom event processor
     * @param {string} name - Processor name
     * @param {Function} processor - Processor function
     */
    addProcessor(name, processor) {
        this.#processors.set(name, processor);
        this.#log('debug', `Added processor: ${name}`);
    }

    /**
     * Adds a telemetry reporter
     * @param {Object} reporter - Reporter object with send method
     */
    addReporter(reporter) {
        if (typeof reporter.send === 'function') {
            this.#reporters.add(reporter);
            this.#log('debug', 'Added telemetry reporter');
        } else {
            throw new Error('Reporter must have a send method');
        }
    }

    /**
     * Destroys telemetry and cleans up
     */
    destroy() {
        this.disable();
        this.#removeGlobalErrorTracking();
        this.#collectors.clear();
        this.#processors.clear();
        this.#reporters.clear();
        this.#metrics.clear();
        this.#buffer.length = 0;
        
        this.#log('info', 'Telemetry destroyed');
    }

    /**
     * Sets up default data collectors
     * @private
     */
    #setupDefaultCollectors() {
        // Browser environment collector
        this.addCollector('browser', () => {
            if (typeof navigator === 'undefined') return {};
            
            return {
                userAgent: navigator.userAgent,
                language: navigator.language,
                platform: navigator.platform,
                cookieEnabled: navigator.cookieEnabled,
                onLine: navigator.onLine
            };
        });

        // Screen collector
        this.addCollector('screen', () => {
            if (typeof screen === 'undefined') return {};
            
            return {
                width: screen.width,
                height: screen.height,
                availWidth: screen.availWidth,
                availHeight: screen.availHeight,
                colorDepth: screen.colorDepth
            };
        });

        // Timing collector
        this.addCollector('timing', () => {
            if (typeof performance === 'undefined' || !performance.timing) return {};
            
            const timing = performance.timing;
            return {
                navigationStart: timing.navigationStart,
                loadEventEnd: timing.loadEventEnd,
                domContentLoadedEventEnd: timing.domContentLoadedEventEnd,
                pageLoadTime: timing.loadEventEnd - timing.navigationStart
            };
        });
    }

    /**
     * Sets up default event processors
     * @private
     */
    #setupDefaultProcessors() {
        // Sanitization processor
        this.addProcessor('sanitize', (event) => {
            // Remove sensitive data
            const sanitized = { ...event };
            
            if (sanitized.data) {
                // Remove potential PII
                const sensitiveKeys = ['email', 'password', 'token', 'key', 'secret'];
                sensitiveKeys.forEach(key => {
                    if (key in sanitized.data) {
                        sanitized.data[key] = '[REDACTED]';
                    }
                });
            }
            
            return sanitized;
        });

        // Enrichment processor
        this.addProcessor('enrich', (event) => {
            return {
                ...event,
                environment: this.#getEnvironmentInfo(),
                sdk: {
                    version: '1.0.0',
                    sessionId: this.#sessionId,
                    timestamp: Date.now()
                }
            };
        });
    }

    /**
     * Creates a telemetry event
     * @param {string} type - Event type
     * @param {string} event - Event name
     * @param {Object} data - Event data
     * @param {Object} context - Event context
     * @returns {Object} Telemetry event
     * @private
     */
    #createEvent(type, event, data, context) {
        return {
            id: this.#generateEventId(),
            type,
            event,
            data: { ...data },
            context: { ...context },
            timestamp: Date.now(),
            sessionId: this.#sessionId
        };
    }

    /**
     * Processes event through all processors
     * @param {Object} event - Event to process
     * @returns {Object|null} Processed event or null if filtered
     * @private
     */
    #processEvent(event) {
        let processedEvent = event;
        
        for (const [name, processor] of this.#processors) {
            try {
                processedEvent = processor(processedEvent);
                if (!processedEvent) {
                    this.#log('debug', `Event filtered by processor: ${name}`);
                    return null;
                }
            } catch (error) {
                this.#log('warn', `Processor ${name} failed:`, error);
            }
        }
        
        return processedEvent;
    }

    /**
     * Adds event to buffer
     * @param {Object} event - Event to buffer
     * @private
     */
    #addToBuffer(event) {
        this.#buffer.push(event);
        
        // Prevent buffer overflow
        if (this.#buffer.length > this.#config.bufferSize * 2) {
            this.#buffer.splice(0, this.#config.bufferSize);
            this.#log('warn', 'Telemetry buffer overflow, dropping old events');
        }
    }

    /**
     * Updates event metrics
     * @param {string} type - Event type
     * @param {string} event - Event name
     * @private
     */
    #updateMetrics(type, event) {
        const key = `${type}:${event}`;
        this.#metrics.set(key, (this.#metrics.get(key) || 0) + 1);
    }

    /**
     * Determines if event should be sampled
     * @param {string} type - Event type
     * @returns {boolean} Should sample
     * @private
     */
    #shouldSample(type) {
        const rate = this.#config.sampling[type] || 1.0;
        return Math.random() < rate;
    }

    /**
     * Checks user consent for telemetry
     * @returns {boolean} Has consent
     * @private
     */
    #checkConsent() {
        try {
            return this.#config.consent();
        } catch (error) {
            this.#log('warn', 'Consent check failed:', error);
            return false;
        }
    }

    /**
     * Starts auto-flush timer
     * @private
     */
    #startAutoFlush() {
        this.#stopAutoFlush();
        
        this.#flushTimer = setInterval(() => {
            this.flush();
        }, this.#config.flushInterval);
    }

    /**
     * Stops auto-flush timer
     * @private
     */
    #stopAutoFlush() {
        if (this.#flushTimer) {
            clearInterval(this.#flushTimer);
            this.#flushTimer = null;
        }
    }

    /**
     * Sets up global error tracking
     * @private
     */
    #setupGlobalErrorTracking() {
        if (typeof window === 'undefined') return;
        if (this.#globalErrorHandler || this.#unhandledRejectionHandler) return;

        this.#globalErrorHandler = (event) => {
            this.trackError(event.error || new Error(event.message), {
                filename: event.filename,
                lineno: event.lineno,
                colno: event.colno,
                type: 'global_error'
            });
        };

        this.#unhandledRejectionHandler = (event) => {
            this.trackError(new Error('Unhandled promise rejection'), {
                reason: event.reason,
                type: 'unhandled_rejection'
            });
        };

        window.addEventListener('error', this.#globalErrorHandler);
        window.addEventListener('unhandledrejection', this.#unhandledRejectionHandler);
    }

    /**
     * Removes global error tracking
     * @private
     */
    #removeGlobalErrorTracking() {
        if (typeof window === 'undefined') return;

        if (this.#globalErrorHandler) {
            try {
                window.removeEventListener('error', this.#globalErrorHandler);
            } catch (_) {}
            this.#globalErrorHandler = null;
        }

        if (this.#unhandledRejectionHandler) {
            try {
                window.removeEventListener('unhandledrejection', this.#unhandledRejectionHandler);
            } catch (_) {}
            this.#unhandledRejectionHandler = null;
        }
    }

    /**
     * Sets up performance tracking
     * @private
     */
    #setupPerformanceTracking() {
        if (typeof performance === 'undefined') return;

        // Track navigation timing
        if (performance.timing) {
            const timing = performance.timing;
            this.trackPerformance('page_load', timing.loadEventEnd - timing.navigationStart, {
                domContentLoaded: timing.domContentLoadedEventEnd - timing.navigationStart,
                domComplete: timing.domComplete - timing.navigationStart
            });
        }

        // Track resource timing
        if (performance.getEntriesByType) {
            const resources = performance.getEntriesByType('resource');
            resources.forEach(resource => {
                if (resource.name.includes('onlyoffice') || resource.name.includes('sdk')) {
                    this.trackPerformance('resource_load', resource.duration, {
                        name: resource.name,
                        type: resource.initiatorType,
                        size: resource.transferSize
                    });
                }
            });
        }
    }

    /**
     * Sends events to a reporter
     * @param {Object} reporter - Reporter object
     * @param {Array} events - Events to send
     * @returns {Promise<void>}
     * @private
     */
    async #sendToReporter(reporter, events) {
        for (let attempt = 1; attempt <= this.#config.maxRetries; attempt++) {
            try {
                await reporter.send(events);
                return;
            } catch (error) {
                this.#log('warn', `Reporter send failed (attempt ${attempt}):`, error);
                
                if (attempt === this.#config.maxRetries) {
                    throw error;
                }
                
                // Exponential backoff
                await this.#delay(Math.pow(2, attempt) * 1000);
            }
        }
    }

    /**
     * Gets environment information
     * @returns {Object} Environment info
     * @private
     */
    #getEnvironmentInfo() {
        const env = {};
        
        // Collect data from all collectors
        for (const [name, collector] of this.#collectors) {
            try {
                env[name] = collector();
            } catch (error) {
                this.#log('warn', `Collector ${name} failed:`, error);
            }
        }
        
        return env;
    }

    /**
     * Generates a session ID
     * @returns {string} Session ID
     * @private
     */
    #generateSessionId() {
        return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Generates an event ID
     * @returns {string} Event ID
     * @private
     */
    #generateEventId() {
        return `event_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Delays execution
     * @param {number} ms - Milliseconds to delay
     * @returns {Promise<void>}
     * @private
     */
    #delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Logs debug messages
     * @param {string} level - Log level
     * @param {string} message - Log message
     * @param {any} data - Additional data
     * @private
     */
    #log(level, message, data = null) {
        if (this.#config.debug) {
            console[level]('[Telemetry]', message, data);
        }
    }
}

/**
 * HTTP Reporter for sending telemetry to an endpoint
 */
class HTTPReporter {
    constructor(endpoint, options = {}) {
        this.endpoint = endpoint;
        this.options = {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            timeout: 10000,
            ...options
        };
    }

    async send(events) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), this.options.timeout);

        try {
            const response = await fetch(this.endpoint, {
                method: this.options.method,
                headers: this.options.headers,
                body: JSON.stringify({ events }),
                signal: controller.signal
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            return await response.json();
        } finally {
            clearTimeout(timeout);
        }
    }
}

/**
 * Console Reporter for development/debugging
 */
class ConsoleReporter {
    constructor(options = {}) {
        this.options = {
            grouped: true,
            detailed: false,
            ...options
        };
    }

    async send(events) {
        if (this.options.grouped) {
            console.group(`[Telemetry] ${events.length} events`);
        }

        events.forEach(event => {
            const message = `${event.type}:${event.event}`;
            
            if (this.options.detailed) {
                console.log(message, event);
            } else {
                console.log(message, { 
                    id: event.id,
                    timestamp: new Date(event.timestamp).toISOString(),
                    data: Object.keys(event.data || {})
                });
            }
        });

        if (this.options.grouped) {
            console.groupEnd();
        }
    }
}

// Export telemetry system
export { 
    Telemetry, 
    TelemetryEventType, 
    HTTPReporter, 
    ConsoleReporter 
};

export default Telemetry;

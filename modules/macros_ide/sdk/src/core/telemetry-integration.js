/**
 * @fileoverview Telemetry Integration for OnlyOffice UI SDK
 * @description Integration helpers for adding telemetry to SDK components
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { Telemetry, TelemetryEventType, HTTPReporter, ConsoleReporter } from './telemetry.js';

/**
 * Telemetry integration manager
 * Provides easy integration of telemetry into SDK components
 */
class TelemetryIntegration {
    static #instance = null;
    static #telemetry = null;
    static #integrations = new Map();

    /**
     * Initializes telemetry for the SDK
     * @param {Object} config - Telemetry configuration
     * @returns {TelemetryIntegration} Integration instance
     */
    static initialize(config = {}) {
        if (TelemetryIntegration.#instance) {
            return TelemetryIntegration.#instance;
        }

        const telemetryConfig = {
            enabled: config.enabled || false,
            endpoint: config.endpoint,
            apiKey: config.apiKey,
            debug: config.debug || false,
            consent: config.consent || (() => TelemetryIntegration.#checkDefaultConsent()),
            sampling: {
                performance: config.sampling?.performance || 1.0,
                usage: config.sampling?.usage || 1.0,
                error: config.sampling?.error || 1.0,
                api: config.sampling?.api || 0.1,
                security: config.sampling?.security || 1.0
            },
            ...config
        };

        TelemetryIntegration.#telemetry = new Telemetry(telemetryConfig);
        
        // Setup default reporters
        TelemetryIntegration.#setupDefaultReporters(config);
        
        TelemetryIntegration.#instance = new TelemetryIntegration();
        
        // Track SDK initialization
        TelemetryIntegration.#telemetry.track(
            TelemetryEventType.USAGE,
            'sdk_initialized',
            { config: Object.keys(config) }
        );

        return TelemetryIntegration.#instance;
    }

    /**
     * Gets the current telemetry instance
     * @returns {Telemetry|null} Telemetry instance
     */
    static getInstance() {
        return TelemetryIntegration.#telemetry;
    }

    /**
     * Integrates telemetry with an event system
     * @param {Object} eventSystem - Event system to integrate with
     * @param {Object} [options={}] - Integration options
     */
    static integrateEventSystem(eventSystem, options = {}) {
        if (!TelemetryIntegration.#telemetry || !eventSystem) {
            return;
        }

        const integration = {
            name: 'event-system',
            cleanup: []
        };

        // Track all events if enabled
        if (options.trackAllEvents !== false) {
            const originalEmit = eventSystem.emit.bind(eventSystem);
            eventSystem.emit = function(event, data, emitOptions) {
                // Track event emission
                TelemetryIntegration.#telemetry.track(
                    TelemetryEventType.COMPONENT,
                    'event_emitted',
                    {
                        event,
                        hasData: !!data,
                        dataKeys: data ? Object.keys(data) : [],
                        options: emitOptions ? Object.keys(emitOptions) : []
                    }
                );

                return originalEmit(event, data, emitOptions);
            };

            integration.cleanup.push(() => {
                eventSystem.emit = originalEmit;
            });
        }

        // Listen for error events
        const errorUnsubscribe = eventSystem.on('sdk:error', (errorData) => {
            TelemetryIntegration.#telemetry.trackError(errorData.error, {
                component: errorData.component,
                context: errorData.context
            });
        });
        integration.cleanup.push(errorUnsubscribe);

        // Listen for performance events
        const perfUnsubscribe = eventSystem.on('performance:metric', (perfData) => {
            TelemetryIntegration.#telemetry.trackPerformance(
                perfData.operation,
                perfData.duration,
                perfData.metadata
            );
        });
        integration.cleanup.push(perfUnsubscribe);

        TelemetryIntegration.#integrations.set('event-system', integration);
    }

    /**
     * Integrates telemetry with the lazy loader
     * @param {Object} lazyLoader - Lazy loader to integrate with
     */
    static integrateLazyLoader(lazyLoader) {
        if (!TelemetryIntegration.#telemetry || !lazyLoader) {
            return;
        }

        const integration = {
            name: 'lazy-loader',
            cleanup: []
        };

        // Track component loading
        const originalLoad = lazyLoader.loadComponent.bind(lazyLoader);
        lazyLoader.loadComponent = async function(componentName, options) {
            const startTime = performance.now();
            
            try {
                TelemetryIntegration.#telemetry.track(
                    TelemetryEventType.COMPONENT,
                    'component_load_start',
                    { component: componentName, options: Object.keys(options || {}) }
                );

                const result = await originalLoad(componentName, options);
                const duration = performance.now() - startTime;

                TelemetryIntegration.#telemetry.trackPerformance(
                    'component_load',
                    duration,
                    { component: componentName, success: true }
                );

                return result;
            } catch (error) {
                const duration = performance.now() - startTime;

                TelemetryIntegration.#telemetry.trackPerformance(
                    'component_load',
                    duration,
                    { component: componentName, success: false, error: error.message }
                );

                TelemetryIntegration.#telemetry.trackError(error, {
                    operation: 'component_load',
                    component: componentName
                });

                throw error;
            }
        };

        integration.cleanup.push(() => {
            lazyLoader.loadComponent = originalLoad;
        });

        TelemetryIntegration.#integrations.set('lazy-loader', integration);
    }

    /**
     * Integrates telemetry with OnlyOffice API Guard
     * @param {Object} apiGuard - API Guard to integrate with
     */
    static integrateAPIGuard(apiGuard) {
        if (!TelemetryIntegration.#telemetry || !apiGuard) {
            return;
        }

        const integration = {
            name: 'api-guard',
            cleanup: []
        };

        // Track API calls
        const originalSafeCall = apiGuard.safeAPICall.bind(apiGuard);
        apiGuard.safeAPICall = async function(apiCall, fallback) {
            const startTime = performance.now();
            const callId = Math.random().toString(36).substr(2, 9);

            try {
                TelemetryIntegration.#telemetry.track(
                    TelemetryEventType.API,
                    'api_call_start',
                    { callId, hasFallback: fallback !== null }
                );

                const result = await originalSafeCall(apiCall, fallback);
                const duration = performance.now() - startTime;

                TelemetryIntegration.#telemetry.trackAPI(
                    'onlyoffice_api_call',
                    duration,
                    true,
                    { callId, usedFallback: result === fallback }
                );

                return result;
            } catch (error) {
                const duration = performance.now() - startTime;

                TelemetryIntegration.#telemetry.trackAPI(
                    'onlyoffice_api_call',
                    duration,
                    false,
                    { callId, error: error.message }
                );

                throw error;
            }
        };

        integration.cleanup.push(() => {
            apiGuard.safeAPICall = originalSafeCall;
        });

        TelemetryIntegration.#integrations.set('api-guard', integration);
    }

    /**
     * Creates a telemetry-aware component wrapper
     * @param {Function} ComponentClass - Component class to wrap
     * @param {string} componentName - Component name for tracking
     * @returns {Function} Wrapped component class
     */
    static wrapComponent(ComponentClass, componentName) {
        if (!TelemetryIntegration.#telemetry) {
            return ComponentClass;
        }

        return class TelemetryWrappedComponent extends ComponentClass {
            constructor(options) {
                super(options);
                
                TelemetryIntegration.#telemetry.trackComponent(
                    componentName,
                    'created',
                    { options: Object.keys(options || {}) }
                );
            }

            async initialize() {
                const startTime = performance.now();
                
                try {
                    TelemetryIntegration.#telemetry.trackComponent(
                        componentName,
                        'initialize_start'
                    );

                    const result = await super.initialize();
                    const duration = performance.now() - startTime;

                    TelemetryIntegration.#telemetry.trackPerformance(
                        'component_initialize',
                        duration,
                        { component: componentName, success: true }
                    );

                    TelemetryIntegration.#telemetry.trackComponent(
                        componentName,
                        'initialized'
                    );

                    return result;
                } catch (error) {
                    const duration = performance.now() - startTime;

                    TelemetryIntegration.#telemetry.trackPerformance(
                        'component_initialize',
                        duration,
                        { component: componentName, success: false }
                    );

                    TelemetryIntegration.#telemetry.trackError(error, {
                        operation: 'component_initialize',
                        component: componentName
                    });

                    throw error;
                }
            }

            destroy() {
                TelemetryIntegration.#telemetry.trackComponent(
                    componentName,
                    'destroyed'
                );

                if (super.destroy) {
                    return super.destroy();
                }
            }
        };
    }

    /**
     * Creates a performance monitoring decorator
     * @param {string} operationName - Operation name for tracking
     * @param {Object} [metadata={}] - Additional metadata
     * @returns {Function} Decorator function
     */
    static performanceMonitor(operationName, metadata = {}) {
        return function(target, propertyKey, descriptor) {
            const originalMethod = descriptor.value;

            descriptor.value = async function(...args) {
                if (!TelemetryIntegration.#telemetry) {
                    return originalMethod.apply(this, args);
                }

                return TelemetryIntegration.#telemetry.timeOperation(
                    operationName,
                    () => originalMethod.apply(this, args),
                    { method: propertyKey, ...metadata }
                );
            };

            return descriptor;
        };
    }

    /**
     * Creates a user action tracker
     * @param {string} action - Action name
     * @param {Function} [dataExtractor] - Function to extract additional data
     * @returns {Function} Tracker function
     */
    static trackUserAction(action, dataExtractor = null) {
        return function(event) {
            if (!TelemetryIntegration.#telemetry) {
                return;
            }

            const actionData = {
                target: event.target?.tagName || 'unknown',
                type: event.type
            };

            if (dataExtractor) {
                try {
                    Object.assign(actionData, dataExtractor(event));
                } catch (error) {
                    console.warn('Failed to extract action data:', error);
                }
            }

            TelemetryIntegration.#telemetry.trackUserAction(action, event.target?.id, actionData);
        };
    }

    /**
     * Sets up automatic page performance tracking
     */
    static setupPageTracking() {
        if (!TelemetryIntegration.#telemetry || typeof window === 'undefined') {
            return;
        }

        // Track page visibility changes
        document.addEventListener('visibilitychange', () => {
            TelemetryIntegration.#telemetry.track(
                TelemetryEventType.USER_ACTION,
                'page_visibility_change',
                { hidden: document.hidden }
            );
        });

        // Track page unload
        window.addEventListener('beforeunload', () => {
            TelemetryIntegration.#telemetry.track(
                TelemetryEventType.USAGE,
                'page_unload',
                { sessionDuration: Date.now() - TelemetryIntegration.#telemetry.getMetrics().session.startTime }
            );
            
            // Flush any remaining data
            TelemetryIntegration.#telemetry.flush();
        });

        // Track user interactions
        ['click', 'submit', 'input', 'change'].forEach(eventType => {
            document.addEventListener(eventType, (event) => {
                if (event.target.closest('.onlyoffice-sdk')) {
                    TelemetryIntegration.trackUserAction(`ui_${eventType}`)(event);
                }
            }, { passive: true });
        });
    }

    /**
     * Gets telemetry dashboard data
     * @returns {Object} Dashboard data
     */
    static getDashboardData() {
        if (!TelemetryIntegration.#telemetry) {
            return { error: 'Telemetry not initialized' };
        }

        const metrics = TelemetryIntegration.#telemetry.getMetrics();
        const events = metrics.events;

        return {
            session: metrics.session,
            summary: {
                totalEvents: Object.values(events).reduce((sum, count) => sum + count, 0),
                errorCount: Object.entries(events)
                    .filter(([key]) => key.startsWith('error:'))
                    .reduce((sum, [, count]) => sum + count, 0),
                performanceEvents: Object.entries(events)
                    .filter(([key]) => key.startsWith('performance:'))
                    .reduce((sum, [, count]) => sum + count, 0),
                userActions: Object.entries(events)
                    .filter(([key]) => key.startsWith('user_action:'))
                    .reduce((sum, [, count]) => sum + count, 0)
            },
            events: events,
            buffer: metrics.buffer,
            integrations: Array.from(TelemetryIntegration.#integrations.keys())
        };
    }

    /**
     * Cleanup all telemetry integrations
     */
    static cleanup() {
        // Cleanup all integrations
        for (const integration of TelemetryIntegration.#integrations.values()) {
            integration.cleanup.forEach(cleanupFn => {
                try {
                    cleanupFn();
                } catch (error) {
                    console.warn('Telemetry integration cleanup failed:', error);
                }
            });
        }
        TelemetryIntegration.#integrations.clear();

        // Destroy telemetry instance
        if (TelemetryIntegration.#telemetry) {
            TelemetryIntegration.#telemetry.destroy();
            TelemetryIntegration.#telemetry = null;
        }

        TelemetryIntegration.#instance = null;
    }

    /**
     * Sets up default reporters based on config
     * @param {Object} config - Configuration
     * @private
     */
    static #setupDefaultReporters(config) {
        // Add HTTP reporter if endpoint is provided
        if (config.endpoint) {
            const httpReporter = new HTTPReporter(config.endpoint, {
                headers: {
                    'Content-Type': 'application/json',
                    ...(config.apiKey && { 'Authorization': `Bearer ${config.apiKey}` }),
                    ...config.headers
                }
            });
            TelemetryIntegration.#telemetry.addReporter(httpReporter);
        }

        // Add console reporter in debug mode
        if (config.debug) {
            const consoleReporter = new ConsoleReporter({
                grouped: true,
                detailed: config.debug === 'verbose'
            });
            TelemetryIntegration.#telemetry.addReporter(consoleReporter);
        }
    }

    /**
     * Checks default consent (looks for common consent mechanisms)
     * @returns {boolean} Has consent
     * @private
     */
    static #checkDefaultConsent() {
        // Check for common consent cookies/localStorage
        const consentSources = [
            () => localStorage.getItem('telemetry-consent') === 'true',
            () => localStorage.getItem('analytics-consent') === 'true',
            () => document.cookie.includes('telemetry=true'),
            () => document.cookie.includes('analytics=true'),
            () => !localStorage.getItem('telemetry-opt-out'),
            () => window.telemetryConsent === true
        ];

        return consentSources.some(check => {
            try {
                return check();
            } catch {
                return false;
            }
        });
    }
}

// Convenience export for direct telemetry access
export const telemetry = {
    /**
     * Initialize telemetry
     * @param {Object} config - Configuration
     * @returns {TelemetryIntegration}
     */
    init: (config) => TelemetryIntegration.initialize(config),

    /**
     * Track an event
     * @param {string} type - Event type
     * @param {string} event - Event name  
     * @param {Object} data - Event data
     */
    track: (type, event, data) => {
        const instance = TelemetryIntegration.getInstance();
        if (instance) {
            instance.track(type, event, data);
        }
    },

    /**
     * Track an error
     * @param {Error} error - Error to track
     * @param {Object} context - Error context
     */
    error: (error, context) => {
        const instance = TelemetryIntegration.getInstance();
        if (instance) {
            instance.trackError(error, context);
        }
    },

    /**
     * Track performance
     * @param {string} operation - Operation name
     * @param {number} duration - Duration in ms
     * @param {Object} metadata - Additional metadata
     */
    performance: (operation, duration, metadata) => {
        const instance = TelemetryIntegration.getInstance();
        if (instance) {
            instance.trackPerformance(operation, duration, metadata);
        }
    },

    /**
     * Time an operation
     * @param {string} operation - Operation name
     * @param {Function} fn - Function to time
     * @param {Object} metadata - Additional metadata
     * @returns {Promise<any>}
     */
    time: async (operation, fn, metadata) => {
        const instance = TelemetryIntegration.getInstance();
        if (instance) {
            return instance.timeOperation(operation, fn, metadata);
        }
        return fn();
    },

    /**
     * Get dashboard data
     * @returns {Object} Dashboard data
     */
    dashboard: () => TelemetryIntegration.getDashboardData(),

    /**
     * Cleanup telemetry
     */
    cleanup: () => TelemetryIntegration.cleanup()
};

export { TelemetryIntegration };
export default TelemetryIntegration;
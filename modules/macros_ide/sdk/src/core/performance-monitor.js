/**
 * @fileoverview Performance Monitor for OnlyOffice UI SDK
 * @description Comprehensive performance monitoring and optimization utilities
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { createPrivateProperties } from '../utils/private-properties.js';
import '../utils/browser-compatibility.js';

// Create private properties for browser compatibility
const _private = createPrivateProperties(PerformanceMonitor, [
    'config',
    'metrics',
    'timers',
    'observers',
    'memoryTracker',
    'thresholds',
    'warningCallbacks',
    'isMonitoring',
    'intervalId',
    'autoOptimizeIntervalId',
    'cleanupTasks'
]);

/**
 * Performance Monitor
 * Monitors and optimizes SDK performance in real-time
 */
class PerformanceMonitor {
    /**
     * Creates a new performance monitor instance
     * @param {Object} options - Monitor options
     */
    constructor(options) {
        options = options || {};
        
        // Initialize private properties
        _private.config.set(this, {
            memoryCheckInterval: 30000, // 30 seconds
            maxMemoryUsage: 100 * 1024 * 1024, // 100MB
            maxHeapUsage: 80 * 1024 * 1024, // 80MB
            maxComponentCount: 1000,
            maxEventListeners: 5000,
            performanceBudget: {
                componentInit: 100, // ms
                rendering: 16, // ms (60fps)
                stateUpdate: 5, // ms
                eventHandling: 2 // ms
            },
            enableMemoryTracking: true,
            enablePerformanceAPI: true,
            enableWarnings: true,
            autoOptimize: true,
            ...options
        });
        
        _private.metrics.set(this, {
            memory: {
                current: 0,
                peak: 0,
                lastCheck: Date.now()
            },
            performance: {
                componentInits: [],
                renders: [],
                stateUpdates: [],
                eventHandles: []
            },
            components: {
                count: 0,
                instances: new WeakSet(),
                eventListeners: 0
            },
            leaks: {
                detectedMemoryLeaks: 0,
                detectedEventLeaks: 0,
                lastLeakCheck: Date.now()
            }
        });
        
        _private.timers.set(this, new Map());
        _private.observers.set(this, []);
        _private.warningCallbacks.set(this, []);
        _private.cleanupTasks.set(this, []);
        _private.isMonitoring.set(this, false);
        
        this._setupThresholds();
        this._initializeMemoryTracker();
    }

    /**
     * Starts performance monitoring
     * @returns {Promise<void>}
     */
    start() {
        var self = this;
        
        return new Promise(function(resolve) {
            if (_private.isMonitoring.get(self)) {
                resolve();
                return;
            }
            
            _private.isMonitoring.set(self, true);
            
            // Start memory monitoring
            self._startMemoryMonitoring();
            
            // Setup performance observers
            if (_private.config.get(self).enablePerformanceAPI) {
                self._setupPerformanceObservers();
            }
            
            // Start automated optimization
            if (_private.config.get(self).autoOptimize) {
                self._startAutoOptimization();
            }
            
            console.log('[Performance] Monitoring started');
            resolve();
        });
    }

    /**
     * Stops performance monitoring
     * @returns {Promise<void>}
     */
    stop() {
        var self = this;
        
        return new Promise(function(resolve) {
            _private.isMonitoring.set(self, false);
            
            // Clear monitoring interval
            var intervalId = _private.intervalId.get(self);
            if (intervalId) {
                clearInterval(intervalId);
                _private.intervalId.set(self, null);
            }

            var autoOptimizeIntervalId = _private.autoOptimizeIntervalId.get(self);
            if (autoOptimizeIntervalId) {
                clearInterval(autoOptimizeIntervalId);
                _private.autoOptimizeIntervalId.set(self, null);
            }
            
            // Disconnect observers
            var observers = _private.observers.get(self);
            observers.forEach(function(observer) {
                if (observer && observer.disconnect) {
                    observer.disconnect();
                }
            });
            _private.observers.set(self, []);
            
            // Run cleanup tasks
            var cleanupTasks = _private.cleanupTasks.get(self);
            cleanupTasks.forEach(function(task) {
                try {
                    task();
                } catch (error) {
                    console.warn('[Performance] Cleanup task failed:', error);
                }
            });
            _private.cleanupTasks.set(self, []);
            
            console.log('[Performance] Monitoring stopped');
            resolve();
        });
    }

    /**
     * Tracks component performance
     * @param {string} componentName - Component name
     * @param {Function} operation - Operation to track
     * @returns {any} Operation result
     */
    trackComponent(componentName, operation) {
        var config = _private.config.get(this);
        var startTime = performance.now();
        
        try {
            var result = operation();
            
            // Handle promises
            if (result && typeof result.then === 'function') {
                var self = this;
                return result.then(function(value) {
                    var duration = performance.now() - startTime;
                    self._recordComponentMetric(componentName, 'componentInit', duration);
                    return value;
                });
            }
            
            var duration = performance.now() - startTime;
            this._recordComponentMetric(componentName, 'componentInit', duration);
            return result;
            
        } catch (error) {
            var duration = performance.now() - startTime;
            this._recordComponentMetric(componentName, 'componentInit', duration, error);
            throw error;
        }
    }

    /**
     * Tracks rendering performance
     * @param {string} operation - Operation name
     * @param {Function} renderFunction - Render function to track
     * @returns {any} Render result
     */
    trackRender(operation, renderFunction) {
        return this._trackOperation('rendering', operation, renderFunction);
    }

    /**
     * Tracks state update performance
     * @param {string} operation - Operation name
     * @param {Function} stateFunction - State function to track
     * @returns {any} State result
     */
    trackStateUpdate(operation, stateFunction) {
        return this._trackOperation('stateUpdate', operation, stateFunction);
    }

    /**
     * Tracks event handling performance
     * @param {string} eventType - Event type
     * @param {Function} eventHandler - Event handler to track
     * @returns {any} Handler result
     */
    trackEvent(eventType, eventHandler) {
        return this._trackOperation('eventHandling', eventType, eventHandler);
    }

    /**
     * Registers a component instance
     * @param {Object} component - Component instance
     */
    registerComponent(component) {
        var metrics = _private.metrics.get(this);
        
        if (!metrics.components.instances.has(component)) {
            metrics.components.instances.add(component);
            metrics.components.count++;
            
            this._checkComponentThreshold();
        }
    }

    /**
     * Unregisters a component instance
     * @param {Object} component - Component instance
     */
    unregisterComponent(component) {
        var metrics = _private.metrics.get(this);
        
        if (metrics.components.instances.has(component)) {
            metrics.components.instances.delete(component);
            metrics.components.count--;
        }
    }

    /**
     * Tracks event listener registration
     * @param {string} eventType - Event type
     * @param {Function} cleanup - Cleanup function
     */
    trackEventListener(eventType, cleanup) {
        var metrics = _private.metrics.get(this);
        metrics.components.eventListeners++;
        
        if (cleanup) {
            var cleanupTasks = _private.cleanupTasks.get(this);
            cleanupTasks.push(cleanup);
        }
        
        this._checkEventListenerThreshold();
    }

    /**
     * Tracks event listener removal
     */
    untrackEventListener() {
        var metrics = _private.metrics.get(this);
        metrics.components.eventListeners = Math.max(0, metrics.components.eventListeners - 1);
    }

    /**
     * Forces garbage collection (if available)
     */
    forceGarbageCollection() {
        // Force garbage collection in development
        if (window.gc && typeof window.gc === 'function') {
            window.gc();
        }
        
        // Alternative approaches for memory cleanup
        this._cleanupWeakReferences();
        this._optimizeMemoryUsage();
    }

    /**
     * Gets current performance metrics
     * @returns {Object} Performance metrics
     */
    getMetrics() {
        var metrics = _private.metrics.get(this);
        this._updateMemoryMetrics();
        
        return {
            memory: {
                current: metrics.memory.current,
                peak: metrics.memory.peak,
                percentage: this._getMemoryPercentage()
            },
            components: {
                count: metrics.components.count,
                eventListeners: metrics.components.eventListeners
            },
            performance: {
                avgComponentInit: this._getAverageMetric('componentInits'),
                avgRender: this._getAverageMetric('renders'),
                avgStateUpdate: this._getAverageMetric('stateUpdates'),
                avgEventHandle: this._getAverageMetric('eventHandles')
            },
            leaks: {
                detectedMemoryLeaks: metrics.leaks.detectedMemoryLeaks,
                detectedEventLeaks: metrics.leaks.detectedEventLeaks
            }
        };
    }

    /**
     * Optimizes current performance
     * @returns {Promise<void>}
     */
    optimize() {
        var self = this;
        
        return new Promise(function(resolve) {
            // Clean up old metrics
            self._cleanupMetrics();
            
            // Force garbage collection
            self.forceGarbageCollection();
            
            // Optimize event listeners
            self._optimizeEventListeners();
            
            // Update metrics
            self._updateMemoryMetrics();
            
            console.log('[Performance] Optimization completed');
            resolve();
        });
    }

    /**
     * Adds warning callback
     * @param {Function} callback - Warning callback
     */
    onWarning(callback) {
        var callbacks = _private.warningCallbacks.get(this);
        callbacks.push(callback);
    }

    /**
     * Sets up performance thresholds
     * @private
     */
    _setupThresholds() {
        var config = _private.config.get(this);
        
        _private.thresholds.set(this, {
            memory: {
                warning: config.maxMemoryUsage * 0.8,
                critical: config.maxMemoryUsage
            },
            components: {
                warning: config.maxComponentCount * 0.8,
                critical: config.maxComponentCount
            },
            eventListeners: {
                warning: config.maxEventListeners * 0.8,
                critical: config.maxEventListeners
            },
            performance: config.performanceBudget
        });
    }

    /**
     * Initializes memory tracker
     * @private
     */
    _initializeMemoryTracker() {
        var config = _private.config.get(this);
        
        if (!config.enableMemoryTracking) return;
        
        var memoryTracker = {
            supported: !!(performance.memory || window.performance.memory),
            getUsage: function() {
                if (performance.memory) {
                    return {
                        used: performance.memory.usedJSHeapSize,
                        total: performance.memory.totalJSHeapSize,
                        limit: performance.memory.jsHeapSizeLimit
                    };
                }
                return { used: 0, total: 0, limit: 0 };
            }
        };
        
        _private.memoryTracker.set(this, memoryTracker);
    }

    /**
     * Starts memory monitoring
     * @private
     */
    _startMemoryMonitoring() {
        var self = this;
        var config = _private.config.get(this);
        
        var intervalId = setInterval(function() {
            self._updateMemoryMetrics();
            self._checkMemoryThresholds();
            self._detectMemoryLeaks();
        }, config.memoryCheckInterval);
        
        _private.intervalId.set(this, intervalId);
    }

    /**
     * Sets up performance observers
     * @private
     */
    _setupPerformanceObservers() {
        if (!window.PerformanceObserver) return;
        
        var self = this;
        var observers = _private.observers.get(this);
        
        try {
            // Observe long tasks
            var longTaskObserver = new PerformanceObserver(function(list) {
                var entries = list.getEntries();
                entries.forEach(function(entry) {
                    if (entry.duration > 50) { // Long task threshold
                        self._emitWarning('Long task detected: ' + entry.duration + 'ms', 'performance');
                    }
                });
            });
            
            longTaskObserver.observe({ entryTypes: ['longtask'] });
            observers.push(longTaskObserver);
            
        } catch (error) {
            console.warn('[Performance] Performance observer setup failed:', error);
        }
    }

    /**
     * Starts auto optimization
     * @private
     */
    _startAutoOptimization() {
        var self = this;

        var existingInterval = _private.autoOptimizeIntervalId.get(self);
        if (existingInterval) {
            clearInterval(existingInterval);
            _private.autoOptimizeIntervalId.set(self, null);
        }

        // Auto-optimize every 5 minutes
        var intervalId = setInterval(function() {
            if (_private.isMonitoring.get(self)) {
                self.optimize();
            }
        }, 5 * 60 * 1000);

        _private.autoOptimizeIntervalId.set(self, intervalId);
    }

    /**
     * Tracks operation performance
     * @param {string} type - Operation type
     * @param {string} name - Operation name
     * @param {Function} operation - Operation to track
     * @returns {any} Operation result
     * @private
     */
    _trackOperation(type, name, operation) {
        var startTime = performance.now();
        
        try {
            var result = operation();
            var duration = performance.now() - startTime;
            this._recordPerformanceMetric(type, name, duration);
            return result;
            
        } catch (error) {
            var duration = performance.now() - startTime;
            this._recordPerformanceMetric(type, name, duration, error);
            throw error;
        }
    }

    /**
     * Records component metric
     * @param {string} componentName - Component name
     * @param {string} type - Metric type
     * @param {number} duration - Duration in ms
     * @param {Error} [error] - Optional error
     * @private
     */
    _recordComponentMetric(componentName, type, duration, error) {
        var config = _private.config.get(this);
        var threshold = config.performanceBudget[type];
        
        if (threshold && duration > threshold) {
            this._emitWarning(
                componentName + ' ' + type + ' took ' + duration.toFixed(2) + 'ms (budget: ' + threshold + 'ms)',
                'performance'
            );
        }
        
        this._recordPerformanceMetric(type, componentName, duration, error);
    }

    /**
     * Records performance metric
     * @param {string} type - Metric type
     * @param {string} name - Operation name
     * @param {number} duration - Duration in ms
     * @param {Error} [error] - Optional error
     * @private
     */
    _recordPerformanceMetric(type, name, duration, error) {
        var metrics = _private.metrics.get(this);
        var typeKey = type + 's'; // Convert to plural for storage
        
        if (!metrics.performance[typeKey]) {
            metrics.performance[typeKey] = [];
        }
        
        metrics.performance[typeKey].push({
            name: name,
            duration: duration,
            timestamp: Date.now(),
            error: error ? error.message : null
        });
        
        // Keep only last 100 entries
        if (metrics.performance[typeKey].length > 100) {
            metrics.performance[typeKey] = metrics.performance[typeKey].slice(-100);
        }
    }

    /**
     * Updates memory metrics
     * @private
     */
    _updateMemoryMetrics() {
        var memoryTracker = _private.memoryTracker.get(this);
        var metrics = _private.metrics.get(this);
        
        if (!memoryTracker || !memoryTracker.supported) return;
        
        var usage = memoryTracker.getUsage();
        metrics.memory.current = usage.used;
        metrics.memory.peak = Math.max(metrics.memory.peak, usage.used);
        metrics.memory.lastCheck = Date.now();
    }

    /**
     * Checks memory thresholds
     * @private
     */
    _checkMemoryThresholds() {
        var metrics = _private.metrics.get(this);
        var thresholds = _private.thresholds.get(this);
        var current = metrics.memory.current;
        
        if (current > thresholds.memory.critical) {
            this._emitWarning('Critical memory usage: ' + this._formatBytes(current), 'memory');
            this.forceGarbageCollection();
        } else if (current > thresholds.memory.warning) {
            this._emitWarning('High memory usage: ' + this._formatBytes(current), 'memory');
        }
    }

    /**
     * Checks component threshold
     * @private
     */
    _checkComponentThreshold() {
        var metrics = _private.metrics.get(this);
        var thresholds = _private.thresholds.get(this);
        var count = metrics.components.count;
        
        if (count > thresholds.components.critical) {
            this._emitWarning('Critical component count: ' + count, 'components');
        } else if (count > thresholds.components.warning) {
            this._emitWarning('High component count: ' + count, 'components');
        }
    }

    /**
     * Checks event listener threshold
     * @private
     */
    _checkEventListenerThreshold() {
        var metrics = _private.metrics.get(this);
        var thresholds = _private.thresholds.get(this);
        var count = metrics.components.eventListeners;
        
        if (count > thresholds.eventListeners.critical) {
            this._emitWarning('Critical event listener count: ' + count, 'events');
        } else if (count > thresholds.eventListeners.warning) {
            this._emitWarning('High event listener count: ' + count, 'events');
        }
    }

    /**
     * Detects memory leaks
     * @private
     */
    _detectMemoryLeaks() {
        var metrics = _private.metrics.get(this);
        var now = Date.now();
        
        // Simple leak detection: growing memory over time
        if (now - metrics.leaks.lastLeakCheck > 60000) { // Check every minute
            var memoryGrowth = metrics.memory.current - (metrics.memory.lastBaseline || 0);
            
            if (memoryGrowth > 10 * 1024 * 1024) { // 10MB growth
                metrics.leaks.detectedMemoryLeaks++;
                this._emitWarning('Potential memory leak detected: +' + this._formatBytes(memoryGrowth), 'leak');
            }
            
            metrics.memory.lastBaseline = metrics.memory.current;
            metrics.leaks.lastLeakCheck = now;
        }
    }

    /**
     * Cleans up old metrics
     * @private
     */
    _cleanupMetrics() {
        var metrics = _private.metrics.get(this);
        var cutoffTime = Date.now() - (10 * 60 * 1000); // 10 minutes ago
        
        // Clean up performance metrics older than 10 minutes
        Object.keys(metrics.performance).forEach(function(key) {
            if (Array.isArray(metrics.performance[key])) {
                metrics.performance[key] = metrics.performance[key].filter(function(entry) {
                    return entry.timestamp > cutoffTime;
                });
            }
        });
    }

    /**
     * Cleans up weak references
     * @private
     */
    _cleanupWeakReferences() {
        // Force cleanup of weak references by creating and discarding objects
        var temp = [];
        for (var i = 0; i < 1000; i++) {
            temp.push({});
        }
        temp = null;
    }

    /**
     * Optimizes memory usage
     * @private
     */
    _optimizeMemoryUsage() {
        // Clear large arrays and reset to smaller sizes
        this._cleanupMetrics();
        
        // Suggest garbage collection
        if (window.requestIdleCallback) {
            window.requestIdleCallback(function() {
                // Perform cleanup during idle time
            });
        }
    }

    /**
     * Optimizes event listeners
     * @private
     */
    _optimizeEventListeners() {
        // Run cleanup tasks to remove orphaned listeners
        var cleanupTasks = _private.cleanupTasks.get(this);
        var validTasks = [];
        
        cleanupTasks.forEach(function(task) {
            try {
                if (typeof task === 'function') {
                    task();
                }
            } catch (error) {
                // Task might be already cleaned up
            }
        });
        
        _private.cleanupTasks.set(this, validTasks);
    }

    /**
     * Gets average metric value
     * @param {string} metricType - Metric type
     * @returns {number} Average value
     * @private
     */
    _getAverageMetric(metricType) {
        var metrics = _private.metrics.get(this);
        var data = metrics.performance[metricType] || [];
        
        if (data.length === 0) return 0;
        
        var sum = data.reduce(function(acc, entry) {
            return acc + entry.duration;
        }, 0);
        
        return sum / data.length;
    }

    /**
     * Gets memory usage percentage
     * @returns {number} Memory percentage
     * @private
     */
    _getMemoryPercentage() {
        var config = _private.config.get(this);
        var metrics = _private.metrics.get(this);
        
        return Math.round((metrics.memory.current / config.maxMemoryUsage) * 100);
    }

    /**
     * Formats bytes to human readable format
     * @param {number} bytes - Bytes
     * @returns {string} Formatted string
     * @private
     */
    _formatBytes(bytes) {
        if (bytes === 0) return '0 Bytes';
        
        var k = 1024;
        var sizes = ['Bytes', 'KB', 'MB', 'GB'];
        var i = Math.floor(Math.log(bytes) / Math.log(k));
        
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    /**
     * Emits warning
     * @param {string} message - Warning message
     * @param {string} type - Warning type
     * @private
     */
    _emitWarning(message, type) {
        var config = _private.config.get(this);
        
        if (!config.enableWarnings) return;
        
        console.warn('[Performance:' + type + '] ' + message);
        
        var callbacks = _private.warningCallbacks.get(this);
        callbacks.forEach(function(callback) {
            try {
                callback(message, type);
            } catch (error) {
                console.error('[Performance] Warning callback failed:', error);
            }
        });
    }
}

// Export performance monitor
export { PerformanceMonitor };
export default PerformanceMonitor;

/**
 * @fileoverview Plugin Interface - Base Plugin Contract and State Management
 * @description Defines the core plugin interface, state machine, and health monitoring.
 *
 * This module provides the foundation for all plugins in the system:
 * - PluginState enum for lifecycle state tracking
 * - PluginHealth class for health monitoring
 * - BasePlugin abstract class with lifecycle methods
 *
 * @module core/plugin-interface
 * @author R7 Team
 * @version 1.0.0
 */

(function() {
'use strict';

/**
 * PluginState - Enum for plugin lifecycle states
 *
 * @enum {string}
 * @readonly
 */
const PluginState = Object.freeze({
    /** Plugin is not yet activated */
    INACTIVE: 'INACTIVE',
    /** Plugin is currently activating */
    ACTIVATING: 'ACTIVATING',
    /** Plugin is active and running */
    ACTIVE: 'ACTIVE',
    /** Plugin is suspended (hot-reload) */
    SUSPENDED: 'SUSPENDED',
    /** Plugin is currently deactivating */
    DEACTIVATING: 'DEACTIVATING',
    /** Plugin encountered an error */
    ERROR: 'ERROR'
});

/**
 * PluginHealth - Health status information for a plugin
 *
 * @class
 */
class PluginHealth {
    /**
     * @param {string} status - Health status: 'healthy', 'degraded', or 'unhealthy'
     * @param {Object} metrics - Health metrics (operation counts, error rates, etc.)
     * @param {string[]} issues - Array of issues detected
     */
    constructor(status = 'healthy', metrics = {}, issues = []) {
        this.status = status;
        this.metrics = metrics;
        this.issues = issues;
        this.timestamp = Date.now();
    }

    /**
     * Check if plugin is healthy
     * @returns {boolean} True if status is 'healthy'
     */
    isHealthy() {
        return this.status === 'healthy';
    }

    /**
     * Check if plugin is degraded
     * @returns {boolean} True if status is 'degraded'
     */
    isDegraded() {
        return this.status === 'degraded';
    }

    /**
     * Check if plugin is unhealthy
     * @returns {boolean} True if status is 'unhealthy'
     */
    isUnhealthy() {
        return this.status === 'unhealthy';
    }
}

/**
 * BasePlugin - Abstract base class for all plugins
 *
 * Provides lifecycle management, state tracking, and health monitoring.
 * All plugins must extend this class.
 *
 * @abstract
 * @class
 * @example
 * class MyPlugin extends BasePlugin {
 *   async activate(context) {
 *     await super.activate(context);
 *     // Plugin initialization
 *   }
 *
 *   async deactivate() {
 *     // Cleanup
 *     await super.deactivate();
 *   }
 * }
 */
class BasePlugin {
    /**
     * @protected
     * @type {string}
     * @description Current plugin state
     */
    _state = PluginState.INACTIVE;

    /**
     * @protected
     * @type {PluginContext|null}
     * @description Plugin context with service access
     */
    _context = null;

    /**
     * @protected
     * @type {Object}
     * @description Plugin manifest metadata
     */
    _manifest = null;

    /**
     * @protected
     * @type {number}
     * @description Timestamp when plugin was activated
     */
    _activatedAt = 0;

    /**
     * @protected
     * @type {Error|null}
     * @description Last error that occurred
     */
    _lastError = null;

    /**
     * @param {Object} manifest - Plugin manifest
     */
    constructor(manifest = {}) {
        this._manifest = manifest;
    }

    /**
     * Activate plugin with dependency injection
     *
     * @async
     * @param {PluginContext} context - Plugin context with service access
     * @returns {Promise<void>}
     * @throws {Error} If activation fails
     */
    async activate(context) {
        this._setState(PluginState.ACTIVATING);
        this._context = context;
        this._activatedAt = Date.now();
        this._setState(PluginState.ACTIVE);
    }

    /**
     * Deactivate plugin and cleanup resources
     *
     * @async
     * @returns {Promise<void>}
     */
    async deactivate() {
        this._setState(PluginState.DEACTIVATING);
        this._context = null;
        this._setState(PluginState.INACTIVE);
    }

    /**
     * Suspend plugin (for hot-reload)
     *
     * @async
     * @returns {Promise<void>}
     */
    async suspend() {
        this._setState(PluginState.SUSPENDED);
    }

    /**
     * Reactivate plugin after suspension
     *
     * @async
     * @param {PluginContext} context - Plugin context
     * @returns {Promise<void>}
     */
    async reactivate(context) {
        this._context = context;
        this._setState(PluginState.ACTIVE);
    }

    /**
     * Dispose plugin (final cleanup)
     *
     * @async
     * @returns {Promise<void>}
     */
    async dispose() {
        await this.deactivate();
    }

    /**
     * Check plugin health
     *
     * @returns {PluginHealth} Current health status
     */
    checkHealth() {
        const uptime = this._activatedAt > 0 ? Date.now() - this._activatedAt : 0;
        const metrics = {
            state: this._state,
            uptime: uptime,
            hasContext: !!this._context
        };

        let status = 'healthy';
        const issues = [];

        if (this._state === PluginState.ERROR) {
            status = 'unhealthy';
            issues.push('Plugin is in ERROR state');
            if (this._lastError) {
                issues.push(`Last error: ${this._lastError.message}`);
            }
        } else if (this._state !== PluginState.ACTIVE) {
            status = 'degraded';
            issues.push(`Plugin is in ${this._state} state`);
        }

        if (!this._context && this._state === PluginState.ACTIVE) {
            status = 'degraded';
            issues.push('Active plugin has no context');
        }

        return new PluginHealth(status, metrics, issues);
    }

    /**
     * Compose plugin health information with additional operational metrics.
     *
     * @protected
     * @param {PluginHealth} baseHealth - Health information returned by super.checkHealth()
     * @param {Object} options - Additional metrics to merge into the health report
     * @param {Object|null} options.manager - Service instance to validate
     * @param {string} options.managerName - Human-readable name of the service instance
     * @param {string} options.readinessMetricKey - Metric key indicating service readiness
     * @param {number} options.operationCount - Total operations performed
     * @param {number} options.errorCount - Number of failed operations
     * @param {number} [options.errorRateThreshold=5] - Percentage threshold to mark degraded status
     * @returns {PluginHealth} Combined health report
     */
    _composeServiceHealth(baseHealth, options) {
        const {
            manager,
            managerName,
            readinessMetricKey,
            operationCount,
            errorCount,
            errorRateThreshold = 5,
            operationMetricKey = 'operationCount',
            errorMetricKey = 'errorCount',
            errorRateMetricKey = 'errorRate',
            extraMetrics = {}
        } = options;

        const baseStatus = baseHealth?.status || 'healthy';
        const baseMetrics = { ...(baseHealth?.metrics || {}) };
        const baseIssues = Array.isArray(baseHealth?.issues) ? [...baseHealth.issues] : [];

        const hasManager = !!manager;
        const operations = typeof operationCount === 'number' ? operationCount : 0;
        const errors = typeof errorCount === 'number' ? errorCount : 0;
        const rate = operations > 0 ? (errors / operations) * 100 : 0;

        const metrics = {
            ...baseMetrics,
            [operationMetricKey]: operations,
            [errorMetricKey]: errors,
            [errorRateMetricKey]: rate.toFixed(2) + '%',
            ...extraMetrics
        };

        if (readinessMetricKey) {
            metrics[readinessMetricKey] = hasManager;
        }

        let status = baseStatus;
        const issues = [...baseIssues];

        if (!hasManager) {
            status = 'unhealthy';
            if (managerName) {
                issues.push(`${managerName} instance is null`);
            } else {
                issues.push('Required service instance is null');
            }
        }

        if (rate > errorRateThreshold && status !== 'unhealthy') {
            status = 'degraded';
            issues.push(`High error rate: ${rate.toFixed(1)}%`);
        } else if (rate > errorRateThreshold) {
            issues.push(`High error rate: ${rate.toFixed(1)}%`);
        }

        return new PluginHealth(status, metrics, issues);
    }

    /**
     * Get plugin state
     *
     * @returns {string} Current state
     */
    getState() {
        return this._state;
    }

    /**
     * Get plugin manifest
     *
     * @returns {Object} Plugin manifest
     */
    getManifest() {
        return this._manifest;
    }

    /**
     * Get plugin ID from manifest
     *
     * @returns {string|null} Plugin ID
     */
    getId() {
        return this._manifest?.id || null;
    }

    /**
     * Set plugin state
     *
     * @protected
     * @param {string} newState - New state
     */
    _setState(newState) {
        const oldState = this._state;
        this._state = newState;

        window.LogService?.logDebug('BasePlugin', `[${this.getId()}] State transition: ${oldState} → ${newState}`);
    }

    /**
     * Set error state
     *
     * @protected
     * @param {Error} error - Error that occurred
     */
    _setError(error) {
        this._lastError = error;
        this._setState(PluginState.ERROR);
        window.LogService?.logError('BasePlugin', `[${this.getId()}] Plugin error`, error);
    }
}

// =============================================================================
// MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
    window.PluginState = PluginState;
    window.PluginHealth = PluginHealth;
    window.BasePlugin = BasePlugin;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { PluginState, PluginHealth, BasePlugin };
}

})();

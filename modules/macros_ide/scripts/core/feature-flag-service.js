/**
 * ADR References:
 * - ADR-038-macro-tab-snapshot-guard
 * - ADR-048-explorer-scroll-infrastructure
 * - ADR-056-debug-plugins-architecture
 *
 * @fileoverview Lightweight feature flag service for staged rollouts
 * @description Enables gradual feature rollout with instant rollback capability.
 * Supports percentage-based rollout, environment overrides, and consistent user bucketing.
 *
 * @example
 * const service = new FeatureFlagService();
 * service.registerFlag({
 *   name: 'TASK_103_TAB_FIX_ENABLED',
 *   description: 'Enable Phase 1 tab focus fix',
 *   type: 'boolean',
 *   defaultValue: false,
 *   rolloutPercentage: 0, // Start at 0%
 *   environments: {
 *     development: true,
 *     staging: true,
 *     production: false
 *   }
 * });
 *
 * if (service.isEnabled('TASK_103_TAB_FIX_ENABLED')) {
 *   // New behavior
 * } else {
 *   // Old behavior
 * }
 */
(function () {
  class FeatureFlagService {
    #flags = new Map()
    #storage = null
    #userId = null
    #environment = 'production'
    #config = {
      storageKey: 'onlyoffice_feature_flags',
      userIdKey: 'onlyoffice_user_id',
      hashSeed: 'onlyoffice_flags_v1'
    }

    constructor (options = {}) {
      this.#storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null)
      this.#environment = options.environment || this.#detectEnvironment()
      this.#userId = this.#getUserId()

      window.debug?.info?.('FeatureFlagService', 'Initializing', {
        environment: this.#environment,
        userId: this.#userId,
        hasStorage: !!this.#storage
      })
    }

    /**
     * Detect current environment
     * @private
     * @returns {string} Environment name (development, staging, production)
     */
    #detectEnvironment () {
      // Check for development indicators
      if (typeof window !== 'undefined') {
        const hostname = window.location?.hostname || ''
        if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.startsWith('192.168.')) {
          return 'development'
        }
        if (hostname.includes('staging') || hostname.includes('test')) {
          return 'staging'
        }
      }
      return 'production'
    }

    /**
     * Get or generate consistent user ID for rollout bucketing
     * @private
     * @returns {string} User ID
     */
    #getUserId () {
      // Try to get existing user ID from storage
      if (this.#storage) {
        try {
          let userId = this.#storage.getItem(this.#config.userIdKey)
          if (userId) return userId

          // Generate new user ID
          userId = this.#generateUserId()
          this.#storage.setItem(this.#config.userIdKey, userId)
          return userId
        } catch (error) {
          window.debug?.warn?.('FeatureFlagService', 'Failed to access storage for user ID', { error: error?.message })
        }
      }

      // Fallback: generate ephemeral user ID (won't be consistent across sessions)
      return this.#generateUserId()
    }

    /**
     * Generate random user ID
     * @private
     * @returns {string} Random user ID
     */
    #generateUserId () {
      return 'user_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)
    }

    /**
     * Simple hash function for consistent bucketing
     * @private
     * @param {string} str - String to hash
     * @returns {number} Hash value (0-99)
     */
    #hashString (str) {
      let hash = 0
      for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i)
        hash = ((hash << 5) - hash) + char
        hash = hash & hash // Convert to 32-bit integer
      }
      return Math.abs(hash) % 100 // Return 0-99
    }

    /**
     * Check if user is in rollout percentage
     * @private
     * @param {string} flagName - Feature flag name
     * @param {number} percentage - Rollout percentage (0-100)
     * @returns {boolean} True if user is in rollout
     */
    #isUserInRollout (flagName, percentage) {
      if (percentage <= 0) return false
      if (percentage >= 100) return true

      // Consistent bucketing: hash(userId + flagName)
      const bucket = this.#hashString(`${this.#userId}_${flagName}`)
      return bucket < percentage
    }

    /**
     * Register a feature flag
     * @param {Object} config - Flag configuration
     * @param {string} config.name - Flag name (unique identifier)
     * @param {string} config.description - Flag description
     * @param {string} config.type - Flag type (boolean, number, string)
     * @param {*} config.defaultValue - Default value when flag not enabled
     * @param {number} config.rolloutPercentage - Percentage of users to enable (0-100)
     * @param {Object} config.environments - Environment-specific overrides
     * @param {Object} config.metadata - Additional metadata (task, owner, dates)
     * @returns {void}
     */
    registerFlag (config) {
      if (!config || !config.name) {
        throw new Error('[FeatureFlagService] Flag name is required')
      }

      const {
        name,
        description = '',
        type = 'boolean',
        defaultValue = false,
        rolloutPercentage = 0,
        environments = {},
        metadata = {}
      } = config

      // Check environment override
      let enabled = false
      if (environments[this.#environment] === true) {
        enabled = true
      } else if (environments[this.#environment] === false) {
        enabled = false
      } else {
        // Use rollout percentage
        enabled = this.#isUserInRollout(name, rolloutPercentage)
      }

      // Check for remote override (from localStorage)
      const remoteOverride = this.#getRemoteOverride(name)
      if (remoteOverride !== null) {
        enabled = remoteOverride.enabled
      }

      this.#flags.set(name, {
        name,
        description,
        type,
        defaultValue,
        rolloutPercentage,
        environments,
        metadata,
        enabled,
        registeredAt: new Date().toISOString()
      })

      window.debug?.debug?.('FeatureFlagService', 'Flag registered', {
        name,
        enabled,
        rolloutPercentage,
        environment: this.#environment
      })
    }

    isRegistered (name) {
      return this.#flags.has(name)
    }

    /**
     * Get remote override for flag (from storage)
     * @private
     * @param {string} flagName - Flag name
     * @returns {Object|null} Override object or null
     */
    #getRemoteOverride (flagName) {
      if (!this.#storage) return null

      try {
        const storedFlags = this.#storage.getItem(this.#config.storageKey)
        if (!storedFlags) return null

        const flagsData = JSON.parse(storedFlags)
        return flagsData[flagName] || null
      } catch (error) {
        window.debug?.warn?.('FeatureFlagService', 'Failed to read remote override', {
          flagName,
          error: error?.message
        })
        return null
      }
    }

    /**
     * Set remote override for flag
     * @private
     * @param {string} flagName - Flag name
     * @param {Object} override - Override data
     * @returns {void}
     */
    #setRemoteOverride (flagName, override) {
      if (!this.#storage) {
        window.debug?.warn?.('FeatureFlagService', 'Cannot set remote override: no storage available')
        return
      }

      try {
        const storedFlags = this.#storage.getItem(this.#config.storageKey) || '{}'
        const flagsData = JSON.parse(storedFlags)
        flagsData[flagName] = override
        this.#storage.setItem(this.#config.storageKey, JSON.stringify(flagsData))
      } catch (error) {
        window.debug?.warn?.('FeatureFlagService', 'Failed to set remote override', {
          flagName,
          error: error?.message
        })
      }
    }

    /**
     * Check if feature flag is enabled for current user
     * @param {string} name - Flag name
     * @returns {boolean} True if flag is enabled
     */
    isEnabled (name) {
      const flag = this.#flags.get(name)
      if (!flag) {
        window.debug?.debug?.('FeatureFlagService', 'Flag not registered', { name })
        return false
      }

      return flag.enabled === true
    }

    /**
     * Get feature flag value
     * @param {string} name - Flag name
     * @param {*} defaultValue - Default value if flag not found
     * @returns {*} Flag value or defaultValue
     */
    getValue (name, defaultValue = null) {
      const flag = this.#flags.get(name)
      if (!flag) return defaultValue

      return flag.enabled ? flag.value || flag.defaultValue : flag.defaultValue
    }

    /**
     * Set rollout percentage for a flag (remote control)
     * @param {string} name - Flag name
     * @param {number} percentage - Rollout percentage (0-100)
     * @returns {boolean} True if successfully updated
     */
    setRolloutPercentage (name, percentage) {
      const flag = this.#flags.get(name)
      if (!flag) {
        window.debug?.warn?.('FeatureFlagService', 'Cannot set rollout for unregistered flag', { name })
        return false
      }

      if (typeof percentage !== 'number' || percentage < 0 || percentage > 100) {
        window.debug?.warn?.('FeatureFlagService', 'Invalid rollout percentage', { name, percentage })
        return false
      }

      // Update flag configuration
      flag.rolloutPercentage = percentage

      // Recalculate enabled status (unless environment override active)
      if (flag.environments[this.#environment] === undefined) {
        const wasEnabled = flag.enabled
        flag.enabled = this.#isUserInRollout(name, percentage)

        // Store remote override
        this.#setRemoteOverride(name, {
          enabled: flag.enabled,
          rolloutPercentage: percentage,
          updatedAt: new Date().toISOString()
        })

        window.debug?.info?.('FeatureFlagService', 'Rollout percentage updated', {
          name,
          percentage,
          wasEnabled,
          nowEnabled: flag.enabled
        })

        // Log telemetry
        if (window.telemetry) {
          window.telemetry.increment('featureFlag.rolloutChanged', {
            flag: name,
            percentage,
            enabled: flag.enabled
          })
        }
      } else {
        window.debug?.debug?.('FeatureFlagService', 'Rollout update skipped (environment override active)', {
          name,
          environment: this.#environment
        })
      }

      return true
    }

    /**
     * Force enable/disable a flag (for testing/debugging)
     * @param {string} name - Flag name
     * @param {boolean} enabled - Enable or disable
     * @returns {boolean} True if successfully updated
     */
    setEnabled (name, enabled) {
      const flag = this.#flags.get(name)
      if (!flag) {
        window.debug?.warn?.('FeatureFlagService', 'Cannot set enabled for unregistered flag', { name })
        return false
      }

      const wasEnabled = flag.enabled
      flag.enabled = !!enabled

      // Store remote override
      this.#setRemoteOverride(name, {
        enabled: flag.enabled,
        forcedAt: new Date().toISOString()
      })

      window.debug?.info?.('FeatureFlagService', 'Flag force-updated', {
        name,
        wasEnabled,
        nowEnabled: flag.enabled
      })

      // Notify interested listeners (Debug plugins listen on __MacrosEventBus)
      try {
        const bus = (typeof window !== 'undefined' && (window.__MacrosEventBus || window.__OnlyOfficeSharedEventBus || window.eventBus)) || null
        if (bus && typeof bus.publish === 'function') {
          bus.publish('feature-flag:changed', { pluginId: name, enabled: flag.enabled, wasEnabled })
        }
      } catch (_) {}

      return true
    }

    /**
     * Get all registered flags
     * @returns {Array} Array of flag configurations
     */
    getAllFlags () {
      return Array.from(this.#flags.values()).map(flag => ({
        name: flag.name,
        description: flag.description,
        type: flag.type,
        enabled: flag.enabled,
        rolloutPercentage: flag.rolloutPercentage,
        environment: this.#environment,
        metadata: flag.metadata
      }))
    }

    /**
     * Get flag statistics
     * @returns {Object} Statistics object
     */
    getStats () {
      const flags = Array.from(this.#flags.values())
      return {
        totalFlags: flags.length,
        enabledFlags: flags.filter(f => f.enabled).length,
        disabledFlags: flags.filter(f => !f.enabled).length,
        environment: this.#environment,
        userId: this.#userId
      }
    }

    /**
     * Clear all remote overrides
     * @returns {void}
     */
    clearRemoteOverrides () {
      if (!this.#storage) return

      try {
        this.#storage.removeItem(this.#config.storageKey)
        window.debug?.info?.('FeatureFlagService', 'Remote overrides cleared')
      } catch (error) {
        window.debug?.warn?.('FeatureFlagService', 'Failed to clear remote overrides', {
          error: error?.message
        })
      }
    }
  }

  // Export to window
  if (typeof window !== 'undefined') {
    window.FeatureFlagService = FeatureFlagService
    if (!window.featureFlagService || !(window.featureFlagService instanceof FeatureFlagService)) {
      try {
        window.featureFlagService = new FeatureFlagService()
      } catch (error) {
        window.debug?.warn?.('FeatureFlagService', 'Auto-initialization failed', { message: error?.message })
      }
    }
  }

  // Export for module systems
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FeatureFlagService
  }
})()

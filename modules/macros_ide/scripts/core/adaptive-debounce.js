/**
 * @fileoverview Adaptive debounce utility for Monaco analysis coordination
 * @description Dynamically adjusts debounce windows based on document size,
 * error frequency, and execution duration. Supports multiple concurrent jobs
 * keyed by identifier so each Monaco model can be managed independently.
 *
 * Design notes (TASK-129 Phase 0):
 * - No external dependencies, compatible with browser and Jest environments
 * - Two-space indentation, StandardJS style (no semicolons)
 * - Graceful disposal clears pending timers to avoid orphaned callbacks
 */

const DEFAULTS = {
  defaultDelay: 160,
  minDelay: 80,
  maxDelay: 420,
  largeDocumentThreshold: 12000,
  veryLargeDocumentThreshold: 48000,
  errorPenalty: 90,
  durationPenaltyRatio: 0.25
}

/**
 * Heuristic debounce controller used by the analysis coordinator
 */
class AdaptiveDebounce {
  /**
   * @param {Object} [options]
   * @param {number} [options.defaultDelay=160]
   * @param {number} [options.minDelay=80]
   * @param {number} [options.maxDelay=420]
   * @param {number} [options.largeDocumentThreshold=12000]
   * @param {number} [options.veryLargeDocumentThreshold=48000]
   * @param {number} [options.errorPenalty=90]
   * @param {number} [options.durationPenaltyRatio=0.25]
   */
  constructor (options = {}) {
    this._config = { ...DEFAULTS, ...options }
    this._timers = new Map()
  }

  /**
   * Computes an adaptive delay based on document metrics
   * @param {Object} metrics
   * @param {number} [metrics.contentLength=0] Current document character count
   * @param {number} [metrics.changeSize=0] Approximate change delta since last run
   * @param {number} [metrics.lastDuration=0] Duration (ms) of previous analysis
   * @param {number} [metrics.errorCount=0] Consecutive errors observed
   * @returns {number} Delay in milliseconds
   */
  computeDelay (metrics = {}) {
    const {
      contentLength = 0,
      changeSize = 0,
      lastDuration = 0,
      errorCount = 0
    } = metrics

    let delay = this._config.defaultDelay

    if (contentLength > this._config.largeDocumentThreshold) {
      delay += 60
    }

    if (contentLength > this._config.veryLargeDocumentThreshold) {
      delay += 110
    }

    if (changeSize > (contentLength * 0.1)) {
      delay += 40
    }

    if (lastDuration > 0) {
      delay += Math.min(
        lastDuration * this._config.durationPenaltyRatio,
        this._config.maxDelay / 2
      )
    }

    if (errorCount > 0) {
      delay += this._config.errorPenalty * Math.min(errorCount, 5)
    }

    delay = Math.max(this._config.minDelay, Math.min(delay, this._config.maxDelay))

    return Math.round(delay)
  }

  /**
   * Schedules work with adaptive delay. Any existing work for the key is cancelled.
   * @template T
   * @param {string} key Distinct identifier (e.g. Monaco model URI)
   * @param {Function} workFn Function invoked after debounce window
   * @param {Object} [metrics] Metrics forwarded to computeDelay()
   * @returns {Promise<T>} Resolves with work result
   */
  schedule (key, workFn, metrics) {
    if (!key) {
      throw new Error('[AdaptiveDebounce] schedule requires a key')
    }
    if (typeof workFn !== 'function') {
      throw new Error('[AdaptiveDebounce] schedule requires a function')
    }

    this.cancel(key)

    const delay = this.computeDelay(metrics)

    return new Promise((resolve, reject) => {
      const record = {
        timerId: null,
        reject
      }

      record.timerId = setTimeout(async () => {
        this._timers.delete(key)
        try {
          const result = await workFn()
          resolve(result)
        } catch (error) {
          reject(error)
        }
      }, delay)

      this._timers.set(key, record)
    })
  }

  /**
   * Cancels pending work for the specified key
   * @param {string} key
   */
  cancel (key) {
    if (!key) return

    const record = this._timers.get(key)
    if (record) {
      clearTimeout(record.timerId)
      try {
        record.reject?.(new Error('[AdaptiveDebounce] cancelled'))
      } catch (_) {}
      this._timers.delete(key)
    }
  }

  /**
   * Cancels all pending work and releases timers
   */
  dispose () {
    for (const record of this._timers.values()) {
      clearTimeout(record.timerId)
      try {
        record.reject?.(new Error('[AdaptiveDebounce] disposed'))
      } catch (_) {}
    }
    this._timers.clear()
  }
}

if (typeof window !== 'undefined') {
  window.AdaptiveDebounce = AdaptiveDebounce
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    AdaptiveDebounce
  }
}

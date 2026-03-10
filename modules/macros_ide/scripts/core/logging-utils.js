(function (root) {
  function toFiniteNumber (value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const parsed = parseInt(value, 10)
      if (Number.isFinite(parsed)) return parsed
    }
    if (value != null) {
      const casted = Number(value)
      if (Number.isFinite(casted)) return casted
    }
    return NaN
  }

  function sanitizeRateLimitConfig (rateLimit) {
    if (!rateLimit || typeof rateLimit !== 'object') return null
    const interval = toFiniteNumber(rateLimit.intervalMs)
    const limit = toFiniteNumber(rateLimit.limit)
    if (!Number.isFinite(interval) || !Number.isFinite(limit)) return null
    return {
      intervalMs: Math.max(100, interval),
      limit: Math.max(1, limit),
      strategy: typeof rateLimit.strategy === 'string' ? rateLimit.strategy : 'summarize'
    }
  }

  const api = {
    sanitizeRateLimitConfig
  }

  if (root) {
    root.LoggingUtils = root.LoggingUtils || {}
    if (!root.LoggingUtils.sanitizeRateLimitConfig) {
      root.LoggingUtils.sanitizeRateLimitConfig = sanitizeRateLimitConfig
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null))

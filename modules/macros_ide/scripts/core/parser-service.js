/**
 * ParserService — wraps AST access and exposes parse path for UI/telemetry
 * Source of truth for Debug Insights parsing.
 */
;(function (root) {
  const hasRequire = typeof module !== 'undefined' && module.exports && typeof require === 'function'
  const astAccessor = hasRequire ? require('./ast-accessor.js') : (root ? root.astAccessor : null)

  if (!astAccessor) {
    // Soft failure, consumers can still fallback to legacy
    try { console.warn('[ParserService] ast-accessor unavailable; parse() will no-op') } catch (_) {}
  }

  function parse (source, options = {}) {
    if (!astAccessor || typeof astAccessor.parseApiCalls !== 'function') {
      return { analysis: { apiCalls: [], variableMap: {}, diagnostics: [] }, path: 'none' }
    }
    const before = typeof root !== 'undefined' ? (root.__PARSE_API_CALLS_LAST_PATH || null) : null
    const result = astAccessor.parseApiCalls(source, options)
    const path = typeof root !== 'undefined' ? (root.__PARSE_API_CALLS_LAST_PATH || before || 'unknown') : 'unknown'
    return { analysis: result, path }
  }

  const ParserService = Object.freeze({ parse })

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ParserService
  }
  if (typeof root !== 'undefined') {
    root.ParserService = ParserService
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))


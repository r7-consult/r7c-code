/**
 * @fileoverview Shared access layer for OnlyOffice AST parsing utilities
 * @description Hides environment differences (browser vs Jest) and provides
 * graceful fallbacks when the dependency graph parser is unavailable.
 */

const DEFAULT_RESULT = Object.freeze({
  apiCalls: [],
  variableMap: {},
  diagnostics: []
})

const PARSER_CACHE = new WeakMap()
let PARSER_CACHE_SIZE = 0

/**
 * Attempts to resolve OnlyOffice dependency parser from global scope
 * @returns {Function|null}
 */
function resolveGlobalParser () {
  if (typeof window !== 'undefined' && window.OnlyOfficeDependencyViz) {
    const parser = window.OnlyOfficeDependencyViz?.parseApiCalls
    if (typeof parser === 'function') return parser
  }

  if (typeof globalThis !== 'undefined' && globalThis.OnlyOfficeDependencyViz) {
    const parser = globalThis.OnlyOfficeDependencyViz?.parseApiCalls
    if (typeof parser === 'function') return parser
  }

  return null
}

/**
 * Parses source code using the OnlyOffice dependency graph parser
 * @param {string} source Source code to analyse
 * @param {Object} [options]
 * @param {Object} [options.model] Monaco model reference for caching
 * @param {string} [options.modelUri] Fallback key when model not available
 * @param {boolean} [options.force=false] When true bypasses cache
 * @returns {{apiCalls: Array, variableMap: Object, diagnostics: Array}}
 */
function parseApiCalls (source, options = {}) {
  if (typeof source !== 'string') {
    throw new TypeError('[ast-accessor] source must be a string')
  }

  // Skip known non-JS buffers (e.g., imported VBA) to avoid parser errors in logs
  // Detect typical VBA headers quickly
  if (/^\s*Attribute\s+VB_/mi.test(source)) {
    if (typeof window !== 'undefined') window.__PARSE_API_CALLS_LAST_PATH = 'skip:vba'
    return DEFAULT_RESULT
  }

  const VERBOSE = !!(typeof window !== 'undefined' && (window.__DEBUG_INSIGHTS_VERBOSE || (typeof localStorage !== 'undefined' && localStorage.getItem('debug_insights_verbose') === 'true')))
  const parser = resolveGlobalParser()
  if (!parser) {
    // Fallback: lightweight regex-based extractor for OnlyOffice API calls
    try {
      // Match patterns like Api.GetActiveSheet, ApiRange.SetValue, ApiWorksheet.GetRange, etc.
      // Also handle identifiers like ApiWhatever.SomeCall
      const apiPattern = /\b(Api[A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*)\s*\(/g
      const calls = new Set()
      let m
      while ((m = apiPattern.exec(source)) !== null) {
        const call = m[1]
        if (call) calls.add(call)
      }
      if (typeof window !== 'undefined') window.__PARSE_API_CALLS_LAST_PATH = 'fallback'
      if (VERBOSE) console.log('[ast-accessor] Fallback parser used', { length: source.length, apiCalls: calls.size })
      return {
        apiCalls: Array.from(calls),
        variableMap: {},
        diagnostics: []
      }
    } catch (_) {
      if (VERBOSE) console.warn('[ast-accessor] Fallback parser failed')
      return DEFAULT_RESULT
    }
  }

  if (typeof window !== 'undefined') window.__PARSE_API_CALLS_LAST_PATH = 'viz'
  if (VERBOSE) console.log('[ast-accessor] Using OnlyOfficeDependencyViz parser', { length: source.length })
  const { model = null, modelUri = null, force = false } = options
  const cacheKey = model || modelUri

  if (!force && cacheKey && PARSER_CACHE.has(cacheKey)) {
    const cached = PARSER_CACHE.get(cacheKey)
    if (cached?.hash === source) {
      return cached.result
    }
  }

  try {
    const result = parser(source) || DEFAULT_RESULT
    if (VERBOSE) console.log('[ast-accessor] Parser result', { apiCalls: Array.isArray(result.apiCalls) ? result.apiCalls.length : 0, modelUri })
    const toName = (item) => {
      if (!item) return null
      if (typeof item === 'string') return item
      if (typeof item === 'object') {
        // Prefer fully-qualified names when available
        return item.fullName || item.qualifiedName || item.name || (item.namespace && item.method ? `${item.namespace}.${item.method}` : null) || null
      }
      return null
    }
    const callsRaw = Array.isArray(result.apiCalls) ? result.apiCalls : []
    const calls = callsRaw.map(toName).filter(Boolean)
    const normalized = {
      apiCalls: calls,
      variableMap: typeof result.variableMap === 'object' && result.variableMap !== null
        ? result.variableMap
        : {},
      diagnostics: Array.isArray(result.diagnostics) ? result.diagnostics : []
    }

    if (cacheKey) {
      const alreadyCached = PARSER_CACHE.has(cacheKey)
      PARSER_CACHE.set(cacheKey, {
        hash: source,
        result: normalized
      })
      if (!alreadyCached) {
        PARSER_CACHE_SIZE += 1
      }
    }

    return normalized
  } catch (error) {
    window.debug?.error?.('ast-accessor', 'parseApiCalls failed', { message: error?.message })
    if (cacheKey) {
      PARSER_CACHE.delete(cacheKey)
    }
    return DEFAULT_RESULT
  }
}

/**
 * Clears cached entries for a given model or URI
 * @param {Object|string} cacheKey
 */
function clearCache (cacheKey) {
  if (!cacheKey) return
  if (PARSER_CACHE.has(cacheKey)) {
    PARSER_CACHE.delete(cacheKey)
    if (PARSER_CACHE_SIZE > 0) PARSER_CACHE_SIZE -= 1
  }
}

/**
 * Clears the entire parser cache
 */
function resetCache () {
  PARSER_CACHE.clear()
  PARSER_CACHE_SIZE = 0
}

function getCacheSize () {
  return PARSER_CACHE_SIZE
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseApiCalls,
    clearCache,
    resetCache,
    resolveGlobalParser,
    getCacheSize
  }
}

if (typeof window !== 'undefined') {
  window.astAccessor = Object.freeze({
    parseApiCalls,
    clearCache,
    resetCache,
    resolveGlobalParser,
    getCacheSize
  })
}

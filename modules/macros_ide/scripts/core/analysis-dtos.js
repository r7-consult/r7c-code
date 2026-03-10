/**
 * @fileoverview Data transfer helpers for analysis coordinator payloads
 * @description Ensures consistent payload structures across plugins and tests.
 */

/**
 * Creates an immutable payload describing analysis results
 * @param {Object} params
 * @param {string} params.modelUri Monaco model identifier
 * @param {string} [params.code] Source code for consumers that need it
 * @param {string} params.documentId Stable document id (when available)
 * @param {number} params.generatedAt Timestamp in ms
 * @param {Object} params.analysis Raw parser output
 * @param {number} params.durationMs Analysis duration
 * @param {Object} [params.metadata] Additional metadata (active tab, editor kind)
 * @returns {Readonly<Object>}
 */
function createAnalysisPayload (params) {
  const {
    modelUri = 'unknown',
    code = '',
    documentId = null,
    generatedAt = Date.now(),
    analysis = {},
    durationMs = 0,
    metadata = {}
  } = params || {}

  const payload = {
    type: 'analysis:complete',
    modelUri,
    code: typeof code === 'string' ? code : (code == null ? '' : String(code)),
    documentId,
    generatedAt,
    durationMs,
    analysis: {
      apiCalls: Array.isArray(analysis.apiCalls) ? analysis.apiCalls : [],
      variableMap: typeof analysis.variableMap === 'object' && analysis.variableMap !== null
        ? analysis.variableMap
        : {},
      diagnostics: Array.isArray(analysis.diagnostics) ? analysis.diagnostics : []
    },
    metadata: { ...metadata }
  }

  return Object.freeze(payload)
}

/**
 * Creates payload representing coordinator failure propagated to plugins
 * @param {Error} error
 * @param {Object} context
 * @returns {Readonly<Object>}
 */
function createAnalysisError (error, context = {}) {
  const payload = {
    type: 'analysis:error',
    message: error?.message || 'Unknown analysis error',
    stack: typeof error?.stack === 'string' ? error.stack : null,
    context: { ...context },
    occurredAt: Date.now()
  }

  return Object.freeze(payload)
}

/**
 * Normalizes plugin registration descriptor ensuring defaults
 * @param {Object} descriptor
 * @returns {Readonly<Object>}
 */
function normalizePluginDescriptor (descriptor = {}) {
  const {
    name,
    version = '0.0.1',
    onAnalysis,
    onError,
    dispose
  } = descriptor

  if (!name) {
    throw new Error('[analysis-dtos] Plugin descriptor requires a name')
  }

  if (typeof onAnalysis !== 'function') {
    throw new Error(`[analysis-dtos] Plugin "${name}" must provide onAnalysis handler`)
  }

  return Object.freeze({
    name,
    version,
    onAnalysis,
    onError: typeof onError === 'function' ? onError : null,
    dispose: typeof dispose === 'function' ? dispose : null
  })
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    createAnalysisPayload,
    createAnalysisError,
    normalizePluginDescriptor
  }
}

if (typeof window !== 'undefined') {
  window.AnalysisDTOs = Object.freeze({
    createAnalysisPayload,
    createAnalysisError,
    normalizePluginDescriptor
  })
}

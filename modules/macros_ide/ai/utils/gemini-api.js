(function () {
  /**
   * Gemini Models API helper
   *
   * Reference (public docs): Google AI Studio / Gemini REST API
   * List models: GET https://generativelanguage.googleapis.com/v1beta/models
   * Auth: API key in query string (?key=...)
   */
  const GEMINI_MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models'

  function normalizeGeminiModelPayload (payload) {
    const raw = typeof window !== 'undefined'
      ? (window.AIModelCatalogFetcher?.extractEntries?.(payload, {
          mapEntry: (key, entry) => {
            if (!entry || typeof entry !== 'object') return null
            return Object.assign({ id: entry.name || key }, entry)
          }
        }) || [])
      : []

    const models = []
    raw.forEach((item) => {
      if (!item) return
      let id = typeof item.name === 'string' ? item.name : ''
      if (!id && typeof item.id === 'string') id = item.id
      if (!id) return
      if (id.startsWith('models/')) id = id.slice('models/'.length)
      const name = (typeof item.displayName === 'string' && item.displayName.trim()) ? item.displayName : id
      const maxTokens = typeof item.outputTokenLimit === 'number'
        ? item.outputTokenLimit
        : (typeof item.output_token_limit === 'number' ? item.output_token_limit : undefined)
      models.push({ id, name, maxTokens })
    })
    return models
  }

  async function fetchModelsCatalog (apiKey) {
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) return []
    const token = apiKey.trim()
    // Gemini expects the key as a query parameter; no Authorization header required.
    const url = `${GEMINI_MODELS_URL}?key=${encodeURIComponent(token)}`
    if (typeof window === 'undefined' || !window.AIModelCatalogFetcher) return []
    const payload = await window.AIModelCatalogFetcher.fetchJson(url, { method: 'GET', headers: { 'Content-Type': 'application/json' }, requestLabel: 'GeminiModels', fetchErrorLabel: 'Gemini Models' })
    return normalizeGeminiModelPayload(payload)
  }

  const api = {
    fetchModelsCatalog,
    normalizeGeminiModelPayload
  }

  if (typeof window !== 'undefined') {
    window.GeminiApi = window.GeminiApi || {}
    if (!window.GeminiApi.fetchModelsCatalog) {
      window.GeminiApi.fetchModelsCatalog = fetchModelsCatalog
    }
    if (!window.GeminiApi.normalizeGeminiModelPayload) {
      window.GeminiApi.normalizeGeminiModelPayload = normalizeGeminiModelPayload
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()

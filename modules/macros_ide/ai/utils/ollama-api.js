(function () {
  /**
   * Ollama Models API helper
   *
   * Default OpenAI-compatible endpoint:
   *   GET http://127.0.0.1:11434/v1/models
   *
   * No authentication is required by default.
   */
  const OLLAMA_MODELS_URL = 'http://127.0.0.1:11434/v1/models'

  function mapOllamaEntry (key, entry) {
    if (!entry || typeof entry !== 'object') return null
    const id = entry.name || entry.model || key
    return Object.assign({ id }, entry)
  }

  function normalizeOllamaModelPayload (payload) {
    const fetcher = typeof window !== 'undefined' ? window.AIModelCatalogFetcher : null
    const raw = fetcher && typeof fetcher.extractEntries === 'function'
      ? fetcher.extractEntries(payload, { mapEntry: mapOllamaEntry })
      : []

    const models = []
    raw.forEach((item) => {
      if (!item) return
      const id = typeof item.id === 'string'
        ? item.id
        : (typeof item.name === 'string' ? item.name : (typeof item.model === 'string' ? item.model : ''))
      if (!id) return
      const name = (typeof item.name === 'string' && item.name.trim()) ? item.name : id
      models.push({ id, name })
    })
    return models
  }

  async function fetchModelsCatalog () {
    if (typeof window === 'undefined' || !window.AIModelCatalogFetcher) return []
    const payload = await window.AIModelCatalogFetcher.fetchJson(OLLAMA_MODELS_URL, { method: 'GET', headers: { 'Content-Type': 'application/json' }, requestLabel: 'OllamaModels', fetchErrorLabel: 'Ollama Models' })
    return normalizeOllamaModelPayload(payload)
  }

  const api = {
    fetchModelsCatalog,
    normalizeOllamaModelPayload
  }

  if (typeof window !== 'undefined') {
    window.OllamaApi = window.OllamaApi || {}
    if (!window.OllamaApi.fetchModelsCatalog) {
      window.OllamaApi.fetchModelsCatalog = fetchModelsCatalog
    }
    if (!window.OllamaApi.normalizeOllamaModelPayload) {
      window.OllamaApi.normalizeOllamaModelPayload = normalizeOllamaModelPayload
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()

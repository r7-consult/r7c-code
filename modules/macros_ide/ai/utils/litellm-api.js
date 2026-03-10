(function () {
  /**
   * LiteLLM Models API helper
   *
   * Reference: .memory_bank/analysis/reference/litellm-api.md
   *
   * LiteLLM exposes an OpenAI-compatible API and usually provides a
   * `/models` endpoint for model discovery. The base URL is supplied
   * by the caller so this helper can be reused for different LiteLLM
   * deployments.
   */

  const LITELLM_DEFAULT_BASE_URL = 'http://localhost:4000'

  function normaliseBaseUrl (baseUrl) {
    if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
      return LITELLM_DEFAULT_BASE_URL
    }
    return baseUrl.trim().replace(/\/+$/, '')
  }

  function mapLiteLLMEntry (key, entry) {
    if (!entry || typeof entry !== 'object') return null
    const id = entry.id || entry.model || key
    return Object.assign({ id }, entry)
  }

  function normalizeLiteLLMModelPayload (payload) {
    const fetcher = typeof window !== 'undefined' ? window.AIModelCatalogFetcher : null
    const raw = fetcher && typeof fetcher.extractEntries === 'function'
      ? (fetcher.extractEntries(payload, { mapEntry: mapLiteLLMEntry }) || [])
      : []

    const models = []
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i]
      if (!item || typeof item.id !== 'string') continue
      const id = item.id
      const name = (typeof item.name === 'string' && item.name.trim()) ? item.name : id
      const ownedBy = typeof item.owned_by === 'string'
        ? item.owned_by
        : (typeof item.ownedBy === 'string' ? item.ownedBy : undefined)
      models.push({ id, name, ownedBy })
    }
    return models
  }

  async function fetchModelsCatalog (apiKey, baseUrl) {
    const token = typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : null
    const root = normaliseBaseUrl(baseUrl)
    if (typeof window === 'undefined' || !window.AIModelCatalogFetcher) return []
    const url = `${root}/models`
    const headers = token
      ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
      : { 'Content-Type': 'application/json' }
    const payload = await window.AIModelCatalogFetcher.fetchJson(url, { method: 'GET', headers, requestLabel: 'LiteLLMModels', fetchErrorLabel: 'LiteLLM Models' })
    return normalizeLiteLLMModelPayload(payload)
  }

  const api = {
    fetchModelsCatalog,
    normalizeLiteLLMModelPayload
  }

  if (typeof window !== 'undefined') {
    window.LiteLLMApi = window.LiteLLMApi || {}
    if (!window.LiteLLMApi.fetchModelsCatalog) {
      window.LiteLLMApi.fetchModelsCatalog = fetchModelsCatalog
    }
    if (!window.LiteLLMApi.normalizeLiteLLMModelPayload) {
      window.LiteLLMApi.normalizeLiteLLMModelPayload = normalizeLiteLLMModelPayload
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()

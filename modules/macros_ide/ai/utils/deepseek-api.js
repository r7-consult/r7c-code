(function () {
  /**
   * DeepSeek Models API helper
   *
   * Reference: .memory_bank/analysis/reference/deepseek-api.md
   * List models: GET https://api.deepseek.com/v1/models
   * Auth: Authorization: Bearer <DEEPSEEK_API_KEY>
   */
  const DEEPSEEK_MODELS_URL = 'https://api.deepseek.com/v1/models'

  function mapDeepSeekEntry (key, entry) {
    if (!entry || typeof entry !== 'object') return null
    return Object.assign({ id: entry.id || key }, entry)
  }

  function normalizeDeepSeekModelPayload (payload) {
    const fetcher = typeof window !== 'undefined' ? window.AIModelCatalogFetcher : null
    const raw = fetcher && typeof fetcher.extractEntries === 'function'
      ? fetcher.extractEntries(payload, { mapEntry: mapDeepSeekEntry })
      : []

    const models = []
    for (const item of raw) {
      if (!item || typeof item.id !== 'string') continue
      const id = item.id
      const name = (typeof item.name === 'string' && item.name.trim()) ? item.name : id
      const maxTokens = typeof item.max_tokens === 'number' ? item.max_tokens : undefined
      models.push({ id, name, maxTokens })
    }
    return models
  }

  async function fetchModelsCatalog (apiKey) {
    const token = typeof apiKey === 'string' ? apiKey.trim() : ''
    if (!token || typeof window === 'undefined' || !window.AIModelCatalogFetcher) return []
    const options = { method: 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, requestLabel: 'DeepSeekModels', fetchErrorLabel: 'DeepSeek Models' }
    return normalizeDeepSeekModelPayload(await window.AIModelCatalogFetcher.fetchJson(DEEPSEEK_MODELS_URL, options))
  }

  const api = {
    fetchModelsCatalog,
    normalizeDeepSeekModelPayload
  }

  if (typeof window !== 'undefined') {
    window.DeepSeekApi = window.DeepSeekApi || {}
    if (!window.DeepSeekApi.fetchModelsCatalog) {
      window.DeepSeekApi.fetchModelsCatalog = fetchModelsCatalog
    }
    if (!window.DeepSeekApi.normalizeDeepSeekModelPayload) {
      window.DeepSeekApi.normalizeDeepSeekModelPayload = normalizeDeepSeekModelPayload
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()

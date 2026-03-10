(function () {
  function shouldUseAscSimpleRequest () {
    return typeof window !== 'undefined' &&
      typeof window.AscSimpleRequest !== 'undefined' &&
      (window.isLocalDesktopForNotStreamedRequests === true || window.isLocalDesktop === true)
  }

  async function fetchJson (url, options) {
    const opts = options || {}
    const requestLabel = typeof opts.requestLabel === 'string' && opts.requestLabel.trim()
      ? opts.requestLabel.trim()
      : 'AIModels'
    const fetchErrorLabel = typeof opts.fetchErrorLabel === 'string' && opts.fetchErrorLabel.trim()
      ? opts.fetchErrorLabel.trim()
      : requestLabel
    const method = typeof opts.method === 'string' && opts.method.trim()
      ? opts.method.trim()
      : 'GET'
    const headers = opts.headers && typeof opts.headers === 'object' ? opts.headers : { 'Content-Type': 'application/json' }

    if (!url || typeof url !== 'string') {
      throw new Error(`[${requestLabel}] Missing request url`)
    }

    if (shouldUseAscSimpleRequest()) {
      return await new Promise((resolve, reject) => {
        try {
          window.AscSimpleRequest.createRequest({
            url,
            method,
            headers,
            complete: (e, status) => {
              try {
                const raw = e && e.responseText != null ? String(e.responseText) : ''
                const payload = raw ? JSON.parse(raw) : {}
                resolve(payload)
              } catch (err) {
                reject(new Error(`[${requestLabel}] Failed to parse response: ${err.message || err}`))
              }
            },
            error: (e, status, error) => {
              const statusCode = (e && typeof e.statusCode === 'number') ? e.statusCode : status
              reject(new Error(`[${requestLabel}] Request failed (status ${statusCode || 'unknown'}): ${error || 'Internal error'}`))
            }
          })
        } catch (err) {
          reject(err)
        }
      })
    }

    if (typeof fetch !== 'function') return {}
    const response = await fetch(url, { method, headers })
    const rawText = await response.text().catch(() => '')
    if (!response.ok) {
      throw new Error(`${fetchErrorLabel} API error ${response.status} fetching model catalog: ${rawText || response.statusText}`)
    }
    try {
      return rawText ? JSON.parse(rawText) : {}
    } catch (err) {
      throw new Error(`[${requestLabel}] Failed to parse catalog JSON: ${err.message || String(err)}`)
    }
  }

  function extractArray (payload) {
    if (!payload) return null
    if (Array.isArray(payload)) return payload
    if (payload && typeof payload === 'object') {
      if (Array.isArray(payload.data)) return payload.data
      if (Array.isArray(payload.models)) return payload.models
    }
    return null
  }

  function objectToArray (payload, mapEntry) {
    if (!payload || typeof payload !== 'object') return []
    const mapper = typeof mapEntry === 'function' ? mapEntry : null
    const out = []
    Object.keys(payload).forEach((key) => {
      const value = payload[key]
      let entry = null
      try {
        entry = mapper ? mapper(key, value) : value
      } catch (_) {
        entry = null
      }
      if (entry) out.push(entry)
    })
    return out
  }

  function extractEntries (payload, options) {
    const opts = options && typeof options === 'object' ? options : {}
    const objectKey = typeof opts.objectKey === 'string' && opts.objectKey.trim()
      ? opts.objectKey.trim()
      : null
    const mapper = typeof opts.mapEntry === 'function' ? opts.mapEntry : null

    const extracted = extractArray(payload)
    let raw = Array.isArray(extracted) ? extracted : []
    if (raw.length) return raw

    let objectPayload = payload
    if (objectKey && payload && typeof payload === 'object' && payload[objectKey] && typeof payload[objectKey] === 'object') {
      objectPayload = payload[objectKey]
    }
    return objectToArray(objectPayload, mapper)
  }

  const api = {
    fetchJson,
    extractArray,
    objectToArray,
    extractEntries
  }

  if (typeof window !== 'undefined') {
    window.AIModelCatalogFetcher = window.AIModelCatalogFetcher || {}
    if (!window.AIModelCatalogFetcher.fetchJson) {
      window.AIModelCatalogFetcher.fetchJson = fetchJson
    }
    if (!window.AIModelCatalogFetcher.extractArray) {
      window.AIModelCatalogFetcher.extractArray = extractArray
    }
    if (!window.AIModelCatalogFetcher.objectToArray) {
      window.AIModelCatalogFetcher.objectToArray = objectToArray
    }
    if (!window.AIModelCatalogFetcher.extractEntries) {
      window.AIModelCatalogFetcher.extractEntries = extractEntries
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()

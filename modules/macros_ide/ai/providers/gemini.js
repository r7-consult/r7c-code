/*
 * ADR References:
 * - ADR-011-openai-integration-patterns
 * - ADR-035-ai-agent-architecture
 *
 * GeminiAIProvider - Google Gemini integration
 *
 * Minimal provider that adapts the generic AIProvider chat interface to the
 * Google Generative Language API:
 *
 *   POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
 *
 * Auth:
 *   - Uses `x-goog-api-key: <API_KEY>` header instead of Authorization.
 */

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com'
const GEMINI_API_VERSION = 'v1beta'

class GeminiAIProvider extends AIProvider {
  constructor (options = {}) {
    super('Gemini', GEMINI_BASE_URL, GEMINI_API_VERSION)

    if (options.timeout) {
      this.timeout = options.timeout
    } else if (typeof window !== 'undefined' && window.AIConfiguration) {
      this.timeout = window.AIConfiguration.getTimeout()
    }

    try {
      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.info('GeminiAI', `Provider initialized with timeout: ${this.timeout}ms`)
      }
    } catch (_) {}
  }

  /**
   * Override headers to use x-goog-api-key instead of Authorization.
   * @returns {Object}
   */
  buildHeaders () {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      Accept: 'application/json'
    }
    const apiKey = this.getApiKey()
    if (apiKey) {
      headers['x-goog-api-key'] = apiKey
    }
    return headers
  }

  /**
   * Send chat-style messages via Gemini generateContent API.
   * Maps OpenAI-style `{role, content}` messages to Gemini `contents`.
   * @param {Array<{role:string,content:string}>} messages
   * @param {Object} options
   * @returns {Promise<string>}
   */
  async sendMessage (messages, options = {}) {
    const request = super.buildChatRequest(messages, options || {})
    const modelId = request.model || this.getDefaultModel()

    const contents = []
    ;(messages || []).forEach((msg) => {
      if (!msg || typeof msg.content !== 'string' || !msg.content.trim()) return
      const role = msg.role === 'assistant' ? 'model' : 'user'
      contents.push({
        role,
        parts: [{ text: msg.content }]
      })
    })

    const generationConfig = {}
    const maxTokens = typeof request.max_completion_tokens === 'number'
      ? request.max_completion_tokens
      : (typeof request.max_tokens === 'number' ? request.max_tokens : undefined)
    if (typeof maxTokens === 'number' && Number.isFinite(maxTokens) && maxTokens > 0) {
      generationConfig.maxOutputTokens = maxTokens
    }
    if (typeof request.temperature === 'number' && Number.isFinite(request.temperature)) {
      generationConfig.temperature = request.temperature
    }

    const body = { contents }
    if (Object.keys(generationConfig).length) {
      body.generationConfig = generationConfig
    }

    const endpoint = `/models/${encodeURIComponent(modelId)}:generateContent`
    const url = `${GEMINI_BASE_URL}/${GEMINI_API_VERSION}${endpoint}`

    const response = await this.sendRequest(url, body)

    try {
      const candidates = Array.isArray(response?.candidates) ? response.candidates : []
      if (!candidates.length) return ''
      const parts = candidates[0]?.content?.parts
      if (Array.isArray(parts)) {
        const part = parts.find((p) => typeof p?.text === 'string' && p.text.length)
        if (part) return part.text
      }
      if (typeof candidates[0]?.content?.text === 'string') return candidates[0].content.text
    } catch (_) {}

    return ''
  }
}

if (typeof window !== 'undefined') {
  window.GeminiAIProvider = GeminiAIProvider
}


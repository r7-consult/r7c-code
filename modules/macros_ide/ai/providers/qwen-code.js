/*
 * ADR References:
 * - ADR-063-qwen-code-provider-integration
 *
 * QwenCodeAIProvider - Qwen Code models integration
 *
 * This provider targets Qwen's OpenAI-compatible endpoint:
 *   - Base URL: https://dashscope.aliyuncs.com/compatible-mode
 *   - Version:  v1
 *   - Endpoint: POST /v1/chat/completions
 *
 * In this plugin we assume a static API key is provided and reuse the
 * standard OpenAI-style request/response handling.
 */

const QWEN_CODE_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode'
const QWEN_CODE_API_VERSION = 'v1'
const QWEN_CODE_DEFAULT_MODEL = 'qwen3-coder-plus'

const QWEN_CODE_FALLBACK_MODELS = {
  'qwen3-coder-plus': { maxTokens: 65536, name: 'Qwen3 Coder Plus' },
  'qwen3-coder-flash': { maxTokens: 65536, name: 'Qwen3 Coder Flash' }
}

class QwenCodeAIProvider extends OpenAICompatibleChatProvider {
  constructor (options = {}) {
    const baseUrl = OpenAICompatibleChatProvider.normalizeBaseUrl(options, QWEN_CODE_BASE_URL)

    // Name is kept without spaces so that the base class storage key
    // logic does not introduce unexpected whitespace. We override
    // getApiKey to align with the connection provider id `qwen-code`.
    super('QwenCode', baseUrl, QWEN_CODE_API_VERSION, { timeout: options.timeout, fallbackMaxTokens: 65536 })

    this.models = { ...QWEN_CODE_FALLBACK_MODELS }
    this.defaultModel = this.resolveDefaultModelFromConfig('qwen-code', QWEN_CODE_DEFAULT_MODEL)
  }

  // Override API key resolution so that we read the key stored under
  // the provider id `qwen-code` from AIStorage, matching the
  // connection manager/provider catalog.
  getApiKey () {
    if (this.apiKey) return this.apiKey
    if (typeof window !== 'undefined' && window.AIStorage && typeof window.AIStorage.getApiKey === 'function') {
      const key = window.AIStorage.getApiKey('qwen-code')
      if (key) return key
    }
    return null
  }

  hasApiKey () {
    return !!this.getApiKey()
  }
}

if (typeof window !== 'undefined') {
  window.QwenCodeAIProvider = QwenCodeAIProvider
}

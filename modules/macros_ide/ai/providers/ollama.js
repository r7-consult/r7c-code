/*
 * ADR References:
 * - ADR-062-ollama-provider-integration
 *
 * OllamaAIProvider - Local Ollama (OpenAI-compatible) integration
 *
 * Ollama exposes an OpenAI-compatible API on:
 *   - http://127.0.0.1:11434/v1/chat/completions
 *   - http://127.0.0.1:11434/v1/models
 *
 * This provider targets the /v1/chat/completions endpoint and assumes
 * no API key is required by default.
 */

const OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
const OLLAMA_API_VERSION = 'v1'
const OLLAMA_DEFAULT_MODEL = 'llama3.1'

const OLLAMA_FALLBACK_MODELS = {
  'llama3.1': { maxTokens: 8192, name: 'Llama 3.1 (Ollama)' }
}

class OllamaAIProvider extends OpenAICompatibleChatProvider {
  constructor (options = {}) {
    const baseUrl = OpenAICompatibleChatProvider.normalizeBaseUrl(options, OLLAMA_BASE_URL)

    super('Ollama', baseUrl, OLLAMA_API_VERSION, { timeout: options.timeout, fallbackMaxTokens: 4096 })

    this.models = { ...OLLAMA_FALLBACK_MODELS }
    this.defaultModel = this.resolveDefaultModelFromConfig('ollama', OLLAMA_DEFAULT_MODEL)
  }

  // Ollama typically does not require an API key. Override hasApiKey so that
  // the base sendRequest path does not reject requests when no key is set.
  hasApiKey () {
    return true
  }

}

if (typeof window !== 'undefined') {
  window.OllamaAIProvider = OllamaAIProvider
}

(function () {
  /**
   * Thin LLM gateway that adapts AI Sputnik providers to the agent-core
   * `LLMClient` interface.
   *
   * This module does not expose any UI. It is intended to be used by the
   * Agent Engine / Job Orchestrator when running agentic workflows.
   *
   * For full architecture context, see:
   * - .memory_bank/tmp/onlyoffice-agentic-integration.md (LLM Gateway)
   * - .memory_bank/tmp/agent-core-llm-providers.md
   */

  function getProviderFactory () {
    return typeof window !== 'undefined' ? window.AIProviderFactory || null : null
  }

  function getConfig () {
    return typeof window !== 'undefined' ? window.AIConfiguration || null : null
  }

  /**
   * Resolve a provider/model pair for an agent context.
   *
   * For now this uses the default provider/model from AIConfiguration and
   * does not yet integrate with per-connection routing. This is enough for
   * early agent-core experiments; TASK-135 Phase 2 will extend this to
   * full connection-aware routing.
   *
   * @returns {{ providerId: string, model: string }}
   */
  function resolveProviderAndModel () {
    const config = getConfig()
    const providerId = config?.getDefaultProviderId
      ? config.getDefaultProviderId()
      : 'openai'

    let model = 'gpt-4o-mini'
    if (config?.getDefaultModel) {
      try {
        model = config.getDefaultModel(providerId) || model
      } catch (e) {}
    }

    return { providerId, model }
  }

  /**
   * Create a provider instance for the given provider id.
   *
   * @param {string} providerId
   * @returns {any}
   */
  function createProviderInstance (providerId) {
    const factory = getProviderFactory()
    if (!factory || typeof factory.createProvider !== 'function') {
      throw new Error('[AgentGateway] AIProviderFactory is not available')
    }
    return factory.createProvider(providerId, {})
  }

  /**
   * Create an LLMClient for the agent core using the existing AI provider
   * stack. This implementation currently ignores tool metadata and returns
   * plain text responses; TOOL CALLING WILL BE ADDED IN A LATER PHASE.
   *
   * @param {Object} options
   * @param {string} [options.providerId]
   * @param {string} [options.model]
   * @returns {Promise<import('../../../src_agent/llm/llmClient.js').LLMClient>}
   */
  async function createGatewayLLMClient (options) {
    const { createLLMClient } = await import('../../../src_agent/index.js')

    const resolved = resolveProviderAndModel()
    const providerId = options && options.providerId ? options.providerId : resolved.providerId
    const defaultModel = options && options.model ? options.model : resolved.model

    const provider = createProviderInstance(providerId)

    const client = createLLMClient(async ({ model, messages /* , tools, signal, extra */ }) => {
      const effectiveModel = model || defaultModel
      const requestMessages = (messages || []).map(function (m) {
        return {
          role: m.role,
          content: m.content
        }
      })

      const text = await provider.sendMessage(requestMessages, { model: effectiveModel })

      return {
        message: {
          id: String(Date.now()),
          role: 'assistant',
          content: String(text || ''),
          toolCalls: []
        },
        raw: {
          providerId,
          model: effectiveModel
        }
      }
    })

    return client
  }

  if (typeof window !== 'undefined') {
    window.AgentLLMGateway = {
      createGatewayLLMClient
    }
  }
})()


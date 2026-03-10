(function () {
  /**
   * Agent Engine wrapper for AI Sputnik.
   *
   * This module:
   * - Loads the shared `src_agent` core.
   * - Creates a simple MultiAgentCoordinator with a single agent using the
   *   Agent LLM Gateway.
   * - Exposes a minimal API for the Job Orchestrator to call.
   *
   * TASK-135 Phase 1: this is intentionally small and conservative. Later
   * phases will add multi-agent pipelines, .roo rule loading, and macro
   * tools registration.
   */

  /**
   * Lazily load the agent core module.
   *
   * @returns {Promise<typeof import('../../../src_agent/index.js')>}
   */
  function loadAgentCore () {
    return import('../../../src_agent/index.js')
  }

  /**
   * Create a basic coordinator with a single agent backed by the
   * AgentLLMGateway.
   *
   * @param {Object} [options]
   * @param {string} [options.agentId]
   * @param {string} [options.agentName]
   * @param {string} [options.rooId] Optional `.roo` agent id used to seed
   *   the agent systemPrompt when available.
   * @returns {Promise<import('../../../src_agent/core/coordinator.js').MultiAgentCoordinator>}
   */
  async function createBasicCoordinator (options) {
    const core = await loadAgentCore()

    if (!window.AgentLLMGateway || typeof window.AgentLLMGateway.createGatewayLLMClient !== 'function') {
      throw new Error('[AgentEngine] AgentLLMGateway is not available')
    }

    const llm = await window.AgentLLMGateway.createGatewayLLMClient({})

    const coordinator = new core.MultiAgentCoordinator()

    const agentId = (options && options.agentId) || 'macro-agent'
    const agentName = (options && options.agentName) || 'Macro Agent'

    let systemPrompt
    const rooId = options && options.rooId
    if (rooId && typeof core.loadRooDefinition === 'function') {
      try {
        const def = await core.loadRooDefinition(rooId)
        if (def && typeof def.systemPrompt === 'string') {
          systemPrompt = def.systemPrompt
        }
      } catch (_) {}
    }

    coordinator.registerAgent({
      id: agentId,
      name: agentName,
      llm,
      model: undefined,
      systemPrompt
    })

    coordinator.setPrimaryAgent(agentId)

    return coordinator
  }

  /**
   * Run a simple agent task using the basic coordinator.
   *
   * This is primarily for early smoke tests (e.g. “Explain this macro”) and
   * is not wired to macro tools yet.
   *
   * @param {Object} options
   * @param {string} options.goal
   * @param {Array} [options.messages]
   * @param {string} [options.rooId] Optional `.roo` agent id for prompt seeding.
   * @returns {Promise<{ finalMessage: import('../../../src_agent/core/messages.js').AssistantMessage, messages: any[] }>}
   */
  async function runSimpleAgentTask (options) {
    const coordinator = await createBasicCoordinator({
      agentId: options && options.agentId,
      agentName: options && options.agentName,
      rooId: options && options.rooId
    })
    return coordinator.runTask({
      goal: options.goal,
      messages: options.messages || []
    })
  }

  if (typeof window !== 'undefined') {
    window.AgentEngine = {
      loadAgentCore,
      createBasicCoordinator,
      runSimpleAgentTask
    }
  }
})()

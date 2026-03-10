(function () {
  /**
   * AI Job Manager / Agent Job Orchestrator
   *
   * ADR References:
   * - ADR-069-ai-job-manager-architecture
   * - ADR-070-ai-job-monitor-right-pane-tool
   *
   * Provides a small in-memory job API for agentic workflows:
   *   - startJob(jobType, payload) -> jobId
   *   - getJob(jobId) -> { id, type, status, phase, result, error, logs, ... }
   *   - cancelJob(jobId) -> void
   *
   * Jobs are kept in-memory for the current plugin session only.
   * Pipelines (convert-vba, refactor-macro, explain-macro, review-macro-quality)
   * are implemented as async helpers that operate on JobRecord objects.
   */

  const jobs = new Map()
  let jobCounter = 0
  let sessionToken = 0

  const MAX_IN_MEMORY_JOBS = 200
  const MAX_JOB_LOG_ROWS = 200

  const HISTORY_MACRO_NAME = 'wrk_srv_ai.job.monitor'
  const HISTORY_MAX_JOBS = 50

  function now () {
    return Date.now()
  }

  function createJobId (type) {
    jobCounter += 1
    return `job-${type}-${jobCounter}-${now()}`
  }

  function createJobRecord (type, payload) {
    const id = createJobId(type)
    const ts = now()
    return {
      id,
      type,
      status: 'pending',
      phase: null,
      createdAt: ts,
      updatedAt: ts,
      payload: payload || {},
      result: null,
      error: null,
      logs: [],
      _token: sessionToken
    }
  }

  function getMacroWorkspace () {
    if (typeof window === 'undefined') return null
    return window.MacroWorkspace || null
  }

  function createJobSummary (job) {
    const payload = job && job.payload ? job.payload : {}

    let macroName = ''
    if (payload && typeof payload.macroName === 'string' && payload.macroName.trim()) {
      macroName = payload.macroName.trim()
    } else if (job && job.result && job.result.input && typeof job.result.input.macroName === 'string') {
      macroName = job.result.input.macroName
    }

    let riskLevel = null
    let strategy = null
    if (job && job.result && job.result.risk && typeof job.result.risk.riskLevel === 'string') {
      riskLevel = job.result.risk.riskLevel
    }
    if (job && job.result && job.result.strategy && typeof job.result.strategy.strategy === 'string') {
      strategy = job.result.strategy.strategy
    } else if (job && job.result && job.result.conversion && job.result.conversion.metadata && typeof job.result.conversion.metadata.strategy === 'string') {
      strategy = job.result.conversion.metadata.strategy
    }

    let error = null
    if (job && job.error) {
      try {
        error = String(job.error).slice(0, 500)
      } catch (_) {
        error = 'unknown error'
      }
    }

    return {
      id: job.id,
      type: job.type,
      status: job.status,
      phase: job.phase,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      target: {
        macroName: macroName,
        documentId: null
      },
      summary: {
        riskLevel: riskLevel,
        strategy: strategy,
        error: error
      }
    }
  }

  async function loadJobHistoryFromMacro () {
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.readMacroSourceByName !== 'function') {
      return null
    }

    try {
      const src = macroWorkspace.readMacroSourceByName(HISTORY_MACRO_NAME)
      if (!src || typeof src.code !== 'string' || !src.code.trim()) {
        return null
      }
      const parsed = JSON.parse(src.code)
      if (!parsed || typeof parsed !== 'object') {
        return null
      }
      const jobsArray = Array.isArray(parsed.jobs) ? parsed.jobs : []
      const version = typeof parsed.version === 'number' ? parsed.version : 1
      const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : now()
      return {
        version,
        updatedAt,
        jobs: jobsArray
      }
    } catch (_) {
      return null
    }
  }

  async function saveJobHistoryToMacro (history) {
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.writeMacroSourceByName !== 'function') {
      return
    }

    const safeJobs = Array.isArray(history && history.jobs) ? history.jobs : []
    const payload = {
      version: 1,
      updatedAt: now(),
      jobs: safeJobs
    }

    let code = ''
    try {
      code = JSON.stringify(payload, null, 2)
    } catch (_) {
      return
    }

    try {
      await macroWorkspace.writeMacroSourceByName(HISTORY_MACRO_NAME, code)
    } catch (_) {}
  }

  async function persistJobSnapshot (job) {
    if (!job || !job.id) return
    if (job.status !== 'completed' && job.status !== 'failed' && job.status !== 'cancelled') {
      return
    }

    const existing = await loadJobHistoryFromMacro()
    const history = existing || {
      version: 1,
      updatedAt: now(),
      jobs: []
    }

    const summary = createJobSummary(job)
    const nextJobs = Array.isArray(history.jobs) ? history.jobs.slice() : []

    const idx = nextJobs.findIndex(function (entry) {
      return entry && entry.id === summary.id
    })

    if (idx === -1) {
      nextJobs.unshift(summary)
    } else {
      nextJobs[idx] = summary
    }

    while (nextJobs.length > HISTORY_MAX_JOBS) {
      nextJobs.pop()
    }

    await saveJobHistoryToMacro({
      version: 1,
      updatedAt: now(),
      jobs: nextJobs
    })
  }

  function pushLog (job, level, message, data) {
    if (!job || job._token !== sessionToken) return
    const entry = {
      ts: now(),
      level,
      message,
      data: data || null
    }
    job.logs.push(entry)
    if (job.logs.length > MAX_JOB_LOG_ROWS) {
      job.logs.splice(0, job.logs.length - MAX_JOB_LOG_ROWS)
    }
    try {
      if (window.debug && typeof window.debug[level] === 'function') {
        window.debug[level]('AgentJobs', message, data || {})
      }
    } catch (_) {}
  }

  function pruneJobs () {
    if (jobs.size <= MAX_IN_MEMORY_JOBS) return

    const all = Array.from(jobs.values())
    const active = all.filter(function (job) {
      return job && (job.status === 'pending' || job.status === 'running')
    })
    const terminal = all.filter(function (job) {
      return job && job.status !== 'pending' && job.status !== 'running'
    })

    terminal.sort(function (a, b) {
      return b.createdAt - a.createdAt
    })

    const keep = new Set(active.map(function (job) { return job.id }))
    const maxTerminal = Math.max(0, MAX_IN_MEMORY_JOBS - active.length)
    terminal.slice(0, maxTerminal).forEach(function (job) {
      if (job && job.id) keep.add(job.id)
    })

    all.forEach(function (job) {
      if (!job || !job.id) return
      if (!keep.has(job.id)) {
        jobs.delete(job.id)
      }
    })
  }

  async function loadAgentCore () {
    // Path is relative to index.html (plugin root), not to this file.
    // scripts/ai/agent-jobs.js is under modules/macros_ide/scripts/ai, so we
    // need to go four levels up to reach the plugin root.
    return import('../../../../src_agent/index.js')
  }

  async function runConvertVbaPipeline (job) {
    const payload = job.payload || {}
    const vbaCode = typeof payload.vbaCode === 'string' ? payload.vbaCode : ''
    const macroName = typeof payload.macroName === 'string' && payload.macroName.trim()
      ? payload.macroName.trim()
      : 'ConvertedMacro'
    const workbookContext = payload.workbookContext || null
    const applyResult = payload.apply === true

    if (!vbaCode) {
      const msg = 'convert-vba: vbaCode is required'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    job.phase = 'analyze'
    job.updatedAt = now()

    const core = await loadAgentCore()
    const tools = {
      analyze_vba_risks: core.getTool ? core.getTool('analyze_vba_risks') : null,
      suggest_conversion_strategy: core.getTool ? core.getTool('suggest_conversion_strategy') : null,
      convert_vba_to_onlyoffice_js: core.getTool ? core.getTool('convert_vba_to_onlyoffice_js') : null,
      validate_js_macro: core.getTool ? core.getTool('validate_js_macro') : null,
      write_macro_source: core.getTool ? core.getTool('write_macro_source') : null
    }

    // Risk analysis
    let risk = { riskLevel: 'low', issues: [] }
    if (tools.analyze_vba_risks && typeof tools.analyze_vba_risks.handler === 'function') {
      try {
        risk = await tools.analyze_vba_risks.handler({ vbaCode })
        pushLog(job, 'info', 'convert-vba: risk analysis completed', risk)
      } catch (error) {
        pushLog(job, 'warn', 'convert-vba: risk analysis failed', { error: String(error) })
      }
    }

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'convert-vba: cancelled after risk analysis', { phase: job.phase })
      return null
    }

    // Strategy suggestion
    job.phase = 'strategy'
    job.updatedAt = now()
    let strategy = { strategy: 'rules', riskLevel: risk.riskLevel, reasons: [], metadata: {} }
    if (tools.suggest_conversion_strategy && typeof tools.suggest_conversion_strategy.handler === 'function') {
      try {
        strategy = await tools.suggest_conversion_strategy.handler({
          vbaCode,
          metadata: { macroName, workbookContext }
        })
        pushLog(job, 'info', 'convert-vba: strategy suggestion completed', strategy)
      } catch (error) {
        pushLog(job, 'warn', 'convert-vba: strategy suggestion failed', { error: String(error) })
      }
    }

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'convert-vba: cancelled after strategy suggestion', { phase: job.phase })
      return null
    }

    // Conversion (rules / AI / hybrid via VBAConverter tool)
    job.phase = 'convert'
    job.updatedAt = now()
    let conv = { macroName, jsCode: '', notes: [], metadata: { strategy: strategy.strategy } }
    if (tools.convert_vba_to_onlyoffice_js && typeof tools.convert_vba_to_onlyoffice_js.handler === 'function') {
      conv = await tools.convert_vba_to_onlyoffice_js.handler({
        vbaCode,
        macroName,
        workbookContext,
        strategy: strategy && typeof strategy.strategy === 'string' ? strategy.strategy : 'rules'
      })
      pushLog(job, 'info', 'convert-vba: conversion completed', {
        macroName: conv.macroName,
        strategy: conv.metadata && conv.metadata.strategy,
        notesCount: Array.isArray(conv.notes) ? conv.notes.length : 0
      })
    } else {
      throw new Error('convert_vba_to_onlyoffice_js tool is not available')
    }

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'convert-vba: cancelled after conversion', { phase: job.phase })
      return null
    }

    // Validation of generated JS
    job.phase = 'validate'
    job.updatedAt = now()
    let validation = { isValid: false, errors: [], warnings: [] }
    if (tools.validate_js_macro && typeof tools.validate_js_macro.handler === 'function') {
      try {
        validation = await tools.validate_js_macro.handler({ code: conv.jsCode || '' })
        pushLog(job, 'info', 'convert-vba: validation completed', validation)
      } catch (error) {
        pushLog(job, 'warn', 'convert-vba: validation failed', { error: String(error) })
      }
    }

    // Optional quality summary using debug tools (best effort, non-blocking)
    job.phase = 'quality'
    job.updatedAt = now()
    let quality = null
    try {
      const macroWorkspace = getMacroWorkspace()
      const macroNameForQuality = conv.macroName || macroName
      const source = macroWorkspace && typeof macroWorkspace.readMacroSourceByName === 'function'
        ? macroWorkspace.readMacroSourceByName(macroNameForQuality)
        : null
      const jsSource = source && typeof source.code === 'string' && source.code.trim()
        ? source.code
        : conv.jsCode || ''

      const core = await loadAgentCore()
      const getTool = core.getTool
        ? function (name) { return core.getTool(name) }
        : function (name) {
            const all = core.listTools ? core.listTools() : []
            return all.find(function (t) { return t.name === name })
          }

      const safeCall = async (toolName, args) => {
        try {
          const t = getTool(toolName)
          if (!t || typeof t.handler !== 'function') {
            return { skipped: true, reason: 'tool not available' }
          }
          return await t.handler(args)
        } catch (error) {
          pushLog(job, 'warn', `convert-vba: quality tool "${toolName}" failed`, { error: String(error) })
          return { skipped: true, reason: String(error && error.message ? error.message : error) }
        }
      }

      const apiUsage = await safeCall('debug_api_usage_inspector', { code: jsSource, language: 'javascript', macroName: macroNameForQuality })
      const performance = await safeCall('debug_performance_estimation', { code: jsSource, language: 'javascript', macroName: macroNameForQuality })
      const coverage = await safeCall('debug_code_coverage_summary', { macroName: macroNameForQuality })
      const linter = await safeCall('debug_best_practices_lint', { code: jsSource, language: 'javascript', macroName: macroNameForQuality })

      const linterIssues = Array.isArray(linter && linter.issues) ? linter.issues.length : null
      const perfGrade = performance && typeof performance.grade === 'string' ? performance.grade : null
      const apiSummary = apiUsage || {}
      const coverageSummary = coverage || {}

      quality = {
        linterIssues,
        riskLevel: risk && typeof risk.riskLevel === 'string' ? risk.riskLevel : null,
        apiUsageSummary: {
          totalCalls: apiSummary.totalCalls || 0,
          uniqueAPIs: apiSummary.uniqueAPIs || 0,
          diversityScore: apiSummary.diversityScore || 0
        },
        performanceGrade: perfGrade,
        coverageSummary: {
          coveragePercent: coverageSummary.coveragePercent != null
            ? coverageSummary.coveragePercent
            : null
        }
      }

      pushLog(job, 'info', 'convert-vba: quality summary collected', {
        hasQuality: !!quality,
        linterIssues: quality.linterIssues,
        performanceGrade: quality.performanceGrade
      })
    } catch (error) {
      pushLog(job, 'warn', 'convert-vba: quality summary failed', { error: String(error) })
      quality = null
    }

    // Optional write-back into macros list
    let applied = false
    if (job.status !== 'cancelled' && applyResult && tools.write_macro_source && typeof tools.write_macro_source.handler === 'function') {
      try {
        const res = await tools.write_macro_source.handler({
          name: conv.macroName || macroName,
          code: conv.jsCode || ''
        })
        applied = !!(res && res.status === 'ok')
        pushLog(job, 'info', 'convert-vba: macro write-back completed', { applied, response: res })
      } catch (error) {
        pushLog(job, 'warn', 'convert-vba: macro write-back failed', { error: String(error) })
      }
    }

    job.phase = null
    job.updatedAt = now()

    return {
      pipeline: 'convert-vba',
      input: {
        macroName,
        workbookContext
      },
      risk,
      strategy,
      conversion: conv,
      validation,
      quality,
      applied
    }
  }

  async function runRefactorMacroPipeline (job) {
    const payload = job.payload || {}
    const macroName = typeof payload.macroName === 'string' && payload.macroName.trim()
      ? payload.macroName.trim()
      : ''
    const goalText = typeof payload.goal === 'string' && payload.goal.trim()
      ? payload.goal.trim()
      : 'Refactor this macro for clarity, robustness, and best practices while preserving behaviour.'

    job.phase = 'load-source'
    job.updatedAt = now()

    if (!macroName) {
      const msg = 'refactor-macro: macroName is required'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    if (!window.MacroWorkspace || typeof window.MacroWorkspace.readMacroSourceByName !== 'function') {
      const msg = 'refactor-macro: MacroWorkspace.readMacroSourceByName is not available'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    const source = window.MacroWorkspace.readMacroSourceByName(macroName)
    if (!source || typeof source.code !== 'string') {
      const msg = `refactor-macro: macro "${macroName}" not found`
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    pushLog(job, 'info', 'refactor-macro: macro source loaded', {
      macroName,
      length: source.code.length
    })

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'refactor-macro: cancelled after source load', { phase: job.phase })
      return null
    }

    if (!window.AgentEngine || typeof window.AgentEngine.runSimpleAgentTask !== 'function') {
      const msg = 'refactor-macro: AgentEngine.runSimpleAgentTask is not available'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    const goal = `Refactor macro "${macroName}". ${goalText}`
    const context = {
      macroName,
      language: 'javascript',
      code: source.code
    }

    job.phase = 'agent'
    job.updatedAt = now()

    const { finalMessage } = await window.AgentEngine.runSimpleAgentTask({
      goal,
      rooId: 'macro-refactorer',
      messages: [
        {
          id: String(now()),
          role: 'user',
          content: JSON.stringify(context, null, 2)
        }
      ]
    })

    pushLog(job, 'info', 'refactor-macro: agent task completed', {
      responseLength: (finalMessage && typeof finalMessage.content === 'string')
        ? finalMessage.content.length
        : 0
    })

    job.phase = null
    job.updatedAt = now()

    return {
      pipeline: 'refactor-macro',
      input: {
        macroName,
        goal: goalText
      },
      originalCode: source.code,
      refactorSuggestion: finalMessage ? finalMessage.content : ''
    }
  }

  async function runExplainMacroPipeline (job) {
    const payload = job.payload || {}
    const macroName = typeof payload.macroName === 'string' && payload.macroName.trim()
      ? payload.macroName.trim()
      : ''

    job.phase = 'load-source'
    job.updatedAt = now()

    if (!macroName) {
      const msg = 'explain-macro: macroName is required'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    if (!window.MacroWorkspace || typeof window.MacroWorkspace.readMacroSourceByName !== 'function') {
      const msg = 'explain-macro: MacroWorkspace.readMacroSourceByName is not available'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    const source = window.MacroWorkspace.readMacroSourceByName(macroName)
    if (!source || typeof source.code !== 'string') {
      const msg = `explain-macro: macro "${macroName}" not found`
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    pushLog(job, 'info', 'explain-macro: macro source loaded', {
      macroName,
      length: source.code.length
    })

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'explain-macro: cancelled after source load', { phase: job.phase })
      return null
    }

    if (!window.AgentEngine || typeof window.AgentEngine.runSimpleAgentTask !== 'function') {
      const msg = 'explain-macro: AgentEngine.runSimpleAgentTask is not available'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    const goal = `Explain what macro "${macroName}" does, highlight potential risks and improvement ideas.`
    const context = {
      macroName,
      language: 'javascript',
      code: source.code
    }

    job.phase = 'agent'
    job.updatedAt = now()

    const { finalMessage } = await window.AgentEngine.runSimpleAgentTask({
      goal,
      rooId: 'macro-explainer',
      messages: [
        {
          id: String(now()),
          role: 'user',
          content: JSON.stringify(context, null, 2)
        }
      ]
    })

    pushLog(job, 'info', 'explain-macro: agent task completed', {
      responseLength: (finalMessage && typeof finalMessage.content === 'string')
        ? finalMessage.content.length
        : 0
    })

    job.phase = null
    job.updatedAt = now()

    return {
      pipeline: 'explain-macro',
      input: {
        macroName
      },
      originalCode: source.code,
      explanation: finalMessage ? finalMessage.content : ''
    }
  }

  async function runReviewMacroQualityPipeline (job) {
    const payload = job.payload || {}
    const macroName = typeof payload.macroName === 'string' && payload.macroName.trim()
      ? payload.macroName.trim()
      : ''

    job.phase = 'load-source'
    job.updatedAt = now()

    if (!macroName) {
      const msg = 'review-macro-quality: macroName is required'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    if (!window.MacroWorkspace || typeof window.MacroWorkspace.readMacroSourceByName !== 'function') {
      const msg = 'review-macro-quality: MacroWorkspace.readMacroSourceByName is not available'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    const source = window.MacroWorkspace.readMacroSourceByName(macroName)
    if (!source || typeof source.code !== 'string') {
      const msg = `review-macro-quality: macro "${macroName}" not found`
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    pushLog(job, 'info', 'review-macro-quality: macro source loaded', {
      macroName,
      length: source.code.length
    })

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'review-macro-quality: cancelled after source load', { phase: job.phase })
      return null
    }

    job.phase = 'debug-tools'
    job.updatedAt = now()

    const core = await loadAgentCore()
    const getTool = core.getTool
      ? function (name) { return core.getTool(name) }
      : function (name) {
          const all = core.listTools ? core.listTools() : []
          return all.find(function (t) { return t.name === name })
        }

    const safeCallTool = async (toolName, args) => {
      try {
        const t = getTool(toolName)
        if (!t || typeof t.handler !== 'function') {
          return { skipped: true, reason: 'tool not available' }
        }
        return await t.handler(args)
      } catch (error) {
        pushLog(job, 'warn', `review-macro-quality: tool "${toolName}" failed`, { error: String(error) })
        return { skipped: true, reason: String(error && error.message ? error.message : error) }
      }
    }

    const args = { code: source.code, language: 'javascript', macroName }

    const apiUsage = await safeCallTool('debug_api_usage_inspector', args)
    const performance = await safeCallTool('debug_performance_estimation', args)
    const coverage = await safeCallTool('debug_code_coverage_summary', { macroName })
    const linter = await safeCallTool('debug_best_practices_lint', args)

    pushLog(job, 'info', 'review-macro-quality: debug tools collected', {
      hasApiUsage: !!apiUsage,
      hasPerformance: !!performance,
      hasCoverage: !!coverage,
      hasLinter: !!linter
    })

    job.phase = null
    job.updatedAt = now()

    return {
      pipeline: 'review-macro-quality',
      input: {
        macroName
      },
      originalCode: source.code,
      apiUsage,
      performance,
      coverage,
      linter
    }
  }

  async function runChatVbaMigrationPipeline (job) {
    const payload = job.payload || {}
    const macroName = typeof payload.macroName === 'string' && payload.macroName.trim()
      ? payload.macroName.trim()
      : ''
    const messages = Array.isArray(payload.messages) ? payload.messages : []
    const goalText = typeof payload.goal === 'string' && payload.goal.trim()
      ? payload.goal.trim()
      : 'Help the user understand and refine the VBA→JS conversion for this macro. Answer questions, explain changes, and suggest improvements, but do not apply changes yourself.'

    job.phase = 'agent'
    job.updatedAt = now()

    if (!window.AgentEngine || typeof window.AgentEngine.runSimpleAgentTask !== 'function') {
      const msg = 'chat-vba-migration: AgentEngine.runSimpleAgentTask is not available'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    const goal = macroName
      ? `VBA→JS conversion assistant for macro "${macroName}". ${goalText}`
      : goalText

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'chat-vba-migration: cancelled before agent call', { phase: job.phase })
      return null
    }

    const result = await window.AgentEngine.runSimpleAgentTask({
      goal,
      rooId: 'macro-converter',
      messages
    })

    const finalMessage = result && result.finalMessage ? result.finalMessage : null

    pushLog(job, 'info', 'chat-vba-migration: agent task completed', {
      responseLength: (finalMessage && typeof finalMessage.content === 'string')
        ? finalMessage.content.length
        : 0
    })

    job.phase = null
    job.updatedAt = now()

    return {
      pipeline: 'chat-vba-migration',
      input: {
        macroName
      },
      finalMessage,
      messages: result && Array.isArray(result.messages) ? result.messages : messages
    }
  }

  async function runMacroSearchPipeline (job) {
    const payload = job.payload || {}
    const query = typeof payload.query === 'string' && payload.query.trim()
      ? payload.query.trim()
      : ''
    const options = payload && payload.options && typeof payload.options === 'object'
      ? payload.options
      : {}

    job.phase = 'search'
    job.updatedAt = now()

    if (!query) {
      const msg = 'macro-search: query is required'
      pushLog(job, 'error', msg, { payload })
      throw new Error(msg)
    }

    const core = await loadAgentCore()
    const getTool = core.getTool
      ? function (name) { return core.getTool(name) }
      : function (name) {
          const all = core.listTools ? core.listTools() : []
          return all.find(function (t) { return t.name === name })
        }

    const tool = getTool('macro_search')
    if (!tool || typeof tool.handler !== 'function') {
      const msg = 'macro-search: macro_search tool is not available'
      pushLog(job, 'error', msg)
      throw new Error(msg)
    }

    if (job.status === 'cancelled') {
      pushLog(job, 'info', 'macro-search: cancelled before tool call', { phase: job.phase })
      return null
    }

    let results = { results: [] }
    try {
      results = await tool.handler({
        query,
        options
      }) || { results: [] }
      pushLog(job, 'info', 'macro-search: search completed', {
        queryLength: query.length,
        resultCount: Array.isArray(results.results) ? results.results.length : 0
      })
    } catch (error) {
      pushLog(job, 'error', 'macro-search: tool handler failed', {
        error: String(error && error.message ? error.message : error)
      })
      throw error
    }

    job.phase = null
    job.updatedAt = now()

    return {
      pipeline: 'macro-search',
      input: {
        query,
        options
      },
      results: Array.isArray(results.results) ? results.results : []
    }
  }

  function startJob (jobType, payload) {
    const job = createJobRecord(jobType, payload)
    jobs.set(job.id, job)
    pruneJobs()
    // Initial lifecycle log for debugging and log4js tracking
    pushLog(job, 'info', 'Job created', { id: job.id, type: job.type })
    try {
      console.log('[AgentJobs] Job created', { id: job.id, type: job.type })
    } catch (_) {}

    // Run pipeline asynchronously to avoid blocking callers
    const token = job._token
    queueMicrotask(async () => {
      if (token !== sessionToken || !jobs.has(job.id)) return
      if (job.status === 'cancelled') {
        job.phase = null
        job.updatedAt = now()
        pushLog(job, 'info', 'Job cancelled before start', { id: job.id, type: job.type })
        try {
          persistJobSnapshot(job).catch(function () {})
        } catch (_) {}
        pruneJobs()
        return
      }

      job.status = 'running'
      job.phase = null
      job.updatedAt = now()
      try {
        let result = null
        if (job.type === 'convert-vba') {
          result = await runConvertVbaPipeline(job)
        } else if (job.type === 'refactor-macro') {
          result = await runRefactorMacroPipeline(job)
        } else if (job.type === 'explain-macro') {
          result = await runExplainMacroPipeline(job)
        } else if (job.type === 'review-macro-quality') {
          result = await runReviewMacroQualityPipeline(job)
        } else if (job.type === 'chat-vba-migration') {
          result = await runChatVbaMigrationPipeline(job)
        } else if (job.type === 'macro-search') {
          result = await runMacroSearchPipeline(job)
        } else {
          const msg = `Unsupported job type: ${job.type}`
          pushLog(job, 'error', msg)
          throw new Error(msg)
        }
        if (token !== sessionToken || !jobs.has(job.id)) return
        if (job.status === 'cancelled') {
          job.result = result || job.result
          job.phase = null
          job.updatedAt = now()
          pushLog(job, 'info', 'Job cancelled', { id: job.id, type: job.type })
          try {
            persistJobSnapshot(job).catch(function () {})
          } catch (_) {}
          pruneJobs()
          return
        }
        job.result = result
        job.status = 'completed'
        job.phase = null
        job.updatedAt = now()
        try {
          persistJobSnapshot(job).catch(function () {})
        } catch (_) {}
        pruneJobs()
      } catch (error) {
        if (token !== sessionToken || !jobs.has(job.id)) return
        if (job.status !== 'cancelled') {
          job.status = 'failed'
          job.error = String(error && error.message ? error.message : error)
          job.phase = null
          job.updatedAt = now()
          pushLog(job, 'error', 'Job failed', { error: job.error })
          try {
            persistJobSnapshot(job).catch(function () {})
          } catch (_) {}
        }
        pruneJobs()
      }
    })

    return job.id
  }

  function getJob (jobId) {
    const job = jobs.get(jobId)
    if (!job) {
      return null
    }
    // Return a shallow copy so callers cannot mutate internal state
    return {
      id: job.id,
      type: job.type,
      status: job.status,
      phase: job.phase,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      result: job.result,
      error: job.error,
      logs: job.logs.slice()
    }
  }

  function listJobs (options) {
    const all = Array.from(jobs.values())

    const typeFilter = options && options.type
    const statusFilter = options && options.status
    const types = Array.isArray(typeFilter) ? typeFilter : typeFilter ? [typeFilter] : null
    const statuses = Array.isArray(statusFilter) ? statusFilter : statusFilter ? [statusFilter] : null

    let filtered = all

    if (types && types.length) {
      filtered = filtered.filter(function (job) {
        return types.indexOf(job.type) !== -1
      })
    }

    if (statuses && statuses.length) {
      filtered = filtered.filter(function (job) {
        return statuses.indexOf(job.status) !== -1
      })
    }

    filtered.sort(function (a, b) {
      return b.createdAt - a.createdAt
    })

    const limit = options && typeof options.limit === 'number' && options.limit > 0
      ? options.limit
      : filtered.length

    const slice = filtered.slice(0, limit)

    return slice.map(function (job) {
      return {
        id: job.id,
        type: job.type,
        status: job.status,
        phase: job.phase,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        result: job.result,
        error: job.error,
        logs: job.logs.slice()
      }
    })
  }

  function cancelJob (jobId) {
    const job = jobs.get(jobId)
    if (!job) return
    if (job.status === 'pending' || job.status === 'running') {
      job.status = 'cancelled'
      job.phase = null
      job.updatedAt = now()
      pushLog(job, 'info', 'Job cancelled by user', { id: job.id, type: job.type })
      pruneJobs()
    }
  }

  function dispose () {
    sessionToken += 1
    jobs.clear()
    jobCounter = 0
  }

  if (typeof window !== 'undefined') {
    const api = {
      startJob,
      getJob,
      cancelJob,
      listJobs,
      dispose
    }
    window.AIJobManager = api
    window.AgentJobs = api
  }
})()

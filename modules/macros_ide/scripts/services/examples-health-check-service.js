(function () {
  /**
   * ExamplesHealthCheckService
   *
   * Batch runner for example macros with optional syntax/lint pre-check.
   *
   * Responsibilities:
   * - Enumerate examples from PluginState
   * - Run a lightweight syntax / best-practices check using existing debug tools when available
   * - Execute examples sequentially via MacroManager
   * - Track per-macro status and batch progress
   *
   * This is intentionally minimal in Phase 1 and can be extended to:
   * - Integrate with AgentJobs
   * - Surface richer recommendations from debug plugins
   */

  const DEFAULT_TIMEOUT_MS = 8000
  const HISTORY_KEY = 'examplesHealthCheck.history.v1'
  const HISTORY_MACRO_NAME = 'wrk_srv_examples.health.status'
  const HISTORY_MAX_RUNS = 20
  const AUDIT_POINTER_MACRO_NAME = 'wrk_srv_examples.audit.latest'

  function now () {
    return Date.now()
  }

  function createEmptyBatch () {
    return {
      id: null,
      createdAt: 0,
      status: 'idle',
      mode: 'audit',
      total: 0,
      completed: 0,
      failed: 0,
      cancelled: false,
      results: []
    }
  }

  const state = {
    currentBatch: createEmptyBatch(),
    currentTimeout: null,
    restored: false,
    historyRestored: false,
    history: [],
    currentReportId: null,
    currentReportLines: []
  }

  function log (level, message, data) {
    try {
      if (window.LogService && typeof window.LogService.logInfo === 'function') {
        const method = level === 'error' ? 'logError' : level === 'warn' ? 'logWarn' : 'logInfo'
        window.LogService[method]('ExamplesHealthCheck', message, data || {})
      } else {
        const prefix = '[ExamplesHealthCheck]'
        if (level === 'error') {
          console.error(prefix, message, data || {})
        } else if (level === 'warn') {
          console.warn(prefix, message, data || {})
        } else {
          console.log(prefix, message, data || {})
        }
      }
    } catch (_) {}
  }

  function logExamplesRunEnd (entry, details) {
    const info = details || {}
    try {
      const payload = {
        name: entry && entry.macroName ? entry.macroName : null,
        category: entry && entry.folderPath ? entry.folderPath : null,
        source: 'health-check',
        index: entry && typeof entry.index === 'number' ? entry.index : null,
        status: info.status,
        durationMs: info.durationMs,
        message: info.message || null
      }
      if (typeof info.timedOut === 'boolean') payload.timedOut = info.timedOut
      console.log('[ExamplesRun] end', payload)
    } catch (_) {}
  }

  function snapshotBatch () {
    const b = state.currentBatch
    return {
      id: b.id,
      createdAt: b.createdAt,
      status: b.status,
      mode: b.mode,
      total: b.total,
      completed: b.completed,
      failed: b.failed,
      cancelled: !!b.cancelled,
      results: Array.isArray(b.results) ? b.results.slice() : []
    }
  }

  function persistCurrentBatch () {
    try {
      if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return
      const snap = snapshotBatch()
      // Avoid persisting empty/idle batches
      if (!snap.id || snap.status === 'idle') return
      window.localStorage.setItem('examplesHealthCheck.lastBatch', JSON.stringify(snap))
    } catch (_) {}
  }

  function getMacroWorkspace () {
    if (typeof window === 'undefined') return null
    return window.MacroWorkspace || null
  }

  function extractHistorySnapshot (payload) {
    if (!payload || typeof payload !== 'object') return null
    const runs = Array.isArray(payload.runs) ? payload.runs : []
    const updatedAt = typeof payload.updatedAt === 'number' ? payload.updatedAt : 0
    return { runs, updatedAt }
  }

  function loadHistoryFromLocalStorage () {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      return extractHistorySnapshot(parsed)
    } catch (_) {
      return null
    }
  }

  function loadHistoryFromServiceMacro () {
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.readMacroSourceByName !== 'function') return null
    try {
      const src = macroWorkspace.readMacroSourceByName(HISTORY_MACRO_NAME)
      if (!src || typeof src.code !== 'string' || !src.code.trim()) return null
      const parsed = JSON.parse(src.code)
      if (!parsed || parsed.kind !== 'examples-health-status') return null
      return extractHistorySnapshot(parsed)
    } catch (_) {
      return null
    }
  }

  function persistHistorySnapshot (snapshot) {
    if (!snapshot || !Array.isArray(snapshot.runs)) return
    const payload = {
      kind: 'examples-health-status',
      version: 1,
      updatedAt: typeof snapshot.updatedAt === 'number' ? snapshot.updatedAt : now(),
      runs: snapshot.runs
    }
    try {
      if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify({
          updatedAt: payload.updatedAt,
          runs: payload.runs
        }))
      }
    } catch (_) {}

    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.writeMacroSourceByName !== 'function') {
      return
    }
    try {
      const code = JSON.stringify(payload, null, 2)
      const result = macroWorkspace.writeMacroSourceByName(HISTORY_MACRO_NAME, code)
      if (result && typeof result.then === 'function') {
        result.then(function () {}).catch(function () {})
      }
    } catch (_) {}
  }

  function restoreHistory () {
    if (state.historyRestored) return
    state.historyRestored = true
    state.history = []
    let chosen = null
    let localSnapshot = null
    let macroSnapshot = null
    try {
      localSnapshot = loadHistoryFromLocalStorage()
    } catch (_) {}
    try {
      macroSnapshot = loadHistoryFromServiceMacro()
    } catch (_) {}
    if (macroSnapshot && Array.isArray(macroSnapshot.runs) && macroSnapshot.runs.length) {
      chosen = macroSnapshot
      if (localSnapshot && typeof localSnapshot.updatedAt === 'number' && localSnapshot.updatedAt > macroSnapshot.updatedAt) {
        chosen = localSnapshot
      }
    } else if (localSnapshot && Array.isArray(localSnapshot.runs) && localSnapshot.runs.length) {
      chosen = localSnapshot
    }
    if (chosen && Array.isArray(chosen.runs)) {
      state.history = chosen.runs.slice(0, HISTORY_MAX_RUNS)
    }
  }

  function persistHistory () {
    const runs = Array.isArray(state.history) ? state.history.slice(0, HISTORY_MAX_RUNS) : []
    const snapshot = {
      runs,
      updatedAt: now()
    }
    persistHistorySnapshot(snapshot)
  }

  function resolveCategoryFilters (options) {
    const filterCategory = options && typeof options.filterCategory === 'string'
      ? options.filterCategory
      : null
    const filterCategories = options && Array.isArray(options.filterCategories)
      ? options.filterCategories.filter(function (v) { return typeof v === 'string' && v.trim() }).map(String)
      : null
    const filterSet = filterCategories && filterCategories.length
      ? new Set(filterCategories)
      : null
    const hasScopeFilter = !!filterCategory || (filterSet && filterSet.size)
    return { filterCategory, filterCategories, filterSet, hasScopeFilter }
  }

  function persistAuditPointerFromCurrentBatch (options) {
    try {
      const batch = state.currentBatch
      if (!batch || !batch.id) return
      const mode = batch.mode || (options && options.mode) || 'audit'
      // Only pin deliberate audits: mode === 'audit' and no category filters
      const filters = resolveCategoryFilters(options)
      const hasScopeFilter = filters.hasScopeFilter
      if (mode !== 'audit') return
      if (hasScopeFilter) return

      const payload = {
        kind: 'examples-health-audit-latest',
        version: 1,
        batchId: batch.id,
        createdAt: typeof batch.createdAt === 'number' ? batch.createdAt : now(),
        total: typeof batch.total === 'number' ? batch.total : 0,
        completed: typeof batch.completed === 'number' ? batch.completed : 0,
        failed: typeof batch.failed === 'number' ? batch.failed : 0
      }

      const macroWorkspace = getMacroWorkspace()
      if (!macroWorkspace || typeof macroWorkspace.writeMacroSourceByName !== 'function') {
        return
      }
      const code = JSON.stringify(payload, null, 2)
      const result = macroWorkspace.writeMacroSourceByName(AUDIT_POINTER_MACRO_NAME, code)
      if (result && typeof result.then === 'function') {
        result.then(function () {}).catch(function () {})
      }
      log('info', 'AuditPointer:update', {
        batchId: batch.id,
        mode,
        hasScopeFilter,
        total: payload.total,
        failed: payload.failed
      })
    } catch (_) {}
  }

  function makeBatchSummary (batch, options) {
    if (!batch || !batch.id) return null
    const mode = (batch && batch.mode) || (options && options.mode) || 'audit'
    const scope = {}
    if (options && typeof options.filterCategory === 'string') {
      scope.filterCategory = options.filterCategory
    }
    if (options && Array.isArray(options.filterCategories) && options.filterCategories.length) {
      scope.filterCategories = options.filterCategories.filter(function (v) { return typeof v === 'string' && v.trim() }).map(String)
    }
    const outcome = batch.status === 'cancelled'
      ? 'cancelled'
      : (batch.failed > 0 ? 'issues_found' : 'all_ok')
    return {
      id: batch.id,
      createdAt: typeof batch.createdAt === 'number' ? batch.createdAt : now(),
      total: typeof batch.total === 'number' ? batch.total : 0,
      completed: typeof batch.completed === 'number' ? batch.completed : 0,
      failed: typeof batch.failed === 'number' ? batch.failed : 0,
      mode,
      outcome,
      scope
    }
  }

  function updateHistoryFromCurrentBatch (options) {
    try {
      restoreHistory()
      const summary = makeBatchSummary(state.currentBatch, options || {})
      if (!summary) return
      if (!Array.isArray(state.history)) {
        state.history = []
      }
      state.history = state.history.filter(function (run) { return run && run.id !== summary.id })
      state.history.unshift(summary)
      if (state.history.length > HISTORY_MAX_RUNS) {
        state.history.length = HISTORY_MAX_RUNS
      }
      persistHistory()
    } catch (error) {
      log('warn', 'updateHistoryFromCurrentBatch failed', { message: error && error.message })
    }
  }

  function getReportMacroName (batchId) {
    return 'wrk_srv_examples.run.' + batchId
  }

  function resetCurrentReport (batchId) {
    state.currentReportId = batchId || null
    state.currentReportLines = []
  }

  function flushCurrentReport () {
    const batchId = state.currentReportId
    const lines = Array.isArray(state.currentReportLines) ? state.currentReportLines : []
    if (!batchId || !lines.length) return
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.writeMacroSourceByName !== 'function') return
    const name = getReportMacroName(batchId)
    try {
      const code = lines.join('\n')
      const result = macroWorkspace.writeMacroSourceByName(name, code)
      if (result && typeof result.then === 'function') {
        result.then(function () {}).catch(function () {})
      }
    } catch (_) {}
  }

  function appendReportLine (line) {
    if (!state.currentReportId || !line) return
    if (!Array.isArray(state.currentReportLines)) {
      state.currentReportLines = []
    }
    state.currentReportLines.push(String(line))
    flushCurrentReport()
  }

  function beginReportForBatch (batchId, meta) {
    try {
      resetCurrentReport(batchId)
      const headerPieces = []
      headerPieces.push('=== Examples Health Check batch ' + batchId + ' ===')
      if (meta && typeof meta.createdAt === 'number') {
        headerPieces.push('Started at: ' + new Date(meta.createdAt).toISOString())
      }
      if (meta && typeof meta.total === 'number') {
        headerPieces.push('Target examples: ' + meta.total)
      }
      if (meta && meta.scope) {
        const scopeParts = []
        if (meta.scope.filterCategory) scopeParts.push('category=' + meta.scope.filterCategory)
        if (Array.isArray(meta.scope.filterCategories) && meta.scope.filterCategories.length) {
          scopeParts.push('categories=[' + meta.scope.filterCategories.join(', ') + ']')
        }
        if (scopeParts.length) headerPieces.push('Scope: ' + scopeParts.join('; '))
      }
      state.currentReportLines.push(headerPieces.join(' | '))
      state.currentReportLines.push('')
      flushCurrentReport()
    } catch (_) {}
  }

  function appendEntryToReport (entry) {
    if (!state.currentReportId || !entry) return
    try {
      const parts = []
      const name = entry.folderPath ? (entry.folderPath + ' / ' + entry.macroName) : entry.macroName
      parts.push(name)
      parts.push('status=' + (entry.status || 'pending'))
      if (entry.syntaxStatus) parts.push('syntax=' + entry.syntaxStatus)
      if (entry.lintStatus) parts.push('lint=' + entry.lintStatus)
      if (typeof entry.durationMs === 'number') parts.push('durationMs=' + entry.durationMs)
      if (entry.errorMessage && entry.status === 'failed') parts.push('error=' + entry.errorMessage)
      appendReportLine('- ' + parts.join(' | '))
    } catch (_) {}
  }

  function finaliseReportForBatch (batch) {
    if (!state.currentReportId || !batch) return
    try {
      state.currentReportLines.push('')
      state.currentReportLines.push('Summary: status=' + batch.status + ', total=' + batch.total + ', completed=' + batch.completed + ', failed=' + batch.failed)
      flushCurrentReport()
    } catch (_) {}
  }

  function restoreLastBatch () {
    if (state.restored) return
    state.restored = true
    try {
      if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return
      const raw = window.localStorage.getItem('examplesHealthCheck.lastBatch')
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return
      state.currentBatch = {
        id: parsed.id || null,
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
        status: parsed.status || 'completed',
        total: typeof parsed.total === 'number' ? parsed.total : 0,
        completed: typeof parsed.completed === 'number' ? parsed.completed : 0,
        failed: typeof parsed.failed === 'number' ? parsed.failed : 0,
        cancelled: !!parsed.cancelled,
        results: Array.isArray(parsed.results) ? parsed.results.slice() : []
      }
    } catch (_) {}
  }

  function resolveExamplesArray () {
    const ps = window.pluginState
    if (!ps || typeof ps.getExamples !== 'function') {
      return []
    }
    try {
      return ps.getExamples() || []
    } catch (_) {
      return []
    }
  }

  function runLintForCode (code) {
    const result = {
      syntaxStatus: 'unknown',
      lintStatus: 'none',
      recommendation: null
    }

    if (!code || typeof code !== 'string') {
      result.syntaxStatus = 'unknown'
      return result
    }

    // 1) Fast syntax check using Function constructor as a coarse guard.
    //    This catches hard parse errors (missing braces, parentheses, etc.).
    try {
      // eslint-disable-next-line no-new, no-new-func
      new Function(code)
      result.syntaxStatus = 'syntax_ok'
    } catch (error) {
      result.syntaxStatus = 'syntax_error'
      const msg = error && (error.message || String(error))
      result.recommendation = msg ? 'Syntax error: ' + msg : 'Syntax error detected in example macro'
      return result
    }

    // 2) Best-practices lint pass using the existing linter plugin (if available).
    //    We call BestPracticesLinterPlugin.lintOnce(code) on a lightweight instance
    //    (no coordinator wiring, no editor markers) to get aggregated results and
    //    a top issue message for recommendations.
    try {
      const LinterClass = window.BestPracticesLinterPlugin
      if (typeof LinterClass === 'function') {
        const dummyCoordinator = {} // PluginBase only checks truthiness if initialize() is not called
        const dummyFlags = { isEnabled: () => true }
        const plugin = new LinterClass(dummyCoordinator, dummyFlags)
        if (plugin && typeof plugin.lintOnce === 'function') {
          const summary = plugin.lintOnce(code)
          if (summary && typeof summary.totalIssues === 'number' && summary.totalIssues > 0) {
            const errors = typeof summary.errors === 'number' ? summary.errors : 0
            const warnings = typeof summary.warnings === 'number' ? summary.warnings : 0
            if (errors > 0) {
              result.lintStatus = 'lint_error'
            } else if (warnings > 0) {
              result.lintStatus = 'lint_warning'
            }
            const top = Array.isArray(summary.topIssues) && summary.topIssues.length
              ? summary.topIssues[0]
              : null
            if (top && top.ruleId && top.message && !result.recommendation) {
              result.recommendation = '[' + top.ruleId + '] ' + top.message
            }
          }
        }
      }
    } catch (error) {
      log('warn', 'BestPracticesLinter lintOnce failed', { message: error && error.message })
    }

    return result
  }

  async function executeSingleExample (example, index, options) {
    const timeoutMs = typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS

    const entry = {
      macroName: example && example.name ? example.name : `Example ${index + 1}`,
      folderPath: example && example.category ? String(example.category) : 'Examples',
      index: index,
      syntaxStatus: 'unknown',
      lintStatus: 'none',
      syntaxRecommendation: null,
      status: 'pending',
      durationMs: null,
      errorMessage: null,
      errorStack: null
    }

    const code = typeof example?.value === 'string' ? example.value : ''
    const lintResult = runLintForCode(code)
    entry.syntaxStatus = lintResult.syntaxStatus
    entry.lintStatus = lintResult.lintStatus
    entry.syntaxRecommendation = lintResult.recommendation

    const includeLintWarnings = options && typeof options.includeLintWarnings === 'boolean'
      ? options.includeLintWarnings
      : true
    const includeLintErrors = options && typeof options.includeLintErrors === 'boolean'
      ? options.includeLintErrors
      : true

    const start = now()
    try {
      console.log('[ExamplesRun] start', {
        name: entry.macroName,
        category: entry.folderPath,
        source: 'health-check',
        index: entry.index,
        timestamp: start
      })
    } catch (_) {}

    // Skip execution if syntax is broken
    if (entry.syntaxStatus === 'syntax_error') {
      entry.status = 'skipped'
      entry.durationMs = 0
      logExamplesRunEnd(entry, { status: 'skipped', durationMs: entry.durationMs, message: entry.syntaxRecommendation || null })
      return entry
    }

    // Optionally skip execution when lint flags are present
    if (entry.lintStatus === 'lint_error' && !includeLintErrors) {
      entry.status = 'skipped'
      entry.durationMs = 0
      logExamplesRunEnd(entry, { status: 'skipped', durationMs: entry.durationMs, message: entry.syntaxRecommendation || null })
      return entry
    }
    if (entry.lintStatus === 'lint_warning' && !includeLintWarnings) {
      entry.status = 'skipped'
      entry.durationMs = 0
      logExamplesRunEnd(entry, { status: 'skipped', durationMs: entry.durationMs, message: entry.syntaxRecommendation || null })
      return entry
    }

    log('info', 'Example run:start', {
      name: entry.macroName,
      folderPath: entry.folderPath,
      index: entry.index,
      timeoutMs
    })
    let timedOut = false

    const timeoutPromise = new Promise((resolve) => {
      state.currentTimeout = setTimeout(() => {
        timedOut = true
        resolve(new Error('Timeout while executing example macro'))
      }, timeoutMs)
    })

    const runPromise = (async () => {
      try {
        if (window.macroManager && typeof window.macroManager.executeExampleMacro === 'function') {
          await window.macroManager.executeExampleMacro(example)
        } else {
          throw new Error('MacroManager.executeExampleMacro not available')
        }
        return null
      } catch (error) {
        return error || new Error('Unknown error while executing example macro')
      }
    })()

    const error = await Promise.race([runPromise, timeoutPromise])

    try {
      if (state.currentTimeout) {
        clearTimeout(state.currentTimeout)
      }
    } catch (_) {}
    state.currentTimeout = null

    const end = now()
    entry.durationMs = end - start

    logExamplesRunEnd(entry, {
      status: error || timedOut ? 'failed' : 'passed',
      timedOut,
      durationMs: entry.durationMs,
      message: error && (error.message || String(error)) || null
    })

    log('info', 'Example run:complete', {
      name: entry.macroName,
      folderPath: entry.folderPath,
      index: entry.index,
      status: error || timedOut ? 'failed' : 'passed',
      timedOut,
      durationMs: entry.durationMs,
      errorMessage: error && (error.message || String(error)) || null
    })

    if (timedOut && !error) {
      entry.status = 'failed'
      entry.errorMessage = 'Execution timed out'
      return entry
    }

    if (error) {
      entry.status = 'failed'
      try {
        entry.errorMessage = error && (error.message || String(error))
        entry.errorStack = error && error.stack ? String(error.stack) : null
      } catch (_) {
        entry.errorMessage = 'Unknown error'
      }
      return entry
    }

    entry.status = 'passed'
    return entry
  }

  async function runBatchInternal (options) {
    restoreLastBatch()
    restoreHistory()
    const examples = resolveExamplesArray()
    const batchId = 'examples-' + now()

    state.currentBatch = createEmptyBatch()
    state.currentBatch.id = batchId
    state.currentBatch.createdAt = now()
      state.currentBatch.status = 'running'
      state.currentBatch.mode = (options && typeof options.mode === 'string') ? options.mode : 'audit'
      // Apply optional category filter while preserving original indices
      const filtered = []
      const indexMap = []
      const filters = resolveCategoryFilters(options)
      const filterCategory = filters.filterCategory
      const filterCategories = filters.filterCategories
      const filterSet = filters.filterSet

      if (Array.isArray(examples) && examples.length) {
        for (let i = 0; i < examples.length; i += 1) {
          const ex = examples[i]
        const cat = ex && ex.category ? String(ex.category) : 'Examples'
        if (filterSet && filterSet.size) {
          if (!filterSet.has(cat)) continue
        } else if (filterCategory && cat !== filterCategory) {
          continue
        }
        filtered.push(ex)
        indexMap.push(i)
      }
    }

    state.currentBatch.total = filtered.length
    state.currentBatch.completed = 0
    state.currentBatch.failed = 0
    state.currentBatch.cancelled = false
    state.currentBatch.results = []

    log('info', 'Batch lifecycle:start', {
      id: batchId,
      mode: state.currentBatch.mode,
      total: state.currentBatch.total,
      filterCategory: filterCategory || null,
      filterCategories: filterCategories || null
    })

    log('info', 'Batch started', {
      id: batchId,
      total: state.currentBatch.total,
      filterCategory: filterCategory || null,
      filterCategories: filterCategories || null
    })

    try {
      if (typeof window !== 'undefined' && window.MacroRunProgress && typeof window.MacroRunProgress.start === 'function') {
        window.MacroRunProgress.start({
          taskId: 'examples-batch:' + batchId,
          kind: 'batch',
          source: 'examples-health-check',
          name: 'Examples Health Check',
          total: state.currentBatch.total,
          completed: 0,
          status: 'running',
          startedAt: state.currentBatch.createdAt
        })
      }
    } catch (_) {}

    beginReportForBatch(batchId, {
      createdAt: state.currentBatch.createdAt,
      total: state.currentBatch.total,
      scope: {
        filterCategory: filterCategory || null,
        filterCategories: filterCategories || null
      }
    })

    for (let i = 0; i < filtered.length; i += 1) {
      if (state.currentBatch.cancelled) {
        log('warn', 'Batch cancelled by user', { id: batchId, completed: state.currentBatch.completed })
        break
      }

      const example = filtered[i]
      const originalIndex = indexMap[i]
      const entry = await executeSingleExample(example, originalIndex, options || {})
      state.currentBatch.results.push(entry)
      state.currentBatch.completed += 1
      if (entry.status === 'failed') {
        state.currentBatch.failed += 1
      }
      appendEntryToReport(entry)
      try {
        if (typeof window !== 'undefined' && window.MacroRunProgress && typeof window.MacroRunProgress.progress === 'function') {
          window.MacroRunProgress.progress({
            taskId: 'examples-batch:' + batchId,
            kind: 'batch',
            source: 'examples-health-check',
            name: 'Examples Health Check',
            total: state.currentBatch.total,
            completed: state.currentBatch.completed,
            status: 'running',
            startedAt: state.currentBatch.createdAt
          })
        }
      } catch (_) {}
    }

    if (state.currentBatch.cancelled) {
      state.currentBatch.status = 'cancelled'
    } else if (state.currentBatch.failed > 0) {
      state.currentBatch.status = 'completed'
    } else {
      state.currentBatch.status = 'completed'
    }

    log('info', 'Batch finished', {
      id: batchId,
      status: state.currentBatch.status,
      total: state.currentBatch.total,
      completed: state.currentBatch.completed,
      failed: state.currentBatch.failed
    })

    log('info', 'Batch lifecycle:complete', {
      id: batchId,
      mode: state.currentBatch.mode,
      status: state.currentBatch.status,
      total: state.currentBatch.total,
      completed: state.currentBatch.completed,
      failed: state.currentBatch.failed,
      cancelled: !!state.currentBatch.cancelled
    })

    try {
      const batchDuration = state.currentBatch && state.currentBatch.createdAt
        ? now() - state.currentBatch.createdAt
        : null
      console.log('[ExamplesRun] batch', {
        id: batchId,
        status: state.currentBatch.status,
        total: state.currentBatch.total,
        completed: state.currentBatch.completed,
        failed: state.currentBatch.failed,
        cancelled: !!state.currentBatch.cancelled,
        durationMs: batchDuration
      })
    } catch (_) {}

    try {
      if (typeof window !== 'undefined' && window.MacroRunProgress && typeof window.MacroRunProgress.complete === 'function') {
        window.MacroRunProgress.complete({
          taskId: 'examples-batch:' + batchId,
          kind: 'batch',
          source: 'examples-health-check',
          name: 'Examples Health Check',
          total: state.currentBatch.total,
          completed: state.currentBatch.completed,
          status: state.currentBatch.status || 'completed',
          startedAt: state.currentBatch.createdAt
        })
      }
    } catch (_) {}

    persistCurrentBatch()
    updateHistoryFromCurrentBatch(options || {})
    persistAuditPointerFromCurrentBatch(options || {})
    finaliseReportForBatch(state.currentBatch)

    try {
      if (typeof window !== 'undefined' && state.currentBatch && state.currentBatch.failed > 0) {
        const message = state.currentBatch.failed === 1
          ? 'Examples Health Check found 1 issue. Open the Examples Health panel for details.'
          : `Examples Health Check found ${state.currentBatch.failed} issues. Open the Examples Health panel for details.`
        if (window.errorPopupManager && typeof window.errorPopupManager.showExecutionError === 'function') {
          window.errorPopupManager.showExecutionError({
            scope: 'examples-health-check',
            kind: 'summary',
            macroId: null,
            macroName: null,
            messageKey: null,
            fallbackMessage: message,
            timestamp: new Date().toISOString(),
            correlationId: null
          })
        } else if (window.MacroErrors && window.MacroErrors.ErrorHandler && typeof window.MacroErrors.ErrorHandler.showUserMessage === 'function') {
          window.MacroErrors.ErrorHandler.showUserMessage(message, 'error')
        } else if (window.ErrorHandler && typeof window.ErrorHandler.showUserMessage === 'function') {
          window.ErrorHandler.showUserMessage(message, 'error')
        } else if (typeof window.alert === 'function') {
          window.alert(message)
        }
      }
    } catch (_) {}

    return batchId
  }

  const ExamplesHealthCheckService = {
    /**
     * Start a new health check batch
     * @param {object} options
     * @param {number} [options.timeoutMs]
     * @returns {Promise<string>} batch id
     */
    async runBatch (options) {
      restoreLastBatch()
      return runBatchInternal(options || {})
    },

    /**
     * Cancel the current batch (best effort)
     */
    cancelBatch () {
      if (!state.currentBatch || state.currentBatch.status !== 'running') return
      state.currentBatch.cancelled = true
    },

    /**
     * Get current batch snapshot
     * @returns {object|null}
     */
    getCurrentBatch () {
      restoreLastBatch()
      if (!state.currentBatch || !state.currentBatch.id) return null
      return snapshotBatch()
    },

    /**
     * Get compact history of recent batches (from service macro / localStorage)
     * @returns {Array<object>}
     */
    getHistory () {
      restoreHistory()
      return Array.isArray(state.history) ? state.history.slice() : []
    }
  }

  if (typeof window !== 'undefined') {
    window.ExamplesHealthCheckService = ExamplesHealthCheckService
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExamplesHealthCheckService
  }
})()

(function () {
  /**
   * ExamplesRunReportService
   *
   * Reads Examples Health Check batch reports and exposes a structured model
   * plus a plain-text representation suitable for Monaco virtual documents.
   *
   * Primary sources:
   * - Service macros: wrk_srv_examples.run.<batchId>
   * - In-memory batch state via ExamplesHealthCheckService (fallback)
   */

  function getHealthCheckService () {
    if (typeof window === 'undefined') return null
    return window.ExamplesHealthCheckService || null
  }

  function getMacroWorkspace () {
    if (typeof window === 'undefined') return null
    return window.MacroWorkspace || null
  }

  function safeJsonParse (code) {
    if (!code || typeof code !== 'string') return null
    try {
      return JSON.parse(code)
    } catch (_) {
      return null
    }
  }

  function readReportMacro (batchId) {
    if (!batchId) return null
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.readMacroSourceByName !== 'function') return null
    const name = 'wrk_srv_examples.run.' + batchId
    try {
      const src = macroWorkspace.readMacroSourceByName(name)
      if (!src || typeof src.code !== 'string' || !src.code.trim()) return null
      return src.code
    } catch (_) {
      return null
    }
  }

  function loadLatestAuditPointer () {
    const macroWorkspace = (typeof window !== 'undefined' && window.MacroWorkspace) || null
    if (!macroWorkspace || typeof macroWorkspace.readMacroSourceByName !== 'function') return null
    try {
      const src = macroWorkspace.readMacroSourceByName('wrk_srv_examples.audit.latest')
      if (!src || typeof src.code !== 'string' || !src.code.trim()) return null
      const parsed = JSON.parse(src.code)
      if (!parsed || parsed.kind !== 'examples-health-audit-latest') return null
      if (!parsed.batchId || typeof parsed.batchId !== 'string') return null
      return parsed
    } catch (_) {
      return null
    }
  }

  function parseHeaderFromLine (line) {
    if (!line || typeof line !== 'string') return null
    const parts = line.split('|').map(function (p) { return p.trim() }).filter(Boolean)
    if (!parts.length) return null
    const first = parts[0]
    const match = /^=== Examples Health Check batch (.+) ===$/.exec(first)
    const id = match && match[1] ? match[1].trim() : null
    const meta = {
      id,
      source: 'health-check',
      startedAt: null,
      finishedAt: null,
      status: null,
      total: null,
      completed: null,
      failed: null,
      cancelled: null,
      scope: null
    }
    for (let i = 1; i < parts.length; i += 1) {
      const piece = parts[i]
      if (piece.indexOf('Started at:') === 0) {
        const raw = piece.slice('Started at:'.length).trim()
        if (raw) {
          const ts = Date.parse(raw)
          if (!Number.isNaN(ts)) meta.startedAt = ts
        }
      } else if (piece.indexOf('Target examples:') === 0) {
        const raw = piece.slice('Target examples:'.length).trim()
        const num = Number(raw)
        if (Number.isFinite(num)) meta.total = num
      } else if (piece.indexOf('Scope:') === 0) {
        meta.scope = piece.slice('Scope:'.length).trim() || null
      }
    }
    return meta
  }

  function parseSummaryFromLine (line, meta) {
    if (!line || typeof line !== 'string') return
    if (line.indexOf('Summary:') !== 0) return
    const rest = line.slice('Summary:'.length).trim()
    const parts = rest.split(',').map(function (p) { return p.trim() }).filter(Boolean)
    parseKeyValueParts(parts, 0, function (key, raw) {
      if (key === 'status') {
        meta.status = raw || null
      } else if (key === 'total') {
        const num = Number(raw)
        if (Number.isFinite(num)) meta.total = num
      } else if (key === 'completed') {
        const num = Number(raw)
        if (Number.isFinite(num)) meta.completed = num
      } else if (key === 'failed') {
        const num = Number(raw)
        if (Number.isFinite(num)) meta.failed = num
      }
    })
  }

  function parseKeyValueParts (parts, startIndex, handler) {
    const list = Array.isArray(parts) ? parts : []
    const start = typeof startIndex === 'number' && startIndex >= 0 ? startIndex : 0
    const fn = typeof handler === 'function' ? handler : null
    if (!fn) return
    for (let i = start; i < list.length; i += 1) {
      const piece = list[i]
      const eq = typeof piece === 'string' ? piece.indexOf('=') : -1
      if (eq === -1) continue
      const key = piece.slice(0, eq).trim()
      const raw = piece.slice(eq + 1).trim()
      fn(key, raw)
    }
  }

  function parseEntryFromLine (line) {
    if (!line || typeof line !== 'string') return null
    const trimmed = line.trim()
    if (!trimmed || trimmed.indexOf('- ') !== 0) return null
    const body = trimmed.slice(2)
    const parts = body.split('|').map(function (p) { return p.trim() }).filter(Boolean)
    if (!parts.length) return null
    const name = parts[0]
    const entry = {
      exampleId: name,
      name,
      category: null,
      source: 'health-check',
      status: 'pending',
      durationMs: null,
      message: null,
      syntaxStatus: null,
      lintStatus: null
    }
    parseKeyValueParts(parts, 1, function (key, raw) {
      if (key === 'status') {
        entry.status = raw || entry.status
      } else if (key === 'syntax') {
        entry.syntaxStatus = raw || null
      } else if (key === 'lint') {
        entry.lintStatus = raw || null
      } else if (key === 'durationMs') {
        const num = Number(raw)
        if (Number.isFinite(num)) entry.durationMs = num
      } else if (key === 'error') {
        entry.message = raw || null
      }
    })
    return entry
  }

  function applyStatusCounts (records, meta) {
    try {
      if (!Array.isArray(records) || !records.length || !meta) return
      let failedCount = 0
      let skippedCount = 0
      let completedCount = 0
      for (let i = 0; i < records.length; i += 1) {
        const r = records[i]
        if (!r) continue
        if (r.status === 'failed') failedCount += 1
        if (r.status === 'skipped') skippedCount += 1
        if (r.status === 'passed') completedCount += 1
      }
      if (meta.failed == null) meta.failed = failedCount
      meta.skipped = skippedCount
      if (meta.completed == null) {
        meta.completed = completedCount || records.length
      }
    } catch (_) {}
  }

  function parseReportText (batchId, code) {
    if (!code || typeof code !== 'string') return null
    const lines = code.split(/\r?\n/)
    if (!lines.length) return null
    let headerMeta = null
    const records = []
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (!headerMeta && line && line.trim()) {
        headerMeta = parseHeaderFromLine(line)
        continue
      }
      if (!headerMeta) continue
      if (line && line.indexOf('Summary:') === 0) {
        parseSummaryFromLine(line, headerMeta)
        continue
      }
      const entry = parseEntryFromLine(line)
      if (entry) records.push(entry)
    }
    if (!headerMeta) {
      headerMeta = {
        id: batchId || null,
        source: 'health-check',
        startedAt: null,
        finishedAt: null,
        status: null,
        total: null,
        completed: null,
        failed: null,
        cancelled: null,
        skipped: null,
        scope: null
      }
    }
    if (!headerMeta.id && batchId) {
      headerMeta.id = batchId
    }
    if (headerMeta.total == null) {
      headerMeta.total = records.length
    }
    applyStatusCounts(records, headerMeta)
    return {
      id: headerMeta.id || batchId || null,
      meta: headerMeta,
      records,
      rawText: code
    }
  }

  function formatRecordLine (rec) {
    if (!rec) return null
    const pieces = []
    pieces.push(rec.name || '')
    pieces.push('status=' + (rec.status || 'pending'))
    if (rec.syntaxStatus) pieces.push('syntax=' + rec.syntaxStatus)
    if (rec.lintStatus) pieces.push('lint=' + rec.lintStatus)
    if (typeof rec.durationMs === 'number') pieces.push('durationMs=' + rec.durationMs)
    if (rec.message && rec.status === 'failed') pieces.push('error=' + rec.message)
    return '- ' + pieces.join(' | ')
  }

  function appendRecordLines (lines, records) {
    if (!Array.isArray(lines) || !Array.isArray(records)) return
    records.forEach(function (rec) {
      const line = formatRecordLine(rec)
      if (line) lines.push(line)
    })
  }

  function normaliseFromBatchSnapshot (batch) {
    if (!batch || !batch.id) return null
    const results = Array.isArray(batch.results) ? batch.results : []
    const records = results.map(function (entry) {
      if (!entry) return null
      const folderPath = entry.folderPath || ''
      const macroName = entry.macroName || entry.name || ''
      const name = folderPath ? (folderPath + ' / ' + macroName) : macroName
      return {
        exampleId: name,
        name,
        category: folderPath || null,
        source: 'health-check',
        status: entry.status || 'pending',
        durationMs: typeof entry.durationMs === 'number' ? entry.durationMs : null,
        message: entry.errorMessage || entry.syntaxRecommendation || null,
        syntaxStatus: entry.syntaxStatus || null,
        lintStatus: entry.lintStatus || null
      }
    }).filter(Boolean)

    const meta = {
      id: batch.id,
      source: 'health-check',
      startedAt: typeof batch.createdAt === 'number' ? batch.createdAt : null,
      finishedAt: null,
      status: batch.status || null,
      total: typeof batch.total === 'number' ? batch.total : records.length,
      completed: typeof batch.completed === 'number' ? batch.completed : null,
      failed: typeof batch.failed === 'number' ? batch.failed : null,
      cancelled: !!batch.cancelled,
      skipped: null,
      scope: null
    }

    applyStatusCounts(records, meta)

    const headerLines = []
    headerLines.push('=== Examples Health Check batch ' + meta.id + ' ===')
    if (meta.startedAt) {
      headerLines.push('Started at: ' + new Date(meta.startedAt).toISOString())
    }
    if (typeof meta.total === 'number') {
      headerLines.push('Target examples: ' + meta.total)
    }
    const lines = []
    lines.push(headerLines.join(' | '))
    lines.push('')
    appendRecordLines(lines, records)
    lines.push('')
    lines.push('Summary: status=' + (meta.status || 'completed') + ', total=' + meta.total + ', completed=' + (meta.completed != null ? meta.completed : records.length) + ', failed=' + (meta.failed != null ? meta.failed : 0))

    return {
      id: meta.id,
      meta,
      records,
      rawText: lines.join('\n')
    }
  }

  const ExamplesRunReportService = {
    /**
     * Returns the last completed batch id from ExamplesHealthCheckService history.
     * @returns {string|null}
     */
    getLatestBatchId () {
      const svc = getHealthCheckService()
      let history = null

      if (svc && typeof svc.getHistory === 'function') {
        try {
          history = svc.getHistory()
        } catch (_) {
          history = null
        }
      }

      if (Array.isArray(history) && history.length) {
        let candidate = null
        for (let i = 0; i < history.length; i += 1) {
          const run = history[i]
          if (!run || typeof run.id !== 'string') continue
          if (run.mode === 'audit') {
            candidate = run
            break
          }
        }
        if (!candidate) {
          candidate = history[0]
        }
        try {
          console.log('[ExamplesRunReportService] getLatestBatchId:history', {
            batchId: candidate && candidate.id,
            mode: candidate && candidate.mode,
            total: candidate && candidate.total,
            failed: candidate && candidate.failed
          })
        } catch (_) {}
        return candidate && typeof candidate.id === 'string' ? candidate.id : null
      }

      // Fallback 1: compact status macro (wrk_srv_examples.health.status)
      try {
        const macroWorkspace = getMacroWorkspace()
        if (macroWorkspace && typeof macroWorkspace.readMacroSourceByName === 'function') {
          const src = macroWorkspace.readMacroSourceByName('wrk_srv_examples.health.status')
          const payload = src && typeof src.code === 'string' ? safeJsonParse(src.code) : null
          const runs = payload && Array.isArray(payload.runs) ? payload.runs : null
          if (runs && runs.length) {
            const first = runs[0]
            if (first && typeof first.id === 'string') {
              try {
                console.log('[ExamplesRunReportService] getLatestBatchId:status-macro', {
                  batchId: first.id,
                  total: first.total,
                  failed: first.failed
                })
              } catch (_) {}
              return first.id
            }
          }
        }
      } catch (_) {}

      // Fallback 2: audit pointer macro (wrk_srv_examples.audit.latest)
      const pointer = loadLatestAuditPointer()
      if (pointer && typeof pointer.batchId === 'string') {
        try {
          console.log('[ExamplesRunReportService] getLatestBatchId:pointer-fallback', { batchId: pointer.batchId })
        } catch (_) {}
        return pointer.batchId
      }

      try {
        console.log('[ExamplesRunReportService] getLatestBatchId:none')
      } catch (_) {}
      return null
    },

    /**
     * Returns a compact summary for the last pinned audit, if available.
     * @returns {{batchId:string, createdAt:number|null, total:number, completed:number, failed:number}|null}
     */
    getLatestAuditSummary () {
      const pointer = loadLatestAuditPointer()
      if (!pointer || typeof pointer.batchId !== 'string') return null
      return {
        batchId: pointer.batchId,
        createdAt: typeof pointer.createdAt === 'number' ? pointer.createdAt : null,
        total: typeof pointer.total === 'number' ? pointer.total : 0,
        completed: typeof pointer.completed === 'number' ? pointer.completed : 0,
        failed: typeof pointer.failed === 'number' ? pointer.failed : 0
      }
    },

    /**
     * Builds a structured model for the given batch id.
     * Attempts to parse the service macro first, then falls back to
     * the current batch snapshot when available for the same id.
     * @param {string} batchId
     * @returns {{id:string|null, meta:object, records:Array, rawText:string}|null}
     */
    getReportModel (batchId) {
      if (!batchId || typeof batchId !== 'string') return null
      const svc = getHealthCheckService()
      const targetId = batchId

      const code = readReportMacro(targetId)
      if (code) {
        const parsed = parseReportText(targetId, code)
        if (parsed) return parsed
      }

      if (!svc || typeof svc.getCurrentBatch !== 'function') return null
      let batch = null
      try {
        batch = svc.getCurrentBatch()
      } catch (_) {
        batch = null
      }
      if (!batch || !batch.id || batch.id !== targetId) return null
      return normaliseFromBatchSnapshot(batch)
    },

    /**
     * Formats the report model as plain text.
     * Currently returns rawText, optionally filtered to failures only
     * when the model has structured records.
     * @param {object} model
     * @param {object} [options]
     * @param {boolean} [options.failuresOnly]
     * @returns {string}
     */
    formatReportText (model, options) {
      if (!model) return ''
      const failuresOnly = options && options.failuresOnly === true
      if (!failuresOnly || !Array.isArray(model.records)) {
        return typeof model.rawText === 'string' && model.rawText.length
          ? model.rawText
          : ''
      }
      const records = model.records.filter(function (r) { return r && r.status && r.status !== 'passed' })
      if (!records.length) {
        return typeof model.rawText === 'string' && model.rawText.length
          ? model.rawText
          : ''
      }
      const meta = model.meta || {}
      const headerLines = []
      const id = meta.id || model.id || 'unknown'
      headerLines.push('=== Examples Health Check batch ' + id + ' (failures only) ===')
      if (meta.startedAt) {
        headerLines.push('Started at: ' + new Date(meta.startedAt).toISOString())
      }
      const lines = []
      lines.push(headerLines.join(' | '))
      lines.push('')
      appendRecordLines(lines, records)
      return lines.join('\n')
    }
  }

  if (typeof window !== 'undefined') {
    window.ExamplesRunReportService = ExamplesRunReportService
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExamplesRunReportService
  }
})()

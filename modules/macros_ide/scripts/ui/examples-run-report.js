(function () {
  /**
   * UI helper for opening Examples Run Report as a Monaco tab.
   *
   * Exposes:
   *   window.openExamplesRunReport(batchId|null)
   */

  function getReportService () {
    if (typeof window === 'undefined') return null
    return window.ExamplesRunReportService || null
  }

  function showUserMessage (message, level) {
    try {
      const handler = window.ErrorHandler || window.MacroErrors && window.MacroErrors.ErrorHandler
      if (handler && typeof handler.showUserMessage === 'function') {
        handler.showUserMessage(message, level)
      }
    } catch (_) {}
  }

  function getActiveEditor () {
    if (typeof window === 'undefined') return null
    const manager = window.monacoEditorManager
    if (manager && typeof manager.getEditor === 'function') {
      const editor = manager.getEditor()
      if (editor) return editor
    }
    const legacy = window.editor
    if (legacy && typeof legacy.getEditor === 'function') {
      try {
        const ed = legacy.getEditor()
        if (ed) return ed
      } catch (_) {}
    }
    return legacy || null
  }

  function tryOpenExampleFromName (displayName) {
    if (!displayName || typeof displayName !== 'string') return false
    if (typeof window === 'undefined') return false
    const ps = window.pluginState
    if (!ps || typeof ps.getExamples !== 'function') return false
    const examples = ps.getExamples() || []
    let index = -1
    for (let i = 0; i < examples.length; i += 1) {
      const ex = examples[i]
      if (!ex) continue
      const category = ex.category ? String(ex.category) : ''
      const name = ex.name ? String(ex.name) : ''
      const full = category ? (category + ' / ' + name) : name
      const bracket = category ? ('[' + category + '] ' + name) : name
      if (full === displayName || name === displayName || bracket === displayName) {
        index = i
        break
      }
    }
    if (index === -1) return false
    try {
      if (window.tabBar && typeof window.tabBar.openObject === 'function') {
        window.tabBar.openObject('example', index)
        return true
      }
      if (typeof window.handleExampleClick === 'function') {
        window.handleExampleClick(index)
        return true
      }
    } catch (_) {}
    return false
  }

  function openExampleFromReportSelection () {
    try {
      const editor = getActiveEditor()
      if (!editor || typeof editor.getSelection !== 'function' || typeof editor.getModel !== 'function') {
        console.warn('[ExamplesRunReport] Editor not available for selection navigation')
        return
      }
      const selection = editor.getSelection()
      if (!selection) return
      const model = editor.getModel()
      if (!model || typeof model.getLineContent !== 'function') return
      const lineNumber = selection.positionLineNumber || selection.startLineNumber || selection.endLineNumber
      const rawLine = model.getLineContent(lineNumber) || ''
      const line = rawLine.trim()
      if (!line) return
      // Expected formats:
      // - [Folder] name | status=...
      // - [Examples] something | status=...
      // Extract name portion before first pipe and after leading dash
      let working = line
      if (working.indexOf('- ') === 0) {
        working = working.slice(2).trim()
      }
      const pipeIndex = working.indexOf('|')
      const namePart = pipeIndex === -1 ? working : working.slice(0, pipeIndex)
      const displayName = namePart.trim()
      if (!displayName) return
      const ok = tryOpenExampleFromName(displayName)
      if (!ok) {
        showUserMessage('Could not locate example for "' + displayName + '" in Examples Explorer.', 'info')
      }
    } catch (error) {
      console.error('[ExamplesRunReport] Failed to open example from report selection', error)
    }
  }

  function openExamplesRunReportForBatchId (batchId, source) {
    try {
      const svc = getReportService()
      if (!svc || typeof svc.getReportModel !== 'function') {
        console.warn('[ExamplesRunReport] Service not available')
        return
      }
      const requestedId = batchId || null
      if (!requestedId) {
        try {
          console.log('[ExamplesRunReport] open: missing-batchId', { source: source || 'direct' })
        } catch (_) {}
        showUserMessage('No batch id provided for Examples Run Report.', 'info')
        return
      }

      const model = svc.getReportModel(requestedId)
      if (!model || !model.id) {
        try {
          console.log('[ExamplesRunReport] open: no-model', {
            requestedBatchId: requestedId,
            resolvedBatchId: null,
            source: source || 'direct'
          })
        } catch (_) {}
        showUserMessage('No Examples Health Check runs available for report.', 'info')
        return
      }
      const content = svc.formatReportText(model, {})
      if (!content) {
        console.warn('[ExamplesRunReport] Empty report content for batch', model.id)
        return
      }

      const tabBar = typeof window !== 'undefined' ? window.tabBar : null
      if (!tabBar || typeof tabBar.openObject !== 'function') {
        console.warn('[ExamplesRunReport] tabBar.openObject not available')
        return
      }

      const id = model.id
      const meta = model.meta || {}
      const status = meta.status || 'completed'
      const total = typeof meta.total === 'number' ? meta.total : null
      const failed = typeof meta.failed === 'number' ? meta.failed : null
      const parts = ['Examples batch-' + id]
      const detail = []
      if (total != null) detail.push('total ' + total)
      if (failed != null) detail.push('failed ' + failed)
      if (detail.length) parts.push('(' + detail.join(', ') + ')')
      const title = parts.join(' ')

      try {
        console.log('[ExamplesRunReport] open', {
          requestedBatchId: requestedId,
          resolvedBatchId: id,
          source: source || 'direct',
          total,
          failed,
          status
        })
      } catch (_) {}

      tabBar.openObject({
        type: 'examples-report',
        guid: String(id),
        index: 0,
        label: title,
        reportId: id,
        reportStatus: status,
        reportContent: content
      })
    } catch (error) {
      console.error('[ExamplesRunReport] Failed to open report tab', error)
      showUserMessage('Failed to open Examples Run Report tab.', 'error')
    }
  }

  function resolveLastAuditBatchId () {
    const svc = getReportService()
    const hasSvc = !!(svc && typeof svc.getLatestBatchId === 'function')

    // Prefer last interactive batch id from sidebar (current session)
    try {
      if (typeof window !== 'undefined' && window.__ExamplesHealthCheckLastInteractiveBatchId) {
        const id = window.__ExamplesHealthCheckLastInteractiveBatchId
        try {
          console.log('[ExamplesRunReport] resolveLastAuditBatchId:session', { batchId: id })
        } catch (_) {}
        return id
      }
    } catch (_) {}

    // Next: pinned audit pointer macro, if available
    if (svc && typeof svc.getLatestAuditSummary === 'function') {
      try {
        const summary = svc.getLatestAuditSummary()
        if (summary && summary.batchId) {
          try {
            console.log('[ExamplesRunReport] resolveLastAuditBatchId:pointer', {
              batchId: summary.batchId,
              total: summary.total,
              failed: summary.failed
            })
          } catch (_) {}
          return summary.batchId
        }
      } catch (_) {}
    }

    // Fallback: ask service for latest batch id from history (prefers audits)
    if (hasSvc) {
      try {
        const latest = svc.getLatestBatchId()
        if (latest) {
          try {
            console.log('[ExamplesRunReport] resolveLastAuditBatchId:history', { batchId: latest })
          } catch (_) {}
          return latest
        }
      } catch (_) {}
    }

    try {
      console.log('[ExamplesRunReport] resolveLastAuditBatchId:none', {
        hasReportService: hasSvc
      })
    } catch (_) {}

    showUserMessage('No audit report available yet. Run Examples Health Check at least once, then try again.', 'info')
    return null
  }

  function openExamplesRunReport (batchId) {
    try {
      const svc = getReportService()
      let targetId = batchId || null

      // When no explicit id is provided, fall back to the latest known batch
      if (!targetId && svc && typeof svc.getLatestBatchId === 'function') {
        try {
          targetId = svc.getLatestBatchId()
        } catch (_) {
          targetId = null
        }
      }

      if (!targetId) {
        // Mirror the behaviour of the explicit path when no batches exist
        try {
          console.log('[ExamplesRunReport] open: missing-batchId', { source: 'direct' })
        } catch (_) {}
        showUserMessage('No Examples Health Check runs available for report.', 'info')
        return
      }

      openExamplesRunReportForBatchId(targetId, 'direct')
    } catch (error) {
      console.error('[ExamplesRunReport] Failed to resolve batch id for openExamplesRunReport', error)
      showUserMessage('Failed to open Examples Run Report tab.', 'error')
    }
  }

  function openLastAuditExamplesRunReport () {
    const batchId = resolveLastAuditBatchId()
    if (!batchId) {
      try {
        console.log('[ExamplesRunReport] open:last-audit:no-pointer')
      } catch (_) {}
      return
    }
    try {
      console.log('[ExamplesRunReport] open:last-audit', { batchId })
    } catch (_) {}
    openExamplesRunReportForBatchId(batchId, 'last-audit')
  }

  if (typeof window !== 'undefined') {
    window.openExamplesRunReport = openExamplesRunReport
    window.openLastAuditExamplesRunReport = openLastAuditExamplesRunReport
    window.openExamplesRunReportForBatchId = openExamplesRunReportForBatchId
    window.openExampleFromReportSelection = openExampleFromReportSelection
  }
})()

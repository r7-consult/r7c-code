(function () {
  if (typeof window !== 'undefined' && window.__AIJobMonitorHandle) {
    try { window.AIJobMonitor = window.__AIJobMonitorHandle.api } catch (_) {}
    return
  }

  /**
   * ADR References:
   * - ADR-018-right-activity-bar
   * - ADR-069-ai-job-manager-architecture
   * - ADR-070-ai-job-monitor-right-pane-tool
   *
   * @fileoverview Right-pane AI Job Monitor panel.
   *
   * This module mounts a lightweight UI into the right pane to display:
   * - Live AI jobs from the current session (via AgentJobs / AIJobManager).
   * - Historic jobs from previous sessions stored in the technical macro
   *   `wrk_srv_ai.job.monitor`.
   */

  const POLL_INTERVAL_MS = 1000
  const IDLE_POLL_INTERVAL_MS = 5000
  const HIDDEN_POLL_INTERVAL_MS = 15000
  const MAX_HISTORIC_JOBS = 200
  const MAX_LOG_ROWS = 200
  const HISTORY_MACRO_NAME = 'wrk_srv_ai.job.monitor'

  const TYPE_LABELS = {
    'convert-vba': 'Convert VBA',
    'refactor-macro': 'Refactor Macro',
    'explain-macro': 'Explain Macro',
    'review-macro-quality': 'Review Macro Quality',
    'chat-vba-migration': 'Chat VBA Migration'
  }

  const STATUS_LABELS = {
    pending: 'Pending',
    running: 'Running',
    completed: 'Completed',
    failed: 'Failed',
    cancelled: 'Cancelled'
  }

  const state = {
    container: null,
    pollTimer: null,
    currentPollInterval: POLL_INTERVAL_MS,
    filters: {
      type: 'all',
      status: 'all'
    },
    liveJobs: [],
    historicJobs: [],
    historicLoaded: false,
    lastJobsSignature: null,
    selectedJobId: null,
    visibilityHandler: null,
    elements: {
      list: null,
      details: null,
      error: null,
      typeFilter: null,
      statusFilter: null
    }
  }

  function now () {
    return Date.now()
  }

  function getAgentJobs () {
    if (typeof window === 'undefined') return null
    return window.AgentJobs || window.AIJobManager || null
  }

  function getMacroWorkspace () {
    if (typeof window === 'undefined') return null
    return window.MacroWorkspace || null
  }

  function classifyJobTypeLabel (type) {
    if (!type) return 'Unknown'
    return TYPE_LABELS[type] || type
  }

  function classifyStatusLabel (status) {
    if (!status) return 'Unknown'
    return STATUS_LABELS[status] || status
  }

  function formatDuration (createdAt, updatedAt) {
    if (!createdAt || !updatedAt) return ''
    const ms = Math.max(0, updatedAt - createdAt)
    const seconds = Math.round(ms / 1000)
    if (seconds < 60) return seconds + 's'
    const minutes = Math.floor(seconds / 60)
    const rem = seconds % 60
    if (!rem) return minutes + 'm'
    return minutes + 'm ' + rem + 's'
  }

  function safeJsonParse (code) {
    if (!code || typeof code !== 'string') return null
    try {
      return JSON.parse(code)
    } catch (_) {
      return null
    }
  }

  function createSummaryFromJob (job) {
    if (!job) return null
    const payload = job.payload || {}
    let macroName = ''
    if (typeof payload.macroName === 'string' && payload.macroName.trim()) {
      macroName = payload.macroName.trim()
    } else if (job.result && job.result.input && typeof job.result.input.macroName === 'string') {
      macroName = job.result.input.macroName
    }

    let riskLevel = null
    let strategy = null
    if (job.result && job.result.risk && typeof job.result.risk.riskLevel === 'string') {
      riskLevel = job.result.risk.riskLevel
    }
    if (job.result && job.result.strategy && typeof job.result.strategy.strategy === 'string') {
      strategy = job.result.strategy.strategy
    } else if (job.result && job.result.conversion && job.result.conversion.metadata && typeof job.result.conversion.metadata.strategy === 'string') {
      strategy = job.result.conversion.metadata.strategy
    }

    let error = null
    if (job.error) {
      try {
        error = String(job.error).slice(0, 500)
      } catch (_) {
        error = 'unknown error'
      }
    }

    // Optional quality summary (convert-vba pipeline) – best-effort
    let quality = null
    if (job.result && job.result.quality) {
      const q = job.result.quality
      const api = q.apiUsageSummary || {}
      const cov = q.coverageSummary || {}
      quality = {
        linterIssues: typeof q.linterIssues === 'number' ? q.linterIssues : null,
        performanceGrade: typeof q.performanceGrade === 'string' ? q.performanceGrade : null,
        totalCalls: typeof api.totalCalls === 'number' ? api.totalCalls : null,
        uniqueAPIs: typeof api.uniqueAPIs === 'number' ? api.uniqueAPIs : null,
        coveragePercent: cov.coveragePercent != null ? cov.coveragePercent : null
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
        error: error,
        quality: quality
      },
      fromStore: false,
      logs: Array.isArray(job.logs) ? job.logs.slice() : []
    }
  }

  function tryLoadHistoricJobs () {
    if (state.historicLoaded && Array.isArray(state.historicJobs) && state.historicJobs.length) {
      return
    }

    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.readMacroSourceByName !== 'function') {
      // Macro workspace not ready yet; keep pending so we can retry on next poll
      return
    }

    try {
      const src = macroWorkspace.readMacroSourceByName(HISTORY_MACRO_NAME)
      if (!src || typeof src.code !== 'string' || !src.code.trim()) {
        // Macro not present yet or empty; keep pending so future jobs can create it
        return
      }
      const parsed = safeJsonParse(src.code)
      if (!parsed || typeof parsed !== 'object') {
        state.historicJobs = []
        return
      }
      const list = Array.isArray(parsed.jobs) ? parsed.jobs : []
      const trimmed = list.slice(-MAX_HISTORIC_JOBS)
      state.historicJobs = trimmed.map(function (entry) {
        const createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : now()
        const updatedAt = typeof entry.updatedAt === 'number' ? entry.updatedAt : createdAt
        return {
          id: entry.id,
          type: entry.type,
          status: entry.status,
          phase: entry.phase || null,
          createdAt,
          updatedAt,
          target: entry.target || { macroName: '', documentId: null },
          summary: entry.summary || { riskLevel: null, strategy: null, error: null },
          fromStore: true,
          logs: []
        }
      })
      state.historicLoaded = true
    } catch (_) {
      state.historicJobs = []
      // Keep historicLoaded false so we can retry if the macro is fixed later
    }
  }

  function getMergedJobs () {
    const map = Object.create(null)

    state.historicJobs.forEach(function (job) {
      if (!job || !job.id) return
      map[job.id] = job
    })

    state.liveJobs.forEach(function (live) {
      if (!live || !live.id) return
      const summary = createSummaryFromJob(live)
      map[live.id] = summary || {
        id: live.id,
        type: live.type,
        status: live.status,
        phase: live.phase,
        createdAt: live.createdAt,
        updatedAt: live.updatedAt,
        target: { macroName: '', documentId: null },
        summary: { riskLevel: null, strategy: null, error: null },
        fromStore: false,
        logs: Array.isArray(live.logs) ? live.logs.slice() : []
      }
    })

    const jobs = Object.keys(map).map(function (id) {
      return map[id]
    })

    jobs.sort(function (a, b) {
      return b.createdAt - a.createdAt
    })

    return jobs
  }

  function createJobsSignature (jobs) {
    if (!Array.isArray(jobs) || !jobs.length) return 'none'
    try {
      return jobs.map(function (job) {
        if (!job) return ''
        var id = job.id || ''
        var type = job.type || ''
        var status = job.status || ''
        var phase = job.phase || ''
        var updatedAt = job.updatedAt != null ? String(job.updatedAt) : ''
        return [id, type, status, phase, updatedAt].join(':')
      }).join('|')
    } catch (_) {
      return 'fallback'
    }
  }

  function applyFilters (jobs) {
    const typeFilter = state.filters.type
    const statusFilter = state.filters.status

    return jobs.filter(function (job) {
      if (!job) return false
      if (typeFilter && typeFilter !== 'all' && job.type !== typeFilter) {
        return false
      }
      if (statusFilter && statusFilter !== 'all' && job.status !== statusFilter) {
        return false
      }
      return true
    })
  }

  function renderEmptyState () {
    const listEl = state.elements.list
    const detailsEl = state.elements.details
    if (listEl) {
      listEl.innerHTML = '<div class="ai-job-monitor-empty">No AI jobs yet. Run a conversion, refactor, explain, or review action to see jobs here.</div>'
      try {
        listEl.firstElementChild && window.TestId?.setTestId?.(listEl.firstElementChild, 'ai-job-monitor-list-empty')
      } catch (_) {}
    }
    if (detailsEl) {
      detailsEl.innerHTML = '<div class="ai-job-monitor-details-empty">Select a job to see details and logs.</div>'
      try {
        detailsEl.firstElementChild && window.TestId?.setTestId?.(detailsEl.firstElementChild, 'ai-job-monitor-details-empty')
      } catch (_) {}
    }
  }

  function renderJobs (options) {
    const force = options && options.force === true
    const listEl = state.elements.list
    const detailsEl = state.elements.details
    const errorEl = state.elements.error

    if (!listEl || !detailsEl) return

    const merged = getMergedJobs()
    const jobsSignature = createJobsSignature(merged) + '#type=' + state.filters.type + '#status=' + state.filters.status

    if (!force && jobsSignature === state.lastJobsSignature) {
      return
    }

    state.lastJobsSignature = jobsSignature

    const jobs = applyFilters(merged)

    if (!jobs.length) {
      renderEmptyState()
      if (errorEl) errorEl.textContent = ''
      return
    }

    listEl.innerHTML = ''

    jobs.forEach(function (job) {
      const row = document.createElement('div')
      row.className = 'ai-job-monitor-row'
      const rowKey = window.TestId?.toKebab?.(job.id) || 'unknown'
      window.TestId?.setTestId?.(row, `ai-job-monitor-row-${rowKey}`)
      if (job.id === state.selectedJobId) {
        row.classList.add('selected')
      }

      const typeSpan = document.createElement('span')
      typeSpan.className = 'ai-job-monitor-cell type'
      typeSpan.textContent = classifyJobTypeLabel(job.type)
      row.appendChild(typeSpan)

      const targetSpan = document.createElement('span')
      targetSpan.className = 'ai-job-monitor-cell target'
      const macroName = job.target && job.target.macroName ? job.target.macroName : ''
      targetSpan.textContent = macroName || '—'
      row.appendChild(targetSpan)

      const statusSpan = document.createElement('span')
      statusSpan.className = 'ai-job-monitor-cell status status-' + String(job.status || '').toLowerCase()
      window.TestId?.setTestId?.(statusSpan, 'ai-job-monitor-row-status')
      statusSpan.textContent = classifyStatusLabel(job.status)
      row.appendChild(statusSpan)

      const phaseSpan = document.createElement('span')
      phaseSpan.className = 'ai-job-monitor-cell phase'
      phaseSpan.textContent = job.phase || ''
      row.appendChild(phaseSpan)

      const timeSpan = document.createElement('span')
      timeSpan.className = 'ai-job-monitor-cell time'
      timeSpan.textContent = formatDuration(job.createdAt, job.updatedAt)
      row.appendChild(timeSpan)

      if (job.fromStore) {
        const badge = document.createElement('span')
        badge.className = 'ai-job-monitor-cell badge'
        badge.textContent = 'Past session'
        row.appendChild(badge)
      }

      row.addEventListener('click', function () {
        state.selectedJobId = job.id
        renderJobs({ force: true })
        renderDetails(job)
      })

      listEl.appendChild(row)
    })

    const selected = jobs.find(function (job) {
      return job && job.id === state.selectedJobId
    }) || jobs[0]

    state.selectedJobId = selected ? selected.id : null
    if (selected) {
      renderDetails(selected)
    } else if (detailsEl) {
      detailsEl.innerHTML = '<div class="ai-job-monitor-details-empty">Select a job to see details and logs.</div>'
    }
  }

  function renderDetails (job) {
    const detailsEl = state.elements.details
    if (!detailsEl) return

    const createdText = job.createdAt ? new Date(job.createdAt).toLocaleString() : ''
    const updatedText = job.updatedAt ? new Date(job.updatedAt).toLocaleString() : ''
    const macroName = job.target && job.target.macroName ? job.target.macroName : ''
    const summary = job.summary || {}

    let riskLine = ''
    if (summary.riskLevel) {
      riskLine = 'Risk: ' + summary.riskLevel
    }

    let strategyLine = ''
    if (summary.strategy) {
      strategyLine = 'Strategy: ' + summary.strategy
    }

    let qualityLines = []
    if (summary.quality) {
      const q = summary.quality
      if (typeof q.linterIssues === 'number') {
        qualityLines.push('Linter issues: ' + q.linterIssues)
      }
      if (typeof q.performanceGrade === 'string' && q.performanceGrade) {
        qualityLines.push('Performance grade: ' + q.performanceGrade)
      }
      if (typeof q.totalCalls === 'number' && q.totalCalls >= 0) {
        qualityLines.push('API calls: ' + q.totalCalls +
          (typeof q.uniqueAPIs === 'number' && q.uniqueAPIs >= 0
            ? ' (unique APIs: ' + q.uniqueAPIs + ')'
            : ''))
      }
      if (q.coveragePercent != null) {
        qualityLines.push('Coverage: ' + q.coveragePercent + '%')
      }
    }

    let errorBlock = ''
    if (summary.error) {
      errorBlock = '<div class="ai-job-monitor-error-block"><strong>Error:</strong> ' + escapeHtml(summary.error) + '</div>'
    }

    var logs = Array.isArray(job.logs) ? job.logs : []
    if (logs.length > 200) {
      logs = logs.slice(logs.length - 200)
    }

    const logsHtml = (logs.length)
      ? logs.map(function (log) {
        const ts = log.ts ? new Date(log.ts).toLocaleTimeString() : ''
        const lvl = log.level || 'info'
        const msg = typeof log.message === 'string' ? log.message : JSON.stringify(log.message)
        return '<div class="ai-job-monitor-log-row ai-job-monitor-log-' + escapeAttr(lvl) + '">' +
          '<span class="ts">' + escapeHtml(ts) + '</span>' +
          '<span class="level">' + escapeHtml(lvl.toUpperCase()) + '</span>' +
          '<span class="msg">' + escapeHtml(msg) + '</span>' +
        '</div>'
      }).join('')
      : '<div class="ai-job-monitor-logs-empty">No logs captured for this job.</div>'

    const canCancel = job.status === 'pending' || job.status === 'running'

    detailsEl.innerHTML =
      '<div class="ai-job-monitor-details-header">' +
        '<div><strong>Job ID:</strong> ' + escapeHtml(job.id || '') + '</div>' +
        '<div><strong>Type:</strong> ' + escapeHtml(classifyJobTypeLabel(job.type)) + '</div>' +
        '<div><strong>Status:</strong> ' + escapeHtml(classifyStatusLabel(job.status)) + '</div>' +
        '<div><strong>Phase:</strong> ' + escapeHtml(job.phase || '') + '</div>' +
        '<div><strong>Macro:</strong> ' + escapeHtml(macroName || '—') + '</div>' +
        '<div><strong>Started:</strong> ' + escapeHtml(createdText || '—') + '</div>' +
        '<div><strong>Last update:</strong> ' + escapeHtml(updatedText || '—') + '</div>' +
        (riskLine ? '<div>' + escapeHtml(riskLine) + '</div>' : '') +
        (strategyLine ? '<div>' + escapeHtml(strategyLine) + '</div>' : '') +
        (qualityLines.length
          ? '<div><strong>Quality:</strong> ' + escapeHtml(qualityLines.join(' • ')) + '</div>'
          : '') +
      '</div>' +
      errorBlock +
      '<div class="ai-job-monitor-actions">' +
        (canCancel
          ? '<button type="button" class="btn-standard btn-small" data-action="cancel" data-testid="ai-job-monitor-cancel-btn">Cancel job</button>'
          : ''
        ) +
        '<button type="button" class="btn-standard btn-small" data-action="copy-json" data-testid="ai-job-monitor-copy-json-btn">Copy JSON</button>' +
      '</div>' +
      '<div class="ai-job-monitor-logs">' + logsHtml + '</div>'

    try {
      const header = detailsEl.querySelector('.ai-job-monitor-details-header')
      const actions = detailsEl.querySelector('.ai-job-monitor-actions')
      const logs = detailsEl.querySelector('.ai-job-monitor-logs')
      window.TestId?.setTestId?.(header, 'ai-job-monitor-details-header')
      window.TestId?.setTestId?.(actions, 'ai-job-monitor-actions')
      window.TestId?.setTestId?.(logs, 'ai-job-monitor-logs')
      const logRows = detailsEl.querySelectorAll('.ai-job-monitor-log-row')
      logRows.forEach(function (node, index) {
        window.TestId?.setTestId?.(node, `ai-job-monitor-log-row-${index}`)
      })
    } catch (_) {}

    const cancelBtn = detailsEl.querySelector('[data-action="cancel"]')
    if (cancelBtn) {
      cancelBtn.addEventListener('click', function () {
        const agentJobs = getAgentJobs()
        if (!agentJobs || typeof agentJobs.cancelJob !== 'function') return
        try {
          agentJobs.cancelJob(job.id)
        } catch (_) {}
      })
    }

    const copyBtn = detailsEl.querySelector('[data-action="copy-json"]')
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        const snapshot = {
          id: job.id,
          type: job.type,
          status: job.status,
          phase: job.phase,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          target: job.target || null,
          summary: job.summary || null,
          fromStore: job.fromStore === true,
          logs: Array.isArray(job.logs) ? job.logs : []
        }
        let text = ''
        try {
          text = JSON.stringify(snapshot, null, 2)
        } catch (e) {
          text = String(e && e.message ? e.message : 'Unable to serialise job')
        }
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(function () {})
          } else {
            const tmp = document.createElement('textarea')
            tmp.style.position = 'fixed'
            tmp.style.opacity = '0'
            tmp.value = text
            document.body.appendChild(tmp)
            tmp.select()
            try { document.execCommand('copy') } catch (_) {}
            document.body.removeChild(tmp)
          }
        } catch (_) {}
      })
    }
  }

  function escapeHtml (value) {
    return String(value || '').replace(/[&<>]/g, function (ch) {
      if (ch === '&') return '&amp;'
      if (ch === '<') return '&lt;'
      if (ch === '>') return '&gt;'
      return ch
    })
  }

  function escapeAttr (value) {
    return escapeHtml(value).replace(/"/g, '&quot;')
  }

  function refreshJobs () {
    const agentJobs = getAgentJobs()
    const errorEl = state.elements.error

    // Attempt to load historic jobs lazily; this allows us to detect the
    // technical macro once macros and MacroWorkspace are fully initialised.
    try {
      tryLoadHistoricJobs()
    } catch (_) {}

    if (!agentJobs || typeof agentJobs.listJobs !== 'function') {
      if (errorEl) {
        errorEl.textContent = 'AI Job Manager is unavailable. Run an AI action to initialise it.'
      }
      state.liveJobs = []
      renderJobs()
      return
    }

    try {
      const list = agentJobs.listJobs({ limit: 200 }) || []
      const live = Array.isArray(list) ? list : []
      // Clamp logs per job to avoid unbounded growth
      live.forEach(function (job) {
        if (Array.isArray(job.logs) && job.logs.length > MAX_LOG_ROWS) {
          job.logs = job.logs.slice(job.logs.length - MAX_LOG_ROWS)
        }
      })
      state.liveJobs = live
      if (errorEl) errorEl.textContent = ''
    } catch (e) {
      if (errorEl) {
        errorEl.textContent = 'Failed to load jobs: ' + String(e && e.message ? e.message : e || 'unknown')
      }
      state.liveJobs = []
    }
    renderJobs()
    // Adjust polling cadence based on active jobs and visibility
    try {
      const hasActive = state.liveJobs.some(function (job) {
        return job && (job.status === 'pending' || job.status === 'running')
      })
      const hidden = typeof document !== 'undefined' && document.hidden
      const targetInterval = hidden
        ? HIDDEN_POLL_INTERVAL_MS
        : (hasActive ? POLL_INTERVAL_MS : IDLE_POLL_INTERVAL_MS)
      if (state.pollTimer && state.currentPollInterval !== targetInterval) {
        stopPolling()
        startPolling(targetInterval)
      }

      // If container is no longer connected to the DOM, stop polling entirely
      if (state.container && !state.container.isConnected) {
        stopPolling()
      }
    } catch (_) {}
  }

  function startPolling (intervalMs) {
    const delay = Number(intervalMs) || POLL_INTERVAL_MS
    if (state.pollTimer) return
    state.currentPollInterval = delay
    state.pollTimer = window.setInterval(refreshJobs, delay)
  }

  function stopPolling () {
    if (!state.pollTimer) return
    try {
      window.clearInterval(state.pollTimer)
    } catch (_) {}
    state.pollTimer = null
  }

  function buildFilters (container) {
    const wrapper = document.createElement('div')
    wrapper.className = 'ai-job-monitor-filters'
    window.TestId?.setTestId?.(wrapper, 'ai-job-monitor-filters')

    const errorEl = document.createElement('div')
    errorEl.className = 'ai-job-monitor-error'
    state.elements.error = errorEl

    const typeLabel = document.createElement('label')
    typeLabel.textContent = 'Type:'
    typeLabel.className = 'ai-job-monitor-filter-label'

    const typeSelect = document.createElement('select')
    typeSelect.className = 'vscode-select ai-job-monitor-filter-select'
    window.TestId?.setTestId?.(typeSelect, 'ai-job-monitor-filter-type')
    ;[
      { value: 'all', label: 'All' },
      { value: 'convert-vba', label: classifyJobTypeLabel('convert-vba') },
      { value: 'refactor-macro', label: classifyJobTypeLabel('refactor-macro') },
      { value: 'explain-macro', label: classifyJobTypeLabel('explain-macro') },
      { value: 'review-macro-quality', label: classifyJobTypeLabel('review-macro-quality') },
      { value: 'chat-vba-migration', label: classifyJobTypeLabel('chat-vba-migration') }
    ].forEach(function (opt) {
      const option = document.createElement('option')
      option.value = opt.value
      option.textContent = opt.label
      typeSelect.appendChild(option)
    })
    typeSelect.value = state.filters.type
    typeSelect.addEventListener('change', function () {
      state.filters.type = typeSelect.value
      renderJobs()
    })

    const statusLabel = document.createElement('label')
    statusLabel.textContent = 'Status:'
    statusLabel.className = 'ai-job-monitor-filter-label'

    const statusSelect = document.createElement('select')
    statusSelect.className = 'vscode-select ai-job-monitor-filter-select'
    window.TestId?.setTestId?.(statusSelect, 'ai-job-monitor-filter-status')
    ;[
      { value: 'all', label: 'All' },
      { value: 'pending', label: classifyStatusLabel('pending') },
      { value: 'running', label: classifyStatusLabel('running') },
      { value: 'completed', label: classifyStatusLabel('completed') },
      { value: 'failed', label: classifyStatusLabel('failed') },
      { value: 'cancelled', label: classifyStatusLabel('cancelled') }
    ].forEach(function (opt) {
      const option = document.createElement('option')
      option.value = opt.value
      option.textContent = opt.label
      statusSelect.appendChild(option)
    })
    statusSelect.value = state.filters.status
    statusSelect.addEventListener('change', function () {
      state.filters.status = statusSelect.value
      renderJobs()
    })

    wrapper.appendChild(typeLabel)
    wrapper.appendChild(typeSelect)
    wrapper.appendChild(statusLabel)
    wrapper.appendChild(statusSelect)
    wrapper.appendChild(errorEl)

    state.elements.typeFilter = typeSelect
    state.elements.statusFilter = statusSelect

    container.appendChild(wrapper)

    // ADR-023: custom dropdown overlay for selects inside right pane to avoid
    // native popup issues (Linux/Wayland, iframe host). We cannot reuse the
    // internal __attachCustomPicker helper directly, so we apply a minimal
    // inline variant here.
    try {
      const host = document.getElementById('vscode-right-pane') || container
      const attachPicker = function (selectEl) {
        if (!selectEl || !host) return
        if (selectEl.__aiJobMonitorPickerBound) return
        selectEl.__aiJobMonitorPickerBound = true
        const openPicker = function (byKeyboard) {
          const id = 'picker-ai-job-monitor-' + (selectEl.name || selectEl.id || 'select')
          const existing = document.getElementById(id)
          if (existing) {
            try { existing.__cleanup?.() } catch (_) {}
            try { existing.remove() } catch (_) {}
          }
          const hostRect = host.getBoundingClientRect()
          const rect = selectEl.getBoundingClientRect()
          const picker = document.createElement('div')
          picker.id = id
          picker.className = 'settings-dropdown'
          picker.dataset.owner = 'ai-job-monitor'
          try {
            const owner = selectEl?.name || selectEl?.id || 'select'
            window.TestId?.setTestId?.(picker, `ai-job-monitor-picker-${owner}`)
          } catch (_) {}
          picker.style.position = 'absolute'
          picker.style.left = `${Math.max(0, rect.left - hostRect.left)}px`
          picker.style.top = `${Math.max(0, rect.bottom - hostRect.top + 4)}px`
          picker.style.minWidth = `${Math.max(rect.width, 180)}px`
          picker.style.maxHeight = '220px'
          picker.style.overflowY = 'auto'
          picker.style.background = 'var(--color-bg-primary, #1f1f1f)'
          picker.style.color = 'var(--color-text-primary, #d4d4d4)'
          picker.style.border = '1px solid var(--color-border-default, #3c3c3c)'
          picker.style.borderRadius = '6px'
          picker.style.boxShadow = '0 8px 24px rgba(0,0,0,0.4)'
          picker.style.zIndex = '3000'
          picker.style.padding = '4px'
          const list = document.createElement('div')
          list.setAttribute('role', 'listbox')
          try {
            const owner = selectEl?.name || selectEl?.id || 'select'
            window.TestId?.setTestId?.(list, `ai-job-monitor-picker-list-${owner}`)
          } catch (_) {}
          list.style.display = 'flex'
          list.style.flexDirection = 'column'
          list.style.gap = '2px'
          picker.appendChild(list)

          Array.from(selectEl.options || []).forEach(function (opt) {
            const item = document.createElement('div')
            item.setAttribute('role', 'option')
            item.tabIndex = 0
            item.textContent = opt.textContent || opt.value
            try {
              const owner = selectEl?.name || selectEl?.id || 'select'
              const value = window.TestId?.toKebab?.(opt.value) || 'option'
              window.TestId?.setTestId?.(item, `ai-job-monitor-picker-option-${owner}-${value}`)
            } catch (_) {}
            item.style.padding = '6px 10px'
            item.style.borderRadius = '4px'
            item.style.cursor = 'pointer'
            const commit = function () {
              try {
                selectEl.value = opt.value
                selectEl.dispatchEvent(new Event('change', { bubbles: true }))
              } catch (_) {}
              try { picker.__cleanup?.() } catch (_) {}
              try { picker.remove() } catch (_) {}
            }
            item.addEventListener('click', commit)
            item.addEventListener('keydown', function (e) {
              if (e.key === 'Enter') commit()
            })
            list.appendChild(item)
          })

          host.appendChild(picker)

          const onOutside = function (e) {
            if (!picker.contains(e.target)) {
              try { picker.__cleanup?.() } catch (_) {}
              try { picker.remove() } catch (_) {}
            }
          }
          const onKey = function (e) {
            if (e.key === 'Escape') {
              try { picker.__cleanup?.() } catch (_) {}
              try { picker.remove() } catch (_) {}
            }
          }
          window.addEventListener('mousedown', onOutside, true)
          window.addEventListener('keydown', onKey, true)
          picker.__cleanup = function () {
            try { window.removeEventListener('mousedown', onOutside, true) } catch (_) {}
            try { window.removeEventListener('keydown', onKey, true) } catch (_) {}
          }

          if (byKeyboard) {
            const first = list.querySelector('[role="option"]')
            try { first && first.focus && first.focus() } catch (_) {}
          }
        }

        selectEl.addEventListener('mousedown', function (e) {
          e.preventDefault()
          e.stopPropagation()
          openPicker(false)
        }, true)
        selectEl.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
            e.preventDefault()
            e.stopPropagation()
            openPicker(true)
          }
        })
      }

      attachPicker(typeSelect)
      attachPicker(statusSelect)
    } catch (_) {}
  }

  function mount (container) {
    if (!container) return
    state.container = container
    container.innerHTML = ''

    const root = document.createElement('div')
    root.className = 'ai-job-monitor-root'
    window.TestId?.setTestId?.(root, 'ai-job-monitor-root')
    container.appendChild(root)

    buildFilters(root)

    const body = document.createElement('div')
    body.className = 'ai-job-monitor-body'
    window.TestId?.setTestId?.(body, 'ai-job-monitor-body')

    const list = document.createElement('div')
    list.className = 'ai-job-monitor-list'
    window.TestId?.setTestId?.(list, 'ai-job-monitor-list')
    body.appendChild(list)

    const details = document.createElement('div')
    details.className = 'ai-job-monitor-details'
    window.TestId?.setTestId?.(details, 'ai-job-monitor-details')
    body.appendChild(details)

    root.appendChild(body)

    state.elements.list = list
    state.elements.details = details
    state.selectedJobId = null

    try {
      tryLoadHistoricJobs()
    } catch (_) {}
    renderJobs()

    try {
      if (!state.visibilityHandler && typeof document !== 'undefined' && document.addEventListener) {
        state.visibilityHandler = function () {
          refreshJobs()
        }
        document.addEventListener('visibilitychange', state.visibilityHandler)
      }
    } catch (_) {}

    startPolling(POLL_INTERVAL_MS)
  }

  function dispose () {
    stopPolling()
    try {
      if (state.visibilityHandler && typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('visibilitychange', state.visibilityHandler)
      }
    } catch (_) {}
    state.visibilityHandler = null
    try {
      if (typeof document !== 'undefined' && document.querySelectorAll) {
        document.querySelectorAll('.settings-dropdown[data-owner="ai-job-monitor"]').forEach((picker) => {
          try { picker.__cleanup?.() } catch (_) {}
          try { picker.remove() } catch (_) {}
        })
      }
    } catch (_) {}
    if (state.container) {
      try {
        state.container.innerHTML = ''
      } catch (_) {}
    }
    state.container = null
    state.liveJobs = []
    state.historicJobs = []
    state.selectedJobId = null
    state.elements = {
      list: null,
      details: null,
      error: null,
      typeFilter: null,
      statusFilter: null
    }
  }

  if (typeof window !== 'undefined') {
    try { window.AIJobMonitor?.dispose?.() } catch (_) {}

    const api = { mount, dispose }
    window.AIJobMonitor = api
    window.__AIJobMonitorHandle = {
      api,
      dispose () {
        try { api.dispose() } catch (_) {}
      }
    }
  }
})()

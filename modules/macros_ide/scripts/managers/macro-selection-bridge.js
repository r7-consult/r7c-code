(function () {
  /**
   * MacroSelectionBridge
   *
   * Lightweight bridge between the OnlyOffice SDK integration layer and
   * the MacroWorkspace selection helpers. This module periodically samples
   * the host selection via the OnlyOfficeIntegration facade (if available)
   * and stores a compact snapshot on window.__macroSelectionSnapshot.
   *
   * Agent tools can then consume this snapshot synchronously via
   * MacroWorkspace.getSelectionSummary() without needing direct access to
   * Api.* in the IDE frame.
   *
   * This bridge is best-effort and safe to ignore when the SDK is not
   * initialised or selection is unavailable.
   */

  var POLL_INTERVAL_MS = 5000
  var MAX_SAMPLE_ROWS = 20
  var MAX_SAMPLE_COLS = 20
  var MAX_CELL_CHARS = 200

  if (typeof window !== 'undefined' && window.__MacroSelectionBridgeHandle) {
    try { window.__MacroSelectionBridgeHandle.start() } catch (_) {}
    return
  }

  var state = {
    running: false,
    timer: null,
    token: 0
  }

  function getSdkIntegrationManager () {
    return typeof window !== 'undefined' ? window.sdkIntegrationManager || null : null
  }

  function getIntegration () {
    var mgr = getSdkIntegrationManager()
    if (!mgr || typeof mgr.getIntegration !== 'function') return null
    try {
      return mgr.getIntegration()
    } catch (_) {
      return null
    }
  }

  function clampCell (value) {
    if (typeof value === 'string' && value.length > MAX_CELL_CHARS) {
      return value.slice(0, MAX_CELL_CHARS)
    }
    return value
  }

  function columnToNumber (letters) {
    if (!letters) return 0
    var text = String(letters).toUpperCase()
    var out = 0
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i)
      if (code < 65 || code > 90) return 0
      out = out * 26 + (code - 64)
    }
    return out
  }

  function parseA1Range (text) {
    if (!text || typeof text !== 'string') return null
    var cleaned = text.trim()
    var bang = cleaned.lastIndexOf('!')
    if (bang !== -1) cleaned = cleaned.slice(bang + 1)
    cleaned = cleaned.replace(/\$/g, '')
    var m = /^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/.exec(cleaned)
    if (!m) return null
    var c1 = columnToNumber(m[1])
    var r1 = Number(m[2])
    var c2 = columnToNumber(m[3] || m[1])
    var r2 = Number(m[4] || m[2])
    if (!c1 || !c2 || !Number.isFinite(r1) || !Number.isFinite(r2)) return null
    return {
      rowCount: Math.abs(r2 - r1) + 1,
      columnCount: Math.abs(c2 - c1) + 1
    }
  }

  function normaliseSelection (raw) {
    if (!raw || typeof raw !== 'object') return null

    var sheetName = ''
    var range = null
    var values = null
    var rowCount = 0
    var columnCount = 0
    var truncated = false

    if (typeof raw.sheetName === 'string') {
      sheetName = raw.sheetName
    }

    if (typeof raw.range === 'string' && raw.range.trim()) {
      range = raw.range.trim()
    }

    if (Array.isArray(raw.values)) {
      values = raw.values
    }

    if (range) {
      var parsed = parseA1Range(range)
      if (parsed) {
        rowCount = parsed.rowCount
        columnCount = parsed.columnCount
      }
    }

    if ((!rowCount || !columnCount) && values && values.length) {
      rowCount = values.length
      if (Array.isArray(values[0])) {
        columnCount = values[0].length
      }
    }

    if (values && values.length) {
      var sample = []
      var limitRows = Math.min(values.length, MAX_SAMPLE_ROWS)
      for (var r = 0; r < limitRows; r++) {
        var row = values[r]
        if (!Array.isArray(row)) {
          sample.push([])
          continue
        }
        sample.push(row.slice(0, MAX_SAMPLE_COLS).map(clampCell))
      }
      truncated = values.length > MAX_SAMPLE_ROWS || (columnCount && columnCount > MAX_SAMPLE_COLS)
      values = sample
    }

    return {
      sheetName: sheetName,
      range: range,
      values: values,
      rowCount: rowCount,
      columnCount: columnCount,
      truncated: truncated
    }
  }

  async function pollSelectionOnce (token) {
    var integration = getIntegration()
    if (!integration || typeof integration.getSelection !== 'function') {
      return
    }

    try {
      var raw = await integration.getSelection()
      if (!state.running || state.token !== token) return
      var snapshot = normaliseSelection(raw)
      if (!snapshot) return

      if (typeof window !== 'undefined') {
        window.__macroSelectionSnapshot = snapshot
      }
    } catch (_) {
      // Silent failure; bridge is best-effort only
    }
  }

  function clearTimer () {
    if (typeof window === 'undefined') return
    if (state.timer) {
      try { window.clearTimeout(state.timer) } catch (_) {}
      state.timer = null
    }
    try { window.__macroSelectionBridgeTimer = null } catch (_) {}
  }

  function scheduleNext (token) {
    if (typeof window === 'undefined') return
    if (!state.running || state.token !== token) return
    clearTimer()
    try {
      state.timer = window.setTimeout(function () {
        tick(token)
      }, POLL_INTERVAL_MS)
      window.__macroSelectionBridgeTimer = state.timer
    } catch (_) {}
  }

  function tick (token) {
    if (!state.running || state.token !== token) return
    pollSelectionOnce(token).finally(function () {
      scheduleNext(token)
    })
  }

  function start () {
    if (typeof window === 'undefined') return
    if (state.running) return
    state.running = true
    state.token += 1
    tick(state.token)
  }

  function stop () {
    state.running = false
    state.token += 1
    clearTimer()
  }

  function dispose () {
    stop()
    try { window.__macroSelectionSnapshot = null } catch (_) {}
  }

  if (typeof window !== 'undefined') {
    window.__MacroSelectionBridgeHandle = {
      start: start,
      stop: stop,
      dispose: dispose
    }
    try { start() } catch (_) {}
  }
})()

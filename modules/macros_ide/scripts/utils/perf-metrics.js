;(function (root) {
  if (!root || typeof performance === 'undefined') {
    return
  }

  function p95 (arr) {
    if (!Array.isArray(arr) || arr.length === 0) return 0
    const sorted = arr.slice().sort((a, b) => a - b)
    const idx = Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))
    return sorted[idx]
  }

  function collectDurationsByName (name, sinceIndexMap) {
    const all = performance.getEntriesByType('measure') || []
    const list = all.filter(e => e.name === name)
    const start = sinceIndexMap.get(name) || 0
    const slice = list.slice(start)
    sinceIndexMap.set(name, start + slice.length)
    return slice.map(e => e.duration).filter(Number.isFinite)
  }

  function startPerfBudgetMonitor (budgets = {}, intervalMs = 5000) {
    const seen = new Map()
    const handle = {
      timer: null,
      stop () { if (this.timer) { try { clearInterval(this.timer) } catch (_) {} this.timer = null } }
    }
    const loop = () => {
      try {
        Object.keys(budgets).forEach((name) => {
          const limit = Number(budgets[name])
          if (!Number.isFinite(limit) || limit <= 0) return
          const durations = collectDurationsByName(name, seen)
          if (!durations.length) return
          const value = p95(durations)
          if (value > limit) {
            try { root.LogService?.logWarn('Perf', 'budget', { name, p95: Math.round(value), limit }) } catch (_) {}
            try { console.warn('[PerfBudget]', name, 'p95=', Math.round(value), 'limit=', limit) } catch (_) {}
          } else {
            try { root.LogService?.logInfo('Perf', 'budget-ok', { name, p95: Math.round(value), limit }) } catch (_) {}
          }
          // Keep only last 200 durations per mark to prevent growth
          try {
            if (performance.clearMeasures && typeof performance.clearMeasures === 'function') {
              // optional: clear older entries by name if too many
              const entries = performance.getEntriesByName(name, 'measure')
              if (entries.length > 400) performance.clearMeasures(name)
            }
          } catch (_) {}
        })
      } catch (_) {}
    }
    try { handle.timer = setInterval(loop, Math.max(1000, intervalMs)) } catch (_) {}
    return handle
  }

  const api = { startPerfBudgetMonitor }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.PerfMetrics = api
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))


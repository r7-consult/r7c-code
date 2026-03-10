;(function () {
  if (typeof window === 'undefined') return
  const root = window
  const accessor = root.astAccessor
  if (!accessor || typeof accessor.parseApiCalls !== 'function') {
    return
  }

  function log (category, message, payload) {
    try {
      const svc = root.LogService
      if (svc && typeof svc.logInfo === 'function') {
        svc.logInfo(category || 'ASTPerf', message, payload || null)
        return
      }
    } catch (_) {}
    try {
      console.log('[ASTPerf]', message, payload || '')
    } catch (_) {}
  }

  function runAstPerfSmokeTests () {
    const samples = [
      {
        name: 'small',
        source: 'function main(){ Api.GetActiveSheet().GetRange("A1").SetValue(1); }'
      },
      {
        name: 'medium',
        source: Array.from({ length: 200 }).map((_, i) => `Api.GetActiveSheet().GetRange("A${i + 1}").SetValue(${i});`).join('\n')
      },
      {
        name: 'large',
        source: Array.from({ length: 2000 }).map((_, i) => `Api.GetActiveSheet().GetRange("A${i + 1}").SetValue(${i});`).join('\n')
      }
    ]

    const results = []
    samples.forEach((sample) => {
      const t0 = performance?.now ? performance.now() : Date.now()
      let ok = true
      let calls = 0
      try {
        const res = accessor.parseApiCalls(sample.source, { force: true })
        calls = Array.isArray(res.apiCalls) ? res.apiCalls.length : 0
      } catch (error) {
        ok = false
        log('ASTPerf', `parseApiCalls failed for ${sample.name}`, { error: String(error && error.message ? error.message : error) })
      }
      const dt = (performance?.now ? performance.now() : Date.now()) - t0
      results.push({ name: sample.name, durationMs: Math.round(dt), apiCalls: calls, ok })
    })

    const cacheSize = typeof accessor.getCacheSize === 'function' ? accessor.getCacheSize() : null
    log('ASTPerf', 'runAstPerfSmokeTests completed', { results, cacheSize })
    return { results, cacheSize }
  }

  function reportParserCache () {
    const size = typeof accessor.getCacheSize === 'function' ? accessor.getCacheSize() : null
    log('ASTPerf', 'reportParserCache', { cacheSize: size })
    return size
  }

  root.runAstPerfSmokeTests = runAstPerfSmokeTests
  root.reportParserCache = reportParserCache
})()


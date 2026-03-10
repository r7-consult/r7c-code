;(function () {
  const DEFAULT_FLAG = 'VBA_EXTRACTION_WORKER'
  const DEFAULT_TIMEOUT_MS = 20000

  class VBAExtractionWorkerHost {
    #worker = null
    #pending = new Map()
    #url = null

    constructor (options = {}) {
      // WASM-only: always point at the WASM worker
      this.#url = options.workerUrl || 'modules/macros_ide/scripts/workers/vba-extractor-wasm.worker.js'
    }

    ensureWorker () {
      if (this.#worker) return this.#worker
      try {
        this.#worker = new Worker(this.#url)
      } catch (e) {
        // Fallback: try to construct absolute URL from current location
        const abs = new URL(this.#url, window.location.href).toString()
        this.#worker = new Worker(abs)
      }
      this.#worker.onmessage = (e) => this.#handleMessage(e)
      this.#worker.onerror = (err) => {
        console.warn('[VBAExtractionWorkerHost] Worker error', err?.message || err)
      }
      return this.#worker
    }

    dispose () {
      for (const record of this.#pending.values()) {
        try { clearTimeout(record.timer) } catch (_) {}
        try { record.signal?.removeEventListener?.('abort', record.onAbort) } catch (_) {}
        try { record.reject?.(new Error('disposed')) } catch (_) {}
      }
      if (this.#worker) {
        try { this.#worker.postMessage({ type: 'dispose' }) } catch (_) {}
        try { this.#worker.terminate() } catch (_) {}
        this.#worker = null
      }
      this.#pending.clear()
    }

    async extract (bytes, opts = {}) {
      const ff = window.featureFlagService
      const flagName = opts.flagName || DEFAULT_FLAG
      const forceWorker = opts.forceWorker === true
      const transfer = opts.transfer !== false
      const enabled = forceWorker || (ff?.isEnabled?.(flagName) === true)
      if (!enabled) {
        // WASM-only: if worker is disabled, treat as no extraction
        throw new Error('[VBAExtractionWorkerHost] VBA WASM worker disabled by feature flag')
      }

      const w = this.ensureWorker()
      const jobId = (crypto?.randomUUID?.() || String(Date.now()) + Math.random().toString(36).slice(2))
      const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : DEFAULT_TIMEOUT_MS

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.cancel(jobId, new Error('VBA extraction timed out'))
        }, Math.max(1000, timeoutMs))

        const record = {
          resolve, reject,
          timer,
          onProgress: typeof opts.onProgress === 'function' ? opts.onProgress : null,
          onAbort: null,
          signal: null
        }
        this.#pending.set(jobId, record)

        const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
        const engineMode = opts.engineMode || (window.SettingsStore?.getState?.()?.vbaDecoderEngine) || window.__VBA_DECODER_ENGINE || 'wasm'
        const fileTypeCode = typeof opts.fileTypeCode === 'number' ? opts.fileTypeCode : undefined
        try {
          const msgPayload = { bytes: u8, timeoutMs, engineMode }
          if (fileTypeCode !== undefined) msgPayload.fileTypeCode = fileTypeCode
          const payload = { type: 'start', jobId, payload: msgPayload }
          if (transfer) {
            w.postMessage(payload, [u8.buffer])
          } else {
            w.postMessage(payload)
          }
        } catch (err) {
          clearTimeout(timer)
          this.#pending.delete(jobId)
          reject(err)
        }

        // Hook AbortSignal if provided
        const sig = opts.signal
        if (sig && typeof sig.addEventListener === 'function') {
          const abortHandler = () => this.cancel(jobId, new Error('aborted'))
          try { sig.addEventListener('abort', abortHandler, { once: true }) } catch (_) {}
          record.onAbort = abortHandler
          record.signal = sig
        }
      })
    }

	    cancel (jobId, error) {
	      try { this.#worker?.postMessage({ type: 'cancel', jobId }) } catch (_) {}
	      const p = this.#pending.get(jobId)
	      if (!p) return
      clearTimeout(p.timer)
      this.#pending.delete(jobId)
      try { p.signal?.removeEventListener?.('abort', p.onAbort) } catch (_) {}
      p.onAbort = null
      p.signal = null
      const err = error instanceof Error ? error : new Error(error || 'cancelled')
	      p.reject?.(err)
	    }

	    #finalizePending (jobId) {
	      const p = this.#pending.get(jobId)
	      if (!p) return null
	      clearTimeout(p.timer)
	      this.#pending.delete(jobId)
	      try { p.signal?.removeEventListener?.('abort', p.onAbort) } catch (_) {}
	      p.onAbort = null
	      p.signal = null
	      return p
	    }

	    #handleMessage (e) {
	      const { jobId, type, payload, error } = e.data || {}
	      if (!jobId) return
	      const p = this.#pending.get(jobId)
      if (!p) return

	      if (type === 'progress') {
	        try { p.onProgress?.(payload) } catch (_) {}
	        return
	      }
	      if (type === 'error') {
	        const pending = this.#finalizePending(jobId)
	        pending?.reject?.(new Error(error || 'worker error'))
	        return
	      }
	      if (type === 'result') {
	        const pending = this.#finalizePending(jobId)
	        pending?.resolve?.(payload?.modules || [])
	      }
	    }
	  }

  // Expose singleton WASM host
  if (typeof window !== 'undefined') {
    window.VBAExtractionWorkerHost = VBAExtractionWorkerHost
    if (!window.vbaExtractionWasmWorkerHost) {
      window.vbaExtractionWasmWorkerHost = new VBAExtractionWorkerHost({
        workerUrl: 'modules/macros_ide/scripts/workers/vba-extractor-wasm.worker.js'
      })
    }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { VBAExtractionWorkerHost }
  }
})()

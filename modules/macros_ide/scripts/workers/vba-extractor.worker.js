/*
 * Dedicated worker to extract VBA modules from vbaProject.bin without blocking UI.
 * It relies on importScripts to load the existing extractor implementation.
 * Messages:
 *  - { type: 'start', jobId, payload: { bytes: ArrayBuffer|Uint8Array } }
 *  - { type: 'cancel', jobId }
 * Responses:
 *  - { type: 'progress', jobId, percent }
 *  - { type: 'result', jobId, payload: { modules } }
 *  - { type: 'error', jobId, error }
 */

	// Load extractor into worker global scope
	try {
	  // Path is relative to this worker file
	  importScripts('./job-worker-utils.js')
	  importScripts('../utils/vba-logger.js')
	  importScripts('../utils/vba-extractor.js')
	  importScripts('../utils/ovba-decoder-reference.js')
	} catch (e) {
	  // Fallback: try absolute path (when worker is relocated)
	  try {
	    importScripts('modules/macros_ide/scripts/workers/job-worker-utils.js')
	    importScripts('modules/macros_ide/scripts/utils/vba-logger.js')
	    importScripts('modules/macros_ide/scripts/utils/vba-extractor.js')
	    importScripts('modules/macros_ide/scripts/utils/ovba-decoder-reference.js')
	  } catch (err) {
	    // If still failing, emit early error on first message
	    self.__vbaExtractorImportError = String(err && err.message ? err.message : err)
	  }
	}

	self.__hashToHex = (buf) => Array.prototype.map.call(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('')
	async function hashText(text) {
  try {
    const enc = new TextEncoder()
    const data = enc.encode(String(text || ''))
    if (self.crypto && self.crypto.subtle && self.crypto.subtle.digest) {
      const buf = await self.crypto.subtle.digest('SHA-256', data)
      return self.__hashToHex(buf)
    }
  } catch (_) {}
  // Fallback non-crypto hash
  let h1 = 0x811c9dc5 >>> 0 // FNV-1a
  for (let i = 0; i < (text || '').length; i++) {
    h1 ^= (text.charCodeAt(i) & 0xff)
    h1 = (h1 * 0x01000193) >>> 0
  }
	  return ('00000000' + h1.toString(16)).slice(-8)
	}

	function cleanupExtractorBridge () {
	  try { delete self.__VBA_PROGRESS } catch (_) {}
	  try { delete self.__VBA_SHOULD_CANCEL } catch (_) {}
	}

	self.JobWorkerUtils?.installJobWorker({
	  onCancel: cleanupExtractorBridge,
	  onDispose: cleanupExtractorBridge,
	  onStart: async ({ jobId, payload, job, post }) => {
	    if (!self.VBAExtractor) {
	      const reason = self.__vbaExtractorImportError || 'VBAExtractor not available in worker'
	      throw new Error(reason)
	    }

	    const bytes = payload && (payload.bytes || payload.arrayBuffer || payload.raw)
	    if (!bytes) throw new Error('No bytes payload provided')

	    const timeoutMs = (payload && typeof payload.timeoutMs === 'number') ? payload.timeoutMs : 0
	    const deadline = timeoutMs > 0 ? (Date.now() + Math.max(1000, timeoutMs)) : 0

	    // Bridge extractor-side progress to host
	    self.__VBA_PROGRESS = (p) => post(jobId, 'progress', p)
	    self.__VBA_SHOULD_CANCEL = () => job.cancelled || (deadline && Date.now() > deadline)
	    if (payload && payload.engineMode) self.__VBA_DECODER_ENGINE = payload.engineMode

	    // Coarse progress: start → decode → complete
	    post(jobId, 'progress', { stage: 'start', percent: 5 })
	    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
	    post(jobId, 'progress', { stage: 'decode', percent: 15 })

	    try {
	      const t0 = Date.now()
	      const modules = self.VBAExtractor.extractFromVbaProjectBin(u8) || []
	      const dt = Date.now() - t0

	      if (job.cancelled) return

	      const report = {
	        decoderVersion: modules[0]?.decoderVersion || 'unknown',
	        totalModules: modules.length,
	        durationMs: dt,
	        modules: []
	      }
	      for (let i = 0; i < modules.length; i++) {
	        const m = modules[i]
	        let hash = 'n/a'
	        try { hash = await hashText(m.code) } catch (_) {}
	        report.modules.push({ name: m.name, codePage: m.codePage, length: (m.code || '').length, hash })
	      }

	      post(jobId, 'progress', { stage: 'complete', percent: 100, durationMs: dt, totalModules: modules.length })
	      return { modules, report }
	    } finally {
	      cleanupExtractorBridge()
	    }
	  }
	})

(function () {
  function safeStringifyError (error) {
    try {
      if (error && typeof error.message === 'string') return error.message
      return String(error)
    } catch (_) {
      return 'Unknown error'
    }
  }

  function createPost (workerScope) {
    return (jobId, type, payload) => {
      workerScope.postMessage({ jobId, type, ...(payload ? { payload } : {}) })
    }
  }

  function createPostError (workerScope) {
    return (jobId, error) => {
      workerScope.postMessage({ jobId, type: 'error', error: safeStringifyError(error) })
    }
  }

  function installJobWorker (options) {
    const opts = options || {}
    const workerScope = (typeof self !== 'undefined') ? self : this
    const jobs = new Map()
    const post = createPost(workerScope)
    const postError = createPostError(workerScope)
    const onStart = typeof opts.onStart === 'function' ? opts.onStart : null
    const onCancel = typeof opts.onCancel === 'function' ? opts.onCancel : null
    const onDispose = typeof opts.onDispose === 'function' ? opts.onDispose : null

    workerScope.onmessage = async (e) => {
      const msg = e && e.data ? e.data : {}
      const { type, jobId, payload } = msg

      if (type === 'dispose' || type === 'shutdown') {
        jobs.clear()
        try { onDispose?.() } catch (_) {}
        return
      }

      if (!jobId) return

      if (type === 'cancel') {
        const job = jobs.get(jobId)
        if (job) {
          job.cancelled = true
          jobs.delete(jobId)
          try { onCancel?.(jobId, job) } catch (_) {}
          post(jobId, 'error', { message: 'cancelled' })
        }
        return
      }

      if (type !== 'start' || !onStart) return

      const job = { cancelled: false }
      jobs.set(jobId, job)

      try {
        const result = await onStart({ jobId, payload, job, post, postError })
        if (job.cancelled) return
        jobs.delete(jobId)
        if (result !== undefined) {
          post(jobId, 'result', result)
        }
      } catch (error) {
        jobs.delete(jobId)
        postError(jobId, error)
      }
    }
  }

  const api = {
    installJobWorker
  }

  if (typeof self !== 'undefined') {
    self.JobWorkerUtils = self.JobWorkerUtils || {}
    if (!self.JobWorkerUtils.installJobWorker) {
      self.JobWorkerUtils.installJobWorker = installJobWorker
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()

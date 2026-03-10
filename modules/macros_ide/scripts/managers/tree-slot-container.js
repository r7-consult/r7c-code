(function (root) {
  class TreeSlotContainer {
    constructor (options = {}) {
      this.#slots = new Map()
      this.#listeners = new Map()
      this.#saveTimers = new Map()
      this.#oversizeWarningSlots = new Set()

      const resolvedStorage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null)
      this.#storage = this.#validateStorage(resolvedStorage) ? resolvedStorage : null

      const config = options.config || {}
      this.#config = {
        autoLoad: options.autoLoad !== undefined ? !!options.autoLoad : config.autoLoad !== undefined ? !!config.autoLoad : true,
        debounceMs: this.#sanitizeNumber(options.debounceMs ?? config.debounceMs, 500, 0),
        // Allow tests and callers to configure very small payload limits when
        // needed; production defaults still use a 100KB fallback.
        maxPayloadBytes: this.#sanitizeNumber(options.maxPayloadBytes ?? config.maxPayloadBytes, 1024 * 100, 0)
      }
    }

    initializeSlot (slotId, options = {}) {
      const safeId = this.#normalizeSlotId(slotId)
      if (!safeId || this.#slots.has(safeId)) return

      const metadata = this.#normalizeMetadata(options.metadata, {
        expanded: [],
        selected: null,
        filter: '',
        loaded: false,
        disabled: false,
        disabledReason: null,
        disabledFlag: null,
        disabledSince: null
      })

      this.#slots.set(safeId, {
        id: safeId,
        data: options.initialData ?? null,
        metadata,
        config: Object.assign({
          lazy: false,
          dataSource: null,
          renderer: null
        }, options.config || {}),
        active: false,
        createdAt: new Date().toISOString(),
        updatedAt: null
      })

      const shouldAutoLoad = options.autoLoad !== false && this.#config.autoLoad !== false
      if (shouldAutoLoad) {
        this.loadSlot(safeId)
      }
    }

    hasSlot (slotId) {
      const safeId = this.#normalizeSlotId(slotId)
      if (!safeId) return false
      return this.#slots.has(safeId)
    }

    getSlotIds () {
      return Array.from(this.#slots.keys())
    }

    getSlot (slotId) {
      const safeId = this.#normalizeSlotId(slotId)
      if (!safeId) return null
      return this.#slots.get(safeId) || null
    }

    getSlotData (slotId) {
      return this.getSlot(slotId)?.data ?? null
    }

    setSlotData (slotId, data) {
      const slot = this.getSlot(slotId)
      if (!slot) return
      const wasLoaded = !!slot.metadata?.loaded
      slot.data = data
      slot.metadata.loaded = true
      slot.updatedAt = new Date().toISOString()
      this.#emit(slot.id, 'data', slot)
      if (!wasLoaded) {
        this.#scheduleSave(slot.id)
      }
    }

    getSlotMetadata (slotId) {
      return this.getSlot(slotId)?.metadata || {}
    }

    updateSlotMetadata (slotId, updates = {}) {
      const slot = this.getSlot(slotId)
      if (!slot || !updates) return

      const nextMetadata = this.#normalizeMetadata(updates, slot.metadata)
      if (this.#metadataEqual(slot.metadata, nextMetadata)) return

      slot.metadata = nextMetadata
      slot.updatedAt = new Date().toISOString()
      this.#emit(slot.id, 'metadata', slot)
      this.#scheduleSave(slot.id)
    }

    saveSlot (slotId) {
      const slot = this.getSlot(slotId)
      if (!this.#storage || !slot) return false

      this.#clearSaveTimer(slot.id)
      try {
        const key = this.#resolveStorageKey(slot.id)
        const savedAt = new Date().toISOString()
        const baseMetadata = this.#buildPersistedMetadata(slot.metadata)
        let payload = JSON.stringify({ metadata: baseMetadata, savedAt })

        if (!this.#isPayloadWithinLimit(payload)) {
          const reducedMetadata = this.#shrinkPersistedMetadata(baseMetadata, savedAt)
          if (reducedMetadata) {
            payload = JSON.stringify({ metadata: reducedMetadata, savedAt })
          }
        }

        if (!this.#isPayloadWithinLimit(payload)) {
          if (!this.#oversizeWarningSlots.has(slot.id)) {
            this.#oversizeWarningSlots.add(slot.id)
            this.#log('warn', 'Slot payload exceeds configured limit, skipping save', {
              slotId: slot.id,
              maxPayloadBytes: this.#config.maxPayloadBytes,
              payloadBytes: this.#byteLength(payload)
            })
          }
          return false
        }

        this.#storage.setItem(key, payload)
        this.#oversizeWarningSlots.delete(slot.id)
        return true
      } catch (error) {
        if (this.#isQuotaError(error)) {
          this.#log('error', 'localStorage quota exceeded while saving slot metadata', {
            slotId: slot.id,
            error: error?.message || error
          })
        } else {
          this.#log('warn', 'Failed to save slot metadata', {
            slotId: slot.id,
            error: error?.message || error
          })
        }
        return false
      }
    }

    flushSlot (slotId) {
      return this.saveSlot(slotId)
    }

    loadSlot (slotId) {
      const slot = this.getSlot(slotId)
      if (!this.#storage || !slot) return false

      try {
        const key = this.#resolveStorageKey(slot.id)
        const saved = this.#storage.getItem(key)
        if (!saved) return false

        const payload = JSON.parse(saved)
        if (!payload || !this.#isPlainObject(payload.metadata)) {
          this.#log('warn', 'Stored metadata is invalid, clearing entry', { slotId: slot.id })
          this.#removePersistedSlot(slot.id)
          return false
        }

        const restored = this.#normalizeMetadata(payload.metadata, slot.metadata)
        if (this.#metadataEqual(slot.metadata, restored)) {
          return true
        }

        slot.metadata = restored
        slot.updatedAt = new Date().toISOString()
        this.#emit(slot.id, 'metadata', slot)
        return true
      } catch (error) {
        this.#log('warn', 'Failed to load slot metadata', {
          slotId: slot?.id || slotId,
          error: error?.message || error
        })
        this.#removePersistedSlot(slot?.id || slotId)
        return false
      }
    }

    activateSlot (slotId) {
      const safeId = this.#normalizeSlotId(slotId)
      if (!safeId) return

      for (const [id, slot] of this.#slots.entries()) {
        const nextActive = id === safeId
        if (slot.active !== nextActive) {
          slot.active = nextActive
          slot.updatedAt = new Date().toISOString()
          this.#emit(id, 'active', slot)
        }
      }
    }

    getActiveSlotId () {
      for (const [slotId, slot] of this.#slots.entries()) {
        if (slot.active) return slotId
      }
      return null
    }

    resetSlot (slotId) {
      const slot = this.getSlot(slotId)
      if (!slot) return

      slot.data = null
      slot.metadata = this.#normalizeMetadata({}, {
        expanded: [],
        selected: null,
        filter: '',
        loaded: false,
        disabled: false,
        disabledReason: null,
        disabledFlag: null,
        disabledSince: null
      })
      slot.active = false
      slot.updatedAt = new Date().toISOString()
      this.#emit(slot.id, 'reset', slot)
      this.#scheduleSave(slot.id)
    }

    deleteSlot (slotId) {
      const slot = this.getSlot(slotId)
      if (!slot) return false

      this.#clearSaveTimer(slot.id)
      this.#oversizeWarningSlots.delete(slot.id)
      this.#removePersistedSlot(slot.id)

      for (const key of Array.from(this.#listeners.keys())) {
        if (key.startsWith(`${slot.id}:`)) {
          this.#listeners.delete(key)
        }
      }

      return this.#slots.delete(slot.id)
    }

    clear () {
      for (const slotId of Array.from(this.#slots.keys())) {
        this.deleteSlot(slotId)
      }
      this.#listeners.clear()
    }

    addListener (slotId, type, handler) {
      const safeId = this.#normalizeSlotId(slotId)
      if (!safeId || typeof handler !== 'function' || typeof type !== 'string') {
        return () => {}
      }

      const key = `${safeId}:${type}`
      const bucket = this.#listeners.get(key) || new Set()
      bucket.add(handler)
      this.#listeners.set(key, bucket)

      return () => {
        const listeners = this.#listeners.get(key)
        if (!listeners) return
        listeners.delete(handler)
        if (listeners.size === 0) {
          this.#listeners.delete(key)
        }
      }
    }

    #emit (slotId, type, payload) {
      const key = `${slotId}:${type}`
      const listeners = this.#listeners.get(key)
      if (!listeners || listeners.size === 0) return

      listeners.forEach((fn) => {
        try {
          fn(payload)
        } catch (_) {
          /* noop */
        }
      })
    }

    #normalizeSlotId (slotId) {
      if (typeof slotId === 'string' && slotId.trim().length > 0) {
        return slotId.trim()
      }
      return null
    }

    #normalizeMetadata (updates, base = {}) {
      const snapshot = this.#cloneMetadata(base)
      // Accept any object-like updates, even if a custom prototype has been
      // injected via __proto__. Individual keys are still validated via
      // #isSafeKey, so this remains safe while allowing prototype-pollution
      // tests that deliberately mutate the prototype chain.
      if (!updates || typeof updates !== 'object') return snapshot

      for (const [key, value] of Object.entries(updates)) {
        if (!this.#isSafeKey(key)) continue
        switch (key) {
          case 'expanded':
            if (Array.isArray(value)) {
              snapshot.expanded = value.filter((item) => typeof item === 'string')
            }
            break
          case 'selected':
            snapshot.selected = typeof value === 'string' || value === null ? value : snapshot.selected ?? null
            break
          case 'filter':
            snapshot.filter = typeof value === 'string' ? value : snapshot.filter ?? ''
            break
          case 'loaded':
            snapshot.loaded = !!value
            break
          case 'disabled':
            snapshot.disabled = !!value
            if (!snapshot.disabled) {
              snapshot.disabledReason = null
              snapshot.disabledFlag = null
              snapshot.disabledSince = null
            } else if (!snapshot.disabledSince) {
              snapshot.disabledSince = new Date().toISOString()
            }
            break
          case 'disabledReason':
            if (value == null) {
              snapshot.disabledReason = null
            } else if (typeof value === 'string') {
              snapshot.disabledReason = value
            } else {
              snapshot.disabledReason = String(value)
            }
            break
          case 'disabledFlag':
            if (value == null) {
              snapshot.disabledFlag = null
            } else if (typeof value === 'string') {
              snapshot.disabledFlag = value
            } else {
              snapshot.disabledFlag = String(value)
            }
            break
          case 'disabledSince':
            if (value == null) {
              snapshot.disabledSince = null
            } else if (typeof value === 'string') {
              snapshot.disabledSince = value
            } else if (value instanceof Date) {
              snapshot.disabledSince = value.toISOString()
            }
            break
          default:
            snapshot[key] = this.#cloneValue(value)
        }
      }

      if (!Array.isArray(snapshot.expanded)) snapshot.expanded = []
      return snapshot
    }

    #cloneMetadata (metadata) {
      if (!this.#isPlainObject(metadata)) {
        return {}
      }
      const cloned = {}
      for (const [key, value] of Object.entries(metadata)) {
        if (!this.#isSafeKey(key)) continue
        cloned[key] = this.#cloneValue(value)
      }
      if (!Array.isArray(cloned.expanded)) cloned.expanded = []
      if (typeof cloned.disabled !== 'boolean') cloned.disabled = false
      if (!cloned.disabled) {
        cloned.disabledReason = null
        cloned.disabledFlag = null
        cloned.disabledSince = null
      } else {
        if (cloned.disabledReason != null && typeof cloned.disabledReason !== 'string') {
          cloned.disabledReason = String(cloned.disabledReason)
        }
        if (cloned.disabledFlag != null && typeof cloned.disabledFlag !== 'string') {
          cloned.disabledFlag = String(cloned.disabledFlag)
        }
        if (cloned.disabledSince != null && !(typeof cloned.disabledSince === 'string')) {
          try {
            cloned.disabledSince = cloned.disabledSince instanceof Date ? cloned.disabledSince.toISOString() : String(cloned.disabledSince)
          } catch (_) {
            cloned.disabledSince = null
          }
        }
      }
      return cloned
    }

    #cloneValue (value) {
      if (Array.isArray(value)) {
        return value.filter((item) => item !== undefined)
      }
      if (this.#isPlainObject(value)) {
        return Object.assign({}, value)
      }
      return value
    }

    #metadataEqual (current, next) {
      const keys = new Set([
        ...Object.keys(current || {}),
        ...Object.keys(next || {})
      ])

      for (const key of keys) {
        const a = current ? current[key] : undefined
        const b = next ? next[key] : undefined

        if (Array.isArray(a) || Array.isArray(b)) {
          if (!this.#arrayEqual(a, b)) return false
          continue
        }

        if (this.#isPlainObject(a) || this.#isPlainObject(b)) {
          if (!this.#shallowObjectEqual(a, b)) return false
          continue
        }

        if (a !== b) return false
      }
      return true
    }

    #arrayEqual (a, b) {
      if (!Array.isArray(a) && !Array.isArray(b)) return true
      if (!Array.isArray(a) || !Array.isArray(b)) return false
      if (a.length !== b.length) return false
      for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false
      }
      return true
    }

    #shallowObjectEqual (a, b) {
      if (!this.#isPlainObject(a) && !this.#isPlainObject(b)) return true
      if (!this.#isPlainObject(a) || !this.#isPlainObject(b)) return false
      const keys = new Set([...Object.keys(a), ...Object.keys(b)])
      for (const key of keys) {
        if (a[key] !== b[key]) return false
      }
      return true
    }

    #scheduleSave (slotId) {
      if (!this.#storage) return
      const delay = Math.max(0, this.#config.debounceMs || 0)
      if (delay === 0) {
        this.saveSlot(slotId)
        return
      }

      this.#clearSaveTimer(slotId)
      const timer = setTimeout(() => {
        this.#saveTimers.delete(slotId)
        this.saveSlot(slotId)
      }, delay)
      this.#saveTimers.set(slotId, timer)
    }

    #clearSaveTimer (slotId) {
      const timer = this.#saveTimers.get(slotId)
      if (!timer) return
      clearTimeout(timer)
      this.#saveTimers.delete(slotId)
    }

    #removePersistedSlot (slotId) {
      if (!this.#storage) return
      try {
        this.#storage.removeItem(this.#resolveStorageKey(slotId))
      } catch (_) {
        /* noop */
      }
    }

    #resolveStorageKey (slotId) {
      return `explorer-slot-${slotId}`
    }

    #isPlainObject (value) {
      if (!value || typeof value !== 'object') return false
      const proto = Object.getPrototypeOf(value)
      return proto === Object.prototype || proto === null
    }

    #isSafeKey (key) {
      return key !== '__proto__' && key !== 'constructor' && key !== 'prototype'
    }

    #validateStorage (storage) {
      if (!storage) return false
      return typeof storage.getItem === 'function' &&
        typeof storage.setItem === 'function' &&
        typeof storage.removeItem === 'function'
    }

    #sanitizeNumber (value, fallback, min) {
      if (typeof value !== 'number' || Number.isNaN(value)) return fallback
      return Math.max(min, value)
    }

    #isQuotaError (error) {
      if (!error) return false
      const name = error.name || ''
      return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
    }

    #isPayloadWithinLimit (payload) {
      if (!this.#config.maxPayloadBytes) return true
      const size = this.#byteLength(payload)
      return size <= this.#config.maxPayloadBytes
    }

    #buildPersistedMetadata (metadata) {
      const base = this.#isPlainObject(metadata) ? metadata : {}
      const expanded = Array.isArray(base.expanded)
        ? base.expanded.filter((item) => typeof item === 'string')
        : []
      const disabled = !!base.disabled
      return {
        expanded,
        selected: typeof base.selected === 'string' || base.selected === null ? base.selected : null,
        filter: typeof base.filter === 'string' ? base.filter : '',
        loaded: !!base.loaded,
        disabled,
        disabledReason: disabled
          ? (typeof base.disabledReason === 'string' ? base.disabledReason : (base.disabledReason == null ? null : String(base.disabledReason)))
          : null,
        disabledFlag: disabled
          ? (typeof base.disabledFlag === 'string' ? base.disabledFlag : (base.disabledFlag == null ? null : String(base.disabledFlag)))
          : null,
        disabledSince: disabled
          ? (typeof base.disabledSince === 'string' ? base.disabledSince : null)
          : null
      }
    }

    #shrinkPersistedMetadata (metadata, savedAt) {
      if (!metadata || !Array.isArray(metadata.expanded) || metadata.expanded.length === 0) return null
      let expanded = metadata.expanded.slice()
      while (expanded.length > 0) {
        expanded = expanded.slice(Math.floor(expanded.length / 2))
        const candidate = Object.assign({}, metadata, { expanded })
        const payload = JSON.stringify({ metadata: candidate, savedAt })
        if (this.#isPayloadWithinLimit(payload)) return candidate
      }
      const candidate = Object.assign({}, metadata, { expanded: [] })
      const payload = JSON.stringify({ metadata: candidate, savedAt })
      if (this.#isPayloadWithinLimit(payload)) return candidate
      return null
    }

    #byteLength (value) {
      try {
        if (typeof TextEncoder !== 'undefined') {
          return new TextEncoder().encode(value).length
        }
        if (typeof Buffer !== 'undefined') {
          return Buffer.byteLength(value, 'utf8')
        }
      } catch (_) {
        /* noop */
      }
      return value?.length || 0
    }

    #log (level, message, payload) {
      const logger = typeof window !== 'undefined' ? window.debug : null
      if (logger && typeof logger[level] === 'function') {
        try {
          logger[level]('TreeSlotContainer', message, payload)
          return
        } catch (_) {
          /* noop */
        }
      }
      const fallback = typeof console !== 'undefined' ? console[level] || console.log : null
      if (fallback) {
        try {
          fallback.call(console, `[TreeSlotContainer] ${message}`, payload || '')
        } catch (_) {
          /* noop */
        }
      }
    }

    #slots
    #listeners
    #saveTimers
    #oversizeWarningSlots
    #storage
    #config
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TreeSlotContainer
  }

  if (root && typeof root === 'object') {
    root.TreeSlotContainer = TreeSlotContainer
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))

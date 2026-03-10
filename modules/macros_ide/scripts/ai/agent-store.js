(function () {
  /**
   * ADR References:
   * - ADR-035-ai-agent-architecture
   * - ADR-036-ai-agent-foundations
   */
  const DEFAULT_SET_ID = 'main';
  const DEFAULT_AGENT_TYPE = 'orchestrator';
  const DEFAULT_PROVIDER = 'openai';
  const EVENTS = Object.freeze({
    CHANGE: 'ai-agent:change',
    ACTIVE_SET_CHANGED: 'ai-agent:active-set-changed',
    AGENT_SELECTED: 'ai-agent:selected',
    AGENT_CREATED: 'ai-agent:created',
    AGENT_UPDATED: 'ai-agent:updated',
    AGENT_DELETED: 'ai-agent:deleted',
    AGENT_MOVED: 'ai-agent:moved',
    FOLDER_CREATED: 'ai-agent-folder:created',
    FOLDER_UPDATED: 'ai-agent-folder:updated',
    FOLDER_DELETED: 'ai-agent-folder:deleted',
    FOLDER_MOVED: 'ai-agent-folder:moved'
  });

  function deepClone(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (_) {
      return value;
    }
  }

  function createId(prefix) {
    const base = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return `${prefix}-${base}`;
  }

  function normalizeType(type) {
    if (typeof type !== 'string') return DEFAULT_AGENT_TYPE;
    const normalized = type.trim().toLowerCase();
    return normalized === 'orchestrator' ? 'orchestrator' : DEFAULT_AGENT_TYPE;
  }

  function normalizeName(name) {
    if (typeof name !== 'string' || !name.trim()) return 'New Agent';
    return name.trim();
  }

  function normalizeFolderName(name) {
    if (typeof name !== 'string' || !name.trim()) return 'New Folder';
    return name.trim();
  }

  function createEventTarget() {
    if (typeof EventTarget !== 'undefined') {
      return new EventTarget();
    }
    if (typeof document !== 'undefined' && document.createDocumentFragment) {
      return document.createDocumentFragment();
    }
    return {
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {}
    };
  }

  function logAgentEvent (event, payload) {
    if (typeof window === 'undefined' || !window.LogService || typeof window.LogService.logInfo !== 'function') {
      return;
    }
    try {
      window.LogService.logInfo('ai-agents', event, payload || {});
    } catch (_) {}
  }

  class AIAgentStore {
    #settingsStore
    #resourceManager
    #eventTarget
    #state
    #agentIndex
    #folderIndex
    #suspendSync
    #serializedState
    constructor(options = {}) {
      this.#settingsStore = options.settingsStore || (typeof window !== 'undefined' ? window.SettingsStore : null);
      this.#resourceManager = options.resourceManager || (typeof window !== 'undefined' && window.ResourceManager ? new window.ResourceManager('AIAgentStore') : null);
      this.#eventTarget = createEventTarget();
      this.#state = {
        initialized: false,
        agentSets: null,
        activeSetId: DEFAULT_SET_ID,
        selectedAgentId: null,
        selectedSetId: DEFAULT_SET_ID
      };
      this.#agentIndex = new Map();
      this.#folderIndex = new Map();
      this.#suspendSync = false;
    }

    async initialize() {
      if (this.#state.initialized) return this;
      const baseline = this.#ensureAgentSets();
      this.#applyAgentSets(baseline);
      this.#wireSettingsListener();
      this.#state.initialized = true;
      this.#selectFirstAgent();
      this.#emitChange();
      return this;
    }

    destroy() {
      if (this.#resourceManager) {
        this.#resourceManager.cleanup();
      }
      this.#state.initialized = false;
      this.#agentIndex.clear();
      this.#folderIndex.clear();
    }

    get events() {
      return EVENTS;
    }

    on(eventName, handler) {
      if (!eventName || typeof handler !== 'function') return () => {};
      this.#eventTarget.addEventListener(eventName, handler);
      if (this.#resourceManager) {
        const resourceManager = this.#resourceManager;
        const key = `listener:${eventName}:${Date.now()}`;
        resourceManager.register(key, () => {
          try { this.#eventTarget.removeEventListener(eventName, handler); } catch (_) {}
        });
        let disposed = false;
        return () => {
          if (disposed) return;
          disposed = true;
          try { this.#eventTarget.removeEventListener(eventName, handler); } catch (_) {}
          try {
            if (typeof resourceManager.hasResource === 'function' && resourceManager.hasResource(key)) {
              resourceManager.unregister(key);
            }
          } catch (_) {}
        };
      }
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        try { this.#eventTarget.removeEventListener(eventName, handler); } catch (_) {}
      };
    }

    getSnapshot() {
      this.#ensureInitialized();
      return {
        agentSets: deepClone(this.#state.agentSets),
        activeSetId: this.#state.activeSetId,
        selectedAgentId: this.#state.selectedAgentId,
        selectedSetId: this.#state.selectedSetId
      };
    }

    getActiveSetId() {
      this.#ensureInitialized();
      return this.#state.activeSetId;
    }

    getSelectedAgent() {
      this.#ensureInitialized();
      const selected = this.#state.selectedAgentId ? this.#agentIndex.get(this.#state.selectedAgentId) : null;
      if (!selected) return null;
      return {
        setId: selected.setId,
        agent: deepClone(selected.agent)
      };
    }

    listAgents(setId) {
      this.#ensureInitialized();
      const resolvedSetId = this.#resolveSetId(setId);
      const set = this.#state.agentSets?.versions?.[resolvedSetId];
      if (!set || !Array.isArray(set.agents)) return [];
      return set.agents.map((agent) => deepClone(agent));
    }

    listFolders(setId) {
      this.#ensureInitialized();
      const resolvedSetId = this.#resolveSetId(setId);
      const set = this.#state.agentSets?.versions?.[resolvedSetId];
      if (!set || !Array.isArray(set.folders)) return [];
      return set.folders.map((folder) => deepClone(folder));
    }

    setActiveSet(setId) {
      this.#ensureInitialized();
      const resolvedSetId = this.#resolveSetId(setId);
      if (resolvedSetId === this.#state.activeSetId) {
        return resolvedSetId;
      }
      const agentSets = this.#cloneAgentSets();
      agentSets.active = resolvedSetId;
      agentSets.lastMigratedAt = Date.now();
      this.#applyAgentSets(agentSets);
      this.#persist(agentSets);
      this.#emit(EVENTS.ACTIVE_SET_CHANGED, { setId: resolvedSetId });
      this.#emitChange();
      this.#selectFirstAgent(resolvedSetId);
      logAgentEvent('active-set-changed', { setId: resolvedSetId });
      return resolvedSetId;
    }

    selectAgent(agentId, setId, options = {}) {
      this.#ensureInitialized();
      if (!agentId) {
        this.#state.selectedAgentId = null;
        this.#state.selectedSetId = this.#resolveSetId(setId);
        if (!options.silent) {
          this.#emit(EVENTS.AGENT_SELECTED, { agent: null, setId: this.#state.selectedSetId });
        }
        return null;
      }
      const context = this.#agentIndex.get(agentId);
      if (!context) return null;
      this.#state.selectedAgentId = context.agent.id;
      this.#state.selectedSetId = context.setId;
      if (!options.silent) {
        const detail = {
          agent: deepClone(context.agent),
          setId: context.setId
        };
        this.#emit(EVENTS.AGENT_SELECTED, detail);
        logAgentEvent('agent-selected', {
          setId: detail.setId,
          agentId: detail.agent.id,
          name: detail.agent.name,
          type: detail.agent.type,
          defaultProviderId: detail.agent.defaultProviderId
        });
      }
      return deepClone(context.agent);
    }

    createAgent(payload = {}) {
      this.#ensureInitialized();
      const { now, setId, agentSets, set } = this.#prepareMutation(payload.setId);
      const folderId = this.#validateFolderId(set, payload.folderId);
      const defaultProviderId = this.#normalizeProvider(payload.defaultProviderId);
      const agent = {
        id: payload.id || createId('agent'),
        name: normalizeName(payload.name),
        type: normalizeType(payload.type),
        defaultProviderId,
        description: typeof payload.description === 'string' ? payload.description : '',
        tags: Array.isArray(payload.tags) ? payload.tags.filter((tag) => typeof tag === 'string') : [],
        providers: {
          [defaultProviderId]: {
            prompt: '',
            model: '',
            createdAt: now,
            updatedAt: now
          }
        },
        createdAt: now,
        updatedAt: now,
        metadata: {},
        folderId
      };
      set.agents = Array.isArray(set.agents) ? set.agents.slice() : [];
      set.agents.push(agent);
      this.#commitSet(agentSets, setId, set, now);
      this.selectAgent(agent.id, setId, { silent: true });
      const exposed = { setId, agent: deepClone(agent) };
      this.#emit(EVENTS.AGENT_CREATED, exposed);
      this.#emit(EVENTS.AGENT_SELECTED, exposed);
      this.#emitChange();
      logAgentEvent('agent-created', {
        setId,
        agentId: agent.id,
        name: agent.name,
        type: agent.type,
        defaultProviderId: agent.defaultProviderId
      });
      return exposed.agent;
    }

    duplicateAgent(agentId, options = {}) {
      this.#ensureInitialized();
      const context = this.#agentIndex.get(agentId);
      if (!context) return null;
      const sourceAgent = context.agent;
      const sourceSetId = context.setId;
      const targetSetId = options.setId ? this.#resolveSetId(options.setId) : sourceSetId;
      const agentSets = this.#cloneAgentSets();
      const set = this.#ensureSet(agentSets, targetSetId);
      const now = Date.now();
      const existingNames = new Set(
        Array.isArray(set.agents)
          ? set.agents.filter(Boolean).map((entry) => entry.name).filter(Boolean)
          : []
      );
      const baseName = normalizeName(options.name || `${sourceAgent.name || 'New Agent'} Copy`);
      let candidateName = baseName;
      let suffix = 2;
      while (existingNames.has(candidateName)) {
        candidateName = normalizeName(`${baseName} (${suffix})`);
        suffix += 1;
      }
      const folderId = options.folderId !== undefined
        ? this.#validateFolderId(set, options.folderId)
        : sourceAgent.folderId;

      const clone = deepClone(sourceAgent);
      clone.id = options.id || createId('agent');
      clone.name = candidateName;
      clone.folderId = folderId;
      clone.createdAt = now;
      clone.updatedAt = now;
      if (clone.providers && typeof clone.providers === 'object') {
        Object.keys(clone.providers).forEach((providerId) => {
          const providerState = clone.providers[providerId];
          if (providerState) {
            providerState.createdAt = providerState.createdAt || now;
            providerState.updatedAt = now;
          }
        });
      } else {
        clone.providers = {};
      }

      set.agents = Array.isArray(set.agents) ? set.agents.slice() : [];
      set.agents.push(clone);
      set.updatedAt = now;
      existingNames.add(candidateName);
      agentSets.versions[targetSetId] = set;
      agentSets.lastMigratedAt = now;
      this.#applyAgentSets(agentSets);
      this.#persist(agentSets);
      this.selectAgent(clone.id, targetSetId, { silent: true });
      const exposed = { setId: targetSetId, agent: deepClone(clone) };
      this.#emit(EVENTS.AGENT_CREATED, exposed);
      this.#emit(EVENTS.AGENT_SELECTED, exposed);
      this.#emitChange();
      logAgentEvent('agent-duplicated', {
        fromAgentId: sourceAgent.id,
        toAgentId: clone.id,
        setId: targetSetId,
        name: clone.name,
        type: clone.type,
        defaultProviderId: clone.defaultProviderId
      });
      return exposed.agent;
    }

    updateAgent(agentId, patch = {}) {
      const mutation = this.#prepareAgentMutation(agentId);
      if (!mutation) return null;
      const { setId, agentSets, set, index, agent: existing } = mutation;
      const now = Date.now();
      const next = {
        ...existing,
        name: patch.name ? normalizeName(patch.name) : existing.name,
        type: patch.type ? normalizeType(patch.type) : existing.type,
        description: typeof patch.description === 'string' ? patch.description : existing.description,
        folderId: this.#validateFolderId(set, patch.folderId !== undefined ? patch.folderId : existing.folderId),
        tags: Array.isArray(patch.tags)
          ? patch.tags.filter((tag) => typeof tag === 'string')
          : existing.tags,
        metadata: patch.metadata && typeof patch.metadata === 'object'
          ? { ...existing.metadata, ...patch.metadata }
          : existing.metadata,
        updatedAt: now
      };
      if (patch.defaultProviderId) {
        const providerId = this.#normalizeProvider(patch.defaultProviderId);
        next.defaultProviderId = providerId;
        if (!next.providers[providerId]) {
          next.providers[providerId] = {
            prompt: '',
            model: '',
            createdAt: now,
            updatedAt: now
          };
        }
	      }
	      set.agents = set.agents.slice();
	      set.agents[index] = next;
	      this.#commitSet(agentSets, setId, set, now);
	      const exposed = { setId, agent: deepClone(next) };
	      this.#emit(EVENTS.AGENT_UPDATED, exposed);
	      this.#emitChange();
      if (this.#state.selectedAgentId === next.id) {
        this.#emit(EVENTS.AGENT_SELECTED, exposed);
      }
      logAgentEvent('agent-updated', {
        setId,
        agentId: next.id,
        name: next.name,
        type: next.type,
        defaultProviderId: next.defaultProviderId
      });
      return exposed.agent;
    }

    moveAgent(agentId, options = {}) {
      this.#ensureInitialized();
      const context = this.#agentIndex.get(agentId);
      if (!context) return null;
      const sourceSetId = context.setId;
      const targetSetId = options.setId ? this.#resolveSetId(options.setId) : sourceSetId;

      const agentSets = this.#cloneAgentSets();
      const sourceSet = this.#ensureSet(agentSets, sourceSetId);
      sourceSet.agents = Array.isArray(sourceSet.agents) ? sourceSet.agents.slice() : [];

      const currentIndex = sourceSet.agents.findIndex((entry) => entry && entry.id === agentId);
      if (currentIndex === -1) return null;

      const [agent] = sourceSet.agents.splice(currentIndex, 1);
      if (!agent) return null;

      const targetSet = targetSetId === sourceSetId
        ? sourceSet
        : this.#ensureSet(agentSets, targetSetId);

      targetSet.agents = Array.isArray(targetSet.agents) ? targetSet.agents.slice() : [];

      let folderId;
      if (options.folderId === null) {
        folderId = null;
      } else if (options.folderId !== undefined) {
        folderId = this.#validateFolderId(targetSet, options.folderId);
      } else {
        folderId = this.#validateFolderId(targetSet, agent.folderId);
      }

      const now = Date.now();
      const movedAgent = {
        ...agent,
        folderId,
        updatedAt: now
      };

      let insertIndex = targetSet.agents.length;
      if (typeof options.position === 'number' && Number.isFinite(options.position)) {
        insertIndex = Math.max(0, Math.min(targetSet.agents.length, Math.trunc(options.position)));
      }
      if (options.beforeId) {
        const beforeIndex = targetSet.agents.findIndex((entry) => entry && entry.id === options.beforeId);
        if (beforeIndex !== -1) {
          insertIndex = beforeIndex;
        }
      } else if (options.afterId) {
        const afterIndex = targetSet.agents.findIndex((entry) => entry && entry.id === options.afterId);
        if (afterIndex !== -1) {
          insertIndex = afterIndex + 1;
        }
      }

      targetSet.agents.splice(insertIndex, 0, movedAgent);

      sourceSet.updatedAt = now;
      if (targetSetId !== sourceSetId) {
        targetSet.updatedAt = now;
      }
      agentSets.versions[sourceSetId] = sourceSet;
      if (targetSetId !== sourceSetId) {
        agentSets.versions[targetSetId] = targetSet;
      }
      agentSets.lastMigratedAt = now;

      this.#applyAgentSets(agentSets);
      this.#persist(agentSets);
      this.selectAgent(movedAgent.id, targetSetId);
      const exposed = { agentId, fromSetId: sourceSetId, toSetId: targetSetId, agent: deepClone(movedAgent) };
      this.#emit(EVENTS.AGENT_MOVED, exposed);
      this.#emitChange();
      logAgentEvent('agent-moved', {
        agentId,
        fromSetId: sourceSetId,
        toSetId: targetSetId,
        folderId: movedAgent.folderId || null
      });
      return deepClone(movedAgent);
    }

    updateProviderState(agentId, providerId, payload = {}) {
      const mutation = this.#prepareAgentMutation(agentId);
      if (!mutation) return null;
      const { setId, agentSets, set, index, agent } = mutation;
      const normalizedProvider = this.#normalizeProvider(providerId || agent.defaultProviderId);
      const now = Date.now();
      const next = {
        ...agent,
        providers: {
          ...(agent.providers || {}),
          [normalizedProvider]: {
            ...(agent.providers?.[normalizedProvider] || {}),
            prompt: typeof payload.prompt === 'string' ? payload.prompt : (agent.providers?.[normalizedProvider]?.prompt || ''),
            model: typeof payload.model === 'string' ? payload.model : (agent.providers?.[normalizedProvider]?.model || ''),
            updatedAt: now,
            createdAt: agent.providers?.[normalizedProvider]?.createdAt || now
          }
        },
        updatedAt: now
	      };
	      set.agents = set.agents.slice();
	      set.agents[index] = next;
	      this.#commitSet(agentSets, setId, set, now);
	      this.#emit(EVENTS.AGENT_UPDATED, { setId, agent: deepClone(next) });
	      this.#emitChange();
      const promptText = typeof payload.prompt === 'string' ? payload.prompt : '';
      let promptHash = null;
      if (promptText) {
        try {
          let hash = 0;
          for (let i = 0; i < promptText.length; i += 1) {
            hash = ((hash << 5) - hash) + promptText.charCodeAt(i);
            hash |= 0;
          }
          promptHash = hash;
        } catch (_) {
          promptHash = null;
        }
      }
      logAgentEvent('agent-provider-updated', {
        setId,
        agentId,
        providerId: normalizedProvider,
        promptLength: promptText ? promptText.length : 0,
        promptHash,
        model: typeof payload.model === 'string' ? payload.model : undefined
      });
      return deepClone(next);
    }

    deleteAgent(agentId) {
      this.#ensureInitialized();
      const context = this.#agentIndex.get(agentId);
      if (!context) return false;
      const setId = context.setId;
      const agentSets = this.#cloneAgentSets();
      const set = this.#ensureSet(agentSets, setId);
      const nextAgents = Array.isArray(set.agents) ? set.agents.filter((agent) => agent && agent.id !== agentId) : [];
      if (nextAgents.length === set.agents.length) {
        return false;
      }
      set.agents = nextAgents;
      set.updatedAt = Date.now();
      agentSets.versions[setId] = set;
      agentSets.lastMigratedAt = Date.now();
      this.#applyAgentSets(agentSets);
      this.#persist(agentSets);
      this.#emit(EVENTS.AGENT_DELETED, { setId, agentId });
      this.#emitChange();
      if (this.#state.selectedAgentId === agentId) {
        this.#state.selectedAgentId = null;
        this.#emit(EVENTS.AGENT_SELECTED, { agent: null, setId });
        this.#selectFirstAgent(setId);
      }
      logAgentEvent('agent-deleted', {
        setId,
        agentId
      });
      return true;
    }

    createFolder(payload = {}) {
      this.#ensureInitialized();
      const { now, setId, agentSets, set } = this.#prepareMutation(payload.setId);
      const parentId = this.#validateFolderId(set, payload.parentId);
      const folder = {
        id: payload.id || createId('folder'),
        name: normalizeFolderName(payload.name),
        parentId,
        createdAt: now,
        updatedAt: now,
        metadata: {}
      };
      set.folders = Array.isArray(set.folders) ? set.folders.slice() : [];
      set.folders.push(folder);
      this.#commitSet(agentSets, setId, set, now);
      this.#emit(EVENTS.FOLDER_CREATED, { setId, folder: deepClone(folder) });
      this.#emitChange();
      logAgentEvent('folder-created', {
        setId,
        folderId: folder.id,
        name: folder.name,
        parentId: folder.parentId
      });
      return folder;
    }

    updateFolder(folderId, patch = {}) {
      this.#ensureInitialized();
      const context = this.#folderIndex.get(folderId);
      if (!context) return null;
      const setId = context.setId;
      const agentSets = this.#cloneAgentSets();
      const set = this.#ensureSet(agentSets, setId);
      const index = Array.isArray(set.folders) ? set.folders.findIndex((folder) => folder && folder.id === folderId) : -1;
      if (index === -1) return null;
      const existing = set.folders[index];
      const now = Date.now();
	      const next = {
	        ...existing,
	        name: patch.name ? normalizeFolderName(patch.name) : existing.name,
        parentId: this.#validateFolderId(set, patch.parentId !== undefined ? patch.parentId : existing.parentId, folderId),
        metadata: patch.metadata && typeof patch.metadata === 'object'
          ? { ...existing.metadata, ...patch.metadata }
          : existing.metadata,
        updatedAt: now
	      };
	      set.folders = set.folders.slice();
	      set.folders[index] = next;
	      this.#commitSet(agentSets, setId, set, now);
	      this.#emit(EVENTS.FOLDER_UPDATED, { setId, folder: deepClone(next) });
	      this.#emitChange();
      logAgentEvent('folder-updated', {
        setId,
        folderId,
        name: next.name,
        parentId: next.parentId
      });
      return next;
    }

    moveFolder(folderId, options = {}) {
      this.#ensureInitialized();
      const context = this.#folderIndex.get(folderId);
      if (!context) return null;
      const sourceSetId = context.setId;
      const targetSetId = options.setId ? this.#resolveSetId(options.setId) : sourceSetId;
      if (targetSetId !== sourceSetId) {
        throw new Error('[AIAgentStore] Moving folders across sets is not supported');
      }

      const agentSets = this.#cloneAgentSets();
      const set = this.#ensureSet(agentSets, sourceSetId);
      set.folders = Array.isArray(set.folders) ? set.folders.slice() : [];

      const currentIndex = set.folders.findIndex((entry) => entry && entry.id === folderId);
      if (currentIndex === -1) return null;

      const [folder] = set.folders.splice(currentIndex, 1);
      if (!folder) return null;

      let parentId;
      if (options.parentId === null) {
        parentId = null;
      } else if (options.parentId !== undefined) {
        parentId = this.#validateFolderId(set, options.parentId, folderId);
      } else {
        parentId = this.#validateFolderId(set, folder.parentId, folderId);
      }

      // Prevent assigning parent to its own descendant
      if (parentId) {
        const currentSnapshot = this.#state.agentSets?.versions?.[sourceSetId];
        const cascade = this.#collectFolderCascade(currentSnapshot?.folders || [], folderId);
        if (cascade.has(parentId)) {
          parentId = folder.parentId || null;
        }
      }

      const now = Date.now();
      const movedFolder = {
        ...folder,
        parentId,
        updatedAt: now
      };

      let insertIndex = set.folders.length;
      if (typeof options.position === 'number' && Number.isFinite(options.position)) {
        insertIndex = Math.max(0, Math.min(set.folders.length, Math.trunc(options.position)));
      }
      if (options.beforeId) {
        const beforeIndex = set.folders.findIndex((entry) => entry && entry.id === options.beforeId);
        if (beforeIndex !== -1) {
          insertIndex = beforeIndex;
        }
      } else if (options.afterId) {
        const afterIndex = set.folders.findIndex((entry) => entry && entry.id === options.afterId);
        if (afterIndex !== -1) {
          insertIndex = afterIndex + 1;
        }
      }

      set.folders.splice(insertIndex, 0, movedFolder);
      set.updatedAt = now;
      agentSets.versions[sourceSetId] = set;
      agentSets.lastMigratedAt = now;

      this.#applyAgentSets(agentSets);
      this.#persist(agentSets);
      this.#emit(EVENTS.FOLDER_MOVED, { folderId, setId: sourceSetId, folder: deepClone(movedFolder) });
      this.#emitChange();
      logAgentEvent('folder-moved', {
        setId: sourceSetId,
        folderId,
        parentId: movedFolder.parentId
      });
      return deepClone(movedFolder);
    }

    deleteFolder(folderId) {
      this.#ensureInitialized();
      const context = this.#folderIndex.get(folderId);
      if (!context) return false;
      const setId = context.setId;
      const agentSets = this.#cloneAgentSets();
      const set = this.#ensureSet(agentSets, setId);
      if (!Array.isArray(set.folders) || !set.folders.length) return false;
      const cascadeIds = this.#collectFolderCascade(set.folders, folderId);
      const nextFolders = set.folders.filter((folder) => !cascadeIds.has(folder.id));
      if (nextFolders.length === set.folders.length) return false;
      const now = Date.now();
      set.folders = nextFolders;
      set.agents = Array.isArray(set.agents)
        ? set.agents.map((agent) => {
          if (agent && cascadeIds.has(agent.folderId)) {
            return { ...agent, folderId: null, updatedAt: now };
          }
          return agent;
        })
        : [];
      set.updatedAt = now;
      agentSets.versions[setId] = set;
      agentSets.lastMigratedAt = now;
      this.#applyAgentSets(agentSets);
      this.#persist(agentSets);
      this.#emit(EVENTS.FOLDER_DELETED, { setId, folderIds: Array.from(cascadeIds) });
      this.#emitChange();
      logAgentEvent('folder-deleted', {
        setId,
        folderIds: Array.from(cascadeIds)
      });
      return true;
    }

    #emit(eventName, detail) {
      try {
        const event = new CustomEvent(eventName, { detail });
        this.#eventTarget.dispatchEvent(event);
      } catch (_) {
        try { this.#eventTarget.dispatchEvent({ type: eventName, detail }); } catch (_) {}
      }
    }

    #emitChange() {
      this.#emit(EVENTS.CHANGE, this.getSnapshot());
    }

    #ensureInitialized() {
      if (!this.#state.initialized) {
        throw new Error('[AIAgentStore] Store not initialised. Call initialize() first.');
      }
    }

    #ensureAgentSets() {
      if (this.#settingsStore && typeof this.#settingsStore.ensureAiAgentSets === 'function') {
        return this.#settingsStore.ensureAiAgentSets();
      }
      if (this.#settingsStore && typeof this.#settingsStore.getAiAgentSets === 'function') {
        const sets = this.#settingsStore.getAiAgentSets();
        return sets || { schemaVersion: 1, active: DEFAULT_SET_ID, versions: {} };
      }
      try {
        const raw = localStorage.getItem('macros_plugin_settings');
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed.aiAgentSets || { schemaVersion: 1, active: DEFAULT_SET_ID, versions: {} };
      } catch (_) {
        return { schemaVersion: 1, active: DEFAULT_SET_ID, versions: {} };
      }
    }

    #wireSettingsListener() {
      if (!this.#settingsStore || typeof this.#settingsStore.subscribe !== 'function') {
        return;
      }
      const unsubscribe = this.#settingsStore.subscribe((settings) => {
        if (this.#suspendSync) return;
        if (!settings || typeof settings !== 'object') return;
        const incoming = settings.aiAgentSets;
        if (!incoming) return;
        const serializedIncoming = JSON.stringify(incoming);
        if (serializedIncoming === this.#serializedState) {
          return;
        }
        const snapshot = deepClone(incoming);
        this.#applyAgentSets(snapshot);
        this.#selectFirstAgent();
        this.#emitChange();
      });
      if (this.#resourceManager) {
        this.#resourceManager.register('settings-subscription', () => {
          try { unsubscribe?.(); } catch (_) {}
        });
      }
    }

    #applyAgentSets(agentSets) {
      const snapshot = deepClone(agentSets || {});
      const versions = snapshot.versions || {};
      this.#state.agentSets = snapshot;
      this.#state.activeSetId = this.#resolveSetId(snapshot.active);
      this.#rebuildIndexes(versions);
      this.#serializedState = JSON.stringify(snapshot);
    }

    #rebuildIndexes(versions) {
      this.#agentIndex.clear();
      this.#folderIndex.clear();
      Object.keys(versions || {}).forEach((setId) => {
        const set = versions[setId];
        if (!set) return;
        if (Array.isArray(set.agents)) {
          set.agents.forEach((agent) => {
            if (agent && agent.id) {
              this.#agentIndex.set(agent.id, { setId, agent });
            }
          });
        }
        if (Array.isArray(set.folders)) {
          set.folders.forEach((folder) => {
            if (folder && folder.id) {
              this.#folderIndex.set(folder.id, { setId, folder });
            }
          });
        }
      });
    }

    #cloneAgentSets() {
      return deepClone(this.#state.agentSets || {});
    }

    #prepareMutation(setId) {
      const now = Date.now();
      const resolvedSetId = this.#resolveSetId(setId);
      const agentSets = this.#cloneAgentSets();
      const set = this.#ensureSet(agentSets, resolvedSetId);
      return { now, setId: resolvedSetId, agentSets, set };
    }

    #prepareAgentMutation(agentId) {
      this.#ensureInitialized();
      const context = this.#agentIndex.get(agentId);
      if (!context) return null;
      const setId = context.setId;
      const agentSets = this.#cloneAgentSets();
      const set = this.#ensureSet(agentSets, setId);
      const index = Array.isArray(set.agents) ? set.agents.findIndex((item) => item && item.id === agentId) : -1;
      if (index === -1) return null;
      return { setId, agentSets, set, index, agent: set.agents[index] };
    }

    #commitAgentSets(agentSets, now) {
      agentSets.lastMigratedAt = now;
      this.#applyAgentSets(agentSets);
      this.#persist(agentSets);
    }

    #commitSet(agentSets, setId, set, now) {
      set.updatedAt = now;
      agentSets.versions[setId] = set;
      this.#commitAgentSets(agentSets, now);
    }

    #ensureSet(agentSets, setId) {
      if (!agentSets.versions) agentSets.versions = {};
      if (!agentSets.versions[setId]) {
        agentSets.versions[setId] = {
          id: setId,
          label: setId === 'main' ? 'Main' : setId,
          agents: [],
          folders: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          metadata: {}
        };
      }
      return agentSets.versions[setId];
    }

    #resolveSetId(setId) {
      if (setId && this.#state.agentSets?.versions?.[setId]) {
        return setId;
      }
      if (this.#state.agentSets?.versions?.[this.#state.activeSetId]) {
        return this.#state.activeSetId;
      }
      const keys = Object.keys(this.#state.agentSets?.versions || {});
      if (keys.length) return keys[0];
      return DEFAULT_SET_ID;
    }

    #normalizeProvider(providerId) {
      if (typeof providerId === 'string' && providerId.trim()) {
        return providerId.trim().toLowerCase();
      }
      return DEFAULT_PROVIDER;
    }

    #validateFolderId(set, candidate, ignoreId) {
      if (!candidate || typeof candidate !== 'string') return null;
      const trimmed = candidate.trim();
      if (!trimmed) return null;
      if (!Array.isArray(set.folders)) return null;
      const exists = set.folders.some((folder) => folder && folder.id === trimmed && folder.id !== ignoreId);
      return exists ? trimmed : null;
    }

    #collectFolderCascade(folders, rootId) {
      const cascade = new Set();
      cascade.add(rootId);
      let changed = true;
      while (changed) {
        changed = false;
        folders.forEach((folder) => {
          if (folder && !cascade.has(folder.id) && folder.parentId && cascade.has(folder.parentId)) {
            cascade.add(folder.id);
            changed = true;
          }
        });
      }
      return cascade;
    }

    #persist(agentSets) {
      const payload = deepClone(agentSets);
      this.#suspendSync = true;
      try {
        if (this.#settingsStore && typeof this.#settingsStore.update === 'function') {
          this.#settingsStore.update({ aiAgentSets: payload });
        } else {
          this.#persistLegacy(payload);
        }
      } finally {
        this.#suspendSync = false;
      }
    }

    #persistLegacy(agentSets) {
      try {
        const raw = localStorage.getItem('macros_plugin_settings');
        const parsed = raw ? JSON.parse(raw) : {};
        parsed.aiAgentSets = agentSets;
        localStorage.setItem('macros_plugin_settings', JSON.stringify(parsed));
      } catch (error) {
        console.error('[AIAgentStore] Legacy persistence failed:', error);
      }
    }

    #selectFirstAgent(setId) {
      const resolvedSetId = this.#resolveSetId(setId);
      const set = this.#state.agentSets?.versions?.[resolvedSetId];
      if (!set || !Array.isArray(set.agents) || !set.agents.length) {
        this.#state.selectedAgentId = null;
        this.#state.selectedSetId = resolvedSetId;
        this.#emit(EVENTS.AGENT_SELECTED, { agent: null, setId: resolvedSetId });
        return;
      }
      const primary = set.agents[0];
      this.#state.selectedAgentId = primary.id;
      this.#state.selectedSetId = resolvedSetId;
      this.#emit(EVENTS.AGENT_SELECTED, { agent: deepClone(primary), setId: resolvedSetId });
    }
  }

  const store = new AIAgentStore();
  const readyPromise = store.initialize().catch((error) => {
    console.error('[AIAgentStore] Failed to initialise store:', error);
    return store;
  });

  if (typeof window !== 'undefined') {
    window.AIAgentStore = store;
    window.AIAgentStoreReady = readyPromise;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AIAgentStore, store, readyPromise };
  }
})();

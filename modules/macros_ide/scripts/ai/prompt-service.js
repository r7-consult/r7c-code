(function () {
  /**
   * ADR References:
   * - ADR-035-ai-agent-architecture
   * - ADR-036-ai-agent-foundations
   */
  const globalWindow = typeof window !== 'undefined' ? window : null;
  const STORAGE_KEY = 'macros_plugin_settings';
  const DEFAULT_PROVIDER = 'openai';
  const PROVIDER_LABELS = Object.freeze({
    openai: 'OpenAI',
    anthropic: 'Anthropic',
    claude: 'Claude',
    claudecode: 'ClaudeCode',
    gemini: 'Gemini',
    groq: 'Groq',
    mistral: 'Mistral',
    ollama: 'Ollama',
    'openai-compatible': 'OpenAI Compatible',
    openrouter: 'OpenRouter',
    deepseek: 'DeepSeek',
    lmstudio: 'LMStudio',
    litellm: 'LiteLLM',
    huggingface: 'HuggingFace',
    qwencode: 'QwenCode',
    'qwen-code': 'Qwen Code',
    requesty: 'Requesty',
    xai: 'xAI',
    zai: 'Zeta AI'
  });

  const DEFAULT_AGENT_SET_ID = 'main';
  const DEFAULT_AGENT_ID = 'agent-main';
  const DEFAULT_AGENT_LABEL = 'Main Agent';
  const DEFAULT_AGENT_TYPE = 'orchestrator';
  const AGENT_TYPES = Object.freeze(['orchestrator']);
  const TELEMETRY_CATEGORY = 'ai-telemetry';
  const TELEMETRY_NAMESPACE = 'ai-agent';
  const PROVIDER_STORAGE_KEY = 'ai_prompt_provider';

  let legacyMigrated = false;

  function titleCase(value) {
    return value.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function deepClone(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (_) {
      return value;
    }
  }

  function normalizeProviderId(providerId) {
    if (typeof providerId === 'string' && providerId.trim()) {
      return providerId.trim().toLowerCase();
    }
    return DEFAULT_PROVIDER;
  }

  function readLocalSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      return JSON.parse(raw);
    } catch (_) {
      return {};
    }
  }

  function writeLocalSettings(settings) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (_) {
      // ignore persistence failures; SettingsStore orchestrates resilience elsewhere
    }
  }

  function getSettingsStore() {
    return globalWindow ? globalWindow.SettingsStore || null : null;
  }

  function getSettingsState() {
    const store = getSettingsStore();
    if (store?.getState) {
      try {
        return store.getState();
      } catch (_) {}
    }
    return readLocalSettings();
  }

  function getAgentDefaults() {
    const store = getSettingsStore();
    if (store?.getAiAgentDefaults) {
      try {
        return deepClone(store.getAiAgentDefaults());
      } catch (_) {}
    }
    return createFallbackAgentDefaults();
  }

  function getAgentSets() {
    const store = getSettingsStore();
    if (store?.getAiAgentSets) {
      try {
        return deepClone(store.getAiAgentSets());
      } catch (_) {}
    }
    const local = readLocalSettings();
    const sanitised = sanitizeAgentSetsFallback(local.aiAgentSets);
    if (!local.aiAgentSets) {
      local.aiAgentSets = sanitised;
      writeLocalSettings(local);
    }
    return sanitised;
  }

  function persistAgentSets(agentSets) {
    const store = getSettingsStore();
    if (store?.update) {
      try {
        store.update({ aiAgentSets: agentSets });
        return;
      } catch (error) {
        console.warn('[AIPromptService] Falling back to local persistence for aiAgentSets:', error);
      }
    }
    const local = readLocalSettings();
    local.aiAgentSets = sanitizeAgentSetsFallback(agentSets);
    writeLocalSettings(local);
  }

  function emitTelemetry(eventName, payload) {
    if (globalWindow) {
      try {
        const telemetry = globalWindow.PluginTelemetry;
        if (telemetry && typeof telemetry.track === 'function') {
          telemetry.track(`${TELEMETRY_NAMESPACE}.${eventName}`, payload || {});
          return;
        }
      } catch (_) {}
      try {
        globalWindow.LogService?.logInfo?.(TELEMETRY_CATEGORY, `${TELEMETRY_NAMESPACE}:${eventName}`, payload || {});
      } catch (_) {}
    }
  }

  function getProviderCatalog() {
    try {
      const configProviders = globalWindow?.AIConfiguration?.getAvailableProviders?.();
      if (Array.isArray(configProviders) && configProviders.length) {
        const seen = new Set();
        const list = [];
        configProviders.forEach((entry) => {
          if (!entry) return;
          const id = normalizeProviderId(entry.id || entry.provider);
          if (!id || seen.has(id)) return;
          seen.add(id);
          const enabled = entry.enabled !== false;
          if (!enabled) return;
          const label = entry.label || PROVIDER_LABELS[id] || titleCase(id);
          list.push({ id, label, enabled });
        });
        if (list.length) return list;
      }
    } catch (_) {
      // ignore and fall back
    }
    return [{ id: DEFAULT_PROVIDER, label: PROVIDER_LABELS[DEFAULT_PROVIDER] || 'OpenAI', enabled: true }];
  }

  function getDefaultProviderId() {
    try {
      const configured = globalWindow?.AIConfiguration?.getDefaultProvider?.();
      if (configured) return normalizeProviderId(configured);
    } catch (_) {}
    try {
      const stored = localStorage.getItem(PROVIDER_STORAGE_KEY);
      if (stored) return normalizeProviderId(stored);
    } catch (_) {}
    return DEFAULT_PROVIDER;
  }

  function getPromptFromSettings(state, providerId) {
    if (state && typeof state === 'object') {
      const map = state.translationPromptByProvider;
      if (map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, providerId)) {
        return map[providerId] || '';
      }
      if (providerId === DEFAULT_PROVIDER && typeof state.translationPrompt === 'string') {
        return state.translationPrompt;
      }
    }
    return '';
  }

  function parseAgentTarget(agentTarget) {
    if (!agentTarget) return {};
    if (typeof agentTarget === 'string') {
      return { agentId: agentTarget };
    }
    if (!isPlainObject(agentTarget)) {
      return {};
    }
    const parsed = {};
    if (typeof agentTarget.agentId === 'string' && agentTarget.agentId.trim()) {
      parsed.agentId = agentTarget.agentId.trim();
    }
    if (typeof agentTarget.setId === 'string' && agentTarget.setId.trim()) {
      parsed.setId = agentTarget.setId.trim();
    }
    if (typeof agentTarget.name === 'string' && agentTarget.name.trim()) {
      parsed.name = agentTarget.name.trim();
    }
    if (typeof agentTarget.type === 'string') {
      const normalizedType = agentTarget.type.trim().toLowerCase();
      if (AGENT_TYPES.includes(normalizedType)) {
        parsed.type = normalizedType;
      }
    }
    if (typeof agentTarget.model === 'string' && agentTarget.model.trim()) {
      parsed.model = agentTarget.model.trim();
    }
    if (typeof agentTarget.defaultProviderId === 'string' && agentTarget.defaultProviderId.trim()) {
      parsed.defaultProviderId = agentTarget.defaultProviderId.trim();
    }
    if (agentTarget.forcePersist === true) {
      parsed.forcePersist = true;
    }
    return parsed;
  }

  function createAgentRecordSkeleton(init = {}, timestamp) {
    const now = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now();
    const id = typeof init.id === 'string' && init.id.trim() ? init.id.trim() : `agent-${now}`;
    const name = typeof init.name === 'string' && init.name.trim() ? init.name.trim() : DEFAULT_AGENT_LABEL;
    const typeCandidate = typeof init.type === 'string' ? init.type.trim().toLowerCase() : '';
    const type = AGENT_TYPES.includes(typeCandidate) ? typeCandidate : DEFAULT_AGENT_TYPE;
    const defaultProviderId = normalizeProviderId(init.defaultProviderId || DEFAULT_PROVIDER);
    const providers = {};
    if (isPlainObject(init.providers)) {
      Object.keys(init.providers).forEach((key) => {
        const providerId = normalizeProviderId(key);
        if (!providerId) return;
        const entry = init.providers[key];
        if (typeof entry === 'string') {
          providers[providerId] = {
            prompt: entry,
            model: '',
            createdAt: now,
            updatedAt: now
          };
          return;
        }
        if (!isPlainObject(entry)) return;
        const prompt = typeof entry.prompt === 'string' ? entry.prompt : (typeof entry.value === 'string' ? entry.value : '');
        const model = typeof entry.model === 'string' ? entry.model : '';
        const createdAt = typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) ? entry.createdAt : now;
        const updatedAt = typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : createdAt;
        providers[providerId] = { prompt, model, createdAt, updatedAt };
      });
    }
    if (!providers[defaultProviderId]) {
      providers[defaultProviderId] = {
        prompt: '',
        model: '',
        createdAt: now,
        updatedAt: now
      };
    }
    const description = typeof init.description === 'string' ? init.description : '';
    const tags = Array.isArray(init.tags) ? init.tags.filter((value) => typeof value === 'string') : [];
    const metadata = isPlainObject(init.metadata) ? { ...init.metadata } : {};
    const createdAt = typeof init.createdAt === 'number' && Number.isFinite(init.createdAt) ? init.createdAt : now;
    const updatedAt = typeof init.updatedAt === 'number' && Number.isFinite(init.updatedAt) ? init.updatedAt : now;
    const folderId = typeof init.folderId === 'string' && init.folderId.trim() ? init.folderId.trim() : null;
    return {
      id,
      name,
      type,
      defaultProviderId,
      description,
      tags,
      providers,
      createdAt,
      updatedAt,
      metadata,
      folderId
    };
  }

  function createAgentSetSkeleton(id, label, timestamp, includePrimaryAgent) {
    const now = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now();
    const agents = includePrimaryAgent
      ? [createAgentRecordSkeleton({ id: DEFAULT_AGENT_ID, name: DEFAULT_AGENT_LABEL, defaultProviderId: DEFAULT_PROVIDER }, now)]
      : [];
    return {
      id,
      label,
      agents,
      folders: [],
      createdAt: now,
      updatedAt: now,
      metadata: {}
    };
  }

  function sanitizeAgentFolderFallback(folder, timestamp) {
    const now = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now();
    const store = globalWindow?.SettingsStore;
    if (store && typeof store.sanitizeAiAgentFolder === 'function') {
      return store.sanitizeAiAgentFolder(folder, now);
    }
    if (!isPlainObject(folder)) return null;
    const id = typeof folder.id === 'string' ? folder.id.trim() : '';
    if (!id) return null;
    const parentId = typeof folder.parentId === 'string' ? (folder.parentId.trim() || null) : null;
    return {
      id,
      name: typeof folder.name === 'string' ? folder.name : 'Folder',
      parentId,
      createdAt: typeof folder.createdAt === 'number' && Number.isFinite(folder.createdAt) ? folder.createdAt : now,
      updatedAt: typeof folder.updatedAt === 'number' && Number.isFinite(folder.updatedAt) ? folder.updatedAt : now,
      metadata: isPlainObject(folder.metadata) ? { ...folder.metadata } : {}
    };
  }

  function sanitizeAgentSetFallback(candidate, id, ensurePrimaryAgent) {
    const now = Date.now();
    const base = isPlainObject(candidate) ? candidate : {};
    const label = typeof base.label === 'string' && base.label.trim()
      ? base.label.trim()
      : (id === 'main' ? 'Main' : titleCase(id));
    const agents = Array.isArray(base.agents)
      ? base.agents.map((agent) => createAgentRecordSkeleton(agent, now)).filter(Boolean)
      : [];
    if (ensurePrimaryAgent && !agents.length) {
      agents.push(createAgentRecordSkeleton({ id: DEFAULT_AGENT_ID, name: DEFAULT_AGENT_LABEL }, now));
    }
    const folders = Array.isArray(base.folders)
      ? base.folders.map((folder) => sanitizeAgentFolderFallback(folder, now)).filter(Boolean)
      : [];
    return {
      id,
      label,
      agents,
      folders,
      createdAt: typeof base.createdAt === 'number' && Number.isFinite(base.createdAt) ? base.createdAt : now,
      updatedAt: typeof base.updatedAt === 'number' && Number.isFinite(base.updatedAt) ? base.updatedAt : now,
      metadata: isPlainObject(base.metadata) ? { ...base.metadata } : {}
    };
  }

  function createFallbackAgentDefaults() {
    const now = Date.now();
    return {
      schemaVersion: 1,
      active: DEFAULT_AGENT_SET_ID,
      versions: {
        main: createAgentSetSkeleton('main', 'Main', now, true),
        draft: createAgentSetSkeleton('draft', 'Draft', now, false),
        test: createAgentSetSkeleton('test', 'Test', now, false)
      },
      history: [],
      lastMigratedAt: null,
      metadata: {}
    };
  }

  function sanitizeAgentSetsFallback(candidate) {
    const defaults = createFallbackAgentDefaults();
    const incoming = isPlainObject(candidate) ? candidate : {};
    const versions = {};
    const sourceVersions = isPlainObject(incoming.versions) ? incoming.versions : {};
    versions.main = sanitizeAgentSetFallback(sourceVersions.main, 'main', true);
    versions.draft = sanitizeAgentSetFallback(sourceVersions.draft, 'draft', false);
    versions.test = sanitizeAgentSetFallback(sourceVersions.test, 'test', false);
    const active = typeof incoming.active === 'string' && versions[incoming.active] ? incoming.active : defaults.active;
    const history = Array.isArray(incoming.history)
      ? incoming.history.filter((entry) => isPlainObject(entry)).map((entry) => ({ ...entry }))
      : [];
    const lastMigratedAt = typeof incoming.lastMigratedAt === 'number' && Number.isFinite(incoming.lastMigratedAt)
      ? incoming.lastMigratedAt
      : null;
    const metadata = isPlainObject(incoming.metadata) ? { ...incoming.metadata } : {};
    return {
      schemaVersion: 1,
      active,
      versions,
      history,
      lastMigratedAt,
      metadata
    };
  }

  function resolveTargetSetId(agentSets, requestedSetId) {
    const versions = isPlainObject(agentSets?.versions) ? agentSets.versions : {};
    if (requestedSetId && versions[requestedSetId]) {
      return requestedSetId;
    }
    if (agentSets && typeof agentSets.active === 'string' && versions[agentSets.active]) {
      return agentSets.active;
    }
    if (versions[DEFAULT_AGENT_SET_ID]) {
      return DEFAULT_AGENT_SET_ID;
    }
    const keys = Object.keys(versions);
    return keys.length ? keys[0] : DEFAULT_AGENT_SET_ID;
  }

  function findAgent(agentSets, agentId, setId) {
    const versions = isPlainObject(agentSets?.versions) ? agentSets.versions : {};
    const targetSetId = resolveTargetSetId(agentSets, setId);
    const set = versions[targetSetId];
    const agents = Array.isArray(set?.agents) ? set.agents : [];
    const fallbackId = typeof agentId === 'string' && agentId.trim()
      ? agentId.trim()
      : (targetSetId === DEFAULT_AGENT_SET_ID ? DEFAULT_AGENT_ID : (agents[0]?.id || DEFAULT_AGENT_ID));
    const index = agents.findIndex((entry) => entry && entry.id === fallbackId);
    const agent = index >= 0 ? agents[index] : null;
    return { setId: targetSetId, set, agent, agentIndex: index };
  }

  function ensureAgent(agentSets, agentId, setId, providerId) {
    const result = findAgent(agentSets, agentId, setId);
    let createdSet = false;
    let createdAgent = false;
    if (!isPlainObject(agentSets.versions)) {
      agentSets.versions = {};
    }
    if (!result.set) {
      const defaults = getAgentDefaults();
      const fallback = defaults.versions[result.setId] || createAgentSetSkeleton(result.setId, titleCase(result.setId), Date.now(), result.setId === DEFAULT_AGENT_SET_ID);
      agentSets.versions[result.setId] = fallback;
      result.set = agentSets.versions[result.setId];
      createdSet = true;
    }
    if (!Array.isArray(result.set.agents)) {
      result.set.agents = [];
    }
    if (!result.agent) {
      const now = Date.now();
      const newAgentId = typeof agentId === 'string' && agentId.trim()
        ? agentId.trim()
        : (result.setId === DEFAULT_AGENT_SET_ID ? DEFAULT_AGENT_ID : `agent-${now}`);
      const newAgentName = newAgentId === DEFAULT_AGENT_ID ? DEFAULT_AGENT_LABEL : titleCase(newAgentId);
      const newAgent = createAgentRecordSkeleton({
        id: newAgentId,
        name: newAgentName,
        type: DEFAULT_AGENT_TYPE,
        defaultProviderId: providerId || DEFAULT_PROVIDER
      }, now);
      result.set.agents = result.set.agents.slice();
      result.set.agents.push(newAgent);
      result.agent = newAgent;
      result.agentIndex = result.set.agents.length - 1;
      agentSets.versions[result.setId] = result.set;
      createdAgent = true;
    }
    result.createdSet = createdSet;
    result.createdAgent = createdAgent;
    return result;
  }

  function applyPromptUpdate(agent, providerId, promptValue, model) {
    if (!isPlainObject(agent.providers)) {
      agent.providers = {};
    }
    const safePrompt = typeof promptValue === 'string' ? promptValue : '';
    const now = Date.now();
    const existing = agent.providers[providerId];
    const nextModel = typeof model === 'string' ? model : (existing?.model || '');
    if (existing && existing.prompt === safePrompt && nextModel === (existing.model || '')) {
      return false;
    }
    const createdAt = existing?.createdAt && Number.isFinite(existing.createdAt) ? existing.createdAt : now;
    agent.providers[providerId] = {
      prompt: safePrompt,
      model: nextModel,
      createdAt,
      updatedAt: now
    };
    if (!agent.defaultProviderId) {
      agent.defaultProviderId = providerId;
    }
    agent.updatedAt = now;
    return true;
  }

  function commitAgentSetsMutation(mutableSets, context) {
    const now = Date.now();
    context.set.agents[context.agentIndex] = context.agent;
    context.set.updatedAt = now;
    mutableSets.versions[context.setId] = context.set;
    mutableSets.lastMigratedAt = now;
    persistAgentSets(mutableSets);
    return now;
  }

  function updateAgentPromptInSets(providerId, promptValue, agentTarget) {
    const agentSets = getAgentSets();
    const mutableSets = deepClone(agentSets);
    const parsed = parseAgentTarget(agentTarget);
    const context = ensureAgent(mutableSets, parsed.agentId, parsed.setId, providerId);
    let changed = false;
    if (parsed.name && context.agent.name !== parsed.name) {
      context.agent.name = parsed.name;
      changed = true;
    }
    if (parsed.type && context.agent.type !== parsed.type) {
      context.agent.type = parsed.type;
      changed = true;
    }
    if (parsed.defaultProviderId) {
      const normalizedDefault = normalizeProviderId(parsed.defaultProviderId);
      if (context.agent.defaultProviderId !== normalizedDefault) {
        context.agent.defaultProviderId = normalizedDefault;
        changed = true;
      }
    }
    const providerChanged = applyPromptUpdate(context.agent, providerId, promptValue, parsed.model);
    changed = changed || providerChanged;
    if (context.createdAgent || context.createdSet) {
      changed = true;
    }
    if (changed || parsed.forcePersist) {
      commitAgentSetsMutation(mutableSets, context);
      emitTelemetry('prompt.persisted', { providerId, agentId: context.agent.id, setId: context.setId });
    }
    return {
      changed: changed || parsed.forcePersist || false,
      agentId: context.agent.id,
      setId: context.setId
    };
  }

  function clearAgentPromptInSets(providerId, agentTarget) {
    const agentSets = getAgentSets();
    const mutableSets = deepClone(agentSets);
    const parsed = parseAgentTarget(agentTarget);
    const context = findAgent(mutableSets, parsed.agentId, parsed.setId);
    if (!context.agent || !context.set || !isPlainObject(context.agent.providers)) {
      return false;
    }
    if (!context.agent.providers[providerId]) {
      return false;
    }
    delete context.agent.providers[providerId];
    const now = Date.now();
    context.agent.updatedAt = now;
    if (!Object.keys(context.agent.providers).length) {
      const fallbackProvider = normalizeProviderId(context.agent.defaultProviderId || DEFAULT_PROVIDER);
      context.agent.providers[fallbackProvider] = {
        prompt: '',
        model: '',
        createdAt: now,
        updatedAt: now
      };
    }
    context.set.agents[context.agentIndex] = context.agent;
    context.set.updatedAt = now;
    mutableSets.versions[context.setId] = context.set;
    mutableSets.lastMigratedAt = now;
    persistAgentSets(mutableSets);
    emitTelemetry('prompt.cleared', { providerId, agentId: context.agent.id, setId: context.setId });
    return true;
  }

  function ensureDefaultAgentBaseline() {
    const agentSets = getAgentSets();
    const mutableSets = deepClone(agentSets);
    const context = ensureAgent(mutableSets, DEFAULT_AGENT_ID, DEFAULT_AGENT_SET_ID, DEFAULT_PROVIDER);
    if (context.createdAgent || context.createdSet) {
      commitAgentSetsMutation(mutableSets, context);
      emitTelemetry('baseline.initialised', { agentId: context.agent.id, setId: context.setId });
    }
  }

  function loadPrompt(providerId, agentTarget) {
    const id = normalizeProviderId(providerId);
    const parsed = parseAgentTarget(agentTarget);
    const agentSets = getAgentSets();
    const context = findAgent(agentSets, parsed.agentId, parsed.setId);
    if (context.agent && isPlainObject(context.agent.providers)) {
      const entry = context.agent.providers[id] || context.agent.providers[DEFAULT_PROVIDER];
      if (entry && typeof entry.prompt === 'string') {
        return entry.prompt;
      }
    }
    const manager = globalWindow?.settingsManager;
    if (manager?.getTranslationPromptForProvider) {
      const fromManager = manager.getTranslationPromptForProvider(id);
      if (typeof fromManager === 'string') return fromManager;
    }
    const state = getSettingsState();
    return getPromptFromSettings(state, id);
  }

  function applyPromptPatch(id, value) {
    const patch = { translationPromptByProvider: {} };
    patch.translationPromptByProvider[id] = value;
    if (id === DEFAULT_PROVIDER) {
      patch.translationPrompt = value;
    }
    if (globalWindow?.SettingsStore?.update) {
      try {
        globalWindow.SettingsStore.update(patch);
        return;
      } catch (_) {
        // fall back to local storage
      }
    }
    const local = readLocalSettings();
    const map = (local.translationPromptByProvider && typeof local.translationPromptByProvider === 'object')
      ? { ...local.translationPromptByProvider }
      : {};
    if (value === undefined) {
      delete map[id];
    } else {
      map[id] = value;
    }
    if (Object.keys(map).length) {
      local.translationPromptByProvider = map;
    } else {
      delete local.translationPromptByProvider;
    }
    if (id === DEFAULT_PROVIDER) {
      if (value === undefined) {
        delete local.translationPrompt;
      } else {
        local.translationPrompt = value;
      }
    }
    writeLocalSettings(local);
  }

  function savePrompt(providerId, text, agentTarget) {
    const id = normalizeProviderId(providerId);
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (globalWindow?.settingsManager?.setTranslationPromptForProvider) {
      globalWindow.settingsManager.setTranslationPromptForProvider(id, trimmed || '');
    } else {
      applyPromptPatch(id, trimmed ? trimmed : undefined);
    }
    updateAgentPromptInSets(id, trimmed, agentTarget);
    return trimmed || '';
  }

  function resetPrompt(providerId, agentTarget) {
    const id = normalizeProviderId(providerId);
    if (globalWindow?.settingsManager?.resetTranslationPromptForProvider) {
      globalWindow.settingsManager.resetTranslationPromptForProvider(id);
    } else {
      applyPromptPatch(id, undefined);
    }
    clearAgentPromptInSets(id, agentTarget);
  }

  function sanitizePromptMap(map) {
    if (!isPlainObject(map)) return {};
    const result = {};
    Object.keys(map).forEach((key) => {
      const providerId = normalizeProviderId(key);
      if (!providerId) return;
      const value = map[key];
      if (typeof value === 'string') {
        result[providerId] = value;
      }
    });
    return result;
  }

  function sanitizeModules(map) {
    if (!isPlainObject(map)) return undefined;
    const next = {};
    Object.keys(map).forEach((key) => {
      if (typeof key === 'string') {
        next[key] = !!map[key];
      }
    });
    return next;
  }

  function createBundleSnapshot() {
    const agentSets = getAgentSets();
    const settings = getSettingsState();
    const providerCatalog = getProviderCatalog();
    const snapshot = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      defaultProviderId: getDefaultProviderId(),
      providerCatalog: deepClone(providerCatalog),
      agentSets: deepClone(agentSets),
      settings: {
        translationPrompt: typeof settings.translationPrompt === 'string' ? settings.translationPrompt : '',
        translationPromptByProvider: sanitizePromptMap(settings.translationPromptByProvider),
        loggingLevel: typeof settings.loggingLevel === 'string' ? settings.loggingLevel : 'ERROR',
        modules: sanitizeModules(settings.modules) || {}
      }
    };
    return snapshot;
  }

  function exportBundle(options = {}) {
    const snapshot = createBundleSnapshot();
    emitTelemetry('export.bundle', {
      agents: Object.values(snapshot.agentSets?.versions || {}).reduce((total, set) => total + ((set?.agents || []).length), 0),
      providers: Object.keys(snapshot.settings.translationPromptByProvider || {}).length
    });
    const format = (options.format || 'object').toLowerCase();
    if (format === 'json') {
      return JSON.stringify(snapshot, null, 2);
    }
    return snapshot;
  }

  function applySettingsPatch(patch) {
    if (!patch) return;
    const store = getSettingsStore();
    if (store?.update) {
      try {
        store.update(patch);
        return;
      } catch (error) {
        console.warn('[AIPromptService] SettingsStore.update failed, falling back to local storage:', error);
      }
    }
    const current = readLocalSettings();
    const merged = { ...current };
    if (patch.translationPromptByProvider) {
      merged.translationPromptByProvider = patch.translationPromptByProvider;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'translationPrompt')) {
      merged.translationPrompt = patch.translationPrompt;
    }
    if (patch.loggingLevel) {
      merged.loggingLevel = patch.loggingLevel;
    }
    if (patch.modules) {
      merged.modules = { ...(merged.modules || {}), ...patch.modules };
    }
    writeLocalSettings(merged);
  }

  function importBundle(bundleInput, options = {}) {
    if (bundleInput === null || bundleInput === undefined) {
      throw new Error('[AIPromptService] importBundle requires bundle data');
    }
    let bundle = bundleInput;
    if (typeof bundleInput === 'string') {
      try {
        bundle = JSON.parse(bundleInput);
      } catch (error) {
        throw new Error(`[AIPromptService] Failed to parse bundle JSON: ${error?.message || error}`);
      }
    }
    if (!isPlainObject(bundle)) {
      throw new Error('[AIPromptService] Bundle must be an object');
    }
    if (bundle.schemaVersion !== undefined && bundle.schemaVersion !== 1) {
      throw new Error(`[AIPromptService] Unsupported bundle schema version: ${bundle.schemaVersion}`);
    }
    const sanitizedAgentSets = sanitizeAgentSetsFallback(bundle.agentSets);
    const prompts = sanitizePromptMap(bundle.settings?.translationPromptByProvider);
    const translationPrompt = typeof bundle.settings?.translationPrompt === 'string'
      ? bundle.settings.translationPrompt
      : undefined;
    const modulesPatch = sanitizeModules(bundle.settings?.modules);
    const loggingLevel = typeof bundle.settings?.loggingLevel === 'string'
      ? bundle.settings.loggingLevel
      : undefined;
    const defaultProviderId = typeof bundle.defaultProviderId === 'string'
      ? normalizeProviderId(bundle.defaultProviderId)
      : undefined;

    if (options.dryRun) {
      return {
        schemaVersion: 1,
        agentSets: sanitizedAgentSets,
        settings: {
          translationPrompt,
          translationPromptByProvider: prompts,
          modules: modulesPatch,
          loggingLevel,
          defaultProviderId
        }
      };
    }

    const previousSnapshot = createBundleSnapshot();

    persistAgentSets(sanitizedAgentSets);

    const settingsPatch = {
      translationPromptByProvider: prompts
    };
    if (translationPrompt !== undefined) {
      settingsPatch.translationPrompt = translationPrompt;
    }
    if (modulesPatch) {
      settingsPatch.modules = modulesPatch;
    }
    if (loggingLevel) {
      settingsPatch.loggingLevel = loggingLevel;
    }
    applySettingsPatch(settingsPatch);

    if (defaultProviderId) {
      try { localStorage.setItem(PROVIDER_STORAGE_KEY, defaultProviderId); } catch (_) {}
    }

    emitTelemetry('import.bundle', {
      agents: Object.values(sanitizedAgentSets?.versions || {}).reduce((total, set) => total + ((set?.agents || []).length), 0),
      providers: Object.keys(prompts).length
    });
    globalWindow?.LogService?.logInfo?.('AI Bundle', 'imported', {
      agentSets: Object.keys(sanitizedAgentSets?.versions || {}).length,
      providerCount: Object.keys(prompts).length
    });

    return {
      previous: previousSnapshot,
      imported: createBundleSnapshot()
    };
  }

  function getDefaultPrompt(providerId) {
    const id = normalizeProviderId(providerId);
    const manager = globalWindow?.AIInstructionManager;
    if (manager?.getRawTemplate) {
      const candidateKeys = [
        `vba-conversion:${id}`,
        `vba-conversion-${id}`,
        `vba-conversion/${id}`,
        'vba-conversion'
      ];
      for (let i = 0; i < candidateKeys.length; i += 1) {
        const template = manager.getRawTemplate(candidateKeys[i]);
        if (typeof template === 'string' && template.length) {
          return template;
        }
      }
    }
    return '';
  }

  function migrateLegacyPrompt() {
    if (legacyMigrated) return;
    legacyMigrated = true;
    const state = getSettingsState();
    const providerMap = isPlainObject(state.translationPromptByProvider)
      ? { ...state.translationPromptByProvider }
      : {};
    if (typeof state.translationPrompt === 'string' && providerMap[DEFAULT_PROVIDER] === undefined) {
      providerMap[DEFAULT_PROVIDER] = state.translationPrompt;
    }
    const providerKeys = Object.keys(providerMap);
    ensureDefaultAgentBaseline();
    if (!providerKeys.length) {
      emitTelemetry('migration.skip', { reason: 'no-legacy-prompts' });
      return;
    }
    emitTelemetry('migration.start', { providers: providerKeys.length });
    let changed = false;
    providerKeys.forEach((providerKey) => {
      const providerId = normalizeProviderId(providerKey);
      const promptText = typeof providerMap[providerKey] === 'string' ? providerMap[providerKey] : '';
      const result = updateAgentPromptInSets(providerId, promptText, {
        agentId: DEFAULT_AGENT_ID,
        setId: DEFAULT_AGENT_SET_ID,
        forcePersist: true
      });
      changed = changed || result.changed;
    });
    if (changed) {
      emitTelemetry('migration.complete', { providers: providerKeys.length });
    } else {
      emitTelemetry('migration.noop', { providers: providerKeys.length });
    }
  }

  const service = {
    getProviderCatalog,
    getDefaultProviderId,
    loadPrompt,
    savePrompt,
    resetPrompt,
    getDefaultPrompt,
    migrateLegacyPrompt,
    normalizeProviderId,
    exportBundle,
    importBundle,
    getAgentSetsSnapshot: () => getAgentSets(),
    getAgentTypes: () => AGENT_TYPES.slice(),
    getDefaultAgentId: () => DEFAULT_AGENT_ID,
    getDefaultAgentSetId: () => DEFAULT_AGENT_SET_ID
  };

  if (globalWindow) {
    globalWindow.AIPromptService = service;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = service;
  }
})();

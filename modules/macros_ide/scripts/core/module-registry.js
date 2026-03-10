(function(){
  // Idempotent guard for host iframe reuse / script reinjection (ADR-025/092)
  try {
    if (typeof window !== 'undefined' && window.__ModuleRegistryHandle && typeof window.__ModuleRegistryHandle.start === 'function') {
      try {
        window.__ModuleRegistryHandle.start()
      } catch (_) {}
      try {
        if (window.__ModuleRegistryHandle.api) window.ModuleRegistry = window.__ModuleRegistryHandle.api
      } catch (_) {}
      try {
        if (window.__ModuleRegistryHandle.modulesApi) {
          window.Modules = window.Modules || {}
          Object.assign(window.Modules, window.__ModuleRegistryHandle.modulesApi)
        }
      } catch (_) {}
      return
    }
  } catch (_) {}
   /**
   * ADR References:
   * - ADR-100-dynamic-module-registry
   * - ADR-026-plugin-architecture
   */
  const BUILTINS = ['logs','examples','external-scripts','ai','code-graph','debug-insights','search'];
  const SettingsStore = window.SettingsStore;
  const LEGACY_STORAGE_KEY = 'macros_plugin_settings';

  const state = {
    modules: Object.create(null)
  };
  let unsubscribeSettingsStore = null

  function readLegacyModules() {
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return (parsed && parsed.modules) || {};
    } catch(_) {
      return {};
    }
  }

  function writeLegacyModules(modules) {
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      parsed.modules = modules;
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(parsed));
    } catch(_) {
      // ignore persistence issues in legacy mode
    }
  }

  function ensureModuleFlags(map) {
    const result = {};
    BUILTINS.forEach((id) => {
      result[id] = map && id in map ? !!map[id] : true;
    });
    return result;
  }

  function hasModuleFlagsChanged(prev, next) {
    if (!prev || !next) return true
    for (let i = 0; i < BUILTINS.length; i += 1) {
      const id = BUILTINS[i]
      if (!!prev[id] !== !!next[id]) return true
    }
    return false
  }

  function dispatchChanged() {
    try { window.dispatchEvent(new CustomEvent('modules:changed', { detail: { modules: getEnabledMap() } })); } catch(_) {}
  }

  function teardownSettingsSubscription() {
    if (typeof unsubscribeSettingsStore === 'function') {
      try { unsubscribeSettingsStore() } catch (_) {}
    }
    unsubscribeSettingsStore = null
  }

  function hydrateState() {
    teardownSettingsSubscription()
    if (SettingsStore && typeof SettingsStore.getState === 'function') {
      const initial = SettingsStore.getState();
      state.modules = ensureModuleFlags(initial && initial.modules);
      if (typeof SettingsStore.subscribe === 'function') {
        let initialised = false;
        unsubscribeSettingsStore = SettingsStore.subscribe((settings) => {
          const next = ensureModuleFlags(settings && settings.modules);
          const changed = hasModuleFlagsChanged(state.modules, next)
          state.modules = next;
          if (initialised && changed) {
            dispatchChanged();
          }
          initialised = true;
        });
      }
    } else {
      const legacy = ensureModuleFlags(readLegacyModules());
      state.modules = legacy;
      writeLegacyModules(state.modules);
    }
  }

  function isEnabled(id) { return !!state.modules[id]; }
  function setEnabled(id, enabled) {
    if (!BUILTINS.includes(id)) return;
    const next = { ...state.modules, [id]: !!enabled };
    if (SettingsStore && typeof SettingsStore.update === 'function') {
      SettingsStore.update({ modules: next });
    } else {
      state.modules = next;
      writeLegacyModules(state.modules);
      dispatchChanged();
    }
  }
  function applySettings(map) {
    if (!map || typeof map !== 'object') return;
    const next = { ...state.modules };
    BUILTINS.forEach(id => { if (id in map) next[id] = !!map[id]; });
    if (SettingsStore && typeof SettingsStore.update === 'function') {
      SettingsStore.update({ modules: next });
    } else {
      state.modules = next;
      writeLegacyModules(state.modules);
      dispatchChanged();
    }
  }
  function getEnabledMap() { return { ...state.modules }; }

  // init on load
  hydrateState();

  const descriptors = new Map();
  const loadState = new Map();
  const descriptorLoadState = new Map();
  let builtinsPromise = null;

  function resolveBasePath(descriptor) {
    if (descriptor && descriptor.basePath) return descriptor.basePath.replace(/\/?$/, '/');
    return `modules/macros_ide/plugins/${descriptor?.id || ''}/`;
  }

  function ensureResourceArray(list) {
    return Array.isArray(list) ? list.filter(Boolean) : [];
  }

  function injectStyle(href) {
    if (!href) return Promise.resolve();
    if (document.querySelector(`link[rel="stylesheet"][href="${href}"]`)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = () => resolve();
      link.onerror = (err) => reject(err);
      document.head.appendChild(link);
    });
  }

  function injectScript(src) {
    if (!src) return Promise.resolve();
    if (document.querySelector(`script[src="${src}"]`)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.onload = () => resolve();
      script.onerror = (err) => reject(err);
      document.head.appendChild(script);
    });
  }

  async function loadResources(descriptor) {
    if (!descriptor) return true;
    const basePath = resolveBasePath(descriptor);
    const resources = descriptor.resources || {};
    const styles = ensureResourceArray(resources.styles);
    const scripts = ensureResourceArray(resources.scripts);

    for (const styleRel of styles) {
      const href = styleRel.startsWith('http') ? styleRel : `${basePath}${styleRel}`;
      await injectStyle(href);
    }

    for (const scriptRel of scripts) {
      const src = scriptRel.startsWith('http') ? scriptRel : `${basePath}${scriptRel}`;
      await injectScript(src);
    }

    return true;
  }

  function register(descriptor) {
    try {
      if (!descriptor || !descriptor.id) return false;
      descriptors.set(descriptor.id, descriptor);
      dispatchChanged();
      return true;
    } catch(_) { return false; }
  }
  function getDescriptor(id) { return descriptors.get(id) || null; }
  function getAllDescriptors() { return Array.from(descriptors.values()); }
  function getEnabledDescriptors(where) {
    return getAllDescriptors().filter(d => {
      if (!isEnabled(d.id)) return false;
      if (!where) return true;
      return Array.isArray(d.views) && d.views.some(view => view && view.where === where);
    });
  }
  function ensureDescriptorLoaded(id) {
    if (!id) return Promise.resolve(false);
    if (descriptorLoadState.has(id)) return descriptorLoadState.get(id);
    const descriptor = descriptors.get(id);
    const basePath = resolveBasePath(descriptor || { id });
    const src = `${basePath}index.js`;
    const loader = injectScript(src)
      .then(() => true)
      .catch((err) => {
        descriptorLoadState.delete(id);
        console.error('[ModuleRegistry] Failed to load descriptor script:', id, err);
        throw err;
      });
    descriptorLoadState.set(id, loader);
    return loader;
  }
 function ensureBuiltinsRegistered() {
   if (!builtinsPromise) {
      builtinsPromise = Promise.all(BUILTINS.map((id) => ensureDescriptorLoaded(id))).then(() => {
        try { window.debug?.trace?.('ModuleRegistry', 'Built-in descriptors loaded'); } catch (_) {}
        return true;
      })
        .then(() => true)
        .catch((err) => {
          console.error('[ModuleRegistry] Failed to preload builtin descriptors', err);
          return true; // continue even if some builtins failed
        });
   }
   return builtinsPromise;
 }
  const readyPromise = ensureBuiltinsRegistered();
  function whenReady() { return readyPromise; }
  function loadModule(id) {
    const descriptor = getDescriptor(id);
    if (!descriptor) return Promise.resolve(false);
    const current = loadState.get(id);
    if (current === 'loaded') return Promise.resolve(true);
    if (current && typeof current.then === 'function') return current;
    const loader = loadResources(descriptor)
      .then(() => {
        loadState.set(id, 'loaded');
        return true;
      })
      .catch((err) => {
        loadState.delete(id);
        throw err;
      });
    loadState.set(id, loader);
    return loader;
  }

  // Minimal Modules facade for future use
  window.Modules = window.Modules || {};
  window.Modules.register = register;
  window.Modules.getAllDescriptors = getAllDescriptors;
  window.Modules.loadModule = loadModule;
  window.Modules.ensureDescriptorLoaded = ensureDescriptorLoaded;
  const api = {
    isEnabled,
    setEnabled,
    applySettings,
    getEnabledMap,
    getDescriptor,
    getAllDescriptors,
    getEnabledDescriptors,
    loadModule,
    ensureDescriptorLoaded,
    ensureBuiltinsRegistered,
    whenReady,
    BUILTINS
  };
  window.ModuleRegistry = api

  try {
    window.__ModuleRegistryHandle = {
      start: hydrateState,
      stop: teardownSettingsSubscription,
      dispose: teardownSettingsSubscription,
      api,
      modulesApi: {
        register,
        getAllDescriptors,
        loadModule,
        ensureDescriptorLoaded
      }
    }
  } catch (_) {}
})();

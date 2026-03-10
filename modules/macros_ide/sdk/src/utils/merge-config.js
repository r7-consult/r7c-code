(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    const namespace = root.OnlyOfficeSDK = root.OnlyOfficeSDK || {};
    const utils = namespace.utils = namespace.utils || {};
    const exports = factory();
    utils.mergeConfig = exports.mergeConfig;
    utils.resolveMergeConfig = exports.resolveMergeConfig;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function mergeConfig(target = {}, source = {}) {
    const result = { ...target };
    Object.keys(source || {}).forEach((key) => {
      const incoming = source[key];
      if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
        result[key] = mergeConfig(result[key] || {}, incoming);
      } else {
        result[key] = incoming;
      }
    });
    return result;
  }

  function resolveMergeConfig(path) {
    const targetPath = path || './merge-config.js';

    try {
      if (typeof module !== 'undefined' && module.require) {
        const mod = module.require(targetPath);
        const fn = mod && (mod.mergeConfig || mod.default || mod);
        if (typeof fn === 'function') return fn;
      }
    } catch (_) {}

    try {
      if (typeof require === 'function') {
        const mod = require(targetPath);
        const fn = mod && (mod.mergeConfig || mod.default || mod);
        if (typeof fn === 'function') return fn;
      }
    } catch (_) {}

    const globalScope = typeof globalThis !== 'undefined' ? globalThis : root;
    const globalFn = globalScope?.OnlyOfficeSDK?.utils?.mergeConfig;
    return typeof globalFn === 'function' ? globalFn : mergeConfig;
  }

  return {
    mergeConfig,
    resolveMergeConfig,
    default: mergeConfig
  };
});

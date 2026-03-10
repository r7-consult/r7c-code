/**
 * @fileoverview Helper to resolve the mergeConfig utility across environments
 * @description Normalizes how core modules obtain the mergeConfig function
 */

const ROOT_SCOPE = typeof globalThis !== 'undefined'
    ? globalThis
    : (typeof window !== 'undefined' ? window : this);

const DEFAULT_MODULE_PATH = './merge-config.js';

/**
 * Attempts to require a module using CommonJS loaders.
 * @param {string} targetPath
 * @returns {*|null}
 */
function tryRequire(targetPath) {
    if (!targetPath) return null;

    try {
        if (typeof module !== 'undefined' && typeof module.require === 'function') {
            return module.require(targetPath);
        }
    } catch (_) {}

    try {
        if (typeof require === 'function') {
            return require(targetPath);
        }
    } catch (_) {}

    return null;
}

/**
 * Resolves a mergeConfig implementation from the supplied module export.
 * @param {*} mod
 * @param {string} originPath
 * @returns {Function|null}
 */
function resolveFromModule(mod, originPath) {
    if (!mod) return null;

    if (typeof mod.resolveMergeConfig === 'function') {
        const resolved = mod.resolveMergeConfig(originPath);
        if (typeof resolved === 'function') return resolved;
    }

    if (typeof mod.mergeConfig === 'function') return mod.mergeConfig;
    if (typeof mod.default === 'function') return mod.default;
    if (typeof mod === 'function') return mod;

    return null;
}

/**
 * Lightweight deep merge fallback mirroring merge-config.js behaviour.
 * @param {Object} target
 * @param {Object} source
 * @returns {Object}
 */
function fallbackMerge(target = {}, source = {}) {
    return Object.keys(source || {}).reduce((acc, key) => {
        const incoming = source[key];
        const isObject = incoming && typeof incoming === 'object' && !Array.isArray(incoming);
        acc[key] = isObject
            ? fallbackMerge(acc[key] || {}, incoming)
            : incoming;
        return acc;
    }, { ...target });
}

/**
 * Returns a mergeConfig function resilient to the current runtime.
 * @param {string} [originPath='../utils/merge-config.js']
 * @returns {Function}
 */
function getMergeConfig(originPath = '../utils/merge-config.js') {
    const moduleExport = tryRequire(originPath)
        || tryRequire(DEFAULT_MODULE_PATH);

    const mergeFn = resolveFromModule(moduleExport, originPath)
        || resolveFromModule(ROOT_SCOPE?.OnlyOfficeSDK?.utils, originPath)
        || resolveFromModule(tryRequire(DEFAULT_MODULE_PATH), originPath)
        || fallbackMerge;

    return mergeFn;
}

module.exports = {
    getMergeConfig
};

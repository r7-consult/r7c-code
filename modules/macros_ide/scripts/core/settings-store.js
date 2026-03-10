/**
 * ADR References:
 * - ADR-019-settings-manager
 * - ADR-026-plugin-architecture
 * - ADR-036-ai-agent-foundations
 *
 * @fileoverview Centralised persistence layer for macros plugin settings.
 * Provides a single source of truth for reading, writing, and observing
 * `macros_plugin_settings` values while applying defaults and guarding against
 * localStorage failures.
 */
(function () {
    const STORAGE_KEY = 'macros_plugin_settings';

    const ALLOWED_LOG_LEVELS = Object.freeze(['OFF', 'FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE']);
    const ALLOWED_CONSOLE_OUTPUT_LEVELS = Object.freeze([...ALLOWED_LOG_LEVELS, 'ALL']);
    const LOG_LEVEL_PRIORITY = Object.freeze({
        OFF: -1,
        FATAL: 0,
        ERROR: 1,
        WARN: 2,
        INFO: 3,
        DEBUG: 4,
        TRACE: 5
    });
    const DEFAULT_LOG_LEVEL = 'INFO';
    const DEFAULT_CONSOLE_OUTPUT_LEVEL = 'WARN';
    const DEFAULT_THEME = 'dark';
    const DEFAULT_CHECKPOINT_SIZE = 20;
    const MIN_CHECKPOINT_SIZE = 1;
    const MAX_CHECKPOINT_SIZE = 500;
    const DEFAULT_SQLITE_NOTEBOOK_MAX_FILE_MB = 100;
    const DEFAULT_SQLITE_NOTEBOOK_WARN_FILE_MB = 50;
    const MIN_SQLITE_NOTEBOOK_FILE_MB = 1;
    const MAX_SQLITE_NOTEBOOK_FILE_MB = 2048;

    const DEFAULTS = Object.freeze({
        showExamples: true,
        windowWidth: 800,
        windowHeight: 600,
        editorFontFamily: 'Consolas',
        editorFontSize: 13,
        theme: 'dark',
        interactionLoggerEnabled: false,
        // WASM-only extractor; legacy engine modes kept only for backwards
        // compatibility with existing stored settings.
        vbaDecoderEngine: 'wasm',
        translationPrompt: undefined,
        translationPromptByProvider: undefined,
        loggingLevel: DEFAULT_LOG_LEVEL,
        consoleOutputLevel: DEFAULT_CONSOLE_OUTPUT_LEVEL,
        loggingCategories: {},
        logCheckpointSize: DEFAULT_CHECKPOINT_SIZE,
        modules: {
            examples: true,
            'external-scripts': true,
            logs: true,
            ai: true
        },
        aiAgentSets: undefined,
        aiConnections: [],
        useCurrentWorkbookAsSource: true,
        sqliteNotebookEnforceFileSizeLimit: true,
        sqliteNotebookMaxFileSizeMb: DEFAULT_SQLITE_NOTEBOOK_MAX_FILE_MB,
        sqliteNotebookWarnFileSizeMb: DEFAULT_SQLITE_NOTEBOOK_WARN_FILE_MB
    });

    const AI_AGENT_SCHEMA_VERSION = 1;
    const AI_AGENT_SET_IDS = Object.freeze(['main', 'draft', 'test']);
    const AI_AGENT_ALLOWED_TYPES = Object.freeze(['orchestrator']);
    const AI_AGENT_SET_LABELS = Object.freeze({
        main: 'Main',
        draft: 'Draft',
        test: 'Test'
    });
    const DEFAULT_AGENT_TYPE = 'orchestrator';
    const DEFAULT_MAIN_AGENT_ID = 'agent-main';

    const listeners = new Set();
    let fallbackStore = {};

    /**
     * @param {any} value
     * @returns {boolean}
     */
    function isPlainObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    /**
     * @template T
     * @param {T} value
     * @returns {T}
     */
    function deepClone(value) {
        if (value === null || typeof value !== 'object') {
            return value;
        }

        if (typeof structuredClone === 'function') {
            try {
                return structuredClone(value);
            } catch (_) {}
        }

        return JSON.parse(JSON.stringify(value));
    }

    /**
     * @param {object} target
     * @param {object} source
     * @returns {object}
     */
    function deepMerge(target, source) {
        const output = { ...target };
        if (!isPlainObject(source)) {
            return output;
        }
        Object.keys(source).forEach((key) => {
            const next = source[key];
            if (isPlainObject(next) && isPlainObject(output[key])) {
                output[key] = deepMerge(output[key], next);
            } else if (next !== undefined) {
                output[key] = next;
            }
        });
        return output;
    }

    /**
     * Merge patch into target. When a patch value is undefined the key is removed.
     * @param {object} target
     * @param {object} patch
     * @returns {object}
     */
    function mergePatch(target, patch) {
        const output = { ...target };
        if (!isPlainObject(patch)) {
            return output;
        }
        Object.keys(patch).forEach((key) => {
            const value = patch[key];
            if (value === undefined) {
                delete output[key];
                return;
            }
            if (isPlainObject(value) && isPlainObject(output[key])) {
                output[key] = mergePatch(output[key], value);
            } else {
                output[key] = value;
            }
        });
        return output;
    }

    /**
     * @returns {object}
     */
    function readRaw() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return deepClone(fallbackStore);
            return JSON.parse(raw);
        } catch (error) {
            console.warn('[SettingsStore] Falling back to in-memory store:', error);
            return deepClone(fallbackStore);
        }
    }

    /**
     * @param {object} value
     * @returns {boolean}
     */
    function writeRaw(value) {
        const payload = deepClone(value);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
            fallbackStore = payload;
            return true;
        } catch (error) {
            console.warn('[SettingsStore] Persisting to localStorage failed, caching in memory:', error);
            fallbackStore = payload;
            return false;
        }
    }

    /**
     * Ensure modules map contains all built-in module flags.
     * @param {object} modules
     * @returns {object}
     */
    function ensureModuleDefaults(modules) {
        const defaults = DEFAULTS.modules;
        const incoming = isPlainObject(modules) ? modules : {};
        const result = {};
        Object.keys(defaults).forEach((key) => {
            result[key] = key in incoming ? !!incoming[key] : !!defaults[key];
        });
        return result;
    }

    function toTimestamp(value, fallback) {
        if (typeof value === 'number' && Number.isFinite(value)) {
            return value;
        }
        return fallback;
    }

    function deepEqual(a, b) {
        try {
            return JSON.stringify(a) === JSON.stringify(b);
        } catch (_) {
            return false;
        }
    }

    function sanitizeCheckpointSize(value) {
        const num = Number(value);
        if (!Number.isFinite(num)) return DEFAULT_CHECKPOINT_SIZE;
        const floored = Math.floor(num);
        if (floored < MIN_CHECKPOINT_SIZE) return MIN_CHECKPOINT_SIZE;
        if (floored > MAX_CHECKPOINT_SIZE) return MAX_CHECKPOINT_SIZE;
        return floored;
    }

    function sanitizeBoolean(value, fallback) {
        if (value === true || value === false) return value;
        return !!fallback;
    }

    function sanitizeIntInRange(value, fallback, minValue, maxValue) {
        const num = Number(value);
        if (!Number.isFinite(num)) return fallback;
        const floored = Math.floor(num);
        if (floored < minValue) return minValue;
        if (floored > maxValue) return maxValue;
        return floored;
    }

    function sanitizeAgentProviders(map, now) {
        if (!isPlainObject(map)) {
            return {};
        }
        const providers = {};
        Object.keys(map).forEach((key) => {
            if (typeof key !== 'string') {
                return;
            }
            const providerId = key.trim().toLowerCase();
            if (!providerId) {
                return;
            }
            const entry = map[key];
            if (!isPlainObject(entry)) {
                return;
            }
            const prompt = typeof entry.prompt === 'string'
                ? entry.prompt
                : (typeof entry.value === 'string' ? entry.value : '');
            providers[providerId] = {
                prompt,
                model: typeof entry.model === 'string' ? entry.model : '',
                createdAt: toTimestamp(entry.createdAt, now),
                updatedAt: toTimestamp(entry.updatedAt, now)
            };
        });
        return providers;
    }

    function sanitizeAgent(agent, now, folderIds) {
        if (!isPlainObject(agent)) {
            return null;
        }
        const id = typeof agent.id === 'string' && agent.id.trim() ? agent.id.trim() : null;
        if (!id) {
            return null;
        }
        const name = typeof agent.name === 'string' && agent.name.trim() ? agent.name.trim() : 'Untitled Agent';
        const normalizedType = typeof agent.type === 'string'
            ? agent.type.trim().toLowerCase()
            : '';
        const type = AI_AGENT_ALLOWED_TYPES.includes(normalizedType)
            ? normalizedType
            : DEFAULT_AGENT_TYPE;
        const defaultProviderId = typeof agent.defaultProviderId === 'string' && agent.defaultProviderId.trim()
            ? agent.defaultProviderId.trim().toLowerCase()
            : 'openai';
        const providers = sanitizeAgentProviders(agent.providers, now);
        if (!providers[defaultProviderId]) {
            providers[defaultProviderId] = {
                prompt: '',
                model: '',
                createdAt: now,
                updatedAt: now
            };
        }
        let folderId = typeof agent.folderId === 'string' && agent.folderId.trim() ? agent.folderId.trim() : null;
        if (folderId && folderIds && !folderIds.has(folderId)) {
            folderId = null;
        }
        return {
            id,
            name,
            type,
            defaultProviderId,
            description: typeof agent.description === 'string' ? agent.description : '',
            tags: Array.isArray(agent.tags) ? agent.tags.filter((value) => typeof value === 'string') : [],
            providers,
            createdAt: toTimestamp(agent.createdAt, now),
            updatedAt: toTimestamp(agent.updatedAt, now),
            metadata: isPlainObject(agent.metadata) ? { ...agent.metadata } : {},
            folderId
        };
    }

    function sanitizeAgentFolder(folder, now) {
        if (!isPlainObject(folder)) {
            return null;
        }
        const id = typeof folder.id === 'string' && folder.id.trim() ? folder.id.trim() : null;
        if (!id) {
            return null;
        }
        return {
            id,
            name: typeof folder.name === 'string' ? folder.name : 'Folder',
            parentId: typeof folder.parentId === 'string' && folder.parentId.trim()
                ? folder.parentId.trim()
                : null,
            createdAt: toTimestamp(folder.createdAt, now),
            updatedAt: toTimestamp(folder.updatedAt, now),
            metadata: isPlainObject(folder.metadata) ? { ...folder.metadata } : {}
        };
    }

    const AI_CONNECTION_STATUSES = Object.freeze(['unknown', 'ok', 'warning', 'error']);

    function normaliseConnectionStatus(value) {
        if (typeof value !== 'string') return 'unknown';
        const normalized = value.trim().toLowerCase();
        return AI_CONNECTION_STATUSES.includes(normalized) ? normalized : 'unknown';
    }

    function normaliseConnectionModels(list) {
        if (!Array.isArray(list)) {
            return [];
        }
        const models = [];
        const seen = new Set();
        list.forEach((item) => {
            let id = null;
            let note = '';
            if (typeof item === 'string') {
                id = item.trim();
            } else if (isPlainObject(item)) {
                if (typeof item.id === 'string') {
                    id = item.id.trim();
                }
                if (typeof item.note === 'string') {
                    note = item.note;
                }
            }
            if (id && !seen.has(id)) {
                seen.add(id);
                models.push({ id, note });
            }
        });
        return models;
    }

    function sanitizeAiConnection(entry) {
        if (!isPlainObject(entry)) {
            return null;
        }
        const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : null;
        if (!id) {
            return null;
        }
        const now = Date.now();
        const providerId = typeof entry.providerId === 'string' && entry.providerId.trim()
            ? entry.providerId.trim().toLowerCase()
            : 'openai';
        const name = typeof entry.name === 'string' && entry.name.trim()
            ? entry.name.trim()
            : `${providerId.toUpperCase()} Connection`;
        const models = normaliseConnectionModels(entry.models);
        let primaryModelId = typeof entry.primaryModelId === 'string'
            ? entry.primaryModelId.trim()
            : '';
        if (primaryModelId && !models.some((model) => model.id === primaryModelId)) {
            primaryModelId = models[0]?.id || '';
        }
        if (!primaryModelId && models.length) {
            primaryModelId = models[0].id;
        }
        const comment = typeof entry.comment === 'string' ? entry.comment : '';
        const tags = Array.isArray(entry.tags)
            ? entry.tags.filter((tag) => typeof tag === 'string' && tag.trim()).map((tag) => tag.trim())
            : [];
        const status = normaliseConnectionStatus(entry.status);
        const createdAt = toTimestamp(entry.createdAt, now);
        const updatedAt = toTimestamp(entry.updatedAt, createdAt);
        const lastTestedAt = toTimestamp(entry.lastTestedAt, null);
        const metadata = isPlainObject(entry.metadata) ? { ...entry.metadata } : {};
        return {
            id,
            providerId,
            name,
            models,
            primaryModelId,
            comment,
            tags,
            status,
            createdAt,
            updatedAt,
            lastTestedAt,
            metadata
        };
    }

    function ensureAiConnections(value) {
        if (!Array.isArray(value)) {
            return [];
        }
        const ordered = [];
        const seen = new Set();
        value.forEach((entry) => {
            const sanitized = sanitizeAiConnection(entry);
            if (!sanitized) return;
            if (seen.has(sanitized.id)) return;
            seen.add(sanitized.id);
            ordered.push(sanitized);
        });
        return ordered;
    }

    function createDefaultMainAgent(now) {
        return {
            id: DEFAULT_MAIN_AGENT_ID,
            name: 'Main Agent',
            type: DEFAULT_AGENT_TYPE,
            defaultProviderId: 'openai',
            description: '',
            tags: [],
            providers: {
                openai: {
                    prompt: '',
                    model: '',
                    createdAt: now,
                    updatedAt: now
                }
            },
            createdAt: now,
            updatedAt: now,
            metadata: {},
            folderId: null
        };
    }

    function ensureAgentSetRecord(record, id, timestamp) {
        const now = toTimestamp(timestamp, Date.now());
        const base = isPlainObject(record) ? record : {};
        const folders = Array.isArray(base.folders)
            ? base.folders.map((folder) => sanitizeAgentFolder(folder, now)).filter(Boolean)
            : [];
        const folderIds = new Set(folders.map((folder) => folder.id));
        const agents = Array.isArray(base.agents)
            ? base.agents.map((agent) => sanitizeAgent(agent, now, folderIds)).filter(Boolean)
            : [];
        if (!agents.length && id === 'main') {
            agents.push(createDefaultMainAgent(now));
        } else {
            agents.forEach((agent) => {
                if (agent.folderId && !folderIds.has(agent.folderId)) {
                    agent.folderId = null;
                }
            });
        }
        return {
            id,
            label: typeof base.label === 'string' && base.label.trim() ? base.label.trim() : (AI_AGENT_SET_LABELS[id] || id),
            agents,
            folders,
            createdAt: toTimestamp(base.createdAt, now),
            updatedAt: toTimestamp(base.updatedAt, now),
            metadata: isPlainObject(base.metadata) ? { ...base.metadata } : {}
        };
    }

    function createDefaultAgentSets() {
        const now = Date.now();
        const versions = {};
        AI_AGENT_SET_IDS.forEach((id) => {
            versions[id] = ensureAgentSetRecord({}, id, now);
        });
        return {
            schemaVersion: AI_AGENT_SCHEMA_VERSION,
            active: 'main',
            versions,
            history: [],
            lastMigratedAt: null,
            metadata: {}
        };
    }

    function sanitizeTheme(theme) {
        const normalized = typeof theme === 'string' ? theme.trim().toLowerCase() : DEFAULT_THEME;
        if (normalized === 'light') {
            return 'light';
        }
        return DEFAULT_THEME;
    }

    function sanitizeLoggingLevel(level) {
        const normalized = typeof level === 'string' ? level.trim().toUpperCase() : DEFAULT_LOG_LEVEL;
        if (!ALLOWED_LOG_LEVELS.includes(normalized)) {
            return DEFAULT_LOG_LEVEL;
        }
        return normalized;
    }

    function sanitizeConsoleOutputLevel(level) {
        const normalized = typeof level === 'string' ? level.trim().toUpperCase() : DEFAULT_CONSOLE_OUTPUT_LEVEL;
        if (!ALLOWED_CONSOLE_OUTPUT_LEVELS.includes(normalized)) {
            return DEFAULT_CONSOLE_OUTPUT_LEVEL;
        }
        return normalized;
    }

    function resolveLogPriority(level) {
        return LOG_LEVEL_PRIORITY[level] ?? LOG_LEVEL_PRIORITY[DEFAULT_LOG_LEVEL];
    }

    function clampLogLevelToGlobal(level, globalLevel) {
        const requested = sanitizeLoggingLevel(level);
        const global = sanitizeLoggingLevel(globalLevel);
        if (resolveLogPriority(requested) > resolveLogPriority(global)) {
            return global;
        }
        return requested;
    }

    function sanitizeRateLimitConfig(rateLimit) {
        if (typeof window === 'undefined') return null;
        const utils = window.LoggingUtils;
        if (!utils || typeof utils.sanitizeRateLimitConfig !== 'function') return null;
        return utils.sanitizeRateLimitConfig(rateLimit);
    }

    function ensureLoggingCategories(value) {
        if (!value || typeof value !== 'object') return {};
        const output = {};
        Object.keys(value).forEach((category) => {
            const source = value[category];
            if (!source || typeof source !== 'object') return;
            const level = sanitizeLoggingLevel(source.level);
            const result = { level };
            const rateLimit = sanitizeRateLimitConfig(source.rateLimit);
            if (rateLimit) result.rateLimit = rateLimit;
            output[category] = result;
        });
        return output;
    }

    function applyRuntimeLoggingLevel(level) {
        const normalized = sanitizeLoggingLevel(level);
        if (typeof window === 'undefined') return normalized;
        try {
            window.__MacrosPendingLogLevel = normalized;
        } catch (_) {}
        try {
            const logService = window.LogService;
            if (logService && typeof logService.setLevel === 'function') {
                logService.setLevel(normalized);
            } else if (window.log4js && typeof window.log4js.setGlobalLevel === 'function') {
                window.log4js.setGlobalLevel(normalized);
                try { window.log4js.setCategoryLevel?.('captured-console', normalized); } catch (_) {}
            }
        } catch (error) {
            console.warn('[SettingsStore] Failed to apply logging level at runtime:', error);
        }
        try {
            const registry = window.LoggingRegistry;
            if (registry && typeof registry.getCategoryConfigs === 'function') {
                const configs = registry.getCategoryConfigs();
                Object.keys(configs).forEach((category) => {
                    if (category === 'default' || category === 'captured-console') return;
                    const categoryLevel = sanitizeLoggingLevel(configs[category]?.level) || normalized;
                    const effectiveLevel = clampLogLevelToGlobal(categoryLevel, normalized);
                    try {
                        window.log4js?.setCategoryLevel?.(category, effectiveLevel);
                        window.LogService?.setLevel?.(effectiveLevel, category);
                    } catch (_) {}
                });
            }
            const overrides = ensureLoggingCategories(cache.loggingCategories);
            Object.keys(overrides).forEach((category) => {
                const overrideLevel = sanitizeLoggingLevel(overrides[category]?.level);
                if (overrideLevel) {
                    const effectiveLevel = clampLogLevelToGlobal(overrideLevel, normalized);
                    try {
                        window.log4js?.setCategoryLevel?.(category, effectiveLevel);
                        window.LogService?.setLevel?.(effectiveLevel, category);
                    } catch (_) {}
                }
            });
        } catch (_) {}
        try {
            if (window.debug && typeof window.debug.setMode === 'function') {
                const map = { OFF: 0, FATAL: 0, ERROR: 0, WARN: 1, INFO: 2, DEBUG: 3, TRACE: 4 };
                const numeric = map[normalized] ?? 0;
                window.debug.setMode(true, numeric);
            }
        } catch (_) {}
        return normalized;
    }

    function applyRuntimeConsoleOutputLevel(level) {
        const normalized = sanitizeConsoleOutputLevel(level);
        if (typeof window === 'undefined') return normalized;
        try {
            window.__MacrosConsoleOutputLevel = normalized;
        } catch (_) {}
        return normalized;
    }

    function ensureAiAgentSets(value) {
        if (value === undefined) {
            return createDefaultAgentSets();
        }
        const now = Date.now();
        const base = isPlainObject(value) ? value : {};
        const versions = {};
        const incomingVersions = isPlainObject(base.versions) ? base.versions : {};
        AI_AGENT_SET_IDS.forEach((id) => {
            versions[id] = ensureAgentSetRecord(incomingVersions[id], id, now);
        });
        const history = Array.isArray(base.history)
            ? base.history.filter((entry) => isPlainObject(entry)).map((entry) => ({ ...entry }))
            : [];
        return {
            schemaVersion: AI_AGENT_SCHEMA_VERSION,
            active: typeof base.active === 'string' && AI_AGENT_SET_IDS.includes(base.active) ? base.active : 'main',
            versions,
            history,
            lastMigratedAt: typeof base.lastMigratedAt === 'number' && Number.isFinite(base.lastMigratedAt)
                ? base.lastMigratedAt
                : null,
            metadata: isPlainObject(base.metadata) ? { ...base.metadata } : {}
        };
    }

    /**
     * Apply defaults to an arbitrary settings object.
     * @param {object} raw
     * @returns {object}
     */
    function applyDefaults(raw) {
        const withDefaults = deepMerge(DEFAULTS, isPlainObject(raw) ? raw : {});
        withDefaults.modules = ensureModuleDefaults(withDefaults.modules);
        withDefaults.aiAgentSets = ensureAiAgentSets(withDefaults.aiAgentSets);
        withDefaults.aiConnections = ensureAiConnections(withDefaults.aiConnections);
        withDefaults.theme = sanitizeTheme(withDefaults.theme);
        withDefaults.loggingLevel = sanitizeLoggingLevel(withDefaults.loggingLevel);
        withDefaults.consoleOutputLevel = sanitizeConsoleOutputLevel(withDefaults.consoleOutputLevel);
        withDefaults.loggingCategories = ensureLoggingCategories(withDefaults.loggingCategories);
        withDefaults.logCheckpointSize = sanitizeCheckpointSize(withDefaults.logCheckpointSize);
        withDefaults.useCurrentWorkbookAsSource = sanitizeBoolean(withDefaults.useCurrentWorkbookAsSource, true);
        withDefaults.sqliteNotebookEnforceFileSizeLimit = sanitizeBoolean(withDefaults.sqliteNotebookEnforceFileSizeLimit, true);
        withDefaults.sqliteNotebookMaxFileSizeMb = sanitizeIntInRange(
            withDefaults.sqliteNotebookMaxFileSizeMb,
            DEFAULT_SQLITE_NOTEBOOK_MAX_FILE_MB,
            MIN_SQLITE_NOTEBOOK_FILE_MB,
            MAX_SQLITE_NOTEBOOK_FILE_MB
        );
        withDefaults.sqliteNotebookWarnFileSizeMb = sanitizeIntInRange(
            withDefaults.sqliteNotebookWarnFileSizeMb,
            DEFAULT_SQLITE_NOTEBOOK_WARN_FILE_MB,
            0,
            withDefaults.sqliteNotebookMaxFileSizeMb
        );
        ['__logLevelMigrated', '__logLevelMigrated_v2', '__themeMigrated_v1'].forEach((key) => {
            if (Object.prototype.hasOwnProperty.call(withDefaults, key)) {
                delete withDefaults[key];
            }
        });
        return withDefaults;
    }

    const initialRaw = readRaw();
    let cache = applyDefaults(initialRaw);
    applyRuntimeLoggingLevel(cache.loggingLevel);
    applyRuntimeConsoleOutputLevel(cache.consoleOutputLevel);

    const MIGRATION_FLAG = '__logLevelMigrated_v2';
    const THEME_MIGRATION_FLAG = '__themeMigrated_v1';
    const noisyLevels = new Set(['TRACE', 'DEBUG', 'INFO', 'WARN']);
    let migrationApplied = false;
    let migratedRaw = (initialRaw && typeof initialRaw === 'object') ? { ...initialRaw } : {};

    // REMOVED: Aggressive log level migration that resets DEBUG/INFO/WARN/TRACE to ERROR
    // This was overwriting user's intentional debug settings without consent.
    // Users who need ERROR level can set it manually in Settings dialog.
    /*
    if ((initialRaw?.[MIGRATION_FLAG] !== true) && noisyLevels.has(cache.loggingLevel)) {
        migratedRaw.loggingLevel = DEFAULT_LOG_LEVEL;
        migratedRaw[MIGRATION_FLAG] = true;
        migrationApplied = true;
    }
    */

    if (initialRaw?.[THEME_MIGRATION_FLAG] !== true) {
        const sanitizedTheme = sanitizeTheme(initialRaw?.theme);
        if (sanitizedTheme !== initialRaw?.theme) {
            migratedRaw.theme = sanitizedTheme;
        }
        migratedRaw[THEME_MIGRATION_FLAG] = true;
        migrationApplied = true;
    }

    if (migrationApplied) {
        persist(migratedRaw);
        cache = applyDefaults(readRaw());
    }

    /**
     * @param {object} nextRaw
     * @returns {boolean}
     */
    function hasStateChanged(nextRaw) {
        try {
            return JSON.stringify(readRaw()) !== JSON.stringify(nextRaw);
        } catch (_) {
            return true;
        }
    }

    /**
     * Notify listeners and broadcast DOM event.
     */
    function notify() {
        applyRuntimeLoggingLevel(cache.loggingLevel);
        applyRuntimeConsoleOutputLevel(cache.consoleOutputLevel);
        const snapshot = deepClone(cache);
        listeners.forEach((listener) => {
            try {
                listener(snapshot);
            } catch (error) {
                console.warn('[SettingsStore] Listener error:', error);
            }
        });
        try {
            window.dispatchEvent(new CustomEvent('settings:changed', { detail: { settings: snapshot } }));
        } catch (_) {
            // ignore failures
        }
    }

    /**
     * Persist new raw settings and refresh cache.
     * @param {object} nextRaw
     */
    function persist(nextRaw) {
        writeRaw(nextRaw);
        cache = applyDefaults(nextRaw);
        applyRuntimeLoggingLevel(cache.loggingLevel);
        applyRuntimeConsoleOutputLevel(cache.consoleOutputLevel);
        notify();
    }

    /**
     * @returns {object}
     */
    function getState() {
        return deepClone(cache);
    }

    /**
     * @returns {object}
     */
    function getDefaults() {
        return deepClone(DEFAULTS);
    }

    /**
     * Replace persisted settings with provided object.
     * @param {object} settings
     */
    function setState(settings) {
        if (!isPlainObject(settings)) {
            settings = {};
        }
        const sanitised = { ...settings };
        sanitised.modules = ensureModuleDefaults(sanitised.modules);
        sanitised.aiAgentSets = ensureAiAgentSets(sanitised.aiAgentSets);
        sanitised.aiConnections = ensureAiConnections(sanitised.aiConnections);
        sanitised.loggingCategories = ensureLoggingCategories(sanitised.loggingCategories);
        sanitised.logCheckpointSize = sanitizeCheckpointSize(sanitised.logCheckpointSize);
        sanitised.interactionLoggerEnabled = sanitizeBoolean(
            sanitised.interactionLoggerEnabled,
            DEFAULTS.interactionLoggerEnabled
        );
        sanitised.useCurrentWorkbookAsSource = sanitizeBoolean(
            sanitised.useCurrentWorkbookAsSource,
            DEFAULTS.useCurrentWorkbookAsSource
        );
        sanitised.sqliteNotebookEnforceFileSizeLimit = sanitizeBoolean(
            sanitised.sqliteNotebookEnforceFileSizeLimit,
            DEFAULTS.sqliteNotebookEnforceFileSizeLimit
        );
        sanitised.sqliteNotebookMaxFileSizeMb = sanitizeIntInRange(
            sanitised.sqliteNotebookMaxFileSizeMb,
            DEFAULT_SQLITE_NOTEBOOK_MAX_FILE_MB,
            MIN_SQLITE_NOTEBOOK_FILE_MB,
            MAX_SQLITE_NOTEBOOK_FILE_MB
        );
        sanitised.sqliteNotebookWarnFileSizeMb = sanitizeIntInRange(
            sanitised.sqliteNotebookWarnFileSizeMb,
            DEFAULT_SQLITE_NOTEBOOK_WARN_FILE_MB,
            0,
            sanitised.sqliteNotebookMaxFileSizeMb
        );
        if (!hasStateChanged(sanitised)) return;
        persist(sanitised);
    }

    /**
     * Merge partial update into persisted settings.
     * @param {object} patch
     */
    function update(patch) {
        if (!isPlainObject(patch)) {
            return;
        }
        const currentRaw = readRaw();
        const merged = mergePatch(currentRaw, patch);
        merged.modules = ensureModuleDefaults(merged.modules);
        merged.aiAgentSets = ensureAiAgentSets(merged.aiAgentSets);
        merged.aiConnections = ensureAiConnections(merged.aiConnections);
        merged.loggingCategories = ensureLoggingCategories(merged.loggingCategories);
        merged.logCheckpointSize = sanitizeCheckpointSize(merged.logCheckpointSize);
        merged.interactionLoggerEnabled = sanitizeBoolean(
            merged.interactionLoggerEnabled,
            DEFAULTS.interactionLoggerEnabled
        );
        merged.useCurrentWorkbookAsSource = sanitizeBoolean(
            merged.useCurrentWorkbookAsSource,
            DEFAULTS.useCurrentWorkbookAsSource
        );
        merged.sqliteNotebookEnforceFileSizeLimit = sanitizeBoolean(
            merged.sqliteNotebookEnforceFileSizeLimit,
            DEFAULTS.sqliteNotebookEnforceFileSizeLimit
        );
        merged.sqliteNotebookMaxFileSizeMb = sanitizeIntInRange(
            merged.sqliteNotebookMaxFileSizeMb,
            DEFAULT_SQLITE_NOTEBOOK_MAX_FILE_MB,
            MIN_SQLITE_NOTEBOOK_FILE_MB,
            MAX_SQLITE_NOTEBOOK_FILE_MB
        );
        merged.sqliteNotebookWarnFileSizeMb = sanitizeIntInRange(
            merged.sqliteNotebookWarnFileSizeMb,
            DEFAULT_SQLITE_NOTEBOOK_WARN_FILE_MB,
            0,
            merged.sqliteNotebookMaxFileSizeMb
        );
        if (!hasStateChanged(merged)) return;
        persist(merged);
    }

    /**
     * Subscribe to store changes.
     * @param {(settings: object) => void} listener
     * @returns {() => void}
     */
    function subscribe(listener) {
        if (typeof listener !== 'function') {
            return function noop() {};
        }
        listeners.add(listener);
        // Provide current state immediately
        try {
            listener(deepClone(cache));
        } catch (error) {
            console.warn('[SettingsStore] Immediate listener execution failed:', error);
        }
        return function unsubscribe() {
            listeners.delete(listener);
        };
    }

    if (typeof window !== 'undefined') {
        window.SettingsStore = {
            STORAGE_KEY,
            getDefaults,
            getState,
            setState,
            update,
            subscribe,
            getAiAgentDefaults: function () {
                return deepClone(createDefaultAgentSets());
            },
            sanitizeAiAgentFolder: function (folder, timestamp) {
                const now = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now();
                return sanitizeAgentFolder(folder, now);
            },
            getAiAgentSets: function () {
                return deepClone(cache.aiAgentSets);
            },
            ensureAiAgentSets: function () {
                const raw = readRaw();
                const sanitised = ensureAiAgentSets(raw.aiAgentSets);
                if (!deepEqual(raw.aiAgentSets, sanitised)) {
                    raw.aiAgentSets = sanitised;
                    persist(raw);
                } else if (!deepEqual(cache.aiAgentSets, sanitised)) {
                    cache = applyDefaults(raw);
                    notify();
                }
                return deepClone(cache.aiAgentSets);
            },
            getAiConnections: function () {
                return deepClone(cache.aiConnections);
            },
            ensureAiConnections: function () {
                const raw = readRaw();
                const sanitised = ensureAiConnections(raw.aiConnections);
                if (!deepEqual(raw.aiConnections, sanitised)) {
                    raw.aiConnections = sanitised;
                    persist(raw);
                } else if (!deepEqual(cache.aiConnections, sanitised)) {
                    cache = applyDefaults(raw);
                    notify();
                }
                return deepClone(cache.aiConnections);
            },
            getLoggingCategories: function () {
                return deepClone(cache.loggingCategories);
            },
            setCategoryLevel: function (category, level, options = {}) {
                if (!category) return;
                const current = readRaw();
                const next = ensureLoggingCategories(current.loggingCategories);
                const normalized = sanitizeLoggingLevel(level);
                if (!normalized) {
                    delete next[category];
                } else {
                    next[category] = next[category] || {};
                    next[category].level = normalized;
                    if (options.rateLimit) {
                        const rl = sanitizeRateLimitConfig(options.rateLimit);
                        if (rl) next[category].rateLimit = rl;
                    }
                }
                persist(mergePatch(current, { loggingCategories: next }));
            },
            clearCategoryLevel: function (category) {
                if (!category) return;
                const current = readRaw();
                const next = ensureLoggingCategories(current.loggingCategories);
                if (next[category]) {
                    delete next[category];
                    persist(mergePatch(current, { loggingCategories: next }));
                }
            },
            reset: function () {
                setState(getDefaults());
            }
        };
    }
})();

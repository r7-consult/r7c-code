(function (window, document) {
    'use strict';

    const SETTINGS_STORAGE_KEY = 'macros_plugin_settings';
    const SETTING_FLAG_KEY = 'interactionLoggerEnabled';
    const RUNTIME_SCRIPT_ATTR = 'data-interaction-logger-runtime';
    const SETTINGS_CHANGED_EVENT = 'settings:changed';

    const getCurrentScript = () => document.currentScript || document.querySelector('script[src*="interaction-logger-bootstrap.js"]');

    const getLoggerUrl = () => {
        const current = getCurrentScript();
        const base = current && current.src ? current.src : window.location.href;
        return new URL('./interaction-logger.js', base).href;
    };

    const safeParse = (text) => {
        try {
            return JSON.parse(text);
        } catch (_) {
            return null;
        }
    };

    const getSettingsSnapshot = () => {
        try {
            const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
            if (!raw) return null;
            const parsed = safeParse(raw);
            if (!parsed || typeof parsed !== 'object') return null;
            if (parsed.settingsData && typeof parsed.settingsData === 'object') {
                return parsed.settingsData;
            }
            return parsed;
        } catch (_) {
            return null;
        }
    };

    const isEnabledFromSettings = () => {
        const settings = getSettingsSnapshot();
        return !!(settings && settings[SETTING_FLAG_KEY]);
    };

    const getRuntimeScript = () => document.querySelector('script[' + RUNTIME_SCRIPT_ATTR + '="1"]');

    const unloadLogger = () => {
        try {
            if (window.InteractionLogger && typeof window.InteractionLogger.destroy === 'function') {
                window.InteractionLogger.destroy();
            }
        } catch (_) {}

        const script = getRuntimeScript();
        if (script && script.parentNode) {
            script.parentNode.removeChild(script);
        }
    };

    const loadLogger = () => {
        if (window.InteractionLogger && window.InteractionLogger.__initialized) return;
        if (getRuntimeScript()) return;

        const script = document.createElement('script');
        script.type = 'text/javascript';
        script.src = getLoggerUrl();
        script.setAttribute(RUNTIME_SCRIPT_ATTR, '1');
        (document.head || document.documentElement).appendChild(script);
    };

    const applyFromSettings = () => {
        if (isEnabledFromSettings()) {
            loadLogger();
            return true;
        }

        unloadLogger();
        return false;
    };

    const onStorage = (event) => {
        if (!event || event.key !== SETTINGS_STORAGE_KEY) return;
        applyFromSettings();
    };

    const onSettingsChanged = (event) => {
        if (!event || !event.detail || !event.detail.settings) return;
        applyFromSettings();
    };

    if (!window.InteractionLoggerBootstrap || !window.InteractionLoggerBootstrap.__initialized) {
        window.InteractionLoggerBootstrap = {
            __initialized: true,
            applyFromSettings,
            isEnabledFromSettings
        };

        window.addEventListener('storage', onStorage);
        window.addEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
        applyFromSettings();
    }
})(window, document);

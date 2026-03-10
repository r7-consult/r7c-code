(function () {
  const SETTINGS_KEY = 'macros_plugin_settings';
  const FALLBACK_STORAGE_KEY = 'telegram_gate_username';

  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    endpoint: 'http://89.169.162.67:11223/check_membership',
    apiKey: 'W-CFItpbMYic5W35YsQjrT77AWE_d1CRsm_MW0QPD2M',
    channelUrl: 'https://t.me/SliderQuery',
    channelName: '@SliderQuery',
    timeoutMs: 10000,
    persistUsername: true
  });

  let inFlightEnsurePromise = null;

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function getSettingsStore() {
    return (typeof window !== 'undefined' && window.SettingsStore) || null;
  }

  function readRawSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function getConfig() {
    const appConfig = (typeof window !== 'undefined' && window.AppConfig) || {};
    const configFromRoot = isPlainObject(appConfig.telegramGate) ? appConfig.telegramGate : {};
    const configFromSecurity = isPlainObject(appConfig.security?.telegramGate) ? appConfig.security.telegramGate : {};
    return {
      ...DEFAULT_CONFIG,
      ...configFromRoot,
      ...configFromSecurity
    };
  }

  function normalizeUsername(value) {
    const input = String(value || '').trim();
    if (!input) return '';
    return input.startsWith('@') ? input : `@${input}`;
  }

  function validateUsername(value) {
    const normalized = normalizeUsername(value);
    const raw = normalized.startsWith('@') ? normalized.slice(1) : normalized;
    return /^[A-Za-z0-9_]{5,32}$/.test(raw);
  }

  function readSavedUsername() {
    const settingsStore = getSettingsStore();
    if (settingsStore && typeof settingsStore.getState === 'function') {
      try {
        const value = settingsStore.getState()?.telegramUsername;
        if (typeof value === 'string' && value.trim()) {
          return normalizeUsername(value);
        }
      } catch (_) {}
    }

    const rawSettings = readRawSettings();
    if (typeof rawSettings.telegramUsername === 'string' && rawSettings.telegramUsername.trim()) {
      return normalizeUsername(rawSettings.telegramUsername);
    }

    try {
      const legacy = localStorage.getItem(FALLBACK_STORAGE_KEY);
      if (typeof legacy === 'string' && legacy.trim()) {
        return normalizeUsername(legacy);
      }
    } catch (_) {}

    return '';
  }

  function persistUsername(username, shouldPersist) {
    if (!shouldPersist) {
      return;
    }

    const normalized = normalizeUsername(username);
    const settingsStore = getSettingsStore();

    if (settingsStore && typeof settingsStore.update === 'function') {
      try {
        settingsStore.update({ telegramUsername: normalized });
      } catch (_) {}
    } else {
      try {
        const raw = readRawSettings();
        raw.telegramUsername = normalized;
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(raw));
      } catch (_) {}
    }

    try {
      localStorage.setItem(FALLBACK_STORAGE_KEY, normalized);
    } catch (_) {}
  }

  function clearPersistedUsername() {
    const settingsStore = getSettingsStore();
    if (settingsStore && typeof settingsStore.update === 'function') {
      try {
        settingsStore.update({ telegramUsername: undefined });
      } catch (_) {}
    } else {
      try {
        const raw = readRawSettings();
        if (Object.prototype.hasOwnProperty.call(raw, 'telegramUsername')) {
          delete raw.telegramUsername;
        }
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(raw));
      } catch (_) {}
    }

    try {
      localStorage.removeItem(FALLBACK_STORAGE_KEY);
    } catch (_) {}
  }

  function createTimeoutSignal(timeoutMs) {
    if (typeof AbortController === 'undefined' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return { signal: null, cleanup: () => {} };
    }

    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);

    return {
      signal: controller.signal,
      cleanup: () => {
        try { clearTimeout(timerId); } catch (_) {}
      }
    };
  }

  async function checkMembership(username, config) {
    const normalized = normalizeUsername(username);
    if (!validateUsername(normalized)) {
      return {
        isMember: false,
        status: 'invalid_username',
        message: 'Некорректный Telegram username'
      };
    }

    const requestConfig = getConfig();
    const endpoint = config?.endpoint || requestConfig.endpoint;
    const apiKey = config?.apiKey || requestConfig.apiKey;

    if (!endpoint || !apiKey) {
      return {
        isMember: false,
        status: 'config_error',
        message: 'Telegram gate не настроен (endpoint/apiKey)'
      };
    }

    const timeout = Number(config?.timeoutMs || requestConfig.timeoutMs || DEFAULT_CONFIG.timeoutMs);
    const timeoutHandle = createTimeoutSignal(timeout);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey
        },
        body: JSON.stringify({ username: normalized }),
        signal: timeoutHandle.signal || undefined
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch (_) {
        payload = null;
      }

      if (!response.ok) {
        return {
          isMember: false,
          status: 'api_error',
          message: payload?.detail || payload?.message || `HTTP ${response.status}`
        };
      }

      if (payload?.is_member === true) {
        return {
          isMember: true,
          status: String(payload.status || 'member'),
          message: String(payload.message || 'Участник канала')
        };
      }

      return {
        isMember: false,
        status: String(payload?.status || 'not_member'),
        message: String(payload?.message || 'Пользователь не является участником канала')
      };
    } catch (error) {
      if (error?.name === 'AbortError') {
        return {
          isMember: false,
          status: 'timeout',
          message: 'Превышено время ожидания ответа от сервера'
        };
      }

      return {
        isMember: false,
        status: 'network_error',
        message: 'Ошибка сети при проверке Telegram-подписки'
      };
    } finally {
      timeoutHandle.cleanup();
    }
  }

  function ensureModal(config) {
    let overlay = document.getElementById('telegram-gate-overlay');
    if (overlay) {
      const channelLink = overlay.querySelector('#telegram-gate-channel-link');
      if (channelLink) {
        channelLink.href = config.channelUrl || DEFAULT_CONFIG.channelUrl;
      }
      const channelName = overlay.querySelector('#telegram-gate-channel-name');
      if (channelName) {
        channelName.textContent = config.channelName || DEFAULT_CONFIG.channelName;
      }
      return overlay;
    }

    overlay = document.createElement('div');
    overlay.id = 'telegram-gate-overlay';
    overlay.className = 'telegram-gate-overlay';
    overlay.style.display = 'none';

    const modal = document.createElement('div');
    modal.className = 'telegram-gate-modal';
    modal.innerHTML = `
      <div class="telegram-gate-header">
        <h3 class="telegram-gate-title">Доступ через Telegram</h3>
      </div>
      <div class="telegram-gate-body">
        <p class="telegram-gate-text">Чтобы войти в плагин, подтвердите, что вы подписаны на канал <strong id="telegram-gate-channel-name"></strong>.</p>
        <a id="telegram-gate-channel-link" class="telegram-gate-link" href="#" target="_blank" rel="noopener noreferrer">Открыть Telegram-канал</a>
        <label class="telegram-gate-label" for="telegram-gate-username">Ваш Telegram username</label>
        <input id="telegram-gate-username" class="telegram-gate-input" type="text" placeholder="@username" autocomplete="off" spellcheck="false" />
        <div id="telegram-gate-status" class="telegram-gate-status" aria-live="polite"></div>
      </div>
      <div class="telegram-gate-footer">
        <button id="telegram-gate-close" class="telegram-gate-btn telegram-gate-btn-secondary" type="button">Закрыть плагин</button>
        <button id="telegram-gate-check" class="telegram-gate-btn telegram-gate-btn-primary" type="button">Проверить</button>
      </div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const channelLink = overlay.querySelector('#telegram-gate-channel-link');
    if (channelLink) {
      channelLink.href = config.channelUrl || DEFAULT_CONFIG.channelUrl;
    }

    const channelName = overlay.querySelector('#telegram-gate-channel-name');
    if (channelName) {
      channelName.textContent = config.channelName || DEFAULT_CONFIG.channelName;
    }

    return overlay;
  }

  function hideModal(overlay) {
    if (!overlay) return;
    overlay.style.display = 'none';
    document.body.classList.remove('telegram-gate-lock');
  }

  function showModal(overlay) {
    if (!overlay) return;
    overlay.style.display = 'flex';
    document.body.classList.add('telegram-gate-lock');
  }

  function closePluginWindow() {
    try {
      if (window.macrosPluginController?.dispose) {
        window.macrosPluginController.dispose({ reason: 'telegram-gate-denied' });
      }
    } catch (_) {}

    try {
      window.Asc?.plugin?.executeCommand?.('close', '');
    } catch (_) {}
  }

  async function promptAndVerify(config) {
    const overlay = ensureModal(config);
    const usernameInput = overlay.querySelector('#telegram-gate-username');
    const statusNode = overlay.querySelector('#telegram-gate-status');
    const checkButton = overlay.querySelector('#telegram-gate-check');
    const closeButton = overlay.querySelector('#telegram-gate-close');

    if (usernameInput) {
      usernameInput.value = readSavedUsername() || '';
    }

    function setStatus(text, mode) {
      if (!statusNode) return;
      statusNode.textContent = text || '';
      statusNode.classList.remove('is-error', 'is-success');
      if (mode === 'error') statusNode.classList.add('is-error');
      if (mode === 'success') statusNode.classList.add('is-success');
    }

    showModal(overlay);
    setStatus('', null);

    return new Promise((resolve) => {
      let checking = false;

      const cleanup = () => {
        try { checkButton?.removeEventListener('click', onCheckClick); } catch (_) {}
        try { closeButton?.removeEventListener('click', onCloseClick); } catch (_) {}
        try { usernameInput?.removeEventListener('keydown', onInputKeyDown); } catch (_) {}
      };

      const setChecking = (value) => {
        checking = value;
        if (checkButton) checkButton.disabled = value;
        if (closeButton) closeButton.disabled = value;
        if (usernameInput) usernameInput.disabled = value;
      };

      const onCloseClick = () => {
        cleanup();
        hideModal(overlay);
        closePluginWindow();
        resolve(false);
      };

      const onInputKeyDown = (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onCheckClick();
        }
      };

      const onCheckClick = async () => {
        if (checking) return;
        const rawUsername = usernameInput?.value || '';
        const normalized = normalizeUsername(rawUsername);

        if (!validateUsername(normalized)) {
          setStatus('Введите корректный username (минимум 5 символов, латиница/цифры/_)', 'error');
          return;
        }

        setChecking(true);
        setStatus('Проверяем подписку...', null);

        const result = await checkMembership(normalized, config);
        if (result.isMember) {
          persistUsername(normalized, config.persistUsername !== false);
          setStatus('Подписка подтверждена. Доступ разрешён.', 'success');
          cleanup();
          hideModal(overlay);
          resolve(true);
          return;
        }

        setChecking(false);
        clearPersistedUsername();
        setStatus(result.message || 'Проверка не пройдена. Подпишитесь на канал и попробуйте снова.', 'error');
      };

      try { checkButton?.addEventListener('click', onCheckClick); } catch (_) {}
      try { closeButton?.addEventListener('click', onCloseClick); } catch (_) {}
      try { usernameInput?.addEventListener('keydown', onInputKeyDown); } catch (_) {}

      try { usernameInput?.focus(); } catch (_) {}
    });
  }

  async function ensureAccess() {
    if (inFlightEnsurePromise) {
      return inFlightEnsurePromise;
    }

    inFlightEnsurePromise = (async () => {
      const config = getConfig();
      if (!config.enabled) {
        return { allowed: true, reason: 'disabled' };
      }

      const savedUsername = readSavedUsername();
      if (savedUsername) {
        const result = await checkMembership(savedUsername, config);
        if (result.isMember) {
          persistUsername(savedUsername, config.persistUsername !== false);
          return { allowed: true, reason: 'restored', username: savedUsername };
        }

        clearPersistedUsername();
      }

      const granted = await promptAndVerify(config);
      const username = granted ? readSavedUsername() : '';

      return {
        allowed: !!granted,
        reason: granted ? 'verified' : 'denied',
        username: username || undefined
      };
    })();

    try {
      return await inFlightEnsurePromise;
    } finally {
      inFlightEnsurePromise = null;
    }
  }

  window.TelegramGate = {
    getConfig,
    normalizeUsername,
    validateUsername,
    readSavedUsername,
    checkMembership,
    ensureAccess,
    clearPersistedUsername
  };
})();

/**
 * Interaction Logger (minimal universal version)
 * - Logs selected events as JSONL (one line per event)
 * - Saves log by hotkey Ctrl+Shift+L
 * - Clears log by hotkey Ctrl+Shift+K
 */
(function (window, document) {
    'use strict';

    if (window.InteractionLogger && window.InteractionLogger.__initialized) return;

    const STORAGE_KEY = 'INTERACTION_LOG_BUFFER_JSONL';
    const STORAGE_SEQ_KEY = 'INTERACTION_LOG_GLOBAL_SEQ';
    const STORAGE_PLUGIN_BOOT_ID_KEY = 'INTERACTION_LOG_PLUGIN_BOOT_ID';
    const STORAGE_LAST_CLEARED_BOOT_ID_KEY = 'INTERACTION_LOG_LAST_CLEARED_BOOT_ID';
    const TEST_ID_ATTRS = ['data-testid', 'data-test-id', 'testid'];
    const EVENTS = [
        'click',
        'dblclick',
        'contextmenu',
        'change',
        'input',
        'submit',
        'dragstart',
        'dragenter',
        'dragleave',
        'dragend',
        'drop',
        'codemirror-change'
    ];
    const HOTKEY_THROTTLE_MS = 800;
    const MAX_STRING = 4000;
    const MAX_KEYS = 80;
    const MAX_ARRAY = 30;
    const MAX_ATTRS = 50;

    const PAGE_NAME = (document.title || window.location.pathname || 'page').trim();
    const CONTEXT_ID = `ctx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const SESSION_ID = `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const SESSION_STARTED_AT = new Date().toISOString();

    let storageAvailable = true;
    let inMemoryLines = [];
    let bufferLimit = null;
    let lastSaveHotkeyAt = 0;
    let parentDocumentRef = null;
    let parentCloseHandler = null;
    let unloadHandler = null;

    // Безопасно приводит любое значение к строке и ограничивает её длину.
    const cut = (v, max = MAX_STRING) => {
        if (v === null || v === undefined) return '';
        const s = String(v);
        return s.length > max ? s.slice(0, max) : s;
    };
    // Нормализует строку для компактного хранения в логе.
    const norm = (v) => {
        const s = cut(v, 240).trim().replace(/\s+/g, ' ');
        return s || null;
    };
    // Преобразует значение в неотрицательное целое (для seq и счётчиков).
    const nint = (v) => {
        const p = Number.parseInt(String(v || ''), 10);
        return Number.isFinite(p) && p >= 0 ? p : 0;
    };
    // Читает значение из localStorage с fallback при ошибках доступа.
    const read = (k, fb = '') => {
        if (!storageAvailable) return fb;
        try {
            const v = localStorage.getItem(k);
            return v === null ? fb : v;
        } catch (_) {
            storageAvailable = false;
            return fb;
        }
    };
    // Пишет значение в localStorage и отключает storage-путь при ошибке.
    const write = (k, v) => {
        if (!storageAvailable) return false;
        try {
            localStorage.setItem(k, String(v));
            return true;
        } catch (_) {
            storageAvailable = false;
            return false;
        }
    };
    // Удаляет значение из localStorage.
    const remove = (k) => {
        if (!storageAvailable) return false;
        try {
            localStorage.removeItem(k);
            return true;
        } catch (_) {
            storageAvailable = false;
            return false;
        }
    };
    // Возвращает следующий глобальный номер записи (seq).
    const nextSeq = () => {
        const next = nint(read(STORAGE_SEQ_KEY, '0')) + 1;
        if (write(STORAGE_SEQ_KEY, String(next))) return next;
        return inMemoryLines.length + 1;
    };

    // Сериализует произвольные значения в безопасный JSON-friendly вид.
    const toPlain = (value, depth = 2) => {
        if (depth <= 0) return '[MaxDepth]';
        if (value === null || value === undefined) return null;
        const t = typeof value;
        if (t === 'string') return cut(value, 1200);
        if (t === 'number') return Number.isFinite(value) ? value : null;
        if (t === 'boolean') return value;
        if (t === 'bigint') return value.toString();
        if (t === 'function') return `[Function:${value.name || 'anonymous'}]`;
        if (value === window) return '[Window]';
        if (value === document) return '[Document]';
        if (value && typeof value.nodeType === 'number') return `[Node:${value.nodeName || 'node'}]`;
        if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((x) => toPlain(x, depth - 1));
        if (t === 'object') {
            const out = {};
            const keys = Object.keys(value).slice(0, MAX_KEYS);
            for (let i = 0; i < keys.length; i += 1) {
                const k = keys[i];
                try { out[k] = toPlain(value[k], depth - 1); } catch (_) { out[k] = '[Unreadable]'; }
            }
            return out;
        }
        return cut(String(value), 1200);
    };

    // Делает ограниченный снимок объекта для eventData/targetData.
    const snapshotObject = (obj, maxKeys = MAX_KEYS, depth = 1) => {
        if (!obj || typeof obj !== 'object') return {};
        const out = {};
        const keys = Object.keys(obj).slice(0, maxKeys);
        for (let i = 0; i < keys.length; i += 1) {
            const k = keys[i];
            try { out[k] = toPlain(obj[k], depth); } catch (_) { out[k] = '[Unreadable]'; }
        }
        return out;
    };

    // Приводит event.target к Element (или ближайшему родителю-Element).
    const elementFromNode = (node) => {
        if (!node) return null;
        if (node.nodeType === 1) return node;
        return node.parentElement || null;
    };
    // Выбирает "лучший" элемент для логирования (чтобы клик по вложенному span вёл к кнопке).
    const getLogElement = (event) => {
        const start = elementFromNode(event && event.target);
        if (!start) return null;

        // 1) Самый стабильный приоритет — ближайший элемент с test-id.
        let node = start;
        let depth = 0;
        while (node && depth < 12) {
            if (node.getAttribute) {
                for (let i = 0; i < TEST_ID_ATTRS.length; i += 1) {
                    if (node.getAttribute(TEST_ID_ATTRS[i])) return node;
                }
            }
            node = node.parentElement;
            depth += 1;
        }

        // 2) Если test-id нет, используем ближайший интерактивный контейнер.
        const interactive = closest(
            start,
            'button, a[href], input, select, textarea, option, summary, label, [role="button"], [role="option"], [data-action], [draggable="true"]'
        );
        if (interactive) return interactive;

        // 3) Fallback — исходный target-элемент.
        return start;
    };
    // Проверяет флаг data-log-ignore у элемента и его родителей.
    const hasIgnore = (el) => {
        let n = el;
        while (n) {
            if (n.hasAttribute && n.hasAttribute('data-log-ignore')) return true;
            n = n.parentElement;
        }
        return false;
    };
    // Упрощённый аналог closest с подъёмом по DOM.
    const closest = (node, selector) => {
        let n = node;
        while (n) {
            if (n.matches && n.matches(selector)) return n;
            n = n.parentElement;
        }
        return null;
    };
    // Берёт первое непустое строковое поле из списка ключей.
    const readFirstString = (obj, keys) => {
        if (!obj || typeof obj !== 'object') return null;
        for (let i = 0; i < keys.length; i += 1) {
            const value = obj[keys[i]];
            if (typeof value === 'string' && value.trim()) return norm(value);
        }
        return null;
    };
    // Извлекает test-id из поддерживаемых атрибутов.
    const getTestId = (el) => {
        if (!el || !el.getAttribute) return { attr: null, value: null };
        for (let i = 0; i < TEST_ID_ATTRS.length; i += 1) {
            const attr = TEST_ID_ATTRS[i];
            const value = el.getAttribute(attr);
            if (value) return { attr, value };
        }
        return { attr: null, value: null };
    };
    // Строит простой селектор для записи в лог.
    const getSelector = (el, testId) => {
        if (testId && testId.attr && testId.value) {
            const escaped = String(testId.value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            return `[${testId.attr}="${escaped}"]`;
        }
        if (el && el.id) return `#${el.id}`;
        if (el && el.name) return `[name="${String(el.name).replace(/"/g, '\\"')}"]`;
        return null;
    };
    // Возвращает value элемента/контент contenteditable.
    const getElementValue = (el) => {
        if (!el) return null;
        try {
            if (el.value !== undefined) return cut(String(el.value), MAX_STRING);
        } catch (_) {}
        if (el.isContentEditable) return cut(el.innerText || '', MAX_STRING);
        return null;
    };
    // Делает снимок dataset у целевого элемента.
    const getDataset = (el) => {
        if (!el || !el.dataset) return {};
        const out = {};
        const keys = Object.keys(el.dataset).slice(0, MAX_KEYS);
        for (let i = 0; i < keys.length; i += 1) out[keys[i]] = cut(el.dataset[keys[i]], 400);
        return out;
    };
    // Делает снимок attributes у целевого элемента.
    const getAttributes = (el) => {
        if (!el || !el.attributes) return {};
        const out = {};
        for (let i = 0; i < Math.min(el.attributes.length, MAX_ATTRS); i += 1) {
            const a = el.attributes[i];
            out[a.name] = cut(a.value, 400);
        }
        return out;
    };
    // Делает компактный снимок dataTransfer для drag/drop-событий.
    const getDataTransfer = (event) => {
        const dt = event && event.dataTransfer ? event.dataTransfer : null;
        if (!dt) return null;

        const out = {
            dropEffect: typeof dt.dropEffect === 'string' ? dt.dropEffect : null,
            effectAllowed: typeof dt.effectAllowed === 'string' ? dt.effectAllowed : null,
            types: null,
            files: null,
            items: null
        };

        try {
            if (dt.types && typeof dt.types.length === 'number') {
                out.types = Array.from(dt.types).slice(0, MAX_ARRAY).map((x) => cut(x, 200));
            }
        } catch (_) {}

        try {
            if (dt.files && typeof dt.files.length === 'number') {
                out.files = Array.from(dt.files).slice(0, MAX_ARRAY).map((f) => ({
                    name: f && typeof f.name === 'string' ? cut(f.name, 400) : null,
                    type: f && typeof f.type === 'string' ? cut(f.type, 200) : null,
                    size: f && Number.isFinite(f.size) ? f.size : null,
                    lastModified: f && Number.isFinite(f.lastModified) ? f.lastModified : null
                }));
            }
        } catch (_) {}

        try {
            if (dt.items && typeof dt.items.length === 'number') {
                out.items = Array.from(dt.items).slice(0, MAX_ARRAY).map((item) => ({
                    kind: item && typeof item.kind === 'string' ? item.kind : null,
                    type: item && typeof item.type === 'string' ? cut(item.type, 200) : null
                }));
            }
        } catch (_) {}

        return out;
    };

    // Универсально собирает контекст (query/connection) из event.detail и data-* вверх по DOM.
    const resolveContext = (el, event) => {
        const detail = event && event.detail && typeof event.detail === 'object' ? event.detail : null;
        const ctx = {
            queryKey: readFirstString(detail, ['queryKey', 'query_key']),
            queryName: readFirstString(detail, ['queryName', 'query_name']),
            connectionName: readFirstString(detail, ['connectionName', 'connection_name']),
            connectionKey: readFirstString(detail, ['connectionKey', 'connection_key'])
        };
        let node = el;
        let depth = 0;
        while (node && depth < 20) {
            const ds = node.dataset || {};
            if (!ctx.queryKey) ctx.queryKey = readFirstString(ds, ['queryKey', 'query_key']);
            if (!ctx.queryName) ctx.queryName = readFirstString(ds, ['queryName', 'query_name']);
            if (!ctx.connectionName) ctx.connectionName = readFirstString(ds, ['connectionName', 'connection_name']);
            if (!ctx.connectionKey) ctx.connectionKey = readFirstString(ds, ['connectionKey', 'connection_key']);
            if (ctx.queryKey && ctx.queryName && ctx.connectionName && ctx.connectionKey) break;
            node = node.parentElement;
            depth += 1;
        }
        return ctx;
    };

    // Выводит человеко-понятное action из типа события/атрибутов элемента.
    const resolveAction = (event, el) => {
        if (el && el.dataset) {
            const a = el.dataset.action || el.dataset.command || el.dataset.click || el.dataset.logAction;
            if (a) return a;
        }
        if (event.type === 'dragstart') return 'drag-start';
        if (event.type === 'dragenter') return 'drag-enter';
        if (event.type === 'dragleave') return 'drag-leave';
        if (event.type === 'dragend') return 'drag-end';
        if (event.type === 'drop') return 'drop';
        if (event.type === 'submit') return 'submit';
        if (event.type === 'input' || event.type === 'change' || event.type === 'codemirror-change') return 'set-value';
        if (event.type === 'dblclick') return 'double-click';
        if (event.type === 'contextmenu') return 'context-menu';
        return 'activate';
    };

    // Ищет клик по host-кнопкам закрытия, которые создаёт само приложение.
    const resolveHostCloseMeta = (target) => {
        if (!target || !target.closest) return null;

        const iconClose = target.closest('i.icon.toolbar__icon.btn-close');
        if (iconClose && iconClose.closest('.plugin-close')) {
            const header = iconClose.closest('.current-plugin-header');
            const title = header ? norm(header.querySelector('label') ? header.querySelector('label').textContent : '') : null;
            return {
                kind: 'plugin-header-close',
                selector: 'i.icon.toolbar__icon.btn-close',
                title,
                element: iconClose
            };
        }

        const toolClose = target.closest('div.tool.close');
        if (toolClose) {
            const header = toolClose.closest('.header');
            const title = header ? norm(header.querySelector('.title') ? header.querySelector('.title').textContent : '') : null;
            return {
                kind: 'modal-tool-close',
                selector: 'div.tool.close',
                title,
                element: toolClose
            };
        }

        return null;
    };

    // Фильтрует host close-события, оставляя только относящиеся к текущему iframe.
    const belongsToCurrentFrame = (meta) => {
        try {
            const frame = window.frameElement;
            const frameId = frame && frame.id ? String(frame.id) : '';
            if (!frameId) return true;

            if (meta.kind === 'modal-tool-close') {
                const win = closest(meta.element, '.asc-window');
                if (!win) return true;
                const iframe = win.querySelector('iframe');
                if (!iframe || !iframe.id) return true;
                return String(iframe.id) === frameId;
            }

            if (meta.kind === 'plugin-header-close') {
                const active = window.parent && window.parent.document ? window.parent.document.activeElement : null;
                if (active && active.tagName === 'IFRAME' && active.id) {
                    return String(active.id) === frameId;
                }
            }
        } catch (_) {
            // ignore and allow logging
        }
        return true;
    };

    // Подключает listener в parent.document для отслеживания host close-кнопок.
    const attachParentCloseLogger = () => {
        try {
            if (!window.parent || window.parent === window || !window.parent.document) return false;
            if (parentCloseHandler) return true;

            parentDocumentRef = window.parent.document;
            parentCloseHandler = (event) => {
                try {
                    const target = elementFromNode(event && event.target);
                    const meta = resolveHostCloseMeta(target);
                    if (!meta) return;
                    if (!belongsToCurrentFrame(meta)) return;

                    const payload = buildPayload(event);
                    payload.event = 'host-close-click';
                    payload.action = 'close-window';
                    payload.hostCloseKind = meta.kind;
                    payload.hostCloseSelector = meta.selector;
                    payload.hostWindowTitle = meta.title || null;
                    payload.hostFromParent = true;

                    emit(payload);
                } catch (_) {
                    // ignore
                }
            };

            parentDocumentRef.addEventListener('click', parentCloseHandler, true);
            return true;
        } catch (_) {
            return false;
        }
    };

    // Безопасно отключает listener в parent.document.
    const detachParentCloseLogger = () => {
        try {
            if (parentDocumentRef && parentCloseHandler) {
                parentDocumentRef.removeEventListener('click', parentCloseHandler, true);
            }
        } catch (_) {
            // ignore
        } finally {
            parentDocumentRef = null;
            parentCloseHandler = null;
        }
    };

    // Собирает финальный JSON payload одной записи лога.
    const buildPayload = (event) => {
        const el = getLogElement(event);
        const testId = getTestId(el);
        const ctx = resolveContext(el, event);
        const eventData = snapshotObject(event, 120, 1);
        eventData.detail = toPlain(event.detail, 2);
        eventData.dataTransfer = getDataTransfer(event);

        const targetData = !el ? {
            nodeType: event.target && event.target.nodeType ? event.target.nodeType : null,
            nodeName: event.target && event.target.nodeName ? event.target.nodeName : null
        } : {
            nodeType: el.nodeType,
            nodeName: el.nodeName,
            tag: (el.tagName || '').toLowerCase(),
            id: el.id || null,
            name: el.name || null,
            role: el.getAttribute ? (el.getAttribute('role') || null) : null,
            className: norm(el.className || ''),
            text: norm(cut(el.textContent || '', 240)),
            value: getElementValue(el),
            type: el.type || null,
            checked: typeof el.checked === 'boolean' ? el.checked : null,
            disabled: !!el.disabled,
            readOnly: !!el.readOnly,
            placeholder: el.getAttribute ? (el.getAttribute('placeholder') || null) : null,
            title: el.getAttribute ? (el.getAttribute('title') || null) : null,
            href: el.href || null,
            src: el.src || null,
            testId: testId.value || null,
            testIdAttr: testId.attr || null,
            selector: getSelector(el, testId),
            dataset: getDataset(el),
            attributes: getAttributes(el)
        };

        return {
            seq: null,
            sessionId: SESSION_ID,
            sessionStartedAt: SESSION_STARTED_AT,
            contextId: CONTEXT_ID,
            page: PAGE_NAME,
            url: window.location.href,
            path: window.location.pathname,
            event: event.type,
            action: resolveAction(event, el),
            key: typeof event.key === 'string' ? event.key : null,
            queryKey: ctx.queryKey || null,
            queryName: ctx.queryName || null,
            connectionName: ctx.connectionName || null,
            connectionKey: ctx.connectionKey || null,
            testId: targetData.testId || null,
            selector: targetData.selector || null,
            tag: targetData.tag || null,
            id: targetData.id || null,
            name: targetData.name || null,
            role: targetData.role || null,
            text: targetData.text || null,
            value: targetData.value || null,
            clientX: typeof event.clientX === 'number' ? event.clientX : null,
            clientY: typeof event.clientY === 'number' ? event.clientY : null,
            time: new Date().toISOString(),
            eventData,
            targetData
        };
    };

    // Добавляет строку JSONL в память и localStorage.
    const appendLine = (line) => {
        inMemoryLines.push(line);
        if (bufferLimit && inMemoryLines.length > bufferLimit) {
            inMemoryLines = inMemoryLines.slice(inMemoryLines.length - bufferLimit);
        }
        if (!storageAvailable) return;
        try {
            const current = localStorage.getItem(STORAGE_KEY) || '';
            localStorage.setItem(STORAGE_KEY, current ? `${current}\n${line}` : line);
        } catch (_) {
            storageAvailable = false;
        }
    };

    // Присваивает seq, пишет строку в буфер и печатает её в консоль.
    const emit = (payload) => {
        payload.seq = nextSeq();
        const line = JSON.stringify(payload);
        appendLine(line);
        console.log(line);
        try { window.dispatchEvent(new CustomEvent('interaction-log-entry', { detail: payload })); } catch (_) {}
    };

    // Общий обработчик подписанных событий.
    const logEvent = (event) => {
        try {
            const el = getLogElement(event);
            if (el && hasIgnore(el)) return;
            emit(buildPayload(event));
        } catch (_) {}
    };

    // Возвращает текущий лог в виде JSONL текста.
    const exportAsText = () => {
        const stored = read(STORAGE_KEY, '');
        return stored || inMemoryLines.join('\n');
    };
    // Возвращает текущий лог как массив объектов.
    const exportAsArray = () => exportAsText().split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
        try { return JSON.parse(line); } catch (_) { return null; }
    }).filter(Boolean);
    // Полностью очищает лог (память + storage).
    const clear = () => {
        inMemoryLines = [];
        remove(STORAGE_KEY);
        remove(STORAGE_SEQ_KEY);
    };
    // Делает one-time clear на каждый bootId плагина.
    const clearOnceForPluginStart = (bootId) => {
        const effective = bootId || read(STORAGE_PLUGIN_BOOT_ID_KEY, '');
        if (!effective) return false;
        if (read(STORAGE_LAST_CLEARED_BOOT_ID_KEY, '') === effective) return false;
        clear();
        write(STORAGE_LAST_CLEARED_BOOT_ID_KEY, effective);
        return true;
    };

    // Сохраняет текущий JSONL лог в файл через download.
    const saveAsFile = async (options = {}) => {
        try {
            const text = (typeof options.text === 'string' && options.text.trim()) ? options.text : exportAsText();
            if (!text || !text.trim()) return false;
            const filename = options.filename || `interaction-log-${Date.now()}.jsonl`;
            const blob = new Blob([text], { type: 'application/jsonl;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.style.display = 'none';
            a.setAttribute('data-log-ignore', 'true');
            (document.body || document.documentElement).appendChild(a);
            a.click();
            setTimeout(() => {
                URL.revokeObjectURL(url);
                if (a.parentNode) a.parentNode.removeChild(a);
            }, 30000);
            if (options.clearAfter) clear();
            return true;
        } catch (_) {
            return false;
        }
    };

    // Обрабатывает hotkeys: Ctrl+Shift+L (save), Ctrl+Shift+K (clear).
    const onHotkey = (event) => {
        if (!event || !event.ctrlKey || !event.shiftKey) return;
        if (event.code === 'KeyL') {
            if (event.repeat) return;
            const now = Date.now();
            if ((now - lastSaveHotkeyAt) < HOTKEY_THROTTLE_MS) return;
            lastSaveHotkeyAt = now;
            event.preventDefault();
            event.stopPropagation();
            void saveAsFile();
            return;
        }
        if (event.code === 'KeyK') {
            event.preventDefault();
            event.stopPropagation();
            clear();
        }
    };

    // Полностью отключает подписки логгера и удаляет глобальный API.
    const destroy = () => {
        for (let i = 0; i < EVENTS.length; i += 1) {
            document.removeEventListener(EVENTS[i], logEvent, true);
        }
        document.removeEventListener('keydown', onHotkey, true);
        detachParentCloseLogger();
        if (unloadHandler) {
            window.removeEventListener('unload', unloadHandler);
            unloadHandler = null;
        }
        try { delete window.InteractionLogger; } catch (_) { window.InteractionLogger = undefined; }
    };

    // Инициализирует подписки и публикует API в window.InteractionLogger.
    const init = () => {
        clearOnceForPluginStart();
        for (let i = 0; i < EVENTS.length; i += 1) {
            document.addEventListener(EVENTS[i], logEvent, true);
        }
        document.addEventListener('keydown', onHotkey, true);
        attachParentCloseLogger();
        unloadHandler = () => {
            detachParentCloseLogger();
        };
        window.addEventListener('unload', unloadHandler, { once: true });
        window.InteractionLogger = {
            __initialized: true,
            STORAGE_KEY,
            STORAGE_SEQ_KEY,
            STORAGE_PLUGIN_BOOT_ID_KEY,
            STORAGE_LAST_CLEARED_BOOT_ID_KEY,
            CONTEXT_ID,
            logEvent,
            exportAsText,
            exportAsArray,
            clear,
            destroy,
            clearOnceForPluginStart,
            saveAsFile,
            consume: ({ clearAfter = false } = {}) => {
                const text = exportAsText();
                if (clearAfter) clear();
                return text;
            },
            setBufferLimit: (n) => {
                if (n === null || n === undefined) { bufferLimit = null; return; }
                if (Number.isInteger(n) && n > 0) bufferLimit = n;
            }
        };
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})(window, document);

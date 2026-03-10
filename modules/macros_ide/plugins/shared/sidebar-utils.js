/**
 * ADR References:
 * - ADR-020-macro-tree-explorer
 * - ADR-048-explorer-scroll-infrastructure
 */

const EXPLORER_WHEEL_SELECTORS = [
  '#macros-children',
  '#macros-children__legacy',
  '[data-tree-slot-container="macros"]',
  '#examples-children',
  '#examples-children__legacy',
  '[data-tree-slot-container="examples"]',
  '#external-scripts-children',
  '#external-scripts-children__legacy',
  '[data-tree-slot-container="external-scripts"]',
  '[data-explorer-panels] .explorer-view-panel-body',
  '#sidebar-logs-output'
];

const EXPLORER_WHEEL_SELECTOR_STRING = EXPLORER_WHEEL_SELECTORS.join(',');

(function() {
  if (typeof window === 'undefined') return;

  const utils = window.MacroSidebarUtils || {};

  const fallbackClass = 'native-scroll-fallback';
  const wheelBindingFlag = 'sidebarWheelBound';
  let globalWheelListenerBound = false;
  let globalWheelHandler = null;
  let globalWheelDomReadyHandler = null;

  const getScrollManager = () => {
    if (typeof window === 'undefined') return null;
    return window.explorerScrollManager || null;
  };

  function resolveScrollableElement(container) {
    if (!container) return null;
    const seen = new Set();
    let current = container;
    while (current && !seen.has(current)) {
      seen.add(current);
      try {
        const style = window.getComputedStyle ? window.getComputedStyle(current) : null;
        const overflowY = style ? style.overflowY || style.overflow : null;
        if (overflowY && overflowY !== 'visible' && overflowY !== 'hidden') {
          return current;
        }
      } catch (_) {}
      current = current.parentElement;
    }
    return container;
  }

  function forceNativeScrollbar(container) {
    if (!container) return;
    if (container.classList?.contains('ps')) {
      try { container.classList.remove('ps'); } catch (_) {}
    }
    try {
      container.querySelectorAll('.ps__rail-y, .ps__rail-x').forEach((node) => node.remove());
    } catch (_) {}
    if (container.classList && !container.classList.contains(fallbackClass)) {
      container.classList.add(fallbackClass);
    }
    try {
      container.style.overflowY = 'auto';
      container.style.overflowX = 'hidden';
    } catch (_) {}
  }

  function applyWheelScroll(event, scrollTarget) {
    try {
      let delta = event.deltaY;
      if (!Number.isFinite(delta) || delta === 0) return;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= scrollTarget.clientHeight || 100;
      const previous = scrollTarget.scrollTop;
      scrollTarget.scrollTop = previous + delta;
      if (scrollTarget.scrollTop !== previous) {
        event.preventDefault();
        event.stopPropagation();
      }
    } catch (_) {}
  }

  try {
    if (typeof window.forceNativeExplorerScrollbars !== 'boolean') {
      window.forceNativeExplorerScrollbars = true;
    }
  } catch (_) {}

  /**
   * Renders a fragment into a container and schedules a scroll menu refresh.
   * @param {HTMLElement|null} container
   * @param {DocumentFragment} fragment
   * @param {Function} [onAfterRender]
   */
  utils.ensureNativeWheel = function ensureNativeWheel(container) {
    const manager = getScrollManager();
    if (manager && typeof manager.ensureElement === 'function') {
      try {
        manager.ensureElement(container);
        return;
      } catch (_) {}
    }

    const menuContent = typeof document !== 'undefined' ? document.getElementById('menu_content') : null;
    const usingPanels = !!menuContent && menuContent.dataset && menuContent.dataset.layout === 'panels';
    if (usingPanels) {
      if (!utils.__panelScrollWarningShown) {
        utils.__panelScrollWarningShown = true;
        try {
          console.warn('[SidebarUtils] ensureNativeWheel skipped in panels layout; controller manages scroll styles');
        } catch (_) {}
      }
      return;
    }

    if (!container) return;
    const scrollTarget = resolveScrollableElement(container) || container;
    forceNativeScrollbar(container);
    if (scrollTarget !== container) {
      forceNativeScrollbar(scrollTarget);
    }
    let ancestor = scrollTarget.parentElement;
    const seen = new Set();
    while (ancestor && !seen.has(ancestor)) {
      seen.add(ancestor);
      if (ancestor.classList?.contains('ps')) {
        forceNativeScrollbar(ancestor);
      }
      ancestor = ancestor.parentElement;
    }
    if (scrollTarget.dataset?.[wheelBindingFlag] === 'true') return;
    const handler = (event) => {
      applyWheelScroll(event, scrollTarget);
    };
    scrollTarget.addEventListener('wheel', handler, { passive: false, capture: true });
    scrollTarget.addEventListener('wheel', handler, { passive: false });
    if (!scrollTarget.dataset) scrollTarget.dataset = {};
    scrollTarget.dataset[wheelBindingFlag] = 'true';
    bindGlobalWheelFallback();
  };

  utils.commitTreeFragment = function commitTreeFragment(container, fragment, onAfterRender) {
    if (!container || !fragment) return;
    container.textContent = '';
    container.appendChild(fragment);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          window.macroTreeManager?.updateScrollMenu?.();
        } catch (_) {}
        try {
          utils.ensureNativeWheel?.(container);
        } catch (_) {}
        if (typeof onAfterRender === 'function') {
          try { onAfterRender(); } catch (_) {}
        }
      });
    });
  };

  const preludeState = {
    owner: null
  };

  function resolvePreludeContainer() {
    if (typeof document === 'undefined') return null;
    return document.getElementById('sidebar-view-prelude');
  }

  function buildPreludeActions(container, actions) {
    if (!Array.isArray(actions) || actions.length === 0) return null;
    const row = document.createElement('div');
    row.className = 'prelude-actions';
    actions.forEach((action) => {
      if (!action || !action.label) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = action.label;
      if (typeof action.onClick === 'function') {
        btn.addEventListener('click', (event) => {
          try {
            action.onClick(event);
          } catch (error) {
            console.error('[SidebarUtils] Prelude action failed', error);
          }
        });
      } else if (typeof action.command === 'string' && action.command.trim()) {
        btn.setAttribute('onclick', action.command);
      }
      row.appendChild(btn);
    });
    return row.children.length ? row : null;
  }

  utils.renderViewPrelude = function renderViewPrelude(viewId, config = {}) {
    const container = resolvePreludeContainer();
    if (!container || !viewId) return;
    const { title, hint, actions } = config || {};
    preludeState.owner = viewId;
    container.dataset.owner = viewId;
    container.textContent = '';

    if (title) {
      const titleEl = document.createElement('div');
      titleEl.className = 'prelude-title';
      titleEl.textContent = title;
      container.appendChild(titleEl);
    }

    if (hint) {
      const hintEl = document.createElement('div');
      hintEl.className = 'prelude-hint';
      hintEl.textContent = hint;
      container.appendChild(hintEl);
    }

    const actionsRow = buildPreludeActions(container, actions);
    if (actionsRow) container.appendChild(actionsRow);
  };

  utils.clearViewPrelude = function clearViewPrelude(viewId) {
    const container = resolvePreludeContainer();
    if (!container) return;
    if (viewId && preludeState.owner && viewId !== preludeState.owner) return;
    container.textContent = '';
    delete container.dataset.owner;
    preludeState.owner = null;
  };

  /**
   * Displays a simple explorer context menu.
   * @param {{x:number,y:number,items:Array<{label:string,action:Function|null}>,themeClass?:string}} params
   */
  utils.showContextMenu = function showContextMenu(params = {}) {
    const { x = 0, y = 0, items = [], themeClass = 'explorer-context-menu' } = params;
    document.querySelectorAll('.explorer-context-menu').forEach(menu => menu.remove());

    const menu = document.createElement('div');
    menu.className = themeClass;
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.innerHTML = items.map(item => `<div class="menu-item">${item.label}</div>`).join('');
    document.body.appendChild(menu);

    Array.from(menu.children).forEach((child, idx) => {
      child.addEventListener('click', () => {
        menu.remove();
        const entry = items[idx];
        try { entry?.action?.(); } catch (error) {
          console.error('[SidebarUtils] Context menu action failed', error);
        }
      });
    });

    requestAnimationFrame(() => {
      document.addEventListener('click', function dismiss() {
        menu.remove();
        document.removeEventListener('click', dismiss);
      }, { once: true });
    });
  };

  window.MacroSidebarUtils = utils;

  function disposeGlobalWheelFallback() {
    if (typeof window === 'undefined') return;

    if (globalWheelDomReadyHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('DOMContentLoaded', globalWheelDomReadyHandler); } catch (_) {}
      globalWheelDomReadyHandler = null;
    }

    if (globalWheelHandler) {
      try { window.removeEventListener('wheel', globalWheelHandler, { capture: true }); } catch (_) {}
      try { window.removeEventListener('wheel', globalWheelHandler, true); } catch (_) {}
      globalWheelHandler = null;
    }

    globalWheelListenerBound = false;
  }

  utils.__disposeWheelFallback = disposeGlobalWheelFallback;

  function bindGlobalWheelFallback() {
    if (globalWheelListenerBound) return;
    const manager = getScrollManager();
    if (manager && typeof manager.ensureElement === 'function') {
      globalWheelListenerBound = true;
      return;
    }
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const wheelHandler = (event) => {
      const source = event.target instanceof Element ? event.target : null;
      if (!source) return;
      const container = source.closest(EXPLORER_WHEEL_SELECTOR_STRING);
      if (!container) return;
      const scrollTarget = resolveScrollableElement(container) || container;
      if (!scrollTarget) return;
      if (typeof utils.ensureNativeWheel === 'function') {
        try { utils.ensureNativeWheel(scrollTarget); } catch (_) {}
      }
      applyWheelScroll(event, scrollTarget);
    };

    const attach = () => {
      if (globalWheelListenerBound) return;
      globalWheelDomReadyHandler = null;
      try {
        window.addEventListener('wheel', wheelHandler, { passive: false, capture: true });
        globalWheelHandler = wheelHandler;
        globalWheelListenerBound = true;
      } catch (_) {}
    };

    if (document.readyState === 'loading') {
      globalWheelDomReadyHandler = attach;
      document.addEventListener('DOMContentLoaded', attach, { once: true });
    } else {
      attach();
    }
  }
})();

(function primeExplorerWheelSupport() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const utils = window.MacroSidebarUtils;
  if (!utils || typeof utils.ensureNativeWheel !== 'function') return;

  let started = false;
  let domReadyHandler = null;
  let observer = null;

  const hasScrollManager = () => {
    try {
      const manager = window.explorerScrollManager;
      return !!manager && typeof manager.ensureElement === 'function';
    } catch (_) {
      return false;
    }
  };

  const bindList = () => {
    EXPLORER_WHEEL_SELECTORS.forEach((selector) => {
      const container = document.querySelector(selector);
      if (container) {
        try { utils.ensureNativeWheel(container); } catch (_) {}
      }
    });
  };

  const observe = () => {
    if (observer || typeof MutationObserver !== 'function') return;
    if (hasScrollManager()) return;
    observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
          const node = mutation.target;
          if (node instanceof HTMLElement) {
            const matches = EXPLORER_WHEEL_SELECTORS.some((selector) => node.matches?.(selector));
            if (matches) {
              try { utils.ensureNativeWheel(node); } catch (_) {}
            }
          }
        }
        mutation.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          const candidate = EXPLORER_WHEEL_SELECTORS.find((selector) => node.matches?.(selector));
          if (candidate) {
            try { utils.ensureNativeWheel(node); } catch (_) {}
          }
          node.querySelectorAll?.(EXPLORER_WHEEL_SELECTOR_STRING).forEach((child) => {
            try { utils.ensureNativeWheel(child); } catch (_) {}
          });
        });
      });
    });

    try {
      const rootNode = document.getElementById('menu_content') || document.body;
      observer.observe(rootNode, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    } catch (_) {}
  };

  const start = () => {
    if (started) return;
    started = true;

    if (document.readyState === 'loading') {
      domReadyHandler = () => {
        domReadyHandler = null;
        bindList();
        observe();
      };
      document.addEventListener('DOMContentLoaded', domReadyHandler, { once: true });
      return;
    }

    bindList();
    observe();
  };

  const dispose = () => {
    started = false;

    if (domReadyHandler) {
      try { document.removeEventListener('DOMContentLoaded', domReadyHandler); } catch (_) {}
      domReadyHandler = null;
    }

    if (observer) {
      try { observer.disconnect(); } catch (_) {}
      observer = null;
    }

    try { utils.__disposeWheelFallback?.(); } catch (_) {}
  };

  try { window.__MacroSidebarUtilsHandle?.dispose?.(); } catch (_) {}
  window.__MacroSidebarUtilsHandle = { start, dispose };

  start();
})();

(function registerSharedSlotUpdater() {
  if (typeof window === 'undefined') return;
  const utils = window.MacroSidebarUtils || {};

  utils.updateSlotMetadata = function updateSlotMetadata(slotId, payload) {
    if (!slotId) return;
    try {
      window.treeHostManager?.updateSlot?.(slotId, payload);
    } catch (_) {}
  };

  window.MacroSidebarUtils = utils;
})();

(function registerSharedTreeHelper() {
  if (typeof window === 'undefined') return;
  const utils = window.MacroSidebarUtils || {};

  utils.registerTreeSlot = function registerTreeSlot(options = {}) {
    const {
      id,
      priority = 100,
      requiresData = false,
      activateOnView,
      getPresence,
      factory,
      afterRegister
    } = options;

    if (!id || typeof factory !== 'function') return;

    const registry = typeof window.resolveSharedTreeRegistry === 'function'
      ? window.resolveSharedTreeRegistry()
      : window.treeRegistry;
    if (!registry || typeof registry.register !== 'function') return;
    if (typeof registry.getDescriptor === 'function' && registry.getDescriptor(id)) return;

    registry.register({
      id,
      priority,
      requiresData,
      activateOnView: Array.isArray(activateOnView) ? activateOnView : [id],
      getPresence: typeof getPresence === 'function'
        ? getPresence
        : () => ({ hasContent: true }),
      factory
    });

    if (typeof afterRegister === 'function') {
      try { afterRegister(); } catch (_) {}
    }
  };

  window.MacroSidebarUtils = utils;
})();

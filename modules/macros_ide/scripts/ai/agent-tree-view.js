(function () {
  /**
   * ADR References:
   * - ADR-035-ai-agent-architecture
   * - ADR-036-ai-agent-foundations
   */
  function getStoreReady() {
    return typeof window !== 'undefined' ? window.AIAgentStoreReady : null;
  }
  function resolveStore() {
    const current = typeof window !== 'undefined' ? window.AIAgentStore : null;
    if (!current) {
      throw new Error('[AgentTreeView] AIAgentStore is not available. Load agent-store.js first.');
    }
    return current;
  }

  const store = new Proxy({}, {
    get(_target, prop) {
      const current = resolveStore();
      const value = current[prop];
      return typeof value === 'function' ? value.bind(current) : value;
    }
  });

  async function waitForStore() {
    const ready = getStoreReady();
    if (!ready || typeof ready.then !== 'function') return;
    try { await ready; } catch (_) {}
  }


  function assertStore() {
    resolveStore();
  }

  function createButton(options = {}, helpers = {}) {
    const {
      className = '',
      title,
      label,
      onClick
    } = options;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = ['agent-tree-action-btn', className].filter(Boolean).join(' ');
    if (title) button.title = title;
    button.textContent = label || '';
    if (onClick) {
      const handler = (event) => {
        event.stopPropagation();
        onClick(event);
      };
      if (helpers.bindEvent) {
        helpers.bindEvent(button, 'click', handler, `button:${label || title || className || 'action'}`);
      } else {
        button.addEventListener('click', handler);
      }
    }
    return button;
  }

  function openInlineEditor(target, options = {}, helpers = {}) {
    if (!target) return null;
    if (target.classList.contains('inline-editing')) return null;
    const {
      initialValue = '',
      placeholder = '',
      onCommit,
      onCancel
    } = options;

    target.classList.add('inline-editing');

    const wrapper = document.createElement('div');
    wrapper.className = 'agent-inline-editor-wrapper';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'agent-inline-editor';
    input.value = initialValue;
    input.placeholder = placeholder;
    wrapper.appendChild(input);
    target.appendChild(wrapper);

    let finished = false;
    let committed = false;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      target.classList.remove('inline-editing');
      try { wrapper.remove(); } catch (_) {}
    };

    const commit = () => {
      if (finished) return;
      const value = input.value.trim();
      cleanup();
      if (!value || value === initialValue) {
        onCancel?.();
        return;
      }
      committed = true;
      try { onCommit?.(value); } catch (error) { console.error('[AgentTreeView] Inline commit failed:', error); }
    };

    const cancel = () => {
      if (finished) return;
      cleanup();
      onCancel?.();
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
      }
    };

    const handleBlur = () => {
      if (committed) return;
      commit();
    };

    if (helpers.bindEvent) {
      helpers.bindEvent(input, 'keydown', handleKeyDown, 'inline-editor-keydown');
      helpers.bindEvent(input, 'blur', handleBlur, 'inline-editor-blur');
    } else {
      input.addEventListener('keydown', handleKeyDown);
      input.addEventListener('blur', handleBlur);
    }

    setTimeout(() => {
      try {
        input.focus();
        input.select();
      } catch (_) {}
    }, 0);

    return cleanup;
  }

  function openInlineConfirm(target, options = {}, helpers = {}) {
    if (!target) return null;
    if (target.classList.contains('inline-confirm')) return null;
    const {
      message = 'Are you sure?',
      confirmLabel = 'Confirm',
      cancelLabel = 'Cancel',
      onConfirm,
      onCancel
    } = options;

    target.classList.add('inline-confirm');
    const overlay = document.createElement('div');
    overlay.className = 'agent-inline-confirm';

    const text = document.createElement('span');
    text.className = 'agent-inline-confirm-message';
    text.textContent = message;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'agent-inline-confirm-btn confirm';
    confirmBtn.textContent = confirmLabel;

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'agent-inline-confirm-btn cancel';
    cancelBtn.textContent = cancelLabel;

    overlay.appendChild(text);
    overlay.appendChild(confirmBtn);
    overlay.appendChild(cancelBtn);
    target.appendChild(overlay);

    const close = (accepted) => {
      target.classList.remove('inline-confirm');
      try { overlay.remove(); } catch (_) {}
      if (accepted) {
        try { onConfirm?.(); } catch (error) { console.error('[AgentTreeView] Confirm action failed:', error); }
      } else {
        onCancel?.();
      }
    };

    const handleConfirm = (event) => {
      event.stopPropagation();
      close(true);
    };
    const handleCancel = (event) => {
      event.stopPropagation();
      close(false);
    };

    if (helpers.bindEvent) {
      helpers.bindEvent(confirmBtn, 'click', handleConfirm, 'inline-confirm-accept');
      helpers.bindEvent(cancelBtn, 'click', handleCancel, 'inline-confirm-cancel');
    } else {
      confirmBtn.addEventListener('click', handleConfirm);
      cancelBtn.addEventListener('click', handleCancel);
    }

    return close;
  }

  function buildHierarchy(set) {
    const folders = Array.isArray(set?.folders) ? set.folders : [];
    const agents = Array.isArray(set?.agents) ? set.agents : [];

    const folderMap = new Map();
    folders.forEach((folder) => {
      if (!folder?.id) return;
      folderMap.set(folder.id, { folder, folders: [], agents: [] });
    });

    const rootFolders = [];
    folderMap.forEach((node) => {
      const parentId = node.folder.parentId;
      if (parentId && folderMap.has(parentId)) {
        folderMap.get(parentId).folders.push(node);
      } else {
        rootFolders.push(node);
      }
    });

    const rootAgents = [];
    agents.forEach((agent) => {
      if (!agent) return;
      if (agent.folderId && folderMap.has(agent.folderId)) {
        folderMap.get(agent.folderId).agents.push(agent);
      } else {
        rootAgents.push(agent);
      }
    });

    return { rootFolders, rootAgents };
  }

  function flattenFolders(set, { includeRoot = true } = {}) {
    const folders = Array.isArray(set?.folders) ? set.folders : [];
    const folderMap = new Map();
    folders.forEach((folder) => {
      if (!folder?.id) return;
      folderMap.set(folder.id, { folder, children: [] });
    });
    const roots = [];
    folderMap.forEach((node) => {
      const parentId = node.folder.parentId;
      if (parentId && folderMap.has(parentId)) {
        folderMap.get(parentId).children.push(node);
      } else {
        roots.push(node);
      }
    });

    const flattened = [];
    if (includeRoot) {
      flattened.push({ id: null, name: '— Root —', depth: 0 });
    }

    function walk(nodes, depth) {
      nodes.sort((a, b) => (a.folder.name || '').localeCompare(b.folder.name || '', undefined, { sensitivity: 'base' }));
      nodes.forEach((node) => {
        flattened.push({
          id: node.folder.id,
          name: node.folder.name || 'Untitled Folder',
          depth,
          folder: node.folder
        });
        if (node.children && node.children.length) {
          walk(node.children, depth + 1);
        }
      });
    }

    walk(roots, 0);
    return flattened;
  }

  function renderAgent(agent, setId, snapshot, helpers = {}) {
    const item = document.createElement('div');
    item.className = 'tree-item tree-item-agent';
    item.tabIndex = 0;
    item.dataset.agentId = agent.id;
    try {
      const key = window.TestId?.toKebab?.(agent.id) || 'unknown';
      window.TestId?.setTestId?.(item, `agent-tree-agent-item-${key}`);
    } catch (_) {}
    if (snapshot.selectedAgentId === agent.id) {
      item.classList.add('selected');
    }

    const title = document.createElement('div');
    title.className = 'tree-item-title';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'tree-item-name';
    nameSpan.textContent = agent.name;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'tree-item-meta';
    metaSpan.textContent = `· ${agent.type}`;

    title.appendChild(nameSpan);
    title.appendChild(metaSpan);

    const selectAgent = () => {
      try { store.selectAgent(agent.id, setId); } catch (error) { console.error('[AgentTreeView] Select agent failed:', error); }
    };

    const renameAgent = () => {
      openInlineEditor(title, {
        initialValue: agent.name,
        placeholder: 'Agent name',
        onCommit: (value) => {
          if (value === agent.name) return;
          try { store.updateAgent(agent.id, { name: value }); } catch (error) { console.error('[AgentTreeView] Rename agent failed:', error); }
        }
      }, helpers);
    };

    const deleteAgent = () => {
      openInlineConfirm(item, {
        message: `Delete "${agent.name}"?`,
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        onConfirm: () => {
          try { store.deleteAgent(agent.id); } catch (error) { console.error('[AgentTreeView] Delete agent failed:', error); }
        }
      }, helpers);
    };

    const duplicateAgent = () => {
      try {
        if (typeof store.duplicateAgent === 'function') {
          const cloned = store.duplicateAgent(agent.id);
          if (cloned) helpers.refresh?.();
        } else {
          console.warn('[AgentTreeView] duplicateAgent API unavailable');
        }
      } catch (error) {
        console.error('[AgentTreeView] Duplicate agent failed:', error);
      }
    };

    item.appendChild(title);

    const handleClick = (event) => {
      event.stopPropagation();
      selectAgent();
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectAgent();
      }
    };
    const handleContextMenu = (event) => {
      event.preventDefault();
      helpers.closeOverlays?.();
      helpers.openContextMenu?.(event, {
        type: 'agent',
        setId,
        agent,
        handlers: {
          select: selectAgent,
          rename: renameAgent,
          duplicate: duplicateAgent,
          delete: deleteAgent,
          moveUp: () => helpers.moveAgentRelative?.(agent.id, -1),
          moveDown: () => helpers.moveAgentRelative?.(agent.id, 1),
          moveToFolder: () => helpers.openMoveToFolderPicker?.(item, { agent, setId })
        }
      });
    };
    if (helpers.bindEvent) {
      helpers.bindEvent(item, 'click', handleClick, `agent-select:${agent.id}`);
      helpers.bindEvent(item, 'keydown', handleKeyDown, `agent-key:${agent.id}`);
      helpers.bindEvent(item, 'contextmenu', handleContextMenu, `agent-menu:${agent.id}`);
    } else {
      item.addEventListener('click', handleClick);
      item.addEventListener('keydown', handleKeyDown);
      item.addEventListener('contextmenu', handleContextMenu);
    }

    helpers.attachAgentDragHandlers?.(item, {
      agentId: agent.id,
      setId
    });

    return item;
  }

  function renderFolder(node, setId, snapshot, collapsedFolders, helpers = {}) {
    const folder = node.folder;
    const wrapper = document.createElement('div');
    wrapper.className = 'tree-node agent-folder-node';
    wrapper.dataset.folderId = folder.id;
    try {
      const key = window.TestId?.toKebab?.(folder.id) || 'unknown';
      window.TestId?.setTestId?.(wrapper, `agent-tree-folder-node-${key}`);
    } catch (_) {}

    const header = document.createElement('div');
    header.className = 'tree-node-header';
    try {
      const key = window.TestId?.toKebab?.(folder.id) || 'unknown';
      window.TestId?.setTestId?.(header, `agent-tree-folder-header-${key}`);
    } catch (_) {}

    const expand = document.createElement('div');
    expand.className = 'tree-node-expand expanded';
    expand.setAttribute('role', 'button');
    expand.setAttribute('aria-label', 'Toggle folder');

    const title = document.createElement('div');
    title.className = 'tree-node-title';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = folder.name;
    const countSpan = document.createElement('span');
    countSpan.className = 'tree-node-count';
    countSpan.textContent = String(node.agents.length + node.folders.length);

    title.appendChild(nameSpan);
    title.appendChild(countSpan);

    const renameFolder = () => {
      openInlineEditor(title, {
        initialValue: folder.name,
        placeholder: 'Folder name',
        onCommit: (value) => {
          if (value === folder.name) return;
          try { store.updateFolder(folder.id, { name: value }); } catch (error) { console.error('[AgentTreeView] Rename folder failed:', error); }
        }
      }, helpers);
    };

    const deleteFolder = () => {
      openInlineConfirm(header, {
        message: `Delete folder "${folder.name}"?`,
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        onConfirm: () => {
          try { store.deleteFolder(folder.id); } catch (error) { console.error('[AgentTreeView] Delete folder failed:', error); }
        }
      }, helpers);
    };

    const createAgentInFolder = () => {
      try {
        const created = store.createAgent({ setId, folderId: folder.id });
        if (created) helpers.refresh?.();
      } catch (error) {
        console.error('[AgentTreeView] Failed to create agent in folder:', error);
      }
    };

    const createFolderInFolder = () => {
      try {
        const created = store.createFolder({ setId, parentId: folder.id });
        if (created) helpers.refresh?.();
      } catch (error) {
        console.error('[AgentTreeView] Failed to create folder in folder:', error);
      }
    };

    header.appendChild(expand);
    header.appendChild(title);

    const children = document.createElement('div');
    children.className = 'tree-node-children expanded';

    node.folders.forEach((child) => {
      children.appendChild(renderFolder(child, setId, snapshot, collapsedFolders, helpers));
    });
    node.agents.forEach((agent) => {
      children.appendChild(renderAgent(agent, setId, snapshot, helpers));
    });

    const isCollapsed = collapsedFolders.has(folder.id);
    if (isCollapsed) {
      expand.classList.remove('expanded');
      children.classList.remove('expanded');
    }

    const handleExpand = (event) => {
      event.stopPropagation();
      const expanded = expand.classList.toggle('expanded');
      children.classList.toggle('expanded', expanded);
      if (expanded) {
        collapsedFolders.delete(folder.id);
      } else {
        collapsedFolders.add(folder.id);
      }
    };
    const handleContextMenu = (event) => {
      event.preventDefault();
      helpers.closeOverlays?.();
      helpers.openContextMenu?.(event, {
        type: 'folder',
        setId,
        folder,
        handlers: {
          createAgent: createAgentInFolder,
          createFolder: createFolderInFolder,
          rename: renameFolder,
          delete: deleteFolder,
          moveUp: () => helpers.moveFolderRelative?.(folder.id, -1),
          moveDown: () => helpers.moveFolderRelative?.(folder.id, 1)
        }
      });
    };
    if (helpers.bindEvent) {
      helpers.bindEvent(expand, 'click', handleExpand, `folder-toggle:${folder.id}`);
      helpers.bindEvent(wrapper, 'contextmenu', handleContextMenu, `folder-menu:${folder.id}`);
    } else {
      expand.addEventListener('click', handleExpand);
      wrapper.addEventListener('contextmenu', handleContextMenu);
    }

    helpers.attachFolderDragHandlers?.(wrapper, header, {
      folderId: folder.id,
      setId
    });

    wrapper.appendChild(header);
    wrapper.appendChild(children);
    return wrapper;
  }

  function createToolbar(snapshot, handlers, helpers = {}) {
    const toolbar = document.createElement('div');
    toolbar.className = 'agent-tree-toolbar';
    window.TestId?.setTestId?.(toolbar, 'agent-tree-toolbar');

    const left = document.createElement('div');
    left.className = 'agent-tree-toolbar-left';
    const right = document.createElement('div');
    right.className = 'agent-tree-toolbar-right';

    const select = document.createElement('select');
    select.className = 'agent-tree-version-select';
    window.TestId?.setTestId?.(select, 'agent-tree-version-select');

    const versions = snapshot?.agentSets?.versions || {};
    Object.keys(versions).forEach((setId) => {
      const option = document.createElement('option');
      option.value = setId;
      option.textContent = versions[setId]?.label || setId;
      if (setId === snapshot.activeSetId) {
        option.selected = true;
      }
      select.appendChild(option);
    });

    const handleChange = (event) => {
      handlers.onVersionChange(event.target.value);
    };
    if (helpers.bindEvent) {
      helpers.bindEvent(select, 'change', handleChange, 'version-select');
    } else {
      select.addEventListener('change', handleChange);
    }

    // ADR-023: attach custom picker to avoid native popup issues inside right pane
    try {
      const host = document.getElementById('right-pane-content') || toolbar
      if (!select.__customPickerBound && host) {
        select.__customPickerBound = true
        const openPicker = (byKeyboard = false) => {
          const id = 'picker-agent-tree-version'
          const existing = document.getElementById(id)
          if (existing) {
            try { existing.__cleanup?.() } catch (_) {}
            try { existing.remove() } catch (_) {}
          }
          const hostRect = host.getBoundingClientRect()
          const rect = select.getBoundingClientRect()
          const picker = document.createElement('div')
          picker.id = id
          picker.className = 'settings-dropdown'
          picker.style.position = 'absolute'
          picker.style.left = `${Math.max(0, rect.left - hostRect.left)}px`
          picker.style.top = `${Math.max(0, rect.bottom - hostRect.top + 4)}px`
          picker.style.minWidth = `${Math.max(rect.width, 180)}px`
          picker.style.maxHeight = '220px'
          picker.style.overflowY = 'auto'
          picker.style.background = 'var(--color-bg-primary, #1f1f1f)'
          picker.style.color = 'var(--color-text-primary, #d4d4d4)'
          picker.style.border = '1px solid var(--color-border-default, #3c3c3c)'
          picker.style.borderRadius = '6px'
          picker.style.boxShadow = '0 8px 24px rgba(0,0,0,0.4)'
          picker.style.zIndex = '3000'
          picker.style.padding = '4px'
          const list = document.createElement('div')
          list.setAttribute('role', 'listbox')
          list.style.display = 'flex'
          list.style.flexDirection = 'column'
          list.style.gap = '2px'
          picker.appendChild(list)
          Array.from(select.options || []).forEach((opt) => {
            const item = document.createElement('div')
            item.setAttribute('role', 'option')
            item.tabIndex = 0
            item.textContent = opt.textContent || opt.value
            item.style.padding = '6px 10px'
            item.style.borderRadius = '4px'
            item.style.cursor = 'pointer'
            const commit = () => {
              try {
                select.value = opt.value
                select.dispatchEvent(new Event('change', { bubbles: true }))
              } catch (_) {}
              try { picker.__cleanup?.() } catch (_) {}
              try { picker.remove() } catch (_) {}
            }
            item.addEventListener('click', commit)
            item.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit() })
            list.appendChild(item)
          })
          host.appendChild(picker)
          const onOutside = (e) => {
            if (!picker.contains(e.target)) {
              try { picker.__cleanup?.() } catch (_) {}
              try { picker.remove() } catch (_) {}
            }
          }
          const onKey = (e) => {
            if (e.key === 'Escape') {
              try { picker.__cleanup?.() } catch (_) {}
              try { picker.remove() } catch (_) {}
            }
          }
          picker.__cleanup = () => {
            try { window.removeEventListener('mousedown', onOutside, true) } catch (_) {}
            try { window.removeEventListener('keydown', onKey, true) } catch (_) {}
          }
          window.addEventListener('mousedown', onOutside, true)
          window.addEventListener('keydown', onKey, true)
          if (byKeyboard) {
            const first = list.querySelector('[role="option"]')
            try { first && first.focus && first.focus() } catch (_) {}
          }
        }
        if (helpers.bindEvent) {
          helpers.bindEvent(select, 'mousedown', (e) => { e.preventDefault(); e.stopPropagation(); openPicker(false) }, 'version-select-open')
          helpers.bindEvent(select, 'keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
              e.preventDefault()
              e.stopPropagation()
              openPicker(true)
            }
          }, 'version-select-open-key')
        } else {
          select.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); openPicker(false) }, true)
          select.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
              e.preventDefault()
              e.stopPropagation()
              openPicker(true)
            }
          })
        }
      }
    } catch (_) {}

    left.appendChild(select);

    toolbar.appendChild(left);
    toolbar.appendChild(right);
    return toolbar;
  }

  function renderTreeContent(snapshot, collapsedFolders, helpers = {}) {
    const fragment = document.createDocumentFragment();
    const setId = snapshot.activeSetId;
    const activeSet = snapshot.agentSets?.versions?.[setId] || { agents: [], folders: [] };
    const { rootFolders, rootAgents } = buildHierarchy(activeSet);

    rootFolders.forEach((node) => {
      fragment.appendChild(renderFolder(node, setId, snapshot, collapsedFolders, helpers));
    });

    rootAgents.forEach((agent) => {
      fragment.appendChild(renderAgent(agent, setId, snapshot, helpers));
    });

    if (!rootFolders.length && !rootAgents.length) {
      const empty = document.createElement('div');
      empty.className = 'tree-empty-message';
      empty.textContent = 'No agents yet. Right-click to add agents or folders.';
      fragment.appendChild(empty);
    }

    return fragment;
  }

  function createAgentTreeView(container) {
    assertStore();
    if (!container) {
      throw new Error('[AgentTreeView] Container element is required');
    }

    container.innerHTML = '';
    container.classList.add('ai-agents-panel');

    let disposed = false;
    const collapsedFolders = new Set();
    const resourceManager = (typeof window !== 'undefined' && window.ResourceManager)
      ? new window.ResourceManager('AgentTreeView')
      : null;
    let cleanupIndex = 0;
    const hasResourceManager = !!(resourceManager && typeof resourceManager.register === 'function');
    const localCleanups = [];

    const registerCleanup = (callback, hint) => {
      if (typeof callback !== 'function') return;
      if (hasResourceManager) {
        cleanupIndex += 1;
        const id = `${hint || 'agent-tree'}:${cleanupIndex}`;
        resourceManager.register(id, () => {
          try { callback(); } catch (_) {}
        });
        return;
      }
      localCleanups.push(() => {
        try { callback(); } catch (_) {}
      });
    };

    const bindEvent = (target, type, handler, hint) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, handler);
      registerCleanup(() => {
        try { target.removeEventListener(type, handler); } catch (_) {}
      }, hint ? `event:${hint}` : `event:${type}`);
    };

    const contextMenu = document.createElement('div');
    contextMenu.className = 'explorer-context-menu agent-context-menu';
    contextMenu.style.display = 'none';
    contextMenu.setAttribute('role', 'menu');
    document.body.appendChild(contextMenu);
    registerCleanup(() => {
      if (contextMenu.parentNode) {
        contextMenu.parentNode.removeChild(contextMenu);
      }
    }, 'context-menu:detach');

    let activeContext = null;

  const dropIndicator = document.createElement('div');
  dropIndicator.className = 'agent-drop-indicator hidden';
  let highlightedFolder = null;
  let currentDropTarget = null;
  let dragState = null;
  let currentSnapshot = null;
  let activePicker = null;

    const hideIndicator = () => {
      dropIndicator.classList.add('hidden');
      dropIndicator.style.top = '';
    };

    const showIndicatorForElement = (element, position) => {
      if (!element || !position) return;
      const rect = element.getBoundingClientRect();
      const containerRect = scrollContainer.getBoundingClientRect();
      const offset = position === 'before' ? rect.top : rect.bottom;
      const top = offset - containerRect.top + scrollContainer.scrollTop;
      dropIndicator.style.top = `${top}px`;
      dropIndicator.classList.remove('hidden');
    };

    const clearFolderHighlight = () => {
      if (highlightedFolder) {
        highlightedFolder.classList.remove('drop-target');
        highlightedFolder = null;
      }
    };

    const highlightFolder = (wrapper) => {
      if (!wrapper || highlightedFolder === wrapper) return;
      clearFolderHighlight();
      wrapper.classList.add('drop-target');
      highlightedFolder = wrapper;
    };

  const resetDragState = () => {
    dragState = null;
    currentDropTarget = null;
    hideIndicator();
    clearFolderHighlight();
  };

    const closeActivePicker = () => {
      if (!activePicker) return;
      try { activePicker(); } catch (_) {}
      activePicker = null;
    };

    function hideContextMenu() {
      if (!contextMenu) return;
      contextMenu.style.display = 'none';
      contextMenu.innerHTML = '';
      activeContext = null;
    }

    function populateContextMenu(items) {
      contextMenu.innerHTML = '';
      if (!Array.isArray(items) || !items.length) {
        const placeholder = document.createElement('div');
        placeholder.className = 'menu-item disabled';
        placeholder.textContent = 'No actions available';
        placeholder.setAttribute('role', 'menuitem');
        placeholder.setAttribute('aria-disabled', 'true');
        placeholder.tabIndex = -1;
        contextMenu.appendChild(placeholder);
        return;
      }
      items.forEach((item, index) => {
        const element = document.createElement('div');
        element.className = 'menu-item' + (item.disabled ? ' disabled' : '');
        element.textContent = item.label;
        element.setAttribute('role', 'menuitem');
        element.setAttribute('aria-disabled', item.disabled ? 'true' : 'false');
        element.tabIndex = item.disabled ? -1 : 0;
        if (!item.disabled && typeof item.action === 'function') {
          const handler = (event) => {
            event.stopPropagation();
            hideContextMenu();
            try { item.action(); } catch (error) { console.error('[AgentTreeView] Context menu action failed:', error); }
          };
          if (bindEvent) {
            bindEvent(element, 'click', handler, `context-item:${item.id || index}`);
          } else {
            element.addEventListener('click', handler);
          }
        }
        contextMenu.appendChild(element);
      });
    }

    function openContextMenu(event, context) {
      if (!contextMenu || !context) return;
      event.preventDefault();
      event.stopPropagation();
      hideContextMenu();
      closeActivePicker();
      activeContext = context;

      const items = [];
      if (context.type === 'agent') {
        items.push({ id: 'select', label: 'Select Agent', action: context.handlers?.select });
        items.push({ id: 'rename', label: 'Rename…', action: context.handlers?.rename });
        items.push({ id: 'move-up', label: 'Move Up', action: context.handlers?.moveUp, disabled: !context.handlers?.moveUp });
        items.push({ id: 'move-down', label: 'Move Down', action: context.handlers?.moveDown, disabled: !context.handlers?.moveDown });
        items.push({ id: 'duplicate', label: 'Duplicate', action: context.handlers?.duplicate });
        items.push({ id: 'delete', label: 'Delete', action: context.handlers?.delete });
        items.push({ id: 'move-folder', label: 'Move to Folder…', action: context.handlers?.moveToFolder });
      } else if (context.type === 'folder') {
        items.push({ id: 'new-agent', label: 'New Agent', action: context.handlers?.createAgent });
        items.push({ id: 'new-folder', label: 'New Folder', action: context.handlers?.createFolder });
        items.push({ id: 'rename', label: 'Rename…', action: context.handlers?.rename });
        items.push({ id: 'move-up', label: 'Move Up', action: context.handlers?.moveUp, disabled: !context.handlers?.moveUp });
        items.push({ id: 'move-down', label: 'Move Down', action: context.handlers?.moveDown, disabled: !context.handlers?.moveDown });
        items.push({ id: 'delete', label: 'Delete', action: context.handlers?.delete });
        items.push({ id: 'move-folder', label: 'Move Folder (soon)', disabled: true });
      } else if (context.type === 'root') {
        items.push({ id: 'new-agent', label: 'New Agent', action: context.handlers?.createAgent });
        items.push({ id: 'new-folder', label: 'New Folder', action: context.handlers?.createFolder });
      }

      populateContextMenu(items);
      contextMenu.style.display = 'block';
      contextMenu.style.left = `${event.clientX}px`;
      contextMenu.style.top = `${event.clientY}px`;

      const rect = contextMenu.getBoundingClientRect();
      const maxLeft = Math.max(0, (window.innerWidth || rect.right) - rect.width - 8);
      const maxTop = Math.max(0, (window.innerHeight || rect.bottom) - rect.height - 8);
      if (rect.left > maxLeft) {
        contextMenu.style.left = `${maxLeft}px`;
      }
      if (rect.top > maxTop) {
        contextMenu.style.top = `${maxTop}px`;
      }
    }

    bindEvent(document, 'click', () => {
      hideContextMenu();
      closeActivePicker();
    }, 'contextmenu:dismiss-click');
    bindEvent(document, 'wheel', hideContextMenu, 'contextmenu:dismiss-wheel');
    bindEvent(document, 'keydown', (event) => {
      if (event.key === 'Escape') hideContextMenu();
    }, 'contextmenu:dismiss-key');

    function attachAgentDragHandlers(element, config = {}) {
      if (!element || !config.agentId) return;
      element.setAttribute('draggable', 'true');
      const agentId = config.agentId;
      const setId = config.setId;

      const handleDragStart = (event) => {
        dragState = { type: 'agent', id: agentId, setId };
        currentDropTarget = null;
        hideIndicator();
        clearFolderHighlight();
        element.classList.add('dragging');
        try {
          event.dataTransfer?.setData('text/plain', agentId);
          event.dataTransfer.effectAllowed = 'move';
        } catch (_) {}
      };

      const handleDragEnd = () => {
        element.classList.remove('dragging');
        resetDragState();
      };

      const handleDragOver = (event) => {
        if (!dragState || dragState.type !== 'agent' || dragState.id === agentId) return;
        event.preventDefault();
        try { event.dataTransfer.dropEffect = 'move'; } catch (_) {}
        const rect = element.getBoundingClientRect();
        const midpoint = rect.top + (rect.height / 2);
        const position = event.clientY < midpoint ? 'before' : 'after';
        showIndicatorForElement(element, position);
        clearFolderHighlight();
        currentDropTarget = { type: 'agent', id: agentId, position, setId };
      };

      const handleDrop = (event) => {
        if (!dragState || dragState.type !== 'agent' || dragState.id === agentId) return;
        event.preventDefault();
        hideIndicator();
        clearFolderHighlight();
        const rect = element.getBoundingClientRect();
        const midpoint = rect.top + (rect.height / 2);
        const position = event.clientY < midpoint ? 'before' : 'after';
        const options = { setId };
        if (position === 'before') {
          options.beforeId = agentId;
        } else {
          options.afterId = agentId;
        }
        try { store.moveAgent(dragState.id, options); } catch (error) { console.error('[AgentTreeView] Agent drop failed:', error); }
        resetDragState();
      };

      const handleDragLeave = (event) => {
        if (!dragState || dragState.type !== 'agent') return;
        const related = event.relatedTarget;
        if (related && element.contains(related)) return;
        hideIndicator();
      };

      bindEvent ? bindEvent(element, 'dragstart', handleDragStart, `agent-dragstart:${agentId}`) : element.addEventListener('dragstart', handleDragStart);
      bindEvent ? bindEvent(element, 'dragend', handleDragEnd, `agent-dragend:${agentId}`) : element.addEventListener('dragend', handleDragEnd);
      bindEvent ? bindEvent(element, 'dragover', handleDragOver, `agent-dragover:${agentId}`) : element.addEventListener('dragover', handleDragOver);
      bindEvent ? bindEvent(element, 'dragleave', handleDragLeave, `agent-dragleave:${agentId}`) : element.addEventListener('dragleave', handleDragLeave);
      bindEvent ? bindEvent(element, 'drop', handleDrop, `agent-drop:${agentId}`) : element.addEventListener('drop', handleDrop);
    }

    function attachFolderDragHandlers(wrapper, header, config = {}) {
      if (!wrapper || !header || !config.folderId) return;
      const folderId = config.folderId;
      const setId = config.setId;
      header.setAttribute('draggable', 'true');

      const handleDragStart = (event) => {
        dragState = { type: 'folder', id: folderId, setId };
        currentDropTarget = null;
        hideIndicator();
        clearFolderHighlight();
        wrapper.classList.add('dragging-folder');
        try {
          event.dataTransfer?.setData('text/plain', folderId);
          event.dataTransfer.effectAllowed = 'move';
        } catch (_) {}
      };

      const handleDragEnd = () => {
        wrapper.classList.remove('dragging-folder');
        resetDragState();
      };

      const handleDragOver = (event) => {
        if (!dragState) return;
        if (dragState.type === 'agent') {
          event.preventDefault();
          try { event.dataTransfer.dropEffect = 'move'; } catch (_) {}
          hideIndicator();
          highlightFolder(wrapper);
          currentDropTarget = { type: 'folder-agent', folderId, setId };
          return;
        }
        if (dragState.type === 'folder' && dragState.id !== folderId) {
          event.preventDefault();
          try { event.dataTransfer.dropEffect = 'move'; } catch (_) {}
          const rect = header.getBoundingClientRect();
          const third = rect.height / 3;
          const offset = event.clientY - rect.top;
          if (offset < third) {
            clearFolderHighlight();
            showIndicatorForElement(wrapper, 'before');
            currentDropTarget = { type: 'folder', folderId, position: 'before', setId };
          } else if (offset > rect.height - third) {
            clearFolderHighlight();
            showIndicatorForElement(wrapper, 'after');
            currentDropTarget = { type: 'folder', folderId, position: 'after', setId };
          } else {
            hideIndicator();
            highlightFolder(wrapper);
            currentDropTarget = { type: 'folder-parent', folderId, setId };
          }
        }
      };

      const handleDrop = (event) => {
        if (!dragState) return;
        event.preventDefault();
        hideIndicator();
        clearFolderHighlight();
        if (dragState.type === 'agent') {
          if (dragState.id === folderId) {
            resetDragState();
            return;
          }
          const options = { setId, folderId };
          try { store.moveAgent(dragState.id, options); } catch (error) { console.error('[AgentTreeView] Move agent into folder failed:', error); }
          resetDragState();
          return;
        }
        if (dragState.type === 'folder' && dragState.id !== folderId) {
          const rect = header.getBoundingClientRect();
          const third = rect.height / 3;
          const offset = event.clientY - rect.top;
          const options = { setId };
          if (offset < third) {
            options.beforeId = folderId;
          } else if (offset > rect.height - third) {
            options.afterId = folderId;
          } else {
            options.parentId = folderId;
          }
          try { store.moveFolder(dragState.id, options); } catch (error) { console.error('[AgentTreeView] Move folder failed:', error); }
          resetDragState();
        }
      };

      const handleDragLeave = (event) => {
        if (!dragState) return;
        const related = event.relatedTarget;
        if (related && (wrapper.contains(related) || header.contains(related))) return;
        clearFolderHighlight();
        if (dragState.type === 'folder') hideIndicator();
      };

      bindEvent ? bindEvent(header, 'dragstart', handleDragStart, `folder-dragstart:${folderId}`) : header.addEventListener('dragstart', handleDragStart);
      bindEvent ? bindEvent(header, 'dragend', handleDragEnd, `folder-dragend:${folderId}`) : header.addEventListener('dragend', handleDragEnd);
      bindEvent ? bindEvent(header, 'dragover', handleDragOver, `folder-dragover:${folderId}`) : header.addEventListener('dragover', handleDragOver);
      bindEvent ? bindEvent(header, 'drop', handleDrop, `folder-drop:${folderId}`) : header.addEventListener('drop', handleDrop);
      bindEvent ? bindEvent(header, 'dragleave', handleDragLeave, `folder-dragleave:${folderId}`) : header.addEventListener('dragleave', handleDragLeave);
    }

    const moveAgentRelative = (agentId, delta) => {
      if (!currentSnapshot || !delta) return;
      const setId = currentSnapshot.activeSetId;
      const set = currentSnapshot.agentSets?.versions?.[setId];
      if (!set || !Array.isArray(set.agents)) return;
      const index = set.agents.findIndex((entry) => entry && entry.id === agentId);
      if (index === -1) return;
      const agent = set.agents[index];
      const folderId = agent?.folderId || null;
      if (delta < 0) {
        for (let i = index - 1; i >= 0; i--) {
          const candidate = set.agents[i];
          if (candidate && (candidate.folderId || null) === folderId) {
            try { store.moveAgent(agentId, { setId, beforeId: candidate.id }); } catch (error) { console.error('[AgentTreeView] Move agent up failed:', error); }
            return;
          }
        }
      } else if (delta > 0) {
        for (let i = index + 1; i < set.agents.length; i++) {
          const candidate = set.agents[i];
          if (candidate && (candidate.folderId || null) === folderId) {
            try { store.moveAgent(agentId, { setId, afterId: candidate.id }); } catch (error) { console.error('[AgentTreeView] Move agent down failed:', error); }
            return;
          }
        }
      }
    };

    const moveFolderRelative = (folderId, delta) => {
      if (!currentSnapshot || !delta) return;
      const setId = currentSnapshot.activeSetId;
      const set = currentSnapshot.agentSets?.versions?.[setId];
      if (!set || !Array.isArray(set.folders)) return;
      const index = set.folders.findIndex((entry) => entry && entry.id === folderId);
      if (index === -1) return;
      const folder = set.folders[index];
      const parentId = folder?.parentId || null;
      if (delta < 0) {
        for (let i = index - 1; i >= 0; i--) {
          const candidate = set.folders[i];
          if (candidate && (candidate.parentId || null) === parentId) {
            try { store.moveFolder(folderId, { setId, beforeId: candidate.id }); } catch (error) { console.error('[AgentTreeView] Move folder up failed:', error); }
            return;
          }
        }
      } else if (delta > 0) {
        for (let i = index + 1; i < set.folders.length; i++) {
          const candidate = set.folders[i];
          if (candidate && (candidate.parentId || null) === parentId) {
            try { store.moveFolder(folderId, { setId, afterId: candidate.id }); } catch (error) { console.error('[AgentTreeView] Move folder down failed:', error); }
            return;
          }
        }
      }
    };

    const openMoveToFolderPicker = (host, context = {}) => {
      if (!host || !context.agent) return;
      closeActivePicker();
      const snapshot = currentSnapshot || (() => {
        try { return store.getSnapshot(); } catch (_) { return null; }
      })();
      if (!snapshot) return;
      const setId = context.setId || snapshot.activeSetId;
      const set = snapshot.agentSets?.versions?.[setId];
      if (!set) return;
      const folders = flattenFolders(set, { includeRoot: true });
      const currentFolderId = context.agent.folderId || null;

      const picker = document.createElement('div');
      picker.className = 'agent-inline-picker';
      const list = document.createElement('div');
      list.className = 'agent-inline-picker-list';
      picker.appendChild(list);

      const close = () => {
        try { picker.remove(); } catch (_) {}
        activePicker = null;
      };

      const makeOption = (entry) => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'agent-inline-picker-option';
        option.textContent = entry.name;
        option.style.paddingLeft = `${entry.depth * 12 + 8}px`;
        if (entry.id === currentFolderId) {
          option.classList.add('current');
        }
        const handler = (event) => {
          event.stopPropagation();
          const moveOptions = { setId, folderId: entry.id };
          try { store.moveAgent(context.agent.id, moveOptions); } catch (error) { console.error('[AgentTreeView] Move to folder failed:', error); }
          close();
        };
        bindEvent ? bindEvent(option, 'click', handler, `picker-select:${entry.id || 'root'}`) : option.addEventListener('click', handler);
        return option;
      };

      folders.forEach((entry) => {
        list.appendChild(makeOption(entry));
      });

      if (!folders.some(entry => entry.id === null)) {
        const rootOption = makeOption({ id: null, name: '— Root —', depth: 0 });
        list.insertBefore(rootOption, list.firstChild);
      }

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'agent-inline-picker-cancel';
      cancelBtn.textContent = 'Cancel';
      const handleCancel = (event) => {
        event.stopPropagation();
        close();
      };
      bindEvent ? bindEvent(cancelBtn, 'click', handleCancel, 'picker-cancel') : cancelBtn.addEventListener('click', handleCancel);
      picker.appendChild(cancelBtn);

      host.appendChild(picker);
      activePicker = close;

      const focusFirst = () => {
        const firstButton = picker.querySelector('.agent-inline-picker-option');
        try { firstButton?.focus(); } catch (_) {}
      };
      setTimeout(focusFirst, 0);
    };

    const helpers = {
      registerCleanup,
      bindEvent,
      openContextMenu,
      hideContextMenu,
      refresh: null,
      attachAgentDragHandlers,
      attachFolderDragHandlers,
      moveAgentRelative,
      moveFolderRelative,
      openMoveToFolderPicker,
      closeOverlays: closeActivePicker
    };

    const handlers = {
      onVersionChange: (setId) => {
        try {
          const next = store.setActiveSet(setId);
          if (next !== undefined) helpers.refresh?.();
        } catch (error) {
          console.error('[AgentTreeView] Failed to switch set:', error);
        }
      },
      onCreateAgent: (setId) => {
        try {
          const created = store.createAgent({ setId });
          if (created) helpers.refresh?.();
        } catch (error) {
          console.error('[AgentTreeView] Failed to create agent:', error);
        }
      },
      onCreateFolder: (setId) => {
        try {
          const created = store.createFolder({ setId });
          if (created) helpers.refresh?.();
        } catch (error) {
          console.error('[AgentTreeView] Failed to create folder:', error);
        }
      }
    };

    const scrollContainer = document.createElement('div');
    scrollContainer.className = 'agent-tree-scroll';

    const handleRootDragOver = (event) => {
      if (!dragState) return;
      if (dragState.type !== 'agent') return;
      event.preventDefault();
      try { event.dataTransfer.dropEffect = 'move'; } catch (_) {}
      clearFolderHighlight();
      hideIndicator();
      currentDropTarget = { type: 'root' };
    };

    const handleRootDrop = (event) => {
      if (!dragState) return;
      if (dragState.type !== 'agent') return;
      event.preventDefault();
      clearFolderHighlight();
      hideIndicator();
      const activeSetId = currentSnapshot?.activeSetId || dragState.setId;
      const options = { setId: activeSetId, folderId: null };
      const activeSet = currentSnapshot?.agentSets?.versions?.[activeSetId];
      const agents = Array.isArray(activeSet?.agents) ? activeSet.agents : [];
      if (agents.length) {
        const lastAgent = agents[agents.length - 1];
        if (lastAgent) {
          options.afterId = lastAgent.id;
        }
      }
      try { store.moveAgent(dragState.id, options); } catch (error) { console.error('[AgentTreeView] Root drop failed:', error); }
      resetDragState();
    };

    bindEvent ? bindEvent(scrollContainer, 'dragover', handleRootDragOver, 'root-dragover') : scrollContainer.addEventListener('dragover', handleRootDragOver);
    bindEvent ? bindEvent(scrollContainer, 'drop', handleRootDrop, 'root-drop') : scrollContainer.addEventListener('drop', handleRootDrop);

    const handleRootContextMenu = (event) => {
      const target = event.target;
      if (target.closest('.tree-item-agent') || target.closest('.agent-folder-node') || target.closest('.agent-tree-toolbar') || target.closest('.agent-tree-action-btn')) {
        return;
      }
      const snapshot = (() => {
        try { return store.getSnapshot(); } catch (_) { return null; }
      })();
      const setId = snapshot?.activeSetId;
      openContextMenu(event, {
        type: 'root',
        setId,
        handlers: {
          createAgent: () => {
            const active = (() => {
              try { return store.getSnapshot()?.activeSetId; } catch (_) { return null; }
            })() || setId;
            handlers.onCreateAgent(active);
          },
          createFolder: () => {
            const active = (() => {
              try { return store.getSnapshot()?.activeSetId; } catch (_) { return null; }
            })() || setId;
            handlers.onCreateFolder(active);
          }
        }
      });
    };
    if (bindEvent) {
      bindEvent(scrollContainer, 'contextmenu', handleRootContextMenu, 'root-menu');
    } else {
      scrollContainer.addEventListener('contextmenu', handleRootContextMenu);
    }

    function render(snapshotOverride) {
      if (disposed) return;
      let snapshot = snapshotOverride;
      if (!snapshot) {
        try { snapshot = store.getSnapshot(); } catch (_) { snapshot = null; }
      }
      if (!snapshot) return;
      currentSnapshot = snapshot;
      dragState = null;
      currentDropTarget = null;
      closeActivePicker();
      container.innerHTML = '';
      const toolbar = createToolbar(snapshot, handlers, helpers);
      container.appendChild(toolbar);
      scrollContainer.innerHTML = '';
      const content = renderTreeContent(snapshot, collapsedFolders, helpers);
      scrollContainer.appendChild(content);
      scrollContainer.appendChild(dropIndicator);
      hideIndicator();
      clearFolderHighlight();
      container.appendChild(scrollContainer);
    }
    helpers.refresh = (snapshotOverride) => {
      try {
        render(snapshotOverride);
      } catch (error) {
        console.error('[AgentTreeView] Failed to refresh tree:', error);
      }
    };

    const unsubscribeChange = store.on(store.events.CHANGE, (event) => {
      render(event?.detail);
    });
    const unsubscribeSelected = store.on(store.events.AGENT_SELECTED, () => render());
    const unsubscribeActive = store.on(store.events.ACTIVE_SET_CHANGED, () => render());
    registerCleanup(() => unsubscribeChange?.(), 'store:change');
    registerCleanup(() => unsubscribeSelected?.(), 'store:selected');
    registerCleanup(() => unsubscribeActive?.(), 'store:active');

    render();

    return {
      dispose() {
        if (disposed) return;
        disposed = true;
        try { unsubscribeChange?.(); } catch (_) {}
        try { unsubscribeSelected?.(); } catch (_) {}
        try { unsubscribeActive?.(); } catch (_) {}
        closeActivePicker();
        container.innerHTML = '';
        collapsedFolders.clear();
        hideIndicator();
        clearFolderHighlight();
        hideContextMenu();
        if (contextMenu.parentNode) {
          contextMenu.parentNode.removeChild(contextMenu);
        }
        if (!hasResourceManager) {
          while (localCleanups.length) {
            const cleanup = localCleanups.pop();
            try { cleanup(); } catch (_) {}
          }
        }
        try { resourceManager?.cleanup(); } catch (_) {}
      }
    };
  }

  const api = { createAgentTreeView, waitForStore };

  if (typeof window !== 'undefined') {
    window.AgentTreeView = api;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();

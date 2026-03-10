(function () {
  window.ModuleViews = window.ModuleViews || {};
  try {
    if (window.ModuleViews['external-scripts']) {
      window.debug?.warn?.('ExternalScripts', 'Sidebar view already registered, skipping duplicate bootstrap');
      return;
    }
  } catch (_) {}
  const sidebarUtils = window.MacroSidebarUtils || {};
  const mountTreeFragment = typeof sidebarUtils.commitTreeFragment === 'function'
    ? sidebarUtils.commitTreeFragment
    : null;
  const presentContextMenu = typeof sidebarUtils.showContextMenu === 'function'
    ? (x, y, items) => sidebarUtils.showContextMenu({ x, y, items })
    : null;
  const registerTreeSlot = typeof sidebarUtils.registerTreeSlot === 'function'
    ? sidebarUtils.registerTreeSlot
    : null;

  function getTreeActions() {
    const factory = window.UIFactories && window.UIFactories.treeActions;
    if (factory && typeof factory.createButton === 'function') {
      return factory;
    }
    const fallback = {
      createButton(options = {}) {
        const {
          className = '',
          title,
          ariaLabel,
          onClick,
          tabIndex,
          iconSrc,
          textContent
        } = options;
        const btn = document.createElement('button');
        btn.className = className ? `tree-item-action-btn ${className}` : 'tree-item-action-btn';
        if (title) btn.title = title;
        if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
        if (typeof tabIndex === 'number') btn.tabIndex = tabIndex;
        if (onClick) btn.setAttribute('onclick', onClick);
        if (iconSrc) {
          const img = document.createElement('img');
          img.src = iconSrc;
          img.alt = '';
          btn.appendChild(img);
        } else if (textContent != null) {
          btn.textContent = String(textContent);
        }
        return btn;
      }
    };
    fallback.createRunButton = (opts = {}) => fallback.createButton({
      ...opts,
      className: ['tree-item-run-btn', opts.className].filter(Boolean).join(' '),
      textContent: 'Run',
      tabIndex: typeof opts.tabIndex === 'number' ? opts.tabIndex : 0
    });
    fallback.createCopyButton = (opts = {}) => fallback.createButton({
      ...opts,
      className: ['tree-item-new-btn', opts.className].filter(Boolean).join(' '),
      textContent: 'Copy',
      tabIndex: typeof opts.tabIndex === 'number' ? opts.tabIndex : 0
    });
    return fallback;
  }

  function updateSectionEmptyState(sectionId, options = {}) {
    const section = document.getElementById(sectionId);
    if (!section) return;

    const isEmpty = !!options.isEmpty;
    const hintText = options.hintText || '';
    section.classList.toggle('is-empty', isEmpty);

    const header = section.querySelector('.tree-node-header');
    if (header) {
      if (isEmpty && hintText) header.setAttribute('title', hintText);
      else header.removeAttribute('title');
    }

    const title = section.querySelector('.tree-node-title');
    if (!title) return;

    let hintEl = title.querySelector('.empty-inline-hint');
    if (isEmpty && hintText) {
      if (!hintEl) {
        hintEl = document.createElement('span');
        hintEl.className = 'empty-inline-hint';
      }
      hintEl.textContent = hintText;
      const countNode = title.querySelector('.tree-node-count');
      if (countNode) {
        title.insertBefore(hintEl, countNode);
      } else {
        title.appendChild(hintEl);
      }
    } else if (hintEl) {
      hintEl.remove();
    }
  }

  let vbaSectionEmpty = true;
  let jsSectionEmpty = true;

  function getVbaMacroContextActions (idx) {
    const actions = [
      { label: 'View (read-only)', action: () => window.viewExternalVBAMacro?.(idx) },
      { label: 'Translate to JavaScript', action: () => window.translateVBAToJS?.(idx) }
    ]
    if (typeof window.convertExternalVBAModuleByRules === 'function') {
      actions.push({
        label: 'Convert to JS by Rules',
        action: () => window.convertExternalVBAModuleByRules?.(idx)
      })
    }
    if (typeof window.convertExternalVBAModuleToMacroAgent === 'function') {
      actions.push({
        label: 'Convert VBA to JS Macro (Agent)',
        action: () => window.convertExternalVBAModuleToMacroAgent?.(idx)
      })
    }
    return actions
  }

  function getJsMacroContextItems (idx) {
    return [
      { label: 'View', action: () => window.viewExternalJSMacro?.(idx) },
      { label: 'Run', action: () => window.runExternalJSMacro?.(idx) },
      { label: 'Copy to repository…', action: () => window.copyExternalJSToRepositoryWithName?.(idx) },
      { label: 'Copy to My Macros', action: () => window.copyExternalJSMacroToUser?.(idx) }
    ]
  }

  function attachContextMenu (node, buildItems) {
    node.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const items = buildItems()
      if (!items || !items.length) return
      presentContextMenu?.(event.clientX, event.clientY, items)
    })
  }

  function createMacroRow (options) {
    const idx = options && typeof options.idx === 'number' ? options.idx : 0
    const viewFnName = options && typeof options.viewFnName === 'string' ? options.viewFnName : ''
    const className = options && typeof options.className === 'string' ? options.className : 'tree-item tree-item-macro'
    const label = options && typeof options.label === 'string' ? options.label : ''
    const fallbackLabel = options && typeof options.fallbackLabel === 'string' ? options.fallbackLabel : 'Macro'

    const row = document.createElement('div')
    row.className = className
    if (viewFnName) {
      row.setAttribute('onclick', `window.${viewFnName} && window.${viewFnName}(${idx});`)
    }
    const name = document.createElement('span')
    name.className = 'tree-item-name'
    name.textContent = label || fallbackLabel
    row.appendChild(name)
    return row
  }

  function toggleSectionVisibility(sectionId, isEmpty) {
    // Keep sections visible to avoid hidden UI; use is-empty styling only.
    const section = document.getElementById(sectionId);
    if (!section) return;
    section.classList.toggle('is-empty', !!isEmpty);
    section.removeAttribute('aria-hidden');
    section.style.display = '';
  }

  function refreshExternalScriptsRootHint() {
    const root = document.getElementById('external-scripts-tree-node');
    if (!root) return;
    const header = root.querySelector('.tree-node-header');
    if (!header) return;

    const completelyEmpty = vbaSectionEmpty && jsSectionEmpty;
    root.classList.toggle('is-empty', completelyEmpty);
    const totalFiles = externalScriptsMetrics.vbaFiles + externalScriptsMetrics.jsExternalFiles;
    const totalMacros = externalScriptsMetrics.vbaModules + externalScriptsMetrics.jsExternalMacros + externalScriptsMetrics.jsDocumentMacros;
	    const activeView = getActiveViewId();
	    const isActive = activeView === 'external-scripts';
	    const usingPrelude = isActive && typeof sidebarUtils.renderViewPrelude === 'function'
	    const baseHint = completelyEmpty
	      ? 'Right-click to import VBA or JS.'
	      : `Imported files: ${totalFiles}, macros: ${totalMacros}.`;
	    const cacheNote = ' Imported scripts are cached for this browser only.';
	    const hintText = baseHint + cacheNote;

	    if (usingPrelude) {
	      const actions = [];
	      if (typeof window.importVBAFromFile === 'function') {
	        actions.push({ label: 'Import VBA…', onClick: () => window.importVBAFromFile() });
	      }
	      if (typeof window.importJSFromFile === 'function') {
        actions.push({ label: 'Import JavaScript…', onClick: () => window.importJSFromFile() });
      }
      sidebarUtils.renderViewPrelude('external-scripts', {
        title: 'External Scripts',
        hint: hintText,
        actions
      });
    } else if (typeof sidebarUtils.clearViewPrelude === 'function') {
      sidebarUtils.clearViewPrelude('external-scripts');
    }

    // Inline actions in empty space for first-run UX
	    try {
	      const container = document.getElementById('external-scripts-children');
	      if (container) {
	        let inline = container.querySelector('.external-inline-actions');
	        if (completelyEmpty && !usingPrelude) {
	          if (!inline) {
	            inline = document.createElement('div');
	            inline.className = 'external-inline-actions';
	            const btnVBA = document.createElement('button');
	            btnVBA.className = 'inline-action-btn';
            btnVBA.textContent = 'Import VBA…';
            btnVBA.onclick = (e) => { e.stopPropagation(); window.importVBAFromFile?.(); };

            const btnJS = document.createElement('button');
            btnJS.className = 'inline-action-btn';
            btnJS.textContent = 'Import JavaScript…';
            btnJS.onclick = (e) => { e.stopPropagation(); window.importJSFromFile?.(); };
            inline.appendChild(btnVBA);
            inline.appendChild(btnJS);

            // Prepend so it shows above placeholders
            container.prepend(inline);
          }
        } else if (inline) {
          inline.remove();
        }
      }
    } catch (_) {}

    const countNode = document.getElementById('external-scripts-count');
    if (countNode) {
      countNode.textContent = totalFiles;
    }

    // Keep children area and toggles visible for consistent VSCode-style tree
    const children = root.querySelector('#external-scripts-children');
    if (children) {
      children.style.display = '';
      children.removeAttribute('aria-hidden');
    }
    const toggle = root.querySelector('.tree-node-header .tree-node-expand');
    if (toggle) {
      toggle.style.display = '';
      toggle.removeAttribute('aria-hidden');
    }
  }

  // --- Virtualization helpers (flag-protected) ---
  function isVirtualizeEnabled () {
    try {
      if (typeof window !== 'undefined' && window.VIRTUALIZE_EXTERNAL_SCRIPTS != null) {
        return !!window.VIRTUALIZE_EXTERNAL_SCRIPTS
      }
      const ls = localStorage.getItem('virt_external_scripts')
      return ls === 'true'
    } catch (_) { return false }
  }

  function buildVirtualRows (external) {
    const rows = []
    const offsets = []
    const HEADER = 28
    const ITEM = 24
    let y = 0
    let i = 0
    while (i < external.length) {
      const item = external[i]
      if (!item) { i++; continue }
      if (!item.hasSourceCode) {
        const groupType = item.sourceType
        const label = item.fileName || item.name || 'File'
        rows.push({ kind: 'header', y, h: HEADER, groupType, label })
        offsets.push(y)
        y += HEADER
        let j = i + 1
        while (j < external.length && external[j] && external[j].sourceType === groupType && external[j].hasSourceCode === true) {
          const child = external[j]
          rows.push({ kind: 'item', y, h: ITEM, groupType, name: (child.name || 'Macro'), guid: child.guid })
          offsets.push(y)
          y += ITEM
          j++
        }
        i = j
        continue
      }
      rows.push({ kind: 'item', y, h: ITEM, groupType: item.sourceType, name: (item.name || 'Macro'), guid: item.guid })
      offsets.push(y)
      y += ITEM
      i++
    }
    return { rows, total: y, offsets }
  }

  function indexOfGuidForVirtual (ps, type, guid) {
    try {
      const arr = ps.getImportedMacrosByType(type) || []
      return Math.max(0, arr.findIndex(m => m.guid === guid))
    } catch (_) { return 0 }
  }

  function makeRowElement (row, ps) {
    if (row.kind === 'header') {
      const node = document.createElement('div')
      node.className = 'tree-node imported-file-node'
      node.style.position = 'absolute'
      node.style.left = '0'; node.style.right = '0'
      node.style.height = row.h + 'px'
      node.style.transform = `translateY(${row.y}px)`
      const header = document.createElement('div')
      header.className = 'tree-node-header'
      const exp = document.createElement('div')
      exp.className = 'tree-node-expand expanded'
      const title = document.createElement('div')
      title.className = 'tree-node-title'
      const label = document.createElement('span')
      label.className = 'tree-node-file-name'
      label.textContent = row.label
      title.appendChild(label)
      header.appendChild(exp)
      header.appendChild(title)
      header.addEventListener('contextmenu', (event) => {
        event.preventDefault()
        event.stopPropagation()
        try {
          const actions = []
          if (row.groupType === 'external-vba') {
            const all = ps.getImportedMacrosByType('external-vba') || []
            const fileIndex = all.findIndex(m => !m.hasSourceCode && (m.fileName || m.name) === row.label)
            if (fileIndex >= 0) actions.push({ label: 'Remove uploaded file', action: () => window.removeImportedVBAFile?.(fileIndex) })
          } else if (row.groupType === 'external-js') {
            const all = ps.getImportedMacrosByType('external-js') || []
            const fileIndex = all.findIndex(m => !m.hasSourceCode && (m.fileName || m.name) === row.label)
            if (fileIndex >= 0) actions.push({ label: 'Remove uploaded file', action: () => window.removeExternalJSFile?.(fileIndex) })
          }
          if (typeof window.importVBAFromFile === 'function') actions.push({ label: 'Import VBA…', action: () => window.importVBAFromFile?.() })
          if (typeof window.importJSFromFile === 'function') actions.push({ label: 'Import JavaScript…', action: () => window.importJSFromFile?.() })
          if (actions.length) presentContextMenu?.(event.clientX, event.clientY, actions)
        } catch (_) {}
      })
      node.appendChild(header)
      return node
    }
    const node = document.createElement('div')
    node.className = row.groupType === 'external-js' ? 'tree-item tree-item-macro external-js-macro' : 'tree-item tree-item-macro'
    node.style.position = 'absolute'
    node.style.left = '0'; node.style.right = '0'
    node.style.height = row.h + 'px'
    node.style.transform = `translateY(${row.y}px)`
    const name = document.createElement('span')
    name.className = 'tree-item-name'
    name.textContent = row.name
    node.appendChild(name)
    if (row.groupType === 'external-vba') {
      const idx = indexOfGuidForVirtual(ps, 'external-vba', row.guid)
      node.setAttribute('onclick', `window.viewExternalVBAMacro && window.viewExternalVBAMacro(${idx});`)
      attachContextMenu(node, () => getVbaMacroContextActions(idx))
    } else if (row.groupType === 'external-js') {
      const idx = indexOfGuidForVirtual(ps, 'external-js', row.guid)
      node.setAttribute('onclick', `window.viewExternalJSMacro && window.viewExternalJSMacro(${idx});`)
      attachContextMenu(node, () => getJsMacroContextItems(idx))
    }
    return node
  }

  function mountVirtualList (container, rows, ps) {
    container.style.position = 'relative'
    if (container.__virt && container.__virt.onScroll) {
      try { container.removeEventListener('scroll', container.__virt.onScroll, { capture: false }) } catch (_) {}
      try { container.removeEventListener('scroll', container.__virt.onScroll, false) } catch (_) {}
    }
    container.innerHTML = ''
    const spacer = document.createElement('div')
    spacer.className = 'virtual-spacer'
    spacer.style.height = rows.total + 'px'
    const viewport = document.createElement('div')
    viewport.className = 'virtual-viewport'
    viewport.style.position = 'absolute'
    viewport.style.left = '0'; viewport.style.right = '0'
    viewport.style.top = '0'; viewport.style.willChange = 'transform'
    container.appendChild(spacer)
    container.appendChild(viewport)

    const state = { rows, viewport, spacer, lastStart: -1, lastEnd: -1 }
    const BUFFER = 12
    function renderWindow () {
      const h = container.clientHeight || 300
      const scrollTop = container.scrollTop || 0
      const offsets = rows.offsets
      let lo = 0, hi = offsets.length - 1, startIdx = 0
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (offsets[mid] + 1 < scrollTop) { lo = mid + 1 } else { startIdx = mid; hi = mid - 1 }
      }
      const avgH = rows.total / Math.max(1, rows.rows.length)
      let count = Math.ceil(h / Math.max(1, avgH)) + BUFFER
      const endIdx = Math.min(rows.rows.length - 1, startIdx + count)
      if (startIdx === state.lastStart && endIdx === state.lastEnd) return
      state.lastStart = startIdx; state.lastEnd = endIdx
      viewport.innerHTML = ''
      for (let i = startIdx; i <= endIdx; i++) {
        viewport.appendChild(makeRowElement(rows.rows[i], ps))
      }
    }
    const onScroll = () => { try { renderWindow() } catch (_) {} }
    container.addEventListener('scroll', onScroll, { passive: true })
    container.__virt = { onScroll, rows, viewport, spacer, dispose () {
      try { container.removeEventListener('scroll', onScroll, { capture: false }) } catch (_) {}
    }}
    renderWindow()
  }

  /**
   * Unified renderer: show all external files and their items in upload order
   * @param {ModuleContext} [ctx]
   */
  function renderExternalUnified(ctx) {
    const treeActions = getTreeActions();
    try { performance.mark && performance.mark('external:render:start') } catch (_) {}
    try {
      const ps = (ctx && ctx.pluginState) || window.pluginState;
      if (!ps) return;
      const all = (typeof ps.getImportedMacros === 'function' ? ps.getImportedMacros() : []) || [];
      const container = document.getElementById('external-scripts-children');
      if (!container) return;

      const fragment = document.createDocumentFragment();
      // Consider only external sources for uploaded order
      const isExternal = (m) => m && (m.sourceType === 'external-vba' || m.sourceType === 'external-js');
      const external = all.filter(isExternal);
      const isEmpty = external.length === 0;

      try {
        const headersCount = external.filter(m => m && m.hasSourceCode === false).length
        const modulesCount = external.filter(m => m && m.hasSourceCode === true).length
        logExternalDebug('renderExternalUnified:counts', {
          totalImported: all.length,
          externalCount: external.length,
          headersCount,
          modulesCount
        })
        if (external.length > 0) {
          logExternalDebug('renderExternalUnified:sample', external.slice(0, 6).map(m => ({
            name: m && m.name,
            fileName: m && m.fileName,
            sourceType: m && m.sourceType,
            hasSourceCode: m && m.hasSourceCode
          })))
        }
      } catch (_) {}

      // Metrics reset
      externalScriptsMetrics.vbaFiles = 0;
      externalScriptsMetrics.vbaModules = 0;
      externalScriptsMetrics.vbaSizeKB = 0;
      externalScriptsMetrics.jsExternalFiles = 0;
      externalScriptsMetrics.jsExternalMacros = 0;
      externalScriptsMetrics.jsDocumentMacros = 0;

      const shouldVirtualize = !isEmpty && isVirtualizeEnabled() && external.length >= 500;
      if (shouldVirtualize) {
        try { window.explorerScrollManager?.beginBulkMutations?.() } catch (_) {}
        try {
          container.innerHTML = ''
          const rows = buildVirtualRows(external)
          mountVirtualList(container, rows, ps)
        } finally {
          try { window.explorerScrollManager?.endBulkMutations?.() } catch (_) {}
        }
      } else if (isEmpty) {
        const empty = document.createElement('div');
        empty.className = 'tree-empty-message';
        empty.textContent = '— No external files imported —';
        fragment.appendChild(empty);
      } else {
        // Helper: map to filtered index by guid for handler compatibility
        const indexOfGuid = (type, guid) => {
          try {
            const arr = ps.getImportedMacrosByType(type) || [];
            return Math.max(0, arr.findIndex(m => m.guid === guid));
          } catch (_) { return 0; }
        };

        // Render external entries grouped by file header as a tree
        let i = 0;
        while (i < external.length) {
          const item = external[i];
          if (!item) { i++; continue; }

          if (!item.hasSourceCode) {
            const groupType = item.sourceType; // 'external-vba' | 'external-js'
            const childrenId = `ext-file-children-${i}`;

            const node = document.createElement('div');
            node.className = 'tree-node imported-file-node';

            const header = document.createElement('div');
            header.className = 'tree-node-header';
            const exp = document.createElement('div');
            exp.className = 'tree-node-expand expanded';
            exp.setAttribute('data-target', childrenId);
            const title = document.createElement('div');
            title.className = 'tree-node-title';
            const label = document.createElement('span');
            label.className = 'tree-node-file-name';
            label.textContent = item.fileName || item.name || 'File';
            title.appendChild(label);
            header.appendChild(exp);
            header.appendChild(title);

            // Context menu for file header: add "Close file" to remove from list
            header.addEventListener('contextmenu', (event) => {
              event.preventDefault();
	              try {
	                const actions = [];
	                event.stopPropagation();
	                const fileName = item.fileName || item.name;
	                if (groupType === 'external-vba') {
	                  const vbaList = ps.getImportedMacrosByType('external-vba') || [];
	                  const fileIndex = vbaList.findIndex(m => !m.hasSourceCode && (m.fileName || m.name) === fileName);
	                  if (fileIndex >= 0) {
	                    actions.push({ label: 'Remove uploaded file', action: () => window.removeImportedVBAFile?.(fileIndex) });
	                  }
	                } else if (groupType === 'external-js') {
	                  const jsList = ps.getImportedMacrosByType('external-js') || [];
	                  const fileIndex = jsList.findIndex(m => !m.hasSourceCode && (m.fileName || m.name) === fileName);
	                  if (fileIndex >= 0) {
	                    actions.push({ label: 'Remove uploaded file', action: () => window.removeExternalJSFile?.(fileIndex) });
	                  }
	                }
	                // Convenience actions
	                if (typeof window.importVBAFromFile === 'function') {
	                  actions.push({ label: 'Import VBA…', action: () => window.importVBAFromFile?.() });
	                }
                if (typeof window.importJSFromFile === 'function') {
                  actions.push({ label: 'Import JavaScript…', action: () => window.importJSFromFile?.() });
                }
                if (actions.length > 0) {
                  presentContextMenu?.(event.clientX, event.clientY, actions);
                }
              } catch (e) {
                console.warn('[ExternalScripts] header context menu failed', e?.message || e);
              }
            });

            const children = document.createElement('div');
            children.className = 'tree-node-children expanded';
            children.id = childrenId;

            // Accumulate following modules/macros belonging to this file
            let j = i + 1;
            while (j < external.length && external[j] && external[j].sourceType === groupType && external[j].hasSourceCode === true) {
              const child = external[j];
              if (groupType === 'external-vba') {
                const idx = indexOfGuid('external-vba', child.guid);
                const row = createMacroRow({
                  idx,
                  viewFnName: 'viewExternalVBAMacro',
                  className: 'tree-item tree-item-macro',
                  label: child.name || '',
                  fallbackLabel: 'Module'
                })
                attachContextMenu(row, () => getVbaMacroContextActions(idx))
                children.appendChild(row);
                externalScriptsMetrics.vbaModules += 1;
              } else if (groupType === 'external-js') {
                const idx = indexOfGuid('external-js', child.guid);
                const row = createMacroRow({
                  idx,
                  viewFnName: 'viewExternalJSMacro',
                  className: 'tree-item tree-item-macro external-js-macro',
                  label: child.name || '',
                  fallbackLabel: 'Macro'
                })
                // side action buttons (Run / Copy) removed per UX request; use context menu instead
                // Context menu: view/run/copy to repository/copy to user macros
                attachContextMenu(row, () => getJsMacroContextItems(idx));
                children.appendChild(row);
                externalScriptsMetrics.jsExternalMacros += 1;
              }
              j++;
            }

            if (j === i + 1) {
              try {
                logExternalDebug('renderExternalUnified:headerWithoutChildren', {
                  groupType,
                  fileName: item.fileName || item.name || 'File',
                  index: i
                })
              } catch (_) {}
            }

            node.appendChild(header);
            node.appendChild(children);
            fragment.appendChild(node);

            if (groupType === 'external-vba') {
              externalScriptsMetrics.vbaFiles += 1;
              externalScriptsMetrics.vbaSizeKB += Math.round((item.vbaSize || 0) / 1024);
            } else if (groupType === 'external-js') {
              externalScriptsMetrics.jsExternalFiles += 1;
            }

            i = j; // jump past this group
            continue;
          }

          // Orphan module without header (render flat)
          if (item.sourceType === 'external-vba') {
            const idx = indexOfGuid('external-vba', item.guid);
            const row = createMacroRow({
              idx,
              viewFnName: 'viewExternalVBAMacro',
              className: 'tree-item tree-item-macro',
              label: item.name || '',
              fallbackLabel: 'Module'
            })
            attachContextMenu(row, () => getVbaMacroContextActions(idx))
            fragment.appendChild(row);
            externalScriptsMetrics.vbaModules += 1;
          } else if (item.sourceType === 'external-js') {
            const idx = indexOfGuid('external-js', item.guid);
            const row = createMacroRow({
              idx,
              viewFnName: 'viewExternalJSMacro',
              className: 'tree-item tree-item-macro external-js-macro',
              label: item.name || '',
              fallbackLabel: 'Macro'
            })
            // side action buttons (Run / Copy) removed per UX request; use context menu instead
            attachContextMenu(row, () => getJsMacroContextItems(idx));
            fragment.appendChild(row);
            externalScriptsMetrics.jsExternalMacros += 1;
          }
          i++;
        }
      }

      if (!shouldVirtualize) {
        // Update legacy emptiness flags for header/hint logic
        vbaSectionEmpty = isEmpty;
        jsSectionEmpty = isEmpty;

        try { window.explorerScrollManager?.beginBulkMutations?.() } catch (_) {}
        try {
          if (mountTreeFragment) {
            mountTreeFragment(container, fragment);
          } else {
            container.replaceChildren(fragment);
          }
        } finally {
          try { window.explorerScrollManager?.endBulkMutations?.() } catch (_) {}
        }
      }
      refreshExternalScriptsRootHint();
    } catch (error) {
      console.warn('[ExternalScriptsModule] Unified render failed:', error?.message || error);
    }
  }

  let externalScriptsMounted = false;
  const externalScriptsMetrics = {
    vbaFiles: 0,
    vbaModules: 0,
    vbaSizeKB: 0,
    jsExternalFiles: 0,
    jsExternalMacros: 0,
    jsDocumentMacros: 0
  };

  function logExternalDebug(message, payload) {
    try {
      console.log(new Date().toISOString(), '[ExternalScriptsModule]', message, payload || '');
    } catch (_) {
      console.log('[ExternalScriptsModule]', message, payload || '');
    }
  }

  function getActiveViewId () {
    try {
      const hostView = window.treeHostManager?.getActiveView?.();
      if (hostView) return hostView;
      const stateView = window.pluginState?.getState?.()?.activityBar?.activeView;
      if (stateView) return stateView;
    } catch (_) {}
    return 'macros';
  }

  function setExternalScriptsDisplay(visible) {
    const node = document.getElementById('external-scripts-tree-node');
    if (!node) return;
    const menuContent = document.getElementById('menu_content');
    const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';
    const controller = window.explorerLayoutController;
    const currentView = getActiveViewId();

    if (controller && typeof controller.showSlot === 'function' && usingPanels) {
      try {
        if (visible) {
          controller.showSlot('external-scripts', { reason: 'module-view', view: currentView });
        } else {
          controller.hideSlot('external-scripts', { reason: 'module-view', view: currentView });
        }
        controller.requestLayout('external-scripts', {
          reason: 'module-view',
          visible,
          view: currentView
        });
      } catch (error) {
        console.warn('[ExternalScriptsModule] Layout controller toggle failed', error?.message || error);
      }
    } else {
      try { node.hidden = !visible; } catch (_) {}
    }
    const panel = node.closest('.explorer-view-panel');
    if (panel && (!controller || !usingPanels)) {
      if (visible) {
        panel.dataset.active = 'true';
        panel.style.display = '';
        try { panel.removeAttribute('aria-hidden'); } catch (_) {}
      } else {
        delete panel.dataset.active;
        panel.style.display = 'none';
        try { panel.setAttribute('aria-hidden', 'true'); } catch (_) {}
      }
    }
    let computedDisplay = null;
    try { computedDisplay = window.getComputedStyle?.(node)?.display || null; } catch (_) {}
    logExternalDebug('setExternalScriptsDisplay', { visible, computed: computedDisplay });
    if (!controller || !usingPanels) {
      if (visible) {
        node.dataset.active = 'true';
      } else {
        delete node.dataset.active;
      }
    }
  }

  window.ModuleViews['external-scripts'] = {
    /**
     * @param {HTMLElement} container
     * @param {ModuleContext} [ctx]
     */
     mount: function(container, ctx){
      try {
        const activeView = getActiveViewId()
        // Mount is called when activating the External Scripts view.
        // Host viewId may lag during activation, so do not hide on mount.
        logExternalDebug('mount', { activeView, visible: true, reason: 'activate' })
        setExternalScriptsDisplay(true)
      } catch(_) {}
      renderExternalUnified(ctx)
      try {
        if (performance.mark && performance.measure) {
          performance.mark('external:render:end')
          performance.measure('external:render', 'external:render:start', 'external:render:end')
        }
      } catch (_) {}
      if (externalScriptsMounted) return;
      externalScriptsMounted = true;
    },
    /**
     * @param {ModuleContext} [ctx]
     */
    update: function(ctx){
      const activeView = getActiveViewId();
      const visible = activeView === 'external-scripts';
      logExternalDebug('update', { activeView, visible });
      setExternalScriptsDisplay(visible);
      if (!visible && typeof sidebarUtils?.clearViewPrelude === 'function') {
        sidebarUtils.clearViewPrelude('external-scripts');
      }
      renderExternalUnified(ctx);
    },
    unmount: function(){
      externalScriptsMounted = false;
      if (typeof sidebarUtils?.clearViewPrelude === 'function') {
        sidebarUtils.clearViewPrelude('external-scripts');
      }
    }
  };
})();

(function registerExternalScriptsSlot() {
  if (typeof window === 'undefined') return;
  const registerTreeSlotFn = window.MacroSidebarUtils?.registerTreeSlot;
  if (typeof registerTreeSlotFn !== 'function') {
    console.warn('[ExternalScriptsModule] Shared tree-slot helper missing; registration skipped');
    return;
  }

  const sidebarUtils = window.MacroSidebarUtils || {};
  const ensureNativeWheel = typeof sidebarUtils.ensureNativeWheel === 'function'
    ? (container) => {
        try {
          sidebarUtils.ensureNativeWheel(container);
        } catch (error) {
          console.warn('[ExternalScriptsModule] ensureNativeWheel failed', error?.message || error);
        }
      }
    : () => {};

  const hasImportedContent = () => true; // Keep External Scripts visible regardless of content

  const slotFactory = () => ({
    mount: (domRefs, context) => {
      try {
        const container = domRefs?.container || document.getElementById('external-scripts-children');
        window.ModuleViews?.['external-scripts']?.mount?.(container, context);
        ensureNativeWheel(container);
      } catch (error) {
        console.error('[ExternalScriptsModule] Failed to mount slot', error);
      }
    },
    update: (context) => {
      try {
        window.ModuleViews?.['external-scripts']?.update?.(context);
        const container = document.getElementById('external-scripts-children') || document.querySelector('[data-tree-slot-container="external-scripts"]');
        ensureNativeWheel(container);
      } catch (error) {
        console.error('[ExternalScriptsModule] Failed to update slot', error);
      }
    },
    unmount: (domRefs) => {
      try {
        window.ModuleViews?.['external-scripts']?.unmount?.(domRefs?.container);
      } catch (error) {
        console.error('[ExternalScriptsModule] Failed to unmount slot', error);
      }
    }
  });

  try {
    registerTreeSlotFn({
      id: 'external-scripts',
      priority: 100,
      activateOnView: ['external-scripts'],
      getPresence: () => ({ hasContent: true }),
      factory: slotFactory,
      afterRegister: () => {
        const updater = window.MacroSidebarUtils?.updateSlotMetadata;
        if (typeof updater === 'function') {
          updater('external-scripts', { pluginState: window.pluginState });
        }
      }
    });
  } catch (error) {
    console.error('[ExternalScriptsModule] Tree slot registration failed', error);
  }
})();

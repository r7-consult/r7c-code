// DO NOT wrap onItemClick multiple times; guard re-entry for stability
(function () {
  if (typeof window !== 'undefined' && window.__TabBarHandle) {
    try { window.__TabBarHandle.start() } catch (_) {}
    return
  }

  const state = {
    tabs: [], // { key, type, guid?, index? }
    activeKey: null,
    previewKey: null,
  };
  let previewEnabled = false;
  const PREVIEW_STORAGE_KEY = 'tab_preview_enabled';
  try { previewEnabled = localStorage.getItem(PREVIEW_STORAGE_KEY) === 'true'; } catch(_) {}
  const STORAGE_KEY = 'macros_tab_state_v1';
  let restoring = false;
  let restoredOnce = false;
  let started = false
  let readyListener = null
  let domReadyListenerBound = false
  let api = null
  let chordTimer = null;
  let chordK = false;
  let shortcutsHandler = null;

  const TYPE_PREFIX = {
    'user': '✏️',
    'example': '📘',
    'external-vba': '🔷',
    'document-js': '📜',
    'external-js': '📜',
    'examples-report': '📊'
  };

  function normalizeDescriptor(inputTypeOrDescriptor, maybeIndex) {
    if (inputTypeOrDescriptor && typeof inputTypeOrDescriptor === 'object' && !Array.isArray(inputTypeOrDescriptor)) {
      const clone = { ...inputTypeOrDescriptor };
      if (typeof clone.type !== 'string') clone.type = 'user';
      if ('index' in clone && clone.index != null) clone.index = Number(clone.index);
      return clone;
    }
    return {
      type: typeof inputTypeOrDescriptor === 'string' ? inputTypeOrDescriptor : 'user',
      index: maybeIndex != null ? Number(maybeIndex) : null
    };
  }

  function ensureUserIdentifier(descriptor) {
    const ps = window.pluginState;
    let guid = typeof descriptor.guid === 'string' ? descriptor.guid.trim() : '';
    let index = Number.isFinite(descriptor.index) ? descriptor.index : -1;
    if (ps && typeof ps.getMacroIndexByGuid === 'function') {
      if (guid) {
        const resolved = ps.getMacroIndexByGuid(guid);
        if (Number.isInteger(resolved) && resolved >= 0) {
          index = resolved;
        } else {
          guid = '';
        }
      }
      if (!guid && Number.isInteger(index) && index >= 0) {
        const macros = ps.getUserMacros?.() || [];
        const macro = macros[index];
        if (macro?.guid) {
          guid = macro.guid;
          const resolved = ps.getMacroIndexByGuid(guid);
          if (Number.isInteger(resolved) && resolved >= 0) {
            index = resolved;
          }
        }
      }
    } else {
      if (!Number.isInteger(index)) index = -1;
    }
    return { guid: guid || null, index };
  }

  function buildTabKey(descriptor) {
    const type = descriptor.type;
    if (type === 'user') {
      if (descriptor.guid) return `user:${descriptor.guid}`;
      if (Number.isInteger(descriptor.index)) return `user:index:${descriptor.index}`;
      return `user:temp:${Date.now().toString(36)}`;
    }
    if (descriptor.guid) return `${type}:${descriptor.guid}`;
    if (Number.isInteger(descriptor.index)) return `${type}:${descriptor.index}`;
    return `${type}:temp:${Date.now().toString(36)}`;
  }

  function resolveUserIndex(tab) {
    const ps = window.pluginState;
    if (ps && typeof ps.getMacroIndexByGuid === 'function' && tab?.guid) {
      const idx = ps.getMacroIndexByGuid(tab.guid);
      if (Number.isInteger(idx) && idx >= 0) return idx;
    }
    if (Number.isInteger(tab?.index)) return tab.index;
    return -1;
  }


  function computeDigest(value) {
    if (typeof value !== 'string' || !value.length) return 'empty';
    let hash = 0;
    for (let i = 0; i < value.length; i++) {
      hash = ((hash << 5) - hash) + value.charCodeAt(i);
      hash |= 0; // Convert to 32bit integer
    }
    return `h${(hash >>> 0).toString(16)}`;
  }

  function teardownCompareView(options = {}) {
    const { clearDecorations = false } = options;
    try {
      const wrap = document.getElementById('editorWrapper');
      if (wrap && wrap.classList.contains('split-vertical')) {
        window.splitEditorsVerticalToggle && window.splitEditorsVerticalToggle();
      }
    } catch (_) {}

    try {
      const leftLabel = document.getElementById('compare-label-left'); if (leftLabel) leftLabel.style.display = 'none';
      const rightLabel = document.getElementById('compare-label-right'); if (rightLabel) rightLabel.style.display = 'none';
    } catch (_) {}

    try {
      if (window.__compareDecs) {
        if (clearDecorations) {
          try {
            const main = window.monacoEditorManager?.getEditor?.();
            if (main && Array.isArray(window.__compareDecs.left) && window.__compareDecs.left.length) {
              main.deltaDecorations(window.__compareDecs.left, []);
            }
          } catch (_) {}
          try {
            const right = typeof window.getSplitRightEditor === 'function' ? window.getSplitRightEditor() : null;
            if (right && Array.isArray(window.__compareDecs.right) && window.__compareDecs.right.length) {
              right.deltaDecorations(window.__compareDecs.right, []);
            }
          } catch (_) {}
        }
        window.__compareDecs.left = [];
        window.__compareDecs.right = [];
      }
    } catch (_) {}

    try {
      if (window.__compareModels) {
        try { window.__compareModels.leftModel?.dispose?.(); } catch (_) {}
        try { window.__compareModels.rightModel?.dispose?.(); } catch (_) {}
        window.__compareModels = null;
      }
    } catch (_) {}

    window.__compareState = null;
  }

  function clearEditorContent(reason) {
    try {
      if (window.macroDocumentService && typeof window.macroDocumentService.clearActiveMacro === 'function') {
        window.macroDocumentService.clearActiveMacro({ reason });
      } else {
        const main = window.monacoEditorManager?.getEditor?.();
        if (window.monaco && main) {
          const emptyModel = window.monaco.editor.createModel('', 'javascript');
          main.setModel(emptyModel);
        }
      }

      // Belt-and-suspenders: after microtask, if no tabs remain, force-blank current model
      // to avoid any late rebind leaving previous code visible.
      setTimeout(() => {
        try {
          if (Array.isArray(state.tabs) && state.tabs.length === 0) {
            const ed = window.monacoEditorManager?.getEditor?.();
            if (ed && window.monaco?.editor?.createModel && typeof ed.setModel === 'function') {
              const empty = window.monaco.editor.createModel('', 'plaintext');
              // Suppress persistence while switching to scratch
              const prev = window.__suppressEditorPersistence;
              window.__suppressEditorPersistence = true;
              try { ed.setModel(empty); } finally { window.__suppressEditorPersistence = prev; }
            }
          }
        } catch (_) {}
      }, 0);
    } catch (_) {}
  }

  function resetCurrentMacro() {
    try { window.pluginState?.setCurrentMacro?.(-1); } catch (_) {}
  }

  function titleOf(tab) {
    try {
      const ps = window.pluginState;
      if (!ps) return `${TYPE_PREFIX[tab.type]||''} ${tab.type}`;
      let isDirty = false;
      if (tab.type === 'user') {
        // Primary check: compare against onStart snapshot
        isDirty = isUserDirty(tab);
        // Also respect per-macro dirty flag maintained by PluginState
        try {
          const macros = ps.getUserMacros?.() || [];
          const idx = resolveUserIndex(tab);
          const macro = (idx >= 0 && idx < macros.length) ? macros[idx] : null;
          if (macro && typeof macro.isDirty === 'boolean' && macro.isDirty) {
            isDirty = true;
          }
        } catch (_) {}
        // Additional check: if the active editor buffer has unsaved changes for
        // this macro, treat it as dirty even if onStart is missing or equal.
        try {
          const snapshot = ps.getState?.() || null;
          const editorDirty = !!snapshot?.editor?.hasUnsavedChanges;
          const currentIndex = Number.isInteger(snapshot?.userMacros?.current)
            ? snapshot.userMacros.current
            : -1;
          const idx = resolveUserIndex(tab);
          if (editorDirty && idx >= 0 && idx === currentIndex) {
            isDirty = true;
          }
        } catch (_) {}
      }
      const dirtyDot = isDirty ? ' ●' : '';
      switch (tab.type) {
        case 'user': {
          const arr = ps.getUserMacros() || [];
          const idx = resolveUserIndex(tab);
          if (idx >= 0 && idx < arr.length) tab.index = idx;
          const macro = idx >= 0 ? arr[idx] : null;
          const name = macro?.name || (idx >= 0 ? `Macro ${idx + 1}` : `Macro`);
          return `${TYPE_PREFIX[tab.type]} ${name}${dirtyDot}`;
        }
        case 'example': {
          const ex = ps.getExamples() || [];
          const name = ex[tab.index]?.name || `Example ${tab.index+1}`;
          return `${TYPE_PREFIX[tab.type]} ${name}`;
        }
        case 'external-vba': {
          const arr = ps.getImportedMacrosByType('external-vba') || [];
          const it = arr[tab.index];
          const name = it?.name || it?.fileName || `VBA ${tab.index+1}`;
          return `${TYPE_PREFIX[tab.type]} ${name}`;
        }
        case 'document-js': {
          const arr = ps.getImportedMacrosByType('document-js') || [];
          const name = arr[tab.index]?.name || `JS ${tab.index+1}`;
          return `${TYPE_PREFIX[tab.type]} ${name}`;
        }
        case 'examples-report': {
          const base = tab.label || `Examples batch-${tab.guid || tab.index + 1}`;
          return `${TYPE_PREFIX[tab.type] || ''} ${base}`;
        }
        case 'external-js': {
          const arr = ps.getImportedMacrosByType('external-js') || [];
          const it = arr[tab.index];
          const name = it?.name || it?.fileName || `JS ${tab.index+1}`;
          return `${TYPE_PREFIX[tab.type]} ${name}`;
        }
        default:
          return `${tab.type} ${tab.index+1}`;
      }
    } catch(_) {
      return `${tab.type} ${tab.index+1}`;
    }
  }

  function isUserDirty(tab) {
    try {
      const ps = window.pluginState; if (!ps) return false;
      const current = ps.getUserMacros() || [];
      const onStart = (ps.getState()?.userMacros?.onStart) || [];
      const index = resolveUserIndex(tab);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return false;
      tab.index = index;
      const cur = current[index]; if (!cur) return false;
      const guid = cur.guid;
      let base = null;
      if (guid) base = onStart.find(m => m.guid === guid) || null;
      if (!base) base = onStart[index] || null;
      // If macro did not exist in the initial onStart snapshot (e.g. created
      // after plugin load or via conversion), it should be treated as dirty
      // until the next successful save.
      if (!base) return true;
      // Consider dirty if code value differs
      return String(cur.value || '') !== String(base.value || '');
    } catch(_) { return false; }
  }

  async function activate(tab) {
    if (!tab) return;
    state.activeKey = tab.key;
    const logContext = { type: tab.type, index: tab.index, guid: tab.guid || null, key: tab.key };
    try { window.debug?.info?.('TabBar', 'activate:start', logContext); } catch (_) {}
    window.LogService?.logInfo?.('TabBar', 'Tab activation started', logContext);
    // Prevent tab stickbacks from re-triggering openObject in handlers
    window.__suppressTabStick = true;
    const previousSnapshotFlag = typeof window !== 'undefined' ? window.__suppressMacroSnapshot : undefined;
    if (typeof window !== 'undefined') {
      window.__suppressMacroSnapshot = true;
    }
    let maybePromise = null;
    let userIndex = -1; // Declare at function scope for fallback path
    try {
      try {
        userIndex = tab.type === 'user' ? resolveUserIndex(tab) : -1;
        if (tab.type === 'user' && userIndex >= 0) tab.index = userIndex;
        logContext.index = tab.index;
        logContext.guid = tab.guid || null;
        switch (tab.type) {
          case 'user': {
            const handlerPayload = tab.guid
              ? { guid: tab.guid, index: userIndex }
              : userIndex;
            if (typeof window.macroTreeManager?.handleItemClick === 'function') {
              maybePromise = window.macroTreeManager.handleItemClick(handlerPayload, true);
            } else if (typeof window.onItemClick === 'function') {
              maybePromise = window.onItemClick(handlerPayload, true);
            } else if (userIndex >= 0) {
              window.pluginState?.setCurrentMacro?.(userIndex);
            }
            break;
          }
          case 'example':
            if (typeof window.handleExampleClick === 'function') {
              maybePromise = window.handleExampleClick(tab.index);
            }
            break;
          case 'external-vba':
            if (typeof window.viewExternalVBAMacro === 'function') {
              maybePromise = window.viewExternalVBAMacro(tab.index);
            }
            break;
          case 'document-js':
            if (typeof window.viewDocumentJSMacro === 'function') {
              maybePromise = window.viewDocumentJSMacro(tab.index);
            }
            break;
          case 'external-js':
            if (typeof window.viewExternalJSMacro === 'function') {
              maybePromise = window.viewExternalJSMacro(tab.index);
            }
            break;
          case 'examples-report': {
            try {
              const editor = window.monacoEditorManager?.getEditor?.() ||
                (window.editor && typeof window.editor.getEditor === 'function'
                  ? window.editor.getEditor()
                  : window.editor);
              const content = typeof tab.reportContent === 'string' ? tab.reportContent : '';
              if (editor && typeof editor.setValue === 'function') {
                window.isDisable = true;
                const prevPersist = typeof window !== 'undefined' ? window.__suppressEditorPersistence : undefined;
                if (typeof window !== 'undefined') {
                  window.__suppressEditorPersistence = true;
                }
                try {
                  if (typeof editor.updateOptions === 'function') {
                    try { editor.updateOptions({ readOnly: true }); } catch (_) {}
                  }
                  editor.setValue(content || '', -1);
                } finally {
                  if (typeof window !== 'undefined') {
                    window.__suppressEditorPersistence = prevPersist;
                  }
                  window.isDisable = false;
                }
              }
            } catch (err) {
              console.warn('[TabBar] Failed to activate examples-report tab', err);
              window.LogService?.logWarn?.('TabBar', 'Failed to activate examples-report tab', { ...logContext, message: err?.message || String(err) });
            }
            break;
          }
        }
      } catch (error) {
        console.warn('[TabBar] Primary activation handler failed', error);
        window.LogService?.logWarn?.('TabBar', 'Primary activation handler failed', { ...logContext, message: error?.message || String(error) });
      }

      if (maybePromise && typeof maybePromise.then === 'function') {
        try {
          await maybePromise;
        } catch (error) {
          console.warn('[TabBar] activate selection promise rejected', error);
          window.LogService?.logWarn?.('TabBar', 'Activation promise rejected', { ...logContext, message: error?.message || String(error) });
        }
      }

      // TASK-103: Feature flag check for tab focus fix
      let task103Enabled = false
      try {
        const svc = window.featureFlagService ||
          (typeof window.FeatureFlagService === 'function'
            ? (window.featureFlagService = new window.FeatureFlagService())
            : null)
        task103Enabled = !!svc?.isEnabled?.('TASK_103_TAB_FIX_ENABLED')
      } catch (_) {}

      if (task103Enabled || tab.type === 'examples-report') {
        // NEW BEHAVIOR: Skip fallback path (Phase 1 fix active)
        window.debug?.debug?.('TabBar', 'activate:task103Enabled', { ...logContext, fallbackSkipped: true });
        window.LogService?.logDebug?.('TabBar', 'TASK-103 fix enabled, skipping fallback path', logContext);
      } else {
        // OLD BEHAVIOR: Fallback path (for users not in rollout)
        // Fallback: ensure editor shows selected content even if handlers above were missing
        try {
          const editor = window.monacoEditorManager?.getEditor?.() ||
            (window.editor && typeof window.editor.getEditor === 'function'
              ? window.editor.getEditor()
              : window.editor);
          const ps = window.pluginState;
          if (editor && ps) {
            let handledByDocuments = false;
            if (tab.type === 'user' && userIndex >= 0 && window.macroDocumentService && typeof window.macroDocumentService.setActiveUserMacro === 'function') {
              window.macroDocumentService.setActiveUserMacro(userIndex, { focus: true });
              handledByDocuments = true;
              window.debug?.debug?.('TabBar', 'activate:macroDocumentServiceApplied', logContext);
              window.LogService?.logDebug?.('TabBar', 'Macro document service applied for fallback', logContext);
            }

          if (!handledByDocuments) {
            let rawValue = null;
            switch (tab.type) {
              case 'user': {
                const macros = ps.getUserMacros?.() || [];
                const macro = userIndex >= 0 ? macros[userIndex] : null;
                if (macro) rawValue = macro.value;
                break;
              }
              case 'example': {
                const examples = ps.getExamples?.() || [];
                const example = examples[tab.index];
                if (example) rawValue = example.value;
                break;
              }
              case 'document-js': {
                const docJs = ps.getImportedMacrosByType?.('document-js') || [];
                const item = docJs[tab.index];
                if (item) rawValue = item.value;
                break;
              }
              case 'external-js': {
                const extJs = ps.getImportedMacrosByType?.('external-js') || [];
                const item = extJs[tab.index];
                if (item) rawValue = item.value;
                break;
              }
              case 'external-vba': {
                const extVba = ps.getImportedMacrosByType?.('external-vba') || [];
                const item = extVba[tab.index];
                if (item) rawValue = item.value;
                break;
              }
            }
            const hasStringValue = typeof rawValue === 'string';
            const finalValue = hasStringValue ? rawValue : '';
            if (typeof editor.clearReadOnlyMode === 'function' && tab.type !== 'external-vba') {
              try { editor.clearReadOnlyMode(); } catch (_) {}
            }
            if (typeof editor.setValue === 'function') {
              window.isDisable = true;
              try {
                editor.setValue(finalValue, -1);
              } finally {
                window.isDisable = false;
              }
              const digest = computeDigest(finalValue);
              const metrics = {
                ...logContext,
                editorType: editor === window.editor ? 'manager' : 'native',
                contentLength: finalValue.length,
                hadStringValue: hasStringValue,
                digest,
                preview: finalValue.slice(0, 80)
              };
              window.debug?.debug?.('TabBar', 'activate:fallbackApplied', metrics);
              window.LogService?.logDebug?.('TabBar', 'Fallback editor sync applied', metrics);

              // Verify editor content matches requested value; if not, force sync on native instance
              try {
                const nativeEditor = window.monacoEditorManager?.getEditor?.();
                const getValueCandidate = typeof editor.getValue === 'function'
                  ? editor.getValue.bind(editor)
                  : null;
                const currentValue = getValueCandidate ? getValueCandidate() : nativeEditor?.getValue?.();
                if (typeof currentValue !== 'string') {
                  window.LogService?.logWarn?.('TabBar', 'Unable to verify editor content after fallback', { ...metrics, reason: 'no-getValue' });
                } else if (currentValue !== finalValue && nativeEditor && typeof nativeEditor.setValue === 'function') {
                  const displayedMetrics = {
                    ...metrics,
                    displayedLength: currentValue.length,
                    displayedDigest: computeDigest(currentValue),
                    displayedPreview: currentValue.slice(0, 80)
                  };
                  window.debug?.warn?.('TabBar', 'activate:fallbackVerifyMismatch', displayedMetrics);
                  window.LogService?.logWarn?.('TabBar', 'Editor content mismatch detected; forcing native sync', displayedMetrics);
                  window.isDisable = true;
                  try {
                    nativeEditor.setValue(finalValue);
                  } finally {
                    window.isDisable = false;
                  }
                }
              } catch (verifyError) {
                window.LogService?.logError?.('TabBar', 'Editor content verification failed', verifyError, {
                  ...metrics,
                  message: verifyError?.message || String(verifyError)
                });
              }
            } else {
              const warnPayload = { ...logContext, reason: 'setValue-missing' };
              window.debug?.warn?.('TabBar', 'activate:fallbackMissingSetValue', warnPayload);
              window.LogService?.logWarn?.('TabBar', 'Fallback skipped - editor missing setValue', warnPayload);
            }
          }
        } else {
          const reason = { ...logContext, hasEditor: !!editor, hasState: !!ps };
          window.debug?.warn?.('TabBar', 'activate:fallbackSkipped', reason);
          window.LogService?.logWarn?.('TabBar', 'Skipping fallback sync', reason);
        }
      } catch (error) {
        console.warn('[TabBar] Failed to synchronize editor content for tab switch', error);
        window.LogService?.logError?.('TabBar', 'Fallback editor sync failed', error, logContext);
      }
      } // End of OLD BEHAVIOR else block (TASK-103)
    } finally {
      window.__suppressTabStick = false;
      if (typeof window !== 'undefined') {
        window.__suppressMacroSnapshot = previousSnapshotFlag;
      }
    }

    render();
    try { window.breadcrumb?.update?.(); } catch(_) {}

    try {
      const pending = typeof window !== 'undefined' ? window.__pendingSearchReveal : null;
      if (pending && pending.type === tab.type) {
        const ps = window.pluginState;
        let currentIndex = -1;
        if (tab.type === 'user') {
          currentIndex = resolveUserIndex(tab);
        } else {
          currentIndex = Number.isInteger(tab.index) ? tab.index : -1;
        }
        const indexMatches = Number.isInteger(pending.index) && pending.index === currentIndex;
        const guidMatches = pending.guid && tab.guid && pending.guid === tab.guid;
        if (indexMatches || guidMatches) {
            const editor = window.monacoEditorManager?.getEditor?.() ||
              (window.editor && typeof window.editor.getEditor === 'function'
                ? window.editor.getEditor()
                : window.editor);
          if (editor && window.monaco) {
            const lineNumber = typeof pending.line === 'number' ? pending.line : 1;
            const column = typeof pending.column === 'number' ? pending.column : 1;
            try {
              editor.revealPositionInCenter({ lineNumber, column });
              editor.setPosition({ lineNumber, column });
              editor.focus();
            } catch (_) {}
          }
          window.__pendingSearchReveal = null;
        }
      }
    } catch (_) {}

    try { window.debug?.info?.('TabBar', 'activate:complete', logContext); } catch (_) {}
    window.LogService?.logInfo?.('TabBar', 'Tab activation completed', logContext);
  }

  function openObject(typeOrDescriptor, maybeIndex) {
    const descriptor = normalizeDescriptor(typeOrDescriptor, maybeIndex);
    if (!descriptor || !descriptor.type) return null;
    if (descriptor.type === 'user') {
      const resolved = ensureUserIdentifier(descriptor);
      descriptor.guid = resolved.guid;
      descriptor.index = resolved.index;
    } else if (!Number.isInteger(descriptor.index)) {
      descriptor.index = Number.isFinite(descriptor.index) ? Number(descriptor.index) : -1;
    }
    const key = buildTabKey(descriptor);

    // Deduplicate: find existing tab by either GUID or index canonical keys
    let tab = null;
    try {
      if (descriptor.type === 'user') {
        const idx = Number.isInteger(descriptor.index) ? descriptor.index : -1;
        let guid = descriptor.guid || null;
        try {
          if (!guid && idx >= 0) {
            const ps = window.pluginState;
            const mm = Array.isArray(ps?.getUserMacros?.()) ? ps.getUserMacros() : [];
            const m = mm[idx];
            if (m?.guid) guid = m.guid;
          }
        } catch (_) {}
        const candidates = [];
        if (guid) candidates.push(`user:${guid}`);
        if (Number.isInteger(idx) && idx >= 0) candidates.push(`user:index:${idx}`);
        tab = state.tabs.find(t => candidates.includes(t.key));
        // If found by index and we now know GUID, normalize to GUID key
        if (tab && guid && tab.key !== `user:${guid}`) {
          tab.guid = guid;
          tab.key = `user:${guid}`;
        }
      }
    } catch (_) {}

    if (!tab) {
      tab = state.tabs.find(t => t.key === key);
    }
    if (!tab) {
      if (!restoring && previewEnabled && state.previewKey) {
        const prevIdx = state.tabs.findIndex(t => t.key === state.previewKey);
        const prevTab = state.tabs[prevIdx];
        const safeToReplace = !prevTab || prevTab.type !== 'user' || !isUserDirty(prevTab);
        if (prevIdx !== -1 && safeToReplace) {
          tab = {
            key,
            type: descriptor.type,
            index: descriptor.index,
            guid: descriptor.guid || null,
            label: descriptor.label || null,
            reportId: descriptor.reportId || null,
            reportStatus: descriptor.reportStatus || null,
            reportContent: descriptor.reportContent || null
          };
          state.tabs[prevIdx] = tab;
          state.previewKey = key;
        }
      }
      if (!tab) {
        tab = {
          key,
          type: descriptor.type,
          index: descriptor.index,
          guid: descriptor.guid || null,
          label: descriptor.label || null,
          reportId: descriptor.reportId || null,
          reportStatus: descriptor.reportStatus || null,
          reportContent: descriptor.reportContent || null
        };
        state.tabs.push(tab);
        if (!restoring && previewEnabled) state.previewKey = key;
      }
    } else {
      tab.index = descriptor.index;
      if (descriptor.guid) tab.guid = descriptor.guid;
      if (Object.prototype.hasOwnProperty.call(descriptor, 'label')) tab.label = descriptor.label;
      if (Object.prototype.hasOwnProperty.call(descriptor, 'reportId')) tab.reportId = descriptor.reportId;
      if (Object.prototype.hasOwnProperty.call(descriptor, 'reportStatus')) tab.reportStatus = descriptor.reportStatus;
      if (Object.prototype.hasOwnProperty.call(descriptor, 'reportContent')) tab.reportContent = descriptor.reportContent;
    }
    void activate(tab);
    return tab;
  }

  // Backwards compat
  function openMacro(index) { openObject('user', index); }

  function closeByKey(key) {
    // If compare mode is active and this tab is part of the pair, close buddy and fully tear down compare
    try {
      const cs = window.__compareState;
      if (cs && (cs.leftKey === key || cs.rightKey === key)) {
        const otherKey = cs.leftKey === key ? cs.rightKey : cs.leftKey;
        // Compute indices before removal to select a sensible next tab
        const posA = state.tabs.findIndex(t => t.key === key);
        const posB = state.tabs.findIndex(t => t.key === otherKey);
        const pivot = Math.min(posA === -1 ? Infinity : posA, posB === -1 ? Infinity : posB);
        // Remove both tabs from state
        const idxA = state.tabs.findIndex(t => t.key === key);
        if (idxA !== -1) state.tabs.splice(idxA, 1);
        const idxB = state.tabs.findIndex(t => t.key === otherKey);
        if (idxB !== -1) state.tabs.splice(idxB, 1);

        teardownCompareView({ clearDecorations: true });

        // Select a neighbor tab if any remain; otherwise clear editor
        const next = state.tabs[pivot] || state.tabs[pivot - 1] || state.tabs[0] || null;
        if (next) {
          void activate(next);
        } else {
          state.activeKey = null;
          state.previewKey = null;
          render();
          clearEditorContent('tabBar:compareClose');
          resetCurrentMacro();
        }
        return;
      }
    } catch(_) {}
    // Always ensure split compare view is closed when closing any tab
    teardownCompareView();
    const pos = state.tabs.findIndex(t => t.key === key);
    if (pos === -1) return;
    const wasActive = state.activeKey === key;
    state.tabs.splice(pos, 1);
    if (wasActive) {
      const next = state.tabs[pos] || state.tabs[pos-1] || null;
      if (next) {
        void activate(next);
      } else {
        state.activeKey = null;
        state.previewKey = null;
        render();
        resetCurrentMacro();
        clearEditorContent('tabBar:closeActive');
      }
    } else {
      render();
    }
  }

  function render() {
    const container = document.getElementById('tab-bar');
    if (!container) return;
    window.TestId?.setTestId?.(container, 'editor-tab-bar');
    // Filter tabs only if PluginState is ready (avoid dropping during early init)
    try {
      const ps = window.pluginState;
      if (ps && !restoring) {
        state.tabs = state.tabs.filter(t => {
          try {
            switch (t.type) {
              case 'user': {
                const macros = ps.getUserMacros?.() || [];
                const idx = resolveUserIndex(t);
                if (!Number.isInteger(idx) || idx < 0 || idx >= macros.length) return false;
                t.index = idx;
                const macroGuid = macros[idx]?.guid;
                if (macroGuid && t.guid !== macroGuid) {
                  const previousKey = t.key;
                  t.guid = macroGuid;
                  const desiredKey = buildTabKey({ type: t.type, guid: t.guid, index: idx });
                  if (desiredKey && desiredKey !== previousKey) {
                    const duplicate = state.tabs.some(other => other !== t && other.key === desiredKey);
                    if (!duplicate) {
                      t.key = desiredKey;
                      if (state.activeKey === previousKey) state.activeKey = desiredKey;
                      if (state.previewKey === previousKey) state.previewKey = desiredKey;
                    }
                  }
                }
                return true;
              }
              case 'example': return !!(ps.getExamples()?.[t.index]);
              case 'external-vba': return !!(ps.getImportedMacrosByType('external-vba')?.[t.index]);
              case 'document-js': return !!(ps.getImportedMacrosByType('document-js')?.[t.index]);
              case 'external-js': return !!(ps.getImportedMacrosByType('external-js')?.[t.index]);
              default: return true;
            }
          } catch (_) { return true; }
        });
      }
    } catch(_) {}

    // Final de-duplication pass (e.g., when GUID becomes known later)
    try { dedupeTabs(); } catch (_) {}

    container.innerHTML = '';
    const frag = document.createDocumentFragment();
    state.tabs.forEach((t) => {
      const tab = document.createElement('div');
      const active = state.activeKey === t.key;
      tab.className = 'vscode-tab' + (active ? ' active' : '');
      const tabKey = window.TestId?.toKebab?.(t.key) || 'tab';
      window.TestId?.setTestId?.(tab, `editor-tab-item-${tabKey}`);
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(active));
      tab.dataset.key = t.key;
      tab.setAttribute('draggable', 'true');
      const title = document.createElement('span');
      title.className = 'tab-title';
      window.TestId?.setTestId?.(title, `editor-tab-title-${tabKey}`);
      title.textContent = titleOf(t);
      const closeBtn = document.createElement('span');
      closeBtn.className = 'tab-close';
      window.TestId?.setTestId?.(closeBtn, `editor-tab-close-btn-${tabKey}`);
      closeBtn.title = 'Close';
      closeBtn.textContent = '✕';
      closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closeByKey(t.key); });
      tab.addEventListener('click', () => { void activate(t); });
      // Drag & drop reordering
      tab.addEventListener('dragstart', (e) => {
        try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/tab-key', t.key); } catch(_) {}
        tab.classList.add('dragging');
      });
      tab.addEventListener('dragend', () => { tab.classList.remove('dragging'); });
      tab.addEventListener('dragover', (e) => { e.preventDefault(); try { e.dataTransfer.dropEffect = 'move'; } catch(_) {} });
      tab.addEventListener('drop', (e) => {
        e.preventDefault();
        let srcKey = '';
        try { srcKey = e.dataTransfer.getData('text/tab-key'); } catch(_) {}
        if (!srcKey) return;
        const srcIndex = state.tabs.findIndex(tt => tt.key === srcKey);
        const dstIndex = state.tabs.findIndex(tt => tt.key === t.key);
        if (srcIndex === -1 || dstIndex === -1 || srcIndex === dstIndex) return;
        // Determine before/after by mouse position
        const rect = tab.getBoundingClientRect();
        const after = e.clientX > rect.left + rect.width / 2;
        const insertIndex = dstIndex + (after ? 1 : 0);
        const [moved] = state.tabs.splice(srcIndex, 1);
        const finalIndex = srcIndex < insertIndex ? insertIndex - 1 : insertIndex;
        state.tabs.splice(finalIndex, 0, moved);
        render();
      });
      // Middle-click to close (auxclick: button 1)
      tab.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); closeByKey(t.key); } });
      // Context menu (right-click)
      tab.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showContextMenuForTab(e, t.key);
      });
      tab.appendChild(title);
      tab.appendChild(closeBtn);
      frag.appendChild(tab);
    });
    container.appendChild(frag);
    persist();
  }

  function dedupeTabs() {
    const ps = window.pluginState;
    const next = [];
    const map = new Map(); // canonicalKey -> index in next
    const toCanonical = (t) => {
      if (t.type !== 'user') return t.key;
      let guid = t.guid || null;
      let idx = resolveUserIndex(t);
      if (!guid && ps && Array.isArray(ps.getUserMacros?.())) {
        try { const m = ps.getUserMacros()[idx]; if (m?.guid) guid = m.guid; } catch (_) {}
      }
      if (guid) return `user:${guid}`;
      if (Number.isInteger(idx) && idx >= 0) return `user:index:${idx}`;
      return t.key;
    };
    for (const t of state.tabs) {
      const canon = toCanonical(t);
      if (!map.has(canon)) {
        map.set(canon, next.length);
        // Normalize key to canonical if more stable (prefer GUID)
        if (canon.startsWith('user:') && canon !== t.key) {
          if (canon.includes(':') && !canon.includes('index:')) {
            t.key = canon;
            const parts = canon.split(':');
            if (parts.length === 2) t.guid = parts[1];
          }
        }
        next.push(t);
      } else {
        const existing = next[map.get(canon)];
        // Prefer one with GUID info
        if (!existing.guid && t.guid) {
          existing.guid = t.guid;
          existing.key = canon;
        }
        // Keep earlier ordering; drop duplicate
      }
    }
    state.tabs = next;
  }

  function showContextMenuForTab(ev, key) {
    try {
      // Remove existing
      document.querySelectorAll('.explorer-context-menu').forEach(m => m.remove());
      const menu = document.createElement('div');
      menu.className = 'explorer-context-menu';
      const x = ev.clientX, y = ev.clientY;
      menu.style.left = x + 'px';
      menu.style.top = y + 'px';
      const previewMark = previewEnabled ? '✓ ' : '';
      const tab = state.tabs.find(t => t.key === key) || null;
      const type = tab?.type || null;
      let index = -1;
      if (type === 'user') {
        index = resolveUserIndex(tab);
        if (index >= 0) tab.index = index;
      } else if (Number.isInteger(tab?.index)) {
        index = tab.index;
      }

      // Build user/example/sqlite specific section
      let userSection = '';
      try {
        if (type === 'user' && index >= 0) {
          const macros = window.pluginState?.getUserMacros?.() || [];
          const isAuto = !!(macros[index]?.autostart);
          const autoLabel = isAuto ? 'Unmake autostart' : 'Make autostart';
          userSection = `
            <div class="menu-item" data-action="run-user">Run</div>
            <div class="menu-item" data-action="save">Save</div>
            <div class="menu-item" data-action="rename-user">Rename</div>
            <div class="menu-item" data-action="copy-user">Copy</div>
            <div class="menu-item" data-action="delete-user">Delete</div>
            <div class="menu-item" data-action="toggle-autostart">${autoLabel}</div>
            <div class="menu-item" data-action="sep" style="cursor:default;height:1px;margin:4px 0;background: var(--vscode-menu-sep,#3c3c3c);"></div>
          `;
        } else if (type === 'example' && index >= 0) {
          userSection = `
            <div class="menu-item" data-action="run-example">Run</div>
            <div class="menu-item" data-action="sep" style="cursor:default;height:1px;margin:4px 0;background: var(--vscode-menu-sep,#3c3c3c);"></div>
          `;
        }
      } catch(_) {}

      const pos = state.tabs.findIndex(tt => tt.key === key);
      const hasLeft = pos > 0;
      menu.innerHTML = `
        ${userSection}
        ${hasLeft ? '<div class="menu-item" data-action="compare-left">Compare with Left Tab</div>' : ''}
        <div class="menu-item" data-action="close">Close</div>
        <div class="menu-item" data-action="close-others">Close Others</div>
        <div class="menu-item" data-action="close-all">Close All</div>
        <div class="menu-item" data-action="close-saved">Close Saved</div>
        <div class="menu-item" data-action="toggle-preview">${previewMark}Enable Preview Editors</div>
        <div class="menu-item" data-action="split-vertical">Split Editor Vertically</div>
      `;
      menu.addEventListener('click', (e) => {
        const action = e.target?.getAttribute?.('data-action');
        if (!action) return;
        if (action === 'close') closeByKey(key);
        else if (action === 'close-others') closeOthersByKey(key);
        else if (action === 'close-all') closeAll();
        else if (action === 'close-saved') closeSaved();
        else if (action === 'toggle-preview') setPreviewEnabled(!previewEnabled);
        else if (action === 'split-vertical') { try { window.splitEditorsVerticalToggle && window.splitEditorsVerticalToggle(); } catch(_) {} }
        else if (action === 'run-user') { try { window.runMacro && window.runMacro(index); } catch(_) {} }
        else if (action === 'run-example') { try { window.runExample && window.runExample(index); } catch(_) {} }
        else if (action === 'save') { try { window.saveMacros && window.saveMacros(); } catch(_) {} }
        else if (action === 'delete-user') { try { window.macroManager?.deleteMacro?.(index).then(()=>{ closeByKey(key); }); } catch(_) {} }
        else if (action === 'rename-user') {
          try {
            if (typeof window.pluginState?.setCurrentMacro === 'function') {
              window.pluginState.setCurrentMacro(index);
            }
            if (typeof window.Content === 'object') {
              window.Content.current = index;
            }
          } catch (_) {}
          try { window.showRename && window.showRename(); } catch (_) {
            try { window.contextMenuManager?.handleRename?.(); } catch (err) {
              console.warn('[TabBar] Rename handler not available', err);
            }
          }
        }
        else if (action === 'copy-user') {
          try { window.macroManager?.copyMacro?.(index); } catch (err) { console.warn('[TabBar] Copy macro failed', err); }
        }
        else if (action === 'toggle-autostart') { try { window.macroManager?.toggleMacroAutostart?.(index); } catch(_) {} }
        else if (action === 'compare-left') { try { compareWithLeft(key); } catch(_) {} }
        menu.remove();
      });
      document.body.appendChild(menu);
      setTimeout(() => {
        document.addEventListener('click', function onDoc() {
          menu.remove();
          document.removeEventListener('click', onDoc);
        }, { once: true });
      }, 0);
    } catch(_) {}
  }

  async function compareWithLeft(key) {
    try {
      const pos = state.tabs.findIndex(tt => tt.key === key);
      if (pos <= 0) { alert('No tab on the left to compare.'); return; }
      const rightTab = state.tabs[pos];
      const leftTab = state.tabs[pos - 1];
      const supported = (t) => t && (t.type === 'user' || t.type === 'example');
      if (!supported(leftTab) || !supported(rightTab)) { alert('Compare supports User and Example tabs only.'); return; }

      const leftCode = getTabCode(leftTab);
      const rightCode = getTabCode(rightTab);

      // Record compare pair so any single close tears down both tabs and exits compare mode
      try {
        window.__compareState = { leftKey: leftTab.key, rightKey: rightTab.key };
      } catch(_) {}

      const wrapper = document.getElementById('editorWrapper');
      if (!wrapper.classList.contains('split-vertical')) {
        try { window.splitEditorsVerticalToggle && window.splitEditorsVerticalToggle(); } catch(_) {}
      }
      const main = window.monacoEditorManager?.getEditor?.();
      const right = window.getSplitRightEditor ? window.getSplitRightEditor() : null;
      if (!window.monaco || !main || !right) return;
      const leftModel = window.monaco.editor.createModel(leftCode, 'javascript');
      const rightModel = window.monaco.editor.createModel(rightCode, 'javascript');
      main.setModel(leftModel);
      right.setModel(rightModel);
      // Keep refs so we can dispose on teardown
      try { window.__compareModels = { leftModel, rightModel }; } catch(_) {}

      // Add/update compare labels above each editor with the corresponding tab titles
      try {
        const leftParent = document.getElementById('editor');
        const rightParent = document.getElementById('editorRight') || document.getElementById('editorWrapper');
        const leftLabelId = 'compare-label-left';
        const rightLabelId = 'compare-label-right';
        const ensure = (id, text, side, parent) => {
          let el = document.getElementById(id);
          if (!el) {
            el = document.createElement('div');
            el.id = id;
            el.className = 'compare-label ' + (side === 'right' ? 'right' : 'left');
            (parent || document.getElementById('editorWrapper')).appendChild(el);
          } else if (parent && el.parentElement !== parent) {
            try { el.parentElement.removeChild(el); } catch(_) {}
            parent.appendChild(el);
          }
          el.textContent = text;
          el.style.display = '';
        };
        if (leftParent) ensure(leftLabelId, getTabTitle(leftTab), 'left', leftParent);
        if (rightParent) ensure(rightLabelId, getTabTitle(rightTab), 'right', rightParent);
      } catch(_) {}

      // Highlight different lines (simple line-by-line compare)
      try {
        // Clear previous compare decorations
        window.__compareDecs = window.__compareDecs || { left: [], right: [] };
        if (window.__compareDecs.left.length) {
          try { main.deltaDecorations(window.__compareDecs.left, []); } catch(_) {}
        }
        if (window.__compareDecs.right.length) {
          try { right.deltaDecorations(window.__compareDecs.right, []); } catch(_) {}
        }

        const leftLines = leftModel.getLinesContent();
        const rightLines = rightModel.getLinesContent();
        const maxLen = Math.max(leftLines.length, rightLines.length);
        const leftDecs = [];
        const rightDecs = [];
        for (let i = 0; i < maxLen; i++) {
          const l = leftLines[i] ?? null;
          const r = rightLines[i] ?? null;
          if (l !== r) {
            if (l !== null) {
              leftDecs.push({ range: new window.monaco.Range(i+1, 1, i+1, 1), options: { isWholeLine: true, className: 'compare-diff-line' } });
            }
            if (r !== null) {
              rightDecs.push({ range: new window.monaco.Range(i+1, 1, i+1, 1), options: { isWholeLine: true, className: 'compare-diff-line' } });
            }
          }
        }
        window.__compareDecs.left = main.deltaDecorations([], leftDecs);
        window.__compareDecs.right = right.deltaDecorations([], rightDecs);
      } catch (e) {
        console.warn('[Compare] decoration failed:', e?.message || e);
      }
    } catch (e) { console.error('[Compare]', e); }
  }

  function getTabCode(tab) {
    try {
      const ps = window.pluginState;
      if (tab.type === 'user') {
        const macros = ps?.getUserMacros?.() || [];
        const idx = resolveUserIndex(tab);
        if (idx >= 0 && idx < macros.length) {
          tab.index = idx;
          return String(macros[idx]?.value || '');
        }
        return '';
      }
      if (tab.type === 'example') return String(ps?.getExamples?.()?.[tab.index]?.value || '');
    } catch(_) {}
    return '';
  }

  function getTabTitle(tab) {
    try {
      const ps = window.pluginState;
      if (tab.type === 'user') {
        const macros = ps?.getUserMacros?.() || [];
        const idx = resolveUserIndex(tab);
        if (idx >= 0 && idx < macros.length) {
          tab.index = idx;
          return String(macros[idx]?.name || `Macro ${idx + 1}`);
        }
        return String(tab.guid || 'Macro');
      }
      if (tab.type === 'example') return String(ps?.getExamples?.()?.[tab.index]?.name || `Example ${tab.index+1}`);
    } catch(_) {}
    return tab?.key || 'Untitled';
  }

  function closeOthersByKey(key) {
    teardownCompareView();
    const keep = state.tabs.find(t => t.key === key);
    if (!keep) return;
    state.tabs = [keep];
    void activate(keep);
  }

  function closeAll() {
    teardownCompareView();
    state.tabs = [];
    state.activeKey = null;
    render();
    // Also clear editor content when no tabs remain
    clearEditorContent('tabBar:closeAll');
  }

  function closeSaved() {
    teardownCompareView();
    // Keep only dirty user tabs; close the rest
    state.tabs = state.tabs.filter(t => t.type === 'user' && isUserDirty(t));
    state.activeKey = state.tabs[0]?.key || null;
    render();
    if (!state.activeKey) {
      clearEditorContent('tabBar:closeSaved');
    }
  }

  function setPreviewEnabled(val) {
    previewEnabled = !!val;
    try { localStorage.setItem(PREVIEW_STORAGE_KEY, String(previewEnabled)); } catch(_) {}
  }

  function exportGlobals() {
    if (!api || typeof window === 'undefined') return
    try { window.tabBar = api } catch (_) {}
    try {
      window.__tabBarDebug = {
        hasShortcuts: () => !!shortcutsHandler,
        activeKey: () => state.activeKey,
        tabsCount: () => state.tabs.length
      }
    } catch (_) {}
  }

  function start() {
    exportGlobals()
    if (typeof document !== 'undefined' && document.readyState === 'loading') {
      if (!domReadyListenerBound) {
        domReadyListenerBound = true
        try {
          document.addEventListener('DOMContentLoaded', () => {
            domReadyListenerBound = false
            start()
          }, { once: true })
        } catch (_) {}
      }
      return
    }
    if (started) {
      setupShortcuts()
      return
    }
    started = true
    restoredOnce = false
    waitForReadyAndRestore()
    setupShortcuts()
  }

  function stop() {
    try { teardownCompareView({ clearDecorations: true }) } catch (_) {}
    started = false
    if (readyListener) {
      try { window.removeEventListener('macro-docs:ready', readyListener) } catch (_) {}
      readyListener = null
    }
    restoredOnce = false
    disposeShortcuts()
  }

  function dispose() {
    stop()
    try { window.__tabBarDebug = null } catch (_) {}
  }

  api = { openObject, openMacro, activate, closeByKey, closeOthersByKey, closeAll, render, start, stop, dispose }
  exportGlobals()
  try {
    window.__TabBarHandle = { start, stop, dispose, api }
  } catch (_) {}

  // Initial restore after plugin macro docs are ready to avoid early duplicates
  async function bootRestore() {
    if (restoredOnce) return;
    restoredOnce = true;
    await restore();
    render();
    setupShortcuts();
  }

  function waitForReadyAndRestore() {
    try {
      const ready = (function () {
        const svc = window.macroDocumentService;
        return !!(svc && (typeof svc.isReady === 'function' ? svc.isReady() : true));
      })();
      if (ready) { bootRestore(); return; }
    } catch (_) {}
    if (readyListener) return
    const onReady = () => {
      readyListener = null
      try { window.removeEventListener('macro-docs:ready', onReady) } catch(_) {}
      bootRestore()
    }
    readyListener = onReady
    try {
      window.addEventListener('macro-docs:ready', onReady, { once: true })
    } catch (_) {
      readyListener = null
      setTimeout(bootRestore, 300)
    }
  }

  try { start() } catch (_) {}

  function persist() {
    if (restoring) return;
    try {
      const payload = {
        version: 2,
        tabs: state.tabs.map(t => ({
          type: t.type,
          index: Number.isInteger(t.index) ? t.index : null,
          guid: t.guid || null
        })),
        activeKey: state.activeKey,
        previewKey: state.previewKey
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch(_) {}
  }

  async function restore() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (_) { saved = null; }
    if (!saved || !Array.isArray(saved.tabs) || !saved.tabs.length) {
      state.tabs = [];
      state.activeKey = null;
      state.previewKey = null;
      try { window.pluginState?.setCurrentMacro?.(-1); } catch (_) {}
      try { window.breadcrumb?.update?.(); } catch (_) {}
      return;
    }

    const normalizedTabs = saved.tabs.map((entry) => {
      if (!entry) return null;
      if (typeof entry === 'object') {
        const type = typeof entry.type === 'string' ? entry.type : 'user';
        const index = Number.isInteger(entry.index)
          ? entry.index
          : (Number.isFinite(entry.index) ? Number(entry.index) : null);
        const guid = typeof entry.guid === 'string' && entry.guid.trim() ? entry.guid.trim() : null;
        const legacyKey = entry.legacyKey || (Number.isInteger(index) ? `${type}:${index}` : null);
        return { type, index, guid, legacyKey };
      }
      if (Number.isInteger(entry)) {
        return { type: 'user', index: entry, guid: null, legacyKey: `user:${entry}` };
      }
      return null;
    }).filter(Boolean);

    if (!normalizedTabs.length) {
      state.tabs = [];
      state.activeKey = null;
      state.previewKey = null;
      try { window.pluginState?.setCurrentMacro?.(-1); } catch (_) {}
      try { window.breadcrumb?.update?.(); } catch (_) {}
      return;
    }

    const legacyKeyMap = new Map();
    restoring = true;
    state.tabs = [];
    state.activeKey = null;
    state.previewKey = null;
    try { window.pluginState?.setCurrentMacro?.(-1); } catch (_) {}
    try { window.breadcrumb?.update?.(); } catch (_) {}

    try {
      for (const entry of normalizedTabs) {
        const descriptor = {
          type: entry.type,
          guid: entry.guid,
          index: entry.index
        };
        try {
          const tab = openObject(descriptor);
          if (entry.legacyKey && tab) {
            legacyKeyMap.set(entry.legacyKey, tab.key);
          }
          if (entry.guid && tab) {
            legacyKeyMap.set(`${entry.type}:${entry.guid}`, tab.key);
          }
        } catch (error) {
          console.warn('[TabBar] Failed to restore tab', entry, error);
        }
      }

      let desiredActiveKey = saved.activeKey;
      if (desiredActiveKey && legacyKeyMap.has(desiredActiveKey)) {
        desiredActiveKey = legacyKeyMap.get(desiredActiveKey);
      }
      if (desiredActiveKey) {
        const targetTab = state.tabs.find((t) => t.key === desiredActiveKey);
        if (targetTab) {
          try { activate(targetTab); } catch (_) {}
        }
      }

      if (!state.activeKey && state.tabs.length) {
        try { activate(state.tabs[0]); } catch (_) {}
      }

      if (saved.previewKey) {
        const mappedPreviewKey = legacyKeyMap.get(saved.previewKey) || saved.previewKey;
        if (state.tabs.some((t) => t.key === mappedPreviewKey)) {
          state.previewKey = mappedPreviewKey;
        } else {
          state.previewKey = null;
        }
      }
    } finally {
      restoring = false;
    }

    persist();
  }

  function setupShortcuts() {
    if (shortcutsHandler) return;
    window.__tabShortcutsSetup = true;
    chordK = false;
    if (chordTimer) {
      clearTimeout(chordTimer);
      chordTimer = null;
    }

    shortcutsHandler = (e) => {
      // Close Active (Ctrl/Cmd+W)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'w' || e.key === 'W')) {
        if (state.activeKey) {
          e.preventDefault();
          closeByKey(state.activeKey);
        }
        return;
      }
      // Start chord (Ctrl/Cmd+K)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        chordK = true;
        if (chordTimer) clearTimeout(chordTimer);
        chordTimer = setTimeout(() => {
          chordK = false;
          chordTimer = null;
        }, 1200);
        return;
      }
      // Chord: Ctrl/Cmd+K then Ctrl/Cmd+W -> Close All
      if (chordK && (e.ctrlKey || e.metaKey) && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        chordK = false;
        if (chordTimer) {
          clearTimeout(chordTimer);
          chordTimer = null;
        }
        closeAll();
        return;
      }
      // Alt+1..9: Activate nth tab
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx >= 0 && idx < state.tabs.length) {
          e.preventDefault();
          void activate(state.tabs[idx]);
        }
      }
    };

    document.addEventListener('keydown', shortcutsHandler);
  }

  function disposeShortcuts() {
    if (shortcutsHandler) {
      document.removeEventListener('keydown', shortcutsHandler);
      shortcutsHandler = null;
    }
    if (chordTimer) {
      clearTimeout(chordTimer);
      chordTimer = null;
    }
    chordK = false;
    window.__tabShortcutsSetup = false;
  }
})();

;(function (root) {
  const DEFAULT_TITLE = 'Macros'
  const MACRO_EXPLORER_BUILD_ID = '2025-10-29T21:08Z'

  if (root) {
    const previousBuild = root.__ExplorerMacroContributionBuildId
    root.__ExplorerMacroContributionBuildId = MACRO_EXPLORER_BUILD_ID
    if (previousBuild !== MACRO_EXPLORER_BUILD_ID) {
      console.log('[ExplorerMacrosContribution] Build loaded', MACRO_EXPLORER_BUILD_ID, { previousBuild })
    } else {
      console.log('[ExplorerMacrosContribution] Build already active', MACRO_EXPLORER_BUILD_ID)
    }
  }

  function resolveRegistry (provided) {
    if (provided) return provided
    if (typeof root !== 'undefined') {
      if (root.resolveSharedTreeRegistry) return root.resolveSharedTreeRegistry()
      if (root.treeRegistry) return root.treeRegistry
    }
    return null
  }

  function resolvePluginState (provided) {
    if (provided) return provided
    if (typeof root !== 'undefined') {
      return root.pluginState || null
    }
    return null
  }

  const SHARED_SLOT_RETRY_DELAY = 50

  function ensureLegacySidebarVisible () {
    if (typeof document === 'undefined') return
    try {
      const toggleTreePane = root?.toggleTreePane
      const uiState = root?.UIGlobalState
      if (typeof toggleTreePane === 'function' && uiState && uiState.isTreePaneHidden === true) {
        try {
          toggleTreePane.call(root, true, { preserveView: true })
          console.log('[ExplorerMacrosContribution] Restored tree pane visibility via toggleTreePane')
        } catch (error) {
          console.warn('[ExplorerMacrosContribution] toggleTreePane restore failed', error)
        }
      }

      const sidebar = document.getElementById('vscode-sidebar')
      if (sidebar) {
        const sidebarDisplay = window.getComputedStyle(sidebar).display
        if (sidebarDisplay === 'none') {
          sidebar.style.display = 'flex'
          sidebar.style.flex = '0 0 auto'
          console.log('[ExplorerMacrosContribution] Sidebar forced visible for legacy fallback')
        }
        sidebar.style.minWidth = sidebar.style.minWidth || '160px'
      }

      const menu = sidebar?.querySelector?.('.common_menu') || document.querySelector('.common_menu')
      if (menu) {
        const menuDisplay = window.getComputedStyle(menu).display
        if (menuDisplay === 'none') {
          menu.style.display = 'flex'
          console.log('[ExplorerMacrosContribution] Legacy menu display restored')
        }
        menu.style.flex = '1 1 auto'
        menu.style.minHeight = '0'
        menu.style.height = '100%'
      }

      const treeContainer = document.getElementById('menu_content')
      if (treeContainer) {
        treeContainer.style.display = 'flex'
        treeContainer.style.flex = '1 1 auto'
        treeContainer.style.flexDirection = 'column'
        treeContainer.style.minHeight = '0'
        treeContainer.style.height = '100%'
      }

      const macrosMenu = document.getElementById('menu_macros')
      if (macrosMenu) {
        macrosMenu.style.display = 'flex'
        macrosMenu.style.flexDirection = 'column'
        macrosMenu.style.flex = '1 1 auto'
        macrosMenu.style.minHeight = '0'
        macrosMenu.style.height = '100%'
      }

      const resizer = document.querySelector('.resizable-splitter')
      if (resizer && resizer.style.display === 'none') {
        resizer.style.display = 'block'
      }
    } catch (error) {
      console.warn('[ExplorerMacrosContribution] ensureLegacySidebarVisible failed', error)
    }
  }

  function isSharedSlotEnabled () {
    try {
      if (root?.featureFlagService?.isEnabled) {
        return !!root.featureFlagService.isEnabled('EXPLORER_TREE_HOST')
      }
    } catch (error) {
      console.warn('[ExplorerMacrosContribution] Failed to resolve EXPLORER_TREE_HOST flag', error)
    }
    if (typeof root !== 'undefined' && typeof root.ENABLE_EXPLORER_TREE_HOST === 'boolean') {
      return !!root.ENABLE_EXPLORER_TREE_HOST
    }
    return false
  }


  function resolveLegacyDomRefs () {
    if (typeof document === 'undefined') return null
    const legacyRoot = document.getElementById('macros-tree-node')
    if (!legacyRoot) return null
    const legacyContainer = legacyRoot.querySelector('[data-tree-slot-container="macros"]') || document.getElementById('macros-children')
    const legacyHeader = legacyRoot.querySelector('.tree-node-header') || null
    const legacyCount = legacyRoot.querySelector('[data-tree-slot-count="macros"]') || document.getElementById('macros-count')
    return {
      root: legacyRoot,
      header: legacyHeader,
      container: legacyContainer,
      count: legacyCount,
      __macroMeta: {
        createdRoot: false,
        legacyParent: legacyRoot.parentNode || null
      },
      __legacyOnly: true
    }
  }

  function ensureViewDom (container) {
    if (!container) return null

    const sharedAllowed = isSharedSlotEnabled()
    if (!sharedAllowed) {
      restoreLegacyMacrosVisibility()
      ensureLegacySidebarVisible()
      return resolveLegacyDomRefs()
    }

    container.classList.add('explorer-tree-slot', 'explorer-tree-slot-macros')

    let rootNode = container.querySelector('[data-explorer-macros-root]')
    let createdRoot = false
    let legacyParent = null

    if (!rootNode) {
      const legacyRoot = document?.querySelector?.('#macros-tree-node')
      if (legacyRoot && !legacyRoot.hasAttribute('data-explorer-macros-root')) {
        legacyParent = legacyRoot.parentNode || null
        try {
          legacyRoot.setAttribute('data-explorer-macros-root', 'true')
        } catch (_) {}
        rootNode = legacyRoot
        if (legacyParent && legacyParent.contains(legacyRoot)) {
          legacyParent.removeChild(legacyRoot)
        }
      }
    }

    if (!rootNode) {
      rootNode = container.ownerDocument.createElement('div')
      rootNode.className = 'tree-node explorer-macros-root'
      rootNode.setAttribute('data-tree-slot', 'macros')
      rootNode.setAttribute('data-explorer-macros-root', 'true')
      try {
        root?.TestId?.setTestId?.(rootNode, 'sidebar-macros-root')
      } catch (_) {}
      container.appendChild(rootNode)
      createdRoot = true
    } else if (!container.contains(rootNode)) {
      container.appendChild(rootNode)
    }
    rootNode.id = 'macros-tree-node'
    try {
      root?.TestId?.setTestId?.(rootNode, 'sidebar-macros-root')
    } catch (_) {}

    let header = rootNode.querySelector('.tree-node-header')
    if (!header) {
      header = container.ownerDocument.createElement('div')
      header.className = 'tree-node-header'
      rootNode.insertBefore(header, rootNode.firstChild)
    }
    try {
      root?.TestId?.setTestId?.(header, 'sidebar-macros-header')
    } catch (_) {}

    let toggle = header.querySelector('.tree-node-expand')
    const childrenId = 'macros-children'
    if (!toggle) {
      toggle = container.ownerDocument.createElement('div')
      toggle.className = 'tree-node-expand expanded'
      toggle.setAttribute('data-target', childrenId)
      header.insertBefore(toggle, header.firstChild)
    }
    try {
      root?.TestId?.setTestId?.(toggle, 'sidebar-macros-toggle')
    } catch (_) {}

    let titleWrap = header.querySelector('.tree-node-title')
    if (!titleWrap) {
      titleWrap = container.ownerDocument.createElement('div')
      titleWrap.className = 'tree-node-title'
      header.appendChild(titleWrap)
    }

    let title = titleWrap.querySelector('[data-explorer-macros-title]')
    if (!title) {
      title = container.ownerDocument.createElement('span')
      title.setAttribute('data-explorer-macros-title', 'true')
      titleWrap.appendChild(title)
    }
    try {
      root?.TestId?.setTestId?.(title, 'sidebar-macros-title')
    } catch (_) {}
    if (!title.textContent) title.textContent = DEFAULT_TITLE

    let count = titleWrap.querySelector('.tree-node-count')
    if (!count) {
      count = container.ownerDocument.createElement('span')
      count.className = 'tree-node-count'
      titleWrap.appendChild(count)
    }
    count.setAttribute('data-tree-slot-count', 'macros')
    try {
      root?.TestId?.setTestId?.(count, 'sidebar-macros-count')
    } catch (_) {}

    let children = rootNode.querySelector('.tree-node-children')
    if (!children) {
      children = container.ownerDocument.createElement('div')
      children.className = 'tree-node-children expanded explorer-macros-children'
      rootNode.appendChild(children)
    }
    children.id = childrenId
    children.setAttribute('data-tree-slot-container', 'macros')
    try {
      root?.TestId?.setTestId?.(children, 'sidebar-macros-container')
    } catch (_) {}

    return {
      root: rootNode,
      header,
      container: children,
      count,
      __macroMeta: {
        createdRoot,
        legacyParent
      }
    }
  }

  function restoreLegacyMacrosVisibility () {
    if (typeof document === 'undefined') return
    const legacyNode = document.querySelector('#macros-tree-node__legacy[data-legacy-macros-root="true"][data-legacy-original-id][data-legacy-replacement-id]')
    if (legacyNode) {
      const originalId = legacyNode.getAttribute('data-legacy-original-id')
      legacyNode.id = originalId || 'macros-tree-node'
      const previousDisplay = legacyNode.getAttribute('data-legacy-display')
      legacyNode.style.display = typeof previousDisplay === 'string' ? previousDisplay : ''
      legacyNode.removeAttribute('data-legacy-hidden')
      legacyNode.removeAttribute('data-legacy-display')
      legacyNode.removeAttribute('data-legacy-replacement-id')
      legacyNode.removeAttribute('data-legacy-original-id')
      legacyNode.removeAttribute('data-legacy-macros-root')

      const legacyContainer = legacyNode.querySelector('[data-legacy-original-id]')
      if (legacyContainer) {
        const originalId = legacyContainer.getAttribute('data-legacy-original-id')
        legacyContainer.id = originalId || 'macros-children'
        legacyContainer.removeAttribute('data-legacy-original-id')
        legacyContainer.removeAttribute('data-legacy-replacement-id')
      }
    }
  }

  function teardownViewDom (domRefs) {
    if (!domRefs) return
    if (domRefs.__legacyOnly) return
    const meta = domRefs.__macroMeta || {}
    try {
      if (meta.createdRoot) {
        domRefs.root?.parentNode?.removeChild(domRefs.root)
      } else if (meta.legacyParent) {
        meta.legacyParent.appendChild(domRefs.root)
        domRefs.root?.removeAttribute('data-explorer-macros-root')
      }
    } catch (_) {}
  }

  function registerMacrosExplorerContribution (options = {}) {
    const host = options.host || root?.explorerTreeHost || root?.treeHostManager || null
    if (!host || typeof host.registerContribution !== 'function') return null

    const treeManager = options.treeManager || root?.macroTreeManager || null
    if (!treeManager || typeof treeManager.updateMacrosMenu !== 'function') return null

    const registry = resolveRegistry(options.registry)
    if (!registry || typeof registry.mount !== 'function') return null

    const pluginState = resolvePluginState(options.pluginState)

    let mounted = false
    let domRefs = null
    let registeredSlotDom = null
    let usingSharedSlot = false
    let retryTimer = null
    let sharedSlotAllowed = isSharedSlotEnabled()

    const attemptSharedSlotRegistration = (refs, { allowRetry = true } = {}) => {
      sharedSlotAllowed = isSharedSlotEnabled()
      console.log('[ExplorerMacrosContribution] attempt shared slot', {
        hasRefs: !!refs,
        sharedSlotAllowed,
        hasRegisterFn: typeof root?.registerExplorerSlot === 'function'
      })
      if (!sharedSlotAllowed) {
        console.log('[ExplorerMacrosContribution] Shared slot disabled via feature flag')
        try {
          root?.unregisterExplorerSlot?.('macros')
        } catch (_) {}
        return false
      }
      if (!refs || registeredSlotDom === refs) return true
      const registerFn = root?.registerExplorerSlot
      if (typeof registerFn !== 'function') {
        console.warn('[ExplorerMacrosContribution] registerExplorerSlot missing - using legacy fallback')
        try {
          root?.unregisterExplorerSlot?.('macros')
        } catch (_) {}
        ensureLegacySidebarVisible()
      }
      if (typeof registerFn === 'function') {
        try {
          registerFn('macros', refs, { source: 'macros-contribution' })
          registeredSlotDom = refs
          usingSharedSlot = true
          console.log('[ExplorerMacrosContribution] Shared slot registered for macros')
          return true
        } catch (error) {
          console.warn('[ExplorerMacrosContribution] slot registration failed', error)
        }
      }

      usingSharedSlot = false
      registeredSlotDom = null
      try {
        root?.unregisterExplorerSlot?.('macros')
      } catch (_) {}
      restoreLegacyMacrosVisibility()
      ensureLegacySidebarVisible()

      if (allowRetry) {
        clearTimeout(retryTimer)
        retryTimer = setTimeout(() => attemptSharedSlotRegistration(refs, { allowRetry: false }), SHARED_SLOT_RETRY_DELAY)
      }
      return false
    }

    const unregisterSharedSlot = () => {
      clearTimeout(retryTimer)
      retryTimer = null
      if (!registeredSlotDom || !usingSharedSlot) return false
      const wasUsingSharedSlot = usingSharedSlot
      try {
        root.unregisterExplorerSlot?.('macros', registeredSlotDom)
        console.log('[ExplorerMacrosContribution] Shared slot unregistered for macros')
      } catch (error) {
        console.warn('[ExplorerMacrosContribution] unregisterSharedSlot failed', error)
      } finally {
        registeredSlotDom = null
        usingSharedSlot = false
      }
      return wasUsingSharedSlot
    }

    const disposer = host.registerContribution({
      id: 'macros',
      priority: 120,
      onActivate: () => {},
      render: ({ container, context }) => {
        domRefs = ensureViewDom(container)
        if (!domRefs) {
          unregisterSharedSlot()
          return
        }

        const sharedRegistered = attemptSharedSlotRegistration(domRefs, { allowRetry: true })
        const mountRefs = sharedRegistered ? domRefs : null
        if (!sharedRegistered) {
          teardownViewDom(domRefs)
          restoreLegacyMacrosVisibility()
          ensureLegacySidebarVisible()
        }

        const payload = context || {}
        if (pluginState && !payload.pluginState) {
          payload.pluginState = pluginState
        }

        try {
          if (!mounted) {
            registry.mount('macros', mountRefs, payload)
            mounted = true
          } else {
            registry.update('macros', payload)
          }
        } catch (error) {
          console.warn('[ExplorerMacrosContribution] render failed', error)
        }

        if (!sharedRegistered) {
          try {
            treeManager.updateMacrosMenu({ skipModuleViews: true })
          } catch (error) {
            console.warn('[ExplorerMacrosContribution] legacy refresh failed', error)
          }
        }
      },
      update: ({ context }) => {
        if (!mounted) return
        const payload = context || {}
        if (pluginState && !payload.pluginState) {
          payload.pluginState = pluginState
        }
        try {
          registry.update('macros', payload)
        } catch (error) {
          console.warn('[ExplorerMacrosContribution] update failed', error)
        }
      },
      onDeactivate: () => {
        const hadShared = unregisterSharedSlot()
        if (!hadShared) {
          restoreLegacyMacrosVisibility()
        }
      },
      dispatchAction: ({ action }) => {
        if (!action || !mounted) return false
        try {
          if (action.type === 'refresh') {
            treeManager.updateMacrosMenu({ skipModuleViews: true })
            return true
          }
        } catch (error) {
          console.warn('[ExplorerMacrosContribution] dispatchAction failed', error)
        }
        return false
      }
    })

    const cleanup = () => {
      try {
        if (mounted && typeof registry.unmount === 'function') {
          registry.unmount('macros')
        }
      } catch (error) {
        console.warn('[ExplorerMacrosContribution] unmount failed', error)
      } finally {
        if (domRefs?.root?.parentNode) {
          domRefs.root.parentNode.removeChild(domRefs.root)
        }
        mounted = false
        domRefs = null
      }
      unregisterSharedSlot()
      if (!usingSharedSlot) {
        restoreLegacyMacrosVisibility()
      }
    }

    return () => {
      cleanup()
      try { disposer?.() } catch (error) {
        console.warn('[ExplorerMacrosContribution] disposer failed', error)
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = registerMacrosExplorerContribution
  }

  if (root) {
    root.registerMacrosExplorerContribution = registerMacrosExplorerContribution
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))

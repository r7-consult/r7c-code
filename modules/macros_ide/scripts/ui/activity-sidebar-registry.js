(function attachActivitySidebarRegistry(root) {
  const target = typeof root === 'object' && root ? root : {};
  const existing = typeof target.ActivitySidebarRegistry === 'object' && target.ActivitySidebarRegistry
    ? target.ActivitySidebarRegistry
    : {};
  const existingResolve = typeof existing.resolve === 'function'
    ? existing.resolve.bind(existing)
    : null;
  const existingIsTreeView = typeof existing.isTreeView === 'function'
    ? existing.isTreeView.bind(existing)
    : null;

  const viewIds = Object.freeze({
    MACROS: 'macros',
    WORK_MACROS: 'work-macros',
    EXAMPLES: 'examples',
    EXTERNAL_SCRIPTS: 'external-scripts',
    SEARCH: 'search'
  });

  const baseViews = [
    {
      id: viewIds.MACROS,
      label: 'Explorer',
      sideBarId: viewIds.MACROS,
      treeSlot: viewIds.MACROS,
      type: 'tree',
      showFilter: true,
      icon: 'macros'
    },
    {
      id: viewIds.WORK_MACROS,
      label: 'Work Macros',
      sideBarId: viewIds.MACROS,
      treeSlot: viewIds.MACROS,
      type: 'tree',
      showFilter: true,
      icon: 'work-macros'
    },
    {
      id: viewIds.SEARCH,
      label: 'Search',
      sideBarId: viewIds.SEARCH,
      treeSlot: viewIds.SEARCH,
      type: 'module',
      showFilter: false,
      icon: 'search'
    },
    {
      id: viewIds.EXAMPLES,
      label: 'Examples',
      sideBarId: viewIds.EXAMPLES,
      treeSlot: viewIds.EXAMPLES,
      type: 'tree',
      showFilter: true,
      icon: 'examples'
    },
    {
      id: viewIds.EXTERNAL_SCRIPTS,
      label: 'External Scripts',
      sideBarId: viewIds.EXTERNAL_SCRIPTS,
      treeSlot: viewIds.EXTERNAL_SCRIPTS,
      type: 'tree',
      showFilter: true,
      icon: 'external-scripts'
    }
  ];

  const baseViewMap = new Map(baseViews.map((view) => [view.id, view]));
  const clone = (view) => (view ? { ...view } : null);

  const registry = {
    ids: viewIds,
    getBaseViews() {
      return baseViews.map(clone);
    },
    getTreeViewIds() {
      return baseViews.filter((view) => view.type !== 'module').map((view) => view.id);
    },
    getById(viewId) {
      return clone(baseViewMap.get(viewId));
    },
    resolve(viewId) {
      const base = baseViewMap.get(viewId);
      if (base) return clone(base);
      if (existingResolve) {
        const resolved = existingResolve(viewId);
        return resolved ? { ...resolved } : null;
      }
      return null;
    },
    isTreeView(viewId) {
      const view = baseViewMap.get(viewId);
      if (view) return view.type !== 'module';
      if (existingIsTreeView) {
        try { return !!existingIsTreeView(viewId); } catch (_) { return false; }
      }
      return false;
    },
    getDefaultViewId() {
      return viewIds.MACROS;
    },
    getFilterableViewIds() {
      return baseViews.filter((view) => view.showFilter !== false).map((view) => view.id);
    }
  };

  target.ActivitySidebarRegistry = Object.assign(existing, registry);
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));

describe('PluginState UI synchronization safeguards', () => {
  let pluginState;
  let toolbarSpy;
  let statusSpy;
  let breadcrumbSpy;
  let tabBarRenderSpy;
  let editorGetValue;
  let EventBus;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetModules();

    ({ EventBus } = require('./event-bus.js'));
    const PluginState = require('./plugin-state.js');

    toolbarSpy = jest.fn();
    statusSpy = jest.fn();
    breadcrumbSpy = jest.fn();
    tabBarRenderSpy = jest.fn();
    editorGetValue = jest.fn(() => 'updated buffer');

    global.window = {
      updateToolbarButtons: toolbarSpy,
      statusLineManager: { update: statusSpy },
      breadcrumb: { update: breadcrumbSpy },
      tabBar: { render: tabBarRenderSpy },
      editor: { getValue: editorGetValue },
      LogService: { logError: jest.fn(), logWarning: jest.fn(), logInfo: jest.fn(), logDebug: jest.fn() },
      __MacrosEventBus: new EventBus()
    };

    pluginState = new PluginState();
    const baseState = pluginState.getState();
    pluginState.updateState({
      userMacros: {
        ...baseState.userMacros,
        array: [
          { name: 'Macro One', value: 'initial code', guid: 'macro-1' },
          { name: 'Macro Two', value: 'second code', guid: 'macro-2' }
        ],
        current: 0
      },
      editor: {
        ...baseState.editor,
        hasUnsavedChanges: true
      }
    });
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    delete global.window;
  });

  test('persists editor changes before switching and debounces UI notifications', () => {
    // Initial state sanity check
    expect(pluginState.getState().userMacros.array[0].value).toBe('initial code');
    expect(pluginState.getState().editor.hasUnsavedChanges).toBe(true);

    // Trigger selection change (0 -> 1) to persist buffer
    pluginState.setCurrentMacro(1);

    // Editor snapshot captured before selection switch
    expect(editorGetValue).toHaveBeenCalledTimes(1);
    expect(pluginState.getState().userMacros.array[0].value).toBe('updated buffer');
    expect(pluginState.getState().editor.hasUnsavedChanges).toBe(false);

    // Rapid selection toggles should coalesce notifications
    pluginState.setCurrentMacro(0);
    pluginState.setCurrentMacro(1);
    pluginState.setCurrentMacro(0);

    expect(toolbarSpy).not.toHaveBeenCalled();
    expect(statusSpy).not.toHaveBeenCalled();
    expect(breadcrumbSpy).not.toHaveBeenCalled();

    jest.advanceTimersByTime(60);

    expect(toolbarSpy).toHaveBeenCalledTimes(1);
    expect(statusSpy).toHaveBeenCalledTimes(1);
    expect(breadcrumbSpy).toHaveBeenCalledTimes(1);
    expect(tabBarRenderSpy).toHaveBeenCalledTimes(1);
  });
});

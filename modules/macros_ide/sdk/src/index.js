/**
 * @fileoverview OnlyOffice UI SDK Main Entry Point
 * @description Tree-shakable exports for the entire SDK
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

// Core SDK exports
export { default as OnlyOfficeUISDK } from './core/sdk.js';
export { default as LazyLoader } from './core/lazy-loader.js';

// Core system exports
export { default as ComponentBase } from './core/component.js';
export { default as EventSystem } from './core/event-system.js';
export { default as StateManager } from './core/state-manager.js';

// Integration exports
export { default as OnlyOfficeIntegration } from './integration/onlyoffice-integration.js';
export { OnlyOfficeThemeManager } from './integration/onlyoffice-theme-manager.js';

// Component exports (tree-shakable)
export { default as TreeView } from './components/tree-view/tree-view.js';
export { default as Modal } from './components/modal/modal.js';
export { default as SplitPanel } from './components/split-panel/split-panel.js';
export { default as TabContainer } from './components/tab-container/tab-container.js';
export { default as Toolbar } from './components/toolbar/toolbar.js';
export { default as ContextMenu } from './components/context-menu/context-menu.js';
export { default as Tooltip } from './components/tooltip/tooltip.js';
export { default as ProgressBar } from './components/progress-bar/progress-bar.js';
export { default as SearchBox } from './components/search-box/search-box.js';
export { default as FormBuilder } from './components/form-components/form-components.js';

// Heavy components (lazy-loaded by default)
export { default as DataGrid } from './components/data-grid/data-grid.js';
export { default as MonacoEditor } from './components/monaco-editor/monaco-editor.js';
export { default as ChatInterface } from './components/chat-interface/chat-interface.js';

// Layout exports
export { default as ThemeManager } from './layout/theme-manager.js';

// Utility exports
export { default as Utils } from './utils/index.js';

// Create component groups for easier importing
export const CoreComponents = {
    TreeView,
    Modal,
    SplitPanel,
    TabContainer,
    Toolbar,
    ContextMenu,
    Tooltip,
    ProgressBar,
    SearchBox,
    FormBuilder
};

export const HeavyComponents = {
    DataGrid,
    MonacoEditor,
    ChatInterface
};

export const AllComponents = {
    ...CoreComponents,
    ...HeavyComponents
};

// Re-export everything as default for backward compatibility
export default OnlyOfficeUISDK;
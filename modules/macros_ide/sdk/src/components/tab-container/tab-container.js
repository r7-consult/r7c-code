/**
 * @fileoverview TabContainer Component for OnlyOffice UI SDK
 * @description Tabbed interface component with drag-and-drop tab reordering
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * TabContainer Component Class
 * Provides tabbed interface with dynamic tab management and content switching
 */
class TabContainer extends ComponentBase {
    #tabBar = null;
    #tabContent = null;
    #tabs = new Map();
    #activeTabId = null;
    #tabIdCounter = 0;
    #draggedTab = null;
    #keyboardHandler = null;
    #resizeObserver = null;

    /**
     * Gets default configuration for TabContainer
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            position: 'top', // 'top', 'bottom', 'left', 'right'
            orientation: 'horizontal', // 'horizontal', 'vertical'
            closable: true,
            draggable: true,
            scrollable: true,
            addButton: true,
            maxTabs: null,
            minTabs: 0,
            tabWidth: 'auto', // 'auto', 'equal', 'fit', number in px
            tabHeight: 32,
            animation: {
                enabled: true,
                duration: 300,
                easing: 'ease-out'
            },
            overflow: {
                strategy: 'scroll', // 'scroll', 'dropdown', 'wrap'
                showArrows: true,
                showDropdown: true
            },
            newTab: {
                enabled: true,
                text: 'New Tab',
                icon: '+',
                position: 'end' // 'start', 'end'
            },
            persistence: {
                enabled: false,
                storageKey: null,
                saveOrder: true,
                saveActive: true
            },
            validation: {
                allowDuplicateNames: false,
                maxNameLength: 50,
                reservedNames: []
            },
            contextMenu: {
                enabled: true,
                items: ['close', 'closeOthers', 'closeAll', 'separator', 'rename']
            },
            keyboard: {
                enabled: true,
                shortcuts: {
                    nextTab: 'Ctrl+Tab',
                    prevTab: 'Ctrl+Shift+Tab',
                    closeTab: 'Ctrl+W',
                    newTab: 'Ctrl+T'
                }
            },
            icons: {
                close: '×',
                add: '+',
                overflow: '»',
                dropdown: '▼'
            },
            accessibility: {
                tabListLabel: 'Tab list',
                tabPanelLabel: 'Tab panel',
                closeButtonLabel: 'Close tab',
                addButtonLabel: 'Add new tab'
            },
            theme: {
                useSDKTheme: true,
                customClass: null,
                variant: 'default' // 'default', 'minimal', 'rounded', 'pills'
            }
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#setupStateManagement();
        await this.#createTabStructure();
        await this.#setupEventHandlers();
        await this.#setupResizeObserver();
        this.#log('info', 'TabContainer initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('TabContainer container not set');
        }

        await this.#applyConfiguration();
        await this.#loadPersistedState();
        await this.#applyTheme();
        
        this.#log('info', 'TabContainer rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        await this.#savePersistedState();
        this.#removeEventHandlers();
        this.#destroyResizeObserver();
        this.#removeTabStructure();
        this.#tabs.clear();
        this.#log('info', 'TabContainer destroyed');
    }

    /**
     * Adds a new tab
     * @param {Object} tabData - Tab configuration
     * @param {string} tabData.name - Tab name
     * @param {string|HTMLElement} tabData.content - Tab content
     * @param {string} [tabData.icon] - Tab icon
     * @param {boolean} [tabData.closable=true] - Whether tab can be closed
     * @param {Object} [tabData.data] - Additional tab data
     * @param {number} [index] - Position to insert tab
     * @returns {Promise<string>} Tab ID
     */
    async addTab(tabData, index = null) {
        if (!tabData || !tabData.name) {
            throw new Error('Tab name is required');
        }

        const config = this.getConfig();
        
        // Validate tab limits
        if (config.maxTabs && this.#tabs.size >= config.maxTabs) {
            throw new Error(`Maximum number of tabs (${config.maxTabs}) reached`);
        }

        // Validate name
        if (!this.#validateTabName(tabData.name)) {
            throw new Error('Invalid tab name');
        }

        // Generate tab ID
        const tabId = `tab-${++this.#tabIdCounter}-${Date.now()}`;

        // Create tab object
        const tab = {
            id: tabId,
            name: tabData.name,
            content: tabData.content || '',
            icon: tabData.icon || null,
            closable: tabData.closable !== false,
            data: tabData.data || {},
            created: new Date().toISOString(),
            active: false
        };

        // Add to tabs map
        this.#tabs.set(tabId, tab);

        // Create tab element
        await this.#createTabElement(tab, index);

        // Create content panel
        await this.#createContentPanel(tab);

        // Activate if first tab or explicitly requested
        if (this.#tabs.size === 1 || tabData.active) {
            await this.setActiveTab(tabId);
        }

        // Update state
        await this.getStateManager()?.setState('tabContainer.tabs', Array.from(this.#tabs.values()));

        this.emit('tab:added', { tab, index });
        return tabId;
    }

    /**
     * Removes a tab
     * @param {string} tabId - Tab ID to remove
     * @returns {Promise<boolean>} True if tab was removed
     */
    async removeTab(tabId) {
        const tab = this.#tabs.get(tabId);
        if (!tab) return false;

        const config = this.getConfig();
        
        // Validate minimum tabs
        if (config.minTabs && this.#tabs.size <= config.minTabs) {
            throw new Error(`Minimum number of tabs (${config.minTabs}) required`);
        }

        // Check if tab is closable
        if (!tab.closable) {
            throw new Error('Tab is not closable');
        }

        // Remove from DOM
        await this.#removeTabElement(tabId);
        await this.#removeContentPanel(tabId);

        // Handle active tab removal
        if (this.#activeTabId === tabId) {
            await this.#activateNextTab(tabId);
        }

        // Remove from tabs map
        this.#tabs.delete(tabId);

        // Update state
        await this.getStateManager()?.setState('tabContainer.tabs', Array.from(this.#tabs.values()));

        this.emit('tab:removed', { tab });
        return true;
    }

    /**
     * Sets the active tab
     * @param {string} tabId - Tab ID to activate
     * @returns {Promise<void>}
     */
    async setActiveTab(tabId) {
        const tab = this.#tabs.get(tabId);
        if (!tab || this.#activeTabId === tabId) return;

        // Deactivate current tab
        if (this.#activeTabId) {
            await this.#deactivateTab(this.#activeTabId);
        }

        // Activate new tab
        await this.#activateTab(tabId);
        this.#activeTabId = tabId;

        // Update state
        await this.getStateManager()?.setState('tabContainer.activeTab', tabId);

        this.emit('tab:activated', { tab, previousTabId: this.#activeTabId });
    }

    /**
     * Gets the active tab ID
     * @returns {string|null} Active tab ID
     */
    getActiveTab() {
        return this.#activeTabId;
    }

    /**
     * Gets all tabs
     * @returns {Array<Object>} Array of tab objects
     */
    getTabs() {
        return Array.from(this.#tabs.values());
    }

    /**
     * Gets a specific tab
     * @param {string} tabId - Tab ID
     * @returns {Object|null} Tab object or null
     */
    getTab(tabId) {
        return this.#tabs.get(tabId) || null;
    }

    /**
     * Updates tab properties
     * @param {string} tabId - Tab ID
     * @param {Object} updates - Properties to update
     * @returns {Promise<boolean>} True if tab was updated
     */
    async updateTab(tabId, updates) {
        const tab = this.#tabs.get(tabId);
        if (!tab) return false;

        // Validate name if being updated
        if (updates.name && !this.#validateTabName(updates.name, tabId)) {
            throw new Error('Invalid tab name');
        }

        // Update tab object
        Object.assign(tab, updates);

        // Update DOM elements
        await this.#updateTabElement(tabId);
        
        if (updates.content) {
            await this.#updateContentPanel(tabId);
        }

        // Update state
        await this.getStateManager()?.setState('tabContainer.tabs', Array.from(this.#tabs.values()));

        this.emit('tab:updated', { tab, updates });
        return true;
    }

    /**
     * Moves a tab to a new position
     * @param {string} tabId - Tab ID to move
     * @param {number} newIndex - New position
     * @returns {Promise<boolean>} True if tab was moved
     */
    async moveTab(tabId, newIndex) {
        const tab = this.#tabs.get(tabId);
        if (!tab) return false;

        const tabs = Array.from(this.#tabs.values());
        const currentIndex = tabs.findIndex(t => t.id === tabId);
        
        if (currentIndex === -1 || currentIndex === newIndex) return false;

        // Update tab order in DOM
        await this.#reorderTabElements(tabId, newIndex);

        this.emit('tab:moved', { tab, oldIndex: currentIndex, newIndex });
        return true;
    }

    /**
     * Closes all tabs except one
     * @param {string} [exceptTabId] - Tab ID to keep open
     * @returns {Promise<void>}
     */
    async closeOtherTabs(exceptTabId = null) {
        const tabsToClose = Array.from(this.#tabs.keys()).filter(id => {
            const tab = this.#tabs.get(id);
            return id !== exceptTabId && tab && tab.closable;
        });

        for (const tabId of tabsToClose) {
            await this.removeTab(tabId);
        }

        this.emit('tab:others-closed', { exceptTabId });
    }

    /**
     * Closes all tabs
     * @returns {Promise<void>}
     */
    async closeAllTabs() {
        const tabsToClose = Array.from(this.#tabs.keys()).filter(id => {
            const tab = this.#tabs.get(id);
            return tab && tab.closable;
        });

        for (const tabId of tabsToClose) {
            await this.removeTab(tabId);
        }

        this.emit('tab:all-closed');
    }

    /**
     * Navigates to next tab
     * @returns {Promise<void>}
     */
    async nextTab() {
        const tabs = Array.from(this.#tabs.keys());
        const currentIndex = tabs.indexOf(this.#activeTabId);
        
        if (currentIndex !== -1) {
            const nextIndex = (currentIndex + 1) % tabs.length;
            await this.setActiveTab(tabs[nextIndex]);
        }
    }

    /**
     * Navigates to previous tab
     * @returns {Promise<void>}
     */
    async prevTab() {
        const tabs = Array.from(this.#tabs.keys());
        const currentIndex = tabs.indexOf(this.#activeTabId);
        
        if (currentIndex !== -1) {
            const prevIndex = (currentIndex - 1 + tabs.length) % tabs.length;
            await this.setActiveTab(tabs[prevIndex]);
        }
    }

    /**
     * Sets up state management
     * @private
     */
    async #setupStateManagement() {
        const stateManager = this.getStateManager();
        if (!stateManager) return;

        // Subscribe to state changes
        stateManager.subscribe('tabContainer.activeTab', (tabId) => {
            if (tabId !== this.#activeTabId) {
                this.setActiveTab(tabId);
            }
        });

        // Initialize state
        await stateManager.setState('tabContainer.initialized', true);
    }

    /**
     * Creates tab structure
     * @private
     */
    async #createTabStructure() {
        const container = this.getContainer();
        if (!container) return;

        const config = this.getConfig();

        // Create main container
        const tabContainer = document.createElement('div');
        tabContainer.className = 'tab-container';
        tabContainer.setAttribute('data-position', config.position);
        tabContainer.setAttribute('data-orientation', config.orientation);

        // Create tab bar
        this.#tabBar = document.createElement('div');
        this.#tabBar.className = 'tab-bar';
        this.#tabBar.setAttribute('role', 'tablist');
        this.#tabBar.setAttribute('aria-label', config.accessibility.tabListLabel);

        // Create tab list
        const tabList = document.createElement('div');
        tabList.className = 'tab-list';
        this.#tabBar.appendChild(tabList);

        // Create add button if enabled
        if (config.newTab.enabled) {
            const addButton = document.createElement('button');
            addButton.className = 'tab-add-button';
            addButton.setAttribute('aria-label', config.accessibility.addButtonLabel);
            addButton.innerHTML = config.icons.add;
            addButton.addEventListener('click', () => this.#handleAddTab());
            this.#tabBar.appendChild(addButton);
        }

        // Create tab content area
        this.#tabContent = document.createElement('div');
        this.#tabContent.className = 'tab-content';

        // Add to container
        tabContainer.appendChild(this.#tabBar);
        tabContainer.appendChild(this.#tabContent);
        container.appendChild(tabContainer);
    }

    /**
     * Removes tab structure
     * @private
     */
    #removeTabStructure() {
        const container = this.getContainer();
        if (container) {
            container.innerHTML = '';
        }
        
        this.#tabBar = null;
        this.#tabContent = null;
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        const config = this.getConfig();

        // Keyboard handler
        if (config.keyboard.enabled) {
            this.#keyboardHandler = (event) => {
                // Handle keyboard shortcuts
                if (event.ctrlKey || event.metaKey) {
                    switch (event.key) {
                        case 'Tab':
                            event.preventDefault();
                            if (event.shiftKey) {
                                this.prevTab();
                            } else {
                                this.nextTab();
                            }
                            break;
                        case 'w':
                        case 'W':
                            event.preventDefault();
                            if (this.#activeTabId) {
                                this.removeTab(this.#activeTabId);
                            }
                            break;
                        case 't':
                        case 'T':
                            event.preventDefault();
                            this.#handleAddTab();
                            break;
                    }
                }
            };
            
            document.addEventListener('keydown', this.#keyboardHandler);
        }

        // Tab bar click handler
        if (this.#tabBar) {
            this.#tabBar.addEventListener('click', (event) => {
                const tabElement = event.target.closest('.tab-item');
                if (tabElement) {
                    const tabId = tabElement.dataset.tabId;
                    if (event.target.classList.contains('tab-close')) {
                        this.removeTab(tabId);
                    } else {
                        this.setActiveTab(tabId);
                    }
                }
            });

            // Context menu handler
            if (config.contextMenu.enabled) {
                this.#tabBar.addEventListener('contextmenu', (event) => {
                    const tabElement = event.target.closest('.tab-item');
                    if (tabElement) {
                        event.preventDefault();
                        const tabId = tabElement.dataset.tabId;
                        this.#showContextMenu(event, tabId);
                    }
                });
            }

            // Drag and drop handlers
            if (config.draggable) {
                this.#setupDragAndDrop();
            }
        }
    }

    /**
     * Removes event handlers
     * @private
     */
    #removeEventHandlers() {
        if (this.#keyboardHandler) {
            document.removeEventListener('keydown', this.#keyboardHandler);
            this.#keyboardHandler = null;
        }
    }

    /**
     * Sets up resize observer
     * @private
     */
    async #setupResizeObserver() {
        if (typeof ResizeObserver === 'undefined') return;

        this.#resizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                if (entry.target === this.getContainer()) {
                    this.#handleResize();
                    break;
                }
            }
        });

        const container = this.getContainer();
        if (container) {
            this.#resizeObserver.observe(container);
        }
    }

    /**
     * Destroys resize observer
     * @private
     */
    #destroyResizeObserver() {
        if (this.#resizeObserver) {
            this.#resizeObserver.disconnect();
            this.#resizeObserver = null;
        }
    }

    /**
     * Creates tab element
     * @param {Object} tab - Tab object
     * @param {number} [index] - Position to insert
     * @private
     */
    async #createTabElement(tab, index = null) {
        const config = this.getConfig();
        const tabList = this.#tabBar.querySelector('.tab-list');
        
        const tabElement = document.createElement('div');
        tabElement.className = 'tab-item';
        tabElement.setAttribute('role', 'tab');
        tabElement.setAttribute('data-tab-id', tab.id);
        tabElement.setAttribute('aria-controls', `panel-${tab.id}`);
        tabElement.setAttribute('tabindex', '0');

        // Tab content
        let tabContent = '';
        if (tab.icon) {
            tabContent += `<span class="tab-icon">${tab.icon}</span>`;
        }
        tabContent += `<span class="tab-name">${this.#escapeHtml(tab.name)}</span>`;
        if (tab.closable && config.closable) {
            tabContent += `<button class="tab-close" aria-label="${config.accessibility.closeButtonLabel}">${config.icons.close}</button>`;
        }
        
        tabElement.innerHTML = tabContent;

        // Insert at position
        if (index !== null && index < tabList.children.length) {
            tabList.insertBefore(tabElement, tabList.children[index]);
        } else {
            tabList.appendChild(tabElement);
        }
    }

    /**
     * Creates content panel
     * @param {Object} tab - Tab object
     * @private
     */
    async #createContentPanel(tab) {
        const config = this.getConfig();
        
        const panel = document.createElement('div');
        panel.className = 'tab-panel';
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('id', `panel-${tab.id}`);
        panel.setAttribute('aria-labelledby', tab.id);
        panel.setAttribute('aria-label', config.accessibility.tabPanelLabel);
        panel.style.display = 'none';

        // Set content
        if (typeof tab.content === 'string') {
            panel.innerHTML = tab.content;
        } else if (tab.content instanceof HTMLElement) {
            panel.appendChild(tab.content);
        }

        this.#tabContent.appendChild(panel);
    }

    /**
     * Removes tab element
     * @param {string} tabId - Tab ID
     * @private
     */
    async #removeTabElement(tabId) {
        const tabElement = this.#tabBar.querySelector(`[data-tab-id="${tabId}"]`);
        if (tabElement) {
            tabElement.remove();
        }
    }

    /**
     * Removes content panel
     * @param {string} tabId - Tab ID
     * @private
     */
    async #removeContentPanel(tabId) {
        const panel = this.#tabContent.querySelector(`#panel-${tabId}`);
        if (panel) {
            panel.remove();
        }
    }

    /**
     * Updates tab element
     * @param {string} tabId - Tab ID
     * @private
     */
    async #updateTabElement(tabId) {
        const tab = this.#tabs.get(tabId);
        const tabElement = this.#tabBar.querySelector(`[data-tab-id="${tabId}"]`);
        
        if (tab && tabElement) {
            const nameElement = tabElement.querySelector('.tab-name');
            if (nameElement) {
                nameElement.textContent = tab.name;
            }
            
            const iconElement = tabElement.querySelector('.tab-icon');
            if (tab.icon) {
                if (iconElement) {
                    iconElement.textContent = tab.icon;
                } else {
                    const newIcon = document.createElement('span');
                    newIcon.className = 'tab-icon';
                    newIcon.textContent = tab.icon;
                    tabElement.insertBefore(newIcon, nameElement);
                }
            } else if (iconElement) {
                iconElement.remove();
            }
        }
    }

    /**
     * Updates content panel
     * @param {string} tabId - Tab ID
     * @private
     */
    async #updateContentPanel(tabId) {
        const tab = this.#tabs.get(tabId);
        const panel = this.#tabContent.querySelector(`#panel-${tabId}`);
        
        if (tab && panel) {
            if (typeof tab.content === 'string') {
                panel.innerHTML = tab.content;
            } else if (tab.content instanceof HTMLElement) {
                panel.innerHTML = '';
                panel.appendChild(tab.content);
            }
        }
    }

    /**
     * Activates a tab
     * @param {string} tabId - Tab ID
     * @private
     */
    async #activateTab(tabId) {
        const tab = this.#tabs.get(tabId);
        if (!tab) return;

        // Update tab element
        const tabElement = this.#tabBar.querySelector(`[data-tab-id="${tabId}"]`);
        if (tabElement) {
            tabElement.classList.add('active');
            tabElement.setAttribute('aria-selected', 'true');
            tabElement.setAttribute('tabindex', '0');
        }

        // Show content panel
        const panel = this.#tabContent.querySelector(`#panel-${tabId}`);
        if (panel) {
            panel.style.display = 'block';
            panel.setAttribute('aria-hidden', 'false');
        }

        // Update tab object
        tab.active = true;
    }

    /**
     * Deactivates a tab
     * @param {string} tabId - Tab ID
     * @private
     */
    async #deactivateTab(tabId) {
        const tab = this.#tabs.get(tabId);
        if (!tab) return;

        // Update tab element
        const tabElement = this.#tabBar.querySelector(`[data-tab-id="${tabId}"]`);
        if (tabElement) {
            tabElement.classList.remove('active');
            tabElement.setAttribute('aria-selected', 'false');
            tabElement.setAttribute('tabindex', '-1');
        }

        // Hide content panel
        const panel = this.#tabContent.querySelector(`#panel-${tabId}`);
        if (panel) {
            panel.style.display = 'none';
            panel.setAttribute('aria-hidden', 'true');
        }

        // Update tab object
        tab.active = false;
    }

    /**
     * Activates next available tab
     * @param {string} closedTabId - ID of closed tab
     * @private
     */
    async #activateNextTab(closedTabId) {
        const tabs = Array.from(this.#tabs.keys());
        const closedIndex = tabs.indexOf(closedTabId);
        
        if (tabs.length > 1) {
            // Try next tab first, then previous
            let nextTabId = null;
            if (closedIndex < tabs.length - 1) {
                nextTabId = tabs[closedIndex + 1];
            } else if (closedIndex > 0) {
                nextTabId = tabs[closedIndex - 1];
            }
            
            if (nextTabId) {
                await this.setActiveTab(nextTabId);
            }
        } else {
            this.#activeTabId = null;
        }
    }

    /**
     * Validates tab name
     * @param {string} name - Tab name
     * @param {string} [excludeTabId] - Tab ID to exclude from duplicate check
     * @returns {boolean} True if valid
     * @private
     */
    #validateTabName(name, excludeTabId = null) {
        const config = this.getConfig();
        
        // Check length
        if (name.length > config.validation.maxNameLength) {
            return false;
        }

        // Check reserved names
        if (config.validation.reservedNames.includes(name)) {
            return false;
        }

        // Check duplicates
        if (!config.validation.allowDuplicateNames) {
            for (const [tabId, tab] of this.#tabs) {
                if (tabId !== excludeTabId && tab.name === name) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Handles add tab action
     * @private
     */
    async #handleAddTab() {
        const config = this.getConfig();
        const newTabName = config.newTab.text;
        
        try {
            await this.addTab({
                name: newTabName,
                content: '<div class="tab-empty-content">Empty tab</div>',
                active: true
            });
        } catch (error) {
            this.#log('error', 'Failed to add tab:', error);
        }
    }

    /**
     * Shows context menu
     * @param {Event} event - Context menu event
     * @param {string} tabId - Tab ID
     * @private
     */
    #showContextMenu(event, tabId) {
        const tab = this.#tabs.get(tabId);
        if (!tab) return;

        const config = this.getConfig();
        const menu = {
            x: event.clientX,
            y: event.clientY,
            items: []
        };

        // Add menu items based on configuration
        if (config.contextMenu.items.includes('close') && tab.closable) {
            menu.items.push({
                label: 'Close',
                action: () => this.removeTab(tabId)
            });
        }

        if (config.contextMenu.items.includes('closeOthers')) {
            menu.items.push({
                label: 'Close Others',
                action: () => this.closeOtherTabs(tabId)
            });
        }

        if (config.contextMenu.items.includes('closeAll')) {
            menu.items.push({
                label: 'Close All',
                action: () => this.closeAllTabs()
            });
        }

        if (config.contextMenu.items.includes('rename')) {
            menu.items.push({
                label: 'Rename',
                action: () => this.#handleRenameTab(tabId)
            });
        }

        this.emit('tab:context-menu', { tabId, menu, event });
    }

    /**
     * Handles tab rename
     * @param {string} tabId - Tab ID
     * @private
     */
    async #handleRenameTab(tabId) {
        const tab = this.#tabs.get(tabId);
        if (!tab) return;

        // Use modal or simple prompt
        const newName = prompt('Enter new tab name:', tab.name);
        if (newName && newName !== tab.name) {
            try {
                await this.updateTab(tabId, { name: newName });
            } catch (error) {
                this.#log('error', 'Failed to rename tab:', error);
            }
        }
    }

    /**
     * Sets up drag and drop
     * @private
     */
    #setupDragAndDrop() {
        const tabList = this.#tabBar.querySelector('.tab-list');
        if (!tabList) return;

        tabList.addEventListener('dragstart', (event) => {
            const tabElement = event.target.closest('.tab-item');
            if (tabElement) {
                this.#draggedTab = tabElement.dataset.tabId;
                event.dataTransfer.setData('text/plain', this.#draggedTab);
                event.dataTransfer.effectAllowed = 'move';
                tabElement.classList.add('dragging');
            }
        });

        tabList.addEventListener('dragover', (event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
        });

        tabList.addEventListener('drop', (event) => {
            event.preventDefault();
            
            const targetElement = event.target.closest('.tab-item');
            if (targetElement && this.#draggedTab) {
                const targetId = targetElement.dataset.tabId;
                const draggedId = this.#draggedTab;
                
                if (targetId !== draggedId) {
                    const targetIndex = Array.from(tabList.children).indexOf(targetElement);
                    this.moveTab(draggedId, targetIndex);
                }
            }
        });

        tabList.addEventListener('dragend', (event) => {
            const tabElement = event.target.closest('.tab-item');
            if (tabElement) {
                tabElement.classList.remove('dragging');
            }
            this.#draggedTab = null;
        });
    }

    /**
     * Reorders tab elements
     * @param {string} tabId - Tab ID to move
     * @param {number} newIndex - New position
     * @private
     */
    async #reorderTabElements(tabId, newIndex) {
        const tabList = this.#tabBar.querySelector('.tab-list');
        const tabElement = tabList.querySelector(`[data-tab-id="${tabId}"]`);
        
        if (tabElement && tabList) {
            tabElement.remove();
            
            if (newIndex < tabList.children.length) {
                tabList.insertBefore(tabElement, tabList.children[newIndex]);
            } else {
                tabList.appendChild(tabElement);
            }
        }
    }

    /**
     * Handles container resize
     * @private
     */
    #handleResize() {
        // Handle tab overflow if needed
        const config = this.getConfig();
        if (config.scrollable && config.overflow.strategy === 'scroll') {
            this.#updateScrollability();
        }
    }

    /**
     * Updates scrollability
     * @private
     */
    #updateScrollability() {
        const tabList = this.#tabBar.querySelector('.tab-list');
        if (!tabList) return;

        const containerWidth = tabList.offsetWidth;
        const contentWidth = tabList.scrollWidth;
        
        if (contentWidth > containerWidth) {
            tabList.classList.add('scrollable');
        } else {
            tabList.classList.remove('scrollable');
        }
    }

    /**
     * Applies configuration
     * @private
     */
    async #applyConfiguration() {
        const config = this.getConfig();
        const container = this.getContainer();

        if (container) {
            // Apply position and orientation
            container.setAttribute('data-position', config.position);
            container.setAttribute('data-orientation', config.orientation);
            
            // Apply variant
            container.setAttribute('data-variant', config.theme.variant);
            
            // Apply scrollable
            if (config.scrollable) {
                container.classList.add('scrollable');
            }
        }

        // Apply tab height
        if (this.#tabBar) {
            this.#tabBar.style.setProperty('--tab-height', `${config.tabHeight}px`);
        }
    }

    /**
     * Loads persisted state
     * @private
     */
    async #loadPersistedState() {
        const config = this.getConfig();
        if (!config.persistence.enabled || !config.persistence.storageKey) return;

        try {
            const savedState = localStorage.getItem(config.persistence.storageKey);
            if (savedState) {
                const state = JSON.parse(savedState);
                
                // Restore tabs
                if (state.tabs) {
                    for (const tabData of state.tabs) {
                        await this.addTab(tabData);
                    }
                }
                
                // Restore active tab
                if (state.activeTab && config.persistence.saveActive) {
                    await this.setActiveTab(state.activeTab);
                }
            }
        } catch (error) {
            this.#log('warn', 'Failed to load persisted state:', error);
        }
    }

    /**
     * Saves persisted state
     * @private
     */
    async #savePersistedState() {
        const config = this.getConfig();
        if (!config.persistence.enabled || !config.persistence.storageKey) return;

        try {
            const state = {
                tabs: Array.from(this.#tabs.values()),
                activeTab: this.#activeTabId
            };
            
            localStorage.setItem(config.persistence.storageKey, JSON.stringify(state));
        } catch (error) {
            this.#log('warn', 'Failed to save persisted state:', error);
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const config = this.getConfig();
        const container = this.getContainer();
        
        if (config.theme.useSDKTheme && container) {
            container.classList.add('sdk-tab-container');
        }
        
        if (config.theme.customClass && container) {
            container.classList.add(config.theme.customClass);
        }
    }

    /**
     * Escapes HTML characters
     * @param {string} text - Text to escape
     * @returns {string} Escaped text
     * @private
     */
    #escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Logs messages with component prefix
     * @param {string} level - Log level
     * @param {string} message - Message to log
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, message, ...args) {
        if (this.getSDK()?.getConfig()?.debug) {
            const prefix = `[TabContainer:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export TabContainer class
if (typeof window !== 'undefined') {
    window.TabContainer = TabContainer;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TabContainer };
}

export { TabContainer };
/**
 * @fileoverview ContextMenu Component for OnlyOffice UI SDK
 * @description Context menu component with dynamic positioning and keyboard support
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * ContextMenu Component Class
 * Provides context menu functionality with dynamic positioning and item management
 */
class ContextMenu extends ComponentBase {
    #menu = null;
    #menuItems = [];
    #isVisible = false;
    #currentTarget = null;
    #currentData = null;
    #keyboardHandler = null;
    #clickHandler = null;
    #contextHandler = null;
    #currentFocusIndex = -1;
    #submenu = null;
    #submenuTimer = null;

    /**
     * Gets default configuration for ContextMenu
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            items: [],
            autoHide: true,
            hideOnClick: true,
            hideOnScroll: true,
            hideOnResize: true,
            showIcons: true,
            showAccelerators: true,
            showSeparators: true,
            animation: {
                enabled: true,
                duration: 150,
                easing: 'ease-out'
            },
            positioning: {
                strategy: 'smart', // 'smart', 'fixed', 'follow'
                offset: { x: 0, y: 0 },
                boundary: 'viewport', // 'viewport', 'parent', 'none'
                flip: true,
                adjust: true
            },
            submenu: {
                enabled: true,
                delay: 300,
                hideDelay: 100,
                position: 'right' // 'right', 'left', 'auto'
            },
            keyboard: {
                enabled: true,
                navigation: true,
                shortcuts: true,
                closeOnEscape: true
            },
            icons: {
                submenu: '▶',
                separator: '―',
                checked: '✓',
                radio: '●'
            },
            accessibility: {
                role: 'menu',
                menuLabel: 'Context menu',
                itemRole: 'menuitem',
                separatorRole: 'separator'
            },
            theme: {
                useSDKTheme: true,
                customClass: null,
                variant: 'default' // 'default', 'minimal', 'rounded'
            },
            zIndex: 1000,
            maxHeight: 300,
            minWidth: 120,
            maxWidth: 250
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#setupStateManagement();
        await this.#createMenuStructure();
        await this.#setupEventHandlers();
        this.#log('info', 'ContextMenu initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('ContextMenu container not set');
        }

        await this.#applyConfiguration();
        await this.#applyTheme();
        
        this.#log('info', 'ContextMenu rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        await this.hide();
        this.#removeEventHandlers();
        this.#removeMenuStructure();
        this.#menuItems = [];
        this.#log('info', 'ContextMenu destroyed');
    }

    /**
     * Shows the context menu
     * @param {Object} options - Show options
     * @param {number} options.x - X coordinate
     * @param {number} options.y - Y coordinate
     * @param {Array} [options.items] - Menu items
     * @param {HTMLElement} [options.target] - Target element
     * @param {any} [options.data] - Additional data
     * @returns {Promise<void>}
     */
    async show(options = {}) {
        if (!options.x && !options.y) {
            throw new Error('Position coordinates are required');
        }

        // Hide existing menu
        await this.hide();

        // Set current context
        this.#currentTarget = options.target || null;
        this.#currentData = options.data || null;

        // Update menu items
        const items = options.items || this.getConfig().items;
        await this.#updateMenuItems(items);

        // Position menu
        await this.#positionMenu(options.x, options.y);

        // Show menu
        await this.#showMenu();

        this.emit('context-menu:show', { 
            x: options.x, 
            y: options.y, 
            target: this.#currentTarget,
            data: this.#currentData
        });
    }

    /**
     * Hides the context menu
     * @returns {Promise<void>}
     */
    async hide() {
        if (!this.#isVisible) return;

        // Hide submenu if open
        await this.#hideSubmenu();

        // Hide menu
        await this.#hideMenu();

        // Clear current context
        this.#currentTarget = null;
        this.#currentData = null;
        this.#currentFocusIndex = -1;

        this.emit('context-menu:hide');
    }

    /**
     * Adds a menu item
     * @param {Object} item - Menu item configuration
     * @param {string} item.text - Item text
     * @param {string} [item.icon] - Item icon
     * @param {Function} [item.onClick] - Click handler
     * @param {Array} [item.submenu] - Submenu items
     * @param {string} [item.accelerator] - Keyboard accelerator
     * @param {boolean} [item.disabled=false] - Whether item is disabled
     * @param {boolean} [item.visible=true] - Whether item is visible
     * @param {string} [item.type='normal'] - Item type ('normal', 'separator', 'checkbox', 'radio')
     * @param {boolean} [item.checked=false] - Whether item is checked
     * @param {string} [item.group] - Radio group name
     * @param {number} [index] - Position to insert item
     * @returns {Promise<void>}
     */
    async addItem(item, index = null) {
        if (!item || (!item.text && item.type !== 'separator')) {
            throw new Error('Item text is required for non-separator items');
        }

        const menuItem = {
            id: item.id || `item-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            text: item.text || '',
            icon: item.icon || null,
            onClick: item.onClick || null,
            submenu: item.submenu || null,
            accelerator: item.accelerator || null,
            disabled: item.disabled || false,
            visible: item.visible !== false,
            type: item.type || 'normal',
            checked: item.checked || false,
            group: item.group || null,
            data: item.data || {}
        };

        if (index !== null && index >= 0 && index < this.#menuItems.length) {
            this.#menuItems.splice(index, 0, menuItem);
        } else {
            this.#menuItems.push(menuItem);
        }

        if (this.#isVisible) {
            await this.#updateMenuItems(this.#menuItems);
        }

        this.emit('context-menu:item-added', { item: menuItem, index });
    }

    /**
     * Removes a menu item
     * @param {string} itemId - Item ID to remove
     * @returns {Promise<boolean>} True if item was removed
     */
    async removeItem(itemId) {
        const index = this.#menuItems.findIndex(item => item.id === itemId);
        if (index === -1) return false;

        const removedItem = this.#menuItems.splice(index, 1)[0];

        if (this.#isVisible) {
            await this.#updateMenuItems(this.#menuItems);
        }

        this.emit('context-menu:item-removed', { item: removedItem });
        return true;
    }

    /**
     * Updates a menu item
     * @param {string} itemId - Item ID to update
     * @param {Object} updates - Properties to update
     * @returns {Promise<boolean>} True if item was updated
     */
    async updateItem(itemId, updates) {
        const item = this.#menuItems.find(item => item.id === itemId);
        if (!item) return false;

        Object.assign(item, updates);

        if (this.#isVisible) {
            await this.#updateMenuItems(this.#menuItems);
        }

        this.emit('context-menu:item-updated', { item, updates });
        return true;
    }

    /**
     * Gets all menu items
     * @returns {Array<Object>} Array of menu items
     */
    getItems() {
        return [...this.#menuItems];
    }

    /**
     * Clears all menu items
     * @returns {Promise<void>}
     */
    async clearItems() {
        this.#menuItems = [];

        if (this.#isVisible) {
            await this.#updateMenuItems(this.#menuItems);
        }

        this.emit('context-menu:items-cleared');
    }

    /**
     * Checks if menu is visible
     * @returns {boolean} True if menu is visible
     */
    isVisible() {
        return this.#isVisible;
    }

    /**
     * Gets current target element
     * @returns {HTMLElement|null} Current target element
     */
    getCurrentTarget() {
        return this.#currentTarget;
    }

    /**
     * Gets current data
     * @returns {any} Current data
     */
    getCurrentData() {
        return this.#currentData;
    }

    /**
     * Sets up state management
     * @private
     */
    async #setupStateManagement() {
        const stateManager = this.getStateManager();
        if (!stateManager) return;

        // Subscribe to state changes
        stateManager.subscribe('contextMenu.visible', (visible) => {
            if (visible !== this.#isVisible) {
                if (visible) {
                    // External show request would need coordinates
                } else {
                    this.hide();
                }
            }
        });

        // Initialize state
        await stateManager.setState('contextMenu.initialized', true);
    }

    /**
     * Creates menu structure
     * @private
     */
    async #createMenuStructure() {
        const container = this.getContainer();
        if (!container) return;

        const config = this.getConfig();

        // Create menu element
        this.#menu = document.createElement('div');
        this.#menu.className = 'context-menu';
        this.#menu.setAttribute('role', config.accessibility.role);
        this.#menu.setAttribute('aria-label', config.accessibility.menuLabel);
        this.#menu.style.display = 'none';
        this.#menu.style.zIndex = config.zIndex;

        // Add to container
        container.appendChild(this.#menu);
    }

    /**
     * Removes menu structure
     * @private
     */
    #removeMenuStructure() {
        if (this.#menu && this.#menu.parentNode) {
            this.#menu.parentNode.removeChild(this.#menu);
        }
        this.#menu = null;
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        const config = this.getConfig();

        // Global click handler
        this.#clickHandler = (event) => {
            if (this.#isVisible && config.autoHide) {
                if (!this.#menu.contains(event.target)) {
                    this.hide();
                }
            }
        };

        // Global context menu handler
        this.#contextHandler = (event) => {
            if (this.#isVisible && config.autoHide) {
                if (!this.#menu.contains(event.target)) {
                    this.hide();
                }
            }
        };

        // Keyboard handler
        if (config.keyboard.enabled) {
            this.#keyboardHandler = (event) => {
                if (!this.#isVisible) return;

                switch (event.key) {
                    case 'Escape':
                        if (config.keyboard.closeOnEscape) {
                            event.preventDefault();
                            this.hide();
                        }
                        break;
                    case 'ArrowDown':
                        event.preventDefault();
                        this.#focusNext();
                        break;
                    case 'ArrowUp':
                        event.preventDefault();
                        this.#focusPrevious();
                        break;
                    case 'ArrowRight':
                        event.preventDefault();
                        this.#openSubmenu();
                        break;
                    case 'ArrowLeft':
                        event.preventDefault();
                        this.#closeSubmenu();
                        break;
                    case 'Enter':
                    case ' ':
                        event.preventDefault();
                        this.#activateCurrentItem();
                        break;
                    case 'Home':
                        event.preventDefault();
                        this.#focusFirst();
                        break;
                    case 'End':
                        event.preventDefault();
                        this.#focusLast();
                        break;
                }
            };
        }

        // Add global event listeners
        document.addEventListener('click', this.#clickHandler);
        document.addEventListener('contextmenu', this.#contextHandler);
        if (this.#keyboardHandler) {
            document.addEventListener('keydown', this.#keyboardHandler);
        }

        // Scroll and resize handlers
        if (config.hideOnScroll) {
            window.addEventListener('scroll', this.#clickHandler, true);
        }
        if (config.hideOnResize) {
            window.addEventListener('resize', this.#clickHandler);
        }
    }

    /**
     * Removes event handlers
     * @private
     */
    #removeEventHandlers() {
        document.removeEventListener('click', this.#clickHandler);
        document.removeEventListener('contextmenu', this.#contextHandler);
        if (this.#keyboardHandler) {
            document.removeEventListener('keydown', this.#keyboardHandler);
        }
        window.removeEventListener('scroll', this.#clickHandler, true);
        window.removeEventListener('resize', this.#clickHandler);
    }

    /**
     * Updates menu items
     * @param {Array} items - Menu items
     * @private
     */
    async #updateMenuItems(items) {
        if (!this.#menu) return;

        this.#menu.innerHTML = '';
        this.#menuItems = [...items];

        for (const item of items) {
            if (!item.visible) continue;

            const itemElement = await this.#createItemElement(item);
            this.#menu.appendChild(itemElement);
        }
    }

    /**
     * Creates item element
     * @param {Object} item - Menu item
     * @returns {Promise<HTMLElement>} Item element
     * @private
     */
    async #createItemElement(item) {
        const config = this.getConfig();
        
        if (item.type === 'separator') {
            const separator = document.createElement('div');
            separator.className = 'context-menu-separator';
            separator.setAttribute('role', config.accessibility.separatorRole);
            return separator;
        }

        const itemElement = document.createElement('div');
        itemElement.className = `context-menu-item ${item.type}`;
        itemElement.setAttribute('role', config.accessibility.itemRole);
        itemElement.setAttribute('data-item-id', item.id);
        itemElement.setAttribute('tabindex', '-1');

        if (item.disabled) {
            itemElement.classList.add('disabled');
            itemElement.setAttribute('aria-disabled', 'true');
        }

        if (item.checked && (item.type === 'checkbox' || item.type === 'radio')) {
            itemElement.classList.add('checked');
            itemElement.setAttribute('aria-checked', 'true');
        }

        // Build item content
        let content = '';

        // Icon
        if (config.showIcons) {
            let icon = '';
            if (item.icon) {
                icon = item.icon;
            } else if (item.type === 'checkbox' && item.checked) {
                icon = config.icons.checked;
            } else if (item.type === 'radio' && item.checked) {
                icon = config.icons.radio;
            }
            content += `<span class="context-menu-icon">${icon}</span>`;
        }

        // Text
        content += `<span class="context-menu-text">${this.#escapeHtml(item.text)}</span>`;

        // Accelerator
        if (config.showAccelerators && item.accelerator) {
            content += `<span class="context-menu-accelerator">${this.#escapeHtml(item.accelerator)}</span>`;
        }

        // Submenu indicator
        if (item.submenu && item.submenu.length > 0) {
            content += `<span class="context-menu-submenu-indicator">${config.icons.submenu}</span>`;
            itemElement.classList.add('has-submenu');
        }

        itemElement.innerHTML = content;

        // Add event listeners
        if (!item.disabled) {
            itemElement.addEventListener('click', (event) => {
                this.#handleItemClick(item, event);
            });

            itemElement.addEventListener('mouseenter', (event) => {
                this.#handleItemHover(item, event);
            });

            itemElement.addEventListener('mouseleave', (event) => {
                this.#handleItemLeave(item, event);
            });
        }

        return itemElement;
    }

    /**
     * Positions menu
     * @param {number} x - X coordinate
     * @param {number} y - Y coordinate
     * @private
     */
    async #positionMenu(x, y) {
        if (!this.#menu) return;

        const config = this.getConfig();
        
        // Apply initial position
        this.#menu.style.left = `${x + config.positioning.offset.x}px`;
        this.#menu.style.top = `${y + config.positioning.offset.y}px`;

        // Force layout calculation
        this.#menu.style.display = 'block';
        this.#menu.style.visibility = 'hidden';

        const menuRect = this.#menu.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        let finalX = x + config.positioning.offset.x;
        let finalY = y + config.positioning.offset.y;

        // Smart positioning
        if (config.positioning.strategy === 'smart' && config.positioning.flip) {
            // Flip horizontally if menu goes off-screen
            if (finalX + menuRect.width > viewportWidth) {
                finalX = x - menuRect.width - config.positioning.offset.x;
            }

            // Flip vertically if menu goes off-screen
            if (finalY + menuRect.height > viewportHeight) {
                finalY = y - menuRect.height - config.positioning.offset.y;
            }

            // Adjust if still off-screen
            if (config.positioning.adjust) {
                finalX = Math.max(0, Math.min(finalX, viewportWidth - menuRect.width));
                finalY = Math.max(0, Math.min(finalY, viewportHeight - menuRect.height));
            }
        }

        // Apply final position
        this.#menu.style.left = `${finalX}px`;
        this.#menu.style.top = `${finalY}px`;
        this.#menu.style.visibility = 'visible';
        this.#menu.style.display = 'none';
    }

    /**
     * Shows menu
     * @private
     */
    async #showMenu() {
        if (!this.#menu) return;

        const config = this.getConfig();

        this.#menu.style.display = 'block';
        this.#isVisible = true;

        // Animation
        if (config.animation.enabled) {
            this.#menu.style.opacity = '0';
            this.#menu.style.transform = 'scale(0.9)';
            this.#menu.style.transition = `opacity ${config.animation.duration}ms ${config.animation.easing}, transform ${config.animation.duration}ms ${config.animation.easing}`;

            // Force reflow
            this.#menu.offsetHeight;

            this.#menu.style.opacity = '1';
            this.#menu.style.transform = 'scale(1)';
        }

        // Focus first item
        if (config.keyboard.enabled) {
            this.#focusFirst();
        }

        // Update state
        await this.getStateManager()?.setState('contextMenu.visible', true);
    }

    /**
     * Hides menu
     * @private
     */
    async #hideMenu() {
        if (!this.#menu || !this.#isVisible) return;

        const config = this.getConfig();

        if (config.animation.enabled) {
            this.#menu.style.opacity = '0';
            this.#menu.style.transform = 'scale(0.9)';

            setTimeout(() => {
                if (this.#menu) {
                    this.#menu.style.display = 'none';
                    this.#menu.style.transition = '';
                }
            }, config.animation.duration);
        } else {
            this.#menu.style.display = 'none';
        }

        this.#isVisible = false;

        // Update state
        await this.getStateManager()?.setState('contextMenu.visible', false);
    }

    /**
     * Handles item click
     * @param {Object} item - Menu item
     * @param {Event} event - Click event
     * @private
     */
    async #handleItemClick(item, event) {
        if (item.disabled) return;

        event.stopPropagation();

        // Handle checkbox/radio
        if (item.type === 'checkbox') {
            item.checked = !item.checked;
            await this.#updateMenuItems(this.#menuItems);
        } else if (item.type === 'radio' && item.group) {
            // Uncheck other radio items in the same group
            this.#menuItems.forEach(otherItem => {
                if (otherItem.type === 'radio' && otherItem.group === item.group) {
                    otherItem.checked = false;
                }
            });
            item.checked = true;
            await this.#updateMenuItems(this.#menuItems);
        }

        // Call click handler
        if (item.onClick) {
            item.onClick(item, this.#currentTarget, this.#currentData);
        }

        // Emit event
        this.emit('context-menu:item-click', { 
            item, 
            target: this.#currentTarget, 
            data: this.#currentData 
        });

        // Hide menu unless it has submenu
        if (this.getConfig().hideOnClick && (!item.submenu || item.submenu.length === 0)) {
            await this.hide();
        }
    }

    /**
     * Handles item hover
     * @param {Object} item - Menu item
     * @param {Event} event - Hover event
     * @private
     */
    #handleItemHover(item, event) {
        if (item.disabled) return;

        // Focus item
        const itemElement = event.currentTarget;
        this.#focusItem(itemElement);

        // Show submenu if available
        if (item.submenu && item.submenu.length > 0) {
            this.#showSubmenu(item, itemElement);
        } else {
            this.#hideSubmenu();
        }
    }

    /**
     * Handles item leave
     * @param {Object} item - Menu item
     * @param {Event} event - Leave event
     * @private
     */
    #handleItemLeave(item, event) {
        // Hide submenu after delay
        if (item.submenu && item.submenu.length > 0) {
            const config = this.getConfig();
            if (this.#submenuTimer) {
                clearTimeout(this.#submenuTimer);
            }
            this.#submenuTimer = setTimeout(() => {
                this.#hideSubmenu();
            }, config.submenu.hideDelay);
        }
    }

    /**
     * Shows submenu
     * @param {Object} item - Menu item
     * @param {HTMLElement} itemElement - Item element
     * @private
     */
    async #showSubmenu(item, itemElement) {
        const config = this.getConfig();
        if (!config.submenu.enabled) return;

        // Clear hide timer
        if (this.#submenuTimer) {
            clearTimeout(this.#submenuTimer);
        }

        // Delay showing submenu
        this.#submenuTimer = setTimeout(async () => {
            await this.#createSubmenu(item, itemElement);
        }, config.submenu.delay);
    }

    /**
     * Creates submenu
     * @param {Object} item - Menu item
     * @param {HTMLElement} itemElement - Item element
     * @private
     */
    async #createSubmenu(item, itemElement) {
        if (!item.submenu || item.submenu.length === 0) return;

        // Remove existing submenu
        await this.#hideSubmenu();

        const config = this.getConfig();
        const container = this.getContainer();

        // Create submenu element
        this.#submenu = document.createElement('div');
        this.#submenu.className = 'context-menu context-submenu';
        this.#submenu.setAttribute('role', config.accessibility.role);
        this.#submenu.style.zIndex = config.zIndex + 1;

        // Add submenu items
        for (const subItem of item.submenu) {
            if (!subItem.visible) continue;
            const subItemElement = await this.#createItemElement(subItem);
            this.#submenu.appendChild(subItemElement);
        }

        // Position submenu
        const itemRect = itemElement.getBoundingClientRect();
        const submenuPosition = this.#calculateSubmenuPosition(itemRect);
        
        this.#submenu.style.left = `${submenuPosition.x}px`;
        this.#submenu.style.top = `${submenuPosition.y}px`;

        // Add to container
        container.appendChild(this.#submenu);

        // Show with animation
        if (config.animation.enabled) {
            this.#submenu.style.opacity = '0';
            this.#submenu.style.transform = 'scale(0.9)';
            this.#submenu.style.transition = `opacity ${config.animation.duration}ms ${config.animation.easing}, transform ${config.animation.duration}ms ${config.animation.easing}`;

            // Force reflow
            this.#submenu.offsetHeight;

            this.#submenu.style.opacity = '1';
            this.#submenu.style.transform = 'scale(1)';
        }
    }

    /**
     * Calculates submenu position
     * @param {DOMRect} itemRect - Item bounding rectangle
     * @returns {Object} Position coordinates
     * @private
     */
    #calculateSubmenuPosition(itemRect) {
        const config = this.getConfig();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        let x = itemRect.right;
        let y = itemRect.top;

        // Flip horizontally if submenu goes off-screen
        if (x + 200 > viewportWidth) { // Assume 200px submenu width
            x = itemRect.left - 200;
        }

        // Adjust vertically if submenu goes off-screen
        if (y + 200 > viewportHeight) { // Assume 200px submenu height
            y = Math.max(0, viewportHeight - 200);
        }

        return { x, y };
    }

    /**
     * Hides submenu
     * @private
     */
    async #hideSubmenu() {
        if (this.#submenuTimer) {
            clearTimeout(this.#submenuTimer);
            this.#submenuTimer = null;
        }

        if (this.#submenu) {
            this.#submenu.remove();
            this.#submenu = null;
        }
    }

    /**
     * Focus management methods
     * @private
     */
    #focusNext() {
        const items = this.#getFocusableItems();
        if (items.length === 0) return;

        this.#currentFocusIndex = (this.#currentFocusIndex + 1) % items.length;
        this.#focusItem(items[this.#currentFocusIndex]);
    }

    #focusPrevious() {
        const items = this.#getFocusableItems();
        if (items.length === 0) return;

        this.#currentFocusIndex = (this.#currentFocusIndex - 1 + items.length) % items.length;
        this.#focusItem(items[this.#currentFocusIndex]);
    }

    #focusFirst() {
        const items = this.#getFocusableItems();
        if (items.length === 0) return;

        this.#currentFocusIndex = 0;
        this.#focusItem(items[0]);
    }

    #focusLast() {
        const items = this.#getFocusableItems();
        if (items.length === 0) return;

        this.#currentFocusIndex = items.length - 1;
        this.#focusItem(items[this.#currentFocusIndex]);
    }

    #focusItem(itemElement) {
        // Remove focus from all items
        const allItems = this.#menu.querySelectorAll('.context-menu-item');
        allItems.forEach(item => item.classList.remove('focused'));

        // Focus the target item
        if (itemElement) {
            itemElement.classList.add('focused');
            itemElement.focus();
        }
    }

    #getFocusableItems() {
        return Array.from(this.#menu.querySelectorAll('.context-menu-item:not(.disabled):not([style*="display: none"])'));
    }

    #openSubmenu() {
        const items = this.#getFocusableItems();
        if (this.#currentFocusIndex >= 0 && this.#currentFocusIndex < items.length) {
            const currentItem = items[this.#currentFocusIndex];
            if (currentItem.classList.contains('has-submenu')) {
                currentItem.dispatchEvent(new MouseEvent('mouseenter'));
            }
        }
    }

    #closeSubmenu() {
        this.#hideSubmenu();
    }

    #activateCurrentItem() {
        const items = this.#getFocusableItems();
        if (this.#currentFocusIndex >= 0 && this.#currentFocusIndex < items.length) {
            const currentItem = items[this.#currentFocusIndex];
            currentItem.click();
        }
    }

    /**
     * Applies configuration
     * @private
     */
    async #applyConfiguration() {
        const config = this.getConfig();

        if (this.#menu) {
            this.#menu.style.maxHeight = `${config.maxHeight}px`;
            this.#menu.style.minWidth = `${config.minWidth}px`;
            this.#menu.style.maxWidth = `${config.maxWidth}px`;
            this.#menu.setAttribute('data-variant', config.theme.variant);
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const config = this.getConfig();
        
        if (config.theme.useSDKTheme && this.#menu) {
            this.#menu.classList.add('sdk-context-menu');
        }
        
        if (config.theme.customClass && this.#menu) {
            this.#menu.classList.add(config.theme.customClass);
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
            const prefix = `[ContextMenu:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export ContextMenu class
if (typeof window !== 'undefined') {
    window.ContextMenu = ContextMenu;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ContextMenu };
}

export { ContextMenu };
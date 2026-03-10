/**
 * OnlyOffice UI SDK Bundle
 * 
 * This file contains all SDK components bundled for OnlyOffice macro use.
 * No ES6 imports/exports - everything is in global scope.
 * 
 * @fileoverview OnlyOffice UI SDK Complete Bundle
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

(function(global, undefined) {
    'use strict';
    
    // Check if SDK registry exists
    var SDK_REGISTRY = global.parent && global.parent.Common && global.parent.Common.OnlyOfficeUISDK;
    if (!SDK_REGISTRY) {
        console.error('[OnlyOffice UI SDK] Plugin not found. Include onlyoffice-ui-sdk-plugin.js first.');
        return;
    }
    
    // =============================================================================
    // EVENTS COMPONENT
    // =============================================================================
    
    function Events() {
        this.listeners = new Map();
    }
    
    Events.prototype.on = function(event, handler) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        
        this.listeners.get(event).push(handler);
        
        var self = this;
        return function() {
            self.off(event, handler);
        };
    };
    
    Events.prototype.once = function(event, handler) {
        var self = this;
        var onceHandler = function() {
            handler.apply(this, arguments);
            self.off(event, onceHandler);
        };
        
        return this.on(event, onceHandler);
    };
    
    Events.prototype.off = function(event, handler) {
        var handlers = this.listeners.get(event);
        if (!handlers) return;
        
        var index = handlers.indexOf(handler);
        if (index > -1) {
            handlers.splice(index, 1);
        }
        
        if (handlers.length === 0) {
            this.listeners.delete(event);
        }
    };
    
    Events.prototype.emit = function(event) {
        var handlers = this.listeners.get(event);
        if (!handlers) return;
        
        var args = Array.prototype.slice.call(arguments, 1);
        
        handlers.forEach(function(handler) {
            try {
                handler.apply(null, args);
            } catch (error) {
                console.error('[Events] Error in handler for ' + event + ':', error);
            }
        });
    };
    
    Events.prototype.removeAll = function(event) {
        if (event) {
            this.listeners.delete(event);
        } else {
            this.listeners.clear();
        }
    };
    
    Events.prototype.listenerCount = function(event) {
        if (event) {
            var handlers = this.listeners.get(event);
            return handlers ? handlers.length : 0;
        }
        
        var total = 0;
        this.listeners.forEach(function(handlers) {
            total += handlers.length;
        });
        return total;
    };
    
    Events.prototype.destroy = function() {
        this.listeners.clear();
    };
    
    // =============================================================================
    // STATE COMPONENT
    // =============================================================================
    
    function State() {
        this.data = new Map();
        this.subscribers = new Map();
    }
    
    State.prototype.set = function(key, value) {
        var oldValue = this.data.get(key);
        this.data.set(key, value);
        
        if (oldValue !== value) {
            this._notify(key, value, oldValue);
        }
    };
    
    State.prototype.get = function(key, defaultValue) {
        return this.data.has(key) ? this.data.get(key) : defaultValue;
    };
    
    State.prototype.has = function(key) {
        return this.data.has(key);
    };
    
    State.prototype.delete = function(key) {
        var hadKey = this.data.has(key);
        var oldValue = this.data.get(key);
        
        if (this.data.delete(key)) {
            this._notify(key, undefined, oldValue);
            return true;
        }
        
        return false;
    };
    
    State.prototype.subscribe = function(key, callback) {
        if (!this.subscribers.has(key)) {
            this.subscribers.set(key, []);
        }
        
        this.subscribers.get(key).push(callback);
        
        var self = this;
        return function() {
            self.unsubscribe(key, callback);
        };
    };
    
    State.prototype.unsubscribe = function(key, callback) {
        var callbacks = this.subscribers.get(key);
        if (!callbacks) return;
        
        var index = callbacks.indexOf(callback);
        if (index > -1) {
            callbacks.splice(index, 1);
        }
        
        if (callbacks.length === 0) {
            this.subscribers.delete(key);
        }
    };
    
    State.prototype.update = function(updates) {
        var self = this;
        Object.keys(updates).forEach(function(key) {
            self.set(key, updates[key]);
        });
    };
    
    State.prototype.getAll = function() {
        var result = {};
        this.data.forEach(function(value, key) {
            result[key] = value;
        });
        return result;
    };
    
    State.prototype.clear = function() {
        var self = this;
        var keys = Array.from(this.data.keys());
        keys.forEach(function(key) {
            self.delete(key);
        });
    };
    
    State.prototype.keys = function() {
        return Array.from(this.data.keys());
    };
    
    State.prototype.size = function() {
        return this.data.size;
    };
    
    State.prototype.destroy = function() {
        this.data.clear();
        this.subscribers.clear();
    };
    
    State.prototype._notify = function(key, newValue, oldValue) {
        var callbacks = this.subscribers.get(key);
        if (!callbacks) return;
        
        callbacks.forEach(function(callback) {
            try {
                callback(newValue, oldValue, key);
            } catch (error) {
                console.error('[State] Error in subscriber for ' + key + ':', error);
            }
        });
    };
    
    // =============================================================================
    // SECURITY UTILITIES
    // =============================================================================
    
    var Security = {
        sanitizeInput: function(input) {
            if (typeof input !== 'string') {
                return '';
            }
            
            return input
                .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
                .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
                .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
                .replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '')
                .replace(/<form\b[^<]*(?:(?!<\/form>)<[^<]*)*<\/form>/gi, '')
                .replace(/on\w+\s*=/gi, '')
                .replace(/javascript:/gi, '')
                .replace(/vbscript:/gi, '')
                .replace(/data:(?!image\/)/gi, '');
        },
        
        sanitizeUrl: function(url) {
            if (typeof url !== 'string') {
                return '';
            }
            
            try {
                var parsed = new URL(url);
                var allowedProtocols = ['http:', 'https:', 'mailto:', 'tel:'];
                if (allowedProtocols.indexOf(parsed.protocol) === -1) {
                    return '';
                }
                return parsed.toString();
            } catch (error) {
                return '';
            }
        },
        
        escapeHtml: function(text) {
            if (typeof text !== 'string') {
                return '';
            }
            
            var entityMap = {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#x27;',
                '/': '&#x2F;'
            };
            
            return text.replace(/[&<>"'\/]/g, function(char) {
                return entityMap[char];
            });
        },
        
        validateInput: function(input, options) {
            options = options || {};
            
            if (typeof input !== 'string') {
                return false;
            }
            
            if (options.maxLength && input.length > options.maxLength) {
                return false;
            }
            
            if (options.minLength && input.length < options.minLength) {
                return false;
            }
            
            var dangerousPatterns = [
                /<script/i,
                /javascript:/i,
                /vbscript:/i,
                /on\w+\s*=/i,
                /<iframe/i,
                /<object/i,
                /<embed/i
            ];
            
            return !dangerousPatterns.some(function(pattern) {
                return pattern.test(input);
            });
        },
        
        createSafeElement: function(tagName, attributes, content) {
            var element = document.createElement(tagName);
            
            var self = this;
            Object.keys(attributes || {}).forEach(function(attr) {
                var value = attributes[attr];
                
                if (attr === 'href') {
                    element.setAttribute(attr, self.sanitizeUrl(value));
                } else if (typeof value === 'string') {
                    element.setAttribute(attr, self.escapeHtml(value));
                } else {
                    element.setAttribute(attr, value);
                }
            });
            
            if (content) {
                element.textContent = content;
            }
            
            return element;
        }
    };
    
    // =============================================================================
    // MODAL COMPONENT
    // =============================================================================
    
    function Modal(options) {
        options = options || {};
        
        this.options = {
            title: options.title || 'Modal',
            content: options.content || '',
            closable: options.closable !== false,
            overlay: options.overlay !== false,
            container: options.container || document.body,
            className: options.className || ''
        };
        
        // Copy additional options
        var self = this;
        Object.keys(options).forEach(function(key) {
            if (!(key in self.options)) {
                self.options[key] = options[key];
            }
        });
        
        this.id = 'modal-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
        this.element = null;
        this.overlay = null;
        this.isOpen = false;
        this.previousActiveElement = null;
        
        this.events = options.events;
        this.state = options.state;
        
        this._create();
    }
    
    Modal.prototype.open = function() {
        if (this.isOpen) return;
        
        this.previousActiveElement = document.activeElement;
        
        this.options.container.appendChild(this.element);
        document.body.classList.add('modal-open');
        
        var self = this;
        setTimeout(function() {
            var focusable = self.element.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
            if (focusable) {
                focusable.focus();
            } else {
                self.element.focus();
            }
        }, 100);
        
        this.isOpen = true;
        
        if (this.events) {
            this.events.emit('modal:open', { id: this.id });
        }
        
        if (this.state) {
            this.state.set('modal.' + this.id + '.open', true);
        }
    };
    
    Modal.prototype.close = function() {
        if (!this.isOpen) return;
        
        if (this.element.parentNode) {
            this.element.parentNode.removeChild(this.element);
        }
        
        document.body.classList.remove('modal-open');
        
        if (this.previousActiveElement) {
            this.previousActiveElement.focus();
        }
        
        this.isOpen = false;
        
        if (this.events) {
            this.events.emit('modal:close', { id: this.id });
        }
        
        if (this.state) {
            this.state.set('modal.' + this.id + '.open', false);
        }
    };
    
    Modal.prototype.setContent = function(content) {
        var contentEl = this.element.querySelector('.modal-content');
        if (contentEl) {
            contentEl.innerHTML = content;
        }
        this.options.content = content;
    };
    
    Modal.prototype.setTitle = function(title) {
        var titleEl = this.element.querySelector('.modal-title');
        if (titleEl) {
            titleEl.textContent = title;
        }
        this.options.title = title;
    };
    
    Modal.prototype.destroy = function() {
        if (this.isOpen) {
            this.close();
        }
        
        if (this.element && this.element.parentNode) {
            this.element.parentNode.removeChild(this.element);
        }
        
        this.element = null;
        this.overlay = null;
        
        if (this.events) {
            this.events.emit('modal:destroy', { id: this.id });
        }
    };
    
    Modal.prototype._create = function() {
        this.element = document.createElement('div');
        this.element.id = this.id;
        this.element.className = 'modal ' + this.options.className;
        this.element.setAttribute('role', 'dialog');
        this.element.setAttribute('aria-modal', 'true');
        this.element.setAttribute('aria-labelledby', this.id + '-title');
        this.element.setAttribute('tabindex', '-1');
        
        this.element.innerHTML = [
            this.options.overlay ? '<div class="modal-overlay"></div>' : '',
            '<div class="modal-dialog">',
            '<div class="modal-header">',
            '<h2 class="modal-title" id="' + this.id + '-title">' + this.options.title + '</h2>',
            this.options.closable ? '<button type="button" class="modal-close" aria-label="Close">&times;</button>' : '',
            '</div>',
            '<div class="modal-content">' + this.options.content + '</div>',
            '</div>'
        ].join('');
        
        this._addStyles();
        this._addEventListeners();
    };
    
    Modal.prototype._addStyles = function() {
        var styleId = 'onlyoffice-modal-styles';
        
        if (document.getElementById(styleId)) return;
        
        var style = document.createElement('style');
        style.id = styleId;
        style.textContent = [
            '.modal { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 1000; display: flex; align-items: center; justify-content: center; }',
            '.modal-overlay { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0, 0, 0, 0.5); }',
            '.modal-dialog { position: relative; background: white; border-radius: 6px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15); max-width: 500px; width: 90%; max-height: 80vh; overflow: auto; }',
            '.modal-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid #e1e4e8; }',
            '.modal-title { margin: 0; font-size: 18px; font-weight: 600; color: #24292e; }',
            '.modal-close { background: none; border: none; font-size: 24px; cursor: pointer; padding: 4px; line-height: 1; color: #6a737d; }',
            '.modal-close:hover { color: #24292e; }',
            '.modal-close:focus { outline: 2px solid #0366d6; outline-offset: 2px; }',
            '.modal-content { padding: 20px; }',
            'body.modal-open { overflow: hidden; }'
        ].join(' ');
        
        document.head.appendChild(style);
    };
    
    Modal.prototype._addEventListeners = function() {
        var self = this;
        
        var closeBtn = this.element.querySelector('.modal-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', function() {
                self.close();
            });
        }
        
        var overlay = this.element.querySelector('.modal-overlay');
        if (overlay) {
            overlay.addEventListener('click', function() {
                if (self.options.closable) {
                    self.close();
                }
            });
        }
        
        this.element.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && self.options.closable) {
                self.close();
            }
            
            if (e.key === 'Tab') {
                self._trapFocus(e);
            }
        });
    };
    
    Modal.prototype._trapFocus = function(e) {
        var focusableElements = this.element.querySelectorAll(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        
        var firstElement = focusableElements[0];
        var lastElement = focusableElements[focusableElements.length - 1];
        
        if (e.shiftKey) {
            if (document.activeElement === firstElement) {
                lastElement.focus();
                e.preventDefault();
            }
        } else {
            if (document.activeElement === lastElement) {
                firstElement.focus();
                e.preventDefault();
            }
        }
    };
    
    // =============================================================================
    // TABLE COMPONENT
    // =============================================================================
    
    function Table(options) {
        options = options || {};
        
        this.options = {
            columns: options.columns || [],
            data: options.data || [],
            sortable: options.sortable !== false,
            selectable: options.selectable || false,
            container: options.container || document.body,
            className: options.className || '',
            caption: options.caption || ''
        };
        
        // Copy additional options
        var self = this;
        Object.keys(options).forEach(function(key) {
            if (!(key in self.options)) {
                self.options[key] = options[key];
            }
        });
        
        this.id = 'table-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
        this.element = null;
        this.sortDirection = {};
        this.selectedRows = new Set();
        
        this.events = options.events;
        this.state = options.state;
        
        this._create();
        this._render();
    }
    
    Table.prototype.setData = function(data) {
        this.options.data = data;
        this.selectedRows.clear();
        this._render();
        
        if (this.events) {
            this.events.emit('table:data-changed', { id: this.id, data: data });
        }
        
        if (this.state) {
            this.state.set('table.' + this.id + '.data', data);
        }
    };
    
    Table.prototype.addRow = function(row) {
        this.options.data.push(row);
        this._render();
        
        if (this.events) {
            this.events.emit('table:row-added', { id: this.id, row: row });
        }
    };
    
    Table.prototype.removeRow = function(index) {
        if (index >= 0 && index < this.options.data.length) {
            var row = this.options.data.splice(index, 1)[0];
            this.selectedRows.delete(index);
            this._render();
            
            if (this.events) {
                this.events.emit('table:row-removed', { id: this.id, row: row, index: index });
            }
        }
    };
    
    Table.prototype.sort = function(column) {
        if (!this.options.sortable) return;
        
        var direction = this.sortDirection[column] === 'asc' ? 'desc' : 'asc';
        this.sortDirection = {};
        this.sortDirection[column] = direction;
        
        this.options.data.sort(function(a, b) {
            var aVal = a[column];
            var bVal = b[column];
            
            if (aVal < bVal) return direction === 'asc' ? -1 : 1;
            if (aVal > bVal) return direction === 'asc' ? 1 : -1;
            return 0;
        });
        
        this._render();
        
        if (this.events) {
            this.events.emit('table:sorted', { id: this.id, column: column, direction: direction });
        }
    };
    
    Table.prototype.getSelectedRows = function() {
        var self = this;
        return Array.from(this.selectedRows).map(function(index) {
            return self.options.data[index];
        });
    };
    
    Table.prototype.clearSelection = function() {
        this.selectedRows.clear();
        this._updateSelection();
        
        if (this.events) {
            this.events.emit('table:selection-cleared', { id: this.id });
        }
    };
    
    Table.prototype.destroy = function() {
        if (this.element && this.element.parentNode) {
            this.element.parentNode.removeChild(this.element);
        }
        
        this.element = null;
        
        if (this.events) {
            this.events.emit('table:destroy', { id: this.id });
        }
    };
    
    Table.prototype._create = function() {
        this.element = document.createElement('div');
        this.element.id = this.id;
        this.element.className = 'table-container ' + this.options.className;
        
        if (typeof this.options.container === 'string') {
            var container = document.querySelector(this.options.container);
            if (container) {
                container.appendChild(this.element);
            }
        } else {
            this.options.container.appendChild(this.element);
        }
        
        this._addStyles();
    };
    
    Table.prototype._render = function() {
        var columns = this.options.columns;
        var data = this.options.data;
        var caption = this.options.caption;
        var sortable = this.options.sortable;
        var selectable = this.options.selectable;
        
        var html = '<table class="data-table" role="table">';
        
        if (caption) {
            html += '<caption>' + caption + '</caption>';
        }
        
        html += '<thead><tr>';
        
        if (selectable) {
            html += '<th scope="col" class="select-column">' +
                    '<input type="checkbox" id="' + this.id + '-select-all" aria-label="Select all rows">' +
                    '</th>';
        }
        
        var self = this;
        columns.forEach(function(column) {
            var sortClass = self.sortDirection[column.key] ? 'sorted-' + self.sortDirection[column.key] : '';
            var sortableAttr = sortable ? 'data-sortable="true"' : '';
            var ariaSortAttr = self.sortDirection[column.key] ? 
                'aria-sort="' + self.sortDirection[column.key] + 'ending"' : 'aria-sort="none"';
            
            html += '<th scope="col" class="column-header ' + sortClass + '" ' +
                    'data-column="' + column.key + '" ' +
                    sortableAttr + ' ' +
                    (sortable ? 'tabindex="0" ' : '') +
                    (sortable ? ariaSortAttr : '') + '>' +
                    column.title +
                    (sortable ? '<span class="sort-indicator" aria-hidden="true"></span>' : '') +
                    '</th>';
        });
        
        html += '</tr></thead><tbody>';
        
        data.forEach(function(row, index) {
            var selected = self.selectedRows.has(index);
            html += '<tr class="' + (selected ? 'selected' : '') + '" data-index="' + index + '">';
            
            if (selectable) {
                html += '<td class="select-column">' +
                        '<input type="checkbox" id="' + self.id + '-row-' + index + '" ' +
                        (selected ? 'checked' : '') + ' aria-label="Select row ' + (index + 1) + '">' +
                        '</td>';
            }
            
            columns.forEach(function(column) {
                var value = row[column.key] || '';
                html += '<td data-column="' + column.key + '">' + value + '</td>';
            });
            
            html += '</tr>';
        });
        
        html += '</tbody></table>';
        
        this.element.innerHTML = html;
        this._addEventListeners();
    };
    
    Table.prototype._addEventListeners = function() {
        var table = this.element.querySelector('table');
        var self = this;
        
        if (this.options.sortable) {
            table.addEventListener('click', function(e) {
                var header = e.target.closest('th[data-sortable="true"]');
                if (header) {
                    var column = header.getAttribute('data-column');
                    self.sort(column);
                }
            });
            
            table.addEventListener('keydown', function(e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    var header = e.target.closest('th[data-sortable="true"]');
                    if (header) {
                        e.preventDefault();
                        var column = header.getAttribute('data-column');
                        self.sort(column);
                    }
                }
            });
        }
        
        if (this.options.selectable) {
            var selectAll = table.querySelector('#' + this.id + '-select-all');
            if (selectAll) {
                selectAll.addEventListener('change', function(e) {
                    if (e.target.checked) {
                        self.options.data.forEach(function(_, index) {
                            self.selectedRows.add(index);
                        });
                    } else {
                        self.selectedRows.clear();
                    }
                    self._updateSelection();
                });
            }
            
            table.addEventListener('change', function(e) {
                if (e.target.type === 'checkbox' && e.target !== selectAll) {
                    var row = e.target.closest('tr');
                    var index = parseInt(row.getAttribute('data-index'));
                    
                    if (e.target.checked) {
                        self.selectedRows.add(index);
                    } else {
                        self.selectedRows.delete(index);
                    }
                    
                    self._updateSelection();
                    
                    if (self.events) {
                        self.events.emit('table:row-selected', {
                            id: self.id,
                            index: index,
                            selected: e.target.checked,
                            row: self.options.data[index]
                        });
                    }
                }
            });
        }
    };
    
    Table.prototype._updateSelection = function() {
        var table = this.element.querySelector('table');
        var selectAll = table.querySelector('#' + this.id + '-select-all');
        var self = this;
        
        table.querySelectorAll('tbody tr').forEach(function(row) {
            var index = parseInt(row.getAttribute('data-index'));
            var checkbox = row.querySelector('input[type="checkbox"]');
            
            if (self.selectedRows.has(index)) {
                row.classList.add('selected');
                if (checkbox) checkbox.checked = true;
            } else {
                row.classList.remove('selected');
                if (checkbox) checkbox.checked = false;
            }
        });
        
        if (selectAll) {
            var totalRows = this.options.data.length;
            var selectedCount = this.selectedRows.size;
            
            selectAll.checked = selectedCount === totalRows && totalRows > 0;
            selectAll.indeterminate = selectedCount > 0 && selectedCount < totalRows;
        }
    };
    
    Table.prototype._addStyles = function() {
        var styleId = 'onlyoffice-table-styles';
        
        if (document.getElementById(styleId)) return;
        
        var style = document.createElement('style');
        style.id = styleId;
        style.textContent = [
            '.table-container { overflow-x: auto; }',
            '.data-table { width: 100%; border-collapse: collapse; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }',
            '.data-table th, .data-table td { padding: 8px 12px; text-align: left; border-bottom: 1px solid #e1e4e8; }',
            '.data-table th { background-color: #f6f8fa; font-weight: 600; color: #24292e; }',
            '.data-table th[data-sortable="true"] { cursor: pointer; user-select: none; position: relative; }',
            '.data-table th[data-sortable="true"]:hover { background-color: #f1f3f4; }',
            '.data-table th[data-sortable="true"]:focus { outline: 2px solid #0366d6; outline-offset: -2px; }',
            '.sort-indicator { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); }',
            '.sorted-asc .sort-indicator::after { content: "↑"; }',
            '.sorted-desc .sort-indicator::after { content: "↓"; }',
            '.data-table tbody tr:hover { background-color: #f6f8fa; }',
            '.data-table tbody tr.selected { background-color: #e1f5fe; }',
            '.select-column { width: 40px; text-align: center; }',
            '.data-table caption { text-align: left; font-weight: 600; margin-bottom: 8px; color: #24292e; }'
        ].join(' ');
        
        document.head.appendChild(style);
    };
    
    // =============================================================================
    // ONLYOFFICE API COMPONENT
    // =============================================================================
    
    function OnlyOfficeAPI(options) {
        options = options || {};
        
        this.options = {
            documentUrl: options.documentUrl || '',
            documentType: options.documentType || 'cell',
            documentTitle: options.documentTitle || 'Document',
            editorConfig: options.editorConfig || {},
            events: options.events || {}
        };
        
        // Copy additional options
        var self = this;
        Object.keys(options).forEach(function(key) {
            if (!(key in self.options)) {
                self.options[key] = options[key];
            }
        });
        
        this.isReady = false;
        this.editor = null;
        this.document = null;
        this.listeners = new Map();
        
        this._init();
    }
    
    OnlyOfficeAPI.prototype._init = function() {
        if (typeof window.DocsAPI !== 'undefined') {
            this.isReady = true;
            this._emit('ready');
        } else {
            this._waitForAPI();
        }
    };
    
    OnlyOfficeAPI.prototype._waitForAPI = function() {
        var self = this;
        var checkAPI = function() {
            if (typeof window.DocsAPI !== 'undefined') {
                self.isReady = true;
                self._emit('ready');
            } else {
                setTimeout(checkAPI, 100);
            }
        };
        
        checkAPI();
    };
    
    OnlyOfficeAPI.prototype.createEditor = function(containerId, config) {
        var self = this;
        config = config || {};
        
        return new Promise(function(resolve, reject) {
            if (!self.isReady) {
                reject(new Error('OnlyOffice API not ready'));
                return;
            }
            
            var container = typeof containerId === 'string' 
                ? document.getElementById(containerId) 
                : containerId;
                
            if (!container) {
                reject(new Error('Container not found'));
                return;
            }
            
            var editorConfig = {
                width: '100%',
                height: '400px',
                type: 'desktop',
                documentType: self.options.documentType,
                document: {
                    fileType: self._getFileType(self.options.documentType),
                    key: self._generateKey(),
                    title: self.options.documentTitle,
                    url: self.options.documentUrl
                },
                editorConfig: {
                    mode: 'edit',
                    lang: 'en'
                },
                events: {
                    onAppReady: function() {
                        self._emit('editor:ready');
                        resolve(self.editor);
                    },
                    onDocumentStateChange: function(event) {
                        self._emit('document:changed', event);
                    },
                    onError: function(event) {
                        self._emit('editor:error', event);
                        reject(new Error('Editor error: ' + event.data));
                    }
                }
            };
            
            // Merge config
            Object.keys(config).forEach(function(key) {
                if (key === 'document') {
                    Object.keys(config.document).forEach(function(docKey) {
                        editorConfig.document[docKey] = config.document[docKey];
                    });
                } else if (key === 'editorConfig') {
                    Object.keys(config.editorConfig).forEach(function(editorKey) {
                        editorConfig.editorConfig[editorKey] = config.editorConfig[editorKey];
                    });
                } else {
                    editorConfig[key] = config[key];
                }
            });
            
            try {
                self.editor = new window.DocsAPI.DocEditor(container, editorConfig);
            } catch (error) {
                reject(error);
            }
        });
    };
    
    OnlyOfficeAPI.prototype.getContent = function() {
        var self = this;
        return new Promise(function(resolve, reject) {
            if (!self.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            try {
                self.editor.downloadAs('docx', function(data) {
                    resolve(data);
                });
            } catch (error) {
                reject(error);
            }
        });
    };
    
    OnlyOfficeAPI.prototype.insertText = function(text) {
        var self = this;
        return new Promise(function(resolve, reject) {
            if (!self.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            try {
                self.editor.executeMethod('PutText', [text]);
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    };
    
    OnlyOfficeAPI.prototype.insertImage = function(imageUrl, options) {
        var self = this;
        options = options || {};
        
        return new Promise(function(resolve, reject) {
            if (!self.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            var imageConfig = {
                url: imageUrl,
                width: options.width || 100,
                height: options.height || 100
            };
            
            Object.keys(options).forEach(function(key) {
                if (!(key in imageConfig)) {
                    imageConfig[key] = options[key];
                }
            });
            
            try {
                self.editor.executeMethod('AddImage', [imageConfig]);
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    };
    
    OnlyOfficeAPI.prototype.save = function() {
        var self = this;
        return new Promise(function(resolve, reject) {
            if (!self.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            try {
                self.editor.executeMethod('Save');
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    };
    
    OnlyOfficeAPI.prototype.close = function() {
        if (this.editor) {
            try {
                this.editor.destroyEditor();
            } catch (error) {
                console.error('Error closing editor:', error);
            }
            this.editor = null;
        }
    };
    
    OnlyOfficeAPI.prototype.on = function(event, handler) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        
        this.listeners.get(event).push(handler);
        
        var self = this;
        return function() {
            self.off(event, handler);
        };
    };
    
    OnlyOfficeAPI.prototype.off = function(event, handler) {
        var handlers = this.listeners.get(event);
        if (!handlers) return;
        
        var index = handlers.indexOf(handler);
        if (index > -1) {
            handlers.splice(index, 1);
        }
        
        if (handlers.length === 0) {
            this.listeners.delete(event);
        }
    };
    
    OnlyOfficeAPI.prototype.getEditor = function() {
        return this.editor;
    };
    
    OnlyOfficeAPI.prototype.isEditorReady = function() {
        return this.editor !== null;
    };
    
    OnlyOfficeAPI.prototype.getDocumentInfo = function() {
        return {
            type: this.options.documentType,
            title: this.options.documentTitle,
            url: this.options.documentUrl,
            isReady: this.isReady,
            hasEditor: this.editor !== null
        };
    };
    
    OnlyOfficeAPI.prototype.destroy = function() {
        this.close();
        this.listeners.clear();
        this.isReady = false;
        this.document = null;
    };
    
    OnlyOfficeAPI.prototype._emit = function(event, data) {
        var handlers = this.listeners.get(event);
        if (!handlers) return;
        
        handlers.forEach(function(handler) {
            try {
                handler(data);
            } catch (error) {
                console.error('[OnlyOfficeAPI] Error in handler for ' + event + ':', error);
            }
        });
    };
    
    OnlyOfficeAPI.prototype._getFileType = function(documentType) {
        var typeMap = {
            text: 'docx',
            spreadsheet: 'xlsx',
            presentation: 'pptx'
        };
        
        return typeMap[documentType] || 'docx';
    };
    
    OnlyOfficeAPI.prototype._generateKey = function() {
        return 'doc_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    };
    
    // =============================================================================
    // MAIN SDK CLASS
    // =============================================================================
    
    function OnlyOfficeSDK(options) {
        options = options || {};
        
        this.container = this._getContainer(options.container || document.body);
        this.events = new Events();
        this.state = new State();
        this.onlyoffice = new OnlyOfficeAPI(options.onlyoffice || {});
        
        this.components = new Map();
        
        this._init();
    }
    
    OnlyOfficeSDK.prototype.createModal = function(options) {
        options = options || {};
        var modal = new Modal({
            container: this.container,
            events: this.events,
            state: this.state
        });
        
        // Merge options
        Object.keys(options).forEach(function(key) {
            modal.options[key] = options[key];
        });
        
        this.components.set(modal.id, modal);
        return modal;
    };
    
    OnlyOfficeSDK.prototype.createTable = function(options) {
        options = options || {};
        var table = new Table({
            container: this.container,
            events: this.events,
            state: this.state
        });
        
        // Merge options
        Object.keys(options).forEach(function(key) {
            table.options[key] = options[key];
        });
        
        this.components.set(table.id, table);
        return table;
    };
    
    OnlyOfficeSDK.prototype.setHTML = function(element, html) {
        element.innerHTML = Security.sanitizeInput(html);
    };
    
    OnlyOfficeSDK.prototype.on = function(event, handler) {
        return this.events.on(event, handler);
    };
    
    OnlyOfficeSDK.prototype.emit = function(event, data) {
        this.events.emit(event, data);
    };
    
    OnlyOfficeSDK.prototype.destroy = function() {
        var self = this;
        this.components.forEach(function(component) {
            if (component.destroy) {
                component.destroy();
            }
        });
        this.components.clear();
        
        this.events.destroy();
        this.state.destroy();
        this.onlyoffice.destroy();
    };
    
    OnlyOfficeSDK.prototype._getContainer = function(container) {
        if (typeof container === 'string') {
            var element = document.querySelector(container);
            if (!element) {
                throw new Error('Container not found: ' + container);
            }
            return element;
        }
        
        if (container && container.nodeType === 1) { // Node.ELEMENT_NODE
            return container;
        }
        
        throw new Error('Invalid container');
    };
    
    OnlyOfficeSDK.prototype._init = function() {
        this.container.classList.add('onlyoffice-sdk');
        
        if (!this.container.getAttribute('role')) {
            this.container.setAttribute('role', 'application');
        }
        
        var self = this;
        this.onlyoffice.on('ready', function() {
            self.emit('sdk:ready');
        });
        
        this.onlyoffice.on('error', function(error) {
            self.emit('sdk:error', error);
        });
    };
    
    // =============================================================================
    // REGISTER COMPONENTS IN GLOBAL SDK
    // =============================================================================
    
    SDK_REGISTRY.Events = Events;
    SDK_REGISTRY.State = State;
    SDK_REGISTRY.Modal = Modal;
    SDK_REGISTRY.Table = Table;
    SDK_REGISTRY.OnlyOfficeAPI = OnlyOfficeAPI;
    SDK_REGISTRY.Security = Security;
    SDK_REGISTRY.SDK = OnlyOfficeSDK;
    
    // Update createSDK method to use the registered constructor
    SDK_REGISTRY.createSDK = function(options) {
        return new OnlyOfficeSDK(options);
    };
    
    console.log('[OnlyOffice UI SDK] Components loaded successfully');
    console.log('[OnlyOffice UI SDK] Available via parent.OnlyOfficeUISDK or parent.Common.OnlyOfficeUISDK');
    
    // For macro usage, also register in a simple global
    if (!global.OnlyOfficeUISDK) {
        global.OnlyOfficeUISDK = SDK_REGISTRY;
    }
    
})(window, undefined);

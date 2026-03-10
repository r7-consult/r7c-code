/**
 * @fileoverview Accessible DataGrid Component for OnlyOffice UI SDK (WCAG 2.1 AA Compliant)
 * @description Fully accessible data grid with comprehensive WCAG support
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ErrorHandler, ComponentError, ValidationError } from '../../core/error-handler.js';
import { createPrivateProperties } from '../../utils/private-properties.js';
import { 
    accessibility, 
    AriaRoles, 
    AriaProperties, 
    KeyCodes 
} from '../../utils/accessibility.js';
import '../../utils/browser-compatibility.js';

// Create private properties for browser compatibility
const _private = createPrivateProperties(AccessibleDataGrid, [
    'element',
    'config',
    'state',
    'errorHandler',
    'tableElement',
    'headerElement',
    'bodyElement',
    'footerElement',
    'currentCell',
    'columnHeaders',
    'rowElements',
    'keyboardHandler',
    'clickHandler',
    'resizeHandler',
    'liveRegion',
    'focusManager',
    'virtualScrolling',
    'gridId',
    'labelId',
    'descriptionId'
]);

/**
 * Accessible DataGrid Component
 * WCAG 2.1 AA compliant data grid with comprehensive accessibility support
 */
class AccessibleDataGrid {
    /**
     * Creates a new accessible data grid instance
     * @param {Object} options - Component options
     */
    constructor(options) {
        options = options || {};
        
        try {
            // Initialize private properties
            _private.config.set(this, {
                columns: [],
                data: [],
                sortable: true,
                filterable: true,
                selectable: true,
                multiSelect: false,
                virtualScrolling: false, // Disabled for better accessibility
                rowHeight: 40,
                headerHeight: 48,
                pageSize: 50,
                enableKeyboardNavigation: true,
                announceChanges: true,
                enableCellEditing: false,
                allowColumnResize: true,
                caption: 'Data table',
                summary: null,
                ...options
            });
            
            _private.state.set(this, {
                data: [],
                filteredData: [],
                columns: [],
                sortColumn: null,
                sortDirection: 'none', // 'asc', 'desc', 'none'
                selection: new Set(),
                filters: new Map(),
                currentRow: 0,
                currentColumn: 0,
                editingCell: null,
                loading: false
            });
            
            // Generate unique IDs for accessibility
            var timestamp = Date.now();
            _private.gridId.set(this, 'grid-' + timestamp);
            _private.labelId.set(this, 'grid-label-' + timestamp);
            _private.descriptionId.set(this, 'grid-desc-' + timestamp);
            
            // Initialize error handler
            var errorHandler = new ErrorHandler({
                logLevel: options.debug ? 'debug' : 'error',
                enableRecovery: true
            });
            _private.errorHandler.set(this, errorHandler);
            
            // Initialize component
            this._initialize(options.container);
            
        } catch (error) {
            throw new ComponentError('AccessibleDataGrid', 'constructor', error.message, error);
        }
    }

    /**
     * Sets column definitions
     * @param {Array} columns - Column definitions
     * @returns {Promise<void>}
     */
    setColumns(columns) {
        var self = this;
        
        return new Promise(function(resolve, reject) {
            try {
                if (!Array.isArray(columns)) {
                    reject(new ValidationError('columns', columns, { type: 'array', required: true }));
                    return;
                }
                
                var processedColumns = columns.map(function(col, index) {
                    return {
                        key: col.key || 'col_' + index,
                        title: col.title || col.key || 'Column ' + (index + 1),
                        width: col.width || 'auto',
                        type: col.type || 'text',
                        sortable: col.sortable !== false && _private.config.get(self).sortable,
                        filterable: col.filterable !== false && _private.config.get(self).filterable,
                        resizable: col.resizable !== false && _private.config.get(self).allowColumnResize,
                        formatter: col.formatter || self._getDefaultFormatter(col.type),
                        hidden: col.hidden || false,
                        required: col.required || false,
                        ...col
                    };
                });
                
                _private.state.get(self).columns = processedColumns;
                
                self._renderHeader().then(function() {
                    self._renderBody().then(function() {
                        self._announceStructureChange('Columns updated. ' + processedColumns.length + ' columns available.');
                        resolve();
                    });
                });
                
            } catch (error) {
                reject(new ComponentError('AccessibleDataGrid', 'setColumns', error.message, error));
            }
        });
    }

    /**
     * Sets data for the grid
     * @param {Array} data - Array of data objects
     * @returns {Promise<void>}
     */
    setData(data) {
        var self = this;
        
        return new Promise(function(resolve, reject) {
            try {
                if (!Array.isArray(data)) {
                    reject(new ValidationError('data', data, { type: 'array', required: true }));
                    return;
                }
                
                var state = _private.state.get(self);
                state.data = data;
                state.filteredData = data.slice(); // Copy for filtering
                state.selection.clear();
                state.currentRow = 0;
                state.currentColumn = 0;
                
                self._applyFiltersAndSort().then(function() {
                    self._renderBody().then(function() {
                        self._updateSummary();
                        self._announceDataChange('Data updated. ' + data.length + ' rows available.');
                        resolve();
                    });
                });
                
            } catch (error) {
                reject(new ComponentError('AccessibleDataGrid', 'setData', error.message, error));
            }
        });
    }

    /**
     * Sorts data by column
     * @param {string} columnKey - Column key to sort by
     * @param {string} [direction] - Sort direction ('asc', 'desc', 'none')
     * @returns {Promise<void>}
     */
    sortBy(columnKey, direction) {
        var self = this;
        
        return new Promise(function(resolve) {
            var state = _private.state.get(self);
            var column = state.columns.find(function(col) { return col.key === columnKey; });
            
            if (!column || !column.sortable) {
                resolve();
                return;
            }
            
            // Determine direction
            if (!direction) {
                if (state.sortColumn === columnKey) {
                    direction = state.sortDirection === 'asc' ? 'desc' : 
                               state.sortDirection === 'desc' ? 'none' : 'asc';
                } else {
                    direction = 'asc';
                }
            }
            
            state.sortColumn = direction === 'none' ? null : columnKey;
            state.sortDirection = direction;
            
            self._applyFiltersAndSort().then(function() {
                self._renderBody().then(function() {
                    self._updateSortIndicators();
                    
                    var announcement = direction === 'none' ? 
                        'Sort removed from ' + column.title :
                        'Sorted by ' + column.title + ' ' + direction + 'ending';
                    self._announceDataChange(announcement);
                    
                    resolve();
                });
            });
        });
    }

    /**
     * Filters data
     * @param {string} columnKey - Column key to filter
     * @param {any} value - Filter value
     * @returns {Promise<void>}
     */
    filterBy(columnKey, value) {
        var self = this;
        
        return new Promise(function(resolve) {
            var state = _private.state.get(self);
            
            if (value === null || value === undefined || value === '') {
                state.filters.delete(columnKey);
            } else {
                state.filters.set(columnKey, value);
            }
            
            self._applyFiltersAndSort().then(function() {
                self._renderBody().then(function() {
                    var filteredCount = state.filteredData.length;
                    var totalCount = state.data.length;
                    
                    var announcement = 'Filter applied. ' + filteredCount + ' of ' + totalCount + ' rows shown.';
                    self._announceDataChange(announcement);
                    
                    resolve();
                });
            });
        });
    }

    /**
     * Moves focus to specific cell
     * @param {number} row - Row index
     * @param {number} column - Column index
     */
    focusCell(row, column) {
        var state = _private.state.get(this);
        var tableBody = _private.bodyElement.get(this);
        
        if (!tableBody) return;
        
        // Validate indices
        var maxRow = state.filteredData.length - 1;
        var maxColumn = state.columns.length - 1;
        
        row = Math.max(0, Math.min(row, maxRow));
        column = Math.max(0, Math.min(column, maxColumn));
        
        state.currentRow = row;
        state.currentColumn = column;
        
        var cell = this._getCellElement(row, column);
        if (cell) {
            this._setCurrentCell(cell);
            cell.focus();
        }
    }

    /**
     * Gets selected rows
     * @returns {Array} Selected row data
     */
    getSelectedRows() {
        var state = _private.state.get(this);
        var selected = [];
        
        state.selection.forEach(function(index) {
            if (state.filteredData[index]) {
                selected.push(state.filteredData[index]);
            }
        });
        
        return selected;
    }

    /**
     * Selects rows
     * @param {Array|number} indices - Row indices to select
     * @param {boolean} [extend=false] - Extend selection or replace
     */
    selectRows(indices, extend) {
        var state = _private.state.get(this);
        
        if (!Array.isArray(indices)) {
            indices = [indices];
        }
        
        if (!extend) {
            state.selection.clear();
        }
        
        var config = _private.config.get(this);
        
        indices.forEach(function(index) {
            if (index >= 0 && index < state.filteredData.length) {
                if (!config.multiSelect && state.selection.size > 0) {
                    state.selection.clear();
                }
                state.selection.add(index);
            }
        });
        
        this._updateSelectionDisplay();
        this._announceSelectionChange();
    }

    /**
     * Gets the grid element
     * @returns {HTMLElement} Grid element
     */
    getElement() {
        return _private.element.get(this);
    }

    /**
     * Destroys the grid
     * @returns {Promise<void>}
     */
    destroy() {
        var self = this;
        
        return new Promise(function(resolve) {
            try {
                self._cleanup();
                resolve();
            } catch (error) {
                console.error('Error destroying data grid:', error);
                resolve();
            }
        });
    }

    /**
     * Initializes the data grid
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    _initialize(container) {
        // Setup container
        this._setupContainer(container);
        
        // Create grid structure
        this._createGridStructure();
        
        // Setup accessibility
        this._setupAccessibility();
        
        // Setup event handlers
        this._setupEventHandlers();
        
        // Initialize with config data
        var config = _private.config.get(this);
        if (config.columns.length > 0) {
            this.setColumns(config.columns);
        }
        if (config.data.length > 0) {
            this.setData(config.data);
        }
    }

    /**
     * Sets up the container
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    _setupContainer(container) {
        var element;
        
        if (typeof container === 'string') {
            element = document.querySelector(container);
            if (!element) {
                throw new Error('Container element not found: ' + container);
            }
        } else if (container && container.nodeType === Node.ELEMENT_NODE) {
            element = container;
        } else {
            throw new Error('Invalid container: must be an element or selector string');
        }
        
        _private.element.set(this, element);
    }

    /**
     * Creates the grid structure
     * @private
     */
    _createGridStructure() {
        var element = _private.element.get(this);
        var config = _private.config.get(this);
        var gridId = _private.gridId.get(this);
        var labelId = _private.labelId.get(this);
        var descriptionId = _private.descriptionId.get(this);
        
        if (!element) return;
        
        element.innerHTML = '';
        element.className = 'accessible-data-grid';
        element.setAttribute('role', 'application');
        element.setAttribute('aria-label', 'Data grid');
        
        // Create label
        var label = document.createElement('div');
        label.id = labelId;
        label.className = 'grid-label';
        label.innerHTML = '<h3>' + this._escapeHtml(config.caption) + '</h3>';
        
        // Create description  
        var description = document.createElement('div');
        description.id = descriptionId;
        description.className = 'grid-description sr-only';
        description.textContent = config.summary || 'Use arrow keys to navigate, Space to select, Enter to activate.';
        
        // Create table
        var table = document.createElement('table');
        table.id = gridId;
        table.className = 'accessible-grid-table';
        table.setAttribute('role', 'grid');
        table.setAttribute('aria-labelledby', labelId);
        table.setAttribute('aria-describedby', descriptionId);
        table.setAttribute('aria-multiselectable', config.multiSelect ? 'true' : 'false');
        
        // Create table sections
        var thead = document.createElement('thead');
        thead.className = 'grid-header';
        thead.setAttribute('role', 'rowgroup');
        _private.headerElement.set(this, thead);
        
        var tbody = document.createElement('tbody');
        tbody.className = 'grid-body';
        tbody.setAttribute('role', 'rowgroup');
        _private.bodyElement.set(this, tbody);
        
        var tfoot = document.createElement('tfoot');
        tfoot.className = 'grid-footer';
        tfoot.setAttribute('role', 'rowgroup');
        _private.footerElement.set(this, tfoot);
        
        table.appendChild(thead);
        table.appendChild(tbody);
        table.appendChild(tfoot);
        _private.tableElement.set(this, table);
        
        // Assemble grid
        element.appendChild(label);
        element.appendChild(description);
        element.appendChild(table);
        
        // Create footer with summary
        this._createFooter();
    }

    /**
     * Creates the footer with grid summary
     * @private
     */
    _createFooter() {
        var footer = _private.footerElement.get(this);
        if (!footer) return;
        
        var footerRow = document.createElement('tr');
        footerRow.className = 'grid-summary-row';
        
        var footerCell = document.createElement('td');
        footerCell.className = 'grid-summary-cell';
        footerCell.setAttribute('role', 'status');
        footerCell.setAttribute('aria-live', 'polite');
        footerCell.id = 'grid-summary-' + Date.now();
        
        footerRow.appendChild(footerCell);
        footer.appendChild(footerRow);
    }

    /**
     * Sets up accessibility features
     * @private
     */
    _setupAccessibility() {
        // Register with accessibility manager
        accessibility.registerComponent(this);
        
        // Create live region for announcements
        var liveRegion = accessibility.screenReader.createLiveRegion(
            'datagrid-announcements-' + Date.now(), 
            'polite'
        );
        _private.liveRegion.set(this, liveRegion);
        
        // Setup focus management
        var focusManager = accessibility.focusManager;
        _private.focusManager.set(this, focusManager);
    }

    /**
     * Sets up event handlers
     * @private
     */
    _setupEventHandlers() {
        var self = this;
        var config = _private.config.get(this);
        
        if (!config.enableKeyboardNavigation) return;
        
        var keyboardHandler = function(event) {
            if (!self._isGridFocused()) return;
            
            var handled = false;
            
            switch (event.keyCode) {
                case KeyCodes.ARROW_RIGHT:
                    self._moveHorizontal(1);
                    handled = true;
                    break;
                case KeyCodes.ARROW_LEFT:
                    self._moveHorizontal(-1);
                    handled = true;
                    break;
                case KeyCodes.ARROW_DOWN:
                    self._moveVertical(1);
                    handled = true;
                    break;
                case KeyCodes.ARROW_UP:
                    self._moveVertical(-1);
                    handled = true;
                    break;
                case KeyCodes.HOME:
                    if (event.ctrlKey) {
                        self.focusCell(0, 0);
                    } else {
                        self.focusCell(_private.state.get(self).currentRow, 0);
                    }
                    handled = true;
                    break;
                case KeyCodes.END:
                    var state = _private.state.get(self);
                    if (event.ctrlKey) {
                        self.focusCell(state.filteredData.length - 1, state.columns.length - 1);
                    } else {
                        self.focusCell(state.currentRow, state.columns.length - 1);
                    }
                    handled = true;
                    break;
                case KeyCodes.PAGE_UP:
                    self._moveVertical(-config.pageSize);
                    handled = true;
                    break;
                case KeyCodes.PAGE_DOWN:
                    self._moveVertical(config.pageSize);
                    handled = true;
                    break;
                case KeyCodes.SPACE:
                    if (config.selectable) {
                        self._toggleRowSelection();
                        handled = true;
                    }
                    break;
                case KeyCodes.ENTER:
                    self._activateCell();
                    handled = true;
                    break;
            }
            
            if (handled) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        _private.keyboardHandler.set(this, keyboardHandler);
        
        var clickHandler = function(event) {
            self._handleClick(event);
        };
        _private.clickHandler.set(this, clickHandler);
        
        // Add event listeners
        document.addEventListener('keydown', keyboardHandler);
        _private.tableElement.get(this).addEventListener('click', clickHandler);
    }

    /**
     * Renders the header
     * @returns {Promise<void>}
     * @private
     */
    _renderHeader() {
        var self = this;
        
        return new Promise(function(resolve) {
            var header = _private.headerElement.get(self);
            var state = _private.state.get(self);
            var config = _private.config.get(self);
            
            if (!header) {
                resolve();
                return;
            }
            
            header.innerHTML = '';
            
            var headerRow = document.createElement('tr');
            headerRow.className = 'grid-header-row';
            headerRow.setAttribute('role', 'row');
            
            // Add selection column if selectable
            if (config.selectable) {
                var selectCell = document.createElement('th');
                selectCell.className = 'grid-select-header';
                selectCell.setAttribute('role', 'columnheader');
                selectCell.setAttribute('aria-label', 'Select all rows');
                selectCell.innerHTML = '<span class="sr-only">Select</span>';
                headerRow.appendChild(selectCell);
            }
            
            // Add column headers
            state.columns.forEach(function(column, index) {
                if (column.hidden) return;
                
                var th = document.createElement('th');
                th.className = 'grid-column-header';
                th.setAttribute('role', 'columnheader');
                th.setAttribute('tabindex', '-1');
                th.setAttribute('aria-sort', self._getSortAriaValue(column.key));
                th.id = 'header-' + column.key;
                
                var content = document.createElement('div');
                content.className = 'header-content';
                
                var title = document.createElement('span');
                title.className = 'column-title';
                title.textContent = column.title;
                content.appendChild(title);
                
                if (column.sortable) {
                    var sortButton = document.createElement('button');
                    sortButton.className = 'sort-button';
                    sortButton.setAttribute('type', 'button');
                    sortButton.setAttribute('aria-label', 'Sort by ' + column.title);
                    sortButton.innerHTML = '<span class="sort-icon" aria-hidden="true"></span>';
                    
                    sortButton.addEventListener('click', function() {
                        self.sortBy(column.key);
                    });
                    
                    content.appendChild(sortButton);
                }
                
                th.appendChild(content);
                headerRow.appendChild(th);
            });
            
            header.appendChild(headerRow);
            
            // Update column count for footer
            var footerCell = header.parentNode.querySelector('.grid-summary-cell');
            if (footerCell) {
                var columnCount = state.columns.filter(function(col) { return !col.hidden; }).length;
                if (config.selectable) columnCount++;
                footerCell.setAttribute('colspan', columnCount.toString());
            }
            
            resolve();
        });
    }

    /**
     * Renders the body
     * @returns {Promise<void>}
     * @private
     */
    _renderBody() {
        var self = this;
        
        return new Promise(function(resolve) {
            var body = _private.bodyElement.get(self);
            var state = _private.state.get(self);
            var config = _private.config.get(self);
            
            if (!body) {
                resolve();
                return;
            }
            
            body.innerHTML = '';
            
            if (state.filteredData.length === 0) {
                var emptyRow = document.createElement('tr');
                emptyRow.className = 'grid-empty-row';
                emptyRow.setAttribute('role', 'row');
                
                var emptyCell = document.createElement('td');
                emptyCell.className = 'grid-empty-cell';
                emptyCell.setAttribute('role', 'gridcell');
                emptyCell.textContent = 'No data available';
                
                var columnCount = state.columns.filter(function(col) { return !col.hidden; }).length;
                if (config.selectable) columnCount++;
                emptyCell.setAttribute('colspan', columnCount.toString());
                
                emptyRow.appendChild(emptyCell);
                body.appendChild(emptyRow);
                resolve();
                return;
            }
            
            // Render data rows
            state.filteredData.forEach(function(rowData, rowIndex) {
                var row = self._createDataRow(rowData, rowIndex);
                body.appendChild(row);
            });
            
            self._updateSelectionDisplay();
            resolve();
        });
    }

    /**
     * Creates a data row element
     * @param {Object} rowData - Row data
     * @param {number} rowIndex - Row index
     * @returns {HTMLElement} Row element
     * @private
     */
    _createDataRow(rowData, rowIndex) {
        var state = _private.state.get(this);
        var config = _private.config.get(this);
        
        var row = document.createElement('tr');
        row.className = 'grid-data-row';
        row.setAttribute('role', 'row');
        row.setAttribute('aria-rowindex', (rowIndex + 2).toString()); // +2 for header row
        row.dataset.rowIndex = rowIndex.toString();
        
        if (state.selection.has(rowIndex)) {
            row.setAttribute('aria-selected', 'true');
        }
        
        // Add selection cell if selectable
        if (config.selectable) {
            var selectCell = document.createElement('td');
            selectCell.className = 'grid-select-cell';
            selectCell.setAttribute('role', 'gridcell');
            selectCell.setAttribute('tabindex', '-1');
            
            var checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = 'row-checkbox';
            checkbox.setAttribute('aria-label', 'Select row ' + (rowIndex + 1));
            checkbox.checked = state.selection.has(rowIndex);
            
            var self = this;
            checkbox.addEventListener('change', function() {
                if (checkbox.checked) {
                    self.selectRows([rowIndex], config.multiSelect);
                } else {
                    state.selection.delete(rowIndex);
                    self._updateSelectionDisplay();
                    self._announceSelectionChange();
                }
            });
            
            selectCell.appendChild(checkbox);
            row.appendChild(selectCell);
        }
        
        // Add data cells
        state.columns.forEach(function(column, columnIndex) {
            if (column.hidden) return;
            
            var cell = document.createElement('td');
            cell.className = 'grid-data-cell';
            cell.setAttribute('role', 'gridcell');
            cell.setAttribute('tabindex', '-1');
            cell.setAttribute('aria-describedby', 'header-' + column.key);
            cell.dataset.columnKey = column.key;
            cell.dataset.rowIndex = rowIndex.toString();
            cell.dataset.columnIndex = columnIndex.toString();
            
            var value = rowData[column.key];
            var formattedValue = column.formatter ? column.formatter(value, rowData) : value;
            
            if (typeof formattedValue === 'string') {
                cell.textContent = formattedValue;
            } else if (formattedValue && formattedValue.nodeType) {
                cell.appendChild(formattedValue);
            }
            
            // Add ARIA label for better screen reader support
            cell.setAttribute('aria-label', column.title + ': ' + (cell.textContent || 'empty'));
            
            row.appendChild(cell);
        });
        
        return row;
    }

    /**
     * Applies filters and sorting
     * @returns {Promise<void>}
     * @private
     */
    _applyFiltersAndSort() {
        var self = this;
        
        return new Promise(function(resolve) {
            var state = _private.state.get(self);
            var data = state.data.slice(); // Copy original data
            
            // Apply filters
            state.filters.forEach(function(value, columnKey) {
                var column = state.columns.find(function(col) { return col.key === columnKey; });
                if (!column) return;
                
                data = data.filter(function(row) {
                    var cellValue = row[columnKey];
                    if (cellValue === null || cellValue === undefined) return false;
                    
                    var stringValue = String(cellValue).toLowerCase();
                    var filterValue = String(value).toLowerCase();
                    
                    return stringValue.includes(filterValue);
                });
            });
            
            // Apply sorting
            if (state.sortColumn && state.sortDirection !== 'none') {
                var column = state.columns.find(function(col) { return col.key === state.sortColumn; });
                if (column) {
                    data.sort(function(a, b) {
                        var aValue = a[state.sortColumn];
                        var bValue = b[state.sortColumn];
                        
                        // Handle null/undefined values
                        if (aValue === null || aValue === undefined) aValue = '';
                        if (bValue === null || bValue === undefined) bValue = '';
                        
                        var comparison = 0;
                        
                        if (column.type === 'number') {
                            comparison = Number(aValue) - Number(bValue);
                        } else if (column.type === 'date') {
                            comparison = new Date(aValue) - new Date(bValue);
                        } else {
                            comparison = String(aValue).localeCompare(String(bValue));
                        }
                        
                        return state.sortDirection === 'desc' ? -comparison : comparison;
                    });
                }
            }
            
            state.filteredData = data;
            resolve();
        });
    }

    /**
     * Updates sort indicators in headers
     * @private
     */
    _updateSortIndicators() {
        var state = _private.state.get(this);
        var header = _private.headerElement.get(this);
        
        if (!header) return;
        
        var headers = header.querySelectorAll('.grid-column-header');
        headers.forEach(function(th) {
            var headerId = th.id;
            var columnKey = headerId.replace('header-', '');
            
            if (columnKey === state.sortColumn) {
                th.setAttribute('aria-sort', state.sortDirection === 'asc' ? 'ascending' : 'descending');
            } else {
                th.setAttribute('aria-sort', 'none');
            }
        });
    }

    /**
     * Updates selection display
     * @private
     */
    _updateSelectionDisplay() {
        var state = _private.state.get(this);
        var body = _private.bodyElement.get(this);
        
        if (!body) return;
        
        var rows = body.querySelectorAll('.grid-data-row');
        rows.forEach(function(row, index) {
            var checkbox = row.querySelector('.row-checkbox');
            var isSelected = state.selection.has(index);
            
            row.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            if (checkbox) {
                checkbox.checked = isSelected;
            }
        });
    }

    /**
     * Updates summary information
     * @private
     */
    _updateSummary() {
        var state = _private.state.get(this);
        var summaryCell = _private.element.get(this).querySelector('.grid-summary-cell');
        
        if (!summaryCell) return;
        
        var totalRows = state.data.length;
        var filteredRows = state.filteredData.length;
        var selectedRows = state.selection.size;
        
        var summaryText = 'Showing ' + filteredRows;
        if (filteredRows !== totalRows) {
            summaryText += ' of ' + totalRows;
        }
        summaryText += ' rows';
        
        if (selectedRows > 0) {
            summaryText += ', ' + selectedRows + ' selected';
        }
        
        summaryCell.textContent = summaryText;
    }

    /**
     * Gets default formatter for column type
     * @param {string} type - Column type
     * @returns {Function} Formatter function
     * @private
     */
    _getDefaultFormatter(type) {
        switch (type) {
            case 'number':
                return function(value) {
                    return isNaN(value) ? value : Number(value).toLocaleString();
                };
            case 'date':
                return function(value) {
                    if (!value) return '';
                    var date = new Date(value);
                    return isNaN(date.getTime()) ? value : date.toLocaleDateString();
                };
            case 'boolean':
                return function(value) {
                    return value ? 'Yes' : 'No';
                };
            default:
                return function(value) {
                    return value !== null && value !== undefined ? String(value) : '';
                };
        }
    }

    /**
     * Gets ARIA sort value for column
     * @param {string} columnKey - Column key
     * @returns {string} ARIA sort value
     * @private
     */
    _getSortAriaValue(columnKey) {
        var state = _private.state.get(this);
        
        if (state.sortColumn === columnKey) {
            return state.sortDirection === 'asc' ? 'ascending' : 'descending';
        }
        
        return 'none';
    }

    /**
     * Checks if grid is focused
     * @returns {boolean} True if grid is focused
     * @private
     */
    _isGridFocused() {
        var table = _private.tableElement.get(this);
        return table && table.contains(document.activeElement);
    }

    /**
     * Moves focus horizontally
     * @param {number} direction - Direction (-1 left, 1 right)
     * @private
     */
    _moveHorizontal(direction) {
        var state = _private.state.get(this);
        var newColumn = state.currentColumn + direction;
        this.focusCell(state.currentRow, newColumn);
    }

    /**
     * Moves focus vertically
     * @param {number} direction - Direction (-1 up, 1 down)
     * @private
     */
    _moveVertical(direction) {
        var state = _private.state.get(this);
        var newRow = state.currentRow + direction;
        this.focusCell(newRow, state.currentColumn);
    }

    /**
     * Gets cell element at position
     * @param {number} row - Row index
     * @param {number} column - Column index
     * @returns {HTMLElement|null} Cell element
     * @private
     */
    _getCellElement(row, column) {
        var body = _private.bodyElement.get(this);
        if (!body) return null;
        
        var rowElement = body.children[row];
        if (!rowElement) return null;
        
        var cells = rowElement.querySelectorAll('.grid-data-cell, .grid-select-cell');
        return cells[column] || null;
    }

    /**
     * Sets current cell
     * @param {HTMLElement} cell - Cell element
     * @private
     */
    _setCurrentCell(cell) {
        var currentCell = _private.currentCell.get(this);
        
        // Remove previous current cell
        if (currentCell) {
            currentCell.classList.remove('current-cell');
        }
        
        // Set new current cell
        if (cell) {
            cell.classList.add('current-cell');
            _private.currentCell.set(this, cell);
        }
    }

    /**
     * Toggles row selection
     * @private
     */
    _toggleRowSelection() {
        var state = _private.state.get(this);
        var config = _private.config.get(this);
        var currentRow = state.currentRow;
        
        if (state.selection.has(currentRow)) {
            state.selection.delete(currentRow);
        } else {
            if (!config.multiSelect) {
                state.selection.clear();
            }
            state.selection.add(currentRow);
        }
        
        this._updateSelectionDisplay();
        this._announceSelectionChange();
    }

    /**
     * Activates current cell
     * @private
     */
    _activateCell() {
        var currentCell = _private.currentCell.get(this);
        if (!currentCell) return;
        
        // For now, just announce the cell content
        var cellContent = currentCell.textContent || currentCell.getAttribute('aria-label') || 'empty cell';
        accessibility.announce('Activated: ' + cellContent, 'polite');
    }

    /**
     * Handles click events
     * @param {Event} event - Click event
     * @private
     */
    _handleClick(event) {
        var target = event.target;
        
        // Handle header click for sorting
        if (target.classList.contains('sort-button') || target.closest('.sort-button')) {
            return; // Handled by button click listener
        }
        
        // Handle cell click
        var cell = target.closest('.grid-data-cell, .grid-select-cell');
        if (cell) {
            var rowIndex = parseInt(cell.dataset.rowIndex || '0');
            var columnIndex = parseInt(cell.dataset.columnIndex || '0');
            
            this.focusCell(rowIndex, columnIndex);
        }
    }

    /**
     * Announces data changes
     * @param {string} message - Message to announce
     * @private
     */
    _announceDataChange(message) {
        var config = _private.config.get(this);
        if (config.announceChanges) {
            accessibility.announce(message, 'polite');
        }
    }

    /**
     * Announces structure changes
     * @param {string} message - Message to announce
     * @private
     */
    _announceStructureChange(message) {
        var config = _private.config.get(this);
        if (config.announceChanges) {
            accessibility.announce(message, 'polite');
        }
    }

    /**
     * Announces selection changes
     * @private
     */
    _announceSelectionChange() {
        var state = _private.state.get(this);
        var config = _private.config.get(this);
        
        if (!config.announceChanges) return;
        
        var selectedCount = state.selection.size;
        var totalCount = state.filteredData.length;
        
        var message = selectedCount + ' of ' + totalCount + ' rows selected';
        accessibility.announce(message, 'polite');
        
        this._updateSummary();
    }

    /**
     * Escapes HTML to prevent XSS
     * @param {string} str - String to escape
     * @returns {string} Escaped string
     * @private
     */
    _escapeHtml(str) {
        if (typeof str !== 'string') return '';
        
        var div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    /**
     * Cleans up the grid
     * @private
     */
    _cleanup() {
        // Remove event listeners
        var keyboardHandler = _private.keyboardHandler.get(this);
        var clickHandler = _private.clickHandler.get(this);
        
        if (keyboardHandler) {
            document.removeEventListener('keydown', keyboardHandler);
        }
        if (clickHandler) {
            var table = _private.tableElement.get(this);
            if (table) {
                table.removeEventListener('click', clickHandler);
            }
        }
        
        // Cleanup live region
        var liveRegion = _private.liveRegion.get(this);
        if (liveRegion && liveRegion.parentNode) {
            liveRegion.parentNode.removeChild(liveRegion);
        }
        
        // Unregister from accessibility manager
        accessibility.unregisterComponent(this);
        
        // Clear element
        var element = _private.element.get(this);
        if (element) {
            element.innerHTML = '';
        }
    }
}

// Export accessible data grid
export { AccessibleDataGrid };
export default AccessibleDataGrid;
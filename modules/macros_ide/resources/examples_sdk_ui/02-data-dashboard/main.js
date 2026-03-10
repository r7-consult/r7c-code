/**
 * Data Dashboard Analyzer - OnlyOffice Macro with UI SDK
 * 
 * This macro demonstrates advanced use of OnlyOffice UI SDK components
 * for data analysis and dashboard creation in spreadsheet applications.
 * 
 * Features:
 * - Data range detection and validation
 * - Interactive table component with filtering and sorting
 * - Real-time data analysis and statistics
 * - State management for filters and analysis results
 * - Modal dialogs for data export and sharing
 * - Event-driven architecture for component communication
 * - Security-validated input handling
 */

// Global variables
let sdk = null;
let dataTable = null;
let rawData = [];
let filteredData = [];
let currentFilters = [];
let analysisResults = {};

// Data analysis configuration
const ANALYSIS_TYPES = {
    summary: {
        name: 'Summary Statistics',
        description: 'Basic statistical measures',
        compute: computeSummaryStats
    },
    trends: {
        name: 'Trend Analysis',
        description: 'Identify patterns and trends',
        compute: computeTrendAnalysis
    },
    distribution: {
        name: 'Distribution Analysis',
        description: 'Data distribution patterns',
        compute: computeDistribution
    },
    correlation: {
        name: 'Correlation Analysis',
        description: 'Relationships between variables',
        compute: computeCorrelation
    }
};

// OnlyOffice Plugin Lifecycle
window.Asc.plugin.init = function() {
    $(function() {
        try {
            if (typeof OnlyOfficeUISDK !== 'undefined') {
                sdk = OnlyOfficeUISDK.createSDK({
                    container: document.body
                });
                
                console.log('Data Dashboard Analyzer initialized');
                console.log('SDK Version:', OnlyOfficeUISDK.version);
                
                initializeApp();
            } else {
                showAlert('OnlyOffice UI SDK not found. Please ensure the SDK files are properly included.', 'error');
            }
        } catch (error) {
            console.error('Initialization error:', error);
            showAlert('Failed to initialize dashboard: ' + error.message, 'error');
        }
    });
};

window.Asc.plugin.event_onDocumentContentReady = function() {
    console.log('Spreadsheet document is ready');
    // Try to auto-detect data range if selection exists
    setTimeout(detectDataRange, 500);
};

window.Asc.plugin.onSelectionChanged = function(selection) {
    if (selection && selection.range) {
        document.getElementById('data-range').value = selection.range;
        updateRangeInfo(selection.range);
    }
};

window.Asc.plugin.button = function(id, windowId) {
    if (id === 0) { // Analyze Data
        runAnalysis();
    } else if (id === 1) { // Export Report
        exportReport();
    } else { // Close
        cleanup();
        if (windowId) {
            window.Asc.plugin.executeMethod('CloseWindow', [windowId]);
        } else {
            this.executeCommand("close", "");
        }
    }
};

// Application Initialization
function initializeApp() {
    // Initialize state management
    setupStateManagement();
    
    // Set up event handlers
    setupEventHandlers();
    
    // Initialize UI components
    setupDataTable();
    
    console.log('Data Dashboard ready');
}

function setupStateManagement() {
    if (!sdk || !sdk.state) return;
    
    // Initialize state
    sdk.state.set('rawData', []);
    sdk.state.set('filteredData', []);
    sdk.state.set('currentFilters', []);
    sdk.state.set('analysisResults', {});
    sdk.state.set('dataRange', '');
    
    // Subscribe to state changes
    sdk.state.subscribe('rawData', (newData) => {
        rawData = newData || [];
        updateDataTable(rawData);
        updateColumnOptions();
    });
    
    sdk.state.subscribe('filteredData', (newData) => {
        filteredData = newData || [];
        updateDataTable(filteredData);
        updateSummaryStats();
    });
    
    sdk.state.subscribe('currentFilters', (filters) => {
        currentFilters = filters || [];
        updateFilterChips();
        applyFilters();
    });
    
    sdk.state.subscribe('analysisResults', (results) => {
        analysisResults = results || {};
        updateDashboardWidgets();
    });
}

function setupEventHandlers() {
    // Data range input validation
    document.getElementById('data-range').addEventListener('input', function(e) {
        const range = e.target.value;
        if (OnlyOfficeUISDK && OnlyOfficeUISDK.sanitizeInput) {
            e.target.value = OnlyOfficeUISDK.sanitizeInput(range);
        }
        updateRangeInfo(range);
        
        if (sdk && sdk.state) {
            sdk.state.set('dataRange', range);
        }
    });
    
    // Analysis type change
    document.getElementById('analysis-type').addEventListener('change', function(e) {
        if (sdk && sdk.emit) {
            sdk.emit('analysis:type-changed', {
                type: e.target.value,
                timestamp: new Date().toISOString()
            });
        }
    });
    
    // Filter value input
    document.getElementById('filter-value').addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
            addFilter();
        }
    });
}

function setupDataTable() {
    if (!sdk) return;
    
    // Create table widget in the designated container
    dataTable = sdk.createTable({
        container: '#data-table-widget',
        columns: [],
        data: [],
        sortable: true,
        selectable: true,
        className: 'dashboard-table'
    });
    
    // Listen for table events
    sdk.on('table:row-selected', (event) => {
        console.log('Row selected:', event.row);
        showRowDetails(event.row);
    });
    
    sdk.on('table:sorted', (event) => {
        console.log('Table sorted by:', event.column, event.direction);
        if (sdk && sdk.emit) {
            sdk.emit('dashboard:table-sorted', event);
        }
    });
}

// Data Loading and Processing
function detectDataRange() {
    try {
        showLoading(true);
        
        // Get current selection or try to detect data range
        const oWorksheet = Api.GetActiveSheet();
        const selection = oWorksheet.GetSelection();
        
        if (selection) {
            const address = selection.GetAddress();
            document.getElementById('data-range').value = address;
            updateRangeInfo(address);
            
            showAlert('Data range detected: ' + address, 'success');
        } else {
            // Try to auto-detect by finding contiguous data starting from A1
            const autoRange = autoDetectDataRange(oWorksheet);
            if (autoRange) {
                document.getElementById('data-range').value = autoRange;
                updateRangeInfo(autoRange);
                showAlert('Auto-detected data range: ' + autoRange, 'info');
            } else {
                showAlert('Could not auto-detect data range. Please select cells manually.', 'error');
            }
        }
        
    } catch (error) {
        console.error('Error detecting data range:', error);
        showAlert('Failed to detect data range: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function autoDetectDataRange(worksheet) {
    try {
        // Start from A1 and find the extent of data
        let lastRow = 1;
        let lastCol = 1;
        
        // Find last row with data in column A
        for (let row = 1; row <= 1000; row++) {
            const cellValue = worksheet.GetRange(`A${row}`).GetValue();
            if (cellValue !== "" && cellValue !== null) {
                lastRow = row;
            } else if (row > lastRow + 5) {
                // Stop if we've gone 5 rows without data
                break;
            }
        }
        
        // Find last column with data in row 1
        const colLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        for (let i = 0; i < colLetters.length; i++) {
            const cellValue = worksheet.GetRange(`${colLetters[i]}1`).GetValue();
            if (cellValue !== "" && cellValue !== null) {
                lastCol = i + 1;
            }
        }
        
        if (lastRow > 1 && lastCol > 1) {
            const lastColLetter = colLetters[lastCol - 1];
            return `A1:${lastColLetter}${lastRow}`;
        }
        
        return null;
        
    } catch (error) {
        console.error('Auto-detection error:', error);
        return null;
    }
}

function loadDataFromRange() {
    const range = document.getElementById('data-range').value.trim();
    
    if (!range) {
        showAlert('Please specify a data range (e.g., A1:D10)', 'error');
        return;
    }
    
    try {
        showLoading(true);
        
        const oWorksheet = Api.GetActiveSheet();
        const dataRange = oWorksheet.GetRange(range);
        
        if (!dataRange) {
            throw new Error('Invalid range: ' + range);
        }
        
        // Get data from the range
        const data = extractDataFromRange(dataRange);
        
        if (data.length === 0) {
            throw new Error('No data found in the specified range');
        }
        
        // Update state with raw data
        if (sdk && sdk.state) {
            sdk.state.set('rawData', data);
            sdk.state.set('dataRange', range);
        }
        
        showAlert(`Loaded ${data.length} rows of data successfully`, 'success');
        showDashboard();
        
        // Emit data loaded event
        if (sdk && sdk.emit) {
            sdk.emit('data:loaded', {
                range: range,
                rowCount: data.length,
                columnCount: data.length > 0 ? Object.keys(data[0]).length : 0,
                timestamp: new Date().toISOString()
            });
        }
        
    } catch (error) {
        console.error('Error loading data:', error);
        showAlert('Failed to load data: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function extractDataFromRange(range) {
    try {
        const values = range.GetValue();
        const data = [];
        
        if (!values || values.length === 0) {
            return data;
        }
        
        // First row contains headers
        const headers = values[0];
        
        // Process each subsequent row
        for (let i = 1; i < values.length; i++) {
            const row = values[i];
            const dataRow = {};
            
            for (let j = 0; j < headers.length; j++) {
                const header = headers[j] || `Column${j + 1}`;
                dataRow[header] = row[j] || '';
            }
            
            data.push(dataRow);
        }
        
        return data;
        
    } catch (error) {
        console.error('Error extracting data:', error);
        throw new Error('Failed to extract data from range');
    }
}

// Table Management
function updateDataTable(data) {
    if (!dataTable || !data || data.length === 0) {
        return;
    }
    
    // Generate columns from data
    const columns = Object.keys(data[0]).map(key => ({
        key: key,
        title: key
    }));
    
    // Update table
    dataTable.options.columns = columns;
    dataTable.setData(data);
    
    console.log(`Table updated with ${data.length} rows`);
}

function updateColumnOptions() {
    const filterColumnSelect = document.getElementById('filter-column');
    filterColumnSelect.innerHTML = '<option value="">Select column...</option>';
    
    if (rawData.length > 0) {
        Object.keys(rawData[0]).forEach(column => {
            const option = document.createElement('option');
            option.value = column;
            option.textContent = column;
            filterColumnSelect.appendChild(option);
        });
    }
}

// Filtering System
function addFilter() {
    const column = document.getElementById('filter-column').value;
    const value = document.getElementById('filter-value').value.trim();
    
    if (!column || !value) {
        showAlert('Please select a column and enter a filter value', 'error');
        return;
    }
    
    // Sanitize input
    const sanitizedValue = OnlyOfficeUISDK.sanitizeInput ? 
        OnlyOfficeUISDK.sanitizeInput(value) : value;
    
    const filter = {
        column: column,
        value: sanitizedValue,
        operator: 'contains' // Could be extended to support different operators
    };
    
    // Add to current filters
    const updatedFilters = [...currentFilters, filter];
    
    if (sdk && sdk.state) {
        sdk.state.set('currentFilters', updatedFilters);
    }
    
    // Clear inputs
    document.getElementById('filter-column').value = '';
    document.getElementById('filter-value').value = '';
    
    showAlert(`Filter added: ${column} contains "${sanitizedValue}"`, 'info');
}

function removeFilter(index) {
    const updatedFilters = currentFilters.filter((_, i) => i !== index);
    
    if (sdk && sdk.state) {
        sdk.state.set('currentFilters', updatedFilters);
    }
}

function clearFilters() {
    if (sdk && sdk.state) {
        sdk.state.set('currentFilters', []);
    }
    showAlert('All filters cleared', 'info');
}

function updateFilterChips() {
    const container = document.getElementById('active-filters');
    container.innerHTML = '';
    
    currentFilters.forEach((filter, index) => {
        const chip = document.createElement('div');
        chip.className = 'chip';
        chip.innerHTML = `
            ${filter.column}: ${filter.value}
            <span class="close" onclick="removeFilter(${index})">×</span>
        `;
        container.appendChild(chip);
    });
}

function applyFilters() {
    if (currentFilters.length === 0) {
        if (sdk && sdk.state) {
            sdk.state.set('filteredData', rawData);
        }
        return;
    }
    
    const filtered = rawData.filter(row => {
        return currentFilters.every(filter => {
            const cellValue = String(row[filter.column] || '').toLowerCase();
            const filterValue = filter.value.toLowerCase();
            
            switch (filter.operator) {
                case 'contains':
                    return cellValue.includes(filterValue);
                case 'equals':
                    return cellValue === filterValue;
                case 'starts':
                    return cellValue.startsWith(filterValue);
                case 'ends':
                    return cellValue.endsWith(filterValue);
                default:
                    return cellValue.includes(filterValue);
            }
        });
    });
    
    if (sdk && sdk.state) {
        sdk.state.set('filteredData', filtered);
    }
}

// Analysis Functions
function runAnalysis() {
    const analysisType = document.getElementById('analysis-type').value;
    const analysisConfig = ANALYSIS_TYPES[analysisType];
    
    if (!analysisConfig) {
        showAlert('Invalid analysis type selected', 'error');
        return;
    }
    
    if (filteredData.length === 0) {
        showAlert('No data available for analysis. Please load data first.', 'error');
        return;
    }
    
    try {
        showLoading(true);
        showAlert(`Running ${analysisConfig.name}...`, 'info');
        
        // Run the analysis
        const results = analysisConfig.compute(filteredData);
        
        // Update state with results
        if (sdk && sdk.state) {
            const currentResults = sdk.state.get('analysisResults', {});
            currentResults[analysisType] = results;
            sdk.state.set('analysisResults', currentResults);
        }
        
        showAlert(`${analysisConfig.name} completed successfully`, 'success');
        
        // Emit analysis completed event
        if (sdk && sdk.emit) {
            sdk.emit('analysis:completed', {
                type: analysisType,
                results: results,
                dataCount: filteredData.length,
                timestamp: new Date().toISOString()
            });
        }
        
    } catch (error) {
        console.error('Analysis error:', error);
        showAlert('Analysis failed: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function computeSummaryStats(data) {
    const stats = {};
    
    if (data.length === 0) return stats;
    
    // Get numeric columns
    const numericColumns = Object.keys(data[0]).filter(key => {
        return data.some(row => !isNaN(parseFloat(row[key])));
    });
    
    numericColumns.forEach(column => {
        const values = data
            .map(row => parseFloat(row[column]))
            .filter(val => !isNaN(val));
        
        if (values.length > 0) {
            stats[column] = {
                count: values.length,
                sum: values.reduce((a, b) => a + b, 0),
                mean: values.reduce((a, b) => a + b, 0) / values.length,
                min: Math.min(...values),
                max: Math.max(...values),
                std: calculateStandardDeviation(values)
            };
        }
    });
    
    return {
        type: 'summary',
        totalRows: data.length,
        numericColumns: numericColumns.length,
        stats: stats,
        timestamp: new Date().toISOString()
    };
}

function computeTrendAnalysis(data) {
    // Simplified trend analysis - in a real implementation, this would be more sophisticated
    const trends = {};
    
    const numericColumns = Object.keys(data[0]).filter(key => {
        return data.some(row => !isNaN(parseFloat(row[key])));
    });
    
    numericColumns.forEach(column => {
        const values = data.map(row => parseFloat(row[column])).filter(val => !isNaN(val));
        
        if (values.length > 1) {
            const trend = calculateSimpleTrend(values);
            trends[column] = trend;
        }
    });
    
    return {
        type: 'trends',
        trends: trends,
        timestamp: new Date().toISOString()
    };
}

function computeDistribution(data) {
    const distributions = {};
    
    Object.keys(data[0]).forEach(column => {
        const values = data.map(row => row[column]);
        const distribution = calculateDistribution(values);
        distributions[column] = distribution;
    });
    
    return {
        type: 'distribution',
        distributions: distributions,
        timestamp: new Date().toISOString()
    };
}

function computeCorrelation(data) {
    const numericColumns = Object.keys(data[0]).filter(key => {
        return data.some(row => !isNaN(parseFloat(row[key])));
    });
    
    const correlations = {};
    
    for (let i = 0; i < numericColumns.length; i++) {
        for (let j = i + 1; j < numericColumns.length; j++) {
            const col1 = numericColumns[i];
            const col2 = numericColumns[j];
            
            const values1 = data.map(row => parseFloat(row[col1])).filter(val => !isNaN(val));
            const values2 = data.map(row => parseFloat(row[col2])).filter(val => !isNaN(val));
            
            if (values1.length === values2.length && values1.length > 1) {
                const correlation = calculateCorrelation(values1, values2);
                correlations[`${col1}_${col2}`] = {
                    columns: [col1, col2],
                    correlation: correlation
                };
            }
        }
    }
    
    return {
        type: 'correlation',
        correlations: correlations,
        timestamp: new Date().toISOString()
    };
}

// Statistical Helper Functions
function calculateStandardDeviation(values) {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const squaredDiffs = values.map(value => Math.pow(value - mean, 2));
    const avgSquaredDiff = squaredDiffs.reduce((a, b) => a + b, 0) / values.length;
    return Math.sqrt(avgSquaredDiff);
}

function calculateSimpleTrend(values) {
    if (values.length < 2) return { direction: 'insufficient_data', slope: 0 };
    
    const first = values[0];
    const last = values[values.length - 1];
    const slope = (last - first) / (values.length - 1);
    
    return {
        direction: slope > 0 ? 'increasing' : slope < 0 ? 'decreasing' : 'stable',
        slope: slope,
        change: last - first,
        changePercent: first !== 0 ? ((last - first) / first) * 100 : 0
    };
}

function calculateDistribution(values) {
    const counts = {};
    values.forEach(value => {
        counts[value] = (counts[value] || 0) + 1;
    });
    
    const sortedCounts = Object.entries(counts)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 10); // Top 10 values
    
    return {
        uniqueValues: Object.keys(counts).length,
        totalValues: values.length,
        topValues: sortedCounts
    };
}

function calculateCorrelation(x, y) {
    const n = x.length;
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);
    
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
    
    return denominator === 0 ? 0 : numerator / denominator;
}

// Dashboard UI Updates
function updateSummaryStats() {
    const container = document.getElementById('summary-stats');
    container.innerHTML = '';
    
    if (filteredData.length === 0) {
        container.innerHTML = '<div class="stat-item"><span class="stat-value">0</span><span class="stat-label">No Data</span></div>';
        return;
    }
    
    // Basic stats
    const stats = [
        { value: filteredData.length, label: 'Total Rows' },
        { value: Object.keys(filteredData[0]).length, label: 'Columns' },
        { value: currentFilters.length, label: 'Active Filters' }
    ];
    
    stats.forEach(stat => {
        const statItem = document.createElement('div');
        statItem.className = 'stat-item';
        statItem.innerHTML = `
            <span class="stat-value">${stat.value}</span>
            <span class="stat-label">${stat.label}</span>
        `;
        container.appendChild(statItem);
    });
}

function updateDashboardWidgets() {
    // Update summary statistics widget
    updateSummaryStats();
    
    // Update trend chart placeholder
    const trendChart = document.getElementById('trend-chart');
    if (analysisResults.trends) {
        trendChart.innerHTML = 'Trend analysis completed - see console for details';
    } else if (analysisResults.summary) {
        trendChart.innerHTML = 'Summary statistics available - run trend analysis for charts';
    }
}

function showDashboard() {
    document.getElementById('dashboard-content').style.display = 'block';
}

// Export Functions
function exportToCSV() {
    if (filteredData.length === 0) {
        showAlert('No data to export', 'error');
        return;
    }
    
    try {
        const csvContent = convertToCSV(filteredData);
        downloadFile(csvContent, 'dashboard-data.csv', 'text/csv');
        showAlert('Data exported to CSV successfully', 'success');
        
        if (sdk && sdk.emit) {
            sdk.emit('data:exported', {
                format: 'csv',
                rowCount: filteredData.length,
                timestamp: new Date().toISOString()
            });
        }
        
    } catch (error) {
        console.error('Export error:', error);
        showAlert('Failed to export data: ' + error.message, 'error');
    }
}

function exportReport() {
    if (!sdk) {
        alert('Export functionality requires SDK');
        return;
    }
    
    const modal = sdk.createModal({
        title: 'Export Analysis Report',
        content: `
            <div style="padding: 20px;">
                <h4>Report Options</h4>
                <div style="margin: 16px 0;">
                    <label>
                        <input type="checkbox" id="include-summary" checked> Include Summary Statistics
                    </label>
                </div>
                <div style="margin: 16px 0;">
                    <label>
                        <input type="checkbox" id="include-filters" checked> Include Applied Filters
                    </label>
                </div>
                <div style="margin: 16px 0;">
                    <label>
                        <input type="checkbox" id="include-data" checked> Include Raw Data
                    </label>
                </div>
                <div style="margin: 20px 0; text-align: right;">
                    <button onclick="generateReport(); closeExportModal();" class="btn btn-primary">Generate Report</button>
                    <button onclick="closeExportModal();" class="btn">Cancel</button>
                </div>
            </div>
        `,
        closable: true,
        className: 'export-modal'
    });
    
    modal.open();
    window.currentExportModal = modal;
}

function closeExportModal() {
    if (window.currentExportModal) {
        window.currentExportModal.close();
        window.currentExportModal = null;
    }
}

function generateReport() {
    try {
        const report = {
            title: 'Data Dashboard Analysis Report',
            timestamp: new Date().toISOString(),
            dataRange: sdk.state.get('dataRange', ''),
            totalRows: rawData.length,
            filteredRows: filteredData.length,
            filters: currentFilters,
            analysisResults: analysisResults
        };
        
        const reportContent = JSON.stringify(report, null, 2);
        downloadFile(reportContent, 'analysis-report.json', 'application/json');
        
        showAlert('Analysis report generated successfully', 'success');
        
    } catch (error) {
        console.error('Report generation error:', error);
        showAlert('Failed to generate report: ' + error.message, 'error');
    }
}

function shareInsights() {
    if (!sdk) {
        alert('Share functionality requires SDK');
        return;
    }
    
    const insights = generateInsights();
    
    const modal = sdk.createModal({
        title: 'Share Insights',
        content: `
            <div style="padding: 20px;">
                <h4>Key Insights</h4>
                <div style="background: #f6f8fa; padding: 16px; border-radius: 6px; margin: 16px 0;">
                    ${insights.join('<br>')}
                </div>
                <div style="margin: 20px 0;">
                    <label for="share-email">Share via email:</label>
                    <input type="email" id="share-email" placeholder="Enter email address" style="width: 100%; margin-top: 8px;">
                </div>
                <div style="text-align: right;">
                    <button onclick="sendInsights(); closeShareModal();" class="btn btn-primary">Send</button>
                    <button onclick="closeShareModal();" class="btn">Cancel</button>
                </div>
            </div>
        `,
        closable: true,
        className: 'share-modal'
    });
    
    modal.open();
    window.currentShareModal = modal;
}

function closeShareModal() {
    if (window.currentShareModal) {
        window.currentShareModal.close();
        window.currentShareModal = null;
    }
}

function sendInsights() {
    const email = document.getElementById('share-email').value;
    if (email) {
        // In a real implementation, this would send the insights via email
        showAlert(`Insights shared with ${email}`, 'success');
    } else {
        showAlert('Please enter an email address', 'error');
    }
}

function generateInsights() {
    const insights = [];
    
    insights.push(`Analyzed ${filteredData.length} rows of data from range ${sdk.state.get('dataRange', '')}`);
    
    if (currentFilters.length > 0) {
        insights.push(`Applied ${currentFilters.length} filter(s) to focus the analysis`);
    }
    
    if (analysisResults.summary) {
        const stats = analysisResults.summary.stats;
        const numericColumns = Object.keys(stats);
        if (numericColumns.length > 0) {
            insights.push(`Found ${numericColumns.length} numeric column(s) for statistical analysis`);
        }
    }
    
    if (analysisResults.trends) {
        const trends = analysisResults.trends.trends;
        const increasingTrends = Object.values(trends).filter(t => t.direction === 'increasing').length;
        const decreasingTrends = Object.values(trends).filter(t => t.direction === 'decreasing').length;
        
        if (increasingTrends > 0) {
            insights.push(`Identified ${increasingTrends} increasing trend(s) in the data`);
        }
        if (decreasingTrends > 0) {
            insights.push(`Identified ${decreasingTrends} decreasing trend(s) in the data`);
        }
    }
    
    return insights.length > 0 ? insights : ['No specific insights available. Try running different analysis types.'];
}

// Utility Functions
function convertToCSV(data) {
    if (data.length === 0) return '';
    
    const headers = Object.keys(data[0]);
    const csvRows = [];
    
    // Add headers
    csvRows.push(headers.join(','));
    
    // Add data rows
    data.forEach(row => {
        const values = headers.map(header => {
            const value = row[header] || '';
            // Escape quotes and wrap in quotes if necessary
            return `"${String(value).replace(/"/g, '""')}"`;
        });
        csvRows.push(values.join(','));
    });
    
    return csvRows.join('\n');
}

function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function showRowDetails(row) {
    if (!sdk) return;
    
    const details = Object.entries(row)
        .map(([key, value]) => `<strong>${key}:</strong> ${value}`)
        .join('<br>');
    
    const modal = sdk.createModal({
        title: 'Row Details',
        content: `<div style="padding: 20px;">${details}</div>`,
        closable: true,
        className: 'row-details-modal'
    });
    
    modal.open();
}

// UI Helper Functions
function showLoading(show) {
    const loading = document.getElementById('loading');
    const dashboard = document.getElementById('dashboard-content');
    
    if (show) {
        loading.classList.add('active');
        dashboard.style.display = 'none';
    } else {
        loading.classList.remove('active');
        if (rawData.length > 0) {
            dashboard.style.display = 'block';
        }
    }
}

function showAlert(message, type = 'info') {
    const alertsContainer = document.getElementById('alerts-container');
    
    const alert = document.createElement('div');
    alert.className = `alert alert-${type} active`;
    alert.textContent = message;
    
    alertsContainer.appendChild(alert);
    
    // Auto-remove after 5 seconds
    setTimeout(() => {
        alert.classList.remove('active');
        setTimeout(() => {
            if (alert.parentNode) {
                alert.parentNode.removeChild(alert);
            }
        }, 300);
    }, 5000);
}

function updateRangeInfo(range) {
    const info = document.getElementById('range-info');
    if (range && range.trim()) {
        info.textContent = `Range: ${range}`;
    } else {
        info.textContent = 'Select data range in spreadsheet';
    }
}

function cleanup() {
    if (sdk && sdk.destroy) {
        sdk.destroy();
    }
    
    if (dataTable && dataTable.destroy) {
        dataTable.destroy();
    }
}
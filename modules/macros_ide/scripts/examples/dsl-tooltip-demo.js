/**
 * @fileoverview Custom DSL Tooltip Demo
 * @description Demonstrates usage of custom DSL with inline tooltips
 * @author R7 Team
 * @version 1.0.0
 */

/**
 * Demo script showing custom DSL syntax with tooltip support
 * Hover over the highlighted constructs to see context tooltips
 */

// OnlyOffice API functions (hover to see tooltips)
const oDocument = Api.GetDocument();
const oSheet = Api.GetActiveSheet();
const oSelection = oSheet.GetSelection();

// Custom DSL annotations (hover to see descriptions)
/**
 * @macro("DataProcessor", "Processes spreadsheet data with custom transformations")
 * @param {string} range - Cell range to process (e.g., "A1:C10")
 * @param {object} options - Processing options
 * @return {boolean} True if processing succeeded
 */
function processData(range, options) {
    // Utility functions (hover for details)
    const startCell = CELL(1, 1);
    const endCell = CELL(10, 3);
    const fullRange = RANGE(startCell, endCell);
    
    // Get current selection and set values
    const currentRange = oSheet.GetSelection();
    const currentValue = currentRange.GetValue();
    
    // Process data
    if (currentValue) {
        currentRange.SetValue("Processed: " + currentValue);
        return true;
    }
    
    return false;
}

/**
 * @macro("CellFormatter", "Applies formatting to selected cells")
 * @param {string} format - Format type ('bold', 'italic', 'highlight')
 * @return {void}
 */
function formatCells(format) {
    const oRange = Api.GetActiveSheet().GetSelection();
    
    switch (format) {
        case 'bold':
            // Apply bold formatting
            break;
        case 'italic':
            // Apply italic formatting
            break;
        case 'highlight':
            // Apply highlight formatting
            break;
    }
}

// Usage examples
processData("A1:C10", { 
    transform: 'uppercase',
    validate: true 
});

formatCells('bold');

// Try hovering over any of these for tooltips:
// - Api.GetDocument()
// - Api.GetActiveSheet()
// - GetSelection()
// - SetValue()
// - GetValue()
// - @macro
// - @param
// - @return
// - CELL()
// - RANGE()
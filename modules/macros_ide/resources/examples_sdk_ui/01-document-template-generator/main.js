/**
 * Document Template Generator - OnlyOffice Macro with UI SDK
 * 
 * This macro demonstrates practical use of OnlyOffice UI SDK components
 * to create a real business application that generates personalized documents.
 * 
 * Features:
 * - Template selection interface
 * - Dynamic form generation using SDK Modal components
 * - Input validation using SDK Security utilities
 * - State management for form data
 * - OnlyOffice document manipulation
 * - Error handling and user feedback
 */

// Global variables
let sdk = null;
let selectedTemplate = null;
let formData = {};

// Template definitions with their required fields
const TEMPLATES = {
    'business-letter': {
        name: 'Business Letter',
        fields: [
            { name: 'senderName', label: 'Sender Name', type: 'text', required: true },
            { name: 'senderTitle', label: 'Sender Title', type: 'text', required: false },
            { name: 'senderCompany', label: 'Company', type: 'text', required: true },
            { name: 'senderAddress', label: 'Address', type: 'textarea', required: false },
            { name: 'recipientName', label: 'Recipient Name', type: 'text', required: true },
            { name: 'recipientTitle', label: 'Recipient Title', type: 'text', required: false },
            { name: 'recipientCompany', label: 'Recipient Company', type: 'text', required: false },
            { name: 'recipientAddress', label: 'Recipient Address', type: 'textarea', required: false },
            { name: 'subject', label: 'Subject', type: 'text', required: true },
            { name: 'body', label: 'Message Body', type: 'textarea', required: true }
        ],
        template: generateBusinessLetter
    },
    'proposal': {
        name: 'Project Proposal',
        fields: [
            { name: 'projectName', label: 'Project Name', type: 'text', required: true },
            { name: 'clientName', label: 'Client Name', type: 'text', required: true },
            { name: 'proposalNumber', label: 'Proposal Number', type: 'text', required: false },
            { name: 'budget', label: 'Budget', type: 'text', required: false },
            { name: 'timeline', label: 'Timeline', type: 'text', required: false },
            { name: 'objectives', label: 'Project Objectives', type: 'textarea', required: true },
            { name: 'scope', label: 'Scope of Work', type: 'textarea', required: true },
            { name: 'deliverables', label: 'Deliverables', type: 'textarea', required: true }
        ],
        template: generateProposal
    },
    'invoice': {
        name: 'Invoice',
        fields: [
            { name: 'invoiceNumber', label: 'Invoice Number', type: 'text', required: true },
            { name: 'clientName', label: 'Client Name', type: 'text', required: true },
            { name: 'clientAddress', label: 'Client Address', type: 'textarea', required: false },
            { name: 'dueDate', label: 'Due Date', type: 'date', required: true },
            { name: 'items', label: 'Items/Services', type: 'textarea', required: true },
            { name: 'totalAmount', label: 'Total Amount', type: 'text', required: true },
            { name: 'paymentTerms', label: 'Payment Terms', type: 'textarea', required: false }
        ],
        template: generateInvoice
    },
    'report': {
        name: 'Business Report',
        fields: [
            { name: 'reportTitle', label: 'Report Title', type: 'text', required: true },
            { name: 'author', label: 'Author', type: 'text', required: true },
            { name: 'department', label: 'Department', type: 'text', required: false },
            { name: 'period', label: 'Reporting Period', type: 'text', required: false },
            { name: 'executive_summary', label: 'Executive Summary', type: 'textarea', required: true },
            { name: 'findings', label: 'Key Findings', type: 'textarea', required: true },
            { name: 'recommendations', label: 'Recommendations', type: 'textarea', required: false }
        ],
        template: generateReport
    }
};

// OnlyOffice Plugin Lifecycle
window.Asc.plugin.init = function() {
    $(function() {
        try {
            // Initialize SDK
            if (typeof OnlyOfficeUISDK !== 'undefined') {
                sdk = OnlyOfficeUISDK.createSDK({
                    container: document.body
                });
                
                console.log('Document Template Generator initialized');
                console.log('SDK Version:', OnlyOfficeUISDK.version);
                
                initializeApp();
            } else {
                showError('OnlyOffice UI SDK not found. Please ensure the SDK files are properly included.');
            }
        } catch (error) {
            console.error('Initialization error:', error);
            showError('Failed to initialize template generator: ' + error.message);
        }
    });
};

window.Asc.plugin.event_onDocumentContentReady = function() {
    console.log('Document content is ready');
    // Document API is now available for manipulation
};

window.Asc.plugin.button = function(id, windowId) {
    if (id === 0) { // Generate Document button
        if (selectedTemplate && validateForm()) {
            generateDocument();
        } else {
            showValidationModal();
        }
    } else { // Cancel button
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
    // Set today's date as default
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('document-date').value = today;
    
    // Set up template selection
    setupTemplateSelection();
    
    // Initialize state management
    setupStateManagement();
    
    // Set up event handlers
    setupEventHandlers();
    
    console.log('Template Generator ready');
}

function setupTemplateSelection() {
    const templateCards = document.querySelectorAll('.template-card');
    
    templateCards.forEach(card => {
        card.addEventListener('click', function() {
            // Remove selection from other cards
            templateCards.forEach(c => c.classList.remove('selected'));
            
            // Select this card
            this.classList.add('selected');
            
            // Store selected template
            selectedTemplate = this.dataset.template;
            
            // Update state
            if (sdk && sdk.state) {
                sdk.state.set('selectedTemplate', selectedTemplate);
            }
            
            // Generate form for this template
            generateTemplateForm(selectedTemplate);
        });
    });
}

function setupStateManagement() {
    if (!sdk || !sdk.state) return;
    
    // Subscribe to form data changes
    sdk.state.subscribe('formData', (newData, oldData) => {
        formData = newData || {};
        console.log('Form data updated:', formData);
    });
    
    // Subscribe to template changes
    sdk.state.subscribe('selectedTemplate', (template) => {
        console.log('Template selected:', template);
    });
}

function setupEventHandlers() {
    // Global error handling
    window.addEventListener('error', function(event) {
        console.error('Global error:', event.error);
        showError('An unexpected error occurred: ' + event.error.message);
    });
}

function generateTemplateForm(templateType) {
    const template = TEMPLATES[templateType];
    if (!template) return;
    
    const formContainer = document.getElementById('form-container');
    const dynamicFields = document.getElementById('dynamic-fields');
    
    // Clear existing fields
    dynamicFields.innerHTML = '';
    
    // Create form section
    const formSection = document.createElement('div');
    formSection.className = 'form-section';
    formSection.innerHTML = `<h3>${template.name} Details</h3>`;
    
    const formGrid = document.createElement('div');
    formGrid.className = 'form-grid';
    
    // Generate fields
    template.fields.forEach(field => {
        const formGroup = createFormField(field);
        formGrid.appendChild(formGroup);
    });
    
    formSection.appendChild(formGrid);
    dynamicFields.appendChild(formSection);
    
    // Show form container
    formContainer.style.display = 'block';
    
    // Scroll to form
    formContainer.scrollIntoView({ behavior: 'smooth' });
}

function createFormField(field) {
    const formGroup = document.createElement('div');
    formGroup.className = 'form-group';
    
    const label = document.createElement('label');
    label.setAttribute('for', field.name);
    label.textContent = field.label + (field.required ? ' *' : '');
    
    let input;
    if (field.type === 'textarea') {
        input = document.createElement('textarea');
    } else if (field.type === 'select') {
        input = document.createElement('select');
        // Add options if provided
        if (field.options) {
            field.options.forEach(option => {
                const optionElement = document.createElement('option');
                optionElement.value = option.value;
                optionElement.textContent = option.label;
                input.appendChild(optionElement);
            });
        }
    } else {
        input = document.createElement('input');
        input.type = field.type || 'text';
    }
    
    input.id = field.name;
    input.name = field.name;
    if (field.required) {
        input.required = true;
    }
    if (field.placeholder) {
        input.placeholder = field.placeholder;
    }
    
    // Add input validation and state updates
    input.addEventListener('input', function() {
        // Sanitize input using SDK Security utilities
        let value = this.value;
        if (OnlyOfficeUISDK && OnlyOfficeUISDK.sanitizeInput) {
            value = OnlyOfficeUISDK.sanitizeInput(value);
        }
        
        // Update form data in state
        if (sdk && sdk.state) {
            const currentData = sdk.state.get('formData', {});
            currentData[field.name] = value;
            sdk.state.set('formData', currentData);
        }
    });
    
    formGroup.appendChild(label);
    formGroup.appendChild(input);
    
    return formGroup;
}

function validateForm() {
    if (!selectedTemplate) return false;
    
    const template = TEMPLATES[selectedTemplate];
    const formData = collectFormData();
    const errors = [];
    
    // Validate document title
    if (!formData.documentTitle || formData.documentTitle.trim() === '') {
        errors.push('Document title is required');
    }
    
    // Validate template-specific fields
    template.fields.forEach(field => {
        if (field.required && (!formData[field.name] || formData[field.name].trim() === '')) {
            errors.push(`${field.label} is required`);
        }
    });
    
    if (errors.length > 0) {
        showValidationErrors(errors);
        return false;
    }
    
    return true;
}

function collectFormData() {
    const data = {
        documentTitle: document.getElementById('document-title').value,
        documentDate: document.getElementById('document-date').value
    };
    
    if (selectedTemplate) {
        const template = TEMPLATES[selectedTemplate];
        template.fields.forEach(field => {
            const element = document.getElementById(field.name);
            if (element) {
                data[field.name] = element.value;
            }
        });
    }
    
    return data;
}

function showValidationModal() {
    if (!sdk) {
        alert('Please select a template and fill in all required fields.');
        return;
    }
    
    const modal = sdk.createModal({
        title: 'Validation Required',
        content: `
            <div style="padding: 20px; text-align: center;">
                <p style="margin-bottom: 20px;">Please complete the following steps:</p>
                <ul style="text-align: left; display: inline-block;">
                    <li>Select a template type</li>
                    <li>Fill in all required fields (marked with *)</li>
                    <li>Review your information</li>
                </ul>
            </div>
        `,
        closable: true,
        className: 'validation-modal'
    });
    
    modal.open();
    
    // Auto-close after 5 seconds
    setTimeout(() => {
        if (modal.isOpen) {
            modal.close();
        }
    }, 5000);
}

function showValidationErrors(errors) {
    if (!sdk) {
        alert('Please fix the following errors:\n' + errors.join('\n'));
        return;
    }
    
    const modal = sdk.createModal({
        title: 'Please Fix Errors',
        content: `
            <div style="padding: 20px;">
                <p style="margin-bottom: 16px; color: #d73a49;">Please fix the following errors:</p>
                <ul style="color: #d73a49; margin: 0;">
                    ${errors.map(error => `<li>${error}</li>`).join('')}
                </ul>
            </div>
        `,
        closable: true,
        className: 'error-modal'
    });
    
    modal.open();
}

async function generateDocument() {
    if (!selectedTemplate || !validateForm()) {
        return;
    }
    
    try {
        showLoading(true);
        hideMessages();
        
        const data = collectFormData();
        const template = TEMPLATES[selectedTemplate];
        
        // Update state with final form data
        if (sdk && sdk.state) {
            sdk.state.set('formData', data);
            sdk.state.set('generationStatus', 'generating');
        }
        
        // Generate document using the template function
        await template.template(data);
        
        // Show success message
        showSuccess('Document generated successfully!');
        
        // Update state
        if (sdk && sdk.state) {
            sdk.state.set('generationStatus', 'completed');
        }
        
        // Emit success event
        if (sdk && sdk.emit) {
            sdk.emit('document:generated', {
                template: selectedTemplate,
                data: data,
                timestamp: new Date().toISOString()
            });
        }
        
    } catch (error) {
        console.error('Document generation error:', error);
        showError('Failed to generate document: ' + error.message);
        
        // Update state
        if (sdk && sdk.state) {
            sdk.state.set('generationStatus', 'error');
        }
        
        // Emit error event
        if (sdk && sdk.emit) {
            sdk.emit('document:error', {
                template: selectedTemplate,
                error: error.message,
                timestamp: new Date().toISOString()
            });
        }
    } finally {
        showLoading(false);
    }
}

// Template Generation Functions
async function generateBusinessLetter(data) {
    return new Promise((resolve, reject) => {
        try {
            const letterContent = `
${data.senderName}
${data.senderTitle ? data.senderTitle + '\n' : ''}${data.senderCompany}
${data.senderAddress ? data.senderAddress + '\n' : ''}

${data.documentDate}

${data.recipientName}
${data.recipientTitle ? data.recipientTitle + '\n' : ''}${data.recipientCompany ? data.recipientCompany + '\n' : ''}${data.recipientAddress ? data.recipientAddress + '\n' : ''}

Subject: ${data.subject}

Dear ${data.recipientName},

${data.body}

Sincerely,

${data.senderName}
${data.senderTitle ? data.senderTitle : ''}
${data.senderCompany}
            `.trim();
            
            // Insert content into document
            insertContentToDocument(letterContent, data.documentTitle);
            resolve();
            
        } catch (error) {
            reject(error);
        }
    });
}

async function generateProposal(data) {
    return new Promise((resolve, reject) => {
        try {
            const proposalContent = `
PROJECT PROPOSAL

${data.projectName}
${data.proposalNumber ? 'Proposal #: ' + data.proposalNumber + '\n' : ''}
Prepared for: ${data.clientName}
Date: ${data.documentDate}
${data.budget ? 'Budget: ' + data.budget + '\n' : ''}${data.timeline ? 'Timeline: ' + data.timeline + '\n' : ''}

PROJECT OBJECTIVES
${data.objectives}

SCOPE OF WORK
${data.scope}

DELIVERABLES
${data.deliverables}

NEXT STEPS
We look forward to discussing this proposal with you and answering any questions you may have.
            `.trim();
            
            insertContentToDocument(proposalContent, data.documentTitle);
            resolve();
            
        } catch (error) {
            reject(error);
        }
    });
}

async function generateInvoice(data) {
    return new Promise((resolve, reject) => {
        try {
            const invoiceContent = `
INVOICE

Invoice Number: ${data.invoiceNumber}
Date: ${data.documentDate}
Due Date: ${data.dueDate}

Bill To:
${data.clientName}
${data.clientAddress ? data.clientAddress : ''}

ITEMS/SERVICES:
${data.items}

TOTAL AMOUNT: ${data.totalAmount}

${data.paymentTerms ? 'PAYMENT TERMS:\n' + data.paymentTerms : ''}

Thank you for your business!
            `.trim();
            
            insertContentToDocument(invoiceContent, data.documentTitle);
            resolve();
            
        } catch (error) {
            reject(error);
        }
    });
}

async function generateReport(data) {
    return new Promise((resolve, reject) => {
        try {
            const reportContent = `
${data.reportTitle.toUpperCase()}

Prepared by: ${data.author}
${data.department ? 'Department: ' + data.department + '\n' : ''}${data.period ? 'Reporting Period: ' + data.period + '\n' : ''}Date: ${data.documentDate}

EXECUTIVE SUMMARY
${data.executive_summary}

KEY FINDINGS
${data.findings}

${data.recommendations ? 'RECOMMENDATIONS\n' + data.recommendations : ''}

END OF REPORT
            `.trim();
            
            insertContentToDocument(reportContent, data.documentTitle);
            resolve();
            
        } catch (error) {
            reject(error);
        }
    });
}

function insertContentToDocument(content, title) {
    try {
        // Get the document API
        const oDocument = Api.GetDocument();
        
        // Clear existing content
        oDocument.RemoveAllElements();
        
        // Set document title if available
        if (title) {
            const titleParagraph = Api.CreateParagraph();
            titleParagraph.AddText(title);
            const titleStyle = Api.CreateStyle("Title", "paragraph");
            titleStyle.GetTextPr().SetBold(true);
            titleStyle.GetTextPr().SetFontSize(16 * 2); // Points to half-points
            titleParagraph.SetStyle(titleStyle);
            oDocument.Push(titleParagraph);
            
            // Add spacing
            const spaceParagraph = Api.CreateParagraph();
            oDocument.Push(spaceParagraph);
        }
        
        // Split content into paragraphs and add to document
        const paragraphs = content.split('\n');
        paragraphs.forEach(line => {
            const paragraph = Api.CreateParagraph();
            if (line.trim() === '') {
                // Empty line for spacing
                paragraph.AddText(" ");
            } else {
                paragraph.AddText(line);
            }
            oDocument.Push(paragraph);
        });
        
        console.log('Content inserted successfully');
        
    } catch (error) {
        console.error('Error inserting content:', error);
        throw new Error('Failed to insert content into document: ' + error.message);
    }
}

// UI Helper Functions
function showLoading(show) {
    const loading = document.getElementById('loading');
    const mainContent = document.getElementById('main-content');
    
    if (show) {
        loading.classList.add('active');
        mainContent.style.display = 'none';
    } else {
        loading.classList.remove('active');
        mainContent.style.display = 'block';
    }
}

function showError(message) {
    const errorDiv = document.getElementById('error-message');
    errorDiv.textContent = message;
    errorDiv.classList.add('active');
    
    // Auto-hide after 5 seconds
    setTimeout(() => {
        errorDiv.classList.remove('active');
    }, 5000);
}

function showSuccess(message) {
    const successDiv = document.getElementById('success-message');
    successDiv.textContent = message;
    successDiv.classList.add('active');
    
    // Auto-hide after 3 seconds
    setTimeout(() => {
        successDiv.classList.remove('active');
    }, 3000);
}

function hideMessages() {
    document.getElementById('error-message').classList.remove('active');
    document.getElementById('success-message').classList.remove('active');
}

function resetForm() {
    // Clear template selection
    document.querySelectorAll('.template-card').forEach(card => {
        card.classList.remove('selected');
    });
    
    // Clear form data
    document.getElementById('document-title').value = '';
    document.getElementById('document-date').value = new Date().toISOString().split('T')[0];
    
    // Hide form container
    document.getElementById('form-container').style.display = 'none';
    
    // Reset state
    selectedTemplate = null;
    formData = {};
    
    if (sdk && sdk.state) {
        sdk.state.set('selectedTemplate', null);
        sdk.state.set('formData', {});
    }
    
    hideMessages();
}

function cleanup() {
    if (sdk && sdk.destroy) {
        sdk.destroy();
    }
}
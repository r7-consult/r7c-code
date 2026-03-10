/**
 * @fileoverview OnlyOffice UI SDK Form Components
 * @description Comprehensive form components with validation framework and data binding
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

/**
 * Validation utility functions
 */
class FormValidator {
    static validators = {
        required: (value) => ({
            isValid: value != null && value !== '',
            message: 'This field is required'
        }),
        
        email: (value) => ({
            isValid: !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
            message: 'Please enter a valid email address'
        }),
        
        minLength: (minLength) => (value) => ({
            isValid: !value || value.length >= minLength,
            message: `Minimum length is ${minLength} characters`
        }),
        
        maxLength: (maxLength) => (value) => ({
            isValid: !value || value.length <= maxLength,
            message: `Maximum length is ${maxLength} characters`
        }),
        
        pattern: (regex, message = 'Invalid format') => (value) => ({
            isValid: !value || regex.test(value),
            message
        }),
        
        number: (value) => ({
            isValid: !value || !isNaN(Number(value)),
            message: 'Please enter a valid number'
        }),
        
        min: (minValue) => (value) => ({
            isValid: !value || Number(value) >= minValue,
            message: `Minimum value is ${minValue}`
        }),
        
        max: (maxValue) => (value) => ({
            isValid: !value || Number(value) <= maxValue,
            message: `Maximum value is ${maxValue}`
        }),
        
        custom: (validatorFunc, message = 'Invalid value') => (value) => ({
            isValid: validatorFunc(value),
            message
        })
    };

    /**
     * Validates a value against validation rules
     * @param {any} value - Value to validate
     * @param {Array} rules - Validation rules
     * @returns {Object} Validation result
     */
    static validate(value, rules = []) {
        for (const rule of rules) {
            const result = rule(value);
            if (!result.isValid) {
                return result;
            }
        }
        return { isValid: true, message: '' };
    }
}

function buildInputHTML({ type, id, name, placeholder = '', value = '', className = '', attributes = [] }) {
    const sanitizedName = name ?? '';
    const sanitizedValue = value ?? '';
    const sanitizedPlaceholder = placeholder ?? '';
    const attrLines = attributes.filter(Boolean);
    const attrBlock = attrLines.length ? `\n                ${attrLines.join('\n                ')}` : '';

    return `
            <input 
                type="${type}" 
                id="${id}"
                name="${sanitizedName}"
                placeholder="${sanitizedPlaceholder}"
                value="${sanitizedValue}"
                class="${className}"${attrBlock}
            />
        `;
}

function normaliseOptions(options = []) {
    return options.map((option) => {
        if (option && typeof option === 'object') {
            const value = option.value;
            const label = option.label ?? option.value;
            return { value, label };
        }
        return { value: option, label: option };
    });
}

/**
 * Base Form Field Component
 */
class FormField {
    #element = null;
    #config = {};
    #value = '';
    #isValid = true;
    #errorMessage = '';
    #eventSystem = null;
    #form = null;

    constructor(options = {}) {
        const {
            name = '',
            label = '',
            placeholder = '',
            required = false,
            disabled = false,
            readonly = false,
            validators = [],
            className = '',
            value = '',
            eventSystem = null,
            form = null,
            ...rest
        } = options;

        this.#config = {
            name,
            label,
            placeholder,
            required,
            disabled,
            readonly,
            className,
            value,
            ...rest
        };

        const mergedValidators = [
            ...this.#coerceValidators(this.getDefaultValidators(rest)),
            ...this.#coerceValidators(validators)
        ];
        this.#config.validators = mergedValidators;

        this.#eventSystem = eventSystem;
        this.#form = form;
        this.#value = value;
    }

    /**
     * Creates the field element
     * @returns {HTMLElement} Field element
     */
    createElement() {
        this.#element = document.createElement('div');
        this.#element.className = `form-field ${this.#config.className}`;
        this.#element.innerHTML = this.#getFieldHTML();
        
        this.#setupEventListeners();
        this.#updateValidationState();
        
        return this.#element;
    }

    /**
     * Hook for subclasses to provide default validators.
     * @param {Object} _options - Sanitised options passed to constructor.
     * @returns {Array<Function>} Validators to prepend.
     * @protected
     */
    getDefaultValidators(_options = {}) {
        return [];
    }

    #coerceValidators(value) {
        if (Array.isArray(value)) {
            return value.filter((item) => typeof item === 'function');
        }
        if (typeof value === 'function') {
            return [value];
        }
        return [];
    }

    /**
     * Gets the field HTML template
     * @returns {string} HTML template
     * @protected
     */
    _getFieldHTML() {
        // Override in subclasses
        return '';
    }

    /**
     * Gets the complete field HTML with label and error
     * @returns {string} Complete field HTML
     * @private
     */
    #getFieldHTML() {
        const labelHTML = this.#config.label ?
            `<label class="form-label" for="${this.getFieldId()}">${this.#config.label}${this.#config.required ? ' <span class="required">*</span>' : ''}</label>` : '';
        
        const fieldHTML = this._getFieldHTML();
        
        const errorHTML = '<div class="form-error" style="display: none;"></div>';
        
        return `
            ${labelHTML}
            <div class="form-field-wrapper">
                ${fieldHTML}
                ${errorHTML}
            </div>
        `;
    }

    /**
     * Gets field ID
     * @returns {string} Field ID
     * @protected
     */
    getFieldId() {
        return `field-${this.#config.name || 'unnamed'}`;
    }

    /**
     * Sets up event listeners
     * @protected
     */
    #setupEventListeners() {
        const input = this.#getInputElement();
        if (input) {
            input.addEventListener('input', this.#handleInput.bind(this));
            input.addEventListener('blur', this.#handleBlur.bind(this));
            input.addEventListener('focus', this.#handleFocus.bind(this));
        }
    }

    /**
     * Gets the input element
     * @returns {HTMLElement} Input element
     * @protected
     */
    _getInputElement() {
        return this.#element?.querySelector('input, select, textarea');
    }

    /**
     * Gets the input element (public interface)
     * @returns {HTMLElement} Input element
     */
    #getInputElement() {
        return this._getInputElement();
    }

    /**
     * Handles input events
     * @param {Event} event - Input event
     * @private
     */
    #handleInput(event) {
        this.setValue(event.target.value, false);
        this.#eventSystem?.emit('form:field:input', {
            field: this,
            value: this.#value,
            name: this.#config.name
        });
    }

    /**
     * Handles blur events
     * @param {Event} event - Blur event
     * @private
     */
    #handleBlur(event) {
        this.validate();
        this.#eventSystem?.emit('form:field:blur', {
            field: this,
            value: this.#value,
            name: this.#config.name
        });
    }

    /**
     * Handles focus events
     * @param {Event} event - Focus event
     * @private
     */
    #handleFocus(event) {
        this.#clearError();
        this.#eventSystem?.emit('form:field:focus', {
            field: this,
            name: this.#config.name
        });
    }

    /**
     * Sets field value
     * @param {any} value - New value
     * @param {boolean} [validate=true] - Whether to validate
     */
    setValue(value, validate = true) {
        this.#value = value;
        
        const input = this.#getInputElement();
        if (input && input.value !== value) {
            input.value = value;
        }

        if (validate) {
            this.validate();
        }

        this.#form?.updateFieldValue(this.#config.name, value);
    }

    /**
     * Gets field value
     * @returns {any} Field value
     */
    getValue() {
        return this.#value;
    }

    /**
     * Validates the field
     * @returns {boolean} Whether field is valid
     */
    validate() {
        const result = FormValidator.validate(this.#value, this.#config.validators);
        this.#isValid = result.isValid;
        this.#errorMessage = result.message;
        
        this.#updateValidationState();
        
        return this.#isValid;
    }

    /**
     * Updates validation state visually
     * @private
     */
    #updateValidationState() {
        if (!this.#element) return;

        const input = this.#getInputElement();
        const errorElement = this.#element.querySelector('.form-error');
        
        if (this.#isValid) {
            this.#element.classList.remove('has-error');
            input?.classList.remove('error');
            if (errorElement) {
                errorElement.style.display = 'none';
                errorElement.textContent = '';
            }
        } else {
            this.#element.classList.add('has-error');
            input?.classList.add('error');
            if (errorElement) {
                errorElement.style.display = 'block';
                errorElement.textContent = this.#errorMessage;
            }
        }
    }

    /**
     * Clears error state
     * @private
     */
    #clearError() {
        if (this.#isValid) return;
        
        this.#isValid = true;
        this.#errorMessage = '';
        this.#updateValidationState();
    }

    /**
     * Gets validation state
     * @returns {Object} Validation state
     */
    getValidationState() {
        return {
            isValid: this.#isValid,
            message: this.#errorMessage
        };
    }

    /**
     * Sets disabled state
     * @param {boolean} disabled - Whether field is disabled
     */
    setDisabled(disabled) {
        this.#config.disabled = disabled;
        const input = this.#getInputElement();
        if (input) {
            input.disabled = disabled;
        }
    }

    /**
     * Destroys the field
     */
    destroy() {
        if (this.#element) {
            this.#element.remove();
        }
        this.#element = null;
        this.#eventSystem = null;
        this.#form = null;
    }

    /**
     * Exposes the component configuration to subclasses.
     * @returns {Object}
     */
    get config() {
        return this.#config;
    }

    /**
     * Provides readonly access to the generated DOM element.
     * @returns {HTMLElement|null}
     */
    get element() {
        return this.#element;
    }
}

class BaseInputField extends FormField {
    getInputType() {
        return 'text';
    }

    getInputClassName() {
        return 'form-input';
    }

    getAdditionalAttributes() {
        return [];
    }

    _getFieldHTML() {
        const attributes = [
            this.config.disabled ? 'disabled' : '',
            this.config.readonly ? 'readonly' : '',
            ...this.getAdditionalAttributes()
        ];

        return buildInputHTML({
            type: this.getInputType(),
            id: this.getFieldId(),
            name: this.config.name,
            placeholder: this.config.placeholder,
            value: this.getValue(),
            className: this.getInputClassName(),
            attributes
        });
    }
}

/**
 * Text Input Field
 */
class TextInput extends BaseInputField {}

/**
 * Number Input Field
 */
class NumberInput extends BaseInputField {
    getInputType() {
        return 'number';
    }

    getAdditionalAttributes() {
        return [
            this.config.min !== undefined ? `min="${this.config.min}"` : '',
            this.config.max !== undefined ? `max="${this.config.max}"` : '',
            this.config.step !== undefined ? `step="${this.config.step}"` : ''
        ];
    }

    getDefaultValidators() {
        return [FormValidator.validators.number];
    }
    getValue() {
        const value = super.getValue();
        return value === '' ? '' : Number(value);
    }
}

/**
 * Email Input Field
 */
class EmailInput extends BaseInputField {
    getInputType() {
        return 'email';
    }

    getDefaultValidators() {
        return [FormValidator.validators.email];
    }
}

/**
 * Textarea Field
 */
class TextareaField extends FormField {
    _getFieldHTML() {
        return `
            <textarea 
                id="${this.getFieldId()}"
                name="${this.config.name}"
                placeholder="${this.config.placeholder}"
                class="form-textarea"
                rows="${this.config.rows || 4}"
                ${this.config.disabled ? 'disabled' : ''}
                ${this.config.readonly ? 'readonly' : ''}
            >${this.getValue()}</textarea>
        `;
    }

}

/**
 * Select Field
 */
class SelectField extends FormField {
    _getFieldHTML() {
        const optionsMarkup = normaliseOptions(this.config.options)
            .map(({ value, label }) => {
                const selected = value === this.getValue() ? 'selected' : '';
                return `<option value="${value}" ${selected}>${label}</option>`;
            })
            .join('');

        return `
            <select 
                id="${this.getFieldId()}"
                name="${this.config.name}"
                class="form-select"
                ${this.config.disabled ? 'disabled' : ''}
            >
                ${!this.config.required ? '<option value="">Select an option</option>' : ''}
                ${optionsMarkup}
            </select>
        `;
    }

}

/**
 * Checkbox Field
 */
class BaseSelectableField extends FormField {
    getInputSelector() {
        return '';
    }

    getPrimaryInput() {
        const selector = this.getInputSelector();
        if (!selector) return null;
        return this.element?.querySelector(selector);
    }
}

class CheckboxField extends BaseSelectableField {
    _getFieldHTML() {
        return `
            <label class="form-checkbox-wrapper">
                <input 
                    type="checkbox" 
                    id="${this.getFieldId()}"
                    name="${this.config.name}"
                    class="form-checkbox"
                    ${this.getValue() ? 'checked' : ''}
                    ${this.config.disabled ? 'disabled' : ''}
                />
                <span class="form-checkbox-label">${this.config.checkboxLabel || ''}</span>
            </label>
        `;
    }

    getInputSelector() {
        return 'input[type="checkbox"]';
    }

    getValue() {
        const input = this.getPrimaryInput();
        return input ? input.checked : super.getValue();
    }

    setValue(value, validate = true) {
        const boolValue = Boolean(value);
        super.setValue(boolValue, validate);
        
        const input = this.getPrimaryInput();
        if (input) {
            input.checked = boolValue;
        }
    }
}

/**
 * Radio Group Field
 */
class RadioGroupField extends BaseSelectableField {
    _getFieldHTML() {
        const optionsMarkup = normaliseOptions(this.config.options)
            .map(({ value, label }) => {
                const checked = value === this.getValue() ? 'checked' : '';
                return `
                <label class="form-radio-wrapper">
                    <input 
                        type="radio" 
                        name="${this.config.name}"
                        value="${value}"
                        class="form-radio"
                        ${checked}
                        ${this.config.disabled ? 'disabled' : ''}
                    />
                    <span class="form-radio-label">${label}</span>
                </label>`;
            })
            .join('');

        return `<div class="form-radio-group">${optionsMarkup}</div>`;
    }

    getInputSelector() {
        return 'input[type="radio"]:checked';
    }

    getValue() {
        const input = this.getPrimaryInput();
        return input ? input.value : super.getValue();
    }
}

/**
 * Form Builder Component
 */
class FormBuilder {
    #element = null;
    #fields = new Map();
    #data = {};
    #eventSystem = null;
    #stateManager = null;
    #config = {};

    constructor(options = {}) {
        this.#config = {
            className: '',
            submitButton: true,
            resetButton: false,
            autoValidate: true,
            ...options
        };

        this.#eventSystem = options.eventSystem;
        this.#stateManager = options.stateManager;
        this.#setupContainer(options.container);
    }

    /**
     * Initializes the form
     * @returns {Promise<void>}
     */
    async initialize() {
        this.#createFormStructure();
        this.#setupEventListeners();
        
        this.#eventSystem?.emit('form:initialized', {
            form: this,
            timestamp: new Date().toISOString()
        });
    }

    /**
     * Adds a field to the form
     * @param {string} type - Field type
     * @param {Object} config - Field configuration
     * @returns {FormField} Created field instance
     */
    addField(type, config) {
        const FieldClass = this.#getFieldClass(type);
        if (!FieldClass) {
            throw new Error(`Unknown field type: ${type}`);
        }

        const field = new FieldClass({
            ...config,
            eventSystem: this.#eventSystem,
            form: this
        });

        this.#fields.set(config.name, field);
        this.#data[config.name] = config.value || '';

        const fieldElement = field.createElement();
        this.#element.querySelector('.form-fields').appendChild(fieldElement);

        this.#eventSystem?.emit('form:field:added', {
            field,
            name: config.name,
            form: this
        });

        return field;
    }

    /**
     * Removes a field from the form
     * @param {string} name - Field name
     */
    removeField(name) {
        const field = this.#fields.get(name);
        if (field) {
            field.destroy();
            this.#fields.delete(name);
            delete this.#data[name];
            
            this.#eventSystem?.emit('form:field:removed', {
                name,
                form: this
            });
        }
    }

    /**
     * Gets a field by name
     * @param {string} name - Field name
     * @returns {FormField|null} Field instance
     */
    getField(name) {
        return this.#fields.get(name) || null;
    }

    /**
     * Sets form data
     * @param {Object} data - Form data
     */
    setData(data) {
        Object.entries(data).forEach(([name, value]) => {
            const field = this.#fields.get(name);
            if (field) {
                field.setValue(value);
            }
            this.#data[name] = value;
        });

        this.#eventSystem?.emit('form:data:updated', {
            data: this.#data,
            form: this
        });
    }

    /**
     * Gets form data
     * @returns {Object} Form data
     */
    getData() {
        const data = {};
        this.#fields.forEach((field, name) => {
            data[name] = field.getValue();
        });
        return data;
    }

    /**
     * Updates a single field value
     * @param {string} name - Field name
     * @param {any} value - Field value
     */
    updateFieldValue(name, value) {
        this.#data[name] = value;
        
        this.#eventSystem?.emit('form:field:changed', {
            name,
            value,
            data: this.#data,
            form: this
        });
    }

    /**
     * Validates the entire form
     * @returns {boolean} Whether form is valid
     */
    validate() {
        let isValid = true;
        const errors = {};

        this.#fields.forEach((field, name) => {
            if (!field.validate()) {
                isValid = false;
                errors[name] = field.getValidationState().message;
            }
        });

        this.#eventSystem?.emit('form:validated', {
            isValid,
            errors,
            form: this
        });

        return isValid;
    }

    /**
     * Resets the form
     */
    reset() {
        this.#fields.forEach(field => {
            field.setValue('', false);
        });
        
        this.#data = {};
        
        this.#eventSystem?.emit('form:reset', {
            form: this
        });
    }

    /**
     * Submits the form
     * @returns {Object} Form data if valid
     */
    submit() {
        if (this.validate()) {
            const data = this.getData();
            
            this.#eventSystem?.emit('form:submit', {
                data,
                form: this
            });
            
            return data;
        }
        
        this.#eventSystem?.emit('form:submit:error', {
            form: this
        });
        
        return null;
    }

    /**
     * Destroys the form
     */
    destroy() {
        this.#fields.forEach(field => field.destroy());
        this.#fields.clear();
        
        if (this.#element) {
            this.#element.innerHTML = '';
        }
        
        this.#element = null;
        this.#eventSystem = null;
        this.#stateManager = null;
    }

    /**
     * Sets up container element
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    #setupContainer(container) {
        if (typeof container === 'string') {
            this.#element = document.querySelector(container);
        } else if (container instanceof HTMLElement) {
            this.#element = container;
        } else {
            throw new Error('Invalid container provided to FormBuilder');
        }

        if (!this.#element) {
            throw new Error('FormBuilder container not found');
        }

        this.#element.classList.add('onlyoffice-form');
        if (this.#config.className) {
            this.#element.classList.add(this.#config.className);
        }
    }

    /**
     * Creates form structure
     * @private
     */
    #createFormStructure() {
        const submitButton = this.#config.submitButton ? 
            '<button type="submit" class="form-submit">Submit</button>' : '';
        
        const resetButton = this.#config.resetButton ? 
            '<button type="button" class="form-reset">Reset</button>' : '';

        this.#element.innerHTML = `
            <form class="form-container">
                <div class="form-fields"></div>
                <div class="form-actions">
                    ${submitButton}
                    ${resetButton}
                </div>
            </form>
        `;
    }

    /**
     * Sets up event listeners
     * @private
     */
    #setupEventListeners() {
        const form = this.#element.querySelector('form');
        
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            this.submit();
        });

        const resetButton = this.#element.querySelector('.form-reset');
        if (resetButton) {
            resetButton.addEventListener('click', () => {
                this.reset();
            });
        }
    }

    /**
     * Gets field class by type
     * @param {string} type - Field type
     * @returns {Function|null} Field class
     * @private
     */
    #getFieldClass(type) {
        const fieldClasses = {
            'text': TextInput,
            'number': NumberInput,
            'email': EmailInput,
            'textarea': TextareaField,
            'select': SelectField,
            'checkbox': CheckboxField,
            'radio': RadioGroupField
        };

        return fieldClasses[type] || null;
    }
}

// Export form components
if (typeof window !== 'undefined') {
    window.FormBuilder = FormBuilder;
    window.FormValidator = FormValidator;
    window.FormField = FormField;
    window.TextInput = TextInput;
    window.NumberInput = NumberInput;
    window.EmailInput = EmailInput;
    window.TextareaField = TextareaField;
    window.SelectField = SelectField;
    window.CheckboxField = CheckboxField;
    window.RadioGroupField = RadioGroupField;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        FormBuilder,
        FormValidator,
        FormField,
        TextInput,
        NumberInput,
        EmailInput,
        TextareaField,
        SelectField,
        CheckboxField,
        RadioGroupField
    };
}

export {
    FormBuilder,
    FormValidator,
    FormField,
    TextInput,
    NumberInput,
    EmailInput,
    TextareaField,
    SelectField,
    CheckboxField,
    RadioGroupField
};

export default FormBuilder;

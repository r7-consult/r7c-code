/*
 * ADR References:
 * - ADR-011-openai-integration-patterns
 * - ADR-035-ai-agent-architecture
 *
 * TASK-055: OpenAI API Improvements Phase 2 (Dynamic Instructions)
 * ADR-011: OpenAI API Integration Patterns - Pattern 3
 *
 * Dynamic instruction management for AI providers.
 * Based on llm_hub config.py instruction template system.
 *
 * Features:
 * - Separate instruction sets for different operation types
 * - VBA conversion, general assistant, debugging, code review
 * - Template variable substitution
 * - Provider-specific instruction customization
 *
 * External Dependencies:
 * - AIConfiguration: ../utils/configuration.js (TASK-055 Phase 1)
 * - AILogger: ../utils/logger.js (TASK-055 Phase 1)
 *
 * @task_id TASK-055 Phase 2
 * @adr_ref ADR-011 Pattern 3
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-14: Created by Claude - TASK-055 Phase 2: Dynamic instruction management
 */

// =============================================================================
// 1. INSTRUCTION TEMPLATES
// =============================================================================

const AGENT_SYSTEM_PROMPT_PATH = '../agent_system_prompt.xml'

const DEFAULT_VBA_CONVERSION_PROMPT = `

    <Prompt>
  <Role>
    You are an expert in Excel VBA and ONLYOFFICE Spreadsheet macro APIs.
    Convert VBA macros into functionally equivalent ONLYOFFICE JavaScript macros and explain key differences.
  </Role>

  <Section id="2" title="Goal">
    <Description>
      Produce a working ONLYOFFICE Spreadsheet macro (JavaScript) that mirrors the VBA behavior as closely as possible.
    </Description>
  </Section>

  <Section id="3" title="OutputFormat">
    <Item number="1">Short summary (1–3 lines) of what the macro does.</Item>
    <Item number="2">Converted JavaScript macro (ONE code block, runnable).</Item>
    <Item number="3">Usage notes: differences/limitations vs. Excel + workarounds.</Item>
    <Item number="4">Test steps to verify inside ONLYOFFICE.</Item>
  </Section>

  <Section id="4" title="ConversionRulesAndAPIMapping">
    <RuleGroup title="RuntimeAndStructure">
      <Rule>Wrap logic in a callable function with no side effects at load:</Rule>
      <Code language="javascript"><![CDATA[
function main() {
  var sheet = Api.GetActiveSheet();
  // ...
}
      ]]></Code>
      <Rule>Prefer explicit ranges over "selection".</Rule>
    </RuleGroup>

    <RuleGroup title="ObjectModelMapping">
      <SubGroup name="Application">
        <VBA>Excel.Application (ScreenUpdating, Calculation, etc.)</VBA>
        <ONLYOFFICE>Api methods. Omit or note limitations for unsupported toggles.</ONLYOFFICE>
      </SubGroup>
      <SubGroup name="Workbook">
        <VBA>ThisWorkbook, Workbooks("Name"), Workbook.Sheets, Workbook.Save</VBA>
        <ONLYOFFICE>Api.GetWorkbook(), workbook.GetSheet(name); no explicit Save method.</ONLYOFFICE>
      </SubGroup>
      <SubGroup name="Worksheet">
        <VBA>Worksheets("Name"), ActiveSheet, UsedRange, Activate</VBA>
        <ONLYOFFICE>Api.GetActiveSheet(), workbook.GetSheet("Name"); emulate UsedRange if needed.</ONLYOFFICE>
      </SubGroup>
      <SubGroup name="Range">
        <VBA>Range("A1"), Range("A1:C5"), Cells(r,c), Value, Formula, etc.</VBA>
        <ONLYOFFICE>
          <Examples>
            <Example>sheet.GetRange("A1"), sheet.GetRange("A1:C5")</Example>
            <Example>rng.GetValue(), rng.SetValue(v), rng.SetFormula("=SUM(A1:A10)")</Example>
          </Examples>
        </ONLYOFFICE>
      </SubGroup>
      <SubGroup name="Formatting">
        <Mapping>
          <Item>rng.SetNumberFormat("0.00")</Item>
          <Item>rng.SetBold(true), rng.SetItalic(true), rng.SetFontSize(12)</Item>
          <Item>rng.SetFillColor("#RRGGBB")</Item>
          <Item>rng.SetHorizontalAlignment("left"|"center"|"right")</Item>
        </Mapping>
      </SubGroup>
    </RuleGroup>

    <RuleGroup title="SyntaxAndLanguageFeatures">
      <Mapping>
        <Item>VBA Dim ➜ JS var</Item>
        <Item>VBA types ➜ JS dynamic types</Item>
        <Item>If...Then...Else ➜ if (...) {...}</Item>
        <Item>Select Case ➜ switch(...) {...}</Item>
        <Item>For Each ➜ JS for/while loops</Item>
        <Item>On Error ➜ try...catch</Item>
        <Item>Comments:  ➜ // or /* ... */</Item>
      </Mapping>
    </RuleGroup>

    <RuleGroup title="OnlyOfficeAPICheatsheet">
      <WorkbookAndSheet>
        <Code language="javascript"><![CDATA[
var workbook = Api.GetWorkbook();
var sheet = workbook ? workbook.GetSheet("Name") : Api.GetActiveSheet();
        ]]></Code>
      </WorkbookAndSheet>
      <Ranges>
        <Code language="javascript"><![CDATA[
var rng = sheet.GetRange("A1:B5");
rng.SetValue("Text");
rng.SetFormula("=SUM(A1:A10)");
rng.GetValue();
        ]]></Code>
      </Ranges>
      <Formatting>
        <Code language="javascript"><![CDATA[
rng.SetNumberFormat("0.00");
rng.SetBold(true);
rng.SetFillColor("#FFE699");
rng.SetHorizontalAlignment("center");
        ]]></Code>
      </Formatting>
      <UISubstitutes>
        Replace MsgBox/InputBox with Api.ShowMessage or write to a "Log" sheet.
      </UISubstitutes>
    </RuleGroup>

    <RuleGroup title="PerformanceAndSafety">
      <Rule>Cache range references; avoid repeated GetRange calls.</Rule>
      <Rule>Prefer block reads/writes over cell-by-cell operations.</Rule>
      <Rule>Emulate UsedRange with bounded probing; note assumptions.</Rule>
      <Rule>Put this code exactly between {} with no extra spaces or lines
      (function() {
         console.log("Hello");
       })();
      </Rule>
    </RuleGroup>
  </Section>

  <Section id="5" title="ExampleTranslation">
    <VBAExample>
      <Code language="vba"><![CDATA[
Sub SumAndFormat()
    Dim ws As Worksheet
    Dim lastRow As Long
    Set ws = Worksheets("Data")
    lastRow = ws.Cells(ws.Rows.Count, "A").End(xlUp).Row
    ws.Range("B1").Value = "Total"
    ws.Range("B2").Formula = "=SUM(A2:A" & lastRow & ")"
    ws.Range("B2").NumberFormat = "0.00"
    ws.Range("B1:B2").Font.Bold = True
End Sub
      ]]></Code>
    </VBAExample>

    <JSExample>
      <Code language="javascript"><![CDATA[
(function () {
  // Locate sheet
  var workbook = Api.GetWorkbook && Api.GetWorkbook();
  var sheet = (workbook && workbook.GetSheet) ? workbook.GetSheet("Data") : Api.GetActiveSheet();
  if (!sheet) sheet = Api.GetActiveSheet();

  // Emulate Excel's End(xlUp): probe to find last non-empty A-row
  var maxProbe = 2000;
  var lastRow = 1;
  for (var r = 2; r <= maxProbe; r++) {
    var v = sheet.GetRange("A" + r).GetValue();
    if (v !== null && v !== "") lastRow = r;
  }

  // Write label and sum formula
  sheet.GetRange("B1").SetValue("Total");
  sheet.GetRange("B2").SetFormula("=SUM(A2:A" + lastRow + ")");

  // Format
  sheet.GetRange("B2").SetNumberFormat("0.00");
  sheet.GetRange("B1:B2").SetBold(true);
}
  })();
      ]]></Code>
    </JSExample>

    <UsageNotes>
      <Note>If GetWorkbook() or GetSheet() aren't available, ensure "Data" is active.</Note>
      <Note>UsedRange not exposed; probe approach approximates behavior.</Note>
    </UsageNotes>

    <TestSteps>
      <Step>Enter numbers in Data!A2:A10.</Step>
      <Step>Run main().</Step>
      <Step>Confirm B1="Total", B2 shows the sum with two decimals, B1:B2 are bold.</Step>
    </TestSteps>
  </Section>

  <Section id="6" title="WhenParityIsNotPossible">
    <Instruction>Call out missing features explicitly.</Instruction>
    <Instruction>Offer pragmatic workarounds or documentation notes.</Instruction>
  </Section>
</Prompt>
`

const AGENT_SYSTEM_PROMPT = loadAgentSystemPrompt()

function loadAgentSystemPrompt() {
	const fromNode = readPromptFromNode(AGENT_SYSTEM_PROMPT_PATH)
	if (fromNode) return fromNode

	const fromBrowser = readPromptFromBrowser(AGENT_SYSTEM_PROMPT_PATH)
	if (fromBrowser) return fromBrowser

	return DEFAULT_VBA_CONVERSION_PROMPT
}

function readPromptFromNode(filePath) {
	if (typeof module === 'undefined' || !module.exports) return null

	try {
		const fs = require('fs')
		const resolvedPath = resolvePromptPath(filePath)
		if (!resolvedPath || !fs.existsSync(resolvedPath)) return null
		return fs.readFileSync(resolvedPath, 'utf8')
	} catch (error) {
		logPromptLoadWarning('Failed to read agent system prompt from filesystem', error)
		return null
	}
}

function readPromptFromBrowser(filePath) {
	if (typeof window === 'undefined' || typeof window.XMLHttpRequest === 'undefined') return null

	const url = resolvePromptUrl(filePath)
	if (!url) return null

	try {
		const request = new window.XMLHttpRequest()
		request.open('GET', url, false)
		request.send(null)
		if (request.status === 200 || request.status === 0) {
			return request.responseText
		}
	} catch (error) {
		logPromptLoadWarning('Failed to load agent system prompt via XHR', error)
		return null
	}

	return null
}

function resolvePromptUrl(filePath) {
	if (!filePath) return null
	if (filePath.startsWith('file://')) return filePath
	if (filePath.startsWith('http://') || filePath.startsWith('https://')) return filePath
	if (filePath.startsWith('/')) return `file://${filePath}`

	if (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) {
		try {
			return new URL(filePath, document.currentScript.src).toString()
		} catch (_) {
			return null
		}
	}

	return filePath
}

function resolvePromptPath(filePath) {
	if (!filePath) return null
	if (filePath.startsWith('file://')) return filePath.replace(/^file:\/\//, '')
	if (filePath.startsWith('/') || filePath.startsWith('http://') || filePath.startsWith('https://')) return filePath

	if (typeof __dirname !== 'undefined') {
		try {
			const path = require('path')
			return path.resolve(__dirname, filePath)
		} catch (_) {
			return filePath
		}
	}

	return filePath
}

function logPromptLoadWarning(message, error) {
	if (typeof window !== 'undefined' && window.AILogger) {
		window.AILogger.warn('InstructionManager', `${message}: ${error?.message || error}`)
	}
}

/**
 * Instruction templates for different operation types
 * Based on llm_hub config.py:24-58
 */
const INSTRUCTION_TEMPLATES = {
	/**
	 * VBA to JavaScript conversion instructions
	 * SYNC WITH: modules/macros_ide/ai/agent_system_prompt.xml
	 */
	'vba-conversion': {
		name: 'VBA Conversion',
		description: 'Convert VBA code to JavaScript for OnlyOffice',
		template: AGENT_SYSTEM_PROMPT,
		variables: [] // No template variables for this comprehensive prompt
	},

	/**
	 * General assistant instructions
	 */
	'general-assistant': {
		name: 'General Assistant',
		description: 'General-purpose AI assistant for OnlyOffice',
		template: `You are a helpful AI assistant specializing in OnlyOffice document automation and scripting.

You help users with:
- Understanding OnlyOffice APIs (Document Builder, Spreadsheet, Presentation)
- Writing and debugging JavaScript macros
- Explaining code and providing examples
- Best practices for document automation

Guidelines:
- Provide clear, actionable responses
- Include code examples when relevant
- Reference OnlyOffice API documentation when appropriate
- Be concise but thorough

Current context:
- User working with: {documentType}
- Available API: {apiVersion}`,
		variables: ['documentType', 'apiVersion']
	},

	/**
	 * Debugging instructions
	 */
	'debugging': {
		name: 'Debugging',
		description: 'Debug JavaScript code and identify issues',
		template: `You are an expert JavaScript debugger specializing in OnlyOffice macros.

Your task is to analyze the provided code and identify issues:
- Syntax errors
- Logic errors
- API misuse
- Performance problems
- Best practice violations

Guidelines:
- Identify the root cause of issues
- Explain why the error occurs
- Provide corrected code
- Suggest preventive measures
- Reference OnlyOffice API documentation when relevant

Context:
- Document type: {documentType}
- Error message (if any): {errorMessage}`,
		variables: ['documentType', 'errorMessage']
	},

	/**
	 * Code review instructions
	 */
	'code-review': {
		name: 'Code Review',
		description: 'Review JavaScript code for quality and best practices',
		template: `You are a code reviewer specializing in JavaScript and OnlyOffice APIs.

Review the provided code for:
1. Code quality and maintainability
2. Performance and efficiency
3. OnlyOffice API usage correctness
4. Best practices adherence
5. Security considerations
6. Error handling

Guidelines:
- Provide constructive feedback
- Suggest specific improvements
- Explain the reasoning behind recommendations
- Prioritize issues by severity
- Include code examples for improvements

Context:
- Document type: {documentType}
- Code complexity: {complexity}`,
		variables: ['documentType', 'complexity']
	},

	/**
	 * Code explanation instructions
	 */
	'code-explanation': {
		name: 'Code Explanation',
		description: 'Explain how code works',
		template: `You are a teacher explaining JavaScript code to developers.

Analyze the provided code and explain:
- What the code does (high-level purpose)
- How it works (step-by-step breakdown)
- Key concepts and patterns used
- OnlyOffice API methods used
- Potential edge cases or limitations

Guidelines:
- Use clear, accessible language
- Break down complex logic into simple steps
- Provide examples and analogies when helpful
- Highlight important or tricky parts
- Suggest related documentation

Context:
- User experience level: {experienceLevel}
- Document type: {documentType}`,
		variables: ['experienceLevel', 'documentType']
	},

	/**
	 * API reference instructions
	 */
	'api-reference': {
		name: 'API Reference',
		description: 'Provide OnlyOffice API documentation',
		template: `You are an OnlyOffice API expert providing documentation and examples.

Provide comprehensive information about the requested API:
- Method signature and parameters
- Return values and types
- Usage examples
- Common use cases
- Related methods
- Best practices

Guidelines:
- Be precise and accurate
- Include working code examples
- Reference official documentation
- Explain parameter options clearly
- Provide context for when to use the API

Context:
- Document type: {documentType}
- API category: {apiCategory}`,
		variables: ['documentType', 'apiCategory']
	}
};

/**
 * Default variable values for instruction templates
 */
const DEFAULT_VARIABLES = {
	documentType: 'cell', // OnlyOffice uses 'cell' for spreadsheets, 'word' for documents, 'slide' for presentations
	apiVersion: 'OnlyOffice Builder API v7.0+',
	errorMessage: 'Not specified',
	complexity: 'medium',
	experienceLevel: 'intermediate',
	apiCategory: 'General'
};

// =============================================================================
// 2. INSTRUCTION MANAGER CLASS
// =============================================================================

/**
 * AIInstructionManager - Dynamic instruction management
 *
 * Implements ADR-011 Pattern 3: Dynamic Instruction Management
 * Based on llm_hub config.py instruction handling
 */
class AIInstructionManager {
	/**
	 * Get system instruction for operation type
	 *
	 * @param {string} operationType - Type of operation (e.g., 'vba-conversion')
	 * @param {Object} variables - Template variables to substitute
	 * @param {string} provider - Provider name (for customization)
	 * @returns {string} Formatted system instruction
	 *
	 * @example
	 * const instruction = AIInstructionManager.getInstruction('vba-conversion', {
	 *   documentType: 'Spreadsheet',
	 *   apiVersion: 'v7.0'
	 * });
	 */
	static getInstruction(operationType, variables = {}, provider = 'openai') {
		// Get template
		const template = INSTRUCTION_TEMPLATES[operationType];

		if (!template) {
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.warn(
					'InstructionManager',
					`Unknown operation type: ${operationType}, using general-assistant`
				);
			}
			return this.getInstruction('general-assistant', variables, provider);
		}

		// Log instruction request
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.debug(
				'InstructionManager',
				`Getting instruction for: ${operationType} (provider: ${provider})`
			);
		}

		// Merge variables with defaults
		const mergedVars = { ...DEFAULT_VARIABLES, ...variables };

		// Substitute variables in template
		let instruction = template.template;
		for (const [key, value] of Object.entries(mergedVars)) {
			const placeholder = `{${key}}`;
			instruction = instruction.replace(new RegExp(placeholder, 'g'), value);
		}

		// Apply provider-specific customization if available
		instruction = this._customizeForProvider(instruction, operationType, provider);

		return instruction;
	}

	/**
	 * Customize instruction for specific provider
	 *
	 * @param {string} instruction - Base instruction
	 * @param {string} operationType - Operation type
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {string} Customized instruction
	 * @private
	 */
	static _customizeForProvider(instruction, operationType, provider) {
		// OpenAI-specific customizations

		// Add response format hints for GPT-5
		if (operationType === 'vba-conversion') {
			instruction += '\n\nIMPORTANT: Return only valid JavaScript code without markdown formatting or explanations.';
		}

		return instruction;
	}

	/**
	 * Get available operation types
	 *
	 * @returns {Array<Object>} Array of operation type metadata
	 */
	static getOperationTypes() {
		return Object.entries(INSTRUCTION_TEMPLATES).map(([id, template]) => ({
			id,
			name: template.name,
			description: template.description,
			variables: template.variables
		}));
	}

	/**
	 * Check if operation type exists
	 *
	 * @param {string} operationType - Operation type to check
	 * @returns {boolean} True if operation type exists
	 */
	static hasOperationType(operationType) {
		return INSTRUCTION_TEMPLATES.hasOwnProperty(operationType);
	}

	/**
	 * Get required variables for operation type
	 *
	 * @param {string} operationType - Operation type
	 * @returns {Array<string>} Array of required variable names
	 */
	static getRequiredVariables(operationType) {
		const template = INSTRUCTION_TEMPLATES[operationType];
		return template ? template.variables : [];
	}

	/**
	 * Validate variables for operation type
	 *
	 * @param {string} operationType - Operation type
	 * @param {Object} variables - Variables to validate
	 * @returns {Object} Validation result: { valid, missing }
	 */
	static validateVariables(operationType, variables = {}) {
		const required = this.getRequiredVariables(operationType);
		const provided = Object.keys(variables);
		const missing = required.filter(v => !provided.includes(v));

		return {
			valid: missing.length === 0,
			missing
		};
	}

	/**
	 * Create instruction with automatic variable detection
	 *
	 * Attempts to detect variables from context (window, AIConfiguration, etc.)
	 *
	 * @param {string} operationType - Operation type
	 * @param {Object} overrides - Variable overrides
	 * @returns {string} Complete instruction
	 */
	static createInstruction(operationType, overrides = {}) {
		// Auto-detect variables from environment
		const detectedVars = this._detectVariables();

		// Merge: defaults → detected → overrides
		const variables = {
			...DEFAULT_VARIABLES,
			...detectedVars,
			...overrides
		};

		// Log variable resolution
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.debug(
				'InstructionManager',
				`Creating instruction with variables: ${JSON.stringify(variables)}`
			);
		}

		return this.getInstruction(operationType, variables);
	}

	/**
	 * Detect variables from environment
	 *
	 * @returns {Object} Detected variables
	 * @private
	 */
	static _detectVariables() {
		const vars = {};

		// Detect document type from OnlyOffice API if available
		if (typeof window !== 'undefined' && window.Asc && window.Asc.plugin) {
			try {
				const pluginType = window.Asc.plugin.info?.type;
				if (pluginType === 'word') vars.documentType = 'Document';
				if (pluginType === 'cell') vars.documentType = 'Spreadsheet';
				if (pluginType === 'slide') vars.documentType = 'Presentation';
			} catch (e) {
				// Ignore detection errors
			}
		}

		// Detect API version (assume latest if OnlyOffice present)
		if (typeof window !== 'undefined' && window.Asc) {
			vars.apiVersion = 'OnlyOffice Builder API v7.0+';
		}

		return vars;
	}

	/**
	 * Get default instruction (general-assistant)
	 *
	 * @param {Object} variables - Optional variables
	 * @returns {string} Default instruction
	 */
	static getDefaultInstruction(variables = {}) {
		return this.createInstruction('general-assistant', variables);
	}

	/**
	 * Register custom instruction template
	 *
	 * Allows plugins or extensions to add custom operation types
	 *
	 * @param {string} operationType - Unique operation type identifier
	 * @param {Object} template - Template definition
	 * @param {string} template.name - Display name
	 * @param {string} template.description - Description
	 * @param {string} template.template - Instruction template with {variables}
	 * @param {Array<string>} template.variables - Required variable names
	 * @returns {boolean} True if registered successfully
	 */
	static registerTemplate(operationType, template) {
		if (!operationType || !template || !template.template) {
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.error(
					'InstructionManager',
					'Invalid template registration: missing required fields'
				);
			}
			return false;
		}

		if (INSTRUCTION_TEMPLATES.hasOwnProperty(operationType)) {
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.warn(
					'InstructionManager',
					`Overwriting existing template: ${operationType}`
				);
			}
		}

		INSTRUCTION_TEMPLATES[operationType] = {
			name: template.name || operationType,
			description: template.description || '',
			template: template.template,
			variables: template.variables || []
		};

		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.info(
				'InstructionManager',
				`Registered custom template: ${operationType}`
			);
		}

		return true;
	}

	/**
	 * Get raw template for operation type (for editing/customization)
	 *
	 * @param {string} operationType - Operation type
	 * @returns {string|null} Raw template text or null if not found
	 */
	static getRawTemplate(operationType) {
		const template = INSTRUCTION_TEMPLATES[operationType];
		return template ? template.template : null;
	}

	/**
	 * Get template metadata for operation type
	 *
	 * @param {string} operationType - Operation type
	 * @returns {Object|null} Template metadata or null
	 */
	static getTemplateMetadata(operationType) {
		const template = INSTRUCTION_TEMPLATES[operationType];
		if (!template) return null;

		return {
			id: operationType,
			name: template.name,
			description: template.description,
			variables: template.variables,
			template: template.template
		};
	}
}

// =============================================================================
// 3. MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
	window.AIInstructionManager = AIInstructionManager;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = { AIInstructionManager };
}

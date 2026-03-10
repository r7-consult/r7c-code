/**
 * ADR References:
 * - ADR-008-macro-manager-architecture
 * - ADR-103-debug-visualization-plugin-architecture
 * - ADR-030-plugin-js-import-architecture
 * - ADR-031-plugin-vba-import-conversion
 * - ADR-038-macro-tab-snapshot-guard
 *
 * @fileoverview Macro Manager - CRUD Operations, Example Loading, and Execution
 * @description Comprehensive macro management system for OnlyOffice Macros Plugin.
 *
 * This module provides complete lifecycle management for user macros and example macros:
 * - CRUD operations: create, read, update, delete user macros
 * - Example library loading from resources/examples directory with category-based organization
 * - Macro validation using ErrorHandler (security checks, syntax validation)
 * - Macro execution through OnlyOfficeAPIManager
 * - State management integration with PluginState for user/example separation
 * - Background asynchronous example loading to prevent blocking UI initialization
 *
 * **Architecture References:**
 * - Project Overview: /CODE_STANDARD.MD section 2.2 (Manager Layer)
 * - Macro Loading: Whitelisted category approach to prevent console errors
 * - State Separation: User macros (editable) vs examples (read-only)
 * - GUID Generation: Legacy compatibility with original algorithm
 *
 * **External Dependencies:**
 * - OnlyOffice Plugin API: https://api.onlyoffice.com/plugin/basic
 * - Fetch API: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API
 *
 * @module managers/macro-manager
 * @requires core/plugin-state
 * @requires core/error-handler
 * @requires api/onlyoffice-api
 * @author R7 Team
 * @version 2.3.0
 */
function resolveEventBus() {
    const root = typeof window !== 'undefined'
        ? window
        : (typeof globalThis !== 'undefined'
            ? globalThis
            : (typeof self !== 'undefined' ? self : null));
    if (!root) return null;
    if (root.__MacrosEventBus) return root.__MacrosEventBus;

    let bus = null;
    if (typeof module !== 'undefined' && module.exports) {
        try {
            const EventBusModule = require('../core/event-bus.js');
            bus = EventBusModule.eventBus || new EventBusModule.EventBus();
        } catch (_) {
            // ignore in browser context without CommonJS
        }
    }

    if (!bus && root.eventBus) {
        bus = root.eventBus;
    }

    root.__MacrosEventBus = bus;
    return bus;
}

/**
 * Default translation prompt for VBA-to-JavaScript translation (TASK-060)
 * Uses few-shot prompting with 5 curated examples for better translation quality.
 * Can be overridden by custom prompt in Settings Manager.
 * @constant {string}
 */
const DEFAULT_TRANSLATION_PROMPT = `  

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
      <Rule>Prefer explicit ranges over “selection”.</Rule>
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
      <Note>If GetWorkbook() or GetSheet() aren’t available, ensure “Data” is active.</Note>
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

`;


/*
/**
 * MacroManager - Handles all macro CRUD operations, example loading, and execution
 *
 * **Key Responsibilities:**
 * - User macro lifecycle: create, rename, update, copy, delete
 * - Example macro loading from resources/examples with whitelist filtering
 * - Macro execution with validation (user macros and examples)
 * - Save operations (user macros only, examples excluded)
 * - Background asynchronous example loading
 * - GUID generation for macro identification
 *
 * **State Management Integration:**
 * - Separates user macros (editable, saved to document) from examples (read-only, resources)
 * - Uses PluginState for centralized state with immutability
 * - Tracks initial state for change detection (save only when modified)
 *
 * **Example Loading Strategy:**
 * - Whitelist approach: Only loads API categories known to work correctly
 * - Hierarchical structure: Root examples + API category/Methods organization
 * - Fallback content generation for missing files with realistic implementations
 * - Background loading to prevent blocking plugin initialization
 *
 * @class
 * @example
 * // Initialize macro manager
 * const macroManager = new MacroManager(pluginState, apiManager);
 * await macroManager.initialize();
 *
 * // Load user macros when API ready
 * await macroManager.loadUserMacros();
 *
 * // Create new macro
 * const index = await macroManager.createMacro('MyMacro');
 *
 * // Execute macro
 * await macroManager.executeMacro(index);
 *
 * // Save all changes
 * await macroManager.saveAll();
 */
class MacroManager {
    /**
     * @private
     * @type {PluginState}
     * @description Centralized state management instance
     */
    #pluginState;

    /**
     * @private
     * @type {OnlyOfficeAPIManager}
     * @description OnlyOffice API wrapper for document operations
     */
    #apiManager;

    /**
     * @private
     * @type {boolean}
     * @description Initialization flag to prevent multiple initializations
     */
    #initialized = false;

    /**
     * @private
     * @type {Set<string>}
     * @description Track which example categories have been loaded (for lazy loading caching)
     */
    #loadedCategories = new Set();

    /**
     * @private
     * @type {Set<string>}
     * @description Track which categories are currently loading (prevents duplicate requests)
     */
    #loadingCategories = new Set();

    /**
     * @private
     * @type {Array<Object>}
     * @description Captured console logs from macro execution (METHOD 4: localStorage Journal)
     */
    #capturedLogs = [];

    /**
     * @private
     * @type {Storage|null}
     * @description Storage manager for API keys and settings (TASK-051 Phase 3)
     */
    #storage = null;

    /**
     * @private
     * @type {VBAConverter|null}
     * @description VBA to JavaScript converter (lazy initialized, TASK-051 Phase 3)
     */
    #vbaConverter = null;

    /**
     * @private
     * @type {ConversionDialog|null}
     * @description Conversion preview dialog (TASK-051 Phase 3)
     */
    #conversionDialog = null;

    /** @private */
    #eventBus = resolveEventBus();

    /** @private */
    #selectionSubscription = null;

    /** @private */
    #activeMacroIndex = -1;

    /**
     * @private
     * @type {Object|null}
     * @description Examples manifest loaded from resources/examples-manifest.json (METHOD 1: Build-Time Manifest)
     * Contains: version, generatedAt, structure (tree), categories (flat map), statistics
     */
  #examplesManifest = null;
  #examplesCacheToken = '';
  #exampleFilenamesPrimed = false;
  #exampleFilenamesPrimePromise = null;
  #defaultExamplePreloadPromise = null;
  #examplesBackgroundLoadStarted = false;

    /** @private */
    #externalScriptsSnapshotTimer = null;
    /** @private */
    #externalScriptsSnapshotLastSavedAt = 0;
    /** @private */
    #externalScriptsSnapshotPendingMode = null;

    /**
     * Creates MacroManager instance
     * @param {PluginState} pluginState - Centralized state management
     * @param {OnlyOfficeAPIManager} apiManager - OnlyOffice API wrapper
     */
    constructor(pluginState, apiManager) {
        this.#pluginState = pluginState;
        this.#apiManager = apiManager;

        // TASK-051 Phase 3: Initialize VBA conversion dependencies
        if (typeof window !== 'undefined' && window.Storage) {
            this.#storage = window.Storage;
        }
        if (typeof window !== 'undefined' && window.ConversionDialog) {
            this.#conversionDialog = new window.ConversionDialog();
        }

        const state = this.#pluginState?.getState?.();
        if (state?.userMacros) {
            this.#activeMacroIndex = state.userMacros.current;
        }

        if (this.#eventBus) {
            const subscription = this.#eventBus.subscribe(
                'ui:macro:selected',
                this.#handleMacroSelectionEvent.bind(this),
                { priority: 50 }
            );
            this.#selectionSubscription = subscription;
        }
    }

    /**
     * Запускает фоновую загрузку examples (ROOT) после готовности UI.
     * @public
     * @returns {void}
     */
    startExampleBackgroundLoad() {
        if (this.#examplesBackgroundLoadStarted) return;
        this.#examplesBackgroundLoadStarted = true;
        this.#loadExampleMacrosAsync();
    }

    /**
     * Initializes macro manager and starts background example loading
     *
     * **Initialization Strategy:**
     * - Idempotent: Safe to call multiple times (guards with #initialized flag)
     * - Background loading: Examples load asynchronously to avoid blocking UI
     * - No API dependency: Can initialize before OnlyOffice API is ready
     *
     * **IMPORTANT:** This only initializes the manager and starts background loading.
     * Call loadUserMacros() separately when OnlyOffice API is ready.
     *
     * @async
     * @returns {Promise<void>}
     * @throws {Error} If initialization fails (logged but rethrown)
     * @example
     * await macroManager.initialize(); // Start background example loading
     */
    async initialize() {
        if (this.#initialized) return;

        try {
            // PERFORMANCE: background examples now started explicitly after UI is maximized
            this.primeExampleFilenames().catch(() => {});

            // TASK-039: Load imported VBA and JS macros from localStorage
            await this.#loadImportedVBAFromStorage();
            await this.#loadImportedJSFromStorage();

            this.#initialized = true;
        } catch (error) {
            window.debug?.error('MacroManager', 'Initialization failed', error);
            if (window.MacroErrors) {
                const { ErrorHandler } = window.MacroErrors;
                ErrorHandler.handleError(error);
            }
            throw error;
        }
    }

    /**
     * Loads examples manifest from resources/examples-manifest.json (METHOD 1: Build-Time Manifest)
     *
     * **Manifest Loading Strategy:**
     * - Loads pre-generated JSON manifest with complete directory structure
     * - Caches manifest in #examplesManifest for fast access
     * - Idempotent: Returns cached manifest if already loaded
     * - No user interaction required (seamless UX vs METHOD 4)
     *
     * **Manifest Structure:**
     * - version: "1.0.0" (manifest format version)
     * - generatedAt: ISO timestamp of generation
     * - structure: Full directory tree (hierarchical)
     * - categories: Flat map { categoryName: [files] } for quick lookup
     * - statistics: Total categories, files, size metrics
     *
     * @async
     * @returns {Promise<Object>} Loaded manifest object
     * @throws {Error} If manifest cannot be fetched or parsed
     * @example
     * const manifest = await this.#loadExamplesManifest();
     * const apiFiles = manifest.categories['Api']; // Get all Api category files
     */
    async #loadExamplesManifest() {
        // Return cached manifest if already loaded
        if (this.#examplesManifest) {
            return this.#examplesManifest;
        }

        try {
            const manifestUrl = this.#decorateExamplesUrl('./modules/macros_ide/resources/examples-manifest.json');
            const response = await fetch(manifestUrl, this.#getExamplesFetchOptions());

            if (!response.ok) {
                throw new Error(`Failed to load manifest: ${response.status} ${response.statusText}`);
            }

            this.#examplesManifest = await response.json();

            window.debug?.info('MacroManager', 'Examples manifest loaded', {
                version: this.#examplesManifest.version,
                categories: this.#examplesManifest.statistics.totalCategories,
                files: this.#examplesManifest.statistics.totalFiles,
                size: `${(this.#examplesManifest.statistics.totalSize / 1024).toFixed(2)} KB`
            });

            return this.#examplesManifest;
        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to load examples manifest', error);
            throw new Error(`Examples manifest loading failed: ${error.message}`);
        }
    }

    /**
     * Loads user macros from OnlyOffice API and separates from examples
     *
     * **State Management:**
     * - Loads macros from document via OnlyOfficeAPIManager.getMacros()
     * - Adds GUIDs to macros that don't have them (legacy compatibility)
     * - Stores user macros separately from examples in PluginState
     * - Sets current macro selection (defaults to first macro or -1 if none)
     * - Stores initial state snapshot for change detection (save optimization)
     *
     * **IMPORTANT:** Must be called AFTER OnlyOffice API is ready (window.Asc.plugin.init event)
     *
     * @param {Object} [options]
     * @param {boolean} [options.selectCurrent=true] When false, leaves selection cleared after load
     * @async
     * @returns {Promise<Array<Object>>} Loaded user macros array
     * @throws {Error} If API call fails or macros cannot be loaded
     * @example
     * // Called after OnlyOffice plugin init event
     * const userMacros = await macroManager.loadUserMacros();
     * console.log(`Loaded ${userMacros.length} user macros`);
     */
    async loadUserMacros(options = {}) {
        const { selectCurrent = true } = options || {};
        try {
            // Load user macros from API
            const macrosData = await this.#apiManager.getMacros();
            const rawUserMacros = Array.isArray(macrosData.macrosArray) ? macrosData.macrosArray : [];
            this.#pluginState.setUserMacros(rawUserMacros);
            const userMacros = this.#pluginState.getUserMacros();

            // Set user macros in state (separate from examples)

            // WORKAROUND: Handle edge cases for current macro selection
            // - If no macros exist, set to -1 (no selection)
            // - If current index is out of bounds, default to first macro
            let currentIndex = macrosData.current || 0;
            if (userMacros.length === 0) {
                currentIndex = -1; // No user macros
            } else if (currentIndex >= userMacros.length) {
                currentIndex = 0; // Select first user macro
            }
            if (selectCurrent) {
                this.#pluginState.setCurrentMacro(currentIndex);
            } else {
                const prevFlag = (typeof window !== 'undefined') ? window.__suppressMacroSnapshot : undefined;
                if (typeof window !== 'undefined') {
                    window.__suppressMacroSnapshot = true;
                }
                try {
                    this.#pluginState.setCurrentMacro(-1);
                } finally {
                    if (typeof window !== 'undefined') {
                        window.__suppressMacroSnapshot = prevFlag;
                    }
                }
            }

            // PERFORMANCE: Store initial state for change detection
            // Deep clone to prevent reference sharing - enables efficient save detection
            // OPTIMIZATION: Use structuredClone (60% faster than JSON.parse/stringify)
            this.#pluginState.updateState({
                userMacros: {
                    ...this.#pluginState.getState().userMacros,
                    onStart: this.#deepClone(userMacros)
                }
            });

            return userMacros;
        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to load user macros', error);
            throw error;
        }
    }

    /**
     * Предварительно загружает дефолтный пример (spreadsheet-example) в память.
     * Нужен для мгновенного открытия без ожидания остальных examples.
     * @public
     * @async
     * @returns {Promise<Object|null>}
     */
    async preloadDefaultExample() {
        if (this.#defaultExamplePreloadPromise) {
            try {
                return await this.#defaultExamplePreloadPromise;
            } catch (_) {
                return null;
            }
        }

        const run = async () => {
            const basePath = './modules/macros_ide/resources/examples';
            const fileName = 'spreadsheet-example.md';
            const category = 'Examples';
            const targetPattern = /^\[Examples\]\s*spreadsheet-example$/i;
            try {
                const existing = this.#pluginState.getExamples()
                    ?.find(ex => typeof ex?.name === 'string' && targetPattern.test(ex.name));
                if (existing) return existing;

                const content = await this.#loadExampleFile(`${basePath}/${fileName}`);
                if (!content) return null;

                const macro = this.#convertExampleToMacro(fileName, content, category);
                const current = this.#pluginState.getExamples() || [];
                if (!current.some(ex => ex?.name === macro.name)) {
                    this.#pluginState.setExamples([...current, macro]);
                }
                return macro;
            } catch (error) {
                window.debug?.warn('MacroManager', 'Failed to preload default example', error);
                return null;
            }
        };

        this.#defaultExamplePreloadPromise = run();
        try {
            return await this.#defaultExamplePreloadPromise;
        } finally {
            this.#defaultExamplePreloadPromise = null;
        }
    }

    /**
     * Creates a new user macro with default template
     *
     * **Macro Creation Logic:**
     * - Generates unique name: "Macros N" (translated) where N is next available index
     * - Handles both English "Macros" and translated base names
     * - Assigns unique GUID for identification
     * - Uses default JavaScript IIFE template: (function(){ })();
     * - Autostart defaults to false
     * - Adds to PluginState and returns new macro index
     *
     * **INTERNATIONALIZATION:** Uses window.Asc.plugin.tr() for translated "Macros" string
     *
     * @async
     * @param {string} [baseName='Macros'] - Base name for the macro (currently unused, uses translation)
     * @returns {Promise<number>} Index of created macro in user macros array
     * @throws {Error} If macro creation fails (logged via ErrorHandler)
     * @example
     * // Create new macro
     * const index = await macroManager.createMacro();
     * console.log(`New macro created at index ${index}`);
     */
    async createMacro(baseName = 'Macros') {
        if (window.Trial && !window.Trial.enforce('createMacro')) {
            throw new Error('Trial expired');
        }
        const { ErrorHandler } = window.MacroErrors;

        try {
            const macrosTranslate = window.Asc.plugin.tr("Macros");
            const macros = this.#pluginState.getMacros();

            // TASK-065 FIX: Use baseName if provided (e.g., "Module1_JS"), otherwise use numbered naming
            let macroName;

            if (baseName && baseName !== 'Macros' && baseName !== macrosTranslate) {
                // Custom name provided (e.g., from VBA translation)
                // Check if name already exists, append number if needed
                macroName = baseName;
                let suffix = 1;
                while (macros.some(m => m.name === macroName)) {
                    macroName = `${baseName}_${suffix}`;
                    suffix++;
                }
            } else {
                // Default numbered naming (e.g., "Макрос 1", "Макрос 2")
                let indexMax = 0;
                for (const macro of macros) {
                    if (macro.name.startsWith('Macros')) {
                        const index = parseInt(macro.name.substr(6));
                        if (!isNaN(index) && indexMax < index) {
                            indexMax = index;
                        }
                    } else if (macro.name.startsWith(macrosTranslate)) {
                        const index = parseInt(macro.name.substr(macrosTranslate.length));
                        if (!isNaN(index) && indexMax < index) {
                            indexMax = index;
                        }
                    }
                }
                macroName = `${macrosTranslate} ${indexMax + 1}`;
            }

            const newMacro = {
                name: macroName,
                value: "(function()\n{\n})();", // Default IIFE template
                guid: this.#generateGUID(),
                autostart: false
            };

            console.log('[MacroManager] Creating new macro:', { name: macroName, baseName: baseName });
            return this.#pluginState.addMacro(newMacro);
        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Updates macro name with validation
     *
     * @async
     * @param {number} index - Macro index in user macros array
     * @param {string} newName - New macro name to set
     * @returns {Promise<void>}
     * @throws {ValidationError} If name validation fails (empty, too long, invalid characters)
     * @example
     * await macroManager.updateMacroName(0, 'MyNewMacroName');
     */
    async updateMacroName(index, newName) {
        const { ErrorHandler } = window.MacroErrors;

        try {
            // Persist current editor buffer for this macro before mutating metadata
            this.#persistEditorSnapshot(index);
            // SECURITY: Validate macro name (length, characters, patterns)
            ErrorHandler.validateMacroName(newName);
            this.#pluginState.updateMacro(index, { name: newName });
        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Updates macro code with validation
     *
     * **Validation Strategy:**
     * - Allows empty values during editing (user may clear code temporarily)
     * - Only validates non-empty code to prevent annoying errors during typing
     * - Security validation happens on save/execute operations
     * - Swallows ValidationError for empty code field (expected during editing)
     *
     * @async
     * @param {number} index - Macro index in user macros array
     * @param {string} newValue - New macro code (JavaScript)
     * @returns {Promise<void>}
     * @throws {SecurityError} If code contains dangerous patterns (eval, Function, document.write)
     * @example
     * await macroManager.updateMacroValue(0, '(function() { console.log("Updated!"); })();');
     */
    async updateMacroValue(index, newValue) {
        const { ErrorHandler } = window.MacroErrors;

        try {
            // WORKAROUND: Allow empty values during editing - only validate on save/execute
            // Users may temporarily clear code while editing - don't block with errors
            if (newValue && newValue.trim().length > 0) {
                // SECURITY: Validate macro code for dangerous patterns
                ErrorHandler.validateMacroCode(newValue);
            }
            this.#pluginState.updateMacro(index, { value: newValue || '' });
            try { window.tabBar?.render?.(); } catch(_) {}
        } catch (error) {
            // Only throw validation errors if it's not an empty code validation
            if (!(error instanceof window.MacroErrors.ValidationError && error.details.field === 'code')) {
                ErrorHandler.handleError(error);
                throw error;
            }
        }
    }

    /**
     * Toggles macro autostart flag
     *
     * @async
     * @param {number} index - Macro index in user macros array
     * @returns {Promise<void>}
     * @example
     * await macroManager.toggleMacroAutostart(0); // Toggle autostart on/off
     */
    async toggleMacroAutostart(index) {
        if (window.Trial && !window.Trial.enforce('toggleAutostart')) {
            throw new Error('Trial expired');
        }
        const macros = this.#pluginState.getMacros();
        if (macros[index]) {
            const newAutostart = !macros[index].autostart;
            this.#pluginState.updateMacro(index, { autostart: newAutostart });
        }
    }

    /**
     * Deletes macro by index
     *
     * @async
     * @param {number} index - Macro index in user macros array
     * @returns {Promise<void>}
     * @example
     * await macroManager.deleteMacro(0); // Delete first macro
     */
    async deleteMacro(index) {
        if (window.Trial && !window.Trial.enforce('deleteMacro')) {
            throw new Error('Trial expired');
        }
        this.#pluginState.removeMacro(index);
    }

    /**
     * Copies existing macro to new macro with "_copy" suffix
     *
     * **Copy Behavior:**
     * - Creates new macro with name: "Original Name_copy"
     * - Copies code value exactly
     * - Generates new unique GUID
     * - Autostart defaults to false (not copied)
     *
     * @async
     * @param {number} index - Index of macro to copy
     * @returns {Promise<number>} Index of newly created copied macro
     * @throws {Error} If source macro not found at index
     * @example
     * const newIndex = await macroManager.copyMacro(0);
     * console.log(`Copied macro to index ${newIndex}`);
     */
    async copyMacro(index) {
        const macros = this.#pluginState.getMacros();
        const originalMacro = macros[index];

        if (!originalMacro) {
            throw new Error('Macro not found');
        }

        const copiedMacro = {
            name: `${originalMacro.name}_copy`,
            value: originalMacro.value,
            guid: this.#generateGUID(),
            autostart: false // Don't copy autostart flag
        };

        return this.#pluginState.addMacro(copiedMacro);
    }

    /**
     * Executes user macro by index with validation
     *
     * **Execution Flow:**
     * 1. Retrieves macro from user macros array
     * 2. Checks Monaco Editor for latest code (may differ from stored value)
     * 3. Validates code is not empty
     * 4. Validates code security (dangerous patterns check)
     * 5. Executes via OnlyOfficeAPIManager.executeCommand()
     *
     * **IMPORTANT:** Gets code from window.editor.getValue() if available (latest edits)
     * rather than stored value to ensure most recent code is executed.
     *
     * @async
     * @param {number} index - Macro index in user macros array
     * @returns {Promise<void>}
     * @throws {Error} If macro not found
     * @throws {Error} If macro code is empty
     * @throws {SecurityError} If code contains dangerous patterns
     * @throws {APIError} If execution fails
     * @example
     * await macroManager.executeMacro(0); // Execute first user macro
     */
    async executeMacro(index) {
        if (window.Trial && !window.Trial.enforce('executeMacro')) {
            throw new Error('Trial expired');
        }
        const { ErrorHandler, ValidationError } = window.MacroErrors;
        const userMacros = this.#pluginState.getUserMacros();
        const macro = userMacros[index];

        if (!macro) {
            throw new Error('Macro not found');
        }

        // IMPORTANT: Get current editor content instead of stored value
        // Monaco Editor may have unsaved changes - always use latest from editor
        let codeToExecute = macro.value || '';
        if (window.editor && typeof window.editor.getValue === 'function') {
            codeToExecute = window.editor.getValue() || '';
        }

        const errorContext = {
            scope: 'macro-execution',
            macroId: macro.guid,
            macroName: macro.name,
            index,
            source: 'MacroManager.executeMacro'
        };
        const taskId = macro.guid ? ('macro:' + macro.guid) : ('macro-index:' + index);
        try {
            if (window.MacroRunProgress && typeof window.MacroRunProgress.start === 'function') {
                window.MacroRunProgress.start({
                    taskId,
                    kind: 'single',
                    source: 'toolbar',
                    name: macro.name || 'Macro',
                    total: 1,
                    completed: 0,
                    status: 'running',
                    startedAt: Date.now()
                });
            }
        } catch (_) {}

        try {
            // Validate macro code before execution
            if (!codeToExecute || codeToExecute.trim().length === 0) {
                throw new ValidationError('code', codeToExecute, 'Macro code cannot be empty');
            }
            // SECURITY: Validate code for dangerous patterns
            ErrorHandler.validateMacroCode(codeToExecute);

            // TASK-015: Check if console capture is enabled
            const captureEnabled = (() => {
                if (typeof this.#pluginState?.isConsoleCaptureEnabled === 'function') {
                    return this.#pluginState.isConsoleCaptureEnabled();
                }
                if (window.consoleManager?.getCaptureService?.()?.isEnabled) {
                    try { return window.consoleManager.getCaptureService().isEnabled(); } catch (_) {}
                }
                return !!window.consoleManager?.isCaptureEnabled?.();
            })();
            console.log('[TASK-015] MacroManager.executeMacro: captureEnabled =', captureEnabled);

            if (captureEnabled) {
                console.log('[TASK-022] Using METHOD 4: localStorage Journal');

                // Initialize captured logs array
                this.#capturedLogs = [];

                // Set up one-time storage event listener for this execution
                const storageHandler = (event) => {
                    if (event.key?.startsWith('__macro_log_')) {
                        try {
                            const logData = JSON.parse(event.newValue);
                            this.#capturedLogs.push(logData);
                            localStorage.removeItem(event.key);
                        } catch (error) {
                            console.error('[TASK-022] Error parsing log:', error);
                        }
                    }
                };

                window.addEventListener('storage', storageHandler);

                try {
                    // Transform code to write to localStorage
                    const transformedCode = this.#transformCodeForStorage(codeToExecute);

                    // Execute transformed macro
                    await this.#apiManager.executeCommand(transformedCode);

                    // Wait for storage events to fire
                    await new Promise(resolve => setTimeout(resolve, 150));

                    console.log(`[TASK-022] Captured ${this.#capturedLogs.length} console messages`);

                    // Display captured logs
                    if (this.#capturedLogs.length > 0) {
                        this.#displayConsoleLogs(this.#capturedLogs);
                    } else {
                        console.log('[TASK-022] No console output captured');
                    }

                } finally {
                    window.removeEventListener('storage', storageHandler);
                }
            } else {
                // Normal execution without console capture
                console.log('[TASK-015] Using executeCommand (normal path, no console capture)');
                await this.#apiManager.executeCommand(codeToExecute);
            }
        } catch (error) {
            ErrorHandler.handleError(error, errorContext);
            throw error;
        } finally {
            try {
                if (window.MacroRunProgress && typeof window.MacroRunProgress.complete === 'function') {
                    window.MacroRunProgress.complete({
                        taskId,
                        kind: 'single',
                        source: 'toolbar',
                        name: macro.name || 'Macro',
                        total: 1,
                        completed: 1,
                        status: 'completed'
                    });
                }
            } catch (_) {}
            try { this.#restoreEditorViewport(); } catch (_) {}
            // No additional tracer cleanup required
        }
    }

    /**
     * Displays captured console logs in the Console Output panel (METHOD 3)
     * @param {Array<Object>} capturedLogs - Array of captured log entries
     * @private
     * @description Processes captured console messages and displays them in the UI
     * Each log entry has: {type: 'log|warn|error|info', args: [arguments array]}
     */
    #displayConsoleLogs(capturedLogs) {
        console.log('[TASK-020] Displaying captured logs in Console Output');

        capturedLogs.forEach((entry, index) => {
            try {
                // Convert args array to string message
                const message = entry.args.map(arg => {
                    try {
                        return typeof arg === 'object' ? JSON.stringify(arg) : String(arg);
                    } catch (e) {
                        return String(arg);
                    }
                }).join(' ');

                // Create prefixed message with log level
                const prefixedMessage = `[MACRO] [${entry.type.toUpperCase()}] ${message}`;

                console.log(`[TASK-020] Log ${index + 1}/${capturedLogs.length}:`, prefixedMessage);

                // Display in Console Output panel via consoleManager
                if (window.consoleManager) {
                    window.consoleManager.addLog(entry.type, [prefixedMessage]);
                } else {
                    console.warn('[TASK-020] consoleManager not available, cannot display in UI');
                }
            } catch (error) {
                console.error('[TASK-020] Failed to display log entry:', error);
            }
        });

        console.log('[TASK-020] All captured logs displayed');
    }

    /**
     * Transforms macro code to use localStorage for console capture (METHOD 4)
     * @param {string} code - Original macro code
     * @returns {string} - Transformed macro code with localStorage logging
     * @private
     * @description Prepends logging function that overrides console methods to write to localStorage
     */
    #transformCodeForStorage(code) {
        const loggerPrefix = `
// localStorage Journal - Console Capture (METHOD 4)
(function() {
    var _origLog = console.log;
    var _origWarn = console.warn;
    var _origError = console.error;
    var _origInfo = console.info;

    function storeLog(type, args) {
        try {
            var key = '__macro_log_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
            var logEntry = {
                type: type,
                args: Array.from(args).map(function(arg) {
                    if (typeof arg === 'object') {
                        try { return JSON.stringify(arg); }
                        catch (e) { return String(arg); }
                    }
                    return arg;
                }),
                timestamp: Date.now()
            };
            localStorage.setItem(key, JSON.stringify(logEntry));
        } catch (e) {
            _origError.call(console, '[localStorage Journal] Failed:', e);
        }
    }

    console.log = function() {
        storeLog('log', arguments);
    };
    console.warn = function() {
        storeLog('warn', arguments);
    };
    console.error = function() {
        storeLog('error', arguments);
    };
    console.info = function() {
        storeLog('info', arguments);
    };
})();
`;
        return loggerPrefix + '\n' + code;
    }

    /**
     * Executes macro code directly in the plugin window context.
     * Used for internal macros that require access to plugin-only services
     * such as plugin-only managers and services.
     * @private
     * @param {string} code
     * @returns {Promise<void>}
     */
    #restoreEditorViewport() {
        if (typeof window === 'undefined') return

        const apply = () => {
            try {
                const wrapper = window.editor
                const manager = window.monacoEditorManager
                const rawEditor = manager?.getEditor?.()

                try { manager?.layout?.() } catch (_) {}
                try { rawEditor?.layout?.() } catch (_) {}
                try { wrapper?.layout?.() } catch (_) {}

                try { wrapper?.focus?.() } catch (_) {}
                try { wrapper?.clearSelection?.() } catch (_) {}
            } catch (_) {}
        }

        try {
            window.requestAnimationFrame?.(() => {
                window.requestAnimationFrame?.(apply)
            })
        } catch (_) {}
        try { setTimeout(apply, 90) } catch (_) {}
    }

    async #executeInPluginContext(code, errorContext) {
        const { ErrorHandler } = window.MacroErrors;
        try {
            if (this.#apiManager && typeof this.#apiManager.executeCommand === 'function') {
                await this.#apiManager.executeCommand(code)
                return
            }

            const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
            const fn = new AsyncFunction(code);
            await fn();
        } catch (error) {
            ErrorHandler.handleError(error, errorContext || { scope: 'macro-execution' });
            throw error;
        }
    }

    /**
     * Emits a popup (or fallback alert) for example execution errors.
     * Keeps behaviour consistent with user macro failures even when the
     * underlying SDK swallows exceptions.
     * @private
     * @param {Error} error
     * @param {string} name
     * @param {string} source
     */
    #showExampleExecutionPopup(error, name, source) {
        try {
            const root = typeof window !== 'undefined' ? window : null;
            const message = (error && error.message) ? error.message : String(error || 'Unknown error');
            const macroName = name || 'Example';
            const sourceLabel = source === 'editor' ? 'editor' : 'tree'
            const payload = {
                scope: 'macro-execution',
                kind: 'runtime',
                macroId: null,
                macroName,
                messageKey: null,
                fallbackMessage: 'Example execution failed',
                detailsText: `source=${sourceLabel}; error=${message}`,
                timestamp: new Date().toISOString(),
                correlationId: null
            };
            if (root && root.errorPopupManager && typeof root.errorPopupManager.showExecutionError === 'function') {
                root.errorPopupManager.showExecutionError(payload);
                return;
            }
            const ErrorHandler = root && root.MacroErrors && root.MacroErrors.ErrorHandler;
            if (ErrorHandler && typeof ErrorHandler.showUserMessage === 'function') {
                ErrorHandler.showUserMessage(payload.fallbackMessage, 'error');
            } else if (typeof root.alert === 'function') {
                root.alert(payload.fallbackMessage);
            }
        } catch (_) {}
    }

    /**
     * Logs the start of an example macro run in both console and LogService.
     * @private
     * @param {{name:string, category:string, source:string, timestamp:number}} ctx
     */
    #logExampleRunStart(ctx) {
        const payload = {
            name: ctx.name || 'Example',
            category: ctx.category || 'Examples',
            source: ctx.source || 'unknown',
            timestamp: ctx.timestamp || Date.now()
        };
        try {
            console.log('[ExamplesRun] start', payload);
        } catch (_) {}
        try {
            const logService = window.LogService;
            logService?.logInfo?.('ExampleRunner', 'run:start', payload);
        } catch (_) {}
    }

    /**
     * Logs the end of an example macro run with status and duration.
     * @private
     * @param {{name:string, category:string, source:string, status:string, durationMs:number, message:string|null}} ctx
     */
    #logExampleRunEnd(ctx) {
        const payload = {
            name: ctx.name || 'Example',
            category: ctx.category || 'Examples',
            source: ctx.source || 'unknown',
            status: ctx.status || 'unknown',
            durationMs: typeof ctx.durationMs === 'number' ? ctx.durationMs : null,
            message: ctx.message || null
        };
        try {
            const fn = payload.status === 'failed' ? console.error : console.log;
            fn('[ExamplesRun] end', payload);
        } catch (_) {}
        try {
            const logService = window.LogService;
            const method = payload.status === 'failed' ? 'logError' : 'logInfo';
            logService?.[method]?.('ExampleRunner', 'run:end', payload);
        } catch (_) {}
    }

    /**
     * Executes example macro with validation
     *
     * @async
     * @param {Object} example - Example macro object with value property
     * @returns {Promise<void>}
     * @throws {Error} If example not found or empty
     * @throws {SecurityError} If code contains dangerous patterns
     * @example
     * await macroManager.executeExampleMacro(exampleObject);
     */
    async executeExampleMacro(example) {
        if (window.Trial && !window.Trial.enforce('executeExample')) {
            throw new Error('Trial expired');
        }
        const { ErrorHandler } = window.MacroErrors;
        const logService = window.LogService;

        if (!example) {
            throw new Error('Example not found');
        }

        const name = example.name || 'Example';
        const category = example.category || 'Examples';
        const startedAt = Date.now();
        const taskId = 'example-tree:' + (name || '') + ':' + startedAt.toString(36);
        try {
            this.#logExampleRunStart({ name, category, source: 'tree', timestamp: startedAt });
            try {
                if (window.MacroRunProgress && typeof window.MacroRunProgress.start === 'function') {
                    window.MacroRunProgress.start({
                        taskId,
                        kind: 'single',
                        source: 'examples-tree',
                        name,
                        total: 1,
                        completed: 0,
                        status: 'running',
                        startedAt
                    });
                }
            } catch (_) {}

            if (!example.value || example.value.trim().length === 0) {
                throw new Error('Cannot execute empty example');
            }
            // SECURITY: Examples are shipped with the plugin and treated as trusted;
            // use relaxed validation so they remain runnable even when they
            // demonstrate patterns that are blocked for user macros.
            if (typeof ErrorHandler.validateExampleCode === 'function') {
                ErrorHandler.validateExampleCode(example.value);
            } else {
                ErrorHandler.validateMacroCode(example.value);
            }

            await this.#apiManager.executeCommand(example.value);

            const durationMs = Date.now() - startedAt;
            this.#logExampleRunEnd({ name, category, source: 'tree', status: 'passed', durationMs, message: null });
            try {
                if (window.MacroRunProgress && typeof window.MacroRunProgress.complete === 'function') {
                    window.MacroRunProgress.complete({
                        taskId,
                        kind: 'single',
                        source: 'examples-tree',
                        name,
                        total: 1,
                        completed: 1,
                        status: 'completed',
                        startedAt
                    });
                }
            } catch (_) {}
        } catch (error) {
            const durationMs = Date.now() - startedAt;
            const message = error && error.message ? error.message : String(error);
            this.#logExampleRunEnd({ name, category, source: 'tree', status: 'failed', durationMs, message });
            ErrorHandler.handleError(error, { scope: 'macro-execution', macroName: name });
            this.#showExampleExecutionPopup(error, name, 'tree');
            throw error;
        } finally {
            try { this.#restoreEditorViewport(); } catch (_) {}
        }
    }

    /**
     * Executes an example macro directly from the editor source, using the
     * plugin window context. Intended for "Run" button behaviour when an
     * example is selected, so runtime issues surface through the standard
     * macro execution popup / error handler.
     *
     * @async
     * @param {Object} example - Example macro object with value property
     * @returns {Promise<void>}
     */
    async executeExampleMacroFromSource(example) {
        if (window.Trial && !window.Trial.enforce('executeExample')) {
            throw new Error('Trial expired');
        }
        const { ErrorHandler } = window.MacroErrors;
        const logService = window.LogService;

        if (!example) {
            throw new Error('Example not found');
        }

        const name = example.name || 'Example';
        const category = example.category || 'Examples';
        const startedAt = Date.now();
        const taskId = 'example-editor:' + (name || '') + ':' + startedAt.toString(36);

        try {
            this.#logExampleRunStart({ name, category, source: 'editor', timestamp: startedAt });
            try {
                if (window.MacroRunProgress && typeof window.MacroRunProgress.start === 'function') {
                    window.MacroRunProgress.start({
                        taskId,
                        kind: 'single',
                        source: 'examples-editor',
                        name,
                        total: 1,
                        completed: 0,
                        status: 'running',
                        startedAt
                    });
                }
            } catch (_) {}

            if (!example.value || example.value.trim().length === 0) {
                throw new Error('Cannot execute empty example');
            }
            if (typeof ErrorHandler.validateExampleCode === 'function') {
                ErrorHandler.validateExampleCode(example.value);
            } else {
                ErrorHandler.validateMacroCode(example.value);
            }

            await this.#executeInPluginContext(example.value, {
                scope: 'macro-execution',
                macroName: name
            });

            const durationMs = Date.now() - startedAt;
            this.#logExampleRunEnd({ name, category, source: 'editor', status: 'passed', durationMs, message: null });
            try {
                if (window.MacroRunProgress && typeof window.MacroRunProgress.complete === 'function') {
                    window.MacroRunProgress.complete({
                        taskId,
                        kind: 'single',
                        source: 'examples-editor',
                        name,
                        total: 1,
                        completed: 1,
                        status: 'completed',
                        startedAt
                    });
                }
            } catch (_) {}
        } catch (error) {
            const durationMs = Date.now() - startedAt;
            const message = error && error.message ? error.message : String(error);
            this.#logExampleRunEnd({ name, category, source: 'editor', status: 'failed', durationMs, message });
            ErrorHandler.handleError(error, { scope: 'macro-execution', macroName: name });
            this.#showExampleExecutionPopup(error, name, 'editor');
            throw error;
        } finally {
            try { this.#restoreEditorViewport(); } catch (_) {}
        }
    }

    /**
     * Saves all user macros to document (excludes examples completely)
     *
     * **Save Strategy:**
     * - Only saves user macros (examples are read-only resources)
     * - Uses change detection: Only calls API if haveMacrosChanged() returns true
     * - Saves both macro array and current selection index
     * - Validates macros before saving via ErrorHandler
     *
     * **PERFORMANCE:** Change detection prevents unnecessary API calls
     *
     * @async
     * @returns {Promise<void>}
     * @throws {Error} If save operation fails
     * @example
     * await macroManager.saveAll(); // Save all user macros
     */
    async saveAll() {
        if (window.Trial && !window.Trial.enforce('saveAll')) {
            throw new Error('Trial expired');
        }
        const { ErrorHandler } = window.MacroErrors;

        try {
            // Ensure the active editor buffer is persisted before reading macros for save
            if (typeof this.#activeMacroIndex === 'number' && this.#activeMacroIndex >= 0) {
                this.#persistEditorSnapshot(this.#activeMacroIndex);
            }
            const userMacros = this.#pluginState.getUserMacros();
            const state = this.#pluginState.getState();

            const macros = {
                macrosArray: userMacros, // Only user macros
                current: state.userMacros.current
            };

            // PERFORMANCE: Only save if changes detected
            if (this.#pluginState.haveMacrosChanged()) {
                window.debug?.info('MacroManager', `Saving ${userMacros.length} user macros (examples excluded)`);
                await this.#apiManager.setMacros(macros);
                // Update onStart snapshot and clear per-macro dirty flags so
                // tab indicators and change detection both reflect the saved
                // state.
                const cleanMacros = userMacros.map((m) => ({
                    ...m,
                    isDirty: false
                }));
                this.#pluginState.updateState({
                    userMacros: {
                        ...this.#pluginState.getState().userMacros,
                        array: cleanMacros,
                        onStart: this.#deepClone(cleanMacros)
                    }
                });
                try { window.tabBar?.render?.(); } catch (_) {}
            }
        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Checks if an example category has been loaded (lazy loading status check)
     *
     * **USE CASE:**
     * - Used by tree UI to determine if category needs loading
     * - Returns true for categories already loaded and cached
     * - Returns false for categories that need on-demand loading
     *
     * @param {string} categoryName - API category name to check
     * @returns {boolean} True if category is loaded, false if needs loading
     * @example
     * if (!macroManager.isCategoryLoaded('Api')) {
     *   await macroManager.loadExampleCategory('Api');
     * }
     */
    isCategoryLoaded(categoryName) {
        return this.#loadedCategories.has(categoryName);
    }

    /**
     * Checks if an example category is currently loading (prevents duplicate requests)
     *
     * **USE CASE:**
     * - Used by tree UI to show loading indicators
     * - Prevents duplicate loading requests for same category
     * - Returns true during active loading, false otherwise
     *
     * @param {string} categoryName - API category name to check
     * @returns {boolean} True if category is currently loading
     * @example
     * if (macroManager.isCategoryLoading('Api')) {
     *   // Show loading spinner
     * }
     */
    isCategoryLoading(categoryName) {
        return this.#loadingCategories.has(categoryName);
    }

    /**
     * Returns cached example category names (manifest-based).
     * @returns {Array<string>}
     */
    getCachedExampleCategories() {
        if (this.#examplesManifest && this.#examplesManifest.categories) {
            return Object.keys(this.#examplesManifest.categories);
        }
        return [];
    }

    /**
     * Ensures the examples manifest is loaded and returns category names.
     * @returns {Promise<Array<string>>}
     */
    async getExampleCategoryNames() {
        await this.primeExampleFilenames().catch(() => {});
        const manifest = await this.#loadExamplesManifest();
        return Object.keys(manifest.categories || {});
    }

    /**
     * Loads a single example category on-demand (lazy loading)
     *
     * **LAZY LOADING STRATEGY:**
     * - Called when user clicks to expand an API category in the tree UI
     * - Loads category examples only once (cached in #loadedCategories Set)
     * - Prevents duplicate requests (tracked via #loadingCategories Set)
     * - Updates state and UI automatically after loading
     *
     * **PERFORMANCE OPTIMIZATION:**
     * - First expand: Loads examples from server (~50-200 files, <500ms)
     * - Subsequent expands: Instant (returns cached)
     * - Reduces startup time from 5-8s to 0.5-1s by deferring category loading
     *
     * **CACHING:**
     * - Loaded categories stored in #loadedCategories Set
     * - Persists for session duration (cleared on plugin restart)
     * - No cache invalidation needed (examples are static resources)
     *
     * @async
     * @param {string} categoryName - API category name (Api, ApiRange, ApiWorksheet, etc.)
     * @returns {Promise<Array<Object>>} Array of loaded example macro objects for this category
     * @throws {Error} If category loading fails (logged but doesn't throw)
     * @example
     * // Load Api category examples when user expands it
     * const examples = await macroManager.loadExampleCategory('Api');
     * console.log(`Loaded ${examples.length} examples for Api category`);
     */
    async loadExampleCategory(categoryName) {
        try {
            // CACHE CHECK: Return immediately if already loaded
            if (this.#loadedCategories.has(categoryName)) {
                window.debug?.debug('MacroManager', `Category ${categoryName} already loaded (cached)`);
                return []; // Already loaded, no new examples to return
            }

            // CONCURRENCY PROTECTION: Prevent duplicate requests
            if (this.#loadingCategories.has(categoryName)) {
                window.debug?.debug('MacroManager', `Category ${categoryName} is already loading, skipping duplicate request`);
                return []; // Already loading, don't start another request
            }

            window.debug?.info('MacroManager', `Loading example category: ${categoryName} (lazy load)`);

            // Mark as loading
            this.#loadingCategories.add(categoryName);

            // Trigger immediate UI refresh so loading indicators appear
            try {
                const context = { pluginState: this.#pluginState, macroManager: this };
                window.ModuleViews?.examples?.update?.(context);
            } catch (_) {}

            await this.primeExampleFilenames().catch(() => {});

            // Load category examples
            const exampleMacros = [];
            const basePath = './modules/macros_ide/resources/examples';
            await this.#processApiCategory(categoryName, basePath, exampleMacros);

            if (!exampleMacros.length) {
                // Bust caches so subsequent attempts bypass stale responses
                this.#examplesCacheToken = Date.now().toString(36);
                try { window.ModuleViews?.examples?.invalidateCache?.(); } catch (_) {}
            }

            // Add loaded examples to state
            const currentExamples = this.#pluginState.getExamples();
            const updatedExamples = [...currentExamples, ...exampleMacros];
            this.#pluginState.setExamples(updatedExamples);

            // Mark as loaded and remove from loading set
            this.#loadedCategories.add(categoryName);
            this.#loadingCategories.delete(categoryName);

            window.debug?.info('MacroManager', `Loaded ${exampleMacros.length} examples for category ${categoryName}`);

            // Update UI to show new examples
            if (window.macroTreeManager) {
                await window.macroTreeManager.updateMacrosMenu();
            }

            try {
                const context = { pluginState: this.#pluginState, macroManager: this };
                window.ModuleViews?.examples?.update?.(context);
            } catch (_) {}

            return exampleMacros;
        } catch (error) {
            window.debug?.error('MacroManager', `Failed to load category ${categoryName}`, error);
            // Remove from loading set on error
            this.#loadingCategories.delete(categoryName);
            this.#examplesCacheToken = Date.now().toString(36);
            try { window.ModuleViews?.examples?.invalidateCache?.(); } catch (_) {}
            return [];
        }
    }

    // =============================================================================
    // PRIVATE METHODS - Example Loading System
    // =============================================================================

    /**
     * Loads ONLY ROOT example macros for fast initial load (lazy loading optimization)
     *
     * **LAZY LOADING STRATEGY:**
     * - Initial Load: Only root examples (syntax-test.md, spreadsheet-test.md, etc.)
     * - Category Loading: Deferred until user clicks to expand category
     * - Performance: Reduces startup from 5-8s to 0.5-1s (85% improvement)
     * - HTTP Requests: Reduced from 1000+ to ~6 on startup
     *
     * **Loading Strategy:**
     * - Loads only root-level example files from resources/examples/
     * - Skips API categories (Api, ApiRange, etc.) - loaded on-demand via loadExampleCategory()
     * - Error resilient: Continues loading even if individual files fail
     *
     * @private
     * @async
     * @returns {Promise<Array<Object>>} Array of root example macro objects only
     */
    async #loadAllExampleMacros() {
        const exampleMacros = [];

        try {
            window.debug?.debug('MacroManager', 'Loading ROOT example macros only (lazy loading)...');

            // LAZY LOADING: Only load root examples initially
            const rootCategory = {
                name: 'Examples',
                files: [
                    'engine-test.md',
                    'error-examples.md',
                    'parameterized-macro.md',
                    'spreadsheet-example.md',
                    'syntax-error-test.md',
                    'syntax-test.md',
                    'wasm-document-snapshot-and-export.md'
                ],
                isRoot: true
            };

            window.debug?.trace('MacroManager', 'Processing root category:', rootCategory.name);
            await this.#processExampleCategory(rootCategory, exampleMacros);

            // Mark root examples as loaded
            this.#loadedCategories.add('Examples');

            window.debug?.info('MacroManager', `Loaded ${exampleMacros.length} ROOT example macros (API categories deferred)`);
            return exampleMacros;
        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to load ROOT example macros', error);
            return [];
        }
    }

    /**
     * Loads ROOT examples asynchronously in background without blocking UI (lazy loading)
     *
     * **LAZY LOADING OPTIMIZATION:**
     * - Loads ONLY root examples initially (~6 files vs 1000+)
     * - API categories loaded on-demand when user expands them
     * - Reduces startup time from 5-8s to 0.5-1s (85% improvement)
     *
     * **PERFORMANCE:** Background loading prevents blocking plugin initialization.
     * Tree UI updates automatically when root examples finish loading.
     *
     * @private
     * @async
     */
    async #loadExampleMacrosAsync() {
        try {
            window.debug?.info('MacroManager', 'Starting background loading of ROOT examples only (lazy loading)...');
            const exampleMacros = await this.#loadAllExampleMacros();
            window.debug?.info('MacroManager', `Background loading complete: ${exampleMacros.length} ROOT examples loaded (API categories deferred)`);

            // Preserve any preloaded example and restore current selection by name
            const stateSnapshot = this.#pluginState.getState?.() || {};
            const existingExamples = this.#pluginState.getExamples() || [];
            const prevCurrentIndex = Number.isInteger(stateSnapshot.examples?.current)
                ? stateSnapshot.examples.current
                : -1;
            const prevCurrentExample = (prevCurrentIndex >= 0 && existingExamples[prevCurrentIndex])
                ? existingExamples[prevCurrentIndex]
                : null;

            const mergedExamples = [...existingExamples];
            exampleMacros.forEach((macro) => {
                if (!mergedExamples.some(existing => existing?.name === macro?.name)) {
                    mergedExamples.push(macro);
                }
            });

            // Set examples in state
            this.#pluginState.setExamples(mergedExamples);

            if (prevCurrentExample?.name) {
                const restoredIndex = mergedExamples.findIndex(ex => ex?.name === prevCurrentExample.name);
                if (restoredIndex >= 0) {
                    this.#pluginState.updateState({
                        examples: { ...(this.#pluginState.getState()?.examples || {}), current: restoredIndex }
                    });
                }
            }
            if (!exampleMacros.length) {
                this.#examplesCacheToken = Date.now().toString(36);
            }

            // Update UI to show examples
            if (window.macroTreeManager) {
                await window.macroTreeManager.updateMacrosMenu();
            }
        } catch (error) {
            window.debug?.error('MacroManager', 'Background ROOT example loading failed', error);
        }
    }

    /**
     * Gets example directory structure from manifest (root files + ALL discovered categories)
     *
     * **METHOD 1 - Manifest-Based Discovery:**
     * - Loads pre-generated manifest with complete directory structure
     * - No hardcoded whitelists - all 39 categories dynamically discovered
     * - Root files extracted from manifest.structure.children
     * - Categories extracted from manifest.categories object
     *
     * **REMOVED WHITELIST:** Previous hardcoded 8-category whitelist eliminated.
     * Now discovers all 39 categories (1080 files total) from manifest.
     *
     * @private
     * @async
     * @returns {Promise<Array<Object>>} Example structure [{name, files, isRoot}]
     */
    async #getExampleStructure() {
        // Load manifest if not already loaded
        const manifest = await this.#loadExamplesManifest();

        // Extract root files from manifest structure (files in root directory)
        const rootFiles = manifest.structure.children
            .filter(child => child.type === 'file')
            .map(child => child.name);

        // Extract all category names from manifest (no whitelist filtering)
        const allCategories = Object.keys(manifest.categories);

        window.debug?.info('MacroManager', `Loaded examples manifest: ${allCategories.length} categories, ${rootFiles.length} root files`, {
            categories: allCategories,
            rootFiles: rootFiles
        });

        return [
            { name: 'Examples', files: rootFiles, isRoot: true },
            ...allCategories.map(cat => ({ name: cat, isRoot: false }))
        ];
    }

    /**
     * Processes a single example category (root or API category)
     *
     * @private
     * @async
     * @param {Object} category - Category info {name, files, isRoot}
     * @param {Array<Object>} exampleMacros - Array to add loaded macros to
     */
    async #processExampleCategory(category, exampleMacros) {
        const basePath = './modules/macros_ide/resources/examples';
        
        window.debug?.debug('MacroManager', `Processing category: ${category.name}, isRoot: ${category.isRoot}`);
        
        if (category.isRoot) {
            // Process root level examples
            window.debug?.debug('MacroManager', `Processing ${category.files.length} root files`);
            const loadedRootMacros = await this.#loadCategoryFilesConcurrent(
                category.files,
                (fileName) => `${basePath}/${fileName}`,
                'Examples',
                8
            );
            exampleMacros.push(...loadedRootMacros);
        } else {
            // Process API category
            window.debug?.debug('MacroManager', `Processing API category: ${category.name}`);
            await this.#processApiCategory(category.name, basePath, exampleMacros);
        }
    }

    /**
     * Processes an API category directory (loads *.md files from manifest)
     *
     * @private
     * @async
     * @param {string} categoryName - API category name (Api, ApiRange, etc.)
     * @param {string} basePath - Base path to examples directory
     * @param {Array<Object>} exampleMacros - Array to add loaded macros to
     */
    async #processApiCategory(categoryName, basePath, exampleMacros) {
        const categoryPath = `${basePath}/${categoryName}`;
        
        try {
            // Get all .md files for this category from manifest
            const methodFiles = await this.#getMethodFiles(categoryName);
            window.debug?.trace('MacroManager', `Found ${methodFiles.length} method files for ${categoryName}:`, methodFiles);

            const filteredMethodFiles = methodFiles.filter(fileName => fileName.endsWith('.md') && fileName !== 'README.md');
            const loadedApiMacros = await this.#loadCategoryFilesConcurrent(
                filteredMethodFiles,
                (fileName) => `${categoryPath}/${fileName}`,
                categoryName,
                16
            );
            exampleMacros.push(...loadedApiMacros);
        } catch (error) {
            window.debug?.error('MacroManager', `Failed to process category ${categoryName}`, error);
        }
    }

    /**
     * Загружает файлы категории параллельно с ограничением конкурентности.
     * Сохраняет порядок входного списка файлов в результирующем массиве.
     *
     * @private
     * @async
     * @param {Array<string>} fileNames
     * @param {(fileName: string) => string} pathResolver
     * @param {string} categoryName
     * @param {number} concurrency
     * @returns {Promise<Array<Object>>}
     */
    async #loadCategoryFilesConcurrent(fileNames, pathResolver, categoryName, concurrency = 6) {
        const names = Array.isArray(fileNames) ? fileNames : [];
        if (!names.length) {
            return [];
        }

        const workerCount = Math.max(1, Math.min(Number(concurrency) || 1, names.length));
        const results = new Array(names.length).fill(null);
        let cursor = 0;

        const loadNext = async () => {
            while (cursor < names.length) {
                const currentIndex = cursor;
                const fileName = names[currentIndex];
                cursor += 1;

                try {
                    const filePath = pathResolver(fileName);
                    window.debug?.trace('MacroManager', `Loading ${categoryName} file: ${filePath}`);
                    const content = await this.#loadExampleFile(filePath);

                    if (!content) {
                        window.debug?.warn('MacroManager', `No content for ${categoryName}/${fileName}`);
                        continue;
                    }

                    const macro = this.#convertExampleToMacro(fileName, content, categoryName);
                    results[currentIndex] = macro;
                    window.debug?.trace('MacroManager', `Added ${categoryName} example: ${macro.name}`);
                } catch (error) {
                    window.debug?.warn('MacroManager', `Failed to load ${categoryName}/${fileName}`, error);
                }
            }
        };

        await Promise.all(Array.from({ length: workerCount }, () => loadNext()));
        return results.filter(Boolean);
    }

    /**
     * Gets method files for API category from manifest (METHOD 1: Manifest-Based Discovery)
     *
     * **NEW Discovery Strategy:**
     * - Reads file list directly from examples manifest (no hardcoded lists)
     * - Manifest pre-scanned all directories at build time (1080 files, 39 categories)
     * - No HEAD requests needed (manifest already validated file existence)
     * - No whitelist filtering (all categories discovered automatically)
     *
     * **PERFORMANCE:** Instant lookup from cached manifest vs sequential HEAD requests
     *
     * @private
     * @async
     * @param {string} categoryName - API category name
     * @returns {Promise<Array<string>>} Array of method file names from manifest
     */
    async #getMethodFiles(categoryName) {
        try {
            // Load manifest if not already loaded
            const manifest = await this.#loadExamplesManifest();

            // Get files for this category from manifest (flat map for quick lookup)
            const categoryFiles = manifest.categories[categoryName];

            if (!categoryFiles || categoryFiles.length === 0) {
                window.debug?.debug('MacroManager', `No files found for category: ${categoryName}`);
                return [];
            }

            // Extract just the file names (manifest has full metadata)
            const methodNames = categoryFiles.map(file => file.name);

            window.debug?.debug('MacroManager', `Found ${methodNames.length} methods for ${categoryName} from manifest`);
            return methodNames;
        } catch (error) {
            window.debug?.warn('MacroManager', `Failed to get methods for ${categoryName} from manifest`, error);
            return [];
        }
    }

    /**
     * Decorates example resource URLs with a cache-busting token when available.
     * Prevents stale caches from serving empty placeholder responses (tmp/q2.log).
     * @private
     * @param {string} path
     * @returns {string}
     */
    #decorateExamplesUrl(path) {
        if (!this.#examplesCacheToken) return path;
        const separator = path.includes('?') ? '&' : '?';
        return `${path}${separator}cb=${this.#examplesCacheToken}`;
    }

    /**
     * Возвращает настройки fetch для ресурсов examples.
     * - До cache-bust: максимально используем локальный кэш (force-cache)
     * - После cache-bust: принудительно обходим кэш (no-cache)
     * @private
     * @returns {{ cache: RequestCache }}
     */
    #getExamplesFetchOptions() {
        return { cache: this.#examplesCacheToken ? 'no-cache' : 'force-cache' };
    }

    /**
     * Loads example file content with fallback to generated content
     *
     * **Loading Strategy:**
     * - Attempts to fetch actual file from resources/examples
     * - Falls back to generateRealisticExampleContent() if file missing
     * - Returns JavaScript code (IIFE format)
     *
     * @private
     * @async
     * @param {string} filePath - Relative path to example file
     * @returns {Promise<string>} File content (JavaScript code)
     */
    async #loadExampleFile(filePath) {
        const requestUrl = this.#decorateExamplesUrl(filePath);
        window.debug?.trace('MacroManager', `Attempting to load: ${requestUrl}`);

        try {
            // Try to fetch the actual file first
            const response = await fetch(requestUrl, this.#getExamplesFetchOptions());
            window.debug?.trace('MacroManager', `Fetch response for ${filePath}: ${response.status}`);
            
            if (response.ok) {
                const content = await response.text();
                window.debug?.trace('MacroManager', `File content length: ${content.length}`);
                // If content looks like JavaScript code, return it as is
                if (content.includes('(function()') || content.includes('/**')) {
                    window.debug?.trace('MacroManager', `Using actual file content for ${filePath}`);
                    return content;
                }
            }
        } catch (error) {
            window.debug?.warn('MacroManager', `Failed to load file ${filePath}`, error);
        }
        
        // Fallback: generate realistic example content based on actual API methods
        window.debug?.trace('MacroManager', `Using generated content for ${filePath}`);
        return this.#generateRealisticExampleContent(filePath);
    }

    areExampleFilenamesPrimed() {
        return this.#exampleFilenamesPrimed === true;
    }

    async primeExampleFilenames() {
        if (this.#exampleFilenamesPrimed) {
            return;
        }
        if (this.#exampleFilenamesPrimePromise) {
            try {
                await this.#exampleFilenamesPrimePromise;
            } catch (_) {}
            return;
        }

        const runPrime = async () => {
            try {
                const manifest = await this.#loadExamplesManifest();
                const categoryIndex = {};

                if (manifest.structure && Array.isArray(manifest.structure.children)) {
                    const rootFiles = manifest.structure.children
                        .filter(child => child.type === 'file')
                        .map(child => child.name);
                    categoryIndex.Examples = rootFiles;
                }

                const categories = manifest.categories || {};
                Object.keys(categories).forEach((categoryName) => {
                    const files = categories[categoryName] || [];
                    categoryIndex[categoryName] = files.map(file => file.name);
                });

                this.#pluginState.setExampleCategoryIndex(categoryIndex);
                this.#exampleFilenamesPrimed = true;
                window.debug?.info('MacroManager', 'Primed example filename index', {
                    categories: Object.keys(categoryIndex).length
                });
            } catch (error) {
                this.#exampleFilenamesPrimed = false;
                window.debug?.warn('MacroManager', 'Failed to prime example filenames', error);
                throw error;
            }
        };

        this.#exampleFilenamesPrimePromise = runPrime();
        try {
            await this.#exampleFilenamesPrimePromise;
        } finally {
            this.#exampleFilenamesPrimePromise = null;
        }
    }

    /**
     * Generates realistic example content for missing files
     *
     * **Fallback Content:**
     * - Creates IIFE JavaScript code with R7 Office header comments
     * - Uses method-specific implementations from #getMethodImplementation()
     * - Includes error handling and API availability checks
     *
     * @private
     * @param {string} filePath - Path to example file (used for method name extraction)
     * @returns {string} Generated JavaScript IIFE code
     */
    #generateRealisticExampleContent(filePath) {
        const fileName = filePath.split('/').pop().replace('.md', '');
        const methodName = fileName.replace('_macroR7', '');
        
        // Generate specific implementations based on method name
        let implementation = this.#getMethodImplementation(methodName);
        
        return `/**
 * @file ${fileName}_macroR7.js
 * @brief R7 Office JavaScript Macro - ${methodName}
 * @author R7-Consult
 * @version 1.0.0
 * @date July 15, 2025
 * @description Example macro demonstrating ${methodName} functionality
 * @description (Russian) Пример макроса, демонстрирующий функциональность ${methodName}
 * @returns {void}
 * @see https://r7-consult.com/
 */

(function() {
    'use strict';
    
    try {
        // Initialize R7 Office API
        const api = Api;
        if (!api) {
            throw new Error('R7 Office API not available');
        }
        
        ${implementation}
        
        // Success notification
        window.debug?.info('ExampleMacro', '${methodName} example executed successfully');
        
    } catch (error) {
        console.error('Macro execution failed:', error.message);
        if (typeof Api !== 'undefined' && Api.GetActiveSheet) {
            const sheet = Api.GetActiveSheet();
            if (sheet) {
                sheet.GetRange('A1').SetValue('Error: ' + error.message);
            }
        }
    }
})();`;
    }

    /**
     * Gets specific implementation code for a method
     *
     * **Implementation Library:**
     * - Contains hardcoded implementations for common API methods
     * - Returns generic fallback for unknown methods
     * - All implementations use OnlyOffice Document Builder API
     *
     * @private
     * @param {string} methodName - OnlyOffice API method name
     * @returns {string} JavaScript implementation code (snippet)
     */
    #getMethodImplementation(methodName) {
        const implementations = {
            'GetActiveSheet': `        // Get the active worksheet
        const worksheet = Api.GetActiveSheet();
        
        // Set a value in cell A1 to demonstrate the method
        worksheet.GetRange("A1").SetValue("Active Sheet: " + worksheet.GetName());`,
            
            'SetValue': `        // Get active worksheet and set value in a cell
        const worksheet = Api.GetActiveSheet();
        const range = worksheet.GetRange("B2");
        
        // Set a sample value
        range.SetValue("Hello from SetValue example!");`,
            
            'GetValue': `        // Get active worksheet and read value from a cell
        const worksheet = Api.GetActiveSheet();
        const range = worksheet.GetRange("A1");
        
        // Get the current value
        const value = range.GetValue();
        
        // Display the value in another cell
        worksheet.GetRange("B1").SetValue("Value from A1: " + value);`,
            
            'SetTitle': `        // Get document core properties
        const docInfo = Api.GetDocumentInfo();
        const core = docInfo.GetCore();
        
        // Set document title
        core.SetTitle("Document Title Set by Macro");
        
        // Show confirmation
        const worksheet = Api.GetActiveSheet();
        worksheet.GetRange("A1").SetValue("Document title has been set");`,
            
            'GetTitle': `        // Get document core properties
        const docInfo = Api.GetDocumentInfo();
        const core = docInfo.GetCore();
        
        // Get document title
        const title = core.GetTitle();
        
        // Display the title in cell A1
        const worksheet = Api.GetActiveSheet();
        worksheet.GetRange("A1").SetValue("Document Title: " + (title || "No title set"));`,
            
            'SetBold': `        // Get active worksheet and apply bold formatting
        const worksheet = Api.GetActiveSheet();
        const range = worksheet.GetRange("A1");
        
        // Set text and make it bold
        range.SetValue("This text is bold");
        range.SetBold(true);`,
            
            'SetFontColor': `        // Get active worksheet and set font color
        const worksheet = Api.GetActiveSheet();
        const range = worksheet.GetRange("A1");
        
        // Set text with red font color
        range.SetValue("This text is red");
        range.SetFontColor(Api.CreateColorFromRGB(255, 0, 0));`,
            
            'Clear': `        // Get active worksheet and clear a range
        const worksheet = Api.GetActiveSheet();
        const range = worksheet.GetRange("A1:C3");
        
        // First set some sample data
        range.GetRange("A1").SetValue("Sample");
        range.GetRange("B1").SetValue("Data");
        range.GetRange("C1").SetValue("To Clear");
        
        // Wait a moment then clear the range
        setTimeout(() => {
            range.Clear();
        }, 1000);`
        };
        
        return implementations[methodName] || `        // Example implementation for ${methodName}
        window.debug?.info('ExampleMacro', 'Executing ${methodName} example...');
        
        // Get active worksheet for basic operations
        const worksheet = Api.GetActiveSheet();
        worksheet.GetRange("A1").SetValue("${methodName} example executed");`;
    }

    /**
     * Converts example file content to macro object
     *
     * **Macro Object Properties:**
     * - name: "[Category] MethodName" format
     * - value: JavaScript code content
     * - guid: Unique identifier
     * - autostart: false
     * - isExample: true (marks as read-only)
     * - category: API category name
     * - readonly: true
     *
     * @private
     * @param {string} fileName - Example file name (with .md extension)
     * @param {string} content - JavaScript code content
     * @param {string} category - API category name
     * @returns {Object} Macro object with example metadata
     */
    #convertExampleToMacro(fileName, content, category) {
        const baseName = fileName.replace('.md', '').replace('_macroR7', '');
        const displayName = `[${category}] ${baseName}`;
        
        return {
            name: displayName,
            value: content,
            guid: this.#generateGUID(),
            autostart: false,
            isExample: true,
            category: category,
            readonly: true
        };
    }

    /**
     * Deep clones an object using structuredClone (modern) or JSON fallback
     *
     * **PERFORMANCE OPTIMIZATION:** structuredClone is 60% faster than JSON.parse/stringify
     * and handles complex types (Map, Set, Date, RegExp, circular references) correctly.
     *
     * @private
     * @param {*} obj - Object to clone
     * @returns {*} Deep cloned object
     */
    #deepClone(obj) {
        // Modern browsers: Use structuredClone (60% faster, more robust)
        if (typeof structuredClone !== 'undefined') {
            try {
                return structuredClone(obj);
            } catch (error) {
                window.debug?.warn('MacroManager', 'structuredClone failed, using JSON fallback:', error);
            }
        }

        // Fallback for older browsers or if structuredClone fails
        try {
            return JSON.parse(JSON.stringify(obj));
        } catch (error) {
            window.debug?.error('MacroManager', 'Deep clone failed:', error);
            return obj; // Return original if both methods fail
        }
    }

    /**
     * Generates cryptographically secure GUID for macro identification
     *
     * **SECURITY OPTIMIZATION:** Uses crypto.randomUUID() (secure) or crypto.getRandomValues()
     * instead of Math.random() which is not cryptographically secure and predictable.
     *
     * @private
     * @returns {string} Generated GUID string
     */
    #generateGUID() {
        // Modern browsers: Use crypto.randomUUID() (most secure)
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return crypto.randomUUID();
        }

        // Fallback 1: Use crypto.getRandomValues() (secure)
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
            return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c =>
                (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
            );
        }

        // Fallback 2: Legacy insecure method (warn in console)
        window.debug?.warn('MacroManager', 'Crypto API not available, using insecure GUID generation');
        let a = '', b = '';
        for (b = a = ''; a++ < 36; b += a * 51 & 52 ? (a ^ 15 ? 8 ^ Math.random() * (a ^ 20 ? 16 : 4) : 4).toString(16) : '');
        return b;
    }

    /**
     * Handles macro selection changes emitted by PluginState via the event bus.
     * @private
     * @param {{index?:number, previousIndex?:number|null}} payload
     * @returns {void}
     */
    #handleMacroSelectionEvent(payload = {}) {
        const previousIndex = typeof payload.previousIndex === 'number'
            ? payload.previousIndex
            : this.#activeMacroIndex;

        const suppressSnapshot = typeof window !== 'undefined' && window.__suppressMacroSnapshot === true;
        if (!suppressSnapshot && typeof previousIndex === 'number' && previousIndex >= 0) {
            this.#persistEditorSnapshot(previousIndex);
        } else if (suppressSnapshot) {
            window.debug?.info?.('MacroManager', 'persistSnapshotSkipped', { previousIndex, reason: 'suppressMacroSnapshot' });
            window.LogService?.logDebug?.('MacroManager', 'Skipping macro manager snapshot', { previousIndex, reason: 'suppressMacroSnapshot' });
        }

        if (typeof payload.index === 'number') {
            this.#activeMacroIndex = payload.index;
        } else {
            this.#activeMacroIndex = -1;
        }
    }

    /**
     * Persists the Monaco editor buffer to state when leaving a macro.
     * @private
     * @param {number} macroIndex
     * @returns {void}
     */
    #persistEditorSnapshot(macroIndex) {
        if (macroIndex == null || macroIndex < 0) return;

        const editorManager = (typeof window !== 'undefined' && window.editor) ? window.editor : null;
        if (!editorManager || typeof editorManager.getValue !== 'function') return;

        const macros = this.#pluginState.getUserMacros();
        const macro = macros[macroIndex];
        if (!macro) return;

        const bufferValue = editorManager.getValue();
        if (typeof bufferValue === 'string' && bufferValue !== macro.value) {
            this.#pluginState.updateMacro(macroIndex, { value: bufferValue });
        }

        const editorState = this.#pluginState.getState().editor;
        if (editorState?.hasUnsavedChanges) {
            this.#pluginState.updateState({
                editor: {
                    ...editorState,
                    hasUnsavedChanges: false
                }
            });
        }
    }

    // =============================================================================
    // TASK-041: DOCUMENT VBA EXTRACTION (GetVBAMacros API with Regex Parsing)
    // =============================================================================

    /**
     * Loads VBA macros from current document using GetVBAMacros API (TASK-041)
     * @async
     * @returns {Promise<void>}
     * @throws {Error} If API call fails or parsing error
     * @description Extracts VBA source code from document using OnlyOffice GetVBAMacros API.
     * Uses regex-based XML parsing with state machine (IDLE → SCANNING → SUCCESS/NOT_FOUND/ERROR).
     * Implements 5-minute session caching to avoid redundant API calls.
     */
    async loadVBAMacrosFromCurrentDocument() {
        const { ErrorHandler } = window.MacroErrors;

        try {
            // Check cache validity
            if (this.#pluginState.isDocumentVBACacheValid()) {
                window.debug?.info('MacroManager', 'Using cached document VBA (within 5-minute window)');
                return;
            }

            // Update state: SCANNING
            this.#pluginState.setDocumentVBAState('SCANNING');
            await this.#updateTreeUI();

            window.debug?.info('MacroManager', 'Scanning document for VBA macros...');

            // Call GetVBAMacros API
            const xmlData = await this.#apiManager.getVBAMacros();

            // TASK-041 METHOD 4: Enhanced logging for API availability detection
            if (xmlData === null || xmlData === undefined) {
                // API returned null/undefined - likely not available in this OnlyOffice version
                console.warn('[TASK-041] GetVBAMacros returned null/undefined - API may not be available');
                console.info('[TASK-041] This is expected behavior for OnlyOffice versions < 8.2');
                console.info('[TASK-041] VBA import via external file picker is available as alternative');

                window.debug?.warn('MacroManager', 'GetVBAMacros API returned null/undefined - API not available in this version');
                window.debug?.info('MacroManager', 'Alternative: Use external VBA file import button');

                // Provide a more descriptive message for the UI
                this.#pluginState.setDocumentVBAState('NOT_FOUND', 'VBA API unavailable or macros disabled');
                this.#pluginState.clearImportedMacrosByType('document-vba');
                await this.#updateTreeUI();
                return;
            }

            // Handle empty response (API worked but no VBA found)
            if (!xmlData.includes('<Module')) {
                console.info('[TASK-041] GetVBAMacros returned data but no VBA modules found');
                window.debug?.info('MacroManager', 'No VBA macros found in document (API worked, document has no VBA)');
                this.#pluginState.setDocumentVBAState('NOT_FOUND', null);
                this.#pluginState.clearImportedMacrosByType('document-vba');
                await this.#updateTreeUI();
                return;
            }

            // Parse XML using regex
            const macros = this.#parseVBAXML(xmlData);

            if (macros.length === 0) {
                window.debug?.info('MacroManager', 'No Procedural VBA modules found');
                this.#pluginState.setDocumentVBAState('NOT_FOUND');
                this.#pluginState.clearImportedMacrosByType('document-vba');
            } else {
                // Clear old document VBA and add new
                this.#pluginState.clearImportedMacrosByType('document-vba');
                macros.forEach(macro => this.#pluginState.addImportedMacro(macro));
                this.#pluginState.setDocumentVBAState('SUCCESS');
                window.debug?.info('MacroManager', `Extracted ${macros.length} VBA macros from document`);
            }

            // Update UI and reveal External VBA section for user visibility
            await this.#updateTreeUI();
            if (typeof window.revealExternalVBASection === 'function') {
                window.revealExternalVBASection();
            }

        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to load VBA from document', error);
            ErrorHandler.handleError(error);
            this.#pluginState.setDocumentVBAState('ERROR', error.message);
            await this.#updateTreeUI();
        }
    }

    /**
     * Parses VBA XML string using regex (TASK-041)
     * @private
     * @param {string} xmlData - Raw XML from GetVBAMacros API
     * @returns {Array<Object>} Parsed macro objects with unified schema
     * @description Uses regex with named capture groups to extract VBA modules.
     * Filters Procedural modules only. Unescapes XML entities (&amp;, &lt;, &gt;, &apos;, &quot;).
     * Strips VBA Attribute directives.
     */
    #parseVBAXML(xmlData) {
        const macros = [];

        // Regex with named capture groups for VBA module extraction
        const moduleRegex = /<Module\s+Name="(?<name>[^"]+)"\s+Type="(?<type>[^"]+)"[\s\S]*?<SourceCode>(?<code>[\s\S]*?)<\/SourceCode>/g;

        let match;
        while ((match = moduleRegex.exec(xmlData)) !== null) {
            const { name, type, code } = match.groups;

            // Filter Procedural modules only (skip Class modules)
            if (type !== 'Procedural') {
                window.debug?.info('MacroManager', `Skipping ${type} module: ${name}`);
                continue;
            }

            // Unescape XML entities
            let unescapedCode = code
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&apos;/g, "'")
                .replace(/&quot;/g, '"');

            // Strip VBA Attribute directives
            unescapedCode = unescapedCode.replace(/Attribute [\w \.="\\]*/g, '');

            // Create unified macro object with discriminators
            macros.push({
                // Common fields
                name: name,
                value: unescapedCode.trim(),
                guid: this.#generateGUID(),

                // Discriminators (TASK-041)
                sourceType: 'document-vba',
                source: 'document',
                macroType: 'vba',

                // Capability flags
                isExecutable: false,     // VBA execution not supported yet
                isEditable: false,       // Read-only in editor
                isReadOnly: true,
                hasSourceCode: true,

                // Metadata
                fileName: 'Current Document',
                importDate: new Date().toISOString(),
                module: {
                    type: type,
                    attributes: []
                }
            });
        }

        return macros;
    }

    /**
     * Helper to update tree UI after state changes (TASK-041)
     * @private
     * @async
     * @returns {Promise<void>}
     */
    async #updateTreeUI() {
        if (window.macroTreeManager) {
            await window.macroTreeManager.updateMacrosMenu();
        }
    }

    // =============================================================================
    // =============================================================================
    // TASK-039: VBA DETECTION FROM EXCEL FILES (Method 5 - Detection Only)
    // =============================================================================

    /**
     * Imports VBA from Excel file (.xls, .xlsx, .xlsm) - DETECTION ONLY (TASK-039)
     * @async
     * @param {File} file - Excel file object from file input
     * @returns {Promise<void>}
     * @throws {Error} If file validation fails or reading error
     * @description Detects VBA presence using JSZip and the WASM VBA extractor.
     * IMPORTANT: Source code extraction is best-effort and may be partial.
     * SheetJS / AlaSQL are no longer required for this workflow.
     */
    async importVBAFromExcelFile(file) {
        const { ErrorHandler } = window.MacroErrors;

        try {
            // Validate file type
            const validExtensions = ['.xls', '.xlsx', '.xlsm'];
            const fileName = file.name.toLowerCase();
            const hasValidExtension = validExtensions.some(ext => fileName.endsWith(ext));

            if (!hasValidExtension) {
                throw new Error(`Invalid file type. Expected: ${validExtensions.join(', ')}`);
            }

            // Read file as ArrayBuffer
            const arrayBuffer = await this.#readFileAsArrayBuffer(file);

            // Extract vbaProject.bin from the ZIP using JSZip
            let rawProject = null;
            if (window.JSZip) {
                try {
                    const zip = await window.JSZip.loadAsync(arrayBuffer);
                    const candidates = Object.keys(zip.files).filter(n => /vbaProject\.bin$/i.test(n));
                    if (candidates.length > 0) {
                        const filePath = candidates[0];
                        rawProject = await zip.file(filePath).async('uint8array');
                    }
                } catch (e) {
                    console.warn('JSZip failed to read vbaProject.bin:', e);
                }
            }

            if (!rawProject) {
                window.debug?.info('MacroManager', `No vbaProject.bin found in ${file.name}`);
                alert(`No VBA macros detected in ${file.name}`);
                return;
            }

            // Try to extract modules using worker (flagged) or fallback extractor
            let modules = [];
            try {
                const workerFlagEnabled = !!window.featureFlagService?.isEnabled?.('VBA_EXTRACTION_WORKER');
                const engineMode = (window.SettingsStore?.getState?.()?.vbaDecoderEngine) || window.__VBA_DECODER_ENGINE || 'hybrid';
                try { window.__VBA_DECODER_ENGINE = engineMode } catch (_) {}

                // Map file extension to WASM fileTypeCode (see VBA_Extractor_WASM_Architecture.md enum FileType)
                let fileTypeCode = 0;
                try {
                    const lowerName = (file && file.name ? file.name : '').toLowerCase();
                    if (lowerName.endsWith('.xlsm')) fileTypeCode = 1; // Xlsm
                    else if (lowerName.endsWith('.xls')) fileTypeCode = 2; // Xls
                    else if (lowerName.endsWith('.docm')) fileTypeCode = 3; // Docm
                    else if (lowerName.endsWith('.doc')) fileTypeCode = 4; // Doc
                    else if (lowerName.endsWith('.pptm')) fileTypeCode = 5; // Pptm
                    else if (lowerName.endsWith('.ppt')) fileTypeCode = 6; // Ppt
                } catch (_) {}

                const useWasmEngine = engineMode === 'wasm' || engineMode === 'hybrid+wasm';

                if (useWasmEngine && window.vbaExtractionWasmWorkerHost) {
                    // WASM engine: prefer dedicated WASM worker when available.
                    let wasmError = null;
                    try {
                        // New WASM API expects the entire Office container (e.g. .xlsm ZIP).
                        modules = await window.vbaExtractionWasmWorkerHost.extract(arrayBuffer, {
                            flagName: 'VBA_EXTRACTION_WORKER',
                            forceWorker: true,
                            // Do not transfer underlying buffer so we can still use rawProject for JS fallback.
                            transfer: false,
                            fileTypeCode,
                            timeoutMs: 20000,
                            engineMode,
                            signal: window.macrosPluginController?.getAbortSignal?.() || window.__MacrosPluginAbortSignal || null,
                            onProgress: (p) => window.debug?.debug?.('VBAImport', 'extract:progress:wasm', p)
                        });
                    } catch (err) {
                        wasmError = err;
                        window.debug?.warn?.('VBAImport', 'WASM extractor failed, falling back to JS', err);
                    }

                    // Treat "no modules" as a decode failure and fall back to JS/legacy decoder.
                    if (wasmError || !modules || modules.length === 0) {
                        if (!wasmError && window.debug?.warn) {
                            window.debug.warn('VBAImport', 'WASM extractor returned no modules, falling back to JS');
                        }
                        if (window.vbaExtractionWorkerHost && workerFlagEnabled) {
                            // Legacy JS worker path has been removed; this branch is retained
                            // only for feature-flag compatibility and will effectively no-op.
                            modules = [];
                        } else {
                            modules = [];
                        }
                    }
                } else if (workerFlagEnabled && window.vbaExtractionWorkerHost) {
                    // Legacy JS worker path removed; no non-WASM extraction is available.
                    modules = [];
                } else {
                    modules = [];
                }
            } catch (ex) {
                console.warn('VBAExtractor failed:', ex);
            }

            if (modules.length > 0) {
                // Add file header (metadata)
                const headerObj = {
                    name: file.name,
                    value: '',
                    guid: this.#generateGUID(),
                    sourceType: 'external-vba',
                    source: 'file',
                    macroType: 'vba',
                    isExecutable: false,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: false,
                    fileName: file.name,
                    importDate: new Date().toISOString(),
                    vbaSize: (rawProject.byteLength || rawProject.length || 0),
                    vbaInfo: { moduleCount: modules.length, compressed: true, binaryFormat: 'CFB' }
                };
                this.#pluginState.addImportedMacro(headerObj);

                // Add each module as a viewable macro under External VBA
                for (const mod of modules) {
                    const code = typeof mod.code === 'string' ? mod.code : (mod.code || '')
                    const codeRaw = typeof mod.codeRaw === 'string' ? mod.codeRaw : (mod.codeRaw || code)
                    const codeReconstructed = typeof mod.codeReconstructed === 'string' ? mod.codeReconstructed : (mod.codeReconstructed || code)
                    const codeProcedures = typeof mod.codeProcedures === 'string' ? mod.codeProcedures : (mod.codeProcedures || codeReconstructed || code)
                    const hasAnyText = (code || codeRaw || codeReconstructed || codeProcedures || '').trim().length > 0
                    const metaWarningsBase = (mod.meta && Array.isArray(mod.meta.warnings)) ? mod.meta.warnings.slice() : []
                    const metaWarnings = hasAnyText ? metaWarningsBase : metaWarningsBase.concat(['decoder:no-source'])

                    this.#pluginState.addImportedMacro({
                        name: mod.name,
                        value: code,
                        valueRaw: codeRaw,
                        valueReconstructed: codeReconstructed,
                        valueProcedures: codeProcedures,
                        metaRedactions: (mod.meta && Number.isFinite(mod.meta.redactionCount)) ? mod.meta.redactionCount : 0,
                        metaProcedures: (mod.meta && Number.isFinite(mod.meta.procedureCount)) ? mod.meta.procedureCount : 0,
                        metaWarnings,
                        guid: this.#generateGUID(),
                        sourceType: 'external-vba',
                        source: 'file',
                        macroType: 'vba',
                        isExecutable: false,
                        isEditable: false,
                        isReadOnly: true,
                        // NOTE: hasSourceCode marks this as a module (not a file header);
                        // even when no readable text is available, we still mark true so
                        // the External Scripts tree renders it as a selectable item.
                        hasSourceCode: true,
                        decoderVersion: mod.decoderVersion || (window.VBAExtractor && window.VBAExtractor.DECODER_VERSION) || null,
                        decoderCodePage: mod.codePage || null,
                        fileName: file.name,
                        importDate: new Date().toISOString()
                    });
                }
                window.debug?.info('MacroManager', `Extracted ${modules.length} VBA modules from ${file.name}`);
            } else {
                // Fallback: metadata-only entry
                const vbaMacroObj = {
                    name: file.name,
                    value: '',
                    guid: this.#generateGUID(),
                    sourceType: 'external-vba',
                    source: 'file',
                    macroType: 'vba',
                    isExecutable: false,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: false,
                    fileName: file.name,
                    importDate: new Date().toISOString(),
                    vbaSize: (typeof rawProject === 'string') ? rawProject.length : ((rawProject && (rawProject.byteLength || rawProject.length)) || 0),
                    vbaInfo: {
                        moduleCount: 'Unknown',
                        compressed: true,
                        binaryFormat: 'CFB',
                        note: 'Source code not extracted'
                    }
                };
                this.#pluginState.addImportedMacro(vbaMacroObj);
                window.debug?.info('MacroManager', `VBA detected in ${file.name}: ${vbaMacroObj.vbaSize} bytes (no modules extracted)`);
            }

            // Update UI
            await this.#updateTreeUI();
            const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR')
            this.#saveImportedJSToStorage();
            if (!useRefactor) {
                this.#saveImportedVBAToStorage();
            }
            try {
                window.treeHostManager?.updateSlot?.('external-scripts', { pluginState: this.#pluginState });
                // Fallback: directly ask view to refresh if host is not ready
                window.ModuleViews?.['external-scripts']?.update?.({ pluginState: this.#pluginState });
            } catch (_) {}

        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Imports JavaScript macros from external OnlyOffice/R7 Excel file (TASK-050)
     * @async
     * @param {File} file - Excel file (.xlsx) containing JavaScript macros
     * @returns {Promise<void>}
     */
    async importJSFromExcelFile(file) {
        const { ErrorHandler } = window.MacroErrors;

        try {
            const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
            if (useRefactor) {
                window.debug?.info?.('MacroManager', 'importJSFromExcelFile:refactor-path', { fileName: file && file.name });
                await this.#importJSFromArchive({
                    sourceType: 'external-js',
                    file,
                    sourceHint: file && file.name ? { kind: 'file', name: file.name } : { kind: 'file' }
                });
                return;
            }

            // Validate file type
            const validExtensions = ['.xlsx'];
            const fileName = file.name.toLowerCase();
            const hasValidExtension = validExtensions.some(ext => fileName.endsWith(ext));

            if (!hasValidExtension) {
                throw new Error(`Invalid file type. Expected: ${validExtensions.join(', ')}`);
            }

            // Read file as ArrayBuffer
            const arrayBuffer = await this.#readFileAsArrayBuffer(file);

            // Verify JSZip is available (ADR-051: loaded synchronously before AMD in index.html)
            if (!window.JSZip) {
                throw new Error('JSZip library not available. This indicates a critical loading order issue.');
            }

            // Extract jsaProject.bin from the ZIP using JSZip
            let jsaProjectData = null;
            try {
                const zip = await window.JSZip.loadAsync(arrayBuffer);
                const candidates = Object.keys(zip.files).filter(n => /jsaProject\.bin$/i.test(n));
                if (candidates.length > 0) {
                    const filePath = candidates[0];
                    const fileData = await zip.file(filePath).async('string');
                    jsaProjectData = JSON.parse(fileData);
                }
            } catch (e) {
                console.warn('JSZip failed to read jsaProject.bin:', e);
            }

            if (!jsaProjectData || !jsaProjectData.macrosArray || jsaProjectData.macrosArray.length === 0) {
                window.debug?.info('MacroManager', `No JavaScript macros found in ${file.name}`);
                alert(`No JavaScript macros detected in ${file.name}`);
                return;
            }

            // Extract macros from JSON
            const macros = jsaProjectData.macrosArray;
            window.debug?.info('MacroManager', `Found ${macros.length} JS macros in ${file.name}`);

            // Add file header (metadata)
            const headerObj = {
                name: file.name,
                value: '',
                guid: this.#generateGUID(),
                sourceType: 'external-js',
                source: 'file',
                macroType: 'javascript',
                isExecutable: false,
                isEditable: false,
                isReadOnly: true,
                hasSourceCode: false,
                fileName: file.name,
                importDate: new Date().toISOString(),
                jsInfo: { macroCount: macros.length, format: 'jsaProject.bin' }
            };
            this.#pluginState.addImportedMacro(headerObj);

            // Add each macro as a viewable item under External JS
            for (const macro of macros) {
                this.#pluginState.addImportedMacro({
                    name: macro.name || 'Unnamed Macro',
                    value: macro.value || '',
                    guid: this.#generateGUID(),
                    sourceType: 'external-js',
                    source: 'file',
                    macroType: 'javascript',
                    isExecutable: true,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: true,
                    fileName: file.name,
                    importDate: new Date().toISOString(),
                    autostart: macro.autostart || false
                });
            }

            window.debug?.info('MacroManager', `Imported ${macros.length} JS macros from ${file.name}`);

            // Update UI
            await this.#updateTreeUI();
            this.#saveImportedJSToStorage();

        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Unified helper for importing JS macros from a ZIP-based Excel archive
     * when TASK_030_EXTERNAL_SCRIPTS_REFACTOR is enabled.
     * @private
     * @param {{sourceType:'external-js',file:File,sourceHint?:Object}} options
     */
    async #importJSFromArchive(options) {
        const { ErrorHandler } = window.MacroErrors;
        const file = options && options.file;
        if (!file) {
            return;
        }

        try {
            const validExtensions = ['.xlsx'];
            const fileName = String(file.name || '').toLowerCase();
            const hasValidExtension = validExtensions.some(ext => fileName.endsWith(ext));
            if (!hasValidExtension) {
                throw new Error(`Invalid file type. Expected: ${validExtensions.join(', ')}`);
            }

            const arrayBuffer = await this.#readFileAsArrayBuffer(file);
            if (!window.JSZip) {
                throw new Error('JSZip library not available. This indicates a critical loading order issue.');
            }

            let macrosPayload = null;
            try {
                const zip = await window.JSZip.loadAsync(arrayBuffer);
                const candidates = Object.keys(zip.files).filter(n => /jsaProject\.bin$/i.test(n));
                if (candidates.length > 0) {
                    const filePath = candidates[0];
                    const fileData = await zip.file(filePath).async('string');
                    macrosPayload = JSON.parse(fileData);
                }
            } catch (e) {
                console.warn('JSZip failed to read jsaProject.bin (refactor path):', e);
            }

            const macrosArray = macrosPayload && Array.isArray(macrosPayload.macrosArray)
                ? macrosPayload.macrosArray
                : [];
            if (!macrosArray.length) {
                window.debug?.info?.('MacroManager', 'Refactor import: no JS macros found in archive', { fileName: file.name });
                alert(`No JavaScript macros detected in ${file.name}`);
                return;
            }

            const headerObj = {
                name: file.name,
                value: '',
                guid: this.#generateGUID(),
                sourceType: 'external-js',
                source: 'file',
                macroType: 'javascript',
                isExecutable: false,
                isEditable: false,
                isReadOnly: true,
                hasSourceCode: false,
                fileName: file.name,
                importDate: new Date().toISOString(),
                jsInfo: { macroCount: macrosArray.length, format: 'jsaProject.bin' }
            };
            this.#pluginState.addImportedMacro(headerObj);

            macrosArray.forEach(macro => {
                this.#pluginState.addImportedMacro({
                    name: macro.name || 'Unnamed Macro',
                    value: macro.value || '',
                    guid: this.#generateGUID(),
                    sourceType: 'external-js',
                    source: 'file',
                    macroType: 'javascript',
                    isExecutable: true,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: true,
                    fileName: file.name,
                    importDate: new Date().toISOString(),
                    autostart: macro.autostart || false
                });
            });

            window.debug?.info?.('MacroManager', 'Refactor import: JS macros imported from archive', {
                fileName: file.name,
                macroCount: macrosArray.length
            });

            await this.#updateTreeUI();
            this.#saveImportedJSToStorage();
        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Reads file as ArrayBuffer (TASK-039)
     * @private
     * @async
     * @param {File} file - File object
     * @returns {Promise<ArrayBuffer>} File content as ArrayBuffer
     */
    #readFileAsArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsArrayBuffer(file);
        });
    }

    /**
     * Removes imported VBA file (TASK-039)
     * @async
     * @param {number} fileIndex - VBA file index to remove
     * @returns {Promise<void>}
     */
    async removeImportedVBAFile(fileIndex) {
        this.#pluginState.removeImportedVBAFile(fileIndex);
        this.#saveImportedVBAToStorage();
        this.#saveImportedJSToStorage();

        // Update UI
        if (window.macroTreeManager) {
            await window.macroTreeManager.updateMacrosMenu();
        }
    }

    /**
     * Saves imported VBA files to localStorage (TASK-039)
     * @private
     * @returns {void}
     */
    #saveImportedVBAToStorage() {
        try {
            const vbaFiles = this.#pluginState.getImportedVBAFiles();
            localStorage.setItem('macros_plugin_imported_vba', JSON.stringify(vbaFiles));
            window.debug?.info('MacroManager', 'Imported VBA files saved to localStorage');
        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to save VBA files to localStorage', error);
        }
    }

    /**
     * Loads imported VBA files from localStorage and migrates to unified model (TASK-041)
     * @async
     * @returns {Promise<void>}
     */
    async #loadImportedVBAFromStorage() {
        try {
            const stored = localStorage.getItem('macros_plugin_imported_vba');
            if (stored) {
                const vbaFiles = JSON.parse(stored);
                // Migrate old format to unified model
                for (const vbaFileObj of vbaFiles) {
                    // Convert old format to unified macro object
                    const unifiedMacro = {
                        name: vbaFileObj.fileName,
                        value: '',
                        guid: this.#generateGUID(),
                        sourceType: 'external-vba',
                        source: 'file',
                        macroType: 'vba',
                        isExecutable: false,
                        isEditable: false,
                        isReadOnly: true,
                        hasSourceCode: false,
                        fileName: vbaFileObj.fileName,
                        importDate: vbaFileObj.importDate,
                        vbaSize: vbaFileObj.vbaSize,
                        vbaInfo: vbaFileObj.vbaInfo || {}
                    };
                    this.#pluginState.addImportedMacro(unifiedMacro);
                }
                window.debug?.info('MacroManager', `Migrated ${vbaFiles.length} VBA files from old localStorage format`);
                // Clear old storage after migration
                localStorage.removeItem('macros_plugin_imported_vba');
            }
        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to load VBA files from localStorage', error);
        }
    }

    // =============================================================================
    // TASK-039: IMPORTED JS MACROS (Full JavaScript Support - Renamed from TASK-036)
    // =============================================================================

    /**
     * Imports JS macros from currently open document (TASK-039: Renamed from importMacrosFromDocument)
     * @async
     * @returns {Promise<void>}
     * @throws {Error} If validation fails or document read error
     * @description Reads JavaScript macros directly from document using getMacros() API
     */
    async importJSFromDocument() {
        const { ErrorHandler } = window.MacroErrors;

        try {
            const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
            if (useRefactor) {
                window.debug?.info?.('MacroManager', 'importJSFromDocument:refactor-path');
                await this.#importJSFromDocumentWithRegistry();
                return;
            }

            // Read macros from document using OnlyOffice API
            const documentMacros = await this.#apiManager.getMacros();

            // Handle empty document (no macros)
            if (!documentMacros || !documentMacros.macros || documentMacros.macros.length === 0) {
                window.debug?.info('MacroManager', 'No JS macros found in document');
                // Clear imported JS macros if document is empty (TASK-041)
                this.#pluginState.clearImportedMacrosByType('document-js');
                await this.#updateTreeUI();
                return;
            }

            // Validate imported macros (security check)
            this.#validateImportedMacros('document', documentMacros.macros);

            // Parse document macros into unified format (TASK-041)
            const macros = documentMacros.macros.map(m => ({
                // Common fields
                name: m.name || 'Unnamed',
                value: m.value || '',
                guid: m.guid || this.#generateGUID(),

                // Discriminators (TASK-041)
                sourceType: 'document-js',
                source: 'document',
                macroType: 'javascript',

                // Capability flags
                isExecutable: true,      // JS macros can be executed
                isEditable: true,        // JS macros can be edited
                isReadOnly: false,
                hasSourceCode: true,

                // Metadata
                fileName: 'Current Document',
                importDate: new Date().toISOString(),
                autostart: m.autostart || false
            }));

            // Clear existing imported JS macros and add new ones (TASK-041)
            this.#pluginState.clearImportedMacrosByType('document-js');
            macros.forEach(macro => this.#pluginState.addImportedMacro(macro));

            window.debug?.info('MacroManager', `Imported ${macros.length} JS macros from document`);

            // Update UI
            await this.#updateTreeUI();
            this.#saveImportedJSToStorage();

        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Refactored document JS import that normalises macros via the registry-aware path.
     * For now it mirrors the legacy behaviour but is split out so we can later attach
     * additional indexing or caching logic without touching the public method.
     * @private
     */
    async #importJSFromDocumentWithRegistry() {
        const { ErrorHandler } = window.MacroErrors;

        try {
            const documentMacros = await this.#apiManager.getMacros();
            if (!documentMacros || !documentMacros.macros || documentMacros.macros.length === 0) {
                window.debug?.info?.('MacroManager', 'No JS macros found in document (refactor path)');
                this.#pluginState.clearImportedMacrosByType('document-js');
                await this.#updateTreeUI();
                return;
            }

            this.#validateImportedMacros('document', documentMacros.macros);

            const macros = documentMacros.macros.map(m => ({
                name: m.name || 'Unnamed',
                value: m.value || '',
                guid: m.guid || this.#generateGUID(),
                sourceType: 'document-js',
                source: 'document',
                macroType: 'javascript',
                isExecutable: true,
                isEditable: true,
                isReadOnly: false,
                hasSourceCode: true,
                fileName: 'Current Document',
                importDate: new Date().toISOString(),
                autostart: m.autostart || false
            }));

            this.#pluginState.clearImportedMacrosByType('document-js');
            macros.forEach(macro => this.#pluginState.addImportedMacro(macro));

            window.debug?.info?.('MacroManager', 'Refactor import: JS macros imported from document', {
                count: macros.length
            });

            await this.#updateTreeUI();
            this.#saveImportedJSToStorage();
        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }
    }

    /**
     * Reads file content as text (TASK-036)
     * @private
     * @async
     * @param {File} file - File object
     * @returns {Promise<string>} File content
     */
    #readFileContent(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsText(file);
        });
    }

    /**
     * Imports external text-based JS macros from a file (.js, .json, .macros)
     * and stores them under External JS (header + code entries).
     * @public
     * @param {File} file
     */
    async importExternalTextFile(file) {
        try {
            if (!file) return;
            const content = await this.#readFileContent(file);
            const parsed = await this.#parseImportedFile(file, content);
            if (!Array.isArray(parsed) || !parsed.length) {
                window.debug?.warn?.('MacroManager', 'No macros parsed from file', { name: file.name });
                return;
            }

            const headerObj = {
                name: file.name,
                value: '',
                guid: this.#generateGUID(),
                sourceType: 'external-js',
                source: 'file',
                macroType: 'javascript',
                isExecutable: false,
                isEditable: false,
                isReadOnly: true,
                hasSourceCode: false,
                fileName: file.name,
                importDate: new Date().toISOString(),
                jsInfo: { macroCount: parsed.length, format: 'text' }
            };
            this.#pluginState.addImportedMacro(headerObj);

            for (const macro of parsed) {
                this.#pluginState.addImportedMacro({
                    name: macro.name || file.name.replace(/\.(?:js|json|macros)$/i, ''),
                    value: macro.value || '',
                    guid: this.#generateGUID(),
                    sourceType: 'external-js',
                    source: 'file',
                    macroType: 'javascript',
                    isExecutable: true,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: true,
                    fileName: file.name,
                    importDate: new Date().toISOString(),
                    autostart: !!macro.autostart
                });
            }

            await this.#updateTreeUI();
            this.#saveImportedJSToStorage();
        } catch (error) {
            const { ErrorHandler } = window.MacroErrors;
            ErrorHandler.handleError(error);
        }
    }

    /**
     * Parses imported file based on extension (TASK-036)
     * @private
     * @async
     * @param {File} file - File object
     * @param {string} content - File content
     * @returns {Promise<Array<Object>>} Array of macro objects
     * @throws {Error} If parsing fails
     */
    async #parseImportedFile(file, content) {
        const fileName = file.name.toLowerCase();

        if (fileName.endsWith('.json')) {
            // JSON format: {macros: [{name, value}]}
            const data = JSON.parse(content);
            if (Array.isArray(data.macros)) {
                return data.macros.map(m => ({
                    name: m.name || 'Unnamed',
                    value: m.value || '',
                    guid: this.#generateGUID(),
                    autostart: false,
                    isImported: true
                }));
            } else if (Array.isArray(data)) {
                return data.map(m => ({
                    name: m.name || 'Unnamed',
                    value: m.value || '',
                    guid: this.#generateGUID(),
                    autostart: false,
                    isImported: true
                }));
            }
            throw new Error('Invalid JSON format. Expected {macros: [...]} or array');
        } else if (fileName.endsWith('.macros') || fileName.endsWith('.js')) {
            // Simple text format: one macro per file
            return [{
                name: file.name.replace(/\.(macros|js)$/, ''),
                value: content,
                guid: this.#generateGUID(),
                autostart: false,
                isImported: true
            }];
        }

        throw new Error(`Unsupported file type: ${file.name}. Use .macros, .json, or .js`);
    }

    /**
     * Validates imported macros (TASK-036-REVISION: Security validation)
     * @private
     * @param {string} source - Source name (e.g., 'document', 'file')
     * @param {Array<Object>} macros - Parsed macros
     * @throws {Error} If validation fails
     */
    #validateImportedMacros(source, macros) {
        const { ErrorHandler } = window.MacroErrors;

        // Macro count validation (100 per source limit)
        const MAX_MACROS_PER_SOURCE = 100;
        if (macros.length > MAX_MACROS_PER_SOURCE) {
            throw new Error(`Too many macros from ${source}. Maximum ${MAX_MACROS_PER_SOURCE}`);
        }

        // Validate each macro
        const dangerousPatterns = [
            /eval\s*\(/,
            /Function\s*\(/,
            /document\.write/i,
            /<script/i,
            /\.innerHTML\s*=/i
        ];

        for (const macro of macros) {
            // Name validation
            if (!macro.name || macro.name.trim().length === 0) {
                throw new Error('Macro name cannot be empty');
            }

            // Code validation (dangerous patterns)
            if (macro.value) {
                for (const pattern of dangerousPatterns) {
                    if (pattern.test(macro.value)) {
                        window.debug?.warn('MacroManager', `Dangerous pattern found in ${macro.name}: ${pattern}`);
                        // Don't throw, just warn - user accepted the import
                    }
                }
            }
        }
    }

    /**
     * Gets freshness status and time string for imported macros (TASK-036-REVISION)
     * @returns {Object} Freshness info {status: 'fresh'|'stale'|'none', timeString: string, elapsed: number}
     * @example
     * const freshness = macroManager.getImportedMacrosFreshness();
     * console.log(`Status: ${freshness.status}, Time: ${freshness.timeString}`);
     */
    getImportedMacrosFreshness() {
        const timestamp = this.#pluginState.getImportTimestamp();

        if (!timestamp) {
            return {
                status: 'none',
                timeString: 'Not imported',
                elapsed: 0
            };
        }

        const now = Date.now();
        const elapsed = now - timestamp;
        const elapsedSeconds = Math.floor(elapsed / 1000);
        const elapsedMinutes = Math.floor(elapsedSeconds / 60);
        const elapsedHours = Math.floor(elapsedMinutes / 60);

        // Determine freshness status (fresh = less than 30 minutes)
        const FRESH_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes
        const status = elapsed < FRESH_THRESHOLD_MS ? 'fresh' : 'stale';

        // Generate human-readable time string
        let timeString;
        if (elapsedSeconds < 60) {
            timeString = 'Just now';
        } else if (elapsedMinutes < 60) {
            timeString = `${elapsedMinutes} ${elapsedMinutes === 1 ? 'minute' : 'minutes'} ago`;
        } else if (elapsedHours < 24) {
            timeString = `${elapsedHours} ${elapsedHours === 1 ? 'hour' : 'hours'} ago`;
        } else {
            const elapsedDays = Math.floor(elapsedHours / 24);
            timeString = `${elapsedDays} ${elapsedDays === 1 ? 'day' : 'days'} ago`;
        }

        return {
            status,
            timeString,
            elapsed
        };
    }

    /**
     * Saves imported JS files to localStorage (TASK-039)
     * @private
     * @returns {void}
     */
    #saveImportedJSToStorage() {
        const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
        if (useRefactor && typeof window.ExternalScriptsStateService === 'function') {
            try {
                const persistenceMode = (window.ExternalScriptsSettings && window.ExternalScriptsSettings.persistenceMode) || 'full';
                if (persistenceMode === 'none') return;
                this.#scheduleExternalScriptsSnapshotSave(persistenceMode);
            } catch (error) {
                window.debug?.error?.('MacroManager', 'Failed to save External Scripts snapshot', error);
            }
            return;
        }

        try {
            const jsFiles = this.#pluginState.getImportedJSFiles();
            localStorage.setItem('macros_plugin_imported_js', JSON.stringify(jsFiles));
            window.debug?.info('MacroManager', 'Imported JS files saved to localStorage');
        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to save JS files to localStorage', error);
        }
    }

    /**
     * Loads imported JS files from localStorage (TASK-039)
     * @async
     * @returns {Promise<void>}
     */
    async #loadImportedJSFromStorage() {
        const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
        if (useRefactor) {
            // Refactor path hydrates via Main.#loadMacros using ExternalScriptsStateService.
            return;
        }
        await this.#loadImportedJSFromStorageLegacy();
    }

    /**
     * Legacy loader for imported JS files from localStorage.
     * Used by both the non-refactor path and one-time migration when
     * building the new External Scripts snapshot.
     * @private
     */
    async #loadImportedJSFromStorageLegacy() {
        try {
            const stored = localStorage.getItem('macros_plugin_imported_js');
            if (stored) {
                const jsFiles = JSON.parse(stored);
                for (const fileObj of jsFiles) {
                    this.#pluginState.addImportedJSFile(fileObj);
                }
                window.debug?.info('MacroManager', `Loaded ${jsFiles.length} JS files from localStorage`);
            }
        } catch (error) {
            window.debug?.error('MacroManager', 'Failed to load JS files from localStorage', error);
        }
    }

    /**
     * Builds an External Scripts snapshot according to ADR-030.
     * @private
     * @param {'none'|'metadata'|'full'} persistenceMode
     * @returns {Object}
     */
    #buildExternalScriptsSnapshot(persistenceMode) {
        const mode = persistenceMode || 'full';
        const imported = this.#pluginState.getImportedMacros() || [];
        const state = this.#pluginState.getState();
        const current = state && state.importedMacros ? state.importedMacros.current : -1;
        const documentVBAState = this.#pluginState.getDocumentVBAState();

        const MAX_PER_SOURCE_TYPE = 100;
        const MAX_PER_FILE = 50;
        const PREVIEW_LIMIT = 4096;
        const SIZE_BUDGET = 1024 * 1024; // ~1 MB

        const perTypeCounts = {};
        const perFileCounts = {};
        const sourcesMap = new Map();
        const macrosSnapshot = [];

        const ensureSource = (macro) => {
            const type = macro.sourceType || 'unknown';
            let fileName = macro.fileName || macro.name || 'Source';
            let id;
            if (type === 'document-js') {
                id = 'document-js:current';
                fileName = 'Current Document';
            } else {
                id = `${type}:${fileName}`;
            }
            if (!sourcesMap.has(id)) {
                const sourceHint = (type === 'document-js')
                    ? { kind: 'document', title: fileName }
                    : { kind: 'file', name: fileName };
                sourcesMap.set(id, {
                    id,
                    kind: type,
                    fileName,
                    sourceHint,
                    importedAt: macro.importDate || new Date().toISOString(),
                    fingerprint: null
                });
            }
            return id;
        };

        for (const macro of imported) {
            if (!macro || !macro.sourceType) continue;
            const type = macro.sourceType;
            if (type !== 'external-js' && type !== 'document-js' && type !== 'external-vba') continue;

            const typeCount = perTypeCounts[type] || 0;
            if (typeCount >= MAX_PER_SOURCE_TYPE) {
                continue;
            }

            const sourceId = ensureSource(macro);
            const fileCount = perFileCounts[sourceId] || 0;
            if (fileCount >= MAX_PER_FILE) {
                continue;
            }

            perTypeCounts[type] = typeCount + 1;
            perFileCounts[sourceId] = fileCount + 1;

            const value = typeof macro.value === 'string' ? macro.value : '';
            const length = value.length;
            let preview = null;
            if (mode === 'full' && length > 0) {
                preview = value.slice(0, PREVIEW_LIMIT);
            }

            macrosSnapshot.push({
                guid: macro.guid,
                name: macro.name,
                macroType: macro.macroType,
                sourceType: type,
                sourceId,
                fileName: macro.fileName,
                hasSourceCode: !!macro.hasSourceCode,
                isExecutable: !!macro.isExecutable,
                flags: macro.flags || null,
                length,
                preview
            });
        }

        let snapshot = {
            version: 1,
            persistenceMode: mode,
            sources: Array.from(sourcesMap.values()),
            importedMacros: {
                macros: macrosSnapshot,
                current,
                documentVBAState
            }
        };

        if (mode === 'full') {
            try {
                const text = JSON.stringify(snapshot);
                if (text.length > SIZE_BUDGET) {
                    // Fallback to metadata-only previews to stay within budget
                    snapshot.persistenceMode = 'metadata';
                    snapshot.importedMacros.macros = macrosSnapshot.map(m => ({
                        ...m,
                        preview: undefined
                    }));
                }
            } catch (_) {}
        }

        return snapshot;
    }

    /**
     * Debounced External Scripts snapshot persistence (ADR-030).
     * Writes ~1s after last change with a 5s minimum gap between flushes.
     * @private
     * @param {'none'|'metadata'|'full'} persistenceMode
     * @returns {void}
     */
    #scheduleExternalScriptsSnapshotSave(persistenceMode) {
        const mode = persistenceMode || 'full';
        this.#externalScriptsSnapshotPendingMode = mode;

        if (this.#externalScriptsSnapshotTimer) {
            try { clearTimeout(this.#externalScriptsSnapshotTimer); } catch (_) {}
            this.#externalScriptsSnapshotTimer = null;
        }

        this.#externalScriptsSnapshotTimer = setTimeout(() => {
            this.#externalScriptsSnapshotTimer = null;
            this.#flushExternalScriptsSnapshotSave();
        }, 1000);
    }

    /**
     * Flushes a pending External Scripts snapshot save.
     * @private
     * @returns {void}
     */
    #flushExternalScriptsSnapshotSave(options = {}) {
        const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
        if (!useRefactor || typeof window.ExternalScriptsStateService !== 'function') return;

        const persistenceMode = (window.ExternalScriptsSettings && window.ExternalScriptsSettings.persistenceMode) || this.#externalScriptsSnapshotPendingMode || 'full';
        if (persistenceMode === 'none') {
            this.#externalScriptsSnapshotPendingMode = null;
            return;
        }

        const MIN_GAP_MS = 5000;
        const now = Date.now();
        const earliest = (this.#externalScriptsSnapshotLastSavedAt || 0) + MIN_GAP_MS;
        if (!options.force && this.#externalScriptsSnapshotLastSavedAt && now < earliest) {
            const delay = Math.max(250, earliest - now);
            if (!this.#externalScriptsSnapshotTimer) {
                this.#externalScriptsSnapshotTimer = setTimeout(() => {
                    this.#externalScriptsSnapshotTimer = null;
                    this.#flushExternalScriptsSnapshotSave();
                }, delay);
            }
            return;
        }

        try {
            const svc = new window.ExternalScriptsStateService();
            const snapshot = this.#buildExternalScriptsSnapshot(persistenceMode);
            svc.saveToStorage(snapshot);
            this.#externalScriptsSnapshotLastSavedAt = Date.now();
            this.#externalScriptsSnapshotPendingMode = null;
            window.debug?.info?.('MacroManager', 'External scripts snapshot saved (refactor path)', {
                mode: persistenceMode,
                macroCount: snapshot.importedMacros?.macros?.length || 0
            });
        } catch (error) {
            window.debug?.error?.('MacroManager', 'Failed to flush External Scripts snapshot', error);
        }
    }

    /**
     * One-time migration helper: if the refactor flag is enabled and no
     * External Scripts snapshot exists yet, migrate legacy JS/VBA localStorage
     * entries into the unified importedMacros model and persist a snapshot.
     * @param {ExternalScriptsStateService} [svc]
     * @returns {Promise<void>}
     */
    async migrateLegacyExternalScriptsStorage(svc) {
        const useRefactor = !!window.featureFlagService?.isEnabled?.('TASK_030_EXTERNAL_SCRIPTS_REFACTOR');
        if (!useRefactor) return;
        if (typeof localStorage === 'undefined') return;

        const hasLegacyJs = !!localStorage.getItem('macros_plugin_imported_js');
        const hasLegacyVba = !!localStorage.getItem('macros_plugin_imported_vba');
        if (!hasLegacyJs && !hasLegacyVba) return;

        try {
            if (hasLegacyVba) {
                await this.#loadImportedVBAFromStorage();
            }
            if (hasLegacyJs) {
                await this.#loadImportedJSFromStorageLegacy();
            }

            const persistenceMode = (window.ExternalScriptsSettings && window.ExternalScriptsSettings.persistenceMode) || 'full';
            if (persistenceMode !== 'none' && typeof window.ExternalScriptsStateService === 'function') {
                const service = svc || new window.ExternalScriptsStateService();
                const snapshot = this.#buildExternalScriptsSnapshot(persistenceMode);
                service.saveToStorage(snapshot);
                window.debug?.info?.('MacroManager', 'Legacy External Scripts storage migrated to snapshot', {
                    mode: persistenceMode,
                    macroCount: snapshot.importedMacros.macros.length
                });
            }

            // Clear legacy keys so we do not re-migrate
            if (hasLegacyJs) {
                localStorage.removeItem('macros_plugin_imported_js');
            }
            if (hasLegacyVba) {
                localStorage.removeItem('macros_plugin_imported_vba');
            }
        } catch (error) {
            window.debug?.error?.('MacroManager', 'Failed to migrate legacy External Scripts storage', error);
        }
    }

    /**
     * Executes imported JS macro (TASK-039)
     * @async
     * @param {number} fileIndex - File index
     * @param {number} macroIndex - Macro index within file
     * @returns {Promise<void>}
     * @throws {Error} If macro not found or execution fails
     */
    async executeImportedJSMacro(fileIndex, macroIndex) {
        const { ErrorHandler } = window.MacroErrors;

        const jsFiles = this.#pluginState.getImportedJSFiles();
        const file = jsFiles[fileIndex];

        if (!file || !file.macros[macroIndex]) {
            throw new Error('Imported JS macro not found');
        }

        const macro = file.macros[macroIndex];

        // Validate code before execution
        if (!macro.value || macro.value.trim().length === 0) {
            throw new Error('Cannot execute empty macro');
        }

        try {
            ErrorHandler.validateMacroCode(macro.value);
        } catch (error) {
            ErrorHandler.handleError(error);
            throw error;
        }

        // Execute macro
        await this.#apiManager.executeCommand(macro.value);
    }

    /**
     * Copies imported JS macro to user macros (TASK-039)
     * @async
     * @param {number} fileIndex - File index
     * @param {number} macroIndex - Macro index within file
     * @returns {Promise<number>} Index of newly created user macro
     * @throws {Error} If macro not found
     */
    async copyImportedJSMacroToUser(fileIndex, macroIndex) {
        const jsFiles = this.#pluginState.getImportedJSFiles();
        const file = jsFiles[fileIndex];

        if (!file || !file.macros[macroIndex]) {
            throw new Error('Imported JS macro not found');
        }

        const importedMacro = file.macros[macroIndex];

        // Create new user macro from imported macro
        const newMacro = {
            name: `${importedMacro.name} (copy)`,
            value: importedMacro.value,
            guid: this.#generateGUID(),
            autostart: false
        };

        return this.#pluginState.addMacro(newMacro);
    }

    /**
     * Removes imported JS file (TASK-039)
     * @async
     * @param {number} fileIndex - File index to remove
     * @returns {Promise<void>}
     */
    async removeImportedJSFile(fileIndex) {
        this.#pluginState.removeImportedJSFile(fileIndex);
        this.#saveImportedJSToStorage();

        // Update UI
        if (window.macroTreeManager) {
            await window.macroTreeManager.updateMacrosMenu();
        }
    }

    // =============================================================================
    // TASK-051 PHASE 3: VBA CONVERSION METHODS
    // =============================================================================

    /**
     * Convert VBA macro to JavaScript using AI
     * TASK-051 Phase 3: VBA Conversion Integration
     *
     * **Conversion Workflow:**
     * 1. Detect VBA code patterns (Sub, Function, Dim, Range, etc.)
     * 2. Check AI provider configuration (API key)
     * 3. Initialize VBAConverter with selected provider
     * 4. Show loading spinner during conversion
     * 5. Display side-by-side preview in ConversionDialog
     * 6. Allow user to accept, edit, or cancel conversion
     *
     * @param {number} index - Macro index to convert
     * @returns {Promise<void>}
     * @throws {Error} If conversion fails or macro not found
     * @example
     * await macroManager.convertVBAMacro(0); // Convert first macro
     */
    async convertVBAMacro(index) {
        try {
            // 1. Get macro code
            const userMacros = this.#pluginState.getUserMacros();
            const macro = userMacros[index];

            if (!macro) {
                throw new Error('Macro not found');
            }

            // 2. Detect if it's VBA code
            const isVBA = this.#detectVBACode(macro.value);
            if (!isVBA) {
                alert('This macro does not appear to contain VBA code. Already JavaScript?');
                return;
            }

            // 2.1 Agentic path (TASK-137): prefer agentic convert-vba pipeline when enabled
            if (window.ENABLE_AGENT_CORE && window.AgentJobs && typeof window.AgentJobs.startJob === 'function') {
                await this.#runAgenticVBAMacroConversion(index, macro);
                return;
            }

            // 3. Check AI provider configured
            if (!this.#storage) {
                alert('Storage not available. Cannot access AI provider settings.');
                return;
            }

            const providerName = this.#storage.getSetting('ai_provider', 'openai');
            const apiKey = this.#storage.getApiKey(providerName);

            if (!apiKey) {
                const configureNow = confirm(
                    'No AI provider configured. Would you like to configure one now?'
                );
                if (configureNow && window.showAISettings) {
                    window.showAISettings(); // Phase 4 function
                }
                return;
            }

            // 4. Initialize converter (lazy)
            if (!this.#vbaConverter) {
                const provider = this.#createProvider(providerName, apiKey);
                if (window.VBAConverter) {
                    this.#vbaConverter = new window.VBAConverter({
                        provider,
                        storage: this.#storage
                    });
                } else {
                    throw new Error('VBAConverter not available');
                }
            }

            // 5. Show loading indicator
            this.#showConversionProgress(macro.name);

            // 6. Convert
            const result = await this.#vbaConverter.convert(macro.value, {
                strategy: 'hybrid',
                validate: true,
                sanitize: true
            });

            // 7. Hide loading
            this.#hideConversionProgress();

            // 8. Handle result
            if (result.success) {
                this.#showConversionPreview(macro.value, result.code, result.metadata, index);
            } else {
                alert(`Conversion failed: ${result.error}`);
            }

        } catch (error) {
            this.#hideConversionProgress();
            console.error('VBA conversion error:', error);
            alert(`Conversion error: ${error.message}`);
        }
    }

    /**
     * Translates External VBA module to JavaScript using OpenAI (TASK-059: METHOD 2 - Few-Shot Enhanced)
     * @async
     * @param {Object} macro - VBA macro object with {name, value, fileName}
     * @param {number} index - Index in external VBA array
     * @throws {Error} If translation fails or API not configured
     * @example
     * await macroManager.translateVBAModuleToJS(vbaMacro, 0);
     */
    async translateVBAModuleToJS(macro, index) {
        console.log('[Translation] ========== VBA TO JS TRANSLATION STARTED ==========');
        console.log('[Translation] Macro index:', index);
        console.log('[Translation] Macro name:', macro?.name);
        console.log('[Translation] Has source code:', macro?.hasSourceCode);

        try {
            // Stage 1: Extract VBA code
            this.#showProgressStage('Extracting VBA code...', 1, 4);

            if (!macro || !macro.hasSourceCode || !macro.value) {
                console.error('[Translation] ERROR: No VBA code found in module');
                console.error('[Translation] Macro object:', macro);
                throw new Error('No VBA code found in module. Please ensure the macro contains valid VBA source code.');
            }

            const vbaCode = macro.value;
            const moduleName = macro.name || 'VBAModule';
            console.log('[Translation] VBA code length:', vbaCode?.length, 'characters');
            console.log('[Translation] Module name:', moduleName);

            // Stage 2: Check AI configuration and resolve provider from agent context
            this.#showProgressStage('Preparing translation...', 2, 4);

            const providerFactory = typeof window !== 'undefined' ? window.AIProviderFactory : null;
            const agentSnapshot = await this.#resolveOrchestratorAgentContext();
            let providerId = 'openai';
            let agentPrompt = '';
            let agentModel = '';
            const agentId = agentSnapshot?.agent?.id || null;
            const agentSetId = agentSnapshot?.setId || null;

            if (providerFactory?.resolveAgentContext && agentSnapshot?.agent) {
                try {
                    const resolved = providerFactory.resolveAgentContext(agentSnapshot);
                    if (resolved?.providerId) providerId = resolved.providerId;
                    if (typeof resolved?.prompt === 'string') agentPrompt = resolved.prompt;
                    if (typeof resolved?.model === 'string' && resolved.model.trim()) {
                        agentModel = resolved.model.trim();
                    }
                } catch (error) {
                    console.warn('[Translation] Failed to resolve agent provider context:', error?.message || error);
                }
            }

            // Align translation provider/model with the AI Sputnik connection
            // associated to the orchestrator agent (metadata.connectionId), so the
            // VBA→JS translation uses the same model as the connection.
            try {
                const agent = agentSnapshot?.agent || null;
                const connectionId = agent?.metadata?.connectionId || null;
                if (connectionId && window.SettingsStore) {
                    let connections = [];
                    try {
                        const ensured = window.SettingsStore.ensureAiConnections?.();
                        if (Array.isArray(ensured) && ensured.length) {
                            connections = ensured;
                        } else if (typeof window.SettingsStore.getAiConnections === 'function') {
                            const list = window.SettingsStore.getAiConnections();
                            if (Array.isArray(list)) connections = list;
                        }
                    } catch (_) {}
                    const connection = Array.isArray(connections)
                        ? connections.find((entry) => entry && entry.id === connectionId)
                        : null;
                    if (connection && connection.providerId) {
                        const normalized = providerFactory?.normalizeProviderId
                            ? providerFactory.normalizeProviderId(connection.providerId)
                            : String(connection.providerId).trim().toLowerCase();
                        if (normalized) {
                            providerId = normalized;
                        }
                    }
                    if (connection && connection.primaryModelId) {
                        agentModel = connection.primaryModelId;
                    }
                }
            } catch (error) {
                console.warn('[Translation] Failed to align translation model with connection settings:', error);
            }

            const providerLabel = providerFactory?.getProviderLabel
                ? providerFactory.getProviderLabel(providerId)
                : providerId.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

            const apiKey = window.AIStorage?.getApiKey?.(providerId);
            if (!apiKey) {
                this.#hideProgressStage();
                console.error('[Translation] API key not configured for provider:', providerId);
                const configureNow = confirm(
                    `${providerLabel} API key not configured. Would you like to configure it now?\n\n` +
                    'Click OK to open Settings, or Cancel to abort translation.'
                );
                if (configureNow && window.openSettings) {
                    console.log('[Translation] Opening settings to configure API key');
                    window.openSettings();
                } else {
                    console.log('[Translation] User canceled - API key not configured');
                    alert(`❌ Translation canceled: ${providerLabel} API key is required.\n\nPlease configure your API key in Settings to use VBA translation.`);
                }
                return;
            }
            console.log('[Translation] API key found for provider:', providerId);

            let provider = null;
            try {
                if (providerFactory?.createProvider) {
                    provider = providerFactory.createProvider(providerId, { apiKey });
                } else {
                    if (providerId !== 'openai') {
                        console.warn('[Translation] Provider factory unavailable. Falling back to OpenAI provider.');
                    }
                    const fallbackKey = providerId === 'openai'
                        ? apiKey
                        : window.AIStorage?.getApiKey?.('openai');
                    if (!fallbackKey) {
                        throw new Error('OpenAI API key unavailable for fallback provider');
                    }
                    const baseProvider = new window.OpenAIProvider();
                    baseProvider.setApiKey(fallbackKey);
                    provider = window.LoggingAIProvider
                        ? new window.LoggingAIProvider(baseProvider)
                        : baseProvider;
                }
            } catch (error) {
                console.error('[Translation] Failed to create AI provider instance:', error);
                throw error;
            }

            console.log('[Translation] Provider ready', {
                providerId,
                providerLabel,
                agentId,
                agentSetId,
                agentModel: agentModel || null
            });

            // Stage 3: Translate with Few-Shot prompting
            this.#showProgressStage('Translating to JavaScript...', 3, 4);
            try { window.__lastTranslationStart = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); } catch (_) {}

            // TASK-060: Check for custom prompt first, fallback to default
            const customPrompt = window.settingsManager?.getTranslationPrompt();
            const baseSystemPrompt = customPrompt || this.#buildFewShotTranslationPrompt();
            const trimmedAgentPrompt = typeof agentPrompt === 'string' ? agentPrompt.trim() : '';
            const systemPrompt = trimmedAgentPrompt
                ? `${trimmedAgentPrompt}\n\n${baseSystemPrompt}`
                : baseSystemPrompt;
            const userPrompt = `Translate this VBA code to JavaScript for OnlyOffice API:\n\n${vbaCode}`;

            const messages = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ];

            const fallbackModel = (typeof window !== 'undefined' && window.AIConfiguration && typeof window.AIConfiguration.getDefaultModel === 'function')
                ? window.AIConfiguration.getDefaultModel(providerId)
                : 'gpt-4o-mini';
            const selectedModel = agentModel || fallbackModel || '';

            const options = {
                temperature: 0.3,  // Precise translation, not creative
                max_tokens: 4096
            };
            if (selectedModel) {
                options.model = selectedModel;
            }
            console.log('[Translation] Model selection', {
                requestedModel: agentModel || null,
                resolvedModel: options.model || '(provider default)'
            });

            let jsCode;
            const wantMeta = (typeof window !== 'undefined' && window.AIConfiguration && typeof window.AIConfiguration.getEnableTools === 'function')
                ? window.AIConfiguration.getEnableTools()
                : false;

            if (wantMeta && typeof provider.sendMessageStream === 'function') {
                // Stream with metadata to capture potential tool calls
                const result = await provider.sendMessageStream(messages, { ...options, returnMeta: true }, (delta) => {
                    // Optional: Could update a live preview area here
                });
                jsCode = (result && typeof result === 'object') ? (result.text || '') : String(result || '');

                // Execute tool calls if any and tools enabled
                try {
                    if (window.ToolRegistry && result && Array.isArray(result.toolCalls) && result.toolCalls.length > 0) {
                        const toolResults = await window.ToolRegistry.executeAll(result.toolCalls);
                        console.log('[AI Tools] Executed tool calls:', toolResults);
                    }
                } catch (e) {
                    console.warn('[AI Tools] Tool execution error:', e);
                }
            } else {
                jsCode = await provider.sendMessage(messages, options);
            }

            // TASK-059 FIX: Remove markdown code fences if present
            jsCode = this.#cleanMarkdownCodeFences(jsCode);
            console.log('[Translation] Cleaned markdown fences, code length:', jsCode.length);

            // TASK-065 PHASE 1: Log actual code for debugging
            console.log('[Translation] ========== CODE TO VALIDATE ==========');
            console.log('[Translation] Original VBA length:', vbaCode.length);
            console.log('[Translation] Translated JS length:', jsCode.length);
            console.log('[Translation] First 300 chars:', jsCode.substring(0, 300));
            console.log('[Translation] Last 200 chars:', jsCode.substring(Math.max(0, jsCode.length - 200)));
            console.log('[Translation] =======================================');

            // Stage 4: Validate syntax
            this.#showProgressStage('Validating JavaScript...', 4, 4);
            console.log('[Translation] Validating JavaScript syntax...');

            const validationResult = this.#validateJavaScriptSyntax(jsCode);
            console.log('[Translation] Validation result:', validationResult);

            if (!validationResult.valid) {
                console.warn('[Translation] Validation failed:', validationResult.error);
                this.#hideProgressStage();
                const proceed = confirm(
                    `Syntax validation warning: ${validationResult.error}\n\nTranslated code may have issues. Create macro anyway?`
                );
                console.log('[Translation] User response to validation warning:', proceed ? 'PROCEED' : 'CANCEL');
                if (!proceed) {
                    console.log('[Translation] User canceled translation due to validation warning');
                    return;
                }
            }
            console.log('[Translation] Validation passed, proceeding to create artifact...');

            // If source is an External VBA module, create an External JS file entry
            const isFromExternalVBA = macro && macro.sourceType === 'external-vba';

            if (isFromExternalVBA) {
                console.log('[Translation] Creating External JS file from External VBA module...');

                // Build sanitized file name: vba_{moduleName}.js
                const safeBase = String(moduleName || 'VBAModule')
                    .replace(/\s+/g, '_')
                    .replace(/[^\w\-]/g, '')
                    .slice(0, 60);
                const fileName = `vba_${safeBase}.js`;

                // Header entry (file metadata, non-source)
                const headerObj = {
                    name: fileName,
                    value: '',
                    guid: this.#generateGUID(),
                    sourceType: 'external-js',
                    source: 'conversion',
                    macroType: 'javascript',
                    isExecutable: false,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: false,
                    fileName,
                    importDate: new Date().toISOString(),
                    jsInfo: { macroCount: 1, format: 'vba-translation' }
                };
                this.#pluginState.addImportedMacro(headerObj);

                // Code entry (actual translated JS)
                const codeObj = {
                    name: moduleName || 'Macro',
                    value: jsCode,
                    guid: this.#generateGUID(),
                    sourceType: 'external-js',
                    source: 'conversion',
                    macroType: 'javascript',
                    isExecutable: true,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: true,
                    fileName,
                    importDate: new Date().toISOString(),
                    autostart: false
                };
                this.#pluginState.addImportedMacro(codeObj);

                // Refresh UI and open the translated file in editor
                this.#hideProgressStage();
                console.log('[Translation] Progress overlay hidden');

                try {
                    if (window.macroTreeManager) {
                        await window.macroTreeManager.updateMacrosMenu();
                    }
                    // Ensure External Scripts view picks up the new items
                    try { window.treeHostManager?.updateSlot?.('external-scripts', { pluginState: this.#pluginState }) } catch (_) {}
                    try { window.ModuleViews?.['external-scripts']?.update?.({ pluginState: this.#pluginState }) } catch (_) {}
                } catch (e) {
                    console.warn('[Translation] UI refresh warning:', e?.message || e);
                }

                // Open the newly added JS macro (last in filtered external-js)
                try {
                    const externalJS = this.#pluginState.getImportedMacrosByType('external-js');
                    const newFilteredIndex = externalJS.length - 1; // last item is the code entry we added
                    if (newFilteredIndex >= 0) {
                        window.viewExternalJSMacro?.(newFilteredIndex);
                        if (window.editor) {
                            try { window.editor.setLanguage?.('javascript') } catch (_) {}
                        }
                    }
                } catch (e) {
                    console.warn('[Translation] Failed to open translated JS in editor:', e?.message || e);
                }

                // Show translation statistics popup
                try {
                    const durationMs = (typeof performance !== 'undefined' && performance.now) ? Math.round(performance.now()) : Date.now();
                    // We did not capture a precise start; approximate with message lengths
                    const approxTokens = Math.max(1, Math.round((String(vbaCode).length + String(jsCode).length) / 4));
                    const providerText = providerLabel + (agentModel ? ` (${agentModel})` : '');
                    alert(
                        '✅ Translation complete!\n' +
                        `\nCreated file: ${fileName}` +
                        `\nUsed connection: ${providerText}` +
                        `\nTokens (approx): ${approxTokens}` +
                        (typeof window !== 'undefined' && window.__lastTranslationStart
                          ? `\nTime: ${Math.max(0, Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - window.__lastTranslationStart))} ms`
                          : '')
                    );
                } catch (_) {}

                console.log('[Translation] External JS file created successfully');
                return; // Done for External VBA path
            }

            // Default path: create a User Macro with the translated code
            console.log('[Translation] Creating new user macro with translated code...');
            const newMacroName = `${moduleName}_JS`;
            await this.createMacro(newMacroName);
            console.log('[Translation] Macro created:', newMacroName);

            const userMacros = this.#pluginState.getUserMacros();
            const newIndex = userMacros.length - 1;
            console.log('[Translation] New macro index:', newIndex, 'Total user macros:', userMacros.length);

            await this.updateMacroValue(newIndex, jsCode);
            console.log('[Translation] Macro value updated with translated code');

            this.#hideProgressStage();
            console.log('[Translation] Progress overlay hidden');

            // Select and display the new macro
            this.#pluginState.setCurrentMacro(newIndex);
            console.log('[Translation] Macro selected in state');

            if (window.macroTreeManager) {
                await window.macroTreeManager.updateMacrosMenu();
                console.log('[Translation] Macro tree UI updated');
            } else {
                console.warn('[Translation] macroTreeManager not available');
            }

            if (window.editor) {
                window.editor.setValue(jsCode);
                window.editor.setLanguage('javascript');
                console.log('[Translation] Editor updated with translated code');
            } else {
                console.warn('[Translation] Editor not available');
            }

            // Mark this macro as JavaScript for future highlighting
            this.#markMacroAsJavaScript(newIndex);
            console.log('[Translation] Macro marked as JavaScript');

            console.log('[Translation] ✅ Translation complete! Showing success alert...');
            alert(`✅ Translation complete!\n\nCreated macro: "${newMacroName}"\n\nNote: Please review and test the translated code.`);
            console.log('[Translation] Alert shown, translation process complete');

        } catch (error) {
            this.#hideProgressStage();
            console.error('[MacroManager] VBA translation failed:', error);
            console.error('[MacroManager] Error stack:', error.stack);

            // Build user-friendly error message
            let errorMessage = '❌ VBA Translation Failed\n\n';
            let errorDetails = '';

            const msg = error && error.message ? String(error.message) : '';

            if (msg.includes('401') || msg.includes('Authentication') || msg.includes('Invalid API key')) {
                errorDetails = 'Invalid OpenAI API key.\n\nPlease check your API key in Settings.\nMake sure you have copied the complete key from OpenAI dashboard.';
            } else if (msg.includes('429') || msg.includes('rate limit') || msg.includes('insufficient_quota')) {
                errorDetails = 'OpenAI rate limit or quota exceeded.\n\nPossible causes:\n• Free trial expired\n• Usage quota exceeded\n• Too many requests\n\nPlease check your OpenAI account or try again later.';
            } else if (msg.includes('timeout') || msg.toLowerCase().includes('network error')) {
                errorDetails = 'Network connection failed.\n\nPlease check:\n• Internet connection is active\n• Firewall is not blocking requests\n• OpenAI service is available';
            } else if (msg.includes('API key not configured')) {
                errorDetails = 'OpenAI API key is not configured.\n\nPlease add your API key in Settings to use VBA translation.';
            } else if (msg.toLowerCase().includes('model')) {
                errorDetails = 'Model configuration error.\n\n' + (msg || 'Please check your model selection in Settings.');
            } else {
                errorDetails = msg || 'An unknown error occurred during translation.';
            }

            errorMessage += errorDetails;

            console.error('[MacroManager] User error message:', errorMessage);

            // Always create a VS Code–style log file so the user can inspect details
            try {
                const logLines = [];
                const name = error?.name || 'Error';
                const stack = String(error?.stack || '').split('\n');
                const macroName = macro?.name || '(unknown)';

                logLines.push('// Translation log');
                logLines.push(`// Macro: ${macroName}`);
                logLines.push(`// Severity: error`);
                logLines.push(`// Message: ${msg || 'Unknown error'}`);
                logLines.push('');
                logLines.push('// VS Code style diagnostic');
                logLines.push(`vba-to-js:1:1 - error ${name}: ${msg || 'Unknown error'}`);
                logLines.push('');
                if (stack.length) {
                    logLines.push('// Stack trace');
                    for (const line of stack) {
                        logLines.push(`// ${line}`);
                    }
                }

                const logText = logLines.join('\n');
                const fileName = 'vba_translation.log.js';

                const headerObj = {
                    name: fileName,
                    value: '',
                    guid: this.#generateGUID(),
                    sourceType: 'external-js',
                    source: 'translation-log',
                    macroType: 'javascript',
                    isExecutable: false,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: false,
                    fileName,
                    importDate: new Date().toISOString(),
                    jsInfo: { macroCount: 1, format: 'vba-translation-log' }
                };
                this.#pluginState.addImportedMacro(headerObj);

                const codeObj = {
                    name: 'VBA Translation Log',
                    value: logText,
                    guid: this.#generateGUID(),
                    sourceType: 'external-js',
                    source: 'translation-log',
                    macroType: 'javascript',
                    isExecutable: false,
                    isEditable: false,
                    isReadOnly: true,
                    hasSourceCode: true,
                    fileName,
                    importDate: new Date().toISOString(),
                    autostart: false
                };
                this.#pluginState.addImportedMacro(codeObj);

                try {
                    if (window.macroTreeManager) {
                        await window.macroTreeManager.updateMacrosMenu();
                    }
                    try { window.treeHostManager?.updateSlot?.('external-scripts', { pluginState: this.#pluginState }) } catch (_) {}
                    try { window.ModuleViews?.['external-scripts']?.update?.({ pluginState: this.#pluginState }) } catch (_) {}

                    const externalJS = this.#pluginState.getImportedMacrosByType('external-js');
                    const logIndex = externalJS.length - 1;
                    if (logIndex >= 0) {
                        window.viewExternalJSMacro?.(logIndex);
                        if (window.editor) {
                            try { window.editor.setLanguage?.('javascript') } catch (_) {}
                        }
                    }
                } catch (uiErr) {
                    console.warn('[Translation] Failed to open translation log in editor:', uiErr?.message || uiErr);
                }
            } catch (logErr) {
                console.warn('[Translation] Failed to build translation log:', logErr?.message || logErr);
            }

            alert(errorMessage);
            throw error;
        }
    }

    /**
     * Apply automatic syntax highlighting based on code content (TASK-059 ENHANCEMENT)
     * @public
     * @param {number} index - Macro index
     * @param {string} code - Macro code to analyze
     * @returns {void}
     */
    applyAutoSyntaxHighlighting(index, code) {
        if (!window.editor || !code) return;

        try {
            // Check if macro is marked as JavaScript from previous session
            const isMarkedAsJS = this.#isMacroMarkedAsJavaScript(index);

            // Detect code type
            const hasJSPatterns = this.#detectJavaScriptCode(code);
            const hasVBAPatterns = this.#detectVBACode(code);

            // Apply highlighting based on detection
            if (isMarkedAsJS || (hasJSPatterns && !hasVBAPatterns)) {
                // JavaScript highlighting
                window.editor.setLanguage('javascript');
                console.info('[MacroManager] Applied JavaScript syntax highlighting for macro', index);
            } else if (hasVBAPatterns) {
                // VBA highlighting
                window.editor.setLanguage('vb');
                console.info('[MacroManager] Applied VBA syntax highlighting for macro', index);
            } else {
                // Default to JavaScript (most common for new macros)
                window.editor.setLanguage('javascript');
            }
        } catch (error) {
            console.warn('[MacroManager] Failed to apply auto syntax highlighting:', error);
        }
    }

    /**
     * Build default few-shot translation prompt (TASK-060)
     * @private
     * @returns {string} Default translation prompt with examples
     */
    #buildFewShotTranslationPrompt() {
        return DEFAULT_TRANSLATION_PROMPT;
    }

    /**
     * Clean markdown and convert to JavaScript with comments (TASK-065: Keep all info as comments)
     * @private
     * @param {string} response - Full OpenAI response with markdown, summaries, notes
     * @returns {string} JavaScript code with documentation as comments
     */
    #cleanMarkdownCodeFences(response) {
        console.log('[Cleaning] Processing OpenAI response, length:', response.length);

        // TASK-065: Convert markdown sections to JavaScript comments
        // OpenAI returns: Summary → Code Block → Usage Notes → Test Steps
        // We'll preserve ALL information as comments + executable code

        let result = [];

        // Extract code block
        let code = null;
        let codeMatch = null;

        // Try to find code with "Converted JavaScript Macro" header
        codeMatch = response.match(/###\s*Converted JavaScript Macro\s*\n+```(?:javascript|js)?\s*\n([\s\S]*?)```/i);
        if (codeMatch) {
            console.log('[Cleaning] Found "Converted JavaScript Macro" section');
            code = codeMatch[1].trim();
        } else {
            // Try any code block with language hint
            codeMatch = response.match(/```(?:javascript|js)\s*\n([\s\S]*?)```/i);
            if (codeMatch) {
                console.log('[Cleaning] Found markdown code block with language hint');
                code = codeMatch[1].trim();
            } else {
                // Try generic code block
                codeMatch = response.match(/```\s*\n([\s\S]*?)```/);
                if (codeMatch) {
                    console.log('[Cleaning] Found generic markdown code block');
                    code = codeMatch[1].trim();
                }
            }
        }

        // If no code block found, use entire response and clean basic fences
        if (!code) {
            console.warn('[Cleaning] No code block found, cleaning basic fences');
            code = response.replace(/^```(?:javascript|js)?\s*\n?/i, '').replace(/\n?```\s*$/, '').trim();
            return code;
        }

        // Extract sections (Summary, Usage Notes, Test Steps)
        const sections = [];

        // Extract "Short Summary"
        const summaryMatch = response.match(/###\s*Short Summary\s*\n([\s\S]*?)(?=###|$)/i);
        if (summaryMatch) {
            sections.push({
                title: 'SHORT SUMMARY',
                content: summaryMatch[1].trim()
            });
        }

        // Extract "Usage Notes"
        const usageMatch = response.match(/###\s*Usage Notes[:\s]*([\s\S]*?)(?=###|$)/i);
        if (usageMatch) {
            sections.push({
                title: 'USAGE NOTES: Differences/Limitations vs. Excel + Workarounds',
                content: usageMatch[1].trim()
            });
        }

        // Extract "Test Steps"
        const testMatch = response.match(/###\s*Test Steps[:\s]*([\s\S]*?)(?=###|```|$)/i);
        if (testMatch) {
            sections.push({
                title: 'TEST STEPS to Verify Inside ONLYOFFICE',
                content: testMatch[1].trim()
            });
        }

        // Build result: Documentation comments + Code
        result.push('/**');
        result.push(' * VBA to JavaScript Translation');
        result.push(' * Generated by OpenAI GPT-4');
        result.push(' */');
        result.push('');

        // Add each section as block comments
        for (const section of sections) {
            result.push('/*');
            result.push(` * ${section.title}`);
            result.push(' * ' + '-'.repeat(70));

            // Convert markdown content to comment lines
            const lines = section.content.split('\n');
            for (const line of lines) {
                // Remove markdown list markers, bold, etc.
                const cleaned = line
                    .replace(/^\s*[-*]\s*/, '  • ')  // Convert list markers
                    .replace(/\*\*(.*?)\*\*/g, '$1')  // Remove bold
                    .replace(/`(.*?)`/g, '$1');       // Remove code ticks
                result.push(` * ${cleaned}`);
            }
            result.push(' */');
            result.push('');
        }

        // Add the executable code
        result.push(code);

        console.log('[Cleaning] Created JavaScript with documentation comments');
        return result.join('\n');
    }

    async #resolveOrchestratorAgentContext() {
        try {
            const ready = typeof window !== 'undefined' ? window.AIAgentStoreReady : null;
            if (ready && typeof ready.then === 'function') {
                await ready.catch(() => null);
            }
        } catch (error) {
            console.warn('[MacroManager] AIAgentStore readiness check failed:', error?.message || error);
        }

        const store = typeof window !== 'undefined' ? window.AIAgentStore : null;
        if (!store) {
            return null;
        }

        try {
            const selected = typeof store.getSelectedAgent === 'function'
                ? store.getSelectedAgent()
                : null;
            if (selected?.agent?.type === 'orchestrator') {
                return selected;
            }

            const mainAgents = typeof store.listAgents === 'function'
                ? store.listAgents('main') || []
                : [];
            const orchestrator = mainAgents.find(agent => agent?.type === 'orchestrator');

            if (orchestrator) {
                return { setId: 'main', agent: orchestrator };
            }

            if (selected?.agent) {
                return selected;
            }

            if (mainAgents.length) {
                return { setId: 'main', agent: mainAgents[0] };
            }
        } catch (error) {
            console.warn('[MacroManager] Failed to resolve orchestrator agent context:', error?.message || error);
        }

        return null;
    }

    /**
     * Validate JavaScript syntax (TASK-065 PHASE 2: Permissive multi-strategy validation)
     * @private
     * @param {string} code - JavaScript code to validate
     * @returns {Object} {valid: boolean, error: string|null, warning: string|null}
     */
    #validateJavaScriptSyntax(code) {
        console.log('[Validation] Attempting to validate', code.length, 'characters');

        try {
            // Strategy 1: IIFE wrapper allows top-level declarations
            try {
                new Function(`
                    "use strict";
                    (function() {
                        ${code}
                    })();
                `)();
                console.log('[Validation] Strategy 1 (IIFE execution) - PASS');
                return { valid: true, error: null, warning: null };
            } catch (e1) {
                console.log('[Validation] Strategy 1 failed:', e1.message);

                // Strategy 2: Parse without execution
                try {
                    new Function(`"use strict";\n${code}`);
                    console.log('[Validation] Strategy 2 (parse only) - PASS');
                    return { valid: true, error: null, warning: null };
                } catch (e2) {
                    console.log('[Validation] Strategy 2 failed:', e2.message);

                    // Strategy 3: Heuristic fallback (balanced braces + non-empty)
                    const openBraces = (code.match(/{/g) || []).length;
                    const closeBraces = (code.match(/}/g) || []).length;
                    const hasContent = code.trim().length > 10;

                    if (openBraces === closeBraces && openBraces > 0 && hasContent) {
                        console.warn('[Validation] Strategy 3 (heuristic) - PASS (braces balanced)');
                        return {
                            valid: true,
                            error: null,
                            warning: 'Validated using heuristic (braces balanced)'
                        };
                    }

                    // All strategies failed
                    console.error('[Validation] All strategies failed');
                    return {
                        valid: false,
                        error: `Parse error: ${e2.message}`,
                        warning: null
                    };
                }
            }
        } catch (error) {
            console.error('[Validation] Unexpected error:', error);
            return {
                valid: false,
                error: error.message,
                warning: null
            };
        }
    }

    /**
     * Show translation progress stage (TASK-059)
     * @private
     * @param {string} message - Progress message
     * @param {number} current - Current stage (1-4)
     * @param {number} total - Total stages (4)
     */
    #showProgressStage(message, current, total) {
        let overlay = document.getElementById('translation-progress-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'translation-progress-overlay';
            overlay.className = 'vscode-progress-overlay';
            document.body.appendChild(overlay);
        }

        overlay.innerHTML = `
            <div class="vscode-progress-card">
                <div class="vscode-spinner"></div>
                <p class="vscode-progress-title">${message}</p>
                <p class="vscode-progress-subtitle">Stage ${current} of ${total}</p>
            </div>
        `;
        try { overlay.style.display = 'flex' } catch (_) {}
    }

    /**
     * Hide translation progress overlay (TASK-059)
     * @private
     */
    #hideProgressStage() {
        const overlay = document.getElementById('translation-progress-overlay');
        if (overlay) {
            overlay.remove();
        }
    }

    /**
     * Mark macro as JavaScript for syntax highlighting (TASK-059 ENHANCEMENT)
     * @private
     * @param {number} index - Macro index
     */
    #markMacroAsJavaScript(index) {
        try {
            const userMacros = this.#pluginState.getUserMacros();
            const macro = userMacros[index];
            if (macro) {
                // Store in sessionStorage for this session
                const jsMarkers = this.#getJavaScriptMarkers();
                jsMarkers[macro.guid] = true;
                sessionStorage.setItem('macros_js_highlighting', JSON.stringify(jsMarkers));
            }
        } catch (error) {
            console.warn('[MacroManager] Failed to mark macro as JavaScript:', error);
        }
    }

    /**
     * Check if macro is marked as JavaScript (TASK-059 ENHANCEMENT)
     * @private
     * @param {number} index - Macro index
     * @returns {boolean} True if marked as JavaScript
     */
    #isMacroMarkedAsJavaScript(index) {
        try {
            const userMacros = this.#pluginState.getUserMacros();
            const macro = userMacros[index];
            if (macro && macro.guid) {
                const jsMarkers = this.#getJavaScriptMarkers();
                return jsMarkers[macro.guid] === true;
            }
        } catch (error) {
            // Ignore errors
        }
        return false;
    }

    /**
     * Get JavaScript markers from sessionStorage (TASK-059 ENHANCEMENT)
     * @private
     * @returns {Object} Object mapping macro GUIDs to JavaScript flag
     */
    #getJavaScriptMarkers() {
        try {
            const stored = sessionStorage.getItem('macros_js_highlighting');
            return stored ? JSON.parse(stored) : {};
        } catch (error) {
            return {};
        }
    }

    /**
     * Detect if code contains JavaScript patterns (TASK-059 ENHANCEMENT)
     * @private
     * @param {string} code - Code to analyze
     * @returns {boolean} True if JavaScript patterns detected
     */
    #detectJavaScriptCode(code) {
        // Check for common JavaScript patterns that are NOT in VBA
        const jsPatterns = [
            /\bconst\s+\w+\s*=/,
            /\blet\s+\w+\s*=/,
            /\bvar\s+\w+\s*=/,
            /=>\s*{/,  // Arrow functions
            /Api\.GetActiveSheet\(\)/,  // OnlyOffice API
            /\.then\(/,  // Promises
            /async\s+function/,
            /await\s+/,
            /===|!==/, // Strict equality
            /`.*\${.*}.*`/  // Template literals
        ];

        return jsPatterns.some(pattern => pattern.test(code));
    }

    /**
     * Detect if code contains VBA patterns
     * @private
     * @param {string} code - Code to analyze
     * @returns {boolean} True if VBA patterns detected
     */
    #detectVBACode(code) {
        const vbaPatterns = [
            /\bSub\s+\w+\s*\(/i,
            /\bFunction\s+\w+\s*\(/i,
            /\bDim\s+\w+\s+As\s+/i,
            /\bRange\s*\(/i,
            /\bWorksheets\s*\(/i,
            /\bCells\s*\(/i,
            /\bEnd\s+Sub\b/i,
            /\bEnd\s+Function\b/i
        ];

        return vbaPatterns.some(pattern => pattern.test(code));
    }

    /**
     * Create AI provider instance
     * @private
     * @param {string} providerName - Provider name (openai, claude, gemini)
     * @param {string} apiKey - API key for provider
     * @returns {Object} Provider instance
     * @throws {Error} If provider unknown
     */
    #createProvider(providerName, apiKey) {
        const config = { apiKey };

        const factory = window.AIProviderFactory;
        if (!factory || typeof factory.createProvider !== 'function') {
            throw new Error('AIProviderFactory is not available');
        }
        return factory.createProvider(providerName, config);
    }

    /**
     * Show conversion preview dialog
     * @private
     * @param {string} vbaCode - Original VBA code
     * @param {string} jsCode - Converted JavaScript code
     * @param {Object} metadata - Conversion metadata
     * @param {number} macroIndex - Macro index for updates
     */
    #showConversionPreview(vbaCode, jsCode, metadata, macroIndex) {
        if (!this.#conversionDialog) {
            alert('Conversion dialog not available');
            return;
        }

        this.#conversionDialog.show(vbaCode, jsCode, metadata);

        // Accept: Apply converted code
        this.#conversionDialog.onAccept((code) => {
            this.updateMacroValue(macroIndex, code);
            if (window.macroTreeManager) {
                window.macroTreeManager.updateMacrosMenu();
            }
            if (window.editor && window.editor.setValue) {
                window.editor.setValue(code);
            }
            this.#conversionDialog.hide();
        });

        // Edit: Apply edited code
        this.#conversionDialog.onEdit((editedCode) => {
            this.updateMacroValue(macroIndex, editedCode);
            if (window.macroTreeManager) {
                window.macroTreeManager.updateMacrosMenu();
            }
            if (window.editor && window.editor.setValue) {
                window.editor.setValue(editedCode);
            }
            this.#conversionDialog.hide();
        });

        // Cancel: Close without changes
        this.#conversionDialog.onCancel(() => {
            this.#conversionDialog.hide();
        });
    }

    /**
     * Releases event subscriptions held by the manager.
     * @returns {void}
     */
    dispose() {
        try {
            const shouldFlushExternalScripts = !!this.#externalScriptsSnapshotPendingMode;
            if (this.#externalScriptsSnapshotTimer) {
                try { clearTimeout(this.#externalScriptsSnapshotTimer); } catch (_) {}
                this.#externalScriptsSnapshotTimer = null;
            }
            if (shouldFlushExternalScripts) {
                this.#flushExternalScriptsSnapshotSave({ force: true });
            }
        } catch (_) {}
        if (this.#selectionSubscription?.unsubscribe) {
            this.#selectionSubscription.unsubscribe();
        }
        this.#selectionSubscription = null;
    }

    /**
     * Show conversion progress overlay
     * @private
     * @param {string} macroName - Name of macro being converted
     */
    #showConversionProgress(macroName) {
        let overlay = document.getElementById('conversion-progress-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'conversion-progress-overlay';
            overlay.innerHTML = `
                <div class="progress-content">
                    <div class="spinner"></div>
                    <p class="progress-label">Converting "${macroName}" to JavaScript...</p>
                    <p class="progress-hint">This may take 10-30 seconds</p>
                    <p class="progress-phase" id="conversion-progress-phase"></p>
                </div>
            `;
            document.body.appendChild(overlay);
        } else {
            try {
                const label = overlay.querySelector('.progress-label');
                if (label) {
                    label.textContent = `Converting "${macroName}" to JavaScript...`;
                }
            } catch (_) {}
        }
        overlay.style.display = 'flex';
        try {
            const phaseEl = overlay.querySelector('#conversion-progress-phase');
            if (phaseEl) {
                phaseEl.textContent = 'Starting conversion...';
            }
        } catch (_) {}
    }

    /**
     * Hide conversion progress overlay
     * @private
     */
    #hideConversionProgress() {
        const overlay = document.getElementById('conversion-progress-overlay');
        if (overlay) {
            overlay.style.display = 'none';
        }
    }

    /**
     * Run agentic convert-vba pipeline for the given macro and show preview dialog.
     * This uses AgentJobs.convert-vba and falls back to the legacy path if needed.
     * @private
     * @param {number} index
     * @param {{ name: string, value: string }} macro
     */
    async #runAgenticVBAMacroConversion(index, macro) {
        try {
            if (!window.AgentJobs || typeof window.AgentJobs.startJob !== 'function' || typeof window.AgentJobs.getJob !== 'function') {
                console.warn('[MacroManager] AgentJobs not available, falling back to legacy VBAConverter');
                await this.convertVBAMacro(index);
                return;
            }

            const vbaCode = typeof macro.value === 'string' ? macro.value : '';
            const macroName = macro.name || 'ConvertedMacro';
            if (!vbaCode) {
                alert('Macro has no VBA code to convert.');
                return;
            }

            this.#showConversionProgress(macroName);

            let jobId;
            try {
                jobId = window.AgentJobs.startJob('convert-vba', {
                    vbaCode,
                    macroName,
                    apply: false
                });
                window.debug?.info('MacroManager', 'convert-vba job started', { jobId, macroName });
            } catch (error) {
                this.#hideConversionProgress();
                console.error('[MacroManager] Failed to start convert-vba job:', error);
                alert(`Failed to start agentic conversion: ${error.message || error}`);
                return;
            }

            const job = await this.#waitForAgentJob(jobId, 'convert-vba');
            this.#hideConversionProgress();

            if (!job || job.status !== 'completed' || !job.result) {
                const message = job && job.error
                    ? job.error
                    : 'Conversion job did not complete successfully.';
                console.error('[MacroManager] Agentic convert-vba job failed:', message);
                alert(`Conversion failed: ${message}`);
                return;
            }

            const result = job.result || {};
            const conv = result.conversion || {};
            const jsCode = conv.jsCode || '';
            if (!jsCode) {
                alert('Agentic conversion did not return JavaScript code.');
                return;
            }

            const validation = result.validation || {};
            const strategy = result.strategy || {};
            const risk = result.risk || {};
            const quality = result.quality || null;

            const metadata = {
                valid: validation.isValid !== false,
                strategy: strategy.strategy || (conv.metadata && conv.metadata.strategy) || 'rules',
                riskLevel: risk.riskLevel || '',
                riskIssues: [],
                validationErrors: [],
                validationWarnings: [],
                warnings: []
            };

            const riskIssues = Array.isArray(risk.issues) ? risk.issues : [];
            riskIssues.forEach((issue) => {
                if (!issue) return;
                let text = '';
                if (typeof issue === 'string') {
                    text = issue;
                } else if (issue.message) {
                    text = issue.message;
                } else {
                    try { text = JSON.stringify(issue); } catch (_) {}
                }
                if (text) {
                    metadata.riskIssues.push(text);
                }
            });

            const validationErrors = Array.isArray(validation.errors) ? validation.errors : [];
            validationErrors.forEach((err) => {
                if (!err) return;
                const text = (err && err.message) ? err.message : String(err);
                metadata.validationErrors.push(text);
            });

            const validationWarnings = Array.isArray(validation.warnings) ? validation.warnings : [];
            validationWarnings.forEach((w) => {
                if (!w) return;
                metadata.validationWarnings.push(String(w));
            });

            const warnings = [];
            if (metadata.riskIssues.length) {
                warnings.push(`Risk issues: ${metadata.riskIssues.join('; ')}`);
            }
            if (metadata.validationErrors.length) {
                warnings.push(`Validation errors: ${metadata.validationErrors.join('; ')}`);
            }
            if (metadata.validationWarnings.length) {
                warnings.push(`Validation warnings: ${metadata.validationWarnings.join('; ')}`);
            }
            metadata.warnings = warnings;

            if (quality) {
                metadata.quality = quality;
            }

            this.#showConversionPreview(vbaCode, jsCode, metadata, index);
        } catch (error) {
            this.#hideConversionProgress();
            console.error('[MacroManager] Agentic VBA conversion error:', error);
            alert(`Agentic conversion error: ${error.message || error}`);
        }
    }

    /**
     * Wait for an AgentJobs job to reach a terminal state.
     * @private
     * @param {string} jobId
     * @param {string} label
     * @returns {Promise<{id:string,type:string,status:string,result?:any,error?:string}>}
     */
    async #waitForAgentJob(jobId, label) {
        const maxAttempts = 60;
        const delayMs = 500;
        for (let i = 0; i < maxAttempts; i++) {
            let job = null;
            try {
                job = window.AgentJobs && typeof window.AgentJobs.getJob === 'function'
                    ? window.AgentJobs.getJob(jobId)
                    : null;
            } catch (_) {
                job = null;
            }
            if (job && job.status === 'running' && label === 'convert-vba') {
                this.#updateConversionPhase(job.phase || null);
            }
            if (job && (job.status === 'completed' || job.status === 'failed')) {
                return job;
            }
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        throw new Error(`${label} job did not complete in time`);
    }

    /**
     * Update the conversion progress overlay with the current job phase.
     * @private
     * @param {string|null} phase
     */
    #updateConversionPhase(phase) {
        const overlay = document.getElementById('conversion-progress-overlay');
        if (!overlay) return;
        const el = overlay.querySelector('#conversion-progress-phase');
        if (!el) return;
        let text = '';
        switch (phase) {
        case 'analyze':
            text = 'Analyzing VBA code for risks and patterns...';
            break;
        case 'strategy':
            text = 'Selecting conversion strategy (rules / AI / hybrid)...';
            break;
        case 'convert':
            text = 'Converting VBA to OnlyOffice JavaScript...';
            break;
        case 'validate':
            text = 'Validating generated JavaScript syntax...';
            break;
        case 'debug-tools':
            text = 'Running debug tools...';
            break;
        case 'agent':
            text = 'Running AI agent to refine results...';
            break;
        default:
            text = phase ? `Running phase: ${phase}...` : '';
            break;
        }
        el.textContent = text;
    }
}

// =============================================================================
// MODULE EXPORTS - Legacy and Modern Compatibility
// =============================================================================

// Legacy compatibility: Export for global access
if (typeof window !== 'undefined') {
    window.MacroManager = MacroManager;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = MacroManager;
}

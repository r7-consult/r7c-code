/**
 * TASK-083: SDKIntegrationManager - Bridge layer for SliderDataSDK
 *
 * Adapts SliderDataSDK lifecycle to Macros Plugin architecture.
 * Based on: modules/sdk/sdk-loader.js (reference implementation)
 *
 * Responsibilities:
 * - Initialize SliderDataSDK during plugin startup
 * - Create parent.Common.r7code namespace
 * - Load vendor libraries dynamically
 * - Provide macro-accessible API
 *
 * @class SDKIntegrationManager
 */
class SDKIntegrationManager {
    #pluginState;
    #isInitialized = false;
    #sdkNamespace = 'r7code';
    // no legacy alias in first release

    /**
     * Configuration for SDK libraries
     * @private
     */
    #config = {
        basePath: null, // Will be calculated in constructor
        defaultLibrary: 'dataProxy.js',
        namespace: 'SliderDataSDK',
        useLocalStorage: false // Can be enabled later for user configuration
    };

    // Vendor manifest (loaded at runtime)
    #manifest = { version: 1, vendors: [] };

    /**
     * @param {PluginState} pluginState - Plugin state instance
     */
    constructor(pluginState) {
        this.#pluginState = pluginState;

        // Calculate absolute path to plugin's vendor directory
        // Based on: modules/sdk/sdk-loader.js (reference implementation)
        this.#config.basePath = this.#getPluginBasePath();
    }

    /**
     * Calculate absolute path to plugin's SDK vendor directory
     * @private
     * @returns {string} Absolute path like "/path/to/plugin/modules/sdk/vendor/"
     */
    #getPluginBasePath() {
        try {
            // Get plugin's full path from window.location.pathname
            // Example: /home/user/.../sdkjs-plugins/{uuid}/index.html
            const fullPath = window.location.pathname;
            const lastSlashIndex = fullPath.lastIndexOf('/');

            // Extract directory path (everything before last slash)
            const pluginDir = fullPath.substring(0, lastSlashIndex + 1);

            // Append SDK vendor path
            const vendorPath = pluginDir + 'modules/sdk/vendor/';

            console.log(`[SDKIntegrationManager] Calculated vendor path: ${vendorPath}`);
            return vendorPath;
        } catch (error) {
            console.error('[SDKIntegrationManager] Failed to calculate base path:', error);
            // Fallback to relative path (may not work)
            return './modules/sdk/vendor/';
        }
    }

    /**
     * Initialize SDK integration
     * Called from MacrosPluginController.initialize()
     */
    async initialize() {
        try {
            if (this.#isInitialized) {
                console.warn('[SDKIntegrationManager] Already initialized');
                return;
            }

            // ADR-084: allow disabling legacy SliderDataSDK integration entirely.
            const allowLegacy = typeof window !== 'undefined'
                ? !!window.ALLOW_LEGACY_SLIDERDATASDK
                : false;
            if (!allowLegacy) {
                this.#isInitialized = true;
                console.log('[SDKIntegrationManager] Skipping legacy SliderDataSDK initialization (ALLOW_LEGACY_SLIDERDATASDK=false)');
                return;
            }

            console.log('[SDKIntegrationManager] Initializing SliderDataSDK integration...');
            console.log(`[SDKIntegrationManager] Vendor base path: ${this.#config.basePath}`);

            // Step 1: Load manifest and verify files
            await this.#loadManifest();
            await this.#verifyLibraryFiles();

            // Step 2: Create namespace in parent window
            this.#createNamespace();

            // Step 2.5: Ensure vendor stubs exist before loading SDK (prevents fatal load errors when optional bundles are absent)
            this.#installVendorStubs();

            // Step 2.6: Install host bridge helpers for macros (non-Promise callbacks)
            this.#installHostBridge();

            // Step 2.8: Autoload vendors from manifest (host window, once)
            try {
                const host = this.#resolveTargetWindow();
                // Apply user overrides for autoload behavior
                let overrides = null;
                try { overrides = JSON.parse(localStorage.getItem('sdk_autoload_overrides') || 'null') } catch(_) { overrides = null }
                for (const v of this.#manifest.vendors) {
                    const shouldLoad = (overrides && typeof overrides[v.name] === 'boolean') ? !!overrides[v.name] : !!v.autoload;
                    if (shouldLoad && typeof host?.ensureSDKVendor === 'function') {
                        host.ensureSDKVendor(v.name, function(){}, function(e){ console.warn('[SDKIntegrationManager] autoload failed:', v.name, e?.message || e) });
                    }
                }
            } catch (e) { console.warn('[SDKIntegrationManager] Autoload phase warning:', e?.message || e) }

            // Step 3: Load default library (dataProxy.js aggregator)
            // Legacy SliderDataSDK aggregator disabled (ADR-084)
            // await this.#loadDefaultLibrary();

            this.#isInitialized = true;
            console.log('[SDKIntegrationManager] ✅ SDKIntegrationManager initialized (legacy SliderDataSDK disabled)');

        } catch (error) {
            console.error('[SDKIntegrationManager] ❌ Initialization failed:', error);
            // Non-blocking error - plugin can function without SDK
            this.#showError('SDK Initialization Error', error.message);
        }
    }

    /**
     * Expose host-level helpers for macros to load vendors without Promises
     * parent[0].ensureSDKVendor(name, onready, onerror)
     * parent[0].listSDKVendors() // mirrors manager when available
     * @private
     */
    #installHostBridge() {
        try {
            const parentWin = this.#resolveTargetWindow();
            const parentDoc = parentWin?.document;
            if (!parentWin || !parentDoc) return;

            const base = this.#config.basePath;
            const manifest = this.#manifest;

            const attachEnsure = (target) => {
                if (!target) return;
                if (typeof target.ensureSDKVendor === 'function') return;
                target.ensureSDKVendor = (name, onready, onerror) => {
                    try {
                        const v = manifest.vendors.find(x => x.name === name);
                        if (!v) { onerror && onerror(new Error('Unknown vendor: ' + name)); return; }
                        const file = v.wrapper || v.file;
                        const path = base + file;
                        // Quick present check
                        const present = (() => {
                            const g = parentWin;
                            return !!g[v.global];
                        })();
                        if (present) { onready && onready(); return; }

                        const id = 'sdk-bridge:' + file;
                        let tag = parentDoc.getElementById(id);
                        if (tag) { /* re-use existing tag */ }
                        else {
                            tag = parentDoc.createElement('script');
                            tag.id = id;
                            tag.type = 'text/javascript';
                            tag.src = path;
                            parentDoc.head.appendChild(tag);
                        }

                        // Listen for wrapper events where available
                        let evt = null;
                        if (file === 'sheetjs-wrapper.js') evt = 'sheetjs-wrapper-loaded';
                        else if (file === 'exceljs-wrapper.js') evt = 'exceljs-wrapper-loaded';
                        else if (file === 'alasql-wrapper.js') evt = 'alasql-wrapper-loaded';

                        if (evt) {
                            const done = () => { try { parentDoc.removeEventListener(evt, done, false) } catch(_){}; onready && onready(); };
                            try { parentDoc.addEventListener(evt, done, { once: true }) } catch(_){}
                            // Safety timeout
                            setTimeout(() => { try { parentDoc.removeEventListener(evt, done, false) } catch(_){}; onready && onready(); }, 2000);
                        } else {
                            const needGuard = !!(v.amd && v.amd.hideDuringLoad);
                            const keep = parentWin.define;
                            try { if (needGuard && keep && keep.amd) parentWin.define = undefined } catch(_){ }
                            setTimeout(() => {
                                try { parentWin.define = keep } catch(_){ }
                                onready && onready();
                            }, 50);
                        }
                    } catch (e) { onerror && onerror(e); }
                };
            };

            // Attach on host window and its aliases
            attachEnsure(parentWin);
            try { attachEnsure(parentWin.window); } catch (_) {}
            try { attachEnsure(parentWin.top); } catch (_) {}

            const attachList = (target) => {
                if (!target) return;
                if (typeof target.listSDKVendors === 'function') return;
                target.listSDKVendors = () => {
                    try { return this.listVendorLibraries(); } catch (_) { return []; }
                };
            };
            attachList(parentWin);
            try { attachList(parentWin.window); } catch (_) {}
            try { attachList(parentWin.top); } catch (_) {}
            const attachStatus = (target) => {
                if (!target) return;
                if (typeof target.getSDKStatus === 'function') return;
                target.getSDKStatus = () => {
                    try {
                        return {
                            vendors: this.listVendorLibraries(),
                            ensureEntry: 'ensureSDKVendor(name, onready, onerror)',
                            listEntry: 'listSDKVendors()',
                            hostWindow: 'top',
                            namespace: 'Common.r7code'
                        };
                    } catch (_) { return { vendors: [], ensureEntry: '', listEntry: '', hostWindow: 'top', namespace: 'Common.r7code' } }
                };
            };
            attachStatus(parentWin);
            try { attachStatus(parentWin.window); } catch (_) {}
            try { attachStatus(parentWin.top); } catch (_) {}

            // Expose via Common.R7ConsultLibs for convenience in macros
            try {
                const ns = parent.Common?.[this.#sdkNamespace] || parent.Common;
                if (ns && typeof ns.ensureVendor !== 'function') {
                    ns.ensureVendor = (name, onready, onerror) => {
                        try { (parentWin.ensureSDKVendor || ensureSDKVendor)?.(name, onready, onerror) } catch (e) { onerror && onerror(e) }
                    };
                }
                if (ns && typeof ns.listVendors !== 'function') {
                    ns.listVendors = () => { try { return (parentWin.listSDKVendors || []).call(parentWin) } catch(_) { return [] } };
                }
                if (ns && typeof ns.sdkStatus !== 'function') {
                    ns.sdkStatus = () => { try { return (parentWin.getSDKStatus) ? parentWin.getSDKStatus() : this.getSDKStatus() } catch(_) { return { vendors: [] } } };
                }
            } catch (_) {}
        } catch (_) { /* noop */ }
    }

    /**
     * Load vendor manifest from vendor folder
     * @private
     */
    async #loadManifest() {
        const url = this.#config.basePath + 'sdk.manifest.json';
        try {
            const resp = await fetch(url, { cache: 'no-store' });
            if (resp.ok) {
                const json = await resp.json();
                if (json && Array.isArray(json.vendors)) {
                    this.#manifest = json;
                    console.log('[SDKIntegrationManager] Manifest loaded:', this.#manifest);
                    return;
                }
            }
            console.warn('[SDKIntegrationManager] Manifest not found or invalid, using defaults');
        } catch (e) {
            console.warn('[SDKIntegrationManager] Failed to load manifest, using defaults:', e?.message || e);
        }
        // Defaults (safe baseline) – legacy SheetJS/AlaSQL removed (ADR-084)
        this.#manifest = {
            version: 1,
            vendors: [
                { name: 'ExcelJS', file: 'exceljs.bare.js', global: 'ExcelJS', amd: { hideDuringLoad: true }, dependsOn: [], autoload: false, wrapper: 'exceljs-wrapper.js', expose: { hostGlobal: true, namespace: 'Common.r7code', namespaceKey: 'ExcelJS' }, verify: { props: ['version'] } },
                { name: 'UserGUIHelper', file: 'userGUIHelper.js', global: 'UserGUIHelper', amd: { hideDuringLoad: false }, dependsOn: [], autoload: false, expose: { hostGlobal: true, namespace: 'Common.r7code', namespaceKey: 'UserGUIHelper' }, verify: { props: ['_version'] } }
            ]
        };
    }

    /**
     * Verify all vendor library files exist before loading
     * @private
     */
    async #verifyLibraryFiles() {
        console.log('[SDKIntegrationManager] Verifying vendor files...');
        const checks = [];
        for (const v of this.#manifest.vendors) {
            if (v.wrapper) checks.push({ name: v.wrapper, required: false });
            if (v.file) checks.push({ name: v.file, required: false });
        }
        const results = await Promise.all(checks.map(async (lib) => {
            const fullPath = this.#config.basePath + lib.name;
            try {
                const response = await fetch(fullPath, { method: 'HEAD' });
                const exists = response.ok;
                if (exists) console.log(`  ✅ ${lib.name} - Found`);
                else if (lib.required) console.error(`  ❌ ${lib.name} - REQUIRED but NOT FOUND (${response.status})`);
                else console.warn(`  ⚠️ ${lib.name} - Not found (optional, ${response.status})`);
                return { ...lib, exists };
            } catch (error) {
                console.log(`  ⚠️ ${lib.name} - Check failed: ${error.message}`);
                return { ...lib, exists: false };
            }
        }));
        const missingRequired = results.filter(r => r.required && !r.exists);
        if (missingRequired.length > 0) throw new Error(`Required vendor files not found: ${missingRequired.map(r => r.name).join(', ')}`);
        console.log(`[SDKIntegrationManager] Verification complete: ${results.filter(r=>r.exists).length}/${results.length} files available`);
    }

    /**
     * Create parent.Common.r7code namespace
     * @private
     */
    #createNamespace() {
        try {
            // Ensure parent.Common exists
            if (typeof parent === 'undefined' || !parent) {
                throw new Error('parent window not available');
            }

            if (!parent.Common) {
                parent.Common = {};
            }

            // Only create if doesn't exist (defensive check)
            if (!parent.Common[this.#sdkNamespace]) {
                parent.Common[this.#sdkNamespace] = this.#createBaseNamespace();
                console.log('[SDKIntegrationManager] Created namespace: parent.Common.' + this.#sdkNamespace);
            } else {
                console.log('[SDKIntegrationManager] Namespace already exists, reusing');
            }
            // No legacy alias in first release
        } catch (error) {
            throw new Error(`Failed to create namespace: ${error.message}`);
        }
    }

    /**
     * Create base r7code object structure
     * @private
     * @description
     * ADR-084: This namespace is the stable host SDK surface.
     * We expose only high-level facades here (WASM data service and
     * document export API), not internal implementation details.
     */
    #createBaseNamespace() {
        return {
            // Metadata about loaded SDK-style plugins/vendors
            plugins: [],
            listPlugins() {
                return this.plugins;
            },
            about() {
                return 'r7code host SDK namespace (WASM data service + helpers)';
            },
            license: 'All rights reserved. http://r7-consult.ru',
            version: '3.0.0-wasm-sdk', // Track integration version

            // ADR-084/085: WASM SQLite data service facades (populated by wasm-data-service.js / macro-data-service.js)
            // These are intentionally shallow facades, not full backend internals.
            R7DataService: null,
            MacroDataService: null,
            DocumentExportAPI: null
        };
    }

    /**
     * Install a defensive ExcelJS stub in the parent window prior to loading vendor libraries.
     * Prevents SliderDataSDK from aborting when exceljs.bare.js fails to expose the global.
     * The real library (when available) will overwrite this stub automatically.
     * @private
     */
    #resolveTargetWindow() {
        try {
            if (typeof parent !== 'undefined' && parent && parent[0]) {
                return parent[0];
            }
            if (typeof window !== 'undefined') {
                return window.parent || window;
            }
        } catch (_) {}
        return null;
    }

    #installVendorStubs() {
        try {
            const targetWindow = this.#resolveTargetWindow();

            if (!targetWindow) {
                console.warn('[SDKIntegrationManager] ExcelJS stub skipped: target window unavailable');
                return;
            }

            const ensureStub = (globalName, factory, description) => {
                const existing = targetWindow[globalName];
                if (existing && !existing.__isStub) {
                    console.log(`[SDKIntegrationManager] ${globalName} already present – stub not required`);
                    return;
                }
                targetWindow[globalName] = factory();
                targetWindow[globalName].__isStub = true;
                console.warn(`[SDKIntegrationManager] Installed ${description} stub – real library not yet available`);
            };

            ensureStub('ExcelJS', () => {
                const stubError = (method) => {
                    const message = `[ExcelJS Stub] Method ${method} is not implemented in stubbed environment`;
                    console.warn(message);
                    throw new Error(message);
                };

                class StubWorksheet {
                    constructor(name = 'Sheet1') {
                        this.name = name;
                    }
                }

                class StubWorkbook {
                    constructor() {
                        this.creator = 'ExcelJS-stub';
                        this.created = new Date();
                        this.modified = new Date();
                        this.worksheets = [];
                    }

                    addWorksheet(name) {
                        const sheet = new StubWorksheet(name);
                        this.worksheets.push(sheet);
                        return sheet;
                    }

                    getWorksheet(indexOrName) {
                        if (typeof indexOrName === 'number') {
                            return this.worksheets[indexOrName] || null;
                        }
                        return this.worksheets.find(ws => ws.name === indexOrName) || null;
                    }

                    removeWorksheet(identifier) {
                        const worksheet = this.getWorksheet(identifier);
                        if (!worksheet) return;
                        this.worksheets = this.worksheets.filter(ws => ws !== worksheet);
                    }

                    get xlsx() {
                        return {
                            writeBuffer: async () => stubError('Workbook.xlsx.writeBuffer'),
                            read: async () => stubError('Workbook.xlsx.read')
                        };
                    }
                }

                const stub = {
                    version: '0.0.0-stub',
                    Workbook: StubWorkbook,
                    Worksheet: StubWorksheet,
                    stream: {
                        xlsx: {
                            WorkbookWriter: class {
                                constructor() {
                                    stubError('WorkbookWriter constructor');
                                }
                            }
                        }
                    }
                };

                Object.defineProperty(stub, 'createWorkbook', {
                    value: () => new StubWorkbook(),
                    configurable: true,
                    enumerable: false,
                    writable: false
                });

                return stub;
            }, 'ExcelJS');

        } catch (error) {
            console.warn('[SDKIntegrationManager] Failed to install vendor stubs:', error);
        }
    }

    /**
     * Install a defensive AlaSQL stub in the parent window prior to loading vendor libraries.
     * Prevents SliderDataSDK from aborting when alasql.js fails to expose the global.
     * The real library (when available) will overwrite this stub automatically.
     * TASK-090: Same UMD pattern fix as TASK-089 ExcelJS
     * @private
     */
    #installAlaSQLStub() {
        try {
            const targetWindow = this.#resolveTargetWindow();

            if (!targetWindow) {
                console.warn('[SDKIntegrationManager] AlaSQL stub skipped: target window unavailable');
                return;
            }

            if (typeof targetWindow.alasql !== 'undefined' && targetWindow.alasql !== null) {
                console.log('[SDKIntegrationManager] alasql already present – stub not required');
                return;
            }

            const stubError = (method) => {
                const message = `[AlaSQL Stub] Method ${method} is not implemented in stubbed environment`;
                console.warn(message);
                throw new Error(message);
            };

            // Minimal AlaSQL stub with common API methods
            const stub = function(sql, params, callback) {
                stubError('alasql()');
            };

            // Add common AlaSQL methods as stub properties
            stub.promise = function(sql, params) {
                return Promise.reject(new Error('[AlaSQL Stub] promise() not implemented in stubbed environment'));
            };

            stub.exec = function(sql, params) {
                stubError('exec');
            };

            stub.parse = function(sql) {
                stubError('parse');
            };

            stub.compile = function(sql) {
                stubError('compile');
            };

            stub.databases = {};
            stub.tables = {};
            stub.options = {};
            stub.fn = {};
            stub.aggr = {};
            stub.utils = {};

            // Metadata
            stub.__isStub = true;
            stub.version = '0.0.0-stub';

            targetWindow.alasql = stub;
            console.warn('[SDKIntegrationManager] Installed AlaSQL stub – real library not yet available');
        } catch (error) {
            console.warn('[SDKIntegrationManager] Failed to install AlaSQL stub:', error);
        }
    }

    /**
     * Load default SliderDataSDK library (dataProxy.js aggregator)
     * @private
     */
    async #loadDefaultLibrary() {
        const libraryName = 'SliderDataSDK';
        const libraryPath = `${this.#config.basePath}${this.#config.defaultLibrary}`;

        console.log(`[SDKIntegrationManager] Loading ${libraryName} from ${libraryPath}`);

        try {
            await this.#loadLibrary(libraryName, libraryName, libraryPath);
            console.log(`[SDKIntegrationManager] ✅ ${libraryName} loaded successfully`);
        } catch (error) {
            throw new Error(`Failed to load ${libraryName}: ${error.message}`);
        }
    }

    /**
     * Load single library dynamically
     * @private
     * @param {string} name - Display name for logging
     * @param {string} globalName - Global object name to check
     * @param {string} scriptPath - Path to script file
     */
    async #loadLibrary(name, globalName, scriptPath) {
        return new Promise((resolve, reject) => {
            try {
                // Check if parent window accessible
                if (typeof parent === 'undefined' || !parent || !parent[0] || !parent[0].document) {
                    reject(new Error('Parent document not accessible'));
                    return;
                }

                const parentDoc = parent[0].document;
                const namespace = parent.Common[this.#sdkNamespace];

                // Clean up existing library if present
                if (parent[0][globalName]) {
                    console.log(`[SDKIntegrationManager] Existing ${globalName} found, attempting cleanup`);

                    try {
                        // Try to delete existing property
                        delete parent[0][globalName];
                        console.log(`[SDKIntegrationManager] Successfully removed existing ${globalName}`);
                    } catch (deleteError) {
                        // If property is non-configurable, deletion will fail
                        // This is OK - the script will overwrite it when loaded
                        console.warn(`[SDKIntegrationManager] Cannot delete ${globalName} (non-configurable), will overwrite:`, deleteError.message);
                    }

                    // Remove from plugins registry (regardless of delete success)
                    const idx = namespace.plugins.findIndex(p => p.plugin === globalName);
                    if (idx >= 0) {
                        namespace.plugins.splice(idx, 1);
                    }
                }

                // Remove existing script tag to allow reload
                const existingScript = parentDoc.querySelector(`script[src="${scriptPath}"]`);
                if (existingScript) {
                    existingScript.parentNode.removeChild(existingScript);
                }

                // Create and inject new script element
                const scriptElement = parentDoc.createElement('script');
                scriptElement.type = 'text/javascript';
                scriptElement.src = scriptPath;

                scriptElement.onload = () => {
                    console.log(`[SDKIntegrationManager] Script loaded: ${scriptPath}`);

                    const attachLibrary = () => {
                        if (parent[0][globalName]) {
                            namespace[name] = parent[0][globalName];
                            // Provide a friendly global alias if vendor name differs from global
                            try {
                                if (name && globalName && name !== globalName && typeof parent[0][name] === 'undefined') {
                                    parent[0][name] = parent[0][globalName];
                                }
                            } catch (_) {}
                            namespace.plugins.push({
                                plugin: globalName,
                                load: true,
                                timestamp: Date.now()
                            });
                            console.log(`[SDKIntegrationManager] ✅ ${name} attached to namespace`);
                            resolve();
                            return true;
                        }
                        return false;
                    };

                    // Wait for jQuery ready if available (library may need DOM)
                    const afterDomReady = () => {
                        // Immediate attempt
                        if (attachLibrary()) return;

                        // Wrapper-aware fallback (some wrappers load the real lib after wrapper onload)
                        let wrapperEvent = null;
                        if (scriptPath.endsWith('sheetjs-wrapper.js')) wrapperEvent = 'sheetjs-wrapper-loaded';
                        else if (scriptPath.endsWith('alasql-wrapper.js')) wrapperEvent = 'alasql-wrapper-loaded';
                        else if (scriptPath.endsWith('exceljs-wrapper.js')) wrapperEvent = 'exceljs-wrapper-loaded';

                        if (wrapperEvent) {
                            const onWrapper = (ev) => {
                                try { parentDoc.removeEventListener(wrapperEvent, onWrapper, false) } catch (_) {}
                                // Attempt attach/mapping after wrapper reports loaded
                                if (!attachLibrary()) {
                                    // last grace period (poll once after a tick)
                                    setTimeout(() => {
                                        if (!attachLibrary()) {
                                            reject(new Error(`Global object ${globalName} not found after ${wrapperEvent}`));
                                        }
                                    }, 50);
                                }
                            };
                            // Listen in parent document where the event is dispatched
                            try { parentDoc.addEventListener(wrapperEvent, onWrapper, { once: true }) } catch (_) {}
                            // Also add a timeout safety net
                            setTimeout(() => {
                                try { parentDoc.removeEventListener(wrapperEvent, onWrapper, false) } catch (_) {}
                                if (!attachLibrary()) {
                                    reject(new Error(`Timed out waiting for ${wrapperEvent}`));
                                }
                            }, 2000);
                            return;
                        }

                        // Non-wrapper path: give a short grace period to allow UMD execution
                        setTimeout(() => {
                            if (!attachLibrary()) {
                                reject(new Error(`Global object ${globalName} not found after load`));
                            }
                        }, 0);
                    };

                    if (typeof $ !== 'undefined') $(document).ready(afterDomReady); else afterDomReady();
                };

                scriptElement.onerror = () => {
                    const errorMsg = `Failed to load script: ${scriptPath}`;
                    console.error(`[SDKIntegrationManager] ❌ ${errorMsg}`);
                    reject(new Error(errorMsg));
                };

                // Inject script into parent document head
                parentDoc.head.appendChild(scriptElement);
                console.log(`[SDKIntegrationManager] Script tag injected: ${scriptPath}`);

            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * Load additional vendor library on-demand
     * @public
     * @param {string} libraryName - Name of library ('SheetJS', 'ExcelJS', 'AlaSQL', etc.)
     * @returns {Promise<void>}
     */
    async loadVendorLibrary(libraryName) {
        const v = this.#manifest.vendors.find(x => x.name === libraryName);
        if (!v) throw new Error(`Unknown library: ${libraryName}`);
        const file = v.wrapper || v.file;
        const scriptPath = `${this.#config.basePath}${file}`;
        await this.#loadLibrary(v.name, v.global, scriptPath);
    }

    /**
     * Returns a consolidated SDK status object with vendor list and entrypoint hints.
     * @public
     * @returns {{vendors:Array, ensureEntry:string, listEntry:string, hostWindow:string, namespace:string}}
     */
    getSDKStatus() {
        const all = this.listVendorLibraries()
        const filtered = Array.isArray(all)
          ? all.filter(v => {
              const name = String(v && v.name ? v.name : '').toLowerCase()
              return name !== 'sheetjs' && name !== 'alasql' && name !== 'exceljs'
            })
          : []
        return {
          vendors: filtered,
          ensureEntry: 'ensureSDKVendor(name, onready, onerror)',
          listEntry: 'listSDKVendors()',
          hostWindow: 'top',
          namespace: 'Common.r7code'
        }
    }

    /**
     * Returns diagnostic information about known SDK vendors and proxies.
     * @public
     * @returns {Array<{name:string, present:boolean, source:'parent'|'window'|'namespace'|null, version:string|null}>}
     */
    listVendorLibraries() {
        const out = []
        const parentWin = (typeof parent !== 'undefined' && parent && parent[0]) ? parent[0] : null
        const ns = (typeof parent !== 'undefined' && parent?.Common?.[this.#sdkNamespace]) ? parent.Common[this.#sdkNamespace] : null
        let overrides = null
        try { overrides = JSON.parse(localStorage.getItem('sdk_autoload_overrides') || 'null') } catch (_) { overrides = null }
        for (const v of this.#manifest.vendors) {
            const key = v.global
            let obj = null, source = null, version = null
            if (parentWin && typeof parentWin[key] !== 'undefined') { obj = parentWin[key]; source = 'parent' }
            else if (ns && (typeof ns[v.name] !== 'undefined' || typeof ns[key] !== 'undefined')) { obj = ns[v.name] || ns[key]; source = 'namespace' }
            else if (typeof window !== 'undefined' && typeof window[key] !== 'undefined') { obj = window[key]; source = 'window' }
            try { if (obj && v.verify && Array.isArray(v.verify.props)) version = v.verify.props.includes('version') ? (obj.version || null) : (obj._version || null) } catch(_) {}
            const autoloadDefault = !!v.autoload
            const hasOverride = overrides && Object.prototype.hasOwnProperty.call(overrides, v.name)
            const autoloadEffective = hasOverride ? !!overrides[v.name] : autoloadDefault
            out.push({ name: v.name, present: !!obj, source: obj ? source : null, version, autoloadDefault, autoloadEffective })
        }
        return out
    }

    /** Ensure a specific library is loaded and registered. */
    async ensureLibrary(name) {
        try {
            if (this.isLibraryAvailable(name)) return true
            await this.loadVendorLibrary(name)
            return this.isLibraryAvailable(name)
        } catch (e) {
            console.error('[SDKIntegrationManager] ensureLibrary failed:', name, e)
            return false
        }
    }

    /**
     * Checks if a specific SDK library is available.
     * @public
     * @param {string} libraryName - One of: ExcelJS, UserGUIHelper (legacy namespaces may still exist)
     * @returns {boolean}
     */
    isLibraryAvailable(libraryName) {
        const list = this.listVendorLibraries()
        const found = list.find(x => x.name.toLowerCase() === String(libraryName || '').toLowerCase())
        return !!(found && found.present)
    }

    /**
     * Lists entries from Common.R7ConsultLibs.plugins (as registered by loaders)
     * @public
     * @returns {Array}
     */
    listNamespacePlugins() {
        try {
            return parent?.Common?.[this.#sdkNamespace]?.plugins || []
        } catch (_) {
            return []
        }
    }

    /**
     * Get SDK status for debugging
     * @public
     * @returns {Object} Status information
     */
	getStatus() {
		try {
			const namespace = parent?.Common?.[this.#sdkNamespace];
			return {
				initialized: this.#isInitialized,
                namespaceExists: !!namespace,
                loadedPlugins: namespace?.plugins || [],
                availableObjects: namespace ? Object.keys(namespace).filter(k => typeof namespace[k] === 'object') : []
            };
        } catch (error) {
            return {
                initialized: this.#isInitialized,
                error: error.message
            };
        }
    }

    /**
     * Show user-friendly error message
     * @private
     */
    #showError(title, message) {
        try {
            // Use OnlyOffice API if available
            if (typeof parent !== 'undefined' && parent.Common?.UI?.alert) {
                parent.Common.UI.alert({
                    title: title,
                    msg: message,
                    width: "auto",
                    closable: true
                });
            } else {
                console.error(`[SDKIntegrationManager] ${title}: ${message}`);
            }
        } catch (err) {
            console.error(`[SDKIntegrationManager] ${title}: ${message}`);
        }
    }

    /**
     * Releases references and clears injected namespaces on shutdown.
     * @public
     */
    dispose() {
        this.#isInitialized = false;
        try {
            if (typeof parent !== 'undefined' && parent?.Common && parent.Common[this.#sdkNamespace]) {
                delete parent.Common[this.#sdkNamespace];
            }
        } catch (error) {
            console.warn('[SDKIntegrationManager] Failed to clear parent namespace during dispose', error);
        }
        this.#pluginState = null;
    }
}

// Export for use in main controller
if (typeof window !== 'undefined') {
    window.SDKIntegrationManager = SDKIntegrationManager;
    // Convenience helpers for console/manual checks
    if (typeof window.listSDKVendors !== 'function') {
        window.listSDKVendors = function() {
            try { return window.sdkIntegrationManager?.listVendorLibraries?.() || [] } catch (_) { return [] }
        }
    }
    if (typeof window.isSDKLibAvailable !== 'function') {
        window.isSDKLibAvailable = function(name) {
            try { return !!window.sdkIntegrationManager?.isLibraryAvailable?.(name) } catch (_) { return false }
        }
    }
}

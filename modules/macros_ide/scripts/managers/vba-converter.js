/**
 * ADR References:
 * - ADR-009-ai-vba-converter
 * - ADR-031-plugin-vba-import-conversion
 * - ADR-055-vba-extractor-wasm-integration
 *
 * # TASK-051: VBA Conversion Service - Phase 2
 *
 * VBA to JavaScript Converter with AI-powered and rule-based strategies
 *
 * This module provides comprehensive VBA macro conversion capabilities
 * with multiple strategies (AI, rule-based, hybrid) and security validation.
 *
 * External Dependencies:
 * - AIProvider: AI integration for intelligent conversion
 * - Storage: Conversation history storage
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/guides/coding_standards.md
 * - AI Engine Integration: modules/macros_ide/scripts/ai/ai-provider.js
 *
 * @task_id TASK-051
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-13: Created by Dev-Agent - TASK-051: Phase 2 VBA Conversion Service
 */

// =============================================================================
// 1. RULES CATALOG RESOLUTION
// =============================================================================

// Resolve the shared VBA→JS rules catalog. In the browser it is provided by
// modules/macros_ide/scripts/managers/vba-conversion-rules.js via the global
// VBA_CONVERSION_RULES variable. In Node/Jest it is exported via CommonJS and
// required here when available.
let VBA_RULES = null
try {
  if (typeof globalThis !== 'undefined' && Array.isArray(globalThis.VBA_CONVERSION_RULES)) {
    VBA_RULES = globalThis.VBA_CONVERSION_RULES
  } else if (typeof window !== 'undefined' && Array.isArray(window.VBA_CONVERSION_RULES)) {
    VBA_RULES = window.VBA_CONVERSION_RULES
  } else if (typeof module !== 'undefined' && module.exports) {
    try {
      const catalog = require('./vba-conversion-rules.js')
      if (catalog && Array.isArray(catalog.VBA_RULES)) {
        VBA_RULES = catalog.VBA_RULES
      }
    } catch (_) {}
  }
} catch (_) {}

// =============================================================================
// 2. OPTIONAL AST EMITTER RESOLUTION
// =============================================================================

// JsEmitter is an optional helper that turns a VBA IR/AST into JavaScript.
// In the browser it is provided by vba-js-emitter.js via the global
// VBAJsEmitter constructor. In Node/Jest it is exported via CommonJS and
// required here when available.
let VBA_JS_EMITTER = null
try {
  if (typeof globalThis !== 'undefined' && typeof globalThis.VBAJsEmitter === 'function') {
    VBA_JS_EMITTER = globalThis.VBAJsEmitter
  } else if (typeof window !== 'undefined' && typeof window.VBAJsEmitter === 'function') {
    VBA_JS_EMITTER = window.VBAJsEmitter
  } else if (typeof module !== 'undefined' && module.exports) {
    try {
      const emitterModule = require('./vba-js-emitter.js')
      if (emitterModule && typeof emitterModule.JsEmitter === 'function') {
        VBA_JS_EMITTER = emitterModule.JsEmitter
      }
    } catch (_) {}
  }
} catch (_) {}

// =============================================================================
// 3. MAIN CONVERTER CLASS
// =============================================================================

/**
 * @typedef {Object} VbaAstStatement
 * @property {string} type
 * @property {string} [text]
 * @property {string} [raw]
 * @property {string} [value]
 * @property {string} [valueKind]
 * @property {string} [address]
 * @property {string} [name]
 * @property {string} [asType]
 * @property {string} [condition]
 * @property {string} [from]
 * @property {string} [to]
 */

/**
 * @typedef {Object} VbaProcedure
 * @property {string} name
 * @property {'sub'|'function'} kind
 * @property {Array<VbaAstStatement>} body
 */

/**
 * @typedef {Object} VbaModule
 * @property {string} name
 * @property {Array<VbaProcedure>} procedures
 */

/**
 * @typedef {Object} VbaIrRoot
 * @property {Array<VbaModule>} modules
 */

/**
 * VBA to JavaScript Converter
 * Supports AI-powered and rule-based conversion strategies
 */
class VBAConverter {
    // Dev-only flags for experiments (do not rely on these in production logic)
    static DEBUG_RULES = false;
    static DEBUG_AST = false;
    static USE_AST_EXPERIMENTAL = false;
    #aiProvider;
    #storage;
    #sanitizer;
    #validator;

    constructor(config) {
        this.#aiProvider = config.provider;
        this.#storage = config.storage;
        this.#sanitizer = new VBASanitizer();
        this.#validator = new JavaScriptValidator();
    }

    /**
     * Convert VBA code to JavaScript
     * @param {string} vbaCode - VBA code to convert
     * @param {Object} options - Conversion options
     * @param {string} options.strategy - 'ai', 'rules', or 'hybrid' (default: 'hybrid')
     * @param {boolean} options.sanitize - Enable security scanning (default: true)
     * @param {boolean} options.validate - Enable syntax validation (default: true)
     * @returns {Promise<Object>} Conversion result
     */
    async convert(vbaCode, options = {}) {
        try {
            // Optional: build a minimal IR/AST snapshot for dev inspection and
            // experimental AST-based conversion (see ADR-074 / TASK-140).
            let ir = null;
            try {
                if (VBAConverter.DEBUG_AST === true || VBAConverter.USE_AST_EXPERIMENTAL === true) {
                    ir = this.#buildIR(vbaCode);
                    if (VBAConverter.DEBUG_AST === true && typeof console !== 'undefined' && console.debug) {
                        console.debug('[VBAConverter] IR snapshot', ir);
                    }
                }
            } catch (_) {}

            // 1. Sanitize input
            const sanitizeResult = this.#sanitizer.sanitize(vbaCode);
            if (!sanitizeResult.safe && options.sanitize !== false) {
                return {
                    success: false,
                    error: `Potentially malicious VBA detected: ${sanitizeResult.reason}`,
                    warnings: sanitizeResult.warnings
                };
            }

            const conversionWarnings = Array.isArray(sanitizeResult.warnings)
                ? sanitizeResult.warnings.slice()
                : [];

            // 2. Select strategy
            const strategy = options.strategy || 'hybrid';
            let convertedCode;
            let usedStrategy;
            const rulesUsage = [];
            let backend = 'regex';

            if (strategy === 'ai' || strategy === 'hybrid') {
                try {
                    convertedCode = await this.#convertWithAI(vbaCode);
                    usedStrategy = 'ai';
                } catch (error) {
                    if (strategy === 'hybrid') {
                        console.warn('AI conversion failed, falling back to rules:', error);
                        convertedCode = this.#convertWithRules(vbaCode, rulesUsage);
                        usedStrategy = 'rules-fallback';
                        backend = 'regex';
                    } else {
                        throw error;
                    }
                }
            } else {
                const preferAst = (VBAConverter.USE_AST_EXPERIMENTAL === true && ir) || this.#shouldUseAstByDefault(ir);
                if (preferAst && ir) {
                    convertedCode = this.#convertWithAst(ir, rulesUsage, conversionWarnings);
                    usedStrategy = 'rules';
                    backend = 'ast';
                } else {
                    convertedCode = this.#convertWithRules(vbaCode, rulesUsage);
                    usedStrategy = 'rules';
                    backend = 'regex';
                }
            }

            // 3. Validate output
            if (options.validate !== false) {
                const validation = this.#validator.validate(convertedCode);
                if (!validation.valid) {
                    return {
                        success: false,
                        error: `Generated JavaScript is invalid: ${validation.error}`,
                        code: convertedCode,
                        metadata: { strategy: usedStrategy }
                    };
                }
            }

            // 4. Return result
            const metadata = {
                strategy: usedStrategy,
                warnings: conversionWarnings,
                valid: true,
                backend: backend
            };
            if (rulesUsage.length) {
                metadata.rules = rulesUsage;
            }

            return {
                success: true,
                code: convertedCode,
                metadata
            };

        } catch (error) {
            console.error('VBA conversion error:', error);
            return {
                success: false,
                error: error.message || 'Unknown conversion error'
            };
        }
    }

    /**
     * DEV-ONLY: expose IR builder for debugging in DevTools.
     * This is not used by production flows but is handy while
     * evolving the AST backend.
     *
     * @param {string} vbaCode
     * @returns {VbaIrRoot}
     */
    __debugBuildIR(vbaCode) {
        return this.#buildIR(vbaCode);
    }

    #forEachProcedureWithBody(ir, callback) {
        if (!ir || !Array.isArray(ir.modules) || !ir.modules.length) {
            return;
        }
        const visitor = typeof callback === 'function' ? callback : null;
        if (!visitor) {
            return;
        }
        ir.modules.forEach((mod) => {
            if (!mod || !Array.isArray(mod.procedures)) return;
            mod.procedures.forEach((proc) => {
                if (!proc || !Array.isArray(proc.body)) return;
                visitor(proc, mod);
            });
        });
    }

    /**
     * Decide whether to prefer the AST backend by default for rules-only
     * conversions in developer builds. We only opt in when:
     * - Running in a browser with localStorage.developerMode === 'true'.
     * - The IR contains only "simple" statement types that the emitter
     *   handles explicitly (MsgBox, RangeAssignment, Declaration, Comment)
     *   plus optional blank lines.
     *
     * @private
     * @param {VbaIrRoot|null} ir
     * @returns {boolean}
     */
    #shouldUseAstByDefault(ir) {
        try {
            if (typeof window === 'undefined' || !window.localStorage) {
                return false;
            }
        } catch (_) {
            return false;
        }

        let isDeveloperMode = false;
        try {
            isDeveloperMode = window.localStorage.getItem('developerMode') === 'true';
        } catch (_) {
            isDeveloperMode = false;
        }
        if (!isDeveloperMode) {
            return false;
        }

        if (!ir || !Array.isArray(ir.modules) || !ir.modules.length) {
            return false;
        }

        const allowedTypes = ['MsgBox', 'RangeAssignment', 'Declaration', 'Comment'];
        let hasBody = false;
        let simple = true;

        this.#forEachProcedureWithBody(ir, (proc) => {
            proc.body.forEach((stmt) => {
                if (!stmt) return;
                hasBody = true;
                const type = (stmt.type || '').toString();
                if (type === 'Unknown') {
                    const raw = typeof stmt.raw === 'string' ? stmt.raw.trim() : '';
                    if (raw) {
                        simple = false;
                    }
                    return;
                }
                if (allowedTypes.indexOf(type) === -1) {
                    simple = false;
                }
            });
        });

        if (!hasBody) {
            return false;
        }

        return simple;
    }

    /**
     * Build a minimal internal representation (IR) of the VBA code for
     * experimentation with AST-based conversion. This is intentionally
     * shallow and best-effort; complex constructs fall back to "Unknown".
     *
     * @private
     * @param {string} vbaCode
     * @returns {VbaIrRoot}
     */
    #buildIR(vbaCode) {
        const text = typeof vbaCode === 'string' ? vbaCode : '';
        const lines = text.split(/\r?\n/);
        const modules = [];
        let currentModule = { name: 'Module1', procedures: [] };
        let currentProc = null;

        const flushProc = () => {
            if (currentProc) {
                currentModule.procedures.push(currentProc);
                currentProc = null;
            }
        };

        const procHeaderRegex = /^(Sub|Function)\s+(\w+)\s*\(/i;

        lines.forEach((rawLine) => {
            const raw = typeof rawLine === 'string' ? rawLine : '';
            const line = raw.trim();

            const headerMatch = line.match(procHeaderRegex);
            if (headerMatch) {
                flushProc();
                const kind = headerMatch[1].toLowerCase() === 'sub' ? 'sub' : 'function';
                const name = headerMatch[2];
                currentProc = { name, kind, body: [] };
                return;
            }

            if (/^\s*End\s+(Sub|Function)\b/i.test(line)) {
                flushProc();
                return;
            }

            if (!currentProc) {
                // Outside of any procedure – ignore for now.
                return;
            }

            // Empty lines: keep as no-op Unknown nodes to preserve
            // approximate line structure.
            if (!line) {
                currentProc.body.push({
                    type: 'Unknown',
                    text: '',
                    raw
                });
                return;
            }

            // Comments
            if (/^\s*'/i.test(raw)) {
                const content = raw.replace(/^\s*'/, '');
                currentProc.body.push({
                    type: 'Comment',
                    text: content.trim(),
                    raw
                });
                return;
            }

            // MsgBox statements
            if (/^\s*MsgBox\b/i.test(raw)) {
                let value = '';
                let valueKind = 'expression';
                const literalMatch = raw.match(/^\s*MsgBox\s+"([^"]*)"\s*$/i);
                if (literalMatch) {
                    value = literalMatch[1];
                    valueKind = 'string';
                } else {
                    const exprMatch = raw.match(/^\s*MsgBox\s+(.+)\s*$/i);
                    if (exprMatch) {
                        value = exprMatch[1].trim();
                    }
                }
                currentProc.body.push({
                    type: 'MsgBox',
                    text: line,
                    raw,
                    value,
                    valueKind
                });
                return;
            }

            // Range("A1").Value = 42 style assignments
            const rangeAssign = raw.match(/^\s*Range\("([^"]+)"\)\.Value\s*=\s*(.+)$/i);
            if (rangeAssign) {
                currentProc.body.push({
                    type: 'RangeAssignment',
                    text: line,
                    raw,
                    address: rangeAssign[1],
                    value: rangeAssign[2].trim()
                });
                return;
            }

            // Dim declarations
            const dimMatch = raw.match(/^\s*Dim\s+(\w+)\s+As\s+([\w\.]+)/i);
            if (dimMatch) {
                currentProc.body.push({
                    type: 'Declaration',
                    text: line,
                    raw,
                    name: dimMatch[1],
                    asType: dimMatch[2]
                });
                return;
            }

            // Simple For loops (header only; body remains a flat sequence)
            const forMatch = raw.match(/^\s*For\s+(\w+)\s*=\s*([^ ]+)\s+To\s+([^ ]+)/i);
            if (forMatch) {
                currentProc.body.push({
                    type: 'ForLoop',
                    text: line,
                    raw,
                    variable: forMatch[1],
                    from: forMatch[2],
                    to: forMatch[3]
                });
                return;
            }

            if (/^\s*Next\b/i.test(raw)) {
                currentProc.body.push({
                    type: 'ForNext',
                    text: line,
                    raw
                });
                return;
            }

            // Simple If / ElseIf / Else / End If markers. For now we do not
            // build full nested trees; this is enough for basic analysis and
            // future emitter rules.
            const ifMatch = raw.match(/^\s*If\s+(.+)\s+Then\s*$/i);
            if (ifMatch) {
                currentProc.body.push({
                    type: 'If',
                    text: line,
                    raw,
                    condition: ifMatch[1].trim()
                });
                return;
            }

            const elseIfMatch = raw.match(/^\s*ElseIf\s+(.+)\s+Then\s*$/i);
            if (elseIfMatch) {
                currentProc.body.push({
                    type: 'ElseIf',
                    text: line,
                    raw,
                    condition: elseIfMatch[1].trim()
                });
                return;
            }

            if (/^\s*Else\s*$/i.test(raw)) {
                currentProc.body.push({
                    type: 'Else',
                    text: line,
                    raw
                });
                return;
            }

            if (/^\s*End\s+If\b/i.test(raw)) {
                currentProc.body.push({
                    type: 'EndIf',
                    text: line,
                    raw
                });
                return;
            }

            // Generic assignment (x = y)
            if (/^\s*\w+\s*=\s*/.test(raw)) {
                currentProc.body.push({
                    type: 'Assignment',
                    text: line,
                    raw
                });
                return;
            }

            // Fallback: unknown statement, preserve raw text.
            currentProc.body.push({
                type: 'Unknown',
                text: line,
                raw
            });
        });

        flushProc();
        modules.push(currentModule);

        return { modules };
    }

    /**
     * Convert using AI provider
     * @private
     * @param {string} vbaCode - VBA code to convert
     * @returns {Promise<string>} Converted JavaScript code
     */
    async #convertWithAI(vbaCode) {
        const prompt = this.#getVBAToJavaScriptPrompt(vbaCode);

        const messages = [
            {
                role: 'system',
                content: 'You are a VBA to JavaScript conversion expert specializing in OnlyOffice Builder API.'
            },
            {
                role: 'user',
                content: prompt
            }
        ];

        const response = await this.#aiProvider.sendMessage(messages);

        if (response.error) {
            throw new Error(`AI conversion failed: ${response.error}`);
        }

        // Extract code from response
        let code = response.content || response.text || '';

        // Remove markdown code blocks
        code = code.replace(/```javascript\n?/g, '');
        code = code.replace(/```js\n?/g, '');
        code = code.replace(/```\n?/g, '');

        // Trim whitespace
        code = code.trim();

        return code;
    }

    /**
     * Get conversion prompt for AI
     * @private
     * @param {string} vbaCode - VBA code to convert
     * @returns {string} Formatted prompt
     */
    #getVBAToJavaScriptPrompt(vbaCode) {
        return `Convert the following VBA macro code to OnlyOffice Builder API JavaScript.

**Requirements**:
1. Maintain exact logic and behavior from VBA code
2. Convert VBA API calls to OnlyOffice Builder API equivalents:
   - Range("A1").Value = X → Api.GetActiveSheet().GetRange("A1").SetValue(X)
   - Worksheets("Sheet1") → Api.GetSheet("Sheet1")
   - ActiveCell → Api.GetActiveSheet().GetActiveCell()
   - Cells(row, col) → Api.GetActiveSheet().GetRange(...).GetCells(row, col)
3. Preserve all business logic (loops, conditions, calculations)
4. Add brief comments explaining complex conversions
5. Return ONLY the converted JavaScript code, no explanations

**VBA Code**:
\`\`\`vba
${vbaCode}
\`\`\`

Return only the JavaScript code.`;
    }

    /**
     * Convert using rule-based pattern matching
     * @private
     * @param {string} vbaCode - VBA code to convert
     * @param {Array<{id:string,hits:number}>} [rulesUsage] - Optional usage summary collector
     * @returns {string} Converted JavaScript code
     */
    #convertWithRules(vbaCode, rulesUsage) {
        let jsCode = vbaCode;

        // Apply VBA to JS pattern mappings (see ADR-074, ADR-075 and
        // TASK-139-rule-based-vba-to-js-conversion-and-ast-migration-project-plan.md).
        // Rules are defined in the shared catalog (vba-conversion-rules.js)
        // and exposed via the VBA_RULES variable resolved at module load.
        const patterns = Array.isArray(VBA_RULES) ? VBA_RULES : [];

        const usage = Array.isArray(rulesUsage) ? rulesUsage : null;

        patterns.forEach((rule) => {
            let hits = 0;
            try {
                const match = jsCode.match(rule.pattern);
                hits = match ? match.length : 0;
            } catch (_) {
                hits = 0;
            }
            try {
                jsCode = jsCode.replace(rule.pattern, rule.replacement);
            } catch (_) {}
            if (usage && hits > 0) {
                usage.push({ id: rule.id, hits });
            }
        });

        // Normalise any duplicate ActiveSheet injections that can occur when
        // overlapping rules (e.g. range + ActiveSheet) both fire on the same
        // line. This keeps the output closer to the intended
        // Api.GetActiveSheet().GetRange(...) shape.
        try {
            jsCode = jsCode.replace(
                /Api\.GetApi\.GetActiveSheet\(\)\(\)\.GetRange/g,
                'Api.GetActiveSheet().GetRange'
            );
        } catch (_) {}

        return jsCode;
    }

    /**
     * Experimental: Convert using a minimal AST/IR representation.
     *
     * NOTE: This implementation currently reuses the rule-based backend and
     * exists primarily to validate the IR shape and routing. It may diverge
     * from #convertWithRules in future iterations.
     *
     * @private
     * @param {{modules:Array}} ir - Internal representation from #buildIR
     * @param {Array<{id:string,hits:number}>} [rulesUsage]
     * @param {Array<string>} [warningSink] - Optional array to append warnings
     * @returns {string} Converted JavaScript code
     */
    #convertWithAst(ir, rulesUsage, warningSink) {
        const usage = Array.isArray(rulesUsage) ? rulesUsage : null;

        const fallbackToRegex = (reason) => {
            if (Array.isArray(warningSink)) {
                let message = 'AST backend unavailable, fell back to regex backend for this conversion';
                if (reason === 'error') {
                    message = 'AST backend error, fell back to regex backend for this conversion';
                }
                if (warningSink.indexOf(message) === -1) {
                    warningSink.push(message);
                }
            }

            if (!ir || !Array.isArray(ir.modules) || !ir.modules.length) {
                return this.#convertWithRules('', rulesUsage);
            }

            const lines = [];
            this.#forEachProcedureWithBody(ir, (proc) => {
                const headerKind = proc.kind === 'function' ? 'Function' : 'Sub';
                const headerName = proc.name || 'Procedure';
                lines.push(`${headerKind} ${headerName}()`);
                proc.body.forEach((stmt) => {
                    if (!stmt || typeof stmt.text !== 'string') return;
                    lines.push(stmt.text);
                });
                lines.push(`End ${headerKind}`);
            });

            const reconstructed = lines.join('\n');
            return this.#convertWithRules(reconstructed, rulesUsage);
        };

        if (!ir || !Array.isArray(ir.modules) || !ir.modules.length || !VBA_JS_EMITTER) {
            return fallbackToRegex('no-emitter');
        }

        try {
            const patterns = Array.isArray(VBA_RULES) ? VBA_RULES : [];
            const EmitterCtor = VBA_JS_EMITTER;
            const emitter = new EmitterCtor(patterns, usage);
            const modules = Array.isArray(ir.modules) ? ir.modules : [];
            const out = [];

            modules.forEach((mod) => {
                const fragment = emitter.emitModule(mod);
                if (fragment && typeof fragment === 'string' && fragment.trim()) {
                    out.push(fragment);
                }
            });

            return out.join('\n\n');
        } catch (error) {
            try {
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn('[VBAConverter] AST backend failed, falling back to regex', error);
                }
            } catch (_) {}
            return fallbackToRegex('error');
        }
    }
}

// =============================================================================
// 2. SECURITY SANITIZER
// =============================================================================

/**
 * VBA Code Sanitizer
 * Detects potentially malicious VBA patterns
 */
class VBASanitizer {
    /**
     * Sanitize VBA code and detect malicious patterns
     * @param {string} vbaCode - VBA code to analyze
     * @returns {Object} Sanitization result
     * @returns {boolean} result.safe - True if code is safe
     * @returns {string} result.reason - Reason if unsafe
     * @returns {Array<string>} result.warnings - List of warnings
     */
    sanitize(vbaCode) {
        const warnings = [];
        let safe = true;
        let reason = '';

        // Check for malicious patterns
        const maliciousPatterns = [
            { pattern: /Shell\s*\(/i, description: 'Shell command execution', severity: 'high' },
            { pattern: /CreateObject\s*\(\s*["']WScript\.Shell["']\s*\)/i, description: 'WScript.Shell creation', severity: 'high' },
            { pattern: /CreateObject\s*\(\s*["']Scripting\.FileSystemObject["']\s*\)/i, description: 'File system access', severity: 'medium' },
            { pattern: /Execute\s*\(/i, description: 'Dynamic code execution', severity: 'high' },
            { pattern: /Eval\s*\(/i, description: 'Expression evaluation', severity: 'high' }
        ];

        maliciousPatterns.forEach(({ pattern, description, severity }) => {
            if (pattern.test(vbaCode)) {
                if (severity === 'high') {
                    safe = false;
                    reason = description;
                }
                warnings.push(`${severity.toUpperCase()}: ${description}`);
            }
        });

        return { safe, reason, warnings };
    }
}

// =============================================================================
// 3. JAVASCRIPT VALIDATOR
// =============================================================================

/**
 * JavaScript Code Validator
 * Validates generated JavaScript syntax
 */
class JavaScriptValidator {
    /**
     * Validate JavaScript code syntax
     * @param {string} jsCode - JavaScript code to validate
     * @returns {Object} Validation result
     * @returns {boolean} result.valid - True if valid JavaScript
     * @returns {string} result.error - Error message if invalid
     */
    validate(jsCode) {
        try {
            // Syntax check using Function constructor
            new Function(jsCode);
            return { valid: true };
        } catch (error) {
            return {
                valid: false,
                error: error.message
            };
        }
    }
}

// =============================================================================
// 4. MODULE EXPORTS (TESTING ONLY)
// =============================================================================

// Expose converter classes for Jest / Node-based tests without affecting
// browser runtime (module is undefined in the plugin environment).
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        VBAConverter,
        VBASanitizer,
        JavaScriptValidator
    };
}

// =============================================================================
// 4. MODULE EXPORTS
// =============================================================================

// Export for module usage
if (typeof window !== 'undefined') {
    window.VBAConverter = VBAConverter;
    window.VBASanitizer = VBASanitizer;
    window.JavaScriptValidator = JavaScriptValidator;
}

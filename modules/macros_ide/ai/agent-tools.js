(function () {
  /**
   * Agent tool registration for AI Sputnik.
   *
   * This module binds MacroWorkspace helpers into the shared agent core's
   * tool registry. It is safe to call multiple times.
   *
   * ADR References:
   * - ADR-065-agent-core-js-and-host-integration
   * - ADR-066-agentic-macro-conversion-and-debug-tools
   * - ADR-068-macro-text-search-ai-tool-and-panel
   */

  async function loadAgentCore () {
    return import('../../../src_agent/index.js')
  }

  function getMacroWorkspace () {
    return typeof window !== 'undefined' ? window.MacroWorkspace || null : null
  }

  function getPluginState () {
    return typeof window !== 'undefined' ? window.pluginState || null : null
  }

  async function registerMacroTools () {
    const core = await loadAgentCore()
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace) return

    const { registerTool } = core

    registerTool({
      name: 'list_macros',
      description: 'List available user macros in the current document.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false
      },
      isSafe: true,
      handler: function () {
        const items = macroWorkspace.listMacros()
        return { macros: items }
      }
    })

    registerTool({
      name: 'read_macro_source',
      description: 'Read JavaScript macro source by macro name.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' }
        },
        required: ['name'],
        additionalProperties: false
      },
      isSafe: true,
      handler: function ({ name }) {
        const macro = macroWorkspace.readMacroSourceByName(name)
        if (!macro) {
          return { name: name, code: '', exists: false }
        }
        return { name: macro.name, code: macro.code, exists: true }
      }
    })

    registerTool({
      name: 'macro_search',
      description: 'Search macros by text using VSCode-like options (regex, case, whole word).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          options: {
            type: 'object',
            properties: {
              isRegex: { type: 'boolean' },
              matchCase: { type: 'boolean' },
              matchWholeWord: { type: 'boolean' },
              includeExamples: { type: 'boolean' },
              limit: { type: 'number' }
            },
            additionalProperties: false
          }
        },
        required: ['query'],
        additionalProperties: false
      },
      isSafe: true,
      handler: function ({ query, options }) {
        const criteria = {
          query: typeof query === 'string' ? query : '',
          options: options && typeof options === 'object' ? options : {}
        }
        const payload = macroWorkspace.searchMacrosByText(criteria) || { results: [] }
        const results = Array.isArray(payload.results) ? payload.results : []
        const normalizer = (window.MacroSearchServiceHooks &&
          typeof window.MacroSearchServiceHooks.normalizeSearchResults === 'function')
          ? window.MacroSearchServiceHooks.normalizeSearchResults
          : function (items) { return Array.isArray(items) ? items : [] }
        const normalized = normalizer(results)
        return {
          results: normalized.map(function (item) {
            return {
              macroName: item.macroName || '',
              macroGuid: item.macroGuid || null,
              isExample: !!item.isExample,
              index: typeof item.macroIndex === 'number' ? item.macroIndex : null,
              matches: Array.isArray(item.matches) ? item.matches : []
            }
          })
        }
      }
    })

    registerTool({
      name: 'write_macro_source',
      description: 'Create or update a JavaScript macro with the given source.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          code: { type: 'string' }
        },
        required: ['name', 'code'],
        additionalProperties: false
      },
      isSafe: false,
      handler: async function ({ name, code }) {
        const result = await macroWorkspace.writeMacroSourceByName(name, code)
        return result
      }
    })

    // === Selection and sheet context tools ===

    core.registerTool({
      name: 'get_selection_summary',
      description: 'Describe the current selection (sheet, range and a small data sample).',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false
      },
      isSafe: true,
      handler: function () {
        return macroWorkspace.getSelectionSummary()
      }
    })

    core.registerTool({
      name: 'get_sheet_metadata',
      description: 'Return basic metadata for a sheet (rows, columns, named ranges).',
      parameters: {
        type: 'object',
        properties: {
          sheetName: { type: 'string' }
        },
        additionalProperties: false
      },
      isSafe: true,
      handler: function ({ sheetName } = {}) {
        return macroWorkspace.getSheetMetadata(sheetName)
      }
    })

    // === VBA risk analysis tool (rules-only) ===
    if (window.VBASanitizer) {
      const sanitizer = new window.VBASanitizer()

      core.registerTool({
        name: 'analyze_vba_risks',
        description: 'Analyze VBA code for risky operations (file I/O, shell, etc.).',
        parameters: {
          type: 'object',
          properties: {
            vbaCode: { type: 'string' }
          },
          required: ['vbaCode'],
          additionalProperties: false
        },
        isSafe: true,
        handler: function ({ vbaCode }) {
          const text = typeof vbaCode === 'string' ? vbaCode : ''
          const result = sanitizer.sanitize(text)

          let riskLevel = 'low'
          if (!result.safe) {
            riskLevel = 'high'
          } else if (Array.isArray(result.warnings) && result.warnings.length) {
            riskLevel = 'medium'
          }

          const issues = (result.warnings || []).map(function (w) {
            return {
              code: w.toLowerCase().includes('file') ? 'FS_WRITE' : 'VBA_WARNING',
              message: w,
              snippet: ''
            }
          })

          return {
            riskLevel,
            issues
          }
        }
      })
    }

    // === JavaScript macro validator tool ===
    if (window.JavaScriptValidator) {
      const validator = new window.JavaScriptValidator()

      core.registerTool({
        name: 'validate_js_macro',
        description: 'Validate JavaScript macro syntax using JavaScriptValidator.',
        parameters: {
          type: 'object',
          properties: {
            code: { type: 'string' }
          },
          required: ['code'],
          additionalProperties: false
        },
        isSafe: true,
        handler: function ({ code }) {
          const text = typeof code === 'string' ? code : ''
          const res = validator.validate(text)
          return {
            isValid: !!res.valid,
            errors: res.valid ? [] : [res.error || 'Unknown validation error'],
            warnings: []
          }
        }
      })
    }

    // === Conversion strategy suggestion tool ===
    if (window.VBASanitizer) {
      const sanitizer = new window.VBASanitizer()

      core.registerTool({
        name: 'suggest_conversion_strategy',
        description: 'Suggest rules / AI / hybrid strategy for VBA→JS conversion (low-risk → rules, long/complex → AI, risky → hybrid).',
        parameters: {
          type: 'object',
          properties: {
            vbaCode: { type: 'string' },
            metadata: { type: 'object' }
          },
          required: ['vbaCode'],
          additionalProperties: false
        },
        isSafe: true,
        handler: function ({ vbaCode, metadata }) {
          const text = typeof vbaCode === 'string' ? vbaCode : ''
          const result = sanitizer.sanitize(text)
          const lineCount = text ? text.split(/\r?\n/).length : 0

          let riskLevel = 'low'
          if (!result.safe) {
            riskLevel = 'high'
          } else if (Array.isArray(result.warnings) && result.warnings.length) {
            riskLevel = 'medium'
          }

          let strategy = 'rules'
          if (riskLevel === 'high') {
            strategy = 'hybrid'
          } else if (riskLevel === 'medium') {
            strategy = 'hybrid'
          } else if (lineCount > 200) {
            strategy = 'ai'
          }

          return {
            strategy,
            riskLevel,
            reasons: result.warnings || [],
            metadata: metadata || {}
          }
        }
      })
    }

    // === Extract VBA modules tool (uses imported macros) ===
    core.registerTool({
      name: 'extract_vba_modules',
      description: 'Return currently imported VBA modules from the document/workspace.',
      parameters: {
        type: 'object',
        properties: {
          fileId: { type: 'string' }
        },
        additionalProperties: false
      },
      isSafe: true,
      handler: function ({ fileId }) {
        const pluginState = getPluginState()
        if (!pluginState || typeof pluginState.getImportedMacrosByType !== 'function') {
          return {
            projectName: '',
            codePage: 65001,
            modules: []
          }
        }
        const documentVba = pluginState.getImportedMacrosByType('document-vba') || []
        const externalVba = pluginState.getImportedMacrosByType('external-vba') || []
        const all = documentVba.concat(externalVba)

        const modules = all
          .filter(function (m) {
            return m && m.hasSourceCode && typeof m.value === 'string'
          })
          .map(function (m) {
            return {
              name: m.name || '',
              source: m.value || '',
              hasSourceCode: !!(m.value && m.value.trim())
            }
          })

        return {
          projectName: fileId || 'CurrentDocument',
          codePage: 65001,
          modules
        }
      }
    })

    // === VBA→JS conversion tool (rules / AI / hybrid via VBAConverter) ===
    if (window.VBAConverter) {
      core.registerTool({
        name: 'convert_vba_to_onlyoffice_js',
        description: 'Convert a VBA macro into an OnlyOffice JavaScript macro using rules / AI / hybrid strategy.',
        parameters: {
          type: 'object',
          properties: {
            vbaCode: { type: 'string' },
            macroName: { type: 'string' },
            workbookContext: { type: 'object' },
            strategy: { type: 'string' }
          },
          required: ['vbaCode'],
          additionalProperties: false
        },
        isSafe: true,
        handler: async function ({ vbaCode, macroName, workbookContext, strategy }) {
          const text = typeof vbaCode === 'string' ? vbaCode : ''
          const name = typeof macroName === 'string' && macroName.trim() ? macroName.trim() : 'ConvertedMacro'

          // Normalise desired strategy
          const desired = typeof strategy === 'string' && strategy.trim()
            ? strategy.trim().toLowerCase()
            : 'rules'

          // Resolve AI provider for AI / hybrid strategies using existing
          // AIConfiguration and AIProviderFactory wiring. If anything fails,
          // we fall back to rules-only behaviour inside VBAConverter.
          let provider = {}
          let storage = null
          try {
            storage = typeof window !== 'undefined' ? window.AIStorage || null : null
            const config = typeof window !== 'undefined' ? window.AIConfiguration || null : null
            const factory = typeof window !== 'undefined' ? window.AIProviderFactory || null : null
            const providerId = config && typeof config.getDefaultProvider === 'function'
              ? config.getDefaultProvider()
              : 'openai'

            if (factory && typeof factory.createProvider === 'function') {
              // Let provider / AIProvider base resolve API keys via AIStorage.
              provider = factory.createProvider(providerId, {})
            }
          } catch (_) {
            provider = {}
          }

          const converter = new window.VBAConverter({
            provider,
            storage
          })

          const result = await converter.convert(text, {
            strategy: desired || 'rules',
            sanitize: true,
            // Let the pipeline decide how to handle invalid JS by running
            // validate_js_macro afterwards; do not drop potentially useful
            // code here.
            validate: false
          })

          const jsCode = (result && typeof result.code === 'string') ? result.code : ''
          const usedStrategy = (result && result.metadata && result.metadata.strategy) || desired || 'rules'

          if (!result || !jsCode) {
              return {
                macroName: name,
                jsCode: '',
                notes: [
                  result && result.error
                  ? String(result.error)
                  : 'Conversion failed (rules-only path).'
                ],
                metadata: {
                strategy: usedStrategy,
                  workbookContext: workbookContext || null
                }
              }
          }

          const notes = []
          if (result.metadata && Array.isArray(result.metadata.warnings) && result.metadata.warnings.length) {
            notes.push.apply(notes, result.metadata.warnings)
          }
          if (result.error) {
            notes.push(String(result.error))
          }

          return {
            macroName: name,
            jsCode,
            notes,
            metadata: {
              strategy: usedStrategy,
              workbookContext: workbookContext || null
            }
          }
        }
      })
    }

    // === Debug analysis tools (API usage, performance, coverage, linter) ===

    function getDebugPluginData (pluginId, globalFallback, methodName, fallbackValue, note) {
      try {
        const plugin = window.debugPluginsIntegration?.getPlugin?.(pluginId) || globalFallback
        if (plugin && typeof plugin[methodName] === 'function') {
          const value = plugin[methodName]()
          return value || fallbackValue
        }
      } catch (_) {}
      return { ...(fallbackValue || {}), ...(note ? { note } : {}) }
    }

    function registerDebugPluginTool (options) {
      const opts = options || {}
      core.registerTool({
        name: opts.name,
        description: opts.description,
        parameters: opts.parameters,
        isSafe: true,
        handler: function () {
          return getDebugPluginData(
            opts.pluginId,
            opts.globalFallback,
            opts.methodName,
            opts.fallbackValue,
            opts.note
          )
        }
      })
    }

    registerDebugPluginTool({
      name: 'debug_api_usage_inspector',
      description: 'Summarize OnlyOffice API usage for the current macro using the API Usage Inspector plugin.',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          language: { type: 'string' }
        },
        required: ['code'],
        additionalProperties: false
      },
      pluginId: 'api-usage-inspector',
      globalFallback: window.apiUsageInspectorPlugin,
      methodName: 'getMetrics',
      fallbackValue: {
        totalCalls: 0,
        uniqueAPIs: 0,
        topAPIs: [],
        categories: {},
        topPatterns: [],
        diversityScore: 0,
        insights: []
      },
      note: 'API Usage Inspector metrics unavailable (plugin disabled or not initialized).'
    })

    registerDebugPluginTool({
      name: 'debug_performance_estimation',
      description: 'Return performance estimation metrics for the current macro from the Performance Estimation plugin.',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string' }
        },
        required: ['code'],
        additionalProperties: false
      },
      pluginId: 'performance-estimation',
      globalFallback: window.performanceEstimationPlugin,
      methodName: 'getMetrics',
      fallbackValue: {
        totalEstimatedMs: 0,
        totalCalls: 0,
        averageMs: 0,
        complexityScore: 0,
        bottlenecks: [],
        byCostCategory: {},
        suggestions: [],
        grade: 'unknown'
      },
      note: 'Performance Estimation metrics unavailable (plugin disabled or not initialized).'
    })

    registerDebugPluginTool({
      name: 'debug_code_coverage_summary',
      description: 'Return code coverage metrics (API-call based) for the current macro from the coverage plugin.',
      parameters: {
        type: 'object',
        properties: {
          macroName: { type: 'string' }
        },
        additionalProperties: false
      },
      pluginId: 'code-coverage-highlighting',
      globalFallback: window.codeCoveragePlugin,
      methodName: 'getMetrics',
      fallbackValue: {
        totalLines: 0,
        coveredLines: 0,
        coveragePercent: 0,
        apiCalls: []
      },
      note: 'Code coverage metrics unavailable (plugin disabled or not initialized).'
    })

    registerDebugPluginTool({
      name: 'debug_best_practices_lint',
      description: 'Return best-practices linter issues for the current macro.',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          language: { type: 'string' }
        },
        required: ['code'],
        additionalProperties: false
      },
      pluginId: 'best-practices-linter',
      globalFallback: window.bestPracticesLinterPlugin,
      methodName: 'getResults',
      fallbackValue: {
        issues: [],
        summary: {}
      },
      note: 'Best-practices linter results unavailable (plugin disabled or not initialized).'
    })
  }

  if (typeof window !== 'undefined') {
    window.AgentTools = {
      registerMacroTools
    }
  }
})()

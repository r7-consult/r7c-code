(function(){
  let rulesPopup = null

  function openRulesPopup (macroName) {
    try {
      if (!document || !document.body) return
    } catch (_) {
      return
    }
    if (!rulesPopup) {
      const overlay = document.createElement('div')
      overlay.id = 'external-rules-conversion-popup-overlay'
      overlay.style.position = 'fixed'
      overlay.style.left = '0'
      overlay.style.top = '0'
      overlay.style.right = '0'
      overlay.style.bottom = '0'
      overlay.style.background = 'rgba(0,0,0,0.35)'
      overlay.style.display = 'flex'
      overlay.style.alignItems = 'center'
      overlay.style.justifyContent = 'center'
      overlay.style.zIndex = '9999'

      const panel = document.createElement('div')
      panel.className = 'external-rules-conversion-popup'
      panel.style.minWidth = '320px'
      panel.style.maxWidth = '480px'
      panel.style.background = '#1e1e1e'
      panel.style.color = '#f3f3f3'
      panel.style.borderRadius = '4px'
      panel.style.boxShadow = '0 4px 12px rgba(0,0,0,0.4)'
      panel.style.padding = '16px 20px'
      panel.style.fontFamily = 'var(--font-family, system-ui, sans-serif)'

      const titleEl = document.createElement('div')
      titleEl.className = 'external-rules-conversion-title'
      titleEl.style.fontWeight = 'bold'
      titleEl.style.marginBottom = '8px'
      titleEl.textContent = 'Rules-based conversion'

      const macroEl = document.createElement('div')
      macroEl.className = 'external-rules-conversion-macro'
      macroEl.style.fontSize = '12px'
      macroEl.style.opacity = '0.8'

      const messageEl = document.createElement('div')
      messageEl.className = 'external-rules-conversion-message'
      messageEl.style.marginTop = '8px'
      messageEl.style.whiteSpace = 'pre-wrap'
      messageEl.style.fontSize = '13px'

      const footer = document.createElement('div')
      footer.style.marginTop = '12px'
      footer.style.display = 'flex'
      footer.style.justifyContent = 'flex-end'
      const closeBtn = document.createElement('button')
      closeBtn.type = 'button'
      closeBtn.textContent = 'Close'
      closeBtn.style.padding = '4px 10px'
      closeBtn.style.border = 'none'
      closeBtn.style.borderRadius = '3px'
      closeBtn.style.cursor = 'pointer'
      closeBtn.style.fontSize = '12px'
      closeBtn.style.background = '#3c3c3c'
      closeBtn.style.color = '#f3f3f3'
      closeBtn.onclick = function () {
        closeRulesPopup()
      }
      footer.appendChild(closeBtn)

      panel.appendChild(titleEl)
      panel.appendChild(macroEl)
      panel.appendChild(messageEl)
      panel.appendChild(footer)
      overlay.appendChild(panel)

      rulesPopup = {
        overlay: overlay,
        titleEl: titleEl,
        macroEl: macroEl,
        messageEl: messageEl
      }
      document.body.appendChild(overlay)
    }

    rulesPopup.macroEl.textContent = macroName ? `Module: ${macroName}` : ''
    rulesPopup.messageEl.style.color = '#f3f3f3'
    rulesPopup.messageEl.textContent = 'Starting rules-based conversion…'
    rulesPopup.overlay.style.display = 'flex'
  }

  function updateRulesPopup (message, isError) {
    if (!rulesPopup) return
    rulesPopup.messageEl.textContent = message || ''
    rulesPopup.messageEl.style.color = isError ? '#f48771' : '#f3f3f3'
  }

  function closeRulesPopup () {
    if (!rulesPopup) return
    rulesPopup.overlay.style.display = 'none'
  }
  /**
   * ADR References:
   * - ADR-030-plugin-js-import-architecture
   * - ADR-031-plugin-vba-import-conversion
   */

  if (!window.Modules || !window.Modules.register) return

	  try {
	    if (window.__Plugin_externalScripts_registered) {
	      window.debug?.debug?.('Plugin:external-scripts', 'Module already registered, skipping duplicate bootstrap')
	      return
	    }
	    window.__Plugin_externalScripts_registered = true
	  } catch (_) {}

  // Ensure the agentic external VBA conversion helper exists in this plugin scope
  if (typeof window.convertExternalVBAModuleToMacroAgent !== 'function') {
    window.convertExternalVBAModuleToMacroAgent = async function (index) {
      try {
        // Always log the entry so right click → Convert is visible in logs,
        // even if we later fall back to the legacy translator.
        try {
          window.debug?.info?.('ExternalScripts', 'convertExternalVBAModuleToMacroAgent invoked', { index });
          window.LogService?.logInfo?.('ExternalScripts', 'agentic-convert-vba-click', { index });
          console.log('[ExternalScripts] Convert VBA to JS Macro (Agent) invoked', { index });
        } catch (_) {}

        const hasAgentJobs = !!(window.AgentJobs &&
          typeof window.AgentJobs.startJob === 'function' &&
          typeof window.AgentJobs.getJob === 'function');

        // If AgentJobs is not available in this build, fall back to the legacy
        // Translate to JavaScript path so the action still does something.
        if (!hasAgentJobs) {
          try {
            window.debug?.warn?.('ExternalScripts', 'AgentJobs not available, falling back to translateVBAToJS', { index });
            window.LogService?.logWarning?.('ExternalScripts', 'agentic-convert-vba-fallback-no-agentjobs', { index });
          } catch (_) {}
          if (typeof window.translateVBAToJS === 'function') {
            window.translateVBAToJS(index);
            return;
          }
          alert('AI agent jobs are not available and legacy translation is not available in this build. Please reload the plugin or enable developer mode.');
          return;
        }

        if (!window.pluginState) {
          try {
            window.debug?.warn?.('ExternalScripts', 'PluginState not initialized, cannot run agentic conversion', { index });
            window.LogService?.logWarning?.('ExternalScripts', 'agentic-convert-vba-missing-pluginstate', { index });
          } catch (_) {}
          alert('PluginState not initialized. Please reload the plugin.');
          return;
        }
        const externalVBA = window.pluginState.getImportedMacrosByType('external-vba');
        const macro = externalVBA && externalVBA[index];
        if (!macro) {
          try {
            window.debug?.warn?.('ExternalScripts', 'VBA module not found for agentic conversion', { index });
            window.LogService?.logWarning?.('ExternalScripts', 'agentic-convert-vba-missing-module', { index });
          } catch (_) {}
          alert('VBA module not found. Please refresh and try again.');
          return;
        }
        if (!macro.hasSourceCode || !macro.value || !macro.value.trim().length) {
          try {
            window.debug?.warn?.('ExternalScripts', 'VBA module has no source code for agentic conversion', { index, name: macro.name || null });
            window.LogService?.logWarning?.('ExternalScripts', 'agentic-convert-vba-empty-source', { index, name: macro.name || null });
          } catch (_) {}
          alert(`VBA module "${macro.name || 'Module'}" has no source code to convert.`);
          return;
        }
        const vbaCode = macro.value;
        const macroName = macro.name || 'ConvertedFromVBA';
        const confirmed = window.confirm(
          `Convert external VBA module "${macroName}" to a JS macro in My Macros using the agentic pipeline?`
        );
        if (!confirmed) return;

        try {
          window.debug?.info?.('ExternalScripts', 'Agentic external VBA conversion started', { index, macroName });
          window.LogService?.logInfo?.('ExternalScripts', 'agentic-convert-vba-start', { index, macroName });
          console.log('[ExternalScripts] Agentic external VBA conversion started', { index, macroName });
        } catch (_) {}

        const jobId = window.AgentJobs.startJob('convert-vba', {
          vbaCode,
          macroName,
          apply: true
        });

        const maxAttempts = 60;
        const delayMs = 500;
        let job = null;
        for (let i = 0; i < maxAttempts; i++) {
          try {
            job = window.AgentJobs.getJob(jobId);
          } catch (_) {
            job = null;
          }
          if (job && (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled')) {
            break;
          }
          // eslint-disable-next-line no-await-in-loop
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        if (!job) {
          alert('Agentic conversion job did not complete in time.');
          return;
        }
        if (job.status !== 'completed' || !job.result) {
          const message = job.error || 'Agentic conversion job failed.';
          alert(`Agentic conversion failed: ${message}`);
          return;
        }
        const result = job.result || {};
        if (!result.applied) {
          alert('Agentic conversion completed but the macro was not applied.');
          return;
        }

        try {
          await window.macroTreeManager?.updateMacrosMenu();
          window.refreshTreeSlot && window.refreshTreeSlot('external-scripts');
        } catch (_) {}

        try {
          const targetName = (result.conversion && result.conversion.macroName) || macroName;
          const macros = window.pluginState.getUserMacros ? window.pluginState.getUserMacros() : [];
          const idx = macros.findIndex((m) => m && m.name === targetName);
          if (idx >= 0 && window.onItemClick) {
            const m = macros[idx];
            if (m && m.guid) {
              window.onItemClick({ guid: m.guid, index: idx }, true);
            } else {
              window.onItemClick({ index: idx }, true);
            }
          }
        } catch (focusError) {
          window.debug?.warn('ExternalScripts', 'Failed to focus converted macro', { error: focusError?.message || String(focusError) });
        }
        alert('Agentic conversion completed. The JS macro has been created in My Macros.');
      } catch (error) {
        console.error('[ExternalScripts] Agentic external VBA conversion failed:', error);
        alert(`Agentic conversion failed: ${error.message || error}`);
      }
    }
  }

  // Rules-only conversion helper for external VBA modules
  if (typeof window.convertExternalVBAModuleByRules !== 'function') {
    window.convertExternalVBAModuleByRules = async function (index) {
      try {
        try {
          window.debug?.info?.('ExternalScripts', 'convertExternalVBAModuleByRules invoked', { index })
          window.LogService?.logInfo?.('ExternalScripts', 'rules-convert-vba-click', { index })
          console.log('[ExternalScripts] Convert to JS by Rules invoked', { index })
        } catch (_) {}

        if (!window.pluginState) {
          try {
            window.debug?.warn?.('ExternalScripts', 'PluginState not initialized, cannot run rules conversion', { index })
            window.LogService?.logWarning?.('ExternalScripts', 'rules-convert-vba-missing-pluginstate', { index })
          } catch (_) {}
          alert('PluginState not initialized. Please reload the plugin.')
          return
        }

        const externalVBA = window.pluginState.getImportedMacrosByType
          ? window.pluginState.getImportedMacrosByType('external-vba') || []
          : []
        const macro = externalVBA && externalVBA[index]
        if (!macro) {
          try {
            window.debug?.warn?.('ExternalScripts', 'VBA module not found for rules conversion', { index })
            window.LogService?.logWarning?.('ExternalScripts', 'rules-convert-vba-missing-module', { index })
          } catch (_) {}
          alert('VBA module not found. Please refresh and try again.')
          return
        }
        if (!macro.hasSourceCode || !macro.value || !macro.value.trim().length) {
          try {
            window.debug?.warn?.('ExternalScripts', 'VBA module has no source code for rules conversion', { index, name: macro.name || null })
            window.LogService?.logWarning?.('ExternalScripts', 'rules-convert-vba-empty-source', { index, name: macro.name || null })
          } catch (_) {}
          alert(`VBA module "${macro.name || 'Module'}" has no source code to convert.`)
          return
        }

        if (!window.VBAConverter || typeof window.VBAConverter !== 'function') {
          try {
            window.debug?.warn?.('ExternalScripts', 'VBAConverter not available for rules conversion', { index })
            window.LogService?.logWarning?.('ExternalScripts', 'rules-convert-vba-missing-converter', { index })
          } catch (_) {}
          alert('Rules-based converter is not available in this build.')
          return
        }

        const vbaCode = macro.value
        const macroName = macro.name || 'ConvertedFromVBAByRules'

        try {
          window.debug?.info?.('ExternalScripts', 'Rules-based external VBA conversion started', { index, macroName })
          window.LogService?.logInfo?.('ExternalScripts', 'rules-convert-vba-start', { index, macroName })
          console.log('[ExternalScripts] Rules-based external VBA conversion started', { index, macroName })
        } catch (_) {}

        openRulesPopup(macroName)
        updateRulesPopup('Converting VBA to JS using rules-only backend…', false)

        let result
        try {
          const converter = new window.VBAConverter({
            provider: {},
            storage: window.AIStorage || null
          })
          result = await converter.convert(vbaCode, {
            strategy: 'rules',
            sanitize: true,
            validate: false
          })
        } catch (convError) {
          console.error('[ExternalScripts] Rules-based conversion threw', convError)
          try {
            updateRulesPopup(`Rules-based conversion failed: ${convError.message || convError}`, true)
          } catch (_) {}
          alert(`Rules-based conversion failed: ${convError.message || convError}`)
          closeRulesPopup()
          return
        }

        if (!result || !result.success || !result.code) {
          const message = result && result.error
            ? String(result.error)
            : 'Conversion failed (rules-only path).'
          try {
            window.debug?.warn?.('ExternalScripts', 'Rules-based conversion returned error', { index, macroName, message })
            window.LogService?.logWarning?.('ExternalScripts', 'rules-convert-vba-result-error', { index, macroName, message })
            updateRulesPopup(`Rules-based conversion failed: ${message}`, true)
          } catch (_) {}
          alert(`Rules-based conversion failed: ${message}`)
          closeRulesPopup()
          return
        }

        const jsCode = String(result.code)

        // Optional: run a best-effort JS validation, but do not block saving
        // the macro if validation fails. Instead, surface a warning to the
        // user so they can inspect and fix the code manually.
        let validationError = null
        try {
          if (window.JavaScriptValidator && typeof window.JavaScriptValidator === 'function') {
            const validator = new window.JavaScriptValidator()
            const check = validator.validate(jsCode)
            if (!check.valid) {
              validationError = check.error || 'Unknown validation error'
              try {
                window.debug?.warn?.('ExternalScripts', 'Rules-based JS validation reported error', { index, macroName, error: validationError })
                window.LogService?.logWarning?.('ExternalScripts', 'rules-convert-vba-js-validation-error', { index, macroName, error: validationError })
              } catch (_) {}
            }
          }
        } catch (_) {}

        const macroWorkspace = window.MacroWorkspace || null
        let applied = false
        if (macroWorkspace && typeof macroWorkspace.writeMacroSourceByName === 'function') {
          const writeResult = await macroWorkspace.writeMacroSourceByName(macroName, jsCode)
          applied = !!(writeResult && writeResult.status === 'ok')
        } else {
          try {
            window.debug?.warn?.('ExternalScripts', 'MacroWorkspace not available, cannot persist rules conversion', { index, macroName })
            window.LogService?.logWarning?.('ExternalScripts', 'rules-convert-vba-missing-macro-workspace', { index, macroName })
            updateRulesPopup('Rules-based conversion completed, but MacroWorkspace is not available to save the JS macro.', true)
          } catch (_) {}
        }

        if (!applied) {
          alert('Rules-based conversion completed but the JS macro could not be saved into My Macros.')
          closeRulesPopup()
          return
        }

        try {
          window.debug?.info?.('ExternalScripts', 'Rules-based external VBA conversion applied', { index, macroName, validationError: validationError || null })
          window.LogService?.logInfo?.('ExternalScripts', 'rules-convert-vba-applied', { index, macroName, validationError: validationError || null })
          console.log('[ExternalScripts] Rules-based external VBA conversion applied', { index, macroName, validationError: validationError || null })
        } catch (_) {}

        try {
          await window.macroTreeManager?.updateMacrosMenu()
          window.refreshTreeSlot && window.refreshTreeSlot('external-scripts')
        } catch (_) {}

        try {
          const macros = window.pluginState.getUserMacros ? window.pluginState.getUserMacros() : []
          const idx = macros.findIndex((m) => m && m.name === macroName)
          if (idx >= 0 && window.onItemClick) {
            const m = macros[idx]
            if (m && m.guid) {
              window.onItemClick({ guid: m.guid, index: idx }, true)
            } else {
              window.onItemClick({ index: idx }, true)
            }
          }
        } catch (focusError) {
          window.debug?.warn?.('ExternalScripts', 'Failed to focus rules-converted macro', { error: focusError?.message || String(focusError) })
        }

        if (validationError) {
          updateRulesPopup('Rules-based conversion completed and the JS macro has been created in My Macros, but the generated JavaScript may contain syntax issues.\n\n' + validationError + '\n\nPlease review and fix the macro manually before running it.', true)
        } else {
          updateRulesPopup('Rules-based conversion completed. The JS macro has been created in My Macros.', false)
        }
      } catch (error) {
        console.error('[ExternalScripts] Rules-based external VBA conversion failed:', error)
        try {
          updateRulesPopup(`Rules-based conversion failed: ${error.message || error}`, true)
        } catch (_) {}
      } finally {
        // Keep the popup visible so the user can read the final status,
        // but do not auto-close here. The user can dismiss it via Close.
      }
    }
  }

  window.Modules.register({
    id: 'external-scripts',
    label: 'External Scripts',
    icon: 'code',
    views: [{ id: 'external-scripts-sidebar', where: 'left-sidebar' }],
    resources: {
      scripts: ['views/sidebar.js'],
      styles: ['styles/module.css']
    },
    activate: function(ctx){},
    deactivate: function(){}
  });
})();

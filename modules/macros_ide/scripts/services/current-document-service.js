/**
 * @fileoverview CurrentDocumentAPI for OnlyOffice spreadsheet snapshots
 * @description Extracts the current document structure (sheets, values,
 *              formulas, active sheet index) using window.Asc.plugin.callCommand.
 *
 * Design references:
 * - .memory_bank/tmp/ONLYOFFICE_CURRENT_DOCUMENT_API.md
 * - adr/current/ADR-085-export-large-tables-to-document-from-wasm.md
 */

;(function () {
  'use strict'

  function hasOnlyOfficeApi () {
    return typeof window !== 'undefined' &&
      window.Asc &&
      window.Asc.plugin &&
      typeof window.Asc.plugin.callCommand === 'function'
  }

  function getLogService () {
    if (typeof window === 'undefined') return null
    return window.LogService || null
  }

  const LOG_TAG = 'CurrentDocumentAPI'
  const API_MISSING_MESSAGE = 'OnlyOffice plugin API not available'
  const API_MISSING_CODE = 'onlyoffice-api-missing'

  function toErrorMessage (error) {
    return error && error.message ? error.message : String(error)
  }

  function logInfoSafe (event, meta) {
    try {
      getLogService()?.logInfo(LOG_TAG, event, meta)
    } catch (_) {}
  }

  function logErrorSafe (event, meta) {
    try {
      getLogService()?.logError(LOG_TAG, event, meta)
    } catch (_) {}
  }

  function makeApiMissingResult () {
    return {
      ok: false,
      error: { message: API_MISSING_MESSAGE, code: API_MISSING_CODE }
    }
  }

  function resolveError (resolve, code, message) {
    resolve({
      ok: false,
      error: { message, code }
    })
  }

  function logAndResolveError (resolve, event, code, error, meta) {
    const message = toErrorMessage(error)
    logErrorSafe(event, Object.assign({ message }, meta || {}))
    resolveError(resolve, code, message)
  }

  function setAscScopeValue (key, value) {
    try {
      if (typeof window === 'undefined') return
      window.Asc = window.Asc || {}
      window.Asc.scope = window.Asc.scope || {}
      window.Asc.scope[key] = value
    } catch (_) {}
  }

  function clearAscScopeValue (key) {
    try {
      if (typeof window === 'undefined') return
      if (window.Asc && window.Asc.scope && Object.prototype.hasOwnProperty.call(window.Asc.scope, key)) {
        delete window.Asc.scope[key]
      }
    } catch (_) {}
  }

  function readResultKind (result) {
    return Array.isArray(result) ? result[0] : null
  }

  function parseNamedRangeRef (ref) {
    if (!ref || typeof ref !== 'string') return null
    const match = ref.match(/^'?(.+?)'?\s*!\s*\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/)
    if (!match) return null
    return {
      sheetName: match[1],
      beginCell: match[2] + match[3],
      endCell: match[4] && match[5] ? match[4] + match[5] : match[2] + match[3]
    }
  }

  function extractNamedRangeEntry (entry) {
    if (!entry) return null
    let name = ''
    let ref = ''
    if (Array.isArray(entry)) {
      name = entry[0] || ''
      ref = entry[1] || ''
    } else {
      name = entry.Name || entry.name || ''
      ref = entry.Ref || entry.ref || ''
    }
    if (!name || !ref) return null
    return { name, ref }
  }

  function normalizeNamedRanges (rawEntries, prefix) {
    const ranges = []
    if (!Array.isArray(rawEntries)) return ranges
    for (let i = 0; i < rawEntries.length; i++) {
      const pair = extractNamedRangeEntry(rawEntries[i])
      if (!pair) continue
      if (prefix && String(pair.name).indexOf(prefix) !== 0) continue
      const parsed = parseNamedRangeRef(pair.ref)
      ranges.push({
        name: pair.name,
        ref: pair.ref,
        sheetName: parsed && parsed.sheetName,
        beginCell: parsed && parsed.beginCell,
        endCell: parsed && parsed.endCell
      })
    }
    return ranges
  }

  function parseTextGridFromJson (rowsJson) {
    let rows = []
    try {
      rows = JSON.parse(rowsJson || '[]')
    } catch (_) {
      rows = []
    }
    if (!Array.isArray(rows)) rows = []
    const rowCount = rows.length
    const columnCount = rowCount > 0 && Array.isArray(rows[0]) ? rows[0].length : 0
    return { rows, rowCount, columnCount }
  }

  const CurrentDocumentService = {
    /**
     * Retrieves a snapshot of the current spreadsheet document.
     *
     * @param {string} [sourceId] Optional logical source identifier
     * @returns {Promise<{ok:boolean,snapshot?:Object,error?:Object}>}
     */
    async getSnapshot (sourceId) {
      if (!hasOnlyOfficeApi()) {
        logErrorSafe('getSnapshot:onlyoffice-api-missing', { sourceId: sourceId || null })
        return makeApiMissingResult()
      }

      return new Promise((resolve) => {
        try {
          logInfoSafe('getSnapshot:start', { sourceId: sourceId || null })

          window.Asc.plugin.callCommand(function () {
            try {
              var documentName = Api.asc_getDocumentName()
              var sheetsData = []
              var formulasData = []

              var sheets = Api.GetSheets()
              var activeSheet = Api.GetActiveSheet()

              for (var i = 0; i < sheets.length; i++) {
                var currentSheet = sheets[i]
                var sheetName = currentSheet.GetName()

                var usedRange = currentSheet.GetUsedRange()
                var address = usedRange.Address.replace(/\$/g, '')
                var valueRange = currentSheet.GetRange(address)
                var cellValues = valueRange.GetText()

                sheetsData.push([sheetName, cellValues])

                var sheet = Api.GetSheet(sheetName)
                var rangeWithFormulas = sheet.GetUsedRange()

                rangeWithFormulas.ForEach(function (range) {
                  var formula = range.GetFormula()
                  if (formula !== '' && formula.charAt(0) === '=') {
                    var cellAddress = range.GetAddress()
                    var formulaWithoutEquals = formula.substring(1).trim()
                    formulasData.push([sheetName, cellAddress, formulaWithoutEquals])
                  }
                })
              }

              var activeSheetIndex = activeSheet ? activeSheet.Index : 0
              sheetsData.push(activeSheetIndex)

              return [
                JSON.stringify(sheetsData),
                documentName,
                JSON.stringify(formulasData)
              ]
            } catch (error) {
              return ['[]', '', JSON.stringify([]), 'ERROR:' + (error && error.message ? error.message : String(error))]
            }
          }, false, false, function (result) {
            try {
              if (!result || !Array.isArray(result) || result.length < 3) {
                resolve({
                  ok: false,
                  error: { message: 'Invalid result from callCommand', code: 'invalid-result' }
                })
                return
              }

              var sheetsJson = result[0]
              var documentName = result[1]
              var formulasJson = result[2]

              var sheetsArray = []
              var formulasArray = []

              try {
                sheetsArray = JSON.parse(sheetsJson || '[]')
              } catch (_) {
                sheetsArray = []
              }

              try {
                formulasArray = JSON.parse(formulasJson || '[]')
              } catch (_) {
                formulasArray = []
              }

              var activeSheetIndex = 0
              if (sheetsArray.length > 0) {
                var last = sheetsArray[sheetsArray.length - 1]
                if (typeof last === 'number') {
                  activeSheetIndex = last
                  sheetsArray.pop()
                }
              }

              var formulasObject = {}
              formulasArray.forEach(function (entry) {
                if (!Array.isArray(entry) || entry.length < 3) return
                var sheetName = entry[0]
                var cellAddress = entry[1]
                var formula = entry[2]
                if (!formulasObject[sheetName]) {
                  formulasObject[sheetName] = {}
                }
                formulasObject[sheetName][cellAddress] = formula
              })

              var sheetNames = sheetsArray.map(function (sheet) {
                return sheet && sheet[0] ? sheet[0] : ''
              })

              var snapshot = {
                fileName: documentName || '',
                activeSheetIndex: Number(activeSheetIndex) || 0,
                sheets: sheetNames,
                data: sheetsArray,
                formulas: formulasObject,
                sourceId: sourceId || null
              }

              try {
                getLogService()?.logInfo('CurrentDocumentAPI', 'getSnapshot:complete', {
                  sheetCount: sheetNames.length,
                  activeSheetIndex: snapshot.activeSheetIndex
                })
              } catch (_) {}

              resolve({ ok: true, snapshot })
            } catch (error) {
              logAndResolveError(resolve, 'getSnapshot:parse-failed', 'snapshot-failed', error)
            }
          })
        } catch (error) {
          logAndResolveError(resolve, 'getSnapshot:callcommand-failed', 'callcommand-failed', error)
        }
      })
    },

    /**
     * Retrieves a snapshot of a single sheet's used range from the current workbook.
     *
     * @param {string} sheetName Target sheet name (optional; defaults to active sheet)
     * @returns {Promise<{ok:boolean,snapshot?:Object,error?:Object}>}
     */
    async getSheetSnapshot (sheetName) {
      if (!hasOnlyOfficeApi()) {
        return makeApiMissingResult()
      }

      const targetName = sheetName && String(sheetName).trim()

      return new Promise((resolve) => {
        try {
          setAscScopeValue('__currentWorkbookSheetName', targetName || null)

          window.Asc.plugin.callCommand(function () {
            try {
              var requested = null
              if (typeof Asc !== 'undefined' && Asc.scope && typeof Asc.scope.__currentWorkbookSheetName === 'string') {
                requested = Asc.scope.__currentWorkbookSheetName
              }

              var sheets = Api.GetSheets()
              var sheet = null
              var name = ''
              if (requested && sheets && sheets.length) {
                for (var i = 0; i < sheets.length; i++) {
                  var candidate = sheets[i]
                  if (candidate && candidate.GetName && candidate.GetName() === requested) {
                    sheet = candidate
                    name = requested
                    break
                  }
                }
              }
              if (!sheet) {
                sheet = Api.GetActiveSheet()
                if (sheet && sheet.GetName) {
                  name = sheet.GetName()
                }
              }
              if (!sheet) {
                return ['ERROR', 'Sheet not found']
              }

              var usedRange = sheet.GetUsedRange()
              if (!usedRange) {
                return ['EMPTY', name || '', '', '[]']
              }
              var address = usedRange.Address.replace(/\$/g, '')
              var valueRange = sheet.GetRange(address)
              var values = valueRange.GetText()

              var workbookName = Api.asc_getDocumentName ? Api.asc_getDocumentName() : ''

              return ['OK', workbookName || '', name || '', address, JSON.stringify(values)]
            } catch (error) {
              return ['ERROR', error && error.message ? error.message : String(error)]
            }
          }, false, false, function (result) {
            try {
              var kind = readResultKind(result)
              if (kind === 'ERROR') {
                var message = result && result[1] ? String(result[1]) : 'Unknown error'
                resolve({
                  ok: false,
                  error: { message, code: 'sheet-snapshot-failed' }
                })
                return
              }
              if (kind === 'EMPTY') {
                var emptySheetName = result[1] || (targetName || '')
                var emptyAddress = result[2] || ''
                resolve({
                  ok: true,
                  snapshot: {
                    fileName: '',
                    sheetName: emptySheetName,
                    address: emptyAddress,
                    rows: [],
                    rowCount: 0,
                    columnCount: 0
                  }
                })
                return
              }
              if (kind === 'OK') {
                var workbookName = result[1] || ''
                var sheetLabel = result[2] || (targetName || '')
                var addr = result[3] || ''
                var parsed = parseTextGridFromJson(result[4] || '[]')
                resolve({
                  ok: true,
                  snapshot: {
                    fileName: workbookName,
                    sheetName: sheetLabel,
                    address: addr,
                    rows: parsed.rows,
                    rowCount: parsed.rowCount,
                    columnCount: parsed.columnCount
                  }
                })
                return
              }
              resolve({
                ok: false,
                error: { message: 'Unexpected result from sheet snapshot', code: 'invalid-result' }
              })
            } catch (error) {
              resolve({
                ok: false,
                error: { message: error && error.message ? error.message : String(error), code: 'sheet-snapshot-failed' }
              })
            } finally {
              clearAscScopeValue('__currentWorkbookSheetName')
            }
          })
        } catch (error) {
          resolve({
            ok: false,
            error: { message: error && error.message ? error.message : String(error), code: 'sheet-snapshot-callcommand-failed' }
          })
        }
      })
    },

    /**
     * Lists sheet names in the current workbook without loading any data.
     *
     * @returns {Promise<{ok:boolean,sheets?:string[],error?:Object}>}
     */
    async listSheets () {
      if (!hasOnlyOfficeApi()) {
        return {
          ok: false,
          error: { message: 'OnlyOffice plugin API not available', code: 'onlyoffice-api-missing' }
        }
      }

      return new Promise((resolve) => {
        try {
          window.Asc.plugin.callCommand(function () {
            try {
              var sheets = typeof Api.GetSheets === 'function' ? Api.GetSheets() : null
              var names = []
              if (sheets && typeof sheets.length === 'number') {
                for (var i = 0; i < sheets.length; i++) {
                  var sheet = sheets[i]
                  var name = ''
                  try {
                    if (sheet && typeof sheet.GetName === 'function') {
                      name = sheet.GetName() || ''
                    }
                  } catch (_) {}
                  if (name) names.push(name)
                }
              }
              return JSON.stringify(names)
            } catch (error) {
              return 'ERROR:' + (error && error.message ? error.message : String(error))
            }
          }, false, false, function (res) {
            try {
              if (Array.isArray(res)) {
                var fromArray = res
                  .map(function (n) { return n == null ? '' : String(n) })
                  .filter(Boolean)
                resolve({ ok: true, sheets: fromArray })
                return
              }

              var text = typeof res === 'string' ? res : String(res || '')
              if (text.indexOf('ERROR:') === 0) {
                var message = text.slice(6) || 'Unknown error'
                resolve({
                  ok: false,
                  error: { message, code: 'list-sheets-failed' }
                })
                return
              }
              var names = []
              try {
                names = JSON.parse(text || '[]')
              } catch (_) {
                names = []
              }
              if (!Array.isArray(names)) {
                names = []
              }
              resolve({ ok: true, sheets: names })
            } catch (error) {
              resolve({
                ok: false,
                error: { message: error && error.message ? error.message : String(error), code: 'list-sheets-parse-failed' }
              })
            }
          })
        } catch (error) {
          resolve({
            ok: false,
            error: { message: error && error.message ? error.message : String(error), code: 'list-sheets-callcommand-failed' }
          })
        }
      })
    },

    /**
     * Lists defined names (named ranges) in the current workbook.
     * Uses Api.asc_getDefinedNames when available, falling back to
     * Api.GetAllDefNames for older hosts.
     *
     * @param {Object} [options]
     * @param {string} [options.prefix] Optional name prefix filter (e.g. "SQL_")
     * @returns {Promise<{ok:boolean,ranges?:Array<{name:string,ref:string,sheetName?:string,beginCell?:string,endCell?:string}>,error?:Object}>}
     */
    async listNamedRanges (options) {
      const prefix = options && typeof options.prefix === 'string'
        ? String(options.prefix)
        : null

      if (!hasOnlyOfficeApi()) {
        return makeApiMissingResult()
      }

      return new Promise((resolve) => {
        try {
          setAscScopeValue('__currentWorkbookNamedRangePrefix', prefix)

          window.Asc.plugin.callCommand(function () {
            try {
              var effectivePrefix = null
              try {
                if (typeof Asc !== 'undefined' && Asc.scope && typeof Asc.scope.__currentWorkbookNamedRangePrefix === 'string') {
                  effectivePrefix = Asc.scope.__currentWorkbookNamedRangePrefix
                }
              } catch (_) {}

              function pushRangeFromDef (acc, dn, prefixValue) {
                if (!dn) return
                var name = ''
                var ref = ''
                if (Array.isArray(dn)) {
                  try { name = dn[0] || '' } catch (_) {}
                  try { ref = dn[1] || '' } catch (_) {}
                } else {
                  try { name = dn.Name || dn.name || '' } catch (_) {}
                  try { ref = dn.Ref || dn.ref || '' } catch (_) {}
                }
                if (!name || !ref) return
                if (prefixValue && String(name).indexOf(prefixValue) !== 0) return
                acc.push([name, ref])
              }

              var ranges = []

              if (typeof Api.asc_getDefinedNames === 'function') {
                var defs = Api.asc_getDefinedNames()
                if (defs && typeof defs.length === 'number') {
                  for (var i = 0; i < defs.length; i++) {
                    pushRangeFromDef(ranges, defs[i], effectivePrefix)
                  }
                }
              } else if (typeof Api.GetAllDefNames === 'function') {
                var allDefs = Api.GetAllDefNames()
                if (allDefs && typeof allDefs.length === 'number') {
                  for (var j = 0; j < allDefs.length; j++) {
                    var item = allDefs[j]
                    if (!item) continue
                    var defObj = {
                      Name: (function () {
                        try {
                          return typeof item.GetName === 'function' ? (item.GetName() || '') : ''
                        } catch (_) {
                          return ''
                        }
                      })(),
                      Ref: (function () {
                        try {
                          if (typeof item.GetRef === 'function') {
                            return item.GetRef() || ''
                          }
                          if (typeof item.GetRange === 'function') {
                            var r = item.GetRange()
                            if (r && typeof r.GetAddress === 'function') {
                              return r.GetAddress() || ''
                            }
                          }
                        } catch (_) {}
                        return ''
                      })()
                    }
                    pushRangeFromDef(ranges, defObj, effectivePrefix)
                  }
                }
              }

              return JSON.stringify(ranges)
            } catch (error) {
              return 'ERROR:' + (error && error.message ? error.message : String(error))
            }
          }, false, false, function (res) {
            try {
              var rawType = Array.isArray(res) ? 'array' : (res === null ? 'null' : typeof res)
              var rawRanges = []

              // Some hosts may return the raw list (array) directly rather than
              // the JSON string produced by callCommand. Handle both shapes so
              // the sidebar remains robust across versions.
              if (Array.isArray(res)) {
                rawRanges = res
              } else {
                var text = typeof res === 'string' ? res : String(res || '')
                if (text.indexOf('ERROR:') === 0) {
                  var message = text.slice(6) || 'Unknown error'
                  resolveError(resolve, 'list-named-ranges-failed', message)
                  return
                }

                try {
                  rawRanges = JSON.parse(text || '[]')
                } catch (_) {
                  rawRanges = []
                }
                if (!Array.isArray(rawRanges)) rawRanges = []
              }

              var ranges = normalizeNamedRanges(rawRanges, prefix)

              try {
                logInfoSafe('listNamedRanges:complete', {
                  prefix,
                  rawType: rawType,
                  rawCount: Array.isArray(res) ? res.length : (Array.isArray(rawRanges) ? rawRanges.length : null),
                  rangesCount: Array.isArray(ranges) ? ranges.length : null,
                  sample: Array.isArray(ranges) ? ranges.slice(0, 3) : null
                })
              } catch (_) {}

              resolve({ ok: true, ranges })
            } catch (error) {
              resolve({
                ok: false,
                error: { message: error && error.message ? error.message : String(error), code: 'list-named-ranges-parse-failed' }
              })
            } finally {
              clearAscScopeValue('__currentWorkbookNamedRangePrefix')
            }
          })
        } catch (error) {
          resolve({
            ok: false,
            error: { message: error && error.message ? error.message : String(error), code: 'list-named-ranges-callcommand-failed' }
          })
        }
      })
    },

    /**
     * Retrieves a snapshot of a named range (DefName) from the current workbook.
     *
     * @param {string} rangeName Named range (DefName) to snapshot
     * @returns {Promise<{ok:boolean,snapshot?:Object,error?:Object}>}
     */
    async getNamedRangeSnapshot (rangeName) {
      const name = rangeName && String(rangeName).trim()
      if (!name) {
        return {
          ok: false,
          error: { message: 'Range name is required', code: 'invalid-args' }
        }
      }
      if (!hasOnlyOfficeApi()) {
        logErrorSafe('getNamedRangeSnapshot:onlyoffice-api-missing', { rangeName: name })
        return makeApiMissingResult()
      }

      return new Promise((resolve) => {
        try {
          setAscScopeValue('__currentWorkbookRangeName', name)

          try {
            logInfoSafe('getNamedRangeSnapshot:callCommand:start', { rangeName: name })
          } catch (_) {}

          window.Asc.plugin.callCommand(function () {
            try {
              var target = null
              if (typeof Asc !== 'undefined' && Asc.scope && typeof Asc.scope.__currentWorkbookRangeName === 'string') {
                target = Asc.scope.__currentWorkbookRangeName
              }
              if (!target) {
                return ['ERROR', 'Range name is required']
              }

              var hasGetDefName = typeof Api.GetDefName === 'function'
              var hasGetAllDefNames = typeof Api.GetAllDefNames === 'function'
              var def = null
              if (hasGetDefName) {
                def = Api.GetDefName(target)
              }

              // Fallback: iterate defined names if direct lookup fails.
              // This helps in cases where GetDefName is case-sensitive or
              // does not resolve sheet-scoped names consistently.
              var enumeratedCount = 0
              var matchedName = ''
              if (!def && hasGetAllDefNames) {
                try {
                  var allDefs = Api.GetAllDefNames()
                  var lowerTarget = String(target).toLowerCase()
                  if (allDefs && typeof allDefs.length === 'number') {
                    for (var i = 0; i < allDefs.length; i++) {
                      var item = allDefs[i]
                      if (!item || typeof item.GetName !== 'function') continue
                      var n = item.GetName()
                      if (!n) continue
                      enumeratedCount++
                      if (n === target || String(n).toLowerCase() === lowerTarget) {
                        def = item
                        matchedName = n
                        break
                      }
                    }
                  }
                } catch (e) {
                  // Ignore fallback errors and let the primary path handle it
                }
              }

              if (!def) {
                return ['ERROR', 'Named range not found: ' + target, JSON.stringify({
                  target: target,
                  hasGetDefName: hasGetDefName,
                  hasGetAllDefNames: hasGetAllDefNames,
                  enumeratedCount: enumeratedCount
                })]
              }

              var range = def.GetRefersToRange ? def.GetRefersToRange() : null
              if (!range) {
                return ['EMPTY', target, '', '', '[]']
              }

              var address = range.GetAddress().replace(/\$/g, '')
              var values = range.GetText()

              var sheetName = ''
              try {
                var addr = range.GetAddress()
                if (addr && addr.indexOf('!') !== -1) {
                  sheetName = addr.split('!')[0].replace(/\$/g, '')
                }
              } catch (_) {}

              var workbookName = Api.asc_getDocumentName ? Api.asc_getDocumentName() : ''

              return ['OK', workbookName || '', target, sheetName || '', address, JSON.stringify(values), JSON.stringify({
                target: target,
                resolvedName: def && def.GetName ? def.GetName() : target,
                hasGetDefName: hasGetDefName,
                hasGetAllDefNames: hasGetAllDefNames,
                enumeratedCount: enumeratedCount,
                matchedName: matchedName
              })]
            } catch (error) {
              return ['ERROR', error && error.message ? error.message : String(error)]
            }
          }, false, false, function (result) {
            try {
              var kind = readResultKind(result)
              var debugMeta = null
              try {
                if (Array.isArray(result) && typeof result[6] === 'string' && result[6]) {
                  debugMeta = JSON.parse(result[6])
                }
              } catch (_) {}

              if (kind === 'ERROR') {
                var message = result && result[1] ? String(result[1]) : 'Unknown error'
                try {
                  logErrorSafe('getNamedRangeSnapshot:error', {
                    rangeName: name,
                    message,
                    debug: debugMeta || null
                  })
                } catch (_) {}
                resolve({
                  ok: false,
                  error: { message, code: 'range-snapshot-failed' }
                })
                return
              }
              if (kind === 'EMPTY') {
                var rangeLabel = result[1] || name
                var emptySheet = result[2] || ''
                var emptyAddr = result[3] || ''
                try {
                  getLogService()?.logInfo('CurrentDocumentAPI', 'getNamedRangeSnapshot:empty', {
                    rangeName: name,
                    debug: debugMeta || null
                  })
                } catch (_) {}
                resolve({
                  ok: true,
                  snapshot: {
                    fileName: '',
                    rangeName: rangeLabel,
                    sheetName: emptySheet,
                    address: emptyAddr,
                    rows: [],
                    rowCount: 0,
                    columnCount: 0
                  }
                })
                return
              }
              if (kind === 'OK') {
                var workbookName = result[1] || ''
                var defLabel = result[2] || name
                var sheetLabel = result[3] || ''
                var addr = result[4] || ''
                var parsed = parseTextGridFromJson(result[5] || '[]')
                try {
                  logInfoSafe('getNamedRangeSnapshot:ok', {
                    rangeName: name,
                    sheetName: sheetLabel,
                    address: addr,
                    rowCount: parsed.rowCount,
                    columnCount: parsed.columnCount,
                    debug: debugMeta || null
                  })
                } catch (_) {}
                resolve({
                  ok: true,
                  snapshot: {
                    fileName: workbookName,
                    rangeName: defLabel,
                    sheetName: sheetLabel,
                    address: addr,
                    rows: parsed.rows,
                    rowCount: parsed.rowCount,
                    columnCount: parsed.columnCount
                  }
                })
                return
              }
              resolve({
                ok: false,
                error: { message: 'Unexpected result from range snapshot', code: 'invalid-result' }
              })
            } catch (error) {
              logAndResolveError(resolve, 'getNamedRangeSnapshot:callback-exception', 'range-snapshot-failed', error, { rangeName: name })
            } finally {
              clearAscScopeValue('__currentWorkbookRangeName')
            }
          })
        } catch (error) {
          resolve({
            ok: false,
            error: { message: error && error.message ? error.message : String(error), code: 'range-snapshot-callcommand-failed' }
          })
        }
      })
    }
  }

  if (typeof window !== 'undefined') {
    if (!window.CurrentDocumentAPI) {
      window.CurrentDocumentAPI = CurrentDocumentService
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CurrentDocumentService
  }
})()

/**
 * SQL Completion Provider for Monaco Editor
 * Provides autocomplete suggestions for SQL Notebook table names after FROM keyword
 *
 * @fileoverview Autocomplete provider for SQLite Notebook data sources
 * @module SqlCompletionProvider
 * @version 1.0.0
 */

;(function () {
  'use strict'

  /**
   * SqlCompletionProvider
   * Provides intelligent autocomplete for SQL table names based on loaded data sources
   */
  class SqlCompletionProvider {
    constructor() {
      this._disposable = null
      this._isRegistered = false
    }

    /**
     * Register the completion provider with Monaco Editor
     * @param {Object} monaco - Monaco editor instance
     * @returns {boolean} Success status
     */
    register(monaco) {
      if (this._isRegistered) {
        console.warn('[SqlCompletionProvider] Already registered')
        return false
      }

      if (!monaco || !monaco.languages) {
        console.error('[SqlCompletionProvider] Monaco not available')
        return false
      }

      try {
        // Register for JavaScript language (macros are JavaScript)
        this._disposable = monaco.languages.registerCompletionItemProvider('javascript', {
          // Trigger on space (after FROM), quotes (starting table name), and common SQL chars
          triggerCharacters: [' ', '"', "'", '`', '.', ','],

          provideCompletionItems: (model, position) => {
            return this._provideCompletions(monaco, model, position)
          }
        })

        this._isRegistered = true
        console.log('[SqlCompletionProvider] Registered successfully')
        return true
      } catch (error) {
        console.error('[SqlCompletionProvider] Registration failed:', error)
        return false
      }
    }

    /**
     * Unregister the completion provider
     */
    dispose() {
      if (this._disposable) {
        this._disposable.dispose()
        this._disposable = null
        this._isRegistered = false
        console.log('[SqlCompletionProvider] Disposed')
      }
    }

    /**
     * Main completion provider logic
     * @private
     */
    _provideCompletions(monaco, model, position) {
      try {
        const textUntilPosition = model.getValueInRange({
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: position.lineNumber,
          endColumn: position.column
        })

        console.log('[SqlCompletionProvider] Triggered at position', position, 'Text:', textUntilPosition.slice(-50))

        // Check if we're in a SQL context (inside Api.SqlNotebook.query() or .batch())
        const inSqlContext = this._isInSqlContext(textUntilPosition)
        console.log('[SqlCompletionProvider] In SQL context:', inSqlContext)

        if (!inSqlContext) {
          return { suggestions: [] }
        }

        // Check if we're after FROM keyword
        const afterFrom = this._isAfterFromKeyword(textUntilPosition)
        console.log('[SqlCompletionProvider] After FROM keyword:', afterFrom)

        if (!afterFrom) {
          return { suggestions: [] }
        }

        // Get loaded sources from SQLite Notebook
        const sources = this._getLoadedSources()
        console.log('[SqlCompletionProvider] Loaded sources:', sources.length)

        if (!sources || sources.length === 0) {
          console.warn('[SqlCompletionProvider] No sources available for completion')
          return { suggestions: [] }
        }

        // Get the word being typed
        const word = model.getWordUntilPosition(position)
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn
        }

        // Create suggestions for each source
        const suggestions = sources.map((source, index) => ({
          label: source.name,
          kind: monaco.languages.CompletionItemKind.File,
          detail: `${source.format.toUpperCase()} table${source.active ? ' (active)' : ''}`,
          documentation: `Table: "${source.name}"\nFormat: ${source.format}\nStatus: ${source.active ? 'Active' : 'Inactive'}`,
          insertText: `"${source.name}"`,
          range: range,
          sortText: source.active ? `0_${source.name}` : `1_${source.name}`, // Active sources first
          preselect: index === 0 && source.active // Preselect first active source
        }))

        console.log('[SqlCompletionProvider] Returning', suggestions.length, 'suggestions')
        return { suggestions }
      } catch (error) {
        console.error('[SqlCompletionProvider] Error providing completions:', error)
        return { suggestions: [] }
      }
    }

    /**
     * Check if cursor is inside a SQL query context
     * @private
     */
    _isInSqlContext(text) {
      // Check for Api.SqlNotebook.query or Api.SqlNotebook.batch
      const sqlNotebookPattern = /Api\.SqlNotebook\.(query|batch)\s*\(/g
      let lastMatch = null
      let match

      while ((match = sqlNotebookPattern.exec(text)) !== null) {
        lastMatch = match
      }

      if (!lastMatch) {
        return false
      }

      // Count parentheses after last match to ensure we're still inside the call
      const textAfterMatch = text.substring(lastMatch.index + lastMatch[0].length)
      let openParens = 1 // We're already inside one opening paren

      for (let i = 0; i < textAfterMatch.length; i++) {
        if (textAfterMatch[i] === '(') openParens++
        if (textAfterMatch[i] === ')') openParens--
        if (openParens === 0) return false // We closed the function call
      }

      return openParens > 0 // Still inside the function call
    }

    /**
     * Check if cursor is after FROM keyword in SQL
     * @private
     */
    _isAfterFromKeyword(text) {
      // Look for FROM keyword (case insensitive)
      // Need to check if we're inside a SQL string and after FROM

      // IMPROVED: Check if we're currently inside an unclosed string (SQL query)
      // Find the last opening quote that hasn't been closed
      const quotePattern = /(['"`])/g
      let lastOpenQuote = null
      let lastOpenQuoteIndex = -1
      let quoteStack = []
      let match

      while ((match = quotePattern.exec(text)) !== null) {
        const quote = match[1]
        const index = match.index

        if (quoteStack.length === 0 || quoteStack[quoteStack.length - 1] !== quote) {
          // Opening quote
          quoteStack.push(quote)
          lastOpenQuote = quote
          lastOpenQuoteIndex = index
        } else {
          // Closing quote
          quoteStack.pop()
          if (quoteStack.length === 0) {
            lastOpenQuote = null
            lastOpenQuoteIndex = -1
          }
        }
      }

      // If we're not inside an unclosed string, check completed strings
      if (lastOpenQuote === null) {
        // Find the last completed SQL string
        const sqlStringPattern = /(['"`])((?:\\.|(?!\1).)*)\1/g
        let lastSqlString = null

        while ((match = sqlStringPattern.exec(text)) !== null) {
          lastSqlString = match[2]
        }

        if (!lastSqlString) {
          return false
        }

        // Check if there's FROM keyword
        const fromPattern = /\bFROM\b/i
        if (!fromPattern.test(lastSqlString)) {
          return false
        }

        // Check if text after FROM is incomplete
        const fromMatch = lastSqlString.match(/\bFROM\b\s*$/i)
        return !!fromMatch
      }

      // We're inside an unclosed string - extract the SQL content so far
      const sqlContent = text.substring(lastOpenQuoteIndex + 1)

      // Check if there's FROM keyword in this SQL
      const fromPattern = /\bFROM\b/i
      if (!fromPattern.test(sqlContent)) {
        return false
      }

      // Find the last FROM position
      const lastFromMatch = sqlContent.match(/.*\bFROM\b/i)
      if (!lastFromMatch) {
        return false
      }

      const textAfterLastFrom = sqlContent.substring(lastFromMatch[0].length).trim()

      // If there's already a complete table name, don't suggest
      // Complete table name: "something", 'something', `something`, or bare word
      if (/"[^"]+"|'[^']+'|`[^`]+`/.test(textAfterLastFrom)) {
        return false // Already has quoted table name
      }

      // If there's a bare word (non-quoted), check if it's complete
      const bareWordMatch = textAfterLastFrom.match(/^[a-zA-Z_]\w*/)
      if (bareWordMatch && bareWordMatch[0].length > 0) {
        // There's already a bare word being typed - don't suggest
        // (We want to suggest only when starting to type the table name)
        return false
      }

      // We're after FROM with no table name yet - show suggestions!
      return true
    }

    /**
     * Get loaded sources from SQLite Notebook
     * @private
     * @returns {Array<{name: string, format: string, active: boolean}>}
     */
    _getLoadedSources() {
      try {
        // Check if SqlNotebookApiExtension is available
        if (!window.SqlNotebookApiExtension || typeof window.SqlNotebookApiExtension.getSources !== 'function') {
          console.warn('[SqlCompletionProvider] SqlNotebookApiExtension not available')
          return []
        }

        // Get sources
        const result = window.SqlNotebookApiExtension.getSources()

        if (!result || !result.ok || !result.sources) {
          console.warn('[SqlCompletionProvider] Failed to get sources:', result?.error)
          return []
        }

        return result.sources
      } catch (error) {
        console.error('[SqlCompletionProvider] Error getting sources:', error)
        return []
      }
    }
  }

  // Export to global scope
  if (typeof window !== 'undefined') {
    window.SqlCompletionProvider = new SqlCompletionProvider()
    console.log('[SqlCompletionProvider] Initialized')
  }
})()

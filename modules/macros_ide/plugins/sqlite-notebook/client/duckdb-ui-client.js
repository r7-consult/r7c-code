;(function () {
  function DuckDBUIClientConnection () {
    this._connectionName = 'sqlite_notebook_mock'
  }

  DuckDBUIClientConnection.prototype.run = async function (sql, options) {
    const backend = window.SQLiteBackend
    const opts = options || {}
    const result = backend && typeof backend.run === 'function'
      ? await backend.run(sql, opts)
      : { columns: [], rows: [] }
    return {
      connectionName: this._connectionName,
      sql,
      options: opts,
      columns: result.columns || [],
      rows: result.rows || []
    }
  }

  DuckDBUIClientConnection.prototype.enqueue = function (sql, options) {
    void sql
    void options
    return `mock-${Date.now().toString(36)}`
  }

  DuckDBUIClientConnection.prototype.cancel = function (id, errorMessage) {
    void id
    void errorMessage
    return true
  }

  DuckDBUIClientConnection.prototype.enqueuedResult = async function (id) {
    void id
    return this.run('SELECT 1 AS id, \'queued\' AS value')
  }

  Object.defineProperty(DuckDBUIClientConnection.prototype, 'enqueuedCount', {
    get: function () {
      return 0
    }
  })

  function DuckDBUIClient () {
    this._connection = new DuckDBUIClientConnection()
  }

  DuckDBUIClient.prototype.tokenize = async function (text) {
    const backend = window.SQLiteBackend
    if (!backend || typeof backend.tokenize !== 'function') {
      return { tokens: [] }
    }
    return backend.tokenize(text)
  }

  Object.defineProperty(DuckDBUIClient.prototype, 'connection', {
    get: function () {
      return this._connection
    }
  })

  DuckDBUIClient.getSingleton = function () {
    if (!window.__SQLiteNotebookClient) {
      window.__SQLiteNotebookClient = new DuckDBUIClient()
    }
    return window.__SQLiteNotebookClient
  }

  window.SQLiteNotebookConnection = DuckDBUIClientConnection
  window.SQLiteNotebookClient = DuckDBUIClient
})()


(function (root) {
  class JsEmitter {
    constructor (rules, rulesUsage) {
      this.rules = Array.isArray(rules) ? rules : []
      this.rulesUsage = Array.isArray(rulesUsage) ? rulesUsage : null
    }

    emitModule (mod) {
      if (!mod || !Array.isArray(mod.procedures)) return ''
      const chunks = []
      mod.procedures.forEach((proc) => {
        const code = this.emitProcedure(proc)
        if (code && typeof code === 'string' && code.trim()) {
          chunks.push(code)
        }
      })
      return chunks.join('\n\n')
    }

    emitProcedure (proc) {
      if (!proc) return ''
      const name = proc.name || 'Procedure'
      const body = Array.isArray(proc.body) ? proc.body : []
      const lines = []
      lines.push(`function ${name}() {`)
      body.forEach((stmt) => {
        const text = this.emitStmt(stmt)
        if (text && typeof text === 'string' && text.trim()) {
          lines.push('  ' + text)
        }
      })
      lines.push('}')
      return lines.join('\n')
    }

    emitStmt (stmt) {
      if (!stmt) return ''
      const type = (stmt.type || 'Unknown')
      if (type === 'MsgBox') return this.emitMsgBox(stmt)
      if (type === 'RangeAssignment') return this.emitRangeAssignment(stmt)
      if (type === 'Declaration') return this.emitDeclaration(stmt)
      if (type === 'Comment') return this.emitComment(stmt)
      return this.emitUnknown(stmt)
    }

    emitMsgBox (stmt) {
      const kind = stmt.valueKind === 'string' ? 'string' : 'expression'
      const value = typeof stmt.value === 'string' ? stmt.value : ''
      let js
      if (kind === 'string') {
        js = `console.log(${JSON.stringify(value)});`
        this._recordRuleById('msgbox.literal')
      } else {
        const expr = value || '""'
        js = `console.log(${expr});`
        this._recordRuleById('msgbox.expr')
      }
      return js
    }

    emitRangeAssignment (stmt) {
      const address = typeof stmt.address === 'string' ? stmt.address : ''
      const value = typeof stmt.value === 'string' ? stmt.value : ''
      const addr = address || 'A1'
      const rhs = value || 'null'
      this._recordRuleById('range.value')
      return `Api.GetActiveSheet().GetRange(${JSON.stringify(addr)}).SetValue(${rhs});`
    }

    emitDeclaration (stmt) {
      const name = typeof stmt.name === 'string' ? stmt.name : ''
      if (!name) return ''
      this._recordRuleById('dim.variable')
      return `let ${name};`
    }

    emitComment (stmt) {
      const text = typeof stmt.text === 'string' ? stmt.text : ''
      if (!text.trim()) return ''
      this._recordRuleById('comment.line')
      return `// ${text}`
    }

    emitUnknown (stmt) {
      const raw = typeof stmt.raw === 'string' ? stmt.raw : ''
      const text = typeof stmt.text === 'string' ? stmt.text : raw
      const trimmed = (text || '').trim()
      if (!trimmed) return ''
      return `// VB: ${trimmed}`
    }

    _recordRuleById (id) {
      if (!id || !this.rulesUsage) return
      const existing = this.rulesUsage.find((r) => r.id === id)
      if (existing) {
        existing.hits += 1
      } else {
        this.rulesUsage.push({ id, hits: 1 })
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { JsEmitter }
  }

  const target = typeof root !== 'undefined' && root ? root : (typeof window !== 'undefined' ? window : this)
  if (target && typeof target === 'object') {
    target.VBAJsEmitter = JsEmitter
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))


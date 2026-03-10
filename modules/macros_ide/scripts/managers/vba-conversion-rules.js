(function (root) {
  const rules = [
    // Range operations
    {
      id: 'range.value',
      pattern: /Range\("([^"]+)"\)\.Value\s*=\s*(.+)/g,
      replacement: 'Api.GetActiveSheet().GetRange("$1").SetValue($2);'
    },
    { id: 'range.select', pattern: /Range\("([^"]+)"\)\.Select\(\)/g, replacement: 'Api.GetActiveSheet().GetRange("$1").Select();' },

    // MsgBox
    {
      id: 'msgbox.literal',
      pattern: /MsgBox\s+"([^"]+)"/g,
      replacement: 'console.log("$1");'
    },
    {
      id: 'msgbox.expr',
      pattern: /MsgBox\s+(.+)/g,
      replacement: 'console.log($1);'
    },

    // Variables
    { id: 'dim.variable', pattern: /Dim\s+(\w+)\s+As\s+\w+/g, replacement: 'let $1;' },

    // For loops
    { id: 'for.loop', pattern: /For\s+(\w+)\s*=\s*(\d+)\s+To\s+(\d+)/g, replacement: 'for (let $1 = $2; $1 <= $3; $1++)' },
    { id: 'for.next', pattern: /Next\s+\w*/g, replacement: '}' },

    // If statements
    { id: 'if.then', pattern: /Then$/gm, replacement: '{' },
    { id: 'if.end', pattern: /End If/g, replacement: '}' },
    { id: 'if.elseif', pattern: /ElseIf/g, replacement: '} else if' },
    { id: 'if.else', pattern: /Else$/gm, replacement: '} else {' },

    // Sub/Function
    { id: 'sub.decl', pattern: /Sub\s+(\w+)\s*\(\s*\)/g, replacement: 'function $1() {' },
    { id: 'function.decl', pattern: /Function\s+(\w+)\s*\(\s*\)/g, replacement: 'function $1() {' },
    { id: 'sub.end', pattern: /End Sub|End Function/g, replacement: '}' },

    // Comments
    { id: 'comment.line', pattern: /^(\s*)'(.+)$/gm, replacement: '$1// $2' },

    // VBA module attributes (e.g. Attribute VB_Name = "Module1") → comment out
    {
      id: 'vba.attribute',
      pattern: /^(\s*)Attribute\s+VB_\w+.*$/gm,
      replacement: '$1// $&'
    },

    // Worksheets / cells
    { id: 'worksheets.ref', pattern: /Worksheets\("([^"]+)"\)/g, replacement: 'Api.GetSheet("$1")' },
    { id: 'activesheet.ref', pattern: /ActiveSheet/g, replacement: 'Api.GetActiveSheet()' },
    { id: 'activecell.ref', pattern: /ActiveCell/g, replacement: 'Api.GetActiveSheet().GetActiveCell()' }
  ]

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { VBA_RULES: rules }
  }

  const target = typeof root !== 'undefined' && root ? root : (typeof window !== 'undefined' ? window : this)
  if (target && typeof target === 'object') {
    target.VBA_CONVERSION_RULES = rules
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))

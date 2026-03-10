(function() {
  const DEFAULT_WHITELIST = new Set(['Api.GetDocumentInfo']);
  let whitelistSet = DEFAULT_WHITELIST;

  function buildMarkers(code) {
    const markers = [];
    if (!code) return markers;

    const lines = code.split(/\r?\n/);
    const regex = /\b(Api)\.([A-Za-z_$][\w$]*)/g;

    lines.forEach((line, lineIndex) => {
      let match;
      while ((match = regex.exec(line)) !== null) {
        const prevChar = match.index > 0 ? line[match.index - 1] : '';
        if (prevChar === '.' || prevChar === '{' || /[A-Za-z0-9_$]/.test(prevChar)) {
          continue;
        }
        const full = `${match[1]}.${match[2]}`;
        if (!whitelistSet.has(full)) {
          markers.push({
            severity: 'error',
            startLineNumber: lineIndex + 1,
            startColumn: match.index + 1,
            endLineNumber: lineIndex + 1,
            endColumn: match.index + match[0].length + 1,
            message: `${full} is not a recognized OnlyOffice API method`
          });
        }
      }
    });

    return markers;
  }

  self.onmessage = (event) => {
    const { type } = event.data || {};
    if (type === 'setWhitelist') {
      const list = Array.isArray(event.data.whitelist) ? event.data.whitelist : [];
      whitelistSet = new Set(list.length ? list : DEFAULT_WHITELIST);
      return;
    }
    if (type === 'validate') {
      const code = event.data.code || '';
      const markers = buildMarkers(code);
      self.postMessage({ type: 'result', markers });
    }
  };
})();

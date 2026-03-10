(function() {
  /**
   * ADR References:
   * - ADR-011-openai-integration-patterns
   */
  function bytesLength(str) {
    try { return new TextEncoder().encode(str).length; } catch (_) { return (str || '').length; }
  }

  function isGpt5Plus(model) {
    return typeof model === 'string' && /^gpt-[5-9]/i.test(model);
  }

  function chooseTokenFieldForResponses(model) {
    // Prefer generic Responses field; fall back conservatively
    // Keep this centralized to adjust as models evolve
    return 'max_output_tokens';
  }

  function splitSystemAndInputs(messages) {
    const src = Array.isArray(messages) ? messages : [];
    const inputs = [];
    const systemParts = [];
    for (const m of src) {
      const role = m && m.role ? String(m.role) : 'user';
      let content = typeof m?.content === 'string' ? m.content : String(m?.content ?? '');
      // Sanitize content to avoid problematic unicode/control chars
      content = sanitizeText(content);
      if (role === 'system') {
        if (content) systemParts.push(content);
      } else {
        inputs.push({
          role,
          content: [ { type: 'input_text', text: content } ]
        });
      }
    }
    const instructions = systemParts.join('\n\n');
    return { inputs, instructions };
  }

  function validateAndLogPayload(payload) {
    try {
      const json = JSON.stringify(payload);
      const size = bytesLength(json);
      const warn = (typeof window !== 'undefined' && window.AIConfiguration) ? window.AIConfiguration.getPayloadWarnThreshold() : 50000;
      const hard = (typeof window !== 'undefined' && window.AIConfiguration) ? window.AIConfiguration.getPayloadErrorThreshold() : 100000;
      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.debug('OpenAI', `Responses payload size: ${size} bytes`);
      }
      if (size > hard) throw new Error(`Payload too large: ${size} bytes (max ~${Math.floor(hard/1000)}KB)`);
      if (size > warn) {
        if (typeof window !== 'undefined' && window.AILogger) {
          window.AILogger.warn('OpenAI', `Large Responses payload (${size} bytes) may exceed API limits`);
        } else { console.warn('[OpenAI] Large Responses payload may exceed API limits'); }
      }
    } catch (e) {
      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.error('OpenAI', 'Responses payload validation failed:', e);
      }
      if (e && e.message && e.message.startsWith('Payload too large')) throw e;
    }
  }

  function buildPayload(messages, options) {
    let model = (options && options.model) || 'gpt-4';
    // Normalize model via AIModelNormalizer if available
    try {
      if (typeof window !== 'undefined' && window.AIModelNormalizer) {
        const normalized = window.AIModelNormalizer.normalize(model, 'openai');
        if (normalized && normalized.canonical) model = normalized.canonical;
      }
    } catch (_) { /* ignore normalization errors */ }
    const tokenField = chooseTokenFieldForResponses(model);
    const { inputs, instructions } = splitSystemAndInputs(messages);
    const payload = { model: model, input: inputs };
    if (instructions && instructions.trim()) payload.instructions = sanitizeText(instructions);
    if (options && options.max_tokens) payload[tokenField] = options.max_tokens;
    // TASK-072: temperature parameter removed - not supported by Responses API for certain models
    if (options && options.stream === true) payload.stream = true; else payload.stream = false;
    // TASK-072: Responses API minimal parameters only
    // Supported: model, input, instructions, max_output_tokens, stream, reasoning
    if (options && options.reasoning && typeof window !== 'undefined' && window.AIReasoningManager) {
      const reasoning = window.AIReasoningManager.getReasoningConfig(options.reasoning, 'openai');
      if (reasoning && typeof reasoning === 'object') payload.reasoning = reasoning;
    }
    validateAndLogPayload(payload);
    return payload;
  }

  // Build a conservative fallback payload compatible with servers
  // that expect a single string input rather than typed content blocks.
  function buildFallbackPayload(messages, options) {
    let model = (options && options.model) || 'gpt-4';
    try {
      if (typeof window !== 'undefined' && window.AIModelNormalizer) {
        const normalized = window.AIModelNormalizer.normalize(model, 'openai');
        if (normalized && normalized.canonical) model = normalized.canonical;
      }
    } catch (_) {}

    const tokenField = chooseTokenFieldForResponses(model);
    const { inputs, instructions } = splitSystemAndInputs(messages);

    // Concatenate non-system messages into a single text block
    const lines = [];
    for (const it of inputs) {
      const role = it.role || 'user';
      const items = Array.isArray(it.content) ? it.content : [];
      const text = items.map(c => (typeof c?.text === 'string' ? c.text : (typeof c === 'string' ? c : ''))).join('\n');
      const t = sanitizeText(text);
      if (t) lines.push(`[${role}]\n${t}`);
    }
    const joined = lines.join('\n\n');

    const payload = { model, input: joined };
    if (instructions && instructions.trim()) payload.instructions = sanitizeText(instructions);
    if (options && options.max_tokens) payload[tokenField] = options.max_tokens;
    // TASK-072: temperature parameter removed - not supported by Responses API for certain models
    payload.stream = options && options.stream === true ? true : false;
    // TASK-072: Responses API minimal parameters only
    // Supported: model, input, instructions, max_output_tokens, stream

    validateAndLogPayload(payload);
    return payload;
  }

  function sanitizeText(s) {
    if (typeof s !== 'string') return s;
    // Normalize newlines
    let out = s.replace(/\r\n?/g, '\n');
    // Remove zero-width and control except tab/newline
    out = out.replace(/[\u200B-\u200D\uFEFF]/g, ''); // zero-width
    out = out.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
    // Replace smart quotes/dashes with ASCII
    out = out
      .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
      .replace(/[\u2013\u2014\u2015]/g, '-')
      .replace(/\u00A0/g, ' ');
    return out;
  }

  function isResponsesResponse(resp) {
    if (!resp || typeof resp !== 'object') return false;
    if (resp.object === 'response') return true;
    if (Array.isArray(resp.output)) return true;
    if (typeof resp.output_text === 'string') return true;
    return false;
  }

  function extractText(resp) {
    if (!resp || typeof resp !== 'object') return '';
    if (typeof resp.output_text === 'string' && resp.output_text) return resp.output_text.trim();
    if (Array.isArray(resp.output)) {
      const parts = [];
      for (const item of resp.output) {
        const content = item && (item.content || item.text || item.message || item.output || '');
        if (Array.isArray(content)) {
          for (const c of content) {
            if (typeof c?.text === 'string') parts.push(c.text);
            else if (typeof c === 'string') parts.push(c);
          }
        } else if (typeof content === 'string') {
          parts.push(content);
        }
      }
      return parts.join('\n').trim();
    }
    if (resp.message && typeof resp.message.content === 'string') return resp.message.content.trim();
    if (typeof resp.content === 'string') return resp.content.trim();
    return '';
  }

  function createAccumulator() {
    return {
      text: '',
      reasoningSummary: '',
      reasoningFull: '',
      toolCalls: [],
      responseId: '',
      model: ''
    };
  }

  function mapToolCall(item) {
    // Normalize Responses function_call item to uniform shape
    // Expected item example: { type: 'function_call', name, arguments, call_id | id }
    if (!item || item.type !== 'function_call') return null;
    return {
      id: item.call_id || item.id || '',
      type: 'function',
      function: {
        name: item.name || '',
        arguments: item.arguments || ''
      }
    };
  }

  function accumulateEvent(evt, acc) {
    if (!evt || !acc) return acc;
    const kind = evt.type || evt.event || '';
    // Text deltas
    if (kind === 'response.output_text.delta') {
      const d = evt.delta || '';
      if (typeof d === 'string') {
        acc.text += d;
      }
      return acc;
    }
    // Reasoning deltas
    if (kind === 'response.reasoning_summary_text.delta') {
      const d = evt.delta || '';
      if (typeof d === 'string') acc.reasoningSummary += d;
      return acc;
    }
    if (kind === 'response.reasoning_text.delta') {
      const d = evt.delta || '';
      if (typeof d === 'string') acc.reasoningFull += d;
      return acc;
    }
    // Item done: may carry tool/function call info
    if (kind === 'response.output_item.done') {
      const item = evt.item || {};
      if (item && item.type === 'function_call') {
        const tc = mapToolCall(item);
        if (tc) acc.toolCalls.push(tc);
      }
      return acc;
    }
    if (kind === 'response.completed') {
      return acc;
    }
    if (kind === 'response.failed') {
      return acc;
    }
    return acc;
  }

  const ResponsesCompat = {
    buildPayload,
    buildFallbackPayload,
    isResponsesResponse,
    extractText,
    createAccumulator,
    accumulateEvent,
    mapToolCall
  };

  if (typeof window !== 'undefined') {
    window.ResponsesCompat = ResponsesCompat;
  }
})();

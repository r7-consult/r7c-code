(function() {
  /**
   * ADR References:
   * - ADR-035-ai-agent-architecture
   * - ADR-036-ai-agent-foundations
   */
  const registry = new Map();

  function register(name, handler) {
    if (typeof name !== 'string' || !name.trim()) throw new Error('Tool name must be a non-empty string');
    if (typeof handler !== 'function') throw new Error('Tool handler must be a function');
    registry.set(name.trim(), handler);
  }

  function get(name) {
    return registry.get(name) || null;
  }

  async function execute(name, args) {
    const handler = get(name);
    if (!handler) throw new Error(`Unknown tool: ${name}`);
    return await handler(args);
  }

  // Example tools (safe, side-effect free)
  register('echo', async (args) => ({ ok: true, args }));
  register('uppercase', async (args) => {
    const text = typeof args?.text === 'string' ? args.text : '';
    return { ok: true, text: text.toUpperCase() };
  });

  async function executeAll(calls) {
    const out = [];
    if (!Array.isArray(calls)) return out;
    for (const c of calls) {
      try {
        const name = c?.function?.name || '';
        const argsRaw = c?.function?.arguments || '';
        let args = argsRaw;
        try { args = JSON.parse(argsRaw); } catch (_) {}
        const res = await execute(name, args);
        out.push({ id: c.id || '', name, ok: true, result: res });
      } catch (e) {
        out.push({ id: c?.id || '', name: c?.function?.name || '', ok: false, error: String(e?.message || e) });
      }
    }
    return out;
  }

  const ToolRegistry = { register, get, execute, executeAll };
  if (typeof window !== 'undefined') {
    window.ToolRegistry = ToolRegistry;
  }
})();

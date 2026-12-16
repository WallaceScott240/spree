// The MCP protocol over stdio, for spree-mcp.js. A connector is a name, its
// instructions and a table of tools: {description, schema, required, read, run}.
const readline = require('node:readline');

const describe = (name, t) => ({
  name, description: t.description,
  inputSchema: { type: 'object', properties: t.schema, ...(t.required ? { required: t.required } : {}), additionalProperties: false },
  annotations: { readOnlyHint: Boolean(t.read) },
});

const handler = ({ name, instructions, tools }) => async msg => {
  const { id, method, params = {} } = msg;
  if (method === 'initialize') return { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name, version: '1.0.0' }, instructions };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: Object.entries(tools).map(([n, t]) => describe(n, t)) };
  if (method === 'tools/call') {
    const t = Object.hasOwn(tools, params.name) ? tools[params.name] : null;
    if (!t) return { content: [{ type: 'text', text: `Unknown tool ${params.name}` }], isError: true };
    try { return { content: [{ type: 'text', text: String(await t.run(params.arguments || {})) }] }; }
    catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
  }
  if (id === undefined) return undefined; // a notification
  throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
};

function serve(handle) {
  const send = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  readline.createInterface({ input: process.stdin }).on('line', async line => {
    if (!line.trim()) return;
    let msg; try { msg = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }); }
    try { const result = await handle(msg); if (msg.id !== undefined && result !== undefined) send({ id: msg.id, result }); }
    catch (e) { if (msg.id !== undefined) send({ id: msg.id, error: { code: e.code || -32603, message: e.message } }); }
  });
}
module.exports = { handler, serve };

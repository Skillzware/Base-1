// The OpenCode bridge (opencode-bridge.mjs): a stdio MCP server that drives the OpenCode app on this
// computer, so its free models (blocked to every other client) can run from here. Runs the real script
// in a child process with OPENCODE_URL pointed at a dead address: every path here must fail cleanly and
// offline, never touch a live app. Run: npm test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const BRIDGE = fileURLToPath(new URL('../opencode-bridge.mjs', import.meta.url));
const child = spawn(process.execPath, [BRIDGE], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env, OPENCODE_URL: 'http://127.0.0.1:9' }, // nothing listens there
});
child.stderr.on('data', () => {}); // the bridge keeps stdout for JSON-RPC only

const rl = readline.createInterface({ input: child.stdout });
const pending = new Map();
let nextId = 1;
rl.on('line', (line) => {
  const msg = JSON.parse(line); // anything unparseable on stdout fails the test here
  if (msg.id === undefined || !pending.has(msg.id)) return;
  const { resolve, reject } = pending.get(msg.id);
  pending.delete(msg.id);
  msg.error ? reject(Object.assign(new Error(msg.error.message), { code: msg.error.code })) : resolve(msg.result);
});
const call = (method, params, timeoutMs = 15_000) => new Promise((resolve, reject) => {
  const id = nextId++;
  const timer = setTimeout(() => { if (pending.delete(id)) reject(new Error(`${method} timed out`)); }, timeoutMs);
  pending.set(id, {
    resolve: (v) => { clearTimeout(timer); resolve(v); },
    reject: (e) => { clearTimeout(timer); reject(e); },
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
});
const notify = (method) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);

// The handshake: the server names itself and echoes the protocol version the client speaks.
const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
assert.equal(init.protocolVersion, '2025-06-18', 'the handshake echoes the client version');
assert.deepEqual(init.serverInfo, { name: 'opencode-bridge', version: '1.0.0' });
assert.ok(init.capabilities.tools, 'it offers tools');
notify('notifications/initialized');

// Three tools: two read-only, and ask deliberately unmarked (it runs OpenCode's own agent, which can
// edit files and run commands, so Base-1 confirms every call).
const { tools } = await call('tools/list', {});
assert.deepEqual(tools.map((t) => t.name), ['status', 'sessions', 'ask']);
for (const t of tools) assert.ok(t.description?.length > 10, `${t.name} says what it does`);
const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
assert.deepEqual(byName.status.annotations, { readOnlyHint: true });
assert.deepEqual(byName.sessions.annotations, { readOnlyHint: true });
assert.ok(!byName.ask.annotations?.readOnlyHint, 'ask is never marked read-only');
assert.deepEqual(Object.keys(byName.ask.inputSchema.properties), ['prompt', 'session_id', 'model', 'directory', 'title']);
assert.equal(byName.ask.inputSchema.additionalProperties, false);

// Bad calls are answered with the real reason, before any connection is attempted.
const noPrompt = await call('tools/call', { name: 'ask', arguments: {} });
assert.equal(noPrompt.isError, true);
assert.match(noPrompt.content[0].text, /needs a prompt/);
const badPrompt = await call('tools/call', { name: 'ask', arguments: { prompt: 7 } });
assert.equal(badPrompt.isError, true);
assert.match(badPrompt.content[0].text, /prompt must be text/);
const unknownTool = await call('tools/call', { name: 'warp', arguments: {} });
assert.equal(unknownTool.isError, true);
assert.match(unknownTool.content[0].text, /Unknown tool warp/);

// With OPENCODE_URL pointing nowhere, a valid call reports the app isn't reachable instead of hanging.
const status = await call('tools/call', { name: 'status', arguments: {} });
assert.equal(status.isError, true);
assert.match(status.content[0].text, /didn't answer like the OpenCode app/);
const cont = await call('tools/call', { name: 'ask', arguments: { session_id: 'ses_whatever' } });
assert.equal(cont.isError, true);
assert.match(cont.content[0].text, /didn't answer like the OpenCode app/);

// Protocol edges: an unknown method is a JSON-RPC error, a ping is answered.
await assert.rejects(call('resources/list', {}), (e) => e.code === -32601 && /Unknown method/.test(e.message));
assert.deepEqual(await call('ping', {}), {});

// The client hanging up ends the bridge quietly.
child.stdin.end();
const code = await new Promise((resolve) => {
  const guard = setTimeout(() => { child.kill(); resolve('hung'); }, 10_000);
  child.on('exit', (c) => { clearTimeout(guard); resolve(c); });
});
assert.equal(code, 0, 'the bridge exits cleanly when the client hangs up');
console.log('opencode bridge ok');

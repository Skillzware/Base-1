// Base-1's bridge to the OpenCode app on this computer: a stdio MCP server (no dependencies) that
// turns the "OpenCode" connection into the desktop app's local HTTP API. OpenCode blocks its free
// models to every client except itself, so the only way to use them from here is to drive the app —
// this does that: Base-1 prompts a session, OpenCode runs it on its own keys, and the reply comes
// back through the connection.
//
// Discovery: OPENCODE_URL overrides; otherwise the app's local server is found by asking the OS
// which ports listen on loopback (netstat) and fingerprinting each with an UNAUTHENTICATED
// /api/info — the password from ~/.config/opencode/service.json is only ever sent to a port that
// already answered OpenCode's own 401 challenge. Stdout carries JSON-RPC only; everything else
// goes to stderr.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SERVER = { name: 'opencode-bridge', version: '1.0.0' };
const DEADLINE = 24 * 60_000; // one ask waits at most this long, then reports the session still running
const TICK_MS = 8_000; // progress ticks: each resets the client's 60s silent window (30 min cap)

// ---------- finding the app ----------

const servicePassword = () => {
  try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), '.config', 'opencode', 'service.json'), 'utf8')).password ?? null; }
  catch { return null; }
};

/** Loopback ports something listens on (netstat; the app's port is picked per launch). */
function listenerPorts() {
  return new Promise((resolve) => {
    const args = process.platform === 'win32' ? ['-ano'] : ['-an'];
    const p = spawn('netstat', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '', done = false;
    const finish = (ports) => { if (!done) { done = true; p.kill(); resolve(ports); } };
    p.stdout.on('data', (d) => { out += d; if (out.length > 4e6) finish(parse(out)); });
    p.on('error', () => finish([]));
    p.on('close', () => finish(parse(out)));
    setTimeout(() => finish(parse(out)), 6000);
    function parse(t) {
      const ports = new Set();
      for (const line of t.split('\n')) {
        if (!/LISTEN/i.test(line)) continue;
        for (const tok of line.trim().split(/\s+/)) {
          const m = /^(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[?::1\]?)[.:](\d{1,5})$/.exec(tok);
          if (m) ports.add(Number(m[1]));
        }
      }
      return [...ports];
    }
  });
}

/** True when this port answers OpenCode's unauthenticated 401 (no secret leaves the house yet). */
async function fingerprints(base) {
  try {
    const r = await fetch(`${base}/api/info`, { signal: AbortSignal.timeout(700) });
    if (r.status === 401) return (await r.text()).includes('UnauthorizedError');
    if (r.status === 200) { const j = JSON.parse(await r.text()); return !!j.version && Array.isArray(j.urls); }
    return false;
  } catch { return false; }
}

let cached = null, missAt = 0; // { base, password } once found; a miss is remembered for a moment

async function discover() {
  if (cached) return cached;
  if (Date.now() - missAt < 4000) throw notRunning();
  const password = process.env.OPENCODE_PASSWORD ?? servicePassword();
  const verify = async (base) => {
    base = base.replace(/\/+$/, '');
    if (!password || !(await fingerprints(base))) return null;
    cached = { base, password };
    return cached;
  };
  if (process.env.OPENCODE_URL) {
    const hit = await verify(process.env.OPENCODE_URL);
    if (hit) return hit;
    throw new Error(`OPENCODE_URL (${process.env.OPENCODE_URL}) didn't answer like the OpenCode app — check the address and its password.`);
  }
  const ports = await listenerPorts();
  const hits = await Promise.all(ports.map((p) => verify(`http://127.0.0.1:${p}`)));
  const found = hits.find(Boolean);
  if (found) return found;
  missAt = Date.now();
  throw notRunning();
}
const notRunning = () => new Error(
  "The OpenCode app isn't running on this computer (or its local server is unreachable). Open OpenCode and try again — or set OPENCODE_URL if its server runs somewhere else.");

// ---------- talking to the app ----------

async function api(srv, p, { method = 'GET', body, timeout = 30_000 } = {}) {
  let r;
  try {
    r = await fetch(srv.base + p, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        authorization: `Basic ${Buffer.from(`opencode:${srv.password}`).toString('base64')}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    cached = null; // the app closed or restarted: next call looks for it again
    throw new Error(`OpenCode didn't answer (${e.name === 'TimeoutError' ? 'timed out' : e.message}) — is the app still open?`);
  }
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* non-JSON error body */ }
  if (!r.ok) {
    const err = new Error(j?.message ? `${j.message}` : `OpenCode replied ${r.status} to ${method} ${p}`);
    err.status = r.status;
    throw err;
  }
  return j;
}

/** "provider/id", or a bare id looked up across providers (opencode's free models are bare ids). */
async function modelRef(srv, want) {
  if (want.includes('/')) {
    const at = want.indexOf('/');
    return { providerID: want.slice(0, at), id: want.slice(at + 1) };
  }
  const all = (await api(srv, '/api/model'))?.data ?? [];
  const hit = all.find((m) => m.id === want || m.modelID === want);
  if (!hit) throw new Error(`No model called ${want} in OpenCode. Try status for the list (its free ones end in -free).`);
  return { providerID: hit.providerID, id: hit.id };
}

const when = (ms) => {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
};

// ---------- the run loop: prompt, tick progress, wait for idle, read the reply ----------

async function waitForIdle(srv, sid, tick) {
  const t = setInterval(() => tick(), TICK_MS);
  try {
    await api(srv, `/api/experimental/session/${sid}/wait`, { method: 'POST', timeout: DEADLINE });
  } catch (e) {
    if (e.name !== 'TimeoutError' && !/timed out/.test(e.message)) throw e; // a real failure, not our deadline
  } finally { clearInterval(t); }
}

function latestReply(msgs) {
  const idle = msgs.find((m) => m.type === 'idle'); // newest first
  const asst = msgs.find((m) => m.type === 'assistant');
  const text = (asst?.content ?? []).filter((p) => p?.type === 'text').map((p) => p.text).join('\n').trim();
  return { outcome: idle?.outcome ?? null, text, model: asst?.model };
}

// ---------- tools ----------

const TOOLS = [
  {
    name: 'status',
    description: 'Whether the OpenCode app on this computer is running, its version, its default model, the free models it can use (ids ending in -free, only usable from inside OpenCode — this bridge is inside), and how many sessions it has. Read-only.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'sessions',
    description: 'Recent sessions in the OpenCode app on this computer, newest first, with the session ids ask needs to continue one. Read-only.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'ask',
    // Not read-only on purpose: OpenCode runs its own agent, which can edit files and run commands
    // on this computer (it asks in its own window when unsure), so Base-1 confirms each call.
    description: 'Send a prompt to the OpenCode app on this computer and wait for its reply — OpenCode runs it on its own keys, so its free models (opencode/mimo-v2.6-flash-free and friends) work here, which they do from no other client. With session_id and no prompt: waits for that session\'s current run and returns its latest reply. New sessions take model ("provider/id" or a bare id), directory (a working folder, so OpenCode works on those files) and title. Replies can take minutes; progress is reported while OpenCode works.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What to ask OpenCode. Omit to only wait on session_id and read the latest reply.' },
        session_id: { type: 'string', description: 'Continue an existing session (ids come from the sessions tool).' },
        model: { type: 'string', description: 'Model for a new session: "provider/id" (opencode/mimo-v2.6-flash-free) or a bare id. Default: OpenCode’s own default.' },
        directory: { type: 'string', description: 'Working folder for a new session, so OpenCode acts on those files.' },
        title: { type: 'string', description: 'Short title for a new session.' },
      },
      additionalProperties: false,
    },
  },
];

async function runTool(name, args, tick) {
  // Validation before discovery: an app that isn't running must still get the real reason for a bad
  // call, not a connection error that hides it (and tests can check it offline).
  if (name !== 'status' && name !== 'sessions' && name !== 'ask') throw new Error(`Unknown tool ${name}`);
  const a = args ?? {};
  if (name === 'ask') {
    if (!a.prompt && !a.session_id) throw new Error('ask needs a prompt, or a session_id to continue one.');
    if (a.prompt && typeof a.prompt !== 'string') throw new Error('prompt must be text.');
  }
  const srv = await discover();
  if (name === 'status') {
    const [info, def, models, sessions] = await Promise.all([
      api(srv, '/api/info'), api(srv, '/api/model/default'), api(srv, '/api/model'), api(srv, '/api/session'),
    ]);
    const free = (models?.data ?? []).filter((m) => /free$/i.test(m.id));
    const rows = [
      `OpenCode ${info.version} is running at ${srv.base}.`,
      `Default model: ${def?.data ? `${def.data.providerID}/${def.data.id}` : 'unknown'}.`,
      free.length
        ? `Free models (${free.length}, only OpenCode itself may call them — this bridge can): ${free.slice(0, 12).map((m) => m.id).join(', ')}${free.length > 12 ? ', …' : ''}.`
        : 'No free models listed.',
      `${(sessions?.data ?? []).length} session(s) saved.`,
    ];
    return rows.join('\n');
  }
  if (name === 'sessions') {
    const rows = ((await api(srv, '/api/session'))?.data ?? [])
      .slice().sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0)).slice(0, 10);
    if (!rows.length) return 'No sessions in OpenCode yet.';
    return rows.map((s) => {
      const bits = [`- ${s.id}`];
      if (s.title) bits.push(`· "${s.title}"`);
      if (s.model) bits.push(`· ${s.model.providerID}/${s.model.id}`);
      bits.push(`· ${when(s.time?.updated ?? s.time?.created ?? Date.now())}`);
      if (s.outcome) bits.push(`· ${s.outcome}`);
      return bits.join(' ');
    }).join('\n');
  }
  let sid = a.session_id ?? null;
  let modelLine = '';
  if (!sid) {
    const body = {};
    if (a.title) body.title = String(a.title);
    if (a.directory) body.location = { directory: String(a.directory) };
    if (a.model) body.model = await modelRef(srv, String(a.model));
    const created = await api(srv, '/api/session', { method: 'POST', body });
    sid = created.data.id;
    modelLine = created.data.model ? `${created.data.model.providerID}/${created.data.model.id}` : '';
  } else {
    const info = await api(srv, `/api/session/${sid}`).catch((e) => {
      if (e.status === 404) throw new Error(`OpenCode has no session ${sid} — list them with sessions.`);
      throw e;
    });
    modelLine = info?.data?.model ? `${info.data.model.providerID}/${info.data.model.id}` : '';
  }

  if (a.prompt) {
    try {
      await api(srv, `/api/session/${sid}/prompt`, { method: 'POST', body: { text: String(a.prompt) } });
    } catch (e) {
      if (e.status !== 409) throw e; // 409: a run is already going — wait it out, then prompt
      await waitForIdle(srv, sid, tick);
      await api(srv, `/api/session/${sid}/prompt`, { method: 'POST', body: { text: String(a.prompt) } });
    }
    await waitForIdle(srv, sid, tick);
  } else {
    await waitForIdle(srv, sid, tick); // reading a busy session: wait for its current run first
  }

  const msgs = (await api(srv, `/api/session/${sid}/message`))?.data ?? [];
  const { outcome, text, model } = latestReply(msgs);
  if (model) modelLine = `${model.providerID}/${model.id}`;
  const tag = `[session ${sid}${modelLine ? ` · ${modelLine}` : ''} — pass session_id to continue it]`;
  if (outcome === 'failed') return `OpenCode's run finished without a reply (it failed — check its window for why).\n${tag}`;
  if (!outcome) return `Still running after ${Math.round(DEADLINE / 60_000)} minutes — it may be waiting for permission in the OpenCode window. Try again with only session_id to pick up the reply.\n${tag}`;
  if (!text) return `OpenCode finished (${outcome}) but its reply had no text — check its window.\n${tag}`;
  return `${text}\n\n${tag}`;
}

// ---------- stdio JSON-RPC (newline-delimited; stdout is reserved for this) ----------

const out = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const reply = (id, result) => out({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => out({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg;
  try {
    if (method === 'initialize') {
      // Echo the version the client asked for (it only offers ones it speaks) — the standard handshake.
      reply(id, { protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: SERVER });
    } else if (method === 'tools/list') {
      reply(id, { tools: TOOLS });
    } else if (method === 'tools/call') {
      const token = params?._meta?.progressToken;
      const started = Date.now();
      const tick = token === undefined || token === null ? () => {} : () => out({
        jsonrpc: '2.0', method: 'notifications/progress',
        params: { progressToken: token, progress: Math.round((Date.now() - started) / 1000), message: `OpenCode is working (${Math.round((Date.now() - started) / 1000)}s)…` },
      });
      try {
        const text = await runTool(String(params?.name), params?.arguments, tick);
        reply(id, { content: [{ type: 'text', text }] });
      } catch (e) {
        reply(id, { content: [{ type: 'text', text: String(e?.message ?? e) }], isError: true });
      }
    } else if (method === 'ping') {
      reply(id, {});
    } else if (id !== undefined && id !== null) {
      fail(id, -32601, `Unknown method ${method}`);
    }
    // Notifications (initialized, cancelled, …) need no answer.
  } catch (e) {
    if (id !== undefined && id !== null) fail(id, -32603, String(e?.message ?? e));
  }
}

let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { fail(null, -32700, 'Parse error'); continue; }
    if (msg && typeof msg.method === 'string') handle(msg); // requests and notifications alike
  }
});
// The client hung up (idle disconnect, or a call it gave up on): leave quietly.
process.stdin.on('end', () => process.exit(0));
process.stdin.on('close', () => process.exit(0));
process.on('uncaughtException', (e) => { console.error('[opencode-bridge]', e); process.exit(1); });

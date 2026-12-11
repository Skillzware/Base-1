// Models served on this computer or the user's own servers: Ollama, LM Studio, and any OpenAI-compatible server they
// add (llama.cpp, vLLM, oMLX…). gg-core finds the models and talks to them; this picks the ones Roamies can use and
// keeps their context window honest.
import {
  DEFAULT_LOCAL_ENDPOINTS, LOCAL_API_KEY_PLACEHOLDER, clearRuntimeModels, localAuthStorageKey, parseLocalModelId, probeEndpoint,
  registerRuntimeModels, toModelInfo,
} from '@kenkaiiii/gg-core';

export const OLLAMA = DEFAULT_LOCAL_ENDPOINTS.find((e) => e.id === 'ollama');
export const OLLAMA_KEY = localAuthStorageKey(OLLAMA.id);
// Hosted Ollama uses a separate Cloud API key, never the local server credential.
export const OLLAMA_CLOUD = { id: 'ollama-cloud', label: 'Ollama Cloud', baseUrl: 'https://ollama.com/v1', kind: 'ollama-cloud', cloud: true };
export const OLLAMA_CLOUD_DEFAULT = 'local/ollama-cloud/gemma4:31b';
// NVIDIA NIM hosted API, filtered strictly to NVIDIA's own chat/reasoning/vision models.
export const NVIDIA_NIM = { id: 'nvidia-nim', label: 'NVIDIA NIM', baseUrl: 'https://integrate.api.nvidia.com/v1', kind: 'nvidia-nim', cloud: true, allowText: true };
export const NVIDIA_NIM_DEFAULT = 'local/nvidia-nim/nvidia/nemotron-3-ultra-550b-a55b';
export const LMSTUDIO = { id: 'lmstudio', label: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1', kind: 'lmstudio' };
export const BUILT_IN = [OLLAMA_CLOUD, NVIDIA_NIM, OLLAMA, LMSTUDIO];
export const MAX_SERVERS = 8;
// Requests are fitted to half the window, and the system prompt and tools alone are about 12.6k tokens.
export const MIN_CONTEXT = 32_768;

// The window gg-core gives a model of this size (room for the prompt on small windows).
export const withWindow = (info, contextWindow) => ({ ...info, contextWindow, maxOutputTokens: Math.max(512, Math.min(4096, Math.floor(contextWindow / 4))) });

// A server the user added that doesn't say a model's window (hosted APIs like NVIDIA NIM list only ids) gets Roamies'
// minimum, not gg-core's 4k guess: fitted to half of 4k, every earlier turn was dropped (#150).
/** Models that use tools, seeing images or not: those that don't can still be subagents. `windows`: measured contexts by id. */
export const toolModels = (probes, windows = new Map()) => probes.filter((p) => p.reachable).flatMap((p) => p.models
  .filter((m) => m.supportsTools)
  .map((m) => {
    const base = toModelInfo(m, p.endpoint);
    const info = p.endpoint.id === 'ollama-cloud' && m.rawId === 'gemma4:31b' ? { ...base, name: 'gemma4:31b-cloud (Ollama Cloud)' } : base;
    if (m.contextWindowKnown) return info;
    if (windows.has(info.id)) return withWindow(info, windows.get(info.id));
    return p.endpoint.custom || p.endpoint.cloud ? withWindow(info, MIN_CONTEXT) : info;
  }));

/** Models Roamies can talk through: it reads screenshots and drives tools, so both are needed. */
export const localModels = (probes, windows = new Map()) => toolModels(probes, windows).filter((m) => m.supportsImages);

const okServer = (s) => s && typeof s === 'object' && typeof s.id === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(s.id)
  && !BUILT_IN.some((b) => b.id === s.id) && typeof s.label === 'string' && typeof s.baseUrl === 'string';

/** Ollama, LM Studio, then the servers the user added (`config.localServers`: { id, label, baseUrl, images }). */
export const serverList = (saved) => [...BUILT_IN, ...(Array.isArray(saved) ? saved : []).filter(okServer).slice(0, MAX_SERVERS).map((s) => ({
  id: s.id, label: s.label, baseUrl: s.baseUrl, kind: 'custom', custom: true,
  // Off means "let the server say" (llama.cpp reports it), not "never".
  ...(s.images === true ? { supportsImages: true } : {}),
}))];

/** The server a local model id runs on, from the list. */
export const serverFor = (servers, modelId) => servers.find((s) => s.id === parseLocalModelId(modelId ?? '')?.endpointId);

/** The address as Roamies stores it: http(s), no key or query in it, and `/v1` when only the host was given. Else null. */
export function serverUrl(text) {
  let u;
  try { u = new URL(String(text ?? '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const path = u.pathname.replace(/\/+$/, '');
  return `${u.origin}${path || '/v1'}`;
}

/** A new server for `config.localServers`, from the Add a server form. → { server } or { error } in the user's words. */
export function newServer(saved, { label, baseUrl, images } = {}) {
  const list = Array.isArray(saved) ? saved.filter(okServer) : [];
  const name = String(label ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!name) return { error: 'Give the server a name.' };
  const url = serverUrl(baseUrl);
  if (!url) return { error: 'That address doesn\'t look right. It should start with http:// or https://, like http://127.0.0.1:8080/v1' };
  if (list.length >= MAX_SERVERS) return { error: `You can add up to ${MAX_SERVERS} servers. Remove one first.` };
  if (list.some((s) => s.baseUrl === url)) return { error: 'That server is already on the list.' };
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'server';
  const taken = new Set([...BUILT_IN, ...list].map((s) => s.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return { server: { id, label: name, baseUrl: url, images: images === true } };
}

/** The key saved for a server, if it has a real one. */
export async function storedKey(auth, id) {
  const token = (await auth.getCredentials(localAuthStorageKey(id)).catch(() => null))?.accessToken;
  return token && token !== LOCAL_API_KEY_PLACEHOLDER ? token : undefined;
}

const onServer = (id) => (m) => m.provider === 'local' && parseLocalModelId(m.id)?.endpointId === id;

/** Takes a server's models out of the Model menu (after it's removed). */
export const forgetLocal = (id) => clearRuntimeModels(onServer(id));

async function probeOllamaCloud(server, { timeoutMs = 8000 } = {}) {
  const root = server.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = { Accept: 'application/json', ...(server.apiKey ? { Authorization: `Bearer ${server.apiKey}` } : {}) };
    const res = await fetch(`${root}/api/tags`, { headers, signal: ctrl.signal });
    if (res.status === 401 || res.status === 403) {
      return { endpoint: server, reachable: false, reason: `${server.baseUrl} rejected the API key (HTTP ${res.status})`, models: [] };
    }
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.models)) {
        const models = data.models
          .map((m) => {
            const rawId = typeof m?.model === 'string' && m.model ? m.model : m?.name;
            if (typeof rawId !== 'string' || !rawId) return null;
            const caps = Array.isArray(m.capabilities) ? m.capabilities : [];
            if (caps.includes('embedding') && !caps.includes('completion')) return null;
            return {
              rawId,
              endpointId: server.id,
              contextWindow: 4096,
              contextWindowKnown: false,
              supportsTools: caps.length ? caps.includes('tools') : true,
              supportsImages: caps.includes('vision'),
              supportsThinking: caps.includes('thinking'),
            };
          })
          .filter(Boolean);
        return { endpoint: server, reachable: true, models };
      }
    }
  } catch {
    // Fall back to gg-core's Ollama probe (/v1/models + /api/show) if /api/tags fails.
  } finally {
    clearTimeout(timer);
  }
  const p = await probeEndpoint({ ...server, kind: 'ollama' }, { timeoutMs });
  return { ...p, endpoint: server };
}

const NVIDIA_EXCLUDE = /(?:embed|rerank|nvclip|safety|guard|detector|translate|ising-calibration)/i;
const NVIDIA_VISION = /(?:^|[-_/])(?:vl|omni|vision|cosmos-reason)(?:[-_/.0-9]|$)/i;

async function probeNvidiaNim(server, { timeoutMs = 8000 } = {}) {
  const p = await probeEndpoint(server, { timeoutMs });
  if (!p.reachable) return p;
  const models = p.models
    .filter((m) => m.rawId.startsWith('nvidia/') && !NVIDIA_EXCLUDE.test(m.rawId))
    .map((m) => ({
      ...m,
      supportsTools: true,
      supportsImages: NVIDIA_VISION.test(m.rawId),
      supportsThinking: true,
    }));
  return { ...p, models };
}

/**
 * Asks one server what it serves and registers its models that use tools (text-only ones are for subagents), leaving
 * other servers' alone. `save`: also store its `local:<id>` credential, with `apiKey` (only when it answered).
 * → { ok, reason, models, text, all }: `models` can also see images (or all usable models when `server.allowText` is set),
 * `text` counts those that can't (subagents only), `all` counts every chat model.
 */
export async function connectLocal(auth, server, { save = false, apiKey, windows, probe } = {}) {
  const key = apiKey || await storedKey(auth, server.id);
  const runProbe = probe ?? (server.id === OLLAMA_CLOUD.id ? probeOllamaCloud : server.id === NVIDIA_NIM.id ? probeNvidiaNim : probeEndpoint);
  const p = await runProbe(key ? { ...server, apiKey: key } : server, { timeoutMs: server.cloud ? 8000 : 1500 });
  if (!p.reachable) return { ok: false, reason: p.reason ?? 'not running', models: [], all: 0 };
  const usable = toolModels([p], windows), models = server.allowText ? usable : usable.filter((m) => m.supportsImages);
  clearRuntimeModels(onServer(server.id));
  registerRuntimeModels(usable);
  if (save) await auth.setLocalEndpoint(server.id, server.baseUrl, key);
  return { ok: true, models, text: usable.length - models.length, all: p.models.length };
}

/** Refreshes every connected server at once; the models of servers not connected leave the menu. → Map id → result. */
export async function syncLocal(auth, servers, { windows, probe } = {}) {
  const on = [];
  for (const s of servers) if (await auth.hasCredentials(localAuthStorageKey(s.id)).catch(() => false)) on.push(s);
  clearRuntimeModels((m) => m.provider === 'local' && !on.some((s) => onServer(s.id)(m)));
  const results = await Promise.all(on.map((s) => connectLocal(auth, s, { windows, probe }).catch(() => ({ ok: false, models: [], all: 0 }))));
  return new Map(on.map((s, i) => [s.id, results[i]]));
}

/** What to say when a server is connected but none of its models can be used. `short`: one line, for its row. */
export function noModelsNote(server, all, short = false) {
  if (server.id === 'ollama-cloud') return short ? 'No compatible cloud models found.' : "Ollama Cloud didn't return a model that can use tools and see images.";
  if (server.id === 'nvidia-nim') return short ? 'No NVIDIA models found.' : "NVIDIA NIM didn't return any usable NVIDIA models.";
  if (short) return server.id === 'ollama' ? 'None can see images. Try: ollama pull qwen3-vl:8b'
    : server.id === 'lmstudio' ? 'None can see images. Get Qwen3-VL 8B in LM Studio.'
    : all ? 'None marked as seeing images. Re-add to change.' : 'No models served.';
  if (server.id === 'ollama') return "None of Ollama's models can see images. Get one with: ollama pull qwen3-vl:8b";
  if (server.id === 'lmstudio') return all ? 'None of the models in LM Studio can see images. Download a vision model in LM Studio (Qwen3-VL 8B is a good start).' : 'LM Studio has no models yet. Download a vision model in LM Studio (Qwen3-VL 8B is a good start).';
  return all ? `${server.label} didn't say its models can see images. If they can, remove it and add it again with "Its models can see images" on.` : `${server.label} isn't serving any models.`;
}

/** Why a server that's connected isn't answering, in plain words. */
export const downNote = (server, reason) => (/rejected the API key/.test(reason ?? '')
  ? `${server.label} rejected the key. Remove it and add it again with the right key.`
  : server.cloud ? `${server.label} couldn't be reached.` : `${server.label} isn't running${server.custom ? ` at ${server.baseUrl}` : ''}.`);

/** What to tell the user when a server serves too small a context, else ''. */
// Lite mode (#73) sends far less each time, so half the memory is enough.
export const LITE_MIN_CONTEXT = 16_384;
export const contextNote = (window, server = OLLAMA, lite = false) => {
  const min = lite ? LITE_MIN_CONTEXT : MIN_CONTEXT, need = `${min / 1024}k`;
  if (!window || window >= min) return '';
  const k = Math.round(window / 1024);
  if (server.id === 'ollama') return `Ollama gives this model only ${k}k tokens of memory, too little for me to work well. In Ollama's settings, set Context length to ${need} or more (or start it with OLLAMA_CONTEXT_LENGTH=${min}), then pick the model again.`;
  if (server.id === 'lmstudio') return `LM Studio gives this model only ${k}k tokens of memory (or hasn't loaded it yet), too little for me to work well. In LM Studio, load it with Context Length set to ${need} or more, then pick the model again.`;
  return `${server.label} says this model has only ${k}k tokens of memory, too little for me to work well. Start it with a context of ${need} or more, then pick the model again.`;
};
// A model's size from its name ("qwen3.5:9b", "gemma-4-e4b-it", "llama-3.2-3B-instruct"), in billions; null when the
// name doesn't say. Small (9B or less) is when Lite mode is suggested.
export const modelBillions = (id) => {
  const m = /(?:^|[^a-z0-9.])e?(\d+(?:\.\d+)?)b(?![a-z0-9])/i.exec(String(id ?? ''));
  return m ? Number(m[1]) : null;
};
export const isSmallModel = (id) => { const b = modelBillions(id); return b != null && b <= 9; };

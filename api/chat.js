'use strict';
// Serverless proxy for the Sponsor Growth Center copilot (Vercel Node function).
// The Gemini API key lives only in the GEMINI_API_KEY environment variable. The browser never sees it.
// It forwards a whitelisted subset of the request (contents, tools) and tries the models in GEMINI_MODELS in order.
const DEFAULT_MODELS = 'gemini-3.5-flash,gemini-3.5-flash-lite,gemini-2.5-flash';
const MAX_BODY = 400 * 1024, MAX_TURNS = 80, WINDOW_MS = 60 * 1000, MAX_PER_WINDOW = 20;
const hits = new Map(); // best-effort per-instance rate limit
const SYSTEM_NOTE = 'You are the Sponsor Growth Center copilot. Follow the instructions in the first user message exactly. Never invent numbers; use the tools.';

function limited(ip, now) {
  const arr = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= MAX_PER_WINDOW) { hits.set(ip, arr); return true; }
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 2000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  return false;
}
function cors(req, res) {
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  if (origin && allowed.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'content-type');
}
function send(res, code, obj) { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(obj)); }
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) throw Object.assign(new Error('request too large'), { status: 413 }); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
function sanitize(b) {
  if (!b || !Array.isArray(b.contents) || !b.contents.length || b.contents.length > MAX_TURNS) throw Object.assign(new Error('bad request: contents'), { status: 400 });
  const out = { contents: b.contents, systemInstruction: { parts: [{ text: SYSTEM_NOTE }] }, generationConfig: { temperature: 0.2, maxOutputTokens: 4096 } };
  if (Array.isArray(b.tools) && b.tools.length) {
    const d = b.tools[0] && b.tools[0].functionDeclarations;
    if (!Array.isArray(d) || d.length > 20) throw Object.assign(new Error('bad request: tools'), { status: 400 });
    out.tools = [{ functionDeclarations: d }];
  }
  return out;
}
module.exports = async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const keys = (process.env.GEMINI_API_KEY || '').split(',').map((k) => k.trim()).filter(Boolean); // several keys may be listed: the next one is used when one is out of quota
  const key = keys[0];
  if (req.method === 'GET') return send(res, 200, { ok: true, configured: !!key });
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  if (!key) return send(res, 503, { error: 'GEMINI_API_KEY is not set on the server' });
  const ip = String((req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown')).split(',')[0].trim();
  if (limited(ip, Date.now())) return send(res, 429, { error: 'too many requests, wait a minute' });
  let body; try { body = sanitize(await readBody(req)); } catch (e) { return send(res, e.status || 400, { error: e.status ? e.message : 'bad request: invalid JSON' }); }
  const models = (process.env.GEMINI_MODELS || DEFAULT_MODELS).split(',').map((s) => s.trim()).filter(Boolean);
  const doFetch = global.__SGC_FETCH || fetch; let last = { status: 502, msg: 'no model answered' };
  const clean = (m) => keys.reduce((t, k) => t.split(k).join('***'), String(m)).slice(0, 300);
  for (const k of keys) {
    for (const m of models) {
      let r, j;
      try {
        r = await doFetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': k }, body: JSON.stringify(body) });
        j = await r.json();
      } catch (e) { last = { status: 502, msg: 'could not reach the model provider' }; continue; }
      if (r.ok) { j.model = m; return send(res, 200, j); }
      const msg = clean((j && j.error && j.error.message) || 'model error ' + r.status);
      last = { status: r.status === 429 ? 429 : 502, msg };
      if (r.status === 401 || r.status === 403 || (r.status === 400 && /api key/i.test(msg))) break; // this key is bad or blocked: next key
      if (r.status === 400) return send(res, 502, { error: msg });                                       // our request is wrong: no key will help
    }
  }
  return send(res, last.status, { error: last.msg });
};
module.exports._hits = hits;

'use strict';
/* Browser adapter for the standalone deployment: runs the copilot's tool loop in the page and asks a model through the
   serverless endpoint (/api/chat) for each step. The API key never reaches the browser; the endpoint holds it.
   It exposes the same shape as the Claude runtime's `sample`, so copilot.js does not care which one it has. */
(function (root) {
  const MAX_STEPS = 8;
  const MODELS = () => (root.SGC_MODELS || 'gemini-3.5-flash,gemini-3.5-flash-lite,gemini-2.5-flash').split(',').map((x) => x.trim()).filter(Boolean);
  const GURL = (m) => 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent';
  const SYSTEM_NOTE = 'You are the Sponsor Growth Center copilot. Follow the instructions in the first user message exactly. Never invent numbers; use the tools.';
  const STORE = 'sgc_gemini_keys_v1'; let mem = null; // keys live only in this browser's storage and are sent only to Google
  const load = () => { try { const j = JSON.parse(root.localStorage.getItem(STORE) || '[]'); return Array.isArray(j) ? j.filter((k) => k && typeof k.key === 'string') : []; } catch (e) { return mem || []; } };
  const save = (a) => { mem = a; try { root.localStorage.setItem(STORE, JSON.stringify(a)); } catch (e) { /* storage blocked: keep in memory for this page load */ } };
  let lastGood = 0;
  const Keys = {
    // keys look like AIza... (older) or AQ.Ab... (newer, contains a dot); accept anything plausible and let Google be the judge
    valid: (k) => /^[A-Za-z0-9_.\-]{20,160}$/.test(String(k || '').trim()),
    list() { const now = Date.now(); return load().map((k, i) => ({ id: i, hint: '…' + k.key.slice(-4), status: k.until && k.until > now ? (k.why || 'cooling down') : 'ready', until: k.until && k.until > now ? k.until : 0 })); },
    add(raw) { const out = { added: 0, duplicate: 0, invalid: 0 }; const a = load(); for (const t of String(raw || '').split(/[\s,;]+/).filter(Boolean)) { if (!Keys.valid(t)) out.invalid++; else if (a.some((k) => k.key === t)) out.duplicate++; else { a.push({ key: t }); out.added++; } } save(a); return out; },
    remove(i) { const a = load(); a.splice(i, 1); save(a); }, clear() { save([]); },
    reset() { save(load().map((k) => ({ key: k.key }))); },
    _mark(key, ms, why) { const a = load(); const k = a.find((x) => x.key === key); if (k) { k.until = Date.now() + ms; k.why = why; save(a); } },
    _order() { const now = Date.now(); const a = load(); const n = a.length; const o = []; for (let i = 0; i < n; i++) { const k = a[(lastGood + i) % n]; if (!k.until || k.until <= now) o.push(k.key); } return o; },
    _good(key) { const a = load(); const i = a.findIndex((x) => x.key === key); if (i >= 0) lastGood = i; },
  };
  const scrub = (m, keys) => keys.reduce((t, k) => t.split(k).join('***'), String(m || '')).slice(0, 300);
  // Talks to Google directly with the user's own keys, moving to the next key when one is rejected or out of quota.
  async function direct(body, signal) {
    const keys = Keys._order(); const all = load().map((k) => k.key); const sent = { contents: body.contents, systemInstruction: { parts: [{ text: SYSTEM_NOTE }] }, generationConfig: { temperature: 0.2, maxOutputTokens: 4096 } }; if (body.tools) sent.tools = body.tools;
    let reason = 'all saved keys are exhausted or rejected', usedAny = false;
    for (const key of keys) {
      for (const m of MODELS()) {
        let r, j; usedAny = true;
        try { r = await fetchFn()(GURL(m), { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(sent), signal }); j = await r.json(); }
        catch (e) { if (e && e.name === 'AbortError') throw e; reason = 'could not reach Google'; continue; }
        if (r.ok) { Keys._good(key); j.model = m; return j; }
        const msg = scrub((j && j.error && j.error.message) || 'model error ' + r.status, all);
        if (r.status === 404 || r.status >= 500) { reason = msg; continue; }           // this model is not available: try the next one
        if (r.status === 429) { reason = msg; continue; }                              // quota is per model, so another model may still answer
        if (r.status === 401 || r.status === 403 || (r.status === 400 && /api key/i.test(msg))) { Keys._mark(key, 60 * 60 * 1000, 'rejected'); reason = msg; break; } // bad or blocked key: skip it for an hour
        throw err(msg, 'http_' + r.status);                                           // our request is wrong: another key will not help
      }
      if (load().find((k) => k.key === key && k.until > Date.now())) continue;
      Keys._mark(key, 5 * 60 * 1000, 'out of quota'); // every model refused this key: rest it for 5 minutes
    }
    const e = err(usedAny ? 'Google refused every saved key (' + reason + ')' : 'all saved keys are resting after errors, add another or wait a few minutes', 'keys_exhausted'); e.own = true; throw e;
  }
  const base = () => (root.SGC_API_BASE || '').replace(/\/$/, '');
  const fetchFn = () => (root.SGC_FETCH || root.fetch).bind(root);
  const err = (msg, code) => { const e = new Error(msg); if (code) e.code = code; return e; };
  // Gemini wants upper-case type names and rejects some JSON-Schema keys.
  function toSchema(s) {
    if (!s || typeof s !== 'object') return s;
    const o = {};
    for (const [k, v] of Object.entries(s)) {
      if (k === 'additionalProperties' || k === '$schema') continue;
      if (k === 'type' && typeof v === 'string') o.type = v.toUpperCase();
      else if (k === 'properties') o.properties = Object.fromEntries(Object.entries(v).map(([n, p]) => [n, toSchema(p)]));
      else if (k === 'items') o.items = toSchema(v);
      else o[k] = v;
    }
    return o;
  }
  function declarations(tools) {
    return (tools || []).map((t) => {
      const d = { name: t.name, description: t.description || '' };
      const sch = toSchema(t.inputSchema);
      if (sch && sch.properties && Object.keys(sch.properties).length) d.parameters = sch; // empty-parameter tools must omit it
      return d;
    });
  }
  let serverOk = null; // result of the last check: does the server hold a key?
  async function post(body, signal) {
    if (load().length) {
      try { return await direct(body, signal); }
      catch (e) { if (!(e && e.code === 'keys_exhausted' && serverOk)) throw e; } // own keys all failed: use the server's key if it has one
    }
    let r;
    try { r = await fetchFn()(base() + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }); }
    catch (e) { if (e && e.name === 'AbortError') throw e; throw err('could not reach the AI endpoint', 'network'); }
    let j = null; try { j = await r.json(); } catch (e) { j = null; }
    if (!r.ok) throw err((j && j.error) || 'the AI endpoint returned ' + r.status, r.status === 429 ? 'rate_limited' : 'http_' + r.status);
    return j;
  }
  async function check() {
    let st = { ok: false, configured: false };
    try { const r = await fetchFn()(base() + '/api/chat', { method: 'GET' }); if (r.ok) { const j = await r.json(); st = { ok: !!(j && j.ok), configured: !!(j && j.configured) }; } } catch (e) { /* no server: own keys can still work */ }
    serverOk = st.ok && st.configured; const own = load().length;
    return { ok: st.ok || own > 0, configured: serverOk || own > 0, server: serverOk, own };
  }
  // messages: [{role:'user'|'assistant', content}]; opts: { tools, signal, onText }
  async function sample(messages, opts) {
    opts = opts || {}; const tools = opts.tools || [];
    const contents = messages.filter((m) => m.content).map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.content }] }));
    const decl = declarations(tools); let text = '';
    for (let step = 0; step < MAX_STEPS; step++) {
      const body = { contents }; if (decl.length) body.tools = [{ functionDeclarations: decl }];
      const j = await post(body, opts.signal);
      const cand = j && j.candidates && j.candidates[0]; const parts = (cand && cand.content && cand.content.parts) || [];
      if (!cand) throw err((j && j.promptFeedback && j.promptFeedback.blockReason) ? 'the model blocked this request' : 'the model returned no answer', 'empty');
      const calls = parts.filter((p) => p.functionCall);
      const said = parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
      if (said) { text = said; if (opts.onText) opts.onText({ text }); }
      if (!calls.length) return { text };
      contents.push({ role: 'model', parts }); // verbatim, so thought signatures survive
      const out = [];
      for (const p of calls) {
        const t = tools.find((x) => x.name === p.functionCall.name); let result;
        try { if (!t) throw new Error('unknown tool ' + p.functionCall.name); result = await t.execute(p.functionCall.args || {}); }
        catch (e) { result = { error: (e && e.message) || 'tool failed' }; }
        out.push({ functionResponse: { name: p.functionCall.name, response: result && typeof result === 'object' && !Array.isArray(result) ? result : { result } } });
      }
      contents.push({ role: 'user', parts: out });
    }
    return { text: text || 'I used too many steps without reaching an answer. Please ask a narrower question.' };
  }
  root.SGC_REMOTE = { check, sample, keys: Keys, _declarations: declarations, _toSchema: toSchema };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.SGC_REMOTE;
})(typeof window !== 'undefined' ? window : globalThis);

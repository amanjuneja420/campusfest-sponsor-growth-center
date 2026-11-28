'use strict';
/* Sponsor Growth Center - UI, persistence and actions. Analytics live in engine.js; the copilot lives in copilot.js. */
(function () {
  const E = window.Engine;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => (n == null || isNaN(n) ? '–' : '₹' + Math.round(n).toLocaleString('en-IN'));
  const lakh = (n) => (n == null || isNaN(n) ? '–' : '₹' + (n / 100000).toFixed(2) + 'L');
  const pc = (x) => (x == null || isNaN(x) ? '–' : Math.round(x * 100) + '%');
  const num = (n, d) => (n == null || isNaN(n) ? '–' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: d == null ? 0 : d }));
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);

  const TABS = [['overview', 'Overview'], ['campaigns', 'Campaigns'], ['pipeline', 'Pipeline'], ['plan', 'Plan and bets'], ['actions', 'Actions'], ['data', 'Data and edits']];
  const STAGE_LABEL = { prospecting: 'Prospecting', contacted: 'Contacted', proposal_sent: 'Proposal sent', negotiating: 'Negotiating', partner_confirmed: 'Confirmed', lost: 'Lost', withdrawn: 'Withdrawn' };
  const VERDICT_CLASS = { SCALE: 'good', FIX: 'warn', CUT: 'bad', WATCH: '', 'NO DATA': '' };

  const S = {
    raw: null, ops: [], tasks: [], asof: null, live: null, tab: 'overview', model: null, modelKey: '',
    scen: 'base', params: null, selCamp: null, filters: { stage: '', camp: '', owner: '', q: '' }, taskOwner: '',
    storeMode: 'local', aiMode: 'checking',
  };

  // ------------------------------------------------------------------ store (db capability, else localStorage)
  const LS_KEY = 'sgc_v1_edits';
  const Store = {
    db: null,
    docsOf(snap) {
      if (!snap) return [];
      let arr = [];
      if (Array.isArray(snap)) arr = snap; else if (snap.docs) arr = snap.docs; else if (typeof snap.forEach === 'function') snap.forEach((d) => arr.push(d));
      return arr.map((d) => {
        let v = typeof d.data === 'function' ? d.data() : (d.data && typeof d.data === 'object' ? d.data : d);
        return Object.assign({}, v, { _id: d.id || (v && v.id) });
      });
    },
    async init() {
      try { const c = window.claude; this.db = c && c.use ? await c.use('db') : null; } catch (e) { this.db = null; }
      if (this.db) {
        try {
          await new Promise((resolve) => {
            let n = 0; const done = () => { if (++n === 2) resolve(); };
            const t = setTimeout(resolve, 10000);
            this.db.collection('ops').onSnapshot((snap) => { S.ops = this.docsOf(snap).map(this.cleanOp).filter(Boolean).sort((a, b) => (a.ts || '').localeCompare(b.ts || '')); S.modelKey = ''; if (n >= 2) render(); done(); clearTimeout(t); }, () => { done(); });
            this.db.collection('tasks').onSnapshot((snap) => { S.tasks = this.docsOf(snap).filter((x) => x && x.title); if (n >= 2) render(); done(); }, () => { done(); });
          });
          S.storeMode = 'db'; return;
        } catch (e) { this.db = null; }
      }
      S.storeMode = 'local';
      try { const j = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); S.ops = j.ops || []; S.tasks = j.tasks || []; } catch (e) { S.ops = []; S.tasks = []; }
    },
    cleanOp(o) { if (!o || !o.row || !o.kind) return null; return { id: o.id || o._id, kind: o.kind, row: o.row, note: o.note || '', by: o.by || '', ts: o.ts || '', group: o.group || o.id || o._id }; },
    saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify({ ops: S.ops, tasks: S.tasks })); } catch (e) { /* storage may be unavailable */ } },
    async fallback(err) { this.db = null; S.storeMode = 'local'; toast('Shared storage refused the write (' + (err && (err.message || err.code) || 'not permitted') + '). Changes are kept in this browser.'); this.saveLocal(); },
    async put(coll, obj) {
      if (this.db) { try { await this.db.doc(coll + '/' + obj.id).set(obj); return; } catch (e) { await this.fallback(e); } }
      this.saveLocal();
    },
    async del(coll, id) {
      if (this.db) { try { await this.db.doc(coll + '/' + id).delete(); return; } catch (e) { await this.fallback(e); } }
      this.saveLocal();
    },
  };

  async function addOps(ops) {
    const group = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    for (const o of ops) {
      const op = { id: 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: o.kind, row: o.row, note: o.note || '', by: o.by || 'user', ts: new Date().toISOString(), group };
      S.ops.push(op); await Store.put('ops', op);
    }
    S.modelKey = ''; render();
  }
  async function undoGroup(group) {
    const del = S.ops.filter((o) => o.group === group);
    S.ops = S.ops.filter((o) => o.group !== group);
    for (const o of del) await Store.del('ops', o.id);
    S.modelKey = ''; render();
  }
  async function saveTask(t) {
    t.updated_at = new Date().toISOString();
    const i = S.tasks.findIndex((x) => x.id === t.id);
    if (i >= 0) S.tasks[i] = t; else S.tasks.push(t);
    await Store.put('tasks', t); render();
  }
  async function deleteTask(id) { S.tasks = S.tasks.filter((t) => t.id !== id); await Store.del('tasks', id); render(); }
  async function resetEdits() {
    for (const o of S.ops.slice()) await Store.del('ops', o.id);
    S.ops = []; S.modelKey = ''; Store.saveLocal(); render();
  }

  // ------------------------------------------------------------------ model
  function model() {
    const key = S.asof + '|' + S.ops.length + '|' + S.ops.map((o) => o.id).join(',').length;
    if (S.modelKey !== key) { S.model = E.compute(S.raw, S.ops, S.asof); S.modelKey = key; }
    return S.model;
  }
  const canEdit = () => S.asof === S.live;
  const ownerNames = () => Array.from(new Set(S.raw.opp_history.map((h) => h.owner_name).concat(S.raw.brands.map((b) => b.owner_name)))).sort();
  const ownerId = (name) => { const h = S.raw.opp_history.find((x) => x.owner_name === name) || S.raw.brands.find((x) => x.owner_name === name); return h ? h.owner_id : 'T00'; };
  function nextStamp(prev) {
    const floor = S.live + 'T18:00:00';
    const p = prev ? new Date(prev + 'Z').getTime() + 60000 : 0;
    const f = new Date(floor + 'Z').getTime();
    const t = new Date(Math.max(p, f)).toISOString().slice(0, 19);
    if (t > S.live + 'T23:59:59') throw new Error('No room left on the live date for another version of this record.');
    return t;
  }

  // ------------------------------------------------------------------ edit actions (used by the UI and by copilot-confirmed proposals)
  const Actions = {
    updateOpportunity(oppId, patch) {
      if (!canEdit()) throw new Error('Edits are only allowed on the live date (' + S.live + '). Set "Data as of" back to it.');
      const m = model();
      const cache = m._internal.P.cache;
      const last = E.latestVersions(cache.OH, 'opportunity_id', 'effective_at', 'history_id', m.cut).get(oppId);
      if (!last) throw new Error('Opportunity ' + oppId + ' was not found at this date.');
      const stage = patch.stage || last.stage;
      if (!E.STAGES.includes(stage)) throw new Error('Unknown stage: ' + stage);
      const proposed = patch.proposed_value_inr != null ? Number(patch.proposed_value_inr) : last.proposed_value_inr;
      if (!(proposed >= 0)) throw new Error('Proposed value must be zero or more.');
      let confirmed = 0;
      if (stage === 'partner_confirmed') confirmed = patch.confirmed_value_inr != null && patch.confirmed_value_inr !== '' ? Number(patch.confirmed_value_inr) : proposed;
      const owner = patch.owner_name || last.owner_name;
      const row = E.newOppHistoryRow(last, { stage, proposed_value_inr: proposed, confirmed_value_inr: confirmed, owner_name: owner, owner_id: ownerId(owner) }, nextStamp(last.effective_at));
      return addOps([{ kind: 'opp_history', row, note: patch.note || '', by: patch.by }]);
    },
    createOpportunity(p) {
      if (!canEdit()) throw new Error('Edits are only allowed on the live date (' + S.live + ').');
      const m = model();
      const brand = S.raw.brands.find((b) => b.brand_id === p.brand_id);
      if (!brand) throw new Error('Unknown brand ' + p.brand_id);
      const q = m._internal.qualByBrand.get(p.brand_id);
      const contacts = S.raw.contacts.filter((c) => c.brand_id === p.brand_id);
      const contact = contacts.find((c) => c.contact_id === p.contact_id) || contacts[0];
      const campId = p.campaign_id || (q && q.sponsor_campaign_id) || 'SC02';
      const camp = S.raw.campaigns.find((c) => c.sponsor_campaign_id === campId);
      const id = E.nextOppId(m._internal.P.T.opportunities);
      const at = nextStamp(null);
      const stage = p.stage || 'proposal_sent';
      const value = Number(p.proposed_value_inr || (m.kpi.avgDeal ? Math.round(m.kpi.avgDeal / 5000) * 5000 : 90000));
      const owner = p.owner_name || brand.owner_name;
      const staticRow = { opportunity_name: brand.brand_name + ' festival partnership', brand_name: brand.brand_name, primary_contact_name: contact ? contact.contact_name : '', originating_campaign_name: camp ? camp.campaign_name : '', support_type: p.support_type || 'cash', created_at: at, opportunity_id: id, brand_id: brand.brand_id, primary_contact_id: contact ? contact.contact_id : '', sponsor_campaign_id: campId };
      const hist = { opportunity_name: staticRow.opportunity_name, brand_name: brand.brand_name, stage, proposed_value_inr: value, confirmed_value_inr: stage === 'partner_confirmed' ? value : 0, owner_name: owner, effective_at: at, history_id: 'OHU-' + Date.now().toString(36), opportunity_id: id, brand_id: brand.brand_id, owner_id: ownerId(owner) };
      return addOps([{ kind: 'opportunity', row: staticRow, note: p.note || '', by: p.by }, { kind: 'opp_history', row: hist, note: p.note || '', by: p.by }]);
    },
    updateQualification(p) {
      if (!canEdit()) throw new Error('Edits are only allowed on the live date (' + S.live + ').');
      const m = model();
      const brand = S.raw.brands.find((b) => b.brand_id === p.brand_id);
      if (!brand) throw new Error('Unknown brand ' + p.brand_id);
      if (!['unreviewed', 'engaged', 'qualified', 'unqualified', 'dormant'].includes(p.status)) throw new Error('Unknown status ' + p.status);
      const last = E.latestVersions(m._internal.P.cache.Q, 'brand_id', 'effective_at', 'history_id', m.cut).get(p.brand_id);
      const camp = S.raw.campaigns.find((c) => c.sponsor_campaign_id === (last ? last.sponsor_campaign_id : 'SC02'));
      const row = { brand_name: brand.brand_name, qualification_status: p.status, reason: p.reason || 'Updated in the Growth Center.', source_campaign_name: camp ? camp.campaign_name : '', effective_at: nextStamp(last ? last.effective_at : null), history_id: 'BQU-' + Date.now().toString(36), brand_id: brand.brand_id, sponsor_campaign_id: camp ? camp.sponsor_campaign_id : 'SC02' };
      return addOps([{ kind: 'qualification', row, note: p.note || '', by: p.by }]);
    },
    logInteraction(p) {
      if (!canEdit()) throw new Error('Edits are only allowed on the live date (' + S.live + ').');
      const m = model();
      const brand = S.raw.brands.find((b) => b.brand_id === p.brand_id);
      const contact = S.raw.contacts.find((c) => c.contact_id === p.contact_id) || S.raw.contacts.find((c) => c.brand_id === p.brand_id);
      const camp = S.raw.campaigns.find((c) => c.sponsor_campaign_id === p.campaign_id);
      if (!brand || !contact || !camp) throw new Error('Pick a brand, contact and campaign.');
      const okOutcome = { outreach_sent: ['sent'], replied: ['positive', 'neutral', 'not_interested', 'wrong_contact'], meeting_booked: ['scheduled'], meeting_held: ['attended'], opt_out: ['do_not_contact'] };
      if (!okOutcome[p.event_type] || !okOutcome[p.event_type].includes(p.outcome)) throw new Error('That outcome does not fit that event type.');
      const roots = m._internal.I.filter((r) => r.brand_id === brand.brand_id && r.contact_id === contact.contact_id && E.ROOT_EVENTS.includes(r.event_type)).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
      const origin = p.event_type === 'outreach_sent' ? null : (roots[0] ? roots[0].interaction_id : null);
      const last = m._internal.I.filter((r) => r.brand_id === brand.brand_id).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))[0];
      const id = 'SIU-' + Date.now().toString(36);
      const row = { brand_name: brand.brand_name, contact_name: contact.contact_name, campaign_name: camp.campaign_name, channel: camp.channel, event_type: p.event_type, outcome: p.outcome, summary: p.summary || 'Logged in the Growth Center.', occurred_at: nextStamp(last ? last.occurred_at : null), interaction_id: id, attempt_id: roots[0] && origin ? roots[0].attempt_id : 'SAU-' + id.slice(4), origin_interaction_id: origin, brand_id: brand.brand_id, contact_id: contact.contact_id, sponsor_campaign_id: camp.sponsor_campaign_id, owner_id: camp.owner_id };
      return addOps([{ kind: 'interaction', row, note: p.note || '', by: p.by }]);
    },
    createTask(p) {
      const t = { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: String(p.title || '').trim(), owner: p.owner || p.owner_name || '', due: p.due || p.due_date || '', priority: p.priority || 'medium', status: p.status || 'todo', link: p.link || null, notes: p.notes || '', source: p.source || 'manual', created_at: new Date().toISOString() };
      if (!t.title) throw new Error('A task needs a title.');
      return saveTask(t);
    },
  };

  // ------------------------------------------------------------------ small UI helpers
  let toastTimer;
  function toast(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:9px 14px;border-radius:8px;z-index:50;max-width:min(560px,90vw);font-size:13px'; document.body.appendChild(el); }
    el.textContent = msg; el.style.display = 'block'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.style.display = 'none'; }, 5200);
  }
  function openDialog(title, body, okText, onOk, extra) {
    const dlg = $('#dlg'); $('#dlgtitle').textContent = title; $('#dlgbody').innerHTML = body;
    const ft = $('#dlgft'); ft.innerHTML = '';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn'; cancel.textContent = okText ? 'Cancel' : 'Close'; cancel.onclick = () => dlg.close(); ft.appendChild(cancel);
    if (okText) {
      const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn primary'; ok.textContent = okText;
      ok.onclick = async () => { const errEl = $('#dlgerr'); if (errEl) errEl.textContent = ''; try { const r = await onOk(); if (r) { if (errEl) errEl.textContent = r; return; } dlg.close(); } catch (e) { if (errEl) errEl.textContent = e.message; } };
      ft.appendChild(ok);
    }
    if (extra) extra();
    $('#dlgx').onclick = () => dlg.close();
    if (!dlg.open) dlg.showModal();
  }
  const optList = (arr, sel) => arr.map((o) => { const v = typeof o === 'object' ? o.v : o, l = typeof o === 'object' ? o.l : o; return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('');
  const stageChip = (s) => '<span class="pill ' + ({ partner_confirmed: 'good', lost: 'bad', withdrawn: 'bad', negotiating: 'acc', proposal_sent: 'acc' }[s] || '') + '">' + esc(STAGE_LABEL[s] || s) + '</span>';
  const verdictChip = (v) => '<span class="pill ' + (VERDICT_CLASS[v.label] || '') + '" title="' + esc(v.reason) + '">' + esc(v.label) + '</span>';

  // ------------------------------------------------------------------ charts
  function trendSVG(m) {
    const W = 640, H = 330, L = 34, R = 74, T = 14, B = 26;
    const pts = m.series; if (!pts.length) return '';
    const goalsQ = m.targets.map((t) => t.qualified_brands_goal), goalsS = m.targets.map((t) => t.confirmed_partnerships_goal);
    const maxY = Math.max(10, ...pts.map((p) => p.qualified), ...goalsQ.filter((g, i) => m.targets[i].effective_at <= m.cut)) * 1.1;
    const t0 = Date.parse(pts[0].date), t1 = Date.parse(pts[pts.length - 1].date) || t0 + 1;
    const x = (d) => L + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const y = (v) => T + (1 - v / maxY) * (H - T - B);
    let g = ''; const step = maxY > 60 ? 20 : 10;
    for (let v = 0; v <= maxY; v += step) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>';
    const line = (key, color) => '<polyline fill="none" stroke="' + color + '" stroke-width="2.2" points="' + pts.map((p) => x(p.date).toFixed(1) + ',' + y(p[key]).toFixed(1)).join(' ') + '"/>';
    const goalLine = (field, color) => {
      const vs = m.targets.filter((t) => t.effective_at <= m.cut); if (!vs.length) return '';
      let d = ''; vs.forEach((t, i) => { const xs = i === 0 ? L : x(t.effective_at.slice(0, 10)); const xe = i + 1 < vs.length ? x(vs[i + 1].effective_at.slice(0, 10)) : W - R; const yy = y(t[field]); d += (i === 0 ? 'M' : 'L') + xs + ',' + yy + ' L' + xe + ',' + yy + ' '; });
      return '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.4" stroke-dasharray="5 4"/>';
    };
    const lastP = pts[pts.length - 1];
    const ticks = pts.filter((p, i) => i % 3 === 0 || i === pts.length - 1).map((p) => '<text x="' + x(p.date) + '" y="' + (H - 8) + '" text-anchor="middle">' + p.date.slice(5) + '</text>').join('');
    const dots = (key, color) => pts.map((p) => '<circle cx="' + x(p.date).toFixed(1) + '" cy="' + y(p[key]).toFixed(1) + '" r="2.6" fill="' + color + '"><title>' + p.date + ': ' + p[key] + ' ' + key + '</title></circle>').join('');
    const goalLabel = (field, color, dy) => { const vs = m.targets.filter((t) => t.effective_at <= m.cut); if (!vs.length) return ''; const v = vs[vs.length - 1][field]; return '<text x="' + (W - R + 4) + '" y="' + (y(v) + dy) + '" style="fill:' + color + '">goal ' + v + '</text>'; };
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Weekly qualified brands and confirmed partnerships against goals"><g class="grid">' + g + '</g>' + goalLine('qualified_brands_goal', 'var(--accent)') + goalLine('confirmed_partnerships_goal', 'var(--good)') + line('qualified', 'var(--accent)') + line('signed', 'var(--good)') + dots('qualified', 'var(--accent)') + dots('signed', 'var(--good)') + ticks +
      '<text x="' + (W - R + 4) + '" y="' + (y(lastP.qualified) - 8) + '" style="fill:var(--accent);font-weight:600">' + lastP.qualified + ' qualified</text><text x="' + (W - R + 4) + '" y="' + (y(lastP.signed) + 14) + '" style="fill:var(--good);font-weight:600">' + lastP.signed + ' confirmed</text>' + goalLabel('qualified_brands_goal', 'var(--accent)', -4) + goalLabel('confirmed_partnerships_goal', 'var(--good)', -4) + '</svg>';
  }
  function funnelHTML(m) {
    const max = m.funnel[0].n || 1; let prev = null;
    return '<div class="funnel">' + m.funnel.map((f, i) => {
      const conv = prev != null && prev > 0 ? Math.round((f.n / prev) * 100) + '%' : '';
      prev = f.n; return '<div class="f"><span>' + esc(f.label) + '</span><div class="b"><i style="width:' + Math.max(1, (f.n / max) * 100) + '%"></i></div><span class="num">' + f.n + ' <small>' + (i ? esc(conv) : '') + '</small></span></div>';
    }).join('') + '</div>';
  }

  // ------------------------------------------------------------------ tabs
  const ICONS = { chart: '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>', target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>', filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>', trend: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>', check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>', layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>', users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>', dollar: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>', alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>', x: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>', cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>' };
  function ico(n, c, z) { return '<svg width="' + (z || 15) + '" height="' + (z || 15) + '" viewBox="0 0 24 24" fill="none" stroke="' + (c || 'currentColor') + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[n] || '') + '</svg>'; }
  const KPI_ICON = { 'Qualified brands': 'users', 'Confirmed partnerships': 'check', 'Confirmed value': 'dollar', 'Open pipeline': 'filter', 'Qualified, no proposal': 'alert', 'Days to event': 'cal', 'Event': 'cal' };
  const TAB_ICON = { overview: 'chart', campaigns: 'target', pipeline: 'filter', plan: 'trend', actions: 'check', data: 'layers' };
  function ring(pct, label, center, cls) {
    const r = 34, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
    return '<div class="ring"><svg width="86" height="86" viewBox="0 0 86 86" role="img" aria-label="' + esc(label + ': ' + center) + '"><circle cx="43" cy="43" r="' + r + '" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="9"/><circle cx="43" cy="43" r="' + r + '" fill="none" stroke="' + (cls === 'good' ? '#5be3ac' : '#ffd27a') + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + (c * p).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 43 43)"/><text x="43" y="48" text-anchor="middle" font-size="14">' + esc(center) + '</text></svg>' + esc(label) + '</div>';
  }
  function kpi(label, value, sub, bar) {
    return '<div class="card kpi">' + (KPI_ICON[label] ? '<span class="kic">' + ico(KPI_ICON[label], 'var(--c)', 15) + '</span>' : '') + '<div class="label">' + esc(label) + '</div><div class="value">' + value + '</div><div class="sub">' + sub + '</div>' + (bar ? '<div class="bar ' + (bar.cls || '') + '"><i style="width:' + Math.min(100, bar.pct) + '%"></i></div>' : '') + '</div>';
  }
  function taskFromAlertBtn(a) { return '<button class="btn sm" data-act="alert-task" data-id="' + esc(a.id) + '">Create task</button>'; }

  function viewOverview(m) {
    const k = m.kpi, tg = m.target;
    const gq = tg ? tg.qualified_brands_goal : null, gs = tg ? tg.confirmed_partnerships_goal : null;
    const ev = m.daysToEvent;
    const heroRings = (gq || gs) ? '<div class="rings">' + (gq ? ring(k.qualified / gq, 'Qualified goal', Math.round(k.qualified / gq * 100) + '%', k.qualified >= gq ? 'good' : 'warn') : '') + (gs ? ring(k.signed / gs, 'Partnership goal', Math.round(k.signed / gs * 100) + '%', k.signed >= gs ? 'good' : 'warn') : '') + '</div>' : '';
    const hero = '<div class="card hero"><div><div class="eyebrow">Where we stand · ' + esc(S.asof) + '</div><h2>' + (gs ? k.signed + ' of ' + gs + ' partnerships confirmed' : k.signed + ' partnerships confirmed') + '</h2><p>' + lakh(k.signedValue) + ' confirmed value, ' + lakh(k.openValue) + ' still open in the pipeline, and ' + k.qualNoOpp + ' qualified ' + (k.qualNoOpp === 1 ? 'brand' : 'brands') + ' with no proposal yet.</p></div>' + heroRings + '</div>';
    const tiles = '<div class="grid kpis kpis6">' +
      kpi('Qualified brands', '<span>' + k.qualified + '</span>' + (gq ? ' <small class="muted">/ ' + gq + '</small>' : ''), tg ? esc(tg.target_version) : 'No goal active at this date', gq ? { pct: k.qualified / gq * 100, cls: k.qualified >= gq ? 'good' : 'warn' } : null) +
      kpi('Confirmed partnerships', '<span>' + k.signed + '</span>' + (gs ? ' <small class="muted">/ ' + gs + '</small>' : ''), k.signedBrands + ' brands, ' + k.opps + ' opportunities in total', gs ? { pct: k.signed / gs * 100, cls: k.signed >= gs ? 'good' : 'bad' } : null) +
      kpi('Confirmed value', lakh(k.signedValue), 'Cash ' + lakh(k.signedCash) + ', in-kind ' + lakh(k.signedInKind) + '. Reported, not bank receipts.') +
      kpi('Open pipeline', lakh(k.openValue), k.openCount + ' opportunities. Weighted ' + lakh(k.weighted) + ' (by origin) or ' + lakh(k.weightedBlended) + ' (blended).') +
      kpi('Qualified, no proposal', '<span style="color:' + (k.qualNoOpp ? 'var(--bad)' : 'var(--good)') + '">' + k.qualNoOpp + '</span>', k.qualNoOppWarm + ' from warm channels') +
      kpi(ev >= 0 ? 'Days to event' : 'Event', ev >= 0 ? String(ev) : 'Held', ev >= 0 ? 'Event opens ' + esc(m.event.event_starts_at.slice(0, 10)) : 'Opened ' + (-ev) + ' days before this date') +
      '</div>';
    const alerts = m.alerts.length ? m.alerts.map((a) => '<div class="alert ' + a.severity + '"><div class="stripe"></div><div><b>' + esc(a.title) + '</b><p>' + esc(a.detail) + '</p><p class="small"><b style="display:inline">Next step:</b> ' + esc(a.action) + '</p></div><div>' + taskFromAlertBtn(a) + '</div></div>').join('') : '<p class="muted">Nothing needs a decision at this date.</p>';
    const ev2 = m.campaigns.map((c) => '<div class="ev"><span title="' + esc(c.name) + '">' + esc(c.id + ' ' + c.name.split(' ').slice(0, 2).join(' ')) + '</span><div><div class="t"><i style="width:' + c.shareAttempts * 100 + '%;background:var(--muted)"></i></div><span class="small num">' + pc(c.shareAttempts) + ' of attempts</span></div><div><div class="t"><i style="width:' + (c.shareValue || 0) * 100 + '%;background:var(--good)"></i></div><span class="small num">' + pc(c.shareValue || 0) + ' of signed value</span></div></div>').join('');
    const own = '<div class="tablewrap"><table><thead><tr><th>Owner</th><th class="r">Outreach attempts</th><th class="r">Brands owned</th><th class="r">Deals owned</th><th class="r">Signed</th><th class="r">Signed value</th></tr></thead><tbody>' + m.owners.map((o) => '<tr><td>' + esc(o.owner_name) + '</td><td class="r num">' + o.attempts + '</td><td class="r num">' + o.brandsOwned + '</td><td class="r num">' + o.oppsOwned + '</td><td class="r num">' + o.signed + '</td><td class="r num">' + lakh(o.signedValue) + '</td></tr>').join('') + '</tbody></table></div>';
    return (!canEdit() ? '<div class="banner">Time-travel view. Only records dated on or before ' + esc(S.asof) + ' are counted, so later replies and deals are excluded. Editing is off until you return to ' + esc(S.live) + '.</div>' : '') + hero + tiles +
      '<div class="grid two"><div class="card"><h2>Funnel by brand</h2>' + funnelHTML(m) + '<p class="small muted">Each row counts brands, not outreach attempts. Repeated outreach to one brand is counted once.</p></div>' +
      '<div class="card"><h2>Qualified brands and confirmed deals by week</h2>' + trendSVG(m) + '<div class="legend"><span><i style="background:var(--accent)"></i>Qualified</span><span><i style="background:var(--good)"></i>Confirmed</span><span>Dashed lines are the active goals</span></div></div></div>' +
      '<div class="card"><h2>Decision queue</h2>' + alerts + '</div>' +
      '<div class="grid two"><div class="card"><h2>Where effort went and where value came from</h2><div class="legend" style="margin-bottom:6px"><span><i style="background:var(--muted)"></i>Share of attempts</span><span><i style="background:var(--good)"></i>Share of signed value</span></div>' + ev2 + '</div><div class="card"><h2>Owner load</h2>' + own + '</div></div>';
  }

  function campaignTable(m) {
    return '<div class="tablewrap"><table><thead><tr><th>Campaign</th><th>Call</th><th class="r">Attempts</th><th class="r">Brands</th><th class="r">Replied</th><th class="r">Qualified</th><th class="r">No proposal</th><th class="r">Signed</th><th class="r">Signed value</th><th class="r">Value per attempt</th><th class="r">Open value</th></tr></thead><tbody>' +
      m.campaigns.map((c) => '<tr class="click" data-act="pick-camp" data-id="' + c.id + '"><td><b>' + esc(c.name) + '</b><br><small class="muted">' + esc(c.id) + ' &middot; ' + esc(c.channel) + (c.warm ? ' &middot; warm' : ' &middot; cold') + ' &middot; ' + esc(c.owner) + '</small></td><td>' + verdictChip(c.verdict) + '</td><td class="r num">' + c.attempts + '</td><td class="r num">' + c.brandsTouched + '</td><td class="r num">' + c.repliedBrands + ' <small class="muted">' + pc(c.replyRate) + '</small></td><td class="r num">' + c.qualified + ' <small class="muted">' + pc(c.qualRate) + '</small></td><td class="r num">' + c.qualifiedNoOpp + '</td><td class="r num">' + c.signed + ' <small class="muted">' + pc(c.signOfQualified) + '</small></td><td class="r num">' + lakh(c.signedValue) + '</td><td class="r num">' + inr(c.valuePerAttempt) + '</td><td class="r num">' + lakh(c.openValue) + '</td></tr>').join('') + '</tbody></table></div>';
  }
  function viewCampaigns(m) {
    const c = m.campaigns.find((x) => x.id === S.selCamp) || m.campaigns.slice().sort((x, y) => y.attempts - x.attempts)[0] || null;
    let detail = '<p class="muted">Select a campaign to see its diagnosis, stuck deals and brands waiting for a proposal.</p>';
    if (c) {
      const opps = m.opps.filter((o) => o.campaign_id === c.id).sort((a, b) => b.days_since_change - a.days_since_change);
      const nq = m.qualNoOpp.filter((q) => q.campaign_id === c.id);
      detail = '<div class="row"><h2>' + esc(c.name) + '</h2>' + verdictChip(c.verdict) + '<div class="spacer"></div><button class="btn sm" data-act="camp-task" data-id="' + c.id + '">Create task</button></div><p>' + esc(c.verdict.reason) + '</p><p class="small muted">' + esc(c.objective) + '</p>' +
        '<h3>Opportunities from this campaign</h3>' + oppTable(opps, true) + (nq.length ? '<h3 style="margin-top:12px">Qualified brands waiting for a proposal</h3>' + qualNoOppTable(nq) : '');
    }
    const seq = '<div class="tablewrap"><table><thead><tr><th>Channel</th><th>Touch number</th><th class="r">Messages</th><th class="r">Replied</th><th class="r">Positive</th></tr></thead><tbody>' + m.sequence.map((s) => '<tr><td>' + esc(s.channel) + '</td><td>' + (s.touch === 3 ? '3 or later' : s.touch) + '</td><td class="r num">' + s.n + '</td><td class="r num">' + s.replied + ' <small class="muted">' + pc(s.replied / s.n) + '</small></td><td class="r num">' + s.positive + ' <small class="muted">' + pc(s.positive / s.n) + '</small></td></tr>').join('') + '</tbody></table></div>';
    return '<div class="card"><h2>Campaign scorecard</h2>' + campaignTable(m) + '<p class="small muted">Call rules: SCALE = at least 3 signed and 40%+ of qualified brands signed. CUT = 30+ attempts, under 10% of brands qualified, nothing signed. FIX = 5+ qualified brands but under 40% signed. Campaign credit follows the source recorded on the qualification and opportunity records, which is observational.</p></div>' +
      '<div class="card">' + detail + '</div>' +
      '<div class="card"><h2>Reply rate by touch number</h2>' + seq + '<p class="small muted">Touch number is the order of outreach to the same brand. Later touches only go to brands that did not reply earlier, so read the drop as the value of extra follow-ups, not as the quality of brands.</p></div>';
  }

  function oppTable(opps, compact) {
    if (!opps.length) return '<p class="muted">No opportunities match.</p>';
    return '<div class="tablewrap"><table><thead><tr><th>Opportunity</th><th>Stage</th><th class="r">Proposed</th><th class="r">Confirmed</th><th>Owner</th>' + (compact ? '' : '<th>Campaign</th>') + '<th class="r">Days idle</th><th class="r">Win chance</th><th></th></tr></thead><tbody>' +
      opps.map((o) => '<tr><td><b>' + esc(o.brand_name) + '</b><br><small class="muted">' + esc(o.opportunity_id) + ' &middot; ' + esc(o.support_type) + '</small></td><td>' + stageChip(o.stage) + '</td><td class="r num">' + inr(o.proposed_value_inr) + '</td><td class="r num">' + inr(o.confirmed_value_inr) + '</td><td>' + esc(o.owner_name) + '</td>' + (compact ? '' : '<td>' + esc(o.campaign_id) + (o.warm ? ' <small class="muted">warm</small>' : '') + '</td>') + '<td class="r num">' + o.days_since_change + '</td><td class="r num">' + (o.win_rate != null ? pc(o.win_rate) : '–') + '</td><td><button class="btn sm" data-act="edit-opp" data-id="' + o.opportunity_id + '"' + (canEdit() ? '' : ' disabled') + '>Edit</button></td></tr>').join('') + '</tbody></table></div>';
  }
  function qualNoOppTable(rows) {
    return '<div class="tablewrap"><table><thead><tr><th>Brand</th><th>Industry</th><th>Source</th><th>Qualified on</th><th class="r">Days waiting</th><th></th></tr></thead><tbody>' + rows.map((q) => '<tr><td><b>' + esc(q.brand_name) + '</b><br><small class="muted">' + esc(q.brand_id) + ' &middot; owner ' + esc(q.owner_name) + '</small></td><td>' + esc(q.industry) + '</td><td>' + esc(q.campaign_id) + (q.warm ? ' <small class="muted">warm</small>' : '') + '</td><td class="num">' + esc(q.qualified_at.slice(0, 10)) + '</td><td class="r num">' + q.days_waiting + '</td><td><button class="btn sm primary" data-act="new-opp" data-id="' + q.brand_id + '"' + (canEdit() ? '' : ' disabled') + '>Create opportunity</button></td></tr>').join('') + '</tbody></table></div>';
  }

  function viewPipeline(m) {
    const f = S.filters;
    let opps = m.opps.slice();
    if (f.stage) opps = opps.filter((o) => o.stage === f.stage);
    if (f.camp) opps = opps.filter((o) => o.campaign_id === f.camp);
    if (f.owner) opps = opps.filter((o) => o.owner_name === f.owner);
    if (f.q) opps = opps.filter((o) => (o.brand_name + ' ' + o.opportunity_id).toLowerCase().includes(f.q.toLowerCase()));
    opps.sort((a, b) => E.STAGES.indexOf(a.stage) - E.STAGES.indexOf(b.stage) || b.proposed_value_inr - a.proposed_value_inr);
    const strip = '<div class="grid kpis kpis7">' + E.STAGES.map((st) => { const x = m.pipeline.byStage[st]; return '<div class="card kpi"><div class="label">' + esc(STAGE_LABEL[st]) + '</div><div class="value">' + x.n + '</div><div class="sub">' + lakh(st === 'partner_confirmed' ? x.confirmed : x.proposed) + '</div></div>'; }).join('') + '</div>';
    const sr = m.stageRates;
    const rateRow = (seg) => '<tr><td>' + seg + '</td>' + E.OPEN_STAGES.map((st) => { const r = sr[seg][st]; return '<td class="r num">' + (r.rate == null ? '–' : pc(r.rate)) + ' <small class="muted">' + r.signed + '/' + r.n + '</small></td>'; }).join('') + '</tr>';
    const filters = '<div class="row filters"><input id="fq" placeholder="Search brand or ID" value="' + esc(f.q) + '" aria-label="Search" style="padding:6px 9px;border:1px solid var(--line);border-radius:7px;background:var(--panel)"><select id="fstage" aria-label="Stage filter"><option value="">All stages</option>' + optList(E.STAGES.map((s) => ({ v: s, l: STAGE_LABEL[s] })), f.stage) + '</select><select id="fcamp" aria-label="Campaign filter"><option value="">All campaigns</option>' + optList(m.campaigns.map((c) => ({ v: c.id, l: c.id + ' ' + c.name })), f.camp) + '</select><select id="fowner" aria-label="Owner filter"><option value="">All owners</option>' + optList(ownerNames(), f.owner) + '</select><div class="spacer"></div><button class="btn" data-act="log"' + (canEdit() ? '' : ' disabled') + '>Log interaction</button><button class="btn" data-act="qual"' + (canEdit() ? '' : ' disabled') + '>Update qualification</button><button class="btn primary" data-act="new-opp" data-id=""' + (canEdit() ? '' : ' disabled') + '>New opportunity</button></div>';
    return (!canEdit() ? '<div class="banner">Editing is off in time-travel view. Return to ' + esc(S.live) + ' to change records.</div>' : '<div class="banner info">Edits are saved as new dated versions of the record, like the source data, and every number on every tab recalculates.</div>') + strip +
      '<div class="card"><h2>Opportunities</h2>' + filters + '<div style="height:8px"></div>' + oppTable(opps, false) + '</div>' +
      '<div class="card"><h2>Qualified brands without an opportunity</h2>' + (m.qualNoOpp.length ? qualNoOppTable(m.qualNoOpp) : '<p class="muted">Every qualified brand has an opportunity.</p>') + '</div>' +
      '<div class="card"><h2>How often an opportunity that reached each stage ended up confirmed</h2><div class="tablewrap"><table><thead><tr><th>Origin</th>' + E.OPEN_STAGES.map((s) => '<th class="r">' + esc(STAGE_LABEL[s]) + '</th>').join('') + '</tr></thead><tbody>' + rateRow('warm') + rateRow('cold') + rateRow('all') + '</tbody></table></div><p class="small muted">Used for the weighted pipeline. Warm means introductions and inbound forms. The cold rate is based on deals that were still open at the selected date, so it understates later closes. Where a stage has fewer than 5 cases the blended rate is used.</p></div>';
  }

  // ---- plan tab
  const BASE2025 = { leads: 44, qualRate: 36 / 44, oppRate: 24 / 36, signRate: 1, avgDeal: 93333, closers: 3, dealsPerCloser: 8, coldQualified: 24, coldSignRate: 0, coldDeal: 0, cashShare: 0.893, collectRate: 1 };
  const PARAM_DEFS = [
    ['leads', 'Warm brands entering', 20, 100, 1, (v) => Math.round(v)], ['qualRate', 'Qualified rate', 0.4, 1, 0.01, pc], ['oppRate', 'Proposal rate (qualified to opportunity)', 0.4, 1, 0.01, pc],
    ['signRate', 'Close rate (proposal to signed)', 0.4, 1, 0.01, pc], ['avgDeal', 'Average deal', 60000, 140000, 1000, inr], ['closers', 'Closers on the team', 2, 8, 1, (v) => v], ['coldSignRate', 'Cold qualified brands that sign', 0, 0.4, 0.01, pc], ['cashShare', 'Cash share of signed value', 0.6, 1, 0.01, pc], ['collectRate', 'Cash collected before event', 0.6, 1, 0.01, pc],
  ];
  function waterfall(target) {
    const p = Object.assign({}, BASE2025, { closers: 12 }); const steps = []; let prev = E.forecast(p).confirmed; steps.push({ label: '2025 actual (reproduced)', v: prev, d: prev });
    const apply = (label, upd) => { Object.assign(p, upd); const v = E.forecast(p).confirmed; steps.push({ label, v, d: v - prev }); prev = v; };
    apply('Proposal within 48 hours for every qualified brand', { oppRate: target.oppRate });
    apply('More warm brands (introductions, referrals, inbound)', { leads: target.leads, qualRate: target.qualRate });
    apply('Execution risk allowance on close rate', { signRate: target.signRate });
    if (target.avgDeal !== p.avgDeal) apply('Tiered packages lift the average deal', { avgDeal: target.avgDeal });
    if (target.coldSignRate > 0) apply('LinkedIn-first cold outreach', { coldQualified: target.coldQualified, coldSignRate: target.coldSignRate, coldDeal: target.coldDeal });
    p.closers = target.closers; const fin = E.forecast(p).confirmed; if (Math.abs(fin - prev) > 1) steps.push({ label: 'Closer capacity limit', v: fin, d: fin - prev });
    return steps;
  }
  const BETS = [
    { id: 'B1', name: 'Proposal within 48 hours for every qualified brand, with a closing desk', cost: 0, base: 6.2, stretch: 9.5, conf: 0.8, effort: 1, why: 'Warm brands that received a proposal signed (24 of 24), but 12 qualified warm brands never received one.', kpi: (m) => ({ label: 'Qualified brands that have an opportunity', value: m.kpi.qualified ? (m.kpi.qualified - m.kpi.qualNoOpp) / m.kpi.qualified : null, fmt: pc, scale: 0.9, change: 0.75, stop: null, dir: 'up' }) },
    { id: 'B2', name: 'Sponsor prospectus with three package tiers, plus a faster inbound form', cost: 15000, base: 1.3, stretch: 8.9, conf: 0.4, effort: 2, why: '17 inbound brands, 13 qualified, 7 signed, but 6 qualified inbound brands never got a proposal. Tiers aim the average deal at the 2025 75th percentile (about 1.1 lakh).', kpi: (m) => campKpi(m, 'SC04', 'Inbound brands that qualified', (c) => c.qualRate, 0.5, 0.35, 0.2) },
    { id: 'B3', name: 'Creator and community referral program', cost: 18000, base: 2.5, stretch: 6.5, conf: 0.6, effort: 3, why: '19 referred brands, 15 qualified, 9 signed from 21 attempts.', kpi: (m) => campKpi(m, 'SC05', 'Referred brands that qualified', (c) => c.qualRate, 0.5, 0.35, 0.2) },
    { id: 'B4', name: 'Alumni and partner introduction sprints', cost: 12000, base: 1.3, stretch: 4.4, conf: 0.6, effort: 2, why: '8 introduced brands, 8 qualified, 8 signed, about 15 days from first touch. Small sample.', kpi: (m) => campKpi(m, 'SC02', 'Introduced brands that qualified', (c) => c.qualRate, 0.7, 0.5, 0.3) },
    { id: 'B5', name: 'LinkedIn-first cold outreach, two touches maximum', cost: 10000, base: 0, stretch: 2.6, conf: 0.3, effort: 2, why: 'First LinkedIn message got 78% replies and 41% positive, versus 30% and 15% for email. Third touches got under 2% replies.', kpi: (m) => { const s = m.sequence.find((x) => x.channel === 'linkedin' && x.touch === 1); return { label: 'LinkedIn first-touch positive reply rate', value: s && s.n ? s.positive / s.n : null, fmt: pc, scale: 0.25, change: 0.15, stop: 0.08, dir: 'up', n: s ? s.n : 0 }; } },
  ];
  function campKpi(m, id, label, f, scale, change, stop) { const c = m.campaigns.find((x) => x.id === id); return { label, value: c && c.brandsTouched >= 5 ? f(c) : null, fmt: pc, scale, change, stop, dir: 'up', n: c ? c.brandsTouched : 0 }; }
  function betStatus(k) {
    if (k.value == null) return { cls: '', text: 'Not enough data' };
    if (k.value >= k.scale) return { cls: 'good', text: 'Scale' };
    if (k.stop != null && k.value < k.stop) return { cls: 'bad', text: 'Stop' };
    if (k.value < k.change) return { cls: 'warn', text: 'Change' };
    return { cls: 'acc', text: 'Keep testing' };
  }
  function planOut(p) {
    const fc = E.forecast(p);
    const row = (l, v, cls) => '<tr><td>' + l + '</td><td class="r num ' + (cls || '') + '">' + v + '</td></tr>';
    return '<table><tbody>' + row('Warm brands entering', num(fc.leads)) + row('Qualified brands', num(fc.qualified, 1)) + row('Opportunities with a proposal', num(fc.proposals, 1)) + row('Deals that could close', num(fc.demand, 1)) + row('Closer capacity', num(fc.capacity) + (fc.capacityBinding ? ' (limiting)' : '')) + row('Warm deals signed', num(fc.warmDeals, 1)) + row('Cold deals signed', num(fc.coldDeals, 1)) + row('<b>Signed value</b>', '<b>' + lakh(fc.confirmed) + '</b>') + row('Cash share of signed value', lakh(fc.cashConfirmed)) + row('<b>Cash collected before the event</b>', '<b>' + lakh(fc.cashCollected) + '</b>') + '</tbody></table>';
  }
  function planSens(p) {
    const sens = E.sensitivity(p); const maxS = Math.max(...sens.map((s) => Math.abs(s.delta)), 1);
    return sens.map((s) => '<div class="ev" style="grid-template-columns:190px 1fr 80px"><span>' + esc(s.label) + '</span><div class="t"><i style="width:' + Math.abs(s.delta) / maxS * 100 + '%;background:var(--bad)"></i></div><span class="num small">' + lakh(s.delta) + '</span></div>').join('');
  }
  function planLive() {
    const o = $('#plan-out'), s = $('#plan-sens'); if (!o || !s) return;
    o.innerHTML = planOut(S.params); s.innerHTML = planSens(S.params);
    document.querySelectorAll('[data-act="scen"]').forEach((b) => b.classList.toggle('primary', b.dataset.id === S.scen));
    const pill = $('#plan-pill'); if (pill) { pill.textContent = S.scen === 'custom' ? 'Custom' : ''; pill.style.display = S.scen === 'custom' ? '' : 'none'; }
  }
  const pctOf = (el) => ((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min)) * 100) + '%';
  function viewPlan(m) {
    if (!S.params) S.params = Object.assign({}, E.PRESETS.base);
    const p = S.params; const fc = E.forecast(p);
    const act = E.forecast(BASE2025);
    const target = S.scen === 'stretch' ? E.PRESETS.stretch : E.PRESETS.base;
    const wf = waterfall(target);
    const cal = m.calibration;
    const sliders = PARAM_DEFS.map(([k, label, lo, hi, st, fmt]) => '<div class="slider"><label for="p_' + k + '">' + esc(label) + '</label><input type="range" id="p_' + k + '" data-param="' + k + '" min="' + lo + '" max="' + hi + '" step="' + st + '" value="' + p[k] + '" style="--pct:' + ((p[k] - lo) / (hi - lo) * 100) + '%"><span class="num" id="pv_' + k + '">' + fmt(p[k]) + '</span></div>').join('');
    const out = planOut(p);
    const wfHTML = '<div class="tablewrap"><table><thead><tr><th>Step toward the ' + (S.scen === 'stretch' ? 'stretch' : 'base') + ' case</th><th class="r">Signed value</th><th class="r">Change</th></tr></thead><tbody>' + wf.map((s, i) => '<tr><td>' + esc(s.label) + '</td><td class="r num">' + lakh(s.v) + '</td><td class="r num" style="color:' + (i ? (s.d < 0 ? 'var(--bad)' : 'var(--good)') : 'inherit') + '">' + (i ? (s.d >= 0 ? '+' : '') + lakh(s.d) : '') + '</td></tr>').join('') + '</tbody></table></div>';
    const sensHTML = planSens(p);
    const calRow = (name, c) => '<tr><td>' + name + '</td><td class="r num">' + c.brands + '</td><td class="r num">' + c.replied + '</td><td class="r num">' + c.qualified + ' <small class="muted">' + pc(c.qualified / (c.brands || 1)) + '</small></td><td class="r num">' + c.withOpp + '</td><td class="r num">' + c.signed + '</td><td class="r num">' + lakh(c.value) + '</td><td class="r num">' + c.attempts + '</td></tr>';
    const bets = BETS.map((b) => { const k = b.kpi(m); const st = betStatus(k); return '<tr><td><b>' + esc(b.id + ' ' + b.name) + '</b><br><small class="muted">' + esc(b.why) + '</small></td><td class="r num">' + (((b.base + b.stretch) / 2) * b.conf / b.effort).toFixed(1) + '</td><td class="r num">' + inr(b.cost) + '</td><td class="r num">' + (b.base ? '+' + b.base.toFixed(1) + 'L' : '0') + '</td><td class="r num">+' + b.stretch.toFixed(1) + 'L</td><td>' + esc(k.label) + '<br><small class="muted">scale at ' + pc(k.scale) + ' or more, change below ' + pc(k.change) + (k.stop != null ? ', stop below ' + pc(k.stop) : '') + '</small></td><td class="r num">' + (k.value == null ? '–' : pc(k.value)) + '</td><td><span class="pill ' + st.cls + '">' + st.text + '</span></td></tr>'; }).join('');
    return '<div class="card"><h2>Next edition model</h2><p class="muted small">Calibrated on CampusFest 2025. Pick a case, then move any assumption. Collection rate and cash share are assumptions; the dataset has no bank receipts.</p><div class="row" style="margin:6px 0 10px"><button class="btn' + (S.scen === 'actual' ? ' primary' : '') + '" data-act="scen" data-id="actual">2025 actual</button><button class="btn' + (S.scen === 'base' ? ' primary' : '') + '" data-act="scen" data-id="base">Base case</button><button class="btn' + (S.scen === 'stretch' ? ' primary' : '') + '" data-act="scen" data-id="stretch">Stretch case</button><span class="pill" id="plan-pill" style="' + (S.scen === 'custom' ? '' : 'display:none') + '">Custom</span></div><div class="grid two"><div>' + sliders + '</div><div><div id="plan-out">' + out + '</div><p class="small muted">2025 reproduced by this model: ' + lakh(act.confirmed) + ' signed from ' + num(act.warmDeals) + ' deals. Source data: ' + lakh(m.kpi.signedValue) + ' signed from ' + m.kpi.signed + ' deals at the selected date.</p></div></div></div>' +
      '<div class="grid two"><div class="card"><h2>Where the extra value comes from</h2>' + wfHTML + '</div><div class="card"><h2>What hurts most if it goes wrong</h2><p class="small muted">Change in cash collected if one assumption comes in 10 to 20% worse.</p><div id="plan-sens">' + sensHTML + '</div></div></div>' +
      '<div class="card"><h2>Calibration from the data at ' + esc(S.asof) + '</h2><div class="tablewrap"><table><thead><tr><th>First-touch source</th><th class="r">Brands</th><th class="r">Replied</th><th class="r">Qualified</th><th class="r">With opportunity</th><th class="r">Signed</th><th class="r">Signed value</th><th class="r">Attempts</th></tr></thead><tbody>' + calRow('Warm (introductions, inbound form, creator referrals)', cal.warm) + calRow('Cold (email, LinkedIn, revival)', cal.cold) + '</tbody></table></div></div>' +
      '<div class="card"><h2>Five bets and their kill criteria</h2><div class="tablewrap"><table><thead><tr><th>Bet</th><th class="r">Score</th><th class="r">Budget</th><th class="r">Base gain</th><th class="r">Stretch gain</th><th>Leading indicator and thresholds</th><th class="r">Now</th><th>Signal</th></tr></thead><tbody>' + bets + '</tbody></table></div><p class="small muted">Score = average of base and stretch gain in lakhs of signed value, times confidence, divided by weeks of effort. Gains are steps of the waterfall above; the risk allowance (about minus 5.6 lakh base, minus 4.6 lakh stretch) is not assigned to a bet. Confidence, effort and budgets are my assumptions. "Now" is calculated live from the data at the selected date.</p></div>';
  }

  // ---- actions tab
  const TASK_COLS = [['todo', 'To do'], ['doing', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
  function viewActions() {
    const today = new Date().toISOString().slice(0, 10);
    let tasks = S.tasks.slice();
    if (S.taskOwner) tasks = tasks.filter((t) => t.owner === S.taskOwner);
    const owners = Array.from(new Set(S.tasks.map((t) => t.owner).filter(Boolean)));
    const open = S.tasks.filter((t) => t.status !== 'done');
    const overdue = open.filter((t) => t.due && t.due < today);
    const cols = TASK_COLS.map(([st, label]) => {
      const items = tasks.filter((t) => (t.status || 'todo') === st).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
      const EMPTY = { todo: 'Nothing queued. Use New task or the decision queue to add work.', doing: 'Nothing in progress. Press Start on a task to move it here.', blocked: 'Nothing blocked. Move a task here when it is waiting on someone.', done: 'Nothing finished yet. Press Done on a task when it is complete.' };
      return '<div class="col"><h3>' + label + ' (' + items.length + ')</h3>' + (items.length ? '' : '<div class="emptycol">' + ico('check', 'currentColor', 22) + '<span>' + esc(EMPTY[st] || 'Nothing here yet.') + '</span></div>') + items.map((t) => '<div class="task"><b>' + esc(t.title) + '</b><small>' + esc(t.owner || 'Unassigned') + (t.due ? ' &middot; due ' + esc(t.due) : '') + (t.due && t.due < today && st !== 'done' ? ' <span class="pill bad">overdue</span>' : '') + ' &middot; ' + esc(t.priority) + '</small>' + (t.link ? '<small>' + esc(t.link.label || t.link.id) + '</small>' : '') + (t.source === 'copilot' ? '<small><span class="pill acc">from copilot</span></small>' : '') + '<div class="row" style="margin-top:6px"><button class="btn sm" data-act="edit-task" data-id="' + esc(t.id) + '">Edit</button>' + TASK_COLS.filter(([s]) => s !== st).slice(0, 4).map(([s, l]) => (s === 'done' || s === 'doing') ? '<button class="btn sm" data-act="move-task" data-id="' + esc(t.id) + '" data-to="' + s + '">' + (s === 'done' ? 'Done' : 'Start') + '</button>' : '').join('') + '</div></div>').join('') + '</div>';
    }).join('');
    return '<div class="grid kpis"><div class="card kpi"><div class="label">Open actions</div><div class="value">' + open.length + '</div><div class="sub">' + S.tasks.length + ' in total</div></div><div class="card kpi"><div class="label">Overdue</div><div class="value" style="color:' + (overdue.length ? 'var(--bad)' : 'inherit') + '">' + overdue.length + '</div><div class="sub">Due before today</div></div><div class="card kpi"><div class="label">From the copilot</div><div class="value">' + S.tasks.filter((t) => t.source === 'copilot').length + '</div><div class="sub">Created after your confirmation</div></div></div>' +
      '<div class="card"><div class="row"><h2>Execution board</h2><div class="spacer"></div><select id="townerf" aria-label="Owner filter"><option value="">All owners</option>' + optList(owners, S.taskOwner) + '</select><button class="btn primary" data-act="new-task">New task</button></div><div class="board" style="margin-top:10px">' + cols + '</div></div>';
  }

  function viewData(m) {
    const h = m.health;
    const hrow = (n, x) => '<tr><td>' + n + '</td><td class="r num">' + x.raw + '</td><td class="r num">' + x.exactDup + '</td><td class="r num">' + x.conflict + '</td></tr>';
    const opsRows = S.ops.length ? Array.from(new Set(S.ops.map((o) => o.group))).map((g) => { const os = S.ops.filter((o) => o.group === g); const o = os[0]; const r = os[os.length - 1].row; return '<tr><td class="num">' + esc(o.ts.slice(0, 19).replace('T', ' ')) + '</td><td>' + esc(os.map((x) => x.kind).join(' + ')) + '</td><td>' + esc(r.brand_name || '') + ' ' + esc(r.stage || r.qualification_status || r.event_type || '') + '</td><td>' + esc(o.note) + '</td><td><button class="btn sm danger" data-act="undo" data-id="' + esc(g) + '">Undo</button></td></tr>'; }).join('') : '<tr><td colspan="5" class="muted">No edits yet.</td></tr>';
    const defs = [['Brand', 'One company, identified by brand_id. Several contacts and several opportunities can belong to it. Repeated outreach never makes a new brand.'], ['Contacted', 'A brand with at least one outreach, inbound form or introduction record up to the selected date.'], ['Replied', 'A brand with any reply event (positive, neutral, not interested or wrong contact). A positive reply is not qualification.'], ['Qualified', 'The brand\'s latest qualification version up to the selected date says qualified. Full-state versions replace each other; they are not summed.'], ['Opportunity stage', 'A separate record from qualification. Confirmed means the latest stage version is partner_confirmed.'], ['Confirmed value', 'Reported partnership value in rupees. It is not proof that cash reached the bank, and in-kind deals are not cash.'], ['Selected date', 'End of that day in Asia/Kolkata. Nothing dated later is used, so later replies and deals cannot leak into earlier views.'], ['Duplicates', 'Rows that repeat with the same ID and identical content after an import retry are counted once.'], ['Activations', 'Three sponsor-to-attendee-campaign links. They show association only and do not prove extra visitors.']];
    const src = [['Sourced from the provided dataset', 'Brands, contacts, campaigns, outreach events, qualification and opportunity histories, targets, activations.'], ['Assumptions (mine, not in the data)', 'Next-edition lead counts, closer count and throughput, cash collection rate, cash share for future deals, budgets, kill thresholds, city choice.'], ['Not in the data', 'Sales cost or hours, bank receipts, invoice dates, attendee impact, brand budgets, competitor offers, geography.']];
    const nEdits = Array.from(new Set(S.ops.map((o) => o.group))).length;
    const tiles = '<div class="grid kpis">' + [['Rows in the file', h.interactions.raw + h.qualification.raw + h.opp_history.raw, 'across three history tables', 'layers'], ['Exact repeats removed', h.interactions.exactDup + h.qualification.exactDup + h.opp_history.exactDup, 'import retries counted once', 'filter'], ['Your edits', nEdits, S.storeMode === 'db' ? 'saved to shared storage' : 'saved in this browser', 'check'], ['Tasks on the board', S.tasks.length, 'planned and in progress', 'target']].map((t) => '<div class="card kpi"><span class="kic">' + ico(t[3], 'var(--c)', 15) + '</span><div class="label">' + esc(t[0]) + '</div><div class="value">' + t[1] + '</div><div class="sub">' + esc(t[2]) + '</div></div>').join('') + '</div>';
    const FACT = [['Sourced from the provided dataset', src[0][1], '#17a673', 'check'], ['Assumptions: mine, not in the data', src[1][1], '#e08a00', 'alert'], ['Not in the data', src[2][1], '#d93b30', 'x']];
    const facts = '<div class="facts">' + FACT.map((f) => '<div class="card fact" style="--c:' + f[2] + '"><div class="fh"><span class="kic" style="position:static">' + ico(f[3], f[2], 15) + '</span><h2>' + esc(f[0]) + '</h2></div><p>' + esc(f[1]) + '</p></div>').join('') + '</div>';
    const definitions = '<div class="card"><h2>Definitions</h2><div class="defs">' + defs.map((d) => '<div class="def"><b>' + esc(d[0]) + '</b><p>' + esc(d[1]) + '</p></div>').join('') + '</div></div>';
    return tiles + facts +
      '<div class="card"><h2>Data health at ' + esc(S.asof) + '</h2><div class="tablewrap"><table><thead><tr><th>Table</th><th class="r">Rows in file</th><th class="r">Exact repeats removed</th><th class="r">Same ID, different content</th></tr></thead><tbody>' + hrow('Outreach and response events', h.interactions) + hrow('Qualification versions', h.qualification) + hrow('Opportunity versions', h.opp_history) + '</tbody></table></div></div>' +
      '<div class="card"><h2>Your edits (' + (S.storeMode === 'db' ? 'saved to shared storage' : 'saved in this browser') + ')</h2><div class="tablewrap"><table><thead><tr><th>When</th><th>Type</th><th>Record</th><th>Note</th><th></th></tr></thead><tbody>' + opsRows + '</tbody></table></div><div class="row" style="margin-top:8px"><button class="btn danger" data-act="reset"' + (S.ops.length ? '' : ' disabled') + '>Remove all my edits and restore the original data</button></div></div>' +
      definitions;
  }

  // ------------------------------------------------------------------ dialogs
  function taskDialog(t, link) {
    const isNew = !t;
    t = t || { title: '', owner: '', due: '', priority: 'medium', status: 'todo', notes: '', link: link || null };
    const owners = Array.from(new Set(ownerNames().concat(S.tasks.map((x) => x.owner).filter(Boolean))));
    openDialog(isNew ? 'New task' : 'Edit task',
      '<div class="field"><label for="t_title">Task</label><input id="t_title" value="' + esc(t.title) + '"></div><div class="form2"><div class="field"><label for="t_owner">Owner</label><select id="t_owner"><option value="">Unassigned</option>' + optList(owners, t.owner) + '</select></div><div class="field"><label for="t_due">Due date</label><input type="date" id="t_due" value="' + esc(t.due) + '"></div><div class="field"><label for="t_pri">Priority</label><select id="t_pri">' + optList(['high', 'medium', 'low'], t.priority) + '</select></div><div class="field"><label for="t_status">Status</label><select id="t_status">' + optList(TASK_COLS.map(([v, l]) => ({ v, l })), t.status) + '</select></div></div><div class="field"><label for="t_notes">Notes and evidence</label><textarea id="t_notes" rows="3">' + esc(t.notes) + '</textarea></div>' + (t.link ? '<p class="small muted">Linked to ' + esc(t.link.label || t.link.id) + '</p>' : '') + '<div class="err" id="dlgerr"></div>',
      'Save', async () => {
        const title = $('#t_title').value.trim(); if (!title) return 'Enter a task title.';
        const obj = Object.assign({}, t, { title, owner: $('#t_owner').value, due: $('#t_due').value, priority: $('#t_pri').value, status: $('#t_status').value, notes: $('#t_notes').value });
        if (isNew) { obj.id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); obj.source = 'manual'; obj.created_at = new Date().toISOString(); }
        await saveTask(obj); return null;
      },
      () => { if (!isNew) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn danger'; b.textContent = 'Delete'; b.onclick = async () => { await deleteTask(t.id); $('#dlg').close(); }; $('#dlgft').prepend(b); } });
  }
  function oppDialog(id) {
    const m = model(); const o = m.opps.find((x) => x.opportunity_id === id); if (!o) return;
    openDialog('Edit ' + o.brand_name + ' (' + o.opportunity_id + ')',
      '<div class="form2"><div class="field"><label for="o_stage">Stage</label><select id="o_stage">' + optList(E.STAGES.map((s) => ({ v: s, l: STAGE_LABEL[s] })), o.stage) + '</select></div><div class="field"><label for="o_owner">Owner</label><select id="o_owner">' + optList(ownerNames(), o.owner_name) + '</select></div><div class="field"><label for="o_prop">Proposed value (INR)</label><input type="number" id="o_prop" min="0" step="5000" value="' + o.proposed_value_inr + '"></div><div class="field"><label for="o_conf">Confirmed value (INR)</label><input type="number" id="o_conf" min="0" step="5000" value="' + (o.stage === 'partner_confirmed' ? o.confirmed_value_inr : '') + '" placeholder="Only for confirmed deals"></div></div><div class="field"><label for="o_note">Reason for the change</label><input id="o_note" placeholder="For example: signed on a call with the brand lead"></div><p class="small muted">Saved as a new dated version. Confirmed value is zero unless the stage is Confirmed.</p><div class="err" id="dlgerr"></div>',
      'Save change', async () => { await Actions.updateOpportunity(id, { stage: $('#o_stage').value, owner_name: $('#o_owner').value, proposed_value_inr: $('#o_prop').value, confirmed_value_inr: $('#o_conf').value, note: $('#o_note').value }); return null; });
  }
  function newOppDialog(brandId) {
    const m = model();
    const noOpp = m.qualNoOpp.map((q) => ({ v: q.brand_id, l: q.brand_name + ' (qualified, no proposal)' }));
    const others = m.opps.length ? S.raw.brands.filter((b) => !noOpp.some((n) => n.v === b.brand_id)).map((b) => ({ v: b.brand_id, l: b.brand_name })) : [];
    openDialog('New opportunity',
      '<div class="field"><label for="n_brand">Brand</label><select id="n_brand">' + optList(noOpp.concat(others), brandId || (noOpp[0] && noOpp[0].v)) + '</select></div><div class="form2"><div class="field"><label for="n_stage">Starting stage</label><select id="n_stage">' + optList(E.STAGES.map((s) => ({ v: s, l: STAGE_LABEL[s] })), 'proposal_sent') + '</select></div><div class="field"><label for="n_type">Support type</label><select id="n_type">' + optList(['cash', 'in_kind'], 'cash') + '</select></div><div class="field"><label for="n_val">Proposed value (INR)</label><input type="number" id="n_val" min="0" step="5000" value="' + Math.round((m.kpi.avgDeal || 90000) / 5000) * 5000 + '"></div><div class="field"><label for="n_owner">Owner</label><select id="n_owner">' + optList(ownerNames(), 'Riya Kapoor') + '</select></div></div><div class="field"><label for="n_note">Note</label><input id="n_note"></div><div class="err" id="dlgerr"></div>',
      'Create opportunity', async () => { await Actions.createOpportunity({ brand_id: $('#n_brand').value, stage: $('#n_stage').value, support_type: $('#n_type').value, proposed_value_inr: $('#n_val').value, owner_name: $('#n_owner').value, note: $('#n_note').value }); return null; });
  }
  function qualDialog() {
    openDialog('Update brand qualification',
      '<div class="field"><label for="q_brand">Brand</label><select id="q_brand">' + optList(S.raw.brands.map((b) => ({ v: b.brand_id, l: b.brand_name })), '') + '</select></div><div class="field"><label for="q_status">New status</label><select id="q_status">' + optList(['qualified', 'engaged', 'unqualified', 'dormant', 'unreviewed'], 'qualified') + '</select></div><div class="field"><label for="q_reason">Reason</label><input id="q_reason" placeholder="Why this brand fits or does not fit the partnership brief"></div><div class="err" id="dlgerr"></div>',
      'Save', async () => { await Actions.updateQualification({ brand_id: $('#q_brand').value, status: $('#q_status').value, reason: $('#q_reason').value, note: $('#q_reason').value }); return null; });
  }
  function logDialog() {
    const outs = { outreach_sent: ['sent'], replied: ['positive', 'neutral', 'not_interested', 'wrong_contact'], meeting_booked: ['scheduled'], meeting_held: ['attended'], opt_out: ['do_not_contact'] };
    openDialog('Log an outreach or response',
      '<div class="field"><label for="l_brand">Brand</label><select id="l_brand">' + optList(S.raw.brands.map((b) => ({ v: b.brand_id, l: b.brand_name })), '') + '</select></div><div class="field"><label for="l_contact">Contact</label><select id="l_contact"></select></div><div class="form2"><div class="field"><label for="l_camp">Campaign</label><select id="l_camp">' + optList(S.raw.campaigns.map((c) => ({ v: c.sponsor_campaign_id, l: c.sponsor_campaign_id + ' ' + c.campaign_name })), '') + '</select></div><div class="field"><label for="l_type">Event</label><select id="l_type">' + optList(Object.keys(outs), 'replied') + '</select></div></div><div class="field"><label for="l_out">Outcome</label><select id="l_out"></select></div><div class="field"><label for="l_sum">Summary</label><input id="l_sum"></div><div class="err" id="dlgerr"></div>',
      'Log it', async () => { await Actions.logInteraction({ brand_id: $('#l_brand').value, contact_id: $('#l_contact').value, campaign_id: $('#l_camp').value, event_type: $('#l_type').value, outcome: $('#l_out').value, summary: $('#l_sum').value }); return null; },
      () => {
        const syncC = () => { $('#l_contact').innerHTML = optList(S.raw.contacts.filter((c) => c.brand_id === $('#l_brand').value).map((c) => ({ v: c.contact_id, l: c.contact_name + ' (' + c.job_title + ')' })), ''); };
        const syncO = () => { $('#l_out').innerHTML = optList(outs[$('#l_type').value], ''); };
        $('#l_brand').onchange = syncC; $('#l_type').onchange = syncO; syncC(); syncO();
      });
  }

  // ------------------------------------------------------------------ render and events
  function render() {
    if (!S.raw) return;
    const m = model();
    $('#tabs').innerHTML = TABS.map(([k, l]) => '<button role="tab" data-tab="' + k + '" aria-selected="' + (S.tab === k) + '">' + ico(TAB_ICON[k], 'currentColor', 15) + l + '</button>').join('');
    $('#livepill').className = 'pill ' + (canEdit() ? 'good' : 'warn'); $('#livepill').textContent = canEdit() ? 'Live date, editing on' : 'Time-travel, read only';
    $('#storepill').className = 'pill ' + (S.storeMode === 'db' ? 'good' : ''); $('#storepill').textContent = S.storeMode === 'db' ? 'Saved to shared storage' : 'Saved in this browser';
    $('#subtitle').textContent = m.event.event_name + ' · ' + m.event.event_starts_at.slice(0, 10) + ' · sponsorship, ' + m.event.currency;
    const keepScroll = $('#view').scrollTop; const focusId = document.activeElement && document.activeElement.id;
    const v = $('#view');
    v.innerHTML = S.tab === 'overview' ? viewOverview(m) : S.tab === 'campaigns' ? viewCampaigns(m) : S.tab === 'pipeline' ? viewPipeline(m) : S.tab === 'plan' ? viewPlan(m) : S.tab === 'actions' ? viewActions() : viewData(m);
    v.scrollTop = keepScroll;
    if (focusId && $('#' + focusId) && /^(fq|townerf)$/.test(focusId)) { const el = $('#' + focusId); el.focus(); if (el.setSelectionRange && el.value) el.setSelectionRange(el.value.length, el.value.length); }
    if (window.Copilot && window.Copilot.onRender) window.Copilot.onRender();
  }

  document.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-tab]'); if (tabBtn) { S.tab = tabBtn.dataset.tab; render(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, id = b.dataset.id; const m = model();
    try {
      if (act === 'pick-camp') { S.selCamp = id; render(); }
      else if (act === 'edit-opp') oppDialog(id);
      else if (act === 'new-opp') newOppDialog(id);
      else if (act === 'qual') qualDialog();
      else if (act === 'log') logDialog();
      else if (act === 'new-task') taskDialog(null);
      else if (act === 'edit-task') taskDialog(S.tasks.find((t) => t.id === id));
      else if (act === 'move-task') { const t = S.tasks.find((x) => x.id === id); if (t) saveTask(Object.assign({}, t, { status: b.dataset.to })); }
      else if (act === 'alert-task') { const a = m.alerts.find((x) => x.id === id); if (a) taskDialog(null, null, null); if (a) { $('#t_title').value = a.action.replace(/\.$/, '') + ' (' + a.title + ')'; $('#t_notes').value = a.detail + ' Evidence: ' + a.evidence + ' at ' + S.asof + '.'; $('#t_pri').value = a.severity === 'high' ? 'high' : 'medium'; } }
      else if (act === 'camp-task') { const c = m.campaigns.find((x) => x.id === id); taskDialog(null, { type: 'campaign', id, label: c.name }); $('#t_title').value = c.verdict.label + ': ' + c.name; $('#t_notes').value = c.verdict.reason; }
      else if (act === 'scen') { S.scen = id; S.params = id === 'actual' ? Object.assign({}, BASE2025) : Object.assign({}, E.PRESETS[id]); render(); }
      else if (act === 'undo') undoGroup(id);
      else if (act === 'reset') openDialog('Remove all edits?', '<p>This restores the original provided data. Your tasks stay.</p>', 'Remove edits', async () => { await resetEdits(); return null; });
    } catch (err) { toast(err.message); }
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.param) {
      S.params[el.dataset.param] = Number(el.value); S.scen = 'custom';
      const def = PARAM_DEFS.find((d) => d[0] === el.dataset.param); $('#pv_' + el.dataset.param).textContent = def[5](S.params[el.dataset.param]);
      el.style.setProperty('--pct', pctOf(el));
      if (!S._pt) S._pt = requestAnimationFrame(() => { S._pt = 0; planLive(); });
    } else if (el.id === 'fq') { S.filters.q = el.value; render(); }
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'fstage') { S.filters.stage = el.value; render(); } else if (el.id === 'fcamp') { S.filters.camp = el.value; render(); } else if (el.id === 'fowner') { S.filters.owner = el.value; render(); } else if (el.id === 'townerf') { S.taskOwner = el.value; render(); }
  });
  $('#asof').addEventListener('change', (e) => { if (e.target.value) { S.asof = e.target.value; $('#asofpre').value = ''; render(); } });
  $('#asofpre').addEventListener('change', (e) => { if (e.target.value) { S.asof = e.target.value; $('#asof').value = S.asof; render(); } });

  // ------------------------------------------------------------------ boot
  async function boot() {
    try {
      S.raw = await (await fetch('data.json')).json();
    } catch (e) { $('#view').textContent = 'Could not load data.json: ' + e.message; return; }
    S.live = S.raw.event[0].history_end; S.asof = S.live;
    const inp = $('#asof'); inp.min = S.raw.event[0].history_start; inp.max = S.live; inp.value = S.asof;
    S.params = Object.assign({}, E.PRESETS.base);
    await Store.init();
    render();
    window.APP = { S, E, model, Actions, Store, esc, inr, lakh, pc, toast, render, saveTask, canEdit, ownerNames };
    if (window.Copilot) window.Copilot.init(window.APP);
  }
  window.addEventListener('DOMContentLoaded', boot);
})();

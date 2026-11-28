/* Sponsor Growth Center - analytics engine (pure functions, no DOM).
   Works in the browser (window.Engine) and in Node (module.exports) so the same code is unit-tested against pandas. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ROOT_EVENTS = ['outreach_sent', 'web_inbound', 'introduction_received'];
  const WARM_CHANNELS = ['introduction', 'web_inbound'];
  const OPEN_STAGES = ['prospecting', 'contacted', 'proposal_sent', 'negotiating'];
  const STAGES = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'];
  const PROPOSAL_PLUS = ['proposal_sent', 'negotiating', 'partner_confirmed'];

  const cutoffOf = (d) => d + 'T23:59:59';
  const day = (ts) => ts.slice(0, 10);
  const daysBetween = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
  const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const uniq = (a) => Array.from(new Set(a));
  const pct = (a, b) => (b ? a / b : null);

  function dedupe(rows, idKey) {
    const first = new Map(); const out = []; let exact = 0, conflict = 0;
    for (const r of rows) {
      const id = r[idKey];
      if (first.has(id)) {
        if (JSON.stringify(r) === JSON.stringify(first.get(id))) exact++; else conflict++;
        continue;
      }
      first.set(id, r); out.push(r);
    }
    return { rows: out, exact, conflict };
  }

  // latest eligible full-state version per entity (<= cut). Ties on time are broken by history id.
  function latestVersions(rows, key, timeKey, idKey, cut) {
    const m = new Map();
    for (const r of rows) {
      if (r[timeKey] > cut) continue;
      const cur = m.get(r[key]);
      if (!cur || r[timeKey] > cur[timeKey] || (r[timeKey] === cur[timeKey] && r[idKey] > cur[idKey])) m.set(r[key], r);
    }
    return m;
  }

  function mergeOps(raw, ops) {
    const t = {};
    for (const k of Object.keys(raw)) t[k] = raw[k].slice();
    for (const op of ops || []) {
      const row = op.row;
      if (op.kind === 'opp_history') t.opp_history.push(row);
      else if (op.kind === 'opportunity') t.opportunities.push(row);
      else if (op.kind === 'interaction') t.interactions.push(row);
      else if (op.kind === 'qualification') t.qualification.push(row);
      else if (op.kind === 'target') t.targets.push(row);
    }
    return t;
  }

  // ---- core snapshot at a cutoff ------------------------------------------------------------
  function core(T, cut, cache) {
    const I = cache.I.filter((r) => r.occurred_at <= cut);
    const Q = latestVersions(cache.Q, 'brand_id', 'effective_at', 'history_id', cut);
    const OH = cache.OH.filter((r) => r.effective_at <= cut);
    const O = latestVersions(cache.OH, 'opportunity_id', 'effective_at', 'history_id', cut);
    return { I, Q, OH, O };
  }

  function metricsAt(T, cut, cache) {
    const { I, Q, O } = core(T, cut, cache);
    const touched = new Set(), replied = new Set();
    for (const r of I) {
      if (ROOT_EVENTS.includes(r.event_type)) touched.add(r.brand_id);
      else if (r.event_type === 'replied') replied.add(r.brand_id);
    }
    let qualified = 0, signed = 0, signedValue = 0;
    for (const q of Q.values()) if (q.qualification_status === 'qualified') qualified++;
    for (const o of O.values()) if (o.stage === 'partner_confirmed') { signed++; signedValue += o.confirmed_value_inr || 0; }
    return { touched: touched.size, replied: replied.size, qualified, signed, signedValue };
  }

  function prepare(raw, ops) {
    const T = mergeOps(raw, ops);
    const health = {};
    const d1 = dedupe(T.interactions, 'interaction_id'); health.interactions = { raw: T.interactions.length, exactDup: d1.exact, conflict: d1.conflict };
    const d2 = dedupe(T.qualification, 'history_id'); health.qualification = { raw: T.qualification.length, exactDup: d2.exact, conflict: d2.conflict };
    const d3 = dedupe(T.opp_history, 'history_id'); health.opp_history = { raw: T.opp_history.length, exactDup: d3.exact, conflict: d3.conflict };
    const cache = { I: d1.rows, Q: d2.rows, OH: d3.rows };
    const brandById = new Map(T.brands.map((b) => [b.brand_id, b]));
    const campById = new Map(T.campaigns.map((c) => [c.sponsor_campaign_id, c]));
    const oppStatic = new Map(T.opportunities.map((o) => [o.opportunity_id, o]));
    const contactById = new Map(T.contacts.map((c) => [c.contact_id, c]));
    return { T, cache, health, brandById, campById, oppStatic, contactById };
  }

  function isWarmCampaign(c) { return !!c && WARM_CHANNELS.includes(c.channel); }

  // ---- full dashboard model --------------------------------------------------------------------
  function compute(raw, ops, asof, cfg) {
    cfg = cfg || {};
    const P = prepare(raw, ops);
    const { T, cache, health, brandById, campById, oppStatic } = P;
    const cut = cutoffOf(asof);
    const { I, Q, OH, O } = core(T, cut, cache);
    const ev = T.event[0];

    // targets: latest version effective at cut
    const tver = T.targets.slice().sort((a, b) => a.effective_at.localeCompare(b.effective_at));
    const targetActive = latestVersions(tver, 'target_version', 'effective_at', 'target_version', cut);
    let target = null;
    for (const t of tver) if (t.effective_at <= cut) target = t;

    // brand universe at cut
    const universe = T.brands.filter((b) => b.created_at <= cut);
    const universeIds = new Set(universe.map((b) => b.brand_id));

    // per-brand interaction flags
    const bi = new Map(); // brand_id -> {attempts, firstTouch, firstCampaign, replied, positive, meeting, optout}
    const get = (id) => { let x = bi.get(id); if (!x) { x = { attempts: 0, firstTouch: null, firstCampaign: null, replied: false, positive: false, meeting: false, optout: false, lastTouch: null, campaigns: new Set() }; bi.set(id, x); } return x; };
    const sortedI = I.slice().sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.interaction_id.localeCompare(b.interaction_id));
    for (const r of sortedI) {
      const x = get(r.brand_id);
      if (ROOT_EVENTS.includes(r.event_type)) {
        x.attempts++; x.campaigns.add(r.sponsor_campaign_id); x.lastTouch = r.occurred_at;
        if (!x.firstTouch) { x.firstTouch = r.occurred_at; x.firstCampaign = r.sponsor_campaign_id; }
      } else if (r.event_type === 'replied') { x.replied = true; if (r.outcome === 'positive') x.positive = true; }
      else if (r.event_type === 'meeting_held') x.meeting = true;
      else if (r.event_type === 'opt_out') x.optout = true;
    }

    // opportunities in pipeline at cut
    const reached = new Map(); // opp -> Set(stages seen <=cut)
    for (const h of OH) { if (!reached.has(h.opportunity_id)) reached.set(h.opportunity_id, new Set()); reached.get(h.opportunity_id).add(h.stage); }
    const firstChange = new Map(), lastChange = new Map();
    for (const h of OH) {
      if (!firstChange.has(h.opportunity_id) || h.effective_at < firstChange.get(h.opportunity_id)) firstChange.set(h.opportunity_id, h.effective_at);
    }
    const opps = [];
    for (const o of O.values()) {
      const s = oppStatic.get(o.opportunity_id) || {};
      const camp = campById.get(s.sponsor_campaign_id);
      const prev = OH.filter((h) => h.opportunity_id === o.opportunity_id).sort((a, b) => a.effective_at.localeCompare(b.effective_at));
      const lastAt = o.effective_at;
      opps.push({
        opportunity_id: o.opportunity_id, opportunity_name: o.opportunity_name, brand_id: o.brand_id, brand_name: o.brand_name,
        stage: o.stage, proposed_value_inr: o.proposed_value_inr || 0, confirmed_value_inr: o.confirmed_value_inr || 0,
        owner_name: o.owner_name, owner_id: o.owner_id, support_type: s.support_type || 'cash',
        campaign_id: s.sponsor_campaign_id, campaign_name: camp ? camp.campaign_name : null, warm: isWarmCampaign(camp),
        created_at: s.created_at, last_change_at: lastAt, days_since_change: daysBetween(lastAt, cut),
        reached_proposal: PROPOSAL_PLUS.some((st) => reached.get(o.opportunity_id) && reached.get(o.opportunity_id).has(st)),
        ever_confirmed: !!(reached.get(o.opportunity_id) && reached.get(o.opportunity_id).has('partner_confirmed')),
        history_len: prev.length,
      });
    }
    const oppsByBrand = new Map();
    for (const o of opps) { if (!oppsByBrand.has(o.brand_id)) oppsByBrand.set(o.brand_id, []); oppsByBrand.get(o.brand_id).push(o); }

    // qualified brands
    const qualRows = Array.from(Q.values());
    const qualified = qualRows.filter((q) => q.qualification_status === 'qualified');
    const qualNoOpp = qualified.filter((q) => !oppsByBrand.has(q.brand_id)).map((q) => {
      const b = brandById.get(q.brand_id) || {}; const c = campById.get(q.sponsor_campaign_id);
      return { brand_id: q.brand_id, brand_name: q.brand_name, industry: b.industry, owner_name: b.owner_name, campaign_id: q.sponsor_campaign_id, campaign_name: c && c.campaign_name, warm: isWarmCampaign(c), qualified_at: q.effective_at, days_waiting: daysBetween(q.effective_at, cut) };
    }).sort((a, b) => b.days_waiting - a.days_waiting);
    const qualStatus = {};
    for (const q of qualRows) qualStatus[q.qualification_status] = (qualStatus[q.qualification_status] || 0) + 1;
    const qualByBrand = new Map(qualRows.map((q) => [q.brand_id, q]));

    const signedOpps = opps.filter((o) => o.stage === 'partner_confirmed');
    const signedValue = sum(signedOpps, (o) => o.confirmed_value_inr);
    const signedCash = sum(signedOpps.filter((o) => o.support_type === 'cash'), (o) => o.confirmed_value_inr);
    const signedInKind = signedValue - signedCash;
    const openOpps = opps.filter((o) => OPEN_STAGES.includes(o.stage));

    // KPIs / funnel (brand-level populations)
    const touchedIds = Array.from(bi.entries()).filter(([id, x]) => x.attempts > 0 && universeIds.has(id)).map(([id]) => id);
    const repliedIds = Array.from(bi.entries()).filter(([id, x]) => x.replied).map(([id]) => id);
    const positiveIds = Array.from(bi.entries()).filter(([id, x]) => x.positive).map(([id]) => id);
    const meetingIds = Array.from(bi.entries()).filter(([id, x]) => x.meeting).map(([id]) => id);
    const oppBrandIds = Array.from(oppsByBrand.keys());
    const proposalBrandIds = uniq(opps.filter((o) => o.reached_proposal).map((o) => o.brand_id));
    const signedBrandIds = uniq(signedOpps.map((o) => o.brand_id));
    const funnel = [
      { key: 'universe', label: 'Brands in research list', n: universe.length },
      { key: 'touched', label: 'Brands contacted', n: touchedIds.length },
      { key: 'replied', label: 'Brands that replied', n: repliedIds.length },
      { key: 'positive', label: 'Positive replies', n: positiveIds.length },
      { key: 'qualified', label: 'Qualified brands', n: qualified.length },
      { key: 'opp', label: 'Brands with an opportunity', n: oppBrandIds.length },
      { key: 'proposal', label: 'Proposal sent or later', n: proposalBrandIds.length },
      { key: 'signed', label: 'Partnerships confirmed', n: signedBrandIds.length },
    ];

    // campaigns
    const campaigns = T.campaigns.map((c) => {
      const id = c.sponsor_campaign_id;
      const ci = I.filter((r) => r.sponsor_campaign_id === id);
      const roots = ci.filter((r) => ROOT_EVENTS.includes(r.event_type));
      const brandsTouched = uniq(roots.map((r) => r.brand_id));
      const rep = ci.filter((r) => r.event_type === 'replied');
      const qc = qualified.filter((q) => q.sponsor_campaign_id === id);
      const oc = opps.filter((o) => o.campaign_id === id);
      const sc = oc.filter((o) => o.stage === 'partner_confirmed');
      const open = oc.filter((o) => OPEN_STAGES.includes(o.stage));
      const m = {
        id, name: c.campaign_name, channel: c.channel, owner: c.owner_name, objective: c.objective, warm: isWarmCampaign(c),
        attempts: roots.length, brandsTouched: brandsTouched.length,
        delivered: ci.filter((r) => r.event_type === 'delivered').length,
        repliedBrands: uniq(rep.map((r) => r.brand_id)).length,
        positiveBrands: uniq(rep.filter((r) => r.outcome === 'positive').map((r) => r.brand_id)).length,
        meetingsHeld: uniq(ci.filter((r) => r.event_type === 'meeting_held').map((r) => r.brand_id)).length,
        optOuts: ci.filter((r) => r.event_type === 'opt_out').length,
        qualified: qc.length,
        qualifiedNoOpp: qc.filter((q) => !oppsByBrand.has(q.brand_id)).length,
        opps: oc.length, proposals: oc.filter((o) => o.reached_proposal).length,
        signed: sc.length, signedValue: sum(sc, (o) => o.confirmed_value_inr),
        signedCash: sum(sc.filter((o) => o.support_type === 'cash'), (o) => o.confirmed_value_inr),
        openCount: open.length, openValue: sum(open, (o) => o.proposed_value_inr),
        staleOpen: open.filter((o) => o.days_since_change >= 14).length,
      };
      m.replyRate = pct(m.repliedBrands, m.brandsTouched);
      m.positiveRate = pct(m.positiveBrands, m.brandsTouched);
      m.qualRate = pct(m.qualified, m.brandsTouched);
      m.signOfQualified = pct(m.signed, m.qualified);
      m.valuePerAttempt = pct(m.signedValue, m.attempts);
      return m;
    });
    const totAttempts = sum(campaigns, (c) => c.attempts) || 1;
    const totValue = sum(campaigns, (c) => c.signedValue) || 0;
    for (const c of campaigns) {
      c.shareAttempts = c.attempts / totAttempts; c.shareValue = totValue ? c.signedValue / totValue : null;
      c.verdict = verdict(c, cfg.rules);
    }

    // sequence decay (reply by touch number, outreach_sent only)
    const os = I.filter((r) => r.event_type === 'outreach_sent').sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.interaction_id.localeCompare(b.interaction_id));
    const replyBy = new Map();
    for (const r of I) if (r.event_type === 'replied' && r.origin_interaction_id) replyBy.set(r.origin_interaction_id, r.outcome);
    const ord = new Map(); const seq = {};
    for (const r of os) {
      const k = (ord.get(r.brand_id) || 0) + 1; ord.set(r.brand_id, k);
      const key = r.channel + '|' + Math.min(k, 3);
      const s = seq[key] || (seq[key] = { channel: r.channel, touch: Math.min(k, 3), n: 0, replied: 0, positive: 0 });
      s.n++; if (replyBy.has(r.interaction_id)) { s.replied++; if (replyBy.get(r.interaction_id) === 'positive') s.positive++; }
    }
    const sequence = Object.values(seq).sort((a, b) => a.channel.localeCompare(b.channel) || a.touch - b.touch);

    // pipeline stage probabilities (observed in data <= cut), by warm/cold origin
    const stageRates = {};
    for (const seg of ['warm', 'cold', 'all']) {
      const pool = opps.filter((o) => seg === 'all' || (seg === 'warm') === o.warm);
      stageRates[seg] = {};
      for (const st of OPEN_STAGES) {
        const entered = pool.filter((o) => reached.get(o.opportunity_id) && reached.get(o.opportunity_id).has(st));
        const done = entered.filter((o) => o.stage === 'partner_confirmed');
        stageRates[seg][st] = { n: entered.length, signed: done.length, rate: entered.length ? done.length / entered.length : null };
      }
    }
    const pipe = { byStage: {}, openValue: 0, weighted: 0, weightedBlended: 0 };
    for (const st of STAGES) {
      const os2 = opps.filter((o) => o.stage === st);
      pipe.byStage[st] = { n: os2.length, proposed: sum(os2, (o) => o.proposed_value_inr), confirmed: sum(os2, (o) => o.confirmed_value_inr) };
    }
    for (const o of openOpps) {
      const seg = o.warm ? 'warm' : 'cold';
      let r = stageRates[seg][o.stage]; let used = seg;
      if (!r || r.n < 5 || r.rate == null) { r = stageRates.all[o.stage]; used = 'all'; }
      const rate = r && r.rate != null ? r.rate : 0;
      o.win_rate = rate; o.win_rate_basis = used + ' (n=' + (r ? r.n : 0) + ')';
      o.weighted_value = o.proposed_value_inr * rate;
      const ra = stageRates.all[o.stage];
      pipe.weightedBlended += o.proposed_value_inr * (ra && ra.rate != null ? ra.rate : 0);
      pipe.openValue += o.proposed_value_inr; pipe.weighted += o.weighted_value;
    }

    // series for charts
    const series = [];
    const start = ev.history_start; let d = addDays(start, 4); // 4 Jan 19
    const endDay = asof;
    const dates = [];
    while (d < endDay) { dates.push(d); d = addDays(d, 7); }
    dates.push(endDay);
    for (const dt of dates) { const m = metricsAt(T, cutoffOf(dt), cache); series.push(Object.assign({ date: dt }, m)); }

    // owners
    const ownerName = new Map();
    for (const b of T.brands) ownerName.set(b.owner_id, b.owner_name);
    for (const c of T.campaigns) ownerName.set(c.owner_id, c.owner_name);
    for (const h of cache.OH) ownerName.set(h.owner_id, h.owner_name);
    const owners = {};
    const ow = (id) => owners[id] || (owners[id] = { owner_id: id, owner_name: ownerName.get(id) || id, attempts: 0, brandsOwned: 0, oppsOwned: 0, signed: 0, signedValue: 0, openValue: 0 });
    for (const r of I) if (ROOT_EVENTS.includes(r.event_type)) ow(r.owner_id).attempts++;
    for (const b of universe) ow(b.owner_id).brandsOwned++;
    for (const o of opps) { const x = ow(o.owner_id); x.oppsOwned++; if (o.stage === 'partner_confirmed') { x.signed++; x.signedValue += o.confirmed_value_inr; } if (OPEN_STAGES.includes(o.stage)) x.openValue += o.proposed_value_inr; }

    // industries
    const industries = {};
    for (const b of universe) {
      const x = industries[b.industry] || (industries[b.industry] = { industry: b.industry, brands: 0, qualified: 0, signed: 0, signedValue: 0 });
      x.brands++;
      const q = qualByBrand.get(b.brand_id); if (q && q.qualification_status === 'qualified') x.qualified++;
      const so = (oppsByBrand.get(b.brand_id) || []).filter((o) => o.stage === 'partner_confirmed');
      if (so.length) { x.signed++; x.signedValue += sum(so, (o) => o.confirmed_value_inr); }
    }

    // data hygiene
    const oppOnNonQualified = opps.filter((o) => { const q = qualByBrand.get(o.brand_id); return !q || q.qualification_status !== 'qualified'; });

    const out = {
      asof, cut, event: ev, health, target, targets: tver,
      kpi: {
        universe: universe.length, touched: touchedIds.length, replied: repliedIds.length, positive: positiveIds.length, meetings: meetingIds.length,
        qualified: qualified.length, qualStatus, oppBrands: oppBrandIds.length, opps: opps.length, proposalOpps: opps.filter((o) => o.reached_proposal).length,
        signed: signedOpps.length, signedBrands: signedBrandIds.length, signedValue, signedCash, signedInKind,
        avgDeal: signedOpps.length ? signedValue / signedOpps.length : null,
        attempts: sum(campaigns, (c) => c.attempts), openCount: openOpps.length, openValue: pipe.openValue, weighted: pipe.weighted, weightedBlended: pipe.weightedBlended,
        qualNoOpp: qualNoOpp.length, qualNoOppWarm: qualNoOpp.filter((x) => x.warm).length,
        staleOpen: openOpps.filter((o) => o.days_since_change >= 14).length,
        staleOpenValue: sum(openOpps.filter((o) => o.days_since_change >= 14), (o) => o.proposed_value_inr),
        oppOnNonQualified: oppOnNonQualified.length,
      },
      funnel, campaigns, sequence, opps, qualNoOpp, pipeline: pipe, stageRates, series,
      owners: Object.values(owners).sort((a, b) => b.attempts - a.attempts), industries: Object.values(industries),
      oppOnNonQualified,
      daysToEvent: daysBetween(asof, ev.event_starts_at),
    };
    out.alerts = alerts(out);
    out.calibration = calibrate(out, bi, qualByBrand, oppsByBrand, campById);
    out._internal = { P, I, bi, qualByBrand, oppsByBrand };
    return out;
  }

  function verdict(c, rules) {
    const R = Object.assign({ scaleMinSigned: 3, scaleSignRate: 0.4, fixMinQualified: 5, cutQualRate: 0.10, cutMinAttempts: 30 }, rules || {});
    if (c.attempts === 0) return { label: 'NO DATA', reason: 'No outreach recorded at this date.' };
    if (c.signed >= R.scaleMinSigned && (c.signOfQualified || 0) >= R.scaleSignRate)
      return { label: 'SCALE', reason: c.signed + ' deals from ' + c.attempts + ' attempts; ' + Math.round(100 * c.signOfQualified) + '% of qualified brands signed.' };
    if (c.attempts >= R.cutMinAttempts && (c.qualRate || 0) < R.cutQualRate && c.signed === 0)
      return { label: 'CUT', reason: c.attempts + ' attempts produced ' + c.qualified + ' qualified brands (' + Math.round(100 * (c.qualRate || 0)) + '% of brands contacted) and no signed deals.' };
    if (c.qualified >= R.fixMinQualified && (c.signOfQualified || 0) < R.scaleSignRate)
      return { label: 'FIX', reason: c.qualified + ' qualified brands but only ' + c.signed + ' signed; the bottleneck is after qualification.' };
    return { label: 'WATCH', reason: 'Not enough volume yet for a call (attempts ' + c.attempts + ', qualified ' + c.qualified + ', signed ' + c.signed + ').' };
  }

  function alerts(m) {
    const a = []; const k = m.kpi; const inr = (x) => '₹' + Math.round(x).toLocaleString('en-IN');
    const avg = k.avgDeal || 0;
    if (k.qualNoOpp > 0) a.push({ id: 'qual-no-opp', severity: 'high', title: k.qualNoOpp + ' qualified brands have no opportunity or proposal', detail: k.qualNoOppWarm + ' of them came from warm channels. At the observed average deal of ' + inr(avg) + ' this is ' + inr(k.qualNoOpp * avg) + ' of unworked potential (an upper bound; not every brand will sign).', evidence: 'Qualification history and opportunity records at ' + m.asof, action: 'Create a proposal opportunity for each and assign an owner within 48 hours.' });
    if (k.staleOpen > 0) a.push({ id: 'stale-open', severity: 'high', title: k.staleOpen + ' open opportunities have not moved in 14+ days', detail: inr(k.staleOpenValue) + ' of proposed value is sitting in stages that normally resolve within a week.', evidence: 'Latest stage version per opportunity vs. the selected date', action: 'Run a closing sprint: call each contact, then move to confirmed or lost.' });
    for (const c of m.campaigns) {
      if (c.verdict.label === 'CUT') a.push({ id: 'cut-' + c.id, severity: 'medium', title: c.name + ': cut volume', detail: c.verdict.reason + ' It used ' + Math.round(c.shareAttempts * 100) + '% of all attempts.', evidence: c.id + ' campaign metrics', action: 'Cap the sequence at two touches and move the time to a warm channel.' });
      if (c.verdict.label === 'FIX') a.push({ id: 'fix-' + c.id, severity: 'medium', title: c.name + ': fix conversion after qualification', detail: c.verdict.reason, evidence: c.id + ' campaign metrics', action: 'Review the stuck opportunities from this campaign and test a faster proposal.' });
      if (c.verdict.label === 'SCALE') a.push({ id: 'scale-' + c.id, severity: 'info', title: c.name + ': scale', detail: c.verdict.reason + ' It used only ' + Math.round(c.shareAttempts * 100) + '% of attempts but delivered ' + Math.round((c.shareValue || 0) * 100) + '% of signed value.', evidence: c.id + ' campaign metrics', action: 'Add leads to this source and protect the owner\'s time.' });
    }
    if (m.target) {
      const gq = m.target.qualified_brands_goal, gp = m.target.confirmed_partnerships_goal;
      if (k.signed < gp) a.push({ id: 'gap-signed', severity: k.signed / gp < 0.9 ? 'high' : 'medium', title: 'Confirmed partnerships are ' + k.signed + ' against a goal of ' + gp, detail: 'Gap of ' + (gp - k.signed) + ' deals. Open pipeline has ' + k.openCount + ' opportunities worth ' + inr(k.openValue) + ' (probability-weighted ' + inr(k.weighted) + ').', evidence: m.target.target_version, action: 'Decide which open deals to push and which to drop.' });
      if (k.qualified < gq) a.push({ id: 'gap-qualified', severity: 'medium', title: 'Qualified brands are ' + k.qualified + ' against a goal of ' + gq, detail: 'Top of funnel needs ' + (gq - k.qualified) + ' more qualified brands.', evidence: m.target.target_version, action: 'Add warm leads rather than more cold volume.' });
    }
    if (k.oppOnNonQualified > 0) a.push({ id: 'opp-nonqual', severity: 'low', title: k.oppOnNonQualified + ' opportunities sit on brands that are not qualified', detail: 'Opportunity stage and brand qualification are separate records; these deals may be premature or the qualification may be out of date.', evidence: 'Opportunity vs qualification latest versions', action: 'Review each: qualify the brand or close the opportunity.' });
    const rank = { high: 0, medium: 1, low: 2, info: 3 };
    return a.sort((x, y) => rank[x.severity] - rank[y.severity]);
  }

  // calibration of the funnel by first-touch segment (warm vs cold) used by the planning model
  function calibrate(m, bi, qualByBrand, oppsByBrand, campById) {
    const seg = { warm: { brands: 0, replied: 0, positive: 0, qualified: 0, withOpp: 0, signed: 0, value: 0, attempts: 0 }, cold: { brands: 0, replied: 0, positive: 0, qualified: 0, withOpp: 0, signed: 0, value: 0, attempts: 0 } };
    for (const [id, x] of bi.entries()) {
      if (!x.attempts) continue;
      const s = isWarmCampaign(campById.get(x.firstCampaign)) ? seg.warm : seg.cold;
      s.brands++; s.attempts += x.attempts;
      if (x.replied) s.replied++; if (x.positive) s.positive++;
      const q = qualByBrand.get(id); if (q && q.qualification_status === 'qualified') s.qualified++;
      const os = oppsByBrand.get(id) || [];
      if (os.length) s.withOpp++;
      const so = os.filter((o) => o.stage === 'partner_confirmed');
      if (so.length) { s.signed++; s.value += sum(so, (o) => o.confirmed_value_inr); }
    }
    return seg;
  }

  // ---- 2026 planning model --------------------------------------------------------------------
  const PRESETS = {
    base: { leads: 52, qualRate: 0.80, oppRate: 0.85, signRate: 0.85, avgDeal: 93333, closers: 4, dealsPerCloser: 8, coldQualified: 20, coldSignRate: 0, coldDeal: 0, cashShare: 0.893, collectRate: 0.90 },
    stretch: { leads: 64, qualRate: 0.82, oppRate: 0.95, signRate: 0.90, avgDeal: 105000, closers: 6, dealsPerCloser: 8, coldQualified: 22, coldSignRate: 0.15, coldDeal: 80000, cashShare: 0.92, collectRate: 0.95 },
  };
  function forecast(p) {
    const qualified = p.leads * p.qualRate;
    const proposals = qualified * p.oppRate;
    const demand = proposals * p.signRate;
    const capacity = p.closers * p.dealsPerCloser;
    // Warm and cold deals share the same closers. Warm deals (bigger, proven) take capacity first; cold pilot deals fill what is left.
    const warmDeals = Math.min(demand, capacity);
    const coldDemand = p.coldQualified * p.coldSignRate;
    const coldDeals = Math.min(coldDemand, Math.max(0, capacity - warmDeals));
    const deals = warmDeals + coldDeals;
    const confirmed = warmDeals * p.avgDeal + coldDeals * p.coldDeal;
    const cashConfirmed = confirmed * p.cashShare;
    const cashCollected = cashConfirmed * p.collectRate;
    return { leads: p.leads, qualified, proposals, demand, capacity, capacityBinding: demand + coldDemand > capacity, warmDeals, coldDeals, deals, confirmed, cashConfirmed, cashCollected };
  }
  function sensitivity(p) {
    const base = forecast(p).cashCollected; const rows = [];
    const bump = (k, f, label) => { const q = Object.assign({}, p); q[k] = f(p[k]); rows.push({ key: k, label, delta: forecast(q).cashCollected - base }); };
    bump('leads', (v) => v * 0.8, 'Warm leads -20%');
    bump('qualRate', (v) => v * 0.9, 'Qualification rate -10%');
    bump('oppRate', (v) => Math.min(1, v * 0.9), 'Proposal rate -10%');
    bump('signRate', (v) => v * 0.9, 'Close rate -10%');
    bump('avgDeal', (v) => v * 0.9, 'Average deal -10%');
    bump('collectRate', (v) => v * 0.9, 'Collection rate -10%');
    bump('cashShare', (v) => v * 0.9, 'Cash share -10%');
    return rows.sort((a, b) => a.delta - b.delta);
  }


  // ---- SQL views for the copilot (all as of the model's selected date) ---------------------------------
  function views(m, tasks) {
    const P = m._internal.P, bi = m._internal.bi, qb = m._internal.qualByBrand, ob = m._internal.oppsByBrand, cut = m.cut;
    const camp = (id) => P.campById.get(id);
    const brands = P.T.brands.filter((b) => b.created_at <= cut).map((b) => {
      const x = bi.get(b.brand_id) || {}; const q = qb.get(b.brand_id); const os = ob.get(b.brand_id) || [];
      return { brand_id: b.brand_id, brand_name: b.brand_name, industry: b.industry, owner_name: b.owner_name, created_at: b.created_at,
        qualification_status: q ? q.qualification_status : null, qualification_campaign_id: q ? q.sponsor_campaign_id : null, qualified_at: q && q.qualification_status === 'qualified' ? q.effective_at : null,
        outreach_attempts: x.attempts || 0, first_touch_campaign_id: x.firstCampaign || null, replied: x.replied ? 1 : 0, positive_reply: x.positive ? 1 : 0, meeting_held: x.meeting ? 1 : 0, opted_out: x.optout ? 1 : 0,
        opportunity_count: os.length, has_opportunity: os.length ? 1 : 0, confirmed_deals: os.filter((o) => o.stage === 'partner_confirmed').length };
    });
    const interactions = m._internal.I.map((r) => ({ interaction_id: r.interaction_id, brand_id: r.brand_id, brand_name: r.brand_name, contact_id: r.contact_id, contact_name: r.contact_name, campaign_id: r.sponsor_campaign_id, campaign_name: r.campaign_name, channel: r.channel, event_type: r.event_type, outcome: r.outcome, occurred_at: r.occurred_at, attempt_id: r.attempt_id, origin_interaction_id: r.origin_interaction_id, owner_id: r.owner_id }));
    const opportunities = m.opps.map((o) => ({ opportunity_id: o.opportunity_id, brand_id: o.brand_id, brand_name: o.brand_name, stage: o.stage, proposed_value_inr: o.proposed_value_inr, confirmed_value_inr: o.confirmed_value_inr, owner_name: o.owner_name, support_type: o.support_type, campaign_id: o.campaign_id, campaign_name: o.campaign_name, warm: o.warm ? 1 : 0, created_at: o.created_at, last_change_at: o.last_change_at, days_since_change: o.days_since_change, reached_proposal: o.reached_proposal ? 1 : 0, ever_confirmed: o.ever_confirmed ? 1 : 0, win_chance: o.win_rate == null ? null : o.win_rate }));
    const opportunity_history = m._internal.P.cache.OH.filter((r) => r.effective_at <= cut).map((r) => ({ history_id: r.history_id, opportunity_id: r.opportunity_id, brand_id: r.brand_id, brand_name: r.brand_name, stage: r.stage, proposed_value_inr: r.proposed_value_inr, confirmed_value_inr: r.confirmed_value_inr, owner_name: r.owner_name, effective_at: r.effective_at }));
    const qualification_history = m._internal.P.cache.Q.filter((r) => r.effective_at <= cut).map((r) => ({ history_id: r.history_id, brand_id: r.brand_id, brand_name: r.brand_name, qualification_status: r.qualification_status, reason: r.reason, campaign_id: r.sponsor_campaign_id, effective_at: r.effective_at }));
    const contacts = P.T.contacts.filter((c) => c.created_at <= cut).map((c) => ({ contact_id: c.contact_id, contact_name: c.contact_name, job_title: c.job_title, brand_id: c.brand_id, brand_name: c.brand_name }));
    const campaigns = m.campaigns.map((c) => ({ campaign_id: c.id, campaign_name: c.name, channel: c.channel, owner_name: c.owner, warm: c.warm ? 1 : 0, outreach_attempts: c.attempts, brands_contacted: c.brandsTouched, replied_brands: c.repliedBrands, positive_brands: c.positiveBrands, meetings_held: c.meetingsHeld, qualified_brands: c.qualified, qualified_without_opportunity: c.qualifiedNoOpp, opportunities: c.opps, proposals_sent_or_later: c.proposals, confirmed_deals: c.signed, confirmed_value_inr: c.signedValue, confirmed_cash_inr: c.signedCash, open_opportunities: c.openCount, open_value_inr: c.openValue, verdict: c.verdict.label, verdict_reason: c.verdict.reason }));
    const weekly = m.series.map((s) => ({ week_ending: s.date, brands_contacted: s.touched, brands_replied: s.replied, qualified_brands: s.qualified, confirmed_deals: s.signed, confirmed_value_inr: s.signedValue }));
    const targets = m.targets.map((t) => ({ effective_at: t.effective_at, qualified_brands_goal: t.qualified_brands_goal, confirmed_partnerships_goal: t.confirmed_partnerships_goal, target_version: t.target_version, active_at_selected_date: m.target && m.target.target_version === t.target_version ? 1 : 0 }));
    const activations = P.T.activations.filter((a) => a.linked_at <= cut).map((a) => ({ activation_id: a.activation_id, brand_id: a.brand_id, brand_name: a.brand_name, opportunity_id: a.opportunity_id, attendee_campaign_id: a.attendee_campaign_id, attendee_campaign_name: a.attendee_campaign_name, linked_at: a.linked_at }));
    const taskRows = (tasks || []).map((t) => ({ task_id: t.id, title: t.title, owner_name: t.owner, due_date: t.due, priority: t.priority, task_status: t.status, linked_to: t.link ? t.link.label || t.link.id : null, created_by: t.source }));
    return { brands, interactions, opportunities, opportunity_history, qualification_history, contacts, campaigns, weekly, targets, activations, tasks: taskRows };
  }
  // columns that must be listed even when a view has no rows yet (an empty task board used to print "tasks()")
  const FIXED_COLS = { tasks: ['task_id', 'title', 'owner_name', 'due_date', 'priority', 'task_status', 'linked_to', 'created_by'] };
  function schemaText(v) {
    return Object.keys(v).map((k) => k + '(' + (v[k][0] ? Object.keys(v[k][0]) : (FIXED_COLS[k] || [])).join(', ') + ')').join('\n');
  }

  // ---- row factories for edits ----------------------------------------------------------------------
  let seqN = 0; const uid = () => Date.now().toString(36) + (seqN++).toString(36);
  function newOppHistoryRow(latest, patch, effectiveAt) {
    return Object.assign({}, latest, patch, { history_id: 'OHU-' + uid(), effective_at: effectiveAt });
  }
  function nextOppId(opps) {
    let max = 0; for (const o of opps) { const n = parseInt(String(o.opportunity_id).slice(1), 10); if (n > max) max = n; }
    return 'O' + String(max + 1).padStart(3, '0');
  }

  return { compute, forecast, sensitivity, views, schemaText, PRESETS, newOppHistoryRow, nextOppId, mergeOps, prepare, dedupe, latestVersions, cutoffOf, addDays, daysBetween, OPEN_STAGES, STAGES, ROOT_EVENTS, WARM_CHANNELS, verdict };
});

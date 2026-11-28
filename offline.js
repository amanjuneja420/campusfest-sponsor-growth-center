'use strict';
/* Built-in answers for the Growth Copilot. No AI model is involved: a keyword router picks one of a fixed set of
   questions and answers it by running the same read-only tools (SQL views, overview, forecast) that the AI copilot uses.
   It exists so that anyone can use the copilot, with or without a model, and it is the fallback when a model is unavailable.
   Pure logic: everything it needs comes in through `ctx`, so it can be unit tested without a browser. */
(function (root) {
  const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
  const pad = (n) => String(n).padStart(2, '0');
  // Dates in the question: 2025-03-15, "15 March", "March 15th", "15 mar 2025". Year defaults to the year of the selected date.
  function parseDates(text, defaultYear) {
    const t = String(text || '').toLowerCase(); const found = [];
    const add = (idx, y, mo, d) => { if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) found.push({ idx, iso: y + '-' + pad(mo) + '-' + pad(d) }); };
    let m; const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/g; while ((m = iso.exec(t))) add(m.index, +m[1], +m[2], +m[3]);
    const dm = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})(?:,?\s+(\d{4}))?\b/g; while ((m = dm.exec(t))) if (MONTHS[m[2]]) add(m.index, m[3] ? +m[3] : defaultYear, MONTHS[m[2]], +m[1]);
    const md = /\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/g; while ((m = md.exec(t))) if (MONTHS[m[1]]) add(m.index, m[3] ? +m[3] : defaultYear, MONTHS[m[1]], +m[2]);
    const seen = new Set(); return found.sort((a, b) => a.idx - b.idx).filter((f) => (seen.has(f.iso) ? false : seen.add(f.iso))).map((f) => f.iso);
  }
  const cell = (v) => String(v == null ? '' : v).replace(/\|/g, '/').replace(/\n/g, ' ');
  const table = (head, rows) => '| ' + head.map(cell).join(' | ') + ' |\n|' + head.map(() => '---').join('|') + '|\n' + rows.map((r) => '| ' + r.map(cell).join(' | ') + ' |').join('\n');
  const OPEN_SQL = (ctx) => '(' + ctx.openStages.map((s) => "'" + s + "'").join(',') + ')';
  const sql = (ctx, query, asOf) => ctx.run('run_sql', asOf ? { query, as_of: asOf } : { query });
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b || a + 's');
  const asOfNote = (ctx, res) => (res && res.as_of && res.as_of !== ctx.live ? ' (data as of ' + res.as_of + ')' : '');

  // ---- handlers: each returns markdown ----
  const H = {
    async summary(ctx) {
      const o = await ctx.run('get_overview', ctx.asOfInput); const k = o.kpi, g = o.active_goals;
      const goalLine = g ? 'Goals in force: ' + g.qualified_brands_goal + ' qualified brands and ' + g.confirmed_partnerships_goal + ' confirmed partnerships (' + g.version + ').' : '';
      return '**Where we stand' + (o.as_of !== ctx.live ? ' on ' + o.as_of : '') + ':** ' + k.confirmed_deals + ' confirmed deals worth ' + ctx.inr(k.confirmed_value_inr) + ' (' + ctx.inr(k.confirmed_cash_value_inr) + ' cash), ' + k.qualified_brands + ' qualified brands, ' + k.open_opportunities + ' open opportunities worth ' + ctx.inr(k.open_proposed_value_inr) + '. ' + o.days_to_event + ' days to the event.\n\n' + goalLine + '\n\n' +
        table(['Funnel stage', 'Brands'], o.funnel.map((f) => [f.stage, f.brands])) + '\n\nConfirmed value is a reported amount, not money received.';
    },
    async campaigns(ctx) {
      const r = await sql(ctx, 'SELECT campaign_name AS campaign, channel, outreach_attempts AS attempts, qualified_brands AS qualified, confirmed_deals AS signed, confirmed_value_inr AS value_inr, verdict, verdict_reason AS why FROM campaigns ORDER BY confirmed_value_inr DESC, outreach_attempts DESC', ctx.asOf);
      const by = (v) => r.rows.filter((x) => x.verdict === v).map((x) => x.campaign);
      const lead = ['SCALE', 'FIX', 'CUT'].map((v) => '**' + v + ':** ' + (by(v).length ? by(v).join(', ') : 'none')).join(' · ');
      return lead + asOfNote(ctx, r) + '\n\n' + table(['Campaign', 'Attempts', 'Qualified', 'Signed', 'Confirmed value', 'Call'], r.rows.map((x) => [x.campaign, x.attempts, x.qualified, x.signed, ctx.inr(x.value_inr), x.verdict])) + '\n\n' +
        r.rows.map((x) => '- **' + x.campaign + ' (' + x.verdict + '):** ' + x.why).join('\n') + '\n\nThe call comes from fixed rules (SCALE needs 3+ signed and 40%+ of qualified brands signed; CUT is 30+ attempts, under 10% of brands qualified and nothing signed; FIX is 5+ qualified but under 40% signed).';
    },
    async noproposal(ctx) {
      const r = await sql(ctx, "SELECT b.brand_id AS brand_id, b.brand_name AS brand, b.industry AS industry, c.campaign_name AS source, c.warm AS warm, b.qualified_at AS qualified_at FROM brands b LEFT JOIN campaigns c ON c.campaign_id = b.qualification_campaign_id WHERE b.qualification_status = 'qualified' AND b.has_opportunity = 0 ORDER BY c.warm DESC, b.qualified_at", ctx.asOf);
      const n = r.row_count, warm = r.rows.filter((x) => x.warm === 1).length;
      if (!n) return 'Every qualified brand has an opportunity' + asOfNote(ctx, r) + '.';
      const cv = await sql(ctx, 'SELECT warm, COUNT(*) AS proposals, SUM(CASE WHEN stage = \'partner_confirmed\' THEN 1 ELSE 0 END) AS signed FROM opportunities WHERE reached_proposal = 1 GROUP BY warm', ctx.asOf);
      const pick = (w) => cv.rows.find((x) => x.warm === w) || { proposals: 0, signed: 0 };
      const conv = 'Proposals that reached a signature, by source: warm ' + pick(1).signed + ' of ' + pick(1).proposals + ', cold ' + pick(0).signed + ' of ' + pick(0).proposals + '.';
      const show = r.rows.slice(0, 12);
      return '**' + plural(n, 'qualified brand') + ' ' + (n === 1 ? 'has' : 'have') + ' no proposal yet' + asOfNote(ctx, r) + ' (' + warm + ' from warm channels).**' + (r.truncated ? ' The list below is capped at the first 40 rows.' : '') + '\n\n' +
        table(['Brand', 'ID', 'Industry', 'Qualified via', 'Warm?', 'Qualified on'], show.map((x) => [x.brand, x.brand_id, x.industry, x.source || 'n/a', x.warm === 1 ? 'yes' : 'no', String(x.qualified_at || '').slice(0, 10)])) + (n > show.length ? '\n\nShowing the first ' + show.length + ' of ' + n + ' (warm channels first, then oldest).' : '') +
        '\n\n' + conv + ' Start with the warm ones. Ask me to "create tasks for the top decisions" to turn this into owner tasks you confirm.';
    },
    async gap(ctx) {
      const o = await ctx.run('get_overview', ctx.asOfInput); const k = o.kpi, g = o.active_goals;
      const open = await sql(ctx, 'SELECT opportunity_id AS id, brand_name AS brand, stage, proposed_value_inr AS proposed, days_since_change AS idle_days, owner_name AS owner, warm FROM opportunities WHERE stage IN ' + OPEN_SQL(ctx) + " ORDER BY CASE WHEN stage = 'negotiating' THEN 0 WHEN stage = 'proposal_sent' THEN 1 ELSE 2 END, proposed_value_inr DESC LIMIT 8", ctx.asOf);
      if (!g) return 'No goal is in force on ' + o.as_of + ', so there is no gap to measure.';
      const cs = await sql(ctx, "SELECT COUNT(*) AS n FROM opportunities WHERE warm = 0 AND stage = 'partner_confirmed'", ctx.asOf); const coldSigned = cs.rows[0].n;
      const gapDeals = g.confirmed_partnerships_goal - k.confirmed_deals, gapQ = g.qualified_brands_goal - k.qualified_brands;
      const head = '**Confirmed partnerships: ' + k.confirmed_deals + ' of ' + g.confirmed_partnerships_goal + (gapDeals > 0 ? ' (gap of ' + gapDeals + ')' : ' (goal met)') + '. Qualified brands: ' + k.qualified_brands + ' of ' + g.qualified_brands_goal + (gapQ > 0 ? ' (gap of ' + gapQ + ')' : ' (goal met)') + '** under ' + g.version + '.';
      const facts = 'Evidence: ' + k.open_opportunities + ' open opportunities worth ' + ctx.inr(k.open_proposed_value_inr) + ', ' + k.open_opportunities_idle_14_days_plus + ' of them untouched for 14+ days; ' + k.qualified_brands_without_opportunity + ' qualified brands have no opportunity. Probability-weighted open value by origin is ' + ctx.inr(k.weighted_open_value_by_origin_inr) + ' (blended: ' + ctx.inr(k.weighted_open_value_blended_inr) + ').';
      const tbl = open.rows.length ? '\n\nOpen deals to push first (negotiating, then proposal sent, largest first):\n\n' + table(['Opportunity', 'Brand', 'Stage', 'Proposed', 'Idle days', 'Owner', 'Warm?'], open.rows.map((x) => [x.id, x.brand, x.stage, ctx.inr(x.proposed), x.idle_days, x.owner, x.warm === 1 ? 'yes' : 'no'])) : '';
      const inf = gapDeals > 0 ? '\n\n**Inference, not data:** closing ' + plural(gapDeals, 'deal') + ' needs some mix of moving these open deals and writing proposals for the ' + k.qualified_brands_without_opportunity + ' qualified brands that have none. I cannot say which will sign.' + (coldSigned === 0 ? ' No cold-source deal is signed in this data, so open deals from cold sources carry little evidence.' : '') : '';
      return head + '\n\n' + facts + tbl + inf;
    },
    async compare(ctx) {
      const d = ctx.dates; const a = d[0] || ctx.live; const b = d[1] || ctx.asof;
      const [x, y] = [await ctx.run('get_overview', { as_of: a }), await ctx.run('get_overview', { as_of: b })];
      const rows = [['Confirmed deals', 'confirmed_deals'], ['Qualified brands', 'qualified_brands'], ['Brands replied', 'brands_replied'], ['Brands contacted', 'brands_contacted'], ['Opportunities', 'opportunities'], ['Open opportunities', 'open_opportunities'], ['Qualified brands without an opportunity', 'qualified_brands_without_opportunity']].map(([l, f]) => { const p = x.kpi[f], q = y.kpi[f]; return [l, p, q, (q - p >= 0 ? '+' : '−') + Math.abs(q - p)]; });
      rows.push(['Confirmed value', ctx.inr(x.kpi.confirmed_value_inr), ctx.inr(y.kpi.confirmed_value_inr), (y.kpi.confirmed_value_inr - x.kpi.confirmed_value_inr >= 0 ? '+' : '−') + ctx.inr(Math.abs(y.kpi.confirmed_value_inr - x.kpi.confirmed_value_inr))]);
      const gl = (o) => (o.active_goals ? o.active_goals.qualified_brands_goal + ' / ' + o.active_goals.confirmed_partnerships_goal : 'none');
      rows.push(['Goal (qualified / confirmed)', gl(x), gl(y), x.active_goals && y.active_goals && x.active_goals.version === y.active_goals.version ? 'same plan' : 'plan changed']);
      return '**Funnel on ' + x.as_of + ' vs ' + y.as_of + '** (each date shows only what was known by the end of that day, IST).\n\n' + table(['Metric', x.as_of, y.as_of, 'Change'], rows);
    },
    async cost(ctx) {
      const r = await sql(ctx, 'SELECT campaign_name AS campaign, outreach_attempts AS attempts, qualified_brands AS qualified, CASE WHEN qualified_brands = 0 THEN NULL ELSE ROUND(outreach_attempts * 1.0 / qualified_brands, 1) END AS per_qualified FROM campaigns ORDER BY outreach_attempts DESC', ctx.asOf);
      return '**The data cannot answer cost per qualified brand.** It has no spend, hours or salary records, so any rupee figure would be invented.\n\nThe nearest thing it supports is effort per qualified brand, measured in outreach attempts:\n\n' + table(['Campaign', 'Attempts', 'Qualified brands', 'Attempts per qualified brand'], r.rows.map((x) => [x.campaign, x.attempts, x.qualified, x.per_qualified == null ? 'none qualified' : x.per_qualified])) + '\n\nIf you can supply hours or spend per campaign, I can turn this into a cost figure.';
    },
    async idle(ctx) {
      const t = await sql(ctx, 'SELECT COUNT(*) AS n, SUM(proposed_value_inr) AS v FROM opportunities WHERE stage IN ' + OPEN_SQL(ctx) + ' AND days_since_change >= 14', ctx.asOf);
      const r = await sql(ctx, 'SELECT opportunity_id AS id, brand_name AS brand, stage, proposed_value_inr AS proposed, days_since_change AS idle_days, owner_name AS owner, warm FROM opportunities WHERE stage IN ' + OPEN_SQL(ctx) + ' AND days_since_change >= 14 ORDER BY days_since_change DESC, proposed_value_inr DESC LIMIT 12', ctx.asOf);
      const n = t.rows[0].n, v = t.rows[0].v || 0;
      if (!n) return 'No open opportunity has been idle for 14+ days' + asOfNote(ctx, t) + '.';
      return '**' + plural(n, 'open opportunity', 'open opportunities') + ' ' + (n === 1 ? 'has' : 'have') + ' not moved in 14+ days' + asOfNote(ctx, t) + ', holding ' + ctx.inr(v) + ' of proposed value.**\n\n' + table(['Opportunity', 'Brand', 'Stage', 'Proposed', 'Idle days', 'Owner', 'Warm?'], r.rows.map((x) => [x.id, x.brand, x.stage, ctx.inr(x.proposed), x.idle_days, x.owner, x.warm === 1 ? 'yes' : 'no'])) + (n > r.rows.length ? '\n\nShowing the 12 longest-idle of ' + n + '.' : '') + '\n\nSuggested rule from the plan: escalate at 14 days idle and close as lost at 21, rather than discounting to unstick a deal.';
    },
    async forecast(ctx) {
      const t = ctx.text.toLowerCase(); const want = [];
      if (/stretch/.test(t)) want.push('stretch'); if (/\bbase\b/.test(t)) want.push('base'); if (/2025|actual|last (year|edition)/.test(t)) want.push('actual2025');
      if (!want.length) want.push('base', 'stretch');
      want.sort((a, b) => ['actual2025', 'base', 'stretch'].indexOf(a) - ['actual2025', 'base', 'stretch'].indexOf(b));
      const ov = {}; let m;
      if ((m = /(\d+(?:\.\d+)?)\s*closers?|closers?\s*(?:of|=|to|:)?\s*(\d+(?:\.\d+)?)/.exec(t))) ov.closers = +(m[1] || m[2]);
      if ((m = /(\d+(?:\.\d+)?)\s*(?:warm\s*)?(?:leads|brands entering)|leads?\s*(?:of|=|to|:)?\s*(\d+(?:\.\d+)?)/.exec(t))) ov.leads = +(m[1] || m[2]);
      const res = []; for (const p of want) res.push([p, await ctx.run('forecast_scenario', Object.keys(ov).length ? { preset: p, overrides: ov } : { preset: p })]);
      const lab = { actual2025: '2025 actual', base: 'Base', stretch: 'Stretch' };
      const f = (o, k) => o.outputs[k]; const n1 = (x) => (Math.round(x * 10) / 10).toString();
      const rows = [['Warm brands entering', (o) => n1(o.inputs.leads)], ['Qualified brands', (o) => n1(f(o, 'qualified'))], ['Proposals', (o) => n1(f(o, 'proposals'))], ['Warm deals signed', (o) => n1(f(o, 'warmDeals'))], ['Cold deals signed', (o) => n1(f(o, 'coldDeals'))], ['Closer capacity', (o) => f(o, 'capacity') + (f(o, 'capacityBinding') ? ' (limiting)' : '')], ['Signed value', (o) => ctx.inr(f(o, 'confirmed'))], ['Cash value of signed deals', (o) => ctx.inr(f(o, 'cashConfirmed'))], ['Cash collected before the event', (o) => ctx.inr(f(o, 'cashCollected'))]];
      const top = res[res.length - 1][1].sensitivity.slice().sort((a, b) => a.delta - b.delta).slice(0, 3).map((s) => s.label + ': ' + (s.delta < 0 ? '−' : '+') + ctx.inr(Math.abs(s.delta))).join('; ');
      return '**Next-edition planning model**' + (Object.keys(ov).length ? ' with your overrides (' + Object.entries(ov).map(([k, v]) => k + ' = ' + v).join(', ') + ')' : '') + '\n\n' + table(['', ...res.map((x) => lab[x[0]])], rows.map(([l, fn]) => [l, ...res.map((x) => fn(x[1]))])) + '\n\nBiggest swings in cash collected (' + lab[res[res.length - 1][0]] + '): ' + top + '.\n\nThese are planning assumptions, not data, except the 2025 column. In built-in mode I can override closers and leads only; the Plan tab has every input.';
    },
    async tasks(ctx) {
      const r = await ctx.run('list_tasks', {});
      if (!r.length) return 'The task board is empty. Ask me to "create tasks for the top decisions" and confirm the ones you want.';
      return '**' + plural(r.length, 'task') + ' on the board.**\n\n' + table(['ID', 'Task', 'Owner', 'Due', 'Status', 'Priority'], r.map((x) => [x.id, x.title, x.owner || 'unassigned', x.due || '', x.status, x.priority]));
    },
    async createtask(ctx) {
      const o = await ctx.run('get_overview', ctx.asOfInput); const top = o.decision_queue.filter((a) => a.severity === 'high').slice(0, 3);
      if (!top.length) return 'The decision queue has no high-severity items, so I have nothing to propose.';
      for (const a of top) await ctx.run('propose_task', { title: a.title, priority: 'high', notes: 'From the decision queue (' + a.severity + '): ' + a.title });
      return '**I proposed ' + plural(top.length, 'task') + ' from the top of the decision queue.** Nothing is created until you confirm each card below.';
    },
    async priorities(ctx) {
      const o = await ctx.run('get_overview', ctx.asOfInput);
      if (!o.decision_queue.length) return 'The decision queue is empty' + (o.as_of !== ctx.live ? ' on ' + o.as_of : '') + '.';
      const order = { high: 0, medium: 1, low: 2 }; const q = o.decision_queue.slice().sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
      return '**Decision queue' + (o.as_of !== ctx.live ? ' on ' + o.as_of : '') + ', most urgent first:**\n\n' + q.map((a, i) => (i + 1) + '. **[' + a.severity + ']** ' + a.title).join('\n') + '\n\nThese are rule-based flags from the data (idle deals, unproposed qualified brands, goal gaps, campaign calls). Ask "create tasks for the top decisions" to assign them.';
    },
    async industry(ctx) {
      const r = await sql(ctx, "SELECT industry, COUNT(*) AS brands, SUM(CASE WHEN qualification_status = 'qualified' THEN 1 ELSE 0 END) AS qualified, SUM(confirmed_deals) AS signed FROM brands GROUP BY industry ORDER BY signed DESC, brands DESC", ctx.asOf);
      return '**Brands, qualified brands and signed deals by industry' + asOfNote(ctx, r) + ':**\n\n' + table(['Industry', 'Brands', 'Qualified', 'Signed deals', 'Signed per 100 brands'], r.rows.map((x) => [x.industry, x.brands, x.qualified, x.signed, Math.round((x.signed / x.brands) * 1000) / 10]));
    },
    async owners(ctx) {
      const r = await sql(ctx, 'SELECT owner_name AS owner, COUNT(*) AS open_deals, SUM(proposed_value_inr) AS open_value, SUM(CASE WHEN days_since_change >= 14 THEN 1 ELSE 0 END) AS idle_14d FROM opportunities WHERE stage IN ' + OPEN_SQL(ctx) + ' GROUP BY owner_name ORDER BY open_deals DESC', ctx.asOf);
      if (!r.rows.length) return 'There are no open opportunities' + asOfNote(ctx, r) + '.';
      return '**Open opportunities by owner' + asOfNote(ctx, r) + ':**\n\n' + table(['Owner', 'Open deals', 'Open value', 'Idle 14+ days'], r.rows.map((x) => [x.owner, x.open_deals, ctx.inr(x.open_value), x.idle_14d]));
    },
    async warmcold(ctx) {
      const r = await sql(ctx, 'SELECT warm, SUM(outreach_attempts) AS attempts, SUM(qualified_brands) AS qualified, SUM(confirmed_deals) AS signed, SUM(confirmed_value_inr) AS value_inr FROM campaigns GROUP BY warm', ctx.asOf);
      const tot = r.rows.reduce((a, x) => a + x.attempts, 0);
      return '**Warm channels (introductions, referrals, inbound form) vs cold (email, LinkedIn, revival)' + asOfNote(ctx, r) + ':**\n\n' + table(['Source type', 'Attempts', 'Share of attempts', 'Qualified brands', 'Signed deals', 'Confirmed value'], r.rows.sort((a, b) => b.warm - a.warm).map((x) => [x.warm === 1 ? 'Warm' : 'Cold', x.attempts, Math.round((x.attempts / tot) * 100) + '%', x.qualified, x.signed, ctx.inr(x.value_inr)]));
    },
    async help(ctx) {
      return '**I am running in built-in mode (no AI model), so I answer a fixed set of questions from the live data.** Try:\n\n' + CHIPS.map((c) => '- ' + c).join('\n') + '\n\nYou can add a date ("as of 15 March") to most questions. Anything else needs an AI model connected.';
    },
  };

  // ---- routing ----
  // strong = a decisive phrase (3 points); keys = supporting words (1 point each)
  const INTENTS = [
    { id: 'campaigns', strong: /scale.{0,30}(fix|cut)|which (campaigns?|channels?)|campaign (scorecard|performance|verdict|call)/, keys: [/campaign/, /channel/, /\bscale\b/, /\bcut\b/, /\bfix\b/, /verdict/, /email|linkedin|referral|revival/] },
    { id: 'noproposal', strong: /(no|without|missing|yet|haven'?t|not).{0,25}(proposal|opportunit)|unworked|never (got|received)/, keys: [/qualified brands?/, /proposal/, /leak/, /opportunit/] },
    { id: 'gap', strong: /\b(goal|target)s?\b|close the gap|how far/, keys: [/confirmed/, /\bgap\b/, /deals?\b/, /partnership/, /\bgoal/] },
    { id: 'compare', strong: /\bcompare\b|\bvs\.?\b|versus|since\b.{0,12}(march|feb|jan|apr|\d)|what changed/, keys: [/today|now|latest|current/, /funnel/, /state of/, /between/] },
    { id: 'cost', strong: /\bcost\b|\bspend\b|\bbudget\b|\broi\b|\bcac\b|\bhours\b|salary|expensive|cheapest/, keys: [/per qualified/, /per deal/, /efficien/] },
    { id: 'idle', strong: /\bidle\b|\bstale\b|\bstuck\b|not moved|haven'?t moved|no movement|slipping|going cold/, keys: [/14/, /open (deals?|opportunit)/, /negotiat/, /\bdays\b/] },
    { id: 'forecast', strong: /forecast|scenario|stretch|base case|next (edition|year|fest)|2026|what if|projection|\bplan(ning)? model/, keys: [/closers?/, /\bleads\b/, /cash collected/, /\bbase\b/, /capacity/] },
    { id: 'createtask', strong: /(create|add|make|open|log|assign|turn).{0,25}\btasks?\b/, keys: [/decision/, /top/, /confirm/] },
    { id: 'tasks', strong: /\btasks?\b|to-?do|task board|execution board/, keys: [/board/, /owner/, /due/, /overdue/] },
    { id: 'priorities', strong: /priorit|what should (i|we) do|do first|focus on|decision queue|top (issues?|risks?|actions?|decisions?)|biggest (risk|problem)/, keys: [/first/, /today/, /urgent/, /decision/, /next step/] },
    { id: 'industry', strong: /industr|sector|segment|categor/, keys: [/signed/, /brands/] },
    { id: 'owners', strong: /\bowners?\b|workload|who (owns|has|is handling)|per (person|owner)|team load/, keys: [/open/, /deals?/, /idle/] },
    { id: 'warmcold', strong: /\bwarm\b|\bcold\b|source type|which sources?/, keys: [/channel/, /intro/, /referral/, /origin/] },
    { id: 'summary', strong: /overview|summary|status|how are we|where are we|headline|how('?s| is) (it|everything) going/, keys: [/numbers/, /dashboard/, /funnel/, /kpi/] },
    { id: 'help', strong: /^(hi|hello|hey|help)\b|what can you|what do you (do|know)|capabilit|how do i use/, keys: [] },
  ];
  const CHIPS = [
    'Which campaigns should we scale, fix or cut, and why?',
    'Which qualified brands have no proposal yet?',
    'How far are we from the confirmed-deals goal, and what would close the gap?',
    'Compare the state of the funnel on 15 March with today.',
    'What was the cost per qualified brand?',
    'Which open deals have been idle for 14+ days?',
    'Show the base and stretch forecast for the next edition.',
    'What should we do first?',
    'Create tasks for the top decisions.',
  ];
  function route(text, nDates) {
    const t = String(text || '').toLowerCase().trim(); if (!t) return null;
    let best = null, bestScore = 0;
    for (const it of INTENTS) {
      let s = 0; if (it.strong.test(t)) s += 3; for (const k of it.keys) if (k.test(t)) s += 1;
      if (it.id === 'compare' && nDates >= 2) s += 3; if (it.id === 'compare' && nDates === 1 && /compare|vs|versus|with today|and today/.test(t)) s += 1;
      if (s > bestScore) { best = it.id; bestScore = s; }
    }
    return bestScore >= 3 ? best : null;
  }
  // ctx: { text, asof, live, openStages, inr(n), run(name,input) -> Promise<result> }
  async function answer(text, ctx) {
    const year = Number(String(ctx.asof || ctx.live || '2025').slice(0, 4)) || 2025;
    const dates = parseDates(text, year); const id = route(text, dates.length);
    if (!id) return { matched: false, text: '**I can only answer a fixed set of questions in built-in mode, and I could not match that one.** I would rather say so than guess. Try one of these:\n\n' + CHIPS.map((c) => '- ' + c).join('\n') + '\n\nOpen-ended questions need an AI model connected.' };
    const c = Object.assign({}, ctx, { text, dates, asOf: id === 'compare' ? undefined : dates[0], asOfInput: dates[0] && id !== 'compare' ? { as_of: dates[0] } : {} });
    try { return { matched: true, intent: id, text: await H[id](c) + '\n\nBuilt-in answer: fixed rules over the live data, no AI model.' }; }
    catch (e) { return { matched: true, intent: id, error: true, text: 'I could not answer that: ' + ((e && e.message) || 'unknown error') + '.' }; }
  }
  root.SGCOffline = { answer, route, parseDates, CHIPS, INTENTS: INTENTS.map((i) => i.id) };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.SGCOffline;
})(typeof window !== 'undefined' ? window : globalThis);

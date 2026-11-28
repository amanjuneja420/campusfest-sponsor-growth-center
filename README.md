# Sponsor Growth Center (RISA Labs Growth APM, Challenge B)

**Live site:** open `index.html` through GitHub Pages or Vercel (see below). **Strategy deck:** `Aman_Juneja_RISA_Growth_APM_Strategy.pdf`.

**Hosting this folder**
- **GitHub Pages:** Settings > Pages > Deploy from a branch > `main` / root. The dashboard and built-in copilot work; for live Gemini answers press the key button in the copilot and paste your own key (stored only in your browser).
- **Vercel:** import the repo (no build step). Optionally set `GEMINI_API_KEY` (comma separated list allowed) in the project settings to give every visitor live answers; `api/chat.js` is the proxy.

**Files:** `index.html`, `app.js`, `engine.js` (forecast and funnel engine), `offline.js` (built-in answers), `remote.js` (Gemini adapter and key rotation), `copilot.js`, `data.json` (provided dataset), `alasql.min.js` (SQL engine), `api/chat.js` (serverless Gemini proxy).

---

# Sponsor Growth Center: RISA Labs Growth APM assignment

**Candidate:** Aman Juneja (IIT Kharagpur, 22EE3AI20)
**Challenge chosen:** B, Sponsorship Growth
**City:** Mumbai (assumption, see below)
**Data:** CampusFest 2025 sponsor dataset (provided, kept unchanged)

## What is in this submission

| Item | What it is |
|---|---|
| `Aman_Juneja_RISA_Growth_APM_Strategy.pdf` | The three-slide strategy |
| Working product (link in the message that came with this file) | Dashboard, campaign and pipeline management, task board and embedded AI copilot |
| `README.md` | This file |
| `app.zip` / `app/` (index.html, app.js, engine.js, offline.js, copilot.js, data.json) | The source of the product, as published |
| `standalone.zip` | A deployable copy that does not need Claude: static site, a small serverless proxy for Google Gemini, and a Gemini key panel (see section 9) |

## 1. Why Challenge B

Both datasets were usable. I chose sponsorship because the sponsor data is small enough to audit by hand, it has the hardest data traps (versioned records, duplicate import rows, populations that must not be mixed), and cash is the outcome the brief asks for. The attendee dataset is untouched and was not used.

## 2. What the data says

All numbers below come from the provided file after removing exact duplicate rows (3 interaction rows, 1 qualification version, 2 opportunity versions) and taking the latest eligible version of each record. They were computed twice, once in Python/pandas during analysis and once in the product's JavaScript engine, and the two agree (see section 8).

| Fact | Value |
|---|---|
| Brands in research list | 180 |
| Brands that replied | 109 |
| Brands with a positive reply | 74 |
| Qualified brands | 60 (goal 55 after the 15 March revision) |
| Opportunities / brands with one | 58 / 57 |
| Confirmed partnerships | 24 (goal 28) |
| Confirmed value | ₹22.4L: ₹20.0L cash (20 deals), ₹2.4L in-kind (4 deals) |
| Outreach attempts | 370 |

Findings that shaped the strategy:

1. **Every confirmed deal came from the three warm sources** (introductions SC02, inbound form SC04, creator referrals SC05). They used 48 of 370 attempts (13%). Email, LinkedIn and revival (SC01, SC03, SC06) used 322 attempts and had no deal still signed at the end of the data (one cold deal, Cobalt Learning, was confirmed and then withdrew; see finding 4).
2. **The leak is proposals, not demand.** Every warm brand that received a first proposal signed (24 of 24 brands; 24 of 25 warm proposals, because one ₹30k add-on to Beardo, opportunity O002, was lost). But 12 of 36 qualified warm brands never got an opportunity record. Median time from qualification to opportunity was 4.9 days.
3. **Follow-ups decay fast.** Reply rate by touch number for the email channel (SC01 and SC06 together): 34% (touch 1: 37 of 109), 14% (touch 2: 11 of 79), 2.5% (touch 3: 2 of 80). Positive replies: 21, 1, 0. LinkedIn first touch: 78% replied, 41% positive.
4. **Idle pipeline.** 8 deals worth ₹7.2L sat in "negotiating" for 22 to 56 days without moving; of the 33 cold-origin opportunities, one (Cobalt Learning, LinkedIn, ₹80k) was confirmed on 25 Feb and withdrew on 20 Mar, and none is signed today.
5. **Industry is not a useful filter.** Share of brands that signed was 9% to 16% in all five industries.
6. **Speed.** Median 16 days from a brand's first touch to its first confirmation (range 5 to 19); the last confirmation was 2 April, 10 days before the event opened.

## 3. The numbers on slide 1

### Model

```
capacity      = closers × 8   (shared by warm and cold deals)
warm deals    = min( leads × qualified rate × proposal rate × close rate , capacity )
cold deals    = min( cold qualified × cold close rate , capacity − warm deals )
signed value  = warm deals × average deal + cold deals × cold deal
cash collected before the fest = signed value × cash share × collection rate
```

Calibrated on 2025 (this reproduces the actual ₹22.4L from 24 deals exactly): leads 44, qualified rate 36/44 = 81.8%, proposal rate 24/36 = 66.7%, close rate 24/24 = 100%, average deal ₹2,240,000 / 24 = ₹93,333, cash share 2,000,000 / 2,240,000 = 89.3%.

| Input | 2025 actual | Base | Stretch | Basis |
|---|---|---|---|---|
| Warm leads | 44 | 52 | 64 | assumption |
| Qualified rate | 81.8% | 80% | 82% | 2025 rate, slightly lower in base |
| Proposal rate | 66.7% | 85% | 95% | assumption, based on the leak |
| Close rate | 100% | 85% | 90% | assumption, haircut for weaker leads |
| Average deal | ₹93,333 | ₹93,333 | ₹105,000 | stretch sits below 2025 P75 (₹110k) |
| Closers × deals each (warm and cold deals share this cap) | 3 × 8 | 4 × 8 | 6 × 8 | 3 closers closed 24 deals |
| Cold qualified, close rate, deal | 24, 0%, n/a | 20, 0%, n/a | 22, 15%, ₹80k | assumption (stretch only) |
| Cash share | 89.3% | 89.3% | 92% | 2025 for base |
| Collected before event | not recorded | 90% | 95% | assumption |

### Results

| | 2025 actual | Base | Stretch |
|---|---|---|---|
| Qualified brands | 36 | 41.6 | 52.5 |
| Proposals | 24 | 35.4 | 49.9 |
| Warm deals / cold deals | 24 / 0 | 30.06 / 0 | 44.87 / 3.13 |
| Signed value | ₹22.40L | ₹28.05L | ₹49.62L |
| Cash value of signed deals | ₹20.00L | ₹25.05L | ₹45.65L |
| **Cash collected before the fest** | n/a | **₹22.55L** | **₹43.37L** |

Closer capacity is shared by warm and cold deals. In base, demand is 30.1 deals against 32 of capacity, so it does not bind. In stretch, demand is 44.87 warm plus 3.3 cold = 48.17 deals against 48, so capacity binds slightly. Warm deals are larger (₹105k vs ₹80k) and proven, so they take capacity first and the cold pilot is trimmed from 3.30 to 3.13 deals (−₹0.14L signed). An earlier version added cold deals on top of the cap and overstated stretch (₹49.75L signed, ₹43.48L collected); this was found in review and corrected.

**Like for like with 2025:** the 2025 ₹20.0L is the cash portion of confirmed value; the dataset has no receipts, so 2025 collection is unknown. The comparable base figure is the cash value of signed deals, ₹25.05L (+25%). The ₹22.55L headline also applies an assumed 90% collection rate, which is why it is the conservative number to commit to.

### Bridge from 2025 to each case (signed value, ₹ lakh)

| Step | Base | Stretch |
|---|---|---|
| 2025 actual | 22.40 | 22.40 |
| 48-hour proposals (proposal rate) | +6.16 | +9.52 |
| More introductions | +1.27 | +4.36 |
| More referrals | +2.54 | +6.54 |
| More inbound | +1.27 | +3.64 |
| Qualified-rate change (80% base, 82% stretch, vs 81.8% in 2025) | −0.63 | +0.07 |
| Close-rate risk allowance | −4.95 | −4.65 |
| Tiered packages (average deal ₹105k) | n/a | +5.24 |
| LinkedIn-first cold pilot | n/a | +2.64 |
| Closer cap (warm and cold deals share 48; cold trimmed) | n/a | −0.14 |
| **Total** | **28.05** | **49.62** |

The steps in each column add up to the total (within 0.01 of rounding). On the slides, the "risk allowance" for each case is the sum of the qualified-rate change and the close-rate allowance (base −5.58 → −₹5.6L), plus the closer cap in stretch (−4.65 + 0.07 − 0.14 = −4.72 → −₹4.7L), rounded to one decimal.

### Sensitivity (change in cash collected)

Base: warm leads −20%: −₹4.51L. Each of average deal, collection, qualified rate, proposal rate, close rate, cash share −10%: −₹2.25L. Stretch: warm leads −20%: −₹8.12L; cash share or collection −10%: −₹4.34L; average deal −10%: −₹4.12L; qualified rate, proposal rate, close rate −10%: −₹4.00L. The Plan tab in the product recalculates all of this live.

## 4. Prioritization framework (slide 2)

**Score = (average of base gain and stretch gain, in ₹ lakh) × confidence ÷ effort in weeks.**

| Rank | Bet | Base gain | Stretch gain | Confidence | Effort (weeks) | Score |
|---|---|---|---|---|---|---|
| 1 | 48-hour proposals and closing desk | 6.2 | 9.5 | 0.8 | 1 | 6.3 |
| 2 | Prospectus with tiers, faster inbound form | 1.3 | 8.9 | 0.4 | 2 | 1.0 |
| 3 | Creator and community referrals | 2.5 | 6.5 | 0.6 | 3 | 0.9 |
| 4 | Alumni and partner introduction sprints | 1.3 | 4.4 | 0.6 | 2 | 0.9 |
| 5 | LinkedIn-first cold, two touches max | 0 | 2.6 | 0.3 | 2 | 0.2 |

Gains for bets 2 to 4 are the lead-growth steps of the bridge split by planned leads added (base 2/4/2 for introductions/referrals/inbound, stretch 6/9/5), and bet 2 also carries the tiered-package step. **Confidence, effort and budgets are my judgement, not data.** Budgets (₹15k, ₹18k, ₹12k, ₹10k, ₹0; total ₹55k) are assumptions.

Dependencies and overlap: bet 1 goes first because more leads without a proposal rule only add to the leak. Bets 2 to 4 share the same closers, so closer capacity gates them and the gains are not additive past that point.

**Growth loop that links the bets:** sign two or three anchor brands early through introductions (bet 4) with 48-hour proposals (bet 1), show their logos and activations in the tiered prospectus (bet 2), and use that proof when asking creators and communities for referrals (bet 3), which lifts qualified inbound and tier mix. It is a hypothesis, and each link has its own threshold on slide 3.

**Experiment design for bet 2 (changed after review):** inbound gave 17 brands over about 10 weeks (≈1.7 a week), so a 3-week split between tiered and flat quotes would leave 2 to 3 leads per arm, with deals ranging from ₹35k to ₹200k. That cannot detect a 15% difference, and a public prospectus would also leak the tiers to the flat-quote group. The plan is now: week 1, test the tier prices on 5 past or warm contacts; week 2, send the tiered prospectus to every warm lead (inbound, referral, introduction); read at week 4 against the 2025 baseline. SCALE if the first 10 proposals show average deal ≥ ₹1.05L, ≥ 50% choosing Growth or Title and proposal→signed ≥ 75%; STOP if proposal→signed falls below 60%; CHANGE for anything in between (proposal→signed 60% to 75%, or over 60% picking Starter), so every outcome triggers one of the three.

**Sponsor motives (hypotheses, not data):** food and beverage, consumer products and personal care brands want product sampling and trial with students (the Beardo case); education and mobility brands want student sign-ups and app installs; media brands want audience and content reach (they had the lowest average deal, ₹71k). Package content and the pitch for each segment follow from these, and the first 10 proposals test them.

**Guardrails:** proposal→signed must stay at or above 75% while proposals get faster; opt-outs stay under 3% of outreach (2025: 7 do-not-contact events on 323 messages sent), and an opted-out brand is never contacted again.

Rejected: more cold email and third touches, revival blasts, discounts to unstick negotiating deals, paid sponsor databases or agency retainers, and in-kind above 10% of value. Reasons are on slide 2.

## 5. The product

Everything is one web app (no build step). Tabs:

- **Overview:** goals vs actuals, funnel by brand, weekly trend with the active goal lines, decision queue (each item can become a task), effort share vs value share per campaign, owner load.
- **Campaigns:** scorecard with a Scale, Fix or Cut call per campaign and the rule behind it, drill-down, reply rate by touch number.
- **Pipeline:** every opportunity with stage, value, owner, days idle and a win chance; edit a deal, create an opportunity (one click from "qualified brands without an opportunity"), log an outreach or reply, update a brand's qualification.
- **Plan and bets:** the section 3 model with sliders, bridge, sensitivity, calibration from the data, and each bet's live reading against its scale, change and stop thresholds.
- **Actions:** task board with owners, due dates, priorities and status; tasks can come from the decision queue or from the copilot.
- **Data and edits:** data-health counts, definitions, what is sourced vs assumed, every edit you made with Undo.

**Date selector.** "Data as of" uses end of day in Asia/Kolkata and only records dated on or before it. Later replies, qualification changes and deals cannot leak into an earlier view. Edits are allowed on the live date (20 April 2025, the last day of data).

**Edits update everything.** An edit is saved as a new dated version of the record, exactly like the source data (the source uses full-state versions, so the latest eligible version wins). Every tab recalculates from the merged data. "Remove all my edits" restores the original data; the provided data is never overwritten.

**Persistence.** Edits and tasks are saved to the artifact's shared database when the viewer has write access. If the viewer cannot write, they are kept in that browser's storage and a banner says so. The "Saved to…" badge at the top shows which one is active.

### Copilot

The model does not get a pasted copy of the data. It gets tools that run on the same live, edited, as-of-filtered records the dashboard uses:

| Tool | What it does |
|---|---|
| `get_overview` | Headline numbers, funnel, goals, campaign summary, decision queue for a date |
| `run_sql` | One read-only SELECT over 11 views (brands, interactions, opportunities, opportunity_history, qualification_history, contacts, campaigns, weekly, targets, activations, tasks) for any date |
| `forecast_scenario` | The planning model with any input overridden |
| `list_tasks` | The board |
| `propose_task`, `propose_opportunity_update`, `propose_create_opportunity` | Queue a change. The user sees a confirmation card; nothing changes until they click Confirm |

The system prompt requires: numbers from tool results only, evidence shown (every answer has an expandable list of the queries it ran), evidence kept apart from inference and assumptions, and an explicit "the data cannot answer this" with the nearest answer available. It lists what the data does not contain: sales cost or hours, bank receipts, invoice dates, attendee impact, brand budgets, geography. Activations are treated as associations only. Because it queries live data, changed data changes its answers.

Questions I used while designing it, covering the three test types the brief mentions: unfamiliar questions ("Which owner has the most open value and how old is it?"), changed data (confirm a deal, then ask "how far are we from the goal?"), and unanswerable ones ("What was the cost per qualified brand?" and "Did the Beardo activation increase attendance?" should both be declined with an explanation).

## 6. Definitions and data rules

- **Brand** = `brand_id`. Contacts, attempts and opportunities are different populations and are never counted as brands.
- **Contacted** = a root event (outreach_sent, web_inbound or introduction_received) dated on or before the selected day. **Replied** = any reply event. A positive reply is not qualification.
- **Qualified** = the latest qualification version on or before the date says `qualified`. **Opportunity stage** is a separate record; confirmed = latest stage `partner_confirmed`.
- **Confirmed value** is the reported amount. It is not bank receipt, and in-kind is not cash. The brief's phrase "cash collected" cannot be measured from this data; my cash figures use an assumed collection rate.
- Campaign credit follows the source campaign on the qualification and opportunity records. It is observational.
- Warm = campaign channel `introduction` or `web_inbound`. Cold = `email` or `linkedin`.
- Win chance for open deals = share of opportunities that reached the same stage and ended confirmed, by warm or cold origin (blended when a stage has fewer than 5 cases). Because all open deals at the latest date are cold and none of the cold ones signed, the by-origin weighted pipeline is ₹0; the blended figure (₹7.88L) is shown beside it and the Pipeline tab explains why.
- Verdict rules: SCALE = at least 3 signed and 40% or more of qualified brands signed. CUT = 30+ attempts, under 10% of brands qualified, nothing signed. FIX = 5+ qualified but under 40% signed.

## 7. Sources, assumptions, limitations

**Sourced from the provided data:** everything in section 2 and the 2025 column of section 3.

**My assumptions (not in the data):** next-edition lead counts, closers and 8 deals per closer, base and stretch rates, cold-pilot performance, cash share and collection rates for the future, budgets, confidence and effort scores, kill thresholds, package prices, the choice of Mumbai, and sponsor motives. The slides tag these on the page.

**Known limitations**

- The dataset is fictional and covers one event, so rates have small samples (introductions: 8 brands). Thresholds are set from those rates minus a margin.
- The 50% advance and full payment inside 14 days of the event assume the sponsor's finance team can pay quickly. Corporate vendor onboarding can take weeks, so collection could fall below the assumed 90% (each 10% costs ₹2.25L of cash in base); the response is to send vendor forms with the first proposal.
- No cost, hours or receipts in the data, so cost per qualified brand and true cash collected cannot be computed. Slide 1 says so.
- Cold deals show none signed at the end of the data, but one (Cobalt Learning, LinkedIn, ₹80k) was confirmed on 25 Feb and withdrew on 20 Mar, which is why the cash policy asks for a 50% advance on signing. Many cold deals were also still open at the end, so the cold close rate may be understated; the model's base case counts none, and the stretch case counts 15% of qualified cold brands.
- Idea 5's gain and idea 2's tiered-package gain are untested hypotheses and carry low confidence scores.
- The copilot has three modes and the badge at the top of the panel says which one is active. (1) Inside Claude it uses the Claude runtime. (2) In the standalone deployment it uses Google Gemini, either through a server key or keys the viewer pastes into the key panel. (3) With no model at all, or when a model call fails, it uses **built-in answers**: nine fixed questions answered by rules over the same live data (campaign verdicts, qualified brands with no proposal, goal gap, date comparison, cost, idle deals, forecast, priorities, task proposals). Built-in mode cannot answer open-ended questions and says so instead of guessing.
- Live Gemini calls are tested only against a mock of Google's API (request shape, tool loop, key rotation, error handling). I could not call Google from my environment, so the first real call happens when you deploy; model names are configurable (`GEMINI_MODELS`) for that reason.
- In the Claude-hosted version, viewers need the link shared with them. The first copilot message asks the viewer to allow use of Claude, and usage counts toward that viewer's limits.
- The date selector replays history; edits are only allowed on the live date, so you cannot "what-if" a past day.
- The three-slide PDF was laid out in HTML and rendered with WeasyPrint; it is dense by design because the brief asks for a lot on three slides.

## 8. Verification done

- Engine vs pandas on the full data: universe 180, contacted 180, replied 109, positive 74, qualified 60, opportunities 58, confirmed 24, confirmed value ₹2,240,000, ₹2,000,000 cash, per-campaign attempts, qualified, signed and value, qualified-without-opportunity 18 (12 warm), weekly series, and goals before and after 15 March all match.
- No-look-ahead: on 14 March the product shows 53 qualified and 17 signed; on 15 March 55 qualified, with the revised goal (55) active.
- Edits: confirming a negotiating deal moved confirmed deals 24 → 25 and value ₹22.4L → ₹23.3L; creating an opportunity for a qualified brand moved "qualified, no proposal" 18 → 17; changing a brand to dormant moved qualified 60 → 59; edits survive a reload; removing them restores the original numbers.
- SQL views were exercised with joins, group-bys, distinct counts, and sub-selects.
- Tests: 186 automated tests (engine, UI in a simulated browser, copilot tools, built-in answers, the Gemini proxy and key rotation). The built-in answers were checked against the raw data (for example 18 qualified brands with no proposal, 12 of them warm; 26 open deals idle 14+ days). Live model answers need the Claude runtime or a Gemini key, so the questions in section 5 are the suggested test script.

## 9. Setup

**Hosted (recommended):** open the product link, sign in to Claude if prompted, and allow use of Claude when the copilot asks. Nothing to install.

**Self-host the dashboard:** serve the `app/` folder with any static server (for example `python3 -m http.server`) and open `index.html`. The dashboard, pipeline editing, plan model and task board work with edits saved in browser storage, and the copilot answers in built-in mode. Loading `alasql` from jsDelivr needs internet access.

**Deploy with Gemini (works without Claude):** unzip `standalone.zip` and deploy it to Vercel (`npx vercel` inside the folder, or import it from GitHub). Optionally set the environment variable `GEMINI_API_KEY` (a comma-separated list is allowed; the next key is used when one is out of quota or rejected) and `GEMINI_MODELS` (default `gemini-3.5-flash,gemini-3.5-flash-lite,gemini-2.5-flash`). Without any server key the site still works: open the copilot, press the key button and paste your own Gemini key or several (free keys from Google AI Studio). Keys pasted there stay in that browser and go only to Google; a key that returns 403 or 429 is skipped and the next one is used. If a model name returns 404 (Google retired it), the next model in the list is tried, so a stale default does not break the copilot. Never put a key into the code or the zip. The standalone folder bundles `alasql` locally, so it needs no CDN; only `app/` loads it from jsDelivr.

**Re-run the numbers:** A test script is not included in the submission; the engine (`engine.js`) is a pure module exported for Node, so `require('./engine.js').compute(require('./data.json'), [], '2025-04-20')` returns every number in section 2.

## 10. Tools and what I reused

Claude (analysis, code, writing; I reviewed and checked the numbers), pandas and Node for verification, AlaSQL 4.17 (SQL over in-page data) from jsDelivr, WeasyPrint for the PDF, DM Sans and Inter fonts. No paid plans were used. All other code was written for this assignment; nothing was copied from a template.

/* ---------- Claude trade ideas: data pack, live call with desk tools, nightly ideas ---------- */
const IDX = { sample: undefined, db: null, night: null, busy: false, status: '', ab: null, packAt: 0 };
const XTEN = ['ON', '3M', '6M', '1Y', '2Y', '3Y', '5Y', '7Y', '10Y', '15Y', '20Y', '30Y'];
const XTYPES = ['curve', 'spread', 'directional', 'volatility', 'basis', 'carry', 'event', 'other'];
const x2 = (x, d = 2) => (x === null || x === undefined || x === '' || !isFinite(+x)) ? null : +(+x).toFixed(d);
const xCut = (s, n) => { s = String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const xDays = (a, b) => (E.parseDate(a) - E.parseDate(b));

function xPack() {
  const ev = denv(), P = { v: 1, kind: 'idpack', asOf: D.val, at: new Date().toISOString(), mk: {}, notes: [] };
  ['USD', 'EUR', 'GBP', 'INR'].filter(c => D.markets[c]).forEach(c => { const mk = D.markets[c], mkt = ev.mkts[c], o = { oisIndex: mk.ois && mk.ois.index };
    try { const cv = mk.curves.find(x => x.role === 'ois'); o.oisParPct = Object.fromEntries(cv.quotes.filter(q => XTEN.includes(q.tenor)).map(q => [q.tenor, x2(q.rate, 3)])); } catch (e) { /* no OIS curve */ }
    try { const g = mk.curves.find(x => x.role === 'govt'); if (g) o.govt = { id: g.id, label: g.label, parPct: Object.fromEntries(g.quotes.filter(q => XTEN.includes(q.tenor)).map(q => [q.tenor, x2(q.rate, 3)])) }; } catch (e) { /* none */ }
    try { const cr = R.carryRoll(mkt, mk, {}), top = a => a.filter(p => isFinite(p.total)).sort((p, q) => Math.abs(q.total) - Math.abs(p.total));
      o.carryRoll3mBp = { byTenor: Object.fromEntries(cr.rows.map(r => [r.label, x2(r.total, 1)])), pairs: top(cr.pairs).slice(0, 5).map(p => ({ name: p.name, legs: p.legs, bp: x2(p.total, 1) })), flies: top(cr.flies).slice(0, 3).map(p => ({ name: p.name, legs: p.legs, bp: x2(p.total, 1) })) }; } catch (e) { /* none */ }
    try { const l = []; sigCollect(c, l); o.signals = l.sort((a, b) => b.score - a.score).slice(0, 8).map(s => ({ area: s.area, idea: xCut(s.idea, 90), why: xCut(s.why, 140), score: x2(s.score, 1) })); } catch (e) { /* none */ }
    try { const v = mk.vol, ei = v.expiries.map((e, i) => [e, i]).filter(([e]) => ['1M', '3M', '6M', '1Y', '2Y', '5Y'].includes(e)), tj = v.tenors.map((t, j) => [t, j]).filter(([t]) => ['1Y', '2Y', '5Y', '10Y', '30Y'].includes(t));
      o.swaptionAtmNormalVolBp = { illustrative: !!v.illustrative, expiries: ei.map(x => x[0]), tenors: tj.map(x => x[0]), grid: ei.map(([, i]) => tj.map(([, j]) => x2(v.atm[i][j], 0))) }; } catch (e) { /* none */ }
    try { if (FEED.latest) o.meetings = R.meetingGaps(ev, (FEED.latest.meetings || []).filter(m => m.ccy === c)).map(m => ({ bank: m.bank, date: m.date, curvePricesBp: x2(m.priced, 1), economistsBp: m.expectedBp, marketReportedBp: m.marketBp === undefined ? null : m.marketBp, gapBp: x2(m.gap, 1) })); } catch (e) { /* none */ }
    o.hasRateHistory = !!histText(c); o.rateHistory = histLabel(c);
    P.mk[c] = o; });
  try { const f = {}; ['SOFR', 'EFFR', 'ESTR', 'SONIA'].forEach(k => { const a = ofLast(k), b = ofLast(k, 5); if (a) f[k] = { date: a.d, pct: a.v, ch5dBp: b ? x2((a.v - b.v) * 100, 1) : null }; }); P.fixings = f; } catch (e) { /* none */ }
  try { if (typeof usLast === 'function') { const u = {}; [['DGS2', '2Y'], ['DGS5', '5Y'], ['DGS10', '10Y'], ['DGS30', '30Y']].forEach(([id, n]) => { const a = usLast('d', id, 0), w = usLast('d', id, 5), m = usLast('d', id, 21); if (a) u[n] = { date: a.d, pct: a.v, ch1wBp: w ? x2((a.v - w.v) * 100, 0) : null, ch1mBp: m ? x2((a.v - m.v) * 100, 0) : null }; }); P.usTreasuryYields = u; } } catch (e) { /* none */ }
  try { const v = R.value(D.book, ev), v1 = R.value(D.book, R.env(D.markets, dval(), { fixings: D.fixings, shift: () => 1 })), by = {};
    liveBook().forEach(t => { const a = v.byId[t.id], b = v1.byId[t.id]; if (!a || !b || !isFinite(a.pvUSD) || !isFinite(b.pvUSD)) return; const k = t.ccy; by[k] = by[k] || { trades: 0, pvUSD: 0, dv01USD: 0, products: {} }; by[k].trades++; by[k].pvUSD += a.pvUSD; by[k].dv01USD += b.pvUSD - a.pvUSD; by[k].products[t.type] = (by[k].products[t.type] || 0) + 1; });
    Object.values(by).forEach(x => { x.pvUSD = Math.round(x.pvUSD); x.dv01USD = Math.round(x.dv01USD); });
    P.book = { trades: liveBook().length, byCcy: by, dv01Means: 'USD change if every curve rises 1 bp; negative = long duration' }; } catch (e) { P.notes.push('book value unavailable'); P.book = {}; }
  try { if (RISK) P.book.limits = xLimits().map(r => ({ limit: r.k, used: Math.round(r.v), max: r.lim, breach: !!r.breach })); else P.notes.push('risk not run today: limits unknown'); if (VARR) P.book.var99USD = Math.round(VARR.var99); } catch (e) { /* none */ }
  try { if (typeof rsNote === 'function') { const n = rsNote(); P.research = { noteHeadline: n ? xCut(String(n.headline || ''), 200) : null,
      views: Object.values(D.rs.views).filter(v => v.status === 'open').slice(0, 12).map(v => ({ id: v.id, title: v.title, measure: rsMeasTxt(v.measure), dir: v.dir, entry: v.entry, now: v.now, target: v.target, stop: v.stop, horizonDays: v.horizonDays, conviction: v.conviction })),
      hooks: rsLibAll().filter(x => (x.hooks || []).length).slice(0, 12).map(x => ({ lib: x.id, title: xCut(String(x.title || ''), 120), source: x.source, hooks: x.hooks.slice(0, 2) })) }; } } catch (e) { P.notes.push('research unavailable'); }
  try { const ev2 = ev; P.paperIdeas = (D.ideas || []).filter(i => !i.closed).slice(-10).map(i => { let m = null; try { m = R.ideaMark(ev2, i); } catch (e) { m = null; } return { name: xCut(i.name, 60), ccy: i.ccy, kind: i.kind, dir: i.dir, tenors: i.tenors, entryBp: x2(i.entryLevel, 2), nowBp: m ? x2(m.level, 2) : null, pnl: m ? Math.round(m.pnl) : null, src: i.src || 'you' }; });
    const cl = (D.ideas || []).filter(i => i.src === 'claude' && i.closed); P.claudeTrackRecord = { closed: cl.length, wins: cl.filter(i => i.closed.pnl > 0).length }; } catch (e) { /* none */ }
  try { const L = FEED.latest; if (L) { const d0 = D.val;
      P.calendarNext14d = (L.calendar || []).filter(x => x.date >= d0 && xDays(x.date, d0) <= 14 && x.importance !== 'low').sort((a, b) => (a.date + (a.timeIST || '') < b.date + (b.timeIST || '') ? -1 : 1)).slice(0, 18).map(x => ({ date: x.date, ccy: x.ccy, event: xCut(x.event, 50), period: x.period, consensus: x.consensus, previous: x.previous }));
      P.recentSurprises = (L.calendar || []).filter(x => x.actual !== null && x.actual !== undefined && x.consensus !== null && x.consensus !== undefined && x.date <= d0 && xDays(d0, x.date) <= 12).slice(-10).map(x => ({ date: x.date, ccy: x.ccy, event: xCut(x.event, 50), actual: x.actual, consensus: x.consensus }));
      P.centralBankTone = (L.cb || []).filter(x => xDays(d0, x.date) <= 21).slice(0, 8).map(x => ({ bank: x.bank, date: x.date, who: xCut(x.who, 40), tone: x.tone, gist: xCut(x.summary, 120) }));
      P.news = (L.news || []).filter(x => xDays(d0, x.date) <= 4 && (x.relevance || 0) >= 2).sort((a, b) => (b.relevance || 0) - (a.relevance || 0)).slice(0, 6).map(x => ({ date: x.date, ccy: x.ccy, topic: x.topic, gist: xCut(x.summary, 140), tone: x.tone }));
      P.feedAsOf = L.asOf; } else P.notes.push('no market digest loaded'); } catch (e) { /* none */ }
  try { const a = typeof auOfficial === 'function' ? auOfficial() : []; P.auctions = a.filter(x => x.d && Math.abs(xDays(x.d, D.val)) <= 7).slice(0, 12).map(x => ({ country: x.c, date: x.d, security: xCut(x.sec, 40), status: x.st, tenorY: x.tn, yieldPct: x.y === undefined ? null : x.y, bidToCover: x.btc === undefined ? null : x.btc, tailBp: x.tail === undefined ? null : x.tail })); } catch (e) { /* none */ }
  try { const b = bSummary(); if (b && b.contracts.length) P.treasuryFuturesBasis = b; } catch (e) { /* none */ }
  try { P.structures = xStdStructs(); } catch (e) { /* none */ }
  try { if (typeof rsPackExtra === 'function') rsPackExtra(P); } catch (e) { P.notes.push('research agenda unavailable'); }
  return P;
}
function xStdStructs() { const list = {}; ['USD', 'EUR', 'GBP', 'INR'].filter(c => D.markets[c]).forEach(c => { const L = [];
    [['outright', ['2Y']], ['outright', ['5Y']], ['outright', ['10Y']], ['outright', ['30Y']], ['curve', ['2Y', '5Y']], ['curve', ['2Y', '10Y']], ['curve', ['5Y', '30Y']], ['curve', ['10Y', '30Y']], ['fly', ['2Y', '5Y', '10Y']], ['fly', ['5Y', '10Y', '30Y']]].forEach(([k, t]) => { try { const m = xStruct({ ccy: c, kind: k, tenors: t, dv01: 10000 }); L.push({ kind: k, dir: m.dir, tenors: t, levelBp: m.levelBp, carryRoll3mBp: m.carryRoll3mBp }); } catch (e) { /* tenor missing */ } });
    list[c] = L; });
  return { note: 'levels and 3-month carry and roll from the desk curves for 10,000 of DV01, in the direction shown (receive, steepener, receive belly); the opposite direction has the opposite carry and roll', list }; }

/* desk tools Claude can call while it thinks */
function xDir(k, d) { d = String(d || '').toLowerCase(); if (k === 'outright') return d.startsWith('pay') ? 'pay' : 'receive'; if (k === 'curve') return d.startsWith('flat') ? 'flattener' : 'steepener'; return d.startsWith('pay') ? 'pay belly' : 'receive belly'; }
function xIdeaIn(x, extra = {}) { const c = x.ccy, mk = D.markets[c]; if (!mk) throw new Error('unknown currency ' + c); const k = x.kind, n = { outright: 1, curve: 2, fly: 3 }[k]; if (!n) throw new Error('kind must be outright, curve or fly');
  const tenors = (x.tenors || []).map(t => String(t).toUpperCase()).slice(0, n); if (tenors.length !== n) throw new Error(`${k} needs ${n} tenor(s)`);
  const ys = tenors.map(t => R.tenorYears(R.tenor(t))); if (ys.some((y, i) => !isFinite(y) || (i && y <= ys[i - 1]))) throw new Error('give tenors from short to long, e.g. 2Y, 10Y');
  return { id: 'I' + Date.now() + Math.random().toString(36).slice(2, 5), name: 'tmp', ccy: c, kind: k, dir: xDir(k, x.dir), tenors, dv01: +x.dv01 > 0 ? +x.dv01 : 10000, target: +x.target > 0 ? +x.target : 10, stop: +x.stop > 0 ? +x.stop : 10, thesis: '', ...extra }; }
function xStruct(x) { const i = xIdeaIn(x), ev = denv(), mk = D.markets[i.ccy], o = R.ideaOpen(ev.mkts[i.ccy], mk, i);
  const cr = R.carryRoll(ev.mkts[i.ccy], mk, { h: 3, tenors: i.tenors.map(t => R.tenor(t).n * (R.tenor(t).u === 'Y' ? 12 : 1)) }), byL = Object.fromEntries(cr.rows.map(r => [r.label, r.total])), c3 = R.ideaLegs(i).reduce((s, l) => s + l.w * (byL[l.tenor] || 0), 0);
  return { ccy: i.ccy, kind: i.kind, dir: i.dir, tenors: i.tenors, levelBp: x2(o.entryLevel, 2), legs: o.legs.map(l => ({ tenor: l.tenor, side: l.payFixed ? 'pay fixed' : 'receive fixed', notional: Math.round(l.notional), parRatePct: x2(l.K, 4) })), carryRoll3mBp: x2(c3, 2), carryRoll3mCcy: Math.round(c3 * i.dv01), dv01: i.dv01 }; }
function xLeg(l, ev = denv()) { const ty = l && l.type; if (!R.TYPES[ty]) throw new Error('unknown product ' + ty); const c = l.ccy, mk = D.markets[c]; if (!mk) throw new Error('unknown currency ' + c);
  const base = ty === 'fra' ? { ...PDEF, ...FRADEF } : PDEF, t = { type: ty, ccy: c, cpty: 'Dealer', tradeDate: D.val };
  PFIELDS[ty].forEach(([k]) => { const v = l[k]; t[k] = v !== undefined && v !== null && v !== '' ? v : base[k]; });
  ['payFixed', 'payer', 'long', 'isCap'].forEach(k => { if (k in t) t[k] = t[k] === true || t[k] === 'true'; });
  ['K', 'spreadBp', 'volBp', 'freqMonths', 'qty', 'px', 'cpn', 'face', 'zBp', 'callPx', 'oasBp', 'corr'].forEach(k => { if (k in t && !(k === 'K' && t.K === 'ATM')) t[k] = t[k] === '' || t[k] === null ? NaN : parseFloat(t[k]); });
  ['tenor', 'start', 'end', 'expiry', 'firstEx', 'cmsTenor', 'cmsTenor2', 'contract'].forEach(k => { if (typeof t[k] === 'string') t[k] = t[k].trim().replace(/^SPOT$/i, 'spot'); });
  if ('a' in t) t.a = 0.03; if ('index' in t && t.index !== 'OIS' && !(mk.terms && mk.terms[t.index])) t.index = ty === 'fra' ? Object.keys(mk.terms || {})[0] : 'OIS';
  if (ty === 'bond' && !mk.curves.some(x => x.id === t.curve)) { const g = mk.curves.find(x => x.role === 'govt'); if (!g) throw new Error(`no government curve for ${c}`); t.curve = g.id; }
  t.notional = +l.notional > 0 ? +l.notional : 1e7; if (ty === 'fut') { t.notional = 0; t.qty = t.qty || 0; } if (ty === 'bond') t.notional = t.face;
  if (ty === 'swaption' && !isFinite(+t.K)) t.K = 'ATM'; if (!isFinite(t.volBp)) delete t.volBp;
  if (ty === 'fra') { delete t.settle; delete t.interp; if (!isFinite(t.K)) { const r = R.price({ ...t, K: '' }, ev); t.K = +(r.R * 100).toFixed(6); } }
  if (ty === 'swap' && !isFinite(t.K)) { const r = R.price({ ...t, K: 0 }, ev); t.K = +(r.par * 100).toFixed(6); }
  if (['bermudan', 'cap', 'cms', 'cmsso'].includes(ty) && !isFinite(+t.K)) throw new Error(`a ${R.TYPES[ty]} needs a strike K in %`);
  if (+l.dv01 > 0 && !['fut', 'bond'].includes(ty)) { const r = R.price(t, ev); if (isFinite(r.dv01) && Math.abs(r.dv01) > 0) t.notional = Math.max(1e5, Math.round(t.notional * (+l.dv01) / Math.abs(r.dv01) / 1e5) * 1e5); }
  t.label = M.pricer.label(t); return t; }
const XTOOLS = [
  { name: 'structure_metrics', description: 'Exact desk numbers for an OIS swap structure: level now in bp (outright = rate, curve = long minus short, fly = 2×belly minus wings), the legs (notional, side, par rate) sized to a DV01, and 3-month carry and roll in bp and in currency. Use it before you finalise any swap curve, fly or outright idea.',
    inputSchema: { type: 'object', properties: { ccy: { type: 'string', enum: ['USD', 'EUR', 'GBP', 'INR'] }, kind: { type: 'string', enum: ['outright', 'curve', 'fly'] }, dir: { type: 'string', description: 'outright: receive or pay; curve: steepener or flattener; fly: receive belly or pay belly' }, tenors: { type: 'array', items: { type: 'string' }, description: 'short to long, e.g. ["2Y","10Y"]' }, dv01: { type: 'number', description: 'risk per bp in the currency' } }, required: ['ccy', 'kind', 'tenors'] },
    execute: x => xStruct(x) },
  { name: 'price_trade', description: 'Price one desk trade (same fields as a leg) on today\'s curves and swaption vol cube. Returns the filled-in trade, PV, DV01 and vega. Use it for options and anything that is not a plain swap structure.',
    inputSchema: { type: 'object', properties: { type: { type: 'string', enum: Object.keys(R.TYPES) }, ccy: { type: 'string', enum: ['USD', 'EUR', 'GBP', 'INR'] } }, required: ['type', 'ccy'], additionalProperties: true },
    execute: x => { const ev = denv(), t = xLeg(x, ev), r = R.price(t, ev); return { label: t.label, K: t.K, notional: t.notional, pv: x2(r.pv, 0), dv01: x2(r.dv01, 0), vega: x2(r.vega, 0) }; } }
];
const XSCHEMA = `{"asOf":"YYYY-MM-DD","marketRead":"2-3 sentences on what the data says now",
"ideas":[{"title":"short name","type":"curve|spread|directional|volatility|basis|carry|event|other","ccy":"USD|EUR|GBP|INR",
"structure":{"kind":"outright|curve|fly","dir":"receive|pay|steepener|flattener|receive belly|pay belly","tenors":["2Y","10Y"]} or null,
"legs":[desk trades, see LEGS] or [],"entry":number,"unit":"bp|%|bp vol|32nds","target":number (bp in your favour),"stop":number (bp against you),
"dv01":number (risk per bp, in ccy),"horizonDays":number,"carry3mBp":number or null,"conviction":1|2|3,
"thesis":"why, at most 60 words","evidence":["up to 6 short items, each with a number from DATA"],"catalysts":["YYYY-MM-DD what"],
"risks":"at most 30 words","invalidation":"what would prove it wrong, at most 25 words","hedgesBook":true|false}],
"watch":["up to 4 things to monitor"],"dataGaps":["data you wanted but did not have"]}`;
const XLEGS = `swap {"type":"swap","ccy":"USD","index":"OIS","start":"spot" or a forward start like "1Y","tenor":"10Y","payFixed":true,"dv01":10000} (rate omitted = par; notional set from dv01)
swaption {"type":"swaption","ccy":"USD","index":"OIS","expiry":"3M","tenor":"10Y","K":"ATM" or strike %,"payer":true,"long":true,"notional":50000000}
cap/floor {"type":"cap","ccy":"USD","index":"OIS","start":"spot","tenor":"5Y","freqMonths":3,"K":4.0,"isCap":true,"long":true,"notional":50000000}
rate future {"type":"fut","ccy":"USD","contract":"H7","qty":-20,"px":96.10}
government bond {"type":"bond","ccy":"USD","curve":"<govt id from DATA>","cpn":4.25,"maturity":"2035-11-15","face":10000000}`;
function xPrompt(P, tools = true) {
  return `You are a senior rates strategist for a small buy-side rates fund. Using only DATA (the fund's own desk analytics, as of ${P.asOf})${tools ? ' and the two desk tools' : ''}, propose 3 to 6 trade ideas with positive expected P&L over a holding period of 1 week to 3 months.

Look across: curve (steepeners, flatteners, butterflies), spreads (swap spreads, cross-market), directional duration around data and central-bank meetings, volatility (swaptions or caps rich or cheap), Treasury futures basis, carry and roll, event or policy-meeting trades, and anything else with a positive expected P&L. Rank by expected P&L for the risk taken.

Rules:
- Ground every idea in specific numbers from DATA (signal scores, carry and roll, vol levels, meeting pricing gaps, data surprises, auction results, fixings). Never invent data. Prefer ideas where signals and carry agree; say plainly when they disagree.
${tools ? '- For swap structures call structure_metrics first and use its level, legs and carry. Use price_trade for options.' : '- For swap structures use DATA.structures (levels and 3-month carry and roll for standard structures) and the carry tables; say when a level is approximate.'}
- Size with dv01 in the idea's currency so the whole book stays inside DATA.book.limits; if limits are unknown, keep each idea at or below 10,000 of currency per bp and say so.
- Target and stop are in bp of the structure's level (vol bp for vol ideas). A stop wider than the target needs conviction 3 and a reason.
- Respect the existing book (DATA.book) and open paper ideas (DATA.paperIdeas): do not duplicate them; flag ideas that hedge the book.
- If vols are flagged illustrative, or history is missing, say so and lower conviction.
- These are analytical ideas for a paper-trading and learning desk, not investment advice; be candid about weaknesses.

Leg formats (LEGS) for ideas that can be booked:
${XLEGS}

Answer with JSON only, no prose before or after, matching SCHEMA:
${XSCHEMA}

DATA:
${JSON.stringify(P)}`; }
function xNum(v) { return v === null || v === undefined || v === '' || !isFinite(+v) ? null : +v; }
function xClean(o) { if (!o || !Array.isArray(o.ideas)) return null;
  const ideas = o.ideas.slice(0, 8).map(i => { const st = i.structure && typeof i.structure === 'object' && ['outright', 'curve', 'fly'].includes(i.structure.kind) && Array.isArray(i.structure.tenors) ? { kind: i.structure.kind, dir: xCut(i.structure.dir, 20), tenors: i.structure.tenors.slice(0, 3).map(t => xCut(t, 6)) } : null;
    return { title: xCut(i.title, 90) || 'Untitled idea', type: XTYPES.includes(i.type) ? i.type : 'other', ccy: ['USD', 'EUR', 'GBP', 'INR'].includes(i.ccy) ? i.ccy : 'USD', structure: st,
      legs: Array.isArray(i.legs) ? i.legs.filter(l => l && typeof l === 'object' && R.TYPES[l.type]).slice(0, 4) : [], entry: xNum(i.entry), unit: xCut(i.unit, 8) || 'bp', target: xNum(i.target), stop: xNum(i.stop), dv01: xNum(i.dv01), horizonDays: xNum(i.horizonDays), carry3mBp: xNum(i.carry3mBp),
      conviction: Math.max(1, Math.min(3, Math.round(xNum(i.conviction) || 1))), thesis: xCut(i.thesis, 480), evidence: (Array.isArray(i.evidence) ? i.evidence : []).slice(0, 6).map(e => xCut(e, 160)), catalysts: (Array.isArray(i.catalysts) ? i.catalysts : []).slice(0, 5).map(e => xCut(e, 90)),
      risks: xCut(i.risks, 240), invalidation: xCut(i.invalidation, 200), hedgesBook: i.hedgesBook === true }; });
  return { asOf: xCut(o.asOf, 10), marketRead: xCut(o.marketRead, 600), ideas, watch: (Array.isArray(o.watch) ? o.watch : []).slice(0, 4).map(w => xCut(w, 140)), dataGaps: (Array.isArray(o.dataGaps) ? o.dataGaps : []).slice(0, 5).map(w => xCut(w, 140)), at: o.at, src: o.src, packAt: o.packAt, tier: o.tier }; }
function xParse(text) { const s = String(text || ''), a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b <= a) return null; try { return xClean(JSON.parse(s.slice(a, b + 1))); } catch (e) { return null; } }
function xSavePack(P) { if (!IDX.db) return; try { IDX.db.doc('idpack/latest').set(P).then(() => { IDX.packAt = Date.now(); }, () => {}); } catch (e) { /* offline */ } }
async function xGenerate(focus) { if (IDX.busy) return; const s = IDX.sample; focus = focus && typeof focus === 'object' && focus.title ? focus : null;
  if (!s) { IDX.status = 'Claude is available in the Claude version of Rates Desk, or from your laptop server at http://localhost:8787.'; xIdeasUi(); return; }
  IDX.busy = true; IDX.ab = new AbortController(); IDX.status = 'Collecting the desk data…'; xIdeasUi();
  let P; try { P = xPack(); } catch (e) { IDX.busy = false; IDX.status = 'Could not collect the data: ' + e.message; xIdeasUi(); return; }
  xSavePack(P); const deep = !!V('ix-deep');
  try { IDX.status = 'Claude is reading the data…'; xIdeasStatus();
    const local = !!s.local; if (local) IDX.status = 'Claude Code on your laptop is reading the data (about a minute)…', xIdeasStatus();
    const r = await s(xPrompt(P, !local) + (focus ? `\n\nFOCUS: build at least two of the ideas on this ${focus.kind === 'view' ? 'research view' : 'piece of research'}, say plainly if the desk's data argues against it, and name it in evidence:\n${JSON.stringify(focus)}` : ''), { modelTier: deep ? 'complex' : 'default', ...(local ? {} : { tools: XTOOLS }), signal: IDX.ab.signal, onText: ({ text }) => { IDX.status = text && !/^Thinking/.test(text) ? `Claude is writing (${text.length} characters)…` : 'Claude is thinking and checking numbers with the desk tools…'; xIdeasStatus(); } });
    const o = xParse(r && r.text); if (!o || !o.ideas.length) throw new Error('the reply was not in the expected format' + (r && r.truncated ? ' (it was cut off)' : ''));
    o.at = new Date().toISOString(); o.src = 'live'; if (focus) o.focus = xCut(focus.title, 140); o.tier = deep ? 'deep' : 'standard'; o.packAt = P.at; D.cIdeas = o; dsave();
    IDX.status = `${o.ideas.length} ideas from Claude at ${o.at.slice(11, 16)} UTC${focus ? `, built on “${xCut(focus.title, 90)}”` : ''}.`; }
  catch (e) { IDX.status = e && e.code === 'not_granted' ? 'Claude access was not granted for this page.' : e && e.code === 'rate_limited' ? 'Claude is busy: try again in a few minutes.' : e && (e.name === 'AbortError' || e.code === 'aborted') ? 'Stopped.' : 'No ideas this time: ' + ((e && e.message) || e); }
  IDX.busy = false; IDX.ab = null; xIdeasUi(); }

/* page section on the Ideas tab */
function xIdeasHtml() { return `<section class="xi"><div class="head2"><div><h2>Claude's trade ideas</h2><p class="lede">Claude reads the desk's own analytics (curves, carry and roll, signals, vols, policy pricing, the calendar and news, your book and limits), checks numbers with the desk's pricing tools, and proposes trades for a 1-week to 3-month horizon. A fresh set arrives each morning from the nightly run; press Generate for a set on today's live data.</p></div></div>
  <div class="row"><button type="button" class="b" id="ix-go">Generate ideas</button><button type="button" class="b g" id="ix-stop" hidden>Stop</button>${fChk('ix-deep', 'Deep analysis (slower, uses more of your Claude allowance)', false)}</div>
  <p class="note" id="ix-st" role="status"></p><div id="ix-live"></div><div id="ix-night"></div>
  <p class="note">Ideas are analysis by Claude from the data on this page, not investment advice. Track them on paper first; "Book legs" sends the trades to Middle office for verification like any other booking.</p></section>`; }
function xStars(n) { return '●'.repeat(n) + '○'.repeat(3 - n); }
function xCard(i, n, src) { const u = i.unit || 'bp', f = v => v === null ? '—' : String(v), cy = i.ccy;
  const lv = [`Entry <b>${esc(f(i.entry))}${i.entry === null ? '' : ' ' + esc(u)}</b>`, `Target <b>${i.target === null ? '—' : '+' + esc(f(i.target)) + ' bp'}</b>`, `Stop <b>${i.stop === null ? '—' : '−' + esc(f(Math.abs(i.stop))) + ' bp'}</b>`, `Size <b>${i.dv01 === null ? '—' : esc(short(i.dv01, cy)) + ' per bp'}</b>`, `Carry and roll, 3 months <b>${i.carry3mBp === null ? '—' : esc(sBp(i.carry3mBp, 1))}</b>`, `Horizon <b>${i.horizonDays === null ? '—' : esc(f(i.horizonDays)) + ' days'}</b>`];
  const can = { track: !!i.structure, book: i.legs.length > 0 };
  return `<article class="ic"><header><b>${esc(i.title)}</b> <span class="chip verified">${esc(i.type)}</span> <span class="chip">${esc(cy)}</span> <span class="note" title="conviction ${i.conviction} of 3">conviction ${xStars(i.conviction)}</span>${i.hedgesBook ? ' <span class="chip confirmed">hedges the book</span>' : ''}</header>
  <div class="lv">${lv.map(x => `<span>${x}</span>`).join('')}</div>${i.thesis ? `<p>${esc(i.thesis)}</p>` : ''}${i.evidence.length ? `<ul>${i.evidence.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
  <p class="note">${i.catalysts.length ? `<b>Catalysts:</b> ${esc(i.catalysts.join('; '))}. ` : ''}${i.risks ? `<b>Risks:</b> ${esc(i.risks)} ` : ''}${i.invalidation ? `<b>Wrong if:</b> ${esc(i.invalidation)}` : ''}</p>
  ${i.legs.length ? `<p class="note"><b>Legs:</b> ${esc(i.legs.map(l => xLegText(l)).join('; '))}</p>` : ''}
  <div class="row">${can.track ? `<button type="button" class="b" data-x="track" data-n="${n}" data-s="${src}">Track on paper</button>` : ''}${can.book ? `<button type="button" class="b g" data-x="book" data-n="${n}" data-s="${src}">Book legs</button>` : ''}${!can.track && !can.book ? '<span class="note">Track this one by hand: it has no swap structure or bookable legs.</span>' : ''}</div></article>`; }
function xLegText(l) { try { return xLeg(l).label; } catch (e) { return `${l.type} ${l.ccy || ''} (${e.message})`; } }
function xList(o, src, head) { if (!o) return ''; const when = o.at ? `${o.at.slice(0, 10)} ${o.at.slice(11, 16)} UTC` : o.asOf || '';
  return `<h3>${esc(head)} <span class="note">${esc(when)}${o.tier ? ` · ${esc(o.tier)}` : ''}${o.packAt ? ` · desk data from ${esc(String(o.packAt).slice(0, 16).replace('T', ' '))}` : ''}</span></h3>${o.marketRead ? `<p>${esc(o.marketRead)}</p>` : ''}
  ${o.ideas.map((i, n) => xCard(i, n, src)).join('')}${o.watch.length ? `<p class="note"><b>Watch:</b> ${esc(o.watch.join('; '))}</p>` : ''}${o.dataGaps.length ? `<p class="note"><b>Data gaps:</b> ${esc(o.dataGaps.join('; '))}</p>` : ''}`; }
function xIdeasStatus() { const el = $('ix-st'); if (el) el.textContent = IDX.status || (IDX.sample === null ? 'Generate works in the Claude version of Rates Desk, or when Rates Desk runs from your laptop server (http://localhost:8787); the public site shows the desk only.' : ''); }
function xIdeasUi() { if (!$('ix-go')) return; $('ix-go').disabled = IDX.busy || IDX.sample === null; $('ix-stop').hidden = !IDX.busy; xIdeasStatus();
  const tr = (D.ideas || []).filter(i => i.src === 'claude'), cl = tr.filter(i => i.closed), w = cl.filter(i => i.closed.pnl > 0).length;
  $('ix-live').innerHTML = D.cIdeas ? xList(xClean(D.cIdeas), 'live', 'Latest ideas you generated') : '';
  $('ix-night').innerHTML = (IDX.night ? xList(IDX.night, 'night', 'Morning ideas from the nightly run') : '') + (tr.length ? `<p class="note">Claude ideas tracked on paper: ${tr.length - cl.length} open, ${cl.length} closed${cl.length ? `, ${Math.round(100 * w / cl.length)}% closed with a profit` : ''}.</p>` : ''); }
function xPick(src, n) { const o = src === 'live' ? xClean(D.cIdeas) : IDX.night; return o && o.ideas[+n]; }
function xTrack(i) { const ev = denv(), x = xIdeaIn({ ccy: i.ccy, kind: i.structure.kind, dir: i.structure.dir, tenors: i.structure.tenors, dv01: i.dv01, target: i.target, stop: i.stop }, { name: i.title, thesis: i.thesis, src: 'claude' });
  const o = R.ideaOpen(ev.mkts[x.ccy], D.markets[x.ccy], x); o.src = 'claude'; D.ideas.push(o); changed('quiet'); jToast(`Tracking "${i.title}" on paper from ${o.entryLevel.toFixed(2)} bp.`); runMod('ideas'); }
function xBook(i) { if (!jNeed('trader', 'Booking a trade')) return; const ev = denv(), out = [];
  try { i.legs.forEach(l => { const t = xLeg({ ...l, ccy: l.ccy || i.ccy }, ev); R.ensureBooked(t, D.val); t.idea = i.title; out.push(t); }); } catch (e) { jToast('Not booked: ' + e.message); return; }
  bookTrades(out, {}, () => jToast(`Booked ${out.map(t => t.id).join(', ')} for "${i.title}", now pending verification.`)); }
{ const h0 = M.ideas.html, i0 = M.ideas.init, r0 = M.ideas.run;
  M.ideas.html = () => xIdeasHtml() + h0();
  M.ideas.init = function () { i0.call(this); $('ix-go').addEventListener('click', () => xGenerate()); $('ix-stop').addEventListener('click', () => { if (IDX.ab) IDX.ab.abort(); });
    $('p-ideas').addEventListener('click', e => { const b = e.target.closest('button[data-x]'); if (!b) return; const i = xPick(b.dataset.s, b.dataset.n); if (!i) return; try { if (b.dataset.x === 'track') xTrack(i); else xBook(i); } catch (err) { jToast(err.message); } }); };
  M.ideas.run = function () { r0.call(this); xIdeasUi(); if (IDX.db && Date.now() - IDX.packAt > 3600e3) { try { xSavePack(xPack()); } catch (e) { /* skip */ } } }; }
async function xInit() { if (!window.claude || typeof window.claude.use !== 'function') { IDX.sample = null; xIdeasUi(); return; }
  window.claude.use('sample').then(s => { IDX.sample = typeof s === 'function' ? s : null; xIdeasUi(); }, () => { IDX.sample = null; xIdeasUi(); });
  let db = null; try { db = await window.claude.use('db'); } catch (e) { db = null; } if (!db) return; IDX.db = db;
  try { db.doc('ideas/latest').onSnapshot(s => { const o = s && s.exists !== false && typeof s.data === 'function' ? s.data() : null; IDX.night = o ? xClean(o) : null; if (IDX.night) { IDX.night.at = o.at; IDX.night.tier = 'nightly'; } dirty.add('ideas'); if (ACTIVE === 'ideas') xIdeasUi(); }, () => {}); } catch (e) { /* no db */ } }
setTimeout(xInit, 1800);

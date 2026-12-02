/* Rates Desk engine: market intelligence feed — the nightly digest (economic calendar with consensus and actuals, central-bank communication,
   news, public bank commentary, government bond auctions, published fixings), its history, and the analysis run on it: surprises against
   consensus, how far rates moved on release days, economists' expectations against what the curve prices, and the book's exposure. */
(function (root) {
'use strict';
const RD = root.RD, E = root.RL, { parseDate, iso } = E;
const FEED_V = 1, IMP = ['high', 'medium', 'low'], TOPICS = ['data', 'central bank', 'fiscal', 'supply', 'geopolitics', 'credit', 'markets', 'other'];
const str = (x, n = 400) => typeof x === 'string' ? x.slice(0, n) : x === null || x === undefined ? '' : String(x).slice(0, n);
const url = x => typeof x === 'string' && /^https:\/\//.test(x) ? x.slice(0, 600) : '';
const dateOk = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && isFinite(parseDate(x));
/* '3.1%' → 3.1, '175K' → 175, '-0.2' → -0.2, '1.2M' → 1.2; units stay with the event */
function numOf(x) { if (typeof x === 'number') return isFinite(x) ? x : NaN; if (typeof x !== 'string') return NaN; const m = /^\s*([-+−]?\d+(?:[.,]\d+)?)\s*([%KMBT]|bp)?\s*$/i.exec(x.replace(/,(?=\d{3}\b)/g, ''));
  return m ? parseFloat(m[1].replace('−', '-').replace(',', '.')) : NaN; }
const toneOf = x => { const v = Math.round(+x); return isFinite(v) ? Math.max(-2, Math.min(2, v)) : null; };
/* keep only well-formed items, coerce types, cap list lengths so one bad run cannot break the page */
function feedNormalize(raw) {
  if (!raw || typeof raw !== 'object') return null; const arr = (k, n) => Array.isArray(raw[k]) ? raw[k].slice(0, n) : [];
  const cal = arr('calendar', 400).filter(c => c && dateOk(c.date) && c.event).map((c, i) => ({ id: str(c.id || `${c.country || c.ccy}-${c.event}-${c.date}-${i}`, 120), date: c.date, timeIST: /^\d{1,2}:\d{2}$/.test(c.timeIST || '') ? c.timeIST : '',
    ccy: str(c.ccy, 3).toUpperCase(), country: str(c.country, 20), event: str(c.event, 120), period: str(c.period, 20), importance: IMP.includes(c.importance) ? c.importance : 'medium', unit: str(c.unit, 12),
    previous: c.previous ?? null, consensus: c.consensus ?? null, consensusSource: str(c.consensusSource, 160), actual: c.actual ?? null, status: c.actual !== null && c.actual !== undefined && c.actual !== '' ? 'released' : 'scheduled', source: url(c.source) }));
  const cb = arr('cb', 80).filter(x => x && dateOk(x.date)).map((x, i) => ({ id: str(x.id || `cb-${x.bank}-${x.date}-${i}`, 120), bank: str(x.bank, 40), ccy: str(x.ccy, 3).toUpperCase(), date: x.date, kind: str(x.kind, 30), who: str(x.who, 80), summary: str(x.summary, 400), tone: toneOf(x.tone), toneWhy: str(x.toneWhy, 240), source: url(x.source) }));
  const meetings = arr('meetings', 60).filter(x => x && dateOk(x.date)).map(x => ({ bank: str(x.bank, 40), ccy: str(x.ccy, 3).toUpperCase(), date: x.date, expected: str(x.expected, 80), expectedBp: isFinite(+x.expectedBp) && x.expectedBp !== null && x.expectedBp !== '' ? +x.expectedBp : null, basis: str(x.basis, 200), source: url(x.source),
    marketBp: isFinite(+x.marketBp) && x.marketBp !== null && x.marketBp !== '' ? +x.marketBp : null, marketBasis: str(x.marketBasis, 200) }));
  const news = arr('news', 120).filter(x => x && x.summary).map((x, i) => ({ id: str(x.id || `n-${i}`, 120), time: str(x.time, 30), date: dateOk(x.date) ? x.date : str(x.time, 10), ccy: str(x.ccy, 3).toUpperCase(), topic: TOPICS.includes(x.topic) ? x.topic : 'other', summary: str(x.summary, 400), publisher: str(x.publisher, 60), source: url(x.source), tone: toneOf(x.tone), relevance: Math.max(1, Math.min(3, Math.round(+x.relevance) || 1)) }));
  const commentary = arr('commentary', 60).filter(x => x && x.summary).map((x, i) => ({ id: str(x.id || `c-${i}`, 120), firm: str(x.firm, 60), title: str(x.title, 160), date: dateOk(x.date) ? x.date : '', kind: str(x.kind, 30), summary: str(x.summary, 500),
    view: x.view && typeof x.view === 'object' ? { ccy: str(x.view.ccy, 3).toUpperCase(), instrument: str(x.view.instrument, 60), direction: str(x.view.direction, 60), horizon: str(x.view.horizon, 30) } : null, source: url(x.source) }));
  const auctions = arr('auctions', 200).filter(x => x && dateOk(x.date)).map((x, i) => ({ id: str(x.id || `a-${x.country}-${x.date}-${i}`, 120), country: str(x.country, 20), ccy: str(x.ccy, 3).toUpperCase(), issuer: str(x.issuer, 60), date: x.date, security: str(x.security, 120), tenorY: isFinite(+x.tenorY) ? +x.tenorY : null,
    sizeBn: isFinite(+x.sizeBn) && x.sizeBn !== null ? +x.sizeBn : null, status: x.status === 'results' ? 'results' : 'scheduled', highYield: isFinite(+x.highYield) && x.highYield !== null ? +x.highYield : null, bidToCover: isFinite(+x.bidToCover) && x.bidToCover !== null ? +x.bidToCover : null,
    tailBp: isFinite(+x.tailBp) && x.tailBp !== null ? +x.tailBp : null, notes: str(x.notes, 300), source: url(x.source) }));
  const fixings = arr('fixings', 80).filter(x => x && dateOk(x.date) && isFinite(+x.rate)).map(x => ({ ccy: str(x.ccy, 3).toUpperCase(), index: str(x.index, 30), date: x.date, rate: +x.rate, source: url(x.source) }));
  return { v: FEED_V, generatedAt: str(raw.generatedAt, 40), asOf: dateOk(raw.asOf) ? raw.asOf : (cal[0] || {}).date || '', window: raw.window && typeof raw.window === 'object' ? { from: str(raw.window.from, 10), to: str(raw.window.to, 10) } : null,
    calendar: cal, cb, meetings, news, commentary, auctions, fixings, notes: arr('notes', 20).map(x => str(x, 300)), producer: str(raw.producer, 80) }; }
/* the latest digest plus the user's own additions; manual entries replace digest entries with the same id */
function feedMerge(latest, manual) { const f = latest ? JSON.parse(JSON.stringify(latest)) : feedNormalize({ calendar: [] });
  (manual || []).forEach(m => { const i = f.calendar.findIndex(c => c.id === m.id); const n = feedNormalize({ calendar: [m] }).calendar[0]; if (!n) return; n.manual = true; if (i >= 0) f.calendar[i] = { ...f.calendar[i], ...n }; else f.calendar.push(n); });
  f.calendar.sort((a, b) => a.date.localeCompare(b.date) || (a.timeIST || '').localeCompare(b.timeIST || '')); return f; }
const evKey = c => `${(c.country || c.ccy || '').toUpperCase()}|${String(c.event).toLowerCase().replace(/\s+/g, ' ').trim()}`;
/* released values with a consensus, across every archived day, one per event and date */
function surpriseHistory(days, extra) { const seen = new Map();
  [...(days || []), ...(extra ? [extra] : [])].forEach(d => (d && d.calendar || []).forEach(c => { const a = numOf(c.actual), k = numOf(c.consensus); if (!isFinite(a) || !isFinite(k)) return; seen.set(evKey(c) + '|' + c.date, { key: evKey(c), date: c.date, actual: a, consensus: k, s: a - k }); }));
  const by = {}; [...seen.values()].forEach(x => { (by[x.key] = by[x.key] || []).push(x); }); Object.values(by).forEach(a => a.sort((p, q) => p.date.localeCompare(q.date))); return by; }
function surpriseOf(c, hist) { const a = numOf(c.actual), k = numOf(c.consensus); if (!isFinite(a) || !isFinite(k)) return null; const h = (hist[evKey(c)] || []).filter(x => x.date < c.date), s = a - k;
  const sd = h.length >= 5 ? Math.sqrt(h.reduce((t, x) => t + x.s * x.s, 0) / h.length) : NaN; return { s, z: sd > 0 ? s / sd : NaN, n: h.length }; }
/* economists' call for each meeting against the step the curve prices for that decision date (policy-path fit on the OIS curve) */
function meetingGaps(ev, meetings) { const out = [], fits = {};
  for (const m of meetings || []) { const mkt = ev.mkts[m.ccy], mk = ev.mk[m.ccy]; if (!mkt || !RD.MEETINGS[m.ccy]) { out.push({ ...m, priced: null }); continue; }
    try { const pf = fits[m.ccy] = fits[m.ccy] || RD.policyFit(mkt, mk); const d = parseDate(m.date), node = pf.path.find(p => p.dec && Math.abs(p.dec - d) <= 1);
      out.push({ ...m, priced: node ? node.chg : null, cb: pf.cb, gap: node && m.expectedBp !== null ? node.chg - m.expectedBp : null }); } catch (e) { out.push({ ...m, priced: null, err: e.message }); } }
  return out; }
/* value change of the live book for +1 bp on every curve, by currency (trade currency units) */
function bookPV01(book, markets, val, fixings) { const live = book.filter(t => t.status !== 'terminated'), b0 = RD.value(live, RD.env(markets, val, { fixings })), b1 = RD.value(live, RD.env(markets, val, { fixings, shift: () => 1 })), out = {};
  b1.rows.forEach(r => { const t = live.find(x => x.id === r.id), r0 = b0.byId[r.id]; if (t && isFinite(r.pv) && r0 && isFinite(r0.pv)) out[t.ccy] = (out[t.ccy] || 0) + r.pv - r0.pv; }); return out; }
/* daily changes (bp) of history columns on event dates against all days: typical move, the book's typical P&L follows from PV01 */
function eventDayMoves(hist, dates, cols) { if (!hist || !hist.dates) return null; const idx = new Map(hist.dates.map((d, i) => [iso(d), i])), out = {};
  (cols || hist.cols).forEach(col => { const j = hist.cols.indexOf(col); if (j < 0) return; const ch = []; for (let i = 1; i < hist.dates.length; i++) { const a = hist.X[i][j], b = hist.X[i - 1][j]; if (isFinite(a) && isFinite(b)) ch.push([iso(hist.dates[i]), (a - b) * 100]); }
    if (ch.length < 20) return; const all = ch.map(x => Math.abs(x[1])), on = dates.map(d => ch.find(x => x[0] === d)).filter(Boolean).map(x => Math.abs(x[1]));
    out[col] = { all: all.reduce((s, x) => s + x, 0) / all.length, on: on.length ? on.reduce((s, x) => s + x, 0) / on.length : NaN, n: on.length }; }); return out; }
/* tone index of central-bank communication: average tone, recent days weighted more */
function toneIndex(days, bank, asOf, look = 30) { const t0 = parseDate(asOf); let s = 0, w = 0, n = 0, seen = new Set();
  (days || []).forEach(d => (d && d.cb || []).forEach(x => { if (x.bank !== bank || x.tone === null || seen.has(x.id)) return; seen.add(x.id); const age = (t0 - parseDate(x.date)); if (!(age >= 0 && age <= look)) return; const wt = Math.exp(-age / 10); s += wt * x.tone; w += wt; n++; }));
  return n ? { tone: s / w, n } : null; }
/* auction history per issuer and tenor bucket (cover ratios over time) */
function auctionHistory(days, extra) { const seen = new Map(); [...(days || []), ...(extra ? [extra] : [])].forEach(d => (d && d.auctions || []).forEach(a => { if (a.status !== 'results') return; seen.set(a.id || `${a.country}${a.date}${a.security}`, a); }));
  const by = {}; [...seen.values()].forEach(a => { const k = `${a.country} ${a.tenorY ? (a.tenorY < 1 ? 'bills' : a.tenorY <= 3 ? '≤3Y' : a.tenorY <= 7 ? '4–7Y' : a.tenorY <= 12 ? '8–12Y' : '>12Y') : 'other'}`; (by[k] = by[k] || []).push(a); });
  Object.values(by).forEach(a => a.sort((p, q) => p.date.localeCompare(q.date))); return by; }

Object.assign(RD, { FEED_V, feedNormalize, feedMerge, numOf, evKey, surpriseHistory, surpriseOf, meetingGaps, bookPV01, eventDayMoves, toneIndex, auctionHistory });
})(typeof window !== 'undefined' ? window : globalThis);

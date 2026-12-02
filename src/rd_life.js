/* Rates Desk engine: trade lifecycle in the style of a bank booking system (book, amend, partial unwind, terminate, novate, each a
   versioned event with an audit trail), book-wide projected cash flows, fixings due, and payoff profiles. */
(function (root) {
'use strict';
const RD = root.RD, E = root.RL, { iso } = E;
const EVENTS = { book: 'Booked', amend: 'Amended', unwind: 'Partial unwind', terminate: 'Terminated', novate: 'Novated' };
/* fields a user may amend, by product, and how to show them */
const AMENDABLE = { K: 'Fixed rate / strike (%)', notional: 'Notional', tenor: 'Tenor', spreadBp: 'Float spread (bp)', cpty: 'Counterparty', expiry: 'Expiry', start: 'Start', end: 'End', volBp: 'Vol override (bp)', face: 'Face amount', qty: 'Contracts', px: 'Trade price', zBp: 'Spread to curve (bp)' };
const stamp = () => new Date().toISOString();
const nextVer = tr => (tr.events || []).reduce((m, e) => Math.max(m, e.v || 0), 0) + 1;
/* every change is a new event on the trade; the trade object always holds the current terms */
function addEvent(tr, ev) { tr.events = tr.events || []; const e = { v: nextVer(tr), at: stamp(), ...ev }; tr.events.push(e); return e; }
function ensureBooked(tr, val) { if (!tr.events || !tr.events.length) addEvent(tr, { type: 'book', eff: tr.tradeDate || val, note: 'booked' }); return tr; }
function amend(tr, changes, eff, note) {
  if (tr.status === 'terminated') throw new Error(`${tr.id} is terminated`);
  const diff = {}; for (const k in changes) { if (!(k in AMENDABLE)) throw new Error(`${k} cannot be amended here`); const ov = tr[k], nv = changes[k]; if (String(ov) !== String(nv)) { diff[k] = [ov === undefined ? null : ov, nv]; tr[k] = nv; } }
  if (!Object.keys(diff).length) throw new Error('nothing changed');
  return addEvent(tr, { type: 'amend', eff, changes: diff, note }); }
/* partial unwind: the notional falls by `amount`; `cash` is what we receive (+) or pay (−) for the unwound part */
function unwind(tr, amount, cash, eff, note) {
  if (tr.status === 'terminated') throw new Error(`${tr.id} is terminated`);
  const key = tr.type === 'bond' ? 'face' : tr.type === 'fut' ? 'qty' : 'notional', cur = +tr[key];
  if (!(Math.abs(amount) > 0) || Math.abs(amount) >= Math.abs(cur)) throw new Error(`unwind between 0 and ${Math.abs(cur).toLocaleString('en-US')}; use Terminate for the whole trade`);
  const nv = cur - Math.sign(cur) * Math.abs(amount); tr[key] = nv; if (tr.type === 'bond') tr.notional = nv;
  return addEvent(tr, { type: 'unwind', eff, changes: { [key]: [cur, nv] }, cash: +cash || 0, note }); }
function terminate(tr, cash, eff, note) {
  if (tr.status === 'terminated') throw new Error(`${tr.id} is already terminated`);
  tr.status = 'terminated'; tr.termDate = eff; return addEvent(tr, { type: 'terminate', eff, cash: +cash || 0, note }); }
function novate(tr, cpty, eff, note) {
  if (tr.status === 'terminated') throw new Error(`${tr.id} is terminated`);
  const ov = tr.cpty || ''; if (ov === cpty) throw new Error('same counterparty'); tr.cpty = cpty;
  return addEvent(tr, { type: 'novate', eff, changes: { cpty: [ov, cpty] }, note }); }
/* cash from lifecycle events with effective dates in (from, to] */
function lifecycleCash(book, from, to) { const by = {}; let tot = 0;
  book.forEach(t => (t.events || []).forEach(e => { const d = E.parseDate(e.eff); if (e.cash && d > from && d <= to) { by[t.id] = (by[t.id] || 0) + e.cash; tot += e.cash; } })); return { by, tot }; }
/* the trade as it stood on `date`: later changes undone, later terminations reversed; null if booked after `date` */
function termsAsOf(tr, date) { const bookedOn = E.parseDate((tr.events && tr.events[0] && tr.events[0].type === 'book' && tr.events[0].eff) || tr.tradeDate || '1900-01-01');
  if (bookedOn > date) return null; const t = JSON.parse(JSON.stringify(tr));
  [...(t.events || [])].reverse().forEach(e => { if (E.parseDate(e.eff) <= date) return; if (e.type === 'terminate') { delete t.status; delete t.termDate; }
    for (const k in e.changes || {}) { const old = e.changes[k][0]; if (old === null) delete t[k]; else t[k] = old; if (k === 'face' && t.type === 'bond') t.notional = t.face; } });
  return t; }
/* P&L from new deals and lifecycle events between two dates, at end-of-period prices: (value now + event cash) − value of the trade as it
   stood at the start, all on the end market. Market moves on positions held at the start belong to the explain. */
function lifecyclePnl(book, evB, from, to) { const by = {}; let n = 0;
  book.forEach(t => { const evs = (t.events || []).filter(e => { const d = E.parseDate(e.eff); return d > from && d <= to; }), a = termsAsOf(t, from);
    if (!evs.length && a) return; const pv = x => { if (!x) return 0; try { return RD.price(x, evB).pv; } catch (e) { return NaN; } };
    const cash = evs.reduce((s, e) => s + (e.cash || 0), 0), v = pv(t) + cash - pv(a); by[t.id] = { ccy: t.ccy, pnl: v, cash, kinds: evs.map(e => e.type), isNew: !a }; n++; });
  return { by, n }; }
function statusOf(tr, r) { if (tr.status === 'terminated') return 'Terminated'; if (!r) return 'Live';
  if (r.matured) return 'Matured'; if (r.expired) return tr.type === 'fra' ? 'Settled' : 'Expired'; return 'Live'; }

/* ---------- projected cash flows across the book ----------
   kind: 'fixed' (contractual), 'set' (floating, fixing known), 'projected' (floating, from forwards), 'expected' (option or CMS payoff,
   model expectation), 'principal'. Amounts are in the trade currency, signed from the book's side. */
function projectFlows(book, ev, opt = {}) {
  const val = ev.val, out = [], skipped = [];
  for (const tr of book) {
    if (tr.status === 'terminated') continue;
    let r; try { r = RD.price(tr, ev, { detail: true }); } catch (e) { skipped.push({ id: tr.id, why: e.message }); continue; }
    const mkt = ev.mkts[tr.ccy], df = d => mkt.disc.dfD(d), push = (pay, amt, kind, what, extra = {}) => { if (pay > val && isFinite(amt) && Math.abs(amt) > 1e-9) out.push({ id: tr.id, ccy: tr.ccy, pay, amt, kind, what, ...extra }); };
    switch (tr.type) {
      case 'swap': (r.legs || []).forEach(x => push(x.pay, x.amt, x.leg === 'Fixed' ? 'fixed' : x.known ? 'set' : 'projected', `${x.leg} ${iso(x.s)}→${iso(x.e)}`, { rate: x.rate, fix: x.leg === 'Float' && !x.known })); break;
      case 'fra': (r.legs || []).forEach(x => push(x.pay, x.amt, x.known ? 'set' : 'projected', `FRA settlement ${iso(x.s)}→${iso(x.e)}`, { rate: x.rate })); break;
      case 'bond': (r.cfs || []).forEach((x, i, a) => { const f = (tr.face || 0); push(x.pay, f * (x.amt - (i === a.length - 1 ? 1 : 0)), 'fixed', 'Coupon'); if (i === a.length - 1) push(x.pay, f, 'principal', 'Principal'); }); break;
      case 'cap': (r.rows || []).forEach(x => push(x.pay, x.pv / df(x.pay), 'expected', `Caplet ${iso(x.s)}→${iso(x.e)}`)); break;
      case 'cms': (r.rows || []).forEach(x => push(x.e, x.pv / df(x.e), 'expected', `CMS ${iso(x.s)}→${iso(x.e)}`)); break;
      default: skipped.push({ id: tr.id, why: tr.type === 'fut' ? 'exchange-traded: daily variation margin, no scheduled flows' : 'option: payment depends on exercise (see payoff)' });
    }
  }
  out.sort((a, b) => a.pay - b.pay); return { flows: out, skipped }; }
/* buckets: next `months` calendar months, then one bucket per year */
function ladder(flows, val, months = 12) { const v = E.toYMD(val), buckets = new Map();
  const keyOf = d => { const t = E.toYMD(d), m = (t.y - v.y) * 12 + (t.m - v.m); return m < months ? `${t.y}-${String(t.m).padStart(2, '0')}` : String(t.y); };
  flows.forEach(f => { const k = keyOf(f.pay); if (!buckets.has(k)) buckets.set(k, {}); const b = buckets.get(k); b[f.ccy] = b[f.ccy] || { known: 0, projected: 0 };
    if (f.kind === 'projected' || f.kind === 'expected') b[f.ccy].projected += f.amt; else b[f.ccy].known += f.amt; });
  return [...buckets.entries()].map(([k, b]) => ({ k, b })); }
/* fixings still to be set on floating legs and FRAs, soonest first */
function fixingsDue(book, ev, horizonDays = 120) { const val = ev.val, out = [];
  for (const tr of book) { if (tr.status === 'terminated' || !['swap', 'fra'].includes(tr.type)) continue;
    const mk = ev.mk[tr.ccy]; let r; try { r = RD.resolve(tr, mk); } catch (e) { continue; }
    if (tr.type === 'fra') { try { const f = RD.fraDates(tr, mk); if (f.fix >= val && f.fix - val <= horizonDays) out.push({ id: tr.id, ccy: tr.ccy, index: f.ti.name, date: f.fix, what: `FRA ${f.a}×${f.b}` }); } catch (e) { /* bad trade */ } continue; }
    const uEnd = tr.endDate ? E.parseDate(tr.endDate) : RD.addTU(r.start, RD.tenor(tr.tenor)), def = RD.swapDef(mk, r.start, uEnd, r.idx, tr.conv);
    def.flt.forEach(p => { if (def.kind === 'term') { if (p.fix >= val && p.fix - val <= horizonDays) out.push({ id: tr.id, ccy: tr.ccy, index: RD.termIdx(mk, def.index).name + (p.stub && def.conv.stub === 'interp' ? ' (interpolated)' : ''), date: p.fix, what: `period ${iso(p.s)}→${iso(p.e)}` }); }
      else if (p.e > val && p.s - val <= horizonDays && p.s <= val + horizonDays) out.push({ id: tr.id, ccy: tr.ccy, index: mk.ois.index + ' daily', date: Math.max(p.s, val), what: `compounding ${iso(p.s)}→${iso(p.e)}` }); }); }
  return out.sort((a, b) => a.date - b.date); }

/* ---------- payoff profiles ----------
   today: full revaluation of each trade under parallel shifts of every curve in its currency (all quotes moved by the same bp).
   expiry: for options, FRAs and swaps, the value at the end against the rate that sets it, holding today's annuity. */
function* payoffGen(book, markets, val, opt = {}) {
  const shifts = opt.shifts || [-200, -150, -100, -75, -50, -25, 0, 25, 50, 75, 100, 150, 200], ids = new Set(book.map(t => t.id)), ccys = [...new Set(book.map(t => t.ccy))].filter(c => markets[c]);
  const rows = {}; book.forEach(t => { rows[t.id] = []; }); let done = 0; const total = shifts.length;
  for (const s of shifts) { const ev = RD.env(markets, val, { fixings: opt.fixings, shift: s ? () => s : null });
    book.forEach(t => { if (!ids.has(t.id) || !ccys.includes(t.ccy)) return; let pv; try { pv = RD.price(t, ev).pv; } catch (e) { pv = NaN; } rows[t.id].push([s, pv]); });
    done++; yield { done, total, stage: `shift ${s > 0 ? '+' : ''}${s} bp` }; }
  return { shifts, rows }; }
function expiryPayoff(tr, r, shifts) { // [[shift, value at expiry or end, per today's money]], or null when not meaningful
  const N = +tr.notional || 0;
  if (tr.type === 'swaption' && r && isFinite(r.F)) { const cp = tr.payer ? 1 : -1, sg = tr.long === false ? -1 : 1; return shifts.map(s => { const S = r.F + s / 1e4; return [s, sg * N * r.annuity * Math.max(cp * (S - r.K), 0)]; }); }
  if (tr.type === 'fra' && r && isFinite(r.R)) { const sg = tr.payFixed ? 1 : -1; return shifts.map(s => { const R = r.R + s / 1e4; return [s, sg * N * (tr.settle === 'yield' ? 1 / (1 + r.K * (r.E - r.S) / 365) - 1 / (1 + R * (r.E - r.S) / 365) : (R - r.K) * r.tau / (1 + R * r.tau))]; }); }
  if (tr.type === 'cap' && r && r.rows && r.rows.length) { const cp = tr.isCap ? 1 : -1, sg = tr.long === false ? -1 : 1, K = tr.K / 100; return shifts.map(s => [s, r.rows.reduce((a, x) => a + sg * N * Math.max(cp * (x.F + s / 1e4 - K), 0) * x.a, 0)]); }
  return null; }

Object.assign(RD, { EVENTS, AMENDABLE, addEvent, ensureBooked, amend, unwind, terminate, novate, lifecycleCash, termsAsOf, lifecyclePnl, statusOf, projectFlows, ladder, fixingsDue, payoffGen, expiryPayoff });
})(typeof window !== 'undefined' ? window : globalThis);

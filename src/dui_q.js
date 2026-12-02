/* ---------- fund performance: the desk run as a fund, from the locked closes ----------
   NAV starts at the capital and moves by each close's P&L on fund-accounting rules. Positions held at both closes are marked to market.
   A new trade enters at what was paid for it (its value at booking, at mid) and is charged its cost, so buying an option is not a profit;
   trades booked before booking values were kept enter at their first close mark. Coupons, settlements and unwind cash are credited when
   paid, and financing is charged for the days between closes. Returns are time-weighted: each close's P&L over the NAV before it. */
D.fund = Object.assign({ capital: 100e6, by: 'strat' }, D.fund || {});
const fqAvg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
const fqSd = a => { if (a.length < 2) return NaN; const m = fqAvg(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const fqPct = (x, d = 2) => isFinite(x) ? `${x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(d)}%` : '—';
const fqIn = (date, ts, p, c) => (date > p.d || (date === p.d && !!p.at && (ts || '') > p.at)) && (date < c.d || (date === c.d && (!c.at || !ts || ts <= c.at)));
function fqRf(d) { const f = OFFI.M && OFFI.M.fix && OFFI.M.fix.SOFR; if (f && f.h && f.h.length) { let r = null; for (const [x, v] of f.h) if (x <= d) r = v; if (r !== null) return r / 100; }
  const q = ((D.markets.USD || { curves: [] }).curves.find(x => x.role === 'ois') || { quotes: [] }).quotes[0]; return q ? q.rate / 100 : 0.04; }
/* contractual cash paid in (pd, cd] on the trades held at pd, in USD by trade: coupons, bond principal, settled FRAs and option payoffs */
function fqFlows(pd, cd, held) { const by = {}; if (!pd) return by; const p = E.parseDate(pd), c = E.parseDate(cd);
  try { const bk = D.book.map(t => R.termsAsOf(t, p)).filter(t => t && held[t.id] !== undefined && t.status !== 'terminated');
    if (!bk.length) return by; const fl = R.projectFlows(bk, R.env(D.markets, p, { fixings: D.fixings })).flows;
    fl.forEach(f => { if (f.pay > p && f.pay <= c) by[f.id] = (by[f.id] || 0) + f.amt / usdOfC(f.ccy); }); } catch (e) { /* no flows */ }
  return by; }
function fqLivePv() { const v = R.value(D.book, denv()), pvBy = {}; liveBook().forEach(t => { const r = v.byId[t.id]; if (r && isFinite(r.pvUSD)) pvBy[t.id] = r.pvUSD; }); return pvBy; }
function fqSeries() {
  const ds = Object.keys(D.eod || {}).sort(), cap = +D.fund.capital || 0, tr = Object.fromEntries(D.book.map(t => [t.id, t])), log = D.costLog || [], byT = {}, rows = [];
  let nav = cap, save = false;
  const add = (id, k, v) => { if (!isFinite(v) || !v) return; const o = byT[id] = byT[id] || { mtm: 0, cost: 0, fin: 0, cash: 0 }; o[k] += v; };
  const step = (P, a, Cc, b, cf, finBy, finTot) => { const row = { d: Cc.d, mtm: 0, newT: 0, cost: 0, fin: 0, cash: 0, live: !Cc.at, days: Math.max(1, E.parseDate(Cc.d) - E.parseDate(P.d)) };
    Object.keys(b).forEach(id => { if (a[id] !== undefined) { const v = b[id] - a[id]; row.mtm += v; add(id, 'mtm', v); return; }
      const t = tr[id], bp = t && t.bookPv && isFinite(t.bookPv.usd) && fqIn(t.bookPv.date, t.bookPv.ts, P, Cc) ? t.bookPv.usd : b[id], v = b[id] - bp; row.newT += v; add(id, 'mtm', v); });
    Object.keys(a).forEach(id => { if (b[id] === undefined) { row.mtm -= a[id]; add(id, 'mtm', -a[id]); } });
    log.forEach(x => { if (isFinite(x.usd) && fqIn(x.date, x.ts, P, Cc)) { row.cost += x.usd; add(x.id, 'cost', x.usd); } });
    const lc = R.lifecycleCash(D.book, E.parseDate(P.d), E.parseDate(Cc.d)); Object.entries(lc.by).forEach(([id, c]) => { const u = c / usdOfC((tr[id] || {}).ccy || 'USD'); row.cash += u; add(id, 'cash', u); });
    Object.entries(cf || {}).forEach(([id, u]) => { row.cash += u; add(id, 'cash', u); });
    if (finBy) Object.entries(finBy).forEach(([id, u]) => { row.fin += u; add(id === 'SIMM' ? '(margin)' : id, 'fin', u); }); else if (isFinite(finTot)) { row.fin += finTot; add('(financing)', 'fin', finTot); }
    row.pnl = row.mtm + row.newT + row.cost + row.fin + row.cash; return row; };
  ds.forEach((d, i) => { const r = D.eod[d]; let row;
    if (!i) row = { d, mtm: 0, newT: 0, cost: 0, fin: 0, cash: 0, pnl: 0, days: 0, first: true };
    else { const pd = ds[i - 1], p = D.eod[pd]; if (!r.cf) { r.cf = fqFlows(pd, d, p.pvBy || {}); save = true; }
      row = step({ d: pd, at: p.lockedAt }, p.pvBy || {}, { d, at: r.lockedAt || '9' }, r.pvBy || {}, r.cf, r.finBy, r.fin); }
    row.nav0 = nav; nav += row.pnl; row.nav = nav; row.ret = row.nav0 ? row.pnl / row.nav0 : 0; rows.push(row); });
  const L = ds[ds.length - 1];
  if (L && D.val > L) { try { const p = D.eod[L], a = p.pvBy || {}, b = fqLivePv(), fp = finPerDay(), days = Math.max(1, E.parseDate(D.val) - E.parseDate(L));
      const row = step({ d: L, at: p.lockedAt }, a, { d: D.val, at: null }, b, fqFlows(L, D.val, a), Object.fromEntries(fp.rows.map(x => [x.id, x.usd * days])), null);
      row.nav0 = nav; row.nav = nav + row.pnl; row.ret = nav ? row.pnl / nav : 0; rows.push(row); } catch (e) { /* the book cannot be valued now */ } }
  if (save) dsave();
  return { rows, byT, cap, tr }; }
function fqStats(S) { const rows = S.rows; if (!rows.length) return null; const rr = rows.filter(x => !x.first), n = rr.length, last = rows[rows.length - 1];
  const days = E.parseDate(last.d) - E.parseDate(rows[0].d), cum = S.cap ? last.nav / S.cap - 1 : NaN, ppy = days > 0 ? n * 365 / days : 252;
  const rets = rr.map(x => x.ret), ex = rr.map(x => x.ret - fqRf(x.d) * x.days / 360), sd = fqSd(rets), sde = fqSd(ex);
  let peak = S.cap, mdd = 0, ddAt = null; const dd = rows.map(x => { peak = Math.max(peak, x.nav); const v = peak ? x.nav / peak - 1 : 0; if (v < mdd) { mdd = v; ddAt = x.d; } return v; });
  const pick = f => rr.reduce((m, x) => !m || f(x, m) ? x : m, null);
  return { n, days, cum, ann: days >= 1 && cum > -1 ? Math.pow(1 + cum, 365 / days) - 1 : NaN, vol: sd * Math.sqrt(ppy), sharpe: sde > 0 ? fqAvg(ex) / sde * Math.sqrt(ppy) : NaN,
    mdd, ddAt, dd, hit: n ? rr.filter(x => x.pnl > 0).length / n : NaN, best: pick((x, m) => x.pnl > m.pnl), worst: pick((x, m) => x.pnl < m.pnl), total: last.nav - S.cap, ppy }; }
function fqGroup(id, t, by) { if (id[0] === '(') return { '(financing)': 'Financing (closes before per-trade records)', '(margin)': 'Margin funding (SIMM)' }[id] || id;
  if (!t) return by === 'trade' ? id : 'Trades no longer on file';
  if (by === 'ccy') return t.ccy; if (by === 'type') return R.TYPES[t.type] || t.type; if (by === 'trade') return `${t.id} ${t.label || ''}`.trim();
  return t.idea || t.strategy || (String(t.label || '').includes(':') ? String(t.label).split(':')[0].trim() : 'Untagged'); }
M.perf = {
  title: 'Fund performance',
  html: () => `<div class="head2"><div><h2>Fund performance</h2><p class="lede">The desk run as a fund. NAV starts at the capital below and moves with every locked close: positions marked to market, coupons and unwind cash credited, costs and financing charged. A new trade enters at what was paid for it, so buying an option or a bond is not a profit.</p></div><div class="kpis" id="pf-kpi"></div></div>
  <div class="grid"><div><h3>NAV</h3><div class="fig sm" id="pf-nav"></div><h3>Drawdown from the peak</h3><div class="fig sm" id="pf-dd"></div></div>
  <div><h3>Fund</h3><div class="form">${fNum('pf-cap', 'Capital at inception', D.fund.capital, { u: 'USD' })}${fSel('pf-by', 'Attribute by', [['strat', 'Strategy or idea'], ['ccy', 'Currency'], ['type', 'Product'], ['trade', 'Trade']], D.fund.by)}</div>
  <div class="row"><button type="button" class="b" id="pf-save">Save capital</button><button type="button" class="b g" id="pf-csv">Download NAV (CSV)</button></div><p class="note" id="pf-msg" role="status"></p>
  <h3>Monthly returns</h3><div class="scroll"><table class="stack" id="pf-m"></table></div></div></div>
  <h3>Attribution</h3><div class="scroll"><table class="stack" id="pf-a"></table></div>
  <h3>Close by close</h3><div class="scroll"><table class="stack" id="pf-t"></table></div><p class="note" id="pf-n"></p>`,
  init() {
    $('pf-save').addEventListener('click', () => { const c = V('pf-cap'); if (!(c > 0)) { $('pf-msg').textContent = 'Capital must be a positive amount in USD.'; return; }
      const old = D.fund.capital; D.fund.capital = c; dsave(); audit('fund capital', 'fund', `${short(old, 'USD')} → ${short(c, 'USD')}`); $('pf-msg').textContent = 'Saved. Returns are recomputed on the new capital.'; this.run(); });
    $('pf-by').addEventListener('change', () => { D.fund.by = V('pf-by'); dsave(); this.run(); });
    $('pf-csv').addEventListener('click', () => { const S = fqSeries(); if (!S.rows.length) { $('pf-msg').textContent = 'Nothing to download until a close is locked.'; return; }
      const head = 'date,provisional,market_moves_usd,new_trades_usd,costs_usd,financing_usd,cash_usd,pnl_usd,return,nav_usd';
      jSave(`fund_nav_${D.val}.csv`, [head, ...S.rows.map(r => [r.d, r.live ? 'yes' : 'no', r.mtm, r.newT, r.cost, r.fin, r.cash, r.pnl, r.ret, r.nav].map(x => typeof x === 'number' ? x.toFixed(x === r.ret ? 8 : 2) : x).join(','))].join('\n') + '\n', 'text/csv'); });
  },
  run() { const S = fqSeries(), st = fqStats(S), rows = S.rows, fmt = x => short(x, 'USD'), last = rows[rows.length - 1];
    if (!st) { $('pf-kpi').innerHTML = kpi('NAV', fmt(S.cap), '', 'no close locked yet'); ['pf-nav', 'pf-dd'].forEach(k => { $(k).innerHTML = '<p class="note" style="padding:12px">The NAV starts with the first locked close (Reports: End of day).</p>'; });
      ['pf-t', 'pf-a', 'pf-m'].forEach(k => { $(k).innerHTML = ''; }); $('pf-n').textContent = ''; return; }
    const prov = last.live ? ' (today, not locked)' : '', few = st.n < 20;
    $('pf-kpi').innerHTML = [kpi('NAV', fmt(last.nav), '', esc(last.d) + prov), kpi('Since inception', fqPct(st.cum), st.cum < 0 ? 'm' : 'n', `${fmt(st.total)} on ${fmt(S.cap)}`),
      kpi('Annualised', few ? '—' : fqPct(st.ann, 1), st.ann < 0 ? 'm' : 'n', few ? `needs 20 closes (${st.n} so far)` : `${st.days} days`),
      kpi('Sharpe vs SOFR', few || !isFinite(st.sharpe) ? '—' : st.sharpe.toFixed(2), st.sharpe < 0 ? 'm' : 'n', few || !isFinite(st.vol) ? 'with volatility, from 20 closes' : `volatility ${fqPct(st.vol, 1)} a year`), kpi('Max drawdown', fqPct(st.mdd), st.mdd < -0.02 ? 'm' : 'n', st.ddAt ? 'to ' + esc(st.ddAt) : 'none'),
      kpi('Hit rate', st.n ? fqPct(st.hit, 0) : '—', '', `${st.n} close${st.n === 1 ? '' : 's'} with a result`)].join('');
    const pts = rows.map(r => [E.parseDate(r.d), r.nav]), lk = rows.filter(r => !r.live).map(r => [E.parseDate(r.d), r.nav]);
    if (rows.length > 1) { plot($('pf-nav'), { label: 'NAV, USD', series: [{ pts: lk, c: C.pr, main: true }, ...(last.live ? [{ pts: pts.slice(-2), c: C.pr, dash: true }] : []), { pts, c: C.pr, dots: true, r: 3 }, { pts: [[pts[0][0], S.cap], [pts[pts.length - 1][0], S.cap]], c: C.mut, w: 1, dash: true }], xf: t => E.fmtD(t).slice(0, -5), yf: (rg => y => `$${(y / 1e6).toFixed(rg < 2e5 ? 3 : 2)}m`)(Math.max(...pts.map(p => p[1]), S.cap) - Math.min(...pts.map(p => p[1]), S.cap)), ml: 74, note: last.live ? 'dashed: today, not locked' : '' });
      plot($('pf-dd'), { label: 'Drawdown', series: [{ pts: rows.map((r, i) => [E.parseDate(r.d), st.dd[i]]), c: C.ca, main: true }], xf: t => E.fmtD(t).slice(0, -5), yf: yPct(1), y1: 0, y0: Math.min(-0.005, Math.min(...st.dd) * 1.15), ml: 58 }); }
    else ['pf-nav', 'pf-dd'].forEach(k => { $(k).innerHTML = `<p class="note" style="padding:12px">Inception on ${esc(rows[0].d)} at ${fmt(S.cap)}. The chart starts with the next close, or with a later valuation date.</p>`; });
    const by = D.fund.by || 'strat', G = new Map(); Object.entries(S.byT).forEach(([id, o]) => { const g = fqGroup(id, S.tr[id], by), x = G.get(g) || { ids: new Set(), mtm: 0, cost: 0, fin: 0, cash: 0 }; if (id[0] !== '(') x.ids.add(id); ['mtm', 'cost', 'fin', 'cash'].forEach(k => { x[k] += o[k]; }); G.set(g, x); });
    const tot = [...G.values()].reduce((a, x) => a + x.mtm + x.cost + x.fin + x.cash, 0), cell = v => `<span class="${sgnCls(v)}">${fmt(v)}</span>`;
    table('pf-a', ['Group', 'Trades', 'Market P&L', 'Costs', 'Financing', 'Coupons and cash', 'Total', 'Return contribution', 'Share'], [...G.entries()].map(([g, x]) => ({ g, x, t: x.mtm + x.cost + x.fin + x.cash })).sort((a, b) => b.t - a.t)
      .map(({ g, x, t }) => [esc(g), String(x.ids.size || '—'), cell(x.mtm), cell(x.cost), cell(x.fin), cell(x.cash), `<b>${cell(t)}</b>`, S.cap ? `${(t / S.cap * 1e4).toFixed(1)} bp` : '—', tot ? fqPct(t / tot, 0) : '—']), 'stack');
    const mo = new Map(); rows.filter(r => !r.first).forEach(r => { const k = r.d.slice(0, 7), m = mo.get(k) || { g: 1, p: 0, n: 0, live: false }; m.g *= 1 + r.ret; m.p += r.pnl; m.n++; m.live = m.live || r.live; mo.set(k, m); });
    table('pf-m', ['Month', 'Return', 'P&L', 'Closes'], [...mo.entries()].reverse().map(([k, m]) => [esc(k) + (m.live ? ' *' : ''), `<span class="${sgnCls(m.g - 1)}">${fqPct(m.g - 1)}</span>`, cell(m.p), String(m.n)]), 'stack');
    table('pf-t', ['Close', 'Days', 'Market moves', 'New trades', 'Costs', 'Financing', 'Coupons and cash', 'P&L', 'Return', 'NAV', 'Drawdown'], rows.map((r, i) => ({ r, dd: st.dd[i] })).reverse().map(({ r, dd }) =>
      [esc(r.d) + (r.live ? ' <span class="chip pending">today, not locked</span>' : r.first ? ' <span class="chip confirmed">inception</span>' : ''), r.first ? '—' : String(r.days), ...['mtm', 'newT', 'cost', 'fin', 'cash'].map(k => r.first ? '—' : cell(r[k])), r.first ? '—' : `<b>${cell(r.pnl)}</b>`, r.first ? '—' : fqPct(r.ret, 3), fmt(r.nav), fqPct(dd)]), 'stack');
    $('pf-n').textContent = `Returns are time-weighted: each close's P&L over the NAV before it. ${few ? 'Annualised return, volatility and Sharpe need at least 20 closes, so they are not shown yet. ' : `Annualised from ${st.days} calendar days; volatility scales the closes' returns by ${st.ppy.toFixed(0)} closes a year; Sharpe uses SOFR (the official fixing on each close, else the desk's overnight quote) accrued over each interval. `}New trades enter at their value at booking, so the "new trades" column is the move from booking to the close; trades booked before booking values were kept enter at their first close mark. Coupons and principal are taken from each trade's contractual cash flows; unwind and termination cash from the lifecycle events. Financing is per trade from the close records (closes locked before that was kept show it as one line).${last.live ? ' The last row and any month marked * include today\'s unlocked marks and today\'s financing estimate.' : ''}`; }
};
{ const l0 = M.eod.lock; M.eod.lock = function () { const had = !!(D.eod && D.eod[D.val]); l0.call(this); const rec = D.eod && D.eod[D.val]; if (had || !rec) return;
    try { const days = rec.finDays || 1; rec.finBy = Object.fromEntries(finPerDay().rows.map(r => [r.id, r.usd * days])); } catch (e) { /* no financing rows */ }
    if (rec.prev && D.eod[rec.prev]) rec.cf = fqFlows(rec.prev, rec.date, D.eod[rec.prev].pvBy || {}); dsave(); }; }

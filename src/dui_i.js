/* ---------- Rates Desk UI, part I: bank-style additions (limits, hedging, VaR and ES, fixings, P&L history, daily pack,
   model inventory, payoff charts on every trade, pre-trade what-if, official auction feed) ---------- */
D.limits = Object.assign({ var: 1000000 }, D.limits || {}); D.pnlHist = D.pnlHist || {};
const XT = s => { const m = /^(\d+(?:\.\d+)?)\s*([DWMY])$/i.exec(String(s).trim()); if (m) return +m[1] / { D: 365, W: 52, M: 12, Y: 1 }[m[2].toUpperCase()];
  const f = /^(\d+)\s*[xX×]\s*(\d+)$/.exec(String(s).trim()); return f ? (+f[1] + +f[2]) / 24 : NaN; };
const xInterp = (ts, vs, t) => { if (t <= ts[0]) return vs[0]; for (let i = 1; i < ts.length; i++) if (t <= ts[i]) { const w = (t - ts[i - 1]) / (ts[i] - ts[i - 1]); return vs[i - 1] * (1 - w) + vs[i] * w; } return vs[vs.length - 1]; };
const usdOf = c => (D.markets[c] && D.markets[c].fx) || 1;
const isOpt = ty => { const o = R.OPTION_TYPES; return ty === 'cap' || (o instanceof Set ? o.has(ty) : Array.isArray(o) ? o.includes(ty) : !!(o && o[ty])); };
function xLimits() { if (!RISK) return []; const L = R.limitCheck(RISK.rk, RISK.sc, SIMMR ? SIMMR.total : NaN, D.limits).map(r => ({ ...r }));
  if (VARR && isFinite(VARR.var99)) L.push({ k: 'VaR 99%, 1 day', v: VARR.var99, lim: D.limits.var, use: VARR.var99 / D.limits.var, breach: VARR.var99 > D.limits.var }); return L; }

/* ---------- Limits and Hedging: their own pages, fed by the same full-revaluation risk run ---------- */
M.limits = {
  title: 'Limits',
  html: () => `<div class="head2"><div><h2>Limits</h2><p class="lede">Desk limits against the latest full-revaluation risk: net DV01, the largest single bucket, vega, the worst stress loss, SIMM initial margin and one-day 99% VaR. Edit a limit and the bars update.</p></div><div class="kpis" id="li-kpi"></div></div>
  <div class="row"><button type="button" class="b" id="li-run">Recompute risk</button><span id="li-prog" class="note"></span></div>
  <div class="grid"><div><h3>Utilisation (USD)</h3><div id="rk-lim"></div></div><div><h3>Limit settings (USD)</h3><div class="form" id="rk-lf"></div>${fNum('lim-var', 'VaR 99%, 1 day', D.limits.var, { u: '$' })}<p class="note">Bars turn amber above 80% and red on a breach. VaR comes from VaR and ES; run it there to include it.</p></div></div>`,
  init() { $('li-run').addEventListener('click', () => { RISK = null; this.run(); }); $('lim-var').addEventListener('change', () => { const v = V('lim-var'); if (isFinite(v)) { D.limits.var = v; dsave(); this.paint(); } }); },
  run() { needRisk(() => { M.risk.render(); this.paint(); }, 'li-prog'); },
  paint() { if (!RISK) return; const L = xLimits();
    $('rk-lim').innerHTML = L.map(r => { const u = r.use || 0, col = r.breach ? 'var(--dn)' : u > 0.8 ? 'var(--warn)' : 'var(--pr)';
      return `<div class="lim"><div class="lt"><span>${esc(r.k)}</span><span>${short(r.v, 'USD')} of ${short(r.lim, 'USD')} · ${(100 * u).toFixed(0)}%</span></div><div class="t"><i style="width:${Math.min(100, 100 * u).toFixed(1)}%;background:${col}"></i></div></div>`; }).join('');
    const br = L.filter(r => r.breach).length, hi = L.filter(r => !r.breach && (r.use || 0) > 0.8).length;
    $('li-kpi').innerHTML = [kpi('Breaches', String(br), br ? 'm' : 'n'), kpi('Above 80%', String(hi), hi ? 'w' : 'n'), kpi('Limits monitored', String(L.length))].join(''); }
};
M.hedge = {
  title: 'Hedging',
  html: () => `<div class="head2"><div><h2>Hedging</h2><p class="lede">OIS swap tickets that flatten the book's curve delta in each currency, sized from each hedge's own DV01. Government-curve risk is listed apart because OIS swaps do not hedge swap-spread moves.</p></div><div class="kpis" id="hg-kpi"></div></div>
  <div class="row"><button type="button" class="b" id="hg-run">Recompute risk</button><span id="hg-prog" class="note"></span></div>
  <div class="scroll"><table class="stack" id="rk-h"></table></div><p class="note">Bucket deltas are split between the two nearest hedge tenors in proportion to maturity. Price a ticket under Pricing: Trade ticket and use What-if to see the book after the hedge.</p>`,
  init() { $('hg-run').addEventListener('click', () => { RISK = null; this.run(); }); },
  run() { needRisk(() => { M.risk.render(); const n = $('rk-h').querySelectorAll('tbody tr').length; $('hg-kpi').innerHTML = kpi('Hedge tickets', String(n)); }, 'hg-prog'); }
};
{ const r0 = M.risk.render; M.risk.render = function () { r0.call(this); try { M.limits.paint(); } catch (e) { /* limits page not drawn yet */ } }; }

/* ---------- VaR and ES: historical simulation of today's bucket deltas against real daily curve moves ---------- */
let VARR = null;
function xHistory(c) { // daily rate changes (bp) by tenor for one currency: US from the FRED feed, others from loaded history
  if (c === 'USD' && typeof USF !== 'undefined' && USF.M && USF.M.g.d) { const g = USF.M.g.d, ids = ['DGS1MO', 'DGS3MO', 'DGS6MO', 'DGS1', 'DGS2', 'DGS3', 'DGS5', 'DGS7', 'DGS10', 'DGS20', 'DGS30'];
    const ts = [1 / 12, 0.25, 0.5, 1, 2, 3, 5, 7, 10, 20, 30], rows = [];
    g.d.forEach((d, k) => { const v = ids.map(i => (g.s[i] || [])[k]); if (v.every(x => x !== null && x !== undefined && isFinite(x))) rows.push([d, v]); });
    return rows.length > 30 ? { ts, rows, src: 'US Treasury par yields from FRED, as a proxy for USD swap-curve moves' } : null; }
  const t = D.hist && D.hist[c]; if (!t) return null; let h; try { h = R.parseHistory(t); } catch (e) { return null; }
  const idx = h.cols.map((x, i) => [XT(x), i]).filter(([y]) => isFinite(y)).sort((a, b) => a[0] - b[0]); if (idx.length < 2) return null;
  const rows = []; h.dates.forEach((d, k) => { const v = idx.map(([, i]) => h.X[k][i]); if (v.every(isFinite)) rows.push([E.fmtD(d), v]); });
  return rows.length > 30 ? { ts: idx.map(([y]) => y), rows, src: 'your loaded rate history' } : null; }
function xVaR(delta, opt = {}) { // delta: {ccy: [{label, dv01}]} → historical P&L in USD per day, stats, rolling backtest
  const H = {}, used = [], skipped = [];
  Object.entries(delta).forEach(([c, ds]) => { const h = xHistory(c), live = ds.filter(d => Math.abs(d.dv01) > 0.01); if (!live.length) return; if (!h) { skipped.push(c); return; } H[c] = h; used.push(c); });
  if (!used.length) return { error: 'No rate history for the currencies in the book. USD uses the US live feed; load history for other currencies under Trading: Curve RV.', skipped };
  const maps = used.map(c => { const m = new Map(H[c].rows.map(r => [r[0], r[1]])); return { c, m }; });
  const dates = H[used[0]].rows.map(r => r[0]).filter(d => maps.every(x => x.m.has(d))), pnl = [], contrib = [];
  for (let k = 1; k < dates.length; k++) { let p = 0; const parts = {};
    used.forEach(c => { const a = H[c], m = maps.find(x => x.c === c).m, y0 = m.get(dates[k - 1]), y1 = m.get(dates[k]); let pc = 0;
      delta[c].forEach(d => { const t = XT(d.label); if (!isFinite(t)) return; pc += d.dv01 * (xInterp(a.ts, y1, t) - xInterp(a.ts, y0, t)) * 100; });
      parts[c] = pc / usdOf(c); p += parts[c]; });
    pnl.push([dates[k], p]); contrib.push(parts); }
  const unmapped = Object.entries(delta).flatMap(([c, ds]) => ds.filter(d => Math.abs(d.dv01) > 0.01 && !isFinite(XT(d.label))).map(d => `${c} ${d.curve} ${d.label}`));
  const tail = (x) => { const s = x.slice().sort((a, b) => a - b), n = s.length, q = a => s[Math.max(0, Math.floor((1 - a) * n) - 1)], es = a => { const m = Math.max(1, Math.floor((1 - a) * n)); return s.slice(0, m).reduce((u, v) => u + v, 0) / m; };
    return { var99: -q(0.99), var95: -q(0.95), es975: -es(0.975), n }; };
  const W = opt.window || 500, look = pnl.slice(-W).map(r => r[1]), st = tail(look), mean = look.reduce((a, b) => a + b, 0) / look.length;
  const sd = Math.sqrt(look.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, look.length - 1));
  const ten = []; for (let k = 10; k < pnl.length; k++) ten.push(pnl.slice(k - 10, k).reduce((a, r) => a + r[1], 0)); const t10 = ten.length > 50 ? tail(ten.slice(-W)) : null;
  const bt = [], BW = 250; for (let k = Math.max(BW, pnl.length - 250); k < pnl.length; k++) { const v = tail(pnl.slice(k - BW, k).map(r => r[1])).var99; bt.push({ d: pnl[k][0], p: pnl[k][1], v, ex: pnl[k][1] < -v }); }
  const ex = bt.filter(b => b.ex).length, zone = ex <= 4 ? 'green' : ex <= 9 ? 'amber' : 'red';
  const worst = pnl.map((r, i) => ({ d: r[0], p: r[1], parts: contrib[i] })).sort((a, b) => a.p - b.p).slice(0, 10);
  return { used, skipped, unmapped, src: used.map(c => `${c}: ${H[c].src}`).join('; '), n: st.n, var99: st.var99, var95: st.var95, es975: st.es975, pvar99: 2.326 * sd, var99x10: t10 ? t10.var99 : st.var99 * Math.sqrt(10), es10: t10 ? t10.es975 : NaN, pnl, bt, ex, zone, worst, first: pnl.length ? pnl[0][0] : '', last: pnl.length ? pnl[pnl.length - 1][0] : '' }; }
M.var = {
  title: 'VaR and ES',
  html: () => `<div class="head2"><div><h2>VaR and expected shortfall</h2><p class="lede">Historical simulation: today's bucketed deltas are replayed against every real daily move in the rate history, giving a distribution of one-day P&L in USD. The backtest re-estimates VaR each day from the previous 250 and counts the days that lost more (Basel traffic light: green up to 4 exceptions in 250 days, amber 5 to 9, red 10 or more).</p></div><div class="kpis" id="va-kpi"></div></div>
  <div class="row"><button type="button" class="b" id="va-run">Run VaR</button>${fSel('va-w', 'Window', [['250', '1 year'], ['500', '2 years'], ['99999', 'All history']], '500')}<span id="va-prog" class="note"></span></div>
  <h3 id="va-h">Daily P&L and the VaR it was measured against</h3><div class="fig" id="va-fig"></div><div class="legend" id="va-lg"></div>
  <div class="two"><div><h3>Ten worst days in the history</h3><div class="scroll"><table class="stack" id="va-w10"></table></div></div><div><h3>Method</h3><div class="scroll"><table class="stack" id="va-m"></table></div><p class="note" id="va-n"></p></div></div>`,
  init() { $('va-run').addEventListener('click', () => { RISK = RISK && RISK.key === riskKey() ? RISK : null; this.run(); }); $('va-w').addEventListener('change', () => this.run()); },
  run() { needRisk(() => { VARR = xVaR(RISK.rk.delta, { window: +V('va-w') || 500 }); this.paint(); try { M.limits.paint(); } catch (e) { /* not drawn */ } }, 'va-prog'); },
  paint() { const r = VARR; if (!r) return; if (r.error) { $('va-kpi').innerHTML = ''; $('va-n').textContent = r.error; $('va-fig').innerHTML = ''; return; }
    $('va-kpi').innerHTML = [kpi('VaR 99%, 1 day', short(r.var99, 'USD'), 'm', `${r.n} days, ${esc(r.first)} to ${esc(r.last)}`), kpi('ES 97.5%, 1 day', short(r.es975, 'USD'), 'm', 'average loss beyond the 2.5% tail'),
      kpi('VaR 99%, 10 days', short(r.var99x10, 'USD'), 'm', 'from overlapping 10-day moves'), kpi('Backtest exceptions', `${r.ex} of ${r.bt.length}`, r.zone === 'green' ? 'n' : r.zone === 'amber' ? 'w' : 'm', `${r.zone} zone`)].join('');
    plot($('va-fig'), { label: 'Hypothetical daily P&L, USD', series: [{ pts: r.bt.map(b => [E.parseDate(b.d), -b.v]), c: 'var(--dn)', main: true }, { pts: r.bt.filter(b => !b.ex).map(b => [E.parseDate(b.d), b.p]), c: 'var(--pr)', dots: true }, { pts: r.bt.filter(b => b.ex).map(b => [E.parseDate(b.d), b.p]), c: 'var(--warn)', dots: true }],
      xf: t => E.fmtD(t).slice(0, -5), yf: y => short(y, 'USD'), ml: 66 });
    $('va-lg').innerHTML = `<span><i style="background:var(--pr)"></i>Daily P&L of today's book</span><span><i style="background:var(--warn)"></i>Exception: loss beyond VaR</span><span><i style="background:var(--dn)"></i>Minus VaR 99% from the prior 250 days</span>`;
    table('va-w10', ['Date', 'P&L (USD)', 'By currency'], r.worst.map(w => [esc(w.d), `<span class="pm">${short(w.p, 'USD')}</span>`, esc(Object.entries(w.parts).map(([c, v]) => `${c} ${short(v, 'USD')}`).join(', '))]), 'stack');
    table('va-m', ['Measure', 'Value'], [['VaR 95%, 1 day', short(r.var95, 'USD')], ['Parametric VaR 99% (normal, same history)', short(r.pvar99, 'USD')], ['ES 97.5%, 10 days', short(r.es10, 'USD')], ['Currencies covered', esc(r.used.join(', '))], ['Not covered (no history)', esc(r.skipped.join(', ') || 'none')]], 'stack');
    $('va-n').textContent = `History: ${r.src}. Delta only: gamma and vega are not in this VaR (see Stress and scenarios for full revaluation).${r.unmapped.length ? ` Buckets without a tenor, left out: ${r.unmapped.slice(0, 6).join(', ')}${r.unmapped.length > 6 ? '…' : ''}.` : ''}`; }
};

/* ---------- Fixings ---------- */
M.fixings = {
  title: 'Fixings',
  html: () => `<div class="head2"><div><h2>Fixings</h2><p class="lede">Published overnight and term fixings: SOFR, EFFR and the Fed's administered rates from the US live feed, and EURIBOR, SONIA, €STR and MIBOR from the nightly digest when it finds the official value.</p></div><div class="kpis" id="fz-kpi"></div></div>
  <h3>US funding fixings (FRED)</h3><div class="scroll"><table class="stack" id="fz-us"></table></div><h3>Other fixings (nightly digest)</h3><div class="scroll"><table class="stack" id="fz-dg"></table></div><p class="note" id="fz-n"></p>`,
  init() {}, onMarket() {},
  run() { const ids = [['SOFR', 'SOFR'], ['SOFR30DAYAVG', 'SOFR 30-day average'], ['SOFR90DAYAVG', 'SOFR 90-day average'], ['EFFR', 'Effective fed funds'], ['OBFR', 'Overnight bank funding'], ['IORB', 'Interest on reserves'], ['RRPONTSYAWARD', 'ON RRP award rate'], ['DFEDTARU', 'Fed target, upper'], ['DFEDTARL', 'Fed target, lower']];
    const L = (id, b) => (typeof usLast === 'function' ? usLast('d', id, b) : null);
    table('fz-us', ['Fixing', 'Rate', 'Date', 'Change'], ids.map(([id, n]) => { const a = L(id, 0), b = L(id, 1); return [esc(n), a ? a.v.toFixed(id.includes('AVG') ? 4 : 2) + '%' : '—', a ? esc(a.d) : '—', a && b ? `<span class="${a.v - b.v >= 0 ? 'pn' : 'pm'}">${((a.v - b.v) * 100).toFixed(1)} bp</span>` : '—']; }), 'stack');
    const s = L('SOFR', 0), e = L('EFFR', 0); $('fz-kpi').innerHTML = [kpi('SOFR', s ? s.v.toFixed(2) + '%' : '—', '', s ? esc(s.d) : ''), kpi('EFFR', e ? e.v.toFixed(2) + '%' : '—', '', e ? esc(e.d) : ''), kpi('SOFR − EFFR', s && e ? ((s.v - e.v) * 100).toFixed(0) + ' bp' : '—', s && e && s.v > e.v ? 'w' : '')].join('');
    let f = null; try { f = feedNow(); } catch (x) { f = null; } const fx = (f && f.fixings) || [];
    table('fz-dg', ['Index', 'Currency', 'Rate', 'Date', 'Source'], fx.map(x => [esc(x.index), esc(x.ccy), isFinite(x.rate) ? (+x.rate).toFixed(3) + '%' : '—', esc(x.date || ''), linkTo(x.source, 'source')]), 'stack');
    $('fz-n').textContent = fx.length ? '' : 'No digest fixings on file yet; they arrive with the nightly digest.'; }
};

/* ---------- P&L history: one snapshot of the book per valuation date ---------- */
function pnlSnap() { try { const ev = denv(), v = R.value(D.book, ev), live = liveBook(); let pv = 0; live.forEach(t => { const r = v.byId[t.id]; if (r && isFinite(r.pvUSD)) pv += r.pvUSD; });
  D.pnlHist[D.val] = { pv, n: live.length, at: new Date().toISOString() }; dsave(); } catch (e) { /* book not priceable */ } }
M.pnlh = {
  title: 'P&L history',
  html: () => `<div class="head2"><div><h2>P&L history</h2><p class="lede">The live book's value in USD at each valuation date you have run, and the change from one to the next. A snapshot is taken whenever the book is valued; move the valuation date under Markets: Curves and re-run to add days.</p></div><div class="kpis" id="ph-kpi"></div></div>
  <div class="row"><button type="button" class="b" id="ph-snap">Take snapshot now</button><button type="button" class="b g" id="ph-clr">Clear history</button></div>
  <div class="fig sm" id="ph-fig"></div><div class="scroll"><table class="stack" id="ph-t"></table></div>`,
  init() { $('ph-snap').addEventListener('click', () => { pnlSnap(); this.run(); }); $('ph-clr').addEventListener('click', () => { D.pnlHist = {}; dsave(); this.run(); }); },
  run() { if (!D.pnlHist[D.val]) pnlSnap(); const rows = Object.entries(D.pnlHist).sort((a, b) => a[0].localeCompare(b[0]));
    const out = rows.map(([d, o], i) => ({ d, pv: o.pv, n: o.n, ch: i ? o.pv - rows[i - 1][1].pv : NaN })), cum = out.length ? out[out.length - 1].pv - out[0].pv : NaN, last = out[out.length - 1];
    $('ph-kpi').innerHTML = [kpi('Book value (USD)', last ? short(last.pv, 'USD') : '—', '', last ? esc(last.d) : ''), kpi('Last change', last && isFinite(last.ch) ? short(last.ch, 'USD') : '—', last && last.ch < 0 ? 'm' : 'n'), kpi('Since first snapshot', isFinite(cum) ? short(cum, 'USD') : '—', cum < 0 ? 'm' : 'n', `${out.length} dates`)].join('');
    if (out.length > 1) plot($('ph-fig'), { label: 'Book value, USD', series: [{ pts: out.map(o => [E.parseDate(o.d), o.pv]), c: C.pr, main: true }, { pts: out.map(o => [E.parseDate(o.d), o.pv]), c: C.pr, dots: true }], xf: t => E.fmtD(t).slice(0, -5), yf: y => short(y, 'USD'), ml: 66 }); else $('ph-fig').innerHTML = '<p class="note" style="padding:12px">The chart starts with the second valuation date.</p>';
    table('ph-t', ['Valuation date', 'Live trades', 'Book value (USD)', 'Change (USD)'], out.slice().reverse().map(o => [esc(o.d), String(o.n), short(o.pv, 'USD'), isFinite(o.ch) ? `<span class="${o.ch >= 0 ? 'pn' : 'pm'}">${short(o.ch, 'USD')}</span>` : '—']), 'stack'); }
};
{ const r0 = M.book.run; M.book.run = function () { r0.call(this); pnlSnap(); }; }

/* ---------- payoff charts: shared drawing for the ticket and every booked trade ---------- */
const PSH = [-200, -150, -100, -75, -50, -25, 0, 25, 50, 75, 100, 150, 200];
function* xPayGen(t, val, hz) { const rows = { today: [], hz: [] };
  for (const s of PSH) { const sh = s ? () => s : null; let a = NaN, b = NaN;
    try { a = R.price(t, R.env(D.markets, val, { fixings: D.fixings, shift: sh })).pv; } catch (e) { a = NaN; }
    if (hz) try { b = R.price(t, R.env(D.markets, val + hz, { fixings: D.fixings, shift: sh })).pv; } catch (e) { b = NaN; }
    rows.today.push([s, a]); rows.hz.push([s, b]); yield { done: rows.today.length, total: PSH.length, stage: `${s > 0 ? '+' : ''}${s} bp` }; }
  return rows; }
function xBreak(pts) { const out = []; for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; if (isFinite(y0) && isFinite(y1) && (y0 === 0 || y0 * y1 < 0)) out.push(x0 + (x1 - x0) * (y0 / (y0 - y1))); } return out; }
function xPayDraw(el, lg, t, P, r, o = {}) { const c = t.ccy, pv0 = (P.today.find(p => p[0] === 0) || [0, NaN])[1], ex = R.expiryPayoff(t, r, PSH), opt = isOpt(t.type), sg = t.long === false ? -1 : 1;
  const series = [{ pts: P.today.filter(p => isFinite(p[1])).map(([s, v]) => [s, v - pv0]), c: C.pr, main: true }];
  const hz = P.hz.filter(p => isFinite(p[1])); if (hz.length > 3) series.push({ pts: hz.map(([s, v]) => [s, v - pv0]), c: 'var(--up)' });
  let exPnl = null; if (ex) { exPnl = ex.map(([s, v]) => [s, opt ? v - pv0 : v]); series.push({ pts: exPnl, c: 'var(--warn)', dash: true }); }
  series.push({ pts: [[PSH[0], 0], [PSH[PSH.length - 1], 0]], c: 'var(--mut)' });
  plot(el, { series, xf: x => (x > 0 ? '+' : '') + x, yf: y => short(y, c), ml: o.ml || 66, xl: o.small ? '' : 'parallel shift of every curve, bp', label: o.small ? '' : 'P&L against today' });
  if (lg) lg.innerHTML = `<span><i style="background:var(--pr)"></i>Today, after an instant shift</span>${hz.length > 3 ? `<span><i style="background:var(--up)"></i>At the horizon, curve shifted, quotes otherwise unchanged</span>` : ''}${ex ? `<span><i class="d" style="color:var(--warn);background:var(--warn)"></i>${opt ? 'At expiry, net of today\'s premium' : 'At the fixing or end, against today\'s rate'}</span>` : ''}`;
  const be = exPnl ? xBreak(exPnl) : xBreak(series[0].pts), at = (pts, s) => { const p = (pts || []).find(q => q[0] === s); return p ? p[1] : NaN; };
  return { pv0, be, ex: !!exPnl, up100: at(series[0].pts, 100), dn100: at(series[0].pts, -100), maxLoss: opt && sg > 0 ? -Math.abs(pv0) : NaN }; }

/* the ticket: payoff, then what-if against the book and its limits */
{ const h0 = M.pricer.html, i0 = M.pricer.init, r0 = M.pricer.run;
  M.pricer.html = () => h0() + `<div class="card" id="pr-po"><h3>Payoff</h3><div class="row">${fSel('tp-hz', 'Horizon line', [['0', 'None'], ['30', '1 month'], ['91', '3 months'], ['182', '6 months']], '91')}<button type="button" class="b" id="tp-go">Draw payoff</button><span class="note" id="tp-n"></span></div><div class="kpis" id="tp-kpi"></div><div class="fig" id="tp-fig"></div><div class="legend" id="tp-lg"></div></div>
  <div class="card" id="pr-wi"><h3>What-if: the book after this trade</h3><div class="row"><button type="button" class="b" id="wi-go">Run what-if</button><span class="note" id="wi-n"></span></div><div class="scroll"><table class="stack" id="wi-t"></table></div><p class="note">Full-revaluation risk of the ticket alone, added to the book's last risk run; VaR uses the same history as VaR and ES.</p></div>`;
  M.pricer.init = function () { i0.call(this); $('tp-go').addEventListener('click', () => xTicketPay()); $('tp-hz').addEventListener('change', () => xTicketPay()); $('wi-go').addEventListener('click', () => xWhatIf()); };
  M.pricer.run = function () { r0.call(this); xTicketPay(); }; }
const xFreeze = t => { let r = null; try { r = R.price(t, denv()); } catch (e) { return t; } // an at-the-money ticket keeps today's strike while rates move
  return ('K' in t) && (t.K === '' || t.K === null || t.K === undefined || !isFinite(+t.K)) && r && isFinite(r.K) ? { ...t, K: +(r.K * 100).toFixed(6) } : t; };
const xTicketPay = debounce(() => { let t; try { t = xFreeze(M.pricer.trade(false)); } catch (e) { $('tp-n').textContent = 'Complete the ticket to draw its payoff.'; return; }
  const val = dval(), hz = +V('tp-hz') || 0; $('tp-n').textContent = 'Revaluing under parallel shifts…'; const key = JSON.stringify([t, hz, D.val]); xTicketPay.key = key;
  runSteps(xPayGen(t, val, hz), s => { if (xTicketPay.key === key) $('tp-n').textContent = `Revaluing: ${s.stage}`; }, (P, err) => { if (xTicketPay.key !== key) return; if (err) { $('tp-n').textContent = err.message; return; }
    let r = null; try { r = R.price(t, denv()); } catch (e) { r = null; } const k = xPayDraw($('tp-fig'), $('tp-lg'), t, P, r), c = t.ccy;
    $('tp-kpi').innerHTML = [kpi('PV today', short(k.pv0, c)), kpi('P&L if +100 bp', short(k.up100, c), k.up100 >= 0 ? 'n' : 'm'), kpi('P&L if −100 bp', short(k.dn100, c), k.dn100 >= 0 ? 'n' : 'm'), ...(k.ex ? [kpi('Breakeven at expiry', k.be.length ? k.be.map(b => `${b > 0 ? '+' : ''}${b.toFixed(0)} bp`).join(', ') : 'none in ±200 bp')] : [kpi('DV01 from the shifts', short((k.up100 - k.dn100) / 200, c), '', 'per +1 bp, averaged over ±100 bp')]), ...(isFinite(k.maxLoss) ? [kpi('Most you can lose', short(k.maxLoss, c), 'm', 'the premium')] : [])].join('');
    $('tp-n').textContent = `${PSH.length} full revaluations${hz ? ` today and ${hz} days ahead` : ''}.`; }); }, 300);
function xWhatIf() { let t; try { t = xFreeze(M.pricer.trade(false)); } catch (e) { $('wi-n').textContent = 'Complete the ticket first.'; return; }
  $('wi-n').textContent = 'Book risk…';
  needRisk(() => { const val = dval(); progress('wi-n', 0, 'Ticket risk…');
    runSteps(R.riskGen([t], D.markets, val, { fixings: D.fixings }), s => progress('wi-n', s.done / s.total, `Ticket risk: ${s.stage || ''}`), (rk1, err) => { progress('wi-n', null); if (err) { $('wi-n').textContent = err.message; return; }
      const bk = RISK.rk, cs = [...new Set([...bk.ccys, ...rk1.ccys])], sum = (rk, c) => (rk.delta[c] || []).reduce((a, d) => a + d.dv01, 0);
      const comb = {}; cs.forEach(c => { const m = new Map(); [bk, rk1].forEach(rk => (rk.delta[c] || []).forEach(d => { const k = d.curve + '|' + d.label, o = m.get(k) || { curve: d.curve, label: d.label, dv01: 0 }; o.dv01 += d.dv01; m.set(k, o); })); comb[c] = [...m.values()]; });
      const big = dl => Math.max(0, ...Object.entries(dl).flatMap(([c, ds]) => (ds || []).map(d => Math.abs(d.dv01) / usdOf(c))));
      const net = rk => cs.reduce((a, c) => a + sum(rk, c) / usdOf(c), 0), vg = rk => cs.reduce((a, c) => a + ((rk.vega[c] && rk.vega[c].total) || 0) / usdOf(c), 0);
      const v0 = xVaR(bk.delta), v1 = xVaR(comb), L = D.limits, st = (v, l) => !isFinite(v) || !isFinite(l) ? '—' : Math.abs(v) > l ? '<span class="pill dn">breach</span>' : Math.abs(v) > 0.8 * l ? '<span class="pill wn">above 80%</span>' : '<span class="pill up">within</span>';
      const rows = [['Net DV01', net(bk), net(rk1), net(bk) + net(rk1), L.dv01], ['Largest bucket', big(bk.delta), big(rk1.delta), big(comb), L.bucket], ['Vega', vg(bk), vg(rk1), vg(bk) + vg(rk1), L.vega], ['VaR 99%, 1 day', v0.var99, NaN, v1.var99, L.var]];
      table('wi-t', ['Measure (USD)', 'Book now', 'This trade', 'Book after', 'Limit', 'After vs limit'], rows.map(([k, a, b, c2, l]) => [esc(k), short(a, 'USD'), short(b, 'USD'), short(c2, 'USD'), short(l, 'USD'), st(c2, l)]), 'stack');
      $('wi-n').textContent = v1.error ? 'VaR needs rate history for the currencies involved.' : `VaR from ${v1.n} days of history.`; }); }, 'wi-n'); }

/* the blotter: a payoff chart for every live trade */
{ const h0 = M.book.html, i0 = M.book.init;
  M.book.html = () => h0() + `<div class="card"><h3>Payoff of every live trade</h3><div class="row"><button type="button" class="b" id="bm-go">Draw all payoffs</button><span class="note" id="bm-n">Each card: P&L against today for a parallel shift (blue) and at expiry or fixing (amber, dashed).</span></div><div class="mult" id="bm-g"></div></div>`;
  M.book.init = function () { i0.call(this); $('bm-go').addEventListener('click', () => xBookMult()); }; }
function xBookMult() { const bk = liveBook(); if (!bk.length) { $('bm-n').textContent = 'No live trades.'; return; }
  progress('bm-n', 0, 'Revaluing…');
  runSteps(R.payoffGen(bk, D.markets, dval(), { fixings: D.fixings, shifts: PSH }), s => progress('bm-n', s.done / s.total, `Revaluing: ${s.stage}`), (P, err) => { progress('bm-n', null); if (err) { $('bm-n').textContent = err.message; return; }
    const ev = denv(); $('bm-g').innerHTML = bk.map(t => `<article><h4>${esc(t.id)} <span>${esc(t.ccy)}</span></h4><p>${esc(t.label || t.type)}</p><div class="fig" id="bm-${esc(t.id)}"></div></article>`).join('');
    bk.forEach(t => { let r = null; try { r = R.price(t, ev); } catch (e) { r = null; } const el = document.getElementById('bm-' + t.id); if (el) xPayDraw(el, null, t, { today: P.rows[t.id] || [], hz: [] }, r, { small: true, ml: 54 }); });
    $('bm-n').textContent = `${bk.length} trades, ${PSH.length} shifts each, full revaluation.`; }); }

/* ---------- Daily pack ---------- */
M.report = {
  title: 'Daily pack',
  html: () => `<div class="head2"><div><h2>Daily risk and P&L pack</h2><p class="lede">One page for the morning meeting: book value, risk against limits, VaR, stress, the market, and what is coming. Compute it, then print or save it as a PDF.</p></div><div class="row"><button type="button" class="b" id="rp-go">Compute pack</button><button type="button" class="b g" id="rp-pr">Print or save PDF</button><span class="note" id="rp-n"></span></div></div>
  <div id="rp-body"><p class="note">Press Compute pack: it runs risk, VaR and stress on the live book.</p></div>`,
  init() { $('rp-go').addEventListener('click', () => this.go()); $('rp-pr').addEventListener('click', () => { try { window.print(); } catch (e) { /* print unavailable */ } }); },
  run() { if (RISK && RISK.key === riskKey()) this.paint(); },
  go() { needRisk(() => { VARR = xVaR(RISK.rk.delta); this.paint(); }, 'rp-n'); },
  paint() { const rk = RISK.rk, sc = RISK.sc, ev = denv(), v = R.value(D.book, ev), live = liveBook(); let pv = 0; live.forEach(t => { const r = v.byId[t.id]; if (r && isFinite(r.pvUSD)) pv += r.pvUSD; });
    const L = xLimits(), br = L.filter(r => r.breach), dv = rk.ccys.map(c => [c, rk.delta[c].reduce((a, d) => a + d.dv01, 0)]);
    const top = rk.ccys.flatMap(c => rk.delta[c].map(d => ({ c, l: `${c} ${d.curve} ${d.label}`, u: d.dv01 / usdOf(c) }))).sort((a, b) => Math.abs(b.u) - Math.abs(a.u)).slice(0, 6);
    const worst = sc.slice().sort((a, b) => a.pnlUSD - b.pnlUSD).slice(0, 4); let f = null; try { f = auFeed(feedNow()); } catch (e) { f = null; }
    const today = todayIST(), soon = f ? f.calendar.filter(e => e.date >= today && e.date <= isoAdd(today, 5) && e.importance === 'high').slice(0, 8) : [];
    const au = f ? f.auctions.filter(a => a.status !== 'results' && a.date >= today && a.date <= isoAdd(today, 7)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8) : [];
    const k = (rows) => `<div class="kpis">${rows.join('')}</div>`, tb = (head, rows) => `<div class="scroll"><table class="stack"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((x, i) => `<td data-l="${esc(head[i])}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const usk = typeof usLast === 'function' ? [['DGS2', '2Y UST'], ['DGS10', '10Y UST'], ['SOFR', 'SOFR'], ['T10YIE', '10Y breakeven']].map(([id, n]) => { const a = usLast('d', id, 0); return a ? `${n} ${a.v.toFixed(2)}%` : null; }).filter(Boolean) : [];
    $('rp-body').innerHTML = `<p class="note">Valuation date ${esc(D.val)} · generated ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC · ${live.length} live trades</p>
      ${k([kpi('Book value (USD)', short(pv, 'USD')), ...dv.map(([c, x]) => kpi(`${c} DV01`, short(x, c), x >= 0 ? 'n' : 'm')), kpi('VaR 99%, 1 day', VARR && !VARR.error ? short(VARR.var99, 'USD') : '—', 'm'), kpi('Limit breaches', String(br.length), br.length ? 'm' : 'n')])}
      <div class="two" style="margin-top:12px"><div><h3>Largest risks (USD per +1 bp)</h3>${tb(['Bucket', 'DV01 (USD)'], top.map(t => [esc(t.l), `<span class="${t.u >= 0 ? 'pn' : 'pm'}">${short(t.u, 'USD')}</span>`]))}</div>
      <div><h3>Worst stress scenarios</h3>${tb(['Scenario', 'P&L (USD)'], worst.map(s => [esc(s.name), `<span class="${s.pnlUSD >= 0 ? 'pn' : 'pm'}">${short(s.pnlUSD, 'USD')}</span>`]))}</div></div>
      <div class="two"><div><h3>Limits</h3>${tb(['Limit', 'Used', 'Status'], L.map(r => [esc(r.k), `${short(r.v, 'USD')} of ${short(r.lim, 'USD')}`, r.breach ? '<span class="pill dn">breach</span>' : (r.use || 0) > 0.8 ? '<span class="pill wn">above 80%</span>' : '<span class="pill up">within</span>']))}</div>
      <div><h3>Market</h3><p>${esc(usk.join(' · ') || 'US live data not loaded yet.')}</p>${tb(['Currency', 'Curve data', 'Vols'], rk.ccys.map(c => { const m = D.markets[c], oc = m.curves.find(x => x.role === 'ois'); return [c, esc(oc ? oc.asOf : '—'), m.vol.illustrative ? 'illustrative' : 'yours']; }))}</div></div>
      <div class="two"><div><h3>High-importance events, next 5 days</h3>${soon.length ? tb(['Date', 'Event', 'Consensus'], soon.map(e => [esc(dayTxt(e.date)), esc(`${e.country} ${e.event} ${e.period || ''}`), esc(e.consensus || '—')])) : '<p class="note">None on file.</p>'}</div>
      <div><h3>Auctions, next 7 days</h3>${au.length ? tb(['Date', 'Country', 'Security', 'Size'], au.map(a => [esc(dayTxt(a.date)), esc(a.country), esc(a.security), a.sizeBn ? `${numTxt(a.sizeBn)} bn ${esc(a.ccy || '')}` : '—'])) : '<p class="note">None on file.</p>'}</div></div>`;
    $('rp-n').textContent = 'Ready.'; }
};

/* ---------- Model inventory ---------- */
const XINV = [
  ['Multi-curve OIS bootstrap', 'Swaps, FRAs, futures, OIS', 'Piecewise discount and projection curves from par quotes; global rebuild on bumps', 'Exact refit of every quote', 'Repriced against QuantLib curves (tests t_curve, ql_curves.py)', 'Turn-of-year and meeting-date jumps only as quoted'],
  ['Black and Bachelier with SABR', 'Caps, floors, European swaptions', 'Closed form on the forward; SABR smile per expiry and tenor', 'SABR fit to the vol cube', 'Against QuantLib Black, Bachelier and SABR (t_sabr)', 'Vol cube is illustrative until you load quotes'],
  ['Hull–White one factor, σ(t)', 'Bermudan swaptions, callable notes', 'Crank–Nicolson PDE with Rannacher steps; Richardson two-grid error', 'Coterminal European swaptions, exact curve fit', 'PDE against closed form; QuantLib Gsr (models_check.py)', 'One factor: no decorrelation across the curve'],
  ['G2++ two factor', 'Bermudans, curve options', 'Hundsdorfer–Verwer ADI PDE; semi-analytic Europeans', 'Swaption grid with a correlation anchor', 'QuantLib FdG2 within 0.002% on test trades', 'Correlation pinned by the anchor when vols are flat'],
  ['BGM / LMM, shifted lognormal', 'Bermudans (LSM), CMS, exotics', 'Rebonato abcd vols, ρ∞/β correlation, predictor-corrector Monte Carlo', 'Swaption grid (relative RMS), coterminal scaling', 'Caplets exact; swaption formula within 1% of full-rank MC', 'Monte Carlo noise: see the reported standard error'],
  ['CMS spread options', 'Curve caps and floors', 'Gaussian copula of two CMS rates, quadrature', 'Correlation from history or desk mark', 'Quadrature against Monte Carlo', 'Correlation is a mark, not implied'],
  ['Svensson government curve', 'Bond RV, Treasury curve', 'Least-squares fit of par yields or bond prices', 'Daily fit', 'Self-consistency of fitted yields', 'Specials and on-the-run premia show as residuals'],
  ['XVA and SIMM', 'CVA, DVA, FVA, initial margin', 'Exposure simulation; ISDA SIMM delta and vega', 'CDS curves and CSA terms', 'Exposure profiles against analytic swaps', 'CDS spreads are illustrative placeholders'],
  ['Historical VaR and ES', 'Whole book', 'Delta replay of real daily curve moves; rolling 250-day backtest', 'None', 'Basel traffic-light exceptions', 'Delta only; USD uses Treasury moves as a proxy'],
  ['Factor scenarios', 'Whole book', 'Student-t factor Monte Carlo with quadratic P&L', 'PCA of history', 'Tail statistics against Gaussian', 'Factor model misses basis moves']];
M.inventory = {
  title: 'Model inventory',
  html: () => `<div class="head2"><div><h2>Model inventory</h2><p class="lede">Every pricing and risk model on the desk: what it prices, how, what it is calibrated to, how it was validated and where it is weak. Run the automated checks under Reports: Checks and export.</p></div><div class="kpis" id="in-kpi"></div></div><div class="scroll"><table class="stack" id="in-t"></table></div>`,
  init() {},
  run() { $('in-kpi').innerHTML = [kpi('Models', String(XINV.length)), kpi('Validated against QuantLib', String(XINV.filter(r => /QuantLib/.test(r[4])).length), 'n')].join('');
    table('in-t', ['Model', 'Products', 'Method', 'Calibration', 'Validation', 'Known limits'], XINV.map(r => r.map((x, i) => i ? `<span class="w">${esc(x)}</span>` : `<b>${esc(x)}</b>`)), 'stack'); }
};

/* ---------- official auction feed: bundled history plus the nightly run, merged into the Auctions page ---------- */
const AUF = { file: null, runs: [], status: 'none', db: null };
const AUCN = { US: 'US', UK: 'UK', DE: 'Germany', JP: 'Japan', ES: 'Spain', IN: 'India' }, AUIS = { US: 'US Treasury', UK: 'UK DMO', DE: 'Finanzagentur', JP: 'Japan MoF', ES: 'Tesoro Público', IN: 'RBI' };
const auCk = o => { let s = 0, n = 0; (o.items || []).forEach(it => ['tn', 'amt', 'alc', 'btc', 'y', 'px'].forEach(k => { const v = it[k]; if (v !== null && v !== undefined && isFinite(v)) { s += Math.round(v * 1e4); n++; } })); return { s, n }; };
const auOk = o => { if (!o || o.kind !== 'auct' || !Array.isArray(o.items) || !o.ck) return false; const c = auCk(o); return c.s === o.ck.s && c.n === o.ck.n; };
function auOfficial() { const docs = [AUF.file, ...AUF.runs].filter(Boolean).sort((a, b) => (a.at < b.at ? -1 : 1)), m = new Map();
  docs.forEach(o => o.items.forEach(it => { const k = `${it.c}|${it.isin || it.sec}|${it.d}`; m.set(k + '|' + it.st, { ...it, _src: (o.src || {})[it.c] || '', _ccy: (o.ccy || {})[it.c] || '' }); }));
  return [...m.entries()].filter(([k, it]) => !(it.st === 'sch' && m.has(k.replace(/\|sch$/, '|res')))).map(([, it]) => it); }
function auFeed(f) { const off = auOfficial(); if (!off.length) return f;
  const yk = { high: 'high yield', avg: 'average yield', cutoff: 'cut-off yield', stop: 'stop-out yield' }, have = new Set(off.map(it => `${AUCN[it.c]}|${it.d}|${it.st === 'res' ? 'results' : 'scheduled'}`));
  const conv = off.map(it => ({ id: `OF-${it.c}-${String(it.isin || it.sec).replace(/[^A-Za-z0-9]+/g, '')}-${it.d}`, country: AUCN[it.c] || it.c, ccy: it._ccy, issuer: AUIS[it.c] || '', date: it.d, security: it.sec + (it.isin && it.isin !== it.sec ? ` · ${it.isin}` : ''), tenorY: isFinite(it.tn) ? it.tn : null,
    sizeBn: isFinite(it.amt) ? it.amt : isFinite(it.alc) ? it.alc : null, status: it.st === 'res' ? 'results' : 'scheduled', highYield: isFinite(it.y) ? it.y : null, bidToCover: isFinite(it.btc) ? it.btc : null, tailBp: null,
    notes: ['Official', it.yk ? yk[it.yk] : '', isFinite(it.alc) ? `allotted ${numTxt(it.alc)} bn` : '', isFinite(it.px) ? `price ${it.px}` : ''].filter(Boolean).join(' · '), source: it._src, official: true }));
  const keep = f.auctions.filter(a => !have.has(`${a.country}|${a.date}|${a.status === 'results' ? 'results' : 'scheduled'}`));
  return { ...f, auctions: [...keep, ...conv] }; }
async function auInit() {
  if (location.protocol !== 'file:') try { const r = await fetch('data/auct_base.json', { cache: 'no-cache' }); if (r.ok) { const o = await r.json(); if (auOk(o)) { AUF.file = o; AUF.status = 'file'; } } } catch (e) { /* offline copy */ }
  dirty.add('auctions'); dirty.add('report'); if (ACTIVE === 'auctions') runMod('auctions');
  if (!window.claude || typeof window.claude.use !== 'function') return; let db = null; try { db = await window.claude.use('db'); } catch (e) { db = null; } if (!db) return; AUF.db = db;
  try { db.collection('auct').onSnapshot(q => { const runs = []; q.docs.forEach(x => { const o = x.data(); if (auOk(o)) { o._id = x.id; runs.push(o); } }); AUF.runs = runs; AUF.status = 'live'; dirty.add('auctions'); if (ACTIVE === 'auctions') runMod('auctions'); auCompact(); }, () => { AUF.status = 'error'; }); }
  catch (e) { AUF.status = 'error'; } }
async function auCompact() { if (AUF.compacting || !AUF.db || AUF.runs.length < 14) return; AUF.compacting = true;  // the owner folds old nightly runs into one document
  try { const items = auOfficial().map(({ _src, _ccy, ...it }) => it), src = {}, ccy = {}; [AUF.file, ...AUF.runs].filter(Boolean).forEach(o => { Object.assign(src, o.src || {}); Object.assign(ccy, o.ccy || {}); });
    const last = AUF.runs.reduce((a, o) => (o.at > a ? o.at : a), ''), o = { v: 1, kind: 'auct', at: last, items: items.filter(it => it.d >= isoAdd(todayIST(), -400)), src, ccy, err: [], ok: {} }; o.ck = auCk(o);
    await AUF.db.doc('auct/base').set(o); for (const r of AUF.runs.slice()) if (r._id !== 'base' && r.at <= last) await AUF.db.doc('auct/' + r._id).delete(); }
  catch (e) { /* only the owner can write */ } finally { AUF.compacting = false; } }
setTimeout(auInit, 1800);

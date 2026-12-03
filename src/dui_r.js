/* ---------- strategy backtests: test a curve rule on history before trading it ----------
   A rule turns a daily series (a yield, a spread b − a, or a fly 2b − a − c, all in bp) into a position of −1, 0 or +1 unit of DV01 per leg.
   The signal is read at a close and the trade is done at the next close, so the test never uses a price it could not have traded. Every
   change of position pays the half bid/offer on each leg's DV01 (a fly's legs weigh 1, 2 and 1). P&L is from the change in the series only:
   carry and roll-down are left out, which matters for trades held for months. */
D.btRuns = D.btRuns || [];
D.btCfg = Object.assign({ src: 'ust', expr: 'spread', a: '2Y', b: '10Y', c: '30Y', rule: 'mr', L: 63, E: 2, X: 0.5, S: 3.5, H: 42, MA: 50, thr: 2, cost: 0.25, dv01: 10000 }, D.btCfg || {});
const BTLEGS = { outright: 1, spread: 2, fly: 4 };
function btSources() { const out = []; if (USF.M && USF.M.g && USF.M.g.d && USF.M.g.d.d.length) out.push(['ust', 'US Treasury yields (FRED, daily)']);
  Object.keys(D.markets).forEach(c => { const t = histText(c); if (!t) return; try { R.parseHistory(t); out.push(['h:' + c, `${c} rates: ${histLabel(c)}`]); } catch (e) { /* unreadable */ } }); return out; }
function btData(src) { // { dates: [iso], cols: [label], get(label) → [% or null] }
  if (src === 'ust') { const g = USF.M && USF.M.g && USF.M.g.d; if (!g) return null; const have = UST.filter(([id]) => (g.s[id] || []).some(v => v !== null && v !== undefined));
    return { dates: g.d, cols: have.map(x => x[1]), get: l => { const u = have.find(x => x[1] === l); return u ? g.s[u[0]].map(v => v === undefined ? null : v) : null; } }; }
  const c = src.slice(2); let h; try { h = R.parseHistory(histText(c)); } catch (e) { return null; }
  return { dates: h.dates.map(d => E.iso(d)), cols: h.cols, get: l => { const j = h.cols.indexOf(l); return j < 0 ? null : h.X.map(r => isFinite(r[j]) ? r[j] : null); } }; }
function btExpr(data, expr, a, b, c) { const A = data.get(a), B = expr === 'outright' ? null : data.get(b), Cc = expr === 'fly' ? data.get(c) : null; if (!A || (expr !== 'outright' && !B) || (expr === 'fly' && !Cc)) return [];
  const out = []; data.dates.forEach((d, k) => { const x = A[k], y = B ? B[k] : 0, z = Cc ? Cc[k] : 0; if (x === null || (B && y === null) || (Cc && z === null)) return;
    out.push([d, expr === 'outright' ? x * 100 : expr === 'spread' ? (y - x) * 100 : (2 * y - x - z) * 100]); }); return out; }
function btRun(xs, o) { const n = xs.length, x = xs.map(p => p[1]), z = new Array(n).fill(NaN), ma = new Array(n).fill(NaN), want = new Array(n).fill(0), why = new Array(n).fill('');
  const legs = BTLEGS[o.expr] || 1, start = o.rule === 'mr' ? o.L : o.MA; if (n < start + 5) throw new Error(`needs more than ${start + 5} days of history; there are ${n}`);
  let s = 0, held = 0;
  for (let t = start; t < n; t++) {
    if (o.rule === 'mr') { const w = x.slice(t - o.L, t), m = fqAvg(w), sd = fqSd(w); z[t] = sd > 0 ? (x[t] - m) / sd : NaN; ma[t] = m;
      if (s === 0) { if (z[t] >= o.E) { s = -1; held = 0; why[t] = 'enter'; } else if (z[t] <= -o.E) { s = 1; held = 0; why[t] = 'enter'; } }
      else { held++; if ((s < 0 && z[t] <= o.X) || (s > 0 && z[t] >= -o.X)) { s = 0; why[t] = 'target'; } else if ((s < 0 && z[t] >= o.S) || (s > 0 && z[t] <= -o.S)) { s = 0; why[t] = 'stop'; } else if (held >= o.H) { s = 0; why[t] = 'time'; } } }
    else { const m = fqAvg(x.slice(t - o.MA + 1, t + 1)); ma[t] = m; const d = x[t] - m, ns = d > o.thr ? 1 : d < -o.thr ? -1 : s; if (ns !== s) { why[t] = s ? 'flip' : 'enter'; s = ns; } }
    want[t] = s; }
  const q = new Array(n).fill(0); for (let k = 1; k < n; k++) q[k] = want[k - 1]; // decided at close k−1, traded at close k
  const days = [], trades = []; let cum = 0, open = null;
  for (let k = start + 1; k < n; k++) {
    const pnlMove = k > 0 ? q[k - 1] * (x[k] - x[k - 1]) : 0, ch = Math.abs(q[k] - q[k - 1]), costBp = ch * legs * o.cost, pnl = (pnlMove - costBp) * o.dv01; cum += pnl;
    days.push({ d: xs[k][0], pnl, cum, pos: q[k], x: x[k], z: z[k], ma: ma[k] });
    if (open) { open.bp += pnlMove; open.cost += q[k] !== open.dir ? legs * o.cost : 0; }
    if (q[k] !== q[k - 1]) { if (open) { open.exit = xs[k][0]; open.xOut = x[k]; open.days = k - open.k0; open.reason = why[k - 1] || 'flip'; open.usd = (open.bp - open.cost) * o.dv01; trades.push(open); open = null; }
      if (q[k]) open = { entry: xs[k][0], k0: k, dir: q[k], xIn: x[k], bp: 0, cost: legs * o.cost }; } }
  if (open) { open.exit = null; open.xOut = x[n - 1]; open.days = n - 1 - open.k0; open.reason = 'still open'; open.usd = (open.bp - open.cost) * o.dv01; trades.push(open); }
  const pl = days.map(d => d.pnl), sd = fqSd(pl); let pk = 0, mdd = 0; days.forEach(d => { pk = Math.max(pk, d.cum); mdd = Math.min(mdd, d.cum - pk); });
  const closed = trades.filter(t => t.exit), half = Math.floor(days.length / 2), sh = a => { const s2 = fqSd(a); return s2 > 0 ? fqAvg(a) / s2 * Math.sqrt(252) : NaN; };
  return { days, trades, legs, start: xs[start][0], end: xs[n - 1][0], now: { x: x[n - 1], z: z[n - 1], ma: ma[n - 1], want: want[n - 1] },
    st: { total: cum, sharpe: sd > 0 ? fqAvg(pl) / sd * Math.sqrt(252) : NaN, mdd, n: trades.length, win: closed.length ? closed.filter(t => t.usd > 0).length / closed.length : NaN,
      hold: closed.length ? fqAvg(closed.map(t => t.days)) : NaN, inMkt: days.length ? days.filter(d => d.pos).length / days.length : NaN, costUsd: trades.reduce((a, t) => a + t.cost * o.dv01, 0),
      h1: sh(pl.slice(0, half)), h2: sh(pl.slice(half)), p1: pl.slice(0, half).reduce((a, v) => a + v, 0), p2: pl.slice(half).reduce((a, v) => a + v, 0) } }; }
const btTen = l => /^\d+Y$/.test(l) ? l.slice(0, -1) + 's' : l; // 2Y → 2s, as traders say 2s10s
function btName(o) { return o.expr === 'outright' ? `${o.a} yield` : o.expr === 'spread' ? `${btTen(o.a)}${btTen(o.b)}` : `${btTen(o.a)}${btTen(o.b)}${btTen(o.c)} fly`; }
function btSide(o, dir) { if (o.expr === 'outright') return dir > 0 ? 'pay / short duration' : 'receive / long duration'; if (o.expr === 'spread') return dir > 0 ? 'steepener' : 'flattener'; return dir > 0 ? 'sell the belly (fly up)' : 'buy the belly (fly down)'; }
M.bt = {
  title: 'Backtests',
  html: () => `<div class="head2"><div><h2>Strategy backtests</h2><p class="lede">Test a curve rule on history before trading it: mean reversion of a spread, fly or yield back to its recent average, or a trend rule that follows it away. The trade is done at the close after the signal, every change pays bid/offer on each leg, and positions are sized at a fixed DV01 per leg.</p></div><div class="kpis" id="bt-kpi"></div></div>
  <div class="grid"><div><div class="form">${fSel('bt-src', 'History', [['ust', 'US Treasury yields (FRED, daily)']], D.btCfg.src)}${fSel('bt-expr', 'Expression', [['spread', 'Spread (b − a)'], ['fly', 'Fly (2b − a − c)'], ['outright', 'Single yield (a)']], D.btCfg.expr)}
    ${fSel('bt-a', 'Leg a', [[D.btCfg.a, D.btCfg.a]], D.btCfg.a)}${fSel('bt-b', 'Leg b', [[D.btCfg.b, D.btCfg.b]], D.btCfg.b)}${fSel('bt-c', 'Leg c (fly)', [[D.btCfg.c, D.btCfg.c]], D.btCfg.c)}
    ${fSel('bt-rule', 'Rule', [['mr', 'Mean reversion (z-score)'], ['trend', 'Trend (moving average)']], D.btCfg.rule)}${fNum('bt-L', 'z-score look-back', D.btCfg.L, { u: 'days' })}${fNum('bt-E', 'Enter at |z| ≥', D.btCfg.E)}${fNum('bt-X', 'Take profit at |z| ≤', D.btCfg.X)}${fNum('bt-S', 'Stop at |z| ≥', D.btCfg.S)}${fNum('bt-H', 'Longest hold', D.btCfg.H, { u: 'days' })}
    ${fNum('bt-MA', 'Moving average (trend)', D.btCfg.MA, { u: 'days' })}${fNum('bt-thr', 'Trend band around it', D.btCfg.thr, { u: 'bp' })}${fNum('bt-cost', 'Half bid/offer per leg', D.btCfg.cost, { u: 'bp' })}${fNum('bt-dv', 'DV01 per leg', D.btCfg.dv01, { u: 'USD' })}</div>
    <div class="row"><button type="button" class="b" id="bt-go">Run backtest</button><button type="button" class="b g" id="bt-save">Save this run</button></div><p class="note" id="bt-msg" role="status"></p></div>
  <div><h3>Cumulative P&L</h3><div class="fig sm" id="bt-eq"></div><h3 id="bt-xh">The series and the trades</h3><div class="fig sm" id="bt-x"></div><p class="note" id="bt-now"></p></div></div>
  <h3>Trades</h3><div class="scroll"><table class="stack" id="bt-t"></table></div>
  <h3>Saved runs</h3><div class="scroll"><table class="stack" id="bt-r"></table></div><p class="note" id="bt-n"></p>`,
  init() { const re = () => { this.opts(); };
    ['bt-src', 'bt-expr'].forEach(id => $(id).addEventListener('change', re));
    $('bt-go').addEventListener('click', () => { this.read(); dsave(); this.run(); });
    $('bt-save').addEventListener('click', () => { const r = this.last; if (!r) { $('bt-msg').textContent = 'Run a backtest first.'; return; } const o = r.o, s = r.res.st;
      D.btRuns = [...D.btRuns, { at: jNow(), src: o.src, name: btName(o), rule: o.rule === 'mr' ? `mean reversion, ${o.L}d, in ${o.E} out ${o.X} stop ${o.S}, ≤${o.H}d` : `trend, ${o.MA}d MA ± ${o.thr} bp`, cost: o.cost, from: r.res.start, to: r.res.end, total: s.total, sharpe: s.sharpe, mdd: s.mdd, n: s.n, win: s.win }].slice(-15); dsave(); audit('backtest saved', btName(o), `${short(s.total, 'USD')}, Sharpe ${isFinite(s.sharpe) ? s.sharpe.toFixed(2) : '—'}`); this.saved(); $('bt-msg').textContent = 'Saved.'; }); },
  read() { const c = D.btCfg; ['src', 'expr', 'a', 'b', 'c', 'rule'].forEach(k => { const v = V('bt-' + k); if (v) c[k] = v; });
    [['L', 'bt-L'], ['E', 'bt-E'], ['X', 'bt-X'], ['S', 'bt-S'], ['H', 'bt-H'], ['MA', 'bt-MA'], ['thr', 'bt-thr'], ['cost', 'bt-cost'], ['dv01', 'bt-dv']].forEach(([k, id]) => { const v = V(id); if (isFinite(v) && v >= 0) c[k] = v; });
    c.L = Math.max(10, Math.round(c.L)); c.MA = Math.max(5, Math.round(c.MA)); c.H = Math.max(1, Math.round(c.H)); },
  opts() { const src = btSources(), c = D.btCfg, sel = (id, opts, v) => { const e = $(id); if (!e) return; e.innerHTML = opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join(''); };
    const cur = V('bt-src') || c.src; sel('bt-src', src.length ? src : [['ust', 'US Treasury yields (loading)']], src.some(s => s[0] === cur) ? cur : (src[0] || ['ust'])[0]);
    const data = btData(V('bt-src')), cols = data ? data.cols : [], pick = (v, i) => cols.includes(v) ? v : cols[Math.min(i, cols.length - 1)];
    sel('bt-a', cols.map(x => [x, x]), pick(V('bt-a') || c.a, 0)); sel('bt-b', cols.map(x => [x, x]), pick(V('bt-b') || c.b, Math.floor(cols.length / 2))); sel('bt-c', cols.map(x => [x, x]), pick(V('bt-c') || c.c, cols.length - 1));
    const ex = V('bt-expr'); $('bt-b').closest('label').style.display = ex === 'outright' ? 'none' : ''; $('bt-c').closest('label').style.display = ex === 'fly' ? '' : 'none'; },
  saved() { const fmt = x => short(x, 'USD');
    table('bt-r', ['Saved', 'History', 'Trade', 'Rule', 'Costs', 'Period', 'P&L', 'Sharpe', 'Max drawdown', 'Trades', 'Win rate'], D.btRuns.slice().reverse().map(r => [esc(r.at.slice(0, 16).replace('T', ' ')), esc(r.src === 'ust' ? 'UST' : r.src.slice(2) + ' swaps'), esc(r.name), esc(r.rule), `${r.cost} bp`, `${esc(r.from)} to ${esc(r.to)}`, `<span class="${sgnCls(r.total)}">${fmt(r.total)}</span>`, isFinite(r.sharpe) ? r.sharpe.toFixed(2) : '—', fmt(r.mdd), String(r.n), fqPct(r.win, 0)]), 'stack'); },
  run() { this.opts(); this.saved(); const o = { ...D.btCfg, src: V('bt-src') || D.btCfg.src, a: V('bt-a'), b: V('bt-b'), c: V('bt-c'), expr: V('bt-expr'), rule: V('bt-rule') }, data = btData(o.src), fmt = x => short(x, 'USD');
    if (!data && USF.status === 'loading') setTimeout(() => { if (ACTIVE === 'bt') runMod('bt'); }, 2500);
    if (!data) { $('bt-kpi').innerHTML = kpi('History', '—', '', USF.status === 'loading' ? 'loading the FRED file' : 'none loaded'); $('bt-msg').textContent = 'No history yet: the US Treasury file loads with the US live pages, or paste a swap-rate history on Trading: Curve RV.'; return; }
    if ((o.expr === 'spread' && o.a === o.b) || (o.expr === 'fly' && (o.a === o.b || o.b === o.c || o.a === o.c))) { $('bt-msg').textContent = 'Pick different tenors for the legs.'; return; }
    const xs = btExpr(data, o.expr, o.a, o.b, o.c); let res; try { res = btRun(xs, o); } catch (e) { $('bt-msg').textContent = 'Cannot run: ' + e.message; $('bt-kpi').innerHTML = ''; return; }
    this.last = { o, res }; $('bt-msg').textContent = `${btName(o)}, ${xs.length} days of history from ${xs[0][0]} to ${xs[xs.length - 1][0]}; trading from ${res.start}.`;
    const s = res.st, now = res.now, few = s.n < 10;
    $('bt-kpi').innerHTML = [kpi('P&L', fmt(s.total), s.total < 0 ? 'm' : 'n', `at ${fmt(o.dv01)} DV01 per leg, after ${fmt(s.costUsd)} of costs`), kpi('Sharpe', isFinite(s.sharpe) ? s.sharpe.toFixed(2) : '—', s.sharpe < 0 ? 'm' : 'n', 'daily P&L, annualised'), kpi('Max drawdown', fmt(s.mdd), s.mdd < 0 ? 'm' : 'n'),
      kpi('Trades', String(s.n), few ? 'w' : '', few ? 'too few to trust' : `${fqPct(s.win, 0)} won`), kpi('Average hold', isFinite(s.hold) ? s.hold.toFixed(0) + ' days' : '—'), kpi('Time in the market', fqPct(s.inMkt, 0))].join('');
    plot($('bt-eq'), { label: 'Cumulative P&L, USD', series: [{ pts: res.days.map(d => [E.parseDate(d.d), d.cum]), c: C.pr, main: true }], xf: t => E.fmtD(t).slice(-8), yf: y => short(y, 'USD'), ml: 66 });
    const tx = d => E.parseDate(d), ins = res.trades.map(t => [tx(t.entry), t.xIn]), outs = res.trades.filter(t => t.exit).map(t => [tx(t.exit), t.xOut]);
    $('bt-xh').textContent = `${btName(o)} (bp), with entries and exits`;
    plot($('bt-x'), { label: btName(o), series: [{ pts: xs.map(p => [tx(p[0]), p[1]]), c: C.ink, w: 1.5, main: true }, { pts: res.days.map(d => [tx(d.d), d.ma]), c: C.mut, w: 1, dash: true }, { pts: ins, c: C.pr, dots: true, r: 4 }, { pts: outs, c: C.ca, dots: true, r: 3 }], xf: t => E.fmtD(t).slice(-8), yf: y => y.toFixed(0), ml: 50, note: 'dots: entries and exits · dashed: the average' });
    const wantTxt = now.want ? `hold a ${btSide(o, now.want)}` : 'stay flat';
    $('bt-now').textContent = `Today the rule says ${wantTxt}: ${btName(o)} at ${now.x.toFixed(1)} bp${o.rule === 'mr' && isFinite(now.z) ? `, z-score ${now.z.toFixed(2)} against its ${o.L}-day average of ${now.ma.toFixed(1)} bp` : isFinite(now.ma) ? `, ${o.MA}-day average ${now.ma.toFixed(1)} bp` : ''}. Robustness: first half ${fmt(s.p1)} (Sharpe ${isFinite(s.h1) ? s.h1.toFixed(2) : '—'}), second half ${fmt(s.p2)} (Sharpe ${isFinite(s.h2) ? s.h2.toFixed(2) : '—'}).`;
    table('bt-t', ['Entry', 'Exit', 'Position', 'Level in', 'Level out', 'Days', 'Move captured', 'Costs', 'P&L', 'Why it closed'], res.trades.slice().reverse().map(t => [esc(t.entry), t.exit ? esc(t.exit) : '—', esc(btSide(o, t.dir)), t.xIn.toFixed(1), t.xOut.toFixed(1), String(t.days), `${t.bp >= 0 ? '+' : '−'}${Math.abs(t.bp).toFixed(1)} bp`, `${t.cost.toFixed(2)} bp`, `<span class="${sgnCls(t.usd)}">${fmt(t.usd)}</span>`, esc({ target: 'back to the average', stop: 'stop-loss', time: 'longest hold reached', flip: 'signal flipped', enter: 'signal flipped', 'still open': 'still open' }[t.reason] || t.reason)]), 'stack');
    $('bt-n').textContent = `Sizing: ${fmt(o.dv01)} DV01 on each leg${o.expr === 'fly' ? ', 2× on the belly' : ''}, so a 1 bp move in the ${o.expr === 'outright' ? 'yield' : o.expr} is ${fmt(o.dv01)}. Costs: ${o.cost} bp on each leg's DV01 every time the position changes (${BTLEGS[o.expr]} leg-units per change). P&L is the change in the series only; carry and roll-down are not included, and US Treasury constant-maturity yields are a proxy for on-the-run bonds. Rules and settings chosen after seeing this history will look better than they would trade: compare the two halves before trusting a result.`; }
};

/* ---------- Rates Desk UI: term-structure models in trading (Privault, ch. 3–10): background workers, daily calibration,
   model prices and dealer-quote checks, vol and curve relative value, real-world scenarios, ranked signals ---------- */
D.mdl = D.mdl || {}; D.mdlHist = D.mdlHist || {}; D.bondTxt = D.bondTxt || {};

/* Web Workers running rd_model.js on all cores but one; the same tasks run on the page if workers are unavailable */
const MW = (() => {
  const N = Math.max(1, Math.min((navigator.hardwareConcurrency || 4) - 1, 8)), q = [], pend = new Map(); let ws = null, seq = 0, ok = typeof Worker !== 'undefined';
  const local = j => setTimeout(() => { try { j.res(MDL.task[j.fn](j.arg)); } catch (e) { j.rej(e); } }, 0);
  function fallback() { if (ws) ws.forEach(w => { try { w.terminate(); } catch (e) { /* gone */ } }); ws = null; ok = false; [...pend.values()].forEach(local); pend.clear(); q.splice(0).forEach(local); }
  function start() { if (ws || !ok) return; try {
      const src = `const MDLW = (${RDMFactory.toString()})(self);\nself.onmessage = e => { const { id, fn, arg } = e.data; let r = null, err = null; try { r = MDLW.task[fn](arg); } catch (x) { err = String((x && x.message) || x); } self.postMessage({ id, r, err }); };`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      ws = Array.from({ length: N }, () => { const w = new Worker(url); w.job = null; w.onmessage = e => { const m = e.data, j = pend.get(m.id); pend.delete(m.id); w.job = null; if (j) { if (m.err) j.rej(new Error(m.err)); else j.res(m.r); } pump(); }; w.onerror = ev => { if (ev.preventDefault) ev.preventDefault(); fallback(); }; return w; });
    } catch (e) { ws = null; ok = false; } }
  function pump() { if (!ws) return; for (const w of ws) { if (w.job || !q.length) continue; const j = q.shift(); w.job = j.id; pend.set(j.id, j); w.postMessage({ id: j.id, fn: j.fn, arg: j.arg }); } }
  function call(fn, arg) { start(); return new Promise((res, rej) => { const j = { id: ++seq, fn, arg, res, rej }; if (!ws) { local(j); return; } q.push(j); pump(); }); }
  return { call, get n() { start(); return ws ? ws.length : 1; }, get on() { start(); return !!ws; }, load: () => pend.size + q.length };
})();

/* ---------- daily calibration per currency: G2++ and BGM to the ATM matrix, correlation anchored to history ---------- */
const MS = {};
function corrTarget(c) { const h = histText(c), r = h ? R.histCorr(h, '2Y', '10Y') : null;
  return r && isFinite(r.corr) ? { L1: 2, L2: 10, target: Math.max(0, Math.min(0.99, r.corr)), src: `your history, last ${r.n} days`, hist: r } : { L1: 2, L2: 10, target: 0.85, src: 'assumed 0.85 (paste a rate history on Relative value to use yours)' }; }
const mdlKey = c => JSON.stringify([D.val, D.markets[c], corrTarget(c).target]);
function calibrate(c, force) {
  const key = mdlKey(c), st = MS[c] || (MS[c] = {});
  if (!force && st.key === key && st.prom) return st.prom;
  st.key = key; st.status = 'running'; st.t0 = Date.now(); st.err = null; st.book = null;
  const ev = denv(), mkt = ev.mkts[c], cube = ev.cubes[c], cells = R.g2Cells(mkt, cube), P0 = R.cellsP0(mkt, cells), G = R.lmmGrid(mkt, D.markets[c]), lc = R.lmmCells(G, cube), ct = corrTarget(c), prev = D.mdl[c];
  const warm = prev && prev.g2 && Math.abs((prev.ct ?? ct.target) - ct.target) < 1e-9 ? prev.g2 : null;
  st.prom = Promise.all([MW.call('g2Calib', { P0, cells: cells.map(x => ({ T: x.T, spec: x.spec, A: x.A, mkt: x.mkt, w: 1 })), opt: { corr: ct, init: warm } }), MW.call('lmmCalib', { base: G.base, cells: lc, opt: { q: G.q, corr: ct } })])
    .then(([g, l]) => { if (st.key !== key) return st.prom;
      Object.assign(st, { g2: g, lmm: l, cells, lc, G, ct, P0, status: 'done', ms: Date.now() - st.t0, illustrative: !!D.markets[c].vol.illustrative });
      D.mdl[c] = { val: D.val, g2: g.p, lmm: l.p, g2rms: g.rmsBp, lmmrms: l.rmsBp, ct: ct.target, at: new Date().toISOString() };
      const h = (D.mdlHist[c] || []).filter(x => x.d !== D.val); h.push({ d: D.val, k: cells.map(x => x.ex + '×' + x.tn), r: g.resid.map(v => Math.round(v * 10) / 10) }); D.mdlHist[c] = h.slice(-260); dsave();
      ['models', 'volrv', 'signals', 'pricer', 'today'].forEach(k => dirty.add(k)); if (['models', 'volrv', 'signals'].includes(ACTIVE)) runMod(ACTIVE); return st; })
    .catch(e => { st.status = 'error'; st.err = e.message || String(e); if (ACTIVE === 'models') runMod('models'); throw e; });
  return st.prom; }
/* residual z-scores against the stored daily history of model misfits (needs 20 days) */
function residZ(c) { const h = D.mdlHist[c] || [], st = MS[c]; if (!st || !st.g2 || h.length < 20) return null;
  return st.cells.map((x, i) => { const k = x.ex + '×' + x.tn, s = h.map(d => { const j = d.k.indexOf(k); return j >= 0 ? d.r[j] : NaN; }).filter(isFinite); if (s.length < 20) return NaN;
    const m = s.reduce((a, b) => a + b, 0) / s.length, sd = Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / (s.length - 1)); return sd > 0.05 ? (st.g2.resid[i] - m) / sd : NaN; }); }
const msState = c => { const st = MS[c]; if (!st || st.status === 'running') return `Calibrating ${c} on ${MW.on ? MW.n + (MW.n === 1 ? ' background worker' : ' background workers') : 'this page'}…`; if (st.status === 'error') return `Calibration failed: ${st.err}`; return `Calibrated to the ${c} curve and vol cube in ${(st.ms / 1000).toFixed(1)} s.`; };

/* ---------- Market data → Models ---------- */
M.models = {
  title: 'Models',
  html: () => `<div class="head2"><div><h2>Models</h2><p class="lede">Hull–White, the two-factor Gaussian model (G2++) and the BGM (LIBOR market) model, recalibrated whenever the curves or the vol cube change. They price Bermudans, callable notes, CMS spread options and caps in the Pricer, and their misfit to the market shows which swaptions look rich or cheap.</p></div><div class="kpis" id="mo-kpi"></div></div>
  <div class="row"><button type="button" class="b" id="mo-run">Recalibrate</button><span class="note" id="mo-st"></span></div>
  <div class="two"><div><h3>Two-factor Gaussian model (G2++)</h3><p class="note">r(t) = x(t) + y(t) + φ(t), two mean-reverting factors with correlated shocks; φ(t) is set so today's curve is repriced exactly (the book's §8.2, “determining the drift”). Five parameters are fitted to the ATM swaption matrix by least squares on relative vol errors (§10.4), with the 2Y–10Y swap-rate correlation held to its target.</p><div class="scroll"><table class="stack" id="mo-g2"></table></div></div>
  <div><h3>BGM / LIBOR market model</h3><p class="note">Half-yearly forward rates, shifted lognormal, vol (A + Bτ)e<sup>−Cτ</sup> + D in time to reset τ, correlation ρ∞ + (1 − ρ∞)e<sup>−β|Ti − Tj|</sup> (book ch. 10). The vol shape is fitted to the swaption matrix through the frozen-weights formula (Prop. 10.2); correlation is held to the same target.</p><div class="scroll"><table class="stack" id="mo-lm"></table></div></div></div>
  <h3>Market minus model, ATM normal vol (bp)</h3><div class="form">${fSel('mo-m', 'Model', [['g2', 'G2++'], ['lmm', 'BGM']], 'g2')}</div><div class="scroll"><table id="mo-h"></table></div><p class="note" id="mo-hn"></p>
  <h3>Correlation of swap-rate moves: models against history</h3><div class="scroll"><table class="stack" id="mo-c"></table></div><p class="note" id="mo-cn"></p>
  <h3>Check the BGM swaption formula by simulation</h3><p class="note">The frozen-weights formula is an approximation. This prices three ATM swaptions by full-factor simulation (predictor–corrector, antithetic paths) on every worker until the standard error is below 0.2% of the price.</p>
  <div class="row"><button type="button" class="b g" id="mo-mc">Run the check</button><span class="note" id="mo-mcs"></span></div><div class="scroll"><table class="stack" id="mo-mct"></table></div>
  <h3>The book's options under every model</h3><p class="note">The spread between models is model risk: a fund would hold a reserve for it before booking day-one profit.</p>
  <div class="row"><button type="button" class="b g" id="mo-bk">Price the book's options</button><span class="note" id="mo-bks"></span></div><div class="scroll"><table class="stack" id="mo-bkt"></table></div>`,
  init() { $('mo-run').addEventListener('click', () => { calibrate(dccy(), true).catch(() => {}); this.run(); }); bindInputs('p-models', () => runMod('models'));
    $('mo-mc').addEventListener('click', () => mcCheck(dccy())); $('mo-bk').addEventListener('click', () => bookModels(dccy())); },
  onMarket() { dirty.add('models'); },
  run() { const c = dccy(), st = MS[c]; calibrate(c).catch(() => {}); $('mo-st').textContent = msState(c);
    if (!st || st.status !== 'done') { $('mo-kpi').innerHTML = kpi('Calibration', st && st.status === 'error' ? 'failed' : 'running', '', esc(c)); return; }
    const g = st.g2, l = st.lmm, ill = st.illustrative;
    $('mo-kpi').innerHTML = [kpi('G2++ fit', g.rmsBp.toFixed(1) + ' bp', '', 'RMS over ' + st.cells.length + ' swaptions'), kpi('BGM fit', l.rmsBp.toFixed(1) + ' bp', '', 'RMS over ' + st.lc.length + ' swaptions'), kpi('Correlation target', (st.ct.target * 100).toFixed(0) + '%', '', '2Y–10Y swap-rate moves'), kpi('Vol data', ill ? 'illustrative' : 'loaded', ill ? 'm' : '', ill ? 'misfits are not trade signals yet' : 'from the vol cube')].join('');
    const p = g.p; table('mo-g2', ['Parameter', 'Value', 'Meaning'], [['a', p.a.toFixed(4), 'mean reversion of the fast factor (per year)' + (p.a > 2.99 ? ' (at the upper bound of 3)' : '')], ['b', p.b.toFixed(4), 'mean reversion of the slow factor'], ['σ', (p.sig * 1e4).toFixed(1) + ' bp', 'vol of the fast factor'], ['η', (p.eta * 1e4).toFixed(1) + ' bp', 'vol of the slow factor'], ['ρ', p.rho.toFixed(3), 'correlation of the two factors' + (Math.abs(p.rho) > 0.995 ? ' (at its limit: the matrix behaves as one factor)' : '')], ['Model 2Y–10Y correlation', (g.corr * 100).toFixed(1) + '%', 'target ' + (st.ct.target * 100).toFixed(0) + '%']], 'stack');
    const q = l.p; table('mo-lm', ['Parameter', 'Value', 'Meaning'], [['A', q.A.toFixed(4), 'vol at reset, with D'], ['B', q.B.toFixed(4), 'hump slope'], ['C', q.C.toFixed(4), 'hump decay (per year)'], ['D', q.D.toFixed(4), 'long-dated vol level'], ['ρ∞', q.rinf.toFixed(3), 'correlation of distant forwards'], ['β', q.beta.toFixed(4), 'correlation decay per year apart'], ['Shift', '2.00%', 'forwards are lognormal after adding the shift']], 'stack');
    const which = V('mo-m') || 'g2', cfg = D.markets[c].vol, mat = cfg.expiries.map(() => cfg.tenors.map(() => NaN));
    if (which === 'g2') st.cells.forEach((x, i) => { mat[x.i][x.j] = g.resid[i]; }); else st.lc.forEach((x, i) => { mat[x.a][x.b] = l.resid[i]; });
    heat('mo-h', ['Expiry \\ tenor', ...cfg.tenors], cfg.expiries, mat);
    $('mo-hn').innerHTML = `${ill ? pill('illustrative vol cube') + ' ' : ''}Positive means the market vol is above the model: the swaption is rich against the rest of the matrix; negative means cheap. A smooth model cannot fit every quote, so persistent large misfits are where to look; z-scores appear on Vol RV once ${20 - Math.min(20, (D.mdlHist[c] || []).length)} more days of history are stored.`;
    const pairs = [[1, 5], [2, 10], [2, 30], [5, 30], [10, 30]], gm = MDL.g2(st.P0, g.p), lm = MDL.lmmSetup({ ...st.G.base, p: l.p });
    table('mo-c', ['Pair', 'G2++', 'BGM', 'History, 1 year', 'History, 3 months'], pairs.map(([a, b]) => { const h1 = histText(c) ? R.histCorr(histText(c), a + 'Y', b + 'Y', 252) : null, h3 = histText(c) ? R.histCorr(histText(c), a + 'Y', b + 'Y', 63) : null;
      return [`${a}Y and ${b}Y swap rates`, (MDL.g2Corr(gm, a, b).corr * 100).toFixed(1) + '%', (MDL.lmmCorr(lm, st.G.q, a, b).corr * 100).toFixed(1) + '%', h1 ? (h1.corr * 100).toFixed(1) + '%' : '—', h3 ? (h3.corr * 100).toFixed(1) + '%' : '—']; }), 'stack');
    $('mo-cn').textContent = `Correlation target: ${st.ct.src}. History uses daily changes of the pasted yields (government bonds for USD from FRED), a proxy for swap rates. When the models imply less correlation than history, curve options (CMS spread caps and floors) are priced with more spread volatility than the market has shown.`; }
};
async function mcCheck(c) { const st = await calibrate(c), L = MDL.lmmSetup({ ...st.G.base, p: st.lmm.p }), out = [];
  $('mo-mcs').textContent = 'Simulating…';
  for (const [ex, tn] of [[1, 5], [5, 5], [10, 10]]) { const i = Math.round(ex / st.G.dl), j = i + Math.round(tn / st.G.dl), q = st.G.q, sw = MDL.lmmSwaptionN(L, i, j, q), cpn = [[i, 1]];
    for (let m = i + q; m <= j; m += q) cpn.push([m, -sw.S * (L.T[m] - L.T[m - q])]); cpn[cpn.length - 1][1] -= 1;
    const setup = { T: st.G.base.T.slice(0, j + 1), df: st.G.base.df.slice(0, j + 1), d: st.G.base.d, p: st.lmm.p }, ap = sw.A * sw.volN * Math.sqrt(L.T[i] / (2 * Math.PI));
    let s = 0, s2 = 0, n = 0, se = Infinity, m = 0;
    for (let r = 0; r < 12 && !(se < 0.002 * ap); r++) { const res = await Promise.all(Array.from({ length: MW.n }, (_, k) => MW.call('lmmEuro', { setup, e: { q: i, c: cpn }, cp: 1, opt: { n: 20000, seed: 31 + 1000 * r + k } })));
      res.forEach(x => { s += x.sum; s2 += x.sum2; n += x.n; }); m = s / n; se = Math.sqrt(Math.max(s2 / n - m * m, 0) / n); $('mo-mcs').textContent = `${ex}Y×${tn}Y: ${(2 * n).toLocaleString()} paths, standard error ${(se / m * 100).toFixed(2)}%`; }
    out.push([`${ex}Y × ${tn}Y`, (sw.volN * 1e4).toFixed(2) + ' bp', (m / (sw.A * Math.sqrt(L.T[i] / (2 * Math.PI))) * 1e4).toFixed(2) + ' bp', `${((ap / m - 1) * 100).toFixed(2)}%`, `±${(1.96 * se / m * 100).toFixed(2)}%`, (2 * n).toLocaleString()]);
    table('mo-mct', ['Swaption', 'Formula (vol)', 'Simulation (vol)', 'Formula − simulation', '95% interval', 'Paths'], out, 'stack'); }
  $('mo-mcs').textContent = 'Done.'; }

/* ---------- model prices of one trade: desk mark against every model, each with its numerical error ---------- */
const MNAME = { desk: 'Desk mark', hwt: 'Hull–White σ(t), exact co-terminal fit (PDE)', g2: 'G2++ two-factor (PDE)', lmm: 'BGM, simulation with exercise rule (lower bound)', g2c: 'G2++ two-factor (quadrature)', perf: 'Perfect correlation (any one-factor model, book §8.3)', histc: 'Normal model at your historical correlation', g2ic: 'Normal model at the G2++ implied correlation', lmma: 'BGM vol, no smile' };
async function modelPrices(t, onRow, isLive = () => true) {
  const c = t.ccy, ev = denv(), mkt = ev.mkts[c], cube = ev.cubes[c], st = await calibrate(c), N = (+t.notional || +t.face || 0) * (t.long === false ? -1 : 1), rows = [];
  const push = r => { if (!isLive()) return; const i = rows.findIndex(x => x.id === r.id); if (i >= 0) rows[i] = r; else rows.push(r); onRow(rows.slice()); };
  const guard = (id, p) => p.catch(e => push({ id, name: MNAME[id] || id, v: NaN, err: 0, note: 'could not price: ' + (e.message || e) }));
  const desk = R.price(t, ev); push({ id: 'desk', name: MNAME.desk + ({ bermudan: ' (Hull–White, constant σ, PDE)', swaption: ' (SABR smile)', callable: ' (Hull–White σ(t), coarse grid)', cmsso: ` (normal, correlation ${(desk.rho * 100).toFixed(0)}%)`, cap: ' (flat vol)' }[t.type] || ''), v: desk.pv, err: 0 });
  const mk = D.markets[c], r = R.resolve(t, mk);
  if (t.type === 'bermudan') {
    const B = R.bermudan(mkt, cube, { index: r.idx, startDate: r.sp, firstEx: t.firstEx, tenor: t.tenor, K: t.K, payer: t.payer, notional: 1, long: true, a: t.a ?? 0.03 }), inp = R.bermInputs(mkt, cube, B, st.G);
    push({ id: 'euro', name: 'Most valuable co-terminal European (SABR)', v: N * inp.euroMax, err: 0, ref: true });
    const jobs = [guard('hwt', MW.call('hwtBerm', { P0: inp.P0, a: B.a, cells: inp.hwCells, spec: inp.pde }).then(x => push({ id: 'hwt', name: MNAME.hwt, v: N * x.v, err: Math.abs(N) * x.err, sig: x.sig, knots: x.knots, a: B.a, note: 'σ by expiry ' + x.sig.map(s => (s * 1e4).toFixed(0)).join(', ') + ' bp' }))),
      guard('g2', MW.call('pde', { kind: 'g2', P0: inp.P0, p: st.g2.p, spec: inp.pde, rich: true, grid: { nx: 121, nw: 91, npy: 50 } }).then(x => push({ id: 'g2', name: MNAME.g2, v: N * x.v, err: Math.abs(N) * x.err, note: 'fitted to the whole matrix, not to these co-terminals' })))];
    if (inp.lmm) jobs.push(guard('lmm', (async () => { const Nq = Math.max(...inp.lmm.spec.ex.map(e => Math.max(...e.c.map(x => x[0])))), ct = await MW.call('lmmCoterm', { base: st.G.base, p: st.lmm.p, list: inp.lmm.cot });
      const setup = { T: st.G.base.T.slice(0, Nq + 1), df: st.G.base.df.slice(0, Nq + 1), d: st.G.base.d, p: st.lmm.p, phi: ct.phi.slice(0, Nq) };
      const fit = await MW.call('lmmBerm', { setup, spec: inp.lmm.spec, opt: { mode: 'fit', n: 32768, seed: 5 } }); let s = 0, s2 = 0, n = 0;
      for (let k = 0; k < 10; k++) { const res = await Promise.all(Array.from({ length: MW.n }, (_, w) => MW.call('lmmBerm', { setup, spec: inp.lmm.spec, opt: { mode: 'price', n: 16384, seed: 7001 + 131 * k + w, beta: fit.beta } })));
        res.forEach(x => { s += x.sum; s2 += x.sum2; n += x.n; }); const m = s / n, se = Math.sqrt(Math.max(s2 / n - m * m, 0) / n);
        push({ id: 'lmm', name: MNAME.lmm, v: N * m, err: Math.abs(N) * 1.96 * se, note: `${(2 * n).toLocaleString()} paths; co-terminal vols matched` }); if (se < 2e-5 || !isLive()) break; } })()));
    await Promise.allSettled(jobs); }
  else if (t.type === 'swaption') {
    const legs = R.swaptionLegs(mkt, { index: r.idx, expDate: R.adj(R.addTU(r.td, R.tenor(t.expiry)), 'MF', r.cal), tenor: t.tenor, conv: t.conv }), tOf = d => (d - mkt.val) / 365, T = tOf(legs.exp), sv = R.swapValue(mkt, legs.def, 0);
    const K = t.K === 'ATM' || !isFinite(+t.K) ? sv.par : +t.K / 100, cp = t.payer ? 1 : -1, spec = R.swapTerms(legs.def, K, tOf, R.basisSpreads(mkt, legs.def)), P0 = R.p0Tab(mkt, [T, ...R.specTimes(spec)]);
    const x = await MW.call('euro', { kind: 'g2', P0, p: st.g2.p, T, spec, cp }).catch(() => null); if (x) push({ id: 'g2', name: 'G2++ two-factor (semi-analytic)', v: N * x.v, err: 0, note: 'implied ' + (x.v / (sv.A * Math.sqrt(T / (2 * Math.PI))) * 1e4).toFixed(1) + ' bp ATM-equivalent' });
    const L = MDL.lmmSetup({ ...st.G.base, p: st.lmm.p }), i = Math.max(1, Math.round(T / st.G.dl)), j = i + Math.round((legs.uEnd - legs.start) / 365.25 / st.G.dl);
    if (j < L.T.length && (j - i) % st.G.q === 0) { const v = MDL.lmmSwaptionN(L, i, j, st.G.q).volN; push({ id: 'lmma', name: MNAME.lmma, v: N * sv.A * E.bach(sv.par, K, v, T, cp), err: 0, note: (v * 1e4).toFixed(1) + ' bp normal vol' }); } }
  else if (t.type === 'callable') {
    const d = R.callableDef(mkt, cube, { ...t, startDate: r.start }); if (d.matured || !d.pde.ex.length) return rows;
    const jobs = [guard('hwt', MW.call('hwtBerm', { P0: d.P0, a: t.a ?? 0.03, cells: d.co.map(q => ({ T: q.T, spec: q.spec, cp: q.cp, price: q.price })), spec: d.pde }).then(x => push({ id: 'hwt', name: MNAME.hwt, v: N * (d.straight - x.v), err: Math.abs(N) * x.err, note: `straight note ${(d.straight * 100).toFixed(3)}, call ${(x.v * 100).toFixed(3)} per 100` }))),
      guard('g2', MW.call('pde', { kind: 'g2', P0: d.P0, p: st.g2.p, spec: d.pde, rich: true, grid: { nx: 121, nw: 91, npy: 50 } }).then(x => push({ id: 'g2', name: MNAME.g2, v: N * (d.straight - x.v), err: Math.abs(N) * x.err, note: `call ${(x.v * 100).toFixed(3)} per 100` })))];
    await Promise.allSettled(jobs); }
  else if (t.type === 'cmsso') {
    const sp = R.cmsSpreadSpec(mkt, { ...t, startDate: r.start }), L1 = R.tenorYears(R.tenor(t.cmsTenor || '10Y')), L2 = R.tenorYears(R.tenor(t.cmsTenor2 || '2Y'));
    push({ id: 'perf', name: MNAME.perf, v: R.cmsSpreadNormal(mkt, cube, { ...t, startDate: r.start, corr: 0.9999 }).pv, err: 0 });
    const hc = histText(c) ? R.histCorr(histText(c), (t.cmsTenor2 || '2Y'), (t.cmsTenor || '10Y')) : null; if (hc) push({ id: 'histc', name: MNAME.histc + ` (${(hc.corr * 100).toFixed(0)}%)`, v: R.cmsSpreadNormal(mkt, cube, { ...t, startDate: r.start, corr: hc.corr }).pv, err: 0 });
    const gi = MDL.g2Corr(MDL.g2(st.P0, st.g2.p), L2, L1).corr; push({ id: 'g2ic', name: MNAME.g2ic + ` (${(gi * 100).toFixed(0)}%)`, v: R.cmsSpreadNormal(mkt, cube, { ...t, startDate: r.start, corr: gi }).pv, err: 0 });
    await guard('g2c', MW.call('cmsSpread', { kind: 'g2', P0: sp.P0, p: st.g2.p, per: sp.per, K: sp.K, cp: sp.cp }).then(x => push({ id: 'g2c', name: MNAME.g2c, v: sp.N * x.pv, err: 0, note: 'no smile: fitted to ATM vols' }))); }
  else if (t.type === 'cap') {
    const cs = R.capSpec(mkt, { ...t, startDate: r.start }); if (!cs.rows.length) return rows;
    const x = await MW.call('capModel', { kind: 'g2', P0: cs.P0, p: st.g2.p, rows: cs.rows, cp: cs.cp }).catch(() => null); if (x) push({ id: 'g2', name: 'G2++ two-factor (caplets fixing at period start)', v: N * x.v, err: 0, note: 'model consistent with the swaption matrix' }); }
  return rows; }
/* the verdict on a dealer quote: buyer's edge = model value − premium paid; seller's edge = premium received − model value */
function quoteVerdict(t, rows, qv) { const mv = rows.filter(r => !r.ref && isFinite(r.v)); if (!mv.length || !isFinite(qv)) return '';
  const N = Math.abs(+t.notional || +t.face || 0), buy = t.long !== false, unit = t.type === 'callable' ? x => Math.abs(x) / N * 100 : x => Math.abs(x) / N * 1e4, u = t.type === 'callable' ? '' : ' bp';
  const vals = mv.map(r => unit(r.v)), lo = Math.min(...vals), hi = Math.max(...vals), edge = v => buy ? v - qv : qv - v;
  const all = mv.map((r, i) => `${esc(r.name.replace(/ \(.*$/, ''))}: ${edge(vals[i]) >= 0 ? '+' : '−'}${Math.abs(edge(vals[i])).toFixed(2)}${u}`).join('; ');
  const verdict = buy ? (qv < lo ? `<b class="pn">Below every model</b>: buying here has positive edge under all of them.` : qv > hi ? `<b class="pm">Above every model</b>: you would pay more than any model says it is worth.` : `<b>Inside the model range</b> (${lo.toFixed(2)} to ${hi.toFixed(2)}${u}): the edge depends on which model you trust.`)
    : (qv > hi ? `<b class="pn">Above every model</b>: selling here has positive edge under all of them.` : qv < lo ? `<b class="pm">Below every model</b>: you would sell for less than any model says it is worth.` : `<b>Inside the model range</b> (${lo.toFixed(2)} to ${hi.toFixed(2)}${u}).`);
  return `${verdict} Edge by model, ${buy ? 'buying' : 'selling'}: ${all}.`; }
function modelTable(id, t, rows) { const N = Math.abs(+t.notional || +t.face || 0), desk = rows.find(r => r.id === 'desk');
  table(id, ['Model', 'Value', t.type === 'callable' ? 'Per 100 face' : 'bp of notional', 'Against desk mark', 'Numerical error', 'Notes'], rows.map(r => [esc(r.name), isFinite(r.v) ? fmtM(r.v, t.ccy) : '—', N && isFinite(r.v) ? (t.type === 'callable' ? (r.v / N * 100 * (t.long === false ? -1 : 1)).toFixed(3) : (r.v / N * 1e4).toFixed(2)) : '—',
    r.id === 'desk' || !desk || !isFinite(r.v) ? '' : `<span class="${sgnCls(r.v - desk.v)}">${short(r.v - desk.v, t.ccy)}</span>`, r.err ? '±' + short(r.err, t.ccy) : r.id === 'desk' || r.ref ? '' : 'closed form', esc(r.note || '')]), 'stack'); }

/* Pricer: model check and dealer quote, under the trade form */
let PRTOK = 0; const PQ = {};
{ const h0 = M.pricer.html, r0 = M.pricer.run, i0 = M.pricer.init;
  M.pricer.html = () => h0() + `<div id="pr-mdl" hidden><h3>Model check and dealer quote</h3><p class="note" id="pr-mn"></p><div class="form">${fNum('pq-q', '<span id="pq-l">Dealer price</span>', '', { ph: 'optional' })}</div><div class="scroll"><table class="stack" id="pr-mt"></table></div><p class="note" id="pr-mq"></p></div>`;
  M.pricer.init = function () { i0.call(this); $('pq-q').addEventListener('input', () => { PQ[V('pr-type')] = V('pq-q'); mdlQuote(); }); };
  M.pricer.run = function () { r0.call(this); mdlPanel(); }; }
let MDLROWS = null, MDLT = null;
const mdlPanel = debounce(() => { const el = $('pr-mdl'); if (!el) return; let t; try { t = M.pricer.trade(false); } catch (e) { el.hidden = true; return; }
  if (!['bermudan', 'swaption', 'callable', 'cmsso', 'cap'].includes(t.type)) { el.hidden = true; return; } el.hidden = false;
  const tok = ++PRTOK; MDLT = t; MDLROWS = null; $('pq-l').textContent = t.type === 'callable' ? 'Dealer price (per 100 face)' : 'Dealer premium (bp of notional, upfront)'; $('pq-q').value = isFinite(PQ[t.type]) ? PQ[t.type] : '';
  $('pr-mn').textContent = `Each model is calibrated to the same ${t.ccy} curve and vol cube; where models disagree, the quote's edge is uncertain. Running on ${MW.on ? MW.n + (MW.n === 1 ? ' background worker' : ' background workers') : 'this page'}…`; $('pr-mt').innerHTML = ''; $('pr-mq').innerHTML = '';
  modelPrices(t, rows => { if (tok !== PRTOK) return; MDLROWS = rows; modelTable('pr-mt', t, rows); mdlQuote(); }, () => tok === PRTOK).then(() => { if (tok === PRTOK) $('pr-mn').textContent = `Each model is calibrated to the same ${t.ccy} curve and vol cube${D.markets[t.ccy].vol.illustrative ? ' (illustrative vols)' : ''}. Errors are 95% intervals for simulation and two-grid estimates for PDEs.`; })
    .catch(e => { if (tok === PRTOK) $('pr-mn').innerHTML = `<span class="err">${esc(e.message || e)}</span>`; }); }, 450);
function mdlQuote() { const el = $('pr-mq'); if (!el || !MDLT || !MDLROWS) return; el.innerHTML = quoteVerdict(MDLT, MDLROWS, V('pq-q')); }
async function bookModels(c) { const tr = D.book.filter(t => t.ccy === c && t.status !== 'terminated' && ['bermudan', 'swaption', 'callable', 'cmsso', 'cap'].includes(t.type)), out = [], st = MS[c] || {};
  if (!tr.length) { $('mo-bks').textContent = `No ${c} option trades in the book.`; return; } st.bookRes = {};
  for (const [k, t] of tr.entries()) { $('mo-bks').textContent = `Pricing ${t.id} (${k + 1} of ${tr.length})…`; const rows = await modelPrices(t, () => {});
    const vals = rows.filter(r => !r.ref).map(r => r.v).filter(isFinite), desk = rows.find(r => r.id === 'desk'); st.bookRes[t.id] = rows.map(r => ({ id: r.id, v: r.v, err: r.err, ...(r.sig ? { sig: r.sig, knots: r.knots, a: r.a } : {}) }));
    out.push([esc(t.id), esc(t.label || t.type), fmtM(desk.v, c), ...['hwt', 'g2', 'g2c', 'lmm'].map(id => { const r = rows.find(x => x.id === id); return r ? fmtM(r.v, c) : '—'; }), fmtM(Math.max(...vals) - Math.min(...vals), c)]);
    table('mo-bkt', ['Trade', 'Description', 'Desk mark', 'HW σ(t)', 'G2++', 'G2++ quadrature', 'BGM', 'Model range'], out, 'stack'); }
  $('mo-bks').textContent = 'Done. The model range is a candidate model-risk reserve.'; }

/* ---------- Strategy → Vol RV: model misfits and correlation ---------- */
{ const h0 = M.volrv.html, r0 = M.volrv.run;
  M.volrv.html = () => h0() + `<h3>Swaptions against the G2++ fit: market minus model (bp), z-score where stored history allows</h3><div class="scroll"><table id="vr-mm"></table></div><p class="note" id="vr-mn"></p>
  <h3>Curve-option correlation: models against realised</h3><div class="scroll"><table class="stack" id="vr-cr"></table></div><p class="note" id="vr-cn"></p>`;
  M.volrv.run = function () { r0.call(this); const c = dccy(), st = MS[c]; calibrate(c).catch(() => {});
    if (!st || st.status !== 'done') { $('vr-mn').textContent = msState(c); return; }
    const cfg = D.markets[c].vol, z = residZ(c), mat = cfg.expiries.map(() => cfg.tenors.map(() => NaN)); st.cells.forEach((x, i) => { mat[x.i][x.j] = z ? z[i] : st.g2.resid[i]; });
    heat('vr-mm', ['Expiry \\ tenor', ...cfg.tenors], cfg.expiries, mat);
    $('vr-mn').innerHTML = `${st.illustrative ? pill('illustrative vol cube') + ' ' : ''}${z ? 'Showing z-scores of today\'s misfit against its own history: above +2 is unusually rich, below −2 unusually cheap.' : `Showing misfits in bp (z-scores need 20 stored days; ${(D.mdlHist[c] || []).length} so far).`} Rich cells are candidates to sell (or to fund a purchase of cheap ones with similar vega).`;
    const gm = MDL.g2(st.P0, st.g2.p), rows = [[2, 10], [2, 30], [5, 30]].map(([a, b]) => { const g = MDL.g2Corr(gm, a, b).corr, h = histText(c) ? R.histCorr(histText(c), a + 'Y', b + 'Y', 63) : null;
      return [`${a}s${b}s`, (g * 100).toFixed(1) + '%', h ? (h.corr * 100).toFixed(1) + '%' : '—', h ? `<span class="${sgnCls(h.corr - g)}">${((h.corr - g) * 100).toFixed(1)} pts</span>` : '—', h ? (h.corr > g + 0.05 ? 'curve options look expensive: sell spread vol' : h.corr < g - 0.05 ? 'curve options look cheap: buy spread vol' : 'in line') : 'paste a history']; });
    table('vr-cr', ['Spread', 'G2++ implied', 'Realised, 3 months', 'Realised − implied', 'Reading'], rows, 'stack');
    $('vr-cn').textContent = 'Spread volatility is σ1² + σ2² − 2ρσ1σ2: lower correlation means a more volatile spread and dearer CMS spread options. The implied number comes from G2++ anchored to the correlation target, so it moves when the vol matrix moves.'; };
}

/* ---------- Strategy → Relative value: Svensson government fit, its history, bonds rich/cheap, expected path ---------- */
const RVH = {};
{ const h0 = M.rv.html, r0 = M.rv.run, i0 = M.rv.init;
  M.rv.html = () => h0() + `<h3>Government curve: Svensson fit</h3><div class="grid"><div><div class="fig sm" id="rv-gf"></div><div class="legend" id="rv-gl"></div></div><div><div class="scroll"><table class="stack" id="rv-gt"></table></div></div></div><p class="note" id="rv-gn"></p>
  <h3>Rich and cheap through time</h3><p class="note">Refits the Svensson curve to every day of the pasted history, then measures how unusual today's residual is (z-score over the last year) and how fast residuals have mean-reverted (half-life).</p>
  <div class="row"><button type="button" class="b g" id="rv-sh">Refit the history</button><span class="note" id="rv-shs"></span></div><div class="scroll"><table class="stack" id="rv-st"></table></div>
  <h3>Bonds rich and cheap</h3><p class="note">Paste end-of-day prices, one bond per line: the FedInvest file that <code>python fetch_market.py</code> saves as <code>output\\bonds_&lt;date&gt;.csv</code>, or <code>CUSIP,coupon %,maturity,clean price</code>. A Svensson curve is fitted to all coupon bonds; positive residual = price above the curve (rich).</p>
  <textarea id="rv-bx" data-nolive="1" aria-label="Bond prices" placeholder="CUSIP,SECURITY TYPE,RATE,MATURITY DATE,CALL DATE,BUY,SELL,END OF DAY"></textarea><div class="row"><button type="button" class="b" id="rv-bf">Fit the bonds</button><span class="note" id="rv-bs"></span></div><div class="scroll"><table class="stack" id="rv-bt"></table></div>
  <h3>Expected short rate against forwards</h3><div class="fig sm" id="rv-ef"></div><div class="legend" id="rv-el"></div><div class="scroll"><table class="stack" id="rv-et"></table></div><p class="note" id="rv-en"></p>`;
  M.rv.init = function () { i0.call(this); $('rv-sh').addEventListener('click', () => svHistory(dccy())); $('rv-bf').addEventListener('click', () => fitBonds(dccy())); };
  M.rv.run = function () { r0.call(this); const c = dccy(); try { govtFit(c); } catch (e) { fail('rv-gn', e); } try { expPath(c); } catch (e) { fail('rv-en', e); } if (RVH[c]) svHistTable(c); if (D.bondTxt[c] && !$('rv-bx').value) $('rv-bx').value = D.bondTxt[c]; }; }
function govtFit(c) { const mk = D.markets[c], g = mk.curves.find(x => x.role === 'govt'); if (!g) { $('rv-gn').textContent = 'No government curve for ' + c + '.'; return null; }
  const f = Math.round(12 / ((mk.bond && mk.bond.months) || 6)), pts = g.quotes.filter(q => !q.off && isFinite(q.rate)).map(q => ({ T: R.tenorYears(R.tenor(q.tenor)), y: q.rate / 100, tenor: q.tenor })).filter(p => p.T > 0).sort((a, b) => a.T - b.T);
  if (pts.length < 6) { $('rv-gn').textContent = `${g.label || g.id} has ${pts.length} quotes; a Svensson fit needs at least six.`; plot($('rv-gf'), { series: [] }); return null; }
  const fit = MDL.sv.fit(pts, f), xs = Array.from({ length: 60 }, (_, i) => 0.25 + i * (pts[pts.length - 1].T - 0.25) / 59);
  plot($('rv-gf'), { series: [{ pts: xs.map(x => [x, MDL.sv.par(fit.p, x, f) * 100]), c: 'var(--pr)', main: true }, { pts: pts.map(p => [p.T, p.y * 100]), c: 'var(--ca)', dots: true }], yf: y => y.toFixed(2) + '%', xf: t => t + 'y', xl: 'maturity', label: 'par yield' });
  legend('rv-gl', [['Svensson fit', 'var(--pr)'], [g.label || g.id, 'var(--ca)', true]]);
  table('rv-gt', ['Tenor', 'Market', 'Fitted', 'Residual', 'Reading'], fit.rows.map((r, i) => [pts[i].tenor, pct(r.y), pct(r.fit), sBp(r.residBp, 1), Math.abs(r.residBp) < 1.5 ? 'on the curve' : r.residBp > 0 ? 'cheap (yield above curve)' : 'rich (yield below curve)']), 'stack');
  $('rv-gn').textContent = `Par yields of ${g.label || g.id}, ${f === 2 ? 'semi-annual' : 'annual'} coupons. β = ${fit.p.slice(0, 4).map(v => (v * 100).toFixed(2) + '%').join(', ')}; τ = ${fit.p[4].toFixed(2)}, ${fit.p[5].toFixed(2)} years.`; return fit; }
function svHistory(c) { const t = histText(c); if (!t) { $('rv-shs').textContent = 'Paste a rate history above first.'; return; }
  let h; try { h = R.parseHistory(t); } catch (e) { $('rv-shs').textContent = e.message; return; }
  const T = h.cols.map(x => R.tenorYears(R.tenor(x) || { n: NaN, u: 'Y' })), keep = h.X.map((r, i) => i).filter(i => h.X[i].filter(isFinite).length >= 6).slice(-400), f = Math.round(12 / ((D.markets[c].bond && D.markets[c].bond.months) || 6));
  $('rv-shs').textContent = `Refitting ${keep.length} days…`;
  MW.call('svHist', { T, rows: keep.map(i => h.X[i]), f }).then(res => { RVH[c] = { cols: h.cols, dates: keep.map(i => h.dates[i]), res }; svHistTable(c); $('rv-shs').textContent = `${keep.length} days refitted.`; dirty.add('signals'); })
    .catch(e => { $('rv-shs').textContent = e.message; }); }
function seriesZ(s, look = 252) { const v = s.filter(isFinite), w = v.slice(-look); if (w.length < 30) return null; const m = w.reduce((a, b) => a + b, 0) / w.length, sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / (w.length - 1)), now = v[v.length - 1];
  const y = w.slice(1), x = w.slice(0, -1), mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length; let sxy = 0, sxx = 0; x.forEach((u, i) => { sxy += (u - mx) * (y[i] - my); sxx += (u - mx) ** 2; }); const b = sxy / sxx;
  return { now, mean: m, sd, z: sd > 1e-9 ? (now - m) / sd : NaN, hl: b > 0 && b < 1 ? Math.log(0.5) / Math.log(b) : NaN }; }
function svHistTable(c) { const H = RVH[c]; if (!H) return; const rows = H.cols.map((col, j) => ({ col, s: seriesZ(H.res.map(r => r ? r[j] : NaN)) })).filter(r => r.s);
  H.stats = rows; table('rv-st', ['Tenor', 'Residual today', 'Average, 1 year', 'z-score', 'Half-life', 'Reading'], rows.map(r => [r.col, sBp(r.s.now, 1), sBp(r.s.mean, 1), isFinite(r.s.z) ? r.s.z.toFixed(2) : '—', isFinite(r.s.hl) ? r.s.hl.toFixed(0) + ' days' : 'no reversion',
    Math.abs(r.s.z) < 1.5 ? 'normal' : r.s.z > 0 ? 'unusually cheap: buy against neighbours' : 'unusually rich: sell against neighbours']), 'stack'); }
/* FedInvest (CUSIP, type, rate, maturity, call date, buy, sell, end of day) or a plain CUSIP,coupon,maturity,price list */
function bondsParse(txt, val, mk) { const out = [], lines = String(txt).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const l of lines) { const p = l.split(/,|\t/).map(x => x.trim().replace(/^"|"$/g, '')); if (p.length < 4 || /cusip/i.test(p[0])) continue;
    let cusip, cpn, mat, px, type = ''; const us = x => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(x); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : x; };
    if (p.length >= 8) { [cusip, type] = p; cpn = parseFloat(p[2]); mat = E.parseDate(us(p[3])); px = parseFloat(p[7]) || (parseFloat(p[5]) + parseFloat(p[6])) / 2; }
    else { cusip = p[0]; cpn = parseFloat(p[1]); mat = E.parseDate(us(p[2])); px = parseFloat(p[3]); }
    if (/BILL|INFLATION|TIPS|FRN|FLOAT/i.test(type) || !(cpn > 0) || !isFinite(mat) || !(px > 50 && px < 200) || mat <= val + 30) continue;
    const settle = R.addBD(val, (mk.bond && mk.bond.settleLag) || 1, mk.cal), months = (mk.bond && mk.bond.months) || 6, dates = [];
    for (let k = 0; ; k++) { const d = E.addMonths(mat, -months * k, false); dates.unshift(d); if (d <= settle) break; }
    const prev = dates[0], next = dates[1], acc = cpn * months / 12 * (settle - prev) / (next - prev), cf = dates.slice(1).map((d, i, a) => [(d - val) / 365, (cpn * months / 12) + (i === a.length - 1 ? 100 : 0)]);
    const dirty = px + acc, y0 = cpn / 100, pv = y => cf.reduce((s, [t, a]) => s + a * Math.pow(1 + y / 2, -2 * t), 0), dur = (pv(y0 - 1e-4) - pv(y0 + 1e-4)) / (2e-4 * pv(y0));
    out.push({ cusip, cpn, mat, px, dirty, cf, dur, T: (mat - val) / 365 }); }
  return out.sort((a, b) => a.T - b.T); }
function fitBonds(c) { const txt = $('rv-bx').value.trim(); D.bondTxt[c] = txt; dsave(); const val = dval(), bonds = bondsParse(txt, val, D.markets[c]);
  if (bonds.length < 8) { $('rv-bs').textContent = `${bonds.length} coupon bonds read; need at least 8.`; return; } $('rv-bs').textContent = `Fitting ${bonds.length} bonds…`;
  MW.call('svBonds', { bonds: bonds.map(b => ({ cf: b.cf, dirty: b.dirty, dur: b.dur })) }).then(r => { bonds.forEach((b, i) => { b.res = r.resid[i]; }); RVH[c + ':bonds'] = bonds;
    const rk = bonds.slice().sort((a, b) => b.res - a.res), pick = [...rk.slice(0, 8), ...rk.slice(-8).reverse()];
    table('rv-bt', ['CUSIP', 'Coupon', 'Maturity', 'Price', 'Residual', 'Reading'], pick.map(b => [esc(b.cusip), b.cpn.toFixed(3) + '%', E.fmtD(b.mat), b.px.toFixed(4), sBp(b.res, 1), b.res > 0 ? 'rich: price above the curve' : 'cheap: price below the curve']), 'stack');
    $('rv-bs').textContent = `${bonds.length} bonds; showing the 8 richest and 8 cheapest. Residuals are in yield bp; on-the-run issues usually sit rich (liquidity premium), so compare like with like.`; dirty.add('signals'); })
    .catch(e => { $('rv-bs').textContent = e.message; }); }
/* real-world Vasicek fitted to the overnight fixings (or a short tenor of the history), the FN6813 notes §1.2 regression */
function expPath(c) { const fx = (D.fixings[c] && D.fixings[c].OIS) || {}, ds = Object.keys(fx).sort(); let r = ds.map(d => +fx[d]).filter(isFinite), src = `${ds.length} overnight fixings`;
  if (r.length < 120 && histText(c)) { try { const h = R.parseHistory(histText(c)), j = ['1M', '3M', '6M'].map(x => h.cols.indexOf(x)).find(x => x >= 0); if (j !== undefined && j >= 0) { r = h.X.map(x => x[j]).filter(isFinite); src = `${h.cols[j]} yields from your history`; } } catch (e) { /* none */ } }
  if (r.length < 120) { $('rv-en').textContent = 'Needs at least 120 days of overnight fixings or a short-tenor history to estimate the real-world path.'; plot($('rv-ef'), { series: [] }); $('rv-et').innerHTML = ''; return null; }
  r = r.slice(-756).map(v => v / 100); const dt = 1 / 252, x = r.slice(0, -1), y = r.slice(1), n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0; x.forEach((u, i) => { sxy += (u - mx) * (y[i] - my); sxx += (u - mx) ** 2; });
  const beta = Math.min(sxy / sxx, 0.99995), alpha = my - beta * mx, b = -Math.log(beta) / dt, th = alpha / (1 - beta), r0 = r[r.length - 1], mkt = denv().mkts[c], ts = Array.from({ length: 41 }, (_, i) => i * 0.25);
  const fwd = t => mkt.disc.fwd(Math.max(t, 1 / 365)), ex = t => th + (r0 - th) * Math.exp(-b * t);
  plot($('rv-ef'), { series: [{ pts: ts.map(t => [t, fwd(t) * 100]), c: 'var(--pr)', main: true }, { pts: ts.map(t => [t, ex(t) * 100]), c: 'var(--ca)', dash: true }], yf: v => v.toFixed(2) + '%', xf: t => t + 'y', xl: 'years ahead', label: 'short rate' });
  legend('rv-el', [['Market forward (OIS curve)', 'var(--pr)'], ['Expected under the fitted model', 'var(--ca)', true]]);
  const rows = [1, 2, 3, 5, 7, 10].map(t => [t + 'Y', pct(fwd(t)), pct(ex(t)), sBp((fwd(t) - ex(t)) * 1e4, 0)]); table('rv-et', ['Horizon', 'Forward', 'Expected (model)', 'Forward − expected'], rows, 'stack');
  $('rv-en').textContent = `Vasicek fitted to ${src} by the regression r(t+Δ) = α + β·r(t) (FN6813 notes §1.2): long-run level ${pct(th)}, mean-reversion half-life ${(Math.log(2) / b).toFixed(1)} years. Forward minus expected is the term premium plus convexity the market pays for holding duration; three years of data pin down the long-run level poorly, so read this alongside Policy path.`;
  RVH[c + ':tp'] = { gap2: (fwd(2) - ex(2)) * 1e4, gap5: (fwd(5) - ex(5)) * 1e4, th, b }; return RVH[c + ':tp']; }

/* ---------- Trade & risk → Scenarios: real-world factor model, full revaluation along each factor, simulated losses ---------- */
let SCR = null;
M.scen = {
  title: 'Scenarios',
  html: () => `<div class="head2"><div><h2>Scenarios: factor-model VaR, expected shortfall and stress</h2><p class="lede">A second, independent estimate of how much the book could lose over a day or ten, next to the full-revaluation VaR on Risk: VaR and ES. Rate moves come from principal components of daily changes in each currency's history (yours, or the official files), or from G2++ fitted to the vol cube where there is none; correlations across currencies are measured on the days the histories share. The book is fully revalued along each factor and the loss distribution is simulated from 400,000 draws on the background workers.</p></div><div class="kpis" id="sc-kpi"></div></div>
  <div class="form">${fSel('sc-h', 'Horizon', [['1', '1 day'], ['10', '10 days']], '1')}${fSel('sc-d', 'Distribution', [['5', 'Fat tails (Student t, 5 degrees)'], ['0', 'Normal']], '5')}${fSel('sc-xm', 'Cross-currency correlation', [['hist', 'Measured from history'], ['set', 'The number below, for every pair']], 'hist')}${fNum('sc-x', 'Correlation of level moves across currencies', 0.5, { step: 0.05 })}</div>
  <div class="row"><button type="button" class="b" id="sc-go">Run</button><span class="note" id="sc-s"></span></div>
  <div class="grid"><div><div class="fig sm" id="sc-f"></div><p class="note" id="sc-fn"></p></div><div><h3>By currency (stand-alone)</h3><div class="scroll"><table class="stack" id="sc-c"></table></div></div></div>
  <h3>Sensitivity to each factor (full revaluation, USD)</h3><div class="scroll"><table class="stack" id="sc-g"></table></div>
  <h3>Historical days replayed</h3><div class="scroll"><table class="stack" id="sc-hs"></table></div>
  <h3>Stress scenarios (full revaluation, USD)</h3><div class="scroll"><table class="stack" id="sc-st"></table></div>`,
  init() { $('sc-go').addEventListener('click', () => scenRun()); },
  run() { if (!SCR) { $('sc-kpi').innerHTML = kpi('Value at risk', '—', '', 'press Run'); return; } scenShow(); }
};
function factorModel(c) { /* PCA of daily bp changes from history, else G2++-implied covariance of par swap rates */
  if (histText(c)) { try { const h = R.parseHistory(histText(c)), cols = h.cols.filter(x => R.tenor(x)), T = cols.map(x => R.tenorYears(R.tenor(x))), idx = cols.map(x => h.cols.indexOf(x));
      const X = h.X.filter(r => idx.every(j => isFinite(r[j]))).slice(-501).map(r => idx.map(j => r[j] * 100)); if (X.length > 60) {
        const dX = X.slice(1).map((r, i) => r.map((v, j) => v - X[i][j])), n = T.length, mu = T.map((_, j) => dX.reduce((s, r) => s + r[j], 0) / dX.length);
        const C = T.map((_, a) => T.map((_, b) => dX.reduce((s, r) => s + (r[a] - mu[a]) * (r[b] - mu[b]), 0) / (dX.length - 1))), eg = MDL.jacobiEig(C), k = Math.min(3, n);
        return { src: `your history (${dX.length} days)`, T, lam: eg.values.slice(0, k), vec: eg.vectors.slice(0, k), dX, dates: h.dates.slice(-dX.length), share: eg.values.slice(0, k).reduce((a, b) => a + b, 0) / eg.values.reduce((a, b) => a + Math.max(b, 0), 0) }; } } catch (e) { /* fall through */ } }
  const st = MS[c]; if (!st || st.status !== 'done') return null; const m = MDL.g2(st.P0, st.g2.p), T = [1, 2, 3, 5, 7, 10, 20, 30], s = T.map(L => { const t = 1e-4, h = 1e-6, S = (x, y) => { let A = 0; for (let k = 1; k <= L; k++) A += m.P(t, t + k, x, y); return (1 - m.P(t, t + L, x, y)) / A; }; return [(S(h, 0) - S(-h, 0)) / (2 * h), (S(0, h) - S(0, -h)) / (2 * h)]; });
  const p = st.g2.p, cv = (u, v) => (u[0] * v[0] * p.sig ** 2 + u[1] * v[1] * p.eta ** 2 + (u[0] * v[1] + u[1] * v[0]) * p.rho * p.sig * p.eta) / 252 * 1e8, C = s.map(u => s.map(v => cv(u, v))), eg = MDL.jacobiEig(C);
  return { src: 'G2++ fitted to the vol cube (implied, no history)', T, lam: eg.values.slice(0, 2), vec: eg.vectors.slice(0, 2), dX: null, share: 1 }; }
const shockAt = (T, v, y) => { if (y <= T[0]) return v[0]; if (y >= T[T.length - 1]) return v[v.length - 1]; let i = 0; while (T[i + 1] < y) i++; const w = (y - T[i]) / (T[i + 1] - T[i]); return v[i] + w * (v[i + 1] - v[i]); };
function* scenGen(opt) {
  const val = dval(), live = D.book.filter(t => t.status !== 'terminated'), ccys = [...new Set(live.map(t => t.ccy))], fms = {}, out = { ccys: {}, stress: [], hs: [] };
  for (const c of ccys) { yield { p: 0.02, label: `Factor model for ${c}` }; const fm = factorModel(c); if (fm) fms[c] = fm; }
  const valueAt = (c, vec, T) => { const tr = live.filter(t => t.ccy === c), ev = R.env(D.markets, val, { fixings: D.fixings, only: [c], shift: vec ? (cc, cid, qi, q, yrs) => cc === c ? shockAt(T, vec, yrs) : 0 : null }); return R.value(tr, ev).rows.reduce((s, r) => s + (isFinite(r.pv) ? r.pv : 0), 0); };
  let step = 0; const total = Object.keys(fms).reduce((s, c) => s + 1 + 2 * fms[c].lam.length + 4 * fms[c].lam.length * (fms[c].lam.length - 1) / 2 + 6 + 3, 0);
  for (const c of Object.keys(fms)) { const fm = fms[c], k = fm.lam.length, fx = D.markets[c].fx || 1, sh = 2, shock = (w) => fm.T.map((_, j) => w.reduce((s, x, f) => s + x * Math.sqrt(Math.max(fm.lam[f], 0)) * fm.vec[f][j], 0));
    const V0 = valueAt(c, null, fm.T); step++; yield { p: step / total, label: `Revaluing ${c}` }; const V = (w) => { const v = valueAt(c, shock(w), fm.T); step++; return v; };
    const g = new Array(k).fill(0), H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let f = 0; f < k; f++) { const e = new Array(k).fill(0); e[f] = sh; const up = V(e); e[f] = -sh; const dn = V(e); g[f] = (up - dn) / (2 * sh) / fx; H[f][f] = (up - 2 * V0 + dn) / (sh * sh) / fx; yield { p: step / total, label: `${c} factor ${f + 1}` }; }
    for (let f = 0; f < k; f++) for (let l = f + 1; l < k; l++) { const w = (a, b) => { const e = new Array(k).fill(0); e[f] = a; e[l] = b; return V(e); }; H[f][l] = H[l][f] = (w(sh, sh) - w(sh, -sh) - w(-sh, sh) + w(-sh, -sh)) / (4 * sh * sh) / fx; yield { p: step / total, label: `${c} cross terms` }; }
    out.ccys[c] = { fm, g, H, V0: V0 / fx };
    const nm = { USD: 'US', EUR: 'euro', GBP: 'sterling', INR: 'rupee' }[c] || c, par = [['Parallel +100 bp', () => 100], ['Parallel −100 bp', () => -100], ['Bear steepener (2Y +25, 10Y +75)', y => y <= 2 ? 25 : y >= 10 ? 75 : 25 + 50 * (y - 2) / 8], ['Bull flattener (2Y −25, 10Y −75)', y => y <= 2 ? -25 : y >= 10 ? -75 : -25 - 50 * (y - 2) / 8]];
    for (const [name, fnc] of par) { const vec = fm.T.map(fnc), v = valueAt(c, vec, fm.T); step++; out.stress.push({ c, name: `${nm}: ${name}`, pnl: (v - V0) / fx }); yield { p: step / total, label: `${c} stress` }; }
    if (fm.dX) { const sc = fm.dX.map((d, i) => { const f = fm.vec.map((v, j) => d.reduce((s, x, q) => s + x * v[q], 0) / Math.sqrt(Math.max(fm.lam[j], 1e-12))); let p = 0; f.forEach((x, a) => { p += g[a] * x; f.forEach((y, b) => { p += 0.5 * H[a][b] * x * y; }); }); return { d: fm.dates[i], dX: d, p }; });
      sc.sort((a, b) => a.p - b.p); const w10 = []; for (let i = 0; i + 10 <= fm.dX.length; i += 1) w10.push(fm.dX.slice(i, i + 10).reduce((s, r) => s.map((v, j) => v + r[j]), new Array(fm.T.length).fill(0)));
      for (const x of sc.slice(0, 3)) { const v = valueAt(c, x.dX, fm.T); step++; x.full = (v - V0) / fx; yield { p: step / total, label: `${c} replaying ${x.d}` }; }
      out.hs.push(...sc.slice(0, 8).map(x => ({ c, ...x })));
      const worst = w10.reduce((b, v) => { const lvl = v.reduce((s, x) => s + x, 0) / v.length; return Math.abs(lvl) > Math.abs(b.lvl) ? { v, lvl } : b; }, { v: null, lvl: 0 }); if (worst.v) { const v = valueAt(c, worst.v, fm.T); out.stress.push({ c, name: `${nm}: largest 10-day move in your history (${worst.lvl >= 0 ? '+' : '−'}${Math.abs(worst.lvl).toFixed(0)} bp on average)`, pnl: (v - V0) / fx }); } } }
  return { ...out, fms, opt }; }
/* correlation of every factor with every other, measured on the days the currencies' histories share; within a currency the principal
   components are uncorrelated by construction. Made positive semi-definite by clipping eigenvalues, then rescaled to a unit diagonal. */
function factorCorr(res, cs, x) { const off = {}; let n = 0; cs.forEach(c => { off[c] = n; n += res.ccys[c].g.length; });
  const C = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))), score = {}, used = [];
  cs.forEach(c => { const fm = res.fms[c]; if (!fm || !fm.dX) return; const m = new Map(); fm.dX.forEach((d, t) => { m.set(+fm.dates[t], fm.vec.map((v, k) => d.reduce((s, q, j) => s + q * v[j], 0) / Math.sqrt(Math.max(fm.lam[k], 1e-12)))); }); score[c] = m; });
  let days = 0;
  cs.forEach((a, i) => cs.forEach((b, j) => { if (j <= i) return; const ka = res.ccys[a].g.length, kb = res.ccys[b].g.length;
    if (score[a] && score[b]) { const ds = [...score[a].keys()].filter(d => score[b].has(d)); if (ds.length >= 60) { days = Math.max(days, ds.length); used.push(`${a}–${b}`);
        for (let p = 0; p < ka; p++) for (let q = 0; q < kb; q++) { const u = ds.map(d => score[a].get(d)[p]), w = ds.map(d => score[b].get(d)[q]), mu = u.reduce((s, z) => s + z, 0) / u.length, mw = w.reduce((s, z) => s + z, 0) / w.length;
          let suw = 0, suu = 0, sww = 0; for (let t = 0; t < u.length; t++) { suw += (u[t] - mu) * (w[t] - mw); suu += (u[t] - mu) ** 2; sww += (w[t] - mw) ** 2; } const r = suw / Math.sqrt(suu * sww) || 0; C[off[a] + p][off[b] + q] = C[off[b] + q][off[a] + p] = r; } return; } }
    for (let p = 0; p < ka; p++) for (let q = 0; q < kb; q++) C[off[a] + p][off[b] + q] = C[off[b] + q][off[a] + p] = p === 0 && q === 0 ? x : 0; }));
  const eg = MDL.jacobiEig(C), L = eg.values.map(v => Math.max(v, 1e-8)), M = C.map((_, i) => C.map((__, j) => L.reduce((s, l, k) => s + l * eg.vectors[k][i] * eg.vectors[k][j], 0))), dg = M.map((r, i) => Math.sqrt(r[i]));
  return { C: M.map((r, i) => r.map((v, j) => v / (dg[i] * dg[j]))), used, days }; }
function scenRun() { const opt = { h: +V('sc-h') || 1, df: +V('sc-d'), x: Math.max(-0.99, Math.min(0.99, isFinite(V('sc-x')) ? V('sc-x') : 0.5)), xm: ($('sc-xm') || {}).value || 'hist' };
  const need = [...new Set(D.book.filter(t => t.status !== 'terminated').map(t => t.ccy))].filter(c => !histText(c));
  $('sc-s').textContent = need.length ? `Calibrating models for ${need.join(', ')} (no history)…` : 'Starting…';
  Promise.allSettled(need.map(c => calibrate(c))).then(() => runSteps(scenGen(opt), s => progress('sc-s', s.p, s.label), (res, err) => { if (err) { fail('sc-s', err); return; }
    const cs = Object.keys(res.ccys), nf = cs.reduce((s, c) => s + res.ccys[c].g.length, 0), Cm = Array.from({ length: nf }, (_, i) => Array.from({ length: nf }, (_, j) => i === j ? 1 : 0)), g = [], Hb = Array.from({ length: nf }, () => new Array(nf).fill(0)), off = {}; let o = 0;
    cs.forEach(c => { off[c] = o; const r = res.ccys[c]; r.g.forEach((v, i) => { g.push(v); r.H[i].forEach((w, j) => { Hb[o + i][o + j] = w; }); }); o += r.g.length; });
    let FC = null; if (opt.xm === 'hist') { FC = factorCorr(res, cs, opt.x); FC.C.forEach((r, i) => r.forEach((v, j) => { Cm[i][j] = v; })); }
    else cs.forEach((a, i) => cs.forEach((b, j) => { if (i < j) { Cm[off[a]][off[b]] = Cm[off[b]][off[a]] = opt.x; } }));
    opt.fc = FC ? (FC.used.length ? `measured over ${FC.days} shared days (${FC.used.join(', ')})` : `no shared history: ${opt.x} for level moves`) : `${opt.x} for every pair`;
    const chol = MDL.cholesky(Cm), base = { nf, chol, g, H: Hb, n: 400000 / MW.n, df: opt.df, scale: Math.sqrt(opt.h) };
    $('sc-s').textContent = 'Simulating 400,000 draws…';
    Promise.all(Array.from({ length: MW.n }, (_, k) => MW.call('scen', { ...base, seed: 101 + k }))).then(parts => {
      const n = parts.reduce((s, p) => s + p.n, 0), merge = k => parts.reduce((s, p) => s + p[k] * p.n, 0) / n, solo = {};
      cs.forEach(c => { const r = res.ccys[c], k = r.g.length; solo[c] = MDL.tailStats(MDL.scenarioPnl({ nf: k, chol: MDL.cholesky(Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => i === j ? 1 : 0))), g: r.g, H: r.H, n: 100000, seed: 7, df: opt.df, scale: Math.sqrt(opt.h) })); });
      SCR = { res, var99: merge('var99'), es975: merge('es975'), var95: merge('var95'), hist: parts[0].hist, solo, opt, at: new Date() }; $('sc-s').textContent = `Done: ${n.toLocaleString()} draws.`; scenShow(); }).catch(e => fail('sc-s', e)); })); }
function scenShow() { const S = SCR, o = S.opt, hz = o.h === 1 ? '1 day' : '10 days';
  $('sc-kpi').innerHTML = [kpi(`Factor-model VaR 99%, ${hz}`, short(S.var99, 'USD'), 'm', 'loss exceeded on 1 day in 100'), kpi(`Expected shortfall 97.5%`, short(S.es975, 'USD'), 'm', 'average loss beyond the 2.5% tail'), kpi('VaR 95%', short(S.var95, 'USD'), '', hz), kpi('Distribution', o.df ? 'Student t (5)' : 'normal', '', `cross-currency: ${o.fc || o.x}`)].join('');
  const h = S.hist; plot($('sc-f'), { series: [], hist: h.c.map((n, i) => ({ x0: (h.lo + i * h.w) / 1e3, x1: (h.lo + (i + 1) * h.w) / 1e3, h: n })), xf: x => '$' + x.toFixed(0) + 'k', yf: y => y.toFixed(0), label: 'draws' });
  $('sc-fn').textContent = `P&L distribution of one simulated draw set (USD thousands). Each currency's curve moves along its top principal components; within a currency the book is revalued exactly along each factor and each pair of factors, so option convexity is captured.`;
  table('sc-c', ['Currency', 'Factors from', 'Explained', 'VaR 99%', 'ES 97.5%'], Object.entries(S.res.ccys).map(([c, r]) => [c, esc(r.fm.src), (r.fm.share * 100).toFixed(1) + '%', short(S.solo[c].var99, 'USD'), short(S.solo[c].es975, 'USD')]), 'stack');
  table('sc-g', ['Currency', 'Factor', 'Daily move (1 sd)', 'P&L per 1 sd', 'Convexity per 1 sd²'], Object.entries(S.res.ccys).flatMap(([c, r]) => r.g.map((v, f) => [c, ['Level', 'Slope', 'Curvature'][f] || 'PC' + (f + 1), (Math.sqrt(Math.max(r.fm.lam[f], 0)) * Math.max(...r.fm.vec[f].map(Math.abs))).toFixed(1) + ' bp at peak', short(v, 'USD'), short(r.H[f][f], 'USD')])), 'stack');
  table('sc-hs', ['Currency', 'Day', 'P&L (factor model)', 'P&L (full revaluation)'], S.res.hs.map(x => [x.c, esc(typeof x.d === 'number' ? E.fmtD(x.d) : (x.d || '')), short(x.p, 'USD'), isFinite(x.full) ? short(x.full, 'USD') : '—']), 'stack');
  table('sc-st', ['Scenario', 'P&L'], S.res.stress.map(x => [esc(x.name), `<span class="${sgnCls(x.pnl)}">${short(x.pnl, 'USD')}</span>`]), 'stack'); }

/* ---------- Strategy → Signals ---------- */
M.signals = {
  title: 'Signals',
  html: () => `<div class="head2"><div><h2>Signals</h2><p class="lede">Where the desk's models and your history say prices are out of line, ranked by how unusual the gap is. Each line names a trade to price and track; none is advice, and signals built on illustrative data say so.</p></div><div class="kpis" id="sg-kpi"></div></div>
  <div class="form">${fSel('sg-c', 'Currency', [['all', 'All'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']], 'all')}</div>
  <div class="scroll"><table class="stack" id="sg-t"></table></div><p class="note" id="sg-n"></p>`,
  init() { bindInputs('p-signals', () => runMod('signals')); $('sg-t').addEventListener('click', e => { const b = e.target.closest('button[data-idea]'); if (!b) return; try { const i = JSON.parse(b.dataset.idea), ev = denv(); D.ideas.push(R.ideaOpen(ev.mkts[i.ccy], D.markets[i.ccy], i)); dsave(); dirty.add('ideas'); b.textContent = 'Tracking'; b.disabled = true; } catch (x) { b.textContent = 'Could not add'; } }); },
  onMarket() { dirty.add('signals'); },
  run() { const sel = V('sg-c') || 'all', cs = sel === 'all' ? Object.keys(D.markets) : [sel], list = [];
    cs.forEach(c => { calibrate(c).catch(() => {}); try { sigCollect(c, list); } catch (e) { console.error(e); } });
    list.sort((a, b) => b.score - a.score);
    $('sg-kpi').innerHTML = [kpi('Signals', String(list.length), '', 'score ≥ 1'), kpi('Strongest', list[0] ? esc(list[0].idea) : '—', 't', list[0] ? `${list[0].c}, score ${list[0].score.toFixed(1)}` : ''), kpi('Models', cs.every(c => MS[c] && MS[c].status === 'done') ? 'calibrated' : 'calibrating', '', cs.join(', '))].join('');
    table('sg-t', ['Currency', 'Area', 'Trade idea', 'Evidence', 'Score'], list.map(s => [s.c, s.area, `<a href="#${s.link}">${esc(s.idea)}</a>${s.track ? ` <button type="button" class="b g" data-idea='${esc(JSON.stringify(s.track))}'>Track</button>` : ''}`, s.why, s.score.toFixed(1)]), 'stack');
    $('sg-n').textContent = 'Score: z-score where a history exists, otherwise the gap scaled by a typical daily move. Curve signals need a pasted history for z-scores; vol signals need the model-misfit history that builds up one day at a time. Track adds the trade to Ideas at $10k per bp.'; }
};
function sigCollect(c, list) { const ev = denv(), mkt = ev.mkts[c], mk = D.markets[c], ill = !!mk.vol.illustrative, add = s => { if (s.score >= 1) list.push({ c, ...s }); };
  const a = hAnalytics(c), rv = R.curveRV(mkt, mk);
  if (a && !a.error) { a.pcaRows.forEach(r => { if (isFinite(r.z) && Math.abs(r.z) >= 1.5) add({ area: 'Curve', idea: `${r.z > 0 ? 'Receive' : 'Pay'} ${r.col} against its neighbours`, why: `PCA residual ${sBp(r.residBp, 1)}, z ${r.z.toFixed(1)}, half-life ${isFinite(r.hl) ? r.hl.toFixed(0) + ' days' : '—'}`, score: Math.abs(r.z), link: 'rv' }); });
    a.series.filter(s => /PCA-weighted/.test(s.name) && isFinite(s.z) && Math.abs(s.z) >= 1.5).forEach(s => { const t = s.name.split(' ')[0].split('/'); add({ area: 'Curve', idea: `${s.z > 0 ? 'Receive' : 'Pay'} the ${t[1]} belly of the ${s.name.split(' ')[0]} fly`, why: `fly z ${s.z.toFixed(1)}, half-life ${isFinite(s.hl) ? s.hl.toFixed(0) + ' days' : '—'}`, score: Math.abs(s.z), link: 'rv', track: { id: 'I' + Date.now() + Math.random().toString(36).slice(2, 5), name: `${t.join('/')} fly (signal)`, ccy: c, kind: 'fly', dir: s.z > 0 ? 'receive' : 'pay', tenors: t, dv01: 10000, thesis: 'From Signals: PCA-weighted fly z-score ' + s.z.toFixed(1) } }); }); }
  else rv.pts.filter(p => isFinite(p.residBp) && Math.abs(p.residBp) >= 2).forEach(p => add({ area: 'Curve', idea: `${p.residBp > 0 ? 'Receive' : 'Pay'} ${p.tenor} against the fitted curve`, why: `${sBp(p.residBp, 1)} off a smooth fit (no history for a z-score)`, score: Math.abs(p.residBp) / 2, link: 'rv' }));
  const H = RVH[c]; if (H && H.stats) H.stats.forEach(r => { if (Math.abs(r.s.z) >= 1.5) add({ area: 'Govt curve', idea: `${r.s.z > 0 ? 'Buy' : 'Sell'} the ${r.col} government bond against neighbours`, why: `Svensson residual ${sBp(r.s.now, 1)}, z ${r.s.z.toFixed(1)}`, score: Math.abs(r.s.z), link: 'rv' }); });
  const B = RVH[c + ':bonds']; if (B) [...B].sort((x, y) => Math.abs(y.res) - Math.abs(x.res)).slice(0, 3).forEach(b => add({ area: 'Bonds', idea: `${b.res > 0 ? 'Sell' : 'Buy'} ${b.cusip} (${b.cpn.toFixed(3)}% ${E.fmtD(b.mat)})`, why: `${sBp(b.res, 1)} against the fitted bond curve`, score: Math.abs(b.res) / 3, link: 'rv' }));
  const st = MS[c]; if (st && st.status === 'done') { const z = residZ(c); st.cells.forEach((x, i) => { const r = st.g2.resid[i], zz = z ? z[i] : NaN, sc = isFinite(zz) ? Math.abs(zz) : Math.abs(r) / 4;
      if (sc >= 1.5) add({ area: 'Vol', idea: `${r > 0 ? 'Sell' : 'Buy'} ${x.ex}×${x.tn} ATM straddles`, why: `${ill ? '[illustrative vols] ' : ''}market ${r > 0 ? 'above' : 'below'} G2++ by ${Math.abs(r).toFixed(1)} bp${isFinite(zz) ? `, z ${zz.toFixed(1)}` : ''}`, score: ill ? sc / 3 : sc, link: 'volrv' }); });
    const h = histText(c) ? R.histCorr(histText(c), '2Y', '10Y', 63) : null; if (h) { const g = MDL.g2Corr(MDL.g2(st.P0, st.g2.p), 2, 10).corr, d = h.corr - g; if (Math.abs(d) >= 0.05) add({ area: 'Correlation', idea: `${d > 0 ? 'Sell' : 'Buy'} 2s10s CMS spread options`, why: `realised correlation ${(h.corr * 100).toFixed(0)}% vs implied ${(g * 100).toFixed(0)}%`, score: Math.abs(d) / 0.05, link: 'volrv' }); } }
  if (a && !a.error) mk.vol.expiries.forEach((e, i) => mk.vol.tenors.forEach((t, j) => { const L = R.tenorYears(R.tenor(t)), n = a.rv.reduce((b, r) => { const y = R.tenorYears(R.tenor(r.col) || { n: 0, u: 'Y' }); return !b || Math.abs(y - L) < Math.abs(b.y - L) ? { ...r, y } : b; }, null);
    if (n && i === 3) { const gap = mk.vol.atm[i][j] - n.m3; if (Math.abs(gap) >= 20) add({ area: 'Vol', idea: `${gap > 0 ? 'Sell' : 'Buy'} 1Y×${t} straddles (implied vs realised)`, why: `${ill ? '[illustrative vols] ' : ''}implied ${mk.vol.atm[i][j]} bp vs realised ${n.m3.toFixed(0)} bp (3 months, ${n.col})`, score: (ill ? 0.3 : 1) * Math.abs(gap) / 20, link: 'volrv' }); } }));
  try { const f = typeof FEED !== 'undefined' && FEED.latest ? R.meetingGaps(ev, (FEED.latest.meetings || []).filter(m => m.ccy === c)) : []; f.forEach(m => { if (m.gap !== null && isFinite(m.gap) && Math.abs(m.gap) >= 8) add({ area: 'Policy', idea: `${m.gap > 0 ? 'Receive' : 'Pay'} the OIS spanning the ${m.bank || c} meeting on ${m.date}`, why: `desk curve prices ${sBp(m.priced, 0)}, economists expect ${sBp(m.expectedBp, 0)}`, score: Math.abs(m.gap) / 8, link: 'calendar' }); }); } catch (e) { /* no feed */ }
  try { const cr = R.carryRoll(mkt, mk, {}); [...cr.pairs, ...cr.flies].filter(p => isFinite(p.total) && Math.abs(p.total) >= 3).forEach(p => add({ area: 'Carry', idea: p.total > 0 ? p.name : p.name.replace('receive belly', 'pay belly').replace('steepener', 'flattener'), why: `${p.total > 0 ? p.legs : 'the reverse of: ' + p.legs}; carry and roll ${sBp(Math.abs(p.total), 1)} over 3 months`, score: Math.abs(p.total) / 3, link: 'carry' })); } catch (e) { /* none */ }
  const tp = RVH[c + ':tp']; if (tp && Math.abs(tp.gap2) >= 25) add({ area: 'Term premium', idea: `${tp.gap2 > 0 ? 'Receive' : 'Pay'} 2Y forward rates`, why: `forward ${sBp(tp.gap2, 0)} against the fitted real-world path`, score: Math.abs(tp.gap2) / 25, link: 'rv' }); }

/* Platform export: add the model calibrations and model prices for the Python check */
function modelExport() { const out = {}; Object.entries(MS).forEach(([c, st]) => { if (st.status !== 'done') return; out[c] = { g2: st.g2.p, g2rms: st.g2.rmsBp, lmm: { p: st.lmm.p, T: st.G.base.T, d: st.G.base.d, q: st.G.q }, corrTarget: st.ct.target, cells: st.cells.map((x, i) => ({ ex: x.ex, tn: x.tn, T: x.T, mkt: x.mkt, g2: st.g2.model[i] })), book: st.bookRes || null }; }); return out; }

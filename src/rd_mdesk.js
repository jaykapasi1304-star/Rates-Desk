/* Rates Desk engine, part 7: the desk side of the term-structure models (rd_model.js). Turns the desk's curves, vol cube and
   trades into model inputs: calibration instruments, Bermudan / callable / CMS-spread specifications, implied correlations. */
(function (root) {
'use strict';
const E = root.RL, RD = root.RD, MD = root.MDL;
const { bach, yf, parseDate } = E;

/* P(0,t) on the desk's OIS curve at exactly the times a product needs */
function p0Tab(mkt, times) { const ts = [...new Set(times.filter(t => t > 1e-9).map(t => +t.toFixed(10)))].sort((a, b) => a - b); return { t: ts, df: ts.map(t => mkt.disc.df(t)) }; }
const specTimes = spec => { const s = []; spec.forEach(q => { ['a', 'b', 'd'].forEach(k => { if (q[k] != null) s.push(q[k]); }); }); return s; };
/* a desk swap as bond terms, receive float − pay fixed (same algebra as RD.swapAt): Σ (P(Ts)/P(Te) − 1 + a·b)·P(Tp) − K Σ a·P(Tp) */
function fltTerms(def, tOf, basis, from = -Infinity) { const sp = [];
  def.flt.forEach((p, j) => { if (p.s < from) return; const Ts = tOf(p.s), Te = tOf(p.e), Tp = tOf(p.pay);
    sp.push(Math.abs(Tp - Te) < 1e-12 ? { c: 1, a: Ts } : { c: 1, a: Ts, b: Te, d: Tp }); sp.push({ c: -1 + p.a * (basis ? basis[j] || 0 : 0), a: Tp }); });
  return sp; }
const annTerms = (def, tOf, from = -Infinity) => def.fix.filter(p => p.s >= from).map(p => ({ c: p.a, a: tOf(p.pay) }));
const swapTerms = (def, K, tOf, basis, from = -Infinity) => [...fltTerms(def, tOf, basis, from), ...annTerms(def, tOf, from).map(q => ({ c: -K * q.c, a: q.a }))];

/* ---------- calibration instruments from the vol cube ---------- */
function g2Cells(mkt, cube, o = {}) {
  const cfg = cube.cfg, val = mkt.val, tOf = d => (d - val) / 365, cells = [];
  cfg.expiries.forEach((ex, i) => cfg.tenors.forEach((tn, j) => {
    const L = RD.tenorYears(RD.tenor(tn)); if (o.maxTenor && L > o.maxTenor) return;
    const legs = RD.swaptionLegs(mkt, { expiry: ex, tenor: tn, index: 'OIS' }), T = tOf(legs.exp); if (T < 1 / 52) return;
    const sv = RD.swapValue(mkt, legs.def, 0), basis = RD.basisSpreads(mkt, legs.def), F = sv.par;
    cells.push({ i, j, ex, tn, T, L, F, A: sv.A, spec: swapTerms(legs.def, F, tOf, basis), mkt: cube.atmN(T, L), w: 1 }); }));
  return cells; }
const cellsP0 = (mkt, cells) => p0Tab(mkt, cells.flatMap(c => [c.T, ...specTimes(c.spec)]));
/* BGM grid: half-yearly periods from today on the OIS curve; fixed leg every q periods */
function lmmGrid(mkt, mk, years = 40) { const dl = 0.5, n = Math.round(years / dl), T = Array.from({ length: n + 1 }, (_, k) => k * dl), df = T.map(t => mkt.disc.df(t));
  const q = Math.max(1, Math.round((mk.ois.fixedMonths || 12) / 6)); return { base: { T, df, d: 0.02 }, q, dl }; }
function lmmCells(G, cube) { const cfg = cube.cfg, cells = [], n = G.base.T.length - 1;
  cfg.expiries.forEach((ex, a) => cfg.tenors.forEach((tn, b) => { const Te = RD.tenorYears(RD.tenor(ex)), L = RD.tenorYears(RD.tenor(tn)), i = Math.round(Te / G.dl), m = Math.round(L / G.dl);
    if (i < 1 || m % G.q !== 0 || i + m > n) return; cells.push({ a, b, ex, tn, i, j: i + m, q: G.q, T: G.base.T[i], L, mkt: cube.atmN(G.base.T[i], L), w: 1 }); }));
  return cells; }

/* ---------- Bermudan swaption: model inputs from the desk's own Bermudan set-up (dates, co-terminals, basis) ---------- */
function bermInputs(mkt, cube, B, G) {
  const tOf = B.tOf, basis = B.def.flt.map((q, j) => B.bOf(j)), last = Math.max(...B.def.fix.map(p => tOf(p.pay)), ...B.def.flt.map(p => tOf(p.pay)));
  const ex = B.ex.map(e => ({ t: e.t, spec: swapTerms(B.def, B.K, tOf, basis, e.s0) }));
  const hwCells = B.co.map(e => ({ T: e.t, spec: swapTerms(B.def, B.K, tOf, basis, e.s0), cp: B.cp, price: e.mkt }));
  const times = [last, ...ex.flatMap(e => [e.t, ...specTimes(e.spec)])], P0 = p0Tab(mkt, times);
  let lmm = null;
  if (G) { const dl = G.dl, ix = t => Math.round(t / dl), N = ix(tOf(B.def.fix[B.def.fix.length - 1].e)), n = G.base.T.length - 1;
    if (N <= n) { const exl = B.ex.map(e => { const q = Math.max(1, ix(tOf(e.s0))), c = new Map(), ann = [];
        const add = (m, v) => c.set(m, (c.get(m) || 0) + v);
        add(q, 1); add(N, -1);
        B.def.fix.forEach(p => { if (p.s < e.s0) return; const m = Math.min(n, Math.max(q, ix(tOf(p.pay)))); add(m, -B.K * p.a); ann.push([m, p.a]); });
        B.def.flt.forEach((p, j) => { if (p.s < e.s0 || !basis[j]) return; add(Math.min(n, Math.max(q, ix(tOf(p.pay)))), p.a * basis[j]); });
        return { q, c: [...c.entries()], ann }; });
      const cot = B.co.map(e => ({ i: Math.max(1, ix(tOf(e.s0))), j: N, q: G.q, mkt: cube.atmN(e.t, e.L) })).filter(c => (c.j - c.i) % c.q === 0 && c.j > c.i);
      lmm = { spec: { ex: exl, cp: B.cp }, cot }; } }
  return { P0, hwCells, pde: { ex, cp: B.cp, TN: last }, lmm, euroMax: Math.max(...B.co.map(e => e.mkt)) }; }

/* ---------- callable fixed-rate note: holder value = straight note (discounted at OIS + OAS) − issuer's Bermudan call ---------- */
function callableDef(mkt, cube, p) {
  const mk = mkt.mk, val = mkt.val, cal = mk.cal, tOf = d => (d - val) / 365, start = p.startDate || RD.addBD(val, mk.ois.spotLag, cal), uEnd = RD.addTU(start, RD.tenor(p.tenor || '10Y'));
  const fm = p.freqMonths || 6, per = RD.sched(start, uEnd, fm, 'MF', cal, 0), dc = p.dc || '30/360', cpn = (p.cpn || 0) / 100, oas = (p.oasBp || 0) / 1e4, cpx = (p.callPx ?? 100) / 100;
  const firstCall = RD.adj(RD.addTU(start, RD.tenor(p.firstEx || '2Y')), 'MF', cal);
  const flows = per.map((q, i) => ({ t: tOf(q.pay || q.e), amt: cpn * yf(dc, q.s, q.e) + (i === per.length - 1 ? 1 : 0), d: q.pay || q.e })).filter(f => f.t > 0);
  const calls = per.slice(0, -1).filter(q => q.e >= firstCall - 3 && q.e > val).map(q => ({ d: q.e, t: tOf(q.e) }));
  const straight = flows.reduce((s, f) => s + f.amt * mkt.disc.df(f.t) * Math.exp(-oas * f.t), 0);
  const ex = calls.map(c => ({ t: c.t, spec: [...flows.filter(f => f.t > c.t + 1e-9).map(f => ({ c: f.amt, a: f.t })), { c: -cpx, a: c.t }] }));
  /* calibration: co-terminal receiver swaptions struck at the coupon, one per call date (the issuer's call is a receiver on its own coupon) */
  const co = calls.map(c => { const s0 = RD.addBD(c.d, mk.ois.spotLag, cal), def = RD.swapDef(mk, s0, uEnd, 'OIS'), sv = RD.swapValue(mkt, def, 0), L = (uEnd - s0) / 365.25, vol = cube.volN(c.t, L, sv.par, cpn);
    return { T: c.t, L, spec: swapTerms(def, cpn, tOf, RD.basisSpreads(mkt, def)), cp: -1, price: sv.A * bach(sv.par, cpn, vol, c.t, -1), F: sv.par, vol }; }).filter(c => c.T > 1 / 365 && isFinite(c.price) && c.price > 0);
  const TN = flows.length ? flows[flows.length - 1].t : 1, times = [TN, ...ex.flatMap(e => [e.t, ...specTimes(e.spec)]), ...co.flatMap(c => [c.T, ...specTimes(c.spec)])];
  return { flows, calls, straight, pde: { ex, cp: 1, TN, oas }, co, P0: p0Tab(mkt, times), matured: !flows.length }; }
function callablePV(mkt, cube, p, o = {}) {
  const c = callableDef(mkt, cube, p), N = (p.notional || 1) * (p.long === false ? -1 : 1), a = p.a ?? 0.03;
  if (c.matured) return { pv: 0, matured: true, straight: 0, option: 0, co: [], pts: [] };
  let opt = 0, sig = null, fit = [];
  if (c.pde.ex.length && c.co.length) { const b = MD.hwtBoot(c.P0, a, c.co.map(q => ({ T: q.T, spec: q.spec, cp: q.cp, price: q.price })));
    sig = b.sig; fit = b.fit; const m = MD.hwt(c.P0, a, b.knots, b.sig); opt = MD.pdeBerm(m, c.pde, o.grid || { nx: 241, npy: 48 }).v; }
  return { pv: N * (c.straight - opt), straight: N * c.straight, option: -N * opt, unit: c.straight - opt, sig, fit, co: c.co, a, pts: c.co.map(q => [q.T, q.L]), def: c }; }

/* ---------- CMS spread option: desk mark with each CMS rate normal around its convexity-adjusted forward (RD.cmsLeg),
   joined by a correlation; the model panel adds G2++ (two factors) and Hull–White (one factor, perfectly correlated) ---------- */
function cmsSpreadNormal(mkt, cube, p) {
  const base = { index: p.index, startDate: p.startDate, tenor: p.tenor, freqMonths: p.freqMonths || 3, leg: 'swap', K: 0, notional: 1, long: true, a: p.a };
  const c1 = RD.cmsLeg(mkt, cube, { ...base, cmsTenor: p.cmsTenor || '10Y' }), c2 = RD.cmsLeg(mkt, cube, { ...base, cmsTenor: p.cmsTenor2 || '2Y' });
  const K = (p.K || 0) / 100, cp = p.isCap === false ? -1 : 1, rho = isFinite(p.corr) ? p.corr : 0.8, N = (p.notional || 1) * (p.long === false ? -1 : 1), L1 = RD.tenorYears(RD.tenor(p.cmsTenor || '10Y')), L2 = RD.tenorYears(RD.tenor(p.cmsTenor2 || '2Y'));
  let tot = 0; const rows = c1.rows.map((r1, i) => { const r2 = c2.rows[i], Pp = mkt.disc.dfD(r1.e), m = r1.adj - r2.adj;
    let u; if (!(r1.Tf > 1 / 365)) u = Math.max(cp * (r1.S0 - r2.S0 - K), 0); else { const v = Math.sqrt(Math.max(r1.vol * r1.vol + r2.vol * r2.vol - 2 * rho * r1.vol * r2.vol, 1e-12)); u = bach(m, K, v, r1.Tf, cp); }
    const pv = N * r1.acc * Pp * u; tot += pv; return { s: r1.s, e: r1.e, Tf: r1.Tf, acc: r1.acc, fwd: m, spreadVol: Math.sqrt(Math.max(r1.vol ** 2 + r2.vol ** 2 - 2 * rho * r1.vol * r2.vol, 0)), pv }; });
  return { pv: tot, rows, rho, pts: rows.filter(r => r.Tf > 0).flatMap(r => [[r.Tf, L1], [r.Tf, L2]]) }; }
function cmsSpreadSpec(mkt, p) { // per-period bond terms for the model quadrature
  const mk = mkt.mk, val = mkt.val, cal = mk.cal, tOf = d => (d - val) / 365, idx = p.index || 'OIS', spot = idx !== 'OIS' ? RD.termIdx(mk, idx).spotLag : mk.ois.spotLag;
  const start = p.startDate || RD.addBD(val, spot, cal), per = RD.sched(start, RD.addTU(start, RD.tenor(p.tenor || '5Y')), p.freqMonths || 3, 'MF', cal, 0), dc = idx === 'OIS' ? mk.ois.dc : RD.termIdx(mk, idx).dc;
  const out = [], times = [];
  per.forEach(q => { if (q.e <= val) return; const fix = RD.addBD(q.s, -spot, cal), Tf = Math.max(tOf(fix), 0), s0 = RD.addBD(Math.max(fix, val), spot, cal);
    const leg = ten => { const def = RD.swapDef(mk, s0, RD.addTU(s0, RD.tenor(ten)), idx), b = RD.basisSpreads(mkt, def); return { flt: fltTerms(def, tOf, b), ann: annTerms(def, tOf) }; };
    const s1 = leg(p.cmsTenor || '10Y'), s2 = leg(p.cmsTenor2 || '2Y'), row = { Tf, Tp: tOf(q.e), acc: yf(dc, q.s, q.e), s1, s2 };
    out.push(row); times.push(Tf, row.Tp, ...specTimes([...s1.flt, ...s1.ann, ...s2.flt, ...s2.ann])); });
  return { per: out, P0: p0Tab(mkt, times), K: (p.K || 0) / 100, cp: p.isCap === false ? -1 : 1, N: (p.notional || 1) * (p.long === false ? -1 : 1) }; }

/* ---------- caps under a model: forward-looking caplets fixing at the period start (term-rate convention) ---------- */
function capSpec(mkt, p) { const mk = mkt.mk, val = mkt.val, cal = mk.cal, tOf = d => (d - val) / 365, idx = p.index || 'OIS', fm = p.freqMonths || (idx === 'OIS' ? 3 : RD.termIdx(mk, idx).months);
  const start = p.startDate || RD.addBD(val, mk.ois.spotLag, cal), per = RD.sched(start, RD.addTU(start, RD.tenor(p.tenor || '5Y')), fm, 'MF', cal, 0), dc = idx === 'OIS' ? mk.ois.dc : RD.termIdx(mk, idx).dc;
  const K = (p.K || 0) / 100, cp = p.isCap === false ? -1 : 1, pr = mkt.proj(idx), rows = [];
  per.forEach(q => { const Ts = tOf(q.s), Te = tOf(q.e); if (Ts <= 1 / 365) return; const a = yf(dc, q.s, q.e), Fo = (mkt.disc.dfD(q.s) / mkt.disc.dfD(q.e) - 1) / a, Fp = (pr.dfD(q.s) / pr.dfD(q.e) - 1) / a, b = Fp - Fo;
    /* caplet a·(F − K)^+ at Te = (1 − (1 + a(K − b))·P(Ts,Te))^+ at Ts, i.e. a bond put */
    rows.push({ Ts, Te, a, F: Fp, spec: [{ c: 1, a: Ts }, { c: -(1 + a * (K - b)), a: Te }] }); });
  return { rows, K, cp, P0: p0Tab(mkt, rows.flatMap(r => [r.Ts, r.Te])) }; }

/* ---------- correlations: implied by a calibrated model, and historical from the pasted history ---------- */
function g2SwapSens(m, L, t = 1e-4) { // dS/dx, dS/dy for a spot-starting par swap with annual fixed payments, at time t
  const S = (x, y) => { let A = 0; for (let k = 1; k <= L; k++) A += m.P(t, t + k, x, y); return (1 - m.P(t, t + L, x, y)) / A; }, h = 1e-6;
  return { S: S(0, 0), sx: (S(h, 0) - S(-h, 0)) / (2 * h), sy: (S(0, h) - S(0, -h)) / (2 * h) }; }
function g2ImpliedCorr(m, L1, L2) { const a = g2SwapSens(m, L1), b = g2SwapSens(m, L2), s2 = m.sig * m.sig, e2 = m.eta * m.eta, c = m.rho * m.sig * m.eta;
  const cov = a.sx * b.sx * s2 + a.sy * b.sy * e2 + (a.sx * b.sy + a.sy * b.sx) * c, v1 = a.sx * a.sx * s2 + a.sy * a.sy * e2 + 2 * a.sx * a.sy * c, v2 = b.sx * b.sx * s2 + b.sy * b.sy * e2 + 2 * b.sx * b.sy * c;
  return { corr: cov / Math.sqrt(v1 * v2), vol1: Math.sqrt(v1), vol2: Math.sqrt(v2) }; }
function lmmImpliedCorr(L, q, L1, L2) { const dl = L.T[1] - L.T[0], w = Ly => { const j = Math.round(Ly / dl); let A = 0; for (let m = q; m <= j; m += q) A += (L.T[m] - L.T[m - q]) * L.df[m]; return Array.from({ length: j }, (_, k) => k === 0 ? 0 : L.del[k] * L.df[k + 1] / A * (L.F0[k] + L.d) * L.phi[k] * L.g(L.T[k])); }; // the first period is already fixed
  const a = w(L1), b = w(L2), cv = (x, y) => { let s = 0; x.forEach((u, k) => y.forEach((v, l) => { s += u * v * L.rho(k, l); })); return s; };
  return { corr: cv(a, b) / Math.sqrt(cv(a, a) * cv(b, b)), vol1: Math.sqrt(cv(a, a)), vol2: Math.sqrt(cv(b, b)) }; }
function histCorr(text, c1, c2, look = 252) { let h; try { h = RD.parseHistory(text); } catch (e) { return null; }
  const i = h.cols.indexOf(c1), j = h.cols.indexOf(c2); if (i < 0 || j < 0) return null;
  const X = h.X.filter(r => isFinite(r[i]) && isFinite(r[j])).slice(-(look + 1)); if (X.length < 30) return null;
  const a = [], b = []; for (let k = 1; k < X.length; k++) { a.push(X[k][i] - X[k - 1][i]); b.push(X[k][j] - X[k - 1][j]); }
  const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length; let sab = 0, saa = 0, sbb = 0;
  a.forEach((v, k) => { sab += (v - ma) * (b[k] - mb); saa += (v - ma) ** 2; sbb += (b[k] - mb) ** 2; });
  return { corr: sab / Math.sqrt(saa * sbb), n: a.length, vol1: Math.sqrt(saa / (a.length - 1) * 252) / 100, vol2: Math.sqrt(sbb / (a.length - 1) * 252) / 100 }; }

Object.assign(RD, { p0Tab, specTimes, fltTerms, annTerms, swapTerms, g2Cells, cellsP0, lmmGrid, lmmCells, bermInputs, callableDef, callablePV, cmsSpreadNormal, cmsSpreadSpec, capSpec, g2SwapSens, g2ImpliedCorr, lmmImpliedCorr, histCorr });
})(typeof window !== 'undefined' ? window : globalThis);

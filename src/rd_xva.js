/* Rates Desk engine, part 4: Hull–White Monte Carlo exposures, CVA / DVA / FVA / MVA, ISDA SIMM v2.9 interest-rate margin */
(function (root) {
'use strict';
const E = root.RL, RD = root.RD;
const { ncdf, ninv, rng, golden, bach } = E;

/* ---------- ISDA SIMM v2.9+2606 (effective 5 Dec 2026), interest-rate risk class ---------- */
const SIMM = {
  version: 'ISDA SIMM v2.9+2606 (calibrated to June 2026; effective 5 December 2026)',
  tenors: ['2w', '1m', '3m', '6m', '1y', '2y', '3y', '5y', '10y', '15y', '20y', '30y'], years: [14 / 365, 1 / 12, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 20, 30],
  rw: { regular: [100, 93, 83, 68, 60, 57, 54, 51, 49, 51, 54, 63], low: [21, 22, 12, 11, 15, 21, 23, 25, 26, 24, 26, 28], high: [306, 61, 56, 74, 92, 95, 96, 94, 99, 95, 97, 95] },
  rho: [[1, .72, .64, .53, .38, .28, .24, .20, .17, .15, .13, .11], [.72, 1, .82, .66, .48, .36, .31, .27, .22, .17, .15, .13], [.64, .82, 1, .89, .69, .55, .49, .43, .36, .30, .26, .25],
    [.53, .66, .89, 1, .85, .74, .67, .60, .52, .47, .44, .42], [.38, .48, .69, .85, 1, .95, .89, .82, .73, .68, .63, .61], [.28, .36, .55, .74, .95, 1, .96, .92, .84, .79, .74, .72],
    [.24, .31, .49, .67, .89, .96, 1, .97, .90, .85, .80, .78], [.20, .27, .43, .60, .82, .92, .97, 1, .96, .92, .88, .86], [.17, .22, .36, .52, .73, .84, .90, .96, 1, .98, .95, .95],
    [.15, .17, .30, .47, .68, .79, .85, .92, .98, 1, .98, .97], [.13, .15, .26, .44, .63, .74, .80, .88, .95, .98, 1, .99], [.11, .13, .25, .42, .61, .72, .78, .86, .95, .97, .99, 1]],
  phi: 0.972, gamma: 0.30, vrw: 0.17, hvr: 0.80,
  dT: { 'regular-well': 220e6, 'regular-less': 110e6, low: 370e6, high: 17e6 }, vT: { 'regular-well': 3800e6, 'regular-less': 540e6, low: 1100e6, high: 170e6 },
  source: 'ISDA SIMM Methodology v2.9+2606, public version (isda.org): IR delta risk weights, tenor correlations, sub-curve correlation 97.2%, inter-currency 30%, VRW 0.17, HVR 0.80, concentration thresholds.'
};
const rwGroup = g => g === 'high' ? 'high' : g === 'low' ? 'low' : 'regular';
function toVertices(pts) { // pts: [{years, s}] -> 12 vertex sensitivities (linear split)
  const Y = SIMM.years, out = new Array(12).fill(0);
  pts.forEach(({ years: y, s }) => { if (!isFinite(s) || !s) return; if (y <= Y[0]) { out[0] += s; return; } if (y >= Y[11]) { out[11] += s; return; }
    let i = 1; while (Y[i] < y) i++; const w = (Y[i] - y) / (Y[i] - Y[i - 1]); out[i - 1] += w * s; out[i] += (1 - w) * s; });
  return out; }
const subCurve = role => role === 'ois' ? 'OIS' : 'Libor';
/* sensitivities for a set of trade ids from a risk run; returns per-currency vertex vectors (USD) */
function simmInputs(rk, ids, markets) {
  const S = {}, idset = new Set(ids);
  for (const ccy of rk.ccys) { const mk = markets[ccy], fx = mk.fx, d = {}, v = new Array(12).fill(0), cv = new Array(12).fill(0);
    const byCurve = {}; rk.delta[ccy].forEach(r => { if (r.role === 'govt') return; let s = 0; for (const id in r.by) if (idset.has(id)) s += r.by[id]; if (!s) return;
      const sc = r.curve === (mk.curves.find(c => c.role === 'ois') || {}).id ? 'OIS' : 'Libor:' + r.curve; (byCurve[sc] = byCurve[sc] || []).push({ years: r.years, s: s / fx }); });
    for (const k in byCurve) d[k] = toVertices(byCurve[k]);
    const vg = rk.vega[ccy], cube = rk.base.cubes[ccy];
    if (vg && vg.gridByTrade) for (const id in vg.gridByTrade) { if (!idset.has(id)) continue; vg.gridByTrade[id].forEach((row, i) => row.forEach((x, j) => { if (!x) return;
      const T = cube.ex[i], sig = cube.cfg.atm[i][j], vr = sig * x / fx, w = toVertices([{ years: T, s: vr }]), sf = 0.5 * Math.min(1, 14 / (T * 365)), wc = toVertices([{ years: T, s: sf * vr }]);
      w.forEach((q, k) => { v[k] += q; }); wc.forEach((q, k) => { cv[k] += q; }); })); }
    if (Object.keys(d).length || v.some(Boolean)) S[ccy] = { group: mk.simm || 'high', delta: d, vega: v, curv: cv }; }
  return S; }
function simmIR(S) {
  const rho = SIMM.rho, res = { byCcy: {} }, Kd = [], Sd = [], CRs = [], Kv = [], Sv = [], VCRs = [], Kc = [], Sc = [], cvrAll = [];
  for (const ccy in S) { const x = S[ccy], RW = SIMM.rw[rwGroup(x.group)], Tb = SIMM.dT[x.group] || SIMM.dT.high, VT = SIMM.vT[x.group] || SIMM.vT.high;
    const subs = Object.keys(x.delta), net = subs.reduce((s, k) => s + x.delta[k].reduce((a, b) => a + b, 0), 0), CR = Math.max(1, Math.sqrt(Math.abs(net) / Tb));
    const WS = subs.map(k => x.delta[k].map((s, i) => RW[i] * s * CR));
    let K2 = 0; for (let a = 0; a < subs.length; a++) for (let b = 0; b < subs.length; b++) for (let k = 0; k < 12; k++) for (let l = 0; l < 12; l++) { const ph = a === b ? 1 : SIMM.phi; K2 += ph * rho[k][l] * WS[a][k] * WS[b][l]; }
    const K = Math.sqrt(Math.max(K2, 0)), sumWS = WS.flat().reduce((p, q) => p + q, 0), Sb = Math.max(Math.min(sumWS, K), -K);
    const vnet = x.vega.reduce((p, q) => p + q, 0), VCR = Math.max(1, Math.sqrt(Math.abs(vnet) / VT)), VR = x.vega.map(q => SIMM.vrw * q * VCR);
    let V2 = 0; for (let k = 0; k < 12; k++) for (let l = 0; l < 12; l++) V2 += rho[k][l] * VR[k] * VR[l];
    const KV = Math.sqrt(Math.max(V2, 0)), sv = VR.reduce((p, q) => p + q, 0), SV = Math.max(Math.min(sv, KV), -KV);
    let C2 = 0; for (let k = 0; k < 12; k++) for (let l = 0; l < 12; l++) C2 += rho[k][l] ** 2 * x.curv[k] * x.curv[l];
    const KC = Math.sqrt(Math.max(C2, 0)), sc = x.curv.reduce((p, q) => p + q, 0), SC = Math.max(Math.min(sc, KC), -KC);
    res.byCcy[ccy] = { CR, K, Sb, WS, subs, VCR, KV, KC, netDelta: net, vertices: x.delta, vega: x.vega };
    Kd.push(K); Sd.push(Sb); CRs.push(CR); Kv.push(KV); Sv.push(SV); VCRs.push(VCR); Kc.push(KC); Sc.push(SC); cvrAll.push(...x.curv); }
  const agg = (Ks, Ss, Rs, g2) => { let t = Ks.reduce((s, k) => s + k * k, 0); for (let b = 0; b < Ks.length; b++) for (let c = 0; c < Ks.length; c++) if (b !== c) { const g = Rs ? Math.min(Rs[b], Rs[c]) / Math.max(Rs[b], Rs[c]) : 1; t += (g2 ? SIMM.gamma ** 2 : SIMM.gamma) * g * Ss[b] * Ss[c]; } return Math.sqrt(Math.max(t, 0)); };
  res.delta = agg(Kd, Sd, CRs); res.vega = agg(Kv, Sv, VCRs);
  const sumC = cvrAll.reduce((a, b) => a + b, 0), sumA = cvrAll.reduce((a, b) => a + Math.abs(b), 0), th = sumA > 0 ? Math.min(sumC / sumA, 0) : 0, z = ninv(0.995), lam = (z * z - 1) * (1 + th) - th;
  res.curvature = Math.max(sumC + lam * agg(Kc, Sc, null, true), 0) / (SIMM.hvr * SIMM.hvr);
  res.total = res.delta + res.vega + res.curvature; res.lambda = lam; return res; }

/* ---------- Hull–White Monte Carlo exposure for one single-currency netting set ---------- */
function calibHW(mkt, cube, a = 0.03) { // constant sigma fitted to ATM swaptions 2Yx5Y, 5Yx5Y, 10Yx10Y
  const pts = [['2Y', '5Y'], ['5Y', '5Y'], ['10Y', '10Y']], tOf = d => (d - mkt.val) / 365;
  const set = pts.map(([e, t]) => { const L = RD.swaptionLegs(mkt, { index: 'OIS', expiry: e, tenor: t }), sv = RD.swapValue(mkt, L.def, 0), T = tOf(L.exp), vol = cube.atmN(T, RD.tenorYears(RD.tenor(t)));
    return { L, T, F: sv.par, A: sv.A, mkt: sv.A * bach(sv.par, sv.par, vol, T, 1), s0: L.start }; });
  const f = ls => { const m = RD.hw(mkt.disc, a, Math.exp(ls)); return set.reduce((s, x) => s + (m.european(x.T, y => RD.swapAt(m, x.L.def, x.T, y, x.F, tOf, () => 0, x.s0), 1) / x.mkt - 1) ** 2, 0); };
  return Math.exp(golden(f, Math.log(2e-4), Math.log(0.05), 1e-6)); }
function gridDates(val, end) { const out = []; let d = val;
  const step = t => t < 1 ? 1 : t < 5 ? 3 : t < 10 ? 6 : 12;
  for (let k = 0; k < 400; k++) { const t = (d - val) / 365, nd = E.addMonths(d, step(t)); if (nd > end) break; out.push(nd); d = nd; }
  if (!out.length || out[out.length - 1] < end) out.push(end); return out; }
function exposure(book, ev, set, opt = {}) {
  const ccy = set.ccy, mk = ev.mk[ccy], mkt = ev.mkts[ccy], cube = ev.cubes[ccy], val = ev.val, tOf = d => (d - val) / 365;
  const a = opt.a ?? 0.03, sigma = opt.sigma || calibHW(mkt, cube, a), m = RD.hw(mkt.disc, a, sigma), notes = new Set();
  const trades = book.filter(t => t.cpty === set.cpty && t.ccy === ccy && t.status !== 'terminated'), items = [];
  let end = val + 1;
  for (const tr of trades) { const r = RD.resolve(tr, mk);
    if (tr.type === 'swap') { const uEnd = tr.endDate ? E.parseDate(tr.endDate) : RD.addTU(r.start, RD.tenor(tr.tenor)), def = RD.swapDef(mk, r.start, uEnd, r.idx, tr.conv), b = RD.basisSpreads(mkt, def, ev.fixings);
      items.push({ tr, kind: 'swap', def, b, sg: tr.payFixed ? 1 : -1, K: tr.K / 100, N: +tr.notional, end: def.flt[def.flt.length - 1].pay }); }
    else if (tr.type === 'swaption') { const exp = RD.adj(RD.addTU(r.td, RD.tenor(tr.expiry)), 'MF', r.cal), L = RD.swaptionLegs(mkt, { index: r.idx, expDate: exp, tenor: tr.tenor, conv: tr.conv }), b = RD.basisSpreads(mkt, L.def, ev.fixings), cash = tr.settle === 'ccp' || tr.settle === 'pycu';
      if (cash) notes.add(`${tr.id}: cash-settled, so exposure ends at the settlement date${tr.settle === 'pycu' ? ' (the Par Yield Curve annuity is simulated as the OIS annuity)' : ''}`);
      const sv = RD.swapValue(mkt, L.def, 0), K = tr.K === 'ATM' || !isFinite(+tr.K) ? sv.par : tr.K / 100;
      items.push({ tr, kind: 'swaption', def: L.def, b, exp, Texp: tOf(exp), cp: tr.payer ? 1 : -1, K, N: +tr.notional * (tr.long === false ? -1 : 1), end: cash ? L.start : L.def.flt[L.def.flt.length - 1].pay, s0: L.start }); }
    else if (tr.type === 'bermudan') { const B = RD.bermudan(mkt, cube, { index: r.idx, startDate: r.sp, firstEx: tr.firstEx, tenor: tr.tenor, K: tr.K, payer: tr.payer, notional: 1, a, sigma, steps: 48, keep: true });
      items.push({ tr, kind: 'bermudan', B, def: B.def, b: B.def.flt.map((q, j) => B.bOf(j)), cp: B.cp, K: B.K, N: +tr.notional * (tr.long === false ? -1 : 1), end: B.def.flt[B.def.flt.length - 1].pay }); }
    else if (tr.type === 'cap') { const uEnd = RD.addTU(r.start, RD.tenor(tr.tenor)), fm = tr.freqMonths || 3, dc = r.idx === 'OIS' ? mk.ois.dc : RD.termIdx(mk, r.idx).dc;
      const per = RD.sched(r.start, uEnd, fm, 'MF', r.cal, 0).map(p => ({ ...p, a: E.yf(dc, p.s, p.e) }));
      items.push({ tr, kind: 'cap', per, cp: tr.isCap ? 1 : -1, K: tr.K / 100, N: +tr.notional * (tr.long === false ? -1 : 1), end: per[per.length - 1].e }); notes.add('caps are revalued in the Hull–White model, so their t = 0 model value differs from the flat-vol book price'); }
    else if (tr.type === 'fra') { const f = RD.fraDates(tr, mk); if (f.S > val) { const R0 = RD.fraRate(mkt, tr, f, ev.fixings, null).rate, Ts = tOf(f.S), Te = tOf(f.E);
        const b = R0 - (mkt.disc.dfD(f.S) / mkt.disc.dfD(f.E) - 1) / f.tau; // deterministic spread of the FRA rate over the OIS forward
        items.push({ tr, kind: 'fra', f, b, Ts, Te, sg: tr.payFixed ? 1 : -1, K: isFinite(+tr.K) && tr.K !== '' ? tr.K / 100 : R0, yld: tr.settle === 'yield', N: +tr.notional, end: f.S }); } }
    else notes.add(`${tr.id} (${tr.type}) not simulated: no exposure model for this type yet`);
    if (items.length) end = Math.max(end, items[items.length - 1].end); }
  if (!items.length) return null;
  const dates = gridDates(val, end), mpor = set.mpor || 10, useVM = set.csa === 'vm' || set.csa === 'vm+im';
  const evalDates = [...new Set([...dates, ...(useVM ? dates.map(d => Math.max(val, d - mpor)) : []), ...items.filter(i => i.exp).map(i => i.exp), ...items.filter(i => i.B).flatMap(i => i.B.ex.map(e => e.date))])].filter(d => d > val).sort((x, y) => x - y);
  const ts = evalDates.map(tOf), nT = ts.length, nP = Math.max(2, (opt.paths || 2000) >> 1) * 2;
  /* exact joint simulation of x(t) and I(t) = integral of x */
  const R = rng(opt.seed || 7), X = [], DF = [];
  const steps = ts.map((t, k) => { const dt = t - (k ? ts[k - 1] : 0), e = Math.exp(-a * dt), Bd = (1 - e) / a, v1 = sigma * sigma * (1 - e * e) / (2 * a), v2 = sigma * sigma / (a * a) * (dt - 2 * Bd + (1 - e * e) / (2 * a)), c12 = sigma * sigma / (2 * a * a) * (1 - e) ** 2;
    const s1 = Math.sqrt(v1), r = c12 / Math.sqrt(v1 * v2); return { e, Bd, s1, s2: Math.sqrt(v2), r: Math.max(-1, Math.min(1, r)) }; });
  const Vt = t => sigma * sigma / (a * a) * (t + 2 / a * Math.exp(-a * t) - 1 / (2 * a) * Math.exp(-2 * a * t) - 3 / (2 * a));
  for (let p = 0; p < nP / 2; p++) { const zs = ts.map(() => [R.n(), R.n()]);
    for (const sg of [1, -1]) { let x = 0, I = 0; const xr = [], dr = [];
      ts.forEach((t, k) => { const s = steps[k], z1 = sg * zs[k][0], z2 = sg * (s.r * zs[k][0] + Math.sqrt(1 - s.r * s.r) * zs[k][1]); I += x * s.Bd + s.s2 * z2; x = x * s.e + s.s1 * z1; xr.push(x); dr.push(mkt.disc.df(t) * Math.exp(-0.5 * Vt(t) - I)); });
      X.push(xr); DF.push(dr); } }
  /* value functions per eval date: tabulate on an x grid then interpolate */
  const xg = k => { const sd = Math.sqrt(m.varX(ts[k])) || 1e-6; return Array.from({ length: 41 }, (_, i) => -6 * sd + 12 * sd * i / 40); };
  const lin = (xs, ys, x) => { if (x <= xs[0]) return ys[0] + (ys[1] - ys[0]) / (xs[1] - xs[0]) * (x - xs[0]); const n = xs.length - 1; if (x >= xs[n]) return ys[n] + (ys[n] - ys[n - 1]) / (xs[n] - xs[n - 1]) * (x - xs[n]);
    const i = Math.min(n, Math.max(1, Math.ceil((x - xs[0]) / (xs[1] - xs[0])))); const w = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] * (1 - w) + ys[i] * w; };
  const swapAtFwd = (it, t, x, from) => { // carries the accrued part of a running period with today's forwards
    let v = 0; it.def.flt.forEach((p, j) => { if (from && p.s < from) return; const Ts = tOf(p.s), Te = tOf(p.e), Tp = tOf(p.pay); if (Tp <= t) return;
      const Ps = Ts > t ? m.P(t, Ts, x) : mkt.disc.df(Ts) / mkt.disc.df(t); v += (Ps / m.P(t, Te, x) - 1 + p.a * it.b[j]) * m.P(t, Tp, x); });
    it.def.fix.forEach(p => { if (from && p.s < from) return; const Tp = tOf(p.pay); if (Tp <= t) return; v -= it.K * p.a * m.P(t, Tp, x); }); return v; };
  const condEuro = (it, t, x0, T0) => { // value at t of the European exercise at T0, conditional on x(t) = x0
    const sdc = Math.sqrt(sigma * sigma * (1 - Math.exp(-2 * a * (T0 - t))) / (2 * a)), MT = sigma * sigma / (a * a) * (1 - Math.exp(-a * (T0 - t))) - sigma * sigma / (2 * a * a) * (Math.exp(-a * (T0 - T0)) - Math.exp(-a * (T0 + T0 - 2 * t)));
    const mu = x0 * Math.exp(-a * (T0 - t)) - MT, f = y => { const v = it.cp * swapAtFwd(it, T0, y, it.s0); return v > 0 ? v * Math.exp(-0.5 * ((y - mu) / sdc) ** 2) / (sdc * 2.5066282746310002) : 0; };
    return m.P(t, T0, x0) * RD.integ(f, mu - 7 * sdc, mu + 7 * sdc, 48); };
  const fraAt = (it, t, x) => { if (t >= it.Ts) return 0; const Ps = m.P(t, it.Ts, x), F = (Ps / m.P(t, it.Te, x) - 1) / it.f.tau + it.b; return it.sg * Ps * RD.fraUnit(F, it.K, it.f, it.yld); };
  const V = [...Array(nP)].map(() => new Float64Array(nT)), exercised = items.map(() => new Int32Array(nP));
  items.forEach((it, ii) => {
    let bermTab = null; if (it.kind === 'bermudan') bermTab = bermValueFn(it.B);
    ts.forEach((t, k) => { const d = evalDates[k]; if (d >= it.end) return;
      const xs = xg(k); let ys = null;
      if (it.kind === 'swap') { ys = xs.map(x => it.sg * swapAtFwd(it, t, x)); }
      else if (it.kind === 'swaption' && d < it.exp) ys = xs.map(x => condEuro(it, t, x, it.Texp));
      else if (it.kind === 'bermudan') ys = xs.map(x => bermTab.value(t, x));
      else if (it.kind === 'fra') ys = xs.map(x => fraAt(it, t, x));
      else if (it.kind === 'cap') ys = xs.map(x => it.per.reduce((s, p) => { const Ts = tOf(p.s), Te = tOf(p.e); if (Te <= t) return s; if (Ts <= t) return s + Math.max(it.cp * ((mkt.disc.df(Ts) / mkt.disc.df(Te) - 1) / p.a - it.K), 0) * p.a * m.P(t, Te, x);
          const X = 1 / (1 + it.K * p.a), sp = sigma * (1 - Math.exp(-a * (Te - Ts))) / a * Math.sqrt((1 - Math.exp(-2 * a * (Ts - t))) / (2 * a)), PS = m.P(t, Ts, x), PE = m.P(t, Te, x), h = Math.log(PE / (X * PS)) / sp + sp / 2;
          const zb = it.cp > 0 ? X * PS * ncdf(-h + sp) - PE * ncdf(-h) : PE * ncdf(h) - X * PS * ncdf(h - sp); return s + zb / X; }, 0));
      for (let p = 0; p < nP; p++) { const x = X[p][k]; let v;
        if (it.kind === 'swaption' && d >= it.exp) { if (d === it.exp) exercised[ii][p] = it.cp * swapAtFwd(it, t, x, it.s0) > 0 ? 1 : 0; v = exercised[ii][p] ? it.cp * swapAtFwd(it, t, x, it.s0) : 0; }
        else if (it.kind === 'bermudan') { if (!exercised[ii][p]) { const ex = bermTab.exAt(t, x); if (ex) exercised[ii][p] = ex; } v = exercised[ii][p] ? it.cp * swapAtFwd(it, t, x, bermTab.from(exercised[ii][p])) : lin(xs, ys, x); }
        else v = lin(xs, ys, x);
        V[p][k] += it.N * v; } }); });
  /* collateral and exposure profiles */
  const lagIdx = dates.map(d => evalDates.indexOf(Math.max(val, d - mpor))), di = dates.map(d => evalDates.indexOf(d));
  const prof = dates.map((d, q) => { const k = di[q], Es = [], ee = [0, 0], ne = [0, 0];
    for (let p = 0; p < nP; p++) { let v = V[p][k], c = 0;
      if (useVM) { const vl = lagIdx[q] >= 0 ? V[p][lagIdx[q]] : 0; const th = set.th || 0; c = vl > th ? vl - th : vl < -th ? vl + th : 0; if (Math.abs(c) < (set.mta || 0)) c = 0; }
      const e = v - c; Es.push(e); if (e > 0) { ee[0] += e; ee[1] += e * DF[p][k]; } else { ne[0] += e; ne[1] += e * DF[p][k]; } }
    Es.sort((x, y) => x - y); const q95 = Es[Math.floor(0.95 * nP)], q99 = Es[Math.floor(0.99 * nP)];
    return { d, t: tOf(d), EE: ee[0] / nP, EEd: ee[1] / nP, NEE: ne[0] / nP, NEEd: ne[1] / nP, PFE95: Math.max(q95, 0), PFE99: Math.max(q99, 0) }; });
  if (opt.check && items.length === 1 && items[0].kind === 'swap') { const it = items[0]; prof.forEach(r => { r.EEdA = r.t > 0 && r.t < tOf(it.end) ? Math.abs(it.N) * m.european(r.t, x => swapAtFwd(it, r.t, x), it.sg * Math.sign(it.N)) : 0; }); }
  const mart = opt.check ? [2, 5, 10].map(T => { let s0 = 0; const k = Math.min(nT - 1, ts.findIndex(t => t >= T * 0.5)); for (let p = 0; p < nP; p++) s0 += DF[p][k] * m.P(ts[k], T, X[p][k]); return { t: ts[k], T, mc: s0 / nP, P0: mkt.disc.df(T) }; }) : null;
  const v0 = items.reduce((s, it) => s + it.N * (it.kind === 'swap' ? it.sg * swapAtFwd(it, 0, 0) : it.kind === 'swaption' ? condEuro(it, 0, 0, it.Texp) : it.kind === 'bermudan' ? bermValueFn(it.B).value(0, 0) : it.kind === 'fra' ? fraAt(it, 0, 0) : 0), 0);
  return { ccy, cpty: set.cpty, a, sigma, paths: nP, prof, mart, items: items.map(i => i.tr.id), v0, notes: [...notes], dates, model: m }; }
function bermValueFn(B) { // value function of the Bermudan from its tree (stored rollback), plus exercise decisions
  const tr = B.tree, cp = B.cp, m = B.model, vals = [], exv = new Map();
  let Vn = null; const exStep = new Map(B.ex.map(e => [tr.step(e.t), e]));
  for (let i = tr.N; i >= 0; i--) { const cur = Vn ? tr.roll(i, Vn) : new Array(tr.W(i)).fill(0), e = exStep.get(i);
    if (e) { const ev = []; for (let n = 0; n < cur.length; n++) { const v = cp * RD.swapAt(m, B.def, tr.grid[i], tr.x(i, n), B.K, B.tOf, B.bOf, e.s0); ev.push(v); if (v > cur[n]) cur[n] = v; } exv.set(i, { e, ev, cont: cur.slice() }); }
    vals[i] = cur; Vn = cur; }
  const at = (i, x) => { const xs0 = tr.x(i, 0), dx = tr.dx[i] || 1, arr = vals[i]; if (arr.length === 1) return arr[0]; let u = (x - xs0) / dx; u = Math.max(0, Math.min(arr.length - 1.000001, u)); const j = Math.floor(u), w = u - j; return arr[j] * (1 - w) + arr[j + 1] * w; };
  return { value: (t, x) => at(tr.step(t), x),
    exAt: (t, x) => { const i = tr.step(t); const r = exv.get(i); if (!r || Math.abs(tr.grid[i] - t) > 1e-6) return 0; const v = cp * RD.swapAt(m, B.def, t, x, B.K, B.tOf, B.bOf, r.e.s0); return v > 0 && v >= at(i, x) - 1e-12 ? r.e.s0 : 0; },
    from: s0 => s0 }; }

/* ---------- XVA from exposure profiles ---------- */
function xvaFromProfile(X, cp, own, imProfile) {
  const lc = (cp.cdsBp || 0) / 1e4 / Math.max(1 - (cp.rec ?? 0.4), 1e-6), lo = (own.cdsBp || 0) / 1e4 / Math.max(1 - (own.rec ?? 0.4), 1e-6), sf = (own.fundBp || 0) / 1e4;
  let cva = 0, dva = 0, fca = 0, fba = 0, mva = 0, tp = 0;
  X.prof.forEach((r, i) => { const t = r.t, dt = t - tp, Sc0 = Math.exp(-lc * tp), Sc1 = Math.exp(-lc * t), So0 = Math.exp(-lo * tp), So1 = Math.exp(-lo * t);
    cva += (1 - (cp.rec ?? 0.4)) * r.EEd * So1 * (Sc0 - Sc1); dva += (1 - (own.rec ?? 0.4)) * -r.NEEd * Sc1 * (So0 - So1);
    fca += sf * r.EEd * Sc1 * So1 * dt; fba += sf * -r.NEEd * Sc1 * So1 * dt; if (imProfile) mva += sf * imProfile(t) * X.model.curve.df(t) * Sc1 * So1 * dt; tp = t; });
  const epe1 = X.prof.filter(r => r.t <= 1.0001); let eepe = 0, run = 0, tq = 0; epe1.forEach(r => { run = Math.max(run, r.EE); eepe += run * (r.t - tq); tq = r.t; });
  return { cva: -cva, dva, fca: -fca, fba, mva: -mva, total: -cva + dva - fca + fba - mva, eepe: tq > 0 ? eepe / tq : 0, peakPFE: Math.max(...X.prof.map(r => r.PFE95)) }; }

Object.assign(RD, { SIMM, toVertices, simmInputs, simmIR, calibHW, gridDates, exposure, xvaFromProfile, bermValueFn });
})(typeof window !== 'undefined' ? window : globalThis);

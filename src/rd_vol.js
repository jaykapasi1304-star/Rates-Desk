/* Rates Desk engine, part 2: swaps on a built market, SABR vol cube, Hull–White analytics and tree, Bermudan swaptions, CMS (linear TSR) */
(function (root) {
'use strict';
const E = root.RL, RD = root.RD;
const { brent, solveBracket, golden, nelderMead, ncdf, bach, yf, iso } = E;
const npdf = x => Math.exp(-0.5 * x * x) / 2.5066282746310002;
const QL_EPS = 2.220446049250313e-16;

/* ---------- Gauss–Legendre nodes on [-1,1] ---------- */
const GLC = {};
function gl(n) { if (GLC[n]) return GLC[n]; const x = new Array(n), w = new Array(n);
  for (let i = 0; i < Math.ceil(n / 2); i++) { let z = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), pp;
    for (let it = 0; it < 100; it++) { let p1 = 1, p2 = 0; for (let j = 1; j <= n; j++) { const p3 = p2; p2 = p1; p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j; } pp = n * (z * p1 - p2) / (z * z - 1); const z1 = z; z = z1 - p1 / pp; if (Math.abs(z - z1) < 1e-15) break; }
    x[i] = -z; x[n - 1 - i] = z; w[i] = w[n - 1 - i] = 2 / ((1 - z * z) * pp * pp); }
  return (GLC[n] = { x, w }); }
function integ(f, a, b, n = 64) { if (!(b > a)) return 0; const { x, w } = gl(n), h = (b - a) / 2, m = (a + b) / 2; let s = 0; for (let i = 0; i < n; i++) s += w[i] * f(m + h * x[i]); return s * h; }

/* ---------- SABR (Hagan et al. 2002; same expansions as QuantLib's sabr.cpp) ---------- */
function sabrLN(K, F, T, a, b, nu, rho, sh = 0) {
  const f = F + sh, k = K + sh; if (!(f > 0 && k > 0)) return NaN;
  const omb = 1 - b, A = Math.pow(f * k, omb), sA = Math.sqrt(A);
  const lm = Math.abs(f - k) > 1e-12 * k ? Math.log(f / k) : (() => { const e = (f - k) / k; return e - 0.5 * e * e; })();
  const z = nu / a * sA * lm, B = 1 - 2 * rho * z + z * z, C = omb * omb * lm * lm, xx = Math.log((Math.sqrt(B) + z - rho) / (1 - rho));
  const D = sA * (1 + C / 24 + C * C / 1920), d = 1 + T * (omb * omb * a * a / (24 * A) + 0.25 * rho * b * nu * a / sA + (2 - 3 * rho * rho) * nu * nu / 24);
  const mult = Math.abs(z * z) > QL_EPS * 10 ? z / xx : 1 - 0.5 * rho * z - (3 * rho * rho - 2) * z * z / 12;
  return a / D * mult * d; }
function sabrN(K, F, T, a, b, nu, rho, sh = 0) {
  const f = F + sh, k = K + sh; if (!(f > 0 && k > 0)) return NaN;
  const omb = 1 - b, A = Math.pow(f * k, omb), sA = Math.sqrt(A);
  const lm = Math.abs(f - k) > 1e-12 * k ? Math.log(f / k) : (() => { const e = (f - k) / k; return e - 0.5 * e * e; })();
  const z = nu / a * sA * lm, B = 1 - 2 * rho * z + z * z, C = omb * omb * lm * lm, D = lm * lm, xx = Math.log((Math.sqrt(B) + z - rho) / (1 - rho));
  const E1 = 1 + D / 24 + D * D / 1920, E2 = 1 + C / 24 + C * C / 1920;
  const d = 1 + T * (-b * (2 - b) * a * a / (24 * A) + 0.25 * rho * b * nu * a / sA + (2 - 3 * rho * rho) * nu * nu / 24);
  const mult = Math.abs(z * z) > QL_EPS * 10 ? z / xx : 1 - 0.5 * rho * z - (3 * rho * rho - 2) * z * z / 12;
  return a * Math.pow(f * k, b / 2) * (E1 / E2) * mult * d; }
function sabrAlpha(atmN, F, T, b, nu, rho, sh) { // alpha that reproduces the ATM normal vol
  const g = a => sabrN(F, F, T, a, b, nu, rho, sh) - atmN, a0 = atmN / Math.pow(F + sh, b);
  let x = solveBracket(g, a0 * 0.5, a0 * 1.5); if (!isFinite(x)) x = brent(g, 1e-8, a0 * 5); return x; }
function sabrFit(F, T, strikes, volsN, b, sh, atmN) { // calibrate rho, nu with alpha pinned to ATM; vols are normal (decimal)
  const pts = strikes.map((K, i) => [K, volsN[i]]).filter(([K, v]) => K + sh > 1e-6 && isFinite(v));
  const obj = ([u, w]) => { const rho = Math.tanh(u), nu = Math.exp(w), a = sabrAlpha(atmN, F, T, b, nu, rho, sh); if (!isFinite(a)) return 1e9;
    return pts.reduce((s, [K, v]) => { const m = sabrN(K, F, T, a, b, nu, rho, sh); return s + (isFinite(m) ? (m - v) ** 2 : 1e-4); }, 0); };
  let best = null; for (const u0 of [-0.3, 0, 0.3]) for (const w0 of [Math.log(0.2), Math.log(0.5)]) { const r = nelderMead(obj, [u0, w0], 0.2, 800, 1e-20); if (!best || r.f < best.f) best = r; }
  const rho = Math.tanh(best.x[0]), nu = Math.exp(best.x[1]), alpha = sabrAlpha(atmN, F, T, b, nu, rho, sh);
  return { alpha, rho, nu, beta: b, shift: sh, rmseBp: Math.sqrt(best.f / pts.length) * 1e4, n: pts.length }; }

/* ---------- vol cube: ATM normal matrix + SABR rho/nu grid (+ per-cell overrides) ---------- */
const ty = s => RD.tenorYears(RD.tenor(s));
function interp1(xs, ys, x) { if (x <= xs[0]) return ys[0]; const n = xs.length - 1; if (x >= xs[n]) return ys[n]; let i = 1; while (xs[i] < x) i++; const w = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] * (1 - w) + ys[i] * w; }
function interp2(xs, ys, Z, x, y) { const row = Z.map(r => interp1(ys, r, y)); return interp1(xs, row, x); }
function makeCube(cfg, bump) { // bump: {i, j, bp} on an ATM cell or {all: bp}; or {rel: x}
  const ex = cfg.expiries.map(ty), te = cfg.tenors.map(ty);
  const atm = cfg.atm.map((r, i) => r.map((v, j) => { let x = v; if (bump) { if (bump.all) x += bump.all; if (bump.rel) x *= 1 + bump.rel; if (bump.i === i && bump.j === j) x += bump.bp; } return x / 1e4; }));
  const sg = cfg.sabr, sx = sg.exp.map(ty), sy = sg.ten.map(ty), cache = new Map();
  const cube = {
    cfg, ex, te,
    atmN: (T, L) => interp2(ex, te, atm, Math.max(T, 1e-6), L),
    params(T, L) { const key = cfg.expiries.findIndex(e => Math.abs(ty(e) - T) < 1e-9) + '|' + cfg.tenors.findIndex(t => Math.abs(ty(t) - L) < 1e-9);
      const ov = cfg.overrides && Object.entries(cfg.overrides).find(([k]) => { const [e, t] = k.split('|'); return Math.abs(ty(e) - T) < 0.02 && Math.abs(ty(t) - L) < 0.02; });
      if (ov) return { rho: ov[1].rho, nu: ov[1].nu, override: ov[0] }; void key;
      return { rho: interp2(sx, sy, sg.rho, T, L), nu: interp2(sx, sy, sg.nu, T, L) }; },
    volN(T, L, F, K) { // normal vol (decimal) at strike K for a swaption expiring in T years on an L-year swap with forward F
      T = Math.max(T, 1 / 365); const atmN = cube.atmN(T, L); if (Math.abs(K - F) < 1e-12) return atmN;
      const k = T.toFixed(6) + '|' + L.toFixed(4) + '|' + F.toFixed(10); let s = cache.get(k);
      if (!s) { const p = cube.params(T, L); s = { ...p, alpha: sabrAlpha(atmN, F, T, cfg.beta, p.nu, p.rho, cfg.shift) }; cache.set(k, s); }
      const v = sabrN(K, F, T, s.alpha, cfg.beta, s.nu, s.rho, cfg.shift); return isFinite(v) ? v : atmN; },
    sabrAt(T, L, F) { const p = cube.params(T, L), atmN = cube.atmN(T, L); return { ...p, atmN, alpha: sabrAlpha(atmN, F, T, cfg.beta, p.nu, p.rho, cfg.shift), beta: cfg.beta, shift: cfg.shift }; }
  };
  return cube;
}
function density(cube, T, L, F) { // risk-neutral density of the swap rate implied by the smile (annuity measure); negative values = arbitrage
  const s = cube.atmN(T, L) * Math.sqrt(T), lo = Math.max(F - 5 * s, -cube.cfg.shift + 1e-4), hi = F + 6 * s, n = 120, h = (hi - lo) / n, out = [];
  const C = K => bach(F, K, cube.volN(T, L, F, K), T, 1);
  for (let i = 1; i < n; i++) { const K = lo + i * h; out.push([K, (C(K + h) - 2 * C(K) + C(K - h)) / (h * h)]); }
  return out; }

/* ---------- swaps on a built market (with past fixings) ---------- */
/* trade-level conventions, named as in the 2021 ISDA Definitions: leg periods and Day Count Fraction (§4.6), Delayed Payment, Business Day Convention,
   Overnight Rate Compounding / Averaging Method (§7.3, §7.4) with Lookback, Observation Period Shift or Lockout days (five if not specified), Rounding (§4.8) */
const ON_METHODS = [['comp', 'OIS Compounding'], ['lookback', 'with Lookback'], ['shift', 'with Observation Period Shift'], ['lockout', 'with Lockout']];
function legConv(mk, index, c) {
  c = c || {}; const o = mk.ois, ti = index && index !== 'OIS' ? RD.termIdx(mk, index) : null, num = x => (x === undefined || x === null || x === '' || !isFinite(+x)) ? undefined : +x;
  const on = ti ? 'comp' : (ON_METHODS.some(m => m[0] === c.on) ? c.on : 'comp');
  return { fixM: num(c.fixM), fltM: ti ? undefined : num(c.fltM), fixDC: c.fixDC || (ti ? ti.irsFixedDC : o.fixedDC), payLag: num(c.payLag) ?? (ti ? 0 : o.payLag), bdc: c.bdc || (ti ? 'MF' : o.bdc),
    on, avg: !ti && !!c.avg, L: on === 'comp' ? 0 : Math.max(0, Math.round(num(c.L) ?? 5)), round: !!c.round, stub: ti ? (c.stub === 'curve' ? 'curve' : 'interp') : undefined }; }
function convText(C, mk) { if (!C) return ''; const parts = [];
  if (C.on !== 'comp' || C.avg) parts.push(`${C.avg ? 'averaging' : 'compounding'}${C.on !== 'comp' ? ` with ${C.on === 'shift' ? 'observation shift' : C.on} ${C.L}D` : ''}`);
  if (C.round) parts.push('ISDA rounding'); return parts.join(', '); }
function swapDef(mk, start, uEnd, index, conv) {
  const cal = mk.cal, C = legConv(mk, index, conv);
  if (!index || index === 'OIS') { const o = mk.ois, bullet = !C.fixM && (uEnd - start) / 30.4375 <= o.bulletMonths + 0.5, fm = C.fixM || (bullet ? 12 : o.fixedMonths);
    const fper = C.fixM ? RD.sched(start, uEnd, C.fixM, C.bdc, cal, C.payLag) : RD.legPeriods(start, uEnd, o.fixedMonths, o.bulletMonths, C.bdc, cal, C.payLag);
    const lper = C.fltM ? RD.sched(start, uEnd, C.fltM, C.bdc, cal, C.payLag) : fper, term = fper[fper.length - 1].e;
    return { kind: 'ois', index: 'OIS', conv: C, fix: fper.map(p => ({ ...p, a: RD.dcf(C.fixDC, p.s, p.e, { cal, term, months: fm, anchor: uEnd }) })), flt: lper.map(p => ({ ...p, a: yf(o.dc, p.s, p.e) })), fltDC: o.dc }; }
  const ti = RD.termIdx(mk, index), fm = C.fixM || ti.irsFixedMonths, fper = RD.sched(start, uEnd, fm, C.bdc, cal, C.payLag), term = fper[fper.length - 1].e;
  const flt = RD.sched(start, uEnd, ti.months, C.bdc, cal, C.payLag).map(p => ({ ...p, a: yf(ti.dc, p.s, p.e), fix: RD.addBD(p.s, -ti.spotLag, cal) }));
  if (E.addMonths(uEnd, -ti.months * flt.length, false) !== start) flt[0].stub = true; // short first period: §6.10 applies when the trade says so (the default here)
  return { kind: 'term', index, conv: C, fix: fper.map(p => ({ ...p, a: RD.dcf(C.fixDC, p.s, p.e, { cal, term, months: fm, anchor: uEnd }) })), flt, fltDC: ti.dc }; }
/* ---------- term-rate family and §6.10 Linear Interpolation ---------- */
function termFamily(mk) { return Object.entries(mk.terms || {}).map(([key, t]) => ({ key, ...t })).sort((a, b) => a.months - b.months); }
function termFixing(mkt, key, d, fixings, notes) { const fx = (((fixings || {})[mkt.mk.ccy] || {})[key] || {})[iso(d)]; if (fx !== undefined) return fx / 100;
  if (notes) notes.add(`${RD.termIdx(mkt.mk, key).name} fixing on ${iso(d)} proxied by the current fixing quote`); return termProxy(mkt, key); }
/* Interpolated Rate (§6.10.2): R = Rs + (Rl − Rs)(tc − ts)/(tl − ts), where ts and tl are the calendar days from the period start S to S plus the next
   shorter and next longer designated maturity (month-end clamped, adjusted by the period-end convention) and tc is the days in the period. Before the
   reset date each rate is that index's forward over the same dates; after it, the published fixings. Available maturities are the term indices with a
   curve (or, once fixed, a fixing); outside their range the nearest one is used and flagged. */
function interpRate(mkt, S, Ep, fixDate, fixings, notes, bdc = 'MF') {
  const mk = mkt.mk, cal = mk.cal, past = fixDate < mkt.val, tc = Ep - S;
  const fam = termFamily(mk).filter(t => past || mkt.curves[t.curve]).map(t => { const P = RD.adj(E.addMonths(S, t.months, false), bdc === 'NONE' ? 'MF' : bdc, cal); return { ...t, P, days: P - S }; });
  if (!fam.length) throw new Error(`no term-rate curve in ${mk.ccy} for an interpolated rate`);
  const rate = t => past ? termFixing(mkt, t.key, fixDate, fixings, notes) : (c => (c.dfD(S) / c.dfD(t.P) - 1) / yf(t.dc, S, t.P))(mkt.proj(t.key));
  const eq = fam.find(t => t.days === tc); if (eq) return { rate: rate(eq), how: eq.name, w: null };
  const lo = [...fam].reverse().find(t => t.days < tc), hi = fam.find(t => t.days > tc);
  if (!lo || !hi) { const t = lo || hi; if (notes) notes.add(`${tc}-day period is outside the ${mk.ccy} term indices available; ${t.name} used without interpolation`); return { rate: rate(t), how: t.name, w: null }; }
  const rs = rate(lo), rl = rate(hi), w = (tc - lo.days) / (hi.days - lo.days);
  return { rate: rs + (rl - rs) * w, how: `${lo.name} and ${hi.name}, weight ${w.toFixed(4)} on ${hi.name}`, w, rs, rl, lo: lo.key, hi: hi.key }; }
/* past-fixing context: fixings[ccy][index][isoDate] = rate %, proxy = latest overnight or index fixing quote */
function onProxy(mkt) { const c = mkt.curves[mkt.discId], q = c.def.quotes.find(x => x.type === 'depo' && /^ON$/i.test(x.tenor)); return q ? q.rate / 100 : mkt.disc.fwd(0); }
function termProxy(mkt, index) { const ti = RD.termIdx(mkt.mk, index), c = mkt.curves[ti.curve]; const q = c && c.def.quotes.find(x => x.type === 'depo'); return q ? q.rate / 100 : NaN; }
const isPlain = C => !C || (C.on === 'comp' && !C.avg && !C.round && C.bdc !== 'NONE'); // unadjusted period ends go day by day (a non-business first day takes the previous business day's rate)
/* §7.3 / §7.4 day by day: weights are calendar days to the earlier of the next business day and the period end; the rate for day i is the
   published fixing (before the valuation date) or the curve's overnight forward. Lookback takes the rate L business days earlier, Observation
   Period Shift moves the whole window (rates and weights) L business days earlier, Lockout freezes the rate from the Lockout Date to the period end. */
function onPeriod(mkt, def, p, proj, fixings, notes) {
  const mk = mkt.mk, cal = mk.cal, C = def.conv, basis = /360/.test(def.fltDC) ? 360 : 365, L = C.L, val = mkt.val;
  const fx = ((fixings || {})[mk.ccy] || {}).OIS || {}, prox = onProxy(mkt); let miss = 0;
  const a0 = C.on === 'shift' ? RD.addBD(p.s, -L, cal) : p.s, a1 = C.on === 'shift' ? RD.addBD(p.e, -L, cal) : p.e, lock = C.on === 'lockout' && L > 0 ? RD.addBD(p.e, -L, cal) : Infinity;
  const rate = d => { if (d < val) { const r = fx[iso(d)]; if (r === undefined) { miss++; return prox; } return r / 100; } const n = RD.addBD(d, 1, cal); return (proj.dfD(d) / proj.dfD(n) - 1) * basis / (n - d); };
  let i = a0, prod = 1, sum = 0, last = -Infinity, days = 0;
  while (i < a1) { const nx = Math.min(RD.addBD(i, 1, cal), a1), n = nx - i, own = RD.isBD(cal, i) ? i : RD.addBD(i, -1, cal);
    const rd = C.on === 'lookback' ? RD.addBD(own, -L, cal) : (i >= lock ? lock : own), r = rate(rd);
    if (C.avg) sum += r * n; else prod *= 1 + r * n / basis; if (rd > last) last = rd; i = nx; days++; }
  const d = a1 - a0; let R = d > 0 ? (C.avg ? sum / d : (prod - 1) * basis / d) : 0;
  const fixed = last < val; if (C.round && fixed) R = RD.roundRate(R);
  if (miss && notes) notes.add(`${miss} past ${mk.ois.index} fixing(s) proxied by the latest overnight quote`);
  return { rate: R, amount: R * p.a, obsStart: a0, obsEnd: a1, days, fixed }; }
function fltAmount(mkt, def, p, proj, fixings, notes) { // projected float amount per unit notional (excluding spread)
  const val = mkt.val, mk = mkt.mk;
  if (def.kind === 'ois') {
    if (!isPlain(def.conv)) return onPeriod(mkt, def, p, proj, fixings, notes).amount;
    if (p.s >= val) return proj.dfD(p.s) / proj.dfD(p.e) - 1;
    let C = 1; const fx = ((fixings || {})[mk.ccy] || {}).OIS || {}, prox = onProxy(mkt), basis = /360/.test(def.fltDC) ? 360 : 365; let miss = 0;
    for (let d = p.s; d < val;) { const n = RD.addBD(d, 1, mk.cal), r = fx[iso(d)]; if (r === undefined) miss++; C *= 1 + (r === undefined ? prox : r / 100) * (Math.min(n, val) - d) / basis; d = n; }
    if (miss && notes) notes.add(`${miss} past ${mk.ois.index} fixing(s) proxied by the latest overnight quote`);
    return C / proj.dfD(p.e) - 1; }
  if (p.stub && def.conv && def.conv.stub === 'interp') return interpRate(mkt, p.s, p.e, p.fix, fixings, notes, def.conv.bdc).rate * p.a;
  if (p.fix >= val) return proj.dfD(p.s) / proj.dfD(p.e) - 1;
  const fx = (((fixings || {})[mk.ccy] || {})[def.index] || {})[iso(p.fix)]; let r = fx === undefined ? termProxy(mkt, def.index) : fx / 100;
  if (fx === undefined && notes) notes.add(`${RD.termIdx(mk, def.index).name} fixing on ${iso(p.fix)} proxied by the current fixing quote`);
  return r * p.a; }
function swapValue(mkt, def, K, spread = 0, fixings, notes, discOverride, projOverride) { // per unit notional, receiver-of-float view: FL - K*A
  const val = mkt.val, d = discOverride || mkt.disc, proj = projOverride || mkt.proj(def.index);
  let A = 0, FL = 0, Aall = 0;
  def.fix.forEach(p => { if (p.pay > val) { const x = p.a * d.dfD(p.pay); A += x; } });
  def.flt.forEach(p => { if (p.pay > val) { FL += (fltAmount(mkt, def, p, proj, fixings, notes) + p.a * spread) * d.dfD(p.pay); Aall += p.a * d.dfD(p.pay); } });
  return { A, FL, par: (FL - spread * Aall) / A, pv: FL - K * A, fltAnnuity: Aall }; }

/* ---------- Hull–White one factor on a discount curve (x-representation, Brigo–Mercurio §3.3) ---------- */
function hw(curve, a, s) {
  const B = (t, T) => (1 - Math.exp(-a * (T - t))) / a;
  const V = (t, T) => s * s / (a * a) * (T - t + 2 / a * Math.exp(-a * (T - t)) - 1 / (2 * a) * Math.exp(-2 * a * (T - t)) - 3 / (2 * a));
  const P = (t, T, x) => T <= t ? 1 : curve.df(T) / curve.df(t) * Math.exp(0.5 * (V(t, T) - V(0, T) + V(0, t)) - B(t, T) * x);
  const varX = t => s * s * (1 - Math.exp(-2 * a * t)) / (2 * a);
  const meanFwd = (t, T) => -s * s / (a * a) * (1 - Math.exp(-a * t)) + s * s / (2 * a * a) * (Math.exp(-a * (T - t)) - Math.exp(-a * (T + t))); // E^T[x(t)]
  const zbo = (T, S, X, cp) => { const sp = s * B(T, S) * Math.sqrt((1 - Math.exp(-2 * a * T)) / (2 * a)), PT = curve.df(T), PS = curve.df(S), h = Math.log(PS / (X * PT)) / sp + sp / 2;
    return cp > 0 ? PS * ncdf(h) - X * PT * ncdf(h - sp) : X * PT * ncdf(-h + sp) - PS * ncdf(-h); };
  /* price at 0 of max(+/-payoff(x(T0)), 0) paid at T0, payoff increasing in x: integrate under the T0-forward measure */
  const european = (T0, payoff, dir = 1) => { const m = meanFwd(T0, T0), sd = Math.sqrt(varX(T0)), lo = m - 9 * sd, hi = m + 9 * sd;
    const g = x => dir * payoff(x); let xs = solveBracket(payoff, m - sd, m + sd); if (!isFinite(xs)) xs = payoff(m) * dir > 0 ? (dir > 0 ? lo : hi) : (dir > 0 ? hi : lo);
    const f = x => { const v = g(x); return v > 0 ? v * npdf((x - m) / sd) / sd : 0; };
    const I = dir > 0 ? integ(f, Math.max(xs, lo), hi, 80) : integ(f, lo, Math.min(xs, hi), 80);
    return curve.df(T0) * I; };
  return { a, s, B, V, P, varX, meanFwd, zbo, european, curve };
}
/* swap value at future time t in state x (per unit notional, receive float − pay fixed), deterministic projection basis */
function swapAt(m, def, t, x, K, tOf, basisOf, from = 0) {
  let v = 0;
  def.flt.forEach((p, j) => { if (p.s < from) return; const Ts = tOf(p.s), Te = tOf(p.e), Tp = tOf(p.pay); if (Tp <= t) return;
    const Ps = Ts > t ? m.P(t, Ts, x) : 1; v += (Ps / m.P(t, Te, x) - 1 + p.a * basisOf(j)) * m.P(t, Tp, x); });
  def.fix.forEach(p => { if (p.s < from) return; const Tp = tOf(p.pay); if (Tp <= t) return; v -= K * p.a * m.P(t, Tp, x); });
  return v; }
function basisSpreads(mkt, def, fixings) { const d = mkt.disc, pr = mkt.proj(def.index); // deterministic spread over the simulated OIS forward: term-index basis, the lookback/shift/lockout/averaging effect, and fixings already set in a running period
  return def.flt.map(p => { if (p.s < mkt.val) return p.pay <= mkt.val ? 0 : (fltAmount(mkt, def, p, pr, fixings, null) - (1 / d.dfD(p.e) - 1)) / p.a;
    if (def.kind === 'ois' && isPlain(def.conv)) return 0;
    return (fltAmount(mkt, def, p, pr, fixings, null) - (d.dfD(p.s) / d.dfD(p.e) - 1)) / p.a; }); }

/* ---------- European swaption (normal model on the annuity, SABR smile) ---------- */
function swaptionLegs(mkt, p) { const mk = mkt.mk, val = mkt.val, cal = mk.cal, exp = p.expDate || RD.adj(RD.addTU(val, RD.tenor(p.expiry)), 'MF', cal);
  const spot = p.index && p.index !== 'OIS' ? RD.termIdx(mk, p.index).spotLag : mk.ois.spotLag, start = RD.addBD(exp, spot, cal), uEnd = RD.addTU(start, RD.tenor(p.tenor));
  return { exp, start, uEnd, def: swapDef(mk, start, uEnd, p.index, p.conv) }; }
/* settlement (2021 ISDA Definitions §18): 'physical'; 'ccp' = Collateralized Cash Price §18.2.6, the underlying swap valued on the collateral (OIS)
   curve, so it is worth the same as physical here; 'pycu' = Par Yield Curve – Unadjusted §18.2.7, the annuity discounted at the settlement rate itself
   on unadjusted fixed-leg dates. PYC-U is priced by static replication over the smile with a linear terminal swap rate model for the payment date. */
const SETTLE = [['physical', 'Physical'], ['ccp', 'Cash – Collateralized Cash Price'], ['pycu', 'Cash – Par Yield Curve Unadjusted']];
function cashAnnuityFn(mkt, legs) { const def = legs.def, C = def.conv, mk = mkt.mk, o = mk.ois, ti = def.kind === 'term' ? RD.termIdx(mk, def.index) : null;
  const fm = C.fixM || (ti ? ti.irsFixedMonths : ((legs.uEnd - legs.start) / 30.4375 <= o.bulletMonths + 0.5 ? 12 : o.fixedMonths));
  const tau = def.fix.map(q => RD.dcf(C.fixDC, q.us ?? q.s, q.ue ?? q.e, { cal: mk.cal, term: legs.uEnd, months: fm, anchor: legs.uEnd }));
  return S => { let A = 0, D = 1; for (const t of tau) { D /= 1 + S * t; A += t * D; } return A; }; }
function pycuValue(mkt, legs, A0, F, K, T, cp, volAt, kap, shift) { // per unit notional, PV at the valuation date
  const def = legs.def, s0 = legs.start, Pp = mkt.disc.dfD(s0), Ac = cashAnnuityFn(mkt, legs);
  const G = d => { const x = (d - s0) / 365; return kap > 1e-8 ? (1 - Math.exp(-kap * x)) / kap : x; };
  let gx = 0, gy = 0; def.fix.forEach(r => { const w = r.a * mkt.disc.dfD(r.pay); gx += w * G(r.pay); gy += w; });
  const last = def.fix[def.fix.length - 1], gam = gx / gy, mm = Pp * gam / (mkt.disc.dfD(last.pay) * G(last.pay) + F * gy * gam), bb = Pp / gy - mm * F;
  const w = S => (mm * S + bb) * Ac(S), h = 1e-4, w1 = S => (w(S + h) - w(S - h)) / (2 * h), w2 = S => (w(S + h) - 2 * w(S) + w(S - h)) / (h * h);
  const opt = (k, c) => A0 * bach(F, k, volAt(k), T, c), sd = volAt(F) * Math.sqrt(T), lo = Math.max(F - 10 * sd, -shift + 1e-5), hi = F + 10 * sd;
  const V = cp > 0 ? w(K) * opt(K, 1) + integ(k => (w2(k) * (k - K) + 2 * w1(k)) * opt(k, 1), K, Math.max(hi, K + 1e-6), 96)
    : w(K) * opt(K, -1) + integ(k => (w2(k) * (K - k) - 2 * w1(k)) * opt(k, -1), Math.min(lo, K - 1e-6), K, 96);
  return { V, market: Pp * Ac(F) * bach(F, K, volAt(K), T, cp), Acash: Ac(F), Pp, slope: mm }; }
function swaptionPV(mkt, cube, p) {
  const legs = swaptionLegs(mkt, p), { exp, def } = legs, T = (exp - mkt.val) / 365, L = RD.tenorYears(RD.tenor(p.tenor));
  if (T <= 0) return { pv: 0, expired: true };
  const sv = swapValue(mkt, def, 0), F = sv.par, K = p.K === 'ATM' || !isFinite(p.K) ? F : p.K / 100, cp = p.payer ? 1 : -1, settle = SETTLE.some(x => x[0] === p.settle) ? p.settle : 'physical';
  const vol = isFinite(p.volBp) && p.volBp > 0 ? p.volBp / 1e4 : cube.volN(T, L, F, K), N = (p.notional || 1) * (p.long === false ? -1 : 1);
  const u = bach(F, K, vol, T, cp), d = (F - K) / (vol * Math.sqrt(T));
  const out = { pv: N * sv.A * u, A: sv.A, F, K, vol, T, L, exp, def, delta: N * sv.A * cp * ncdf(cp * d) * 1e-4, vega: N * sv.A * Math.sqrt(T) * npdf(d) * 1e-4, unit: u, settle, physical: N * sv.A * u };
  if (settle === 'pycu') {
    const kap = p.tsrA ?? 0.03, sh = cube.cfg.shift, fixed = isFinite(p.volBp) && p.volBp > 0;
    const run = (Fx, dv) => pycuValue(mkt, legs, sv.A, Fx, K, T, cp, k => (fixed ? vol : cube.volN(T, L, Fx, k)) + dv, kap, sh);
    const b = run(F, 0), up = run(F + 1e-4, 0), dn = run(F - 1e-4, 0), vu = run(F, 1e-4);
    Object.assign(out, { pv: N * b.V, unit: b.V / sv.A, market: N * b.market, Acash: b.Acash, delta: N * (up.V - dn.V) / 2, vega: N * (vu.V - b.V), cashConvexity: N * (b.V - b.market) }); }
  return out; }
/* ---------- Hull–White trinomial tree (QuantLib TrinomialTree + fitted drift) ---------- */
function hwTree(curve, a, s, times, stepsPerYear = 48) {
  const key = [0, ...times.filter(t => t > 1e-9)].sort((x, y) => x - y), grid = [0];
  for (let k = 1; k < key.length; k++) { const n = Math.max(1, Math.ceil((key[k] - key[k - 1]) * stepsPerYear)); for (let i = 1; i <= n; i++) grid.push(key[k - 1] + (key[k] - key[k - 1]) * i / n); }
  const N = grid.length - 1, dx = [0], jmin = [0], jmax = [0], br = [], sdX = t => s * Math.sqrt((1 - Math.exp(-2 * a * t)) / (2 * a));
  for (let i = 0; i < N; i++) { const dt = grid[i + 1] - grid[i], v2 = s * s * (1 - Math.exp(-2 * a * dt)) / (2 * a), v = Math.sqrt(v2); dx.push(v * Math.sqrt(3));
    const e = Math.exp(-a * dt), b = [], J = Math.ceil(7.5 * sdX(grid[i + 1]) / dx[i + 1]) + 2; let lo = Infinity, hi = -Infinity;
    for (let j = jmin[i]; j <= jmax[i]; j++) { const m = j * dx[i] * e, k = Math.floor(m / dx[i + 1] + 0.5), ee = m - k * dx[i + 1], e2 = ee * ee, e3 = ee * Math.sqrt(3);
      b.push([k, (1 + e2 / v2 - e3 / v) / 6, (2 - e2 / v2) / 3, (1 + e2 / v2 + e3 / v) / 6]); lo = Math.min(lo, k - 1); hi = Math.max(hi, k + 1); }
    br.push(b); jmin.push(Math.max(lo, -J)); jmax.push(Math.min(hi, J)); } /* nodes beyond 7.5 sd are folded into the edge node (mass below 1e-13) */
  const W = i => jmax[i] - jmin[i] + 1, cl = (i, c) => Math.min(Math.max(c, 0), W(i) - 1);
  const phi = [], Q = [[1]];
  for (let i = 0; i < N; i++) { const dt = grid[i + 1] - grid[i]; let sum = 0; Q[i].forEach((q, n) => { sum += q * Math.exp(-(jmin[i] + n) * dx[i] * dt); });
    phi.push(Math.log(sum / curve.df(grid[i + 1])) / dt);
    const nq = new Array(W(i + 1)).fill(0);
    br[i].forEach(([k, pd, pm, pu], n) => { const x = (jmin[i] + n) * dx[i], disc = Q[i][n] * Math.exp(-(x + phi[i]) * dt), c = k - jmin[i + 1]; nq[cl(i + 1, c - 1)] += disc * pd; nq[cl(i + 1, c)] += disc * pm; nq[cl(i + 1, c + 1)] += disc * pu; });
    Q.push(nq); }
  const roll = (i, Vn) => { const dt = grid[i + 1] - grid[i], cur = new Array(W(i)); br[i].forEach(([k, pd, pm, pu], n) => { const c = k - jmin[i + 1], x = (jmin[i] + n) * dx[i];
    cur[n] = Math.exp(-(x + phi[i]) * dt) * (pd * Vn[cl(i + 1, c - 1)] + pm * Vn[cl(i + 1, c)] + pu * Vn[cl(i + 1, c + 1)]); }); return cur; };
  return { grid, N, dx, jmin, jmax, br, phi, Q, roll, W, x: (i, n) => (jmin[i] + n) * dx[i], step: t => { let i = 0; while (i < N && grid[i] < t - 1e-10) i++; return i; } };
}
/* Brent's minimiser (parabolic steps with golden-section fallback; Brent 1973, ch. 5): same answer as golden-section search on a
   unimodal function, in about a third of the evaluations */
function brentMin(f, a, b, tol = 1e-9) {
  const C = 0.3819660112501051; let x = a + C * (b - a), w = x, v = x, fx = f(x), fw = fx, fv = fx, d = 0, e = 0;
  for (let it = 0; it < 200; it++) { const m = 0.5 * (a + b), t1 = tol * 0.5 + 1e-14 * Math.abs(x), t2 = 2 * t1;
    if (Math.abs(x - m) <= t2 - 0.5 * (b - a)) break;
    let golden = true;
    if (Math.abs(e) > t1) { let r = (x - w) * (fx - fv), q = (x - v) * (fx - fw), p = (x - v) * q - (x - w) * r; q = 2 * (q - r); if (q > 0) p = -p; else q = -q;
      const eo = e; e = d; if (Math.abs(p) < Math.abs(0.5 * q * eo) && p > q * (a - x) && p < q * (b - x)) { d = p / q; const u = x + d; if (u - a < t2 || b - u < t2) d = x < m ? t1 : -t1; golden = false; } }
    if (golden) { e = (x < m ? b : a) - x; d = C * e; }
    const u = Math.abs(d) >= t1 ? x + d : x + (d > 0 ? t1 : -t1), fu = f(u);
    if (fu <= fx) { if (u < x) b = x; else a = x; v = w; fv = fw; w = x; fw = fx; x = u; fx = fu; }
    else { if (u < x) a = u; else b = u; if (fu <= fw || w === x) { v = w; fv = fw; w = u; fw = fu; } else if (fu <= fv || v === x || v === w) { v = u; fv = fu; } } }
  return x; }
/* Bermudan swaption: exercise at the start of each fixed period from firstEx, into the remaining co-terminal swap */
function bermudan(mkt, cube, p) {
  const mk = mkt.mk, val = mkt.val, cal = mk.cal, spot = p.index && p.index !== 'OIS' ? RD.termIdx(mk, p.index).spotLag : mk.ois.spotLag;
  const start = p.startDate || RD.addBD(val, spot, cal), uEnd = RD.addTU(start, RD.tenor(p.tenor)), def = swapDef(mk, start, uEnd, p.index);
  const firstStart = RD.adj(RD.addTU(start, RD.tenor(p.firstEx)), 'MF', cal), tOf = d => (d - val) / 365, K = p.K / 100, cp = p.payer ? 1 : -1; let a = p.a ?? 0.03;
  const exIdx = def.fix.map((q, i) => i).filter(i => def.fix[i].s >= firstStart - 3);
  if (!exIdx.length) throw new Error('no exercise dates: first exercise is after the last fixed period');
  const ex = exIdx.map(i => { const s0 = def.fix[i].s, d = RD.addBD(s0, -spot, cal); return { i, s0, date: d, t: tOf(d) }; }).filter(e => e.t > 0);
  const basis = basisSpreads(mkt, def), bOf = j => basis[j];
  /* co-terminal Europeans: market (normal, SABR smile) vs HW model, used to calibrate sigma */
  const L = e => (tOf(def.fix[def.fix.length - 1].e) - tOf(e.s0));
  const co = ex.map(e => { const sub = { ...def, fix: def.fix.filter(q => q.s >= e.s0), flt: def.flt.filter(q => q.s >= e.s0) }; const sv = swapValue(mkt, sub, 0);
    const vol = cube.volN(e.t, L(e), sv.par, K); return { ...e, F: sv.par, A: sv.A, vol, mkt: sv.A * bach(sv.par, K, vol, e.t, cp), L: L(e) }; });
  const model = (sg, e) => hw(mkt.disc, a, sg).european(e.t, x => swapAt(hw(mkt.disc, a, sg), def, e.t, x, K, tOf, bOf, e.s0), cp);
  const err = sg => co.reduce((s, e) => s + (model(sg, e) / e.mkt - 1) ** 2, 0);
  let aFit = a; if (p.fitA && !(p.sigma > 0)) { const r = nelderMead(([la, ls]) => co.reduce((s0, e) => s0 + (hw(mkt.disc, Math.exp(la), Math.exp(ls)).european(e.t, x => { const mm = hw(mkt.disc, Math.exp(la), Math.exp(ls)); return swapAt(mm, def, e.t, x, K, tOf, bOf, e.s0); }, cp) / e.mkt - 1) ** 2, 0), [Math.log(Math.max(a, 0.005)), Math.log(0.01)], 0.3, 200, 1e-12); aFit = Math.exp(r.x[0]); a = aFit; p = { ...p, a: aFit, sigmaGuess: Math.exp(r.x[1]) }; }
  /* a guess (from the unbumped book) narrows the search to ±6% for small bumps; when the fit lands on the edge of that window the move was
     larger (a stress or VaR scenario), so the whole range is searched instead of returning the edge */
  const fit = (lo, hi, tol) => brentMin(ls => err(Math.exp(ls)), lo, hi, tol);
  let sigma = p.sigma > 0 ? p.sigma : NaN;
  if (!(sigma > 0) && p.sigmaGuess > 0) { const lo = Math.log(p.sigmaGuess) - 0.06, hi = Math.log(p.sigmaGuess) + 0.06, ls = fit(lo, hi, 1e-6); if (ls - lo > 0.003 && hi - ls > 0.003) sigma = Math.exp(ls); }
  if (!(sigma > 0)) sigma = Math.exp(fit(Math.log(1e-4), Math.log(0.05), 1e-7));
  const m = hw(mkt.disc, a, sigma); co.forEach(e => { e.model = model(sigma, e); });
  /* book pricing: Crank–Nicolson PDE on the same Hull–White model, 2,401 space nodes and 150 steps a year. A trinomial tree's error
     swings with where the strike falls between nodes (about ±$100 on a $20m 10NC2), and two-grid Richardson extrapolation is not reliable
     either, because coarse-grid errors are not smooth across scenarios. Space resolution drives the error: on this grid the value is
     within $10 of QuantLib's FdHullWhiteSwaptionEngine on a 3,200 × 2,400 grid and scenario P&L within $3 over 34 VaR days, in about
     75 ms (pykit/var_check.py) */
  if (p.method === 'pde' && root.MDL && RD.bermInputs) { const N0 = (p.notional || 1) * (p.long === false ? -1 : 1), mx = Math.max(...co.map(e => e.mkt));
    try { const inp = RD.bermInputs(mkt, cube, { tOf, def, ex, co, K, cp, bOf, a, sigma }, null), hm = root.MDL.hwt(inp.P0, a, [], [sigma]), u = root.MDL.pdeBerm(hm, inp.pde, { nx: 2401, npy: 150 }).v;
      if (isFinite(u)) return { pv: N0 * u, unit: u, sigma, a, co, maxEuro: N0 * mx, switchVal: N0 * (u - mx), ex, def, steps: 0, method: 'pde', model: m, K, cp, tOf, bOf }; } catch (e) { /* fall back to the tree */ } }
  /* tree */
  const tr = hwTree(mkt.disc, a, sigma, ex.map(e => e.t), p.steps || 64);
  const exStep = new Map(ex.map(e => [tr.step(e.t), e]));
  let Vn = null;
  for (let i = tr.N; i >= 0; i--) {
    const cur = Vn ? tr.roll(i, Vn) : new Array(tr.W(i)).fill(0);
    const e = exStep.get(i); if (e) for (let n = 0; n < cur.length; n++) { const ev = cp * swapAt(m, def, tr.grid[i], tr.x(i, n), K, tOf, bOf, e.s0); if (ev > cur[n]) cur[n] = ev; }
    Vn = cur; }
  const N = (p.notional || 1) * (p.long === false ? -1 : 1), unit = Vn[0];
  const maxEuro = Math.max(...co.map(e => e.mkt));
  return { pv: N * unit, unit, sigma, a, co, maxEuro: N * maxEuro, switchVal: N * (unit - maxEuro), ex, def, steps: tr.N, tree: tr, model: m, K, cp, tOf, bOf };
}

/* ---------- CMS coupons by linear terminal swap rate replication ---------- */
function cmsLeg(mkt, cube, p) {
  const mk = mkt.mk, val = mkt.val, cal = mk.cal, idx = p.index || (mk.terms && mk.terms.E6M && mkt.curves.E6M ? 'E6M' : 'OIS');
  const spot = idx !== 'OIS' ? RD.termIdx(mk, idx).spotLag : mk.ois.spotLag, start = p.startDate || RD.addBD(val, spot, cal), uEnd = RD.addTU(start, RD.tenor(p.tenor));
  const per = RD.sched(start, uEnd, p.freqMonths || 12, 'MF', cal, 0), dc = idx === 'OIS' ? mk.ois.dc : RD.termIdx(mk, idx).dc, L = RD.tenorYears(RD.tenor(p.cmsTenor)), kap = p.a ?? 0.03;
  const K = (p.K || 0) / 100, N = (p.notional || 1) * (p.long === false ? -1 : 1), sh = cube.cfg.shift, rows = [];
  let tot = 0;
  per.forEach(q => {
    const acc = yf(dc, q.s, q.e), fix = RD.addBD(q.s, -spot, cal), Tf = Math.max((fix - val) / 365, 0), Pp = mkt.disc.dfD(q.e);
    if (q.e <= val) return;
    const s0 = RD.addBD(Math.max(fix, val), spot, cal), sw = swapDef(mk, s0, RD.addTU(s0, RD.tenor(p.cmsTenor)), idx), sv = swapValue(mkt, sw, 0), S0 = sv.par, A0 = sv.A;
    const G = d => { const x = (d - s0) / 365; return kap > 1e-8 ? (1 - Math.exp(-kap * x)) / kap : x; };
    let gx = 0, gy = 0; sw.fix.forEach(r => { const w = r.a * mkt.disc.dfD(r.pay); gx += w * G(r.pay); gy += w; });
    const last = sw.fix[sw.fix.length - 1], gam = gx / gy, mm = Pp * (gam - G(q.e)) / (mkt.disc.dfD(last.pay) * G(last.pay) + S0 * gy * gam), bb = Pp / gy - mm * S0;
    let swl, cap, flo, ca = 0, vol = NaN;
    if (Tf < 1 / 365) { swl = Pp * S0; cap = Pp * Math.max(S0 - K, 0); flo = Pp * Math.max(K - S0, 0); }
    else {
      const sd = cube.atmN(Tf, L) * Math.sqrt(Tf), lo = Math.max(S0 - 10 * sd, -sh + 1e-5), hi = Math.min(S0 + 10 * sd, 1);
      const pay = k => A0 * bach(S0, k, cube.volN(Tf, L, S0, k), Tf, 1), rec = k => A0 * bach(S0, k, cube.volN(Tf, L, S0, k), Tf, -1);
      const otm = integ(rec, lo, S0, 64) + integ(pay, S0, hi, 64);
      swl = Pp * S0 + 2 * mm * otm; ca = 2 * mm * otm / Pp; vol = cube.atmN(Tf, L);
      const kl = Math.max(K, -sh + 1e-5); cap = kl < hi ? (mm * kl + bb) * pay(kl) + 2 * mm * integ(pay, kl, hi, 64) : 0;
      flo = cap - swl + K * Pp; }
    const unit = p.leg === 'cap' ? cap : p.leg === 'floor' ? flo : swl - K * Pp; // 'swap' = receive CMS, pay fixed K
    const pv = N * acc * unit; tot += pv;
    rows.push({ s: q.s, e: q.e, fix, Tf, acc, S0, A0, Pp, ca, adj: S0 + ca, vol, pv, slope: mm, icpt: bb, L, sw: { start: s0, end: last.pay } });
  });
  return { pv: tot, rows, index: idx };
}

Object.assign(RD, { gl, integ, sabrLN, sabrN, sabrAlpha, sabrFit, makeCube, density, ON_METHODS, legConv, convText, swapDef, termFamily, termFixing, interpRate, swapValue, fltAmount, onPeriod, isPlain, onProxy, hw, swapAt, basisSpreads, swaptionLegs, swaptionPV, SETTLE, cashAnnuityFn, pycuValue, hwTree, bermudan, cmsLeg, interp1 });
})(typeof window !== 'undefined' ? window : globalThis);

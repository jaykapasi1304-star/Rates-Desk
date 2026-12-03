/* Rates Desk engine, part 9: full-revaluation historical VaR and expected shortfall across all currencies.
   Every scenario rebuilds every curve from shifted quotes and reprices every trade (options included), with an optional
   realized-volatility proxy for implied-vol moves and FX translation of non-USD value. Pure functions: the page and the
   Web Workers run the same code, so results do not depend on where they were computed. */
(function (root) {
'use strict';
const RD = root.RD;
const tenY = lab => { const s = String(lab).trim(); if (/^(ON|O\/N|1D)$/i.test(s)) return 1 / 365;
  const m = /^(\d+(?:\.\d+)?)\s*([DWMY])$/i.exec(s); return m ? +m[1] / { D: 365, W: 52, M: 12, Y: 1 }[m[2].toUpperCase()] : NaN; };
const VOL_TYPES = new Set(['swaption', 'bermudan', 'cms', 'callable', 'cmsso', 'cap']);

/* ---------- 1. align histories on one business-day calendar ----------
   H: { CCY: { setKey: { t: [tenor labels], rows: [[iso date, value %, ...]] } }, FX: { fx: { t: ['EUR', ...], rows } } }
   The calendar is the union of the rate dates of the currencies used; each series carries its last value forward over
   days its market was shut, so a holiday shows no move and the next open day shows the whole move since the last close. */
function varAlign(H, ccys) {
  const keys = [], meta = {};
  ccys.forEach(c => Object.entries(H[c] || {}).forEach(([s, v]) => { if (v && v.rows && v.rows.length > 1) { keys.push(c + '.' + s); meta[c + '.' + s] = { c, s, t: v.t, ty: v.t.map(tenY), first: v.rows[0][0], last: v.rows[v.rows.length - 1][0], name: v.name || s }; } }));
  const covered = ccys.filter(c => keys.some(k => meta[k].c === c));
  if (!covered.length) return null;
  const lastBy = c => keys.filter(k => meta[k].c === c).reduce((m, k) => meta[k].last > m ? meta[k].last : m, '');
  const end = covered.map(lastBy).reduce((a, b) => (b < a ? b : a));
  const set = new Set(); keys.forEach(k => { const [c, s] = k.split('.'); H[c][s].rows.forEach(r => { if (r[0] <= end) set.add(r[0]); }); });
  const dates = [...set].sort(), ix = new Map(dates.map((d, i) => [d, i])), n = dates.length;
  const L = {};
  const fill = (rows, w) => { const out = new Array(n), cur = new Float64Array(w).fill(NaN); let p = 0; const rs = rows.slice().sort((a, b) => (a[0] < b[0] ? -1 : 1));
    for (let i = 0; i < n; i++) { while (p < rs.length && rs[p][0] <= dates[i]) { const r = rs[p]; for (let j = 0; j < w; j++) { const v = r[j + 1]; if (v !== null && v !== undefined && isFinite(v)) cur[j] = +v; } p++; } out[i] = Float64Array.from(cur); }
    return out; };
  keys.forEach(k => { const m = meta[k]; L[k] = fill(H[m.c][m.s].rows, m.t.length); });
  let fx = null;
  if (H.FX && H.FX.fx && H.FX.fx.rows.length > 1) { const f = H.FX.fx; fx = { t: f.t, L: fill(f.rows, f.t.length), last: f.rows[f.rows.length - 1][0], first: f.rows[0][0] }; }
  void ix; return { dates, keys, meta, L, fx, end, covered, missing: ccys.filter(c => !covered.includes(c)) }; }

/* ---------- 2. which history drives which curve ----------
   Government curves follow the government history; OIS and term-index curves follow a swap history when there is one
   (GBP: the Bank of England OIS curve) and the government history as a proxy otherwise (USD, EUR). */
function varMap(A, markets, val, ccys) {
  const out = {};
  ccys.forEach(c => { const mk = markets[c]; if (!mk) return; const has = s => A.keys.includes(c + '.' + s);
    out[c] = mk.curves.map(cv => { const prim = cv.role === 'govt' ? 'govt' : 'ois', sec = prim === 'govt' ? 'ois' : 'govt';
      const p = has(prim) ? prim : has(sec) ? sec : null, q = p === prim && has(sec) ? sec : null;
      return { id: cv.id, role: cv.role, prim: p, sec: q, proxy: p !== null && p !== prim, quotes: cv.quotes.map((qq, qi) => ({ qi, off: !!qq.off, type: qq.type, y: RD.quoteYears(mk, val, qq) })) }; }); });
  return out; }

/* change (in %) at maturity y from one set's change vector; flat beyond the first and last tenors with data */
function chAt(ty, d, y) { let lo = -1, hi = -1;
  for (let j = 0; j < ty.length; j++) if (isFinite(d[j]) && isFinite(ty[j])) { if (ty[j] <= y) lo = j; if (ty[j] >= y && hi < 0) hi = j; }
  if (lo < 0 && hi < 0) return NaN; if (lo < 0) return d[hi]; if (hi < 0) return d[lo]; if (lo === hi) return d[lo];
  const w = (y - ty[lo]) / (ty[hi] - ty[lo]); return d[lo] * (1 - w) + d[hi] * w; }
function maxTy(ty, d) { let m = -Infinity; for (let j = 0; j < ty.length; j++) if (isFinite(d[j]) && ty[j] > m) m = ty[j]; return m; }

/* realized-vol proxy: RiskMetrics EWMA (λ) of daily changes at the currency's 10-year point (swap history first) */
function varVolPath(A, c, lambda) {
  const k = A.keys.includes(c + '.ois') ? c + '.ois' : c + '.govt'; if (!A.L[k]) return null;
  const ty = A.meta[k].ty; let j = 0, best = Infinity; ty.forEach((y, i) => { if (Math.abs(y - 10) < best) { best = Math.abs(y - 10); j = i; } });
  const L = A.L[k], n = L.length, d = new Float64Array(n).fill(NaN); for (let i = 1; i < n; i++) d[i] = (L[i][j] - L[i - 1][j]) * 100;
  const f = []; for (let i = 1; i < n && f.length < 60; i++) if (isFinite(d[i])) f.push(d[i] * d[i]);
  let v = f.length ? f.reduce((a, b) => a + b, 0) / f.length : NaN; const s2 = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) { if (i > 0 && isFinite(d[i]) && isFinite(v)) v = lambda * v + (1 - lambda) * d[i] * d[i]; s2[i] = v; }
  return { key: k, tenor: A.meta[k].t[j], s2 }; }

/* ---------- 3. scenarios: one per calendar day i, the h-day change ending at i ---------- */
function varScen(A, map, idx, h, opt = {}) {
  const lam = opt.lambda ?? 0.97, vp = {}; if (opt.vol !== false) Object.keys(map).forEach(c => { vp[c] = varVolPath(A, c, lam); });
  const out = [];
  for (const i of idx) { if (i - h < 0) continue; const S = {}, cov = {}, vol = {}, fxr = {};
    const dk = {}; A.keys.forEach(k => { const a = A.L[k][i], b = A.L[k][i - h], d = new Float64Array(a.length); for (let j = 0; j < a.length; j++) d[j] = a[j] - b[j]; dk[k] = d; });
    for (const [c, curves] of Object.entries(map)) { S[c] = {}; let ok = true;
      for (const cv of curves) { const arr = new Float64Array(cv.quotes.length);
        const P = cv.prim ? dk[c + '.' + cv.prim] : null, Q = cv.sec ? dk[c + '.' + cv.sec] : null, tP = cv.prim ? A.meta[c + '.' + cv.prim].ty : null, tQ = cv.sec ? A.meta[c + '.' + cv.sec].ty : null;
        const mP = P ? maxTy(tP, P) : -Infinity;
        for (const q of cv.quotes) { if (q.off) { arr[q.qi] = 0; continue; } if (q.type === 'basis') { arr[q.qi] = 0; continue; }
          /* beyond the swap history's last tenor that day: its change there plus the government curve's change in slope out to y */
          let x = NaN; if (P && isFinite(mP) && (q.y <= mP + 1e-9 || !Q)) x = chAt(tP, P, q.y);
          else if (P && isFinite(mP) && Q) { const a = chAt(tQ, Q, q.y), b = chAt(tQ, Q, mP); x = chAt(tP, P, mP) + (isFinite(a) && isFinite(b) ? a - b : 0); }
          else if (Q) x = chAt(tQ, Q, q.y);
          if (!isFinite(x) && P) x = chAt(tP, P, q.y);
          if (!isFinite(x)) { ok = false; x = 0; } arr[q.qi] = x * 100; }
        S[c][cv.id] = arr; }
      cov[c] = ok;
      const p = vp[c]; vol[c] = p && isFinite(p.s2[i]) && isFinite(p.s2[i - h]) && p.s2[i - h] > 0 ? Math.sqrt(p.s2[i] / p.s2[i - h]) - 1 : 0; }
    if (A.fx) { const a = A.fx.L[i], b = A.fx.L[i - h]; A.fx.t.forEach((c, j) => { const r = a[j] / b[j] - 1; fxr[c] = isFinite(r) ? r : 0; }); }
    out.push({ i, d: A.dates[i], d0: A.dates[i - h], S, cov, vol, fxr }); }
  return out; }

/* ---------- 4. full revaluation of a batch of scenarios (what each Web Worker runs) ----------
   job: { book, markets, val (ISO), fixings, ccys, sig: {id: HW sigma guess}, scen: [{S, vol}], volOn }
   returns per scenario { h: {id: PV, vol held}, v: {id: PV with the vol proxy} } in each trade's own currency */
const WCACHE = { key: null, base: null };
function varRun(job) {
  const val = typeof job.val === 'number' ? job.val : root.RL.parseDate(job.val), mk = job.markets, only = job.ccys;
  const key = JSON.stringify([job.val, job.ccys, job.markets, job.fixings, job.hol]);
  if (WCACHE.key !== key) { if (job.hol && RD.setExtraHolidays) RD.setExtraHolidays('INMU', (job.hol.INMU || []).filter(x => isFinite(root.RL.parseDate(x))));
    WCACHE.key = key; WCACHE.base = RD.env(mk, val, { fixings: job.fixings, only }); }
  const base = WCACHE.base, out = [];
  for (const sc of job.scen) {
    const ev = RD.env(mk, val, { fixings: job.fixings, warm: base, only, shift: (c, cid, qi) => { const a = sc.S[c] && sc.S[c][cid]; const x = a ? a[qi] : 0; return isFinite(x) ? x : 0; } });
    const h = {}, v = {};
    for (const t of job.book) { if (!ev.mkts[t.ccy]) continue; try { h[t.id] = RD.price(t, ev, { sigmaGuess: job.sig[t.id] }).pv; } catch (e) { h[t.id] = NaN; } }
    if (job.volOn) for (const c of only) { const r = sc.vol ? sc.vol[c] || 0 : 0; if (!ev.mkts[c]) continue;
      const ev2 = r ? { ...ev, cubes: { ...ev.cubes, [c]: RD.makeCube(mk[c].vol, { rel: r }) } } : ev;
      for (const t of job.book) { if (t.ccy !== c || !VOL_TYPES.has(t.type)) continue;
        if (!r) { v[t.id] = h[t.id]; continue; }
        const t2 = isFinite(+t.volBp) && +t.volBp > 0 ? { ...t, volBp: +t.volBp * (1 + r) } : t;
        try { v[t.id] = RD.price(t2, ev2, { sigmaGuess: job.sig[t.id] }).pv; } catch (e) { v[t.id] = NaN; } } }
    out.push({ h, v }); }
  return out; }

/* ---------- 5. P&L in USD per scenario, split into rates, vol and FX ----------
   USD value of a trade = PV / fx (fx in units per USD). With the scenario's FX move fx' = fx (1 + r):
   rates = ΔPV(vol held) / fx; vol = (PV(vol) − PV(held)) / fx; FX = (PV0 + ΔPV) / fx' − (PV0 + ΔPV) / fx */
function varPnl(book, markets, pv0, sc, res, opt = {}) {
  const by = {}, cls = { rates: 0, vol: 0, fx: 0 }, ccy = {}; let tot = 0, bad = [];
  for (const t of book) { const p0 = pv0[t.id], fx = markets[t.ccy] ? markets[t.ccy].fx : 1, h = res.h[t.id];
    if (!isFinite(p0) || h === undefined) continue; if (!isFinite(h)) { bad.push(t.id); continue; }
    const vv = res.v && res.v[t.id] !== undefined && isFinite(res.v[t.id]) ? res.v[t.id] : h;
    const r = t.ccy === 'USD' || !opt.fxOn ? 0 : (sc.fxr && sc.fxr[t.ccy]) || 0;
    const a = (h - p0) / fx, b = (vv - h) / fx, pnew = vv, c = r ? pnew / (fx * (1 + r)) - pnew / fx : 0;
    by[t.id] = { rates: a, vol: b, fx: c, tot: a + b + c }; cls.rates += a; cls.vol += b; cls.fx += c; ccy[t.ccy] = (ccy[t.ccy] || 0) + a + b + c; tot += a + b + c; }
  return { tot, by, cls, ccy, bad }; }

/* ---------- 6. statistics ---------- */
function varTail(x, a) { // x: P&L (losses negative). VaR: the k-th worst loss, k = ⌈n(1−a)⌉. ES: exact mean of the worst n(1−a) outcomes.
  const s = Float64Array.from(x.filter(isFinite)).sort(), n = s.length; if (!n) return { var: NaN, es: NaN, n: 0, k: 0 };
  const k = Math.max(1, Math.ceil(n * (1 - a) - 1e-9)), m = n * (1 - a), f = Math.floor(m + 1e-9); let sum = 0; for (let i = 0; i < Math.min(f, n); i++) sum += s[i];
  if (m - f > 1e-12 && f < n) sum += (m - f) * s[f]; const es = m >= 1 - 1e-12 ? -sum / m : -s[0];
  return { var: -s[k - 1], es, n, k }; }
function tailWeights(x, a) { // weights over scenarios reproducing ES (for Euler contributions); sums to 1
  const n = x.length, m = n * (1 - a), ord = x.map((v, i) => [v, i]).filter(p => isFinite(p[0])).sort((p, q) => p[0] - q[0]), w = new Float64Array(n); let left = Math.max(m, 1);
  for (const [, i] of ord) { if (left <= 1e-12) break; const t = Math.min(1, left); w[i] = t / Math.max(m, 1); left -= t; } return w; }
const ncdf = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), y = 1 - Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x >= 0 ? y : 1 - y; };
const chi2p1 = z => z <= 0 ? 1 : 2 * (1 - ncdf(Math.sqrt(z)));     // P(χ²₁ > z)
const xlogy = (x, y) => (x === 0 ? 0 : x * Math.log(y));
function kupiec(x, T, p) { if (!T) return { lr: NaN, p: NaN }; const ph = x / T;
  const lr = -2 * (xlogy(T - x, 1 - p) + xlogy(x, p)) + 2 * (xlogy(T - x, 1 - ph) + xlogy(x, ph)); return { lr, p: chi2p1(lr) }; }
function christoffersen(hits) { let n00 = 0, n01 = 0, n10 = 0, n11 = 0;
  for (let i = 1; i < hits.length; i++) { const a = hits[i - 1], b = hits[i]; if (!a && !b) n00++; else if (!a && b) n01++; else if (a && !b) n10++; else n11++; }
  const p01 = n00 + n01 ? n01 / (n00 + n01) : 0, p11 = n10 + n11 ? n11 / (n10 + n11) : 0, p = (n01 + n11) / Math.max(1, n00 + n01 + n10 + n11);
  const lr = -2 * (xlogy(n00 + n10, 1 - p) + xlogy(n01 + n11, p)) + 2 * (xlogy(n00, 1 - p01) + xlogy(n01, p01) + xlogy(n10, 1 - p11) + xlogy(n11, p11));
  return { lr: Math.max(0, lr), p: chi2p1(Math.max(0, lr)), n00, n01, n10, n11 }; }
function varBacktest(pnl, win, a) { // rolling: VaR from the previous `win` scenario P&Ls, compared with the next day
  const out = []; for (let k = win; k < pnl.length; k++) { const v = varTail(pnl.slice(k - win, k), a).var; out.push({ k, p: pnl[k], v, ex: pnl[k] < -v }); }
  const x = out.filter(b => b.ex).length, T = out.length, last = out.slice(-250), x250 = last.filter(b => b.ex).length;
  const zone = x250 <= 4 ? 'green' : x250 <= 9 ? 'amber' : 'red', ku = kupiec(x, T, 1 - a), ch = christoffersen(out.map(b => b.ex));
  return { rows: out, x, T, x250, n250: last.length, zone, kupiec: ku, ind: ch, cc: { lr: ku.lr + ch.lr, p: Math.exp(-(ku.lr + ch.lr) / 2) } }; }

/* ---------- 7. stressed-period search: rolling 99% VaR of a fast sensitivity P&L over the whole history ---------- */
function varScreen(pnl, win, a) { let best = -Infinity, at = -1; const n = pnl.length;
  for (let k = win; k <= n; k++) { const v = varTail(pnl.slice(k - win, k), a).var; if (v > best) { best = v; at = k - win; } } return { start: at, end: at + win - 1, var: best }; }
function varLinear(sc, delta, gamma, markets, vegaN) { // Σ dv01 × shift + ½ Γ × (mean shift)² + vega × relative vol move × ATM vol, in USD
  let p = 0; for (const [c, rows] of Object.entries(delta || {})) { const S = sc.S[c]; if (!S) continue; const fx = markets[c] ? markets[c].fx : 1; let lin = 0, sum = 0, n = 0;
    for (const d of rows) { const a = S[d.curve]; if (!a) continue; const x = a[d.qi]; if (!isFinite(x)) continue; lin += d.dv01 * x; sum += x; n++; }
    const g = gamma && gamma[c] ? Object.values(gamma[c]).reduce((s, q) => s + ((q.up || 0) + (q.dn || 0)) / 100, 0) : 0, mb = n ? sum / n : 0;
    const vg = vegaN && vegaN[c] ? vegaN[c] * (sc.vol ? sc.vol[c] || 0 : 0) : 0;
    p += (lin + 0.5 * g * mb * mb + vg) / fx; }
  return p; }

Object.assign(RD, { varAlign, varMap, varScen, varRun, varPnl, varTail, tailWeights, kupiec, christoffersen, varBacktest, varScreen, varLinear, varVolPath, chAt, VOL_TYPES, tenY });
if (typeof module !== 'undefined') module.exports = RD;
})(typeof window !== 'undefined' ? window : globalThis);

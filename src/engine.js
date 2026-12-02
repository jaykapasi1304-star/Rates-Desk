/* FN6813 Rates Lab — pricing engine (no DOM). Equation numbers refer to
   N. Privault, FN6813 Interest Rate Derivatives (lecture notes, 13 Jan 2026). */
(function (root) {
'use strict';
const E = {};

/* ---------------- numerics ---------------- */
const SQ2PI = 2.5066282746310002;
const npdf = x => Math.exp(-0.5 * x * x) / SQ2PI;
function ncdf(x) { // Hart (1968) double precision, as in West (2005)
  const a = Math.abs(x); let c;
  if (a > 37) c = 0;
  else {
    const e = Math.exp(-a * a / 2);
    if (a < 7.07106781186547) {
      let n = 3.52624965998911e-02 * a + 0.700383064443688;
      n = n * a + 6.37396220353165; n = n * a + 33.912866078383; n = n * a + 112.079291497871;
      n = n * a + 221.213596169931; n = n * a + 220.206867912376;
      let d = 8.83883476483184e-02 * a + 1.75566716318264;
      d = d * a + 16.064177579207; d = d * a + 86.7807322029461; d = d * a + 296.564248779674;
      d = d * a + 637.333633378831; d = d * a + 793.826512519948; d = d * a + 440.413735824752;
      c = e * n / d;
    } else {
      let b = a + 0.65; b = a + 4 / b; b = a + 3 / b; b = a + 2 / b; b = a + 1 / b;
      c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}
function ninv(p) { // Acklam + one Halley step
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  let q, r, x;
  if (p < 0.02425) { q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  else if (p <= 0.97575) { q = p - 0.5; r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
  else { q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const e = ncdf(x) - p, u = e * SQ2PI * Math.exp(x * x / 2);
  return x - u / (1 + x * u / 2);
}
function brent(f, a, b, tol = 1e-13, maxIter = 300) {
  let fa = f(a), fb = f(b);
  if (!(isFinite(fa) && isFinite(fb)) || fa * fb > 0) return NaN;
  if (Math.abs(fa) < Math.abs(fb)) { [a, b] = [b, a]; [fa, fb] = [fb, fa]; }
  let c = a, fc = fa, d = 0, mflag = true, s, fs;
  for (let i = 0; i < maxIter; i++) {
    if (fb === 0 || Math.abs(b - a) < tol) return b;
    if (fa !== fc && fb !== fc) s = a * fb * fc / ((fa - fb) * (fa - fc)) + b * fa * fc / ((fb - fa) * (fb - fc)) + c * fa * fb / ((fc - fa) * (fc - fb));
    else s = b - fb * (b - a) / (fb - fa);
    const lo = (3 * a + b) / 4;
    if (!((s > Math.min(lo, b) && s < Math.max(lo, b))) || (mflag && Math.abs(s - b) >= Math.abs(b - c) / 2) ||
      (!mflag && Math.abs(s - b) >= Math.abs(c - d) / 2) || (mflag && Math.abs(b - c) < tol) || (!mflag && Math.abs(c - d) < tol)) { s = (a + b) / 2; mflag = true; }
    else mflag = false;
    fs = f(s); d = c; c = b; fc = fb;
    if (fa * fs < 0) { b = s; fb = fs; } else { a = s; fa = fs; }
    if (Math.abs(fa) < Math.abs(fb)) { [a, b] = [b, a]; [fa, fb] = [fb, fa]; }
  }
  return b;
}
function solveBracket(f, lo, hi, grow = 2, tries = 40) { // expand until sign change, then Brent
  let flo = f(lo), fhi = f(hi);
  for (let i = 0; i < tries && flo * fhi > 0; i++) {
    if (Math.abs(flo) < Math.abs(fhi)) { lo -= (hi - lo) * grow; flo = f(lo); } else { hi += (hi - lo) * grow; fhi = f(hi); }
  }
  return flo * fhi > 0 ? NaN : brent(f, lo, hi);
}
function golden(f, a, b, tol = 1e-9) {
  const g = (Math.sqrt(5) - 1) / 2; let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d);
  while (Math.abs(b - a) > tol) { if (fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); } }
  return (a + b) / 2;
}
function nelderMead(f, x0, step = 0.1, iters = 600, tol = 1e-12) {
  const n = x0.length; let S = [x0.slice()];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += (x[i] === 0 ? step : step * Math.max(1, Math.abs(x[i]))); S.push(x); }
  let F = S.map(f);
  for (let it = 0; it < iters; it++) {
    const idx = F.map((v, i) => i).sort((i, j) => F[i] - F[j]); S = idx.map(i => S[i]); F = idx.map(i => F[i]);
    if (Math.abs(F[n] - F[0]) < tol) break;
    const cen = new Array(n).fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cen[j] += S[i][j] / n;
    const pt = t => cen.map((c, j) => c + t * (S[n][j] - c));
    const xr = pt(-1), fr = f(xr);
    if (fr < F[0]) { const xe = pt(-2), fe = f(xe); if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; } }
    else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
    else { const xc = pt(fr < F[n] ? -0.5 : 0.5), fcv = f(xc);
      if (fcv < Math.min(fr, F[n])) { S[n] = xc; F[n] = fcv; }
      else { for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); } } }
  }
  let k = 0; for (let i = 1; i <= n; i++) if (F[i] < F[k]) k = i;
  return { x: S[k], f: F[k] };
}
function linsolve(A, b) { // Gaussian elimination, partial pivoting
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; if (Math.abs(M[c][c]) < 1e-300) return null;
    for (let r = c + 1; r < n; r++) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  const x = new Array(n); for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j]; x[r] = s / M[r][r]; }
  return x;
}
function ols(X, y) { const k = X[0].length, A = [...Array(k)].map(() => new Array(k).fill(0)), v = new Array(k).fill(0);
  X.forEach((r, i) => { for (let a = 0; a < k; a++) { v[a] += r[a] * y[i]; for (let b = 0; b < k; b++) A[a][b] += r[a] * r[b]; } }); return linsolve(A, v); }
function cholesky(A) { const n = A.length, L = [...Array(n)].map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = A[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 0)) : (L[j][j] > 0 ? s / L[j][j] : 0); } return L; }
function lgamma(x) {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1; let a = c[0]; const t = x + 7.5; for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function rng(seed) { // mulberry32 + Box–Muller
  let s = (seed >>> 0) || 1, spare = null;
  const u = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = () => { if (spare !== null) { const v = spare; spare = null; return v; } let a; do a = u(); while (a <= 1e-300); const b = u(), r = Math.sqrt(-2 * Math.log(a)); spare = r * Math.sin(2 * Math.PI * b); return r * Math.cos(2 * Math.PI * b); };
  return { u, n };
}
function rgamma(R, k) { if (k < 1) return rgamma(R, k + 1) * Math.pow(R.u(), 1 / k);
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) { let x, v; do { x = R.n(); v = 1 + c * x; } while (v <= 0); v = v * v * v; const uu = R.u();
    if (uu < 1 - 0.0331 * x * x * x * x || Math.log(uu) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v; } }
function rpois(R, mu) {
  if (mu < 30) { const L = Math.exp(-mu); let k = 0, p = 1; do { k++; p *= R.u(); } while (p > L); return k - 1; }
  const sl = Math.sqrt(mu), ll = Math.log(mu), b = 0.931 + 2.53 * sl, a = -0.059 + 0.02483 * b, ia = 1.1239 + 1.1328 / (b - 3.4), vr = 0.9277 - 3.6224 / (b - 2);
  for (;;) { const U = R.u() - 0.5, V = R.u(), us = 0.5 - Math.abs(U), k = Math.floor((2 * a / us + b) * U + mu + 0.43);
    if (us >= 0.07 && V <= vr) return k; if (k < 0 || (us < 0.013 && V > us)) continue;
    if (Math.log(V) + Math.log(ia) - Math.log(a / (us * us) + b) <= -mu + k * ll - lgamma(k + 1)) return k; }
}
function rncchisq(R, d, lam) { if (d > 1) { const z = R.n() + Math.sqrt(lam); return z * z + 2 * rgamma(R, (d - 1) / 2); }
  return 2 * rgamma(R, d / 2 + rpois(R, lam / 2)); }
Object.assign(E, { npdf, ncdf, ninv, brent, solveBracket, golden, nelderMead, linsolve, ols, cholesky, lgamma, rng, rgamma, rpois, rncchisq });

/* ---------------- dates, calendars (weekends only), day counts ---------------- */
const DAY = 86400000;
const ymd = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
const toYMD = s => { const t = new Date(s * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dim = (y, m) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const dow = s => (((s % 7) + 7 + 4) % 7);
const isWk = s => { const w = dow(s); return w === 0 || w === 6; };
function addMonths(s, n, eom = false) { const { y, m, d } = toYMD(s); let mm = m - 1 + n; const yy = y + Math.floor(mm / 12); mm = ((mm % 12) + 12) % 12;
  const D = dim(yy, mm + 1); return ymd(yy, mm + 1, eom && d === dim(y, m) ? D : Math.min(d, D)); }
function adjust(s, bdc = 'MF') { if (bdc === 'NONE') return s; let t = s;
  if (bdc === 'P') { while (isWk(t)) t--; return t; }
  while (isWk(t)) t++;
  if (bdc === 'MF' && toYMD(t).m !== toYMD(s).m) { t = s; while (isWk(t)) t--; }
  return t; }
function addBD(s, n) { let t = s; if (n === 0) return adjust(t, 'F'); const st = n > 0 ? 1 : -1; let k = 0; while (k < Math.abs(n)) { t += st; if (!isWk(t)) k++; } return t; }
function parseDate(str) { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(str).trim()); return m ? ymd(+m[1], +m[2], +m[3]) : NaN; }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = s => { const { y, m, d } = toYMD(s); return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };
const fmtD = s => { const { y, m, d } = toYMD(s); return `${d} ${MON[m - 1]} ${y}`; };
function parseTenor(t) { const m = /^\s*(\d+)\s*([DWMY])\s*$/i.exec(String(t)); if (/^O\/?N$/i.test(String(t).trim())) return { n: 1, u: 'D' }; return m ? { n: +m[1], u: m[2].toUpperCase() } : null; }
const tenorMonths = T => T.u === 'Y' ? 12 * T.n : T.u === 'M' ? T.n : T.u === 'W' ? T.n * 7 / 30.4375 : T.n / 30.4375;
function addTenor(s, T) { if (T.u === 'D') return addBD(s, T.n); if (T.u === 'W') return s + 7 * T.n; return addMonths(s, T.u === 'Y' ? 12 * T.n : T.n); }
function yf(dc, d1, d2, ref) {
  switch (dc) {
    case 'ACT/360': return (d2 - d1) / 360;
    case 'ACT/365F': case 'YEARS': return (d2 - d1) / 365;
    case 'ACT/ACT ISDA': { if (d2 < d1) return -yf(dc, d2, d1); const y1 = toYMD(d1).y, y2 = toYMD(d2).y;
      if (y1 === y2) return (d2 - d1) / (isLeap(y1) ? 366 : 365);
      return (ymd(y1 + 1, 1, 1) - d1) / (isLeap(y1) ? 366 : 365) + (y2 - y1 - 1) + (d2 - ymd(y2, 1, 1)) / (isLeap(y2) ? 366 : 365); }
    case 'ACT/ACT ICMA': { if (ref && ref.months && !ref.start) return icmaYF(d1, d2, ref.months, ref.anchor || d2); if (!ref) return (d2 - d1) / 365.25; return (d2 - d1) / ((12 / ref.months) * (ref.end - ref.start)); }
    case '30/360': { const a = toYMD(d1), b = toYMD(d2); let D1 = a.d, D2 = b.d; if (D1 === 31) D1 = 30; if (D2 === 31 && D1 >= 30) D2 = 30; return (360 * (b.y - a.y) + 30 * (b.m - a.m) + (D2 - D1)) / 360; }
    case '30E/360': { const a = toYMD(d1), b = toYMD(d2); return (360 * (b.y - a.y) + 30 * (b.m - a.m) + (Math.min(b.d, 30) - Math.min(a.d, 30))) / 360; }
    /* 2021 ISDA Definitions §4.6.1 additions: 30E/360 (ISDA) needs the Termination Date; Act/365L uses the year of the later date */
    case '30E/360 ISDA': { const a = toYMD(d1), b = toYMD(d2), lastFeb = x => x.m === 2 && x.d === (isLeap(x.y) ? 29 : 28);
      const D1 = a.d === 31 || lastFeb(a) ? 30 : a.d, D2 = b.d === 31 || (lastFeb(b) && !(ref && ref.term === d2)) ? 30 : b.d;
      return (360 * (b.y - a.y) + 30 * (b.m - a.m) + (D2 - D1)) / 360; }
    case 'ACT/365L': return (d2 - d1) / (isLeap(toYMD(d2).y) ? 366 : 365);
    case '1/1': return 1;
  }
  return (d2 - d1) / 365;
}
/* Act/Act (ICMA): ICMA Rule 251 with notional periods stepped back from the regular-schedule anchor, so stubs are handled */
function icmaYF(d1, d2, months, anchor) { if (!(d2 > d1)) return 0;
  let k0 = 0; while (addMonths(anchor, months * k0, false) < d2) k0++;
  let s = 0; for (let k = k0; ; k--) { const hi = addMonths(anchor, months * k, false), lo = addMonths(anchor, months * (k - 1), false); if (hi <= d1) break;
    const a = Math.max(lo, d1), b = Math.min(hi, d2); if (b > a) s += (b - a) / (hi - lo) * months / 12; }
  return s; }
/* schedule generated backward from the unadjusted end date; a stub shorter than 8 days is merged */
function schedule(start, uEnd, months, bdc = 'MF', payLag = 0) {
  const u = [uEnd]; for (let k = 1; ; k++) { const d = addMonths(uEnd, -months * k); if (d <= start + 7) break; u.unshift(d); }
  u.unshift(start);
  const P = [];
  for (let i = 0; i < u.length - 1; i++) { const s = i === 0 ? start : adjust(u[i], bdc), e = adjust(u[i + 1], bdc);
    P.push({ uStart: u[i], uEnd: u[i + 1], start: s, end: e, pay: payLag ? addBD(e, payLag) : e }); }
  return P;
}
Object.assign(E, { ymd, toYMD, isLeap, addMonths, adjust, addBD, parseDate, iso, fmtD, parseTenor, tenorMonths, addTenor, yf, icmaYF, schedule, isWk, dow });

/* ---------------- discount curves ---------------- */
class Curve {
  constructor(ts, dfs, interp = 'loglinear', meta = {}) { this.t = [0, ...ts]; this.L = [0, ...dfs.map(Math.log)]; this.interp = interp; this.meta = meta; }
  df(t) {
    if (!(t > 0)) return 1; const T = this.t, L = this.L, n = T.length - 1;
    if (n === 0) return 1;
    if (this.interp === 'linearzero') {
      const z = i => -L[i] / T[i];
      if (t <= T[1]) return Math.exp(-z(1) * t);
      if (t >= T[n]) return Math.exp(-z(n) * t);
      let i = 1; while (T[i] < t) i++; const w = (t - T[i - 1]) / (T[i] - T[i - 1]);
      return Math.exp(-((1 - w) * z(i - 1) + w * z(i)) * t);
    }
    if (t >= T[n]) { const f = -(L[n] - L[n - 1]) / (T[n] - T[n - 1]); return Math.exp(L[n] - f * (t - T[n])); }
    let i = 1; while (T[i] < t) i++; const w = (t - T[i - 1]) / (T[i] - T[i - 1]);
    return Math.exp(L[i - 1] + w * (L[i] - L[i - 1]));
  }
  zero(t) { return t > 1e-9 ? -Math.log(this.df(t)) / t : this.fwd(0); }               // (2.1.3) continuous yield
  fwd(t) { const h = 1e-4, a = Math.max(t - h, 0), b = Math.max(t, 0) + h; return (Math.log(this.df(a)) - Math.log(this.df(b))) / (b - a); } // (2.1.4)
  fwdC(t1, t2) { return (Math.log(this.df(t1)) - Math.log(this.df(t2))) / (t2 - t1); } // (2.1.2)
  shifted(bp) { const s = bp / 1e4; const c = Object.create(Curve.prototype); Object.assign(c, this); c.df = t => this.df(t) * Math.exp(-s * Math.max(t, 0)); c.base = this; return c; }
}
E.Curve = Curve;
E.flatCurve = r => new Curve([50], [Math.exp(-r * 50)], 'loglinear');
E.fnCurve = (dfFn, meta = {}) => { const c = Object.create(Curve.prototype); c.df = t => (t > 0 ? dfFn(t) : 1); c.meta = meta; c.t = [0]; c.L = [0]; return c; };

/* market quote -> instrument with a pv(curve) function (single-curve, par quotes) */
function makeInst(mkt, val, q) {
  const r = q.rate / 100, T = parseTenor(q.tenor), kind = q.kind || mkt.curve.kind, tm = d => (d - val) / 365;
  if (!T) return null;
  if (kind === 'depo') {
    const on = T.u === 'D' && T.n === 1, start = on ? val : addBD(val, mkt.ois.spotLag), end = on ? addBD(val, 1) : adjust(addTenor(start, T), 'MF');
    const a = yf(mkt.rfr.dc, start, end);
    return { q, kind, pillar: end, label: q.tenor, desc: `${mkt.rfr.name} deposit, ${mkt.rfr.dc}`, pv: c => c.df(tm(start)) - c.df(tm(end)) * (1 + r * a) };
  }
  if (kind === 'ois') {
    const o = mkt.ois, start = addBD(val, o.spotLag), mo = tenorMonths(T);
    const uEnd = T.u === 'D' || T.u === 'W' ? addTenor(start, T) : addMonths(start, Math.round(mo));
    const per = mo <= o.bulletMonths + 1e-9 ? [{ start, end: adjust(uEnd, o.bdc), pay: addBD(adjust(uEnd, o.bdc), o.payLag) }] : schedule(start, uEnd, o.fixedMonths, o.bdc, o.payLag);
    const acc = per.map(p => yf(o.fixedDC, p.start, p.end));
    return { q, kind, pillar: per[per.length - 1].end, label: q.tenor, per, desc: `${mkt.rfr.name} OIS, fixed ${o.fixedDC}`,
      pv: c => per.reduce((s, p, i) => s + (c.df(tm(p.start)) / c.df(tm(p.end)) - 1 - r * acc[i]) * c.df(tm(p.pay)), 0) };
  }
  // par government bond: price = par at settlement
  const b = mkt.bond, settle = addBD(val, b.settleLag), uEnd = addMonths(settle, Math.round(tenorMonths(T)));
  const per = schedule(settle, uEnd, b.months, 'NONE', 0).map(p => ({ ...p, pay: adjust(p.end, 'F') }));
  return { q, kind: 'bond', pillar: per[per.length - 1].pay, label: q.tenor, per, desc: `${b.name} par yield`,
    pv: c => per.reduce((s, p) => s + (r * b.months / 12) * c.df(tm(p.pay)), 0) + c.df(tm(per[per.length - 1].pay)) - c.df(tm(settle)) };
}
E.buildCurve = function (mkt, val, opts = {}) {
  const interp = opts.interp || 'loglinear', quotes = (opts.quotes || mkt.curve.quotes).filter(q => isFinite(q.rate) && parseTenor(q.tenor));
  const insts = quotes.map(q => makeInst(mkt, val, q)).filter(Boolean).sort((a, b) => a.pillar - b.pillar);
  const ts = [], dfs = [], used = [];
  for (const ins of insts) {
    const t = (ins.pillar - val) / 365; if (ts.length && t <= ts[ts.length - 1] + 1e-9) continue;
    const D = brent(D => ins.pv(new Curve([...ts, t], [...dfs, D], interp)), 0.005, 2.5);
    if (!isFinite(D)) continue; ts.push(t); dfs.push(D); ins.t = t; used.push(ins);
  }
  const curve = new Curve(ts, dfs, interp, { val, mkt: mkt.id });
  used.forEach(i => { i.err = i.pv(curve); i.df = curve.df(i.t); i.zero = curve.zero(i.t); });
  return { curve, insts: used };
};
/* rate conversions */
E.zeroToComp = (z, t, comp) => { // z = continuous zero rate; comp: 'cont'|'simple'|m (periods per year)
  if (comp === 'cont') return z; const D = Math.exp(-z * t); if (comp === 'simple') return (1 / D - 1) / t; return comp * (Math.pow(1 / D, 1 / (comp * t)) - 1); };
E.compToDF = (r, t, comp) => comp === 'cont' ? Math.exp(-r * t) : comp === 'simple' ? 1 / (1 + r * t) : Math.pow(1 + r / comp, -comp * t);

/* ---------------- option formulas (Black, Bachelier, shifted Black) ---------------- */
function black(F, K, s, T, cp = 1) { // undiscounted, cp=1 call / -1 put  (Black 1976, notes Prop 4.5)
  if (T <= 0 || s <= 0) return Math.max(cp * (F - K), 0);
  if (F <= 0 || K <= 0) return NaN;
  const v = s * Math.sqrt(T), d1 = (Math.log(F / K) + v * v / 2) / v, d2 = d1 - v;
  return cp * (F * ncdf(cp * d1) - K * ncdf(cp * d2));
}
function bach(F, K, sn, T, cp = 1) { if (T <= 0 || sn <= 0) return Math.max(cp * (F - K), 0);
  const v = sn * Math.sqrt(T), d = (F - K) / v; return cp * (F - K) * ncdf(cp * d) + v * npdf(d); }
function optPrice(model, F, K, vol, T, cp, shift = 0) {
  if (model === 'normal') return bach(F, K, vol, T, cp);
  if (model === 'shifted') return black(F + shift, K + shift, vol, T, cp);
  return black(F, K, vol, T, cp);
}
function impliedVol(model, price, F, K, T, cp, shift = 0) {
  const intr = Math.max(cp * (F - K), 0); if (!(price > intr - 1e-14)) return NaN;
  const hi = model === 'normal' ? 0.5 : 10;
  return brent(v => optPrice(model, F, K, v, T, cp, shift) - price, 1e-9, hi, 1e-14);
}
function convertVol(fromModel, vol, toModel, F, K, T, shift = 0) { const p = optPrice(fromModel, F, K, vol, T, F >= K ? -1 : 1, shift); return impliedVol(toModel, p, F, K, T, F >= K ? -1 : 1, shift); }
function d12(F, K, s, T) { const v = s * Math.sqrt(T), d1 = (Math.log(F / K) + v * v / 2) / v; return [d1, d1 - v]; }
Object.assign(E, { black, bach, optPrice, impliedVol, convertVol, d12 });

/* ---------------- swaps, caps/floors, swaptions on a market ---------------- */
const tau = (val, d) => (d - val) / 365;
function legSchedule(start, months, freqM, dc, bdc, payLag) {
  const per = months <= freqM + 1e-9 ? [{ start, end: adjust(addMonths(start, months), bdc) }] : schedule(start, addMonths(start, months), freqM, bdc, 0);
  return per.map(p => ({ ...p, pay: payLag ? addBD(p.end, payLag) : p.end, acc: yf(dc, p.start, p.end) }));
}
const oisFreq = (o, months) => months <= o.bulletMonths + 1e-9 ? months : o.fixedMonths;
/* forward simple rate over [s,e] with accrual a; projection curve may differ from discount curve (multi-curve) */
const fwdRate = (proj, val, s, e, a) => (proj.df(tau(val, s)) / proj.df(tau(val, e)) - 1) / a;

E.swap = function (disc, mkt, val, p) {
  const o = mkt.ois, start = p.fwdMonths ? adjust(addMonths(addBD(val, o.spotLag), p.fwdMonths), 'MF') : addBD(val, o.spotLag);
  const useTerm = p.index === 'term' && mkt.term, proj = useTerm ? p.proj : disc;
  const fixed = legSchedule(start, p.months, useTerm ? mkt.term.fixedMonths : oisFreq(o, p.months), useTerm ? mkt.term.fixedDC : o.fixedDC, o.bdc, useTerm ? 0 : o.payLag);
  const flt = useTerm ? legSchedule(start, p.months, mkt.term.months, mkt.term.dc, o.bdc, 0) : fixed.map(x => ({ ...x, acc: yf(mkt.rfr.dc, x.start, x.end) }));
  const A = fixed.reduce((s, x) => s + x.acc * disc.df(tau(val, x.pay)), 0);
  flt.forEach(x => { x.fwd = fwdRate(proj, val, x.start, x.end, x.acc); x.df = disc.df(tau(val, x.pay)); });
  fixed.forEach(x => { x.df = disc.df(tau(val, x.pay)); });
  const FL = flt.reduce((s, x) => s + x.acc * x.fwd * x.df, 0), par = FL / A, K = isFinite(p.K) ? p.K : par;
  const N = p.notional || 1, sign = p.payer ? 1 : -1, pv = sign * N * (FL - K * A);
  return { start, end: fixed[fixed.length - 1].end, fixed, flt, A, FL, par, K, pv, dv01: N * A * 1e-4, telescoped: (disc.df(tau(val, start)) - disc.df(tau(val, fixed[fixed.length - 1].end))) / A };
};

/* variance time for a caplet on [Ts,Te]: forward-looking fixes at Ts; backward-looking per notes Prop 4.10 (vol to Te);
   backward-looking with linear vol decay inside the accrual period (Lyashenko–Mercurio 2019) */
function varTime(rateType, Ts, Te) {
  if (rateType === 'forward') return Math.max(Ts, 0);
  if (rateType === 'backward-notes') return Math.max(Te, 0);
  if (Te <= 0) return 0; if (Ts >= 0) return Ts + (Te - Ts) / 3;
  return Math.pow(Te, 3) / (3 * Math.pow(Te - Ts, 2));
}
E.varTime = varTime;
E.capFloor = function (disc, mkt, val, p) {
  const proj = p.proj || disc, start = p.start || addBD(val, mkt.ois.spotLag);
  const per = schedule(start, addMonths(start, p.months), p.freqMonths, 'MF', p.payLag || 0);
  const cp = p.isCap ? 1 : -1, N = p.notional || 1;
  const rows = per.map((x, i) => {
    const Ts = tau(val, x.start), Te = tau(val, x.end), Tp = tau(val, x.pay), acc = p.notesAccrual ? (x.end - x.start) / 365 : yf(p.dc, x.start, x.end);
    const F = (proj.df(Ts) / proj.df(Te) - 1) / acc, DF = disc.df(Tp), Tv = varTime(p.rateType, Ts, Te);
    const skip = (p.rateType === 'forward' && i === 0 && !p.includeFirst) || Tv <= 0;
    const u = skip ? 0 : optPrice(p.model, F, p.K, p.vol, Tv, cp, p.shift);
    const row = { i, start: x.start, end: x.end, pay: x.pay, Ts, Te, Tv, acc, F, DF, skip, unit: u, pv: N * acc * DF * u };
    if (p.model !== 'normal' && !skip) { const s = p.model === 'shifted' ? p.shift : 0; [row.d1, row.d2] = d12(F + s, p.K + s, p.vol, Tv); }
    return row;
  });
  const total = rows.reduce((s, r) => s + r.pv, 0), annuity = rows.reduce((s, r) => s + (r.skip ? 0 : r.acc * r.DF), 0);
  return { rows, total, bp: total / N / annuity * 1e4, annuity, per };
};
E.flatCapVol = function (disc, mkt, val, p, price) { return brent(v => E.capFloor(disc, mkt, val, { ...p, vol: v }).total - price, 1e-9, p.model === 'normal' ? 0.5 : 10); };

E.swaption = function (disc, mkt, val, p) {
  const o = mkt.ois, exp = adjust(addMonths(val, p.expiryMonths), 'MF'), start = addBD(exp, o.spotLag);
  const useTerm = p.index === 'term' && mkt.term, proj = useTerm ? p.proj : disc;
  const fixed = legSchedule(start, p.tenorMonths, useTerm ? mkt.term.fixedMonths : oisFreq(o, p.tenorMonths), useTerm ? mkt.term.fixedDC : o.fixedDC, o.bdc, useTerm ? 0 : o.payLag);
  const flt = useTerm ? legSchedule(start, p.tenorMonths, mkt.term.months, mkt.term.dc, o.bdc, 0) : fixed.map(x => ({ ...x, acc: yf(mkt.rfr.dc, x.start, x.end) }));
  const A = fixed.reduce((s, x) => s + x.acc * disc.df(tau(val, x.pay)), 0);
  const FL = flt.reduce((s, x) => s + x.acc * fwdRate(proj, val, x.start, x.end, x.acc) * disc.df(tau(val, x.pay)), 0);
  const S = FL / A, K = isFinite(p.K) ? p.K : S, T = tau(val, exp), cp = p.payer ? 1 : -1, N = p.notional || 1;
  const unit = optPrice(p.model, S, K, p.vol, T, cp, p.shift), pv = N * A * unit;
  const bump = (f) => N * A * f;
  const dS = 1e-5, delta = bump((optPrice(p.model, S + dS, K, p.vol, T, cp, p.shift) - optPrice(p.model, S - dS, K, p.vol, T, cp, p.shift)) / (2 * dS)) * 1e-4;
  const dv = p.model === 'normal' ? 1e-4 : 0.01, vega = bump(optPrice(p.model, S, K, p.vol + dv, T, cp, p.shift) - unit);
  // Prop 4.15: payer swaption <= portfolio of caplets all expiring at Ti
  const bound = fixed.reduce((s, x) => s + x.acc * disc.df(tau(val, x.pay)) * optPrice(p.model, fwdRate(proj, val, x.start, x.end, x.acc), K, p.vol, T, cp, p.shift), 0) * N;
  const res = { exp, start, end: fixed[fixed.length - 1].end, T, A, S, K, unit, pv, bp: unit * 1e4, delta, vega, fixed, flt, bound };
  if (p.model !== 'normal') { const s = p.model === 'shifted' ? p.shift : 0; [res.d1, res.d2] = d12(S + s, K + s, p.vol, T); }
  return res;
};

/* ---------------- short-rate models (Chapter 1) ---------------- */
const vas = {   // dr = (a - b r) dt + sigma dB     (1.1.1)
  mean: (p, t) => p.r0 * Math.exp(-p.b * t) + p.a / p.b * (1 - Math.exp(-p.b * t)),
  vari: (p, t) => p.s * p.s / (2 * p.b) * (1 - Math.exp(-2 * p.b * t)),
  C: (p, x) => -(1 - Math.exp(-p.b * x)) / p.b,                                                 // (1.4.16)
  A: (p, x) => { const { a, b, s } = p; return (4 * a * b - 3 * s * s) / (4 * b ** 3) + (s * s - 2 * a * b) / (2 * b * b) * x + (s * s - a * b) / b ** 3 * Math.exp(-b * x) - s * s / (4 * b ** 3) * Math.exp(-2 * b * x); }, // (1.4.17)
  P: (p, x, r) => Math.exp(vas.A(p, x) + (r === undefined ? p.r0 : r) * vas.C(p, x)),       // (1.4.15)
  y: (p, x, r) => -Math.log(vas.P(p, x, r)) / x,
  f: (p, x, r) => { const { a, b, s } = p, e = Math.exp(-b * x), rr = r === undefined ? p.r0 : r; return rr * e + a / b * (1 - e) - s * s / (2 * b * b) * (1 - e) ** 2; }, // (2.1.9)
  pNeg: (p, t) => ncdf(-vas.mean(p, t) / Math.sqrt(vas.vari(p, t))),
  zbo: (p, T, S, K, cp = 1) => { // Prop 4.3 / Jamshidian: option at T on P(T,S)
    const PT = vas.P(p, T), PS = vas.P(p, S), v = p.s / p.b * (1 - Math.exp(-p.b * (S - T))) * Math.sqrt((1 - Math.exp(-2 * p.b * T)) / (2 * p.b));
    const h = Math.log(PS / (K * PT)) / v + v / 2; return { price: cp * (PS * ncdf(cp * h) - K * PT * ncdf(cp * (h - v))), v, h, PT, PS }; }
};
const cir = {   // dr = beta (alpha - r) dt + sigma sqrt(r) dB     (1.1.5)
  mean: (p, t) => p.r0 * Math.exp(-p.be * t) + p.al * (1 - Math.exp(-p.be * t)),
  vari: (p, t) => { const e = Math.exp(-p.be * t); return p.r0 * p.s * p.s / p.be * (e - e * e) + p.al * p.s * p.s / (2 * p.be) * (1 - e) ** 2; },
  feller: p => 2 * p.al * p.be >= p.s * p.s,
  B: (p, x) => { const g = Math.sqrt(p.be ** 2 + 2 * p.s ** 2), e = Math.exp(g * x); return 2 * (e - 1) / ((g + p.be) * (e - 1) + 2 * g); },
  A: (p, x) => { const g = Math.sqrt(p.be ** 2 + 2 * p.s ** 2), e = Math.exp(g * x); return Math.pow(2 * g * Math.exp((p.be + g) * x / 2) / ((g + p.be) * (e - 1) + 2 * g), 2 * p.be * p.al / p.s ** 2); },
  P: (p, x, r) => cir.A(p, x) * Math.exp(-cir.B(p, x) * (r === undefined ? p.r0 : r)),
  y: (p, x, r) => -Math.log(cir.P(p, x, r)) / x,
  statPdf: (p, x) => { const k = 2 * p.al * p.be / p.s ** 2, th = p.s ** 2 / (2 * p.be); return x <= 0 ? 0 : Math.exp((k - 1) * Math.log(x) - x / th - lgamma(k) - k * Math.log(th)); } // (1.1.7)
};
E.vas = vas; E.cir = cir;

/* path simulation: returns {t, paths (nShow), terminal values, mc bond price with s.e.} */
E.simulate = function (model, p, opt) {
  const { T, steps, paths, seed = 7, nShow = 12, scheme = 'exact' } = opt, R = rng(seed), dt = T / steps;
  const show = [], term = new Float64Array(paths), disc = new Float64Array(paths); let neg = 0;
  for (let k = 0; k < paths; k++) {
    let r = p.r0, I = 0; const keep = k < nShow ? [r] : null;
    for (let i = 0; i < steps; i++) {
      const r0 = r;
      if (model === 'vasicek') {
        if (scheme === 'exact') { const e = Math.exp(-p.b * dt); r = r * e + p.a / p.b * (1 - e) + p.s * Math.sqrt((1 - e * e) / (2 * p.b)) * R.n(); }
        else r = r + (p.a - p.b * r) * dt + p.s * Math.sqrt(dt) * R.n();                         // (1.1.4)
      } else if (model === 'cir') {
        if (scheme === 'exact') { const e = Math.exp(-p.be * dt), c = p.s * p.s * (1 - e) / (4 * p.be), d = 4 * p.be * p.al / (p.s * p.s); r = c * rncchisq(R, d, Math.max(r, 0) * e / c); }
        else r = Math.max(0, r + p.be * (p.al - r) * dt + p.s * Math.sqrt(Math.max(r, 0) * dt) * R.n()); // notes' Listing 1.5
      } else if (model === 'dothan') { r = r * Math.exp((p.mu - p.s * p.s / 2) * dt + p.s * Math.sqrt(dt) * R.n()); }  // (1.4.21)
      else if (model === 'cev') { r = r > 0 ? Math.max(0, r + (p.be * Math.pow(r, p.g - 1) + p.al * r) * dt + p.s * Math.pow(r, p.g / 2) * Math.sqrt(dt) * R.n()) : 0; } // (1.1.8)
      I += 0.5 * (r0 + r) * dt; if (keep) keep.push(r);
    }
    term[k] = r; disc[k] = Math.exp(-I); if (r < 0) neg++; if (keep) show.push(keep);
  }
  let m = 0; for (const v of disc) m += v; m /= paths; let v2 = 0; for (const v of disc) v2 += (v - m) ** 2;
  const tm = Array.from({ length: steps + 1 }, (_, i) => i * dt);
  return { t: tm, show, term, P: m, se: Math.sqrt(v2 / (paths - 1) / paths), negShare: neg / paths };
};

/* Crank–Nicolson for the bond pricing PDE (1.4.3): F_tau = mu F_r + 1/2 sig^2 F_rr - r F, F(0,r)=1 */
E.pdeZCB = function (model, p, T, r0, opt = {}) {
  const M = opt.M || 400, N = opt.N || 400; let rmin, rmax;
  if (model === 'vasicek') { const m = p.a / p.b, sd = p.s / Math.sqrt(2 * p.b); rmin = Math.min(r0, m) - 7 * sd - 0.05; rmax = Math.max(r0, m) + 7 * sd + 0.05; }
  else { rmin = 0; rmax = Math.max(r0, p.al) * 4 + 6 * p.s; }
  const h = (rmax - rmin) / M, k = T / N, r = Array.from({ length: M + 1 }, (_, i) => rmin + i * h);
  const mu = model === 'vasicek' ? x => p.a - p.b * x : x => p.be * (p.al - x), s2 = model === 'vasicek' ? () => p.s * p.s : x => p.s * p.s * Math.max(x, 0);
  let F = new Float64Array(M + 1).fill(1);
  const lo = new Float64Array(M + 1), di = new Float64Array(M + 1), up = new Float64Array(M + 1), al = new Float64Array(M + 1), bl = new Float64Array(M + 1), gl = new Float64Array(M + 1);
  for (let i = 0; i <= M; i++) {
    let a, b, c;
    if (i === 0) { const m = mu(r[0]); a = 0; b = -m / h - r[0]; c = m / h; if (m < 0) { b = -r[0]; c = 0; } }
    else if (i === M) { const m = mu(r[M]); a = -m / h; b = m / h - r[M]; c = 0; if (m > 0) { a = 0; b = -r[M]; } }
    else { const m = mu(r[i]), v = s2(r[i]); a = v / (2 * h * h) - m / (2 * h); b = -v / (h * h) - r[i]; c = v / (2 * h * h) + m / (2 * h); }
    al[i] = a; bl[i] = b; gl[i] = c; lo[i] = -0.5 * k * a; di[i] = 1 - 0.5 * k * b; up[i] = -0.5 * k * c;
  }
  const rhs = new Float64Array(M + 1), cp = new Float64Array(M + 1), dp = new Float64Array(M + 1);
  for (let n = 0; n < N; n++) {
    for (let i = 0; i <= M; i++) rhs[i] = F[i] + 0.5 * k * ((i > 0 ? al[i] * F[i - 1] : 0) + bl[i] * F[i] + (i < M ? gl[i] * F[i + 1] : 0));
    cp[0] = up[0] / di[0]; dp[0] = rhs[0] / di[0];
    for (let i = 1; i <= M; i++) { const m = di[i] - lo[i] * cp[i - 1]; cp[i] = up[i] / m; dp[i] = (rhs[i] - lo[i] * dp[i - 1]) / m; }
    F[M] = dp[M]; for (let i = M - 1; i >= 0; i--) F[i] = dp[i] - cp[i] * F[i + 1];
  }
  const j = Math.min(M - 1, Math.max(0, Math.floor((r0 - rmin) / h))), w = (r0 - r[j]) / h;
  return (1 - w) * F[j] + w * F[j + 1];
};

/* Vasicek calibration by OLS, notes (1.2.2)-(1.2.3), plus the exact AR(1) mapping */
E.calibVasicek = function (x, dt) {
  const n = x.length - 1; if (n < 3) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let k = 0; k < n; k++) { sx += x[k]; sy += x[k + 1]; sxx += x[k] * x[k]; sxy += x[k] * x[k + 1]; }
  const beta = (sxy - sx * sy / n) / (sxx - sx * sx / n), adt = (sy - beta * sx) / n;          // 1 - b dt, a dt
  let ss = 0; for (let k = 0; k < n; k++) ss += (x[k + 1] - beta * x[k] - adt) ** 2;
  const s2dt = ss / (n - 1);                                                                     // (1.2.3)
  const notes = { b: (1 - beta) / dt, a: adt / dt, s: Math.sqrt(s2dt / dt) };
  const mapx = bt => bt > 0 && bt < 1 ? (() => { const b = -Math.log(bt) / dt, mean = adt / (1 - beta); return { b, a: b * mean, s: Math.sqrt(s2dt * 2 * b / (1 - bt * bt)) }; })() : null;
  const exact = mapx(beta), betaC = beta + (1 + 3 * beta) / n, corrected = mapx(betaC);        // Kendall / Marriott–Pope small-sample bias of the AR(1) slope
  const seB = Math.sqrt(Math.max(1 - beta * beta, 0) / n) / (beta * dt);
  return { n, beta, betaC, adt, s2dt, notes, exact, corrected, seB, longRun: adt / (1 - beta), halfLife: exact ? Math.log(2) / exact.b : NaN };
};

/* Hull–White fitted to today's curve (extension of (1.1.10)); x OU, r = x + alpha(t) */
E.hw = function (curve, b, s) {
  const f0 = t => curve.fwd(t), B = (t, T) => (1 - Math.exp(-b * (T - t))) / b;
  const P = (t, T, r) => curve.df(T) / curve.df(t) * Math.exp(B(t, T) * f0(t) - s * s / (4 * b) * (1 - Math.exp(-2 * b * t)) * B(t, T) ** 2 - B(t, T) * r);
  const zbo = (T, S, K, cp = 1) => { const v = s * B(T, S) * Math.sqrt((1 - Math.exp(-2 * b * T)) / (2 * b)), PT = curve.df(T), PS = curve.df(S), h = Math.log(PS / (K * PT)) / v + v / 2;
    return cp * (PS * ncdf(cp * h) - K * PT * ncdf(cp * (h - v))); };
  const swaption = (T, pays, cpns, cp = 1) => { // Jamshidian: payer = put on coupon bond
    const g = r => cpns.reduce((acc, c, i) => acc + c * P(T, pays[i], r), 0) - 1, rs = solveBracket(g, -0.5, 0.5);
    return cpns.reduce((acc, c, i) => acc + c * zbo(T, pays[i], P(T, pays[i], rs), -cp), 0); };
  return { P, zbo, swaption, B, alpha: t => f0(t) + s * s / (2 * b * b) * (1 - Math.exp(-b * t)) ** 2 };
};

/* Black–Derman–Toy one-step tree (Exercise 1.15) */
E.bdt1 = function (P01, P02, sig, dt) { const r0 = 100 / P01 - 1, k = Math.exp(2 * sig * Math.sqrt(dt));
  const rd = brent(x => P01 / (2 * (1 + x * k)) + P01 / (2 * (1 + x)) - P02, 1e-9, 5), ru = rd * k;
  return { r0, rd, ru, mu: (sig * Math.sqrt(dt) + Math.log(rd / r0)) / dt, P12u: 100 / (1 + ru), P12d: 100 / (1 + rd) }; };

/* ---------------- coupon bonds with market conventions ---------------- */
E.bond = function (o) { // o: {settle, maturity, cpn (decimal), months, dc, redemption}
  const f = 12 / o.months, sched = schedule(o.issue || addMonths(o.maturity, -o.months * Math.ceil((o.maturity - o.settle) / 365 * f + 2)), o.maturity, o.months, 'NONE', 0);
  const fut = sched.filter(p => p.uEnd > o.settle), cur = fut[0];
  const ref = { start: cur.uStart, end: cur.uEnd, months: o.months };
  const accFrac = o.dc === 'ACT/ACT ICMA' ? (o.settle - cur.uStart) / (cur.uEnd - cur.uStart) : yf(o.dc, cur.uStart, o.settle) * f;
  const w = 1 - accFrac, red = o.redemption || 100, c = o.cpn * 100 / f;
  const cfs = fut.map((p, i) => ({ date: p.uEnd, pay: adjust(p.uEnd, 'F'), amt: c + (i === fut.length - 1 ? red : 0), k: w + i }));
  const dirty = y => cfs.reduce((s, x) => s + x.amt / Math.pow(1 + y / f, x.k), 0);
  const accrued = c * accFrac;
  const ytm = price => brent(y => dirty(y) - (price + accrued), -0.5, 2);
  const risk = y => { const D = dirty(y); let mac = 0, cx = 0; cfs.forEach(x => { const pv = x.amt / Math.pow(1 + y / f, x.k); mac += (x.k / f) * pv; cx += x.k * (x.k + 1) / (f * f) * pv / Math.pow(1 + y / f, 2); });
    mac /= D; const mod = mac / (1 + y / f); return { dirty: D, clean: D - accrued, mac, mod, conv: cx / D, dv01: mod * D * 1e-4 }; };
  return { cfs, accrued, accFrac, w, dirty, ytm, risk, ref, f, c };
};
/* notes' continuous yield (1.4.38), duration and convexity (Exercise 1.16) for the same cash flows */
E.bondNotes = function (cfs, settle, price) { const t = cfs.map(x => (x.date - settle) / 365);
  const F = y => cfs.reduce((s, x, i) => s + x.amt * Math.exp(-t[i] * y), 0), y = brent(z => F(z) - price, -0.5, 2);
  const w = cfs.map((x, i) => x.amt * Math.exp(-t[i] * y) / price), D = w.reduce((s, v, i) => s + v * t[i], 0), C = w.reduce((s, v, i) => s + v * t[i] * t[i], 0);
  return { y, D, C, S2: C - D * D }; };

/* ---------------- forward-curve models (Chapter 2) ---------------- */
E.ns = { // Nelson–Siegel (2.4.2) and Svensson, profile least squares on the decay parameters
  yNS: (q, x) => { const k = x / q.tau; const g = x < 1e-8 ? 1 : (1 - Math.exp(-k)) / k; return q.b0 + q.b1 * g + q.b2 * (g - Math.exp(-k)); },
  ySV: (q, x) => { const k1 = x / q.tau, k2 = x / q.tau2, g1 = x < 1e-8 ? 1 : (1 - Math.exp(-k1)) / k1, g2 = x < 1e-8 ? 1 : (1 - Math.exp(-k2)) / k2;
    return q.b0 + q.b1 * g1 + q.b2 * (g1 - Math.exp(-k1)) + q.b3 * (g2 - Math.exp(-k2)); },
  fNS: (q, x) => q.b0 + q.b1 * Math.exp(-x / q.tau) + q.b2 * (x / q.tau) * Math.exp(-x / q.tau),
  fSV: (q, x) => E.ns.fNS(q, x) + q.b3 * (x / q.tau2) * Math.exp(-x / q.tau2),
  fit(xs, ys, model = 'NS') {
    const rowNS = (x, t) => { const k = x / t, g = (1 - Math.exp(-k)) / k; return [1, g, g - Math.exp(-k)]; };
    const rowSV = (x, t, t2) => { const k = x / t2, g = (1 - Math.exp(-k)) / k; return [...rowNS(x, t), g - Math.exp(-k)]; };
    const sse = (rows) => { const b = ols(rows, ys); if (!b) return { e: Infinity }; let e = 0; rows.forEach((r, i) => { const d = r.reduce((s, v, j) => s + v * b[j], 0) - ys[i]; e += d * d; }); return { e, b }; };
    if (model === 'NS') {
      let best = { e: Infinity }; for (let i = 0; i <= 60; i++) { const t = Math.exp(Math.log(0.08) + i / 60 * Math.log(30 / 0.08)), r = sse(xs.map(x => rowNS(x, t))); if (r.e < best.e) best = { ...r, t }; }
      const lt = golden(l => sse(xs.map(x => rowNS(x, Math.exp(l)))).e, Math.log(best.t) - 0.15, Math.log(best.t) + 0.15, 1e-10), t = Math.exp(lt), r = sse(xs.map(x => rowNS(x, t)));
      return { model, b0: r.b[0], b1: r.b[1], b2: r.b[2], tau: t, rmse: Math.sqrt(r.e / xs.length) };
    }
    let best = { e: Infinity };
    for (let i = 0; i <= 24; i++) for (let j = i + 1; j <= 24; j++) { const t = Math.exp(Math.log(0.1) + i / 24 * Math.log(300)), t2 = Math.exp(Math.log(0.1) + j / 24 * Math.log(300)), r = sse(xs.map(x => rowSV(x, t, t2))); if (r.e < best.e) best = { ...r, t, t2 }; }
    const nm = nelderMead(v => sse(xs.map(x => rowSV(x, Math.exp(v[0]), Math.exp(v[1])))).e, [Math.log(best.t), Math.log(best.t2)], 0.2, 400, 1e-16);
    const t = Math.exp(nm.x[0]), t2 = Math.exp(nm.x[1]), r = sse(xs.map(x => rowSV(x, t, t2)));
    return { model, b0: r.b[0], b1: r.b[1], b2: r.b[2], b3: r.b[3], tau: t, tau2: t2, rmse: Math.sqrt(r.e / xs.length) };
  }
};

/* HJM simulation with sigma(t,T) = s e^{-b(T-t)} starting from today's curve, drift from (2.3.5) */
E.hjm = function (curve, o) {
  const { s, b, horizon, h = 1 / 12, pairs = 600, seed = 11, extra = 10 } = o, R = rng(seed);
  const nT = Math.round((horizon + extra) / h), nS = Math.round(horizon / h), x = Array.from({ length: nT + 1 }, (_, j) => j * h);
  // initial forwards = average forward over each grid interval, so that sum(f0) h reprices P(0,T) exactly (2.1.5)
  const f0 = x.map((t, j) => j < nT ? Math.log(curve.df(t) / curve.df(t + h)) / h : Math.log(curve.df(t - h) / curve.df(t)) / h);
  const sig = d => s * Math.exp(-b * d), alpha = d => b > 1e-10 ? s * s * Math.exp(-b * d) * (1 - Math.exp(-b * d)) / b : s * s * d;
  const A = x.map(t => alpha(t + h / 2)), Sg = x.map(t => sig(t + h / 2)), sq = Math.sqrt(h);
  const m1 = new Float64Array(nS + 1), m2 = new Float64Array(nS + 1), mN = new Float64Array(nS + 1), snaps = [], snapAt = [0, Math.round(nS / 3), Math.round(2 * nS / 3), nS];
  const Z = new Float64Array(nS), Dp = new Float64Array(nS + 1);
  for (let k = 0; k < pairs; k++) {
    for (let i = 0; i < nS; i++) Z[i] = R.n();
    for (const drift of [true, false]) for (const sgn of [1, -1]) {
      const f = f0.slice(); let I = 0; const keep = k === 0 && sgn === 1 && drift; if (keep) snaps.push(f0.slice());
      for (let i = 0; i < nS; i++) {
        I += f[i] * h; const D = Math.exp(-I);
        if (!drift) mN[i + 1] += D / 2; else if (sgn === 1) Dp[i + 1] = D; else { const pm = (Dp[i + 1] + D) / 2; m1[i + 1] += pm; m2[i + 1] += pm * pm; }
        const z = sgn * Z[i];
        for (let j = i + 1; j <= nT; j++) { const d = j - i - 1; f[j] += (drift ? A[d] : 0) * h + Sg[d] * sq * z; }
        if (keep && snapAt.includes(i + 1)) snaps.push(f.slice(i + 1));
      }
    }
  }
  const test = [];
  for (let i = 1; i <= nS; i++) if (i % Math.max(1, Math.round(1 / h)) === 0) { const m = m1[i] / pairs; test.push({ T: x[i], mc: m, se: Math.sqrt(Math.max(m2[i] / pairs - m * m, 0) / pairs), nodrift: mN[i] / pairs, mkt: curve.df(x[i]) }); }
  return { x, f0, snaps, snapTimes: snapAt.map(i => x[i]), test, paths: 2 * pairs };
};

/* two-factor Vasicek (2.5.2)-(2.5.8): dX=-aX dt+sig dB1, dY=-bY dt+eta dB2, d<B1,B2>=rho dt */
E.g2 = {
  P(p, x, X, Y) { const { a, b, s, eta, rho } = p, Bf = (k, x) => (1 - Math.exp(-k * x)) / k, Vint = (k, x) => (x - 2 * Bf(k, x) + Bf(2 * k, x)) / (k * k);
    const U = s * eta / (a * b) * (x + (Math.exp(-a * x) - 1) / a + (Math.exp(-b * x) - 1) / b - (Math.exp(-(a + b) * x) - 1) / (a + b));
    return Math.exp(-Bf(a, x) * X - Bf(b, x) * Y + s * s / 2 * Vint(a, x) + eta * eta / 2 * Vint(b, x) + rho * U); },
  f(p, x, X, Y) { const h = 1e-5; return (Math.log(E.g2.P(p, Math.max(x - h, 1e-9), X, Y)) - Math.log(E.g2.P(p, x + h, X, Y))) / (x + h - Math.max(x - h, 1e-9)); },
  corr(p, t, T1, T2) { // correlation of log P(t,T1), log P(t,T2) seen from 0
    const { a, b, s, eta, rho } = p, Bf = (k, x) => (1 - Math.exp(-k * x)) / k;
    const vX = s * s / (2 * a) * (1 - Math.exp(-2 * a * t)), vY = eta * eta / (2 * b) * (1 - Math.exp(-2 * b * t)), cXY = rho * s * eta / (a + b) * (1 - Math.exp(-(a + b) * t));
    const u = [Bf(a, T1 - t), Bf(b, T1 - t)], w = [Bf(a, T2 - t), Bf(b, T2 - t)], cov = (m, n) => m[0] * n[0] * vX + (m[0] * n[1] + m[1] * n[0]) * cXY + m[1] * n[1] * vY;
    return cov(u, w) / Math.sqrt(cov(u, u) * cov(w, w)); }
};

/* BGM / LIBOR market model under the terminal measure: payer swaption by Monte Carlo vs Black with Rebonato's vol */
E.lmm = function (curve, o) {
  const { T0, n, d, vol, beta, K, paths = 4000, seed = 5, stepsPerYear = 24 } = o, R = rng(seed);
  const Tk = Array.from({ length: n + 1 }, (_, i) => T0 + i * d), P0 = Tk.map(t => curve.df(t));
  const L0 = Array.from({ length: n }, (_, i) => (P0[i] / P0[i + 1] - 1) / d);                    // (2.1.12)
  const rho = L0.map((_, i) => L0.map((__, j) => Math.exp(-beta * Math.abs(Tk[i] - Tk[j])))), C = cholesky(rho);
  const A0 = P0.slice(1).reduce((s, v) => s + d * v, 0), S0 = (P0[0] - P0[n]) / A0, Ks = isFinite(K) ? K : S0;
  const steps = Math.max(4, Math.round(T0 * stepsPerYear)), dt = T0 / steps; let sum = 0, sum2 = 0, np = 0, prevPay = 0;
  const Zs = [];
  for (let k = 0; k < paths; k++) {
    const lnL = L0.map(Math.log), anti = k % 2 === 1; if (!anti) { Zs.length = 0; for (let st = 0; st < steps; st++) Zs.push(L0.map(() => R.n())); }
    for (let st = 0; st < steps; st++) {
      const z = Zs[st].map(v => anti ? -v : v), cz = C.map(row => row.reduce((s, v, j) => s + v * z[j], 0)), L = lnL.map(Math.exp);
      for (let i = 0; i < n; i++) { let mu = 0; for (let j = i + 1; j < n; j++) mu -= vol * d * L[j] * vol * rho[i][j] / (1 + d * L[j]);
        lnL[i] += (mu - vol * vol / 2) * dt + vol * Math.sqrt(dt) * cz[i]; }
    }
    const L = lnL.map(Math.exp); let P = 1; const Pk = [1]; for (let i = 0; i < n; i++) { P /= 1 + d * L[i]; Pk.push(P); }
    const A = Pk.slice(1).reduce((s, v) => s + d * v, 0), S = (1 - Pk[n]) / A, pay = A * Math.max(S - Ks, 0) / Pk[n];
    if (!anti) prevPay = pay; else { const pm = (prevPay + pay) / 2; sum += pm; sum2 += pm * pm; np++; }
  }
  const mean = sum / np, mc = P0[n] * mean, se = P0[n] * Math.sqrt(Math.max(sum2 / np - mean * mean, 0) / np);
  const w = L0.map((_, i) => d * P0[i + 1] / A0); let v = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) v += w[i] * w[j] * L0[i] * L0[j] * rho[i][j] * vol * vol;
  const volS = Math.sqrt(v) / S0, blackPx = A0 * black(S0, Ks, volS, T0, 1);
  return { L0, S0, K: Ks, A0, mc, se, volS, blackPx, rho };
};

/* ---------------- numeraire and FX (Chapter 3) ---------------- */
E.gk = function (S, K, T, rl, rf, s) { // Garman–Kohlhagen (3.3.7)-(3.3.8), R = local per unit of foreign
  const v = s * Math.sqrt(T), dp = (Math.log(S / K) + (rl - rf + s * s / 2) * T) / v, dm = dp - v;
  const call = Math.exp(-rf * T) * S * ncdf(dp) - K * Math.exp(-rl * T) * ncdf(dm), put = K * Math.exp(-rl * T) * ncdf(-dm) - Math.exp(-rf * T) * S * ncdf(-dp);
  const fput = Math.exp(-rf * T) / K * ncdf(dp) - Math.exp(-rl * T) / S * ncdf(dm); // (3.3.8), foreign units, strike 1/K
  return { call, put, dp, dm, fwd: S * Math.exp((rl - rf) * T), deltaCall: Math.exp(-rf * T) * ncdf(dp), vega: Math.exp(-rf * T) * S * npdf(dp) * Math.sqrt(T) / 100, fput, duality: K * S * fput };
};
E.margrabe = function (X0, Y0, T, s1, s2, rho) { const s = Math.sqrt(s1 * s1 + s2 * s2 - 2 * rho * s1 * s2), v = s * Math.sqrt(T), d1 = (Math.log(X0 / Y0) + v * v / 2) / v;
  return { price: X0 * ncdf(d1) - Y0 * ncdf(d1 - v), s, d1, d2: d1 - v }; };

/* ---------------- credit (Chapter 5) ---------------- */
E.credit = {
  surv: (lam, t) => Math.exp(-lam * t),                                                                         // (5.1.2)
  zeroRec: (P, lam, T) => P * Math.exp(-lam * T),                                                               // (5.3.1)
  recTreasury: (P, lam, T, xi) => P * (Math.exp(-lam * T) + xi * (1 - Math.exp(-lam * T))),                     // Prop 5.5, constant xi
  recPar: (curve, lam, T, R, n = 400) => { let v = curve.df(T) * Math.exp(-lam * T); const h = T / n; for (let i = 0; i < n; i++) { const a = i * h, b = a + h; v += R * curve.df((a + b) / 2) * (Math.exp(-lam * a) - Math.exp(-lam * b)); } return v; },
  hazardFromPrices: (P, Pd, T) => Math.log(P / Pd) / T,
  stripHazards(curve, Ts, Pds) { const out = []; let prevT = 0, prevPd = 1; Ts.forEach((T, k) => { const r = curve.fwdC(prevT, T); out.push({ T, lam: -r + Math.log(prevPd / Pds[k]) / (T - prevT), r }); prevT = T; prevPd = Pds[k]; }); return out; },
  cdsBootstrap(curve, quotes, R = 0.4, months = 3) { // piecewise-constant hazards, quarterly premium ACT/360 approximated as 0.25*days/91.25
    const knots = [], lams = [], res = [];
    const S = t => { let s = 0, prev = 0; for (let i = 0; i < knots.length; i++) { const e = Math.min(t, knots[i]); if (e > prev) s += lams[i] * (e - prev); prev = knots[i]; if (t <= knots[i]) break; } if (t > prev) s += lams[lams.length - 1] * (t - prev); return Math.exp(-s); };
    const legs = (Tm, spread) => { let prem = 0, prot = 0; const np = Math.round(Tm * 12 / months);
      for (let k = 1; k <= np; k++) { const a = (k - 1) * months / 12, b = k * months / 12, acc = (b - a) * 365 / 360, Sa = S(a), Sb = S(b);
        prem += spread * acc * curve.df(b) * (Sb + 0.5 * (Sa - Sb));
        const m = 6; for (let j = 0; j < m; j++) { const u = a + (b - a) * j / m, v = a + (b - a) * (j + 1) / m; prot += (1 - R) * curve.df((u + v) / 2) * (S(u) - S(v)); } }
      return { prem, prot }; };
    quotes.forEach(q => { knots.push(q.T); lams.push(0.01);
      const lam = brent(l => { lams[lams.length - 1] = l; const g = legs(q.T, q.bp / 1e4); return g.prem - g.prot; }, 1e-8, 5); lams[lams.length - 1] = lam;
      res.push({ T: q.T, bp: q.bp, lam, S: S(q.T), pd: 1 - S(q.T), triangle: q.bp / 1e4 / (1 - R) }); });
    return { res, S };
  },
  vasDefaultable(p, T) { // Exercise 5.4 (e)-(f): Vasicek r and lambda with correlation rho
    const { a, b, s, eta, rho, r0, l0 } = p, C = (k, x) => (1 - Math.exp(-k * x)) / k, I2 = (k, x) => (x - 2 * C(k, x) + C(2 * k, x)) / (k * k);
    const U = rho * s * eta / (a * b) * (T - C(a, T) - C(b, T) + C(a + b, T)), Pr = Math.exp(-C(a, T) * r0 + s * s / 2 * I2(a, T)), Sl = Math.exp(-C(b, T) * l0 + eta * eta / 2 * I2(b, T));
    return { Pd: Pr * Sl * Math.exp(U), Pr, Sl, U, spread: -Math.log(Sl * Math.exp(U)) / T }; }
};
E.table52 = [ // notes Table 5.2, cumulative historic default rates (%), horizon not stated in the notes
  ['Aaa/AAA', 0.00, 0.52, 0.00, 0.60], ['Aa/AA', 0.06, 0.52, 0.00, 1.50], ['A/A', 0.03, 1.29, 0.23, 2.91], ['Baa/BBB', 0.13, 4.64, 0.32, 10.29],
  ['Ba/BB', 2.65, 19.12, 1.74, 29.93], ['B/B', 11.86, 43.34, 8.48, 53.72], ['Caa-C/CCC-C', 16.58, 69.18, 44.81, 69.19]];

/* compounded overnight rate in arrears (Definitions 2.7-2.8) with market lookback options, daily rates implied by the curve */
E.compoundRFR = function (curve, mkt, val, start, end, o = {}) {
  const basis = /360/.test(mkt.rfr.dc) ? 360 : 365, L = o.lookback || 0, shift = o.shift === 'obs';
  const days = []; for (let d = adjust(start, 'F'); d < end; d = addBD(d, 1)) days.push(d);
  let prod = 1, n = 0, past = 0;
  days.forEach((d, i) => {
    const next = i < days.length - 1 ? days[i + 1] : end, obs = L ? addBD(d, -L) : d, o1 = addBD(obs, 1);
    if (obs < val) past++;
    const r = obs < val ? curve.fwd(0) : (curve.df(tau(val, obs)) / curve.df(tau(val, o1)) - 1) * basis / (o1 - obs);
    const w = shift ? o1 - obs : next - d; prod *= 1 + r * w / basis; n += w;
  });
  const D = shift ? n : end - start, rate = (prod - 1) * basis / D, fwd = (curve.df(tau(val, start)) / curve.df(tau(val, end)) - 1) * basis / (end - start);
  return { rate, fwd, days: days.length, past, D, basis };
};

/* market presets: conventions are sourced; curve quotes are an illustrative starter snapshot */
E.markets = {
  US: { id: 'US', name: 'United States', ccy: 'USD', rfr: { name: 'SOFR', dc: 'ACT/360' },
    ois: { spotLag: 2, fixedMonths: 12, fixedDC: 'ACT/360', bdc: 'MF', payLag: 2, bulletMonths: 12 }, term: null,
    bond: { name: 'US Treasury', months: 6, dc: 'ACT/ACT ICMA', settleLag: 1 },
    cap: { index: 'SOFR compounded in arrears', months: 3, dc: 'ACT/360', rateType: 'backward-decay', payLag: 2, term: false },
    vol: { model: 'normal', cap: 0.0100, sw: 0.0100, black: 0.20, shift: 0.02 }, calib: { daysPerYear: 252 }, perUSD: 1,
    curve: { kind: 'bond', asOf: 'mid-Nov 2026', label: 'O/N ≈ Fed funds target midpoint (3.75–4.00%), then Treasury yields', source: 'FOMC statement 28 Oct 2026; Newsquawk Treasury settlement, Nov 2026',
      quotes: [{ tenor: '1D', rate: 3.88, kind: 'depo' }, { tenor: '2Y', rate: 4.789 }, { tenor: '3Y', rate: 4.840 }, { tenor: '5Y', rate: 4.902 }, { tenor: '7Y', rate: 4.986 }, { tenor: '10Y', rate: 5.101 }, { tenor: '20Y', rate: 5.509 }, { tenor: '30Y', rate: 5.460 }] } },
  IN: { id: 'IN', name: 'India', ccy: 'INR', rfr: { name: 'MIBOR (FBIL overnight)', dc: 'ACT/365F' },
    ois: { spotLag: 1, fixedMonths: 6, fixedDC: 'ACT/365F', bdc: 'MF', payLag: 0, bulletMonths: 12 }, term: null,
    bond: { name: 'Government of India G-sec', months: 6, dc: '30E/360', settleLag: 1 },
    cap: { index: 'MIBOR compounded', months: 3, dc: 'ACT/365F', rateType: 'backward-decay', payLag: 0, term: false },
    vol: { model: 'normal', cap: 0.0080, sw: 0.0080, black: 0.15, shift: 0.02 }, calib: { daysPerYear: 250 }, perUSD: 94.20,
    curve: { kind: 'ois', asOf: '15 Sep 2026', label: 'FBIL MIBOR-OIS curve (before the October 2026 repo hike)', source: 'FBIL MIBOR-OIS rates via Cbonds, 15 Sep 2026',
      quotes: [{ tenor: '1M', rate: 5.32 }, { tenor: '2M', rate: 5.43 }, { tenor: '3M', rate: 5.50 }, { tenor: '6M', rate: 5.73 }, { tenor: '9M', rate: 5.94 }, { tenor: '1Y', rate: 6.10 }, { tenor: '2Y', rate: 6.34 }, { tenor: '3Y', rate: 6.48 }, { tenor: '4Y', rate: 6.58 }, { tenor: '5Y', rate: 6.66 }] } },
  EU: { id: 'EU', name: 'Eurozone', ccy: 'EUR', rfr: { name: '€STR', dc: 'ACT/360' },
    ois: { spotLag: 2, fixedMonths: 12, fixedDC: 'ACT/360', bdc: 'MF', payLag: 1, bulletMonths: 12 },
    term: { name: 'EURIBOR 6M', months: 6, dc: 'ACT/360', fixedMonths: 12, fixedDC: '30/360', basisBp: 20 },
    bond: { name: 'German Bund', months: 12, dc: 'ACT/ACT ICMA', settleLag: 2 },
    cap: { index: 'EURIBOR 6M (forward-looking)', months: 6, dc: 'ACT/360', rateType: 'forward', payLag: 0, term: true },
    vol: { model: 'normal', cap: 0.0090, sw: 0.0090, black: 0.25, shift: 0.02 }, calib: { daysPerYear: 255 }, perUSD: 1 / 1.1229,
    curve: { kind: 'bond', asOf: 'end-Oct 2026', label: '€STR ≈ deposit rate 2.50% less 7 bp, then Bund yields', source: 'ECB (deposit rate, €STR spread); Bundesbank month-end Bund yields, Oct 2026',
      quotes: [{ tenor: '1D', rate: 2.43, kind: 'depo' }, { tenor: '5Y', rate: 3.16 }, { tenor: '10Y', rate: 3.34 }, { tenor: '30Y', rate: 3.69 }] } },
  UK: { id: 'UK', name: 'United Kingdom', ccy: 'GBP', rfr: { name: 'SONIA', dc: 'ACT/365F' },
    ois: { spotLag: 0, fixedMonths: 12, fixedDC: 'ACT/365F', bdc: 'MF', payLag: 0, bulletMonths: 12 }, term: null,
    bond: { name: 'UK Gilt', months: 6, dc: 'ACT/ACT ICMA', settleLag: 1 },
    cap: { index: 'SONIA compounded in arrears', months: 3, dc: 'ACT/365F', rateType: 'backward-decay', payLag: 0, term: false },
    vol: { model: 'normal', cap: 0.0100, sw: 0.0100, black: 0.20, shift: 0.02 }, calib: { daysPerYear: 252 }, perUSD: 1 / 1.3475,
    curve: { kind: 'bond', asOf: '13 Nov 2026', label: 'O/N ≈ Bank Rate 4.00%, then gilt yields', source: 'Bank of England MPC 4 Nov 2026; Trading Economics gilt yields, 13 Nov 2026',
      quotes: [{ tenor: '1D', rate: 4.00, kind: 'depo' }, { tenor: '2Y', rate: 4.98 }, { tenor: '10Y', rate: 5.32 }, { tenor: '30Y', rate: 5.75 }] } }
};

/* the notes' worked solutions, recomputed */
E.notesChecks = function () {
  const out = [], P = t => Math.exp(-t);
  { const r = 0.0395, T1 = 0.75, k = 0.045, s = 0.1, P1 = Math.exp(-r * T1), P2 = Math.exp(-r), L = (P1 / P2 - 1) / 0.25, fl = P2 * black(L, k, s, T1, -1);
    out.push({ id: 'Ex 4.1', what: 'Floorlet, T1 = 9m, T2 = 1y, κ = 4.5%, σ = 10%, r = 3.95%', notes: '0.52147141% → $5,214.71 on $1m', tool: (fl * 100).toFixed(8) + '%', ok: true,
      note: `Formula value matches. The dollar figure omits the accrual δ = T2 − T1 = 0.25: a market floorlet on $1m pays $${(1e6 * 0.25 * fl).toFixed(2)}.` }); }
  { const r = 0.05, k = 0.05, s = 0.2, D = [4, 5, 6, 7].map(t => Math.exp(-r * t)), A = D[1] + D[2] + D[3], S = (D[0] - D[3]) / A, px = A * black(S, k, s, 4, 1), [d1, d2] = d12(S, k, s, 4);
    out.push({ id: 'Ex 4.2', what: 'Payer swaption 4y into 3y, κ = 5%, σ = 20%, r = 5%', notes: '2.3058251% → $230,582.51 on $10m', tool: (px * 100).toFixed(7) + '%', ok: false,
      note: `Erratum. d+ = ${d1.toFixed(9)} and d− = ${d2.toFixed(9)} (the notes print 0.526161682 and 0.005214714, which differ by more than σ√T1 = 0.4), and the annuity substitutes e^(−4r) for e^(−5r). Correct value ≈ $${(px * 1e7).toFixed(2)} on $10m.` }); }
  { const r = 0.02, k = 0.05, s = 0.1, D = [3, 4, 5].map(t => Math.exp(-r * t)), A = D[1] + D[2], S = (D[0] - D[2]) / A, px = A * black(S, k, s, 3, -1);
    out.push({ id: 'Ex 4.3', what: 'Receiver swaption 3y into 2y, κ = 5%, σ = 10%, r = 2%', notes: '5.4496% → "$54,496 on $10,000"', tool: (px * 100).toFixed(4) + '%', ok: false,
      note: `Value agrees to rounding (the notes round discount factors to 4 decimals). Units slip: 5.4496% of $10,000 is $${(px * 1e4).toFixed(2)}; $54,496 needs a $1m notional.` }); }
  { const b = E.bdt1(91.74, 83.40, 0.22, 1);
    out.push({ id: 'Ex 1.15', what: 'One-step BDT tree, P(0,1) = 91.74, P(0,2) = 83.40, σ = 22%', notes: 'r0 = 9.0037%, r1d = 7.8685%, r1u = 12.2175%, μ = 8.5229%', tool: `r0 = ${(b.r0 * 100).toFixed(4)}%, r1d = ${(b.rd * 100).toFixed(4)}%, r1u = ${(b.ru * 100).toFixed(4)}%, μ = ${(b.mu * 100).toFixed(4)}%`, ok: true, note: 'Matches.' }); }
  { const P01 = 0.8340 / 0.9174, y01 = -Math.log(P01), pc = 1.1 * 0.8340 + 0.1 * P01;
    out.push({ id: 'Ex 1.13', what: 'Yields from P(1,2) = 91.74%, P(0,2) = 83.40%', notes: 'y0,1 = 9.53%, Pc(0,2) = $1.00831', tool: `y0,1 = ${(y01 * 100).toFixed(2)}%, Pc(0,2) = $${pc.toFixed(5)}`, ok: true,
      note: 'Values match, using P(0,1) = P(0,2)/P(1,2). Typos: the printed y1,2 formula and the exponents (T2 − T2) should read −log P(T1,T2)/(T2 − T1) and (T2 − T1).' }); }
  { const v31 = 1.23 * (2 * ncdf(0.05 * Math.sqrt(31 / 365)) - 1), v30 = 1.23 * (2 * ncdf(0.05 * Math.sqrt(30 / 365)) - 1);
    out.push({ id: '§3.3 example', what: 'Buy-back guarantee, at the money, σ = 10%, "T − t = 30 days"', notes: '$0.01429998 per USD, ≈ €387 per contract', tool: `$${v30.toFixed(8)} (30 days); $${v31.toFixed(8)} (31 days)`, ok: false,
      note: `The text says 30 days but computes with 31/365. With 30 days the break-even amount is ≈ €${(4.5 / (v30 / 1.23)).toFixed(0)}.` }); }
  { const z4 = 1, x = 1, exact = (1 - Math.exp(-x * z4) * (1 + x * z4)) / (x * z4 * z4), printed = (1 - Math.exp(-x * z4) + x * Math.exp(-x * z4)) / (x * z4);
    out.push({ id: '§2.4, p. 58', what: 'Nelson–Siegel yield, coefficient of z3', notes: '(1 − e^(−x z4) + x e^(−x z4)) / (x z4)', tool: '(1 − e^(−x z4) − x z4 e^(−x z4)) / (x z4²)', ok: false,
      note: `Erratum. At x = 1, z4 = 1 the integral (1/x)∫₀ˣ y e^(−y z4) dy equals ${exact.toFixed(5)}; the printed expression gives ${printed.toFixed(5)}. The line after it shows the forward curve, not the yield.` }); }
  return out;
};

root.RL = E;
if (typeof module !== 'undefined') module.exports = E;
})(typeof window !== 'undefined' ? window : globalThis);

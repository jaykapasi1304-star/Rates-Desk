/* Rates Desk engine, part 6: term-structure models used for trading.
   Methods follow Privault, "An Elementary Introduction to Stochastic Interest Rate Modeling" (Chinese edition 2009, tr. Wei Xiao):
   ch. 4 bond pricing PDE, ch. 6 HJM and Hull–White (Markov short rate), ch. 7 forward measures, ch. 8 curve fitting, drift
   determination and the two-factor model, ch. 9–10 LIBOR/BGM models with swaption approximation (Prop. 10.2) and calibration (§10.4).
   Self-contained: the same source runs on the page and inside Web Workers, so nothing here uses the other engine files. */
function RDMFactory(root) {
'use strict';
const SQ2PI = Math.sqrt(2 * Math.PI), npdf = x => Math.exp(-0.5 * x * x) / SQ2PI;
function ncdf(x) { // Hart (1968) double precision
  const z = Math.abs(x); let c;
  if (z > 37) c = 0; else { const e = Math.exp(-z * z / 2);
    if (z < 7.07106781186547) { let n = 3.52624965998911e-02 * z + 0.700383064443688; n = n * z + 6.37396220353165; n = n * z + 33.912866078383; n = n * z + 112.079291497871; n = n * z + 221.213596169931; n = n * z + 220.206867912376;
      let d = 8.83883476483184e-02 * z + 1.75566716318264; d = d * z + 16.064177579207; d = d * z + 86.7807322029461; d = d * z + 296.564248779674; d = d * z + 637.333633378831; d = d * z + 793.826512519948; d = d * z + 440.413735824752; c = e * n / d; }
    else { let f = z + 0.65; f = z + 4 / f; f = z + 3 / f; f = z + 2 / f; f = z + 1 / f; c = e / f / 2.506628274631; } }
  return x <= 0 ? c : 1 - c; }
function ninv(p) { // Acklam with one Halley step
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00],
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01],
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00],
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  let q, r, x;
  if (p < 0.02425) { q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  else if (p <= 0.97575) { q = p - 0.5; r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
  else { q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const e = ncdf(x) - p, u = e * SQ2PI * Math.exp(x * x / 2); return x - u / (1 + x * u / 2); }

/* ---------- quadrature, roots, linear algebra, optimiser, random numbers ---------- */
const GLC = {};
function gl(n) { if (GLC[n]) return GLC[n]; const x = new Float64Array(n), w = new Float64Array(n), m = (n + 1) >> 1;
  for (let i = 0; i < m; i++) { let z = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), pp = 1;
    for (let it = 0; it < 100; it++) { let p1 = 1, p2 = 0; for (let j = 1; j <= n; j++) { const p3 = p2; p2 = p1; p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j; }
      pp = n * (z * p1 - p2) / (z * z - 1); const z1 = z; z = z1 - p1 / pp; if (Math.abs(z - z1) < 3e-16) break; }
    x[i] = -z; x[n - 1 - i] = z; w[i] = w[n - 1 - i] = 2 / ((1 - z * z) * pp * pp); }
  return (GLC[n] = { x, w }); }
function integ(f, a, b, n = 32) { if (!(b > a)) return 0; const g = gl(n), h = (b - a) / 2, c = (a + b) / 2; let s = 0; for (let i = 0; i < n; i++) s += g.w[i] * f(c + h * g.x[i]); return s * h; }
function brent(f, a, b, tol = 1e-14, fa = f(a), fb = f(b)) {
  if (fa * fb > 0) return NaN; let c = a, fc = fa, d = b - a, e = d;
  for (let it = 0; it < 200; it++) {
    if (fb * fc > 0) { c = a; fc = fa; d = e = b - a; }
    if (Math.abs(fc) < Math.abs(fb)) { a = b; b = c; c = a; fa = fb; fb = fc; fc = fa; }
    const t = 2 * 2.2e-16 * Math.abs(b) + tol / 2, m = (c - b) / 2;
    if (Math.abs(m) <= t || fb === 0) return b;
    if (Math.abs(e) >= t && Math.abs(fa) > Math.abs(fb)) { let p, q, r; const s = fb / fa;
      if (a === c) { p = 2 * m * s; q = 1 - s; } else { q = fa / fc; r = fb / fc; p = s * (2 * m * q * (q - r) - (b - a) * (r - 1)); q = (q - 1) * (r - 1) * (s - 1); }
      if (p > 0) q = -q; else p = -p;
      if (2 * p < Math.min(3 * m * q - Math.abs(t * q), Math.abs(e * q))) { e = d; d = p / q; } else { d = m; e = m; } }
    else { d = m; e = m; }
    a = b; fa = fb; b += Math.abs(d) > t ? d : (m > 0 ? t : -t); fb = f(b); }
  return b; }
function tri(lo, di, up, rhs, n, out) { // Thomas algorithm, overwrites scratch copies
  const c = new Float64Array(n), d = new Float64Array(n); c[0] = up[0] / di[0]; d[0] = rhs[0] / di[0];
  for (let i = 1; i < n; i++) { const m = di[i] - lo[i] * c[i - 1]; c[i] = up[i] / m; d[i] = (rhs[i] - lo[i] * d[i - 1]) / m; }
  out[n - 1] = d[n - 1]; for (let i = n - 2; i >= 0; i--) out[i] = d[i] - c[i] * out[i + 1]; return out; }
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let k = 0; k < n; k++) { let p = k; for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i; [M[k], M[p]] = [M[p], M[k]];
    if (Math.abs(M[k][k]) < 1e-300) return null;
    for (let i = k + 1; i < n; i++) { const f = M[i][k] / M[k][k]; for (let j = k; j <= n; j++) M[i][j] -= f * M[k][j]; } }
  const x = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; } return x; }
function jacobiEig(A0) { const n = A0.length, A = A0.map(r => r.slice()), V = A0.map((r, i) => r.map((_, j) => i === j ? 1 : 0));
  for (let sw = 0; sw < 100; sw++) { let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j]; if (off < 1e-26) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; } } }
  const idx = A.map((r, i) => i).sort((i, j) => A[j][j] - A[i][i]);
  return { values: idx.map(i => A[i][i]), vectors: idx.map(i => V.map(r => r[i])) }; }
function cholesky(A) { const n = A.length, L = A.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = A[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) L[i][i] = Math.sqrt(Math.max(s, 1e-300)); else L[i][j] = s / L[j][j]; } return L; }
/* Levenberg–Marquardt: F(p) returns the residual vector; minimises its sum of squares */
function lm(F, p0, o = {}) {
  const n = p0.length, ss = r => r.reduce((s, v) => s + (isFinite(v) ? v * v : 1e6), 0);
  let p = p0.slice(), r = F(p), f = ss(r), lam = o.lam || 1e-3, it = 0, evals = 1;
  for (; it < (o.maxIt || 80); it++) {
    const J = []; for (let j = 0; j < n; j++) { const q = p.slice(), h = (o.h || 1e-5) * Math.max(1, Math.abs(p[j])); q[j] += h; const rq = F(q); evals++; J.push(rq.map((v, i) => (v - r[i]) / h)); }
    const A = J.map(a => J.map(b => a.reduce((s, v, i) => s + v * b[i], 0))), g = J.map(a => a.reduce((s, v, i) => s + v * r[i], 0));
    let ok = false;
    for (let k = 0; k < 12; k++) { const M = A.map((row, i) => row.map((v, j) => v + (i === j ? lam * (v + 1e-12) : 0))), dp = solve(M, g.map(v => -v));
      if (!dp) { lam *= 10; continue; } const q = p.map((v, i) => v + dp[i]), rq = F(q), fq = ss(rq); evals++;
      if (fq < f) { const rel = (f - fq) / Math.max(f, 1e-300); p = q; r = rq; f = fq; lam = Math.max(lam / 4, 1e-12); ok = true; if (rel < (o.tol || 1e-10)) it = 1e9; break; }
      lam *= 5; }
    if (!ok) break; }
  return { p, r, f, it: Math.min(it, o.maxIt || 80), evals }; }
function rng(seed) { // xoshiro128** seeded by splitmix32; normals by Box–Muller
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, z = (seed >>> 0) || 0x9e3779b9;
  const sm = () => { z = (z + 0x9e3779b9) | 0; let t = z ^ (z >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); return (t ^ (t >>> 15)) >>> 0; };
  s0 = sm(); s1 = sm(); s2 = sm(); s3 = sm();
  const next = () => { const r = Math.imul(((Math.imul(s1, 5) << 7) | (Math.imul(s1, 5) >>> 25)), 9), t = s1 << 9; s2 ^= s0; s3 ^= s1; s1 ^= s2; s0 ^= s3; s2 ^= t; s3 = (s3 << 11) | (s3 >>> 21); return r >>> 0; };
  const u = () => (next() + 0.5) / 4294967296; // uniform in (0,1), 32-bit resolution
  let spare = NaN;
  const n = () => { if (spare === spare) { const v = spare; spare = NaN; return v; } let a, b, s; do { a = 2 * u() - 1; b = 2 * u() - 1; s = a * a + b * b; } while (s >= 1 || s === 0); const m = Math.sqrt(-2 * Math.log(s) / s); spare = b * m; return a * m; };
  return { u, n }; }

/* ---------- discount curve from a table of (t, P(0,t)): log-linear between points, flat forward beyond ---------- */
function curveTab(tab) {
  if (typeof tab === 'function') return tab;
  const t = Float64Array.from(tab.t), l = Float64Array.from(tab.df, Math.log), n = t.length;
  return T => { if (T <= 0) return 1; if (T <= t[0]) return Math.exp(l[0] * T / t[0]);
    if (T >= t[n - 1]) return Math.exp(l[n - 1] + (n > 1 ? (l[n - 1] - l[n - 2]) / (t[n - 1] - t[n - 2]) : l[0] / t[0]) * (T - t[n - 1]));
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= T) lo = m; else hi = m; }
    if (T === t[lo]) return Math.exp(l[lo]); const w = (T - t[lo]) / (t[hi] - t[lo]); return Math.exp(l[lo] + w * (l[hi] - l[lo])); }; }

/* ---------- products as sums of bond terms: c · P(T,a) · P(T,d) / P(T,b), compiled for a Gaussian model at time T ---------- */
function compile(m, T, spec, o = {}) {
  const n = spec.length, c = new Float64Array(n), la = new Float64Array(n), ka = new Float64Array(n), kb = new Float64Array(n);
  const TN = o.TN, laN = TN != null ? m.lnA(T, TN) : 0, kaN = TN != null ? m.ka(T, TN) : 0, kbN = TN != null ? m.kb(T, TN) : 0;
  for (let i = 0; i < n; i++) { const s = spec[i]; let L = 0, A = 0, B = 0;
    const add = (t, sg) => { if (t == null || t <= T + 1e-12) return; L += sg * m.lnA(T, t); A += sg * m.ka(T, t); B += sg * m.kb(T, t); };
    add(s.a, 1); add(s.d, 1); add(s.b, -1);
    if (o.oas && s.a != null) L -= o.oas * Math.max(s.a - T, 0);
    c[i] = s.c; la[i] = L - laN; ka[i] = A - kaN; kb[i] = B - kbN; }
  return { c, la, ka, kb, n }; }
const valAt = (k, x, y = 0) => { let s = 0; for (let i = 0; i < k.n; i++) s += k.c[i] * Math.exp(k.la[i] - k.ka[i] * x - k.kb[i] * y); return s; };
/* E[(cp·Σ c_i e^{l_i − k_i z})^+] for z ~ N(m, v): root of the sum, then closed-form partial exponential moments */
function affE(c, l, k, n, m, v, cp) {
  const sd = Math.sqrt(Math.max(v, 1e-300)), f = z => { let s = 0; for (let i = 0; i < n; i++) s += c[i] * Math.exp(l[i] - k[i] * z); return s; };
  const lo = m - 14 * sd, hi = m + 14 * sd, flo = f(lo), fhi = f(hi);
  let side; // +1: region z > z*, −1: region z < z*, 2: everywhere, 0: nowhere
  let zs = NaN;
  if (flo * fhi < 0) { zs = brent(f, lo, hi, 1e-13 * sd, flo, fhi); const up = fhi > flo; side = (up ? 1 : -1) * cp; }
  else side = cp * f(m) > 0 ? 2 : 0;
  if (side === 0) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) { const kk = k[i], base = l[i] - kk * m + 0.5 * kk * kk * v;
    const pr = side === 2 ? 1 : side > 0 ? ncdf((m - kk * v - zs) / sd) : ncdf((zs - m + kk * v) / sd);
    s += c[i] * Math.exp(base) * pr; }
  return cp * s; }

/* ---------- Hull–White with piecewise-constant σ(t) (Andersen–Piterbarg form; book §6.6, §8.2 drift fitted to today's curve) ---------- */
function hwt(P0in, a, knots = [], sig = [0.01]) {
  const P0 = curveTab(P0in), A = Math.max(+a, 1e-6), K = [0, ...knots, Infinity], ns = sig.length, lp = t => Math.log(P0(t));
  if (knots.length !== ns - 1) throw new Error('hwt: knots must be one fewer than sigmas');
  const G = (t, T) => (1 - Math.exp(-A * (T - t))) / A, e2 = (p, q) => (Math.exp(-2 * A * p) - Math.exp(-2 * A * q)) / (2 * A);
  const sigAt = t => { for (let k = 0; k < ns; k++) if (t <= K[k + 1]) return sig[k]; return sig[ns - 1]; };
  function yv(t) { let s = 0; for (let k = 0; k < ns && K[k] < t; k++) { const hi = Math.min(K[k + 1], t); s += sig[k] * sig[k] * e2(t - hi, t - K[k]); } return s; }
  function vr(t1, t2) { let s = 0; for (let k = 0; k < ns; k++) { const lo = Math.max(K[k], t1), hi = Math.min(K[k + 1], t2); if (hi > lo) s += sig[k] * sig[k] * e2(t2 - hi, t2 - lo); } return s; }
  function ms(t1, t2, TN) { let s = 0; for (let k = 0; k < ns; k++) { const lo = Math.max(K[k], t1), hi = Math.min(K[k + 1], t2); if (hi > lo) { const s2 = sig[k] * sig[k]; s += integ(u => Math.exp(-A * (t2 - u)) * (yv(u) - s2 * G(u, TN)), lo, hi, 20); } } return s; }
  const m = { kind: 'hwt', nf: 1, a: A, knots, sig, P0, G, yv, vr, ms, sigAt,
    lnA: (T, t) => lp(t) - lp(T) - 0.5 * G(T, t) ** 2 * yv(T), ka: (T, t) => G(T, t), kb: () => 0,
    P: (t, T, x) => T <= t ? 1 : Math.exp(lp(T) - lp(t) - G(t, T) * x - 0.5 * G(t, T) ** 2 * yv(t)),
    euro(T, spec, cp, o = {}) { const k = compile(m, T, spec, o); return P0(T) * affE(k.c, k.la, k.ka, k.n, ms(0, T, T), vr(0, T), cp); },
    drift: (t, TN) => { const s = sigAt(t); return { y: yv(t), s2: s * s, g: G(t, TN) }; } };
  return m; }

/* ---------- G2++ two-factor Gaussian model (book ch. 8 two-factor model; Brigo–Mercurio ch. 4) ---------- */
function g2(P0in, p) {
  const P0 = curveTab(P0in), lp = t => Math.log(P0(t)), a = Math.max(p.a, 1e-6), b = Math.max(p.b, 1e-6), s = p.sig, e = p.eta, r = Math.max(-0.999999, Math.min(0.999999, p.rho));
  const Ba = (t, T) => (1 - Math.exp(-a * (T - t))) / a, Bb = (t, T) => (1 - Math.exp(-b * (T - t))) / b;
  const V = (t, T) => { const u = T - t, ea = Math.exp(-a * u), eb = Math.exp(-b * u), eab = Math.exp(-(a + b) * u);
    return s * s / (a * a) * (u + 2 / a * ea - 1 / (2 * a) * ea * ea - 3 / (2 * a)) + e * e / (b * b) * (u + 2 / b * eb - 1 / (2 * b) * eb * eb - 3 / (2 * b))
      + 2 * r * s * e / (a * b) * (u + (ea - 1) / a + (eb - 1) / b - (eab - 1) / (a + b)); };
  const Mx = (sx, t, T) => (s * s / (a * a) + r * s * e / (a * b)) * (1 - Math.exp(-a * (t - sx))) - s * s / (2 * a * a) * (Math.exp(-a * (T - t)) - Math.exp(-a * (T + t - 2 * sx))) - r * s * e / (b * (a + b)) * (Math.exp(-b * (T - t)) - Math.exp(-b * T - a * t + (a + b) * sx));
  const My = (sx, t, T) => (e * e / (b * b) + r * s * e / (a * b)) * (1 - Math.exp(-b * (t - sx))) - e * e / (2 * b * b) * (Math.exp(-b * (T - t)) - Math.exp(-b * (T + t - 2 * sx))) - r * s * e / (a * (a + b)) * (Math.exp(-a * (T - t)) - Math.exp(-a * T - b * t + (a + b) * sx));
  const mom = (t, T) => { const vx = s * s / (2 * a) * (1 - Math.exp(-2 * a * t)), vy = e * e / (2 * b) * (1 - Math.exp(-2 * b * t)), cxy = r * s * e / (a + b) * (1 - Math.exp(-(a + b) * t));
    return { mx: -Mx(0, t, T), my: -My(0, t, T), vx, vy, cxy }; };
  const m = { kind: 'g2', nf: 2, a, b, sig: s, eta: e, rho: r, P0, Ba, Bb, V, mom, Mx, My,
    lnA: (T, t) => lp(t) - lp(T) + 0.5 * (V(T, t) - V(0, t) + V(0, T)), ka: (T, t) => Ba(T, t), kb: (T, t) => Bb(T, t),
    P: (t, T, x, y) => T <= t ? 1 : Math.exp(lp(T) - lp(t) + 0.5 * (V(t, T) - V(0, T) + V(0, t)) - Ba(t, T) * x - Bb(t, T) * y),
    euro(T, spec, cp, o = {}) { const k = compile(m, T, spec, o); return P0(T) * g2E(k, mom(T, T), cp, o.nq || 64); },
    drift(t, TN) { const ex = 1 - Math.exp(-a * (TN - t)), ey = 1 - Math.exp(-b * (TN - t)); return { cx: -s * s / a * ex - r * s * e / b * ey, cy: -e * e / b * ey - r * s * e / a * ex }; } };
  return m; }
/* E[(cp·V(x,y))^+] under a bivariate normal: Gauss–Legendre over x, closed form over y given x */
function g2E(k, mo, cp, nq = 64) {
  const sx = Math.sqrt(mo.vx), sy = Math.sqrt(mo.vy), rxy = Math.max(-0.9999999, Math.min(0.9999999, mo.cxy / (sx * sy))), sc = sy * Math.sqrt(1 - rxy * rxy), vc = sc * sc;
  const c2 = new Float64Array(k.n), l2 = new Float64Array(k.n), Z = 9;
  const inner = z => { const x = mo.mx + sx * z, my = mo.my + rxy * sy * z; for (let i = 0; i < k.n; i++) { c2[i] = k.c[i]; l2[i] = k.la[i] - k.ka[i] * x; } return npdf(z) * affE(c2, l2, k.kb, k.n, my, vc, cp); };
  /* split the outer integral where the payoff changes sign along the conditional-mean line, so a small conditional
     variance (|ρ| near 1 or a quiet second factor) does not leave a kink inside a Gauss–Legendre panel */
  const h = z => valAt(k, mo.mx + sx * z, mo.my + rxy * sy * z), cuts = [-Z]; let z0 = -Z, h0 = h(z0);
  for (let i = 1; i <= 72; i++) { const z1 = -Z + 2 * Z * i / 72, h1 = h(z1); if (h0 * h1 < 0) cuts.push(brent(h, z0, z1, 1e-12, h0, h1)); z0 = z1; h0 = h1; }
  cuts.push(Z); let tot = 0; const per = Math.max(24, Math.ceil(nq / (cuts.length - 1)));
  for (let i = 0; i + 1 < cuts.length; i++) tot += integ(inner, cuts[i], cuts[i + 1], per);
  return tot; }

/* ---------- European calibration of Hull–White σ(t) to co-terminal swaptions: exact bootstrap, one σ per expiry ---------- */
function hwtBoot(P0, a, cells) { // cells sorted by expiry: {T, spec, cp, price}
  const knots = cells.slice(0, -1).map(c => c.T), sig = cells.map(() => 0.01), fit = [];
  cells.forEach((c, k) => {
    const f = ls => { const sg = sig.slice(); for (let j = k; j < sg.length; j++) sg[j] = Math.exp(ls); return hwt(P0, a, knots, sg).euro(c.T, c.spec, c.cp) - c.price; };
    const lo = Math.log(1e-6), hi = Math.log(0.25), flo = f(lo), fhi = f(hi); let ls;
    if (flo >= 0) { ls = lo; fit.push({ T: c.T, ok: false, note: 'market price below what earlier expiries already imply' }); }
    else if (fhi <= 0) { ls = hi; fit.push({ T: c.T, ok: false, note: 'market price above the model maximum' }); }
    else { ls = brent(f, lo, hi, 1e-12, flo, fhi); fit.push({ T: c.T, ok: true }); }
    for (let j = k; j < sig.length; j++) sig[j] = Math.exp(ls); });
  const m = hwt(P0, a, knots, sig); cells.forEach((c, k) => { fit[k].model = m.euro(c.T, c.spec, c.cp); fit[k].market = c.price; fit[k].sig = sig[k]; });
  return { a, knots, sig, fit }; }

/* ---------- G2++ calibration to the ATM swaption matrix (relative vol errors, as in book §10.4) ---------- */
function g2Pack(p) { return [Math.log(p.a), Math.log(p.b), Math.log(p.sig), Math.log(p.eta), Math.atanh(Math.max(-0.995, Math.min(0.995, p.rho)))]; }
function g2Unpack(u) { const a = Math.exp(u[0]), b = Math.exp(u[1]); return { a: Math.max(a, b), b: Math.min(a, b), sig: Math.exp(a >= b ? u[2] : u[3]), eta: Math.exp(a >= b ? u[3] : u[2]), rho: Math.tanh(u[4]) * 0.9999 }; }
/* instantaneous correlation and normal vols of two spot-starting par swap rates (annual fixed) in G2++ */
function g2Corr(m, L1, L2) { const t = 1e-4, h = 1e-6, sens = L => { const S = (x, y) => { let A = 0; for (let k = 1; k <= L; k++) A += m.P(t, t + k, x, y); return (1 - m.P(t, t + L, x, y)) / A; };
    return [(S(h, 0) - S(-h, 0)) / (2 * h), (S(0, h) - S(0, -h)) / (2 * h)]; };
  const a = sens(L1), b = sens(L2), s2 = m.sig * m.sig, e2 = m.eta * m.eta, c = m.rho * m.sig * m.eta, cv = (x, y) => x[0] * y[0] * s2 + x[1] * y[1] * e2 + (x[0] * y[1] + x[1] * y[0]) * c;
  return { corr: cv(a, b) / Math.sqrt(cv(a, a) * cv(b, b)), vol1: Math.sqrt(cv(a, a)), vol2: Math.sqrt(cv(b, b)) }; }
function g2Calib(P0in, cells, o = {}) { // cells: {T, spec, A, mkt (normal vol, decimal), w}; o.corr: {L1, L2, target} anchors the factor correlation (book §8.3)
  const P0 = curveTab(P0in), rel = o.rel !== false, nq = o.nq || 32;
  const model = p => { const m = g2(P0, p); return cells.map(c => m.euro(c.T, c.spec, 1, { nq }) / (c.A * Math.sqrt(c.T / (2 * Math.PI)))); };
  const F = u => { const p = g2Unpack(u); if (!isFinite(p.a + p.b + p.sig + p.eta) || p.a > 3 || p.b < 1e-4) return [...cells.map(() => 10), ...(o.corr ? [10] : [])]; const mv = model(p);
    const r = mv.map((v, i) => (rel ? (v / cells[i].mkt - 1) : (v - cells[i].mkt) * 1e4) * Math.sqrt(cells[i].w || 1));
    if (o.corr) r.push((g2Corr(g2(P0, p), o.corr.L1, o.corr.L2).corr - o.corr.target) * Math.sqrt(cells.length)); return r; };
  const lvl = cells.reduce((s, c) => s + c.mkt, 0) / cells.length;
  const starts = o.init ? [o.init] : [{ a: 0.6, b: 0.03, sig: lvl * 1.2, eta: lvl * 0.9, rho: -0.85 }, { a: 0.25, b: 0.02, sig: lvl * 0.7, eta: lvl * 0.8, rho: -0.5 }];
  let best = null; for (const s0 of starts) { const r = lm(F, g2Pack(s0), { maxIt: o.maxIt || 40, tol: 1e-9 }); if (!best || r.f < best.f) best = r; }
  const p = g2Unpack(best.p), mv = model(p), ic = o.corr ? g2Corr(g2(P0, p), o.corr.L1, o.corr.L2).corr : NaN;
  return { p, model: mv, corr: ic, corrTarget: o.corr ? o.corr.target : NaN, resid: mv.map((v, i) => (cells[i].mkt - v) * 1e4), rmsBp: Math.sqrt(mv.reduce((s, v, i) => s + ((v - cells[i].mkt) * 1e4) ** 2, 0) / cells.length),
    rmsRel: Math.sqrt(mv.reduce((s, v, i) => s + (v / cells[i].mkt - 1) ** 2, 0) / cells.length), it: best.it }; }

/* ---------- PDE pricing of Bermudan exercise (swaptions, callable bonds) under the terminal measure Q^{T_N} ----------
   U = V / P(t, T_N) is a Q^{T_N}-martingale (book ch. 7). 1 factor: Crank–Nicolson; 2 factors: Douglas ADI in rotated coordinates
   (x, w = y − c·x with c = ρη/σ), which removes the mixed derivative. Rannacher implicit steps after each exercise date. */
function timeGrid(keys, npy) { const k = [...new Set(keys.map(t => +t.toFixed(10)))].sort((p, q) => p - q), g = [k[0]];
  for (let i = 1; i < k.length; i++) { const n = Math.max(1, Math.ceil((k[i] - k[i - 1]) * npy)); for (let j = 1; j <= n; j++) g.push(k[i - 1] + (k[i] - k[i - 1]) * j / n); } return g; }
function pdeBerm(m, spec, o = {}) {
  const ex = spec.ex.filter(e => e.t > 1e-8).sort((p, q) => p.t - q.t); if (!ex.length) return { v: 0 };
  const TN = spec.TN, cp = spec.cp || 1, oas = spec.oas || 0, nsd = o.nsd || 7.5, tL = ex[ex.length - 1].t, P0 = m.P0;
  const times = timeGrid([0, ...ex.map(e => e.t)], o.npy || 100), exAt = new Map(ex.map(e => [+e.t.toFixed(10), e]));
  const comp = e => compile(m, e.t, e.spec, { TN, oas });
  if (m.nf === 1) {
    const nx = o.nx || 401; let mlo = 0, mhi = 0; ex.forEach(e => { const mu = m.ms(0, e.t, TN); mlo = Math.min(mlo, mu); mhi = Math.max(mhi, mu); });
    const sd = Math.sqrt(m.vr(0, tL)), lo0 = mlo - nsd * sd, hi0 = mhi + nsd * sd, h = (hi0 - lo0) / (nx - 1), i0 = Math.round(-lo0 / h), x = Float64Array.from({ length: nx }, (_, i) => (i - i0) * h);
    let U = new Float64Array(nx); const lo = new Float64Array(nx), di = new Float64Array(nx), up = new Float64Array(nx), rhs = new Float64Array(nx), nu = new Float64Array(nx); let ran = 0;
    for (let s = times.length - 1; s >= 1; s--) {
      const e = exAt.get(+times[s].toFixed(10));
      if (e) { const k = comp(e); for (let i = 0; i < nx; i++) { const ev = cp * valAt(k, x[i]); if (ev > U[i]) U[i] = ev; } ran = o.ran ?? 4; }
      const dt = times[s] - times[s - 1], tm = times[s] - dt / 2, dr = m.drift(tm, TN), D = 0.5 * dr.s2, th = ran > 0 ? 1 : 0.5; if (ran > 0) ran--;
      for (let i = 0; i < nx; i++) { const mu = dr.y - m.a * x[i] - dr.s2 * dr.g; let l, d, u;
        if (i === 0) { l = 0; d = -mu / h; u = mu / h; if (mu < 0) { d = 0; u = 0; } } else if (i === nx - 1) { l = -mu / h; d = mu / h; u = 0; if (mu > 0) { l = 0; d = 0; } }
        else { const pe = Math.abs(mu) * h > 2 * D; if (pe) { l = D / (h * h) + (mu < 0 ? -mu / h : 0); u = D / (h * h) + (mu > 0 ? mu / h : 0); d = -l - u; } else { l = D / (h * h) - mu / (2 * h); u = D / (h * h) + mu / (2 * h); d = -2 * D / (h * h); } }
        rhs[i] = U[i] + (1 - th) * dt * (d * U[i] + (i > 0 ? l * U[i - 1] : 0) + (i < nx - 1 ? u * U[i + 1] : 0));
        lo[i] = -th * dt * l; di[i] = 1 - th * dt * d; up[i] = -th * dt * u; }
      tri(lo, di, up, rhs, nx, nu); if (oas) { const f = Math.exp(-oas * dt); for (let i = 0; i < nx; i++) nu[i] *= f; } U = Float64Array.from(nu); }
    return { v: P0(TN) * U[i0], nx, nt: times.length - 1 }; }
  /* two factors: Hundsdorfer–Verwer ADI in (x, y) with the mixed derivative explicit (as QuantLib's FdG2SwaptionEngine),
     implicit Douglas steps after each exercise date to damp the kink */
  const nx = o.nx || 161, ny = o.nw || 121, Dx = 0.5 * m.sig * m.sig, Dy = 0.5 * m.eta * m.eta, Cxy = m.rho * m.sig * m.eta;
  let xl = 0, xh = 0, yl = 0, yh = 0; ex.forEach(e => { const q = m.mom(e.t, TN); xl = Math.min(xl, q.mx); xh = Math.max(xh, q.mx); yl = Math.min(yl, q.my); yh = Math.max(yh, q.my); });
  const qL = m.mom(tL, TN), sdx = Math.sqrt(qL.vx), sdy = Math.sqrt(qL.vy), gx0 = xl - nsd * sdx, gx1 = xh + nsd * sdx, gy0 = yl - nsd * sdy, gy1 = yh + nsd * sdy;
  const hx = (gx1 - gx0) / (nx - 1), hy = (gy1 - gy0) / (ny - 1), ix0 = Math.round(-gx0 / hx), iy0 = Math.round(-gy0 / hy);
  const X = Float64Array.from({ length: nx }, (_, i) => (i - ix0) * hx), Y = Float64Array.from({ length: ny }, (_, j) => (j - iy0) * hy), NN = nx * ny;
  const coef = (mu, D, h, i, n) => { if (i === 0) return mu < 0 ? [0, 0, 0] : [0, -mu / h, mu / h]; if (i === n - 1) return mu > 0 ? [0, 0, 0] : [-mu / h, mu / h, 0];
    if (Math.abs(mu) * h > 2 * D) { const l = D / (h * h) + (mu < 0 ? -mu / h : 0), u = D / (h * h) + (mu > 0 ? mu / h : 0); return [l, -l - u, u]; }
    return [D / (h * h) - mu / (2 * h), -2 * D / (h * h), D / (h * h) + mu / (2 * h)]; };
  const cx = new Float64Array(3 * nx), cy = new Float64Array(3 * ny);
  const setCoef = dr => { for (let i = 0; i < nx; i++) { const k = coef(-m.a * X[i] + dr.cx, Dx, hx, i, nx); cx[3 * i] = k[0]; cx[3 * i + 1] = k[1]; cx[3 * i + 2] = k[2]; }
    for (let j = 0; j < ny; j++) { const k = coef(-m.b * Y[j] + dr.cy, Dy, hy, j, ny); cy[3 * j] = k[0]; cy[3 * j + 1] = k[1]; cy[3 * j + 2] = k[2]; } };
  const A1 = (U, out) => { for (let i = 0; i < nx; i++) { const l = cx[3 * i], d = cx[3 * i + 1], u = cx[3 * i + 2]; for (let j = 0; j < ny; j++) { const id = i * ny + j; out[id] = d * U[id] + (i > 0 ? l * U[id - ny] : 0) + (i < nx - 1 ? u * U[id + ny] : 0); } } };
  const A2 = (U, out) => { for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const id = i * ny + j, l = cy[3 * j], d = cy[3 * j + 1], u = cy[3 * j + 2]; out[id] = d * U[id] + (j > 0 ? l * U[id - 1] : 0) + (j < ny - 1 ? u * U[id + 1] : 0); } };
  const A0 = (U, out) => { const k = Cxy / (4 * hx * hy); out.fill(0); for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++) { const id = i * ny + j; out[id] = k * (U[id + ny + 1] - U[id + ny - 1] - U[id - ny + 1] + U[id - ny - 1]); } };
  const nmax = Math.max(nx, ny), lo = new Float64Array(nmax), di = new Float64Array(nmax), up = new Float64Array(nmax), rhs = new Float64Array(nmax), sol = new Float64Array(nmax);
  const S1 = (R, w, out) => { for (let j = 0; j < ny; j++) { for (let i = 0; i < nx; i++) { lo[i] = -w * cx[3 * i]; di[i] = 1 - w * cx[3 * i + 1]; up[i] = -w * cx[3 * i + 2]; rhs[i] = R[i * ny + j]; } tri(lo, di, up, rhs, nx, sol); for (let i = 0; i < nx; i++) out[i * ny + j] = sol[i]; } };
  const S2 = (R, w, out) => { for (let i = 0; i < nx; i++) { for (let j = 0; j < ny; j++) { lo[j] = -w * cy[3 * j]; di[j] = 1 - w * cy[3 * j + 1]; up[j] = -w * cy[3 * j + 2]; rhs[j] = R[i * ny + j]; } tri(lo, di, up, rhs, ny, sol); for (let j = 0; j < ny; j++) out[i * ny + j] = sol[j]; } };
  const U = new Float64Array(NN), a0 = new Float64Array(NN), a1 = new Float64Array(NN), a2 = new Float64Array(NN), b0 = new Float64Array(NN), b1 = new Float64Array(NN), b2 = new Float64Array(NN), Y0 = new Float64Array(NN), Y1 = new Float64Array(NN), Y2 = new Float64Array(NN), R = new Float64Array(NN);
  const TH = 0.5 + Math.sqrt(3) / 6; let ran = 0;
  for (let s = times.length - 1; s >= 1; s--) {
    const e = exAt.get(+times[s].toFixed(10));
    if (e) { const k = comp(e), fx = [], fy = []; for (let q = 0; q < k.n; q++) { fx.push(Float64Array.from(X, x => Math.exp(k.la[q] - k.ka[q] * x))); fy.push(Float64Array.from(Y, y => Math.exp(-k.kb[q] * y))); }
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { let v = 0; for (let q = 0; q < k.n; q++) v += k.c[q] * fx[q][i] * fy[q][j]; v *= cp; const id = i * ny + j; if (v > U[id]) U[id] = v; }
      ran = o.ran ?? 4; }
    const dt = times[s] - times[s - 1]; setCoef(m.drift(times[s] - dt / 2, TN)); A0(U, a0); A1(U, a1); A2(U, a2);
    for (let id = 0; id < NN; id++) Y0[id] = U[id] + dt * (a0[id] + a1[id] + a2[id]);
    if (ran > 0) { ran--; for (let id = 0; id < NN; id++) R[id] = Y0[id] - dt * a1[id]; S1(R, dt, Y1); for (let id = 0; id < NN; id++) R[id] = Y1[id] - dt * a2[id]; S2(R, dt, U); }
    else { for (let id = 0; id < NN; id++) R[id] = Y0[id] - TH * dt * a1[id]; S1(R, TH * dt, Y1); for (let id = 0; id < NN; id++) R[id] = Y1[id] - TH * dt * a2[id]; S2(R, TH * dt, Y2);
      A0(Y2, b0); A1(Y2, b1); A2(Y2, b2); for (let id = 0; id < NN; id++) Y0[id] += 0.5 * dt * (b0[id] + b1[id] + b2[id] - a0[id] - a1[id] - a2[id]);
      for (let id = 0; id < NN; id++) R[id] = Y0[id] - TH * dt * b1[id]; S1(R, TH * dt, Y1); for (let id = 0; id < NN; id++) R[id] = Y1[id] - TH * dt * b2[id]; S2(R, TH * dt, U); }
    if (oas) { const f = Math.exp(-oas * dt); for (let id = 0; id < NN; id++) U[id] *= f; } }
  return { v: P0(TN) * U[ix0 * ny + iy0], nx, nw: ny, nt: times.length - 1 }; }
/* two grids and Richardson extrapolation: value and an estimate of the numerical error */
function pdeRich(m, spec, o = {}) { const c = pdeBerm(m, spec, { ...o }), f = pdeBerm(m, spec, { ...o, nx: 2 * (o.nx || (m.nf === 1 ? 401 : 161)) - 1, nw: 2 * (o.nw || 121) - 1, npy: 2 * (o.npy || 100) });
  return { v: f.v + (f.v - c.v) / 3, coarse: c.v, fine: f.v, err: Math.abs(f.v - c.v) / (m.nf === 1 ? 3 : 1) }; } // two factors converge more slowly: quote the full grid difference

/* ---------- CMS spread option under a Gaussian model: exact quadrature over the state at fixing (book §8.3: one factor
   forces perfect correlation, the two-factor model does not) ---------- */
function cmsSpread(m, per, K, cp, o = {}) { // per: [{Tf, Tp, acc, s1:{flt, ann}, s2:{flt, ann}}], specs as bond terms; payoff acc·(cp·(S1 − S2 − K))^+ at Tp
  const rows = []; let tot = 0;
  for (const q of per) {
    if (q.Tf <= 1e-6) { rows.push({ ...q, pv: NaN, note: 'fixed' }); continue; }
    const f1 = compile(m, q.Tf, q.s1.flt), a1 = compile(m, q.Tf, q.s1.ann), f2 = compile(m, q.Tf, q.s2.flt), a2 = compile(m, q.Tf, q.s2.ann), pp = compile(m, q.Tf, [{ c: 1, a: q.Tp }]);
    const pay = (x, y) => { const sp = valAt(f1, x, y) / valAt(a1, x, y) - valAt(f2, x, y) / valAt(a2, x, y) - K; return Math.max(cp * sp, 0) * valAt(pp, x, y); };
    let v;
    if (m.nf === 1) { const mu = m.ms(0, q.Tf, q.Tf), sd = Math.sqrt(m.vr(0, q.Tf)); v = panels(z => pay(mu + sd * z, 0) * npdf(z), -10, 10, o.np || 160, 8, z => cp * (valAt(f1, mu + sd * z) / valAt(a1, mu + sd * z) - valAt(f2, mu + sd * z) / valAt(a2, mu + sd * z) - K)); }
    else { const mo = m.mom(q.Tf, q.Tf), sx = Math.sqrt(mo.vx), sy = Math.sqrt(mo.vy), rxy = mo.cxy / (sx * sy), sc = sy * Math.sqrt(1 - rxy * rxy), g = gl(o.nq || 48); v = 0;
      for (let i = 0; i < g.x.length; i++) { const z = 9 * g.x[i], x = mo.mx + sx * z, my = mo.my + rxy * sy * z;
        const inner = panels(u => pay(x, my + sc * u) * npdf(u), -10, 10, o.np || 96, 6, u => { const y = my + sc * u; return cp * (valAt(f1, x, y) / valAt(a1, x, y) - valAt(f2, x, y) / valAt(a2, x, y) - K); });
        v += g.w[i] * 9 * npdf(z) * inner; } }
    const pv = q.acc * m.P0(q.Tf) * v; tot += pv; rows.push({ Tf: q.Tf, Tp: q.Tp, pv }); }
  return { pv: tot, rows }; }
function panels(f, a, b, np, n, kink) { // Gauss–Legendre on panels, splitting any panel where kink() changes sign
  const h = (b - a) / np; let s = 0, k0 = kink(a);
  for (let p = 0; p < np; p++) { const x0 = a + p * h, x1 = x0 + h, k1 = kink(x1);
    if (k0 * k1 < 0) { const r = brent(kink, x0, x1, 1e-13, k0, k1); s += integ(f, x0, r, n) + integ(f, r, x1, n); } else if (k0 > 0 || k1 > 0) s += integ(f, x0, x1, n);
    k0 = k1; }
  return s; }

/* ---------- BGM / LIBOR market model (book ch. 9–10): shifted lognormal forwards, Rebonato vol g(τ) = (A + Bτ)e^{−Cτ} + D,
   correlation ρ_kl = ρ∞ + (1 − ρ∞)e^{−β|T_k − T_l|}; swaption vols by the frozen-weights approximation (Prop. 10.2) ---------- */
function lmmSetup(o) { // o: {T: grid with T[0] = 0, df: P0 at T, s: basis per period, d: shift, p: {A,B,C,D,rinf,beta}, phi}
  const T = o.T, n = T.length - 1, del = [], F0 = [], s = o.s || new Array(n).fill(0), phi = o.phi || new Array(n).fill(1), d = o.d ?? 0.02, p = o.p;
  for (let k = 0; k < n; k++) { del.push(T[k + 1] - T[k]); F0.push((o.df[k] / o.df[k + 1] - 1) / del[k]); }
  const rho = (k, l) => p.rinf + (1 - p.rinf) * Math.exp(-p.beta * Math.abs(T[k] - T[l]));
  const g = tau => tau < 0 ? 0 : (p.A + p.B * tau) * Math.exp(-p.C * tau) + p.D;
  /* ∫_{t1}^{t2} g(T_k − t) g(T_l − t) dt in closed form (t2 ≤ min(T_k, T_l)) */
  function igg(k, l, t1, t2) { const Tk = T[k], Tl = T[l], A = p.A, B = p.B, C = Math.max(p.C, 1e-8), D = p.D;
    const Fp = tau => -Math.exp(-C * tau) * ((A + B * tau) / C + B / (C * C)); // antiderivative of (A + Bτ)e^{−Cτ}
    const I2 = Tx => D * (Fp(Tx - t2) - Fp(Tx - t1)) * -1; // D ∫ (A + B(Tx − t))e^{−C(Tx−t)} dt over t
    const al = A + B * Tk, be = A + B * Tl, p0 = al * be, p1 = -B * (al + be), p2 = B * B, lam = 2 * C;
    const Ph = t => Math.exp(lam * t - C * (Tk + Tl)) * (p0 / lam + p1 * (t / lam - 1 / (lam * lam)) + p2 * (t * t / lam - 2 * t / (lam * lam) + 2 / (lam * lam * lam)));
    return D * D * (t2 - t1) + I2(Tk) + I2(Tl) + Ph(t2) - Ph(t1); }
  return { T, n, del, F0, s, phi, d, p, rho, g, igg, df: o.df }; }
/* model ATM normal vol of the swaption expiring at T_i on the swap T_i..T_j, fixed leg every q periods */
function lmmSwaptionN(L, i, j, q) {
  const { T, del, F0, s, phi, d, df } = L; let A = 0; for (let m = i + q; m <= j; m += q) A += (T[m] - T[m - q]) * df[m];
  let S = 0; const w = []; for (let k = i; k < j; k++) { w.push(del[k] * df[k + 1] / A); S += w[k - i] * (F0[k] + s[k]); }
  let V = 0, sh = 0; for (let k = i; k < j; k++) { const xk = w[k - i] * (F0[k] + d) * phi[k]; sh += w[k - i] * (F0[k] + d);
    for (let l = i; l < j; l++) V += xk * w[l - i] * (F0[l] + d) * phi[l] * L.rho(k, l) * L.igg(k, l, 0, T[i]); }
  const Ti = T[i], sB = Math.sqrt(Math.max(V, 1e-300) / Ti) / sh, px = sh * (2 * ncdf(sB * Math.sqrt(Ti) / 2) - 1);
  return { volN: px / Math.sqrt(Ti / (2 * Math.PI)), S, A, volB: sB, shiftS: sh - S }; }
function lmmPack(p) { return [Math.log(p.A + p.D), p.B, Math.log(p.C), Math.log(p.D), Math.log(p.rinf / (1 - p.rinf)), Math.log(p.beta)]; }
function lmmUnpack(u) { const D = Math.exp(u[3]); return { A: Math.exp(u[0]) - D, B: u[1], C: Math.exp(u[2]), D, rinf: 1 / (1 + Math.exp(-u[4])), beta: Math.exp(u[5]) }; }
function lmmCalib(base, cells, o = {}) { // cells: {i, j, q, mkt (normal vol), w}; base: lmmSetup inputs without p; o.fix: {rinf, beta} holds correlation fixed
  const run = p => { const L = lmmSetup({ ...base, p }); return cells.map(c => lmmSwaptionN(L, c.i, c.j, c.q).volN); };
  const un = u => o.fix ? lmmUnpack([...u, Math.log(o.fix.rinf / (1 - o.fix.rinf)), Math.log(o.fix.beta)]) : lmmUnpack(u);
  const F = u => { const p = un(u); if (!(p.C > 1e-4 && p.C < 10 && p.beta < 20 && p.D > 0)) return cells.map(() => 10); const mv = run(p);
    return mv.map((v, k) => (isFinite(v) ? v / cells[k].mkt - 1 : 10) * Math.sqrt(cells[k].w || 1)); };
  const lv = cells.reduce((s, c) => s + c.mkt, 0) / cells.length / (0.04 + (base.d ?? 0.02));
  const starts = o.init ? [o.init] : [{ A: 0.3 * lv, B: 0.8 * lv, C: 0.9, D: 0.8 * lv, rinf: 0.35, beta: 0.12 }, { A: -0.2 * lv, B: 0.5 * lv, C: 0.5, D: lv, rinf: 0.5, beta: 0.05 }];
  let best = null; for (const s0 of starts) { const u0 = lmmPack(o.fix ? { ...s0, ...o.fix } : s0), r = lm(F, o.fix ? u0.slice(0, 4) : u0, { maxIt: o.maxIt || 80, tol: 1e-10 }); if (!best || r.f < best.f) best = r; }
  const p = un(best.p), mv = run(p);
  return { p, model: mv, resid: mv.map((v, k) => (cells[k].mkt - v) * 1e4), rmsBp: Math.sqrt(mv.reduce((s, v, k) => s + ((v - cells[k].mkt) * 1e4) ** 2, 0) / cells.length),
    rmsRel: Math.sqrt(mv.reduce((s, v, k) => s + (v / cells[k].mkt - 1) ** 2, 0) / cells.length), it: best.it }; }
function lmmCorr(L, q, L1, L2) { const dl = L.T[1] - L.T[0], w = Ly => { const j = Math.round(Ly / dl); let A = 0; for (let m = q; m <= j; m += q) A += (L.T[m] - L.T[m - q]) * L.df[m];
    return Array.from({ length: j }, (_, k) => k === 0 ? 0 : L.del[k] * L.df[k + 1] / A * (L.F0[k] + L.d) * L.phi[k] * L.g(L.T[k])); };
  const a = w(L1), b = w(L2), cv = (x, y) => { let s = 0; x.forEach((u, k) => { if (u) y.forEach((v, l) => { s += u * v * L.rho(k, l); }); }); return s; };
  return { corr: cv(a, b) / Math.sqrt(cv(a, a) * cv(b, b)), vol1: Math.sqrt(cv(a, a)), vol2: Math.sqrt(cv(b, b)) }; }
function lmmCalibCorr(base, cells, o = {}) { // correlation decay β solved so the model's 2Y–10Y swap-rate correlation equals the target; ρ∞ held at o.rinf
  const rinf = o.rinf ?? 0.3, q = o.q || 2, tgt = o.corr || { L1: 2, L2: 10, target: 0.85 };
  let beta = 0.1, cal = null;
  for (let it = 0; it < 3; it++) { cal = lmmCalib(base, cells, { ...o, fix: { rinf, beta } });
    const f = lb => lmmCorr(lmmSetup({ ...base, p: { ...cal.p, rinf, beta: Math.exp(lb) } }), q, tgt.L1, tgt.L2).corr - tgt.target, lo = Math.log(1e-4), hi = Math.log(5), flo = f(lo), fhi = f(hi);
    const nb = flo * fhi < 0 ? Math.exp(brent(f, lo, hi, 1e-10, flo, fhi)) : (flo > 0 && fhi > 0 ? 5 : 1e-4); if (Math.abs(nb / beta - 1) < 1e-4) { beta = nb; break; } beta = nb; }
  cal = lmmCalib(base, cells, { ...o, fix: { rinf, beta } }); cal.corr = lmmCorr(lmmSetup({ ...base, p: cal.p }), q, tgt.L1, tgt.L2).corr; cal.corrTarget = tgt.target; return cal; }
/* scale each forward's vol so co-terminal swaptions are repriced exactly (used before pricing a Bermudan) */
function lmmCoterm(base, p, list) { // list: [{i, j, q, mkt}] sorted by i; scales phi_k for k in [i, i_next)
  const phi = new Array(base.T.length - 1).fill(1), out = [];
  for (let r = list.length - 1; r >= 0; r--) { const c = list[r], hi = r + 1 < list.length ? list[r + 1].i : c.j;
    const f = lf => { for (let k = c.i; k < hi; k++) phi[k] = Math.exp(lf); return lmmSwaptionN(lmmSetup({ ...base, p, phi }), c.i, c.j, c.q).volN - c.mkt; };
    const lo = f(Math.log(0.05)), hi2 = f(Math.log(5)); let lf = 0; if (lo < 0 && hi2 > 0) lf = brent(f, Math.log(0.05), Math.log(5), 1e-12, lo, hi2); f(lf); out.push({ i: c.i, scale: Math.exp(lf) }); }
  return { phi, scales: out.reverse() }; }
function factorLoads(L, nf) { const n = L.n, R = []; for (let k = 0; k < n; k++) { R.push([]); for (let l = 0; l < n; l++) R[k].push(L.rho(k, l)); }
  const eg = jacobiEig(R), m = Math.min(nf, n), B = [];
  for (let k = 0; k < n; k++) { const row = []; let nn = 0; for (let f = 0; f < m; f++) { const v = eg.vectors[f][k] * Math.sqrt(Math.max(eg.values[f], 0)); row.push(v); nn += v * v; } B.push(row.map(v => v / Math.sqrt(nn || 1))); }
  return B; }
/* simulate one path under the spot measure (predictor–corrector, log-Euler on shifted forwards); returns deflated values at exercise dates */
function lmmPathFn(L, B, nf, sub = 1) {
  const n = L.n, T = L.T, d = L.d, sb = new Float64Array(n), X = new Float64Array(n), Xp = new Float64Array(n), mu0 = new Float64Array(n), mu1 = new Float64Array(n), cum = new Float64Array(nf), Z = new Float64Array(nf);
  const sbs = []; for (let q = 0; q < n; q++) for (let ss = 0; ss < sub; ss++) { const t0 = T[q] + (T[q + 1] - T[q]) * ss / sub, t1 = T[q] + (T[q + 1] - T[q]) * (ss + 1) / sub, row = new Float64Array(n);
    for (let k = q + 1; k < n; k++) row[k] = L.phi[k] * Math.sqrt(Math.max(L.igg(k, k, t0, t1), 0) / (t1 - t0)); sbs.push({ row, dt: t1 - t0 }); }
  const drift = (Xa, q, out) => { cum.fill(0); for (let k = q; k < n; k++) { const Fk = Xa[k] - d, w = L.del[k] * Xa[k] * sb[k] / (1 + L.del[k] * Fk); let m = 0; for (let f = 0; f < nf; f++) { cum[f] += w * B[k][f]; m += B[k][f] * cum[f]; } out[k] = sb[k] * m; } };
  return function path(R, anti, onStep) { // R: normals, nf per sub-step; onStep(q, X, N) at each grid date T_q (X = OIS forwards + shift); return false to stop
    for (let k = 0; k < n; k++) X[k] = L.F0[k] + d; let N = 1, ri = 0, si = 0;
    for (let q = 0; q < n; q++) {
      if (onStep(q, X, N) === false) return;
      N *= 1 + L.del[q] * (X[q] - d);
      for (let ss = 0; ss < sub; ss++, si++) { const st = sbs[si], dt = st.dt, sq = Math.sqrt(dt); for (let k = q + 1; k < n; k++) sb[k] = st.row[k];
        for (let f = 0; f < nf; f++) Z[f] = anti ? -R[ri + f] : R[ri + f]; ri += nf;
        drift(X, q + 1, mu0);
        for (let k = q + 1; k < n; k++) { let e = 0; for (let f = 0; f < nf; f++) e += B[k][f] * Z[f]; Xp[k] = X[k] * Math.exp((mu0[k] - 0.5 * sb[k] * sb[k]) * dt + sb[k] * sq * e); }
        drift(Xp, q + 1, mu1);
        for (let k = q + 1; k < n; k++) { let e = 0; for (let f = 0; f < nf; f++) e += B[k][f] * Z[f]; X[k] *= Math.exp((0.5 * (mu0[k] + mu1[k]) - 0.5 * sb[k] * sb[k]) * dt + sb[k] * sq * e); } } }
    onStep(n, X, N); }; }
/* Bermudan by Longstaff–Schwartz: pass 1 estimates the exercise rule on stored paths, pass 2 prices with fresh paths (lower bound) */
function lmmBerm(setup, spec, o) { // spec: {ex: [{q, c: [[m, coef], ...], ann: [[m, tau], ...]}], cp}; o: {mode:'fit'|'price', n, seed, beta}
  const L = lmmSetup(setup), nf = Math.min(o.nf || 40, L.n), B = factorLoads(L, nf), path = lmmPathFn(L, B, nf, o.sub || 1), r = rng(o.seed || 1), cp = spec.cp || 1, nex = spec.ex.length, exq = new Map(spec.ex.map((e, i) => [e.q, i])); const qLast = Math.max(...spec.ex.map(e => e.q));
  const zcb = (X, q, m) => { let p = 1; for (let j = q; j < m; j++) p /= 1 + L.del[j] * (X[j] - L.d); return p; };
  const evAt = (e, X) => { let v = 0, a = 0; for (const [m, c] of e.c) v += c * zcb(X, e.q, m); for (const [m, t] of e.ann) a += t * zcb(X, e.q, m); return { v: cp * v, a }; };
  const basis = (ev, a, N) => { const x = ev / N, y = a / N; return [1, x, x * x, x * x * x, y, x * y]; };
  const nb = 6, npath = o.n || 20000, nd = L.n * nf * (o.sub || 1), R = new Float64Array(nd), P0N = setup.P0N ?? 1;
  const draw = () => { for (let i = 0; i < nd; i++) R[i] = r.n(); return R; };
  if (o.mode === 'fit') {
    const EV = new Float64Array(npath * nex), BS = new Float64Array(npath * nex * nb);
    for (let p = 0; p < npath; p += 2) { const Z = draw(); for (let s = 0; s < 2; s++) { const pi = p + s; if (pi >= npath) break;
      path(Z, s === 1, (q, X, N) => { if (q > qLast) return false; const k = exq.get(q); if (k === undefined) return; const e = evAt(spec.ex[k], X); EV[pi * nex + k] = e.v / N; basis(e.v, e.a, N).forEach((v, j) => { BS[(pi * nex + k) * nb + j] = v; }); }); } }
    const CF = new Float64Array(npath), beta = new Array(nex).fill(null);
    for (let p = 0; p < npath; p++) CF[p] = Math.max(EV[p * nex + nex - 1], 0);
    for (let k = nex - 2; k >= 0; k--) { const A = Array.from({ length: nb }, () => new Array(nb).fill(0)), y = new Array(nb).fill(0); let cnt = 0;
      for (let p = 0; p < npath; p++) { const ev = EV[p * nex + k]; if (ev <= 0) continue; cnt++; const o2 = (p * nex + k) * nb; for (let i = 0; i < nb; i++) { y[i] += BS[o2 + i] * CF[p]; for (let j = 0; j < nb; j++) A[i][j] += BS[o2 + i] * BS[o2 + j]; } }
      if (cnt < 3 * nb) continue; for (let i = 0; i < nb; i++) A[i][i] += 1e-12 * (A[i][i] + 1e-30); const bt = solve(A, y); if (!bt) continue; beta[k] = bt;
      for (let p = 0; p < npath; p++) { const ev = EV[p * nex + k]; if (ev <= 0) continue; const o2 = (p * nex + k) * nb; let cv = 0; for (let i = 0; i < nb; i++) cv += bt[i] * BS[o2 + i]; if (ev > cv) CF[p] = ev; } }
    let s = 0; for (let p = 0; p < npath; p++) s += CF[p];
    return { beta, inSample: P0N * s / npath }; }
  let sum = 0, sum2 = 0, n2 = 0;
  for (let p = 0; p < npath; p += 2) { const Z = draw(); let pair = 0;
    for (let s = 0; s < 2; s++) { let pay = 0;
      path(Z, s === 1, (q, X, N) => { if (q > qLast) return false; const k = exq.get(q); if (k === undefined) return; const e = evAt(spec.ex[k], X), ev = e.v / N; if (ev <= 0) return;
        if (k === nex - 1) { pay = ev; return false; } const bt = o.beta[k]; if (!bt) return; const bs = basis(e.v, e.a, N); let cv = 0; for (let i = 0; i < nb; i++) cv += bt[i] * bs[i]; if (ev > cv) { pay = ev; return false; } });
      pair += pay / 2; }
    sum += pair; sum2 += pair * pair; n2++; }
  return { sum: P0N * sum, sum2: P0N * P0N * sum2, n: n2 }; }
/* European swaption by simulation, to check the frozen-weights approximation */
function lmmEuro(setup, e, cp, o) { const L = lmmSetup(setup), nf = Math.min(o.nf || 40, L.n), B = factorLoads(L, nf), path = lmmPathFn(L, B, nf, o.sub || 1), r = rng(o.seed || 7);
  let sum = 0, sum2 = 0, n2 = 0; const npath = o.n || 20000, nd = L.n * nf * (o.sub || 1), R = new Float64Array(nd), P0N = setup.P0N ?? 1;
  const zcb = (X, q, m) => { let p = 1; for (let j = q; j < m; j++) p /= 1 + L.del[j] * (X[j] - L.d); return p; };
  for (let p = 0; p < npath; p += 2) { for (let i = 0; i < nd; i++) R[i] = r.n(); let pair = 0;
    for (let s = 0; s < 2; s++) { path(R, s === 1, (q, X, N) => { if (q !== e.q) return; let v = 0; for (const [m, c] of e.c) v += c * zcb(X, q, m); pair += Math.max(cp * v, 0) / N / 2; return false; }); }
    sum += pair; sum2 += pair * pair; n2++; }
  return { sum: P0N * sum, sum2: P0N * P0N * sum2, n: n2 }; }

/* ---------- Svensson curve (book §5.4–5.5, §8.1): fit to par yields or to bond prices ---------- */
const sv = {
  zero(p, T) { const t1 = Math.max(p[4], 1e-3), t2 = Math.max(p[5], 1e-3), x1 = T / t1, x2 = T / t2, e1 = Math.exp(-x1), e2 = Math.exp(-x2), L1 = T < 1e-8 ? 1 : (1 - e1) / x1, L2 = T < 1e-8 ? 1 : (1 - e2) / x2;
    return p[0] + p[1] * L1 + p[2] * (L1 - e1) + p[3] * (L2 - e2); },
  df(p, T) { return Math.exp(-sv.zero(p, T) * T); },
  par(p, T, f) { let A = 0, t = T; const dt = 1 / f; while (t > 1e-9) { A += Math.min(dt, t) * sv.df(p, t); t -= dt; } return (1 - sv.df(p, T)) / A; },
  fit(pts, f, o = {}) { // pts: [{T, y (decimal par yield), w}]
    const F = u => { const p = [u[0], u[1], u[2], u[3], Math.exp(u[4]), Math.exp(u[5])]; return pts.map(q => (sv.par(p, q.T, f) - q.y) * 1e4 * Math.sqrt(q.w || 1)); };
    const yl = pts[pts.length - 1].y, ys = pts[0].y; let best = null;
    const starts = o.init ? [o.init] : [[0.5, 6], [1.5, 10], [3, 12], [0.8, 3]].map(([a, b]) => [yl, ys - yl, 0, 0, Math.log(a), Math.log(b)]);
    for (const s0 of starts) { const r = lm(F, s0, { maxIt: 120, tol: 1e-12 }); if (!best || r.f < best.f) best = r; }
    const p = [best.p[0], best.p[1], best.p[2], best.p[3], Math.exp(best.p[4]), Math.exp(best.p[5])];
    return { p, u: best.p, rows: pts.map(q => ({ T: q.T, y: q.y, fit: sv.par(p, q.T, f), residBp: (q.y - sv.par(p, q.T, f)) * 1e4 })) }; },
  bondPx(p, b) { let v = 0; b.cf.forEach(([t, c]) => { v += c * sv.df(p, t); }); return v; },
  fitBonds(bonds, o = {}) { // bonds: {cf: [[t, amount per 100]], dirty, dur (years)}
    const F = u => { const p = [u[0], u[1], u[2], u[3], Math.exp(u[4]), Math.exp(u[5])]; return bonds.map(b => (sv.bondPx(p, b) - b.dirty) / Math.max(b.dur, 0.05) / 100 * 1e4); };
    let best = null; for (const s0 of (o.init ? [o.init] : [[0.045, -0.005, 0, 0, Math.log(1.5), Math.log(10)], [0.04, 0.005, -0.01, 0.01, Math.log(0.7), Math.log(5)]])) { const r = lm(F, s0, { maxIt: 150, tol: 1e-12 }); if (!best || r.f < best.f) best = r; }
    const p = [best.p[0], best.p[1], best.p[2], best.p[3], Math.exp(best.p[4]), Math.exp(best.p[5])];
    return { p, resid: bonds.map(b => (b.dirty - sv.bondPx(p, b)) / Math.max(b.dur, 0.05) / 100 * 1e4) }; } }; // resid in bp of yield: positive = price above curve (rich)

/* ---------- factor scenarios: Gaussian or Student-t draws of factor scores, quadratic P&L in factor space ---------- */
function scenarioPnl(o) { // o: {nf, chol (nf×nf lower), g (nf), H (nf×nf), n, seed, df (Student-t dof, 0 = Gaussian), scale}
  const r = rng(o.seed || 11), nf = o.nf, L = o.chol, out = new Float64Array(o.n), z = new Float64Array(nf), f = new Float64Array(nf);
  for (let k = 0; k < o.n; k++) { for (let i = 0; i < nf; i++) z[i] = r.n();
    let sc = 1; if (o.df > 2) { let c = 0; for (let i = 0; i < o.df; i++) { const q = r.n(); c += q * q; } sc = Math.sqrt((o.df - 2) / c); }
    for (let i = 0; i < nf; i++) { let s = 0; for (let j = 0; j <= i; j++) s += L[i][j] * z[j]; f[i] = s * sc * (o.scale || 1); }
    let p = 0; for (let i = 0; i < nf; i++) { p += o.g[i] * f[i]; for (let j = 0; j < nf; j++) p += 0.5 * o.H[i][j] * f[i] * f[j]; } out[k] = p; }
  return out; }
function tailStats(x, lvl = [0.99, 0.975]) { const s = Float64Array.from(x).sort(), n = s.length, q = a => s[Math.max(0, Math.floor((1 - a) * n) - 1)];
  const es = a => { const m = Math.max(1, Math.floor((1 - a) * n)); let t = 0; for (let i = 0; i < m; i++) t += s[i]; return t / m; };
  return { var99: -q(0.99), es975: -es(0.975), var95: -q(0.95), mean: x.reduce((a, b) => a + b, 0) / n, n, sorted: s }; }

/* ---------- work units callable from a Web Worker with plain data ---------- */
const task = {
  hwtBoot: o => hwtBoot(o.P0, o.a, o.cells),
  g2Calib: o => g2Calib(o.P0, o.cells, o.opt || {}),
  lmmCalib: o => lmmCalibCorr(o.base, o.cells, o.opt || {}),
  lmmCoterm: o => lmmCoterm(o.base, o.p, o.list),
  hwtBerm: o => { const b = hwtBoot(o.P0, o.a, o.cells), m = hwt(o.P0, o.a, b.knots, b.sig), r = o.rich === false ? pdeBerm(m, o.spec, o.grid || {}) : pdeRich(m, o.spec, o.grid || {}); return { ...r, sig: b.sig, knots: b.knots, fit: b.fit }; },
  pde: o => { const m = o.kind === 'g2' ? g2(o.P0, o.p) : hwt(o.P0, o.p.a, o.p.knots, o.p.sig); return o.rich ? pdeRich(m, o.spec, o.grid || {}) : pdeBerm(m, o.spec, o.grid || {}); },
  capModel: o => { const m = o.kind === 'g2' ? g2(o.P0, o.p) : hwt(o.P0, o.p.a, o.p.knots, o.p.sig); let v = 0; const rows = o.rows.map(r => { const x = m.euro(r.Ts, r.spec, o.cp, { nq: 48 }); v += x; return x; }); return { v, rows }; },
  euro: o => { const m = o.kind === 'g2' ? g2(o.P0, o.p) : hwt(o.P0, o.p.a, o.p.knots, o.p.sig); return { v: m.euro(o.T, o.spec, o.cp, { nq: 96 }) }; },
  cmsSpread: o => { const m = o.kind === 'g2' ? g2(o.P0, o.p) : hwt(o.P0, o.p.a, o.p.knots, o.p.sig); return cmsSpread(m, o.per, o.K, o.cp, o.opt || {}); },
  lmmBerm: o => lmmBerm(o.setup, o.spec, o.opt),
  lmmEuro: o => lmmEuro(o.setup, o.e, o.cp, o.opt),
  svFit: o => sv.fit(o.pts, o.f, o.opt || {}),
  svHist: o => { let init = null; return o.rows.map(r => { const pts = o.T.map((T, j) => ({ T, y: r[j] / 100 })).filter(q => isFinite(q.y)); if (pts.length < 6) return null; const f = sv.fit(pts, o.f, init ? { init } : {}); init = f.u; return f.rows.map(q => q.residBp); }); },
  svBonds: o => sv.fitBonds(o.bonds),
  scen: o => { const x = scenarioPnl(o), t = tailStats(x); return { var99: t.var99, es975: t.es975, var95: t.var95, mean: t.mean, n: t.n, hist: histo(t.sorted, 40), worst: Array.from(t.sorted.slice(0, 20)) }; }
};
function histo(s, nb) { const lo = s[0], hi = s[s.length - 1], w = (hi - lo) / nb || 1, c = new Array(nb).fill(0); for (const v of s) c[Math.min(nb - 1, Math.floor((v - lo) / w))]++; return { lo, w, c }; }

return { ncdf, npdf, ninv, gl, integ, brent, tri, solve, jacobiEig, cholesky, lm, rng, curveTab, compile, valAt, affE, hwt, g2, g2E, hwtBoot, g2Calib, g2Pack, g2Unpack, timeGrid, pdeBerm, pdeRich, cmsSpread, panels,
  lmmSetup, lmmSwaptionN, lmmCalib, lmmCalibCorr, lmmCorr, g2Corr, lmmCoterm, factorLoads, lmmPathFn, lmmBerm, lmmEuro, sv, scenarioPnl, tailStats, histo, task };
}
(function (root) { const M = RDMFactory(root); root.MDL = M; root.RDMFactory = RDMFactory; if (typeof module !== 'undefined') module.exports = M; })(typeof window !== 'undefined' ? window : globalThis);

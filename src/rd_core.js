/* Rates Desk engine, part 1: holiday calendars, schedules, curves, instruments, multi-curve bootstrap */
(function (root) {
'use strict';
const E = root.RL;
const RD = root.RD = root.RD || {};
const { ymd, toYMD, isLeap, yf, brent, iso, fmtD, parseDate } = E;
const dim = (y, m) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const dow = s => (((s % 7) + 7 + 4) % 7); // 0 = Sunday

/* ---------------- holiday calendars (rules follow QuantLib's calendars) ---------------- */
function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
  h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
  mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return ymd(y, mo, da); }
function nthDow(y, m, w, n) { if (n > 0) { const f = ymd(y, m, 1); return f + ((w - dow(f) + 7) % 7) + 7 * (n - 1); } const l = ymd(y, m, dim(y, m)); return l - ((dow(l) - w + 7) % 7); }
const satFriSunMon = d => dow(d) === 6 ? d - 1 : dow(d) === 0 ? d + 1 : d;
const CALS = {
  USNY: { name: 'US government securities (SIFMA) — SOFR fixing days', rules: 'New Year, MLK, Presidents, Good Friday, Memorial, Juneteenth, Independence, Labor, Columbus, Veterans, Thanksgiving, Christmas',
    f(y) { const H = [ymd(y, 1, 1)], j1 = ymd(y, 1, 1); if (dow(j1) === 0) H.push(j1 + 1);
      if (y >= 1983) H.push(nthDow(y, 1, 1, 3)); H.push(y >= 1971 ? nthDow(y, 2, 1, 3) : ymd(y, 2, 22));
      if (y !== 2015 && y !== 2021 && y !== 2023) H.push(easter(y) - 2);
      H.push(y >= 1971 ? nthDow(y, 5, 1, -1) : ymd(y, 5, 30)); if (y >= 2022) H.push(satFriSunMon(ymd(y, 6, 19)));
      H.push(satFriSunMon(ymd(y, 7, 4)), nthDow(y, 9, 1, 1)); if (y >= 1971) H.push(nthDow(y, 10, 1, 2));
      const v = ymd(y, 11, 11); if (dow(v) !== 6) H.push(dow(v) === 0 ? v + 1 : v);
      H.push(nthDow(y, 11, 4, 4), satFriSunMon(ymd(y, 12, 25)));
      if (y === 2023) H.push(ymd(2023, 4, 7)); if (y === 2021) H.push(ymd(2021, 4, 2)); return H; } },
  GBLO: { name: 'United Kingdom (London) — SONIA', rules: 'New Year, Good Friday, Easter Monday, Early May, Spring and Summer bank holidays, Christmas, Boxing Day, with weekend substitution and one-off days',
    f(y) { const j1 = ymd(y, 1, 1), H = [dow(j1) === 6 ? j1 + 2 : dow(j1) === 0 ? j1 + 1 : j1], ea = easter(y);
      H.push(ea - 2, ea + 1, (y === 1995 || y === 2020) ? ymd(y, 5, 8) : nthDow(y, 5, 1, 1));
      if (y === 2002) H.push(ymd(y, 6, 3), ymd(y, 6, 4)); else if (y === 2012) H.push(ymd(y, 6, 4), ymd(y, 6, 5)); else if (y === 2022) H.push(ymd(y, 6, 2), ymd(y, 6, 3)); else H.push(nthDow(y, 5, 1, -1));
      H.push(nthDow(y, 8, 1, -1), ymd(y, 12, 25), ymd(y, 12, 26));
      [27, 28].forEach(d => { const x = ymd(y, 12, d); if (dow(x) === 1 || dow(x) === 2) H.push(x); });
      [[1999, 12, 31], [2011, 4, 29], [2022, 9, 19], [2023, 5, 8]].forEach(([a, b, c]) => { if (a === y) H.push(ymd(a, b, c)); }); return H; } },
  TARGET: { name: 'TARGET2 (euro) — €STR, EURIBOR', rules: '1 Jan, Good Friday, Easter Monday, 1 May, 25 and 26 Dec',
    f(y) { const H = [ymd(y, 1, 1), ymd(y, 12, 25)], ea = easter(y); if (y >= 2000) H.push(ea - 2, ea + 1, ymd(y, 5, 1), ymd(y, 12, 26)); if (y === 1998 || y === 1999 || y === 2001) H.push(ymd(y, 12, 31)); return H; } },
  INMU: { name: 'Mumbai — MIBOR (partial: fixed-date holidays; add festival dates from the RBI list)', rules: 'Republic Day, Ambedkar Jayanti, Good Friday, Maharashtra Day, Independence Day, Gandhi Jayanti, Christmas',
    f(y) { return [ymd(y, 1, 26), ymd(y, 4, 14), easter(y) - 2, ymd(y, 5, 1), ymd(y, 8, 15), ymd(y, 10, 2), ymd(y, 12, 25)]; } }
};
const XH = {}, HC = {};
function hset(cal, y) { const k = cal + ':' + y; let s = HC[k]; if (!s) { s = new Set(CALS[cal] ? CALS[cal].f(y) : []); (XH[cal] || []).forEach(d => { if (toYMD(d).y === y) s.add(d); }); HC[k] = s; } return s; }
function setExtraHolidays(cal, list) { XH[cal] = (list || []).map(x => typeof x === 'number' ? x : parseDate(x)).filter(isFinite); Object.keys(HC).forEach(k => { if (k.startsWith(cal + ':')) delete HC[k]; }); }
const isBD = (cal, s) => { const w = dow(s); return w !== 0 && w !== 6 && !hset(cal, toYMD(s).y).has(s); };
function adj(s, bdc, cal) { if (!bdc || bdc === 'NONE') return s; let t = s;
  if (bdc === 'P') { while (!isBD(cal, t)) t--; return t; }
  while (!isBD(cal, t)) t++;
  if (bdc === 'MF' && toYMD(t).m !== toYMD(s).m) { t = s; while (!isBD(cal, t)) t--; }
  return t; }
function addBD(s, n, cal) { let t = s; if (!n) return adj(t, 'F', cal); const st = n > 0 ? 1 : -1; let k = 0; while (k < Math.abs(n)) { t += st; if (isBD(cal, t)) k++; } return t; }
function holidaysBetween(cal, a, b) { const out = []; for (let y = toYMD(a).y; y <= toYMD(b).y; y++) hset(cal, y).forEach(d => { if (d >= a && d <= b && dow(d) !== 0 && dow(d) !== 6) out.push(d); }); return out.sort((x, y) => x - y); }

/* ---------------- tenors, IMM dates, schedules ---------------- */
function tenor(t) { const s = String(t).trim().toUpperCase(); if (s === 'ON' || s === 'O/N') return { n: 1, u: 'ON' }; const m = /^(\d+)\s*([DWMY])$/.exec(s); return m ? { n: +m[1], u: m[2] } : null; }
const tenorYears = T => T.u === 'Y' ? T.n : T.u === 'M' ? T.n / 12 : T.u === 'W' ? T.n * 7 / 365 : T.n / 365;
const tenorMonths = T => T.u === 'Y' ? 12 * T.n : T.u === 'M' ? T.n : T.u === 'W' ? T.n * 7 / 30.4375 : T.n / 30.4375;
function addTU(s, T) { if (T.u === 'D' || T.u === 'ON') return s + T.n; if (T.u === 'W') return s + 7 * T.n; return E.addMonths(s, T.u === 'Y' ? 12 * T.n : T.n, false); }
const imm = (y, m) => nthDow(y, m, 3, 3);
const MCODE = { F: 1, G: 2, H: 3, J: 4, K: 5, M: 6, N: 7, Q: 8, U: 9, V: 10, X: 11, Z: 12 };
const MNAME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function parseContract(code, val) { // 'Z6', 'H27', 'Mar27', 'Mar-2027'
  const s = String(code).trim(); let m = /^([FGHJKMNQUVXZ])(\d{1,2})$/i.exec(s), mon, yr;
  if (m) { mon = MCODE[m[1].toUpperCase()]; const d = +m[2], y0 = toYMD(val).y; yr = m[2].length === 2 ? 2000 + d : (() => { let y = y0 - (y0 % 10) + d; if (y < y0 - 1) y += 10; return y; })(); }
  else { m = /^([A-Za-z]{3})[-\s]?(\d{2,4})$/.exec(s); if (!m) return null; mon = MNAME.findIndex(x => x.toLowerCase() === m[1].toLowerCase()) + 1; if (!mon) return null; yr = +m[2] < 100 ? 2000 + +m[2] : +m[2]; }
  return { y: yr, m: mon, label: MNAME[mon - 1] + ' ' + yr };
}
function sched(start, uEnd, months, bdc, cal, payLag = 0, payCal) { // backward generation from the unadjusted end date, short front stub (QuantLib DateGeneration::Backward)
  const u = [uEnd]; for (let k = 1; ; k++) { const d = E.addMonths(uEnd, -months * k, false); if (d <= start) break; u.unshift(d); } u.unshift(start);
  const P = [];
  for (let i = 0; i < u.length - 1; i++) { const s = i === 0 ? start : adj(u[i], bdc, cal), e = adj(u[i + 1], bdc, cal), pe = bdc === 'NONE' ? adj(e, 'MF', cal) : e; // ISDA "No Adjustment": period ends unadjusted, payments still on business days
    P.push({ s, e, us: u[i], ue: u[i + 1], pay: payLag ? addBD(e, payLag, payCal || cal) : pe }); } // Delayed Payment: N business days after the Period End Date
  return P;
}
function legPeriods(start, uEnd, months, bulletMonths, bdc, cal, payLag) { // single period up to bulletMonths, else regular
  const mo = (uEnd - start) / 30.4375;
  if (mo <= bulletMonths + 0.5) { const e = adj(uEnd, bdc, cal), pe = bdc === 'NONE' ? adj(e, 'MF', cal) : e; return [{ s: start, e, us: start, ue: uEnd, pay: payLag ? addBD(e, payLag, cal) : pe }]; }
  return sched(start, uEnd, months, bdc, cal, payLag);
}
/* Day Count Fractions of the 2021 ISDA Definitions §4.6.1 (RBA Bond Basis omitted). ctx: {cal} for Calculation/252, {term} for 30E/360 (ISDA), {months, anchor} for Act/Act (ICMA) */
const DCFS = [['ACT/360', 'Actual/360'], ['ACT/365F', 'Actual/365 (Fixed)'], ['ACT/ACT ISDA', 'Actual/Actual (ISDA)'], ['ACT/ACT ICMA', 'Actual/Actual (ICMA)'], ['30/360', '30/360 (Bond Basis)'],
  ['30E/360', '30E/360 (Eurobond Basis)'], ['30E/360 ISDA', '30E/360 (ISDA)'], ['ACT/365L', 'Act/365L'], ['BUS/252', 'Calculation/252'], ['1/1', '1/1']];
function dcf(dc, d1, d2, ctx = {}) {
  if (dc === 'BUS/252') { if (d2 < d1) return -dcf(dc, d2, d1, ctx); let n = 0; for (let t = d1; t < d2; t++) if (isBD(ctx.cal || 'TARGET', t)) n++; return n / 252; }
  if (dc === 'ACT/ACT ICMA' && ctx.months) return E.icmaYF(d1, d2, ctx.months, ctx.anchor || d2);
  return yf(dc, d1, d2, dc === '30E/360 ISDA' ? { term: ctx.term } : undefined); }
/* ISDA §4.8.1: percentages to the nearest one hundred-thousandth of a percentage point (decimal 1e-7), halves away from zero; §4.8.2: amounts to two decimals */
const roundRate = r => Math.sign(r) * Math.round(Math.abs(r) * 1e7 + 1e-9) / 1e7, roundAmt = x => Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-9) / 100;

/* ---------------- curves: flat forward, linear zero, monotone convex (Hagan–West) ---------------- */
class Curve {
  constructor(val, ts, dfs, interp = 'loglinear', meta = {}) { this.val = val; this.T = [0, ...ts]; this.L = [0, ...dfs.map(Math.log)]; this.interp = interp; this.meta = meta; if (interp === 'mc') this._mc(); }
  _mc() { const T = this.T, L = this.L, n = T.length - 1, fd = [NaN], f = new Array(n + 1);
    for (let i = 1; i <= n; i++) fd.push((L[i - 1] - L[i]) / (T[i] - T[i - 1]));
    if (n === 1) { f[0] = f[1] = fd[1]; }
    else { for (let i = 1; i < n; i++) f[i] = ((T[i] - T[i - 1]) * fd[i + 1] + (T[i + 1] - T[i]) * fd[i]) / (T[i + 1] - T[i - 1]);
      f[0] = fd[1] - 0.5 * (f[1] - fd[1]); f[n] = fd[n] - 0.5 * (f[n - 1] - fd[n]);
      if (fd.slice(1).every(x => x > 0)) { const cl = (x, hi) => Math.min(Math.max(x, 0), hi); f[0] = cl(f[0], 2 * fd[1]); for (let i = 1; i < n; i++) f[i] = cl(f[i], 2 * Math.min(fd[i], fd[i + 1])); f[n] = cl(f[n], 2 * fd[n]); } }
    this.fd = fd; this.fn = f; }
  _seg(t) { const T = this.T; let lo = 1, hi = T.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] < t) lo = m + 1; else hi = m; } return lo; }
  logdf(t) {
    if (!(t > 0)) return 0; const T = this.T, L = this.L, n = T.length - 1; if (n === 0) return 0;
    if (t >= T[n]) { if (this.interp === 'linearzero') return L[n] / T[n] * t; const f = this.interp === 'mc' ? this.fn[n] : (L[n - 1] - L[n]) / (T[n] - T[n - 1]); return L[n] - f * (t - T[n]); }
    const i = this._seg(t), h = T[i] - T[i - 1], x = (t - T[i - 1]) / h;
    if (this.interp === 'linearzero') { if (i === 1) return L[1] / T[1] * t; const z0 = L[i - 1] / T[i - 1], z1 = L[i] / T[i]; return ((1 - x) * z0 + x * z1) * t; }
    if (this.interp === 'mc') return L[i - 1] - h * (this.fd[i] * x + mcG(this.fn[i - 1] - this.fd[i], this.fn[i] - this.fd[i], x));
    return L[i - 1] + x * (L[i] - L[i - 1]);
  }
  df(t) { return t > 0 ? Math.exp(this.logdf(t)) : 1; }
  dfD(d) { return this.df((d - this.val) / 365); }
  zero(t) { return t > 1e-9 ? -this.logdf(t) / t : this.fwd(0); }
  fwd(t) { if (this.interp === 'mc') { const T = this.T, n = T.length - 1; if (t >= T[n]) return this.fn[n]; if (t <= 0) return this.fn[0]; const i = this._seg(t), x = (t - T[i - 1]) / (T[i] - T[i - 1]); return this.fd[i] + mcg(this.fn[i - 1] - this.fd[i], this.fn[i] - this.fd[i], x); }
    const h = 1e-4, a = Math.max(t - h, 0), b = Math.max(t, 0) + h; return (this.logdf(a) - this.logdf(b)) / (b - a); }
  fwdS(d1, d2, dc) { return (this.dfD(d1) / this.dfD(d2) - 1) / yf(dc, d1, d2); }
}
function mcCase(g0, g1) { if (g0 === 0 && g1 === 0) return 1;
  if ((g0 < 0 && -0.5 * g0 <= g1 && g1 <= -2 * g0) || (g0 > 0 && -0.5 * g0 >= g1 && g1 >= -2 * g0)) return 2;
  if ((g0 < 0 && g1 > -2 * g0) || (g0 > 0 && g1 < -2 * g0)) return 3;
  if ((g0 > 0 && 0 > g1 && g1 > -0.5 * g0) || (g0 < 0 && 0 < g1 && g1 < -0.5 * g0)) return 4;
  return 5; }
function mcg(g0, g1, x) { switch (mcCase(g0, g1)) {
  case 1: return 0;
  case 2: return g0 * (1 - 4 * x + 3 * x * x) + g1 * (-2 * x + 3 * x * x);
  case 3: { const eta = (g1 + 2 * g0) / (g1 - g0); return x <= eta ? g0 : g0 + (g1 - g0) * ((x - eta) / (1 - eta)) ** 2; }
  case 4: { const eta = 3 * g1 / (g1 - g0); return x < eta ? g1 + (g0 - g1) * ((eta - x) / eta) ** 2 : g1; }
  default: { const eta = g1 / (g1 + g0), A = -g0 * g1 / (g0 + g1); return x <= eta ? A + (g0 - A) * ((eta - x) / eta) ** 2 : A + (g1 - A) * ((x - eta) / (1 - eta)) ** 2; } } }
function mcG(g0, g1, x) { switch (mcCase(g0, g1)) {
  case 1: return 0;
  case 2: return g0 * (x - 2 * x * x + x ** 3) + g1 * (-x * x + x ** 3);
  case 3: { const eta = (g1 + 2 * g0) / (g1 - g0); return x <= eta ? g0 * x : g0 * x + (g1 - g0) * (x - eta) ** 3 / (3 * (1 - eta) ** 2); }
  case 4: { const eta = 3 * g1 / (g1 - g0); return x < eta ? g1 * x + (g0 - g1) * (eta ** 3 - (eta - x) ** 3) / (3 * eta * eta) : g1 * x + (g0 - g1) * eta / 3; }
  default: { const eta = g1 / (g1 + g0), A = -g0 * g1 / (g0 + g1);
    if (x <= eta) return A * x + (g0 - A) * (eta ** 3 - (eta - x) ** 3) / (3 * eta * eta);
    return A * x + (g0 - A) * eta / 3 + (g1 - A) * (x - eta) ** 3 / (3 * (1 - eta) ** 2); } } }
/* a curve seen through a spread or a multiplicative adjustment, same interface */
function spreadCurve(c, z) { return { val: c.val, base: c, df: t => c.df(t) * Math.exp(-z * Math.max(t, 0)), dfD(d) { return this.df((d - c.val) / 365); }, zero: t => c.zero(t) + z, fwd: t => c.fwd(t) + z, fwdS(d1, d2, dc) { return (this.dfD(d1) / this.dfD(d2) - 1) / yf(dc, d1, d2); } }; }

/* ---------------- instruments ---------------- */
const termIdx = (mk, id) => (mk.terms || {})[id];
/* FRA quotes may be written 'AxB' (start and end in months from spot, e.g. 3x6) */
const fraTenor = s => { const m = /^(\d+)\s*[xX×]\s*(\d+)$/.exec(String(s || '').trim()); return m && +m[2] > +m[1] ? { a: +m[1], b: +m[2] } : null; };
function mkInst(mk, val, cdef, q) {
  const cal = mk.cal, r = q.rate / 100, T = tenor(q.tenor || '1D'), o = mk.ois, ti = cdef.index ? termIdx(mk, cdef.index) : null, FT = q.type === 'fra' ? fraTenor(q.tenor) : null;
  const base = { q, type: q.type, label: q.label || q.tenor || q.contract, shiftable: true };
  if (!T && !FT && q.type !== 'fut') return null;
  switch (q.type) {
    case 'depo': {
      const dc = ti ? ti.dc : o.dc; let s, e;
      if (T.u === 'ON') { s = val; e = addBD(val, 1, cal); } else { s = addBD(val, ti ? ti.spotLag : o.spotLag, cal); e = adj(addTU(s, T), 'MF', cal); }
      const a = yf(dc, s, e);
      return { ...base, s, e, pillar: e, desc: `${ti ? ti.name : o.index} ${T.u === 'ON' ? 'overnight' : q.tenor} deposit/fixing, ${dc}`, pv: c => c.dfD(s) / c.dfD(e) - (1 + r * a) };
    }
    case 'ois': {
      const s = addBD(val, o.spotLag, cal), uE = addTU(s, T), per = legPeriods(s, uE, o.fixedMonths, o.bulletMonths, o.bdc, cal, o.payLag), acc = per.map(p => yf(o.fixedDC, p.s, p.e));
      const last = per[per.length - 1];
      return { ...base, s, e: last.e, per, pillar: Math.max(last.e, last.pay), desc: `${o.index} OIS ${q.tenor}, fixed ${o.fixedDC} ${per.length > 1 ? freqName(o.fixedMonths) : 'single payment'}`,
        pv: c => per.reduce((acc0, p, i) => acc0 + (c.dfD(p.s) / c.dfD(p.e) - 1 - r * acc[i]) * c.dfD(p.pay), 0) };
    }
    case 'fut': {
      const fs = mk.fut || {}, k = parseContract(q.contract, val); if (!k) return null;
      const s = adj(imm(k.y, k.m), 'F', cal), em = k.m + (fs.months || 3), e = adj(imm(k.y + Math.floor((em - 1) / 12), ((em - 1) % 12) + 1), 'F', cal);
      if (s <= val) return null; // reference period already started: needs fixings
      const a = yf(fs.dc || o.dc, s, e), t1 = (s - val) / 365, t2 = (e - val) / 365, ca = isFinite(q.caBp) ? q.caBp / 1e4 : hwConvexity(t1, t2, fs.caA ?? 0.03, (fs.caSigmaBp ?? 100) / 1e4);
      const rf = (100 - q.price) / 100;
      return { ...base, rate: rf * 100, label: q.contract, s, e, pillar: e, ca, desc: `${fs.name || '3M futures'} ${k.label}, price ${q.price}, convexity ${(ca * 1e4).toFixed(2)} bp`,
        pv: c => (c.dfD(s) / c.dfD(e) - 1) / a - (rf - ca) };
    }
    case 'fra': {
      const ix = ti, s0 = addBD(val, ix.spotLag, cal), s = adj(FT ? E.addMonths(s0, FT.a, false) : addTU(s0, T), 'MF', cal), e = adj(E.addMonths(s, FT ? FT.b - FT.a : ix.months, false), 'MF', cal), a = yf(ix.dc, s, e); // end = start + period, as the reference deposit runs
      return { ...base, s, e, pillar: e, desc: `${ix.name} FRA ${FT ? FT.a + '×' + FT.b : 'starting ' + q.tenor}`, pv: c => (c.dfD(s) / c.dfD(e) - 1) / a - r };
    }
    case 'irs': case 'basis': {
      const ix = ti, s = addBD(val, ix.spotLag, cal), uE = addTU(s, T);
      const flt = sched(s, uE, ix.months, 'MF', cal, 0).map(p => ({ ...p, a: yf(ix.dc, p.s, p.e) }));
      if (q.type === 'irs') {
        const fix = sched(s, uE, ix.irsFixedMonths, 'MF', cal, 0).map(p => ({ ...p, a: yf(ix.irsFixedDC, p.s, p.e) })), last = flt[flt.length - 1];
        return { ...base, s, e: last.e, pillar: Math.max(last.e, fix[fix.length - 1].e), deps: [cdef.disc], desc: `${ix.name} swap ${q.tenor}: ${freqName(ix.irsFixedMonths)} ${ix.irsFixedDC} fixed vs ${ix.months}M, discounted on ${cdef.disc}`,
          pv: (c, get) => { const d = get(cdef.disc); return flt.reduce((x, p) => x + (c.dfD(p.s) / c.dfD(p.e) - 1) * d.dfD(p.e), 0) - r * fix.reduce((x, p) => x + p.a * d.dfD(p.e), 0); } };
      }
      const vs = termIdx(mk, q.vs), fl2 = sched(s, uE, vs.months, 'MF', cal, 0).map(p => ({ ...p, a: yf(vs.dc, p.s, p.e) })), sp = (q.rate) / 1e4; // basis quoted in bp on this curve's leg
      return { ...base, s, e: flt[flt.length - 1].e, pillar: flt[flt.length - 1].e, deps: [cdef.disc, q.vsCurve], desc: `${ix.name} vs ${vs.name} basis ${q.tenor}, spread on ${ix.name} leg`,
        pv: (c, get) => { const d = get(cdef.disc), o2 = get(q.vsCurve); return flt.reduce((x, p) => x + p.a * ((c.dfD(p.s) / c.dfD(p.e) - 1) / p.a + sp) * d.dfD(p.e), 0) - fl2.reduce((x, p) => x + p.a * ((o2.dfD(p.s) / o2.dfD(p.e) - 1) / p.a) * d.dfD(p.e), 0); } };
    }
    case 'bill': {
      const b = mk.bond, s = addBD(val, b.settleLag, cal), e = adj(addTU(s, T), 'F', cal), a = yf(b.billDC || 'ACT/365F', s, e);
      return { ...base, s, e, pillar: e, desc: `${b.name} bill ${q.tenor}, bond-equivalent yield`, pv: c => c.dfD(s) / c.dfD(e) - (1 + r * a) };
    }
    case 'bond': {
      const b = mk.bond, s = addBD(val, b.settleLag, cal), uE = addTU(s, T), per = sched(s, uE, b.months, 'NONE', cal, 0).map(p => ({ ...p, pay: adj(p.e, 'F', cal) }));
      const cp = r * b.months / 12, last = per[per.length - 1];
      return { ...base, s, e: last.pay, pillar: last.pay, desc: `${b.name} ${q.tenor} par yield, ${freqName(b.months)} coupons`,
        pv: c => (per.reduce((x, p) => x + cp * c.dfD(p.pay), 0) + c.dfD(last.pay)) / c.dfD(s) - 1 };
    }
  }
  return null;
}
function hwConvexity(t1, t2, a, s) { // futures − forward, Hull–White (Hull 2018 eq. 6.4 generalised)
  if (a < 1e-6) return 0.5 * s * s * t1 * t2;
  const B = (x, y) => (1 - Math.exp(-a * (y - x))) / a;
  return B(t1, t2) / (t2 - t1) * (B(t1, t2) * (1 - Math.exp(-2 * a * t1)) + 2 * a * B(0, t1) ** 2) * s * s / (4 * a); }
const freqName = m => ({ 1: 'monthly', 3: 'quarterly', 6: 'semi-annual', 12: 'annual' })[m] || `${m}-monthly`;

/* ---------------- bootstrap ---------------- */
function bootstrap(val, insts, interp, get, warm) {
  insts = insts.filter(Boolean).sort((a, b) => a.pillar - b.pillar);
  const used = []; for (const i of insts) { if (used.length && i.pillar <= used[used.length - 1].pillar) continue; used.push(i); }
  const ts = used.map(i => (i.pillar - val) / 365), mk = (t, d) => new Curve(val, t, d, interp);
  let dfs = [];
  const ok = warm && used.every(i => warm.has(i.pillar));
  if (ok) dfs = used.map(i => warm.get(i.pillar));
  if (!ok || interp !== 'mc') { dfs = [];
    for (let k = 0; k < used.length; k++) {
      const f = x => used[k].pv(mk(ts.slice(0, k + 1), [...dfs, x]), get);
      let x;
      if (ok) { x = newton(f, warm.get(used[k].pillar)); }
      if (!isFinite(x)) x = brent(f, 1e-5, 3, 1e-15);
      if (!isFinite(x)) throw new Error(`could not bootstrap ${used[k].label} (${used[k].desc})`);
      dfs.push(x);
    } }
  let passes = 0;
  if (interp === 'mc' && used.length > 1) for (passes = 1; passes <= 60; passes++) { let md = 0;
    for (let i = 0; i < used.length; i++) { const f = x => { const d2 = dfs.slice(); d2[i] = x; return used[i].pv(mk(ts, d2), get); };
      let x = newton(f, dfs[i]); if (!isFinite(x) || x <= 0) x = brent(f, dfs[i] * 0.8, Math.min(dfs[i] * 1.25, 3), 1e-16);
      if (isFinite(x)) { md = Math.max(md, Math.abs(x - dfs[i])); dfs[i] = x; } }
    if (md < 5e-16) break; }
  const curve = mk(ts, dfs);
  used.forEach((i, k) => { i.t = ts[k]; i.err = i.pv(curve, get); i.df = curve.dfD(i.pillar); i.zero = curve.zero(i.t); });
  return { curve, insts: used, passes };
}
function newton(f, x0) { let x = x0; for (let it = 0; it < 8; it++) { const f0 = f(x); if (Math.abs(f0) < 1e-17) return x; const h = x * 1e-7, f1 = f(x + h), d = (f1 - f0) / h; if (!(Math.abs(d) > 0)) return NaN; const nx = x - f0 / d; if (!isFinite(nx) || nx <= 0) return NaN; if (Math.abs(nx - x) < 1e-16) return nx; x = nx; } return x; }

/* ---------------- market build: OIS first, then projection curves, then government curves ---------------- */
function shiftQuote(q, bp) { if (!bp) return q; if (q.type === 'fut') return { ...q, price: q.price - bp / 100 }; if (q.type === 'basis') return { ...q, rate: q.rate + bp }; return { ...q, rate: q.rate + bp / 100 }; }
function quoteYears(mk, val, q) { if (q.type === 'fra' && fraTenor(q.tenor)) return fraTenor(q.tenor).b / 12; if (q.type === 'fut') { const k = parseContract(q.contract, val); return k ? (imm(k.y, k.m) - val) / 365 + 0.25 : 1; } const T = tenor(q.tenor); return T ? (T.u === 'ON' ? 1 / 365 : tenorYears(T)) : 1; }
function order(curves) { const done = new Set(), out = [], left = curves.slice(); let guard = 0;
  while (left.length && guard++ < 50) for (let i = 0; i < left.length; i++) { const c = left[i], deps = depsOf(c); if (deps.every(d => done.has(d))) { out.push(c); done.add(c.id); left.splice(i, 1); i--; } }
  return out.concat(left); }
const depsOf = c => [...new Set([c.disc, ...(c.quotes || []).filter(q => q.type === 'basis').map(q => q.vsCurve)].filter(Boolean))];
/* opt.shift(curveId, quoteIndex, q, years) -> bp; opt.interp overrides */
function build(mk, val, opt = {}) {
  const out = { val, mk, curves: {}, ccy: mk.ccy };
  const get = id => { const c = out.curves[id]; if (!c) throw new Error('curve ' + id + ' not built'); return c.curve; };
  for (const def of order(mk.curves)) {
    const insts = (def.quotes || []).map((q, i) => { if (q.off) return null; const bp = opt.shift ? opt.shift(def.id, i, q, quoteYears(mk, val, q)) : 0; const ins = mkInst(mk, val, def, shiftQuote(q, bp)); if (ins) ins.qi = i; return ins; });
    const wb = opt.warm && opt.warm.curves[def.id], warm = wb ? new Map(wb.insts.map(i => [i.pillar, i.df])) : null;
    const r = bootstrap(val, insts, opt.interp || def.interp || 'loglinear', get, warm);
    out.curves[def.id] = { def, ...r };
  }
  const ois = mk.curves.find(c => c.role === 'ois'); out.discId = ois ? ois.id : mk.curves[0].id; out.disc = get(out.discId);
  out.get = get;
  out.proj = id => (!id || id === 'OIS' || id === out.discId) ? out.disc : get((termIdx(mk, id) || {}).curve || id);
  return out;
}

Object.assign(RD, { CALS, easter, nthDow, dow, hset, setExtraHolidays, isBD, adj, addBD, holidaysBetween, tenor, tenorYears, tenorMonths, addTU, imm, parseContract, sched, legPeriods, DCFS, dcf, roundRate, roundAmt, fraTenor,
  Curve, spreadCurve, mkInst, hwConvexity, bootstrap, build, shiftQuote, quoteYears, freqName, termIdx, MNAME });
if (typeof module !== 'undefined') module.exports = RD;
})(typeof window !== 'undefined' ? window : globalThis);

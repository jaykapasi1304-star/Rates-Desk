/* Rates Desk engine, part 5: buy-side analytics — carry and roll-down, policy path, curve relative value, history (PCA, z-scores, half-lives, realised vol), trade ideas */
(function (root) {
'use strict';
const E = root.RL, RD = root.RD;
const { yf, linsolve, parseDate, iso } = E;

/* ---------- central bank meetings: [decision date, date the new rate takes effect] ---------- */
RD.MEETINGS = {
  USD: { cb: 'FOMC', src: 'Federal Reserve schedule incl. the revised 2027 calendar of 12 Nov 2026 (no decision at the 26–27 Oct 2027 strategy meeting); rate changes take effect the next day',
    list: [['2026-12-09', '2026-12-10'], ['2027-01-27', '2027-01-28'], ['2027-03-17', '2027-03-18'], ['2027-04-28', '2027-04-29'], ['2027-06-09', '2027-06-10'], ['2027-07-28', '2027-07-29'], ['2027-09-15', '2027-09-16'], ['2027-11-17', '2027-11-18'], ['2028-01-26', '2028-01-27']] },
  EUR: { cb: 'ECB', src: 'ECB indicative calendar of 30 Jun 2026; changes apply from the start of the next reserve maintenance period',
    list: [['2026-12-17', '2026-12-23'], ['2027-02-04', '2027-02-10'], ['2027-03-18', '2027-03-24'], ['2027-04-29', '2027-05-06'], ['2027-06-10', '2027-06-16'], ['2027-07-22', '2027-07-28'], ['2027-09-09', '2027-09-15'], ['2027-10-28', '2027-11-03'], ['2027-12-16', '2027-12-22']] },
  GBP: { cb: 'BoE MPC', src: 'Bank of England MPC dates for 2026 and 2027; Bank Rate changes apply on announcement day',
    list: [['2026-12-17', '2026-12-17'], ['2027-02-04', '2027-02-04'], ['2027-03-18', '2027-03-18'], ['2027-04-29', '2027-04-29'], ['2027-06-17', '2027-06-17'], ['2027-07-29', '2027-07-29'], ['2027-09-16', '2027-09-16'], ['2027-11-04', '2027-11-04'], ['2027-12-16', '2027-12-16']] },
  INR: { cb: 'RBI MPC', anchor: 5.50, anchorNote: 'no MIBOR overnight quote in the data, so today\'s level is anchored to the 5.50% repo rate (set 7 Oct 2026)', src: 'RBI MPC schedule for 2026-27 (press release of 23 Mar 2026). 2027-28 dates are not yet published, so quarterly placeholders follow February 2027',
    list: [['2026-12-04', '2026-12-04'], ['2027-02-05', '2027-02-05']] }
};

/* ---------- small linear algebra ---------- */
function jacobiEig(A0) { const n = A0.length, A = A0.map(r => r.slice()), V = A0.map((r, i) => r.map((_, j) => i === j ? 1 : 0));
  for (let sweep = 0; sweep < 100; sweep++) { let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q]; if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; } } }
  const idx = [...Array(n).keys()].sort((i, j) => A[j][j] - A[i][i]);
  return { values: idx.map(i => A[i][i]), vectors: idx.map(i => V.map(r => r[i])) }; }
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(a.length - 1, 1)); };

/* ---------- swaps priced off any curve (for views and roll-down) ---------- */
function pseudoMkt(mkt, curve) { return { ...mkt, disc: curve, proj: () => curve, curves: mkt.curves }; }
function parOn(mkt, mk, startDate, endDate, index = 'OIS') { const def = RD.swapDef(mk, startDate, endDate, index); return RD.swapValue(mkt, def, 0); }
const spotOf = (mk, val, index) => RD.addBD(val, index && index !== 'OIS' ? RD.termIdx(mk, index).spotLag : mk.ois.spotLag, mk.cal);

/* ---------- carry and roll-down (unchanged-curve scenario), per unit of DV01 ---------- */
function carryRoll(mkt, mk, o = {}) {
  const val = mkt.val, cal = mk.cal, index = o.index || 'OIS', h = o.h || 3, fs = o.fwd || 0, sp = spotOf(mk, val, index), proj = mkt.proj(index);
  const dc = index === 'OIS' ? mk.ois.dc : RD.termIdx(mk, index).dc;
  const st = m => RD.adj(E.addMonths(sp, m, false), 'MF', cal);
  const sw = (m0, T) => parOn(mkt, mk, st(m0), E.addMonths(st(m0), T, false), index);
  const hEnd = st(h), rh = (proj.dfD(sp) / proj.dfD(hEnd) - 1) / yf(dc, sp, hEnd), th = yf(dc, sp, hEnd);
  const tenors = o.tenors || [12, 24, 36, 60, 84, 120, 180, 240, 360];
  const rows = tenors.map(T => { const a = sw(fs, T); let carry = 0, roll;
    if (fs === 0) { carry = (a.par - rh) * th / a.A * 1e4; const b = T - h >= 1 ? sw(0, T - h) : null; roll = b ? (a.par - b.par) * b.A / a.A * 1e4 : 0; }
    else { const b = sw(Math.max(fs - h, 0), T); roll = (a.par - b.par) * b.A / a.A * 1e4; if (h > fs) carry = 0; }
    return { T, label: T % 12 ? T + 'M' : T / 12 + 'Y', par: a.par, A: a.A, carry, roll, total: carry + roll, annual: (carry + roll) * 12 / h }; });
  const by = Object.fromEntries(rows.map(r => [r.label, r]));
  const pairs = (o.curves || [['2Y', '10Y'], ['2Y', '5Y'], ['5Y', '30Y'], ['10Y', '30Y']]).filter(([a, b]) => by[a] && by[b]).map(([a, b]) => ({ name: `${a.replace('Y', '')}s${b.replace('Y', '')}s steepener`, legs: `receive ${a}, pay ${b} (DV01-matched)`, level: (by[b].par - by[a].par) * 1e4, total: by[a].total - by[b].total }));
  const flies = (o.flies || [['2Y', '5Y', '10Y'], ['5Y', '10Y', '30Y'], ['1Y', '2Y', '3Y']]).filter(k => k.every(x => by[x])).map(([a, b, c]) => ({ name: `${a.replace('Y', '')}s${b.replace('Y', '')}s${c.replace('Y', '')}s receive belly`, legs: `receive ${b}, pay ${a} and ${c} (50:50 DV01)`, level: (2 * by[b].par - by[a].par - by[c].par) * 1e4, total: by[b].total - 0.5 * by[a].total - 0.5 * by[c].total }));
  return { rows, pairs, flies, rh, h, fs, index }; }

/* ---------- policy path: overnight rate piecewise flat between effective dates, fitted to the short end ---------- */
function policyFit(mkt, mk, o = {}) {
  const val = mkt.val, H = o.horizon || 2, mt = RD.MEETINGS[mk.ccy] || { list: [] };
  const nodes = mt.list.map(([d, e]) => ({ dec: parseDate(d), eff: parseDate(e) })).filter(x => x.eff > val && (x.eff - val) / 365 <= H + 0.02);
  let last = nodes.length ? nodes[nodes.length - 1].eff : val; while ((last - val) / 365 < H - 0.2) { last = E.addMonths(last, 3, false); nodes.push({ dec: last, eff: last, synthetic: true }); }
  const T = nodes.map(n => (n.eff - val) / 365), basis = /360/.test(mk.ois.dc) ? 360 : 365;
  const curveOf = r => ({ val, df(t) { if (!(t > 0)) return 1; let I = 0, prev = 0; for (let k = 0; k <= T.length; k++) { const end = k < T.length ? T[k] : Infinity, seg = Math.min(t, end) - prev; if (seg > 0) I += r[k] * seg; if (t <= end) break; prev = end; } return Math.exp(-I); }, dfD(d) { return this.df((d - val) / 365); }, fwd(t) { let k = 0; while (k < T.length && t >= T[k]) k++; return r[k]; } });
  const oc = mk.curves.find(c => c.role === 'ois'), insts = [];
  oc.quotes.forEach(q => { if (q.off) return; const ins = RD.mkInst(mk, val, oc, q); if (!ins || (ins.pillar - val) / 365 > H + 0.15) return;
    let scale = 1; if (q.type === 'ois') scale = ins.per.reduce((s, p) => s + yf(mk.ois.fixedDC, p.s, p.e) * mkt.disc.dfD(p.pay), 0); else if (q.type === 'depo') scale = yf(mk.ois.dc, ins.s, ins.e);
    insts.push({ ins, scale, q }); });
  const r0 = mkt.disc.fwd(0); let r = new Array(T.length + 1).fill(r0);
  const lam = Math.sqrt(o.smooth ?? 1e-3);
  const hasON = insts.some(x => x.q.type === 'depo'), anc = !hasON && isFinite(o.anchor ?? mt.anchor) ? 365 * Math.log(1 + (o.anchor ?? mt.anchor) / 100 / basis) : null;
  if (anc !== null) r = r.map(() => anc);
  const resid = rr => { const c = curveOf(rr), e = insts.map(x => x.ins.pv(c) / x.scale * 1e4); for (let k = 1; k < rr.length; k++) e.push(lam * (rr[k] - rr[k - 1]) * 1e4); if (anc !== null) e.push(3 * (rr[0] - anc) * 1e4); return e; };
  for (let it = 0; it < 30; it++) { const e0 = resid(r), n = r.length, J = e0.map(() => new Array(n).fill(0));
    for (let j = 0; j < n; j++) { const rj = r.slice(); rj[j] += 1e-6; const e1 = resid(rj); e1.forEach((v, i) => { J[i][j] = (v - e0[i]) / 1e-6; }); }
    const A = [...Array(n)].map((_, a) => [...Array(n)].map((_, b) => J.reduce((s, row) => s + row[a] * row[b], 0) + (a === b ? 1e-9 : 0))), g = [...Array(n)].map((_, a) => -J.reduce((s, row, i) => s + row[a] * e0[i], 0));
    const d = linsolve(A, g); if (!d) break; r = r.map((x, j) => x + d[j]); if (Math.max(...d.map(Math.abs)) < 1e-12) break; }
  const simple = f => (Math.exp(f / 365) - 1) * basis, c = curveOf(r), fit = insts.map(x => ({ label: x.q.tenor || x.q.contract, residBp: x.ins.pv(c) / x.scale * 1e4 }));
  const path = [{ label: 'Now', date: val, rate: simple(r[0]) }, ...nodes.map((n, k) => ({ label: n.synthetic ? 'placeholder' : `${mt.cb} ${E.fmtD(n.dec)}`, dec: n.dec, date: n.eff, synthetic: !!n.synthetic, rate: simple(r[k + 1]) }))];
  path.forEach((p, i) => { p.chg = i ? (p.rate - path[i - 1].rate) * 1e4 : 0; p.cum = (p.rate - path[0].rate) * 1e4; });
  return { path, fit, curve: c, cb: mt.cb, src: mt.src, anchorNote: anc !== null ? mt.anchorNote : '', basis, r, T, nodes }; }
/* fair OIS rates under the user's path (changes in bp at each node), versus the market */
function policyView(mkt, mk, pf, changes, o = {}) {
  const basis = pf.basis, start = isFinite(o.start) ? o.start : pf.path[0].rate, rates = [start]; changes.forEach((c, k) => rates.push(rates[k] + (c || 0) / 1e4));
  const rc = rates.map(x => 365 * Math.log(1 + x / basis)), T = pf.T, val = mkt.val;
  const vc = { val, df(t) { if (!(t > 0)) return 1; let I = 0, prev = 0; for (let k = 0; k <= T.length; k++) { const end = k < T.length ? T[k] : Infinity, seg = Math.min(t, end) - prev; if (seg > 0) I += rc[k] * seg; if (t <= end) break; prev = end; } return Math.exp(-I); }, dfD(d) { return this.df((d - val) / 365); } };
  const sp = spotOf(mk, val, 'OIS'), pm = pseudoMkt(mkt, vc);
  const tenors = (o.tenors || [1, 3, 6, 9, 12, 18, 24]).filter(m => m / 12 <= (T[T.length - 1] || 2) + 0.01);
  const rows = tenors.map(m => { const end = E.addMonths(sp, m, false), def = RD.swapDef(mk, sp, end, 'OIS'), mv = RD.swapValue(pseudoMkt(mkt, pf.curve), def, 0), fv = RD.swapValue(pm, def, 0), edge = (fv.par - mv.par) * 1e4;
    return { label: m < 12 || m % 12 ? m + 'M' : m / 12 + 'Y', months: m, market: mv.par, fair: fv.par, edge, side: edge < 0 ? 'Receive' : 'Pay', A: mv.A, pnlPer10k: Math.abs(edge) * 1e4 }; });
  return { rows, rates }; }

/* ---------- cross-sectional relative value ---------- */
function govtPar(mkt, mk, govtId, years) { const c = mkt.curves[govtId]; if (!c) return NaN; const b = mk.bond, s = RD.addBD(mkt.val, b.settleLag, mk.cal), m = Math.round(years * 12), end = E.addMonths(s, m, false);
  const dates = []; for (let k = 0; ; k++) { const d = E.addMonths(end, -b.months * k, false); if (d <= s) break; dates.unshift(d); }
  const cr = c.curve, ann = dates.reduce((x, d) => x + (b.months / 12) * cr.dfD(RD.adj(d, 'F', mk.cal)), 0);
  return (cr.dfD(s) - cr.dfD(RD.adj(end, 'F', mk.cal))) / ann; }
function curveRV(mkt, mk, o = {}) {
  const val = mkt.val, sp = spotOf(mk, val, 'OIS'), oc = mk.curves.find(c => c.role === 'ois');
  const tens = oc.quotes.filter(q => q.type === 'ois' && !q.off).map(q => q.tenor).filter(t => RD.tenorYears(RD.tenor(t)) >= 1);
  const pts = tens.map(t => { const y = RD.tenorYears(RD.tenor(t)), v = parOn(mkt, mk, sp, RD.addTU(sp, RD.tenor(t)), 'OIS'); return { tenor: t, years: y, par: v.par }; });
  let fit = null; if (pts.length >= 6) { fit = E.ns.fit(pts.map(p => p.years), pts.map(p => p.par), pts.length >= 8 ? 'SV' : 'NS'); pts.forEach(p => { p.fitted = fit.model === 'SV' ? E.ns.ySV(fit, p.years) : E.ns.yNS(fit, p.years); p.residBp = (p.par - p.fitted) * 1e4; }); }
  const by = Object.fromEntries(pts.map(p => [p.tenor, p]));
  const flies = [['2Y', '5Y', '10Y'], ['5Y', '10Y', '30Y'], ['2Y', '3Y', '5Y'], ['10Y', '20Y', '30Y']].filter(k => k.every(x => by[x])).map(([a, b, c]) => ({ name: `${a}/${b}/${c}`, level: (2 * by[b].par - by[a].par - by[c].par) * 1e4, resid: fit ? (2 * by[b].residBp - by[a].residBp - by[c].residBp) : NaN }));
  const g = mk.curves.find(c => c.role === 'govt'), spreads = g ? pts.filter(p => p.years >= 2).map(p => { const gp = govtPar(mkt, mk, g.id, p.years); return { tenor: p.tenor, swap: p.par, govt: gp, spreadBp: (p.par - gp) * 1e4 }; }) : [];
  return { pts, fit, flies, spreads, govt: g ? g.id : null }; }

/* ---------- history: paste a CSV of daily levels (%), get PCA, z-scores, half-lives, realised vol ---------- */
const LABEL = s => { const t = String(s).trim().toUpperCase().replace(/^DGS/, '').replace(/\s+/g, '');
  let m = /^(\d+(?:\.\d+)?)(MO|M|MONTH|MONTHS)$/.exec(t); if (m) return Math.round(+m[1]) + 'M';
  m = /^(\d+)(YR|Y|YEAR|YEARS)$/.exec(t); if (m) return m[1] + 'Y';
  if (/^\d+MO$/.test(t)) return t.replace('MO', 'M'); if (/^\d+$/.test(t)) return t + 'Y'; return t; };
/* history text: wide (Date, 1M, 3M, …) or long (Date, Tenor, Rate — e.g. a benchmark administrator's export, one row per tenor).
   Dates: YYYY-MM-DD, DD-Mon-YYYY, YYYYMMDD, or numeric day/month/year with the order read from the file itself
   (a first number above 12 anywhere means day first, a second number above 12 means month first; US order if it never says). */
const HMON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
function histDateFn(cells) { let dmy = null; for (const c of cells) { const m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})$/.exec(String(c).trim()); if (!m) continue; if (+m[1] > 12) { dmy = true; break; } if (+m[2] > 12) { dmy = false; break; } }
  return s => { s = String(s).trim().replace(/^"|"$/g, ''); let d = parseDate(s); if (isFinite(d)) return d;
    let m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})$/.exec(s); if (m) return dmy ? E.ymd(+m[3], +m[2], +m[1]) : E.ymd(+m[3], +m[1], +m[2]);
    m = /^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{2,4})$/.exec(s); if (m && HMON[m[2].toUpperCase()]) { let y = +m[3]; if (y < 100) y += 2000; return E.ymd(y, HMON[m[2].toUpperCase()], +m[1]); }
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(s); if (m) return E.ymd(+m[1], +m[2], +m[3]);
    return NaN; }; }
const HTEN = s => { const t = String(s).trim().toUpperCase().replace(/\s+/g, ''); if (/^(ON|O\/N|OVERNIGHT|1D|1DAY)$/.test(t)) return 'ON';
  const m = /^(\d+)(D|DAY|DAYS|W|WK|WEEK|WEEKS)$/.exec(t); if (m) return m[1] + (m[2][0] === 'D' ? 'D' : 'W'); return LABEL(t); };
const isTen = s => /^(ON|\d+[DWMY])$/.test(HTEN(s));
function parseHistory(text) {
  const lines = String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean); if (lines.length < 3) throw new Error('need a header line and at least two rows');
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',', split = l => l.split(sep).map(x => x.replace(/^"|"$/g, '').trim()), head = split(lines[0]);
  const body = lines.slice(1).map(split), dOf = histDateFn(body.map(p => p[0])), num = x => (x === '' || x === '.' || /N\/?A/i.test(x) ? NaN : parseFloat(String(x).replace(/%$/, '')));
  const ti = head.findIndex(h => /^(tenor|period|maturity|term|tenorname)$/i.test(h)), di = Math.max(0, head.findIndex(h => /date/i.test(h)));
  if (ti > 0 || (head.length === 3 && body.length && isTen(body[0][1]))) { // long format: pivot to one row per date
    const t = ti > 0 ? ti : 1, ri = head.findIndex((h, i) => i !== t && i !== di && /(rate|yield|value|%)/i.test(h)), r = ri >= 0 ? ri : [0, 1, 2].find(i => i !== t && i !== di);
    const by = new Map(), labs = new Set();
    for (const p of body) { const d = dOf(p[di]), lab = HTEN(p[t] || ''), v = num(p[r] ?? ''); if (!isFinite(d) || !isTen(lab) || !isFinite(v)) continue; labs.add(lab); if (!by.has(d)) by.set(d, {}); by.get(d)[lab] = v; }
    const yrs = l => (l === 'ON' ? 1 / 365 : (m => +m[1] / { D: 365, W: 52, M: 12, Y: 1 }[m[2]])(/^(\d+)([DWMY])$/.exec(l)));
    const cols = [...labs].sort((a, b) => yrs(a) - yrs(b)), dates = [...by.keys()].sort((a, b) => a - b);
    if (dates.length < 3) throw new Error('could not read the dates, tenors and rates in the file');
    return { cols, dates, X: dates.map(d => cols.map(c => (c in by.get(d) ? by.get(d)[c] : NaN))) }; }
  const cols = head.slice(1).map(HTEN), rows = [];
  for (const p of body) { const d = dOf(p[0]); if (!isFinite(d)) continue; rows.push([d, ...p.slice(1).map(num)]); }
  rows.sort((a, b) => a[0] - b[0]);
  if (rows.length < 3) throw new Error('could not read dates; use YYYY-MM-DD, DD-Mon-YYYY or DD/MM/YYYY');
  return { cols, dates: rows.map(r => r[0]), X: rows.map(r => r.slice(1)) }; }
function halfLife(x) { const y = x.slice(1), z = x.slice(0, -1), mz = mean(z), my = mean(y); let sxy = 0, sxx = 0; for (let i = 0; i < y.length; i++) { sxy += (z[i] - mz) * (y[i] - my); sxx += (z[i] - mz) ** 2; } const b = sxy / sxx; return b > 0 && b < 1 ? -Math.log(2) / Math.log(b) : Infinity; }
function seriesStats(x, look) { const v = x.filter(isFinite), w = v.slice(-look), now = v[v.length - 1], m = mean(w), s = sd(w);
  return { now, mean: m, sd: s, z: s > 0 ? (now - m) / s : NaN, pct: w.filter(q => q <= now).length / w.length, hl: halfLife(w), min: Math.min(...w), max: Math.max(...w), n: w.length }; }
function histAnalytics(h, o = {}) {
  const look = o.look || 252, cols = h.cols, n = cols.length;
  const keep = h.X.map((r, i) => r.every(isFinite) ? i : -1).filter(i => i >= 0), X = keep.map(i => h.X[i]), D = keep.map(i => h.dates[i]);
  if (X.length < 30) throw new Error('need at least 30 complete rows');
  const Xl = X.slice(-Math.min(look + 1, X.length)), dX = Xl.slice(1).map((r, i) => r.map((v, j) => (v - Xl[i][j]) * 100)); // bp changes
  const mu = cols.map((_, j) => mean(dX.map(r => r[j]))), C = cols.map((_, a) => cols.map((_, b) => dX.reduce((s, r) => s + (r[a] - mu[a]) * (r[b] - mu[b]), 0) / (dX.length - 1)));
  const eg = jacobiEig(C), tot = eg.values.reduce((s, v) => s + Math.max(v, 0), 0);
  const pcs = eg.vectors.slice(0, 3).map((v, k) => { const sg = v.reduce((s, x) => s + x, 0) < 0 ? -1 : 1; return { k: k + 1, load: v.map(x => x * sg), share: Math.max(eg.values[k], 0) / tot, vol: Math.sqrt(Math.max(eg.values[k], 0) * 252) }; });
  /* PCA rich/cheap: residual of levels after removing the first three factors */
  const L = Xl.map(r => r.map(v => v * 100)), ml = cols.map((_, j) => mean(L.map(r => r[j])));
  const resid = L.map(r => { const c = r.map((v, j) => v - ml[j]); const proj = c.slice(); pcs.forEach(p => { const f = p.load.reduce((s, w, j) => s + w * c[j], 0); p.load.forEach((w, j) => { proj[j] -= f * w; }); }); return proj; });
  const pcaRows = cols.map((cName, j) => { const s = seriesStats(resid.map(r => r[j]), look); return { col: cName, residBp: s.now, z: s.z, hl: s.hl }; });
  const idx = Object.fromEntries(cols.map((c, j) => [c, j])), col = c => X.map(r => r[idx[c]] * 100);
  const spec = [['2Y', '10Y'], ['2Y', '5Y'], ['5Y', '30Y'], ['10Y', '30Y'], ['1Y', '2Y'], ['3M', '2Y']].filter(([a, b]) => a in idx && b in idx).map(([a, b]) => ({ name: `${a}s${b} (${b} − ${a})`, x: col(b).map((v, i) => v - col(a)[i]) }));
  const fl = [['2Y', '5Y', '10Y'], ['5Y', '10Y', '30Y'], ['2Y', '3Y', '5Y']].filter(k => k.every(c => c in idx)).map(([a, b, c]) => {
    const vA = pcs.map(p => p.load[idx[a]]), vB = pcs.map(p => p.load[idx[b]]), vC = pcs.map(p => p.load[idx[c]]);
    const w = linsolve([[vA[0], vC[0]], [vA[1], vC[1]]], [-vB[0], -vB[1]]) || [-0.5, -0.5];
    return [{ name: `${a}/${b}/${c} fly 50:50 (2×${b} − ${a} − ${c})`, x: col(b).map((v, i) => 2 * v - col(a)[i] - col(c)[i]) },
      { name: `${a}/${b}/${c} fly PCA-weighted (${b} ${w[0] >= 0 ? '+' : '−'} ${Math.abs(w[0]).toFixed(2)}×${a} ${w[1] >= 0 ? '+' : '−'} ${Math.abs(w[1]).toFixed(2)}×${c})`, x: col(b).map((v, i) => v + w[0] * col(a)[i] + w[1] * col(c)[i]), w }]; }).flat();
  const series = [...spec, ...fl].map(s => ({ name: s.name, ...seriesStats(s.x, look), w: s.w, hist: s.x.slice(-look).map((v, i, a) => [D[D.length - a.length + i], v]) }));
  const rv = cols.map((c, j) => { const ch = X.slice(1).map((r, i) => (r[j] - X[i][j]) * 100), win = k => sd(ch.slice(-k)) * Math.sqrt(252); return { col: c, m1: win(21), m3: win(63), y1: win(252) }; });
  return { cols, n: X.length, from: D[0], to: D[D.length - 1], pcs, pcaRows, series, rv, look: Math.min(look, X.length) }; }

/* ---------- trade ideas: DV01-sized OIS structures, marked by full revaluation ---------- */
const STRUCT = { outright: 'Outright swap', curve: 'Curve (steepener / flattener)', fly: 'Butterfly' };
function ideaLegs(idea) { const t = idea.tenors;
  if (idea.kind === 'outright') return [{ tenor: t[0], w: idea.dir === 'receive' ? 1 : -1 }];
  if (idea.kind === 'curve') return idea.dir === 'steepener' ? [{ tenor: t[0], w: 1 }, { tenor: t[1], w: -1 }] : [{ tenor: t[0], w: -1 }, { tenor: t[1], w: 1 }];
  const s = idea.dir === 'receive belly' ? 1 : -1; return [{ tenor: t[0], w: -0.5 * s }, { tenor: t[1], w: s }, { tenor: t[2], w: -0.5 * s }]; }
function structLevel(idea, pars) { const t = idea.tenors; if (idea.kind === 'outright') return pars[t[0]] * 1e4; if (idea.kind === 'curve') return (pars[t[1]] - pars[t[0]]) * 1e4; return (2 * pars[t[1]] - pars[t[0]] - pars[t[2]]) * 1e4; }
function favour(idea) { if (idea.kind === 'outright') return idea.dir === 'receive' ? -1 : 1; if (idea.kind === 'curve') return idea.dir === 'steepener' ? 1 : -1; return idea.dir === 'receive belly' ? -1 : 1; } // sign of a level move that makes money
function ideaOpen(mkt, mk, idea) { const val = mkt.val, sp = spotOf(mk, val, 'OIS'), pars = {};
  const legs = ideaLegs(idea).map(l => { const v = parOn(mkt, mk, sp, RD.addTU(sp, RD.tenor(l.tenor)), 'OIS'); pars[l.tenor] = v.par;
    return { ...l, K: +(v.par * 100).toFixed(6), notional: Math.round(Math.abs(idea.dv01 * l.w) / (v.A * 1e-4)), payFixed: l.w < 0 }; });
  return { ...idea, entryDate: iso(val), legs, entryLevel: structLevel(idea, pars), marks: [] }; }
function ideaMark(ev, idea) { const mk = ev.mk[idea.ccy], mkt = ev.mkts[idea.ccy]; if (!mkt) return null; const sp = spotOf(mk, ev.val, 'OIS'), pars = {};
  let pnl = 0; idea.legs.forEach(l => { const tr = { type: 'swap', ccy: idea.ccy, index: 'OIS', tradeDate: idea.entryDate, start: 'spot', tenor: l.tenor, K: l.K, payFixed: l.payFixed, notional: l.notional };
    const r = RD.price(tr, ev); pnl += r.pv; pars[l.tenor] = parOn(mkt, mk, sp, RD.addTU(sp, RD.tenor(l.tenor)), 'OIS').par; });
  const level = structLevel(idea, pars), move = (level - idea.entryLevel) * favour(idea);
  const status = idea.closed ? 'closed' : isFinite(idea.target) && move >= idea.target ? 'target hit' : isFinite(idea.stop) && move <= -idea.stop ? 'stop hit' : 'open';
  return { pnl, level, move, status, days: Math.round((ev.val - parseDate(idea.entryDate))) }; }

Object.assign(RD, { jacobiEig, carryRoll, policyFit, policyView, govtPar, curveRV, parseHistory, histAnalytics, seriesStats, halfLife, STRUCT, ideaLegs, ideaOpen, ideaMark, structLevel, favour });
})(typeof window !== 'undefined' ? window : globalThis);

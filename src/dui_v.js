/* ---------- Rates Desk UI, part V: full-revaluation VaR and ES for every currency (engine: rd_var.js) ----------
   History: official daily files (FRED for USD and FX, the ECB for EUR, the Bank of England for GBP), newer US live-feed days,
   and any history you load yourself (INR, from FBIL's own site). Scenarios run on Web Workers on all cores but one. */
const HS = { files: null, prom: null, bad: [] };
const histCk = o => { const v = []; Object.values(o.sets || {}).forEach(s => s.rows.forEach(r => r.slice(1).forEach(x => { if (x !== null) v.push(x); })));
  return { s: v.reduce((a, x) => a + Math.round(x * 1e4), 0), n: v.length }; };
function histFetch() {
  if (HS.prom) return HS.prom;
  HS.prom = Promise.all(['usd', 'eur', 'gbp', 'fx'].map(k => (location.protocol === 'file:' ? Promise.resolve(null) : fetch(`data/hist_${k}.json`, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null))
    .then(o => { if (!o || o.kind !== 'hist' || !o.sets) return null; if (o.ck) { const c = histCk(o); if (c.s !== o.ck.s || c.n !== o.ck.n) { HS.bad.push(k); return null; } } return o; })))
    .then(([usd, eur, gbp, fx]) => { HS.files = { USD: usd, EUR: eur, GBP: gbp, FX: fx }; ['var', 'limits', 'playbook', 'report', 'rv', 'volrv', 'signals', 'models', 'carry', 'rnote'].forEach(k => dirty.add(k)); for (const k in PB.S) delete PB.S[k]; return HS.files; });
  return HS.prom; }
/* official overnight fixings (SOFR, €STR, SONIA) fill the days you have not entered, so running periods use what was published */
const FXS = { done: false, n: 0, at: '' };
function fixFetch() { if (FXS.done || location.protocol === 'file:') return Promise.resolve(0); FXS.done = true;
  return fetch('data/hist_fix.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null).then(o => {
    if (!o || o.kind !== 'hist' || !o.sets) return 0; if (o.ck) { const c = histCk(o); if (c.s !== o.ck.s || c.n !== o.ck.n) return 0; }
    let n = 0; D.fixings = D.fixings || {};
    Object.entries(o.sets).forEach(([c, s]) => { if (!D.markets[c]) return; const f = ((D.fixings[c] = D.fixings[c] || {}).OIS = D.fixings[c].OIS || {});
      s.rows.forEach(([d, v]) => { if (!(d in f) && isFinite(v)) { f[d] = v; n++; } }); });
    try { (usPts('d', 'SOFR') || []).forEach(([d, v]) => { const f = ((D.fixings.USD = D.fixings.USD || {}).OIS = D.fixings.USD.OIS || {}); if (!(d in f) && isFinite(v)) { f[d] = v; n++; } }); } catch (e) { /* no live feed */ }
    FXS.n = n; FXS.at = o.at; FXS.terms = o.terms; if (n) changed('quiet'); return n; }); }
const H_US = [['1M', 'DGS1MO'], ['3M', 'DGS3MO'], ['6M', 'DGS6MO'], ['1Y', 'DGS1'], ['2Y', 'DGS2'], ['3Y', 'DGS3'], ['5Y', 'DGS5'], ['7Y', 'DGS7'], ['10Y', 'DGS10'], ['20Y', 'DGS20'], ['30Y', 'DGS30']];
/* the history every tool shares: H[ccy][set] = { t, rows, name, src, url, own } and H.FX.fx */
function histSets() {
  const F = HS.files || {}, H = {}, add = (c, k, s) => { if (s && s.rows && s.rows.length >= 30) (H[c] = H[c] || {})[k] = s; };
  ['USD', 'EUR', 'GBP'].forEach(c => { const f = F[c]; if (f && f.sets) Object.entries(f.sets).forEach(([k, s]) => add(c, k, { ...s, src: f.src, url: f.url, terms: f.terms })); });
  const u = H.USD && H.USD.govt, g = typeof USF !== 'undefined' && USF.M && USF.M.g && USF.M.g.d;
  if (u && g) { const last = u.rows[u.rows.length - 1][0], extra = []; const col = H_US.map(([l, id]) => [u.t.indexOf(l), g.s[id] || []]);
    g.d.forEach((d, k) => { if (d <= last) return; const r = new Array(u.t.length).fill(null); col.forEach(([j, a]) => { if (j >= 0 && a[k] !== null && a[k] !== undefined) r[j] = a[k]; }); if (r.some(x => x !== null)) extra.push([d, ...r]); });
    if (extra.length) H.USD.govt = { ...u, rows: u.rows.concat(extra), live: extra.length }; }
  if (!H.USD && g) { const rows = g.d.map((d, k) => [d, ...H_US.map(([, id]) => { const v = (g.s[id] || [])[k]; return v === null || v === undefined ? null : v; })]).filter(r => r.slice(1).every(x => x !== null));
    add('USD', 'govt', { name: 'US Treasury par yields', t: H_US.map(x => x[0]), rows, src: 'US live feed (FRED)', url: 'https://fred.stlouisfed.org/release?rid=18' }); }
  Object.keys(D.markets).forEach(c => { if (H[c] || !D.hist || !D.hist[c]) return;
    try { const h = R.parseHistory(D.hist[c]), cols = h.cols.map((x, i) => [x, i]).filter(([x]) => isFinite(R.tenY(x)));
      add(c, 'ois', { name: `${c} swap rates you loaded`, t: cols.map(x => x[0]), rows: h.dates.map((d, k) => [E.iso(d), ...cols.map(([, i]) => (isFinite(h.X[k][i]) ? h.X[k][i] : null))]), src: 'your loaded history', own: true }); } catch (e) { /* unreadable */ } });
  if (F.FX && F.FX.sets && F.FX.sets.fx) H.FX = { fx: { ...F.FX.sets.fx, src: F.FX.src, url: F.FX.url } };
  return H; }
/* one text history per currency for the analysis tools (Relative value, Vol RV, Models, signals): yours if you pasted one, otherwise the
   official file (swap history where it exists, government par yields as a proxy where it does not), last 800 complete days */
const HT = {};
function histText(c) { if (D.hist && D.hist[c]) return D.hist[c]; if (!HS.files) return '';
  const k = histStamp(); if (HT[c] && HT[c].k === k) return HT[c].t;
  const H = histSets(), s = H[c] && (H[c].ois || H[c].govt); let t = '';
  if (s && !s.own) { const rows = s.rows.filter(r => r.slice(1).every(v => v !== null && v !== undefined)).slice(-800); if (rows.length > 30) t = ['Date,' + s.t.join(','), ...rows.map(r => r.join(','))].join('\n'); }
  HT[c] = { k, t, src: s && t ? `${s.name}, ${s.src}${H[c].ois ? '' : ' (a proxy for swap moves)'}` : '' }; return t; }
function histLabel(c) { if (D.hist && D.hist[c]) return 'your pasted history'; histText(c); return (HT[c] && HT[c].src) || ''; }
const histStamp = () => JSON.stringify([HS.files ? Object.values(HS.files).map(f => (f ? f.at : 0)) : 0, typeof USF !== 'undefined' && USF.M ? USF.M.asOf : '', Object.fromEntries(Object.entries(D.hist || {}).map(([c, t]) => [c, String(t).length]))]);

/* ---------- Web Workers running the whole pricing engine; the page runs the same batches if workers are unavailable ---------- */
const VW = (() => {
  const N = Math.max(1, Math.min((navigator.hardwareConcurrency || 4) - 1, 8)), q = [], pend = new Map(); let ws = null, seq = 0, ok = typeof Worker !== 'undefined';
  const local = j => setTimeout(() => { try { j.res(R.varRun(j.arg)); } catch (e) { j.rej(e); } }, 0);
  function fallback() { if (ws) ws.forEach(w => { try { w.terminate(); } catch (e) { /* gone */ } }); ws = null; ok = false; [...pend.values()].forEach(local); pend.clear(); q.splice(0).forEach(local); }
  function start() { if (ws || !ok) return; try { const el = document.getElementById('rd-eng'); if (!el) { ok = false; return; }
      const src = el.textContent + '\nself.onmessage = e => { const { id, arg } = e.data; let r = null, err = null; try { r = self.RD.varRun(arg); } catch (x) { err = String((x && x.message) || x); } self.postMessage({ id, r, err }); };';
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      ws = Array.from({ length: N }, () => { const w = new Worker(url); w.job = null; w.onmessage = e => { const m = e.data, j = pend.get(m.id); pend.delete(m.id); w.job = null; if (j) { if (m.err) j.rej(new Error(m.err)); else j.res(m.r); } pump(); }; w.onerror = ev => { if (ev.preventDefault) ev.preventDefault(); fallback(); }; return w; });
    } catch (e) { ws = null; ok = false; } }
  function pump() { if (!ws) return; for (const w of ws) { if (w.job || !q.length) continue; const j = q.shift(); w.job = j.id; pend.set(j.id, j); w.postMessage({ id: j.id, arg: j.arg }); } }
  function call(arg) { start(); return new Promise((res, rej) => { const j = { id: ++seq, arg, res, rej }; if (!ws) { local(j); return; } q.push(j); pump(); }); }
  return { call, get n() { start(); return ws ? ws.length : 1; }, get on() { start(); return !!ws; } };
})();

/* ---------- the run ---------- */
let VARR = null; const VST = { busy: false, sc: null };
const VOLM = { '0.97': 'Realized-vol proxy, 23-day half-life (λ 0.97)', '0.94': 'Fast proxy, 11-day half-life (λ 0.94, RiskMetrics daily)', '0.99': 'Slow proxy, 69-day half-life (λ 0.99)', off: 'Held flat (no vol moves)' };
const varOpt = () => ({ win: +(D.varCfg && D.varCfg.win) || 500, vol: (D.varCfg && D.varCfg.vol) || '0.97', fx: (D.varCfg && D.varCfg.fx) || 'on' });
const varKey = o => JSON.stringify([riskKey(), o, histStamp()]);
function varPrep(o) { // aligned history, curve map and the scenario sets, cached
  const k = JSON.stringify([D.val, D.markets, D.book.map(t => t.ccy), o, histStamp()]); if (VST.sc && VST.sc.k === k) return VST.sc;
  const H = histSets(), ccys = [...new Set(D.book.map(t => t.ccy))].filter(c => D.markets[c]), A = R.varAlign(H, ccys);
  if (!A) return { k, err: 'No rate history yet for the currencies in the book.' };
  const val = dval(), map = R.varMap(A, D.markets, val, ccys), n = A.dates.length, W = Math.min(o.win, n - 11), lam = o.vol === 'off' ? 0.97 : +o.vol, vo = { lambda: lam, vol: o.vol !== 'off' };
  const last = (h, w) => { const ix = []; for (let i = Math.max(h, n - w); i < n; i++) ix.push(i); return ix; };
  const s1 = R.varScen(A, map, last(1, W), 1, vo), s10 = R.varScen(A, map, last(10, W), 10, vo);
  const all = []; for (let i = 1; i < n; i++) all.push(i);
  const sAll = R.varScen(A, map, all, 1, vo);
  VST.sc = { k, H, A, map, ccys, s1, s10, sAll, W, n, val, vo };
  return VST.sc; }
/* sensitivities for the fast screen: bucket deltas, parallel gamma, vega × ATM level (+ flat cap vega × its vol) */
function varSens(rk) { const vegaN = {};
  Object.keys(rk.vega || {}).forEach(c => { const atm = D.markets[c].vol.atm.flat(), avg = atm.reduce((a, b) => a + b, 0) / atm.length; let v = (rk.vega[c].total || 0) * avg;
    Object.entries(rk.capVega[c] || {}).forEach(([id, cv]) => { const t = D.book.find(x => x.id === id); if (t) v += cv * (+t.volBp || 100); }); vegaN[c] = v; });
  return { delta: rk.delta, gamma: rk.gamma, vegaN }; }
function varFull(progId, onDone) {
  if (VST.busy) { progress(progId, 0.02, 'VaR already running…'); return; }
  progress(progId, 0.01, 'Loading rate history and fixings…');
  Promise.all([histFetch(), fixFetch()]).then(() => needRisk(() => {
    const o = varOpt(), key = varKey(o); if (VARR && VARR.key === key && !VARR.error) { progress(progId, null); onDone(VARR); return; }
    let P; try { P = varPrep(o); } catch (e) { progress(progId, null); fail(progId, e); return; }
    if (P.err) { VARR = { key, error: P.err }; progress(progId, null); onDone(VARR); return; }
    const rk = RISK.rk, pv0 = Object.fromEntries(Object.entries(rk.pv0.byId).map(([id, r]) => [id, r.pv])), sig = {}; Object.entries(rk.pv0.byId).forEach(([id, r]) => { if (r.sigma) sig[id] = r.sigma; });
    /* stressed period: the 250-day window with the largest 99% VaR of the sensitivity P&L since the history starts, then fully revalued */
    const S = varSens(rk), scr = P.sAll.map(s => R.varLinear(s, S.delta, S.gamma, D.markets, P.vo.vol ? S.vegaN : null));
    const okIx = P.sAll.map((s, k) => k).filter(k => P.ccys.every(c => P.A.missing.includes(c) || P.sAll[k].cov[c] || !varLong(P, c)));
    const scrOk = okIx.map(k => scr[k]), win = Math.min(250, Math.floor(scrOk.length / 2)), sw = R.varScreen(scrOk, win, 0.99), i0 = P.sAll[okIx[sw.start]].i, i1 = P.sAll[okIx[sw.end]].i;
    const ixS = []; for (let i = i0; i <= i1; i++) ixS.push(i);
    const sS1 = R.varScen(P.A, P.map, ixS, 1, P.vo), sS10 = R.varScen(P.A, P.map, ixS.filter(i => i >= 10), 10, P.vo);
    const sets = { d1: P.s1, d10: P.s10, s1: sS1, s10: sS10 }, jobs = [], B = 12;
    Object.entries(sets).forEach(([nm, list]) => { for (let a = 0; a < list.length; a += B) jobs.push({ nm, a, scen: list.slice(a, a + B).map(s => ({ S: s.S, vol: s.vol })) }); });
    const tot = Object.values(sets).reduce((s, l) => s + l.length, 0); let done = 0; const res = { d1: [], d10: [], s1: [], s10: [] }; VST.busy = true; const t0 = Date.now();
    const base = { book: D.book, markets: D.markets, val: P.val, fixings: D.fixings, ccys: P.ccys, sig, volOn: P.vo.vol, hol: D.hol };
    progress(progId, 0.02, `Repricing the book in ${tot} scenarios on ${VW.n} ${VW.on ? 'background workers' : 'page thread'}…`);
    Promise.all(jobs.map(j => VW.call({ ...base, scen: j.scen }).then(r => { r.forEach((x, k) => { res[j.nm][j.a + k] = x; }); done += r.length; progress(progId, 0.02 + 0.96 * done / tot, `Full revaluation: ${done} of ${tot} scenarios`); })))
      .then(() => { VST.busy = false; progress(progId, null); VARR = varAssemble(P, sets, res, pv0, S, sw, { key, o, ms: Date.now() - t0 }); try { varLog(VARR); } catch (e) { /* storage */ } onDone(VARR); })
      .catch(e => { VST.busy = false; progress(progId, null); fail(progId, e); });
  }, progId)); }
const varLong = (P, c) => { const ks = P.A.keys.filter(k => k.startsWith(c + '.')); return ks.some(k => P.A.meta[k].first <= P.A.dates[Math.floor(P.A.dates.length * 0.2)]); };
function varAssemble(P, sets, res, pv0, S, sw, x) {
  const book = D.book, mk = D.markets, fxOn = x.o.fx !== 'off', A = P.A;
  const pnlOf = nm => sets[nm].map((s, k) => R.varPnl(book, mk, pv0, s, res[nm][k], { fxOn }));
  const d1 = pnlOf('d1'), d10 = pnlOf('d10'), s1 = pnlOf('s1'), s10 = pnlOf('s10'), T = a => a.map(p => p.tot);
  const t1 = R.varTail(T(d1), 0.99), e1 = R.varTail(T(d1), 0.975), t95 = R.varTail(T(d1), 0.95), t10 = R.varTail(T(d10), 0.99), e10 = R.varTail(T(d10), 0.975);
  const st1 = R.varTail(T(s1), 0.99), se1 = R.varTail(T(s1), 0.975), st10 = R.varTail(T(s10), 0.99);
  const lin = sets.d1.map(s => R.varLinear(s, S.delta, null, mk, null)), tl = R.varTail(lin, 0.99), el = R.varTail(lin, 0.975);
  /* Euler contributions to ES 97.5%: each trade's average P&L over the tail scenarios (they add up to ES exactly) */
  const w = R.tailWeights(T(d1), 0.975), contrib = (f) => -d1.reduce((s, p, k) => s + w[k] * f(p), 0);
  const ids = book.map(t => t.id), byTrade = ids.map(id => { const t = book.find(q => q.id === id), v = d1.map(p => (p.by[id] ? p.by[id].tot : 0));
    return { id, label: t.label || id, ccy: t.ccy, type: t.type, es: contrib(p => (p.by[id] ? p.by[id].tot : 0)), var99: R.varTail(v, 0.99).var }; }).filter(r => d1.some(p => p.by[r.id]));
  const ccys = P.ccys, byCcy = ccys.map(c => { const v = d1.map(p => p.ccy[c] || 0);
    const dv = (RISK.rk.delta[c] || []).reduce((s, d) => s + d.dv01, 0) / (mk[c].fx || 1);
    return { c, es: contrib(p => p.ccy[c] || 0), var99: R.varTail(v, 0.99).var, es975: R.varTail(v, 0.975).es, dv01: dv, n: sets.d1.filter(s => s.cov[c]).length }; });
  const cls = ['rates', 'vol', 'fx'].map(k => ({ k, es: contrib(p => p.cls[k]), var99: R.varTail(d1.map(p => p.cls[k]), 0.99).var }));
  const bt = R.varBacktest(T(d1), Math.min(250, Math.floor(d1.length / 2)), 0.99), dts = sets.d1.map(s => s.d);
  const worst = d1.map((p, k) => ({ d: dts[k], p: p.tot, parts: p.ccy, cls: p.cls, k })).sort((a, b) => a.p - b.p).slice(0, 10);
  const cover = ccys.map(c => { const cv = P.map[c] || [], keys = A.keys.filter(k => k.startsWith(c + '.'));
    return { c, sets: keys.map(k => ({ k: k.split('.')[1], name: A.meta[k].name, first: A.meta[k].first, last: A.meta[k].last, src: (P.H[c][k.split('.')[1]] || {}).src, url: (P.H[c][k.split('.')[1]] || {}).url, own: !!(P.H[c][k.split('.')[1]] || {}).own })),
      curves: cv.map(v => ({ id: v.id, role: v.role, prim: v.prim, sec: v.sec, proxy: v.proxy })), missing: A.missing.includes(c) }; });
  const bad = [...new Set([...d1, ...d10, ...s1, ...s10].flatMap(p => p.bad))];
  return { key: x.key, at: new Date().toISOString(), val: D.val, opt: x.o, ms: x.ms, workers: VW.on ? VW.n : 0, full: true,
    n: d1.length, first: dts[0], last: dts[dts.length - 1], end: A.end, var99: t1.var, var95: t95.var, es975: e1.es, var99x10: t10.var, es10: e10.es, sqrt10: t1.var * Math.sqrt(10), n10: d10.length,
    svar99: st1.var, ses975: se1.es, svar99x10: st10.var, sFrom: sets.s1.length ? sets.s1[0].d : '', sTo: sets.s1.length ? sets.s1[sets.s1.length - 1].d : '', sN: s1.length, sScreen: sw.var,
    lin: { var99: tl.var, es975: el.es }, byTrade, byCcy, cls, cover, missing: A.missing, used: ccys.filter(c => !A.missing.includes(c)), skipped: A.missing,
    pnl: dts.map((d, k) => [d, d1[k].tot]), d1parts: d1.map(p => p.cls), d1by: d1.map(p => p.by), bt: bt.rows.map(b => ({ d: dts[b.k], p: b.p, v: b.v, ex: b.ex })), btS: bt, ex: bt.x250, zone: bt.zone, worst,
    fxEnd: A.fx ? A.fx.last : '', vol: x.o.vol, bad, src: cover.map(c => `${c.c}: ${c.sets.map(s => s.src).join('; ') || 'none'}`).join(' · ') }; }
function varLog(r) { D.varLog = D.varLog || {}; D.varLog[D.val] = { var99: r.var99, es975: r.es975, var99x10: r.var99x10, svar99: r.svar99, lin: r.lin.var99, n: r.n, at: r.at }; const ks = Object.keys(D.varLog).sort(); while (ks.length > 400) delete D.varLog[ks.shift()]; dsave(); }

/* a file for the Python kit (pykit/var_check.py): the base export, and for a sample of days the shifts applied, the vol move, the desk's
   change in value of every trade, and the desk's model inputs on that day, so QuantLib can rebuild the curves and reprice independently */
function varCheckFile(progId) { const r = VARR, P = VST.sc; if (!r || !r.full || !P || r.key !== varKey(varOpt())) { $(progId).textContent = 'Run VaR first.'; return; }
  const tot = r.pnl.map(p => p[1]), ord = tot.map((v, k) => [v, k]).sort((a, b) => a[0] - b[0]).map(x => x[1]); let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = new Set([...ord.slice(0, 10), ord[ord.length - 1]]); while (pick.size < Math.min(34, tot.length)) pick.add(Math.floor(rnd() * tot.length));
  const ks = [...pick].sort((a, b) => a - b), base = R.exportForPython({ val: D.val, markets: D.markets, fixings: D.fixings, book: D.book }), out = [];
  const shifted = (s, volOn) => { const m = JSON.parse(JSON.stringify(D.markets)); Object.keys(s.S).forEach(c => { (m[c].curves || []).forEach(cv => { const a = s.S[c][cv.id]; if (a) cv.quotes = cv.quotes.map((q, qi) => (q.off ? q : R.shiftQuote(q, a[qi]))); });
    if (volOn && s.vol[c]) m[c].vol.atm = m[c].vol.atm.map(row => row.map(x => x * (1 + s.vol[c]))); }); return m; };
  const shBook = s => D.book.map(t => (R.VOL_TYPES.has(t.type) && isFinite(+t.volBp) && +t.volBp > 0 && s.vol[t.ccy] ? { ...t, volBp: +t.volBp * (1 + s.vol[t.ccy]) } : t));
  let i = 0; const step = () => { if (i >= ks.length) { const f = { format: 'rates-desk-varcheck', version: 1, created: new Date().toISOString(), val: D.val, opt: r.opt, base, tot, var99: r.var99, es975: r.es975, dates: P.s1.map(s => s.d),
        map: Object.fromEntries(Object.entries(P.map).map(([c, v]) => [c, v.map(x => ({ id: x.id, role: x.role, prim: x.prim, sec: x.sec }))])), quoteY: Object.fromEntries(Object.entries(P.map).map(([c, v]) => [c, Object.fromEntries(v.map(x => [x.id, x.quotes.map(q => q.y)]))])), samples: out };
        jSave(`rates-desk-varcheck-${D.val}.json`, JSON.stringify(f), 'application/json'); progress(progId, null); $(progId).textContent = `Saved: ${out.length} days. Run python var_check.py on the file.`; return; }
    const k = ks[i++], s = P.s1[k], fx = c => (D.markets[c] ? D.markets[c].fx : 1), by = r.d1by[k] || {};
    const eH = R.exportForPython({ val: D.val, markets: shifted(s, false), fixings: D.fixings, book: D.book }), eV = R.exportForPython({ val: D.val, markets: shifted(s, true), fixings: D.fixings, book: shBook(s) });
    out.push({ k, d: s.d, S: Object.fromEntries(Object.entries(s.S).map(([c, o]) => [c, Object.fromEntries(Object.entries(o).map(([id, a]) => [id, Array.from(a)]))])), vol: s.vol, fxr: s.fxr,
      dH: Object.fromEntries(Object.entries(by).map(([id, x]) => [id, x.rates * fx((D.book.find(t => t.id === id) || {}).ccy)])), dV: Object.fromEntries(Object.entries(by).filter(([id]) => R.VOL_TYPES.has((D.book.find(t => t.id === id) || {}).type)).map(([id, x]) => [id, (x.rates + x.vol) * fx((D.book.find(t => t.id === id) || {}).ccy)])),
      pvH: eH.browser.pv, pvV: eV.browser.pv });
    progress(progId, i / ks.length, `Check file: day ${i} of ${ks.length}`); setTimeout(step, 0); };
  step(); }

/* linear VaR on the same scenarios, for instant what-if checks (the full figure comes from VaR and ES) */
function xVaR(delta, opt = {}) {
  if (!HS.files) { histFetch(); return { error: 'Loading rate history…', var99: NaN }; }
  let P; try { P = varPrep({ ...varOpt(), ...(opt.window ? { win: opt.window } : {}) }); } catch (e) { return { error: e.message, var99: NaN }; }
  if (P.err) return { error: P.err, var99: NaN };
  const p = P.s1.map(s => R.varLinear(s, delta, null, D.markets, null)), a = R.varTail(p, 0.99), b = R.varTail(p, 0.975);
  return { var99: a.var, es975: b.es, n: p.length, linear: true, first: P.s1.length ? P.s1[0].d : '', last: P.s1.length ? P.s1[P.s1.length - 1].d : '' }; }

/* ---------- small histogram (SVG) of the one-day P&L distribution with VaR and ES marked ---------- */
function varHist(el, x, marks) { if (!el) return; const v = x.filter(isFinite); if (v.length < 5) { el.innerHTML = ''; return; }
  const lo = Math.min(...v, ...marks.map(m => -m.v)), hi = Math.max(...v), nb = 40, bw = (hi - lo) / nb || 1, cnt = new Array(nb).fill(0); v.forEach(q => { cnt[Math.min(nb - 1, Math.floor((q - lo) / bw))]++; });
  const W = Math.max(300, Math.min(640, el.clientWidth || 640)), Hh = 190, L = 8, B = 26, mx = Math.max(...cnt), X = q => L + (W - 2 * L) * (q - lo) / (hi - lo || 1), Y = c => Hh - B - (Hh - B - 10) * c / mx;
  const bars = cnt.map((c, i) => { const x0 = X(lo + i * bw), x1 = X(lo + (i + 1) * bw), tail = lo + (i + 1) * bw <= -marks[0].v; return `<rect x="${x0.toFixed(1)}" y="${Y(c).toFixed(1)}" width="${Math.max(0.5, x1 - x0 - 1).toFixed(1)}" height="${(Hh - B - Y(c)).toFixed(1)}" fill="${tail ? 'var(--dn)' : 'var(--pr)'}" opacity="${tail ? 0.9 : 0.55}"/>`; }).join('');
  const ml = marks.map((m, k) => `<line x1="${X(-m.v).toFixed(1)}" x2="${X(-m.v).toFixed(1)}" y1="8" y2="${Hh - B}" stroke="${m.c}" stroke-width="1.5" stroke-dasharray="${k ? '4 3' : ''}"/><text x="${(X(-m.v) + 4).toFixed(1)}" y="${18 + 13 * k}" font-size="11" fill="${m.c}">${esc(m.l)}</text>`).join('');
  const tk = []; [lo, 0, hi].forEach(q => { if (q >= lo && q <= hi && tk.every(p => Math.abs(X(p) - X(q)) > 70)) tk.push(q); });
  const ticks = tk.map(q => `<text x="${X(q).toFixed(1)}" y="${Hh - 8}" font-size="10" text-anchor="middle" fill="var(--mut)">${esc(short(q, 'USD'))}</text>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" width="100%" role="img" aria-label="Distribution of one-day P&L">${bars}<line x1="${X(0)}" x2="${X(0)}" y1="8" y2="${Hh - B}" stroke="var(--mut)" stroke-width="1"/>${ml}${ticks}</svg>`; }

/* ---------- the page ---------- */
const pv = (x, d = 2) => (isFinite(x) ? x.toFixed(d) : '—');
M.var = {
  title: 'VaR and ES',
  html: () => `<div class="head2"><div><h2>VaR and expected shortfall</h2><p class="lede">Full-revaluation historical simulation: on every past day in the window, each currency's curves are rebuilt from that day's moves and every trade is repriced, options included. Losses are in USD, with implied-vol moves (proxied) and FX translation of non-USD value kept apart. The stressed figures replay the worst year in the history for today's book.</p></div><div class="kpis" id="va-kpi"></div></div>
  <div class="row"><button type="button" class="b" id="va-run">Run VaR</button><button type="button" class="b g" id="va-ck">Check file for Python</button>${fSel('va-w', 'Window', [['250', '1 year'], ['500', '2 years'], ['1250', '5 years']], String(varOpt().win))}${fSel('va-v', 'Implied vols', Object.entries(VOLM), varOpt().vol)}${fSel('va-f', 'FX translation', [['on', 'Included'], ['off', 'Left out']], varOpt().fx)}<span id="va-prog" class="note"></span></div>
  <div class="two"><div><h3>One-day P&L of today's book on each day in the window</h3><div class="fig sm" id="va-hist"></div><div class="legend"><span><i style="background:var(--dn)"></i>Tail beyond VaR 99%</span><span><i style="background:var(--pr)"></i>Other days</span></div></div>
  <div><h3>Where the risk is</h3><div class="scroll"><table class="stack" id="va-cls"></table></div><p class="note" id="va-cn"></p></div></div>
  <h3>By currency</h3><div class="scroll"><table class="stack" id="va-ccy"></table></div>
  <h3>By trade (expected-shortfall contribution, largest first)</h3><div class="scroll"><table class="stack" id="va-tr"></table></div>
  <h3 id="va-h">Backtest: each day's P&L against VaR from the 250 days before it</h3><div class="fig" id="va-fig"></div><div class="legend" id="va-lg"></div>
  <h3>Ten worst days in the window</h3><div class="scroll"><table class="stack" id="va-w10"></table></div>
  <h3>Backtest statistics</h3><div class="scroll"><table class="stack" id="va-bt"></table></div>
  <h3>Method and coverage</h3><div class="scroll"><table class="stack" id="va-m"></table></div><p class="note" id="va-n"></p>
  <div class="card" id="va-inr"><h3>Load a rate history for a currency without one</h3><p class="note">INR has no free daily history the desk may download for you. Download the MIBOR-OIS rates from <a href="https://www.fbil.org.in/" target="_blank" rel="noopener noreferrer">FBIL</a> (the benchmark administrator; for your own use, since FBIL does not allow commercial use of its website data without written permission), then paste the rows or choose the file. Either layout works: Date, 1M, 3M, … per row, or Date, Tenor, Rate per tenor. Day-first dates are read correctly.</p>
  <div class="row">${fSel('va-ic', 'Currency', Object.keys(D.markets).map(c => [c, c]), 'INR')}<input type="file" id="va-if" accept=".csv,.txt,.tsv"><button type="button" class="b" id="va-ig">Use this history</button><button type="button" class="b g" id="va-ix">Remove</button></div>
  <textarea id="va-it" rows="5" placeholder="Date,Tenor,Rate&#10;02-12-2026,1M,5.83&#10;02-12-2026,1Y,6.42"></textarea><p class="note" id="va-im"></p></div>`,
  init() {
    $('va-run').addEventListener('click', () => { VARR = null; varFull('va-prog', () => { this.paint(); try { M.limits.paint(); } catch (e) { /* not drawn */ } }); });
    const cfg = () => { D.varCfg = { win: +V('va-w') || 500, vol: $('va-v').value, fx: $('va-f').value }; dsave(); };
    ['va-w', 'va-v', 'va-f'].forEach(id => $(id).addEventListener('change', () => { cfg(); VARR = null; varFull('va-prog', () => { this.paint(); try { M.limits.paint(); } catch (e) { /* not drawn */ } }); }));
    $('va-ck').addEventListener('click', () => varCheckFile('va-prog'));
    $('va-if').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { $('va-it').value = String(rd.result || ''); }; rd.readAsText(f); });
    $('va-ig').addEventListener('click', () => { const c = $('va-ic').value, t = $('va-it').value.trim(); if (!t) return;
      try { const h = R.parseHistory(t), cols = h.cols.filter(x => isFinite(R.tenY(x))); if (!cols.length) throw new Error('no tenor columns (1M, 2Y …) found');
        const rows = h.dates.map((d, k) => [E.iso(d), ...cols.map(x => { const v = h.X[k][h.cols.indexOf(x)]; return isFinite(v) ? v : ''; })]).slice(-1500);
        D.hist[c] = ['Date,' + cols.join(','), ...rows.map(r => r.join(','))].join('\n'); dsave(); VST.sc = null; VARR = null;
        $('va-im').textContent = `${rows.length} days of ${c} history from ${rows[0][0]} to ${rows[rows.length - 1][0]}, tenors ${cols.join(', ')}. Run VaR to include it.`; ['rv', 'volrv', 'signals', 'playbook'].forEach(k => dirty.add(k)); }
      catch (e) { $('va-im').innerHTML = `<span class="err">${esc(e.message)}</span>`; } });
    $('va-ix').addEventListener('click', () => { const c = $('va-ic').value; if (D.hist && D.hist[c]) { delete D.hist[c]; dsave(); VST.sc = null; VARR = null; $('va-im').textContent = `${c} history removed.`; } });
    histFetch(); },
  run() { if (VARR && !VARR.error && VARR.key === varKey(varOpt())) { this.paint(); return; }
    /* a full run reprices every trade on about 1,500 past days, so it starts on request (or from the end-of-day close and the daily pack) */
    const L = D.varLog && D.varLog[D.val]; $('va-kpi').innerHTML = L ? [kpi('VaR 99%, 1 day', short(L.var99, 'USD'), 'm', `last run ${esc(String(L.at).slice(0, 16).replace('T', ' '))} UTC`), kpi('ES 97.5%, 1 day', short(L.es975, 'USD'), 'm', 'last run'), kpi('VaR 99%, 10 days', short(L.var99x10, 'USD'), 'm', 'last run'), kpi('Stressed VaR 99%, 1 day', short(L.svar99, 'USD'), 'm', 'last run')].join('') : '';
    if (!VST.busy) $('va-prog').textContent = `Press Run VaR: every trade is repriced on about ${((varOpt().win * 2 + 500) / 100).toFixed(0)}00 past days, on ${VW.n} background worker${VW.n > 1 ? 's' : ''} in this browser.${L ? ' Figures above are from the last run for this valuation date.' : ''}`; },
  paint() { const r = VARR; if (!r) return; if (r.error) { $('va-kpi').innerHTML = ''; $('va-n').textContent = r.error; return; }
    const U = v => short(v, 'USD');
    $('va-kpi').innerHTML = [kpi('VaR 99%, 1 day', U(r.var99), 'm', `full revaluation, ${r.n} days to ${esc(E.fmtD(E.parseDate(r.last)))}`), kpi('ES 97.5%, 1 day', U(r.es975), 'm', 'average of the worst 2.5%'),
      kpi('VaR 99%, 10 days', U(r.var99x10), 'm', `overlapping 10-day moves (√10 rule: ${U(r.sqrt10)})`), kpi('Stressed VaR 99%, 1 day', U(r.svar99), 'm', `${esc(E.fmtD(E.parseDate(r.sFrom)))} to ${esc(E.fmtD(E.parseDate(r.sTo)))}`),
      kpi('Backtest exceptions', `${r.ex} of ${r.btS.n250}`, r.zone === 'green' ? 'n' : r.zone === 'amber' ? 'w' : 'm', `${r.zone} zone`)].join('');
    varHist($('va-hist'), r.pnl.map(p => p[1]), [{ v: r.var99, l: `VaR 99% ${U(r.var99)}`, c: 'var(--dn)' }, { v: r.es975, l: `ES 97.5% ${U(r.es975)}`, c: 'var(--warn)' }]);
    const nm = { rates: 'Rates (curves rebuilt, vols held)', vol: 'Implied vols (proxy)', fx: 'FX translation of non-USD value' };
    table('va-cls', ['Risk', 'ES contribution', 'Own VaR 99%'], [...r.cls.map(c => [esc(nm[c.k]), U(c.es), U(c.var99)]), ['<b>Total</b>', `<b>${U(r.es975)}</b>`, `<b>${U(r.var99)}</b>`], ['Delta-only VaR on the same days', '—', U(r.lin.var99)]], 'stack');
    $('va-cn').textContent = `Contributions add up to ES. The gap between full revaluation (${U(r.var99)}) and the delta-only figure (${U(r.lin.var99)}) is the book's convexity and vol exposure on the worst days.`;
    table('va-ccy', ['Currency', 'DV01 (USD per bp)', 'Own VaR 99%', 'Own ES 97.5%', 'ES contribution', 'Days with a rate move', 'History'], r.byCcy.map(b => { const cv = r.cover.find(x => x.c === b.c);
      return [esc(b.c), U(b.dv01), cv.missing ? '<span class="pill dn">no history</span>' : U(b.var99), cv.missing ? '—' : U(b.es975), U(b.es), cv.missing ? '0' : `${b.n} of ${r.n}`, cv.missing ? `None loaded: ${esc(b.c)} rate risk is not in VaR (load it below)` : `<span>${cv.sets.map(s => `${esc(s.name)} (${linkTo(s.url, s.own ? 'yours' : 'source') || esc(s.src || '')}, to ${esc(s.last)})`).join('; ')}</span>`]; }), 'stack');
    table('va-tr', ['Trade', 'Currency', 'ES contribution', 'Own VaR 99%'], r.byTrade.slice().sort((a, b) => b.es - a.es).map(t => [esc(`${t.id} · ${t.label}`), esc(t.ccy), `<span class="${t.es > 0 ? 'pm' : 'pn'}">${U(t.es)}</span>`, U(t.var99)]), 'stack');
    plot($('va-fig'), { label: 'Hypothetical daily P&L, USD', series: [{ pts: r.bt.map(b => [E.parseDate(b.d), -b.v]), c: 'var(--dn)', main: true }, { pts: r.bt.filter(b => !b.ex).map(b => [E.parseDate(b.d), b.p]), c: 'var(--pr)', dots: true }, { pts: r.bt.filter(b => b.ex).map(b => [E.parseDate(b.d), b.p]), c: 'var(--warn)', dots: true }],
      xf: t => E.fmtD(t).slice(0, -5), yf: y => short(y, 'USD'), ml: 66 });
    $('va-lg').innerHTML = `<span><i style="background:var(--pr)"></i>Daily P&L of today's book</span><span><i style="background:var(--warn)"></i>Exception: loss beyond VaR</span><span><i style="background:var(--dn)"></i>Minus VaR 99% from the prior 250 days</span>`;
    table('va-w10', ['Date', 'P&L (USD)', 'By currency', 'Rates / vols / FX'], r.worst.map(w => [esc(E.fmtD(E.parseDate(w.d))), `<span class="pm">${U(w.p)}</span>`, esc(Object.entries(w.parts).filter(([, v]) => Math.abs(v) >= 0.5).map(([c, v]) => `${c} ${U(v)}`).join(', ')), esc(`${U(w.cls.rates)} / ${U(w.cls.vol)} / ${U(w.cls.fx)}`)]), 'stack');
    const b = r.btS, pz = p => (isFinite(p) ? (p < 0.05 ? `<span class="pill dn">${p.toFixed(3)}</span>` : p.toFixed(3)) : '—');
    table('va-bt', ['Test', 'Result'], [['Exceptions, last 250 days (Basel traffic light)', `${b.x250} of ${b.n250}: ${b.zone}`], ['Exceptions, whole backtest', `${b.x} of ${b.T} (expected ${(b.T * 0.01).toFixed(1)})`],
      ['Kupiec unconditional coverage, p-value', pz(b.kupiec.p)], ['Christoffersen independence, p-value', pz(b.ind.p)], ['Conditional coverage (both), p-value', pz(b.cc.p)],
      ['What this tests', 'Today\'s book against past days, so it checks the model\'s tails, not your trading. Locked closes give the real P&L backtest.']], 'stack');
    const lk = Object.values(D.eod || {}).filter(x => x && isFinite(x.pnl)).sort((a, c) => (a.date < c.date ? -1 : 1)); let real = 'needs locked closes with a VaR';
    if (lk.length > 1) { let ex = 0, n = 0; for (let k = 1; k < lk.length; k++) { const v = lk[k - 1].var99; if (isFinite(v) && v > 0) { n++; if (lk[k].pnl < -v) ex++; } } real = n ? `${ex} exceptions in ${n} locked closes` : real; }
    $('va-bt').insertAdjacentHTML('beforeend', `<tr><td>Real P&L against the previous close's VaR</td><td>${esc(real)}</td></tr>`);
    const pr = r.cover.flatMap(c => c.curves.filter(v => v.proxy || (v.role !== 'govt' && v.prim === 'govt')).map(v => `${c.c} ${v.id}`)), volTxt = VOLM[r.vol] || r.vol;
    table('va-m', ['Item', 'Treatment'], [['Scenarios', `${r.n} one-day moves (${esc(r.first)} to ${esc(r.last)}); ${r.n10} overlapping 10-day moves; stressed: ${r.sN} days, ${esc(r.sFrom)} to ${esc(r.sTo)}, picked as the 250-day window since the history starts with the largest 99% VaR for today's book (screened with sensitivities, then fully revalued)`],
      ['Revaluation', `Every curve rebuilt from shifted quotes and every trade repriced; ${r.workers ? `${r.workers} background workers` : 'page thread'}, ${(r.ms / 1000).toFixed(1)} s`],
      ['Curve moves', 'Each quote moves by the history\'s change at its maturity (linear between tenors, flat beyond the ends). Beyond the last tenor of a swap history on a given day, its last change plus the government curve\'s change in slope'],
      ['Swap-spread and basis risk', pr.length ? `Proxied by government yields (no free daily swap history): ${esc(pr.join(', '))}. Spread and basis moves between these curves are not in VaR; see Stress and scenarios` : 'All swap curves have their own history'],
      ['Implied vols', `${esc(volTxt)}. No free daily history of swaption vols exists, so the cube moves by the change in realized volatility of the currency's 10-year rate. Vega is in the "Implied vols" line`],
      ['FX', r.opt.fx === 'off' ? 'Left out' : `Non-USD values translated at each day's FX move (FRED H.10${r.fxEnd ? `, to ${esc(r.fxEnd)}; later days carry no FX move` : ''})`],
      ['History', esc(r.cover.filter(c => c.sets.length).map(c => `${c.c}: ${c.sets.map(s => `${s.name} ${s.first} to ${s.last}`).join('; ')}`).join(' · ')) + '. Where a swap history is shorter than the stressed window (GBP OIS starts in 2009, its long end in 2016), that currency\'s swap curve follows its government curve on the earlier days'],
      ['Holidays', 'One business-day calendar across markets; a market shut on a day shows no move, and its next open day carries the whole move'],
      ['Not in VaR', 'Carry and theta over the day, new trades, and rate moves of a currency with no history'], ['Quantiles', 'VaR is the k-th worst loss with k = ⌈n × 1%⌉; ES is the exact average of the worst n × 2.5% outcomes']], 'stack');
    $('va-n').textContent = r.bad.length ? `Pricing failed in some scenarios for ${r.bad.join(', ')}; those trades count as unchanged there.` : `Sources: ${r.src}.`; }
};
/* what-if: reprice a ticket on the same days as today's full VaR and add its P&L to the book's, day by day */
function varWhatIf(t, cb) { const P = VST.sc, o = varOpt();
  if (!P || !VARR || !VARR.full || VARR.key !== varKey(o) || !P.map[t.ccy]) return;
  let p0; try { const v = R.value([t], R.env(D.markets, P.val, { fixings: D.fixings, only: [t.ccy] })); p0 = v.byId[t.id]; } catch (e) { cb({ err: e.message }); return; }
  if (!p0 || !isFinite(p0.pv)) { cb({ err: 'the ticket does not price' }); return; }
  const sig = p0.sigma ? { [t.id]: p0.sigma } : {}, B = 25, jobs = []; for (let a = 0; a < P.s1.length; a += B) jobs.push(a);
  Promise.all(jobs.map(a => VW.call({ book: [t], markets: D.markets, val: P.val, fixings: D.fixings, ccys: [t.ccy], sig, volOn: P.vo.vol, hol: D.hol, scen: P.s1.slice(a, a + B).map(s => ({ S: s.S, vol: s.vol })) })))
    .then(parts => { const res = parts.flat(), tk = P.s1.map((s, k) => R.varPnl([t], D.markets, { [t.id]: p0.pv }, s, res[k], { fxOn: o.fx !== 'off' }).tot);
      const comb = VARR.pnl.map((p, k) => p[1] + (tk[k] || 0)); cb({ v0: VARR.var99, v1: R.varTail(comb, 0.99).var, n: comb.length }); })
    .catch(e => cb({ err: e.message || String(e) })); }
setTimeout(() => { try { fixFetch(); } catch (e) { /* offline */ } }, 300);
setTimeout(() => { try { histFetch(); } catch (e) { /* offline */ } }, 1500);

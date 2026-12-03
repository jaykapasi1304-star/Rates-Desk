/* Rates Desk engine, part 3: trade pricers, portfolio valuation, risk, scenarios, P&L explain, hedges, limits */
(function (root) {
'use strict';
const E = root.RL, RD = root.RD;
const { bach, ncdf, yf, iso, parseDate } = E;
const TYPES = { swap: 'Swap (OIS or vs term index)', fra: 'FRA (forward rate agreement)', swaption: 'European swaption', bermudan: 'Bermudan swaption', cap: 'Cap / floor', cms: 'CMS leg (swap, cap, floor)', fut: 'Rate future', bond: 'Government bond', callable: 'Callable fixed-rate note', cmsso: 'CMS spread option (curve cap / floor)' };
const OPTION_TYPES = new Set(['swaption', 'bermudan', 'cms', 'callable', 'cmsso']);

/* ---------- environment: one built market and one vol cube per currency ---------- */
function env(markets, val, opt = {}) { // opt: {shift(ccy, curveId, qi, q, years), volBump(ccy) -> bump, warm: env}
  const out = { val, mk: markets, mkts: {}, cubes: {}, fixings: opt.fixings || {} };
  for (const ccy of Object.keys(markets)) {
    if (opt.only && !opt.only.includes(ccy)) continue;
    const mk = markets[ccy], sh = opt.shift ? (cid, qi, q, yrs) => opt.shift(ccy, cid, qi, q, yrs) : null;
    out.mkts[ccy] = RD.build(mk, val, { shift: sh, warm: opt.warm && opt.warm.mkts[ccy], interp: opt.interp && opt.interp[ccy] });
    out.cubes[ccy] = RD.makeCube(mk.vol, opt.volBump ? opt.volBump(ccy) : null);
  }
  return out; }

/* ---------- trade date resolution: schedules are fixed at trade date, so they do not roll with the valuation date ---------- */
function resolve(tr, mk) {
  const cal = mk.cal, td = parseDate(tr.tradeDate || RD.VAL0), idx = tr.index || 'OIS', spot = idx !== 'OIS' && RD.termIdx(mk, idx) ? RD.termIdx(mk, idx).spotLag : mk.ois.spotLag;
  const sp = RD.addBD(td, spot, cal); let start = sp;
  if (tr.startDate) start = parseDate(tr.startDate); else if (tr.start && tr.start !== 'spot' && RD.tenor(tr.start)) start = RD.adj(RD.addTU(sp, RD.tenor(tr.start)), 'MF', cal);
  return { td, sp, start, cal, idx, spot }; }

/* ---------- FRA (2021 ISDA Definitions §4.7): settled on the period start with the FRA Amount discounted at the floating rate itself (FRA Discounting,
   §4.7.2), or as the difference of two bill prices (FRA Yield Discounting, §4.7.5, the AUD and NZD convention). Start and end are months from spot. When
   the period differs from the index's own tenor, the rate is the §6.10 Interpolated Rate unless the trade says to use the index over the period. ---------- */
function fraDates(tr, mk) { const ti = RD.termIdx(mk, tr.index); if (!ti) throw new Error(`FRAs need a term-rate index (e.g. EURIBOR); ${mk.ccy} has ${tr.index || 'none'}`);
  const cal = mk.cal, td = parseDate(tr.tradeDate || RD.VAL0), sp = RD.addBD(td, ti.spotLag, cal), mo = x => { const T = RD.tenor(x); if (!T || !['M', 'Y'].includes(T.u)) throw new Error('FRA start and end must be in months or years, e.g. 3M and 9M'); return T.u === 'Y' ? 12 * T.n : T.n; };
  const a = mo(tr.start), b = mo(tr.end); if (!(b > a)) throw new Error('FRA end must be after its start');
  const S = RD.adj(E.addMonths(sp, a, false), 'MF', cal), Ep = RD.adj(E.addMonths(S, b - a, false), 'MF', cal); // the period runs from the start for (end − start) months
  return { ti, a, b, S, E: Ep, fix: RD.addBD(S, -ti.spotLag, cal), tau: yf(ti.dc, S, Ep), nd: Ep - S, matches: b - a === ti.months }; }
function fraRate(mkt, tr, f, fixings, notes) {
  if (f.matches || tr.interp === false) { if (!f.matches && notes) notes.add(`${f.b - f.a}-month period on the ${f.ti.months}-month index: the index rate over the FRA dates, without interpolation`);
    if (f.fix < mkt.val) return { rate: RD.termFixing(mkt, tr.index, f.fix, fixings, notes), how: f.ti.name + ' fixing' };
    const c = mkt.proj(tr.index); return { rate: (c.dfD(f.S) / c.dfD(f.E) - 1) / f.tau, how: f.ti.name }; }
  return RD.interpRate(mkt, f.S, f.E, f.fix, fixings, notes, 'MF'); }
const fraUnit = (R, K, f, yld) => yld ? 1 / (1 + K * f.nd / 365) - 1 / (1 + R * f.nd / 365) : (R - K) * f.tau / (1 + R * f.tau);

/* ---------- single-trade pricer: returns PV in trade currency ---------- */
function price(tr, ev, opt = {}) {
  const ccy = tr.ccy, mk = ev.mk[ccy], mkt = ev.mkts[ccy], cube = ev.cubes[ccy], val = ev.val, notes = new Set(), N = +tr.notional || 0;
  if (!mkt) throw new Error('no market for ' + ccy);
  if (tr.status === 'terminated') return { pv: 0, terminated: true, notes: [`terminated ${tr.termDate || ''}`.trim()], ccy };
  const r = resolve(tr, mk);
  let res;
  switch (tr.type) {
    case 'swap': {
      const uEnd = tr.endDate ? parseDate(tr.endDate) : RD.addTU(r.start, RD.tenor(tr.tenor)), def = RD.swapDef(mk, r.start, uEnd, r.idx, tr.conv);
      if (r.idx !== 'OIS' && !mkt.curves[(RD.termIdx(mk, r.idx) || {}).curve]) throw new Error(`no ${r.idx} curve in ${ccy}`);
      const sv = RD.swapValue(mkt, def, tr.K / 100, (tr.spreadBp || 0) / 1e4, ev.fixings, notes), sg = tr.payFixed ? 1 : -1;
      res = { pv: sg * N * sv.pv, par: sv.par, annuity: sv.A, dv01: sg * N * sv.A * 1e-4, start: r.start, end: def.fix[def.fix.length - 1].e, conv: def.conv, matured: Math.max(def.flt[def.flt.length - 1].pay, def.fix[def.fix.length - 1].pay) <= val,
        legs: opt.detail ? cashflows(mkt, def, tr, ev.fixings) : null };
      break; }
    case 'swaption': {
      const exp = RD.adj(RD.addTU(r.td, RD.tenor(tr.expiry)), 'MF', r.cal);
      const s = RD.swaptionPV(mkt, cube, { index: r.idx, expDate: exp, tenor: tr.tenor, K: tr.K === 'ATM' ? NaN : +tr.K, payer: tr.payer, notional: N, long: tr.long !== false, volBp: tr.volBp, settle: tr.settle, conv: tr.conv, tsrA: tr.tsrA });
      if (!s.expired && s.settle === 'ccp') notes.add('Collateralized Cash Price: the cash amount is the OIS-discounted value of the underlying swap, so it is worth the same as physical settlement');
      res = s.expired ? { pv: 0, expired: true } : { pv: s.pv, F: s.F, K: s.K, volBp: s.vol * 1e4, T: s.T, annuity: s.A, delta: s.delta, vega: s.vega, exp: s.exp, pts: [[s.T, s.L]],
        settle: s.settle, physical: s.physical, market: s.market, Acash: s.Acash, cashConvexity: s.cashConvexity };
      break; }
    case 'bermudan': {
      const b = RD.bermudan(mkt, cube, { index: r.idx, startDate: r.sp, firstEx: tr.firstEx, tenor: tr.tenor, K: tr.K, payer: tr.payer, notional: N, long: tr.long !== false, a: tr.a ?? 0.03, sigma: tr.sigma, sigmaGuess: opt.sigmaGuess, steps: tr.steps, method: tr.steps ? 'tree' : 'pde' });
      res = { pv: b.pv, sigma: b.sigma, a: b.a, maxEuro: b.maxEuro, switchVal: b.switchVal, co: b.co, steps: b.steps, method: b.method || 'tree', pts: b.co.map(e => [e.t, e.L]) };
      break; }
    case 'cap': {
      const uEnd = RD.addTU(r.start, RD.tenor(tr.tenor)), fm = tr.freqMonths || (r.idx === 'OIS' ? 3 : RD.termIdx(mk, r.idx).months);
      const per = RD.sched(r.start, uEnd, fm, 'MF', r.cal, r.idx === 'OIS' ? mk.ois.payLag : 0), dc = r.idx === 'OIS' ? mk.ois.dc : RD.termIdx(mk, r.idx).dc;
      const def = { kind: r.idx === 'OIS' ? 'ois' : 'term', index: r.idx, fltDC: dc, flt: per.map(p => ({ ...p, a: yf(dc, p.s, p.e), fix: RD.addBD(p.s, -r.spot, r.cal) })) };
      const proj = mkt.proj(r.idx), K = tr.K / 100, cp = tr.isCap ? 1 : -1, vol = (tr.volBp || 100) / 1e4, sg = tr.long === false ? -1 : 1, rows = [];
      let pv = 0;
      def.flt.forEach(p => { if (p.pay <= val) return;
        /* compounded in arrears: the variance decays to zero at the last fixing date (the business day before the period end), when the
           last overnight rate in the period is set; QuantLib's BlackCompoundingOvernightIndexedCouponPricer uses the same date */
        const F = RD.fltAmount(mkt, def, p, proj, ev.fixings, notes) / p.a, Ts = (p.s - val) / 365, Te = ((def.kind === 'ois' ? RD.addBD(p.e, -1, r.cal) : p.e) - val) / 365;
        const Tv = def.kind === 'ois' ? (Ts >= 0 ? Ts + (Te - Ts) / 3 : Te ** 3 / (3 * (Te - Ts) ** 2)) : Math.max((p.fix - val) / 365, 0);
        const u = bach(F, K, vol, Tv, cp), v = sg * N * p.a * mkt.disc.dfD(p.pay) * u; pv += v; rows.push({ s: p.s, e: p.e, pay: p.pay, a: p.a, F, Tv, pv: v }); });
      res = { pv, rows, volBp: tr.volBp || 100, matured: !rows.length };
      break; }
    case 'cms': {
      const c = RD.cmsLeg(mkt, cube, { index: tr.index, startDate: r.start, tenor: tr.tenor, cmsTenor: tr.cmsTenor, freqMonths: tr.freqMonths, leg: tr.leg, K: tr.K, notional: N, long: tr.long !== false, a: tr.a });
      res = { pv: c.pv, rows: c.rows, pts: c.rows.filter(x => x.Tf > 0).map(x => [x.Tf, RD.tenorYears(RD.tenor(tr.cmsTenor))]) };
      break; }
    case 'callable': { // holder value: straight note at OIS + OAS less the issuer's call (Hull–White, σ(t) fitted to co-terminal receivers at the coupon)
      const c = RD.callablePV(mkt, cube, { ...tr, startDate: r.start, notional: N });
      res = c.matured ? { pv: 0, matured: true } : { pv: c.pv, straight: c.straight, option: c.option, oasBp: tr.oasBp || 0, sig: c.sig, a: c.a, co: c.co.map(q => ({ t: q.T, L: q.L, mkt: q.price, F: q.F })), pts: c.pts };
      break; }
    case 'cmsso': { // CMS spread cap / floor: each CMS rate normal around its convexity-adjusted forward, correlation from the trade (default 0.8)
      const c = RD.cmsSpreadNormal(mkt, cube, { ...tr, startDate: r.start, notional: N });
      res = { pv: c.pv, rows: c.rows, rho: c.rho, pts: c.pts };
      break; }
    case 'fra': {
      const f = fraDates(tr, mk); if (!mkt.curves[f.ti.curve] && f.fix >= val) throw new Error(`no ${tr.index} curve in ${ccy}`);
      if (f.S <= val) { res = { pv: 0, expired: true, S: f.S, E: f.E }; notes.add('settled on ' + iso(f.S)); break; }
      const yld = tr.settle === 'yield', K = isFinite(+tr.K) && tr.K !== '' ? tr.K / 100 : NaN, rr = fraRate(mkt, tr, f, ev.fixings, notes), R = rr.rate, sg = tr.payFixed ? 1 : -1, df = mkt.disc.dfD(f.S);
      const Kx = isFinite(K) ? K : R, unit = fraUnit(R, Kx, f, yld), dR = yld ? (f.nd / 365) / (1 + R * f.nd / 365) ** 2 : f.tau * (1 + Kx * f.tau) / (1 + R * f.tau) ** 2;
      res = { pv: sg * N * unit * df, par: R, R, K: Kx, tau: f.tau, S: f.S, E: f.E, fixDate: f.fix, known: f.fix < val, how: rr.how, dv01: sg * N * dR * df * 1e-4, settle: yld ? 'yield' : 'fra',
        legs: opt.detail ? [{ leg: 'FRA', s: f.S, e: f.E, pay: f.S, a: f.tau, rate: R, df, amt: sg * N * unit, pv: sg * N * unit * df, known: f.fix < val }] : null };
      break; }
    case 'fut': {
      const fs = mk.fut; if (!fs) throw new Error('no futures convention for ' + ccy);
      const k = RD.parseContract(tr.contract, val); if (!k) throw new Error('bad contract code ' + tr.contract);
      const s = RD.adj(RD.imm(k.y, k.m), 'F', r.cal), em = k.m + fs.months, e = RD.adj(RD.imm(k.y + Math.floor((em - 1) / 12), ((em - 1) % 12) + 1), 'F', r.cal);
      if (s <= val) notes.add('reference period has started: priced on the projected forward only');
      const fwd = mkt.disc.fwdS(Math.max(s, val), e, fs.dc), ca = RD.hwConvexity(Math.max((s - val) / 365, 0), (e - val) / 365, fs.caA ?? 0.03, (fs.caSigmaBp ?? 100) / 1e4);
      const px = 100 - 100 * (fwd + ca), pv = (tr.qty || 0) * (px - tr.px) * 100 * fs.bpValue;
      res = { pv, px, fwd, ca, dv01: -(tr.qty || 0) * fs.bpValue, label: k.label, exchange: true };
      break; }
    case 'bond': {
      const b = mk.bond, crv = mkt.curves[tr.curve || (mk.curves.find(c => c.role === 'govt') || {}).id]; if (!crv) throw new Error('no government curve for ' + ccy);
      const mat = parseDate(tr.maturity), settle = RD.addBD(val, b.settleLag, r.cal), z = (tr.zBp || 0) / 1e4, c0 = crv.curve;
      const dfz = d => c0.dfD(d) * Math.exp(-z * (d - val) / 365), cpn = tr.cpn / 100 * b.months / 12;
      const dates = []; for (let k = 0; ; k++) { const d = E.addMonths(mat, -b.months * k, false); if (d <= settle) { dates.unshift(d); break; } dates.unshift(d); }
      const prev = dates[0], next = dates[1], accFrac = b.dc === 'ACT/ACT ICMA' ? (settle - prev) / (next - prev) : yf(b.dc, prev, settle) * 12 / b.months;
      const cfs = dates.slice(1).map((d, i, a) => ({ d, pay: RD.adj(d, 'F', r.cal), amt: cpn + (i === a.length - 1 ? 1 : 0) }));
      const dirty = cfs.reduce((s, x) => s + x.amt * dfz(x.pay), 0) / dfz(settle), acc = cpn * accFrac, face = tr.face || 0;
      const pv = face * cfs.reduce((s, x) => s + x.amt * dfz(x.pay), 0);
      res = { pv, clean: (dirty - acc) * 100, dirty: dirty * 100, accrued: acc * 100, settle, curve: crv.def.id, cfs: opt.detail ? cfs : null, matured: mat <= val };
      break; }
    default: throw new Error('unknown trade type ' + tr.type);
  }
  res.notes = [...notes]; res.ccy = ccy; return res; }

function cashflows(mkt, def, tr, fixings) { // §4.8.2 rounding of amounts when the trade asks for ISDA rounding
  const proj = mkt.proj(def.index), val = mkt.val, N = +tr.notional, sg = tr.payFixed ? 1 : -1, out = [], C = def.conv || {}, ra = x => C.round ? RD.roundAmt(x) : x;
  def.fix.forEach(p => { if (p.pay > val) out.push({ leg: 'Fixed', s: p.s, e: p.e, pay: p.pay, a: p.a, rate: tr.K / 100, df: mkt.disc.dfD(p.pay), amt: ra(-sg * N * p.a * tr.K / 100) }); });
  def.flt.forEach(p => { if (p.pay > val) { let am, ob = null;
    if (def.kind === 'ois' && !RD.isPlain(def.conv)) { ob = RD.onPeriod(mkt, def, p, proj, fixings, null); am = ob.amount; } else am = RD.fltAmount(mkt, def, p, proj, fixings, null);
    am += p.a * (tr.spreadBp || 0) / 1e4;
    out.push({ leg: 'Float', s: p.s, e: p.e, pay: p.pay, a: p.a, rate: am / p.a, df: mkt.disc.dfD(p.pay), amt: ra(sg * N * am), obs: ob && C.on === 'shift' ? [ob.obsStart, ob.obsEnd] : null, known: ob ? ob.fixed : (def.kind === 'ois' ? p.e <= val : p.fix < val), interp: def.kind === 'term' && p.stub && C.stub === 'interp' }); } });
  out.forEach(x => { x.pv = x.amt * x.df; }); return out.sort((a, b) => a.pay - b.pay || (a.leg < b.leg ? -1 : 1)); }

/* ---------- portfolio ---------- */
function value(book, ev, opt = {}) {
  const rows = [], tot = {}; let usd = 0;
  for (const tr of book) { if (opt.ccy && tr.ccy !== opt.ccy) continue; if (opt.filter && !opt.filter(tr)) continue;
    let r; try { r = price(tr, ev, opt); } catch (e) { r = { pv: NaN, error: e.message || String(e), notes: [] }; }
    const fx = ev.mk[tr.ccy] ? ev.mk[tr.ccy].fx : 1; r.pvUSD = r.pv / fx; r.id = tr.id; rows.push(r);
    if (isFinite(r.pv)) { tot[tr.ccy] = (tot[tr.ccy] || 0) + r.pv; usd += r.pvUSD; } }
  return { rows, tot, usd, byId: Object.fromEntries(rows.map(r => [r.id, r])) }; }

/* ---------- risk: bucketed par delta (bump and rebuild), vega by ATM cell, gamma, theta ---------- */
function cellsFor(cube, pts) { const cells = new Set(), cfg = cube.cfg, ex = cube.ex, te = cube.te;
  const near = (xs, x) => { if (x <= xs[0]) return [0]; if (x >= xs[xs.length - 1]) return [xs.length - 1]; let i = 1; while (xs[i] < x) i++; return [i - 1, i]; };
  (pts || []).forEach(([T, L]) => near(ex, T).forEach(i => near(te, L).forEach(j => cells.add(i + '|' + j)))); void cfg; return [...cells].map(s => s.split('|').map(Number)); }
function tradeCurves(tr, mk) { if (tr.type === 'bond') return [tr.curve || (mk.curves.find(c => c.role === 'govt') || {}).id];
  const ois = (mk.curves.find(c => c.role === 'ois') || {}).id, ti = tr.index && tr.index !== 'OIS' ? RD.termIdx(mk, tr.index) : null, idx = ti ? ti.curve : null;
  const cms = tr.type === 'cms' && !tr.index && mk.terms && mk.terms.E6M && mk.curves.some(c => c.id === 'E6M') ? 'E6M' : null;
  const T = tr.type === 'swap' && ti && !tr.endDate ? RD.tenor(tr.tenor) : null, stubby = ti && (tr.type === 'fra' || (tr.type === 'swap' && (tr.endDate || tr.startDate || !T || (RD.tenorMonths(T) % ti.months) !== 0)));
  const fam = stubby ? RD.termFamily(mk).map(t => t.curve).filter(id => mk.curves.some(c => c.id === id)) : [];
  return [...new Set([ois, idx, cms, ...fam].filter(Boolean))]; }
function affected(tr, mk, cid) { const deps = new Set(tradeCurves(tr, mk)); if (deps.has(cid)) return true;
  return mk.curves.some(c => deps.has(c.id) && (c.disc === cid || (c.quotes || []).some(q => q.vsCurve === cid))); }
function* riskGen(book, markets, val, opt = {}) {
  const base = env(markets, val, { fixings: opt.fixings }), pv0 = value(book, base), ccys = [...new Set(book.map(t => t.ccy))].filter(c => markets[c]);
  let done = 0; const total = ccys.reduce((s, c) => s + markets[c].curves.reduce((a, cv) => a + cv.quotes.filter(q => !q.off).length, 0) + 4, 0);
  yield { done, total };
  const out = { val, base, pv0, ccys, delta: {}, vega: {}, theta: {}, gamma: {}, capVega: {}, errors: [] };
  const sigG = {}; book.forEach(t => { if (t.type === 'bermudan' && pv0.byId[t.id] && pv0.byId[t.id].sigma) sigG[t.id] = pv0.byId[t.id].sigma; });
  const pvOf = (ev, filter) => { const v = {}; book.forEach(t => { if (filter && !filter(t)) return; if (!ev.mkts[t.ccy]) return; try { v[t.id] = price(t, ev, { sigmaGuess: sigG[t.id] }).pv; } catch (e) { v[t.id] = NaN; } }); return v; };
  for (const ccy of ccys) {
    const mk = markets[ccy], trades = book.filter(t => t.ccy === ccy), ids = trades.map(t => t.id), bmk = { [ccy]: mk };
    const b0 = { ...base, mk: markets, mkts: { [ccy]: base.mkts[ccy] }, cubes: { [ccy]: base.cubes[ccy] } };
    /* delta */
    const rows = [];
    for (const c of mk.curves) for (let qi = 0; qi < c.quotes.length; qi++) { const q = c.quotes[qi]; if (q.off) continue;
      const ev = env(bmk, val, { warm: b0, fixings: opt.fixings, shift: (cc, cid, i) => (cid === c.id && i === qi) ? 1 : 0 }); ev.mk = markets;
      const v = pvOf(ev, t => t.ccy === ccy && affected(t, mk, c.id)), by = {}; let s = 0; ids.forEach(id => { if (!(id in v)) return; const d = v[id] - pv0.byId[id].pv; if (isFinite(d)) { by[id] = d; s += d; } });
      rows.push({ curve: c.id, role: c.role, label: q.type === 'fut' ? q.contract : q.tenor, type: q.type, qi, years: RD.quoteYears(mk, val, q), dv01: s, by });
      done++; yield { done, total, stage: `delta ${ccy} ${c.id} ${q.tenor || q.contract}` }; }
    out.delta[ccy] = rows;
    /* vega by ATM cell for option trades */
    const cube = base.cubes[ccy], cells = new Map();
    trades.filter(t => OPTION_TYPES.has(t.type)).forEach(t => { const r = pv0.byId[t.id]; cellsFor(cube, r.pts).forEach(([i, j]) => { const k = i + '|' + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t.id); }); });
    const vg = cube.cfg.atm.map(r => r.map(() => 0)), vby = {}, vgT = {};
    for (const [k, tids] of cells) { const [i, j] = k.split('|').map(Number);
      const ev = { ...b0, cubes: { [ccy]: RD.makeCube(mk.vol, { i, j, bp: 1 }) } }; ev.mk = markets;
      tids.forEach(id => { const t = book.find(x => x.id === id); try { const d = price(t, ev, { sigmaGuess: sigG[id] }).pv - pv0.byId[id].pv; vg[i][j] += d; vby[id] = (vby[id] || 0) + d; (vgT[id] = vgT[id] || cube.cfg.atm.map(r => r.map(() => 0)))[i][j] += d; } catch (e) { out.errors.push(id + ': ' + e.message); } }); }
    done++; yield { done, total, stage: 'vega ' + ccy };
    out.vega[ccy] = { grid: vg, byTrade: vby, gridByTrade: vgT, total: vg.flat().reduce((a, b) => a + b, 0) };
    /* flat cap vega: +1 bp normal vol */
    const cv = {}; trades.filter(t => t.type === 'cap').forEach(t => { cv[t.id] = price({ ...t, volBp: (t.volBp || 100) + 1 }, b0).pv - pv0.byId[t.id].pv; }); out.capVega[ccy] = cv;
    /* gamma: parallel +/-10 bp on every quote of this currency */
    const par = bp => { const ev = env(bmk, val, { warm: b0, fixings: opt.fixings, shift: () => bp }); ev.mk = markets; return pvOf(ev, t => t.ccy === ccy); };
    const up = par(10), dn = par(-10), g = {}; ids.forEach(id => { g[id] = { up: up[id] - pv0.byId[id].pv, dn: dn[id] - pv0.byId[id].pv }; });
    out.gamma[ccy] = g; done += 2; yield { done, total, stage: 'gamma ' + ccy };
    /* theta: one business day later at unchanged quotes */
    const v1 = RD.addBD(val, 1, mk.cal), ev1 = env(bmk, v1, { fixings: opt.fixings }); ev1.mk = markets;
    const p1 = pvOf(ev1, t => t.ccy === ccy), th = {}; ids.forEach(id => { th[id] = p1[id] - pv0.byId[id].pv; }); out.theta[ccy] = { date: v1, byTrade: th };
    done++; yield { done, total, stage: 'theta ' + ccy };
  }
  return out; }
function runGen(g) { let r; while (!(r = g.next()).done); return r.value; }
const risk = (...a) => runGen(riskGen(...a));

/* ---------- scenarios (full revaluation) ---------- */
const SCEN = [
  { id: 'p+25', name: 'Parallel +25 bp', f: () => 25 }, { id: 'p-25', name: 'Parallel −25 bp', f: () => -25 },
  { id: 'p+100', name: 'Parallel +100 bp', f: () => 100 }, { id: 'p-100', name: 'Parallel −100 bp', f: () => -100 },
  { id: 'steep', name: 'Bear steepener (2Y +5, 10Y +25, 30Y +35)', f: y => y <= 2 ? 5 : y <= 10 ? 5 + (y - 2) * 2.5 : Math.min(25 + (y - 10) * 0.5, 35) },
  { id: 'flat', name: 'Bull flattener (2Y −5, 10Y −25, 30Y −35)', f: y => -(y <= 2 ? 5 : y <= 10 ? 5 + (y - 2) * 2.5 : Math.min(25 + (y - 10) * 0.5, 35)) },
  { id: 'hike', name: 'Front-end hike (≤1Y +25, fading to 0 at 5Y)', f: y => y <= 1 ? 25 : y >= 5 ? 0 : 25 * (5 - y) / 4 },
  { id: 'twist', name: 'Twist (2Y +20, 10Y 0, 30Y −15)', f: y => y <= 2 ? 20 : y <= 10 ? 20 * (10 - y) / 8 : -Math.min((y - 10) * 0.75, 15) },
  { id: 'vol+', name: 'Swaption vols +20% relative', vol: 0.2 }, { id: 'vol-', name: 'Swaption vols −20% relative', vol: -0.2 },
  /* spread and basis moves: VaR cannot see these where swap curves follow government yields for want of swap history (USD, EUR) */
  { id: 'usw+', name: 'USD swap spreads +10 bp (SOFR curve up, Treasuries unchanged)', f: (y, role, ccy) => (ccy === 'USD' && role !== 'govt' ? 10 : 0) },
  { id: 'usw-', name: 'USD swap spreads −10 bp (SOFR curve down, Treasuries unchanged)', f: (y, role, ccy) => (ccy === 'USD' && role !== 'govt' ? -10 : 0) },
  { id: 'esw+', name: 'EUR swap spreads +10 bp (€STR and EURIBOR curves up, Bunds unchanged)', f: (y, role, ccy) => (ccy === 'EUR' && role !== 'govt' ? 10 : 0) },
  { id: 'esw-', name: 'EUR swap spreads −10 bp (€STR and EURIBOR curves down, Bunds unchanged)', f: (y, role, ccy) => (ccy === 'EUR' && role !== 'govt' ? -10 : 0) },
  { id: 'basis', name: 'Term basis +5 bp (EURIBOR and other term-index curves over their OIS curve)', f: (y, role) => (role === 'term' ? 5 : 0) }
];
const roleOf = (markets, ccy, cid) => { const c = markets[ccy] && markets[ccy].curves.find(x => x.id === cid); return c ? c.role : ''; };
function* scenGen(book, markets, val, opt = {}) {
  const base = opt.base || value(book, env(markets, val, { fixings: opt.fixings })), out = [];
  for (const s of SCEN) { const ev = env(markets, val, { fixings: opt.fixings, shift: s.f ? (ccy, cid, qi, q, y) => s.f(y, roleOf(markets, ccy, cid), ccy) : null, volBump: s.vol ? () => ({ rel: s.vol }) : null });
    const v = value(book, ev), by = {}; let tot = 0; v.rows.forEach(r => { const d = r.pvUSD - base.byId[r.id].pvUSD; by[r.id] = d; if (isFinite(d)) tot += d; });
    out.push({ ...s, pnlUSD: tot, by }); yield { done: out.length, total: SCEN.length }; }
  return out; }
const scenarios = (...a) => runGen(scenGen(...a));

/* ---------- P&L explain between a saved snapshot (A) and the current market (B) ---------- */
function explain(book, A, B, opt = {}) { // A,B: {markets, val}
  const rA = opt.riskA || risk(book, A.markets, A.val, opt), vA = rA.pv0, evB = env(B.markets, B.val, { fixings: opt.fixings }), vB = value(book, evB);
  const evTh = env(A.markets, B.val, { fixings: opt.fixings }), vTh = value(book, evTh);
  const out = { byCcy: {}, totUSD: {} };
  const add = (k, x) => { out.totUSD[k] = (out.totUSD[k] || 0) + (isFinite(x) ? x : 0); };
  for (const ccy of rA.ccys) {
    const mA = A.markets[ccy], mB = B.markets[ccy]; if (!mB) continue; const fxA = mA.fx, fxB = mB.fx;
    const ids = book.filter(t => t.ccy === ccy).map(t => t.id), sum = o => ids.reduce((s, id) => s + (isFinite(o[id]) ? o[id] : 0), 0);
    const actual = sum(Object.fromEntries(ids.map(id => [id, vB.byId[id].pv - vA.byId[id].pv]))), theta = sum(Object.fromEntries(ids.map(id => [id, vTh.byId[id].pv - vA.byId[id].pv])));
    let delta = 0, moves = [];
    rA.delta[ccy].forEach(d => { const cA = mA.curves.find(c => c.id === d.curve), cB = mB.curves.find(c => c.id === d.curve); if (!cA || !cB) return;
      const qA = cA.quotes[d.qi], qB = cB.quotes[d.qi]; if (!qA || !qB) return;
      const mv = qA.type === 'fut' ? -(qB.price - qA.price) * 100 : qA.type === 'basis' ? qB.rate - qA.rate : (qB.rate - qA.rate) * 100;
      if (isFinite(mv) && mv !== 0) { delta += d.dv01 * mv; moves.push({ curve: d.curve, label: d.label, bp: mv, pnl: d.dv01 * mv }); } });
    const g = rA.gamma[ccy], gam = sum(Object.fromEntries(ids.map(id => [id, (g[id].up + g[id].dn) / 100]))), avg = moves.length ? moves.reduce((s, m) => s + m.bp, 0) / moves.length : 0, gamma = 0.5 * gam * avg * avg;
    let vega = 0; const vgA = rA.vega[ccy].grid; mA.vol.atm.forEach((row, i) => row.forEach((v, j) => { const dv = mB.vol.atm[i] && isFinite(mB.vol.atm[i][j]) ? mB.vol.atm[i][j] - v : 0; vega += vgA[i][j] * dv; }));
    const capV = rA.capVega[ccy] || {}; void capV;
    const unexplained = actual - theta - delta - gamma - vega, pvBccy = sum(Object.fromEntries(ids.map(id => [id, vB.byId[id].pv])));
    const fxEff = pvBccy / fxB - pvBccy / fxA;
    const r = { actual, theta, delta, gamma, vega, unexplained, fx: fxEff, moves, actualUSD: actual / fxA + fxEff };
    out.byCcy[ccy] = r; ['theta', 'delta', 'gamma', 'vega', 'unexplained'].forEach(k => add(k, r[k] / fxA)); add('fx', fxEff); add('actual', r.actualUSD);
  }
  return out; }

/* ---------- hedge tickets: map bucket deltas to chosen OIS tenors ---------- */
function hedges(rk, markets, val, tenors = ['2Y', '5Y', '10Y', '30Y']) {
  const out = {};
  for (const ccy of rk.ccys) {
    const mk = markets[ccy], mkt = rk.base.mkts[ccy], hy = tenors.map(t => RD.tenorYears(RD.tenor(t))), w = hy.map(() => 0);
    rk.delta[ccy].filter(d => d.role !== 'govt').forEach(d => { const y = d.years;
      if (y <= hy[0]) w[0] += d.dv01; else if (y >= hy[hy.length - 1]) w[hy.length - 1] += d.dv01;
      else { let i = 1; while (hy[i] < y) i++; const a = (hy[i] - y) / (hy[i] - hy[i - 1]); w[i - 1] += a * d.dv01; w[i] += (1 - a) * d.dv01; } });
    const sp = RD.addBD(val, mk.ois.spotLag, mk.cal);
    out[ccy] = tenors.map((t, k) => { const def = RD.swapDef(mk, sp, RD.addTU(sp, RD.tenor(t)), 'OIS'), sv = RD.swapValue(mkt, def, 0), unit = sv.A * 1e-4;
      const n = -w[k] / unit; return { tenor: t, bucketDv01: w[k], par: sv.par, notional: Math.abs(n), side: n > 0 ? 'Pay fixed' : 'Receive fixed', dv01: n * unit }; });
    const gv = rk.delta[ccy].filter(d => d.role === 'govt').reduce((s, d) => s + d.dv01, 0); if (gv) out[ccy].govtDv01 = gv;
  }
  return out; }

/* ---------- limits ---------- */
function limitCheck(rk, scen, im, L) {
  const fx = c => rk.base.mk[c].fx, rows = [];
  let tot = 0, worstB = { v: 0 }; rk.ccys.forEach(c => { const s = rk.delta[c].reduce((a, d) => a + d.dv01, 0) / fx(c); tot += Math.abs(s);
    rk.delta[c].forEach(d => { const v = Math.abs(d.dv01 / fx(c)); if (v > worstB.v) worstB = { v, label: `${c} ${d.curve} ${d.label}` }; }); });
  const vega = rk.ccys.reduce((a, c) => a + Math.abs(rk.vega[c].total / fx(c)), 0), worst = scen ? Math.min(0, ...scen.map(s => s.pnlUSD)) : 0;
  rows.push({ k: 'Net DV01, sum of |currency DV01|', v: tot, lim: L.dv01 }, { k: `Largest bucket (${worstB.label || '—'})`, v: worstB.v, lim: L.bucket },
    { k: 'Vega, |per 1 bp normal vol|', v: vega, lim: L.vega }, { k: 'Worst stress loss', v: -worst, lim: L.scen });
  if (isFinite(im)) rows.push({ k: 'SIMM initial margin', v: im, lim: L.im });
  rows.forEach(r => { r.use = r.lim > 0 ? r.v / r.lim : NaN; r.breach = r.use > 1; });
  return rows; }

/* ---------- export of the full state and the browser's results, for the Python/QuantLib cross-check ---------- */
function exportForPython(st) {
  const val = parseDate(st.val), ev = env(st.markets, val, { fixings: st.fixings }), v = value(st.book, ev, { detail: false }), curves = {};
  for (const c in ev.mkts) { curves[c] = {}; for (const id in ev.mkts[c].curves) { const cr = ev.mkts[c].curves[id].curve, pts = [];
    for (let k = 1; k <= 100; k++) { const d = E.addMonths(val, 6 * k, false); pts.push([iso(d), cr.dfD(d)]); } curves[c][id] = pts; } }
  const res = {}; v.rows.forEach(r => { const x = { pv: r.pv, ccy: r.ccy, notes: r.notes || [] }; ['par', 'F', 'K', 'volBp', 'sigma', 'a', 'px', 'ca', 'clean', 'dirty', 'settle', 'market', 'Acash', 'physical', 'T', 'R', 'tau', 'how'].forEach(k => { if (r[k] !== undefined && typeof r[k] !== 'object') x[k] = r[k]; }); if (r.error) x.error = r.error; res[r.id] = x; });
  const hol = {}; for (const c in st.markets) { const cal = st.markets[c].cal; hol[cal] = RD.holidaysBetween(cal, val - 800, E.addMonths(val, 12 * 62, false)).map(iso); }
  return { format: 'rates-desk-export', version: 1, created: new Date().toISOString(), val: st.val, markets: st.markets, fixings: st.fixings || {}, holidays: hol, book: st.book, browser: { pv: res, curves } }; }

Object.assign(RD, { exportForPython, tradeCurves, affected, fraDates, fraRate, fraUnit, TYPES, OPTION_TYPES, env, resolve, price, cashflows, value, risk, riskGen, runGen, SCEN, scenarios, scenGen, explain, hedges, limitCheck, cellsFor });
})(typeof window !== 'undefined' ? window : globalThis);

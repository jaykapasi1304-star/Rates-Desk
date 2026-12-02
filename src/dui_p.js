/* ---------- Pre-trade limit checks, trading costs, financing, daily curve marks ---------- */
const usdOfC = c => (D.markets[c] || {}).fx || 1;
const yrsOf = lbl => { try { return R.tenorYears(R.tenor(lbl)); } catch (e) { return NaN; } };
const nearestLbl = (labels, y) => labels.reduce((b, l) => (Math.abs(yrsOf(l) - y) < Math.abs(yrsOf(b) - y) ? l : b), labels[0]);

/* --- 1. limit check before booking --- */
function ptCheck(trs) { const ev = denv(), e1 = R.env(D.markets, dval(), { fixings: D.fixings, shift: () => 1 }), L = D.limits || {}, out = [], book = liveBook();
  const dv = {}; try { const v0 = R.value(book, ev), v1 = R.value(book, e1); book.forEach(t => { const a = v0.byId[t.id], b = v1.byId[t.id]; if (a && b && isFinite(a.pvUSD) && isFinite(b.pvUSD)) dv[t.ccy] = (dv[t.ccy] || 0) + (b.pvUSD - a.pvUSD); }); } catch (e) { /* book not priceable */ }
  const nd = { ...dv }, add = []; let vg = 0;
  trs.forEach(t => { try { const a = R.price(t, ev), b = R.price(t, e1), d = (b.pv - a.pv) / usdOfC(t.ccy); nd[t.ccy] = (nd[t.ccy] || 0) + d; if (isFinite(a.vega)) vg += Math.abs(a.vega) / usdOfC(t.ccy); add.push({ t, d, end: a.end }); } catch (e) { /* unpriceable leg */ } });
  const net = o => Object.values(o).reduce((s, x) => s + Math.abs(x), 0);
  if (isFinite(L.dv01)) out.push({ k: 'Net DV01, sum of |currency DV01| (USD per bp)', before: net(dv), after: net(nd), lim: L.dv01 });
  if (RISK && isFinite(L.bucket)) { const bk = {}; Object.entries(RISK.rk.delta || {}).forEach(([c, ds]) => (ds || []).forEach(d => { const k = c + '|' + d.curve + '|' + d.label; bk[k] = (bk[k] || 0) + d.dv01 / usdOfC(c); }));
    const after = { ...bk }; add.forEach(({ t, d, end }) => { const ds = (RISK.rk.delta[t.ccy] || []), cv = ds.length ? ds[0].curve : 'OIS'; const labs = [...new Set(ds.filter(x => x.curve === cv).map(x => x.label))]; if (!labs.length) return;
      const y = isFinite(end) ? (end - E.parseDate(D.val)) / 365 : yrsOf(t.tenor || '5Y'), k = t.ccy + '|' + cv + '|' + nearestLbl(labs, y); after[k] = (after[k] || 0) + d; });
    const mx = o => Math.max(0, ...Object.values(o).map(Math.abs)); out.push({ k: 'Largest bucket (approximate: each trade in its maturity bucket)', before: mx(bk), after: mx(after), lim: L.bucket }); }
  if (RISK && isFinite(L.vega) && vg > 0) { const bv = Object.entries(RISK.rk.vega || {}).reduce((s, [c, v]) => s + Math.abs((v && v.total) || 0) / usdOfC(c), 0); out.push({ k: 'Vega (USD per bp of vol)', before: bv, after: bv + vg, lim: L.vega }); }
  out.forEach(r => { r.breach = r.after > r.lim && r.after > r.before + 1e-6; }); return out; }
function ptGate(trs, go) { let rs = []; try { rs = ptCheck(trs); } catch (e) { rs = []; } const br = rs.filter(r => r.breach);
  if (!br.length) { trs.forEach(t => { t.pre = { ok: true, ts: jNow(), note: RISK ? 'net DV01, bucket and vega checked' : 'net DV01 checked; run risk for bucket and vega checks' }; }); go(); return; }
  let el = $('ptg'); if (!el) { el = document.createElement('div'); el.id = 'ptg'; el.className = 'ptg'; document.body.appendChild(el); }
  el.innerHTML = `<div class="ptg-box" role="dialog" aria-modal="true" aria-labelledby="ptg-h"><h3 id="ptg-h">Limit check before booking</h3><p>This booking would take the book over ${br.length === 1 ? 'a limit' : br.length + ' limits'}:</p>
    <div class="scroll"><table class="stack"><thead><tr><th>Limit</th><th>Now</th><th>After</th><th>Limit</th></tr></thead><tbody>${br.map(r => `<tr><td>${esc(r.k)}</td><td class="num">${short(r.before, 'USD')}</td><td class="num pm">${short(r.after, 'USD')}</td><td class="num">${short(r.lim, 'USD')}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">As on a bank desk, the trader can still book it with a reason. The trade is flagged, Middle office sees the flag when verifying, and Risk must acknowledge the breach at the end-of-day close.</p>
    <label class="f" for="ptg-r"><span>Reason for booking over the limit</span><input id="ptg-r" placeholder="e.g. hedge for T7, reduces risk by tomorrow"></label>
    <div class="row"><button type="button" class="b" id="ptg-ok">Book anyway and flag for Risk</button><button type="button" class="b g" id="ptg-no">Cancel</button></div></div>`;
  el.hidden = false; $('ptg-r').focus();
  $('ptg-no').onclick = () => { el.hidden = true; jToast('Not booked.'); };
  $('ptg-ok').onclick = () => { const why = $('ptg-r').value.trim(); if (!why) { jToast('Give the reason for booking over the limit.'); return; } el.hidden = true;
    const flag = { why, by: D.role, ts: jNow(), breaches: br.map(r => ({ k: r.k, after: Math.round(r.after), lim: r.lim })) }; trs.forEach(t => { t.lim = flag; });
    go(); try { audit('limit-override', trs.map(t => t.id).join(','), `${why} (${br.map(r => r.k.split(' (')[0]).join(', ')})`); } catch (e) { /* audit not ready */ } }; }

/* --- 2. trading costs and financing --- */
const COSTDEF = { optVolBp: 1, bond32: 0.5, futBp: 0.25, callablePx: 0.1, repoSpreadBp: 10, imFundBp: 50, futIM: 1500 };
const costCfg = () => Object.assign({}, COSTDEF, D.costCfg || {});
function ptCostOf(t, ev = denv()) { const C = costCfg(); let amt = 0, how = '';
  try { const r = R.price(t, ev);
    if (['swap', 'fra', 'cms'].includes(t.type) && isFinite(r.dv01)) { const y = isFinite(r.end) ? (r.end - E.parseDate(D.val)) / 365 : yrsOf(t.tenor || '5Y'), hs = JSPR[nearestLbl(Object.keys(JSPR), y)] || 0.4; amt = -hs * Math.abs(r.dv01); how = `${hs} bp half bid/offer × DV01`; }
    else if (['swaption', 'bermudan', 'cap', 'cmsso'].includes(t.type)) { if (isFinite(r.vega) && r.vega) { amt = -C.optVolBp * Math.abs(r.vega); how = `${C.optVolBp} bp of vol half bid/offer × vega`; } else if (isFinite(r.dv01)) { amt = -0.5 * Math.abs(r.dv01); how = '0.5 bp × DV01'; } }
    else if (t.type === 'bond') { amt = -(C.bond32 / 32) / 100 * Math.abs(+t.face || +t.notional || 0); how = `${C.bond32}/32 half bid/offer`; }
    else if (t.type === 'callable') { amt = -C.callablePx / 100 * Math.abs(+t.notional || 0); how = `${C.callablePx} per 100 half bid/offer`; }
    else if (t.type === 'fut' && isFinite(r.dv01)) { amt = -C.futBp * Math.abs(r.dv01); how = `${C.futBp} bp × DV01 (half a tick or so)`; } }
  catch (e) { how = 'could not price the cost'; }
  return { amt, usd: amt / usdOfC(t.ccy), how, date: D.val }; }
function bookTrades(trs, o = {}, done) { ptGate(trs, () => { const ev = denv();
    trs.forEach(t => { if (!t.id) t.id = 'T' + (D.nextId++); const c = o.embedded ? { amt: o.embedded.amt, usd: o.embedded.amt / usdOfC(t.ccy), how: o.embedded.how || 'already in the dealer price', date: D.val, embedded: true }
        : o.cost ? { amt: o.cost.amt, usd: o.cost.amt / usdOfC(t.ccy), how: o.cost.how || 'execution cost', date: D.val } : ptCostOf(t, ev);
      t.cost = c; D.costLog = [...(D.costLog || []), { date: D.val, ts: jNow(), id: t.id, label: t.label || t.type, ccy: t.ccy, amt: c.amt, usd: c.usd, how: c.how, embedded: !!c.embedded }].slice(-500);
      try { t.bookPv = { usd: R.price(t, ev).pv / usdOfC(t.ccy), date: D.val, ts: jNow() }; } catch (e) { /* not priceable: it enters fund P&L at its first close mark */ } D.book.push(t); });
    changed(o.quiet ? 'quiet' : undefined); if (done) done(trs); }); }
function finPerDay() { const C = costCfg(), ev = denv(), rows = [], fixK = { USD: 'TGCR', EUR: 'ESTR', GBP: 'SONIA' };
  const repoOf = c => { const f = ofLast(fixK[c]) || (c === 'USD' ? ofLast('SOFR') : null); return f ? f.v : (D.markets[c] ? (D.markets[c].curves.find(x => x.role === 'ois') || { quotes: [{ rate: 4 }] }).quotes[0].rate : 4); };
  liveBook().forEach(t => { try { if (t.type === 'bond' || t.type === 'callable') { const pv = R.price(t, ev).pv, rp = repoOf(t.ccy), rate = (pv >= 0 ? rp + C.repoSpreadBp / 100 : rp - C.repoSpreadBp / 100) / 100;
        rows.push({ id: t.id, what: `${pv >= 0 ? 'repo financing' : 'reverse repo earned'} at ${(rate * 100).toFixed(2)}%`, usd: -pv * rate / 360 / usdOfC(t.ccy) }); }
      else if (t.type === 'fut' && +t.qty) rows.push({ id: t.id, what: `initial margin ${short(Math.abs(+t.qty) * C.futIM, 'USD')} funded at +${C.imFundBp} bp`, usd: -Math.abs(+t.qty) * C.futIM * C.imFundBp / 1e4 / 360 }); } catch (e) { /* skip */ } });
  if (typeof SIMMR !== 'undefined' && SIMMR && isFinite(SIMMR.total)) rows.push({ id: 'SIMM', what: `initial margin on derivatives (SIMM ${short(SIMMR.total, 'USD')}) funded at +${C.imFundBp} bp`, usd: -SIMMR.total * C.imFundBp / 1e4 / 360 });
  return { rows, total: rows.reduce((a, r) => a + r.usd, 0) }; }
{ const r0 = M.ws.rows; M.ws.rows = function () { const rs = r0.call(this), le = jLastEod(), L = le ? D.eod[le] : null, prev = L ? L.pvBy || {} : {};
    rs.forEach(r => { const c = r.t.cost, b = r.t.bookPv; if (r.day === null || !L || prev[r.id] !== undefined) return;
      // a trade new since the close made (value now − value at booking) plus its cost; trades from before booking values were kept count in full
      if (b && isFinite(b.usd) && (b.date > le || (b.date === le && (b.ts || '') > (L.lockedAt || '')))) r.day = r.pv - b.usd + (c && isFinite(c.usd) ? c.usd : 0);
      else if (c && !c.embedded && isFinite(c.usd)) r.day += c.usd; }); return rs; }; }
{ const l0 = M.eod.lock; M.eod.lock = function () { const had = !!(D.eod && D.eod[D.val]); l0.call(this); const rec = D.eod && D.eod[D.val]; if (had || !rec) return;
    const ds = Object.keys(D.eod).filter(d => d < D.val).sort(), prev = ds[ds.length - 1], days = prev ? Math.max(1, E.parseDate(D.val) - E.parseDate(prev)) : 1;
    rec.costs = (D.costLog || []).filter(x => !x.embedded && (!prev || x.date > prev) && x.date <= D.val).reduce((a, x) => a + x.usd, 0); rec.fin = finPerDay().total * days; rec.finDays = days; dsave(); }; }
M.costs = {
  title: 'Costs and financing',
  html: () => `<div class="head2"><div><h2>Trading costs and financing</h2><p class="lede">Paper P&L at mid flatters a desk. Every booking at mid now pays half the bid/offer, bond positions pay repo, and margin is funded, so the desk's P&L looks like what a real book would earn.</p></div><div class="kpis" id="co-kpi"></div></div>
  <div class="grid"><div><h3>Costs paid on bookings</h3><div class="scroll"><table class="stack" id="co-t"></table></div><h3>Financing, per day</h3><div class="scroll"><table class="stack" id="co-f"></table></div><h3>By end-of-day close</h3><div class="scroll"><table class="stack" id="co-c"></table></div></div>
  <div><h3>Cost model</h3><div class="form">${fNum('co-ov', 'Options: half bid/offer', COSTDEF.optVolBp, { u: 'bp vol' })}${fNum('co-b', 'Bonds: half bid/offer', COSTDEF.bond32, { u: '/32' })}${fNum('co-fu', 'Rate futures: half bid/offer', COSTDEF.futBp, { u: 'bp' })}${fNum('co-cp', 'Callable notes: half bid/offer', COSTDEF.callablePx, { u: 'per 100' })}${fNum('co-rs', 'Repo spread over the overnight rate', COSTDEF.repoSpreadBp, { u: 'bp' })}${fNum('co-im', 'Margin funding spread', COSTDEF.imFundBp, { u: 'bp' })}${fNum('co-fm', 'Futures initial margin per contract', COSTDEF.futIM, { u: 'USD' })}</div>
  <p class="note">Swaps, FRAs and CMS pay the same half-spread by tenor as the quick ticket (0.25 bp at 1Y to 0.7 bp at 30Y) times DV01. Quick-ticket trades already carry the spread in their rate, so nothing extra is charged.</p><div class="row"><button type="button" class="b" id="co-save">Save cost model</button></div><p class="note" id="co-msg"></p></div></div>`,
  init() { const C = costCfg(), m = { 'co-ov': 'optVolBp', 'co-b': 'bond32', 'co-fu': 'futBp', 'co-cp': 'callablePx', 'co-rs': 'repoSpreadBp', 'co-im': 'imFundBp', 'co-fm': 'futIM' };
    Object.entries(m).forEach(([id, k]) => { $(id).value = C[k]; });
    $('co-save').addEventListener('click', () => { const n = {}; for (const [id, k] of Object.entries(m)) { const v = V(id); if (!(v >= 0)) { $('co-msg').textContent = 'Use numbers of zero or more.'; return; } n[k] = v; } D.costCfg = n; dsave(); try { audit('costs', '', 'cost model changed'); } catch (e) { /* skip */ } $('co-msg').textContent = 'Saved. New bookings use it.'; this.run(); }); },
  run() { const log = D.costLog || [], today = log.filter(x => x.date === D.val && !x.embedded).reduce((a, x) => a + x.usd, 0), all = log.filter(x => !x.embedded).reduce((a, x) => a + x.usd, 0), fin = finPerDay(), le = jLastEod();
    const days = le ? Math.max(0, E.parseDate(D.val) - E.parseDate(le)) : 0;
    $('co-kpi').innerHTML = [kpi('Costs today (USD)', short(today, 'USD'), today < 0 ? 'm' : 'n', `valuation date ${esc(D.val)}`), kpi('Costs since start (USD)', short(all, 'USD'), all < 0 ? 'm' : 'n', `${log.filter(x => !x.embedded).length} bookings`), kpi('Financing per day (USD)', short(fin.total, 'USD'), fin.total < 0 ? 'm' : 'n', `${fin.rows.length} items`), kpi('Financing since last close', le ? short(fin.total * days, 'USD') : '—', '', le ? `${days} day${days === 1 ? '' : 's'} since ${esc(le)}` : 'no close yet')].join('');
    table('co-t', ['Date', 'Trade', 'What', 'Cost', 'How'], [...log].reverse().slice(0, 30).map(x => [esc(x.date), esc(x.id), esc(x.label), x.embedded ? '<span class="note">in the price</span>' : `<span class="${sgnCls(x.amt)}">${fmtM(x.amt, x.ccy)}</span>`, esc(x.how)]), 'stack');
    table('co-f', ['Trade', 'What', 'Per day (USD)'], fin.rows.map(r => [esc(r.id), esc(r.what), `<span class="${sgnCls(r.usd)}">${short(r.usd, 'USD')}</span>`]), 'stack');
    const cl = Object.keys(D.eod || {}).sort().reverse().slice(0, 20).map(d => { const r = D.eod[d]; return [esc(d), isFinite(r.costs) ? short(r.costs, 'USD') : '—', isFinite(r.fin) ? `${short(r.fin, 'USD')}${r.finDays ? ` <span class="note">(${r.finDays}d)</span>` : ''}` : '—', isFinite(r.costs) || isFinite(r.fin) ? short((r.costs || 0) + (r.fin || 0), 'USD') : '—']; });
    table('co-c', ['Close', 'Costs', 'Financing', 'Total'], cl, 'stack'); if (!cl.length) $('co-c').innerHTML = '<tbody><tr><td>Costs and financing are stored with each end-of-day close from now on.</td></tr></tbody>'; }
};

/* --- 3. daily curve marks --- */
const MK = { ccy: 'USD', ed: {}, src: {} };
const MKFIX = { USD: 'SOFR', EUR: 'ESTR', GBP: 'SONIA' }, MKUST = { '1M': 'DGS1MO', '3M': 'DGS3MO', '6M': 'DGS6MO', '1Y': 'DGS1', '2Y': 'DGS2', '3Y': 'DGS3', '5Y': 'DGS5', '7Y': 'DGS7', '10Y': 'DGS10', '20Y': 'DGS20', '30Y': 'DGS30' };
const mkCurves = c => (D.markets[c] ? D.markets[c].curves.filter(x => x.role === 'ois' || x.role === 'govt') : []);
function mkDefaultDate() { const ds = [ofLast('SOFR'), typeof usLast === 'function' ? usLast('d', 'DGS10', 0) : null, ofLast('ESTR')].filter(Boolean).map(x => x.d).sort(); return ds.length ? ds[ds.length - 1] : D.val; }
M.marks = {
  title: 'Daily marks',
  html: () => `<div class="head2"><div><h2>Daily curve marks</h2><p class="lede">Mark the desk's curves each day, the way a bank's desk marks its book at the close. Official sources fill what they can: overnight rates from the central banks' fixings, Treasury yields from FRED and euro government yields from the ECB. Swap quotes are not published free, so type them in, or move them with the government curve as a labelled estimate.</p></div><div class="kpis" id="mk-kpi"></div></div>
  <div class="form">${fSel('mk-c', 'Currency', [['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']], 'USD')}<label class="f" for="mk-d"><span>Valuation date for these marks</span><input id="mk-d" type="date"></label></div>
  <div class="row"><button type="button" class="b g" id="mk-on">Overnight rate from the official fixing</button><button type="button" class="b g" id="mk-gv">Government curve from official yields</button><button type="button" class="b g" id="mk-px">Estimate swap moves from the government curve</button></div>
  <div class="scroll"><table class="stack" id="mk-t"></table></div><div class="row"><button type="button" class="b" id="mk-go">Apply marks</button><button type="button" class="b g" id="mk-clr">Discard changes</button></div><p class="note" id="mk-msg" role="status"></p>`,
  init() { I['mk-d'] = 't'; $('mk-c').addEventListener('change', () => { MK.ccy = V('mk-c'); this.run(); }); $('mk-d').value = mkDefaultDate(); $('mk-d').addEventListener('input', () => { $('mk-d').dataset.touched = '1'; });
    $('mk-t').addEventListener('input', e => { const i = e.target.closest('input[data-k]'); if (!i) return; const v = parseFloat(i.value); if (isFinite(v)) { MK.ed[i.dataset.k] = v; MK.src[i.dataset.k] = 'typed in'; } else delete MK.ed[i.dataset.k]; this.chg(); });
    $('mk-on').addEventListener('click', () => this.fillOn()); $('mk-gv').addEventListener('click', () => this.fillGov()); $('mk-px').addEventListener('click', () => this.proxy());
    $('mk-go').addEventListener('click', () => this.apply()); $('mk-clr').addEventListener('click', () => { MK.ed = {}; MK.src = {}; this.run(); $('mk-msg').textContent = 'Changes discarded.'; }); },
  key: (cv, i) => `${MK.ccy}|${cv.id}|${i}`,
  fillOn() { const c = MK.ccy, k = MKFIX[c], f = k ? ofLast(k) : null; if (!f) { $('mk-msg').textContent = `No official overnight fixing for ${c} in the desk's feeds.`; return; } let n = 0;
    mkCurves(c).filter(x => x.role === 'ois').forEach(cv => cv.quotes.forEach((q, i) => { if (String(q.tenor).toUpperCase() === 'ON') { const key = this.key(cv, i); MK.ed[key] = f.v; MK.src[key] = `${k} fixing ${f.d}`; n++; } }));
    this.run(); $('mk-msg').textContent = n ? `Overnight quote set to ${k} ${f.v.toFixed(3)}% (${f.d}).` : 'This curve has no overnight quote.'; },
  fillGov() { const c = MK.ccy; let n = 0, why = '';
    mkCurves(c).filter(x => x.role === 'govt').forEach(cv => cv.quotes.forEach((q, i) => { const key = this.key(cv, i), t = String(q.tenor).toUpperCase();
      if (c === 'USD' && MKUST[t] && typeof usLast === 'function') { const a = usLast('d', MKUST[t], 0); if (a) { MK.ed[key] = a.v; MK.src[key] = `FRED ${MKUST[t]} ${a.d}`; n++; } }
      if (c === 'EUR' && OFFI.M && OFFI.M.curves.EUR_AAA) { const g = OFFI.M.curves.EUR_AAA, y = yrsOf(t); if (isFinite(y) && y >= g.t[0] && y <= g.t[g.t.length - 1]) { let j = 0; while (g.t[j + 1] < y) j++; const w = (y - g.t[j]) / ((g.t[j + 1] - g.t[j]) || 1), v = g.y[j] + w * ((g.y[j + 1] === undefined ? g.y[j] : g.y[j + 1]) - g.y[j]); MK.ed[key] = +v.toFixed(4); MK.src[key] = `ECB AAA par yield ${g.d}`; n++; } } }));
    if (c === 'GBP' || c === 'INR') why = ` No free daily government-yield feed for ${c} is wired in yet: type these in.`;
    this.run(); $('mk-msg').textContent = `${n} government quotes filled.${why}`; },
  proxy() { const c = MK.ccy, gv = mkCurves(c).find(x => x.role === 'govt'), oc = mkCurves(c).find(x => x.role === 'ois'); if (!gv || !oc) { $('mk-msg').textContent = `${c} needs both a government and an overnight swap curve for this.`; return; }
    const moves = gv.quotes.map((q, i) => ({ y: yrsOf(q.tenor), d: MK.ed[this.key(gv, i)] !== undefined ? MK.ed[this.key(gv, i)] - q.rate : null })).filter(x => x.d !== null && isFinite(x.y)).sort((a, b) => a.y - b.y);
    if (!moves.length) { $('mk-msg').textContent = 'Fill or type the government curve first; its changes are what move the swap quotes.'; return; } let n = 0;
    oc.quotes.forEach((q, i) => { const key = this.key(oc, i), y = yrsOf(q.tenor); if (String(q.tenor).toUpperCase() === 'ON' || !isFinite(y) || MK.src[key] === 'typed in') return; const m = moves.reduce((b, x) => (Math.abs(x.y - y) < Math.abs(b.y - y) ? x : b), moves[0]);
      MK.ed[key] = +(q.rate + m.d).toFixed(4); MK.src[key] = `estimate: government ${(m.d * 100 >= 0 ? '+' : '') + (m.d * 100).toFixed(1)} bp at ${m.y}Y`; n++; });
    this.run(); $('mk-msg').textContent = `${n} swap quotes moved by the same-tenor government change. This is an estimate, not a market quote: overwrite any you can see on a screen.`; },
  chg() { mkCurves(MK.ccy).forEach(cv => cv.quotes.forEach((q, i) => { const k = this.key(cv, i), el = $('mkc-' + cv.id + '-' + i); if (!el) return; const v = MK.ed[k]; el.textContent = v === undefined ? '' : `${((v - q.rate) * 100 >= 0 ? '+' : '') + ((v - q.rate) * 100).toFixed(1)} bp`; el.className = 'num ' + (v === undefined ? '' : v >= q.rate ? 'pn' : 'pm'); })); },
  run() { const c = MK.ccy, cvs = mkCurves(c), rows = []; if (!$('mk-d').dataset.touched) $('mk-d').value = mkDefaultDate();
    cvs.forEach(cv => cv.quotes.forEach((q, i) => { const k = this.key(cv, i), v = MK.ed[k];
      rows.push([esc(cv.label || cv.id), esc(q.tenor), (+q.rate).toFixed(3) + '%', `<input data-k="${esc(k)}" inputmode="decimal" aria-label="${esc((cv.label || cv.id) + ' ' + q.tenor)} new mark" style="width:6.5em" value="${v === undefined ? '' : esc(String(v))}" placeholder="${(+q.rate).toFixed(3)}">`, `<span id="mkc-${esc(cv.id)}-${i}"></span>`, `<span class="note">${esc(MK.src[k] || '')}</span>`]); }));
    table('mk-t', ['Curve', 'Tenor', 'Current', 'New mark (%)', 'Change', 'Source'], rows, 'stack'); this.chg();
    const ed = Object.keys(MK.ed).filter(k => k.startsWith(c + '|')).length, oc = cvs.find(x => x.role === 'ois');
    $('mk-kpi').innerHTML = [kpi('Valuation date now', esc(D.val)), kpi(`${c} curve marked`, esc((oc && oc.asOf) || '—')), kpi('Quotes changed, not applied', String(ed), ed ? 'w' : 'n')].join(''); },
  apply() { const d = $('mk-d').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { $('mk-msg').textContent = 'Choose a valuation date.'; return; }
    let n = 0; const srcs = new Set(), by = {};
    Object.entries(MK.ed).forEach(([k, v]) => { const [c, cid, i] = k.split('|'), cv = (D.markets[c] || { curves: [] }).curves.find(x => x.id === cid); if (!cv || !cv.quotes[+i] || !isFinite(v) || v < -5 || v > 40) return;
      if (Math.abs(cv.quotes[+i].rate - v) > 1e-9) { cv.quotes[+i].rate = v; n++; } (by[c + '|' + cid] = cv); srcs.add((MK.src[k] || 'typed in').replace(/ \d{4}-\d{2}-\d{2}$/, '').replace(/^estimate:.*/, 'estimated from the government curve')); });
    Object.values(by).forEach(cv => { cv.asOf = `${E.fmtD(E.parseDate(d))} marks`; cv.source = `Daily marks: ${[...srcs].join('; ')}`; });
    const moved = d !== D.val; if (moved) D.val = d; MK.ed = {}; MK.src = {};
    try { audit('marks', Object.keys(by).join(','), `${n} quotes marked for ${d}${moved ? ', valuation date moved' : ''}`); } catch (e) { /* skip */ }
    changed(); this.run(); $('mk-msg').textContent = `${n} quotes applied for ${d}.${moved ? ' The valuation date moved to ' + d + '.' : ''} Everything reprices on the new marks.`; }
};

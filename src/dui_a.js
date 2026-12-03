/* ---------- Rates Desk UI: state, helpers, Curves, Vol cube ---------- */
const R = window.RD;
const DKEY = 'rates-desk-v1';
const DCCY = { US: 'USD', EU: 'EUR', UK: 'GBP', IN: 'INR' };
function sampleBook() { return R.SAMPLE.book.map(t => R.ensureBooked({ ...t, tradeDate: R.SAMPLE.tradeDate }, R.SAMPLE.tradeDate)); }
function demoSnap() { const m = clone(R.PRESETS), q = R.DEMO_T1.quotes;
  for (const c in q) for (const cid in q[c]) { const cv = m[c].curves.find(x => x.id === cid); cv.quotes.forEach(x => { const v = q[c][cid][x.tenor]; if (v !== undefined) x.rate = v; }); }
  return { id: 'demo', label: R.DEMO_T1.label, val: R.DEMO_T1.val, markets: m, demo: true }; }
const D = { v: 1, val: R.VAL0, markets: clone(R.PRESETS), book: sampleBook(), cptys: clone(R.SAMPLE.cptys), own: clone(R.SAMPLE.own), limits: clone(R.SAMPLE.limits), snaps: [demoSnap()], fixings: { EUR: clone(R.EUR_FIXINGS) }, mv: 3, hol: { INMU: [] }, nextId: 12 };
/* desks saved before a release gain the curves, indices and fixings added since (the user's own quotes and trades are left alone) */
function migrate(st) { if ((st.mv || 0) >= 3) return; if ((st.mv || 0) === 2) { (st.book || []).forEach(t => R.ensureBooked(t, t.tradeDate || st.val)); st.mv = 3; return; }
  const addMk = mks => { if (!mks) return; for (const c in R.PRESETS) { const p = R.PRESETS[c], m = mks[c]; if (!m) continue; m.terms = m.terms || {};
    for (const k in p.terms || {}) if (!m.terms[k]) m.terms[k] = clone(p.terms[k]);
    p.curves.forEach(pc => { if (!m.curves.some(x => x.id === pc.id)) { const i = m.curves.findIndex(x => x.role === 'govt'); m.curves.splice(i < 0 ? m.curves.length : i, 0, clone(pc)); } }); } };
  addMk(st.markets); st.snaps = (st.snaps || []).map(s => s.demo ? demoSnap() : s); st.snaps.forEach(s => { if (!s.demo) addMk(s.markets); });
  st.fixings = st.fixings || {}; st.fixings.EUR = st.fixings.EUR || {};
  for (const ix in R.EUR_FIXINGS) { const o = st.fixings.EUR[ix] = st.fixings.EUR[ix] || {}; for (const d in R.EUR_FIXINGS[ix]) if (o[d] === undefined) o[d] = R.EUR_FIXINGS[ix][d]; }
  (st.book || []).forEach(t => R.ensureBooked(t, t.tradeDate || st.val)); st.mv = 3; }
try { const s = JSON.parse(localStorage.getItem(DKEY) || 'null'); if (s && s.v === 1) { Object.assign(D, s); D.mv = s.mv || 0; migrate(D); } } catch (e) { /* storage unavailable */ }
function dsave() { D.savedAt = Date.now(); try { localStorage.setItem(DKEY, JSON.stringify(D)); } catch (e) { /* quota or private mode */ } syncPush(); }
if (!D.snaps.some(s => s.demo)) D.snaps.unshift(demoSnap());
/* optional sync to the viewer's own Claude account (db capability); this browser's copy stays the working copy */
const SYNC = { ref: null, busy: false, pending: false, timer: 0 };
function syncStatus(s) { const el = $('sync'); if (el) el.textContent = s; }
function syncState() { const hist = {}; Object.entries(D.hist || {}).forEach(([c, t]) => { const l = String(t).split(/\r?\n/); hist[c] = [l[0], ...l.slice(1).slice(-520)].join('\n'); }); return JSON.stringify({ ...D, hist, mdlHist: undefined, bondTxt: undefined, feedLocal: null, auLocal: (D.auLocal || []).slice(0, 40), snaps: D.snaps.filter(s => !s.demo).slice(-5) }); }
async function syncInit() {
  let t = 0;
  try {
    if (!window.claude || typeof window.claude.use !== 'function') { syncStatus('saved in this browser only'); return; }
    t = setTimeout(() => { if (!SYNC.ref) syncStatus('saved in this browser only'); }, 10000);
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    const id = db && user && typeof user.id === 'function' ? await user.id() : null;
    if (!id) { clearTimeout(t); syncStatus('saved in this browser only (sign in to sync across devices)'); return; }
    SYNC.ref = db.collection('data/users/' + id).doc('desk');
    const r = await SYNC.ref.get(); clearTimeout(t);
    const data = r && typeof r.data === 'function' ? r.data() : (r && typeof r === 'object' && 'data' in r && typeof r.data === 'object' ? r.data : r);
    let remote = null; try { remote = data && typeof data.state === 'string' ? JSON.parse(data.state) : null; } catch (e) { remote = null; }
    if (remote && remote.v === 1 && Array.isArray(remote.book) && remote.markets && (remote.savedAt || 0) > (D.savedAt || 0)) {
      const demo = D.snaps.filter(s => s.demo); Object.assign(D, remote); D.mv = remote.mv || 0; D.snaps = [...demo, ...(remote.snaps || [])]; migrate(D);
      try { localStorage.setItem(DKEY, JSON.stringify(D)); } catch (e) { /* ignore */ }
      DEVKEY = ''; RISK = null; labResync(); DESK.forEach(k => dirty.add(k)); try { renderHeader(); } catch (e) { /* ignore */ } runMod(ACTIVE); syncStatus('loaded from your Claude account');
    } else { syncStatus('synced to your Claude account'); if (!remote || (D.savedAt || 0) > (remote.savedAt || 0)) syncPush(true); }
  } catch (e) { clearTimeout(t); SYNC.ref = null; syncStatus('saved in this browser only'); console.warn('sync unavailable', e); }
}
function syncPush(now) { if (!SYNC.ref) return; clearTimeout(SYNC.timer); SYNC.timer = setTimeout(async () => {
  if (SYNC.busy) { SYNC.pending = true; return; } SYNC.busy = true;
  try { await SYNC.ref.set({ state: syncState(), savedAt: D.savedAt || Date.now() }); syncStatus('synced to your Claude account'); } catch (e) { syncStatus('sync failed: saved in this browser only'); console.warn(e); }
  SYNC.busy = false; if (SYNC.pending) { SYNC.pending = false; syncPush(true); } }, now ? 50 : 1500); }
const dccy = () => DCCY[S.mk] || 'USD';
const dval = () => E.parseDate(D.val);
let DEV = null, DEVKEY = '', RISK = null, SCN = null, XV = {}, SIMMR = null;
function applyHol() { R.setExtraHolidays('INMU', (D.hol.INMU || []).filter(x => isFinite(E.parseDate(x)))); }
function denv() { const key = JSON.stringify([D.val, D.markets, D.hol, D.fixings]); if (key !== DEVKEY) { applyHol(); DEV = R.env(D.markets, dval(), { fixings: D.fixings }); DEVKEY = key; } return DEV; }
const FUND = ['carry', 'basis', 'policy', 'rv', 'volrv', 'ideas'];
const MKTS = ['calendar', 'news', 'auctions', 'data'];
const DESK = ['today', 'alerts', 'playbook', 'rnote', 'rdos', 'rviews', 'rlib', 'rask', 'ws', 'orders', 'perf', 'bt', 'verify', 'confirm', 'settle', 'eod', 'orv', 'audit', 'marks', 'costs', 'desk', 'vol', 'fixings', 'models', 'pricer', 'book', 'risk', 'var', 'scen', 'limits', 'hedge', 'pnl', 'pnlh', 'xva', 'report', 'inventory', ...MKTS, ...FUND, 'signals', 'platform', 'us', 'ustsy', 'usfund', 'usinfl'];
function changed(what) { DEVKEY = ''; RISK = null; SCN = null; XV = {}; SIMMR = null; labResync(); dsave(); DESK.forEach(k => dirty.add(k)); try { renderHeader(); } catch (e) { /* header not ready */ } if (what !== 'quiet') runMod(ACTIVE); }
const ccyOf = id => D.markets[id] ? id : 'USD';
const fmtM = (x, ccy, dec = 0) => money(x, ccy, dec);
const short = (x, ccy) => { if (!isFinite(x)) return '—'; const a = Math.abs(x), sym = { USD: '$', EUR: '€', GBP: '£', INR: '₹' }[ccy] || ''; const s = x <= -0.5 ? '−' : '';
  return a >= 1e9 ? `${s}${sym}${(a / 1e9).toFixed(2)}bn` : a >= 1e6 ? `${s}${sym}${(a / 1e6).toFixed(2)}m` : a >= 1e3 ? `${s}${sym}${(a / 1e3).toFixed(1)}k` : `${s}${sym}${a.toFixed(0)}`; };
const sgnCls = x => x >= 0 ? 'pn' : 'pm';
const pill = t => `<span class="tag no">${esc(t)}</span>`;
const okTag = t => `<span class="tag ok">${esc(t)}</span>`;
function parBy(mkt, mk, tenor, index = 'OIS') { const sp = R.addBD(mkt.val, index === 'OIS' ? mk.ois.spotLag : R.termIdx(mk, index).spotLag, mk.cal); return R.swapValue(mkt, R.swapDef(mk, sp, R.addTU(sp, R.tenor(tenor)), index), 0).par; }
function progress(id, p, label) { const el = $(id); if (el) el.innerHTML = p == null ? '' : `<div class="prog"><i style="width:${(100 * p).toFixed(1)}%"></i></div><small>${esc(label || '')}</small>`; }
function runSteps(gen, onStep, onDone) { const tick = () => { let r; const t0 = Date.now(); try { do { r = gen.next(); if (!r.done) onStep(r.value); } while (!r.done && Date.now() - t0 < 60); } catch (e) { onDone(null, e); return; } if (r.done) onDone(r.value); else setTimeout(tick, 0); }; setTimeout(tick, 0); }

/* ---------- Curves ---------- */
M.desk = {
  title: 'Curves',
  html: () => `<div class="head2"><div><h2>Curves</h2><p class="lede">The <b id="dc-ccy"></b> curve set, built the way a bank builds it: the overnight (OIS) curve first for discounting, term-rate projection curves on top of it, and the government curve on its own. Real holiday calendars set every date, and each instrument reprices exactly.</p></div><div class="kpis" id="dc-kpi"></div></div>
  <div class="grid"><div><div class="fig" id="dc-fig"></div><div class="legend" id="dc-leg"></div><p class="note" id="dc-src"></p></div>
  <div><div class="form">${fDate('dc-val', 'Valuation date', dval())}${fSel('dc-int', 'Interpolation', [['loglinear', 'Flat forward (log-linear DF)'], ['mc', 'Monotone convex (Hagan–West)'], ['linearzero', 'Linear in zero rate']], 'loglinear')}${fSel('dc-show', 'Chart', [['zero', 'Zero rates'], ['fwd', 'Instantaneous forwards'], ['both', 'Both']], 'both')}</div>
  <div class="row"><button type="button" class="b g" id="dc-reset">Restore sourced quotes for this currency</button></div>
  <h3>Holiday calendar</h3><p class="note" id="dc-cal"></p><div id="dc-hol"></div></div></div>
  <div id="dc-curves"></div>
  <h3>Past fixings for trades already running</h3><p class="note">Seasoned trades need the fixings that have already happened. Missing ones are proxied by today's quote and flagged on the trade. One per line: <code>2026-11-20 3.071</code>.</p>
  <div class="form">${fSel('dc-fi', 'Index', [], '')}</div><textarea id="dc-fx" data-nolive="1" aria-label="Fixings"></textarea><div class="row"><button type="button" class="b g" id="dc-fxs">Save fixings</button><span class="note" id="dc-fxm"></span></div>
  <h3>Add or replace quotes</h3><p class="note">One per line: <code>ois 6Y 4.48</code>, <code>depo ON 3.95</code>, <code>fut Z7 95.62</code> (futures price; convexity from the Hull–White setting below), <code>irs 12Y 3.35</code> or <code>bond 10Y 4.93</code>. Lines go to the curve chosen here; an existing tenor is overwritten.</p>
  <div class="form">${fSel('dc-pc', 'Curve', [], '')}</div><textarea id="dc-paste" data-nolive="1" aria-label="Quotes to paste"></textarea><div class="row"><button type="button" class="b" id="dc-apply">Apply quotes</button><span class="note" id="dc-pmsg"></span></div>`,
  init() {
    $('dc-val').addEventListener('change', () => { const d = V('dc-val'); if (isFinite(d)) { D.val = E.iso(d); changed(); } });
    $('dc-int').addEventListener('change', () => { const c = dccy(); D.markets[c].curves.forEach(cv => { if (cv.role !== 'govt') cv.interp = V('dc-int'); }); changed(); });
    $('dc-show').addEventListener('change', () => runMod('desk'));
    $('dc-reset').addEventListener('click', () => { const c = dccy(); D.markets[c] = clone(R.PRESETS[c]); changed(); });
    $('dc-curves').addEventListener('change', e => { const t = e.target, c = dccy(), cv = D.markets[c].curves.find(x => x.id === t.dataset.cv); if (!cv) return; const q = cv.quotes[+t.dataset.qi]; if (!q) return;
      if (t.dataset.f === 'use') q.off = !t.checked; else if (t.dataset.f === 'rate') { const v = parseFloat(t.value); if (isFinite(v)) { if (q.type === 'fut') q.price = v; else q.rate = v; } } changed(); });
    $('dc-curves').addEventListener('click', e => { const b = e.target.closest('button[data-del]'); if (!b) return; const c = dccy(), cv = D.markets[c].curves.find(x => x.id === b.dataset.cv); cv.quotes.splice(+b.dataset.del, 1); changed(); });
    $('dc-apply').addEventListener('click', () => { const c = dccy(), cv = D.markets[c].curves.find(x => x.id === V('dc-pc')); if (!cv) return; let n = 0, bad = [];
      $('dc-paste').value.split(/\n+/).map(l => l.trim()).filter(Boolean).forEach(l => { const [ty, te, v] = l.split(/[\s,;\t]+/), x = parseFloat(v), type = (ty || '').toLowerCase();
        if (!['ois', 'depo', 'fut', 'irs', 'bond', 'bill', 'fra'].includes(type) || !isFinite(x)) { bad.push(l); return; }
        if (type === 'fut') { const i = cv.quotes.findIndex(q => q.type === 'fut' && q.contract === te); const q = { type: 'fut', contract: te, price: x }; if (i >= 0) cv.quotes[i] = q; else cv.quotes.push(q); }
        else { const ft = type === 'fra' && R.fraTenor(te); if (!R.tenor(te) && !ft) { bad.push(l); return; } const key = ft ? `${ft.a}x${ft.b}` : te.toUpperCase(); const i = cv.quotes.findIndex(q => q.tenor === key && q.type === type); const q = { type, tenor: key, rate: x }; if (i >= 0) cv.quotes[i] = q; else cv.quotes.push(q); } n++; });
      $('dc-pmsg').textContent = `${n} quote(s) applied${bad.length ? `; not understood: ${bad.join(' | ')}` : ''}.`; if (n) changed(); });
    $('dc-fi').addEventListener('change', () => this.fixShow());
    $('dc-fxs').addEventListener('click', () => { const c = dccy(), ix = V('dc-fi'), o = {}; let bad = 0;
      $('dc-fx').value.split(/\n+/).map(l => l.trim()).filter(Boolean).forEach(l => { const [d, v] = l.split(/[\s,;\t]+/), x = parseFloat(v); if (isFinite(E.parseDate(d)) && isFinite(x)) o[E.iso(E.parseDate(d))] = x; else bad++; });
      D.fixings[c] = D.fixings[c] || {}; D.fixings[c][ix] = o; $('dc-fxm').textContent = `${Object.keys(o).length} fixing(s) saved${bad ? `, ${bad} line(s) not understood` : ''}.`; changed('quiet'); });
    $('dc-hol').addEventListener('change', e => { if (e.target.id !== 'dc-holx') return; D.hol.INMU = e.target.value.split(/[\s,]+/).filter(x => isFinite(E.parseDate(x))); changed(); });
  },
  onMarket() { dirty.add('desk'); },
  fixShow() { const c = dccy(), ix = V('dc-fi'), f = ((D.fixings[c] || {})[ix]) || {}; $('dc-fx').value = Object.keys(f).sort().map(d => `${d} ${f[d]}`).join('\n'); },
  run() {
    const c = dccy(), mk = D.markets[c], ev = denv(), mkt = ev.mkts[c];
    const fis = [['OIS', `${mk.ois.index} (overnight)`], ...Object.entries(mk.terms || {}).filter(([k, t]) => mk.curves.some(cv => cv.id === t.curve)).map(([k, t]) => [k, t.name])], cur = V('dc-fi');
    $('dc-fi').innerHTML = fis.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join(''); this.fixShow();
    $('dc-ccy').textContent = `${mk.name} (${c})`; setV('dc-val', dval()); setV('dc-int', (mk.curves.find(x => x.role === 'ois') || {}).interp || 'loglinear');
    $('dc-pc').innerHTML = mk.curves.map(cv => `<option value="${esc(cv.id)}">${esc(cv.label)}</option>`).join('');
    const resid = Math.max(...Object.values(mkt.curves).flatMap(x => x.insts.map(i => Math.abs(i.err))));
    const onq = (mk.curves.find(x => x.role === 'ois') || { quotes: [] }).quotes.find(q => q.type === 'depo' && q.tenor === 'ON');
    const k = [onq ? kpi(`${mk.ois.index} overnight`, onq.rate.toFixed(4) + '%', 'n', `quoted ${mk.ois.dc}; ${pct(mkt.disc.fwd(0), 3)} continuous`) : kpi('Shortest forward', pct(mkt.disc.fwd(0), 3), 'n', 'no overnight quote'), ...['2Y', '10Y', '30Y'].map(t => kpi(`${t} ${mk.ois.index} OIS`, pct(parBy(mkt, mk, t), 3), '', 'par, from the curve')), kpi('Max repricing error', resid.toExponential(1), resid < 1e-10 ? 'n' : 'm', 'per unit notional')];
    $('dc-kpi').innerHTML = k.join('');
    const show = V('dc-show'), cols = ['var(--pr)', 'var(--ca)', 'var(--ink)', 'var(--mut)'], series = [], leg = [];
    const T = grid(1 / 365, Math.min(50, Math.max(...Object.values(mkt.curves).map(x => x.curve.T[x.curve.T.length - 1])) + 0.01), 300);
    Object.values(mkt.curves).forEach((cv, i) => { const col = cols[i % cols.length], cr = cv.curve;
      if (show !== 'fwd') { series.push({ pts: T.map(t => [t, cr.zero(t)]), c: col, main: i === 0 }); leg.push([`${cv.def.id} zero`, col]); }
      if (show !== 'zero') { series.push({ pts: T.map(t => [t, cr.fwd(t)]), c: col, dash: true, w: 1.6 }); leg.push([`${cv.def.id} forward`, col, true]); }
      series.push({ pts: cv.insts.map(x => [x.t, cr.zero(x.t)]), c: col, dots: true, r: 3 }); });
    plot($('dc-fig'), { series, yf: yPct(2), xf: t => t + 'y', xl: 'years (ACT/365F from valuation)', label: 'curves' }); legend('dc-leg', leg);
    $('dc-src').innerHTML = mk.curves.map(cv => `<b>${esc(cv.id)}</b>${cv.derived ? ' ' + pill('derived, not quoted') : ''} — ${esc(cv.source || '')} (${esc(cv.asOf || '')}).`).join(' ') + ` FX for totals: ${esc(mk.fxNote)}.`;
    const cal = R.CALS[mk.cal], hol = R.holidaysBetween(mk.cal, dval(), E.addMonths(dval(), 12)).slice(0, 12);
    $('dc-cal').innerHTML = `<b>${esc(cal.name)}</b>. Rules: ${esc(cal.rules)}. Next holidays: ${hol.map(d => E.fmtD(d)).join(', ') || 'none in the next year'}.`;
    $('dc-hol').innerHTML = mk.cal === 'INMU' ? `<label class="f" for="dc-holx"><span>Extra Mumbai holidays (YYYY-MM-DD, from the RBI list)</span><textarea id="dc-holx" data-nolive="1">${esc((D.hol.INMU || []).join('\n'))}</textarea></label>` : '';
    $('dc-curves').innerHTML = mk.curves.map(cv => { const built = mkt.curves[cv.id], by = new Map(built.insts.map(i => [i.qi, i]));
      return `<h3>${esc(cv.label)} ${cv.role === 'term' ? `<span class="tag ok">discounted on ${esc(cv.disc)}</span>` : ''}</h3><div class="scroll"><table class="qt"><thead><tr><th>Use</th><th>Instrument</th><th>Quote</th><th>Pillar</th><th>DF</th><th>Zero</th><th>Error</th><th></th></tr></thead><tbody>${cv.quotes.map((q, qi) => { const i = by.get(qi);
        return `<tr><td><input type="checkbox" data-cv="${esc(cv.id)}" data-qi="${qi}" data-f="use" data-nolive="1" ${q.off ? '' : 'checked'} aria-label="use ${esc(q.tenor || q.contract)}"></td><td class="w">${esc(q.type.toUpperCase())} ${esc(q.tenor || q.contract)}${i && i.ca ? ` <small>(CA ${(i.ca * 1e4).toFixed(2)} bp)</small>` : ''}</td>
        <td><input type="number" step="any" inputmode="decimal" style="width:6.5em" data-cv="${esc(cv.id)}" data-qi="${qi}" data-f="rate" data-nolive="1" value="${q.type === 'fut' ? q.price : q.rate}" aria-label="quote ${esc(q.tenor || q.contract)}"></td>
        <td>${i ? E.iso(i.pillar) : '<span class="note">not used</span>'}</td><td>${i ? i.df.toFixed(6) : ''}</td><td>${i ? pct(i.zero, 3) : ''}</td><td>${i ? Math.abs(i.err).toExponential(0) : ''}</td><td><button type="button" data-cv="${esc(cv.id)}" data-del="${qi}" aria-label="remove">×</button></td></tr>`; }).join('')}</tbody></table></div>`; }).join('');
  }
};

/* ---------- Vol cube ---------- */
M.vol = {
  title: 'Vol cube',
  html: () => `<div class="head2"><div><h2>Swaption vol cube</h2><p class="lede">ATM normal volatilities by expiry and swap tenor, with a SABR smile on top (β fixed, shifted for low rates; α pinned to the ATM quote). Every option on the Desk reads its volatility here. <span id="vq-ill"></span></p></div><div class="kpis" id="vq-kpi"></div></div>
  <div class="grid"><div><div class="fig" id="vq-fig"></div><div class="legend" id="vq-leg"></div><h3>Smile-implied density of the swap rate</h3><div class="fig sm" id="vq-den"></div><p class="note" id="vq-dn"></p></div>
  <div><div class="form">${fSel('vq-e', 'Expiry', [], '1Y')}${fSel('vq-t', 'Swap tenor', [], '10Y')}${fNum('vq-beta', 'SABR β', 0.5, { step: 0.1 })}${fNum('vq-shift', 'Shift', 2, { u: '%', step: 0.5 })}</div>
  <h3>Calibrate this cell to a market smile</h3><p class="note">Strike offsets from ATM (bp) and the matching normal vols (bp), comma separated. The fit keeps α on the ATM quote and solves ρ and ν.</p>
  <div class="form">${fNum('vq-atm', 'ATM vol', '', { u: 'bp' })}</div><label class="f" for="vq-k"><span>Offsets (bp)</span><input id="vq-k" data-nolive="1" value="-200,-100,-50,-25,0,25,50,100,200"></label><label class="f" for="vq-v"><span>Normal vols (bp)</span><input id="vq-v" data-nolive="1" value=""></label>
  <div class="row"><button type="button" class="b" id="vq-fit">Fit SABR</button><button type="button" class="b g" id="vq-use">Use fit for this cell</button><button type="button" class="b g" id="vq-clr">Clear cell overrides</button></div><p class="note" id="vq-fr"></p></div></div>
  <h3>ATM normal vols (bp)</h3><div class="scroll"><table class="qt" id="vq-atmt"></table></div>
  <h3>SABR ρ and ν grid</h3><div class="scroll"><table id="vq-sg"></table></div>`,
  init() {
    ['vq-e', 'vq-t'].forEach(id => $(id).addEventListener('change', () => { this.prefill(); runMod('vol'); }));
    $('vq-beta').addEventListener('change', () => { const v = V('vq-beta'); if (isFinite(v) && v >= 0 && v < 1) { D.markets[dccy()].vol.beta = v; changed(); } });
    $('vq-shift').addEventListener('change', () => { const v = V('vq-shift'); if (isFinite(v) && v >= 0) { D.markets[dccy()].vol.shift = v / 100; changed(); } });
    $('vq-atmt').addEventListener('change', e => { const t = e.target; if (!t.dataset.i) return; const v = parseFloat(t.value); if (isFinite(v) && v > 0) { D.markets[dccy()].vol.atm[+t.dataset.i][+t.dataset.j] = v; changed(); } });
    $('vq-fit').addEventListener('click', () => this.fit(false)); $('vq-use').addEventListener('click', () => this.fit(true));
    $('vq-clr').addEventListener('click', () => { D.markets[dccy()].vol.overrides = {}; changed(); });
  },
  prefill() { const c = dccy(), ev = denv(), cube = ev.cubes[c], e = V('vq-e'), t = V('vq-t'); if (!e || !t) return; const T = R.tenorYears(R.tenor(e)), L = R.tenorYears(R.tenor(t)), F = this.fwd(ev, c, e, t);
    const off = String($('vq-k').value).split(',').map(Number).filter(isFinite); setV('vq-atm', (cube.atmN(T, L) * 1e4).toFixed(1)); $('vq-v').value = off.map(o => (cube.volN(T, L, F, F + o / 1e4) * 1e4).toFixed(1)).join(','); },
  fwd(ev, c, e, t) { const mk = D.markets[c], L = R.swaptionLegs(ev.mkts[c], { index: 'OIS', expiry: e, tenor: t }); return R.swapValue(ev.mkts[c], L.def, 0).par; },
  fit(use) { const c = dccy(), ev = denv(), cfg = D.markets[c].vol, e = V('vq-e'), t = V('vq-t'), T = R.tenorYears(R.tenor(e)), F = this.fwd(ev, c, e, t);
    const off = String($('vq-k').value).split(',').map(Number), vols = String($('vq-v').value).split(',').map(Number), atm = V('vq-atm') / 1e4;
    if (off.length !== vols.length || off.some(x => !isFinite(x)) || vols.some(x => !isFinite(x)) || !(atm > 0)) { $('vq-fr').innerHTML = '<span class="err">Enter matching offsets and vols, and an ATM vol.</span>'; return; }
    const r = R.sabrFit(F, T, off.map(o => F + o / 1e4), vols.map(v => v / 1e4), cfg.beta, cfg.shift, atm);
    $('vq-fr').innerHTML = `Fit on ${r.n} strikes: α = ${r.alpha.toFixed(5)}, ρ = ${r.rho.toFixed(3)}, ν = ${r.nu.toFixed(3)}, RMSE ${r.rmseBp.toFixed(2)} bp.${use ? ' Saved for this cell.' : ''}`;
    if (use) { cfg.overrides = cfg.overrides || {}; cfg.overrides[e + '|' + t] = { rho: r.rho, nu: r.nu }; const i = cfg.expiries.indexOf(e), j = cfg.tenors.indexOf(t); if (i >= 0 && j >= 0) cfg.atm[i][j] = +(atm * 1e4).toFixed(2); changed(); } },
  onMarket() { dirty.add('vol'); this._pre = false; },
  run() {
    const c = dccy(), cfg = D.markets[c].vol, ev = denv(), cube = ev.cubes[c];
    $('vq-ill').innerHTML = cfg.illustrative ? pill('illustrative placeholder, not market data: paste your own quotes') : okTag('user quotes');
    const se = $('vq-e'), st = $('vq-t'), e0 = se.value || '1Y', t0 = st.value || '10Y';
    se.innerHTML = cfg.expiries.map(x => `<option${x === e0 ? ' selected' : ''}>${x}</option>`).join(''); st.innerHTML = cfg.tenors.map(x => `<option${x === t0 ? ' selected' : ''}>${x}</option>`).join('');
    if (!cfg.expiries.includes(e0)) se.value = '1Y'; if (!cfg.tenors.includes(t0)) st.value = '10Y';
    setV('vq-beta', cfg.beta); setV('vq-shift', +(cfg.shift * 100).toFixed(3)); if (!this._pre) { this._pre = true; this.prefill(); }
    const e = se.value, t = st.value, T = R.tenorYears(R.tenor(e)), L = R.tenorYears(R.tenor(t)), F = this.fwd(ev, c, e, t), s = cube.sabrAt(T, L, F);
    $('vq-kpi').innerHTML = [kpi(`${e}×${t} forward`, pct(F, 3), 'n'), kpi('ATM normal vol', (s.atmN * 1e4).toFixed(1) + ' bp'), kpi('α (solved)', s.alpha.toFixed(4)), kpi('ρ', s.rho.toFixed(3)), kpi('ν', s.nu.toFixed(3), '', s.override ? 'user fit' : 'grid')].join('');
    const lo = Math.max(F - 0.025, -cfg.shift + 0.0005), ks = grid(lo, F + 0.03, 120);
    plot($('vq-fig'), { series: [{ pts: ks.map(k => [k, cube.volN(T, L, F, k) * 1e4]), c: 'var(--pr)', main: true }, { pts: [[F, s.atmN * 1e4]], c: 'var(--ca)', dots: true, r: 5 }], xf: x => (x * 100).toFixed(1) + '%', yf: y => y.toFixed(0), xl: 'strike', label: 'smile' });
    legend('vq-leg', [[`SABR normal vol (bp) for ${e}×${t}`, 'var(--pr)'], ['ATM', 'var(--ca)']]);
    const den = R.density(cube, T, L, F), neg = den.filter(([, d]) => d < -1e-8);
    plot($('vq-den'), { series: [{ pts: den, c: 'var(--ink)', main: true }], xf: x => (x * 100).toFixed(1) + '%', yf: y => y.toFixed(0), xl: 'swap rate at expiry', label: 'density' });
    $('vq-dn').innerHTML = neg.length ? `<span class="err">Negative density below ${(Math.max(...neg.map(x => x[0])) * 100).toFixed(2)}%: this smile admits butterfly arbitrage there.</span> Hagan's SABR expansion is known to break down in the low-strike wing at long expiries; banks use arbitrage-free SABR variants there.` : 'Density is non-negative across the plotted strikes: no butterfly arbitrage in this cell.';
    $('vq-atmt').innerHTML = `<thead><tr><th>Expiry \\ tenor</th>${cfg.tenors.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${cfg.atm.map((r, i) => `<tr><td>${cfg.expiries[i]}</td>${r.map((v, j) => `<td><input type="number" step="any" inputmode="decimal" style="width:4.6em" data-i="${i}" data-j="${j}" data-nolive="1" value="${v}" aria-label="${cfg.expiries[i]} by ${cfg.tenors[j]}"></td>`).join('')}</tr>`).join('')}</tbody>`;
    const sg = cfg.sabr; table('vq-sg', ['Expiry', ...sg.ten.map(x => `ρ ${x}`), ...sg.ten.map(x => `ν ${x}`)], sg.exp.map((x, i) => [x, ...sg.rho[i].map(v => v.toFixed(2)), ...sg.nu[i].map(v => v.toFixed(2))]));
  }
};

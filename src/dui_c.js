/* ---------- Rates Desk UI: Risk, P&L, XVA & margin, Platform ---------- */
function bars(rows, ccy) { const mx = Math.max(1e-12, ...rows.map(r => Math.abs(r.v)));
  return `<div class="bars">${rows.map(r => `<div class="bar"><span>${esc(r.l)}</span><span class="t"><i style="width:${(100 * Math.abs(r.v) / mx).toFixed(1)}%;background:${r.v >= 0 ? 'var(--pr)' : 'var(--ca)'}"></i></span><span>${short(r.v, ccy)}</span></div>`).join('')}</div>`; }
function heat(id, head, rows, vals) { const el = $(id); if (!el) return; const mx = Math.max(1e-9, ...vals.flat().map(Math.abs));
  el.innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr><td>${r}</td>${vals[i].map(v => `<td style="background:color-mix(in srgb, ${v >= 0 ? 'var(--pr)' : 'var(--ca)'} ${Math.round(45 * Math.abs(v) / mx)}%, transparent)">${Math.abs(v) < 0.5 ? '·' : short(v, '')}</td>`).join('')}</tr>`).join('')}</tbody>`; }
const riskKey = () => JSON.stringify([D.val, D.markets, D.book, D.hol, D.fixings]);
function needRisk(onDone, progId) {
  if (RISK && RISK.key === riskKey()) { onDone(RISK); return; }
  const key = riskKey(), val = dval(); applyHol();
  progress(progId, 0, 'Bumping curve quotes…');
  runSteps(R.riskGen(D.book, D.markets, val, { fixings: D.fixings }), s => progress(progId, s.done / s.total * 0.8, `Risk: ${s.stage || ''}`), (rk, err) => {
    if (err) { progress(progId, null); fail(progId, err); return; }
    const base = rk.pv0; runSteps(R.scenGen(D.book, D.markets, val, { base, fixings: D.fixings }), s => progress(progId, 0.8 + 0.2 * s.done / s.total, 'Stress scenarios…'), (sc, e2) => {
      progress(progId, null); if (e2) { fail(progId, e2); return; } RISK = { key, rk, sc }; onDone(RISK); }); }); }

/* ---------- Risk ---------- */
M.risk = {
  title: 'Risk',
  html: () => `<div class="head2"><div><h2>Sensitivities</h2><p class="lede">Bank-style sensitivities by full revaluation: each curve quote is bumped 1 bp and every curve that depends on it is rebuilt (par delta), each ATM vol cell is bumped 1 bp (vega), plus gamma, one-day theta and stress scenarios.</p></div><div class="kpis" id="rk-kpi"></div></div>
  <div class="row"><button type="button" class="b" id="rk-run">Recompute risk</button><span id="rk-prog" class="note"></span></div>
  <div class="grid"><div><h3>Bucketed delta by curve quote (PV change for +1 bp)</h3><div class="form">${fSel('rk-c', 'Currency', [['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']], 'USD')}</div><div id="rk-bars"></div></div>
  <div><h3>Stress scenarios (full revaluation, USD)</h3><div class="scroll"><table class="stack" id="rk-sc"></table></div><p class="note">Limits and hedge tickets for these numbers are under Risk: Limits and Risk: Hedging.</p></div></div>
  <h3>Vega by expiry and swap tenor (PV change for +1 bp normal vol)</h3><div class="scroll"><table id="rk-vg"></table></div><p class="note" id="rk-vn"></p>
  <h3>Per-trade summary</h3><div class="scroll"><table class="stack" id="rk-tt"></table></div>`,
  init() { $('rk-run').addEventListener('click', () => { RISK = null; this.go(); }); $('rk-c').addEventListener('change', () => this.render());
    $('rk-lf').innerHTML = [['dv01', 'Net DV01'], ['bucket', 'Largest bucket'], ['vega', 'Vega'], ['scen', 'Worst stress loss'], ['im', 'SIMM IM']].map(([k, l]) => fNum('lim-' + k, l, D.limits[k], { u: '$' })).join('');
    $('rk-lf').addEventListener('change', e => { const k = e.target.id.replace('lim-', ''); const v = parseFloat(e.target.value); if (k in D.limits && isFinite(v)) { D.limits[k] = v; dsave(); this.render(); } }); },
  run() { this.go(); },
  go() { needRisk(() => this.render(), 'rk-prog'); },
  render() { if (!RISK) return; const { rk, sc } = RISK, c = V('rk-c'), fx = x => D.markets[x].fx;
    const ks = rk.ccys.map(x => { const s = rk.delta[x].reduce((a, d) => a + d.dv01, 0); return kpi(`${x} DV01`, short(s, x), s >= 0 ? 'n' : 'm', `${short(s / fx(x), 'USD')}; vega ${short(rk.vega[x].total, x)}`); });
    const th = rk.ccys.reduce((a, x) => a + Object.values(rk.theta[x].byTrade).reduce((p, q) => p + (isFinite(q) ? q : 0), 0) / fx(x), 0);
    $('rk-kpi').innerHTML = [...ks, kpi('Theta, 1 business day', short(th, 'USD'), th >= 0 ? 'n' : 'm', 'all currencies, USD')].join('');
    const rows = (rk.delta[c] || []).filter(d => Math.abs(d.dv01) > 0.5).map(d => ({ l: `${d.curve} ${d.label}`, v: d.dv01 }));
    $('rk-bars').innerHTML = rows.length ? bars(rows, c) : '<p class="note">No sensitivity in this currency.</p>';
    const cfg = D.markets[c].vol, vg = rk.vega[c]; if (vg) { heat('rk-vg', ['Expiry \\ tenor', ...cfg.tenors], cfg.expiries, vg.grid); $('rk-vn').textContent = `Total ${c} vega ${fmtM(vg.total, c)} per +1 bp. Flat-vol caps: ${Object.entries(rk.capVega[c] || {}).map(([id, v]) => `${id} ${fmtM(v, c)}`).join(', ') || 'none'}.`; }
    table('rk-sc', ['Scenario', 'P&L (USD)'], sc.map(s => [esc(s.name), `<span class="${sgnCls(s.pnlUSD)}">${short(s.pnlUSD, 'USD')}</span>`]), 'stack');
    const H = R.hedges(rk, D.markets, dval()); table('rk-h', ['Currency', 'Hedge', 'Notional', 'Par rate', 'Bucket DV01 hedged'], Object.entries(H).flatMap(([x, hs]) => [...hs.filter(h => Math.abs(h.bucketDv01 / D.markets[x].fx) > 250).map(h => [x, `${h.side} ${h.tenor} OIS`, short(h.notional, x), pct(h.par, 3), short(h.bucketDv01, x)]), ...(hs.govtDv01 ? [[x, 'Government-curve DV01 (bonds)', '—', '—', short(hs.govtDv01, x)]] : [])]), 'stack');
    const im = SIMMR ? SIMMR.total : NaN, L = R.limitCheck(rk, sc, im, D.limits);
    $('rk-lim').innerHTML = `${L.map(r => `<div class="lim"><div class="lt"><span>${esc(r.k)}</span><span>${short(r.v, 'USD')} of ${short(r.lim, 'USD')}</span></div><div class="t"><i style="width:${Math.min(100, 100 * (r.use || 0)).toFixed(1)}%;background:${r.breach ? 'var(--ca)' : 'var(--pr)'}"></i></div></div>`).join('')}${L.some(r => r.breach) ? '<p class="err">Limit breach: see the red bars.</p>' : '<p class="note">All limits within bounds.</p>'}`;
    table('rk-tt', ['Trade', 'PV', 'DV01 (sum of buckets)', 'Vega', 'Gamma ±10 bp', 'Theta'], D.book.map(t => { const x = t.ccy; if (!rk.delta[x]) return [esc(t.id), '—', '—', '—', '—', '—']; const dv = rk.delta[x].reduce((a, d) => a + (d.by[t.id] || 0), 0), g = rk.gamma[x][t.id], vv = rk.vega[x].byTrade[t.id] || (rk.capVega[x] || {})[t.id] || 0;
      return [`${esc(t.id)} <span class="note">${esc(t.label || '')}</span>`, fmtM(rk.pv0.byId[t.id].pv, x), fmtM(dv, x), vv ? fmtM(vv, x) : '—', g ? fmtM(g.up + g.dn, x) : '—', fmtM(rk.theta[x].byTrade[t.id], x)]; }), 'stack'); }
};

/* ---------- P&L explain ---------- */
let PNL = null;
M.pnl = {
  title: 'P&L',
  html: () => `<div class="head2"><div><h2>P&L explain</h2><p class="lede">Save the market at each close. Then today's P&L is split the way a desk reports it: time (theta at unchanged quotes), curve moves × bucket deltas, gamma, vega, FX, and whatever is left unexplained. A large unexplained line means the risk model is missing something.</p></div><div class="kpis" id="pl-kpi"></div></div>
  <div class="grid"><div><h3>Explanation versus the chosen snapshot (USD)</h3><div id="pl-w"></div><div class="scroll"><table class="stack" id="pl-t"></table></div><h3>Largest contributions from quote moves</h3><div class="scroll"><table class="stack" id="pl-m"></table></div></div>
  <div><h3>Snapshots</h3><div id="pl-list"></div><div class="form"><label class="f" for="pl-lab"><span>Label for a new snapshot</span><input id="pl-lab" data-nolive="1" placeholder="e.g. EOD 30 Nov"></label></div>
  <div class="row"><button type="button" class="b g" id="pl-save">Save today's market</button><button type="button" class="b" id="pl-go">Explain P&L</button></div><p id="pl-prog" class="note"></p>
  <p class="note">The demo snapshot uses real closes from one week earlier (sources under Market data → Checks and export). The sample trades are dated 20 Nov 2026, so they exist at both dates.</p></div></div>`,
  init() {
    $('pl-save').addEventListener('click', () => { const lab = $('pl-lab').value.trim() || `Snapshot ${E.fmtD(dval())}`; D.snaps.push({ id: 's' + Date.now(), label: lab, val: D.val, markets: clone(D.markets) }); if (D.snaps.length > 8) D.snaps.splice(1, 1); dsave(); this.list(); });
    $('pl-list').addEventListener('click', e => { const b = e.target.closest('button[data-del]'); if (b) { D.snaps = D.snaps.filter(s => s.id !== b.dataset.del); dsave(); this.list(); } });
    $('pl-go').addEventListener('click', () => this.go()); },
  list() { const sel = (document.querySelector('input[name=pl-s]:checked') || {}).value || (D.snaps[0] || {}).id;
    $('pl-list').innerHTML = D.snaps.length ? D.snaps.map(s => `<label class="c"><input type="radio" name="pl-s" value="${esc(s.id)}" data-nolive="1"${s.id === sel ? ' checked' : ''}><span>${esc(s.label)} — valued ${E.fmtD(E.parseDate(s.val))}</span>${s.demo ? '' : ` <button type="button" class="b g" data-del="${esc(s.id)}">Delete</button>`}</label>`).join('') : '<p class="note">No snapshots yet.</p>'; },
  go() { const id = (document.querySelector('input[name=pl-s]:checked') || {}).value, s = D.snaps.find(x => x.id === id); if (!s) return;
    const A = { markets: s.markets, val: E.parseDate(s.val) }, B = { markets: D.markets, val: dval() }; applyHol();
    if (A.val >= B.val) { $('pl-prog').innerHTML = '<span class="err">The snapshot must be dated before the current valuation date.</span>'; return; }
    progress('pl-prog', 0, 'Risk at the snapshot…');
    const bookA = D.book.map(t => R.termsAsOf(t, A.val)).filter(Boolean); // positions as they stood at the snapshot; trading since is shown separately
    runSteps(R.riskGen(bookA, A.markets, A.val, { fixings: D.fixings }), st => progress('pl-prog', st.done / st.total * 0.9, `Risk at the snapshot: ${st.stage || ''}`), (rA, err) => {
      if (err) { fail('pl-prog', err); return; } try { const ex = R.explain(bookA, A, B, { riskA: rA, fixings: D.fixings }), lp = R.lifecyclePnl(D.book, denv(), A.val, B.val);
        let lusd = 0; Object.values(lp.by).forEach(x => { if (isFinite(x.pnl)) lusd += x.pnl / D.markets[x.ccy].fx; }); PNL = { s, ex, lp, lusd }; D.pnlLast = { at: new Date().toISOString(), fromVal: s.val, toVal: D.val, usd: ex.totUSD.actual + lusd }; dsave(); dirty.add('today'); progress('pl-prog', null); this.render(); } catch (e) { fail('pl-prog', e); } }); },
  run() { this.list(); this.render(); },
  render() { if (!PNL) { $('pl-kpi').innerHTML = ''; return; } const t = PNL.ex.totUSD, parts = [['Theta (time)', t.theta], ['Delta (curve moves)', t.delta], ['Gamma', t.gamma], ['Vega', t.vega], ['FX translation', t.fx], ['Unexplained', t.unexplained]];
    const lt = PNL.lusd || 0, all = t.actual + lt;
    $('pl-kpi').innerHTML = [kpi('Actual P&L (USD)', short(all, 'USD'), all >= 0 ? 'n' : 'm', lt ? `market ${short(t.actual, 'USD')}, trading ${short(lt, 'USD')}` : 'full revaluation'), kpi('Explained', short(t.actual - t.unexplained, 'USD')), (() => { const gross = Math.abs(t.theta) + Math.abs(t.delta) + Math.abs(t.gamma) + Math.abs(t.vega) + Math.abs(t.fx), u = 100 * Math.abs(t.unexplained) / Math.max(gross, 1); return kpi('Unexplained', short(t.unexplained, 'USD'), u > 5 ? 'm' : '', `${u.toFixed(1)}% of the gross explained moves`); })()].join('');
    if (lt) parts.push(['New deals and lifecycle', lt]);
    $('pl-w').innerHTML = bars(parts.map(([l, v]) => ({ l, v })), 'USD') + (PNL.lp && PNL.lp.n ? `<p class="note">Trading since the snapshot (${Object.entries(PNL.lp.by).map(([id, x]) => `${esc(id)} ${x.isNew ? 'new' : x.kinds.map(k => R.EVENTS[k] || k).join(', ').toLowerCase()} ${short(x.pnl, x.ccy)}`).join('; ')}): value now plus cash received, less the trade's value on its earlier terms, all on today's curves. Market moves are explained on the positions held at the snapshot.</p>` : '');
    table('pl-t', ['Currency', 'Actual', 'Theta', 'Delta', 'Gamma', 'Vega', 'Unexplained'], Object.entries(PNL.ex.byCcy).map(([c, r]) => [c, fmtM(r.actual, c), fmtM(r.theta, c), fmtM(r.delta, c), fmtM(r.gamma, c), fmtM(r.vega, c), fmtM(r.unexplained, c)]), 'stack');
    const mv = Object.entries(PNL.ex.byCcy).flatMap(([c, r]) => r.moves.map(m => ({ ...m, c }))).sort((a, b) => Math.abs(b.pnl / D.markets[b.c].fx) - Math.abs(a.pnl / D.markets[a.c].fx)).slice(0, 12);
    table('pl-m', ['Quote', 'Move', 'P&L'], mv.map(m => [`${m.c} ${esc(m.curve)} ${esc(m.label)}`, (m.bp >= 0 ? '+' : '') + m.bp.toFixed(1) + ' bp', fmtM(m.pnl, m.c)]), 'stack'); }
};

/* ---------- XVA and initial margin ---------- */
M.xva = {
  title: 'XVA & IM',
  html: () => `<div class="head2"><div><h2>XVA and initial margin</h2><p class="lede">Counterparty exposure by Hull–White Monte Carlo (calibrated to the ATM cube), with a two-way variation-margin CSA when there is one, then CVA, DVA and funding adjustments. Initial margin follows ISDA SIMM v2.9 for the interest-rate risk class.</p></div><div class="kpis" id="xv-kpi"></div></div>
  <div class="grid"><div><div class="fig" id="xv-fig"></div><div class="legend" id="xv-leg"></div><p class="note" id="xv-note"></p></div>
  <div><div class="form">${fSel('xv-set', 'Netting set', [], '')}${fSel('xv-p', 'Paths', [['1000', '1,000'], ['2000', '2,000'], ['5000', '5,000']], '2000')}${fNum('xv-a', 'Mean reversion', 3, { u: '%' })}</div>
  <div class="row"><button type="button" class="b" id="xv-run">Run exposure</button><span class="note" id="xv-msg"></span></div><div class="scroll"><table class="stack" id="xv-t"></table></div></div></div>
  <h3>Your credit and funding</h3><div class="form">${fNum('ow-cds', 'Own CDS spread', D.own.cdsBp, { u: 'bp' })}${fNum('ow-rec', 'Own recovery', D.own.rec * 100, { u: '%' })}${fNum('ow-f', 'Funding spread over OIS', D.own.fundBp, { u: 'bp' })}</div>
  <h3>Counterparties and CSAs</h3><div class="scroll"><table class="qt" id="xv-cp"></table></div>
  <h3>Initial margin: ISDA SIMM, interest-rate class, by counterparty</h3><div class="row"><button type="button" class="b g" id="xv-simm">Compute SIMM</button><span class="note" id="xv-sp"></span></div><div class="scroll"><table class="stack" id="xv-im"></table></div><p class="note" id="xv-imn"></p>`,
  init() {
    $('xv-run').addEventListener('click', () => this.go());
    $('xv-simm').addEventListener('click', () => this.simm());
    ['ow-cds', 'ow-rec', 'ow-f'].forEach(id => $(id).addEventListener('change', () => { D.own = { cdsBp: V('ow-cds'), rec: V('ow-rec') / 100, fundBp: V('ow-f') }; dsave(); this.render(); }));
    $('xv-cp').addEventListener('change', e => { const t = e.target, c = D.cptys.find(x => x.id === t.dataset.id); if (!c) return; const f = t.dataset.f; c[f] = f === 'csa' || f === 'name' ? t.value : f === 'rec' ? parseFloat(t.value) / 100 : parseFloat(t.value); XV = {}; dsave(); this.cps(); this.render(); }); },
  sets() { const s = new Set(); D.book.forEach(t => { const c = D.cptys.find(x => x.id === t.cpty); if (c && c.csa !== 'ccp' && ['swap', 'swaption', 'bermudan', 'cap', 'cms'].includes(t.type)) s.add(t.cpty + '|' + t.ccy); }); return [...s]; },
  cps() { $('xv-cp').innerHTML = `<thead><tr><th>ID</th><th>Name</th><th>CDS (bp)</th><th>Recovery %</th><th>CSA</th><th>Threshold</th><th>MTA</th><th>MPoR (days)</th></tr></thead><tbody>${D.cptys.map(c => `<tr><td>${esc(c.id)}</td><td><input data-id="${esc(c.id)}" data-f="name" data-nolive="1" value="${esc(c.name)}" aria-label="name"></td>${[['cdsBp', c.cdsBp], ['rec', (c.rec * 100).toFixed(0)]].map(([f, v]) => `<td><input type="number" step="any" style="width:5.5em" data-id="${esc(c.id)}" data-f="${f}" data-nolive="1" value="${v}" aria-label="${f}"></td>`).join('')}
    <td><select data-id="${esc(c.id)}" data-f="csa" data-nolive="1" aria-label="CSA">${[['none', 'No CSA'], ['vm', 'VM, two-way'], ['vm+im', 'VM + SIMM IM'], ['ccp', 'Cleared (CCP)']].map(([v, l]) => `<option value="${v}"${c.csa === v ? ' selected' : ''}>${l}</option>`).join('')}</select></td>${[['th', c.th], ['mta', c.mta], ['mpor', c.mpor]].map(([f, v]) => `<td><input type="number" step="any" style="width:7em" data-id="${esc(c.id)}" data-f="${f}" data-nolive="1" value="${v}" aria-label="${f}"></td>`).join('')}</tr>`).join('')}</tbody>`; },
  run() { this.cps(); const sets = this.sets(), cur = $('xv-set').value; $('xv-set').innerHTML = sets.map(s => { const [cp, c] = s.split('|'); return `<option value="${esc(s)}"${s === cur ? ' selected' : ''}>${esc((D.cptys.find(x => x.id === cp) || {}).name || cp)} — ${c}</option>`; }).join('') || '<option value="">No uncleared OTC trades</option>'; this.render(); },
  go() { const s = V('xv-set'); if (!s) return; const [cp, c] = s.split('|'), cpo = D.cptys.find(x => x.id === cp); $('xv-msg').textContent = 'Simulating…';
    setTimeout(() => { try { const ev = denv(), X = R.exposure(D.book, ev, { cpty: cp, ccy: c, csa: cpo.csa, th: cpo.th, mta: cpo.mta, mpor: cpo.mpor }, { paths: +V('xv-p'), a: V('xv-a') / 100 }); XV[s] = X; $('xv-msg').textContent = ''; this.render(); } catch (e) { fail('xv-msg', e); } }, 20); },
  imProfile(X, cp) { if (!SIMMR || cp.csa !== 'vm+im') return null; const im0 = (SIMMR.byCpty[cp.id] || {}).total || 0, fx = D.markets[X.ccy].fx; const A0 = X.prof[0] ? 1 : 1; void A0;
    const T = X.prof[X.prof.length - 1].t; return t => im0 * fx * Math.max(0, 1 - t / T); },
  render() { const s = V('xv-set'), X = XV[s]; if (!X) { $('xv-kpi').innerHTML = ''; $('xv-t').innerHTML = ''; plot($('xv-fig'), { series: [] }); $('xv-note').textContent = s ? 'Run the exposure for this netting set.' : ''; return; }
    const cp = D.cptys.find(x => x.id === X.cpty), x = R.xvaFromProfile(X, cp, D.own, this.imProfile(X, cp)), c = X.ccy;
    $('xv-kpi').innerHTML = [kpi('CVA', fmtM(x.cva, c), 'm', `${cp.cdsBp} bp CDS, ${(cp.rec * 100).toFixed(0)}% recovery`), kpi('DVA', fmtM(x.dva, c), 'n'), kpi('FVA', fmtM(x.fca + x.fba, c), '', `cost ${fmtM(x.fca, c)}, benefit ${fmtM(x.fba, c)}`), kpi('Peak PFE 95%', short(x.peakPFE, c)), kpi('Basel EEPE', short(x.eepe, c))].join('');
    plot($('xv-fig'), { series: [{ pts: X.prof.map(r => [r.t, r.EE]), c: 'var(--pr)', main: true }, { pts: X.prof.map(r => [r.t, r.PFE95]), c: 'var(--ca)' }, { pts: X.prof.map(r => [r.t, r.NEE]), c: 'var(--mut)', dash: true }], xf: t => t + 'y', yf: y => short(y, c), ml: 66, xl: 'years', label: 'exposure' });
    legend('xv-leg', [['Expected exposure', 'var(--pr)'], ['PFE 95%', 'var(--ca)'], ['Expected negative exposure', 'var(--mut)', true]]);
    table('xv-t', ['Adjustment', 'Value'], [['CVA (counterparty default)', fmtM(x.cva, c)], ['DVA (own default)', fmtM(x.dva, c)], ['FCA (funding cost)', fmtM(x.fca, c)], ['FBA (funding benefit)', fmtM(x.fba, c)], ['MVA (funding of posted IM)', cp.csa === 'vm+im' ? (SIMMR ? fmtM(x.mva, c) : 'compute SIMM first') : '—'], ['Total XVA', `<b>${fmtM(x.total, c)}</b>`], ['Model value of these trades at t = 0', fmtM(X.v0, c)]], 'stack');
    $('xv-note').textContent = `${X.paths.toLocaleString()} antithetic paths, Hull–White a = ${(X.a * 100).toFixed(2)}%, σ = ${(X.sigma * 1e4).toFixed(1)} bp (fitted to ATM 2Y×5Y, 5Y×5Y and 10Y×10Y). Trades: ${X.items.join(', ')}. ${X.notes.join('. ')}${X.notes.length ? '.' : ''} ${cp.csa === 'vm' || cp.csa === 'vm+im' ? `Collateral lags exposure by the ${cp.mpor}-day margin period of risk.` : 'No collateral.'} Exposures within one currency only; cross-currency netting needs FX simulation (next build).`; },
  simm() { $('xv-sp').textContent = ''; needRisk(r => { const out = { byCpty: {}, total: 0 };
      D.cptys.filter(c => c.csa !== 'ccp').forEach(c => { const ids = D.book.filter(t => t.cpty === c.id).map(t => t.id); if (!ids.length) return; const S = R.simmInputs(r.rk, ids, D.markets); const im = R.simmIR(S); out.byCpty[c.id] = im; out.total += im.total; });
      SIMMR = out; this.simmRender(); dirty.add('risk'); }, 'xv-sp'); },
  simmRender() { if (!SIMMR) return; const thr = 50e6 * 1.1229;
    table('xv-im', ['Counterparty', 'Delta', 'Vega', 'Curvature', 'IR SIMM (USD)'], Object.entries(SIMMR.byCpty).map(([id, im]) => [esc((D.cptys.find(x => x.id === id) || {}).name || id), short(im.delta, 'USD'), short(im.vega, 'USD'), short(im.curvature, 'USD'), `<b>${short(im.total, 'USD')}</b>`]), 'stack');
    $('xv-imn').innerHTML = `${esc(R.SIMM.version)}. Delta to par-rate buckets mapped linearly onto the 12 SIMM vertices; OIS and term curves are separate sub-curves (97.2% correlated); vega uses ATM vol × vega by option expiry. INR sits in SIMM's high-volatility group. Regulatory exchange of IM applies only above the €50m threshold (about ${short(thr, 'USD')}) and only for firms in scope of the uncleared-margin rules; cleared trades post the CCP's own margin instead, which SIMM does not model. Using SIMM commercially needs an ISDA licence.`; }
};

/* ---------- Platform: validation, scorecard, roadmap ---------- */
M.platform = {
  title: 'Platform',
  html: () => `<h2>Checks and export</h2><p class="lede">Check this page's maths in the browser, export the desk for the Python + QuantLib check, and see how it compares with a bank's rates platform.</p>
  <h3>Live self-checks in this browser</h3>
  <div class="row"><button type="button" class="b" id="pf-live">Run the live self-checks in this browser</button><span class="note" id="pf-lm"></span></div><div class="scroll"><table class="stack" id="pf-l"></table></div>
  <h3>Export for the Python + QuantLib check</h3><p class="note">Copies the whole Desk (market quotes, conventions, holidays, fixings, book) and this browser's results. Save it as <code>my_export.json</code> in the Python kit's <code>samples</code> folder and run <code>python validate.py my_export.json</code>: QuantLib rebuilds everything independently and prints the differences.</p>
  <div class="row"><button type="button" class="b" id="pf-exp">Create export</button><button type="button" class="b g" id="pf-copy">Copy to clipboard</button><span class="note" id="pf-em"></span></div><textarea id="pf-json" data-nolive="1" aria-label="Export JSON"></textarea>
  <h3>Independent checks against QuantLib 1.44 (last run 2 Dec 2026)</h3><div class="scroll"><table class="stack" id="pf-v"></table></div>
  <h3>2021 ISDA Definitions: what the engine follows</h3><p class="note">Section numbers refer to the 2021 ISDA Interest Rate Derivatives Definitions. The engine implements the calculation rules; it does not reproduce the text. Trade-level choices are under "Conventions" on the Pricer.</p><div class="scroll"><table class="stack" id="pf-i"></table></div>
  <h3>How far this is from a bank's rates platform</h3><p class="note">What a bank stack has that this does not, and the build order from here to running a fund.</p><div class="scroll"><table class="stack" id="pf-s"></table></div>
  <h3>Data used and where it came from</h3><ul class="note" id="pf-d"></ul>`,
  init() { $('pf-live').addEventListener('click', () => this.live());
    $('pf-exp').addEventListener('click', () => { try { applyHol(); const o = R.exportForPython({ val: D.val, markets: D.markets, fixings: D.fixings, book: D.book }); try { const mo = modelExport(); if (Object.keys(mo).length) o.models = mo; } catch (e) { /* models not calibrated yet */ } $('pf-json').value = JSON.stringify(o); $('pf-em').textContent = `${(JSON.stringify(o).length / 1024).toFixed(0)} KB ready.`; } catch (e) { fail('pf-em', e); } });
    $('pf-copy').addEventListener('click', async () => { const t = $('pf-json').value; if (!t) { $('pf-em').textContent = 'Create the export first.'; return; } try { await navigator.clipboard.writeText(t); $('pf-em').textContent = 'Copied.'; } catch (e) { $('pf-json').select(); $('pf-em').textContent = 'Select-all is on: copy with Ctrl+C.'; } }); },
  run() {
    table('pf-v', ['Check', 'Result', 'Status'], [
      ['Holiday calendars 2020–2080: US SOFR (SIFMA), UK, TARGET', 'Identical holiday sets to QuantLib (712, 491 and 294 days)', okTag('match')],
      ['OIS curves USD, EUR, GBP, INR (flat forward, same quotes)', 'Discount factors within 6e-13; pillar dates identical', okTag('match')],
      ['EURIBOR 6M projection curve, €STR discounting (dual curve)', 'Discount factors within 2.4e-13', okTag('match')],
      ['EURIBOR 3M and 1M curves (deposit, FRAs written 3x6 and so on, swaps)', 'Discount factors within 4.5e-13 of QuantLib FraRateHelper and SwapRateHelper builds', okTag('match')],
      ['FRAs and short first periods, 2021 ISDA §4.7 and §6.10: 8 FRAs (two seasoned) and 4 EURIBOR swaps', 'Standard FRAs identical to QuantLib\'s ForwardRateAgreement. QuantLib has no interpolated stub or broken-period FRA, so those were checked against the §6.10 formula run on QuantLib\'s rebuilt curves and calendar: all within 0.000 bp of notional', okTag('match')],
      ['SABR normal and shifted-lognormal formulas, 32 cases', 'Max differences 5e-18 and 1e-16', okTag('match')],
      ['Hull–White European swaptions (4 cases)', 'Within 2.3e-7 relative of QuantLib Jamshidian', okTag('match')],
      ['Hull–White Bermudan 10NC2, tree at 64 steps a year', 'Within 0.02–0.06% of QuantLib finite differences', okTag('match')],
      ['Monotone convex interpolation', 'Own Hagan–West (2006); QuantLib\'s convex-monotone variant differs by design (up to 10 bp in forwards). Both reprice every quote.', pill('different method')],
      ['Exposure Monte Carlo', 'Discounted EE of a swap matches the analytic swaption value within MC error; E[D·P] = P(0,T) within 2e-4', okTag('match')],
      ['Day Count Fractions, 2021 ISDA §4.6 (10 conventions; Act/Act (ICMA) on 372 schedule periods with stubs)', 'Identical to QuantLib on 490 date pairs (largest gap 1e-16). Act/365L checked by hand: QuantLib has no such counter', okTag('match')],
      ['Overnight rate methods, §7.3 and §7.4: 14 swaps (lookback, observation shift, lockout, averaging, leg overrides; USD, EUR, GBP; seasoned)', 'Within 0.00001 of a currency unit of QuantLib OvernightLeg. QuantLib cannot price averaging with lookback, shift or lockout, so those three were checked against the ISDA daily formula run on QuantLib\'s own index and curve. A lockout of L days in the Definitions is QuantLib\'s lockoutDays = L − 1', okTag('match')],
      ['Cash-settled swaptions, §18.2.6 and §18.2.7 (4 trades)', 'Par Yield Curve cash annuity identical to an independent Python calculation; the replication matches direct integration within 1e-7; Collateralized Cash Price equals physical', okTag('match')],
      ['Whole sample book re-priced in QuantLib from this page\'s export (Python kit)', 'Every curve within 6e-13 in discount factors (Treasury, Bund and gilt curves included). Seasoned OIS and EURIBOR swaps, the swaption, the future and the Treasury identical to the dollar; Bermudan within $34 on $893k (tree vs finite differences). Caps and CMS not yet covered by the kit.', okTag('match')]]);
    table('pf-i', ['Section', 'Topic', 'In this platform', 'Status'], [
      ['§3.1.8–3.1.12', 'Payment Dates, Delayed Payment, Business Day Conventions', 'Following, Modified Following, Preceding, No Adjustment; payment delay in business days after the period end', okTag('done')],
      ['§3.1.13', 'FRN Convention', 'Not offered', pill('not yet')],
      ['§4.6.1', 'Day Count Fractions', '1/1, Actual/Actual (ISDA), Actual/Actual (ICMA) with stubs, Actual/365 (Fixed), Actual/360, 30/360, 30E/360, 30E/360 (ISDA), Act/365L, Calculation/252', okTag('done')],
      ['§4.6.1', 'RBA Bond Basis', 'Not offered (Australian dollar only)', pill('not yet')],
      ['§4.7.2, §4.7.5', 'FRA Discounting and FRA Yield Discounting', 'FRA trades on EURIBOR settle on the start date with either method; seasoned FRAs use the published fixing', okTag('done')],
      ['§4.7.1', 'Discounting of swap amounts (zero-coupon style)', 'Not offered', pill('not yet')],
      ['§4.8', 'Rounding of percentages and amounts', 'Optional per swap: set floating rates to 0.00001%, amounts to 0.01', okTag('done')],
      ['§4.9', 'Straight, Flat and Spread Exclusive Compounding of term-rate legs', 'Not offered', pill('not yet')],
      ['§6.10', 'Linear Interpolation', 'Short first periods on EURIBOR legs and broken-period FRAs interpolate between the nearest tenors (1M, 3M, 6M) by calendar days; per trade you can switch to the index curve', okTag('done')],
      ['§7.3', 'Overnight Rate Compounding: OIS Compounding, with Lookback, with Observation Period Shift, with Lockout', 'Per swap, with the number of days (5 if not set, as the Definitions provide); seasoned periods use stored fixings', okTag('done')],
      ['§7.4', 'Overnight Rate Averaging: the same four variants', 'Per swap; arithmetic, day-weighted', okTag('done')],
      ['§7.2.3–7.2.4', 'Daily Floored and Capped Rates', 'Not offered (they are options on each daily rate)', pill('not yet')],
      ['§7.5–7.7', 'Index Methods (compounded index)', 'Valued as the equivalent compounding method; index rounding is not modelled', pill('partial')],
      ['§8–9', 'Fallbacks: temporary non-publication, cessation, bespoke triggers', 'A missing past fixing uses the latest published rate and is flagged on the trade', pill('partial')],
      ['§17', 'Exercise of swaptions', 'European exercise when in the money; Bermudan exercise by the Hull–White tree', okTag('done')],
      ['§18.2.6', 'Collateralized Cash Price', 'Cash-settled swaption valued as physical (the amount is the OIS-discounted swap value)', okTag('done')],
      ['§18.2.7', 'Par Yield Curve – Unadjusted', 'Cash annuity at the settlement rate on unadjusted dates; convexity by smile replication', okTag('done')],
      ['§18.2.1–18.2.5', 'Mid-market Valuation and Replacement Value (dealer polls)', 'Not modelled; close to physical value before bid–offer', pill('not yet')]]);
    table('pf-s', ['Capability', 'Bank stack', 'Here now', 'Gap'], [
      ['Curves', 'OIS + term + basis + futures + meeting-date steps, intraday', 'OIS, dual-curve term, futures with convexity, govt curves; 3 interpolations; real calendars', 'Meeting-date steps, cross-currency basis, live feeds'],
      ['Vol', 'Full cube from broker quotes, arbitrage-free SABR, cap/floor surfaces', 'ATM matrix + SABR smile, calibration, arbitrage check', 'Real quotes, caplet stripping, arbitrage-free SABR'],
      ['Exotics', 'Bermudans, CMS spread options, callables, range accruals on calibrated models', 'Bermudans (HW tree), CMS (TSR replication)', 'Time-dependent σ, LMM/multi-factor, callable bonds'],
      ['Risk & P&L', 'Bucketed par risk, vega cube, VaR/ES, official P&L attribution', 'Par delta, vega, gamma, theta, stresses, P&L explain, limits, hedges', 'Historical VaR/ES (needs data history), intraday'],
      ['XVA & margin', 'Multi-asset exposure engines, KVA, SA-CCR, CCP margin replication', 'HW exposure, CVA/DVA/FVA/MVA, VM CSA, SIMM v2.9 IR', 'Cross-currency, KVA/SA-CCR, CCP margin'],
      ['Trade lifecycle', 'Booking, fixings, confirmations, settlement, CSA management', 'Booking with trade dates and 2021 ISDA conventions (day counts, overnight methods, payment delay, rounding, cash settlement); fixings proxied when missing', 'Fixing history, cash-flow settlement, confirmations, audit trail'],
      ['Data', 'Licensed real-time and history (Bloomberg, LSEG, ICE, brokers)', 'Dated free snapshots; paste-in', 'Free history via the Python kit; vendor data later'],
      ['Buy-side research', 'Strategist and quant teams; years of tick and curve history', 'Carry and roll, meeting-by-meeting policy path versus your view, fitted-curve and PCA relative value, z-scores and half-lives, implied versus realised vol, a dated idea journal', 'Swap and vol history (paid data); systematic backtests'],
      ['Governance', 'Independent model validation, model inventory, controls', 'QuantLib cross-checks, live self-checks', 'Second-line review before real money']]);
    $('pf-d').innerHTML = Object.values(D.markets).flatMap(m => m.curves.map(c => `<li>${esc(m.ccy)} ${esc(c.label)}: ${esc(c.source || '')} (${esc(c.asOf || '')}).</li>`)).join('') +
      `<li>P&L demo snapshot: ${esc(R.DEMO_T1.label)}; BlueGamma history columns; EURIBOR 6M 23 Nov from the Bank of Finland.</li><li>EURIBOR 1M, 3M and 6M fixings 2–30 Nov 2026: Bank of Finland daily Euribor rates (used for running periods and seasoned FRAs).</li><li>SIMM parameters: ${esc(R.SIMM.source)}</li><li>Vol cubes, counterparty CDS spreads, own credit and the sample book are illustrative.</li><li>Policy rates for context: RBI repo 5.50% after the 7 Oct 2026 hike; Bank Rate 4.00%; ECB deposit rate 2.50%.</li>`; },
  live() { const out = [], ev = denv(), add = (k, ok, d) => out.push([k, d, ok ? okTag('pass') : pill('fail')]);
    try {
      for (const c in ev.mkts) { const m = Math.max(...Object.values(ev.mkts[c].curves).flatMap(x => x.insts.map(i => Math.abs(i.err)))); add(`${c} curves reprice their quotes`, m < 1e-10, `max error ${m.toExponential(1)}`); }
      const c = 'USD', mkt = ev.mkts[c], cube = ev.cubes[c], val = dval();
      { /* term-structure models (Models tab): exact co-terminal fit, bond martingale, PDE against closed form */
        const T4 = D.book.find(t => t.type === 'bermudan' && t.ccy === 'USD'); if (T4) { const r = R.resolve(T4, D.markets.USD), B = R.bermudan(mkt, cube, { index: r.idx, startDate: r.sp, firstEx: T4.firstEx, tenor: T4.tenor, K: T4.K, payer: T4.payer, notional: 1, long: true, a: T4.a ?? 0.03, method: 'tree' }), inp = R.bermInputs(mkt, cube, B, null), bt = MDL.hwtBoot(inp.P0, B.a, inp.hwCells), err = Math.max(...bt.fit.map(f => Math.abs(f.model / f.market - 1)));
          add('Hull–White σ(t) reprices every co-terminal swaption', err < 1e-8, `largest relative error ${err.toExponential(1)} over ${bt.fit.length} expiries`);
          const hm = MDL.hwt(inp.P0, B.a, [], [B.sigma]), pd = MDL.pdeBerm(hm, inp.pde, { nx: 401, npy: 100 }).v; add('Bermudan: PDE agrees with the desk tree at the same σ', Math.abs(pd / B.unit - 1) < 2e-4, `${(pd * 1e4).toFixed(3)} vs ${(B.unit * 1e4).toFixed(3)} bp of notional`); }
        const g = MDL.g2(t => mkt.disc.df(t), { a: 0.5, b: 0.03, sig: 0.01, eta: 0.008, rho: -0.7 }), q = g.mom(3, 3), ka = g.ka(3, 10), kb = g.kb(3, 10), lhs = g.lnA(3, 10) - ka * q.mx - kb * q.my + 0.5 * (ka * ka * q.vx + kb * kb * q.vy + 2 * ka * kb * q.cxy), rhs = Math.log(mkt.disc.df(10) / mkt.disc.df(3));
        add('G2++ bond prices are martingales under the forward measure (book ch. 7)', Math.abs(lhs - rhs) < 1e-12, `log difference ${(lhs - rhs).toExponential(1)}`); }
      const sp = p => R.swaptionPV(mkt, cube, { index: 'OIS', expiry: '2Y', tenor: '5Y', K: 4.6, payer: p, notional: 1 }), pay = sp(true), rec = sp(false), fwdv = pay.A * (pay.F - 0.046);
      add('Payer − receiver = forward swap (put–call parity)', Math.abs(pay.pv - rec.pv - fwdv) < 1e-12, `residual ${(pay.pv - rec.pv - fwdv).toExponential(1)}`);
      const s = cube.sabrAt(1, 10, 0.045); add('SABR reproduces the ATM quote', Math.abs(R.sabrN(0.045, 0.045, 1, s.alpha, s.beta, s.nu, s.rho, s.shift) - s.atmN) < 1e-12, `${(s.atmN * 1e4).toFixed(2)} bp`);
      const cp = R.cmsLeg(mkt, cube, { cmsTenor: '10Y', tenor: '5Y', freqMonths: 12, leg: 'cap', K: 4.6, notional: 1 }), fl = R.cmsLeg(mkt, cube, { cmsTenor: '10Y', tenor: '5Y', freqMonths: 12, leg: 'floor', K: 4.6, notional: 1 }), sw = R.cmsLeg(mkt, cube, { cmsTenor: '10Y', tenor: '5Y', freqMonths: 12, leg: 'swap', K: 4.6, notional: 1 });
      add('CMS cap − floor = CMS swap', Math.abs(cp.pv - fl.pv - sw.pv) < 1e-12, `residual ${(cp.pv - fl.pv - sw.pv).toExponential(1)}`);
      const b = R.bermudan(mkt, cube, { index: 'OIS', firstEx: '2Y', tenor: '10Y', K: 4.4, payer: false, notional: 1, a: 0.03 }); add('Bermudan ≥ most valuable co-terminal European (model prices)', b.unit >= Math.max(...b.co.map(e => e.model)) - 1e-10, `${(b.unit * 1e4).toFixed(2)} vs ${(Math.max(...b.co.map(e => e.model)) * 1e4).toFixed(2)} bp of notional`);
      const X = R.exposure([{ id: 'chk', type: 'swap', ccy: 'USD', index: 'OIS', start: 'spot', tenor: '10Y', K: 4.5, payFixed: true, notional: 1e8, cpty: 'chk', tradeDate: D.val }], ev, { cpty: 'chk', ccy: 'USD', csa: 'none' }, { paths: 2000, check: true });
      const errs = X.prof.filter(r => r.EEdA > 1e5).map(r => Math.abs(r.EEd / r.EEdA - 1)); add('Monte Carlo EE matches analytic swaption values', Math.max(...errs) < 0.05, `max relative gap ${(100 * Math.max(...errs)).toFixed(2)}% (2,000 paths)`);
      X.mart.forEach(m => add(`Martingale test E[D(t)P(t,${m.T})] = P(0,${m.T})`, Math.abs(m.mc / m.P0 - 1) < 2e-3, `${m.mc.toFixed(6)} vs ${m.P0.toFixed(6)}`)); void val;
      const rr = [[0.09876541, 0.0987654], [0.09876545, 0.0987655], [-0.09876541, -0.0987654], [-0.09876545, -0.0987655]].every(([a, b2]) => Math.abs(R.roundRate(a) - b2) < 1e-15);
      add('ISDA §4.8.1 rounding examples (9.876541% → 9.87654%, 9.876545% → 9.87655%, and the negatives)', rr, rr ? 'all four as in the Definitions' : 'mismatch');
      const sw0 = cv => R.price({ id: 'k', type: 'swap', ccy: 'USD', index: 'OIS', start: 'spot', tenor: '5Y', K: 4.4, payFixed: true, notional: 1e8, tradeDate: D.val, conv: cv }, ev).pv, base0 = sw0(null);
      [['shift', 'Observation Period Shift'], ['lookback', 'Lookback'], ['lockout', 'Lockout']].forEach(([m, l]) => { const v = sw0({ on: m, L: m === 'lockout' ? 1 : 0 }); add(`${l} with ${m === 'lockout' ? 1 : 0} day equals standard OIS compounding`, Math.abs(v - base0) < 1e-6, `difference ${(v - base0).toExponential(1)} on 100m`); });
      const avg = sw0({ avg: true }); add('Averaging pays less than compounding when rates are positive (pay-fixed side)', avg < base0, `${fmtM(avg - base0, 'USD')} on 100m 5Y`);
      if (ev.mkts.EUR && ev.mkts.EUR.curves.E3M) { const fr = R.price({ id: 'k', type: 'fra', ccy: 'EUR', index: 'E3M', start: '3M', end: '6M', K: '', payFixed: true, notional: 1e8, tradeDate: D.val }, ev);
        const fr2 = R.price({ id: 'k', type: 'fra', ccy: 'EUR', index: 'E3M', start: '3M', end: '6M', K: fr.R * 100, payFixed: true, notional: 1e8, tradeDate: D.val }, ev);
        add('An FRA struck at its own rate is worth zero (FRA Discounting)', Math.abs(fr2.pv) < 1e-6, `rate ${pct(fr.R, 4)}, value ${fr2.pv.toExponential(1)} on 100m`);
        const em = ev.mkts.EUR, S0 = R.adj(E.addMonths(R.addBD(dval(), 2, 'TARGET'), 3, false), 'MF', 'TARGET'), e3 = R.adj(E.addMonths(S0, 3, false), 'MF', 'TARGET'), ip = R.interpRate(em, S0, e3, R.addBD(S0, -2, 'TARGET'), D.fixings, null), c3 = em.proj('E3M');
        add('Interpolated Rate equals EURIBOR 3M when the period is exactly 3 months (§6.10)', Math.abs(ip.rate - (c3.dfD(S0) / c3.dfD(e3) - 1) / E.yf('ACT/360', S0, e3)) < 1e-14, ip.how); }
      const fz = R.feedNormalize({ calendar: [{ date: '2026-12-04', event: '<b>x</b>', source: 'javascript:alert(1)' }, { date: 'bad', event: 'y' }], news: [{ summary: 'z', source: 'http://insecure.example' }] });
      add('Digest reader drops malformed dates and every link that is not https', fz.calendar.length === 1 && fz.calendar[0].source === '' && fz.news[0].source === '', `${fz.calendar.length} of 2 events kept, links removed`);
      add('Consensus text is read as numbers (175K, 3.1%, −0.2)', R.numOf('175K') === 175 && R.numOf('3.1%') === 3.1 && R.numOf('−0.2') === -0.2, 'surprise = actual − consensus');
    } catch (e) { add('Self-check run', false, e.message); }
    table('pf-l', ['Check', 'Result', 'Status'], out); $('pf-lm').textContent = `${out.filter(r => /pass/.test(r[2])).length} of ${out.length} passed.`; }
};

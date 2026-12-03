/* ---------- Rates Desk UI: buy-side fund layer — Carry & roll, Policy path, Relative value, Vol RV, Ideas ---------- */
D.hist = D.hist || {}; D.ideas = D.ideas || []; D.views = D.views || {};
const ccyName = c => `${D.markets[c].name} (${c})`;
const histOf = c => { const t = histText(c); if (!t) return null; try { return R.parseHistory(t); } catch (e) { return null; } };
let HA = {}; // cached history analytics per currency
function hAnalytics(c) { const t = histText(c); if (!t) return null; if (HA[c] && HA[c].t === t) return HA[c].a; try { const a = R.histAnalytics(R.parseHistory(t), { look: 252 }); HA[c] = { t, a }; return a; } catch (e) { HA[c] = { t, a: { error: e.message } }; return HA[c].a; } }
const sBp = (x, d = 1) => isFinite(x) ? (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d) + ' bp' : '—';
const cBp = (x, d = 1) => isFinite(x) ? `<span class="${sgnCls(x)}">${sBp(x, d)}</span>` : '—';

/* ---------- Carry and roll-down ---------- */
M.carry = {
  title: 'Carry & roll',
  html: () => `<div class="head2"><div><h2>Carry and roll-down</h2><p class="lede">What each position earns if the <b id="ca-ccy"></b> curve stays where it is: carry (fixed rate minus the funding rate locked over the horizon) plus roll-down (the swap ages into a shorter, lower- or higher-yielding point). All figures are in basis points of rate per unit of DV01, from the receiver's side, so they compare across tenors.</p></div><div class="kpis" id="ca-kpi"></div></div>
  <div class="form">${fSel('ca-h', 'Horizon', [['1', '1 month'], ['3', '3 months'], ['6', '6 months'], ['12', '12 months']], '3')}${fSel('ca-f', 'Swap starts', [['0', 'Spot'], ['3', '3M forward'], ['6', '6M forward'], ['12', '1Y forward'], ['24', '2Y forward']], '0')}${fSel('ca-i', 'Floating index', [['OIS', 'Overnight (OIS)']], 'OIS')}</div>
  <div class="grid"><div><h3>Outright receivers</h3><div id="ca-bars"></div><div class="scroll"><table class="stack" id="ca-t"></table></div></div>
  <div><h3>Curve trades (DV01-matched)</h3><div class="scroll"><table class="stack" id="ca-c"></table></div><h3>Butterflies</h3><div class="scroll"><table class="stack" id="ca-fl"></table></div>
  <p class="note">A payer's carry and roll is the negative of the receiver's. Breakeven: the rise in rates over the horizon that cancels the carry and roll, roughly equal to the total in bp. Curve trades receive the short leg and pay the long leg (a steepener); flip the sign for the flattener.</p></div></div>`,
  init() { bindInputs('p-carry', () => runMod('carry')); },
  onMarket() { dirty.add('carry'); },
  run() { const c = dccy(), mk = D.markets[c], ev = denv(), mkt = ev.mkts[c]; $('ca-ccy').textContent = ccyName(c);
    const terms = Object.entries(mk.terms || {}).filter(([k, t]) => mk.curves.some(cv => cv.id === t.curve)), cur = $('ca-i').value;
    $('ca-i').innerHTML = [['OIS', `${mk.ois.index} (OIS)`], ...terms.map(([k, t]) => [k, t.name])].map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const r = R.carryRoll(mkt, mk, { h: +V('ca-h'), fwd: +V('ca-f'), index: $('ca-i').value || 'OIS' });
    const best = r.rows.reduce((a, b) => b.total > a.total ? b : a), worst = r.rows.reduce((a, b) => b.total < a.total ? b : a), bc = [...r.pairs].sort((a, b) => Math.abs(b.total) - Math.abs(a.total))[0];
    $('ca-kpi').innerHTML = [kpi('Best receiver', best.label, 'n', `${sBp(best.total)} over ${r.h}M`), kpi('Best payer', worst.label, 'm', `${sBp(-worst.total)} over ${r.h}M`), bc ? kpi('Largest curve carry', bc.name.replace(' steepener', ''), '', `${bc.total >= 0 ? 'steepener' : 'flattener'} ${sBp(Math.abs(bc.total))}`) : '', kpi(`${r.h}M funding rate`, pct(r.rh, 3), '', 'locked for the horizon')].join('');
    const mx = Math.max(1e-9, ...r.rows.map(x => Math.abs(x.total)));
    $('ca-bars').innerHTML = `<div class="bars">${r.rows.map(x => `<div class="bar"><span>${x.label}</span><span class="t"><i style="width:${(100 * Math.abs(x.total) / mx).toFixed(1)}%;background:${x.total >= 0 ? 'var(--pr)' : 'var(--ca)'}"></i></span><span>${sBp(x.total)}</span></div>`).join('')}</div>`;
    table('ca-t', ['Tenor', 'Par rate', 'Carry', 'Roll-down', 'Total', 'Annualised'], r.rows.map(x => [x.label, pct(x.par, 3), sBp(x.carry), sBp(x.roll), cBp(x.total), sBp(x.annual)]), 'stack');
    table('ca-c', ['Trade', 'Level now', 'Carry + roll'], r.pairs.map(p => [`${esc(p.name)} <span class="note">${esc(p.legs)}</span>`, p.level.toFixed(1) + ' bp', cBp(p.total)]), 'stack');
    table('ca-fl', ['Trade', 'Level now', 'Carry + roll'], r.flies.map(p => [`${esc(p.name)} <span class="note">${esc(p.legs)}</span>`, p.level.toFixed(1) + ' bp', cBp(p.total)]), 'stack'); }
};

/* ---------- Policy path ---------- */
M.policy = {
  title: 'Policy path',
  html: () => `<div class="head2"><div><h2>Policy path: priced versus your view</h2><p class="lede">The overnight rate the <b id="po-ccy"></b> market prices after each central bank meeting, fitted to the short end of the OIS curve as a step path (flat between meetings). Enter your own path; the table shows the fair OIS rate under your view, the gap to the market and the trade that expresses it.</p></div><div class="kpis" id="po-kpi"></div></div>
  <div class="grid"><div><div class="fig" id="po-fig"></div><div class="legend" id="po-leg"></div><p class="note" id="po-src"></p></div>
  <div><h3>Your view</h3><p class="note">Change at each meeting in bp (simple overnight rate). Placeholder rows are quarterly dates with no scheduled meeting yet.</p><div class="row"><button type="button" class="b g" id="po-mkt">Copy the market path</button><button type="button" class="b g" id="po-zero">No change at every meeting</button></div><div class="scroll"><table class="qt" id="po-in"></table></div></div></div>
  <h3>Where your view disagrees with the market</h3><div class="scroll"><table class="stack" id="po-v"></table></div><p class="note">Edge = fair rate under your path minus the market-implied rate, both from step curves so that copying the market path gives zero. P&amp;L if right: edge × $10,000 DV01, before carry.</p>`,
  init() { $('po-in').addEventListener('change', e => { const t = e.target; if (t.dataset.k === undefined) return; const c = dccy(); D.views[c] = D.views[c] || []; D.views[c][+t.dataset.k] = parseFloat(t.value) || 0; dsave(); runMod('policy'); });
    $('po-mkt').addEventListener('click', () => { const c = dccy(); D.views[c] = this.pf.path.slice(1).map(p => Math.round(p.chg * 10) / 10); dsave(); runMod('policy'); });
    $('po-zero').addEventListener('click', () => { D.views[dccy()] = []; dsave(); runMod('policy'); }); },
  onMarket() { dirty.add('policy'); },
  run() { const c = dccy(), mk = D.markets[c], ev = denv(), mkt = ev.mkts[c]; $('po-ccy').textContent = ccyName(c);
    const pf = R.policyFit(mkt, mk); this.pf = pf; const view = pf.path.slice(1).map((p, k) => ((D.views[c] || [])[k]) || 0), pv = R.policyView(mkt, mk, pf, view);
    const nx = pf.path.find(p => p.dec && !p.synthetic), y1 = pf.path.filter(p => (p.date - dval()) / 365 <= 1.001).pop();
    $('po-kpi').innerHTML = [kpi('Overnight now', pct(pf.path[0].rate, 3), 'n', pf.anchorNote ? 'anchored to the policy rate' : 'fitted'), nx ? kpi(`Next: ${pf.cb} ${E.fmtD(nx.dec)}`, sBp(nx.chg), nx.chg >= 0 ? 'm' : 'n', `${Math.round(Math.abs(nx.chg) / 25 * 100)}% of a 25 bp ${nx.chg >= 0 ? 'hike' : 'cut'}`) : '', y1 ? kpi('Priced over 1 year', sBp(y1.cum), '', `to ${E.fmtD(y1.date)}`) : '', kpi('Fit error', Math.max(...pf.fit.map(f => Math.abs(f.residBp))).toFixed(2) + ' bp', '', 'largest, short-end quotes')].join('');
    const step = (rates, dates) => { const pts = []; dates.forEach((d, i) => { const t = (d - dval()) / 365; if (i) pts.push([t, rates[i - 1] * 100]); pts.push([t, rates[i] * 100]); }); pts.push([(dates[dates.length - 1] - dval()) / 365 + 0.25, rates[rates.length - 1] * 100]); return pts; };
    const dates = pf.path.map(p => p.date);
    plot($('po-fig'), { series: [{ pts: step(pf.path.map(p => p.rate), dates), c: 'var(--pr)', main: true }, { pts: step(pv.rates, dates), c: 'var(--ca)', dash: true }], yf: y => y.toFixed(2) + '%', xf: t => t.toFixed(1) + 'y', xl: 'years ahead', label: 'policy path' });
    legend('po-leg', [['Market-implied overnight rate', 'var(--pr)'], ['Your view', 'var(--ca)', true]]);
    $('po-src').innerHTML = `Meeting dates: ${esc(pf.src)}.${pf.anchorNote ? ' ' + esc(pf.anchorNote) + '.' : ''} Fitted to ${pf.fit.map(f => `${esc(f.label)} (${f.residBp.toFixed(2)} bp)`).join(', ')}; a small smoothness penalty picks the path when there are more meetings than quotes.`;
    $('po-in').innerHTML = `<thead><tr><th>Meeting</th><th>Takes effect</th><th>Market rate</th><th>Market change</th><th>Your change (bp)</th><th>Your rate</th></tr></thead><tbody>${pf.path.slice(1).map((p, k) => `<tr><td>${esc(p.synthetic ? 'Placeholder' : p.label)}</td><td>${E.fmtD(p.date)}</td><td>${pct(p.rate, 3)}</td><td>${sBp(p.chg)}</td><td><input type="number" step="any" inputmode="decimal" style="width:5.5em" data-k="${k}" data-nolive="1" value="${view[k]}" aria-label="your change"></td><td>${pct(pv.rates[k + 1], 3)}</td></tr>`).join('')}</tbody>`;
    table('po-v', ['Tenor', 'Market-implied', 'Fair under your view', 'Edge', 'Trade', 'P&L if right ($10k DV01)'], pv.rows.map(r => [r.label, pct(r.market, 3), pct(r.fair, 3), cBp(r.edge), Math.abs(r.edge) < 0.5 ? 'No edge' : `${r.side} ${r.label} OIS`, Math.abs(r.edge) < 0.5 ? '—' : short(r.pnlPer10k, 'USD')]), 'stack'); }
};

/* ---------- Relative value ---------- */
M.rv = {
  title: 'Relative value',
  html: () => `<div class="head2"><div><h2>Curve relative value</h2><p class="lede">Rich and cheap on the <b id="rv-ccy"></b> curve today, against a fitted smooth curve; butterflies; swap spreads to government bonds. Paste a rate history to add factor analysis, z-scores and mean-reversion half-lives.</p></div><div class="kpis" id="rv-kpi"></div></div>
  <div class="grid"><div><div class="fig sm" id="rv-fig"></div><div class="legend" id="rv-leg"></div><p class="note" id="rv-fn"></p></div><div><h3>Residual to the fitted curve (bp)</h3><div class="scroll"><table class="stack" id="rv-r"></table></div></div></div>
  <div class="two"><div><h3>Butterflies</h3><div class="scroll"><table class="stack" id="rv-f"></table></div></div><div><h3>Swap spreads (OIS par minus government par yield)</h3><div class="scroll"><table class="stack" id="rv-s"></table></div><p class="note" id="rv-sn"></p></div></div>
  <h3>History</h3><p class="note">Paste daily levels in % with a date column first, e.g. the file from <code>python fetch_history.py</code> (US Treasury yields from FRED). Columns are matched by tenor (1M, 2Y, 10Y…); FRED codes such as DGS10 also work. Kept in this browser and synced to your account.</p>
  <textarea id="rv-h" data-nolive="1" aria-label="History CSV" placeholder="date,2Y,5Y,10Y,30Y&#10;2026-11-27,4.69,4.74,4.94,5.33"></textarea><div class="row"><button type="button" class="b" id="rv-go">Analyse history</button><button type="button" class="b g" id="rv-clr">Clear</button><span class="note" id="rv-hm"></span></div>
  <div id="rv-ha"></div>`,
  init() { $('rv-go').addEventListener('click', () => { const c = dccy(), t = $('rv-h').value.trim(); if (!t) return; try { const h = R.parseHistory(t); const keep = t.split(/\r?\n/).filter(Boolean); D.hist[c] = [keep[0], ...keep.slice(1).slice(-800)].join('\n'); dsave(); $('rv-hm').textContent = `${h.dates.length} rows read.`; runMod('rv'); dirty.add('volrv'); } catch (e) { $('rv-hm').innerHTML = `<span class="err">${esc(e.message)}</span>`; } });
    $('rv-clr').addEventListener('click', () => { delete D.hist[dccy()]; $('rv-h').value = ''; dsave(); runMod('rv'); dirty.add('volrv'); });
    $('rv-ha').addEventListener('change', e => { if (e.target.id === 'rv-ser') this.drawSer(); }); },
  onMarket() { dirty.add('rv'); },
  run() { const c = dccy(), mk = D.markets[c], ev = denv(), mkt = ev.mkts[c]; $('rv-ccy').textContent = ccyName(c); const rv = R.curveRV(mkt, mk);
    const pts = rv.pts.filter(p => isFinite(p.residBp)), rich = pts.length ? pts.reduce((a, b) => b.residBp < a.residBp ? b : a) : null, cheap = pts.length ? pts.reduce((a, b) => b.residBp > a.residBp ? b : a) : null;
    $('rv-kpi').innerHTML = rv.fit ? [kpi('Cheapest point', cheap.tenor, 'n', `${sBp(cheap.residBp)} above the fit: receive`), kpi('Richest point', rich.tenor, 'm', `${sBp(rich.residBp)} below the fit: pay`), kpi('Fit', rv.fit.model === 'SV' ? 'Svensson' : 'Nelson–Siegel', '', `RMSE ${(rv.fit.rmse * 1e4).toFixed(2)} bp`)].join('') : kpi('Fit', '—', '', 'needs at least 6 tenors of 1Y or more');
    if (rv.fit) { const xs = grid(1, Math.max(...rv.pts.map(p => p.years)), 200); plot($('rv-fig'), { series: [{ pts: xs.map(x => [x, (rv.fit.model === 'SV' ? E.ns.ySV(rv.fit, x) : E.ns.yNS(rv.fit, x)) * 100]), c: 'var(--pr)', main: true }, { pts: rv.pts.map(p => [p.years, p.par * 100]), c: 'var(--ca)', dots: true }], yf: y => y.toFixed(2) + '%', xf: t => t + 'y', xl: 'tenor', label: 'fit' }); legend('rv-leg', [['Fitted curve', 'var(--pr)'], ['OIS par rates', 'var(--ca)']]); }
    else { plot($('rv-fig'), { series: [] }); legend('rv-leg', []); }
    $('rv-fn').textContent = 'A point above the smooth curve is cheap (its rate is high): receive it against neighbours. Residuals of a few bp are within quote noise; act on them with history, not alone.';
    table('rv-r', ['Tenor', 'Par', 'Fitted', 'Residual'], rv.pts.map(p => [p.tenor, pct(p.par, 3), isFinite(p.fitted) ? pct(p.fitted, 3) : '—', cBp(p.residBp)]), 'stack');
    table('rv-f', ['Fly (2×belly − wings)', 'Level', 'Residual vs fit'], rv.flies.map(f => [esc(f.name), f.level.toFixed(1) + ' bp', cBp(f.resid)]), 'stack');
    table('rv-s', ['Tenor', 'OIS', 'Government', 'Spread'], rv.spreads.map(s => [s.tenor, pct(s.swap, 3), pct(s.govt, 3), cBp(s.spreadBp)]), 'stack');
    const g = rv.govt && mk.curves.find(x => x.id === rv.govt); $('rv-sn').textContent = g ? `Government curve ${g.id}: ${g.source} (${g.asOf}). Different quote dates and bond-specific effects (on-the-run premia, repo specials) make generic-curve spreads approximate; use bond-by-bond prices for trading.` : 'No government curve for this currency.';
    if (D.hist[c] && !$('rv-h').value) $('rv-h').value = D.hist[c];
    const a = hAnalytics(c), el = $('rv-ha'); if (!a) { el.innerHTML = '<p class="note">No history for this currency yet.</p>'; return; } if (a.error) { el.innerHTML = `<p class="err">${esc(a.error)}</p>`; return; }
    el.innerHTML = `<div class="kpis">${kpi('History', a.n + ' days', '', `${E.fmtD(a.from)} to ${E.fmtD(a.to)}`)}${a.pcs.map(p => kpi(`PC${p.k}`, (p.share * 100).toFixed(1) + '%', '', ['level', 'slope', 'curvature'][p.k - 1] + `, ${p.vol.toFixed(0)} bp/yr`)).join('')}</div>
      <div class="grid"><div><h3>Factor loadings (daily changes, last ${a.look} days)</h3><div class="fig sm" id="rv-pc"></div><div class="legend" id="rv-pcl"></div></div><div><h3>PCA rich/cheap by tenor</h3><div class="scroll"><table class="stack" id="rv-pr"></table></div><p class="note">Residual = today's level minus the part explained by the first three factors. A z-score beyond ±2 with a half-life of weeks, not months, is a candidate trade.</p></div></div>
      <h3>Spreads and butterflies: where today sits in the last year</h3><div class="scroll"><table class="stack" id="rv-st"></table></div><div class="form">${fSel('rv-ser', 'Chart', a.series.map((s, i) => [String(i), s.name]), '0')}</div><div class="fig sm" id="rv-sf"></div>`;
    const cols = ['var(--pr)', 'var(--ca)', 'var(--ink)']; plot($('rv-pc'), { series: a.pcs.map((p, k) => ({ pts: p.load.map((v, j) => [j, v]), c: cols[k], main: k === 0 })), xf: j => a.cols[Math.round(j)] || '', yf: y => y.toFixed(2), label: 'loadings' }); legend('rv-pcl', a.pcs.map((p, k) => [`PC${p.k}`, cols[k]]));
    table('rv-pr', ['Tenor', 'Residual', 'z-score', 'Half-life'], a.pcaRows.map(r => [r.col, sBp(r.residBp, 2), isFinite(r.z) ? r.z.toFixed(2) : '—', isFinite(r.hl) ? r.hl.toFixed(0) + ' d' : '—']), 'stack');
    table('rv-st', ['Series', 'Now', 'Mean', 'z-score', 'Percentile', 'Half-life', '1Y range'], a.series.map(s => [esc(s.name), s.now.toFixed(1) + ' bp', s.mean.toFixed(1), `<b class="${Math.abs(s.z) >= 2 ? 'pm' : ''}">${s.z.toFixed(2)}</b>`, (s.pct * 100).toFixed(0) + '%', isFinite(s.hl) ? s.hl.toFixed(0) + ' d' : 'none', `${s.min.toFixed(0)} to ${s.max.toFixed(0)}`]), 'stack');
    this.a = a; this.drawSer(); },
  drawSer() { const a = this.a; if (!a) return; const s = a.series[+V('rv-ser') || 0]; if (!s) return; const t0 = s.hist[0][0];
    plot($('rv-sf'), { series: [{ pts: s.hist.map(([d, v]) => [(d - t0) / 365, v]), c: 'var(--pr)', main: true }, { pts: [[0, s.mean], [(s.hist[s.hist.length - 1][0] - t0) / 365, s.mean]], c: 'var(--mut)', dash: true }], yf: y => y.toFixed(0), xf: t => t.toFixed(1) + 'y', xl: 'years from start of window', label: 'series' }); }
};

/* ---------- Volatility relative value ---------- */
M.volrv = {
  title: 'Vol RV',
  html: () => `<div class="head2"><div><h2>Implied versus realised volatility</h2><p class="lede">Is option protection on the <b id="vr-ccy"></b> curve expensive? Implied normal vols from the cube against realised vols of the underlying rate from your pasted history. Long options make money when realised beats implied; short options when it does not.</p></div><div class="kpis" id="vr-kpi"></div></div>
  <div class="form">${fSel('vr-w', 'Realised window', [['m1', '1 month'], ['m3', '3 months'], ['y1', '1 year']], 'm3')}</div>
  <h3>Implied minus realised (bp per year)</h3><div class="scroll"><table id="vr-t"></table></div><p class="note" id="vr-n"></p>
  <h3>Breakeven daily move for an ATM straddle (implied ÷ √252)</h3><div class="scroll"><table id="vr-b"></table></div>`,
  init() { bindInputs('p-volrv', () => runMod('volrv')); },
  onMarket() { dirty.add('volrv'); },
  run() { const c = dccy(), cfg = D.markets[c].vol, a = hAnalytics(c), w = V('vr-w'); $('vr-ccy').textContent = ccyName(c);
    const near = L => { if (!a || a.error) return null; let best = null; a.rv.forEach(r => { const y = R.tenorYears(R.tenor(r.col) || { n: 0, u: 'Y' }); if (!best || Math.abs(y - L) < Math.abs(best.y - L)) best = { ...r, y }; }); return best; };
    const rows = cfg.expiries.map((e, i) => cfg.tenors.map((t, j) => { const L = R.tenorYears(R.tenor(t)), n = near(L); return { imp: cfg.atm[i][j], real: n ? n[w] : NaN, col: n ? n.col : '' }; }));
    if (!a || a.error) { $('vr-kpi').innerHTML = kpi('Realised vol', '—', '', 'paste a history on Relative value'); $('vr-t').innerHTML = ''; }
    else { const diffs = rows.flat().map(x => x.imp - x.real).filter(isFinite), mx = rows.flat().reduce((p, x) => (x.imp - x.real) > (p.imp - p.real) ? x : p), mn = rows.flat().reduce((p, x) => (x.imp - x.real) < (p.imp - p.real) ? x : p);
      $('vr-kpi').innerHTML = [kpi('Average gap', sBp(avg(diffs), 0), avg(diffs) >= 0 ? 'm' : 'n', 'implied − realised'), kpi('Most expensive', sBp(mx.imp - mx.real, 0), 'm', `implied ${mx.imp} vs realised ${mx.real.toFixed(0)} (${mx.col})`), kpi('Cheapest', sBp(mn.imp - mn.real, 0), 'n', `implied ${mn.imp} vs realised ${mn.real.toFixed(0)} (${mn.col})`)].join('');
      heat('vr-t', ['Expiry \\ tenor', ...cfg.tenors], cfg.expiries, rows.map(r => r.map(x => x.imp - x.real))); }
    $('vr-n').innerHTML = `${cfg.illustrative ? pill('implied vols are illustrative placeholders') + ' ' : ''}Realised vol uses the history column nearest each swap tenor (${a && !a.error ? esc(a.cols.join(', ')) : 'none yet'}); with Treasury history it measures government-bond yields, a close but imperfect proxy for swap rates.`;
    const bt = $('vr-b'); bt.innerHTML = `<thead><tr><th>Expiry \\ tenor</th>${cfg.tenors.map(t => `<th>${t}</th>`).join('')}</tr></thead><tbody>${cfg.atm.map((r, i) => `<tr><td>${cfg.expiries[i]}</td>${r.map(v => `<td>${(v / Math.sqrt(252)).toFixed(1)}</td>`).join('')}</tr>`).join('')}</tbody>`; }
};
const avg = a => a.reduce((s, x) => s + x, 0) / Math.max(a.length, 1);

/* ---------- Ideas and track record ---------- */
M.ideas = {
  title: 'Ideas',
  html: () => `<div class="head2"><div><h2>Trade ideas and track record</h2><p class="lede">Write the thesis, size by risk (DV01), set a target and a stop, then let the Desk mark it every day from the latest market. Paper-trade this way for months before real money: an honest, dated record is what an allocator asks to see first.</p></div><div class="kpis" id="id-kpi"></div></div>
  <div class="grid"><div><h3>Open and closed ideas</h3><div class="scroll"><table class="stack" id="id-t"></table></div><h3>Cumulative P&amp;L of all ideas (USD)</h3><div class="fig sm" id="id-fig"></div><p class="note" id="id-fn"></p></div>
  <div><h3>New idea</h3><div class="form">
    <label class="f" for="id-name"><span>Name</span><input id="id-name" data-nolive="1" placeholder="e.g. Fade the December hike"></label>
    ${fSel('id-ccy', 'Currency', [['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']], 'USD')}${fSel('id-k', 'Structure', Object.entries(R.STRUCT), 'curve')}${fSel('id-d', 'Direction', [], '')}
    ${fSel('id-t1', 'Tenor 1', [], '2Y')}${fSel('id-t2', 'Tenor 2', [], '10Y')}${fSel('id-t3', 'Tenor 3', [], '30Y')}
    ${fNum('id-dv', 'Risk (DV01 per bp)', 10000, { u: 'ccy' })}${fNum('id-tg', 'Target (favourable move)', 15, { u: 'bp' })}${fNum('id-st', 'Stop (adverse move)', 10, { u: 'bp' })}</div>
    <label class="f" for="id-th"><span>Thesis: why, what would prove it wrong, by when</span><textarea id="id-th" data-nolive="1"></textarea></label>
    <p class="note" id="id-pre"></p><div class="row"><button type="button" class="b" id="id-open">Open idea at today's market</button>${fChk('id-bk', 'Also add the legs to the book', false)}</div><p class="note" id="id-msg"></p></div></div>`,
  init() { ['id-ccy', 'id-k'].forEach(id => $(id).addEventListener('change', () => { this.form(); this.preview(); }));
    ['id-d', 'id-t1', 'id-t2', 'id-t3', 'id-dv'].forEach(id => $(id).addEventListener('change', () => this.preview()));
    $('id-open').addEventListener('click', () => { try { const i = this.read(); const ev = denv(), o = R.ideaOpen(ev.mkts[i.ccy], D.markets[i.ccy], i); D.ideas.push(o);
      if (V('id-bk')) { const trs = o.legs.map(l => R.ensureBooked({ type: 'swap', ccy: i.ccy, index: 'OIS', start: 'spot', tenor: l.tenor, K: l.K, payFixed: l.payFixed, notional: l.notional, cpty: 'CCP', tradeDate: D.val, label: `${o.name}: ${l.payFixed ? 'pay' : 'receive'} ${l.tenor}` }, D.val) || null).filter(Boolean); if (trs.length) bookTrades(trs, {}); }
      $('id-msg').textContent = `Opened "${o.name}" at ${o.entryLevel.toFixed(2)} bp.`; changed(); } catch (e) { $('id-msg').innerHTML = `<span class="err">${esc(e.message)}</span>`; } });
    $('id-t').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (!b) return; const i = D.ideas.find(x => x.id === b.dataset.id); if (!i) return;
      if (b.dataset.act === 'del') D.ideas = D.ideas.filter(x => x !== i); else { const m = R.ideaMark(denv(), i); i.closed = { date: D.val, pnl: m.pnl, level: m.level, move: m.move }; } dsave(); runMod('ideas'); });
    this.form(); },
  form() { const k = V('id-k'), c = V('id-ccy'), oc = D.markets[c].curves.find(x => x.role === 'ois'), tens = oc.quotes.filter(q => q.type === 'ois').map(q => q.tenor).filter(t => R.tenorYears(R.tenor(t)) >= 1);
    const dirs = { outright: ['receive', 'pay'], curve: ['steepener', 'flattener'], fly: ['receive belly', 'pay belly'] }[k];
    $('id-d').innerHTML = dirs.map(d => `<option value="${d}">${d[0].toUpperCase() + d.slice(1)}</option>`).join('');
    const def = { outright: ['5Y'], curve: ['2Y', '10Y'], fly: ['2Y', '5Y', '10Y'] }[k];
    ['id-t1', 'id-t2', 'id-t3'].forEach((id, n) => { const el = $(id); el.innerHTML = tens.map(t => `<option${t === (def[n] || def[0]) ? ' selected' : ''}>${t}</option>`).join(''); el.closest('label').style.display = n < def.length ? '' : 'none'; }); },
  read() { const k = V('id-k'), n = { outright: 1, curve: 2, fly: 3 }[k], tenors = ['id-t1', 'id-t2', 'id-t3'].slice(0, n).map(V);
    const ys = tenors.map(t => R.tenorYears(R.tenor(t))); if (ys.some((y, i) => i && y <= ys[i - 1])) throw new Error('choose tenors from short to long');
    const dv = V('id-dv'); if (!(dv > 0)) throw new Error('enter a positive DV01');
    return { id: 'I' + Date.now(), name: $('id-name').value.trim() || `${k} ${tenors.join('/')}`, ccy: V('id-ccy'), kind: k, dir: V('id-d'), tenors, dv01: dv, target: V('id-tg'), stop: V('id-st'), thesis: $('id-th').value.trim() }; },
  preview() { try { const i = this.read(), ev = denv(), o = R.ideaOpen(ev.mkts[i.ccy], D.markets[i.ccy], i), cr = R.carryRoll(ev.mkts[i.ccy], D.markets[i.ccy], { h: 3, tenors: i.tenors.map(t => R.tenor(t).n * (R.tenor(t).u === 'Y' ? 12 : 1)) });
      const byL = Object.fromEntries(cr.rows.map(r => [r.label, r.total])), c3 = R.ideaLegs(i).reduce((s, l) => s + l.w * (byL[l.tenor] || 0), 0);
      $('id-pre').innerHTML = `Level now <b>${o.entryLevel.toFixed(2)} bp</b>. Legs: ${o.legs.map(l => `${l.payFixed ? 'pay' : 'receive'} ${l.tenor} ${short(l.notional, i.ccy)} at ${l.K.toFixed(3)}%`).join('; ')}. Carry and roll over 3 months: <b>${sBp(c3)}</b> on the DV01, about ${short(c3 * i.dv01, i.ccy)}.`; } catch (e) { $('id-pre').textContent = e.message; } },
  run() { this.preview(); const ev = denv(), rows = [], byDate = {};
    let tot = 0, closed = 0, wins = 0, sumW = 0, sumL = 0;
    D.ideas.forEach(i => { const m = i.closed ? { pnl: i.closed.pnl, level: i.closed.level, move: i.closed.move, status: 'closed', days: Math.round(E.parseDate(i.closed.date) - E.parseDate(i.entryDate)) } : R.ideaMark(ev, i); if (!m) return;
      if (!i.closed) { i.marks = (i.marks || []).filter(x => x.date !== D.val); i.marks.push({ date: D.val, pnl: m.pnl }); i.marks.sort((a, b) => a.date < b.date ? -1 : 1); }
      const usd = m.pnl / D.markets[i.ccy].fx; tot += usd; if (i.closed) { closed++; if (usd > 1) { wins++; sumW += usd; } else sumL += usd; }
      (i.marks || []).forEach(x => { byDate[x.date] = (byDate[x.date] || 0) + x.pnl / D.markets[i.ccy].fx; });
      rows.push([`${esc(i.name)} <span class="note">${esc(R.STRUCT[i.kind])}, ${esc(i.dir)} ${esc(i.tenors.join('/'))}${i.thesis ? ' — ' + esc(i.thesis.slice(0, 120)) : ''}</span>`, i.ccy, E.fmtD(E.parseDate(i.entryDate)), i.entryLevel.toFixed(2), m.level.toFixed(2), cBp(m.move), `<span class="${sgnCls(m.pnl)}">${fmtM(m.pnl, i.ccy)}</span>`,
        m.status === 'target hit' ? okTag('target hit') : m.status === 'stop hit' ? pill('stop hit') : esc(m.status), i.closed ? `<button type="button" class="b g" data-act="del" data-id="${esc(i.id)}">Delete</button>` : `<button type="button" class="b g" data-act="close" data-id="${esc(i.id)}">Close</button>`]); });
    dsave();
    $('id-kpi').innerHTML = [kpi('Ideas P&L (USD)', short(tot, 'USD'), tot >= 0 ? 'n' : 'm', `${D.ideas.length} ideas`), kpi('Hit rate (closed)', closed ? Math.round(100 * wins / closed) + '%' : '—', '', `${closed} closed`), kpi('Average win / loss', closed ? `${short(wins ? sumW / wins : 0, 'USD')} / ${short(closed - wins ? sumL / (closed - wins) : 0, 'USD')}` : '—')].join('');
    table('id-t', ['Idea', 'Ccy', 'Opened', 'Entry (bp)', 'Now (bp)', 'Move in favour', 'P&L', 'Status', ''], rows, 'stack');
    const ds = Object.keys(byDate).sort(); plot($('id-fig'), { series: ds.length > 1 ? [{ pts: ds.map(d => [(E.parseDate(d) - E.parseDate(ds[0])) / 365 * 12, byDate[d]]), c: 'var(--pr)', main: true }] : [], yf: y => short(y, 'USD'), xf: t => t.toFixed(1) + 'm', ml: 66, xl: 'months since first mark', label: 'ideas pnl' });
    $('id-fn').textContent = ds.length > 1 ? `${ds.length} daily marks.` : 'The P&L line starts once ideas have been marked on two or more valuation dates (update quotes and the valuation date on the Curves tab each day).'; }
};

/* ---------- Curves & swaps (Chapter 2.1, 2.2, 2.4) ---------- */
M.curves = {
  title: 'Curves & swaps',
  html() {
    return `<div class="grid"><div>
  <h2 id="cv-h">Curve</h2><p class="lede" id="cv-l"></p>
  <div class="fig" id="cv-fig"></div><div class="legend" id="cv-leg"></div>
 </div><aside>
  <div class="kpis" id="cv-k"></div>
  <h3>Quotes for this market</h3><p class="note" id="cv-src"></p>
  <div class="scroll"><table class="qt" id="cv-q"></table></div>
  <div class="row"><button class="b g" id="cv-add" type="button">Add row</button><button class="b g" id="cv-reset" type="button">Reset to preset</button></div>
  <details><summary>Paste a curve</summary><p class="note">One quote per line: tenor, rate in %, and kind (depo, ois or bond). Example: <code>2Y 4.35 ois</code></p><textarea id="cv-paste" data-nolive="1"></textarea><div class="row"><button class="b" id="cv-apply" type="button">Use pasted quotes</button></div></details>
  <div class="form" style="margin-top:10px">${fSel('cv-int', 'Interpolation', [['loglinear', 'Log-linear discount factors'], ['linearzero', 'Linear zero rates']], S.interp)}</div>
 </aside></div>
 <h3>Bootstrapped pillars</h3><div class="scroll"><table id="cv-t"></table></div>
 <div class="two">
  <div id="fw-box"><h3>Forward rate between two times</h3>
   <div class="form">${fNum('fw-T', 'Start T', 2, { u: 'years' })}${fNum('fw-S', 'End S', 3, { u: 'years' })}</div>
   <div class="kpis" id="fw-k" style="margin-top:10px"></div><div class="cmp" id="fw-c"></div></div>
  <div id="ns-box"><h3>Nelson–Siegel and Svensson fit</h3>
   <div class="form">${fSel('ns-m', 'Model', [['NS', 'Nelson–Siegel (2.4.2)'], ['SV', 'Svensson']], 'NS')}${fChk('ns-show', 'Draw on the chart', true)}</div>
   <div id="ns-o"></div></div>
 </div>
 <div class="two">
  <div id="sw-box"><h3>Swap pricer</h3>
   <div class="form">${fNum('sw-n', 'Tenor', 5, { u: 'years' })}${fNum('sw-f', 'Forward start', 0, { u: 'months' })}${fNum('sw-k', 'Fixed rate', '', { u: '%', ph: 'par' })}${fNum('sw-not', 'Notional', 10000000)}${fSel('sw-side', 'Side', [['payer', 'Pay fixed'], ['receiver', 'Receive fixed']], 'payer')}${fSel('sw-idx', 'Floating index', [['ois', 'Overnight (OIS)']], 'ois')}</div>
   <div class="kpis" id="sw-kpi" style="margin-top:10px"></div><div class="cmp" id="sw-c"></div>
   <details><summary>Cash flows</summary><div class="scroll"><table id="sw-t"></table></div></details></div>
  <div id="ca-box"><h3>Overnight rate compounded in arrears</h3>
   <div class="form">${fDate('ca-s', 'Interest period start', E.addMonths(S.val, 3))}${fDate('ca-e', 'Interest period end', E.addMonths(S.val, 6))}${fNum('ca-lb', 'Lookback', 2, { u: 'business days' })}${fChk('ca-sh', 'Observation shift', false)}</div>
   <div class="kpis" id="ca-k" style="margin-top:10px"></div><p class="note" id="ca-n"></p></div>
 </div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="cv-m"></ol></details>`;
  },
  init() {
    bindInputs('p-curves', () => this.run());
    $('cv-int').addEventListener('change', () => { S.interp = V('cv-int'); save(); markAll(); this.run(); });
    $('cv-add').addEventListener('click', () => { mkt().curve.quotes.push({ tenor: '15Y', rate: NaN, kind: mkt().curve.kind }); this.quotes(); });
    $('cv-reset').addEventListener('click', () => { mkt().curve = clone(E.markets[S.mk] ? E.markets[S.mk].curve : mkt().curve); save(); markAll(); this.quotes(); this.run(); });
    $('cv-apply').addEventListener('click', () => { const q = $('cv-paste').value.split(/\n+/).map(l => l.trim().split(/[\s,;\t]+/)).filter(a => a.length >= 2 && E.parseTenor(a[0]) && isFinite(parseFloat(a[1])))
      .map(a => ({ tenor: a[0].toUpperCase(), rate: parseFloat(a[1]), kind: /^(depo|ois|bond)$/i.test(a[2] || '') ? a[2].toLowerCase() : mkt().curve.kind }));
      if (q.length) { mkt().curve.quotes = q; mkt().curve.label = 'Pasted quotes'; mkt().curve.source = 'Your data'; mkt().curve.asOf = E.fmtD(S.val); save(); markAll(); this.quotes(); this.run(); } });
    $('cv-q').addEventListener('input', debounce(e => { const t = e.target, i = +t.dataset.i, k = t.dataset.k; if (!isFinite(i)) return; const q = mkt().curve.quotes[i];
      q[k] = k === 'rate' ? parseFloat(t.value) : k === 'tenor' ? t.value.toUpperCase() : t.value; save(); markAll(); this.run(); }, 350));
    $('cv-q').addEventListener('click', e => { const b = e.target.closest('button[data-del]'); if (!b) return; mkt().curve.quotes.splice(+b.dataset.del, 1); save(); markAll(); this.quotes(); this.run(); });
  },
  quotes() {
    const m = mkt(), kinds = [['depo', 'deposit'], ['ois', 'OIS'], ['bond', 'govt par']];
    $('cv-q').innerHTML = `<thead><tr><th>Tenor</th><th>Rate %</th><th>Kind</th><th></th></tr></thead><tbody>${m.curve.quotes.map((q, i) => `<tr><td><input aria-label="Tenor" data-nolive="1" data-i="${i}" data-k="tenor" value="${esc(q.tenor)}" size="4"></td><td><input aria-label="Rate" data-nolive="1" data-i="${i}" data-k="rate" type="number" step="any" inputmode="decimal" value="${isFinite(q.rate) ? q.rate : ''}" size="6"></td><td><select aria-label="Kind" data-nolive="1" data-i="${i}" data-k="kind">${kinds.map(([v, l]) => `<option value="${v}"${(q.kind || m.curve.kind) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></td><td><button type="button" data-del="${i}" aria-label="Delete row">×</button></td></tr>`).join('')}</tbody>`;
    $('cv-src').textContent = `${m.curve.label}. As of ${m.curve.asOf}. Source: ${m.curve.source}. Starter data only.`;
  },
  onMarket() {
    this.quotes(); const m = mkt(), idx = $('sw-idx');
    idx.innerHTML = `<option value="ois">${esc(m.rfr.name)} OIS</option>` + (m.term ? `<option value="term">${esc(m.term.name)} (projected = OIS + basis)</option>` : '');
  },
  run() {
    const m = mkt(), cb = curveOf(), c = cb.curve, last = Math.max(...cb.insts.map(i => i.t)), Tm = Math.max(10, Math.ceil(last));
    const comp = 12 / m.bond.months, xs = grid(0.0, Tm, 240).map(t => Math.max(t, 1 / 365));
    $('cv-h').textContent = `${m.name}: ${m.rfr.name} discounting`;
    const fw = xs.map(t => [t, c.fwd(t)]), peak = fw.reduce((a, b) => b[1] > a[1] ? b : a);
    $('cv-l').textContent = `Zero yields run from ${pct(c.zero(1 / 365), 2)} overnight to ${pct(c.zero(10), 2)} at 10 years; the instantaneous forward curve peaks at ${pct(peak[1], 2)} around ${peak[0].toFixed(1)} years.`;
    const ns = E.ns.fit(cb.insts.map(i => i.t), cb.insts.map(i => i.zero), V('ns-m'));
    const nsf = t => ns.model === 'NS' ? E.ns.yNS(ns, t) : E.ns.ySV(ns, t);
    const series = [
      { pts: xs.map(t => [t, c.zero(t)]), c: C.pr, w: 2.5, main: true },
      { pts: xs.map(t => [t, E.zeroToComp(c.zero(t), t, comp)]), c: C.ca, w: 2 },
      { pts: fw, c: C.pr, w: 1.5, dash: true },
      { pts: xs.filter(t => t <= Tm - 1).map(t => { const a = E.adjust(E.addMonths(S.val, Math.round(t * 12)), 'MF'), b = E.adjust(E.addMonths(a, 12), 'MF'); return [t, (c.df(tau(a)) / c.df(tau(b)) - 1) / E.yf(m.rfr.dc, a, b)]; }), c: C.ca, w: 1.5, dash: true },
      { pts: cb.insts.map(i => [i.t, i.zero]), c: C.ink, dots: true }];
    if (V('ns-show')) series.push({ pts: xs.map(t => [t, nsf(t)]), c: C.mut, w: 1.5, op: 0.9 });
    plot($('cv-fig'), { series, yf: yPct(2), xf: t => t + 'y', xl: 'maturity (years)', label: 'Zero and forward curves' });
    legend('cv-leg', [['Zero yield, continuous (2.1.3)', C.pr], [`Zero yield, ${comp === 2 ? 'semi-annual' : comp === 1 ? 'annual' : comp + '×/yr'} (market)`, C.ca], ['Instantaneous forward (2.1.4)', C.pr, 1], [`1y forward, ${m.rfr.dc} (market)`, C.ca, 1], ['Bootstrapped pillars', C.ink]].concat(V('ns-show') ? [[ns.model === 'NS' ? 'Nelson–Siegel fit' : 'Svensson fit', C.mut]] : []));
    const z2 = c.zero(2), z10 = c.zero(10);
    $('cv-k').innerHTML = kpi('2y zero (cont.)', pct(z2, 3), 'n') + kpi('10y zero (cont.)', pct(z10, 3), 'n') + kpi('2s10s slope', dbp(z10, z2, 0)) + kpi('10y discount factor', fx(c.df(10), 5));
    table('cv-t', ['Tenor', 'Instrument', 'Quote', 'Maturity', 't (ACT/365F)', 'P(0,t)', 'Zero cont.', `Zero ${comp === 2 ? 's.a.' : 'ann.'}`, 'Reprice error'],
      cb.insts.map(i => [esc(i.label), esc(i.desc), fx(i.q.rate, 3) + '%', E.fmtD(i.pillar), fx(i.t, 4), fx(i.df, 6), pct(i.zero, 4), pct(E.zeroToComp(i.zero, i.t, comp), 4), (i.err * 1e4).toFixed(4) + ' bp']));
    // forward rate between T and S
    const T = V('fw-T'), Sx = V('fw-S');
    if (Sx > T && T >= 0) {
      const fC = c.fwdC(T, Sx), Ln = (c.df(T) / c.df(Sx) - 1) / (Sx - T), dT = E.adjust(E.addMonths(S.val, Math.round(T * 12)), 'MF'), dS = E.adjust(E.addMonths(S.val, Math.round(Sx * 12)), 'MF');
      const aM = E.yf(m.rfr.dc, dT, dS), Lm = (c.df(tau(dT)) / c.df(tau(dS)) - 1) / aM;
      $('fw-k').innerHTML = kpi('f(0,T,S) continuous (2.1.2)', pct(fC, 4), 'n') + kpi('L(0,T,S), α = S − T (2.1.12)', pct(Ln, 4), 'n') + kpi(`Forward, ${m.rfr.dc} on dates`, pct(Lm, 4), 'm');
      $('fw-c').innerHTML = `From ${E.fmtD(dT)} to ${E.fmtD(dS)} the accrual is <b>${fx(aM, 6)}</b> (${m.rfr.dc}) against <b>${fx(Sx - T, 6)}</b> in the notes. The market forward differs from the notes' simple forward by <b>${dbp(Lm, Ln, 2)}</b>; the continuous rate is lower than both because it compounds.`;
    }
    $('ns-o').innerHTML = `<div class="kpis">${kpi('β₀ = z₁ (long rate)', pct(ns.b0, 3))}${kpi('β₁ = z₂', pct(ns.b1, 3))}${kpi('β₂', pct(ns.b2, 3), '', 'z₃ = β₂/τ = ' + pct(ns.b2 / ns.tau, 3))}${kpi('τ = 1/z₄', fx(ns.tau, 3) + 'y')}${ns.model === 'SV' ? kpi('β₃', pct(ns.b3, 3)) + kpi('τ₂', fx(ns.tau2, 3) + 'y') : ''}${kpi('Fit error (RMSE)', bps(ns.rmse, 2))}</div><p class="note">Fitted to the bootstrapped zero yields by least squares on the decay parameter${ns.model === 'SV' ? 's' : ''} with the β's solved exactly. The notes print the z₃ term of the yield as (1 − e<sup>−xz₄</sup> + x e<sup>−xz₄</sup>)/(xz₄); the integral is (1 − e<sup>−xz₄</sup> − xz₄e<sup>−xz₄</sup>)/(xz₄²), which is what is used here.</p>`;
    // swap
    const isTerm = V('sw-idx') === 'term' && m.term, sw = E.swap(c, m, S.val, { months: Math.round(V('sw-n') * 12), fwdMonths: Math.round(V('sw-f')) || 0, K: V('sw-k') / 100, notional: V('sw-not'), payer: V('sw-side') === 'payer', index: isTerm ? 'term' : 'ois', proj: projOf() });
    $('sw-kpi').innerHTML = kpi('Par rate (market legs)', pct(sw.par, 4), 'm') + kpi('Value', money(sw.pv), '', `at ${pct(sw.K, 4)} fixed`) + kpi('DV01', money(sw.dv01), '', 'per 1 bp of fixed rate') + kpi('Annuity P(t,Ti,Tj)', fx(sw.A, 5), 'n', '(2.2.3)');
    $('sw-c').innerHTML = isTerm ? `The fixed leg pays ${m.term.fixedMonths === 12 ? 'annually' : 'every ' + m.term.fixedMonths + ' months'} on ${m.term.fixedDC}; the ${m.term.name} leg pays every ${m.term.months} months on ${m.term.dc} and is projected on €STR + ${m.term.basisBp} bp while discounting stays on €STR. The notes' single-curve formula (2.2.7) would give <b>${pct(sw.telescoped, 4)}</b>, missing the basis.`
      : `Notes' formula (2.2.7), (P(t,T<sub>i</sub>) − P(t,T<sub>j</sub>))/P(t,T<sub>i</sub>,T<sub>j</sub>): <b class="pn">${pct(sw.telescoped, 4)}</b>. Market legs (${m.ois.fixedDC} fixed, ${m.rfr.dc} compounding, ${m.ois.payLag}-day payment lag): <b class="pm">${pct(sw.par, 4)}</b>, a gap of ${dbp(sw.par, sw.telescoped, 3)}. The telescoping identity holds only with no payment lag and matching accruals.`;
    table('sw-t', ['Leg', 'Accrual start', 'End', 'Pay', 'α', 'Rate', 'P(0,pay)'], [...sw.fixed.map(x => ['Fixed', E.fmtD(x.start), E.fmtD(x.end), E.fmtD(x.pay), fx(x.acc, 5), pct(sw.K, 4), fx(x.df, 6)]), ...sw.flt.map(x => ['Float', E.fmtD(x.start), E.fmtD(x.end), E.fmtD(x.pay), fx(x.acc, 5), pct(x.fwd, 4), fx(x.df, 6)])]);
    // compounded in arrears
    const cs = V('ca-s'), ce = V('ca-e');
    if (ce > cs) { const r = E.compoundRFR(c, m, S.val, cs, ce, { lookback: V('ca-lb') || 0, shift: V('ca-sh') ? 'obs' : 'lag' });
      $('ca-k').innerHTML = kpi('Compounded rate', pct(r.rate, 5), 'm') + kpi('Simple forward R(t,T,S) (2.1.15)', pct(r.fwd, 5), 'n') + kpi('Gap', dbp(r.rate, r.fwd, 3)) + kpi('Fixings', r.days + ' days');
      $('ca-n').textContent = `Daily ${m.rfr.name} fixings are read off the curve, compounded on ${m.rfr.dc} (basis ${r.basis}). With no lookback the compounded rate equals the simple forward exactly, which is Proposition 2.9's martingale property. A lookback shifts each fixing ${V('ca-lb') || 0} business days earlier, so the rate drifts toward the earlier part of the curve.${r.past ? ` ${r.past} fixings fall before the valuation date and use today's overnight rate.` : ''}`; }
    steps('cv-m', [
      ['Discount factor from a zero yield', 'P(0,T) = e<sup>−T·f(0,0,T)</sup>', `P(0,10) = e^(−10 × ${fx(z10, 6)}) = ${fx(c.df(10), 6)}`, '(2.1.3)'],
      ['Forward rate, continuous compounding', 'f(0,T,S) = (log P(0,T) − log P(0,S)) / (S − T)', `T = ${T}, S = ${Sx}: ${pct(c.fwdC(T, Sx), 4)}`, '(2.1.2)'],
      ['Forward rate, simple compounding', 'L(0,T,S) = (P(0,T)/P(0,S) − 1) / α, with α = S − T in the notes and α = day count on dates in the market', `${pct((c.df(T) / c.df(Sx) - 1) / (Sx - T), 4)} (notes)`, '(2.1.12)'],
      ['Annuity numéraire', 'P(t,T<sub>i</sub>,T<sub>j</sub>) = Σ α<sub>k</sub> P(t,T<sub>k+1</sub>)', fx(sw.A, 6), '(2.2.3)'],
      ['Par swap rate', 'S = Σ α<sub>k</sub> P(t,T<sub>k+1</sub>) L(t,T<sub>k</sub>,T<sub>k+1</sub>) / P(t,T<sub>i</sub>,T<sub>j</sub>) → telescopes to (P(t,T<sub>i</sub>) − P(t,T<sub>j</sub>))/P(t,T<sub>i</sub>,T<sub>j</sub>)', `${pct(sw.par, 4)} market, ${pct(sw.telescoped, 4)} telescoped`, '(2.2.6)–(2.2.7)'],
      ['Bootstrapping', 'For each quote in maturity order, solve for the one new discount factor that reprices it at par, interpolating between pillars', `${cb.insts.length} instruments, max error ${Math.max(...cb.insts.map(i => Math.abs(i.err * 1e4))).toExponential(1)} bp`]]);
  }
};

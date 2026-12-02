/* ---------- Change of numéraire and FX (Chapter 3) ---------- */
M.fx = {
  title: 'FX & numéraire',
  html() {
    const mk = () => Object.values(S.mkts).map(m => [m.id, `${m.name} (${m.ccy})`]);
    return `<div class="grid"><div>
  <h2 id="fx-h">FX forward and options</h2><p class="lede" id="fx-lede"></p>
  <div class="fig" id="fx-fig"></div><div class="legend" id="fx-leg"></div>
  <div class="cmp" id="fx-cip"></div>
 </div><aside>
  <div class="kpis" id="fx-kpi"></div>
  <div class="form" style="margin-top:12px">${fSel('fx-l', 'Local (domestic) currency', mk(), S.mk === 'US' ? 'IN' : S.mk)}${fSel('fx-f', 'Foreign currency', mk(), S.mk === 'US' ? 'US' : 'US')}${fNum('fx-s', 'Spot R: local per 1 foreign', 94.2)}${fNum('fx-T', 'Maturity', 6, { u: 'months' })}${fNum('fx-k', 'Strike κ', '', { ph: 'forward' })}${fNum('fx-v', 'Volatility σ', 6, { u: '%' })}</div>
  <p class="note" id="fx-sn"></p>
 </aside></div>
 <div class="two">
  <div><h3>Buy-back guarantee (§3.3 example)</h3>
   <div class="form">${fNum('bb-r', 'Local per foreign at purchase', 0.813008, { hint: 'notes: 1/1.23 EUR per USD' })}${fNum('bb-d', 'Days to buy back', 30)}${fNum('bb-v', 'Volatility', 10, { u: '%' })}${fNum('bb-fee', 'Fee charged', 4.5, { u: 'local' })}</div>
   <div class="kpis" id="bb-k" style="margin-top:10px"></div><p class="note" id="bb-n"></p></div>
  <div><h3>Exchange option, Margrabe (3.4.4)</h3>
   <div class="form">${fNum('mg-x', 'Asset X₀', 100)}${fNum('mg-y', 'Asset Y₀ (strike asset)', 95)}${fNum('mg-s1', 'σ_X', 25, { u: '%' })}${fNum('mg-s2', 'σ_Y', 20, { u: '%' })}${fNum('mg-r', 'Correlation ρ', 0.5)}${fNum('mg-T', 'Maturity', 1, { u: 'years' })}</div>
   <div class="kpis" id="mg-k" style="margin-top:10px"></div></div>
 </div>
 <h3>Which numéraire prices what</h3>
 <div class="scroll"><table class="stack" id="nm-t"></table></div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="fx-m"></ol></details>`;
  },
  init() { bindInputs('p-fx', () => this.run()); ['fx-l', 'fx-f'].forEach(id => $(id).addEventListener('change', () => { this.spot(); this.run(); })); },
  spot() { const L = mkt(V('fx-l')), F = mkt(V('fx-f')); setV('fx-s', +(L.perUSD / F.perUSD).toFixed(L.perUSD / F.perUSD > 10 ? 2 : 5));
    $('fx-sn').textContent = `Sample spot from early/mid-Nov 2026 levels (USD/INR 94.20, EUR/USD 1.1229, GBP/USD 1.3475); type today's rate.`; },
  onMarket() { const opts = Object.values(S.mkts).map(m => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.ccy)})</option>`).join(''), l = V('fx-l'), f = V('fx-f');
    $('fx-l').innerHTML = opts; $('fx-f').innerHTML = opts; setV('fx-l', S.mk !== 'US' ? S.mk : (l in S.mkts ? l : 'IN')); setV('fx-f', f in S.mkts && f !== V('fx-l') ? f : (V('fx-l') === 'US' ? 'EU' : 'US')); this.spot(); },
  run() {
    const L = mkt(V('fx-l')), F = mkt(V('fx-f')), cl = disc(L.id), cf = disc(F.id), R = V('fx-s'), mo = Math.max(1, Math.round(V('fx-T'))), sig = V('fx-v') / 100;
    const spotD = E.addBD(S.val, 2), mat = E.adjust(E.addMonths(spotD, mo), 'MF'), T = tau(mat);
    const Ts = tau(spotD), Pl = cl.df(T) / cl.df(Ts), Pf = cf.df(T) / cf.df(Ts), rl = -Math.log(cl.df(T)) / T, rf = -Math.log(cf.df(T)) / T, Fw = R * Pf / Pl, K = isFinite(V('fx-k')) ? V('fx-k') : Fw;
    const g = E.gk(R, K, T, rl, rf, sig), pips = L.id === 'IN' || F.id === 'IN' ? 100 : 1e4;
    $('fx-h').textContent = `${F.ccy}/${L.ccy} forward and options`;
    $('fx-lede').textContent = `The ${mo}-month forward is ${fx(Fw, 4)} ${L.ccy} per ${F.ccy}, ${Fw > R ? 'above' : 'below'} spot by ${fx(Math.abs(Fw - R) * pips, 1)} ${pips === 100 ? 'paise' : 'pips'}: under no arbitrage the currency with the higher rate trades at a forward discount (Prop 3.10, drift r_l − r_f).`;
    $('fx-kpi').innerHTML = kpi('Forward F = R P_f/P_l', fx(Fw, 4), 'm') + kpi(`Call on ${F.ccy}, in ${L.ccy}`, fx(g.call, 4), 'n', 'Garman–Kohlhagen (3.3.7)') + kpi('Put', fx(g.put, 4), 'n', '(3.3.8)') + kpi('Spot delta of call', fx(g.deltaCall, 4)) + kpi('Duality check (3.3.9)', Math.abs(g.duality - g.call) < 1e-9 ? 'holds' : fx(g.duality - g.call, 10), '', `κR × foreign put = ${fx(g.duality, 6)}`);
    // picture: option value vs spot at maturity horizon today
    const xs = grid(R * 0.85, R * 1.15, 120);
    plot($('fx-fig'), { series: [{ pts: xs.map(s => [s, E.gk(s, K, T, rl, rf, sig).call]), c: C.pr, w: 2.5, main: true }, { pts: xs.map(s => [s, Math.max(s * Math.exp((rl - rf) * T) - K, 0) * Math.exp(-rl * T)]), c: C.mut, w: 1.5, dash: true }, { pts: xs.map(s => [s, E.gk(s, K, T, rl, rf, sig).put]), c: C.ca, w: 2 }], xf: t => t.toFixed(R > 10 ? 1 : 3), yf: t => t.toFixed(R > 10 ? 2 : 4), xl: `spot ${F.ccy}/${L.ccy}`, label: 'FX option values' });
    legend('fx-leg', [['Call value today vs spot', C.pr], ['Discounted forward intrinsic', C.mut, 1], ['Put value', C.ca]]);
    const al = E.yf(L.rfr.dc, spotD, mat), af = E.yf(F.rfr.dc, spotD, mat), sl = (1 / Pl - 1) / al, sf = (1 / Pf - 1) / af, days = mat - spotD;
    const Fn = R * Math.exp((rl - rf) * T), unit = pips === 100 ? 'paise' : 'pips';
    let extra = ''; if (/360/.test(F.rfr.dc) !== /360/.test(L.rfr.dc)) { const w360 = /360/.test(F.rfr.dc) ? F : L, gl = 1 + sl * (w360 === L ? days / 365 : al), gf = 1 + sf * (w360 === F ? days / 365 : af);
      extra = ` Reading the ${w360.ccy} rate on a 365-day year instead of 360 would move the forward by <b>${fx((R * gl / gf - Fw) * pips, 1)} ${unit}</b>.`; }
    $('fx-cip').innerHTML = `Covered interest parity in market terms: F = R(1 + r<sub>${esc(L.ccy)}</sub>α<sub>l</sub>)/(1 + r<sub>${esc(F.ccy)}</sub>α<sub>f</sub>) from spot ${E.fmtD(spotD)} to ${E.fmtD(mat)}, with r<sub>${esc(L.ccy)}</sub> = ${pct(sl, 4)} on ${L.rfr.dc} (α<sub>l</sub> = ${fx(al, 5)}) and r<sub>${esc(F.ccy)}</sub> = ${pct(sf, 4)} on ${F.rfr.dc} (α<sub>f</sub> = ${fx(af, 5)}). The notes' F = Re<sup>(r<sup>l</sup> − r<sup>f</sup>)(T−t)</sup> with continuous rates from today gives ${fx(Fn, 4)}, ${fx((Fn - Fw) * pips, 1)} ${unit} away because it ignores the spot lag.${extra}`;
    // buy-back guarantee
    const bR = V('bb-r'), bbd = V('bb-d'), bs = V('bb-v') / 100, v = (1 / bR) * (2 * E.ncdf(bs * Math.sqrt(bbd / 365) / 2) - 1), perLocal = v * bR, need = V('bb-fee') / perLocal;
    $('bb-k').innerHTML = kpi('Put value per foreign unit', fx(v, 6), 'n', 'in foreign currency') + kpi('Per local unit exchanged', fx(perLocal, 6)) + kpi('Break-even amount', fx(need, 0), 'm', 'local units per contract');
    $('bb-n').textContent = `At the money with both rates ≈ 0: (1/R)(2Φ(σ√(T−t)/2) − 1). The notes quote $0.01429998 for "30 days" but compute with 31/365; with ${bbd} days this gives ${fx(v, 8)}.`;
    // Margrabe
    const mg = E.margrabe(V('mg-x'), V('mg-y'), V('mg-T'), V('mg-s1') / 100, V('mg-s2') / 100, V('mg-r'));
    $('mg-k').innerHTML = kpi('Exchange option (X − Y)⁺', fx(mg.price, 4), 'n') + kpi('Effective vol σ̂', pct(mg.s, 2), '', '√(σ_X² + σ_Y² − 2ρσ_Xσ_Y)');
    table('nm-t', ['Numéraire N_t', 'Measure', 'Martingale', 'Prices'], [
      ['Money market e^(∫r)', 'Risk-neutral P*', 'Discounted bonds (Prop 1.1)', 'Bonds via (1.3.2), PDE (1.4.3)'],
      ['Bond P(t,T_{i+1})', 'Forward P̂_{i+1}', 'LIBOR / SOFR forward L, R (Prop 4.4, 4.9)', 'Caplets, floorlets (4.3.4), (4.3.13)'],
      ['Bond P(t,T_i)', 'Forward P̂_i', 'P(t,T_j)/P(t,T_i)', 'Bond options (4.2.1)'],
      ['Annuity Σ α_k P(t,T_{k+1})', 'Swap measure P̂_{i,j}', 'Swap rate S(t,T_i,T_j) (Prop 4.13)', 'Swaptions (4.18), (4.19)'],
      ['Foreign money market × R_t', 'Foreign P̂', 'e^((r_l − r_f)t)/R_t', 'FX options (3.3.7)–(3.3.9)'],
      ['Any asset Y_t', 'P̂ with dP̂/dP* = Y_T e^(−∫r)/Y_0', 'X_t / Y_t', 'Exchange options (3.4.4)']]);
    steps('fx-m', [['Exchange-rate drift under P*', 'dR<sub>t</sub> = (r<sup>l</sup> − r<sup>f</sup>)R<sub>t</sub>dt + σR<sub>t</sub>dW<sub>t</sub>', `r_l = ${pct(rl, 4)}, r_f = ${pct(rf, 4)} (continuous, from each curve)`, 'Prop 3.10'],
      ['Garman–Kohlhagen call', 'e<sup>−(T−t)r<sup>f</sup></sup>R<sub>t</sub>Φ(d₊) − κe<sup>−(T−t)r<sup>l</sup></sup>Φ(d₋), d<sub>±</sub> = [log(R/κ) + (T − t)(r<sup>l</sup> − r<sup>f</sup> ± σ²/2)]/(σ√(T − t))', `d₊ = ${fx(g.dp, 5)}, call = ${fx(g.call, 6)}`, '(3.3.7)'],
      ['Call/put duality', 'e<sup>−(T−t)r<sup>l</sup></sup>E*[(R<sub>T</sub> − κ)⁺] = κR<sub>t</sub>e<sup>−(T−t)r<sup>f</sup></sup>Ê[(1/κ − 1/R<sub>T</sub>)⁺]', `difference ${fx(g.duality - g.call, 12)}`, '(3.3.9)'],
      ['Margrabe', 'E*[e<sup>−∫r</sup>(X<sub>T</sub> − κN<sub>T</sub>)⁺] = X<sub>t</sub>Φ(d₊) − κN<sub>t</sub>Φ(d₋), with the zero-rate Black–Scholes formula in X/N', fx(mg.price, 6), '(3.4.4)']]);
  }
};

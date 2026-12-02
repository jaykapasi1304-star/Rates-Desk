/* ---------- Caps and floors (§4.3) ---------- */
const RATE_TYPES = [['backward-decay', 'Backward-looking, vol decays in the period (market)'], ['backward-notes', 'Backward-looking, vol to period end (Prop 4.10)'], ['forward', 'Forward-looking term rate (LIBOR / EURIBOR, Prop 4.5)']];
M.caps = {
  title: 'Caps & floors',
  html() {
    return `<div class="grid"><div>
  <h2 id="cp-h">Cap</h2><p class="lede" id="cp-l"></p>
  <div class="bars" id="cp-bars"></div>
  <h3>Caplet by caplet</h3><div class="scroll"><table id="cp-t"></table></div>
 </div><aside>
  <div class="kpis" id="cp-kpi"></div>
  <div class="form" style="margin-top:12px">${fSel('cp-type', 'Instrument', [['cap', 'Cap'], ['floor', 'Floor']], 'cap')}${fNum('cp-n', 'Maturity', 3, { u: 'years' })}${fSel('cp-f', 'Reset frequency', [['1', 'Monthly'], ['3', 'Quarterly'], ['6', 'Semi-annual'], ['12', 'Annual']], '3')}${fSel('cp-dc', 'Accrual day count', DCS, 'ACT/360')}
   ${fNum('cp-k', 'Strike', '', { u: '%', ph: 'ATM' })}${fNum('cp-not', 'Notional', 10000000)}${fSel('cp-mod', 'Volatility model', MODELS, 'normal')}${fNum('cp-v', 'Flat volatility', 100, { u: 'bp', hint: 'Sample value: use a dealer quote' })}${fNum('cp-sh', 'Shift (shifted Black)', 2, { u: '%' })}
   ${fSel('cp-rt', 'Rate type', RATE_TYPES, 'backward-decay')}${fSel('cp-idx', 'Index curve', [['ois', 'Overnight curve']], 'ois')}</div>
  ${fChk('cp-first', 'Include the first period (already fixed for term rates)', false)}
  <div class="cmp" id="cp-c"></div>
  <h3>Implied volatility from a premium</h3><div class="form">${fNum('cp-px', 'Quoted premium', '', { u: 'ccy', ph: 'e.g. 150000' })}</div><p class="note" id="cp-iv"></p>
 </aside></div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="cp-m"></ol></details>`;
  },
  init() { bindInputs('p-caps', () => this.run());
    $('cp-mod').addEventListener('change', () => { const m = mkt(), mo = V('cp-mod'); setV('cp-v', mo === 'normal' ? volOut('normal', m.vol.cap) : volOut('black', m.vol.black)); $('cp-v-u').textContent = volUnit(mo); this.run(); }); },
  onMarket() { const m = mkt(); setV('cp-f', String(m.cap.months)); setV('cp-dc', m.cap.dc); setV('cp-rt', m.cap.rateType); setV('cp-first', false); setV('cp-mod', m.vol.model);
    setV('cp-v', volOut(m.vol.model, m.vol.model === 'normal' ? m.vol.cap : m.vol.black)); $('cp-v-u').textContent = volUnit(m.vol.model); setV('cp-sh', m.vol.shift * 100);
    $('cp-idx').innerHTML = `<option value="ois">${esc(m.rfr.name)} curve</option>` + (m.term ? `<option value="term" selected>${esc(m.term.name)} = OIS + ${m.term.basisBp} bp</option>` : ''); },
  params() { const m = mkt(), mo = V('cp-mod');
    return { months: Math.round(V('cp-n') * 12), freqMonths: +V('cp-f'), dc: V('cp-dc'), notional: V('cp-not'), isCap: V('cp-type') === 'cap', model: mo, vol: volIn(mo, V('cp-v')), shift: V('cp-sh') / 100,
      rateType: V('cp-rt'), includeFirst: V('cp-first'), proj: V('cp-idx') === 'term' ? projOf() : disc(), payLag: V('cp-rt') === 'forward' ? 0 : m.cap.payLag, notesAccrual: V('cp-dc') === 'YEARS' }; },
  run() {
    const m = mkt(), c = disc(), p = this.params();
    let pr = E.capFloor(c, m, S.val, { ...p, K: 0.05 }); const live = pr.rows.filter(r => !r.skip), atm = live.reduce((s, r) => s + r.acc * r.DF * r.F, 0) / live.reduce((s, r) => s + r.acc * r.DF, 0);
    const K = isFinite(V('cp-k')) ? V('cp-k') / 100 : atm; p.K = K; pr = E.capFloor(c, m, S.val, p);
    const name = p.isCap ? 'cap' : 'floor', N = p.notional;
    $('cp-h').textContent = `${V('cp-n')}-year ${m.cap.index} ${name} at ${pct(K, 3)}`;
    const best = pr.rows.reduce((a, b) => b.pv > a.pv ? b : a, pr.rows[0]);
    const up = pr.total / N * 1e4, run = pr.total / N / pr.annuity * 1e4, lastLive = pr.rows[pr.rows.length - 1];
    $('cp-l').textContent = `Premium ${money(pr.total)} on ${money(N)}: ${fx(up, 1)} bp of notional upfront, or ${fx(run, 1)} bp a year spread over the life of the ${name}. ${best === lastLive ? `Value rises with expiry because later fixings carry more variance; the largest ${name}let covers` : `The largest ${name}let covers`} ${E.fmtD(best.start)} to ${E.fmtD(best.end)}.`;
    const mx = Math.max(...pr.rows.map(r => r.pv), 1e-12);
    $('cp-bars').innerHTML = pr.rows.map(r => `<div class="bar${r.skip ? ' skip' : ''}"><span>${E.fmtD(r.start).replace(/ 20(\d\d)$/, " '$1")}</span><span class="t"><i style="width:${(r.pv / mx * 100).toFixed(1)}%"></i></span><span>${r.skip ? 'fixed' : money(r.pv)}</span></div>`).join('');
    $('cp-kpi').innerHTML = kpi('Premium', money(pr.total), 'm') + kpi('Upfront', fx(up, 1) + ' bp', '', 'of notional') + kpi('Running', fx(run, 1) + ' bp/yr', '', 'premium ÷ annuity') + kpi('ATM strike', pct(atm, 3), '', 'par rate of the cap schedule');
    const blackLike = p.model !== 'normal';
    table('cp-t', ['#', 'Accrual start', 'End', 'α', 'Forward F', 'Variance time', 'P(0,pay)'].concat(blackLike ? ['Φ(d₊)', 'Φ(d₋)'] : []).concat(['PV']),
      pr.rows.map((r, i) => [i + 1, E.fmtD(r.start), E.fmtD(r.end), fx(r.acc, 5), pct(r.F, 4), r.skip ? 'fixed' : fx(r.Tv, 4) + 'y', fx(r.DF, 6)].concat(blackLike ? [r.skip || !isFinite(r.d1) ? '—' : fx(E.ncdf(r.d1), 4), r.skip || !isFinite(r.d2) ? '—' : fx(E.ncdf(r.d2), 4)] : []).concat([money(r.pv)])));
    // comparisons
    const alt = rt => E.capFloor(c, m, S.val, { ...p, rateType: rt, payLag: rt === 'forward' ? 0 : m.cap.payLag }).total;
    const pf = alt('forward'), pn = alt('backward-notes'), pd = alt('backward-decay'), pyrs = E.capFloor(c, m, S.val, { ...p, notesAccrual: true }).total;
    const other = p.model === 'normal' ? 'black' : 'normal', ivOther = E.flatCapVol(c, m, S.val, { ...p, model: other }, pr.total);
    $('cp-c').innerHTML = `<b>Rate type</b>, same model and vol: fixing at the start ${money(pf)}; notes' Prop 4.10, variance to the period end <span class="pn">${money(pn)}</span>; market decay <span class="pm">${money(pd)}</span>. Prop 4.10 with a constant γ overstates the premium of an in-arrears ${name} by ${fx((pn / pd - 1) * 100, 1)}% here.<br><b>Accrual</b>: with α = T<sub>i+1</sub> − T<sub>i</sub> in years the premium is ${money(pyrs)} (${fx((pyrs / pr.total - 1) * 100, 2)}%).<br><b>Model</b>: this premium needs a flat ${other === 'black' ? 'Black vol of ' + pct(ivOther, 2) : 'normal vol of ' + fx(ivOther * 1e4, 1) + ' bp'} in the ${other === 'black' ? "notes' lognormal" : 'Bachelier'} model.`;
    const q = V('cp-px'); $('cp-iv').textContent = isFinite(q) ? (() => { const iv = E.flatCapVol(c, m, S.val, p, q); return isFinite(iv) ? `Flat ${p.model === 'normal' ? 'normal vol ' + fx(iv * 1e4, 2) + ' bp' : 'vol ' + pct(iv, 3)} reprices ${money(q)}.` : 'No volatility reprices that premium; check it exceeds intrinsic value.'; })() : 'Enter a dealer premium to back out the flat volatility.';
    const r0 = pr.rows.find(r => !r.skip) || pr.rows[0];
    steps('cp-m', [
      ['Caplet under the forward measure', '(T<sub>i+1</sub> − T<sub>i</sub>)E*[e<sup>−∫r</sup>(L − κ)⁺] = (T<sub>i+1</sub> − T<sub>i</sub>)P(t,T<sub>i+1</sub>)Ê<sub>i+1</sub>[(L(T<sub>i</sub>,T<sub>i</sub>,T<sub>i+1</sub>) − κ)⁺]', '', '(4.3.1)'],
      ['Black caplet', '(P(t,T<sub>i</sub>) − P(t,T<sub>i+1</sub>))Φ(d₊) − κ(T<sub>i+1</sub> − T<sub>i</sub>)P(t,T<sub>i+1</sub>)Φ(d₋), d<sub>±</sub> = [log(L/κ) ± σ²(T<sub>i</sub> − t)/2]/(σ√(T<sub>i</sub> − t))', '', '(4.3.4)–(4.3.7)'],
      ['Bachelier caplet (market quote)', 'α P(t,T<sub>pay</sub>)[(F − κ)Φ(d) + σ<sub>N</sub>√τ φ(d)], d = (F − κ)/(σ<sub>N</sub>√τ)', `first live caplet: F = ${pct(r0.F, 4)}, τ = ${fx(r0.Tv, 4)}`],
      ['Variance time', 'forward-looking: τ = T<sub>s</sub>; notes Prop 4.10: τ = T<sub>e</sub>; vol decaying linearly through the accrual period: τ = T<sub>s</sub> + (T<sub>e</sub> − T<sub>s</sub>)/3', `${fx(r0.Ts, 4)}, ${fx(r0.Te, 4)}, ${fx(E.varTime('backward-decay', r0.Ts, r0.Te), 4)}`, '(4.3.13)'],
      ['Floorlet', 'κ(T<sub>i+1</sub> − T<sub>i</sub>)P(t,T<sub>i+1</sub>)Φ(−d₋) − (P(t,T<sub>i</sub>) − P(t,T<sub>i+1</sub>))Φ(−d₊)', '', '(4.3.9)'],
      ['Cap = sum of caplets', 'Σ (T<sub>k+1</sub> − T<sub>k</sub>)P(t,T<sub>k+1</sub>)Bl(L(t,T<sub>k</sub>,T<sub>k+1</sub>), κ, σ<sub>k</sub>, T<sub>k</sub> − t)', money(pr.total), '(4.3.10)'],
      ['Hedge in bonds (Black)', 'hold Φ(d₊) of P(t,T<sub>i</sub>) and −Φ(d₊) − κ(T<sub>i+1</sub> − T<sub>i</sub>)Φ(d₋) of P(t,T<sub>i+1</sub>)', blackLike && isFinite(r0.d1) ? `${fx(E.ncdf(r0.d1), 4)} and ${fx(-E.ncdf(r0.d1) - K * r0.acc * E.ncdf(r0.d2), 4)}` : 'switch to Black to see the hedge', '(4.3.8)']]);
  }
};

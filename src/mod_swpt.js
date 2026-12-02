/* ---------- Swaptions and bond options (§4.2, 4.4, 4.5) ---------- */
M.swaptions = {
  title: 'Swaptions',
  html() {
    return `<div class="grid"><div>
  <h2 id="sp-h">Swaption</h2><p class="lede" id="sp-l"></p>
  <div class="fig" id="sp-fig"></div><div class="legend" id="sp-leg"></div>
  <div class="cmp" id="sp-c"></div>
 </div><aside>
  <div class="kpis" id="sp-kpi"></div>
  <div class="form" style="margin-top:12px">${fSel('sp-side', 'Type', [['payer', 'Payer (call on the swap rate)'], ['receiver', 'Receiver (put)']], 'payer')}${fNum('sp-e', 'Option expiry', 24, { u: 'months' })}${fNum('sp-t', 'Swap tenor', 10, { u: 'years' })}${fNum('sp-k', 'Strike', '', { u: '%', ph: 'ATM' })}
   ${fNum('sp-not', 'Notional', 10000000)}${fSel('sp-mod', 'Volatility model', MODELS, 'normal')}${fNum('sp-v', 'Volatility', 100, { u: 'bp', hint: 'Sample value: use a dealer quote' })}${fNum('sp-sh', 'Shift (shifted Black)', 2, { u: '%' })}${fSel('sp-idx', 'Floating index', [['ois', 'Overnight (OIS)']], 'ois')}</div>
  <h3>Hull–White fitted to today's curve</h3>
  <div class="form">${fNum('hw-b', 'Mean reversion b', 0.03)}${fNum('hw-s', 'σ (normal, short rate)', 100, { u: 'bp' })}</div>
  <div class="row"><button class="b g" type="button" id="hw-cal">Calibrate σ to the premium above</button></div>
  <div class="kpis" id="hw-k"></div><p class="note" id="hw-n"></p>
 </aside></div>
 <div class="two"><div><h3>Bond option (Prop 4.3) under Hull–White</h3>
   <div class="form">${fSel('bo-cp', 'Type', [['1', 'Call on P(T,S)'], ['-1', 'Put on P(T,S)']], '1')}${fNum('bo-T', 'Option expiry T', 2, { u: 'years' })}${fNum('bo-S', 'Bond maturity S', 7, { u: 'years' })}${fNum('bo-K', 'Strike', '', { ph: 'forward price' })}</div>
   <div class="kpis" id="bo-k" style="margin-top:10px"></div></div>
  <div><h3>Volatility converter</h3>
   <div class="form">${fNum('vc-f', 'Forward', 4, { u: '%' })}${fNum('vc-k', 'Strike', 4, { u: '%' })}${fNum('vc-t', 'Expiry', 2, { u: 'years' })}${fNum('vc-n', 'Normal vol', 100, { u: 'bp' })}</div>
   <div class="kpis" id="vc-o" style="margin-top:10px"></div></div></div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="sp-m"></ol></details>`;
  },
  init() { bindInputs('p-swaptions', () => this.run());
    $('sp-mod').addEventListener('change', () => { const m = mkt(), mo = V('sp-mod'); setV('sp-v', mo === 'normal' ? volOut('normal', m.vol.sw) : volOut('black', m.vol.black)); $('sp-v-u').textContent = volUnit(mo); this.run(); });
    $('hw-cal').addEventListener('click', () => { const x = this.hwFit(); if (isFinite(x)) { setV('hw-s', +(x * 1e4).toFixed(2)); this.run(); } }); },
  onMarket() { const m = mkt(); setV('sp-mod', m.vol.model); setV('sp-v', volOut(m.vol.model, m.vol.model === 'normal' ? m.vol.sw : m.vol.black)); $('sp-v-u').textContent = volUnit(m.vol.model); setV('sp-sh', m.vol.shift * 100);
    $('sp-idx').innerHTML = `<option value="ois">${esc(m.rfr.name)} OIS</option>` + (m.term ? `<option value="term">${esc(m.term.name)} swap (projected = OIS + basis)</option>` : ''); },
  params() { const mo = V('sp-mod'); return { expiryMonths: Math.round(V('sp-e')), tenorMonths: Math.round(V('sp-t') * 12), K: V('sp-k') / 100, payer: V('sp-side') === 'payer', model: mo, vol: volIn(mo, V('sp-v')), shift: V('sp-sh') / 100, notional: V('sp-not'), index: V('sp-idx'), proj: projOf() }; },
  hwPrice(r, b, s) { const hw = E.hw(disc(), b, s), Tn = tau(r.start), pays = r.fixed.map(x => tau(x.pay)), cp = r.fixed.map((x, i) => r.K * x.acc + (i === r.fixed.length - 1 ? 1 : 0));
    return hw.swaption(Tn, pays, cp, r._payer ? 1 : -1) * (r._N || 1); },
  hwFit() { const r = this.last; if (!r || V('sp-idx') === 'term') return NaN; return E.brent(s => this.hwPrice(r, V('hw-b'), s) - r.pv, 1e-6, 0.2); },
  run() {
    const m = mkt(), c = disc(), p = this.params(), r = E.swaption(c, m, S.val, p); r._payer = p.payer; r._N = p.notional; this.last = r;
    const typ = p.payer ? 'payer' : 'receiver', cp = p.payer ? 1 : -1;
    $('sp-h').textContent = `${V('sp-e')}m × ${V('sp-t')}y ${typ} swaption, ${p.index === 'term' && m.term ? m.term.name : m.rfr.name}`;
    $('sp-l').textContent = `The forward swap rate is ${pct(r.S, 3)}; the option to ${p.payer ? 'pay' : 'receive'} ${pct(r.K, 3)} costs ${money(r.pv)}, or ${fx(r.bp * r.A, 1)} bp of notional (${fx(r.bp, 1)} bp running on an annuity of ${fx(r.A, 3)}).`;
    $('sp-kpi').innerHTML = kpi('Premium', money(r.pv), 'm') + kpi('Forward swap rate', pct(r.S, 4)) + kpi('Annuity P(t,Ti,Tj)', fx(r.A, 5), 'n', '(2.2.3)') + kpi('Delta', money(r.delta), '', 'per 1 bp move in S') + kpi('Vega', money(r.vega), '', p.model === 'normal' ? 'per 1 bp normal vol' : 'per 1% vol');
    // picture: premium across strikes, normal vs lognormal at the same ATM premium
    const blackAtm = E.convertVol('normal', p.model === 'normal' ? p.vol : E.convertVol(p.model, p.vol, 'normal', r.S, r.S, r.T, p.shift), 'black', r.S, r.S, r.T);
    const nAtm = p.model === 'normal' ? p.vol : E.convertVol(p.model, p.vol, 'normal', r.S, r.S, r.T, p.shift);
    const ks = grid(Math.max(r.S - 0.02, 0.0005), r.S + 0.02, 80);
    plot($('sp-fig'), { series: [{ pts: ks.map(k => [k, r.A * E.bach(r.S, k, nAtm, r.T, cp) * 1e4]), c: C.ca, w: 2.5, main: true }, { pts: ks.map(k => [k, r.A * E.black(r.S, k, blackAtm, r.T, cp) * 1e4]), c: C.pr, w: 2, dash: true }, { pts: [[r.K, r.A * r.unit * 1e4]], c: C.ink, dots: true, r: 5 }], xf: yPct(1), yf: t => t.toFixed(0), xl: 'strike', label: 'Premium by strike' });
    legend('sp-leg', [[`Bachelier, ${fx(nAtm * 1e4, 1)} bp normal vol (market quote)`, C.ca], [`Black (4.18), ${pct(blackAtm, 2)} lognormal vol (notes)`, C.pr, 1], ['This swaption', C.ink]]);
    const otm = p.payer ? r.S + 0.01 : r.S - 0.01, dN = r.A * E.bach(r.S, otm, nAtm, r.T, cp), dB = r.A * E.black(r.S, otm, blackAtm, r.T, cp);
    $('sp-c').innerHTML = `Both models agree at the money by construction. 100 bp ${p.payer ? 'above' : 'below'} the forward the lognormal model prices the option at ${fx(dB * 1e4, 1)} bp against ${fx(dN * 1e4, 1)} bp in Bachelier (${fx((dB / dN - 1) * 100, 0)}%): a flat Black vol carries a skew that markets quote separately. Prop 4.15 bound: the ${typ} is worth at most ${money(r.bound)} (a strip of options on each forward, all expiring at T<sub>i</sub>), ${r.pv <= r.bound + 1e-9 ? 'and it is' : 'but it is not'} below that.`;
    // Hull-White
    if (p.index === 'term' && m.term) { $('hw-k').innerHTML = ''; $('hw-n').textContent = 'The Hull–White panel prices single-curve OIS swaptions; switch the index to OIS.'; }
    else { const b = V('hw-b'), s = V('hw-s') / 1e4, hp = this.hwPrice(r, b, s), hw = E.hw(c, b, s);
      $('hw-k').innerHTML = kpi('Hull–White price', money(hp), 'n', 'Jamshidian decomposition') + kpi('Gap to the quote', money(hp - r.pv)) + kpi('P(0,10) from the model', fx(hw.P(0, 10, c.fwd(0)), 6), '', `market ${fx(c.df(10), 6)}`);
      $('hw-n').textContent = 'θ(t) is chosen so that the model reproduces today\'s discount curve exactly (the fix for Figure 2.16); σ is then the only knob, set by calibrating to one option price. Calibrate to the ATM quote and look at the gap at other strikes: that gap is the model\'s implied skew.'; }
    // bond option
    const hb = E.hw(c, V('hw-b'), V('hw-s') / 1e4), T = V('bo-T'), Sx = V('bo-S');
    if (Sx > T && T > 0) { const fwdP = c.df(Sx) / c.df(T), K = isFinite(V('bo-K')) ? V('bo-K') : fwdP, ob = hb.zbo(T, Sx, K, +V('bo-cp'));
      $('bo-k').innerHTML = kpi('Option price', fx(ob, 6), 'n', 'per unit face') + kpi('Forward bond price', fx(fwdP, 6), '', 'P(0,S)/P(0,T)') + kpi('Strike used', fx(K, 6)); }
    // converter
    const F = V('vc-f') / 100, K2 = V('vc-k') / 100, T2 = V('vc-t'), sn = V('vc-n') / 1e4, sb = F > 0 && K2 > 0 ? E.convertVol('normal', sn, 'black', F, K2, T2) : NaN;
    $('vc-o').innerHTML = kpi('Black vol', pct(sb, 3), 'n') + kpi('Rule of thumb σ_N/F', pct(sn / F, 3), '', 'exact only at the money as T → 0') + kpi('Shifted Black (2% shift)', pct(E.convertVol('normal', sn, 'shifted', F, K2, T2, 0.02), 3));
    steps('sp-m', [
      ['Payer swaption payoff', 'P(T<sub>i</sub>,T<sub>i</sub>,T<sub>j</sub>)(S(T<sub>i</sub>,T<sub>i</sub>,T<sub>j</sub>) − κ)⁺', '', '(4.5.5)'],
      ['Change to the swap measure', 'price = P(t,T<sub>i</sub>,T<sub>j</sub>) Ê<sub>i,j</sub>[(S(T<sub>i</sub>) − κ)⁺]: the annuity is the numéraire, the swap rate is a martingale', `annuity ${fx(r.A, 6)}`, 'Prop 4.13, 4.17'],
      ['Black payer swaption', '(P(t,T<sub>i</sub>) − P(t,T<sub>j</sub>))Φ(d₊) − κΦ(d₋)Σ(T<sub>k+1</sub> − T<sub>k</sub>)P(t,T<sub>k+1</sub>)', isFinite(r.d1) ? `d₊ = ${fx(r.d1, 5)}, d₋ = ${fx(r.d2, 5)}` : 'switch to Black to see d±', '(4.5.10)–(4.5.12)'],
      ['Bachelier (market)', 'A[(S − κ)Φ(d) + σ<sub>N</sub>√T φ(d)], d = (S − κ)/(σ<sub>N</sub>√T)', `${fx(r.unit * 1e4, 3)} bp running`],
      ['Upper bound', 'payer ≤ Σ α<sub>k</sub>P(t,T<sub>k+1</sub>)Ê[(L(T<sub>i</sub>,T<sub>k</sub>,T<sub>k+1</sub>) − κ)⁺]', money(r.bound), 'Prop 4.15'],
      ['Hull–White bond option', 'P(0,S)Φ(h) − KP(0,T)Φ(h − v), v = σ(1 − e<sup>−b(S−T)</sup>)/b × √((1 − e<sup>−2bT</sup>)/(2b))', '', 'Prop 4.3'],
      ['Jamshidian', 'payer swaption = Σ c<sub>k</sub> × put on P(T<sub>i</sub>,T<sub>k</sub>) struck at P(T<sub>i</sub>,T<sub>k</sub>; r*), where Σ c<sub>k</sub>P(T<sub>i</sub>,T<sub>k</sub>; r*) = 1', '']]);
  }
};

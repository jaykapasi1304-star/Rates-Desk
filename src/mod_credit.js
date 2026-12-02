/* ---------- Credit (Chapter 5) ---------- */
M.credit = {
  title: 'Credit',
  html() {
    return `<div class="grid"><div>
  <h2>Default probabilities: priced versus observed</h2><p class="lede" id="cr-l"></p>
  <div class="fig" id="cr-fig"></div><div class="legend" id="cr-leg"></div>
  <h3>CDS bootstrap</h3><div class="scroll"><table id="cr-t"></table></div><p class="note">Market convention: quarterly premiums on ACT/360, recovery of par paid at default, piecewise-constant hazard rates. Quarterly dates run from today rather than the IMM roll dates, and the spreads shown are sample values.</p>
 </div><aside>
  <div class="kpis" id="cr-k"></div>
  <div class="form" style="margin-top:12px">${fNum('cds-1', '1y CDS', 60, { u: 'bp' })}${fNum('cds-3', '3y CDS', 95, { u: 'bp' })}${fNum('cds-5', '5y CDS', 125, { u: 'bp' })}${fNum('cds-7', '7y CDS', 145, { u: 'bp' })}${fNum('cds-10', '10y CDS', 165, { u: 'bp' })}${fNum('cds-R', 'Recovery', 40, { u: '%' })}</div>
  <h3>Compare with Table 5.2</h3>
  <div class="form">${fSel('t52-r', 'Rating', E.table52.map((r, i) => [i, r[0]]), 3)}${fSel('t52-s', 'Series', [['2', "Moody's corporate"], ['1', "Moody's municipal"], ['4', 'S&P corporate'], ['3', 'S&P municipal']], '2')}${fNum('t52-h', 'Horizon of the table', 10, { u: 'years', hint: 'The notes do not state it; 10 years is an assumption' })}</div>
 </aside></div>
 <div class="two">
  <div><h3>Defaultable zero-coupon bond</h3>
   <div class="form">${fNum('dz-T', 'Maturity T', 5, { u: 'years' })}${fNum('dz-l', 'Hazard rate λ', 2, { u: '%' })}${fNum('dz-R', 'Recovery', 40, { u: '%' })}${fNum('dz-p', 'Observed risky price', '', { u: 'per 100', ph: 'optional' })}</div>
   <div class="scroll" style="margin-top:10px"><table id="dz-t"></table></div><p class="note" id="dz-n"></p></div>
  <div><h3>Hazard rates from a strip of risky zeros (§5.3)</h3>
   <div class="form">${[1, 2, 3, 4, 5].map(k => fNum('st-' + k, `P_d(0,${k}y)`, '', { u: 'per 100' })).join('')}</div>
   <div class="row"><button class="b g" type="button" id="st-fill">Fill from the CDS curve (zero recovery)</button></div><div class="scroll"><table id="st-t"></table></div></div>
 </div>
 <div class="two"><div><h3>Correlated rates and default intensity (Exercise 5.4)</h3>
   <div class="form">${fNum('vd-a', 'a (rate speed)', 0.2)}${fNum('vd-s', 'σ (rate vol)', 1, { u: '%' })}${fNum('vd-b', 'b (intensity speed)', 0.3)}${fNum('vd-e', 'η (intensity vol)', 1.5, { u: '%' })}${fNum('vd-r', 'Correlation ρ', -0.5)}${fNum('vd-r0', 'r₀', 4, { u: '%' })}${fNum('vd-l0', 'λ₀', 2, { u: '%' })}${fNum('vd-T', 'Maturity', 10, { u: 'years' })}</div>
   <div class="kpis" id="vd-k" style="margin-top:10px"></div><p class="note">Both processes are zero-mean Vasicek as in Exercise 5.3, so this panel is a sensitivity study rather than a market price.</p></div>
  <div><h3>Reading the numbers</h3><p class="note" id="cr-w"></p></div></div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="cr-m"></ol></details>`;
  },
  init() { bindInputs('p-credit', () => this.run());
    $('st-fill').addEventListener('click', () => { const c = disc(); if (!this.cds) this.run(); [1, 2, 3, 4, 5].forEach(k => setV('st-' + k, +(100 * c.df(k) * this.cds.S(k)).toFixed(5))); this.run(); }); },
  onMarket() { this.cds = null; [1, 2, 3, 4, 5].forEach(k => setV('st-' + k, '')); },
  run() {
    const c = disc(), R = V('cds-R') / 100, quotes = [1, 3, 5, 7, 10].map(T => ({ T, bp: V('cds-' + T) })).filter(q => isFinite(q.bp) && q.bp > 0);
    const cds = E.credit.cdsBootstrap(c, quotes, R); this.cds = cds; if (!isFinite(V('st-1'))) [1, 2, 3, 4, 5].forEach(k => setV('st-' + k, +(100 * c.df(k) * cds.S(k)).toFixed(5)));
    const row = E.table52[+V('t52-r')], H = V('t52-h'), pdH = row[+V('t52-s')] / 100, lamH = -Math.log(1 - Math.min(pdH, 0.9999)) / H;
    const xs = grid(0, 10, 100), q5 = cds.res.find(r => r.T === 5) || cds.res[cds.res.length - 1], pdQ5 = 1 - cds.S(5), pdP5 = 1 - Math.exp(-lamH * 5);
    plot($('cr-fig'), { series: [{ pts: xs.map(t => [t, 1 - cds.S(t)]), c: C.ca, w: 2.5, main: true }, { pts: xs.map(t => [t, 1 - Math.exp(-lamH * t)]), c: C.pr, w: 2, dash: true }, { pts: cds.res.map(r => [r.T, r.pd]), c: C.ca, dots: true }], yf: yPct(0), xf: t => t + 'y', xl: 'horizon (years)', label: 'Cumulative default probability' });
    legend('cr-leg', [['Risk-neutral, bootstrapped from CDS (market)', C.ca], [`Historical, ${row[0]} ${['', "Moody's muni", "Moody's corporate", 'S&P muni', 'S&P corporate'][+V('t52-s')]}, Table 5.2`, C.pr, 1]]);
    $('cr-l').textContent = `The CDS curve implies a ${pct(pdQ5, 2)} chance of default within five years; the ${row[0]} history in Table 5.2 implies ${pct(pdP5, 2)}, so markets price ${isFinite(pdQ5 / pdP5) && pdP5 > 0 ? fx(pdQ5 / pdP5, 1) + '×' : 'far more than'} the historical rate. The gap is the credit risk premium: hedging and pricing use the risk-neutral curve, capital and expected-loss work uses history.`;
    $('cr-k').innerHTML = kpi('5y risk-neutral PD', pct(pdQ5, 2), 'm') + kpi('5y historical PD', pct(pdP5, 2), 'n', `λ = ${pct(lamH, 3)} from Table 5.2`) + kpi('5y hazard (avg)', pct(-Math.log(cds.S(5)) / 5, 3), '', `credit triangle s/(1−R) = ${pct(q5.bp / 1e4 / (1 - R), 3)}`);
    table('cr-t', ['Tenor', 'Spread', 'Hazard', 'S(T)', 'PD', 's/(1−R)'], cds.res.map(r => [r.T + 'y', r.bp + ' bp', pct(r.lam, 3), fx(r.S, 5), pct(r.pd, 3), pct(r.triangle, 3)]));
    // defaultable zero
    const T = V('dz-T'), lam = V('dz-l') / 100, Rz = V('dz-R') / 100, P = c.df(T), cr = E.credit;
    const zr = cr.zeroRec(P, lam, T), rt = cr.recTreasury(P, lam, T, Rz), rp = cr.recPar(c, lam, T, Rz), sp = x => -Math.log(x / P) / T;
    table('dz-t', ['Convention', 'Price per 100', 'Spread over the curve'], [['Zero recovery (5.3.1)', fx(100 * zr, 4), bps(sp(zr), 1)], [`Recovery ξ = ${pct(Rz, 0)} at maturity (Prop 5.5)`, fx(100 * rt, 4), bps(sp(rt), 1)], [`Recovery of par at default (market)`, fx(100 * rp, 4), bps(sp(rp), 1)], ['Default-free P(0,T)', fx(100 * P, 4), '—']]);
    const obs = V('dz-p') / 100;
    $('dz-n').textContent = isFinite(obs) ? `From the observed price ${fx(100 * obs, 3)}: λ = log(P/P_d)/(T − t) = ${pct(cr.hazardFromPrices(P, obs, T), 3)} with zero recovery, but ${pct(E.brent(l => cr.recPar(c, l, T, Rz) - obs, 1e-8, 3), 3)} once ${pct(Rz, 0)} recovery is paid at default. Ignoring recovery understates the default intensity.` : 'Enter an observed risky price to back out the hazard rate both ways.';
    // strip
    const Ts = [1, 2, 3, 4, 5], Pds = Ts.map(k => V('st-' + k) / 100);
    if (Pds.every(x => isFinite(x) && x > 0)) { const h = cr.stripHazards(c, Ts, Pds); table('st-t', ['Period', 'Forward rate r_k', 'Hazard λ_k', 'Survival to end'], h.map((x, i) => [`${i}y → ${x.T}y`, pct(x.r, 3), pct(x.lam, 3), fx(Math.exp(-h.slice(0, i + 1).reduce((s, y, j) => s + y.lam * (y.T - (j ? h[j - 1].T : 0)), 0)), 5)])); }
    // Vasicek r and lambda
    const vp = { a: V('vd-a'), s: V('vd-s') / 100, b: V('vd-b'), eta: V('vd-e') / 100, rho: V('vd-r'), r0: V('vd-r0') / 100, l0: V('vd-l0') / 100 }, Tv = V('vd-T');
    const v1 = cr.vasDefaultable(vp, Tv), v0 = cr.vasDefaultable({ ...vp, rho: 0 }, Tv);
    $('vd-k').innerHTML = kpi('Defaultable price', fx(100 * v1.Pd, 4), 'n', 'per 100') + kpi('Credit spread', bps(v1.spread, 1)) + kpi('Correlation term e^U', fx(Math.exp(v1.U), 6), '', `ρ = 0 gives spread ${bps(v0.spread, 1)}`);
    $('cr-w').textContent = `Spreads widen with maturity here, so the bootstrapped hazard rises from ${pct(cds.res[0].lam, 2)} to ${pct(cds.res[cds.res.length - 1].lam, 2)}. In Exercise 5.4 a negative ρ between rates and default intensity ${v1.spread > v0.spread ? 'widens' : 'narrows'} the spread by ${dbp(v1.spread, v0.spread, 1)} at ${Tv} years: when rates fall, defaults rise, which is the wrong-way risk a CMBS or loan book feels in a downturn.`;
    steps('cr-m', [
      ['Survival from a hazard rate', 'P(τ > t) = exp(−∫<sub>0</sub><sup>t</sup>λ(u)du)', `S(5) = ${fx(cds.S(5), 5)}`, '(5.1.2)'],
      ['Defaultable bond, zero recovery', 'P<sub>d</sub>(t,T) = 1<sub>τ>t</sub>E*[e<sup>−∫(r+λ)</sup>] = P(t,T)e<sup>−λ(T−t)</sup> for constant λ', fx(zr, 6), '(5.3.1)'],
      ['Recovery ξ at maturity', 'P<sub>d</sub> = P(t,T)[e<sup>−λ(T−t)</sup> + ξ(1 − e<sup>−λ(T−t)</sup>)] when ξ is constant and τ independent of r', fx(rt, 6), 'Prop 5.5'],
      ['Hazards from a strip', 'λ<sub>k</sub> = −r<sub>k</sub> + log(P<sub>d</sub>(t,T<sub>k</sub>)/P<sub>d</sub>(t,T<sub>k+1</sub>))/(T<sub>k+1</sub> − T<sub>k</sub>)', '', '§5.3 (i)'],
      ['CDS legs', 'premium: s Σ α<sub>k</sub>P(0,t<sub>k</sub>)[S(t<sub>k</sub>) + ½(S(t<sub>k−1</sub>) − S(t<sub>k</sub>))]; protection: (1 − R)∫P(0,u)(−dS(u))', `5y hazard ${pct(q5.lam, 3)}`],
      ['Correlated Vasicek', 'P(t,T) = e<sup>U(t,T)</sup>P(τ > T | G<sub>t</sub>)E*[e<sup>−∫r</sup>], U = ρ(ση/ab)(T − t − C(a) − C(b) + C(a + b))', `U = ${fx(v1.U, 6)}`, 'Ex 5.4 (f)']]);
  }
};

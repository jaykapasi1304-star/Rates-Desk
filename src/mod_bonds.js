/* ---------- Coupon bonds (§1.3, Exercises 1.12, 1.13, 1.16) ---------- */
M.bonds = {
  title: 'Bonds',
  html() {
    return `<div class="grid"><div>
  <h2 id="bd-h">Coupon bond</h2><p class="lede" id="bd-l"></p>
  <div class="fig" id="bd-fig"></div><div class="legend" id="bd-leg"></div>
  <h3>Cash flows</h3><div class="scroll"><table id="bd-t"></table></div>
 </div><aside>
  <div class="kpis" id="bd-k"></div>
  <div class="form" style="margin-top:12px">${fNum('bd-c', 'Coupon', 4.5, { u: '% a year' })}${fDate('bd-mat', 'Maturity', E.addMonths(S.val, 120))}${fDate('bd-set', 'Settlement', E.addBD(S.val, 1))}
   ${fSel('bd-f', 'Coupon frequency', [['12', 'Annual'], ['6', 'Semi-annual'], ['3', 'Quarterly']], '6')}${fSel('bd-dc', 'Day count for accrued', DCS.filter(d => d[0] !== 'YEARS'), 'ACT/ACT ICMA')}
   ${fSel('bd-mode', 'Solve for', [['price', 'Price from yield'], ['yield', 'Yield from clean price']], 'price')}${fNum('bd-y', 'Yield (street, compounded at coupon frequency)', 5, { u: '%' })}${fNum('bd-p', 'Clean price', 100, { u: 'per 100' })}</div>
  <div class="row"><button class="b g" type="button" id="bd-def">Use this market's bond conventions</button></div>
  <h3>The same bond in the notes' terms</h3><div class="kpis" id="bd-n"></div><div class="cmp" id="bd-cmp"></div>
  <h3>Against the curve</h3><div class="kpis" id="bd-cv"></div>
 </aside></div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="bd-m"></ol></details>`;
  },
  init() { bindInputs('p-bonds', () => this.run()); $('bd-def').addEventListener('click', () => { this.onMarket(); this.run(); }); },
  onMarket() { const m = mkt(), c = disc(), T = 10; setV('bd-f', String(m.bond.months)); setV('bd-dc', m.bond.dc); setV('bd-set', E.addBD(S.val, m.bond.settleLag));
    setV('bd-mat', E.addMonths(S.val, 120)); const y = E.zeroToComp(c.zero(T), T, 12 / m.bond.months); setV('bd-y', +(y * 100).toFixed(3)); setV('bd-c', +(Math.round(y * 800) / 8).toFixed(3)); },
  run() {
    const m = mkt(), months = +V('bd-f'), dc = V('bd-dc'), set = V('bd-set'), mat = V('bd-mat'), cpn = V('bd-c') / 100;
    if (!(mat > set)) { $('bd-k').innerHTML = '<p class="err">Maturity must be after settlement.</p>'; return; }
    const b = E.bond({ settle: set, maturity: mat, cpn, months, dc });
    let y = V('bd-y') / 100; if (V('bd-mode') === 'yield') { y = b.ytm(V('bd-p')); setV('bd-y', +(y * 100).toFixed(4)); }
    const r = b.risk(y); if (V('bd-mode') === 'price') setV('bd-p', +r.clean.toFixed(4));
    const f = 12 / months, yrs = (mat - set) / 365;
    $('bd-h').textContent = `${(cpn * 100).toFixed(3)}% bond maturing ${E.fmtD(mat)}`;
    $('bd-l').textContent = `At a ${pct(y, 3)} yield the clean price is ${fx(r.clean, 4)}. A 1 bp rise in yield costs ${fx(r.dv01, 4)} per 100 face; after a 100 bp fall, duration predicts a gain of ${fx(r.dirty * r.mod * 0.01, 3)} and convexity adds ${fx(0.5 * r.dirty * r.conv * 1e-4, 3)} more.`;
    $('bd-k').innerHTML = kpi('Clean price', fx(r.clean, 4), 'm') + kpi('Dirty price', fx(r.dirty, 4)) + kpi('Accrued', fx(b.accrued, 4), '', `${dc}, ${fx(b.accFrac * 100, 2)}% of the period`) + kpi('Yield to maturity', pct(y, 4), 'm') + kpi('Modified duration', fx(r.mod, 4)) + kpi('DV01 per 100', fx(r.dv01, 4)) + kpi('Convexity', fx(r.conv, 3));
    // price-yield picture
    const ys = grid(y - 0.03, y + 0.03, 120), P0 = r.dirty;
    plot($('bd-fig'), { series: [{ pts: ys.map(v => [v, b.dirty(v)]), c: C.ca, w: 2.5, main: true }, { pts: ys.map(v => [v, P0 * (1 - r.mod * (v - y))]), c: C.pr, w: 1.5, dash: true }, { pts: ys.map(v => [v, P0 * (1 - r.mod * (v - y) + 0.5 * r.conv * (v - y) ** 2)]), c: C.pr, w: 1.5, op: 0.7 }, { pts: [[y, P0]], c: C.ink, dots: true, r: 5 }], xf: yPct(1), yf: t => t.toFixed(0), xl: 'yield', label: 'Price–yield curve' });
    legend('bd-leg', [['Dirty price at each yield (market)', C.ca], ['Duration tangent', C.pr, 1], ['Duration + convexity', C.pr], ['Today', C.ink]]);
    const nt = E.bondNotes(b.cfs, set, r.dirty);
    $('bd-n').innerHTML = kpi('Continuous yield f̃ (1.4.38)', pct(nt.y, 4), 'n') + kpi('Duration D (Ex 1.16)', fx(nt.D, 4) + 'y', 'n', 'PV-weighted time') + kpi('Convexity C = D² + S²', fx(nt.C, 3), 'n', `dispersion S² = ${fx(nt.S2, 3)}`);
    $('bd-cmp').innerHTML = `The notes discount with e<sup>−t·f̃</sup> and measure time in years from settlement; the market compounds at the coupon frequency (${f}× a year) and counts accrued interest on ${dc}. The continuous yield is <b>${dbp(nt.y, y, 1)}</b> away from the street yield, and the notes' duration ${fx(nt.D, 3)} equals the Macaulay duration ${fx(r.mac, 3)} up to the day-count of the cash-flow times; the modified duration ${fx(r.mod, 3)} divides by 1 + y/${f}.`;
    const c = disc(), fromCurve = b.cfs.reduce((s, x) => s + x.amt * c.df(tau(x.pay)), 0) / c.df(tau(set)), dirtyMkt = r.dirty;
    const zs = E.brent(z => b.cfs.reduce((s, x) => s + x.amt * c.df(tau(x.pay)) * Math.exp(-z * tau(x.pay)), 0) / c.df(tau(set)) - dirtyMkt, -0.2, 0.2);
    $('bd-cv').innerHTML = kpi('Dirty price off the curve', fx(fromCurve, 4), '', 'Σ CF × P(0,t)/P(0,settle)') + kpi('Z-spread to the curve', isFinite(zs) ? bps(zs, 1) : '—', 'm', zs > 0 ? 'cheap to the curve' : 'rich to the curve');
    table('bd-t', ['Coupon date', 'Paid', 'Amount', 'Periods k', 'Discount (1 + y/f)^−k', 'PV'], b.cfs.map(x => { const d = Math.pow(1 + y / f, -x.k); return [E.fmtD(x.date), E.fmtD(x.pay), fx(x.amt, 4), fx(x.k, 4), fx(d, 6), fx(x.amt * d, 4)]; }));
    steps('bd-m', [
      ['Coupon bond as a portfolio of zeros', 'P<sub>c</sub>(t,T) = Σ c<sub>k</sub> P(t,T<sub>k</sub>) + P(t,T)', `off the curve: ${fx(fromCurve, 4)} per 100 dirty`, '(1.3.3)'],
      ['Street yield', 'Dirty = Σ CF<sub>k</sub> / (1 + y/f)<sup>w + k − 1</sup>, w = fraction of the current coupon period still to run', `w = ${fx(b.w, 6)}, dirty ${fx(r.dirty, 6)}`],
      ['Accrued interest', `Accrued = (c/f) × accrued fraction on ${dc}`, `${fx(b.c, 4)} × ${fx(b.accFrac, 6)} = ${fx(b.accrued, 6)}`],
      ['Duration and convexity', 'Mac = Σ t<sub>k</sub>PV<sub>k</sub>/P, Mod = Mac/(1 + y/f), Conv = Σ t<sub>k</sub>(t<sub>k</sub> + 1/f)PV<sub>k</sub>/((1 + y/f)²P)', `Mac ${fx(r.mac, 4)}, Mod ${fx(r.mod, 4)}, Conv ${fx(r.conv, 3)}`, 'Ex 1.12'],
      ["Notes' yield and duration", 'P = Σ c<sub>k</sub>e<sup>−(T<sub>k</sub>−t)f̃</sup>, D = −(1/P)∂F/∂x = Σ w<sub>k</sub>(T<sub>k</sub> − t), C = D² + Σ w<sub>k</sub>(T<sub>k</sub> − t − D)²', `f̃ = ${pct(nt.y, 4)}, D = ${fx(nt.D, 4)}`, '(1.4.38), Ex 1.16']]);
  }
};

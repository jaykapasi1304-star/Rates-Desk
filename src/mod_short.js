/* ---------- Short rates (Chapter 1) ---------- */
const SRM = {
  vasicek: { name: 'Vasicek (1.1.1)', f: [['th', 'Long-run mean a/b', '%'], ['b', 'Speed b', '/yr'], ['s', 'Volatility σ', '%'], ['r0', 'Start r₀', '%']] },
  cir: { name: 'Cox–Ingersoll–Ross (1.1.5)', f: [['al', 'Long-run mean α', '%'], ['be', 'Speed β', '/yr'], ['s', 'Volatility σ on √r', ''], ['r0', 'Start r₀', '%']] },
  dothan: { name: 'Dothan (1.4.20)', f: [['mu', 'Drift μ', '%/yr'], ['s', 'Volatility σ', '%'], ['r0', 'Start r₀', '%']] },
  cev: { name: 'Marsh–Rosenfeld CEV (1.1.8)', f: [['be', 'β', ''], ['al', 'α', ''], ['s', 'σ', ''], ['g', 'Elasticity γ', ''], ['r0', 'Start r₀', '%']] }
};
function srMarket(model) { const c = disc(), r0 = c.zero(1 / 365), th = c.zero(10);
  return { vasicek: { th: th * 100, b: 0.25, s: 1.0, r0: r0 * 100 }, cir: { al: th * 100, be: 0.25, s: 0.05, r0: r0 * 100 }, dothan: { mu: 0, s: 20, r0: r0 * 100 },
    cev: { be: +(0.25 * Math.sqrt(th)).toFixed(5), al: -0.25, s: +(0.01 / Math.pow(th, 0.75)).toFixed(4), g: 1.5, r0: r0 * 100 } }[model]; }
const srNotes = { vasicek: { th: 2.5, b: 1, s: 10, r0: 3 }, cir: { al: 2.5, be: 1, s: 1.3, r0: 3 }, dothan: { mu: 0, s: 30, r0: 3 }, cev: { be: 0.05, al: -0.25, s: 0.1, g: 1.5, r0: 3 } };
function srParams(model) { const g = k => V('sr-' + k);
  if (model === 'vasicek') return { a: g('b') * g('th') / 100, b: g('b'), s: g('s') / 100, r0: g('r0') / 100 };
  if (model === 'cir') return { al: g('al') / 100, be: g('be'), s: g('s'), r0: g('r0') / 100 };
  if (model === 'dothan') return { mu: g('mu') / 100, s: g('s') / 100, r0: g('r0') / 100 };
  return { be: g('be'), al: g('al'), s: g('s'), g: g('g'), r0: g('r0') / 100 }; }
function cirPdf(p, t, x) { const e = Math.exp(-p.be * t), c = p.s * p.s * (1 - e) / (4 * p.be), d = 4 * p.be * p.al / (p.s * p.s), lam = p.r0 * e / c, y = x / c; if (y <= 0) return 0;
  const h = lam / 2, k0 = Math.max(0, Math.floor(h - 10 * Math.sqrt(h) - 10)), k1 = Math.floor(h + 10 * Math.sqrt(h) + 10); let s = 0;
  for (let k = k0; k <= k1; k++) { const nu = d + 2 * k; s += Math.exp(-h + (k ? k * Math.log(h) : 0) - E.lgamma(k + 1) + (nu / 2 - 1) * Math.log(y) - y / 2 - nu / 2 * Math.log(2) - E.lgamma(nu / 2)); }
  return s / c; }
M['short-rates'] = {
  title: 'Short rates',
  html() {
    return `<div class="grid"><div>
  <h2 id="sr-h">Short-rate paths</h2><p class="lede" id="sr-l"></p>
  <div class="fig" id="sr-fig"></div><div class="legend" id="sr-leg"></div>
  <h3>Distribution of r<sub>T</sub> at the horizon</h3><div class="fig sm" id="sr-hist"></div><div class="legend" id="sr-hleg"></div>
 </div><aside>
  <div class="kpis" id="sr-k"></div>
  <div class="form" style="margin-top:12px">${fSel('sr-m', 'Model', Object.entries(SRM).map(([k, v]) => [k, v.name]), 'vasicek')}${fSel('sr-sch', 'Simulation scheme', [['exact', 'Exact transition'], ['euler', "Notes' Euler (1.1.4)"]], 'exact')}</div>
  <div class="form" id="sr-p" style="margin-top:10px"></div>
  <div class="row"><button class="b g" type="button" id="sr-mk">Anchor to this market</button><button class="b g" type="button" id="sr-nt">Notes' figure values</button></div>
  <div class="form">${fNum('sr-T', 'Horizon and bond maturity', 5, { u: 'years' })}${fNum('sr-st', 'Steps per year', 52)}${fNum('sr-n', 'Paths', 4000)}${fNum('sr-seed', 'Seed', 7)}</div>
  <h3>Zero-coupon bond P(0,T)</h3><div class="scroll"><table id="sr-bt"></table></div><p class="note" id="sr-bn"></p>
 </aside></div>
 <div class="two">
  <div><h3>Model yield curve against the market</h3><div class="fig sm" id="sr-yc"></div><div class="legend" id="sr-ycl"></div><p class="note" id="sr-ycn"></p></div>
  <div id="cal-box"><h3>Calibrate Vasicek to a rate history</h3>
   <p class="note">Paste one rate per line in percent (a date before the value is ignored). Δt uses this market's ${'<span id="cal-dpy"></span>'} trading days a year.</p>
   <textarea id="cal-d" data-nolive="1" aria-label="Rate history"></textarea>
   <div class="form">${fNum('cal-y', 'Sample length', 20, { u: 'years' })}</div><div class="row"><button class="b" type="button" id="cal-go">Calibrate</button><button class="b g" type="button" id="cal-smp">Load a simulated sample</button></div>
   <div class="scroll"><table id="cal-t"></table></div><div class="fig sm" id="cal-fig"></div><div class="legend" id="cal-leg"></div><p class="note" id="cal-n"></p></div>
 </div>
 <div class="two"><div><h3>One-step Black–Derman–Toy tree (Exercise 1.15)</h3>
   <div class="form">${fNum('bdt-1', 'P(0,1)', 91.74, { u: 'per 100' })}${fNum('bdt-2', 'P(0,2)', 83.40, { u: 'per 100' })}${fNum('bdt-s', 'σ', 22, { u: '%' })}${fNum('bdt-dt', 'Δt', 1, { u: 'years' })}</div>
   <div class="kpis" id="bdt-k" style="margin-top:10px"></div></div>
  <div><h3>What the simulation shows</h3><p class="note" id="sr-w"></p></div></div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="sr-math"></ol></details>`;
  },
  params(model, vals) { $('sr-p').innerHTML = SRM[model].f.map(([k, l, u]) => fNum('sr-' + k, l, +(+vals[k]).toFixed(4), { u })).join(''); },
  init() {
    const go = () => this.run();
    $('sr-m').addEventListener('change', () => { this.params(V('sr-m'), srMarket(V('sr-m'))); go(); });
    $('sr-mk').addEventListener('click', () => { this.params(V('sr-m'), srMarket(V('sr-m'))); go(); });
    $('sr-nt').addEventListener('click', () => { this.params(V('sr-m'), srNotes[V('sr-m')]); go(); });
    bindInputs('p-short-rates', go);
    $('cal-go').addEventListener('click', () => this.calib());
    $('cal-smp').addEventListener('click', () => { const c = disc(), dpy = mkt().calib.daysPerYear, dt = 1 / dpy, R = E.rng(21), p = { a: 0.5 * c.zero(10), b: 0.5, s: 0.01 };
      let r = c.zero(1 / 365); const x = [r]; for (let i = 0; i < Math.max(1, Math.min(60, V('cal-y') || 20)) * dpy; i++) { const e = Math.exp(-p.b * dt); r = r * e + p.a / p.b * (1 - e) + p.s * Math.sqrt((1 - e * e) / (2 * p.b)) * R.n(); x.push(r); }
      $('cal-d').value = x.map(v => (v * 100).toFixed(4)).join('\n'); this.truth = p; this.calib(); });
  },
  onMarket() { this.params(V('sr-m') || 'vasicek', srMarket(V('sr-m') || 'vasicek')); $('cal-dpy').textContent = mkt().calib.daysPerYear; this.truth = null; if ($('cal-d').value) this.calib(); },
  calib() {
    const x = $('cal-d').value.split(/\n+/).map(l => { const a = l.trim().split(/[\s,;\t]+/); return parseFloat(a[a.length - 1]) / 100; }).filter(isFinite);
    const dpy = mkt().calib.daysPerYear, dt = 1 / dpy, r = E.calibVasicek(x, dt);
    if (!r) { $('cal-n').textContent = 'Need at least four observations.'; return; }
    const t = this.truth, row = (l, f, n) => [l, n(r.notes[f]), r.exact ? n(r.exact[f]) : '—', r.corrected ? n(r.corrected[f]) : '—', t ? n(t[f]) : '—'];
    table('cal-t', ['Parameter', "Notes' OLS (1.2.2)–(1.2.3)", 'Exact AR(1) map', 'Bias-corrected', 'True (sample)'], [row('Speed b', 'b', v => fx(v, 4)), row('Drift a', 'a', v => fx(v, 5)), row('Volatility σ', 's', v => pct(v, 3)),
      ['Long-run mean a/b', pct(r.longRun, 3), pct(r.longRun, 3), pct(r.longRun, 3), t ? pct(t.a / t.b, 3) : '—'], ['Half-life ln 2 / b', fx(Math.log(2) / r.notes.b, 2) + 'y', fx(r.halfLife, 2) + 'y', r.corrected ? fx(Math.log(2) / r.corrected.b, 2) + 'y' : '—', t ? fx(Math.log(2) / t.b, 2) + 'y' : '—'],
      ['Std error of b', '', fx(r.seB, 3), '', '']]);
    const R = E.rng(5), p = r.exact || r.notes, path = [x[0]]; for (let i = 1; i < x.length; i++) { const e = Math.exp(-p.b * dt); path.push(path[i - 1] * e + p.a / p.b * (1 - e) + p.s * Math.sqrt((1 - e * e) / (2 * p.b)) * R.n()); }
    plot($('cal-fig'), { series: [{ pts: x.map((v, i) => [i * dt, v]), c: C.ink, w: 1.2 }, { pts: path.map((v, i) => [i * dt, v]), c: C.ca, w: 1.2, op: 0.85 }, { pts: [[0, r.longRun], [(x.length - 1) * dt, r.longRun]], c: C.pr, dash: true }], yf: yPct(2), xf: t => t.toFixed(1) + 'y', label: 'Data and calibrated path' });
    legend('cal-leg', [['Your data', C.ink], ['Simulated with the calibrated parameters (as in Figure 1.8)', C.ca], ['Long-run mean', C.pr, 1]]);
    $('cal-n').textContent = `${r.n} changes over ${fx(r.n * dt, 1)} years, Δt = 1/${dpy}. The notes read b from 1 − bΔt (an Euler approximation); the exact map b = −ln β̂/Δt removes that discretisation error. The larger problem is sample length: least squares overstates mean reversion (β̂ is biased down by about (1 + 3β̂)/n), and with ${fx(r.n * dt, 0)} years of data the standard error of b is still ±${fx(r.seB, 2)}; the bias-corrected column applies the Kendall correction. σ is estimated far more precisely than b. ${r.beta >= 1 ? 'Here β̂ ≥ 1: no mean reversion is detectable. ' : ''}All of these are real-world parameters; pricing needs risk-neutral ones calibrated to option prices.`;
  },
  run() {
    if (!$('cal-d').value) $('cal-smp').click();
    const model = V('sr-m'), p = srParams(model), T = V('sr-T'), nst = Math.max(1, Math.round(T * V('sr-st'))), n = Math.max(100, Math.min(50000, Math.round(V('sr-n')))), scheme = V('sr-sch');
    const sim = E.simulate(model, p, { T, steps: nst, paths: n, seed: V('sr-seed') || 7, scheme, nShow: 12 });
    const ana = model === 'vasicek' ? { m: t => E.vas.mean(p, t), v: t => E.vas.vari(p, t), lr: p.a / p.b } : model === 'cir' ? { m: t => E.cir.mean(p, t), v: t => E.cir.vari(p, t), lr: p.al } : model === 'dothan' ? { m: t => p.r0 * Math.exp(p.mu * t), v: t => p.r0 * p.r0 * Math.exp(2 * p.mu * t) * (Math.exp(p.s * p.s * t) - 1) } : null;
    const series = sim.show.map(path => ({ pts: path.map((r, i) => [sim.t[i], r]), c: C.ink, w: 1, op: 0.28 }));
    if (ana) series.push({ pts: sim.t.map(t => [t, ana.m(t)]), c: C.pr, w: 2.5, main: true });
    if (ana && ana.lr !== undefined) series.push({ pts: [[0, ana.lr], [T, ana.lr]], c: C.pr, w: 1.5, dash: true });
    let mc = 0; for (const v of sim.term) mc += v; mc /= n; let sd = 0; for (const v of sim.term) sd += (v - mc) ** 2; sd = Math.sqrt(sd / (n - 1));
    series.push({ pts: [[T, mc]], c: C.ca, dots: true, r: 5 });
    plot($('sr-fig'), { series, yf: yPct(1), xf: t => t + 'y', xl: 'time (years)', label: 'Simulated short-rate paths' });
    legend('sr-leg', [['12 of ' + n.toLocaleString() + ' simulated paths', C.mut]].concat(ana ? [['Analytic mean E[r_t]', C.pr]] : []).concat(ana && ana.lr !== undefined ? [['Long-run mean', C.pr, 1]] : []).concat([['Monte Carlo mean at T', C.ca]]));
    $('sr-h').textContent = SRM[model].name;
    // histogram
    const lo = Math.min(...sim.term), hi = Math.max(...sim.term), nb = 40, w = (hi - lo) / nb || 1e-4, cnt = new Array(nb).fill(0);
    for (const v of sim.term) cnt[Math.min(nb - 1, Math.floor((v - lo) / w))]++;
    const hist = cnt.map((k, i) => ({ x0: lo + i * w, x1: lo + (i + 1) * w, h: k / (n * w) }));
    let dens = null; const xg = grid(lo, hi, 160);
    if (model === 'vasicek') { const m0 = E.vas.mean(p, T), s0 = Math.sqrt(E.vas.vari(p, T)); dens = xg.map(x => [x, E.npdf((x - m0) / s0) / s0]); }
    else if (model === 'cir') dens = xg.map(x => [x, cirPdf(p, T, x)]);
    else if (model === 'dothan') { const m0 = Math.log(p.r0) + (p.mu - p.s * p.s / 2) * T, s0 = p.s * Math.sqrt(T); dens = xg.map(x => [x, x > 0 ? E.npdf((Math.log(x) - m0) / s0) / (s0 * x) : 0]); }
    plot($('sr-hist'), { series: dens ? [{ pts: dens, c: C.pr, w: 2 }] : [], hist, xf: yPct(1), yf: t => t.toFixed(0), ml: 44, label: 'Terminal distribution' });
    legend('sr-hleg', [['Monte Carlo histogram', C.mut]].concat(dens ? [[model === 'vasicek' ? 'Gaussian law of r_T (§1.1)' : model === 'cir' ? 'Noncentral χ² law of r_T (1.1.6)' : 'Lognormal law of r_T', C.pr]] : []));
    // KPIs
    const k = [];
    if (ana) k.push(kpi('E[r_T] analytic', pct(ana.m(T), 3), 'n'), kpi('Monte Carlo mean', pct(mc, 3), 'm', '± ' + pct(1.96 * sd / Math.sqrt(n), 3)));
    else k.push(kpi('Monte Carlo mean', pct(mc, 3), 'm'));
    k.push(kpi('Std dev of r_T', pct(sd, 3), '', ana ? 'analytic ' + pct(Math.sqrt(ana.v(T)), 3) : ''));
    if (model === 'vasicek') k.push(kpi('P(r_T < 0)', pct(E.vas.pNeg(p, T), 2), '', `simulated ${pct(sim.negShare, 2)}`));
    if (model === 'cir') k.push(kpi('Feller 2αβ ≥ σ²', E.cir.feller(p) ? 'holds' : 'fails', E.cir.feller(p) ? 'n' : 'm', `2αβ = ${fx(2 * p.al * p.be, 5)}, σ² = ${fx(p.s * p.s, 5)}`));
    $('sr-k').innerHTML = k.join('');
    // bonds
    const rows = [], mcRow = ['Monte Carlo, trapezoid on paths', fx(sim.P, 6), '± ' + fx(1.96 * sim.se, 6), (-Math.log(sim.P) / T * 100).toFixed(3) + '%'];
    if (model === 'vasicek' || model === 'cir') { const cf = model === 'vasicek' ? E.vas.P(p, T) : E.cir.P(p, T), pde = E.pdeZCB(model, model === 'vasicek' ? { a: p.a, b: p.b, s: p.s } : p, T, p.r0);
      rows.push([model === 'vasicek' ? 'Closed form (1.4.15)–(1.4.17)' : 'Closed form, affine (Exercise 1.10)', fx(cf, 6), '', (-Math.log(cf) / T * 100).toFixed(3) + '%'], ['PDE (1.4.3), Crank–Nicolson', fx(pde, 6), dbp(pde, cf, 3).replace(' bp', ' bp of price'), (-Math.log(pde) / T * 100).toFixed(3) + '%'], mcRow); }
    else rows.push(mcRow);
    rows.push(['Market curve P(0,T)', fx(disc().df(T), 6), '', pct(disc().zero(T), 3)]);
    table('sr-bt', ['Method', 'P(0,' + T + ')', 'Error / s.e.', 'Yield'], rows);
    $('sr-bn').textContent = model === 'dothan' ? 'The Dothan closed form (1.4.23) is a double integral that the notes show to be numerically unstable (Figure 1.19), so Monte Carlo is used.' : model === 'cev' ? 'No closed form: Monte Carlo with absorption at zero.' : (scheme === 'euler' && model === 'cir' && !E.cir.feller(p) ? "Euler with max(0,·) is biased when the Feller condition fails; switch to the exact scheme to see the bias disappear." : 'Three independent methods should agree to within the Monte Carlo error.');
    // yield curve vs market
    if (model === 'vasicek' || model === 'cir') { const xs = grid(0.25, 30, 120), c = disc(), y = t => model === 'vasicek' ? E.vas.y(p, t) : E.cir.y(p, t), err10 = y(10) - c.zero(10);
      plot($('sr-yc'), { series: [{ pts: xs.map(t => [t, c.zero(t)]), c: C.ca, w: 2 }, { pts: xs.map(t => [t, y(t)]), c: C.pr, w: 2 }], yf: yPct(1), xf: t => t + 'y', label: 'Model vs market zero curve' });
      legend('sr-ycl', [['Market zero curve (continuous)', C.ca], [SRM[model].name + ' yield −log P(0,T)/T', C.pr]]);
      $('sr-ycn').textContent = `At 10 years the model misses the market by ${dbp(y(10), c.zero(10), 1)}. A constant-parameter model has too few degrees of freedom to fit a whole curve (§2.4, Figure 2.16). Hull–White, the time-dependent extension (1.1.10), chooses θ(t) so that P(0,T) equals the market for every T; the Swaptions tab prices with it.`;
      this.err10 = err10; }
    else { $('sr-yc').innerHTML = ''; legend('sr-ycl', []); $('sr-ycn').textContent = 'Closed-form yield curves are shown for Vasicek and CIR.'; }
    // BDT
    const b = E.bdt1(V('bdt-1'), V('bdt-2'), V('bdt-s') / 100, V('bdt-dt'));
    $('bdt-k').innerHTML = kpi('r₀', pct(b.r0, 4)) + kpi('r₁ up', pct(b.ru, 4), 'm') + kpi('r₁ down', pct(b.rd, 4), 'n') + kpi('Drift μ', pct(b.mu, 4), '', 'notes: 9.0037%, 12.2175%, 7.8685%, 8.5229%');
    $('sr-w').textContent = model === 'vasicek' ? `Vasicek rates are Gaussian, so negative rates have probability ${pct(E.vas.pNeg(p, T), 2)} at ${T} years with these parameters. The exact scheme samples the Gaussian transition directly, so its paths have no discretisation error; the notes' Euler step (1.1.4) is accurate only when bΔt is small.` : model === 'cir' ? `CIR rates cannot go negative; with 2αβ ${E.cir.feller(p) ? '≥' : '<'} σ² they ${E.cir.feller(p) ? 'stay strictly positive' : 'can touch zero'}. The exact scheme draws from the noncentral χ² law; the notes' Euler step floors at zero and is biased near it.` : model === 'dothan' ? 'Dothan rates are lognormal and never negative, but their bond prices have no simple closed form.' : 'CEV volatility scales with r^(γ/2): γ = 1 gives CIR, γ = 2 with β = 0 gives Dothan.';
    const pv = model === 'vasicek' ? p : null;
    steps('sr-math', [
      ['Vasicek dynamics and law', 'dr<sub>t</sub> = (a − b r<sub>t</sub>)dt + σ dB<sub>t</sub>;  r<sub>t</sub> ~ N(r₀e<sup>−bt</sup> + (a/b)(1 − e<sup>−bt</sup>), σ²(1 − e<sup>−2bt</sup>)/(2b))', pv ? `a = b × mean = ${fx(pv.a, 6)}; E[r_T] = ${pct(E.vas.mean(pv, T), 4)}` : '', '(1.1.1)–(1.1.3)'],
      ['Exact simulation step', 'r<sub>t+Δ</sub> = r<sub>t</sub>e<sup>−bΔ</sup> + (a/b)(1 − e<sup>−bΔ</sup>) + σ√((1 − e<sup>−2bΔ</sup>)/(2b)) Z', `Δ = ${fx(T / nst, 5)} years`, 'from (1.1.2)'],
      ['Vasicek bond price', 'P(t,T) = e<sup>A(T−t) + r<sub>t</sub>C(T−t)</sup>, C(x) = −(1 − e<sup>−bx</sup>)/b, A(x) = (4ab − 3σ²)/(4b³) + (σ² − 2ab)x/(2b²) + (σ² − ab)e<sup>−bx</sup>/b³ − σ²e<sup>−2bx</sup>/(4b³)', pv ? `P(0,${T}) = ${fx(E.vas.P(pv, T), 6)}` : '', '(1.4.15)–(1.4.17)'],
      ['CIR bond price (affine)', 'P = A(τ)e<sup>−B(τ)r</sup>, γ = √(β² + 2σ²), B = 2(e<sup>γτ</sup> − 1)/((γ + β)(e<sup>γτ</sup> − 1) + 2γ), A = [2γe<sup>(β+γ)τ/2</sup>/((γ + β)(e<sup>γτ</sup> − 1) + 2γ)]<sup>2αβ/σ²</sup>', '', 'Exercise 1.10'],
      ['Bond pricing PDE', 'x F = ∂<sub>t</sub>F + μ(t,x)∂<sub>x</sub>F + ½σ²(t,x)∂<sub>x</sub>²F, F(T,x) = 1, solved backward on a 400 × 400 grid', '', '(1.4.3)–(1.4.4)'],
      ['Monte Carlo price', 'P ≈ mean of exp(−Σ ½(r<sub>k</sub> + r<sub>k+1</sub>)Δ) over paths; 95% band = 1.96 × s.d./√N', `${fx(sim.P, 6)} ± ${fx(1.96 * sim.se, 6)}`, '(1.3.2)'],
      ['OLS calibration', '1 − b̂Δt = [Σr<sub>k</sub>r<sub>k+1</sub> − (1/n)Σr<sub>k</sub>Σr<sub>l+1</sub>]/[Σr<sub>k</sub>² − (1/n)(Σr<sub>k</sub>)²], âΔt = (1/n)Σ(r<sub>k+1</sub> − (1 − b̂Δt)r<sub>k</sub>), σ̂²Δt = (1/(n−1))Σ(r<sub>k+1</sub> − r<sub>k</sub>(1 − b̂Δt) − âΔt)²', '', '(1.2.2)–(1.2.3)']]);
  }
};

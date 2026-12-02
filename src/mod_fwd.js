/* ---------- HJM, two-factor and BGM (§2.3, 2.5, 2.6) ---------- */
M['forward-models'] = {
  title: 'HJM · 2-factor · BGM',
  html() {
    return `<div class="grid"><div>
  <h2>HJM: does the simulated curve still price today's bonds?</h2><p class="lede" id="hj-l"></p>
  <div class="fig" id="hj-fig"></div><div class="legend" id="hj-leg"></div>
 </div><aside>
  <div class="kpis" id="hj-k"></div>
  <div class="form" style="margin-top:12px">${fNum('hj-s', 'Volatility σ', 1.5, { u: '%' })}${fNum('hj-b', 'Decay b in σe^(−b(T−t))', 0.05)}${fNum('hj-h', 'Horizon', 10, { u: 'years' })}${fNum('hj-n', 'Paths', 1200)}${fNum('hj-seed', 'Seed', 11)}</div>
  <div class="row"><button class="b" type="button" id="hj-go">Run simulation</button></div>
  <div class="scroll"><table id="hj-t"></table></div>
 </aside></div>
 <div class="two">
  <div><h3>Two-factor Vasicek: forward curve and decorrelation</h3>
   <div class="form">${fNum('g2-a', 'a', 0.6)}${fNum('g2-s', 'σ', 1.0, { u: '%' })}${fNum('g2-b', 'b', 0.05)}${fNum('g2-e', 'η', 0.8, { u: '%' })}${fNum('g2-r', 'ρ', -0.7)}${fNum('g2-phi', 'Deterministic shift φ', 4, { u: '%' })}${fNum('g2-x', 'X₀', 0, { u: '%' })}${fNum('g2-y', 'Y₀', 0, { u: '%' })}</div>
   <div class="fig sm" id="g2-fig"></div><div class="legend" id="g2-leg"></div><div class="scroll"><table id="g2-t"></table></div><p class="note" id="g2-n"></p></div>
  <div><h3>BGM / LIBOR market model: swaption by simulation</h3>
   <div class="form">${fNum('lm-T', 'Option expiry T₀', 2, { u: 'years' })}${fNum('lm-n', 'Swap length', 5, { u: 'years' })}${fSel('lm-d', 'Accrual δ', [['1', 'Annual'], ['0.5', 'Semi-annual']], '1')}${fNum('lm-v', 'Forward-rate vol', 20, { u: '%' })}${fNum('lm-be', 'Decorrelation β', 0.1)}${fNum('lm-k', 'Strike', '', { u: '%', ph: 'ATM' })}${fNum('lm-p', 'Paths', 8000)}</div>
   <div class="row"><button class="b" type="button" id="lm-go">Run simulation</button></div>
   <div class="kpis" id="lm-kpi"></div><div class="scroll"><table id="lm-t"></table></div><p class="note" id="lm-nt"></p></div>
 </div>
 <details class="math"><summary>Show the math</summary><ol class="steps" id="fm-m"></ol></details>`;
  },
  init() { $('hj-go').addEventListener('click', () => this.hjm()); $('lm-go').addEventListener('click', () => this.lmm());
    bindInputs('p-forward-models', () => this.g2()); },
  onMarket() { const c = disc(); setV('g2-phi', +(c.zero(10) * 100).toFixed(3)); setV('g2-x', +((c.zero(1 / 365) - c.zero(10)) * 100).toFixed(3)); setV('lm-v', mkt().vol.black * 100); },
  run() { this.hjm(); this.g2(); this.lmm(); },
  hjm() {
    const c = disc(), s = V('hj-s') / 100, b = V('hj-b'), H = Math.max(1, Math.min(30, Math.round(V('hj-h')))), pairs = Math.max(50, Math.min(5000, Math.round(V('hj-n') / 2)));
    const r = E.hjm(c, { s, b, horizon: H, pairs, seed: V('hj-seed') || 11 });
    const cols = [C.ink, C.mut, C.pr, C.ca], series = r.snaps.map((f, k) => ({ pts: f.map((v, j) => [j * (1 / 12), v]).filter(p => p[0] <= 15), c: cols[k], w: k === 0 ? 2.5 : 1.6, main: k === 0 }));
    plot($('hj-fig'), { series, yf: yPct(1), xf: t => t + 'y', xl: 'time to maturity x = T − t (Musiela)', label: 'Simulated forward curves' });
    legend('hj-leg', r.snapTimes.map((t, k) => [`f(t, t + x) at t = ${t.toFixed(1)}y${k === 0 ? ' (today, from the market)' : ''}`, cols[k]]));
    const last = r.test[r.test.length - 1];
    $('hj-l').textContent = `With the HJM drift (2.3.5) the simulated discount factors reprice the market curve: at ${last.T.toFixed(0)} years the Monte Carlo price is ${fx(last.mc, 5)} against ${fx(last.mkt, 5)}. Drop the drift and the same random paths overprice the bond by ${fx((last.nodrift - last.mkt) / last.mkt * 100, 2)}%.`;
    $('hj-k').innerHTML = kpi(`Pricing error at ${last.T.toFixed(0)}y, with drift`, bps(last.mc - last.mkt, 1), 'n', `of price; ± ${bps(1.96 * last.se, 1)} (95%)`) + kpi('Without the drift', bps(last.nodrift - last.mkt, 1), 'm', 'of price') + kpi('Paths', r.paths.toLocaleString(), '', 'antithetic pairs');
    table('hj-t', ['T', 'Market P(0,T)', 'MC, HJM drift', '95% band', 'MC, no drift'], r.test.map(x => [x.T.toFixed(0) + 'y', fx(x.mkt, 5), fx(x.mc, 5), '± ' + fx(1.96 * x.se, 5), fx(x.nodrift, 5)]));
    this.m1 = [['HJM forward dynamics', 'd<sub>t</sub>f(t,T) = α(t,T)dt + σ(t,T)dB<sub>t</sub>, here σ(t,T) = σe<sup>−b(T−t)</sup>', `σ = ${pct(s, 2)}, b = ${b}`, '(2.3.2)'],
      ['No-arbitrage drift', 'α(t,T) = σ(t,T)∫<sub>t</sub><sup>T</sup>σ(t,s)ds = σ²e<sup>−b(T−t)</sup>(1 − e<sup>−b(T−t)</sup>)/b', '', '(2.3.5), (2.3.7)'],
      ['Martingale test', 'E[exp(−∫<sub>0</sub><sup>T</sup>r<sub>s</sub>ds)] should equal P(0,T) = exp(−∫<sub>0</sub><sup>T</sup>f(0,s)ds)', `${fx(last.mc, 5)} vs ${fx(last.mkt, 5)} at ${last.T}y`, 'Prop 2.14']];
    this.steps();
  },
  g2() {
    const p = { a: V('g2-a'), s: V('g2-s') / 100, b: V('g2-b'), eta: V('g2-e') / 100, rho: V('g2-r') }, phi = V('g2-phi') / 100, X = V('g2-x') / 100, Y = V('g2-y') / 100;
    if (!(p.a > 0 && p.b > 0 && Math.abs(p.rho) <= 1)) { $('g2-n').textContent = 'Need a, b > 0 and |ρ| ≤ 1.'; return; }
    const xs = grid(0.05, 30, 120), f = (q, t) => phi + E.g2.f(q, t, X, Y), c = disc();
    plot($('g2-fig'), { series: [{ pts: xs.map(t => [t, f(p, t)]), c: C.pr, w: 2.2 }, { pts: xs.map(t => [t, f({ ...p, rho: 0 }, t)]), c: C.pr, w: 1.4, dash: true }, { pts: xs.map(t => [t, c.fwd(t)]), c: C.ca, w: 1.6 }], yf: yPct(1), xf: t => t + 'y', label: 'Two-factor forward curve' });
    legend('g2-leg', [[`f(0,T) with ρ = ${p.rho} (2.5.8)`, C.pr], ['Same with ρ = 0', C.pr, 1], ['Market instantaneous forward', C.ca]]);
    const pairs = [[1, 2], [2, 10], [1, 30], [10, 30]];
    table('g2-t', ['Bond pair (maturities)', 'Corr of log prices, 2-factor', 'One-factor Vasicek'], pairs.map(([a, b]) => [`${a}y and ${b}y, seen at t = 0.5y`, fx(E.g2.corr(p, 0.5, 0.5 + a, 0.5 + b), 4), '1.0000']));
    $('g2-n').textContent = 'In any one-factor affine model log P(t,T₁) and log P(t,T₂) are linear in r_t, so their correlation is ±1 (§2.5). Two factors with ρ < 0 let the short and long ends move differently, which is what real curves do.';
    this.m2 = [['Two-factor bond price', 'P(t,T) = F₁(t,X<sub>t</sub>)F₂(t,Y<sub>t</sub>)e<sup>ρU(t,T)</sup>, U = (ση/ab)(T − t + (e<sup>−a(T−t)</sup> − 1)/a + (e<sup>−b(T−t)</sup> − 1)/b − (e<sup>−(a+b)(T−t)</sup> − 1)/(a + b))', `P(0,10) = ${fx(Math.exp(-phi * 10) * E.g2.P(p, 10, X, Y), 5)} with the shift φ`, '(2.5.7)'],
      ['Two-factor forward', 'f(t,T) = f₁ + f₂ − ρ(ση/ab)(1 − e<sup>−a(T−t)</sup>)(1 − e<sup>−b(T−t)</sup>)', '', '(2.5.8)']];
    this.steps();
  },
  lmm() {
    const c = disc(), d = +V('lm-d'), n = Math.max(1, Math.round(V('lm-n') / d)), paths = Math.max(500, Math.min(60000, Math.round(V('lm-p'))));
    const r = E.lmm(c, { T0: V('lm-T'), n, d, vol: V('lm-v') / 100, beta: V('lm-be'), K: V('lm-k') / 100, paths, seed: 5 });
    $('lm-kpi').innerHTML = kpi('Forward swap rate', pct(r.S0, 4)) + kpi('Monte Carlo price', bps(r.mc, 2), 'm', `± ${bps(1.96 * r.se, 2)} of notional (95%)`) + kpi('Black with Rebonato vol', bps(r.blackPx, 2), 'n', `swaption vol ${pct(r.volS, 2)}`) + kpi('Strike', pct(r.K, 4));
    table('lm-t', ['Forward', 'Period', 'L(0,T_k,T_k+1)'], r.L0.map((L, i) => [`L${i}`, `${fx(V('lm-T') + i * d, 2)}y → ${fx(V('lm-T') + (i + 1) * d, 2)}y`, pct(L, 4)]));
    $('lm-nt').textContent = `Each forward is a driftless lognormal under its own forward measure (2.6.1), so every caplet is a Black price (4.3.4). A swaption depends on how the forwards move together: the swap rate is not lognormal under the swap measure, so Black's formula (4.18) with the Rebonato vol is an approximation. Simulation under one common measure (terminal, with the matching drifts) gives the model price; the two should agree within the Monte Carlo band.`;
    this.m3 = [['BGM dynamics', 'dL(t,T<sub>k</sub>,T<sub>k+1</sub>)/L = γ<sub>k</sub>dŴ<sup>k+1</sup><sub>t</sub> under the forward measure P̂<sub>k+1</sub>', '', '(2.6.1), (4.3.3)'],
      ['Terminal-measure drift', 'dL<sub>k</sub>/L<sub>k</sub> = −σ<sub>k</sub>Σ<sub>j>k</sub> δL<sub>j</sub>σ<sub>j</sub>ρ<sub>kj</sub>/(1 + δL<sub>j</sub>) dt + σ<sub>k</sub>dW<sub>k</sub>, ρ<sub>kj</sub> = e<sup>−β|T<sub>k</sub>−T<sub>j</sub>|</sup>', ''],
      ['Rebonato swaption vol', 'σ<sub>S</sub>² ≈ Σ w<sub>i</sub>w<sub>j</sub>L<sub>i</sub>L<sub>j</sub>ρ<sub>ij</sub>σ<sub>i</sub>σ<sub>j</sub>/S², w<sub>i</sub> = δP(0,T<sub>i+1</sub>)/annuity', pct(r.volS, 3)]];
    this.steps();
  },
  steps() { steps('fm-m', [...(this.m1 || []), ...(this.m2 || []), ...(this.m3 || [])]); }
};

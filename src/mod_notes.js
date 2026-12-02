/* ---------- Notes vs market: improvements and errata ---------- */
M['notes-vs-market'] = {
  title: 'Notes vs market',
  html() {
    return `<div class="head2"><div><h2>Where the notes' maths meets a trading desk</h2>
 <p class="lede">The notes derive every formula in continuous time with one curve, year fractions T − t and lognormal volatility. That is the right way to learn the theory. Desks price the same contracts with the adjustments below; each one is built into this tool as a switch, and the figure in each card is computed live from the market you have selected.</p></div>
 <div class="kpis" id="nv-k"></div></div>
 <div class="imp" id="nv-c"></div>
 <h2 style="margin-top:34px">Worked solutions, recomputed</h2>
 <p class="lede" id="nv-el"></p>
 <div class="scroll"><table class="stack" id="nv-t"></table></div>`;
  },
  init() { },
  run() {
    const m = mkt(), c = disc(), val = S.val, card = (t, n, mk, tool, live) => `<article><h3>${t}</h3><p><span class="pn">Notes.</span> ${n}</p><p><span class="pm">Market.</span> ${mk}</p><p><b>In the tool.</b> ${tool}</p>${live ? `<p class="live">${live}</p>` : ''}</article>`;
    const out = [];
    // 1 day counts
    const sw = E.swap(c, m, val, { months: 60, payer: true, notional: 1, index: 'ois' }), a = E.adjust(E.addMonths(val, 12), 'MF'), b = E.adjust(E.addMonths(a, 12), 'MF');
    const Lm = (c.df(tau(a)) / c.df(tau(b)) - 1) / E.yf(m.rfr.dc, a, b), Ln = (c.df(tau(a)) / c.df(tau(b)) - 1) / ((b - a) / 365);
    out.push(card('Day counts, schedules and lags move the answer by basis points', 'Accruals are T<sub>k+1</sub> − T<sub>k</sub> in years and rates compound continuously, e.g. (2.1.2), (2.1.12), (2.2.7).', `Each leg carries a day count (${m.rfr.name} ${m.rfr.dc}; ${m.bond.name} ${m.bond.dc}), business-day rolls, a ${m.ois.spotLag}-day spot lag and a ${m.ois.payLag}-day payment lag for ${m.rfr.name} swaps.`, 'Every pricer builds dated schedules from the selected market; the Conventions tab edits them.',
      `${m.name}: the 1y×1y forward is ${pct(Lm, 3)} on ${m.rfr.dc} against ${pct(Ln, 3)} with α in years (${dbp(Lm, Ln, 1)}); the 5y OIS par rate is ${pct(sw.par, 4)} with market legs against ${pct(sw.telescoped, 4)} from (2.2.7).`));
    // 2 multi-curve
    const eu = S.mkts.EU || E.markets.EU, ceu = disc('EU'), pj = ceu.shifted(eu.term.basisBp), s1 = E.swap(ceu, eu, val, { months: 60, index: 'term', proj: pj, payer: true, notional: 1 }), s0 = E.swap(ceu, eu, val, { months: 60, index: 'term', proj: ceu, payer: true, notional: 1 });
    out.push(card('One curve no longer discounts and projects at once', 'A single family P(t,T) both discounts and defines LIBOR forwards (Prop 2.11, Cor 2.12).', 'Since the 2008 crisis, cash flows are discounted on the overnight (OIS) curve and term rates such as EURIBOR 6M are projected on their own curve; the spread between them is a traded basis.', 'For the Eurozone, EURIBOR is projected on €STR plus a basis you set in Conventions, while discounting stays on €STR.',
      `Eurozone 5y EURIBOR 6M swap: ${pct(s1.par, 4)} with a ${eu.term.basisBp} bp basis, ${pct(s0.par, 4)} on one curve (${dbp(s1.par, s0.par, 1)}).`));
    // 3 normal vs lognormal
    const sp = E.swaption(c, m, val, { expiryMonths: 24, tenorMonths: 120, K: NaN, payer: true, model: 'normal', vol: m.vol.sw, notional: 1, index: 'ois' }), bv = E.convertVol('normal', m.vol.sw, 'black', sp.S, sp.S, sp.T);
    const k1 = sp.S + 0.01, pN = E.bach(sp.S, k1, m.vol.sw, sp.T, 1), pB = E.black(sp.S, k1, bv, sp.T, 1);
    out.push(card('Rates options are quoted in normal (bp) volatility', 'LIBOR rates and swap rates are lognormal (BGM (2.6.1), Prop 4.5, 4.18), which fails when forwards are zero or negative, as in the euro area from 2014.', 'Swaptions and caps are quoted and risk-managed in Bachelier normal vol; shifted lognormal and SABR handle the smile.', 'Bachelier, Black and shifted Black on every option, plus a converter; implied vol from any premium.',
      `${m.name} 2y×10y at the money: ${fx(m.vol.sw * 1e4, 0)} bp normal equals ${pct(bv, 2)} Black. 100 bp out of the money the lognormal model prices ${fx((pB / pN - 1) * 100, 0)}% ${pB > pN ? 'more' : 'less'} than Bachelier at the same ATM level.`));
    // 4 RFR caplets
    const cpP = { start: E.addBD(val, m.ois.spotLag), months: 24, freqMonths: 3, dc: m.rfr.dc, K: NaN, notional: 1, isCap: true, model: 'normal', vol: m.vol.cap, includeFirst: true, payLag: m.ois.payLag };
    const atm = (() => { const pr = E.capFloor(c, m, val, { ...cpP, K: 0.05, rateType: 'backward-decay' }); return pr.rows.reduce((s, r) => s + r.acc * r.DF * r.F, 0) / pr.annuity; })();
    const pdk = E.capFloor(c, m, val, { ...cpP, K: atm, rateType: 'backward-decay' }).total, pnt = E.capFloor(c, m, val, { ...cpP, K: atm, rateType: 'backward-notes' }).total, pfw = E.capFloor(c, m, val, { ...cpP, K: atm, rateType: 'forward' }).total;
    out.push(card('LIBOR has gone; overnight-rate caplets are set in arrears', 'Prop 4.10 prices a SOFR caplet as Black with variance up to the period end T<sub>i+1</sub>, and shows the in-arrears caplet is worth more than the LIBOR one.', `USD SOFR, GBP SONIA and EUR €STR are compounded in arrears; the uncertainty shrinks as fixings arrive, so the variance is T<sub>s</sub> + (T<sub>e</sub> − T<sub>s</sub>)/3 (Lyashenko–Mercurio). EURIBOR survives as a forward-looking rate. India's swaps reference MIBOR; FBIL has published the secured SORR since July 2025, and legacy MIFOR trades moved to Modified MIFOR in May 2023.`, 'Three rate types on the Caps tab.',
      `${m.name} 2-year quarterly ATM cap, ${fx(m.vol.cap * 1e4, 0)} bp normal: forward-looking ${fx(pfw * 1e4, 2)} bp, Prop 4.10 ${fx(pnt * 1e4, 2)} bp, market decay ${fx(pdk * 1e4, 2)} bp of notional (Prop 4.10 overstates by ${fx((pnt / pdk - 1) * 100, 1)}%).`));
    // 5 fit the curve
    const vp = { a: 0.25 * c.zero(10), b: 0.25, s: 0.01, r0: c.zero(1 / 365) }, e10 = E.vas.y(vp, 10) - c.zero(10), e2 = E.vas.y(vp, 2) - c.zero(2);
    out.push(card('A short-rate model must reprice today\'s curve before it prices options', 'Vasicek and CIR use constant parameters; Figure 2.16 shows the resulting forward curves cannot match the market, and §2.4 points to deterministic shifts.', 'Desks use Hull–White (θ(t) fitted to the curve, extending (1.1.10)) or two-factor G2++, then calibrate volatility to caps and swaptions.', 'Hull–White is fitted to the active curve on the Swaptions tab, with σ calibrated to the option you price; the Short rates tab shows the constant-parameter misfit.',
      `Vasicek anchored to this market (mean = 10y zero, b = 0.25, σ = 1%) misses the 2y zero by ${dbp(E.vas.y(vp, 2), c.zero(2), 0)} and the 10y by ${dbp(E.vas.y(vp, 10), c.zero(10), 0)}; Hull–White misses by 0 bp by construction.`));
    // 6 calibration
    const bN = (b, dt) => (1 - Math.exp(-b * dt)) / dt;
    out.push(card('History gives real-world parameters, and the Euler map biases them', 'Vasicek is fitted by OLS on the CBOE 10-year yield (§1.2), reading b from 1 − bΔt.', 'A 10-year yield is not the short rate; historical fits are P-measure, while prices need Q-parameters from caps and swaptions. The exact AR(1) map is b = −ln β/Δt, and Δt follows the market\'s trading days.', `Both estimators side by side; Δt = 1/${m.calib.daysPerYear} for ${m.name}.`,
      `With monthly data the Euler map understates b = 0.5 by ${fx((1 - bN(0.5, 1 / 12) / 0.5) * 100, 1)}% and b = 2 by ${fx((1 - bN(2, 1 / 12) / 2) * 100, 1)}%; with daily data the bias is below ${fx((1 - bN(2, 1 / m.calib.daysPerYear) / 2) * 100, 2)}%.`));
    // 7 CIR scheme
    const cp = { al: 0.025, be: 0.5, s: 0.3, r0: 0.02 }, ex = E.simulate('cir', cp, { T: 5, steps: 60, paths: 6000, seed: 3, scheme: 'exact' }), eu2 = E.simulate('cir', cp, { T: 5, steps: 60, paths: 6000, seed: 3, scheme: 'euler' }), cf = E.cir.P(cp, 5);
    out.push(card('Simulate CIR exactly when the Feller condition fails', 'Listing 1.5 uses Euler with max(0, ·).', 'Andersen-type or exact noncentral χ² sampling; with 2αβ < σ² the Euler floor biases prices.', 'Exact and Euler schemes on the Short rates tab, checked against the closed form and a PDE solver.',
      `α = 2.5%, β = 0.5, σ = 0.3 (2αβ = 0.025 < σ² = 0.09), 5-year bond, monthly steps: closed form ${fx(cf, 5)}, exact ${fx(ex.P, 5)} ± ${fx(1.96 * ex.se, 5)}, Euler ${fx(eu2.P, 5)} ± ${fx(1.96 * eu2.se, 5)}.`));
    // 8 credit
    const cds = E.credit.cdsBootstrap(c, [{ T: 1, bp: 60 }, { T: 3, bp: 95 }, { T: 5, bp: 125 }], 0.4), pdq = 1 - cds.S(5), lh = -Math.log(1 - 0.0464) / 10, pdp = 1 - Math.exp(-lh * 5);
    out.push(card('Default probabilities for pricing come from CDS, not default tables', 'Hazard rates are read from bond prices with zero or treasury recovery (5.3.1), Prop 5.5, and Table 5.2 lists historical default rates without a horizon.', 'The ISDA standard model: quarterly ACT/360 premiums, 40% recovery of par paid at default, piecewise hazards bootstrapped from the CDS curve. Risk-neutral PDs sit well above historical ones.', 'CDS bootstrap on the Credit tab, compared with any Table 5.2 row at a horizon you choose.',
      `Sample BBB-like curve (60/95/125 bp): 5y risk-neutral PD ${pct(pdq, 2)} against ${pct(pdp, 2)} from Moody's Baa corporate history read as a 10-year rate (${fx(pdq / pdp, 1)}×).`));
    // 9 bonds
    const bd = E.bond({ settle: E.addBD(val, m.bond.settleLag), maturity: E.addMonths(val, 120), cpn: 0.045, months: m.bond.months, dc: m.bond.dc }), y = E.zeroToComp(c.zero(10), 10, 12 / m.bond.months), rk = bd.risk(y), nt = E.bondNotes(bd.cfs, E.addBD(val, m.bond.settleLag), rk.dirty);
    out.push(card('Bond yields are quoted on the coupon frequency, clean of accrued', 'The yield f̃ in (1.4.38) is continuous and duration is a PV-weighted time (Exercise 1.16).', `${m.bond.name}s: ${m.bond.months === 12 ? 'annual' : 'semi-annual'} coupons, accrued on ${m.bond.dc}, settlement T+${m.bond.settleLag}; India's G-secs use 30/360 and T-bills an ACT/365 yield; gilts trade ex-dividend for the last 7 business days.`, 'Street yield, clean/dirty/accrued, modified duration and DV01 beside the notes\' continuous yield and duration.',
      `A 4.5% 10-year ${m.bond.name} at ${pct(y, 3)}: continuous yield ${pct(nt.y, 3)} (${dbp(nt.y, y, 1)}), Macaulay ${fx(rk.mac, 3)} vs modified ${fx(rk.mod, 3)} years.`));
    // 10 HJM
    const hj = E.hjm(c, { s: 0.015, b: 0.05, horizon: 10, pairs: 200 }), l10 = hj.test[hj.test.length - 1];
    out.push(card('Monte Carlo needs error bars and the right drift', 'Figures show single simulated paths and curves (Figures 1.12, 2.10).', 'Every simulated price is reported with a confidence band, variance reduction is standard, and model drifts are checked by repricing the curve.', 'Standard errors everywhere; antithetic variates in HJM and BGM; a martingale test that reprices the curve.',
      `HJM at 10 years: ${fx(l10.mc, 4)} ± ${fx(1.96 * l10.se, 4)} with the drift (2.3.5), ${fx(l10.nodrift, 4)} without, against the market ${fx(l10.mkt, 4)}.`));
    out.push(card('Volatility is a surface, not a number', 'One deterministic volatility per caplet or swaption (Prop 4.5, 4.18).', 'Vols vary by expiry, tenor and strike; SABR or a normal-vol cube interpolates the market and drives hedges.', 'Flat vols per instrument, an implied-vol solver and the model comparison by strike on the Swaptions tab. A SABR layer is the natural next addition.', ''));
    out.push(card('Calendars decide the dates', 'Dates are continuous times.', 'SOFR follows the SIFMA US calendar, €STR TARGET2, SONIA London and MIBOR Mumbai holidays.', 'Weekends and the business-day rules are applied; holiday calendars are not, so a date next to a holiday can be one day off.', ''));
    $('nv-c').innerHTML = out.join('');
    const chk = E.notesChecks(); $('nv-k').innerHTML = kpi('Market adjustments', String(out.length), 'm', 'each switchable in the tool') + kpi('Worked solutions re-run', String(chk.length), 'n') + kpi('Need a correction', String(chk.filter(x => !x.ok).length), 'm', 'see the table below');
    const ch = E.notesChecks();
    $('nv-el').textContent = `Every worked number checked here was re-run with the same inputs. ${ch.filter(x => !x.ok).length} of the ${ch.length} need a correction in your copy; the others check out, with one convention note.`;
    table('nv-t', ['Item', 'Problem', 'Notes give', 'Recomputed', 'Verdict'], ch.map(x => [esc(x.id), `<span class="w">${esc(x.what)}</span>`, esc(x.notes), esc(x.tool), `${x.ok ? '<span class="tag ok">checks out</span>' : '<span class="tag no">correct this</span>'}<br><span class="note">${esc(x.note)}</span>`]));
    $('nv-t').querySelectorAll('td').forEach(td => td.classList.add('w'));
  }
};

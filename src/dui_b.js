/* ---------- Rates Desk UI: Pricer and Book ---------- */
const PFIELDS = {
  swap: [['index', 'Index'], ['start', 'Start (spot, or forward tenor e.g. 1Y)'], ['tenor', 'Tenor'], ['K', 'Fixed rate (blank = par)', '%'], ['payFixed', 'Direction'], ['spreadBp', 'Float spread', 'bp']],
  fra: [['index', 'Index'], ['start', 'Start (months from spot, e.g. 3M)'], ['end', 'End (months from spot, e.g. 9M)'], ['K', 'FRA rate (blank = par)', '%'], ['payFixed', 'Side'], ['settle', 'Settlement'], ['interp', 'If the period is not the index tenor']],
  swaption: [['index', 'Index'], ['expiry', 'Expiry'], ['tenor', 'Swap tenor'], ['K', 'Strike (blank = ATM)', '%'], ['payer', 'Type'], ['long', 'Position'], ['settle', 'Settlement'], ['volBp', 'Vol override (blank = cube)', 'bp']],
  bermudan: [['index', 'Index'], ['firstEx', 'First exercise (from spot)'], ['tenor', 'Final maturity (from spot)'], ['K', 'Strike', '%'], ['payer', 'Type'], ['long', 'Position'], ['a', 'Mean reversion', '%']],
  cap: [['index', 'Index'], ['start', 'Start'], ['tenor', 'Tenor'], ['freqMonths', 'Period (months)'], ['K', 'Strike', '%'], ['isCap', 'Cap or floor'], ['long', 'Position'], ['volBp', 'Flat normal vol', 'bp']],
  cms: [['cmsTenor', 'CMS rate tenor'], ['start', 'Start'], ['tenor', 'Leg tenor'], ['freqMonths', 'Period (months)'], ['leg', 'Leg type'], ['K', 'Strike or fixed rate', '%'], ['long', 'Position'], ['a', 'TSR mean reversion', '%']],
  fut: [['contract', 'Contract (e.g. M7, Dec27)'], ['qty', 'Contracts (negative = short)'], ['px', 'Trade price']],
  bond: [['curve', 'Curve'], ['cpn', 'Coupon', '%'], ['maturity', 'Maturity (YYYY-MM-DD)'], ['face', 'Face amount'], ['zBp', 'Spread to curve', 'bp']],
  callable: [['tenor', 'Final maturity (from spot)'], ['firstEx', 'First call date (from spot)'], ['freqMonths', 'Coupon and call period (months)'], ['cpn', 'Coupon', '%'], ['callPx', 'Call price (per 100)'], ['oasBp', 'Issuer spread over OIS', 'bp'], ['long', 'Position'], ['a', 'Mean reversion', '%']],
  cmsso: [['cmsTenor', 'Long CMS rate'], ['cmsTenor2', 'Short CMS rate'], ['start', 'Start'], ['tenor', 'Tenor'], ['freqMonths', 'Period (months)'], ['K', 'Strike on the spread', '%'], ['isCap', 'Cap or floor'], ['long', 'Position'], ['corr', 'Correlation for the desk mark']]
};
const FRADEF = { start: '3M', end: '6M', settle: 'fra', index: 'E3M' };
const PDEF = { settle: 'physical', end: '6M', interp: 'on', index: 'OIS', start: 'spot', tenor: '5Y', K: '', payFixed: 'true', spreadBp: 0, expiry: '1Y', payer: 'true', long: 'true', volBp: '', firstEx: '2Y', a: 3, freqMonths: 3, isCap: 'true', cmsTenor: '10Y', leg: 'swap', contract: 'M7', qty: 10, px: 95.5, curve: '', cpn: 4.5, maturity: '2036-11-15', face: 10e6, zBp: 0, cmsTenor2: '2Y', callPx: 100, oasBp: 50, corr: 0.8 };
M.pricer = {
  title: 'Pricer',
  P: { type: 'pr-type', ccy: 'pr-ccy', n: 'pr-n', cp: 'pr-cp', f1: 'pr-f1', f2: 'pr-f2', cvw: 'pr-cvw', pf: 'pf-', pc: 'pc-' },
  html: () => `<div class="head2"><div><h2>Pricer</h2><p class="lede">Price any Desk product on today's curves and vol cube, see its risk and cash flows, then add it to the book. Dates are fixed at the trade date, so the trade ages correctly as the valuation date moves.</p></div><div class="kpis" id="pr-kpi"></div></div>
  <div class="grid"><div><div id="pr-det"></div></div>
  <div><div class="form" id="pr-f0">${fSel('pr-type', 'Product', Object.entries(R.TYPES), 'swap')}${fSel('pr-ccy', 'Currency', [['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']], 'USD')}${fNum('pr-n', 'Notional', 10000000)}${fSel('pr-cp', 'Counterparty', [], '')}</div>
  <div class="form" id="pr-f1" style="margin-top:10px"></div>
  <details class="cv" id="pr-cvw"><summary>Conventions (2021 ISDA Definitions)</summary><p class="note" id="pr-cvn"></p><div class="form" id="pr-f2"></div></details>
  <div class="row"><button type="button" class="b" id="pr-add">Add to book</button><span class="note" id="pr-msg"></span></div></div></div>`,
  init() {
    $('pr-type').addEventListener('change', () => { this.fields(); runMod('pricer'); });
    $('pr-ccy').addEventListener('change', () => { this.fields(); runMod('pricer'); });
    bindInputs('p-pricer', () => runMod('pricer'));
    $('pr-add').addEventListener('click', () => { try { const t = this.trade(true); R.ensureBooked(t, D.val); bookTrades([t], { quiet: true }, () => { $('pr-msg').textContent = `Added ${t.id} to the book.`; }); } catch (e) { $('pr-msg').innerHTML = `<span class="err">${esc(e.message)}</span>`; } });
    this.fields();
  },
  fields() { const ty = V(this.P.type), c = V(this.P.ccy), mk = D.markets[c], terms = Object.keys(mk.terms || {}).filter(k => mk.curves.some(cv => cv.id === mk.terms[k].curve));
    const sel = (k, l) => { if (k === 'index') return ty === 'fra' ? fSel(this.P.pf + 'index', l, terms.map(x => [x, mk.terms[x].name]), terms.includes('E3M') ? 'E3M' : terms[0]) : fSel(this.P.pf + 'index', l, [['OIS', `${mk.ois.index} (OIS)`], ...terms.map(x => [x, mk.terms[x].name])], 'OIS');
      if (k === 'payFixed') return ty === 'fra' ? fSel(this.P.pf + 'payFixed', l, [['true', 'Buy (pay fixed, gain if rates rise)'], ['false', 'Sell (receive fixed)']], 'true') : fSel(this.P.pf + 'payFixed', l, [['true', 'Pay fixed'], ['false', 'Receive fixed']], 'true');
      if (k === 'settle' && ty === 'fra') return fSel(this.P.pf + 'settle', l, [['fra', 'FRA Discounting (§4.7.2)'], ['yield', 'FRA Yield Discounting (§4.7.5, AUD/NZD style)']], 'fra');
      if (k === 'interp') return fSel(this.P.pf + 'interp', l, [['on', 'Linear Interpolation (§6.10)'], ['off', 'Index rate over the FRA dates']], 'on');
      if (k === 'payer') return fSel(this.P.pf + 'payer', l, [['true', 'Payer'], ['false', 'Receiver']], 'true');
      if (k === 'long') return fSel(this.P.pf + 'long', l, [['true', 'Long (bought)'], ['false', 'Short (sold)']], 'true');
      if (k === 'isCap') return fSel(this.P.pf + 'isCap', l, [['true', 'Cap'], ['false', 'Floor']], 'true');
      if (k === 'leg') return fSel(this.P.pf + 'leg', l, [['swap', 'Receive CMS, pay fixed'], ['cap', 'CMS cap'], ['floor', 'CMS floor']], 'swap');
      if (k === 'curve') return fSel(this.P.pf + 'curve', l, mk.curves.filter(x => x.role === 'govt').map(x => [x.id, x.label]), '');
      if (k === 'settle') return fSel(this.P.pf + 'settle', l, R.SETTLE, 'physical');
      return null; };
    this.convFields(ty, mk);
    const TXT = ['start', 'end', 'tenor', 'expiry', 'firstEx', 'cmsTenor', 'cmsTenor2', 'contract', 'maturity'], dv = k => ty === 'fra' && FRADEF[k] !== undefined ? FRADEF[k] : PDEF[k];
    if (ty === 'fra' && !terms.length) { $(this.P.f1).innerHTML = `<p class="err">FRAs settle on a term rate such as EURIBOR; ${c} has no term-rate index here. Choose EUR.</p>`; this.convFields(ty, mk); return; }
    $(this.P.f1).innerHTML = PFIELDS[ty].map(([k, l, u]) => sel(k, l) || (TXT.includes(k) ? `<label class="f" for="${this.P.pf}${k}"><span>${l}</span><input id="${this.P.pf}${k}" value="${esc(dv(k))}"></label>` : fNum(this.P.pf + k, l, PDEF[k], { u }))).join('');
    if (ty === 'fut' && !mk.fut) $(this.P.f1).innerHTML += `<p class="err">No listed rate future set up for ${c}.</p>`;
    PFIELDS[ty].forEach(([k]) => { if (TXT.includes(k)) I[this.P.pf + k] = 't'; });
    $(this.P.cp).innerHTML = `<option value="">None (exchange or held security)</option>` + D.cptys.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join(''); },
  convFields(ty, mk) { // trade-level conventions; blank = the market convention on the Curves tab
    const w = $(this.P.cvw); if (!w) return; w.hidden = !(ty === 'swap' || ty === 'swaption'); if (w.hidden) { $(this.P.f2).innerHTML = ''; return; }
    const per = [['', 'Market'], ['1', '1 month'], ['3', '3 months'], ['6', '6 months'], ['12', '12 months']];
    const f = [fSel(this.P.pc + 'fixM', 'Fixed leg period', per, ''), fSel(this.P.pc + 'fixDC', 'Fixed Day Count Fraction (§4.6)', [['', 'Market'], ...R.DCFS], '')];
    if (ty === 'swap') f.push(fSel(this.P.pc + 'fltM', 'Overnight leg period', [['', 'Same as fixed'], ...per.slice(1)], ''), fNum(this.P.pc + 'payLag', 'Delayed Payment (business days, §3.1.9)', '', { ph: 'market' }),
      fSel(this.P.pc + 'bdc', 'Business Day Convention (§3.1.12)', [['', 'Market'], ['MF', 'Modified Following'], ['F', 'Following'], ['P', 'Preceding'], ['NONE', 'No Adjustment']], ''),
      fSel(this.P.pc + 'on', 'Overnight rate method (§7.3, §7.4)', R.ON_METHODS.map(([v, l]) => [v, v === 'comp' ? 'Standard (no lookback)' : l.replace(/^with /, '')]), 'comp'),
      fSel(this.P.pc + 'avg', 'Compounding or averaging', [['comp', 'Compounding'], ['avg', 'Averaging (arithmetic)']], 'comp'), fNum(this.P.pc + 'L', 'Lookback / shift / lockout days', 5, { hint: 'ISDA fallback is 5' }),
      fSel(this.P.pc + 'round', 'Rounding (§4.8)', [['', 'Off'], ['on', 'Rates to 0.00001%, amounts to 0.01']], ''),
      fSel(this.P.pc + 'stub', 'Short first period on a term rate', [['', 'Linear Interpolation (§6.10)'], ['curve', 'Index curve over the period']], ''));
    else f.push(fNum(this.P.pc + 'tsrA', 'Mean reversion for cash settlement', 3, { u: '%', hint: 'Par Yield Curve only' }));
    $(this.P.f2).innerHTML = f.join(''); },
  convOf(ty) { const g = id => { const e = $(id); return e ? e.value.trim() : ''; }, cv = {};
    if (g(this.P.pc + 'fixM')) cv.fixM = +g(this.P.pc + 'fixM'); if (g(this.P.pc + 'fixDC')) cv.fixDC = g(this.P.pc + 'fixDC');
    if (ty === 'swap') { if (g(this.P.pc + 'fltM')) cv.fltM = +g(this.P.pc + 'fltM'); if (g(this.P.pc + 'payLag') !== '' && isFinite(+g(this.P.pc + 'payLag'))) cv.payLag = Math.max(0, Math.round(+g(this.P.pc + 'payLag'))); if (g(this.P.pc + 'bdc')) cv.bdc = g(this.P.pc + 'bdc');
      if (g(this.P.pc + 'on') && g(this.P.pc + 'on') !== 'comp') { cv.on = g(this.P.pc + 'on'); cv.L = g(this.P.pc + 'L') === '' || !isFinite(+g(this.P.pc + 'L')) ? 5 : Math.max(0, Math.round(+g(this.P.pc + 'L'))); }
      if (g(this.P.pc + 'avg') === 'avg') cv.avg = true; if (g(this.P.pc + 'round') === 'on') cv.round = true; if (g(this.P.pc + 'stub') === 'curve') cv.stub = 'curve'; }
    return Object.keys(cv).length ? cv : null; },
  convLabel(t) { const c = t.conv; if (!c) return ''; const p = [];
    if (c.fixM) p.push(`fixed ${c.fixM}M`); if (c.fixDC) p.push(c.fixDC); if (c.fltM) p.push(`float ${c.fltM}M`); if (c.payLag !== undefined) p.push(`pay +${c.payLag}D`); if (c.bdc) p.push(c.bdc === 'NONE' ? 'unadjusted' : c.bdc);
    if (c.on || c.avg) p.push(`${c.avg ? 'averaging' : 'compounding'}${c.on ? ` ${c.on === 'shift' ? 'obs. shift' : c.on} ${c.L}D` : ''}`); if (c.round) p.push('ISDA rounding'); if (c.stub === 'curve') p.push('stub on curve');
    return p.length ? ' · ' + p.join(', ') : ''; },
  trade(book) { const ty = V(this.P.type), c = V(this.P.ccy), t = { type: ty, ccy: c, notional: V(this.P.n), cpty: V(this.P.cp) || '', tradeDate: D.val };
    PFIELDS[ty].forEach(([k]) => { const e = $(this.P.pf + k); if (!e) return; let v = e.value.trim(); if (['payFixed', 'payer', 'long', 'isCap'].includes(k)) v = v === 'true'; else if (['K', 'spreadBp', 'volBp', 'a', 'freqMonths', 'qty', 'px', 'cpn', 'face', 'zBp', 'callPx', 'oasBp', 'corr'].includes(k)) v = v === '' ? NaN : parseFloat(v); t[k] = v; });
    if (isFinite(t.a)) t.a = t.a / 100; else delete t.a;
    if (ty === 'fut') { t.notional = 0; t.qty = t.qty || 0; }
    if (ty === 'bond') { t.notional = t.face; }
    if (ty === 'fra') { if (t.settle === 'fra') delete t.settle; t.interp = t.interp !== 'off'; if (t.interp) delete t.interp; if (!isFinite(t.K)) { const r = R.price({ ...t, K: '' }, denv()); t.K = book ? +(r.R * 100).toFixed(6) : r.R * 100; } }
    if (ty === 'swaption' && !isFinite(t.K)) t.K = 'ATM';
    if (!isFinite(t.volBp)) delete t.volBp;
    if (ty === 'swap' || ty === 'swaption') { const cv = this.convOf(ty); if (cv) t.conv = cv; }
    if (ty === 'swaption') { if (t.settle === 'physical') delete t.settle; const a = V(this.P.pc + 'tsrA'); if (t.settle === 'pycu' && isFinite(a)) t.tsrA = a / 100; }
    if (ty === 'swap' && !isFinite(t.K)) { const ev = denv(), r = R.price({ ...t, K: 0 }, ev); t.K = book ? +(r.par * 100).toFixed(6) : r.par * 100; }
    if ((ty === 'bermudan' || ty === 'cap' || ty === 'cms' || ty === 'cmsso') && !isFinite(t.K)) throw new Error('enter a strike');
    if (ty === 'cmsso' && !(t.corr >= -1 && t.corr <= 1)) throw new Error('correlation must be between −1 and 1');
    if (ty === 'callable' && !(t.cpn > 0)) throw new Error('enter a coupon');
    t.label = this.label(t); return t; },
  label(t) { const ix = t.index && t.index !== 'OIS' ? D.markets[t.ccy].terms[t.index].name : D.markets[t.ccy].ois.index;
    switch (t.type) { case 'fra': { const a = R.tenor(t.start), b = R.tenor(t.end), m = T => T ? (T.u === 'Y' ? 12 * T.n : T.n) : '?';
        return `${t.payFixed ? 'Buy' : 'Sell'} ${m(a)}×${m(b)} ${ix} FRA at ${(+t.K).toFixed(3)}%${t.settle === 'yield' ? ', yield discounting' : ''}${t.interp === false ? ', no interpolation' : ''}`; }
      case 'swap': return `${t.payFixed ? 'Pay' : 'Receive'} ${t.start !== 'spot' ? t.start + ' fwd ' : ''}${t.tenor} ${ix} at ${(+t.K).toFixed(3)}%${this.convLabel(t)}`;
      case 'swaption': return `${t.long ? 'Long' : 'Short'} ${t.expiry}×${t.tenor} ${t.payer ? 'payer' : 'receiver'} ${t.K === 'ATM' ? 'ATM' : t.K + '%'}${t.settle === 'ccp' ? ', cash (CCP)' : t.settle === 'pycu' ? ', cash (PYC-U)' : ''}${this.convLabel(t)}`;
      case 'bermudan': return `${t.long ? 'Long' : 'Short'} ${t.tenor}NC${t.firstEx} ${t.payer ? 'payer' : 'receiver'} ${t.K}%`;
      case 'cap': return `${t.long ? 'Long' : 'Short'} ${t.tenor} ${ix} ${t.isCap ? 'cap' : 'floor'} ${t.K}%`;
      case 'cms': return `${t.tenor} ${t.cmsTenor} CMS ${t.leg} ${t.K}%`; case 'callable': return `${t.long ? 'Long' : 'Short'} ${t.tenor}NC${t.firstEx} callable ${t.cpn}% note, issuer +${t.oasBp || 0} bp`; case 'cmsso': return `${t.long ? 'Long' : 'Short'} ${t.tenor} ${t.cmsTenor}–${t.cmsTenor2} CMS spread ${t.isCap ? 'cap' : 'floor'} ${t.K}%`; case 'fut': return `${t.qty > 0 ? 'Long' : 'Short'} ${Math.abs(t.qty)} ${t.contract}`; case 'bond': return `${t.curve} ${t.cpn}% ${t.maturity}`; } return t.type; },
  convNote(t) { const n = $('pr-cvn'); if (!n || $('pr-cvw').hidden) return; const mk = D.markets[t.ccy], d = R.legConv(mk, t.index, {}), o = mk.ois, ti = t.index && t.index !== 'OIS' ? mk.terms[t.index] : null;
    const fm = ti ? ti.irsFixedMonths : o.fixedMonths;
    n.textContent = `Blank means the market convention: fixed leg every ${fm} months${ti ? '' : ` (one payment up to ${o.bulletMonths} months)`}, ${d.fixDC}, ${d.bdc === 'MF' ? 'Modified Following' : d.bdc}, payment ${d.payLag} business day${d.payLag === 1 ? '' : 's'} after period end${ti ? `; floating leg ${ti.name}` : `; ${o.index} compounded in arrears, ${o.dc}`}.${ti && t.type === 'swap' ? ' Overnight-rate settings do not apply to a term-rate leg. A short first period (e.g. a 28M tenor on a 6M index) takes the §6.10 Interpolated Rate unless you choose the index curve.' : ''}`; },
  onMarket() { dirty.add('pricer'); },
  run() {
    const ev = denv(); let t; try { t = this.trade(false); } catch (e) { $('pr-kpi').innerHTML = ''; $('pr-det').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    const r = R.price(t, ev, { detail: true }), c = t.ccy, k = [kpi('Present value', fmtM(r.pv, c), r.pv >= 0 ? 'n' : 'm', `${short(r.pv / D.markets[c].fx, 'USD')} in USD`)];
    let det = '';
    this.convNote(t);
    if (t.type === 'swap') { k.push(kpi('Par rate', pct(r.par, 4)), kpi('DV01', fmtM(r.dv01, c), '', 'PV per +1 bp in the fixed rate'), kpi('Annuity', r.annuity.toFixed(4)));
      det = `<h3>Cash flows</h3><div class="scroll"><table class="stack" id="pr-cf"></table></div>${r.conv && r.conv.on === 'shift' ? '<p class="note">Observation Period Shift: rates and day weights come from the window shown, moved back by the shift days; the amount still accrues over the calculation period.</p>' : ''}`; }
    else if (t.type === 'fra') { if (r.expired) { k.push(kpi('Status', 'Settled')); det = `<p class="note">This FRA settled on ${E.iso(r.S)}.</p>`; }
      else { k.push(kpi('FRA rate', pct(r.R, 4), '', r.known ? 'set at the fixing' : 'projected'), kpi('DV01', fmtM(r.dv01, c), '', 'PV per +1 bp in the FRA rate'), kpi('Fixing date', E.iso(r.fixDate)), kpi('Settles', E.iso(r.S), '', `period to ${E.iso(r.E)}`));
        det = `<h3>Settlement</h3><div class="scroll"><table class="stack" id="pr-cf"></table></div><p class="note">${r.settle === 'yield' ? 'FRA Yield Discounting (§4.7.5): paid on the start date as the difference of two bill prices, 1/(1 + K·d/365) − 1/(1 + R·d/365).' : 'FRA Discounting (§4.7.2): the rate difference times the period is paid on the start date, discounted at the floating rate itself, (R − K)·τ / (1 + R·τ).'} Rate: ${esc(r.how)}.${/ and /.test(r.how) ? ' The period is not a published tenor, so the rate is interpolated between the two nearest tenors by calendar days (§6.10).' : ''}</p>`; } }
    else if (t.type === 'swaption') { k.push(kpi('Forward swap rate', pct(r.F, 4)), kpi('Vol used', r.volBp.toFixed(1) + ' bp', '', 'SABR at strike'), kpi('Delta', fmtM(r.delta, c), '', 'per +1 bp forward'), kpi('Vega', fmtM(r.vega, c), '', 'per +1 bp vol'));
      if (r.settle === 'pycu') { k.push(kpi('Physical value', fmtM(r.physical, c)), kpi('Market formula', fmtM(r.market, c), '', 'cash annuity × option, no convexity'), kpi('Cash annuity', r.Acash.toFixed(4), '', 'at the forward rate'));
        det = `<p class="note">Par Yield Curve – Unadjusted (§18.2.7): the cash amount uses an annuity discounted at the settlement rate itself, on unadjusted fixed-leg dates. That annuity is not the one the option is priced under, so the value differs from physical settlement. The platform values it by static replication over the smile with a linear terminal swap rate model; the mean reversion sets how the payment-date discount factor moves with the swap rate. The convexity term is ${fmtM(r.cashConvexity, c)} against the market formula.</p>`; }
      else if (r.settle === 'ccp') k.push(kpi('Physical value', fmtM(r.physical, c), '', 'same value'));
    }
    else if (t.type === 'bermudan') { k.push(kpi('Most valuable European', fmtM(r.maxEuro, c)), kpi('Switch (early-exercise) value', fmtM(r.switchVal, c), 'n'), kpi('Hull–White σ', (r.sigma * 1e4).toFixed(1) + ' bp', '', `a = ${(r.a * 100).toFixed(2)}%, ${r.method === 'pde' ? 'PDE (Crank–Nicolson, two grids)' : `${r.steps} tree steps`}`));
      det = `<h3>Calibration to co-terminal European swaptions</h3><p class="note">σ is one constant chosen to fit these prices best (least squares on relative errors). Large errors mean one σ cannot match the cube's term structure; banks then use a time-dependent σ.</p><div class="scroll"><table class="stack" id="pr-co"></table></div>`; }
    else if (t.type === 'cap') det = `<h3>Caplets</h3><div class="scroll"><table class="stack" id="pr-cl"></table></div><p class="note">Overnight-index caps are on the compounded rate in arrears, with the variance time shortened as fixings accrue (Lyashenko–Mercurio).</p>`;
    else if (t.type === 'cms') det = `<h3>CMS periods</h3><div class="scroll"><table class="stack" id="pr-cm"></table></div><p class="note">Convexity adjustment by static replication over the SABR smile with a linear terminal swap rate model (Andersen–Piterbarg); the mean reversion sets the slope of the annuity mapping.</p>`;
    else if (t.type === 'callable' && !r.matured) { k.push(kpi('Straight note', fmtM(r.straight, c), '', 'coupons at OIS + issuer spread'), kpi("Issuer's call", fmtM(r.option, c), 'm', 'value you give up'), kpi('Price per 100', (r.pv / (+t.notional || 1) * 100 * (t.long === false ? -1 : 1)).toFixed(3)));
      det = `<h3>Calibration: co-terminal receivers struck at the coupon</h3><p class="note">The issuer calls when rates fall, so the note is a bond less a Bermudan receiver on its own coupon. Hull–White σ(t) is bootstrapped so every co-terminal European is repriced exactly, then the call is priced on a PDE grid.</p><div class="scroll"><table class="stack" id="pr-co"></table></div>`; }
    else if (t.type === 'cmsso') { k.push(kpi('Correlation', (r.rho * 100).toFixed(0) + '%', '', 'between the two CMS rates'));
      det = `<h3>Spread periods</h3><div class="scroll"><table class="stack" id="pr-cm"></table></div><p class="note">Each CMS rate is normal around its convexity-adjusted forward (replication over the smile); the spread's vol is √(σ1² + σ2² − 2ρσ1σ2). One-factor models force ρ = 1 and price spread options near zero (book §8.3); the model check below adds G2++.</p>`; }
    else if (t.type === 'fut') k.push(kpi('Model price', r.px.toFixed(4)), kpi('Convexity adj.', (r.ca * 1e4).toFixed(2) + ' bp'), kpi('DV01', fmtM(r.dv01, c)));
    else if (t.type === 'bond') k.push(kpi('Clean price', r.clean.toFixed(4)), kpi('Accrued', r.accrued.toFixed(4)), kpi('Settles', E.fmtD(r.settle)));
    $('pr-kpi').innerHTML = k.join(''); $('pr-det').innerHTML = det + (r.notes.length ? `<p class="note">${r.notes.map(esc).join('. ')}.</p>` : '');
    if (t.type === 'callable' && r.co) table('pr-co', ['Call date (years)', 'Swap to maturity', 'Forward', 'Receiver price (per 100)'], r.co.map(q => [q.t.toFixed(2), q.L.toFixed(2) + 'y', pct(q.F, 3), (q.mkt * 100).toFixed(4)]), 'stack');
    if (t.type === 'cmsso' && r.rows) table('pr-cm', ['Start', 'End', 'Fixing in', 'Spread forward', 'Spread vol', 'PV'], r.rows.map(x => [E.iso(x.s), E.iso(x.e), x.Tf.toFixed(2) + 'y', sBp(x.fwd * 1e4, 1), (x.spreadVol * 1e4).toFixed(1) + ' bp', fmtM(x.pv, c)]), 'stack');
    if (r.legs && t.type === 'fra') table('pr-cf', ['Payment', 'Period start', 'End', 'Pays', 'Rate', 'Set?', 'Amount', 'DF', 'PV'], r.legs.map(x => [x.leg, E.iso(x.s), E.iso(x.e), E.iso(x.pay), pct(x.rate, 5), x.known ? 'set' : 'projected', fmtM(x.amt, c), x.df.toFixed(6), fmtM(x.pv, c)]), 'stack');
    else if (r.legs) { const sh = r.legs.some(x => x.obs);
      table('pr-cf', ['Leg', 'Accrual start', 'End', 'Pays', ...(sh ? ['Observation window'] : []), 'Rate', 'Set?', 'Amount', 'DF', 'PV'], r.legs.map(x => [x.leg, E.iso(x.s), E.iso(x.e), E.iso(x.pay), ...(sh ? [x.obs ? `${E.iso(x.obs[0])} to ${E.iso(x.obs[1])}` : ''] : []),
        pct(x.rate, x.leg === 'Float' && x.known && r.conv && r.conv.round ? 5 : 4), x.leg === 'Fixed' ? 'fixed' : (x.known ? 'set' : 'projected') + (x.interp ? ', interpolated (§6.10)' : ''), fmtM(x.amt, c), x.df.toFixed(6), fmtM(x.pv, c)]), 'stack'); }
    if (r.co) table('pr-co', ['Exercise', 'Into (years)', 'Forward', 'SABR vol', 'Market', 'Model', 'Error'], r.co.map(e => [E.iso(e.date), e.L.toFixed(2), pct(e.F, 3), (e.vol * 1e4).toFixed(1) + ' bp', fmtM(e.mkt * t.notional, c), fmtM(e.model * t.notional, c), ((e.model / e.mkt - 1) * 100).toFixed(1) + '%']), 'stack');
    if (t.type === 'cap') table('pr-cl', ['Start', 'End', 'Forward', 'Variance time', 'PV'], r.rows.map(x => [E.iso(x.s), E.iso(x.e), pct(x.F, 3), x.Tv.toFixed(3), fmtM(x.pv, c)]), 'stack');
    if (t.type === 'cms') table('pr-cm', ['Start', 'End', 'Fixing', 'Forward swap rate', 'Convexity', 'Adjusted', 'PV'], r.rows.map(x => [E.iso(x.s), E.iso(x.e), E.iso(x.fix), pct(x.S0, 3), (x.ca * 1e4).toFixed(1) + ' bp', pct(x.adj, 3), fmtM(x.pv, c)]), 'stack');
  }
};

/* ---------- Book ---------- */
/* M.book lives in dui_e.js (booking system) */

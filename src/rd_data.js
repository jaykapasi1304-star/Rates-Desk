/* Rates Desk engine, market data presets. Curve quotes are sourced and dated; volatility cubes, CDS spreads and the sample book are illustrative placeholders. */
(function (root) {
'use strict';
const RD = root.RD;
const ois = (t, r) => ({ type: 'ois', tenor: t, rate: r }), bond = (t, r) => ({ type: 'bond', tenor: t, rate: r }), irs = (t, r) => ({ type: 'irs', tenor: t, rate: r }), fra = (t, r) => ({ type: 'fra', tenor: t, rate: r });
/* illustrative ATM normal-vol shape (bp); scaled per currency; replace with dealer or vendor quotes */
const EXP = ['1M', '3M', '6M', '1Y', '2Y', '3Y', '5Y', '7Y', '10Y', '15Y', '20Y'], TEN = ['1Y', '2Y', '5Y', '10Y', '20Y', '30Y'];
const ATM = [[110, 118, 120, 112, 100, 96], [112, 119, 121, 113, 101, 97], [114, 120, 121, 113, 101, 97], [115, 119, 119, 112, 100, 96], [114, 116, 115, 109, 98, 94], [112, 113, 112, 106, 96, 92],
  [108, 108, 106, 101, 92, 88], [103, 103, 101, 97, 88, 85], [97, 97, 95, 92, 84, 81], [89, 89, 88, 85, 78, 75], [83, 83, 82, 80, 73, 70]];
const SABR_GRID = { exp: ['3M', '1Y', '5Y', '10Y'], ten: ['2Y', '10Y', '30Y'],
  nu: [[0.55, 0.45, 0.40], [0.42, 0.36, 0.33], [0.30, 0.27, 0.25], [0.24, 0.22, 0.20]], rho: [[-0.10, -0.18, -0.22], [-0.12, -0.20, -0.24], [-0.15, -0.22, -0.26], [-0.18, -0.24, -0.28]] };
const cube = (scale, note) => ({ model: 'normal', beta: 0.5, shift: 0.02, expiries: EXP.slice(), tenors: TEN.slice(), atm: ATM.map(r => r.map(v => Math.round(v * scale))), sabr: JSON.parse(JSON.stringify(SABR_GRID)), overrides: {}, illustrative: true, note });

RD.PRESETS = {
  USD: { id: 'USD', name: 'US dollar', ccy: 'USD', cal: 'USNY', fx: 1, fxNote: 'base currency', simm: 'regular-well',
    ois: { index: 'SOFR', dc: 'ACT/360', spotLag: 2, fixedMonths: 12, fixedDC: 'ACT/360', bdc: 'MF', payLag: 2, bulletMonths: 12 },
    fut: { name: '3M SOFR futures (CME SR3)', months: 3, dc: 'ACT/360', bpValue: 25, caA: 0.03, caSigmaBp: 100 }, terms: {},
    bond: { name: 'US Treasury', months: 6, dc: 'ACT/ACT ICMA', settleLag: 1, billDC: 'ACT/365F' },
    curves: [
      { id: 'SOFR', role: 'ois', label: 'SOFR OIS — discounting and projection', interp: 'loglinear', asOf: '27 Nov 2026 close', source: 'BlueGamma SOFR swap rates (interdealer and exchange composite), close 27 Nov 2026; SOFR 3.95% as displayed on 27 Nov 2026',
        quotes: [{ type: 'depo', tenor: 'ON', rate: 3.95 }, ois('1M', 4.11), ois('3M', 4.22), ois('1Y', 4.45), ois('2Y', 4.50), ois('3Y', 4.50), ois('4Y', 4.47), ois('5Y', 4.45), ois('7Y', 4.47), ois('8Y', 4.49), ois('10Y', 4.54), ois('15Y', 4.67), ois('20Y', 4.73), ois('30Y', 4.67), ois('50Y', 4.40)] },
      { id: 'UST', role: 'govt', label: 'US Treasury par curve', interp: 'loglinear', asOf: '30 Nov 2026', source: 'US Treasury, Daily Treasury Par Yield Curve Rates, 30 Nov 2026',
        quotes: [{ type: 'bill', tenor: '1M', rate: 4.28 }, { type: 'bill', tenor: '3M', rate: 4.32 }, { type: 'bill', tenor: '6M', rate: 4.50 }, bond('1Y', 4.64), bond('2Y', 4.74), bond('3Y', 4.74), bond('5Y', 4.76), bond('7Y', 4.83), bond('10Y', 4.93), bond('20Y', 5.35), bond('30Y', 5.31)] }],
    vol: cube(1, 'Illustrative USD SOFR swaption cube (not market data).') },
  EUR: { id: 'EUR', name: 'Euro', ccy: 'EUR', cal: 'TARGET', fx: 1 / 1.1229, fxNote: 'EUR per USD (Lab preset; EURUSD 1.1229)', simm: 'regular-well',
    ois: { index: '€STR', dc: 'ACT/360', spotLag: 2, fixedMonths: 12, fixedDC: 'ACT/360', bdc: 'MF', payLag: 1, bulletMonths: 12 },
    fut: { name: '3M €STR futures', months: 3, dc: 'ACT/360', bpValue: 25, caA: 0.03, caSigmaBp: 80 },
    terms: { E6M: { name: 'EURIBOR 6M', months: 6, dc: 'ACT/360', spotLag: 2, irsFixedMonths: 12, irsFixedDC: '30/360', curve: 'E6M' },
      E3M: { name: 'EURIBOR 3M', months: 3, dc: 'ACT/360', spotLag: 2, irsFixedMonths: 12, irsFixedDC: '30/360', curve: 'E3M' },
      E1M: { name: 'EURIBOR 1M', months: 1, dc: 'ACT/360', spotLag: 2, irsFixedMonths: 12, irsFixedDC: '30/360', curve: 'E1M' } },
    bond: { name: 'German Bund', months: 12, dc: 'ACT/ACT ICMA', settleLag: 2 },
    curves: [
      { id: 'ESTR', role: 'ois', label: '€STR OIS — discounting', interp: 'loglinear', asOf: '27 Nov 2026 close', source: 'BlueGamma €STR swap rates, close 27 Nov 2026; €STR 2.443% as displayed 30 Nov 2026',
        quotes: [{ type: 'depo', tenor: 'ON', rate: 2.443 }, ois('1M', 2.53), ois('3M', 2.64), ois('6M', 2.76), ois('1Y', 2.90), ois('2Y', 2.95), ois('3Y', 2.96), ois('4Y', 2.97), ois('5Y', 2.98), ois('7Y', 3.01), ois('8Y', 3.04), ois('10Y', 3.10), ois('15Y', 3.22), ois('20Y', 3.25), ois('30Y', 3.16), ois('50Y', 2.86)] },
      { id: 'E6M', role: 'term', index: 'E6M', disc: 'ESTR', label: 'EURIBOR 6M projection (dual curve)', interp: 'loglinear', asOf: '27 Nov 2026', source: 'EURIBOR 6M fixing 3.063% (Bank of Finland, 27 Nov 2026); BlueGamma annual-vs-6M EURIBOR swap rates, 27 Nov 2026',
        quotes: [{ type: 'depo', tenor: '6M', rate: 3.063 }, irs('1Y', 3.27), irs('2Y', 3.31), irs('3Y', 3.30), irs('4Y', 3.29), irs('5Y', 3.29), irs('7Y', 3.29), irs('8Y', 3.30), irs('10Y', 3.33), irs('15Y', 3.40), irs('20Y', 3.39), irs('30Y', 3.26)] },
      { id: 'E3M', role: 'term', index: 'E3M', disc: 'ESTR', label: 'EURIBOR 3M projection (derived)', interp: 'loglinear', asOf: '27 Nov 2026', derived: true, source: 'EURIBOR 3M fixing 2.791% (Bank of Finland, 27 Nov 2026). FRAs and swaps are derived, not quoted: the €STR forward plus 0.50 × the EURIBOR 6M–€STR spread, the multiple set so the curve starts at the 3M fixing. Paste real 3M quotes to replace them',
        quotes: [{ type: 'depo', tenor: '3M', rate: 2.791 }, fra('3x6', 2.9925), fra('6x9', 3.1562), fra('9x12', 3.1449), fra('12x15', 3.1132), fra('15x18', 3.1132), fra('18x21', 3.1134), irs('2Y', 3.1474), irs('3Y', 3.1476), irs('4Y', 3.1486), irs('5Y', 3.1532), irs('7Y', 3.1689), irs('8Y', 3.1892), irs('10Y', 3.2352), irs('15Y', 3.3314), irs('20Y', 3.3419), irs('30Y', 3.2329)] },
      { id: 'E1M', role: 'term', index: 'E1M', disc: 'ESTR', label: 'EURIBOR 1M projection (derived)', interp: 'loglinear', asOf: '27 Nov 2026', derived: true, source: 'EURIBOR 1M fixing 2.496% (Bank of Finland, 27 Nov 2026). FRAs and swaps are derived, not quoted: the €STR forward minus 3.4 bp, the gap between the 1M fixing and €STR on that day. Paste real 1M quotes to replace them',
        quotes: [{ type: 'depo', tenor: '1M', rate: 2.496 }, fra('1x2', 2.6583), fra('2x3', 2.6634), fra('3x4', 2.8143), fra('4x5', 2.8193), fra('5x6', 2.8193), fra('6x7', 2.941), fra('9x10', 2.9454), fra('12x13', 2.9264), fra('18x19', 2.9257), irs('2Y', 2.9599), irs('3Y', 2.9688), irs('5Y', 2.9881), irs('7Y', 3.0192), irs('10Y', 3.1106), irs('15Y', 3.2321), irs('20Y', 3.2624), irs('30Y', 3.1712)] },
      { id: 'BUND', role: 'govt', label: 'German Bund par curve', interp: 'loglinear', asOf: 'end-Oct 2026', source: 'Bundesbank month-end Bund yields, Oct 2026 (Lab preset)', quotes: [bond('5Y', 3.16), bond('10Y', 3.34), bond('30Y', 3.69)] }],
    vol: cube(0.78, 'Illustrative EUR swaption cube (not market data).') },
  GBP: { id: 'GBP', name: 'Sterling', ccy: 'GBP', cal: 'GBLO', fx: 1 / 1.3475, fxNote: 'GBP per USD (Lab preset; GBPUSD 1.3475)', simm: 'regular-well',
    ois: { index: 'SONIA', dc: 'ACT/365F', spotLag: 0, fixedMonths: 12, fixedDC: 'ACT/365F', bdc: 'MF', payLag: 0, bulletMonths: 12 },
    fut: { name: '3M SONIA futures', months: 3, dc: 'ACT/365F', bpValue: 25, caA: 0.03, caSigmaBp: 100 }, terms: {},
    bond: { name: 'UK Gilt', months: 6, dc: 'ACT/ACT ICMA', settleLag: 1 },
    curves: [
      { id: 'SONIA', role: 'ois', label: 'SONIA OIS — discounting and projection', interp: 'loglinear', asOf: '30 Nov 2026 close', source: 'BlueGamma SONIA swap rates, close 30 Nov 2026 (1Y not shown by source); SONIA 3.9859% as displayed 30 Nov 2026',
        quotes: [{ type: 'depo', tenor: 'ON', rate: 3.9859 }, ois('2Y', 4.66), ois('3Y', 4.72), ois('4Y', 4.68), ois('5Y', 4.66), ois('7Y', 4.67), ois('10Y', 4.75), ois('20Y', 4.99), ois('30Y', 5.00), ois('50Y', 4.81)] },
      { id: 'GILT', role: 'govt', label: 'UK Gilt par curve', interp: 'loglinear', asOf: '13 Nov 2026', source: 'Trading Economics gilt yields, 13 Nov 2026 (Lab preset)', quotes: [bond('2Y', 4.98), bond('10Y', 5.32), bond('30Y', 5.75)] }],
    vol: cube(0.95, 'Illustrative GBP SONIA swaption cube (not market data).') },
  INR: { id: 'INR', name: 'Indian rupee', ccy: 'INR', cal: 'INMU', fx: 94.20, fxNote: 'INR per USD (≈ mid-Nov 2026 close)', simm: 'high',
    ois: { index: 'MIBOR', dc: 'ACT/365F', spotLag: 1, fixedMonths: 6, fixedDC: 'ACT/365F', bdc: 'MF', payLag: 0, bulletMonths: 12 }, terms: {},
    bond: { name: 'Government of India G-sec', months: 6, dc: '30/360', settleLag: 1 },
    curves: [
      { id: 'MIBOR', role: 'ois', label: 'MIBOR OIS — discounting and projection', interp: 'loglinear', asOf: '12 Nov 2026', source: 'FBIL MIBOR-OIS benchmark rates via Cbonds, 12 Nov 2026 (repo rate 5.50% after the 7 Oct 2026 hike)',
        quotes: [ois('1M', 5.83), ois('2M', 5.88), ois('3M', 6.00), ois('6M', 6.21), ois('9M', 6.34), ois('1Y', 6.42), ois('2Y', 6.43), ois('3Y', 6.45), ois('4Y', 6.50), ois('5Y', 6.53)] }],
    vol: cube(0.55, 'Illustrative INR swaption cube (not market data; INR options are thin).') }
};
RD.VAL0 = '2026-11-30';
/* one week earlier, same sources (BlueGamma history columns; EURIBOR 6M fixing 23 Nov from the Bank of Finland); used for the P&L-explain demo */
RD.DEMO_T1 = { val: '2026-11-23', label: 'Demo T−1: closes one week earlier (SOFR and €STR 20 Nov, EURIBOR and SONIA 23 Nov 2026; EURIBOR 1M and 3M derived the same way from the 23 Nov fixings); overnight fixings, government curves and vols held',
  quotes: { USD: { SOFR: { '1M': 4.03, '3M': 4.17, '1Y': 4.39, '2Y': 4.43, '3Y': 4.43, '4Y': 4.41, '5Y': 4.41, '7Y': 4.43, '8Y': 4.45, '10Y': 4.50, '15Y': 4.64, '20Y': 4.69, '30Y': 4.63, '50Y': 4.36 } },
    EUR: { ESTR: { '1M': 2.45, '3M': 2.62, '6M': 2.74, '1Y': 2.90, '2Y': 2.98, '3Y': 3.00, '4Y': 3.02, '5Y': 3.03, '7Y': 3.07, '8Y': 3.10, '10Y': 3.15, '15Y': 3.26, '20Y': 3.29, '30Y': 3.19, '50Y': 2.88 },
      E6M: { '6M': 3.079, '1Y': 3.29, '2Y': 3.35, '3Y': 3.35, '4Y': 3.34, '5Y': 3.33, '7Y': 3.33, '8Y': 3.34, '10Y': 3.37, '15Y': 3.42, '20Y': 3.40, '30Y': 3.26 },
      E3M: { '3M': 2.809, '3x6': 3.0045, '6x9': 3.1961, '9x12': 3.1827, '12x15': 3.1891, '15x18': 3.189, '18x21': 3.1893, '2Y': 3.2002, '3Y': 3.2089, '4Y': 3.2133, '5Y': 3.2121, '7Y': 3.231, '8Y': 3.2507, '10Y': 3.2899, '15Y': 3.3675, '20Y': 3.3703, '30Y': 3.2492 },
      E1M: { '1M': 2.454, '1x2': 2.7062, '2x3': 2.7146, '3x4': 2.839, '4x5': 2.8441, '5x6': 2.8438, '6x7': 2.9965, '9x10': 3.0018, '12x13': 3.0223, '18x19': 3.023, '2Y': 3.0295, '3Y': 3.0485, '5Y': 3.0779, '7Y': 3.1192, '10Y': 3.2005, '15Y': 3.3118, '20Y': 3.3421, '30Y': 3.2408 } },
    GBP: { SONIA: { '2Y': 4.67, '3Y': 4.74, '4Y': 4.71, '5Y': 4.69, '7Y': 4.71, '10Y': 4.79, '20Y': 5.02, '30Y': 5.03, '50Y': 4.83 } } } };

/* EURIBOR fixings 2–30 Nov 2026 (Bank of Finland, daily Euribor rates, %), used for running periods and seasoned FRAs */
RD.EUR_FIXINGS = { E1M: { '2026-11-02': 2.448, '2026-11-03': 2.435, '2026-11-04': 2.451, '2026-11-05': 2.48, '2026-11-06': 2.473, '2026-11-09': 2.476, '2026-11-10': 2.475, '2026-11-11': 2.487, '2026-11-12': 2.479, '2026-11-13': 2.482, '2026-11-16': 2.479, '2026-11-17': 2.483, '2026-11-18': 2.519, '2026-11-19': 2.534, '2026-11-20': 2.484, '2026-11-23': 2.454, '2026-11-24': 2.404, '2026-11-25': 2.432, '2026-11-26': 2.475, '2026-11-27': 2.496, '2026-11-30': 2.45 }, E3M: { '2026-11-02': 2.714, '2026-11-03': 2.765, '2026-11-04': 2.759, '2026-11-05': 2.812, '2026-11-06': 2.794, '2026-11-09': 2.773, '2026-11-10': 2.738, '2026-11-11': 2.754, '2026-11-12': 2.766, '2026-11-13': 2.775, '2026-11-16': 2.779, '2026-11-17': 2.784, '2026-11-18': 2.825, '2026-11-19': 2.847, '2026-11-20': 2.849, '2026-11-23': 2.809, '2026-11-24': 2.794, '2026-11-25': 2.809, '2026-11-26': 2.811, '2026-11-27': 2.791, '2026-11-30': 2.789 }, E6M: { '2026-11-02': 2.994, '2026-11-03': 3.006, '2026-11-04': 3.008, '2026-11-05': 3.014, '2026-11-06': 3.016, '2026-11-09': 3.001, '2026-11-10': 3.018, '2026-11-11': 3.01, '2026-11-12': 3.023, '2026-11-13': 3.015, '2026-11-16': 3.008, '2026-11-17': 3.007, '2026-11-18': 3.016, '2026-11-19': 3.043, '2026-11-20': 3.071, '2026-11-23': 3.079, '2026-11-24': 3.085, '2026-11-25': 3.077, '2026-11-26': 3.074, '2026-11-27': 3.063, '2026-11-30': 3.057 } };

/* sample book, counterparties and limits: illustrative positions to exercise every pricer */
RD.SAMPLE = {
  tradeDate: '2026-11-20',
  book: [
    { id: 'T1', type: 'swap', ccy: 'USD', index: 'OIS', start: 'spot', tenor: '10Y', K: 4.50, payFixed: false, notional: 50e6, cpty: 'CP-A', label: 'Receive 10Y SOFR' },
    { id: 'T2', type: 'swap', ccy: 'USD', index: 'OIS', start: 'spot', tenor: '2Y', K: 4.43, payFixed: true, notional: 100e6, cpty: 'CCP', label: 'Pay 2Y SOFR (cleared)' },
    { id: 'T3', type: 'swaption', ccy: 'USD', index: 'OIS', expiry: '1Y', tenor: '5Y', K: 4.50, payer: true, notional: 25e6, long: true, cpty: 'CP-A', label: '1Y×5Y payer' },
    { id: 'T4', type: 'bermudan', ccy: 'USD', index: 'OIS', firstEx: '2Y', tenor: '10Y', K: 4.40, payer: false, notional: 20e6, long: true, a: 0.03, cpty: 'CP-B', label: '10NC2 receiver Bermudan' },
    { id: 'T5', type: 'cap', ccy: 'USD', index: 'OIS', start: 'spot', tenor: '3Y', freqMonths: 3, K: 5.00, isCap: true, volBp: 100, notional: 50e6, long: true, cpty: 'CP-B', label: '3Y SOFR cap 5%' },
    { id: 'T6', type: 'cms', ccy: 'USD', cmsTenor: '10Y', start: 'spot', tenor: '5Y', freqMonths: 12, leg: 'cap', K: 5.50, notional: 10e6, long: true, a: 0.03, cpty: 'CP-A', label: '5Y cap on 10Y CMS 5.5%' },
    { id: 'T7', type: 'fut', ccy: 'USD', contract: 'M7', qty: -200, px: 95.55, label: 'Short 200 SR3 Jun-27' },
    { id: 'T8', type: 'bond', ccy: 'USD', curve: 'UST', cpn: 4.875, maturity: '2036-11-15', face: 20e6, zBp: 0, label: 'Long UST 4.875% Nov-36 (illustrative)' },
    { id: 'T9', type: 'swap', ccy: 'EUR', index: 'E6M', start: 'spot', tenor: '5Y', K: 3.33, payFixed: true, notional: 40e6, cpty: 'CP-A', label: 'Pay 5Y vs EURIBOR 6M' },
    { id: 'T10', type: 'swap', ccy: 'GBP', index: 'OIS', start: 'spot', tenor: '5Y', K: 4.69, payFixed: false, notional: 30e6, cpty: 'CP-A', label: 'Receive 5Y SONIA' },
    { id: 'T11', type: 'swap', ccy: 'INR', index: 'OIS', start: 'spot', tenor: '5Y', K: 6.53, payFixed: true, notional: 2.5e9, cpty: 'CCP', label: 'Pay 5Y MIBOR OIS (₹250 cr)' }
  ],
  cptys: [
    { id: 'CP-A', name: 'Dealer bank A', cdsBp: 60, rec: 0.40, csa: 'vm', th: 0, mta: 250000, mpor: 10, ccy: 'USD' },
    { id: 'CP-B', name: 'Dealer bank B (no CSA)', cdsBp: 120, rec: 0.40, csa: 'none', th: 0, mta: 0, mpor: 10, ccy: 'USD' },
    { id: 'CCP', name: 'Central counterparty (cleared)', cdsBp: 0, rec: 1, csa: 'ccp', th: 0, mta: 0, mpor: 5, ccy: 'USD' }
  ],
  own: { cdsBp: 150, rec: 0.40, fundBp: 120 },
  limits: { dv01: 150000, bucket: 100000, vega: 150000, scen: 3000000, im: 20000000 }
};
})(typeof window !== 'undefined' ? window : globalThis);

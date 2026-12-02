/* ---------- Treasury futures basis: baskets, conversion factors, implied repo, net basis, CTD ---------- */
const BAS = { file: null, runs: [], M: null, sum: {} };
function bOk(o) { if (!o || o.kind !== 'ustb' || !Array.isArray(o.sec) || !Array.isArray(o.contracts)) return false;
  const ck = o.sec.reduce((a, x) => a + Math.round(x[1] * 1e3) + Math.round(x[3] * 1e6), 0) + o.contracts.reduce((a, c) => a + c.months.reduce((b, m) => b + m.i.reduce((s, i) => s + i, 0), 0), 0); return ck === o.ck; }
function bMerge() { const all = [BAS.file, ...BAS.runs].filter(Boolean).sort((a, b) => (a.at < b.at ? -1 : 1)); BAS.M = all.length ? all[all.length - 1] : null; }
function bCF(cpnPct, fdm, mat, q) { const c = Math.round(cpnPct * 8 + 1e-9) / 8 / 100, A = E.toYMD(fdm), B = E.toYMD(mat); let mo = (B.y - A.y) * 12 + (B.m - A.m); if (B.d < A.d) mo--;
  const n = Math.floor(mo / 12); let z = mo % 12; if (q) z = Math.floor(z / 3) * 3; const v = z < 7 ? z : (q ? 3 : z - 6);
  const a = 1 / 1.03 ** (v / 6), b = (c / 2) * (6 - v) / 6, cc = z < 7 ? 1 / 1.03 ** (2 * n) : 1 / 1.03 ** (2 * n + 1), d = (c / 0.06) * (1 - cc); return Math.round((a * (c / 2 + cc + d) - b + 1e-12) * 1e4) / 1e4; }
const bEom = s => { const { y, m } = E.toYMD(s); return E.toYMD(s + 1).m !== m || (E.toYMD(s + 1).y !== y); };
function bPrev(mat, s) { const eom = bEom(mat); let k = 0, L = mat; while (L > s) { k++; L = E.addMonths(mat, -6 * k, eom); } return { L, N: k === 0 ? mat : E.addMonths(mat, -6 * (k - 1), eom), left: k }; }
function bAI(cpn, mat, s) { const p = bPrev(mat, s); return p.N === p.L ? 0 : (cpn / 2) * (s - p.L) / (p.N - p.L); }
function bCpnsIn(mat, a, b) { const eom = bEom(mat), out = []; for (let k = 0; k < 80; k++) { const t = E.addMonths(mat, -6 * k, eom); if (t <= a) break; if (t <= b) out.push(t); } return out.reverse(); }
function bPx(cpn, mat, s, y) { const p = bPrev(mat, s), w = (p.N - s) / (p.N - p.L), n = p.left; let v = 0; for (let j = 0; j < n; j++) v += (cpn / 2 + (j === n - 1 ? 100 : 0)) / (1 + y / 2) ** (w + j); return v - bAI(cpn, mat, s); }
function bYld(cpn, mat, s, P) { let lo = -0.05, hi = 0.3; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (bPx(cpn, mat, s, m) > P) lo = m; else hi = m; } return (lo + hi) / 2; }
function bParse(t) { t = String(t || '').trim().replace(/['’]/g, '-'); if (!t) return NaN; if (/^\d+(\.\d+)?$/.test(t)) return +t;
  const m = /^(\d+)-(\d{1,2})([0-9+¼½¾])?$/.exec(t); if (!m) return NaN; const fr = { '': 0, '0': 0, '1': 0.125, '2': 0.25, '3': 0.375, '5': 0.5, '6': 0.625, '7': 0.75, '+': 0.5, '¼': 0.25, '½': 0.5, '¾': 0.75 }[m[3] || ''];
  if (fr === undefined || +m[2] > 31) return NaN; return +m[1] + (+m[2] + fr) / 32; }
function b32(p) { if (!isFinite(p)) return '—'; const w = Math.floor(p + 1e-9), x = (p - w) * 32, t = Math.floor(x + 1e-9), q = Math.round((x - t) * 4) / 4; const tt = q === 1 ? t + 1 : t, f = q === 1 ? 0 : q;
  return `${w}-${String(tt).padStart(2, '0')}${{ 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' }[f]}`; }
function bRepo() { const own = V('bs-r'); if (isFinite(own)) return { r: own, src: 'your input' }; const t = ofLast('TGCR'), g = t || ofLast('SOFR'); return g ? { r: g.v, src: `${t ? 'TGCR' : 'SOFR'} ${g.d}` } : { r: 4, src: 'assumed 4%' }; }
function bCalc(code, mon, F, repoPct) { const o = BAS.M; if (!o) return null; const c = o.contracts.find(x => x.code === code); if (!c) return null; const mm = c.months.find(x => x.m === mon) || c.months[0]; if (!mm) return null;
  const pd = E.parseDate(o.pxDate), s = E.addBD(pd, 1), [yy, mo] = mm.m.split('-').map(Number), fdm = E.ymd(yy, mo, 1), D = E.adjust(E.addMonths(fdm, 1) - 1, 'P'), r = repoPct / 100, days = D - s;
  const rows = mm.i.map(i => { const [cus, cpn, matS, P] = o.sec[i], mat = E.parseDate(matS), cf = bCF(cpn, fdm, mat, !!c.q), ai = bAI(cpn, mat, s), dirty = P + ai, cps = bCpnsIn(mat, s, D);
    const fwdDirty = dirty * (1 + r * days / 360) - cps.reduce((a, t) => a + (cpn / 2) * (1 + r * (D - t) / 360), 0), aiD = bAI(cpn, mat, D), fwd = fwdDirty - aiD, y = bYld(cpn, mat, s, P), dv = (bPx(cpn, mat, s, y - 1e-4) - bPx(cpn, mat, s, y + 1e-4)) / 2;
    const row = { cus, cpn, mat: matS, P, cf, y: y * 100, dv01: dv, fwd, theo: fwd / cf, carry32: (P - fwd) * 32 };
    if (isFinite(F)) { const inv = F * cf + aiD, cpS = cps.length * cpn / 2, den = dirty * days / 360 - cps.reduce((a, t) => a + (cpn / 2) * (D - t) / 360, 0);
      row.gross32 = (P - F * cf) * 32; row.net32 = (fwd - F * cf) * 32; row.irr = den > 0 ? (inv + cpS - dirty) / den * 100 : NaN; }
    return row; });
  if (!rows.length) return { c, mm, rows, s, D };
  const ctd = isFinite(F) ? rows.reduce((a, b) => (b.irr > a.irr ? b : a)) : rows.reduce((a, b) => (b.theo < a.theo ? b : a)), theo = Math.min(...rows.map(x => x.theo));
  return { c, mm, rows, ctd, theo, s, D, days, futDv01: ctd.dv01 / ctd.cf * c.face / 100 }; }
function bSummary() { const o = BAS.M; if (!o) return null; const rp = bRepo(), out = [];
  ['ZT', 'ZF', 'ZN', 'TN', 'ZB', 'UB'].forEach(code => { const c = o.contracts.find(x => x.code === code); if (!c || !c.months.length) return; const m = c.months[0].m, F = (D.futPx || {})[code + '|' + m], k = bCalc(code, m, F ? F.px : NaN, rp.r); if (!k || !k.rows.length) return;
    out.push({ contract: code, month: m, ctd: `${k.ctd.cpn}% ${k.ctd.mat}`, theoreticalPx: +k.theo.toFixed(4), futuresDv01USD: Math.round(k.futDv01), ...(F ? { yourFuturesPx: F.px, priceDate: F.d, ctdImpliedRepoPct: +k.ctd.irr.toFixed(3), repoPct: rp.r, ctdNetBasis32nds: +k.ctd.net32.toFixed(2) } : {}) }); });
  return { pricesDate: o.pxDate, note: 'theoretical price ignores the delivery option; implied repo needs your futures price', contracts: out }; }
M.basis = {
  title: 'Futures basis',
  html: () => `<div class="head2"><div><h2>Treasury futures basis</h2><p class="lede">Deliverable baskets, conversion factors, implied repo, net basis and the cheapest-to-deliver bond for CME Treasury futures, from official TreasuryDirect end-of-day prices. Type the futures price to see which bond is cheapest to deliver and whether the basis is rich or cheap against repo.</p></div><div class="kpis" id="bs-kpi"></div></div>
  <div class="form">${fSel('bs-c', 'Contract', [], 'ZN')}${fSel('bs-m', 'Delivery month', [], '')}<label class="f" for="bs-f"><span>Futures price (decimal or 32nds, e.g. 110-16+)</span><input id="bs-f" inputmode="decimal" placeholder="blank = theoretical"></label>${fNum('bs-r', 'Term repo rate (blank = latest TGCR)', '', { u: '%' })}</div>
  <p class="note" id="bs-msg"></p><div class="scroll"><table class="stack" id="bs-t"></table></div><p class="note" id="bs-fn"></p>`,
  init() { I['bs-f'] = 't'; $('bs-c').addEventListener('change', () => { this.months(); this.run(); }); $('bs-m').addEventListener('change', () => { this.fill(); this.run(); });
    $('bs-f').addEventListener('input', debounce(() => { const k = V('bs-c') + '|' + V('bs-m'), p = bParse($('bs-f').value); D.futPx = D.futPx || {}; if (isFinite(p)) D.futPx[k] = { px: p, d: D.val }; else if (!$('bs-f').value.trim()) delete D.futPx[k]; dsave(); this.run(); }, 300));
    $('bs-r').addEventListener('input', debounce(() => this.run(), 300)); this.opts(); },
  opts() { const o = BAS.M, el = $('bs-c'); if (!o) { el.innerHTML = '<option value="">No basket data yet</option>'; return; } const cur = el.value || 'ZN'; el.innerHTML = o.contracts.map(c => `<option value="${esc(c.code)}"${c.code === cur ? ' selected' : ''}>${esc(c.code)}: ${esc(c.name)}</option>`).join(''); this.months(); },
  months() { const o = BAS.M, c = o && o.contracts.find(x => x.code === V('bs-c')), el = $('bs-m'); if (!c) { el.innerHTML = ''; return; } const cur = el.value; el.innerHTML = c.months.map(m => `<option value="${esc(m.m)}"${m.m === cur ? ' selected' : ''}>${esc(E.fmtD(E.parseDate(m.m + '-01')).replace(/^\d+ /, ''))}</option>`).join(''); this.fill(); },
  fill() { const f = (D.futPx || {})[V('bs-c') + '|' + V('bs-m')]; $('bs-f').value = f ? String(f.px) : ''; },
  run() { const o = BAS.M; if (!o) { $('bs-msg').textContent = 'Basket data has not loaded. It comes with the page and is refreshed by the nightly job.'; $('bs-kpi').innerHTML = ''; return; }
    if (!$('bs-c').options.length || !$('bs-c').value) this.opts();
    const F = bParse($('bs-f').value), rp = bRepo(), k = bCalc(V('bs-c'), V('bs-m'), F, rp.r); if (!k) return; const has = isFinite(F);
    if (!k.rows.length) { $('bs-msg').textContent = 'No deliverable notes or bonds found for this month in the price file.'; $('bs-t').innerHTML = ''; return; }
    const ctd = k.ctd; $('bs-kpi').innerHTML = [kpi('Cheapest to deliver', `${ctd.cpn}% ${E.fmtD(E.parseDate(ctd.mat))}`, '', has ? 'highest implied repo' : 'lowest forward price ÷ factor'), kpi('Theoretical futures', b32(k.theo), '', `${k.theo.toFixed(4)}, no delivery option`),
      has ? kpi('CTD implied repo', ctd.irr.toFixed(2) + '%', ctd.irr > rp.r ? 'n' : 'm', `vs repo ${rp.r.toFixed(2)}% (${esc(rp.src)})`) : kpi('Repo used', rp.r.toFixed(2) + '%', '', esc(rp.src)), has ? kpi('CTD net basis', ctd.net32.toFixed(1) + '/32', '', 'forward price minus invoice price') : kpi('Futures price', '—', '', 'type it above'),
      kpi('Futures DV01', short(k.futDv01, 'USD'), '', 'per contract, via the CTD')].join('');
    $('bs-msg').innerHTML = has ? `Futures at ${esc(b32(F))} (${F.toFixed(4)}) against theoretical ${esc(b32(k.theo))}: the market is ${F > k.theo ? 'above' : 'below'} the no-option fair value by ${Math.abs((F - k.theo) * 32).toFixed(1)}/32. ${ctd.irr > rp.r ? 'Implied repo above repo: buying the CTD and selling futures (long the basis) earns more than financing costs, before the delivery option.' : 'Implied repo below repo: the futures are cheap to the CTD; short basis (sell the bond, buy futures) is the carry-positive side.'}` : 'Enter the futures settlement price (from CME\'s website) to see implied repo, gross and net basis.';
    const cols = ['Bond', 'Maturity', 'Price', 'Yield', 'Factor', 'Forward ÷ factor', 'Carry to delivery (/32)', ...(has ? ['Gross basis (/32)', 'Net basis (/32)', 'Implied repo'] : []), 'DV01 per 100k'];
    table('bs-t', cols, [...k.rows].sort((a, b) => has ? b.irr - a.irr : a.theo - b.theo).map(x => [`${x === ctd ? okTag('CTD') + ' ' : ''}${esc(x.cpn.toFixed(3))}% <span class="note">${esc(x.cus)}</span>`, esc(E.fmtD(E.parseDate(x.mat))), esc(b32(x.P)), x.y.toFixed(3) + '%', x.cf.toFixed(4), x.theo.toFixed(4), x.carry32.toFixed(1),
      ...(has ? [x.gross32.toFixed(1), x.net32.toFixed(1), `<span class="${x.irr > rp.r ? 'pn' : 'pm'}">${x.irr.toFixed(2)}%</span>`] : []), short(x.dv01 * 1000, 'USD')]), 'stack');
    $('bs-fn').textContent = `Prices: TreasuryDirect FedInvest end of day ${o.pxDate}; settlement ${E.iso(k.s)}; delivery assumed on ${E.iso(k.D)} (last business day of the month; 2-, 3- and 5-year contracts can deliver into the first days of the next month). Weekends only, no holiday calendar. Deliverable grades and conversion factors follow CME Group's published rules; the theoretical price ignores the short's delivery options, so real futures usually trade a little below it.`;
    try { BAS.sum = bSummary(); } catch (e) { /* skip */ } }
};
async function bInit() { if (location.protocol !== 'file:') try { const r = await fetch('data/ust_basket.json', { cache: 'no-cache' }); if (r.ok) { const o = await r.json(); if (bOk(o)) BAS.file = o; } } catch (e) { /* offline copy */ }
  bMerge(); dirty.add('basis'); if (ACTIVE === 'basis') { M.basis.opts(); runMod('basis'); }
  if (!window.claude || typeof window.claude.use !== 'function') return; let db = null; try { db = await window.claude.use('db'); } catch (e) { db = null; } if (!db) return;
  try { db.collection('ustb').onSnapshot(q => { const runs = []; q.docs.forEach(x => { const o = x.data(); if (bOk(o)) runs.push(o); }); BAS.runs = runs; bMerge(); dirty.add('basis'); if (ACTIVE === 'basis') { M.basis.opts(); runMod('basis'); } }, () => {}); } catch (e) { /* no db */ } }
setTimeout(bInit, 1700);

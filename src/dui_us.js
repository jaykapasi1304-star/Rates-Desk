/* ---------- US live: a separate, automated US market section. FRED data arrive three times each weekday from a scheduled
   cloud task (usfred/r… documents); the page merges them with the bundled history and keeps the history compact itself. ---------- */
const USF = { file: null, dbBase: null, runs: [], bad: [], status: 'loading', err: null, M: null, db: null, compacting: false, svh: null, svhKey: '' };
const US_TABS = ['us', 'ustsy', 'usfund', 'usinfl', 'usdata'];
const UST = [['DGS1MO', '1M', 1 / 12], ['DGS3MO', '3M', 0.25], ['DGS6MO', '6M', 0.5], ['DGS1', '1Y', 1], ['DGS2', '2Y', 2], ['DGS3', '3Y', 3], ['DGS5', '5Y', 5], ['DGS7', '7Y', 7], ['DGS10', '10Y', 10], ['DGS20', '20Y', 20], ['DGS30', '30Y', 30]];
const USNAME = { SOFR: 'SOFR', EFFR: 'Effective fed funds', OBFR: 'Overnight bank funding', IORB: 'Interest on reserves (IORB)', RRPONTSYAWARD: 'Overnight reverse repo rate', DFEDTARU: 'Fed target, top', DFEDTARL: 'Fed target, bottom', SOFR30DAYAVG: 'SOFR 30-day average', SOFR90DAYAVG: 'SOFR 90-day average', RRPONTSYD: 'Overnight reverse repo usage ($bn)', DTB3: '3-month bill', DTB6: '6-month bill', DFII5: '5Y real (TIPS)', DFII10: '10Y real (TIPS)', DFII30: '30Y real (TIPS)', T5YIE: '5Y breakeven', T10YIE: '10Y breakeven', T5YIFR: '5y5y forward inflation', BAMLC0A0CM: 'IG corporate spread', BAMLH0A0HYM2: 'High-yield spread', VIXCLS: 'VIX' };
const usCk = o => { let s = 0, n = 0; Object.values(o.g || {}).forEach(g => Object.values(g.s || {}).forEach(a => a.forEach(v => { if (v !== null && v !== undefined) { s += Math.round(v * 1e4); n++; } }))); return { s, n }; };
const usOk = o => { if (!o || o.kind !== 'usfred' || !o.g || !o.g.d) return false; if (!o.ck) return true; const c = usCk(o); return c.s === o.ck.s && c.n === o.ck.n; };
function usMerge() {
  const docs = [USF.file, USF.dbBase, ...USF.runs].filter(Boolean), M = { g: {}, at: null, asOf: null, err: [] };
  for (const gk of ['d', 'w', 'm', 'q']) { const byDate = new Map(), ids = new Set();
    docs.forEach(o => { const g = o.g[gk]; if (!g) return; Object.keys(g.s).forEach(i => ids.add(i)); g.d.forEach((d, k) => { let row = byDate.get(d); if (!row) byDate.set(d, row = {}); for (const i in g.s) { const v = g.s[i][k]; if (v !== null && v !== undefined) row[i] = v; } }); });
    let dates = [...byDate.keys()].sort(); if (gk === 'd') dates = dates.slice(-800);
    M.g[gk] = { d: dates, s: Object.fromEntries([...ids].map(i => [i, dates.map(d => byDate.get(d)[i] ?? null)])) }; }
  docs.forEach(o => { if (!M.at || o.at > M.at) { M.at = o.at; M.err = o.err || []; } });
  const d10 = M.g.d.s.DGS10 || []; for (let k = d10.length - 1; k >= 0; k--) if (d10[k] !== null) { M.asOf = M.g.d.d[k]; break; }
  USF.M = M; USF.status = docs.length ? 'ok' : USF.status; US_TABS.forEach(k => dirty.add(k)); if (US_TABS.includes(ACTIVE)) runMod(ACTIVE); }
/* the owner's page folds stored runs into one history document, so the collection stays small; others only read */
async function usCompact() { if (USF.compacting || !USF.db || USF.runs.length < 12 || !USF.M) return; USF.compacting = true;
  try { const M = USF.M, o = { v: 1, kind: 'usfred', at: M.at, asOf: M.asOf, src: 'FRED public download, merged on the page', g: M.g, err: [] }; o.ck = usCk(o);
    if (JSON.stringify(o).length > 240000) { o.g.d = { d: o.g.d.d.slice(-600), s: Object.fromEntries(Object.entries(o.g.d.s).map(([k, a]) => [k, a.slice(-600)])) }; o.ck = usCk(o); }
    await USF.db.doc('usfred/base').set(o); for (const r of USF.runs.slice()) { if (r._id && r.at <= o.at) await USF.db.doc('usfred/' + r._id).delete(); } }
  catch (e) { /* a viewer who is not the owner cannot write: nothing to do */ } finally { USF.compacting = false; } }
async function usInit() {
  if (location.protocol !== 'file:') try { const r = await fetch('data/usfred_base.json', { cache: 'no-cache' }); if (r.ok) { const o = await r.json(); if (usOk(o)) USF.file = o; } } catch (e) { /* offline copy: no bundled file */ }
  usMerge();
  if (!window.claude || typeof window.claude.use !== 'function') { USF.status = USF.file ? 'file' : 'none'; usMerge(); return; }
  let db = null; try { db = await window.claude.use('db'); } catch (e) { db = null; } if (!db) { USF.status = USF.file ? 'file' : 'none'; usMerge(); return; }
  USF.db = db;
  try { db.collection('usfred').onSnapshot(q => { const base = [], runs = [], bad = [];
      q.docs.forEach(x => { const o = x.data(); if (!usOk(o)) { bad.push(x.id); return; } o._id = x.id; if (x.id === 'base') base.push(o); else runs.push(o); });
      USF.dbBase = base[0] || null; USF.runs = runs.sort((a, b) => (a.at < b.at ? -1 : 1)); USF.bad = bad; USF.status = 'live'; usMerge(); usCompact(); },
    e => { USF.status = 'error'; USF.err = (e && e.code) || 'error'; usMerge(); }); }
  catch (e) { USF.status = 'error'; USF.err = e.message; usMerge(); } }
setTimeout(usInit, 1500);

/* ---------- series helpers ---------- */
const usPts = (gk, id) => { const g = USF.M && USF.M.g[gk]; if (!g || !g.s[id]) return []; const out = []; g.d.forEach((d, k) => { const v = g.s[id][k]; if (v !== null && v !== undefined) out.push([d, v]); }); return out; };
const usLast = (gk, id, back = 0) => { const p = usPts(gk, id); return p.length > back ? { d: p[p.length - 1 - back][0], v: p[p.length - 1 - back][1] } : null; };
const usAt = (gk, id, iso) => { const p = usPts(gk, id); let r = null; for (const x of p) { if (x[0] <= iso) r = x; else break; } return r ? r[1] : NaN; };
const usAgo = (iso, days) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - days); return t.toISOString().slice(0, 10); };
const usFmtD = iso => iso ? E.fmtD(E.parseDate(iso)) : '—';
const usPctile = (pts, v) => { const w = pts.slice(-252).map(x => x[1]); return w.length ? w.filter(x => x <= v).length / w.length : NaN; };
const usSpread = (a, b, k = 1) => { const A = new Map(usPts('d', a)), out = []; usPts('d', b).forEach(([d, v]) => { if (A.has(d)) out.push([d, (v - A.get(d)) * 100 * k]); }); return out; }; // bp, b − a
const usFly = (a, b, c) => { const A = new Map(usPts('d', a)), C = new Map(usPts('d', c)), out = []; usPts('d', b).forEach(([d, v]) => { if (A.has(d) && C.has(d)) out.push([d, (2 * v - A.get(d) - C.get(d)) * 100]); }); return out; };
const usChart = (el, series, o = {}) => plot(el, { series: series.map(s => ({ pts: s.pts.map(([d, v]) => [E.parseDate(d), v]), c: s.c, main: s.main, dash: s.dash })), xf: x => E.fmtD(x).replace(/ \d{4}$/, ''), yf: o.yf || (y => y.toFixed(2)), label: o.label || '' });
const usNote = () => { const M = USF.M; if (!M) return 'Loading FRED data…';
  return `FRED data through ${usFmtD(M.asOf)}; last download ${M.at ? istStamp(M.at) : '—'}${USF.status === 'live' ? ' (updates arrive by themselves)' : USF.status === 'file' ? ' (bundled history; live updates need the Claude link)' : ''}.`; };

/* ---------- Overview ---------- */
M.us = {
  title: 'US live',
  init() { /* data arrive by themselves */ },
  html: () => `<div class="head2"><div><h2>US market, live from FRED</h2><p class="lede">A separate, automated view of the US market: Treasury yields, funding rates, inflation pricing, credit and the main data releases, downloaded from the St. Louis Fed's FRED three times each weekday. Nothing here changes the desk's own curves or book.</p></div><div class="kpis" id="us-kpi"></div></div>
  <p class="note" id="us-st"></p>
  <div class="grid"><div><h3>Treasury curve: today, a week and a month ago</h3><div class="fig sm" id="us-cf"></div><div class="legend" id="us-cl"></div></div><div><h3>What stands out</h3><ul class="tl" id="us-sg"></ul></div></div>
  <h3>Moves</h3><div class="scroll"><table id="us-mv"></table></div><p class="note">Changes in bp (VIX in points); percentile is where today sits in the last year of daily values.</p>
  <h3>Feed</h3><div class="scroll"><table class="stack" id="us-fd"></table></div><p class="note" id="us-fn"></p>`,
  run() { const M = USF.M; $('us-st').textContent = usNote(); if (!M || !M.asOf) { $('us-kpi').innerHTML = kpi('FRED data', USF.status === 'loading' ? 'loading' : 'none yet'); return; }
    const L = id => usLast('d', id), ch = (id, days, k = 100) => { const l = L(id); return l ? (l.v - usAt('d', id, usAgo(l.d, days))) * k : NaN; };
    const s210 = usSpread('DGS2', 'DGS10'), sfr = L('SOFR'), io = L('IORB'), be = L('T10YIE'), hy = L('BAMLH0A0HYM2'), vx = L('VIXCLS'), t10 = L('DGS10');
    $('us-kpi').innerHTML = [kpi('10Y Treasury', t10 ? t10.v.toFixed(2) + '%' : '—', '', `${sBp(ch('DGS10', 1), 0)} on the day`), kpi('2s10s', s210.length ? s210[s210.length - 1][1].toFixed(0) + ' bp' : '—', '', s210.length > 22 ? `${sBp(s210[s210.length - 1][1] - s210[s210.length - 23][1], 0)} in a month` : ''),
      kpi('SOFR − IORB', sfr && io ? sBp((sfr.v - usAt('d', 'IORB', sfr.d)) * 100, 0) : '—', sfr && io && sfr.v - usAt('d', 'IORB', sfr.d) > 0.05 ? 'm' : '', sfr ? `SOFR ${sfr.v.toFixed(2)}% on ${usFmtD(sfr.d)}` : ''), kpi('10Y breakeven', be ? be.v.toFixed(2) + '%' : '—', '', `${sBp(ch('T10YIE', 21), 0)} in a month`),
      kpi('High-yield spread', hy ? (hy.v * 100).toFixed(0) + ' bp' : '—', '', `${sBp(ch('BAMLH0A0HYM2', 21), 0)} in a month`), kpi('VIX', vx ? vx.v.toFixed(1) : '—', '', `${ch('VIXCLS', 5, 1) >= 0 ? '+' : '−'}${Math.abs(ch('VIXCLS', 5, 1)).toFixed(1)} in a week`)].join('');
    const curve = iso => UST.map(([id, , y]) => [y, usAt('d', id, iso)]).filter(p => isFinite(p[1]));
    plot($('us-cf'), { series: [{ pts: curve(M.asOf), c: 'var(--pr)', main: true }, { pts: curve(usAgo(M.asOf, 7)), c: 'var(--ca)', dash: true }, { pts: curve(usAgo(M.asOf, 30)), c: 'var(--mu, #8a8f98)', dash: true }], xf: t => t >= 1 ? t + 'y' : Math.round(t * 12) + 'm', yf: y => y.toFixed(2) + '%', xl: 'maturity', label: 'par yield' });
    legend('us-cl', [[usFmtD(M.asOf), 'var(--pr)'], ['a week before', 'var(--ca)', true], ['a month before', 'var(--mu, #8a8f98)', true]]);
    const rows = [...UST.map(([id, lab]) => [id, lab + ' Treasury', 100]), ['SOFR', 'SOFR', 100], ['EFFR', 'Effective fed funds', 100], ['DFII10', '10Y real yield', 100], ['T10YIE', '10Y breakeven', 100], ['T5YIFR', '5y5y inflation', 100], ['BAMLC0A0CM', 'IG spread', 100], ['BAMLH0A0HYM2', 'HY spread', 100], ['VIXCLS', 'VIX', 1]];
    table('us-mv', ['Series', 'Level', 'Day', 'Week', 'Month', 'Pctile'], rows.map(([id, lab, k]) => { const l = L(id); if (!l) return [lab, '—', '', '', '', ''];
      const f = x => isFinite(x) ? `<span class="${sgnCls(x)}">${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(k === 1 ? 1 : 0)}</span>` : '—', pc = usPctile(usPts('d', id), l.v);
      return [lab, k === 1 ? l.v.toFixed(2) : l.v.toFixed(2) + '%', f(ch(id, 1, k)), f(ch(id, 7, k)), f(ch(id, 30, k)), isFinite(pc) ? Math.round(pc * 100) + 'th' : '—']; }), '');
    const sg = usSignals(); $('us-sg').innerHTML = sg.length ? sg.map(s => `<li><span>${esc(s.what)}</span><small>${esc(s.why)}</small></li>`).join('') : '<li><span>Nothing unusual</span><small>no move beyond two standard deviations of its last year</small></li>';
    const grp = { d: 'Daily rates and spreads', w: 'Weekly (Fed balance sheet, claims)', m: 'Monthly data', q: 'GDP (quarterly)' };
    table('us-fd', ['Data', 'Series', 'Latest observation'], Object.entries(grp).map(([g, lab]) => { const G = M.g[g]; return [lab, String(Object.keys(G ? G.s : {}).length), G && G.d.length ? usFmtD(G.d[G.d.length - 1]) : '—']; }), 'stack');
    $('us-fn').textContent = `Runs: 19:37 and 21:37 IST Monday to Friday (after the 8:30 and 10:00 New York releases) and 04:07 IST Tuesday to Saturday (after FRED posts the day's Treasury yields). ${USF.runs.length} recent run${USF.runs.length === 1 ? '' : 's'} stored${USF.bad.length ? `; ${USF.bad.length} rejected because the checksum did not match` : ''}${M.err && M.err.length ? `; last run reported: ${M.err.join('; ')}` : ''}. FRED publishes SOFR about 8:00 New York time and Treasury yields the following afternoon, so the latest values trail by a day. Source: Federal Reserve Bank of St. Louis, FRED.`; }
};
function usSignals() { const out = [], add = (what, why, z) => out.push({ what, why, z: Math.abs(z) });
  const zf = pts => { const s = seriesZ(pts.map(p => p[1]), 252); return s; };
  [['2s10s', usSpread('DGS2', 'DGS10')], ['5s30s', usSpread('DGS5', 'DGS30')], ['3m10y', usSpread('DGS3MO', 'DGS10')], ['2s5s10s fly', usFly('DGS2', 'DGS5', 'DGS10')]].forEach(([n, p]) => { const s = zf(p); if (s && Math.abs(s.z) >= 2) add(`${n} ${s.z > 0 ? 'unusually steep' : 'unusually flat'}`, `${s.now.toFixed(0)} bp, z ${s.z.toFixed(1)} against its last year`, s.z); });
  const sf = usPts('d', 'SOFR'), io = new Map(usPts('d', 'IORB')), sp = sf.filter(([d]) => io.has(d)).map(([d, v]) => [d, (v - io.get(d)) * 100]); if (sp.length) { const v = sp[sp.length - 1][1]; if (v >= 5) add('Repo pressure: SOFR above interest on reserves', `${v.toFixed(0)} bp on ${usFmtD(sp[sp.length - 1][0])}`, v / 5); }
  [['T10YIE', '10Y breakeven'], ['BAMLH0A0HYM2', 'High-yield spread'], ['DFII10', '10Y real yield'], ['VIXCLS', 'VIX']].forEach(([id, n]) => { const p = usPts('d', id), ch = []; for (let k = 21; k < p.length; k++) ch.push([p[k][0], p[k][1] - p[k - 21][1]]); const s = zf(ch); if (s && Math.abs(s.z) >= 2) add(`${n}: unusual one-month move`, `${s.now >= 0 ? '+' : '−'}${Math.abs(s.now * (id === 'VIXCLS' ? 1 : 100)).toFixed(0)}${id === 'VIXCLS' ? ' points' : ' bp'} in a month, z ${s.z.toFixed(1)}`, s.z); });
  const H = USF.svh; if (H && H.rows) H.rows.forEach(r => { if (Math.abs(r.s.z) >= 2) add(`${r.col} Treasury ${r.s.z > 0 ? 'cheap' : 'rich'} to the fitted curve`, `residual ${sBp(r.s.now, 1)}, z ${r.s.z.toFixed(1)}`, r.s.z); });
  return out.sort((a, b) => b.z - a.z).slice(0, 8); }

/* ---------- Treasury curve ---------- */
M.ustsy = {
  title: 'Treasury curve',
  init() { /* data arrive by themselves */ },
  html: () => `<div class="head2"><div><h2>Treasury curve</h2><p class="lede">FRED's constant-maturity par yields, fitted each day with a Svensson curve. Residuals show which maturities are rich or cheap, and their history shows whether that is unusual.</p></div><div class="kpis" id="ut-kpi"></div></div>
  <p class="note" id="ut-st"></p>
  <div class="grid"><div><div class="fig sm" id="ut-f"></div><div class="legend" id="ut-l"></div></div><div><h3>Rich and cheap today</h3><div class="scroll"><table class="stack" id="ut-r"></table></div></div></div>
  <h3>Spreads and butterflies</h3><div class="scroll"><table class="stack" id="ut-s"></table></div>
  <div class="grid"><div><h3>2s10s and 5s30s, two years</h3><div class="fig sm" id="ut-h"></div><div class="legend" id="ut-hl"></div></div><div><h3>What moves the curve (daily changes, one year)</h3><div class="scroll"><table class="stack" id="ut-p"></table></div></div></div>`,
  run() { const M = USF.M; $('ut-st').textContent = usNote(); if (!M || !M.asOf) return;
    const pts = UST.map(([id, lab, T]) => ({ T, tenor: lab, y: usAt('d', id, M.asOf) / 100 })).filter(p => isFinite(p.y)), fit = MDL.sv.fit(pts, 2), xs = Array.from({ length: 60 }, (_, i) => 1 / 12 + i * (30 - 1 / 12) / 59);
    plot($('ut-f'), { series: [{ pts: xs.map(x => [x, MDL.sv.par(fit.p, x, 2) * 100]), c: 'var(--pr)', main: true }, { pts: pts.map(p => [p.T, p.y * 100]), c: 'var(--ca)', dots: true }], xf: t => t >= 1 ? t + 'y' : Math.round(t * 12) + 'm', yf: y => y.toFixed(2) + '%', xl: 'maturity', label: 'par yield' });
    legend('ut-l', [['Svensson fit', 'var(--pr)'], [`FRED par yields, ${usFmtD(M.asOf)}`, 'var(--ca)', true]]);
    const H = USF.svh && USF.svhKey === M.asOf ? USF.svh : null, z = H ? Object.fromEntries(H.rows.map(r => [r.col, r.s])) : {};
    table('ut-r', ['Tenor', 'Yield', 'Fitted', 'Residual', 'z-score', 'Half-life'], fit.rows.map((r, i) => { const s = z[pts[i].tenor]; return [pts[i].tenor, pct(r.y), pct(r.fit), sBp(r.residBp, 1), s && isFinite(s.z) ? s.z.toFixed(2) : H ? '—' : '…', s && isFinite(s.hl) ? s.hl.toFixed(0) + ' days' : '']; }), 'stack');
    if (!H && !USF.svhRun) { USF.svhRun = true; const d = M.g.d, idx = UST.map(([id]) => id), keep = d.d.map((x, k) => k).filter(k => idx.filter(i => d.s[i][k] !== null).length >= 8).slice(-320);
      MW.call('svHist', { T: UST.map(x => x[2]), rows: keep.map(k => idx.map(i => d.s[i][k] ?? NaN)), f: 2 }).then(res => { USF.svh = { rows: UST.map(([, lab], j) => ({ col: lab, s: seriesZ(res.map(r => r ? r[j] : NaN)) })).filter(r => r.s) }; USF.svhKey = M.asOf; USF.svhRun = false; dirty.add('us'); if (ACTIVE === 'ustsy' || ACTIVE === 'us') runMod(ACTIVE); }).catch(() => { USF.svhRun = false; }); }
    const sp = [['2s10s', usSpread('DGS2', 'DGS10')], ['5s30s', usSpread('DGS5', 'DGS30')], ['3m10y', usSpread('DGS3MO', 'DGS10')], ['2s5s', usSpread('DGS2', 'DGS5')], ['10s30s', usSpread('DGS10', 'DGS30')], ['2s5s10s fly', usFly('DGS2', 'DGS5', 'DGS10')], ['5s10s30s fly', usFly('DGS5', 'DGS10', 'DGS30')]];
    table('ut-s', ['Spread', 'Today', '1 month', 'Percentile, 1 year', 'z-score', 'Half-life'], sp.map(([n, p]) => { if (!p.length) return [n, '—', '', '', '', '']; const s = seriesZ(p.map(x => x[1]), 252), now = p[p.length - 1][1], m1 = p.length > 21 ? now - p[p.length - 22][1] : NaN;
      return [n, now.toFixed(1) + ' bp', sBp(m1, 1), Math.round(usPctile(p, now) * 100) + 'th', s ? s.z.toFixed(2) : '—', s && isFinite(s.hl) ? s.hl.toFixed(0) + ' days' : '—']; }), 'stack');
    usChart($('ut-h'), [{ pts: usSpread('DGS2', 'DGS10'), c: 'var(--pr)', main: true }, { pts: usSpread('DGS5', 'DGS30'), c: 'var(--ca)', dash: true }], { yf: y => y.toFixed(0) + ' bp', label: 'bp' }); legend('ut-hl', [['2s10s', 'var(--pr)'], ['5s30s', 'var(--ca)', true]]);
    const d = M.g.d, ids = ['DGS3MO', 'DGS2', 'DGS5', 'DGS10', 'DGS30'], X = d.d.map((x, k) => ids.map(i => d.s[i][k])).filter(r => r.every(v => v !== null)).slice(-253), dX = X.slice(1).map((r, k) => r.map((v, j) => (v - X[k][j]) * 100));
    if (dX.length > 60) { const mu = ids.map((_, j) => dX.reduce((s, r) => s + r[j], 0) / dX.length), C = ids.map((_, a) => ids.map((_, b) => dX.reduce((s, r) => s + (r[a] - mu[a]) * (r[b] - mu[b]), 0) / (dX.length - 1))), eg = MDL.jacobiEig(C), tot = eg.values.reduce((s, v) => s + Math.max(v, 0), 0);
      table('ut-p', ['Factor', 'Share of variance', 'Daily size (1 sd)', ...ids.map(i => UST.find(x => x[0] === i)[1])], eg.vectors.slice(0, 3).map((v, k) => { const sg = v.reduce((s, x) => s + x, 0) < 0 ? -1 : 1; return [['Level', 'Slope', 'Curvature'][k], (Math.max(eg.values[k], 0) / tot * 100).toFixed(1) + '%', Math.sqrt(Math.max(eg.values[k], 0)).toFixed(1) + ' bp', ...v.map(x => (x * sg).toFixed(2))]; }), 'stack');
      const kp = (eg.values[0] / tot * 100).toFixed(0); $('ut-kpi').innerHTML = [kpi('Data through', usFmtD(M.asOf)), kpi('Fit error', Math.sqrt(fit.rows.reduce((s, r) => s + r.residBp ** 2, 0) / fit.rows.length).toFixed(1) + ' bp', '', 'RMS over 11 tenors'), kpi('Level share', kp + '%', '', 'of daily variance, one year')].join(''); } }
};

/* ---------- Funding and policy ---------- */
M.usfund = {
  title: 'Funding and liquidity',
  init() { /* data arrive by themselves */ },
  html: () => `<div class="head2"><div><h2>Funding and liquidity</h2><p class="lede">Where overnight money trades against the Fed's administered rates, and how much liquidity the system holds. SOFR above interest on reserves means repo is tight; heavy use of the reverse repo facility means cash is plentiful.</p></div><div class="kpis" id="uf-kpi"></div></div>
  <p class="note" id="uf-st"></p><div class="fig sm" id="uf-f"></div><div class="legend" id="uf-l"></div>
  <div class="two"><div><h3>Overnight and term rates</h3><div class="scroll"><table class="stack" id="uf-t"></table></div></div><div><h3>Fed balance sheet and liquidity</h3><div class="scroll"><table class="stack" id="uf-b"></table></div></div></div>`,
  run() { const M = USF.M; $('uf-st').textContent = usNote(); if (!M || !M.asOf) return; const L = id => usLast('d', id);
    const tu = L('DFEDTARU'), tl = L('DFEDTARL'), sf = L('SOFR'), ef = L('EFFR'), io = L('IORB'), rr = L('RRPONTSYAWARD');
    $('uf-kpi').innerHTML = [kpi('Fed target range', tu && tl ? `${tl.v.toFixed(2)}–${tu.v.toFixed(2)}%` : '—'), kpi('IORB', io ? io.v.toFixed(2) + '%' : '—', '', rr ? `reverse repo ${rr.v.toFixed(2)}%` : ''), kpi('SOFR', sf ? sf.v.toFixed(2) + '%' : '—', '', sf ? usFmtD(sf.d) : ''), kpi('Effective fed funds', ef ? ef.v.toFixed(2) + '%' : '—', '', ef ? usFmtD(ef.d) : '')].join('');
    const six = usAgo(M.asOf, 183), tail = id => usPts('d', id).filter(p => p[0] >= six);
    usChart($('uf-f'), [{ pts: tail('SOFR'), c: 'var(--pr)', main: true }, { pts: tail('EFFR'), c: 'var(--ca)' }, { pts: tail('IORB'), c: '#8a8f98', dash: true }, { pts: tail('DFEDTARU'), c: '#b8bcc4', dash: true }, { pts: tail('DFEDTARL'), c: '#b8bcc4', dash: true }], { yf: y => y.toFixed(2) + '%', label: '%' });
    legend('uf-l', [['SOFR', 'var(--pr)'], ['Effective fed funds', 'var(--ca)'], ['IORB', '#8a8f98', true], ['Target range', '#b8bcc4', true]]);
    const row = (id, k = 100) => { const l = L(id); if (!l) return [USNAME[id] || id, '—', '', '']; const w = usAt('d', id, usAgo(l.d, 7)), m = usAt('d', id, usAgo(l.d, 30)); return [USNAME[id] || id, k === 100 ? l.v.toFixed(2) + '%' : l.v.toFixed(0), sBp((l.v - w) * k, 0).replace(' bp', k === 100 ? ' bp' : ''), sBp((l.v - m) * k, 0).replace(' bp', k === 100 ? ' bp' : '')]; };
    const spr = (a, b, lab) => { const A = new Map(usPts('d', a)), p = usPts('d', b).filter(([d]) => A.has(d)).map(([d, v]) => [d, (v - A.get(d)) * 100]); if (!p.length) return [lab, '—', '', '']; const n = p[p.length - 1][1], s = seriesZ(p.map(x => x[1]), 252); return [lab, n.toFixed(0) + ' bp', s ? 'z ' + s.z.toFixed(1) : '', 'percentile ' + Math.round(usPctile(p, n) * 100) + 'th']; };
    table('uf-t', ['Rate', 'Latest', 'Week', 'Month'], [...['SOFR', 'EFFR', 'OBFR', 'IORB', 'RRPONTSYAWARD', 'SOFR30DAYAVG', 'SOFR90DAYAVG', 'DTB3', 'DTB6'].map(id => row(id)), spr('IORB', 'SOFR', 'SOFR − IORB'), spr('EFFR', 'SOFR', 'SOFR − effective fed funds'), spr('SOFR90DAYAVG', 'DTB3', '3-month bill − SOFR 90-day average')], 'stack');
    const wk = (id, lab, div, u, dp = 2) => { const p = usPts('w', id); if (!p.length) return [lab, '—', '', '', '']; const n = p[p.length - 1], a4 = p.length > 4 ? p[p.length - 5][1] : NaN, a52 = p.length > 52 ? p[p.length - 53][1] : NaN, f = x => `${x < 0 ? '−' : ''}${Math.abs(x / div).toFixed(dp)}${u}`; return [lab, f(n[1]), f(n[1] - a4), f(n[1] - a52), usFmtD(n[0])]; };
    const rrp = L('RRPONTSYD');
    table('uf-b', ['Item', 'Latest', '4 weeks', '52 weeks', 'As of'], [wk('WALCL', 'Fed total assets', 1e6, ' tn'), wk('WRESBAL', 'Bank reserves', 1e6, ' tn'), wk('WTREGEN', 'Treasury General Account', 1e6, ' tn'), rrp ? ['Reverse repo usage', rrp.v.toFixed(1) + ' bn', '', '', usFmtD(rrp.d)] : ['Reverse repo usage', '—', '', '', ''], wk('ICSA', 'Initial jobless claims', 1e3, 'k', 0)], 'stack'); }
};

/* ---------- Inflation and real yields ---------- */
const usMo = (id, fn) => { const p = usPts('m', id); return p.map((x, k) => [x[0], fn(p, k)]).filter(x => isFinite(x[1])); };
const yoy = (p, k) => k >= 12 ? (p[k][1] / p[k - 12][1] - 1) * 100 : NaN, mom = (p, k) => k >= 1 ? (p[k][1] / p[k - 1][1] - 1) * 100 : NaN, ann3 = (p, k) => k >= 3 ? (Math.pow(p[k][1] / p[k - 3][1], 4) - 1) * 100 : NaN;
M.usinfl = {
  title: 'Inflation and real yields',
  init() { /* data arrive by themselves */ },
  html: () => `<div class="head2"><div><h2>Inflation and real yields</h2><p class="lede">What the market prices for inflation (TIPS breakevens and the 5y5y forward) next to what inflation has done (CPI and PCE). A nominal yield is a real yield plus a breakeven.</p></div><div class="kpis" id="ui-kpi"></div></div>
  <p class="note" id="ui-st"></p><div class="grid"><div><h3>Breakevens and 5y5y, one year</h3><div class="fig sm" id="ui-f"></div><div class="legend" id="ui-l"></div></div><div><h3>Real yields</h3><div class="scroll"><table class="stack" id="ui-r"></table></div></div></div>
  <h3>Realised inflation</h3><div class="scroll"><table class="stack" id="ui-c"></table></div>`,
  run() { const M = USF.M; $('ui-st').textContent = usNote(); if (!M || !M.asOf) return; const L = id => usLast('d', id), m1 = id => { const l = L(id); return l ? (l.v - usAt('d', id, usAgo(l.d, 30))) * 100 : NaN; };
    $('ui-kpi').innerHTML = [['DFII10', '10Y real yield'], ['T10YIE', '10Y breakeven'], ['T5YIE', '5Y breakeven'], ['T5YIFR', '5y5y forward']].map(([id, lab]) => { const l = L(id); return kpi(lab, l ? l.v.toFixed(2) + '%' : '—', '', `${sBp(m1(id), 0)} in a month`); }).join('');
    const yr = usAgo(M.asOf, 365), tail = id => usPts('d', id).filter(p => p[0] >= yr);
    usChart($('ui-f'), [{ pts: tail('T5YIE'), c: 'var(--pr)', main: true }, { pts: tail('T10YIE'), c: 'var(--ca)' }, { pts: tail('T5YIFR'), c: '#8a8f98', dash: true }], { yf: y => y.toFixed(2) + '%', label: '%' }); legend('ui-l', [['5Y breakeven', 'var(--pr)'], ['10Y breakeven', 'var(--ca)'], ['5y5y forward', '#8a8f98', true]]);
    table('ui-r', ['Maturity', 'Real yield', 'Nominal', 'Breakeven', 'Real, 1 month'], [['5Y', 'DFII5', 'DGS5', 'T5YIE'], ['10Y', 'DFII10', 'DGS10', 'T10YIE'], ['30Y', 'DFII30', 'DGS30', null]].map(([t, r, n, b]) => { const rv = L(r), nv = L(n); return [t, rv ? rv.v.toFixed(2) + '%' : '—', nv ? nv.v.toFixed(2) + '%' : '—', b && L(b) ? L(b).v.toFixed(2) + '%' : rv && nv ? (nv.v - rv.v).toFixed(2) + '% (nominal − real)' : '—', sBp(m1(r), 0)]; }), 'stack');
    const per = iso => { const d = E.parseDate(iso); return E.fmtD(d).replace(/^\d+ /, ''); };
    table('ui-c', ['Measure', 'Month', 'Month on month', '3 months, annualised', 'Year on year', 'Year on year, a year ago'], [['CPIAUCSL', 'CPI'], ['CPILFESL', 'Core CPI'], ['PCEPI', 'PCE prices'], ['PCEPILFE', 'Core PCE prices']].map(([id, lab]) => { const p = usPts('m', id), k = p.length - 1; if (k < 13) return [lab, '—', '', '', '', ''];
      return [lab, per(p[k][0]), mom(p, k).toFixed(2) + '%', ann3(p, k).toFixed(1) + '%', yoy(p, k).toFixed(1) + '%', k >= 24 ? yoy(p, k - 12).toFixed(1) + '%' : '—']; }), 'stack'); }
};

/* ---------- Data releases ---------- */
const USDATA = [['PAYEMS', 'Nonfarm payrolls', 'm', 'chg', 'K'], ['UNRATE', 'Unemployment rate', 'm', 'lvl', '%'], ['CES0500000003', 'Average hourly earnings', 'm', 'mom', '% m/m'], ['CPIAUCSL', 'CPI', 'm', 'mom', '% m/m'], ['CPILFESL', 'Core CPI', 'm', 'mom', '% m/m'], ['PCEPI', 'PCE prices', 'm', 'mom', '% m/m'], ['PCEPILFE', 'Core PCE prices', 'm', 'mom', '% m/m'],
  ['RSAFS', 'Retail sales', 'm', 'mom', '% m/m'], ['INDPRO', 'Industrial production', 'm', 'mom', '% m/m'], ['HOUST', 'Housing starts', 'm', 'lvl', 'K a year'], ['JTSJOL', 'JOLTS job openings', 'm', 'lvl', 'K'], ['UMCSENT', 'UMich consumer sentiment', 'm', 'lvl', ''], ['ICSA', 'Initial jobless claims', 'w', 'lvlk', 'K'], ['A191RL1Q225SBEA', 'Real GDP', 'q', 'lvl', '% annualised']];
const USKEY = { PAYEMS: /payroll/i, UNRATE: /unemployment rate/i, CES0500000003: /hourly earnings/i, CPIAUCSL: /^(?!.*core).*\bCPI\b/i, CPILFESL: /core CPI/i, PCEPI: /^(?!.*core).*PCE/i, PCEPILFE: /core PCE/i, RSAFS: /retail sales/i, INDPRO: /industrial production/i, HOUST: /housing starts/i, JTSJOL: /JOLTS|job openings/i, UMCSENT: /sentiment|Michigan/i, ICSA: /jobless claims|initial claims/i, A191RL1Q225SBEA: /\bGDP\b/i };
function usDataVal(id, g, how, back = 0) { const p = usPts(g, id), k = p.length - 1 - back; if (k < 1) return null; const v = how === 'chg' ? p[k][1] - p[k - 1][1] : how === 'mom' ? mom(p, k) : how === 'lvlk' ? p[k][1] / 1e3 : p[k][1]; return { d: p[k][0], v }; }
M.usdata = {
  title: 'Data releases',
  init() { /* data arrive by themselves */ },
  html: () => `<div class="head2"><div><h2>US data releases</h2><p class="lede">The latest official figures from FRED, a run after each 8:30 and 10:00 New York release, next to the consensus the nightly digest found for the next release. FRED shows revised history, so an older month may differ from what was first published.</p></div><div class="kpis" id="ud-kpi"></div></div>
  <p class="note" id="ud-st"></p><div class="scroll"><table class="stack" id="ud-t"></table></div>
  <div class="two"><div><h3>Payrolls, monthly change (K)</h3><div class="fig sm" id="ud-p"></div></div><div><h3>CPI and core CPI, month on month (%)</h3><div class="fig sm" id="ud-c"></div><div class="legend" id="ud-cl"></div></div></div>`,
  run() { const M = USF.M; $('ud-st').textContent = usNote(); if (!M || !M.asOf) return;
    const cal = (typeof FEED !== 'undefined' && FEED.latest ? FEED.latest.calendar || [] : []).filter(e => e.country === 'US' || e.ccy === 'USD'), today = E.iso(E.parseDate(new Date().toISOString().slice(0, 10)));
    const fm = (x, how, u) => x === null || !isFinite(x.v) ? '—' : how === 'chg' ? `${x.v >= 0 ? '+' : '−'}${Math.abs(x.v).toFixed(0)}K` : how === 'mom' ? `${x.v >= 0 ? '+' : '−'}${Math.abs(x.v).toFixed(2)}%` : u.startsWith('K') ? `${x.v.toFixed(0)}K` : `${x.v.toFixed(1)}${u.startsWith('%') ? '%' : ''}`;
    const per = (iso, g) => { if (!iso) return '—'; const d = E.parseDate(iso), s = E.fmtD(d); return g === 'w' ? 'week of ' + s : g === 'q' ? 'Q' + (Math.floor((+iso.slice(5, 7) - 1) / 3) + 1) + ' ' + iso.slice(0, 4) : s.replace(/^\d+ /, ''); };
    const rows = USDATA.map(([id, lab, g, how, u]) => { const a = usDataVal(id, g, how), b = usDataVal(id, g, how, 1), nx = cal.filter(e => USKEY[id] && USKEY[id].test(e.event) && e.date >= today).sort((x, y) => (x.date < y.date ? -1 : 1))[0];
      return [lab, per(a && a.d, g), fm(a, how, u), fm(b, how, u), nx ? `${E.fmtD(E.parseDate(nx.date))}${nx.timeIST ? ' ' + esc(nx.timeIST) : ''}: consensus ${esc(nx.consensus ?? '—')}` : '']; });
    table('ud-t', ['Release', 'Latest period', 'Value', 'Previous', 'Next (digest consensus, IST)'], rows, 'stack');
    const pay = usPts('m', 'PAYEMS').map((x, k, a) => k ? [x[0], x[1] - a[k - 1][1]] : null).filter(Boolean).slice(-24);
    usChart($('ud-p'), [{ pts: pay, c: 'var(--pr)', main: true }, { pts: pay.map(x => [x[0], 0]), c: '#b8bcc4', dash: true }], { yf: y => y.toFixed(0) + 'K', label: 'K' });
    const c1 = usMo('CPIAUCSL', mom).slice(-24), c2 = usMo('CPILFESL', mom).slice(-24); usChart($('ud-c'), [{ pts: c1, c: 'var(--pr)', main: true }, { pts: c2, c: 'var(--ca)', dash: true }], { yf: y => y.toFixed(1) + '%', label: '% m/m' }); legend('ud-cl', [['CPI', 'var(--pr)'], ['Core CPI', 'var(--ca)', true]]);
    const nfp = usDataVal('PAYEMS', 'm', 'chg'), ur = usDataVal('UNRATE', 'm', 'lvl'), cp = usPts('m', 'CPILFESL');
    $('ud-kpi').innerHTML = [kpi('Payrolls', fm(nfp, 'chg', 'K'), '', nfp ? per(nfp.d, 'm') : ''), kpi('Unemployment', ur ? ur.v.toFixed(1) + '%' : '—', '', ur ? per(ur.d, 'm') : ''), kpi('Core CPI, year on year', cp.length > 13 ? yoy(cp, cp.length - 1).toFixed(1) + '%' : '—', '', cp.length ? per(cp[cp.length - 1][0], 'm') : '')].join(''); }
};

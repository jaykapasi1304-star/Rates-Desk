/* ---------- Event playbook: how rates, and the book you hold today, moved around past central-bank decisions and key US data ----------
   Dates: the issuers' own published schedules (data/events.json, each type with its sources). The nightly digest only fills gaps in the
   upcoming list, never the history, so a wrong date in a summary cannot distort the statistics. Moves: daily closes, US Treasury yields
   from FRED for USD, the ECB's AAA euro area par yields for EUR, and your own locked closes for any currency once there are thirty.
   Book P&L applies today's risk by maturity bucket to each past move: what those events would have done to the positions held now.
   Vega is left out because the desk keeps no vol history. Nothing here calls Claude. */
const PB = { ev: null, eur: null, started: false, sel: 'FOMC', S: {}, memo: null };
const PBT = { // name, market, bank, plural, day label
  FOMC: ['Fed decision', 'USD', 'Fed', 'Fed decisions', 'Fed decision days'], USCPI: ['US CPI', 'USD', '', 'US CPI releases', 'US CPI days'], USNFP: ['US payrolls', 'USD', '', 'payroll reports', 'payroll days'],
  ECB: ['ECB decision', 'EUR', 'ECB', 'ECB decisions', 'ECB decision days'], BOE: ['Bank of England decision', 'GBP', 'BoE', 'Bank of England decisions', 'Bank of England decision days'], RBI: ['RBI decision', 'INR', 'RBI', 'RBI decisions', 'RBI decision days'] };
const PBTEN = ['2Y', '5Y', '10Y', '30Y'], PBALL = ['2Y', '5Y', '10Y', '30Y', '2s10s', '5s30s'];
const PBWIN = { day: 'event day', pre: 'run-up', post: 'follow-through' };
const pbD = d => { try { return E.fmtD(E.parseDate(d)); } catch (e) { return d; } }, pbDs = d => `${rsDd(d)} ${String(d).slice(2, 4)}`;
const pbList = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;

async function pbLoad() { if (PB.started) return; PB.started = true;
  const j = async u => { try { const r = await fetch(u, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [ev, eur] = await Promise.all([j('data/events.json'), j('data/eur_aaa_hist.json')]);
  if (ev && ev.kind === 'events' && ev.types) PB.ev = ev;
  if (eur && eur.kind === 'eurhist' && Array.isArray(eur.rows) && eur.rows.length > 30) { const vals = eur.rows.flatMap(r => r.slice(1));
    if (!eur.ck || (vals.length === eur.ck.n && vals.reduce((a, v) => a + Math.round(v * 1e4), 0) === eur.ck.s)) PB.eur = eur; }
  PB.S = {}; PB.memo = null; ['playbook', 'rnote'].forEach(k => dirty.add(k)); if (['playbook', 'rnote'].includes(ACTIVE)) runMod(ACTIVE);
  setTimeout(() => { try { rsWatch(); } catch (e) { /* the next pass picks it up */ } }, 50); }
const pbState = () => `${PB.ev ? PB.ev.asOf : '-'}|${PB.eur ? PB.eur.at : '-'}`;

function pbS(c) { // daily closes by tenor for one currency: { src, d: [dates], v: { tenor: Map(date -> %) } }, or null without enough history
  const key = (c === 'USD' ? String((typeof usLast === 'function' && usLast('d', 'DGS10', 0) || {}).d || '') : c === 'EUR' && PB.eur ? 'ecb' + PB.eur.at : 'eod' + Object.keys(D.eod || {}).length + ':' + (D.snaps || []).length) + '|' + (typeof HS !== 'undefined' && HS.files ? histStamp() : '');
  const hit = PB.S[c]; if (hit && hit.key === key) return hit.s; let s = null;
  try {
    if (c === 'USD') { const v = {}; PBTEN.forEach(t => { const id = rsUstId(t); v[t] = new Map(id ? usPts('d', id).filter(x => isFinite(x[1])) : []); });
      const d = [...v['10Y'].keys()].filter(x => PBTEN.every(t => v[t].has(x))).sort(); if (d.length > 30) s = { src: 'US Treasury yields (FRED daily closes)', d, v }; }
    else if (c === 'EUR' && PB.eur) { const v = {}; PB.eur.t.forEach((t, i) => { v[t] = new Map(PB.eur.rows.map(r => [r[0], r[i + 1]])); }); if (PBTEN.every(t => v[t])) s = { src: 'euro area AAA government par yields (ECB daily)', d: PB.eur.rows.map(r => r[0]).sort(), v }; }
    if (!s && typeof HS !== 'undefined' && HS.files) { const H = histSets(), hs = H[c] && (H[c].ois || H[c].govt); // official daily history (or yours) for any currency
      if (hs) { const ty = hs.t.map(R.tenY), v = {}, d = []; PBTEN.forEach(t => { v[t] = new Map(); });
        hs.rows.forEach(r => { const lv = PBTEN.map(t => R.chAt(ty, r.slice(1).map(x => (x === null ? NaN : x)), R.tenY(t))); if (lv.every(isFinite)) { d.push(r[0]); PBTEN.forEach((t, k) => v[t].set(r[0], lv[k])); } });
        if (d.length > 30) s = { src: hs.own ? `${c} rates you loaded` : `${hs.name} (${hs.src})`, d, v }; } }
    if (!s) { const ob = rsObs(c).filter(o => PBTEN.every(t => isFinite(+o.q[t]))).reverse();
      if (ob.length >= 30) { const v = {}; PBTEN.forEach(t => { v[t] = new Map(ob.map(o => [o.d, +o.q[t]])); }); s = { src: `${c} overnight-index swap closes you locked`, d: ob.map(o => o.d), v }; } }
  } catch (e) { s = null; }
  PB.S[c] = { key, s }; return s; }
const pbLev = (S, t, d) => t === '2s10s' ? S.v['10Y'].get(d) - S.v['2Y'].get(d) : t === '5s30s' ? S.v['30Y'].get(d) - S.v['5Y'].get(d) : S.v[t].get(d);
function pbMove(S, date, win) { const i = S.d.indexOf(date); if (i < 1) return null; const [a, b] = win === 'pre' ? [i - 6, i - 1] : win === 'post' ? [i, i + 5] : [i - 1, i];
  if (a < 0 || b >= S.d.length) return null; const o = { from: S.d[a], to: S.d[b] }; PBALL.forEach(t => { o[t] = (pbLev(S, t, S.d[b]) - pbLev(S, t, S.d[a])) * 100; }); return o; }
function pbDates() { const out = {}; Object.keys(PBT).forEach(k => { out[k] = ((PB.ev && PB.ev.types[k] && PB.ev.types[k].dates) || []).slice().sort(); }); return out; }
function pbUpcoming(days) { // the next events of every type, from the official schedule; the digest only adds a meeting the schedule lacks
  const dates = pbDates(), t = todayIST(), end = isoAdd(t, days), out = [];
  Object.entries(dates).forEach(([k, ds]) => ds.filter(d => d >= t && d <= end).forEach(d => out.push({ type: k, d, name: PBT[k][0], ccy: PBT[k][1], src: 'schedule' })));
  try { (feedNow().meetings || []).forEach(m => { const k = { Fed: 'FOMC', ECB: 'ECB', BoE: 'BOE', RBI: 'RBI' }[m.bank]; if (k && m.date >= t && m.date <= end && !out.some(x => x.type === k)) out.push({ type: k, d: m.date, name: PBT[k][0], ccy: PBT[k][1], src: 'digest' }); }); } catch (e) { /* no digest */ }
  return out.sort((a, b) => a.d.localeCompare(b.d)); }
function pbStat(a) { const n = a.length; if (!n) return null; const s = a.slice().sort((x, y) => x - y), m = a.reduce((x, y) => x + y, 0) / n;
  return { n, mean: m, med: n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2, abs: a.reduce((x, y) => x + Math.abs(y), 0) / n, sd: n > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1)) : NaN, up: a.filter(x => x > 0).length / n }; }
function pbBook(X, date, win) { // today's risk by bucket (USD per +1 bp) times each currency's move over the window
  const by = {}, miss = []; let tot = 0, n = 0;
  Object.entries(X.ccy).forEach(([c, o]) => { if (RSBK.reduce((a, [k]) => a + Math.abs(o.b[k] || 0), 0) < 100) return; const S = pbS(c), m = S && pbMove(S, date, win);
    if (!m) { miss.push(c); return; } const p = RSBK.reduce((a, [k, t]) => a + (o.b[k] || 0) * m[t], 0); by[c] = p; tot += p; n++; });
  return { tot, by, miss, n }; }
function pbAnalyze(type, win, X, clean) { const c = PBT[type][1], dates = pbDates(), today = todayIST(), allEv = new Set(Object.values(dates).flat());
  const own = pbS(c), S = own || pbS('USD'), rows = []; // without the event's own market, only the US spillover is shown and the book is not tested
  if (S) dates[type].filter(d => d < today).forEach(d => { const also = Object.keys(dates).filter(k => k !== type && dates[k].includes(d)); if (clean && also.length) return;
    const m = pbMove(S, d, win); if (m) rows.push({ d, m, b: X && own ? pbBook(X, d, win) : null, also }); });
  const st = Object.fromEntries(PBALL.map(t => [t, pbStat(rows.map(r => r.m[t]))]));
  let norm = null; if (S && win === 'day') { norm = {}; const i0 = Math.max(1, S.d.length - 260);
    PBALL.forEach(t => { const a = []; for (let i = i0; i < S.d.length; i++) if (!allEv.has(S.d[i])) a.push(Math.abs(pbLev(S, t, S.d[i]) - pbLev(S, t, S.d[i - 1])) * 100); norm[t] = a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN; }); }
  const bk = rows.filter(r => r.b && r.b.n), pick = f => bk.reduce((w, r) => !w || f(r.b.tot, w.b.tot) ? r : w, null);
  return { type, name: PBT[type][0], c, mk: own ? c : 'USD', own: !!own, src: S ? S.src : '', rows, st, norm, pb: pbStat(bk.map(r => r.b.tot)), worst: pick((x, y) => x < y), best: pick((x, y) => x > y),
    lost: bk.filter(r => r.b.tot < 0).length, nb: bk.length, miss: bk.length ? bk[bk.length - 1].b.miss : [], next: dates[type].find(d => d >= today) || null }; }
function pbMemo(type) { const k = `${type}|${RS.exp ? RS.exp.key : '-'}|${pbState()}|${pbS('USD') ? pbS('USD').d.length : 0}`; PB.memo = PB.memo || {}; if (!PB.memo[k]) PB.memo[k] = pbAnalyze(type, 'day', RS.exp); return PB.memo[k]; }
function pbBrief(type) { // one line for the research agenda and the nightly research
  if (!PBT[type]) return ''; const A = pbMemo(type); if (!A.rows.length || !A.own) return ''; const s2 = A.st['2Y'], s10 = A.st['10Y'], nm = A.norm || {};
  return `on the last ${A.rows.length} ${PBT[type][4]} ${A.c} yields moved ${s2.abs.toFixed(1)} bp at 2Y${isFinite(nm['2Y']) ? ` (${nm['2Y'].toFixed(1)} on other days)` : ''} and ${s10.abs.toFixed(1)} bp at 10Y${A.pb && A.worst ? `; today's book would have made a median ${short(A.pb.med, 'USD')}, worst ${short(A.worst.b.tot, 'USD')} on ${pbD(A.worst.d)}${A.miss.length ? ` (${pbList(A.miss)} risk not counted)` : ''}` : ''}`; }

M.playbook = {
  title: 'Event playbook',
  html: () => `<div class="head2"><div><h2>Event playbook</h2><p class="lede">How rates, and the book you hold today, moved around past central-bank decisions and key US data. Moves are daily closes: US Treasury yields from FRED for USD and the ECB's AAA government yields for EUR. Your book's P&L applies today's risk by maturity to each past move, so it shows what those events would have done to the positions you hold now.</p></div><div class="kpis" id="pb-kpi"></div></div>
  <h3>Coming up, next three weeks</h3><div class="scroll"><table class="stack" id="pb-up"></table></div>
  <h3>Playbook</h3><div class="row" id="pb-ty" role="group" aria-label="Event"></div><div class="form">${fSel('pb-w', 'Window', [['day', 'Event day: close before to close after'], ['pre', 'Run-up: the five days before'], ['post', 'Follow-through: the five days after']], 'day')}${fSel('pb-x', 'Days', [['all', 'Every event day'], ['clean', 'Only days with no other event']], 'all')}</div>
  <div id="pb-body"></div><p class="note" id="pb-note"></p>`,
  init() { pbLoad();
    $('pb-ty').addEventListener('click', e => { const b = e.target.closest('button[data-pb]'); if (!b) return; PB.sel = b.dataset.pb; this.run(); });
    ['pb-w', 'pb-x'].forEach(id => $(id).addEventListener('change', () => this.run()));
    $('pb-up').addEventListener('click', e => { const b = e.target.closest('button[data-pb]'); if (!b) return; PB.sel = b.dataset.pb; this.run(); $('pb-ty').scrollIntoView({ block: 'start' }); }); },
  run() { const X = RS.exp, win = V('pb-w') || 'day', A = pbAnalyze(PB.sel, win, X, V('pb-x') === 'clean'), up = pbUpcoming(21), U = v => short(v, 'USD'), today = todayIST(), days = d => E.parseDate(d) - E.parseDate(today);
    const bp = x => isFinite(x) ? `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}` : '—', pn = x => isFinite(x) ? `<span class="${x >= 0 ? 'pn' : 'pm'}">${U(x)}</span>` : '—';
    $('pb-ty').innerHTML = Object.entries(PBT).map(([k, [n]]) => `<button type="button" class="b${k === PB.sel ? '' : ' g'}" data-pb="${k}" aria-pressed="${k === PB.sel}">${esc(n)}</button>`).join('');
    const nx = up[0], AN = nx ? pbMemo(nx.type) : null, s10 = A.st['10Y'];
    $('pb-kpi').innerHTML = [kpi('Next event', nx ? esc(nx.name) : '—', '', nx ? `${wdOf(nx.d)} ${rsDd(nx.d)}, ${days(nx.d) === 0 ? 'today' : `in ${days(nx.d)} day${days(nx.d) === 1 ? '' : 's'}`}` : 'none in three weeks'),
      kpi('Your book then', AN && AN.pb ? U(AN.pb.med) : '—', AN && AN.pb && AN.pb.med < 0 ? 'm' : '', AN && AN.worst ? `median of ${AN.nb}; worst ${U(AN.worst.b.tot)} (${pbD(AN.worst.d)})` : AN && !AN.own ? `needs daily ${AN.c} history` : X ? 'no price history for it' : 'working out your risk…'),
      kpi(`${esc(A.name)}: typical 10Y move`, s10 ? `${s10.abs.toFixed(1)} bp` : '—', '', s10 && A.norm && isFinite(A.norm['10Y']) ? `${(s10.abs / A.norm['10Y']).toFixed(1)}× an ordinary day` : PBWIN[win]),
      kpi('History', `${A.rows.length} events`, '', A.rows.length ? `since ${pbD(A.rows[0].d)} · ${A.own ? A.c : 'US Treasuries only'}` : 'no daily prices yet')].join('');
    table('pb-up', ['Date', 'Event', 'Your exposure', 'Typical day (2Y / 10Y)', 'Your book on past ones', ''], up.map(x => { const a = pbMemo(x.type), o = X && X.ccy[x.ccy];
      const ex = o ? `${x.ccy} ${U(RSBK.reduce((s, [k]) => s + (o.b[k] || 0), 0))} per bp${Math.abs(o.vega) >= 500 ? `, vega ${U(o.vega)}` : ''}` : X ? `no ${x.ccy} positions` : '…';
      return [`<b>${esc(wdOf(x.d))} ${esc(rsDd(x.d))}</b> <span class="note">${days(x.d) === 0 ? 'today' : `in ${days(x.d)} d`}</span>`, `${esc(x.name)}${x.src === 'digest' ? ' <span class="note">(from the digest)</span>' : ''}`, ex,
        a.st['2Y'] ? `${a.st['2Y'].abs.toFixed(1)} / ${a.st['10Y'].abs.toFixed(1)} bp${a.own ? '' : ' <span class="note">US Treasuries</span>'}` : '—', a.pb ? `<span style="white-space:nowrap">median ${pn(a.pb.med)}</span>, <span style="white-space:nowrap">worst ${pn(a.worst.b.tot)}</span>` : !a.own ? `<span class="note">needs daily ${esc(a.c)} history</span>` : '—',
        `<button type="button" class="b g" data-pb="${x.type}">Playbook</button>`]; }), 'stack');
    if (!up.length) $('pb-up').innerHTML = '<tbody><tr><td class="note">No scheduled decision or key US release in the next three weeks.</td></tr></tbody>';
    if (!A.rows.length) { $('pb-body').innerHTML = `<p class="note">${PB.ev ? `No daily price history covers past ${esc(PBT[A.type][3])} yet.` : 'Loading the event schedule…'}</p>`; $('pb-note').textContent = ''; return; }
    const ext = t => { let hi = null, lo = null; A.rows.forEach(r => { if (!hi || r.m[t] > hi.m[t]) hi = r; if (!lo || r.m[t] < lo.m[t]) lo = r; }); return [hi, lo]; };
    const stRows = PBALL.map(t => { const s = A.st[t], [hi, lo] = ext(t), nm = A.norm && A.norm[t];
      return [`<b>${t}</b>`, String(s.n), bp(s.mean), `${s.abs.toFixed(1)} bp`, A.norm ? (isFinite(nm) ? `${nm.toFixed(1)} bp` : '—') : '—', A.norm && isFinite(nm) && nm > 0 ? `${(s.abs / nm).toFixed(1)}×` : '—', `${Math.round(100 * s.up)}%`, `${bp(hi.m[t])} <span class="note">${esc(pbDs(hi.d))}</span>`, `${bp(lo.m[t])} <span class="note">${esc(pbDs(lo.d))}</span>`]; });
    const first = A.rows[0].d, last = A.rows[A.rows.length - 1].d, bk = A.rows.filter(r => r.b && r.b.n).slice(-16);
    const book = !A.own ? `<p class="note">Your ${esc(A.c)} positions can't be tested against these days until the desk has daily ${esc(A.c)} history${A.c === 'EUR' ? ': your laptop downloads the ECB\'s euro area yields each night, and the test appears once that has run' : ': it builds from your locked closes once there are thirty'}. US Treasury moves on ${esc(PBT[A.type][4])} are often driven by US news the same day (see “Same day as”), so they say little about ${esc(A.c)}.</p>`
      : !X ? '<p class="note">Working out your book\'s risk by maturity…</p>' : !A.pb ? '<p class="note">No price history matches your positions for these dates.</p>'
      : `<h3>What these days would have done to today's book</h3><p>Median ${pn(A.pb.med)}, average ${pn(A.pb.mean)}; worst ${pn(A.worst.b.tot)} on ${esc(pbD(A.worst.d))}, best ${pn(A.best.b.tot)} on ${esc(pbD(A.best.d))}. It lost money on ${A.lost} of ${A.nb}.${A.miss.length ? ` <span class="note">${esc(pbList(A.miss))} risk is not counted: there is no daily history for ${A.miss.length > 1 ? 'those markets' : 'that market'} yet.</span>` : ''}</p>
        ${bars(bk.map(r => ({ l: pbDs(r.d) + (r.also.length ? ' *' : ''), v: r.b.tot })), 'USD')}`;
    $('pb-body').innerHTML = `<p>Over the last ${A.rows.length} ${esc(PBT[A.type][3])}${V('pb-x') === 'clean' ? ' that shared the day with no other event on this list' : ''} (${esc(pbD(first))} to ${esc(pbD(last))}), ${A.own ? `${esc(A.c)} yields` : `US Treasury yields (there is no daily ${esc(A.c)} history yet, so this is only the spillover to USD)`} moved like this over the ${PBWIN[win]}${win === 'day' ? ', set against ordinary days without any of these events' : ''}.</p>
      <div class="scroll"><table class="stack" id="pb-st"></table></div>${book}
      <h3>Recent ones</h3><div class="scroll"><table class="stack" id="pb-ls"></table></div>`;
    table('pb-st', ['Tenor', 'Events', 'Average (bp)', 'Typical size', 'Ordinary day', 'Multiple', 'Rose', 'Largest rise', 'Largest fall'], stRows, 'stack');
    table('pb-ls', ['Date', 'Same day as', '2Y', '5Y', '10Y', '30Y', '2s10s', 'Your book'], A.rows.slice(-12).reverse().map(r => [`<b>${esc(pbD(r.d))}</b>`, esc(r.also.map(k => PBT[k][0]).join(', ')) || '—',
      bp(r.m['2Y']), bp(r.m['5Y']), bp(r.m['10Y']), bp(r.m['30Y']), bp(r.m['2s10s']), r.b && r.b.n ? pn(r.b.tot) : '—']), 'stack');
    const T = PB.ev && PB.ev.types[A.type], host = u => u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0], hosts = T ? [...new Set(T.src.map(host))] : [];
    const src = hosts.map(h => `${esc(h)} ${T.src.filter(u => host(u) === h).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">[${i + 1}]</a>`).join(' ')}`).join(' · ');
    $('pb-note').innerHTML = `Event dates: ${src || '—'}. Prices: ${esc(A.src)}. Treasury moves stand in for swap moves on USD positions, so swap-spread moves are not captured; vega is left out because the desk keeps no vol history. A * marks a day shared with another event on this list. ${PB.ev && PB.ev.gaps ? esc(PB.ev.gaps.join(' ')) : ''} Analysis of past behaviour, not a forecast.`; }
};
setTimeout(pbLoad, 2500);

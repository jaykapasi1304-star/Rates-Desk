/* ---------- order stage: request quotes from a dealer panel, fill all or part, measure the cost against mid ----------
   A request for quotes (RFQ) goes to several simulated dealers. Each quotes mid plus a spread that varies by dealer and widens with size;
   one may be axed and quote inside, some decline, and each says how much of the size it will do. Quotes live for a set number of seconds.
   Hitting a quote books a trade at the dealer's level: swaps, FRAs and futures carry it in their rate or price (an embedded cost); bonds
   and options are booked at mid terms with the difference charged as a cost. A partial fill leaves the rest open to quote again. */
D.orders = D.orders || []; D.oqCfg = Object.assign({ n: 4, life: 30, partial: true }, D.oqCfg || {});
const OQ = { timer: null };
const OQDLR = [['CP-A', 'Dealer bank A'], ['CP-B', 'Dealer bank B'], ['CP-C', 'Dealer bank C'], ['CP-D', 'Dealer bank D'], ['CP-E', 'Dealer bank E']];
const oqSizeKey = t => t.type === 'bond' ? 'face' : t.type === 'fut' ? 'qty' : 'notional';
const oqCleared = t => ['swap', 'fra', 'fut'].includes(t.type);
function oqSpec(t, ev = denv()) { // mid, our side (+1: we pay up or buy), half spread, value of one quote unit for the whole size (trade ccy), size against a standard
  const r = R.price(t, ev), C = costCfg(), fxu = usdOfC(t.ccy);
  if (t.type === 'swap') { const p = Math.abs(r.par) < 1 ? r.par * 100 : r.par, y = isFinite(r.end) ? (r.end - E.parseDate(D.val)) / 365 : yrsOf(t.tenor || '5Y');
    return { kind: 'rate', mid: p, side: t.payFixed ? 1 : -1, hs: (JSPR[nearestLbl(Object.keys(JSPR), y)] || 0.4) / 100, dp: 4, per: Math.abs(r.dv01) * 100, size: Math.abs(r.dv01) / fxu, std: 25000, emb: true }; }
  if (t.type === 'fra') return { kind: 'rate', mid: r.par * 100, side: t.payFixed ? 1 : -1, hs: 0.005, dp: 4, per: Math.abs(r.dv01) * 100, size: Math.abs(r.dv01) / fxu, std: 25000, emb: true };
  if (t.type === 'bond') return { kind: 'price', mid: r.clean, side: +t.face > 0 ? 1 : -1, hs: C.bond32 / 32, dp: 4, per: Math.abs(+t.face) / 100, size: Math.abs(+t.face) / fxu, std: 50e6, emb: false };
  if (t.type === 'fut') { const bpv = (D.markets[t.ccy].fut || {}).bpValue || 25; return { kind: 'fut', mid: r.px, side: +t.qty > 0 ? 1 : -1, hs: C.futBp / 100, dp: 4, per: Math.abs(+t.qty) * 100 * bpv, size: Math.abs(+t.qty), std: 1000, emb: true }; }
  if (t.type === 'swaption') return { kind: 'vol', mid: r.volBp, side: t.long !== false ? 1 : -1, hs: C.optVolBp, dp: 2, per: Math.abs(r.vega), size: Math.abs(r.vega) / fxu, std: 25000, emb: false };
  if (t.type === 'cap') { const v0 = +t.volBp || 100, vg = R.price({ ...t, volBp: v0 + 1 }, ev).pv - r.pv; return { kind: 'vol', mid: v0, side: t.long !== false ? 1 : -1, hs: C.optVolBp, dp: 2, per: Math.abs(vg), size: Math.abs(vg) / fxu, std: 25000, emb: false }; }
  return null; }
const oqLvl = (sp, q) => sp.kind === 'rate' ? `${q.toFixed(4)}%` : sp.kind === 'vol' ? `${q.toFixed(2)} bp vol` : q.toFixed(4);
const oqVsMid = (sp, q) => { const d = sp.side * (q - sp.mid); return sp.kind === 'price' ? `${d >= 0 ? '+' : '−'}${Math.abs(d * 32).toFixed(2)}/32` : sp.kind === 'vol' ? `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)} bp vol` : `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(2)} bp`; };
const oqDesc = o => `${o.t.label || R.TYPES[o.t.type] || o.t.type}, ${o.t.ccy} ${o.k === 'qty' ? Math.abs(o.size) + ' contracts' : short(o.size, o.t.ccy)}`;
function oqRound(o, x) { if (o.k === 'qty') return Math.max(0, Math.round(x)); const u = o.size >= 5e6 ? 1e5 : 1e3; return Math.round(x / u) * u; }
function oqRfq(o) { const ev = denv(), sp = oqSpec({ ...o.t, [o.k]: o.sign * (o.size - o.filled) }, ev); if (!sp) throw new Error('this product cannot be quoted');
  const n = Math.max(2, Math.min(5, Math.round(D.oqCfg.n) || 4)), pool = OQDLR.map(x => x[0]).sort(() => Math.random() - 0.5).slice(0, n), big = Math.max(1, sp.size / sp.std), widen = 1 + 0.35 * (Math.sqrt(big) - 1);
  const axe = Math.random() < 0.35 ? Math.floor(Math.random() * n) : -1, exp = Date.now() + Math.max(5, +D.oqCfg.life || 30) * 1000;
  let qs = pool.map((d, i) => { if (Math.random() < 0.15) return { d, pass: true };
    const f = (0.75 + Math.random() * 0.9) * widen, skew = (Math.random() - 0.5) * 0.4 * sp.hs + (i === axe ? -0.8 * sp.hs : 0), q = sp.mid + sp.side * (sp.hs * f + skew);
    return { d, q: +q.toFixed(sp.dp), max: Math.min(1, 0.35 + Math.random() * (big > 1 ? 1.1 : 1.6)), exp, axe: i === axe }; });
  if (qs.filter(x => !x.pass).length < 2) qs = qs.map((x, i) => x.pass && i < 2 ? { d: x.d, q: +(sp.mid + sp.side * sp.hs * 1.3).toFixed(sp.dp), max: 1, exp } : x);
  o.spec = sp; o.quotes = qs.sort((a, b) => (a.pass ? 1 : 0) - (b.pass ? 1 : 0) || sp.side * (a.q - b.q)); o.rfq = (o.rfq || 0) + 1; o.qAt = jNow(); }
function oqNew(t) { let sp; try { sp = oqSpec(t); } catch (e) { jToast('Cannot quote: ' + e.message); return null; }
  if (!sp) { jToast(`Quotes are not set up for ${R.TYPES[t.type] || t.type}: book it from the ticket.`); return null; }
  const k = oqSizeKey(t), size = Math.abs(+t[k] || 0); if (!(size > 0)) { jToast('Give the trade a size first.'); return null; }
  const last = D.orders.reduce((m, x) => Math.max(m, +String(x.id).slice(1) || 0), 0), o = { id: 'O' + (last + 1), at: jNow(), date: D.val, t: clone(t), k, size, sign: Math.sign(+t[k]) || 1, filled: 0, fills: [], status: 'open', rfq: 0, quotes: [] };
  delete o.t.id; try { oqRfq(o); } catch (e) { jToast(e.message); return null; }
  D.orders = [...D.orders, o].slice(-200); audit('rfq', o.id, `${oqDesc(o)}: ${o.quotes.filter(q => !q.pass).length} of ${o.quotes.length} dealers quoted`); dsave(); return o; }
function oqCpty(d) { D.cptys = D.cptys || []; if (D.cptys.some(c => c.id === d)) return; const n = (OQDLR.find(x => x[0] === d) || [d, d])[1];
  D.cptys.push({ id: d, name: n, cdsBp: 80, rec: 0.4, csa: 'vm', th: 0, mta: 250000, mpor: 10, ccy: 'USD' }); audit('counterparty added', d, 'added for an RFQ fill (CSA with daily variation margin, CDS 80 bp; edit on Risk: XVA)'); }
function oqExec(id, i) { if (!jNeed('trader', 'Executing an order')) return; const o = D.orders.find(x => x.id === id); if (!o || !['open', 'part'].includes(o.status)) return;
  const q = o.quotes[i]; if (!q || q.pass || q.used) return; if (Date.now() > q.exp) { jToast('That quote has expired: ask again.'); M.orders.run(); return; }
  const rem = o.size - o.filled; if (q.max < 1 && !D.oqCfg.partial) { jToast(`${q.d} will only do part of the size. Allow partial fills, or ask again.`); return; }
  const fill = oqRound(o, Math.min(rem, rem * q.max)) || (o.k === 'qty' ? 1 : rem); if (!(fill > 0)) return;
  const sp = o.spec, t = clone(o.t), frac = fill / (o.size - o.filled); t[o.k] = o.sign * fill; if (t.type === 'bond' && t.notional !== undefined) t.notional = t.face;
  t.cpty = oqCleared(t) ? 'CCP' : q.d; t.tradeDate = D.val; t.rfq = { order: o.id, dealer: q.d, level: q.q, mid: +sp.mid.toFixed(sp.dp + 2) }; t.label = `${o.t.label || R.TYPES[t.type] || t.type} (${o.id}, ${q.d})`;
  if (sp.emb) { if (t.type === 'fut') t.px = q.q; else t.K = q.q; }
  const slip = sp.side * (q.q - sp.mid) * sp.per * frac, how = `${q.d} at ${oqLvl(sp, q.q)} against mid ${oqLvl(sp, sp.mid)}`;
  try { R.ensureBooked(t, D.val); } catch (e) { jToast(e.message); return; } if (!oqCleared(t)) oqCpty(q.d);
  bookTrades([t], sp.emb ? { embedded: { amt: -slip, how } } : { cost: { amt: -slip, how } }, () => {
    o.filled = Math.min(o.size, o.filled + fill); o.fills.push({ d: q.d, size: fill, q: q.q, mid: sp.mid, usd: slip / usdOfC(t.ccy), id: t.id, at: jNow(), best: o.quotes.filter(x => !x.pass).every(x => sp.side * (q.q - x.q) <= 1e-12) });
    o.quotes.forEach(x => { x.used = true; }); o.status = o.size - o.filled <= (o.k === 'qty' ? 0 : 1e-6 * o.size) ? 'filled' : 'part';
    audit('fill', o.id, `${short(fill, o.k === 'qty' ? '' : t.ccy)} with ${q.d} at ${oqLvl(sp, q.q)} (${oqVsMid(sp, q.q)} vs mid), trade ${t.id}`); dsave();
    jToast(`${o.status === 'filled' ? 'Filled' : 'Part filled'}: ${t.id} with ${q.d} at ${oqLvl(sp, q.q)}${o.status === 'part' ? `; ${short(o.size - o.filled, o.k === 'qty' ? '' : t.ccy)} left` : ''}.`); runMod('orders'); }); }
M.orders = {
  title: 'Orders and RFQs',
  html: () => `<div class="head2"><div><h2>Orders and RFQs</h2><p class="lede">Ask several dealers for a price instead of trading at an assumed mid. Each dealer quotes mid plus its own spread, which widens with size; one may be axed and quote inside; some will only do part of the size. Hit the best quote, fill the rest later, and see what execution cost against mid.</p></div><div class="kpis" id="oq-kpi"></div></div>
  <div class="grid"><div id="oq-live"></div><div><h3>RFQ settings</h3><div class="form">${fNum('oq-n', 'Dealers asked', D.oqCfg.n)}${fNum('oq-life', 'Quotes live for', D.oqCfg.life, { u: 'seconds' })}${fChk('oq-part', 'Allow partial fills', D.oqCfg.partial)}</div>
  <div class="row"><button type="button" class="b g" id="oq-save">Save settings</button></div><p class="note">Start an RFQ from the trade ticket on Trading: Workspace (the quick swap ticket or any product). Swaps, FRAs and futures clear through the CCP; bonds and options face the dealer you hit.</p></div></div>
  <h3>Order blotter</h3><div class="scroll"><table class="stack" id="oq-t"></table></div><h3>Fills</h3><div class="scroll"><table class="stack" id="oq-f"></table></div><p class="note" id="oq-n"></p>`,
  init() {
    $('oq-save').addEventListener('click', () => { const n = V('oq-n'), l = V('oq-life'); D.oqCfg = { n: Math.max(2, Math.min(5, Math.round(n) || 4)), life: Math.max(5, Math.round(l) || 30), partial: !!V('oq-part') }; dsave(); jToast('RFQ settings saved.'); this.run(); });
    $('p-orders').addEventListener('click', e => { const b = e.target.closest('button[data-oq]'); if (!b) return; const o = D.orders.find(x => x.id === b.dataset.id); if (!o) return; const a = b.dataset.oq;
      if (a === 'hit') oqExec(o.id, +b.dataset.i);
      else if (a === 'again') { if (!jNeed('trader', 'Requesting quotes')) return; try { oqRfq(o); audit('rfq', o.id, `asked again for ${short(o.size - o.filled, o.k === 'qty' ? '' : o.t.ccy)}`); dsave(); } catch (x) { jToast(x.message); } this.run(); }
      else if (a === 'cancel') { o.status = o.filled ? 'part-cancelled' : 'cancelled'; o.quotes.forEach(x => { x.used = true; }); audit('order cancelled', o.id, o.filled ? `rest of ${short(o.size - o.filled, o.k === 'qty' ? '' : o.t.ccy)} cancelled` : 'cancelled before any fill'); dsave(); this.run(); }
      else if (a === 'open') { OQ.sel = o.id; this.run(); } }); },
  live() { const o = D.orders.find(x => x.id === OQ.sel && ['open', 'part'].includes(x.status)) || [...D.orders].reverse().find(x => ['open', 'part'].includes(x.status)); const box = $('oq-live');
    if (!o) { box.innerHTML = '<h3>Live order</h3><p class="note">No open order. Use “Request quotes” on the Workspace ticket.</p>'; return false; }
    OQ.sel = o.id; const sp = o.spec, now = Date.now(), rem = o.size - o.filled, unit = o.k === 'qty' ? '' : o.t.ccy;
    const rows = o.quotes.map((q, i) => { if (q.pass) return `<tr><td>${esc(q.d)}</td><td colspan="5" class="note">declined to quote</td></tr>`; const left = Math.max(0, Math.ceil((q.exp - now) / 1000)), dead = q.used || left <= 0;
      return `<tr${dead ? ' class="dim"' : ''}><td>${esc(q.d)}${q.axe ? ' <span class="chip confirmed">axed</span>' : ''}</td><td class="num">${oqLvl(sp, q.q)}</td><td class="num">${oqVsMid(sp, q.q)}</td><td class="num">${q.max >= 1 ? 'full size' : short(oqRound(o, rem * q.max), unit)}</td><td class="num oq-ttl" data-exp="${q.exp}">${q.used ? 'done' : left > 0 ? left + 's' : 'expired'}</td><td><button type="button" class="b" data-oq="hit" data-id="${esc(o.id)}" data-i="${i}"${dead ? ' disabled' : ''}>${sp.side > 0 ? (sp.kind === 'rate' ? 'Pay' : 'Buy') : (sp.kind === 'rate' ? 'Receive' : 'Sell')}</button></td></tr>`; }).join('');
    box.innerHTML = `<h3>Live order ${esc(o.id)}</h3><p>${esc(oqDesc(o))} · ${sp.side > 0 ? (sp.kind === 'rate' ? 'paying fixed' : 'buying') : (sp.kind === 'rate' ? 'receiving fixed' : 'selling')} · mid <b>${oqLvl(sp, sp.mid)}</b> · ${o.filled ? `filled ${short(o.filled, unit)}, ${short(rem, unit)} to go` : 'nothing filled yet'} · RFQ ${o.rfq} at ${esc(o.qAt.slice(11, 19))} UTC</p>
      <div class="scroll"><table class="stack"><thead><tr><th>Dealer</th><th>Quote</th><th>Against mid</th><th>Will do</th><th>Live</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="row"><button type="button" class="b g" data-oq="again" data-id="${esc(o.id)}">Ask again${o.filled ? ' for the rest' : ''}</button><button type="button" class="b g" data-oq="cancel" data-id="${esc(o.id)}">Cancel ${o.filled ? 'the rest' : 'order'}</button></div>`;
    return o.quotes.some(q => !q.pass && !q.used && q.exp > now); },
  tick() { const els = document.querySelectorAll('#oq-live .oq-ttl'); let any = false; els.forEach(el => { const left = Math.ceil((+el.dataset.exp - Date.now()) / 1000); if (el.textContent === 'done') return; if (left > 0) { el.textContent = left + 's'; any = true; } else if (el.textContent !== 'expired') { el.textContent = 'expired'; const b = el.parentNode.querySelector('button'); if (b) b.disabled = true; el.parentNode.classList.add('dim'); } });
    if (!any || ACTIVE !== 'orders') { clearInterval(OQ.timer); OQ.timer = null; } },
  run() { const liveQ = this.live(), fmt = x => short(x, 'USD');
    if (liveQ && !OQ.timer) OQ.timer = setInterval(() => this.tick(), 1000);
    const fills = D.orders.flatMap(o => o.fills.map(f => ({ o, f }))), cost = fills.reduce((a, x) => a + x.f.usd, 0), done = D.orders.filter(o => !['open', 'part'].includes(o.status)), asked = done.reduce((a, o) => a + o.size, 0), got = done.reduce((a, o) => a + o.filled, 0);
    $('oq-kpi').innerHTML = [kpi('Open orders', String(D.orders.filter(o => ['open', 'part'].includes(o.status)).length)), kpi('Fills', String(fills.length)), kpi('Cost against mid', fmt(cost), cost > 0 ? 'm' : 'n', 'paid away on all fills'),
      kpi('Best quote taken', fills.length ? fqPct(fills.filter(x => x.f.best).length / fills.length, 0) : '—', '', 'of fills'), kpi('Fill ratio', asked ? fqPct(got / asked, 0) : '—', '', 'closed orders, size filled ÷ asked')].join('');
    const st = s => `<span class="chip ${s === 'filled' ? 'confirmed' : s === 'open' ? 'pending' : s === 'part' ? 'verified' : 'rejected'}">${esc({ open: 'open', part: 'part filled', filled: 'filled', cancelled: 'cancelled', 'part-cancelled': 'part filled, rest cancelled' }[s] || s)}</span>`;
    table('oq-t', ['Order', 'When', 'Trade', 'Size', 'Filled', 'Average level', 'Mid at first RFQ', 'Cost against mid', 'RFQs', 'Status', ''], D.orders.slice().reverse().map(o => { const sp = o.spec, unit = o.k === 'qty' ? '' : o.t.ccy, f = o.fills, w = f.reduce((a, x) => a + x.size, 0), avg = w ? f.reduce((a, x) => a + x.q * x.size, 0) / w : NaN, c = f.reduce((a, x) => a + x.usd, 0);
      return [esc(o.id), esc(o.at.slice(0, 16).replace('T', ' ')), esc(o.t.label || o.t.type), short(o.size, unit), short(o.filled, unit), isFinite(avg) ? oqLvl(sp, avg) : '—', f.length ? oqLvl(sp, f[0].mid) : oqLvl(sp, sp.mid), f.length ? `<span class="${sgnCls(-c)}">${fmt(c)}</span>` : '—', String(o.rfq), st(o.status), ['open', 'part'].includes(o.status) ? `<button type="button" class="b g" data-oq="open" data-id="${esc(o.id)}">Show</button>` : '']; }), 'stack');
    table('oq-f', ['Trade', 'Order', 'Dealer', 'Size', 'Level', 'Against mid', 'Cost (USD)', 'Best quote?', 'When'], fills.slice().reverse().map(({ o, f }) => [esc(f.id), esc(o.id), esc(f.d), short(f.size, o.k === 'qty' ? '' : o.t.ccy), oqLvl(o.spec, f.q), oqVsMid({ ...o.spec, mid: f.mid }, f.q), `<span class="${sgnCls(-f.usd)}">${fmt(f.usd)}</span>`, f.best ? 'yes' : 'no', esc(f.at.slice(0, 16).replace('T', ' '))]), 'stack');
    $('oq-n').textContent = 'Dealer quotes are simulated around the desk mid: each dealer adds 0.75 to 1.65 times the half spread (the same half spreads as the cost model), wider for sizes above standard (25k DV01 for swaps and FRAs, 50 million face for bonds, 1,000 futures, 25k vega for options). Cost against mid is what the fills paid away; it goes into P&L and the fund\'s NAV as the trade\'s cost.'; }
};
{ const h0 = M.ws.html, i0 = M.ws.init;
  M.ws.html = () => h0().replace('id="tk-book">Book trade</button>', 'id="tk-book">Book trade</button> <button type="button" class="b g" id="tk-rfq">Request quotes</button>');
  M.ws.init = function () { i0.call(this); const b = $('tk-rfq'); if (!b) return;
    b.addEventListener('click', () => { if (!jNeed('trader', 'Requesting quotes')) return; let t;
      try { if (V('tk-prod') && V('tk-prod') !== 'quick') t = TKP.trade(true); else { const p = JWS.tk.par; if (!isFinite(p)) throw new Error('no mid: check the curve for this currency'); t = this.tkTrade(+p.toFixed(4)); } }
      catch (e) { jToast(e.message); return; }
      const o = oqNew(t); if (o) { OQ.sel = o.id; go('orders'); } }); }; }

/* ---------- alerts: what needs attention now, in one list, with a count on the Dashboard ----------
   Each alert has a key that includes what it is about, so acknowledging it hides that one until the situation changes. */
D.alertAck = D.alertAck || {}; D.alertCfg = Object.assign({ notify: false }, D.alertCfg || {});
const AL = { list: [], seen: new Set(), timer: null };
function alCompute() { const out = [], add = (key, sev, title, detail, page) => out.push({ key, sev, title, detail, page });
  try { const ev = denv(); (D.ideas || []).filter(i => !i.closed).forEach(i => { let m = null; try { m = R.ideaMark(ev, i); } catch (e) { m = null; } if (!m) return;
      if (m.status === 'target hit') add(`idea-target:${i.name}:${i.entryDate}`, 'warn', `Idea at target: ${i.name}`, `moved ${m.move.toFixed(1)} bp in its favour (target ${i.target} bp); P&L ${short(m.pnl, i.ccy)}. Take profit or move the target.`, 'ideas');
      if (m.status === 'stop hit') add(`idea-stop:${i.name}:${i.entryDate}`, 'high', `Idea stopped out: ${i.name}`, `moved ${Math.abs(m.move).toFixed(1)} bp against (stop ${i.stop} bp); P&L ${short(m.pnl, i.ccy)}. Close it or reset the stop.`, 'ideas'); }); } catch (e) { /* ideas not markable */ }
  try { if (RISK) xLimits().filter(r => r.breach).forEach(r => add(`limit:${r.k}:${D.val}`, 'high', `Limit breach: ${r.label || r.k}`, `${short(r.v, 'USD')} against a limit of ${short(r.lim, 'USD')}.`, 'limits')); } catch (e) { /* risk not run */ }
  D.book.filter(t => t.lim && !t.lim.reviewed && t.status !== 'terminated').forEach(t => add(`override:${t.id}`, 'warn', `Booked over a limit: ${t.id}`, `${t.label || t.type}: ${t.lim.why || 'limit override'}. Risk should review it.`, 'limits'));
  try { const o = ORV.M; if (o && o.ok !== false && o.trades) { const sent = D.borSent || [], bor = sent.find(x => x.at === o.borAt) || sent[sent.length - 1], dm = new Map((bor ? bor.tr : []).map(x => [x[0], x])), acc = (D.orvAcc || {})[o.at] || {};
      o.trades.forEach(([id, pv]) => { const d = dm.get(id); if (!d || acc[id] || ['swaption', 'bermudan', 'fut'].includes(d[4])) return; const diff = pv - d[1]; if (Math.abs(diff) > Math.max(500, 0.25 * Math.abs(d[2] || 0))) add(`orv:${o.at}:${id}`, 'high', `ORE break on ${id}`, `ORE ${short(pv, 'USD')} vs desk ${short(d[1], 'USD')} (${short(diff, 'USD')}) in the run of ${o.at.slice(0, 16).replace('T', ' ')} UTC.`, 'orv'); }); } } catch (e) { /* no ORE run */ }
  try { const n = IDX.night; if (n && (n.ideas || []).length) add(`night:${n.at || n.asOf || ''}`, 'info', `${n.ideas.length} new idea${n.ideas.length > 1 ? 's' : ''} from the nightly run`, `generated ${String(n.at || n.asOf || '').slice(0, 16).replace('T', ' ')}; review them on Trade ideas.`, 'ideas'); } catch (e) { /* no ideas */ }
  D.orders.filter(o => o.status === 'part').forEach(o => add(`order:${o.id}:${o.filled}`, 'info', `Order ${o.id} part filled`, `${short(o.size - o.filled, o.k === 'qty' ? '' : o.t.ccy)} of ${oqDesc(o)} still to do.`, 'orders'));
  const pend = D.book.filter(t => t.wf === 'pending').length; if (pend) add(`pending:${pend}:${D.val}`, 'info', `${pend} trade${pend > 1 ? 's' : ''} waiting for verification`, 'Middle office must verify them before the day can be locked.', 'verify');
  try { const h = +new Date(Date.now() + IST * 6e4).toISOString().slice(11, 13); if (D.val === todayIST() && h >= 19 && D.book.length && !(D.eod || {})[D.val]) add(`eod:${D.val}`, 'warn', 'Today\'s close is not locked', 'It is after 7 pm in Mumbai: run the end-of-day close so P&L, the fund NAV and the overnight ORE check have today.', 'eod'); } catch (e) { /* clock */ }
  const rank = { high: 0, warn: 1, info: 2 }; return out.sort((a, b) => rank[a.sev] - rank[b.sev]); }
function alRefresh() { AL.list = alCompute(); const open = AL.list.filter(a => !D.alertAck[a.key]), hot = open.filter(a => a.sev !== 'info').length;
  const lbl = hot ? `Dashboard · ${hot}` : 'Dashboard', sec = SECTIONS.find(s => s.id === 'dash'); NAVT.alerts = open.length ? `Alerts · ${open.length}` : 'Alerts';
  if (sec && sec.label !== lbl) { sec.label = lbl; try { renderNav(ACTIVE); } catch (e) { /* nav not ready */ } }
  if (D.alertCfg.notify && typeof Notification !== 'undefined' && Notification.permission === 'granted') open.filter(a => a.sev !== 'info' && !AL.seen.has(a.key)).slice(0, 3).forEach(a => { try { new Notification('Rates Desk: ' + a.title, { body: a.detail, tag: a.key }); } catch (e) { /* not allowed here */ } });
  open.forEach(a => AL.seen.add(a.key)); return open; }
M.alerts = {
  title: 'Alerts',
  html: () => `<div class="head2"><div><h2>Alerts</h2><p class="lede">What needs attention now, in one place: ideas at their target or stop, limit breaches and trades booked over a limit, ORE breaks, new nightly ideas, part-filled orders, trades waiting for verification and an unlocked close. The count shows on Dashboard.</p></div><div class="kpis" id="al-kpi"></div></div>
  <div class="row">${fChk('al-ntf', 'Also notify me in this browser', D.alertCfg.notify)}<button type="button" class="b g" id="al-ackall">Acknowledge all</button></div><p class="note" id="al-msg" role="status"></p>
  <div class="scroll"><table class="stack" id="al-t"></table></div><h3>Acknowledged</h3><div class="scroll"><table class="stack" id="al-a"></table></div>`,
  init() {
    $('al-ntf').addEventListener('change', async () => { const on = !!V('al-ntf'); D.alertCfg.notify = on; dsave();
      if (on) { try { if (typeof Notification === 'undefined') throw new Error('this browser view has no notifications'); const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
          $('al-msg').textContent = p === 'granted' ? 'Browser notifications are on for new high and warning alerts while the desk is open.' : 'The browser did not allow notifications; alerts still show here and on Dashboard.'; } catch (e) { $('al-msg').textContent = 'Notifications are not available here (' + e.message + '); alerts still show here and on Dashboard.'; } }
      else $('al-msg').textContent = 'Browser notifications are off.'; });
    $('al-ackall').addEventListener('click', () => { AL.list.forEach(a => { if (!D.alertAck[a.key]) D.alertAck[a.key] = jNow(); }); dsave(); this.run(); });
    $('p-alerts').addEventListener('click', e => { const b = e.target.closest('button[data-al]'); if (!b) return; const k = b.dataset.k;
      if (b.dataset.al === 'ack') D.alertAck[k] = jNow(); else if (b.dataset.al === 'undo') delete D.alertAck[k]; else if (b.dataset.al === 'go') { go(b.dataset.p); return; } dsave(); this.run(); });
    if (!AL.timer) AL.timer = setInterval(() => { try { alRefresh(); if (ACTIVE === 'alerts') this.run(); } catch (e) { /* keep ticking */ } }, 30000); setTimeout(() => { try { alRefresh(); } catch (e) { /* first pass */ } }, 3000); },
  run() { const open = alRefresh(), acked = AL.list.filter(a => D.alertAck[a.key]), sev = s => `<span class="chip ${s === 'high' ? 'rejected' : s === 'warn' ? 'pending' : 'verified'}">${s === 'high' ? 'act now' : s === 'warn' ? 'warning' : 'info'}</span>`;
    // acknowledgements for alerts that no longer apply are dropped, so the store does not grow
    const live = new Set(AL.list.map(a => a.key)); Object.keys(D.alertAck).forEach(k => { if (!live.has(k)) delete D.alertAck[k]; });
    $('al-kpi').innerHTML = [kpi('Act now', String(open.filter(a => a.sev === 'high').length), open.some(a => a.sev === 'high') ? 'm' : 'n'), kpi('Warnings', String(open.filter(a => a.sev === 'warn').length), open.some(a => a.sev === 'warn') ? 'w' : 'n'), kpi('Info', String(open.filter(a => a.sev === 'info').length)), kpi('Acknowledged', String(acked.length))].join('');
    table('al-t', ['', 'Alert', 'Detail', ''], open.map(a => [sev(a.sev), `<b>${esc(a.title)}</b>`, esc(a.detail), `<button type="button" class="b g" data-al="go" data-p="${esc(a.page)}" data-k="${esc(a.key)}">Open</button> <button type="button" class="b g" data-al="ack" data-k="${esc(a.key)}">Acknowledge</button>`]), 'stack');
    if (!open.length) $('al-t').innerHTML = '<tbody><tr><td class="note">Nothing needs attention.</td></tr></tbody>';
    table('al-a', ['', 'Alert', 'Acknowledged', ''], acked.map(a => [sev(a.sev), esc(a.title), esc(String(D.alertAck[a.key]).slice(0, 16).replace('T', ' ')), `<button type="button" class="b g" data-al="undo" data-k="${esc(a.key)}">Restore</button>`]), 'stack'); }
};

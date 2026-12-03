/* ---------- Rates Desk UI: Today (the start-of-day screen) and the Research tools' market data ---------- */
/* Research tools (the former FN6813 Lab) run on the desk's own curves by default, so a bond, cap or model calibration uses today's market */
const LABCCY = { US: 'USD', EU: 'EUR', UK: 'GBP', IN: 'INR' };
if (!D.labSrc) D.labSrc = 'desk';
function labFromDesk() { const out = {};
  for (const id in LABCCY) { const lm = S.mkts[id], dm = D.markets[LABCCY[id]]; if (!lm || !dm) continue; const oc = dm.curves.find(c => c.role === 'ois'); let q = [], asOf = '', src = '';
    if (lm.curve.kind === 'ois') { if (!oc) continue; q = oc.quotes.filter(x => !x.off && isFinite(x.rate) && (x.type === 'ois' || x.type === 'depo')).map(x => x.type === 'depo' ? { tenor: /^ON$/i.test(x.tenor) ? '1D' : x.tenor, rate: x.rate, kind: 'depo' } : { tenor: x.tenor, rate: x.rate }); asOf = oc.asOf; src = oc.label; }
    else { const g = dm.curves.find(c => c.role === 'govt'), on = oc && oc.quotes.find(x => x.type === 'depo' && /^ON$/i.test(x.tenor) && isFinite(x.rate)); if (!g) continue;
      q = [...(on ? [{ tenor: '1D', rate: on.rate, kind: 'depo' }] : []), ...g.quotes.filter(x => !x.off && x.type === 'bond' && isFinite(x.rate) && R.tenorYears(R.tenor(x.tenor)) >= 1).map(x => ({ tenor: x.tenor, rate: x.rate }))]; asOf = g.asOf; src = `${on ? dm.ois.index + ' overnight, then ' : ''}${g.label}`; }
    if (q.length >= 3) out[id] = { quotes: q, asOf, src }; }
  return out; }
function labApply(src, rerun) { D.labSrc = src;
  if (src === 'desk') { const m = labFromDesk(); for (const id in m) { const c = S.mkts[id].curve; c.quotes = m[id].quotes; c.asOf = m[id].asOf; c.source = `Rates Desk market data (${m[id].src})`; c.label = `From the desk: ${m[id].src}`; } S.val = dval(); }
  else { for (const id in E.markets) S.mkts[id] = clone(E.markets[id]); S.val = E.ymd(2026, 12, 1); }
  save(); for (const k in CC) delete CC[k];
  if (rerun) { dsave(); TABS.forEach(k => { try { M[k].onMarket && M[k].onMarket(); } catch (e) { console.error(e); } }); LAB.forEach(k => dirty.add(k)); renderHeader(); runMod(ACTIVE); } }
function labResync() { if (D.labSrc !== 'desk') return; try { labApply('desk', false); LAB.forEach(k => dirty.add(k)); } catch (e) { console.warn('research data sync', e); } }
try { if (D.labSrc === 'desk') labApply('desk', false); } catch (e) { console.warn('research data sync', e); }

/* ---------- Today ---------- */
M.today = {
  title: 'Today',
  html: () => `<h2>Today</h2><p class="note" id="td-l"></p><div class="kpis k4" id="td-kpi"></div>
  <div class="tgrid">
   <section class="tcard"><h3>Next 48 hours</h3><div id="td-ev"></div><p class="go"><a href="#calendar">Calendar</a></p></section>
   <section class="tcard"><h3>Central banks</h3><div id="td-cb"></div><p class="go"><a href="#calendar">Meetings in detail</a> · <a href="#policy">Policy path</a></p></section>
   <section class="tcard"><h3>Rates on the desk curves</h3><div id="td-rt"></div><p class="go"><a href="#desk">Curves</a> · <a href="#data">Update the data</a></p></section>
   <section class="tcard"><h3>Your book</h3><div id="td-bk"></div><p class="go"><a href="#book">Book</a> · <a href="#risk">Risk</a> · <a href="#pnl">P&amp;L</a></p></section>
   <section class="tcard"><h3>Morning note</h3><div id="td-nw"></div><p class="go"><a href="#rnote">Morning note</a> · <a href="#news">News</a> · <a href="#rask">Ask research</a></p></section>
   <section class="tcard"><h3>Auctions</h3><div id="td-au"></div><p class="go"><a href="#auctions">Positioning and supply</a></p></section>
   <section class="tcard"><h3>Ideas</h3><div id="td-id"></div><p class="go"><a href="#ideas">Ideas</a> · <a href="#rv">Relative value</a></p></section>
   <section class="tcard"><h3>Top signals</h3><div id="td-sg"></div><p class="go"><a href="#signals">Signals</a> · <a href="#models">Models</a></p></section>
  </div>`,
  init() {},
  run() { const f = feedNow(), today = todayIST(), now = Date.now(), c = dccy();
    $('td-l').textContent = f.src !== 'none' && f.asOf === today ? `${dayTxt(today)}. Today's digest${f.generatedAt ? `, written ${istStamp(f.generatedAt).replace(/^.*?, (\d\d:\d\d)/, '$1')}` : ''}, from ${f.src === 'file' ? 'a file you loaded' : 'your Claude account'}.` : `${dayTxt(today)}. ${feedSrcTxt(f)}`;
    const li = (main, sub) => `<li><span>${main}</span>${sub ? `<small>${sub}</small>` : ''}</li>`, list = (a, empty) => a.length ? `<ul class="tl">${a.join('')}</ul>` : `<p class="note">${empty}</p>`;
    const ev = f.calendar.filter(x => x.importance !== 'low' && whenMs(x) >= now - 3 * 3.6e6 && whenMs(x) <= now + 48 * 3.6e6).sort((a, b) => whenMs(a) - whenMs(b)).slice(0, 7);
    $('td-ev').innerHTML = list(ev.map(x => li(`<b>${esc(x.timeIST || 'tbc')}</b> ${esc(x.ccy)} ${esc(x.event)}${x.period ? ' ' + esc(x.period) : ''}${x.importance === 'high' ? ' <span class="imp-high">●</span>' : ''}`,
      `${esc(wdOf(x.date))}${x.status === 'released' ? ` · actual ${valTxt(x.actual, x.unit)} vs ${valTxt(x.consensus, x.unit)}` : ` · consensus ${valTxt(x.consensus, x.unit)}, previous ${valTxt(x.previous, x.unit)}`}${x.status !== 'released' && whenMs(x) > now ? ' · ' + esc(untilTxt(whenMs(x))) : ''}`)), 'Nothing high or medium impact in the next 48 hours.');
    let mg = []; try { mg = R.meetingGaps(denv(), f.meetings.filter(m => m.date >= isoAdd(today, -1)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5)); } catch (e) { mg = []; }
    const bp = x => x === null || x === undefined || !isFinite(x) ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(0)} bp`;
    $('td-cb').innerHTML = list(mg.map(m => li(`<b>${esc(m.bank)}</b> ${esc(dayTxt(m.date))}: ${esc(m.expected || '—')}`, `economists ${bp(m.expectedBp)} · market ${bp(m.marketBp)} · desk curve ${bp(m.priced)}`)), 'No meetings in the digest yet.');
    const nt = typeof rsNote === 'function' ? rsNote() : null, nw = [...f.news].sort((a, b) => b.relevance - a.relevance || (b.date || '').localeCompare(a.date || '')).slice(0, 4);
    if (nt && nt.headline) $('td-nw').innerHTML = `<p><b>${esc(xCut(String(nt.headline), 200))}</b></p>${list((Array.isArray(nt.summary) ? nt.summary : []).filter(x => typeof x === 'string').slice(0, 3).map(x => li(esc(xCut(x, 200)), '')), '')}<p class="note">${esc(String(nt.asOf || nt.at || '').slice(0, 10))}</p>`;
    else $('td-nw').innerHTML = list(nw.map(x => li(esc(x.summary.length > 150 ? x.summary.slice(0, 147).replace(/\s+\S*$/, '') + '…' : x.summary), `${x.date ? esc(wdOf(x.date)) + ' · ' : ''}${esc(x.ccy || '')}${x.tone !== null ? ' · ' + esc(toneTxt(x.tone)) : ''} · ${linkTo(x.source, x.publisher || 'source')}`)), 'No news in the digest yet.');
    const au = f.auctions.filter(a => a.date >= isoAdd(today, -3) && a.date <= isoAdd(today, 7)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 7);
    $('td-au').innerHTML = list(au.map(a => li(`${esc(wdOf(a.date))} ${esc(a.country)} ${esc(a.security)}`, a.status === 'results' ? `result: ${a.highYield !== null ? esc(a.highYield.toFixed(3)) + '%' : '—'}${a.bidToCover !== null ? ', cover ' + esc(a.bidToCover.toFixed(2)) : ''}${a.tailBp !== null ? `, tail ${a.tailBp >= 0 ? '+' : '−'}${Math.abs(a.tailBp).toFixed(1)} bp` : ''}` : `scheduled${a.sizeBn !== null ? ', ' + esc(numTxt(a.sizeBn)) + ' bn ' + esc(a.ccy) : ''}`)), 'No auctions in the coming week.');
    $('td-kpi').innerHTML = [kpi('Book value (USD)', '…', ''), kpi('Largest PV01', '…', ''), (() => { const n = f.calendar.filter(x => x.importance === 'high' && x.status !== 'released' && whenMs(x) > now).sort((a, b) => whenMs(a) - whenMs(b))[0]; return kpi('Next high-impact', n ? esc(`${n.ccy} ${n.event}`) : '—', 'm t', n ? esc(`${wdOf(n.date)} ${n.timeIST} IST, ${untilTxt(whenMs(n))}`) : ''); })(),
      kpi('Last P&L run', D.pnlLast ? esc(short(D.pnlLast.usd, 'USD')) : '—', D.pnlLast ? (D.pnlLast.usd >= 0 ? 'n' : 'm') : '', D.pnlLast ? esc(`${D.pnlLast.fromVal} to ${D.pnlLast.toVal}`) : 'run it on the P&L tab')].join('');
    $('td-rt').innerHTML = $('td-bk').innerHTML = $('td-id').innerHTML = '<p class="note">Valuing…</p>';
    clearTimeout(this.t); this.t = setTimeout(() => this.slow(), 40); },
  /* the parts that value the book and the curves run after the page has drawn */
  slow() { let ev; try { ev = denv(); } catch (e) { fail('td-bk', e); return; }
    const li = (main, sub) => `<li><span>${main}</span>${sub ? `<small>${sub}</small>` : ''}</li>`;
    try { const rows = MKCCY.filter(c => ev.mkts[c]).map(c => { const mk = D.markets[c], mkt = ev.mkts[c], sp = R.addBD(ev.val, mk.ois.spotLag, mk.cal), par = y => { try { return R.swapValue(mkt, R.swapDef(mk, sp, E.addMonths(sp, 12 * y, false), 'OIS'), 0).par; } catch (e) { return NaN; } };
        const g = mk.curves.find(x => x.role === 'govt'), oc = mk.curves.find(x => x.role === 'ois'), p2 = par(2), p10 = par(10), g10 = g ? (() => { try { return R.govtPar(mkt, mk, g.id, 10); } catch (e) { return NaN; } })() : NaN;
        return [esc(c), pct(p2, 2), pct(p10, 2), isFinite(p2) && isFinite(p10) ? `${((p10 - p2) * 1e4).toFixed(0)} bp` : '—', pct(g10, 2), `${esc(c)} ${esc(oc ? oc.asOf.replace(/ 20\d\d/, '').replace(' close', '') : '—')}`]; });
      $('td-rt').innerHTML = '<div class="scroll"><table class="mini"><thead><tr><th>Ccy</th><th>2Y OIS</th><th>10Y OIS</th><th>2s10s</th><th>10Y govt</th></tr></thead><tbody>' + rows.map(r => `<tr>${r.slice(0, 5).map(x => `<td>${x}</td>`).join('')}</tr>`).join('') + `</tbody></table></div><p class="note">Quotes dated ${rows.map(r => r[5]).join(', ')}.</p>`;
    } catch (e) { fail('td-rt', e); }
    try { const v = R.value(D.book, ev), live = D.book.filter(t => R.statusOf(t, v.byId[t.id]) === 'Live'), usd = live.reduce((s, t) => { const r = v.byId[t.id]; return s + (r && isFinite(r.pvUSD) ? r.pvUSD : 0); }, 0);
      let p = {}; try { p = pv01Now(); } catch (e) { p = {}; }
      const big = Object.entries(p).filter(([, x]) => isFinite(x)).sort((a, b) => Math.abs(toUSD(b[1], b[0])) - Math.abs(toUSD(a[1], a[0])))[0];
      const pvBy = {}; live.forEach(t => { const r = v.byId[t.id]; if (r && isFinite(r.pv)) pvBy[t.ccy] = (pvBy[t.ccy] || 0) + r.pv; });
      let flows = []; try { flows = R.projectFlows(D.book, ev).flows.filter(x => x.pay >= ev.val && x.pay <= ev.val + 7); } catch (e) { flows = []; }
      const cf = {}; flows.forEach(x => { cf[x.ccy] = (cf[x.ccy] || 0) + x.amt; }); let fx = []; try { fx = R.fixingsDue(D.book, ev, 7); } catch (e) { fx = []; }
      const k = $('td-kpi').children; if (k[0]) k[0].outerHTML = kpi('Book value (USD)', esc(short(usd, 'USD')), usd >= 0 ? 'n' : 'm', `${live.length} live trades`);
      if (k[1]) k[1].outerHTML = kpi('Largest PV01', big ? esc(`${big[0]} ${short(big[1], big[0])}`) : '—', big && big[1] < 0 ? 'm' : 'n', 'value change per 1 bp rise');
      $('td-bk').innerHTML = `<ul class="tl">${MKCCY.filter(c => isFinite(pvBy[c]) || isFinite(p[c])).map(c => li(`<b>${esc(c)}</b> value ${esc(short(pvBy[c] || 0, c))}, PV01 ${esc(isFinite(p[c]) ? short(p[c], c) : '—')}`, `${isFinite(p[c]) ? (p[c] < 0 ? 'loses' : 'gains') + ' if ' + c + ' rates rise' : ''}${cf[c] ? ` · cash next 7 days ${esc(short(cf[c], c))}` : ''}`)).join('')}${li(`${fx.length} fixing${fx.length === 1 ? '' : 's'} due in the next 7 days`, fx.slice(0, 3).map(x => esc(`${x.id} ${x.index} ${E.fmtD(x.date).slice(0, -5)}`)).join(' · '))}</ul>`;
    } catch (e) { fail('td-bk', e); }
    try { const open = (D.ideas || []).filter(i => !i.closed).slice(0, 5);
      $('td-id').innerHTML = open.length ? `<ul class="tl">${open.map(i => { let m = null; try { m = R.ideaMark(ev, i); } catch (e) { m = null; } return li(`<b>${esc(i.ccy)}</b> ${esc(i.name || i.label || i.struct || 'idea')}`, m ? `${esc(m.status)} · P&L ${esc(short(m.pnl, i.ccy))} · ${m.days} days` : ''); }).join('')}</ul>` : '<p class="note">No open ideas. Relative value and Policy path suggest candidates.</p>';
    } catch (e) { fail('td-id', e); }
    try { const list = []; Object.keys(D.markets).forEach(c => { try { sigCollect(c, list); } catch (e) { /* skip */ } }); list.sort((a, b) => b.score - a.score);
      $('td-sg').innerHTML = list.length ? `<ul class="tl">${list.slice(0, 4).map(s => `<li><span><b>${esc(s.c)}</b> ${esc(s.idea)}</span><small>${s.area} · score ${s.score.toFixed(1)} · ${s.why}</small></li>`).join('')}</ul>` : '<p class="note">Nothing stands out yet. Signals sharpen once a rate history is pasted and the models have calibrated.</p>'; } catch (e) { fail('td-sg', e); } }
};

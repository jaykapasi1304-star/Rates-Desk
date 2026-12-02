/* ---------- Rates Desk UI: Markets (Calendar, News, Auctions, Data): the nightly digest and what it means for the book ---------- */
D.calManual = D.calManual || []; D.auLocal = D.auLocal || []; D.feedLocal = D.feedLocal || null; D.askLast = D.askLast || null; if (D.autoFix === undefined) D.autoFix = true;
const FEED = { latest: null, days: [], status: 'waiting', err: '', fixNote: '', sample: undefined };
const IST = 330, DAY = 864e5;
const isoAdd = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const todayIST = () => new Date(Date.now() + IST * 6e4).toISOString().slice(0, 10);
const wdOf = s => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(s + 'T00:00:00Z').getUTCDay()];
const dayTxt = s => s ? `${wdOf(s)} ${E.fmtD(E.parseDate(s))}` : '—';
const linkTo = (u, label) => typeof u === 'string' && /^https:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(label || 'source')}</a>` : '';
const whenMs = c => { if (!c.date) return NaN; const [h, m] = (c.timeIST || '23:59').split(':').map(Number); return Date.parse(c.date + 'T00:00:00Z') + (h * 60 + m - IST) * 6e4; };
function untilTxt(ms) { const d = ms - Date.now(); if (!(d > 0)) return ''; const h = Math.floor(d / 3.6e6), m = Math.floor(d % 3.6e6 / 6e4); return h >= 48 ? `in ${Math.round(h / 24)} days` : h ? `in ${h} h ${m} min` : `in ${m} min`; }
const istStamp = s => { const t = Date.parse(s); if (!isFinite(t)) return ''; const d = new Date(t + IST * 6e4); return `${dayTxt(d.toISOString().slice(0, 10))}, ${d.toISOString().slice(11, 16)} IST`; };
const numTxt = x => { const a = Math.abs(x); return a >= 100 ? x.toFixed(0) : a >= 10 ? (+x.toFixed(1)).toString() : (+x.toFixed(2)).toString(); };
const valTxt = (v, unit) => v === null || v === undefined || v === '' ? '—' : typeof v === 'number' ? esc(numTxt(v) + (unit && unit !== 'K' && unit !== 'M' && unit !== 'B' ? (unit === '%' ? '%' : ' ' + unit) : unit || '')) : esc(String(v));
const TONE = { '-2': 'dovish', '-1': 'leans dovish', 0: 'neutral', 1: 'leans hawkish', 2: 'hawkish' };
const toneTxt = t => t === null || t === undefined ? '' : `${t > 0 ? '+' : t < 0 ? '−' : ''}${Math.abs(t)} ${TONE[t]}`;
const IMPTXT = { high: '●●● high', medium: '●●○ medium', low: '●○○ low' };
const MKCCY = ['USD', 'EUR', 'GBP', 'INR'];
const ccyPass = (sel, c) => !sel || (sel === 'other' ? !MKCCY.includes(c) : c === sel);
const cv = h => `<span class="cv">${h}</span>`;
const MKTSEL = [['', 'All'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR'], ['other', 'Other markets']];

/* the digest: the account copy written each night (db), or a file loaded on the Data tab, whichever is newer; plus the user's own entries */
function feedPick() { const a = FEED.latest, b = D.feedLocal ? R.feedNormalize(D.feedLocal) : null; if (!a) return b ? { f: b, src: 'file' } : null; if (!b) return { f: a, src: 'account' };
  return (b.generatedAt || b.asOf) > (a.generatedAt || a.asOf) ? { f: b, src: 'file' } : { f: a, src: 'account' }; }
function feedNow() { const p = feedPick(), f = R.feedMerge(p ? p.f : null, D.calManual); f.src = p ? p.src : 'none';
  const seen = new Set(f.auctions.map(a => a.id)); D.auLocal.forEach(a => { const n = R.feedNormalize({ auctions: [a] }).auctions[0]; if (n && !seen.has(n.id)) { f.auctions.push(n); seen.add(n.id); } }); return f; }
function feedSrcTxt(f) { const st = { waiting: 'Looking for the nightly digest in your Claude account…', slow: 'The nightly digest has not loaded yet: your Claude account may be unreachable from here.', none: 'The nightly digest is read from your Claude account when this page is open in Claude.', empty: 'No nightly digest has been written to your Claude account yet.', error: `The nightly digest could not be read (${FEED.err}).` };
  if (f.src === 'none') return st[FEED.status] || st.none;
  return `Digest for ${dayTxt(f.asOf)}${f.generatedAt ? `, written ${istStamp(f.generatedAt)}` : ''}, from ${f.src === 'file' ? 'a file you loaded' : 'your Claude account'}.${FEED.status === 'slow' && f.src === 'account' ? ' It may be out of date: the account has not answered yet.' : ''}${D.calManual.length ? ` Includes ${D.calManual.length} event${D.calManual.length > 1 ? 's' : ''} you entered.` : ''}`; }
const FIXMAP = { SOFR: ['USD', 'OIS'], ESTR: ['EUR', 'OIS'], '€STR': ['EUR', 'OIS'], SONIA: ['GBP', 'OIS'], MIBOR: ['INR', 'OIS'], EURIBOR1M: ['EUR', 'E1M'], EURIBOR3M: ['EUR', 'E3M'], EURIBOR6M: ['EUR', 'E6M'], E1M: ['EUR', 'E1M'], E3M: ['EUR', 'E3M'], E6M: ['EUR', 'E6M'] };
function fixTarget(x) { const k = String(x.index || '').toUpperCase().replace(/\s+/g, ''); if (FIXMAP[k]) return FIXMAP[k]; return k === 'OIS' && D.markets[x.ccy] ? [x.ccy, 'OIS'] : null; }
/* add fixings the desk does not have yet; never overwrites a fixing already on file */
function addFixings(list) { let n = 0; (list || []).forEach(x => { const t = fixTarget(x); if (!t || !isFinite(+x.rate) || !/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) return; D.fixings[t[0]] = D.fixings[t[0]] || {}; const o = D.fixings[t[0]][t[1]] = D.fixings[t[0]][t[1]] || {}; if (o[x.date] === undefined) { o[x.date] = +x.rate; n++; } }); return n; }
const MKTS_TABS = ['today', 'calendar', 'news', 'auctions', 'data'];
function feedChanged() { const f = FEED.latest;
  if (f && D.autoFix) { const key = `${f.generatedAt}|${f.asOf}`; if (key !== D.fixSeen) { D.fixSeen = key; const n = addFixings(f.fixings); FEED.fixNote = n ? `${n} new fixing${n > 1 ? 's' : ''} added to the desk from the ${E.fmtD(E.parseDate(f.asOf))} digest.` : ''; if (n) { changed(); return; } dsave(); } }
  MKTS_TABS.forEach(k => dirty.add(k)); try { renderHeader(); } catch (e) { /* header not ready */ } if (MKTS_TABS.includes(ACTIVE)) runMod(ACTIVE); }
async function feedInit() {
  if (!window.claude || typeof window.claude.use !== 'function') { FEED.status = 'none'; FEED.sample = null; feedChanged(); return; }
  window.claude.use('sample').then(s => { FEED.sample = typeof s === 'function' ? s : null; dirty.add('news'); if (ACTIVE === 'news') runMod('news'); }, () => { FEED.sample = null; });
  const timer = setTimeout(() => { if (FEED.status === 'waiting') { FEED.status = 'slow'; feedChanged(); } }, 10000);
  let db = null; try { db = await window.claude.use('db'); } catch (e) { db = null; }
  if (!db) { clearTimeout(timer); FEED.status = 'none'; feedChanged(); return; }
  try {
    db.doc('feed/latest').onSnapshot(s => { const cached = !!(s.metadata && s.metadata.fromCache); if (!cached) clearTimeout(timer);
      const d = s.exists ? s.data() : null; if (d) { FEED.latest = R.feedNormalize(d); FEED.status = 'ok'; } else if (!cached) { FEED.latest = null; FEED.status = 'empty'; } feedChanged(); },
    e => { clearTimeout(timer); FEED.status = 'error'; FEED.err = (e && e.code) || 'error'; feedChanged(); });
  } catch (e) { clearTimeout(timer); FEED.status = 'error'; FEED.err = e.message || 'error'; feedChanged(); }
  try { const q = await db.collection('feedday').orderBy('asOf', 'desc').limit(120).get(); FEED.days = q.docs.map(x => R.feedNormalize(x.data())).filter(Boolean); MKTS_TABS.forEach(k => dirty.add(k)); if (MKTS_TABS.includes(ACTIVE)) runMod(ACTIVE); } catch (e) { console.warn('digest history unavailable', e); }
}
/* the book's value change for +1 bp on every curve, by currency (computed once per change of book or market) */
let PV01 = null, PV01K = '';
function pv01Now() { const k = JSON.stringify([D.val, D.savedAt || 0, D.book.length]); if (k !== PV01K) { denv(); PV01 = R.bookPV01(D.book, D.markets, dval(), D.fixings); PV01K = k; } return PV01; }
const toUSD = (x, c) => D.markets[c] ? x / D.markets[c].fx : NaN;

/* ---------- Calendar ---------- */
M.calendar = {
  title: 'Calendar',
  html: () => `<div class="head2"><div><h2>Calendar</h2><p class="lede">Economic releases and central-bank meetings for USD, EUR, GBP and INR, with the consensus, the actual and the surprise. Claude rebuilds it each night from official calendars and news, with a link to every source. You can add or correct entries yourself.</p></div><div class="kpis" id="cl-kpi"></div></div>
  <p class="note" id="cl-src"></p>
  <div class="form">${fSel('cl-cc', 'Currency', MKTSEL, '')}${fSel('cl-im', 'Importance', [['high', 'High only'], ['hm', 'High and medium'], ['all', 'All']], 'hm')}${fSel('cl-wh', 'Show', [['all', 'Last week and next three weeks'], ['up', 'Coming up'], ['rel', 'Released, last two weeks']], 'all')}</div>
  <div id="cl-list"></div>
  <h3>Central-bank meetings: economists against the curve</h3><p class="note" id="cl-mn"></p><div class="scroll"><table class="stack" id="cl-mt"></table></div>
  <h3>What a move would do to the book</h3><p class="note">PV01 is the change in the live book's value if every curve in that currency rises 1 bp. A release that moves rates by the amount below changes the book by roughly PV01 times the move. Release-day statistics appear once the archive holds a few past releases and you have pasted rate history on the Relative value tab.</p>
  <div class="form">${fNum('cl-mv', 'Move to test', 10, { u: 'bp' })}</div><div class="scroll"><table class="stack" id="cl-ex"></table></div><p class="note" id="cl-exn"></p>
  <h3>Add or correct an event</h3><p class="note">Use this for an event the digest missed, or to type in an actual as soon as it is released. Your entries replace the digest's entry with the same ID and stay with your desk.</p>
  <div class="form" id="cl-f"><label class="f" for="cl-fd"><span>Date</span><input id="cl-fd" type="date" data-nolive="1"></label><label class="f" for="cl-ft"><span>Time (IST, 24 h)</span><input id="cl-ft" data-nolive="1" placeholder="19:00" inputmode="numeric"></label>
   <label class="f" for="cl-fc"><span>Currency</span><select id="cl-fc" data-nolive="1">${['USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY'].map(c => `<option>${c}</option>`).join('')}</select></label>
   <label class="f" for="cl-fn"><span>Event</span><input id="cl-fn" data-nolive="1" placeholder="CPI y/y"></label><label class="f" for="cl-fp"><span>Period</span><input id="cl-fp" data-nolive="1" placeholder="Nov"></label>
   <label class="f" for="cl-fi"><span>Importance</span><select id="cl-fi" data-nolive="1"><option value="high">High</option><option value="medium" selected>Medium</option><option value="low">Low</option></select></label>
   <label class="f" for="cl-fpv"><span>Previous</span><input id="cl-fpv" data-nolive="1" placeholder="3.0%"></label><label class="f" for="cl-fcs"><span>Consensus</span><input id="cl-fcs" data-nolive="1" placeholder="3.1%"></label><label class="f" for="cl-fa"><span>Actual</span><input id="cl-fa" data-nolive="1"></label></div>
  <div class="row"><button type="button" class="b" id="cl-save">Save event</button><button type="button" class="b g" id="cl-new">Clear the form</button><button type="button" class="b g" id="cl-del" hidden>Remove my entry</button><span class="note" id="cl-fm"></span></div>`,
  init() {
    ['cl-cc', 'cl-im', 'cl-wh'].forEach(id => $(id).addEventListener('change', () => this.list()));
    $('cl-mv').addEventListener('input', debounce(() => this.exposure()));
    $('cl-list').addEventListener('click', e => { const b = e.target.closest('button[data-ed]'); if (!b) return; const c = feedNow().calendar.find(x => x.id === b.dataset.ed); if (!c) return; this.edit = c.id; this.base = c;
      [['cl-fd', c.date], ['cl-ft', c.timeIST], ['cl-fc', c.ccy || 'USD'], ['cl-fn', c.event], ['cl-fp', c.period], ['cl-fi', c.importance], ['cl-fpv', c.previous ?? ''], ['cl-fcs', c.consensus ?? ''], ['cl-fa', c.actual ?? '']].forEach(([id, v]) => { $(id).value = v === null ? '' : String(v); });
      $('cl-del').hidden = !D.calManual.some(m => m.id === c.id); $('cl-fm').textContent = `Editing ${c.event}.`; $('cl-f').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    $('cl-new').addEventListener('click', () => { this.edit = null; this.base = null; ['cl-fd', 'cl-ft', 'cl-fn', 'cl-fp', 'cl-fpv', 'cl-fcs', 'cl-fa'].forEach(id => { $(id).value = ''; }); $('cl-del').hidden = true; $('cl-fm').textContent = ''; });
    $('cl-save').addEventListener('click', () => { const g = id => $(id).value.trim(), date = g('cl-fd'), ev = g('cl-fn');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !ev) { $('cl-fm').innerHTML = '<span class="err">A date and an event name are needed.</span>'; return; }
      const t = g('cl-ft'); if (t && !/^\d{1,2}:\d{2}$/.test(t)) { $('cl-fm').innerHTML = '<span class="err">Time as HH:MM in IST, for example 19:00.</span>'; return; }
      const id = this.edit || `my-${Date.now().toString(36)}`, cc = g('cl-fc'), base = this.base && this.base.id === id ? this.base : {}, cons = g('cl-fcs') || null;
      const entry = { id, date, timeIST: t ? t.padStart(5, '0') : '', ccy: cc, country: base.country || { USD: 'US', EUR: 'EA', GBP: 'UK', INR: 'IN' }[cc] || cc, event: ev, period: g('cl-fp'), importance: g('cl-fi'), unit: base.unit || '', previous: g('cl-fpv') || null, consensus: cons, actual: g('cl-fa') || null,
        consensusSource: base.consensusSource && String(base.consensus ?? '') === String(cons ?? '') ? base.consensusSource : cons ? 'entered by you' : '', source: base.source || '' };
      const i = D.calManual.findIndex(m => m.id === id); if (i >= 0) D.calManual[i] = entry; else D.calManual.push(entry); D.calManual = D.calManual.slice(-200); dsave(); this.edit = id; $('cl-del').hidden = false; $('cl-fm').textContent = 'Saved.'; this.run(); });
    $('cl-del').addEventListener('click', () => { if (!this.edit) return; D.calManual = D.calManual.filter(m => m.id !== this.edit); dsave(); $('cl-new').click(); $('cl-fm').textContent = 'Removed. The digest entry, if any, shows again.'; this.run(); });
  },
  run() { this.f = feedNow(); this.hist = R.surpriseHistory(FEED.days, this.f); const f = this.f, today = todayIST(), now = Date.now();
    $('cl-src').textContent = feedSrcTxt(f) + (FEED.fixNote ? ' ' + FEED.fixNote : '');
    const next = f.calendar.filter(c => c.importance === 'high' && c.status !== 'released' && (whenMs(c) > now || c.date >= today)).sort((a, b) => whenMs(a) - whenMs(b))[0];
    const rel = f.calendar.filter(c => c.status === 'released' && c.date >= isoAdd(today, -7) && c.date <= today), meet = f.meetings.filter(m => m.date >= today && m.date <= isoAdd(today, 30));
    $('cl-kpi').innerHTML = [kpi('Digest', f.asOf ? esc(E.fmtD(E.parseDate(f.asOf))) : 'none yet', '', f.src === 'file' ? 'from a file' : f.src === 'account' ? 'from your account' : ''),
      kpi('Next high-impact', next ? esc(`${next.ccy} ${next.event}`) : '—', 'm t', next ? esc(`${dayTxt(next.date)}${next.timeIST ? ' ' + next.timeIST + ' IST' : ''} ${untilTxt(whenMs(next))}`) : ''),
      kpi('Released, last 7 days', String(rel.length), '', `${rel.filter(c => isFinite(R.numOf(c.consensus))).length} with a consensus`), kpi('Meetings, next 30 days', String(meet.length), '', esc(meet.map(m => m.bank).join(', ')))].join('');
    this.list(); this.meetings(); this.exposure(); },
  list() { const f = this.f || feedNow(), cc = V('cl-cc'), im = V('cl-im'), wh = V('cl-wh'), today = todayIST(), now = Date.now();
    const lo = wh === 'up' ? today : isoAdd(today, wh === 'rel' ? -14 : -7), hi = wh === 'rel' ? today : isoAdd(today, 21);
    const ev = f.calendar.filter(c => ccyPass(cc, c.ccy) && (im === 'all' || c.importance === 'high' || (im === 'hm' && c.importance === 'medium')) && c.date >= lo && c.date <= hi && (wh !== 'rel' || c.status === 'released') && (wh !== 'up' || c.status !== 'released'));
    if (!ev.length) { $('cl-list').innerHTML = `<p class="note">${f.calendar.length ? 'Nothing matches these filters.' : 'No events yet. The nightly digest fills this in; you can also add events below.'}</p>`; return; }
    const by = {}; ev.forEach(c => { (by[c.date] = by[c.date] || []).push(c); });
    $('cl-list').innerHTML = Object.keys(by).sort().map(d => `<h4 class="dh">${esc(dayTxt(d))}${d === today ? ' <span class="tag ok">today</span>' : ''}</h4><div class="scroll"><table class="stack ev"><thead><tr><th>Time (IST)</th><th class="w">Event</th><th>Previous</th><th>Consensus</th><th>Actual</th><th>Surprise</th><th></th></tr></thead><tbody>${by[d].map(c => { const s = R.surpriseOf(c, this.hist || {}), soon = c.status !== 'released' && whenMs(c) > now && whenMs(c) - now < 6 * 3.6e6;
      return `<tr class="${c.importance === 'high' ? 'hi' : ''}"><td data-l="Time (IST)">${cv(`${esc(c.timeIST || 'tbc')}${soon ? ` <small class="pm">${esc(untilTxt(whenMs(c)))}</small>` : ''}`)}</td><td class="w" data-l="Event">${cv(`<b>${esc(c.ccy)}</b> ${esc(c.event)}${c.period ? ` <span class="ref">${esc(c.period)}</span>` : ''}<br><small class="imp-${esc(c.importance)}">${IMPTXT[c.importance]}</small>${c.manual ? ' <span class="tag">yours</span>' : ''}`)}</td>
        <td data-l="Previous">${valTxt(c.previous, c.unit)}</td><td data-l="Consensus">${cv(`${valTxt(c.consensus, c.unit)}${c.consensusSource ? `<br><small class="ref">${esc(c.consensusSource)}</small>` : ''}`)}</td><td data-l="Actual"><b>${valTxt(c.actual, c.unit)}</b></td>
        <td data-l="Surprise">${cv(s ? `${s.s > 0 ? '+' : s.s < 0 ? '−' : ''}${esc(numTxt(Math.abs(s.s)))}${isFinite(s.z) ? `<br><small class="ref">${s.z >= 0 ? '+' : '−'}${Math.abs(s.z).toFixed(1)} sd over ${s.n}</small>` : ''}` : '—')}</td>
        <td data-l="">${cv(`${linkTo(c.source, 'source')} <button type="button" class="b g lk" data-ed="${esc(c.id)}">Edit</button>`)}</td></tr>`; }).join('')}</tbody></table></div>`).join(''); },
  meetings() { const f = this.f || feedNow(), today = todayIST(), ms = f.meetings.filter(m => m.date >= isoAdd(today, -1)).sort((a, b) => a.date.localeCompare(b.date));
    if (!ms.length) { $('cl-mt').innerHTML = ''; $('cl-mn').textContent = 'No meetings in the digest yet.'; return; }
    let rows = []; try { rows = R.meetingGaps(denv(), ms); } catch (e) { rows = ms.map(m => ({ ...m, priced: null })); }
    const dates = [...new Set(rows.filter(r => r.priced !== null).map(r => r.ccy))].map(c => { const oc = D.markets[c].curves.find(x => x.role === 'ois'); return `${c} ${oc ? oc.asOf : ''}`; });
    $('cl-mn').textContent = `Economists' calls and the reported market pricing (futures-implied odds turned into basis points) come from the digest. The desk column is the step your own OIS curve prices for that decision (the Policy tab's path fit), from curve data dated ${dates.join('; ') || '—'}: it is only as fresh as those quotes. Gap = desk curve minus economists: positive means the curve prices higher rates than economists expect. The curve's step also picks up any change in the overnight rate's spread to the policy rate, which matters most for INR (MIBOR trades above the repo rate).`;
    const bp = x => x === null || x === undefined || !isFinite(x) ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)} bp`;
    table('cl-mt', ['Bank', 'Decision', 'Economists expect', 'Market (reported)', 'Desk curve prices', 'Gap', 'Basis'], rows.map(r => [esc(r.bank), esc(dayTxt(r.date)), cv(`${esc(r.expected || '—')}${r.expectedBp !== null && r.expectedBp !== undefined ? ` (${r.expectedBp > 0 ? '+' : ''}${esc(String(r.expectedBp))} bp)` : ''}`),
      cv(`${bp(r.marketBp)}${r.marketBasis ? `<br><small class="ref">${esc(r.marketBasis)}</small>` : ''}`), r.priced === null || !isFinite(r.priced) ? '—' : bp(r.priced),
      isFinite(r.gap) && r.gap !== null ? `<b class="${Math.abs(r.gap) >= 5 ? 'pm' : ''}">${r.gap >= 0 ? '+' : '−'}${Math.abs(r.gap).toFixed(1)} bp</b>` : '—', cv(`<span class="w">${esc(r.basis || '')}</span> ${linkTo(r.source, 'source')}`)]), 'stack'); },
  exposure() { const mv = V('cl-mv'), f = this.f || feedNow(), today = todayIST(); $('cl-ex').innerHTML = '<tbody><tr><td>Computing the book\'s PV01…</td></tr></tbody>';
    clearTimeout(this.xt); this.xt = setTimeout(() => { let p; try { p = pv01Now(); } catch (e) { fail('cl-exn', e); return; }
      const rows = MKCCY.filter(c => isFinite(p[c])).map(c => { const nx = f.calendar.filter(x => x.ccy === c && x.importance === 'high' && x.date >= today && x.status !== 'released').slice(0, 2).map(x => `${x.event} ${E.fmtD(E.parseDate(x.date)).slice(0, -5)}`).join('; ');
        return [esc(c), esc(money(p[c], c)), esc(short(toUSD(p[c], c), 'USD')), isFinite(mv) ? esc(money(p[c] * mv, c)) : '—', isFinite(mv) ? esc(money(-p[c] * mv, c)) : '—', esc(nx || '—')]; });
      table('cl-ex', ['Currency', 'PV01', 'PV01 in USD', `Rates +${isFinite(mv) ? mv : '?'} bp`, `Rates −${isFinite(mv) ? mv : '?'} bp`, 'Next high-impact'], rows, 'stack');
      $('cl-exn').textContent = this.eventStats(); }, 30); },
  /* average absolute daily move on past release days of each high-impact event against all days, from the pasted history (bp) */
  eventStats() { const f = this.f || feedNow(), out = [], seen = new Set();
    const dates = {}; [...FEED.days, f].forEach(d => (d.calendar || []).forEach(c => { if (c.importance !== 'high' || c.status !== 'released') return; const k = `${c.ccy}|${c.event}`; (dates[k] = dates[k] || new Set()).add(c.date); }));
    Object.entries(dates).forEach(([k, s]) => { const [c, ev] = k.split('|'); if (s.size < 3 || seen.has(k)) return; seen.add(k); let H = null; try { H = D.hist && D.hist[c] ? R.parseHistory(D.hist[c]) : null; } catch (e) { H = null; } if (!H) return;
      const m = R.eventDayMoves(H, [...s], H.cols.filter(x => ['2Y', '10Y'].includes(x))); if (!m) return; const parts = Object.entries(m).filter(([, v]) => isFinite(v.on)).map(([col, v]) => `${col} ${v.on.toFixed(1)} bp against ${v.all.toFixed(1)} bp on an average day`); if (parts.length) out.push(`${c} ${ev} (${s.size} releases): ${parts.join(', ')}.`); });
    return out.length ? 'Typical moves on release days: ' + out.join(' ') : 'No release-day statistics yet: they need at least three archived releases of an event and rate history for its currency.'; }
};

/* ---------- News ---------- */
const VDIR = ['lower', 'higher', 'steeper', 'flatter', 'wider', 'tighter', 'unchanged'];
M.news = {
  title: 'News',
  html: () => `<div class="head2"><div><h2>News</h2><p class="lede">Central-bank communication, market news and public bank commentary, summarised each night by Claude with a link to every source. Tone runs from −2 to +2: negative points to lower rates (dovish), positive to higher rates (hawkish).</p></div><div class="kpis" id="nw-kpi"></div></div>
  <p class="note" id="nw-src"></p>
  <div class="form">${fSel('nw-cc', 'Currency', MKTSEL, '')}${fSel('nw-tp', 'Topic', [['', 'All'], ...['data', 'central bank', 'fiscal', 'supply', 'geopolitics', 'credit', 'markets', 'other'].map(t => [t, t[0].toUpperCase() + t.slice(1)])], '')}${fSel('nw-rl', 'Relevance to rates', [['1', 'All'], ['2', 'Medium and high'], ['3', 'High only']], '1')}</div>
  <h3>Central banks</h3><div class="nl" id="nw-cb"></div>
  <h3>Market news</h3><div class="nl" id="nw-n"></div>
  <h3>Bank research and commentary (public)</h3><p class="note">Public material only: podcasts, published outlooks and press reports of bank forecasts. Full research from Goldman Sachs, Morgan Stanley or Barclays needs a client login; <a href="#data">Feeds and files</a> lists the routes.</p><div class="nl" id="nw-c"></div>
  <h3>Ask Claude: what could move next</h3>
  <div id="nw-ask"><p class="note">Claude reads this digest, the curves the desk is using and your book's PV01, then gives its reading of where rates could go and what that means for the book. It is analysis to test against your own view, not a trading signal. Each question uses your Claude usage.</p>
   <div class="form">${fSel('nw-hz', 'Horizon', [['week', 'Next week'], ['month', 'Next month'], ['quarter', 'Next quarter']], 'month')}${fSel('nw-tier', 'Depth', [['default', 'Standard'], ['complex', 'Deep (slower)'], ['quick', 'Quick']], 'default')}<label class="f" for="nw-q"><span>Your question (optional)</span><input id="nw-q" data-nolive="1" placeholder="Should I keep the 2s10s steepener into CPI?"></label></div>
   <div class="row"><button type="button" class="b" id="nw-go">Ask Claude</button><button type="button" class="b g" id="nw-stop" hidden>Stop</button><span class="note" id="nw-am"></span></div><div id="nw-ans"></div></div>`,
  init() { ['nw-cc', 'nw-tp', 'nw-rl'].forEach(id => $(id).addEventListener('change', () => this.run()));
    $('nw-go').addEventListener('click', () => this.ask()); $('nw-stop').addEventListener('click', () => { if (this.ctl) this.ctl.abort(); }); },
  run() { const f = feedNow(), cc = V('nw-cc'), tp = V('nw-tp'), rl = +V('nw-rl'), today = todayIST();
    $('nw-src').textContent = feedSrcTxt(f);
    const days = [...FEED.days, f], banks = [['Fed', 'USD'], ['ECB', 'EUR'], ['BoE', 'GBP'], ['RBI', 'INR']];
    $('nw-kpi').innerHTML = banks.map(([b]) => { const t = R.toneIndex(days, b, today, 30); return kpi(`${b} tone, 30 days`, t ? `${t.tone >= 0 ? '+' : '−'}${Math.abs(t.tone).toFixed(1)}` : '—', t && t.tone > 0.3 ? 'm' : t && t.tone < -0.3 ? 'n' : '', t ? `${t.n} item${t.n > 1 ? 's' : ''}` : 'no items'); }).join('');
    const item = (meta, body, src) => `<article><p class="meta">${meta}</p><p>${body}</p>${src ? `<p class="ref">${src}</p>` : ''}</article>`;
    const cb = f.cb.filter(x => ccyPass(cc, x.ccy) && (!tp || tp === 'central bank')).sort((a, b) => b.date.localeCompare(a.date));
    $('nw-cb').innerHTML = cb.length ? cb.map(x => item(`${esc(dayTxt(x.date))} · <b>${esc(x.bank)}</b>${x.who ? ' · ' + esc(x.who) : ''}${x.kind ? ' · ' + esc(x.kind) : ''}${x.tone !== null ? ` · <span class="${x.tone > 0 ? 'pm' : x.tone < 0 ? 'pn' : ''}">${esc(toneTxt(x.tone))}</span>` : ''}`, esc(x.summary) + (x.toneWhy ? ` <span class="ref">Tone: ${esc(x.toneWhy)}</span>` : ''), linkTo(x.source, 'Read the source'))).join('') : '<p class="note">Nothing here yet.</p>';
    const nw = f.news.filter(x => ccyPass(cc, x.ccy) && (!tp || x.topic === tp) && x.relevance >= rl).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.relevance - a.relevance);
    $('nw-n').innerHTML = nw.length ? nw.map(x => item(`${esc(x.date ? dayTxt(x.date) : '')}${x.ccy ? ' · <b>' + esc(x.ccy) + '</b>' : ''} · ${esc(x.topic)} · relevance ${'●'.repeat(x.relevance)}${'○'.repeat(3 - x.relevance)}${x.tone !== null ? ` · <span class="${x.tone > 0 ? 'pm' : x.tone < 0 ? 'pn' : ''}">${esc(toneTxt(x.tone))}</span>` : ''}`, esc(x.summary), linkTo(x.source, x.publisher || 'source'))).join('') : '<p class="note">Nothing matches these filters.</p>';
    const cm = f.commentary.filter(x => !cc || !x.view || !x.view.ccy || ccyPass(cc, x.view.ccy)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    $('nw-c').innerHTML = cm.length ? cm.map(x => item(`${x.date ? esc(dayTxt(x.date)) + ' · ' : ''}<b>${esc(x.firm)}</b>${x.kind ? ' · ' + esc(x.kind) : ''}${x.title ? ' · ' + esc(x.title) : ''}`, esc(x.summary) + (x.view && (x.view.direction || x.view.instrument) ? `<br><span class="ref">View: ${esc([x.view.ccy, x.view.instrument, x.view.direction, x.view.horizon].filter(Boolean).join(' · '))}</span>` : ''), linkTo(x.source, 'Read or listen'))).join('') : '<p class="note">Nothing here yet.</p>';
    const can = FEED.sample !== null; $('nw-ask').hidden = false; $('nw-go').disabled = !can || this.busy; if (!can && !this.busy) $('nw-am').textContent = 'Ask Claude works when this page is open in Claude.'; else if (!this.busy) $('nw-am').textContent = '';
    if (!this.busy && D.askLast && !$('nw-ans').dataset.shown) { this.show(D.askLast); } },
  context(hz) { const f = feedNow(), ev = denv(), today = todayIST(), end = isoAdd(today, hz === 'week' ? 7 : hz === 'month' ? 31 : 92), r1 = x => isFinite(x) && x !== null ? Math.round(x * 10) / 10 : null;
    let pv = {}; try { pv = pv01Now(); } catch (e) { pv = {}; }
    const curves = MKCCY.filter(c => D.markets[c] && ev.mkts[c]).map(c => { const mk = D.markets[c], mkt = ev.mkts[c], oc = mk.curves.find(x => x.role === 'ois'), sp = R.addBD(ev.val, mk.ois.spotLag, mk.cal), par = {};
      [2, 5, 10].forEach(y => { try { par[y + 'Y'] = Math.round(R.swapValue(mkt, R.swapDef(mk, sp, E.addMonths(sp, 12 * y, false), 'OIS'), 0).par * 1e6) / 1e4; } catch (e) { /* skip */ } });
      let path = []; try { path = R.policyFit(mkt, mk).path.filter(p => !p.synthetic).slice(1, 5).map(p => ({ decision: E.iso(p.dec), rate: Math.round(p.rate * 1e6) / 1e4, changeBp: r1(p.chg) })); } catch (e) { path = []; }
      return { ccy: c, curveDataAsOf: oc ? oc.asOf : '', oisParPct: par, policyPathPriced: path }; });
    let meetings = []; try { meetings = R.meetingGaps(ev, f.meetings.filter(m => m.date >= today)).map(m => ({ bank: m.bank, date: m.date, economists: m.expected, economistsBp: m.expectedBp, marketReportedBp: m.marketBp, marketBasis: m.marketBasis, deskCurvePricesBp: r1(m.priced), deskCurveGapBp: r1(m.gap) })); } catch (e) { meetings = []; }
    const hist = R.surpriseHistory(FEED.days, f), lv = D.book.filter(t => t.status !== 'terminated');
    return { today, horizon: { week: 'next week', month: 'next month', quarter: 'next quarter' }[hz], digestAsOf: f.asOf,
      calendar: f.calendar.filter(c => c.date >= isoAdd(today, -7) && c.date <= end && c.importance !== 'low').slice(0, 90).map(c => { const s = R.surpriseOf(c, hist); return { date: c.date, timeIST: c.timeIST, ccy: c.ccy, event: c.event + (c.period ? ` (${c.period})` : ''), importance: c.importance, previous: c.previous, consensus: c.consensus, actual: c.actual, surprise: s ? r1(s.s) : null }; }),
      meetings, centralBanks: f.cb.slice(0, 30).map(x => ({ bank: x.bank, date: x.date, who: x.who, kind: x.kind, summary: x.summary, tone: x.tone })),
      news: f.news.filter(x => x.relevance >= 2).slice(0, 40).map(x => ({ date: x.date, ccy: x.ccy, topic: x.topic, summary: x.summary, publisher: x.publisher, tone: x.tone })),
      commentary: f.commentary.slice(0, 20).map(x => ({ firm: x.firm, date: x.date, title: x.title, summary: x.summary, view: x.view })),
      auctions: f.auctions.filter(a => a.date >= isoAdd(today, -14) && a.date <= end).slice(0, 40).map(a => ({ country: a.country, date: a.date, security: a.security, status: a.status, sizeBn: a.sizeBn, highYield: a.highYield, bidToCover: a.bidToCover, tailBp: a.tailBp })),
      curves, book: { pv01ByCurrency: Object.fromEntries(Object.entries(pv).map(([c, v]) => [c, Math.round(v)])), pv01Meaning: 'change in value, in that currency, if every curve in the currency rises 1 bp', liveTrades: lv.slice(0, 40).map(t => ({ id: t.id, type: t.type, ccy: t.ccy, what: t.label || '', notional: t.notional || t.face || null })) } }; },
  async ask() { if (this.busy) return; let sample = FEED.sample; if (!sample) { $('nw-am').textContent = 'Ask Claude works when this page is open in Claude.'; return; }
    const hz = V('nw-hz'), q = $('nw-q').value.trim().slice(0, 500), tier = V('nw-tier'); let ctx; try { ctx = this.context(hz); } catch (e) { $('nw-am').innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
    const prompt = `You are helping a rates trader read tonight's market digest for his personal interest-rate book (swaps, swaptions, bonds in USD, EUR, GBP and INR). Work only from the JSON data below: you cannot browse, and must not add facts, figures or events that are not in it. Where the data is thin, stale or missing, say so plainly.

Horizon: the ${ctx.horizon} from ${ctx.today}.${q ? `\nHis question: ${q}` : ''}

Cover:
1. What the market prices against what economists and central banks signal (meetings: marketReportedBp and deskCurvePricesBp against economistsBp; deskCurve figures are from the curves dated in curves[].curveDataAsOf; tone of central-bank communication, -2 dovish to +2 hawkish).
2. The scheduled events most likely to move rates over the horizon, and why.
3. Your reading of likely direction for the front end and the long end by currency, with a rough size in basis points, a confidence, and what would prove it wrong.
4. What that means for this book, using its PV01 by currency (the value change in that currency if every curve rises 1 bp: a negative PV01 gains when rates fall).

Reply with only a JSON object in this shape:
{"headline": "one sentence", "summary": "3 to 5 sentences", "drivers": [{"when": "YYYY-MM-DD", "ccy": "USD", "what": "...", "why": "..."}], "views": [{"ccy": "USD", "instrument": "2Y OIS", "direction": "lower", "sizeBp": 10, "horizon": "1 month", "confidence": "medium", "why": "...", "wrongIf": "..."}], "book": "what it means for the positions, by currency", "policy": [{"bank": "Fed", "read": "..."}], "risks": ["..."], "caveats": "..."}
direction is one of: ${VDIR.join(', ')}. confidence is low, medium or high. Keep each text field under 70 words.

Data:
${JSON.stringify(ctx)}`;
    this.busy = true; this.ctl = new AbortController(); $('nw-go').disabled = true; $('nw-stop').hidden = false; $('nw-am').textContent = 'Thinking… (this can take up to a minute)';
    try { const out = await sample.json(prompt, { modelTier: tier, signal: this.ctl.signal, cache: false, onText: () => { $('nw-am').textContent = 'Writing…'; } });
      if (!out || typeof out !== 'object' || Array.isArray(out)) throw { code: 'invalid_json', message: 'not an object' };
      D.askLast = { at: new Date().toISOString(), asOf: ctx.digestAsOf, horizon: ctx.horizon, q, tier, out }; dsave(); this.show(D.askLast); $('nw-am').textContent = '';
    } catch (e) { const code = e && e.code; $('nw-am').innerHTML = code === 'cancelled' ? 'Stopped.' : `<span class="err">${esc({ not_granted: 'Claude was not allowed for this page.', rate_limited: 'Too many requests or a usage limit: try again later.', invalid_json: 'The answer did not come back in the expected form: try again.', refused: 'Claude declined this request.', session_expired: 'Sign in to Claude again.', prompt_too_large: 'The digest is too large to send: narrow the horizon.' }[code] || 'Claude could not answer just now: try again.')}</span>`;
      if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code)) FEED.sample = null; }
    this.busy = false; $('nw-go').disabled = FEED.sample === null; $('nw-stop').hidden = true; },
  show(a) { const o = a.out || {}, S = x => typeof x === 'string' ? esc(x.slice(0, 900)) : '', arr = x => Array.isArray(x) ? x.slice(0, 12) : [];
    const views = arr(o.views).filter(v => v && typeof v === 'object'), drivers = arr(o.drivers).filter(v => v && typeof v === 'object'), pol = arr(o.policy).filter(v => v && typeof v === 'object');
    $('nw-ans').dataset.shown = '1';
    $('nw-ans').innerHTML = `<div class="cmp ask"><p class="ref">Claude's reading of the ${a.asOf ? esc(E.fmtD(E.parseDate(a.asOf))) : ''} digest, ${esc(istStamp(a.at))}, horizon: ${S(a.horizon)}${a.q ? `. Question: ${S(a.q)}` : ''}. Analysis to test against your own view, not a trading signal.</p>
      ${o.headline ? `<p><b>${S(o.headline)}</b></p>` : ''}${o.summary ? `<p>${S(o.summary)}</p>` : ''}
      ${views.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Market</th><th>Direction</th><th>Size</th><th>Horizon</th><th>Confidence</th><th class="w">Why, and what would prove it wrong</th></tr></thead><tbody>${views.map(v => `<tr><td data-l="Market">${S(v.ccy)} ${S(v.instrument)}</td><td data-l="Direction">${VDIR.includes(v.direction) ? esc(v.direction) : '—'}</td><td data-l="Size">${isFinite(+v.sizeBp) && v.sizeBp !== null ? esc(String(Math.round(+v.sizeBp))) + ' bp' : '—'}</td><td data-l="Horizon">${S(v.horizon)}</td><td data-l="Confidence">${['low', 'medium', 'high'].includes(v.confidence) ? esc(v.confidence) : '—'}</td><td class="w" data-l="Why">${S(v.why)}${v.wrongIf ? `<br><span class="ref">Wrong if: ${S(v.wrongIf)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${o.book ? `<h4>For the book</h4><p>${S(o.book)}</p>` : ''}
      ${drivers.length ? `<h4>What to watch</h4><ul>${drivers.map(d => `<li>${d.when ? esc(dayTxt(String(d.when).slice(0, 10))) + ': ' : ''}<b>${S(d.ccy)} ${S(d.what)}</b>${d.why ? ' · ' + S(d.why) : ''}</li>`).join('')}</ul>` : ''}
      ${pol.length ? `<h4>Central banks</h4><ul>${pol.map(p => `<li><b>${S(p.bank)}</b>: ${S(p.read)}</li>`).join('')}</ul>` : ''}
      ${arr(o.risks).length ? `<h4>Risks</h4><ul>${arr(o.risks).map(r => `<li>${S(r)}</li>`).join('')}</ul>` : ''}${o.caveats ? `<p class="ref">${S(o.caveats)}</p>` : ''}</div>`; }
};

/* ---------- Auctions ---------- */
M.auctions = {
  title: 'Auctions',
  html: () => `<div class="head2"><div><h2>Auctions</h2><p class="lede">Government bond auctions: what is coming and how recent ones went. Results come straight from the issuers' own sites for the US (TreasuryDirect), UK (DMO), Germany (Finanzagentur), Japan (MoF), Spain (Tesoro) and India (RBI, including T-bills and state loans), and from the nightly digest for other markets. A tail is the high yield minus the yield where the bond traded just before the auction; a positive tail means weak demand.</p></div><div class="kpis" id="au-kpi"></div></div>
  <p class="note" id="au-src"></p>
  <div class="form">${fSel('au-ct', 'Country', [['', 'All']], '')}${fSel('au-hz', 'Window', [['14', 'Two weeks each way'], ['45', 'Six weeks each way'], ['999', 'Everything on file']], '14')}</div>
  <h3>Coming up</h3><div class="scroll"><table class="stack" id="au-up"></table></div>
  <h3>Results</h3><div class="scroll"><table class="stack" id="au-res"></table></div>
  <h3>Cover ratio over time</h3><div class="form">${fSel('au-bk', 'Issuer and maturity', [['', '—']], '')}</div><div class="fig sm" id="au-fig"></div><p class="note" id="au-hn"></p>`,
  init() { ['au-ct', 'au-hz'].forEach(id => $(id).addEventListener('change', () => this.run())); $('au-bk').addEventListener('change', () => this.chart()); },
  run() { const f = auFeed(feedNow()), today = todayIST(), ct = V('au-ct'), hz = +V('au-hz'), lo = isoAdd(today, -hz), hi = isoAdd(today, hz);
    $('au-src').textContent = feedSrcTxt(f) + (D.auLocal.length ? ` ${D.auLocal.length} auction records came from the laptop file.` : '');
    const cs = [...new Set(f.auctions.map(a => a.country).filter(Boolean))].sort(); $('au-ct').innerHTML = [['', 'All'], ...cs.map(c => [c, c])].map(([v, l]) => `<option value="${esc(v)}"${v === ct ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const all = f.auctions.filter(a => (!ct || a.country === ct) && a.date >= lo && a.date <= hi), up = all.filter(a => a.status !== 'results' && a.date >= isoAdd(today, -1)).sort((a, b) => a.date.localeCompare(b.date)), res = all.filter(a => a.status === 'results').sort((a, b) => b.date.localeCompare(a.date));
    this.H = R.auctionHistory(FEED.days, f); const bucketOf = a => Object.keys(this.H).find(k => this.H[k].some(x => x.id === a.id));
    const wk = up.filter(a => a.date <= isoAdd(today, 7));
    $('au-kpi').innerHTML = [kpi('Next 7 days', String(wk.length), '', esc([...new Set(wk.map(a => a.country))].join(', '))), kpi('Results on file', String(res.length), ''), kpi('Weakest cover, recent', (() => { const r = res.filter(a => isFinite(a.bidToCover) && a.bidToCover !== null).sort((a, b) => a.bidToCover - b.bidToCover)[0]; return r ? esc(r.bidToCover.toFixed(2)) : '—'; })(), 'm', (() => { const r = res.filter(a => isFinite(a.bidToCover) && a.bidToCover !== null).sort((a, b) => a.bidToCover - b.bidToCover)[0]; return r ? esc(`${r.country} ${r.security}`) : ''; })())].join('');
    const sz = a => a.sizeBn !== null && isFinite(a.sizeBn) ? `${numTxt(a.sizeBn)} bn ${a.ccy}` : '—';
    table('au-up', ['Date', 'Country', 'Security', 'Size', 'Notes'], up.map(a => [esc(dayTxt(a.date)), esc(a.country), cv(`${esc(a.security)} ${linkTo(a.source, 'source')}`), esc(sz(a)), cv(`<span class="w">${esc(a.notes) || '—'}</span>`)]), 'stack');
    if (!up.length) $('au-up').innerHTML = '<tbody><tr><td>None in this window.</td></tr></tbody>';
    table('au-res', ['Date', 'Country', 'Security', 'Size', 'High yield', 'Cover', 'Against average', 'Tail', 'Notes'], res.map(a => { const b = bucketOf(a), prev = b ? this.H[b].filter(x => x.date < a.date && isFinite(x.bidToCover) && x.bidToCover !== null) : [], avg = prev.length ? prev.reduce((s, x) => s + x.bidToCover, 0) / prev.length : NaN;
      return [esc(dayTxt(a.date)), esc(a.country), cv(`${esc(a.security)} ${linkTo(a.source, 'source')}`), esc(sz(a)), a.highYield !== null && isFinite(a.highYield) ? esc(a.highYield.toFixed(3)) + '%' : '—', a.bidToCover !== null && isFinite(a.bidToCover) ? esc(a.bidToCover.toFixed(2)) : '—',
        isFinite(avg) && a.bidToCover !== null ? cv(`<span class="${a.bidToCover < avg ? 'pm' : 'pn'}">${a.bidToCover >= avg ? '+' : '−'}${Math.abs(a.bidToCover - avg).toFixed(2)}</span> <small class="ref">over ${prev.length}</small>`) : '—', a.tailBp !== null && isFinite(a.tailBp) ? `${a.tailBp > 0 ? '+' : a.tailBp < 0 ? '−' : ''}${Math.abs(a.tailBp).toFixed(1)} bp` : '—', cv(`<span class="w">${esc(a.notes) || '—'}</span>`)]; }), 'stack');
    if (!res.length) $('au-res').innerHTML = '<tbody><tr><td>No results in this window yet.</td></tr></tbody>';
    const keys = Object.keys(this.H).filter(k => this.H[k].length >= 2).sort(), cur = V('au-bk');
    $('au-bk').innerHTML = (keys.length ? keys : ['']).map(k => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(k || 'Builds up as results are archived')}</option>`).join(''); this.chart(); },
  chart() { const k = V('au-bk'), h = (this.H || {})[k], el = $('au-fig'); if (!h || h.length < 2) { el.innerHTML = ''; $('au-hn').textContent = 'The chart needs at least two archived results for the same issuer and maturity bucket.'; return; }
    const pts = h.filter(a => isFinite(a.bidToCover) && a.bidToCover !== null).map(a => [E.parseDate(a.date), a.bidToCover]);
    plot(el, { label: `Bid-to-cover, ${k}`, series: [{ pts, c: C.pr, main: true }, { pts, c: C.pr, dots: true }], xf: t => E.fmtD(t).slice(0, -5), yf: t => (+t).toFixed(2) });
    $('au-hn').textContent = `${k}: ${pts.length} results from ${E.fmtD(pts[0][0])} to ${E.fmtD(pts[pts.length - 1][0])}. Cover ratio = bids received ÷ amount sold.`; }
};

/* ---------- Data ---------- */
const SOURCES = [
  ['Free, in use', 'Official statistics: BLS and BEA (US), Eurostat (euro area), ONS (UK), MoSPI (India)', 'Release dates and actual figures', 'Nightly digest', 'Each figure links to its release.'],
  ['Free, in use', 'Central banks: Federal Reserve, ECB, Bank of England, Reserve Bank of India', 'Meeting dates, statements, minutes, speeches', 'Nightly digest', 'Tone is Claude\'s reading, with the reason given.'],
  ['Free, in use', 'News previews and polls as published (for example Reuters polls)', 'Consensus forecasts', 'Nightly digest', 'Each consensus names its outlet.'],
  ['Free, in use', 'FRED (St. Louis Fed): SOFR, EFFR, €STR, SONIA and Treasury par yields', 'Overnight fixings, US Treasury curve, rate history', 'Laptop: fetch_market.py', 'Published with a lag of a day or more.'],
  ['Free, in use', 'Bank of England statistical database', 'Gilt par yields (5, 10, 20 years), SONIA', 'Laptop: fetch_market.py', ''],
  ['Free, in use', 'TreasuryDirect', 'US auction schedule and results', 'Laptop: fetch_market.py', ''],
  ['Free, in use', 'UK DMO, German Finance Agency, RBI, Agence France Trésor and other debt offices', 'Auction calendars and results', 'Nightly digest', ''],
  ['Free, in use', 'Bank of Finland (EURIBOR), FBIL (MIBOR)', 'Term and overnight fixings', 'Nightly digest', 'New fixings are added to the desk automatically (setting below).'],
  ['Free, in use', 'Public bank commentary: Morgan Stanley "Thoughts on the Market", Goldman Sachs "Exchanges" and Insights, Barclays Insights', 'Views and outlooks', 'Nightly digest', 'Summaries in Claude\'s words with a link.'],
  ['Free, later', 'DTCC public swap data', 'Reported swap trades: volumes and levels', 'Not wired yet', ''],
  ['About $200 a month', 'Trading Economics API', 'Calendar with consensus and actuals as data, plus bond yields', 'Would feed the nightly digest directly', 'Check current plans and terms before buying.'],
  ['Institutional', 'Bloomberg Terminal', 'ECO calendar with surveys, implied policy paths, broker research you are entitled to', 'Desk subscription', 'Roughly $30,000 a year per user.'],
  ['Institutional', 'LSEG Workspace or FactSet', 'Real-time rates, Reuters polls, estimates', 'Connectors exist in Claude (not connected)', ''],
  ['Institutional', 'AlphaSense with Wall Street Insights', 'Broker research, including Morgan Stanley, Barclays, Goldman Sachs and Citi', 'Subscription', ''],
  ['Institutional', 'Broker research portals (Goldman Sachs Marquee, Morgan Stanley Matrix, Barclays Live)', 'Full research, data and analytics', 'Needs a client relationship with the bank', ''],
  ['Not used', 'Forex Factory', 'Economic calendar', '—', 'Its terms do not allow copying or republishing its data, so the desk builds its own calendar from official sources.'],
  ['Not used', 'Work systems and data (Barclays, Bloomberg at work, Morgan Stanley)', '—', '—', 'Licensed to the employer: keep them out of this personal desk.']];
M.data = {
  title: 'Data',
  html: () => `<div class="head2"><div><h2>Feeds and files</h2><p class="lede">Where the desk's data comes from, how fresh it is, and how to bring in more. News, calendar, auctions and fixings arrive each night from a scheduled Claude task. Exact curve and fixing numbers come from the laptop kit's fetch_market.py.</p></div><div class="kpis" id="da-kpi"></div></div>
  <h3>Nightly digest</h3><p class="note" id="da-st"></p><div class="scroll"><table class="stack" id="da-t"></table></div>
  ${fChk('da-auto', 'Add new fixings from the digest to the desk automatically (a fixing already on file is never changed)', true)}
  <h3>Load a digest or a market file</h3><p class="note">Use this for the file fetch_market.py writes on the laptop, or for a digest file if the nightly task could not reach your account.</p>
  <div class="row"><label class="f" for="da-file"><span>Choose a file</span><input id="da-file" type="file" accept=".json,application/json" data-nolive="1"></label><button type="button" class="b g" id="da-read">Read the box below</button><button type="button" class="b g" id="da-forget">Forget the loaded digest</button></div>
  <textarea id="da-json" data-nolive="1" aria-label="Digest or market file" placeholder="Or paste the file's text here"></textarea><div id="da-prev"></div>
  <h3>Sources and the upgrade path</h3><div class="scroll"><table class="stack" id="da-src"></table></div>`,
  init() { $('da-auto').addEventListener('change', () => { D.autoFix = $('da-auto').checked; dsave(); });
    $('da-file').addEventListener('change', async () => { const fl = $('da-file').files && $('da-file').files[0]; if (!fl) return; if (fl.size > 5e6) { this.msg('err', 'That file is over 5 MB.'); return; } try { this.read(await fl.text()); } catch (e) { this.msg('err', e.message); } });
    $('da-read').addEventListener('click', () => this.read($('da-json').value));
    $('da-forget').addEventListener('click', () => { D.feedLocal = null; dsave(); this.msg('', 'The loaded digest is forgotten; the account copy is used.'); MKTS_TABS.forEach(k => dirty.add(k)); this.run(); });
    $('da-prev').addEventListener('click', e => { if (e.target.id === 'da-apply') this.apply(); }); },
  msg(cls, t) { $('da-prev').innerHTML = `<p class="${cls === 'err' ? 'err' : 'note'}">${esc(t)}</p>`; },
  read(text) { let o; try { o = JSON.parse(String(text || '').trim()); } catch (e) { this.msg('err', 'That is not valid JSON.'); return; }
    if (o && o.kind === 'rates-desk-market') { this.mf = o; this.preview(); return; }
    const n = R.feedNormalize(o); if (!n || !(n.calendar.length + n.cb.length + n.news.length + n.auctions.length + n.commentary.length)) { this.msg('err', 'This is neither a digest nor a market file from the kit.'); return; }
    D.feedLocal = o; dsave(); MKTS_TABS.forEach(k => dirty.add(k)); this.run(); this.msg('', `Digest for ${n.asOf || 'an unknown date'} loaded: ${n.calendar.length} events, ${n.news.length} news items, ${n.auctions.length} auctions. It is used while it is newer than the account copy.`); },
  preview() { const o = this.mf, fx = Array.isArray(o.fixings) ? o.fixings : [], gv = Array.isArray(o.govt) ? o.govt : [], au = Array.isArray(o.auctions) ? o.auctions : [], hs = o.hist && typeof o.hist === 'object' ? o.hist : {};
    let newFx = 0; fx.forEach(x => { const t = fixTarget(x); if (t && !((D.fixings[t[0]] || {})[t[1]] || {})[x.date]) newFx++; });
    const rows = [], chk = (id, on, label) => `<label class="c" for="${id}"><input id="${id}" type="checkbox"${on ? ' checked' : ''}><span>${label}</span></label>`;
    if (fx.length) rows.push(chk('da-m-fx', newFx > 0, esc(`Add ${newFx} new fixings (of ${fx.length} in the file; ${[...new Set(fx.map(x => x.name || x.index))].join(', ')})`)));
    gv.forEach((g, i) => { const m = D.markets[g.ccy], c = m && m.curves.find(x => x.id === g.curve); if (!c || !g.quotes) return; rows.push(chk(`da-m-g${i}`, !g.proxy, esc(`${g.proxy ? 'Proxy, off by default: r' : 'R'}eplace the ${c.label} quotes (now ${c.asOf}) with ${Object.keys(g.quotes).length} quotes as of ${/^\d{4}-\d{2}-\d{2}$/.test(g.asOf || '') ? E.fmtD(E.parseDate(g.asOf)) : g.asOf} from ${g.source}`))); });
    Object.entries(hs).forEach(([c, t]) => { if (!D.markets[c] || typeof t !== 'string') return; let n = 0; try { n = R.parseHistory(t).dates.length; } catch (e) { return; } rows.push(chk(`da-m-h${c}`, true, esc(`Replace the ${c} rate history on the Relative value tab with ${n} days from the file`))); });
    if (au.length) rows.push(chk('da-m-au', true, esc(`Keep ${au.length} auction records for the Auctions tab`)));
    $('da-prev').innerHTML = rows.length ? `<div class="cmp"><p><b>Market file written ${esc(istStamp(o.generatedAt) || '')}</b></p>${rows.join('')}${(o.notes || []).length ? `<p class="ref">${(o.notes || []).slice(0, 8).map(x => esc(String(x))).join('<br>')}</p>` : ''}<div class="row"><button type="button" class="b" id="da-apply">Apply the ticked items</button></div></div>` : '<p class="err">The file holds nothing the desk can use.</p>'; },
  apply() { const o = this.mf; if (!o) return; const done = [];
    if ($('da-m-fx') && $('da-m-fx').checked) { const n = addFixings(o.fixings); done.push(`${n} fixings added`); }
    (o.govt || []).forEach((g, i) => { const box = $(`da-m-g${i}`); if (!box || !box.checked) return; const c = D.markets[g.ccy].curves.find(x => x.id === g.curve);
      const q = Object.entries(g.quotes).filter(([t, r]) => isFinite(+r) && /^\d+[MY]$/.test(t)).map(([t, r]) => ({ type: /M$/.test(t) && +t.slice(0, -1) <= 12 && g.ccy === 'USD' ? 'bill' : 'bond', tenor: t, rate: +r })).sort((a, b) => R.tenorYears(R.tenor(a.tenor)) - R.tenorYears(R.tenor(b.tenor)));
      if (q.length < 2) return; c.quotes = q; c.asOf = E.fmtD(E.parseDate(g.asOf)); c.source = String(g.source || 'market file').slice(0, 200); done.push(`${c.label} updated`); });
    Object.entries(o.hist || {}).forEach(([c, t]) => { const box = $(`da-m-h${c}`); if (!box || !box.checked) return; const keep = String(t).split(/\r?\n/).filter(Boolean); D.hist[c] = [keep[0], ...keep.slice(1).slice(-800)].join('\n'); done.push(`${c} history replaced`); });
    if ($('da-m-au') && $('da-m-au').checked) { const m = new Map(D.auLocal.map(a => [a.id, a])); R.feedNormalize({ auctions: o.auctions }).auctions.forEach(a => m.set(a.id, a)); D.auLocal = [...m.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 150); done.push('auctions kept'); }
    this.mf = null; $('da-prev').innerHTML = `<p class="note">${esc(done.join('; ') || 'Nothing applied')}.</p>`; MKTS_TABS.forEach(k => dirty.add(k)); changed(); },
  run() { const f = feedNow(), a = FEED.latest; $('da-auto').checked = D.autoFix !== false;
    $('da-kpi').innerHTML = [kpi('Account digest', a ? esc(E.fmtD(E.parseDate(a.asOf))) : '—', '', a && a.generatedAt ? esc(istStamp(a.generatedAt)) : esc(FEED.status)), kpi('Days archived', String(FEED.days.length), '', 'for surprise and auction history'), kpi('Loaded file', D.feedLocal ? esc(R.feedNormalize(D.feedLocal).asOf || 'yes') : 'none', ''), kpi('Your calendar entries', String(D.calManual.length), '')].join('');
    $('da-st').textContent = feedSrcTxt(f) + (FEED.fixNote ? ' ' + FEED.fixNote : '');
    const cnt = x => x ? `${x.calendar.length} events, ${x.meetings.length} meetings, ${x.cb.length} central-bank items, ${x.news.length} news, ${x.commentary.length} commentary, ${x.auctions.length} auctions, ${x.fixings.length} fixings` : '—';
    table('da-t', ['Copy', 'As of', 'Written', 'Producer', 'Contents'], [['Your Claude account', a ? esc(a.asOf) : '—', a ? esc(istStamp(a.generatedAt)) : '—', a ? esc(a.producer || '') : '—', esc(cnt(a))], ['Loaded file', D.feedLocal ? esc(R.feedNormalize(D.feedLocal).asOf) : '—', D.feedLocal ? esc(istStamp(R.feedNormalize(D.feedLocal).generatedAt)) : '—', D.feedLocal ? esc(R.feedNormalize(D.feedLocal).producer || '') : '—', esc(D.feedLocal ? cnt(R.feedNormalize(D.feedLocal)) : '—')]], 'stack');
    table('da-src', ['Tier', 'Source', 'What', 'How it arrives', 'Note'], SOURCES.map(r => [`<b>${esc(r[0])}</b>`, `<span class="w">${esc(r[1])}</span>`, `<span class="w">${esc(r[2])}</span>`, esc(r[3]), `<span class="w">${esc(r[4])}</span>`]), 'stack'); }
};

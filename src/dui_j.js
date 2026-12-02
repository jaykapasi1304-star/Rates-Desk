/* ---------- Rates Desk UI, part J: bank controls and trader screens.
   Roles with maker-checker approval, a SHA-256 chained audit trail, Operations queues, a trader workspace
   (market watch, blotter grid, quick ticket), a command menu with shortcuts, official fixings, and the
   end-of-day close with independent price verification and sign-offs. ---------- */
const JROLES = [['trader', 'Trader'], ['mo', 'Middle office'], ['ops', 'Operations'], ['risk', 'Risk'], ['pc', 'Product control'], ['mv', 'Model validation']];
const JLAND = { trader: 'ws', mo: 'verify', ops: 'confirm', risk: 'limits', pc: 'eod', mv: 'inventory' };
const jRoleName = r => (JROLES.find(x => x[0] === r) || [r, r])[1];
D.role = D.role || 'trader'; D.audit = D.audit || []; D.eod = D.eod || {}; D.eodWork = D.eodWork || {}; D.mvStatus = D.mvStatus || {};
function jMigrate(st) { (st.book || []).forEach(t => { if (!t.wf) { t.wf = 'confirmed'; t.wfLog = [{ st: 'confirmed', role: 'system', ts: new Date().toISOString(), note: 'existing trade, taken as confirmed' }]; t.wfEv = (t.events || []).length; } });
  st.role = st.role || 'trader'; st.audit = st.audit || []; st.eod = st.eod || {}; st.eodWork = st.eodWork || {}; st.mvStatus = st.mvStatus || {}; }
jMigrate(D);
let JIDS = new Set(D.book.map(t => t.id));
{ const m0 = migrate; migrate = function (st) { m0(st); jMigrate(st); try { JIDS = new Set((st.book || []).map(t => t.id)); } catch (e) { /* first load */ } }; }
const jNow = () => new Date().toISOString().slice(0, 19) + 'Z';
function jToast(msg) { let el = $('toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('on'); clearTimeout(jToast.t); jToast.t = setTimeout(() => el.classList.remove('on'), 3200); }

/* ---------- audit trail: append-only, each entry carries the hash of the one before ---------- */
async function jHash(s) { try { if (window.crypto && crypto.subtle) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); } } catch (e) { /* fall through */ }
  let h = 0xcbf29ce484222325n; for (const ch of new TextEncoder().encode(s)) { h ^= BigInt(ch); h = (h * 0x100000001b3n) & 0xffffffffffffffffn; } return 'fnv' + h.toString(16).padStart(16, '0'); }
const jBody = e => JSON.stringify([e.i, e.ts, e.role, e.act, e.ref, e.info]);
function audit(act, ref, info) { const a = D.audit, e = { i: a.length ? a[a.length - 1].i + 1 : 1, ts: jNow(), role: D.role, act, ref: String(ref || ''), info: String(info || '').slice(0, 300), h: null }; a.push(e); jChain(); return e; }
async function jChain() { if (jChain.busy) { jChain.again = true; return; } jChain.busy = true;
  try { const a = D.audit; for (let k = 0; k < a.length; k++) if (!a[k].h) a[k].h = await jHash((k ? a[k - 1].h : 'genesis') + jBody(a[k])); dsave(); } finally { jChain.busy = false; if (jChain.again) { jChain.again = false; jChain(); } } }
async function jVerify() { const a = D.audit; for (let k = 0; k < a.length; k++) { const h = await jHash((k ? a[k - 1].h : 'genesis') + jBody(a[k])); if (h !== a[k].h) return { ok: false, at: a[k].i }; } return { ok: true, n: a.length }; }

/* ---------- trade workflow: booked → verified → confirmed, each step by a different role ---------- */
function wfScan() { const ids = new Set();
  D.book.forEach(t => { ids.add(t.id);
    if (!t.wf) { t.wf = 'pending'; t.wfBy = D.role; t.wfEv = (t.events || []).length; t.wfLog = [{ st: 'pending', role: D.role, ts: jNow(), note: 'booked' }]; audit('book', t.id, `${t.label || t.type} ${t.ccy} ${t.notional || ''}`.trim()); }
    else if ((t.events || []).length > (t.wfEv || 0)) { const ev = t.events[t.events.length - 1]; t.wfEv = t.events.length;
      if (t.wf !== 'rejected') { t.wf = 'pending'; t.wfBy = D.role; t.wfLog = [...(t.wfLog || []), { st: 'pending', role: D.role, ts: jNow(), note: `${ev.type}: needs verification again` }]; }
      audit(ev.type, t.id, ev.note || ''); } });
  JIDS.forEach(id => { if (!ids.has(id)) audit('remove', id, 'removed from the book'); }); JIDS = ids; }
{ const c0 = changed; changed = function (what) { wfScan(); return c0(what); }; }
function wfSet(t, st, note, extra) { t.wf = st; t.wfLog = [...(t.wfLog || []), { st, role: D.role, ts: jNow(), note: note || '' }]; Object.assign(t, extra || {}); audit(st === 'verified' ? 'verify' : st === 'confirmed' ? 'confirm' : st === 'rejected' ? 'reject' : st, t.id, note || ''); changed('quiet'); }
const jChip = st => `<span class="chip ${esc(st)}">${esc({ pending: 'Pending', verified: 'Verified', confirmed: 'Confirmed', rejected: 'Rejected' }[st] || st)}</span>`;
function jNeed(role, what) { if (D.role === role) return true; jToast(`${what} needs the ${jRoleName(role)} role. Switch role at the top.`); return false; }
function setRole(r) { if (r === D.role) return; audit('role', r, `${jRoleName(D.role)} → ${jRoleName(r)}`); D.role = r; dsave(); jRoleBox(); DESK.forEach(k => dirty.add(k)); go(JLAND[r] || ACTIVE); jToast(`Working as ${jRoleName(r)}`); }
function jRoleBox() { const el = $('rolebox'); if (!el) return; el.innerHTML = `<label for="role-sel">Role</label><select id="role-sel">${JROLES.map(([k, n]) => `<option value="${k}"${k === D.role ? ' selected' : ''}>${n}</option>`).join('')}</select>`; }
document.addEventListener('change', e => { if (e.target && e.target.id === 'role-sel') setRole(e.target.value); });
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#pr-add') && D.role !== 'trader') { e.stopImmediatePropagation(); e.preventDefault(); jNeed('trader', 'Booking a trade'); } }, true);

/* ---------- official fixings and curves: bundled file plus the nightly run ---------- */
const OFFI = { file: null, runs: [], M: null };
const ofCk = o => { const v = [...Object.values(o.fix || {}).flatMap(f => f.h.map(x => x[1])), ...Object.values(o.curves || {}).flatMap(c => [...c.y, ...(c.py || [])]), ...Object.values(o.chist || {}).flatMap(c => Object.values(c.rows).flat())];
  return { s: v.reduce((a, x) => a + Math.round(x * 1e4), 0), n: v.length }; };
const ofOk = o => o && o.kind === 'offi' && o.ck && ofCk(o).s === o.ck.s && ofCk(o).n === o.ck.n;
function ofMerge() { const docs = [OFFI.file, ...OFFI.runs].filter(Boolean).sort((a, b) => (a.at < b.at ? -1 : 1)); if (!docs.length) { OFFI.M = null; return; }
  const fix = {}, curves = {}; docs.forEach(o => { Object.entries(o.fix || {}).forEach(([k, f]) => { const m = new Map((fix[k] || { h: [] }).h); f.h.forEach(([d, v]) => m.set(d, v)); fix[k] = { src: f.src, h: [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])) }; }); Object.assign(curves, o.curves || {}); });
  OFFI.M = { fix, curves, at: docs[docs.length - 1].at }; }
const ofLast = (k, back = 0) => { const f = OFFI.M && OFFI.M.fix[k]; return f && f.h.length > back ? { d: f.h[f.h.length - 1 - back][0], v: f.h[f.h.length - 1 - back][1], src: f.src } : null; };
async function ofInit() { if (location.protocol !== 'file:') try { const r = await fetch('data/official.json', { cache: 'no-cache' }); if (r.ok) { const o = await r.json(); if (ofOk(o)) OFFI.file = o; } } catch (e) { /* offline copy */ }
  ofMerge(); ['ws', 'eod', 'fixings', 'today'].forEach(k => dirty.add(k)); if (['ws', 'eod', 'fixings'].includes(ACTIVE)) runMod(ACTIVE);
  if (!window.claude || typeof window.claude.use !== 'function') return; let db = null; try { db = await window.claude.use('db'); } catch (e) { db = null; } if (!db) return;
  try { db.collection('offi').onSnapshot(q => { const runs = []; q.docs.forEach(x => { const o = x.data(); if (ofOk(o)) runs.push(o); }); OFFI.runs = runs; ofMerge(); ['ws', 'eod', 'fixings'].forEach(k => dirty.add(k)); if (['ws', 'eod', 'fixings'].includes(ACTIVE)) runMod(ACTIVE); }, () => {}); } catch (e) { /* no db */ } }
setTimeout(ofInit, 1600);
{ const r0 = M.fixings.run; M.fixings.run = function () { r0.call(this); if (!OFFI.M) return; const rows = Object.entries(OFFI.M.fix).map(([k, f]) => { const a = f.h[f.h.length - 1], b = f.h[f.h.length - 2];
    return [esc(k), a[1].toFixed(k === 'SONIA' ? 4 : 3) + '%', esc(a[0]), b ? `<span class="${a[1] - b[1] >= 0 ? 'pn' : 'pm'}">${((a[1] - b[1]) * 100).toFixed(1)} bp</span>` : '—', esc(f.src)]; });
  const c = OFFI.M.curves.EUR_AAA; let box = $('fz-off'); if (!box) { box = document.createElement('div'); box.id = 'fz-off'; const sc = $('fz-us').closest('.scroll'); sc.parentNode.insertBefore(box, sc); } box.innerHTML = `<h3>Official overnight rates, straight from the central banks</h3><div class="scroll"><table class="stack"><thead><tr><th>Rate</th><th>Value</th><th>Date</th><th>Change</th><th>Source</th></tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${c ? `<p class="note">ECB AAA euro government par yields ${esc(c.d)}: ${c.t.map((t, i) => `${t}Y ${c.y[i].toFixed(3)}%`).join(' · ')}</p>` : ''}`; }; }

/* ---------- trader workspace ---------- */
const JWS = { sort: { k: 'id', dir: 1 }, q: '', st: '', g: '', sel: null, prev: new Map(), tk: { ccy: 'USD', tenor: '5Y', pay: true, n: 10, rate: '' } };
const JSPR = { '1Y': 0.25, '2Y': 0.25, '3Y': 0.3, '4Y': 0.3, '5Y': 0.3, '7Y': 0.4, '10Y': 0.4, '15Y': 0.5, '20Y': 0.6, '30Y': 0.7 };
const jLastEod = (before) => Object.keys(D.eod).filter(d => !before || d < before).sort().pop();
function jFlash(key, v) { const x = parseFloat(v), p = JWS.prev.get(key); JWS.prev.set(key, x); return p === undefined || p === x ? '' : x > p ? ' fl-up' : ' fl-dn'; }
M.ws = {
  title: 'Workspace',
  html: () => `<div class="head2"><div><h2>Trader workspace</h2><p class="lede">Market watch, the blotter and a ticket for every product on one screen. <span class="kbd">Ctrl K</span> opens the command menu, <span class="kbd">F2</span> jumps to the ticket.</p></div><div class="kpis" id="ws-kpi"></div></div>
  <div class="ws"><section class="mw"><h3>Market watch <span class="note" id="mw-at"></span></h3><div id="mw-b"></div></section>
  <section><h3>Blotter <span class="note" id="bg-n"></span></h3><div class="grid-tools"><input id="bg-q" type="search" placeholder="Search id, product, counterparty" aria-label="Search the blotter"><select id="bg-st" aria-label="Status"><option value="">All statuses</option><option value="pending">Pending</option><option value="verified">Verified</option><option value="confirmed">Confirmed</option><option value="rejected">Rejected</option></select><select id="bg-g" aria-label="Group by"><option value="">No grouping</option><option value="ccy">By currency</option><option value="type">By product</option><option value="wf">By status</option><option value="cpty">By counterparty</option></select></div><div class="scroll"><table class="bg" id="bg-t" tabindex="0"></table></div></section>
  <section class="tk"><h3>Trade ticket <span class="kbd">F2</span></h3>
  <div class="form">${fSel('tk-prod', 'Product', [['quick', 'OIS swap: quick, at dealer bid or offer'], ...Object.entries(R.TYPES)], 'quick')}</div>
  <div id="tk-q"><div class="form">${fSel('tk-ccy', 'Currency', ['USD', 'EUR', 'GBP', 'INR'].map(c => [c, c]), 'USD')}${fSel('tk-tenor', 'Tenor', Object.keys(JSPR).map(t => [t, t]), '5Y')}${fNum('tk-n', 'Notional (millions)', 10, {})}${fNum('tk-rate', 'Your rate (blank = dealer price)', '', { u: '%' })}</div>
  <div class="bo"><button type="button" class="pay" id="tk-pay" aria-pressed="true">Pay fixed at offer<b id="tk-of">—</b></button><button type="button" class="rec" id="tk-rec" aria-pressed="false">Receive fixed at bid<b id="tk-bd">—</b></button></div></div>
  <div id="tk-full" hidden><div class="form">${fSel('tk-pccy', 'Currency', ['USD', 'EUR', 'GBP', 'INR'].map(c => [c, c]), 'USD')}${fNum('tk-pn', 'Notional', 10000000)}${fSel('tk-pcp', 'Counterparty', [], '')}</div>
  <div class="form" id="tk-f1" style="margin-top:8px"></div><details class="cv" id="tk-cvw"><summary>Conventions (2021 ISDA Definitions)</summary><div class="form" id="tk-f2"></div></details></div>
  <div id="tk-out" class="note"></div><button type="button" class="b" id="tk-book">Book trade</button><p class="note" id="tk-fn">Dealer bid and offer are mid ± an assumed spread by tenor; the trade goes to Middle office for verification.</p></section></div>`,
  init() { $('bg-q').addEventListener('input', debounce(() => { JWS.q = $('bg-q').value.trim().toLowerCase(); this.grid(); }, 150)); $('bg-st').addEventListener('change', () => { JWS.st = $('bg-st').value; this.grid(); }); $('bg-g').addEventListener('change', () => { JWS.g = $('bg-g').value; this.grid(); });
    $('bg-t').addEventListener('click', e => { const th = e.target.closest('th[data-k]'); if (th) { const k = th.dataset.k; JWS.sort = { k, dir: JWS.sort.k === k ? -JWS.sort.dir : 1 }; this.grid(); return; } const tr = e.target.closest('tr[data-id]'); if (tr) { if (JWS.sel === tr.dataset.id) { BKSEL = tr.dataset.id; go('book'); } else { JWS.sel = tr.dataset.id; this.grid(); } } });
    $('bg-t').addEventListener('keydown', e => { const ids = [...$('bg-t').querySelectorAll('tr[data-id]')].map(r => r.dataset.id); if (!ids.length) return; let i = ids.indexOf(JWS.sel);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); JWS.sel = ids[i]; this.grid(); $('bg-t').focus(); } else if (e.key === 'Enter' && JWS.sel) { BKSEL = JWS.sel; go('book'); } });
    ['tk-ccy', 'tk-tenor', 'tk-n', 'tk-rate'].forEach(id => $(id).addEventListener(id === 'tk-n' || id === 'tk-rate' ? 'input' : 'change', debounce(() => this.ticket(), 120)));
    $('tk-prod').addEventListener('change', () => this.mode()); $('tk-pccy').addEventListener('change', () => { if (V('tk-prod') !== 'quick') TKP.fields(); this.ticket(); });
    const fl = debounce(e => { if (e && e.target && ['tk-prod', 'tk-pccy'].includes(e.target.id)) return; this.ticket(); }, 150); $('tk-full').addEventListener('input', fl); $('tk-full').addEventListener('change', fl);
    $('tk-pay').addEventListener('click', () => { JWS.tk.pay = true; this.ticket(); }); $('tk-rec').addEventListener('click', () => { JWS.tk.pay = false; this.ticket(); });
    $('tk-book').addEventListener('click', () => this.book()); },
  run() { this.kpis(); this.watch(); this.grid(); this.ticket(); },
  rows() { const ev = denv(); let v = null, v1 = null; try { v = R.value(D.book, ev); v1 = R.value(D.book, R.env(D.markets, dval(), { fixings: D.fixings, shift: () => 1 })); } catch (e) { v = v || null; } const le = jLastEod(), prev = le ? D.eod[le].pvBy || {} : {};
    return D.book.filter(t => t.status !== 'terminated').map(t => { const r = v && v.byId[t.id], r1 = v1 && v1.byId[t.id]; const dv = r && r1 && isFinite(r.pvUSD) && isFinite(r1.pvUSD) ? r1.pvUSD - r.pvUSD : null;
      const pv = r && isFinite(r.pvUSD) ? r.pvUSD : null; return { t, id: t.id, wf: t.wf, ccy: t.ccy, type: t.type, cpty: t.cpty || '', desc: t.label || t.type, n: +t.notional || null, k: isFinite(+t.K) && t.K !== '' ? +t.K : null, mat: t.tenor || (t.endDate || ''), pv, dv, day: pv === null ? null : pv - (prev[t.id] !== undefined ? prev[t.id] : (le ? 0 : pv)) }; }); },
  kpis() { const rs = this.rows(), sum = k => rs.filter(r => r.t.wf !== 'rejected').reduce((a, r) => a + (isFinite(r[k]) ? r[k] : 0), 0), pend = D.book.filter(t => t.wf === 'pending').length, unc = D.book.filter(t => t.wf === 'verified').length, br = RISK ? xLimits().filter(r => r.breach).length : null, le = jLastEod();
    $('ws-kpi').innerHTML = [kpi('Book value (USD)', short(sum('pv'), 'USD')), kpi('DV01 (USD per bp)', short(sum('dv'), 'USD'), sum('dv') >= 0 ? 'n' : 'm', 'every curve +1 bp'), kpi('P&L since last close', le ? short(sum('day'), 'USD') : '—', sum('day') >= 0 ? 'n' : 'm', le ? `vs ${esc(le)}` : 'no close yet'), kpi('Awaiting verification', String(pend), pend ? 'w' : 'n'), kpi('Awaiting confirmation', String(unc), unc ? 'w' : 'n'), kpi('Limit breaches', br === null ? '—' : String(br), br ? 'm' : 'n', br === null ? 'run risk to check' : '')].join(''); },
  watch() { const le = jLastEod(), marks = le ? D.eod[le].marks || {} : {}, out = [];
    ['USD', 'EUR', 'GBP', 'INR'].filter(c => D.markets[c]).forEach(c => { const cv = D.markets[c].curves.find(x => x.role === 'ois'); if (!cv) return; const pm = marks[cv.id] || {}, rows = [];
      cv.quotes.filter(q => ['ON', '1Y', '2Y', '5Y', '10Y', '30Y'].includes(q.tenor)).forEach(q => { const ch = pm[q.tenor] !== undefined ? (q.rate - pm[q.tenor]) * 100 : null; rows.push([`${cv.id} ${q.tenor}`, q.rate.toFixed(3), ch, `${c}|${q.tenor}`]); });
      const fx = { USD: ['SOFR', 'EFFR'], EUR: ['ESTR'], GBP: ['SONIA'] }[c] || [];
      fx.forEach(k => { const a = ofLast(k), b = ofLast(k, 1); if (a) rows.push([`${k} fixing (${a.d.slice(5)})`, a.v.toFixed(k === 'SONIA' ? 4 : 3), b ? (a.v - b.v) * 100 : null, `${c}|${k}`]); });
      if (c === 'USD' && typeof usLast === 'function') [['DGS2', 'UST 2Y'], ['DGS10', 'UST 10Y']].forEach(([id, n]) => { const a = usLast('d', id, 0), b = usLast('d', id, 1); if (a) rows.push([`${n} (${a.d.slice(5)})`, a.v.toFixed(2), b ? (a.v - b.v) * 100 : null, `${c}|${id}`]); });
      out.push(`<table><caption>${c}</caption><tbody>${rows.map(([l, v, ch, key]) => `<tr><td>${esc(l)}</td><td class="num${jFlash(key, v)}">${v}</td><td class="num ${ch === null ? '' : ch >= 0 ? 'pn' : 'pm'}">${ch === null ? '' : (ch >= 0 ? '+' : '') + ch.toFixed(1)}</td></tr>`).join('')}</tbody></table>`); });
    $('mw-b').innerHTML = out.join(''); $('mw-at').textContent = le ? `changes vs close ${le}` : 'changes vs previous fixing'; },
  grid() { let rs = this.rows(); const q = JWS.q;
    if (JWS.st) rs = rs.filter(r => r.wf === JWS.st); if (q) rs = rs.filter(r => `${r.id} ${r.desc} ${r.cpty} ${r.type} ${r.ccy}`.toLowerCase().includes(q));
    const { k, dir } = JWS.sort; rs.sort((a, b) => { const x = a[k], y = b[k]; if (x === y) return 0; if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir; });
    const cols = [['id', 'ID'], ['wf', 'Status'], ['ccy', 'Ccy'], ['type', 'Product'], ['desc', 'Description'], ['n', 'Notional'], ['k', 'Rate'], ['mat', 'Tenor'], ['pv', 'PV (USD)'], ['dv', 'DV01 (USD, +1 bp)'], ['day', 'P&L since close'], ['cpty', 'Counterparty']];
    const cell = (r, c) => { const v = r[c]; if (c === 'wf') return jChip(v); if (['pv', 'dv', 'day'].includes(c)) return v === null ? '—' : `<span class="${v >= 0 ? 'pn' : 'pm'}">${short(v, 'USD')}</span>`; if (c === 'n') return v ? short(v, r.ccy) : '—'; if (c === 'k') return v === null ? '—' : v.toFixed(3) + '%'; return esc(v === null || v === undefined ? '' : v); };
    const line = r => `<tr data-id="${esc(r.id)}"${r.id === JWS.sel ? ' class="sel"' : ''}>${cols.map(([c, h]) => `<td data-l="${h}"${['n', 'k', 'pv', 'dv', 'day'].includes(c) ? ' class="num"' : ''}>${cell(r, c)}</td>`).join('')}</tr>`;
    let body = ''; if (JWS.g) { const gs = new Map(); rs.forEach(r => { const g = String(r[JWS.g] || '—'); if (!gs.has(g)) gs.set(g, []); gs.get(g).push(r); });
      gs.forEach((list, g) => { const s = f => list.reduce((a, r) => a + (isFinite(r[f]) ? r[f] : 0), 0); body += `<tr class="grp"><td colspan="8">${esc(g)} · ${list.length}</td><td class="num">${short(s('pv'), 'USD')}</td><td class="num">${short(s('dv'), 'USD')}</td><td class="num">${short(s('day'), 'USD')}</td><td></td></tr>` + list.map(line).join(''); }); }
    else body = rs.map(line).join('');
    const tot = f => rs.filter(r => r.wf !== 'rejected').reduce((a, r) => a + (isFinite(r[f]) ? r[f] : 0), 0);
    $('bg-t').innerHTML = `<thead><tr>${cols.map(([c, h]) => `<th data-k="${c}" aria-sort="${JWS.sort.k === c ? (dir > 0 ? 'ascending' : 'descending') : 'none'}">${h}${JWS.sort.k === c ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>${body}</tbody><tfoot><tr><td colspan="8">Total, ${rs.length} trades (rejected left out)</td><td class="num">${short(tot('pv'), 'USD')}</td><td class="num">${short(tot('dv'), 'USD')}</td><td class="num">${short(tot('day'), 'USD')}</td><td></td></tr></tfoot>`;
    $('bg-n').textContent = 'click a row to select, again to open; arrows and Enter work too'; },
  tkTrade(K) { const c = V('tk-ccy') || 'USD', ten = V('tk-tenor') || '5Y', n = (+V('tk-n') || 10) * 1e6; return { type: 'swap', ccy: c, index: 'OIS', start: 'spot', tenor: ten, K, payFixed: JWS.tk.pay, notional: n, cpty: 'Dealer', tradeDate: D.val, label: `${JWS.tk.pay ? 'Pay' : 'Receive'} ${ten} ${c} OIS` }; },
  mode() { const full = V('tk-prod') !== 'quick'; $('tk-q').hidden = full; $('tk-full').hidden = !full; if (full) TKP.fields();
    $('tk-fn').textContent = full ? 'Priced at the desk mid on today\'s curves and vol cube (blank rate or strike = par or at-the-money); the trade goes to Middle office for verification.' : 'Dealer bid and offer are mid ± an assumed spread by tenor; the trade goes to Middle office for verification.'; this.ticket(); },
  full() { const out = $('tk-out'); try { const t = TKP.trade(false), r = R.price(t, denv()), c = t.ccy, p = [];
      if (isFinite(r.pv)) p.push(`PV <b class="${r.pv >= 0 ? 'pn' : 'pm'}">${short(r.pv, c)}</b>`); if (isFinite(r.dv01)) p.push(`DV01 ${short(r.dv01, c)} per bp`); if (isFinite(r.vega)) p.push(`vega ${short(r.vega, c)} per bp of vol`);
      out.innerHTML = `${esc(t.label || t.type)}${p.length ? ' · ' + p.join(' · ') : ''}`; } catch (e) { out.textContent = e.message; } },
  ticket() { if (V('tk-prod') && V('tk-prod') !== 'quick') return this.full(); const ev = denv(); let par = NaN; try { const p = R.price(this.tkTrade(4), ev).par; par = Math.abs(p) < 1 ? p * 100 : p; } catch (e) { par = NaN; }
    const s = (JSPR[V('tk-tenor')] || 0.4) / 100, bid = par - s, off = par + s; $('tk-of').textContent = isFinite(off) ? off.toFixed(4) + '%' : '—'; $('tk-bd').textContent = isFinite(bid) ? bid.toFixed(4) + '%' : '—';
    $('tk-pay').setAttribute('aria-pressed', String(JWS.tk.pay)); $('tk-rec').setAttribute('aria-pressed', String(!JWS.tk.pay));
    const own = V('tk-rate'), K = isFinite(own) && $('tk-rate').value !== '' ? own : JWS.tk.pay ? off : bid; JWS.tk.K = K; JWS.tk.par = par;
    try { const r = R.price(this.tkTrade(K), ev), c = V('tk-ccy'); $('tk-out').innerHTML = `Mid ${par.toFixed(4)}% · trade at ${K.toFixed(4)}% · PV at that rate <b class="${r.pv >= 0 ? 'pn' : 'pm'}">${short(r.pv, c)}</b> · DV01 ${short(r.dv01, c)} per bp`; } catch (e) { $('tk-out').textContent = e.message; } },
  book() { if (!jNeed('trader', 'Booking a trade')) return;
    if (V('tk-prod') !== 'quick') { let t; try { t = TKP.trade(true); t.id = 'T' + D.nextId; R.ensureBooked(t, D.val); } catch (e) { jToast(e.message); return; } D.nextId++; bookTrades([t], {}, () => jToast(`Booked ${t.id}: ${t.label || t.type}, now pending verification`)); return; }
    const K = JWS.tk.K; if (!isFinite(K)) { jToast('No price: check the curve for this currency.'); return; }
    const t = this.tkTrade(+K.toFixed(4)); t.id = 'T' + (D.nextId++); try { R.ensureBooked(t, D.val); } catch (e) { jToast(e.message); return; } let emb = 0; try { const ev = denv(), r = R.price(t, ev); emb = -Math.abs((K - JWS.tk.par) * 100 * r.dv01); } catch (e) { emb = 0; }
    bookTrades([t], { embedded: { amt: emb } }, () => jToast(`Booked ${t.id}: ${t.label} at ${K.toFixed(4)}%, now pending verification`)); }
};

/* ---------- Operations: verification, confirmations, payments due ---------- */
const jDesc = t => `${t.label || t.type} · ${t.ccy} ${t.notional ? short(+t.notional, t.ccy) : ''}${isFinite(+t.K) && t.K !== '' ? ` · ${(+t.K).toFixed(4)}%` : ''}${t.lim ? ` · ⚠ booked over a limit: ${t.lim.why}` : ''}`;
M.verify = {
  title: 'Verification',
  html: () => `<div class="head2"><div><h2>Verification queue</h2><p class="lede">Middle office checks every booked or amended trade against the trader's intent before it counts as verified. The person who booked a trade can't verify it: switch to the Middle office role.</p></div><div class="kpis" id="vf-kpi"></div></div><div class="scroll"><table class="stack" id="vf-t"></table></div>`,
  init() { $('vf-t').addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (!b) return; const t = D.book.find(x => x.id === b.dataset.id); if (!t || !jNeed('mo', 'Verifying trades')) return;
    if (t.wfBy === D.role) { jToast('Maker and checker must be different roles.'); return; }
    if (b.dataset.a === 'ok') wfSet(t, 'verified', 'economics checked'); else { const why = ($('vr-' + t.id) || {}).value || ''; if (!why.trim()) { jToast('Give a reason to reject.'); return; } wfSet(t, 'rejected', why.trim()); } this.run(); }); },
  run() { const q = D.book.filter(t => t.wf === 'pending'); $('vf-kpi').innerHTML = [kpi('Waiting', String(q.length), q.length ? 'w' : 'n'), kpi('Your role', jRoleName(D.role))].join('');
    table('vf-t', ['Trade', 'What', 'Booked', 'By', 'Last step', 'Action'], q.map(t => { const l = (t.wfLog || []).slice(-1)[0] || {}; return [esc(t.id), esc(jDesc(t)), esc(t.tradeDate || ''), esc(jRoleName(t.wfBy || '')), esc(l.note || ''),
      `<span class="ac"><button type="button" class="b" data-a="ok" data-id="${esc(t.id)}">Verify</button> <input id="vr-${esc(t.id)}" placeholder="Reason to reject" aria-label="Reason to reject ${esc(t.id)}"> <button type="button" class="b g" data-a="no" data-id="${esc(t.id)}">Reject</button></span>`]; }), 'stack'); }
};
M.confirm = {
  title: 'Confirmations',
  html: () => `<div class="head2"><div><h2>Confirmations</h2><p class="lede">Operations matches each verified trade with the counterparty's confirmation (simulated here: the match is recorded with a reference). Disputed trades go back to the trader.</p></div><div class="kpis" id="cf-kpi"></div></div><div class="scroll"><table class="stack" id="cf-t"></table></div><h3>Recently confirmed</h3><div class="scroll"><table class="stack" id="cf-d"></table></div>`,
  init() { $('cf-t').addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (!b) return; const t = D.book.find(x => x.id === b.dataset.id); if (!t || !jNeed('ops', 'Confirming trades')) return;
    if (b.dataset.a === 'ok') wfSet(t, 'confirmed', 'matched with counterparty', { conf: { ref: `CNF-${t.id}-${D.val.replace(/-/g, '')}`, ts: jNow() } }); else wfSet(t, 'pending', 'disputed by counterparty: back to the trader'); this.run(); }); },
  run() { const q = D.book.filter(t => t.wf === 'verified'), done = D.book.filter(t => t.wf === 'confirmed' && t.conf).slice(-10).reverse();
    $('cf-kpi').innerHTML = [kpi('To confirm', String(q.length), q.length ? 'w' : 'n'), kpi('Confirmed', String(D.book.filter(t => t.wf === 'confirmed').length), 'n')].join('');
    table('cf-t', ['Trade', 'What', 'Counterparty', 'Verified', 'Action'], q.map(t => [esc(t.id), esc(jDesc(t)), esc(t.cpty || ''), esc(((t.wfLog || []).slice(-1)[0] || {}).ts || ''), `<button type="button" class="b" data-a="ok" data-id="${esc(t.id)}">Confirm</button> <button type="button" class="b g" data-a="no" data-id="${esc(t.id)}">Dispute</button>`]), 'stack');
    table('cf-d', ['Trade', 'Reference', 'When'], done.map(t => [esc(t.id), esc(t.conf.ref), esc(t.conf.ts)]), 'stack'); }
};
M.settle = {
  title: 'Payments due',
  html: () => `<div class="head2"><div><h2>Payments and fixings due</h2><p class="lede">What Operations has to pay, receive and fix over the next two weeks, from the live book's projected cash flows.</p></div><div class="kpis" id="st-kpi"></div></div><div class="two"><div><h3>Payments, next 14 days</h3><div class="scroll"><table class="stack" id="st-p"></table></div></div><div><h3>Fixings, next 14 days</h3><div class="scroll"><table class="stack" id="st-f"></table></div></div></div>`,
  init() {},
  run() { const ev = denv(), end = ev.val + 14; let fl = [], fd = []; try { fl = R.projectFlows(liveBook(), ev).flows.filter(f => f.pay >= ev.val && f.pay <= end); fd = R.fixingsDue(liveBook(), ev, 14); } catch (e) { $('st-kpi').textContent = e.message; return; }
    const net = {}; fl.forEach(f => { net[f.ccy] = (net[f.ccy] || 0) + f.amount; });
    $('st-kpi').innerHTML = Object.entries(net).map(([c, v]) => kpi(`Net ${c}`, short(v, c), v >= 0 ? 'n' : 'm')).join('') || kpi('Payments due', '0');
    table('st-p', ['Pays', 'Trade', 'What', 'Amount'], fl.sort((a, b) => a.pay - b.pay).map(f => [E.iso(f.pay), esc(f.id || ''), esc(f.what), `<span class="${f.amount >= 0 ? 'pn' : 'pm'}">${short(f.amount, f.ccy)}</span>`]), 'stack');
    table('st-f', ['Fixing date', 'Trade', 'Index', 'For'], fd.map(f => [E.iso(f.date), esc(f.id), esc(f.index), esc(f.what)]), 'stack'); }
};

/* files go through the viewer's downloads capability inside Claude, a plain link elsewhere */
async function jSave(name, text, type) { let dl = null; try { dl = window.claude && typeof window.claude.use === 'function' ? await window.claude.use('downloads') : null; } catch (e) { dl = null; }
  if (dl) { try { await dl.save({ filename: name, data: text }); return; } catch (e) { jToast('Download not saved.'); return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
/* ---------- audit trail page ---------- */
M.audit = {
  title: 'Audit trail',
  html: () => `<div class="head2"><div><h2>Audit trail</h2><p class="lede">Every booking, amendment, approval, rejection, role switch and end-of-day step, in order. Each entry carries a SHA-256 hash of the one before it, so any later edit breaks the chain and shows here.</p></div><div class="kpis" id="au2-kpi"></div></div>
  <div class="row"><input id="au2-q" type="search" placeholder="Filter by trade, action or role" aria-label="Filter the audit trail"><button type="button" class="b g" id="au2-csv">Download CSV</button></div><div class="scroll"><table class="stack" id="au2-t"></table></div>`,
  init() { $('au2-q').addEventListener('input', debounce(() => this.run(), 150)); $('au2-csv').addEventListener('click', () => { const rows = [['seq', 'utc', 'role', 'action', 'ref', 'detail', 'hash'], ...D.audit.map(e => [e.i, e.ts, e.role, e.act, e.ref, e.info, e.h || ''])];
    const csv = rows.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n'); jSave(`rates-desk-audit-${D.val}.csv`, csv, 'text/csv'); }); },
  async run() { const q = ($('au2-q').value || '').toLowerCase(), list = D.audit.filter(e => !q || `${e.ref} ${e.act} ${e.role} ${e.info}`.toLowerCase().includes(q)).slice(-400).reverse();
    table('au2-t', ['#', 'Time (UTC)', 'Role', 'Action', 'Reference', 'Detail', 'Hash'], list.map(e => [String(e.i), esc(e.ts.replace('T', ' ').replace('Z', '')), esc(jRoleName(e.role)), esc(e.act), esc(e.ref), esc(e.info), `<code>${esc((e.h || 'pending').slice(0, 12))}</code>`]), 'stack');
    $('au2-kpi').innerHTML = kpi('Entries', String(D.audit.length)) + kpi('Chain', 'checking…'); const v = await jVerify(); $('au2-kpi').innerHTML = kpi('Entries', String(D.audit.length)) + kpi('Chain', v.ok ? 'intact' : `broken at #${v.at}`, v.ok ? 'n' : 'm'); }
};

/* ---------- end-of-day close: independent price verification, risk, P&L, sign-offs, lock ---------- */
function jIpv() { const out = [], onq = c => { const cv = D.markets[c] && D.markets[c].curves.find(x => x.role === 'ois'); const q = cv && cv.quotes.find(x => x.tenor === 'ON'); return q ? q.rate : null; };
  [['USD', 'SOFR'], ['EUR', 'ESTR'], ['GBP', 'SONIA']].forEach(([c, k]) => { const m = onq(c), o = ofLast(k); if (m !== null && o) out.push({ id: `${c}-ON`, item: `${c} overnight mark vs published ${k}`, desk: m, off: o.v, od: o.d, src: o.src, tol: 2 }); });
  const ust = D.markets.USD && D.markets.USD.curves.find(x => x.role === 'govt'), map = { '1M': 'DGS1MO', '3M': 'DGS3MO', '6M': 'DGS6MO', '1Y': 'DGS1', '2Y': 'DGS2', '3Y': 'DGS3', '5Y': 'DGS5', '7Y': 'DGS7', '10Y': 'DGS10', '20Y': 'DGS20', '30Y': 'DGS30' };
  if (ust && typeof usLast === 'function') ust.quotes.forEach(q => { const a = map[q.tenor] && usLast('d', map[q.tenor], 0); if (a) out.push({ id: `UST-${q.tenor}`, item: `UST ${q.tenor} mark vs Treasury par yield`, desk: q.rate, off: a.v, od: a.d, src: 'US Treasury, via FRED', tol: 1 }); });
  const eg = D.markets.EUR && D.markets.EUR.curves.find(x => x.role === 'govt'), ea = OFFI.M && OFFI.M.curves.EUR_AAA;
  if (eg && ea) eg.quotes.forEach(q => { const i = ea.t.indexOf(XT(q.tenor)); if (i >= 0) out.push({ id: `EURG-${q.tenor}`, item: `${eg.id} ${q.tenor} mark vs ECB AAA par yield`, desk: q.rate, off: ea.y[i], od: ea.d, src: 'European Central Bank', tol: 10 }); });
  out.forEach(x => { x.diff = (x.desk - x.off) * 100; x.ok = Math.abs(x.diff) <= x.tol; }); return out; }
const jW = () => (D.eodWork[D.val] = D.eodWork[D.val] || { ack: {}, acc: {}, sign: {} });
M.eod = {
  title: 'End of day',
  html: () => `<div class="head2"><div><h2>End-of-day close</h2><p class="lede">The daily close a bank's product control and risk teams run: check the desk's marks against independent published prices, revalue the book, explain the P&L, clear limit breaches, sign off, and lock the day. Locked days feed the official P&L history.</p></div><div class="kpis" id="eo-kpi"></div></div>
  <div class="steps" id="eo-s"></div>`,
  init() { $('eo-s').addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (!b) return; this.act(b.dataset.a, b.dataset.k); }); },
  act(a, k) { const w = jW(), note = id => (($(id) || {}).value || '').trim();
    if (a === 'run') { needRisk(() => { VARR = xVaR(RISK.rk.delta); w.ran = jNow(); audit('eod risk run', D.val, `VaR ${isFinite(VARR.var99) ? Math.round(VARR.var99) : 'n/a'}`); dsave(); this.run(); }, 'eo-prog'); return; }
    if (a === 'acc') { if (!jNeed('pc', 'Accepting a price difference')) return; const n = note('ac-' + k); if (!n) { jToast('Say why the difference is acceptable.'); return; } w.acc[k] = { ts: jNow(), note: n }; audit('ipv accept', k, n); }
    if (a === 'ack') { if (!jNeed('risk', 'Acknowledging a breach')) return; const n = note('ak-' + k); if (!n) { jToast('Record the action agreed for this breach.'); return; } w.ack[k] = { ts: jNow(), note: n }; audit('breach acknowledged', k, n); }
    const st = this.state();
    if (a === 'sign-risk') { if (!jNeed('risk', 'Risk sign-off')) return; if (!st.ran || st.unack.length) { jToast('Run risk and decide every breach first.'); return; } w.sign.risk = { ts: jNow() }; audit('eod sign-off', D.val, 'Risk'); }
    if (a === 'sign-pc') { if (!jNeed('pc', 'Product control sign-off')) return; if (st.open.length || st.pend || !w.sign.risk) { jToast('Clear price exceptions and pending trades, and get Risk sign-off first.'); return; } w.sign.pc = { ts: jNow() }; audit('eod sign-off', D.val, 'Product control'); }
    if (a === 'lock') { if (!jNeed('pc', 'Locking the day')) return; this.lock(); }
    if (a === 'reopen') { if (!jNeed('pc', 'Reopening a locked day')) return; const n = note('eo-why'); if (!n) { jToast('Give the reason for the restatement.'); return; } delete D.eod[D.val]; D.eodWork[D.val] = { ack: {}, acc: {}, sign: {} }; audit('eod reopened', D.val, n); }
    dsave(); this.run(); },
  state() { const w = jW(), ipv = jIpv(), exc = ipv.filter(x => !x.ok), open = exc.filter(x => !w.acc[x.id]), L = RISK && w.ran ? xLimits() : [], br = L.filter(r => r.breach), unack = br.filter(r => !w.ack[r.k]), pend = D.book.filter(t => t.wf === 'pending').length;
    return { w, ipv, exc, open, L, br, unack, pend, ran: !!(RISK && w.ran) }; },
  lock() { const s = this.state(), ev = denv(); if (s.open.length || s.unack.length || s.pend || !s.w.sign.risk || !s.w.sign.pc) { jToast('Clear every open item and get both sign-offs first.'); return; }
    let v = null; try { v = R.value(D.book, ev); } catch (e) { jToast(e.message); return; } const pvBy = {}; let pv = 0; liveBook().forEach(t => { const r = v.byId[t.id]; if (r && isFinite(r.pvUSD)) { pvBy[t.id] = r.pvUSD; pv += r.pvUSD; } });
    const marks = {}; Object.values(D.markets).forEach(m => m.curves.forEach(cv => { marks[cv.id] = Object.fromEntries(cv.quotes.map(q => [q.tenor, q.rate])); }));
    const prev = jLastEod(D.val), dv01 = Object.fromEntries(RISK.rk.ccys.map(c => [c, RISK.rk.delta[c].reduce((a, d) => a + d.dv01, 0)]));
    D.eod[D.val] = { date: D.val, lockedAt: jNow(), pv, pvBy, prev: prev || null, pnl: prev ? pv - D.eod[prev].pv : null, dv01, var99: VARR && !VARR.error ? VARR.var99 : null, es975: VARR && !VARR.error ? VARR.es975 : null,
      breaches: s.br.map(r => ({ k: r.k, v: r.v, lim: r.lim, ack: s.w.ack[r.k] })), ipv: s.ipv.map(x => ({ id: x.id, desk: x.desk, off: x.off, diff: +x.diff.toFixed(2), ok: x.ok, acc: s.w.acc[x.id] || null })), marks, trades: liveBook().length, signoffs: s.w.sign };
    audit('eod locked', D.val, `book ${Math.round(pv)} USD${prev ? `, P&L ${Math.round(pv - D.eod[prev].pv)} vs ${prev}` : ''}`); },
  run() { const L0 = D.eod[D.val], s = this.state(), fmt = x => short(x, 'USD'), btn = (a, label, on, k) => `<button type="button" class="b${on ? '' : ' g'}" data-a="${a}"${k ? ` data-k="${esc(k)}"` : ''}${on ? '' : ' aria-disabled="true"'}>${label}</button>`;
    const prev = jLastEod(D.val);
    $('eo-kpi').innerHTML = [kpi('Valuation date', esc(D.val)), kpi('Status', L0 ? 'Locked' : 'Open', L0 ? 'n' : 'w'), kpi('Price checks passed', `${s.ipv.length - s.exc.length}/${s.ipv.length}`, s.open.length ? 'w' : 'n', s.open.length ? `${s.open.length} to clear` : 'all clear'), kpi('Your role', jRoleName(D.role))].join('');
    if (L0) { $('eo-s').innerHTML = `<div class="step"><h3>Locked ${esc(L0.lockedAt)} <span class="chip confirmed">Locked</span></h3><div class="kpis">${[kpi('Book value', fmt(L0.pv)), kpi('P&L vs previous close', L0.pnl === null ? '—' : fmt(L0.pnl), L0.pnl < 0 ? 'm' : 'n', L0.prev || 'first close'), kpi('VaR 99%', L0.var99 === null ? '—' : fmt(L0.var99), 'm'), kpi('Trades', String(L0.trades))].join('')}</div>
      <p class="note">Risk signed ${esc(L0.signoffs.risk.ts)} · Product control signed ${esc(L0.signoffs.pc.ts)}. To change this day's numbers, reopen it with a reason (a restatement, kept in the audit trail).</p><div class="row"><input id="eo-why" placeholder="Reason for restatement" aria-label="Reason for restatement">${btn('reopen', 'Reopen the day', D.role === 'pc')}</div></div>`; return; }
    const ipvRows = s.ipv.map(x => [esc(x.item), x.desk.toFixed(3) + '%', x.off.toFixed(3) + '%', esc(x.od), `<span class="${x.ok ? 'pn' : 'pm'}">${x.diff >= 0 ? '+' : ''}${x.diff.toFixed(1)} bp</span>`, `${x.tol} bp`, x.ok ? '<span class="chip confirmed">Within</span>' : s.w.acc[x.id] ? `<span class="chip verified">Accepted</span> ${esc(s.w.acc[x.id].note)}` : `<span class="ac"><input id="ac-${esc(x.id)}" placeholder="Why it's acceptable" aria-label="Reason for ${esc(x.item)}"> ${btn('acc', 'Accept', D.role === 'pc', x.id)}</span>`]);
    const tb = (h, rows) => `<div class="scroll"><table class="stack"><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td data-l="${esc(h[i])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    let pnl = ''; if (s.ran) { try { const v = R.value(D.book, denv()); let pv = 0; const mv = []; const pb = prev ? D.eod[prev].pvBy || {} : {}; liveBook().forEach(t => { const r = v.byId[t.id]; if (r && isFinite(r.pvUSD)) { pv += r.pvUSD; mv.push([t.id, r.pvUSD - (pb[t.id] !== undefined ? pb[t.id] : 0), pb[t.id] === undefined]); } }); mv.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      pnl = `<div class="kpis">${[kpi('Book value', fmt(pv)), kpi('P&L vs previous close', prev ? fmt(pv - D.eod[prev].pv) : '—', prev && pv - D.eod[prev].pv < 0 ? 'm' : 'n', prev || 'first close: no comparison'), kpi('VaR 99%, 1 day', VARR && !VARR.error ? fmt(VARR.var99) : '—', 'm')].join('')}</div>${prev ? tb(['Trade', 'P&L since previous close', 'New today'], mv.slice(0, 6).map(([id, p, n]) => [esc(id), `<span class="${p >= 0 ? 'pn' : 'pm'}">${fmt(p)}</span>`, n ? 'yes' : ''])) : ''}`; } catch (e) { pnl = `<p class="err">${esc(e.message)}</p>`; } }
    const brRows = s.br.map(r => [esc(r.k), `${fmt(r.v)} of ${fmt(r.lim)}`, s.w.ack[r.k] ? `<span class="chip verified">Acknowledged</span> ${esc(s.w.ack[r.k].note)}` : `<span class="ac"><input id="ak-${esc(r.k)}" placeholder="Agreed action" aria-label="Action for ${esc(r.k)}"> ${btn('ack', 'Acknowledge', D.role === 'risk', r.k)}</span>`]);
    const okRisk = s.ran && !s.unack.length, okPc = !s.open.length && !s.pend && !!s.w.sign.risk;
    $('eo-s').innerHTML = `<div class="step"><h3>1. Independent price verification <span class="chip ${s.open.length ? 'pending' : 'confirmed'}">${s.open.length ? `${s.open.length} open` : 'Clear'}</span></h3><p class="note">Desk marks against prices published by the central banks and the US Treasury. Product control accepts each difference outside tolerance with a reason, or the trader corrects the mark under Markets: Curves.</p>${s.ipv.length ? tb(['Check', 'Desk mark', 'Published', 'As of', 'Difference', 'Tolerance', 'Result'], ipvRows) : '<p class="note">No published prices loaded yet.</p>'}</div>
      <div class="step"><h3>2. Revalue the book and check limits <span class="chip ${s.ran ? 'confirmed' : 'pending'}">${s.ran ? 'Done' : 'To do'}</span></h3><div class="row">${btn('run', s.ran ? 'Run again' : 'Run valuation, risk and VaR', true)}<span id="eo-prog" class="note"></span></div>${pnl}${s.br.length ? `<h3>Limit breaches</h3>${tb(['Limit', 'Used', 'Risk decision'], brRows)}` : s.ran ? '<p class="note">No limit breaches.</p>' : ''}</div>
      <div class="step"><h3>3. Trade status <span class="chip ${s.pend ? 'pending' : 'confirmed'}">${s.pend ? `${s.pend} awaiting verification` : 'All verified'}</span></h3><p class="note">Product control won't sign while booked trades are unverified. ${s.pend ? 'Middle office clears them under Operations: Verification.' : ''}</p></div>
      <div class="step"><h3>4. Sign-offs and lock</h3><p class="note">Risk signs once the risk run is done and every breach has a decision. Product control signs once prices are verified and no trade is pending, then locks the day.</p><div class="row">${s.w.sign.risk ? `<span class="chip confirmed">Risk signed ${esc(s.w.sign.risk.ts)}</span>` : btn('sign-risk', 'Risk sign-off', okRisk && D.role === 'risk')} ${s.w.sign.pc ? `<span class="chip confirmed">Product control signed ${esc(s.w.sign.pc.ts)}</span>` : btn('sign-pc', 'Product control sign-off', okPc && D.role === 'pc')} ${btn('lock', 'Lock the day', !!(s.w.sign.risk && s.w.sign.pc) && D.role === 'pc')}</div></div>`; }
};
{ const r0 = M.pnlh.run; M.pnlh.run = function () { r0.call(this); const ds = Object.keys(D.eod).sort(); if (!ds.length) return; const rows = ds.map(d => D.eod[d]);
  const el = $('ph-t').closest('.scroll'); let box = $('ph-off'); if (!box) { box = document.createElement('div'); box.id = 'ph-off'; el.parentNode.insertBefore(box, el); }
  box.innerHTML = `<h3>Official P&L from locked closes</h3><div class="scroll"><table class="stack"><thead><tr><th>Close</th><th>Book value (USD)</th><th>P&L (USD)</th><th>VaR 99%</th><th>Locked</th></tr></thead><tbody>${rows.slice().reverse().map(r => `<tr><td>${esc(r.date)}</td><td>${short(r.pv, 'USD')}</td><td>${r.pnl === null ? '—' : `<span class="${r.pnl >= 0 ? 'pn' : 'pm'}">${short(r.pnl, 'USD')}</span>`}</td><td>${r.var99 === null ? '—' : short(r.var99, 'USD')}</td><td>${esc(r.lockedAt)}</td></tr>`).join('')}</tbody></table></div><h3>Snapshots</h3>`; }; }

/* ---------- model validation statuses on the inventory ---------- */
{ const r0 = M.inventory.run; M.inventory.run = function () { r0.call(this); const st = n => D.mvStatus[n] || { st: 'in use, not yet reviewed' };
  const tb = $('in-t'); const head = tb.querySelector('thead tr'); if (head && !head.querySelector('.mvh')) head.insertAdjacentHTML('beforeend', '<th class="mvh">Validation</th>');
  tb.querySelectorAll('tbody tr').forEach((tr, i) => { const n = XINV[i][0], s = st(n); tr.insertAdjacentHTML('beforeend', `<td data-l="Validation"><span class="chip ${s.st === 'approved' ? 'confirmed' : s.st === 'restricted' ? 'rejected' : 'pending'}">${esc(s.st)}</span>${D.role === 'mv' ? ` <button type="button" class="b g" data-mv="approved" data-n="${esc(n)}">Approve</button> <button type="button" class="b g" data-mv="restricted" data-n="${esc(n)}">Restrict</button>` : ''}</td>`); }); };
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button[data-mv]'); if (!b || !jNeed('mv', 'Model approval')) return; D.mvStatus[b.dataset.n] = { st: b.dataset.mv, ts: jNow() }; audit('model ' + b.dataset.mv, b.dataset.n, ''); dsave(); M.inventory.run(); }); }

/* ---------- dashboard: the queue for the role you're in ---------- */
{ const h0 = M.today.html, r0 = M.today.run; M.today.html = () => `<div class="card" id="td-q"></div>` + h0(); M.today.run = function () { r0.call(this); const p = D.book.filter(t => t.wf === 'pending').length, v = D.book.filter(t => t.wf === 'verified').length, L0 = D.eod[D.val], w = D.eodWork[D.val] || {};
  const items = [[`${p} trade${p === 1 ? '' : 's'} awaiting verification`, 'verify', p], [`${v} awaiting confirmation`, 'confirm', v], [L0 ? `Close for ${D.val} locked` : `Close for ${D.val} open${w.sign && w.sign.risk ? ', Risk signed' : ''}`, 'eod', !L0]];
  $('td-q').innerHTML = `<h3>Desk status · you are working as ${esc(jRoleName(D.role))}</h3><div class="row">${items.map(([t, k, warn]) => `<a href="#${k}" class="pill ${warn ? 'wn' : 'up'}">${esc(t)}</a>`).join(' ')}</div>`; }; }

/* ---------- command menu (Ctrl K or /) and shortcuts ---------- */
function jCmds() { const out = []; SECTIONS.forEach(s => s.tabs.filter(t => t[0] !== '|').forEach(t => out.push({ l: navTitle(t), s: s.label, run: () => go(t) })));
  out.push({ l: 'New swap ticket', s: 'F2', run: () => jTicket() }); JROLES.forEach(([k, n]) => out.push({ l: `Switch role: ${n}`, s: 'Role', run: () => setRole(k) }));
  out.push({ l: 'Run the end-of-day close', s: 'Reports', run: () => go('eod') }, { l: 'Recompute risk', s: 'Risk', run: () => { RISK = null; go('risk'); } }); return out; }
const TKP = Object.assign(Object.create(M.pricer), { P: { type: 'tk-prod', ccy: 'tk-pccy', n: 'tk-pn', cp: 'tk-pcp', f1: 'tk-f1', f2: 'tk-f2', cvw: 'tk-cvw', pf: 'tf-', pc: 'tc-' } });
function jTicket() { go('ws'); setTimeout(() => { const el = V('tk-prod') === 'quick' ? $('tk-tenor') : $('tk-prod'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } }, 60); }
function jPalette() { let el = $('cmdk'); if (!el) { el = document.createElement('div'); el.id = 'cmdk'; el.innerHTML = '<div class="box" role="dialog" aria-label="Command menu"><input id="cmdk-q" placeholder="Go to a screen or run an action" aria-label="Command"><ul id="cmdk-l"></ul></div>'; document.body.appendChild(el);
    el.addEventListener('click', e => { if (e.target === el) el.classList.remove('on'); const li = e.target.closest('li[data-i]'); if (li) { el.classList.remove('on'); jPalette.items[+li.dataset.i].run(); } });
    $('cmdk-q').addEventListener('input', () => jPalette.draw()); $('cmdk-q').addEventListener('keydown', e => { const n = jPalette.items.length; if (e.key === 'ArrowDown') { jPalette.i = Math.min(n - 1, jPalette.i + 1); jPalette.draw(true); e.preventDefault(); } else if (e.key === 'ArrowUp') { jPalette.i = Math.max(0, jPalette.i - 1); jPalette.draw(true); e.preventDefault(); } else if (e.key === 'Enter' && n) { el.classList.remove('on'); jPalette.items[jPalette.i].run(); } else if (e.key === 'Escape') el.classList.remove('on'); }); }
  el.classList.add('on'); $('cmdk-q').value = ''; jPalette.i = 0; jPalette.draw(); $('cmdk-q').focus(); }
jPalette.draw = keep => { const q = $('cmdk-q').value.toLowerCase().trim(), all = jCmds(); jPalette.items = all.filter(c => !q || `${c.l} ${c.s}`.toLowerCase().includes(q)).slice(0, 40); if (!keep) jPalette.i = 0;
  $('cmdk-l').innerHTML = jPalette.items.map((c, i) => `<li data-i="${i}"${i === jPalette.i ? ' class="on" aria-selected="true"' : ''}><span>${esc(c.l)}</span><small>${esc(c.s)}</small></li>`).join('') || '<li>No match</li>'; };
document.addEventListener('keydown', e => { const typing = /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); jPalette(); return; }
  if (e.key === '/' && !typing) { e.preventDefault(); jPalette(); return; }
  if (e.key === 'F2') { e.preventDefault(); jTicket(); return; }
  if (e.key === 'Escape') { const el = $('cmdk'); if (el) el.classList.remove('on'); } });
setTimeout(jRoleBox, 0);

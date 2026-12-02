/* ---------- Rates Desk UI: Book (booking system with lifecycle, cash-flow projection and payoffs) ---------- */
let BKSEL = null, BKPAY = null, BKPAY1 = null, BKRM = null;
const BKTXT = ['tenor', 'expiry', 'start', 'end', 'cpty'];
const liveBook = () => D.book.filter(t => t.status !== 'terminated' && t.wf !== 'rejected');
function bkStatus(t, r) { return R.statusOf(t, r); }
M.book = {
  title: 'Book',
  html: () => `<div class="head2"><div><h2>Book</h2><p class="lede">Every trade with its full history. Open a trade to amend, partly unwind, terminate or novate it. Each change is a new version with a time stamp, and the earlier terms stay on record, so P&L can separate market moves from trading decisions. Totals are in USD at the FX rates on the Curves tab.</p></div><div class="kpis" id="bk-kpi"></div></div>
  <div class="form">${fSel('bk-st', 'Status', [['live', 'Live'], ['all', 'All'], ['Terminated', 'Terminated'], ['done', 'Matured, expired or settled']], 'live')}${fSel('bk-cc', 'Currency', [['', 'All'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']], '')}${fSel('bk-ty', 'Product', [['', 'All'], ...Object.entries(R.TYPES)], '')}${fSel('bk-cp', 'Counterparty', [['', 'All']], '')}<label class="f" for="bk-q"><span>Search</span><input id="bk-q" data-nolive="1" placeholder="ID or words in the trade"></label></div>
  <div class="scroll"><table class="stack" id="bk-t"></table></div>
  <div id="bk-d"></div>
  <h3>Projected cash flows</h3><p class="note">Fixed and already-set amounts are firm. Floating amounts are projected from today's forwards; caps and CMS show the model's expected payment. Amounts are signed from your side: + you receive.</p>
  <div class="form">${fSel('bk-hz', 'Monthly buckets for', [['6', 'the next 6 months'], ['12', 'the next 12 months'], ['24', 'the next 24 months']], '12')}${fSel('bk-lc', 'Currency', [['', 'All, in USD'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']], '')}</div>
  <div id="bk-lad"></div><div class="scroll"><table class="stack" id="bk-lt"></table></div><p class="note" id="bk-ln"></p>
  <h3>Fixings due in the next 120 days</h3><div class="scroll"><table class="stack" id="bk-fx"></table></div>
  <h3>Payoff: change in book value if every curve moves in parallel</h3><div class="row"><button type="button" class="b" id="bk-pr">Compute payoff</button><span class="note" id="bk-pp"></span></div><div class="fig sm" id="bk-pf"></div><div class="legend" id="bk-pl"></div>
  <h3>Import and export</h3>
  <div class="row"><button type="button" class="b g" id="bk-exp">Export book (JSON)</button><button type="button" class="b g" id="bk-imp">Import from the box</button><button type="button" class="b g" id="bk-smp">Load the sample book</button><button type="button" class="b g" id="bk-clr">Clear book</button><span class="note" id="bk-msg"></span></div>
  <textarea id="bk-json" data-nolive="1" aria-label="Book JSON" placeholder="Exported JSON appears here; paste a book here to import."></textarea>`,
  init() {
    ['bk-st', 'bk-cc', 'bk-ty', 'bk-cp'].forEach(id => $(id).addEventListener('change', () => this.list()));
    $('bk-q').addEventListener('input', debounce(() => this.list()));
    ['bk-hz', 'bk-lc'].forEach(id => $(id).addEventListener('change', () => this.flows()));
    $('bk-t').addEventListener('click', e => { const b = e.target.closest('button[data-open]'); if (!b) return; BKSEL = BKSEL === b.dataset.open ? null : b.dataset.open; BKPAY1 = null; BKRM = null; this.detail(); this.list();
      if (BKSEL) $('bk-d').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    $('bk-d').addEventListener('click', e => this.act(e));
    $('bk-pr').addEventListener('click', () => this.payoff());
    $('bk-exp').addEventListener('click', () => { $('bk-json').value = JSON.stringify({ book: D.book, cptys: D.cptys, own: D.own, limits: D.limits }, null, 1); $('bk-msg').textContent = 'Copy the text below.'; });
    $('bk-imp').addEventListener('click', () => { try { const o = JSON.parse($('bk-json').value); const b = Array.isArray(o) ? o : o.book; if (!Array.isArray(b)) throw new Error('no "book" array');
      b.forEach(t => { if (!t.id || !t.type || !t.ccy) throw new Error('each trade needs id, type and ccy'); R.ensureBooked(t, t.tradeDate || D.val); }); D.book = b; if (o.cptys) D.cptys = o.cptys; if (o.own) D.own = o.own; if (o.limits) D.limits = o.limits; BKSEL = null; changed(); $('bk-msg').textContent = `Imported ${b.length} trades.`; } catch (e) { $('bk-msg').innerHTML = `<span class="err">${esc(e.message)}</span>`; } });
    $('bk-smp').addEventListener('click', () => { D.book = sampleBook(); D.cptys = clone(R.SAMPLE.cptys); BKSEL = null; changed(); });
    $('bk-clr').addEventListener('click', () => { D.book = []; BKSEL = null; changed(); });
  },
  run() { BKPAY = null; $('bk-pf').innerHTML = ''; $('bk-pl').innerHTML = ''; $('bk-pp').textContent = '';
    const cur = V('bk-cp'); $('bk-cp').innerHTML = [['', 'All'], ...D.cptys.map(x => [x.id, x.name]), ['-', 'None (exchange or held)']].map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const ev = denv(); this.V = R.value(D.book, ev); this.list(); this.detail(); this.flows(); },
  list() { const ev = denv(), v = this.V || R.value(D.book, ev), cp = Object.fromEntries(D.cptys.map(x => [x.id, x.name])), st = V('bk-st'), cc = V('bk-cc'), ty = V('bk-ty'), cpf = V('bk-cp'), q = ($('bk-q').value || '').trim().toLowerCase();
    const live = D.book.filter(t => bkStatus(t, v.byId[t.id]) === 'Live'), usd = live.reduce((s, t) => { const r = v.byId[t.id]; return s + (r && isFinite(r.pvUSD) ? r.pvUSD : 0); }, 0);
    const lc = R.lifecycleCash(D.book, dval() - 31, dval());
    $('bk-kpi').innerHTML = [kpi('Live book PV (USD)', short(usd, 'USD'), usd >= 0 ? 'n' : 'm'), kpi('Live trades', String(live.length), '', `${D.book.length} on record`), kpi('Unwind and termination cash', short(lc.tot, ''), '', 'last 31 days, trade currencies summed')].join('');
    const rows = D.book.filter(t => { const s = bkStatus(t, v.byId[t.id]); if (st === 'live' && s !== 'Live') return false; if (st === 'Terminated' && s !== 'Terminated') return false; if (st === 'done' && !['Matured', 'Expired', 'Settled'].includes(s)) return false;
      if (cc && t.ccy !== cc) return false; if (ty && t.type !== ty) return false; if (cpf === '-' ? t.cpty : cpf && t.cpty !== cpf) return false; if (q && !`${t.id} ${t.label || ''} ${t.type}`.toLowerCase().includes(q)) return false; return true; });
    table('bk-t', ['ID', 'Trade', 'Ccy', 'Counterparty', 'Status', 'Version', 'PV', 'PV (USD)', ''], rows.map(t => { const r = v.byId[t.id] || {}, s = bkStatus(t, r), ver = (t.events || []).length;
      return [esc(t.id), esc(t.label || t.type), t.ccy, esc(cp[t.cpty] || (t.type === 'fut' ? 'Exchange' : t.type === 'bond' ? 'Held security' : '—')), s === 'Live' ? okTag('Live') : pill(s), 'v' + ver,
        r.error ? `<span class="err">${esc(r.error)}</span>` : `<span class="${sgnCls(r.pv)}">${fmtM(r.pv, t.ccy)}</span>`, short(r.pvUSD, 'USD'), `<button type="button" class="b g" data-open="${esc(t.id)}" aria-expanded="${BKSEL === t.id}">${BKSEL === t.id ? 'Close' : 'Open'}</button>`]; }), 'stack');
    if (!rows.length) $('bk-t').innerHTML = '<tbody><tr><td>No trades match these filters.</td></tr></tbody>'; },
  detail() { const el = $('bk-d'), t = D.book.find(x => x.id === BKSEL); if (!t) { el.innerHTML = ''; return; }
    const ev = denv(); let r; try { r = R.price(t, ev, { detail: true }); } catch (e) { r = { pv: NaN, error: e.message, notes: [] }; }
    const s = bkStatus(t, r), cp = D.cptys.find(x => x.id === t.cpty), live = s === 'Live', today = D.val;
    const terms = Object.entries(t).filter(([k]) => !['events', 'label', 'id'].includes(k)).map(([k, x]) => `<tr><th>${esc(k)}</th><td>${esc(typeof x === 'object' ? JSON.stringify(x) : String(x))}</td></tr>`).join('');
    const fields = Object.keys(R.AMENDABLE).filter(k => k in t || (k === 'cpty' && t.type !== 'fut' && t.type !== 'bond')).filter(k => !(k === 'cpty'));
    const key = t.type === 'bond' ? 'face' : t.type === 'fut' ? 'qty' : 'notional', size = Math.abs(+t[key] || 0);
    const inp = (id, label, val, type = 'text') => `<label class="f" for="${id}"><span>${label}</span><input id="${id}" data-nolive="1" ${type === 'number' ? 'type="number" step="any" inputmode="decimal"' : ''} value="${esc(val)}"></label>`;
    el.innerHTML = `<section class="card" id="bk-card"><h3>${esc(t.id)} · ${esc(t.label || t.type)} ${live ? okTag('Live') : pill(s)} <small>v${(t.events || []).length}</small></h3>
      <div class="grid"><div>
        <div class="kpis">${kpi('PV', isFinite(r.pv) ? fmtM(r.pv, t.ccy) : '—', r.pv >= 0 ? 'n' : 'm')}${kpi('Counterparty', esc(cp ? cp.name : t.type === 'fut' ? 'Exchange' : '—'))}</div>
        ${r.error ? `<p class="err">${esc(r.error)}</p>` : ''}
        <h4>History</h4><div class="scroll"><table class="stack" id="bk-ev"></table></div>
        <h4>Cash flows still to come</h4><div class="scroll"><table class="stack" id="bk-cf"></table></div><p class="note" id="bk-cfn"></p>
        <details class="cv"><summary>All terms</summary><div class="scroll"><table class="terms">${terms}</table></div></details>
      </div><div>
        ${live ? `<h4>Change this trade</h4><div class="form">${inp('bk-eff', 'Effective date', today)}${inp('bk-note', 'Note (who asked, why)', '')}</div>
        <div class="row"><select id="bk-af" data-nolive="1" aria-label="Field to amend">${fields.map(k => `<option value="${k}">${esc(R.AMENDABLE[k])}</option>`).join('')}</select><input id="bk-av" data-nolive="1" aria-label="New value" placeholder="new value"><button type="button" class="b g" data-act="amend">Amend</button></div>
        ${t.type !== 'fut' ? `<div class="row"><input id="bk-ua" data-nolive="1" type="number" step="any" inputmode="decimal" aria-label="Amount to unwind" placeholder="amount to unwind (of ${size.toLocaleString('en-US')})"><input id="bk-uc" data-nolive="1" type="number" step="any" inputmode="decimal" aria-label="Cash for the unwound part" placeholder="cash, + received (blank = fair value)"><button type="button" class="b g" data-act="unwind">Partial unwind</button></div>` : ''}
        <div class="row"><input id="bk-tc" data-nolive="1" type="number" step="any" inputmode="decimal" aria-label="Termination cash" placeholder="cash, + received (blank = PV ${isFinite(r.pv) ? Math.round(r.pv).toLocaleString('en-US') : ''})"><button type="button" class="b g" data-act="terminate">Terminate</button></div>
        ${t.type !== 'fut' && t.type !== 'bond' ? `<div class="row"><select id="bk-nc" data-nolive="1" aria-label="New counterparty">${D.cptys.filter(x => x.id !== t.cpty).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select><button type="button" class="b g" data-act="novate">Novate</button></div>` : ''}
        <p class="note" id="bk-am"></p>` : `<p class="note">${esc(s)}: no further changes. The history and cash stay on record.</p>`}
        <h4>Payoff</h4><div class="row"><button type="button" class="b g" data-act="payoff">Show payoff</button><span class="note" id="bk-p1n"></span></div><div class="fig sm" id="bk-p1"></div><div class="legend" id="bk-p1l"></div>
        <div class="row"><button type="button" class="b g" data-act="remove">${BKRM === t.id ? 'Confirm: remove from the book' : 'Remove (booked in error)'}</button></div>
      </div></div></section>`;
    table('bk-ev', ['Version', 'Recorded', 'Event', 'Effective', 'Changes', 'Cash', 'Note'], (t.events || []).map(e => ['v' + e.v, esc(new Date(e.at).toLocaleString()), esc(R.EVENTS[e.type] || e.type), esc(e.eff || ''),
      esc(Object.entries(e.changes || {}).map(([k, [a, b]]) => `${k}: ${a ?? '—'} → ${b}`).join('; ')), e.cash ? fmtM(e.cash, t.ccy) : '', esc(e.note || '')]), 'stack');
    const pf = R.projectFlows([t], ev); table('bk-cf', ['Pays', 'What', 'Kind', 'Rate', 'Amount'], pf.flows.map(f => [E.iso(f.pay), esc(f.what), f.kind, f.rate !== undefined ? pct(f.rate, 4) : '', `<span class="${sgnCls(f.amt)}">${fmtM(f.amt, t.ccy)}</span>`]), 'stack');
    $('bk-cfn').textContent = pf.skipped.map(x => x.why).join('; ') || (pf.flows.length ? '' : 'No cash flows left.');
    if (BKPAY1 && BKPAY1.id === t.id) this.draw1(t, r); },
  act(e) { const b = e.target.closest('button[data-act]'); if (!b) return; const t = D.book.find(x => x.id === BKSEL); if (!t) return; const a = b.dataset.act, msg = m => { const el = $('bk-am'); if (el) el.innerHTML = m; };
    if (a === 'payoff') { this.payoff1(t); return; }
    if (a === 'remove') { if (BKRM !== t.id) { BKRM = t.id; this.detail(); return; } D.book = D.book.filter(x => x.id !== t.id); BKSEL = null; BKRM = null; changed(); return; }
    const eff = ($('bk-eff').value || D.val).trim(), note = ($('bk-note').value || '').trim();
    if (!isFinite(E.parseDate(eff))) { msg('<span class="err">Effective date must be YYYY-MM-DD.</span>'); return; }
    try { const ev = denv(), pv = R.price(t, ev).pv;
      if (a === 'amend') { const k = $('bk-af').value, raw = $('bk-av').value.trim(); if (raw === '') throw new Error('enter the new value'); const val = BKTXT.includes(k) ? raw : parseFloat(raw); if (!BKTXT.includes(k) && !isFinite(val)) throw new Error('enter a number');
        if (['tenor', 'expiry', 'start', 'end'].includes(k) && raw !== 'spot' && !R.tenor(raw)) throw new Error('use a tenor like 5Y, 18M or 6M');
        const test = { ...t, [k]: val }; R.price(test, ev); R.amend(t, { [k]: val }, eff, note); }
      else if (a === 'unwind') { const amt = parseFloat($('bk-ua').value), key = t.type === 'bond' ? 'face' : 'notional'; if (!isFinite(amt)) throw new Error('enter the amount to unwind'); const c = $('bk-uc').value.trim(), cash = c === '' ? pv * Math.abs(amt) / Math.abs(+t[key]) : parseFloat(c); R.unwind(t, amt, cash, eff, note); }
      else if (a === 'terminate') { const c = $('bk-tc').value.trim(), cash = c === '' ? pv : parseFloat(c); if (!isFinite(cash)) throw new Error('cash must be a number'); R.terminate(t, cash, eff, note); }
      else if (a === 'novate') { R.novate(t, $('bk-nc').value, eff, note); }
      t.label = M.pricer.label(t); BKPAY1 = null; changed(); }
    catch (err) { msg(`<span class="err">${esc(err.message)}</span>`); } },
  payoff1(t) { $('bk-p1n').textContent = 'Revaluing under parallel shifts…'; const g = R.payoffGen([t], D.markets, dval(), { fixings: D.fixings });
    runSteps(g, s => { $('bk-p1n').textContent = `Revaluing: ${s.stage}`; }, (P, err) => { if (err) { $('bk-p1n').textContent = err.message; return; } BKPAY1 = { id: t.id, P }; let r = null; try { r = R.price(t, denv(), {}); } catch (e) { /* shown elsewhere */ } this.draw1(t, r); }); },
  draw1(t, r) { const P = BKPAY1.P, pts = P.rows[t.id] || [], ex = R.expiryPayoff(t, r, P.shifts), c = t.ccy, series = [{ pts, c: 'var(--pr)', main: true }];
    if (ex) series.push({ pts: ex, c: 'var(--ca)', dash: true });
    plot($('bk-p1'), { series, xf: x => (x > 0 ? '+' : '') + x, yf: y => short(y, c), ml: 66, xl: 'parallel shift, bp', label: 'trade payoff' });
    $('bk-p1l').innerHTML = `<span><i style="background:var(--pr)"></i>Value today after the shift</span>${ex ? `<span><i style="background:var(--ca)"></i>${t.type === 'fra' ? 'Settlement amount if the fixing moves by the shift' : 'Value at expiry if the rate ends the shift away from today\'s forward'}</span>` : ''}`;
    $('bk-p1n').textContent = `Every quote in ${c} moved by the same amount; ${P.shifts.length} full revaluations.`; },
  flows() { const ev = denv(), hz = +V('bk-hz') || 12, lc = V('bk-lc'), pf = R.projectFlows(liveBook(), ev), fl = lc ? pf.flows.filter(f => f.ccy === lc) : pf.flows, L = R.ladder(fl, ev.val, hz), fx = c => D.markets[c].fx;
    const ccys = lc ? [lc] : [...new Set(fl.map(f => f.ccy))];
    $('bk-lad').innerHTML = bars(L.map(x => ({ l: x.k, v: lc ? (x.b[lc] ? x.b[lc].known + x.b[lc].projected : 0) : Object.entries(x.b).reduce((s, [c, y]) => s + (y.known + y.projected) / fx(c), 0) })), lc || 'USD');
    table('bk-lt', ['Period', ...ccys.flatMap(c => [`${c} firm`, `${c} projected`]), ...(lc ? [] : ['Net (USD)'])], L.map(x => [x.k, ...ccys.flatMap(c => [x.b[c] ? fmtM(x.b[c].known, c) : '', x.b[c] ? fmtM(x.b[c].projected, c) : '']),
      ...(lc ? [] : [short(Object.entries(x.b).reduce((s, [c, y]) => s + (y.known + y.projected) / fx(c), 0), 'USD')])]), 'stack');
    $('bk-ln').textContent = pf.skipped.length ? `Not in the ladder: ${pf.skipped.map(x => `${x.id} (${x.why})`).join('; ')}.` : '';
    const fd = R.fixingsDue(liveBook(), ev, 120); table('bk-fx', ['Fixing date', 'Trade', 'Index', 'For'], fd.slice(0, 40).map(f => [E.iso(f.date), esc(f.id), esc(f.index), esc(f.what)]), 'stack');
    if (!fd.length) $('bk-fx').innerHTML = '<tbody><tr><td>No fixings due.</td></tr></tbody>'; },
  payoff() { const bk = liveBook(); if (!bk.length) { $('bk-pp').textContent = 'No live trades.'; return; } progress('bk-pp', 0, 'Revaluing…');
    runSteps(R.payoffGen(bk, D.markets, dval(), { fixings: D.fixings }), s => progress('bk-pp', s.done / s.total, `Revaluing the book: ${s.stage}`), (P, err) => { if (err) { fail('bk-pp', err); return; } progress('bk-pp', null); BKPAY = P; this.drawBook(); }); },
  drawBook() { const P = BKPAY, bk = liveBook(), byC = {}, cols = ['var(--pr)', 'var(--ca)', '#7a5c99', '#3f7f5f'];
    bk.forEach(t => { const pts = P.rows[t.id]; if (!pts) return; const z = pts.find(p => p[0] === 0); if (!z || !isFinite(z[1])) return; const f = D.markets[t.ccy].fx; byC[t.ccy] = byC[t.ccy] || P.shifts.map(s => [s, 0]);
      pts.forEach(([s, v], i) => { if (isFinite(v)) byC[t.ccy][i][1] += (v - z[1]) / f; }); });
    const series = Object.entries(byC).map(([c, pts], i) => ({ pts, c: cols[i % cols.length], main: i === 0 })), tot = P.shifts.map((s, i) => [s, Object.values(byC).reduce((a, p) => a + p[i][1], 0)]);
    if (series.length > 1) series.push({ pts: tot, c: 'var(--ink)', w: 2.5 });
    plot($('bk-pf'), { series, xf: x => (x > 0 ? '+' : '') + x, yf: y => short(y, 'USD'), ml: 66, xl: 'parallel shift in that currency, bp', label: 'book payoff' });
    $('bk-pl').innerHTML = Object.keys(byC).map((c, i) => `<span><i style="background:${cols[i % cols.length]}"></i>${c} trades (in USD)</span>`).join('') + (series.length > Object.keys(byC).length ? '<span><i style="background:var(--ink)"></i>All, if every currency moves together</span>' : '');
    $('bk-pp').textContent = 'Change from today\'s value; full revaluation, options included.'; }
};

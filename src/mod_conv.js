/* ---------- Conventions editor and boot ---------- */
const FREQ = [['1', 'Monthly'], ['3', 'Quarterly'], ['6', 'Semi-annual'], ['12', 'Annual']], BDC = [['MF', 'Modified following'], ['F', 'Following'], ['P', 'Preceding'], ['NONE', 'Unadjusted']];
const freqName = mo => ({ 1: 'monthly', 3: 'quarterly', 6: 'semi-annual', 12: 'annual' }[mo] || mo + '-monthly');
const CF = [['name', 'Market name', 't'], ['ccy', 'Currency code', 't'], ['perUSD', 'Units per 1 USD (FX module)', 'n'], ['rfr.name', 'Overnight index', 't'], ['rfr.dc', 'Overnight day count', 'dc'],
  ['ois.spotLag', 'OIS spot lag (business days)', 'n'], ['ois.fixedMonths', 'OIS fixed-leg frequency', 'f'], ['ois.fixedDC', 'OIS fixed-leg day count', 'dc'], ['ois.payLag', 'OIS payment lag (business days)', 'n'], ['ois.bulletMonths', 'Single payment up to (months)', 'n'], ['ois.bdc', 'Business-day rule', 'b'],
  ['bond.name', 'Government bond', 't'], ['bond.months', 'Bond coupon frequency', 'f'], ['bond.dc', 'Bond accrued day count', 'dc'], ['bond.settleLag', 'Bond settlement (business days)', 'n'],
  ['cap.index', 'Cap index label', 't'], ['cap.months', 'Cap reset frequency', 'f'], ['cap.dc', 'Cap accrual day count', 'dc'], ['cap.rateType', 'Cap rate type', 'rt'], ['cap.payLag', 'Cap payment lag (business days)', 'n'],
  ['vol.model', 'Default volatility model', 'm'], ['vol.cap', 'Cap normal vol (bp)', 'bp'], ['vol.sw', 'Swaption normal vol (bp)', 'bp'], ['vol.black', 'Black vol (%)', 'pc'], ['vol.shift', 'Shift for shifted Black (%)', 'pc'], ['calib.daysPerYear', 'Trading days a year (Δt)', 'n']];
const CFT = [['term.name', 'Term index', 't'], ['term.months', 'Term index frequency', 'f'], ['term.dc', 'Term index day count', 'dc'], ['term.fixedMonths', 'Term swap fixed frequency', 'f'], ['term.fixedDC', 'Term swap fixed day count', 'dc'], ['term.basisBp', 'Basis to OIS (bp)', 'n']];
const getP = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
const setP = (o, p, v) => { const k = p.split('.'), last = k.pop(); k.reduce((a, x) => a[x], o)[last] = v; };
function cfDisplay(t, v) { if (t === 'bp') return +(v * 1e4).toFixed(2); if (t === 'pc') return +(v * 100).toFixed(4); return v; }
function cfParse(t, raw) { if (t === 'bp') return parseFloat(raw) / 1e4; if (t === 'pc') return parseFloat(raw) / 100; if (t === 'n' || t === 'f') return parseFloat(raw); return raw; }
function cfField(path, label, t, v, pre) { const id = pre + path.replace('.', '-');
  if (t === 'dc') return fSel(id, label, DCS, v); if (t === 'f') return fSel(id, label, FREQ, String(v)); if (t === 'b') return fSel(id, label, BDC, v); if (t === 'rt') return fSel(id, label, RATE_TYPES, v); if (t === 'm') return fSel(id, label, MODELS, v);
  if (t === 't') { I[id] = 's'; return `<label class="f" for="${id}"><span>${label}</span><input id="${id}" value="${esc(v)}"></label>`; }
  return fNum(id, label, cfDisplay(t, v)); }
M.conventions = {
  title: 'Conventions',
  html() {
    return `<h2>Market conventions: what changes in the maths</h2>
 <p class="lede">Each row is an input to the formulas, not a label. Changing a market changes year fractions, schedules, settlement dates, compounding and the volatility model in every tab.</p>
 <div class="scroll"><table class="stack" id="cm-t"></table></div>
 <div class="two"><div><h3>Edit the active market</h3><p class="note" id="ce-n"></p>
   <div class="form">${fDate('ce-val', 'Valuation date', S.val)}</div><div class="form" id="ce-f" style="margin-top:10px"></div>
   ${fChk('ce-term', 'Has a separate term index (projected on OIS + basis)', false)}<div class="form" id="ce-tf"></div>
   <div class="row"><button class="b" type="button" id="ce-dup">Duplicate as a custom market</button><button class="b g" type="button" id="ce-reset">Reset to preset</button><button class="b g" type="button" id="ce-del">Delete custom market</button></div></div>
  <div><h3>Share or restore a market</h3><p class="note">Copy the JSON to keep a custom market, or paste one to add it. Saved markets live in this browser only.</p>
   <textarea id="ce-json" data-nolive="1" aria-label="Market JSON"></textarea>
   <div class="row"><button class="b" type="button" id="ce-copy">Copy JSON</button><button class="b g" type="button" id="ce-imp">Add pasted market</button></div><p class="note" id="ce-msg"></p>
   <h3>Sources for the presets</h3><ul class="note" id="ce-src"></ul></div></div>`;
  },
  init() {
    $('ce-val').dataset.nolive = '1';
    $('ce-val').addEventListener('change', () => { const d = V('ce-val'); if (isFinite(d)) { S.val = d; save(); for (const k in CC) delete CC[k]; TABS.forEach(k => { try { M[k].onMarket && M[k].onMarket(); } catch (e) { console.error(e); } }); markAll(); renderHeader(); this.run(); } });
    const onEdit = e => { const t = e.target; if (!t.id || !t.id.startsWith('ce-') || ['ce-val', 'ce-json', 'ce-term'].includes(t.id)) return;
      const f = [...CF, ...CFT].find(([p]) => 'ce-' + p.replace('.', '-') === t.id); if (!f) return; const v = cfParse(f[2], t.value); if ((f[2] === 'n' || f[2] === 'bp' || f[2] === 'pc' || f[2] === 'f') && !isFinite(v)) return;
      setP(mkt(), f[0], v); save(); markAll(); renderHeader(); this.matrix(); };
    $('ce-f').addEventListener('change', onEdit); $('ce-tf').addEventListener('change', onEdit);
    $('ce-term').addEventListener('change', () => { const m = mkt(); m.term = V('ce-term') ? (m.term || { name: m.ccy + ' term rate', months: 6, dc: m.rfr.dc, fixedMonths: 12, fixedDC: m.ois.fixedDC, basisBp: 15 }) : null; save(); markAll(); setMarket(S.mk); });
    $('ce-dup').addEventListener('click', () => { const m = clone(mkt()), n = Object.keys(S.mkts).filter(k => /^C\d+$/.test(k)).length + 1; m.id = 'C' + n; m.name = m.name.replace(/ \(custom.*\)$/, '') + ` (custom ${n})`; S.mkts[m.id] = m; setMarket(m.id); });
    $('ce-reset').addEventListener('click', () => { if (E.markets[S.mk]) { S.mkts[S.mk] = clone(E.markets[S.mk]); setMarket(S.mk); } });
    $('ce-del').addEventListener('click', () => { if (!E.markets[S.mk]) { delete S.mkts[S.mk]; setMarket('US'); } });
    $('ce-copy').addEventListener('click', () => { const t = $('ce-json').value; try { navigator.clipboard.writeText(t).then(() => { $('ce-msg').textContent = 'Copied.'; }, () => { $('ce-msg').textContent = 'Select the text and copy it manually.'; }); } catch (e) { $('ce-msg').textContent = 'Select the text and copy it manually.'; } });
    $('ce-imp').addEventListener('click', () => { try { const m = JSON.parse($('ce-json').value); if (!m || !m.rfr || !m.ois || !m.bond || !m.curve || !Array.isArray(m.curve.quotes)) throw new Error('missing rfr, ois, bond or curve');
      const n = Object.keys(S.mkts).filter(k => /^C\d+$/.test(k)).length + 1; m.id = 'C' + n; m.name = String(m.name || 'Imported') + ` (custom ${n})`; m.cap = m.cap || clone(E.markets.US.cap); m.vol = m.vol || clone(E.markets.US.vol); m.calib = m.calib || { daysPerYear: 252 }; m.perUSD = m.perUSD || 1;
      S.mkts[m.id] = m; setMarket(m.id); $('ce-msg').textContent = 'Added ' + m.name + '.'; } catch (e) { $('ce-msg').textContent = 'Could not read that JSON: ' + e.message; } });
  },
  onMarket() {},
  matrix() { const ms = Object.values(S.mkts), rows = [['Overnight index', m => `${m.rfr.name}, ${m.rfr.dc}`], ['OIS fixed leg', m => `${freqName(m.ois.fixedMonths)}, ${m.ois.fixedDC}; single payment up to ${m.ois.bulletMonths}m`], ['OIS spot / payment lag', m => `T+${m.ois.spotLag} / +${m.ois.payLag}d`],
      ['Term index', m => m.term ? `${m.term.name}, ${m.term.dc}; fixed ${freqName(m.term.fixedMonths)} ${m.term.fixedDC}; basis ${m.term.basisBp} bp` : 'none: overnight only'], ['Government bond', m => `${m.bond.name}: ${freqName(m.bond.months)}, ${m.bond.dc}, T+${m.bond.settleLag}`],
      ['Caps', m => `${m.cap.index}, ${freqName(m.cap.months)}, ${m.cap.dc}`], ['Option quotes', m => m.vol.model === 'normal' ? `normal: caps ${fx(m.vol.cap * 1e4, 0)} bp, swaptions ${fx(m.vol.sw * 1e4, 0)} bp (sample)` : 'lognormal'], ['Δt for calibration', m => `1/${m.calib.daysPerYear}`], ['Starter curve', m => `${m.curve.label} (${m.curve.asOf})`]];
    table('cm-t', ['Input'].concat(ms.map(m => esc(m.name))), rows.map(([l, f]) => [l].concat(ms.map(m => esc(f(m))))));
    $('cm-t').querySelectorAll('td').forEach(td => td.classList.add('w')); },
  run() {
    const m = mkt(); this.matrix(); setV('ce-val', S.val);
    $('ce-n').textContent = `Editing ${m.name}. Changes apply at once and are saved in this browser.`;
    $('ce-f').innerHTML = CF.map(([p, l, t]) => cfField(p, l, t, getP(m, p), 'ce-')).join('');
    setV('ce-term', !!m.term); $('ce-tf').innerHTML = m.term ? CFT.map(([p, l, t]) => cfField(p, l, t, getP(m, p), 'ce-')).join('') : '';
    $('ce-del').style.display = E.markets[m.id] ? 'none' : ''; $('ce-reset').style.display = E.markets[m.id] ? '' : 'none';
    $('ce-json').value = JSON.stringify(m, null, 1);
    $('ce-src').innerHTML = Object.values(E.markets).map(x => `<li>${esc(x.name)}: ${esc(x.curve.source)}.</li>`).join('') + '<li>Conventions: FBIL and CCIL MIBOR-OIS methodology; RBI G-sec primer (30/360, semi-annual, T+1); Bank of England SONIA working group (ACT/365F, no payment lag); LCH and Clarus OIS conventions (€STR ACT/360 with 1-day lag, SOFR ACT/360 with 2-day lag); FIMMDA SORR-OIS proposal (T+1).</li>';
  }
};

/* ---------- boot: sections in the order of a trader's day: what is happening, the market, why, what to do, doing it, managing it, closing the day ---------- */
const LAB = ['curves', 'short-rates', 'bonds', 'forward-models', 'fx', 'caps', 'swaptions', 'credit', 'notes-vs-market', 'conventions'];
const TABS = [...DESK, ...LAB];
const SECTIONS = [
  { id: 'dash', label: 'Dashboard', tabs: ['today', 'rnote', 'playbook', 'calendar', 'alerts'] },
  { id: 'markets', label: 'Markets', tabs: ['desk', 'vol', 'fixings', 'auctions', 'marks', 'data'] },
  { id: 'uslive', label: 'US live', tabs: ['us', 'ustsy', 'usfund', 'usinfl'] },
  { id: 'research', label: 'Research', tabs: ['rdos', 'news', 'rlib', 'rask'] },
  { id: 'ideas', label: 'Ideas', tabs: ['ideas', 'signals', 'rv', 'volrv', 'carry', 'basis', 'policy', 'bt', 'rviews'] },
  { id: 'pricing', label: 'Pricing', tabs: ['pricer', 'models'] },
  { id: 'trading', label: 'Trading', tabs: ['ws', 'orders', 'book'] },
  { id: 'risk', label: 'Risk', tabs: ['risk', 'var', 'scen', 'limits', 'hedge', 'xva'] },
  { id: 'pnl', label: 'P&L', tabs: ['pnl', 'pnlh', 'perf', 'costs'] },
  { id: 'ops', label: 'Operations', tabs: ['eod', 'verify', 'orv', 'confirm', 'settle'] },
  { id: 'reports', label: 'Reports', tabs: ['report', 'inventory', 'audit', 'platform'] },
  { id: 'library', label: 'Library', tabs: ['bonds', 'caps', 'swaptions', 'short-rates', 'forward-models', 'credit', 'fx', '|Reference', 'curves', 'notes-vs-market', 'conventions'] }];
const NAVT = { playbook: 'Event playbook', rnote: 'Morning note', rdos: 'Dossiers', rviews: 'Views and track record', rlib: 'Research library', rask: 'Ask research', alerts: 'Alerts', orders: 'Orders and RFQs', perf: 'Fund performance', bt: 'Backtests', ws: 'Workspace', verify: 'Verification', confirm: 'Confirmations', settle: 'Payments due', eod: 'End of day', orv: 'Independent revaluation', audit: 'Audit trail', today: 'Overview', desk: 'Curves', marks: 'Daily marks', vol: 'Vol surfaces', fixings: 'Fixings', calendar: 'Calendar', news: 'News', auctions: 'Positioning and supply', pricer: 'Trade ticket', models: 'Models', book: 'Blotter', signals: 'Signals', rv: 'Curve RV', volrv: 'Vol RV', carry: 'Carry and roll', basis: 'Futures basis', policy: 'Policy path', ideas: 'Trade ideas', risk: 'Sensitivities', var: 'VaR and ES', scen: 'Stress and scenarios', limits: 'Limits', hedge: 'Hedging', pnl: 'Daily P&L', pnlh: 'P&L history', costs: 'Costs and financing', report: 'Daily pack', inventory: 'Model inventory', us: 'US market', ustsy: 'Treasury curve', usfund: 'Funding and liquidity', usinfl: 'Inflation and real yields', data: 'Feeds and files', platform: 'Checks and export', xva: 'XVA and margin', bonds: 'Bond calculator', caps: 'Caps and floors', swaptions: 'Swaption models', 'short-rates': 'Short-rate models', 'forward-models': 'HJM and BGM', fx: 'FX and numéraire', curves: 'Textbook curves' };
const PURPOSE = { bonds: 'Price a coupon bond from its yield, or the yield from its price, with its risk measures.', caps: 'Price a cap or floor caplet by caplet on the market\'s index, and read the implied volatility.',
  swaptions: 'Price a European payer or receiver swaption on the overnight or term index, with the annuity and implied volatility.', 'short-rates': 'Fit a mean-reverting short-rate model to rate history and simulate paths against the curve.',
  'forward-models': 'Simulate HJM, two-factor and BGM forward-rate models and check that they reprice today\'s curve.', credit: 'Compare the default probabilities priced in CDS with historical default rates.',
  fx: 'FX forwards and options from the interest-rate differential, and the change of numéraire behind them.', curves: 'The course\'s curve formulas: bootstrapping, interpolation and Nelson–Siegel fits.',
  'notes-vs-market': 'Every worked number in the FN6813 notes, re-run and set against market convention.', conventions: 'Conventions and data behind the research tools; edit a market or add one.' };
const navTitle = k => NAVT[k] || M[k].title;
const secOf = k => SECTIONS.find(s => s.tabs.includes(k)) || SECTIONS[0];
const LASTTAB = {};
function renderHeader() {
  $('mk').innerHTML = Object.values(S.mkts).map(m => `<button type="button" data-mk="${esc(m.id)}" aria-pressed="${m.id === S.mk}" title="${esc(m.name)}">${esc(DCCY[m.id] || m.name)}</button>`).join('');
  const m = mkt(), it = a => a.map(([k, v]) => `<span>${k}: <b>${esc(v)}</b></span>`).join('');
  if (LAB.includes(ACTIVE)) { const desk = D.labSrc === 'desk';
    $('conv').innerHTML = it([['Research data', `${desk ? 'desk curves' : 'textbook presets'}, ${m.curve.asOf}`], ['Valuation', E.fmtD(S.val)], ['Overnight', `${m.rfr.name}, ${m.rfr.dc}`], ['Bonds', `${m.bond.name}, ${freqName(m.bond.months)}`], ['Vol quotes', m.vol.model === 'normal' ? 'normal (bp)' : 'lognormal']]) +
      `<button type="button" class="hb" data-lab="${desk ? 'preset' : 'desk'}">${desk ? 'Use textbook presets' : 'Use desk curves'}</button>`; return; }
  const c = dccy(), dm = D.markets[c], oc = dm.curves.find(x => x.role === 'ois'); let f = null; try { f = feedNow(); } catch (e) { f = null; }
  $('conv').innerHTML = it([...(DCCY[S.mk] ? [] : [['Currency', c + ' (custom market: the desk uses USD)']]), ['Valuation', E.fmtD(dval())], ['Curve data', oc ? oc.asOf : '—'], ['Digest', f && f.asOf ? E.fmtD(E.parseDate(f.asOf)) : 'none yet'], ['Vols', dm.vol.illustrative ? 'illustrative' : 'yours']]);
}
function renderNav(k) { const sec = secOf(k);
  $('secs').innerHTML = SECTIONS.map(s => `<button type="button" data-sec="${s.id}" aria-pressed="${s === sec}">${esc(s.label)}</button>`).join('');
  $('tabs').innerHTML = sec.tabs.length > 1 ? sec.tabs.map(t => t[0] === '|' ? `<span class="grp">${esc(t.slice(1))}</span>` : `<a href="#${t}" data-tab="${t}"${t === k ? ' aria-current="page"' : ''}>${esc(navTitle(t))}</a>`).join('') : '';
  $('tabs').hidden = sec.tabs.length < 2;
  const tr = $('tree'); if (tr) tr.innerHTML = SECTIONS.map(s => { const on = s === sec, n = s.tabs.filter(t => t[0] !== '|').length;
    return `<div class="sg"><button type="button" data-sec="${s.id}" aria-expanded="${on}">${esc(s.label)}${on ? '' : `<small>${n}</small>`}</button>${on ? s.tabs.map(t => t[0] === '|' ? `<span class="grp">${esc(t.slice(1))}</span>` : `<a href="#${t}" data-tab="${t}"${t === k ? ' aria-current="page"' : ''}>${esc(navTitle(t))}</a>`).join('') : ''}</div>`; }).join(''); }
const CLK = [['NY', 'America/New_York'], ['LDN', 'Europe/London'], ['MUM', 'Asia/Kolkata'], ['TKY', 'Asia/Tokyo']];
function clocks() { const el = $('clk'); if (!el) return; const d = new Date();
  el.innerHTML = CLK.map(([l, z]) => { let t = ''; try { t = new Intl.DateTimeFormat('en-GB', { timeZone: z, hour: '2-digit', minute: '2-digit', hour12: false }).format(d); } catch (e) { t = '—'; } return `<span>${l} <b>${t}</b></span>`; }).join(''); }
/* long introductions show two lines until opened */
function declutter() { document.querySelectorAll('main .panel p.lede').forEach(p => { if (p.dataset.clip || p.textContent.length < 170) return; p.dataset.clip = '1'; p.classList.add('clip');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'more'; b.textContent = 'More'; b.setAttribute('aria-expanded', 'false');
  b.addEventListener('click', () => { const o = p.classList.toggle('open'); b.textContent = o ? 'Less' : 'More'; b.setAttribute('aria-expanded', String(o)); }); p.after(b); }); }
const MOVED = { usdata: 'calendar' }; // pages folded into others keep their old links working
function show(k) { k = MOVED[k] || k; if (!M[k] || !TABS.includes(k)) k = 'today'; ACTIVE = k; LASTTAB[secOf(k).id] = k; renderHeader(); renderNav(k);
  document.querySelectorAll('main .panel').forEach(p => p.classList.toggle('on', p.id === 'p-' + k));
  const a = document.querySelector(`#tabs a[data-tab="${k}"]`), w = $('tabs'); if (a && w) w.scrollLeft = Math.max(0, a.offsetLeft - w.clientWidth / 2 + a.offsetWidth / 2);
  if (dirty.has(k)) runMod(k); declutter(); }
function go(k) { const top = ACTIVE !== k; show(k); try { history.replaceState(null, '', '#' + k); } catch (x) { /* ignore */ } if (top) try { window.scrollTo(0, 0); } catch (x) { /* ignore */ } }
function setMarket(id) { S.mk = id in S.mkts ? id : 'US'; save(); renderHeader(); TABS.forEach(k => { try { M[k].onMarket && M[k].onMarket(); } catch (e) { console.error(e); } }); markAll(); runMod(ACTIVE); }
function boot() {
  { const h = MOVED[location.hash.slice(1)] || location.hash.slice(1); ACTIVE = M[h] && TABS.includes(h) ? h : 'today'; }
  $('main').innerHTML = TABS.map(k => `<section class="panel band" id="p-${k}"><div class="wrap"><div id="p-${k}-err"></div>${PURPOSE[k] ? `<p class="purpose"><b>${esc(navTitle(k))}.</b> ${esc(PURPOSE[k])}</p>` : ''}${M[k].html()}</div></section>`).join('');
  TABS.forEach(k => { try { M[k].init(); } catch (e) { console.error(k, e); } });
  TABS.forEach(k => { try { M[k].onMarket && M[k].onMarket(); } catch (e) { console.error(k, e); } });
  markAll(); declutter();
  $('mk').addEventListener('click', e => { const b = e.target.closest('button[data-mk]'); if (b) setMarket(b.dataset.mk); });
  $('secs').addEventListener('click', e => { const b = e.target.closest('button[data-sec]'); if (!b) return; const s = SECTIONS.find(x => x.id === b.dataset.sec); go(LASTTAB[s.id] || s.tabs.find(t => t[0] !== '|')); });
  $('tabs').addEventListener('click', e => { const a = e.target.closest('a[data-tab]'); if (!a) return; e.preventDefault(); go(a.dataset.tab); });
  $('tree').addEventListener('click', e => { const a = e.target.closest('a[data-tab]'); if (a) { e.preventDefault(); go(a.dataset.tab); return; } const b = e.target.closest('button[data-sec]'); if (!b) return; const s = SECTIONS.find(x => x.id === b.dataset.sec); go(LASTTAB[s.id] || s.tabs.find(t => t[0] !== '|')); });
  clocks(); setInterval(clocks, 30000);
  $('conv').addEventListener('click', e => { const b = e.target.closest('button[data-lab]'); if (b) labApply(b.dataset.lab, true); });
  $('main').addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (!a) return; const k = a.getAttribute('href').slice(1); if (!M[k]) return; e.preventDefault(); go(k); });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(ACTIVE);
  syncInit(); feedInit();
}

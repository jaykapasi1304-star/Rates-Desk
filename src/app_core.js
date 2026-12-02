/* ---------- core: helpers, state, charts ---------- */
const E = window.RL;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const pct = (x, d = 3) => isFinite(x) ? (x * 100).toFixed(d) + '%' : '—';
const bps = (x, d = 1) => isFinite(x) ? (x * 1e4).toFixed(d) + ' bp' : '—';
const fx = (x, d = 4) => isFinite(x) ? Number(x).toFixed(d) : '—';
const sgn = x => (x >= 0 ? '+' : '−') + Math.abs(x);
const dbp = (a, b, d = 1) => isFinite(a) && isFinite(b) ? ((a - b) * 1e4 >= 0 ? '+' : '−') + Math.abs((a - b) * 1e4).toFixed(d) + ' bp' : '—';
function money(x, ccy, dec = 0) { if (!isFinite(x)) return '—'; if (Math.abs(x) < 0.5 * 10 ** -dec) x = 0; try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: ccy || mkt().ccy, maximumFractionDigits: dec, minimumFractionDigits: dec }).format(x); } catch (e) { return x.toFixed(dec); } }
const VERSION = 3, KEY = 'fn6813-rates-lab';
const S = { v: VERSION, mk: 'US', val: E.ymd(2026, 12, 1), interp: 'loglinear', mkts: clone(E.markets) };
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === VERSION && s.mkts) { S.mk = s.mk in s.mkts ? s.mk : 'US'; S.val = s.val || S.val; S.interp = s.interp || S.interp; S.mkts = s.mkts; } } catch (e) { /* storage unavailable */ }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } }
const mkt = (id = S.mk) => S.mkts[id];
const CC = {};
function curveOf(id = S.mk) { const m = mkt(id), key = JSON.stringify([m.curve.quotes, m.ois, m.rfr, m.bond, S.interp, S.val]);
  if (!CC[id] || CC[id].key !== key) CC[id] = { key, ...E.buildCurve(m, S.val, { interp: S.interp }) }; return CC[id]; }
const disc = (id) => curveOf(id).curve;
const projOf = (id = S.mk) => { const m = mkt(id); return m.term ? disc(id).shifted(m.term.basisBp) : disc(id); };
const tau = d => (d - S.val) / 365;

/* inputs */
const I = {};
function fNum(id, label, value, o = {}) { I[id] = 'n'; return `<label class="f" for="${id}"><span>${label}</span><span class="in"><input id="${id}" type="number" inputmode="decimal" step="${o.step || 'any'}" value="${value}"${o.ph ? ` placeholder="${o.ph}"` : ''}>${o.u ? `<i id="${id}-u">${o.u}</i>` : ''}</span>${o.hint ? `<small>${o.hint}</small>` : ''}</label>`; }
function fSel(id, label, opts, value) { I[id] = 's'; return `<label class="f" for="${id}"><span>${label}</span><select id="${id}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`; }
function fDate(id, label, value) { I[id] = 'd'; return `<label class="f" for="${id}"><span>${label}</span><input id="${id}" type="date" value="${E.iso(value)}"></label>`; }
function fChk(id, label, on) { I[id] = 'c'; return `<label class="c" for="${id}"><input id="${id}" type="checkbox"${on ? ' checked' : ''}><span>${label}</span></label>`; }
function V(id) { const e = $(id); if (!e) return undefined; const t = I[id]; if (t === 'n') return e.value.trim() === '' ? NaN : parseFloat(e.value); if (t === 'c') return e.checked; if (t === 'd') return E.parseDate(e.value); return e.value; }
function setV(id, x) { const e = $(id); if (!e) return; if (I[id] === 'c') e.checked = !!x; else if (I[id] === 'd') e.value = E.iso(x); else e.value = x; }
const DCS = [['ACT/360', 'ACT/360'], ['ACT/365F', 'ACT/365 Fixed'], ['ACT/ACT ISDA', 'ACT/ACT ISDA'], ['ACT/ACT ICMA', 'ACT/ACT ICMA'], ['30/360', '30/360 (bond basis)'], ['30E/360', '30E/360 (Eurobond)'], ['YEARS', 'Notes: T − t in years']];
const MODELS = [['normal', 'Bachelier (normal, bp vol)'], ['black', 'Black (lognormal, % vol)'], ['shifted', 'Shifted Black (% vol)']];
const volIn = (model, x) => model === 'normal' ? x / 1e4 : x / 100;
const volOut = (model, v) => model === 'normal' ? +(v * 1e4).toFixed(2) : +(v * 100).toFixed(3);
const volUnit = model => model === 'normal' ? 'bp' : '%';

/* output helpers */
const kpi = (label, value, cls = '', small = '') => `<div class="kpi ${cls}"><span>${label}</span><b>${value}</b>${small ? `<small>${small}</small>` : ''}</div>`;
function steps(id, arr) { const el = $(id); if (el) el.innerHTML = arr.map(s => `<li><b>${s[0]}</b>${s[3] ? ` <span class="ref">${s[3]}</span>` : ''}<span class="fx">${s[1]}</span>${s[2] !== undefined ? `<span class="vl">${esc(s[2])}</span>` : ''}</li>`).join(''); }
function table(id, head, rows, cls = '') { const el = $(id); if (!el) return; if (cls) el.className = cls;
  el.innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td data-l="${esc(String(head[i]).replace(/<[^>]+>/g, ''))}">${c}</td>`).join('')}</tr>`).join('')}</tbody>`; }
function legend(id, items) { const el = $(id); if (el) el.innerHTML = items.map(([l, c, d]) => `<span><i class="${d ? 'd' : ''}" style="background:${c};color:${c}"></i>${l}</span>`).join(''); }
function fail(id, e) { const el = $(id); if (el) el.innerHTML = `<p class="err">Could not compute: ${esc(e.message || e)}</p>`; console.error(e); }

/* charts: SVG drawn at real pixel size, redrawn on resize */
function ticks(lo, hi, n) { const span = hi - lo || Math.abs(hi) || 1, raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  const st = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p, t = []; for (let v = Math.ceil(lo / st) * st; v <= hi + st * 1e-9; v += st) t.push(+v.toPrecision(12)); return t; }
function plot(el, spec) { if (!el) return; el._spec = spec; drawPlot(el, true); if (!el._ro && window.ResizeObserver) { el._ro = new ResizeObserver(() => drawPlot(el, false)); el._ro.observe(el); } }
function drawPlot(el, anim) {
  const s = el._spec; if (!s) return; const W = el.clientWidth, H = el.clientHeight; if (W < 20 || H < 20) return;
  const narrow = W < 520, m = { l: s.ml || 58, r: 12, t: 12, b: s.xl ? 46 : 34 };
  const xs = [], ys = [];
  s.series.forEach(q => q.pts.forEach(([x, y]) => { if (isFinite(x) && isFinite(y)) { xs.push(x); ys.push(y); } }));
  (s.hist || []).forEach(b => { xs.push(b.x0, b.x1); ys.push(0, b.h); });
  (s.bands || []).forEach(b => { xs.push(b.x0, b.x1); });
  if (!xs.length) { el.innerHTML = ''; return; }
  let x0 = s.x0 ?? Math.min(...xs), x1 = s.x1 ?? Math.max(...xs), y0 = s.y0 ?? Math.min(...ys), y1 = s.y1 ?? Math.max(...ys);
  if (x1 === x0) x1 = x0 + 1; const pad = (y1 - y0) * 0.08 || Math.abs(y1) * 0.1 || 1; if (s.y0 === undefined) y0 -= pad; if (s.y1 === undefined) y1 += pad;
  const X = x => m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r), Y = y => H - m.b - (y - y0) / (y1 - y0) * (H - m.t - m.b);
  let g = '';
  ticks(y0, y1, narrow ? 4 : 6).forEach(t => { if (t < y0 || t > y1) return; g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" stroke="var(--line)"/><text x="${m.l - 6}" y="${(Y(t) + 4).toFixed(1)}" text-anchor="end">${esc(s.yf ? s.yf(t) : t)}</text>`; });
  const xt = ticks(x0, x1, narrow ? 4 : 7); xt.forEach((t, i) => { if (t < x0 - 1e-12 || t > x1 + 1e-12) return; g += `<text x="${X(t).toFixed(1)}" y="${H - m.b + 18}" text-anchor="middle">${esc(s.xf ? s.xf(t) : t)}</text>`; });
  g += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="var(--ink)"/>`;
  if (y0 < 0 && y1 > 0) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--mut)" stroke-dasharray="2 3"/>`;
  (s.bands || []).forEach(b => { g += `<rect x="${X(b.x0)}" y="${m.t}" width="${Math.max(X(b.x1) - X(b.x0), 1)}" height="${H - m.t - m.b}" fill="var(--soft)"/>`; });
  (s.hist || []).forEach(b => { g += `<rect x="${(X(b.x0) + 0.5).toFixed(1)}" y="${Y(b.h).toFixed(1)}" width="${Math.max(X(b.x1) - X(b.x0) - 1, 0.5).toFixed(1)}" height="${(Y(0) - Y(b.h)).toFixed(1)}" fill="var(--soft)" stroke="var(--line)"/>`; });
  s.series.forEach(q => { let d = '', pen = false; q.pts.forEach(([x, y]) => { if (!isFinite(x) || !isFinite(y)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(x).toFixed(1) + ',' + Y(y).toFixed(1); pen = true; });
    if (q.dots) q.pts.forEach(([x, y]) => { if (isFinite(y)) g += `<circle cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="${q.r || 3.5}" fill="${q.c}" stroke="var(--bg)" stroke-width="1.5"/>`; });
    else g += `<path class="${q.main && anim ? 'ln' : ''}" d="${d}" fill="none" stroke="${q.c}" stroke-width="${q.w || 2}"${q.dash ? ' stroke-dasharray="7 5"' : ''}${q.op ? ` opacity="${q.op}"` : ''} stroke-linejoin="round" stroke-linecap="round"/>`; });
  if (s.xl) g += `<text x="${W - m.r}" y="${H - 4}" text-anchor="end">${esc(s.xl)}</text>`;
  if (s.note && !narrow) g += `<text x="${m.l + 8}" y="${m.t + 14}" text-anchor="start">${esc(s.note)}</text>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(s.label || 'chart')}">${g}</svg>`;
  if (anim) el.querySelectorAll('path.ln').forEach(p => { try { p.style.setProperty('--len', Math.ceil(p.getTotalLength()) + 1); } catch (e) { p.classList.remove('ln'); } });
}
const C = { pr: 'var(--pr)', ca: 'var(--ca)', ink: 'var(--ink)', mut: 'var(--mut)', line: 'var(--line)' };
const yPct = d => t => (t * 100).toFixed(d) + '%';
const grid = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

/* modules registry */
const M = {};
let ACTIVE = 'curves';
const dirty = new Set();
function markAll() { Object.keys(M).forEach(k => dirty.add(k)); }
function runMod(k) { const mod = M[k]; if (!mod) return; try { mod.run(); dirty.delete(k); } catch (e) { fail('p-' + k + '-err', e); } }
function debounce(fn, ms = 160) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function bindInputs(rootId, fn) { const r = $(rootId); if (!r) return; const d = debounce(fn); r.addEventListener('input', e => { if (e.target.matches('input,select,textarea') && !e.target.dataset.nolive) d(); }); r.addEventListener('change', e => { if (e.target.matches('select,input[type=checkbox],input[type=date]') && !e.target.dataset.nolive) fn(); }); }

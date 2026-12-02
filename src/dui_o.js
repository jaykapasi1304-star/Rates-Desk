/* ---------- Laptop server bridge: when rdserver.py serves the page, it stands in for Claude's platform ----------
   The server injects window.RD_LOCAL = { token }. This file then provides window.claude.use() with the same
   database, identity, Claude and download calls the page uses inside Claude, all answered by the laptop. */
const RDL = (() => { const L = window.RD_LOCAL; if (!L || window.claude) return null;
  const H = { 'X-RD-Token': L.token, 'Content-Type': 'application/json' };
  const api = (p, o = {}) => fetch(p, { ...o, headers: { ...H, ...(o.headers || {}) } }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok || j.error) { const e = new Error(j.error || r.statusText); e.code = j.code || 'server_error'; throw e; } return j; });
  const snap = (id, x) => ({ id, exists: !!x.exists, data: () => (x.exists ? x.data : undefined), metadata: { fromCache: false } });
  const enc = p => encodeURIComponent(p), tail = p => p.split('/').pop();
  const poll = (load, key, cb, err) => { let last = null, stop = false; const tick = () => { if (stop) return; load().then(x => { const k = key(x); if (k !== last) { last = k; cb(x); } }, e => { if (err) err(e); }).finally(() => { if (!stop) setTimeout(tick, 15000); }); }; tick(); return () => { stop = true; }; };
  const docRef = path => ({ id: tail(path), path,
    get: () => api('/api/db/doc?p=' + enc(path)).then(x => snap(tail(path), x)),
    set: data => api('/api/db/doc?p=' + enc(path), { method: 'PUT', body: JSON.stringify(data) }),
    onSnapshot: (cb, err) => poll(() => api('/api/db/doc?p=' + enc(path)), x => (x.exists ? x.v : 'none'), x => cb(snap(tail(path), x)), err) });
  const collRef = path => ({ path, doc: id => docRef(path + '/' + id),
    get: () => api('/api/db/coll?p=' + enc(path)).then(x => ({ docs: x.docs.map(d => snap(d.id, { exists: true, data: d.data })) })),
    onSnapshot: (cb, err) => poll(() => api('/api/db/coll?p=' + enc(path)), x => x.docs.map(d => d.id + ':' + d.v).join('|'), x => cb({ docs: x.docs.map(d => snap(d.id, { exists: true, data: d.data })) }), err) });
  const sample = Object.assign(async (input, opts = {}) => { if (opts.onText) try { opts.onText({ text: 'Thinking...', delta: '' }); } catch (e) { /* ignore */ }
    const r = await api('/api/sample', { method: 'POST', body: JSON.stringify({ input, tier: opts.modelTier || 'default' }), signal: opts.signal });
    if (opts.onText) try { opts.onText({ text: r.text, delta: r.text }); } catch (e) { /* ignore */ } return { text: r.text, truncated: false }; }, { local: true, limits: async () => ({ images: false }) });
  const ns = { db: { doc: docRef, collection: collRef }, user: { id: async () => 'laptop', me: async () => ({ id: 'laptop' }) }, sample,
    downloads: { save: async ({ filename, data }) => { const b = data instanceof Blob ? data : new Blob([data]), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); } } };
  window.claude = { use: name => Promise.resolve(ns[name] || null) };
  return { api, token: L.token }; })();

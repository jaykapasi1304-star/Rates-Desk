# Refresh the site's data files from public official sources: python3 tools/update_data.py us|auctions|official|basis|cftc|eurhist|hist
# Writes data/usfred_base.json or data/auct_base.json. Keeps the old file whenever a fetch comes back incomplete.
import datetime as dt, json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
LICENSED = ("BAMLC0A0CM", "BAMLH0A0HYM2", "VIXCLS")   # ICE BofA spreads and VIX: fine privately, not for a public site

def fetch(script, mode):
    r = subprocess.run([sys.executable, os.path.join(HERE, script)] + ([mode] if mode else []), capture_output=True, text=True, timeout=1200)
    if r.returncode: sys.exit(f"{script} failed: {r.stderr[-400:]}")
    return json.loads(r.stdout)
def save(rel, o):
    tmp = os.path.join(ROOT, rel + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f: json.dump(o, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, os.path.join(ROOT, rel))

def us():
    o = fetch("usfred.py", "base")
    if o.get("err"): sys.exit("FRED fetch incomplete, keeping the old file: " + "; ".join(o["err"])[:300])
    for g in o["g"].values():
        for k in LICENSED: g["s"].pop(k, None)
    vals = [v for g in o["g"].values() for a in g["s"].values() for v in a if v is not None]
    o["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}
    o["note"] = "Public copy: ICE BofA spreads and VIX removed (third-party data)."
    save("data/usfred_base.json", o); print("us", o["asOf"], len(vals), "values")

def auctions():
    new, path = fetch("auctions.py", "base"), os.path.join(ROOT, "data/auct_base.json")
    try: old = json.load(open(path, encoding="utf-8"))
    except Exception: old = {"items": [], "src": {}, "ccy": {}}
    key = lambda it: f"{it['c']}|{it.get('isin') or it['sec']}|{it['d']}|{it['st']}"
    m = {key(it): it for it in old.get("items", [])}
    m.update({key(it): it for it in new["items"]})          # newer fetch wins; a market that failed keeps its old rows
    res = {k[:-4] for k in m if k.endswith("|res")}
    cut = (dt.date.today() - dt.timedelta(days=400)).isoformat()
    items = sorted((it for k, it in m.items() if it["d"] >= cut and not (k.endswith("|sch") and k[:-4] in res)), key=lambda it: (it["d"], it["c"], it["sec"]))
    if len(items) < len(old.get("items", [])) * 0.5: sys.exit("auction fetch looks broken, keeping the old file")
    o = {"v": 1, "kind": "auct", "at": new["at"], "items": items, "src": {**old.get("src", {}), **new.get("src", {})},
         "ccy": {**old.get("ccy", {}), **new.get("ccy", {})}, "err": new.get("err", []), "ok": new.get("ok", {})}
    vals = [v for it in items for k in ("tn", "amt", "alc", "btc", "y", "px") for v in [it.get(k)] if v is not None]
    o["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}
    save("data/auct_base.json", o); print("auctions", len(items), "items; failed sources:", o["err"] or "none")

def official():
    new, path = fetch("official.py", ""), os.path.join(ROOT, "data/official.json")
    try: old = json.load(open(path, encoding="utf-8"))
    except Exception: old = {"fix": {}, "curves": {}, "chist": {}}
    if new.get("err") and not new.get("fix"): sys.exit("official fetch failed: " + "; ".join(new["err"])[:300])
    fix = {}
    for k in set(old.get("fix", {})) | set(new["fix"]):
        o, n = old.get("fix", {}).get(k, {}), new["fix"].get(k, {})
        h = dict(map(tuple, o.get("h", []))); h.update(dict(map(tuple, n.get("h", []))))
        fix[k] = {"src": n.get("src") or o.get("src", ""), "h": sorted([d, v] for d, v in h.items())[-260:]}
    chist = old.get("chist", {})
    for k, c in new["curves"].items():
        hh = chist.setdefault(k, {"t": c["t"], "rows": {}})["rows"]; hh[c["d"]] = c["y"]
        if c.get("pd") and c.get("py"): hh.setdefault(c["pd"], c["py"])
        chist[k]["rows"] = dict(sorted(hh.items())[-260:])
    o = {"v": 1, "kind": "offi", "at": new["at"], "fix": fix, "curves": {**old.get("curves", {}), **new["curves"]}, "chist": chist, "err": new.get("err", [])}
    vals = [v for f in fix.values() for _, v in f["h"]] + [v for c in o["curves"].values() for v in (c["y"] + (c.get("py") or []))] + [v for c in chist.values() for r in c["rows"].values() for v in r]
    o["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}
    save("data/official.json", o); print("official", {k: f["h"][-1] for k, f in fix.items()}, "errors:", o["err"] or "none")

def basis():
    new = fetch("ustbasis.py", "")
    if new.get("err") or len(new.get("sec", [])) < 40: sys.exit("basis fetch incomplete: " + "; ".join(new.get("err") or ["too few securities"])[:300])
    save("data/ust_basket.json", new); print("basis", new["pxDate"], len(new["sec"]), "securities")

def cftc():
    new, path = fetch("cftc.py", ""), os.path.join(ROOT, "data/cftc.json")
    try: old = json.load(open(path, encoding="utf-8"))
    except Exception: old = {"contracts": []}
    if len(new["contracts"]) < len(old.get("contracts", [])) * 0.6: sys.exit("CFTC fetch incomplete, keeping the old file: " + "; ".join(new.get("err") or [])[:300])
    save("data/cftc.json", new); print("cftc", new["asOf"], len(new["contracts"]), "contracts")

def eurhist():  # two years of euro area AAA par yields for the event playbook
    o = fetch("eurhist.py", "")
    if o.get("err") or len(o.get("rows", [])) < 200: sys.exit("ECB history incomplete, keeping the old file: " + "; ".join(o.get("err", []))[:300])
    save("data/eur_aaa_hist.json", o); print("eurhist", len(o["rows"]), "days to", o["rows"][-1][0])

def hist():  # long daily histories for VaR, stressed VaR and the playbook: data/hist_usd|eur|gbp|fx.json, appended each run
    for k in ("usd", "eur", "gbp", "fx", "fix"):
        if k == "gbp" and os.environ.get("RD_PUBLIC"):
            continue   # Bank of England curve estimates: built on the laptop only, never on the public site
        path = os.path.join(ROOT, f"data/hist_{k}.json")
        args = [k] + (["--old", path] if os.path.exists(path) else [])
        r = subprocess.run([sys.executable, os.path.join(HERE, "varhist.py")] + args, capture_output=True, text=True, timeout=1800)
        if r.returncode:
            print(f"hist {k}: varhist failed, keeping the old file: {r.stderr[-300:]}"); continue
        o = json.loads(r.stdout)
        old_n = 0
        try: old_n = sum(len(s["rows"]) for s in json.load(open(path, encoding="utf-8"))["sets"].values())
        except Exception: pass
        n = sum(len(s["rows"]) for s in o.get("sets", {}).values())
        if o.get("err") or not o.get("sets") or n < old_n:
            print(f"hist {k}: fetch incomplete, keeping the old file: " + "; ".join(o.get("err") or [])[:300]); continue
        save(f"data/hist_{k}.json", o); print("hist", k, n, "rows to", max(s["rows"][-1][0] for s in o["sets"].values()))

{"us": us, "auctions": auctions, "official": official, "basis": basis, "cftc": cftc, "eurhist": eurhist, "hist": hist}[sys.argv[1]]()

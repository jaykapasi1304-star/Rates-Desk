# Refresh the site's data files from public official sources: python3 tools/update_data.py us|auctions
# Writes data/usfred_base.json or data/auct_base.json. Keeps the old file whenever a fetch comes back incomplete.
import datetime as dt, json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
LICENSED = ("BAMLC0A0CM", "BAMLH0A0HYM2", "VIXCLS")   # ICE BofA spreads and VIX: fine privately, not for a public site

def fetch(script, mode):
    r = subprocess.run([sys.executable, os.path.join(HERE, script), mode], capture_output=True, text=True, timeout=1200)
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

{"us": us, "auctions": auctions}[sys.argv[1]]()

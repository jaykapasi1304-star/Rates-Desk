# Rates Desk US section: FRED public download (no key). python3 usfred.py run|base > out.json
import csv, gzip, io, json, sys, time, zipfile, datetime as dt, urllib.request
G = {"d": ("DGS1MO DGS3MO DGS6MO DGS1 DGS2 DGS3 DGS5 DGS7 DGS10 DGS20 DGS30 SOFR EFFR OBFR IORB RRPONTSYAWARD DFEDTARU DFEDTARL SOFR30DAYAVG SOFR90DAYAVG RRPONTSYD DTB3 DTB6 DFII5 DFII10 DFII30 T5YIE T10YIE T5YIFR BAMLC0A0CM BAMLH0A0HYM2 VIXCLS", 760, 12),
     "w": ("ICSA WALCL WRESBAL WTREGEN", 1100, 36), "m": ("PAYEMS UNRATE CES0500000003 CPIAUCSL CPILFESL PCEPI PCEPILFE RSAFS INDPRO HOUST UMCSENT JTSJOL", 2600, 100), "q": ("A191RL1Q225SBEA", 3700, 200)}
def get(ids, start):  # FRED answers one CSV, or a zip with one CSV per series when calendars differ
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + ",".join(ids) + "&cosd=" + ",".join([start] * len(ids))
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "rates-desk/1.0"}), timeout=60) as r: b = r.read()
            if b[:2] == b"PK":
                z = zipfile.ZipFile(io.BytesIO(b)); return [z.read(n).decode() for n in z.namelist() if n.lower().endswith(".csv")]
            return [(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b).decode()]
        except Exception as e:
            err = e; time.sleep(2 + 3 * k)
    raise err
def num(x):
    try: v = float(x)
    except ValueError: return None
    return round(v, 4 if abs(v) < 100 else 1)
mode, today = sys.argv[1], dt.date.today()
out = {"v": 1, "kind": "usfred", "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "src": "FRED public download, fred.stlouisfed.org", "g": {}, "err": []}
for g, (ids, back_base, back_run) in G.items():
    ids, start, cols = ids.split(), (today - dt.timedelta(days=back_base if mode == "base" else back_run)).isoformat(), {}
    for k in range(0, len(ids), 12):
        part = ids[k:k + 12]
        try: texts = get(part, start)
        except Exception as e:
            out["err"].append(f"{','.join(part)}: {e}"); continue
        for t in texts:
            rd = list(csv.reader(io.StringIO(t)))
            for j, sid in enumerate(rd[0][1:], 1): cols[sid] = {r[0]: num(r[j]) for r in rd[1:] if len(r) > j and r[0] >= start}  # FRED sends full history when a window is empty
        time.sleep(0.4)
    rows = sorted({d for c in cols.values() for d, v in c.items() if v is not None and (g != "d" or dt.date.fromisoformat(d).weekday() < 5)})
    out["g"][g] = {"d": rows, "s": {i: [cols.get(i, {}).get(d) for d in rows] for i in ids}}
    miss = [i for i in ids if i not in cols]
    if miss: out["err"].append("missing " + " ".join(miss))
vals = [v for g in out["g"].values() for a in g["s"].values() for v in a if v is not None]
out["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}  # exact integer checksum; the page rejects a document that does not match
dd = out["g"]["d"]; out["asOf"] = max((d for k, d in enumerate(dd["d"]) if dd["s"]["DGS10"][k] is not None), default=None)
json.dump(out, sys.stdout, separators=(",", ":"))

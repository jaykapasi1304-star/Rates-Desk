# Rates Desk: official overnight fixings and the ECB AAA government curve. python3 official.py > out.json
# Sources: NY Fed Markets API (SOFR, EFFR, OBFR, TGCR, BGCR), ECB Data Portal (€STR, AAA par yields),
# Bank of England SONIA through FRED. All free, published by the central banks themselves.
import csv, datetime as dt, io, json, sys, time, urllib.request
UA = {"User-Agent": "Mozilla/5.0 (rates-desk official)"}
out = {"v": 1, "kind": "offi", "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "fix": {}, "curves": {}, "err": []}

def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r: return r.read().decode("utf-8", "ignore")
        except Exception as e:
            err = e; time.sleep(2 + 3 * k)
    raise err
def r4(x): return round(float(x), 4)
def add(name, rows, src):  # rows: [(date, value)] oldest first; keep the last ten
    rows = [(d, r4(v)) for d, v in rows if v not in (None, "", ".")][-10:]
    if rows: out["fix"][name] = {"src": src, "h": rows}

try:  # NY Fed: last ten business days of each reference rate
    for t, name in (("sofr", "SOFR"), ("effr", "EFFR"), ("obfr", "OBFR"), ("tgcr", "TGCR"), ("bgcr", "BGCR")):
        sec = "secured" if t in ("sofr", "tgcr", "bgcr") else "unsecured"
        j = json.loads(get(f"https://markets.newyorkfed.org/api/rates/{sec}/{t}/last/10.json"))
        add(name, sorted((x["effectiveDate"], x.get("percentRate")) for x in j.get("refRates", [])), "Federal Reserve Bank of New York")
        time.sleep(0.3)
except Exception as e: out["err"].append(f"NY Fed: {e}")

def ecb(key):
    rd = list(csv.DictReader(io.StringIO(get(f"https://data-api.ecb.europa.eu/service/data/{key}?format=csvdata&lastNObservations=10"))))
    return sorted((r["TIME_PERIOD"], r["OBS_VALUE"]) for r in rd)
try: add("ESTR", ecb("EST/B.EU000A2X2A25.WT"), "European Central Bank")
except Exception as e: out["err"].append(f"ECB €STR: {e}")
try:
    tens = [(1, "1Y"), (2, "2Y"), (3, "3Y"), (5, "5Y"), (7, "7Y"), (10, "10Y"), (20, "20Y"), (30, "30Y")]
    cols = {lab: dict(ecb(f"YC/B.U2.EUR.4F.G_N_A.SV_C_YM.PY_{lab}")) for _, lab in tens}
    days = sorted(set.intersection(*[set(c) for c in cols.values()]))
    if days:
        d = days[-1]; p = days[-2] if len(days) > 1 else None
        out["curves"]["EUR_AAA"] = {"src": "European Central Bank, AAA euro area government par yields", "d": d, "t": [t for t, _ in tens], "y": [r4(cols[l][d]) for _, l in tens],
                                    "pd": p, "py": [r4(cols[l][p]) for _, l in tens] if p else None}
except Exception as e: out["err"].append(f"ECB curve: {e}")
try:
    rd = list(csv.reader(io.StringIO(get("https://fred.stlouisfed.org/graph/fredgraph.csv?id=IUDSOIA&cosd=" + (dt.date.today() - dt.timedelta(days=21)).isoformat()))))
    add("SONIA", [(r[0], r[1]) for r in rd[1:] if len(r) > 1 and r[1] not in ("", ".")], "Bank of England (through FRED)")
except Exception as e: out["err"].append(f"SONIA: {e}")

vals = [v for f in out["fix"].values() for _, v in f["h"]] + [v for c in out["curves"].values() for v in (c["y"] + (c["py"] or []))]
out["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}
json.dump(out, sys.stdout, separators=(",", ":"), ensure_ascii=False)

# Rates Desk: about two years of euro area AAA government par yields (2Y, 5Y, 10Y, 30Y) from the ECB Data Portal,
# the daily history the event playbook needs for EUR. Same ECB service and query style as official.py.
#   python3 eurhist.py > out.json      python3 eurhist.py selftest
import csv, datetime as dt, io, json, sys, time, urllib.request
UA = {"User-Agent": "Mozilla/5.0 (rates-desk official)"}
TENS = ["2Y", "5Y", "10Y", "30Y"]


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as e:
            err = e
            time.sleep(2 + 3 * k)
    raise err


def parse(text):
    """ECB csvdata rows -> {date: value}; blank or '.' observations are skipped."""
    return {r["TIME_PERIOD"]: round(float(r["OBS_VALUE"]), 4) for r in csv.DictReader(io.StringIO(text)) if r.get("OBS_VALUE") not in (None, "", ".")}


def build(fetch, n=560):
    cols, err = {}, []
    for lab in TENS:
        try:
            cols[lab] = parse(fetch(f"https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.PY_{lab}?format=csvdata&lastNObservations={n}"))
            time.sleep(0.3)
        except Exception as e:
            err.append(f"{lab}: {e}"[:200])
    days = sorted(set.intersection(*[set(c) for c in cols.values()])) if len(cols) == len(TENS) else []
    out = {"v": 1, "kind": "eurhist", "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
           "src": "European Central Bank Data Portal: AAA euro area government par yields (YC dataset)", "t": TENS,
           "rows": [[d] + [cols[l][d] for l in TENS] for d in days], "err": err}
    vals = [v for r in out["rows"] for v in r[1:]]
    out["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}
    return out


def selftest():
    csvt = "KEY,FREQ,TIME_PERIOD,OBS_VALUE\nYC.B,B,2026-11-30,2.6512\nYC.B,B,2026-12-01,2.6603\nYC.B,B,2026-12-02,.\n"
    o = build(lambda url: csvt.replace("2.6", "2.7" if "PY_30Y" in url else "2.6"), n=5)
    assert o["rows"] == [["2026-11-30", 2.6512, 2.6512, 2.6512, 2.7512], ["2026-12-01", 2.6603, 2.6603, 2.6603, 2.7603]], o["rows"]
    assert o["ck"]["n"] == 8 and not o["err"], o
    print("eurhist selftest ok")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "selftest":
        selftest()
    else:
        json.dump(build(get), sys.stdout, separators=(",", ":"))

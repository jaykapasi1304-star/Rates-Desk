# Rates Desk: long daily rate and FX histories for VaR, stressed VaR and the event playbook, from official free sources.
#   python3 varhist.py usd|eur|gbp|fx [--full] [--old FILE]  > out.json      python3 varhist.py selftest
# USD  US Treasury constant-maturity par yields, 1M to 30Y (Board of Governors H.15, via FRED; public domain), from 9 Feb 2006
# EUR  euro area AAA government par yields, 3M to 30Y (ECB Data Portal, YC dataset), from 6 Sep 2004
# GBP  SONIA OIS par rates and gilt par yields, computed from the Bank of England's fitted OIS and nominal spot curves
#      (daily archives; OIS from 2009, to 5 years until 14 Dec 2021 and 25 years after; gilts from 2005)
# FX   EUR, GBP and INR per USD (H.10 noon rates, via FRED)
# FIX  official overnight fixings for valuing running periods: SOFR (New York Fed, via FRED), €STR (ECB), SONIA (Bank of England)
# Standard library only, so the laptop kit runs it without extra packages. Without --full, a run appends to --old.
import csv, datetime as dt, io, json, math, re, sys, time, urllib.request, zipfile
import xml.etree.ElementTree as ET

UA = {"User-Agent": "Mozilla/5.0 (rates-desk personal research)"}
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={id}&cosd={start}"
ECB = "https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.PY_{lab}?format=csvdata&startPeriod={start}"
BOE = "https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/{name}.zip"
USD = [("1M", "DGS1MO"), ("3M", "DGS3MO"), ("6M", "DGS6MO"), ("1Y", "DGS1"), ("2Y", "DGS2"), ("3Y", "DGS3"), ("5Y", "DGS5"),
       ("7Y", "DGS7"), ("10Y", "DGS10"), ("20Y", "DGS20"), ("30Y", "DGS30")]
EUR = ["3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "15Y", "20Y", "30Y"]
GBP_OIS = ["1M", "3M", "6M", "1Y", "2Y", "3Y", "4Y", "5Y", "7Y", "10Y", "15Y", "20Y", "25Y"]
GBP_GILT = ["1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "15Y", "20Y", "30Y", "40Y"]
FX = [("EUR", "DEXUSEU", True), ("GBP", "DEXUSUK", True), ("INR", "DEXINUS", False)]   # True: FRED quotes USD per unit, inverted
START = {"usd": "2006-02-09", "eur": "2004-09-06", "gbp": "2005-01-04", "fx": "2006-02-09", "fix": None}
ESTR = "https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?format=csvdata&startPeriod={start}"
SONIA = ("https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom={start}&Dateto=now"
         "&SeriesCodes=IUDSOIA&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N")
SONIA_TERMS = ("SONIA and/or SONIA Compounded Index data licensed under the Open Government Licence v3.0 and copyright the Governor and "
               "Company of the Bank of England. The trade marks \u201cBank of England\u201d and \u201cSONIA\u201d are registered trade marks of the Bank of England.")
SRC = {
    "usd": ("US Treasury constant-maturity par yields (Board of Governors of the Federal Reserve System, H.15), via FRED", "https://fred.stlouisfed.org/release?rid=18", "public domain"),
    "eur": ("Euro area AAA-rated government par yields (European Central Bank, YC dataset)", "https://data.ecb.europa.eu/data/datasets/YC", "ECB reuse terms, with attribution"),
    "gbp": ("Bank of England fitted UK OIS and nominal government spot curves, converted to par rates", "https://www.bankofengland.co.uk/statistics/yield-curves", "Bank of England statistics terms; Bank estimates built on Bloomberg and Tradeweb inputs, so kept off the public site"),
    "fx": ("Foreign exchange noon buying rates in New York (Board of Governors, H.10), via FRED", "https://fred.stlouisfed.org/release?rid=17", "public domain"),
    "fix": ("Overnight fixings: SOFR (Federal Reserve Bank of New York, via FRED), \u20acSTR (European Central Bank), SONIA (Bank of England)",
            "https://www.newyorkfed.org/markets/reference-rates/sofr", "SOFR and \u20acSTR with attribution; " + SONIA_TERMS),
}


def years(lab):
    n, u = int(lab[:-1]), lab[-1]
    return n / 12 if u == "M" else float(n)


def get(url, binary=False, tries=3):
    err = None
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
                b = r.read()
            return b if binary else b.decode("utf-8", "ignore")
        except Exception as e:
            err = e
            time.sleep(2 + 3 * k)
    raise RuntimeError(f"{url[:90]}: {err}")


def fred(sid, start, fetch=get):
    """FRED graph CSV (no key needed): header 'observation_date,<ID>', '.' or blank on holidays."""
    out = {}
    for row in list(csv.reader(io.StringIO(fetch(FRED.format(id=sid, start=start)))))[1:]:
        if len(row) > 1 and row[1].strip() not in ("", "."):
            out[row[0]] = float(row[1])
    return out


def ecb(lab, start, fetch=get):
    return {r["TIME_PERIOD"]: float(r["OBS_VALUE"]) for r in csv.DictReader(io.StringIO(fetch(ECB.format(lab=lab, start=start))))
            if r.get("OBS_VALUE") not in (None, "", ".")}


# ---------- minimal .xlsx reader (zip of XML), enough for the Bank of England curve workbooks ----------
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
RNS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def col_index(ref):
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def xlsx_sheet(blob, name):
    """Rows of one sheet as lists (numbers as float, shared strings as str, blanks as None)."""
    z = zipfile.ZipFile(io.BytesIO(blob))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rid = next(s.get(RNS + "id") for s in wb.iter(NS + "sheet") if s.get("name") == name)
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    target = next(r.get("Target") for r in rels if r.get("Id") == rid).lstrip("/")
    path = target if target.startswith("xl/") else "xl/" + target
    sst = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(NS + "si"):
            sst.append("".join(t.text or "" for t in si.iter(NS + "t")))
    rows = []
    for ev, el in ET.iterparse(io.BytesIO(z.read(path)), events=("end",)):
        if el.tag != NS + "row":
            continue
        row = []
        for c in el.iter(NS + "c"):
            i, v, t = col_index(c.get("r")), c.find(NS + "v"), c.get("t")
            while len(row) <= i:
                row.append(None)
            if v is None or v.text is None:
                continue
            if t == "s":
                row[i] = sst[int(v.text)]
            elif t in ("str", "inlineStr", "e"):
                row[i] = v.text
            else:
                try:
                    row[i] = float(v.text)
                except ValueError:
                    row[i] = v.text
        rows.append(row)
        el.clear()
    return rows


def boe_curve(blob, name):
    """{date: [rate at each maturity]} and the maturity grid in years, from one Bank of England curve sheet.
    Dates are Excel serial numbers in column A; the grid is the row headed 'years:'."""
    grid, out = None, {}
    for r in xlsx_sheet(blob, name):
        if not r:
            continue
        if r[0] == "years:":
            grid = [x if isinstance(x, float) else None for x in r[1:]]
            continue
        if grid and isinstance(r[0], float) and 20000 < r[0] < 80000:
            d = (dt.date(1899, 12, 30) + dt.timedelta(days=int(r[0]))).isoformat()
            vals = [(r[1 + k] if 1 + k < len(r) and isinstance(r[1 + k], float) else None) for k in range(len(grid))]
            if any(v is not None for v in vals):
                out[d] = vals
    return grid, out


def lin(x, xs, ys):
    pts = [(a, b) for a, b in zip(xs, ys) if a is not None and b is not None]
    if not pts or x > pts[-1][0] + 1e-9 or x < pts[0][0] - 1.0:   # flat below the first maturity for up to a year
        return None
    if x <= pts[0][0]:
        return pts[0][1]
    for (a0, b0), (a1, b1) in zip(pts, pts[1:]):
        if x <= a1 + 1e-12:
            return b0 + (b1 - b0) * (x - a0) / (a1 - a0)
    return pts[-1][1]


def spot_fn(short, long_):
    """Spot rate at t (years, %): the monthly short-end sheet up to 5 years, the half-yearly sheet beyond."""
    (gs, vs), (gl, vl) = short, long_
    def f(t):
        v = lin(t, gs, vs) if vs and t <= 5 + 1e-9 else None
        return v if v is not None else (lin(t, gl, vl) if vl else None)
    return f


def df(spot, t):
    """Bank of England spot rates are compounded semi-annually (checked: gilt par yields rebuilt this way match the
    Bank's published par yields to about half a basis point on average, against 5.6 bp with continuous compounding)."""
    r = spot(t)
    return None if r is None else (1 + r / 200) ** (-2 * t)


def ois_par(spot, T):
    """SONIA OIS par rate (%): one payment at maturity up to a year, annual fixed payments beyond."""
    if T <= 1 + 1e-9:
        p = df(spot, T)
        return None if p is None else 100 * (1 / p - 1) / T
    ps = [df(spot, float(i)) for i in range(1, int(round(T)) + 1)]
    return None if any(p is None for p in ps) else 100 * (1 - ps[-1]) / sum(ps)


def gilt_par(spot, T):
    """Gilt par yield (%), semi-annual coupons."""
    ps = [df(spot, i / 2) for i in range(1, int(round(2 * T)) + 1)]
    return None if any(p is None for p in ps) else 200 * (1 - ps[-1]) / sum(ps)


def sheet_names(blob):
    z = zipfile.ZipFile(io.BytesIO(blob))
    return [s.get("name") for s in ET.fromstring(z.read("xl/workbook.xml")).iter(NS + "sheet")]


def boe_days(blob_by_file, which):
    """Merge the short-end and full-curve spot sheets of every workbook into {date: spot function}. The 2009-2015 OIS
    workbook has a single spot sheet (to 5 years), so the short end is optional."""
    days = {}
    for blob in blob_by_file:
        names = sheet_names(blob)
        sn = next((n for n in names if "spot" in n and "short" in n), None)
        ln = next((n for n in names if "spot" in n and "short" not in n), None)
        gs, s = boe_curve(blob, sn) if sn else (None, {})
        gl, l = boe_curve(blob, ln) if ln else (None, {})
        for d in set(s) | set(l):
            days[d] = spot_fn((gs, s.get(d)), (gl, l.get(d)))
    return days


def boe_workbooks(full, fetch=get):
    """Bank of England workbooks: the whole daily archives with --full, otherwise the current-month file."""
    out = {"OIS": [], "GLC": []}
    if full:
        for kind, name in (("OIS", "oisddata"), ("GLC", "glcnominalddata")):
            z = zipfile.ZipFile(io.BytesIO(fetch(BOE.format(name=name), binary=True)))
            for n in sorted(z.namelist()):
                m = re.search(r"(\d{4}) to (\d{4}|present)", n)
                if m and (m.group(2) == "present" or int(m.group(2)) >= 2005):
                    out[kind].append(z.read(n))
    else:
        z = zipfile.ZipFile(io.BytesIO(fetch(BOE.format(name="latest-yield-curve-data"), binary=True)))
        for n in z.namelist():
            if n.startswith("OIS daily"):
                out["OIS"].append(z.read(n))
            elif n.startswith("GLC Nominal daily"):
                out["GLC"].append(z.read(n))
    return out


def table(cols, labs, start):
    """Columns {lab: {date: value}} -> rows [date, v...] on the union of dates, from start; None where a tenor is missing."""
    days = sorted(d for d in set().union(*[set(c) for c in cols.values()]) if d >= start)
    return [[d] + [(round(cols[l][d], 4) if d in cols[l] else None) for l in labs] for d in days]


def pack(kind, sets, err):
    name, url, terms = SRC[kind]
    o = {"v": 1, "kind": "hist", "ccy": kind.upper(), "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
         "src": name, "url": url, "terms": terms, "public": kind not in ("gbp",), "sets": sets, "err": err}
    vals = [v for s in sets.values() for r in s["rows"] for v in r[1:] if v is not None]
    o["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}
    return o


def merge(old, new):
    """Append new rows to an old file's sets; rows on dates already held are replaced by the new values."""
    if not old:
        return new
    for k, s in new["sets"].items():
        if k not in old.get("sets", {}) or old["sets"][k]["t"] != s["t"]:
            continue
        keep = {r[0]: r for r in old["sets"][k]["rows"]}
        for r in s["rows"]:
            keep[r[0]] = r
        s["rows"] = [keep[d] for d in sorted(keep)]
    return pack(new["ccy"].lower(), new["sets"], new["err"])


def build(kind, full=True, old=None, fetch=get):
    err, sets = [], {}
    last = None
    if old and not full:
        last = min(s["rows"][-1][0] for s in old["sets"].values() if s["rows"])
    start = START[kind] if (full or not last) else (dt.date.fromisoformat(last) - dt.timedelta(days=20)).isoformat()
    if kind == "usd":
        cols = {}
        for lab, sid in USD:
            try:
                cols[lab] = fred(sid, start, fetch)
            except Exception as e:
                err.append(f"{sid}: {e}"[:200])
        if len(cols) == len(USD):
            sets["govt"] = {"name": "US Treasury par yields", "t": [l for l, _ in USD], "rows": table(cols, [l for l, _ in USD], start)}
    elif kind == "eur":
        cols = {}
        for lab in EUR:
            try:
                cols[lab] = ecb(lab, start, fetch)
                time.sleep(0.3)
            except Exception as e:
                err.append(f"PY_{lab}: {e}"[:200])
        if len(cols) == len(EUR):
            sets["govt"] = {"name": "Euro area AAA government par yields", "t": EUR, "rows": table(cols, EUR, start)}
    elif kind == "gbp":
        try:
            wb = boe_workbooks(full or not last, fetch)
            for key, books, labs, fn, nm in (("ois", wb["OIS"], GBP_OIS, ois_par, "SONIA OIS par rates (Bank of England OIS curve)"),
                                             ("govt", wb["GLC"], GBP_GILT, gilt_par, "Gilt par yields (Bank of England nominal curve)")):
                days = boe_days(books, key)
                rows = []
                for d in sorted(days):
                    if d < start:
                        continue
                    vals = [fn(days[d], years(l)) for l in labs]
                    if any(v is not None for v in vals):
                        rows.append([d] + [(round(v, 4) if v is not None else None) for v in vals])
                sets[key] = {"name": nm, "t": labs, "rows": rows}
        except Exception as e:
            err.append(f"Bank of England: {e}"[:300])
    elif kind == "fx":
        cols = {}
        for c, sid, inv in FX:
            try:
                s = fred(sid, start, fetch)
                cols[c] = {d: (1 / v if inv else v) for d, v in s.items() if v > 0}
            except Exception as e:
                err.append(f"{sid}: {e}"[:200])
        if len(cols) == len(FX):
            labs = [c for c, _, _ in FX]
            sets["fx"] = {"name": "Units of currency per US dollar", "t": labs,
                          "rows": [[r[0]] + [(round(v, 6) if v is not None else None) for v in r[1:]] for r in table(cols, labs, start)]}
    elif kind == "fix":
        st = (dt.date.today() - dt.timedelta(days=760)).isoformat() if (full or not last) else start
        cols = {}
        try:
            cols["USD"] = fred("SOFR", st, fetch)
        except Exception as e:
            err.append(f"SOFR: {e}"[:200])
        try:
            cols["EUR"] = {r["TIME_PERIOD"]: float(r["OBS_VALUE"]) for r in csv.DictReader(io.StringIO(fetch(ESTR.format(start=st))))
                           if r.get("OBS_VALUE") not in (None, "", ".")}
        except Exception as e:
            err.append(f"ESTR: {e}"[:200])
        try:
            boe = dt.date.fromisoformat(st).strftime("%d/%b/%Y")
            text = ""
            for k in range(4):   # the Bank's database sometimes answers with an error page; a later try usually works
                text = fetch(SONIA.format(start=boe))
                if text.lstrip().upper().startswith("DATE"):
                    break
                time.sleep(3 + 4 * k)
            if not text.lstrip().upper().startswith("DATE"):
                raise RuntimeError("the Bank of England database returned an error page")
            rows = list(csv.reader(io.StringIO(text)))[1:]
            cols["GBP"] = {dt.datetime.strptime(r[0], "%d %b %Y").date().isoformat(): float(r[1]) for r in rows if len(r) > 1 and r[1].strip()}
        except Exception as e:
            err.append(f"SONIA: {e}"[:200])
        for c, m in cols.items():
            sets[c] = {"name": {"USD": "SOFR", "EUR": "\u20acSTR", "GBP": "SONIA"}[c], "t": ["ON"], "rows": [[d, round(v, 5)] for d, v in sorted(m.items())]}
    o = pack(kind, sets, err)
    return merge(old, o) if (old and not full and not err) else o


def selftest():
    # FRED and ECB parsing, union of dates, gaps kept as None
    fake = {"DGS1MO": "observation_date,DGS1MO\n2026-11-27,4.10\n2026-11-30,.\n2026-12-01,4.12\n"}
    def fetch(url, binary=False):
        sid = re.search(r"id=([A-Z0-9]+)", url).group(1)
        return fake.get(sid, f"observation_date,{sid}\n2026-11-27,4.50\n2026-11-30,4.55\n2026-12-01,4.60\n")
    o = build("usd", True, None, fetch)
    r = o["sets"]["govt"]["rows"]
    assert [x[0] for x in r] == ["2026-11-27", "2026-11-30", "2026-12-01"] and r[1][1] is None and r[1][2] == 4.55, r
    # par conversions: a flat 4% semi-annual spot curve has a 4% gilt par yield and a 4% semi-annual-equivalent OIS
    flat = lambda t: 4.0
    assert abs(gilt_par(flat, 10) - 4.0) < 1e-9
    ann = 100 * ((1 + 0.02) ** 2 - 1)                       # 4% semi-annual = 4.04% annual
    assert abs(ois_par(flat, 5) - ann) < 1e-9 and abs(ois_par(flat, 1) - ann) < 1e-9
    assert abs(ois_par(flat, 0.25) - 100 * ((1.02) ** 0.5 - 1) / 0.25) < 1e-9
    # spot function: short sheet up to 5Y, long sheet beyond, None past the last maturity
    f = spot_fn(([1 / 12, 1.0, 5.0], [3.0, 3.5, 4.0]), ([5.0, 10.0], [4.0, 4.5]))
    assert abs(f(3.0) - 3.75) < 1e-12 and abs(f(7.5) - 4.25) < 1e-12 and f(11) is None
    g = spot_fn(([0.75, 2.0], [3.0, 3.5]), ([0.5, 10.0], [None, 4.5]))   # short end blank before 9 months
    assert g(0.5) == 3.0 and abs(g(10.0) - 4.5) < 1e-12
    # merge keeps old rows and replaces overlapping dates
    a = pack("usd", {"govt": {"name": "x", "t": ["1Y"], "rows": [["2026-11-26", 4.0], ["2026-11-27", 4.1]]}}, [])
    b = pack("usd", {"govt": {"name": "x", "t": ["1Y"], "rows": [["2026-11-27", 4.2], ["2026-11-30", 4.3]]}}, [])
    m = merge(a, b)
    assert m["sets"]["govt"]["rows"] == [["2026-11-26", 4.0], ["2026-11-27", 4.2], ["2026-11-30", 4.3]], m
    print("varhist selftest ok")


if __name__ == "__main__":
    a = sys.argv[1:]
    if a and a[0] == "selftest":
        selftest()
    else:
        old = None
        if "--old" in a:
            try:
                old = json.load(open(a[a.index("--old") + 1], encoding="utf-8"))
            except Exception:
                old = None
        json.dump(build(a[0], "--full" in a or old is None, old), sys.stdout, separators=(",", ":"))

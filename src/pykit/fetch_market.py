r"""
Rates Desk: download tonight's market data from free official sources and save one file
for the Desk (Market data -> Feeds and files). Uses only Python's standard library.

  python fetch_market.py              # fixings, government curves, US auctions, 3 years of US history
  python fetch_market.py --days 90    # fixings for the last 90 days instead of 45
  python fetch_market.py --selftest   # check the parsers on built-in samples, no internet needed
  python fetch_market.py --no-bonds   # skip the US Treasury price download (FedInvest)

It writes output\market_YYYY-MM-DD.json. On the Desk, open Market data -> Feeds and files, choose the file
(or paste its text), tick what to apply and press "Apply the ticked items".

Sources (all public):
  FRED, Federal Reserve Bank of St. Louis: SOFR (New York Fed), euro short-term rate (ECB),
      SONIA (Bank of England, fallback), US Treasury par yields DGS1MO ... DGS30
  Bank of England statistical database: SONIA and gilt nominal par yields at 5, 10 and 20 years
  ECB Data Portal: euro area AAA government par yields (used as a proxy for the Bund curve)
  TreasuryDirect: US auction schedule and results
Each source is tried on its own; one that fails is reported in the file's notes and on screen.
INR fixings, EURIBOR and other markets' auctions arrive with the nightly digest instead.
"""
import csv
import re
from html.parser import HTMLParser
import datetime as dt
import io
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "output"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) rates-desk/1.0 (personal research)"
UST = [("1M", "DGS1MO"), ("3M", "DGS3MO"), ("6M", "DGS6MO"), ("1Y", "DGS1"), ("2Y", "DGS2"), ("3Y", "DGS3"),
       ("5Y", "DGS5"), ("7Y", "DGS7"), ("10Y", "DGS10"), ("20Y", "DGS20"), ("30Y", "DGS30")]
GILT = [("5Y", "IUDSNPY"), ("10Y", "IUDMNPY"), ("20Y", "IUDLNPY")]
ECB_AAA = ["1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "15Y", "20Y", "30Y"]


def get(url, tries=3):
    """Download text; a browser-like user agent because some statistics sites refuse scripts without one."""
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode("utf-8-sig")
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt == tries - 1:
                raise RuntimeError(f"{urllib.parse.urlparse(url).netloc}: {exc}") from exc
            time.sleep(2 + 2 * attempt)


# ---------- parsers (each takes the downloaded text, so --selftest can feed samples) ----------
def parse_fred(text):
    """FRED graph CSV: header 'observation_date,<ID>' (older files: 'DATE,<ID>'); holidays are empty or '.'."""
    rows = csv.reader(io.StringIO(text))
    header = next(rows, [])
    if len(header) < 2:
        raise RuntimeError(f"unexpected FRED reply: {header}")
    out = {}
    for row in rows:
        if len(row) < 2 or not row[1].strip() or row[1].strip() == ".":
            continue
        try:
            out[row[0][:10]] = float(row[1])
        except ValueError:
            continue
    return out


def parse_boe(text):
    """Bank of England database CSV: 'DATE,CODE1,CODE2,...' with dates like '27 Nov 2026'."""
    rows = list(csv.reader(io.StringIO(text)))
    if not rows or rows[0][0].strip().upper() != "DATE":
        raise RuntimeError("the Bank of England did not return its CSV (it may have shown a web page instead)")
    codes = [c.strip() for c in rows[0][1:]]
    out = {c: {} for c in codes}
    for row in rows[1:]:
        if not row or not row[0].strip():
            continue
        try:
            d = dt.datetime.strptime(row[0].strip(), "%d %b %Y").date().isoformat()
        except ValueError:
            continue
        for c, v in zip(codes, row[1:]):
            try:
                out[c][d] = float(v)
            except ValueError:
                pass
    return out


def parse_ecb(text):
    """ECB Data Portal 'csvdata' (SDMX-CSV): columns include TIME_PERIOD and OBS_VALUE."""
    rows = list(csv.DictReader(io.StringIO(text)))
    out = {}
    for r in rows:
        t, v = (r.get("TIME_PERIOD") or "").strip(), (r.get("OBS_VALUE") or "").strip()
        if len(t) == 10 and v:
            try:
                out[t] = float(v)
            except ValueError:
                pass
    if not out and rows:
        raise RuntimeError("the ECB reply has no TIME_PERIOD / OBS_VALUE columns")
    return out


def _f(x):
    try:
        v = float(str(x).replace(",", ""))
        return v if v == v else None
    except (TypeError, ValueError):
        return None


def _pick(o, *keys):
    for k in keys:
        if k in o and str(o[k]).strip() not in ("", "null", "None"):
            return o[k]
    return None


def _tenor_years(term):
    """'10-Year', '9-Year 10-Month', '13-Week', '52-Week', '119-Day' -> years."""
    y = 0.0
    parts = str(term).replace("-", " ").split()
    for i in range(len(parts) - 1):
        n = _f(parts[i])
        unit = parts[i + 1].lower()
        if n is None:
            continue
        if unit.startswith("year"):
            y += n
        elif unit.startswith("month"):
            y += n / 12
        elif unit.startswith("week"):
            y += n * 7 / 365
        elif unit.startswith("day"):
            y += n / 365
    return round(y, 3) if y else None


def parse_treasurydirect(text, status):
    """TreasuryDirect securities API (a JSON list). Amounts are dollars as strings; yields in percent."""
    data = json.loads(text)
    if isinstance(data, dict):
        data = data.get("securityList") or data.get("data") or []
    out = []
    for s in data:
        if not isinstance(s, dict):
            continue
        date = str(_pick(s, "auctionDate") or "")[:10]
        if len(date) != 10:
            continue
        typ, term = _pick(s, "securityType", "type") or "", _pick(s, "securityTerm", "term") or ""
        tips = str(_pick(s, "inflationIndexSecurity", "tips") or "").lower() in ("yes", "true")
        frn = str(_pick(s, "floatingRate") or "").lower() in ("yes", "true")
        name = f"{term} {'TIPS' if tips else 'FRN' if frn else typ}".strip()
        if str(_pick(s, "reopening") or "").lower() == "yes":
            name += " (reopening)"
        amt = _f(_pick(s, "offeringAmount"))
        hy = _f(_pick(s, "highYield", "highInvestmentRate", "highDiscountMargin"))
        btc = _f(_pick(s, "bidToCoverRatio"))
        cusip = _pick(s, "cusip") or ""
        res = status == "results" and (hy is not None or btc is not None)
        notes = []
        acc = {k: _f(_pick(s, k)) for k in ("totalAccepted", "indirectBidderAccepted", "directBidderAccepted", "primaryDealerAccepted")}
        if res and acc["totalAccepted"]:
            parts = [(lbl, acc[k]) for lbl, k in (("indirect", "indirectBidderAccepted"), ("direct", "directBidderAccepted"), ("dealers", "primaryDealerAccepted")) if acc[k] is not None]
            if parts:
                notes.append("Takedown: " + ", ".join(f"{lbl} {100 * v / acc['totalAccepted']:.1f}%" for lbl, v in parts))
        if cusip:
            notes.append(f"CUSIP {cusip}")
        out.append({"id": f"US-{cusip or name}-{date}", "country": "US", "ccy": "USD", "issuer": "US Treasury", "date": date,
                    "security": name, "tenorY": _tenor_years(term), "sizeBn": round(amt / 1e9, 3) if amt else None,
                    "status": "results" if res else "scheduled", "highYield": hy if res else None, "bidToCover": btc if res else None,
                    "tailBp": None, "notes": "; ".join(notes), "source": "https://www.treasurydirect.gov/auctions/upcoming/"
                    if not res else "https://www.treasurydirect.gov/auctions/auction-query/"})
    return out


class _Rows(HTMLParser):
    """Cells of every table row in a page (FedInvest prices come as an HTML table)."""
    def __init__(self):
        super().__init__()
        self.rows, self.row, self.cell, self.inc = [], None, [], False

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.inc, self.cell = True, []

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.row is not None and self.inc:
            self.row.append(" ".join("".join(self.cell).split()))
            self.inc = False
        elif tag == "tr" and self.row is not None:
            if self.row:
                self.rows.append(self.row)
            self.row = None

    def handle_data(self, data):
        if self.inc:
            self.cell.append(data)


def parse_fedinvest(html):
    """FedInvest end-of-day prices: CUSIP, security type, rate, maturity, call date, buy, sell, end of day."""
    p = _Rows()
    p.feed(html)
    out = []
    for r in p.rows:
        if len(r) < 8 or not re.fullmatch(r"[0-9A-Z]{9}", r[0]):
            continue
        try:
            m, d, y = (int(x) for x in r[3].split("/"))
            out.append({"cusip": r[0], "type": r[1], "rate": float(r[2].rstrip("%") or 0), "maturity": f"{y:04d}-{m:02d}-{d:02d}",
                        "buy": float(r[5] or 0), "sell": float(r[6] or 0), "eod": float(r[7] or 0)})
        except ValueError:
            continue
    return out


def fedinvest(day):
    data = urllib.parse.urlencode({"priceDate.month": day.month, "priceDate.day": day.day, "priceDate.year": day.year, "submit": "Show Prices"}).encode()
    req = urllib.request.Request("https://www.treasurydirect.gov/GA-FI/FedInvest/securityPriceDetail", data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=40) as r:
        return parse_fedinvest(r.read().decode("utf-8", "replace"))


def bonds_csv(rows):
    lines = ["CUSIP,SECURITY TYPE,RATE,MATURITY DATE,CALL DATE,BUY,SELL,END OF DAY"]
    lines += [f"{b['cusip']},{b['type']},{b['rate']:.3f},{b['maturity']},,{b['buy']:.6f},{b['sell']:.6f},{b['eod']:.6f}" for b in rows]
    return "\n".join(lines) + "\n"


# ---------- fetchers ----------
def fred(series, start):
    return parse_fred(get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}&cosd={start}"))


def boe(codes, start):
    q = urllib.parse.urlencode({"csv.x": "yes", "Datefrom": start.strftime("%d/%b/%Y"), "Dateto": "now", "SeriesCodes": ",".join(codes),
                                "CSVF": "TN", "UsingCodes": "Y", "VPD": "Y", "VFD": "N"})
    return parse_boe(get("https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?" + q))


def ecb_aaa(tenor, n=10):
    return parse_ecb(get(f"https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.PY_{tenor}?format=csvdata&lastNObservations={n}"))


def latest_common(series_by_tenor):
    """The latest date on which every tenor has a value, and the quotes on that date."""
    dates = None
    for vals in series_by_tenor.values():
        dates = set(vals) if dates is None else dates & set(vals)
    if not dates:
        return None, {}
    d = max(dates)
    return d, {t: series_by_tenor[t][d] for t in series_by_tenor}


def build(days=45, years=3, fetch=True, samples=None):
    today = dt.date.today()
    start_fix = today - dt.timedelta(days=days)
    start_hist = today - dt.timedelta(days=int(365.25 * years) + 10)
    out = {"kind": "rates-desk-market", "v": 1, "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
           "producer": "fetch_market.py", "fixings": [], "govt": [], "hist": {}, "auctions": [], "notes": []}
    S = samples or {}

    def step(label, fn):
        try:
            fn()
            print(f"  ok   {label}")
        except Exception as exc:  # one source failing must not stop the others
            out["notes"].append(f"{label}: not fetched ({exc})")
            print(f"  FAIL {label}: {exc}")

    def add_fix(ccy, name, vals, src):
        for d, r in sorted(vals.items()):
            if d >= start_fix.isoformat():
                out["fixings"].append({"ccy": ccy, "index": "OIS", "name": name, "date": d, "rate": r, "source": src})

    def sofr():
        add_fix("USD", "SOFR", parse_fred(S["SOFR"]) if not fetch else fred("SOFR", start_fix.isoformat()), "https://fred.stlouisfed.org/series/SOFR")

    def estr():
        add_fix("EUR", "ESTR", parse_fred(S["ESTR"]) if not fetch else fred("ECBESTRVOLWGTTRMDMNRT", start_fix.isoformat()),
                "https://fred.stlouisfed.org/series/ECBESTRVOLWGTTRMDMNRT")

    boe_data = {}

    def gilts():
        boe_data.update(parse_boe(S["BOE"]) if not fetch else boe(["IUDSOIA"] + [c for _, c in GILT], start_fix))
        d, q = latest_common({t: boe_data.get(c, {}) for t, c in GILT})
        if not d:
            raise RuntimeError("no date with all three gilt par yields")
        out["govt"].append({"ccy": "GBP", "curve": "GILT", "asOf": d, "quotes": q,
                            "source": "Bank of England nominal par yields (IUDSNPY, IUDMNPY, IUDLNPY)", "replace": True})
        add_fix("GBP", "SONIA", boe_data.get("IUDSOIA", {}), "https://www.bankofengland.co.uk/boeapps/database/")

    def sonia_fallback():
        if any(x["name"] == "SONIA" for x in out["fixings"]):
            return
        add_fix("GBP", "SONIA", parse_fred(S["SONIA"]) if not fetch else fred("IUDSOIA", start_fix.isoformat()), "https://fred.stlouisfed.org/series/IUDSOIA")

    def treasury_curve():
        ser = {}
        for t, sid in UST:
            ser[t] = parse_fred(S["UST"][sid]) if not fetch else fred(sid, start_hist.isoformat())
            if fetch:
                time.sleep(0.4)
        d, q = latest_common(ser)
        if not d:
            raise RuntimeError("no date with every Treasury tenor")
        out["govt"].append({"ccy": "USD", "curve": "UST", "asOf": d, "quotes": q,
                            "source": "US Treasury par yields (H.15 constant maturity) via FRED, DGS1MO to DGS30", "replace": True})
        dates = sorted(set().union(*[set(v) for v in ser.values()]))
        lines = ["date," + ",".join(t for t, _ in UST)]
        for dd in dates:
            if all(dd in ser[t] for t, _ in UST):
                lines.append(dd + "," + ",".join(f"{ser[t][dd]:.2f}" for t, _ in UST))
        out["hist"]["USD"] = "\n".join(lines)

    def bund_proxy():
        ser = {}
        for t in ECB_AAA:
            ser[t] = parse_ecb(S["ECB"][t]) if not fetch else ecb_aaa(t)
        d, q = latest_common(ser)
        if not d:
            raise RuntimeError("no date with every AAA tenor")
        out["govt"].append({"ccy": "EUR", "curve": "BUND", "asOf": d, "quotes": q, "replace": True, "proxy": True,
                            "source": "ECB euro area AAA government par yields (a proxy for Bunds, a few bp above them)"})

    def auctions():
        up = parse_treasurydirect(S["TD_UP"] if not fetch else get("https://www.treasurydirect.gov/TA_WS/securities/upcoming?format=json"), "scheduled")
        done = parse_treasurydirect(S["TD_DONE"] if not fetch else get("https://www.treasurydirect.gov/TA_WS/securities/auctioned?format=json&days=45"), "results")
        seen = set()
        for a in done + up:
            if a["id"] not in seen:
                out["auctions"].append(a)
                seen.add(a["id"])

    print("Downloading:")
    step("SOFR fixings (FRED)", sofr)
    step("euro short-term rate fixings (FRED)", estr)
    step("gilt par yields and SONIA (Bank of England)", gilts)
    step("SONIA fixings (FRED, only if the Bank of England failed)", sonia_fallback)
    step(f"US Treasury par curve and {years} years of history (FRED)", treasury_curve)
    step("euro AAA government par curve (ECB)", bund_proxy)
    step("US auctions (TreasuryDirect)", auctions)
    out["notes"].append("FRED and the Bank of England publish fixings a day or more after the rate date.")
    return out


FEDINVEST_SAMPLE = """<table><tr><th>CUSIP</th><th>SECURITY TYPE</th><th>RATE</th><th>MATURITY DATE</th><th>CALL DATE</th><th>BUY</th><th>SELL</th><th>END OF DAY</th></tr>
<tr><td>912797LB1</td><td>MARKET BASED BILL</td><td>0.000%</td><td>01/15/2027</td><td></td><td>99.4</td><td>99.39</td><td>99.395</td></tr>
<tr><td>91282CJL6</td><td>MARKET BASED NOTE</td><td>4.375%</td><td>11/30/2030</td><td></td><td>99.84375</td><td>99.8125</td><td>99.828125</td></tr>
<tr><td>912810TT5</td><td>MARKET BASED BOND</td><td>4.750%</td><td>11/15/2053</td><td></td><td>97.5</td><td>97.4375</td><td>97.46875</td></tr></table>"""

SAMPLES = {
    "SOFR": "observation_date,SOFR\n2026-11-25,3.93\n2026-11-26,3.92\n2026-11-27,\n2026-11-30,3.95\n",
    "ESTR": "observation_date,ECBESTRVOLWGTTRMDMNRT\n2026-11-24,2.444\n2026-11-25,2.444\n2026-11-26,2.445\n",
    "SONIA": "observation_date,IUDSOIA\n2026-11-25,3.9855\n2026-11-26,3.9857\n",
    "BOE": "DATE,IUDSOIA,IUDSNPY,IUDMNPY,IUDLNPY\n25 Nov 2026,3.9855,4.7549,5.0986,5.4568\n26 Nov 2026,3.9857,4.7953,5.1242,5.4581\n27 Nov 2026,3.9859,4.8496,5.156,5.4171\n",
    "UST": {sid: "observation_date,%s\n2026-11-25,%.2f\n2026-11-26,%.2f\n2026-11-27,.\n2026-11-30,%.2f\n" % (sid, 3.99 + 0.05 * i, 4.0 + 0.05 * i, 4.01 + 0.05 * i) for i, (_, sid) in enumerate(UST)},
    "ECB": {t: "KEY,FREQ,REF_AREA,CURRENCY,PROVIDER_FM,INSTRUMENT_FM,PROVIDER_FM_ID,DATA_TYPE_FM,TIME_PERIOD,OBS_VALUE\n"
               "YC.B.U2.EUR.4F.G_N_A.SV_C_YM.PY_%s,B,U2,EUR,4F,G_N_A,SV_C_YM,PY_%s,2026-11-27,%.4f\n"
               "YC.B.U2.EUR.4F.G_N_A.SV_C_YM.PY_%s,B,U2,EUR,4F,G_N_A,SV_C_YM,PY_%s,2026-11-30,%.4f\n" % (t, t, 2.3 + 0.1 * i, t, t, 2.31 + 0.1 * i) for i, t in enumerate(ECB_AAA)},
    "TD_UP": json.dumps([{"cusip": "91282CSA1", "securityType": "Note", "securityTerm": "3-Year", "auctionDate": "2026-12-08T00:00:00", "offeringAmount": "58000000000", "reopening": "No"},
                         {"cusip": "912797XX1", "securityType": "Bill", "securityTerm": "13-Week", "auctionDate": "2026-12-07T00:00:00", "offeringAmount": "", "reopening": "Yes"}]),
    "TD_DONE": json.dumps([{"cusip": "91282CRZ6", "securityType": "Note", "securityTerm": "7-Year", "auctionDate": "2026-11-25T00:00:00", "offeringAmount": "44000000000",
                            "highYield": "4.012", "bidToCoverRatio": "2.550000", "totalAccepted": "44000000000", "indirectBidderAccepted": "29000000000",
                            "directBidderAccepted": "9000000000", "primaryDealerAccepted": "6000000000", "reopening": "No"},
                           {"cusip": "912810UZ9", "securityType": "Bond", "securityTerm": "19-Year 10-Month", "auctionDate": "2026-11-18T00:00:00", "offeringAmount": "13000000000",
                            "highYield": "4.60", "bidToCoverRatio": "2.41", "reopening": "Yes"}]),
}


def main():
    args = sys.argv[1:]
    days = 45
    if "--days" in args:
        days = int(args[args.index("--days") + 1])
    if "--selftest" in args:
        o = build(days=days, fetch=False, samples=SAMPLES)
        assert any(x["name"] == "SOFR" and x["date"] == "2026-11-30" for x in o["fixings"]) or days < 3, "SOFR"
        g = {x["curve"]: x for x in o["govt"]}
        assert g["UST"]["asOf"] == "2026-11-30" and len(g["UST"]["quotes"]) == 11, g.get("UST")
        assert g["GILT"]["quotes"] == {"5Y": 4.8496, "10Y": 5.156, "20Y": 5.4171}, g.get("GILT")
        assert g["BUND"]["asOf"] == "2026-11-30" and len(g["BUND"]["quotes"]) == len(ECB_AAA)
        a = {x["security"]: x for x in o["auctions"]}
        assert a["7-Year Note"]["bidToCover"] == 2.55 and a["7-Year Note"]["sizeBn"] == 44 and "indirect 65.9%" in a["7-Year Note"]["notes"], a["7-Year Note"]
        assert a["3-Year Note"]["status"] == "scheduled" and a["19-Year 10-Month Bond (reopening)"]["tenorY"] == 19.833
        assert o["hist"]["USD"].splitlines()[0] == "date,1M,3M,6M,1Y,2Y,3Y,5Y,7Y,10Y,20Y,30Y"
        OUT.mkdir(exist_ok=True)
        b = parse_fedinvest(FEDINVEST_SAMPLE)
        assert [x["cusip"] for x in b] == ["912797LB1", "91282CJL6", "912810TT5"] and b[1]["maturity"] == "2030-11-30" and abs(b[2]["eod"] - 97.46875) < 1e-9, b
        path = OUT / "market_selftest.json"
        path.write_text(json.dumps(o, indent=1), encoding="utf-8")
        (OUT / "bonds_selftest.csv").write_text(bonds_csv(b), encoding="utf-8")
        print(f"Self-test passed. Sample file written to {path.relative_to(HERE)}.")
        return
    o = build(days=days)
    OUT.mkdir(exist_ok=True)
    path = OUT / f"market_{dt.date.today().isoformat()}.json"
    path.write_text(json.dumps(o, indent=1), encoding="utf-8")
    print(f"\nSaved {path.relative_to(HERE)}: {len(o['fixings'])} fixings, {len(o['govt'])} government curves, {len(o['auctions'])} auctions.")
    if o["notes"][:-1]:
        print("Some sources failed; the file says which. Run again later, or apply what did arrive.")
    print("On the Desk: Market data -> Feeds and files, 'Choose a file', then tick and apply.")
    if "--no-bonds" not in args:
        print("\nUS Treasury prices for the bond rich/cheap screen (TreasuryDirect FedInvest):")
        day, rows = dt.date.today(), []
        for back in range(6):
            dd = day - dt.timedelta(days=back)
            if dd.weekday() >= 5:
                continue
            try:
                rows = fedinvest(dd)
            except Exception as exc:  # report and stop trying
                print(f"  failed: {exc}")
                break
            if rows:
                p2 = OUT / f"bonds_{dd.isoformat()}.csv"
                p2.write_text(bonds_csv(rows), encoding="utf-8")
                print(f"  ok   {len(rows)} securities priced {dd.isoformat()}, saved {p2.relative_to(HERE)}")
                print("  On the Desk: Strategy -> Relative value -> Bonds rich and cheap: paste the file's text and press Fit.")
                break
        else:
            print("  no prices found for the last business days (they appear after 1 pm New York time)")


if __name__ == "__main__":
    main()

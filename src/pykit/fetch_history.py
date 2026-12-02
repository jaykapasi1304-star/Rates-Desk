r"""
Rates Desk: download free daily rate history and save it in the format the
Relative value and Vol RV tabs accept (paste the file's text into the history box).
Files are saved in the output folder.

  python fetch_history.py            # US Treasury par yields, last 3 years
  python fetch_history.py 5          # last 5 years
  python fetch_history.py 3 --sofr   # also save the SOFR fixing history

Source: FRED (Federal Reserve Bank of St. Louis), series DGS1MO ... DGS30 (US Treasury
constant-maturity yields, from the US Treasury) and SOFR (published by the New York Fed).
Public data, free to download. Uses only Python's standard library.
"""
import csv
import datetime as dt
import io
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "output"
UST = [("1M", "DGS1MO"), ("3M", "DGS3MO"), ("6M", "DGS6MO"), ("1Y", "DGS1"), ("2Y", "DGS2"), ("3Y", "DGS3"),
       ("5Y", "DGS5"), ("7Y", "DGS7"), ("10Y", "DGS10"), ("20Y", "DGS20"), ("30Y", "DGS30")]


def fred(series, start):
    """One FRED series as {date: value}. FRED's CSV has a header 'observation_date,<ID>' and empty cells for holidays."""
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}&cosd={start}"
    req = urllib.request.Request(url, headers={"User-Agent": "rates-desk/1.0 (personal research)"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                text = r.read().decode("utf-8")
            break
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt == 2:
                raise RuntimeError(f"could not download {series} from FRED: {exc}") from exc
            time.sleep(2)
    out = {}
    rows = csv.reader(io.StringIO(text))
    header = next(rows)
    if len(header) < 2:
        raise RuntimeError(f"unexpected FRED reply for {series}: {header}")
    for row in rows:
        if len(row) < 2 or not row[1].strip() or row[1].strip() == ".":
            continue
        try:
            out[row[0]] = float(row[1])
        except ValueError:
            continue
    return out


def main():
    years = 3
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if args:
        years = int(args[0])
    start = (dt.date.today() - dt.timedelta(days=int(365.25 * years) + 10)).isoformat()
    print(f"Downloading US Treasury yields from FRED since {start} ...")
    data = {}
    for label, sid in UST:
        data[label] = fred(sid, start)
        print(f"  {label:>3s} ({sid}): {len(data[label])} days")
    dates = sorted(set().union(*[set(v) for v in data.values()]))
    complete = [d for d in dates if all(d in data[l] for l, _ in UST)]
    OUT.mkdir(exist_ok=True)
    path = OUT / "us_treasury_history.csv"
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["date"] + [l for l, _ in UST])
        for d in complete:
            w.writerow([d] + [f"{data[l][d]:.2f}" for l, _ in UST])
    print(f"Saved {len(complete)} complete days to {path.relative_to(HERE)} ({complete[0]} to {complete[-1]}).")
    if "--sofr" in sys.argv:
        s = fred("SOFR", start)
        p2 = OUT / "sofr_fixings.csv"
        with p2.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["date", "SOFR"])
            for d in sorted(s):
                w.writerow([d, f"{s[d]:.2f}"])
        print(f"Saved {len(s)} SOFR fixings to {p2.relative_to(HERE)}. Paste them as 'date rate' lines in Market data -> Curves -> Past fixings to value running SOFR trades exactly.")
    print("\nNext: open the file in Notepad, copy everything, and paste it into Strategy -> Relative value -> History on the Desk (currency USD).")


if __name__ == "__main__":
    main()

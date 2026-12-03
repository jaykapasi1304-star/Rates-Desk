r"""
Rates Desk: independent check of the full-revaluation VaR.

  python var_check.py rates-desk-varcheck-YYYY-MM-DD.json [data folder]   # the file from VaR and ES: "Check file for Python"
  python var_check.py folder                                               # development: summary.json, base.json, scen_*.json

Three checks, each done without the desk's own code:
 1. Scenarios. Rebuild every sampled day's curve shifts from the official history files (data/hist_*.json): one business-day
    calendar across markets, last value carried over closed days, the change at each quote's maturity (linear between tenors,
    flat beyond the ends; beyond a swap history's last tenor, its last change plus the government curve's change in slope).
 2. Repricing. Rebuild the shifted curves in QuantLib from the same quotes and reprice each trade; compare QuantLib's P&L
    (scenario minus base) with the desk's, trade by trade. Options are repriced at the desk's own model inputs for that day
    (SABR vol at the shifted forward, calibrated Hull-White sigma), so this checks curves, schedules and formulas.
 3. Statistics. VaR and ES of the desk's P&L vector recomputed with numpy (VaR: k-th worst loss, k = ceil(n(1-a));
    ES: exact average of the worst n(1-a) outcomes).
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import QuantLib as ql

import validate as V

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data"


def tenor_years(lab):
    s = str(lab).strip().upper()
    if s in ("ON", "O/N", "1D"):
        return 1 / 365
    n, u = float(s[:-1]), s[-1]
    return n / {"D": 365, "W": 52, "M": 12, "Y": 1}[u]


# ---------- 1. scenarios from the history files ----------
def load_hist(ccys):
    H = {}
    for c in ccys:
        p = DATA / f"hist_{c.lower()}.json"
        if p.exists():
            H[c] = json.loads(p.read_text(encoding="utf-8"))["sets"]
    return H


def aligned(H):
    """Union calendar to the earliest 'latest date' across currencies, values carried forward per tenor."""
    ends = []
    for c, sets in H.items():
        ends.append(max(s["rows"][-1][0] for s in sets.values()))
    end = min(ends)
    dates = sorted({r[0] for sets in H.values() for s in sets.values() for r in s["rows"] if r[0] <= end})
    pos = {d: i for i, d in enumerate(dates)}
    L = {}
    for c, sets in H.items():
        for k, s in sets.items():
            m = np.full((len(dates), len(s["t"])), np.nan)
            for r in s["rows"]:
                if r[0] in pos:
                    m[pos[r[0]]] = [np.nan if v is None else v for v in r[1:]]
            # carry forward each tenor over missing days
            for j in range(m.shape[1]):
                last = np.nan
                for i in range(len(dates)):
                    if np.isnan(m[i, j]):
                        m[i, j] = last
                    else:
                        last = m[i, j]
            L[(c, k)] = (np.array([tenor_years(t) for t in s["t"]]), m)
    return dates, L


def change_at(ty, d, y):
    ok = ~np.isnan(d)
    if not ok.any():
        return np.nan
    t, v = ty[ok], d[ok]
    if y <= t[0]:
        return v[0]
    if y >= t[-1]:
        return v[-1]
    return float(np.interp(y, t, v))


def shifts_for(dates, L, mapping, quote_y, day):
    i = dates.index(day)
    out = {}
    for c, curves in mapping.items():
        out[c] = {}
        for cv in curves:
            P = L.get((c, cv["prim"])) if cv["prim"] else None
            Q = L.get((c, cv["sec"])) if cv["sec"] else None
            dP = (P[1][i] - P[1][i - 1]) if P else None
            dQ = (Q[1][i] - Q[1][i - 1]) if Q else None
            mP = P[0][~np.isnan(dP)].max() if P is not None and (~np.isnan(dP)).any() else -np.inf
            arr = []
            for y in quote_y[c][cv["id"]]:
                if P is not None and np.isfinite(mP) and (y <= mP + 1e-9 or Q is None):
                    x = change_at(P[0], dP, y)
                elif P is not None and np.isfinite(mP) and Q is not None:
                    a, b = change_at(Q[0], dQ, y), change_at(Q[0], dQ, mP)
                    x = change_at(P[0], dP, mP) + (a - b if np.isfinite(a) and np.isfinite(b) else 0.0)
                elif Q is not None:
                    x = change_at(Q[0], dQ, y)
                else:
                    x = np.nan
                arr.append(0.0 if not np.isfinite(x) else 100 * x)
            out[c][cv["id"]] = arr
    return out


# ---------- 2. QuantLib repricing ----------
def ql_values(export):
    val = V.d(export["val"])
    ql.Settings.instance().evaluationDate = val
    mkts, out = {}, {}
    for ccy, mk in export["markets"].items():
        mkts[ccy] = V.Market(mk, val, export.get("holidays", {}))
    for t in export["book"]:
        b = export["browser"]["pv"].get(t["id"], {})
        try:
            res = V.price_trade(mkts[t["ccy"]], export, t, b)
            out[t["id"]] = (res[0], b.get(res[2] if len(res) > 2 else "pv"), res[1])
        except Exception as exc:
            out[t["id"]] = (None, b.get("pv"), f"error: {exc}")
    return out


def shift_quote(q, bp):
    """The desk's quote shift: rates and par yields move by bp/100 (they are in %), futures prices by -bp/100, basis spreads by bp."""
    if not bp or q.get("off"):
        return q
    q = dict(q)
    if q.get("type") == "fut":
        q["price"] = q["price"] - bp / 100
    elif q.get("type") == "basis":
        q["rate"] = q["rate"] + bp
    else:
        q["rate"] = q["rate"] + bp / 100
    return q


VOL_TYPES = {"swaption", "bermudan", "cms", "callable", "cmsso", "cap"}


def scenario_exports(F):
    """Rebuild each sampled day's market from the base export: shifted quotes, and for the vol variant the cube and any trade-level
    vol scaled by the day's vol move. The desk's model inputs for that day (SABR vol at the shifted forward, calibrated sigma) come
    from the file, as in validate.py."""
    base = F["base"]
    for x in F["samples"]:
        for kind in ("held", "vol"):
            mk = json.loads(json.dumps(base["markets"]))
            for c, curves in x["S"].items():
                for cv in mk[c]["curves"]:
                    a = curves.get(cv["id"])
                    if a:
                        cv["quotes"] = [shift_quote(q, a[i]) for i, q in enumerate(cv["quotes"])]
                if kind == "vol" and x["vol"].get(c):
                    mk[c]["vol"]["atm"] = [[v * (1 + x["vol"][c]) for v in row] for row in mk[c]["vol"]["atm"]]
            book = base["book"]
            if kind == "vol":
                book = [dict(t, volBp=float(t["volBp"]) * (1 + x["vol"].get(t["ccy"], 0))) if t["type"] in VOL_TYPES and t.get("volBp") else t for t in book]
            yield x, kind, dict(base, markets=mk, book=book, browser={"pv": x["pvH" if kind == "held" else "pvV"], "curves": {}})


def tail(x, a):
    s = np.sort(np.asarray(x, float))
    n = len(s)
    k = max(1, math.ceil(n * (1 - a) - 1e-9))
    m = n * (1 - a)
    f = math.floor(m + 1e-9)
    es = -(s[:f].sum() + (m - f) * (s[f] if f < n else 0)) / m
    return -s[k - 1], es


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "var"
    global DATA
    if len(sys.argv) > 2:
        DATA = Path(sys.argv[2])
    if src.is_file():
        return main_file(json.loads(src.read_text(encoding="utf-8")))
    folder = src
    S = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
    base = json.loads((folder / "base.json").read_text(encoding="utf-8"))
    try:
        ql.IborCoupon.createAtParCoupons()
    except AttributeError:
        pass
    print(f"Rates Desk VaR check with QuantLib {ql.__version__}: {len(S['samples'])} sampled days of {len(S['tot'])}\n")

    # 1. scenarios
    ccys = list(S["map"].keys())
    H = load_hist([c for c in ccys if c != "INR"])
    dates, L = aligned(H)
    worst_bp = 0.0
    for x in S["samples"]:
        mine = shifts_for(dates, L, {c: v for c, v in S["map"].items() if c in H}, S["quoteY"], x["d"])
        for c, curves in mine.items():
            for cid, arr in curves.items():
                js = x["S"][c][cid]
                worst_bp = max(worst_bp, max(abs(a - b) for a, b in zip(arr, js)))
    print(f"1. Scenarios: largest difference between the desk's quote shifts and this rebuild: {worst_bp:.2e} bp")

    # 2. repricing
    b0 = ql_values(base)
    gaps, cover = {}, {}
    for x in S["samples"]:
        for kind in ("held", "vol"):
            p = folder / f"scen_{x['k']}_{kind}.json"
            if not p.exists():
                continue
            e = json.loads(p.read_text(encoding="utf-8"))
            q = ql_values(e)
            for tid, (qv, bv, note) in q.items():
                if kind == "vol" and tid not in x["v"]:
                    continue
                q0 = b0[tid][0]
                desk = (x["v"] if kind == "vol" else x["h"]).get(tid)
                desk0 = base["browser"]["pv"][tid]["pv"]
                if qv is None or q0 is None or desk is None:
                    cover[tid] = note
                    continue
                dq, dd = qv - q0, desk - desk0
                g = gaps.setdefault(tid, [0.0, 0.0, 0])
                g[0] = max(g[0], abs(dq - dd))
                g[1] = max(g[1], abs(dd))
                g[2] += 1
    print("2. Repricing: QuantLib P&L against the desk's, scenario minus base, worst over the sampled days")
    print(f"   {'trade':6s} {'days':>5s} {'largest |P&L|':>16s} {'largest gap':>14s}")
    for t in base["book"]:
        tid = t["id"]
        if tid in gaps:
            g = gaps[tid]
            print(f"   {tid:6s} {g[2]:5d} {g[1]:16,.0f} {g[0]:14,.2f}")
        else:
            print(f"   {tid:6s}  not covered: {cover.get(tid, '')}")

    # 3. statistics
    v99, _ = tail(S["tot"], 0.99)
    _, es975 = tail(S["tot"], 0.975)
    print(f"3. Statistics: VaR 99% {v99:,.2f} (desk {S['var99']['var']:,.2f}); ES 97.5% {es975:,.2f} (desk {S['es975']['es']:,.2f})")


def main_file(F):
    if F.get("format") != "rates-desk-varcheck":
        sys.exit("Not a VaR check file: save one from Risk -> VaR and ES -> Check file for Python.")
    try:
        ql.IborCoupon.createAtParCoupons()
    except AttributeError:
        pass
    base = F["base"]
    print(f"Rates Desk VaR check with QuantLib {ql.__version__}: {len(F['samples'])} sampled days of {len(F['tot'])}, valuation {F['val']}\n")
    ccys = list(F["map"].keys())
    H = load_hist([c for c in ccys])
    if H:
        dates, L = aligned(H)
        worst_bp, n = 0.0, 0
        for x in F["samples"]:
            if x["d"] not in dates:
                continue
            mine = shifts_for(dates, L, {c: v for c, v in F["map"].items() if c in H}, F["quoteY"], x["d"])
            for c, curves in mine.items():
                for cid, arr in curves.items():
                    worst_bp = max(worst_bp, max(abs(a - b) for a, b in zip(arr, x["S"][c][cid])))
            n += 1
        print(f"1. Scenarios: {n} days rebuilt from {DATA}; largest difference from the desk's quote shifts: {worst_bp:.2e} bp")
    else:
        print(f"1. Scenarios: skipped (no history files in {DATA}; pass the site's data folder as the second argument)")
    b0 = ql_values(base)
    gaps, cover = {}, {}
    for x, kind, e in scenario_exports(F):
        q = ql_values(e)
        for tid, (qv, bv, note) in q.items():
            desk = (x["dV"] if kind == "vol" else x["dH"]).get(tid)
            if kind == "vol" and tid not in x["dV"]:
                continue
            if qv is None or b0[tid][0] is None or desk is None:
                cover[tid] = note
                continue
            g = gaps.setdefault(tid, [0.0, 0.0, 0])
            g[0] = max(g[0], abs((qv - b0[tid][0]) - desk))
            g[1] = max(g[1], abs(desk))
            g[2] += 1
    print("2. Repricing: QuantLib change in value against the desk's, scenario minus base, worst over the sampled days (trade currency)")
    print(f"   {'trade':6s} {'days':>5s} {'largest |change|':>17s} {'largest gap':>14s}")
    for t in base["book"]:
        tid = t["id"]
        if tid in gaps:
            g = gaps[tid]
            print(f"   {tid:6s} {g[2]:5d} {g[1]:17,.0f} {g[0]:14,.2f}")
        else:
            print(f"   {tid:6s}  not covered: {cover.get(tid, 'no change in the sampled days')}")
    v99, _ = tail(F["tot"], 0.99)
    _, es975 = tail(F["tot"], 0.975)
    print(f"3. Statistics: VaR 99% {v99:,.2f} (desk {F['var99']:,.2f}); ES 97.5% {es975:,.2f} (desk {F['es975']:,.2f})")


if __name__ == "__main__":
    main()

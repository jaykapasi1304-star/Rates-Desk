r"""
Rates Desk: independent check of the trading models (Hull-White sigma(t), G2++, BGM) with QuantLib and numpy.

What it does
  1. Reads an export with a "models" section (Market data -> Models: let the calibration finish, press
     "Price the book's options", then Market data -> Checks and export -> Create export).
  2. G2++: reprices every calibration swaption in QuantLib (G2 model, finite-difference engine) at the page's
     parameters and compares the implied normal vols.
  3. Book Bermudans: QuantLib Gsr (Hull-White with piecewise sigma) and G2 finite differences at the page's
     parameters, against the page's PDE prices.
  4. BGM: simulates three ATM swaptions with numpy (full-rank factors, predictor-corrector, as many paths as
     you allow) and compares with the frozen-weights formula the page calibrates with.

Run (Anaconda Prompt, in the python folder):
  python models_check.py my_export.json            # export saved in this folder or in samples
  python models_check.py my_export.json --paths 4000000
"""
import csv
import json
import math
import sys
import time
from pathlib import Path

import numpy as np

try:
    import QuantLib as ql
except ImportError:
    sys.exit("QuantLib is not installed in this Python. In Anaconda Prompt run:  pip install QuantLib")
import validate as V

HERE = Path(__file__).resolve().parent
OUT = HERE / "output"


def lmm_formula(T, df, p, d, i, j, q, phi=None):
    """Frozen-weights (Rebonato) ATM normal vol, as on the page (book Prop. 10.2)."""
    n = len(T) - 1
    phi = phi or [1.0] * n
    dl = np.diff(T)
    F = (np.array(df[:-1]) / np.array(df[1:]) - 1) / dl
    A = sum((T[m] - T[m - q]) * df[m] for m in range(i + q, j + 1, q))
    w = [dl[k] * df[k + 1] / A for k in range(i, j)]
    S = sum(w[k - i] * F[k] for k in range(i, j))
    g = lambda tau: (p["A"] + p["B"] * tau) * math.exp(-p["C"] * tau) + p["D"]
    rho = lambda k, l: p["rinf"] + (1 - p["rinf"]) * math.exp(-p["beta"] * abs(T[k] - T[l]))
    # integral of g(Tk - t) g(Tl - t) over [0, T_i], Gauss-Legendre (the page uses the closed form)
    x, wt = np.polynomial.legendre.leggauss(48)
    tt = 0.5 * T[i] * (x + 1)
    var, sh = 0.0, 0.0
    for k in range(i, j):
        sh += w[k - i] * (F[k] + d)
        for l in range(i, j):
            I = 0.5 * T[i] * np.sum(wt * np.array([g(T[k] - u) * g(T[l] - u) for u in tt]))
            var += w[k - i] * (F[k] + d) * phi[k] * w[l - i] * (F[l] + d) * phi[l] * rho(k, l) * I
    sB = math.sqrt(var / T[i]) / sh
    px = sh * (2 * 0.5 * math.erfc(-sB * math.sqrt(T[i]) / 2 / math.sqrt(2)) - 1)
    return px / math.sqrt(T[i] / (2 * math.pi)), S, A, F


def lmm_simulate(T, df, p, d, i, j, q, paths, seed=1, batch=200000):
    """Payer ATM swaption by simulation under the spot measure, all factors, predictor-corrector."""
    vN, S, A, F0 = lmm_formula(T, df, p, d, i, j, q)
    n, dl = j, np.diff(T[: j + 1])
    Tn = np.array(T[: j + 1])
    R = np.array([[p["rinf"] + (1 - p["rinf"]) * math.exp(-p["beta"] * abs(Tn[k] - Tn[l])) for l in range(n)] for k in range(n)])
    ev, evec = np.linalg.eigh(R)
    B = evec * np.sqrt(np.maximum(ev, 0))
    B = B / np.linalg.norm(B, axis=1, keepdims=True)
    Mlow = np.triu(B @ B.T)  # Mlow[j, k] = rho[k, j] for j <= k: the spot-measure drift sums forwards j up to k
    g = lambda tau: np.where(tau >= 0, (p["A"] + p["B"] * tau) * np.exp(-p["C"] * tau) + p["D"], 0.0)
    xg, wg = np.polynomial.legendre.leggauss(16)
    rng = np.random.default_rng(seed)
    tot, tot2, cnt = 0.0, 0.0, 0
    fixed = [(m, Tn[m] - Tn[m - q]) for m in range(i + q, j + 1, q)]
    while cnt < paths:
        m = min(batch, paths - cnt) // 2 * 2
        X = np.tile(np.array(F0[:n]) + d, (m, 1))
        N = np.ones(m)
        for s in range(i):
            N *= 1 + dl[s] * (X[:, s] - d)
            t0, t1 = Tn[s], Tn[s + 1]
            u = 0.5 * (t1 - t0) * (xg + 1) + t0
            sb = np.array([math.sqrt(max(0.5 * (t1 - t0) * np.sum(wg * g(Tn[k] - u) ** 2), 0) / (t1 - t0)) if k > s else 0.0 for k in range(n)])
            Z = rng.standard_normal((m // 2, n))
            Z = np.vstack([Z, -Z])
            E = Z @ B.T
            dt = t1 - t0

            def drift(Xa):
                Fa = Xa - d
                wv = dl[None, :n] * Xa * sb[None, :] / (1 + dl[None, :n] * Fa)
                wv[:, : s + 1] = 0
                return sb[None, :] * (wv @ Mlow)

            mu0 = drift(X)
            Xp = X * np.exp((mu0 - 0.5 * sb ** 2) * dt + sb * math.sqrt(dt) * E)
            mu1 = drift(Xp)
            X = X * np.exp((0.5 * (mu0 + mu1) - 0.5 * sb ** 2) * dt + sb * math.sqrt(dt) * E)
        Fi = X - d
        P = np.cumprod(1 / (1 + dl[None, i:n] * Fi[:, i:n]), axis=1)  # P(T_i, T_{k+1}) for k = i..n-1
        ann = sum(tau * P[:, mm - i - 1] for mm, tau in fixed)
        val = (1 - P[:, -1]) - S * ann
        pay = np.maximum(val, 0) / N
        pair = 0.5 * (pay[: m // 2] + pay[m // 2:])
        tot += pair.sum()
        tot2 += (pair ** 2).sum()
        cnt += m
    k = cnt // 2
    mean = tot / k
    se = math.sqrt(max(tot2 / k - mean ** 2, 0) / k)
    norm = A * math.sqrt(T[i] / (2 * math.pi))
    return vN, mean / norm, se / norm


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    paths = int(sys.argv[sys.argv.index("--paths") + 1]) if "--paths" in sys.argv else 500000
    path = V.find_input(args[0]) if args else V.SAMPLES / "sample_export.json"
    export = json.loads(path.read_text(encoding="utf-8"))
    models = export.get("models")
    if not models:
        sys.exit("This export has no model calibrations. Open Market data -> Models, wait for the calibration, then create the export again.")
    val = V.d(export["val"])
    ql.Settings.instance().evaluationDate = val
    rows = []
    print(f"Rates Desk model check with QuantLib {ql.__version__}, valuation {val.ISO()}, file {path.name}\n")
    for ccy, mo in models.items():
        mkobj = V.Market(export["markets"][ccy], val, export.get("holidays", {}))
        disc = mkobj.disc
        cal = mkobj.cal
        g = mo["g2"]
        print(f"{ccy}: G2++ a={g['a']:.4f} b={g['b']:.4f} sigma={g['sig']*1e4:.1f}bp eta={g['eta']*1e4:.1f}bp rho={g['rho']:.3f}")
        model = ql.G2(disc, g["a"], g["sig"], g["b"], g["eta"], g["rho"])
        worst = 0.0
        spot_lag = export["markets"][ccy]["ois"]["spotLag"]
        for c in mo["cells"]:
            try:
                exp = cal.adjust(val + V.period(c["ex"]), ql.ModifiedFollowing)
                s0 = cal.advance(exp, spot_lag, ql.Days)
                t = {"type": "swaption", "index": "OIS", "ccy": ccy}
                sw0 = V.make_swap(mkobj, export, t, s0, s0 + V.period(c["tn"]), "OIS", 0.0, True, 1.0)
                sw0.setPricingEngine(ql.DiscountingSwapEngine(disc))
                K = sw0.fairRate()
                sw = V.make_swap(mkobj, export, t, s0, s0 + V.period(c["tn"]), "OIS", K, True, 1.0)
                sw.setPricingEngine(ql.DiscountingSwapEngine(disc))
                ann = abs(sw.fixedLegBPS()) / 1e-4
                opt = ql.Swaption(sw, ql.EuropeanExercise(exp))
                opt.setPricingEngine(ql.FdG2SwaptionEngine(model, 100, 100, 100))  # QuantLib's analytic G2 engine mishandles OIS swaps; its FD and tree engines agree with each other
                T = ql.Actual365Fixed().yearFraction(val, exp)
                vq = opt.NPV() / (ann * math.sqrt(T / (2 * math.pi)))
                diff = (vq - c["g2"]) * 1e4
                worst = max(worst, abs(diff))
                rows.append([ccy, "G2++ swaption", f"{c['ex']}x{c['tn']}", c["g2"] * 1e4, vq * 1e4, diff, "normal vol, bp"])
            except Exception as exc:  # keep going; report the cell
                rows.append([ccy, "G2++ swaption", f"{c['ex']}x{c['tn']}", c["g2"] * 1e4, "", "", f"not compared: {exc}"])
        print(f"  {len(mo['cells'])} matrix swaptions: largest G2++ vol difference {worst:.3f} bp (page vs QuantLib FdG2SwaptionEngine)")
        for tr in export["book"]:
            res = (mo.get("book") or {}).get(tr["id"])
            if tr.get("ccy") != ccy or tr.get("type") != "bermudan" or not res:
                continue
            byid = {r["id"]: r for r in res}
            td, spot, start, idx, sl = V.resolve(mkobj, tr)
            sw = V.make_swap(mkobj, export, tr, spot, spot + V.period(tr["tenor"]), idx, tr["K"] / 100, tr["payer"], float(tr["notional"]))
            first = cal.adjust(spot + V.period(tr["firstEx"]), ql.ModifiedFollowing)
            exd = []
            for cf in (sw.fixedLeg() if hasattr(sw, "fixedLeg") else sw.leg(0)):
                cc = ql.as_fixed_rate_coupon(cf)
                if cc.accrualStartDate() >= first - 3:
                    e = cal.advance(cc.accrualStartDate(), -sl, ql.Days)
                    if e > val:
                        exd.append(e)
            opt = ql.Swaption(sw, ql.BermudanExercise(exd))
            sgn = 1 if tr.get("long", True) is not False else -1
            h = byid.get("hwt")
            if h and h.get("sig"):
                steps = [val + int(round(k * 365)) for k in h["knots"]]
                qh = lambda x: ql.QuoteHandle(ql.SimpleQuote(float(x)))
                gsr = ql.Gsr(disc, steps, [qh(x) for x in h["sig"]], [qh(h["a"])], 60.0)
                opt.setPricingEngine(ql.Gaussian1dSwaptionEngine(gsr, 128, 8.0, True, False, disc))
                q = sgn * opt.NPV()
                rows.append([ccy, "Bermudan HW sigma(t)", tr["id"], h["v"], q, q - h["v"], "QuantLib Gsr + Gaussian1dSwaptionEngine"])
                print(f"  {tr['id']} Hull-White sigma(t): page {h['v']:,.0f}  QuantLib {q:,.0f}  difference {q - h['v']:,.0f}")
            gg = byid.get("g2")
            if gg:
                t0 = time.time()
                opt.setPricingEngine(ql.FdG2SwaptionEngine(model, 200, 150, 150))
                q = sgn * opt.NPV()
                rows.append([ccy, "Bermudan G2++", tr["id"], gg["v"], q, q - gg["v"], "QuantLib FdG2SwaptionEngine"])
                print(f"  {tr['id']} G2++: page {gg['v']:,.0f}  QuantLib FD {q:,.0f}  difference {q - gg['v']:,.0f} ({time.time() - t0:.0f} s)")
        lm = mo["lmm"]
        Tg = lm["T"]
        df = [disc.discount(val + int(round(t * 365))) if t > 0 else 1.0 for t in Tg]
        dl = Tg[1] - Tg[0]
        for ex, tn in [(1, 5), (5, 5), (10, 10)]:
            i, j = int(round(ex / dl)), int(round(ex / dl)) + int(round(tn / dl))
            if j >= len(Tg):
                continue
            t0 = time.time()
            vN, vmc, se = lmm_simulate(Tg, df, lm["p"], lm["d"], i, j, lm["q"], paths)
            rows.append([ccy, "BGM swaption", f"{ex}Yx{tn}Y", vN * 1e4, vmc * 1e4, (vN - vmc) * 1e4, f"95% +/-{1.96 * se * 1e4:.3f} bp, {paths:,} paths"])
            print(f"  BGM {ex}Yx{tn}Y: formula {vN*1e4:.2f} bp, simulation {vmc*1e4:.2f} +/- {1.96*se*1e4:.2f} bp ({time.time() - t0:.0f} s)")
        print()
    OUT.mkdir(exist_ok=True)
    out = OUT / "models_report.csv"
    with out.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["ccy", "check", "item", "page", "independent", "difference", "note"])
        w.writerows(rows)
    print(f"Report written to {out.relative_to(HERE)}.")


if __name__ == "__main__":
    main()

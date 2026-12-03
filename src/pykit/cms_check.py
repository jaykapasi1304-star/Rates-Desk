r"""
Rates Desk: check of the CMS cap with the desk's own SABR smile.

  python cms_check.py [cms_smile.json]

For each caplet the desk exports its replication inputs (forward swap rate S0, annuity A0, the linear terminal swap rate
coefficients and the SABR parameters at that expiry and tenor). This script prices the caplet again by static replication,
    caplet = (m K + b) * Payer(K) + 2 m * integral from K to the upper bound of Payer(k) dk,
with QuantLib's shifted SABR normal volatility for the smile and adaptive quadrature (scipy) for the integral, and compares
with the desk's 64-point Gauss-Legendre figure. A flat-vol comparison against QuantLib's own LinearTsrPricer is in validate.py.
"""
import json, math, sys
import QuantLib as ql
from scipy.integrate import quad


def bach(F, K, v, T, cp):
    sd = v * math.sqrt(T)
    if sd <= 0:
        return max(cp * (F - K), 0.0)
    d = cp * (F - K) / sd
    return sd * (d * 0.5 * math.erfc(-d / math.sqrt(2)) + math.exp(-0.5 * d * d) / math.sqrt(2 * math.pi))


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "samples/cms_smile.json"
    X = json.load(open(path, encoding="utf-8"))
    K, N, sh = X["K"], X["N"], X["shift"]
    tot_desk = tot_here = 0.0
    print(f"{'fixing':10s} {'expiry':>7s} {'S0':>8s} {'desk caplet':>13s} {'replicated':>13s} {'gap':>9s}")
    for r in X["rows"]:
        if r["Tf"] <= 1 / 365:
            here = N * r["acc"] * r["Pp"] * max(r["S0"] - K, 0.0)
        else:
            p = r["sabr"]
            vol = lambda k: ql.shiftedSabrVolatility(k, r["S0"], r["Tf"], p["alpha"], p["beta"], p["nu"], p["rho"], sh, ql.Normal)
            pay = lambda k: r["A0"] * bach(r["S0"], k, vol(k), r["Tf"], 1)
            sd = r["atm"] * math.sqrt(r["Tf"])
            hi = min(r["S0"] + 10 * sd, 1.0)
            kl = max(K, -sh + 1e-5)
            integral = quad(pay, kl, hi, epsabs=1e-14, epsrel=1e-12, limit=400)[0] if kl < hi else 0.0
            here = N * r["acc"] * ((r["slope"] * kl + r["icpt"]) * pay(kl) + 2 * r["slope"] * integral) if kl < hi else 0.0
        tot_desk += r["pv"]
        tot_here += here
        print(f"{r['fix']:10s} {r['Tf']:7.3f} {r['S0'] * 100:7.4f}% {r['pv']:13,.2f} {here:13,.2f} {here - r['pv']:9.4f}")
    print(f"\nCMS cap: desk {tot_desk:,.2f}, replicated {tot_here:,.2f}, difference {tot_here - tot_desk:,.4f} (desk total {X['pv']:,.2f})")


if __name__ == "__main__":
    main()

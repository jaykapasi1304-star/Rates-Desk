r"""
Rates Desk: independent QuantLib cross-check of the browser platform.

What it does
  1. Reads an export from the Desk (Market data -> Checks and export -> "Create export") or a bundled sample.
  2. Rebuilds every curve in QuantLib with QuantLib's own calendars, schedules and bootstrapping.
  3. Re-prices the trades QuantLib supports here (OIS and EURIBOR swaps, European and Bermudan
     swaptions, rate futures, government bonds) and compares with the browser's numbers.
  4. Prints a report and writes output\validation_report.csv.

Run (Anaconda Prompt):
  python validate.py                           # uses samples\sample_export.json
  python validate.py conventions_export.json   # trades using 2021 ISDA Definitions conventions (samples folder)
  python validate.py my_export.json            # your own export, saved in this folder or in samples
"""
import csv
import json
import re
import math
import sys
from pathlib import Path

try:
    import QuantLib as ql
except ImportError:
    sys.exit("QuantLib is not installed in this Python. In Anaconda Prompt run:  pip install QuantLib")

HERE = Path(__file__).resolve().parent
SAMPLES = HERE / "samples"
OUT = HERE / "output"


def find_input(name):
    """The export to check: a full path, or a file name in this folder or in samples."""
    p = Path(name)
    for q in (p, HERE / p, SAMPLES / p, SAMPLES / p.name):
        if q.is_file():
            return q
    sys.exit(f"Can't find {name}. Save the export in the samples folder, or give its full path.")


DC = {
    "ACT/360": ql.Actual360(),
    "ACT/365F": ql.Actual365Fixed(),
    "30/360": ql.Thirty360(ql.Thirty360.BondBasis),
    "30E/360": ql.Thirty360(ql.Thirty360.European),
    "ACT/ACT ISDA": ql.ActualActual(ql.ActualActual.ISDA),
    "ACT/ACT ICMA": ql.ActualActual(ql.ActualActual.Bond),
}
FREQ = {1: ql.Monthly, 3: ql.Quarterly, 6: ql.Semiannual, 12: ql.Annual}
BDC = {"F": ql.Following, "MF": ql.ModifiedFollowing, "P": ql.Preceding, "NONE": ql.Unadjusted}


def daycount(name, cal, termination):
    """2021 ISDA Day Count Fractions that need context: 30E/360 (ISDA) the Termination Date, Calculation/252 the calendar."""
    if name == "30E/360 ISDA":
        return ql.Thirty360(ql.Thirty360.ISDA, termination)
    if name == "BUS/252":
        return ql.Business252(cal)
    if name == "1/1":
        return ql.OneDayCounter()
    if name not in DC:
        raise KeyError(f"day count {name} has no QuantLib counterpart in this kit")
    return DC[name]
CCY = {"USD": ql.USDCurrency(), "EUR": ql.EURCurrency(), "GBP": ql.GBPCurrency(), "INR": ql.INRCurrency()}
MONTH_CODES = {"F": 1, "G": 2, "H": 3, "J": 4, "K": 5, "M": 6, "N": 7, "Q": 8, "U": 9, "V": 10, "X": 11, "Z": 12}
MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]


def d(iso):
    return ql.DateParser.parseISO(iso)


def period(tenor):
    t = tenor.strip().upper()
    if t in ("ON", "O/N"):
        return ql.Period(1, ql.Days)
    n, u = int(t[:-1]), t[-1]
    return ql.Period(n, {"D": ql.Days, "W": ql.Weeks, "M": ql.Months, "Y": ql.Years}[u])


def months_of(tenor):
    t = tenor.strip().upper()
    n, u = int(t[:-1]), t[-1]
    return 12 * n if u == "Y" else n if u == "M" else n * 7 / 30.4375 if u == "W" else n / 30.4375


def calendar(cal_id, holidays):
    """QuantLib's own calendars where they exist; Mumbai is built from the exported holiday list."""
    if cal_id == "USNY":
        return ql.UnitedStates(ql.UnitedStates.SOFR)
    if cal_id == "GBLO":
        return ql.UnitedKingdom(ql.UnitedKingdom.Settlement)
    if cal_id == "TARGET":
        return ql.TARGET()
    c = ql.BespokeCalendar(cal_id)
    c.addWeekend(ql.Saturday)
    c.addWeekend(ql.Sunday)
    for h in holidays.get(cal_id, []):
        c.addHoliday(d(h))
    return c


def piecewise(interp, val, helpers):
    if interp == "linearzero":
        crv = ql.PiecewiseLinearZero(val, helpers, ql.Actual365Fixed())
    elif interp == "mc":  # QuantLib's convex-monotone variant: expected to differ slightly from Hagan-West
        crv = ql.PiecewiseConvexMonotoneForward(val, helpers, ql.Actual365Fixed())
    else:
        crv = ql.PiecewiseLogLinearDiscount(val, helpers, ql.Actual365Fixed())
    crv.enableExtrapolation()
    return crv


def hw_convexity(t1, t2, a, s):
    if a < 1e-6:
        return 0.5 * s * s * t1 * t2
    B = lambda x, y: (1 - math.exp(-a * (y - x))) / a
    return B(t1, t2) / (t2 - t1) * (B(t1, t2) * (1 - math.exp(-2 * a * t1)) + 2 * a * B(0, t1) ** 2) * s * s / (4 * a)


def contract_dates(code, val, months):
    s = code.strip()
    if s[0].upper() in MONTH_CODES and s[1:].isdigit():
        m = MONTH_CODES[s[0].upper()]
        digits = s[1:]
        if len(digits) == 2:
            y = 2000 + int(digits)
        else:
            y0 = val.year()
            y = y0 - y0 % 10 + int(digits)
            if y < y0 - 1:
                y += 10
    else:
        m = MONTH_NAMES.index(s[:3].lower()) + 1
        rest = s[3:].lstrip("- ")
        y = int(rest) + (2000 if len(rest) == 2 else 0)
    start = ql.Date.nthWeekday(3, ql.Wednesday, m, y)
    em = m + months
    end = ql.Date.nthWeekday(3, ql.Wednesday, (em - 1) % 12 + 1, y + (em - 1) // 12)
    return start, end


class Market:
    """One currency: calendars, indices and curves rebuilt from the exported quotes."""

    def __init__(self, mk, val, holidays):
        self.mk, self.val = mk, val
        self.cal = calendar(mk["cal"], holidays)
        o = mk["ois"]
        self.curves, self.handles, self.indices = {}, {}, {}
        self.ois_handle = ql.RelinkableYieldTermStructureHandle()
        self.on_index = ql.OvernightIndex(o["index"], 0, CCY[mk["ccy"]], self.cal, DC[o["dc"]], self.ois_handle)
        order = sorted(mk["curves"], key=lambda c: {"ois": 0, "term": 1, "govt": 2}[c["role"]])
        for cdef in order:
            self.build(cdef)

    def build(self, cdef):
        mk, cal, o, val = self.mk, self.cal, self.mk["ois"], self.val
        helpers = []
        if cdef["role"] == "ois":
            for q in cdef["quotes"]:
                if q.get("off"):
                    continue
                r = ql.QuoteHandle(ql.SimpleQuote(q.get("rate", 0) / 100))
                if q["type"] == "depo":
                    helpers.append(ql.DepositRateHelper(r, ql.Period(1, ql.Days), 0, cal, ql.Following, False, DC[o["dc"]]))
                elif q["type"] == "ois":
                    freq = ql.Once if months_of(q["tenor"]) <= o["bulletMonths"] + 0.5 else FREQ[o["fixedMonths"]]
                    helpers.append(ql.OISRateHelper(o["spotLag"], period(q["tenor"]), r, self.on_index, ql.YieldTermStructureHandle(),
                                                    False, o["payLag"], ql.Following, freq, cal))
                elif q["type"] == "fut":
                    fs = mk.get("fut", {})
                    s, e = contract_dates(q["contract"], val, fs.get("months", 3))
                    s, e = cal.adjust(s, ql.Following), cal.adjust(e, ql.Following)
                    if s <= val:
                        continue
                    t1, t2 = (s - val) / 365.0, (e - val) / 365.0
                    ca = q["caBp"] / 1e4 if q.get("caBp") is not None else hw_convexity(t1, t2, fs.get("caA", 0.03), fs.get("caSigmaBp", 100) / 1e4)
                    helpers.append(ql.OvernightIndexFutureRateHelper(ql.QuoteHandle(ql.SimpleQuote(q["price"])), s, e, self.on_index,
                                                                     ql.QuoteHandle(ql.SimpleQuote(ca))))
            crv = piecewise(cdef.get("interp", "loglinear"), val, helpers)
            self.ois_handle.linkTo(crv)
            self.ois_id = cdef["id"]
        elif cdef["role"] == "term":
            ti = mk["terms"][cdef["index"]]
            h = ql.RelinkableYieldTermStructureHandle()
            idx = ql.IborIndex(ti["name"], ql.Period(ti["months"], ql.Months), ti["spotLag"], CCY[mk["ccy"]], cal, ql.ModifiedFollowing, False, DC[ti["dc"]], h)
            disc = self.handles[cdef["disc"]]
            for q in cdef["quotes"]:
                if q.get("off"):
                    continue
                r = ql.QuoteHandle(ql.SimpleQuote(q["rate"] / 100))
                if q["type"] == "depo":
                    helpers.append(ql.DepositRateHelper(r, period(q["tenor"]), ti["spotLag"], cal, ql.ModifiedFollowing, False, DC[ti["dc"]]))
                elif q["type"] == "irs":
                    helpers.append(ql.SwapRateHelper(r, period(q["tenor"]), cal, FREQ[ti["irsFixedMonths"]], ql.ModifiedFollowing,
                                                     DC[ti["irsFixedDC"]], idx, ql.QuoteHandle(), ql.Period(0, ql.Days), disc))
                elif q["type"] == "fra":
                    m = re.match(r"^(\d+)\s*[xX\u00d7]\s*(\d+)$", q["tenor"].strip())
                    a, b = (int(m.group(1)), int(m.group(2))) if m else (months_of(q["tenor"]), months_of(q["tenor"]) + ti["months"])
                    helpers.append(ql.FraRateHelper(r, a, b, ti["spotLag"], cal, ql.ModifiedFollowing, False, DC[ti["dc"]]))
            crv = piecewise(cdef.get("interp", "loglinear"), val, helpers)
            h.linkTo(crv)
            self.indices[cdef["index"]] = idx
        else:
            b = mk["bond"]
            for q in cdef["quotes"]:
                if q.get("off"):
                    continue
                r = q["rate"] / 100
                if q["type"] == "bill":
                    helpers.append(ql.DepositRateHelper(ql.QuoteHandle(ql.SimpleQuote(r)), period(q["tenor"]), b["settleLag"], cal, ql.Following, False,
                                                        DC[b.get("billDC", "ACT/365F")]))
                else:
                    settle = cal.advance(val, b["settleLag"], ql.Days)
                    sched = ql.Schedule(settle, settle + period(q["tenor"]), ql.Period(b["months"], ql.Months), cal, ql.Unadjusted,
                                        ql.Unadjusted, ql.DateGeneration.Backward, False)  # accrue on unadjusted dates, pay on business days
                    helpers.append(ql.FixedRateBondHelper(ql.QuoteHandle(ql.SimpleQuote(100.0)), b["settleLag"], 100.0, sched, [r], DC[b["dc"]], ql.Following))
            crv = piecewise(cdef.get("interp", "loglinear"), val, helpers)
        self.curves[cdef["id"]] = crv
        self.handles[cdef["id"]] = ql.YieldTermStructureHandle(crv)

    @property
    def disc(self):
        return self.handles[self.ois_id]


def add_fixings(mk_obj, export, trade_start, index_key, extra_days=0):
    """Past fixings from the export; missing days get the same proxy the browser uses, so both sides agree.
    extra_days reaches further back for lookback and observation-shift legs."""
    val, cal, ccy = mk_obj.val, mk_obj.cal, mk_obj.mk["ccy"]
    if extra_days:
        trade_start = cal.advance(trade_start, -(extra_days + 2), ql.Days)
    fixes = export.get("fixings", {}).get(ccy, {}).get(index_key, {})
    if index_key == "OIS":
        oc = [c for c in mk_obj.mk["curves"] if c["role"] == "ois"][0]
        on = [q for q in oc["quotes"] if q["type"] == "depo" and q["tenor"].upper() == "ON"]
        proxy = on[0]["rate"] / 100 if on else mk_obj.curves[mk_obj.ois_id].forwardRate(val, val + 1, ql.Actual365Fixed(), ql.Continuous).rate()
        idx = mk_obj.on_index
        day, proxied = trade_start, 0
        while day < val:
            if cal.isBusinessDay(day):
                iso = day.ISO()
                rate = fixes[iso] / 100 if iso in fixes else proxy
                proxied += iso not in fixes
                try:
                    idx.addFixing(day, rate, True)
                except RuntimeError:
                    pass
            day = day + 1
        return proxied
    return 0


def resolve(mkobj, t):
    mk, cal = mkobj.mk, mkobj.cal
    idx = t.get("index", "OIS") or "OIS"
    spot_lag = mk["terms"][idx]["spotLag"] if idx != "OIS" else mk["ois"]["spotLag"]
    td = d(t.get("tradeDate", "2026-11-30"))
    spot = cal.advance(td, spot_lag, ql.Days)
    start = spot
    if t.get("startDate"):
        start = d(t["startDate"])
    elif t.get("start") and t["start"] != "spot":
        start = cal.adjust(spot + period(t["start"]), ql.ModifiedFollowing)
    return td, spot, start, idx, spot_lag


def make_conv_swap(mkobj, export, conv, start, end_unadj, idx, K, payer, notional, spread=0.0):
    """Swap with trade-level conventions (2021 ISDA Definitions): leg periods, Day Count Fraction, Delayed Payment, Business Day
    Convention and, on overnight legs, compounding or averaging with Lookback, Observation Period Shift or Lockout."""
    mk, cal = mkobj.mk, mkobj.cal
    bdc = BDC[conv.get("bdc") or (mk["ois"]["bdc"] if idx == "OIS" else "MF")]
    if idx == "OIS":
        o = mk["ois"]
        lag = int(conv["payLag"]) if conv.get("payLag") not in (None, "") else o["payLag"]
        fix_dc = conv.get("fixDC") or o["fixedDC"]
        months = (end_unadj - start) / 30.4375
        if conv.get("fixM"):
            ften = ql.Period(int(conv["fixM"]), ql.Months)
        else:
            ften = ql.Period(ql.Once) if months <= o["bulletMonths"] + 0.5 else ql.Period(o["fixedMonths"], ql.Months)
        fs = ql.Schedule(start, end_unadj, ften, cal, bdc, bdc, ql.DateGeneration.Backward, False)
        ls = ql.Schedule(start, end_unadj, ql.Period(int(conv["fltM"]), ql.Months), cal, bdc, bdc, ql.DateGeneration.Backward, False) if conv.get("fltM") else fs
        method = conv.get("on") or "comp"
        days = 0 if method == "comp" else int(conv.get("L") if conv.get("L") not in (None, "") else 5)
        add_fixings(mkobj, export, start, "OIS", days)
        kw = dict(paymentDayCounter=DC[o["dc"]], paymentConvention=ql.ModifiedFollowing, paymentCalendar=cal, paymentLag=lag,
                  averagingMethod=ql.RateAveraging.Simple if conv.get("avg") else ql.RateAveraging.Compound)
        if spread:
            kw["spreads"] = [spread]
        if method == "lookback":
            kw.update(lookbackDays=days)
        elif method == "shift":
            kw.update(lookbackDays=days, applyObservationShift=True)
        elif method == "lockout" and days > 1:
            kw.update(lockoutDays=days - 1)  # ISDA Lockout L freezes the Lockout Date's own rate over L days; QuantLib's lockoutDays counts the days after it
        if conv.get("avg") and method != "comp":
            # QuantLib cannot price simple averaging with lookback, shift or lockout: write ISDA 7.4.2-7.4.4 out day by day with QuantLib's calendar and index
            fixed = ql.FixedRateLeg(fs, daycount(fix_dc, cal, fs[len(fs) - 1]), [notional], [K], ql.ModifiedFollowing, paymentCalendar=cal, paymentLag=lag)
            flows = overnight_flows_python(mkobj, ls, method, days, True, lag, spread, notional)
            return DailySwap(mkobj, fixed, flows, payer)
        floating = ql.OvernightLeg([notional], ls, mkobj.on_index, **kw)
    else:
        ti = mk["terms"][idx]
        lag = int(conv["payLag"]) if conv.get("payLag") not in (None, "") else 0
        fix_dc = conv.get("fixDC") or ti["irsFixedDC"]
        fs = ql.Schedule(start, end_unadj, ql.Period(int(conv.get("fixM") or ti["irsFixedMonths"]), ql.Months), cal, bdc, bdc, ql.DateGeneration.Backward, False)
        ls = ql.Schedule(start, end_unadj, ql.Period(ti["months"], ql.Months), cal, bdc, bdc, ql.DateGeneration.Backward, False)
        ib = mkobj.indices[idx]
        fixes = export.get("fixings", {}).get(mk["ccy"], {}).get(idx, {})
        for k in range(len(ls) - 1):
            fd = ib.fixingDate(ls[k])
            if fd < mkobj.val:
                proxy = [q for q in [c for c in mk["curves"] if c.get("index") == idx][0]["quotes"] if q["type"] == "depo"][0]["rate"]
                ib.addFixing(fd, fixes.get(fd.ISO(), proxy) / 100, True)
        floating = ql.IborLeg([notional], ls, ib, DC[ti["dc"]], ql.ModifiedFollowing, spreads=[spread], paymentCalendar=cal, paymentLag=lag)
        if conv.get("stub") != "curve":
            floating, _ = stub_first(mkobj, export, ls, end_unadj, start, ti, notional, spread, lag, floating)
    fixed = ql.FixedRateLeg(fs, daycount(fix_dc, cal, fs[len(fs) - 1]), [notional], [K], ql.ModifiedFollowing, paymentCalendar=cal, paymentLag=lag)
    sw = ql.Swap(fixed, floating) if payer else ql.Swap(floating, fixed)
    sw.setPricingEngine(ql.DiscountingSwapEngine(mkobj.disc))
    sw.fixed_leg_for_cash = fixed
    return sw


def term_fixing(mkobj, export, key, d):
    """Published term fixing from the export, or the same proxy the browser uses (the curve's fixing quote)."""
    mk = mkobj.mk
    fx = export.get("fixings", {}).get(mk["ccy"], {}).get(key, {}).get(d.ISO())
    if fx is not None:
        return fx / 100
    cdef = [c for c in mk["curves"] if c.get("index") == key][0]
    return [q for q in cdef["quotes"] if q["type"] == "depo"][0]["rate"] / 100


def isda_interp(mkobj, export, S, E, fixd):
    """Interpolated Rate, 2021 ISDA Definitions 6.10.2, on QuantLib's calendar and curves (QuantLib has no interpolated stub).
    ts and tl are calendar days from S to S plus the shorter and longer designated maturity; tc is the days in the period."""
    mk, cal, val = mkobj.mk, mkobj.cal, mkobj.val
    past = fixd < val
    fam = []
    for key, ti in sorted(mk["terms"].items(), key=lambda kv: kv[1]["months"]):
        if not past and key not in mkobj.indices:
            continue
        P = cal.advance(S, ti["months"], ql.Months, ql.ModifiedFollowing, False)
        fam.append((key, ti, P, P - S))
    tc = E - S

    def rate(key, ti, P):
        if past:
            return term_fixing(mkobj, export, key, fixd)
        return mkobj.indices[key].forwardingTermStructure().forwardRate(S, P, DC[ti["dc"]], ql.Simple).rate()

    for key, ti, P, days in fam:
        if days == tc:
            return rate(key, ti, P)
    lo = [f for f in fam if f[3] < tc]
    hi = [f for f in fam if f[3] > tc]
    if not lo or not hi:
        f = (lo or hi)[-1 if lo else 0]
        return rate(*f[:3])
    lo, hi = lo[-1], hi[0]
    rs, rl = rate(*lo[:3]), rate(*hi[:3])
    return rs + (rl - rs) * (tc - lo[3]) / (hi[3] - lo[3])


def has_stub(start, end_unadj, months):
    """Backward generation from the end date, as the browser does: the first period is short unless whole periods reach the start."""
    n = 1
    while end_unadj - ql.Period(months * n, ql.Months) > start:
        n += 1
    return end_unadj - ql.Period(months * n, ql.Months) != start


def stub_first(mkobj, export, ls, end_unadj, start, ti, notional, spread, lag, floating):
    """Replace a short first period of a term-rate leg by its 6.10 Interpolated Rate."""
    cal = mkobj.cal
    if end_unadj - ql.Period(ti["months"] * (len(ls) - 1), ql.Months) == start:
        return floating, False
    s0, e0 = ls[0], ls[1]
    fixd = cal.advance(s0, -ti["spotLag"], ql.Days)
    rate = isda_interp(mkobj, export, s0, e0, fixd) + spread
    pay = cal.advance(e0, lag, ql.Days) if lag else e0
    legs = list(floating)
    legs[0] = ql.FixedRateCoupon(pay, notional, rate, DC[ti["dc"]], s0, e0)
    return ql.Leg(legs), True


def overnight_flows_python(mkobj, ls, method, days, avg, lag, spread, notional):
    """Floating amounts per 2021 ISDA Definitions 7.3/7.4: weights are calendar days to the earlier of the next business day and the period
    end; Lookback takes the rate `days` business days earlier, Observation Period Shift moves rates and weights, Lockout freezes the
    Lockout Date's rate to the period end. Rates come from QuantLib's index (past fixings or curve forecasts)."""
    cal, idx, o = mkobj.cal, mkobj.on_index, mkobj.mk["ois"]
    basis = 360 if "360" in o["dc"] else 365
    flows = []
    for k in range(len(ls) - 1):
        s, e = ls[k], ls[k + 1]
        a0, a1 = (cal.advance(s, -days, ql.Days), cal.advance(e, -days, ql.Days)) if method == "shift" else (s, e)
        lock = cal.advance(e, -days, ql.Days) if method == "lockout" and days > 0 else None
        i, prod, tot = a0, 1.0, 0.0
        while i < a1:
            nx = min(cal.advance(i, 1, ql.Days), a1)
            n = nx - i
            own = i if cal.isBusinessDay(i) else cal.advance(i, -1, ql.Days)
            rd = cal.advance(own, -days, ql.Days) if method == "lookback" else (lock if lock is not None and i >= lock else own)
            r = idx.fixing(rd)
            if avg:
                tot += r * n
            else:
                prod *= 1 + r * n / basis
            i = nx
        dd = a1 - a0
        rate = tot / dd if avg else (prod - 1) * basis / dd
        pay = cal.advance(e, lag, ql.Days) if lag else cal.adjust(e, ql.ModifiedFollowing)
        flows.append((pay, notional * (rate + spread) * DC[o["dc"]].yearFraction(s, e)))
    return flows


class DailySwap:
    """Fixed leg from QuantLib, floating amounts from overnight_flows_python, both discounted on the OIS curve."""

    def __init__(self, mkobj, fixed, flows, payer):
        self.mkobj, self.fixed, self.flows, self.payer = mkobj, fixed, flows, payer

    def NPV(self):
        crv, val = self.mkobj.disc, self.mkobj.val
        fx = sum(cf.amount() * crv.discount(cf.date()) for cf in self.fixed if cf.date() > val)
        fl = sum(a * crv.discount(p) for p, a in self.flows if p > val)
        return (fl - fx) if self.payer else (fx - fl)


def cash_annuity_isda(cal, start, end_unadj, months, dc_name, rate):
    """Par Yield Curve - Unadjusted (2021 ISDA Definitions 18.2.7): fixed-leg periods on unadjusted dates, discounted at the settlement rate."""
    sch = ql.Schedule(start, end_unadj, ql.Period(months, ql.Months), ql.NullCalendar(), ql.Unadjusted, ql.Unadjusted, ql.DateGeneration.Backward, False)
    dcobj = daycount(dc_name, cal, sch[len(sch) - 1])
    a, df = 0.0, 1.0
    for k in range(len(sch) - 1):
        tau = dcobj.yearFraction(sch[k], sch[k + 1])
        df /= 1 + rate * tau
        a += tau * df
    return a


def make_swap(mkobj, export, t, start, end_unadj, idx, K, payer, notional):
    mk, cal = mkobj.mk, mkobj.cal
    typ = ql.Swap.Payer if payer else ql.Swap.Receiver
    stubbed = idx != "OIS" and has_stub(start, end_unadj, mk["terms"][idx]["months"])
    if t.get("conv") or stubbed:
        return make_conv_swap(mkobj, export, t.get("conv") or {}, start, end_unadj, idx, K, payer, notional, t.get("spreadBp", 0) / 1e4)
    if idx == "OIS":
        o = mk["ois"]
        months = (end_unadj - start) / 30.4375
        tenor = ql.Period(ql.Once) if months <= o["bulletMonths"] + 0.5 else ql.Period(o["fixedMonths"], ql.Months)
        sched = ql.Schedule(start, end_unadj, tenor, cal, ql.ModifiedFollowing, ql.ModifiedFollowing, ql.DateGeneration.Backward, False)
        add_fixings(mkobj, export, start, "OIS")
        sw = ql.OvernightIndexedSwap(typ, notional, sched, K, DC[o["fixedDC"]], mkobj.on_index, 0.0, o["payLag"], ql.Following, cal)
    else:
        ti = mk["terms"][idx]
        fs = ql.Schedule(start, end_unadj, ql.Period(ti["irsFixedMonths"], ql.Months), cal, ql.ModifiedFollowing, ql.ModifiedFollowing, ql.DateGeneration.Backward, False)
        fl = ql.Schedule(start, end_unadj, ql.Period(ti["months"], ql.Months), cal, ql.ModifiedFollowing, ql.ModifiedFollowing, ql.DateGeneration.Backward, False)
        ib = mkobj.indices[idx]
        fixes = export.get("fixings", {}).get(mk["ccy"], {}).get(idx, {})
        for k in range(len(fl) - 1):
            fd = ib.fixingDate(fl[k])
            if fd < mkobj.val:
                proxy = [q for q in [c for c in mk["curves"] if c.get("index") == idx][0]["quotes"] if q["type"] == "depo"][0]["rate"]
                rate = fixes.get(fd.ISO(), proxy) / 100
                ib.addFixing(fd, rate, True)
        sw = ql.VanillaSwap(typ, notional, fs, K, DC[ti["irsFixedDC"]], fl, ib, t.get("spreadBp", 0) / 1e4, DC[ti["dc"]])
    sw.setPricingEngine(ql.DiscountingSwapEngine(mkobj.disc))
    return sw


def price_trade(mkobj, export, t, browser):
    """QuantLib value of one trade, or (None, reason) when this kit does not cover the product yet."""
    mk, cal, val = mkobj.mk, mkobj.cal, mkobj.val
    typ = t["type"]
    if typ == "swap":
        td, spot, start, idx, _ = resolve(mkobj, t)
        end = d(t["endDate"]) if t.get("endDate") else start + period(t["tenor"])
        sw = make_swap(mkobj, export, t, start, end, idx, t["K"] / 100, t["payFixed"], float(t["notional"]))
        if t.get("conv"):
            c = t["conv"]
            what = (c.get("on") or "comp") + (" averaging" if c.get("avg") else "") + (f" {c.get('L', 5)}D" if (c.get("on") or "comp") != "comp" else "")
            if t.get("index", "OIS") != "OIS":
                what = "first period on the index curve" if c.get("stub") == "curve" else "ISDA 6.10 first period if short"
            how = "ISDA daily formula on QuantLib's index" if isinstance(sw, DailySwap) else "QuantLib legs"
            return sw.NPV(), f"{how} with trade conventions ({what})"
        if not hasattr(sw, "fairRate"):
            return sw.NPV(), "QuantLib legs; short first period at the ISDA 6.10 Interpolated Rate"
        return sw.NPV(), f"par {sw.fairRate() * 100:.5f}%"
    if typ == "fra":
        # FRA Discounting (ISDA 4.7.2) or FRA Yield Discounting (4.7.5); start and end in months from spot, the period running from the start
        ti = mk["terms"][t["index"]]
        td = d(t.get("tradeDate") or export["val"])
        sp = cal.advance(td, ti["spotLag"], ql.Days)
        a, b = months_of(t["start"]), months_of(t["end"])
        S = cal.advance(sp, a, ql.Months, ql.ModifiedFollowing, False)
        E = cal.advance(S, b - a, ql.Months, ql.ModifiedFollowing, False)
        fixd = cal.advance(S, -ti["spotLag"], ql.Days)
        if S <= val:
            return 0.0, "settled"
        dc = DC[ti["dc"]]
        tau = dc.yearFraction(S, E)
        matches = b - a == ti["months"]
        K = t["K"] / 100 if t.get("K") not in (None, "") else browser.get("R")
        sg = 1 if t.get("payFixed", True) else -1
        N = float(t["notional"])
        if matches and fixd >= val and t.get("settle") != "yield":
            fra = ql.ForwardRateAgreement(mkobj.indices[t["index"]], S, E, ql.Position.Long if sg > 0 else ql.Position.Short, K, N, mkobj.disc)
            return fra.NPV(), f"QuantLib ForwardRateAgreement, forward {fra.forwardRate().rate() * 100:.5f}%"
        if matches or t.get("interp") is False:
            R = term_fixing(mkobj, export, t["index"], fixd) if fixd < val else \
                mkobj.indices[t["index"]].forwardingTermStructure().forwardRate(S, E, dc, ql.Simple).rate()
            how = "fixing" if fixd < val else "index forward"
        else:
            R = isda_interp(mkobj, export, S, E, fixd)
            how = "ISDA 6.10 Interpolated Rate" + (" from fixings" if fixd < val else "")
        nd = E - S
        unit = (1 / (1 + K * nd / 365) - 1 / (1 + R * nd / 365)) if t.get("settle") == "yield" else (R - K) * tau / (1 + R * tau)
        return sg * N * unit * mkobj.disc.discount(S), f"{how} {R * 100:.5f}%, {'FRA Yield' if t.get('settle') == 'yield' else 'FRA'} Discounting"
    if typ in ("swaption", "bermudan"):
        td, spot, start, idx, spot_lag = resolve(mkobj, t)
        long_ = 1 if t.get("long", True) is not False else -1
        if typ == "swaption":
            exp = cal.adjust(td + period(t["expiry"]), ql.ModifiedFollowing)
            s0 = cal.advance(exp, spot_lag, ql.Days)
            K = (browser.get("K") if t.get("K") == "ATM" else t["K"] / 100)
            sw = make_swap(mkobj, export, t, s0, s0 + period(t["tenor"]), idx, K, t["payer"], float(t["notional"]))
            vol = browser.get("volBp", 100) / 1e4
            if t.get("settle") == "pycu":
                # independent check of the ISDA cash annuity; the browser's PV adds a convexity term (TSR replication) on top of this market formula
                conv = t.get("conv") or {}
                if idx == "OIS":
                    o = mk["ois"]
                    fm = int(conv.get("fixM") or (12 if months_of(t["tenor"]) <= o["bulletMonths"] + 0.5 else o["fixedMonths"]))
                    fdc = conv.get("fixDC") or o["fixedDC"]
                else:
                    fm, fdc = int(conv.get("fixM") or mk["terms"][idx]["irsFixedMonths"]), conv.get("fixDC") or mk["terms"][idx]["irsFixedDC"]
                F, Tx = browser["F"], browser["T"]
                ac = cash_annuity_isda(cal, s0, s0 + period(t["tenor"]), fm, fdc, F)
                cp = 1 if t["payer"] else -1
                sd = vol * math.sqrt(Tx)
                dd = cp * (F - K) / sd
                und = sd * (dd * 0.5 * math.erfc(-dd / math.sqrt(2)) + math.exp(-0.5 * dd * dd) / math.sqrt(2 * math.pi))
                val_py = long_ * float(t["notional"]) * mkobj.disc.discount(s0) * ac * und
                return val_py, f"Par Yield Curve - Unadjusted market formula, compare with the browser's {browser.get('market', float('nan')):,.0f}", "market"
            opt = ql.Swaption(sw, ql.EuropeanExercise(exp))
            opt.setPricingEngine(ql.BachelierSwaptionEngine(mkobj.disc, ql.QuoteHandle(ql.SimpleQuote(vol))))
            how = "Collateralized Cash Price = physical value" if t.get("settle") == "ccp" else "Bachelier"
            return long_ * opt.NPV(), f"{how} at the browser's SABR vol {vol * 1e4:.2f} bp"
        end = spot + period(t["tenor"])
        sw = make_swap(mkobj, export, t, spot, end, idx, t["K"] / 100, t["payer"], float(t["notional"]))
        first = cal.adjust(spot + period(t["firstEx"]), ql.ModifiedFollowing)
        fixed_leg = sw.fixedLeg() if hasattr(sw, "fixedLeg") else sw.leg(0)
        ex_dates = []
        for cf in fixed_leg:
            c = ql.as_fixed_rate_coupon(cf)
            if c.accrualStartDate() >= first - 3:
                e = cal.advance(c.accrualStartDate(), -spot_lag, ql.Days)
                if e > val:
                    ex_dates.append(e)
        model = ql.HullWhite(mkobj.disc, browser["a"], browser["sigma"])
        opt = ql.Swaption(sw, ql.BermudanExercise(ex_dates))
        opt.setPricingEngine(ql.FdHullWhiteSwaptionEngine(model, 1600, 1200))   # fine grid: converged to a few dollars on 10M+
        return long_ * opt.NPV(), f"Hull-White FD (1600 x 1200) at the browser's sigma {browser['sigma'] * 1e4:.1f} bp, a {browser['a'] * 100:.2f}%"
    if typ == "fut":
        fs = mk["fut"]
        s, e = contract_dates(t["contract"], val, fs["months"])
        s, e = cal.adjust(s, ql.Following), cal.adjust(e, ql.Following)
        crv = mkobj.curves[mkobj.ois_id]
        tau = DC[fs["dc"]].yearFraction(max(s, val), e)
        fwd = (crv.discount(max(s, val)) / crv.discount(e) - 1) / tau
        ca = hw_convexity(max((s - val) / 365.0, 0), (e - val) / 365.0, fs.get("caA", 0.03), fs.get("caSigmaBp", 100) / 1e4)
        px = 100 - 100 * (fwd + ca)
        return t["qty"] * (px - t["px"]) * 100 * fs["bpValue"], f"model price {px:.4f}"
    if typ == "bond":
        b = mk["bond"]
        mat = d(t["maturity"])
        settle = cal.advance(val, b["settleLag"], ql.Days)
        first = mat
        while first > settle:
            first = first - ql.Period(b["months"], ql.Months)
        sched = ql.Schedule(first, mat, ql.Period(b["months"], ql.Months), cal, ql.Unadjusted, ql.Unadjusted, ql.DateGeneration.Backward, False)
        bond = ql.FixedRateBond(b["settleLag"], 100.0, sched, [t["cpn"] / 100], DC[b["dc"]], ql.Following)
        cid = t.get("curve") or [c["id"] for c in mk["curves"] if c["role"] == "govt"][0]
        h = mkobj.handles[cid]
        if t.get("zBp"):
            h = ql.YieldTermStructureHandle(ql.ZeroSpreadedTermStructure(h, ql.QuoteHandle(ql.SimpleQuote(t["zBp"] / 1e4)), ql.Continuous, ql.Annual, ql.Actual365Fixed()))
        bond.setPricingEngine(ql.DiscountingBondEngine(h))
        return bond.NPV() * t["face"] / 100, f"clean {bond.cleanPrice():.4f}"
    if typ == "cap":
        return price_cap(mkobj, export, t)
    if typ == "cms":
        return price_cms(mkobj, export, t, browser)
    return None, f"not covered by this kit yet ({typ})"


def price_cap(mkobj, export, t):
    """Cap or floor on the overnight rate compounded in arrears: QuantLib's CappedFlooredOvernightIndexedCoupon priced by
    BlackCompoundingOvernightIndexedCouponPricer at the trade's flat normal vol (variance decaying over the accrual period,
    Lyashenko and Mercurio), each caplet discounted from its payment date."""
    mk, cal, val = mkobj.mk, mkobj.cal, mkobj.val
    td, spot, start, idx, _ = resolve(mkobj, t)
    if idx != "OIS":
        return None, "caps on term rates: not covered by this kit yet"
    o, fm = mk["ois"], int(t.get("freqMonths") or 3)
    add_fixings(mkobj, export, start, "OIS")
    vol = ql.ConstantOptionletVolatility(val, cal, ql.Following, float(t.get("volBp") or 100) / 1e4, ql.Actual365Fixed(), ql.Normal)
    pricer = ql.BlackCompoundingOvernightIndexedCouponPricer(ql.OptionletVolatilityStructureHandle(vol))
    under = ql.CompoundingOvernightIndexedCouponPricer()
    sched = ql.Schedule(start, start + period(t["tenor"]), ql.Period(fm, ql.Months), cal, ql.ModifiedFollowing, ql.ModifiedFollowing,
                        ql.DateGeneration.Backward, False)
    K, N, sg = t["K"] / 100, float(t["notional"]), (1 if t.get("long", True) is not False else -1)
    pv, n = 0.0, 0
    for i in range(len(sched) - 1):
        s, e = sched[i], sched[i + 1]
        pay = cal.advance(e, o["payLag"], ql.Days)
        if pay <= val:
            continue
        c = ql.OvernightIndexedCoupon(pay, N, s, e, mkobj.on_index, 1.0, 0.0, ql.Date(), ql.Date(), DC[o["dc"]])
        c.setPricer(under)
        cf = ql.CappedFlooredOvernightIndexedCoupon(c, K if t.get("isCap", True) else ql.nullDouble(), ql.nullDouble() if t.get("isCap", True) else K, True)
        cf.setPricer(pricer)
        pv += cf.amount() * mkobj.disc.discount(pay) * (1 if t.get("isCap", True) else -1)
        n += 1
    return sg * pv, f"QuantLib capped compounded overnight coupons, {n} caplets at {float(t.get('volBp') or 100):.0f} bp normal"


def price_cms(mkobj, export, t, browser):
    """CMS cap, floor or swaplet by linear terminal swap rate replication: QuantLib's LinearTsrPricer at the browser's mean
    reversion. QuantLib needs a smile it can query; the desk's SABR cube is not rebuilt here, so the trade is repriced at a flat
    normal vol taken from the browser (volBp in a flat-vol export) and compared only when the export says the cube is flat."""
    if not browser.get("flatVolBp"):
        return None, "CMS: compared in cms_check.py (flat-vol export) and by replication of the desk's own smile"
    mk, cal, val = mkobj.mk, mkobj.cal, mkobj.val
    o = mk["ois"]
    td, spot, start, idx, spot_lag = resolve(mkobj, t)
    # QuantLib's OIS swap index: annual fixed leg on the overnight index's day count (ACT/360 for SOFR), as the desk's USD conventions
    swap_index = ql.OvernightIndexedSwapIndex("CMS", period(t["cmsTenor"]), spot_lag, CCY[mk["ccy"]], mkobj.on_index)
    vol = ql.ConstantSwaptionVolatility(val, cal, ql.Following, browser["flatVolBp"] / 1e4, ql.Actual365Fixed(), ql.Normal)
    st = ql.LinearTsrPricerSettings()   # caplet and floorlet integrals start at the strike, so the lower rate bound does not enter
    pricer = ql.LinearTsrPricer(ql.SwaptionVolatilityStructureHandle(vol), ql.QuoteHandle(ql.SimpleQuote(float(t.get("a", 0.03)))), mkobj.disc, st)
    sched = ql.Schedule(start, start + period(t["tenor"]), ql.Period(int(t.get("freqMonths") or 12), ql.Months), cal, ql.ModifiedFollowing, ql.ModifiedFollowing,
                        ql.DateGeneration.Backward, False)
    K, N, sg, leg = t["K"] / 100, float(t["notional"]), (1 if t.get("long", True) is not False else -1), t.get("leg", "cap")
    pv = 0.0
    for i in range(len(sched) - 1):
        s, e = sched[i], sched[i + 1]
        if e <= val:
            continue
        cap = K if leg == "cap" else ql.nullDouble()
        flo = K if leg == "floor" else ql.nullDouble()
        fx = cal.advance(s, -spot_lag, ql.Days)
        if fx < val:   # a past CMS fixing: the desk uses today's forward swap rate as the proxy, so the check does too
            try:
                swap_index.addFixing(fx, swap_index.fixing(val), True)
            except RuntimeError:
                pass
        c = ql.CappedFlooredCmsCoupon(e, N, s, e, spot_lag, swap_index, 1.0, 0.0, cap, flo, ql.Date(), ql.Date(), DC[o["dc"]])
        c.setPricer(pricer)
        pv += (c.amount() * mkobj.disc.discount(e) if leg == "swap" else 0)
        if leg in ("cap", "floor"):
            plain = ql.CmsCoupon(e, N, s, e, spot_lag, swap_index, 1.0, 0.0, ql.Date(), ql.Date(), DC[o["dc"]])
            plain.setPricer(pricer)
            opt = plain.amount() - c.amount() if leg == "cap" else c.amount() - plain.amount()
            pv += opt * mkobj.disc.discount(e)
    return sg * pv, f"QuantLib LinearTsrPricer, flat {browser['flatVolBp']:.1f} bp normal, mean reversion {float(t.get('a', 0.03)):.2%}"


def main():
    path = find_input(sys.argv[1]) if len(sys.argv) > 1 else SAMPLES / "sample_export.json"
    export = json.loads(path.read_text(encoding="utf-8"))
    if export.get("format") != "rates-desk-export":
        sys.exit("This file is not a Rates Desk export. Create one under Market data -> Checks and export.")
    val = d(export["val"])
    ql.Settings.instance().evaluationDate = val
    try:
        ql.IborCoupon.createAtParCoupons()
    except AttributeError:
        pass
    print(f"Rates Desk cross-check with QuantLib {ql.__version__}, valuation {val.ISO()}, file {path.name}\n")

    markets = {}
    rows = []
    print("Curves: largest discount-factor difference over 100 dates to 50 years")
    for ccy, mk in export["markets"].items():
        try:
            markets[ccy] = Market(mk, val, export.get("holidays", {}))
        except Exception as exc:  # report and continue with other currencies
            print(f"  {ccy}: could not build ({exc})")
            continue
        for cid, pts in export["browser"]["curves"].get(ccy, {}).items():
            crv = markets[ccy].curves[cid]
            diff = max(abs(crv.discount(d(x)) - y) for x, y in pts)
            interp = [c for c in mk["curves"] if c["id"] == cid][0].get("interp", "loglinear")
            note = "QuantLib's convex-monotone variant differs by design" if interp == "mc" else ""
            print(f"  {ccy} {cid:6s} {interp:10s} max |dDF| = {diff:.2e} {note}")
            rows.append(["curve", f"{ccy} {cid}", "", "", f"{diff:.3e}", note])

    print("\nTrades")
    print(f"  {'ID':5s} {'type':9s} {'ccy':4s} {'browser PV':>16s} {'QuantLib PV':>16s} {'difference':>12s}  note")
    worst = 0.0
    for t in export["book"]:
        b = export["browser"]["pv"].get(t["id"], {})
        mko = markets.get(t["ccy"])
        if mko is None:
            continue
        field = "pv"
        try:
            res = price_trade(mko, export, t, b)
            qv, note = res[0], res[1]
            if len(res) > 2:
                field = res[2]  # compare with another browser number (e.g. the cash-settlement market formula)
        except Exception as exc:
            qv, note = None, f"error: {exc}"
        bp = b.get(field)
        if qv is None or bp is None:
            print(f"  {t['id']:5s} {t['type']:9s} {t['ccy']:4s} {bp if bp is not None else float('nan'):16,.0f} {'':>16s} {'':>12s}  {note}")
            rows.append(["trade", t["id"], bp, "", "", note])
            continue
        diff = qv - bp
        scale = max(abs(float(t.get("notional") or t.get("face") or 1e6)), 1.0)
        worst = max(worst, abs(diff) / scale * 1e4)
        print(f"  {t['id']:5s} {t['type']:9s} {t['ccy']:4s} {bp:16,.0f} {qv:16,.0f} {diff:12,.0f}  {note}")
        rows.append(["trade", t["id"], bp, qv, diff, note])
    OUT.mkdir(exist_ok=True)
    out = OUT / "validation_report.csv"
    with out.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["kind", "item", "browser", "quantlib", "difference", "note"])
        w.writerows(rows)
    print(f"\nLargest trade difference: {worst:.3f} bp of notional. Report written to {out.relative_to(HERE)}.")


if __name__ == "__main__":
    main()

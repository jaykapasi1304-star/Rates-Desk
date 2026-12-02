#!/usr/bin/env python3
"""US Treasury futures deliverable baskets and conversion factors, from official public pages.

Prices: TreasuryDirect FedInvest end-of-day prices (treasurydirect.gov/GA-FI/FedInvest).
Original terms: TreasuryDirect securities search (TA_WS).
Deliverable grades and the conversion-factor formula: CME Group, "Calculating U.S. Treasury
Futures Conversion Factors" and the CBOT rulebook chapters for each contract.

Run: python3 ustbasis.py            -> compact JSON on stdout (page and database format)
     python3 ustbasis.py selftest   -> checks the conversion-factor formula against CME's worked examples
Standard library only.
"""
import datetime as dt, json, re, sys, urllib.request, html

UA = {'User-Agent': 'Mozilla/5.0 (Rates Desk personal research; official public data)'}
FEDINVEST = 'https://www.treasurydirect.gov/GA-FI/FedInvest/todaySecurityPriceDetail'
TD = 'https://www.treasurydirect.gov/TA_WS/securities/search?format=json&type={t}&dateFieldName=issueDate&startDate={s}&endDate={e}'

# code, name, face, rule. Months are measured from the first day of the delivery month (FDM) unless noted.
CONTRACTS = [
    ('ZT', '2-Year T-Note', 200000, dict(kind='Note', lo=21, hi_ldm=24, orig_max=63, q=False)),
    ('Z3N', '3-Year T-Note', 200000, dict(kind='Note', lo=33, hi_ldm=36, orig_max=84, q=False)),
    ('ZF', '5-Year T-Note', 100000, dict(kind='Note', lo=50, orig_max=63, q=False)),
    ('ZN', '10-Year T-Note', 100000, dict(kind='Note', lo=78, hi=96, q=True)),
    ('TN', 'Ultra 10-Year T-Note', 100000, dict(kind='Note', lo=113, hi=120, orig_eq=120, q=True)),
    ('TWE', '20-Year T-Bond', 100000, dict(kind='Bond', lo=230, hi=239, q=True)),
    ('ZB', 'T-Bond', 100000, dict(kind='Bond', lo=180, hi_lt=300, q=True)),
    ('UB', 'Ultra T-Bond', 100000, dict(kind='Bond', lo=300, q=True)),
]


def get(url, timeout=60):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read().decode('utf-8', 'replace')


def add_months(d, m):
    y, mo = divmod(d.month - 1 + m, 12)
    y += d.year
    mo += 1
    last = (dt.date(y + (mo == 12), mo % 12 + 1, 1) - dt.timedelta(days=1)).day
    return dt.date(y, mo, min(d.day, last))


def months_between(a, b):  # whole months from a to b
    m = (b.year - a.year) * 12 + (b.month - a.month)
    if b.day < a.day:
        m -= 1
    return m


def cf(coupon_pct, fdm, mat, quarterly):
    """CME conversion factor: factor = a*((coupon/2)+c+d) - b, rounded to 4 dp."""
    cpn = round(coupon_pct * 8 + 1e-9) / 8 / 100  # nearest 1/8 of 1%
    months = months_between(fdm, mat)
    n, z = divmod(months, 12)
    if quarterly:
        z = z // 3 * 3
    v = z if z < 7 else (3 if quarterly else z - 6)
    a = 1 / 1.03 ** (v / 6)
    b = (cpn / 2) * (6 - v) / 6
    c = 1 / 1.03 ** (2 * n) if z < 7 else 1 / 1.03 ** (2 * n + 1)
    d = (cpn / 0.06) * (1 - c)
    return round(a * (cpn / 2 + c + d) - b + 1e-12, 4)


def selftest():
    # CME worked examples (coupon, years n, months z, contract rounded by month): 0.9229 and 0.8747
    fdm = dt.date(2020, 3, 1)
    r1 = cf(1.5, fdm, add_months(fdm, 12 + 10), False)
    r2 = cf(1.125, fdm, add_months(fdm, 24 + 10), False)
    ok = r1 == 0.9229 and r2 == 0.8747
    print(json.dumps({'cf_1.5pct_1y10m': r1, 'expect': 0.9229, 'cf_1.125pct_2y10m': r2, 'expect2': 0.8747, 'ok': ok}))
    return ok


def fedinvest():
    t = get(FEDINVEST)
    m = re.search(r'Prices For:\s*([A-Za-z]+ \d{1,2}, \d{4})', t)
    pdate = dt.datetime.strptime(m.group(1), '%B %d, %Y').date() if m else None
    px = {}
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', t, re.S):
        tds = [html.unescape(re.sub('<[^>]+>', '', x)).strip() for x in re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)]
        if len(tds) < 8 or tds[1] not in ('MARKET BASED NOTE', 'MARKET BASED BOND'):
            continue
        try:
            rate = float(tds[2].rstrip('%'))
            mat = dt.datetime.strptime(tds[3], '%m/%d/%Y').date()
            buy, sell, eod = (float(x or 0) for x in tds[5:8])
        except ValueError:
            continue
        p = eod or ((buy + sell) / 2 if buy and sell else 0)
        if p > 0:
            px[tds[0]] = (rate, mat, round(p, 6), 'Note' if 'NOTE' in tds[1] else 'Bond')
    return pdate, px


def originals(today):
    out = {}
    for t, start in (('Note', today.year - 11), ('Bond', today.year - 31)):
        js = json.loads(get(TD.format(t=t, s=f'{start}-01-01', e=f'{today.year + 1}-12-31'), timeout=90))
        for s in js:
            term = s.get('originalSecurityTerm') or s.get('securityTerm') or ''
            m = re.match(r'(\d+)-Year(?:\s+(\d+)-Month)?', term)
            if not m:
                continue
            months = int(m.group(1)) * 12 + int(m.group(2) or 0)
            cus = s.get('cusip')
            if cus and (cus not in out or s.get('reopening') == 'No'):
                out[cus] = months
    return out


def quarter_months(today, k=2):
    out, y, m = [], today.year, today.month
    while len(out) < k:
        m += 1
        if m > 12:
            m, y = 1, y + 1
        if m in (3, 6, 9, 12) and dt.date(y, m, 1) > today:
            out.append(dt.date(y, m, 1))
    return out


def main():
    if len(sys.argv) > 1 and sys.argv[1] == 'selftest':
        sys.exit(0 if selftest() else 1)
    today = dt.date.today()
    err = []
    pdate, px = fedinvest()
    if len(px) < 100:
        err.append(f'FedInvest returned only {len(px)} note and bond prices')
    try:
        orig = originals(today)
    except Exception as e:  # keep going: rules that need original terms are skipped
        orig, err = {}, err + [f'TreasuryDirect securities search failed: {e}']
    contracts, chk = [], {}
    for code, name, face, r in CONTRACTS:
        months = []
        for fdm in quarter_months(today):
            ldm = add_months(fdm, 1) - dt.timedelta(days=1)
            bas = []
            for cus, (rate, mat, p, kind) in px.items():
                if kind != r['kind'] or mat < add_months(fdm, r['lo']):
                    continue
                if 'hi' in r and mat > add_months(fdm, r['hi']):
                    continue
                if 'hi_lt' in r and mat >= add_months(fdm, r['hi_lt']):
                    continue
                if 'hi_ldm' in r and mat > add_months(ldm, r['hi_ldm']):
                    continue
                if 'orig_max' in r or 'orig_eq' in r:
                    o = orig.get(cus)
                    if o is None or ('orig_max' in r and o > r['orig_max']) or ('orig_eq' in r and o != r['orig_eq']):
                        continue
                bas.append(cus)
                chk[f'{code}|{fdm:%Y-%m}|{cus}'] = cf(rate, fdm, mat, r['q'])
            months.append((fdm.strftime('%Y-%m'), bas))
        contracts.append((code, name, face, r['q'], months))
    used = sorted({c for x in contracts for _, b in x[4] for c in b}, key=lambda c: (px[c][1], c))
    pos = {c: i for i, c in enumerate(used)}
    sec = [[c, px[c][0], px[c][1].isoformat(), px[c][2]] for c in used]
    cons = [{'code': code, 'name': name, 'face': face, 'q': 1 if q else 0, 'months': [{'m': m, 'i': sorted(pos[c] for c in b)} for m, b in months]} for code, name, face, q, months in contracts]
    ck = sum(round(x[1] * 1e3) + round(x[3] * 1e6) for x in sec) + sum(sum(m['i']) for c in cons for m in c['months'])  # exact integers: no rounding ties
    out = {'v': 1, 'kind': 'ustb', 'at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'), 'pxDate': pdate.isoformat() if pdate else None,
           'src': 'TreasuryDirect FedInvest end-of-day prices; deliverable grades and conversion factors per CME Group rules',
           'sec': sec, 'contracts': cons, 'err': err, 'ck': ck}
    if len(sys.argv) > 1 and sys.argv[1] == 'check':
        out['cfcheck'] = chk
    print(json.dumps(out, separators=(',', ':')))


if __name__ == '__main__':
    main()

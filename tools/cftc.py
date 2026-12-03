# Positioning in US rates futures from the CFTC's Commitments of Traders, Traders in Financial Futures (futures only).
# Public data from the CFTC's public reporting API (no key). Prints JSON: weekly net positions (long minus short, in
# contracts) for dealers, asset managers, leveraged funds, other reportables and non-reportables, about three years.
# Usage: python3 tools/cftc.py            (print the data file)
#        python3 tools/cftc.py selftest   (check the parsing and the summary on built-in rows)
#        python3 tools/cftc.py summary FILE (latest positions, weekly change and 52-week standing, for prompts)
import datetime as dt, json, statistics, sys, urllib.parse, urllib.request

API = 'https://publicreporting.cftc.gov/resource/gpe5-46if.json'
CONTRACTS = [('042601', 'ZT', 'UST 2Y note'), ('044601', 'ZF', 'UST 5Y note'), ('043602', 'ZN', 'UST 10Y note'), ('043607', 'TN', 'Ultra 10Y note'),
             ('020601', 'ZB', 'UST bond'), ('020604', 'UB', 'Ultra bond'), ('134741', 'SR3', 'SOFR 3M'), ('045601', 'ZQ', 'Fed funds 30-day')]
COLS = ['date', 'oi', 'dealer', 'assetMgr', 'levFunds', 'other', 'nonRept']
FIELDS = ['open_interest_all', 'dealer_positions_long_all', 'dealer_positions_short_all', 'asset_mgr_positions_long', 'asset_mgr_positions_short',
          'lev_money_positions_long', 'lev_money_positions_short', 'other_rept_positions_long', 'other_rept_positions_short',
          'nonrept_positions_long_all', 'nonrept_positions_short_all']


def row(x):
    n = lambda k: int(float(x.get(k) or 0))
    return [str(x['report_date_as_yyyy_mm_dd'])[:10], n('open_interest_all'), n('dealer_positions_long_all') - n('dealer_positions_short_all'),
            n('asset_mgr_positions_long') - n('asset_mgr_positions_short'), n('lev_money_positions_long') - n('lev_money_positions_short'),
            n('other_rept_positions_long') - n('other_rept_positions_short'), n('nonrept_positions_long_all') - n('nonrept_positions_short_all')]


def fetch(code, weeks=160):
    q = {'$select': 'report_date_as_yyyy_mm_dd,' + ','.join(FIELDS), '$where': f"cftc_contract_market_code='{code}'",
         '$order': 'report_date_as_yyyy_mm_dd DESC', '$limit': str(weeks)}
    req = urllib.request.Request(API + '?' + urllib.parse.urlencode(q), headers={'User-Agent': 'RatesDesk/1.0 (personal research)', 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return sorted(row(x) for x in json.loads(r.read().decode('utf-8')))


def build():
    cs, err = [], []
    for code, sym, name in CONTRACTS:
        try:
            rows = fetch(code)
            if rows:
                cs.append({'code': code, 'sym': sym, 'name': name, 'rows': rows})
        except Exception as e:  # one contract failing keeps the others
            err.append(f'{sym}: {str(e)[:120]}')
    if not cs:
        raise SystemExit('no CFTC data: ' + '; '.join(err))
    vals = [v for c in cs for r in c['rows'] for v in r[1:]]
    return {'v': 1, 'kind': 'cftc', 'source': 'CFTC Commitments of Traders: Traders in Financial Futures, futures only (publicreporting.cftc.gov)',
            'asOf': max(c['rows'][-1][0] for c in cs), 'at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'cols': COLS,
            'contracts': cs, 'err': err, 'ck': {'s': sum(vals), 'n': len(vals)}}


def summary(doc):
    """Latest net positions, the weekly change and where they sit in the last 52 weeks, for prompts."""
    out = []
    for c in doc.get('contracts', []):
        rows = c['rows']
        if len(rows) < 2:
            continue
        last, prev, yr = rows[-1], rows[-2], rows[-52:]
        g = {}
        for j, k in ((3, 'assetMgr'), (4, 'levFunds'), (2, 'dealer')):
            h = [r[j] for r in yr]
            sd = statistics.pstdev(h) if len(h) > 2 else 0
            g[k] = {'net': last[j], 'ch1w': last[j] - prev[j], 'z52w': round((last[j] - statistics.mean(h)) / sd, 2) if sd else None,
                    'pct52w': round(100 * sum(1 for v in h if v <= last[j]) / len(h))}
        out.append({'sym': c['sym'], 'name': c['name'], 'date': last[0], 'openInterest': last[1], **g})
    return {'asOf': doc.get('asOf'), 'source': doc.get('source'), 'unit': 'contracts, long minus short', 'contracts': out}


def selftest():
    x = {'report_date_as_yyyy_mm_dd': '2026-11-24T00:00:00.000', 'open_interest_all': '6595402', 'dealer_positions_long_all': '145085', 'dealer_positions_short_all': '774130',
         'asset_mgr_positions_long': '4111678', 'asset_mgr_positions_short': '778586', 'lev_money_positions_long': '543465', 'lev_money_positions_short': '3110381',
         'other_rept_positions_long': '10', 'other_rept_positions_short': '4', 'nonrept_positions_long_all': '7', 'nonrept_positions_short_all': '9'}
    r = row(x)
    assert r == ['2026-11-24', 6595402, -629045, 3333092, -2566916, 6, -2], r
    rows = [[f'2026-{1 + i // 4:02d}-{1 + (i % 4) * 7:02d}', 100, 0, 1000 + 10 * i, -500 - 5 * i, 0, 0] for i in range(40)]
    s = summary({'asOf': rows[-1][0], 'contracts': [{'sym': 'ZN', 'name': 'UST 10Y note', 'rows': rows}]})
    z = s['contracts'][0]
    assert z['assetMgr']['net'] == 1390 and z['assetMgr']['ch1w'] == 10 and z['assetMgr']['pct52w'] == 100 and z['levFunds']['ch1w'] == -5, z
    print('cftc selftest ok')


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'selftest':
        selftest()
    elif len(sys.argv) > 2 and sys.argv[1] == 'summary':  # python3 tools/cftc.py summary data/cftc.json
        with open(sys.argv[2], encoding='utf-8') as f:
            print(json.dumps(summary(json.load(f)), separators=(',', ':')))
    else:
        print(json.dumps(build(), separators=(',', ':')))

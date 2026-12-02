#!/usr/bin/env python3
"""Independent overnight revaluation of the Rates Desk book with ORE, the Open Source Risk Engine.

Input : the book-of-record file the page exports at the end-of-day close (JSON, kind "bor").
Output: JSON on stdout (kind "orv"): ORE's value and DV01 for every trade it covers, the trades it
        does not cover yet (with the reason), and full-revaluation stress results for the whole book.

ORE (https://github.com/OpenSourceRisk/Engine, modified BSD licence) builds its own OIS curves from the
desk's par quotes, prices each trade with QuantLib/QuantExt, and is run again with the quotes shocked
(+1 bp for DV01; +/-100 bp, steepener, flattener for stress), so every number is a full repricing.

Run:  pip install open-source-risk-engine
      python3 ore_reval.py bor.json > orv.json
"""
import csv, datetime as dt, json, os, shutil, sys, tempfile

CC = {  # ORE names for the desk's overnight markets
    'USD': dict(idx='USD-SOFR', cal='US-GOV', fix='SOFR'),
    'EUR': dict(idx='EUR-ESTER', cal='TARGET', fix='ESTR'),
    'GBP': dict(idx='GBP-SONIA', cal='UK', fix='SONIA'),
    'INR': dict(idx='INR-MIBOR', cal='IN', fix='MIBOR', custom=True),
}
TERM = {'E1M': 'EUR-EURIBOR-1M', 'E3M': 'EUR-EURIBOR-3M', 'E6M': 'EUR-EURIBOR-6M'}  # desk term indices ORE knows by name
FREQ = {12: 'Annual', 6: 'Semiannual', 3: 'Quarterly', 1: 'Monthly'}
DC = {'ACT/360': 'A360', 'ACT/365F': 'A365F', 'ACT/365': 'A365F', '30/360': '30/360', 'ACT/ACT': 'ActActISDA', 'ACT/ACT ICMA': 'ActActISMA'}
SCEN = [('base', None), ('up1', lambda y: 1.0), ('par+100', lambda y: 100.0), ('par-100', lambda y: -100.0),
        ('steepener', lambda y: -25.0 + 50.0 * min(max((y - 2.0) / 28.0, 0.0), 1.0)),
        ('flattener', lambda y: 25.0 - 50.0 * min(max((y - 2.0) / 28.0, 0.0), 1.0))]


def years(t):
    t = t.upper()
    if t == 'ON':
        return 1 / 365
    n, u = float(t[:-1]), t[-1]
    return n / 12 if u == 'M' else n / 52 if u == 'W' else n


def ck_of(b):
    s = sum(round(q[2] * 1e6) for m in b['mk'].values() for q in m['q'])
    s += sum(round(abs(t.get('n', 0)) / 1000) + round(t.get('k', 0) * 1e6) for t in b['tr'])
    return s + len(b['tr'])


def d8(iso):
    return iso.replace('-', '')


def conventions(b):
    x = ['<?xml version="1.0"?>', '<Conventions>']
    for c, m in b['mk'].items():
        if c not in CC:
            continue
        k = CC[c]
        if k.get('custom'):
            x.append(f'<OvernightIndex><Id>{k["idx"]}</Id><FixingCalendar>{k["cal"]}</FixingCalendar><DayCounter>{DC.get(m["dc"], "A365F")}</DayCounter><SettlementDays>0</SettlementDays></OvernightIndex>')
        x += [f'<Deposit><Id>{c}-ON</Id><IndexBased>true</IndexBased><Index>{k["idx"]}</Index></Deposit>',
              f'<OIS><Id>{c}-OIS</Id><SpotLag>{m["sl"]}</SpotLag><Index>{k["idx"]}</Index><FixedDayCounter>{DC.get(m["dc"], "A360")}</FixedDayCounter>'
              f'<PaymentLag>{m["pl"]}</PaymentLag><EOM>false</EOM><FixedFrequency>{FREQ.get(m.get("fm", 12), "Annual")}</FixedFrequency><FixedConvention>MF</FixedConvention>'
              f'<FixedPaymentConvention>MF</FixedPaymentConvention><Rule>Backward</Rule><PaymentCalendar>{k["cal"]}</PaymentCalendar></OIS>',
              f'<SwapIndex><Id>{c}-CMS-1Y</Id><Conventions>{c}-OIS</Conventions></SwapIndex>',
              f'<SwapIndex><Id>{c}-CMS-30Y</Id><Conventions>{c}-OIS</Conventions></SwapIndex>']
        for key, tc in terms(m):
            ix = TERM[key]
            # index-based deposits name the index family; ORE appends the deposit term (EUR-EURIBOR + 6M)
            x += [f'<Deposit><Id>{c}-{key}-DEP</Id><IndexBased>true</IndexBased><Index>{ix.rsplit("-", 1)[0]}</Index></Deposit>', f'<FRA><Id>{c}-{key}-FRA</Id><Index>{ix}</Index></FRA>',
                  f'<Swap><Id>{c}-{key}-SWAP</Id><FixedCalendar>{k["cal"]}</FixedCalendar><FixedFrequency>{FREQ.get(tc["fm"], "Annual")}</FixedFrequency>'
                  f'<FixedConvention>MF</FixedConvention><FixedDayCounter>{DC.get(tc["fdc"], "30/360")}</FixedDayCounter><Index>{ix}</Index></Swap>']
    return '\n'.join(x + ['</Conventions>'])


def terms(m):
    return [(key, tc) for key, tc in (m.get('terms') or {}).items() if key in TERM]


def tq(c, tc, q):  # ORE quote name for a term-curve quote
    ty, ten = q[0], str(q[1]).upper()
    if ty == 'depo':
        return f'MM/RATE/{c}/{tc["sl"]}D/{ten}'
    if ty == 'fra':
        a, z = (int(v) for v in ten.split('X'))
        return f'FRA/RATE/{c}/{a}M/{z - a}M'
    return f'IR_SWAP/RATE/{c}/{tc["sl"]}D/{tc["im"]}M/{ten}'


def curveconfig(b, vols):
    x = ['<?xml version="1.0"?>', '<CurveConfiguration>', '<YieldCurves>']
    for c, m in b['mk'].items():
        if c not in CC:
            continue
        sl = f'{m["sl"]}D'
        dep = [q for q in m['q'] if q[0] == 'depo' and q[1].upper() == 'ON']
        ois = [q for q in m['q'] if q[0] == 'ois']
        seg = ''
        if dep:
            seg += f'<Simple><Type>Deposit</Type><Quotes><Quote>MM/RATE/{c}/0D/1D</Quote></Quotes><Conventions>{c}-ON</Conventions></Simple>'
        seg += '<Simple><Type>OIS</Type><Quotes>' + ''.join(f'<Quote>IR_SWAP/RATE/{c}/{sl}/1D/{q[1]}</Quote>' for q in ois) + f'</Quotes><Conventions>{c}-OIS</Conventions></Simple>'
        x.append(f'<YieldCurve><CurveId>{c}-OIS</CurveId><CurveDescription>{c} overnight curve from the desk par quotes</CurveDescription><Currency>{c}</Currency>'
                 f'<DiscountCurve>{c}-OIS</DiscountCurve><Segments>{seg}</Segments><InterpolationVariable>Discount</InterpolationVariable>'
                 f'<InterpolationMethod>LogLinear</InterpolationMethod><YieldCurveDayCounter>A365</YieldCurveDayCounter><Tolerance>0.000000000001</Tolerance><Extrapolation>true</Extrapolation></YieldCurve>')
        for key, tc in terms(m):
            seg = ''.join(f'<Simple><Type>{ty}</Type><Quotes>' + ''.join(f'<Quote>{tq(c, tc, q)}</Quote>' for q in tc['q'] if q[0] == qt) + f'</Quotes><Conventions>{c}-{key}-{cv}</Conventions></Simple>'
                          for qt, ty, cv in (('depo', 'Deposit', 'DEP'), ('fra', 'FRA', 'FRA'), ('irs', 'Swap', 'SWAP')) if any(q[0] == qt for q in tc['q']))
            x.append(f'<YieldCurve><CurveId>{c}-{key}</CurveId><CurveDescription>{TERM[key]} projection curve from the desk quotes</CurveDescription><Currency>{c}</Currency>'
                     f'<DiscountCurve>{c}-OIS</DiscountCurve><Segments>{seg}</Segments><InterpolationVariable>Discount</InterpolationVariable>'
                     f'<InterpolationMethod>LogLinear</InterpolationMethod><YieldCurveDayCounter>A365</YieldCurveDayCounter><Tolerance>0.000000000001</Tolerance><Extrapolation>true</Extrapolation></YieldCurve>')
        if m.get('govt'):
            q = ''.join(f'<Quote>DISCOUNT/RATE/{c}/{c}-GOVT/{d8(d)}</Quote>' for d, _ in m['govt']['d0'])
            x.append(f'<YieldCurve><CurveId>{c}-GOVT</CurveId><CurveDescription>desk government curve as discount factors</CurveDescription><Currency>{c}</Currency>'
                     f'<DiscountCurve>{c}-GOVT</DiscountCurve><Segments><Direct><Type>Discount</Type><Quotes>{q}</Quotes></Direct></Segments><InterpolationVariable>Discount</InterpolationVariable>'
                     f'<InterpolationMethod>LogLinear</InterpolationMethod><YieldCurveDayCounter>A365</YieldCurveDayCounter><Extrapolation>true</Extrapolation></YieldCurve>')
    x.append('</YieldCurves>')
    if vols:
        x.append('<SwaptionVolatilities>')
        for c in vols:
            v = b['mk'][c]['vol']
            x.append(f'<SwaptionVolatility><CurveId>{c}_SW_N</CurveId><CurveDescription>{c} ATM normal vols from the desk cube</CurveDescription><Dimension>ATM</Dimension>'
                     f'<VolatilityType>Normal</VolatilityType><Extrapolation>Flat</Extrapolation><DayCounter>A365F</DayCounter><Calendar>{CC[c]["cal"]}</Calendar>'
                     f'<BusinessDayConvention>Following</BusinessDayConvention><OptionTenors>{",".join(v["e"])}</OptionTenors><SwapTenors>{",".join(v["t"])}</SwapTenors>'
                     f'<ShortSwapIndexBase>{c}-CMS-1Y</ShortSwapIndexBase><SwapIndexBase>{c}-CMS-30Y</SwapIndexBase></SwaptionVolatility>')
        x.append('</SwaptionVolatilities>')
    return '\n'.join(x + ['</CurveConfiguration>'])


def todaysmarket(b, vols):
    cs = [c for c in b['mk'] if c in CC]
    x = ['<?xml version="1.0"?>', '<TodaysMarket>', '<DiscountingCurves id="default">']
    x += [f'<DiscountingCurve currency="{c}">Yield/{c}/{c}-OIS</DiscountingCurve>' for c in cs]
    x += ['</DiscountingCurves>', '<IndexForwardingCurves id="default">']
    x += [f'<Index name="{CC[c]["idx"]}">Yield/{c}/{c}-OIS</Index>' for c in cs]
    x += [f'<Index name="{TERM[key]}">Yield/{c}/{c}-{key}</Index>' for c in cs for key, _ in terms(b['mk'][c])]
    x += ['</IndexForwardingCurves>']
    gv = [c for c in cs if b['mk'][c].get('govt')]
    if gv:
        x += ['<YieldCurves id="default">'] + [f'<YieldCurve name="{c}-GOVT">Yield/{c}/{c}-GOVT</YieldCurve>' for c in gv] + ['</YieldCurves>']
    x += ['<FxSpots id="default">']
    x += [f'<FxSpot pair="{c}USD">FX/{c}/USD</FxSpot>' for c in cs if c != 'USD']
    x.append('</FxSpots>')
    if vols:
        x += ['<SwapIndexCurves id="default">'] + [f'<SwapIndex name="{c}-CMS-{t}"><Discounting>{CC[c]["idx"]}</Discounting></SwapIndex>' for c in vols for t in ('1Y', '30Y')] + ['</SwapIndexCurves>']
        # keyed by currency and by overnight index: ORE looks swaption vols and swap index bases up under the trade's float index
        x += ['<SwaptionVolatilities id="default">'] + [f'<SwaptionVolatility key="{k}">SwaptionVolatility/{c}/{c}_SW_N</SwaptionVolatility>' for c in vols for k in (c, CC[c]['idx'])] + ['</SwaptionVolatilities>']
    return '\n'.join(x + ['</TodaysMarket>'])


PRICING = '''<?xml version="1.0"?>
<PricingEngines>
<Product type="Swap"><Model>DiscountedCashflows</Model><ModelParameters/><Engine>DiscountingSwapEngine</Engine><EngineParameters/></Product>
<Product type="EuropeanSwaption"><Model>BlackBachelier</Model><ModelParameters/><Engine>BlackBachelierSwaptionEngine</Engine><EngineParameters/></Product>
<Product type="BermudanSwaption"><Model>LGM</Model><ModelParameters><Parameter name="Calibration">Bootstrap</Parameter><Parameter name="CalibrationStrategy">CoterminalATM</Parameter><Parameter name="Reversion">0.03</Parameter><Parameter name="ReversionType">HullWhite</Parameter><Parameter name="Volatility">0.01</Parameter><Parameter name="VolatilityType">Hagan</Parameter><Parameter name="Tolerance">0.0001</Parameter></ModelParameters><Engine>Grid</Engine><EngineParameters><Parameter name="sy">3.0</Parameter><Parameter name="ny">10</Parameter><Parameter name="sx">3.0</Parameter><Parameter name="nx">10</Parameter></EngineParameters></Product>
<Product type="Bond"><Model>DiscountedCashflows</Model><ModelParameters/><Engine>DiscountingRiskyBondEngine</Engine><EngineParameters><Parameter name="TimestepPeriod">3M</Parameter></EngineParameters></Product>
</PricingEngines>'''


def leg(kind, payer, c, n, s, e, b, rate=None, spread=0.0, tenor=None):
    m, k = b['mk'][c], CC[c]
    sched = (f'<ScheduleData><Rules><StartDate>{d8(s)}</StartDate><EndDate>{d8(e)}</EndDate><Tenor>{tenor or str(m.get("fm", 12)) + "M"}</Tenor><Calendar>{k["cal"]}</Calendar>'
             f'<Convention>MF</Convention><TermConvention>MF</TermConvention><Rule>Backward</Rule></Rules></ScheduleData>')
    head = (f'<LegData><LegType>{kind}</LegType><Payer>{str(payer).lower()}</Payer><Currency>{c}</Currency><Notionals><Notional>{n:.2f}</Notional></Notionals>'
            f'<DayCounter>{DC.get(m["dc"], "A360")}</DayCounter><PaymentConvention>MF</PaymentConvention><PaymentLag>{m["pl"]}</PaymentLag>{sched}')
    if kind == 'Fixed':
        return head + f'<FixedLegData><Rates><Rate>{rate:.10f}</Rate></Rates></FixedLegData></LegData>'
    return head + (f'<FloatingLegData><Index>{k["idx"]}</Index><Spreads><Spread>{spread:.10f}</Spread></Spreads><IsInArrears>true</IsInArrears>'
                   f'<FixingDays>0</FixingDays></FloatingLegData></LegData>')


def tleg(kind, payer, t, b, rate=None, spread=0.0):  # leg of a term-rate (EURIBOR) swap
    c, tc = t['c'], b['mk'][t['c']]['terms'][t['ix']]
    cal = CC[c]['cal']
    ten, dcv = (f'{tc["fm"]}M', DC.get(tc['fdc'], '30/360')) if kind == 'Fixed' else (f'{tc["im"]}M', DC.get(tc['idc'], 'A360'))
    head = (f'<LegData><LegType>{kind}</LegType><Payer>{str(payer).lower()}</Payer><Currency>{c}</Currency><Notionals><Notional>{t["n"]:.2f}</Notional></Notionals>'
            f'<DayCounter>{dcv}</DayCounter><PaymentConvention>MF</PaymentConvention><ScheduleData><Rules><StartDate>{d8(t["s"])}</StartDate><EndDate>{d8(t["e"])}</EndDate>'
            f'<Tenor>{ten}</Tenor><Calendar>{cal}</Calendar><Convention>MF</Convention><TermConvention>MF</TermConvention><Rule>Backward</Rule></Rules></ScheduleData>')
    if kind == 'Fixed':
        return head + f'<FixedLegData><Rates><Rate>{rate:.10f}</Rate></Rates></FixedLegData></LegData>'
    return head + (f'<FloatingLegData><Index>{TERM[t["ix"]]}</Index><Spreads><Spread>{spread:.10f}</Spread></Spreads><IsInArrears>false</IsInArrears>'
                   f'<FixingDays>{tc["sl"]}</FixingDays></FloatingLegData></LegData>')


def portfolio(b, skip):
    x = ['<?xml version="1.0"?>', '<Portfolio>']
    env = '<Envelope><CounterParty>CPTY</CounterParty><NettingSetId>CPTY</NettingSetId><AdditionalFields/></Envelope>'
    for t in b['tr']:
        c = t['c']
        if c not in CC or t['id'] in skip:
            continue
        if t['ty'] == 'swap' and t.get('ix'):
            fx = tleg('Fixed', t['pf'], t, b, rate=t['k'] / 100)
            fl = tleg('Floating', not t['pf'], t, b, spread=t.get('sp', 0) / 1e4)
            x.append(f'<Trade id="{t["id"]}"><TradeType>Swap</TradeType>{env}<SwapData>{fx}{fl}</SwapData></Trade>')
        elif t['ty'] == 'bond':
            cal = CC[c]['cal']
            lg = (f'<LegData><LegType>Fixed</LegType><Payer>{str(t["n"] < 0).lower()}</Payer><Currency>{c}</Currency><Notionals><Notional>{abs(t["n"]):.2f}</Notional></Notionals>'
                  f'<DayCounter>{DC.get(t["dc"], "ActActISMA")}</DayCounter><PaymentConvention>F</PaymentConvention><ScheduleData><Rules><StartDate>{d8(t["s"])}</StartDate>'
                  f'<EndDate>{d8(t["e"])}</EndDate><Tenor>{t["m"]}M</Tenor><Calendar>{cal}</Calendar><Convention>Unadjusted</Convention><TermConvention>Unadjusted</TermConvention>'
                  f'<Rule>Backward</Rule></Rules></ScheduleData><FixedLegData><Rates><Rate>{t["cpn"] / 100:.10f}</Rate></Rates></FixedLegData></LegData>')
            x.append(f'<Trade id="{t["id"]}"><TradeType>Bond</TradeType>{env}<BondData><IssuerId>{c}-GOVT</IssuerId><CreditCurveId/><SecurityId>{t["id"]}</SecurityId>'
                     f'<ReferenceCurveId>{c}-GOVT</ReferenceCurveId><SettlementDays>{t["sd"]}</SettlementDays><Calendar>{cal}</Calendar><IssueDate>{d8(t["s"])}</IssueDate>{lg}</BondData></Trade>')
        elif t['ty'] == 'swap':
            fx = leg('Fixed', t['pf'], c, t['n'], t['s'], t['e'], b, rate=t['k'] / 100)
            fl = leg('Floating', not t['pf'], c, t['n'], t['s'], t['e'], b, spread=t.get('sp', 0) / 1e4)
            x.append(f'<Trade id="{t["id"]}"><TradeType>Swap</TradeType>{env}<SwapData>{fx}{fl}</SwapData></Trade>')
        elif t['ty'] == 'fut':
            p = t['e'] and t['s']
            m = max(1, round((dt.date.fromisoformat(t['e']) - dt.date.fromisoformat(t['s'])).days / 30.4))
            fx = leg('Fixed', t['pf'], c, t['n'], t['s'], t['e'], b, rate=t['k'] / 100, tenor=f'{m}M')
            fl = leg('Floating', not t['pf'], c, t['n'], t['s'], t['e'], b, tenor=f'{m}M')
            x.append(f'<Trade id="{t["id"]}"><TradeType>Swap</TradeType>{env}<SwapData>{fx}{fl}</SwapData></Trade>')
        elif t['ty'] == 'bermudan':
            fx = leg('Fixed', t['pf'], c, t['n'], t['s'], t['e'], b, rate=t['k'] / 100)
            fl = leg('Floating', not t['pf'], c, t['n'], t['s'], t['e'], b)
            od = (f'<OptionData><LongShort>{"Long" if t["lg"] else "Short"}</LongShort><OptionType>Call</OptionType><Style>Bermudan</Style>'
                  f'<Settlement>Physical</Settlement><PayOffAtExpiry>false</PayOffAtExpiry><ExerciseDates>{"".join(f"<ExerciseDate>{d8(d)}</ExerciseDate>" for d in t["xs"])}</ExerciseDates></OptionData>')
            x.append(f'<Trade id="{t["id"]}"><TradeType>Swaption</TradeType>{env}<SwaptionData>{od}{fx}{fl}</SwaptionData></Trade>')
        elif t['ty'] == 'swaption':
            fx = leg('Fixed', t['pf'], c, t['n'], t['s'], t['e'], b, rate=t['k'] / 100)
            fl = leg('Floating', not t['pf'], c, t['n'], t['s'], t['e'], b)
            od = (f'<OptionData><LongShort>{"Long" if t["lg"] else "Short"}</LongShort><OptionType>Call</OptionType><Style>European</Style>'
                  f'<Settlement>Physical</Settlement><PayOffAtExpiry>false</PayOffAtExpiry><ExerciseDates><ExerciseDate>{d8(t["x"])}</ExerciseDate></ExerciseDates></OptionData>')
            x.append(f'<Trade id="{t["id"]}"><TradeType>Swaption</TradeType>{env}<SwaptionData>{od}{fx}{fl}</SwaptionData></Trade>')
    return '\n'.join(x + ['</Portfolio>'])


def market_lines(b, shift, vols, dv01=False):
    a, out = d8(b['asOf']), []
    for c, m in b['mk'].items():
        if c not in CC:
            continue
        for key, tc in terms(m):
            for q in tc['q']:
                out.append(f'{a} {tq(c, tc, q)} {(q[2] + (0.01 if dv01 else 0.0)) / 100:.10f}')
        if m.get('govt'):
            for d, df in m['govt']['d1' if dv01 else 'd0']:
                out.append(f'{a} DISCOUNT/RATE/{c}/{c}-GOVT/{d8(d)} {df:.12f}')
        sl = f'{m["sl"]}D'
        for ty, ten, r in m['q']:
            bump = shift(years(ten)) if shift else 0.0
            v = (r + bump / 100) / 100
            if ty == 'depo' and ten.upper() == 'ON':
                out.append(f'{a} MM/RATE/{c}/0D/1D {v:.10f}')
            elif ty == 'ois':
                out.append(f'{a} IR_SWAP/RATE/{c}/{sl}/1D/{ten} {v:.10f}')
        if c != 'USD':
            out.append(f'{a} FX/RATE/{c}/USD {1 / m["fx"]:.10f}')
    for c in vols:
        v = b['mk'][c]['vol']
        for i, e in enumerate(v['e']):
            for j, t in enumerate(v['t']):
                out.append(f'{a} SWAPTION/RATE_NVOL/{c}/{e}/{t}/ATM {v["a"][i][j] / 1e4:.10f}')
    return '\n'.join(out) + '\n'


def fixing_lines(b):
    out = []
    for c, k in CC.items():
        for d, r in b.get('fix', {}).get(k['fix'], []):
            if d < b['asOf']:
                out.append(f'{d8(d)} {k["idx"]} {r / 100:.10f}')
    for ix in set(TERM.values()):
        for d, r in b.get('fix', {}).get(ix, []):
            if d < b['asOf']:
                out.append(f'{d8(d)} {ix} {r / 100:.10f}')
    return '\n'.join(out) + '\n'


def ore_xml(b, inp, outp):
    return f'''<?xml version="1.0"?>
<ORE><Setup>
<Parameter name="asofDate">{b["asOf"]}</Parameter><Parameter name="inputPath">{inp}</Parameter><Parameter name="outputPath">{outp}</Parameter>
<Parameter name="logFile">log.txt</Parameter><Parameter name="logMask">7</Parameter>
<Parameter name="marketDataFile">market.txt</Parameter><Parameter name="fixingDataFile">fixings.txt</Parameter><Parameter name="implyTodaysFixings">Y</Parameter>
<Parameter name="curveConfigFile">curveconfig.xml</Parameter><Parameter name="conventionsFile">conventions.xml</Parameter>
<Parameter name="marketConfigFile">todaysmarket.xml</Parameter><Parameter name="pricingEnginesFile">pricingengine.xml</Parameter>
<Parameter name="portfolioFile">portfolio.xml</Parameter><Parameter name="observationModel">None</Parameter><Parameter name="continueOnError">true</Parameter>
</Setup><Markets><Parameter name="lgmcalibration">default</Parameter><Parameter name="fxcalibration">default</Parameter><Parameter name="pricing">default</Parameter><Parameter name="simulation">default</Parameter></Markets>
<Analytics><Analytic type="npv"><Parameter name="active">Y</Parameter><Parameter name="baseCurrency">USD</Parameter><Parameter name="outputFileName">npv.csv</Parameter></Analytic></Analytics></ORE>'''


def run_once(b, shift, vols, skip, work, dv01=False):
    import ORE
    inp, outp = os.path.join(work, 'in'), os.path.join(work, 'out')
    shutil.rmtree(outp, ignore_errors=True)
    os.makedirs(inp, exist_ok=True)
    os.makedirs(outp, exist_ok=True)
    files = {'conventions.xml': conventions(b), 'curveconfig.xml': curveconfig(b, vols), 'todaysmarket.xml': todaysmarket(b, vols),
             'pricingengine.xml': PRICING, 'portfolio.xml': portfolio(b, skip), 'market.txt': market_lines(b, shift, vols, dv01), 'fixings.txt': fixing_lines(b)}
    for k, v in files.items():
        with open(os.path.join(inp, k), 'w') as f:
            f.write(v)
    with open(os.path.join(work, 'ore.xml'), 'w') as f:
        f.write(ore_xml(b, inp, outp))
    p = ORE.Parameters()
    p.fromFile(os.path.join(work, 'ore.xml'))
    app = ORE.OREApp(p, False)
    app.run()
    res, path = {}, os.path.join(outp, 'npv.csv')
    if os.path.exists(path):
        with open(path) as f:
            for r in csv.DictReader(f):
                tid = r.get('#TradeId') or r.get('TradeId')
                try:
                    res[tid] = (float(r['NPV']), float(r['NPV(Base)']))
                except (KeyError, ValueError):
                    pass
    errs = []
    try:
        errs = [str(e) for e in app.getErrors()][:6]
    except Exception:
        pass
    return res, errs


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else '-'
    b = json.load(sys.stdin if src == '-' else open(src))
    if b.get('kind') != 'bor' or ck_of(b) != b.get('ck'):
        print(json.dumps({'v': 1, 'kind': 'orv', 'ok': False, 'err': ['book file checksum does not match: it was changed or copied incompletely']}))
        sys.exit(1)
    try:
        import ORE  # noqa: F401
        ver = 'ORE ' + getattr(ORE, '__version__', '') if hasattr(ORE, '__version__') else 'ORE (Python package open-source-risk-engine)'
    except ImportError:
        print(json.dumps({'v': 1, 'kind': 'orv', 'ok': False, 'err': ['ORE is not installed: pip install open-source-risk-engine']}))
        sys.exit(1)
    nc = [list(x) for x in b.get('nc', [])]
    vols = sorted({t['c'] for t in b['tr'] if t['ty'] in ('swaption', 'bermudan') and t['c'] in CC and b['mk'][t['c']].get('vol')})
    skip = set()
    for t in b['tr']:
        if t['c'] not in CC:
            nc.append([t['id'], f'{t["c"]} overnight index not set up in the ORE run yet'])
            skip.add(t['id'])
    work = tempfile.mkdtemp(prefix='orv_')
    runs, err = {}, []
    try:
        for name, sh in SCEN:
            r, e = run_once(b, sh, vols, skip, work, dv01=name == 'up1')
            runs[name] = r
            if name == 'base':
                err += e
    finally:
        shutil.rmtree(work, ignore_errors=True)
    base = runs.get('base', {})
    trades = []
    for t in b['tr']:
        if t['id'] in skip:
            continue
        if t['id'] not in base:
            nc.append([t['id'], 'ORE could not price it (see errors)'])
            continue
        v, vb = base[t['id']]
        up = runs.get('up1', {}).get(t['id'])
        trades.append([t['id'], round(v, 2), round(up[0] - v, 2) if up else None])
    stress = []
    tot = sum(x[1] for x in base.values())
    for name, _ in SCEN[2:]:
        r = runs.get(name, {})
        ids = [i for i in base if i in r]  # only trades ORE priced in both runs, so the desk can compare like with like
        if ids:
            stress.append([name, round(sum(r[i][1] - base[i][1] for i in ids), 2), ids])
    out = {'v': 1, 'kind': 'orv', 'ok': True, 'asOf': b['asOf'], 'borAt': b.get('at'), 'at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'engine': ver, 'base': 'USD', 'trades': trades, 'nc': nc, 'stress': stress, 'totalUSD': round(tot, 2), 'err': err}
    out['ck'] = sum(round(x[1] * 100) for x in trades) + len(trades) + len(nc)
    print(json.dumps(out, separators=(',', ':')))


if __name__ == '__main__':
    main()

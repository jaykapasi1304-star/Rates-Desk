import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':900}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        async def ev(js): return await pg.evaluate('s => __ev(s)', js)
        await pg.goto('http://127.0.0.1:8765/index_test.html'); await pg.wait_for_timeout(2600)
        chk = json.load(open('/home/claude/work/data/_cfcheck.json'))['cfcheck']
        bad = await ev("(() => { const chk = %s, o = BAS.M, bad = []; Object.entries(chk).forEach(([k, v]) => { const [code, m, cus] = k.split('|'); const c = o.contracts.find(x => x.code === code), s = o.sec.find(x => x[0] === cus); const [y, mo] = m.split('-').map(Number); const j = bCF(s[1], E.ymd(y, mo, 1), E.parseDate(s[2]), !!c.q); if (Math.abs(j - v) > 1e-9) bad.push([k, v, j]); }); return JSON.stringify({n: Object.keys(chk).length, bad: bad.slice(0, 5), nbad: bad.length}); })()" % json.dumps(chk))
        print('CF js vs python:', bad)
        await ev("go('basis')"); await pg.wait_for_timeout(700)
        print('kpi:', (await pg.inner_text('#bs-kpi')).replace('\n',' | '))
        theo = await ev("bCalc('ZN', BAS.M.contracts.find(c=>c.code==='ZN').months[0].m, NaN, 3.9).theo")
        print('ZN theoretical', theo)
        await pg.fill('#bs-f', '%.4f' % (theo - 0.25)); await pg.wait_for_timeout(900)
        print('msg:', (await pg.inner_text('#bs-msg'))[:300])
        print('kpi2:', (await pg.inner_text('#bs-kpi')).replace('\n',' | '))
        print('rows:', (await pg.inner_text('#bs-t')).split('\n')[:3])
        await pg.fill('#bs-f', '110-16+'); await pg.wait_for_timeout(500); print('parse 110-16+ =', await ev("bParse('110-16+')"), await ev("b32(110.515625)"))
        await pg.fill('#bs-f', '%.4f' % (theo - 0.25)); await pg.wait_for_timeout(500)
        for code in ['ZT','Z3N','ZF','TN','TWE','ZB','UB']:
            await pg.select_option('#bs-c', code); await pg.wait_for_timeout(400)
            print(code, (await pg.inner_text('#bs-kpi')).replace('\n',' ')[:150])
        print('pack basis:', json.dumps(await ev("JSON.stringify(xPack().treasuryFuturesBasis)"))[:400])
        await pg.select_option('#bs-c', 'ZN'); await pg.wait_for_timeout(500)
        await pg.screenshot(path='shots/l-basis.png')
        await pg.set_viewport_size({'width':390,'height':844}); await pg.wait_for_timeout(500)
        ov = await pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"); print('phone overflow px', ov)
        print('errors', errs[:5]); await b.close()
asyncio.run(main())

import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        async def ev(js): return await pg.evaluate('s => __ev(s)', js)
        pg.on('console', lambda m: errs.append(('console', m.type, m.text)) if m.type in ('error',) else None)
        pg.on('pageerror', lambda e: errs.append(('pageerror', str(e))))
        await pg.goto('http://127.0.0.1:8765/index_test.html'); await pg.wait_for_timeout(2500)
        await ev("setRole('trader')"); await ev("go('ws')"); await pg.wait_for_timeout(800)
        n0 = await ev("D.book.length")
        for ty in ['swap','fra','swaption','bermudan','cap','cms','fut','bond','callable','cmsso']:
            await pg.select_option('#tk-prod', ty); await pg.wait_for_timeout(500)
            if ty == 'fra': await pg.select_option('#tk-pccy', 'EUR'); await pg.wait_for_timeout(400)
            if ty in ('bermudan','cap','cms','cmsso'):
                await pg.fill('#tf-K', '1.0' if ty=='cmsso' else '4.0'); await pg.wait_for_timeout(500)
            out = (await pg.inner_text('#tk-out')).replace('\n',' ')
            await pg.click('#tk-book'); await pg.wait_for_timeout(350)
            toast = await ev("($('toast')||{}).textContent||''")
            print(f"{ty:9s} | {out[:110]} | {toast[:90]}")
            if ty == 'fra': await pg.select_option('#tk-pccy', 'USD'); await pg.wait_for_timeout(300)
        n1 = await ev("D.book.length"); print('booked', n1-n0, 'statuses', await ev("D.book.slice(%d).map(t=>t.type+':'+t.wf).join(' ')" % n0))
        await pg.select_option('#tk-prod', 'quick'); await pg.wait_for_timeout(400); print('quick:', (await pg.inner_text('#tk-out'))[:100])
        # ideas
        await ev("go('ideas')"); await pg.wait_for_timeout(800)
        print('ix status:', await pg.inner_text('#ix-st'), '| go disabled:', await ev("$('ix-go').disabled"))
        pk = await ev("JSON.stringify(xPack())"); P = json.loads(pk)
        print('pack bytes', len(pk), 'keys', list(P.keys())); print('USD keys', list(P['mk']['USD'].keys()), 'signals', len(P['mk']['USD'].get('signals',[])))
        print('book', json.dumps(P.get('book'))[:300])
        print('struct', await ev("JSON.stringify(xStruct({ccy:'USD',kind:'curve',dir:'steepener',tenors:['2Y','10Y'],dv01:10000}))"))
        print('fly', await ev("JSON.stringify(xStruct({ccy:'EUR',kind:'fly',dir:'receive belly',tenors:['2Y','5Y','10Y'],dv01:5000}))"))
        for leg in ["{type:'swaption',ccy:'USD',expiry:'3M',tenor:'10Y',K:'ATM',payer:true,long:true,notional:50000000}", "{type:'swap',ccy:'GBP',tenor:'5Y',payFixed:false,dv01:8000}", "{type:'cap',ccy:'USD',tenor:'5Y',K:4,isCap:true,long:true,notional:5e7}", "{type:'bond',ccy:'USD',cpn:4.25,maturity:'2035-11-15',face:1e7}", "{type:'fut',ccy:'USD',contract:'H7',qty:-20,px:96.1}"]:
            print('tool', await ev(f"(()=>{{try{{return JSON.stringify(XTOOLS[1].execute({leg}))}}catch(e){{return 'ERR '+e.message}}}})()"))
        mock = {"asOf":"2026-12-03","marketRead":"Test read <b>not bold</b>","ideas":[{"title":"2s10s steepener","type":"curve","ccy":"USD","structure":{"kind":"curve","dir":"steepener","tenors":["2Y","10Y"]},"legs":[{"type":"swap","ccy":"USD","tenor":"2Y","payFixed":False,"dv01":5000},{"type":"swap","ccy":"USD","tenor":"10Y","payFixed":True,"dv01":5000}],"entry":45.2,"unit":"bp","target":15,"stop":8,"dv01":5000,"horizonDays":45,"carry3mBp":-1.2,"conviction":2,"thesis":"x","evidence":["a 1","b 2"],"catalysts":["2026-12-10 FOMC"],"risks":"r","invalidation":"i","hedgesBook":False},{"title":"Sell 1Yx10Y vol","type":"volatility","ccy":"USD","structure":None,"legs":[{"type":"swaption","ccy":"USD","expiry":"1Y","tenor":"10Y","K":"ATM","payer":True,"long":False,"notional":20000000}],"entry":95,"unit":"bp vol","target":8,"stop":5,"dv01":None,"horizonDays":30,"carry3mBp":None,"conviction":1,"thesis":"y","evidence":[],"catalysts":[],"risks":"","invalidation":"","hedgesBook":True}],"watch":["w"],"dataGaps":["g"]}
        await pg.evaluate("t => { window.__mock = t; }", 'Here you go: ' + json.dumps(mock) + ' done')
        await ev("D.cIdeas = Object.assign(xParse(window.__mock), {at: new Date().toISOString(), src:'live'}); xIdeasUi(); 1")
        print('cards', await ev("document.querySelectorAll('#ix-live .ic').length"), '| bold leaked:', await ev("!!document.querySelector('#ix-live p b')"))
        ni = await ev("D.ideas.length"); nb = await ev("D.book.length")
        await pg.click('#ix-live button[data-x="track"]'); await pg.wait_for_timeout(500)
        await pg.click('#ix-live button[data-x="book"] >> nth=0'); await pg.wait_for_timeout(500)
        print('ideas +', await ev("D.ideas.length") - ni, 'book +', await ev("D.book.length") - nb, '| toast', await ev("($('toast')||{}).textContent||''"))
        await pg.screenshot(path='shots/k-ideas.png', full_page=False)
        await ev("go('ws')"); await pg.wait_for_timeout(500); await pg.select_option('#tk-prod', 'swaption'); await pg.wait_for_timeout(500)
        await pg.screenshot(path='shots/k-ticket.png', full_page=False)
        print('errors', errs[:8])
        await b.close()
asyncio.run(main())

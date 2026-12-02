import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':900}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        async def ev(js): return await pg.evaluate('s => __ev(s)', js)
        await pg.goto('http://127.0.0.1:8765/index_test.html'); await pg.wait_for_timeout(3000)
        await ev("setRole('trader'); go('ws'); 1"); await pg.wait_for_timeout(600)
        # 1. cost on a mid booking, no breach
        await pg.select_option('#tk-prod', 'swap'); await pg.wait_for_timeout(500)
        n0 = await ev("D.book.length"); await pg.click('#tk-book'); await pg.wait_for_timeout(700)
        print('booked', await ev("D.book.length") - n0, 'cost', await ev("JSON.stringify(D.book[D.book.length-1].cost)"), 'pre', await ev("JSON.stringify(D.book[D.book.length-1].pre)"))
        # quick ticket embedded cost
        await pg.select_option('#tk-prod', 'quick'); await pg.wait_for_timeout(500); await pg.click('#tk-book'); await pg.wait_for_timeout(700)
        print('quick cost', await ev("JSON.stringify(D.book[D.book.length-1].cost)"))
        # 2. limit breach
        await ev("D.limits.dv01 = 1000; 1"); await pg.select_option('#tk-prod', 'swap'); await pg.wait_for_timeout(500); await pg.select_option('#tf-payFixed', 'false'); await pg.wait_for_timeout(400)
        print('risk-reducing pay-fixed passes the check, receive-fixed adds risk:')
        n1 = await ev("D.book.length"); await pg.click('#tk-book'); await pg.wait_for_timeout(700)
        print('dialog shown', await ev("!!$('ptg') && !$('ptg').hidden"), '|', (await pg.inner_text('#ptg'))[:160].replace('\n',' '))
        await pg.click('#ptg-no'); await pg.wait_for_timeout(300); print('after cancel booked?', await ev("D.book.length") - n1)
        await pg.click('#tk-book'); await pg.wait_for_timeout(500); await pg.fill('#ptg-r', 'test hedge'); await pg.click('#ptg-ok'); await pg.wait_for_timeout(700)
        print('override booked', await ev("D.book.length") - n1, 'flag', await ev("JSON.stringify(D.book[D.book.length-1].lim).slice(0,120)"))
        await ev("D.limits.dv01 = 150000; setRole('mo'); go('verify'); 1"); await pg.wait_for_timeout(500); print('verify shows flag:', 'booked over a limit' in await pg.inner_text('#vf-t'))
        # 3. bond financing + costs page
        await ev("setRole('trader'); go('ws'); 1"); await pg.wait_for_timeout(300); await pg.select_option('#tk-prod', 'bond'); await pg.wait_for_timeout(500); await pg.click('#tk-book'); await pg.wait_for_timeout(700)
        await ev("go('costs'); 1"); await pg.wait_for_timeout(600); print('costs kpi:', (await pg.inner_text('#co-kpi')).replace('\n',' | ')[:300]); print('fin rows:', (await pg.inner_text('#co-f')).split('\n')[1:3])
        # 4. daily marks
        await ev("go('marks'); 1"); await pg.wait_for_timeout(500)
        await pg.click('#mk-on'); await pg.wait_for_timeout(300); print('on:', await pg.inner_text('#mk-msg'))
        await pg.click('#mk-gv'); await pg.wait_for_timeout(300); print('gov:', await pg.inner_text('#mk-msg'))
        await pg.click('#mk-px'); await pg.wait_for_timeout(300); print('proxy:', (await pg.inner_text('#mk-msg'))[:120])
        before = await ev("JSON.stringify(D.markets.USD.curves.find(c=>c.role==='ois').quotes.slice(0,4).map(q=>q.rate))"); d0 = await ev("D.val")
        await pg.click('#mk-go'); await pg.wait_for_timeout(1500); print('apply:', await pg.inner_text('#mk-msg'))
        print('ON/OIS before', before, 'after', await ev("JSON.stringify(D.markets.USD.curves.find(c=>c.role==='ois').quotes.slice(0,4).map(q=>q.rate))"), 'val', d0, '->', await ev("D.val"), '| asOf', await ev("D.markets.USD.curves.find(c=>c.role==='ois').asOf"))
        await pg.select_option('#mk-c', 'EUR'); await pg.wait_for_timeout(300); await pg.click('#mk-gv'); await pg.wait_for_timeout(300); print('EUR gov:', await pg.inner_text('#mk-msg'))
        bad=[]
        for w in (1440, 390):
            await pg.set_viewport_size({'width': w, 'height': 900})
            for k in json.loads(await ev("JSON.stringify(Object.keys(M))")):
                await ev(f"go('{k}'); 1"); await pg.wait_for_timeout(70)
                ov = await pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                if ov > 2: bad.append((w, k, ov))
        print('overflow', bad[:6], '| errors', errs[:5]); await b.close()
asyncio.run(main())

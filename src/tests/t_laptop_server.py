import asyncio, json, os
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':900}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await pg.goto('http://localhost:8787/'); await pg.wait_for_timeout(3500)
        print('RD_LOCAL injected:', await pg.evaluate("!!window.RD_LOCAL"), '| claude shim:', await pg.evaluate("typeof window.claude"))
        # desk sync to laptop
        await pg.wait_for_timeout(2500)
        print('desk doc on disk:', os.path.exists('/home/claude/laptop/private/db/data/users/laptop/desk.json'))
        # ideas via fake Claude Code
        await pg.evaluate("location.hash = 'ideas'"); await pg.wait_for_timeout(1200)
        print('generate enabled:', not await pg.evaluate("document.getElementById('ix-go').disabled"))
        await pg.click('#ix-go'); await pg.wait_for_timeout(6000)
        print('status:', await pg.inner_text('#ix-st')); print('cards:', await pg.evaluate("document.querySelectorAll('#ix-live .ic').length"))
        print('idpack on disk:', os.path.exists('/home/claude/laptop/private/db/idpack/latest.json'))
        last = open('/tmp/fakeclaude_last.txt').read(); print('prompt mentions structures:', 'DATA.structures' in last, '| has tools text:', 'structure_metrics first' in last)
        # ORE on the laptop
        await pg.evaluate("location.hash = 'orv'"); await pg.wait_for_timeout(1000)
        print('run button visible:', await pg.evaluate("!document.getElementById('ov-run').hidden"))
        await pg.click('#ov-run'); await pg.wait_for_timeout(25000)
        print('orv kpi:', (await pg.inner_text('#ov-kpi')).replace('\n',' | ')[:200])
        print('errors', errs[:4]); await b.close()
asyncio.run(main())

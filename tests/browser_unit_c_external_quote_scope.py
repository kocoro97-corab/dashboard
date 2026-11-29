"""Packaged account UI, synthetic holdings/quotes only, no save or live traffic."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, ROOT, build, fixed_feeds


async def run(browser,artifact,tmp,candidate):
    h=await Harness(browser,artifact,fixed_feeds(),344,private_reads=True).start_browser(tmp)
    p=h.page
    await p.clock.set_fixed_time('2026-11-27T03:00:00Z')
    try:
        await h.login('accounts/ocr')
        await p.wait_for_function("()=>EXT_MASTER?.byCode?.has('005930')")
        await p.evaluate("""()=>{
          EXT_ASSETS=[
           {name:'삼성전자',code:'005930',quantity:2,avgPrice:80,accountType:'ISA',source:'manual'},
           {name:'삼성전자',code:'005930',quantity:1,avgPrice:90,accountType:'IRP',source:'manual'}
          ];
          renderExternalAssets();
        }""")
        button=p.get_by_role('button',name='↻ 현재가 새로고침',exact=True)
        await button.wait_for()
        mark=len(h.requests)
        history=[]
        for suffix in ('00','29','30'):
            await p.clock.set_fixed_time(f'2026-11-27T03:00:{suffix}Z')
            await button.click()
            await p.wait_for_function("()=>!EXT_PRICE_BUSY&&document.getElementById('externalStatus').textContent.includes('현재가 확인')")
            history.append(sum(x['action']=='nhExternalQuotes' for x in h.requests[mark:]))
        assert history==([1,1,2] if candidate else [1,2,3]),history
        forbidden={'nhAccounts','externalHoldings','saveExternalHoldings','restoreExternalHoldings'}
        assert not any(x['action'] in forbidden for x in h.requests[mark:]),h.requests[mark:]
        rows=[(await r.locator('td').nth(6).inner_text(),await r.locator('td').nth(7).inner_text())
              for r in await p.locator('#externalAssetRows tr').all()]
        assert [r[0] for r in rows]==['200','100'],rows
        assert '25%' in rows[0][1] and '11.11%' in rows[1][1],rows
        assert not h.errors,h.errors
        return {'round_trips':history,'valuation_rows':rows,'balance_reads_during_quote_refresh':0}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        c=Path(temp)/'candidate';build(c,relay_endpoint=ENDPOINT)
        b=Path(temp)/'baseline';shutil.copytree(c,b)
        for n in ('js/external_accounts.js','js/auth.js','js/app-context.js','js/market.js'):
            (b/n).write_bytes(subprocess.check_output(['git','show',f'db86c80:{n}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await run(browser,b,temp,False);z=await run(browser,c,temp,True)
                assert a['valuation_rows']==z['valuation_rows']
                print(json.dumps(dict(baseline=a,candidate=z,real_provider_calls=0),ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--chromium');asyncio.run(main(p.parse_args()))

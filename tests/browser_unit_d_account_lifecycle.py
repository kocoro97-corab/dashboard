"""Use packaged dashboard with simulated visibility/timers, fake broker only."""
import argparse
import asyncio
import json
from pathlib import Path
import tempfile
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds


async def tc(browser,artifact,tmp):
    h=await Harness(browser,artifact,fixed_feeds(),344,private_reads=True).start_browser(tmp)
    p=h.page
    try:
        await p.clock.install(time=FIXED_TIME)
        await h.login('accounts/ocr')
        await p.wait_for_function("()=>EXT_MASTER?.byCode?.has('005930')")
        await p.evaluate("""()=>{
         Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.syntheticHidden===true});
         EXT_ASSETS=[{name:'삼성전자',code:'005930',quantity:2,avgPrice:80,accountType:'ISA',source:'manual'}];
         renderExternalAssets();
         LS('invest_external_settings',{auto:true,minutes:5});applyExternalAutoRefresh();
         window.firstTimer=EXT_AUTO_TIMER;applyExternalAutoRefresh();
         if(EXT_AUTO_TIMER===null||EXT_AUTO_TIMER!==window.firstTimer)throw Error('duplicate timer');
        }""")
        def n():
            return sum(x['action']=='nhExternalQuotes' for x in h.requests)
        async def tick():
            # Advance only synthetic authentication activity; no extension of the runtime policy.
            await p.evaluate("()=>AUTH_STORAGE.setItem('invest_last_active',String(Date.now()+300100))")
            await p.clock.fast_forward(300050)
            await p.wait_for_timeout(150)
        start=n()
        await p.evaluate("()=>{window.syntheticHidden=true;document.dispatchEvent(new Event('visibilitychange'))}")
        assert await p.evaluate("EXT_AUTO_TIMER===null")
        await tick()
        assert n()==start
        await p.evaluate("()=>{window.syntheticHidden=false;document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))}")
        assert await p.evaluate("EXT_AUTO_TIMER!==null")
        await tick()
        await p.wait_for_function("()=>EXT_PRICES['005930']?.price===100")
        visible=n()-start
        assert visible==1
        await h.go('home')
        assert await p.evaluate("EXT_AUTO_TIMER===null")
        base=n();await tick();assert n()==base
        await p.evaluate("()=>logout()")
        await p.wait_for_function("()=>!LS('invest_session_token')")
        assert await p.evaluate("EXT_AUTO_TIMER===null&&Object.keys(EXT_PRICES).length===0")
        assert not h.errors,h.errors
        return {'noQuoteWhileHidden':True,'resumedVisibleQuoteRequests':visible,'noQuoteAfterExit':True,'logoutCleared':True,'realAccountCalls':0}
    finally:
        await h.close()

async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'candidate';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            b=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                print(json.dumps(await tc(b,artifact,tmp),indent=2))
            finally:
                await b.close()
if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('--chromium')
    asyncio.run(main(cli.parse_args()))

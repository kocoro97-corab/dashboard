"""Exercise chart entry, route reuse and logout with non-cancellable synthetic reads."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, ROOT, build, fixed_feeds

# Bypass only the synthetic chart transport so its response can arrive even
# after the real shell has cancelled its route reads.
PROBE = """()=>{
 const original=getTxt;
 window.chartReads=[];
 getTxt=(url,options)=>{
  if(!url.includes('/finance/chart/')||!url.includes('interval=1wk'))return original(url,options);
  return new Promise(resolve=>window.chartReads.push({url,finish:(price)=>{
   const now=Math.floor(Date.now()/1000);
   resolve(JSON.stringify({chart:{result:[{timestamp:[now-1209600,now-604800],indicators:{quote:[{
     open:[price-1,price],high:[price,price+1],low:[price-2,price-1],close:[price-1,price],volume:[10,10]
   }]}}]}}));
  }}));
 };
}"""

async def run(browser, artifact, folder, candidate):
    h = await Harness(browser, artifact, fixed_feeds(), 344).start_browser(folder)
    p = h.page
    try:
        await p.clock.set_fixed_time(FIXED_TIME)
        await h.login('stocks')
        await p.wait_for_function("()=>document.querySelector('#qi').textContent.includes('Yahoo')")
        await p.evaluate(PROBE)
        await p.locator('#qr').get_by_role('button', name='주', exact=True).click()
        await p.wait_for_function("()=>chartReads.length===1")
        await h.go('home')
        observed = await p.evaluate("""async()=>{
         chartReads[0].finish(731);
         await new Promise(r=>setTimeout(r,30));
         return {price:document.querySelector('#qp').textContent,parked:!!document.querySelector('#legacyParking #chartsec')};
        }""")
        assert observed['parked'], observed
        assert (observed['price']=='731') is not candidate, observed
        if candidate:
            await h.go('stocks')
            await p.wait_for_function("()=>chartReads.length===2")
            await p.evaluate("()=>chartReads[1].finish(842)")
            await p.wait_for_function("()=>document.querySelector('#qp').textContent==='842'")
            await h.go('home')
            await h.go('stocks')
            assert await p.evaluate("()=>chartReads.length===2 && document.querySelector('#qp').textContent==='842'")
            await p.evaluate("()=>{void loadQ(1,true)}")
            await p.wait_for_function("()=>chartReads.length===3")
            await p.evaluate("()=>logout()")
            await p.wait_for_function("()=>DashboardShell.getStatus().page===null")
            await p.evaluate("async()=>{chartReads[2].finish(953);await new Promise(r=>setTimeout(r,30))}")
            assert await p.evaluate("()=>QD.every(row=>row.c!==953)&&document.querySelector('#qp').textContent!=='953'")
        assert not h.errors, h.errors
        assert not any(r['action'] in ('nhAccounts','nhExternalQuotes','nhStockQuotes','order') for r in h.requests)
        return {'old_response_mutated_parked_chart': observed['price']=='731',
                'interrupted_chart_resumed_once': True if candidate else None,
                'settled_chart_reentry_additional_reads': 0 if candidate else None,
                'logout_late_response_blocked': True if candidate else None, 'real_provider_calls': 0}
    finally:
        await h.close()

async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        new = Path(tmp)/'candidate'
        old = Path(tmp)/'baseline'
        build(new, relay_endpoint=ENDPOINT)
        if args.candidate_only:
            async with async_playwright() as pw:
                browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
                try:
                    result=await run(browser,new,tmp,True)
                    print(json.dumps({'mode':'candidate-only','candidate':result},ensure_ascii=False,indent=2))
                finally:await browser.close()
            return
        shutil.copytree(new, old)
        for file in ('chart.js','app-context.js','page-adapter.js','page-stocks.js'):
            path='js/'+file
            (old/path).write_bytes(subprocess.check_output(['git','show','71696ee:'+path],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                print(json.dumps({'baseline':await run(browser,old,tmp,False),
                                  'candidate':await run(browser,new,tmp,True)},indent=2))
            finally:
                await browser.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--chromium')
    cli.add_argument('--candidate-only',action='store_true')
    asyncio.run(main(cli.parse_args()))

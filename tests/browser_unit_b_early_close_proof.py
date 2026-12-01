"""Packaged early-close preview guards, synthetic provider and native IndexedDB."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, Harness, ROOT, UI_KEY, build
from browser_phase2_screen_reuse import chart_requests, end
from browser_unit_a_close_windows import close_feeds

CORE='2026-11-27T14:30:00Z'
EARLY='2026-11-27T18:00:00Z'
POST='2026-11-27T18:06:00Z'
WEEKEND='2026-11-28T18:00:00Z'
stamp=lambda s:int(datetime.fromisoformat(s).timestamp())


async def run(browser,artifact,tmp,candidate,premature):
    feeds=close_feeds(False)
    for url,entry in feeds.items():
        if not url.endswith('interval=1d&range=1y'):continue
        doc=json.loads(entry['text']);quote=doc['chart']['result'][0]
        if quote['meta']['currency']!='USD':continue
        quote['timestamp'][-1]=stamp(CORE)
        meta=quote['meta']
        meta['currentTradingPeriod']['regular']={'start':stamp(CORE),'end':stamp(EARLY)}
        meta['regularMarketTime']=stamp(EARLY)-30
        entry['text']=json.dumps(doc)
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    p=h.page
    await p.clock.set_fixed_time(POST)
    ui=json.dumps(dict(market='US',category='industry',mode='swing',period='20d'))
    await p.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                            f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)});")
    criteria=dict(market='US',group='industry',period='20d')
    try:
        await h.login('sectors')
        await end(h,expect='ready')
        await p.wait_for_function("async c=>(await MYInvestFinalPublicSeriesIdbV1.readPreview(c))?.observation?.clock==='13:00'",arg=criteria)
        if premature:
            await p.evaluate("""async ({criteria,receipt})=>{
              const store=MYInvestFinalPublicSeriesIdbV1,codec=MYInvestSectorPublicPreviewV1;
              const data=await store.readPreview(criteria);
              const early=await codec.encode({...data,received:receipt},criteria);
              const db=await new Promise((ok,bad)=>{const r=indexedDB.open('myinvest-v2-public-final-series-v1');r.onsuccess=()=>ok(r.result);r.onerror=bad});
              try{await new Promise((ok,bad)=>{
               const tx=db.transaction('verified-daily-close','readwrite');
               tx.objectStore('verified-daily-close').put(early);tx.oncomplete=ok;tx.onerror=bad;
              })}finally{db.close()}
            }""",dict(criteria=criteria,receipt=stamp(EARLY)*1000+299999))
        await p.clock.set_fixed_time(WEEKEND)
        await p.evaluate("()=>AUTH_STORAGE.setItem('invest_last_active',String(Date.now()-1000))")
        before=len(h.requests)
        await p.reload(wait_until='domcontentloaded')
        needed=candidate and premature
        await end(h,expect='ready' if needed else 'stale')
        reads=sum(chart_requests(h,before).values())
        assert reads==(12 if needed else 0),reads
        assert await p.locator('.stv2-saved-preview').count()==int(not needed)
        assert not h.errors,h.errors
        return dict(premature=premature,chart_requests=reads,used_dated_preview=not needed)
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        c=Path(temp)/'candidate';build(c,relay_endpoint=ENDPOINT)
        b=Path(temp)/'baseline';shutil.copytree(c,b)
        key='js/sector-closed-preview-v1.js'
        (b/key).write_bytes(subprocess.check_output(['git','show',f'430bb95:{key}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await run(browser,b,temp,False,True)
                x=await run(browser,c,temp,True,False)
                y=await run(browser,c,temp,True,True)
                print(json.dumps(dict(baseline_invalid=a,candidate_valid=x,candidate_invalid=y,real_provider_calls=0),indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    asyncio.run(main(p.parse_args()))

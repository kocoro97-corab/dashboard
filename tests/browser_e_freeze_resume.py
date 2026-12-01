"""Chromium JavaScript pause plus synthetic app return events; no real OS sleep."""
import asyncio
from collections import Counter
import json
from pathlib import Path
import tempfile
import time

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds

SYNTHETIC_RETURN = """()=>{
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
}"""
INDUSTRY_PATH='/api/stocks/industry'
KOREAN_INDEXES=['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','^TNX',
                '^IRX','KRW=X','DX-Y.NYB','GC=F','CL=F','NQ=F','ES=F','YM=F','BZ=F']


async def run(browser, artifact, directory, width):
    h=await Harness(browser,artifact,fixed_feeds(),width).start_browser(directory)
    p=h.page
    cdp=await p.context.new_cdp_session(p)
    frozen=False
    def relevant(since):
        return [row['url'] for row in h.requests[since:]
                if row['action']=='publicFetch' and INDUSTRY_PATH not in row['url']]
    try:
        await p.clock.set_fixed_time(FIXED_TIME)
        await h.login('home')
        await p.evaluate('symbols=>{for(const s of symbols)QT[s]=Date.now()}',KOREAN_INDEXES)
        await cdp.send('Debugger.enable')
        paused=asyncio.Event()
        cdp.on('Debugger.paused',lambda _:paused.set())
        script=asyncio.create_task(p.evaluate("""()=>{
            window.eLifecycle={timerDelayMs:null};
            const started=performance.now();
            setTimeout(()=>window.eLifecycle.timerDelayMs=Math.round(performance.now()-started),250);
            debugger;
        }"""))
        await asyncio.wait_for(paused.wait(), timeout=5)
        frozen=True
        started=time.monotonic()
        await asyncio.sleep(.45)
        await cdp.send('Debugger.resume')
        frozen=False
        await script
        await cdp.send('Debugger.disable')
        wall=round(time.monotonic()-started,2)
        await p.wait_for_function('()=>window.eLifecycle.timerDelayMs!==null',polling=50)
        life=await p.evaluate('window.eLifecycle')
        # Chromium may exclude debugger-paused time from performance.now().
        # Prove the pause with the independent host clock, not the timer clock.
        assert wall>=.4,{'pauseWallSeconds':wall,**life}
        assert life['timerDelayMs']>=250,life

        before=len(h.requests)
        await p.evaluate(SYNTHETIC_RETURN)
        await p.evaluate(SYNTHETIC_RETURN)
        await p.wait_for_timeout(350)
        fresh=relevant(before)
        assert not fresh,fresh

        # Age exactly one receipt, not client authentication or scheduled timers.
        await p.clock.set_fixed_time('2026-11-17T03:01:01Z')
        await p.evaluate("""()=>{for(const s of Object.keys(QT))if(s!=='^KS11')QT[s]=Date.now()}""")
        before=len(h.requests)
        await p.evaluate(SYNTHETIC_RETURN)
        await p.evaluate(SYNTHETIC_RETURN)
        await p.wait_for_function("()=>QT['^KS11']===Date.now()")
        await p.wait_for_timeout(350)
        stale=Counter(relevant(before))
        assert stale and len(stale)<=2 and all(n==1 for n in stale.values()),stale
        assert all('KOSPI' in url or '%5EKS11' in url for url in stale),stale

        await p.reload(wait_until='domcontentloaded')
        await p.wait_for_function("()=>DashboardShell.getStatus().page==='home' && !!LS('invest_session_token')")
        assert await p.evaluate("()=>!!LS('invest_session_token')")
        await p.evaluate('()=>logout()')
        await p.wait_for_function('''()=>{
          const reads=DashboardTransport.readState();
          return DashboardShell.getStatus().page===null && !LS('invest_session_token') &&
            reads.active===0 && reads.queued===0;
        }''')
        # Capture only the new callback's work, not queued fixture events
        # from the immediately preceding full reload or logout itself.
        before=len(h.requests)
        await p.evaluate(SYNTHETIC_RETURN)
        await p.wait_for_timeout(300)
        assert not relevant(before),relevant(before)
        assert not h.errors,h.errors
        assert not any(x['action'] in {'nhAccounts','nhExternalQuotes','nhStockQuotes','order','saveExternalHoldings'} for x in h.requests)
        return {'viewportCssPx':width,'javascriptPauseWallSeconds':wall,
                'scheduledTimerMs':250,'observedTimerDelayMs':life['timerDelayMs'],'freshPublicReadsAfterReturn':len(fresh),
                'expiredKOSPIPhysicalReads':sum(stale.values()),'duplicateReadsPerURL':False,
                'reloadRestoredSyntheticSession':True,'publicReadsAfterLogout':0,
                'realProviderCalls':0}
    finally:
        if frozen:
            await cdp.send('Debugger.resume')
        await cdp.detach()
        await h.close()


async def main():
    with tempfile.TemporaryDirectory() as temp:
        artifact=Path(temp)/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            b=await pw.chromium.launch(headless=True)
            try:
                results=[await run(b,artifact,temp,w) for w in (1440,344,690)]
                print(json.dumps({'scope':'Chromium debugger pause + synthetic return events; no device sleep',
                                  'results':results},indent=2))
            finally:
                await b.close()


if __name__=='__main__':
    asyncio.run(main())

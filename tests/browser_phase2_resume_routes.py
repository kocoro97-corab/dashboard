"""Same-document return callbacks on a packaged dashboard, fixture network only."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path
from datetime import datetime

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds, history_url, UI_KEY
from browser_phase2_screen_reuse import end

RETURN = "()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));}"
PUB = lambda requests: [r['url'] for r in requests if r['action']=='publicFetch']
VISIBLE_PUB = lambda requests: [url for url in PUB(requests) if '/api/stocks/industry' not in url]


async def make(browser, artifact, temp, area, private=False):
    h=await Harness(browser,artifact,fixed_feeds(),344,private_reads=private).start_browser(temp)
    await h.page.clock.set_fixed_time(FIXED_TIME)
    if area=='sectors':
        state=json.dumps({'market':'US','category':'theme','mode':'swing','period':'20d'})
        await h.page.add_init_script(f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(state)})")
    if area=='strategy':
        pick=json.dumps({'symbol':'AAPL','market':'US','mode':'swing','period':'20d',
            'at':int(datetime.fromisoformat(FIXED_TIME).timestamp()*1000)})
        await h.page.add_init_script(f"sessionStorage.setItem('myinvest_strategy_selection_v2',{json.dumps(pick)})")
    await h.login(area)
    return h


async def public_quote(browser,artifact,temp,area):
    h=await make(browser,artifact,temp,area)
    try:
        # Fixture receipt timestamps only; actual collection/transport still runs.
        await h.page.evaluate("""()=>{for(const s of ['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','^TNX',
            '^IRX','KRW=X','DX-Y.NYB','GC=F','CL=F','NQ=F','ES=F','YM=F','BZ=F'])QT[s]=Date.now();}""")
        await h.page.clock.set_fixed_time('2026-11-17T03:00:59Z')
        n=len(h.requests);await h.page.evaluate(RETURN);await h.page.wait_for_timeout(350)
        assert VISIBLE_PUB(h.requests[n:])==[],h.requests[n:]
        background=len(PUB(h.requests[n:]))
        # 61 seconds for exactly one visible index. All other receipts remain fresh.
        await h.page.clock.set_fixed_time('2026-11-17T03:01:01Z')
        await h.page.evaluate("""()=>{for(const s of Object.keys(QT))if(s!=='^KS11')QT[s]=Date.now();}""")
        n=len(h.requests);await h.page.evaluate("()=>{("+RETURN+")();("+RETURN+")()}")
        await h.page.wait_for_function("()=>QT['^KS11']===Date.now()")
        urls=VISIBLE_PUB(h.requests[n:])
        assert len(urls) in (1,2) and all('KOSPI' in x or '%5EKS11' in x for x in urls),urls
        assert not h.errors,h.errors
        return {'area':area,'freshPublicCalls':0,'separateIdleIndustryCalls':background,'expiredUrls':urls}
    finally:
        await h.close()


async def sector(browser,artifact,temp):
    h=await make(browser,artifact,temp,'sectors')
    try:
        first=await end(h,expect='ready')
        await h.page.clock.set_fixed_time('2026-11-17T03:09:59Z')
        n=len(h.requests);await h.page.evaluate(RETURN);await h.page.wait_for_timeout(250)
        assert PUB(h.requests[n:])==[],h.requests[n:]
        await h.page.clock.set_fixed_time('2026-11-17T03:10:01Z')
        n=len(h.requests);await h.page.evaluate(RETURN)
        await end(h,first['analysisId'],'ready')
        count=sum('finance/chart/' in x for x in PUB(h.requests[n:]))
        assert count==31
        assert await h.page.locator('.stv2').get_attribute('data-reused-pairs')=='30'
        return {'area':'sectors','freshPublicCalls':0,'expiredChartCalls':count,'reusedPairs':30}
    finally:
        await h.close()


async def strategy(browser,artifact,temp):
    h=await make(browser,artifact,temp,'strategy')
    try:
        info=h.page.locator('.workflow-conditional')
        await info.get_by_text('현재 판단:',exact=False).wait_for()
        await h.page.clock.set_fixed_time('2026-11-17T03:04:59Z')
        n=len(h.requests);await h.page.evaluate(RETURN);await h.page.wait_for_timeout(250)
        assert not PUB(h.requests[n:])
        url=history_url('AAPL')
        if url in h.feeds:h.overrides[url]={**h.feeds[url],'delayMs':800}
        await h.page.clock.set_fixed_time('2026-11-17T03:05:01Z')
        n=len(h.requests);await h.page.evaluate(RETURN)
        assert '이전 판단은 사용하지 않음' in await info.locator('.str4-resume-prior').inner_text()
        await info.get_by_text('현재 판단:',exact=False).wait_for()
        expired=PUB(h.requests[n:])
        assert expired and all('finance/chart/' in u for u in expired),expired
        return {'area':'strategy','freshPublicCalls':0,'expiredUrls':expired,'datedPrior':True}
    finally:
        await h.close()


async def account(browser,artifact,temp):
    h=await make(browser,artifact,temp,'accounts',True)
    try:
        await h.page.wait_for_function('()=>NH_ACCOUNT_FETCHED_AT>0')
        await h.page.clock.set_fixed_time('2026-11-17T03:03:00Z')
        n=len(h.requests);await h.page.evaluate(RETURN);await h.page.wait_for_timeout(250)
        assert not [r for r in h.requests[n:] if r['action']=='nhAccounts']
        await h.page.clock.set_fixed_time('2026-11-17T15:01:01Z')
        # Keep the synthetic session within its existing inactivity limit.
        await h.page.evaluate("()=>AUTH_STORAGE.setItem('invest_last_active',String(Date.now()-1000))")
        n=len(h.requests);await h.page.evaluate(RETURN)
        await h.page.wait_for_function('()=>NH_ACCOUNT_FETCHED_AT===Date.now()')
        actions=[r['action'] for r in h.requests[n:]]
        assert actions.count('nhAccounts')==1 and 'externalHoldings' not in actions,actions
        return {'area':'account','sameKSTDayBrokerReads':0,'newKSTDayBrokerReads':1,'actions':actions}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        artifact=Path(temp)/'public'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                jobs=[public_quote(browser,artifact,temp,'home'),public_quote(browser,artifact,temp,'market'),
                    sector(browser,artifact,temp),strategy(browser,artifact,temp),account(browser,artifact,temp)]
                out=await asyncio.gather(*jobs,return_exceptions=True)
                errors=[repr(x) for x in out if isinstance(x,Exception)]
                print(json.dumps({'synthetic':True,'liveProviderCalls':0,
                    'cases':[x for x in out if isinstance(x,dict)],'errors':errors},indent=2))
                if errors:raise RuntimeError('\n'.join(errors))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))

"""Prove mixed-view market-job isolation through the packaged dashboard."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, FIXED_TIME, Harness, UI_KEY, build, fixed_feeds, history_url
from browser_phase2_screen_reuse import end

KR = history_url('^KS11')
US = history_url('SPY')


async def one(browser, artifact, tmp, mode, width=344):
    h = await Harness(browser,artifact,fixed_feeds(),width).start_browser(tmp)
    ui=json.dumps(dict(market='MIX',category='industry',mode='swing',period='20d'))
    await h.page.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)}))localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)});")
    await h.page.clock.set_fixed_time(FIXED_TIME)
    h.overrides[KR]={**h.feeds[KR], 'delayMs':3500}
    if mode=='failure':
        h.overrides[KR]['text']='{"chart":{"result":[]}}'
    try:
        await h.login('sectors')
        assert await h.page.locator('.stv2-mixed').count() == 1
        await h.page.wait_for_function("""()=>MYInvestWebPerformance.dataSnapshot().some(x=>x.market==='US'&&x.period===20&&x.status==='ready')""")
        assert 'SPY 대비 20거래일' in await h.page.locator('.stv2-mixed > section').nth(1).inner_text()
        ready_attempts=await h.page.evaluate('()=>MYInvestWebPerformance.dataSnapshot()')
        kr=[x for x in h.requests if x['url']==KR]
        assert len(kr)==1 and 'endMs' not in kr[0],h.requests
        assert sum(x['url']==US for x in h.requests)==1
        if mode=='cancel':
            await h.page.get_by_role('button',name='미국',exact=True).click()
            await h.page.wait_for_function("()=>MYInvestWebPerformance.dataSnapshot().some(x=>x.market==='KR'&&x.status==='cancelled')")
            assert await h.page.locator('.stv2-mixed').count()==0
        else:
            wanted='failed' if mode=='failure' else 'ready'
            await h.page.wait_for_function("""s=>MYInvestWebPerformance.dataSnapshot().some(x=>x.market==='KR'&&x.period===20&&x.status===s)""",arg=wanted)
            text=await h.page.locator('.stv2-mixed > section').first.inner_text()
            assert '합성 산업' in text
            assert ('시계열 수신 또는 검증 실패' in text)==(mode=='failure')
            assert 'SPY 대비 20거래일' in await h.page.locator('.stv2-mixed > section').nth(1).inner_text()
        assert not h.errors,h.errors
        return {'case':mode,'USFinishesWhileKRBenchmarkPending':True,'KRBenchmarkCalls':1,'USBenchmarkCalls':1,
                'atUSReady':ready_attempts,'allAnalysis':await h.page.evaluate('()=>MYInvestWebPerformance.dataSnapshot()'),
                'trace':h.requests}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'public'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                print(json.dumps({'synthetic':True,'liveProviderCalls':0,
                    'cases':[await one(browser,artifact,tmp,x) for x in ('delay','failure','cancel')]},ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))

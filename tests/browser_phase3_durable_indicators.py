"""Read-only loopback fixture for last-mile stock/strategy/sector/chart reuse."""
import argparse
import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.async_api import async_playwright
from browser_performance_phase1 import Harness, ENDPOINT, build, fixed_feeds, FIXED_TIME, history_url, UI_KEY
from browser_phase2_screen_reuse import end, chart_requests
from public_integration_support import history

async def inspect(browser,artifact,tmp):
    feeds=fixed_feeds()
    url=history_url('AAPL')
    data=history('AAPL')
    item=data['chart']['result'][0]
    item['meta'].update(exchangeName='NMS',longName='Apple Inc.',instrumentType='EQUITY')
    feeds[url]={'text':json.dumps(data)}
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    metric="async ()=> (await InvestWorkflow.ensure({symbol:'AAPL'})).metrics"
    counters=lambda: h.page.evaluate("()=>({counts:MYInvestPublicTechnicalIndicatorsV1.stats(),stages:MYInvestPublicTechnicalIndicatorsV1.instrumentation()})")
    chart_count=lambda mark: sum(x.get('url')==url for x in h.requests[mark:])
    try:
        await h.page.clock.set_fixed_time(FIXED_TIME)
        await h.login('stocks')
        await h.page.evaluate("MYInvestStockSelection.open('AAPL',{peek:false,mode:'swing'})")
        await h.page.get_by_text('분석 완료 · 일봉',exact=False).first.wait_for()
        await h.page.wait_for_function("async ()=> (await MYInvestFinalPublicSeriesIdbV1.readStockTechnical('AAPL','AAPL'))?.fresh===true")
        before=await h.page.evaluate(metric)
        initial=await counters()
        assert initial['counts']['calls']==9,initial
        start=len(h.requests)
        async def delay_development_metadata(route):
            if route.request.method=='POST':
                try: body=route.request.post_data_json
                except Exception: body=None
                if body and body.get('action')=='appVersion': await asyncio.sleep(.45)
            await route.fallback()
        await h.page.route(h.endpoint,delay_development_metadata)
        await h.page.reload(wait_until='domcontentloaded')
        await h.page.get_by_text('분석 완료 · 일봉',exact=False).first.wait_for()
        await h.page.wait_for_function("()=>document.querySelector('#qi')?.textContent.includes('같은 원천 수신 자료')")
        assert before==await h.page.evaluate(metric)
        warm={**await counters(),'chartRequests':chart_count(start),'bootMetadataDelayMs':450}
        assert warm['counts']['calls']==0 and warm['stages']['restores']==1 and warm['chartRequests']==0,warm
        await h.page.get_by_role('button',name='이 종목 투자전략',exact=True).first.click()
        await h.page.locator('.workflow-conditional h3').first.wait_for()
        assert chart_count(start)==0 and (await counters())['counts']['calls']==0
        await h.page.clock.set_fixed_time('2026-11-17T03:01:00Z')
        item['indicators']['quote'][0]['volume'][-1]+=70000
        h.overrides[url]={'text':json.dumps(data)}
        new=await h.page.evaluate("async ()=> (await InvestWorkflow.ensure({symbol:'AAPL'},true)).metrics")
        assert {k:v for k,v in new.items() if k!='volumeRatio'}=={k:v for k,v in before.items() if k!='volumeRatio'}
        assert new['volumeRatio']!=before['volumeRatio']
        correction={**await counters(),'chartRequests':chart_count(start)}
        assert correction['counts']['calls']==1 and correction['chartRequests']==1,correction
        await h.page.wait_for_function("async ratio=> (await MYInvestFinalPublicSeriesIdbV1.readStockTechnical('AAPL','AAPL'))?.data?.metrics?.volumeRatio===ratio",arg=new['volumeRatio'])
        fresh=(await h.page.evaluate("async()=> (await MYInvestFinalPublicSeriesIdbV1.readStockTechnical('AAPL','AAPL',Date.now()+301000)).fresh"))
        assert fresh is False
        await h.page.evaluate("logout()")
        await h.page.wait_for_function("()=>DashboardShell.getStatus().authenticated===false")
        assert await h.page.evaluate("u=>MYInvestPublicOhlcvReceiptsV1.read(u)",url) is None
        return {'initial':initial,'reload_and_strategy':warm,'correction':correction,'expiredFailsFreshness':True,'logoutClearedMemory':True}
    finally:
        await h.close()

async def sectors(browser,artifact,tmp):
    h=await Harness(browser,artifact,fixed_feeds(),344).start_browser(tmp)
    ui=json.dumps({'market':'US','category':'theme','mode':'swing','period':'20d'})
    await h.page.add_init_script(f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)})")
    try:
        await h.page.clock.set_fixed_time(FIXED_TIME)
        await h.login('sectors')
        await end(h,expect='ready')
        url=history_url('SPY')
        assert await h.page.evaluate('u=>!!MYInvestPublicOhlcvReceiptsV1.read(u)',url)
        mark=len(h.requests)
        await h.page.evaluate("MYInvestStockSelection.open('SPY',{peek:false,mode:'swing'})")
        await h.page.wait_for_function('''()=>DashboardShell.getStatus().page==='stocks'&&
          [...document.querySelectorAll('.sva p')].some(x=>x.textContent.includes('분석 완료 · 일봉'))''')
        stages=await h.page.evaluate("MYInvestPublicTechnicalIndicatorsV1.instrumentation()")
        assert stages['memoryRawHits']==1 and not any(x.get('url')==url for x in h.requests[mark:]), (stages, chart_requests(h,mark))
        return {'symbol':'SPY','validatedRawReused':True,'duplicateChartRequests':0,'technicalMetricsStagedSeparately':True}
    finally:
        await h.close()

async def main(chromium):
    with TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'public';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=chromium)
            try: print(json.dumps({'stockStrategyAndChart':await inspect(browser,artifact,tmp),'sectorToStock':await sectors(browser,artifact,tmp)},indent=2))
            finally: await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args().chromium))

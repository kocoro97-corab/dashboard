"""Synthetic real IndexedDB -> Home/Market cards, including a document reload."""
import asyncio
import json
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, build, fixed_feeds

STAMP = '2026-12-10T08:45:00+09:00'
SEED = """async()=>{
 const at=Date.now();
 const kr=MyInvestKrxSavedClosePanel.sessionCalendar(at)?.latestCompletedDay;
 const us=MYInvestSectorClosedPreviewV1.session('US',at)?.date;
 if(kr!=='2026-12-09'||us!=='2026-12-09')return {kr,us};
 const days=['2026-12-08','2026-12-09'];
 const mk=(symbol,market,exchange,instrumentType,bars)=>({readAt:at-1000,series:{symbol,bars,
  times:days.map(d=>Date.parse(d+(market==='KR'?'T09:00:00+09:00':'T09:30:00-05:00'))/1000),
  get last(){return this.times.at(-1)*1000},volume:[null,null],currency:market==='KR'?'KRW':'USD',exchange,instrumentType,
  basisObservation:'raw',currentPrice:null,currentObservedAt:null,sessionDates:days,
  sessionProof:{status:'ready',zone:market==='KR'?'Asia/Seoul':'America/New_York',excludedOpenBars:0}}});
 const write=(market,series)=>MYInvestFinalPublicSeriesIdbV1.rememberGeneralSector({
  kind:'ordinary-app-validated',market,group:'theme',formula:MYInvestSectorPublicPreviewV1.FORMULA,
  at,session:MYInvestDataFreshnessPolicyV1.observationScope(market,at),series,pairs:[]
 },{market,group:'theme',period:'1d'});
 return Promise.all([
  write('KR',[mk('^KS11','KR','KSC','INDEX',[4300,4321]),mk('^KQ11','KR','KOE','INDEX',[850,876])]),
  write('US',[mk('^GSPC','US','SNP','INDEX',[5999,6123]),mk('SPY','US','PCX','ETF',[600,612])])
 ]);
}"""

class StoredOnlyMarket(Harness):
    async def _route(self, route):
        if route.request.url==self.endpoint and route.request.method=='POST':
            data=json.loads(route.request.post_data or '{}')
            if data.get('action')=='publicFetch' and '/api/polling/worldstock/index' in data.get('url',''):
                await route.fulfill(status=502,headers={'Access-Control-Allow-Origin':'https://kocoro97-corab.github.io'},
                    content_type='application/json',body='{"success":false,"code":"RELAY_PUBLIC_FAILED","layer":"relay"}')
                return
        await super()._route(route)

async def run():
    feeds={k:v for k,v in fixed_feeds().items() if not any(t in k for t in ('KS11','KQ11','GSPC'))}
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'site';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            h=await StoredOnlyMarket(browser,artifact,feeds,344).start_browser(tmp)
            try:
                p=h.page
                await p.clock.set_fixed_time(STAMP)
                await h.login('diagnostics')
                result=await p.evaluate(SEED)
                assert all(x['status']=='stored' for x in result), result
                await h.go('home')
                await p.locator('.homev4').get_by_text('Yahoo 일봉 저장 참고값',exact=False).first.wait_for()
                assert await p.locator('.homev4').get_by_text('4,321',exact=True).first.is_visible()
                assert await p.locator('.homev4').get_by_text('876',exact=True).first.is_visible()
                await p.locator('.homev4-switch').get_by_role('button',name='미국',exact=True).click()
                assert await p.locator('.homev4').get_by_text('6,123',exact=True).first.is_visible()
                await p.reload(wait_until='domcontentloaded')
                await p.locator('.homev4').get_by_text('Yahoo 일봉 저장 참고값',exact=False).first.wait_for()
                assert await p.evaluate("""()=>MYInvestWebPerformance.marketRestoreSnapshot().some(r=>r.entry===(performance.getEntriesByType('navigation')[0]?.type==='reload'?'reload':'unknown_document_entry')&&r.outcome==='hit'&&r.firstStoredDisplayMs!==null)""")
                await h.go('market')
                await p.locator('.miv-market').get_by_text('Yahoo 일봉 저장 참고값',exact=False).first.wait_for()
                assert await p.evaluate("""()=>MYInvestWebPerformance.marketRestoreSnapshot().some(r=>r.page==='market'&&r.entry==='menu_reentry'&&r.outcome==='hit'&&r.firstStoredDisplayMs!==null)""")
                print('PASS: local IndexedDB -> Home, reload, Market with exact KOSPI/KOSDAQ/S&P 500 references; no ETF substitution')
            finally:
                await h.close();await browser.close()

asyncio.run(run())

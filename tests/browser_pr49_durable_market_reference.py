"""Synthetic real IndexedDB -> Home/Market cards, including a document reload."""
import asyncio
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, build, fixed_feeds

STAMP = '2026-12-10T08:45:00+09:00'
SEED = """async()=>{
 const at=Date.now(),scope=MYInvestDataFreshnessPolicyV1.observationScope('KR',at);
 const day=MyInvestKrxSavedClosePanel.sessionCalendar(at)?.latestCompletedDay;
 if(day!=='2026-12-09')return {day};
 const times=['2026-12-08','2026-12-09'].map(d=>Date.parse(d+'T09:00:00+09:00')/1000);
 const mk=(symbol,instrumentType,bars)=>({readAt:at-1000,series:{symbol,bars,times,
  volume:[null,null],last:times.at(-1)*1000,currency:'KRW',exchange:'KSC',instrumentType,
  basisObservation:'raw',currentPrice:null,currentObservedAt:null,sessionDates:['2026-12-08',day],
  sessionProof:{status:'ready',zone:'Asia/Seoul',excludedOpenBars:0}}});
 return MYInvestFinalPublicSeriesIdbV1.rememberGeneralSector({
  kind:'ordinary-app-validated',market:'KR',group:'theme',formula:MYInvestSectorPublicPreviewV1.FORMULA,
  at,session:scope,series:[mk('^KS11','INDEX',[4300,4321]),mk('005930.KS','EQUITY',[50000,50100])],pairs:[]
 },{market:'KR',group:'theme',period:'1d'});
}"""

async def run():
    feeds={k:v for k,v in fixed_feeds().items() if 'KS11' not in k}
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'site';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
            try:
                p=h.page
                await p.clock.set_fixed_time(STAMP)
                await h.login('diagnostics')
                result=await p.evaluate(SEED)
                assert result['status']=='stored', result
                await h.go('home')
                await p.locator('.homev4').get_by_text('Yahoo 일봉 저장 참고값',exact=False).first.wait_for()
                assert await p.locator('.homev4').get_by_text('4,321',exact=True).first.is_visible()
                await p.reload(wait_until='domcontentloaded')
                await p.locator('.homev4').get_by_text('Yahoo 일봉 저장 참고값',exact=False).first.wait_for()
                assert await p.evaluate("""()=>MYInvestWebPerformance.marketRestoreSnapshot().some(r=>r.entry===(performance.getEntriesByType('navigation')[0]?.type==='reload'?'reload':'unknown_document_entry')&&r.outcome==='hit'&&r.firstStoredDisplayMs!==null)""")
                await h.go('market')
                await p.locator('.miv-market').get_by_text('Yahoo 일봉 저장 참고값',exact=False).first.wait_for()
                assert await p.evaluate("""()=>MYInvestWebPerformance.marketRestoreSnapshot().some(r=>r.page==='market'&&r.entry==='menu_reentry'&&r.outcome==='hit'&&r.firstStoredDisplayMs!==null)""")
                print('PASS: real test IndexedDB -> Home, reload, Market with labeled KOSPI reference only')
            finally:
                await h.close();await browser.close()

asyncio.run(run())

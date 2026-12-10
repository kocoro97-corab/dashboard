"""Synthetic: a verified private original survives a reload in this tab only (approved 2026-12-10).
No Google, GAS, NH or real report text."""
import asyncio,json,os,sys,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
from playwright.async_api import async_playwright
from build_dev_pages import build
from browser_private_original import PrivateHarness,TEXT,PRIMARY,READER,synthetic_feeds

KEY='myinvest_v2_dev:private-briefing-restore-v1'
SHOWN="()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')"

async def main():
 with tempfile.TemporaryDirectory() as temporary:
  artifact=Path(temporary)/'public';build(artifact,source_branch='fix/private-briefing-sheets-20261202',relay_endpoint=PRIMARY,private_briefing_endpoint=READER)
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True,executable_path=os.environ.get('MYINVEST_CHROMIUM'))
   try:
    for width in (1440,344):
     h=await PrivateHarness(browser,artifact,synthetic_feeds(),width,capability=True).start_browser(temporary)
     try:
      p=h.page
      await h.login('news');await p.wait_for_function(SHOWN)
      assert h.private_requests==['latest'],h.private_requests
      await p.wait_for_function('(k)=>!!sessionStorage.getItem(k)',arg=KEY)
      assert not await p.evaluate("()=>Object.keys(localStorage).some(k=>localStorage.getItem(k).includes('ChatGPT synthetic original'))"),'never in localStorage'
      # 1) reload within the 5-minute recheck window: shown from the tab store, no archive read
      started=time.perf_counter();await p.reload(wait_until='domcontentloaded');await p.wait_for_function(SHOWN,timeout=15000)
      restore_ms=round((time.perf_counter()-started)*1000)
      assert h.private_requests==['latest'],('reload must reuse the verified tab copy',h.private_requests)
      snap=await p.evaluate('MYInvestPrivateOriginalBriefing.restoreSnapshot()');assert snap['hits']==1,snap
      assert not await p.evaluate('window.__PRIVILEGE_CANARY===true')
      # 2) tampered copy is rejected and refetched, never displayed from storage
      await p.evaluate("(k)=>{const v=JSON.parse(sessionStorage.getItem(k));v.report.content=v.report.content.replace('synthetic','TAMPERED');sessionStorage.setItem(k,JSON.stringify(v))}",KEY)
      await p.reload(wait_until='domcontentloaded');await p.wait_for_function(SHOWN,timeout=15000)
      assert 'TAMPERED' not in await p.locator('body').inner_text()
      assert h.private_requests==['latest','latest'],('tampered copy must be refetched',h.private_requests)
      # 3) a stale (past recheck) copy is shown while the latest check runs, then replaced
      await p.evaluate("(k)=>{const v=JSON.parse(sessionStorage.getItem(k));v.checkedAt-=6*60000;v.report.observedAt-=6*60000;sessionStorage.setItem(k,JSON.stringify(v))}",KEY)
      await p.reload(wait_until='domcontentloaded');await p.wait_for_function(SHOWN,timeout=15000)
      await p.wait_for_function('()=>document.querySelector("[data-news-block=private-original] [role=status]")?.getAttribute("aria-busy")!=="true"')
      assert len(h.private_requests)==3,('stale copy must trigger one background check',h.private_requests)
      # 4) logout removes the copy; another tab-less login starts clean
      await p.evaluate('logout()');await p.wait_for_function('()=>!LS("invest_session_token")')
      assert await p.evaluate('(k)=>sessionStorage.getItem(k)===null',KEY),'logout must remove the tab copy'
      assert TEXT not in await p.locator('body').inner_text()
      assert not h.errors,h.errors
      print(json.dumps({'width':width,'status':'PASS','scope':'SYNTHETIC_PRIVATE_RELOAD_RESTORE','reloadDisplayMs':restore_ms,'reloadArchiveReads':0,
                        'tamperRefetch':True,'staleBackgroundCheck':True,'logoutClears':True,'localStorageCopies':0,'actualGoogleCalls':0}))
     finally:await h.close()
   finally:await browser.close()
if __name__=='__main__':asyncio.run(main())

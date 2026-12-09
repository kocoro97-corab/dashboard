"""Synthetic news/strategy viewer lifecycle only; no live Google or NH calls."""
import asyncio,hashlib,json,os,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
from playwright.async_api import async_playwright
from build_dev_pages import build
from browser_private_original import PrivateHarness,TEXT,PRIMARY,READER,synthetic_feeds

async def main():
 with tempfile.TemporaryDirectory() as temporary:
  artifact=Path(temporary)/'public';build(artifact,source_branch='fix/private-briefing-sheets-20261202',relay_endpoint=PRIMARY,private_briefing_endpoint=READER)
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True,executable_path=os.environ.get('MYINVEST_CHROMIUM'))
   try:
    for width in (1440,690,344):
     h=await PrivateHarness(browser,artifact,synthetic_feeds(),width,capability=True).start_browser(temporary)
     try:
      await h.login('news');news=h.page.locator('[data-news-block="private-original"] pre')
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert await news.text_content()==TEXT
      assert h.private_requests==['latest'],h.private_requests
      await h.go('strategy');strategy=h.page.locator('[data-strategy-block="private-original"]')
      await h.page.wait_for_function("()=>document.querySelector('[data-strategy-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      raw=await strategy.locator('pre').text_content();assert raw==TEXT
      assert hashlib.sha256(raw.encode()).hexdigest()==hashlib.sha256(TEXT.encode()).hexdigest()
      assert '오늘 검증 저장본 없음' in await strategy.inner_text()
      assert not await h.page.evaluate('window.__PRIVILEGE_CANARY===true')
      assert await h.page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
      assert h.private_requests==['latest'],'news-to-strategy must reuse the verified session original'
      await h.go('home');assert await strategy.count()==0;assert TEXT not in await h.page.locator('body').inner_text()
      await h.go('strategy');await h.page.wait_for_function("()=>document.querySelector('[data-strategy-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert h.private_requests==['latest'],'remount must not repeat the same archive read'
      async with h.page.expect_response(lambda r:r.url==READER and r.request.method=='POST' and json.loads(r.request.post_data or '{}').get('action')=='privateMorningBriefing'):
       await h.page.locator('[data-strategy-block=private-original] button').click()
      await h.page.locator('[data-strategy-block=private-original] button').first.wait_for()
      await h.page.wait_for_function("()=>document.querySelector('[data-strategy-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert h.private_requests==['latest','latest'],'manual refresh must fetch'
      async with h.page.expect_response(lambda r:r.url==READER and r.request.method=='POST' and json.loads(r.request.post_data or '{}').get('action')=='privateMorningBriefing'):
       await h.page.evaluate('manualRefresh()')
      await h.page.wait_for_function("()=>document.querySelector('[data-strategy-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==3,('strategy toolbar refresh must fetch',h.private_requests)
      await h.go('news');await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==3,'news remount must reuse refreshed original'
      async with h.page.expect_response(lambda r:r.url==READER and r.request.method=='POST' and json.loads(r.request.post_data or '{}').get('action')=='privateMorningBriefing'):
       await h.page.evaluate('manualRefresh()')
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==4,('news toolbar refresh must fetch',h.private_requests)
      await h.page.evaluate('logout()');await h.page.wait_for_function('()=>!LS("invest_session_token")&&DashboardShell.getStatus().page===null')
      assert TEXT not in await h.page.locator('body').inner_text();assert not h.errors,h.errors
      await h.login('news');await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==5,'logout/re-login must discard shared originals'
      print(json.dumps({'width':width,'status':'PASS','scope':'SYNTHETIC_NEWS_STRATEGY_ROUTES','sameRawHash':True,'routeReads':1,'manualRefreshReads':3,'reloginRead':1,'staleNotice':True,'noOverflow':True,'logoutClear':True,'actualGoogleCalls':0,'actualNhCalls':0}))
     finally:await h.close()
   finally:await browser.close()
if __name__=='__main__':asyncio.run(main())

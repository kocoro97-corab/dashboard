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
      raw=await news.text_content();assert hashlib.sha256(raw.encode()).hexdigest()==hashlib.sha256(TEXT.encode()).hexdigest()
      assert '오늘 검증 저장본 없음' in await h.page.locator('[data-news-block="private-original"]').inner_text()
      assert not await h.page.evaluate('window.__PRIVILEGE_CANARY===true')
      await h.go('strategy')
      strategy=h.page.locator('[data-strategy-block="private-original"]')
      link=h.page.locator('[data-briefing-navigation="news"]')
      await link.wait_for()
      assert await strategy.count()==0
      assert TEXT not in await h.page.locator('body').inner_text()
      assert await link.get_attribute('href')=='#/news'
      assert await h.page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
      assert h.private_requests==['latest'],'strategy must not read private originals'
      await h.page.evaluate('manualRefresh()')
      await h.go('home');assert await link.count()==0;assert TEXT not in await h.page.locator('body').inner_text()
      await h.go('strategy');await link.wait_for()
      assert h.private_requests==['latest'],'strategy refresh and remount must not read private originals'
      await link.click()
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==1,'news remount must reuse verified original'
      async with h.page.expect_response(lambda r:r.url==READER and r.request.method=='POST' and json.loads(r.request.post_data or '{}').get('action')=='privateMorningBriefing'):
       await h.page.locator('[data-news-block=private-original] button').first.click()
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==2,'news viewer refresh must fetch'
      async with h.page.expect_response(lambda r:r.url==READER and r.request.method=='POST' and json.loads(r.request.post_data or '{}').get('action')=='privateMorningBriefing'):
       await h.page.evaluate('manualRefresh()')
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==3,('news toolbar refresh must fetch',h.private_requests)
      await h.page.evaluate('logout()');await h.page.wait_for_function('()=>!LS("invest_session_token")&&DashboardShell.getStatus().page===null')
      assert TEXT not in await h.page.locator('body').inner_text();assert not h.errors,h.errors
      await h.login('news');await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      assert len(h.private_requests)==4,'logout/re-login must discard shared originals'
      print(json.dumps({'width':width,'status':'PASS','scope':'SYNTHETIC_NEWS_STRATEGY_ROUTES','sameRawHash':True,'routeReads':1,'manualRefreshReads':2,'strategyReads':0,'reloginRead':1,'staleNotice':True,'noOverflow':True,'logoutClear':True,'actualGoogleCalls':0,'actualNhCalls':0}))
     finally:await h.close()
   finally:await browser.close()
if __name__=='__main__':asyncio.run(main())

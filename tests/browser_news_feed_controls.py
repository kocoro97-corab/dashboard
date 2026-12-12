"""Real news transport/renderer contracts using synthetic RSS only."""
import asyncio,json,os,tempfile
from pathlib import Path
from datetime import datetime,timedelta,timezone
from email.utils import format_datetime
from playwright.async_api import async_playwright
from browser_private_original import PrivateHarness,PRIMARY,READER,TEXT
from public_integration_support import synthetic_feeds
from build_dev_pages import build

class NewsHarness(PrivateHarness):
 def __init__(self,*args,**kwargs):
  super().__init__(*args,**kwargs);self.news_state='failed';self.news_calls=0;self.news_delay=0
 async def _route(self,r):
  if r.request.url==PRIMARY and r.request.method=='POST':
   body=json.loads(r.request.post_data or '{}')
   if body.get('action')=='appVersion':
    await r.fulfill(status=200,headers={'Access-Control-Allow-Origin':'https://kocoro97-corab.github.io'},json={'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging','gatewayVersion':2,'storeEngine':'account-store-v2','relayProfile':'persistent','scriptHash':'a'*64,'sheetHash':'b'*64,'sourceDigest':'c'*64,'developmentPublicMarket':True,'developmentPrivateBriefings':True,'features':[],'developmentPrivateBriefingAuthority':'gas-login-owner-v1','developmentPrivateBriefingRevision':'d'*32,'privateBriefingRelayFeatures':['privateMorningBriefing']})
    return
   if body.get('action')=='publicFetch' and body.get('url','').startswith('https://news.google.com/rss/search?'):
    self.news_calls+=1;state=self.news_state
    if self.news_delay:await asyncio.sleep(self.news_delay)
    headers={'Access-Control-Allow-Origin':'https://kocoro97-corab.github.io'}
    if state=='failed':await r.fulfill(status=200,headers=headers,json={'success':False,'code':'RELAY_UPSTREAM_NETWORK'});return
    now=datetime.now(timezone.utc)
    items='' if state=='empty' else ''.join('<item><title>'+title+'</title><link>https://example.invalid/'+key+'</link><source>Synthetic</source><pubDate>'+date+'</pubDate></item>' for title,key,date in [('Today synthetic','today',format_datetime(now)),('Yesterday synthetic','old',format_datetime(now-timedelta(days=1))),('Undated synthetic','unknown','')])
    await r.fulfill(status=200,headers=headers,json={'success':True,'text':'<rss><channel>'+items+'</channel></rss>'});return
  await super()._route(r)

async def main():
 with tempfile.TemporaryDirectory() as tmp:
  artifact=Path(tmp)/'artifact';build(artifact,source_branch='fix/private-briefing-sheets-20261202',relay_endpoint=PRIMARY,private_briefing_endpoint=READER)
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True,executable_path=os.environ.get('MYINVEST_CHROMIUM'))
   try:
    for width in (1440,690,344):
     h=await NewsHarness(browser,artifact,synthetic_feeds(),width,capability=True).start_browser(tmp)
     try:
      await h.page.goto('https://kocoro97-corab.github.io/dashboard-v2-dev/index.html#/news',wait_until='domcontentloaded')
      await h.page.wait_for_selector('#devBanner');await h.page.locator('#authId').fill('synthetic');await h.page.locator('#authPw').fill('SYNTHETIC_PRIVATE_PASSWORD');await h.page.locator('#authSubmitBtn').click();await h.page.wait_for_selector('#dashboardNav')
      live=h.page.locator('[data-news-block=live-news]');state=live.locator('[role=status]')
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=live-news] [role=status]')?.textContent.includes('원천 수신 실패')")
      assert h.news_calls==2;assert await live.locator('.news').count()==0
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')")
      private_reads=len(h.private_requests)
      h.news_state='ready';h.news_delay=.5
      await live.get_by_role('button',name='오늘의 뉴스',exact=True).click()
      assert await live.get_attribute('aria-busy')=='true'
      await live.get_by_role('button',name='최근 수신 뉴스',exact=True).click()
      await live.get_by_role('button',name='오늘의 뉴스',exact=True).click()
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=live-news]')?.getAttribute('aria-busy')==='false'&&document.querySelectorAll('[data-news-block=live-news] .news').length===6")
      assert h.news_calls==4,'rapid filters must join a single two-source inquiry'
      assert await live.locator('.news:visible').count()==1
      assert await live.get_by_role('button',name='오늘의 뉴스',exact=True).get_attribute('aria-pressed')=='true'
      await live.get_by_role('button',name='최근 수신 뉴스',exact=True).click()
      assert await live.locator('.news:visible').count()==3;assert h.news_calls==4
      assert '오늘 1건' in await state.inner_text()
      assert '동일 기사 3건 중복 통합' in await state.inner_text()
      # Scope filters operate only on already received articles, not a fresh
      # provider query or a private briefing request.
      for label in ('보유종목 언급','관심종목 언급'):
       await live.get_by_role('button',name=label,exact=True).click()
       assert await live.locator('.news:visible').count()==0
       assert await live.get_by_role('button',name=label,exact=True).get_attribute('aria-pressed')=='true'
       assert h.news_calls==4
      await live.get_by_role('button',name='전체 기사',exact=True).click()
      assert await live.locator('.news:visible').count()==3
      assert h.news_calls==4
      assert len(h.private_requests)==private_reads,'article filters must not reread private AI originals'
      h.news_state='failed';h.news_delay=0
      await live.get_by_role('button',name='기사 다시 조회').click()
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=live-news]')?.getAttribute('aria-busy')==='false'&&document.querySelector('[data-news-block=live-news] [role=status]')?.textContent.includes('원천 수신 실패')")
      assert await live.locator('.news:visible').count()==3,'failed retry preserves prior articles'
      assert h.news_calls==6
      h.news_state='empty'
      await live.get_by_role('button',name='기사 다시 조회').click()
      await h.page.wait_for_function("()=>document.querySelector('[data-news-block=live-news] [role=status]')?.textContent.includes('조회 완료 · 수신 기사 0건')")
      assert await live.locator('.news').count()==0;assert h.news_calls==8
      await h.page.evaluate('MYINVEST_TRANSPORT_CONFIG.publicMarket=false')
      await live.get_by_role('button',name='기사 다시 조회').click()
      assert '공개 뉴스 연결이 활성화되지' in await state.inner_text();assert h.news_calls==8
      assert not h.errors,h.errors
      assert await h.page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
      print(json.dumps({'status':'PASS','width':width,'scope':'SYNTHETIC_RSS_REAL_TRANSPORT_RENDERER','initialFailure':True,'emptyClickFetches':True,'busyJoin':True,'todayVisible':1,'recentVisible':3,'crossFeedDuplicatesHidden':3,'filterOnlyExtraReads':0,'failedRetryPreserves':True,'normalEmptyDistinct':True,'disabledDistinct':True,'extraPrivateReads':0,'pageErrors':0,'actualNhCalls':0,'actualProviderCalls':0}))
     finally:await h.close()
   finally:await browser.close()
if __name__=='__main__':asyncio.run(main())

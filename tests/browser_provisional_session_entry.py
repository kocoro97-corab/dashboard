"""Synthetic: on reload the public screens open before the server re-verifies the session
(approved 2026-12-10). Admin controls and the private original wait for VERIFIED; a rejected
session still logs out and clears the screen. No Google, GAS, NH or real report text."""
import asyncio,json,os,sys,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
from playwright.async_api import async_playwright
from build_dev_pages import build
from browser_private_original import PrivateHarness,TEXT,PRIMARY,READER,synthetic_feeds

SHOWN="()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')"
APP_OPEN="()=>getComputedStyle(document.getElementById('appContainer')).display!=='none'"

class HoldingHarness(PrivateHarness):
 def __init__(self,*args,**kwargs):
  super().__init__(*args,**kwargs);self.hold=None;self.reject=False;self.session_checks=0;self.reader_hold=None
 async def _route(self,route):
  request=route.request
  if request.url==READER and request.method=='POST' and self.reader_hold is not None and json.loads(request.post_data or '{}').get('action')=='appVersion':
   await self.reader_hold.wait()
  if request.url==self.endpoint and request.method=='POST':
   if json.loads(request.post_data or '{}').get('action')=='sessionInfo':
    self.session_checks+=1
    if self.hold is not None:await self.hold.wait()
    if self.reject:
     await route.fulfill(status=401,headers={'Access-Control-Allow-Origin':'https://kocoro97-corab.github.io','Cache-Control':'no-store'},
                         json={'success':False,'code':'AUTH_REQUIRED'});return
  await super()._route(route)

async def provisional_state(p):
 return await p.evaluate("""()=>({flag:window.MYINVEST_SESSION_PROVISIONAL===true,
  admin:getComputedStyle(document.getElementById('adminBtn')).display,
  guard:getComputedStyle(document.getElementById('authGuard')).display,
  privateShown:!!document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original'),
  state:window.DevelopmentSession?.getStatus?.().state})""")

async def main():
 with tempfile.TemporaryDirectory() as temporary:
  artifact=Path(temporary)/'public';build(artifact,source_branch='fix/private-briefing-sheets-20261202',relay_endpoint=PRIMARY,private_briefing_endpoint=READER)
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True,executable_path=os.environ.get('MYINVEST_CHROMIUM'))
   try:
    for width in (1440,344):
     h=await HoldingHarness(browser,artifact,synthetic_feeds(),width,capability=True).start_browser(temporary)
     try:
      p=h.page
      await h.login('news');await p.wait_for_function(SHOWN)
      verified_admin=await p.evaluate("getComputedStyle(document.getElementById('adminBtn')).display")
      reads=list(h.private_requests)
      # 1) session check held: the dashboard opens provisionally, admin and private wait
      h.hold=asyncio.Event();checks=h.session_checks
      started=time.perf_counter();await p.reload(wait_until='domcontentloaded')
      await p.wait_for_function(APP_OPEN,timeout=15000);open_ms=round((time.perf_counter()-started)*1000)
      await p.wait_for_function('()=>window.MYINVEST_SESSION_PROVISIONAL===true')
      await asyncio.sleep(1.0)
      s=await provisional_state(p)
      assert s['flag'] and s['guard']=='none' and s['admin']=='none',s
      assert not s['privateShown'],('private original must wait for VERIFIED',s)
      assert h.private_requests==reads,('no private read before VERIFIED',h.private_requests)
      assert h.session_checks==checks+1,h.session_checks
      # 2) release: verified, private original restored from the tab copy, admin as the server says
      h.hold.set();h.hold=None
      await p.wait_for_function('()=>window.MYINVEST_SESSION_PROVISIONAL===false',timeout=15000)
      await p.wait_for_function(SHOWN,timeout=15000)
      assert await p.evaluate("getComputedStyle(document.getElementById('adminBtn')).display")==verified_admin
      assert h.private_requests==reads,('verified reload reuses the tab copy',h.private_requests)
      # 3) the private reader probe (~3s live) no longer delays the public start-up
      h.reader_hold=asyncio.Event()
      await p.reload(wait_until='domcontentloaded')
      await p.wait_for_function('()=>MYINVEST_TRANSPORT_CONFIG.connectionPending===false&&window.MYINVEST_SESSION_PROVISIONAL===false',timeout=15000)
      assert await p.evaluate('()=>MYINVEST_TRANSPORT_CONFIG.privateBriefings===false'),'capability stays off until the reader answers'
      assert not (await provisional_state(p))['privateShown']
      h.reader_hold.set();h.reader_hold=None
      await p.wait_for_function('()=>MYINVEST_TRANSPORT_CONFIG.privateBriefings===true',timeout=15000)
      await p.wait_for_function(SHOWN,timeout=15000)
      # 4) rejected: provisional screen is withdrawn and the session ends
      h.hold=asyncio.Event();h.reject=True
      await p.reload(wait_until='domcontentloaded')
      await p.wait_for_function(APP_OPEN,timeout=15000)
      h.hold.set();h.hold=None
      await p.wait_for_function("()=>!LS('invest_session_token')",timeout=15000)
      await p.wait_for_function("()=>getComputedStyle(document.getElementById('appContainer')).display==='none'",timeout=15000)
      assert await p.evaluate("()=>window.MYINVEST_SESSION_PROVISIONAL!==true")
      assert TEXT not in await p.locator('body').inner_text()
      assert await p.evaluate("()=>Object.keys(sessionStorage).every(k=>!sessionStorage.getItem(k).includes('ChatGPT synthetic original'))")
      assert not await p.evaluate('window.__PRIVILEGE_CANARY===true')
      assert not h.errors,h.errors
      print(json.dumps({'width':width,'status':'PASS','scope':'SYNTHETIC_PROVISIONAL_SESSION_ENTRY','provisionalOpenMs':open_ms,
                        'adminHiddenUntilVerified':True,'privateWaitsForVerified':True,'rejectedLogsOut':True,'readerProbeParallel':True,'actualGoogleCalls':0}))
     finally:await h.close()
   finally:await browser.close()
if __name__=='__main__':asyncio.run(main())

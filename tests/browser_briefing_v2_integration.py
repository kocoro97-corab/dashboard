"""Offline browser integration for the opt-in dual briefing viewer."""
import asyncio,hashlib,json,os,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
from playwright.async_api import async_playwright
from build_dev_pages import build
from browser_private_original import PrivateHarness,PRIMARY,READER,synthetic_feeds,TEXT
DAY='2026-12-09'
EXTRA='12345678-1234-1234-1234-123456789abc'
PAYLOAD='수시 합성 원문\n<script>window.__BRIEF_V2_CANARY=true</script>'
REG='정기 합성 원문'
def metadata(identifier,text,regular):
 return {'id':identifier,'date':DAY,'kind':'regular' if regular else 'intraday',
 'generatedAt':None if regular else DAY+'T04:00:00Z','status':'VERIFIED',
 'savedAt':DAY+('T00:30:00Z' if regular else 'T04:05:00Z'),'utf8Bytes':len(text.encode()),
 'sha256':hashlib.sha256(text.encode()).hexdigest(),'partCount':1}

class MultiHarness(PrivateHarness):
 def __init__(self,*args,**kwargs):
  super().__init__(*args,**kwargs);self.multi=[]
 async def _route(self,route):
  if route.request.url==READER and route.request.method=='POST':
   q=json.loads(route.request.post_data or '{}')
   h={'Access-Control-Allow-Origin':'https://kocoro97-corab.github.io','Cache-Control':'no-store'}
   if q.get('action')=='appVersion':
    return await route.fulfill(status=200,headers=h,json={'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging',
      'gatewayVersion':2,'storeEngine':'account-store-v2','relayProfile':'persistent','scriptHash':'a'*64,
      'sheetHash':'b'*64,'sourceDigest':'c'*64,'developmentPrivateBriefings':True,
      'developmentPrivateBriefingAuthority':'gas-login-owner-v1','developmentPrivateBriefingRevision':'d'*32,
      'privateBriefingRelayFeatures':['privateMorningBriefing','privateMorningBriefingV2']})
   if q.get('action')=='privateMorningBriefing' and q.get('schemaVersion')==2:
    assert self.owner_attested and 'token' not in q and route.request.headers['authorization'].startswith('Bearer ')
    self.multi.append(q['mode'])
    e,r=metadata(EXTRA,PAYLOAD,False),metadata('regular:'+DAY,REG,True)
    selected=q.get('id',EXTRA); m,v=(r,REG) if selected==r['id'] else (e,PAYLOAD)
    return await route.fulfill(status=200,headers=h,json={'success':True,'schemaVersion':2,'private':True,'cacheable':False,
       'records':[e,r],'latestId':EXTRA,'report':{**m,'content':v,'format':'verbatim-text','origin':'scheduled-task-archive-unverified'}})
  return await super()._route(route)

async def main():
 with tempfile.TemporaryDirectory() as tmp:
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True,executable_path=os.environ.get('MYINVEST_CHROMIUM'))
   for enabled in (False,True):
    public=Path(tmp)/('preview' if enabled else 'default')
    build(public,source_branch='fix/private-briefing-sheets-20261202',relay_endpoint=PRIMARY,
          private_briefing_endpoint=READER,enable_multi_briefing_preview=enabled)
    for width in (1440,690,344):
     h=await MultiHarness(browser,public,synthetic_feeds(),width,capability=True).start_browser(tmp)
     try:
      await h.login('news')
      if not enabled:
       await h.page.wait_for_function("""()=>document.querySelector('[data-news-block=private-original] pre')?.textContent.includes('ChatGPT synthetic original')""")
       assert not h.multi
      else:
       view=h.page.locator('[data-news-block="private-original"]')
       await view.get_by_text('SHA-256 대조 완료 · 읽기 전용').wait_for()
       assert '수시 합성 원문' in await view.inner_text()
       assert not await h.page.evaluate('window.__BRIEF_V2_CANARY===true')
       assert h.multi==['latest'],h.multi
       await h.go('strategy')
       assert await h.page.locator('[data-strategy-block="private-original"]').count()==0
       assert h.multi==['latest'],h.multi
       await h.go('news')
       view=h.page.locator('[data-news-block="private-original"]')
       await view.get_by_text('SHA-256 대조 완료 · 읽기 전용').wait_for()
       assert h.multi==['latest'],h.multi
       await view.get_by_role('combobox',name='정기·수시 브리핑 선택').select_option('regular:'+DAY)
       await view.get_by_text(REG,exact=True).wait_for()
       assert h.multi==['latest','id'],h.multi
       await h.page.evaluate('MYInvestPrivateBriefingHost.clearSessionCache()')
       assert REG not in await view.inner_text()
      print(json.dumps({'width':width,'preview':enabled,'result':'PASS'}),flush=True)
     finally:await h.close()
   # A verified non-admin login must not even request the V2 archive.
   h=await MultiHarness(browser,public,synthetic_feeds(),344,capability=True).start_browser(tmp)
   h.owner_allowed=False;h.reported_admin=False
   try:
    await h.login('news')
    view=h.page.locator('[data-news-block="private-original"]')
    await view.locator('.mipr1').wait_for()
    assert await h.page.evaluate("LS('invest_is_admin')")== 'false'
    assert not h.multi
    assert PAYLOAD not in await view.inner_text()
    print(json.dumps({'width':344,'nonAdminUsesLegacy':True,'v2Requests':0}))
   finally:await h.close()
   await browser.close()
if __name__=='__main__':asyncio.run(main())

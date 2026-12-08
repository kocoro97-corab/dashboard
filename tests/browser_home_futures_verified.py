"""Home's NH read uses the existing local Worker bridge, no upstream/account I/O."""
import asyncio,json,os,sys,tempfile
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
from build_dev_pages import build
from public_integration_support import Harness,synthetic_feeds,ENDPOINT

async def main():
 with tempfile.TemporaryDirectory() as tmp:
  artifact=Path(tmp)/'public';build(artifact,relay_endpoint=ENDPOINT)
  fixture=Path(tmp)/'future.json'
  fixture.write_text(json.dumps([{'data':{'k3':{'p':820,'prev':817,'code':'A016C000','name':'코스피200 선물','expiry':'20261210','contractVerified':True,'observedAt':1794981044000},'k4':{'p':1234.5,'prev':1200,'code':'A066C000','name':'코스닥150 선물','expiry':'20261210','contractVerified':True,'observedAt':1794981044000}}}]))
  os.environ['MYINVEST_TEST_FUTURE_FIXTURE']=str(fixture)
  os.environ['MYINVEST_TEST_FIXED_TIME']='2026-11-18T05:53:00Z'
  class FutureHarness(Harness):
   async def _route(self,r):
    if r.request.url==self.endpoint and r.request.method=='POST':
     data=json.loads(r.request.post_data or '{}')
     if data.get('action')=='nhQuotes': batches.append(tuple((x['k'],x['c']) for x in data['items']))
    return await super()._route(r)
  batches=[]
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True)
   h=await FutureHarness(browser,artifact,synthetic_feeds(),344).start_browser(tmp)
   try:
    await h.page.clock.set_fixed_time('2026-11-18T05:53:00Z')
    await h.login('diagnostics');await h.go('home')
    await h.page.wait_for_function('()=>Q.k4?.p===1234.5')
    assert batches==[(('k3','A01'),('k4','A06'))],batches
    assert await h.page.get_by_text('1,234.5',exact=False).first.is_visible()
    assert not any(x['action'] in ('nhAccounts','saveExternalHoldings','order') for x in h.requests)
    print('PASS home verified KOSPI/KOSDAQ futures in one sanctioned NH batch')
   finally:
    await h.close();await browser.close()
asyncio.run(main())

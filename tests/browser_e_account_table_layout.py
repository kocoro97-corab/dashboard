"""Actual packaged UI at PC and Fold-like widths; all data are fixtures."""
import asyncio
import json
from pathlib import Path
import tempfile

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds


async def observe(browser, artifact, tmp):
    h=await Harness(browser,artifact,fixed_feeds(),1440,private_reads=True).start_browser(tmp)
    p=h.page
    rows=[]
    try:
        await p.clock.install(time=FIXED_TIME)
        await h.login('accounts/holdings')
        await p.get_by_role('region',name='계좌별 원본 보유종목 표').get_by_text('Synthetic domestic',exact=True).wait_for()
        for path,label in [('holdings','계좌별 원본 보유종목 표'),('nh','일반계좌 보유종목 표')]:
            if path=='nh':
                await p.locator('a[data-account-tab="nh"]').click()
                await p.wait_for_function("()=>DashboardShell.getStatus().path==='/accounts/nh'")
            region=p.get_by_role('region',name=label)
            await region.get_by_text('Synthetic domestic',exact=True).wait_for()
            await region.evaluate("el=>{window.savedAccountTableRow=[...el.querySelectorAll('tr')].find(row=>row.textContent.includes('Synthetic domestic'))}")
            for width,height in ((1440,1000),(690,882),(344,882),(690,882)):
                start=len(h.requests)
                await p.set_viewport_size({'width':width,'height':height})
                await p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
                state=await region.evaluate("""el=>{
                  const row=[...el.querySelectorAll('tr')].find(row=>row.textContent.includes('Synthetic domestic'));
                  const nav=document.getElementById('dashboardNav'), selected=nav.querySelector('[aria-current="page"]'), navBox=nav.getBoundingClientRect(), active=selected.getBoundingClientRect();
                  return {navRows:new Set([...nav.querySelectorAll('a')].map(a=>a.getBoundingClientRect().top)).size,
                    activeVisible:active.left>=navBox.left-1&&active.right<=navBox.right+1,
                    layoutWidth:document.documentElement.scrollWidth,width:innerWidth,
                    rowsHaveNativeDisplay:getComputedStyle(row).display==='table-row',
                    noCellDecorations:!row.querySelector('[data-column-label]'),
                    tableOverflow:el.scrollWidth>el.clientWidth, contained:getComputedStyle(el).overflowX==='auto',
                    focusable:el.tabIndex===0, rowPreserved:row===window.savedAccountTableRow,
                    cellCount:row.cells.length};
                }""")
                assert state['navRows']==1 and state['activeVisible'],state
                assert state['layoutWidth']<=width+1 and state['width']==width,state
                assert state['rowsHaveNativeDisplay'] and state['noCellDecorations'] and state['contained'],state
                assert state['focusable'] and state['rowPreserved'] and state['cellCount']==(15 if path=='holdings' else 10),state
                if width==344:
                    assert state['tableOverflow'],state
                assert not any(r['action'] in {'nhAccounts','nhExternalQuotes','externalHoldings','externalAccounts'} for r in h.requests[start:]), h.requests[start:]
                rows.append({'path':path,**state})
        assert not h.errors,h.errors
        assert not any(r['action'] in {'order','saveExternalHoldings','saveExternalAccounts','restoreExternalHoldings'} for r in h.requests)
        return {'synthetic':True,'actualProviderCalls':0,'layout':rows}
    finally:
        await h.close()


async def main():
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            try:
                print(json.dumps(await observe(browser,artifact,tmp),ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    asyncio.run(main())

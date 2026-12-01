"""Actual Chromium, synthetic-only smoke. Never use a published/static live build."""
import argparse
import asyncio
import json
from pathlib import Path
import sys
import tempfile
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from build_dev_pages import build
from public_integration_support import ENDPOINT, Harness

INSERT = """() => {
  const rec = (id, more={}) => ({
    id, symbol:id, tradeDate:'2026-11-27', strategy:'검증 모의',
    industry:'반도체', market:'KR', scope:'new', style:'day', status:'closed',
    signalAt:'2026-11-27T01:00:00Z', entryAt:'2026-11-27T01:01:00Z',
    exitAt:'2026-11-27T01:10:00Z', netReturn:0.01, ...more
  });
  window.__strategyFixture = {
    schemaVersion:1, status:'ready', source:'backtest',
    asOf:'2026-11-27T16:30:00Z',expiresAt:'2026-11-27T18:00:00Z',
    records:[rec('NEW_FIXTURE'),rec('HELD_FIXTURE',{scope:'holding',style:'swing'})]
  };
  window.MYInvestStrategyPerformanceSourceV1=Object.freeze({getSnapshot:()=>window.__strategyFixture});
}"""

async def one(browser, artifact, tmp, width, height):
    h = await Harness(browser, artifact, {}, width, height=height).start_browser(tmp)
    p = h.page
    try:
        await p.clock.set_fixed_time('2026-11-27T17:00:00Z')
        await h.login('strategy')
        await p.get_by_role('link', name='과거 전략 성과 보기').click()
        await p.wait_for_function("DashboardShell.getStatus().path==='/performance'")
        panel = p.locator('[data-strategy-performance=v1]')
        await panel.get_by_text('검증된 전략 기록이 아직 연결되지 않았습니다.').wait_for()
        assert await panel.get_by_text('최대낙폭', exact=False).count() == 0
        await p.wait_for_function("""()=>{
            const s=DashboardTransport.readState();return !s.queued&&!s.active
        }""")
        before = len(h.requests)
        await p.evaluate(INSERT)
        await p.evaluate('DashboardShell.refresh()')
        await panel.get_by_text('2026-11-27 · NEW_FIXTURE', exact=True).wait_for()
        assert await panel.get_by_text('HELD_FIXTURE', exact=False).count() == 0
        await panel.get_by_label('전략 구분').select_option('holding')
        await panel.get_by_text('2026-11-27 · HELD_FIXTURE', exact=True).wait_for()
        assert await panel.get_by_text('NEW_FIXTURE', exact=False).count() == 0
        assert await panel.get_by_label('시장', exact=True).evaluate("n=>n.getBoundingClientRect().height >= 44")
        overflow = await p.evaluate("""()=>{
            const p=document.querySelector('#pageViewport');
            const w=document.querySelector('[data-strategy-performance=v1]');
            return {shell:p.scrollWidth-p.clientWidth,panel:w.scrollWidth-w.clientWidth};
        }""")
        assert max(overflow.values())<=1,overflow
        await p.evaluate("window.__strategyFixture.expiresAt='2026-11-27T16:40:00Z'; DashboardShell.refresh()")
        await panel.get_by_text('기록의 표시 유효기간이 지났습니다.', exact=False).wait_for()
        assert await panel.get_by_text('HELD_FIXTURE', exact=False).count() == 0
        assert len(h.requests) == before, h.requests[before:]
        await p.evaluate('logout()')
        await p.wait_for_function("DashboardShell.getStatus().page===null")
        assert await panel.count()==0
        assert not h.errors,h.errors
        return {'width':width,'height':height,'overflow':overflow,'performanceRouteRelayCalls':0}
    finally:
        await h.close()

async def main(chromium):
    with tempfile.TemporaryDirectory() as temp:
        artifact=Path(temp)/'public'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=chromium)
            try:
                rows=[await one(browser,artifact,temp,w,h) for w,h in [(320,880),(344,882),(690,882),(1440,1000)]]
                print(json.dumps({'synthetic':True,'physicalFold6':False,'realApiCalls':0,'rows':rows},indent=2))
            finally:
                await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--chromium')
    asyncio.run(main(p.parse_args().chromium))

"""Only synthetic scoped data. Hits no real rank provider, account or storage."""
import argparse
import asyncio
import json
from pathlib import Path
import tempfile

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, TRACE, add_formula_probe, build
from browser_phase2_screen_reuse import setup, end

FIXTURE = """() => {
 const marketData = {};
 const now = Date.now();
 for (const market of ['KR','US']) {
   const kr=market==='KR',venues=kr?['KOSPI','KOSDAQ']:['NASDAQ'];
   const rows=Array.from({length:24},(_,i)=>({
     symbol:kr?(i===23?'0130D0':String(100000+i)):(i===23?'AAPL':'TEST'+i),
     venue:venues[i%venues.length],identityVerified:true,name:'합성 '+i,
     currency:kr?'KRW':'USD',type:['stock','etf','leveraged','inverse'][i%4],
     price:100+i,change:i+1,volume:1000+i,turnover:2000+i,relativeVolume:2+i,
     ...(i===23?{industry:'합성 산업',themes:['합성 테마']}:{}),
   }));
   marketData[market]={
    proof:{market,displayAuthorized:true,displayUntil:now+60000,
      state:kr?'regular':'holiday',activeTradingDay:'2026-11-17',latestCompletedDay:'2026-11-16'},
    snapshot:{market,source:kr?'NAVER':'YAHOO',
      tradingDay:kr?'2026-11-17':'2026-11-16',
      observedAt:kr?now:Date.parse('2026-11-16T21:00:00Z'),
      receivedAt:now,session:'regular',final:!kr,saved:!kr,
      rvolBasis:kr?'same-slot-vs-20d':'closed-vs-20d',
      coverage:{kind:kr?'census':'ranked-prefix',venues,universeSize:24},rows},
   };
 }
 window.__moversFixtures=marketData;
 window.MYInvestApprovedMarketMovers=Object.freeze({peek:market=>marketData[market]});
 window.dispatchEvent(new Event('myinvest:sector-movers-ready'));
}"""


async def exercise(browser, artifact, directory):
    h = await setup(browser, artifact, directory, 'industry')
    p = h.page
    try:
        await h.login('sectors')
        await end(h, expect='ready')
        await p.evaluate("()=>{window.testReleaseForeground=MYInvestForegroundRead()}")
        await p.wait_for_function("()=>DashboardTransport.readState().active===0&&DashboardTransport.readState().queued===0")
        panel = p.locator('.stv2-movers')
        await panel.locator('summary').click()
        await panel.get_by_text('시장 순위 미확보',exact=False).wait_for(state='visible')
        assert await panel.locator('.stv2-movers-row').count() == 0
        mark = len(h.requests)
        formula = await p.evaluate(TRACE)
        await p.evaluate(FIXTURE)
        m = panel.get_by_label('주도종목 시장')
        await m.select_option('KR')
        status = panel.locator('.stv2-movers-status')
        rows = panel.locator('.stv2-movers-row')
        assert '전체 수록 범위 순위' in await status.inner_text()
        assert '정규장' in await status.inner_text()
        assert await rows.count() == 20
        assert '0130D0' in await rows.first.inner_text()
        assert '합성 산업 · 합성 테마' in await rows.first.inner_text()
        await rows.first.evaluate("el=>{el.dataset.testStay='true'}")
        await p.evaluate("()=>window.dispatchEvent(new Event('myinvest:sector-movers-ready'))")
        assert await rows.first.get_attribute('data-test-stay') == 'true'
        await panel.get_by_label('주도종목 순위').select_option('relativeVolume')
        await panel.get_by_label('주도종목 유형').select_option('inverse')
        assert await rows.count() == 6
        for width,expected in [(344,1),(690,2),(1440,3)]:
            await p.set_viewport_size({'width':width,'height':960})
            layout = await panel.locator('.stv2-movers-list').evaluate("""el=>({
              columns:getComputedStyle(el).gridTemplateColumns.split(' ').length,
              fits:el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1
            })""")
            assert layout == {'columns':expected,'fits':True}, (width,layout)
        await m.select_option('US')
        assert '수신 표본 내 순위 · 전체 시장 아님' in await status.inner_text()
        assert '저장 확정 참고' in await status.inner_text()
        assert '휴장' in await status.inner_text()
        assert 'USD' in await rows.first.inner_text()
        assert h.requests[mark:] == [], h.requests[mark:]
        assert await p.evaluate(TRACE) == formula
        await p.clock.set_fixed_time('2026-11-17T03:01:01Z')
        await p.evaluate("()=>dispatchEvent(new Event('myinvest:sector-movers-ready'))")
        assert await rows.count() == 0
        assert '검증된 미국 시장 순위 미확보' in await status.inner_text()
        await p.clock.set_fixed_time('2026-11-17T03:00:00Z')
        await p.evaluate(FIXTURE)
        assert await rows.count() == 6
        await p.evaluate("""()=>{__moversFixtures.US={...__moversFixtures.US,
          proof:{...__moversFixtures.US.proof,displayAuthorized:false}}; dispatchEvent(new Event('myinvest:development-session'))}""")
        assert await rows.count() == 0
        await p.evaluate(FIXTURE)
        await rows.first.get_by_role('button',name='투자전략',exact=True).click()
        await p.wait_for_function("()=>location.hash==='#/strategy'&&InvestWorkflow.current()?.symbol==='AAPL'")
        await h.go('sectors')
        await panel.locator('summary').click()
        await m.select_option('KR')
        await rows.first.get_by_role('button',name='AI 종목분석 · 합성 23 (0130D0)',exact=True).click()
        await p.wait_for_function("()=>location.hash==='#/stocks'&&InvestWorkflow.current()?.symbol==='0130D0'")
        assert not h.errors, h.errors
        return {'columns':{'344':1,'690':2,'1440':3},'noFeedRows':0,'maximum':20,
          'partialLabel':True,'unchangedNode':True,'addedMarketRequestOrAnalysis':0,
          'authExpiryAndRevocation':True,'strategyAndStocks':True}
    finally:
        await h.close()


async def main(executable):
    with tempfile.TemporaryDirectory() as directory:
        artifact = Path(directory)/'artifact'
        build(artifact,relay_endpoint=ENDPOINT)
        add_formula_probe(artifact)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=executable)
            try: print(json.dumps(await exercise(browser,artifact,directory),ensure_ascii=False))
            finally: await browser.close()


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--chromium')
    asyncio.run(main(cli.parse_args().chromium))

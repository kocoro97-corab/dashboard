"""The actual packaged US theme detail can read one quote without touching history."""
import argparse
import asyncio
import json
import tempfile
from datetime import datetime
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, Harness, UI_KEY, build, fixed_feeds, history_url
from browser_phase2_screen_reuse import chart_requests, end

STAMP='2026-11-17T16:31:00Z'


async def run(browser,artifact,tmp):
    anchor=int(datetime.fromisoformat(STAMP).timestamp())
    h=await Harness(browser,artifact,fixed_feeds(),344).start_browser(tmp)
    p=h.page
    await p.clock.set_fixed_time(STAMP)
    ui=json.dumps(dict(market='US',category='theme',mode='swing',period='20d'))
    await p.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                            f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)});")
    criteria=dict(market='US',group='theme',period='20d')
    symbol='TSLA';quote=history_url(symbol,'1d','1d')
    try:
        await h.login('sectors')
        await end(h,expect='ready')
        await p.wait_for_function("async c=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readSectorEvidence(c))",arg=criteria)
        baseline=await p.evaluate("()=>JSON.stringify(MYInvestWebPerformance.dataSnapshot())")
        strategy=await p.evaluate("c=>JSON.stringify(MYInvestPublicSectorEvidenceV1.read(c))",dict(market='US',period='20d'))
        mark=len(h.requests)
        await p.get_by_role('group',name='지도 보기').get_by_role('button',name='순위 목록',exact=True).click();await p.locator('.stv2-us-themes .stv2-card').filter(has_text='자율주행·로보틱스').click()
        button=p.get_by_role('button',name='TSLA 시세만 조회',exact=True)
        row=p.locator('.stv2-us-members tr').filter(has=button)
        cell=row.locator('td').nth(5)
        assert '현재 관측값 미확인' in await cell.inner_text()
        assert not chart_requests(h,mark)
        before=[x for i,x in enumerate(await row.locator('td').all_text_contents()) if i!=5]
        valid=json.loads(h.feeds[quote]['text'])
        meta=valid['chart']['result'][0]['meta']
        meta.update(regularMarketPrice=123.45,regularMarketTime=anchor-2)
        h.overrides[quote]={'text':json.dumps(valid),'delayMs':300}
        await button.evaluate('b=>{b.click();b.click()}')
        await cell.get_by_text('Yahoo 정규장 관측',exact=False).wait_for()
        assert '123.45' in await cell.inner_text()
        assert chart_requests(h,mark)=={quote:1}
        assert before==[x for i,x in enumerate(await row.locator('td').all_text_contents()) if i!=5]
        assert baseline==await p.evaluate("()=>JSON.stringify(MYInvestWebPerformance.dataSnapshot())")
        assert strategy==await p.evaluate("c=>JSON.stringify(MYInvestPublicSectorEvidenceV1.read(c))",dict(market='US',period='20d'))
        for change in ({'exchangeName':'NYQ'},{'regularMarketTime':anchor-31},{'regularMarketTime':anchor+1},{'regularMarketTime':anchor-3}):
            payload=json.loads(json.dumps(valid))
            payload['chart']['result'][0]['meta'].update(regularMarketPrice=150)
            payload['chart']['result'][0]['meta'].update(change)
            h.overrides[quote]={'text':json.dumps(payload),'delayMs':50}
            mark=len(h.requests)
            await button.click()
            await cell.get_by_text('현재 관측값 미확인',exact=False).wait_for()
            assert chart_requests(h,mark)=={quote:1}
            assert '이전 관측 123.45' in await cell.inner_text() and '150' not in await cell.inner_text()
        mark=len(h.requests)
        h.overrides[quote]={'text':json.dumps(valid),'delayMs':700}
        await button.click()
        await cell.get_by_text('정규장 관측값 확인 중',exact=False).wait_for()
        await p.get_by_role('button',name='← 테마 순위로',exact=True).click()
        await p.wait_for_timeout(850)
        assert await p.locator('.stv2-us-themes').count()==1
        assert await p.locator('.stv2-us-members').count()==0
        assert not any('range=1y' in u for u in chart_requests(h,mark))
        assert not h.errors,h.errors
        return dict(explicit_quote_requests=1,long_history_requests=0,unchanged_analysis=True,
                    rejected_bad_exchange_stale_future_and_regressed=True,late_response_blocked=True,real_provider_calls=0)
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        candidate=Path(temp)/'candidate';build(candidate,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                print(json.dumps(await run(browser,candidate,temp),indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    asyncio.run(main(p.parse_args()))

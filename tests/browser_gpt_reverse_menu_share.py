"""Actual mock UI: macro to Korean industry and insufficient wire to stock detail."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, FIXED_TIME, Harness, ROOT, STATUS, UI_KEY, build, fixed_feeds, history_url, oracle, validate_output
from browser_phase2_screen_reuse import chart_requests, end


async def run(browser,artifact,tmp,candidate):
    feeds=fixed_feeds()
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    p=h.page
    when='2026-11-17T03:00:01Z'
    await p.clock.set_fixed_time(when)
    # Unit A/B uses an already existing visible industry benchmark and the
    # fixture's actual registered cohort. No forced request at this boundary.
    ui=json.dumps(dict(market='KR',category='industry',mode='swing',period='20d'))
    await p.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                            f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)});")
    try:
        await h.login('market')
        # Isolate the owner-visible macro path from the optional idle sector warmer.
        await p.evaluate('()=>{window.__releaseFixtureHold=MYInvestForegroundRead();MYInvestSectorWarm.clear();MYInvestPublicOhlcvReceiptsV1.clear()}')
        await p.get_by_role('button',name='거시경제 분석',exact=True).click()
        macro=p.locator('#workMacroLivePreview')
        await macro.get_by_role('button',name='거시경제 분석 · 실제 시세로 열기',exact=True).click()
        await macro.get_by_text('기존 시장 데이터 연결',exact=False).wait_for()
        await p.locator('.miv-overlay').get_by_role('button',name='✕ 닫기',exact=True).click()
        await p.clock.set_fixed_time('2026-11-17T03:00:05Z')
        k=history_url('^KS11')
        assert (await p.evaluate('url=>Boolean(MYInvestPublicOhlcvReceiptsV1.read(url))',k))==candidate
        before=len(h.requests);await h.go('sectors');await end(h,expect='ready')
        calls=chart_requests(h,before)
        assert calls.get(k,0)==(0 if candidate else 1),calls
        target=dict(market='KR',scope='industry',days=20)
        shown=await p.evaluate(STATUS,target)
        assert validate_output(shown['observed'],oracle(h.feeds,'KR','industry',20)),shown

        if candidate:
            aapl=history_url('AAPL')
            data=json.loads(feeds[aapl]['text'])
            data['chart']['result'][0]['indicators']['quote'][0].pop('volume')
            admission=await p.evaluate("""({url,raw})=>{
             const api=MYInvestPublicOhlcvReceiptsV1;
             return api.remember(url,JSON.stringify(raw),api.begin(),Date.now())&&Boolean(api.read(url))&&
                    api.readCompleteDaily(url,Date.now(),{requireVolume:true})===null;
            }""",dict(url=aapl,raw=data))
            assert admission
            await h.go('stocks')
            before=len(h.requests)
            await p.evaluate("()=>MYInvestStockSelection.open('AAPL',{peek:false,name:'Apple'})")
            await p.get_by_text('분석 완료 · 일봉',exact=False).wait_for()
            aapl_reads=chart_requests(h,before).get(aapl,0)
            assert aapl_reads>=1,aapl_reads
            stats=await p.evaluate('()=>MYInvestPublicTechnicalIndicatorsV1.instrumentation()')
            assert stats["displays"]>0,stats
        await p.evaluate('()=>window.__releaseFixtureHold?.()')
        assert not h.errors,h.errors
        return dict(benchmark_reads=calls.get(k,0),total_industry_chart_reads=sum(calls.values()),
                    valid_rows=shown['rows'],insufficient_volume_forced_fetch=aapl_reads if candidate else None)
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        c=Path(tmp)/'candidate';build(c,relay_endpoint=ENDPOINT)
        b=Path(tmp)/'baseline';shutil.copytree(c,b)
        for n in ('js/work-macro-live-preview.js','js/public-ohlcv-receipts-v1.js','js/chart.js','js/page-stocks.js'):
            (b/n).write_bytes(subprocess.check_output(['git','show',f'd1967aa:{n}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await run(browser,b,tmp,False);z=await run(browser,c,tmp,True)
                assert a['total_industry_chart_reads']==z['total_industry_chart_reads']+1
                print(json.dumps(dict(baseline=a,candidate=z,real_provider_calls=0),indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--chromium');asyncio.run(main(p.parse_args()))

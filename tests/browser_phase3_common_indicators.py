"""Packaged mock stock → strategy → forced identical/corrected input."""
import argparse
import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.async_api import async_playwright
from browser_performance_phase1 import Harness, ENDPOINT, build, fixed_feeds, FIXED_TIME, history_url

async def exercise(browser, artifact, tmp):
    feeds = fixed_feeds()
    url = history_url('AAPL')
    from public_integration_support import history
    data = history('AAPL')
    item = data['chart']['result'][0]
    item['meta'].update(exchangeName='NMS', longName='Apple Inc.',instrumentType='EQUITY')
    feeds[url] = {'text':json.dumps(data)}
    h = await Harness(browser,artifact,feeds,344).start_browser(tmp)
    calls = lambda: h.page.evaluate('MYInvestPublicTechnicalIndicatorsV1.stats()')
    result = {}
    try:
        await h.page.clock.set_fixed_time(FIXED_TIME)
        await h.login('stocks')
        await h.page.evaluate("MYInvestStockSelection.open('AAPL',{peek:false,mode:'swing'})")
        await h.page.get_by_text('분석 완료 · 일봉',exact=False).first.wait_for()
        result['stock'] = await calls()
        assert result['stock']['calls'] == 9, result
        await h.page.get_by_role('button',name='이 종목 투자전략',exact=True).first.click()
        await h.page.locator('.workflow-conditional h3').first.wait_for()
        result['strategy'] = await calls()
        assert result['strategy']['calls'] == 9, result
        before=await h.page.evaluate("async ()=>{const a=await InvestWorkflow.ensure({symbol:'AAPL'});return a.metrics}")
        same=await h.page.evaluate("async ()=>{const a=await InvestWorkflow.ensure({symbol:'AAPL'},true);return a.metrics}")
        assert before==same
        result['manual_same']=await calls()
        assert result['manual_same']['calls']==9, result
        volumes=item['indicators']['quote'][0]['volume']
        volumes[-1] += 85735
        h.overrides[url]={'text':json.dumps(data)}
        changed=await h.page.evaluate("async ()=>{const a=await InvestWorkflow.ensure({symbol:'AAPL'},true);return a.metrics}")
        assert {k:v for k,v in before.items() if k!='volumeRatio'}=={k:v for k,v in changed.items() if k!='volumeRatio'}
        assert before['volumeRatio']!=changed['volumeRatio'], (before,changed)
        result['manual_volume_correction']=await calls()
        assert result['manual_volume_correction']['calls']==10, result
        result['fixture']='synthetic browser 344px; no broker or real provider'
        return result
    finally:
        await h.close()

async def main(chromium):
    with TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'public'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=chromium)
            try: print(json.dumps(await exercise(browser,artifact,tmp),indent=2))
            finally: await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args().chromium))

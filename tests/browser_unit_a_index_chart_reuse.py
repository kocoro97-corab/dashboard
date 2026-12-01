"""Packaged 344px chart comparisons using a synthetic public provider and relay."""
import argparse
import asyncio
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, ROOT, build, fixed_feeds, history_url

WEEK = history_url('^KS11', '1wk', '2y')
YEAR = history_url('^KS11', '1mo', 'max')
DAILY_SHORT = history_url('^KS11', '1d', '3mo')


async def run(browser, artifact, workdir, candidate):
    h = await Harness(browser, artifact, fixed_feeds(), 344).start_browser(workdir)
    p = h.page
    def hits(url, mark=0):
        return [x for x in h.requests[mark:] if x['url'] == url]
    def count(url, mark):
        rows = hits(url, mark)
        return [len(rows), sum(x['syntheticProviderCalls'] for x in rows)]
    async def market():
        await h.go('market')
        if not await p.locator('.miv-indicator[aria-label^="KOSPI ·"]').count():
            await p.get_by_role('button', name='미국장 표시 · 한국장 전환').click()
        await p.locator('.miv-indicator[aria-label^="KOSPI ·"]').click()
        modal=p.locator('.miv-chart-panel')
        await modal.locator('.miv-graph canvas').wait_for()
        return modal
    async def market_period(modal, label):
        await modal.get_by_role('button', name=label, exact=True).click()
        await modal.locator('.miv-graph canvas').wait_for()
        note=await modal.locator('p').filter(has_text='데이터 지연 가능').inner_text()
        assert note.startswith('봉: '+label)
        digest=hashlib.sha256((await modal.locator('.miv-graph canvas').evaluate('c=>c.toDataURL()')).encode()).hexdigest()
        return {'canvas':digest,'note':note}
    async def stock_period(label):
        await p.locator('#qr').get_by_role('button', name=label, exact=True).click()
        await p.wait_for_function("()=>document.querySelector('#qi').textContent.includes('Yahoo')")
        return await p.evaluate("()=>({rows:QD.map(({t,o,h,l,c})=>[t,o,h,l,c]), value:document.querySelector('#qp').textContent})")
    try:
        await p.clock.set_fixed_time('2026-11-17T03:00:01Z')
        await h.login('stocks')
        await p.locator('#qr button').first.wait_for()
        await p.wait_for_function("()=>document.querySelector('#qi').textContent.includes('Yahoo')")
        before=len(h.requests)
        stock_week=await stock_period('주')
        assert count(WEEK,before)==[1,1] and len(stock_week['rows'])>=2
        await p.clock.set_fixed_time('2026-11-17T03:00:10Z')
        before=len(h.requests)
        modal=await market()
        assert count(DAILY_SHORT,before)==[1,1] # a different contract must still route normally
        before=len(h.requests)
        market_week=await market_period(modal,'주')
        week=count(WEEK,before)
        assert week==([0,0] if candidate else [1,1])
        original = '오전 3:00:01' if candidate else '오전 3:00:10'
        assert original in market_week['note'],market_week
        before=len(h.requests)
        market_year=await market_period(modal,'년')
        assert count(YEAR,before)==[1,1]
        await modal.get_by_role('button',name='✕ 닫기',exact=True).click()
        await p.clock.set_fixed_time('2026-11-17T03:00:15Z')
        await h.go('stocks')
        before=len(h.requests)
        stock_year=await stock_period('년')
        year=count(YEAR,before)
        assert year==([0,0] if candidate else [1,1])
        assert len(stock_year['rows'])>=2
        if candidate:
            before=len(h.requests)
            await p.get_by_role("button",name="현재 페이지 갱신",exact=True).click()
            await p.wait_for_function("()=>document.querySelector('#qi').textContent.endsWith(' · Yahoo')")
            assert count(YEAR,before)==[1,1]
        await p.clock.set_fixed_time('2026-11-17T03:00:31Z')
        modal=await market()
        before=len(h.requests)
        await market_period(modal,'주')
        expired=count(WEEK,before)
        assert expired==[1,1]
        assert not h.errors,h.errors
        return {'week_relay_and_synthetic_provider':week,'year_relay_and_synthetic_provider':year,
                'expiry':expired,'market_week':market_week,'market_year':market_year,
                'stock_digest':hashlib.sha256(json.dumps([stock_week,stock_year]).encode()).hexdigest()}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp)
        artifact=root/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        if args.candidate_only:
            async with async_playwright() as pw:
                browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
                try:
                    result=await run(browser,artifact,temp,True)
                    print(json.dumps({'mode':'candidate-only','candidate':result},ensure_ascii=False,indent=2))
                finally:await browser.close()
            return
        baseline=root/'baseline'
        shutil.copytree(artifact,baseline)
        for name in ('js/chart.js','js/page-market.js','js/app-context.js','js/public-ohlcv-receipts-v1.js'):
            (baseline/name).write_bytes(subprocess.check_output(['git','show',f'{args.baseline}:{name}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await run(browser, baseline, temp, False)
                b=await run(browser, artifact, temp, True)
                assert a['stock_digest']==b['stock_digest']
                assert all(a[k]['canvas']==b[k]['canvas'] for k in ('market_week','market_year'))
                print(json.dumps(dict(baseline=a,candidate=b,real_provider_calls=0), indent=2, ensure_ascii=False))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chromium')
    parser.add_argument('--candidate-only',action='store_true')
    parser.add_argument('--baseline',default='b538973')
    asyncio.run(main(parser.parse_args()))

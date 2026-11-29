"""Reload the actual packaged industry/theme screen after synthetic partial completion."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, ROOT, STATUS, build, history_url, oracle, validate_output
from browser_phase2_screen_reuse import chart_requests, end, setup


async def run(browser, artifact, tmp, group, candidate, expire=False, market="US"):
    h=await setup(browser,artifact,tmp,group,market)
    p=h.page
    broken=history_url(('TSLA' if group=='theme' else 'XLK') if market=='US' else '005930.KS')
    c={'market':market,'group':group,'period':'20d'}
    h.overrides[broken]={'text':'{}','delayMs':25}
    count=(31 if group=='theme' else 12) if market=='US' else (6 if group=='theme' else 4)
    try:
        await h.login('sectors')
        await end(h,expect='partial')
        assert sum(chart_requests(h).values())==count
        assert not await p.evaluate('async c=>await MYInvestFinalPublicSeriesIdbV1.readGeneralSector(c)',c)
        assert not await p.evaluate("async c=>await MYInvestFinalPublicSeriesIdbV1.readSectorEvidence(c)",c)
        assert not await p.evaluate('async c=>await MYInvestFinalPublicSeriesIdbV1.readPreview(c)',c)
        if candidate:
            await p.wait_for_function('async c=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readSectorRecovery(c))',arg=c)
            raw=await p.evaluate('async c=>await MYInvestFinalPublicSeriesIdbV1.readSectorRecovery(c)',c)
            assert len(raw['series'])==count-1 and not raw['pairs'],raw['pairs']
            assert all(history_url(r['series']['symbol'])!=broken for r in raw['series'])
        if expire:
            # Same regular data bucket; individually expired raw receipts still requery.
            await p.clock.set_fixed_time('2026-11-17T03:10:01Z')
        mark=len(h.requests)
        h.overrides[broken]=h.feeds[broken]
        await p.reload(wait_until='domcontentloaded')
        await end(h,expect='ready')
        reads=chart_requests(h,mark)
        assert sum(reads.values())==(count if expire or not candidate else 1),reads
        if candidate and not expire:
            assert reads=={broken:1},reads
        selected=await p.evaluate(STATUS,{'market':market,'scope':group,'days':20})
        assert validate_output(selected['observed'],oracle(h.feeds,market,group,20)),selected
        await p.wait_for_function('async c=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readGeneralSector(c))',arg=c)
        assert not h.errors,h.errors
        return {'market':market,'group':group,'expired':expire,'relay':sum(reads.values()),
                'synthetic_provider':sum(r.get('syntheticProviderCalls',0) for r in h.requests[mark:] if r['url'] in reads),
                'correct_rows':selected['rows']}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        candidate=Path(temp)/'candidate'
        build(candidate,relay_endpoint=ENDPOINT)
        baseline=Path(temp)/'baseline';shutil.copytree(candidate,baseline)
        for name in ('js/page-sectors.js','js/final-public-series-idb-v1.js'):
            (baseline/name).write_bytes(subprocess.check_output(['git','show',f'{args.baseline}:{name}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=[await run(browser,baseline,temp,g,False) for g in ('theme','industry')]
                b=[await run(browser,candidate,temp,g,True) for g in ('theme','industry')]
                a.extend([await run(browser,baseline,temp,g,False,market='KR') for g in ('theme','industry')])
                b.extend([await run(browser,candidate,temp,g,True,market='KR') for g in ('theme','industry')])
                expired=await run(browser,candidate,temp,'theme',True,True)
                print(json.dumps(dict(baseline=a,candidate=b,expired=expired,real_provider_calls=0),indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    p.add_argument('--baseline',default='09826cc')
    asyncio.run(main(p.parse_args()))

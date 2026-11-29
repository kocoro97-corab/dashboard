"""Packaged dev A/B with a synthetic provider. Instrument the old calculations only."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser_phase2_kr_day import setup, source, counts
from browser_phase2_screen_reuse import end
from browser_performance_phase1 import build, ENDPOINT


def instrument_baseline(out):
    p = out / 'js' / 'page-sectors.js'
    js = p.read_text()
    for needle, metric in [('function ranking(){', 'rankRuns'), ('function metrics(t){', 'breadthRuns'),
                           ('function leaderRows(t){', 'leadersRuns'), ('function themeRows(t){', 'rowsRuns')]:
        assert js.count(needle) == 1
        js = js.replace(needle, needle + f'window.__themeCounts.{metric}++;')
    p.write_text(js)


async def case(browser, artifact, tmp, baseline=False):
    h = await setup(browser, artifact, tmp, 'theme')
    try:
        if baseline:
            await h.page.add_init_script('window.__themeCounts={rankRuns:0,breadthRuns:0,leadersRuns:0,rowsRuns:0}')
        measure = 'window.__themeCounts' if baseline else 'MYInvestKrThemePresentationV1.counts()'
        await h.login('sectors')
        first_timing = await end(h, expect='ready')
        first = await source(h, 'provider', 'theme')
        overview = await h.page.locator('.stv2-overview').inner_text()
        if not baseline:
            assert await h.page.evaluate('Object.isFrozen(THM)&&THM.every(t=>Object.isFrozen(t)&&Object.isFrozen(t.rows)&&t.rows.every(Object.isFrozen))')
        initial = await h.page.evaluate(measure)
        offset = len(h.requests)
        for _ in range(8):
            await h.page.get_by_role('button', name='한국', exact=True).click()
        await h.page.wait_for_timeout(250)  # allow existing debounced task to settle before counting
        assert await source(h, 'provider', 'theme') == first
        assert await h.page.locator('.stv2-overview').inner_text() == overview
        last = await h.page.evaluate(measure)
        delta = {k: last[k]-initial[k] for k in initial}
        assert counts(h, offset)['naverRelay'] == 0
        requests = counts(h, offset)
        await h.page.clock.set_fixed_time('2026-11-17T03:00:20Z')
        url = 'https://m.stock.naver.com/api/stocks/theme/12?page=1&pageSize=100'
        fixed = json.loads(h.feeds[url]['text'])
        fixed['stocks'][0]['fluctuationsRatio'] = -9
        h.overrides[url] = {**h.feeds[url],'text':json.dumps(fixed)}
        await h.page.get_by_role('button', name='현재 시장 섹터·테마 새로고침', exact=True).click()
        await end(h, first_timing['analysisId'], 'ready')
        corrected = await source(h, 'provider', 'theme')
        corrected_overview = await h.page.locator('.stv2-overview').inner_text()
        assert corrected != first
        assert corrected_overview != overview
        if not baseline:
            refreshed = await h.page.evaluate(measure)
            assert refreshed['rankRuns'] > last['rankRuns']
            assert refreshed['breadthRuns'] > last['breadthRuns']
        return {'initial': initial, 'eightRedraws': delta, 'requests': requests,
                'cards': first, 'overview': overview, 'corrected': corrected, 'correctedOverview': corrected_overview}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        prev=Path(tmp)/'baseline'; now=Path(tmp)/'candidate'
        build(prev, root=Path(args.baseline_root), relay_endpoint=ENDPOINT)
        instrument_baseline(prev)
        build(now, relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True, executable_path=args.chromium)
            try:
                baseline=await case(browser,prev,tmp,True)
                candidate=await case(browser,now,tmp)
                assert baseline.pop('cards')==candidate.pop('cards')
                assert baseline.pop('overview')==candidate.pop('overview')
                assert baseline.pop('corrected')==candidate.pop('corrected')
                assert baseline.pop('correctedOverview')==candidate.pop('correctedOverview')
                for k in ['rankRuns','breadthRuns','leadersRuns','rowsRuns']:
                    assert baseline['eightRedraws'][k]>0,k
                    assert candidate['eightRedraws'][k]==0,k
                assert candidate['eightRedraws']['indexRuns']==0
                print(json.dumps({'synthetic':True,'realProviderCalls':0,'viewport':344,'browser':browser.version,
                                 'sameCardsAndOverview':True,'sameCorrectionResult':True,'baseline':baseline,'candidate':candidate},
                                 indent=2,ensure_ascii=False))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--baseline-root', required=True)
    parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))

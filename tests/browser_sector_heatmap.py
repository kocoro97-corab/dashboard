"""Mock providers; run through the actual packaged sectors route."""
import asyncio
import argparse
import json
from pathlib import Path
import tempfile
import shutil

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, TRACE, add_formula_probe, build, history_url
from browser_phase2_screen_reuse import setup, end


async def check(browser, artifact, tmp, category):
    h = await setup(browser, artifact, tmp, category)
    try:
        p = h.page
        await h.login('sectors')
        await end(h, expect='ready')
        await p.evaluate("()=>{window.testReleaseForeground=MYInvestForegroundRead()}")
        await p.wait_for_function("()=>DashboardTransport.readState().active===0&&DashboardTransport.readState().queued===0")
        panel = p.get_by_role('region', name='산업·테마 시장 지도')
        days = panel.get_by_role('group', name='지도 기간')
        metrics = panel.get_by_role('group', name='지도 지표')
        tile = panel.locator('.stv2-map-tile')
        assert await tile.count() > 1
        assert await panel.locator('.stv2-map-status').get_by_text('최신 검증자료', exact=True).is_visible()
        mark = len(h.requests)
        formula = await p.evaluate(TRACE)
        run_before = await p.locator('.stv2').get_attribute('data-analysis-run')
        result = {}
        if category == 'industry':
            rotation = panel.locator('.stv2-map-rotation')
            await rotation.locator('summary').click()
            await rotation.evaluate("el => { el.dataset.testOriginalRotation = 'yes' }")
        for width, columns in [(344, 2), (690, 5), (1440, 11)]:
            await p.set_viewport_size({'width': width, 'height': 960})
            await days.get_by_role('button', name='지도 5일', exact=True).click()
            await metrics.get_by_role('button', name='상대강도', exact=True).click()
            assert '%p' in await tile.first.inner_text()
            assert await days.get_by_role('button', name='지도 5일', exact=True).get_attribute('aria-pressed') == 'true'
            size = await panel.evaluate("""el=>({
                columns:getComputedStyle(el.querySelector('.stv2-map-grid')).gridTemplateColumns.split(' ').length,
                visible:el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1
            })""")
            assert size == {'columns': columns, 'visible': True}, (width, size)
            result[width] = columns
        for term in ['1일', '20일', '60일']:
            await days.get_by_role('button', name='지도 '+term, exact=True).click()
            await metrics.get_by_role('button', name='등락률', exact=True).click()
            assert await tile.count() > 1
        layouts = panel.get_by_role('group', name='지도 면적')
        await layouts.get_by_role('button', name='거래대금 비례').click()
        assert await panel.get_by_text('면적 비례 기준 미충족', exact=False).is_visible()
        assert await panel.locator('.stv2-map-weighted').count() == 0
        await layouts.get_by_role('button', name='동일 크기').click()
        await metrics.get_by_role('button', name='거래대금', exact=True).click()
        assert await panel.get_by_text('선택 기간의 검증된 거래대금 없음', exact=False).is_visible()
        assert all('미확인' in t for t in await tile.all_inner_texts())
        if category == 'industry':
            assert await rotation.get_attribute('data-test-original-rotation') == 'yes'
            assert await rotation.locator('details').evaluate('el => el.open')
            assert await panel.locator('.stv2-map-quadrants > div').count() == 4
            assert '%p' in await panel.locator('.stv2-map-quadrants').inner_text()
            points = await panel.locator('.stv2-map-scatter circle').count()
            assert points > 1 and await panel.locator('.stv2-map-key li').count() == points
        await days.get_by_role('button', name='지도 20일', exact=True).click()
        await metrics.get_by_role('button', name='등락률', exact=True).click()
        assert await p.evaluate(TRACE) == formula
        if category == 'theme':
            buttons = panel.locator('.stv2-map-leaders button')
            if not await buttons.count():
                for i in range(await tile.count()):
                    await tile.nth(i).click()
                    if await buttons.count():
                        break
            assert await buttons.count(), await panel.inner_text()
            assert await p.locator('.stv2').get_attribute('data-analysis-run') == run_before
            assert h.requests[mark:] == [], h.requests[mark:]
            await buttons.first.click()
            await p.wait_for_function("()=>location.hash==='#/stocks'")
            selection = await p.evaluate("()=>InvestWorkflow.current()")
            assert selection['symbol'] and selection['source'] == 'theme', selection
            assert await p.evaluate("()=>JSON.parse(sessionStorage.getItem('myinvest_strategy_selection_v2')).symbol") == selection['symbol']
        else:
            assert await p.locator('.stv2').get_attribute('data-analysis-run') == run_before
            assert h.requests[mark:] == [], h.requests[mark:]
        assert not h.errors, h.errors
        return {'category': category, 'columns': result, 'filterExtraRequests': 0, 'unchangedRotationNodeRetained': category == 'industry'}
    finally:
        await h.close()


async def labelled_transitions(browser, artifact, tmp):
    h = await setup(browser, artifact, tmp, 'industry')
    try:
        p = h.page
        h.overrides[history_url('XLF')] = {'delayMs': 25, 'status': 502, 'text': ''}
        await h.login('sectors')
        await end(h, expect='partial')
        panel = p.get_by_role('region', name='산업·테마 시장 지도')
        assert await panel.locator('.stv2-map-status').get_by_text('부분 분석', exact=True).is_visible()
        assert await panel.locator('.stv2-map-tile').count() > 1
        assert not h.errors, h.errors
        return {'partialUsesExistingRows': True, 'partialNotLabelledCurrent': True}
    finally:
        await h.close()


async def horizon_specific(browser, artifact, tmp):
    h = await setup(browser, artifact, tmp, 'industry')
    try:
        p = h.page
        url = history_url('XLF')
        document = json.loads(h.feeds[url]['text'])
        chart = document['chart']['result'][0]
        chart['timestamp'] = chart['timestamp'][-24:]
        for entries in chart['indicators'].values():
            for entry in entries:
                for field, values in entry.items():
                    if isinstance(values, list):
                        entry[field] = values[-24:]
        h.overrides[url] = {'text': json.dumps(document), 'delayMs': 25}
        await h.login('sectors')
        await end(h, expect='ready')
        panel = p.get_by_role('region', name='산업·테마 시장 지도')
        status = panel.locator('.stv2-map-status')
        assert '최신 검증자료' in await status.inner_text()
        rotation = panel.locator('.stv2-map-rotation-proof')
        assert '기준 거래일 2026-' in await rotation.inner_text()
        assert '5일·20일 동시 검증 표본 11/11' in await rotation.inner_text()
        await p.evaluate("()=>{window.testReleaseForeground=MYInvestForegroundRead()}")
        await p.wait_for_function("()=>DashboardTransport.readState().active===0&&DashboardTransport.readState().queued===0")
        count = len(h.requests)
        trace = await p.evaluate(TRACE)
        await panel.get_by_role('button', name='지도 60일').click()
        assert '부분 분석' in await status.inner_text()
        assert '60일 표시 10/11' in await status.inner_text(), await status.inner_text()
        assert '5일·20일 동시 검증 표본 11/11' in await rotation.inner_text()
        await panel.get_by_role('button', name='거래대금', exact=True).click()
        assert '자료 미확보' in await status.inner_text()
        await p.clock.set_fixed_time('2026-11-17T03:01:01Z')
        await panel.get_by_role('button', name='등락률', exact=True).click()
        await panel.get_by_role('button', name='지도 1일').click()
        assert '이전 분석 · 최신성 미확인' in await status.inner_text(), await status.inner_text()
        await panel.get_by_role('button', name='지도 20일').click()
        assert '최신 검증자료' in await status.inner_text()
        assert len(h.requests) == count and await p.evaluate(TRACE) == trace
        assert not h.errors, h.errors
        return {'sameAnalysis':{'20d':'complete','60d':'partial','turnover':'missing'},
                'rotationBasisIndependent': True, 'oneDayExpiresBeforeTwentyDay': True, 'extraReadsAndReanalysis': 0}
    finally:
        await h.close()


async def weighted_domestic(browser, artifact, tmp, fallback_only=False):
    h = await setup(browser, artifact, tmp, 'industry', 'KR')
    try:
        p = h.page
        prefix = 'https://m.stock.naver.com/api/stocks/industry'
        key = '?page=1&pageSize=100'
        payload = json.loads(h.feeds[prefix+'/285'+key]['text'])
        groups = []
        for no, value in [(285, 12000), (286, 24000), (287, 48000), (288, 96000), (289, 192000)]:
            group = {**payload['groupInfo'], 'no': no, 'name': '합성 업종 '+str(no), 'totalCount': 3}
            stocks = [{**stock, 'localTradedAt': '2026-11-17T11:59:50+09:00',
                       'accumulatedTradingValueRaw': str(value)} for stock in payload['stocks']]
            if no == 287 or (fallback_only and no == 286):
                stocks[0]['accumulatedTradingValueRaw'] = None
            if no == 288:
                stocks[0]['localTradedAt'] = '2026-11-17T11:59:12+09:00'
            if no == 289:
                for stock in stocks:
                    stock['localTradedAt'] = '2026-11-17T11:59:12+09:00'
            groups.append(group)
            h.overrides[prefix+'/'+str(no)+key] = {'text': json.dumps(
                {'groupInfo': group, 'totalCount': 3, 'stocks': stocks}), 'delayMs': 25}
        h.overrides[prefix+key] = {'text': json.dumps({'groups': groups, 'totalCount': len(groups)}), 'delayMs': 25}
        await h.login('sectors')
        await end(h, expect='ready')
        await p.get_by_role('button', name='단타', exact=True).click()
        panel = p.get_by_role('region', name='산업·테마 시장 지도')
        await panel.get_by_role('group', name='지도 기간').get_by_role('button', name='지도 1일', exact=True).click()
        if fallback_only:
            # Settle the existing 160 ms analysis-mode debounce before measuring map-only actions.
            await p.wait_for_timeout(220)
            await p.evaluate("()=>{window.testReleaseForeground=MYInvestForegroundRead()}")
            await p.wait_for_function("()=>DashboardTransport.readState().active===0&&DashboardTransport.readState().queued===0")
            mark = len(h.requests)
            formula = await p.evaluate(TRACE)
            run = await p.locator('.stv2').get_attribute('data-analysis-run')
            layout = panel.get_by_role('group', name='지도 면적')
            await layout.get_by_role('button', name='거래대금 비례').click()
            reasons = panel.get_by_role('list', name='동일 크기 전환 사유')
            expected = ['자료 부족', '관측시각 불일치', '비교 가능한 검증 업종 1개 / 최소 2개']
            shown = await reasons.get_by_role('listitem').all_inner_texts()
            assert len(shown) == len(expected) and all(k in v for k, v in zip(expected, shown)), shown
            assert await panel.locator('.stv2-map-weighted').count() == 0
            await layout.get_by_role('button', name='동일 크기').click()
            assert await reasons.count() == 0
            await layout.get_by_role('button', name='거래대금 비례').click()
            days = panel.get_by_role('group', name='지도 기간')
            await days.get_by_role('button', name='지도 60일').click()
            shown = await reasons.get_by_role('listitem').all_inner_texts()
            assert len(shown) == 1 and '국내 산업 지도 1일 자료' in shown[0], shown
            await p.clock.set_fixed_time('2026-11-17T03:01:01Z')
            await days.get_by_role('button', name='지도 1일').click()
            shown = await reasons.get_by_role('listitem').all_inner_texts()
            assert any('최신성 기준 미충족' in item for item in shown), shown
            assert any('검증 업종 0개' in item for item in shown), shown
            assert not any('관측시각 불일치' in item for item in shown), shown
            assert h.requests[mark:] == [], h.requests[mark:]
            assert await p.evaluate(TRACE) == formula
            assert await p.locator('.stv2').get_attribute('data-analysis-run') == run
            assert not h.errors, h.errors
            return {'combinedReasons': True, 'unsupportedPeriodDistinguished': True,
                    'expiryDistinguished': True, 'extraRequestsAndAnalysis': 0}
        await panel.get_by_role('button', name='거래대금 비례').click()
        plot = panel.locator('.stv2-map-weighted')
        await plot.wait_for()
        assert await panel.get_by_role('list', name='동일 크기 전환 사유').count() == 0
        sizes = await plot.locator('rect').evaluate_all(
            "els=>els.map(x=>[+x.dataset.weight,x.width.baseVal.value*x.height.baseVal.value])")
        assert [r[0] for r in sizes] == [72000,36000], sizes
        assert abs(sizes[0][1]/sizes[1][1]-2)<1e-6, sizes
        assert await panel.get_by_text('면적 제외 3개', exact=False).is_visible()
        times = await panel.locator('.stv2-map-time-proof').inner_text()
        assert '원천 관측 11:59:50' in times and '수신 12:00:00' in times, times
        await p.clock.set_fixed_time('2026-11-17T03:01:01Z')
        await panel.get_by_role('button', name='동일 크기').click()
        await panel.get_by_role('button', name='거래대금 비례').click()
        assert await plot.count() == 0
        # 거래대금 비례 보기에서는 자동 실행 없이 버튼으로 그 기간 분석을 실행한다.
        await panel.get_by_role('button', name='지도 60일').click()
        assert await panel.get_by_text('60일 등락률 자료 미확보', exact=True).is_visible()
        await panel.get_by_role('button', name='60일 분석 실행').click()
        await end(h, expect='ready')
        assert await p.get_by_role('group',name='지도 기간').get_by_role('button',name='지도 60일').get_attribute('aria-pressed') == 'true'
        assert await plot.count() == 0
        assert not h.errors, h.errors
        return {'weightedKrw': [72000,36000], 'areaRatio':2, 'excludedIncomplete':1, 'excludedIntraGroupSkew':1, 'excludedCrossGroupSkew':1, 'expiredFallsBack':True, 'explicitAnalysisPath':True}
    finally:
        await h.close()


async def main(chromium, weight_only=False):
    with tempfile.TemporaryDirectory() as tmp:
        artifact = Path(tmp) / 'artifact'
        build(artifact, relay_endpoint=ENDPOINT)
        shutil.copyfile(Path(__file__).resolve().parent/'fixtures/krx-instruments-fixed-clock.json',artifact/'data/krx-instruments.json')
        add_formula_probe(artifact)
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True, executable_path=chromium)
            try:
                if weight_only:
                    result = [await weighted_domestic(browser, artifact, tmp, fallback_only=True),
                              await weighted_domestic(browser, artifact, tmp)]
                    print(json.dumps(result, ensure_ascii=False))
                    return
                result = [await check(browser, artifact, tmp, scope) for scope in ('theme','industry')]
                result.append(await weighted_domestic(browser, artifact, tmp))
                result.append(await weighted_domestic(browser, artifact, tmp, fallback_only=True))
                result.append(await labelled_transitions(browser, artifact, tmp))
                result.append(await horizon_specific(browser, artifact, tmp))
                print(json.dumps(result, ensure_ascii=False))
            finally:
                await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium')
    parser.add_argument('--weight-only', action='store_true')
    args = parser.parse_args()
    asyncio.run(main(args.chromium, args.weight_only))

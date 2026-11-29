"""Actual dev package, synthetic scoped Worker; no external network or user data."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, FIXED_TIME, Harness, LIST, UI_KEY, build, fixed_feeds
from browser_phase2_screen_reuse import end

INDUSTRY = 'https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=100'
THEME_MEMBER = 'https://m.stock.naver.com/api/stocks/theme/13?page=1&pageSize=100'
CACHE = "group=>MYInvestFinalPublicSeriesIdbV1.readKrDay(group,'KR:2026-11-17:1')"


def counts(h, after=0):
    rows = h.requests[after:]
    naver = [r for r in rows if 'stock.naver.com/api/' in (r['url'] or '')]
    return {'relay': len(rows), 'naverRelay': len(naver),
            'naverFixtureCalls': sum(r.get('syntheticProviderCalls', 0) for r in naver),
            'chartRelay': sum('finance/chart/' in (r['url'] or '') for r in rows),
            'restoreCount': None}


async def setup(browser, artifact, tmp, group):
    h = await Harness(browser, artifact, fixed_feeds(), 344).start_browser(tmp)
    await h.page.clock.set_fixed_time(FIXED_TIME)
    settings = json.dumps(dict(market='KR', category=group, period='1d', mode='day'))
    await h.page.add_init_script(f"if(!localStorage.getItem({json.dumps(UI_KEY)}))"
                                 f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(settings)})")
    return h


async def source(h, wanted, group):
    pane = h.page.locator('.stv2-ranks' if group == 'theme' else '.stv2-industries')
    await h.page.wait_for_selector('.stv2[data-kr-day-source="'+wanted+'"]')
    return await pane.inner_text()


async def case(browser, artifact, tmp, group, expected):
    h = await setup(browser, artifact, tmp, group)
    try:
        await h.login('sectors')
        cold = await end(h, expect='ready')
        text = await source(h, 'provider', group)
        await h.page.wait_for_function(CACHE, arg=group)
        cold_counts = counts(h)
        assert cold_counts['naverRelay'] == expected, h.requests
        assert cold_counts['naverFixtureCalls'] == expected
        offset = len(h.requests)
        await h.page.clock.set_fixed_time('2026-11-17T03:00:10Z')
        await h.page.reload(wait_until='domcontentloaded')
        restored = await end(h, expect='ready')
        assert await source(h, 'storage', group) == text
        assert '관측시각 미확인' in await h.page.locator('.stv2-kr-day-cache').inner_text()
        assert '확정/정정 자료 아님' in await h.page.locator('.stv2-kr-day-cache').inner_text()
        assert await h.page.evaluate('[THM.length, THM_RUN]') == [0,0]
        restored_counts = counts(h, offset)
        restored_counts['restoreCount'] = 1
        assert [restored_counts[k] for k in ('naverRelay','naverFixtureCalls')] == [0,0],h.requests[offset:]
        raw_receipt = await h.page.evaluate(CACHE,group)
        older={**raw_receipt,'startedAt':raw_receipt['startedAt']-1,'received':raw_receipt['received']+1}
        assert await h.page.evaluate("([older,group])=>MYInvestFinalPublicSeriesIdbV1.rememberKrDay(older,group)",[older,group]) == {'status':'older-input'}
        assert await h.page.evaluate(CACHE,group) == raw_receipt
        offset = len(h.requests)
        await h.go('diagnostics')
        await h.go('sectors')
        assert await source(h, 'storage', group) == text
        assert counts(h,offset)['naverRelay'] == 0
        revisit_counts=counts(h,offset)
        revisit_counts['restoreCount']=1
        revisit = await end(h, restored['analysisId'],'ready')
        await h.page.clock.set_fixed_time('2026-11-17T03:00:20Z')
        offset = len(h.requests)
        await h.page.get_by_role('button', name='현재 시장 섹터·테마 새로고침' if group == 'theme' else '국내 섹터 갱신', exact=True).click()
        manual = await end(h, revisit['analysisId'], 'ready')
        assert await source(h, 'provider', group) == text
        manual_counts = counts(h, offset)
        assert manual_counts['naverRelay'] == expected
        await h.page.wait_for_function("async group=>(await ("+CACHE+")(group))?.received===Date.parse('2026-11-17T03:00:20Z')",arg=group)
        await h.page.clock.set_fixed_time('2026-11-17T03:00:25Z')
        p = LIST if group == 'theme' else INDUSTRY
        h.overrides[p]={'text':'{}'}
        await h.page.get_by_role('button', name='현재 시장 섹터·테마 새로고침' if group == 'theme' else '국내 섹터 갱신', exact=True).click()
        failed = await end(h, manual['analysisId'], 'stale')
        assert failed['firstNewValidMs'] is None
        assert await source(h,'provider',group) == text
        assert '이전 수신 자료 유지' in await h.page.locator('.stv2').inner_text()
        assert (await h.page.evaluate(CACHE,group))['received'] == 1794884420000
        h.overrides[p]=h.feeds[p]
        await h.page.clock.set_fixed_time('2026-11-17T03:01:20Z')
        offset = len(h.requests)
        await h.page.reload(wait_until='domcontentloaded')
        expired = await end(h, expect='ready')
        assert await source(h, 'provider', group) == text
        expiry_counts = counts(h, offset)
        assert expiry_counts['naverRelay'] == expected
        assert not h.errors,h.errors
        assert all(r['action'] in {'login','sessionInfo','validateSession','publicFetch','getSystemVersion','appVersion'} for r in h.requests), h.requests
        return {'group':group,'cold':cold_counts,'reload':restored_counts,'reentry':revisit_counts,'manual':manual_counts,
                'expiry':expiry_counts,'timings':[cold,restored,manual,failed,expired],'rawRelay':h.requests}
    finally:
        await h.close()


async def partial(browser, artifact, tmp):
    h = await setup(browser, artifact, tmp, 'theme')
    try:
        h.overrides[THEME_MEMBER] = {'text':'{}'}
        await h.login('sectors')
        attempt = await end(h,expect='partial')
        assert not await h.page.evaluate(CACHE,'theme')
        assert await h.page.locator('.stv2-ranks').count() == 0
        assert '일부 수신 실패' in await h.page.locator('.stv2').inner_text()
        assert await h.page.evaluate('THM.length') == 0
        offset = len(h.requests)
        h.overrides[THEME_MEMBER] = h.feeds[THEME_MEMBER]
        await h.page.get_by_role('button', name='현재 시장 섹터·테마 새로고침', exact=True).click()
        await end(h, attempt['analysisId'], 'ready')
        await h.page.wait_for_function(CACHE,arg='theme')
        assert [r['url'] for r in h.requests[offset:] if 'stock.naver.com/api/' in (r['url'] or '')] == [THEME_MEMBER]
        assert await h.page.locator('.stv2-ranks .stv2-card').count() == 2
        return {'case':'partial rejected; retry requests only failed cohort','retry':counts(h,offset),'rawRelay':h.requests}
    finally:
        await h.close()


async def swing_handoff(browser, artifact, tmp):
    h = await setup(browser, artifact, tmp, 'theme')
    try:
        await h.login('sectors'); await end(h,expect='ready')
        await h.page.wait_for_function(CACHE,arg='theme')
        await h.page.reload(wait_until='domcontentloaded')
        prior=await end(h,expect='ready')
        await source(h,'storage','theme')
        offset=len(h.requests)
        h.overrides[THEME_MEMBER]={'text':'{}'}
        await h.page.get_by_role('button',name='스윙',exact=True).click()
        await h.page.get_by_text('국내 스윙 구성종목 미확인',exact=False).first.wait_for()
        requests=h.requests[offset:]
        assert any(r['url']==LIST for r in requests)
        assert not any(r['url'] and '.KS?' in r['url'] for r in requests),requests
        assert await h.page.evaluate('THM.length')==0
        return {'case':'saved KR day rankings cannot supply failed swing membership','rawRelay':h.requests,
                'dayAnalysis':prior['status']}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'public';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                out={'synthetic':True,'realProviderCalls':0,'viewport':344,'chromium':browser.version,
                     'cases':[await case(browser,artifact,tmp,'theme',3),await case(browser,artifact,tmp,'industry',1),
                              await partial(browser,artifact,tmp),await swing_handoff(browser,artifact,tmp)]}
                print(json.dumps(out,ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))

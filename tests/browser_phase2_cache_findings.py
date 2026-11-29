"""Document current Phase 2 cache gaps using the real app and a loopback Worker only."""
import argparse
import asyncio
import json
import sys
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from public_integration_support import BASE, ENDPOINT, Harness, history_url, synthetic_feeds

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from build_dev_pages import build

LIST = 'https://m.stock.naver.com/api/stocks/industry'
MEMBER = LIST + '/285?page=1&pageSize=100'
MISSING = history_url('XLK')
PREF = 'myinvest_sectors_display_v3'
SETTLED = """days=>{const el=document.querySelector('.stv2');return !!el&&
 el.textContent.includes('기간 '+days+'거래일')&&
 !el.textContent.includes('검증된 일부 표본 먼저 표시')&&
 !el.textContent.includes('실제 일봉 데이터 분석 중')}"""


def feeds():
    result = synthetic_feeds()
    group = {'no': 285, 'name': '합성 산업', 'changeRate': 2, 'totalCount': 2,
             'riseCount': 1, 'fallCount': 1, 'steadyCount': 0}
    result[LIST+'?page=1&pageSize=100'] = json.dumps({'groups': [group], 'totalCount': 1})
    result[MEMBER] = json.dumps({'groupInfo': group, 'totalCount': 2, 'stocks': [
        {'itemCode': code, 'stockName': name, 'stockExchangeType': {'nameEng': 'KOSPI'},
         'closePriceRaw': '100', 'localTradedAt': '2026-11-16T15:30:00+09:00',
         'fluctuationsRatio': 1, 'accumulatedTradingValueRaw': '12000'}
        for code, name in [('005930', '합성 1'), ('000660', '합성 2')]]})
    return result


async def prepare(browser, artifact, tmp, market):
    h = await Harness(browser, artifact, feeds(), 344).start_browser(tmp)
    await h.page.clock.set_fixed_time('2026-11-17T03:00:00Z')
    scope = json.dumps({'market':market,'category':'industry','mode':'swing','period':'20d'})
    await h.page.add_init_script(f'if(location.href.startsWith({json.dumps(BASE)})) '
                                 f'localStorage.setItem({json.dumps(PREF)}, {json.dumps(scope)});')
    return h


def assert_isolated(h):
    assert not h.errors, h.errors
    assert not any(r['action'] in {'nhAccounts','nhQuotes','order','saveExternalHoldings',
                                   'restoreExternalHoldings'} for r in h.requests)


async def kr_window_warm(browser, artifact, tmp):
    h = await prepare(browser, artifact, tmp, 'KR')
    table = h.page.locator('.stv2-table').first
    try:
        await h.login('sectors')
        await h.page.wait_for_function(SETTLED, arg=20)
        assert sum(r['url']==MEMBER for r in h.requests) == 1
        prior = len(h.requests)
        await h.page.get_by_role('button', name='5일', exact=True).click()
        await h.page.wait_for_function(SETTLED, arg=5)
        switched = h.requests[prior:]
        assert sum(r['url']==MEMBER for r in switched) == 1, switched
        assert not any('finance/chart/' in (r['url'] or '') for r in switched)
        switch_value=await table.locator('tr').nth(1).locator('td').nth(1).inner_text()
        assert abs(float(switch_value.strip('+%')) - 100*(199/(199-5)-1)) < .1
        prior=len(h.requests)
        await h.page.get_by_role('button', name='20일', exact=True).click()
        await h.page.wait_for_function(SETTLED,arg=20)
        # Wait beyond the existing 160 ms background debounce to detect a deferred call.
        await h.page.wait_for_timeout(350)
        assert not any(r['url']==MEMBER for r in h.requests[prior:])
        assert_isolated(h)
        return {'scenario':'KR industry uncached 20->5 and cached 5->20',
                'uncachedSwitchMembershipReads':1,'cachedReturnMembershipReads':0,
                'uncachedSwitchChartReads':0,'fiveDayReturnMatches':True}
    finally:
        await h.close()


async def terminal_partial(browser, artifact, tmp):
    h=await prepare(browser, artifact, tmp, 'US')
    try:
        h.overrides[MISSING]={'text':'{}'}
        await h.login('sectors')
        await h.page.wait_for_function(SETTLED, arg=20)
        await h.page.wait_for_function(
            "()=>MYInvestWebPerformance.dataSnapshot().some(r=>r.status==='partial')")
        table=h.page.locator('.stv2-table').first
        assert await table.locator('tr:has(td)').count()==10
        before=await table.inner_text()
        assert sum(r['url']==MISSING for r in h.requests)==1
        await h.go('news')
        h.overrides[MISSING]={'text':feeds()[MISSING]}
        prior=len(h.requests)
        await h.go('sectors')
        await h.page.wait_for_function(SETTLED, arg=20)
        await h.page.wait_for_timeout(400)  # Observe deferred re-entry scheduling.
        assert not any('finance/chart/' in (r['url'] or '') for r in h.requests[prior:])
        assert await table.inner_text()==before
        # Positive control: same corrected fixture succeeds when full refresh is forced.
        await h.page.get_by_role('button',name='현재 시장 섹터·테마 새로고침',exact=True).click()
        await h.page.wait_for_function(
            "()=>document.querySelector('.stv2-table')?.querySelectorAll('tr:has(td)').length===11")
        assert sum(r['url']==MISSING for r in h.requests[prior:])==1
        assert_isolated(h)
        return {'scenario':'US industry terminal partial with one restored source',
                'initialRows':10,'revisitRows':10,'revisitFailedInputRetries':0,'afterForceRows':11}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact = Path(tmp)/'public'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            opts = {'executable_path':args.chromium} if args.chromium else {}
            browser = await pw.chromium.launch(headless=True,**opts)
            try:
                report={'browser':browser.version,'width':344,'realProviderCalls':0,
                        'reproductions':[await kr_window_warm(browser,artifact,tmp),
                                         await terminal_partial(browser,artifact,tmp)]}
                print(json.dumps(report,ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    asyncio.run(main(p.parse_args()))

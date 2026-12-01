"""Packaged dashboard: dated close display and bound evidence by browser profile."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path
from datetime import datetime

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, FIXED_TIME, Harness, UI_KEY, build, fixed_feeds, history_url
from browser_phase2_screen_reuse import end, chart_requests

CRITERIA={'market':'US','group':'theme','period':'20d'}


async def closed(browser,artifact,tmp):
    feeds=fixed_feeds()
    t=lambda date:int(datetime.fromisoformat(date).timestamp())
    for url,entry in feeds.items():
        if 'finance/chart/' not in url or '&range=1y' not in url: continue
        data=json.loads(entry['text']); q=data['chart']['result'][0];meta=q['meta']
        if meta.get('currency')!='USD':continue
        time=t('2026-11-25T14:30:00+00:00')
        q['timestamp'].append(time)
        for values in q['indicators']['quote'][0].values(): values.append(values[-1])
        meta['exchangeTimezoneName']='America/New_York'
        meta['regularMarketTime']=t('2026-11-25T20:59:30+00:00')
        meta['currentTradingPeriod']={'regular':{'start':time,'end':t('2026-11-25T21:00:00+00:00')}}
        entry['text']=json.dumps(data)
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    await h.page.clock.set_fixed_time('2026-11-25T21:06:00Z')
    ui=json.dumps({'market':'US','category':'theme','mode':'swing','period':'20d'})
    await h.page.add_init_script(f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)})")
    try:
        await h.login('sectors'); await end(h,expect='ready')
        await h.page.wait_for_function("async c=>(await MYInvestFinalPublicSeriesIdbV1.readPreview(c))?.observation?.day==='2026-11-25'",arg=CRITERIA)
        states=[]
        for when in ('2026-11-25T22:01:00Z','2026-11-26T19:00:00Z'):
            await h.page.clock.set_fixed_time(when)
            # Simulated user activity only, not a real session or bypass.
            await h.page.evaluate("()=>AUTH_STORAGE.setItem('invest_last_active',String(Date.now()-1000))")
            n=len(h.requests)
            await h.page.reload(wait_until='domcontentloaded')
            old=await end(h,expect='stale')
            panel=h.page.locator('.stv2-saved-preview')
            assert '정정 여부 미확인' in await panel.inner_text()
            assert await h.page.locator('.stv2-us-themes').count()==0
            assert len(chart_requests(h,n))==0,chart_requests(h,n)
            states.append({'date':when,'chart':0,'state':old['status']})
        n=len(h.requests)
        await h.page.get_by_role('button',name='현재 시장 섹터·테마 새로고침',exact=True).click()
        await end(h,greater=old['analysisId'],expect='ready')
        assert sum(chart_requests(h,n).values())==31
        return {'scope':'actual packaged US theme; simulated close observations','cases':states,'manual':31}
    finally:
        await h.close()


async def evidence(browser,artifact,tmp):
    h=await Harness(browser,artifact,fixed_feeds(),344).start_browser(tmp)
    await h.page.clock.set_fixed_time(FIXED_TIME)
    ui=json.dumps({'market':'US','category':'theme','mode':'swing','period':'20d'})
    await h.page.add_init_script(f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)})")
    try:
        await h.login('sectors');await end(h,expect='ready')
        await h.page.wait_for_function("async c=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readSectorEvidence(c))",arg=CRITERIA)
        await h.go('market')
        await h.page.reload(wait_until='domcontentloaded')
        await h.page.wait_for_function("()=>DashboardShell.getStatus().page==='market'")
        assert await h.page.evaluate("()=>MYInvestPublicSectorEvidenceV1.read({market:'US',period:'20d'}).length")==0
        await h.page.get_by_role('button',name='한국장 표시 · 미국장 전환',exact=True).click()
        await h.page.get_by_role('button',name='투자 대응 · 단타 / 스윙',exact=True).click()
        await h.page.locator('.miv-dialog').get_by_role('button',name='스윙',exact=True).click()
        await h.page.wait_for_function('()=>!MK_BUSY')
        await h.page.wait_for_timeout(700)
        n=len(h.requests)
        await h.page.get_by_text('산업·테마 관측 근거',exact=True).click()
        await h.page.locator('.miv-public-sector-evidence').get_by_text('(SPY)',exact=False).first.wait_for()
        assert not chart_requests(h,n),h.requests[n:]
        # A changed unrelated US ticker must not tombstone the binding.
        await h.page.evaluate("c=>MYInvestFinalPublicSeriesIdbV1.invalidateSectorEvidence({...c,symbol:'OUTSIDE'})",CRITERIA)
        assert await h.page.evaluate("async c=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readSectorEvidence(c))",CRITERIA)
        await h.page.evaluate("c=>MYInvestFinalPublicSeriesIdbV1.invalidateSectorEvidence({...c,symbol:'SPY'})",CRITERIA)
        assert await h.page.evaluate("c=>MYInvestFinalPublicSeriesIdbV1.readSectorEvidence(c)",CRITERIA) is None
        return {'scope':'actual packaged market disclosure after reload','dependencyBound':True,'chartsForDisclosure':0,'tombstone':True,'unrelatedPreserved':True,'benchmarkInvalidated':True}
    finally:
        await h.close()


async def main(b):
    with tempfile.TemporaryDirectory() as temp:
        artifact=Path(temp)/'public';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=b)
            try: print(json.dumps([await closed(browser,artifact,temp),await evidence(browser,artifact,temp)],indent=2))
            finally: await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args().chromium))

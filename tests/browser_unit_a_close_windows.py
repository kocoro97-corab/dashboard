"""Synthetic packaged dashboard: first US holiday switch into an unopened horizon."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import (
    BASE, ENDPOINT, Harness, ROOT, STATUS, UI_KEY, build, fixed_feeds, history_url, oracle, validate_output,
)
from browser_phase2_screen_reuse import chart_requests, end

CLOSE='2026-11-25T21:06:00Z'
HOLIDAY='2026-11-26T19:00:00Z'


def close_feeds(gap):
    feeds=fixed_feeds()
    stamp=lambda s:int(datetime.fromisoformat(s).timestamp())
    for url,entry in feeds.items():
        if not url.endswith('interval=1d&range=1y'):
            continue
        data=json.loads(entry['text'])
        q=data['chart']['result'][0];meta=q['meta']
        if meta.get('currency')!='USD':
            continue
        start=stamp('2026-11-25T14:30:00+00:00')
        q['timestamp'].append(start)
        for values in q['indicators']['quote'][0].values():
            values.append(values[-1])
        meta.update(exchangeTimezoneName='America/New_York',regularMarketTime=stamp('2026-11-25T20:59:30+00:00'),
                    currentTradingPeriod={'regular':{'start':start,'end':stamp('2026-11-25T21:00:00+00:00')}})
        if gap and url==history_url('NVDA'):
            cut=len(q['timestamp'])-40
            q['timestamp'].pop(cut)
            for values in q['indicators']['quote'][0].values():
                values.pop(cut)
        entry['text']=json.dumps(data)
    return feeds


async def run(browser,artifact,tmp,scope,candidate,gap=False):
    h=await Harness(browser,artifact,close_feeds(gap),344).start_browser(tmp)
    p=h.page
    await p.clock.set_fixed_time(CLOSE)
    ui=json.dumps({'market':'US','category':scope,'period':'20d','mode':'swing'})
    await p.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                            f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)})")
    criteria={'market':'US','group':scope}
    t20=dict(criteria,period='20d')
    try:
        await h.login('sectors')
        await end(h,expect='ready')
        await p.wait_for_function("async c=>(await MYInvestFinalPublicSeriesIdbV1.readPreview(c))?.observation?.day==='2026-11-25'",arg=t20)
        saved={}
        if candidate:
            wanted=['1d','5d'] if gap else ['1d','5d','60d']
            for period in wanted:
                c=dict(criteria,period=period)
                await p.wait_for_function('async c=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readPreview(c))',arg=c)
                record=await p.evaluate('async c=>await MYInvestFinalPublicSeriesIdbV1.readPreview(c)',c)
                if not gap:
                    expected=oracle(h.feeds,'US',scope,int(period[:-1]))
                    if scope=='industry':
                        display_names=await p.locator('.stv2-table tr:has(td) td:first-child').all_text_contents()
                        # The row labels are human translations followed by (symbol).
                        expected={name.rsplit(' (',1)[0]:expected[name.rsplit(' (',1)[-1].split(')',1)[0]] for name in display_names if 'ETF 대리지표' in name}
                    assert validate_output([(r['name'],r['change'],r['relative']) for r in record['rows']],expected),(record,expected)
                assert record['observation']=={'day':'2026-11-25','clock':'16:00'}
                saved[period]=len(record['rows'])
        c60=dict(criteria,period='60d')
        alternate=await p.evaluate('async c=>await MYInvestFinalPublicSeriesIdbV1.readPreview(c)',c60)
        assert bool(alternate)==(candidate and not gap)
        await p.clock.set_fixed_time(HOLIDAY)
        await p.evaluate("()=>AUTH_STORAGE.setItem('invest_last_active',String(Date.now()-1000))")
        await p.reload(wait_until='domcontentloaded')
        closed=await end(h,expect='stale')
        mark=len(h.requests)
        await p.locator('.stv2-swing-periods').get_by_role('button',name='60일',exact=True).click()
        outcome='stale' if candidate and not gap else ('partial' if gap else 'ready')
        await end(h,greater=closed['analysisId'],expect=outcome)
        reqs=chart_requests(h,mark)
        total=sum(reqs.values())
        synth=sum(r.get('syntheticProviderCalls',0) for r in h.requests[mark:] if r['url'] in reqs)
        if outcome=='stale':
            assert total==0 and synth==0
            assert '투자전략에 미반영' in await p.locator('.stv2-saved-preview').inner_text()
            assert not await p.evaluate("()=>MYInvestPublicSectorEvidenceV1.read({market:'US',period:'60d'}).length")
            assert await p.locator('.stv2-saved-preview').locator('p').count()==len(alternate['rows'])+2
        else:
            assert total==synth==(31 if scope=='theme' else 12)
            if not gap:
                selected=await p.evaluate(STATUS,{'market':'US','scope':scope,'days':60})
                assert validate_output(selected['observed'],oracle(h.feeds,'US',scope,60)),selected
        assert not h.errors,h.errors
        return {'scope':scope,'missing_sixty_day_input':gap,'known_close_alternate_rows':saved,
                'holiday_60d_relay':total,'synthetic_provider':synth,'status':outcome}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        candidate=Path(temp)/'candidate'
        build(candidate,relay_endpoint=ENDPOINT)
        baseline=Path(temp)/'baseline'
        shutil.copytree(candidate,baseline)
        (baseline/'js/page-sectors.js').write_bytes(subprocess.check_output(
            ['git','show',f'{args.baseline}:js/page-sectors.js'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=[await run(browser,baseline,temp,scope,False) for scope in ('theme','industry')]
                b=[await run(browser,candidate,temp,scope,True) for scope in ('theme','industry')]
                risk=await run(browser,candidate,temp,'theme',True,True)
                print(json.dumps(dict(baseline=a,candidate=b,gap=risk,real_provider_calls=0),indent=2,ensure_ascii=False))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    p.add_argument('--baseline',default='c15d11a')
    asyncio.run(main(p.parse_args()))

"""Packaged dashboard in an isolated synthetic US holiday / KR session."""
import argparse
import asyncio
import json
import subprocess
import shutil
import tempfile
from pathlib import Path
from urllib.parse import unquote

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, Harness, ROOT, UI_KEY, build, history_url
from browser_phase2_screen_reuse import chart_requests, end
from browser_unit_a_close_windows import CLOSE, close_feeds

HOLIDAY='2026-11-26T05:10:00Z'  # Thanksgiving; 14:10 in Korea. No Korean holiday inference.
NEXT_CORE='2026-11-27T15:00:00Z'
RETURN="""()=>{document.dispatchEvent(new Event('visibilitychange'));
window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));}"""


async def run(browser,artifact,tmp,candidate,mode):
    h=await Harness(browser,artifact,close_feeds(False),344).start_browser(tmp)
    p=h.page
    await p.clock.set_fixed_time(CLOSE)
    c={'market':'US','group':'industry','period':'20d'}
    ui=json.dumps({'market':'US','category':'industry','period':'20d','mode':'swing'})
    await p.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})&&!localStorage.getItem({json.dumps(UI_KEY)}))"
                            f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)})")
    async def result(market,status):
        row=await p.wait_for_function('''({market,status})=>{
          const rows=MYInvestWebPerformance.dataSnapshot().filter(x=>x.market===market&&x.period===20);
          return rows.find(x=>x.status===status);
        }''',arg=dict(market=market,status=status))
        return await row.json_value()
    def split(mark):
        raw=chart_requests(h,mark)
        kr={u:n for u,n in raw.items() if unquote(u).split('?')[0].endswith(('^KS11','.KS','.KQ'))}
        return dict(US=sum(raw.values())-sum(kr.values()), KR=sum(kr.values()))
    try:
        await h.login('sectors')
        await end(h,expect='ready')
        await p.wait_for_function("async c=>(await MYInvestFinalPublicSeriesIdbV1.readPreview(c))?.observation?.day==='2026-11-25'",arg=c)
        await p.clock.set_fixed_time(HOLIDAY)
        await p.evaluate("()=>AUTH_STORAGE.setItem('invest_last_active',String(Date.now()-1000))")
        new_ui=json.dumps({'market':'MIX','category':'industry','period':'20d','mode':'swing'})
        await p.evaluate("({key,state})=>localStorage.setItem(key,state)",dict(key=UI_KEY,state=new_ui))
        fault=history_url('^KS11')
        if mode=='kr-failure':h.overrides[fault]={'text':'{}','delayMs':75}
        before=len(h.requests)
        await p.reload(wait_until='domcontentloaded')
        await end(h,expect='stale' if candidate else 'ready')
        await result('KR','failed' if mode=='kr-failure' else 'ready')
        def initiated_chart():
            return [r for r in h.requests[before:] if '/finance/chart/' in (r['url'] or '')]
        for _ in range(100):
            if all('http' in r for r in initiated_chart()):break
            await asyncio.sleep(.02)
        assert all('http' in r for r in initiated_chart()),'unsettled fixture read'
        reads=split(before)
        chart_rows=[r for r in h.requests[before:] if (r['url'] or '').find('/finance/chart/')>=0 and 'http' in r]
        meter={field:sum(r[field] for r in chart_rows) for field in
               ('syntheticProviderCalls','syntheticProviderBytes','syntheticRelayBodyBytes')}
        if mode!='kr-failure':assert meter['syntheticProviderCalls']==sum(reads.values()),(meter,reads)
        else:assert 1<=meter['syntheticProviderCalls']<=sum(reads.values()),(meter,reads)
        assert meter['syntheticRelayBodyBytes']>meter['syntheticProviderBytes']>0,meter
        assert reads['US']==(0 if candidate else 12),reads
        if mode=='kr-failure':
            # Mount and shell refresh can make separate attempts if the first
            # benchmark failure already settled. Neither may fan out to members.
            assert 1<=reads['KR']<=2 and set(chart_requests(h,before))=={fault},reads
        else:
            assert reads['KR']==3,reads
        us=p.locator('.stv2-mixed > section').nth(1)
        kr=p.locator('.stv2-mixed > section').first
        if mode=='kr-failure':
            assert '시계열 수신 또는 검증 실패' in await kr.inner_text()
        if candidate:
            assert '투자전략에 미반영' in await us.locator('.stv2-us-dated').inner_text()
            assert not await p.evaluate("()=>MYInvestPublicSectorEvidenceV1.read({market:'US',period:'20d'}).length")
            # Duplicate foreground events do not create additional US reads.
            mark=len(h.requests)
            await p.evaluate(RETURN);await p.wait_for_timeout(300)
            assert split(mark)['US']==0
            if mode=='normal':
                await p.clock.set_fixed_time(NEXT_CORE)
                await p.evaluate("()=>AUTH_STORAGE.setItem('invest_last_active',String(Date.now()-1000))")
                mark=len(h.requests)
                await p.evaluate(RETURN)
                await end(h,expect='ready')
                assert split(mark)['US']==12,split(mark)
                assert not await us.locator('.stv2-us-dated').count()
        assert not h.errors,h.errors
        return {'mode':mode,'chart_requests':reads,'chart_meter':meter,'KR_holiday_inferred':False,'US_reference_only':candidate}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        candidate=Path(temp)/'candidate';build(candidate,relay_endpoint=ENDPOINT)
        baseline=Path(temp)/'baseline';shutil.copytree(candidate,baseline)
        name='js/page-sectors.js'
        (baseline/name).write_bytes(subprocess.check_output(['git','show',f'{args.baseline}:{name}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await run(browser,baseline,temp,False,'normal')
                b=await run(browser,candidate,temp,True,'normal')
                failure=await run(browser,candidate,temp,True,'kr-failure')
                print(json.dumps(dict(baseline=a,candidate=b,failure=failure,real_provider_calls=0),indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chromium')
    parser.add_argument('--baseline',default='c60b76e')
    asyncio.run(main(parser.parse_args()))

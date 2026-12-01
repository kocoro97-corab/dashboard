"""Paced route settlement vs. detailed final DOM, using existing app telemetry."""
import asyncio
from collections import Counter
from datetime import datetime
import json
from pathlib import Path
import tempfile
import time

from playwright.async_api import TimeoutError as BrowserTimeout, async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, UI_KEY, build, fixed_feeds

ROUTES=('market','sectors','strategy','news','accounts/holdings','home')
SNAPSHOT="""path=>{
  const page=path.split('/')[0], perf=MYInvestWebPerformance;
  const panel=document.querySelector(path==='sectors'?'.stv2':'.workflow-conditional');
  return {
    shell:perf.snapshot().samples.filter(r=>r.page===page&&r.phase==='navigation'),
    analysis:perf.dataSnapshot().filter(r=>Number.isSafeInteger(r.analysisId)),
    panelId:Number(panel?.dataset.analysisRun)||null,panelStage:panel?.dataset.analysisStage??null
  };
}"""


async def observe(browser,artifact,tmp,width):
    h=await Harness(browser,artifact,fixed_feeds(),width,private_reads=True).start_browser(tmp)
    p=h.page
    rows=[]
    try:
        await p.clock.install(time=FIXED_TIME)
        await p.add_init_script(f"""if(location.origin==='https://kocoro97-corab.github.io'){{
          localStorage.setItem({json.dumps(UI_KEY)},JSON.stringify({{market:'US',category:'theme',mode:'swing',period:'5d'}}));
          sessionStorage.setItem('myinvest_strategy_selection_v2',JSON.stringify({{
            market:'US',symbol:'AAPL',mode:'swing',period:'5d',at:{int(datetime.fromisoformat(FIXED_TIME).timestamp()*1000)}
          }}));
        }}""")
        await h.login('home')
        for path in ROUTES:
            pre=await p.evaluate(SNAPSHOT,path)
            request_start=len(h.requests)
            start=time.monotonic()
            await p.evaluate("path=>DashboardShell.navigate('/'+path)",path)
            await p.wait_for_function("""path=>DashboardShell.getStatus().path==='/'+path&&
              document.getElementById('pageViewport')?.children.length""",arg=path)
            await p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
            entry=round((time.monotonic()-start)*1000,2)
            timeout=False
            try:
                await p.wait_for_function("""({path, previous})=>
                  MYInvestWebPerformance.snapshot().samples.filter(r=>r.page===path.split('/')[0]&&
                    r.phase==='navigation').length>previous""",arg={'path':path,'previous':len(pre['shell'])},timeout=35000)
            except BrowserTimeout:
                timeout=True
            after=await p.evaluate(SNAPSHOT,path)
            settlement=after['shell'][len(pre['shell']):]
            before_ids={r['analysisId'] for r in pre['analysis']}
            detailed=path in ('sectors','strategy')
            detail_timeout=False
            if detailed:
                try:
                    await p.wait_for_function('''({path, earlier})=>{
                      const panel=document.querySelector(path==='sectors'?'.stv2':'.workflow-conditional');
                      const id=Number(panel?.dataset.analysisRun);
                      return id&&!earlier.includes(id)&&MYInvestWebPerformance.dataSnapshot().some(r=>r.analysisId===id);
                    }''',arg={'path':path,'earlier':sorted(before_ids)},timeout=12000)
                except BrowserTimeout:
                    detail_timeout=True
                after=await p.evaluate(SNAPSHOT,path)
            lane_rows=[r for r in after['analysis'] if r['analysisId'] not in before_ids and
                       r['view'] in ({'sectors','themes'} if path=='sectors' else {'strategy'})] if detailed else []
            linked=next((r for r in lane_rows if r['analysisId']==after['panelId']),None)
            if linked and linked['finalDomMs'] is not None:
                assert linked['analysisCompleteMs'] is not None
                assert linked['finalDomMs']>=linked['analysisCompleteMs'] and after['panelStage']=='final',after
            requests=h.requests[request_start:]
            rows.append({'firstVisitAnalysisRows':len(lane_rows) if detailed else None,
                         'relayRequestsBeganDuringWindow':len(requests),
                         'publicReadsBeganDuringWindow':sum(r['action']=='publicFetch' for r in requests),
                         'responseCodesObserved':dict(Counter(str(r['http']) for r in requests if 'http' in r)),
                         'syntheticProviderCallsObserved':sum(r.get('syntheticProviderCalls',0) for r in requests),
                         'path':'/'+path,'entryAndTwoFramesMs':entry,'routeRefreshSettlement':settlement,
                         'settlementTimedOut':timeout,'detailedTelemetrySupportedByRoute':detailed,
                         'detailedObservationTimedOut':detail_timeout,
                         'detailedRows':lane_rows,'visiblePanelTaggedFinal':bool(linked and after['panelStage']=='final'),
                         'visiblePanelAnalysisId':after['panelId'] if detailed else None,
                         'panelLinkedAnalysisCompleteMs':linked['analysisCompleteMs'] if linked else None,
                         'panelLinkedFinalDomMs':linked['finalDomMs'] if linked else None})
        assert not h.errors,h.errors
        return {'widthCssPx':width,'routes':rows,'realProviderCalls':0}
    finally:
        await h.close()


async def main():
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            try:
                rows=[await observe(browser,artifact,tmp,width) for width in (344,690)]
            finally:
                await browser.close()
    print(json.dumps({'scope':'paced synthetic; shell settlement is not all data ready; final DOM requires matching visible analysis ID',
                      'rounds':rows},indent=2))
    if any(r['settlementTimedOut'] or (r['path']=='/strategy' and
           (r['detailedObservationTimedOut'] or r['firstVisitAnalysisRows']!=1))
           for width in rows for r in width['routes']):
        raise SystemExit(1)


if __name__=='__main__':
    asyncio.run(main())

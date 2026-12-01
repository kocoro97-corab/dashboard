"""Packaged real News-free sector UI, synthetic provider only."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, Harness, UI_KEY, build, fixed_feeds
from browser_phase2_screen_reuse import end, chart_requests
from public_integration_support import ETF, history, history_url

PROBE="""(() => {
 let installed=false;
 window.__strictRotation=[];
 Object.defineProperty(window,'MYInvestSectorCacheRotationBridge',{
   configurable:true,set(bridge){
     if(installed)return;
     installed=true;
     Object.defineProperty(window,'MYInvestSectorCacheRotationBridge',{configurable:true,value:{
       ...bridge,evaluate(args){
        let calls=0;const parse=Date.parse;Date.parse=function(...values){calls++;return parse.apply(this,values)};
        try{
         const out=bridge.evaluate(args);__strictRotation.push({status:out.status,parses:calls,rows:out.candidates?.length});return out;
        }finally{Date.parse=parse}
       }
     }})
   }
 });
})()"""


async def case(browser, artifact, tmp):
    feeds=fixed_feeds()
    for symbol in ['SPY',*ETF]:
        doc=history(symbol,count=252)
        doc['chart']['result'][0]['meta']['exchangeTimezoneName']='America/New_York'
        feeds[history_url(symbol)]={'text':json.dumps(doc),'delayMs':25}
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    try:
        await h.page.clock.set_fixed_time('2026-11-17T16:30:00Z')
        await h.page.add_init_script(PROBE)
        settings=json.dumps(dict(market='US',category='industry',period='20d',mode='swing'))
        await h.page.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(settings)});")
        await h.login('sectors')
        completed=await end(h,expect='ready')
        history_rows=[]
        async def snapshot(n):
            await h.page.locator('.stv2-verified-rotation table tr').nth(11).wait_for(state='attached')
            rows=await h.page.locator('.stv2-verified-rotation table tr').all_text_contents()
            history_rows.append({'period':n,'values':sorted(rows[1:])})
        await snapshot(20)
        prior=len(h.requests); steps=[]
        for n in [5,60,20]:
            await h.page.get_by_role('button',name=f'{n}일',exact=True).click()
            if n!=20:
                completed=await end(h,completed['analysisId'],expect='ready')
            else:
                await h.page.wait_for_function("()=>document.querySelector('.stv2').innerText.includes('기간 20거래일')")
            await snapshot(n)
            steps.append((await h.page.evaluate('__strictRotation')).copy())
        nodes=await h.page.evaluate('__strictRotation')
        assert len(nodes)==3 and all(n['rows']==11 and n['status']=='descriptive' for n in nodes),nodes
        assert not chart_requests(h,prior),h.requests[prior:]
        return {'strictAssessments':nodes,'sequenceTrace':steps,'warmChartRequests':0,'screenRows':history_rows}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        prev=Path(tmp)/'base';next=Path(tmp)/'candidate'
        build(prev,root=Path(args.baseline_root),relay_endpoint=ENDPOINT)
        build(next,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await case(browser,prev,tmp);b=await case(browser,next,tmp)
                assert a.pop('screenRows')==b.pop('screenRows')
                assert [x['parses'] for x in a['strictAssessments'][1:]] == [a['strictAssessments'][0]['parses']]*2
                assert [x['parses'] for x in b['strictAssessments'][1:]] == [3,3]
                print(json.dumps({'synthetic':True,'exactScreenEquivalence':True,'baseline':a,'candidate':b},indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--chromium');p.add_argument('--baseline-root',required=True)
    asyncio.run(main(p.parse_args()))

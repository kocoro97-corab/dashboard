"""Paired packaged synthetic home/global-market DOM and interaction check."""
import argparse
import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, ROOT, build, fixed_feeds

FIXED='2026-11-27T03:00:00Z'
PROBE="""({market,expectStable})=>{
 const main=document.querySelector(market?'.miv-grid':'.homev4-main');
 const selectors=market?['.miv-grid','#cards']:['.homev4-main','.homev4-support','.homev4-summary','.homev4-assets','#cards'];
 const sections=selectors.map(s=>document.querySelector(s)),original=[...main.children],content=main.innerText;
 const tick=market?main.querySelector('iframe'):null;
 const signal=()=>{renderCards();if(market)window.dispatchEvent(new CustomEvent('myinvest:market-lane'))};
 const mo=new MutationObserver(()=>{});
 sections.forEach(s=>mo.observe(s,{subtree:true,childList:true,characterData:true,attributes:true}));
 if(market)original[0].focus();
 for(let i=0;i<8;i++)signal();
 const unchanged=mo.takeRecords().length, same=original.every((el,i)=>el===main.children[i]), focus=!market||document.activeElement===original[0];
 if(main.innerText!==content||same!==expectStable||market&&focus!==expectStable)throw Error('identical render '+JSON.stringify({unchanged,same,focus}));
 if(tick&&market&&tick!==main.querySelector('iframe'))throw Error('reference widget was replaced');
 if((unchanged===0)!==expectStable)throw Error('mutation mismatch '+unchanged);
 const price=4321.25,old=Q['^KS11'];
 Q['^KS11']={...old,p:price};signal();
 const changed=mo.takeRecords().length;
 const actual=main.children[0].querySelector(market?'.miv-value':'dd').textContent;
 if(actual!=='4,321.25'||changed<=0)throw Error('new quote not drawn '+actual);
 const priceChanged=main.children[1]===original[1];
 if(priceChanged!==expectStable)throw Error('unrelated quote node');
 Q['^KS11']={...Q['^KS11'],refreshFailed:true};signal();
 const stale=main.children[0].querySelector(market?'.miv-provenance':'.homev4-provenance').textContent;
 if(!stale.includes(market?'이전 자료':'유효시간 지남'))throw Error('failure state not drawn '+stale);
 Q['^KS11']=old;signal();
 mo.disconnect();
 return {unchangedMutationsOverEightUpdates:unchanged,priceChangeMutations:changed,sameNodes:same,focusPreserved:focus,stableUnrelatedCard:priceChanged,referenceFrameExists:!!tick,stale};
}"""


async def run(browser, artifact, tmp, mode, candidate):
    h=await Harness(browser,artifact,fixed_feeds(),344).start_browser(tmp)
    p=h.page
    try:
        await p.clock.set_fixed_time(FIXED)
        await h.login(mode)
        await p.evaluate("()=>{window.testReleaseForeground=MYInvestForegroundRead()}")
        await p.wait_for_function("()=>Q['^KS11']?.p>0&&DashboardTransport.readState().active===0&&DashboardTransport.readState().queued===0")
        await p.evaluate("()=>{Q['^KS11']={...Q['^KS11'],refreshFailed:false};QT['^KS11']=Date.now()}")
        if mode=='market':
            await p.evaluate("()=>window.dispatchEvent(new CustomEvent('myinvest:market-lane'))")
        else:
            await p.evaluate('()=>renderCards()')
        mark=len(h.requests)
        result=await p.evaluate(PROBE,{'market':mode=='market','expectStable':candidate})
        assert len(h.requests)==mark,h.requests[mark:]
        if mode=='market' and candidate:
            await p.clock.set_fixed_time('2026-11-27T03:01:01Z')
            await p.evaluate("()=>window.dispatchEvent(new CustomEvent('myinvest:market-lane'))")
            card=p.locator('.miv-grid .miv-indicator').first
            title=await card.get_attribute('title')
            assert '수신 유효시간 지남' in title and '최근 갱신 실패' not in title,title
            assert len(h.requests)==mark,h.requests[mark:]
            result['elapsed_receipt_separate_from_failure']=True
            await p.evaluate("()=>{Q.TICK={p:-1123,observedAt:Date.now(),delayed:true};SRC.TICK='I';window.dispatchEvent(new CustomEvent('myinvest:market-lane'))}")
            tick=p.locator('.miv-tick')
            assert 'IBKR · 지연 시세' in await tick.inner_text()
            assert await tick.locator('iframe').count()==0
            await p.clock.set_fixed_time('2026-11-27T03:03:02Z')
            await p.evaluate("()=>window.dispatchEvent(new CustomEvent('myinvest:market-lane'))")
            assert '참고 위젯 · 판정 미연결' in await tick.inner_text()
            assert await tick.locator('iframe').count()==1
            assert len(h.requests)==mark,h.requests[mark:]
            result['tick_invalid_after_120_seconds']=True
        assert not h.errors,h.errors
        return result
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        candidate=Path(tmp)/'candidate';build(candidate,relay_endpoint=ENDPOINT)
        baseline=Path(tmp)/'baseline';shutil.copytree(candidate,baseline)
        for name in ('market','page-home','page-market','page-adapter'):
            path='js/'+name+'.js'
            (baseline/path).write_bytes(subprocess.check_output(['git','show','1044a51:'+path],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                result={}
                for mode in ('home','market'):
                    result[mode]={'baseline':await run(browser,baseline,tmp,mode,False),'candidate':await run(browser,candidate,tmp,mode,True)}
                print(json.dumps({'synthetic':True,'live_provider_calls':0,'results':result},ensure_ascii=False,indent=2))
            finally:
                await browser.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--chromium')
    asyncio.run(main(cli.parse_args()))

"""Synthetic long-session route soak, with logical retention counters, not heap profiling."""
import argparse
import asyncio
import json
from pathlib import Path
import tempfile
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds

TRACK = """()=>{
 const wanted=new Set(['myinvest:stock-selection','myinvest:workflow-themes','keydown','myinvest:theme-preview']);
 const lists={};
 for(const [target,name] of [[window,'win'],[document,'doc']]){
  const add=target.addEventListener,remove=target.removeEventListener;
  target.addEventListener=function(type,fn,opt){
   if(wanted.has(type))(lists[name+':'+type]??=new Set()).add(fn);
   return add.call(this,type,fn,opt);
  };
  target.removeEventListener=function(type,fn,opt){
   if(wanted.has(type))lists[name+':'+type]?.delete(fn);
   return remove.call(this,type,fn,opt);
  };
 }
 window.readFixtureListeners=()=>Object.fromEntries([...Object.entries(lists)].map(([k,v])=>[k,v.size]).sort());
}"""

async def run(browser,artifact,tmp):
    h=await Harness(browser,artifact,fixed_feeds(),344,private_reads=True).start_browser(tmp)
    p=h.page
    try:
        await p.add_init_script('('+TRACK+')()')
        await p.clock.set_fixed_time(FIXED_TIME)
        await h.login('home')
        at_start=await p.evaluate('()=>readFixtureListeners()')
        await p.evaluate("()=>LS('invest_external_settings',{auto:true,minutes:5})")
        stats=[]
        async def go(path):
            await p.evaluate("(path)=>DashboardShell.navigate('/'+path)",path)
            await p.wait_for_function("(path)=>DashboardShell.getStatus().path==='/'+path",arg=path)
            return await p.evaluate("""()=>{
              MYInvestForegroundRead();
              const {retainedJobs,subscribers,running}=DashboardShell.getStatus();
              return {retainedJobs,subscribers,running,accountTimer:EXT_AUTO_TIMER!==null};
            }""")
        for i in range(12):
            for route in ['accounts/ocr','stocks','strategy','sectors','news','home']:
                row=await go(route)
                assert row['accountTimer']==(route=='accounts/ocr'),(route,row)
                assert row['subscribers']<=3,(route,row)
                stats.append(row)
                if route=='news':
                    # A real modal mount/teardown through the production entry point.
                    await p.evaluate('()=>MYInvestCalendar.open()')
                    assert await p.locator('.nev5-overlay').count()==1
                    if i%2:
                        await p.keyboard.press('Escape')
                        assert await p.locator('.nev5-overlay').count()==0
            assert await p.locator('.nev5-overlay').count()==0
            tail=await p.evaluate('()=>readFixtureListeners()')
            assert all(v==at_start.get(k,0) for k,v in tail.items()),(at_start,tail)
        await p.wait_for_function("()=>{const s=DashboardTransport.readState();return !s.active&&!s.queued&&DashboardShell.getStatus().running===0}")
        await p.evaluate('()=>logout()')
        await p.wait_for_function("()=>DashboardShell.getStatus().page===null")
        await p.wait_for_function("()=>{const s=DashboardTransport.readState(),c=DashboardShell.getStatus();return c.retainedJobs===0&&c.subscribers===0&&EXT_AUTO_TIMER===null&&!s.active&&!s.queued}")
        bad={'order','saveExternalHoldings','restoreExternalHoldings','saveExternalAccounts'}
        assert not any(x['action'] in bad for x in h.requests)
        assert not h.errors,h.errors
        return {'synthetic':True,'transitions':len(stats),'calendar_opens':12,'max_retained_context_jobs':max(s['retainedJobs'] for s in stats),
            'max_context_subscribers':max(s['subscribers'] for s in stats),'transport_queue_after_logout':0,'context_jobs_after_logout':0,
            'context_subscribers_after_logout':0,'watched_listener_growth':0,'real_market_calls':0,'real_account_calls':0}
    finally:
        await h.close()

async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'candidate';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            b=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:print(json.dumps(await run(b,artifact,tmp),indent=2))
            finally:await b.close()
if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('--chromium')
    asyncio.run(main(cli.parse_args()))

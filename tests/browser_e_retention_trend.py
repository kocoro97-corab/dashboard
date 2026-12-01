"""Repeated long-wall-time synthetic runs; compare settled post-warmup samples."""
import argparse
import asyncio
import json
import os
from collections import Counter
from pathlib import Path
from statistics import median
import tempfile
import time
import traceback

from playwright.async_api import TimeoutError as BrowserTimeout, async_playwright
from browser_performance_phase1 import ENDPOINT,FIXED_TIME,Harness,build,fixed_feeds

ROUTES=('home','market','sectors','strategy','news','accounts/holdings')
CAPS={'usedHeapBytes':12*1024*1024,'nodes':2500,'jsEventListeners':80,'observedTimers':32}
TRACK="""()=>{
  // Installed after initial login: count only timers registered after this hook.
  const pending=new Map(), original={setTimeout,clearTimeout,setInterval,clearInterval};
  const wrap=(name,repeating)=>function(cb,ms,...args){
    let id;
    if(typeof cb!=='function')return original[name](cb,ms,...args);
    id=original[name].call(window,function(...xs){
      if(!repeating)pending.delete(id);
      return cb.apply(this,xs);
    },ms,...args);
    pending.set(id,repeating?'interval':'timeout');
    return id;
  };
  window.setTimeout=wrap('setTimeout',false);
  window.setInterval=wrap('setInterval',true);
  for(const name of ['clearTimeout','clearInterval'])window[name]=function(id){
    pending.delete(id);return original[name].call(window,id);
  };
  window.readTrendTimers=()=>({
    observedTimers:pending.size,
    observedIntervals:[...pending.values()].filter(x=>x==='interval').length
  });
}"""


async def observe(browser,artifact,tmp,number,duration):
    h=await Harness(browser,artifact,fixed_feeds(),344,private_reads=True).start_browser(tmp)
    p=h.page
    cdp=await p.context.new_cdp_session(p)
    points=[]
    counters=[]
    view_times=[]
    initial=time.monotonic()
    routes=0
    probe_times=[]
    drain_deadlines=[]
    home_refresh_probes=[]
    evidence=Path(os.environ['MYINVEST_LONG_SOAK_RAW']) if os.environ.get('MYINVEST_LONG_SOAK_RAW') else None

    def note(kind, **items):
        if evidence:
            with evidence.open('a',encoding='utf-8') as out:
                out.write(json.dumps({'round':number,'kind':kind,**items})+'\n')

    relay_state="""()=>{const r=DashboardTransport.readState(),s=DashboardShell.getStatus();
      return {...r,path:s.path,running:s.running,retainedJobs:s.retainedJobs,subscribers:s.subscribers,
        stillLoading:/조회 중|연결 중/.test(document.getElementById('pageStatus')?.textContent||'')};}"""
    idle="""()=>{const r=DashboardTransport.readState();
      return r.active===0&&r.queued===0&&DashboardShell.getStatus().running===0;}"""

    try:
        await p.clock.install(time=FIXED_TIME)
        await h.login('home')
        await p.evaluate(TRACK)

        async def cycle():
            nonlocal routes
            for width in (344,690):
                await p.set_viewport_size({'width':width,'height':882})
                for path in ROUTES:
                    start=time.monotonic()
                    await p.evaluate("(path)=>DashboardShell.navigate('/'+path)",path)
                    await p.wait_for_function("""path=>{
                        const shell=DashboardShell.getStatus();
                        const viewport=document.getElementById('pageViewport');
                        return shell.path==='/'+path&&viewport?.children.length;
                    }""",arg=path)
                    await p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
                    entry=await p.evaluate(relay_state)
                    counters.append(entry)
                    entry_ms=round((time.monotonic()-start)*1000,2)
                    view_times.append(entry_ms)
                    note('transition',width=width,entryMs=entry_ms,**entry)
                    # Periodic isolated drain probes preserve pressure on all other navigation.
                    if duration>=900 and (routes+1)%13==0:
                        async def home_refresh_settlement():
                            # Shell refresh settlement is distinct from both first paint
                            # and the global queue; a degraded result is not fresh data.
                            remaining=max(1,40000-(time.monotonic()-start)*1000)
                            try:
                                result=await p.wait_for_function('''()=> {
                                  const value=document.getElementById('pageStatus')?.textContent||'';
                                  if (value.startsWith('연결됨')) return 'settled';
                                  if (value.startsWith('화면 표시됨')) return 'degraded';
                                  if (document.getElementById('pageStatus')?.classList.contains('shell-error')) return 'error';
                                  return false;
                                }''',timeout=int(remaining))
                                status=await result.json_value()
                            except BrowserTimeout:
                                status='timeout'
                            result={'width':width,'status':status,'entryMs':entry_ms,
                                    'elapsedMs':round((time.monotonic()-start)*1000,2)}
                            home_refresh_probes.append(result)
                            note('home-refresh-probe',**result)
                        home_probe=asyncio.create_task(home_refresh_settlement()) if path=='home' else None
                        try:
                            await p.wait_for_function(idle,timeout=40000)
                        except BrowserTimeout:
                            # Right-censored latency; keep testing subsequent navigation and
                            # logout instead of selecting only a successful session.
                            point={'width':width,'thresholdMs':40000,**(await p.evaluate(relay_state))}
                            drain_deadlines.append(point)
                            note('completion-timeout',**point)
                        else:
                            drain_ms=round((time.monotonic()-start)*1000,2)
                            point={'path':'/'+path,'width':width,'entryMs':entry_ms,'globalDrainMs':drain_ms}
                            probe_times.append(point)
                            note('completion-probe',**point)
                        finally:
                            if home_probe is not None:
                                await home_probe
                    routes+=1

        async def sample(stage):
            settle_started=time.monotonic()
            deadline=settle_started+40
            initial_relay=await p.evaluate("()=>{const r=DashboardTransport.readState();return {active:r.active,queued:r.queued,backpressureMs:r.backpressureMs}}")
            recaptures=0
            if duration>=900:
                deadline+=55  # preserve resource observations through bounded relay pauses
            while time.monotonic()<deadline:
                remaining=max(1,int((deadline-time.monotonic())*1000))
                try:
                    await p.wait_for_function("""()=>{
                        const r=DashboardTransport.readState();
                        return r.active===0&&r.queued===0&&DashboardShell.getStatus().running===0;
                    }""",timeout=remaining)
                except Exception as exc:
                    info=await p.evaluate("""()=>{
                        const {active,queued,backpressureMs,oldestQueuedMs}=DashboardTransport.readState(), {path,running}=DashboardShell.getStatus();
                        return {active,queued,backpressureMs,oldestQueuedMs,path,running};
                    }""")
                    raise RuntimeError({'round':number,'checkpoint':stage,'settleState':info,'earlierSamples':points}) from exc
                await cdp.send('HeapProfiler.collectGarbage')
                heap = await cdp.send('Runtime.getHeapUsage')
                dom = await cdp.send('Memory.getDOMCounters')
                state=await p.evaluate("""()=>{
                    const r=DashboardTransport.readState(), shell=DashboardShell.getStatus();
                    return {path:shell.path,active:r.active,queued:r.queued,running:shell.running,retainedJobs:shell.retainedJobs,
                    subscribers:shell.subscribers,accountTimer:EXT_AUTO_TIMER!==null,...readTrendTimers()};
                }""")
                # A new app read may start while CDP is measuring. Discard
                # that in-flight sample rather than treating it as retained.
                if state['active'] or state['queued'] or state['running']:
                    recaptures+=1
                    continue
                points.append({'stage':stage,'wallSeconds':round(time.monotonic()-initial,2),
                               'routes':routes,'usedHeapBytes':int(heap['usedSize']),
                               'drainEntry':initial_relay,'drainWallSeconds':round(time.monotonic()-settle_started,2),
                               'recaptures':recaptures,**dom,**state})
                note('checkpoint',**points[-1])
                return
            raise RuntimeError({'round':number,'checkpoint':stage,'recaptures':recaptures,'earlierSamples':points})

        # First observation before the lazy paths. All subsequent trend samples
        # run at the same settled route/width, with the same GC procedure.
        await sample('cold-home')
        for _ in range(3):
            await cycle()
        await sample('warmup-end')
        steady_start=time.monotonic()
        for segment in range(1,5):
            end=steady_start + segment*duration/4
            while True:
                await cycle()
                left=end-time.monotonic()
                if left<=0:
                    break
                await asyncio.sleep(min(1.2,left))
            await sample(f'steady-{segment}')

        steady=points[1:]
        spans={k:max(x[k] for x in steady)-steady[0][k] for k in CAPS}
        before_logout=time.monotonic()-steady_start
        assert before_logout>=duration, before_logout
        assert all(x['path']=='/accounts/holdings' for x in steady),steady
        assert all(spans[k]<=cap for k,cap in CAPS.items()),(spans,points)
        assert all(x['documents']<=steady[0]['documents']+1 for x in steady),steady
        await p.evaluate('()=>logout()')
        await p.wait_for_function("()=>DashboardShell.getStatus().path===null&&!LS('invest_session_token')")
        await sample('logout')
        last=points[-1]
        if duration>=900:
            request_start=len(h.requests)
            await asyncio.sleep(8)
            await sample('logout-plus-8s')
            late_requests=h.requests[request_start:]
            note('logout-watch',lateRequestActions=[r['action'] for r in late_requests])
            assert not late_requests, late_requests
            assert points[-1]['subscribers']==0 and not points[-1]['accountTimer'] and points[-1]['retainedJobs']==0,points[-1]
            assert points[-1]['observedIntervals']==0,points[-1]
        assert not last['accountTimer'] and last['retainedJobs']==0 and last['subscribers']==0,last
        assert all(not x['queued'] and not x['active'] for x in points),points
        assert not h.errors,h.errors
        assert not any(x['action'] in {'order','saveExternalHoldings','restoreExternalHoldings','saveExternalAccounts'} for x in h.requests)
        return {'round':number,'steadyWallSeconds':round(before_logout,2),'routeTransitions':routes,
                'points':points,'steadyMaxGrowth':spans,
                'peakDuringEntry':{k:max(x[k] for x in counters) for k in ('active','queued','retainedJobs')},
                'isolatedGlobalDrainProbes':len(probe_times)+len(drain_deadlines),
                'globalDrainTimeouts':drain_deadlines,
                'medianRouteToGlobalDrainMs':median([r['globalDrainMs'] for r in probe_times]) if probe_times else None,
                'peakBackpressureMs':max(x['backpressureMs'] for x in counters),
                'peakOldestQueuedMs':max(x['oldestQueuedMs'] for x in counters),
                'relayCompleted':counters[-1]['completed'],'relayCancelled':counters[-1]['cancelled'],
                'fixtureRequestCounts':dict(Counter(r['action'] for r in h.requests)),
                'fixtureHttp429CountsByAction':dict(Counter(r['action'] for r in h.requests if r.get('http')==429)),
                'fixtureRequestsWithResponse':sum('http' in r for r in h.requests),
                'homeGlobalDrainProbeCount':sum(r['path']=='/home' for r in probe_times+drain_deadlines),
                'homeGlobalDrainTimeoutCount':sum(r['path']=='/home' for r in drain_deadlines),
                'homeRefreshProbes':home_refresh_probes,
                'homeRefreshTimeoutCount':sum(r['status']=='timeout' for r in home_refresh_probes),
                'entriesStillLoadingAfterTwoFrames':sum(x['stillLoading'] for x in counters),
                'medianRouteAndTwoFramesMs':median(view_times), 'realProviderCalls':0}
    except BaseException as error:
        note('first-failure',error=str(error),traceback=traceback.format_exc())
        raise
    finally:
        note('fixture-requests',requests=h.requests)
        await cdp.detach()
        await h.close()


async def main(rounds,duration):
    with tempfile.TemporaryDirectory() as folder:
        artifact=Path(folder)/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            try:
                # Isolated sessions share a host, so timings are context-
                # sensitive; measured retention is not a device benchmark.
                results=await asyncio.gather(*(observe(browser,artifact,folder,i+1,duration) for i in range(rounds)), return_exceptions=True)
                errors=[]
                for i,result in enumerate(results,1):
                    if isinstance(result,BaseException):
                        traceback.print_exception(result)
                        errors.append({'round':i,'error':str(result)})
                print(json.dumps({'scope':'real browser wall time, synthetic services, not a physical Fold6',
                    'runtimeConcurrency':rounds,'minimumSteadySecondsPerRound':duration,
                    'timerScope':'registered after initial login; excludes existing timers',
                    'caps':CAPS,'rounds':[r for r in results if isinstance(r,dict)],'failedRounds':errors},indent=2))
                if errors or any(r['globalDrainTimeouts'] or r['homeRefreshTimeoutCount'] or
                                 (duration>=900 and not r['homeRefreshProbes']) for r in results if isinstance(r,dict)):
                    raise SystemExit(1)
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rounds',type=int,choices=range(1,5),default=int(os.environ.get("MYINVEST_LONG_SOAK_ROUNDS",2)))
    parser.add_argument('--seconds',type=float,default=float(os.environ.get("MYINVEST_LONG_SOAK_SECONDS",120)))
    args=parser.parse_args()
    if not 30<=args.seconds<=3600:
        parser.error('--seconds must be between 30 and 3600')
    asyncio.run(main(args.rounds,args.seconds))

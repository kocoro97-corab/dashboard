"""Synthetic Fold-like viewport changes and post-GC retention in one session."""
import argparse
import asyncio
from datetime import datetime, timedelta
import json
from pathlib import Path
import tempfile
import time

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds

VIEWPORTS = ((344, 882), (690, 882))
ROUTES = ('home', 'market', 'sectors', 'strategy', 'news', 'accounts/holdings')
CYCLES = 32
ADVANCE_PER_CYCLE_MS = 75_000
HEAP_GROWTH_CAP = 8 * 1024 * 1024
NODE_GROWTH_CAP = 2500


async def soak(browser, artifact, temp, accelerated):
    h = await Harness(browser, artifact, fixed_feeds(), 344, private_reads=True).start_browser(temp)
    p = h.page
    started = time.monotonic()
    samples, checkpoints = [], []
    cdp = await p.context.new_cdp_session(p)
    try:
        await p.clock.install(time=FIXED_TIME)
        await h.login('home')

        async def visit(route, cycle_number):
            await p.evaluate("(path)=>DashboardShell.navigate('/'+path)", route)
            try:
                await p.wait_for_function("""path=>{
                const s=DashboardShell.getStatus(), box=document.getElementById('pageViewport');
                return s.path==='/'+path && box?.children.length &&
                  !/조회 중|연결 중/.test(document.getElementById('pageStatus')?.textContent || '');
            }""", arg=route)
            except Exception as error:
                info=await p.evaluate("()=>({route:DashboardShell.getStatus().path, signedIn:!!LS('invest_session_token'), status:document.getElementById('pageStatus')?.textContent, running:DashboardShell.getStatus().running})")
                raise AssertionError({'cycle':cycle_number,'wanted':route,**info}) from error
            await p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')

        async def sample(label):
            await p.wait_for_function("""()=>{
               const x=DashboardTransport.readState();
               return x.active===0 && x.queued===0 && DashboardShell.getStatus().running===0
            }""")
            await cdp.send('HeapProfiler.collectGarbage')
            heap = await cdp.send('Runtime.getHeapUsage')
            dom = await cdp.send('Memory.getDOMCounters')
            samples.append({'stage':label,'usedHeapBytes':heap['usedSize'],**dom})

        async def cycle(number, check):
            width, height = VIEWPORTS[number % 2]
            await p.set_viewport_size({'width':width,'height':height})
            for route in ROUTES:
                await visit(route, number)
                if check:
                    point = await p.evaluate("""()=>{
                      const box=document.getElementById('pageViewport');
                      return {width:innerWidth,visible:box.clientWidth>0 && box.clientHeight>0,
                      documentOverflow:document.documentElement.scrollWidth>innerWidth+1,
                      viewportOverflow:box.scrollWidth>box.clientWidth+1,
                      session:!!LS('invest_session_token')}
                    }""")
                    assert point['width']==width and point['visible'] and point['session'], (route,point)
                    assert not point['documentOverflow'] and not point['viewportOverflow'], (route,point)
                    checkpoints.append({'cycle':number,'route':route,**point})

        # Prime both sizes and all lazy menus, then use the same route and size
        # for each memory checkpoint so a different rendered page isn't noise.
        for i in range(4):
            await cycle(i, False)
        await sample('warmed')
        start_time=datetime.fromisoformat(FIXED_TIME.replace('Z','+00:00'))
        for i in range(CYCLES):
            # Advance the observed market time/freshness boundaries only.
            # Leave actual network deadlines and timers running in wall time.
            if accelerated:
                await p.clock.set_system_time(start_time+timedelta(milliseconds=(i+1)*ADVANCE_PER_CYCLE_MS))
            await cycle(i, True)
            await asyncio.sleep(.75)
            if (i+1)%8==0:
                await sample(f'after-{i+1}')
        base, last = samples[0], samples[-1]
        assert last['usedHeapBytes']-base['usedHeapBytes'] <= HEAP_GROWTH_CAP, samples
        assert last['nodes']-base['nodes'] <= NODE_GROWTH_CAP, samples
        assert last['documents'] <= base['documents'] + 1, samples
        assert last['jsEventListeners'] <= base['jsEventListeners'] + 80, samples
        await p.evaluate('()=>logout()')
        await p.wait_for_function("()=>DashboardShell.getStatus().page===null")
        await sample('logged-out')
        assert not h.errors, h.errors
        assert not any(x['action'] in {'order','saveExternalHoldings','restoreExternalHoldings','saveExternalAccounts'} for x in h.requests)
        return {'device':'synthetic two-width viewport, not a physical Fold6',
                'widthsCssPx':[w for w,_ in VIEWPORTS], 'routeTransitions':len(checkpoints),
                'warmupTransitions':4*len(ROUTES),
                'logicalClockAdvancedMs':CYCLES*ADVANCE_PER_CYCLE_MS if accelerated else 0,
                'acceleratedObservationMode':accelerated,'wallSeconds':round(time.monotonic()-started,2),
                'samples':samples,'layoutChecks':checkpoints,
                'caps':{'usedHeapGrowthBytes':HEAP_GROWTH_CAP,'domNodeGrowth':NODE_GROWTH_CAP},
                'realProviderCalls':0}
    finally:
        await cdp.detach()
        await h.close()


async def main(accelerated):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            b=await pw.chromium.launch(headless=True)
            try:print(json.dumps(await soak(b,artifact,tmp,accelerated),indent=2))
            finally:await b.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--accelerate-observation',action='store_true',help='Diagnostic mode, not used as the pass run')
    asyncio.run(main(parser.parse_args().accelerate_observation))

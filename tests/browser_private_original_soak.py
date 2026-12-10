"""Wall-time private-reader retention test. All authentication/data are synthetic."""
import asyncio
import json
import os
from pathlib import Path
import statistics
import tempfile
import time

from playwright.async_api import async_playwright
from browser_private_original import PrivateHarness, PRIMARY, READER, TEXT
from public_integration_support import synthetic_feeds
from browser_e_retention_trend import TRACK
from build_dev_pages import build

CAPS = {'usedHeapBytes': 8 * 1024 * 1024, 'nodes': 1200,
        'jsEventListeners': 50, 'observedTimers': 16}


class DelayedHarness(PrivateHarness):
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.delay_next = False
        self.delay_started = asyncio.Event()
        self.delayed_responses = 0

    async def _route(self, route):
        if route.request.url == READER and route.request.method == 'POST':
            body = json.loads(route.request.post_data or '{}')
            if body.get('action') == 'privateMorningBriefing' and self.delay_next:
                self.delay_next = False
                harness = self
                class DelayedReply:
                    request = route.request
                    async def fulfill(self, **kwargs):
                        # Capture a valid owner response before revocation, then
                        # deliver that same response after navigation/logout.
                        assert kwargs['json']['success'] is True
                        harness.delay_started.set()
                        await asyncio.sleep(.6)
                        harness.delayed_responses += 1
                        return await route.fulfill(**kwargs)
                return await super()._route(DelayedReply())
        return await super()._route(route)


async def observe(browser, artifact, temporary, duration):
    h = await DelayedHarness(browser, artifact, synthetic_feeds(), 344,
                             capability=True).start_browser(temporary)
    p = h.page
    cdp = await p.context.new_cdp_session(p)
    points, timings = [], []
    cycles = 0
    observation_start = time.monotonic()
    raw = Path(os.environ['MYINVEST_PRIVATE_SOAK_RAW']) if os.environ.get('MYINVEST_PRIVATE_SOAK_RAW') else None

    def note(data):
        if raw:
            with raw.open('a') as out:
                out.write(json.dumps(data) + '\n')

    async def ready():
        await p.wait_for_function('(text)=>document.querySelector(".mipr1-source pre")?.textContent===text', arg=TEXT)

    async def sample(label):
        await p.wait_for_function('''()=>{const r=DashboardTransport.readState();
            return r.active===0&&r.queued===0&&DashboardShell.getStatus().running===0}''', timeout=40000)
        await cdp.send('HeapProfiler.collectGarbage')
        heap = await cdp.send('Runtime.getHeapUsage')
        dom = await cdp.send('Memory.getDOMCounters')
        app = await p.evaluate('''()=>{const s=DashboardShell.getStatus();return {
            retainedJobs:s.retainedJobs,subscribers:s.subscribers,...readTrendTimers(),
            signedIn:!!LS('invest_session_token'),privateNodes:document.querySelectorAll('.mipr1').length}}''')
        row = {'stage': label, 'cycles': cycles,
               'observedWallSeconds': round(time.monotonic() - observation_start, 3),
               'usedHeapBytes': heap['usedSize'], **dom, **app}
        points.append(row)
        note({'kind': 'sample', **row})

    async def cycle(width):
        nonlocal cycles
        await p.set_viewport_size({'width': width, 'height': 1000})
        await h.go('home')  # strategy now hosts its own original block (sheets routes design)
        assert await p.locator('.mipr1').count() == 0
        await h.go('news')
        await ready()
        began = time.monotonic()
        await p.locator('.mipr1-controls button').click()
        await ready()
        timings.append((time.monotonic() - began) * 1000)
        layout = await p.evaluate('''()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,
            viewerCount:document.querySelectorAll('.mipr1').length,
            executed:window.__PRIVILEGE_CANARY===true})''')
        assert not layout['overflow'] and layout['viewerCount'] == 1 and not layout['executed'], layout
        cycles += 1

    try:
        await h.login('news')
        await ready()
        await p.evaluate(TRACK)
        for width in (1440, 690, 344, 1440, 690, 344):
            await cycle(width)
        await sample('warmed-344')
        started = time.monotonic()
        next_sample = 60
        print(json.dumps({'kind': 'started', 'durationSeconds': duration}), flush=True)
        while time.monotonic() - started < duration:
            await cycle((1440, 690, 344)[cycles % 3])
            elapsed = time.monotonic() - started
            if elapsed >= next_sample:
                await p.set_viewport_size({'width': 344, 'height': 1000})
                await sample('steady-' + str(int(elapsed)))
                print(json.dumps({'kind': 'progress', 'elapsedSeconds': round(elapsed, 2), 'cycles': cycles}), flush=True)
                next_sample += 60
            await asyncio.sleep(.7)
        elapsed = time.monotonic() - started
        await p.set_viewport_size({'width': 344, 'height': 1000})
        await sample('steady-final-344')
        base, final = points[0], points[-1]
        growth = {key: final[key] - base[key] for key in CAPS}
        assert all(growth[key] <= limit for key, limit in CAPS.items()), {'growth': growth, 'caps': CAPS}
        assert final['documents'] <= base['documents'] + 1
        assert final['retainedJobs'] == 0
        assert await p.evaluate('(text)=>![localStorage,sessionStorage].some(s=>Object.values(s).some(v=>String(v).includes(text)))', TEXT)

        # A valid but late response must not resurrect a reader after navigation.
        h.delay_next = True
        await p.locator('.mipr1-controls button').click()
        await asyncio.wait_for(h.delay_started.wait(), 3)
        await h.go('home')
        await asyncio.sleep(.9)
        assert await p.locator('.mipr1').count() == 0
        assert TEXT not in await p.locator('body').text_content()
        await h.go('news')
        await ready()

        # A late response after logout must not restore private contents or jobs.
        h.delay_started.clear()
        h.delay_next = True
        await p.locator('.mipr1-controls button').click()
        await asyncio.wait_for(h.delay_started.wait(), 3)
        await p.evaluate('logout()')
        await p.wait_for_function('()=>DashboardShell.getStatus().page===null')
        await asyncio.sleep(8)
        await sample('logout-plus-8s')
        logged_out = points[-1]
        assert not logged_out['signedIn'] and logged_out['privateNodes'] == 0
        assert logged_out['retainedJobs'] == logged_out['subscribers'] == logged_out['observedTimers'] == 0, logged_out
        assert TEXT not in await p.locator('body').text_content()
        before = len(h.private_requests)
        await asyncio.sleep(1)
        assert len(h.private_requests) == before
        assert h.delayed_responses == 2
        assert not h.errors, h.errors
        assert not any(str(r['action']).startswith('nh') or 'order' in str(r['action']).lower() for r in h.requests)
        return {'status': 'PASS' if elapsed >= 900 else 'DIAGNOSTIC_ONLY',
                'mode': 'OFFLINE_SYNTHETIC', 'steadyWallSeconds': round(elapsed, 3),
                'cycles': cycles, 'routeTransitions': cycles * 2,
                'privateReads': len(h.private_requests), 'samples': points,
                'growth': growth, 'caps': CAPS, 'lateResponseChecks': 2,
                'refreshMedianMs': round(statistics.median(timings), 2),
                'refreshP95Ms': round(sorted(timings)[int((len(timings)-1)*.95)], 2),
                'physicalFold6': 'NOT_RUN', 'actualProviderCalls': 0, 'orderCalls': 0}
    finally:
        await cdp.detach()
        await h.close()


async def main():
    duration = float(os.environ.get('MYINVEST_PRIVATE_SOAK_SECONDS', '900'))
    if duration < 1 or duration > 3600:
        raise ValueError('Duration must be between 1 and 3600 seconds')
    with tempfile.TemporaryDirectory(prefix='mips-') as temporary:
        artifact = Path(temporary) / 'artifact'
        build(artifact, relay_endpoint=PRIMARY,
              source_branch='feat/private-original-briefing-read-20261126', private_briefing_endpoint=READER)
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                result = await observe(browser, artifact, temporary, duration)
                print(json.dumps(result, indent=2), flush=True)
            finally:
                await browser.close()


if __name__ == '__main__':
    asyncio.run(main())

"""Packaged local fixture: next market requests must not wait on a retired home collector."""
import asyncio
import json
from pathlib import Path
import tempfile
import time

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds


async def observe(browser, artifact, tmp):
    h = await Harness(browser, artifact, fixed_feeds(), 344, private_reads=True).start_browser(tmp)
    p = h.page
    try:
        await p.clock.install(time=FIXED_TIME)
        await h.login('home')
        # Stall the browser-side collector continuation, not the server slot.
        # Physical capacity and quotas remain owned by the harness/Worker.
        await p.evaluate("""() => {
          const original = refreshPublicQuoteLanes;
          window.eMarketFixture = {entered:false,released:false};
          refreshPublicQuoteLanes = function(...args) {
            const work = original.apply(this,args);
            if (location.hash !== '#/home' || eMarketFixture.entered) return work;
            eMarketFixture.entered = true;
            return Promise.all([work,new Promise(resolve=>{
              eMarketFixture.release=()=>{eMarketFixture.released=true;resolve()};
            })]);
          };
        }""")
        await p.evaluate('()=>{void DashboardShell.refresh(true)}')
        await p.wait_for_function('()=>eMarketFixture.entered')
        await p.wait_for_function('()=>{const r=DashboardTransport.readState();return r.active===0&&r.queued===0}')
        # Set the marker before navigate so a first physical read is counted even
        # if it starts before Playwright's next poll / first animation frame.
        start_index = len(h.requests)
        start = time.monotonic()
        start_ms = round((time.perf_counter()-h.start)*1000)
        await p.evaluate("()=>DashboardShell.navigate('/market')")
        await p.wait_for_function("()=>DashboardShell.getStatus().path==='/market'&&document.querySelector('#pageViewport .miv-market')")
        await p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        entry_ms = round((time.monotonic()-start)*1000, 2)
        end = time.monotonic()+8
        while time.monotonic()<end and not any(x['action']=='publicFetch' for x in h.requests[start_index:]):
            await asyncio.sleep(.02)
        physical = [x for x in h.requests[start_index:] if x['action']=='publicFetch']
        assert physical, {'failure':'new market never started a synthetic relay request before releasing the home fixture','requests':h.requests[start_index:]}
        assert not await p.evaluate('eMarketFixture.released')
        await p.evaluate('()=>eMarketFixture.release()')
        await p.wait_for_function("()=>{const r=DashboardTransport.readState();return !r.active&&!r.queued&&DashboardShell.getStatus().running===0}",timeout=40000)
        assert not h.errors, h.errors
        print(json.dumps({'entryWithTwoFramesMs':entry_ms,
                          'firstSyntheticRelayStartAfterNavigationMs':max(0,physical[0]['startMs']-start_ms),
                          'homeContinuationReleasedAfterFirstMarketRead':True,
                          'requests':h.requests[start_index:], 'actualProviderCalls':0},ensure_ascii=False,indent=2))
    finally:
        await h.close()


async def main():
    with tempfile.TemporaryDirectory() as tmp:
        artifact = Path(tmp)/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                await observe(browser,artifact,tmp)
            finally:
                await browser.close()


if __name__=='__main__':
    asyncio.run(main())

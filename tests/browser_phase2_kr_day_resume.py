"""KR day return-to-tab regressions in the real packaged app; all feeds mocked."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_phase2_kr_day import setup, source, counts, CACHE, INDUSTRY, LIST
from browser_phase2_screen_reuse import end
from browser_performance_phase1 import BASE, ENDPOINT, build

SHOW_PROBE = """window.__shows=[];
addEventListener('pageshow',e=>__shows.push({trusted:e.isTrusted,persisted:e.persisted}));"""
STAMP = "()=>Array.from(document.querySelectorAll('.stv2 p')).find(x=>x.textContent.startsWith('수신 기준:'))?.textContent"
LIFECYCLE = """function emitEvents(){
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
}"""


async def warm(browser, artifact, tmp, group):
    h = await setup(browser, artifact, tmp, group)
    await h.page.add_init_script(SHOW_PROBE)
    await h.login('sectors')
    await end(h, expect='ready')
    await h.page.wait_for_function(CACHE, arg=group)
    await h.page.clock.set_fixed_time('2026-11-17T03:00:10Z')
    await h.page.reload(wait_until='domcontentloaded')
    await end(h, expect='ready')
    await source(h, 'storage', group)
    return h


async def callbacks(browser, artifact, tmp, group, expected):
    h = await warm(browser, artifact, tmp, group)
    try:
        first = await h.page.evaluate(STAMP)
        offset = len(h.requests)
        await h.page.clock.set_fixed_time('2026-11-17T03:00:59Z')
        await h.page.evaluate(LIFECYCLE)
        await h.page.wait_for_timeout(100)
        assert counts(h, offset)['naverRelay'] == 0
        assert not await h.page.locator('.stv2-kr-day-receipt').is_visible()
        assert await h.page.evaluate(STAMP) == first
        fresh = counts(h, offset)
        await h.page.clock.set_fixed_time('2026-11-17T03:01:01Z')
        p = LIST if group == 'theme' else INDUSTRY
        h.overrides[p] = {**h.feeds[p], 'delayMs': 800}
        offset = len(h.requests)
        await h.page.evaluate("""()=>{
            Object.defineProperty(document,'hidden',{value:true,configurable:true});
            document.dispatchEvent(new Event('visibilitychange'));
        }""")
        await h.page.wait_for_timeout(100)
        assert counts(h, offset)['naverRelay'] == 0
        await h.page.evaluate("()=>{delete document.hidden;"+LIFECYCLE+";emitEvents();emitEvents()}")
        await h.page.locator('.stv2-kr-day-receipt').wait_for(state='visible')
        stale = await h.page.locator('.stv2-kr-day-receipt').inner_text()
        stale_stamp = await h.page.evaluate(STAMP)
        assert '유효시간 지남' in stale and stale_stamp == first
        await source(h, 'provider', group)
        assert await h.page.evaluate(STAMP) != first
        assert not await h.page.locator('.stv2-kr-day-receipt').is_visible()
        assert counts(h, offset)['naverRelay'] == expected
        assert counts(h, offset)['naverFixtureCalls'] == expected
        assert not h.errors
        return {'group':group,'trigger':'dispatched lifecycle callbacks; not native suspension',
                '59s':fresh,'61s':counts(h,offset),'staleLabel':stale,'originalStamp':first,
                'stampWhileRefreshing':stale_stamp,'newStamp':await h.page.evaluate(STAMP),
                'pageshow':await h.page.evaluate('__shows'),'rawRelay':h.requests}
    finally:
        await h.close()


async def history_return(browser, artifact, tmp, logout=False):
    h = await warm(browser, artifact, tmp, 'theme')
    try:
        cdp = await h.ctx.new_cdp_session(h.page)
        reasons = []
        cdp.on('Page.backForwardCacheNotUsed',lambda event: reasons.extend(
            {k: v for k, v in x.items() if k in ('type','reason')}
            for x in event.get('notRestoredExplanations', [])))
        await cdp.send('Page.enable')
        await h.page.clock.set_fixed_time('2026-11-17T03:01:01Z')
        if logout:
            await h.page.goto(BASE+'#/diagnostics', wait_until='domcontentloaded')
            await h.page.locator('#dashboardNav').wait_for(state='visible')
            await h.page.evaluate('logout()')
            await h.page.locator('#authGuard').wait_for(state='visible')
        else:
            await h.page.goto(BASE+'fixture-return.html')
        offset = len(h.requests)
        await h.page.evaluate("history.back()")
        await h.page.wait_for_function("()=>location.hash==='#/sectors'&&window.__shows?.length")
        if logout:
            await h.page.locator('#authGuard').wait_for(state='visible')
            await h.page.evaluate(LIFECYCLE)
            assert await h.page.locator('.stv2').count() == 0
            assert not await h.page.locator('#appContainer').is_visible()
            assert counts(h,offset)['naverRelay'] == 0
        else:
            await source(h,'provider','theme')
            assert counts(h,offset)['naverRelay'] == 3
        shows=await h.page.evaluate('__shows')
        return {'assertion':'back after logout stays gated' if logout else 'expired history return',
                'nativePersisted':any(e['trusted'] and e['persisted'] for e in shows),
                'pageshow':shows,'nativeNotRestoredReasons':reasons,'requestCounts':counts(h,offset),'rawRelay':h.requests}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'public';build(artifact,relay_endpoint=ENDPOINT)
        (artifact/'fixture-return.html').write_text('<!doctype html><title>Navigation fixture</title>')
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium,
                                             ignore_default_args=['--disable-back-forward-cache'])
            try:
                result={'realProviderCalls':0,'chromium':browser.version,
                        'cases':[await callbacks(browser,artifact,tmp,'theme',3),
                                 await callbacks(browser,artifact,tmp,'industry',1),
                                 await history_return(browser,artifact,tmp),
                                 await history_return(browser,artifact,tmp,True)]}
                print(json.dumps(result,ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))

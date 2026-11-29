"""Packaged dashboard, with only synthetic provider and a deterministic clock."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, ROOT, STATUS, Harness, UI_KEY, build, fixed_feeds, history_url, oracle, validate_output
from browser_phase2_screen_reuse import chart_requests, end

RETURN = """()=>{document.dispatchEvent(new Event('visibilitychange'));
 window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));}"""


async def run(browser,artifact,tmp,candidate,case):
    h=await Harness(browser,artifact,fixed_feeds(),344).start_browser(tmp)
    p=h.page
    ui=json.dumps(dict(market='US',category='theme',mode='swing',period='20d'))
    await p.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                            f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(ui)})")
    stamp,then={'cold-failed':('2026-11-17T14:34:00Z','2026-11-17T14:34:02Z'),
                'same-bucket':('2026-11-17T14:34:00Z','2026-11-17T14:34:02Z'),
                'opening':('2026-11-17T14:29:30Z','2026-11-17T14:30:30Z'),
                'clock-rollback':('2026-11-17T14:34:00Z','2026-11-17T14:33:58Z')}[case]
    await p.clock.set_fixed_time(stamp)
    try:
        benchmark=history_url('SPY')
        if case=='cold-failed':h.overrides[benchmark]={'text':'{}','delayMs':25}
        await h.login('sectors')
        first=await end(h,expect='failed' if case=='cold-failed' else 'ready')
        await p.clock.set_fixed_time(then)
        if case=='cold-failed':h.overrides[benchmark]=h.feeds[benchmark]
        before=len(h.requests)
        await p.evaluate(RETURN)
        expected=31 if candidate and case!='same-bucket' else 0
        if expected:
            await end(h,greater=first['analysisId'],expect='ready')
            target={'market':'US','scope':'theme','days':20}
            assert validate_output((await p.evaluate(STATUS,target))['observed'],oracle(h.feeds,'US','theme',20))
        else:
            # The baseline may start a new job at a boundary without actually
            # fetching its previously received input. Wait until it settles.
            await p.wait_for_timeout(500)
        calls=chart_requests(h,before)
        assert sum(calls.values())==expected,calls
        assert all(n==1 for n in calls.values()),calls
        assert not h.errors,h.errors
        return {'case':case,'chart_requests':sum(calls.values()),'status':await p.locator('.stv2').get_attribute('data-analysis-stage')}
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
                cases=('same-bucket','opening','clock-rollback','cold-failed')
                a=[await run(browser,baseline,temp,False,c) for c in cases]
                b=[await run(browser,candidate,temp,True,c) for c in cases]
                print(json.dumps(dict(baseline=a,candidate=b,real_provider_calls=0),indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chromium')
    parser.add_argument('--baseline',default='cbc73a5')
    asyncio.run(main(parser.parse_args()))

"""Synthetic Worker integration: different menu and same-account return."""
import argparse
import asyncio
from collections import Counter
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, ROOT, build, fixed_feeds

PRIVATE=('nhAccounts','externalHoldings','externalAccounts','nhExternalQuotes')


async def run(browser, artifact, tmp, optimized):
    h=await Harness(browser,artifact,fixed_feeds(),344,private_reads=True).start_browser(tmp)
    p=h.page
    def counts(start):
        seen=Counter(r['action'] for r in h.requests[start:])
        assert not any(seen[x] for x in ('order','saveExternalHoldings','restoreExternalHoldings'))
        return {x:seen[x] for x in PRIVATE}
    async def ready():
        await p.wait_for_function("()=>document.getElementById('pageStatus')?.textContent.startsWith('연결됨')")
    try:
        await p.clock.install(time='2026-11-27T03:00:00Z')
        await h.login('accounts/holdings')
        report=p.locator('.account-report')
        display=await report.inner_text()
        assert 'Synthetic domestic' in display and 'Synthetic foreign' in display
        await p.evaluate("()=>window.testRows=[...document.querySelectorAll('.account-report tr')]")
        await h.go('home')
        await p.clock.fast_forward(65000)
        index=len(h.requests)
        await p.evaluate("()=>location.hash='/accounts/holdings'")
        await ready()
        reentry=counts(index)
        assert reentry==dict(zip(PRIVATE,[0,0,0,0] if optimized else [0,1,1,0])),reentry
        assert await report.inner_text()==display
        identities=await p.evaluate("()=>[...document.querySelectorAll('.account-report tr')].every((n,i)=>n===window.testRows[i])")
        assert identities is optimized
        mark=len(h.requests)
        await p.clock.fast_forward(2000)
        await p.evaluate("()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));}")
        await p.wait_for_timeout(250)
        resume=counts(mark)
        assert all(v==0 for v in resume.values()),resume
        await h.go('home')
        await p.clock.fast_forward(301000)
        index=len(h.requests)
        await p.evaluate("()=>location.hash='/accounts/holdings'")
        await ready()
        expired=counts(index)
        assert expired==dict(zip(PRIVATE,[0,1,1,0])),expired
        mark=len(h.requests)
        await p.get_by_role('button',name='현재 페이지 갱신',exact=True).click()
        await p.wait_for_function("()=>document.getElementById('pageStatus')?.textContent.startsWith('갱신 요청 완료')")
        manual=counts(mark)
        assert manual==dict(zip(PRIVATE,[1,1,1,0])),manual
        assert not h.errors,h.errors
        return {'reentry':reentry,'resume':resume,'expired':expired,'manual':manual,'same_holdings_nodes':identities}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        candidate=Path(temp)/'candidate'
        build(candidate,relay_endpoint=ENDPOINT)
        baseline=Path(temp)/'baseline'
        shutil.copytree(candidate,baseline)
        for name in ('app-context','external_accounts','external-account-ui','page-accounts'):
            path='js/'+name+'.js'
            (baseline/path).write_bytes(subprocess.check_output(['git','show','97108c6:'+path],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                before=await run(browser,baseline,temp,False)
                after=await run(browser,candidate,temp,True)
                print(json.dumps({'synthetic':True,'liveProviderCalls':0,'baseline':before,'candidate':after},indent=2))
            finally:
                await browser.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--chromium')
    asyncio.run(main(cli.parse_args()))

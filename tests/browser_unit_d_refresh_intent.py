"""Packaged shell A/B: concurrent refresh, navigation, errors and recovery."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, ROOT, build, fixed_feeds

SETUP = """()=>{
 window.refreshFixture=[];
 DashboardShell.connect('settings',()=>({
  mount(container){container.textContent='Synthetic refresh fixture'},
  refresh(_ctx,force=false){return new Promise((resolve,reject)=>refreshFixture.push({force,resolve,reject}))},
  unmount(){},getStatus(){return {status:'ready'}}
 }));
}"""
STATUS = "()=>({text:document.querySelector('#pageStatus').textContent,error:document.querySelector('#pageStatus').classList.contains('shell-error')})"

async def run(browser, artifact, folder, candidate):
    h = await Harness(browser, artifact, fixed_feeds(), 344).start_browser(folder)
    p = h.page
    async def count(expected):
        await p.wait_for_function("(n)=>refreshFixture.length===n",arg=expected)
    async def status():
        return await p.evaluate(STATUS)
    async def finish(index, result=None):
        await p.evaluate("async([i,value])=>{refreshFixture[i].resolve(value);await new Promise(r=>requestAnimationFrame(r))}",[index,result])
    async def fail(index):
        await p.evaluate("async i=>{refreshFixture[i].reject(Error('Synthetic delayed failure'));await new Promise(r=>requestAnimationFrame(r))}",index)
    try:
        await h.login('home')
        await p.evaluate(SETUP)
        await h.go('settings')
        await count(1)
        button=p.get_by_role('button',name='현재 페이지 갱신',exact=True)
        await button.click()
        await count(2)
        await button.click()
        total = await p.evaluate("()=>refreshFixture.length")
        assert total==(2 if candidate else 3),total
        await finish(total-1)
        assert (await status())['text'].startswith('갱신 요청 완료')
        if not candidate:
            await fail(1)
            assert (await status())['error'],await status()
        await fail(0)
        after=await status()
        assert after['error'] is not candidate,after
        if candidate:
            assert after['text'].startswith('갱신 요청 완료'),after
            await button.click()
            await count(3)
            await finish(2,{'dataState':'degraded'})
            assert (await status())['text'].startswith('화면 표시됨 · 일부 최신 자료 미수신')
            assert not (await status())['error']
            await button.click()
            await count(4)
            await fail(3)
            assert (await status())['error']
            await button.click()
            await count(5)
            assert not (await status())['error']
            await finish(4)
            assert (await status())['text'].startswith('갱신 요청 완료')
            await button.click()
            await count(6)
            await h.go('home')
            await p.wait_for_function("()=>document.querySelector('#pageStatus').textContent.startsWith('연결됨')")
            await fail(5)
            assert (await status())['text'].startswith('연결됨')
            await h.go('settings')
            await count(7)
            await finish(6)
            await button.click()
            await count(8)
            await p.evaluate("()=>logout()")
            await p.wait_for_function("()=>DashboardShell.getStatus().page===null")
            before=await status()
            await fail(7)
            assert await status()==before
            adapter=await p.evaluate('''async()=>{
             const jobs=[],writes=[];
             const ctx={subscribe:()=>()=>{}};
             const page=DashboardPages.legacy({
              refresh(_ctx,_force,current){return new Promise(resolve=>jobs.push({resolve,current}))},
              update(){writes.push('updated')}
             });
             page.mount(document.createElement('div'),ctx);
             const first=page.refresh(ctx),last=page.refresh(ctx,true);
             const latestOnly=!jobs[0].current()&&jobs[1].current();
             jobs[1].resolve();await last;
             jobs[0].resolve();await first;
             return {latestOnly,updates:writes.length,status:page.getStatus().status};
            }''')
            assert adapter=={'latestOnly':True,'updates':2,'status':'ready'},adapter
        assert not h.errors,h.errors
        assert not any(r['action'] in ('nhAccounts','nhExternalQuotes','nhStockQuotes','order') for r in h.requests)
        return {'manual_runs_for_two_clicks':total-1,'old_failure_replaced_success':after['error'],
                'degraded_failure_and_recovery_verified':True if candidate else None,
                'route_and_logout_status_isolation_verified':True if candidate else None,
                'real_provider_calls':0}
    finally:
        await h.close()

async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        candidate=Path(tmp)/'candidate';build(candidate,relay_endpoint=ENDPOINT)
        if args.candidate_only:
            async with async_playwright() as pw:
                browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
                try:
                    result=await run(browser,candidate,tmp,True)
                    print(json.dumps({'mode':'candidate-only','candidate':result},ensure_ascii=False,indent=2))
                finally:await browser.close()
            return
        baseline=Path(tmp)/'baseline';shutil.copytree(candidate,baseline)
        for name in ('app-shell.js','page-adapter.js'):
            path='js/'+name
            (baseline/path).write_bytes(subprocess.check_output(['git','show','bde754f:'+path],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:print(json.dumps({'baseline':await run(browser,baseline,tmp,False),'candidate':await run(browser,candidate,tmp,True)},indent=2))
            finally:await browser.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--chromium')
    cli.add_argument('--candidate-only',action='store_true')
    asyncio.run(main(cli.parse_args()))

"""No live holdings; packaged private-read fixture and special-account labels."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, ROOT, build, fixed_feeds


async def run(browser,artifact,tmp):
    h=await Harness(browser,artifact,fixed_feeds(),344,private_reads=True).start_browser(tmp)
    try:
        await h.login('accounts/special')
        report=h.page.locator('.account-report')
        await report.get_by_role('heading',name='연금저축').wait_for()
        settled=await h.page.evaluate("""()=>{
          const root=document.querySelector('.account-report');
          const nodes=[...root.querySelectorAll('section')],textBefore=root.innerText;
          const observer=new MutationObserver(()=>{});
          observer.observe(root,{childList:true,subtree:true});
          for(let n=0;n<8;n++)renderExternalAssets();
          const changes=observer.takeRecords().length;observer.disconnect();
          return {sameNodes:nodes.every((node,i)=>node===root.querySelectorAll('section')[i]),
            changes,labels:nodes.map(n=>n.querySelector('h2').textContent),
            textUnchanged:textBefore===root.innerText,text:root.innerText};
        }""")
        assert settled['labels']==['ISA','연금저축','IRP'] and settled['textUnchanged']
        assert not h.errors,h.errors
        return settled
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        c=Path(temp)/'candidate';build(c,relay_endpoint=ENDPOINT)
        b=Path(temp)/'baseline';shutil.copytree(c,b)
        key='js/page-accounts.js'
        (b/key).write_bytes(subprocess.check_output(['git','show',f'c60b76e:{key}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                before=await run(browser,b,temp);after=await run(browser,c,temp)
                assert before.pop('text')==after.pop('text')
                assert before['changes']>0 and not before['sameNodes'],before
                assert after['changes']==0 and after['sameNodes'],after
                print(json.dumps(dict(baseline=before,candidate=after,real_account_calls=0),ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--chromium')
    asyncio.run(main(p.parse_args()))

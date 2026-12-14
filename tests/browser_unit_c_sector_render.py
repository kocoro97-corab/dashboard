"""Paired mock/browser test for unchanged Sector/Theme overview and detail."""
import argparse
import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, ROOT, STATUS, build, oracle, validate_output
from browser_phase2_screen_reuse import setup, end

PROBE="""candidate=>{
 const sector=document.querySelector('.stv2'),controls=sector.querySelector('.stv2-toolbar'),
       cards=sector.querySelector('.stv2-us-themes'),c=cards.querySelector('button');
 const text=cards.innerText;
 c.focus();
 sector.querySelector('.stv2-etfs').open=true;
 const observer=new MutationObserver(()=>{});
 observer.observe(sector,{subtree:true,childList:true,characterData:true,attributes:true});
 for(let i=0;i<8;i++)renderCards();
 const mutations=observer.takeRecords().length;
 observer.disconnect();
 const after=sector.querySelector('.stv2-us-themes');
 if(after.innerText!==text)throw Error('changed unchanged values');
 const result={mutations,cardPreserved:after.querySelector('button')===c,
  toolbarPreserved:sector.querySelector('.stv2-toolbar')===controls,
  focusPreserved:document.activeElement===c,disclosurePreserved:sector.querySelector('.stv2-etfs').open};
 if(Object.values(result).slice(1).some(x=>x!==candidate)||(!mutations)!==candidate)throw Error(JSON.stringify(result));
 return result;
}"""

async def run(browser, artifact, tmp, candidate):
    h=await setup(browser,artifact,tmp,'theme')
    p=h.page
    try:
        await h.login('sectors')
        first=await end(h,expect='ready')
        await p.evaluate("()=>{window.testReleaseForeground=MYInvestForegroundRead()}")
        await p.wait_for_function("()=>DashboardTransport.readState().active===0&&DashboardTransport.readState().queued===0")
        current=await p.evaluate(STATUS,{'market':'US','scope':'theme','days':20})
        assert validate_output(current['observed'],oracle(h.feeds,'US','theme',20)),current
        mark=len(h.requests)
        out=await p.evaluate(PROBE,candidate)
        assert h.requests[mark:]==[],h.requests[mark:]
        await p.get_by_role('group',name='지도 보기').get_by_role('button',name='순위 목록',exact=True).click();await p.locator('.stv2-us-themes button').first.click()
        detail=p.locator('.stv2-us-members')
        await detail.wait_for()
        await p.evaluate('()=>renderCards()')
        assert (await detail.count()==1)==candidate
        if candidate:
            await p.get_by_role('button',name='← 테마 순위로',exact=True).click()
            await p.locator('.stv2-us-themes button').first.wait_for()
            await p.locator('.stv2-us-themes button').first.click()
            await detail.wait_for()
            await p.get_by_role('button',name='5일',exact=True).click()
            assert await detail.count()==0
            await end(h,greater=first['analysisId'],expect='ready')
            updated=await p.evaluate(STATUS,{'market':'US','scope':'theme','days':5})
            assert validate_output(updated['observed'],oracle(h.feeds,'US','theme',5)),updated
        else:
            assert h.requests[mark:]==[],h.requests[mark:]
        assert not h.errors,h.errors
        out['detailSurvivesUnrelatedRender']=candidate
        return out
    finally:
        await h.close()

async def domestic_detail(browser,artifact,tmp):
    h=await setup(browser,artifact,tmp,'industry','KR')
    p=h.page
    try:
        await h.login('sectors')
        await end(h,expect='ready')
        await p.get_by_role('button',name='단타',exact=True).click()
        menu=p.locator('.stv2-industries').get_by_role('button',name='합성 산업',exact=True)
        await menu.click()
        members=p.locator('.stv2-kr-members')
        await members.wait_for()
        await p.evaluate('()=>renderCards()')
        assert await members.count()==1
        await p.get_by_role('button',name='← 테마 순위로',exact=True).click()
        await menu.wait_for()
        assert await members.count()==0
        assert not h.errors,h.errors
        return {'memberTableSurvivesUnrelatedRender':True,'backRestoresIndustryRanks':True}
    finally:
        await h.close()

async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        candidate=Path(tmp)/'candidate';build(candidate,relay_endpoint=ENDPOINT)
        baseline=Path(tmp)/'baseline';shutil.copytree(candidate,baseline)
        rel='js/page-sectors.js'
        (baseline/rel).write_bytes(subprocess.check_output(['git','show','b377aab:'+rel],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                before=await run(browser,baseline,tmp,False)
                after=await run(browser,candidate,tmp,True)
                print(json.dumps({'synthetic':True,'realProviderCalls':0,'baseline':before,'candidate':after,'domesticIndustry':await domestic_detail(browser,candidate,tmp)},indent=2))
            finally:
                await browser.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--chromium')
    asyncio.run(main(cli.parse_args()))

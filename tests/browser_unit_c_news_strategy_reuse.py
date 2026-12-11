"""Packaged paired renderer and modal lifecycle tests using only synthetic services."""
import argparse
import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import quote
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, ROOT, build, fixed_feeds
from browser_phase2_resume_routes import make


async def strategy(browser,artifact,tmp,candidate):
    h=await make(browser,artifact,tmp,'strategy')
    p=h.page
    try:
        await p.locator('.workflow-conditional').get_by_text('현재 판단:',exact=False).wait_for()
        await p.evaluate("async()=>{await InstrumentNames.load();renderCards()}")
        probe="""expected=>{
         const panel=document.querySelector('.workflow-conditional'),last=panel.lastElementChild;
         const rendered=panel.innerText,observer=new MutationObserver(()=>{});
         observer.observe(panel,{subtree:true,childList:true,attributes:true});
         for(let i=0;i<8;i++)renderCards();
         const mutations=observer.takeRecords().length;observer.disconnect();
         if((last===panel.lastElementChild)!==expected||panel.innerText!==rendered)throw Error(JSON.stringify({before:rendered,after:panel.innerText,identity:last===panel.lastElementChild,expected,mutations}));
         return {mutations,rendered};
        }"""
        result=await p.evaluate(probe,candidate)
        assert (result['mutations']==0)==candidate
        assert not h.errors,h.errors
        return result
    finally:
        await h.close()


async def news(browser,artifact,tmp,candidate):
    feeds=fixed_feeds();source_urls=[]
    for q in ['코스피 OR 증시 OR 나스닥 when:2d','(삼성전자 OR SK하이닉스 OR 한미반도체 OR 알테오젠) when:2d']:
        url='https://news.google.com/rss/search?q='+quote(q,safe="~()*!.'")+'&hl=ko&gl=KR&ceid=KR:ko'
        source_urls.append(url)
        feeds[url]={'text':'<rss><channel><item><title>삼성전자 synthetic news</title><link>https://example.com/fixture</link><source>Fixture publisher</source><pubDate>Tue, 17 Nov 2026 01:00:00 GMT</pubDate></item></channel></rss>','delayMs':25}
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    p=h.page
    try:
        await p.clock.set_fixed_time(FIXED_TIME)
        await h.login('news')
        links=p.locator('#nl_mk .nev5-news-links')
        await links.wait_for()
        if candidate:
            # Wrap, rather than mutate, the frozen directory interface.
            # Load both real fixture directories before measuring reuse.
            await p.evaluate("""async()=>{
              const svc=InstrumentNames;await svc.load();await loadExternalMaster();
              if(!EXT_MASTER.byCode.size)throw Error('fixture KR directory unavailable');
              window.fixtureTitleSearches=0;
              window.InstrumentNames={...svc,search:(...args)=>{window.fixtureTitleSearches++;return svc.search(...args)}};
            }""")
        await p.evaluate("""()=>{
          window.fixtureNodes=[document.querySelector('#nl_mk .news'),document.querySelector('#nl_mk .nev5-news-links'),document.querySelector('[data-news-block="symbols"] h3')];
        }""")
        await p.get_by_role('button',name='현재 페이지 갱신',exact=True).click()
        await p.wait_for_function("()=>document.getElementById('pageStatus')?.textContent.startsWith('갱신 요청 완료')")
        node_results=await p.evaluate("""()=>[
          document.querySelector('#nl_mk .news'),document.querySelector('#nl_mk .nev5-news-links'),document.querySelector('[data-news-block="symbols"] h3')
        ].map((n,i)=>n===window.fixtureNodes[i])""")
        assert node_results==[candidate]*3,node_results
        if candidate:
            assert await p.evaluate('fixtureTitleSearches')==0,'unchanged titles must reuse matches'
            await p.evaluate("()=>window.dispatchEvent(new Event('myinvest:instrument-names'))")
            await p.get_by_role('button',name='현재 페이지 갱신',exact=True).click()
            await p.wait_for_function("()=>document.getElementById('pageStatus')?.textContent.startsWith('갱신 요청 완료')")
            assert await p.evaluate('fixtureTitleSearches')>0,'directory changes must invalidate title cache'
            await p.evaluate('window.fixtureTitleSearches=0')
            for url in source_urls:
                h.overrides[url]={**feeds[url],'text':feeds[url]['text'].replace('synthetic news','new fixture update')}
            await p.get_by_role('button',name='현재 페이지 갱신',exact=True).click()
            await p.locator('#nl_mk .news').get_by_text('삼성전자 new fixture update',exact=True).wait_for()
            await p.wait_for_function("()=>document.getElementById('pageStatus')?.textContent.startsWith('갱신 요청 완료')")
            assert await p.evaluate('fixtureTitleSearches')>0,'new title must be analyzed'
        await p.evaluate("""()=>{const svc=MYInvestEventContext;window.fixtureEvents=[];
          window.MYInvestEventContext={...svc,refreshAll:()=>new Promise(resolve=>window.fixtureEvents.push(resolve))};
          MYInvestCalendar.open();
        }""")
        picker=p.get_by_role('dialog',name='투자 일정 캘린더')
        await picker.wait_for()
        await p.evaluate("()=>{window.fixtureCalendar=document.querySelector('.nev5-calendar');window.fixtureEvents.shift()()}")
        assert await p.evaluate("()=>window.fixtureCalendar===document.querySelector('.nev5-calendar')")==candidate
        await picker.get_by_role('button',name='다음 달 ▶').click()
        assert not await p.evaluate("()=>window.fixtureCalendar===document.querySelector('.nev5-calendar')")
        await p.evaluate("()=>location.hash='#/home'")
        await p.wait_for_function("()=>DashboardShell.getStatus().page==='home'")
        assert (await picker.count()==0)==candidate
        if candidate:
            await h.go('news')
            await p.evaluate("()=>MYInvestCalendar.open()")
            await picker.wait_for()
            await p.evaluate("()=>location.hash='#/home'")
            await p.wait_for_function("()=>DashboardShell.getStatus().page==='home'")
            await p.evaluate("()=>window.fixtureEvents.shift()()")
            assert await picker.count()==0
        assert not h.errors,h.errors
        return {'articleAndLabelsAndSymbolsNodesRetained':node_results,
                'unchangedCalendarGridRetained':candidate,'calendarClosedOnLeavingNews':candidate}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        c=Path(tmp)/'candidate';build(c,relay_endpoint=ENDPOINT)
        if args.candidate_only:
            async with async_playwright() as pw:
                browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
                try:
                    result={'strategy':await strategy(browser,c,tmp,True),'newsAndCalendar':await news(browser,c,tmp,True)}
                    print(json.dumps({'mode':'candidate-only','candidate':result},ensure_ascii=False,indent=2))
                finally:await browser.close()
            return
        b=Path(tmp)/'baseline';shutil.copytree(c,b)
        for name in ['page-strategy','page-news','market']:
            path='js/'+name+'.js'
            (b/path).write_bytes(subprocess.check_output(['git','show','58cd277:'+path],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await strategy(browser,b,tmp,False);z=await strategy(browser,c,tmp,True)
                assert a.pop('rendered')==z.pop('rendered')
                print(json.dumps({'synthetic':True,'liveProviderCalls':0,'strategy':{'baseline':a,'candidate':z},
                  'newsAndCalendar':{'baseline':await news(browser,b,tmp,False),'candidate':await news(browser,c,tmp,True)}},ensure_ascii=False,indent=2))
            finally:
                await browser.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--chromium')
    cli.add_argument('--candidate-only',action='store_true')
    asyncio.run(main(cli.parse_args()))

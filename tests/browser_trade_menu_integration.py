"""Integrated approved menus with synthetic providers; never a live-account test."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, build, fixed_feeds

async def main(executable):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'artifact';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=executable)
            try:
                for width in [1440,690,344]:
                    h=await Harness(browser,artifact,fixed_feeds(),width).start_browser(tmp)
                    try:
                        page=h.page;await page.clock.set_fixed_time('2026-11-27T03:00:00Z');await h.login('market',allow_partial_market=True)
                        # 매매내역 메뉴는 저장 원장(최근 5,000건)을 한 번 받아 브라우저에서 거른다. 합성 원장으로 바꿔 끼운다.
                        await page.evaluate('''()=>{
                          window.tradeReads=0;window.tradeListeners=[];window.tradeGeneration='A';window.tradeDeferred=false;window.tradeCache=null;
                          const rows=()=>{const n=Date.now();return [{id:'xm:synthetic:'+tradeGeneration,listingId:'KR:'+(tradeGeneration==='A'?'SYNTHA1':'SYNTHB2'),currency:'KRW',side:'BUY',at:n-1000,quantity:1,grossMinor:'100',feeMinor:null,taxMinor:null}]};
                          window.MYInvestTradeLedgerV1={source:{subscribe:fn=>{tradeListeners.push(fn);return()=>tradeListeners.splice(tradeListeners.indexOf(fn),1)}},
                            trades:async({force=false}={})=>{
                              if(!force&&tradeCache)return tradeCache;
                              tradeReads++;const value={trades:rows(),truncated:false};
                              if(tradeDeferred)return new Promise(resolve=>window.finishTrade=()=>{tradeCache=value;resolve(value)});
                              tradeCache=value;return value;
                            }};
                        }''')
                        async def go(route):
                            await page.evaluate('(route)=>{location.hash="#/"+route}',route)
                            await page.wait_for_function('(name)=>DashboardShell.getStatus().page===name',arg=route.split('/')[0])
                        await go('accounts/trades');await page.get_by_role('heading',name='매매내역',exact=True).wait_for()
                        await page.get_by_text('SYNTHA1').wait_for()
                        assert await page.evaluate('tradeReads')==1
                        # 필터는 다시 조회하지 않는다.
                        await page.get_by_role('button',name='매도',exact=True).click();assert await page.get_by_text('SYNTHA1').count()==0
                        await page.get_by_role('button',name='매수·매도',exact=True).click();await page.get_by_text('SYNTHA1').wait_for()
                        await page.get_by_label('종목 이름 검색').fill('없는종목');await page.wait_for_function("()=>!document.getElementById('pageViewport').innerText.includes('SYNTHA1')")
                        await page.get_by_label('종목 이름 검색').fill('SYNTHA');await page.get_by_text('SYNTHA1').wait_for()
                        assert await page.evaluate('tradeReads')==1
                        for route in ['home','market','sectors','stocks','strategy','news','coach/overview','coach/holding','coach/performance','coach/habits','coach/risk','coach/new']:
                            await go(route)
                            assert await page.get_by_text('SYNTHA1').count()==0
                        # 다시 들어오면 잠깐 보관한 원장을 다시 쓰고, 새로고침만 새로 조회한다.
                        await go('accounts/trades');await page.get_by_text('SYNTHA1').wait_for()
                        assert await page.evaluate('tradeReads')==1
                        await page.evaluate('tradeDeferred=true');await page.get_by_role('button',name='새로고침',exact=True).click();await page.wait_for_function('()=>typeof finishTrade==="function"')
                        assert await page.evaluate('tradeReads')==2
                        # 늦게 온 응답은 떠난 화면에 그리지 않는다.
                        await go('coach/performance');await page.evaluate('finishTrade()');await page.wait_for_timeout(50)
                        assert await page.get_by_text('SYNTHA1').count()==0
                        await page.evaluate('tradeDeferred=false');await go('accounts/trades');await page.get_by_text('SYNTHA1').wait_for()
                        # 원장이 바뀌었다고 알리면 다시 읽어 새 내용으로 바꾼다.
                        await page.evaluate('tradeGeneration="B";tradeListeners.forEach(fn=>fn())');await page.get_by_text('SYNTHB2').wait_for()
                        assert await page.get_by_text('SYNTHA1').count()==0
                        await page.evaluate('logout()');await page.wait_for_function('DashboardShell.getStatus().page===null')
                        assert await page.get_by_text('SYNTHB2').count()==0 and await page.evaluate('tradeListeners.length')==0
                        assert not h.errors,h.errors
                        print(json.dumps({'width':width,'menu_navigation':'PASS','coach_subroutes':'PASS','manual_refresh_and_reentry':'PASS','late_reply_account_logout_cleanup':'PASS','tradeReads':await page.evaluate('tradeReads'),'liveBrokerCalls':0,'realPersistence':0}))
                    finally:await h.close()
            finally:await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium');asyncio.run(main(parser.parse_args().chromium))

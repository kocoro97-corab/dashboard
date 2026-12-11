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
                        await page.evaluate('''()=>{
                          window.tradeReads=0;window.tradeListeners=[];window.tradeGeneration='A';window.tradeDeferred=false;
                          window.MYInvestTradeHistorySourceV1={currentKey:()=>LS('invest_session_token')?tradeGeneration:null,subscribe:fn=>{tradeListeners.push(fn);return()=>tradeListeners.splice(tradeListeners.indexOf(fn),1)},read:async query=>{
                            tradeReads++;window.lastTradeQuery=query;const n=Date.now();const r={schemaVersion:1,status:'ready',revision:'a'.repeat(64),asOf:n,expiresAt:n+30000,total:1,rows:[{id:'SYNTHETIC-PRIVATE-TRADE',listingId:'KR:KRX:123456',currency:'KRW',side:'BUY',at:n-1000,quantity:1,grossMinor:'100',feeMinor:null,taxMinor:null,priceMinor:null}],nextOffset:null};
                            if(tradeDeferred)return new Promise(resolve=>window.finishTrade=()=>resolve(r));return r;
                          }};
                        }''')
                        async def go(route):
                            await page.evaluate('(route)=>{location.hash="#/"+route}',route)
                            await page.wait_for_function('(name)=>DashboardShell.getStatus().page===name',arg=route.split('/')[0])
                        await go('accounts/trades');await page.get_by_role('heading',name='거래내역',exact=True).wait_for()
                        await page.get_by_role('button',name='저장 거래내역 조회',exact=True).click();await page.get_by_text('SYNTHETIC-PRIVATE-TRADE',exact=True).wait_for()
                        assert await page.evaluate('tradeReads')==1
                        await page.get_by_label('조회 시작일').fill('2026-01-01')
                        await page.get_by_label('조회 종료일').fill('2026-12-31');await page.get_by_label('정확한 종목 식별자').fill('KR:KRX:123456')
                        await page.get_by_role('button',name='저장 거래내역 조회',exact=True).click();await page.get_by_text('SYNTHETIC-PRIVATE-TRADE',exact=True).wait_for()
                        assert await page.evaluate('lastTradeQuery.filters.listingId')=='KR:KRX:123456'
                        for route in ['home','market','sectors','stocks','strategy','news','coach/overview','coach/holding','coach/performance','coach/habits','coach/risk','coach/new']:
                            await go(route)
                            assert await page.get_by_text('SYNTHETIC-PRIVATE-TRADE',exact=True).count()==0
                        assert await page.evaluate('tradeReads')==2
                        await go('accounts/trades');await page.get_by_role('button',name='저장 거래내역 조회',exact=True).wait_for()
                        assert await page.evaluate('tradeReads')==2
                        await page.evaluate('tradeDeferred=true');await page.get_by_role('button',name='저장 거래내역 조회',exact=True).click();await page.wait_for_function('typeof finishTrade==="function"')
                        await go('coach/performance');await page.evaluate('finishTrade()');await page.wait_for_timeout(50)
                        assert await page.get_by_text('SYNTHETIC-PRIVATE-TRADE',exact=True).count()==0
                        await go('accounts/trades');await page.evaluate('tradeDeferred=false');await page.get_by_role('button',name='저장 거래내역 조회',exact=True).click();await page.get_by_text('SYNTHETIC-PRIVATE-TRADE',exact=True).wait_for()
                        await page.evaluate('tradeGeneration="B";tradeListeners.forEach(fn=>fn())');assert await page.get_by_text('SYNTHETIC-PRIVATE-TRADE',exact=True).count()==0
                        await page.evaluate('logout()');await page.wait_for_function('DashboardShell.getStatus().page===null')
                        assert await page.get_by_text('SYNTHETIC-PRIVATE-TRADE',exact=True).count()==0 and await page.evaluate('tradeListeners.length')==0
                        assert not h.errors,h.errors
                        print(json.dumps({'width':width,'menu_navigation':'PASS','coach_subroutes':'PASS','manual_refresh_and_reentry':'PASS','late_reply_account_logout_cleanup':'PASS','tradeReads':await page.evaluate('tradeReads'),'liveBrokerCalls':0,'realPersistence':0}))
                    finally:await h.close()
            finally:await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium');asyncio.run(main(parser.parse_args().chromium))

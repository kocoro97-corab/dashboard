"""Synthetic host + real Chromium. No NH/Google calls or owner credentials."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), headless=True, args=['--no-sandbox'])
        for width in [344, 690, 1440]:
            page = browser.new_page(viewport={'width': width, 'height': 900})
            page.route('**/*', lambda route: route.abort())
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_content('<html><body><main id="host" style="min-width:0;max-width:100%"></main></body></html>')
            page.add_script_tag(path=str(ROOT/'js/account-trade-history-v1.js'))
            page.evaluate('''()=>{
              window.key='synthetic-scope-a';window.listeners=[];window.mode='ready';window.requests=[];
              const row={id:'synthetic-fill',listingId:'KR:KRX:123456',currency:'KRW',side:'BUY',at:Date.now()-1000,quantity:2,grossMinor:'200',feeMinor:null,taxMinor:'0',priceMinor:null};
              const result=req=>({schemaVersion:1,status:'ready',revision:'a'.repeat(64),asOf:window.clock??Date.now(),expiresAt:(window.clock??Date.now())+10000,total:26,rows:req.offset?[{...row,id:'synthetic-next'}]:Array.from({length:25},(_,i)=>({...row,id:'synthetic-'+i})),nextOffset:req.offset?null:25});
              window.source={currentKey:()=>key,subscribe:f=>{listeners.push(f);return ()=>listeners.splice(listeners.indexOf(f),1)},read:async req=>{requests.push(req);if(mode==='late')return new Promise(resolve=>window.finish=()=>resolve(result(req)));if(mode==='changed')return {status:'unavailable',reason:'REVISION_CHANGED'};return result(req)}};
              window.view=MYInvestAccountTradeHistoryV1.create({host:document.querySelector('#host'),context:{authenticated:()=>!!key},source});
            }''')
            page.get_by_role('button', name='저장 거래내역 조회').click()
            page.wait_for_function('document.querySelectorAll("td").length===250')
            assert page.get_by_text('미확인', exact=True).count() == 50
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.get_by_role('button', name='다음 페이지').click()
            page.wait_for_function('document.body.textContent.includes("synthetic-next")')
            assert page.evaluate('requests[1].revision === "a".repeat(64) && requests[1].offset===25')
            page.evaluate('key="synthetic-scope-b";listeners.forEach(f=>f())')
            assert page.locator('td').count() == 0
            page.evaluate('mode="late"')
            page.get_by_role('button', name='저장 거래내역 조회').click()
            page.wait_for_function('typeof finish === "function"')
            page.evaluate('key="synthetic-scope-c";listeners.forEach(f=>f());finish()')
            page.wait_for_timeout(50)
            assert page.locator('td').count() == 0
            page.evaluate('mode="changed"')
            page.get_by_role('button', name='저장 거래내역 조회').click()
            page.wait_for_function('document.body.textContent.includes("첫 페이지부터")')
            page.evaluate('key=null;listeners.forEach(f=>f())')
            assert page.get_by_role('button', name='저장 거래내역 조회').is_disabled()
            page.evaluate('view.destroy()')
            page.evaluate('view=MYInvestAccountTradeHistoryV1.create({host:document.querySelector("#host"),context:{authenticated:()=>true},source:{read:async()=>({}),currentKey:()=>"missing-invalidation"}})')
            assert page.get_by_role('button', name='저장 거래내역 조회').is_disabled()
            page.evaluate('view.destroy()')
            assert page.evaluate('listeners.length') == 0
            page.evaluate('''()=>{key='synthetic-scope-d';mode='ready';window.clock=Date.now();view=MYInvestAccountTradeHistoryV1.create({host:document.querySelector('#host'),context:{authenticated:()=>true},source,now:()=>clock});}''')
            page.get_by_role('button', name='저장 거래내역 조회').click()
            page.wait_for_function('document.querySelectorAll("td").length===250')
            page.evaluate('clock+=30001;view.check()')
            assert page.locator('td').count() == 0
            page.evaluate('view.destroy();view=MYInvestAccountTradeHistoryV1.create({host:document.querySelector("#host"),context:{authenticated:()=>true}})')
            assert page.get_by_role('button', name='저장 거래내역 조회').is_disabled()
            page.evaluate('view.destroy()')
            assert not errors, errors
            print(json.dumps({'viewport':width,'synthetic_render':'PASS','revision_page':'PASS','account_switch_and_late_reply':'PASS','logout_and_cleanup':'PASS','expiry_and_unconnected':'PASS','overflow':False}))
            page.close()
        browser.close()

if __name__ == '__main__':
    main()

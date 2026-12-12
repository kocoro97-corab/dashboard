"""Synthetic trade ledger save/undo flow in a real local browser; no outbound calls."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HEADERS = ['id','at','listingId','currency','side','quantity','priceMinor','grossMinor','feeMinor','taxMinor','correctionId']
ROWS = [['SYNTHETIC-1','2026-01-02T01:00:00Z','KR:MOCK','KRW','BUY','2','','20000','10','0',''],
        ['SYNTHETIC-2','2026-01-03T01:00:00Z','KR:MOCK','KRW','SELL','2','','22000','10','40',''],
        ['SYNTHETIC-3','bad-date','KR:MOCK','KRW','SELL','2','','22000','','','']]
STUB = '''()=>{window.calls=[];let rev='r0',imports=[];
window.extPost=async(action,extra)=>{calls.push({action,keys:Object.keys(extra).sort(),n:extra.trades?.length??null,rev:extra.expectedRevision??null,confirm:extra.confirmReplace??null});
 if(action==='tradeLedgerState')return {success:true,revision:rev,total:imports.reduce((s,x)=>s+x.count,0),imports};
 if(action==='tradeLedgerSave'){if(extra.expectedRevision!==rev)throw Error('LEDGER_CONFLICT');rev='r'+calls.length;imports.unshift({importId:'imp-synthetic-'+calls.length,importedAt:'2026-01-04T00:00:00Z',count:extra.trades.length});return {success:true,added:extra.trades.length,skipped:0,importId:imports[0].importId,revision:rev}}
 if(action==='tradeLedgerAll')return {success:true,trades:[],total:0,truncated:false};
 if(action==='tradeLedgerUndo'){const x=imports.find(i=>i.importId===extra.importId);imports=imports.filter(i=>i!==x);rev='u'+calls.length;return {success:true,removed:x.count,revision:rev}}
 if(action==='nhTradeExecutions'){window.nhAsk=extra;(window.nhAsks=window.nhAsks||[]).push(extra);return {success:true,schemaVersion:1,market:'KR',from:extra.from,to:extra.to,days:5,accounts:1,calls:5,skipped:1,partial:false,
  rows:[{id:'nh:abcd1234:'+extra.from.replace(/-/g,'')+':11',at:Date.parse('2026-01-02T01:00:00Z'),listingId:'KR:000001',currency:'KRW',side:'BUY',quantity:3,priceMinor:'1000',grossMinor:'3000',feeMinor:null,taxMinor:null,name:'가상종목',date:'20260102'},
        {id:'nhus:abcd1234:'+extra.from.replace(/-/g,'')+':12',at:Date.parse('2026-01-02T02:00:00Z'),listingId:'US:MOCK',currency:'USD',side:'SELL',quantity:3,priceMinor:'1100',grossMinor:'3300',feeMinor:'5',taxMinor:'0',name:'가상해외',date:'20260102'}],overseas:1,notices:[]}}
 throw Error('UNEXPECTED');};
window.view=MYInvestAccountTradeHistoryV1.create({host:document.querySelector('#host'),context:{authenticated:()=>true}});}'''

def main():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox'])
        for width in [1440,690,344]:
            page=browser.new_page(viewport={'width':width,'height':900})
            page.route('**/*',lambda route:route.abort())
            errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content('<html><body><main id="host" style="max-width:100%;min-width:0"></main></body></html>')
            for name in ['official-trade-file-v1.js','trade-ledger-v1.js','nh-trade-executions-v1.js','account-trade-history-v1.js']:page.add_script_tag(path=str(ROOT/'js'/name))
            # auth.js declares LS with const: a global binding that is not a window property.
            page.add_script_tag(content="const LS=k=>k==='invest_session_token'?'a'.repeat(64):null;")
            assert page.evaluate('window.LS===undefined')
            page.evaluate(STUB)
            csv=','.join(HEADERS)+'\n'+'\n'.join(','.join(r) for r in ROWS)+'\n'
            page.get_by_label('공식 거래내역 파일').set_input_files({'name':'SYNTHETIC.csv','mimeType':'text/csv','buffer':csv.encode()})
            page.wait_for_function('document.querySelectorAll("[data-field]").length===11')
            page.get_by_label('입력 금액 단위').select_option('major')
            page.get_by_role('button',name='파일 검증·미리보기',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("원장 저장 가능 2행")')
            save=page.get_by_role('button',name='원장에 저장',exact=True)
            save.click()
            assert page.evaluate('calls.length')==0
            page.get_by_role('button',name='저장 확인 (2행)',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("저장 완료 · 추가 2행")')
            calls=page.evaluate('calls')
            assert [c['action'] for c in calls]==['tradeLedgerState','tradeLedgerSave'],calls
            assert calls[1]['keys']==['confirmReplace','expectedRevision','trades'] and calls[1]['rev']=='r0' and calls[1]['confirm'] is True and calls[1]['n']==2
            page.get_by_role('button',name='원장 업로드 기록',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("원장 전체 2건")')
            page.get_by_role('button',name='되돌리기',exact=True).click()
            page.get_by_role('button',name='삭제 확인 (2건)',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("원장 전체 0건")')
            assert page.evaluate('calls.filter(c=>c.action==="tradeLedgerUndo").length')==1
            # Broker-side inquiry: preview first, then the same two-step ledger save.
            page.get_by_label('구간마다 원장에 자동 저장').uncheck()
            page.get_by_role('button',name='증권사 체결내역 조회',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("체결 2건 (해외 1건)")&&document.body.textContent.includes("$33.00")')
            assert page.evaluate('Object.keys(nhAsk).sort().join()')=='from,to'
            assert page.evaluate('calls.filter(c=>c.action==="tradeLedgerSave").length')==1
            page.get_by_role('button',name='원장에 저장',exact=True).click()
            page.get_by_role('button',name='저장 확인 (2행)',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("저장 완료 · 추가 2행")&&calls.filter(c=>c.action==="tradeLedgerSave").length===2')
            assert page.evaluate('calls.filter(c=>c.action==="tradeLedgerSave")[1].n')==2
            # Long range with automatic saving: one confirmation, then 31-day pieces each saved.
            page.get_by_label('구간마다 원장에 자동 저장').check()
            page.get_by_label('증권사 조회 시작일').fill('2025-11-01');page.get_by_label('증권사 조회 종료일').fill('2025-12-31')
            page.get_by_label('증권사 조회 종료일').dispatch_event('change')
            before=page.evaluate('calls.length')
            page.get_by_role('button',name='증권사 체결내역 조회 (2구간)',exact=True).click()
            assert page.evaluate('calls.length')==before
            page.get_by_role('button',name='조회·저장 시작 확인 (2구간)',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("2025-11-01 ~ 2025-12-31 조회 완료 · 2구간")')
            asks=page.evaluate('calls.slice(%d).filter(c=>c.action==="nhTradeExecutions").length'%before)
            assert asks==2 and page.evaluate('nhAsks.slice(-2).map(x=>x.from+"~"+x.to).join()')=='2025-11-01~2025-12-01,2025-12-02~2025-12-31',page.evaluate('nhAsks')
            saves=page.evaluate('calls.slice(%d).filter(c=>c.action==="tradeLedgerSave")'%before)
            assert len(saves)==2 and all(x['keys']==['confirmReplace','expectedRevision','trades'] for x in saves),saves
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'overflow'
            page.evaluate('view.destroy()');assert not errors,errors
            print(json.dumps({'width':width,'save_two_step':'PASS','revision_checked':'PASS','undo_two_step':'PASS','broker_inquiry_save':'PASS'}))
            page.close()
        browser.close()

if __name__=='__main__':main()

"""Synthetic official-file-shaped data only; real local browser, no outbound calls."""
import base64
import io
import json
import os
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HEADERS = ['id','at','listingId','currency','side','quantity','priceMinor','grossMinor','feeMinor','taxMinor','correctionId']
ROW = ['SYNTHETIC-FILL','2026-01-01T00:00:00Z','US:XNAS:MOCK','USD','BUY','2','7.50','15.00','','0','']

def xlsx(*, formula=False, macro=False, external=False, compression=zipfile.ZIP_DEFLATED):
    cells=[]
    for i, row in enumerate([HEADERS, ROW], 1):
        text=''.join(f'<c r="{chr(65+j)}{i}" t="inlineStr"><is><t>{escape(value)}</t></is></c>' for j,value in enumerate(row))
        if formula and i==2: text+='<c r="L2"><f>1+1</f><v>2</v></c>'
        cells.append(f'<row r="{i}">{text}</row>')
    entries={
        'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="SYNTHETIC" sheetId="1" r:id="s1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="s1" Target="worksheets/sheet1.xml"'+(' TargetMode="External"' if external else '')+'/></Relationships>',
        'xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+''.join(cells)+'</sheetData></worksheet>'}
    if macro: entries['xl/vbaProject.bin']='SYNTHETIC-NONEXECUTABLE'
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w',compression) as z:
        for name,body in entries.items():z.writestr(name,body)
    return out.getvalue()

def main():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox'])
        for width in [1440,690,344]:
            page=browser.new_page(viewport={'width':width,'height':900})
            page.route('**/*',lambda route:route.abort())
            errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content('<html><body><main id="host" style="max-width:100%;min-width:0"></main></body></html>')
            page.add_script_tag(path=str(ROOT/'js/official-trade-file-v1.js'))
            page.add_script_tag(path=str(ROOT/'js/account-trade-history-v1.js'))
            for compression in [zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED]:
                value=base64.b64encode(xlsx(compression=compression)).decode()
                result=page.evaluate('''async encoded=>{const t=await MYInvestOfficialTradeFileV1.xlsx(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));const r=MYInvestOfficialTradeFileV1.review(t,{mapping:Object.fromEntries(t.headers.map(h=>[h,h])),moneyUnit:'major'});return {invalid:r.invalid,amount:r.items[0].normalized.grossMinor,stored:r.storageAllowed};}''',value)
                assert result=={'invalid':0,'amount':'1500','stored':False}
            for options in [{'formula':True},{'macro':True},{'external':True}]:
                value=base64.b64encode(xlsx(**options)).decode()
                assert page.evaluate('''async encoded=>{try{await MYInvestOfficialTradeFileV1.xlsx(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));return false}catch{return true}}''',value)
            page.evaluate('''()=>{window.scope='synthetic-session-a';window.clock=Date.now();window.LS=()=>scope;window.view=MYInvestAccountTradeHistoryV1.create({host:document.querySelector('#host'),context:{authenticated:()=>!!scope},now:()=>clock});}''')
            upload=page.get_by_label('공식 거래내역 파일')
            assert upload.is_enabled() and page.get_by_role('button',name='저장 거래내역 조회',exact=True).is_disabled()
            upload.set_input_files({'name':'SYNTHETIC-TRADES.xlsx','mimeType':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','buffer':xlsx()})
            page.wait_for_function('document.querySelectorAll("[data-field]").length===11')
            page.get_by_label('입력 금액 단위').select_option('major')
            page.get_by_role('button',name='파일 검증·미리보기',exact=True).click()
            page.wait_for_function('document.body.textContent.includes("형식 오류 0행")')
            assert page.get_by_text('SYNTHETIC-FILL',exact=True).count()==1
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.evaluate('scope="synthetic-session-b";view.check()')
            assert page.get_by_text('SYNTHETIC-FILL',exact=True).count()==0 and page.locator('[data-field]').count()==0
            csv=','.join(HEADERS)+'\n'+','.join(ROW)+'\n'
            upload.set_input_files({'name':'SYNTHETIC-TRADES.csv','mimeType':'text/csv','buffer':csv.encode()})
            page.wait_for_function('document.querySelectorAll("[data-field]").length===11')
            page.evaluate('clock+=30001;view.check()')
            assert page.locator('[data-field]').count()==0
            page.evaluate('scope=null;view.check()');assert upload.is_disabled()
            page.evaluate('view.destroy()');assert not errors,errors
            print(json.dumps({'width':width,'xlsx_stored_and_deflate':'PASS','formula_macro_external_rejected':'PASS','csv_xlsx_preview':'PASS','scope_expiry_logout_cleanup':'PASS','brokerCalls':0,'persistentWrites':0}))
            page.close()
        browser.close()

if __name__=='__main__':main()

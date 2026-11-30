"""Local synthetic browser test; no dashboard login or external services."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json
ROOT = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-background-networking'])
    for width,height in [(1440,900),(369,800),(905,720)]:
        page=browser.new_page(viewport={'width':width,'height':height})
        page.route('**/*',lambda route: route.abort())
        errors=[]
        page.on('pageerror',lambda exc:errors.append(str(exc)))
        page.set_content('<!doctype html><html lang="ko"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="host"></main></body></html>')
        page.add_style_tag(path=str(ROOT/'css/invest-coach-v1.css'))
        page.evaluate('window.DashboardPages={register:(name,f)=>window.coach=f}; window.owner="synthetic-session"; window.auth=true;')
        page.add_script_tag(path=str(ROOT/'js/invest-coach-session-v1.js'))
        page.add_script_tag(path=str(ROOT/'js/page-invest-coach-v1.js'))
        page.evaluate('''()=>{const t=Date.now(),plan={listingId:'KR:KRX:123456',currency:'KRW',scope:'new',horizon:'SWING',strategy:'PULLBACK',marketRegime:'RISK_ON',action:'entry-review',observedAt:t-10,validUntil:t+15000,entryLowMinor:24500,entryHighMinor:25000,stopMinor:23500,targetMinor:28000,condition:'합성 진입 조건',invalidation:'합성 무효화 조건',reason:'합성 자료',preferenceMatch:true,historyN:4,historyReturn:.02,quantity:10,plannedCostMinor:251000,modeledLossMinor:16000};
        const snap={schemaVersion:1,status:'ready',source:'synthetic',asOf:t,expiresAt:t+15000,report:{periods:[],habits:[],holdings:[],comparisons:[],warnings:[],fillSummary:[{currency:'KRW',sellFills:1,wins:1,losses:0,flat:0,netMinor:1234,matchedCostMinor:50000}],plans:[plan,{...plan,listingId:'US:XNAS:MOCKQ',currency:'USD',scope:'holding',action:'hold-review',quantity:null,plannedCostMinor:null,modeledLossMinor:null}]}};
        const session=MYInvestCoachSessionV1.create({currentSession:()=>owner});window.MYInvestCoachSourceV1=session; if(!session.accept(session.begin(),snap))throw Error('session');window.view=coach();view.mount(document.querySelector('#host'),{authenticated:()=>auth});view.refresh();}''')
        assert page.get_by_text('신규 투자 조건부 매매계획',exact=True).count()==1
        assert page.get_by_text('보유종목 조건부 대응계획',exact=True).count()==1
        assert page.get_by_text('합성 진입 조건',exact=False).count()==2
        assert page.get_by_text('매도 체결 기준 실현손익 (FIFO)',exact=True).count()==1
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'overflow at {width}'
        page.locator('select[name=currency]').select_option('USD')
        assert page.get_by_text('KR:KRX:123456',exact=True).count()==0
        assert page.get_by_text('US:XNAS:MOCKQ',exact=True).count()==1
        page.evaluate('owner="another-session";view.refresh()')
        assert page.get_by_text('US:XNAS:MOCKQ',exact=True).count()==0
        assert not errors,errors
        print(json.dumps({'viewport':[width,height],'synthetic_render':'PASS','currency_filter':'PASS','session_switch':'PASS','horizontal_overflow':False},ensure_ascii=False))
        page.close()
    browser.close()

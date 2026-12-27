"""Modular routes against synthetic authenticated data. Zero live NH/storage calls."""
import ast,base64,copy,json,mimetypes,sys,tempfile
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.sync_api import sync_playwright
from browser_reference_widgets import fulfill_reference_widget
ROOT=Path(__file__).resolve().parents[1];sys.path[:0]=[str(ROOT),str(ROOT/'tools'),str(ROOT/'tests')]
from build_dev_pages import build
from relay.app import RelayApp,RelayFault
from relay.public_dev import PublicDevelopment
from test_relay import configuration,EXPECTED,request,TOKEN
ns=dict(json=json,urlsplit=urlsplit,RelayFault=RelayFault,TOKEN=TOKEN,EXPECTED=EXPECTED)
tree=ast.parse((ROOT/'tests/browser_public_market.py').read_text())
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,ast.ClassDef) and n.name=='Gas'],type_ignores=[]),'existing-public-fixture','exec'),ns)
ORIGIN='https://kocoro97-corab.github.io';PAGE=ORIGIN+'/dashboard-v2-dev/index.html';HOST='synthetic-shell.trycloudflare.com';ENDPOINT='https://'+HOST+'/api';CODE='SYNTHETIC_PRIVATE_DEVELOPMENT_CODE'
pixel=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3X8AAAAASUVORK5CYII=')
fixture=json.loads((ROOT/'tests/fixtures/isa-ocr.json').read_text())
class Gas(ns['Gas']):
 def __init__(self):
  super().__init__();self.rows=[dict(fixture['expected'][0],accountType='ISA',source='saved')];self.revision=1;self.history=[]
 def post(self,body):
  action=body['action']
  if action in ('appVersion','login','sessionInfo','logout'):return super().post(body)
  self.calls.append(action)
  if action=='nhAccounts':return {'success':True,'gatewayVersion':2,'updatedAt':'synthetic observation',
   'accounts':[{'accountKey':'a'*64,'acctType':'01','errors':[],'domestic':{'partial':False,'holdings':[{'code':'035720','name':'Synthetic domestic','currency':'KRW','quantity':1,'avgPrice':100,'currentPrice':110,'evalAmount':110,'profit':10}]},'overseas':{'partial':False,'holdings':[{'code':'TEST','instrumentId':'US:XNAS:TEST','name':'Synthetic overseas','currency':'USD','quantity':1,'avgPrice':4,'currentPrice':5,'evalAmount':6000,'profit':-1000}]}}]}
  if action=='externalHoldings':return {'success':True,'storeVersion':2,'revision':'r'+str(self.revision),'holdings':self.rows}
  if action=='nhExternalQuotes':return {'success':True,'prices':{code:{'price':200} for code in body['codes']},'errors':{}}
  if action=='externalHistory':return {'success':True,'history':self.history}
  if action in ('saveExternalHoldings','restoreExternalHoldings'):
   assert body['confirmReplace'] is True and body['expectedRevision']=='r'+str(self.revision)
   rows=body['holdings'] if action=='saveExternalHoldings' else next(row['holdings'] for row in self.history if row['snapshotId']==body['snapshotId'])
   self.history.insert(0,{'snapshotId':'synthetic-'+str(self.revision),'createdAt':'synthetic timestamp','reason':action,'holdings':copy.deepcopy(self.rows)})
   self.rows=copy.deepcopy(rows);self.revision+=1;return {'success':True,'storeVersion':2,'revision':'r'+str(self.revision),'count':len(rows)}
  if action=='nhQuotes':return {'success':True,'data':{},'errors':{}}
  if action=='protectedHoldings':return {'success':True,'holdings':[]}
  # 새 계좌관리 화면이 읽는 장부·형식 패턴. 서버 미반영 상태처럼 답한다(가짜 값만).
  if action=='tradeLedgerAll':return {'success':True,'trades':[]}
  if action in ('cashLedgerAll','cashLedgerState','importPatternsRead'):return {'success':False,'code':'UNKNOWN_ACTION'}
  raise AssertionError('UNEXPECTED_ACTION')
 def public(self,url,token):
  u=urlsplit(url)
  if u.hostname!='query1.finance.yahoo.com':return super().public(url,token)
  symbol=unquote(u.path.rsplit('/',1)[-1]);out=json.loads(super().public(url,token));out['chart']['result'][0]['meta'].update(symbol=symbol,regularMarketTime=1794528000,currency='KRW' if symbol=='KRW=X' else 'USD');return json.dumps(out)

# --split-route-assets: the same walk with menu-only scripts fetched when each menu opens.
# The CI workflow is pinned (tools/dev_ci_gate.py), so the plain run also starts the split run.
SPLIT='--split-route-assets' in sys.argv[1:]
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 artifact=Path(tmp)/'public';build(artifact,use_public_config=False,split_route_assets=SPLIT);browser=p.chromium.launch(headless=True)
 try:
  for development,width in ([(True,1440),(True,344)] if SPLIT else [(True,1440),(True,344),(True,690),(False,1440)]):
   gas=Gas();edge=PublicDevelopment(RelayApp(configuration(origins=frozenset({ORIGIN}),public_market=True),gas),ORIGIN+'/dashboard-v2-dev/',CODE);edge.host=HOST
   context=browser.new_context(viewport={'width':width,'height':900},timezone_id='Asia/Seoul',service_workers='block');errors=[];unexpected=[]
   def route(r):
    if fulfill_reference_widget(r):return
    u=urlsplit(r.request.url)
    if u.hostname=='kocoro97-corab.github.io' and u.path.startswith('/dashboard-v2-dev/'):
     folder=artifact if development else ROOT;file=folder/(u.path.removeprefix('/dashboard-v2-dev/') or 'index.html')
     if file.is_file() and folder in file.resolve().parents:
      raw=file.read_bytes()
      if not development and file.name=='index.html':raw=raw.replace(b'<script src="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"></script>',b'')
      r.fulfill(content_type=mimetypes.guess_type(str(file))[0] or 'application/octet-stream',body=raw);return
    # The optional public-only briefing feed is intentionally absent in this fixture.
    # Permit ONLY this fixed same-origin JSON path; no broad host whitelist.
    if r.request.method=='GET' and r.request.url=='https://kocoro97-corab.github.io/dashboard-v2-dev/data/myinvest-public-briefings-v1.json':
     r.fulfill(status=404,content_type='application/json',body='');return
    if r.request.url==ENDPOINT:
     h=r.request.headers;result=request(edge,json.loads(r.request.post_data or '{}'),origin=h.get('origin',''),authorization=h.get('authorization'),method=r.request.method,REMOTE_ADDR='127.0.0.1',HTTP_HOST=HOST,HTTP_X_FORWARDED_PROTO='https',HTTP_REFERER=h.get('referer',''),HTTP_X_MYINVEST_DEV_CLIENT=h.get('x-myinvest-dev-client',''),HTTP_X_MYINVEST_DEV_KEY=h.get('x-myinvest-dev-key',''))
     r.fulfill(status=result['status'],headers=result['headers'],body=json.dumps(result['body']));return
    if not development and u.hostname=='script.google.com':
     if r.request.method=='POST':data=gas.post(json.loads(r.request.post_data or '{}'));r.fulfill(content_type='application/json',body=json.dumps(data))
     else:
      from urllib.parse import parse_qs
      try:r.fulfill(content_type='text/plain',body=gas.public(parse_qs(u.query)['url'][0],TOKEN))
      except RelayFault:r.fulfill(status=401,content_type='application/json',body=json.dumps({'success':False,'error':'AUTH_REQUIRED'}))
     return
    if not development and u.hostname=='s3.tradingview.com':r.fulfill(content_type='application/javascript',body='');return
    unexpected.append(u.hostname);r.abort()
   context.route('**/*',route);page=context.new_page();page.on('pageerror',lambda e:errors.append(type(e).__name__));page.on('dialog',lambda d:d.accept())
   page.goto(PAGE+'#/accounts/ocr',wait_until='domcontentloaded')
   # Wait for async scripts: a DOMContentLoaded-only resource snapshot can miss eager OCR.
   page.wait_for_load_state('load',timeout=30000)
   startup=page.evaluate("""() => {
     const urls=performance.getEntriesByType('resource').map(x=>x.name);
     return {
       ocrBeforeLogin:urls.filter(x=>x.includes('tesseract.min.js')).length,
       catalogBeforeLogin:urls.filter(x=>x.includes('/data/us-instruments.json')).length
     };
   }""")
   assert startup['ocrBeforeLogin']==0 and startup['catalogBeforeLogin']==0,startup
   if SPLIT:
    # Before login no menu-only script is fetched; the list is verified and enabled.
    lazy=page.evaluate("()=>({on:MYInvestRouteAssetsV1.enabled,sectors:performance.getEntriesByType('resource').filter(x=>x.name.includes('/js/page-sectors.js')).length,groups:MYInvestRouteAssetsV1.status().groups})")
    assert lazy['on'] and lazy['sectors']==0 and set(lazy['groups'].values())=={'idle'},lazy
   if development:
    page.locator('#devEndpoint').fill(ENDPOINT);page.locator('#devCode').fill(CODE);page.locator('#devConnectSubmit').click()
    page.wait_for_function("()=>!!document.getElementById('devBanner')||document.getElementById('devConnectStatus').textContent.includes('(')")
    assert page.locator('#devBanner').count(),{'connection':page.locator('#devConnectStatus').inner_text(),'errors':errors,'unexpected':unexpected}
   page.locator('#authId').fill('synthetic');page.locator('#authPw').fill('SYNTHETIC_PRIVATE_PASSWORD');page.locator('#authSubmitBtn').click();page.wait_for_function("()=>window.DashboardShell?.getStatus().path==='/accounts/ocr'")
   page.wait_for_function('()=>!!EXT_MASTER')
   if not development:page.wait_for_function("()=>EXT_SAVED_REV==='r1'")
   ocr_before_upload=page.evaluate("()=>performance.getEntriesByType('resource').filter(x=>x.name.includes('tesseract.min.js')).length")
   page.locator('#externalOpenImport').click()
   page.evaluate('data=>window.Tesseract={recognize:async()=>({data})}',fixture['data'])
   page.locator('#externalImageFiles').set_input_files([{'name':'synthetic-1.png','mimeType':'image/png','buffer':pixel},{'name':'synthetic-2.png','mimeType':'image/png','buffer':pixel}]);page.locator('#externalUploadBtn').click();page.wait_for_function("()=>$('externalUploadBtn').disabled===false&&EXT_ASSETS.length>0")
   page.get_by_role('button',name='닫기 ✕',exact=True).click()
   count=page.evaluate('EXT_ASSETS.length');assert count==len(fixture['expected'])
   token=page.evaluate("LS('invest_session_token')")
   def go(path):
    if path.startswith('/accounts/') and not page.locator('a[href="#'+path+'"]').count():
     page.locator('#dashboardNav a[href="#/accounts"]').click();page.wait_for_function("()=>DashboardShell.getStatus().page==='accounts'")
    # 개발판은 상단 메뉴에 '설정'이 없다(#/settings 주소만 유지) → 링크가 없으면 주소로 이동한다.
    if page.locator('a[href="#'+path+'"]').count():page.locator('a[href="#'+path+'"]').first.click()
    else:page.evaluate('(p)=>DashboardShell.navigate(p)',path)
    page.wait_for_function('(path)=>DashboardShell.getStatus().path===path',arg=path)
    # 진단 화면은 .page-content 대신 자체 틀(.dv-center)을 쓰므로, '받는 중' 안내가 사라졌는지로 본다.
    if SPLIT:page.wait_for_function("()=>{const v=document.getElementById('pageViewport');return MYInvestRouteAssetsV1.pending(DashboardShell.getStatus().page)===null&&!!v?.firstElementChild&&!v.textContent.includes('이 메뉴 화면을 불러오는 중입니다.')}",timeout=30000)
   go('/home');page.wait_for_function('()=>!MK_BUSY');home_top=page.locator('#pageViewport').evaluate('e=>{e.scrollTop=90;return e.scrollTop}')
   if width<=1000:
    # 좁은 화면 메뉴: 메뉴 단추를 누르면 메뉴가 닫히고 새 창이 보인다. 뒤로가기는 페이지를 떠나지 않고 맨 위 창만 닫는다.
    tools=page.locator('header .dense-header-tools');hash0=page.evaluate('location.hash')
    if not tools.evaluate('e=>e.open'):tools.locator('summary').click()
    page.locator('header button[onclick="openModal()"]').click()
    assert page.locator('#mo').evaluate("e=>e.classList.contains('on')") and not tools.evaluate('e=>e.open')
    page.wait_for_function('()=>history.state&&history.state.myinvestLayer===true')
    page.evaluate('history.back()');page.wait_for_function("()=>!document.getElementById('mo').classList.contains('on')")
    assert page.evaluate('location.hash')==hash0 and page.evaluate('DashboardShell.getStatus().page')=='home'
    tools.locator('summary').click();assert tools.evaluate('e=>e.open')
    # 지어낸 신호가 아니라 진짜 마우스로, 메뉴 밖의 누를 것이 없는 자리를 누른다.
    spot=page.evaluate("""()=>{const menu=document.querySelector('header .dense-header-tools');for(let y=innerHeight-12;y>60;y-=16)for(let x=8;x<innerWidth-8;x+=16){const e=document.elementFromPoint(x,y);if(e&&!menu.contains(e)&&!e.closest('button,a,input,select,textarea,label,summary,[role=button],[tabindex],[onclick]'))return [x,y]}return null}""")
    assert spot,'메뉴 밖 빈자리를 찾지 못함'
    page.mouse.move(*spot);page.mouse.down();page.mouse.up();assert not tools.evaluate('e=>e.open')
    tools.locator('summary').click();page.wait_for_function('()=>history.state&&history.state.myinvestLayer===true')
    page.evaluate('history.back()');page.wait_for_function("()=>!document.querySelector('header .dense-header-tools').open")
    assert page.evaluate('location.hash')==hash0
    # 창 바깥(어두운 부분)을 누르면 닫힌다. 단추로 닫으면 쌓아 둔 기록 한 칸을 걷는다.
    page.evaluate('openModal()');page.locator('#mo').click(position={'x':3,'y':3});page.wait_for_function("()=>!document.getElementById('mo').classList.contains('on')")
    page.wait_for_function('()=>!(history.state&&history.state.myinvestLayer)')
   for path in ['/market','/sectors','/stocks','/strategy','/news','/settings','/accounts']:
    go(path);page.wait_for_function("()=>!DashboardShell.getStatus().pages.some(p=>p.status==='loading')",timeout=30000)
    assert page.evaluate("LS('invest_session_token')")==token
    assert page.locator('#pageViewport .page-content').count()==1
    if path=='/news':
     # 실시간 시장 뉴스(왼쪽)·기본 관심종목 뉴스(오른쪽), 600px 이하는 위아래.
     boxes=page.evaluate("()=>[...document.querySelectorAll('#newsSection>.card')].map(e=>{const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top),Math.round(r.width)]})")
     assert len(boxes)==2 and all(b[2]>0 for b in boxes),boxes
     if width>600:assert boxes[0][1]==boxes[1][1] and boxes[0][0]<boxes[1][0],boxes
     else:assert boxes[0][0]==boxes[1][0] and boxes[0][1]<boxes[1][1],boxes
     assert 'MARKET' in page.evaluate("()=>document.querySelector('#newsSection>.card h2').textContent.includes('실시간 시장 뉴스')?'MARKET':''")
    if path=='/market':
     assert not page.locator('#marketSection').is_visible()
     # This scenario tests reuse of a completed market visit. The visible
     # adapter's 'ready' means mounted, not that network work has settled.
     # This shell fixture returns no NH futures. Wait for completion, including
     # the explicit partial-data state, without calling it full data readiness.
     page.wait_for_function("()=>{const s=document.getElementById('pageStatus');return s&&!s.classList.contains('shell-error')&&(s.textContent.startsWith('연결됨')||s.textContent.startsWith('화면 표시됨 · 일부 최신 자료 미수신'))}",timeout=30000)
   if development:
    go('/diagnostics')
    panel=page.locator('#devBrowserPerformance')
    assert panel.count()==1
    panel.locator('summary').click()
    page.wait_for_function("()=>document.querySelector('#devBrowserPerformanceResults')?.textContent.includes('JavaScript 요청')")
    assert '대기 중인 읽기 요청' in page.locator('#devBrowserPerformanceResults').inner_text()
    assert page.evaluate("()=>{const s=DashboardTransport.readState();return Number.isInteger(s.active)&&Number.isInteger(s.queued)&&Number.isInteger(s.limit)&&Number.isFinite(s.backpressureMs)}")
    # Content is already populated; the details disclosure is explicitly opened
    # before testing layout visibility to avoid relying on toggle-event timing.
    panel.evaluate("e=>e.open=true")
    assert page.locator('#devBrowserPerformanceResults').is_visible()
    assert page.evaluate("()=>MYInvestWebPerformance.browserSnapshot().containsPrivateFields===false")
    go('/home')
   # Synthetic, anonymous performance evidence: never print accounts, tokens or request URLs.
   # CI wall-clock timings vary between runs; record them without brittle thresholds.
   perf=page.evaluate("""() => {
     const observed=window.MYInvestWebPerformance?.snapshot?.();
     const nav=performance.getEntriesByType('navigation')[0];
     const resources=performance.getEntriesByType('resource');
     const publicScripts=resources.filter(x=>x.name.includes('/js/'));
     const ocrScripts=resources.filter(x=>x.name.includes('tesseract.min.js'));
     const menuMedian={};
     for(const [name,stats] of Object.entries(observed?.summary||{}))
       menuMedian[name]={count:stats.count,medianMs:stats.medianMs,maxMs:stats.maxMs};
     return {
       initialDomContentLoadedMs:Math.round(nav?.domContentLoadedEventEnd??0),
       firstPartyScriptRequests:publicScripts.length,
       ocrRequestsAfterUpload:ocrScripts.length,
       routeSamples:observed?.samples?.length??0,
       menuMedianMs:menuMedian,
       anonymous:observed?.containsPrivateFields===false&&observed?.memoryOnly===true
     };
   }""")
   perf['ocrRequestsBeforeUpload']=ocr_before_upload
   if SPLIT:
    groups=page.evaluate('()=>MYInvestRouteAssetsV1.status().groups')
    assert 'failed' not in groups.values(),groups
    perf['routeAssetGroups']=groups
   perf.update(startup)
   assert perf['anonymous'] and perf['ocrRequestsAfterUpload']>=ocr_before_upload,perf
   print('PERF_SYNTHETIC '+json.dumps({'development':development,'width':width,**perf},sort_keys=True),flush=True)
   go('/accounts/ocr');assert page.evaluate('EXT_ASSETS.length')==count and page.locator('#externalAssetSection').is_visible()
   for sub in ['overview','nh','special','holdings','analysis']:
    go('/accounts/'+sub);assert page.evaluate('EXT_ASSETS.length')==count
    assert 'NaN' not in page.locator('#pageViewport').inner_text()
    if sub=='holdings':assert page.get_by_role('heading',name='보유종목',exact=True).is_visible()  # A안: 보유종목 화면(통합·계좌별 전환)
    if sub=='nh':assert page.locator('#nhAccountSection').is_visible()
   # 계좌 연결 진단은 검증·진단(개발) 또는 설정(운영) 화면에서만 제공한다.
   go('/accounts/ocr');assert page.locator('#accountConnectionStatus').count()==0
   page.evaluate("()=>DashboardShell.navigate(AppRouter.routes.includes('diagnostics')?'/diagnostics':'/settings')");page.wait_for_function("()=>['diagnostics','settings'].includes(DashboardShell.getStatus().page)");
   page.get_by_role('button',name='계좌 연결 상태 확인',exact=True).click();page.wait_for_function("()=>$('accountConnectionStatus').textContent.includes('GAS V2 연결 확인')")
   go('/accounts/ocr')
   if development and width==344:
    page.set_viewport_size({'width':690,'height':900});page.set_viewport_size({'width':344,'height':900});assert page.evaluate('EXT_ASSETS.length')==count and page.evaluate("LS('invest_session_token')")==token
   if not development:
    page.locator('#externalSaveBtn').click();page.wait_for_function("()=>$('externalStatus').textContent.includes('저장 완료')")
    saved=copy.deepcopy(gas.rows);page.locator('#externalAssetRows tr').first.locator('button').click();page.locator('#externalSaveBtn').click();page.wait_for_function("()=>EXT_SAVED_REV==='r3'")
    page.locator('button[onclick="showExternalHistory()"]').click();page.locator('#externalHistory').evaluate('e=>e.parentElement.open=true');page.locator('#externalHistory button').first.click();page.wait_for_function("()=>$('externalStatus').textContent.includes('복원 완료')");assert gas.rows==saved
   go('/home');assert page.locator('#pageViewport').evaluate('e=>e.scrollTop')==home_top
   if not development:
    page.evaluate("LS('invest_external_settings',{auto:true,minutes:10})");go('/accounts');assert page.evaluate('EXT_AUTO_TIMER!==null');go('/home');assert page.evaluate('EXT_AUTO_TIMER===null')
   before=Counter(gas.reads);go('/market');go('/home');page.wait_for_timeout(100)
   extra=Counter(gas.reads)-before
   # Never log querystrings, credentials, account values or symbols from the session.
   # Path-only counts distinguish actual duplicate reads from late pending traffic.
   assert not extra,{'additionalPublicPaths':[(urlsplit(url).hostname,urlsplit(url).path,count) for url,count in extra.items()],
                     'relay':page.evaluate('()=>({active:DashboardTransport.readState().active,queued:DashboardTransport.readState().queued})')}
   if development:
    go('/market');assert not page.locator('#marketSection').is_visible();page.get_by_role('button',name='거시경제 분석',exact=True).click();macro=page.locator('#workMacroLivePreview');macro.get_by_role('button',name='거시경제 분석 · 실제 시세로 열기',exact=True).click();page.wait_for_function("()=>document.querySelectorAll('#workMacroLivePreview .macro-card').length>0",timeout=60000)
    page.locator('.miv-overlay').get_by_role('button',name='✕ 닫기',exact=True).click();go('/home');assert macro.locator('.work-macro').count()==0
   page.go_back();page.wait_for_function("()=>DashboardShell.getStatus().path==='/market'");page.go_forward();page.wait_for_function("()=>DashboardShell.getStatus().path==='/home'")
   page.reload(wait_until='domcontentloaded');page.wait_for_function("()=>DashboardShell.getStatus().path==='/home'");assert page.evaluate("LS('invest_session_token')")==token
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   page.evaluate('logout()');page.wait_for_function("()=>DashboardShell.getStatus().page===null");assert page.evaluate('EXT_ASSETS.length')==0
   assert page.evaluate("()=>typeof FLOW_READ!=='undefined'&&FLOW_READ.token===undefined&&FLOW_READ.pending===null&&FLOW_READ.receivedAt===null&&INV===null"),'public flow session cache was not cleared'
   page.locator('#authId').fill('synthetic');page.locator('#authPw').fill('SYNTHETIC_PRIVATE_PASSWORD');page.locator('#authSubmitBtn').click();page.wait_for_function("()=>DashboardShell.getStatus().page==='home'")
   go('/accounts/ocr');page.locator('#externalOpenImport').click();assert page.locator('#externalImageFiles').is_visible();assert not errors and not unexpected,(errors,unexpected)
   page.get_by_role('button',name='닫기 ✕',exact=True).click()
   page.evaluate("()=>DashboardShell.connect('settings',()=>({mount(){throw Error('SYNTHETIC_PAGE_FAILURE')},refresh(){},unmount(){throw Error('SYNTHETIC_UNMOUNT_FAILURE')},getStatus(){throw Error('SYNTHETIC_STATUS_FAILURE')}}))")
   go('/settings');assert '이 페이지 처리 실패' in page.locator('#pageStatus').inner_text();go('/home');assert page.locator('#pageViewport>.page-content').count()==1;assert not errors
   if development:assert set(gas.calls)<={'appVersion','login','sessionInfo','logout'}
   print(json.dumps({'status':'PASS','scope':'SYNTHETIC_MODULAR_BROWSER','development':development,'width':width,'routes':8,'deepLinkReloadHistory':'PASS','sessionAndDraftPreserved':'PASS','twoImageOcrDedup':'PASS','noDuplicatePageReads':'PASS','scrollRestored':'PASS','logoutAndRelogin':'PASS','saveRestore':'BLOCKED_AS_BEFORE' if development else 'PASS_SYNTHETIC','actualNhCalls':0,'realStorageWrites':0}),flush=True)
   context.close()
 finally:browser.close()
if not SPLIT:
 import subprocess
 subprocess.run([sys.executable,__file__,'--split-route-assets'],check=True)

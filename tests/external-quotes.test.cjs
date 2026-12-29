const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const source=file=>fs.readFileSync(path.join(root,file),'utf8');

function frontend(){
  const elements=new Map();
  const element=id=>{
    if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',style:{},after(){},replaceChildren(){this.textContent=''},appendChild(){},append(){}});
    return elements.get(id);
  };
  const storage={invest_session_token:'test-session'};
  const ctx=vm.createContext({console,Date,setInterval,clearInterval,window:{},
    document:{createElement:()=>({style:{},textContent:''})},
    $:element,LS:key=>storage[key],MYP:()=>'/test-gas',
    NH_ACCOUNTS:[],NH_ACCOUNT_UPDATED:'2026-11-10 12:00:00',
    NH_ACCOUNT_FETCHED_AT:Date.now(),NH_ACCOUNT_SESSION:'test-session',
    fetch:async()=>{throw Error('unexpected request')},
  });
  ctx.SafeDiagnostics=require('../js/diagnostics.js');
  ctx.ExternalCore=require('../js/external_core.js');
  vm.runInContext(source('js/external_accounts.js'),ctx);
  ctx.testMaster=ctx.ExternalCore.master({schema:1,source:{},instruments:[{code:'035720',name:'카카오',type:'STOCK'},{code:'344820',name:'KCC글라스',type:'STOCK'},{code:'123456',name:'다른종목',type:'STOCK'}]});
  vm.runInContext('EXT_MASTER=testMaster',ctx);
  return {ctx,element,storage,run:code=>vm.runInContext(code,ctx)};
}
function backend(body,http=200){
  const requests=[];
  const ctx=vm.createContext({sessionUser_:token=>token==='test-session'?'tester':null,
    jsonResponse:x=>x,Utilities:{formatDate:()=> '2026-11-10 12:00:00'},
  });
  vm.runInContext(source('gas/NhGatewayV2.gs'),ctx);vm.runInContext(source('gas/NhAccountsV2.gs'),ctx);vm.runInContext(source('gas/Nhplug.gs'),ctx);
  ctx.nhCall_=(api,input)=>{requests.push({api,input});return {http,body}};
  return {ctx,requests,quote:codes=>ctx.handleNhExternalQuotes('test-session',codes)};
}

test('GAS authentication and code validation reject requests before NH access',()=>{
  const b=backend({});
  assert.equal(b.ctx.handleNhExternalQuotes('', ['035720']).success,false);
  assert.equal(b.quote(Array(41).fill('035720')).success,false);
  assert.ok(b.quote(['A035720','35720']).errors.invalid_1);
  assert.equal(b.requests.length,0);
});
test('GAS reads official and legacy prices, including array blocks and comma formatting',()=>{
  for(const Output_0 of [{stck_prpr:'12,300',now_pr:999},[{stck_prpr:12300}],{now_pr:'12,300'}]){
    const b=backend({rsp_cd:'00000',Output_0});
    assert.equal(b.quote(['035720','035720']).prices['035720'].price,12300);
    assert.equal(b.requests.length,1);
    assert.equal(b.requests[0].api,'/krstock/quote/v1/currentPrice');
    assert.equal(b.requests[0].input.market_cd,'UNT');
  }
});
test('GAS rejects HTTP errors, application errors, mismatched codes, and missing or invalid prices',()=>{
  const cases=[
    [{rsp_cd:'ERROR',Output_0:{stck_prpr:100}},200],
    [{Output_0:{stck_prpr:100}},500],
    [{Output_0:{iem_cd:'005930',stck_prpr:100}},200],
    [{},200],...[0,-1,'invalid','12oops','Infinity'].map(stck_prpr=>[{Output_0:{stck_prpr}},200])
  ];
  for(const [body,http] of cases){
    const r=backend(body,http).quote(['035720']);
    assert.equal(r.prices['035720'],undefined);
    assert.ok(r.diagnostics['035720'].code.startsWith('NH_'));
    assert.ok(r.errors['035720']);
  }
});
test('GAS selects the requested symbol from an array response',()=>{
  const r=backend({Output_0:[{iem_cd:'005930',stck_prpr:500},{iem_cd:'035720',stck_prpr:100}]}).quote(['035720']);
  assert.equal(r.prices['035720'].price,100);
});
test('saved rows are retained for review; no cash deletion or OCR alias code guessing occurs during render',()=>{
  const f=frontend();
  f.run("EXT_ASSETS=[{name:'현금'},{name:'신용'},{name:'KCC2atA'},{name:'카카오'},{name:'미확인종목'}].map(x=>({...x,accountType:'ISA'}));extResolveCodes()");
  const rows=JSON.parse(f.run('JSON.stringify(EXT_ASSETS)'));
  assert.equal(rows.length,5);assert.equal(rows[0].match.status,'invalid');
  assert.equal(rows[2].code,undefined);assert.equal(rows[2].match.status,'unmatched');
  assert.equal(rows[3].match.proposedCode,'035720');assert.equal(rows[3].code,undefined);
});
test('fresh domestic NH prices are reused, overseas holdings are excluded',async()=>{
  const f=frontend();let requested=[];
  f.ctx.NH_ACCOUNTS=[{domestic:{holdings:[{code:'035720',currentPrice:100}]},overseas:{holdings:[{code:'123456',currentPrice:999}]}}];
  f.ctx.fetch=async(url,opt)=>{requested=JSON.parse(opt.body).codes;return {text:async()=>JSON.stringify({success:true,prices:{'123456':{price:200}}})}};
  f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'},{name:'다른종목',code:'123456',quantity:1,avgPrice:150,accountType:'ISA'}]");
  await f.run('refreshExternalPrices(true)');
  assert.deepEqual(requested,['123456']);
  assert.equal(f.run("EXT_PRICES['035720'].price"),100);
  assert.match(f.element('externalStatus').textContent,/일반계좌 재사용 1종목/);
});
test('NH price reuse expires after thirty seconds and is isolated to the session',()=>{
  const f=frontend();
  f.ctx.NH_ACCOUNTS=[{domestic:{holdings:[{code:'035720',currentPrice:100}]}}];
  f.ctx.NH_ACCOUNT_FETCHED_AT=Date.now()-30001;
  assert.equal(f.run('Object.keys(extNHPrices()).length'),0);
  f.ctx.NH_ACCOUNT_FETCHED_AT=Date.now();f.storage.invest_session_token='other-session';
  assert.equal(f.run('Object.keys(extNHPrices()).length'),0);
});
test('failed quotes discard the previous price and show partial totals',async()=>{
  const f=frontend();
  f.ctx.fetch=async()=>({text:async()=>JSON.stringify({success:true,prices:{'123456':{price:200}},errors:{'035720':'untrusted upstream message'},diagnostics:{'035720':{layer:'nh',code:'NH_HTTP',http:500}}})});
  f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'},{name:'다른종목',code:'123456',quantity:1,avgPrice:150,accountType:'ISA'}];EXT_PRICES={'035720':{price:9999}}");
  await f.run('refreshExternalPrices(true)');
  assert.equal(f.run("EXT_PRICES['035720']"),undefined);
  assert.match(f.element('externalSummaryCards').innerHTML,/부분 합계/);
  assert.doesNotMatch(f.element('externalSummaryCards').innerHTML,/19,998/);
  assert.match(f.element('externalAssetRows').innerHTML,/시세 미확인/);
  assert.match(f.element('externalStatus').textContent,/HTTP 500/);
});
test('external valuation displays computed return only with confirmed price and positive cost',()=>{
  const f=frontend();
  f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'}];EXT_PRICES={'035720':{price:100}};renderExternalAssets()");
  assert.match(f.element('externalAssetRows').innerHTML,/수익률 25%/);
  f.run("EXT_ASSETS[0].avgPrice=0;renderExternalAssets()");
  assert.match(f.element('externalAssetRows').innerHTML,/수익률 —/);
  f.run("EXT_ASSETS[0].avgPrice=80;EXT_PRICES={};renderExternalAssets()");
  assert.match(f.element('externalAssetRows').innerHTML,/수익률 —/);
  assert.doesNotMatch(f.element('externalAssetRows').innerHTML,/NaN|Infinity/);
});
test('network failure clears stale prices and the next successful refresh clears errors',async()=>{
  const f=frontend();
  f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'}];EXT_PRICES={'035720':{price:9999}}");
  f.ctx.fetch=async()=>{throw Error('offline')};
  await f.run('refreshExternalPrices(true)');
  assert.equal(f.run('Object.keys(EXT_PRICES).length'),0);
  assert.match(f.element('externalStatus').textContent,/FRONTEND_NETWORK/);
  assert.equal(f.ctx.window.EXT_LAST_QUOTE_DIAGNOSTICS['035720'].code,'FRONTEND_NETWORK');
  f.ctx.fetch=async()=>({text:async()=>JSON.stringify({success:true,prices:{'035720':{price:100}}})});
  await f.run('refreshExternalPrices(true)');
  assert.equal(f.run('Object.keys(window.EXT_LAST_QUOTE_ERRORS).length'),0);
});
test('NH completion during a quote request queues one refresh and reuses its result',async()=>{
  const f=frontend();let release;
  f.ctx.fetch=()=>new Promise(resolve=>{release=resolve});
  f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'}]");
  const request=f.run('refreshExternalPrices(true)');
  await Promise.resolve();
  f.ctx.NH_ACCOUNTS=[{domestic:{holdings:[{code:'035720',currentPrice:100}]}}];
  f.run('extSyncWithNH()');
  release({text:async()=>JSON.stringify({success:true,prices:{},errors:{'035720':'failed'}})});
  await request;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.run("EXT_PRICES['035720'].price"),100);
  assert.equal(f.run('EXT_PRICE_BUSY'),false);
});
test('legacy and untrusted endpoints migrate; valid Google web app URLs remain',()=>{
  const storage={};const ctx=vm.createContext({document:{readyState:'loading',addEventListener(){}},localStorage:{getItem:k=>storage[k]||null}});
  vm.runInContext(source('js/auth.js'),ctx);
  const target=vm.runInContext('DEFAULT_GAS_URL',ctx);
  assert.match(target,/AKfycbxySfUKUai/);
  assert.equal(vm.runInContext('MYP()',ctx),target);
  storage.invest_myproxy=JSON.stringify(vm.runInContext('LEGACY_GAS_URL',ctx));
  assert.equal(vm.runInContext('MYP()',ctx),target);
  storage.invest_myproxy=JSON.stringify('https://example.com/custom');
  assert.equal(vm.runInContext('MYP()',ctx),target);
  storage.invest_myproxy=JSON.stringify('https://script.google.com/macros/s/test-custom/exec');
  assert.equal(vm.runInContext('MYP()',ctx),'https://script.google.com/macros/s/test-custom/exec');
});

test('upstream exception credentials are classified and never echoed',()=>{
  const b=backend({});b.ctx.nhCall_=()=>{throw Error('https://example.test/oauth2/token?appkey=SYNTHETIC_SECRET')};
  const result=b.quote(['035720']);assert.equal(result.diagnostics['035720'].code,'GAS_TOKEN');assert.ok(!JSON.stringify(result).includes('SYNTHETIC_SECRET'));
});
test('frontend/GAS HTTP, non-JSON, and application failures have separate diagnostic codes',async()=>{
  const cases=[
    [async()=>{throw Error('SYNTHETIC_PRIVATE_NETWORK_TEXT')},'FRONTEND_NETWORK'],
    [async()=>({ok:false,status:503}),'GAS_HTTP'],
    [async()=>({ok:true,status:200,text:async()=>'<html>SYNTHETIC_PRIVATE_BODY</html>'}),'GAS_NON_JSON'],
    [async()=>({ok:true,status:200,text:async()=>JSON.stringify({success:false,code:'AUTH_REQUIRED',message:'login required'})}),'AUTH_REQUIRED']
  ];
  for(const [fetch,code] of cases){const f=frontend();f.ctx.fetch=fetch;await assert.rejects(f.ctx.extPost('nhExternalQuotes',{codes:['035720']}),error=>error.diagnostic.code===code&&!error.message.includes('SYNTHETIC_PRIVATE'))}
});
test('saved code proposals and overwritten values require explicit user confirmation',async()=>{
  const f=frontend();let requests=0;f.ctx.fetch=async()=>{requests++;throw Error('must not write')};f.ctx.window.confirm=()=>false;
  f.run("EXT_ASSETS=[{accountType:'ISA',name:'카카오',code:'',quantity:101,avgPrice:20100,source:'saved'}];EXT_SAVED_ROWS=extRows(EXT_ASSETS);EXT_SAVED_REV='revision';applyExternalMatchedCodes()");
  assert.equal(f.run('EXT_ASSETS[0].code'),'');
  f.run("EXT_ASSETS[0].code='035720'");await f.run('saveExternalAssets()');assert.equal(requests,0);
});
test('legacy GAS without a revision cannot silently replace saved data',async()=>{
  const f=frontend();let requests=0;f.ctx.fetch=async()=>{requests++;throw Error('must not write')};f.ctx.window.confirm=()=>true;
  f.run("EXT_ASSETS=[{accountType:'ISA',name:'카카오',code:'035720',quantity:101,avgPrice:20100}]");
  await f.run('saveExternalAssets()');assert.equal(requests,0);assert.match(f.element('externalStatus').textContent,/GAS v2/);
});
test('editing while a save is in flight preserves the newer draft and keeps save enabled',async()=>{
  const f=frontend();f.ctx.window.confirm=()=>true;let finish;
  f.ctx.fetch=()=>new Promise(resolve=>{finish=resolve});
  f.run("EXT_ASSETS=[{accountType:'ISA',name:'카카오',code:'035720',quantity:101,avgPrice:20100}];EXT_SAVED_ROWS=extRows(EXT_ASSETS);EXT_SAVED_REV='r1'");
  const pending=f.run('saveExternalAssets()');f.run("editExternal(0,'quantity','202')");
  finish({text:async()=>JSON.stringify({success:true,count:1,revision:'r2',storeVersion:2})});await pending;
  assert.equal(f.run('EXT_ASSETS[0].quantity'),202);assert.equal(f.run('EXT_SAVED_ROWS[0].quantity'),101);
  assert.equal(f.element('externalSaveBtn').style.display,'inline-block');assert.match(f.element('externalStatus').textContent,/미저장/);
});
test('legacy unknown account types cannot pollute summary objects or enter financial totals',()=>{
  const f=frontend();f.run("EXT_ASSETS=[{accountType:'__proto__',name:'카카오',code:'035720',quantity:101,avgPrice:20100}];renderExternalAssets()");
  assert.equal(f.run('({}).eval'),undefined);assert.equal(f.run('EXT_ASSETS[0].match.status'),'invalid');assert.match(f.element('externalAssetRows').innerHTML,/계좌 구분 확인 필요/);
});
test('KRX six-character alphanumeric codes reach NH unchanged',()=>{
  const b=backend({rsp_cd:'00000',Output_0:{iem_cd:'0008Z0',stck_prpr:300}});
  assert.equal(b.quote(['0008Z0']).prices['0008Z0'].price,300);
  assert.equal(b.requests[0].input.iem_cd,'0008Z0');
});
test('a late saved-data load preserves edits made while the request was pending',async()=>{
  const f=frontend();let finish,started;
  const waiting=new Promise(resolve=>{started=resolve});
  f.ctx.fetch=async(url,options)=>{
    if(url==='data/krx-instruments.json')return {ok:true,json:async()=>({schema:1,source:{fetchedAt:new Date().toISOString(),provider:'synthetic master'},instruments:[...f.ctx.testMaster.byCode.values()]})};
    const action=JSON.parse(options.body).action;
    if(action==='externalHoldings'){started();return new Promise(resolve=>{finish=resolve})}
    return {text:async()=>JSON.stringify({success:true,prices:{},errors:{}})};
  };
  f.run("EXT_ASSETS=[{accountType:'ISA',name:'카카오',code:'035720',quantity:101,avgPrice:20100,source:'saved'}]");
  const pending=f.run('loadExternalAssets()');await waiting;f.run("editExternal(0,'quantity','202')");
  finish({text:async()=>JSON.stringify({success:true,storeVersion:2,revision:'r2',holdings:[{accountType:'ISA',name:'카카오',code:'035720',quantity:303,avgPrice:20100,source:'saved'}]})});
  await pending;assert.equal(f.run('EXT_ASSETS[0].quantity'),202);assert.equal(f.run('EXT_SAVED_ROWS[0].quantity'),303);assert.match(f.element('externalStatus').textContent,/임시 목록을 보존/);
});

test('V2 stale and partial domestic balances never masquerade as fresh quote sources',()=>{
  const f=frontend();
  for(const state of [{stale:true},{partial:true}]){
    f.ctx.NH_ACCOUNTS=[{domestic:{...state,holdings:[{code:'035720',currentPrice:100}]}}];
    assert.equal(f.run('Object.keys(extNHPrices()).length'),0);
  }
});
test('V2 unconfirmed NH amounts are excluded and integrated totals are explicitly partial',()=>{
  const f=frontend();f.ctx.NH_ACCOUNTS=[{domestic:{summary:{evalAmount:null,profit:null},holdings:[{code:'035720',evalAmount:null,profit:null}]},overseas:null}];
  f.run("EXT_ASSETS=[{accountType:'ISA',code:'035720',name:'카카오',quantity:2,avgPrice:80}];EXT_PRICES={};renderExternalAssets()");
  assert.match(f.element('externalSummaryCards').innerHTML,/부분 합계/);assert.match(f.element('externalSummaryCards').innerHTML,/평가손익 미확인/);
});
test('deduplicate domestic external quote pulls across accounts and local 30-second receipt window',async()=>{
 const f=frontend(),requests=[];let now=Date.now();
 class Clock extends Date{static now(){return now}}
 f.ctx.Date=Clock;
 f.ctx.fetch=async(_,opt)=>{
  const q=JSON.parse(opt.body);requests.push([q.action,q.codes]);
  return {text:async()=>JSON.stringify({success:true,prices:{'035720':{price:100}}})};
 };
 f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'},{name:'카카오',code:'035720',quantity:1,avgPrice:90,accountType:'IRP'}]");
 await f.run('refreshExternalPrices(true)');
 now+=29999;await f.run('refreshExternalPrices(true)');
 assert.deepEqual(requests,[['nhExternalQuotes',['035720']]]);
 assert.equal(f.run("extValuationPrices()['035720'].price"),100);
 // 30초가 지나도 같은 세션에서는 받은 값을 계속 보여 준다(메뉴 이동 때 재조회 없음). 강제 새로고침은 다시 묻는다.
 now++;assert.equal(f.run("extValuationPrices()['035720'].price"),100);
 await f.run('refreshExternalPrices(true)');
 assert.equal(requests.length,2);
 f.storage.invest_session_token='new-fixture-user';
 assert.equal(f.run('Object.keys(extValuationPrices()).length'),0);
 await f.run('refreshExternalPrices(true)');
 assert.equal(requests.length,3);
 f.ctx.window.MYINVEST_TRANSPORT_CONFIG={endpoint:'other-synthetic-relay'};
 await f.run('refreshExternalPrices(true)');
 assert.equal(requests.length,4);
});
test('same-receipt contradictory NH quote inputs are withheld, including wrong currency and old observation',()=>{
 const f=frontend();
 f.ctx.NH_ACCOUNTS=[
  {domestic:{holdings:[{code:'035720',currentPrice:100},{code:'123456',currentPrice:123,currency:'USD'}]}},
  {domestic:{holdings:[{code:'035720',currentPrice:101},{code:'344820',currentPrice:22,observedAt:new Date(Date.now()-31000).toISOString()}]}}
 ];
 assert.equal(f.run('Object.keys(extNHPrices()).length'),0);
});
test('expired last price is explicitly prior-only after failed isolated quote refresh',async()=>{
 const f=frontend();let now=Date.now(),good=true;class Clock extends Date{static now(){return now}}f.ctx.Date=Clock;
 f.ctx.fetch=async()=>({text:async()=>JSON.stringify({success:true,prices:good?{'035720':{price:100}}:{}})});
 f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'}]");
 await f.run('refreshExternalPrices(true)');
 now+=30000;good=false;
 await f.run('refreshExternalPrices(true)');
 assert.match(f.element('externalAssetRows').innerHTML,/이전 시세 100원 · 합계 제외/);
 assert.equal(f.run('Object.keys(extValuationPrices()).length'),0);
 assert.doesNotMatch(f.element('externalSummaryCards').innerHTML,/>200</);
});

test('overlapping NH and external readers share matching codes and serialize remaining codes',async()=>{
  const f=frontend(),calls=[],releases=[];
  f.ctx.fetch=(_url,options)=>new Promise(resolve=>{
    const codes=JSON.parse(options.body).codes;calls.push(codes);
    releases.push(()=>resolve({text:async()=>JSON.stringify({success:true,prices:Object.fromEntries(codes.map(x=>[x,{price:211,currency:'KRW'}]))})}));
  });
  const a=f.run("readAccountDomesticQuotes(['035720','035720'],extQuoteScope())");
  const b=f.run("readAccountDomesticQuotes(['035720','344820'],extQuoteScope())");
  await Promise.resolve();assert.deepEqual(calls,[['035720']]);
  releases[0]();await a;await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[['035720'],['344820']]);releases[1]();
  assert.equal((await b).get('035720').entry.price,211);
  assert.equal((await b).get('344820').entry.price,211);
});

test('late domestic quote does not restore data into the replacement user session',async()=>{
  const f=frontend();let release;
  f.ctx.fetch=()=>new Promise(resolve=>{release=resolve});
  const a=f.run("readAccountDomesticQuotes(['035720'],extQuoteScope())");
  await Promise.resolve();f.storage.invest_session_token='another-session';
  f.run('clearExtQuoteCache()');
  release({text:async()=>JSON.stringify({success:true,prices:{'035720':{price:211,currency:'KRW'}}})});
  assert.equal((await a).get('035720').entry,undefined);
  assert.equal(f.run('EXT_QUOTE_CACHE.size'),0);
});

test('external ledger receipt is different from quote TTL and scoped to session and endpoint',()=>{
 const f=frontend();
 const stamp=Date.now();
 f.ctx.stamp=stamp;
 f.run('EXT_SNAPSHOT_RECEIPT={lane:extQuoteScope().tag,at:stamp-299000}');
 assert.equal(f.run('externalAssetsCurrent()'),true);
 f.run('EXT_SNAPSHOT_RECEIPT.at=stamp-300000');
 assert.equal(f.run('externalAssetsCurrent()'),false);
 f.run('EXT_SNAPSHOT_RECEIPT.at=stamp');
 f.ctx.window.MYINVEST_TRANSPORT_CONFIG={endpoint:'/different'};
 assert.equal(f.run('externalAssetsCurrent()'),false);
 f.run('EXT_SNAPSHOT_RECEIPT={lane:extQuoteScope().tag,at:stamp}');
 f.storage.invest_session_token='replacement';
 assert.equal(f.run('externalAssetsCurrent()'),false);
});

test('partial external ledger does not replace previous holdings or get reused',async()=>{
 const f=frontend();
 f.run("loadExternalMaster=async()=>{};EXT_ASSETS=[{name:'보존할 자료',code:'035720'}];EXT_SNAPSHOT_RECEIPT={lane:extQuoteScope().tag,at:Date.now()}");
 f.ctx.fetch=async()=>({text:async()=>JSON.stringify({success:true,partial:true,holdings:[]})});
 assert.equal(await f.run('loadExternalAssets()'),false);
 assert.equal(f.run('EXT_ASSETS[0].name'),'보존할 자료');
 assert.equal(f.run('externalAssetsCurrent()'),false);
 assert.match(f.element('externalStatus').textContent,/자료 조회 실패/);
});

test('external ledger read cannot roll back a newer local save or publish after logout',async()=>{
 for(const replace of ["EXT_SAVED_REV='new-local-revision'","clearExtQuoteCache();EXT_LOAD_RUN++"]){
  const f=frontend();let release;
  f.run("loadExternalMaster=async()=>{};EXT_ASSETS=[{name:'최신 편집'}];EXT_SAVED_REV='r1'");
  f.ctx.fetch=()=>new Promise(resolve=>{release=resolve});
  const pending=f.run('loadExternalAssets()');
  await new Promise(resolve=>setImmediate(resolve));
  f.run(replace);
  release({text:async()=>JSON.stringify({success:true,storeVersion:2,revision:'remote-old',holdings:[]})});
  assert.equal(await pending,false);
  assert.equal(f.run('EXT_ASSETS[0].name'),'최신 편집');
  assert.equal(f.run('externalAssetsCurrent()'),false);
 }
});

test('hidden/retired automatic quote leaves the previous visible snapshot untampered',async()=>{
 const f=frontend();
 const scheduled=new Map();let seq=0,release;
 f.ctx.setInterval=fn=>{const id=++seq;scheduled.set(id,fn);return id};
 f.ctx.clearInterval=id=>scheduled.delete(id);
 f.ctx.fetch=()=>new Promise(resolve=>{release=resolve});
 f.storage.invest_external_settings={auto:true,minutes:5};
 f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'}];EXT_PRICES={'035720':{price:99}}");
 f.element('externalStatus').textContent='existing display';
 f.run('applyExternalAutoRefresh();applyExternalAutoRefresh()');
 assert.equal(scheduled.size,1);
 const timer=scheduled.values().next().value;
 f.ctx.document.hidden=true;timer();await Promise.resolve();assert.equal(release,undefined);
 f.ctx.document.hidden=false;timer();await Promise.resolve();assert.equal(typeof release,'function');
 f.run('stopExternalAutoRefresh()');
 f.ctx.document.hidden=true;
 release({text:async()=>JSON.stringify({success:true,prices:{'035720':{price:211,currency:'KRW'}}})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.run("EXT_PRICES['035720'].price"),99);
 assert.equal(f.run('EXT_QUOTE_CACHE.size'),0);
 assert.equal(f.element('externalStatus').textContent,'existing display');
 assert.equal(scheduled.size,0);
});

test('queued quote chunks require a live consumer; overlapping manual work stays useful',async()=>{
 const f=frontend(),calls=[];
 let release;
 f.ctx.fetch=(_url,options)=>{const codes=JSON.parse(options.body).codes;calls.push(codes);
  const response={text:async()=>JSON.stringify({success:true,prices:Object.fromEntries(codes.map(x=>[x,{price:123,currency:'KRW'}]))})};
  return calls.length===1?new Promise(resolve=>{release=()=>resolve(response)}):Promise.resolve(response);
 };
 f.ctx.codes=Array.from({length:42},(_,i)=>String(i+100000));
 f.ctx.keep=true;
 const auto=f.run('readAccountDomesticQuotes(codes,extQuoteScope(),()=>keep)');
 await Promise.resolve();
 const manual=f.run("readAccountDomesticQuotes(['100041'],extQuoteScope())");
 f.ctx.keep=false;release();
 assert.equal((await auto).get('100039').entry,undefined);
 assert.equal((await manual).get('100041').entry.price,123);
 assert.deepEqual(calls.map(x=>x.length),[40,1]);
 assert.deepEqual(calls[1],['100041']);
 assert.equal(f.run('extQuoteScope().pending.size'),0);
});

test('NH 현재가: 전일대비 부호·등락률·거래대금을 함께 돌려준다',()=>{
  const up=backend({rsp_cd:'00000',Output_0:{iem_cd:'035720',iem_nm:'카카오',stck_prpr:'41,000',prdy_vrss_sign:'2',prdy_vrss:'500',prdy_ctrt:'1.23',acml_tr_pbmn:'123456789000'}}).quote(['035720']);
  assert.equal(up.prices['035720'].price,41000);assert.equal(up.prices['035720'].diff,500);assert.equal(up.prices['035720'].rate,1.23);assert.equal(up.prices['035720'].value,123456789000);
  const down=backend({rsp_cd:'00000',Output_0:{iem_cd:'035720',stck_prpr:'41000',prdy_vrss_sign:'5',prdy_vrss:'500',prdy_ctrt:'1.20'}}).quote(['035720']);
  assert.equal(down.prices['035720'].diff,-500);assert.equal(down.prices['035720'].rate,-1.2);
  const none=backend({rsp_cd:'00000',Output_0:{iem_cd:'035720',stck_prpr:'41000'}}).quote(['035720']);
  assert.equal(none.prices['035720'].price,41000);assert.equal('diff' in none.prices['035720'],false);
});
test('받은 외부계좌 시세는 장 밖에서 12시간, 장중엔 5분 동안 재진입 때 다시 묻지 않는다',async()=>{
 const f=frontend(),requests=[];let now=Date.parse('2026-12-13T03:00:00Z');class Clock extends Date{static now(){return now}}f.ctx.Date=Clock;
 f.ctx.fetch=async(_,opt)=>{requests.push(JSON.parse(opt.body).action);return {text:async()=>JSON.stringify({success:true,prices:{'035720':{price:100}}})}};
 f.run("EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA'}]");
 await f.run('refreshExternalPrices(true)');assert.equal(requests.length,1);
 now+=3600000;assert.equal(f.run("extValuationPrices()['035720'].price"),100);
 now+=12*3600000;assert.equal(f.run('Object.keys(extValuationPrices()).length'),0);
});

test('NH 일반계좌에만 있는 종목도 관측 시각이 있는 공용 현재가를 계좌 평가 시세로 받는다',()=>{
 const f=frontend(),now=Date.now();let observed=now-60000;
 f.ctx.window.MYInvestQuoteHubV1={read:code=>code==='123456'?{price:500,observedAt:observed,source:'N',label:'네이버'}:null};
 f.run("NH_ACCOUNTS=[{domestic:{holdings:[{code:'123456',name:'다른종목',currentPrice:480}]}}]");
 const got=f.run("extValuationPrices()['123456']");
 assert.equal(got.price,500);assert.equal(got.observedAt,new Date(observed).toISOString());
 observed=now-13*3600000;assert.equal(f.run("extValuationPrices()['123456']"),undefined);
 f.ctx.window.MYInvestQuoteHubV1={read:()=>({price:500,observedAt:null,source:'N',label:'네이버'})};
 assert.equal(f.run("extValuationPrices()['123456']"),undefined);
});

test('업로드 계좌 종목도 아직 현재가가 없으면 공용 현재가로 채운다(표시 유지 시간 기준)',()=>{
 const f=frontend(),now=Date.now();let observed=now-120000;
 f.ctx.window.MYInvestQuoteHubV1={read:code=>code==='900020'?{price:700,observedAt:observed,source:'S',label:'서버 5분 기록'}:null};
 f.run("EXT_ASSETS=[{name:'합성업로드',code:'900020',quantity:1,avgPrice:900,accountType:'ISA'}]");
 const got=f.run("extValuationPrices()['900020']");
 assert.equal(got.price,700,'30초가 지난 공용 값도 표시 유지 시간 안이면 쓴다');assert.equal(got.name,'합성업로드');
 observed=now-13*3600000;assert.equal(f.run("extValuationPrices()['900020']"),undefined);
});

test('해외 종목 수신 시세는 미국 정규장에만 5분, 그 밖엔 12시간 보인다(국내 장중 5분 기준을 쓰지 않음)',()=>{
 const f=frontend();
 // 2026-12-18(금) 10:00 KST = 미국 12-17(목) 20:00 ET: 미국 장 닫힘 → 6분 전 값도 보임.
 const krDay=Date.parse('2026-12-18T01:00:00Z');
 assert.equal(f.run(`extUsOpen(${krDay})`),false);
 assert.equal(f.run(`extQuoteShownOverseas(${krDay-6*60000},${krDay})`),true);
 assert.equal(f.run(`extQuoteShownOverseas(${krDay-13*3600000},${krDay})`),false);
 // 2026-12-17(목) 11:00 ET = 16:00 UTC: 미국 장중 → 6분 전 값은 안 보임.
 const usDay=Date.parse('2026-12-17T16:00:00Z');
 assert.equal(f.run(`extUsOpen(${usDay})`),true);
 assert.equal(f.run(`extQuoteShownOverseas(${usDay-6*60000},${usDay})`),false);
 assert.equal(f.run(`extQuoteShownOverseas(${usDay-2*60000},${usDay})`),true);
 // 주말은 닫힘.
 assert.equal(f.run(`extUsOpen(${Date.parse('2026-12-19T16:00:00Z')})`),false);
});
test('NH 현재가의 전일대비로 전일 종가를 구해 공용 현재가에 함께 내놓고, 모르는 날·거래 없는 종목은 비워 둔다',async()=>{
  const {ctx,run}=frontend(),kst=s=>Date.parse(s+'+09:00'),offered=[];
  ctx.window.MYInvestKoreanHolidays=require('../js/calendar-korean-holidays.js');let last=null;ctx.window.MYInvestHoldingQuotesV1={krOpen:()=>true,shared:{lastDay:()=>last}};
  const prev=(q,at,price=1000)=>ctx.extQuotePrev(q,price,kst(at)),day='2026-12-28T16:22:00';
  assert.equal(prev({diff:-50},day),1050);assert.equal(prev({diff:0,value:5},day),1000,'보합은 0%');
  for(const q of [{},{diff:null},{diff:'5'},{diff:NaN},{diff:0,value:0},{diff:1000},{diff:900}])assert.equal(prev(q,day),null,JSON.stringify(q));
  for(const at of ['2026-12-28T08:30:00','2026-12-27T12:00:00','2026-12-25T12:00:00','2026-12-31T12:00:00'])assert.equal(prev({diff:-50},at),null,at+'에는 전 거래일 등락률을 오늘 것으로 보지 않음');
  assert.equal(prev({diff:-50},'2027-01-04T09:30:00'),null,'새해 첫 거래일은 10시에 연다');assert.equal(prev({diff:-50},'2027-01-04T10:00:00'),1050);assert.equal(prev({diff:-50},'2027-02-08T10:00:00'),null,'2027년 휴장일');
  assert.equal(prev({diff:-50},'2028-01-04T10:00:00'),null,'휴장일 목록에 없는 해');last='2028-01-04';assert.equal(prev({diff:-50},'2028-01-04T10:00:00'),1050,'오늘 5분 기록이 있으면 장이 열린 날');
  ctx.window.MYInvestQuoteHubV1={read:()=>null,offer:(c,o)=>offered.push([c,o.price,'prev' in o,o.source])};
  ctx.extPost=async()=>({success:true,prices:{'900010':{price:1000,diff:-50}},errors:{},diagnostics:{}});
  await run("readAccountDomesticQuotes(['900010'],extQuoteScope())");assert.deepEqual(JSON.parse(JSON.stringify(offered)),[['900010',1000,true,'H']]);
});

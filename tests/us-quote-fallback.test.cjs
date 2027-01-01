'use strict';
// 미국 종목 시세 전환: Yahoo → 네이버 → NH, 지난 값 표시, 미배포 기능 끄기, 차트 예비. 합성 응답만.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),U=require('../js/us-quote-v1.js'),SM=require('../js/source-manager-v1.js');
const AT=()=>new Date(Date.now()-60000).toISOString();
const yahoo=(s,p=100,at=Date.now()-60000)=>JSON.stringify({chart:{result:[{meta:{symbol:s,regularMarketPrice:p,chartPreviousClose:99,regularMarketTime:Math.floor(at/1000)}}]}});
const naver=(s,p=202,o={})=>JSON.stringify({symbolCode:s,closePrice:String(p),compareToPreviousClosePrice:String(p-200),fluctuationsRatio:String((p/200-1)*100),compareToPreviousPrice:{code:'2'},stockExchangeType:{nationCode:'USA'},currencyType:{code:'USD'},localTradedAt:AT(),...o});
function setup({read,post=null,names={},owner=true}={}){
  const urls=[],posts=[],sm=SM.create({persist:false});
  const config={publicMarket:true,devSession:true,persistentRelay:true,accountReads:true};
  const publicRead=async url=>{urls.push(url);const r=await read(url);
    if(r?.error)throw Object.assign(Error(r.error),{code:r.error});
    return r==null?{ok:false,status:502,text:async()=>''}:{ok:true,status:200,...(r.stale?{stale:true}:{}),text:async()=>typeof r==='string'?r:r.text}};
  const ctx=vm.createContext({URL,LS:k=>k==='invest_is_admin'?(owner?'true':'false'):k==='invest_password_change'?false:null,DEF:{KR:[],US:[]},FUT:{},$:()=>({innerHTML:'',textContent:''}),MYP:()=>'',
    window:{MYINVEST_TRANSPORT_CONFIG:config,MYInvestUsQuoteV1:U,MYInvestSourceManagerV1:{shared:sm},InstrumentNames:{load:async()=>{},lookup:s=>names[s]||{exchange:'NASDAQ'}}},AbortController,setTimeout,clearTimeout,
    DashboardTransport:{isRelay:()=>true,publicRead,marketPublicRead:publicRead},fetch:()=>{throw Error('UNEXPECTED_DIRECT_REQUEST')},
    extPost:async(action,x)=>{posts.push({action,codes:[...(x?.codes||[])]});if(!post)throw Object.assign(Error('x'),{code:'GAS_REJECTED'});return post(action,x)}});
  vm.runInContext(fs.readFileSync(path.join(root,'js/market.js'),'utf8'),ctx);
  const get=c=>JSON.parse(vm.runInContext('JSON.stringify({q:Q['+JSON.stringify(c)+']||null,s:SRC['+JSON.stringify(c)+']||null})',ctx));
  return {ctx,urls,posts,sm,get,config,run:x=>vm.runInContext(x,ctx),fill:(list,on)=>ctx.fillQuotes(list,on)};
}
const isY=u=>/query1\.finance\.yahoo\.com/.test(u),isN=u=>/api\.stock\.naver\.com/.test(u),sym=u=>decodeURIComponent(u.match(/chart\/([^?]+)/)?.[1]||'');
const nhOk=(_,x)=>({success:true,prices:Object.fromEntries(x.codes.map(c=>[c,{price:303,prev:300,currency:'USD',observedAt:AT()}])),errors:{}});
test('Yahoo가 답하면 예비 조회처를 부르지 않는다',async()=>{
  const f=setup({read:u=>yahoo(sym(u)),post:nhOk}),seen=[];await f.fill(['SYNA','SYNB','^GSPC'],c=>seen.push(c));
  assert.deepEqual(seen.sort(),['SYNA','SYNB','^GSPC']);assert.equal(f.get('SYNA').s,'Y');assert.equal(f.get('SYNA').q.note,undefined);
  assert.equal(f.urls.filter(isN).length,0);assert.equal(f.posts.length,0);
});
test('Yahoo가 못 준 종목만 네이버로 채우고 출처·지연 표시가 남는다',async()=>{
  const f=setup({read:u=>isN(u)?naver('SYNB'):sym(u)==='SYNB'?null:yahoo(sym(u)),post:nhOk});await f.fill(['SYNA','SYNB']);
  const b=f.get('SYNB');assert.equal(b.s,'N');assert.equal(b.q.p,202);assert.equal(b.q.prev,200);assert.match(b.q.note,/예비 조회처/);assert.equal(f.get('SYNA').s,'Y');
  assert.deepEqual(f.urls.filter(isN),['https://api.stock.naver.com/stock/SYNB.O/basic']);assert.equal(f.posts.length,0);
  assert.match(f.run("srcTag('SYNB',true)"),/예비 조회처/);
});
test('네이버도 못 주면 NH에 5종목씩 묻고, 지수는 예비 조회처로 보내지 않는다',async()=>{
  const list=Array.from({length:7},(_,i)=>'SYN'+'ABCDEFG'[i]),f=setup({read:()=>null,post:nhOk});await f.fill([...list,'^GSPC']);
  assert.deepEqual(f.posts.map(p=>[p.action,p.codes.length]),[['nhUsQuotes',5],['nhUsQuotes',2]]);
  for(const c of list){assert.equal(f.get(c).s,'H');assert.equal(f.get(c).q.p,303)}
  assert.equal(f.get('^GSPC').q,null);assert.ok(!f.urls.some(u=>isN(u)&&/GSPC/.test(u)));
});
test('한 번에 NH로 묻는 종목은 20개까지',async()=>{
  const list=Array.from({length:26},(_,i)=>'SY'+String.fromCharCode(65+i)),f=setup({read:()=>null,post:nhOk});await f.fill(list);
  assert.equal(f.posts.reduce((n,p)=>n+p.codes.length,0),20);
});
test('소유자가 아니면 NH를 부르지 않는다',async()=>{
  const f=setup({read:()=>null,post:nhOk,owner:false});await f.fill(['SYNA']);assert.equal(f.posts.length,0);assert.equal(f.get('SYNA').q,null);
});
test('중계가 준 지난 Yahoo 값은 예비 조회처가 모두 실패했을 때만 지난 시세로 쓴다',async()=>{
  const old=Date.now()-3600000,read=ok=>u=>isN(u)?(ok?naver('SYNA'):null):{text:yahoo('SYNA',90,old),stale:true};
  const a=setup({read:read(true)});await a.fill(['SYNA']);assert.equal(a.get('SYNA').s,'N');
  const b=setup({read:read(false)});await b.fill(['SYNA']);const v=b.get('SYNA');assert.equal(v.s,'Y');assert.equal(v.q.p,90);assert.equal(v.q.note,'지난 시세');assert.equal(v.q.stale,undefined);
});
test('이미 있는 더 새로운 값은 오래된 값으로 덮지 않고, 모두 실패하면 갱신 실패로 표시한다',async()=>{
  const f=setup({read:u=>isN(u)?null:{text:yahoo('SYNA',90,Date.now()-7200000),stale:true}});
  f.run("Q.SYNA={p:120,prev:119,observedAt:"+(Date.now()-1000)+"};SRC.SYNA='N'");await f.fill(['SYNA']);
  const v=f.get('SYNA');assert.equal(v.q.p,120);assert.equal(v.s,'N');assert.equal(v.q.refreshFailed,true);
});
test('다른 종목·다른 나라 답은 버린다',async()=>{
  const f=setup({read:u=>isN(u)?naver('OTHER'):null});await f.fill(['SYNA']);assert.equal(f.get('SYNA').q,null);
  const g=setup({read:u=>isN(u)?naver('SYNA',202,{stockExchangeType:{nationCode:'JPN'}}):null});await g.fill(['SYNA']);assert.equal(g.get('SYNA').q,null);
});
test('중계가 네이버 주소를 아직 모르면 이 탭에서는 더 묻지 않는다',async()=>{
  const f=setup({read:u=>isN(u)?{error:'RELAY_PUBLIC_URL_DENIED'}:null,post:nhOk});await f.fill(['SYNA']);const n=f.urls.filter(isN).length;
  assert.equal(f.run('NAVER_US_OFF'),true);await f.fill(['SYNA','SYNB']);assert.equal(f.urls.filter(isN).length,n);assert.equal(f.get('SYNB').s,'H','NH는 계속 쓴다');
});
test('TEST GAS에 NH 기능이 아직 없으면 한 번만 확인하고 끈다',async()=>{
  for(const code of ['GAS_REJECTED','RELAY_SCOPE_BLOCKED']){
    const f=setup({read:()=>null,post:()=>{throw Object.assign(Error('x'),{code})}});await f.fill(['SYNA']);await f.fill(['SYNA']);
    assert.equal(f.posts.length,1,code);assert.equal(f.run('NH_US_OFF'),true);assert.equal(f.sm.snapshot().find(k=>k.kind==='usStock').providers.find(x=>x.provider==='NH').samples,0,'조회처 실패로 세지 않음');
  }
  const g=setup({read:()=>null,post:()=>{throw Object.assign(Error('x'),{code:'TIMEOUT'})}});await g.fill(['SYNA']);assert.equal(g.run('NH_US_OFF'),false,'일시 오류로는 끄지 않음');
});
test('로그인이 바뀌면 늦게 온 값은 쓰지 않는다',async()=>{
  let live=true;const f=setup({read:async u=>{if(isN(u)){live=false;return naver('SYNA')}return null},post:nhOk});
  await f.ctx.fillQuotes(['SYNA'],null,fn=>fn(),undefined,()=>live);assert.equal(f.get('SYNA').q,null);assert.equal(f.posts.length,0);
});
test('Yahoo가 연속 실패하면 네이버를 먼저 쓴다',async()=>{
  const f=setup({read:u=>isN(u)?naver(u.match(/stock\/([A-Z]+)\.O/)[1]):null});
  for(const c of ['SYNA','SYNB','SYNC','SYND','SYNE','SYNF'])await f.fill([c]);
  assert.equal([...f.sm.order('usStock')][0],'N');const y=f.urls.filter(isY).length;await f.fill(['SYNG']);assert.equal(f.urls.filter(isY).length,y,'쉬는 동안 Yahoo를 먼저 부르지 않음');
});
const bars=[['20261221',11],['20261222',12]].map(([d,c])=>({localDate:d,openPrice:c,highPrice:c+2,lowPrice:c-2,closePrice:c+1,accumulatedTradingVolume:1}));
test('일봉 예비: 네이버, 안 되면 NH, 미국 종목이 아니면 없음',async()=>{
  const a=setup({read:u=>isN(u)?JSON.stringify({priceInfos:bars}):null});const r=await a.ctx.usDailyFallback('SYNA');assert.equal(r.name,'네이버');assert.equal(r.rows.length,2);
  const b=setup({read:()=>null,post:()=>({success:true,series:{SYNA:[['2026-12-21',1,3,1,2,1],['2026-12-22',2,3,1,2,1]]},errors:{}})});const n=await b.ctx.usDailyFallback('SYNA');assert.equal(n.name,'NH');assert.equal(b.posts[0].action,'nhUsDaily');
  assert.equal(await b.ctx.usDailyFallback('^GSPC'),null);assert.equal(await b.ctx.usDailyFallback('005930'),null);
});
test('차트는 일·주만 예비로 그리고 수정주가 여부 미확인을 표시한다',async()=>{
  const nodes={},asked=[],node=id=>nodes[id]??={textContent:'',innerHTML:'',style:{},classList:{toggle(){}},addEventListener(){},clientWidth:0};
  const ctx=vm.createContext({AbortController,Date,window:{MYINVEST_TRANSPORT_CONFIG:{devSession:true,publicMarket:true,endpoint:'https://synthetic.example/api'},addEventListener(){}},document:{querySelectorAll:()=>[]},
    $:node,LS:()=>'a'.repeat(64),sessionLeftMs:()=>300000,isKR:()=>false,KY:{},CFG:{KR:[],US:[]},nf:String,nnum:Number,getJSON:async()=>null,
    usDailyFallback:async s=>{asked.push(s);return {name:'네이버',rows:U.naverDaily(bars)}}});
  vm.runInContext(fs.readFileSync(path.join(root,'js/chart.js'),'utf8'),ctx);
  const load=i=>{ctx.period=i;return vm.runInContext('QX={y:"SYNA",name:"Synthetic",t:""};loadQ(period)',ctx)};
  await load(0);assert.match(nodes.qi.textContent,/네이버\(예비 · 수정주가 여부 미확인\)/);assert.equal(vm.runInContext('QD.length',ctx),2);
  await load(1);assert.match(nodes.qi.textContent,/최근 약 1년 일봉 합산/);
  await load(2);assert.equal(nodes.qi.textContent,'차트 수신 실패');assert.equal(asked.length,2);
});
test('조회처 관리자: 미국 종목 종류가 있고 밤에 받은 값은 오래된 값으로 세지 않는다',()=>{
  assert.deepEqual([...SM.create({persist:false}).order('usStock')],['Y','N','NH']);assert.deepEqual([...SM.create({persist:false}).order('usDaily')],['Y','N','NH']);
});
test('공용 시세 표시에 예비 조회처 안내가 붙는다',()=>{
  const now=Date.now(),ctx=vm.createContext({Date,setTimeout,clearTimeout,queueMicrotask});ctx.window=ctx;
  vm.runInContext(fs.readFileSync(path.join(root,'js/quote-hub-v1.js'),'utf8'),ctx);
  assert.match(ctx.MYInvestQuoteHubV1.label({source:'N',sourceName:'네이버',receivedAt:now,observedAt:now,note:'예비 조회처'}),/ · 예비 조회처$/);
  assert.doesNotMatch(ctx.MYInvestQuoteHubV1.label({source:'Y',receivedAt:now}),/예비/);
});
// 중계가 원천 대신 저장해 둔 지난 1년 일봉을 준 경우(stale).
const YEAR='https://query1.finance.yahoo.com/v8/finance/chart/SYNA?interval=1d&range=1y';
const year=()=>JSON.stringify({chart:{result:[{meta:{symbol:'SYNA',currency:'USD'},timestamp:[1e9,1e9+86400],indicators:{quote:[{open:[1,2],high:[2,3],low:[1,1],close:[2,3],volume:[1,1]}]}}]}});
test('서버 저장본 표시: 1년 일봉의 지난 본문만 기억하고, 새 본문을 받으면 지운다',async()=>{
  let stale=true;const f=setup({read:()=>({text:year(),stale})}),saved=(u,t)=>{f.ctx.u=u;f.ctx.t=t;return f.run('isSavedCopy(u,t)')};
  const raw=await f.ctx.getTxt(YEAR);assert.equal(saved(YEAR,raw),true);assert.equal(saved(YEAR,raw+' '),false);assert.equal(saved(YEAR,undefined),false);assert.equal(saved(YEAR.replace('SYNA','SYNB'),undefined),false);
  const other=YEAR.replace('1y','3mo');assert.equal(saved(other,await f.ctx.getTxt(other)),false);
  stale=false;await f.ctx.getTxt(YEAR);assert.equal(saved(YEAR,raw),false);
  stale=true;for(let i=0;i<30;i++)await f.ctx.getTxt(YEAR.replace('SYNA','SY'+String.fromCharCode(65+i%26)+(i>25?'B':'A')));assert.equal(f.run('SAVED_COPY.size'),12);
});
test('차트: 서버 저장본이면 예비 조회처를 먼저 보고, 없으면 저장본이라고 적어 그리며 기억하지 않는다',async()=>{
  for(const spare of [true,false]){
    const nodes={},asked=[],node=id=>nodes[id]??={textContent:'',innerHTML:'',style:{},classList:{toggle(){}},addEventListener(){},clientWidth:0};let held=true,reads=0;
    const ctx=vm.createContext({AbortController,Date,window:{MYINVEST_TRANSPORT_CONFIG:{devSession:true,publicMarket:true,endpoint:'https://synthetic.example/api'},addEventListener(){}},document:{querySelectorAll:()=>[]},
      $:node,LS:()=>'a'.repeat(64),sessionLeftMs:()=>300000,isKR:()=>false,KY:{},CFG:{KR:[],US:[]},nf:String,nnum:Number,STALE_BODY:new WeakSet(),
      getJSON:async()=>{reads++;const j=JSON.parse(year());if(held)ctx.STALE_BODY.add(j);return j},
      usDailyFallback:async s=>{asked.push(s);return spare?{name:'네이버',rows:U.naverDaily(bars)}:null}});
    vm.runInContext(fs.readFileSync(path.join(root,'js/chart.js'),'utf8'),ctx);const load=()=>vm.runInContext('QX={y:"SYNA",name:"Synthetic",t:""};loadQ(0)',ctx);
    await load();assert.equal(asked.length,1);assert.match(nodes.qi.textContent,spare?/네이버\(예비/:/지금은 못 받아 서버에 저장한 마지막 확정 일봉/);
    if(spare)continue;
    const n=reads;held=false;await load();assert.ok(reads>n,'저장본은 기억하지 않아 다시 묻는다');assert.equal(asked.length,1);assert.doesNotMatch(nodes.qi.textContent,/저장한/);
    const m=reads;await load();assert.equal(reads,m,'새로 받은 것은 기억');
  }
});

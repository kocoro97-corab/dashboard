'use strict';
// 개발 중계 후보: usTop은 로그인 세션·KRX 표시 허용에서만, 다른 키는 거부. Yahoo 형식이 바뀌거나 막히면 저장본 또는 실패 사유. 가짜 상대만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const MOD=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const US=path.join(__dirname,'../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/us-top.mjs');
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
const quote=(s,p,c,v,t='EQUITY')=>({symbol:s,shortName:s+' Synthetic Inc',regularMarketPrice:p,regularMarketChangePercent:c,regularMarketVolume:v,marketCap:5e10,quoteType:t,fullExchangeName:'NasdaqGS',regularMarketTime:1766400000});
const body=quotes=>JSON.stringify({finance:{result:[{id:'x',quotes}],error:null}});
async function harness(extra={}){
  const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
  const fetcher=async(url,opts)=>{const b=JSON.parse(opts.body);const v=b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false};return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
  const handler=mod.createHandler({fetcher});
  const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',GATE:{idFromName:()=>1,get:()=>gate},...extra};
  const send=async b=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'c'.repeat(64)},body:JSON.stringify(b)}),env);return {...(await r.clone().json()),http:r.status,text:await r.text()}};
  return {send,rows};
}
async function withFetch(fn,impl){const orig=globalThis.fetch;let calls=0;globalThis.fetch=async(...a)=>{calls++;return impl(...a)};try{await fn(()=>calls)}finally{globalThis.fetch=orig}}
test('두 목록을 합쳐 작은 행으로 주고, 신선한 동안은 다시 받지 않는다',async()=>{
  await withFetch(async calls=>{
    const {send}=await harness();
    const a=await send({action:'usTop'});assert.equal(a.http,200,a.text);assert.equal(a.status,'ok');
    assert.deepEqual(a.rows.map(r=>r.s).sort(),['AAA','BBB','QQQ']);assert.equal(a.rows.find(r=>r.s==='QQQ').t,'ETF');
    assert.ok(!('regularMarketPrice' in a.rows[0]));assert.equal(calls(),2);
    const b=await send({action:'usTop'});assert.equal(b.cached,true);assert.equal(calls(),2,'저장본이 신선하면 외부 조회 없음');
  },async url=>{assert.match(String(url),/^https:\/\/query1\.finance\.yahoo\.com\/v1\/finance\/screener\/predefined\/saved\?/);
    return new Response(String(url).includes('most_actives')?body([quote('AAA',10,1.5,9e6),quote('BBB',20,-2,5e6),quote('QQQ',500,0.4,3e7,'ETF')]):body([quote('AAA',10,1.5,9e6),{symbol:'<x>',quoteType:'EQUITY'}]),{status:200})});
});
test('형식이 바뀌거나 막히면 저장본이 없을 때 실패 사유만 준다',async()=>{
  await withFetch(async()=>{const {send}=await harness();const a=await send({action:'usTop'});assert.equal(a.http,200,a.text);assert.equal(a.status,'failed');assert.equal(a.reason,'HTTP_401')},async()=>new Response('{"finance":{"error":{"code":"Unauthorized"}}}',{status:401}));
  await withFetch(async()=>{const {send}=await harness();const a=await send({action:'usTop'});assert.equal(a.status,'failed');assert.equal(a.reason,'FORMAT')},async()=>new Response('{"something":"else"}',{status:200}));
});
test('저장본이 있으면 실패 때 오래된 표시와 함께 돌려준다',async()=>{
  const us=await import(US);const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v))};
  let t=Date.UTC(2026,11,22,15,0);const gateOp=op=>us.usTopGateOp(storage,op,t);
  const good=async()=>new Response(body([quote('AAA',10,1,1e6)]),{status:200}),bad=async()=>new Response('x',{status:503});
  const a=await us.createUsTop({gateOp,fetchImpl:good,now:()=>t}).read();assert.equal(a.status,'ok');assert.equal(a.cached,false);
  t+=10*60000;const b=await us.createUsTop({gateOp,fetchImpl:bad,now:()=>t}).read();assert.equal(b.status,'ok');assert.equal(b.stale,true);assert.equal(b.reason,'HTTP_503');assert.equal(b.rows[0].s,'AAA');
  t+=40*3600000;const c=await us.createUsTop({gateOp,fetchImpl:bad,now:()=>t}).read();assert.equal(c.status,'failed');
});
test('정규장 판정(뉴욕 시각)',async()=>{
  const us=await import(US);
  assert.equal(us.usSession(Date.UTC(2026,11,22,15,0)),'open');// 10:00 EST
  assert.equal(us.usSession(Date.UTC(2026,11,22,22,0)),'post');
  assert.equal(us.usSession(Date.UTC(2026,11,26,15,0)),'closed');// 토요일
  assert.equal(us.usSession(Date.UTC(2026,6,6,13,45)),'open');// 09:45 EDT
  assert.equal(us.usSession(Date.UTC(2027,0,1,15,0)),'closed');// 휴장일
  assert.equal(us.usSession(Date.UTC(2026,11,24,17,59)),'open');assert.equal(us.usSession(Date.UTC(2026,11,24,18,0)),'post');// 조기 폐장 13:00
  // 화면 달력과 서버 목록이 같은지: 3년치 평일을 모두 견준다.
  const C=require('../js/calendar-market-holidays.js'),cal=new Map([2026,2027,2028].flatMap(y=>C.list(y)).map(x=>[x.date,x.category]));
  for(let d=Date.UTC(2026,0,1);d<Date.UTC(2029,0,1);d+=864e5){const day=new Date(d).toISOString().slice(0,10),w=new Date(d).getUTCDay(),want=w===0||w===6||cal.get(day)==='holidayUS'?'closed':cal.get(day)==='earlyUS'?'post':'open';assert.equal(us.usSession(d+19*36e5),want,day)}
});
test('다른 키는 막고 허용 꺼짐이면 범위 밖',async()=>{
  const {send}=await harness();const r=await send({action:'usTop',list:'x'});assert.ok(r.http>=400);
  const off=await harness({MYINVEST_KRX_DISPLAY_ENABLED:'false'});const o=await off.send({action:'usTop'});assert.equal(o.http,403);assert.equal(o.code,'RELAY_SCOPE_BLOCKED');
});
test('받기 실패 뒤 10분 동안은 원천을 다시 부르지 않고 실패 사유만 준다',async()=>{
  await withFetch(async calls=>{
    const {send}=await harness();
    const a=await send({action:'usTop'});assert.equal(a.status,'failed');assert.equal(a.reason,'HTTP_429');assert.equal(calls(),6,'Yahoo 2 + 네이버 4');
    const b=await send({action:'usTop'});assert.equal(b.status,'failed');assert.equal(b.reason,'HTTP_429','쉬는 동안 같은 사유');assert.equal(calls(),6,'다시 부르지 않음');
  },async()=>new Response('{}',{status:429}));
});
test('Content-Length가 너무 크면 본문을 읽지 않는다',async()=>{
  const {createUsTop,US_TOP}=await import(US);
  let read=false;
  const store={s:null};const gateOp=async op=>op.op==='claim'?{ok:true,last:null}:{ok:true};
  const api=createUsTop({gateOp,fetchImpl:async()=>({status:200,headers:{get:k=>k==='content-length'?String(US_TOP.BYTES_MAX+1):null},body:{cancel:async()=>{}},text:async()=>{read=true;return ''}})});
  const r=await api.read();assert.equal(r.status,'failed');assert.equal(r.reason,'TOO_LARGE');assert.equal(read,false);
});
const nq=(s,o={})=>({symbolCode:s,stockName:s+' 합성',closePrice:'1,010.50',compareToPreviousPrice:{code:'2'},fluctuationsRatio:'1.05',accumulatedTradingVolume:'9,000,000',stockExchangeType:{nationCode:'USA',name:'NASDAQ'},currencyType:{code:'USD'},stockEndType:'stock',localTradedAt:'2026-12-22T10:00:00-05:00',...o});
test('네이버 목록 해석: 하락 방향·숫자 형식·나라·통화·거래량을 확인한다',async()=>{
  const {slimNaverRank}=await import(US),now=Date.UTC(2026,11,22,15,30);
  const rows=slimNaverRank(JSON.stringify({stocks:[nq('AAA'),nq('BBB',{compareToPreviousPrice:{code:'5'}}),nq('KRX',{stockExchangeType:{nationCode:'KOR'}}),nq('EUR',{currencyType:{code:'EUR'}}),nq('NOV',{accumulatedTradingVolume:null}),nq('NOP',{closePrice:'-'}),nq('x y'),nq('EEE',{stockEndType:'etf'})]}),now);
  assert.deepEqual(rows.map(r=>[r.s,r.p,r.c,r.v,r.av,r.mc,r.t]),[['AAA',1010.5,1.05,9e6,null,null,'EQ'],['BBB',1010.5,-1.05,9e6,null,null,'EQ'],['EEE',1010.5,1.05,9e6,null,null,'ETF']]);
  assert.equal(slimNaverRank('{"stocks":[]}',now),null);assert.equal(slimNaverRank('<html>',now),null);assert.equal(slimNaverRank('{"x":1}',now),null);
});
test('Yahoo 두 목록이 모두 실패할 때만 네이버로 바꾸고, 10분 동안 Yahoo를 쉬게 하며, 원천을 섞지 않는다',async()=>{
  const us=await import(US);const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v))};
  let t=Date.UTC(2026,11,22,15,0),yahoo='down',naver=true;const urls=[],gateOp=op=>us.usTopGateOp(storage,op,t);
  const fetchImpl=async url=>{urls.push(url);if(/yahoo/.test(url))return yahoo==='up'||yahoo==='one'&&url.includes('day_gainers')?new Response(body([quote('YYY',10,1,1e6)]),{status:200}):new Response('x',{status:429});
    return naver?new Response(JSON.stringify({stocks:[nq('NNN')]}),{status:200}):new Response('x',{status:500})};
  const read=()=>{urls.length=0;return us.createUsTop({gateOp,fetchImpl,now:()=>t}).read()};
  yahoo='one';const one=await read();assert.equal(one.src,'Y');assert.equal(urls.filter(u=>/naver/.test(u)).length,0,'한 목록이라도 있으면 네이버를 부르지 않음');
  t+=6*60000;yahoo='down';const a=await read();assert.equal(a.status,'ok');assert.equal(a.src,'N');assert.deepEqual(a.rows.map(r=>r.s),['NNN']);assert.equal(urls.filter(u=>/yahoo/.test(u)).length,2);assert.equal(urls.filter(u=>/api\.stock\.naver\.com/.test(u)).length,4);
  t+=6*60000;const b=await read();assert.equal(b.src,'N');assert.equal(urls.filter(u=>/yahoo/.test(u)).length,0,'10분 동안 Yahoo 쉼');
  t+=6*60000;yahoo='up';const c=await read();assert.equal(c.src,'Y');assert.deepEqual(c.rows.map(r=>r.s),['YYY']);
  t+=6*60000;yahoo='down';naver=false;const d=await read();assert.equal(d.stale,true);assert.equal(d.reason,'HTTP_429','사유는 Yahoo 기준');assert.equal(d.src,'Y');
});

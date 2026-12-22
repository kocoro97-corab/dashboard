// 서버 우선 공개 시세: 저장본 60초 재사용·외부 실패 때 저장본 대신 응답·예약 저장·묶음 읽기(합성 응답 + 실제 SQLite).
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createPublicSnap,quoteUrl,snapKey,warmWindow,WARM_SYMBOLS} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/public-snap.mjs';
import {createGateway} from '../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs';
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
const DJI=quoteUrl('^DJI'),body=p=>JSON.stringify({chart:{result:[{meta:{symbol:'^DJI',regularMarketPrice:p}}]}});
test('저장 대상은 Yahoo 1일 시세 주소만, 예약 시간대는 월 06시~토 07시(KST)',()=>{
 assert.equal(DJI,'https://query1.finance.yahoo.com/v8/finance/chart/%5EDJI?interval=1d&range=1d');assert.ok(snapKey(DJI));
 assert.ok(!snapKey('https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=1y'));assert.ok(!snapKey('https://news.google.com/rss'));
 assert.equal(warmWindow(Date.parse('2026-12-13T12:00:00Z')),false,'일요일');assert.equal(warmWindow(Date.parse('2026-12-14T03:00:00Z')),true);
 assert.equal(warmWindow(Date.parse('2026-12-19T00:00:00Z')),false,'토 09시');assert.ok(WARM_SYMBOLS.length<=18);
});
test('게이트웨이: 저장본이 60초 안이면 외부 조회 생략, 외부 502면 12시간 안의 저장본으로 대신',async()=>{
 let t=Date.parse('2026-12-14T03:00:00Z');const db=sqliteD1(),snap=createPublicSnap({db,now:()=>t});
 let upstream=200,price=40000;const calls=[];
 const fetcher=async(url,opts)=>{if(url===GAS){const b=JSON.parse(opts.body);return new Response(JSON.stringify(b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false}),{status:200,headers:{'Content-Type':'application/json'}})}
  calls.push(url);return new Response(upstream===200?body(price):'busy',{status:upstream})};
 const g=createGateway({upstream:GAS,expected},fetcher,{},null,[],null,snap);await g.verify();const tok='a'.repeat(64);
 const [a]=await g.publicBatch([DJI],tok);assert.equal(a.ok,true);assert.equal(calls.length,1);
 t+=30000;price=40100;const [b]=await g.publicBatch([DJI],tok);assert.equal(b.source,'snap');assert.equal(calls.length,1,'60초 안엔 외부 조회 안 함');assert.match(b.text,/40000/);
 t+=120000;upstream=502;const [c]=await g.publicBatch([DJI],tok);assert.equal(c.ok,true);assert.equal(c.stale,true);assert.equal(typeof c.receivedAt,'number');assert.equal(calls.length,2);
 t+=13*3600000;const [d]=await g.publicBatch([DJI],tok);assert.equal(d.ok,false);assert.equal(d.code,'RELAY_PUBLIC_FAILED');
 upstream=200;price=41000;const [e]=await g.publicBatch([DJI],tok);assert.match(e.text,/41000/);
 const s=await snap.snapshot([DJI,quoteUrl('^SOX')]);assert.equal(s.items.length,1);assert.match(s.items[0].text,/41000/);
 assert.equal((await snap.snapshot(['https://evil.example/'])).status,'invalid');
});
test('한 건 조회도 외부가 실패해 저장본을 준 때만 stale을 알린다',async()=>{
 let t=Date.parse('2026-12-14T03:00:00Z'),upstream=200;const db=sqliteD1(),snap=createPublicSnap({db,now:()=>t});
 const fetcher=async(url,opts)=>{if(url===GAS){const b=JSON.parse(opts.body);return new Response(JSON.stringify(b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false}),{status:200,headers:{'Content-Type':'application/json'}})}
  return new Response(upstream===200?body(1):'busy',{status:upstream})};
 const g=createGateway({upstream:GAS,expected},fetcher,{},null,[],null,snap);await g.verify();const one=async()=>{const info={};await g.public(DJI,'a'.repeat(64),info);return info.stale===true};
 assert.equal(await one(),false);t+=30000;assert.equal(await one(),false,'60초 안의 저장본은 새 값');t+=120000;upstream=503;assert.equal(await one(),true);
});
test('예약 저장: 기본 목록을 받고, 1분 안에 받은 건 건너뛰며, 실패는 기존 저장본을 지우지 않는다',async()=>{
 let t=Date.parse('2026-12-14T03:00:00Z');const db=sqliteD1(),snap=createPublicSnap({db,now:()=>t});let n=0,fail=false;
 const f=async url=>{n++;return new Response(fail?'x':JSON.stringify({chart:{result:[]}}),{status:fail?429:200})};
 const r=await snap.warm(f,t);assert.equal(r.ok,WARM_SYMBOLS.length);
 const r2=await snap.warm(f,t+1000);assert.equal(r2.skipped,WARM_SYMBOLS.length);assert.equal(n,WARM_SYMBOLS.length);
 t+=600000;fail=true;const r3=await snap.warm(f,t);assert.equal(r3.failed,WARM_SYMBOLS.length);assert.ok(await snap.fallback(quoteUrl('^KS11')));
 assert.equal((await snap.warm(f,Date.parse('2026-12-13T12:00:00Z'))).status,'closed');
});

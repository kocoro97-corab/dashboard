// 서버 우선 공개 시세: 저장본 60초 재사용·외부 실패 때 저장본 대신 응답·예약 저장·묶음 읽기(합성 응답 + 실제 SQLite).
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createPublicSnap,quoteUrl,snapKey,warmWindow,restingSince,WARM_SYMBOLS} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/public-snap.mjs';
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
 let t=Date.parse('2026-12-15T03:00:00Z');const db=sqliteD1(),snap=createPublicSnap({db,now:()=>t});let n=0,fail=false;
 const f=async url=>{n++;return new Response(fail?'x':JSON.stringify({chart:{result:[]}}),{status:fail?429:200})};
 const r=await snap.warm(f,t);assert.equal(r.ok,WARM_SYMBOLS.length);
 const r2=await snap.warm(f,t+1000);assert.equal(r2.skipped,WARM_SYMBOLS.length);assert.equal(n,WARM_SYMBOLS.length);
 t+=600000;fail=true;const r3=await snap.warm(f,t);assert.equal(r3.failed,WARM_SYMBOLS.length);assert.ok(await snap.fallback(quoteUrl('^KS11')));
 assert.equal((await snap.warm(f,Date.parse('2026-12-13T12:00:00Z'))).status,'closed');
});
// ---- 쉬는 시장 ----
const kst=s=>Date.parse(s+':00+09:00'),KR2=['^KS11','^KQ11'],US6=['^GSPC','^IXIC','^DJI','^SOX','^NDX','^RUT'],OWN=['^VIX','^TNX','^IRX'];
function warmer(start){
 const c={t:kst(start),asked:[],fail:false},db=sqliteD1();c.snap=createPublicSnap({db,now:()=>c.t});
 c.run=async when=>{c.t=kst(when);c.asked=[];const r=await c.snap.warm(async u=>{c.asked.push(decodeURIComponent(u.split('/').pop().split('?')[0]));return new Response(body(1),{status:c.fail?502:200})},c.t);return r};
 c.missing=()=>WARM_SYMBOLS.filter(s=>!c.asked.includes(s)).sort();c.has=async s=>(await c.snap.snapshot([quoteUrl(s)])).items.length===1;return c;
}
test('국내 휴장일: 코스피·코스닥은 마감 자료를 다시 묻지 않고, 미국·환율·선물은 그대로 묻는다',async()=>{
 const c=warmer('2026-12-30T23:55');await c.run('2026-12-30T23:55');assert.equal(c.asked.length,WARM_SYMBOLS.length,'거래일에는 모두');
 const r=await c.run('2026-12-31T10:00');assert.deepEqual(c.missing(),[...KR2].sort());assert.equal(r.resting,2);
 await c.run('2026-12-31T23:40');assert.deepEqual(c.missing(),[...KR2].sort());
 assert.equal(await c.has('^KS11'),true,'12시간이 지나도 마감 자료는 첫 화면에 준다');assert.ok(await c.snap.fallback(quoteUrl('^KQ11')));
});
test('한국과 미국이 함께 쉬는 날: 지수는 쉬고 변동성 지수·금리·환율·선물은 묻는다. 거래일이 되면 모두 다시 묻는다',async()=>{
 const c=warmer('2027-01-01T13:55');await c.run('2027-01-01T13:55');assert.equal(c.asked.length,WARM_SYMBOLS.length,'마감 자료가 없으면 한 번은 받는다');
 await c.run('2027-01-01T14:30');assert.deepEqual(c.missing(),[...KR2,...US6].sort(),'뉴욕도 1월 1일');
 await c.run('2027-01-02T06:30');assert.deepEqual(c.missing(),[...KR2,...US6].sort());
 await c.run('2027-01-04T06:00');assert.deepEqual(c.missing(),[...US6].sort(),'한국은 거래일, 뉴욕은 일요일(변동성 지수·금리는 금요일 낮에 받은 값이라 한 번 더)');
 await c.run('2027-01-04T09:30');assert.ok(KR2.every(s=>c.asked.includes(s)),'10시 개장인 거래일도 평소처럼');assert.deepEqual(c.missing(),[...US6,...OWN].sort());
 await c.run('2027-01-04T14:30');assert.equal(c.asked.length,WARM_SYMBOLS.length);
});
test('장중에 받은 값은 마감 자료로 쓰지 않는다: 쉬는 날에 한 번 받고, 실패하면 다시 묻는다',async()=>{
 const c=warmer('2026-12-30T14:00');await c.run('2026-12-30T14:00');
 c.t=kst('2026-12-31T09:00');assert.equal(await c.has('^KS11'),false);assert.equal(await c.snap.fallback(quoteUrl('^KS11')),null);
 c.fail=true;await c.run('2026-12-31T09:00');assert.ok(c.asked.includes('^KS11'));await c.run('2026-12-31T09:05');assert.ok(c.asked.includes('^KS11'),'못 받았으면 다시');
 c.fail=false;await c.run('2026-12-31T09:10');await c.run('2026-12-31T09:15');assert.deepEqual(c.missing(),[...KR2].sort());
});
test('거래일과 늘 묻는 값은 12시간이 지나면 저장본을 쓰지 않는다',async()=>{
 const c=warmer('2026-12-31T00:30');await c.run('2026-12-31T00:30');c.t=kst('2026-12-31T13:30');
 assert.equal(await c.has('KRW=X'),false);assert.equal(await c.has('^GSPC'),false,'미국은 거래일');assert.equal(await c.snap.fallback(quoteUrl('NQ=F')),null);assert.equal(await c.has('^KS11'),true);
 c.t=kst('2027-01-04T10:00');assert.equal(await c.has('^KS11'),false,'거래일이 되면 지난 마감 자료를 주지 않는다');
});
test('쉬는 날 판단은 화면과 같고, 달력에 없는 평일은 여는 날로 본다',async()=>{
 const {createRequire}=await import('node:module'),q=createRequire(import.meta.url);globalThis.__MYINVEST_TEST_NO_AUTOSTART=true;
 globalThis.MYInvestMarketHolidays=q('../js/calendar-market-holidays.js');q('../js/kr-completed-session-calendar-v1.js');q('../js/krx-saved-close-panel.js');globalThis.MYInvestUsTopV1=q('../js/us-top-v1.js');
 const R=q('../js/market-rest-v1.js');let rested=0;
 for(let t=kst('2026-12-07T00:30');t<kst('2028-01-01T00:00');t+=5*3600000)for(const [m,s] of [['KR','^KS11'],['US','^GSPC']]){const want=R.off(m,t)?R.lastDay(m,t):null;if(want)rested++;assert.equal(restingSince(quoteUrl(s),t),want,m+' '+new Date(t).toISOString())}
 assert.ok(rested>500);
 assert.equal(restingSince(quoteUrl('^KS11'),kst('2028-01-03T10:00')),null);assert.equal(restingSince(quoteUrl('^GSPC'),kst('2029-07-04T23:00')),null);
 for(const s of ['KRW=X','GC=F','NQ=F','DX-Y.NYB'])assert.equal(restingSince(quoteUrl(s),kst('2027-01-02T12:00')),null,s);
 assert.equal(restingSince(quoteUrl('^VIX'),kst('2027-01-01T20:00')),null,'평일 휴장일의 변동성 지수는 묻는다');assert.equal(restingSince(quoteUrl('^VIX'),kst('2027-01-03T12:00')),'2027-01-01');
});
test('보통 주말: 토요일 07시 전에 받은 미국 지수도 본문의 시각이 마감 뒤면 첫 화면·실패 대신·AI 요약에 쓴다',async()=>{
 const {gatherMarket}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/ai-market-brief.mjs');
 const quote=(s,seen,price=610)=>JSON.stringify({chart:{result:[{meta:{symbol:s,regularMarketTime:kst(seen)/1000,regularMarketPrice:price,chartPreviousClose:600}}]}});
 const at=async(saved,seen,when,s='^GSPC')=>{let t=kst(saved);const db=sqliteD1(),snap=createPublicSnap({db,now:()=>t}),u=quoteUrl(s);await snap.put(u,typeof seen==='string'&&seen[0]==='2'?quote(s,seen):seen);t=kst(when);
  const shown=(await snap.snapshot([u])).items.length===1,spare=!!await snap.fallback(u);assert.equal(shown,spare);return shown};
 for(const when of ['2027-01-09T18:56','2027-01-10T20:00','2027-01-11T05:59'])assert.equal(await at('2027-01-09T06:55','2027-01-09T06:00',when),true,when);
 assert.equal(await at('2027-01-09T06:45','2027-01-09T06:00','2027-01-10T12:00'),true,'마감 45분 뒤부터');assert.equal(await at('2027-01-09T06:44','2027-01-09T06:00','2027-01-10T12:00'),false);
 assert.equal(await at('2027-01-09T06:55','2027-01-09T05:59','2027-01-10T12:00'),false,'장중 값');assert.equal(await at('2027-01-09T06:55','2027-01-09T05:59','2027-01-10T12:00','^TNX'),true,'금리는 15:59가 마지막');
 assert.equal(await at('2027-01-09T06:55','2027-01-08T06:00','2027-01-10T12:00'),false,'전날 마감 값');assert.equal(await at('2027-01-08T06:55','2027-01-08T06:00','2027-01-10T12:00'),false,'전날 저장본');
 assert.equal(await at('2027-01-09T06:55','2027-01-09T07:30','2027-01-10T12:00'),false,'받은 때보다 뒤의 시각');for(const bad of ['{깨짐','{}','null'])assert.equal(await at('2027-01-09T06:55',bad,'2027-01-10T12:00'),false,bad);
 assert.equal(await at('2027-01-09T06:55','2027-01-09T06:00','2027-01-10T12:00','NQ=F'),false,'해외 선물·환율은 그대로 12시간');
 assert.equal(await at('2027-01-09T06:55','2027-01-09T06:00','2027-01-11T14:01'),false,'뉴욕 월요일이 되면 쓰지 않는다');
 assert.equal(await at('2027-11-27T04:55','2027-11-27T03:00','2027-11-28T12:00'),true,'일찍 닫는 날(13시)');
 // AI 요약도 같은 저장본을 읽는다. 값마다 제 기준 시각이 적힌다.
 let t=kst('2027-01-09T06:55');const db=sqliteD1(),snap=createPublicSnap({db,now:()=>t});await snap.put(quoteUrl('^GSPC'),quote('^GSPC','2027-01-09T06:00'));await snap.put(quoteUrl('KRW=X'),quote('KRW=X','2027-01-09T06:50',1300));t=kst('2027-01-10T20:00');
 const g=await gatherMarket({db,now:()=>t,readNews:async()=>null}),text=JSON.stringify(g);assert.equal(g.counts.indices,1);assert.match(text,/610/);assert.match(text,/0?1[-./월 ]+0?9[^"]{0,8}06:00 기준/);assert.doesNotMatch(text,/1,?300/);
});
test('보통 주말의 저장본 판정(뉴욕 20시 전에 받은 것)은 화면과 같다',async()=>{
 const {createRequire}=await import('node:module'),q=createRequire(import.meta.url),{closingCopy}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/public-snap.mjs');globalThis.__MYINVEST_TEST_NO_AUTOSTART=true;
 globalThis.MYInvestMarketHolidays=q('../js/calendar-market-holidays.js');q('../js/kr-completed-session-calendar-v1.js');q('../js/krx-saved-close-panel.js');globalThis.MYInvestUsTopV1=q('../js/us-top-v1.js');const R=q('../js/market-rest-v1.js');let yes=0,no=0;
 for(const s of ['^GSPC','^VIX','^TNX'])for(const day of ['2027-01-09','2027-03-13','2027-03-20','2027-07-03','2027-11-27'])for(let h=3.5;h<9;h+=.25)for(const back of [0,15,45,46,60,75,120,1440]){
  const saved=kst(day+'T00:00')+h*3600000,seen=saved-back*60000,at=kst(day+'T00:00')+36*3600000,u=quoteUrl(s),text=JSON.stringify({chart:{result:[{meta:{symbol:s,regularMarketTime:seen/1000,regularMarketPrice:1,chartPreviousClose:1}}]}});
  let now=saved;const r=R.create({now:()=>now,store:null});r.url.put(u,text);now=at;const want=r.url.held(u),got=closingCopy(u,saved,at,text);if(want)yes++;else no++;assert.equal(got,want,s+' '+new Date(saved).toISOString()+' -'+back)}
 assert.ok(yes>50&&no>50,yes+' '+no);
});

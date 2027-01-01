'use strict';
// 개발 중계: krxStockDaily 저장 뒤 일봉 보관으로 옮기고, krxLeaders·krxStockSeries로 읽기. 합성 KRX·실제 SQLite.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const MOD=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
test('krxStockDaily → 일봉 보관 → krxLeaders·krxStockSeries, 과거 채우기는 응답 뒤에',async()=>{
  const {fakeKrx}=await import('./krx-stock-daily-read.test.mjs');const {sqliteD1}=await import('./helpers/sqlite-d1.mjs');
  const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
  const fetcher=async(url,opts)=>{const b=JSON.parse(opts.body);const v=b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false};return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
  const handler=mod.createHandler({fetcher}),db=sqliteD1(),k=fakeKrx({count:350}),orig=globalThis.fetch;globalThis.fetch=k.f;
  const pending=[];const ctx={waitUntil:p=>pending.push(p)};const settle=async()=>{while(pending.length)await pending.shift()};
  try{
    const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',KRX_API_KEY:'SYNTHETIC',MARKET_D1:db,GATE:{idFromName:()=>1,get:()=>gate}};
    const send=async body=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'b'.repeat(64)},body:JSON.stringify(body)}),env,ctx);return {status:r.status,...(await r.json())}};
    const empty=await send({action:'krxLeaders',minValue:0});assert.equal(empty.success,true);assert.equal(empty.rows.length,0);assert.equal(empty.storedDays,0);
    await settle();// 과거 채우기 하루치(최신 공개일)
    const d=await send({action:'krxStockDaily',top:3});assert.equal(d.success,true);await settle();
    const l=await send({action:'krxLeaders',minValue:0,top:5});
    assert.equal(l.status,200,JSON.stringify(l));assert.equal(l.success,true);assert.equal(l.rows.length,5);assert.equal(l.fields[10],'new20');assert.ok(l.storedDays>=1);
    await settle();const l2=await send({action:'krxLeaders',minValue:0,top:1});await settle();assert.ok(l2.storedDays>=2,'요청마다 과거 하루씩 채움: '+l2.storedDays);
    const s=await send({action:'krxStockSeries',codes:[l.rows[0][0]],days:5});assert.equal(s.success,true);assert.ok(s.series[l.rows[0][0]].length>=1);
    const b=await send({action:'krxBackfillStatus'});assert.equal(b.success,true,JSON.stringify(b));assert.ok(b.storedDays>=2);assert.equal(b.rowUnit,'d1-writes');
    assert.equal(b.etf.keepDays,250);assert.equal(b.etf.days,0);assert.deepEqual(b.etf.skipped,[]);assert.ok(Number.isSafeInteger(b.calls.krx)&&b.calls.krx>=2);assert.deepEqual(b.runs,{});
    assert.ok(!JSON.stringify(b).includes('SYNTHETIC'),'키 값은 돌려주지 않음');
    for(const body of [{action:'krxLeaders',filter:'x'},{action:'krxLeaders',extra:1},{action:'krxStockSeries'},{action:'krxStockSeries',codes:['bad']}]){const r=await send(body);assert.ok(r.status>=400,JSON.stringify(body))}
  }finally{globalThis.fetch=orig}
});

async function setup({session=true,owner=false}={}){
  const {sqliteD1}=await import('./helpers/sqlite-d1.mjs');const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
  const asked=[];const fetcher=async(url,opts)=>{const b=JSON.parse(opts.body);asked.push(b.action);const v=b.action==='appVersion'?{success:true,...expected}:session?{success:true,mustChangePassword:false,...(owner?{isAdmin:true}:{})}:{success:false,error:'로그인이 필요합니다'};return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
  const handler=mod.createHandler({fetcher}),db=sqliteD1();
  const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',KRX_API_KEY:'SYNTHETIC',MARKET_D1:db,GATE:{idFromName:()=>1,get:()=>gate}};
  const send=async(body,e=env)=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'b'.repeat(64)},body:JSON.stringify(body)}),e,{waitUntil:()=>{}});return {status:r.status,...(await r.json())}};
  return {send,db,env,asked};
}
test('관심 종목·매매일 고정·장중 흐름 읽기, 허용 키만',async()=>{
  const {send,db}=await setup();
  assert.deepEqual((await send({action:'krxWatch',codes:['005930','000660']})).codes,['000660','005930']);
  assert.deepEqual((await send({action:'krxWatch'})).codes,['000660','005930']);
  assert.equal((await send({action:'krxIntradayPin',day:'2026-12-14',codes:['005930']})).success,true);
  assert.equal((await send({action:'krxIntraday',codes:['005930']})).code,'KRX_EMPTY');
  db.raw.prepare("INSERT INTO krx_tick_v1 VALUES ('2026-12-14','005930','0905',70000,1.2,1000,10)").run();db.raw.prepare("INSERT INTO krx_tick_day_v1 VALUES ('2026-12-14',1)").run();
  const s=await send({action:'krxIntraday',codes:['005930']});assert.equal(s.day,'2026-12-14');assert.deepEqual(s.series['005930'][0],['0905',70000,1.2,1000,10]);
  const top=await send({action:'krxIntradayTop',top:20});assert.equal(top.t,'0905');assert.deepEqual(top.rows[0],['005930',70000,1.2,1000,10]);
  for(const body of [{action:'krxIntradayTop',top:0},{action:'krxIntradayTop',top:20,codes:['005930']}]){const r=await send(body);assert.ok(r.status>=400,JSON.stringify(body))}
  for(const body of [{action:'krxWatch',codes:Array(51).fill(0).map((_,i)=>String(100000+i))},{action:'krxIntraday'},{action:'krxIntradayPin',day:'2026-12-14'},{action:'krxIntraday',codes:['005930'],extra:1}]){const r=await send(body);assert.ok(r.status>=400,JSON.stringify(body).slice(0,80))}
});
test('미국 일봉을 저장할 종목 보내기: 주인만, 코드만 받고 표에 들어간 개수만 돌려주며, 로그인과 모양을 확인한다',async()=>{
  const {send,db,env}=await setup({owner:true});
  assert.deepEqual(await send({action:'usWatch',codes:['AAPL','MSFT']}).then(({status,success,count,codes})=>({status,success,count,codes})),{status:200,success:true,count:2,codes:undefined});
  const r=await send({action:'usWatch',codes:['NVDA']});assert.equal(r.count,1);assert.ok(!JSON.stringify(r).includes('AAPL'),'먼저 보낸 종목을 알려 주지 않는다');
  assert.deepEqual(db.raw.prepare('SELECT code FROM us_daily_v1 ORDER BY code').all().map(x=>x.code),['AAPL','MSFT','NVDA']);
  for(const body of [{action:'usWatch'},{action:'usWatch',codes:['005930']},{action:'usWatch',codes:'AAPL'},{action:'usWatch',codes:['AAPL'],qty:1}]){const x=await send(body);assert.equal(x.status,400,JSON.stringify(body))}
  const out=await setup({session:false}),no=await out.send({action:'usWatch',codes:['AAPL']});assert.equal(no.status,401);assert.throws(()=>out.db.raw.prepare('SELECT 1 FROM us_daily_v1').all(),'로그인하지 않으면 아무것도 쓰지 않는다');
  const other=await setup(),r2=await other.send({action:'usWatch',codes:['AAPL']});assert.deepEqual([r2.status,r2.success,r2.reason,r2.count],['failed',true,'OWNER_ONLY',undefined]);assert.throws(()=>other.db.raw.prepare('SELECT 1 FROM us_daily_v1').all(),'다른 로그인 계정도 쓰지 못한다');
  const az='ABCDEFGHIJKLMNOPQRSTUVWXYZ',add=db.raw.prepare('INSERT INTO us_daily_v1 (code,until) VALUES (?,?)');for(let i=0;i<297;i++)add.run('Q'+az[i/26|0]+az[i%26],Date.now()+9e9);
  assert.equal((await send({action:'usWatch',codes:['AAPL','AMD']})).count,1,'표가 차서 못 들어간 것은 세지 않는다');db.raw.exec("DELETE FROM us_daily_v1 WHERE code LIKE 'Q__'");
  const off=await send({action:'usWatch',codes:['AMD']},{...env,MYINVEST_KRX_DISPLAY_ENABLED:'false'});assert.ok(off.status>=400);assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM us_daily_v1').get().n,3);
});
test('주인 확인: 로그인 확인 한 번으로 함께 끝나고, 로그아웃하면 둘 다 바로 막힌다. 다른 계정은 로그인만 확인된다',async()=>{
  const me=await setup({owner:true}),n=()=>me.asked.filter(x=>x==='sessionInfo').length;
  assert.equal((await me.send({action:'krxLeaders',minValue:0})).success,true);assert.equal(n(),1);assert.equal((await me.send({action:'usWatch',codes:['AAPL']})).count,1);assert.equal(n(),1,'GAS에 다시 묻지 않는다');
  await me.send({action:'logout'});for(const b of [{action:'usWatch',codes:['MSFT']},{action:'krxLeaders',minValue:0}])assert.equal((await me.send(b)).status,401,b.action);
  const b=await setup({owner:true});await b.send({action:'usWatch',codes:['AAPL']});await b.send({action:'krxLeaders',minValue:0});assert.equal(b.asked.filter(x=>x==='sessionInfo').length,1,'순서가 반대여도 한 번');
  const o=await setup();await o.send({action:'krxLeaders',minValue:0});assert.equal((await o.send({action:'usWatch',codes:['AAPL']})).reason,'OWNER_ONLY','로그인 확인이 주인 확인을 대신하지 않는다');
});
test('테마 요약은 오늘 것만 저장, 추이는 날짜별 상위',async()=>{
  const {send}=await setup();const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  const th=(no,value)=>({no,name:'테마'+no,rate:2.5,value,leader:'005930',leaderName:'예시',leaderValue:Math.floor(value/2),members:5});
  assert.equal((await send({action:'krxThemeSave',day:today,themes:[th('1',3e11),th('2',5e11)]})).saved,2);
  const r=await send({action:'krxThemes',top:1});assert.deepEqual(r.days,[today]);assert.equal(r.rows.length,1);assert.equal(r.rows[0][1],'2');
  for(const body of [{action:'krxThemeSave',day:'2020-01-01',themes:[th('1',1)]},{action:'krxThemeSave',day:today,themes:[{...th('1',1),value:-1}]},{action:'krxThemes',days:999}]){const x=await send(body);assert.ok(x.status>=400,JSON.stringify(body).slice(0,80))}
});
test('복기 읽기: 로그인한 사람만, 정해진 값만 받고 쓰지 않는다',async()=>{
  const {send}=await setup();
  const r=await send({action:'leaderReview',market:'KR',days:5});assert.equal(r.success,true);assert.deepEqual([r.days,r.picks,r.grades,r.market],[[],[],[],'KR']);assert.ok(r.pickFields.includes('hit')&&!r.pickFields.includes('points'));
  for(const body of [{action:'leaderReview',market:'JP'},{action:'leaderReview',days:99},{action:'leaderReview',before:'x'},{action:'leaderReview',save:1}]){const x=await send(body);assert.ok(x.status>=400,JSON.stringify(body))}
});
test('예약 실행: 장중엔 5분 흐름, 장외엔 과거 일봉 하루치, 표시 허용 꺼지면 보류',async()=>{
  const {runStockStore}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs');
  const {sqliteD1}=await import('./helpers/sqlite-d1.mjs');const {fakeKrx}=await import('./krx-stock-daily-read.test.mjs');
  const db=sqliteD1(),env={MYINVEST_KRX_DISPLAY_ENABLED:'true',MARKET_D1:db,KRX_API_KEY:'SYNTHETIC'},k=fakeKrx({count:350});
  const ev=s=>({cron:'*/5 * * * *',scheduledTime:Date.parse(s)});
  const off=await runStockStore(ev('2026-12-14T20:00:00+09:00'),env,{now:()=>Date.parse('2026-12-14T20:00:00+09:00'),fetchImpl:k.f});
  assert.equal(off.status,'backfill');assert.equal(off.day,'2026-12-11');
  const watched=[];const naver=async url=>{const codes=url.split('/').pop().split(',');watched.push(...codes);return new Response(JSON.stringify({datas:codes.map(c=>({itemCode:c,closePrice:'1000',fluctuationsRatio:'1',accumulatedTradingValue:'10',localTradedAt:'2026-12-15T10:00:00+09:00'}))}),{status:200,headers:{'content-type':'application/json'}})};
  const on=await runStockStore(ev('2026-12-15T10:00:00+09:00'),env,{now:()=>Date.parse('2026-12-15T10:00:00+09:00'),fetchImpl:naver});
  assert.equal(on.status,'ok');assert.equal(on.count,100,'전일 거래대금 상위 100');
  assert.equal((await runStockStore(ev('2026-12-15T10:00:00+09:00'),{...env,MYINVEST_KRX_DISPLAY_ENABLED:'false'})).status,'held');
  assert.equal((await runStockStore({cron:'0 * * * *',scheduledTime:1},env)).status,'held');
});
test('평일 휴장일: 장중 수집과 알림만 쉬고, 그 밖의 시각에는 일봉·ETF 채우기가 그대로 돈다',async()=>{
  const {runStockStore}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs');
  const {sqliteD1}=await import('./helpers/sqlite-d1.mjs');const {fakeKrx}=await import('./krx-stock-daily-read.test.mjs');
  const db=sqliteD1(),env={MYINVEST_KRX_DISPLAY_ENABLED:'true',MARKET_D1:db,KRX_API_KEY:'SYNTHETIC'},k=fakeKrx({count:350}),asked=[];
  const go=s=>{const t=Date.parse(s+':00+09:00');return runStockStore({cron:'*/5 * * * *',scheduledTime:t},env,{now:()=>t,fetchImpl:async(u,o)=>{asked.push(String(u));return k.f(u,o)}})};
  const day=await go('2027-01-01T10:00');assert.equal(day.status,'holiday');assert.equal(day.day,'2027-01-01');assert.equal(day.alerts,undefined);assert.equal(asked.length,0,'휴장일 낮에는 밖으로 묻지 않는다');
  assert.equal(JSON.parse(db.raw.prepare("SELECT v FROM krx_run_v1 WHERE k='store'").get().v).status,'holiday','실행 기록은 남는다');
  const early=await go('2027-01-01T08:00');assert.match(early.status,/backfill/);assert.ok(asked.length>0);const n=asked.length;
  const late=await go('2027-01-01T16:00');assert.match(late.status,/backfill/);assert.ok(asked.length>n);
});
test('조회처 일봉 저장·기간 분석 미리보기: 세션 필요, 허용 키만, KRX 표시가 꺼지면 차단',async()=>{
  const {send,env}=await setup();
  const d=new Date(Date.now()+9*3600000-7*86400000);while([0,6].includes(d.getUTCDay()))d.setUTCDate(d.getUTCDate()-1);
  const day=d.toISOString().slice(0,10);
  const ok=await send({action:'dailyBarSave',items:[{code:'005930',src:'N',bars:[[day,null,null,null,70000,null]]}]});assert.equal(ok.success,true,JSON.stringify(ok));assert.equal(ok.saved,1);
  const s=await send({action:'krxStockSeries',codes:['005930'],days:20});assert.equal(s.success,true,JSON.stringify(s));assert.deepEqual(s.series['005930'][0].slice(4),[70000,null,null,'N']);
  const key='sector-preview:v1:["KR","theme","5d"]',wire=JSON.stringify({body:'{}',hash:'a'.repeat(64)});
  assert.equal((await send({action:'sectorPreviewSave',key,wire,received:Date.now()-1000})).success,true);
  assert.equal((await send({action:'sectorPreviewRead',key})).wire,wire);
  for(const body of [{action:'dailyBarSave',items:[]},{action:'dailyBarSave',items:[{code:'005930',src:'Z',bars:[[day,null,null,null,1,null]]}]},{action:'dailyBarSave',items:[{code:'005930',src:'N',bars:[[day,null,null,null,1,null]]}],extra:1},
    {action:'sectorPreviewSave',key:'x',wire,received:1},{action:'sectorPreviewRead'},{action:'sectorPreviewRead',key,extra:1}]){const r=await send(body);assert.ok(r.status>=400,JSON.stringify(body))}
  const off=await send({action:'sectorPreviewRead',key},{...env,MYINVEST_KRX_DISPLAY_ENABLED:'false'});assert.equal(off.status,403);
});
test('주말 예약 실행: 일요일에도 과거 일봉을 채우고, 안 나온 날은 2시간 미루며 실행 기록을 남긴다',async()=>{
  const {runStockStore}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs');
  const {sqliteD1}=await import('./helpers/sqlite-d1.mjs');const {fakeKrx}=await import('./krx-stock-daily-read.test.mjs');
  const ev=s=>({cron:'*/5 * * * *',scheduledTime:Date.parse(s)});
  // 12-20(일) 정오: 예전에는 금요일(12-18)을 '공개 전'으로 보고 매번 멈췄다.
  {const db=sqliteD1(),env={MYINVEST_KRX_DISPLAY_ENABLED:'true',MARKET_D1:db,KRX_API_KEY:'SYNTHETIC'},k=fakeKrx({count:350});
   const t='2026-12-20T12:00:00+09:00',r=await runStockStore(ev(t),env,{now:()=>Date.parse(t),fetchImpl:k.f});
   assert.equal(r.status,'backfill');assert.equal(r.day,'2026-12-18');
   const t2='2026-12-20T12:05:00+09:00',r2=await runStockStore(ev(t2),env,{now:()=>Date.parse(t2),fetchImpl:k.f});
   assert.equal(r2.day,'2026-12-17','다음 실행은 더 앞 날');
   const run=db.raw.prepare("SELECT v,at,ok_at FROM krx_run_v1 WHERE k='store'").get();
   assert.equal(JSON.parse(run.v).status,'backfill');assert.ok(run.ok_at>0);}
  // 12-19(토) 09시: 금요일 자료가 아직 비어 있으면(다음 영업일 10시 전) 미루고 목요일을 채운다.
  {const db=sqliteD1(),env={MYINVEST_KRX_DISPLAY_ENABLED:'true',MARKET_D1:db,KRX_API_KEY:'SYNTHETIC'},k=fakeKrx({count:350,empty:new Set(['20261218'])});
   const t='2026-12-19T09:00:00+09:00',r=await runStockStore(ev(t),env,{now:()=>Date.parse(t),fetchImpl:k.f});
   assert.equal(r.status,'backfill');assert.equal(r.day,'2026-12-17');
   assert.equal(db.raw.prepare("SELECT v FROM krx_run_v1 WHERE k='pending'").get().v,'2026-12-18');
   const before=k.calls.filter(c=>c.day==='20261218').length;
   const t2='2026-12-19T09:05:00+09:00',r2=await runStockStore(ev(t2),env,{now:()=>Date.parse(t2),fetchImpl:k.f});
   assert.equal(r2.day,'2026-12-16');assert.equal(k.calls.filter(c=>c.day==='20261218').length,before,'2시간 안에는 다시 묻지 않음');
   const ok=db.raw.prepare("SELECT ok_at FROM krx_run_v1 WHERE k='store'").get().ok_at;assert.equal(ok,Date.parse(t2),'성공 시각 갱신');}
});
test('주도주 변화 읽기: 저장본만 돌려주고 다른 키는 거절한다',async()=>{
  const {send,db}=await setup();
  const none=await send({action:'krxLeaderChange'});assert.equal(none.success,true);assert.equal(none.day,null);assert.deepEqual(none.items,[]);
  const put=db.raw.prepare('INSERT INTO krx_lead_v1 VALUES (?,?,?,?)');put.run('2026-12-21','5d',250,'[["000010","가"]]');put.run('2026-12-22','5d',250,'[["000020","나"]]');
  const r=await send({action:'krxLeaderChange'});assert.equal(r.day,'2026-12-22');assert.deepEqual(r.items,[{period:'5d',prev:'2026-12-21',count:1,steady:true,in:[['000020','나']],out:[['000010','가']]}]);
  assert.ok((await send({action:'krxLeaderChange',top:5})).status>=400);
});

test('주도주 재료 조회: lead는 true만 받고, 종목 없이도 묻되 그 밖의 값은 거절한다',async()=>{
  const {send,db}=await setup();assert.equal((await send({action:'krxDayTop'})).code,'KRX_EMPTY');
  db.raw.prepare("INSERT INTO krx_tick_v1 VALUES ('2026-12-14','005930','0905',70000,1.2,1000,10)").run();db.raw.prepare("INSERT INTO krx_tick_day_v1 VALUES ('2026-12-14',1)").run();
  const plain=await send({action:'krxDayTop'}),lead=await send({action:'krxDayTop',lead:true});assert.equal(plain.success,true,JSON.stringify(plain));assert.equal(lead.success,true,JSON.stringify(lead));
  assert.notDeepEqual(lead.fields,plain.fields,'20일 고점 재료가 더 온다');for(const f of plain.fields)assert.ok(lead.fields.includes(f),f);
  for(const v of [false,1,'true',null]){const r=await send({action:'krxDayTop',lead:v});assert.ok(r.status>=400,JSON.stringify(v))}
});

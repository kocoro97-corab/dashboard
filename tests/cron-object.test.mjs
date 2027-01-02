// 5분 예약 실행을 별도 객체에서 돌리기: 같은 시각은 한 번만, 객체가 못 맡으면 예전처럼 직접, 시간 초과는 다시 돌리지 않음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {chartText} from './helpers/us-daily-fixture.mjs';
import entry,{RelayGate} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs';
import {RelayGate as Old} from '../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs';
const AT=Date.parse('2026-12-31T00:00:00Z'),CRON='*/5 * * * *';// 목 09:00 KST(휴장일), 뉴욕 수 19:00
function world({Gate=RelayGate,wrap=(n,f)=>f}={}){
 const w={calls:[],actors:new Map(),db:sqliteD1(),hosts:[],logs:[]};
 const store=()=>{const m=new Map(),s={m,get:async k=>structuredClone(m.get(k)),put:async(k,v)=>{m.set(k,structuredClone(v))},delete:async k=>m.delete(k),transaction:async f=>f(s)};return s};
 w.env={MYINVEST_KRX_DISPLAY_ENABLED:'true',MARKET_D1:w.db,GATE:{idFromName:n=>n,get:(n,o)=>{
  if(!w.actors.has(n)){const storage=store();w.actors.set(n,{storage,actor:new Gate({storage},w.env)})}
  const run=async(u,i)=>w.actors.get(n).actor.fetch(new Request(u,i));
  return {fetch:async(u,i)=>{w.calls.push([n,new URL(u).pathname,o?.locationHint,i?.body]);return wrap(n,run)(u,i)}}}}};
 w.warm=()=>w.hosts.filter(u=>u.includes('range=1d')).length;
 w.tick=async(at=AT,env=w.env,event={cron:CRON,scheduledTime:at})=>{
  const f=globalThis.fetch,d=Date.now,l=console.log;Date.now=()=>at;console.log=x=>w.logs.push(JSON.parse(x));
  globalThis.fetch=async u=>{w.hosts.push(String(u));const m=/chart\/([A-Z]+)\?interval=1d&range=1y/.exec(String(u));return new Response(m?chartText(m[1],'2026-12-30'):'{"chart":{"result":[]}}',{status:200})};
  try{return await entry.scheduled(event,env,{waitUntil(){}})}finally{globalThis.fetch=f;Date.now=d;console.log=l}};
 return w;
}
test('본일은 cron-v1 객체가 한 번만 한다. 같은 시각을 다시 부르면 건너뛴다',async()=>{
 const w=world(),r=await w.tick();
 assert.deepEqual(Object.keys(r),['status','stockStore','publicWarm','stockNews','usDaily']);assert.equal(r.publicWarm,'ok');assert.equal(w.logs[0].warm,'ok');assert.equal(w.logs[0].us,'done/0');
 assert.deepEqual(w.calls.filter(c=>c[1]==='/cron').map(c=>[c[0],c[2],c[3]]),[['cron-v1','apac',JSON.stringify({cron:CRON,scheduledTime:AT})]],'시각과 예약 이름만 보낸다');
 const n=w.warm();assert.ok(n>10);const again=await w.tick();assert.equal(again.publicWarm,'dup');assert.equal(again.status,'dup');assert.equal(w.warm(),n);
 assert.equal((await w.tick(AT-300000)).publicWarm,'dup','지난 시각도 다시 하지 않는다');assert.equal((await w.tick(AT+300000)).publicWarm,'ok');
});
test('미국 일봉은 따로 된 객체가 받는다',async()=>{
 const w=world();w.db.raw.exec('CREATE TABLE us_daily_v1 (code TEXT PRIMARY KEY, until INTEGER NOT NULL, day TEXT, at INTEGER, y1 TEXT, m3 TEXT)');
 w.db.raw.prepare('INSERT INTO us_daily_v1(code,until) VALUES (?,?)').run('AAPL',AT+864e5);
 assert.equal((await w.tick()).usDaily,'ok');assert.equal(w.logs[0].us,'ok/1');assert.equal(w.db.raw.prepare('SELECT day FROM us_daily_v1').get().day,'2026-12-30');
 assert.ok(w.actors.get('us-daily-v1').storage.m.has('us-daily-v1'));assert.ok(!w.actors.get('cron-v1').storage.m.has('us-daily-v1'));
});
test('표도 저장된 목록도 없는 첫 실행: 목록을 새로 받아 표를 만들고, 12종목씩 나눠 그 자리에서 저장까지 이어진다',async()=>{
 const w=world(),f=globalThis.fetch,d=Date.now,l=console.log,names=Array.from({length:30},(_,i)=>'T'+String.fromCharCode(65+i%26)+(i>25?'B':'A'));
 // 시계가 실제처럼 흐른다(부를 때마다 1ms). 목록 시각은 목록 객체가 적는다.
 let t=AT,peak=0;const asked=[];Date.now=()=>t++;console.log=x=>w.logs.push(JSON.parse(x));
 globalThis.fetch=async u=>{const s=String(u);
  if(s.includes('/screener/predefined/'))return Response.json({finance:{result:[{quotes:names.map((symbol,i)=>({symbol,quoteType:'EQUITY',shortName:symbol,regularMarketPrice:100,regularMarketChangePercent:1,regularMarketVolume:1e6-i,marketCap:5e9,regularMarketTime:AT/1000-7200}))}]}});
  const m=/chart\/([A-Z]+)\?interval=1d&range=1y/.exec(s);if(m){asked.push(m[1]);peak++}
  return new Response(m?chartText(m[1],'2026-12-30'):'{"chart":{"result":[]}}',{status:200})};
 try{for(let i=0;i<4;i++){t=AT+i*300000;peak=0;await entry.scheduled({cron:CRON,scheduledTime:AT+i*300000},w.env,{waitUntil(){}});assert.ok(peak<=12)}}finally{globalThis.fetch=f;Date.now=d;console.log=l}
 assert.deepEqual(w.logs.map(x=>x.us),['ok/12','ok/12','ok/6','done/30']);assert.deepEqual([...asked].sort(),[...names].sort(),'종목마다 한 번');
 assert.equal(w.db.raw.prepare("SELECT COUNT(*) n FROM us_daily_v1 WHERE day='2026-12-30' AND y1 IS NOT NULL AND m3 IS NOT NULL").get().n,30);
});
test('객체가 옛 버전이면 예전처럼 여기서 돌린다',async()=>{const w=world({Gate:Old}),r=await w.tick();assert.equal(r.publicWarm,'ok');assert.equal(r.usDaily,'failed');assert.equal(w.warm(),w.hosts.filter(u=>u.includes('range=1d')).length);assert.ok(w.warm()>10)});
test('연결이 끊기면 한 번 더 부른다: 시작 전이면 객체가, 이미 시작했으면 다시 하지 않는다. 두 번 다 안 되면 직접',async()=>{
 for(const [when,want,cronCalls] of [['before','ok',2],['after','dup',2],['always','ok',2]]){
  let k=0;const w=world({wrap:(n,f)=>async(u,i)=>{if(n!=='cron-v1')return f(u,i);k++;if(when==='always'||when==='before'&&k===1)throw Error('Network connection lost');const r=await f(u,i);if(when==='after'&&k===1)throw Error('Network connection lost');return r}});
  const r=await w.tick();assert.equal(r.publicWarm,want,when);assert.equal(w.calls.filter(c=>c[1]==='/cron').length,cronCalls);
  const once=w.warm();assert.ok(once>10&&once<=18,when+' '+once);
 }
});
test('시간이 지나도 답이 없으면 다시 돌리지 않는다(객체가 이어서 끝냄)',async()=>{
 const w=world({wrap:(n,f)=>async(u,i)=>{if(n==='cron-v1')throw Object.assign(Error('t'),{name:'TimeoutError'});return f(u,i)}});
 const r=await w.tick();assert.equal(r.publicWarm,'timeout');assert.equal(w.warm(),0);
});
test('객체가 없거나 켜지 않았으면 객체를 부르지 않는다',async()=>{
 const w=world();const r=await w.tick(AT,{...w.env,GATE:undefined});assert.equal(r.publicWarm,'ok');assert.equal(r.usDaily,'held');
 const x=world(),off=await x.tick(AT,{...x.env,MYINVEST_KRX_DISPLAY_ENABLED:'false'});assert.equal(off.publicWarm,'held');assert.equal(x.calls.length,0);
 const y=world();assert.equal((await y.tick(AT,y.env,{})).publicWarm,'held');assert.equal(y.calls.length,0);
});
test('객체 경로는 안쪽 주소와 정해진 모양만 받는다',async()=>{
 const w=world();w.env.GATE.get('cron-v1').fetch;const g=new RelayGate({storage:{get:async()=>null,put:async()=>{}}},w.env);
 const post=(u,b)=>g.fetch(new Request(u,{method:'POST',body:b}));
 assert.equal((await post('https://gate/cron','x')).status,400);assert.equal((await post('https://gate/cron','{"cron":"* * * * *","scheduledTime":1}')).status,400);assert.equal((await post('https://gate/cron',JSON.stringify({cron:CRON}))).status,400);assert.equal((await post('https://gate/us-daily','{"op":"x"}')).status,400);
});
// ---- 네이버 접속이 객체 안에서만 막힐 때 ----
const LIVE=Date.parse('2026-12-29T01:00:00Z');// 화 10:00 KST(거래일)
// 네이버 답을 부른 곳(객체 안인지)마다 다르게 준다. 텔레그램으로 나간 글을 센다.
async function live(answer){
 const where=new AsyncLocalStorage(),w=world({wrap:(n,f)=>(u,i)=>where.run(where.getStore()||n==='cron-v1',()=>f(u,i))});
 Object.assign(w,{naver:[],sent:0});Object.assign(w.env,{TELEGRAM_BOT_TOKEN:'12345678:'+'a'.repeat(35),TELEGRAM_CHAT_ID:'1'});
 const {createKrxStockHistory}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-stock-history.mjs');await createKrxStockHistory({db:w.db}).runs();// 표 준비
 const {createAlerts}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-alerts.mjs');
 const saved=await createAlerts({db:w.db,now:()=>LIVE}).save([{code:'005930',name:'예시',stop:60000}]);assert.equal(saved.status,'ok',JSON.stringify(saved));
 w.go=async at=>{const f=globalThis.fetch,d=Date.now,l=console.log;Date.now=()=>at;console.log=x=>w.logs.push(JSON.parse(x));
  globalThis.fetch=async u=>{const s=String(u);
   if(s.startsWith('https://polling.finance.naver.com/')){const codes=s.split('/').pop().split(',');const inside=where.getStore()===true;w.naver.push([inside?'object':'direct',codes.length]);const r=answer(inside);if(r)return r;
    return Response.json({datas:codes.map(c=>({itemCode:c,closePrice:'50,000',fluctuationsRatio:'-5',accumulatedTradingValue:'10',localTradedAt:new Date(at+324e5).toISOString().slice(0,19)+'+09:00'}))})}
   if(s.includes('api.telegram.org')){w.sent++;return Response.json({ok:true,result:{}})}
   return Response.json({chart:{result:[]}})};
  try{return await entry.scheduled({cron:CRON,scheduledTime:at},w.env,{waitUntil(){}})}finally{globalThis.fetch=f;Date.now=d;console.log=l}};
 w.record=k=>{const r=w.db.raw.prepare('SELECT v FROM krx_run_v1 WHERE k=?').get(k);return r?JSON.parse(r.v):null};
 w.ticks=()=>{try{return w.db.raw.prepare('SELECT COUNT(*) n FROM krx_tick_v1').get().n}catch{return 0}};
 return w;
}
const denied=()=>new Response('x',{status:403});
test('객체 안에서 네이버가 막히면 종목 저장만 직접 한 번 더 한다: 5분 기록과 알림이 이어지고 알림은 한 번만 간다',async()=>{
 const ok=await live(()=>null);assert.equal((await ok.go(LIVE)).stockStore,'ok');assert.deepEqual([ok.ticks(),ok.sent,ok.naver],[1,1,[['object',1]]]);assert.equal(ok.logs[0].object,undefined);assert.equal(ok.record('store').object,undefined);
 for(const [name,bad] of [['403',denied],['연결 실패',()=>{throw Error('NET')}],['차단 안내 쪽',()=>new Response('<html>',{status:200})]]){
  const w=await live(inside=>inside?bad():null),r=await w.go(LIVE);
  assert.equal(r.stockStore,'ok',name);assert.deepEqual(w.naver,[['object',1],['direct',1]],name);assert.equal(w.ticks(),1);assert.equal(w.sent,1,name+' 알림 한 번');
  assert.equal(w.logs[0].object,'blocked');assert.deepEqual([w.record('store').status,w.record('store').object],['ok','blocked']);
  assert.ok(w.hosts.length===0);assert.equal((await w.go(LIVE)).stockStore,'dup');assert.equal(w.sent,1);assert.equal(w.naver.length,2,'같은 시각은 다시 하지 않는다');
 }
});
test('둘 다 막히면 막혔다고 기록에 남고, 정상 답인데 체결이 없으면 다시 하지 않는다',async()=>{
 const w=await live(denied);assert.equal((await w.go(LIVE)).stockStore,'blocked');assert.equal(w.naver.length,2);assert.deepEqual([w.record('store').status,w.record('store').http,w.record('store').object],['blocked',403,'blocked']);assert.equal(w.sent,0);assert.equal(w.ticks(),0);
 const e=await live(()=>Response.json({datas:[]}));assert.equal((await e.go(LIVE)).stockStore,'empty');assert.equal(e.naver.length,1);assert.equal(e.logs[0].object,undefined);
});
test('휴장 중 점검: 객체가 6시간에 한 번 작은 조회로 접속을 확인해 기록하고, 거래 시간에는 따로 묻지 않는다',async()=>{
 const off=Date.parse('2027-01-02T03:00:00Z'),w=await live(()=>null);// 토요일
 for(let i=0;i<=72;i++)await w.go(off+i*300000);
 assert.deepEqual(w.naver,[['object',1],['object',1]],'여섯 시간에 두 번');assert.deepEqual(w.record('naver'),{status:'ok',http:200});assert.equal(w.logs[0].naver,'ok');assert.equal(w.logs[1].naver,undefined);assert.equal(w.ticks(),0,'값은 저장하지 않는다');assert.equal(w.sent,0);
 const h=await live(denied);await h.go(Date.parse('2027-01-01T01:00:00Z'));assert.equal(h.logs[0].store,'holiday');assert.deepEqual(h.record('naver'),{status:'blocked',http:403});assert.equal(h.logs[0].naver,'blocked');assert.equal(h.naver.length,1,'평일 휴장일도 한 번뿐, 직접 다시 묻지 않는다');
 const t=await live(()=>null);await t.go(LIVE);assert.equal(t.record('naver'),null);
});

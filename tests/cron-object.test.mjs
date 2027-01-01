// 5분 예약 실행을 별도 객체에서 돌리기: 같은 시각은 한 번만, 객체가 못 맡으면 예전처럼 직접, 시간 초과는 다시 돌리지 않음.
import test from 'node:test';
import assert from 'node:assert/strict';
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

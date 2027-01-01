// 휴장일의 국내 지수 선물: 중계가 낮 장의 마지막 값을 한 번 저장해 두고, 쉬는 날에는 NH에 다시 묻지 않는다.
// 합성 값과 실제 SQLite만 쓴다(NH·D1 실제 응답은 확인하지 않는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createFutureClose,createPublicSnap,quoteUrl} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/public-snap.mjs';
import {krxOpenMinute,krxHoliday} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/krx-schedule-2027.mjs';
import * as relay from '../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs';
const q=createRequire(import.meta.url),kst=s=>Date.parse(s+(s.length===16?':00':'')+'+09:00');
const K3={p:400.5,prev:399,basis:0.4,code:'A0173000',name:'선물 2703월(kp)',t:'15:44:59',expiry:'20270311',contractVerified:true,volume:10,turnover:20};
const K4={p:1500.5,prev:1490,basis:1.1,code:'A0673000',name:'코스닥150선물 2703',t:'15:45:00',expiry:'20270311',contractVerified:true,observedAt:kst('2026-12-30T15:45'),volume:3,turnover:4};
const both=(over3={},over4={})=>({k3:{...K3,...over3},k4:{...K4,...over4}});
const rowsOf=db=>{try{return db.raw.prepare("SELECT url,body,at FROM pub_snap_v1 WHERE url LIKE 'nh-future-close:%' ORDER BY url").all()}catch{return []}};
const store=(at,db=sqliteD1())=>{const c={t:kst(at),db};c.s=createFutureClose({db,now:()=>c.t});c.saved=()=>rowsOf(db);return c};

// ---- 저장과 읽기 ----
test('저장하는 때: 휴장 전날 15:50~18:00과 쉬는 날(밤 거래가 끝난 뒤)뿐이고, 보통 거래일에는 D1을 건드리지 않는다',async()=>{
 const n=async(at,data=both())=>{const c=store(at),got=await c.s.save(data);return [got,c.db.stats().reads+c.db.stats().writes>0]};
 assert.deepEqual(await n('2026-12-30T15:49'),[0,false]);assert.deepEqual(await n('2026-12-30T15:50'),[2,true]);assert.deepEqual(await n('2026-12-30T17:59'),[2,true]);
 assert.deepEqual(await n('2026-12-30T18:00'),[0,false],'밤 거래 시간');assert.deepEqual(await n('2026-12-31T00:30'),[0,false],'쉬는 날 새벽의 밤 거래');assert.deepEqual(await n('2026-12-31T06:09'),[0,false]);
 assert.deepEqual(await n('2026-12-31T06:10'),[2,true]);assert.deepEqual(await n('2027-01-03T15:00'),[2,true]);
 const on=day=>both({},{observedAt:kst(day+'T15:45')});
 for(const [at,day] of [['2026-12-29T16:00','2026-12-29'],['2027-01-04T08:30','2026-12-30'],['2027-01-04T12:00','2026-12-30'],['2027-01-04T16:30','2027-01-04'],['2027-01-13T16:00','2027-01-13']])assert.deepEqual(await n(at,on(day)),[0,false],at);
});
test('밤 거래 값은 저장하지 않는다: k4는 거래 시각으로, k3은 같은 답의 k4와 적힌 시:분으로 가린다',async()=>{
 for(const [a,b,why] of [[{},{observedAt:kst('2026-12-30T18:05')},'저녁 밤 거래'],[{},{observedAt:kst('2026-12-31T05:59')},'새벽 밤 거래'],[{},{observedAt:kst('2026-12-29T15:45')},'전 거래일'],[{},{observedAt:null},'시각 없음'],[{},{observedAt:kst('2026-12-30T08:44')},'개장 전']]){
  const c=store('2026-12-31T10:00');assert.equal(await c.s.save(both(a,b)),0,why);assert.deepEqual(c.saved(),[],why);
 }
 const k3only=store('2026-12-31T10:00');assert.equal(await k3only.s.save({k3:K3}),0,'k3만으로는 낮 장 값인지 알 수 없다');
 for(const t of ['18:05:00','05:59:00','235959']){const c=store('2026-12-31T10:00');assert.equal(await c.s.save(both({t})),1,t);assert.deepEqual(c.saved().map(x=>x.url),['nh-future-close:k4'],t)}
});
test('한 휴장 동안 종목마다 한 번만 쓰고, 공개 시세 칸만 담는다',async()=>{
 const c=store('2026-12-30T16:00');assert.equal(await c.s.save(both({account:'111',token:'비밀'},{holdings:[1],token:'비밀'})),2);
 for(const at of ['2026-12-30T17:00','2026-12-31T10:00','2027-01-03T10:00']){c.t=kst(at);assert.equal(await c.s.save(both({p:1},{p:1})),0,at)}
 assert.equal(c.db.stats().writes,2);const rows=c.saved();assert.ok(rows.every(x=>x.at===kst('2026-12-30T16:00')));
 for(const r of rows){const b=JSON.parse(r.body);assert.deepEqual(Object.keys(b),['day','q']);assert.equal(b.day,'2026-12-30');
  assert.deepEqual(Object.keys(b.q).sort(),['basis','code','contractVerified','delayStatus','expiry','marketState','name','observationKind','observedAt','p','prev','t','turnover','volume']);assert.doesNotMatch(r.body,/비밀|account|holdings|token/)}
 const k3=JSON.parse(rows[0].body).q;assert.equal(k3.observedAt,null,'NH가 시각을 주지 않은 k3에는 시각을 지어내지 않는다');assert.equal(k3.observationKind,null);assert.equal(k3.marketState,'UNVERIFIED');
});
test('읽기: 사흘 넘는 연휴와 개장 15분 전(1월 4일은 09:45)까지 쓰고, 그 뒤와 보통 거래일에는 D1을 읽지 않는다',async()=>{
 const c=store('2026-12-30T16:00');await c.s.save(both());
 for(const at of ['2026-12-31T06:10','2027-01-01T00:30','2027-01-02T12:00','2027-01-03T15:46','2027-01-03T23:59','2027-01-04T00:01','2027-01-04T09:44']){c.t=kst(at);const r=await c.s.read(['k3','k4']);
  assert.equal(r.k3?.p,400.5,at);assert.equal(r.k4?.p,1500.5,at);assert.equal(r.k4.savedAt,kst('2026-12-30T16:00'));assert.equal(r.k4.receivedAt,new Date(kst('2026-12-30T16:00')).toISOString())}
 const before=c.db.stats().reads;for(const at of ['2026-12-31T00:00','2026-12-31T06:09','2027-01-04T09:45','2027-01-04T10:00','2027-01-04T20:00','2027-01-05T08:00','2026-12-30T16:10']){c.t=kst(at);assert.deepEqual(await c.s.read(['k3','k4']),{},at)}
 assert.equal(c.db.stats().reads,before);
});
test('설 연휴(2월 5일 금 ~ 10일 수 개장 전)와 보통 주말',async()=>{
 assert.ok(krxHoliday('2027-02-08')&&krxHoliday('2027-02-09')&&!krxHoliday('2027-02-10'));
 const seol={observedAt:kst('2027-02-05T15:45')},c=store('2027-02-05T16:00');assert.equal(await c.s.save(both({},seol)),2);
 for(const [at,on] of [['2027-02-09T15:46',1],['2027-02-10T08:44',1],['2027-02-10T08:45',0]]){c.t=kst(at);assert.equal(!!(await c.s.read(['k4'])).k4,!!on,at)}
 const w=store('2027-01-15T16:00');assert.equal(await w.s.save(both({},{observedAt:kst('2027-01-15T15:45')})),2);w.t=kst('2027-01-17T20:00');assert.ok((await w.s.read(['k3'])).k3);
 w.t=kst('2027-01-23T12:00');assert.deepEqual(await w.s.read(['k3','k4']),{},'다음 주말에는 지난주 저장본을 쓰지 않는다');
 assert.equal(await w.s.save(both({},{observedAt:kst('2027-01-22T15:45')})),2,'새 거래일의 값으로 바꾼다');assert.equal((await w.s.read(['k4'])).k4.observedAt,kst('2027-01-22T15:45'));
});
test('만기: 만기일 저녁의 옛 종목과 만기가 지난 종목, 코드와 만기가 어긋난 값은 저장도 읽기도 하지 않는다',async()=>{
 // 2027-03-11(목)이 만기라 치고, 그날 저녁이 휴장 전날이 되도록 2026-12-30을 만기일로 둔 합성 값도 함께 본다.
 const c=store('2026-12-30T16:00');assert.equal(await c.s.save(both({expiry:'20261230',code:'A016C000'},{expiry:'20261230',code:'A066C000'})),0);
 for(const over of [{code:'A0676000'},{code:'A0663000'},{code:'A0573000'},{expiry:'20270611'},{contractVerified:false},{p:0},{prev:null}])assert.equal(await store('2026-12-31T10:00').s.save({k4:{...K4,...over}}),0,JSON.stringify(over));
 const old=store('2027-01-02T10:00');await old.s.read(['k4']);await createPublicSnap({db:old.db,now:()=>old.t}).snapshot([quoteUrl('^VIX')]);
 old.db.raw.prepare('INSERT INTO pub_snap_v1 VALUES (?,?,?)').run('nh-future-close:k4',JSON.stringify({day:'2026-12-30',q:{...K4,expiry:'20270101',code:'A0671000'}}),kst('2026-12-30T16:00'));
 assert.deepEqual(await old.s.read(['k4']),{},'쉬는 사이 만기가 지난 종목');
});
test('저장본이 없거나 깨졌거나 다른 거래일·미래 시각이거나, D1이 실패하거나 늦으면 없는 것으로 친다',async()=>{
 const c=store('2027-01-02T10:00');assert.deepEqual(await c.s.read(['k3','k4']),{},'표가 아직 없음');await createPublicSnap({db:c.db,now:()=>c.t}).snapshot([quoteUrl('^VIX')]);
 const put=(body,at=kst('2026-12-30T16:00'))=>c.db.raw.prepare('INSERT OR REPLACE INTO pub_snap_v1 VALUES (?,?,?)').run('nh-future-close:k4',body,at),good=JSON.stringify({day:'2026-12-30',q:K4});
 for(const [b,at] of [['{깨짐'],['null'],['{"day":"2026-12-30"}'],[JSON.stringify({day:'2026-12-29',q:K4})],[JSON.stringify({day:'2026-12-30',q:{...K4,observedAt:kst('2026-12-30T18:30')}})],[good,kst('2027-01-02T10:01')]]){put(b,at);assert.deepEqual(await c.s.read(['k4']),{},b)}
 put(good);assert.ok((await c.s.read(['k4'])).k4);assert.deepEqual(await c.s.read(['k9','__proto__']),{});
 const down=createFutureClose({db:{prepare(){throw Error('D1_DOWN')}},now:()=>c.t});assert.deepEqual(await down.read(['k4']),{});assert.equal(await down.save(both()),0);
 const slow=createFutureClose({db:{prepare:()=>({bind:()=>({all:()=>new Promise(()=>{})})})},now:()=>c.t}),t=performance.now();assert.deepEqual(await slow.read(['k4']),{});const took=performance.now()-t;assert.ok(took>1400&&took<2500,String(took));
});
test('선물 저장본은 공개 시세 읽기로는 나가지 않는다',async()=>{
 const c=store('2026-12-31T10:00');await c.s.save(both());const snap=createPublicSnap({db:c.db,now:()=>c.t});
 assert.equal((await snap.snapshot(['nh-future-close:k4'])).status,'invalid');assert.equal(await snap.get('nh-future-close:k4'),null);
});

// ---- 화면과 중계의 기준 ----
test('중계가 저장본을 주는 때에는 화면도 그 값을 받아들이고, 개장 시각도 화면과 중계가 같다',async()=>{
 globalThis.__MYINVEST_TEST_NO_AUTOSTART=true;globalThis.MYInvestMarketHolidays=q('../js/calendar-market-holidays.js');q('../js/kr-completed-session-calendar-v1.js');q('../js/krx-saved-close-panel.js');globalThis.MYInvestUsTopV1=q('../js/us-top-v1.js');
 const R=q('../js/market-rest-v1.js'),P=globalThis.MyInvestKrxSavedClosePanel;
 for(let t=Date.parse('2026-12-04T00:00:00Z');t<Date.parse('2027-12-31T00:00:00Z');t+=864e5){const day=new Date(t).toISOString().slice(0,10);if(!R.off('KR',t))assert.equal(krxOpenMinute(day),P.openMinute(day),day)}
 let asked=0,given=0,long=0;const c={t:0,day:null},exp={code:'A068C000',expiry:'20281214'};
 const s=createFutureClose({now:()=>c.t,db:{prepare:()=>({bind:(...k)=>({all:async()=>{asked++;return {results:[{url:k[0],at:kst(c.day+'T16:00'),body:JSON.stringify({day:c.day,q:{...K4,...exp,observedAt:kst(c.day+'T15:45')}})}]}}})})}});
 for(c.t=kst('2026-12-20T00:10');c.t<kst('2027-12-28T00:00');c.t+=97*60000){c.day=R.lastDay('KR',c.t);const k=new Date(c.t+9*36e5),tail=k.getUTCHours()*60+k.getUTCMinutes()<370&&!R.off('KR',c.t-864e5);const r=await s.read(['k4']),seen=kst(c.day+'T15:45');
  if(r.k4){given++;assert.ok(!(R.off('KR',c.t)&&tail),'밤 거래 중에는 주지 않는다');assert.equal(R.unopenedSince(seen,c.t),true,new Date(c.t).toISOString());if(c.t-seen>4*864e5)long++}else if(R.off('KR',c.t)&&!tail)assert.fail('쉬는 첫날 새벽 말고는 늘 준다: '+new Date(c.t).toISOString())}
 assert.equal(given,asked);assert.ok(given>1500&&long>20,given+' '+long);
});

// ---- 중계 전체 길 ----
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
const ITEMS=[{k:'k3',t:'fut',c:'A01'},{k:'k4',t:'fut',c:'A06'}];
function worker(ctx,at,{db=sqliteD1(),nh=()=>({success:true,data:both(),errors:{}}),session=()=>true,env:more={}}={}){
 ctx.mock.timers.enable({apis:['Date'],now:kst(at)});const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
 const actor=new relay.RelayGate({storage},{}),gate={fetch:(u,o)=>actor.fetch(new Request(u,o))},w={db,calls:[],waits:[],nh,session};
 const fetcher=async(url,o)=>{assert.equal(url,GAS,'다른 바깥 주소는 묻지 않는다');const b=JSON.parse(o.body);w.calls.push(b.action);
  const v=b.action==='appVersion'?{success:true,...expected}:b.action==='sessionInfo'?{success:w.session(),mustChangePassword:false}:b.action==='nhQuotes'?w.nh(b):{success:false};return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
 const handler=relay.createHandler({fetcher}),env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',MARKET_D1:db,GATE:{idFromName:()=>1,get:()=>gate},...more};
 w.at=t=>ctx.mock.timers.setTime(kst(t));w.asked=()=>w.calls.filter(x=>x==='nhQuotes').length;
 w.send=async(items=ITEMS,token='a'.repeat(64))=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+token},body:JSON.stringify({action:'nhQuotes',items})}),env,{waitUntil:p=>w.waits.push(p)});await Promise.all(w.waits.splice(0));return {status:r.status,...await r.json()}};
 return w;
}
const STALE={success:true,data:{k3:K3},errors:{k4:'NH_STALE'}};
test('중계: 휴장 전날 한 번 저장되면 쉬는 날에는 NH에 묻지 않고, 1월 3일 저녁에도 k4가 남는다',async t=>{
 const w=worker(t,'2026-12-30T16:00');const live=await w.send();assert.equal(live.data.k4.p,1500.5);assert.equal(live.data.k4.savedAt,undefined);assert.equal(rowsOf(w.db).length,2);
 w.nh=()=>({success:true,data:both({p:1},{p:1}),errors:{}});
 for(const at of ['2026-12-31T10:00','2027-01-02T12:00','2027-01-03T15:46','2027-01-03T20:00']){w.at(at);const n=w.asked(),r=await w.send();assert.equal(r.success,true);assert.equal(r.data.k4.p,1500.5,at);assert.equal(r.data.k3.p,400.5);assert.deepEqual(r.errors,{});assert.equal(w.asked(),n,at+' NH에 묻지 않음');assert.equal(r.data.k3.observedAt,null)}
 assert.equal(w.db.stats().writes,2);
});
test('중계: 토요일 새벽 06:10까지는 저장본이 있어도 예전처럼 NH 값을 묻고, 그 뒤부터 저장본을 쓴다',async t=>{
 const day={observedAt:kst('2027-01-15T15:45')},w=worker(t,'2027-01-15T16:00',{nh:()=>({success:true,data:both({},day),errors:{}})});await w.send();assert.equal(rowsOf(w.db).length,2);
 for(const at of ['2027-01-16T00:00','2027-01-16T05:30','2027-01-16T06:09']){w.at(at);w.nh=()=>({success:true,data:both({p:410,t:'05:29:00'},{p:1510,observedAt:kst(at)-60000}),errors:{}});
  const n=w.asked(),r=await w.send();assert.equal(w.asked(),n+1,at);assert.deepEqual([r.data.k3.p,r.data.k4.p],[410,1510],at);assert.equal(r.data.k4.savedAt,undefined)}
 w.nh=()=>({success:true,data:{k3:{...K3,p:411}},errors:{k4:'NH_NO_PRICE'}});const part=await w.send();assert.equal(part.data.k4,undefined,'빠진 것도 예전처럼 빠진 채로');
 w.at('2027-01-16T06:10');const n=w.asked(),r=await w.send();assert.equal(w.asked(),n);assert.deepEqual([r.data.k3.p,r.data.k4.p],[400.5,1500.5]);assert.equal(r.data.k4.savedAt,kst('2027-01-15T16:00'));
});
test('중계: 1월 4일 개장 전에는 평소처럼 묻고, 4일이 지나 빠진 k4만 저장본으로 채운다. 09:45부터는 채우지 않는다',async t=>{
 const w=worker(t,'2026-12-30T16:00');await w.send();w.nh=()=>({...STALE,data:{k3:{...K3,p:401}}});
 w.at('2027-01-04T09:30');const n=w.asked(),r=await w.send();assert.equal(w.asked(),n+1);assert.equal(r.data.k3.p,401,'새로 받은 값이 먼저');assert.equal(r.data.k4.p,1500.5);assert.equal(r.errors.k4,undefined);
 w.at('2027-01-04T09:45');const late=await w.send();assert.equal(late.data.k4,undefined);assert.equal(late.errors.k4,'NH_STALE');assert.equal(w.asked(),n+2);
});
test('중계: 저장본이 없으면 한 번 묻고 남겨서 다음부터 쓴다. 이미 4일이 지난 k4는 답한 그대로 둔다',async t=>{
 const w=worker(t,'2027-01-02T10:00');await w.send();assert.equal(w.asked(),1);await w.send();w.at('2027-01-03T20:00');assert.equal((await w.send()).data.k4.p,1500.5);assert.equal(w.asked(),1);
 t.mock.timers.reset();const late=worker(t,'2027-01-03T20:00',{nh:()=>STALE}),r=await late.send();assert.equal(r.errors.k4,'NH_STALE');assert.equal(r.data.k3.p,400.5);assert.equal(rowsOf(late.db).length,0);
});
test('중계: 저장본이 하나뿐이면 묻되, 저장된 낮 장 값을 먼저 쓴다',async t=>{
 const w=worker(t,'2026-12-31T10:00',{nh:()=>({success:true,data:both({t:'05:59:00'}),errors:{}})});await w.send();assert.deepEqual(rowsOf(w.db).map(x=>x.url),['nh-future-close:k4']);
 w.nh=()=>({success:true,data:both({t:'05:59:00'},{p:1,observedAt:kst('2026-12-31T05:59')}),errors:{}});const r=await w.send();assert.equal(w.asked(),2);assert.equal(r.data.k4.p,1500.5,'밤 거래 값이 낮 장 값을 덮지 않음');
 const only=await w.send([ITEMS[1]]);assert.equal(only.data.k4.p,1500.5);assert.equal(w.asked(),2,'있는 것만 물으면 NH에 묻지 않음');
});
test('중계: 로그인하지 않았거나 만료된 요청에는 저장본도 주지 않는다',async t=>{
 const w=worker(t,'2026-12-30T16:00');await w.send();w.at('2027-01-02T10:00');w.session=()=>false;w.nh=()=>({success:false,code:'SESSION_EXPIRED',layer:'gas'});
 const r=await w.send(ITEMS,'b'.repeat(64));assert.equal(r.success,false);assert.equal(r.data,undefined);assert.doesNotMatch(JSON.stringify(r),/1500|400\.5/);
});
test('중계: 거래일에는 묻는 횟수·답·4일 제한이 그대로이고 D1을 쓰지 않는다',async t=>{
 const w=worker(t,'2027-01-13T10:00',{nh:()=>({success:true,data:both({},{observedAt:kst('2027-01-08T15:45')}),errors:{}})});
 const old=await w.send();assert.equal(old.data.k4,undefined,'4일 지난 값은 거래일에 막는다');assert.ok(old.errors.k4);assert.equal(old.data.k3.p,400.5);
 w.nh=()=>({success:true,data:both({},{observedAt:kst('2027-01-13T09:59')}),errors:{}});const r=await w.send();assert.equal(r.data.k4.p,1500.5);assert.equal(r.data.k4.savedAt,undefined);assert.equal(w.asked(),2);assert.deepEqual(w.db.stats(),{writes:0,reads:0});
});
test('중계: 저장 기능을 껐거나 D1이 없거나 고장이면 예전처럼 NH에 묻는다',async t=>{
 for(const more of [{MYINVEST_KRX_DISPLAY_ENABLED:'false'},{MARKET_D1:undefined},{MARKET_D1:{prepare(){throw Error('D1_DOWN')}}}]){
  const w=worker(t,'2027-01-02T10:00',{env:more});for(let i=1;i<3;i++){const r=await w.send();assert.equal(r.data.k4.p,1500.5);assert.equal(w.asked(),i)}t.mock.timers.reset()}
});

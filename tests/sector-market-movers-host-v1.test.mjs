import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSectorMarketMoversHost,resolveMoversFromListingIndexes,krMoversClockFromCompletedCalendar}
 from '../server/sector-market-movers-host-v1.mjs';
import externalCore from '../js/external_core.js';
import calendar from '../js/kr-completed-session-calendar-v1.js';
const time=Date.parse('2026-12-10T02:00:00Z');
const live=Object.freeze({market:'KR',source:'NAVER',session:'regular',tradingDay:'2026-12-10',final:false});
const final=Object.freeze({...live,final:true});
const raw=(symbol,venue='KOSPI',x={})=>({symbol,venue,currency:'KRW',observedAt:time,price:100,change:2,
 volume:8,turnover:900,relativeVolume:null,...x});
const batch=(x=live,extras={})=>({...x,kind:'replace',revision:'v1',observedAt:time,receivedAt:time+1,
 validUntil:time+20000,rvolBasis:null,coverage:{kind:'census',venues:['KOSPI','KOSDAQ'],universeSize:2},
 ...(x.final?{finalReceipt:'signed-close-ref'}:{}),rows:[raw('005930'),raw('0130D0','KOSDAQ')],...extras});
const sha256=async s=>createHash('sha256').update(s).digest('hex');
const resolveInstrument=x=>x.symbol==='000000'?null:{...x,currency:'KRW',verified:true,name:'원본 마스터 '+x.symbol,
 type:x.symbol==='005930'?'stock':null,industry:'반도체'};
function setup(overrides={}){
 let now=time+100,enabled=true,stage='regular',binding='opaque-scope',generation='rev-1',reads=0,writes=0;
 const disk=new Map(),events=[];
 const policy={read:true,display:true,saveFinal:true,readSaved:true,retainUntil:time+300000};
 const ports={now:()=>now,clock:()=>({state:stage,activeTradingDay:live.tradingDay,latestCompletedDay:stage==='regular'?null:final.tradingDay}),
  authority:()=>enabled?{...policy,binding,generation,displayUntil:time+600000}:null,
  resolveInstrument,verifyFinal:(x,b)=>x.final&&b?.finalReceipt==='signed-close-ref',sha256,
  readBatch:async x=>{reads++;return batch(x)},
  store:{maxBytes:262144,readFinalState:async key=>disk.has(key)?{key,status:'present',record:disk.get(key),recoverUntil:disk.get(key).retainUntil}:{key,status:'missing',recoverUntil:policy.retainUntil},commitFinal:async (record,{authorize})=>{
   if(!authorize())return {status:'denied'};
   const storedAt=now;writes++;disk.set(record.key,{...record,storedAt});
   return {status:'stored',...record,storedAt};
  }},
  onChange:m=>events.push(m),...overrides};
 if(ports.store?.readFinalState&&!ports.store.withFinalState)ports.store.withFinalState=async(key,o,fn)=>fn(await ports.store.readFinalState(key,o));
 return {host:createSectorMarketMoversHost(ports),ports,policy,events,disk,get reads(){return reads},get writes(){return writes},
  setTime:x=>{now=x},stage:x=>{stage=x},revoke:()=>{enabled=false},scope:()=>{binding='other-scope';generation='rev-2'}};
}
test('batch replay returns unchanged, ignores row-supplied name and unknown type stays unknown',async()=>{
 const t=setup(),input=batch();
 input.rows[1].name='untrusted';input.rows[1].type='inverse';
 assert.equal(t.host.accept(live,input).status,'accepted');
 const peek=t.host.peek('KR');
 assert.equal(peek.snapshot.rows[1].type,'unknown');
 assert.equal(peek.snapshot.rows[1].name,'원본 마스터 0130D0');
 assert.equal(peek.snapshot.rows[1].relativeVolume,null);
 assert.equal(peek.proof.displayUntil,time+20000);
 assert.equal(t.host.accept(live,input).status,'unchanged');
 assert.equal(t.host.peek('KR'),peek);
 assert.deepEqual(t.events,['KR']);
});
test('unverified master, symbol collision and scope mismatch never replace accepted rows',()=>{
 const t=setup();t.host.accept(live,batch());
 const prior=t.host.peek('KR');
 for(const b of [batch(live,{rows:[raw('000000')]}),batch(live,{rows:[raw('005930'),raw('005930','KOSDAQ')]}),
  batch({...live,source:'DAUM'}),batch(live,{rows:[raw('005930','KOSPI',{currency:'USD'})]})]){
  assert.equal(t.host.accept(live,b).status,'invalid-batch');
  assert.equal(t.host.peek('KR'),prior);
 }
});
test('compatible delta merges changed rows and gap requests full batch without replacement',()=>{
 const t=setup();t.host.accept(live,batch());const prev=t.host.peek('KR');
 const delta=batch(live,{kind:'delta',baseRevision:'bogus',revision:'v2',observedAt:time+20,receivedAt:time+21,
  removed:[],rows:[raw('005930','KOSPI',{observedAt:time+20,turnover:930})]});
 assert.equal(t.host.accept(live,delta).status,'full-batch-required');assert.equal(t.host.peek('KR'),prev);
 delta.baseRevision='v1';
 assert.equal(t.host.accept(live,delta).status,'accepted');
 const now=t.host.peek('KR').snapshot;
 assert.equal(now.rows[0].turnover,930);assert.equal(now.rows[1].observedAt,time);
 assert.equal(now.coverage.kind,'census');
 assert.equal(t.host.accept(live,{...delta,kind:'replace',rows:[raw('0130D0','KOSDAQ')]}).status,'revision-conflict');
});
test('ranked prefix does not become a census merely because row count matches',()=>{
 const t=setup(),b=batch();b.coverage.kind='ranked-prefix';
 assert.equal(t.host.accept(live,b).status,'accepted');
 assert.equal(t.host.accept(live,batch(live,{kind:'delta',baseRevision:'v1',revision:'v2',removed:[],rows:[]})).status,'accepted');
 assert.equal(t.host.peek('KR').snapshot.coverage.kind,'partial');
});
test('simultaneous refreshes share one batch; old generation cannot publish',async()=>{
 let unblock,count=0,since;
 const go=new Promise(r=>{unblock=r});
 const t=setup({readBatch:async(x,opts)=>{count++;since=opts.since;await go;return batch(x)}});
 const a=t.host.refresh(live),b=t.host.refresh(live);
 await Promise.resolve();
 assert.equal(count,1);assert.equal(since,null);
 t.scope();unblock();
 assert.deepEqual((await Promise.all([a,b])).map(x=>x.status),['denied','denied']);
 assert.equal(t.host.peek('KR'),null);
});
test('rows expire even if account display authority remains unexpired',()=>{
 const t=setup();t.host.accept(live,batch());
 t.setTime(time+20000);assert.equal(t.host.peek('KR'),null);
});
test('final requires receipt; saved-first readback authenticates and skips external reads',async()=>{
 const t=setup();t.stage('closed');
 assert.equal(t.host.accept(final,batch(final,{finalReceipt:null})).status,'unconfirmed-final');
 assert.equal((await t.host.refresh(final)).status,'accepted');
 assert.equal(t.reads,1);
 const written=await Promise.all([t.host.saveFinal(final),t.host.saveFinal(final)]);
 assert.deepEqual(written.map(x=>x.status),['stored','stored']);assert.equal(t.writes,1);
 const next=createSectorMarketMoversHost(t.ports);
 assert.equal((await next.refresh(final)).status,'restored');
 const shown=next.peek('KR');assert.equal(shown.snapshot.saved,true);assert.equal(shown.snapshot.final,true);
 assert.equal(t.reads,1);
 const k=[...t.disk.keys()][0];t.disk.set(k,{...t.disk.get(k),payload:'wrong'});
 const corrupt=createSectorMarketMoversHost(t.ports);
 assert.equal((await corrupt.refresh(final)).status,'integrity-failed');assert.equal(t.reads,1);
 assert.equal(corrupt.peek('KR'),null);
});
test('prior-session display and post-digest write revocation block pending effects',async()=>{
 let release;
 const wait=new Promise(r=>{release=r});
 const t=setup({sha256:async s=>{await wait;return sha256(s)}});
 t.host.accept(live,batch());t.stage('afterhours');assert.equal(t.host.peek('KR'),null);
 t.stage('closed');assert.equal((await t.host.accept(final,batch(final))).status,'accepted');
 const p=t.host.saveFinal(final);t.revoke();release();
 assert.equal((await p).status,'denied');assert.equal(t.writes,0);assert.equal(t.host.peek('KR'),null);
});

test('no-change receipt does not extend validity; expired data gets a full request',async()=>{
 const asks=[];
 const t=setup({readBatch:async(x,{since,full})=>{
  asks.push([since,full]);return since?{...x,kind:'unchanged',revision:since}:
   asks.length===1?batch(x):batch(x,{revision:'v2',validUntil:time+60000});
 }});
 assert.equal((await t.host.refresh(live)).status,'accepted');
 assert.equal((await t.host.refresh(live)).status,'unchanged');
 t.setTime(time+21000);
 assert.equal(t.host.peek('KR'),null);
 assert.equal((await t.host.refresh(live)).status,'accepted');
 assert.deepEqual(asks,[[null,true],['v1',false],[null,true]]);
});
test('storage budget is explicit, checked in UTF-8 before committing',async()=>{
 let writes=0;
 const t=setup({store:{maxBytes:120,readFinalState:async key=>({key,status:'missing',recoverUntil:time+300000}),commitFinal:async()=>{writes++}}});
 t.stage('closed');assert.equal((await t.host.accept(final,batch(final))).status,'accepted');
 assert.equal((await t.host.saveFinal(final)).status,'storage-budget-exceeded');assert.equal(writes,0);
});


test('verified but expired stored bytes allow only the already-authorized normal refresh',async()=>{
 const t=setup();t.stage('closed');
 await t.host.accept(final,batch(final));assert.equal((await t.host.saveFinal(final)).status,'stored');
 t.setTime(time+30000);
 const next=createSectorMarketMoversHost({...t.ports,readBatch:async x=>batch(x,{revision:'v2',validUntil:time+60000})});
 assert.equal((await next.restoreFinal(final)).status,'expired');
 assert.equal(next.peek('KR'),null);
 assert.equal((await next.refresh(final)).status,'accepted');
 assert.equal(next.peek('KR').snapshot.revision,'v2');
 t.policy.read=false;
 assert.equal((await next.refresh(final)).status,'denied');
});


test('explicit full requests queued during incremental are never satisfied by the delta',async()=>{
 let release;const held=new Promise(r=>{release=r}),requests=[];
 const t=setup({readBatch:async(x,options)=>{
  requests.push(options);
  if(!options.full){await held;return batch(x,{kind:'delta',baseRevision:'v1',revision:'v2',removed:[],rows:[]})}
  return batch(x,{revision:'v3'});
 }});
 t.host.accept(live,batch());
 const delta=t.host.refresh(live);
 await Promise.resolve();
 const full1=t.host.refresh(live,{full:true}),full2=t.host.refresh(live,{full:true});
 const recent=t.host.refresh(live);
 assert.deepEqual(requests,[{since:'v1',full:false}]);
 release();
 assert.deepEqual((await Promise.all([delta,full1,full2,recent])).map(x=>x.status),['accepted','accepted','accepted','accepted']);
 assert.deepEqual(requests,[{since:'v1',full:false},{since:null,full:true}]);
 assert.equal(t.host.peek('KR').snapshot.revision,'v3');
});
test('rights revoked before queued full means no second external request',async()=>{
 let release;const held=new Promise(r=>{release=r}),requests=[];
 const t=setup({readBatch:async(x,o)=>{requests.push(o);await held;return batch(x)}});
 t.host.accept(live,batch());
 const delta=t.host.refresh(live);await Promise.resolve();
 const full=t.host.refresh(live,{full:true});t.revoke();release();
 assert.deepEqual((await Promise.all([delta,full])).map(x=>x.status),['denied','denied']);
 assert.equal(requests.length,1);
});
test('base expires while delta is in flight; without a continuity proof falls back once even if revision matches',async()=>{
 let release;const held=new Promise(r=>{release=r}),calls=[];
 const t=setup({readBatch:async(x,o)=>{
  calls.push(o);
  if(!o.full){
   await held;return batch(x,{kind:'delta',baseRevision:'v1',revision:'v2',removed:[],
    rows:[raw('005930')],validUntil:time+60000,continuity:'untrusted-self-assertion'});
  }
  return batch(x,{revision:'v3',validUntil:time+60000});
 }});
 t.host.accept(live,batch());
 const read=t.host.refresh(live);
 await Promise.resolve();t.setTime(time+22000);release();
 assert.equal((await read).status,'accepted');
 assert.deepEqual(calls,[{since:'v1',full:false},{since:null,full:true}]);
 assert.equal(t.host.peek('KR').snapshot.revision,'v3');
});
test('independently verified retention of all unchanged symbols may renew a delta base',async()=>{
 const calls=[],seen=[];
 const t=setup({verifyContinuity:p=>{seen.push(p.retained);return p.batch.continuity==='verified-fixture'
    &&p.prior.revision==='v1'&&p.request.tradingDay===live.tradingDay},
  readBatch:async(x,o)=>{calls.push(o);return batch(x,{kind:'delta',baseRevision:'v1',revision:'v2',removed:[],
   rows:[raw('005930')],validUntil:time+60000,continuity:'verified-fixture'})}});
 t.host.accept(live,batch());t.setTime(time+21000);
 assert.equal((await t.host.refresh(live)).status,'accepted');
 assert.deepEqual(calls,[{since:'v1',full:false}]);assert.deepEqual(seen,[['0130D0']]);
});
test('freshness and retention are independent; retained rows stop displaying at the earlier bound',async()=>{
 const t=setup();
 t.stage('closed');t.policy.retainUntil=time+10000;
 await t.host.accept(final,batch(final));const receipt=await t.host.saveFinal(final);
 assert.equal(receipt.retainUntil,time+10000);
 const next=createSectorMarketMoversHost(t.ports);
 assert.equal((await next.restoreFinal(final)).status,'restored');
 assert.equal(next.peek('KR').proof.displayUntil,time+10000);
 t.setTime(time+10000);t.policy.retainUntil=time+600000;
 assert.equal(next.peek('KR'),null);
 const newView=createSectorMarketMoversHost(t.ports);
 assert.equal((await newView.refresh(final)).status,'retention-expired');assert.equal(t.reads,0);
});
test('trusted cadence within current validity skips an ordinary refresh but not a requested full',async()=>{
 const t=setup({readBatch:async(x,o)=>{assert.equal(o.full,true);return batch(x,{revision:'forced-full'})}});
 t.host.accept(live,batch());t.policy.nextCheckAt=time+1000;
 assert.equal((await t.host.refresh(live)).status,'unchanged');
 assert.equal((await t.host.refresh(live,{full:true})).status,'accepted');
});


test('existing listing indexes verify exact venue without guessing ETF subtype or accepting ambiguous issuer',()=>{
 const krMaster=externalCore.master({schema:1,source:{fixture:true},instruments:[
  {code:'0130D0',name:'합성 레버리지로 보이는 ETF',market:'KOSDAQ',type:'ETF'},
  {code:'005930',name:'삼성전자',market:'KOSPI',type:'STOCK'},
 ]});
 const usLookup=s=>s==='EXAMPLE'?{symbol:s,nameEn:'Example',type:'LISTED_SECURITY',exchange:'AMEX'}:null;
 const resolve=resolveMoversFromListingIndexes({krMaster,usLookup});
 assert.equal(resolve({market:'KR',venue:'KOSDAQ',symbol:'0130D0'}).type,'unknown');
 assert.equal(resolve({market:'KR',venue:'KOSPI',symbol:'0130D0'}),null);
 assert.equal(resolve({market:'KR',venue:'KOSPI',symbol:'005930'}).type,'stock');
 assert.equal(resolve({market:'US',venue:'NYSE_AMERICAN',symbol:'EXAMPLE'}).type,'unknown');
 assert.equal(resolve({market:'US',venue:'NASDAQ',symbol:'EXAMPLE'}),null);
});
test('clock reuses KRX completed calendar without granting extended session or final price',()=>{
 const schedule={verified:true,market:'KR',zone:'Asia/Seoul',venue:'KRX',version:'test',
  from:'2026-12-09',through:'2026-12-11',observedAt:Date.parse('2026-12-08T00:00:00Z'),
  validUntil:Date.parse('2026-12-12T00:00:00Z'),days:[
   {day:'2026-12-09',status:'regular',openMinute:540,closeMinute:930},
   {day:'2026-12-10',status:'regular',openMinute:540,closeMinute:930},
   {day:'2026-12-11',status:'closed'},
  ]};
 const clock=krMoversClockFromCompletedCalendar({build:calendar.build,loadSchedule:()=>schedule,requiredFrom:'2026-12-09'});
 assert.equal(clock('US',time),null);
 assert.equal(clock('KR',time).state,'regular');
 assert.equal(clock('KR',time).latestCompletedDay,'2026-12-09');
 assert.equal(clock('KR',Date.parse('2026-12-10T07:10:00Z')).latestCompletedDay,'2026-12-10');
 assert.equal(clock('KR',Date.parse('2026-12-10T08:00:00Z')).state,'closed');
 assert.equal(clock('KR',Date.parse('2026-12-11T03:00:00Z')).state,'holiday');
 assert.equal(clock('KR',schedule.validUntil),null);
});

test('explicit full never bypasses the expiry marker or ambiguous legacy storage miss',async()=>{
 const t=setup();t.stage('closed');
 const store={...t.ports.store,readFinalState:async key=>({key,status:'retention-expired'})};
 const host=createSectorMarketMoversHost({...t.ports,store});
 for(const full of [false,true])assert.equal((await host.refresh(final,{full})).status,'retention-expired');
 assert.equal(t.reads,0);
 const legacy=createSectorMarketMoversHost({...t.ports,store:{maxBytes:65536,readFinal:async()=>null}});
 assert.equal((await legacy.refresh(final)).status,'retention-unverified');
 assert.equal(t.reads,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSectorMarketMoversHost} from '../server/sector-market-movers-host-v1.mjs';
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
 const policy={read:true,display:true,saveFinal:true,readSaved:true};
 const ports={now:()=>now,clock:()=>({state:stage,activeTradingDay:live.tradingDay,latestCompletedDay:stage==='regular'?null:final.tradingDay}),
  authority:()=>enabled?{...policy,binding,generation,displayUntil:time+600000}:null,
  resolveInstrument,verifyFinal:(x,b)=>x.final&&b?.finalReceipt==='signed-close-ref',sha256,
  readBatch:async x=>{reads++;return batch(x)},
  store:{maxBytes:262144,readFinal:async key=>disk.get(key)??null,commitFinal:async (record,{authorize})=>{
   if(!authorize())return {status:'denied'};
   const storedAt=now;writes++;disk.set(record.key,{...record,storedAt});
   return {status:'stored',...record,storedAt};
  }},
  onChange:m=>events.push(m),...overrides};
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
 t.stage('closed');assert.equal(t.host.accept(final,batch(final)).status,'accepted');
 const p=t.host.saveFinal(final);t.revoke();release();
 assert.equal((await p).status,'denied');assert.equal(t.writes,0);assert.equal(t.host.peek('KR'),null);
});

test('no-change receipt cannot extend source validity; explicit full batch resets a gap',async()=>{
 const asks=[];
 const t=setup({readBatch:async(x,{since})=>{asks.push(since);return since?{...x,kind:'unchanged',revision:since}:batch(x)}});
 assert.equal((await t.host.refresh(live)).status,'accepted');
 assert.equal((await t.host.refresh(live)).status,'unchanged');
 t.setTime(time+21000);
 assert.equal((await t.host.refresh(live)).status,'full-batch-required');
 assert.equal(t.host.peek('KR'),null);
 await t.host.refresh(live,{full:true});
 assert.deepEqual(asks,[null,'v1','v1',null]);
});

test('storage budget is explicit, checked in UTF-8 before committing',async()=>{
 let writes=0;
 const t=setup({store:{maxBytes:120,readFinal:async()=>null,commitFinal:async()=>{writes++}}});
 t.stage('closed');assert.equal(t.host.accept(final,batch(final)).status,'accepted');
 assert.equal((await t.host.saveFinal(final)).status,'storage-budget-exceeded');assert.equal(writes,0);
});


test('verified but expired stored bytes allow only the already-authorized normal refresh',async()=>{
 const t=setup();t.stage('closed');
 t.host.accept(final,batch(final));assert.equal((await t.host.saveFinal(final)).status,'stored');
 t.setTime(time+30000);
 const next=createSectorMarketMoversHost({...t.ports,readBatch:async x=>batch(x,{revision:'v2',validUntil:time+60000})});
 assert.equal((await next.restoreFinal(final)).status,'expired');
 assert.equal(next.peek('KR'),null);
 assert.equal((await next.refresh(final)).status,'accepted');
 assert.equal(next.peek('KR').snapshot.revision,'v2');
 t.policy.read=false;
 assert.equal((await next.refresh(final)).status,'denied');
});

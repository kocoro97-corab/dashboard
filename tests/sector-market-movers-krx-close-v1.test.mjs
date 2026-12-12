import test from 'node:test';
import assert from 'node:assert/strict';
import calendar from '../js/kr-completed-session-calendar-v1.js';
import {createKrxEquityMoversCloseHost,createKrxEquityMoversCloseReader} from '../server/sector-market-movers-krx-close-v1.mjs';
const now=Date.parse('2026-12-10T08:00:00Z');
const tradingDay='2026-12-10', closeAt=Date.parse('2026-12-10T06:30:00Z');
const request={market:'KR',source:'KRX',session:'regular',final:true,tradingDay};
const schedule={verified:true,market:'KR',zone:'Asia/Seoul',venue:'KRX',version:'test',
 from:'2026-12-09',through:'2026-12-11',observedAt:now-2*86400000,validUntil:now+86400000,
 days:[{day:'2026-12-09',status:'regular',openMinute:540,closeMinute:930},
 {day:tradingDay,status:'regular',openMinute:540,closeMinute:930},{day:'2026-12-11',status:'closed'}]};
function setup({scope='KRX_EQUITY_DAILY',size=35,corrupt=false}={}){
 const calls=[], bytes=[], bound=now+3600000, map=new Map();
 const store={maxBytes:65536,
  readFinalState:async key=>map.has(key)?{key,status:'present',record:map.get(key),recoverUntil:bound}:{key,status:'missing',recoverUntil:bound},
  async withFinalState(key,ctx,run){return run(await this.readFinalState(key,ctx))},
  async commitFinal(record,{authorize}){if(!authorize())return {status:'denied'};
   const stored={...record,storedAt:now};map.set(record.key,stored);return {...stored,status:'stored'};}};
 const opts={calendar:{build:calendar.build,loadSchedule:()=>schedule,requiredFrom:'2026-12-09'},now:()=>now,
  loadClose:()=>({verified:true,tradingDay,closeAt,dueAt:closeAt+300000,validUntil:bound}),
  readKey:async x=>x.scope==='KRX_EQUITY_DAILY'?'fixture-key':null,
  loadRights:async({venue,series,tradingDay})=>({provider:'KRX',scope,venue,series,tradingDay,
   read:true,automation:true,store:true,display:true,validUntil:bound,ref:'approval-'+venue}),
  withReservedCall:async(_,send)=>send(),
  verifyOfficial:async()=>({complete:true,equitiesOnly:true,basis:'REGULAR_CLOSE',validUntil:bound}),
  sealFinal:async()=> 'fixture-close-receipt',
  verifyFinal:(x,b)=>x.source==='KRX'&&b?.finalReceipt==='fixture-close-receipt',
  resolveInstrument:({market,venue,symbol})=>({identityVerified:true,verified:true,market,venue,symbol,
   currency:'KRW',name:'검증 주권 '+symbol,type:'stock'}),
  authority:()=>({binding:'owner',generation:'g1',read:true,display:true,readSaved:true,saveFinal:true,retainUntil:bound,displayUntil:bound}),
  store,
  fetchImpl:async(url,init)=>{
   assert.equal(init.redirect,'manual');assert.equal(init.headers.AUTH_KEY,'fixture-key');
   calls.push(url.pathname);assert.equal(url.searchParams.get('basDd'),'20261210');
   const lo=url.pathname.includes('ksq')?200000:100000;
   const rows=Array.from({length:size},(_,n)=>({BAS_DD:corrupt&&n===0?'20261209':'20261210',
    ISU_CD:String(lo+n),ISU_NM:'테스트 종목',TDD_CLSPRC:'34500',FLUC_RT:String(n/100),
    ACC_TRDVOL:'100',ACC_TRDVAL:String(9000000000-n*10),extra:'x'.repeat(150)}));
   const body=JSON.stringify({OutBlock_1:rows});bytes.push(Buffer.byteLength(body));
   return new Response(body,{headers:{'content-type':'application/json'}});
  }};
 return {opts,calls,bytes,map};
}
test('KRX official-shape HTTP batches drive projected rankings, private stored KRX key and display model',async()=>{
 const t=setup({size:1500}), h=createKrxEquityMoversCloseHost(t.opts);
 assert.equal((await h.refresh(request)).status,'accepted');
 const s=h.peek('KR').snapshot;
 assert.equal(s.coverage.inputCount,3000);assert.equal(s.coverage.productScope,'krx-equities-ex-etf-etn');
 assert.ok(s.rows.length<=40);assert.ok(t.bytes.every(n=>n>65536));
 assert.deepEqual(t.calls,['/svc/apis/sto/stk_bydd_trd','/svc/apis/sto/ksq_bydd_trd']);
 assert.equal((await h.saveFinal(request)).status,'stored');
 const [key]=t.map.keys();
 assert.match(key,/"KR","KRX"/);assert.ok(Buffer.byteLength(t.map.get(key).payload)<65536);
 const h2=createKrxEquityMoversCloseHost(t.opts);
 assert.equal((await h2.refresh(request)).status,'restored');
 assert.equal(t.calls.length,2);
 console.log('KRX synthetic upstream UTF8 bytes:',t.bytes.join('/'),'; private projection:',Buffer.byteLength(t.map.get(key).payload));
});
test('index-only permission grants zero equity calls; wrong-date batches never publish',async()=>{
 const a=setup({scope:'KRX_INDEX_DAILY'}), b=setup({corrupt:true});
 assert.equal(await createKrxEquityMoversCloseReader(a.opts)(request),null);assert.equal(a.calls.length,0);
 assert.equal(await createKrxEquityMoversCloseReader(b.opts)(request),null);assert.equal(b.calls.length,1);
});
test('permission withdrawal during budget reservation blocks actual dispatch',async()=>{
 const t=setup();let enabled=true;const load=t.opts.loadRights;
 t.opts.loadRights=async x=>enabled?load(x):null;
 t.opts.withReservedCall=async(_,send)=>{enabled=false;return send()};
 assert.equal(await createKrxEquityMoversCloseReader(t.opts)(request),null);assert.equal(t.calls.length,0);
});

test('direct KRX accept cannot publish single-venue, forged counts or ETFs even with a valid-looking receipt',async()=>{
 const {opts}=setup(), dto=await createKrxEquityMoversCloseReader(opts)(request);
 for(const extra of [
  {coverage:{...dto.coverage,venues:['KOSPI']}},
  {coverage:{...dto.coverage,inputCount:dto.coverage.inputCount+1}},
  {coverage:{...dto.coverage,inputByVenue:{KOSPI:1,KOSDAQ:69}}},
  {coverage:{...dto.coverage,inputByVenue:{KOSPI:'35',KOSDAQ:35}}},
  {rows:dto.rows.map((r,i)=>i===0?{...r,type:'etf'}:r)}
 ]){
  const h=createKrxEquityMoversCloseHost(opts);
  assert.equal((await h.accept(request,{...dto,...extra})).status,'invalid-batch');
  assert.equal(h.peek('KR'),null);
 }
 const h=createKrxEquityMoversCloseHost({...opts,resolveInstrument:x=>({...opts.resolveInstrument(x),type:'etf'})});
 assert.equal((await h.accept(request,dto)).status,'invalid-batch');
});
test('restore rejects rehashed malformed KRX coverage or a listing no longer verified as stock',async()=>{
 const t=setup(),dto=await createKrxEquityMoversCloseReader(t.opts)(request);
 const h=createKrxEquityMoversCloseHost(t.opts);assert.equal((await h.accept(request,dto)).status,'accepted');
 assert.equal((await h.saveFinal(request)).status,'stored');
 const [k]=t.map.keys(),old=t.map.get(k);
 const {createHash}=await import('node:crypto');
 for(const change of [s=>{s.coverage.venues=['KOSPI']},s=>{s.coverage.inputCount++},
   s=>{s.rows[0].type='etf'},s=>{s.coverage.inputByVenue.KOSDAQ=0}]){
  const bad=JSON.parse(old.payload);change(bad.snapshot);const payload=JSON.stringify(bad);
  t.map.set(k,{...old,payload,sha256:createHash('sha256').update(payload).digest('hex')});
  const h2=createKrxEquityMoversCloseHost(t.opts);
  assert.equal((await h2.restoreFinal(request)).status,'integrity-failed');assert.equal(h2.peek('KR'),null);
 }
 t.map.set(k,old);
 const h3=createKrxEquityMoversCloseHost({...t.opts,resolveInstrument:x=>({...t.opts.resolveInstrument(x),type:'unknown'})});
 assert.equal((await h3.restoreFinal(request)).status,'integrity-failed');
});
test('evidence captures transport size and shape counts without exporting raw KRX rows',async()=>{
 const t=setup(),report=[];const original=t.opts.fetchImpl;
 t.opts.onEvidence=x=>report.push(x);
 t.opts.fetchImpl=async(...args)=>{
  const source=await original(...args), data=await source.json();
  const row=data.OutBlock_1[0];row.ACC_TRDVOL='0';row.FLUC_RT='-';
  return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
 };
 assert.equal(await createKrxEquityMoversCloseReader(t.opts)(request),null);
 assert.equal(report.length,1);
 assert.deepEqual(report[0].fields,{rows:35,volumeZero:1,volumeMissing:0,changeMissing:1,closeZeroOrMissing:0});
 assert.equal(report[0].validated,false);assert.ok(report[0].bytes>0&&report[0].durationMs>=0);
 assert.ok(!JSON.stringify(report).includes('100000')); // no symbol rows
});

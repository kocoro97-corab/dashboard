/* Host adapter only. No routes, network, scheduler, store or authority by default.
   Compose with the existing entitled batch, listing master and metered atomic storage. */
const SOURCES=new Set(['NH','NAVER','DAUM','YAHOO','KRX']);
const MK={KR:{venues:['KOSPI','KOSDAQ'],currency:'KRW',zone:'Asia/Seoul'},
 US:{venues:['NYSE','NASDAQ','NYSE_AMERICAN'],currency:'USD',zone:'America/New_York'}};
const TYPES=new Set(['stock','etf','leveraged','inverse','unknown']);
const PHASES=new Set(['regular','afterhours','preopen','closed','holiday']);
const MAX=30000, MAX_PAYLOAD=12*1024*1024, encoder=new TextEncoder();
const bytes=s=>encoder.encode(s).byteLength;
const stamp=n=>Number.isSafeInteger(n)&&n>0&&n<8640000000000000;
const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s);
const rev=s=>typeof s==='string'&&/^[a-zA-Z0-9:_-]{1,96}$/.test(s);
const hashText=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const text=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
const numeric=(n,min=-Infinity)=>typeof n==='number'&&Number.isFinite(n)&&n>=min?n:null;
const freeze=x=>Object.freeze(x);
const isMarket=m=>Object.hasOwn(MK,m);
const name=(m,s)=>typeof s==='string'&&(m==='KR'?/^[0-9][0-9A-Z]{5}$/.test(s):/^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,5})?$/.test(s));
const fmt=Object.fromEntries(Object.entries(MK).map(([m,o])=>[m,new Intl.DateTimeFormat('en-CA',
 {timeZone:o.zone,year:'numeric',month:'2-digit',day:'2-digit'})]));
const local=(market,t)=>{const a=fmt[market].formatToParts(t),v=k=>a.find(p=>p.type===k)?.value;return v('year')+'-'+v('month')+'-'+v('day')};
const result=status=>freeze({status});
const laneOf=x=>JSON.stringify([x.market,x.source,x.session,x.tradingDay]);
const requestKey=x=>JSON.stringify([x.market,x.source,x.session,x.tradingDay,x.final]);
const requestShape=x=>!!x&&isMarket(x.market)&&SOURCES.has(x.source)&&
 ['regular','afterhours'].includes(x.session)&&day(x.tradingDay)&&typeof x.final==='boolean'&&(!x.final||x.session==='regular')&&(x.source!=='KRX'||x.market==='KR'&&x.final);
const secureKey=(x,owner)=>JSON.stringify(['sector-movers-v1',owner,x.market,x.source,x.tradingDay,'regular']);
const equalArray=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const orderRows=(a,b)=>a.symbol<b.symbol?-1:a.symbol>b.symbol?1:0;
function krxCoverage(c,rows){
 const counts=c?.inputByVenue;
 return c?.kind==='ranked-prefix'&&c.productScope==='krx-equities-ex-etf-etn'&&
  Array.isArray(c.venues)&&c.venues.length===2&&MK.KR.venues.every(v=>c.venues.includes(v))&&
  counts&&typeof counts==='object'&&!Array.isArray(counts)&&Object.keys(counts).length===2&&
  Number.isSafeInteger(c.inputCount)&&c.inputCount>0&&c.inputCount<=MAX&&
  MK.KR.venues.every(v=>Object.hasOwn(counts,v)&&Number.isSafeInteger(counts[v])&&counts[v]>0&&counts[v]<=6000)&&
  c.inputCount===counts.KOSPI+counts.KOSDAQ&&Array.isArray(rows)&&rows.length>0&&rows.length<=40&&
  MK.KR.venues.every(v=>rows.filter(r=>r?.venue===v).length<=counts[v]);
}
const hex=async s=>Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',encoder.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
function proofFor({clock,authority},x,at){
 let policy,calendar;
 try{policy=authority(x,at);calendar=clock(x.market,at)}catch{return null}
 if(!policy||!rev(policy.binding)||!rev(policy.generation)||!stamp(policy.displayUntil)||at>=policy.displayUntil||
  !calendar||!PHASES.has(calendar.state)||!stamp(at)||(calendar.nextTransitionAt!=null&&
   (!stamp(calendar.nextTransitionAt)||calendar.nextTransitionAt<=at)))return null;
 const same=x.final?calendar.latestCompletedDay===x.tradingDay:
  calendar.activeTradingDay===x.tradingDay&&calendar.state===x.session;
 if(!same)return null;
 return {policy,calendar};
}
function rowFor(market,row,resolve,observedAt){
 if(!row||!name(market,row.symbol)||!MK[market].venues.includes(row.venue)||
  row.currency!==MK[market].currency||!stamp(row.observedAt)||row.observedAt>observedAt||local(market,row.observedAt)!==local(market,observedAt))return null;
 let master;
 try{master=resolve({market,venue:row.venue,symbol:row.symbol})}catch{return null}
 if(!master||master.verified!==true||master.market!==market||master.venue!==row.venue||
  master.symbol!==row.symbol||master.currency!==row.currency||!text(master.name,96))return null;
 return freeze({symbol:row.symbol,venue:row.venue,currency:row.currency,identityVerified:true,
  type:TYPES.has(master.type)?master.type:'unknown',name:text(master.name,96),observedAt:row.observedAt,
  price:numeric(row.price,Number.MIN_VALUE),change:numeric(row.change,-100),volume:numeric(row.volume,0),turnover:numeric(row.turnover,0),
  relativeVolume:numeric(row.relativeVolume,0),industry:text(master.industry,96),
  themes:freeze(Array.isArray(master.themes)?[...new Set(master.themes.slice(0,5).map(s=>text(s,64)).filter(Boolean))]:[])});
}
function sanitizeCoverage(c,market){
 if(!c||!['census','ranked-prefix','partial'].includes(c.kind)||!Array.isArray(c.venues)||!c.venues.length||
  new Set(c.venues).size!==c.venues.length||!c.venues.every(v=>MK[market].venues.includes(v)))return null;
 if(c.kind==='census'&&(!Number.isSafeInteger(c.universeSize)||c.universeSize<1||c.universeSize>MAX))return null;
 return freeze({kind:c.kind,venues:freeze(c.venues.slice().sort()),universeSize:c.kind==='census'?c.universeSize:null,
  ...(market==='KR'&&c.productScope==='krx-equities-ex-etf-etn'?{productScope:c.productScope,inputCount:c.inputCount,inputByVenue:freeze({KOSPI:c.inputByVenue?.KOSPI,KOSDAQ:c.inputByVenue?.KOSDAQ})}:{})});
}
function normalized(x,b,prior,resolve,at){
 if(!b||!requestShape(b)||laneOf(x)!==laneOf(b)||b.final!==x.final||!rev(b.revision)||!stamp(b.observedAt)||
  !stamp(b.receivedAt)||!stamp(b.validUntil)||b.validUntil<=at||b.observedAt>b.receivedAt||b.receivedAt>at||local(x.market,b.observedAt)!==x.tradingDay||
  (b.final&&!rev(b.finalReceipt))||!Array.isArray(b.rows)||b.rows.length>MAX||!['replace','delta'].includes(b.kind))return null;
 const coverage=sanitizeCoverage(b.coverage,x.market);
 if(!coverage||((b.source==='KRX')!==(coverage.productScope==='krx-equities-ex-etf-etn'))||
  b.source==='KRX'&&!krxCoverage(b.coverage,b.rows))return null;
 const rvolBasis=b.rvolBasis===(b.final?'closed-vs-20d':'same-slot-vs-20d')?b.rvolBasis:null;
 const delayMinutes=numeric(b.delayMinutes,0);
 if(prior&&(b.observedAt<prior.observedAt||b.receivedAt<prior.receivedAt))return null;
 const next=new Map(),seen=new Set(),removed=new Set();
 if(b.kind==='delta'){
  // Never cross snapshot identity; a gap asks the caller for a full batch.
  if(b.final||!prior||prior.final||b.baseRevision!==prior.revision||b.revision===prior.revision||
   !equalArray(coverage.venues,prior.coverage.venues)||rvolBasis!==prior.rvolBasis||
   !Array.isArray(b.removed)||b.removed.length>MAX)return null;
  for(const r of prior.rows)next.set(r.symbol,r);
  for(const key of b.removed){
   if(!name(b.market,key)||removed.has(key)||!next.has(key))return null;
   removed.add(key);next.delete(key);
  }
 }
 for(const raw of b.rows){
  const r=rowFor(x.market,raw,resolve,b.observedAt);
  if(!r||!coverage.venues.includes(r.venue)||seen.has(r.symbol)||removed.has(r.symbol)||
   b.source==='KRX'&&(r.type!=='stock'||raw.type!==undefined&&raw.type!=='stock'))return null;
  const before=next.get(r.symbol);
  if(before&&(r.observedAt<before.observedAt||r.venue!==before.venue))return null;
  seen.add(r.symbol);next.set(r.symbol,r);
 }
 if(next.size>MAX)return null;
 const full=coverage.kind==='census'&&next.size===coverage.universeSize&&
  (b.kind==='replace'||prior.coverage.kind==='census')&&next.size>0;
 return freeze({market:x.market,source:x.source,session:x.session,tradingDay:x.tradingDay,
  final:b.final,finalReceipt:b.final?b.finalReceipt:null,revision:b.revision,observedAt:b.observedAt,receivedAt:b.receivedAt,validUntil:b.validUntil,rvolBasis,delayMinutes,
  coverage:full||coverage.kind!=='census'?coverage:freeze({...coverage,kind:'partial',universeSize:null}),
  rows:freeze([...next.values()].sort(orderRows))});
}
const identity=(a,b)=>a&&b&&a.policy.binding===b.policy.binding&&a.policy.generation===b.policy.generation;
const cleanRequest=x=>freeze({market:x.market,source:x.source,session:x.session,tradingDay:x.tradingDay,final:x.final});
export function createSectorMarketMoversHost({authority,clock,resolveInstrument,readBatch,store,verifyFinal,verifyContinuity,
 now=Date.now,sha256=hex,onChange=()=>{}}={}){
 if(![authority,clock,resolveInstrument,now,sha256].every(fn=>typeof fn==='function'))throw new TypeError('MOVERS_TRUSTED_PORTS_REQUIRED');
 const policies={authority,clock},working=new Map(),jobs=new Map(),finalJobs=new Map(),views=new Map();
 let epoch=0;
 const auth=x=>proofFor(policies,x,now());
 const limit=Number.isSafeInteger(store?.maxBytes)&&store.maxBytes>0&&store.maxBytes<=MAX_PAYLOAD?store.maxBytes:0;
 const bounded=payload=>typeof payload==='string'&&limit>0&&payload.length<=limit&&bytes(payload)<=limit;
 function changed(market){views.delete(market);try{onChange(market)}catch{}}
 function publish(x,s,gate,saved=false,stableKey=null,retainUntil=null){
  const key=requestKey(x);
  working.set(key,{request:x,snapshot:s,gate,saved,stableKey,retainUntil});
  while(working.size>16)working.delete(working.keys().next().value);
  changed(x.market);
 }
 function choose(market){
  const list=[];
  for(const e of working.values()){
   if(e.request.market!==market)continue;
   const gate=auth(e.request);
   if(!identity(gate,e.gate)||gate.policy.display!==true||now()>=e.snapshot.validUntil||
    e.request.final&&(!stamp(gate.policy.retainUntil)||now()>=Math.min(e.retainUntil,gate.policy.retainUntil)))continue;
   list.push({e,gate});
  }
  return list.sort((a,b)=>Number(a.e.snapshot.final)-Number(b.e.snapshot.final)||
   b.e.snapshot.observedAt-a.e.snapshot.observedAt)[0];
 }
 function peek(market){
  if(!isMarket(market))return null;
  const selected=choose(market);if(!selected){views.delete(market);return null}
  const {e,gate}=selected,p=gate.policy,c=gate.calendar,old=views.get(market);
  const displayUntil=Math.min(p.displayUntil,e.snapshot.validUntil,c.nextTransitionAt??Infinity,
   e.request.final?Math.min(e.retainUntil,p.retainUntil):Infinity);
  const key=JSON.stringify([displayUntil,c.state,c.activeTradingDay,c.latestCompletedDay]);
  if(old?.entry===e&&old.key===key)return old.value;
  const value=freeze({proof:freeze({market,displayAuthorized:true,displayUntil,state:c.state,
   activeTradingDay:c.activeTradingDay,latestCompletedDay:c.latestCompletedDay}),
   snapshot:e.saved?freeze({...e.snapshot,saved:true}):e.snapshot});
  views.set(market,{entry:e,key,value});return value;
 }
 function clear(){epoch++;working.clear();views.clear();jobs.clear();finalJobs.clear();for(const m of Object.keys(MK))changed(m)}
 function expireMemory(x,gate){
  const key=requestKey(x),entry=working.get(key);
  if(identity(gate,entry?.gate)){working.delete(key);changed(x.market);}
 }
 async function checkFinal(x,gate,guard,visit){
  if(!limit||typeof store?.withFinalState!=='function')return result('retention-unverified');
  const k=secureKey(x,gate.policy.binding);
  try{
   return await store.withFinalState(k,{authorize:guard},state=>{
    if(!guard())return result('denied');
    if(state?.key!==k)return result('retention-unverified');
    if(state.status==='retention-expired'){expireMemory(x,gate);return result('retention-expired');}
    if(!['missing','present'].includes(state.status)||!stamp(state.recoverUntil))return result('retention-unverified');
    const bound=Math.min(auth(x).policy.retainUntil,state.recoverUntil);
    if(!stamp(bound)||now()>=bound){expireMemory(x,gate);return result('retention-expired');}
    return visit(state,bound);
   });
  }catch{return result('unavailable')}
 }
 function accept(rawRequest,b,{generation=epoch,started=null}={}){
  if(!requestShape(rawRequest))return result('invalid-request');
  const x=cleanRequest(rawRequest),gate=auth(x);
  if(generation!==epoch||gate?.policy.read!==true||gate.policy.display!==true||started&&!identity(gate,started))return result('denied');
  if(x.final&&!(typeof verifyFinal==='function'&&safeFinal(x,b)))return result('unconfirmed-final');
  const old=working.get(requestKey(x)),live=working.get(requestKey({...x,final:false}));
  const entry=identity(gate,old?.gate)?old:null;
  const prior=entry?.snapshot??(identity(gate,live?.gate)?live.snapshot:null);
  if(b?.kind==='unchanged'){
   return result(!x.final&&requestShape(b)&&laneOf(x)===laneOf(b)&&!b.final&&
    entry&&entry.snapshot.revision===b.revision&&now()<entry.snapshot.validUntil?'unchanged':'full-batch-required');
  }
  if(b?.kind==='delta'&&prior&&now()>=prior.validUntil){
   if(b.baseRevision!==prior.revision||!Array.isArray(b.rows)||!Array.isArray(b.removed)||
      b.rows.length>MAX||b.removed.length>MAX)return result('full-batch-required');
   const changedSymbols=new Set([...b.removed,...b.rows.map(r=>r?.symbol)]);
   const retained=freeze(prior.rows.filter(r=>!changedSymbols.has(r.symbol)).map(r=>r.symbol));
   if(retained.length){
    let verified=false;
    try{verified=typeof verifyContinuity==='function'&&
     verifyContinuity({request:x,batch:b,prior,retained,at:now()})===true}catch{}
    if(!verified)return result('full-batch-required');
   }
  }
  const parsed=normalized(x,b,prior,resolveInstrument,now());
  if(!parsed)return result(b?.kind==='delta'?'full-batch-required':'invalid-batch');
  if(!x.final&&entry?.snapshot.revision===parsed.revision){
   return result(JSON.stringify(entry.snapshot)===JSON.stringify(parsed)?'unchanged':'revision-conflict');
  }
  const lastGate=auth(x);
  if(generation!==epoch||!identity(lastGate,gate)||lastGate.policy.read!==true||lastGate.policy.display!==true)return result('denied');
  if(!x.final){publish(x,parsed,lastGate);return result('accepted');}
  const guard=()=>{const g=auth(x);return generation===epoch&&working.get(requestKey(x))===old&&
   identity(g,lastGate)&&g.policy.read===true&&g.policy.readSaved===true&&g.policy.display===true&&stamp(g.policy.retainUntil);};
  return checkFinal(x,lastGate,guard,(_state,bound)=>{
   if(now()>=parsed.validUntil)return result('expired');
   if(entry?.snapshot.revision===parsed.revision){
    const content=z=>JSON.stringify([z.market,z.source,z.tradingDay,z.session,z.observedAt,z.coverage,z.rows,z.rvolBasis,z.delayMinutes]);
    return result(content(entry.snapshot)===content(parsed)?'unchanged':'revision-conflict');
   }
   if(entry?.snapshot.observedAt>parsed.observedAt)return result('invalid-batch');
   publish(x,parsed,auth(x),false,null,bound);return result('accepted');
  });
 }
 function safeFinal(x,b){try{return verifyFinal(x,b)===true}catch{return false}}
 async function refresh(rawRequest,{full=false}={}){
  if(!requestShape(rawRequest))return result('invalid-request');
  const x=cleanRequest(rawRequest),gate=auth(x),generation=epoch;
  if(gate?.policy.read!==true||gate.policy.display!==true||typeof readBatch!=='function')return result('denied');
  const key=requestKey(x),active=jobs.get(key);
  if(active&&identity(gate,active.gate)){
   if(!full)return active.follow?.promise??active.promise;
   if(active.full)return active.promise;
   if(!active.follow){
    const follow={gate,full:true,explicit:true,follow:null,promise:null};
    active.follow=follow;
    follow.promise=active.promise.then(()=>{
     if(jobs.get(key)!==active||generation!==epoch)return result('denied');
     jobs.set(key,follow);
     return run(follow);
    }).finally(()=>{if(jobs.get(key)===follow)jobs.delete(key)});
   }
   return active.follow.promise;
  }
  const job={gate,full:full===true,explicit:full===true,follow:null,promise:null};
  job.promise=Promise.resolve().then(()=>run(job)).finally(()=>{
   if(!job.follow&&jobs.get(key)===job)jobs.delete(key);
  });
  jobs.set(key,job);return job.promise;

  async function run(current){
   const permitted=()=>{
    const before=auth(x);
    return generation===epoch&&jobs.get(key)===current&&identity(gate,before)&&
     before.policy.read===true&&before.policy.display===true?before:null;
   };
   if(!permitted())return result('denied');
   if(x.final){
    // Even explicit full refresh must consult the durable expiry decision.
    // A display-expired but lawfully retained payload isn't a deletion.
    if(!limit||typeof store?.readFinalState!=='function')return result('retention-unverified');
    const saved=await restoreFinalOnce(x,{inspectOnly:current.explicit});
    if(!['missing','expired','eligible'].includes(saved.status))return saved;
    current.recoverUntil=saved.recoverUntil;
   }
   const before=permitted();
   if(!before)return result('denied');
   const old=working.get(key),same=identity(before,old?.gate)?old.snapshot:null;
   if(!current.explicit&&same&&now()<same.validUntil&&stamp(before.policy.nextCheckAt)&&now()<before.policy.nextCheckAt)
    return result('unchanged');
   const since=!current.full&&!x.final&&same&&
    (now()<same.validUntil||typeof verifyContinuity==='function')?same.revision:null;
   async function request(previous){
    if(!permitted())return result('denied');
    if(current.recoverUntil!==undefined&&now()>=current.recoverUntil)return result('retention-expired');
    if(previous===null)current.full=true;
    try{
     const batch=await readBatch(x,{since:previous,full:previous===null});
     if(!permitted())return result('denied');
     if(current.recoverUntil!==undefined&&now()>=current.recoverUntil)return result('retention-expired');
     if(previous===null&&batch?.kind!=='replace')return result('full-batch-required');
     return accept(x,batch,{generation,started:gate});
    }catch{return result('unavailable')}
   }
   const outcome=await request(since);
   // Use a queued explicit full request, not an additional implicit fallback.
   return since!==null&&outcome.status==='full-batch-required'&&!current.follow?request(null):outcome;
  }
 }
 function finalOperation(name,raw,fn){
  if(!requestShape(raw)||!raw.final)return Promise.resolve(result('invalid-request'));
  const x=cleanRequest(raw),gate=auth(x);
  if(!gate)return Promise.resolve(result('denied'));
  const k=JSON.stringify([name,requestKey(x),gate.policy.binding,gate.policy.generation]);
  if(finalJobs.has(k))return finalJobs.get(k);
  const job=fn(x).finally(()=>{if(finalJobs.get(k)===job)finalJobs.delete(k)});
  finalJobs.set(k,job);return job;
 }
 const saveFinal=x=>finalOperation('save',x,saveFinalOnce);
 const restoreFinal=x=>finalOperation('restore',x,restoreFinalOnce);
 async function saveFinalOnce(rawRequest){
  if(!requestShape(rawRequest)||!rawRequest.final)return result('invalid-request');
  const x=cleanRequest(rawRequest),gate=auth(x),generation=epoch,key=requestKey(x),entry=working.get(key);
  if(gate?.policy.saveFinal!==true||!identity(gate,entry?.gate)||(typeof store?.commitFinal!=='function'||typeof store.readFinalState!=='function')||!limit)return result('denied');
  const retainUntil=Math.min(gate.policy.retainUntil,entry.retainUntil);
  if(!stamp(retainUntil)||retainUntil<=now()||now()>=entry.retainUntil)return result('retention-denied');
  if(entry.stableKey)return result('already-stored');
  const stillAuthorized=()=>{const latest=auth(x);return generation===epoch&&working.get(key)===entry&&
   identity(latest,gate)&&latest.policy.saveFinal===true&&latest.policy.display===true&&now()<entry.snapshot.validUntil&&
    stamp(latest.policy.retainUntil)&&latest.policy.retainUntil>=retainUntil&&now()<retainUntil};
  try{
   const payload=JSON.stringify({schema:2,retainUntil,snapshot:entry.snapshot});
   if(!bounded(payload))return result('storage-budget-exceeded');
   const digest=await sha256(payload);
   if(!hashText(digest)||!stillAuthorized())return result('denied');
   const storeKey=secureKey(x,gate.policy.binding);
   const receipt=await store.commitFinal(freeze({key:storeKey,sha256:digest,payload,
    revision:entry.snapshot.revision,observedAt:entry.snapshot.observedAt,retainUntil}),{authorize:stillAuthorized});
   if(!stillAuthorized())return result('unconfirmed');
   if(receipt?.status==='retention-expired')return result('retention-expired');
   if(!['stored','reused'].includes(receipt?.status)||receipt.key!==storeKey||receipt.sha256!==digest||
    receipt.revision!==entry.snapshot.revision||receipt.retainUntil!==retainUntil||!stamp(receipt.storedAt)||receipt.storedAt<entry.snapshot.receivedAt||
    receipt.storedAt>now())return result('unconfirmed');
   entry.stableKey=storeKey;return freeze({status:receipt.status,sha256:digest,revision:receipt.revision,storedAt:receipt.storedAt,retainUntil});
  }catch{return result('unavailable')}
 }
 async function restoreFinalOnce(rawRequest,{inspectOnly=false}={}){
  if(!requestShape(rawRequest)||!rawRequest.final)return result('invalid-request');
  const x=cleanRequest(rawRequest),gate=auth(x),generation=epoch,key=requestKey(x),start=working.get(key);
  if(gate?.policy.readSaved!==true||gate.policy.display!==true||typeof store?.readFinalState!=='function'||!limit)return result('denied');
  const retainUntil=gate.policy.retainUntil;
  if(!stamp(retainUntil)||now()>=retainUntil)return result('retention-denied');
  const storeKey=secureKey(x,gate.policy.binding),stillAuthorized=()=>{const latest=auth(x);
   return generation===epoch&&working.get(key)===start&&identity(latest,gate)&&
    latest.policy.readSaved===true&&latest.policy.display===true&&
    stamp(latest.policy.retainUntil)&&now()<Math.min(latest.policy.retainUntil,retainUntil)};
  try{
   const state=await store.readFinalState(storeKey,{authorize:stillAuthorized});
   if(!stillAuthorized())return result('denied');
   if(state?.key!==storeKey)return result('retention-unverified');
   if(state.status==='retention-expired'){
    if(identity(gate,start?.gate)){working.delete(key);changed(x.market);}
    return result('retention-expired');
   }
   if(state.status==='missing')return stamp(state.recoverUntil)&&state.recoverUntil>now()?
    freeze({status:'missing',recoverUntil:Math.min(state.recoverUntil,retainUntil,auth(x).policy.retainUntil)}):result('retention-unverified');
   if(state.status!=='present')return result(state.status==='corrupt'?'integrity-failed':'retention-unverified');
   const r=state.record;
   if(!r)return result('integrity-failed');
   if(r.key!==storeKey||!stamp(r.retainUntil))return result('integrity-failed');
   if(now()>=r.retainUntil)return result('retention-expired');
   if(!bounded(r.payload)||!hashText(r.sha256)||
    await sha256(r.payload)!==r.sha256)return result('integrity-failed');
   if(!stillAuthorized())return result('denied');
   const record=JSON.parse(r.payload),raw=record?.snapshot,at=now();
   if(record?.schema!==2||record.retainUntil!==r.retainUntil)return result('integrity-failed');
   if(at>=record.retainUntil)return result('retention-expired');
   if(!requestShape(raw)||!raw.final||laneOf(raw)!==laneOf(x)||r.revision!==raw.revision||
    !stamp(raw.receivedAt)||!stamp(raw.validUntil)||!stamp(r.storedAt)||r.storedAt<raw.receivedAt||
    r.storedAt>at||!safeFinal(x,raw))return result('integrity-failed');
   if(!stamp(state.recoverUntil))return result('retention-unverified');
   const recoverUntil=Math.min(state.recoverUntil,retainUntil,auth(x).policy.retainUntil,record.retainUntil);
   if(at>=recoverUntil)return result('retention-expired');
   if(raw.validUntil<=at)return freeze({status:'expired',recoverUntil});
   if(inspectOnly)return freeze({status:'eligible',recoverUntil});
   const snapshot=normalized(x,{...raw,kind:'replace'},null,resolveInstrument,at);
   const current=auth(x);
   if(!snapshot)return result('integrity-failed');
   if(generation!==epoch||working.get(key)!==start||!identity(current,gate)||
    current.policy.readSaved!==true||current.policy.display!==true||
    !stamp(current.policy.retainUntil)||now()>=Math.min(current.policy.retainUntil,record.retainUntil))return result('denied');
   return checkFinal(x,current,stillAuthorized,(latest,bound)=>{
    if(latest.status!=='present'||latest.record?.sha256!==r.sha256||
       latest.record?.storedAt!==r.storedAt)return result('snapshot-changed');
    if(now()>=snapshot.validUntil)return result('expired');
    publish(x,snapshot,auth(x),true,storeKey,Math.min(recoverUntil,bound));return result('restored');
   });
  }catch{return result('unavailable')}
 }
 return freeze({peek,clear,accept,refresh,saveFinal,restoreFinal});
}

/* Reuse the existing hydrated listing indexes; this never loads a catalog and
   does not infer a leveraged/inverse product from a display name. */
export function resolveMoversFromListingIndexes({krMaster,usLookup,fundSubtype}={}){
 return ({market,venue,symbol})=>{
  if(!isMarket(market)||!MK[market].venues.includes(venue)||!name(market,symbol))return null;
  const row=market==='KR'?krMaster?.byCode?.get(symbol):usLookup?.(symbol);
  const actual=market==='KR'?row?.market:row?.exchange==='AMEX'?'NYSE_AMERICAN':row?.exchange;
  if(!row||actual!==venue||(market==='KR'?row.code:row.symbol)!==symbol)return null;
  const canonical=text(market==='KR'?row.name:row.nameKo||row.nameEn,96);
  if(!canonical)return null;
  let type=['STOCK','EQUITY'].includes(row.type)?'stock':'unknown';
  if(row.type==='ETF'){
   const mapped=fundSubtype?.({market,venue,symbol});
   if(['etf','leveraged','inverse'].includes(mapped))type=mapped;
  }
  return freeze({verified:true,market,venue,symbol,currency:MK[market].currency,name:canonical,type});
 };
}

/* Use only the already-verified KRX schedule for regular sessions. The
   indexed schedule does not establish after-hours eligibility or source finality. */
export function krMoversClockFromCompletedCalendar({build,loadSchedule,requiredFrom,closeDelayMinutes=5}={}){
 if(typeof build!=='function'||typeof loadSchedule!=='function'||!day(requiredFrom))
  throw new TypeError('MOVERS_KRX_CALENDAR_PORT_REQUIRED');
 return (market,at)=>{
  if(market!=='KR'||!stamp(at))return null;
  const schedule=loadSchedule(),r=build({now:at,schedule,requiredFrom,closeDelayMinutes});
  const c=r?.calendar;
  if(r?.status!=='ready'||c?.verified!==true||c.market!=='KR')return null;
  const today=schedule.days.find(d=>d.day===c.asOf);
  if(!today)return null;
  const midnight=Date.parse(c.asOf+'T00:00:00+09:00');
  const horizon=Math.min(midnight+86400000,schedule.validUntil);
  if(today.status==='closed')return freeze({state:'holiday',activeTradingDay:null,
   latestCompletedDay:c.latestCompletedDay,nextTransitionAt:horizon});
  const opening=midnight+today.openMinute*60000,closing=midnight+today.closeMinute*60000;
  const completed=closing+closeDelayMinutes*60000;
  const state=at<opening?'preopen':c.state==='regular'?'regular':'closed';
  const next=at<opening?opening:at<closing?closing:at<completed?completed:schedule.validUntil;
  return freeze({state,activeTradingDay:state==='regular'?c.asOf:null,
   latestCompletedDay:c.latestCompletedDay,nextTransitionAt:Math.min(next,horizon)});
 };
}

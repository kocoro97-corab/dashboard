'use strict';
// Trusted local composition only. loadSavedEvidence and authenticateEvidence
// MUST use verified public local evidence, never external reads or accounts.
// No new scoring, private persistence, network transport, or order capability.
const {createHash}=require('node:crypto');
const {createStrategyPreparation}=require('./market-strategy-preparation-v1.cjs');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ok=(x,m)=>{if(!x)throw Error(m);};
const modes=['day','swing'];
const marketOK=m=>['KR','US'].includes(m);
const listingOK=(id,market,symbol)=>typeof id==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(id)&&id.split(':')[0]===market&&id.split(':')[2]===symbol&&(market==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(symbol);
function createDiscoveredStrategy(storage,{discovery,loadSavedEvidence,authenticateEvidence,strategyVersion,now=Date.now,authorizeHolding}={}){
 ok(typeof discovery?.readSaved==='function'&&typeof loadSavedEvidence==='function'&&typeof authenticateEvidence==='function'&&typeof now==='function'&&typeof strategyVersion==='string'&&/^[A-Za-z0-9._:-]{1,64}$/.test(strategyVersion),'DISCOVERED_STRATEGY_CONFIG');
 const prep=createStrategyPreparation(storage);
 const query=(item,mode)=>({symbol:item.symbol,mode,strategyVersion:'discovery-'+hash([strategyVersion,item.listingId])});
 function validSnapshot(s,input){return s?.status==='saved-reference'&&s.market===input?.sector?.market&&s.expectedDay===input.sector.expectedDay&&s.cutoff===input.sector.cutoff&&s.period===input.period&&Number.isSafeInteger(s.expiresAt)&&s.expiresAt>now()&&Array.isArray(s.items)&&s.items.length<=500;}
 async function evidence(item,mode,day,cutoff,signal){
  const e=await loadSavedEvidence(Object.freeze({listingId:item.listingId,symbol:item.symbol,market:item.market,mode,day,cutoff}),{signal});
  if(signal?.aborted||e===null)return null;
  ok(e?.listingId===item.listingId&&e.job?.market===item.market&&e.job.day===day&&e.job.target===cutoff&&e.job.phase==='REGULAR_CLOSE'&&e.input?.stock?.symbol===item.symbol&&e.input.stock.market===item.market&&e.input.stock.mode===mode&&Number.isSafeInteger(e.input.checkedAt)&&e.input.checkedAt<=now(),'DISCOVERED_STRATEGY_SCOPE');
  return structuredClone(e);
 }
 function proof(item,mode,signal){return async p=>!signal?.aborted&&await authenticateEvidence({...p,listingId:item.listingId,mode},{signal})===true&&!signal?.aborted;}
 async function process(input,{signal,readOnly=false}={}){
  input=structuredClone(input);if(signal?.aborted)return {status:'cancelled',items:[]};
  const snapshot=await discovery.readSaved(input);if(signal?.aborted)return {status:'cancelled',items:[]};
  if(!validSnapshot(snapshot,input))return {status:'not-ready',items:[]};
  const seen=new Set(),symbols=new Set();for(const i of snapshot.items){ok(i.market===snapshot.market&&listingOK(i.listingId,i.market,i.symbol)&&i.action==='review-only'&&!seen.has(i.listingId)&&!symbols.has(i.symbol),'DISCOVERED_STRATEGY_IDENTITY');seen.add(i.listingId);symbols.add(i.symbol);}
  const ref=hash(snapshot),items=[];let runs=0;
  for(const item of snapshot.items){const row={listingId:item.listingId,symbol:item.symbol,market:item.market,strategies:{}};
   for(const mode of modes){if(signal?.aborted)return {status:'cancelled',items:[]};try{
    const e=await evidence(item,mode,snapshot.expectedDay,snapshot.cutoff,signal);if(!e){row.strategies[mode]={status:'not-ready'};continue;}
    if(now()>=snapshot.expiresAt)return {status:'expired',items:[]};
    const opts={authenticate:proof(item,mode,signal),signal};const q=query(item,mode);
    const r=await (readOnly?prep.readVerifiedCandidate(e.job,e.selection,q,e.input,opts):prep.prepareCandidate(e.job,e.selection,q,e.input,opts));
    row.strategies[mode]=r?{status:'ready',view:r.view}:{status:'not-ready'};runs+=r?.runs??0;
   }catch{row.strategies[mode]={status:'not-ready'};}}
   items.push(row);
  }
  if(signal?.aborted)return {status:'cancelled',items:[]};
  const current=await discovery.readSaved(input);if(signal?.aborted)return {status:'cancelled',items:[]};
  if(!validSnapshot(current,input)||hash(current)!==ref)return {status:'evidence-changed',items:[]};
  return {status:readOnly?'saved-reference':'prepared',market:snapshot.market,day:snapshot.expectedDay,period:snapshot.period,cutoff:snapshot.cutoff,expiresAt:snapshot.expiresAt,partial:snapshot.coverage?.partial!==false||items.some(r=>modes.some(m=>r.strategies[m].status!=='ready')),runs,items};
 }
 // No private input is ever passed to discovery or public preparation. A trusted
 // authority must validate subject, exact listing, and current holding evidence.
 async function reviewHolding({subject,listingId,market,symbol,mode,day,cutoff,holding},{signal}={}){
  ok(typeof subject==='string'&&subject.length>0&&subject.length<=256&&marketOK(market)&&listingOK(listingId,market,symbol)&&modes.includes(mode)&&typeof authorizeHolding==='function'&&holding?.symbol===symbol&&holding.market===market,'DISCOVERED_HOLDING_SCOPE');
  const item={listingId,market,symbol};const h=structuredClone(holding);const auth=async()=>!signal?.aborted&&await authorizeHolding({subject,listingId,market,symbol,holding:structuredClone(h)},{signal})===true&&!signal?.aborted;
  ok(await auth(),'DISCOVERED_HOLDING_AUTH');const e=await evidence(item,mode,day,cutoff,signal);ok(e,'DISCOVERED_HOLDING_EVIDENCE');
  const result=await prep.reviewHolding(e.job,e.selection,query(item,mode),e.input,h,{authenticate:proof(item,mode,signal),authorizeHolding:auth});
  ok(await auth(),'DISCOVERED_HOLDING_AUTH');return {...result,listingId};
 }
 return Object.freeze({tick:(input,opts)=>process(input,opts),readSaved:(input,opts)=>process(input,{...opts,readOnly:true}),reviewHolding});
}
module.exports=Object.freeze({createDiscoveredStrategy});

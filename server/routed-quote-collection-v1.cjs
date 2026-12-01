'use strict';
// Public read-only composition. Trusted listing resolver; never infer an
// exchange from ticker alone. Router owns every physical quota/pool admission.
const {readPlan,quoteKey}=require('./priority-quote-runner-v1.cjs');
const {plan}=require('./priority-quote-planner-v1.cjs');
const {gate}=require('./collection-budget-gate-v1.cjs');
const SOURCE='ROUTED_PUBLIC';
const identity=['market','venue','currency','symbol','source'];
const same=(a,b)=>identity.every(k=>a?.[k]===b?.[k]);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(x);
async function tick(input,{storage,router,resolveListing,verify,now=Date.now,limit=20,signal,timeoutMs=10000}={}){
 if(typeof storage?.transaction!=='function'||typeof router?.readMany!=='function'||typeof resolveListing!=='function'||typeof verify!=='function'||!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>20000)throw Error('ROUTED_QUOTE_CONFIG');
 const snapshot=structuredClone(input);if(!Array.isArray(snapshot?.candidates)||!Array.isArray(snapshot?.sessions)||[...snapshot.candidates,...snapshot.sessions].some(x=>x?.source!==SOURCE))throw Error('ROUTED_QUOTE_SCOPE');
 const rows=await readPlan(snapshot,{storage,now}),g=gate(storage,{now}),results=rows.map(r=>({...r})),groups=new Map(),claims=[];
 const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();const timer=setTimeout(abort,timeoutMs);
 let attempted=0;
 // A canceled verifier cannot keep the caller waiting; late results cannot publish.
 const bounded=async fn=>{if(controller.signal.aborted)return null;let cancel;const stopped=new Promise(r=>{cancel=()=>r(null);controller.signal.addEventListener('abort',cancel,{once:true});});try{return await Promise.race([Promise.resolve().then(fn),stopped]);}finally{controller.signal.removeEventListener('abort',cancel);}};
 try{
  for(let i=0;i<rows.length;i++){
   const row=rows[i];if(row.status!=='due'&&!row.display)continue;
   if(controller.signal.aborted){results[i].status='cancelled';continue;}
   const t=row.target,s=snapshot.sessions.find(x=>x.market===t.market&&x.venue===t.venue&&x.source===t.source&&x.id===row.sessionId);
   let listing;try{listing=await bounded(()=>resolveListing(structuredClone(t),{signal:controller.signal}));}catch{}
   if(controller.signal.aborted){results[i].status='cancelled';continue;}
   if(!listing||listing.verified!==true||!same(listing,t)||!token(listing.listing)||!token(listing.basis)||row.display&&(row.display.listing!==listing.listing||row.display.basis!==listing.basis)){results[i]={...row,status:'identity-hold',display:null};continue;}
   if(row.status!=='due')continue;
   if(!s){results[i].status='identity-hold';continue;}
   if(claims.length>=limit){results[i].status='tick-limit';continue;}
   const claim=await g.claimRoutedQuote({requestKey:row.requestKey,sessionEnd:row.sessionEnd});
   if(claim.status!=='reserved'){results[i].status=claim.status;continue;}
   const comparison=listing.basis==='EQUITY:raw'&&s.lane==='REGULAR'&&Number.isSafeInteger(s.previousCloseAt)&&s.previousCloseAt>0&&s.previousCloseAt<s.start;
   const item={i,row,claim,s,request:{operation:'publicQuote',market:t.market,venue:t.venue,currency:t.currency,listing:listing.listing,basis:listing.basis,session:row.lane,maxAgeMs:row.ttlMs,notBefore:s.start,...(comparison?{previousCloseAt:s.previousCloseAt}:{})}};claims.push(item);
   const priority=row.priority<=1?2:1;if(!groups.has(priority))groups.set(priority,[]);groups.get(priority).push(item);results[i].status='held';
  }
  await Promise.all([...groups].map(async([priority,items])=>{
   const active=items.filter(x=>!controller.signal.aborted&&now()<x.claim.until);if(!active.length)return;
   attempted+=active.length;let out;try{out=await bounded(()=>router.readMany(active.map(x=>x.request),{signal:controller.signal,priority}));}catch{return;}
   if(!Array.isArray(out)||out.length!==active.length)return;
   await Promise.all(active.map(async(x,j)=>{
    const {i,row,claim,s,request}=x,v=out[j],t=row.target,live=()=>!controller.signal.aborted&&now()<claim.until&&now()<s.end&&now()<=s.validUntil;
    if(!live()||v?.status!=='observation'||!token(v.provider)||/^nh(?:$|[-_])/i.test(v.provider)||!Object.keys(request).every(k=>v.request?.[k]===request[k]))return;
    const observedAt=v.value?.observedAt,price=v.value?.price,receivedAt=now();
    if(!Number.isSafeInteger(observedAt)||observedAt<s.start||observedAt>receivedAt||receivedAt-observedAt>=row.ttlMs||!Number.isFinite(price)||price<=0)return;
    const q={...t,sessionId:row.sessionId,lane:row.lane,price,observedAt,receivedAt,verified:true,provider:v.provider,listing:request.listing,basis:request.basis};
    if(request.previousCloseAt!==undefined&&v.value?.previousCloseVerified===true&&v.value.previousCloseAt===request.previousCloseAt&&Number.isFinite(v.value.previousClose)&&v.value.previousClose>0)Object.assign(q,{previousClose:v.value.previousClose,previousCloseAt:request.previousCloseAt,previousCloseVerified:true});
    try{if(await bounded(()=>verify(structuredClone(row),structuredClone(q),{signal:controller.signal}))!==true||!live())return;
     const published=await g.publishQuote(row.requestKey,claim.fence,async tx=>{if(!live())return false;const prior=await tx.get(quoteKey(t));if(prior!==undefined&&(!same(prior,t)||prior.observedAt>=q.observedAt))return false;
      const evaluated=plan({...snapshot,now:now(),candidates:snapshot.candidates.filter(c=>same(c,t)),quotes:[q]})[0];if(evaluated?.status!=='reuse'||!live())return false;await tx.put(quoteKey(t),q);return true;});
     if(published)results[i]={...row,status:'published',display:{price,observedAt,receivedAt,sessionId:row.sessionId,lane:row.lane,fresh:true,provider:v.provider,listing:request.listing,basis:request.basis}};
    }catch{/* preserve prior verified quote */}
   }));
  }));
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);await Promise.all(claims.map(x=>g.settle(x.row.requestKey,x.claim.fence)));}
 if(controller.signal.aborted)for(const r of results)if(r.status==='held')r.status='cancelled';
 return {attempted,results}; // attempted is logical targets, not physical calls
}
module.exports=Object.freeze({tick,SOURCE});

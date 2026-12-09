'use strict';
// Trusted public market observations only. No network adapter or entitlement grant.
const {createHash}=require('node:crypto');
const {gate}=require('./collection-budget-gate-v1.cjs');
const {background}=require('./collection-cadence-v1.cjs');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fields=['market','venue','listing','currency','session','basis'];
const kinds=['index','fx','future'];
function normalize(t){
 if(!t||t.verified!==true||!kinds.includes(t.kind)||!['KR','US'].includes(t.market)||!fields.every(k=>token(t[k]))||!token(t.sessionId)||!int(t.start)||!int(t.end)||!int(t.validUntil)||!int(t.scheduleObservedAt)||t.start>=t.end||t.scheduleObservedAt>t.validUntil)throw Error('MACRO_SCOPE');
 // Exact basis distinguishes indices, FX pair direction, futures expiry or continuous roll rule.
 if(t.kind==='index'&&!/^INDEX:[A-Za-z0-9._-]+$/.test(t.basis)||t.kind==='fx'&&(!/^FX:spot:[A-Z]{3}:[A-Z]{3}$/.test(t.basis)||t.basis.split(':')[2]===t.currency||t.basis.split(':')[3]!==t.currency)||t.kind==='future'&&!/^FUTURE:(?:contract:\d{4}(?:0[1-9]|1[0-2])|continuous:[A-Za-z0-9._-]+)$/.test(t.basis))throw Error('MACRO_BASIS');
 if(t.previousCloseAt!==undefined&&(!int(t.previousCloseAt)||t.previousCloseAt===0||t.previousCloseAt>=t.start))throw Error("MACRO_PRIOR_CLOSE");
 return {kind:t.kind,...(verifiedDay(t.tradingDay)?{tradingDay:t.tradingDay}:{}),...(t.previousCloseAt!==undefined?{previousCloseAt:t.previousCloseAt}:{}),...Object.fromEntries(fields.map(k=>[k,t[k]])),sessionId:t.sessionId,start:t.start,end:t.end,validUntil:t.validUntil,scheduleObservedAt:t.scheduleObservedAt};
}
const identity=t=>[t.kind,...fields.map(k=>t[k])];
const verifiedDay=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function previousDisplayTarget(target,current,n){
 const p=target?.priorSession;
 if(p?.verified!==true||!verifiedDay(p.tradingDay)||!token(p.sessionId)||p.sessionId===current.sessionId||
    ![p.start,p.end].every(int)||p.start>=p.end||p.end>n||p.end>current.start||
    verifiedDay(target.tradingDay)&&p.tradingDay>=target.tradingDay)return null;
 return {...current,sessionId:p.sessionId,start:p.start,end:p.end};
}

const key=t=>'routed-macro-v1:'+hash(identity(t));
const ttl=(t,foreground)=>foreground?60000:t.kind==='index'?background.marketIndex:background.fxFutures;
const live=(t,n)=>int(n)&&t.start<=n&&n<t.end&&t.scheduleObservedAt<=n&&n<=t.validUntil;
function valid(t,v,n){return v?.verified===true&&identity(t).every((x,i)=>identity(v)[i]===x)&&v.sessionId===t.sessionId&&int(v.observedAt)&&int(v.receivedAt)&&v.observedAt>=t.start&&v.observedAt<t.end&&v.observedAt<=v.receivedAt&&v.receivedAt<=n&&(v.storedAt===undefined||int(v.storedAt)&&v.receivedAt<=v.storedAt&&v.storedAt<=n)&&typeof v.price==='number'&&Number.isFinite(v.price)&&v.price>0&&token(v.provider)&&!/^nh(?:$|[-_])/i.test(v.provider);}
function fresh(t,v,n,foreground){return live(t,n)&&valid(t,v,n)&&n-v.observedAt<ttl(t,foreground);}
async function readSaved(storage,target,{now=Date.now,foreground=true,allowPriorDisplay=false}={}){
 const t=normalize(target),n=now(),v=await storage.transaction(tx=>tx.get(key(t)));
 if(!valid(t,v,n)){
  const prior=allowPriorDisplay&&t.scheduleObservedAt<=n&&n<t.validUntil?previousDisplayTarget(target,t,n):null;
  if(!prior||!valid(prior,v,n)||v.tradingDay!==undefined&&v.tradingDay!==target.priorSession.tradingDay)return null;
  // A verified prior session can be displayed but must not satisfy freshness,
  // return a change comparison, or become a canonical strategy input.
  const {previousClose,previousCloseAt,previousCloseVerified,nativeUntil,...rest}=v;
  return {...rest,tradingDay:target.priorSession.tradingDay,fresh:false,historicalReference:true};
 }
 const {previousClose,previousCloseAt,previousCloseVerified,...rest}=v;
 if(t.tradingDay&&v.tradingDay&&v.tradingDay!==t.tradingDay)return null;
 if(allowPriorDisplay&&!fresh(t,v,n,foreground)&&verifiedDay(t.tradingDay)&&t.scheduleObservedAt<=n&&n<t.validUntil){
  const {previousClose,previousCloseAt,previousCloseVerified,nativeUntil,...rest}=v;
  return {...rest,tradingDay:t.tradingDay,fresh:false,historicalReference:true};
 }
 const comparison=t.previousCloseAt!==undefined&&previousCloseVerified===true&&previousCloseAt===t.previousCloseAt&&Number.isFinite(previousClose)&&previousClose>0;
 return {...rest,...(comparison?{previousClose,previousCloseAt,previousCloseVerified:true}:{}),fresh:fresh(t,v,n,foreground)};
}
async function tick(input,{storage,router,now=Date.now,signal,limit=100}={}){
 if(typeof storage?.transaction!=='function'||typeof router?.readMany!=='function'||!Number.isInteger(limit)||limit<1||limit>100||!Array.isArray(input?.targets)||input.targets.length>100||!['KR','US'].includes(input.market)||!['index','fxFutures'].includes(input.group)||input.foreground!==undefined&&typeof input.foreground!=='boolean')throw Error('MACRO_CONFIG');
 const targets=input.targets.map(normalize),foreground=input.foreground===true;
 if(targets.some(t=>t.market!==input.market||(input.group==='index')!==(t.kind==='index'))||new Set(targets.map(key)).size!==targets.length)throw Error('MACRO_SCOPE');
 const g=gate(storage,{now}),results=targets.map(t=>({kind:t.kind,listing:t.listing,status:'pending',display:null})),claims=[];
 try{
  for(let i=0;i<targets.length;i++){
   const t=targets[i],r=results[i],n=now();if(signal?.aborted){r.status='cancelled';continue;}
   const prior=await readSaved(storage,{...t,verified:true},{now,foreground});r.display=prior;
   if(!live(t,n)){r.status='session-hold';continue;}if(prior?.fresh){r.status='reuse';continue;}if(claims.length>=limit){r.status='tick-limit';continue;}
   const requestKey=hash(['routed-macro-v1',identity(t),t.sessionId]),claim=await g.claimRoutedQuote({requestKey,sessionEnd:t.end});
   if(claim.status!=='reserved'){r.status=claim.status;continue;}
   const request={operation:'publicQuote',...Object.fromEntries(fields.map(k=>[k,t[k]])),maxAgeMs:ttl(t,foreground)-1,notBefore:t.start,...(t.previousCloseAt!==undefined?{previousCloseAt:t.previousCloseAt}:{})};
   const item={i,t,r,claim,requestKey,request};claims.push(item);r.status='held';
   // Another process may have published after the initial read and before our claim.
   const again=await readSaved(storage,{...t,verified:true},{now,foreground});if(again?.fresh){r.display=again;r.status='reuse';}
  }
  const active=claims.filter(x=>x.r.status==='held'&&!signal?.aborted&&now()<x.claim.until&&live(x.t,now()));
  // Provider router owns physical admission, timeout, batching and quota.
  let out=[];if(active.length)try{out=await router.readMany(active.map(x=>x.request),{signal,priority:foreground?2:1});}catch{}
  if(Array.isArray(out)&&out.length===active.length)await Promise.all(active.map(async(x,j)=>{
   const {t,r,claim,requestKey,request}=x,v=out[j],n=now();if(signal?.aborted||!live(t,n)||n>=claim.until||v?.status!=='observation'||!Object.keys(request).every(k=>v.request?.[k]===request[k]))return;
   const q={...(t.tradingDay?{tradingDay:t.tradingDay}:{}),...Object.fromEntries(['kind',...fields,'sessionId'].map(k=>[k,t[k]])),price:v.value?.price,observedAt:v.value?.observedAt,receivedAt:n,provider:v.provider,verified:true};
   if(t.previousCloseAt!==undefined&&v.value?.previousCloseVerified===true&&v.value.previousCloseAt===t.previousCloseAt&&Number.isFinite(v.value.previousClose)&&v.value.previousClose>0)Object.assign(q,{previousClose:v.value.previousClose,previousCloseAt:t.previousCloseAt,previousCloseVerified:true});
   if(!fresh(t,q,n,foreground))return;
   try{const ok=await g.publishQuote(requestKey,claim.fence,async tx=>{if(signal?.aborted||!fresh(t,q,now(),foreground))return false;const old=await tx.get(key(t));if(old!==undefined&&(!int(old.observedAt)||old.observedAt>=q.observedAt))return false;await tx.put(key(t),{...q,storedAt:now()});return true;});if(ok){r.status='published';r.display={...q,fresh:true};}}catch{}
  }));
  if(signal?.aborted)for(const r of results)if(r.status==='held')r.status='cancelled';
  return {results,attempted:active.length};
 }finally{await Promise.all(claims.map(x=>g.settle(x.requestKey,x.claim.fence)));}
}
module.exports=Object.freeze({tick,readSaved,snapshotKey:key});

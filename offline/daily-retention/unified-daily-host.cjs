'use strict';
// Trusted server host only. No environment binding, new scheduler or network address.
// Public reads use the existing adaptive router; NH must keep its separate authenticated, metered route.
const {createHash}=require('node:crypto');
const period=300000;
const cadence=Object.freeze({index:1800000,'sector-etf':3600000,theme:3600000,watch:3600000,holding:1800000,day:1800000,swing:3600000});
const ident=['market','venue','listing','currency','session','basis'];
const purposes=Object.keys(cadence), permitted=new Set(['nh','krx','fred','yahoo','naver','daum']);
const asTime=x=>Number.isSafeInteger(x)&&x>=0;
const day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const tok=x=>typeof x==='string'&&/^[a-zA-Z0-9.:_=-]{1,96}$/.test(x);
const basis=x=>/^(?:EQUITY|ETF):(?:raw|split-adjusted|total-return)$|^INDEX:[A-Za-z0-9._-]+$/.test(x);
const equal=(a,b,ks)=>ks.every(k=>a?.[k]===b?.[k]);
const clean=r=>Object.fromEntries(ident.map(k=>[k,r[k]]));
const readyDays=a=>Array.isArray(a)&&a.length>0&&a.length<=120&&a.every((d,i)=>day(d)&&(!i||a[i-1]<d));
const validCalendar=(c,t,n)=>c?.verified===true&&equal(c,t,['market','venue','session'])&&asTime(c.validUntil)&&c.validUntil>n&&asTime(c.storedReadyAt)&&c.storedReadyAt<=n&&readyDays(c.days)&&(c.version===undefined||tok(c.version))&&
 (c.correction===undefined||(c.correction?.verified===true&&permitted.has(c.correction.provider)&&
 (c.correction.version===undefined||tok(c.correction.version))&&readyDays(c.correction.days)));
const right=(x,t,p,n)=>x?.approved===true&&x.read===true&&x.automation===true&&x.storage===true&&x.provider===p&&
 equal(x,t,ident)&&tok(x.evidenceRef)&&asTime(x.validUntil)&&n<x.validUntil&&
 (p!=='nh'||(x.retention?.approved===true&&x.retention.enforcementVerified===true&&x.retention.basis==='storedAt'&&
 tok(x.retention.version)&&asTime(x.retention.validUntil)&&n<x.retention.validUntil&&
 Number.isSafeInteger(x.retention.maxAgeMs)&&x.retention.maxAgeMs>0));
const orderOf=t=>Math.max(...t.purposes.map(k=>['index','holding','day'].includes(k)?2:1));
const sane=b=>b&&day(b.day)&&['open','high','low','close'].every(k=>Number.isFinite(b[k])&&b[k]>0)&&
 b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close)&&Number.isFinite(b.volume)&&b.volume>=0;
const planVersion=(t,c)=>createHash('sha256').update(JSON.stringify([
 ...ident.map(k=>t[k]),t.providers,t.preferred??null,c.version??null,c.days,
 c.correction?.verified===true?[c.correction.provider,c.correction.version??null,c.days.filter(d=>c.correction.days?.includes?.(d))]:null
])).digest('hex');
function dailyAffordableWindows({ceiling,usage,now}={}){
 if(!Number.isInteger(ceiling)||ceiling<1||ceiling>4||!asTime(now)||usage?.verified!==true||usage.basis!=='account-headroom'||
 !asTime(usage.validUntil)||usage.validUntil<=now||!Array.isArray(usage.resources)||!usage.resources.length||usage.resources.length>16||
 new Set(usage.resources.map(r=>r?.name)).size!==usage.resources.length||
 usage.resources.some(r=>!tok(r?.name)||!asTime(r.remaining)||!asTime(r.requiredRemaining)||!asTime(r.perJobUpper)||r.perJobUpper<1))return 0;
 return Math.min(ceiling,...usage.resources.map(r=>Math.max(0,Math.floor((r.remaining-r.requiredRemaining)/r.perJobUpper))));
}
const sameDays=(a,b)=>a.length===b.length&&a.every((d,i)=>b[i]===d);
function createUnifiedDailyHost({enabled=false,targets,store,cadenceStore,publicRouter,readNhRange,readNhRangeSupportsDispatchGuard=false,loadSchedule,loadGrant,authorize,admitNext,budgetForTick,now=Date.now,maxDispatches=1,maxRange=16}={}){
 if(typeof enabled!=='boolean'||!Array.isArray(targets)||targets.length>200||!store||
 typeof store.read!=='function'||typeof store.commit!=='function'||![cadenceStore?.read,cadenceStore?.claim,cadenceStore?.finish].every(x=>typeof x==='function')||typeof publicRouter?.rankDaily!=='function'||
 typeof publicRouter?.readDailyFrom!=='function'||![loadSchedule,loadGrant,authorize,admitNext,budgetForTick,now].every(x=>typeof x==='function')||
 (readNhRange!==undefined&&typeof readNhRange!=='function')||typeof readNhRangeSupportsDispatchGuard!=='boolean'||!Number.isInteger(maxDispatches)||maxDispatches<1||maxDispatches>4||
 !Number.isInteger(maxRange)||maxRange<1||maxRange>32)throw Error('DAILY_HOST_CONFIG');
 const registry=new Map(),unique=new Set();
 for(const x of targets){
  if(!tok(x?.id)||registry.has(x.id)||!ident.every(k=>tok(x[k]))||!['KR','US'].includes(x.market)||
   !['USD','KRW'].includes(x.currency)||!basis(x.basis)||x.session!=='REGULAR'||!Array.isArray(x.providers)||!x.providers.length||
   x.providers.length>permitted.size||x.providers.some(p=>!permitted.has(p))||new Set(x.providers).size!==x.providers.length||
   !Array.isArray(x.purposes)||!x.purposes.length||x.purposes.some(p=>!purposes.includes(p))||new Set(x.purposes).size!==x.purposes.length||
   (x.preferred!==undefined&&!x.providers.includes(x.preferred)))throw Error('DAILY_TARGET_CONFIG');
  const k=JSON.stringify(ident.map(q=>x[q]));if(unique.has(k))throw Error('DAILY_TARGET_DUPLICATE');unique.add(k);
  const value=structuredClone({id:x.id,...clean(x),providers:x.providers,purposes:x.purposes,preferred:x.preferred});
  registry.set(x.id,value);
 }
 let ticking=false;
 const scope=(t,provider)=>({...clean(t),provider});
 const route=(t,days)=>({operation:'publicDaily',...clean(t),days});
 async function grants(t,n){
  const active=[];
  for(const name of t.providers){const g=await loadGrant(scope(t,name),n);if(right(g,t,name,now())&&(name!=='nh'||readNhRange&&readNhRangeSupportsDispatchGuard))active.push(name);}
  return active;
 }
 function providerOrder(t,days,legal){
  const rank=publicRouter.rankDaily(route(t,days));
  // Keep the measured public ranking; a dedicated NH lane cannot be forced
  // ahead of it by a static preference. Both remain scoped by the grants.
  return [...new Set([...rank,...t.providers])].filter(p=>legal.includes(p));
 }
 async function cached(t,provider,days,signal){
  const map=new Map();map.excluded=new Set();map.expired=new Set();
  for(let i=0;i<days.length;i+=32){
   if(signal?.aborted)return null;
   const chunk=days.slice(i,i+32),r=await store.read(scope(t,provider),chunk,{signal});
   if(r?.status!=='ready'||!Array.isArray(r.rows)||r.rows.length>chunk.length)return null;
   if(r.excludedDays!==undefined){
    if(!Array.isArray(r.excludedDays)||r.excludedDays.length>chunk.length||new Set(r.excludedDays).size!==r.excludedDays.length||
       r.excludedDays.some(day=>!chunk.includes(day)))return null;
    for(const d of r.excludedDays)map.excluded.add(d);
   }
   if(r.expiredDays!==undefined){
    if(!Array.isArray(r.expiredDays)||r.expiredDays.length>chunk.length||r.expiredDays.some(day=>!chunk.includes(day)||!map.excluded.has(day)))return null;
    for(const d of r.expiredDays)map.expired.add(d);
   }
   for(const b of r.rows){if(!sane(b)||!chunk.includes(b.day)||map.has(b.day)||map.excluded.has(b.day))return null;map.set(b.day,b);}
  }
  return map;
 }
 const view=(t,provider,days,rows,status)=>({status,targetId:t.id,series:scope(t,provider),
   rows:days.flatMap(d=>rows.has(d)?[rows.get(d)]:[]),missing:days.filter(d=>!rows.has(d)&&!rows.excluded.has(d)),...(rows.excluded.size?{excludedDays:[...rows.excluded]}:{})});
 // Different provider responses remain separate; expose a single same-source
 // timeline per read, never a row-by-row blend, including partial data.
 async function loadStored(t,order,days,signal){
  const cache=[];
  for(const p of order){
   const rows=await cached(t,p,days,signal);
   if(rows===null)return {status:'stored-unverified'}; // do not fetch past unknown/corrupt storage state
   cache.push({p,rows});
   if(rows.size===days.length)return {status:'complete',entry:{p,rows}};
  }
  return {status:'incomplete',cache};
 }
 function range(days,rows,l,blocked=new Set()){
  // Smallest contiguous calendar-index gap. Prioritize the latest uncovered
  // completed session; holiday gaps are not requests for additional days.
  const excluded=d=>rows.has(d)||rows.excluded.has(d)||blocked.has(d);
  let end=days.length-1;while(end>=0&&excluded(days[end]))end--;
  if(end<0)return [];
  let start=end;while(start>0&&!excluded(days[start-1])&&end-start+1<l)start--;
  return days.slice(start,end+1);
 }
 const revise=(c,provider)=>c.correction?.verified===true&&c.correction.provider===provider&&Array.isArray(c.correction.days)
  ?c.days.filter(d=>c.correction.days.includes(d)): [];
 async function readSaved(viewer,targetId,{signal}={}){
  const t=registry.get(targetId),n=now();
  if(!enabled||!t||signal?.aborted||await authorize('view',t,viewer,n)!==true)return {status:'denied'};
  const c=await loadSchedule(t,n);
  if(!validCalendar(c,t,now()))return {status:'not-ready'};
  // Read only. No router calls (including ranking) needed by viewers.
  const legal=await grants(t,now()),order=[...new Set([t.preferred,...t.providers])].filter(p=>legal.includes(p));
  const v=await loadStored(t,order,c.days,signal);
  if(signal?.aborted||!validCalendar(c,t,now())||await authorize('view',t,viewer,now())!==true)return {status:'denied'};
  if(v.status==='complete'){
   if(!right(await loadGrant(scope(t,v.entry.p),now()),t,v.entry.p,now()))return {status:'denied'};
   return view(t,v.entry.p,c.days,v.entry.rows,revise(c,v.entry.p).length?'correction-review-required':'stored');
  }
  const best=v.cache?.filter(e=>e.rows.size||e.rows.excluded.size).sort((a,b)=>b.rows.size-a.rows.size)[0];
  if(best&&!right(await loadGrant(scope(t,best.p),now()),t,best.p,now()))return {status:'denied'};
  return best?view(t,best.p,c.days,best.rows,best.rows.excluded.size?'retention-limited':'partial-stored'):{status:v.status==='stored-unverified'?v.status:'not-ready'};
 }
 async function tick(event,{signal}={}){
  const n=now();
  if(!enabled)return {status:'disabled',results:[]};
  if(ticking||!asTime(n)||event?.cron!=='*/5 * * * *'||!asTime(event.scheduledTime)||event.scheduledTime%period!==0||
     event.scheduledTime>n||n-event.scheduledTime>=period||signal?.aborted||await authorize('scheduled',null,null,n)!==true||ticking)return {status:'held',results:[]};
  ticking=true;
  const results=[];let attempts=0;
  try{
   const allowedWindows=await budgetForTick({event,ceiling:maxDispatches,at:now()});
   const budget=Number.isInteger(allowedWindows)&&allowedWindows>=0&&allowedWindows<=maxDispatches?allowedWindows:0;
   if(!budget)return {status:'held',reason:'shared-budget-unverified',requestedWindows:0,results};
   const candidates=[];
   for(const t of registry.values()){
    try{const c=await loadSchedule(t,n);
     if(!validCalendar(c,t,now()))continue;
     const intervalMs=Math.min(...t.purposes.map(p=>cadence[p]));
     candidates.push({t,c,intervalMs,key:{targetId:t.id,calendarVersion:planVersion(t,c)}});
    }catch{}
   }
   const eligible=[];
   for(let i=0;i<candidates.length;i+=32){
    const chunk=candidates.slice(i,i+32), q=await cadenceStore.read(chunk.map(x=>x.key),{signal});
    if(q?.status!=='ready'||!Array.isArray(q.states)||q.states.length!==chunk.length)
     return {status:'held',reason:'cadence-state-unverified',requestedWindows:0,results};
    chunk.forEach((entry,j)=>{
     const state=q.states[j];
     // Complete is a bounded recheck marker, not a proof rows still exist.
     if(state?.leaseUntil>n||state?.nextEligibleAt>n)return;
     const old=state?.lastAttemptAt||0;
     eligible.push({...entry,old,deadline:old?Math.max(state.nextEligibleAt??0,old):Math.min(n,entry.c.storedReadyAt)});
    });
   }
   // Oldest eligible deadline first. Priorities break ties, never let a
   // failing high-priority name stay in front indefinitely.
   eligible.sort((a,b)=>a.deadline-b.deadline||a.old-b.old||orderOf(b.t)-orderOf(a.t)||a.t.id.localeCompare(b.t.id));
   for(const {t,c,intervalMs,key} of eligible.slice(0,Math.max(4,budget*2))){
    if(signal?.aborted||now()-event.scheduledTime>=period||attempts>=budget)break;
    const claim=await cadenceStore.claim(key,{intervalMs,signal});
    if(claim?.status!=='claimed')continue;
    let state='held',proof;
    const note=(status,x={})=>{
     const next=status==='reused'||status==='stored'||status==='correction-no-value-change'?'complete':
       status==='partial-stored'?'partial':status==='source-unavailable'||status==='save-unverified'||status==='unverified'?'failure':'held';
     state=next;results.push({targetId:t.id,status,...x});
    };
    const live=(at,inner)=>!signal?.aborted&&!inner?.aborted&&at<claim.leaseUntil&&at-event.scheduledTime<period&&validCalendar(c,t,at);
    const currentCollection=async(p,inner)=>{
     if(!live(now(),inner))return false;
     const fresh=await loadSchedule(t,now()),grant=await loadGrant(scope(t,p),now());
     if(!validCalendar(fresh,t,now())||planVersion(t,fresh)!==key.calendarVersion||!right(grant,t,p,now()))return false;
     if(await authorize('scheduled',null,null,now())!==true||await authorize('collect',t,null,now())!==true)return false;
     const end=now();
     return live(end,inner)&&validCalendar(fresh,t,end)&&right(grant,t,p,end);
    };
    try{
     if(await authorize('collect',t,null,now())!==true){note('denied');continue;}
     const legal=await grants(t,now()),q=providerOrder(t,c.days,legal);
     if(!q.length){note('no-authorized-provider');continue;}
     const v=await loadStored(t,q,c.days,signal);
     if(v.status==='stored-unverified'){note(v.status);continue;}
     const correction=v.status==='complete'?revise(c,v.entry.p).slice(-maxRange):[];
     if(v.status==='complete'&&!correction.length){
      if(!await currentCollection(v.entry.p,signal)){note('authorization-held');continue;}
      note('reused',{provider:v.entry.p,rows:v.entry.rows.size});continue;
     }
     const excludedByExpiry=new Set((v.cache??[]).flatMap(x=>[...x.rows.expired]));
     // Alternate providers do not bypass an NH tombstone for this target.
     // A prior provider with revoked/unknown entitlement is not observable;
     // keep the existing public series readable but do not refetch this target.
     if(t.providers.includes('nh')){
      const nhEntry=v.entry?.p==='nh'?v.entry:v.cache?.find(x=>x.p==='nh');
      const nhRows=nhEntry?.rows??(q.includes('nh')?await cached(t,'nh',c.days,signal):null);
      if(nhRows===null){note('retention-unverified');continue;}
      for(const d of nhRows.expired)excludedByExpiry.add(d);
     }
     const recoverable=d=>!excludedByExpiry.has(d);
     // A verified correction notice never authorizes switching source or
     // replacing an immutable old revision through the ordinary write port.
     let saved=false,last=correction.length?'correction-review-required':'source-unavailable';
     const optionsToRead=correction.length?[v.entry]:v.cache.slice(0,2);
     for(const {p,rows} of optionsToRead){
      if(signal?.aborted||now()>=claim.leaseUntil||now()-event.scheduledTime>=period||attempts>=budget)break;
      const days=(correction.length?correction:range(c.days,rows,maxRange,excludedByExpiry)).filter(recoverable);
      if(!days.length||!right(await loadGrant(scope(t,p),now()),t,p,now()))continue;
      if(p!=='nh'&&!publicRouter.rankDaily(route(t,days)).includes(p))continue;
      if(await admitNext({event,series:scope(t,p),kind:correction.length?'verified-correction':'missing-days',at:now()})!==true){last=correction.length?last:'shared-budget-held';break;}
      // Recheck after the host admission and again inside the reader's
      // actual metered dispatch slot. A queued reader must honor this guard.
      let dispatchDenied=false,dispatchConfirmed=false;
      const guard=async ({signal:inner}={})=>{
       const deny=()=>{dispatchDenied=true;return false;};
       try{
        if(!live(now(),inner))return deny();
        const headroom=await budgetForTick({event,ceiling:maxDispatches,at:now()});
        if(!Number.isInteger(headroom)||headroom<1||headroom>maxDispatches)return deny();
        return await currentCollection(p,inner)||deny();
       }catch{return deny();}
      };
      if(!await guard({signal})){last='authorization-held';continue;}
      attempts++;
      // NH remains on its dedicated authenticated reader. That trusted
      // adapter must use dispatchGuard within its own final metered slot.
      const request=route(t,days),options={signal,priority:orderOf(t),dispatchGuard:async ctx=>{
       dispatchConfirmed=await guard(ctx);return dispatchConfirmed;
      }};
      let response;
      try{response=p==='nh'?await readNhRange(request,options):await publicRouter.readDailyFrom(request,p,options);}
      catch{if(dispatchDenied)last='authorization-held';continue;}
      if(!dispatchConfirmed){last=dispatchDenied?'authorization-held':'source-unavailable';continue;}
      const bars=response?.value?.rows;
      if(response?.status!=='observation'||response.provider!==p||!equal(response.request,request,[...ident,'operation'])||
       !Array.isArray(response.request?.days)||!sameDays(response.request.days,days)||!Array.isArray(bars)||
       !sameDays(bars.map(b=>b?.day),days)||!bars.every(sane))continue;
      if(!await currentCollection(p,signal)){last='authorization-held';break;}
      if(correction.length){
       const changed=bars.filter(b=>!equal(b,rows.get(b.day),['day','open','high','low','close','volume'])).length;
       note(changed?'correction-review-required':'correction-no-value-change',{provider:p,verifiedDays:bars.length,changedDays:changed});
       saved=true;break;
      }
      const written=await store.commit(scope(t,p),bars,{signal,withReceipt:true});
      if(!['stored','reused'].includes(written?.status)){last=written?.status==='conflict'?'correction-review-required':'save-unverified';break;}
      const readback=await cached(t,p,days,signal);
      if(readback===null||readback.size!==days.length||
       bars.some(b=>!equal(b,readback.get(b.day),['day','open','high','low','close','volume']))){last='save-unverified';break;}
      if(!await currentCollection(p,signal)){last='authorization-held';break;}
      if(written.status==='stored'&&written.receipt)proof=written.receipt;
      note(rows.size+days.length===c.days.length?(written.status==='stored'?'stored':'reused'):'partial-stored',
       {provider:p,readback:days.length,remaining:c.days.length-rows.size-days.length});
      saved=true;break;
     }
     if(!saved)note(last==='source-unavailable'&&optionsToRead.some(x=>x.rows.excluded.size)&&optionsToRead.every(x=>!range(c.days,x.rows,maxRange,excludedByExpiry).length)?'retention-limited':last);
    }catch{note('unverified');}
    finally{
     // No false success or storage stamps if publication/readback is unknown.
     try{await cadenceStore.finish(key,claim.token,{status:state,proof});}catch{}
    }
   }
   return {status:signal?.aborted?'cancelled':'processed',requestedWindows:attempts,results};
  }finally{ticking=false;}
 }
 return Object.freeze({tick,readSaved});
}
module.exports=Object.freeze({createUnifiedDailyHost,dailyAffordableWindows,cadence});

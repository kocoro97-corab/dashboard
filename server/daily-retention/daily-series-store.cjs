'use strict';

// Offline-only storage port. The host must verify provider receipt/rights before
// passing commit data; this module does not probe providers or grant rights.
const {createHash}=require('node:crypto');
const SERIES=['market','venue','listing','currency','session','basis','provider'];
const BAR=['day','open','high','low','close','volume'];
const LIMIT=32;
const exact=(v,ks)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:=-]{1,128}$/.test(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const timestamp=x=>Number.isSafeInteger(x)&&x>0;
const price=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const canonical=(v,ks)=>Object.fromEntries(ks.map(k=>[k,v[k]]));
const validSeries=x=>exact(x,SERIES)&&SERIES.every(k=>token(x[k]))&&['KR','US'].includes(x.market)&&
 /^[A-Z]{3}$/.test(x.currency)&&['regular','REGULAR','REGULAR_CLOSE'].includes(x.session);
const validBar=x=>exact(x,BAR)&&day(x.day)&&['open','high','low','close'].every(k=>price(x[k]))&&
 x.high>=Math.max(x.open,x.close,x.low)&&x.low<=Math.min(x.open,x.close)&&
 typeof x.volume==='number'&&Number.isFinite(x.volume)&&x.volume>=0;
const ordered=days=>Array.isArray(days)&&days.length>0&&days.length<=LIMIT&&Array.from(days).every((d,i)=>day(d)&&(!i||days[i-1]<d));
const key=(s,d)=>'unified-daily-series-v1:'+digest([...SERIES.map(k=>s[k]),d]);
const omittedKey=k=>'unified-daily-expiry-v1:'+k.split(':').at(-1);
const markSeal=(k,at,version)=>digest([k,'retention-expired',at,version]);
const validOmission=(k,row,t)=>exact(row,['schemaVersion','expiredAt','policyVersion','seal'])&&row.schemaVersion===1&&
 timestamp(row.expiredAt)&&row.expiredAt<=t&&token(row.policyVersion)&&row.seal===markSeal(k,row.expiredAt,row.policyVersion);
const content=(s,b)=>digest([SERIES.map(k=>s[k]),BAR.map(k=>b[k])]);
// The existing CAS port caps each getMany at 32. Read both the
// payload and expiry marker within one rollback/replay boundary.
async function getExact(tx, keys){
 const result=[];
 for(let i=0;i<keys.length;i+=LIMIT){
  const part=keys.slice(i,i+LIMIT), rows=await tx.getMany(part);
  if(!Array.isArray(rows)||rows.length!==part.length||part.some((_,j)=>!Object.hasOwn(rows,j)))return null;
  result.push(...rows);
 }
 return result;
}
const preserve=(s,d,r,n)=>{
 if(r===undefined)return undefined;
 const nh=s.provider.toLowerCase()==='nh';
 const keys=['schemaVersion','series','bar','storedAt','hash','seal',...(nh?['retainUntil']:[])];
 if(!exact(r,keys)||r.schemaVersion!==(nh?2:1)||
 !validSeries(r.series)||!SERIES.every(k=>r.series[k]===s[k])||!validBar(r.bar)||r.bar.day!==d||
 !timestamp(r.storedAt)||r.storedAt>n||nh&&(!timestamp(r.retainUntil)||r.retainUntil<=r.storedAt)||
 r.hash!==content(s,r.bar)||r.seal!==digest([r.schemaVersion,r.storedAt,r.hash,...(nh?[r.retainUntil]:[])]))return null;
 return canonical(r.bar,BAR);
};

// NH policy is configured by the trusted host, not by a request. Until an
// approved policy and a verified existing cleanup path are wired, no NH I/O.
function retentionWindow(policy,t){
 if(policy?.approved!==true||policy?.enforcementVerified!==true||
    policy.basis!=='storedAt'||!timestamp(policy.validUntil)||t>=policy.validUntil||
    !Number.isSafeInteger(policy.maxAgeMs)||policy.maxAgeMs<=0||!token(policy.version))return null;
 return policy.maxAgeMs;
}
function createDailySeriesStore(storage,{now=Date.now,authorize,loadNhRetention}={}){
 if(typeof storage?.transaction!=='function'||typeof now!=='function'||typeof authorize!=='function'||(loadNhRetention!==undefined&&typeof loadNhRetention!=='function'))throw new TypeError('DAILY_STORE_CONFIG');
 async function consume(series,days,op,bars,signal,withReceipt=false){
  if(!validSeries(series)||!ordered(days))throw new TypeError('DAILY_STORE_SCOPE');
  const s=canonical(series,SERIES), ds=[...days],scope=()=>({series:{...s},days:[...ds]});
  if(signal?.aborted)return {status:'aborted'};
  const rollback=Symbol('daily-store-rollback');
  try{return await storage.transaction(async tx=>{
   const stop=status=>{throw {token:rollback,status};};
   if(typeof tx?.getMany!=='function'||['commit','expire'].includes(op)&&typeof tx?.put!=='function')stop('unavailable');
   if(op==='expire'&&(s.provider.toLowerCase()!=='nh'||typeof tx?.delete!=='function'))stop('expiry-port-unavailable');
   const ro=Object.freeze({getMany:ks=>tx.getMany(ks),...(typeof tx.get==='function'?{get:k=>tx.get(k)}:{})});
   const nh=s.provider.toLowerCase()==='nh';
   const check=async()=>{
    if(signal?.aborted)stop('aborted');
    const t=now();
    if(!timestamp(t))stop('unavailable');
    if(await authorize(ro,op,scope(),t)!==true)stop('denied');
    if(signal?.aborted)stop('aborted');
    const policy=nh?await loadNhRetention?.(ro,scope(),t):null;
    const cap=nh?retentionWindow(policy,now()):null;
    if(signal?.aborted)stop('aborted');
    if(nh&&cap===null)stop('retention-unverified');
    return {t:now(),cap,policy};
   };
   await check();
   const ks=ds.map(d=>key(s,d)), markers=nh?ks.map(omittedKey):[], input=[...ks,...markers];
   const records=await getExact(tx,input), {t,cap,policy}=await check();
   if(!Array.isArray(records)||records.length!==input.length||input.some((_,i)=>!Object.hasOwn(records,i)))stop('unavailable');
   const existing=records.slice(0,ks.length), omissions=records.slice(ks.length);
   if(nh&&omissions.some((r,i)=>r!==undefined&&(!validOmission(markers[i],r,t)||existing[i]!==undefined)))stop('corrupt');
   const rows=ds.map((d,i)=>preserve(s,d,existing[i],t));
   if(rows.some(r=>r===null))stop('corrupt');
   const elapsed=(row,at,max)=>at>=row.retainUntil||at-row.storedAt>=max;
   if(op==='expire'){
    if(policy.eraseApproved!==true)stop('denied');
    const candidates=ks.flatMap((_,i)=>existing[i]!==undefined?[i]:[]);
    if(candidates.some(i=>!elapsed(existing[i],t,cap)))stop('not-expired');
    // Payload deletion and separate minimal marker must commit together.
    for(const i of candidates){
     await tx.put(markers[i],{schemaVersion:1,expiredAt:t,policyVersion:policy.version,seal:markSeal(markers[i],t,policy.version)});
     await tx.delete(ks[i]);
    }
    const final=await check();
    if(final.policy.eraseApproved!==true||final.policy.version!==policy.version||candidates.some(i=>!elapsed(existing[i],final.t,final.cap)))stop('denied');
    return {status:'expired',removed:candidates.length};
   }
   if(nh&&existing.some(r=>r&&elapsed(r,t,cap)))stop('retention-expired');
   const held=nh?ds.filter((d,i)=>omissions[i]!==undefined||
    existing[i]===undefined&&(!day(policy.recoverFrom)||d<policy.recoverFrom)):[];
   if(op==='read'){
    const expired=nh?ds.filter((_,i)=>omissions[i]!==undefined):[];
    return {status:'ready',rows:rows.filter(r=>r!==undefined),...(held.length?{excludedDays:held}:{}),...(expired.length?{expiredDays:expired}:{})};
   }
   if(held.length)stop('retention-excluded');
   const conflicts=ds.filter((_,i)=>rows[i]&&content(s,rows[i])!==content(s,bars[i]));
   if(conflicts.length)return {status:'conflict',inserted:0,reused:0,conflicts};
   const retainUntil=nh?t+cap:null, schemaVersion=nh?2:1;
   if(nh&&!timestamp(retainUntil))stop('retention-unverified');
   let inserted=0,reused=0;const seals=[];
   for(let i=0;i<ks.length;i++){
    if(rows[i]){reused++;continue;}
    if(signal?.aborted)stop('aborted');
    const b=bars[i],hash=content(s,b);
    await tx.put(ks[i],{schemaVersion,series:s,bar:b,storedAt:t,hash,...(nh?{retainUntil}:{}),seal:digest([schemaVersion,t,hash,...(nh?[retainUntil]:[])])});
    inserted++;if(withReceipt)seals.push({day:b.day,hash});
   }
   const final=await check();
   if(nh&&(final.t>=retainUntil||final.t-t>=final.cap||existing.some(r=>r&&elapsed(r,final.t,final.cap))))stop('retention-expired');
   if(nh&&ds.some((d,i)=>existing[i]===undefined&&(!day(final.policy.recoverFrom)||d<final.policy.recoverFrom)))stop('retention-excluded');
   return {status:inserted?'stored':'reused',inserted,reused,...(withReceipt&&inserted?{receipt:{series:s,storedAt:t,seals}}:{})};
  });}catch(e){return {status:e?.token===rollback?e.status:'unavailable'};}
 }
 return Object.freeze({
  read:(series,days,{signal}={})=>consume(series,days,'read',null,signal),
  expire:(series,days,{signal}={})=>consume(series,days,'expire',null,signal),
  // Re-read only written keys from the caller's existing scheduler transaction.
  async verifyStored(tx,_claim,proof,attemptedAt){
   const s=proof?.series, t=now();
   if(!validSeries(s)||typeof tx?.getMany!=='function'||!timestamp(t)||!timestamp(attemptedAt)||
      !timestamp(proof?.storedAt)||proof.storedAt<attemptedAt||proof.storedAt>t||!Array.isArray(proof.seals)||
      !ordered(proof.seals.map(x=>x?.day))||!proof.seals.every(x=>x&&/^[a-f0-9]{64}$/.test(x.hash)))return false;
   const days=proof.seals.map(x=>x.day);
   const scope={series:{...s},days};
   const nh=s.provider.toLowerCase()==='nh';
   if(nh&&retentionWindow(await loadNhRetention?.(tx,scope,t),now())===null)return false;
   if(await authorize(tx,'read',{series:{...s},days},t)!==true)return false;
   const keys=days.map(d=>key(s,d)), data=await getExact(tx,nh?[...keys,...keys.map(omittedKey)]:keys);
   if(!Array.isArray(data)||data.length!==(nh?2:1)*days.length||nh&&keys.some((_,i)=>!Object.hasOwn(data,keys.length+i)||data[keys.length+i]!==undefined))return false;
   const rows=data.slice(0,days.length);
   const valid=Array.isArray(rows)&&rows.length===days.length&&days.every((d,i)=>preserve(s,d,rows[i],t)&&
    rows[i].storedAt===proof.storedAt&&rows[i].hash===proof.seals[i].hash)&&await authorize(tx,'read',{series:{...s},days},now())===true;
   if(!valid)return false;
   if(nh){
    const at=now(),cap=retentionWindow(await loadNhRetention?.(tx,scope,at),now());
    if(cap===null||now()-proof.storedAt>=cap||rows.some(r=>now()>=r.retainUntil))return false;
   }
   return {storedAt:proof.storedAt};
  },
  commit:(series,bars,{signal,withReceipt=false}={})=>{
   if(!Array.isArray(bars)||bars.length>LIMIT||!Array.from(bars).every(validBar))throw new TypeError('DAILY_STORE_BAR');
   const immutable=bars.map(b=>canonical(b,BAR));
   return consume(series,immutable.map(b=>b.day),'commit',immutable,signal,withReceipt);
  }
 });
}
module.exports=Object.freeze({createDailySeriesStore});

'use strict';
// Trusted host only. Reuse AB51 validation; all physical pages go through AB48 shared runtime.
const {createHash}=require('node:crypto');
const {gate}=require('./collection-budget-gate-v1.cjs');
const {createWindowCollector}=require('./news-disclosure-coverage.cjs');
const {PROVIDERS,retryAfterMs}=require('./news-disclosure-adapter.cjs');
const {pruneArchive,fullDayStart}=require('./news-retention-v1.cjs');
const token=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,96}$/.test(s);
const time=n=>Number.isSafeInteger(n)&&n>=0;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function createArchiveRuntime(storage,{targets,read,now=Date.now}={}){
 if(!Array.isArray(targets)||!targets.length||targets.length>20||typeof read!=='function')throw Error('ARCHIVE_CONFIG');
 const config=new Map();for(const raw of targets){const t=structuredClone(raw);if(!token(t.id)||!token(t.scope)||!Object.values(PROVIDERS).includes(t.provider)||!t.contract||!time(t.contract.validUntil)||config.has(t.id)||[...config.values()].some(x=>x.provider===t.provider&&x.scope===t.scope))throw Error('ARCHIVE_TARGET');config.set(t.id,t);}
 const approved=t=>t.contract.readAllowed===true&&t.contract.automationAllowed===true&&t.contract.storageAllowed===true&&now()<t.contract.validUntil;
 const get=id=>{const t=config.get(id);if(!t)throw Error('ARCHIVE_TARGET');return t;};
 const streamKey=t=>'news-archive-v1:'+hash([t.provider,t.scope]);const cooldownKey=t=>'news-archive-cooldown-v1:'+t.provider;
 const g=gate(storage,{now});
 async function cooldown(t){return storage.transaction(async tx=>(await tx.get(cooldownKey(t)))??0);}
 async function readPage(q,{signal,request}={}){const t=get(q.targetId);if(!approved(t)||signal?.aborted||q.provider!==t.provider||q.scope!==t.scope)throw Error('ARCHIVE_HOLD');if(now()<await cooldown(t))throw Error('ARCHIVE_COOLDOWN');if(!approved(t)||signal?.aborted)throw Error('ARCHIVE_HOLD');const r=await request(q,{signal});if(r?.httpStatus===429||r?.httpStatus===503){const at=now(),delay=retryAfterMs(r.retryAfter,at)??60000;await storage.transaction(async tx=>{const k=cooldownKey(t),old=await tx.get(k)??0;await tx.put(k,Math.max(old,Math.min(Number.MAX_SAFE_INTEGER,at+delay)));});}if(!approved(t)||signal?.aborted)throw Error('ARCHIVE_HOLD');return r;}
 async function prune(tx,t){const key=streamKey(t),old=await tx.get(key);if(!old)return null;const next=pruneArchive(old,now());if(JSON.stringify(old)!==JSON.stringify(next))await tx.put(key,next);return next;}
 async function readArchive(id){const t=get(id);const a=await storage.transaction(tx=>prune(tx,t));return approved(t)?pruneArchive(a,now()):null;}
 async function sweepExpired(){return storage.transaction(async tx=>{for(const t of config.values())await prune(tx,t);return {status:'swept'};});}
 async function scan(id,start,end,{signal}={}){const t=get(id);if(!approved(t)||signal?.aborted)return {status:'HOLD',complete:false};if(t.provider===PROVIDERS.NEWS&&start<fullDayStart(now())){await storage.transaction(tx=>prune(tx,t));return {status:'RETENTION_WINDOW_HOLD',complete:false};}const req=hash(['archive',t.provider,t.scope]);const claim=await g.claimRoutedQuote({requestKey:req,sessionEnd:t.contract.validUntil});if(claim.status!=='reserved')return {status:claim.status,complete:false};
 try{const initial=await storage.transaction(async tx=>({stream:await prune(tx,t),until:await tx.get(cooldownKey(t))??0}));if(now()<initial.until)return {status:'COOLDOWN',complete:false,nextAt:initial.until};let state={version:1,streams:initial.stream?[initial.stream]:[],cooldowns:[]};let dirty=false;const valid=()=>approved(t)&&!signal?.aborted&&now()<claim.until;
 const collector=createWindowCollector({clock:now,maxPages:20,maxRecords:10000,store:{read:()=>structuredClone(state),commit:next=>{state=structuredClone(next);dirty=true;}},transport:async q=>{if(!valid())throw Error('ARCHIVE_HOLD');const r=await read({...q,targetId:id},{signal});if(!valid())throw Error('ARCHIVE_HOLD');return r;}});
 const result=await collector.scan(t.provider,t.scope,start,end);if(!valid())return {status:'HOLD',complete:false};if(!dirty)return result;
 const next=pruneArchive(state.streams[0],now());if(t.provider===PROVIDERS.NEWS&&next?.records.length!==state.streams[0]?.records.length)return {status:'RETENTION_OR_FUTURE_HOLD',complete:false};if(!next||Buffer.byteLength(JSON.stringify(next))>8_000_000)return {status:'ARCHIVE_CAP',complete:false};
 const ok=await g.publishQuote(req,claim.fence,async tx=>{if(!valid())return false;if(t.provider===PROVIDERS.NEWS&&start<fullDayStart(now()))return false;await tx.put(streamKey(t),pruneArchive(next,now()));return true;});return ok?result:{status:'HOLD',complete:false};
 }finally{await g.settle(req,claim.fence);}}
 return Object.freeze({scan,readArchive,readPage,sweepExpired});
}
module.exports=Object.freeze({createArchiveRuntime});

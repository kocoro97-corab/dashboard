'use strict';
// Trusted server-only adapter to the existing transactional KV store. No routes.
const {createHash}=require('node:crypto');
const daily=require('./strategy-review.cjs'),intra=require('./intraday-review.cjs');
const isIntraday=s=>s?.mode==='intraday';
const seal=s=>isIntraday(s)?intra.sealIntraday(s):daily.seal(s);
const verify=s=>isIntraday(s?.signal)?intra.verifyIntraday(s):daily.verify(s);
const evaluate=(s,i)=>isIntraday(s.signal)?intra.evaluateIntraday(s,i):daily.evaluate(s,i);
const version=s=>isIntraday(s.signal)?'intraday-v1/store-v5-availability-order':modelVersion;
const ok=(v,m)=>{if(!v)throw Error(m);};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const token=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const modelVersion='next-open-long-v1/store-v2';
function decode(w){ok(w&&typeof w.text==='string'&&hash(w.text)===w.digest,'REVIEW_CORRUPT');return JSON.parse(w.text);}
function wrap(v){const text=JSON.stringify(v);return {text,digest:hash(text)};}
function createReviewStore({storage,authorize,verifyEvidence,readSaved,now=Date.now}={}){
 ok(typeof storage?.transaction==='function'&&[authorize,verifyEvidence,readSaved,now].every(f=>typeof f==='function'),'REVIEW_CONFIG');
 const key=(owner,id)=>{ok(typeof owner==='string'&&owner.length>0&&owner.length<=256&&token(id),'REVIEW_SCOPE');return 'strategy-review:v2:'+hash([owner,id]);};
 async function auth(owner,action){ok(await authorize(owner,action)===true,'REVIEW_DENIED');}
 const clock=()=>{const t=now();ok(stamp(t),'REVIEW_CLOCK');return t;};
 async function load(tx,k){const w=await tx.get(k);if(w===undefined)return null;const x=decode(w);verify(x.snapshot);return x;}
 // No caller timestamp: record time is assigned by the trusted host.
 async function register(owner,plan){const input=structuredClone(plan);ok(input&&!Object.hasOwn(input,'recordedAt'),'SERVER_RECORD_TIME');const k=key(owner,input.id);await auth(owner,'register');const t=clock();return storage.transaction(async tx=>{
  const old=await load(tx,k);const s=seal({...input,recordedAt:old?old.snapshot.signal.recordedAt:t});
  if(old){ok(old.snapshot.digest===s.digest,'REVIEW_IMMUTABLE');await auth(owner,'register');return old.snapshot;}
  ok(await verifyEvidence(owner,structuredClone(s))===true,'REVIEW_EVIDENCE');await auth(owner,'register');await tx.put(k,wrap({snapshot:s,latest:null}));return s;
 });}
 async function get(owner,id){const k=key(owner,id);await auth(owner,'read');return storage.transaction(async tx=>{const x=await load(tx,k);await auth(owner,'read');return x?.snapshot??null;});}
 // Bind full trusted input, including revision proof and availability flags.
 // Identical inputs at later clock times reuse the original evaluation.
 function fingerprint(snapshot,input){if(isIntraday(snapshot.signal)){const bars=input.bars.slice().sort((a,b)=>a.openAt-b.openAt);return hash([version(snapshot),snapshot.digest,input.calendarVerified,input.priceBasisVerified,input.analysisAllowed,input.proofVersion,input.session,input.session?.closeAt<=input.asOf,input.asOf>=snapshot.signal.entryDeadline,bars,bars.map(b=>b.availableAt<=input.asOf)]);}
 const sessions=input.sessions;const bars=input.bars.slice().sort((a,b)=>String(a.day).localeCompare(String(b.day)));return hash([modelVersion,snapshot.digest,input.calendarVerified,input.priceBasisVerified,input.proofVersion,sessions,sessions.map(s=>s.closeAt<=input.asOf),bars,bars.map(b=>b.availableAt<=input.asOf)]);}
 async function evaluateSaved(owner,id){const k=key(owner,id);await auth(owner,'evaluate');const asOf=clock();const first=await storage.transaction(tx=>load(tx,k));ok(first,'REVIEW_NOT_FOUND');
  // readSaved is a server-owned read-only adapter, not a caller-supplied transport.
  const input=structuredClone(await readSaved(owner,structuredClone(first.snapshot),asOf));const intraday=isIntraday(first.snapshot.signal);ok(input&&token(input.proofVersion)&&Array.isArray(input.bars)&&(intraday?input.session&&typeof input.session==='object':Array.isArray(input.sessions)),'REVIEW_INPUT');input.asOf=asOf;
  ok(intraday?input.bars.length<=1440:input.bars.length<=60&&input.sessions.length<=60,'REVIEW_INPUT_LIMIT');
  await auth(owner,'evaluate');return storage.transaction(async tx=>{
   const x=await load(tx,k);ok(x&&x.snapshot.digest===first.snapshot.digest&&x.latest===first.latest,'REVIEW_CHANGED_RETRY');const prev=x.latest?decode(await tx.get(k+':eval:'+x.latest)):null;
   ok(!prev||hash(prev)===x.latest&&prev.result.digest===x.snapshot.digest,'REVIEW_LINK');
   ok(!prev||asOf>=prev.result.asOf,'REVIEW_TIME_REGRESSION');
   // Validate shape and identity even on a cache hit. Cheap input validation is
   // enforced by the bridge; V1 validates all inputs on actual evaluation.
   if(prev&&prev.inputDigest===fingerprint(x.snapshot,input,prev.result)&&input.calendarVerified===true&&input.priceBasisVerified===true&&(!intraday||input.analysisAllowed===true)){await auth(owner,'evaluate');return {reused:true,ref:x.latest,result:prev.result};}
   const result=evaluate(x.snapshot,input);const record={modelVersion:version(x.snapshot),inputDigest:fingerprint(x.snapshot,input,result),previous:x.latest,result};const ref=hash(record);const ek=k+':eval:'+ref;
   await auth(owner,'evaluate');const existing=await tx.get(ek);if(existing!==undefined)ok(JSON.stringify(decode(existing))===JSON.stringify(record),'REVIEW_CONFLICT');else await tx.put(ek,wrap(record));
   await tx.put(k,wrap({...x,latest:ref}));return {reused:false,ref,result};
  });}
 async function history(owner,id,limit=20){const k=key(owner,id);ok(Number.isInteger(limit)&&limit>=1&&limit<=100,'REVIEW_LIMIT');await auth(owner,'read');return storage.transaction(async tx=>{const x=await load(tx,k);let ref=x?.latest;const out=[],seen=new Set();while(ref&&out.length<limit){ok(!seen.has(ref),'REVIEW_CYCLE');seen.add(ref);const r=decode(await tx.get(k+':eval:'+ref));ok(hash(r)===ref&&r.result.digest===x.snapshot.digest,'REVIEW_LINK');out.push({ref,...r});ref=r.previous;}await auth(owner,'read');return {items:out,hasMore:!!ref};});}
 return Object.freeze({register,get,evaluateSaved,history});
}
module.exports=Object.freeze({createReviewStore});

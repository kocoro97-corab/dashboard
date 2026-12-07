'use strict';
// Immutable historical derived views of published market-close observations.
// Private adapter only: no account data, transport, correction or public route.
const {createHash}=require('node:crypto');
const {repository}=require('./market-close-repository-v1.cjs');
const {createRecalculator}=require('./analysis-collection-bridge-v1.cjs');
const prefix='market-close-derived-v1:',cap=1024*1024;
const hash=x=>createHash('sha256').update(x).digest('hex');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ok=(v,m)=>{if(!v)throw Error(m);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const phaseCore=j=>j.phase==='REGULAR_CLOSE';
function scope(j,s){ok(j&&['KR','US'].includes(j.market)&&/^\d{4}-\d\d-\d\d$/.test(j.day)&&['REGULAR_CLOSE','AFTER_CHECKPOINT','AFTER_CLOSE'].includes(j.phase)&&j.key===`${j.market}:${j.day}:${j.phase}`&&Number.isSafeInteger(j.target)&&j.target>0,'ARCHIVE_JOB');ok(exact(s,['venue','source','basis','methodVersion'])&&[s.source,s.methodVersion].every(token)&&s.basis==='unadjusted'&&(j.market==='KR'?['KRX','NXT','CONSOLIDATED']:['US_VENUE','CONSOLIDATED']).includes(s.venue),'ARCHIVE_SCOPE');return [j.market,j.day,j.phase,s.venue,s.source,s.basis,s.methodVersion];}
const k=(j,s)=>prefix+hash(JSON.stringify(scope(j,s)));
const finiteTree=v=>v===null||typeof v==='string'||typeof v==='boolean'||Number.isFinite(v)||Array.isArray(v)&&v.every(finiteTree)||v&&typeof v==='object'&&Object.values(v).every(finiteTree);
function decode(raw,key){if(raw===undefined)return null;ok(exact(raw,['text','digest'])&&typeof raw.text==='string'&&Buffer.byteLength(raw.text)<=cap&&hash(raw.text)===raw.digest,'ARCHIVE_DAMAGED');const v=JSON.parse(raw.text);ok(exact(v,['key','cutoff','phase','closeRef','rawRef','regularRawRef','regularArchiveRef','inputRef','data'])&&v.key===key&&Number.isSafeInteger(v.cutoff)&&hex(v.closeRef)&&hex(v.rawRef)&&hex(v.inputRef)&&finiteTree(v.data),'ARCHIVE_INVALID');return {...v,ref:raw.digest};}
function match(v,j,b){ok(v.cutoff===j.target&&v.phase===j.phase&&v.closeRef===b.ref&&v.rawRef===b.manifest.rawRef&&v.regularRawRef===b.analysis.regularRawRef,'ARCHIVE_CLOSE_CHANGED');}
function regularInput(j,s,b,input){
 ok(exact(input,['benchmark','series','groups'])&&Array.isArray(input.series)&&Array.isArray(input.groups)&&input.series.length<=500&&input.groups.length<=100,'ARCHIVE_INPUT');
 const day=t=>Number.isSafeInteger(t)&&new Date(t*1000).toISOString().slice(0,10);
 function last(r){ok(r&&Array.isArray(r.times)&&r.times.length>=2&&r.times.length<=1600&&r.times.at(-1)*1000<=j.target&&day(r.times.at(-1))===j.day,'ARCHIVE_CUTOFF');}
 last(input.benchmark);
 const rows=b.raw.rows.filter(r=>r.venue===s.venue&&r.source===s.source),by=new Map(rows.map(r=>[r.symbol,r]));
 ok(rows.length>0&&input.series.length===rows.length,'ARCHIVE_COVERAGE');
 const seen=new Set();for(const r of input.series){last(r);const raw=by.get(r.symbol);ok(raw&&!seen.has(r.symbol)&&r.source===s.source&&r.revision===raw.revision&&Array.isArray(r.bars)&&r.bars.at(-1)===raw.close&&Array.isArray(r.volume)&&r.volume.at(-1)===raw.volume,'ARCHIVE_RAW_MISMATCH');seen.add(r.symbol);}
 const args={market:j.market,source:s.source,basis:s.basis,session:'regular',methodVersion:s.methodVersion,now:j.target,...input};
 // Hash only the analysis-relevant series fields, never caller metadata.
 const clean=r=>[r.market,r.source,r.basis,r.session,r.symbol,r.revision,r.currency,r.lane,r.verified,r.times,r.bars,r.volume];
 const inputRef=hash(JSON.stringify([clean(input.benchmark),input.series.map(clean),input.groups.map(g=>[g.id,g.members])]));
 return {args,inputRef};
}
function createArchive(storage){const repo=repository(storage);
 async function context(j,s,regularJob){const key=k(j,s),b=await repo.readPublished(j);if(!b)return null;let regular=null;
  if(!phaseCore(j)){ok(regularJob?.phase==='REGULAR_CLOSE'&&regularJob.market===j.market&&regularJob.day===j.day&&regularJob.target<j.target,'ARCHIVE_REGULAR_JOB');const rb=await repo.readPublished(regularJob);ok(rb&&rb.manifest.rawRef===b.analysis.regularRawRef,'ARCHIVE_REGULAR_MISMATCH');regular={job:regularJob,b:rb,key:k(regularJob,s)};}
  return {key,b,regular};}
 async function base(tx,c){if(!c.regular)return null;const r=decode(await tx.get(c.regular.key),c.regular.key);ok(r,'ARCHIVE_REGULAR_MISSING');match(r,c.regular.job,c.regular.b);return r;}
 async function readSavedContext(job,selection,{regularJob=null}={}){const j=structuredClone(job),s=structuredClone(selection);const c=await context(j,s,structuredClone(regularJob));if(!c)return null;return storage.transaction(async tx=>{const v=decode(await tx.get(c.key),c.key);if(!v)return null;match(v,j,c.b);const r=await base(tx,c);ok(v.regularArchiveRef===(r?.ref??null),'ARCHIVE_REGULAR_CHANGED');return {bundle:c.b,view:{status:'historical-reference',canonical:false,day:j.day,market:j.market,phase:j.phase,cutoff:j.target,ref:v.ref,closeRef:v.closeRef,rawRef:v.rawRef,data:v.data,regular:r?{ref:r.ref,data:r.data}:null}};});}
 return Object.freeze({
 async publish(job,selection,{regularJob=null,input=null,authenticate}={}){
  const j=structuredClone(job),s=structuredClone(selection);regularJob=structuredClone(regularJob);input=structuredClone(input);const c=await context(j,s,regularJob);ok(c,'ARCHIVE_CLOSE_NOT_PUBLISHED');
  const {key,b}=c;ok(typeof authenticate==='function','ARCHIVE_PROOF');
  const prepared=phaseCore(j)?regularInput(j,s,b,input):null;
  if(!phaseCore(j))ok(input===null,'ARCHIVE_AFTER_NO_DAILY_INPUT');
  // A trusted independent verifier must check source, basis, session and all series/cutoff evidence.
  ok(await authenticate(structuredClone({job:j,selection:s,bundle:b,input}))===true,'ARCHIVE_PROOF');
  return storage.transaction(async tx=>{const r=await base(tx,c),inputRef=prepared?.inputRef??hash(JSON.stringify([b.ref,r.ref]));const old=decode(await tx.get(key),key);
   if(old){match(old,j,b);ok(old.inputRef===inputRef&&old.regularArchiveRef===(r?.ref??null),'ARCHIVE_REVISION_CONFLICT');return {status:'reused',ref:old.ref,stockRuns:0,groupRuns:0};}
   let data,stockRuns=0,groupRuns=0;
   if(prepared){const x=createRecalculator().run(prepared.args);({stockRuns,groupRuns}=x);data={stocks:x.stocks,groups:x.groups};}
   else {const selected=new Set(b.raw.rows.filter(v=>v.venue===s.venue&&v.source===s.source).map(v=>v.symbol));const rows=b.analysis.rows.filter(v=>v.venue===s.venue&&selected.has(v.symbol));ok(rows.length>0&&rows.length===selected.size,'ARCHIVE_AFTER_COVERAGE');data={rows};}
   ok(finiteTree(data),'ARCHIVE_NONFINITE');const text=JSON.stringify({key,cutoff:j.target,phase:j.phase,closeRef:b.ref,rawRef:b.manifest.rawRef,regularRawRef:b.analysis.regularRawRef,regularArchiveRef:r?.ref??null,inputRef,data});ok(Buffer.byteLength(text)<=cap,'ARCHIVE_SIZE');const digest=hash(text);await tx.put(key,{text,digest});return {status:'stored',ref:digest,stockRuns,groupRuns};});
 },
 async readSaved(job,selection,options){const result=await readSavedContext(job,selection,options);return result?.view??null;},
 // Internal only; the public read continues to emit the original projection.
 readSavedContext
 });}
module.exports=Object.freeze({createArchive});

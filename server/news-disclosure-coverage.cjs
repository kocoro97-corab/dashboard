'use strict';
// Round 51: offline, bounded window scans. The injected transport must attest
// the query window and a stable snapshot; never manufacture that attestation.
const {PROVIDERS,normalizeBatch,retryAfterMs}=require('./news-disclosure-adapter.cjs');
const DAY=86400000, KST=9*3600000, MAX_WINDOWS=2048, MAX_VARIANTS=10000;
const scopeOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(s);
const providers=Object.values(PROVIDERS);
function day(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('INVALID_DATE');const n=Date.parse(s+'T00:00:00Z');if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==s)throw Error('INVALID_DATE');return n;}
function windowOf(start,end){const lo=day(start),hi=day(end);if(hi<=lo||hi-lo>366*DAY)throw Error('INVALID_WINDOW');return {start,end,lo,hi};}
const iso=n=>new Date(n).toISOString().slice(0,10);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const safeTime=n=>Number.isSafeInteger(n)&&n>=0;
const validText=s=>typeof s==='string'&&s.length>0&&s.length<=256&&!/[\x00-\x1f\x7f]/.test(s);
function meta(a){if(a.coverageV1===undefined)return {windows:[],variants:[]};const m=a.coverageV1;if(!m||!Array.isArray(m.windows)||!Array.isArray(m.variants)||m.windows.length>MAX_WINDOWS||m.variants.length>MAX_VARIANTS)throw Error('INVALID_COVERAGE');const seen=new Set();for(const w of m.windows){const x=windowOf(w.start,w.end),k=x.start+'/'+x.end;if(seen.has(k)||!['VERIFIED','PENDING'].includes(w.status)||!safeTime(w.at)||!validText(w.reason))throw Error('INVALID_COVERAGE');seen.add(k);}const recordKeys=new Set(a.records.map(r=>r.key));for(const v of m.variants){if(!v||!v.record||v.record.provider!==a.provider||typeof v.record.key!=='string'||!v.record.key.startsWith(a.provider+':')||!safeTime(v.firstObservedAt)||!recordKeys.has(v.record.key))throw Error('INVALID_COVERAGE');}return m;}
function gaps(windows,start,end){const target=windowOf(start,end);const intervals=windows.map(w=>({...windowOf(w.start,w.end),status:w.status}));const cuts=[target.lo,target.hi,...intervals.flatMap(w=>[Math.max(target.lo,w.lo),Math.min(target.hi,w.hi)]).filter(n=>n>target.lo&&n<target.hi)].sort((a,b)=>a-b);const missing=[];for(let i=1;i<cuts.length;i++){const lo=cuts[i-1],hi=cuts[i];if(lo===hi)continue;const verified=intervals.some(w=>w.status==='VERIFIED'&&w.lo<=lo&&w.hi>=hi);const pending=intervals.some(w=>w.status==='PENDING'&&w.lo<hi&&w.hi>lo);if(!verified||pending){if(missing.at(-1)?.end===iso(lo))missing.at(-1).end=iso(hi);else missing.push({start:iso(lo),end:iso(hi)});}}return missing;}
function createWindowCollector({store,transport,clock=Date.now,maxPages=100,maxRecords=10000,failureMs=60000}){
 if(!store||typeof store.read!=='function'||typeof store.commit!=='function'||typeof transport!=='function'||!Number.isInteger(maxPages)||maxPages<1||maxPages>1000||!Number.isInteger(maxRecords)||maxRecords<1||maxRecords>100000||!safeTime(failureMs)||!failureMs)throw Error('INVALID_CONFIG');
 const active=new Map();const find=(s,p,q)=>s.streams.find(a=>a.provider===p&&a.scope===q);const check=(p,q)=>{if(!providers.includes(p)||!scopeOk(q))throw Error('INVALID_STREAM');};const now=()=>{const t=clock();if(!safeTime(t))throw Error('INVALID_CLOCK');return t;};
 function readCoverage(provider,scope,start,end){check(provider,scope);windowOf(start,end);const a=find(store.read(),provider,scope);const m=a?meta(a):{windows:[],variants:[]};return {gaps:gaps(m.windows,start,end),windows:structuredClone(m.windows),variants:structuredClone(m.variants)};}
 function scan(provider,scope,start,end){check(provider,scope);const w=windowOf(start,end);const streamKey=JSON.stringify([provider,scope]);const key=start+'/'+end;const existing=active.get(streamKey);if(existing)return existing.key===key?existing.promise:Promise.resolve({status:'STREAM_BUSY',complete:false});
 const promise=Promise.resolve().then(async()=>{
  const before=store.read();const prior=find(before,provider,scope);if(prior)meta(prior);const stop=before.cooldowns.find(c=>c.provider===provider)?.until??0;if(now()<stop)return {status:'COOLDOWN',complete:false,nextAt:stop};
  let reason='VERIFIED',snapshot=null,total=null,pageSize=null,pages=0,delay=null;const records=new Map();
  for(let page=1;page<=maxPages;page++){
   // Do not dispatch another page after a sibling stream has set cooldown.
   if(now()<(store.read().cooldowns.find(c=>c.provider===provider)?.until??0)){reason='COOLDOWN';break;}
   let r;try{r=await transport({provider,scope,start,end,page,snapshot});}catch{reason='TRANSPORT_ERROR';break;}
   if(r?.httpStatus===429||r?.httpStatus===503){delay=retryAfterMs(r.retryAfter,now())??failureMs;reason='PROVIDER_COOLDOWN';break;}
   if(r?.httpStatus!==200){reason='TRANSPORT_ERROR';break;}
   // Attestation is a transport contract, NOT inferred from total or empty response.
   const m=r.coverage;
   if(!m||m.start!==start||m.end!==end||m.page!==page||m.stableSnapshot!==true||!validText(m.snapshot)||!Number.isSafeInteger(m.total)||m.total<0||m.total>maxRecords||!Number.isInteger(m.pageSize)||m.pageSize<1||m.pageSize>5000){reason='UNVERIFIED_PAGE';break;}
   if(page===1){snapshot=m.snapshot;total=m.total;pageSize=m.pageSize;if(Math.max(1,Math.ceil(total/pageSize))>maxPages){reason='PAGE_LIMIT';break;}}
   else if(snapshot!==m.snapshot||total!==m.total||pageSize!==m.pageSize){reason='SNAPSHOT_CHANGED';break;}
   const batch=normalizeBatch(provider,r.body);const expected=Math.max(0,Math.min(pageSize,total-(page-1)*pageSize));
   if(!['OK','EMPTY'].includes(batch.status)||batch.rejected||batch.duplicate||batch.conflict||batch.records.length!==expected){reason='PAGE_INCOMPLETE';break;}
   for(const rec of batch.records){const date=rec.precision==='instant'?iso(Date.parse(rec.publishedAt)+KST):rec.publishedDate;if(date<w.start||date>=w.end){reason='OUTSIDE_WINDOW';break;}if(records.has(rec.key)){reason='PAGE_OVERLAP';break;}records.set(rec.key,rec);}
   if(reason!=='VERIFIED')break;pages=page;if(page===Math.max(1,Math.ceil(total/pageSize)))break;
  }
  if(reason==='VERIFIED'&&(total===null||records.size!==total||pages!==Math.max(1,Math.ceil(total/pageSize))))reason='PAGE_INCOMPLETE';
  const at=now(),next=store.read();let a=find(next,provider,scope);if(!a){a={provider,scope,nextAt:0,records:[]};next.streams.push(a);}const m=meta(a);a.coverageV1=m;let added=0,conflicts=0;
  // Only merge complete staged scans. Preserve old values and durable conflicting candidates.
  if(reason==='VERIFIED'){const index=new Map(a.records.map(r=>[r.key,r]));for(const rec of records.values()){const old=index.get(rec.key);if(!old){a.records.push(rec);index.set(rec.key,rec);added++;}else if(!same(old,rec)){conflicts++;if(!m.variants.some(v=>same(v.record,rec)))m.variants.push({record:rec,firstObservedAt:at});}}if(conflicts||m.variants.some(v=>records.has(v.record.key)))reason='CORRECTION_PENDING';
   // Absence is not deletion; a previously seen record missing from a complete rescan needs review.
   for(const old of index.values()){const d=old.precision==='instant'?iso(Date.parse(old.publishedAt)+KST):old.publishedDate;if(d>=start&&d<end&&!records.has(old.key)){reason=reason==='CORRECTION_PENDING'?reason:'MISSING_PREVIOUS_RECORD';break;}}
  }
  if(delay!==null){const c=next.cooldowns.find(c=>c.provider===provider);const until=Math.min(Number.MAX_SAFE_INTEGER,at+delay);if(c)c.until=Math.max(c.until,until);else next.cooldowns.push({provider,until});}
  const row={start,end,status:reason==='VERIFIED'?'VERIFIED':'PENDING',reason,at};const i=m.windows.findIndex(x=>x.start===start&&x.end===end);if(i>=0)m.windows[i]=row;else m.windows.push(row);
  // Validate limits before atomic commit; no checkpoint advances on persistence error.
  meta(a);store.commit(next);return {status:reason,complete:reason==='VERIFIED',pages,added,conflicts,gaps:gaps(m.windows,start,end)};
 }).finally(()=>active.delete(streamKey));active.set(streamKey,{key,promise});return promise;}
 return {scan,readCoverage};
}
module.exports={createWindowCollector};

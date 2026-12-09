'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createSheetsWriterLock,FIXED,PREFIX}=require('../server/private-briefing/sheets-writer-lock.cjs');
const {EXTRA_HEADER,extraRow}=require('../server/private-briefing/briefing-multi-contract.cjs');
const {createScheduledExtraBriefingService:createExtraRuntimeLink}=require('../server/private-briefing/scheduled-extra-briefing-v1.cjs');
const id='synthetic-spreadsheet-id',sheetId=25,date='2026-12-09',at='2026-12-09T04:00:00Z',runId='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',taskId='synthetic-task-id-001';
const run={run_id:runId,recorded_status:'completed',completed_at:at,content_truncated:false,is_failure_message:false,content_text:`MYINVEST_BRIEFING_BEGIN ${date}\n테스트 원문\nMYINVEST_BRIEFING_END ${date}`};
const value=()=>extraRow({run,date,kind:'intraday',savedAt:at,researchVerified:true});
function fixture(){let releaseFailure=null,names=new Map(),rows=Array.from({length:180},()=>Array(21).fill('')),allowed=true,hook=null,failAfter=false,calls=0,writes=0;const copy=structuredClone;
 const api={readNamedRanges:async()=>({spreadsheetId:id,namedRanges:copy([...names.values()])}),batchUpdate:async({spreadsheetId,requests})=>{
  assert.equal(spreadsheetId,id);calls++;if(hook){const f=hook;hook=null;await f(requests)}
  // Model documented all-or-nothing batches; missing-ID errors are explicit test assumptions.
  const ns=new Map(copy([...names])),rs=copy(rows);let w=0;
  for(const q of requests){if(q.addNamedRange){const n=q.addNamedRange.namedRange;if(ns.has(n.namedRangeId))throw Error('DUPLICATE_ID');ns.set(n.namedRangeId,copy(n));}else if(q.updateNamedRange){const n=q.updateNamedRange.namedRange;if(!ns.has(n.namedRangeId))throw Error('MISSING_ID');ns.get(n.namedRangeId).range=copy(n.range);}else if(q.deleteNamedRange){if(!ns.delete(q.deleteNamedRange.namedRangeId))throw Error('MISSING_ID');}else if(q.updateCells){const x=q.updateCells,r=x.range;assert.equal(r.sheetId,sheetId);assert.equal(x.fields,'userEnteredValue');x.rows[0].values.forEach((v,i)=>rs[r.startRowIndex-1][r.startColumnIndex+i]=v.userEnteredValue.stringValue);w++;}else throw Error('UNKNOWN_REQUEST');}
  if (requests.some(q=>q.deleteNamedRange)&&releaseFailure==='before') throw Error('PRIVATE_ERROR');
  names=ns;rows=rs;writes+=w; if (requests.some(q=>q.deleteNamedRange)&&releaseFailure==='after') throw Error('PRIVATE_ERROR');if(failAfter){failAfter=false;throw Error('NETWORK_AFTER_COMMIT')}return {spreadsheetId:id,replies:requests.map(()=>({}))};
 }};
 const readRow=async({sheetId:s,row})=>{assert.equal(s,sheetId);return copy(rows[row-2]);};
 const verifyArchiveAccess=async()=>allowed;
 const make=()=>createSheetsWriterLock({api,spreadsheetId:id,sheetId,verifyArchiveAccess,readRow});
 const remove=()=>{names.clear()};
 const host=()=>({...make(),verifyArchiveAccess,readRow,readAuthorizedRun:async()=>({taskId,run,lastRunId:runId,researchVerified:true,mode:'one-off'}),readIndex:async()=>({sheetId,tab:'ArchiveExtra',rows:181,columns:21,header:EXTRA_HEADER,entries:rows.map((v,i)=>({row:i+2,meta:v.slice(0,9)}))})});
 return {ports:()=>({...host(),...api}),releaseFail:k=>{releaseFailure=k},make,host,remove,names:()=>names,rows:()=>rows,deny:()=>{allowed=false},hook:f=>{hook=f},fail:()=>{failAfter=true},counts:()=>({calls,writes})};}
const request={taskId,runId,date,kind:'intraday'};
const link=(f)=>createExtraRuntimeLink({reviewEnabled:true,host:f.ports(),spreadsheetId:id,sheetId,now:()=>Date.parse(at)});
test('default off does not touch host and enabled requires existing ports',async()=>{
 const host=new Proxy({}, {get:()=>{throw Error('touched')}});
 assert.deepEqual(await createExtraRuntimeLink({host})(request),{status:'NOT_RUN',archive:'NOT_OBSERVED',lock:'NOT_ATTEMPTED'});
 assert.throws(()=>createExtraRuntimeLink({reviewEnabled:true,host:{}}),/EXISTING_AUTHENTICATED_HOST_REQUIRED/);
});
test('verified readback and confirmed release, duplicate reuses and emits only bounded state',async()=>{
 const f=fixture(),exec=link(f);
 assert.deepEqual(await exec(request),{status:'ARCHIVE_SAVE_PASS',archive:'VERIFIED_READBACK',lock:'RELEASE_CONFIRMED',pendingWriteAcknowledged:true,verifiedWriteAcknowledged:true});
 assert.deepEqual(await exec(request),{status:'ALREADY_MATCHED',archive:'REUSED_VERIFIED',lock:'RELEASE_CONFIRMED',pendingWriteAcknowledged:false,verifiedWriteAcknowledged:false});
 assert.equal(f.counts().writes,2);
});
for(const phase of ['before','after'])test('verified readback is retained when unlock response fails '+phase+' commit',async()=>{
 const f=fixture(),exec=link(f);f.releaseFail(phase);
 assert.deepEqual(await exec(request),{status:'RECONCILIATION_REQUIRED',archive:'VERIFIED_READBACK',lock:'RECONCILIATION_REQUIRED',pendingWriteAcknowledged:true,verifiedWriteAcknowledged:true});
 assert.equal(f.rows()[0][4],'VERIFIED');assert.equal(f.counts().writes,2);assert.equal(f.counts().calls,4);
 assert.equal(f.names().size,phase==='before'?2:0);
});
test('unknown acquisition is not confused with a write',async()=>{
 const f=fixture();f.fail();
 assert.deepEqual(await link(f)(request),{status:'RECONCILIATION_REQUIRED',archive:'NOT_OBSERVED',lock:'RECONCILIATION_REQUIRED',pendingWriteAcknowledged:false,verifiedWriteAcknowledged:false});
 assert.equal(f.counts().writes,0);
});
test('denied identity never writes',async()=>{
 const f=fixture();f.deny();
 assert.equal((await link(f)(request)).lock,'NOT_ACQUIRED');assert.equal(f.counts().calls,0);
});
test('VERIFIED acknowledgment without final matching readback does not assert saved proof',async()=>{
 const f=fixture(), host=f.ports(), read=host.readRow;
 host.readRow=async args=>{const r=await read(args);if(r[4]==='VERIFIED')r[4]='';return r};
 const exec=createExtraRuntimeLink({reviewEnabled:true,host,spreadsheetId:id,sheetId,now:()=>Date.parse(at)});
 assert.deepEqual(await exec(request),{status:'RECONCILIATION_REQUIRED',archive:'RECONCILIATION_REQUIRED',lock:'RECONCILIATION_REQUIRED',pendingWriteAcknowledged:true,verifiedWriteAcknowledged:true});
 assert.equal(f.counts().calls,3);
});
test('cannot self-attest with scheduler request fields or run content',async()=>{
 const f=fixture(),exec=link(f);
 assert.deepEqual(await exec({...request,researchVerified:true,content_text:'private'}),{status:'BAD_REQUEST',archive:'NOT_OBSERVED',lock:'NOT_ATTEMPTED'});
 assert.equal(f.counts().calls,0);
});
test('trusted host returning incomplete run cannot acquire lock',async()=>{
 const f=fixture(), host=f.ports();
 host.readAuthorizedRun=async()=>({taskId,run:{...run,content_truncated:true},lastRunId:runId,researchVerified:true,mode:'one-off'});
 assert.equal((await createExtraRuntimeLink({reviewEnabled:true,host,spreadsheetId:id,sheetId,now:()=>Date.parse(at)})(request)).lock,'NOT_ATTEMPTED');
 assert.equal(f.counts().calls,0);
});

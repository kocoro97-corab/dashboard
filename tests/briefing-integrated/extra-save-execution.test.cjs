'use strict';const test=require('node:test'),assert=require('node:assert/strict');const {createExtraSaver}=require('./extra-save-execution.cjs');const {EXTRA_HEADER,extraRow}=require('./briefing-multi-contract.cjs');
const now=()=>Date.parse('2026-12-09T05:15:00Z'),id='12345678-1234-1234-1234-123456789abc',taskId='Automation_1234567890',date='2026-12-09',request={taskId,runId:id,date,kind:'intraday'};
function fixture(){const rows=Array.from({length:180},()=>Array(21).fill(''));const run={run_id:id,recorded_status:'completed',content_truncated:false,is_failure_message:false,completed_at:'2026-12-09T05:14:00Z',content_text:`MYINVEST_BRIEFING_BEGIN ${date}\n한글 원문 🟢\nMYINVEST_BRIEFING_END ${date}`};let lock=false,acl=true;const writes=[];const h={readAuthorizedRun:async()=>({taskId,lastRunId:id,mode:'one-off',researchVerified:true,run}),withExclusiveWriter:async f=>{assert.equal(lock,false);lock=true;try{return await f('lease')}finally{lock=false}},assertLease:async()=>lock,verifyArchiveAccess:async()=>acl,readIndex:async()=>({sheetId:7,tab:'ArchiveExtra',rows:181,columns:21,header:EXTRA_HEADER,entries:rows.map((r,i)=>({row:i+2,meta:r.slice(0,9)}))}),readRow:async({row})=>rows[row-2].slice(),writePending:async({row,values})=>{writes.push('pending');rows[row-2]=values.slice();return true},writeVerified:async({row,expected})=>{assert.deepEqual(rows[row-2],expected);writes.push('verified');rows[row-2][4]='VERIFIED';return true}};return {h,rows,run,writes,save:createExtraSaver(h,{now,sheetId:7}),revoke:()=>acl=false};}
test('complete source -> PENDING -> VERIFIED -> readback',async()=>{const f=fixture(),r=await f.save(request);assert.equal(r.status,'ARCHIVE_SAVE_PASS');assert.deepEqual(f.writes,['pending','verified']);assert.equal(f.rows[0][4],'VERIFIED')});
test('idempotent rerun no write',async()=>{const f=fixture();await f.save(request);assert.equal((await f.save(request)).status,'ALREADY_MATCHED');assert.equal(f.writes.length,2)});
test('truncated source no write',async()=>{const f=fixture();f.run.content_truncated=true;assert.equal((await f.save(request)).stage,'SOURCE');assert.equal(f.writes.length,0)});
test('unverified research no write',async()=>{const f=fixture();f.h.readAuthorizedRun=async()=>({taskId,lastRunId:id,mode:'one-off',researchVerified:false,run:f.run});assert.equal((await f.save(request)).stage,'SOURCE')});
test('wrong task binding no write',async()=>{const f=fixture();f.h.readAuthorizedRun=async()=>({taskId:'wrong',lastRunId:id,mode:'one-off',researchVerified:true,run:f.run});assert.equal((await f.save(request)).stage,'SOURCE')});
test('existing pending preserved',async()=>{const f=fixture();f.rows[0]=extraRow({run:f.run,date,kind:'intraday',savedAt:new Date(now()).toISOString(),researchVerified:true});assert.equal((await f.save(request)).status,'PENDING_PRESERVED');assert.equal(f.writes.length,0)});
test('ACL denied before write',async()=>{const f=fixture();f.revoke();assert.equal((await f.save(request)).stage,'ACL');assert.equal(f.writes.length,0)});
test('ACL revoked after pending leaves pending',async()=>{const f=fixture();const w=f.h.writePending;f.h.writePending=async x=>{await w(x);f.revoke();return true};assert.equal((await f.save(request)).stage,'ACL');assert.deepEqual(f.writes,['pending']);assert.equal(f.rows[0][4],'PENDING')});
test('ambiguous pending write no retry or finalize',async()=>{const f=fixture();const w=f.h.writePending;f.h.writePending=async x=>{await w(x);throw Error('timeout')};const r=await f.save(request);assert.equal(r.outcomeUnknown,true);assert.deepEqual(f.writes,['pending']);assert.equal((await f.save(request)).status,'PENDING_PRESERVED')});
test('missing lease fails closed',async()=>{const f=fixture();f.h.assertLease=async()=>false;assert.equal((await f.save(request)).stage,'LEASE');assert.equal(f.writes.length,0)});
test('index duplicate run blocks',async()=>{const f=fixture();await f.save(request);f.rows[1]=f.rows[0].slice();assert.equal((await f.save(request)).stage,'INDEX');assert.equal(f.writes.length,2)});
test('tampered pending body no finalize',async()=>{const f=fixture();const w=f.h.writePending;f.h.writePending=async x=>{await w(x);f.rows[0][9]='tampered';return true};assert.equal((await f.save(request)).stage,'PENDING_READBACK');assert.deepEqual(f.writes,['pending'])});

test('two overlapping runs with exclusive mock writer cannot duplicate an archive row',async()=>{
 const f=fixture(),write=f.h.writePending;
 let entered,release;
 const atWrite=new Promise(r=>{entered=r}),blocked=new Promise(r=>{release=r});
 f.h.writePending=async args=>{entered();await blocked;return write(args);};
 const first=f.save(request);await atWrite;
 const second=await f.save(request);
 assert.equal(second.status,'ARCHIVE_SAVE_FAIL');assert.equal(second.stage,'LEASE');assert.equal(f.writes.length,0);
 release();assert.equal((await first).status,'ARCHIVE_SAVE_PASS');
 assert.equal((await f.save(request)).status,'ALREADY_MATCHED');
 assert.deepEqual(f.writes,['pending','verified']);
});

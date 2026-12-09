'use strict';
// Trusted scheduled host candidate only. Never expose as a browser endpoint.
const {EXTRA_HEADER,extraRow,decode,finalize,planExtra}=require('./briefing-multi-contract.cjs');
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const TASK=/^[A-Za-z0-9_-]{16,128}$/;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const need=(ok,code)=>{if(!ok)throw Error(code)};
const day=x=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const kst=t=>new Date(t+32400000).toISOString().slice(0,10);
const empty=r=>Array.isArray(r)&&r.length===21&&r.every(x=>x==='');
const stages=['SOURCE','LEASE','ACL','INDEX','TARGET','PENDING_WRITE','PENDING_READBACK','FINALIZE','VERIFIED_WRITE','FINAL_READBACK'];
function createExtraSaver(host,{now=Date.now,sheetId}={}){
 need(Number.isSafeInteger(sheetId)&&sheetId>0&&['readAuthorizedRun','withExclusiveWriter','assertLease','verifyArchiveAccess','readIndex','readRow','writePending','writeVerified'].every(k=>typeof host?.[k]==='function'),'CONFIG');
 return async request=>{
  let stage='SOURCE',wrote=false,verifiedWrite=false,rowNumber=null;
  const receipt=(status)=>({status,stage,rowNumber,pendingWrite:wrote,verifiedWrite});
  try{
   need(request&&TASK.test(request.taskId??'')&&UUID.test(request.runId??'')&&day(request.date)&&['intraday','pre_us'].includes(request.kind),'BAD_REQUEST');
   // This port must retrieve the real run and attest research from trusted execution evidence.
   const source=await host.readAuthorizedRun({taskId:request.taskId,runId:request.runId});
   need(source?.taskId===request.taskId&&source.run?.run_id===request.runId&&source.lastRunId===request.runId&&source.researchVerified===true&&source.mode==='one-off','SOURCE_NOT_READY');
   const at=now();need(Number.isFinite(at)&&kst(at)===request.date&&Date.parse(source.run.completed_at)<=at,'SOURCE_NOT_READY');
   const row=extraRow({run:source.run,date:request.date,kind:request.kind,savedAt:new Date(at).toISOString(),researchVerified:true});
   stage='LEASE';
   // Host MUST provide actual exclusive serialization across every ArchiveExtra writer.
   // A local process mutex, a boolean from the browser, or plain Sheets read-before-write is NOT sufficient.
   return await host.withExclusiveWriter(async lease=>{
    const guard=async()=>{need(await host.assertLease(lease)===true,'LEASE_LOST');stage='ACL';need(await host.verifyArchiveAccess({sheetId,tab:'ArchiveExtra',rows:181,columns:21})===true,'ACCESS_DENIED');need(await host.assertLease(lease)===true,'LEASE_LOST')};
    const index=async()=>{stage='INDEX';const x=await host.readIndex({sheetId});need(x?.sheetId===sheetId&&x.tab==='ArchiveExtra'&&x.rows===181&&x.columns===21&&same(x.header,EXTRA_HEADER)&&Array.isArray(x.entries)&&x.entries.length===180,'INDEX_INVALID');const used=new Set(),ids=new Set();for(const [i,e] of x.entries.entries()){need(e?.row===i+2&&Array.isArray(e.meta)&&e.meta.length===9&&e.meta.every(v=>typeof v==='string'),'INDEX_INVALID');if(!e.meta.some(Boolean))continue;const [id,date,kind,generated,status,saved,size,sha,count]=e.meta;need(UUID.test(id)&&day(date)&&['intraday','pre_us'].includes(kind)&&['PENDING','VERIFIED'].includes(status)&&Number.isFinite(Date.parse(generated))&&Number.isFinite(Date.parse(saved))&&Date.parse(generated)<=Date.parse(saved)&&kst(Date.parse(saved))===date&&kst(Date.parse(generated))===date&&Date.parse(saved)<=now()&&/^[1-9]\d{0,5}$/.test(size)&&Number(size)<=280000&&/^[a-f0-9]{64}$/.test(sha)&&/^(?:[1-9]|1[0-2])$/.test(count)&&!ids.has(id),'INDEX_INVALID');ids.add(id);used.add(e.row)}return {entries:x.entries,used};};
    const read=async n=>{const r=await host.readRow({sheetId,row:n});need(Array.isArray(r)&&r.length===21&&r.every(x=>typeof x==='string'),'ROW_INVALID');return r};
    await guard();const first=await index();const prior=first.entries.find(e=>e.meta[0]===request.runId);
    if(prior){rowNumber=prior.row;stage='TARGET';const old=await read(rowNumber);need(same(old.slice(0,9),prior.meta),'ROW_CHANGED');await guard();return receipt(planExtra([old],row));}
    rowNumber=first.entries.find(e=>!first.used.has(e.row))?.row??null;need(rowNumber!==null,'ARCHIVE_FULL');
    await guard();const second=await index();need(same(first.entries,second.entries),'INDEX_CHANGED');stage='TARGET';need(empty(await read(rowNumber)),'TARGET_OCCUPIED');need(await host.assertLease(lease)===true,'LEASE_LOST');
    stage='PENDING_WRITE';need(await host.writePending({lease,sheetId,row:rowNumber,values:row.slice()})===true,'WRITE_OUTCOME_UNKNOWN');wrote=true;
    stage='PENDING_READBACK';need(same(await read(rowNumber),row),'READBACK_MISMATCH');
    await guard();const after=await index();need(same(after.entries.find(e=>e.row===rowNumber)?.meta,row.slice(0,9))&&after.entries.filter(e=>e.meta[0]===request.runId).length===1,'INDEX_CHANGED');
    stage='FINALIZE';const checked=await read(rowNumber);finalize(row,checked,{aclVerified:true,uniqueRun:true,sameExecutionOwnsWrite:true});need(await host.assertLease(lease)===true,'LEASE_LOST');
    stage='VERIFIED_WRITE';need(await host.writeVerified({lease,sheetId,row:rowNumber,expected:row.slice(),status:'VERIFIED'})===true,'WRITE_OUTCOME_UNKNOWN');verifiedWrite=true;
    stage='FINAL_READBACK';const final=await read(rowNumber);const expected=row.slice();expected[4]='VERIFIED';need(same(final,expected),'READBACK_MISMATCH');decode(final,'extra');await guard();const end=await index();need(same(end.entries.find(e=>e.row===rowNumber)?.meta,expected.slice(0,9)),'INDEX_CHANGED');stage='FINAL_READBACK';return {...receipt('ARCHIVE_SAVE_PASS'),runId:request.runId,sha256:row[7],utf8Bytes:Number(row[6])};
   });
  }catch(e){return {...receipt('ARCHIVE_SAVE_FAIL'),code:stages.includes(stage)?stage:'UNKNOWN',outcomeUnknown:['PENDING_WRITE','VERIFIED_WRITE'].includes(stage)}}
 };
}
module.exports={createExtraSaver};

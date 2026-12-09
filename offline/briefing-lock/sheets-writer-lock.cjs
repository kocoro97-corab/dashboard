'use strict';
// Review-only transport-neutral host adapter. No network or credentials.
// The real Sheets service must be tested for missing-ID update rejection and
// atomic concurrent duplicate-ID acquisition before activation.
const {randomUUID}=require('node:crypto');
const {decode}=require('../../tests/briefing-integrated/briefing-multi-contract.cjs');
const FIXED='myinvest_archive_extra_writer_v1';
const PREFIX='myinvest_archive_extra_owner_';
const need=(b,c)=>{if(!b)throw Error(c)};
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function createSheetsWriterLock({api,spreadsheetId,sheetId,verifyArchiveAccess,readRow,nonce=randomUUID}){
 need(typeof spreadsheetId==='string'&&spreadsheetId.length>=16&&Number.isSafeInteger(sheetId)&&sheetId>0&&typeof api?.readNamedRanges==='function'&&typeof api?.batchUpdate==='function'&&typeof verifyArchiveAccess==='function'&&typeof readRow==='function','CONFIG');
 const range={sheetId,startRowIndex:0,endRowIndex:1,startColumnIndex:4,endColumnIndex:5};
 const fixed={namedRangeId:FIXED,name:'MYINVEST_ARCHIVE_EXTRA_WRITER',range};
 const state=new WeakMap();
 const access=()=>verifyArchiveAccess({sheetId,tab:'ArchiveExtra',rows:181,columns:21});
 const marker=(id,name)=>({namedRangeId:id,name,range});
 const valid=(a,b)=>a?.namedRangeId===b.namedRangeId&&a.name===b.name&&Object.keys(range).every(k=>a.range?.[k]===range[k]);
 async function metadata(){const r=await api.readNamedRanges({spreadsheetId});need(r?.spreadsheetId===spreadsheetId&&Array.isArray(r.namedRanges),'LOCK_READ_FAILED');return r.namedRanges;}
 async function batch(requests){const r=await api.batchUpdate({spreadsheetId,requests});need(r?.spreadsheetId===spreadsheetId&&Array.isArray(r.replies)&&r.replies.length===requests.length,'BATCH_OUTCOME_UNKNOWN');}
 function fence(s){return [fixed,s.owner].map(namedRange=>({updateNamedRange:{namedRange,fields:'range'}}));}
 async function assertLease(lease){const s=state.get(lease);if(!s?.active||s.uncertain)return false;try{if(await access()!==true)return false;const rows=await metadata();const owners=rows.filter(x=>x.namedRangeId?.startsWith(PREFIX));return owners.length===1&&valid(owners[0],s.owner)&&rows.filter(x=>x.namedRangeId===FIXED).length===1&&valid(rows.find(x=>x.namedRangeId===FIXED),fixed);}catch{return false;}}
 async function withExclusiveWriter(fn){
  need(typeof fn==='function'&&await access()===true,'LOCK_ACCESS_DENIED');
  const n=nonce().replaceAll('-','');need(/^[a-f0-9]{32}$/.test(n),'LOCK_NONCE');
  const owner=marker(PREFIX+n,'MYINVEST_ARCHIVE_EXTRA_OWNER_'+n);
  const old=await metadata();need(!old.some(x=>x.namedRangeId===FIXED||x.namedRangeId?.startsWith(PREFIX)),'LOCK_HELD');
  // One batch, fixed-ID collision must reject the entire request.
  await batch([fixed,owner].map(namedRange=>({addNamedRange:{namedRange}})));
  const lease=Object.freeze({});const s={owner,active:true,uncertain:false,busy:false,pending:null};state.set(lease,s);
  try{
   need(await assertLease(lease),'LOCK_ACQUIRE_UNCONFIRMED');
   const result=await fn(lease);
   need(!s.busy&&!s.uncertain&&!s.pending&&await assertLease(lease),'LOCK_RELEASE_UNSAFE');
   // Unique owner marker is fenced in the SAME batch as release. Never release by fixed ID alone.
   await batch([...fence(s),{deleteNamedRange:{namedRangeId:owner.namedRangeId}},{deleteNamedRange:{namedRangeId:FIXED}}]);
   const rows=await metadata();need(!rows.some(x=>x.namedRangeId===owner.namedRangeId),'LOCK_RELEASE_UNCONFIRMED');
   return result;
  }finally{s.active=false;}
  // No catch/retry/force-unlock. On failure the marker is held until explicit recovery review.
 }
 const rowOK=n=>Number.isInteger(n)&&n>=2&&n<=181;
 async function write({lease,sheetId:target,row,values,expected,status},kind){
  const s=state.get(lease);need(s?.active&&!s.uncertain&&!s.busy&&target===sheetId&&rowOK(row),'WRITE_SCOPE_DENIED');s.busy=true;
  try{
   need(await assertLease(lease),'LEASE_LOST');
   const old=await readRow({sheetId,row});
   const p=kind==='pending';
   if(p){need(!s.pending&&Array.isArray(old)&&old.length===21&&old.every(x=>x==='')&&decode(values,'extra').status==='PENDING','PENDING_TARGET_INVALID');}
   else{need(status==='VERIFIED'&&s.pending?.row===row&&eq(s.pending.values,expected)&&eq(old,expected)&&decode(expected,'extra').status==='PENDING','FINALIZE_TARGET_INVALID');}
   need(await assertLease(lease),'LEASE_LOST');
   const cells=p?values:['VERIFIED'];const startColumnIndex=p?0:4;
   const request={updateCells:{range:{sheetId,startRowIndex:row-1,endRowIndex:row,startColumnIndex,endColumnIndex:startColumnIndex+cells.length},rows:[{values:cells.map(stringValue=>({userEnteredValue:{stringValue}}))}],fields:'userEnteredValue'}};
   s.uncertain=true;await batch([...fence(s),request]);s.uncertain=false;
   if(p)s.pending={row,values:values.slice()};else s.pending=null;
   return true;
  }finally{s.busy=false;}
 }
 return {withExclusiveWriter,assertLease,writePending:x=>write(x,'pending'),writeVerified:x=>write(x,'verified')};
}
module.exports={createSheetsWriterLock,FIXED,PREFIX};

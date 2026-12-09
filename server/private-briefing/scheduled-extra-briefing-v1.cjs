'use strict';
const {createExtraSaver}=require('./extra-save-execution.cjs');
const {createSheetsWriterLock}=require('./sheets-writer-lock.cjs');

// Private scheduled service entry. Accept identifiers from the existing trusted
// scheduler, never a browser-provided run or research decision. The server host
// is provisioned out-of-band and must already have archive authority.
function createScheduledExtraBriefingService({reviewEnabled=false,host,spreadsheetId,sheetId,now}={}){
 if(reviewEnabled!==true)return async()=>({status:'NOT_RUN',archive:'NOT_OBSERVED',lock:'NOT_ATTEMPTED'});
 const methods=['readAuthorizedRun','verifyArchiveAccess','readIndex','readRow','readNamedRanges','batchUpdate'];
 if(!methods.every(key=>typeof host?.[key]==='function'))throw Error('EXISTING_AUTHENTICATED_HOST_REQUIRED');
 const delegate=Object.fromEntries(methods.map(key=>[key,host[key].bind(host)]));
 return async request=>{
  if(!request||typeof request!=='object'||Object.keys(request).length!==4||
     !Object.keys(request).every(key=>['taskId','runId','date','kind'].includes(key))){
   return {status:'BAD_REQUEST',archive:'NOT_OBSERVED',lock:'NOT_ATTEMPTED'};
  }
  let archive='NOT_OBSERVED',lock='NOT_ATTEMPTED',metadataMutationSubmitted=false,cellMutationSubmitted=false;
  const api={
   readNamedRanges:delegate.readNamedRanges,
   batchUpdate(args){
    if(args.requests.some(x=>x.updateCells))cellMutationSubmitted=true;
    else metadataMutationSubmitted=true;
    return delegate.batchUpdate(args);
   }
  };
  const writer=createSheetsWriterLock({api,spreadsheetId,sheetId,verifyArchiveAccess:delegate.verifyArchiveAccess,readRow:delegate.readRow});
  const save=createExtraSaver({
   ...delegate,...writer,
   async withExclusiveWriter(fn){
    lock='NOT_CONFIRMED';
    try{
     const value=await writer.withExclusiveWriter(async lease=>{
      const receipt=await fn(lease);
      if(receipt?.status==='ARCHIVE_SAVE_PASS')archive='VERIFIED_READBACK';
      else if(receipt?.status==='ALREADY_MATCHED')archive='REUSED_VERIFIED';
      return receipt;
     });
     lock='RELEASE_CONFIRMED';
     return value;
    }catch(error){
     lock=metadataMutationSubmitted?'RECONCILIATION_REQUIRED':'NOT_ACQUIRED';
     throw error;
    }
   }
  },{now,sheetId});
  const receipt=await save(request);
  if(archive==='NOT_OBSERVED'&&cellMutationSubmitted)archive='RECONCILIATION_REQUIRED';
  const status=lock==='RECONCILIATION_REQUIRED'?'RECONCILIATION_REQUIRED':receipt.status;
  return {status,archive,lock,pendingWriteAcknowledged:receipt.pendingWrite===true,verifiedWriteAcknowledged:receipt.verifiedWrite===true};
 };
}
module.exports={createScheduledExtraBriefingService};

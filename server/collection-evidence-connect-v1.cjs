'use strict';
// Adapter for an already-running, trusted host. The caller provides its
// latest completed observation, not a function that runs the pipeline.
function createCollectionEvidenceReader({host, existingSnapshot, now=Date.now}={}){
 if(typeof host?.view!=='function'||typeof existingSnapshot!=='function'||typeof now!=='function')throw Error('COLLECTION_EVIDENCE_CONFIG');
 return ({signal}={})=>{
  if(signal?.aborted)return null;
  const sample=existingSnapshot();
  if(sample&&typeof sample.then==='function')throw Error('COLLECTION_EVIDENCE_NOT_PASSIVE');
  const view=host.view();
  return {
   at:now(),hostView:view,inspection:sample?.inspection??null,
   closeJobs:sample?.closeJobs??[],closeRecords:sample?.closeRecords??[],
   pipelineSample:sample?.pipelineSample??null,
  };
 };
}
module.exports=Object.freeze({createCollectionEvidenceReader});

// Offline candidate only. No fetch, storage, scheduling, secrets or activation.
// The trusted host supplies policy, time and independent attestations; shape checks are not authentication.
const ids = Object.freeze({KR:['^KS11','^KQ11'],US:['^GSPC','^IXIC','^DJI','^SOX','^VIX']});
const zones = {KR:'Asia/Seoul',US:'America/New_York'};
const token = v => typeof v==='string' && /^[A-Za-z0-9._:^/-]{1,128}$/.test(v);
const time = v => Number.isSafeInteger(v) && v>0 && v<=253402300799999;
const day = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(Date.parse(v)).toISOString().slice(0,10)===v;
function localDay(t, market){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zones[market],year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(t); const get=k=>parts.find(x=>x.type===k).value;return `${get('year')}-${get('month')}-${get('day')}`;}
function decimal(v){if(typeof v!=='string'||!/^\d{1,12}(?:\.\d{1,12})?$/.test(v))return null;let [a,b='']=v.split('.');a=a.replace(/^0+(?=\d)/,'');b=b.replace(/0+$/,'');return a==='0'&&!b?null:a+(b?'.'+b:'');}
const requireThat=(ok,code)=>{if(!ok)throw Error(code);};
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(x=>x.toString(16).padStart(2,'0')).join('');
const identity = v => [v.market,v.indexId,v.tradingDay,v.session,v.basis];
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Not a public input boundary. policy is an independently verified host-owned mapping.
export async function validateIndexClose(raw, policy, {now,attest}={}){
  try {
    const r=structuredClone(raw), p=structuredClone(policy);
    requireThat(time(now)&&typeof attest==='function'&&p&&r,'HOST_REQUIRED');
    requireThat(Object.hasOwn(ids,p.market)&&ids[p.market].includes(p.indexId)&&day(p.tradingDay)&&p.session==='REGULAR_CLOSE'&&token(p.basis)&&token(p.scheduleVersion)&&time(p.closeAt)&&localDay(p.closeAt,p.market)===p.tradingDay&&time(p.scheduleValidUntil)&&p.scheduleValidUntil>now&&time(p.dueAt)&&p.dueAt>=p.closeAt&&now>=p.dueAt,'SCHEDULE_INVALID_OR_NOT_DUE');
    requireThat(token(p.provider)&&token(p.originalSource)&&token(p.sourceSeriesId)&&token(p.rightsRef)&&p.readAllowed===true&&p.automationAllowed===true&&p.storageAllowed===true&&p.analysisAllowed===true&&time(p.rightsValidUntil)&&p.rightsValidUntil>now,'RIGHTS_OR_MAPPING_INVALID');
    const exact=['market','indexId','tradingDay','session','basis','closeAt','scheduleVersion','provider','originalSource','sourceSeriesId','rightsRef'];
    requireThat(exact.every(k=>r[k]===p[k])&&r.unit==='INDEX_POINTS','IDENTITY_MISMATCH');
    requireThat(time(r.receivedAt)&&r.receivedAt>=p.closeAt&&r.receivedAt<=now&&(r.publishedAt===null||(time(r.publishedAt)&&r.publishedAt>=p.closeAt&&r.publishedAt<=r.receivedAt)),'TIME_INVALID');
    requireThat(r.sourceRevision===null||token(r.sourceRevision),'REVISION_INVALID');
    const closeValue=decimal(r.closeValue);
    requireThat(closeValue!==null&&token(r.proofRef)&&typeof r.sha256==='string'&&/^[a-f0-9]{64}$/.test(r.sha256),'VALUE_OR_EVIDENCE_INVALID');
    const record=Object.fromEntries(exact.map(k=>[k,r[k]]));
    Object.assign(record,{unit:'INDEX_POINTS',closeValue,receivedAt:r.receivedAt,publishedAt:r.publishedAt,sourceRevision:r.sourceRevision,proofRef:r.proofRef,sha256:r.sha256});
    // Attestation must independently verify schedule, provider response, actual rights and source finality.
    requireThat(await attest(structuredClone(record),structuredClone(p))===true,'ATTESTATION_REQUIRED');
    // No receipt-time or raw-body-hash dependency in economic fingerprint.
    const economicHash=await digest([...identity(record),record.closeAt,record.unit,record.closeValue]);
    const evidenceHash=await digest([economicHash,record.scheduleVersion,record.provider,record.originalSource,record.sourceSeriesId,record.sourceRevision,record.rightsRef,record.publishedAt,record.proofRef]);
    return {status:'validated-observation',record:{...record,economicHash,evidenceHash},displayPublicationTimeKnown:record.publishedAt!==null};
  }catch(e){return {status:'hold',reason: e instanceof Error?e.message:'INVALID'};}
}
// Pure comparison only; latest pointer, localRevision, reauthorization and atomic CAS remain host responsibilities.
// prior and next must be trusted verified records, not untrusted input or client flags.
export async function classifyIndexClose(prior,next,{attestCorrection}={}){
  if(!next?.economicHash||!next?.evidenceHash)return {action:'hold',reason:'NO_VALIDATED_INPUT',invalidateAnalysis:false};
  if(prior===null)return {action:'initial-candidate',invalidateAnalysis:false};
  if(!prior?.economicHash||!prior?.evidenceHash||!eq(identity(prior),identity(next))||prior.closeAt!==next.closeAt)return {action:'hold',reason:'SCOPE_OR_CUTOFF_CONFLICT',invalidateAnalysis:false};
  if(prior.economicHash===next.economicHash){
    if(prior.evidenceHash===next.evidenceHash)return {action:'duplicate',invalidateAnalysis:false};
    return {action:'evidence-review',invalidateAnalysis:false};
  }
  // Changed values (even with a new revision string) need independent source correction proof.
  if(prior.originalSource!==next.originalSource||typeof attestCorrection!=='function')return {action:'hold',reason:'CORRECTION_PROOF_REQUIRED',invalidateAnalysis:false};
  try {if(await attestCorrection(structuredClone(prior),structuredClone(next))===true)return {action:'correction-candidate',invalidateAnalysis:true};}catch{}
  return {action:'hold',reason:'CORRECTION_PROOF_REQUIRED',invalidateAnalysis:false};
}

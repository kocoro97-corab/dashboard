// Worker-shaped D1 candidate, no Node imports, no migration or provider calls.
import {validateIndexClose,classifyIndexClose} from './index-close-contract-candidate.mjs';
const ids={KR:['^KS11','^KQ11'],US:['^GSPC','^IXIC','^DJI','^SOX','^VIX']};
const time=x=>Number.isSafeInteger(x)&&x>0&&x<=253402300799999;
const key=p=>{if(!p||!Object.hasOwn(ids,p.market)||!ids[p.market].includes(p.indexId)||!/^\d{4}-\d{2}-\d{2}$/.test(p.tradingDay)||!Number.isFinite(Date.parse(p.tradingDay))||new Date(Date.parse(p.tradingDay)).toISOString().slice(0,10)!==p.tradingDay||p.session!=='REGULAR_CLOSE')throw Error('KEY_INVALID');return JSON.stringify([p.market,p.indexId,p.tradingDay,p.session]);};
export const route=p=>JSON.stringify([p.basis,p.closeAt,p.scheduleVersion,p.originalSource]);
export const scope=p=>JSON.stringify([p.market,p.indexId,p.basis,p.provider,p.originalSource,p.sourceSeriesId,p.rightsRef]);
const CLOCK="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
const HEAD='SELECT v.* FROM ic5_heads h JOIN ic5_versions v ON v.k=h.k AND v.rev=h.rev WHERE h.k=?';
export function createD1CloseLedger(db,{authorize,attest,attestCorrection,now=Date.now,leaseMs=120000,retryMs=300000,maxAttempts=6,accountAtDispatch=false}={}){
 if(typeof db?.prepare!=='function'||typeof authorize!=='function'||typeof attest!=='function'||typeof now!=='function'||![leaseMs,retryMs,maxAttempts].every(x=>Number.isSafeInteger(x)&&x>0)||maxAttempts>10||typeof accountAtDispatch!=='boolean')throw Error('CONFIG_INVALID');
 const first=(q,...a)=>db.prepare(q).bind(...a).first();
 const all=async(q,...a)=>{const r=await db.prepare(q).bind(...a).all();if(r.success!==true||!Array.isArray(r.results))throw Error('D1_READ_FAILED');return r.results;};
 const permitted=(op,p)=>{try{return authorize(op,structuredClone(p),now())===true;}catch{return false;}};
 const valid=p=>{const t=now();return time(t)&&time(p.closeAt)&&time(p.dueAt)&&p.dueAt>=p.closeAt&&p.dueAt<=t&&time(p.scheduleValidUntil)&&p.scheduleValidUntil>t&&time(p.rightsValidUntil)&&p.rightsValidUntil>t&&Number.isSafeInteger(p.rightsEpoch)&&p.rightsEpoch>0&&p.readAllowed===true&&p.automationAllowed===true&&p.storageAllowed===true&&p.analysisAllowed===true&&['basis','scheduleVersion','provider','originalSource','sourceSeriesId','rightsRef'].every(k=>typeof p[k]==='string'&&/^[A-Za-z0-9._:^/-]{1,128}$/.test(p[k]));};
 const until=p=>Math.min(p.scheduleValidUntil,p.rightsValidUntil);
 const rights=`EXISTS(SELECT 1 FROM ic5_rights r WHERE r.scope=? AND r.epoch=? AND r.valid_until>${CLOCK} AND r.collect=1 AND r.analysis=1)`;
 const owner=`k=? AND scope=? AND epoch=? AND route=? AND fence=? AND base=? AND mode=? AND state='running' AND lease>${CLOCK}`;
 const ownerArgs=(c,p)=>[c.k,scope(p),p.rightsEpoch,route(p),c.fence,c.base,c.mode];
 const jobClaim=(r)=>({status:'claimed',k:r.k,fence:r.fence,base:r.base,mode:r.mode,lease:r.lease,attempt:r.attempt});
 async function claim(policy,{mode='missing'}={}){const p=structuredClone(policy),k=key(p);if(!['missing','correction'].includes(mode))throw Error('MODE_INVALID');if(!valid(p)||!permitted('claim:'+mode,p))return {status:'denied'};
 const h=await first(HEAD,k);if(!valid(p)||!permitted('claim:'+mode,p))return {status:'denied'};if(h&&mode==='missing')return {status:'complete'};if(!h&&mode==='correction')return {status:'missing'};if(h&&h.route!==route(p))return {status:'scope-conflict'};
 const base=h?.rev??0,t=now(),lease=Math.min(t+leaseMs,until(p));
 const prior=await first('SELECT * FROM ic5_jobs WHERE k=?',k);if(prior&&prior.route!==route(p))return {status:'scope-conflict'};if(prior&&prior.scope!==scope(p)&&prior.state!=='complete'&&!permitted('claim:route-switch',p))return {status:'scope-conflict'};
 if(!valid(p)||!permitted('claim:'+mode,p))return {status:'denied'};
 const r=await first(`INSERT INTO ic5_jobs(k,scope,route,epoch,fence,lease,state,attempt,next_at,mode,base)
 SELECT ?,?,?,?,1,?,'running',${accountAtDispatch?0:1},0,?,? WHERE ?>${CLOCK} AND ${rights} AND COALESCE((SELECT rev FROM ic5_heads WHERE k=?),0)=? AND NOT EXISTS(SELECT 1 FROM ic5_jobs WHERE k=? AND fence<>?)
 ON CONFLICT(k) DO UPDATE SET scope=excluded.scope,epoch=excluded.epoch,fence=ic5_jobs.fence+1,lease=excluded.lease,state='running',attempt=CASE WHEN ic5_jobs.mode=excluded.mode AND ic5_jobs.state<>'complete' THEN ic5_jobs.attempt+${accountAtDispatch?0:1} ELSE ${accountAtDispatch?0:1} END,next_at=0,mode=excluded.mode,base=excluded.base
 WHERE ic5_jobs.fence=? AND ic5_jobs.route=excluded.route AND (ic5_jobs.state<>'running' OR ic5_jobs.lease<=${CLOCK}) AND (ic5_jobs.state='complete' OR ic5_jobs.next_at<=${CLOCK}) AND (ic5_jobs.mode<>excluded.mode OR ic5_jobs.state='complete' OR ic5_jobs.attempt<?) AND ic5_jobs.fence<9007199254740991 RETURNING *`,k,scope(p),route(p),p.rightsEpoch,lease,mode,base,lease,scope(p),p.rightsEpoch,k,base,k,prior?.fence??0,prior?.fence??0,maxAttempts);
 if(r)return jobClaim(r);const last=await first('SELECT * FROM ic5_jobs WHERE k=?',k);if(last?.state==='running'&&last.lease>now())return {status:'busy'};if(last?.state==='failed'&&last.next_at>now())return {status:'retry-later'};if(last?.state==='failed'&&last.mode===mode&&last.attempt>=maxAttempts)return {status:'exhausted'};return {status:'held'};}
 async function rebind(c,oldPolicy,newPolicy){const a=structuredClone(oldPolicy),p=structuredClone(newPolicy),k=key(p);if(c?.k!==k||key(a)!==k||route(a)!==route(p))return {status:'scope-conflict'};if(!valid(a)||!valid(p)||!permitted('rebind:from',a)||!permitted('rebind:to',p))return {status:'denied'};
 const r=await first(`UPDATE ic5_jobs SET scope=?,epoch=?,fence=fence+1,lease=MIN(lease,?) WHERE ${owner} AND ${rights} AND ${rights} AND ?>${CLOCK} AND fence<9007199254740991 RETURNING *`,scope(p),p.rightsEpoch,until(p),...ownerArgs(c,a),scope(a),a.rightsEpoch,scope(p),p.rightsEpoch,until(p));return r?jobClaim(r):{status:'denied'};}
 async function fail(c,policy){const p=structuredClone(policy);if(c?.k!==key(p)||!permitted('fail',p))return false;return !!await first(`UPDATE ic5_jobs SET state='failed',next_at=?+?*(1<<MAX(0,MIN(attempt-1,4))) WHERE ${owner} RETURNING fence`,now(),retryMs,...ownerArgs(c,p));}
 async function publish(claim,raw,policy,{signal}={}){const c=structuredClone(claim),p=structuredClone(policy),k=key(p);const held={status:'hold',reason:'STALE_OR_DENIED'};if(c?.k!==k||!valid(p)||!permitted('publish',p)||signal?.aborted)return held;
 const h=await first(HEAD,k);if((h?.rev??0)!==c.base||h&&h.route!==route(p))return held;const v=await validateIndexClose(raw,p,{now:now(),attest});if(v.status!=='validated-observation')return v;const next=v.record;const decision=await classifyIndexClose(h?JSON.parse(h.record):null,next,{attestCorrection});if(decision.action==='hold'||decision.action==='evidence-review')return {status:'hold',reason:decision.reason??'EVIDENCE_REVIEW_REQUIRED'};
 if(!valid(p)||!permitted('publish',p)||signal?.aborted)return held;
 const baseGuard='COALESCE((SELECT rev FROM ic5_heads WHERE k=?),0)=?';
 if(decision.action==='duplicate'){const r=await first(`UPDATE ic5_jobs SET state='complete' WHERE ${owner} AND ${rights} AND ?>${CLOCK} AND ${baseGuard} RETURNING fence`,...ownerArgs(c,p),scope(p),p.rightsEpoch,until(p),k,c.base);return r?{status:'duplicate',revision:c.base}:held;}
 const kind=decision.action==='initial-candidate'?'initial':'correction';if((kind==='initial'&&c.mode!=='missing')||(kind==='correction'&&c.mode!=='correction'))return {status:'hold',reason:'MODE_CONFLICT'};
 const rev=c.base+1;const r=await first(`INSERT INTO ic5_versions(k,rev,record,scope,epoch,route,economic,evidence,fence,kind) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ic5_jobs WHERE ${owner}) AND ${rights} AND ?>${CLOCK} AND ${baseGuard} RETURNING rev`,k,rev,JSON.stringify(next),scope(p),p.rightsEpoch,route(p),next.economicHash,next.evidenceHash,c.fence,kind,...ownerArgs(c,p),scope(p),p.rightsEpoch,until(p),k,c.base);return r?{status:'published',revision:r.rev,kind,invalidateAnalysis:decision.invalidateAnalysis}:held;}
 async function read(identity,{purpose='display'}={}){if(!['display','analysis'].includes(purpose))throw Error('PURPOSE_INVALID');const h=await first(`${HEAD} AND EXISTS(SELECT 1 FROM ic5_rights r WHERE r.scope=v.scope AND r.epoch=v.epoch AND r.valid_until>${CLOCK} AND r.${purpose}=1)`,key(identity));if(!h)return null;const record=JSON.parse(h.record);return permitted('read:'+purpose,record)?{revision:h.rev,record}:null;}
 async function pending(identity){const rows=await all(`SELECT o.rev,o.kind,v.record FROM ic5_outbox o JOIN ic5_versions v ON v.k=o.k AND v.rev=o.rev JOIN ic5_rights r ON r.scope=v.scope AND r.epoch=v.epoch WHERE o.k=? AND o.done=0 AND r.analysis=1 AND r.valid_until>${CLOCK} ORDER BY o.rev LIMIT 100`,key(identity));return rows.filter(r=>permitted('read:analysis',JSON.parse(r.record))).map(r=>({k:key(identity),revision:r.rev,kind:r.kind}));}
 async function ack(identity,rev){const k=key(identity);const r=await first('SELECT record FROM ic5_versions WHERE k=? AND rev=?',k,rev);if(!r||!permitted('ack',JSON.parse(r.record)))return false;return !!await first(`UPDATE ic5_outbox SET done=1 WHERE k=? AND rev=? AND done=0 AND EXISTS(SELECT 1 FROM ic5_versions v JOIN ic5_rights r ON r.scope=v.scope AND r.epoch=v.epoch WHERE v.k=ic5_outbox.k AND v.rev=ic5_outbox.rev AND r.analysis=1 AND r.valid_until>${CLOCK}) RETURNING rev`,k,rev);}
 async function authorizedForDispatch(c,p){
  if(c?.k!==key(p)||!valid(p)||!permitted('claim:'+c.mode,p))return false;
  return !!await first(`SELECT 1 permitted FROM ic5_jobs WHERE ${owner} AND ${rights} LIMIT 1`,...ownerArgs(c,p),scope(p),p.rightsEpoch);
 }
 // Replace the former dispatch SELECT with one fenced write; never refund a charge.
 async function chargeDispatch(c,p){
  if(!accountAtDispatch||c?.k!==key(p)||!Number.isSafeInteger(c.attempt)||c.attempt<0||c.attempt>=maxAttempts||
     !valid(p)||!permitted('claim:'+c.mode,p))return false;
  return !!await first(`UPDATE ic5_jobs SET attempt=attempt+1 WHERE ${owner} AND attempt=? AND attempt<? AND ${rights} AND ?>${CLOCK} RETURNING fence`,
    ...ownerArgs(c,p),c.attempt,maxAttempts,scope(p),p.rightsEpoch,until(p));
 }
 return Object.freeze({claim,rebind,fail,publish,read,pending,ack,authorizedForDispatch,...(accountAtDispatch?{chargeDispatch}:{})});
}

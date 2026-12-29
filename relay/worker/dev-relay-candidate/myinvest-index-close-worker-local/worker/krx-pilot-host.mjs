// Operates only on operator-verified inputs; no defaults for account headroom
// or claims about the exchange calendar. No Cloudflare administration here.
import {createKrxCloseDueLoader} from '../krx-close-due-loader.mjs';
import {krxPilotNewReadExpiresAt, krxPublicationPlan, krxCollectUntil} from '../krx-publication-policy.mjs';

const day=86400000, kst=9*3600000;
const sites={'^KS11':['INDEX:KOSPI','kospi_dd_trd'],'^KQ11':['INDEX:KOSDAQ','kosdaq_dd_trd']};
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,96}$/.test(x);
const integer=(x,min=1)=>Number.isSafeInteger(x)&&x>=min;
const routes={'KR:^KS11':['krx'],'KR:^KQ11':['krx']};
const same=(a,b)=>a.market===b.market&&a.indexId===b.indexId&&a.tradingDay===b.tradingDay&&
  a.session===b.session&&a.closeAt===b.closeAt&&a.scheduleVersion===b.scheduleVersion;

export function createKrxPilotHost({calendar,rights,budget,now=Date.now}={}){
  const invalid=()=>null;
  const at=now();
  if (!integer(at)||!integer(rights?.epoch)||!token(rights.ref)||rights.collect!==true||
      rights.storage!==true||rights.analysis!==true||!integer(rights.validUntil)||
      rights.validUntil<=at||rights.validUntil>krxPilotNewReadExpiresAt||
      !token(calendar?.schedule?.version)||!token(calendar?.schedule?.evidenceRef)) return invalid();
  const provider=budget?.provider, platform=budget?.platform, usage=budget?.usage;
  const hardCap=platform?.mode==='cloudflare-free-hard-cap';
  if((hardCap&&usage!=null)||(!hardCap&&platform?.mode!=null)) return invalid();
  const validWindow=(x,limit)=>token(x?.scope)&&integer(x.limit)&&x.limit<=limit&&
    integer(x.reserve,2)&&x.reserve<=x.limit;
  if(!validWindow(provider,10000)||!provider.scope.startsWith('krx:')||
     !validWindow(platform,100000)||!platform.scope.startsWith('platform:')||
     !token(budget.evidenceRef)||(!hardCap&&(usage?.approved!==true||!integer(usage.sampledAt)||
     usage.sampledAt>at||at-usage.sampledAt>=300000||Math.floor(usage.sampledAt/day)!==Math.floor(at/day)||
     !Array.isArray(usage.resources)||usage.resources.length!==3||
     !['worker-requests','d1-reads','d1-writes'].every(name=>usage.resources.some(r=>r.name===name&&
       integer(r.remaining,0)&&integer(r.requiredRemaining,0)&&integer(r.perJobUpper))))))
    return invalid();
  const cutoff=rights.validUntil;
  const snapshot=structuredClone(calendar);
  const rightsRef=rights.ref,rightsEpoch=rights.epoch;
  const reading=structuredClone(usage);
  const putWindows=(p,t,offset)=>{
    const start=Math.floor((t+offset)/day)*day-offset;
    return [{scope:p.scope,start,end:start+day,limit:p.limit,closeReserve:p.reserve,cost:1}];
  };
  const a=structuredClone(provider),b=structuredClone(platform);
  const plan=krxPublicationPlan({now:at,...snapshot,rightsUntil:cutoff});
  if(!['ready','not-yet-published'].includes(plan.status)) return invalid();
  const eligible=plan.eligible.filter(j=>at<krxCollectUntil(j));
  const usageUntil=hardCap?Infinity:Math.min(reading.sampledAt+300000,(Math.floor(at/day)+1)*day);
  const within=t=>integer(t)&&at<=t&&t<Math.min(cutoff,snapshot.schedule.validUntil,usageUntil);
  const jobTarget=t=>eligible.find(e=>same(e,t));
  const bound=t=>t?.market==='KR'&&Object.hasOwn(sites,t.indexId)&&
    t.basis===sites[t.indexId][0]&&t.originalSource==='KRX'&&!!jobTarget(t);
  const loadDue=createKrxCloseDueLoader({readCalendar:()=>snapshot,readRights:()=>({collect:true,validUntil:cutoff})});
  const policyFor=(n,t)=>{
    if(n!=='krx'||!bound(t))return null;
    return {...t,provider:n,sourceSeriesId:sites[t.indexId][1],rightsRef,rightsEpoch,
      dueAt:jobTarget(t).dueAt,scheduleValidUntil:snapshot.schedule.validUntil,rightsValidUntil:cutoff,
      readAllowed:true,automationAllowed:true,storageAllowed:true,analysisAllowed:true};
  };
  const authorize=(op,p,t)=>['route','claim:missing','publish','fail'].includes(op)&&within(t)&&bound(p)&&
    p.provider==='krx'&&p.sourceSeriesId===sites[p.indexId][1]&&p.rightsEpoch===rightsEpoch&&p.rightsRef===rightsRef&&
    p.dueAt===jobTarget(p).dueAt&&p.rightsValidUntil===cutoff&&p.scheduleValidUntil===snapshot.schedule.validUntil;
  return Object.freeze({
    providers:{krx:{windowsFor:()=>putWindows(a,now(),kst)}},routes,
    authorize,authorizeJob:(j,t)=>within(t)&&j.mode==='missing'&&bound(j.target)&&
      j.dueAt===jobTarget(j.target).dueAt&&t<j.expiresAt,
    authorizeMarket:(m)=>m==='KR'&&within(now()),policyFor,loadDue,
    // The composition also requires exact receipt provenance from the KRX adapter.
    attest:(raw,p)=>raw?.proofRef==='krx-daily-v1:'+p.sourceSeriesId+':'+p.tradingDay.replaceAll('-',''),
    attestCorrection:()=>false,platformView:()=>within(now())?
      (hardCap?{mode:'cloudflare-free-hard-cap'}:reading):null,
    platformWindows:(_,t)=>putWindows(b,t,0),
    windowsFor:()=>putWindows(a,now(),kst).map(w=>({...w,label:'daily',unit:'requests',requiredRemaining:2})),
    requestQuotaLabel:{krx:'daily'},poolConfig:{krx:{initial:1,max:1,queueMs:1000,sampleSize:2,targetMs:10000,maxQueue:10}},
  });
}

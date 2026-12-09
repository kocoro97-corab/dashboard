// Existing D1 snapshot schema and authenticated route, opt-in only.
// Host policy is supplied by the approved deployment; this does not grant rights.
const id=/^[A-Za-z0-9_.:-]{1,96}$/;
const safeTime=x=>Number.isSafeInteger(x)&&x>0;
const approvedIndex=(t,m)=>t?.kind==='index'&&t.market===m&&t.verified===true&&t.currency===(m==='KR'?'KRW':'USD')&&/^INDEX:[A-Za-z0-9._-]+$/.test(t.basis??'')&&
 ['venue','listing','currency','session','sessionId','basis'].every(k=>id.test(t[k]??''))&&
 [t.start,t.end,t.scheduleObservedAt,t.validUntil].every(safeTime)&&t.start<t.end;
const tradingDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&
 Number.isFinite(Date.parse(d))&&new Date(Date.parse(d)).toISOString().slice(0,10)===d;
// Only a server-supplied, verified set of writer-compatible windows may roll
// forward. Clock rules alone cannot establish a holiday or trading session.
function scheduledTarget(t,n){
 const w=t.windowSchedule;
 if(w===undefined)return t;
 if(w?.verified!==true||!id.test(w.version??'')||!safeTime(w.observedAt)||!safeTime(w.validUntil)||
    w.observedAt>n||w.validUntil<=n||!Array.isArray(w.windows)||!w.windows.length||w.windows.length>16)return null;
 const seen=new Set();
 for(let i=0;i<w.windows.length;i++){
  const v=w.windows[i],prev=w.windows[i-1];
  if(!v||!tradingDay(v.tradingDay)||!id.test(v.sessionId??'')||seen.has(v.sessionId)||
     !safeTime(v.start)||!safeTime(v.end)||v.start>=v.end||
     (prev&&(prev.end>v.start||prev.tradingDay>=v.tradingDay)))return null;
  seen.add(v.sessionId);
 }
 const i=w.windows.findLastIndex(v=>v.start<=n);
 if(i<0)return null;
 const {tradingDay:day,sessionId,start,end}=w.windows[i];
 const prev=w.windows[i-1];
 return {...t,tradingDay:day,sessionId,start,end,scheduleObservedAt:w.observedAt,
  validUntil:Math.min(w.validUntil,w.windows[i+1]?.start??w.validUntil),
  // This is only the comparison timestamp. The saved publisher must still
  // prove the actual previous close at that exact timestamp.
  previousCloseAt:prev&&prev.end<start?prev.end:undefined,
  priorSession:prev?{verified:true,tradingDay:prev.tradingDay,sessionId:prev.sessionId,start:prev.start,end:prev.end}:undefined};
}
export function configuredMarketSavedHost(env,now=Date.now){
 try{
  const raw=env.MYINVEST_SAVED_INDEX_SCOPE;
  if(typeof raw!=='string'||raw.length>12000)return null;
  const p=JSON.parse(raw);
  if(!safeTime(p.validUntil)||p.validUntil<=now()||!Array.isArray(p.targets)||p.targets.length>12||
     !Array.isArray(p.displayGrants)||p.displayGrants.length>24)return null;
  const identity=(t,r,presentation=false)=>['market','kind','venue','currency','listing','basis'].every(k=>t[k]===r[k])&&
   (presentation&&t.session==='regular'?'REGULAR':t.session)===r.session&&
   (t.sessionId===r.sessionId||t.priorSession?.verified===true&&t.priorSession.sessionId===r.sessionId&&(r.tradingDay===undefined||t.priorSession.tradingDay===r.tradingDay));
  const grant=(g,r)=>g?.displayAllowed===true&&g.market===r.market&&g.listing===r.listing&&
   typeof g.provider==='string'&&!/^nh(?:$|[-_])/i.test(g.provider)&&id.test(g.rightsRef??'')&&safeTime(g.validUntil)&&g.validUntil>now();
  const activeTargets=(q,n)=>p.targets.filter(t=>t&&t.market===q.market).map(t=>scheduledTarget(t,n)).filter(t=>approvedIndex(t,q.market)&&t.scheduleObservedAt<=n&&t.validUntil>n);
  const permitted=(q,r,presentation=false)=>q.dataset==='indices'&&p.validUntil>now()&&
    activeTargets(q,now()).some(t=>identity(t,r,presentation))&&
    p.displayGrants.some(g=>grant(g,r)&&g.provider===r.provider);
  return {
   resolveScope:(_principal,q)=>{
    if(q.dataset!=='indices'||p.validUntil<=now())return null;
    const targets=activeTargets(q,now()).filter(t=>p.displayGrants.some(g=>grant(g,t)));
    if(!targets.length)return null;
    const expiries=p.displayGrants.filter(g=>targets.some(t=>grant(g,t))).map(g=>g.validUntil);
    return {input:{targets},validUntil:Math.min(p.validUntil,...targets.map(t=>t.validUntil),...expiries)};
   },
   authorizeRecord:(_principal,q,r)=>permitted(q,r),
   authorizeView:(_principal,q,{data})=>p.validUntil>now()&&
    (data?.items??[]).every(row=>!row.data||permitted(q,{...row.target,...row.data,session:row.target.session},true))
  };
 }catch{return null;}
}

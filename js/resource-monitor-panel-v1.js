(function(root){
'use strict';
const num=v=>Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:2}):'미확인';
const time=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'미확인';
const unit={requests:'요청',credits:'크레딧',milliseconds:'ms',other:'별도 단위'};
// Copy/render only named, bounded diagnostics; never copy the server body.
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const stamp=(v,at)=>Number.isSafeInteger(v)&&v>0&&v<=at?v:null;
const day=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const phases=['REGULAR_CLOSE','AFTER_CHECKPOINT','AFTER_CLOSE'];
const states=['NOT_OBSERVED','INVALID_EVIDENCE','LEDGER_RUNNING','LEDGER_FAILED','LEDGER_COMPLETE'];
function collection(v,now=Date.now()){
 if(v?.schemaVersion!==1||v.scope!=='TRUSTED_HOST_EXISTING_EVIDENCE'||!stamp(v.observedAt,now))return null;
 const a=v.analysis,b=v.budget,at=v.observedAt;
 const analysis=a?.basis==='PIPELINE_RETURN_VALUE'&&stamp(a.sampledAt,at)?{
  sampledAt:a.sampledAt,stockRuns:count(a.stockRuns),groupRuns:count(a.groupRuns),strategyRuns:count(a.strategyRuns),
  archiveReused:count(a.archiveReused),strategyReused:count(a.strategyReused)
 }:null;
 const budget=b?.basis==='LOCAL_RESERVED_EXECUTION_MS'&&count(b.usedMs)!==null&&count(b.limitMs)!==null&&
   b.usedMs<=b.limitMs&&count(b.start)!==null&&count(b.end)!==null&&b.start<b.end?
   {usedMs:b.usedMs,limitMs:b.limitMs,start:b.start,end:b.end,current:now>=b.start&&now<b.end}:null;
 const close=Array.isArray(v.close)&&v.close.length<=24?v.close.filter(r=>['KR','US'].includes(r?.market)&&day(r.day)&&phases.includes(r.phase)&&states.includes(r.status))
  .map(r=>({market:r.market,day:r.day,phase:r.phase,status:r.status,completedAt:r.status==='LEDGER_COMPLETE'?stamp(r.completedAt,at):null})):[];
 return {scope:'TRUSTED_HOST_EXISTING_EVIDENCE',observedAt:at,hostRunning:typeof v.hostRunning==='boolean'?v.hostRunning:null,analysis,budget,close,cron:null,d1Persistence:null,cloudflareUsage:null};
}
function mount(host,{config=()=>root.MYINVEST_RESOURCE_MONITOR_CONFIG,relay=()=>root.MYINVEST_PERSISTENT_RELAY,session=()=>typeof LS==='function'?LS('invest_session_token'):null,verified=()=>root.DevelopmentSession?.getStatus()?.state==='VERIFIED',fetcher=(...a)=>root.fetch(...a)}={}){
 const n=(tag,text)=>{const e=root.document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
 const button=n('button','저장된 서버 자원 상태 조회'),status=n('p','연결 미확인 · 자동 조회하지 않습니다.'),results=n('div');button.type='button';status.setAttribute('role','status');host.append(n('p','로컬 원장 기준 · 제공처 실제 청구량 및 클라우드 전체 사용량과 다를 수 있습니다. 서로 다른 예산은 합산하지 않습니다.'),button,status,results);
 let alive=true,controller=null,epoch=0,timer=null,observedToken=null,observedEndpoint=null,evidence=null;
 function target(){try{const c=config(),r=relay();if(c?.enabled!==true||r?.profile!=='isolated')return null;const e=new URL(c.endpoint),base=new URL(r.endpoint);return e.protocol==='https:'&&e.origin===base.origin&&e.pathname==='/api/resource-monitor-v1'&&!e.username&&!e.password&&!e.search&&!e.hash?e.href:null;}catch{return null;}}
 function cancel(){epoch++;controller?.abort();controller=null;if(timer!==null){root.clearTimeout(timer);timer=null;}observedToken=session();observedEndpoint=null;evidence=null;results.replaceChildren();button.disabled=!target()||!verified()||!session();status.textContent=button.disabled?'연결 미설정 또는 인증 미확인 · 조회하지 않습니다.':'저장된 서버 상태를 수동 조회할 수 있습니다.';}
 function line(parent,label,value){const tr=n('tr');tr.append(n('th',label),n('td',value));parent.append(tr);}
 function drawCollection(v){
  const t=n('table');results.append(n('h3','서버 실행 증거'),t);
  line(t,'수집 호스트',v?.hostRunning===true?'표본에서 실행 중':v?.hostRunning===false?'표본에서 정지':'미확인');
  line(t,'Cron 발동 / 실제 D1 저장','미확인 / 미확인');
  line(t,'공식 Cloudflare 사용량','미확인');
  if(!v)return;
  line(t,'증거 표본',time(v.observedAt));
  line(t,'마감 원장','완료 기록은 실제 D1 원본 재조회 성공을 뜻하지 않습니다.');
  if(!v.close.length)line(t,'마감 원장 작업','미확인');
  const state={LEDGER_COMPLETE:'원장 완료',LEDGER_RUNNING:'원장 처리 중',LEDGER_FAILED:'원장 실패',INVALID_EVIDENCE:'증거 불일치',NOT_OBSERVED:'미확인'};
  for(const r of v.close)line(t,r.market+' · '+r.day+' · '+r.phase,state[r.status]+(r.completedAt?' · '+time(r.completedAt):''));
  line(t,'기존 분석 재사용 / 전략 재사용',v.analysis?num(v.analysis.archiveReused)+' / '+num(v.analysis.strategyReused)+'건 (표본 '+time(v.analysis.sampledAt)+')':'미확인');
  line(t,'로컬 예약 실행 예산',v.budget?num(v.budget.usedMs)+' / '+num(v.budget.limitMs)+' ms · '+(v.budget.current?'현재 구간':'이전 구간'):'미확인');
 }
 function draw(v){results.replaceChildren();results.append(n('p','응답 기준 '+time(v.at)+' (한국시간) · 물리 요청 집계 UTC 기준.'));
  const s=n('table');line(s,'프로세스 메모리 RSS',v.system?num(v.system.rssBytes===null?null:v.system.rssBytes/1048576)+' MiB':'미확인');line(s,'프로세스 CPU 누적',v.system?num(v.system.cpuUserUs===null||v.system.cpuSystemUs===null?null:(v.system.cpuUserUs+v.system.cpuSystemUs)/1000000)+'초':'미확인');line(s,'시스템 표본',v.system?(v.system.stale?'오래된 값 · ':'')+time(v.system.sampledAt):'미확인');results.append(s);
  for(const p of v.providers){const section=n('details'),title=n('summary',p.provider+' · '+({ready:'관측됨',stale:'오래된 표본',unknown:'미확인'}[p.status]));section.open=true;section.append(title,n('p','표본 '+time(p.sampledAt)+(p.refreshing?' · 갱신 중':'')));const t=n('table');line(t,'현재 처리 / 한도',p.load?num(p.load.active)+' / '+num(p.load.limit):'미확인');line(t,'대기열',num(p.load?.queued));line(t,'연속 실패 / 차단 종료',p.health?num(p.health.failures)+' / '+time(p.health.until):'미확인');line(t,'오늘 실제 요청 / 실패',p.physical?num(p.physical.today)+' / '+num(p.physical.failed):'미확인');for(const d of [7,30]){line(t,d+'일 평균 요청 (표본일)',p.physical?num(p.physical['average'+d])+' ('+num(p.physical['sampleDays'+d])+'일)':'미확인');line(t,d+'일 기준 예상 잔여 요청',num(p.physical?.['forecast'+d]?.remainingPhysicalStarts));}section.append(t);
   for(const q of p.quotas){const qt=n('table');section.append(n('h3',q.label+' · '+unit[q.unit]),qt);if(q.status!=='ready'){line(qt,'예산 상태',q.status==='expired'?'만료':'미확인');continue;}line(qt,'사용 / 한도',num(q.used)+' / '+num(q.limit));line(qt,'잔여 / 일반 조회 가능',num(q.remaining)+' / '+num(q.ordinaryRemaining));line(qt,'마감 보호 / 예상 필요량',num(q.closeReserve)+' / '+num(q.requiredRemaining));line(qt,'예상 필요량 대비 여유',num(q.headroom));line(qt,'7일 / 30일 평균',num(q.last7.averageUsed)+' / '+num(q.last30.averageUsed));line(qt,'평균 표본일',num(q.last7.sampleDays)+' / '+num(q.last30.sampleDays));line(qt,'예산 만료',time(q.end));}results.append(section);}
 }
 async function read(){if(!alive||controller)return;const endpoint=target(),token=session();if(!endpoint||!token||!verified()){cancel();return;}const run=++epoch,c=new AbortController();controller=c;evidence=null;observedEndpoint=null;button.disabled=true;results.replaceChildren();status.textContent='저장된 상태 조회 중';const current=()=>alive&&epoch===run&&!c.signal.aborted&&session()===token&&verified()&&target()===endpoint;const timeout=root.setTimeout(()=>{c.abort();if(alive&&epoch===run){epoch++;controller=null;timer=null;button.disabled=!target()||!verified()||!session();status.textContent='자원 상태 조회 시간 초과 · 미확인';}},10000);timer=timeout;
  try{const response=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'resourceMonitorV1',token}),signal:c.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});if(!current())return;if(!response.ok)throw Error();const b=await response.json();if(!current())return;if(b?.success!==true)throw Error();draw(root.MYInvestResourceMonitorViewV1.project(b.data));evidence=collection(b.data?.collectionEvidence);observedEndpoint=endpoint;drawCollection(evidence);status.textContent='저장된 상태 수신 완료 · 실측 범위에 한정';}catch{if(alive&&epoch===run){results.replaceChildren();evidence=null;observedEndpoint=null;status.textContent='자원 상태 조회 실패 또는 취소 · 미확인';}}finally{root.clearTimeout(timeout);if(alive&&epoch===run){timer=null;controller=null;button.disabled=!target()||!verified()||!session();if(c.signal.aborted)status.textContent='자원 상태 조회 시간 초과 · 미확인';}}
 }
 const sessionChanged=()=>{if(!verified()||session()!==observedToken||(!controller&&button.disabled))cancel();};
 button.addEventListener('click',read);root.addEventListener('myinvest:development-session',sessionChanged);root.addEventListener('myinvest:cancel-reads',cancel);cancel();
 return {collectionSnapshot(){if(!alive||!verified()||!session()||session()!==observedToken||target()!==observedEndpoint||!evidence)return null;
  const b=evidence.budget,now=Date.now();return {...evidence,close:evidence.close.map(r=>({...r})),analysis:evidence.analysis&&{...evidence.analysis},budget:b&&{...b,current:now>=b.start&&now<b.end}};},destroy(){alive=false;cancel();button.removeEventListener('click',read);root.removeEventListener('myinvest:development-session',sessionChanged);root.removeEventListener('myinvest:cancel-reads',cancel);host.replaceChildren();}};
}
root.MYInvestResourceMonitorPanelV1=Object.freeze({mount});
})(window);

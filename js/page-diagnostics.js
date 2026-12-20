/* Integrated read-only diagnostic projection. No requests, writes or timers. */
(function(root){
'use strict';
const GROUPS=[
 ['connection','공통 연결',['settings','shared'],[],['인증 상태','Worker·GAS·D1 구간별 실환경 증거']],
 ['market','시장데이터',['home','market'],['aapl5m','korean5m'],['원천 정확성·거래일·실제 시세 검증']],
 ['storage','데이터 관리',[],[],['미접속 자동수집','영속 저장·재조회·마감·정정 증거']],
 ['analysis','투자분석',['sectors','stocks'],[],['시장·산업·종목 분석 근거 및 리비전 검증']],
 ['strategy','투자전략',['strategy','coach','performance'],[],['투자코치·투자성과 실제 호스트 및 저장분석 증거']],
 ['account','계좌관리',['accounts'],['accountLive','externalStore'],['승인된 실계좌 자료 정확성·개인정보 분리']],
 ['information','정보 제공',['news'],['briefingLive'],['07시 원문 자동저장·신규 날짜 인식·캘린더 검증']],
 ['speed','성능·자원',['diagnostics'],[],['서버 전체 호출량·무료 사용량·중복 처리 증거']]
];
const PUBLIC_IDS=['^KS11','^KQ11','k3','k4','^GSPC','^IXIC','^DJI','^SOX','^VIX','^TNX','^IRX','KRW=X','DX-Y.NYB','ES=F','NQ=F','YM=F','GC=F','CL=F','TICK'];
const SOURCES={N:'네이버',Y:'Yahoo',D:'다음',H:'NH',W:'NH PLUG',F:'NH선물',K:'KIS',C:'코스콤',I:'IBKR',X:'dxFeed',M:'수동'};
const PAGES=new Set(GROUPS.flatMap(g=>g[2]));
const STATES=new Set(['NOT_VISITED','mounted','ready','error']);
const CHECK_STATES=new Set(['NOT_RUN','NOT_CONNECTED','RUNNING','BLOCKED','CANCELLED','PASS','PARTIAL','FAIL']);
const LAYERS=new Set(['browser','relay','gas','nh','storage','unknown']);
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const ms=v=>Number.isSafeInteger(v)&&v>=0&&v<=86400000?v:null;
const time=(v,now)=>Number.isSafeInteger(v)&&v>0&&v<=now?v:null;
const list=v=>Array.isArray(v)?v:[];
const known=(v,set,fallback)=>set.has(v)?v:fallback;
function publicQuotes({quotes,received,sources,ttl,now=Date.now()}={}){
 if(!quotes||typeof quotes!=='object'||!Number.isSafeInteger(now))return [];
 return PUBLIC_IDS.map(id=>{
  const q=quotes[id],has=Number.isFinite(q?.p)&&(id==='TICK'||q.p>0),at=time(received?.[id],now),obs=time(q?.observedAt,now),maxAge=typeof ttl==='function'?ttl(id):null;
  const status=!has?'NO_MEMORY_VALUE':q.refreshFailed===true?'REFRESH_FAILED':q.stale===true?'STALE_FLAG':!at||!Number.isFinite(maxAge)||maxAge<=0?'AGE_UNKNOWN':now-at>=maxAge?'RECEIPT_EXPIRED':'RECEIPT_VALID';
  return {id,status,source:Object.hasOwn(SOURCES,sources?.[id])?SOURCES[sources[id]]:null,observedAt:obs,receivedAt:at,receiptAgeMs:at===null?null:now-at,contractVerified:['k3','k4'].includes(id)?q?.contractVerified===true:null};
 });
}
function build({snapshot,session,routes,data,relay,publicRows=[],now=Date.now(),version=null}={}){
 const auth=snapshot?.authenticated===true;
 const pages=auth?list(snapshot.pages).filter(r=>PAGES.has(r?.page)):[];
 const checks=auth?list(snapshot.checks):[];
 const issues=auth?list(snapshot.issues).slice(0,100):[];
 const samples=auth?list(routes?.samples).slice(-50):[];
 const timings=auth?list(data).slice(-50):[];
 const marketReads=auth?list(routes?.marketReads).slice(-50):[];
 // Fixed identifiers and enums only. Never include raw input objects or error messages.
 const quoteRows=auth?list(publicRows).filter(r=>PUBLIC_IDS.includes(r?.id)).map(r=>({id:r.id,status:known(r.status,new Set(['NO_MEMORY_VALUE','REFRESH_FAILED','STALE_FLAG','AGE_UNKNOWN','RECEIPT_EXPIRED','RECEIPT_VALID']),'AGE_UNKNOWN'),source:Object.values(SOURCES).includes(r.source)?r.source:null,observedAt:time(r.observedAt,now),receivedAt:time(r.receivedAt,now),receiptAgeMs:count(r.receiptAgeMs),contractVerified:typeof r.contractVerified==='boolean'?r.contractVerified:null})):[];
 const groups=GROUPS.map(([id,label,ps,cs,gaps])=>{
  const pageStates=ps.filter(p=>p!=='shared').map(page=>{const row=pages.find(r=>r.page===page);return {page,status:row?known(row.status,STATES,'NOT_VISITED'):'NOT_CONNECTED'};});
  const checkStates=cs.map(id=>({id,status:known(checks.find(r=>r.id===id)?.status,CHECK_STATES,'NOT_CONNECTED')}));
  const hits=issues.map((r,i)=>({r,i})).filter(({r})=>ps.includes(r?.page)&&r.active===true).map(({i})=>i);
  const recovered=issues.filter(r=>ps.includes(r?.page)&&r.active===false).length;
  const routeSamples=samples.filter(r=>ps.includes(r?.page)&&['navigation','refresh'].includes(r.phase));
  const relatedData=timings.filter(r=>ps.includes(r?.view)||(id==='analysis'&&r?.view==='themes'));
  const badCheck=checkStates.some(r=>['FAIL','PARTIAL','BLOCKED'].includes(r.status));
  const pending=pageStates.some(r=>r.status==='mounted')||checkStates.some(r=>r.status==='RUNNING');
  const badPage=pageStates.some(r=>r.status==='error');
  const latestBy=(rows,key)=>[...new Map(rows.map(r=>[key(r),r])).values()];
  const latestRoutes=latestBy(routeSamples,r=>r.page),latestData=latestBy(relatedData,r=>[r.view,r.market,r.mode,r.period].join('|'));
  const savedFailures=id==='storage'&&latestBy(samples.filter(r=>r.phase==='saved_lookup'),r=>r.page).some(r=>['failed','missing','partial'].includes(r.result));
  const adverse=['failed','partial','stale'];
  const quoteWarning=id==='market'&&quoteRows.some(r=>['REFRESH_FAILED','STALE_FLAG','RECEIPT_EXPIRED'].includes(r.status));
  const observed=pageStates.some(r=>r.status==='ready')||checkStates.some(r=>r.status==='PASS')||routeSamples.length>0||relatedData.length>0||(id==='market'&&quoteRows.some(r=>r.status!=='NO_MEMORY_VALUE'))||(id==='connection'&&session?.state==='VERIFIED')||(id==='storage'&&samples.some(r=>r.phase==='saved_lookup'))||(id==='speed'&&(samples.length>0||marketReads.length>0||timings.length>0));
  const status=!auth?'NOT_OBSERVED':hits.length||badPage||badCheck||quoteWarning||savedFailures||latestRoutes.some(r=>adverse.includes(r.result))||latestData.some(r=>adverse.includes(r.status))?'REVIEW':pending?'IN_PROGRESS':observed?'OBSERVED_PARTIAL':'NOT_OBSERVED';
  return {id,label,status,pages:pageStates,checks:checkStates,activeIssueIndexes:hits,recoveredRecords:recovered,routeSamples:routeSamples.length,analysisSamples:relatedData.length,unverified:gaps};
 });
 // Group by observed layer/scope, NOT by assumed root cause; indexes link the original safe hub records.
 const buckets=new Map();issues.forEach((r,i)=>{if(r?.active!==true)return;const layer=known(r.layer,LAYERS,'unknown'),scope=r.scope==='account'?'account':r.scope==='public'?'public':'other',key=layer+'|'+scope;let b=buckets.get(key);if(!b){b={layer,scope,issueIndexes:[],pages:[]};buckets.set(key,b)}b.issueIndexes.push(i);if(PAGES.has(r.page)&&!b.pages.includes(r.page))b.pages.push(r.page)});
 const lanes=['public_read','nh_quote','krx_saved_close'].map(kind=>{const rows=marketReads.filter(r=>r?.kind===kind);const queues=rows.map(r=>ms(r.queueMs)).filter(v=>v!==null);const physical=rows.map(r=>ms(r.physicalMs)).filter(v=>v!==null);return {kind,count:rows.length,response:rows.filter(r=>r.outcome==='response').length,httpError:rows.filter(r=>r.outcome==='http_error').length,transportError:rows.filter(r=>r.outcome==='transport_error').length,cancelled:rows.filter(r=>r.outcome==='cancelled').length,deferred:rows.filter(r=>r.outcome==='deferred').length,cancelReasons:Object.fromEntries(['consumer_abort','route_change','scope_invalidated','unclassified'].map(reason=>[reason,rows.filter(r=>r.outcome==='cancelled'&&(['consumer_abort','route_change','scope_invalidated'].includes(r.cancelReason)?r.cancelReason:'unclassified')===reason).length])),maxQueueMs:queues.length?Math.max(...queues):null,maxPhysicalMs:physical.length?Math.max(...physical):null}});
 const saved=samples.filter(r=>r.phase==='saved_lookup');
 return {schemaVersion:2,scope:'PASSIVE_CURRENT_SESSION_AND_PUBLIC_MEMORY',authenticated:auth,version:typeof version==='string'&&/^[a-f0-9]{12}$/.test(version)?version:null,generatedAt:time(now,now),groups,issueBuckets:[...buckets.values()],publicQuotes:quoteRows,performance:{lanes,savedLookups:{count:saved.length,cacheHits:saved.filter(r=>r.cacheHit===true).length,failed:saved.filter(r=>r.result==='failed').length,missing:saved.filter(r=>r.result==='missing').length,cancelled:saved.filter(r=>r.result==='cancelled').length},analysisSamples:timings.length,relayActive:auth?count(relay?.active):null,relayQueued:auth?count(relay?.queued):null},limitations:['NO_NEW_NETWORK_CALLS','NO_INDEPENDENT_DATA_ACCURACY_ATTESTATION','NO_SERVER_STORAGE_OR_CRON_ATTESTATION','NO_END_TO_END_PASS_FROM_ROUTE_READY','NO_ROOT_CAUSE_FROM_LAYER_BUCKET','FIXED_PUBLIC_SYMBOLS_ONLY'],networkCalls:0,credentialsIncluded:false,accountDataIncluded:false};
}
const WARM_FIELDS=['scheduled','started','completed','partial','unavailable','failed','cancelled','skipped','reused','recentSkips','partialScheduled','rateLimited','followups'];
function publicBackground(value,authenticated){
 if(authenticated!==true||!value||typeof value!=='object')return null;
 const view=Object.fromEntries(WARM_FIELDS.map(k=>[k,Object.hasOwn(value,k)?count(value[k]):null]));
 const terminal=Array.isArray(value.terminal)?value.terminal.slice(-16).filter(r=>
  ['benchmark','stock','market-inputs'].includes(r?.kind)&&['KR','US'].includes(r.market)&&
  ['completed','partial','unavailable','failed','cancelled','skipped','reused','rateLimited'].includes(r.outcome)&&count(r.elapsedMs)!==null
 ).map(({kind,market,outcome,elapsedMs})=>({kind,market,outcome,elapsedMs,storage:'not_verified'})):[];
 return Object.values(view).some(v=>v!==null)?{...view,...(terminal.length?{terminal}:{})}:null;
}
// Comparison rows only aggregate bounded existing observations. Missing is not zero.
const COMPARE_PAGES=['home','market','sectors','stocks','strategy','news','settings','diagnostics','coach','performance'];
const COMPARE_PHASES=['mount','navigation','refresh'];
const COMPARE_RESULTS=['ready','partial','failed','cancelled','unavailable'];
const COMPARE_LANES=['public_read','nh_quote','krx_saved_close'];
function comparison({authenticated,verified,routes,data,relay,collection,now=Date.now()}={}){
 const missing=()=>({status:'NOT_OBSERVED',value:null});
 const observation=(value,basis)=>value===null?missing():{status:'OBSERVED',value,basis};
 const eligible=authenticated===true&&verified===true;
 const screen=eligible?list(routes?.samples).slice(-50).filter(r=>COMPARE_PAGES.includes(r?.page)&&
  COMPARE_PHASES.includes(r.phase)&&COMPARE_RESULTS.includes(r.result)&&ms(r.elapsedMs)!==null):[];
 const byScreen=COMPARE_PAGES.map(page=>({page,phases:Object.fromEntries(COMPARE_PHASES.map(phase=>{
  const rows=screen.filter(r=>r.page===page&&r.phase===phase);
  if(!rows.length)return [phase,missing()];
  const ready=rows.filter(r=>r.result==='ready').map(r=>r.elapsedMs).sort((a,b)=>a-b);
  return [phase,observation({statuses:Object.fromEntries(COMPARE_RESULTS.map(k=>[k,rows.filter(r=>r.result===k).length])),
   readyMedianMs:ready.length?ready[Math.floor((ready.length-1)/2)]:null},'BROWSER_RETAINED_SAMPLE_WINDOW')];
 }))}));
 const market=eligible?list(routes?.marketReads).slice(-50).filter(r=>['home','market'].includes(r?.page)&&
  COMPARE_LANES.includes(r.kind)&&['response','http_error','transport_error','cancelled','deferred'].includes(r.outcome)):[];
 // Existing market meter starts on the leased job, not on consumers joining it.
 // It does not identify upstream requests or allow global/per-provider dedupe.
 const physicalByLane=Object.fromEntries(COMPARE_LANES.map(kind=>{
  const rows=market.filter(r=>r.kind===kind);
  const dispatchKnown=rows.length>0&&rows.every(r=>ms(r.physicalMs)!==null||(['cancelled','deferred'].includes(r.outcome)&&r.physicalMs===null));
  return [kind,observation(dispatchKnown?rows.filter(r=>ms(r.physicalMs)!==null).length:null,'BROWSER_RELAY_DISPATCH_RECORDED')];
 }));
 const tracked=eligible?list(data).slice(-50).filter(r=>['sectors','themes','strategy'].includes(r?.view)&&
  count(r.analysisId)!==null&&r.analysisId>0&&[1,5,20,60].includes(r.period)):[];
 const analysis=Object.fromEntries(['sectors','themes','strategy'].map(view=>{
  const unique=[...new Map(tracked.filter(r=>r.view===view).map(r=>[r.analysisId,r])).values()];
  return [view,observation(unique.length?{attempted:unique.length,analysisCompleted:unique.filter(r=>ms(r.analysisCompleteMs)!==null).length,
   finalDomObserved:unique.filter(r=>ms(r.finalDomMs)!==null).length}:null,'BROWSER_ANALYSIS_ID_SAMPLE_WINDOW')];
 }));
 const server=eligible&&collection?.scope==='TRUSTED_HOST_EXISTING_EVIDENCE'&&time(collection.observedAt,now)!==null?collection:null;
 const a=server?.analysis;
 const hostValues=['stockRuns','groupRuns','strategyRuns','archiveReused','strategyReused'];
 const projectedAnalysis=a&&time(a.sampledAt,server.observedAt)!==null&&hostValues.some(k=>count(a[k])!==null)
  ?observation({sampledAt:a.sampledAt,...Object.fromEntries(hostValues.map(k=>[k,count(a[k])]))},'EXISTING_HOST_PIPELINE_RETURN_VALUE'):missing();
 return {schemaVersion:1,scope:'RETAINED_BROWSER_SAMPLES_WITH_OPTIONAL_EXISTING_HOST_EVIDENCE',
  comparisonLimits:['NO_DEVICE_OR_NETWORK_INFERENCE','NO_SERVER_OR_PROVIDER_CALL_COUNT','NO_D1_METADATA_ATTESTATION','NO_GLOBAL_PHYSICAL_DEDUP'],
  screen:byScreen,relay:{physicalByLane,joinEvents:observation(eligible?count(relay?.sharedJoins):null,'DOCUMENT_CUMULATIVE_SHARED_CONSUMER_JOINS'),
   uniqueWireRequests:missing(),providerCalls:missing()},analysis,host:{pipeline:projectedAnalysis,d1Metadata:missing()}};
}
const api=Object.freeze({build,publicQuotes,publicBackground,comparison});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestDiagnosticSummaryV2=api;
})(typeof globalThis!=='undefined'?globalThis:this);

if(typeof window!=='undefined') /* Development verification center. Reading the overview never calls any API. */
(function(root){
'use strict';
if(!root.DevelopmentDiagnostics||!AppRouter.routes.includes('diagnostics'))return;
const {node,button}=DashboardPages,hub=root.DevelopmentDiagnostics;
const buildVersion=(()=>{try{return new URL(root.document.currentScript.src).searchParams.get('dev')}catch{return null}})();
const labels={NOT_VISITED:'미점검',mounted:'화면 구성됨 · 데이터 확인 중',ready:'화면 연결 확인',error:'화면 처리 오류',NOT_RUN:'실행 전',NOT_CONNECTED:'결과 수집 미연결',RUNNING:'실행 중',BLOCKED:'실행 불가',CANCELLED:'취소됨',PASS:'성공 · 브라우저 관측',PARTIAL:'일부 성공',FAIL:'실행 오류'};
function checkHint(row){switch(row.status){case 'NOT_CONNECTED':return '이 통합표의 검사 결과 수집이 아직 연결되지 않았습니다.';case 'NOT_RUN':return '아래 수동 연결 검사에서 조회 버튼을 눌러 실행하세요.';case 'RUNNING':return row.phase==='CAPABILITY'?'중계 연결 조건 확인 중':'자료 요청·수신 중';case 'BLOCKED':return '실행을 시도했으나 중계 연결 조건이 충족되지 않았습니다.';case 'CANCELLED':return '완료 전에 화면 이동·닫기 등으로 취소되었습니다. 다시 실행할 수 있습니다.';case 'FAIL':return '실행했으나 요청 또는 자료 검증에 실패했습니다. 오류 코드를 확인하세요.';case 'PASS':return '수신·검증 완료'+(row.bars?' · '+row.bars+'개 봉':'')+' · 실시간 여부 미검증';case 'PARTIAL':return '자료 일부를 확인했습니다. 수동 검사 패널의 누락·주의 내용을 확인하세요.';default:return '상태 확인 필요'}}
const sessionStates={VERIFIED:'인증 확인',VERIFYING:'인증 확인 중',RESTORING:'기존 세션 복원 중',RETRYING:'연결 재확인 중',ENDED:'종료',SIGNED_OUT:'로그아웃',PASSWORD_CHANGE_REQUIRED:'비밀번호 변경 필요'};
function sessionEvidence(){const s=root.DevelopmentSession?.getStatus()||{};return {mode:'BROWSER_OBSERVED_SESSION_METADATA',clientInactivityMs:s.inactivityMs===3600000?3600000:null,serverPolicyIdleMs:[300000,3600000].includes(s.serverPolicyIdleMs)?s.serverPolicyIdleMs:null,serverIdleMs:[300000,3600000].includes(s.serverIdleMs)?s.serverIdleMs:null,state:Object.hasOwn(sessionStates,s.state)?s.state:'UNKNOWN',code:['SESSION_REJECTED','SESSION_VERIFY_UNAVAILABLE','SESSION_IDLE_EXPIRED','SESSION_TRANSPORT_UNAVAILABLE','SESSION_RESPONSE_UNCONFIRMED','SESSION_RESTORE_UNAVAILABLE'].includes(s.code)?s.code:null,http:Number.isInteger(s.http)&&s.http>=100&&s.http<=599?s.http:null,independentTransportVerification:false}}
const layer={browser:'브라우저',relay:'중계',gas:'GAS',nh:'NH',storage:'저장',unknown:'구간 미확인'};
const time=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'미확인';
const table=headers=>{const t=node('table'),head=node('tr');for(const h of headers)head.append(node('th',h));t.append(head);return t};
DashboardPages.register('diagnostics',()=>{
 let view,boardHost=null,summary,issues,coverage,checks,copyText,copyStatus,sessionStatus,performanceHost,performanceDetails,integratedHost,warmRender=null,probe=null,resourcePanel=null,collectPanel=null,active=false,filter='all',pageFilter='all';
 function draw(){if(!active)return;const data=hub.snapshot();const report=renderIntegrated(data);drawBoard(data,report);warmRender?.();const fail=data.issues.filter(r=>r.active).length,unvisited=data.pages.filter(r=>r.status==='NOT_VISITED').length;
  const session=sessionEvidence();if(sessionStatus)sessionStatus.textContent='세션: 화면 활동 기준 60분 · 서버 정책 '+(session?.serverPolicyIdleMs?session.serverPolicyIdleMs/60000+'분':'미확인')+' · 현재 인증 세션 '+(session?.serverIdleMs?session.serverIdleMs/60000+'분':'미확인')+' · 서버 응답 '+(sessionStates[session.state]||'미확인')+(session?.code?' · '+session.code:'');
  summary.replaceChildren();for(const [title,value] of [['수집 오류',fail],['해결 기록',data.issues.length-fail],['미점검 메뉴',unvisited],['실행 전 검사',data.checks.filter(r=>r.status==='NOT_RUN').length],['실행 중 검사',data.checks.filter(r=>r.status==='RUNNING').length],['검사 오류',data.checks.filter(r=>r.status==='FAIL').length]]){const card=node('div');card.append(node('small',title),node('strong',String(value)));summary.append(card)}
  const rows=data.issues.filter(r=>(filter==='all'||(filter==='active'?r.active:!r.active))&&(pageFilter==='all'||r.page===pageFilter));issues.replaceChildren();
  if(!rows.length)issues.append(node('p','해당 범위에 수집된 오류가 없습니다. 미점검 항목은 정상 판정을 하지 않습니다.','dv-muted'));
  else{const t=table(['메뉴·상태','오류 코드','발생 구간·HTTP','최근 관측']);for(const row of rows.slice().reverse()){const tr=node('tr');tr.dataset.diagnosticCode=row.code;tr.append(node('td',(DevelopmentDiagnosticLabels[row.page]||'공통')+' · '+(row.active?'발생 기록':'후속 요청으로 해결')),node('td',row.code+(row.context?' · '+row.context:'')+(row.count>1?' · '+row.count+'건':'')),node('td',(row.source==='read'?(row.scope==='account'?'계좌 읽기 · ':'공개 읽기 · '):'')+layer[row.layer]+(row.http?' · '+row.http:'')),node('td',time(row.at)));t.append(tr)}issues.append(t)}
  coverage.replaceChildren();const pages=table(['메뉴','화면 연결','수집 오류','이동']);for(const row of data.pages){const tr=node('tr'),go=node('td'),link=node('a',row.label+' 열기');link.href='#/'+row.page;go.append(link);tr.append(node('td',row.label),node('td',labels[row.status]),node('td',String(data.issues.filter(r=>r.page===row.page&&r.active).length)),go);pages.append(tr)}coverage.append(pages);
  checks.replaceChildren();const t=table(['검사','현재 세션 결과','최근 상태 시각']);for(const row of data.checks){const tr=node('tr'),state=node('td');tr.dataset.checkId=row.id;tr.dataset.checkState=row.status;state.append(node('strong',labels[row.status]||'상태 미확인'),node('p',checkHint(row),'dv-muted'));if(row.code)state.append(node('small',row.code+(row.http?' · HTTP '+row.http:'')));tr.append(node('td',row.label),state,node('td',time(row.at)));t.append(tr)}checks.append(t,node('p','실행 전은 버튼을 누르기 전이며 자동 실행 대기가 아닙니다. 결과 수집 미연결은 이 표의 수집 기능을 뜻하며 기존 기능의 성공·실패 판정이 아닙니다. 현재 로그인에서 관측한 결과만 표시하며 페이지 새로고침·재로그인 시 초기화됩니다.','dv-muted'));
 }
 function integrated(data=hub.snapshot()){
  const meter=root.MYInvestWebPerformance,now=Date.now();let publicRows=[];
  if(data.authenticated===true)try{publicRows=root.MYInvestDiagnosticSummaryV2.publicQuotes({quotes:typeof Q==='undefined'?null:Q,received:typeof QT==='undefined'?null:QT,sources:typeof SRC==='undefined'?null:SRC,ttl:id=>root.MYInvestDataFreshnessPolicyV1?.marketQuoteTtl(id),now});}catch{}
  return root.MYInvestDiagnosticSummaryV2.build({snapshot:data,session:sessionEvidence(),routes:meter?.snapshot?.(),data:meter?.dataSnapshot?.(),relay:root.DashboardTransport?.readState?.(),publicRows,now,version:buildVersion});
 }
 const krxReadback=data=>data.authenticated===true?(root.MyInvestKrxSavedClosePanel?.evidence?.()??null):null;
 function drawBoard(data,report){const board=root.MYInvestSystemBoardV1;if(!boardHost||!board||!report)return;try{board.render(boardHost,board.model({report,snapshot:data,session:sessionEvidence(),hubStatus:root.MYInvestDataHub?.status?.(),routeSummary:root.MYInvestWebPerformance?.snapshot?.()?.summary,sources:root.MYInvestSourceManagerV1?.shared?.snapshot?.(),dispatch:root.MYInvestQuoteDispatchV1?.stats?.(),now:Date.now()}),{setPref:(kind,pref)=>{root.MYInvestSourceManagerV1?.shared?.setPref?.(kind,pref);draw()}})}catch{boardHost.replaceChildren()}}
 function renderIntegrated(data){if(!integratedHost)return null;const report=integrated(data);integratedHost.replaceChildren();
  const state={REVIEW:'확인 필요',IN_PROGRESS:'진행 중',OBSERVED_PARTIAL:'일부 관측 · 종합 미확정',NOT_OBSERVED:'미관측'};
  const t=table(['기능군','현재 관측 상태','오류/회복 기록']);for(const g of report.groups){const tr=node('tr');tr.append(node('td',g.label),node('td',state[g.status]),node('td',g.activeIssueIndexes.length+' / '+g.recoveredRecords));t.append(tr)}
  integratedHost.append(node('p','현재 로그인 및 공개 시세 메모리의 수동·자동 실행 결과를 모아 표시합니다. 미관측·화면 연결·일부 관측은 정상 완료 판정이 아닙니다. 개발 빌드: '+(report.version||'미확인'),'dv-muted'),t);
  const detail=node('details');detail.append(node('summary','오류 발생 구간과 추가 검증 필요사항'));
  for(const b of report.issueBuckets)detail.append(node('p',(layer[b.layer]||'구간 미확인')+' · '+(b.scope==='account'?'계좌 읽기':b.scope==='public'?'공개 읽기':'기타')+' · '+b.issueIndexes.length+'건 · 관측 메뉴 '+b.pages.map(p=>DevelopmentDiagnosticLabels[p]||p).join(', ')+' · 공통 원인 확정 아님'));
  for(const g of report.groups){const unknown=g.pages.filter(p=>p.status==='NOT_CONNECTED').map(p=>DevelopmentDiagnosticLabels[p.page]||({coach:'투자코치',performance:'투자성과'})[p.page]||p.page);detail.append(node('p',g.label+' — '+g.unverified.join(' / ')+(unknown.length?' · 화면 상태 수집 미연결: '+unknown.join(', '):'')));}integratedHost.append(detail);
  const quotes=node('details');quotes.append(node('summary','공개 주요 지표 메모리 상태 (현재 시세 정확성 판정 아님)'));
  const qt=table(['지표','수신 상태·출처','관측/수신 시각']);const qs={NO_MEMORY_VALUE:'메모리 값 없음',REFRESH_FAILED:'최근 갱신 실패',STALE_FLAG:'지연 표시',AGE_UNKNOWN:'유효성 미확인',RECEIPT_EXPIRED:'수신 유효시간 경과',RECEIPT_VALID:'수신 유효시간 내'};
  for(const q of report.publicQuotes){const tr=node('tr');tr.append(node('td',q.id),node('td',qs[q.status]+' · '+(q.source||'미확인')+(q.contractVerified===null?'':q.contractVerified?' · 계약 확인':' · 계약 미확인')),node('td',time(q.observedAt)+' / '+time(q.receivedAt)));qt.append(tr)}
  quotes.append(report.publicQuotes.length?qt:node('p','공개 메모리 관측 없음'));integratedHost.append(quotes);
  const perf=node('details');perf.append(node('summary','요청 경로별 대기·응답 및 저장자료 재사용'));
  const pt=table(['요청 경로','관측/오류/취소/제한 대기','최대 대기/응답']);for(const r of report.performance.lanes){const tr=node('tr');tr.append(node('td',r.kind),node('td',r.count+' / '+(r.httpError+r.transportError)+' / '+r.cancelled+' / '+r.deferred),node('td',(r.maxQueueMs??'미측정')+' / '+(r.maxPhysicalMs??'미측정')+' ms'));pt.append(tr)}
  const saved=report.performance.savedLookups;perf.append(pt,node('p','KRX 저장자료 표시 관측 '+saved.count+'건 · 메모리 재사용 '+saved.cacheHits+'건 · 분석 계측 '+report.performance.analysisSamples+'건. HTTP 응답은 데이터 정확성을 보증하지 않습니다.'));integratedHost.append(perf);
  const krx=node('details');krx.append(node('summary','KRX 공식 마감 저장본 응답 증거'));
  const sample=krxReadback(data);
  if(!sample)krx.append(node('p','미확인 · 최근 5분 내 이 로그인에서 검증된 저장 조회 응답이 없습니다.'));
  else{
   krx.append(node('p',sample.tradingDay+' 거래일 · 브라우저 응답 '+time(sample.observedAt)+' KST. 실제 저장 시각 및 Cron 발동은 미확인.'));
   const rows=table(['지수','응답 결과','리비전']);
   const names={'^KS11':'코스피','^KQ11':'코스닥'},states={stored:'저장본 재조회 응답',missing:'저장본 응답 없음',invalid:'응답 자료 검증 불일치'};
   for(const item of sample.items){const tr=node('tr');tr.append(node('td',names[item.indexId]),node('td',states[item.status]),node('td',String(item.revision??'미확인')));rows.append(tr);}
   krx.append(rows);
  }
  integratedHost.append(krx);
  return report;
 }
 const DevelopmentDiagnosticLabels={home:'홈',market:'글로벌 시장',leaders:'시장주도 TOP20',sectors:'산업·테마',stocks:'종목 분석',strategy:'투자 전략',news:'뉴스·이벤트',accounts:'내 계좌관리',settings:'설정',diagnostics:'검증·진단',shared:'공통'};
 async function copy(){const meter=root.MYInvestWebPerformance;const relay=root.DashboardTransport?.readState?.();
    const safeCounter=v=>Number.isSafeInteger(v)&&v>=0?v:null;
    const relaySummary=relay?{active:safeCounter(relay.active),queued:safeCounter(relay.queued),
      sharedActive:safeCounter(relay.sharedActive),sharedQueued:safeCounter(relay.sharedQueued),
      sharedJoins:safeCounter(relay.sharedJoins),sharedPromotions:safeCounter(relay.sharedPromotions),
      backpressureMs:safeCounter(relay.backpressureMs),
      oldestQueuedMs:safeCounter(relay.oldestQueuedMs),oldestActiveMs:safeCounter(relay.oldestActiveMs),
      maxQueueWaitMs:safeCounter(relay.maxQueueWaitMs),maxPhysicalReadMs:safeCounter(relay.maxPhysicalReadMs),
      salvageStores:safeCounter(relay.salvageStores),salvageReuses:safeCounter(relay.salvageReuses),
      savedCloseRestore:(()=>{const r=root.MYInvestMarketSavedPanelV1?.closeRestoreSnapshot?.();return r?{page:['home','market'].includes(r.page)?r.page:null,requested:safeCounter(r.requested),hit:safeCounter(r.hit),readMs:safeCounter(r.readMs),failed:r.failed===true}:null})()}:null;
    const data=hub.snapshot();
    const warmAllowed=data.authenticated===true&&sessionEvidence().state==='VERIFIED';
    const warm=warmAllowed?root.MYInvestPublicWarmupStats?.():null;
    const publicBackground=root.MYInvestDiagnosticSummaryV2.publicBackground(warm,warmAllowed);
    const native=data.authenticated===true?root.MYInvestMarketSavedPanelV1?.diagnosticSnapshot?.():null;
    const savedMarketUse=native?Object.fromEntries(['responses','noData','errors','leasedResponses','nativeQuoteInstalls','referenceLeaseHits','priorIndexDisplays'].map(k=>[k,safeCounter(native[k])])):null;
    const collection=data.authenticated===true?(resourcePanel?.collectionSnapshot?.()??null):null;
    const comparison=root.MYInvestDiagnosticSummaryV2.comparison({authenticated:data.authenticated,verified:warmAllowed,routes:meter?.snapshot?.(),data:meter?.dataSnapshot?.(),relay,collection});
    // Fixed-shape startup evidence: no raw body, credential, URL, or exception.
    const evidence=root.MYINVEST_TRANSPORT_CONFIG?.privateBriefingProbeEvidence;
    const privateBriefingBootstrap=evidence?{stage:evidence.stage,outcome:evidence.outcome,http:evidence.http,code:evidence.code}:null;
    const text=JSON.stringify({...data,privateBriefingBootstrap,session:sessionEvidence(),integrated:integrated(data),comparison,krxSavedReadback:krxReadback(data),serverCollectionEvidence:collection,publicBackground,savedMarketUse,serverEvidenceStatus:collection?'EVIDENCE_ATTACHED_CHECK_EACH_LANE':'UNVERIFIED',
      performance:{browser:meter?.browserSnapshot?.(),routes:meter?.snapshot?.(),data:data.authenticated===true?(meter?.dataSnapshot?.()??[]):[],dataUse:warmAllowed?(meter?.dataUseSnapshot?.()??[]):[],marketRestores:warmAllowed?(meter?.marketRestoreSnapshot?.()??[]):[],relay:relaySummary}});try{await navigator.clipboard.writeText(text);if(active)copyStatus.textContent='인증정보·계좌자료를 제외한 검증 결과를 복사했습니다.'}catch{if(active){copyText.value=text;copyText.hidden=false;copyText.select();copyStatus.textContent='아래 결과를 선택해 복사하세요.'}}}
 async function copyPerformance(){
  const meter=root.MYInvestWebPerformance;
  const text=JSON.stringify({schemaVersion:1,browser:meter?.browserSnapshot?.(),routes:meter?.snapshot?.(),data:meter?.dataSnapshot?.()??[]});
  try{await navigator.clipboard.writeText(text);if(active)copyStatus.textContent='속도 결과만 복사했습니다.'}
  catch{if(active){copyText.value=text;copyText.hidden=false;copyText.select();copyStatus.textContent='선택된 속도 결과만 복사하세요.'}}
 }
 function renderPerformance(){
  if(!performanceHost)return;
  const meter=root.MYInvestWebPerformance,local=meter?.browserSnapshot?.(),routes=meter?.snapshot?.();
  performanceHost.replaceChildren();
  if(!local){performanceHost.append(node('p','이 브라우저에서 성능 측정을 사용할 수 없습니다.','dv-muted'));return}
  const fmt=v=>Number.isFinite(v)?v+' ms':'미측정';
  const info=table(['측정 항목','현재 브라우저']);
  for(const [name,value] of [
   ['문서 DOM 준비',fmt(local.navigation.domContentLoadedMs)],
   ['문서 load 이벤트',fmt(local.navigation.loadEventMs)],
   ['첫 콘텐츠 표시',fmt(local.navigation.firstContentfulPaintMs)],
   ['관측된 전체 리소스',String(local.resourceCounts.total)+'건'],
   ['JavaScript 요청',String(local.resourceCounts.firstPartyScripts)+'건'],
   ['OCR 라이브러리 요청',String(local.resourceCounts.ocrScripts)+'건'],
   ['미국 종목 디렉터리 요청',String(local.resourceCounts.usInstrumentCatalog)+'건']]){
    const tr=node('tr');tr.append(node('td',name),node('td',value));info.append(tr)
  }
  performanceHost.append(node('p','이 기기의 현재 문서에서 브라우저가 관측한 시간과 요청 수입니다. 요청 URL·계좌·인증정보는 수집하거나 표시하지 않습니다. 새로고침·캐시·통신 환경에 따라 값이 달라집니다.','dv-muted'),info);
  const relay=root.DashboardTransport?.readState?.();
  if(relay){
    const count=v=>Number.isInteger(v)&&v>=0?String(v):'미확인';
    const readBudget=table(['개발 중계 읽기 상태','현재 값']);
    for(const [name,value] of [
      ['실행 중인 읽기 요청',count(relay.active)+'건'],
      ['대기 중인 읽기 요청',count(relay.queued)+'건'],
      ['현재 동시 처리 제한',count(relay.limit)+'건'],
      ['유지 중인 공개 사전조회',count(relay.sharedActive)+'건'],
      ['대기 중인 공유 공개 조회',count(relay.sharedQueued)+'건'],
      ['기존 요청 합류 횟수',count(relay.sharedJoins)+'회'],
      ['현재 메뉴 요청 우선 승격',count(relay.sharedPromotions)+'회'],
      ['혼잡 완화 남은 시간',Number.isFinite(relay.backpressureMs)?Math.ceil(Math.max(0,relay.backpressureMs)/1000)+'초':'미확인'],
      ['현재 가장 오래 대기 중인 요청',Number.isFinite(relay.oldestQueuedMs)?relay.oldestQueuedMs+' ms':'미확인'],
      ['현재 가장 오래 처리 중인 요청',Number.isFinite(relay.oldestActiveMs)?relay.oldestActiveMs+' ms':'미확인'],
      ['관측된 최대 중계 대기시간',Number.isFinite(relay.maxQueueWaitMs)?relay.maxQueueWaitMs+' ms':'미확인'],
      ['저장 종가 복원 (적중/대상 · 읽기)',(()=>{const r=root.MYInvestMarketSavedPanelV1?.closeRestoreSnapshot?.();return r?r.hit+'/'+r.requested+(Number.isFinite(r.readMs)?' · '+r.readMs+' ms':'')+(r.failed?' · 실패':''):'미확인'})()],
      ['이동 후 도착 공용응답 보관/재사용',Number.isFinite(relay.salvageStores)?relay.salvageStores+'건 / '+(relay.salvageReuses??0)+'건':'미확인'],
      ['관측된 최대 실제 읽기 소요',Number.isFinite(relay.maxPhysicalReadMs)?relay.maxPhysicalReadMs+' ms':'미확인']
    ]){const tr=node('tr');tr.append(node('td',name),node('td',value));readBudget.append(tr)}
    performanceHost.append(node('h3','개발 중계 읽기 요청 혼잡도'),readBudget,node('p','실행·대기 건수는 이 브라우저 탭의 읽기 요청에 한정됩니다. Cloudflare 전체 이용자의 요청량이나 GAS 상태를 직접 측정한 값이 아닙니다. 대기시간은 브라우저 내부 대기열, 실제 읽기 소요는 요청 시작부터 완료까지이며 서버 내부 처리시간만을 뜻하지 않습니다.','dv-muted'))
  }
  const summary=routes?.summary||{},mountSummary=routes?.mountSummary||{},order=['home','market','sectors','stocks','strategy','news','accounts','settings','diagnostics'];
  const selected=order.filter(name=>summary[name]?.count||summary[name]?.cancelledCount||summary[name]?.failedCount||summary[name]?.partialCount);
  const routeTable=table(['메뉴','정상 건수','중앙값','최대']);
  for(const name of selected){const row=summary[name],tr=node('tr');tr.append(node('td',DevelopmentDiagnosticLabels[name]||name),node('td',String(row.count)),node('td',fmt(row.medianMs)),node('td',fmt(row.maxMs)));routeTable.append(tr)}
  const interrupted=selected.filter(name=>summary[name].cancelledCount||summary[name].failedCount||summary[name].partialCount);
  const interruptions=interrupted.map(name=>{
    const row=summary[name],label=DevelopmentDiagnosticLabels[name]||name;
    return label+' · 취소 '+row.cancelledCount+'건 (최장 '+fmt(row.cancelledMaxMs)+') · 실패 '+row.failedCount+'건 · 일부 미수신 '+(row.partialCount||0)+'건 (최장 '+fmt(row.partialMaxMs)+')'
  });
  const mounted=order.filter(name=>mountSummary[name]?.count);
  const mountTable=table(['메뉴','DOM 구성 건수','중앙값','최대']);
  for(const name of mounted){const row=mountSummary[name],tr=node('tr');tr.append(node('td',DevelopmentDiagnosticLabels[name]||name),node('td',String(row.count)),node('td',fmt(row.medianMs)),node('td',fmt(row.maxMs)));mountTable.append(tr)}
  performanceHost.append(node('h3','메뉴 DOM 구성시간 · 데이터 수신 제외'),
    mounted.length?mountTable:node('p','아직 DOM 구성 측정이 없습니다.','dv-muted'),
    node('p','DOM 구성 완료는 실제 시세·뉴스 수신이나 브라우저 화면 그리기 완료를 보증하지 않습니다.','dv-muted'));
  performanceHost.append(
    node('h3','메뉴 전환·새로고침 처리시간'),
    selected.length?routeTable:node('p','아직 측정된 메뉴가 없습니다. 다른 메뉴로 이동한 후 다시 열어보세요.','dv-muted'),
    node('h3','완료되지 않은 화면 처리'),
    node('p',interruptions.length?interruptions.join(' / '):'관측된 일부 미수신·취소·실패 없음','dv-muted'),
    node('p','정상 완료 중앙값은 일부 미수신·취소·실패를 포함하지 않습니다. 결과 복사에는 홈·글로벌 시장 요청의 대기·응답 시간과 KRX 저장자료 조회의 표시·메모리 재사용 기록이 별도로 포함됩니다. 취소 최장 시간은 작업 중단까지의 경과시간이며 전체 API 응답시간은 아닙니다.','dv-muted')
  )
 }
 function mount(container){active=true;view=node('section',null,'dv-center');const style=node('style');style.textContent='.dv-center{min-width:0;color:inherit}.dv-center p{font-size:12px;color:#b6c5d9}.dv-center h2{font-size:18px;margin:12px 0}.dv-center h3{font-size:15px;margin:12px 0 8px}.dv-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px}.dv-summary>div{padding:10px;background:#172238;border:1px solid #344158;border-radius:8px}.dv-summary strong{display:block;font-size:22px}.dv-center table{width:100%;min-width:0;table-layout:fixed;border-collapse:collapse;font-size:12px}.dv-center td,.dv-center th{padding:7px;border-bottom:1px solid #344158;text-align:left;white-space:normal;overflow-wrap:anywhere}.dv-center button,.dv-center select{min-height:40px;padding:7px 10px;border:1px solid #52637c;border-radius:7px;background:#172238;color:#fff}.dv-actions{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}.dv-center a{color:#9bc8ff}.dv-center textarea{width:100%;box-sizing:border-box;min-height:100px}.dv-center details{margin:12px 0}.dv-center summary{cursor:pointer;min-height:35px;font-weight:700}';
  view.append(style,node('h2','개발 검증·진단'),node('p','현재 로그인에서 수집한 오류와 연결 검사를 통합합니다. 전체 API를 자동 실행하지 않으며 최근 100개 진단 항목을 유지합니다.'));boardHost=node('div');view.append(boardHost);
  summary=node('div',null,'dv-summary');issues=node('div',null,'dv-issues');coverage=node('div');checks=node('div');copyText=node('textarea');copyText.readOnly=true;copyText.hidden=true;copyText.setAttribute('aria-label','통합 검증 결과');copyStatus=node('p');copyStatus.setAttribute('role','status');
  const actions=node('div',null,'dv-actions'),select=node('select');select.setAttribute('aria-label','오류 상태 필터');for(const [value,text] of [['all','전체 기록'],['active','발생 오류'],['resolved','해결 기록']]){const option=node('option',text);option.value=value;select.append(option)}select.value=filter;select.addEventListener('change',()=>{filter=select.value;draw()});
  const pageSelect=node('select');pageSelect.setAttribute('aria-label','오류 메뉴 필터');for(const [value,text] of [['all','전체 메뉴'],...Object.entries(DevelopmentDiagnosticLabels)]){const option=node('option',text);option.value=value;pageSelect.append(option)}pageSelect.value=pageFilter;pageSelect.addEventListener('change',()=>{pageFilter=pageSelect.value;draw()});
  actions.append(select,pageSelect,button('상태 새로고침',draw),button('전체 결과 복사',copy),button('속도 결과만 복사',copyPerformance));integratedHost=node('div');view.append(summary,actions,copyStatus,copyText,node('h3','기능군별 종합 진단 · 실제 관측 기반'),integratedHost,issues);
  performanceDetails=node('details');performanceDetails.id='devBrowserPerformance';performanceDetails.append(node('summary','현재 PC·휴대폰 브라우저 속도 측정'));
  performanceHost=node('div');performanceHost.id='devBrowserPerformanceResults';
  const reloadPerformance=button('현재 브라우저 측정값 새로고침',renderPerformance);
  performanceDetails.append(reloadPerformance,performanceHost);
  performanceDetails.addEventListener('toggle',()=>{if(performanceDetails.open)renderPerformance()});
  view.append(performanceDetails);
  const warmDetails=node('details'),warmHost=node('div');
  const drawWarm=()=>{
    const auth=hub.snapshot()?.authenticated===true&&sessionEvidence().state==='VERIFIED';
    const warm=root.MYInvestDiagnosticSummaryV2.publicBackground(auth?root.MYInvestPublicWarmupStats?.():null,auth);
    warmHost.replaceChildren();
    if(!warm){warmHost.append(node('p','현재 세션에서 관측된 사전조회 기록 없음 · 미확인','dv-muted'));return;}
    const t=table(['현재 세션 · 브라우저 작업','횟수']);
    for(const [key,label] of [['started','시작'],['completed','완료'],['reused','기존 결과 재사용'],['followups','후속 시도'],['rateLimited','호출 제한'],['unavailable','미수신'],['failed','실패'],['cancelled','취소'],['skipped','정책상 생략']]){
      const r=node('tr');r.append(node('td',label),node('td',warm[key]===null?'미확인':String(warm[key])));t.append(r);
    }
    warmHost.append(t);
  };
  warmDetails.append(node('summary','공개 사전조회 · 현재 세션'),node('p','화면이 이미 관측한 작업만 표시합니다. 서버 Cron, 원천 API 호출, D1 저장 성공을 뜻하지 않습니다.','dv-muted'),button('사전조회 기록 보기',drawWarm),warmHost);
  warmDetails.addEventListener('toggle',()=>{if(warmDetails.open)drawWarm()});
  warmRender=()=>{if(warmDetails.open)drawWarm()};
  view.append(warmDetails);
  const resourceDetails=node('details'),resourceHost=node('div');resourceDetails.append(node('summary','서버 실행 증거·자원관리'),node('p','기존 서버 표본만 표시합니다. 미연결 또는 미관측이면 Cron·D1 저장·분석 재사용을 미확인으로 둡니다.','dv-muted'),resourceHost);view.append(resourceDetails);
  resourcePanel=root.MYInvestResourceMonitorPanelV1?.mount(resourceHost)||null;
  // 서버 자동 수집(과거 일봉·ETF 채우기, 오늘 쓰기·호출, 마지막 예약 실행): 펼칠 때 한 번 조회.
  const collectDetails=node('details'),collectHost=node('div');collectDetails.append(node('summary','서버 자동 수집 · 일봉·ETF 채우기'),collectHost);view.append(collectDetails);
  collectPanel=root.MYInvestCollectionStatusV1?.mount(collectHost)||null;
  collectDetails.addEventListener('toggle',()=>{if(collectDetails.open)collectPanel?.load()});
  const storage=node('details'),storageInfo=node('p','저장 상태 미확인');
  storage.append(node('summary','공개 일봉 저장소 · 상태와 복구'),storageInfo,
   node('p','확정 이력 최대 128개 항목 공유 · 종목별 최대 1,600봉/512 KiB · 이전 승인 버전 보존. 단기 캐시와 계좌자료는 별도입니다.'),
   node('p','저장소를 지웠거나 브라우저가 자료를 정리한 경우 자동 복원을 보장하지 않습니다. 독립적으로 검증된 원천 자료로만 다시 채우며 단기 캐시를 확정자료로 승격하지 않습니다.'));
  storage.addEventListener('toggle',async()=>{
   if(!storage.open)return;
   const stats=await root.MYInvestFinalPublicSeriesIdbV1?.storageStatus?.();
   if(!active||!storage.isConnected||!storage.open)return;
   if(stats?.state!=='readable'){storageInfo.textContent='브라우저 저장소를 열 수 없습니다.';return}
   const notes={'capacity-limit':'공간이 가득 차 새 확정자료를 저장하지 않았습니다. 기존 자료는 유지됩니다.',
    quota:'브라우저 저장 할당량을 초과했습니다. 자동 삭제하지 않습니다.',
    'write-limit':'분당 쓰기 제한에 도달했습니다. 아직 저장되지 않았습니다.'};
   const shortNotes={quota:'단기 캐시 쓰기 실패: 브라우저 할당량 초과.',
    'capacity-limit':'단기 캐시 쓰기 실패: 보존 한도에 도달했습니다.',
    unavailable:'단기 캐시 쓰기 실패: 브라우저 저장소에 기록할 수 없습니다.'};
   storageInfo.textContent='확정 일봉 '+stats.verified+'개 항목 · 단기 캐시 '+stats.shortTerm+'개 항목. '+
    (notes[stats.latestWrite]||(!stats.verified?'이 브라우저에 확인된 확정 이력 없음':''))+
    (shortNotes[stats.latestOrdinaryIssue]?' '+shortNotes[stats.latestOrdinaryIssue]+' 확정 일봉은 자동 삭제하지 않습니다.':'');
  });
  view.append(storage);
  const overview=node('details'),overviewTitle=node('summary','메뉴별 화면 연결·미점검 현황');overview.append(overviewTitle,coverage);view.append(overview,node('h3','기능별 실제 연결 검사'),checks);
  sessionStatus=node('p');sessionStatus.dataset.sessionPolicyStatus='true';view.append(sessionStatus);
  const config=root.MYINVEST_TRANSPORT_CONFIG||{},session=root.DevelopmentSession?.getStatus();view.append(node('p','설정 범위: 공개 시세 '+(config.publicMarket?'허용':'미활성')+' · 계좌 조회 '+(config.accountReads?'허용':'미활성')+' · 저장 '+(config.externalStore?'허용':'미활성')+' · 개발 세션 '+(session?.inactivityMs===3600000?'1시간 설정':'설정 확인 필요')+' (실제 조회·저장 성공 판정 아님)'));
  const probeHost=node('div');view.append(node('h3','수동 연결 검사'),probeHost);probe=root.MYInvestFiveMinuteReferencePanelV1?.mount(probeHost)||null;const accountHost=node('div');accountHost.dataset.module='account-connection-check';view.append(accountHost);root.MYInvestAccountConnectionCheckV1?.mount(accountHost);
  const references=node('details');references.append(node('summary','자동 테스트·오프라인 검증 기록'));for(const [label,url] of [['GitHub 자동 테스트','https://github.com/kocoro97-corab/dashboard/actions'],['국내 분봉 연결 전 검증','https://github.com/kocoro97-corab/dashboard/blob/integration/news-strategy-20261121/docs/KOREAN_INTRADAY_QUALIFICATION.md']]){const p=node('p'),link=node('a',label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';p.append(link);references.append(p)}references.append(node('p','정적·합성·오프라인 검증 기록은 현재 로그인에서의 실제 수신 결과와 구분합니다.'));view.append(references);
  container.replaceChildren(view);root.addEventListener('myinvest:development-diagnostics',draw);root.addEventListener('myinvest:development-session',draw);draw();
 }
 return {mount,refresh(){draw()},unmount(){active=false;root.removeEventListener('myinvest:development-diagnostics',draw);root.removeEventListener('myinvest:development-session',draw);probe?.destroy();probe=null;resourcePanel?.destroy();resourcePanel=null;collectPanel?.destroy();collectPanel=null;view?.remove();copyText=null;performanceHost=null;performanceDetails=null;integratedHost=null;warmRender=null},getStatus:()=>({status:active?'ready':'unmounted'})};
});
})(window);

(function(root){
 'use strict';
 const endpoint='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api';
 const names=Object.freeze({'^KS11':'코스피','^KQ11':'코스닥'});
 // This is the public portion of the same bounded schedule as the KRX pilot.
 const schedule={"verified":true,"market":"KR","zone":"Asia/Seoul","venue":"KRX","version":"krx-dec26-regular-v1","evidenceRef":"krx-kind-notice-11637","observedAt":1796320020000,"validUntil":1798729200000,"from":"2026-12-03","through":"2026-12-31","days":[{"day":"2026-12-03","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-04","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-05","status":"closed"},{"day":"2026-12-06","status":"closed"},{"day":"2026-12-07","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-08","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-09","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-10","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-11","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-12","status":"closed"},{"day":"2026-12-13","status":"closed"},{"day":"2026-12-14","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-15","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-16","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-17","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-18","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-19","status":"closed"},{"day":"2026-12-20","status":"closed"},{"day":"2026-12-21","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-22","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-23","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-24","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-25","status":"closed"},{"day":"2026-12-26","status":"closed"},{"day":"2026-12-27","status":"closed"},{"day":"2026-12-28","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-29","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-30","status":"regular","openMinute":540,"closeMinute":930},{"day":"2026-12-31","status":"closed"}]};
 const date=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 const kst=t=>new Date(t+9*3600000).toISOString().slice(0,10);
 const bind=()=>root.MYINVEST_TRANSPORT_CONFIG;
 const token=()=>typeof LS==='function'?LS('invest_session_token'):null;
 const stage=()=>root.DevelopmentSession?.getStatus()?.state;
 const visible=()=>root.document?.hidden!==true&&root.document?.visibilityState!=='hidden';
 const eligible=()=>{
  const c=bind(),loc=root.location;
  return !!(loc?.origin==='https://kocoro97-corab.github.io'&&['/dashboard-v2-dev/','/dashboard-v2-dev/index.html'].includes(loc.pathname)&&
    !loc.search&&c?.mode==='relay'&&c.devSession===true&&c.persistentRelay===true&&c.endpoint===endpoint&&c.connectionPending!==true);
 };
 const validSession=()=>eligible()&&/^[a-fA-F0-9]{64}$/.test(token()||'')&&
  ['VERIFIED','VERIFYING','RETRYING'].includes(stage())&&(typeof sessionLeftMs!=='function'||sessionLeftMs()>0);
 const valid=()=>visible()&&validSession();
 const startAllowed=()=>valid()&&stage()==='VERIFIED';
 // Only completed responses. No second request scheduler, persistence, or cross-session fallback.
 let saved=null,displayClose=null,manualDay=null,owner=null,config=null,readback=null,negativeRead=null,pendingClose=null,displayExpiry=null;
 const MAX_AUTOMATIC_UNSUCCESSFUL=3, RETRY_MISSING_MS=60000, RETRY_FAILED_MS=120000;
 const autoBlocked=(day,now=Date.now())=>negativeRead?.day===day&&
   (negativeRead.automaticFailures>=MAX_AUTOMATIC_UNSUCCESSFUL||now<negativeRead.retryAt);
 let publicationMinute=null,publication=null;
 const publishedAt=now=>{const minute=Math.floor(now/60000);if(publicationMinute!==minute){publicationMinute=minute;publication=root.MYInvestKrCompletedSessionCalendarV1?.lastOfficialPublication?.({now,schedule,requiredFrom:schedule.from})??null;}return publication;};
 const announce=()=>{if(typeof root.Event==='function')root.dispatchEvent?.(new root.Event('myinvest:krx-close-reference'));};
 const dropSaved=()=>{if(saved){saved=null;Promise.resolve().then(announce);}};
 const stopDisplayExpiry=()=>{if(displayExpiry!==null)root.clearTimeout(displayExpiry);displayExpiry=null;};
 const dropDisplayClose=()=>{stopDisplayExpiry();if(displayClose){displayClose=null;Promise.resolve().then(announce);}};
 function armDisplayExpiry(){
  stopDisplayExpiry();
  const n=Date.now(),cached=displayClose;
  const next=cached?.items.map(i=>i.displayUntil).filter(t=>Number.isSafeInteger(t)&&t>n)??[];
  if(!next.length)return;
  displayExpiry=root.setTimeout(()=>{
   displayExpiry=null;
   if(!scope()||displayClose!==cached)return;
   const at=Date.now();
   // The main cards can keep the latest official day while the panel is
   // browsing a historic day. Their permission expiry must repaint separately.
   const items=cached.items.filter(i=>i.displayUntil===null||!Number.isSafeInteger(i.displayUntil)||at<i.displayUntil);
   if(items.length!==cached.items.length){displayClose=items.length?{day:cached.day,items}:null;announce();}
   armDisplayExpiry();
  },Math.min(2147483647,Math.min(...next)-n));
 }
 const clear=()=>{dropSaved();dropDisplayClose();readback=null;manualDay=null;owner=null;config=null;negativeRead=null;};
 function scope(){
  if(!validSession()){clear();return false;}
  if(!visible()){dropSaved();dropDisplayClose();readback=null;return false;}
  const t=token(),c=bind();
  if(t!==owner||c!==config){clear();owner=t;config=c;}
  const now=Date.now();
  if(saved&&now>=saved.until)dropSaved();
  if(displayClose&&displayClose.day!==publishedAt(now)?.tradingDay)dropDisplayClose();
  if(readback&&(now<readback.observedAt||now-readback.observedAt>=300000))readback=null;
  return true;
 }
 const authEvents=['myinvest:development-session','focus','pageshow','storage'];
 for(const e of authEvents)root.addEventListener?.(e,scope);
 root.addEventListener?.('pagehide',()=>{dropSaved();dropDisplayClose();readback=null;});
 root.document?.addEventListener?.('visibilitychange',scope);
 // Preserve only bounded, allowlisted evidence from the already authorized reply.
 function readbackItem(i,raw,day){
  const responseStatus=['stored','missing','invalid'].includes(raw?.status)?raw.status:null;
  const reason=i.reason??(i.status==='stored'?'DISPLAY_ACCEPTED':i.status==='missing'?'SERVER_MISSING_UNRESOLVED':'SERVER_INVALID');
  const out={indexId:i.indexId,status:i.status,revision:i.revision??null,responseStatus,reason};
  const c=raw?.collection;
  const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000?n:null;
  const attempts=count(c?.attempts),transportErrors=count(c?.transportErrors);
  if(c?.schemaVersion===1&&c.tradingDay===day&&attempts!==null&&transportErrors!==null&&transportErrors<=attempts){
   const pick=(value,allowed)=>allowed.includes(value)?value:null;
   out.collection={attempts,transportErrors,
    lastTransportStage:pick(c.lastTransportStage,['signal-setup','http-5xx','deadline','cancelled','body-read','fetch-type-error','fetch-rejected','adapter-error']),
    phase:pick(c.phase,['preflight','awaiting-headers','response','reading-body','validating']),
    timeout:typeof c.timeout==='boolean'?c.timeout:null,
    httpStatus:Number.isInteger(c.httpStatus)&&c.httpStatus>=100&&c.httpStatus<=599?c.httpStatus:null,
    lastBlockStage:pick(c.lastBlock?.stage,['provider-cooldown','router-deadline','local-breaker','shared-breaker','budget-unverified','budget-gate','platform-gate','ledger-gate']),
    storedCount:count(c.stored)};
  }
  return out;
 }
 function mount(view){
  if(!view||!eligible()||typeof root.DashboardTransport?.post!=='function')return ()=>{};
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  const panel=el('details'),summary=el('summary','코스피·코스닥 공식 마감값 (KRX)'),label=el('label','거래일 '),input=el('input');
  input.type='date';panel.open=true;
  const at=Date.now(),published=publishedAt(at);
  scope();
  const releasedDay=()=>publishedAt(Date.now())?.tradingDay??'';
  let autoDay=published?.tradingDay??'';
  input.max=autoDay||kst(at);
  input.value=(date(manualDay)&&manualDay<=input.max?manualDay:null)??autoDay;
  label.append(input);
  const button=el('button','저장자료 조회');button.type='button';
  const state=el('p',published?'정규장 공식 마감값만 표시합니다. 장중 지수와 별도입니다.':'공식 공개일을 확인할 수 없습니다. 거래일을 직접 선택하세요.');
  state.setAttribute('aria-live','polite');
  const automatic=el('button','최근 공개일로');automatic.type='button';
  panel.append(summary,label,button,state,automatic);view.append(panel);
  let alive=true,controller=null,timer=null,measurement=null,settleClose=null,paintExpiry=null,initialToken=token(),initialConfig=bind();
  const syncButton=()=>{button.disabled=!startAllowed()||!!controller||!date(input.value)||input.value>input.max;};
  const finishLookup=(result,cacheHit=false)=>{
   const id=measurement;measurement=null;
   root.MYInvestWebPerformance?.finish?.(id,result,{cacheHit});
  };
  const cancel=()=>{
   finishLookup('cancelled');
   if(timer!==null){root.clearTimeout(timer);timer=null;}
   const c=controller;controller=null;settleClose?.();settleClose=null;c?.abort();syncButton();
  };
  const stopPaintExpiry=()=>{if(paintExpiry!==null)root.clearTimeout(paintExpiry);paintExpiry=null;};
  const wipe=()=>{cancel();stopPaintExpiry();state.textContent='거래일을 선택해 저장자료를 조회하세요.';};
  function draw(items,day){
   stopPaintExpiry();
   const at=Date.now(),next=items.filter(i=>Number.isSafeInteger(i.displayUntil)&&i.displayUntil>at).map(i=>i.displayUntil);
   state.replaceChildren(...items.map(i=>el('span',i.status==='stored'&&(i.displayUntil===null||i.displayUntil>at)?
    names[i.indexId]+' '+Number(i.closeValue).toLocaleString('ko-KR',{maximumFractionDigits:4})+' · '+day+' KRX 마감 ':
    names[i.indexId]+((i.reason==='CLIENT_DISPLAY_EXPIRED'||i.status==='stored'&&Number.isSafeInteger(i.displayUntil)&&i.displayUntil<=at)?' 표시 허용기한 만료 ':i.status==='missing'?' 서버 저장자료 미반환 ':' 저장자료 미확인 '))));
   if(next.length)paintExpiry=root.setTimeout(()=>{
    paintExpiry=null;
    if(alive&&scope()&&input.value===day){draw(items,day);announce();}
   },Math.min(2147483647,Math.min(...next)-at));
  }
  function readMemory(){
   if(scope()&&date(input.value)&&input.value<=input.max&&saved?.day===input.value){
    draw(saved.items,saved.day);return true;
   }
   return false;
  }
  function refreshPublication(force=false){
   if(!alive||!visible())return;
   const nextDay=releasedDay(),max=nextDay||kst(Date.now());
   input.max=max;
   let changed=nextDay!==autoDay||force||(input.value&&input.value>max);
   if(manualDay&&manualDay>max){manualDay=null;changed=true;}
   autoDay=nextDay;
   const chosen=manualDay??autoDay;
   if(changed&&input.value!==chosen){wipe();input.value=chosen;if(!readMemory()&&!chosen)state.textContent='공식 공개일을 확인할 수 없습니다. 거래일을 직접 선택하세요.';}
   syncButton();
   if(changed)queueAutomatic();
  }
  function sessionChanged(){
   if(!scope()||initialToken!==token()||initialConfig!==bind()){
    wipe();initialToken=token();initialConfig=bind();
    refreshPublication(true);
   }else refreshPublication();
   queueAutomatic();
  }
  function hide(){saved=null;wipe();}
  const onVisibility=()=>visible()?sessionChanged():hide();
  const select=()=>{wipe();if(scope()){manualDay=date(input.value)&&input.value<=input.max?input.value:null;refreshPublication(!manualDay);}};
  const autoSelect=()=>{if(!scope())return;manualDay=null;refreshPublication(true);readMemory();queueAutomatic();};
  for(const e of authEvents)root.addEventListener(e,sessionChanged);
  root.addEventListener('myinvest:cancel-reads',wipe);
  root.addEventListener('pagehide',hide);document.addEventListener('visibilitychange',onVisibility);
  input.addEventListener('change',select);automatic.addEventListener('click',autoSelect);
  const read=async(automaticRun=false)=>{
   if(!alive||controller||!startAllowed())return;
   refreshPublication();
   const t=token(),c=bind(),day=input.value;
   if(!date(day)||day>input.max){state.textContent='거래일을 확인하세요.';return;}
   const route=root.location?.hash;
   const page=!route||route==='#/home'?'home':route==='#/market'?'market':null;
   const latest=page&&manualDay===null&&day===autoDay;
   if(automaticRun&&(!latest||autoBlocked(day)))return;
   const suppressAutomatic=(status)=>{
    if(!latest)return;
    const previous=negativeRead?.day===day?negativeRead.automaticFailures:0;
    negativeRead={day,status,automaticFailures:previous+Number(automaticRun===true),
     retryAt:Date.now()+(['missing','partial'].includes(status)?RETRY_MISSING_MS:RETRY_FAILED_MS)};
   };
   measurement=root.MYInvestWebPerformance?.begin?.(page,'saved_lookup')??null;
   if(readMemory()){finishLookup(saved.items.every(i=>i.status==='stored')?'ready':'partial',true);return;}
   const run=new AbortController();controller=run;syncButton();
   if(latest&&sessionState(Date.now())==='closed'&&sessionCalendar(Date.now())?.latestCompletedDay===day){
    let resolve;
    const flight={token:t,config:c,day,done:new Promise(r=>{resolve=r;})};
    pendingClose=flight;
    settleClose=()=>{if(pendingClose===flight)pendingClose=null;resolve();};
   }
   state.textContent='공식 마감 저장자료 확인 중…';
   const current=()=>alive&&controller===run&&panel.isConnected&&token()===t&&bind()===c&&valid()&&input.value===day;
   timer=root.setTimeout(()=>{if(controller!==run)return;const report=current();if(report){suppressAutomatic('failed');finishLookup('failed');}cancel();if(report)state.textContent='저장자료 조회 시간 초과 · 다시 조회하세요.';},25000);
   try{
    const d=root.DashboardTransport,payload={action:'krxSavedClose',token:t,tradingDay:day,indexIds:['^KS11','^KQ11']};
    const opts={signal:run.signal,waitForCooldown:false,savedSampleId:measurement};
    const relay=root.MYINVEST_TRANSPORT_CONFIG;
    const res=await (automaticRun&&latest&&stage()==='VERIFIED'&&relay?.persistentRelay===true&&relay?.publicMarket===true&&typeof d.krxCloseRead==='function'?d.krxCloseRead(payload,opts):d.post(payload,opts));
    if(!current())return;
    const data=await res.json();
    if(!current())return;
    if(!res.ok||data?.success!==true||!Array.isArray(data.items)||data.items.length!==2||new Set(data.items.map(x=>x?.indexId)).size!==2)throw Error();
    const items=data.items.map(i=>{
     if(!Object.hasOwn(names,i?.indexId)||!['stored','missing','invalid'].includes(i.status))throw Error();
     if(i.status!=='stored')return {indexId:i.indexId,status:i.status};
     if(i.market!=='KR'||i.tradingDay!==day||i.session!=='REGULAR_CLOSE'||i.provider!=='KRX'||i.unit!=='INDEX_POINTS'||
       !Number.isSafeInteger(i.revision)||i.revision<1||!Number.isSafeInteger(i.closeAt)||i.closeAt<1||i.closeAt>Date.now()||kst(i.closeAt)!==day||
       typeof i.closeValue!=='string'||!/^\d{1,12}(?:\.\d{1,12})?$/.test(i.closeValue)||Number(i.closeValue)<=0)throw Error();
     if(Number.isSafeInteger(i.displayUntil)&&i.displayUntil<=Date.now())return {indexId:i.indexId,status:'missing',reason:'CLIENT_DISPLAY_EXPIRED'};
     if(i.integrityVerified===true&&!Number.isSafeInteger(i.displayUntil))return {indexId:i.indexId,status:'invalid',reason:'CLIENT_DISPLAY_PERMISSION_UNVERIFIED'};
     return {indexId:i.indexId,status:'stored',closeValue:i.closeValue,closeAt:i.closeAt,revision:i.revision,integrityVerified:i.integrityVerified===true,
      displayUntil:Number.isSafeInteger(i.displayUntil)&&i.displayUntil>0?i.displayUntil:null,
      sourceContentHash:typeof i.sourceContentHash==='string'&&/^[a-f0-9]{64}$/.test(i.sourceContentHash)?i.sourceContentHash:null};
    });
    if(!scope()||!current())return;
    // Reuse the already authenticated reply; never log any price, credential,
    // upstream timestamp, or claim Cron started it. Missing is not a D1 absence proof.
    readback={scope:'EXISTING_AUTHENTICATED_KRX_READBACK',tradingDay:day,observedAt:Date.now(),
      items:items.map(i=>readbackItem(i,data.items.find(raw=>raw.indexId===i.indexId),day)),cron:null,d1Write:null};
    const count=items.filter(i=>i.status==='stored').length;
    const invalid=items.some(i=>i.status==='invalid');
    if(count){saved={day,items,verifiedAt:readback.observedAt,until:readback.observedAt+(count===2?60000:15000)};announce();}
    else if(saved?.day===day)dropSaved();
    if(day===publishedAt(Date.now())?.tradingDay){
     if(count){displayClose={day,items};armDisplayExpiry();announce();}
     else dropDisplayClose();
    }
    if(count===2){if(negativeRead?.day===day)negativeRead=null;}
    else suppressAutomatic(invalid?'invalid':count?'partial':'missing');
    draw(items,day);finishLookup(count===2?'ready':items.every(i=>i.status==='missing')?'missing':'partial');
   }catch{if(current()){suppressAutomatic('failed');state.textContent='공식 마감 저장자료를 조회할 수 없습니다.';finishLookup('failed');}}
   finally{if(controller===run){finishLookup('cancelled');if(timer!==null)root.clearTimeout(timer);timer=null;controller=null;settleClose?.();settleClose=null;syncButton();}}
  };
  let autoQueued=false;
  function queueAutomatic(){
   if(autoQueued||!alive||controller||!panel.isConnected||!startAllowed()||manualDay!==null||
      !date(autoDay)||input.value!==autoDay||autoBlocked(autoDay))return;
   autoQueued=true;
   Promise.resolve().then(()=>{
    autoQueued=false;
    if(alive&&panel.isConnected&&scope()&&manualDay===null&&input.value===autoDay&&!readMemory())void read(true);
   });
  }
  button.addEventListener('click',()=>void read());
  sessionChanged();readMemory();
  const close=()=>{alive=false;for(const e of authEvents)root.removeEventListener(e,sessionChanged);
   root.removeEventListener('myinvest:cancel-reads',wipe);root.removeEventListener('pagehide',hide);
   document.removeEventListener('visibilitychange',onVisibility);cancel();stopPaintExpiry();panel.remove();};
  close.refresh=()=>{refreshPublication();if(!saved||Date.now()>=saved.until)queueAutomatic();};
  return close;
 }
 // Presentation-only: the official value remains dated by trading day. The
 // existing short receipt lease still controls rechecking; no extra request.
 function latestCloseForDisplay(indexId){
  if(!Object.hasOwn(names,indexId)||!scope()||stage()!=='VERIFIED'||!saved||saved.day!==publishedAt(Date.now())?.tradingDay)return null;
  const row=saved.items.find(item=>item.indexId===indexId&&item.status==='stored');
  return displayRow(row,saved.day);
 }
 // Reuse only the authenticated display read of the latest completed day.
 // The existing Worker read validates the saved ledger envelope and rights.
 // A dated reference outside the response lease remains display-only.
 function finalReuseProof(indexId,now=Date.now()){
  if(!Object.hasOwn(names,indexId)||!scope()||stage()!=='VERIFIED'||!saved||saved.until<=now)return null;
  const day=sessionCalendar(now);
  if(day?.state!=='closed'||day.latestCompletedDay!==saved.day||publishedAt(now)?.tradingDay!==saved.day)return null;
  const row=saved.items.find(item=>item.indexId===indexId&&item.status==='stored');
  const revision=readback?.tradingDay===saved.day?readback.items.find(i=>i.indexId===indexId&&i.status==='stored')?.revision:null;
  if(!row||row.integrityVerified!==true||revision!==row.revision||!row.sourceContentHash||!row.displayUntil)return null;
  const sessionUntil=typeof sessionLeftMs==='function'?now+sessionLeftMs():now;
  const until=Math.min(saved.until,row.displayUntil,sessionUntil);
  if(!Number.isSafeInteger(until)||until<=now)return null;
  return {integrity:true,scopeMatches:true,displayAuthorized:true,tradingDay:saved.day,
    expectedTradingDay:day.latestCompletedDay,revision:row.revision,expectedRevision:revision,
    verifiedAt:saved.verifiedAt,closeAt:row.closeAt,sourceContentHash:row.sourceContentHash,until};
 }
 async function pendingFinalRead(){
  // Mount queues the current authenticated read in a microtask. Never start
  // another request here and never wait on a different login or publication.
  await Promise.resolve();
  const p=pendingClose;
  if(p&&startAllowed()&&p.token===token()&&p.config===bind()&&p.day===publishedAt(Date.now())?.tradingDay)
   await p.done;
 }
 function displayRow(row,day){
  if(!row||row.displayUntil!==null&&row.displayUntil<=Date.now())return null;
  return {price:Number(row.closeValue),tradingDay:day,closeAt:row.closeAt,revision:row.revision,source:'KRX 공식 마감값',
   provenance:row.integrityVerified&&row.sourceContentHash&&row.displayUntil?Object.freeze({
    tradingDay:day,sourceContentHash:row.sourceContentHash,finalRevision:String(row.revision),analysisVersion:'krx-close-reference-v1'
   }):null};
 }
 function latestDatedCloseForDisplay(indexId){
  if(!Object.hasOwn(names,indexId)||!scope()||stage()!=='VERIFIED'||!displayClose)return null;
  const row=displayClose.items.find(item=>item.indexId===indexId&&item.status==='stored');
  return displayRow(row,displayClose.day);
 }
 function evidence(){
  if(!scope()||stage()!=='VERIFIED'||!readback)return null;
  return {...readback,items:readback.items.map(i=>({...i,...(i.collection?{collection:{...i.collection}}:{})}))};
 }
 function sessionCalendar(now){
  return root.MYInvestKrCompletedSessionCalendarV1?.build?.({now,schedule,requiredFrom:schedule.from,closeDelayMinutes:0})?.calendar??null;
 }
 function sessionState(now){return sessionCalendar(now)?.state??'unknown';}
 root.MyInvestKrxSavedClosePanel=Object.freeze({mount,evidence,sessionCalendar,sessionState,latestCloseForDisplay,latestDatedCloseForDisplay,finalReuseProof,pendingFinalRead});
})(globalThis);

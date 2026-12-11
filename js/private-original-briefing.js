/* MY INVEST V2 — authenticated, read-only VERBATIM ChatGPT task archive.
 * Never falls back to public Pages, never transmits account/holding data,
 * never writes original text into localStorage/IndexedDB/URL/console.
 * Fails closed until isolated development Worker + TEST GAS are both enabled.
 */
(function(root){
'use strict';
const READER_CSS='.mipr1-reader{min-width:0;max-width:920px;max-height:none;overflow:visible;overflow-wrap:anywhere;font-size:16px;line-height:1.75;color:#eaf3fc}.mipr1-reader h1{font-size:1.45em;line-height:1.35;margin:4px 0 12px}.mipr1-reader h2{font-size:1.25em;margin:22px 0 8px;padding-bottom:4px;border-bottom:1px solid #2c4560}.mipr1-reader h3{font-size:1.1em;margin:16px 0 6px}.mipr1-reader p{margin:8px 0}.mipr1-reader :is(ul,ol){padding-left:1.3em}.mipr1-reader li{margin:4px 0}.mipr-grid{display:grid;grid-template-columns:repeat(var(--mipr-cols,2),minmax(0,1fr));gap:8px}.mipr-grid-item{min-width:0}.mipr-card{border:1px solid #37536b;border-radius:8px;padding:10px;background:#122034;min-width:0}.mipr-row{display:flex;flex-wrap:wrap;gap:8px}.mipr-caption,.mipr-citation{color:#bdd1e3;font-size:14px}.mipr1-reader a{color:#9bc8ff}.mipr-table-scroll{overflow-x:auto;max-width:100%}.mipr1-reader table{border-collapse:collapse;width:auto;min-width:min(100%,560px);max-width:100%;font-size:15px}.mipr1-reader :is(th,td){border-bottom:1px solid #37536b;padding:6px 10px;text-align:left;min-width:56px;white-space:nowrap;color:inherit}.mipr1-reader th{color:#bdd1e3;font-weight:600}.mipr-svg{width:100%;max-width:440px;height:auto;max-height:220px;color:#dbeafe;fill:currentColor}@media(max-width:600px){.mipr-grid{grid-template-columns:1fr}.mipr1{padding:8px;margin:6px 0;border-radius:8px}.mipr1-reader{line-height:1.65}.mipr1-reader h2{margin:16px 0 6px}.mipr1-reader :is(th,td){padding:5px 6px}.mipr-chart{padding:6px;margin:8px 0}.mipr-table-scroll{margin:0 -4px}}.mipr-chart{margin:12px 0;padding:8px 10px;border:1px solid #37536b;border-radius:8px;min-width:0;box-sizing:border-box;width:min(100%,460px);overflow:hidden}.mipr-chart figcaption{font-weight:600;font-size:14px}.mipr-chart .mipr-data-chart{display:block;width:100%;max-width:none;height:auto;max-height:230px;min-width:0}.mipr-chart-legend{display:flex;flex-wrap:wrap;gap:6px;font-size:13px}.mipr-chart-legend span{padding-left:5px}.mipr-chart details{margin-top:8px;font-size:13px}.mipr-chart summary{cursor:pointer}.mipr-visual-note{color:#f8cf78;font-size:13px}.mipr1-source{margin-top:10px}.mipr1-source summary{cursor:pointer;color:#bdd1e3}.mipr1{border:1px solid #49657a;border-radius:10px;padding:12px;margin:10px 0;background:#111b2c;color:#eaf3fc;min-width:0}.mipr1 h3{margin:0 0 8px}.mipr1 .mipr1-status{margin:6px 0;color:#c8d7e8}.mipr1 .mipr1-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}.mipr1 button,.mipr1 select{min-height:38px;background:#233c55;border:1px solid #476680;color:#eaf3fc;border-radius:7px;padding:7px;cursor:pointer}.mipr1 pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:64vh;overflow-y:auto;padding:12px;border:1px solid #37536b;background:#0b1321;font:inherit;line-height:1.6;border-radius:7px;margin:8px 0}.mipr1 .mipr1-meta{font-size:13px;color:#bdd1e3}.mipr1 button:disabled{opacity:.5}';
const ACTION='privateMorningBriefing',MAX_CHARS=280000,MAX_DATES=90,READ_DEADLINE_MS=25000;
const validDay=s=>typeof s==='string'&&/^20[2-9][0-9]-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/.test(s)&&
 !Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
function validate(obj){
 if(!obj||obj.success!==true||obj.schemaVersion!==1||obj.private!==true||obj.cacheable!==false||
    !Array.isArray(obj.dates)||obj.dates.length>MAX_DATES||!obj.dates.every(validDay)||
    obj.dates.some((s,i)=>i>0&&obj.dates[i-1]<=s))return null;
 const preferred=obj.latestVerifiedDate===undefined?(obj.dates[0]||null):obj.latestVerifiedDate;
 if(preferred!==null&&!obj.dates.includes(preferred))return null;
 if(!obj.report)return {dates:obj.dates,preferred,report:null};
 const r=obj.report;
 if(!validDay(r.date)||!obj.dates.includes(r.date)||typeof r.content!=='string'||
    r.content.length<1||r.content.length>MAX_CHARS||
    typeof r.contentSha256!=='string'||!/^[a-f0-9]{64}$/.test(r.contentSha256)||
    r.origin!=='scheduled-task-archive-unverified'||r.format!=='verbatim-text'||
    !Number.isSafeInteger(r.savedAt)||r.savedAt<=0||r.savedAt>Date.now()+300000)return null;
 return {dates:obj.dates,preferred,report:{date:r.date,content:r.content,sha256:r.contentSha256,savedAt:r.savedAt}};
}
async function verifyText(text,expected){
 if(typeof text!=='string'||typeof expected!=='string'||!root.crypto?.subtle||!root.TextEncoder)return false;
 try{const hash=await root.crypto.subtle.digest('SHA-256',new root.TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')===expected}
 catch{return false}
}
function available(){
 const cfg=root.MYINVEST_TRANSPORT_CONFIG;
 return cfg?.mode==='relay'&&cfg?.devSession===true&&cfg?.privateBriefings===true&&
    root.DashboardTransport?.isRelay?.()===true;
}
// One session-scoped date index and one verified body per requested date.
const shared=new Map(),mounted=new Set();let sharedScope=null,sharedDates=[],preferredDate=null,latestCheck=null;
const RECHECK_MS=5*60*1000,DISPLAY_MS=60*60*1000;
const displayable=(r,t)=>Number.isFinite(r?.observedAt)&&t>=r.observedAt&&t<r.displayUntil;
const publicationDay=ms=>new Date(ms+2*60*60*1000).toISOString().slice(0,10);
// Approved 2026-12-10: keep ONE verified latest original in this tab's sessionStorage (same
// lifetime as the dev session token) so a reload shows it at once. Bound to a SHA-256 of the
// token, endpoints and KST publication day; body re-verified by SHA-256 before display.
// Removed on logout/session end/token change; a reload (pagehide) keeps it; tab close drops it.
const RESTORE_KEY='myinvest_v2_dev:private-briefing-restore-v1';let restoreTried=null;let restoreBusy=false;
const restoreStore=()=>{try{return root.MYINVEST_TRANSPORT_CONFIG?.devSession===true?root.sessionStorage:null}catch{return null}};
function dropRestore(){try{restoreStore()?.removeItem(RESTORE_KEY)}catch{}}
async function digestHex(text){const h=await root.crypto.subtle.digest('SHA-256',new root.TextEncoder().encode(text));return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('')}
async function persistLatest(token,report){
 const store=restoreStore();if(!store||!report||report.date!==preferredDate||!latestCheck)return;
 try{const cfg=root.MYINVEST_TRANSPORT_CONFIG,tokenHash=await digestHex(token);if(token!==(typeof LS==='function'?LS('invest_session_token'):null))return;
  store.setItem(RESTORE_KEY,JSON.stringify({v:1,tokenHash,endpoint:cfg?.endpoint||'',privateEndpoint:root.MYINVEST_PRIVATE_BRIEFING_RELAY?.endpoint||'',period:latestCheck.period,checkedAt:latestCheck.at,dates:sharedDates,preferred:preferredDate,
   report:{date:report.date,content:report.content,sha256:report.sha256,savedAt:report.savedAt,observedAt:report.observedAt,displayUntil:report.displayUntil}}))}
 catch{dropRestore()}
}
async function restoreLatest(token){
 const store=restoreStore();let raw=null;try{raw=store?.getItem(RESTORE_KEY)}catch{}
 if(!raw)return false;
 try{
  const v=JSON.parse(raw),now=Date.now(),cfg=root.MYINVEST_TRANSPORT_CONFIG,r=v?.report;
  const ok=v?.v===1&&v.endpoint===(cfg?.endpoint||'')&&v.privateEndpoint===(root.MYINVEST_PRIVATE_BRIEFING_RELAY?.endpoint||'')&&v.period===publicationDay(now)&&
   Array.isArray(v.dates)&&v.dates.length<=MAX_DATES&&v.dates.every(validDay)&&v.preferred===r?.date&&v.dates.includes(r.date)&&
   typeof r.content==='string'&&r.content.length>0&&r.content.length<=MAX_CHARS&&/^[a-f0-9]{64}$/.test(r.sha256||'')&&
   Number.isSafeInteger(r.savedAt)&&Number.isFinite(r.observedAt)&&Number.isFinite(v.checkedAt)&&displayable(r,now)&&v.checkedAt<=now;
  if(!ok||v.tokenHash!==await digestHex(token)||!await verifyText(r.content,r.sha256)){dropRestore();return false}
  if(!scopeFor(token)||token!==(typeof LS==='function'?LS('invest_session_token'):null))return false;
  if(preferredDate||shared.size)return false; // live state already present: never overwrite it
  sharedDates=v.dates;preferredDate=v.preferred;latestCheck={period:v.period,at:v.checkedAt};
  shared.set(r.date,{report:{date:r.date,content:r.content,sha256:r.sha256,savedAt:r.savedAt,observedAt:r.observedAt,displayUntil:r.displayUntil,restored:true},checkedAt:v.checkedAt});
  restoreStats.hits++;return true;
 }catch{dropRestore();return false}
}
const restoreStats={attempts:0,hits:0,ms:null};
// A provisional login may never finish. Resolve once, with a distinct result,
// rather than recursively restarting a new 30-second wait after its deadline.
function verifiedSession(){
 let done=false,resolve,t=null;
 const promise=new Promise(r=>{resolve=r});
 const finish=code=>{if(done)return;done=true;root.removeEventListener?.('myinvest:development-session',check);if(t!==null)root.clearTimeout(t);resolve(code)};
 const check=()=>{const st=root.DevelopmentSession?.getStatus?.().state;
  if(['SIGNED_OUT','ENDED','PASSWORD_CHANGE_REQUIRED'].includes(st))finish('SESSION_CHANGED');
  else if(st==='VERIFIED'||root.MYINVEST_SESSION_PROVISIONAL!==true)finish('OK');
 };
 t=root.setTimeout(()=>finish('PRIVATE_BRIEFING_SESSION_TIMEOUT'),30000);
 root.addEventListener?.('myinvest:development-session',check);check();
 return {promise,cancel:()=>finish('READ_CANCELLED')};
}
function clearMemory(){shared.clear();sharedDates=[];preferredDate=null;latestCheck=null;sharedScope=null;for(const invalidate of mounted)invalidate()}
function clearSessionCache(){dropRestore();clearMemory()}
function authorizedToken(token){return available()&&typeof token==='string'&&/^[a-f0-9]{64}$/i.test(token)&&!(typeof root.sessionLeftMs==='function'&&root.sessionLeftMs()<=0)}
function scopeMatches(scope,token){const cfg=root.MYINVEST_TRANSPORT_CONFIG;return !!scope&&authorizedToken(token)&&scope.token===token&&scope.config===cfg&&scope.transport===root.DashboardTransport&&scope.endpoint===cfg?.endpoint&&scope.privateEndpoint===root.MYINVEST_PRIVATE_BRIEFING_RELAY?.endpoint}
function scopeFor(token){
 const cfg=root.MYINVEST_TRANSPORT_CONFIG,relay=root.MYINVEST_PRIVATE_BRIEFING_RELAY,endpoint=cfg?.endpoint,privateEndpoint=relay?.endpoint;
 // Bootstrap/config transitions clear memory only; the tab copy is token-hash bound and is
 // dropped on logout/session end (clearSessionCache) or when its token hash no longer matches.
 if(!authorizedToken(token)){clearMemory();if(typeof token!=='string'||!token)dropRestore();return null}
 if(sharedScope&&!scopeMatches(sharedScope,token))clearMemory();
 return sharedScope||(sharedScope={token,config:cfg,transport:root.DashboardTransport,endpoint,privateEndpoint});
}
function recent(at,now){return Number.isFinite(at)&&now>=at&&now-at<RECHECK_MS}
function cachedReport(token,key){
 if(!scopeFor(token))return null;
 const now=Date.now(),cached=shared.get(key==='latest'?preferredDate:key);
 if(key==='latest'){
  if(!recent(latestCheck?.at,now)||latestCheck.period!==publicationDay(now))return null;
  if(!preferredDate)return {dates:sharedDates,report:null};
 }
 if(!recent(cached?.checkedAt,now))return null;
 return {dates:sharedDates,report:cached.report};
}
function retainReport(token,key,checked,requestedAt){
 if(!scopeFor(token))return;
 if(preferredDate!==checked.preferred)latestCheck=null;
 sharedDates=checked.dates;preferredDate=checked.preferred;
 for(const date of shared.keys())if(!sharedDates.includes(date))shared.delete(date);
 const report=checked.report,now=Date.now();
 if(key==='latest'&&(report||!checked.preferred))latestCheck={period:publicationDay(requestedAt),at:now};
 if(!report)return null;
 // The freshly verified body is authoritative even if an archive correction
 // kept the old timestamp, or changed only the timestamp rather than the hash.
 const verified={...report,observedAt:now,displayUntil:now+DISPLAY_MS};
 shared.set(report.date,{report:verified,checkedAt:now});
 if(key==='latest')void persistLatest(token,verified);
 return verified;
}
root.addEventListener?.('pagehide',()=>{restoreTried=null;clearMemory()});
root.addEventListener?.('storage',event=>{if([null,'invest_session_token','myinvest_v2_dev:invest_session_token'].includes(event.key))clearSessionCache()});
root.addEventListener?.('myinvest:development-session',()=>{
 if(['SIGNED_OUT','ENDED','PASSWORD_CHANGE_REQUIRED'].includes(root.DevelopmentSession?.getStatus?.().state))clearSessionCache();
 else scopeFor(typeof LS==='function'?LS('invest_session_token'):null);
});
function mount(host){
 if(!host||typeof host.replaceChildren!=='function')return {refresh:async()=>null,destroy(){}};
 const d=host.ownerDocument||root.document;
 const node=(tag,text,className)=>{const n=d.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n};
 let closed=false,sequence=0,records=[],current=null,selected='',failureCode='',pending=null,verifiedToken=null,recordsToken=null,lastReadMs=null,renderedReport=null,displayTimer=null,lastVerifiedAt=null,authWait=null;
 const clearDisplayTimer=()=>{if(displayTimer!==null){root.clearTimeout(displayTimer);displayTimer=null;}};
 const readable=()=>verifiedToken===sessionToken()&&scopeMatches(sharedScope,sessionToken());
 const fresh=(now)=>displayable(current,now)&&!pending&&!failureCode&&recent(current.observedAt,now);
 const effectiveDisplayUntil=(r,t)=>Math.min(r.displayUntil,t+(typeof root.sessionLeftMs==='function'?root.sessionLeftMs():Infinity));
 const ageKst=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST';
 function checkDisplay(){
   if(closed||!current)return;
   if(!readable()){clearSessionCache();return;}
   show();
 }
 function armDisplay(now){
   clearDisplayTimer();
   if(!current)return;
   const remaining=typeof root.sessionLeftMs==='function'?root.sessionLeftMs():Infinity;
   const freshUntil=current.observedAt+RECHECK_MS;
   const until=Math.min(current.displayUntil,now+remaining,freshUntil>now?freshUntil:Infinity);
   if(Number.isFinite(until))displayTimer=root.setTimeout(checkDisplay,Math.max(1,until-now));
 }
 root.addEventListener?.('focus',checkDisplay);
 d.addEventListener?.('visibilitychange',checkDisplay);
 const sessionToken=()=>typeof LS==='function'?LS('invest_session_token'):null;
 const clock=()=>root.performance?.now?.()??Date.now();
 const elapsed=start=>Math.max(0,Math.round(clock()-start));
 const safeCodes=new Set(['AUTH_REQUIRED','PRIVATE_BRIEFING_FORBIDDEN','PRIVATE_BRIEFING_NOT_FOUND','PRIVATE_BRIEFING_INTEGRITY_FAILED','PRIVATE_BRIEFING_INVALID_RESPONSE','PRIVATE_BRIEFING_DUPLICATE_DATE','PRIVATE_BRIEFING_TOO_LARGE','PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE','PRIVATE_BRIEFING_ARCHIVE_LIMIT','PRIVATE_BRIEFING_READ_FAILED','PRIVATE_BRIEFING_NOT_CONFIGURED','PRIVATE_BRIEFING_TIMEOUT','PRIVATE_BRIEFING_UNAVAILABLE','READ_QUEUE_FULL','READ_COOLDOWN','READ_CANCELLED','SESSION_CHANGED','RELAY_BUSY','RELAY_RATE_LIMIT','RELAY_UPSTREAM_NETWORK','PRIVATE_BRIEFING_DISPLAY_EXPIRED','PRIVATE_BRIEFING_SESSION_TIMEOUT']);
 // Generic archive/read errors also encode integrity and authorization failures.
 // Only evidence of a known transient leaves a previously verified view visible.
 const transientCodes=new Set(['PRIVATE_BRIEFING_TIMEOUT','READ_QUEUE_FULL','READ_COOLDOWN','RELAY_BUSY','RELAY_RATE_LIMIT','RELAY_UPSTREAM_NETWORK']);
 const safeCode=code=>safeCodes.has(code)?code:'PRIVATE_BRIEFING_UNAVAILABLE';
 const wrap=node('section',undefined,'mipr1');
 const css=node('style');
 css.textContent=READER_CSS;
 wrap.append(css,node('h3','AI 뉴스·투자전략 · ChatGPT 원문'));
 const status=node('p','비공개 원문 연결 확인 중…','mipr1-status');status.setAttribute('role','status');
 const controls=node('div',undefined,'mipr1-controls'),refreshBtn=node('button','최신 저장 원문 새로고침'),choose=node('select');
 refreshBtn.type='button';choose.setAttribute('aria-label','ChatGPT 원문 보관 날짜');
 refreshBtn.addEventListener('click',()=>{void refresh()});
 choose.addEventListener('change',()=>{selected=choose.value;void refresh(selected,{reuse:true})});
 controls.append(refreshBtn,choose);wrap.append(status,controls);
 const metadata=node('p',undefined,'mipr1-meta'),content=node('pre'),reader=node('article',undefined,'mipr1-reader'),source=node('details',undefined,'mipr1-source');
 reader.setAttribute('aria-label','ChatGPT 투자 브리핑 뷰어');
 source.append(node('summary','원문 보기 · 서식 코드 포함'),content);
 content.setAttribute('aria-label','ChatGPT 예약 브리핑 저장 원문');wrap.append(metadata,reader,source);host.replaceChildren(wrap);
 function show(){
   if(closed)return;
   const now=Date.now();
   const expired=!!current&&!displayable(current,now);
   if(expired){current=null;verifiedToken=null;if(!pending&&!failureCode)failureCode='PRIVATE_BRIEFING_DISPLAY_EXPIRED';}
   reader.hidden=!current;source.hidden=!current;
   armDisplay(now);
   controls.hidden=!available();
   choose.hidden=!records.length;choose.disabled=!!authWait;refreshBtn.disabled=!!pending||!!authWait;
   wrap.setAttribute('aria-busy',pending||authWait?'true':'false');
   choose.replaceChildren();
   if(!selected&&records.length){const blank=node('option','보관 날짜 선택');blank.value='';blank.disabled=true;choose.append(blank)}
   for(const day of records){const opt=node('option',day);opt.value=day;choose.append(opt)}
   choose.value=selected;
   if(current){
     const todayKst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
     const label=(current.date===todayKst?'오늘 원문':'보관 원문')+' · 브리핑 날짜 '+current.date;
     const check=pending?' · 최신 저장본 확인 중 (최대 25초) · 기존 검증 원문 유지':
       failureCode?' · 최신 조회 지연 또는 실패 · 기존 검증 원문 표시 ['+safeCode(failureCode)+'] · 최신 확인 아님':
       !fresh(now)?' · 이전에 검증한 원문 · 최신 확인 아님':
       preferredDate!==todayKst?' · 오늘 검증 저장본 없음':'';
     status.textContent=label+' · 비공개 보관함 · 읽기 전용 · 앱에서 재작성하지 않음'+check;
     metadata.textContent='보관함 기록 시각 '+ageKst(current.savedAt)+' · 생성 시각 미확인 · 시장 관측 시각 미확인 · 이번 브라우저 원문 대조 '+ageKst(current.observedAt)+
       ' · SHA-256 대조 완료 · 표시 만료 '+ageKst(effectiveDisplayUntil(current,now))+' (세션 종료 시 즉시 제거) · 작성 주체의 진위는 별도 검증 전'+(lastReadMs===null?'':' · 최근 조회 '+(lastReadMs/1000).toFixed(1)+'초');
     if(renderedReport!==current){
       content.textContent=current.content;renderedReport=current;
       try{reader.replaceChildren(root.MYInvestPrivateBriefingViewer.render(d,current.content))}
       catch{reader.textContent='서식을 표시하지 못했습니다. 아래 원문 보기에서 내용을 확인하세요.'}
     }
   }else{
     renderedReport=null;content.textContent='';reader.replaceChildren();source.open=false;metadata.textContent='';
     status.textContent=!available()?'비공개 원문 자동 조회 연결 미활성화 · 테스트 GAS 및 중계 설정이 필요합니다. 별도 AI 재생성이나 직접 입력은 필요하지 않습니다.':
       authWait?'로그인 확인 대기 중… (최대 30초)':
       pending?'비공개 원문 조회 대기·서버 응답 중… (최대 25초)':
       failureCode==='PRIVATE_BRIEFING_SESSION_TIMEOUT'?'로그인 확인 제한시간(30초)에 도달했습니다. 로그인 상태를 확인한 뒤 최신 저장 원문 새로고침을 누르세요.':
       failureCode==='PRIVATE_BRIEFING_DISPLAY_EXPIRED'?'기존 검증 원문 표시 시간이 만료됐습니다. 최신 저장 원문 새로고침 또는 보관 날짜를 선택하세요.':
       failureCode==='PRIVATE_BRIEFING_NOT_FOUND'?(records.length?'검증 완료된 최신 저장본이 없습니다. 날짜 목록에서 기존 보관 원문을 선택할 수 있습니다.':'아직 조회할 수 있는 비공개 저장본이 없습니다.'):
       failureCode==='PRIVATE_BRIEFING_FORBIDDEN'?'이 세션에는 원문 읽기 권한이 없습니다. 상단 로그아웃 후 같은 소유자 ID로 다시 로그인해 인증하세요.':
       failureCode==='AUTH_REQUIRED'?'소유자 로그인이 필요합니다. 상단 로그아웃 후 다시 로그인하세요.':
       failureCode==='PRIVATE_BRIEFING_INTEGRITY_FAILED'?'원문 무결성 검사 실패 · 표시하지 않습니다.':
       failureCode==='PRIVATE_BRIEFING_TIMEOUT'?'조회 제한시간(25초)에 도달했습니다. 원문은 변경되지 않았습니다. 잠시 후 최신 저장 원문 새로고침을 누르세요.':
       ['READ_COOLDOWN','RELAY_BUSY','RELAY_RATE_LIMIT'].includes(failureCode)?'중계 요청 제한 또는 혼잡 상태입니다. 자동 재시도하지 않습니다. 잠시 후 다시 조회하세요.':
       failureCode==='SESSION_CHANGED'||failureCode==='READ_CANCELLED'?'조회가 취소됐습니다. 현재 세션에서 다시 조회하세요.':
       '비공개 원문을 불러오지 못했습니다. 연결 또는 읽기 권한을 확인하세요.';
     if(failureCode)status.textContent+=' ['+safeCode(failureCode)+']'+(lastReadMs===null?'':' · '+(lastReadMs/1000).toFixed(1)+'초');
   }
 }
 function invalidate(){
   if(closed)return;
   clearDisplayTimer();lastVerifiedAt=null;sequence++;const waiting=authWait;authWait=null;waiting?.cancel();const previous=pending;pending=null;previous?.cancel('SESSION_CHANGED');
   records=[];recordsToken=null;current=null;verifiedToken=null;selected='';failureCode='SESSION_CHANGED';lastReadMs=null;show();
 }
 function refresh(date,{reuse=false}={}){
   if(closed)return Promise.resolve(null);
   // A provisional (not yet server-verified) reload never displays a private original.
   if(root.MYINVEST_SESSION_PROVISIONAL===true&&root.DevelopmentSession?.getStatus?.().state!=='VERIFIED'){
     const token=sessionToken(),key=date||'latest';
     if(authWait&&authWait.token===token&&authWait.key===key)return authWait.promise;
     if(authWait){const old=authWait;authWait=null;old.cancel()}
     // No provisional session may retain or display a previous private body.
     const previous=pending;pending=null;previous?.cancel('READ_CANCELLED');
     sequence++;current=null;verifiedToken=null;records=[];recordsToken=null;selected='';lastVerifiedAt=null;failureCode='';
     const wait=verifiedSession(),job={token,key,cancel:wait.cancel,promise:null};authWait=job;show();
     job.promise=wait.promise.then(code=>{
       if(closed||authWait!==job)return null;
       authWait=null;
       if(token!==sessionToken()||!authorizedToken(token))code='SESSION_CHANGED';
       if(code==='OK'&&root.MYINVEST_SESSION_PROVISIONAL===true&&root.DevelopmentSession?.getStatus?.().state!=='VERIFIED')code='PRIVATE_BRIEFING_SESSION_TIMEOUT';
       if(code!=='OK'){failureCode=code;show();return {ok:false,code};}
       return refresh(date,{reuse});
     });
     return job.promise;
   }
   if(authWait){const old=authWait;authWait=null;old.cancel()}
   // One restore attempt per page load, only before any live state exists in this page.
   // Concurrent callers (e.g. several waiting for VERIFIED) wait for the one attempt in flight.
   if(restoreBusy&&restoreTried)return restoreTried.then(()=>refresh(date,{reuse}));
   if(!restoreTried&&available()&&authorizedToken(sessionToken())){
     if(!preferredDate&&!shared.size&&restoreStore()?.getItem?.(RESTORE_KEY)){
       const t0=clock();restoreStats.attempts++;
       restoreBusy=true;restoreTried=restoreLatest(sessionToken()).finally(()=>{restoreBusy=false;restoreStats.ms=elapsed(t0)});
       return restoreTried.then(()=>refresh(date,{reuse}));
     }
     restoreTried=Promise.resolve(false);
   }
   if(date!==undefined&&!validDay(date))return Promise.resolve({ok:false,code:'INVALID_DATE'});
   const token=sessionToken(),key=date||'latest';
   const connected=available(),requestScope=scopeFor(token),authorized=!!requestScope;
   if(pending&&connected&&authorized&&pending.token===token&&pending.key===key)return pending.promise;
   if(pending){const previous=pending;pending=null;previous.cancel('READ_CANCELLED')}
   // Only the latest action may retain an already displayed, verified body in
   // this same mount and private authorization scope. No stale cache revival.
   clearDisplayTimer();
   if(!current&&key==='latest'&&authorized){const kept=shared.get(preferredDate)?.report;if(kept?.restored&&displayable(kept,Date.now())){current=kept;verifiedToken=token;}}
   const hold=key==='latest'&&authorized&&current?.date===preferredDate&&verifiedToken===token&&
      displayable(current,Date.now())?current:null;
   ++sequence;current=hold;verifiedToken=hold?token:null;failureCode='';lastReadMs=null;
   if(recordsToken!==token){records=[];selected='';recordsToken=null}
   if(!connected){records=[];selected='';show();return Promise.resolve({ok:false,code:'DISABLED'})}
   if(!authorized){records=[];selected='';failureCode='AUTH_REQUIRED';show();return Promise.resolve({ok:false,code:failureCode})}
   const cached=reuse?cachedReport(token,key):null;
   if(cached){records=cached.dates;recordsToken=token;current=cached.report;lastVerifiedAt=current?.observedAt??lastVerifiedAt;verifiedToken=current?token:null;selected=current?.date||'';failureCode=current?'':'PRIVATE_BRIEFING_NOT_FOUND';show();return Promise.resolve({ok:!!current,code:failureCode||'OK',reused:true})}
   // A deliberate refresh supersedes the previously verified snapshot.
   if(!reuse&&key==='latest')latestCheck=null;
   // Bound the entire UI wait, including the shared queue, response body and hash.
   // Cancelling the browser consumer never releases an already leased physical
   // relay slot early; transport.js keeps that lease until its own completion.
   const controller=new root.AbortController(),start=clock(),requestedAt=Date.now(),id=sequence;
   let cancelResolve;const cancelled=new Promise(resolve=>{cancelResolve=resolve});
   const job={key,token,promise:null,cancel(code){cancelResolve({code});controller.abort()}};
   pending=job;show();if(!hold)status.textContent='비공개 원문 조회 대기·서버 응답 중… (최대 25초)';
   const active=()=>!closed&&pending===job&&id===sequence&&token===sessionToken()&&sharedScope===requestScope&&scopeMatches(requestScope,token)&&!controller.signal.aborted;
   const input={action:ACTION,token,mode:date?'date':'latest'};if(date)input.date=date;
   const timer=root.setTimeout(()=>job.cancel('PRIVATE_BRIEFING_TIMEOUT'),READ_DEADLINE_MS);
   const perform=async()=>{
     try{
       let response;
       try{response=await root.DashboardTransport.post(input,{signal:controller.signal,waitForCooldown:false})}
       catch(e){return {code:e?.name==='TypeError'&&!e.code?'RELAY_UPSTREAM_NETWORK':safeCode(e?.code)}}
       if(!active())return {code:'SESSION_CHANGED'};
       // Do not allow a misleading payload or invalid response body to mask
       // an HTTP authentication/authorization rejection.
       if(response.status===401)return {code:'AUTH_REQUIRED'};
       if(response.status===403)return {code:'PRIVATE_BRIEFING_FORBIDDEN'};
       const obj=await response.json();if(!active())return {code:'SESSION_CHANGED'};
       if(!response.ok||obj?.success!==true)return {code:safeCode(obj?.code)};
       const checked=validate(obj);
       if(!checked||(checked.report&&checked.report.date!==(date||checked.preferred))||
          (!date&&checked.preferred&&!checked.report))return {code:'PRIVATE_BRIEFING_INVALID_RESPONSE'};
       if(!hold)status.textContent='원문 SHA-256 검증 중…';
       if(checked.report&&!await verifyText(checked.report.content,checked.report.sha256))return {code:'PRIVATE_BRIEFING_INTEGRITY_FAILED'};
       if(!active())return {code:'SESSION_CHANGED'};
       return {checked};
     }catch(error){return {code:safeCode(error?.code)}}
   };
   job.promise=Promise.race([cancelled,perform()]).then(result=>{
     if(closed||pending!==job||id!==sequence)return null;
     pending=null;const readMs=elapsed(start);lastReadMs=readMs;
     if(token!==sessionToken()||sharedScope!==requestScope||!scopeMatches(requestScope,token)){clearSessionCache();failureCode='SESSION_CHANGED';show();return {ok:false,code:failureCode}}
     const checked=result.checked;
     if(checked){current=retainReport(token,key,checked,requestedAt);lastVerifiedAt=current?.observedAt??lastVerifiedAt;records=checked.dates;recordsToken=token;verifiedToken=current?token:null;selected=current?.date||'';failureCode=current?'':'PRIVATE_BRIEFING_NOT_FOUND'}
     else if(current===hold&&displayable(hold,Date.now())&&transientCodes.has(result.code)){
       shared.delete(hold.date);latestCheck=null;
       failureCode=result.code;show();return {ok:false,code:failureCode,retained:true};
     }
     else{clearSessionCache();lastReadMs=readMs;failureCode=safeCode(result.code);if(['AUTH_REQUIRED','PRIVATE_BRIEFING_FORBIDDEN','SESSION_CHANGED'].includes(failureCode)){records=[];recordsToken=null;selected=''}}
     show();return {ok:!!current,code:failureCode||'OK'};
   }).finally(()=>root.clearTimeout(timer));
   return job.promise;
 }
 function destroy(){const waiting=authWait;authWait=null;waiting?.cancel();clearDisplayTimer();root.removeEventListener?.('focus',checkDisplay);d.removeEventListener?.('visibilitychange',checkDisplay);lastVerifiedAt=null;mounted.delete(invalidate);closed=true;sequence++;const previous=pending;pending=null;previous?.cancel('READ_CANCELLED');records=[];recordsToken=null;current=null;verifiedToken=null;selected='';failureCode='';content.textContent='';reader.replaceChildren();source.open=false;metadata.textContent='';host.replaceChildren()}
 function statusInfo(){
   if(!scopeMatches(sharedScope,sessionToken())&&(current||pending||lastVerifiedAt!==null))clearSessionCache();
   const now=Date.now();
   if(current&&!displayable(current,now))show();
   const displayed=!!current&&readable(),verifiedFresh=displayed&&fresh(now);
   const latest=verifiedFresh&&current.date===preferredDate&&recent(latestCheck?.at,now)&&latestCheck.period===publicationDay(now);
   return {ready:verifiedFresh,latest,fresh:verifiedFresh,displayed,lastVerifiedAt,displayUntil:displayed?effectiveDisplayUntil(current,now):null,
     connected:available(),private:true,loading:!!pending||!!authWait,lastReadMs};
 }

 mounted.add(invalidate);show();
 return Object.freeze({refresh,refreshIfNeeded:date=>refresh(date,{reuse:true}),destroy,status:statusInfo});
}
const api=Object.freeze({css:READER_CSS,mount,validate,verifyText,available,validDay,clearSessionCache,releaseMemory:()=>{restoreTried=null;clearMemory()},restoreSnapshot:()=>({...restoreStats})});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestPrivateOriginalBriefing=api;
})(typeof globalThis!=='undefined'?globalThis:this);

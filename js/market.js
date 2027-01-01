/* ===== market.js: 시세 수집 / 카드 / 보유종목 / 시나리오 / 뉴스 / 설정 ===== */
let CFG=LS('invest_cfg_v4')||JSON.parse(JSON.stringify(DEF)),MAN=LS('invest_man')||{},Q={};
// 이전에 저장된 설정에도 선물 항목을 새 방식으로 맞춤
['KR','US'].forEach(s=>CFG[s].forEach(x=>{
  if(FUT[x.id]){x.fut=FUT[x.id];x.name='코스피200 선물';delete x.y;delete x.m}
  else if(x.id==='k4'){delete x.y;delete x.m;delete x.fut;x.name='코스닥150 선물'}
}));
const FQ={},FST={},NQ={};
// ----- 나무증권(NH PLUG) 선물 시세: 서버(GAS)가 대신 조회, 로그인 토큰 필요 -----
async function nhFetch(items,{signal}={}){
  const tk=LS('invest_session_token');
  if(!tk)return{ok:false,msg:'로그인 토큰 없음',code:'NH_AUTH_MISSING',layer:'browser'};
  // 한국 휴장일에는 국내 지수 선물도 쉬므로 받아 둔 마지막 값을 쓴다(market-rest-v1.js).
  const rest=globalThis.MYInvestMarketRestV1?.shared;if(rest?.waiting('KR'))await rest.ready;
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  if(signal?.aborted)return {ok:false,code:'NH_TIMEOUT'};
  const closed=rest?.action.peek?.('nhQuotes',{items});if(closed)return {ok:true,data:closed.data.data,errors:{},heldAt:closed.at};
  signal?.addEventListener('abort',cancel,{once:true});
  const timeout=setTimeout(cancel,25000);
  try{
    const r=await post({action:'nhQuotes',token:tk,items:items},{signal:controller.signal});
    const raw=await r.text();let j;
    try{j=JSON.parse(raw)}catch{return{ok:false,msg:'NH 중계 응답 형식 오류',code:'NH_RESPONSE_INVALID',layer:'relay',http:r.status}}
    if(!j||typeof j!=='object'||j.success!==true||r.ok===false){
      return{ok:false,msg:SafeDiagnostics.message(j),code:typeof j?.code==='string'?j.code:'NH_RESPONSE_REJECTED',layer:j?.layer||'relay',http:r.status};
    }
    if(!j.data||typeof j.data!=='object'||Array.isArray(j.data)){
      return{ok:false,msg:'NH 선물 응답 데이터 형식 오류',code:'NH_DATA_INVALID',layer:'unknown',http:r.status};
    }
    const errors={};Object.keys(j.errors||{}).filter(k=>items.some(x=>x.k===k)).forEach(k=>{errors[k]=SafeDiagnostics.message(j.errors[k],'NH_UPSTREAM')});
    if(tk===LS('invest_session_token'))rest?.action.put('nhQuotes',{items},j);
    return{ok:true,data:j.data,errors};
  }catch(e){
    const timedOut=e&&e.name==='AbortError';
    return{ok:false,msg:timedOut?'NH 중계 시간 초과':'NH 중계 통신 실패',code:timedOut?'NH_TIMEOUT':'NH_NETWORK_ERROR',layer:'browser',stage:futureLinkFailure(e?.code,e?.http,timedOut?'transport_error':'unverified_response')};
  }finally{clearTimeout(timeout);signal?.removeEventListener('abort',cancel)}
}
const FUTURE_SAFE_CODES=new Set('NH_NO_PRICE NH_CONTRACT NH_CONTRACT_CODE NH_CONTRACT_NAME NH_CONTRACT_EXPIRY NH_OBSERVATION NH_STALE NH_TOKEN NH_RSP NH_HTTP NH_NETWORK NH_TIMEOUT NH_UPSTREAM NH_IDENTITY_UNVERIFIED NH_IDENTITY_AMBIGUOUS NH_SYMBOL_MISMATCH NH_REFERENCE_UNAVAILABLE NH_REFERENCE_INVALID NH_NO_BLOCK NH_UNSUPPORTED NH_PATH NH_CURRENCY_MISMATCH'.split(' '));
function futureErrorCode(value){
 const raw=typeof value==='string'?value:typeof value?.code==='string'?value.code:typeof value?.diagnostic?.code==='string'?value.diagnostic.code:'';
 const code=/^(?:nh\s*\/\s*)?(NH_[A-Z_]+)(?:\s*\/\s*HTTP\s*[1-5][0-9]{2})?$/.exec(raw.trim())?.[1];
 return code&&FUTURE_SAFE_CODES.has(code)?code:'NH_NO_PRICE';
}
function rootFutureStatus(id,error){
 if(!window.ReadStatus)return;
 if(error===null){ReadStatus.clear('future:'+id);return}
 ReadStatus.note({code:futureErrorCode(error)},{scope:'public',key:'future:'+id});
}
function validNhFutureContract(d,now=Date.now()){
 if(d?.contractVerified!==true||!/^\d{8}$/.test(d.expiry||''))return false;
 const y=Number(d.expiry.slice(0,4)),m=Number(d.expiry.slice(4,6)),day=Number(d.expiry.slice(6,8));
 const date=new Date(Date.UTC(y,m-1,day)),today=new Date(now+9*3600000).toISOString().slice(0,10).replace(/-/g,'');
 return date.toISOString().slice(0,10).replace(/-/g,'')===d.expiry&&d.expiry>=today&&String(y%10)===d.code?.[3]&&'123456789ABC'[m-1]===d.code?.[4];
}
// 선물 관측은 4일까지 쓰되, 직전 거래일 뒤로 낮 장이 열리지 않았으면 연휴가 길어도 쓴다(market-rest-v1.js).
const recentFuture=at=>Date.now()-at<=4*86400000||globalThis.MYInvestMarketRestV1?.unopenedSince?.(at)===true;
// 쉬는 날 중계가 저장해 둔 값을 주면 그것을 받은 시각(지금 받은 것처럼 적지 않고, 다시 묻지도 않는다).
const savedReceipt=(id,d)=>Number.isSafeInteger(d?.savedAt)&&d.savedAt>0&&d.savedAt<=Date.now()&&globalThis.MYInvestMarketRestV1?.resting?.(id)===true?d.savedAt:null;
// Presentation-only receipt. Never feed an old failed NH read into Q, QT, NQ or any analysis.
const lastNhFuture=new Map();
let lastNhFutureOwner=null,lastNhFutureConfig=null;
function syncNhFutureDisplay(){
 const c=window.MYINVEST_TRANSPORT_CONFIG,t=LS('invest_session_token');
 const allowed=c?.devSession===true&&c.persistentRelay===true&&c.publicFutures===true&&typeof t==='string'&&/^[a-fA-F0-9]{64}$/.test(t)&&
   window.DevelopmentSession?.getStatus?.()?.state==='VERIFIED'&&(typeof sessionLeftMs!=='function'||sessionLeftMs()>0);
 if(!allowed||lastNhFutureOwner!==t||lastNhFutureConfig!==c){lastNhFuture.clear();lastNhFutureOwner=allowed?t:null;lastNhFutureConfig=allowed?c:null;}
 return allowed;
}
if(typeof window!=='undefined'){
 window.addEventListener?.('myinvest:development-session',syncNhFutureDisplay);
 window.addEventListener?.('pagehide',()=>lastNhFuture.clear());
}
function rememberNhFuture(id,d){
 if(!syncNhFutureDisplay())return;
 lastNhFuture.delete(id);
 const receivedAt=QT[id],observedAt=d.observedAt;
 if(!validNhFutureContract(d)||!Number.isSafeInteger(observedAt)||observedAt<=0||observedAt>receivedAt||receivedAt-observedAt>4*86400000)return;
 lastNhFuture.set(id,{p:d.p,observedAt,receivedAt,expiry:d.expiry,code:d.code,contractVerified:true,failed:false});
}
function retainNhFutureOnFailure(id,error,http){
 if(!syncNhFutureDisplay())return;
 if(http===401||http===403){lastNhFuture.clear();return;}
 const raw=typeof error==='string'?error:typeof error?.code==='string'?error.code:'';
 const transient=/^(?:nh\s*\/\s*)?(?:NH_NO_PRICE|NH_TIMEOUT|NH_NETWORK_ERROR|NH_NETWORK|RELAY_BUSY|RELAY_RATE_LIMIT)(?:\s*\/\s*HTTP\s*(?:429|50[0234]))?$/i.test(raw.trim());
 if(!transient){lastNhFuture.delete(id);return;}
 const row=lastNhFuture.get(id);
 if(row)row.failed=true;
}
const k4FallbackSources=Object.freeze({NH_PLUG_WS:'W',NH_FUTURES:'F',KIS:'K',KOSCOM:'C'});
const futuresSourceName=Object.freeze({W:'NH PLUG',F:'NH',K:'KIS',C:'KOSCOM'});
function retainPendingK4(q,source,receivedAt,now=Date.now()){
 if(!syncNhFutureDisplay())return;
 const expiry=q?.expiry,code=q?.contractCode, observedAt=q?.observedAt;
 // The accepted provider record keeps its own expiry, code and timestamps. Never rebase to the selected contract.
 if(!Object.hasOwn(futuresSourceName,source)||q?.contractVerified!==true||!/^[A-Z0-9_-]{6,28}$/.test(code||'')||
   !Number.isFinite(q.p)||q.p<=0||!Number.isSafeInteger(receivedAt)||!Number.isSafeInteger(observedAt)||
   observedAt<=0||observedAt>receivedAt||receivedAt>now||now-observedAt>7*86400000||!k4RetainedExpiry(expiry,now))return;
 lastNhFuture.set('k4',{p:q.p,code,expiry,observedAt,receivedAt,source,failed:true,retainedFallback:true});
}
function k4RetainedExpiry(expiry,now){
 if(!/^\d{8}$/.test(expiry||''))return false;
 const t=new Date(Date.UTC(+expiry.slice(0,4),+expiry.slice(4,6)-1,+expiry.slice(6,8)));
 return t.toISOString().slice(0,10).replace(/-/g,'')===expiry&&expiry>=new Date(now+9*3600000).toISOString().slice(0,10).replace(/-/g,'');
}
function previousNhFutureForDisplay(id,now=Date.now()){
 if(!syncNhFutureDisplay())return null;
 const r=lastNhFuture.get(id),ttl=window.MYInvestDataFreshnessPolicyV1?.marketQuoteTtl(id);
 if(!r?.failed||!Number.isFinite(ttl)||ttl<=0)return null;
 if(r.receivedAt>now||now-r.receivedAt>=Math.min(120000,ttl*2)||!(r.retainedFallback?k4RetainedExpiry(r.expiry,now):validNhFutureContract(r,now))){lastNhFuture.delete(id);return null;}
 return {price:r.p,observedAt:r.observedAt,receivedAt:r.receivedAt,...(r.retainedFallback?{contractCode:r.code,expiry:r.expiry,source:futuresSourceName[r.source],referenceOnly:true}:{})};
}
function traceFuture(source,target,outcome){
 if(window.MYINVEST_TRANSPORT_CONFIG?.devSession!==true)return;
 const hash=window.location?.hash;
 const page=!hash||hash==='#/home'?'home':hash==='#/market'?'market':null;
 if(page)window.MYInvestWebPerformance?.futureValidation?.(page,source,target,outcome);
}
// Diagnostics describe the observed browser/relay boundary, not provider receipt.
function futureLinkFailure(code,http,fallback='unverified_response'){
 if(http===401||http===403||['AUTH_REQUIRED','NH_AUTH_MISSING','RELAY_AUTH_REQUIRED'].includes(code))return 'auth_denied';
 if(['READ_QUEUE_FULL','READ_COOLDOWN','RELAY_BUSY','RELAY_RATE_LIMIT'].includes(code)||http===429)return 'relay_deferred';
 if(['NH_RESPONSE_INVALID','NH_DATA_INVALID','RELAY_RESPONSE_INVALID','RELAY_NON_JSON'].includes(code))return 'malformed_response';
 if(['RELAY_UPSTREAM_NETWORK','FRONTEND_NETWORK','READ_TIMEOUT','NH_NETWORK_ERROR','NH_TIMEOUT'].includes(code))return 'transport_error';
 if(Number.isInteger(http)&&http>=400&&http<=599)return 'relay_http_error';
 return fallback;
}
async function fillNH(requested=Object.keys(NHF),{isCurrent,signal}={}){
  const ids=[...new Set(requested.filter(id=>Object.prototype.hasOwnProperty.call(NHF,id)))],t=hms(new Date());if(!ids.length)return {ok:0,fail:0};
  const guard=typeof publicReadScope==='function'?publicReadScope(isCurrent):()=>true;
  const current=()=>guard()&&!signal?.aborted;
  if(!current())return {ok:0,fail:0,discarded:true};
  const scope=LS('invest_session_token'),r=await nhFetch(ids.map(id=>({k:id,t:'fut',c:NHF[id]})),{signal});if(scope!==LS('invest_session_token')||!current())return {ok:0,fail:0,discarded:true};
  if(!r.ok){ids.forEach(id=>{traceFuture('nh',id,r.stage||futureLinkFailure(r.code,r.http));retainNhFutureOnFailure(id,r.code,r.http);delete NQ[id];if(SRC[id]==='H'){delete Q[id];delete SRC[id];delete QT[id]};window.ReadStatus?.note({code:r.code,http:r.http,verifiedLayer:r.layer},{scope:'public',key:'future:'+id})});NH_STATUS='실패 · '+r.msg+' · '+t;return{ok:0,fail:ids.length}}
  let ok=0;const ds=[],er=[];
  ids.forEach(id=>{const d=r.data[id],validObservation=d&&Number.isFinite(d.observedAt)&&d.observedAt>0&&d.observedAt<=Date.now()+300000&&recentFuture(d.observedAt),heldAt=savedReceipt(id,d)??r.heldAt;
    if(d&&(id!=='k4'||validObservation&&validNhFutureContract(d))&&Number.isFinite(d.p)&&d.p>0&&Number.isFinite(d.prev)&&d.prev>0&&typeof d.code==='string'&&new RegExp('^'+NHF[id]+'[0-9][1-9ABC]000$').test(d.code)){NQ[id]={p:d.p,prev:d.prev,basis:d.basis,t:d.t||t,at:t,code:d.code,expiry:d.expiry||null,contractVerified:d.contractVerified===true};Q[id]={p:d.p,prev:d.prev,observedAt:d.observedAt||null,contractCode:d.code||null,expiry:d.expiry||null,contractVerified:d.contractVerified===true,observationKind:d.observationKind||null,marketState:d.marketState||'UNVERIFIED',delayStatus:d.delayStatus||'UNVERIFIED',volume:Number.isFinite(d.volume)?d.volume:null,turnover:Number.isFinite(d.turnover)?d.turnover:null,...(heldAt?{closedCopy:true}:{})};SRC[id]='H';QT[id]=heldAt??Date.now();rememberNhFuture(id,d);rootFutureStatus(id,null);traceFuture('nh',id,'applied_memory');ok++;ds.push(id+':'+d.code+'('+d.dir+')')}
    else{const providerError=(r.errors||{})[id];traceFuture('nh',id,!d?'missing_payload':id==='k4'&&!validObservation?'invalid_observation':![d.p,d.prev].every(v=>Number.isFinite(v)&&v>0)?'invalid_quote':'invalid_contract');retainNhFutureOnFailure(id,providerError||(!d?'NH_NO_PRICE':'REJECTED_DATA'));delete NQ[id];if(SRC[id]==='H'){delete Q[id];delete SRC[id];delete QT[id]};rootFutureStatus(id,providerError||(!d?'NH_NO_PRICE':id==='k4'&&!validObservation?'NH_OBSERVATION':id==='k4'&&!validNhFutureContract(d)?'NH_CONTRACT':'NH_NO_PRICE'));er.push(id+': '+((r.errors||{})[id]||(d?'계약·관측시각 또는 시세 검증 실패':'응답 없음')))}});
  NH_STATUS='선물 '+ok+'/'+ids.length+' 성공 · '+t+(ds.length?' · '+ds.join(' '):'')+(er.length?' · 실패 '+er.join(' / '):'');
  return{ok:ok,fail:ids.length-ok};
}
// Read-only fallback priority: only adapters backed by approved provider credentials are attempted.
// NH PLUG remains the primary futures source. No quote is copied from a visual iframe.
let MARKET_SOURCE_ATTEMPTS={futures:[],tick:[]};
let authorizedFuturesGeneration=0;
async function fillAuthorizedMarketSources(needFuture=true,isCurrent,signal){
 const scope=LS('invest_session_token'),guard=publicReadScope(isCurrent),config=window.MYINVEST_TRANSPORT_CONFIG;
 const resolver=window.MyInvestMarketSourcePriority;
 const current=()=>!signal?.aborted&&scope===LS('invest_session_token')&&config===window.MYINVEST_TRANSPORT_CONFIG&&guard();
 if(!resolver||!current())return;
 if(needFuture&&(!Q.k4||Object.hasOwn(futuresSourceName,SRC.k4))){
  const generation=++authorizedFuturesGeneration;
  if(Object.hasOwn(futuresSourceName,SRC.k4)){
   retainPendingK4(Q.k4,SRC.k4,QT.k4);
   delete Q.k4;delete SRC.k4;delete QT.k4;
  }
  const r=await resolver.resolve('futures',{signal});
  // Reject superseded/cancelled completions before any quote, reference or diagnostic mutation.
  if(generation!==authorizedFuturesGeneration||!current())return;
  // A different lane may have installed a verified quote while this fallback was pending.
  if(!Q.k4){
   const denied=(r.attempts.length>0&&r.attempts.every(a=>a.status==='NOT_CONFIGURED'))||r.attempts.some(a=>a.status==='INVALID_OR_STALE'||/^(?:AUTH_REQUIRED|ACCESS_DENIED|DEV_ACCESS_REQUIRED|HTTP_40[13]|NH_AUTH_MISSING|NH_TOKEN|RELAY_AUTH_REQUIRED|RELAY_SCOPE_BLOCKED|PROVIDER_ERROR)$/.test(a.code||''));
   if((denied||r.quote)&&lastNhFuture.get('k4')?.retainedFallback)lastNhFuture.delete('k4');
   MARKET_SOURCE_ATTEMPTS.futures=r.attempts;
   if(r.quote){
    const d=r.quote;Q.k4={p:d.p,prev:d.prev,observedAt:d.observedAt,contractCode:d.contractCode,expiry:d.expiry,contractVerified:true,delayed:d.delayed,stale:d.stale};
    SRC.k4=k4FallbackSources[d.provider];QT.k4=Date.now();rootFutureStatus('k4',null);
   }
  }
 }
 if(!current())return;
 const tick=await resolver.resolve('tick',{signal});if(!current())return;
 MARKET_SOURCE_ATTEMPTS.tick=tick.attempts;
 if(tick.quote&&!tick.quote.stale){
  Q.TICK={p:tick.quote.p,observedAt:tick.quote.observedAt,delayed:tick.quote.delayed};
  SRC.TICK=tick.quote.provider==='IBKR'?'I':'X';QT.TICK=Date.now();
 }else if(SRC.TICK==='I'||SRC.TICK==='X'){
  delete Q.TICK;delete SRC.TICK;delete QT.TICK;
 }
}
async function fillFutures(skip,requested=Object.keys(FUT),{isCurrent,signal}={}){
  const scope=publicReadScope(isCurrent),current=()=>scope()&&!signal?.aborted;let ok=0,fail=0;
  await Promise.all(requested.filter(id=>Object.hasOwn(FUT,id)&&!(skip&&skip.has(id))).map(async id=>{
    const t=hms(new Date());
    let failure;
    try{
      const j=await getJSON('https://finance.daum.net/api/home/sec?path='+encodeURIComponent('/api/futures/'+FUT[id]),{signal,onReadFailure:stage=>{failure=stage}});

      if(!current())return;
      const p=j&&nnum(j.tradePrice),prev=j&&nnum(j.prevClosingPrice);
      if(p==null||prev==null){failure??=j?'invalid_quote':'unverified_response';throw 0;}
      const k=j.kospi200&&nnum(j.kospi200.tradePrice);
      FQ[id]={p:p,prev:prev,basis:k!=null?p-k:null,t:t};FST[id]='';ok++;
      // Canonical read adapter for the V2 market cards; keep legacy FQ intact.
      Q[id]={p,prev};SRC[id]='D';QT[id]=Date.now();
       // NH can fail before the verified Daum fallback succeeds: clear the resolved visible quote error.
       // Contract/expiry remain unverified and source remains Daum (never claim NH recovery).
       rootFutureStatus(id,null);traceFuture('daum',id,'display_only');
    }catch(e){if(current()){traceFuture('daum',id,failure||'unverified_response');FST[id]='수신 실패 · '+t;fail++}}
  }));
  return{ok:ok,fail:fail};
}

const isKR=c=>/^[0-9][0-9A-Z]{5}$/.test(c);
function embed(el,name,cfg,cb){el.innerHTML='';const w=document.createElement('div');w.className='tradingview-widget-container';w.style.height='100%';
const i=document.createElement('div');i.className='tradingview-widget-container__widget';i.style.height='100%';w.appendChild(i);
const s=document.createElement('script');s.src='https://s3.tradingview.com/external-embedding/embed-widget-'+name+'.js';s.async=true;s.text=JSON.stringify(cfg);if(cb){s.onload=()=>cb(true);s.onerror=()=>cb(false)}w.appendChild(s);el.appendChild(w)}
const TABS=[['코스피','^KS11'],['코스닥','^KQ11'],['S&P500','^GSPC'],['나스닥','^IXIC'],['반도체','^SOX']];
$('tabs').innerHTML=TABS.map(t=>`<button data-y="${t[1]}" onclick="showQ('${t[1]}','${t[0]}','')">${t[0]}</button>`).join('');

const NET={log:[],ok:0,fail:0};
function publicReadScope(isCurrent){
  const token=LS('invest_session_token'),route=window.location?.hash;
  const generation=typeof DashboardTransport!=='undefined'?DashboardTransport.readState?.().generation:null;
  return ()=>(!isCurrent||isCurrent())&&token===LS('invest_session_token')&&route===window.location?.hash&&generation===(typeof DashboardTransport!=='undefined'?DashboardTransport.readState?.().generation:null);
}
async function getTxt(targetUrl,options={}){
  const relay=typeof DashboardTransport!=='undefined'&&DashboardTransport.isRelay();
  const proxy=MYP();
  if(!relay&&!proxy){options.onReadFailure?.('unverified_response');return null;}
  const fullUrl=proxy+(proxy.includes('?')?'&':'?')+'url='+encodeURIComponent(targetUrl);
  let t=null;
  try{
    const c=relay||options.signal?null:new AbortController();t=c?setTimeout(()=>c.abort(),9000):null;
    const signal=options.signal||c?.signal;
    const requestOptions={...(signal?{signal}:options.sharedPublic===true?{sharedPublic:true,sharedTag:options.sharedTag}:{}),waitForCooldown:false,...(options.dailyForce===true?{dailyForce:true}:{})};
    const read=typeof DashboardTransport!=='undefined'?(options.marketCore?DashboardTransport.marketPublicRead??DashboardTransport.publicRead:DashboardTransport.publicRead):null;
    const r=await (read?read(targetUrl,requestOptions):fetch(fullUrl,{signal}));
    if(r.ok){const x=await r.text();if(typeof x==='string'&&x.trim()){NET.ok++;if(Number.isSafeInteger(r.receivedAt))options.onReceipt?.(r.receivedAt);noteSavedCopy(targetUrl,r.stale===true?x:null);if(r.stale===true)options.onStale?.();return x}}
    options.onReadFailure?.(r.ok?'missing_payload':futureLinkFailure(null,r.status));
    NET.fail++;
  }catch(e){
    if(options.signal?.aborted||['SESSION_CHANGED','READ_CANCELLED'].includes(e?.code))return null;
    options.onReadFailure?.(futureLinkFailure(e?.code,e?.http,e?.name==='AbortError'||e instanceof TypeError?'transport_error':'unverified_response'));
    if(e?.code!=='READ_COOLDOWN')NET.fail++;
    const family=String(targetUrl).startsWith('https://news.google.com/')?'뉴스':String(targetUrl).startsWith('https://query1.finance.yahoo.com/')?'Yahoo OHLCV':String(targetUrl).startsWith('https://m.stock.naver.com/api/stocks/theme')?'네이버 테마':'공개 시세';
    const safe=new Set(['AUTH_REQUIRED','RELAY_PUBLIC_URL_DENIED','RELAY_PUBLIC_FAILED','RELAY_RATE_LIMIT','RELAY_BUSY','READ_COOLDOWN','RELAY_UPSTREAM_NETWORK','RELAY_REDIRECT_DENIED','RELAY_GAS_ACCESS_REQUIRED','RELAY_TARGET_MISMATCH','RELAY_ACCESS_CLOSED']);
    const safeCode=safe.has(e?.code)?e.code:e?.name==='AbortError'?'TIMEOUT':'NETWORK_OR_RESPONSE',safeHttp=Number.isInteger(e?.http)&&e.http>=100&&e.http<=599?e.http:null;
    const upstream=Number.isInteger(e?.upstreamHttp)&&e.upstreamHttp>=100&&e.upstreamHttp<=599?e.upstreamHttp:null;
    NET.log.push(family+' · '+safeCode+(safeHttp?' · HTTP '+safeHttp:'')+(upstream?' · 원천 HTTP '+upstream:''));
    options.onReadError?.({code:safeCode,http:safeHttp,upstreamHttp:upstream,layer:['relay','gas','nh'].includes(e?.verifiedLayer)?e.verifiedLayer:null});
    if(NET.log.length>30)NET.log.shift();
    if(options.throwReadError===true)throw e;
  }finally{if(t!==null)clearTimeout(t)}
  return null;
}
// 미국 종목 1년 일봉을 원천에서 못 받아 중계가 저장해 둔 지난 본문을 준 경우. 같은 읽기를 나눠 쓴 화면도 알 수 있게 본문으로 견준다.
const SAVED_COPY=new Map();
function noteSavedCopy(url,text){
  if(!/\/v8\/finance\/chart\/[A-Z-]+\?interval=1d&range=1y$/.test(url))return;
  SAVED_COPY.delete(url);if(text===null)return;
  SAVED_COPY.set(url,text);if(SAVED_COPY.size>12)SAVED_COPY.delete(SAVED_COPY.keys().next().value);
}
const isSavedCopy=(url,text)=>typeof text==='string'&&SAVED_COPY.get(url)===text;
// Original relay receipt for a body reused after route departure; absent means just received.
const RECEIPT_AT=new WeakMap(),receiptAt=j=>{const at=j&&typeof j==='object'?RECEIPT_AT.get(j):undefined;return Number.isSafeInteger(at)&&at<=Date.now()?at:Date.now()};
// Confirmed regular-close references for fixed public indices (owner-approved
// IndexedDB scope). Only a provider observation at/after the local regular close
// of a weekday qualifies; early-close days are simply not stored.
const INDEX_CLOSE_SET=new Set(['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','^RUT','^NDX']);
const INDEX_CLOSE_LAST=new Map();
function indexCloseDay(symbol,observedAt,now=Date.now()){
  if(!INDEX_CLOSE_SET.has(symbol)||!Number.isSafeInteger(observedAt)||observedAt<=0||observedAt>now+60000)return null;
  const market=symbol==='^KS11'||symbol==='^KQ11'?'KR':'US',zone=market==='KR'?'Asia/Seoul':'America/New_York';
  const f=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(observedAt)).map(x=>[x.type,x.value]));
  const minute=Number(f.hour)*60+Number(f.minute),close=market==='KR'?930:960;
  if(['Sat','Sun'].includes(f.weekday)||minute<close||minute>=close+120)return null;
  return {market,tradingDay:f.year+'-'+f.month+'-'+f.day};
}
function rememberIndexClose(symbol,q,source,observedAt,receivedAt){
  try{
    const c=window.MYINVEST_TRANSPORT_CONFIG,store=window.MYInvestFinalPublicSeriesIdbV1;
    if(c?.devSession!==true||c.publicMarket!==true||window.DevelopmentSession?.getStatus?.()?.state!=='VERIFIED'||typeof store?.rememberIndexClose!=='function')return;
    const day=indexCloseDay(symbol,observedAt);if(!day||!q||!Number.isFinite(q.p)||q.p<=0)return;
    const prev=Number.isFinite(q.prev)&&q.prev>0?q.prev:null,mark=[day.tradingDay,observedAt,q.p,prev].join('|');
    if(INDEX_CLOSE_LAST.get(symbol)===mark)return;INDEX_CLOSE_LAST.set(symbol,mark);
    const now=Date.now();
    void store.rememberIndexClose({symbol,market:day.market,tradingDay:day.tradingDay,price:q.p,prev,observedAt,
      receivedAt:Math.max(observedAt,Math.min(receivedAt,now)),storedAt:now,source}).catch(()=>{});
  }catch{}
}
const naverObservedAt=o=>{const t=Date.parse(o?.localTradedAt??'');return Number.isSafeInteger(t)&&/[+-]\d{2}:?\d{2}$|Z$/.test(String(o.localTradedAt))&&!/^OPEN$/i.test(String(o?.marketStatus??''))?t:null};
// ---- 쉬는 시장의 지수 ----
// 휴장일(한국·미국 따로)에는 서버에 저장된 직전 거래일 마감본을 먼저 쓰고, 그것으로 채운 지수는 네이버·Yahoo에 묻지 않는다.
// 마감본이 없거나 직전 거래일 마감 값이 아니면 평소 길로 한 번 묻고, 그 답을 다음 거래일까지 쓴다(market-rest-v1.js).
const CLOSED_SNAPSHOT_WAIT_MS=3000;
const quoteUrl=s=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(s)+'?interval=1d&range=1d';
const NAVER_KR_INDEX=[['^KS11','KOSPI'],['^KQ11','KOSDAQ']],naverKrIndexUrl=c=>'https://polling.finance.naver.com/api/realtime/domestic/index/'+c;
const NAVER_US_INDEX={'.INX':'^GSPC','.IXIC':'^IXIC','.DJI':'^DJI','.SOX':'^SOX','.VIX':'^VIX'},naverUsIndexUrl=codes=>'https://stock.naver.com/api/polling/worldstock/index?reutersCodes='+codes.join(',');
function heldClose(id,rest){
  const e=rest.url.take(quoteUrl(id));if(!e)return null;
  let m;try{m=JSON.parse(e.text)?.chart?.result?.[0]?.meta}catch{}
  const prev=m?.chartPreviousClose??m?.previousClose,observedAt=Number.isFinite(m?.regularMarketTime)?m.regularMarketTime*1000:null;
  if(String(m?.symbol||'').toUpperCase()!==id.toUpperCase()||!Number.isFinite(m.regularMarketPrice)||m.regularMarketPrice<=0||!Number.isFinite(prev)||prev<=0||!closedDayOf(id,observedAt))return null;
  return {q:{p:m.regularMarketPrice,prev,observedAt},at:e.at};
}
async function fillClosedIndices(symbols,onQuote,live){
  const done=new Set(),rest=window.MYInvestMarketRestV1?.shared,token=LS('invest_session_token');if(!rest||!token)return done;
  if(!rest.state?.().loaded)await rest.ready;
  const take=()=>{for(const id of symbols){if(done.has(id)||!live()||token!==LS('invest_session_token'))continue;const v=heldClose(id,rest);if(!v)continue;
    Q[id]=v.q;SRC[id]='Y';QT[id]=v.at;rememberIndexClose(id,v.q,'Y',v.q.observedAt,v.at);done.add(id);if(typeof onQuote==='function')onQuote(id)}};
  take();
  // 마감본이 없어 네이버에 이미 물은 지수는 그 답이 있으므로 서버에 거듭 묻지 않는다.
  const left=symbols.filter(id=>!done.has(id)),us=Object.keys(NAVER_US_INDEX).filter(c=>left.includes(NAVER_US_INDEX[c]));
  const asked=new Set([...NAVER_KR_INDEX.filter(([,c])=>rest.url.held(naverKrIndexUrl(c))).map(([id])=>id),...(us.length&&rest.url.held(naverUsIndexUrl(us))?us.map(c=>NAVER_US_INDEX[c]):[])]);
  const join=window.MYInvestMarketSnapshotV1?.shared?.join;
  if(live()&&typeof join==='function'&&left.some(id=>!asked.has(id)&&!rest.url.held(quoteUrl(id)))){
    let timer;try{await Promise.race([join(),new Promise(r=>{timer=setTimeout(r,CLOSED_SNAPSHOT_WAIT_MS)})])}catch{}finally{clearTimeout(timer)}
    take();
  }
  return done;
}
// Bodies the relay served from its stored copy because the provider did not answer.
const STALE_BODY=new WeakSet();
async function getJSON(u,options={}){let at,stale=false;const x=await getTxt(u,{...options,onReceipt:v=>{at=v},onStale:()=>{stale=true}});try{const j=JSON.parse(x);if(j&&typeof j==='object'){if(at!==undefined)RECEIPT_AT.set(j,at);if(stale)STALE_BODY.add(j)}return j}catch(e){options.onReadFailure?.('malformed_response');return null}}

function openDg(){const relay=typeof DashboardTransport!=='undefined'&&DashboardTransport.isRelay();$('dgs').textContent='성공 '+NET.ok+'회 · 실패 '+NET.fail+'회'+(relay?' · 중계 연결':'');$('dgl').textContent=['NH 나무증권: '+NH_STATUS,'출처별 수신: '+srcSummary(Object.keys(Q)),'--- 통신 기록'].concat(NET.log.length?NET.log:['기록 없음']).join('\n');$('dgp').value=relay?window.MYINVEST_TRANSPORT_CONFIG.endpoint:MYP();$('dgp').readOnly=relay;const save=$('saveProxyBtn');if(save)save.disabled=relay;$('dg').classList.add('on')}
function closeDg(){$('dg').classList.remove('on')}
function saveProxy(){if(typeof DashboardTransport!=='undefined'&&DashboardTransport.isRelay())return;LS('invest_myproxy',$('dgp').value.trim());NET.ok=0;NET.fail=0;closeDg();refresh();loadNews();THM_AT=0;fetchTopThemes()}

const nnum=v=>{const n=parseFloat(String(v==null?'':v).replace(/[,+\s]/g,''));return isFinite(n)?n:null};
function nsgn(o,ch){if(ch==null)return ch;const c=(o&&(o.compareToPreviousPrice||o.fluctuationsType))||{},cd=String(c.code||''),tx=String(c.name||'')+String(c.text||'');
const dn=cd==='4'||cd==='5'||/FALL|하락|하한/.test(tx),up=cd==='1'||cd==='2'||/RIS|상승|상한/.test(tx);return dn?-Math.abs(ch):up?Math.abs(ch):ch}
function nq(o){if(!o)return null;const p=nnum(o.closePrice??o.calcPrice);if(p==null||p<=0)return null;const ch=nsgn(o,nnum(o.compareToPreviousClosePrice??o.fluctuations));return{p:p,prev:ch==null?null:p-ch}}
const narr=j=>Array.isArray(j)?j:j?(j.datas||j.result||j.data||j.items||Object.values(j).find(Array.isArray)||((j.closePrice||j.calcPrice)?[j]:[])):[];
let INV=null;const SRC={};
const FLOW_READ={token:undefined,receivedAt:null,attemptedAt:null,status:'not-run',pending:null};
function clearMarketFlow(){INV=null;Object.assign(FLOW_READ,{token:undefined,receivedAt:null,attemptedAt:null,status:'not-run',pending:null})}
function marketFlowState(){
  // 로그아웃 뒤 상태 조회가 빈 토큰(null)을 새 세션으로 기록하지 않게 '없음'은 undefined로 맞춘다.
  const token=LS('invest_session_token')||undefined;
  if(FLOW_READ.token!==token){INV=null;Object.assign(FLOW_READ,{token,receivedAt:null,attemptedAt:null,status:'not-run',pending:null})}
  const now=Date.now(),ttl=window.MYInvestDataFreshnessPolicyV1?.TTL_MS.indices||60000;
  const fresh=INV&&Number.isFinite(FLOW_READ.receivedAt)&&now>=FLOW_READ.receivedAt&&now-FLOW_READ.receivedAt<ttl;
  return {status:FLOW_READ.pending?.current()?'loading':INV?fresh&&FLOW_READ.status==='ready'?'ready':'stale':FLOW_READ.status,
    receivedAt:FLOW_READ.receivedAt,attemptedAt:FLOW_READ.attemptedAt};
}
async function readMarketFlow(read,current,force=false){
  const state=marketFlowState(),now=Date.now(),retryMs=window.MYInvestDataFreshnessPolicyV1?.TTL_MS.quotes||30000;
  if(FLOW_READ.pending?.current())return FLOW_READ.pending.promise;
  if(!force&&(state.status==='ready'||Number.isFinite(state.attemptedAt)&&now>=state.attemptedAt&&now-state.attemptedAt<retryMs))return;
  const job={current,promise:null};FLOW_READ.pending=job;
  job.promise=(async()=>{
    if(!current())return;const j=await read('https://stock.naver.com/api/securityFe/api/index/KOSPI/integration');
    if(!current()||FLOW_READ.pending!==job)return;
    FLOW_READ.attemptedAt=Date.now();const d=j?.dealTrendInfo;
    if(d&&[d.foreignValue,d.institutionalValue,d.personalValue].some(v=>nnum(v)!==null)){
      INV={f:d.foreignValue,i:d.institutionalValue,p:d.personalValue,d:d.bizdate};FLOW_READ.receivedAt=Date.now();FLOW_READ.status='ready';
    }else FLOW_READ.status='failed';
  })().catch(()=>{if(current()&&FLOW_READ.pending===job){FLOW_READ.attemptedAt=Date.now();FLOW_READ.status='failed'}})
    .finally(()=>{if(FLOW_READ.pending===job)FLOW_READ.pending=null});
  return job.promise;
}
// ----- 시세 출처 표시: N=네이버 · Y=Yahoo · D=다음 · H=NH(나무증권) · M=수동 -----
const QT={};   // 종목별 마지막 수신 시각
const SRC_NAME={N:'네이버',Y:'Yahoo',D:'다음',H:'NH 나무증권',W:'NH PLUG 실시간',F:'NH선물',K:'한국투자증권',C:'코스콤',I:'IBKR',X:'dxFeed',M:'수동'},SRC_SHORT={N:'네',Y:'Y',D:'다',H:'NH',W:'NH-WSS',F:'NH선물',K:'KIS',C:'코스콤',I:'IBKR',X:'dx',M:'수'};
let NH_STATUS='아직 연결 전';   // 나무증권 연동 상태 (🩺 진단에 표시)
const savedQuoteDates=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
const srcTag=(k,full)=>{const s=SRC[k],q=Q[k];if(!s||!q)return '';
  if(q.serverSaved===true&&Number.isSafeInteger(q.observedAt)&&q.observedAt>0&&q.observedAt<=8640000000000000)
    return full?(SRC_NAME[s]||s)+' · 저장자료 · '+savedQuoteDates.format(q.observedAt)+' KST'+(QT[k]?' · '+hms(new Date(QT[k])):''):'저장 '+(SRC_SHORT[s]||s);
  return full?(SRC_NAME[s]||s)+(q.note?' · '+q.note:'')+(QT[k]?' · '+hms(new Date(QT[k])):''):(SRC_SHORT[s]||s)};
const srcSummary=keys=>{const c={};keys.forEach(k=>{const s=SRC[k];if(Q[k]&&s)c[s]=(c[s]||0)+1});return Object.keys(c).map(s=>(SRC_NAME[s]||s)+' '+c[s]).join(' · ')||'수신 없음'};
const srcLine=t=>t?`<div class="mini" style="font-size:9px;margin-top:2px;opacity:.75">출처 ${t}</div>`:'';

// 조회처 관리자: 어떤 조회처가 빠르고 안정적인지 기록하고, 연속 실패한 조회처는 잠시 건너뛴다.
// 요청 자체는 그대로이며 관리자 모듈이 없으면 기존 순서(네이버→Yahoo)로 동작한다.
const SOURCES=()=>{try{return window.MYInvestSourceManagerV1?.shared||null}catch{return null}};
const SOURCE_WORLD=new Set(['^GSPC','^IXIC','^DJI','^SOX','^VIX']),SOURCE_MACRO=new Set(['KRW=X','DX-Y.NYB','^TNX','CL=F','BZ=F']);
const sourceKind=s=>isKR(s)?'krStock':s==='^KS11'||s==='^KQ11'?'krIndex':SOURCE_WORLD.has(s)?'worldIndex':SOURCE_MACRO.has(s)?'macro':null;
const SOURCE_NOT_PROVIDER=new Set(['AUTH_REQUIRED','RELAY_PUBLIC_URL_DENIED','RELAY_RATE_LIMIT','RELAY_BUSY','READ_COOLDOWN','RELAY_GAS_ACCESS_REQUIRED','RELAY_TARGET_MISMATCH','RELAY_ACCESS_CLOSED']);
function sourceProbe(){
  const t0=Date.now();let code=null,stage=null;
  return {opts:{onReadError:e=>{code=e?.code||null},onReadFailure:v=>{stage=v}},stage:()=>stage,
    done(kind,provider,ok,current){const m=SOURCES();if(!m||!kind||!current())return;
      let reason;if(!ok){if(code)reason=SOURCE_NOT_PROVIDER.has(code)?'busy':code==='TIMEOUT'?'timeout':'network';
        else if(stage==='unverified_response')return;else reason=stage==='malformed_response'?'format':stage?'empty':'invalid'}
      try{m.record(kind,provider,{ok,ms:Date.now()-t0,reason})}catch{}}};
}
// NH 국내 종목 현재가(조회 전용, 개발 중계의 소유자 계좌 읽기가 켜진 세션만). 전일대비가 있어야 표시한다.
const nhStockReady=()=>{try{const c=window.MYINVEST_TRANSPORT_CONFIG;return c?.devSession===true&&c?.persistentRelay===true&&c?.accountReads===true&&
  LS('invest_is_admin')==='true'&&LS('invest_password_change')!==true&&typeof extPost==='function'}catch{return false}};
async function fillNhStocks(list,fr,onQuote,current){
  const codes=[...new Set(list.filter(isKR))];let n=0;
  for(let i=0;i<codes.length&&current();i+=40){
    const batch=codes.slice(i,i+40),t0=Date.now();let data=null,code=null;
    try{data=await extPost('nhExternalQuotes',{codes:batch})}catch(e){code=String(e?.diagnostic?.code||e?.code||'')}
    if(!current())return n;
    let got=0,late=0;
    for(const c of batch){const q=data?.prices?.[c],p=Number(q?.price),d=Number(q?.diff);
      if(fr.has(c)){late++;continue}
      if(!(p>0)||!Number.isFinite(d)||p-d<=0||data?.errors?.[c])continue;
      Q[c]={p,prev:p-d};SRC[c]='H';QT[c]=Date.now();fr.add(c);got++;n++;if(typeof onQuote==='function')onQuote(c)}
    // 넘겨받은 종목을 네이버가 먼저 채웠으면 NH 성패로 치지 않는다.
    const m=late===batch.length?null:SOURCES();if(m)try{m.record('krStock','NH',{ok:got>0,ms:Date.now()-t0,
      reason:got?undefined:code?(SOURCE_NOT_PROVIDER.has(code)||/RELAY_SCOPE|STORE_|ACCESS/.test(code)?'busy':/TIMEOUT/.test(code)?'timeout':'network'):data?'invalid':'empty'})}catch{}
  }
  return n;
}
// 다음 국내 종목 현재가(공개 읽기, 종목당 1요청). 중계가 주소를 아직 허용하지 않으면 이 탭에서는 끈다.
let DAUM_STOCK_OFF=false;
const daumKst=(d,t)=>{if(!/^\d{8}$/.test(d||'')||!/^\d{6}$/.test(t||''))return null;const v=Date.parse(d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6)+'T'+t.slice(0,2)+':'+t.slice(2,4)+':'+t.slice(4)+'+09:00');return Number.isSafeInteger(v)?v:null};
async function fillDaumStocks(list,fr,onQuote,current,signal){
  const codes=[...new Set(list.filter(isKR))].slice(0,20);let n=0,i=0;
  if(DAUM_STOCK_OFF||!codes.length)return 0;
  await Promise.all([0,1].map(async()=>{
    while(i<codes.length&&current()&&!DAUM_STOCK_OFF){
      const c=codes[i++];if(fr.has(c))continue;const p=sourceProbe();let denied=false;
      const j=await getJSON('https://finance.daum.net/api/quotes/A'+c,{...(signal?{signal,marketCore:true}:{}),onReadFailure:p.opts.onReadFailure,onReadError:e=>{if(e?.code==='RELAY_PUBLIC_URL_DENIED')denied=true;p.opts.onReadError(e)}});
      if(denied){DAUM_STOCK_OFF=true;return}
      if(!current())return;
      const price=Number(j?.regularTradePrice)>0?Number(j.regularTradePrice):Number(j?.tradePrice),prev=Number(j?.prevClosingPrice);
      const ok=j?.symbolCode==='A'+c&&price>0&&prev>0;
      p.done('krStock','D',ok,current);
      if(!ok||fr.has(c))continue;
      Q[c]={p:price,prev,observedAt:daumKst(String(j.tradeDate||''),String(j.tradeTime||''))};SRC[c]='D';QT[c]=receiptAt(j);fr.add(c);n++;if(typeof onQuote==='function')onQuote(c);
    }
  }));
  return n;
}
// 국내 종목 탄력 분산: 네이버 종목 묶음(20종목)은 탭 전체에서 동시에 NAVER_KR.slots건까지만 보낸다.
// 같은 종목을 이미 다른 칸이 요청 중이면 그 결과를 함께 쓰고, 묶음이 늦거나(자리 대기 포함) 응답이 없으면
// 남은 종목을 쉬고 있는 다른 조회처(NH·다음)로 바로 넘긴다. 먼저 온 값을 쓰고 늦게 온 값은 버린다.
const NAVER_KR={slots:4,running:0,queue:[],inflight:new Map()};
const DISPATCH={joined:0,hedged:0,queued:0,peak:0,to:{}};
function naverSlot(fn){
  return new Promise((resolve,reject)=>{
    const run=()=>{NAVER_KR.running++;DISPATCH.peak=Math.max(DISPATCH.peak,NAVER_KR.running);
      Promise.resolve().then(fn).then(resolve,reject).finally(()=>{NAVER_KR.running--;const next=NAVER_KR.queue.shift();if(next)next()})};
    if(NAVER_KR.running<NAVER_KR.slots)run();else{DISPATCH.queued++;NAVER_KR.queue.push(run)}
  });
}
// 넘기기 기준 시간: 네이버 국내 종목 응답 중앙값의 2배(0.7~2.5초), 측정 전이면 1.5초.
function hedgeDelay(){
  let med=null;try{med=SOURCES()?.snapshot()?.find(k=>k.kind==='krStock')?.providers?.find(x=>x.provider==='N')?.medianMs??null}catch{}
  return Number.isFinite(med)?Math.min(2500,Math.max(700,med*2)):1500;
}
try{window.MYInvestQuoteDispatchV1=Object.freeze({stats:()=>({...DISPATCH,to:{...DISPATCH.to},slots:NAVER_KR.slots,running:NAVER_KR.running,waiting:NAVER_KR.queue.length})})}catch{}
async function fillNaver(want,fr,onQuote=null,{includeFlow=true,forceFlow=false,signal,isCurrent,skipped,hedge}={}){
  const scope=publicReadScope(isCurrent),current=()=>scope()&&!signal?.aborted,W=new Set(want),T=[];let n=0;
  // A display lease can outlive this refresh owner but not its route or login.
  const displayCurrent=publicReadScope();
  const read=(url,extra)=>signal?getJSON(url,{signal,marketCore:true,...extra}):getJSON(url,extra);
  // Only an explicitly enabled, already running saved read may get a short
  // head start. Missing, disabled or incompatible data keeps the legacy route.
  if(includeFlow)T.push(readMarketFlow(read,current,forceFlow));
  let headStart;try{headStart=window.MYInvestMarketSavedPanelV1?.waitForNativeQuotes?.(want);}catch{}
  if(headStart)try{await headStart;}catch{}
  if(!current()){await Promise.allSettled(T);return n;}
  for(const k of want){if(!W.has(k)||!current())continue;let used=false;
    try{used=(window.MYInvestMarketSavedPanelV1?.useNativeQuote??window.MYInvestMarketSavedPanelV1?.useNativeIndex)?.(k,v=>{
      if(!current()||!v?.quote||!Number.isFinite(v.quote.p)||v.quote.p<=0||!Number.isFinite(v.quote.prev)||v.quote.prev<=0||!['N','Y'].includes(v.source)||!Number.isSafeInteger(v.receivedAt)||!Number.isSafeInteger(v.until)||v.until<=Date.now()||(Number.isFinite(Q[k]?.observedAt)?Q[k].observedAt>v.quote.observedAt:Q[k]&&Number.isFinite(QT[k])&&QT[k]>v.receivedAt))return null;
      const record={...v.quote,serverSaved:true};Q[k]=record;SRC[k]=v.source;QT[k]=v.receivedAt;
      return ()=>{if(Q[k]!==record)return;delete Q[k];delete SRC[k];delete QT[k];if(displayCurrent()){try{renderCards();window.dispatchEvent?.(new Event('myinvest:market-lane'));}catch{}}};
    })===true;}catch{}
    if(used){W.delete(k);fr.add(k);n++;if(typeof onQuote==='function')onQuote(k)}
  }
  const t0=Date.now();
  const put=(k,o,j)=>{const q=nq(o);if(current()&&q&&W.has(k)&&!fr.has(k)){const seen=naverObservedAt(o);if(closedDayOf(k,seen))q.observedAt=seen;Q[k]=q;SRC[k]='N';QT[k]=receiptAt(j);rememberIndexClose(k,q,'N',naverObservedAt(o),QT[k]);fr.add(k);n++;if(typeof onQuote==='function')onQuote(k);return 1}return 0};
  // 관리자가 네이버보다 다른 조회처를 먼저 쓰라고 하면(연속 실패·낮은 점수) 이번엔 넘긴다. 호출자가 넘긴 목록을 받을 때만.
  const sm=skipped instanceof Set?SOURCES():null;
  if(sm)for(const k of [...W]){const kind=sourceKind(k);let pass=false;try{pass=!!kind&&sm.skip(kind,'N')}catch{}if(pass){W.delete(k);skipped.add(k)}}
  const track=(kind,url,handle)=>{const p=sourceProbe();return read(url,p.opts).then(j=>{let got=0;try{got=j?handle(j):0}finally{p.done(kind,'N',got>0,current)}})};
  const sum=a=>a.reduce((x,y)=>x+y,0);
  NAVER_KR_INDEX.forEach(([k,c])=>{if(W.has(k))T.push(track('krIndex',naverKrIndexUrl(c),j=>put(k,narr(j)[0],j)))});
  const wi=NAVER_US_INDEX,wk=Object.keys(wi).filter(c=>W.has(wi[c]));
  if(wk.length)T.push(track('worldIndex',naverUsIndexUrl(wk),j=>sum(narr(j).map(o=>{const rc=o?.reutersCode??o?.symbolCode;return Object.hasOwn(wi,rc)?put(wi[rc],o,j):0}))));
  [['majors/rpc',{FX_USDKRW:'KRW=X','.DXY':'DX-Y.NYB'}],['majors/bond',{'US10YT=RR':'^TNX'}],['energy',{CLcv1:'CL=F',LCOcv1:'BZ=F'}]].forEach(([ep,m])=>{
  if(Object.values(m).some(k=>W.has(k)))T.push(track('macro','https://stock.naver.com/api/securityService/marketindex/'+ep,j=>sum(narr(j).map(o=>{const k=m[o.reutersCode];return k?put(k,o,j):0}))))});
  const kr=[...W].filter(isKR),mine=[],hedges=[];
  // 다른 칸이 이미 요청 중인 종목은 같은 결과를 함께 쓴다(중복 요청 없음).
  for(const c of kr){const job=NAVER_KR.inflight.get(c);if(!job){mine.push(c);continue}
    DISPATCH.joined++;T.push(job.then(()=>{if(current()&&W.has(c)&&!fr.has(c)&&Q[c]&&SRC[c]==='N'&&QT[c]>=t0){fr.add(c);n++;if(typeof onQuote==='function')onQuote(c)}}))}
  const wait=typeof hedge==='function'?hedgeDelay():0;
  for(let i=0;i<mine.length;i+=20){const g=mine.slice(i,i+20);let release;const done=new Promise(r=>{release=r});
    g.forEach(c=>NAVER_KR.inflight.set(c,done));
    const timer=wait?setTimeout(()=>{const rest=g.filter(c=>W.has(c)&&!fr.has(c));if(rest.length&&current()){hedges.push(Promise.resolve().then(()=>hedge(rest)).catch(()=>0))}},wait):null;
    // 자리를 기다리는 사이 다른 조회처가 채운 종목은 빼고 보낸다(모두 채워졌으면 보내지 않음).
    T.push(naverSlot(()=>{const rest=g.filter(c=>!fr.has(c));if(!current()||!rest.length)return null;
      return track('krStock','https://polling.finance.naver.com/api/realtime/domestic/stock/'+rest.join(','),j=>{const a=narr(j);return sum(rest.map(c=>put(c,a.find(d=>(d?.itemCode??d?.stockCode??d?.symbolCode)===c),j)))})})
      .finally(()=>{clearTimeout(timer);g.forEach(c=>{if(NAVER_KR.inflight.get(c)===done)NAVER_KR.inflight.delete(c)});release()}))}
  await Promise.all(T.map(t=>t.catch(e=>{})));
  if(hedges.length)await Promise.all(hedges);
  return n;
}

async function quote(s,signal,report,probe){
  let failure;
  const base=report?{signal,marketCore:true,onReadFailure:stage=>{failure=stage}}:signal?{signal,marketCore:true}:undefined;
  const j=await getJSON(quoteUrl(s),
    probe?{...(base||{}),onReadError:probe.opts.onReadError,onReadFailure:stage=>{failure=stage;probe.opts.onReadFailure(stage)}}:base);
  const m=j&&j.chart&&j.chart.result&&j.chart.result[0]&&j.chart.result[0].meta;
  if(!m){report?.(failure||(j?'missing_payload':'unverified_response'));return null;}
  if(String(m.symbol||'').toUpperCase()!==s.toUpperCase()){report?.('identity_mismatch');return null;}
  if(!Number.isFinite(m.regularMarketPrice)||m.regularMarketPrice<=0){report?.('invalid_quote');return null;}
  report?.('validated');
  return{...(STALE_BODY.has(j)?{stale:true}:{}),p:m.regularMarketPrice,prev:m.chartPreviousClose!=null?m.chartPreviousClose:m.previousClose,observedAt:Number.isFinite(m.regularMarketTime)?m.regularMarketTime*1000:null,receivedAt:receiptAt(j)};
}
const KY={};
async function quoteKR(c,signal,current=()=>true,probe){for(const x of['.KS','.KQ']){if(signal?.aborted||!current())return null;const q=await quote(c+x,signal,undefined,probe);if(signal?.aborted||!current())return null;if(q){KY[c]=c+x;return q}}return null}

// 미국 개별 종목의 예비 조회처: 관리자 순서(기본 Yahoo → 네이버 → NH)대로, 앞에서 못 받은 종목만 다음으로 넘긴다.
// 지수·환율·선물은 여기에 들어오지 않는다. 중계가 네이버 주소를 아직 허용하지 않으면 이 탭에서는 끈다.
let NAVER_US_OFF=false;
const NH_US_BATCH=5,NH_US_MAX=20,NH_US_MISSING=/^(?:RELAY_SCOPE_BLOCKED|GAS_REJECTED|NH_US_DISABLED|NH_US_OWNER_ONLY)$/;
let NH_US_OFF=false;
const usStock=s=>!isKR(s)&&window.MYInvestUsQuoteV1?.isUs(s)===true;
const usOrder=kind=>{let o=null;try{o=SOURCES()?.order(kind)}catch{}return Array.isArray(o)&&o.length?o:['Y','N','NH']};
// 후보 코드(거래소 표기)를 차례로 물어 종목이 맞는 답만 쓴다. 표기가 달라 못 찾은 것은 조회처 실패로 여러 번 세지 않는다.
async function readNaverUs(kind,symbol,url,parse,signal,current){
  const U=window.MYInvestUsQuoteV1;if(!U||NAVER_US_OFF||window.MYINVEST_TRANSPORT_CONFIG?.publicMarket!==true)return null;
  let row=null;try{await window.InstrumentNames?.load?.();row=window.InstrumentNames?.lookup?.(symbol)||null}catch{}
  const p=sourceProbe();
  for(const x of U.targets(symbol,row)){
    if(!current()||signal?.aborted)return null;
    let denied=false;
    const j=await getJSON(url(x),{...(signal?{signal,marketCore:true}:{}),onReadFailure:p.opts.onReadFailure,onReadError:e=>{if(e?.code==='RELAY_PUBLIC_URL_DENIED')denied=true;p.opts.onReadError(e)}});
    if(denied){NAVER_US_OFF=true;return null}
    if(!current()||signal?.aborted)return null;
    const v=j&&!STALE_BODY.has(j)?parse(j):null;
    if(v){U.remember(symbol,x);p.done(kind,'N',true,current);return {value:v,receivedAt:receiptAt(j)}}
  }
  p.done(kind,'N',false,current);return null;
}
function putUs(c,q,source,receivedAt,onQuote){
  const last=Q[c]?.observedAt;
  if(Number.isFinite(last)&&(Number.isFinite(q.observedAt)?q.observedAt<last:!(Date.now()-last>600000)))return false;
  Q[c]=q;SRC[c]=source;QT[c]=receivedAt;if(typeof onQuote==='function')onQuote(c);return true;
}
async function fillNhUs(list,onQuote,current){
  const done=new Set(),U=window.MYInvestUsQuoteV1,codes=list.slice(0,NH_US_MAX);if(!U||NH_US_OFF||!nhStockReady())return done;
  for(let i=0;i<codes.length&&current();i+=NH_US_BATCH){
    const batch=codes.slice(i,i+NH_US_BATCH),t0=Date.now();let data=null,code=null;
    try{data=await extPost('nhUsQuotes',{codes:batch})}catch(e){code=String(e?.diagnostic?.code||e?.code||'NETWORK')}
    if(!current())return done;
    // 중계나 TEST GAS에 아직 없는 기능이면 조회처 실패로 세지 않고 이 탭에서는 끈다.
    if(code&&NH_US_MISSING.test(code)){NH_US_OFF=true;return done}
    let got=0;for(const c of batch){const q=U.nhQuote(data,c);if(!q)continue;got++;done.add(c);putUs(c,q,'H',Date.now(),onQuote)}
    try{SOURCES()?.record('usStock','NH',{ok:got>0,ms:Date.now()-t0,reason:got?undefined:code?(SOURCE_NOT_PROVIDER.has(code)?'busy':/TIMEOUT/.test(code)?'timeout':'network'):'invalid'})}catch{}
  }
  return done;
}
async function fillUsStocks(list,onQuote,schedule,signal,scope){
  const current=()=>scope()&&!signal?.aborted,order=usOrder('usStock'),nhFirst=order[0]==='NH',saved=new Map();
  let left=[...new Set(list)];
  if(nhFirst){const got=await fillNhUs(left,onQuote,current);left=left.filter(c=>!got.has(c))}
  const missed=[];let i=0;
  await Promise.all(Array.from({length:4},async()=>{
    while(i<left.length){
      if(!current())return;const c=left[i++];
      const ok=await schedule(async()=>{
        for(const from of order){
          if(!current())return true;
          if(from==='Y'){
            const p=sourceProbe(),q=await quote(c,signal,undefined,p);if(!current())return true;
            if(q?.stale){const {receivedAt,stale,...v}=q;saved.set(c,{v:{...v,note:'지난 시세'},receivedAt});try{SOURCES()?.record('usStock','Y',{ok:false,ms:SOURCE_STALE_MS,reason:'network'})}catch{}continue}
            p.done('usStock','Y',!!q,current);if(!q)continue;
            const {receivedAt,...v}=q;putUs(c,v,'Y',Number.isSafeInteger(receivedAt)?receivedAt:Date.now(),onQuote);return true;
          }
          if(from==='N'){
            const r=await readNaverUs('usStock',c,x=>window.MYInvestUsQuoteV1.naverQuoteUrl(x),j=>window.MYInvestUsQuoteV1.naverQuote(j,c),signal,current);
            if(!current())return true;if(!r)continue;putUs(c,r.value,'N',r.receivedAt,onQuote);return true;
          }
        }
        return false;
      });
      if(!ok)missed.push(c);
    }
  }));
  if(!current()||!missed.length)return;
  const got=!nhFirst&&order.includes('NH')?await fillNhUs(missed,onQuote,current):new Set();
  if(!current())return;
  // 어디서도 새 값을 못 받으면 중계가 보관한 지난 값을 '지난 시세'로 표시해 쓴다.
  for(const c of missed){if(got.has(c))continue;const s=saved.get(c);
    if(!(s&&putUs(c,s.v,'Y',Number.isSafeInteger(s.receivedAt)?s.receivedAt:Date.now(),onQuote))&&Q[c])Q[c].refreshFailed=true}
}
const SOURCE_STALE_MS=9000;
// 미국 종목 일봉 예비(차트 표시 전용): Yahoo가 못 준 뒤에만 불린다. 전략·지표 계산에는 쓰지 않는다.
async function usDailyFallback(symbol,signal,current=()=>true){
  if(!usStock(symbol))return null;const U=window.MYInvestUsQuoteV1;
  for(const from of usOrder('usDaily')){
    if(!current()||signal?.aborted)return null;
    if(from==='N'){const r=await readNaverUs('usDaily',symbol,x=>U.naverDailyUrl(x),j=>U.naverDaily(j),signal,current);if(r)return {rows:r.value,name:'네이버'}}
    if(from==='NH'&&!NH_US_OFF&&nhStockReady()){
      const t0=Date.now();let data=null,code=null;try{data=await extPost('nhUsDaily',{codes:[symbol],days:260})}catch(e){code=String(e?.diagnostic?.code||e?.code||'NETWORK')}
      if(!current()||signal?.aborted)return null;const rows=U.nhDaily(data,symbol);
      if(code&&NH_US_MISSING.test(code))NH_US_OFF=true;else try{SOURCES()?.record('usDaily','NH',{ok:!!rows,ms:Date.now()-t0,reason:rows?undefined:code?(SOURCE_NOT_PROVIDER.has(code)?'busy':/TIMEOUT/.test(code)?'timeout':'network'):'invalid'})}catch{}
      if(rows)return {rows,name:'NH'};
    }
  }
  return null;
}

async function fillQuotes(all,onQuote=null,schedule=fn=>fn(),signal,isCurrent){
  const current=publicReadScope(isCurrent),us=all.filter(usStock),list=us.length?all.filter(c=>!usStock(c)):all;
  await Promise.all([us.length?fillUsStocks(us,onQuote,schedule,signal,current):null,fillYahoo(list,onQuote,schedule,signal,current)]);
}
async function fillYahoo(list,onQuote,schedule,signal,current){
  let i=0;
  await Promise.all(Array.from({length:4},async()=>{
    while(i<list.length){
      if(!current()||signal?.aborted)return;
      const c=list[i++];
      const kind=sourceKind(c);
      const q=await schedule(async()=>{if(!current()||signal?.aborted)return null;const probe=kind&&SOURCES()?sourceProbe():undefined;
        const v=await (isKR(c)?quoteKR(c,signal,current,probe):quote(c,signal,outcome=>{if(c.endsWith('=F')&&current()&&!signal?.aborted)traceFuture('yahoo',c,outcome)},probe));
        probe?.done(kind,'Y',!!v,()=>current()&&!signal?.aborted);return v});
      if(!current()||signal?.aborted)return;
      if(q){
        const last=Q[c]?.observedAt;
        if(Number.isFinite(last)&&Number.isFinite(q.observedAt)&&q.observedAt<last){if(c.endsWith('=F'))traceFuture('yahoo',c,'older_observation');continue;}
        const {receivedAt,...value}=q;Q[c]=value;SRC[c]='Y';QT[c]=Number.isSafeInteger(receivedAt)?receivedAt:Date.now();rememberIndexClose(c,value,'Y',value.observedAt,QT[c]);if(c.endsWith('=F'))traceFuture('yahoo',c,'applied_memory');if(typeof onQuote==='function')onQuote(c);
      }else if(Q[c])Q[c].refreshFailed=true;
    }
  }));
}

// Await each source group independently: a stalled Naver equity read must
// not block the existing Yahoo FX/global-futures fallback. Keep the same
// four-slot cap for all Yahoo fallbacks combined.
const quoteLane=s=>s?.endsWith('=X')||s==='DX-Y.NYB'?'fx':s?.endsWith('=F')?'futures':/^(?:\^KS11|\^KQ11|[0-9][0-9A-Z]{5}(?:\.(?:KS|KQ))?)$/.test(s)?'krEquity':'equity';
async function refreshPublicQuoteLanes(want,onQuote,{includeFlow=true,forceFlow=false,signal,isCurrent,homeRegion,onPriorityStarted,restoreFinal}={}){
 const groups={equity:[],krEquity:[],fx:[],futures:[]};
 for(const symbol of want)groups[quoteLane(symbol)].push(symbol);
 const current=publicReadScope(isCurrent),queue=[];let running=0;
 const pump=()=>{
  while(running<4&&queue.length){
   const {fn,resolve,reject}=queue.shift();running++;
   Promise.resolve().then(fn).then(resolve,reject).finally(()=>{running--;pump()});
  }
 };
 const schedule=fn=>new Promise((resolve,reject)=>{queue.push({fn,resolve,reject});pump()});
 const kr=[groups.krEquity,includeFlow],world=[groups.equity,false],fx=[groups.fx,false],futures=[groups.futures,false];
 // Home submits its displayed market and FX before the supporting market.
 // Same requests, same adapters and queue; the global market order is unchanged.
 const tasks=homeRegion==='KR'?[kr,fx,world,futures]:homeRegion==='US'?[world,fx,kr,futures]:[kr,world,fx,futures];
 const fetchGroup=async(symbols,flow)=>{
  if(!current()||signal?.aborted||!symbols.length&&!flow)return;
  const found=new Set(),skipped=new Set(),got=new Set();
  const live0=()=>current()&&!signal?.aborted,add0=k=>{got.add(k);if(typeof onQuote==='function')onQuote(k)};
  // 쉬는 시장의 지수는 서버 마감본으로 먼저 채우고, 못 채운 것만 아래 조회처에 묻는다. 거래일에는 건너뛴다.
  const closed=symbols.filter(s=>window.MYInvestMarketRestV1?.resting?.(s)===true);
  if(closed.length){
   // 서버 답을 기다리는 것은 쉬는 지수뿐이다. 함께 묶인 종목·변동성 지수·수급은 먼저 묻는다.
   const others=symbols.filter(s=>!closed.includes(s));
   if(others.length||flow)return Promise.all([fetchGroup(others,flow),fetchGroup(closed,false)]);
   const done=await fillClosedIndices(closed,onQuote,live0).catch(()=>new Set());
   symbols=symbols.filter(s=>!done.has(s));
   if(!live0()||!symbols.length&&!flow)return;
  }
  // 네이버 묶음이 늦을 때 넘길 곳: 관리자 순서의 NH·다음 중 지금 쓸 수 있고 쉬는 중이 아닌 곳을 번갈아.
  let turn=0;
  const hedge=codes=>{let order=['NH','D'];try{const o=SOURCES()?.order('krStock');if(o)order=o.filter(x=>x==='NH'||x==='D')}catch{}
    const ok=order.filter(x=>(x==='NH'?nhStockReady():window.MYINVEST_TRANSPORT_CONFIG?.publicMarket===true&&!DAUM_STOCK_OFF)&&!(()=>{try{return SOURCES()?.skip('krStock',x)}catch{return false}})());
    if(!ok.length)return 0;const to=ok[turn++%ok.length];DISPATCH.hedged+=codes.length;DISPATCH.to[to]=(DISPATCH.to[to]||0)+codes.length;
    return to==='NH'?fillNhStocks(codes,found,add0,live0):fillDaumStocks(codes,found,add0,live0,signal)};
  await fillNaver(symbols,found,onQuote,{includeFlow:flow,forceFlow,signal,isCurrent:current,skipped,hedge});
  // 네이버 다음 단계: 관리자의 국내 종목 순서(NH·다음·Yahoo)대로, 앞 단계가 못 받은 것만 넘긴다.
  // 국내 종목이 아닌 기호는 Yahoo 단계에서 함께 처리한다.
  const live=()=>current()&&!signal?.aborted,add=k=>{got.add(k);if(typeof onQuote==='function')onQuote(k)};
  const left=()=>symbols.filter(s=>!found.has(s)&&!got.has(s)),krLeft=()=>left().filter(isKR);
  let stages=['NH','D','Y'];try{const o=SOURCES()?.order('krStock');if(o)stages=o.filter(x=>x!=='N')}catch{}
  if(!stages.includes('Y'))stages.push('Y');
  for(const stage of stages){
    if(!live())break;
    if(stage==='Y')await fillQuotes(left(),add,schedule,signal,current);
    else if(!krLeft().length)continue;
    else if(stage==='NH'&&nhStockReady())await fillNhStocks(krLeft(),found,add,live);
    else if(stage==='D'&&window.MYINVEST_TRANSPORT_CONFIG?.publicMarket===true)await fillDaumStocks(krLeft(),found,add,live,signal);
  }
  // 쉬게 한 네이버는 다른 조회처가 모두 못 받았을 때만 마지막으로 다시 시도한다.
  const back=[...skipped].filter(s=>!got.has(s));
  if(back.length&&current()&&!signal?.aborted)await fillNaver(back,found,onQuote,{includeFlow:false,signal,isCurrent:current});
 };
 const start=([symbols,flow])=>{
  if(!restoreFinal)return fetchGroup(symbols,flow);
  const isOfficial=id=>id==='^KS11'||id==='^KQ11';
  const candidates=symbols.filter(isOfficial);
  if(!candidates.length)return fetchGroup(symbols,flow);
  // The authenticated official close read is relevant to these two indices
  // only. A slow archive must not make other domestic symbols wait.
  return Promise.all([fetchGroup(symbols.filter(id=>!isOfficial(id)),flow),
   Promise.resolve().then(()=>restoreFinal(candidates)).catch(()=>candidates).then(ids=>fetchGroup(ids,false))]);
 };
 const launched=[];
 tasks.forEach((task,i)=>{
  if(task[0].length||task[1])launched.push(start(task));
  if(i===0)onPriorityStarted?.();
 });
 const states=await Promise.allSettled(launched);
 if(states.length&&states.every(x=>x.status==='rejected'))throw Error('PUBLIC_MARKET_LANES_UNAVAILABLE');
}

const HOME_MARKET_READ_BUDGET_MS=12000;
// 쉬는 시장의 값이 직전 거래일 마감 값이면 그 날짜, 아니면 null.
const closedDayOf=(id,observedAt)=>window.MYInvestMarketRestV1?.closeOf?.(id,observedAt)??null;
// 이미 직전 거래일 마감 자료로 채운 것인지(날짜가 확인된 지수, 또는 휴장일에 받아 둔 국내 지수 선물).
const closedQuote=id=>{const q=Q[id];return !!q&&Number.isFinite(q.p)&&q.p>0&&(!!closedDayOf(id,q.observedAt)||q.closedCopy===true&&window.MYInvestMarketRestV1?.resting?.(id)===true)};
const DEV_GLOBAL_READ_BUDGET_MS=25000;
let MK_BUSY=false, marketRefreshOwner=null;
async function refreshMarket(requested=[],{resumeOnly=false,homeOnly=false,homeRegion,force=false,isCurrent}={}){   // '시장 종합' 카드(지수·선물·수급)만 갱신
  const scoped=publicReadScope(isCurrent);
  if(!scoped()||marketRefreshOwner?.current())return;
  const owner={current:()=>marketRefreshOwner===owner&&scoped()};
  marketRefreshOwner=owner;MK_BUSY=true;
  const current=owner.current,btn=$('mkBtn'),st=$('mkSt');
  const devGlobal=!homeOnly&&!resumeOnly&&window.MYINVEST_TRANSPORT_CONFIG?.devSession===true&&
    window.MYINVEST_TRANSPORT_CONFIG?.persistentRelay===true&&window.location?.hash==='#/market';
  const gate=(homeOnly||devGlobal)&&typeof AbortController==='function'?new AbortController():null;
  let budget=null,quotaDeferred=false;
  function releaseHomeBudget(){
    if(budget!==null){clearTimeout(budget);budget=null}
    if(gate){window.removeEventListener?.('myinvest:read-cooldown',cooldownStop);window.removeEventListener?.('myinvest:cancel-reads',stop)}
  }
  const stopped=Symbol('market-foreground-stopped');
  const stopSignal=gate?new Promise(resolve=>gate.signal.addEventListener('abort',()=>resolve(stopped),{once:true})):null;
  const bounded=promise=>stopSignal?Promise.race([promise,stopSignal]):promise;
  const partial=()=>({dataState:'degraded'});
  function stop(){releaseHomeBudget();gate?.abort()}
  function cooldownStop(event){
    if(homeOnly){
      // Preserve the relay deadline; let the existing shell schedule its one bounded retry.
      if(current()&&typeof window.dispatchEvent==='function')window.dispatchEvent(new Event('myinvest:public-read-deferred'));
      stop();return;
    }
    if(devGlobal&&event?.http===429){
      quotaDeferred=true;
      // A quota response defers this attempt and requests exactly one later
      // refresh. A transient 503 must finish the existing bounded retry loop.
      if(current()&&typeof window.dispatchEvent==='function')window.dispatchEvent(new Event('myinvest:public-read-deferred'));
      stop();
    }
  }
  if(gate){
    budget=setTimeout(()=>{
      if(devGlobal&&current())window.DevelopmentDiagnostics?.note?.({source:'read',code:'READ_TIMEOUT',layer:'browser',scope:'public'});
      stop();
    },devGlobal?DEV_GLOBAL_READ_BUDGET_MS:HOME_MARKET_READ_BUDGET_MS);
    window.addEventListener?.('myinvest:read-cooldown',cooldownStop);
    window.addEventListener?.('myinvest:cancel-reads',stop);
  }
  if(btn){btn.disabled=true;btn.textContent='갱신 중...'}
  try{
    const extra=Array.isArray(requested)?requested.filter(s=>typeof s==='string'&&/^[A-Za-z0-9^=.-]{1,32}$/.test(s)&&!['k3','k4','TICK'].includes(s)).slice(0,24):[];
    const list=resumeOnly||homeOnly?[]:CFG[sess()],want=[...new Set([...list.filter(x=>x.y).map(x=>x.y),...extra])];
    const now=Date.now(),policy=window.MYInvestDataFreshnessPolicyV1;
    const usable=id=>Number.isFinite(Q[id]?.p)&&Q[id].p>0&&Q[id].refreshFailed!==true&&Q[id].stale!==true;
    const ttl=id=>policy?.marketQuoteTtl(id)??0;
    // Each equity venue has its own calendar. Unknown coverage keeps the old
    // TTL behavior; a local date or an index-shaped name is not finality proof.
    const krState=window.MyInvestKrxSavedClosePanel?.sessionState?.(now)??'unknown';
    const usClosed=!!window.MYInvestSectorClosedPreviewV1?.session?.('US',now);
    const decisions=new Map();
    const quoteRequest=id=>{
      if(decisions.has(id))return decisions.get(id);
      // 쉬는 시장의 직전 거래일 마감 값은 다음 거래일까지 바뀌지 않는다.
      if(!force&&closedQuote(id)){decisions.set(id,'defer');return 'defer'}
      const lane=quoteLane(id);
      const ownVenue=lane==='fx'||lane==='futures'||id==='k3'||id==='k4'||Object.hasOwn(FUT,id)||/^(?:\^TNX|\^IRX|\^TYX)$/.test(id);
      const marketState=ownVenue?'unknown':lane==='krEquity'?krState:usClosed?'closed':'unknown';
      const category=ownVenue?'fxFutures':id.startsWith('^')?'indices':'quotes';
      const at=Date.now();
      const finalClose=!force&&marketState==='closed'&&(id==='^KS11'||id==='^KQ11')?
        window.MyInvestKrxSavedClosePanel?.finalReuseProof?.(id,at):null;
      const decision=policy?.marketQuoteRequest?.({id,category,marketState,received:QT[id],usable:usable(id),force,now:at,finalClose})??
       (!force&&usable(id)&&policy?.ageExpired(QT[id],ttl(id),now)===false?'reuse':'revalidate');
      decisions.set(id,decision);return decision;
    };
    const due=want.filter(id=>quoteRequest(id)==='revalidate');
    const requestedFutures=Array.isArray(requested)?requested.filter(id=>id==='k3'||id==='k4'):[];
    const futures=[...new Set([...requestedFutures,...list.filter(x=>NHF[x.id]||x.fut).map(x=>x.id)])];
    const dueFutures=futures.filter(id=>quoteRequest(id)==='revalidate');
    const priorFutures=new Map(dueFutures.map(id=>[id,Q[id]]));
    const cooling=()=>gate?.signal.aborted||homeOnly&&typeof DashboardTransport!=='undefined'&&DashboardTransport.readState?.().pausedMs>0;
    if(cooling()&&(due.length||dueFutures.length)){
      // Reentry during a live cooldown may return before making any read,
      // so the transport itself has no opportunity to notify the shell.
      if(homeOnly&&current()&&!gate?.signal.aborted&&typeof window.dispatchEvent==='function')
        window.dispatchEvent(new Event('myinvest:public-read-deferred'));
      return {dataState:'degraded'};
    }
    // Paint the first verified quote while the slower sources continue.
    // A route/session change must not update the old screen.
    const visibleLanes=new Set(),received=new Set();
    let letNhStart;
    const priorityReceipt=new Promise(resolve=>{letNhStart=resolve});
    function markUnreceived(){
      for(const id of due)if(decisions.get(id)==='revalidate'&&!received.has(id)&&Q[id]&&Q[id].refreshFailed!==true)Q[id]={...Q[id],refreshFailed:true};
      for(const id of dueFutures)if(Q[id]&&Q[id]===priorFutures.get(id))Q[id]={...Q[id],refreshFailed:true};
    }
    function stoppedResult(){
      if(!current())return;
      // Keep prices and receipt times intact, but do not let the next refresh
      // treat an interrupted quote as successfully refreshed before cooldown.
      if(quotaDeferred){markUnreceived();if(st)st.textContent='요청 제한 · 이전 자료 유지'}
      return partial();
    }
    const firstQuote=symbol=>{
     if(symbol){
      received.add(symbol);
      if(due.includes(symbol))letNhStart();
     }
     const lane=quoteLane(symbol);
     if((!homeOnly&&visibleLanes.has(lane))||!current())return;
     visibleLanes.add(lane);
     if(!homeOnly){renderCards();updateTickGauge();}
     if(typeof window.dispatchEvent==='function')window.dispatchEvent(new Event('myinvest:market-lane'));
    };
    const requestedNH=dueFutures.filter(id=>NHF[id]), hasNH=requestedNH.length>0;
    const daum=dueFutures.filter(id=>Object.hasOwn(FUT,id));
    const none={ok:0,fail:0};
    const readFutures=async()=>{
      if(!current()||cooling())return {nh:none,fu:none};
      const options={isCurrent:current,signal:gate?.signal};
      const nh=hasNH?await fillNH(requestedNH,options):none;
      if(!current()||cooling())return {nh,fu:none};
      if(homeOnly&&(nh.ok||nh.fail))firstQuote();
      if(devGlobal&&nh.ok)for(const id of requestedNH)if(Q[id]&&Q[id]!==priorFutures.get(id))firstQuote(id);
      const fu=daum.length?await fillFutures(new Set(Object.keys(NQ)),daum,options):none;
      if(homeOnly&&current()&&!cooling()&&fu.ok)firstQuote();
      if(devGlobal&&current()&&!cooling()&&fu.ok)for(const id of daum)if(Q[id]&&Q[id]!==priorFutures.get(id))firstQuote(id);
      return {nh,fu};
    };
    // Home and the verified development market screen share the same
    // transport budget. Enqueue the existing NH lane after the first public
    // group starts; a stalled unrelated equity feed must not prevent admission.
    const early=(homeOnly||devGlobal)&&!resumeOnly&&dueFutures.length>0;
    // On a cold reload, don't consume a second relay slot with a potentially
    // expensive NH token path before a public quote can reach the screen.
    // Do not add an independent timeout, provider call, or retry.
    const reloadWait=early&&hasNH&&due.length>0&&!force&&!due.some(usable)&&
      window.performance?.getEntriesByType?.('navigation')?.[0]?.type==='reload';
    let futureJob;
    const startFutures=()=>{futureJob??=Promise.allSettled([readFutures()]);};
    const restoreFinal=!force&&krState==='closed'?async symbols=>{
      await window.MyInvestKrxSavedClosePanel?.pendingFinalRead?.();
      return symbols.filter(id=>{
        if(id!=='^KS11'&&id!=='^KQ11')return true;
        decisions.delete(id);
        const decision=quoteRequest(id);
        // A verified, visible market close unblocks the NH lane on reload,
        // even while slower unrelated public sources continue. It is not a
        // live-price receipt and must not update Q, QT or completion counts.
        if(reloadWait&&decision==='reuse-final'&&current()&&!gate?.signal.aborted)letNhStart();
        return decision==='revalidate';
      });
    }:null;
    const publicJob=refreshPublicQuoteLanes(due,firstQuote,{restoreFinal,includeFlow:!resumeOnly&&!homeOnly&&(force||krState!=='closed'),forceFlow:force,signal:gate?.signal,isCurrent:current,homeRegion:homeOnly&&!resumeOnly?homeRegion:null,onPriorityStarted:early&&!reloadWait?startFutures:null});
    if(reloadWait)futureJob=Promise.race([priorityReceipt,publicJob,...(stopSignal?[stopSignal]:[])]).then(()=>Promise.allSettled([readFutures()]));
    let nh=none,fu=none;
    if(early){
      const lanes=await bounded(Promise.all([publicJob,futureJob]));
      if(lanes===stopped)return stoppedResult();
      const result=lanes[1]?.[0];
      if(result?.status==='fulfilled')({nh,fu}=result.value);
      else if(result?.status==='rejected'&&current()&&!cooling())throw result.reason;
    }else{
      if(await bounded(publicJob)===stopped)return stoppedResult();
      if(current()&&!cooling()){
        const result=await bounded(readFutures());
        if(result===stopped)return stoppedResult();
        ({nh,fu}=result);
      }
    }
    if(!current())return;
    if(!visibleLanes.size&&want.some(c=>Q[c]))firstQuote();
    if(cooling())return stoppedResult();
    if(!resumeOnly&&!homeOnly&&
       await bounded(fillAuthorizedMarketSources(dueFutures.includes('k4'),()=>current()&&!gate?.signal.aborted,gate?.signal))===stopped)
      return stoppedResult();
    if(!current())return;
    markUnreceived();
    const required=[...new Set([...want,...futures])], finishedAt=Date.now();
    const liveDecision=id=>!['defer','reuse-final'].includes(decisions.get(id))&&!closedQuote(id);
    const valid=id=>liveDecision(id)&&usable(id)&&(policy?policy.ageExpired(QT[id],ttl(id),finishedAt)===false:true);
    const got=required.filter(valid).length;
    const dated=required.filter(id=>!liveDecision(id)).length;
    const degraded=cooling()||got+dated!==required.length;
    renderCards();updateTickGauge();generateScenario();
    st.textContent='갱신 '+hms(new Date())+' · '+(degraded?'일부 미수신 · ':'')+'성공 '+got+'/'+required.length+(dated?' · 마지막 저장 시세 '+dated+'건':'')+(hasNH?' · 선물 NH '+nh.ok+'/'+(nh.ok+nh.fail):'')+(fu.ok+fu.fail?' · 다음 '+fu.ok+'/'+(fu.ok+fu.fail):'')+' · 출처 '+srcSummary(required);
    if(degraded)return {dataState:'degraded'};
    const expirations=required.filter(liveDecision).map(id=>QT[id]+ttl(id));
    // 쉬는 시장의 마감 값은 바뀌지 않으므로 화면을 오갈 때마다 다시 점검하지 않는다(5분).
    for(const id of required)if(closedQuote(id))expirations.push(finishedAt+300000);
    for(const id of required)if(decisions.get(id)==='reuse-final')
      expirations.push(window.MyInvestKrxSavedClosePanel?.finalReuseProof?.(id,finishedAt)?.until??finishedAt);
    return {dataState:'ready',expiresAt:expirations.length&&policy?Math.min(...expirations):finishedAt};
  }catch(e){
    if(st&&current())st.textContent='갱신 실패 '+hms(new Date());
    if(current())return {dataState:'degraded'};
  }finally{
    releaseHomeBudget();
    if(marketRefreshOwner===owner){
      marketRefreshOwner=null;MK_BUSY=false;
      if(btn){btn.disabled=false;btn.textContent='↻ 지수 갱신'}
    }
  }
}
function manualRefresh(){THM_AT=0;refresh();loadNews()}
async function refresh(){
  $('status').textContent='시세 갱신 중...';
  const want=new Set();['KR','US'].forEach(s=>CFG[s].forEach(x=>x.y&&want.add(x.y)));H.forEach(r=>r[7]&&want.add(r[7]));
  const all=[...want],fr=new Set();
  await fillNaver(all,fr);
  await fillQuotes(all.filter(c=>!fr.has(c)));
  const nh=await fillNH();
  const fu=await fillFutures(new Set(Object.keys(NQ)));
  await fillAuthorizedMarketSources(true);
  const got=all.filter(c=>Q[c]).length;
  renderCards();fetchTopThemes();renderThemes();updateTickGauge();generateScenario();
  $('status').textContent='시세 갱신 '+hms(new Date())+' · 성공 '+got+' · 실패 '+(all.length-got)+'건 · 선물 NH '+nh.ok+'/'+(nh.ok+nh.fail)+(fu.ok+fu.fail?' · 다음 '+fu.ok+'/'+(fu.ok+fu.fail):'')+' · 출처 '+srcSummary(all);
  if($('mkSt'))$('mkSt').textContent='갱신 '+hms(new Date())+' · 전체 갱신 · 선물 NH '+nh.ok+'/'+(nh.ok+nh.fail)+(fu.ok+fu.fail?' · 다음 '+fu.ok+'/'+(fu.ok+fu.fail):'');
}

const nf=(v,d=2)=>v==null?'—':Number(v).toLocaleString('ko-KR',{maximumFractionDigits:d});
const sess=()=>{const h=new Date().getHours();return h>=7&&h<21?'KR':'US'};

let lastLegacyCards=null;
function renderCards(){
  const flow=marketFlowState();
  const s=sess(),b=$('sessionBadge'),kr=s==='KR',badgeClass=kr?'badge badge-kr':'badge badge-us';
  if(b.className!==badgeClass)b.className=badgeClass;
  const text=(el,value)=>{if(el.textContent!==value)el.textContent=value};
  text(b,kr?'🇰🇷 한국장':'🇺🇸 미국장');
  text($('mt'),kr?'시장 종합 · 코스피, 코스닥, 선물, 나스닥':'시장 종합 · S&P500, 나스닥, SOX, VIX');
  text($('ms'),kr?'지수, 선물, 달러/원, 수급':'지수, 선물, 금리, 유가');
  const target=$('cards'),html=CFG[s].filter(x=>x.vis).map(x=>{
    let v='—',c='불러오는 중',d=0;
    if(x.inv){
      const r=INV?nnum(INV[{foreign:'f',inst:'i',personal:'p'}[x.inv]]):null;
      if(r!=null){v=(r>=0?'+':'')+nf(r,0)+'억';c=(flow.status==='ready'?'':'이전 수급 · ')+(r>=0?'순매수':'순매도')+' · '+(INV.d||'');d=r>0?1:r<0?-1:0}
      else c=flow.status==='failed'?'수급 미수신 · 재조회 대기':flow.status==='not-run'?'수급 미조회':'수급 조회 중';
    }else if(NQ[x.id]){
      const f=NQ[x.id],df=f.p-f.prev,pc=f.prev?df/f.prev*100:0;d=df>0?1:df<0?-1:0;v=nf(f.p);c=(pc>=0?'+':'')+nf(pc)+'%'+(f.basis!=null?' · 베이시스 '+(f.basis>=0?'+':'')+nf(f.basis):'')+' · '+f.t;
    }else if(x.fut){
      const f=FQ[x.id];
      if(f){const df=f.p-f.prev,pc=df/f.prev*100;d=df>0?1:df<0?-1:0;v=nf(f.p);c=(pc>=0?'+':'')+nf(pc)+'%'+(f.basis!=null?' · 베이시스 '+(f.basis>=0?'+':'')+nf(f.basis):'')+' · '+(FST[x.id]||f.t)}
      else c=FST[x.id]||'불러오는 중';
    }else if(NHF[x.id]){const q=Q[x.id];if(q&&Number.isFinite(q.p)&&Number.isFinite(q.prev)&&q.prev>0){v=nf(q.p);const pc=(q.p/q.prev-1)*100;d=pc>0?1:pc<0?-1:0;c=(pc>=0?'+':'')+nf(pc)+'% · '+(q.stale?'마지막 관측(지연 가능)':'관측 시각 확인')}else c='선물 시세 미수신 · 연결 진단에서 사유 확인'}
    else if(x.m){v=MAN[x.id]||'입력';c='직접 입력'}
    else{
      const q=Q[x.y];if(q){v=nf(q.p)+(x.t==='yld'?'%':'');
      if(!Number.isFinite(q.prev)||q.prev<=0)c='등락 미확인';
      else{const df=q.p-q.prev,pc=df/q.prev*100;d=df>0?1:df<0?-1:0;
        if(x.t==='yld')c=(df>=0?'+':'')+nf(df)+'p';
        else if(x.t==='fx')c=(df>=0?'+':'')+nf(df)+' ('+nf(pc)+'%)';
        else c=(pc>=0?'+':'')+nf(pc)+'%';
      }}
    }
    const tag=x.inv?(INV?'네이버':''):NQ[x.id]?'NH 나무증권 · '+NQ[x.id].at:x.fut?(FQ[x.id]?'다음':''):NHF[x.id]?(SRC_NAME[SRC[x.id]]||'NH 선물 미수신'):x.m?'수동 입력':srcTag(x.y,true);
    return `<div class="card" style="cursor:pointer" onclick="${x.inv||x.fut||NHF[x.id]||NQ[x.id]?'':x.m?`manIn('${x.id}')`:`openQ('${x.id}')`}"><div class="cl"><span>${x.name}</span><span>${x.inv||x.fut||NQ[x.id]?'':x.m?'✎':'📈'}</span></div><div class="value">${v}</div><div class="change ${d>0?'up':d<0?'down':'neutral'}">${c}</div>${srcLine(tag)}</div>`
  }).join('');
  if(lastLegacyCards?.target===target&&lastLegacyCards.html===html&&lastLegacyCards.first===target.firstChild&&lastLegacyCards.last===target.lastChild)return;
  target.innerHTML=html;lastLegacyCards={target,html,first:target.firstChild,last:target.lastChild};
}

function manIn(id){const v=prompt('값을 입력하세요',MAN[id]||'');if(v===null)return;MAN[id]=v;LS('invest_man',MAN);renderCards()}

function renderHoldings(){
  if(!$('af')||!$('hd')||!$('ps'))return;
  const f=$('af').value,rows=H.filter(r=>f==='all'||r[0]===f);
  const calc=r=>{const q=Q[r[7]];if(!q)return{cur:r[4],pl:r[5],rt:r[6],live:0};return{cur:q.p,pl:(q.p-r[3])*r[2],rt:(q.p/r[3]-1)*100,live:1}};
  $('hd').innerHTML=rows.map(r=>{
    const k=calc(r),cl=v=>v==null?'':v>=0?'up':'down';
    return `<tr><td>${esc(r[0])}</td><td class="name" ${r[7]?`onclick="showH(${H.indexOf(r)})"`:''}>${esc(r[1])}</td><td>${nf(r[2])}</td><td>${nf(r[3])}</td><td>${nf(k.cur)}${k.live?' <span class="up">●</span> <span class="mini" style="font-size:8px;opacity:.7">'+srcTag(r[7])+'</span>':' <span class="mini" style="font-size:8px;opacity:.7">기준</span>'}</td><td class="${cl(k.pl)}">${nf(k.pl,0)}</td><td class="${cl(k.rt)}">${k.rt==null?'—':k.rt.toFixed(2)+'%'}</td></tr>`
  }).join('');
  const accs=[...new Set(rows.map(r=>r[0]))];
  $('ps').innerHTML=accs.map(a=>{
    const rs=H.filter(r=>r[0]===a),tot=rs.reduce((s,r)=>s+(calc(r).pl||0),0),us=a==='해외주식';
    return `<div class="card"><div class="cl"><span>${esc(a)}</span><span>${rs.length}개 종목</span></div><div class="value ${tot>=0?'up':'down'}" style="font-size:14px">${nf(tot,us?2:0)}${us?' $':' 원'}</div><div class="mini">평가손익 합계</div></div>`
  }).join('')
}

const TS={w:'wait',wAt:null,g:null,gAt:null};
const hms=d=>{if(!d)return'—';const p=n=>String(n).padStart(2,'0');return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds())};   // HH:MM:SS 고정 형식
function tickStatus(){
  const el=$('tickSt');if(!el)return;
  const c=ok=>ok===true?'#4ade80':ok===false?'var(--red)':'var(--amber)';
  const wo=TS.w==='ok'?true:TS.w==='fail'?false:null,wl=wo===true?'프레임 수신':wo===false?'실패':'대기';
  const g=TS.g;
  el.innerHTML='참고 위젯 <b style="color:'+c(wo)+'">'+wl+'</b> · '+hms(TS.wAt)+'<br>게이지 <b style="color:'+c(g?g.ok:null)+'">'+(g?(g.src==='직접 입력'?'수동 입력':g.ok?'관측 확인':'미연결'):'미확인')+'</b> · '+(g?g.src:'')+' · '+hms(TS.gAt);
}
function updateTickGauge(){
  if($('tin').value)return; // Manual entries remain explicit and are never copied to Q.TICK.
  const q=Q.TICK,source=({I:'IBKR',X:'dxFeed'})[SRC.TICK],at=q?.observedAt,now=Date.now();
  const valid=source&&Number.isInteger(q?.p)&&Math.abs(q.p)<=5000&&Number.isFinite(at)&&at>0&&at<=now+60000&&now-at<=120000;
  if(!valid){TS.g={ok:false,src:'숫자 API 미연결 · TradingView 참고용'};TS.gAt=null;$('tm').hidden=true;$('tl2').textContent='실제 TICK 수치 미연결';tickStatus();return}
  TS.g={ok:true,src:source+' · 검증된 관측값'};TS.gAt=new Date(at);$('tm').hidden=false;
  $('tm').style.left='calc('+((Math.max(-1000,Math.min(1000,q.p))+1000)/20)+'% - 1px)';
  $('tl2').textContent='관측값: '+q.p+' · '+(q.p>=600?'매수 우위':q.p<=-600?'매도 우위':'±600 범위 안');
  tickStatus();
}

function generateScenario(){
  const h=new Date().getHours(),isDay=h>=7&&h<21;
  const qK=Q['^KS11'],qQ=Q['^KQ11'],qN=Q['^IXIC'],qS=Q['^GSPC'];
  const getP=q=>q&&Number.isFinite(q.p)&&q.p>0&&Number.isFinite(q.prev)&&q.prev>0?((q.p/q.prev-1)*100).toFixed(2)+'%':'미확인';
  const txt=isDay?`[📊 한국장 주간 시나리오]\n• 코스피(${getP(qK)}), 코스닥(${getP(qQ)})\n• 주도 테마 수급 집중 구간, 5일선 눌림목 중심 대응.`:`[🌙 미국장 야간 시나리오]\n• 나스닥(${getP(qN)}), S&P500(${getP(qS)})\n• 필라델피아 반도체 및 빅테크 흐름 연동 대응.`;
  $('gv').textContent=txt;
  $('gptTime').textContent=new Date().toLocaleTimeString('ko-KR')+' 생성';
}
function copyScenario(){navigator.clipboard.writeText($('gv').textContent).then(()=>alert('복사되었습니다.'))}
function refreshScenario(){generateScenario()}

// 한국 정규장 시간인지(한국 시각). 휴장일과 늦게 여는 날은 KRX 일정표로 안다. 일정표 밖이면 평일 09:00~15:30으로 본다.
const openKR=()=>{const n=new Date(Date.now()+9*3600000),m=n.getUTCHours()*60+n.getUTCMinutes(),d=n.getUTCDay(),day=n.toISOString().slice(0,10),cal=globalThis.MyInvestKrxSavedClosePanel;return d>0&&d<6&&cal?.dayStatus?.(day)!=='closed'&&m>=(cal?.openMinute?.(day)??540)&&m<=930},openUS=()=>{const n=new Date(),m=n.getHours()*60+n.getMinutes();return m>=1350||m<=360};
const esc=v=>String(v).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const ago=d=>{const m=(Date.now()-d)/60000;return m<1?'방금':m<60?Math.floor(m)+'분 전':Math.floor(m/1440)+'일 전'};

// Last relay failure per general news query: code/HTTP/layer only, never a body.
const NEWS_FAIL=new Map();
async function fetchNews(q){
  let failure=null;NEWS_FAIL.delete(q);
  const x=await getTxt('https://news.google.com/rss/search?q='+encodeURIComponent(q)+'&hl=ko&gl=KR&ceid=KR:ko',{sharedPublic:true,sharedTag:'news',onReadError:v=>{failure=v}});
  if(!x){if(failure){NEWS_FAIL.set(q,failure);try{window.DevelopmentDiagnostics?.note?.({source:'read',page:'news',layer:failure.layer||'browser',code:({TIMEOUT:'READ_TIMEOUT',NETWORK_OR_RESPONSE:'FRONTEND_NETWORK'})[failure.code]??failure.code,http:failure.http,...(failure.upstreamHttp?{upstreamHttp:failure.upstreamHttp}:{})})}catch{}}return null;}
  const d=new DOMParser().parseFromString(x,'text/xml');if(d.querySelector('parsererror')||!d.querySelector('rss,feed'))return null;
  return[...d.querySelectorAll('item')].map(i=>{const g=t=>{const e=i.querySelector(t);return e?e.textContent:''};return{t:g('title'),l:g('link'),s:g('source'),d:new Date(g('pubDate')||NaN)}})
}

const newsFeedMarkup=new WeakMap();
let newsFeedRun=0;
async function loadNews({detail=false}={}){
  const session=LS('invest_session_token'),run=++newsFeedRun;
  const current=()=>!!session&&session===LS('invest_session_token')&&run===newsFeedRun;
  $('nst_mk').textContent='불러오는 중...';$('nst_hd').textContent='불러오는 중...';
  const renderN=(list,el,stEl,q)=>{
    if(!Array.isArray(list)){
      const previous=$(el).querySelector('.news'),f=NEWS_FAIL.get(q),why=f?' ('+f.code+(f.http?' · HTTP '+f.http:'')+(f.upstreamHttp?' · 원천 HTTP '+f.upstreamHttp:'')+')':'';
      $(stEl).textContent=(previous?'원천 수신 실패 · 이전 기사 유지 (최신 아님)':'뉴스 원천 미수신 · 외부 검색 이용')+why;
      return;
    }
    const m={};list.forEach(a=>{const k=a.t.replace(/\s-\s[^-]+$/,'');if(!m[k]||a.d>m[k].d)m[k]={t:k,l:a.l,s:a.s,d:a.d}});
    const arr=Object.values(m).sort((a,b)=>b.d-a.d).slice(0,6);
    const target=$(el),html=arr.length?arr.map(a=>`<div class="news" data-news-published="${Number.isFinite(a.d.getTime())&&a.d.getTime()<=Date.now()+300000?a.d.toISOString():''}"><strong><a href="${escA(/^https:\/\//i.test(String(a.l))?a.l:'#')}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">${esc(a.t)}</a></strong><span class="mini">${esc(a.s)} · ${Number.isFinite(a.d.getTime())&&a.d.getTime()<=Date.now()+300000?esc(a.d.toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+' KST':'게시시각 미확인'}</span></div>`).join(''):'<div class="mini">기사 없음</div>';
    const old=newsFeedMarkup.get(target);
    if(old?.html!==html||old.first!==target.firstChild||old.last!==target.lastChild){
      target.innerHTML=html;newsFeedMarkup.set(target,{html,first:target.firstChild,last:target.lastChild});
    }
    $(stEl).textContent=arr.length?arr.length+'건':'없음';
  };
  // Publish each source as it settles. Never wait for the sibling to paint.
  const feeds=[
    ['코스피 OR 증시 OR 나스닥 when:2d','nl_mk','nst_mk'],
    ['(삼성전자 OR SK하이닉스 OR 한미반도체 OR 알테오젠) when:2d','nl_hd','nst_hd']
  ];
  const outcomes=await Promise.allSettled(feeds.map(async([q,target,status])=>{
    let result;try{result=await fetchNews(q)}catch{result=null}
    if(!current())return false;
    renderN(result,target,status,q);
    window.dispatchEvent?.(new Event('myinvest:news-feed'));
    return Array.isArray(result);
  }));
  const completed=current()?outcomes.filter(outcome=>outcome.status==='fulfilled'&&outcome.value===true).length:0;
  if(!detail)return completed>0;
  return {dataState:completed===feeds.length?'ready':'degraded',receivedFeeds:completed};
}

function setTick(){
  const v=parseFloat($('tin').value);LS('invest_tick',$('tin').value);
  if(isNaN(v)){updateTickGauge();return}
  $('tm').style.left='calc('+((Math.max(-1000,Math.min(1000,v))+1000)/20)+'% - 1px)';   // tv → v 수정
  $('tm').hidden=false;$('tl2').textContent='입력값: '+v;TS.g={ok:true,src:'직접 입력'};TS.gAt=new Date();tickStatus();
}

let cur='KR';
function openModal(){swTab(sess());$('mo').classList.add('on')}
function closeModal(){$('mo').classList.remove('on')}
function swTab(t){cur=t;$('tKR').classList.toggle('active',t==='KR');$('tUS').classList.toggle('active',t==='US');
$('sl').innerHTML=CFG[t].map((x,i)=>`<div class="si"><label><input type="checkbox" ${x.vis?'checked':''} onchange="CFG[cur][${i}].vis=this.checked?1:0"> <b>${x.name}</b></label><span><button class="sm" onclick="mv(${i},-1)">▲</button> <button class="sm" onclick="mv(${i},1)">▼</button> <button class="sm" style="color:var(--blue)" onclick="CFG[cur].splice(${i},1);swTab(cur)">✕</button></span></div>`).join('')}
function mv(i,d){const a=CFG[cur],j=i+d;if(j<0||j>=a.length)return;[a[i],a[j]]=[a[j],a[i]];swTab(cur)}
function addItem(){const n=prompt('항목 이름:');if(!n)return;const y=prompt('Yahoo 심볼 (예: AAPL, 005930.KS):');if(!y)return;
CFG[cur].push({id:'c'+Date.now(),name:n,y:y,tv:'NASDAQ:'+y,vis:1});swTab(cur)}
function resetSettings(){CFG=JSON.parse(JSON.stringify(DEF));LS('invest_cfg_v4',CFG);swTab(cur);renderCards();refresh()}
function saveSettings(){LS('invest_cfg_v4',CFG);renderCards();closeModal();refresh()}

// ----- NH 나무 일반계좌 잔고 조회(조회 전용) -----
let NH_ACCOUNTS = [];
let NH_ACCOUNT_BUSY = false;
let NH_ACCOUNT_RUN=0;
const nhMoney = v => v==null ? '—' : Number(v).toLocaleString('ko-KR',{maximumFractionDigits:2});
const nhSafe = v => String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function mergeNhAccountResultsV2(previous,incoming){
  if(!Array.isArray(incoming))throw Error('NH_CONTRACT');
  const old=new Map((previous||[]).filter(a=>typeof a.accountKey==='string'&&a.accountKey).map(a=>[a.accountKey,a]));
  return incoming.map(a=>{
    const result={...a},before=old.get(a.accountKey);
    if(before)for(const market of ['domestic','overseas']){
      if(!result[market]&&before[market])result[market]={...before[market],stale:true};
      else if(result[market]&&result[market].partial&&before[market]){
        const rows=new Map((before[market].holdings||[]).map(h=>[h.code+'|'+h.currency,h]));
        (result[market].holdings||[]).forEach(h=>rows.set(h.code+'|'+h.currency,h));
        result[market]={...result[market],holdings:[...rows.values()],stale:true};
      }
    }
    return result;
  });
}
// 보유가 없는 계좌는 목록에서 빼되, 읽지 못해서 비어 보이는 계좌는 남긴다. 빼 버리면 합계·비중·하루 기록·소식 목록이 '다 읽었다'고 잘못 안다.
function nhAccountHasHoldingsV2(a){return ['domestic','overseas'].some(k=>Array.isArray(a[k]&&a[k].holdings)&&a[k].holdings.length>0)}
function nhAccountUnreadV2(a){return Array.isArray(a.errors)&&a.errors.length>0||['domestic','overseas'].some(k=>!a[k]||!!a[k].partial||!!a[k].stale)}
let NH_ACCOUNT_PENDING=null,NH_ACCOUNT_CACHE_READY=false;
function hasRecentNHAccountRead(token){
 return !!token&&NH_ACCOUNT_CACHE_READY&&NH_ACCOUNT_SESSION===token&&NH_ACCOUNT_FETCHED_AT>0&&Date.now()-NH_ACCOUNT_FETCHED_AT<60000;
}
function loadNHAccounts({force=true,sessionRead=false}={}){
 const token=LS('invest_session_token');
 if(!token)return Promise.resolve(false);
 if(NH_ACCOUNT_PENDING?.token===token)return NH_ACCOUNT_PENDING.job;
 if(!force&&NH_ACCOUNT_CACHE_READY&&NH_ACCOUNT_SESSION===token&&NH_ACCOUNT_FETCHED_AT>0&&NH_ACCOUNT_FETCHED_AT<=Date.now()){
  const sameDay=typeof MYInvestDataFreshnessPolicyV1!=='undefined'&&!MYInvestDataFreshnessPolicyV1.balanceRefreshDue(NH_ACCOUNT_FETCHED_AT);
  if(sameDay||(sessionRead&&typeof MYInvestDataFreshnessPolicyV1==='undefined'&&hasRecentNHAccountRead(token)))return Promise.resolve(true);
 }
 const job=fetchNHAccounts({sessionRead}).finally(()=>{if(NH_ACCOUNT_PENDING?.job===job)NH_ACCOUNT_PENDING=null});
 NH_ACCOUNT_PENDING={token,job};return job;
}
async function fetchNHAccounts({sessionRead=false}={}){
  if(NH_ACCOUNT_BUSY)return false;NH_ACCOUNT_CACHE_READY=false;NH_ACCOUNT_BUSY=true;const run=++NH_ACCOUNT_RUN;
  const btn=$('nhAccountBtn'),st=$('nhAccountStatus');
  if(btn){btn.disabled=true;btn.textContent='조회 중...'}
  if(st)st.textContent='NH 일반계좌 및 국내·해외 잔고 조회 중...';
  try{
    const tk=LS('invest_session_token');
    if(!tk)throw new Error('로그인이 필요합니다.');
    const res=await post({action:'nhAccounts',token:tk},sessionRead?{sessionAccountRead:true}:undefined);
    const data=JSON.parse(await res.text());
    if(run!==NH_ACCOUNT_RUN||tk!==LS('invest_session_token'))return;
    if(!data.success){
      throw Object.assign(new Error(''),{diagnostic:SafeDiagnostics.diagnostic(data)});
    }
    NH_ACCOUNTS=mergeNhAccountResultsV2(NH_ACCOUNT_SESSION===tk?NH_ACCOUNTS:[],data.accounts).filter(a=>nhAccountHasHoldingsV2(a)||nhAccountUnreadV2(a)).map(a=>({...a,errors:(Array.isArray(a.errors)?a.errors:[]).map(x=>SafeDiagnostics.message(x,'NH_UPSTREAM'))}));
    NH_ACCOUNT_UPDATED=data.updatedAt||'';
    NH_ACCOUNT_FETCHED_AT=Date.now();
    NH_ACCOUNT_SESSION=tk;
    renderNHAccounts();
    if(typeof extSyncWithNH==='function')extSyncWithNH({refreshPrices:false});
    const count=NH_ACCOUNTS.filter(nhAccountHasHoldingsV2).length,unread=NH_ACCOUNTS.filter(nhAccountUnreadV2).length;
    if(st)st.textContent='조회 '+(NH_ACCOUNT_UPDATED||hms(new Date()))+' · 일반계좌 '+count+'개 · 모의계좌 제외'+(unread?' · 다 읽지 못한 계좌 '+unread+'개':'')+(NH_ACCOUNTS.some(a=>['domestic','overseas'].some(k=>a[k]&&(a[k].stale||a[k].partial)))?' · 일부 이전 조회값 유지':'')+(data.gatewayVersion===2?' · ISA·연금저축·IRP: OCR·수동 관리(직접조회 미검증)':'');
    NH_ACCOUNT_CACHE_READY=!data.partial&&data.accounts.every(a=>!(Array.isArray(a.errors)&&a.errors.length)&&['domestic','overseas'].every(k=>!a[k]?.partial&&!a[k]?.stale));
    return sessionRead?NH_ACCOUNT_CACHE_READY:true;
  }catch(e){if(run!==NH_ACCOUNT_RUN)return false;if(['SESSION_CHANGED','READ_CANCELLED'].includes(e?.code))return false;if(st)st.textContent='조회 실패(기존 조회값 유지) · '+SafeDiagnostics.message(e,'FRONTEND_NETWORK');if(typeof renderExternalAssets==='function')renderExternalAssets();return false}
  finally{if(run===NH_ACCOUNT_RUN){NH_ACCOUNT_BUSY=false;if(btn){btn.disabled=false;btn.textContent='↻ 계좌 잔고 조회'}}}
}
let NH_ACCOUNT_UPDATED='';
let NH_ACCOUNT_FETCHED_AT=0;
let NH_ACCOUNT_SESSION='';
let NH_HOLDING_QUOTES=new Map(),NH_HOLDING_QUOTE_JOB=null,NH_HOLDING_QUOTE_TIMER=null;
function resetNHPositionQuotes(){
  NH_HOLDING_QUOTES.clear();NH_HOLDING_QUOTE_JOB=null;clearTimeout(NH_HOLDING_QUOTE_TIMER);NH_HOLDING_QUOTE_TIMER=null;
  const status=$('nhQuoteStatus'),button=$('nhQuoteBtn');
  if(status)status.textContent='';
  if(button)button.disabled=true;
}
function nhHoldingQuoteCode(h){
  const code=String(h?.code??'');
  return h?.currency==='KRW'&&/^[A-Z0-9]{6}$/.test(code)?code:null;
}
function renderNHPositionQuotes(){
  clearTimeout(NH_HOLDING_QUOTE_TIMER);NH_HOLDING_QUOTE_TIMER=null;
  const lane=extQuoteScope(),now=Date.now(),tbody=$('nhAccountRows');
  let firstExpiry=Infinity;
  if(!tbody)return;
  for(const cell of tbody.querySelectorAll('[data-nh-quote-code]')){
    const q=NH_HOLDING_QUOTES.get(cell.dataset.nhQuoteCode);
    const validName=typeof ExternalCore!=='undefined'&&ExternalCore.match({
      code:cell.dataset.nhQuoteCode,name:cell.closest('tr')?.querySelector('.name')?.textContent
    },EXT_MASTER).status==='matched';
    const fresh=validName&&lane&&NH_ACCOUNT_SESSION===lane.token&&q?.lane===lane.tag&&extQuoteFresh(q.receivedMs,now);
    const label=fresh?'별도 시세 '+nhMoney(q.price)+' KRW':'';
    if(cell.textContent!==label)cell.textContent=label;
    cell.hidden=!fresh;
    if(fresh)firstExpiry=Math.min(firstExpiry,q.receivedMs+EXT_NH_QUOTE_TTL_MS);
  }
  if(firstExpiry!==Infinity)NH_HOLDING_QUOTE_TIMER=setTimeout(renderNHPositionQuotes,Math.max(1,firstExpiry-now));
}
function refreshNHPositionQuotes(){
  const lane=extQuoteScope(),status=$('nhQuoteStatus'),button=$('nhQuoteBtn');
  const config=window.MYINVEST_TRANSPORT_CONFIG;
  if(!lane||lane.token!==NH_ACCOUNT_SESSION||config?.devSession===true&&config.accountReads!==true)return Promise.resolve(false);
  if(NH_HOLDING_QUOTE_JOB?.lane===lane)return NH_HOLDING_QUOTE_JOB.promise;
  const current=()=>NH_HOLDING_QUOTE_JOB?.lane===lane&&extQuoteScope()===lane&&NH_ACCOUNT_SESSION===lane.token;
  const job={lane,promise:null};
  NH_HOLDING_QUOTE_JOB=job;
  if(button)button.disabled=true;
  if(status)status.textContent='국내 보유종목 시세 확인 중…';
  job.promise=(async()=>{
    await loadExternalMaster();
    if(!current())return false;
    const holdings=NH_ACCOUNTS.flatMap(a=>a.domestic?.holdings||[]);
    const codes=[...new Set(holdings
      .filter(h=>nhHoldingQuoteCode(h)&&ExternalCore.match(h,EXT_MASTER).status==='matched')
      .map(nhHoldingQuoteCode))];
    const results=await readAccountDomesticQuotes(codes,lane);
    if(!current())return false;
    const complete=new Map();
    for(const [code,result] of results){
      if(result.entry&&extQuoteFresh(result.entry.receivedMs))complete.set(code,result.entry);
    }
    NH_HOLDING_QUOTES=complete;
    renderNHPositionQuotes();
    const unverified=holdings.some(h=>!nhHoldingQuoteCode(h)||ExternalCore.match(h,EXT_MASTER).status!=='matched');
    if(status)status.textContent='별도 조회 확인 '+complete.size+'/'+codes.length+'종목'+
      (complete.size<codes.length?' · 일부 미수신':'')+(unverified?' · 종목 마스터로 확인되지 않은 보유종목은 제외':'')+
      ' · 별도 시세는 30초 동안 표시되며 잔고 평가값에 반영하지 않습니다.';
    return codes.length>0&&codes.length===complete.size;
  })().catch(()=>{
    if(current()&&status)status.textContent='별도 시세 조회 실패 · 잔고 조회값 유지';
    return false;
  }).finally(()=>{
    if(NH_HOLDING_QUOTE_JOB===job){NH_HOLDING_QUOTE_JOB=null;if(button)button.disabled=!NH_ACCOUNTS.some(a=>a.domestic?.holdings?.length)}
  });
  return job.promise;
}
function renderNHAccounts(){
  const cards=$('nhAccountCards'),tbody=$('nhAccountRows'),button=$('nhQuoteBtn');if(!cards||!tbody)return;
  if(button)button.disabled=!!NH_HOLDING_QUOTE_JOB||!NH_ACCOUNT_SESSION||NH_ACCOUNT_SESSION!==LS('invest_session_token')||!NH_ACCOUNTS.some(a=>a.domestic?.holdings?.length);
  if(!NH_ACCOUNTS.length||NH_ACCOUNT_SESSION!==LS('invest_session_token')){cards.innerHTML='';tbody.innerHTML='<tr><td colspan="10" style="text-align:center">조회된 일반계좌가 없습니다.</td></tr>';renderNHPositionQuotes();if(typeof renderExternalAssets==='function')renderExternalAssets();return}
  const filter=$('nhAssetFilter')?$('nhAssetFilter').value:'all';
  const rows=[];let cardHtml='';
  NH_ACCOUNTS.forEach(a=>{
    [['domestic','국내주식',a.domestic],['overseas','해외주식',a.overseas]].forEach(([key,label,d])=>{
      if(!d||!Array.isArray(d.holdings)||!d.holdings.length)return;
      const sm=d.summary||{},hs=Array.isArray(d.holdings)?d.holdings:[];
      const money=sm.evalAmount,profit=sm.profit,dep=sm.deposit;
      cardHtml+=`<div class="card"><div class="cl"><span>일반계좌 · ${label}</span><span>${hs.length}종목${d.stale?' · 이전 조회값':d.partial?' · 부분 조회':''}</span></div><div class="value">${nhMoney(money)}<span class="mini"> 원 평가금액</span></div><div class="change ${profit>0?'up':profit<0?'down':'neutral'}">손익 ${nhMoney(profit)}원${sm.returnRate!=null?' · '+Number(sm.returnRate).toFixed(2)+'%':''}</div><div class="mini">예수금 ${nhMoney(dep)}원 · 계좌유형 ${a.acctType==='02'?'주문대리인':'일반'}</div></div>`;
      if(filter==='all'||filter===key)hs.forEach(h=>rows.push({a:'일반계좌',market:label,h:h,quoteCode:key==='domestic'?nhHoldingQuoteCode(h):null}));
    });
    if(a.errors&&a.errors.length)cardHtml+=`<div class="mini" style="grid-column:1/-1;color:var(--amber)">일반계좌 조회 안내: ${nhSafe(a.errors.map(x=>SafeDiagnostics.message(x,'NH_UPSTREAM')).join(' / '))}</div>`;
  });
  cards.innerHTML=cardHtml||'<div class="mini">표시할 계좌 요약이 없습니다.</div>';
  tbody.innerHTML=rows.length?rows.map(x=>{const h=x.h,cl=v=>v>0?'up':v<0?'down':'neutral';return `<tr><td>${nhSafe(x.a)}</td><td>${x.market}</td><td class="name">${nhSafe(h.name)}</td><td>${nhSafe(h.code)}</td><td>${nhMoney(h.quantity)}</td><td>${nhMoney(h.avgPrice)} ${nhSafe(h.currency||'')}</td><td>${nhMoney(h.currentPrice)} ${nhSafe(h.currency||'')}${x.quoteCode?'<div class="mini" data-nh-quote-code="'+x.quoteCode+'" hidden></div>':''}</td><td>${nhMoney(h.evalAmount)}</td><td class="${cl(h.profit)}">${nhMoney(h.profit)}</td><td class="${cl(h.returnRate)}">${h.returnRate==null?'—':Number(h.returnRate).toFixed(2)+'%'}</td></tr>`}).join(''):'<tr><td colspan="10" style="text-align:center">'+(NH_ACCOUNTS.some(nhAccountUnreadV2)?'읽지 못한 계좌가 있어 보유종목이 있는지 확인하지 못했습니다.':'해당 구분의 보유종목이 없습니다.')+'</td></tr>';
  renderNHPositionQuotes();
  if(typeof renderExternalAssets==='function')renderExternalAssets();
}

// Label says KST, so format in Asia/Seoul regardless of the device time zone.
function clock(){const n=new Date(Date.now()+9*3600000),p=v=>String(v).padStart(2,'0');$('clock').textContent=`${n.getUTCMonth()+1}.${n.getUTCDate()} ${p(n.getUTCHours())}:${p(n.getUTCMinutes())}:${p(n.getUTCSeconds())} KST`}

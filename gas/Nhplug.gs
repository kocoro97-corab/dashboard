// ===== Nhplug.gs : NH투자증권(나무) PLUG 오픈API — 시세·계좌 "조회 전용" =====
// 스크립트 속성(프로젝트 설정 > 스크립트 속성)에 아래 두 개를 직접 입력하세요. 코드·채팅에 적지 마세요.
//   NHPLUG_APP_KEY, NHPLUG_APP_SECRET
// 이 파일의 함수는 편집기에서 직접 실행하는 진단용입니다. doGet/doPost에 연결하기 전까지
// /exec 주소로는 호출되지 않습니다(계좌 정보 노출 방지).

// Thin UI compatibility adapters. All outbound NH traffic lives in NhGatewayV2.gs.
let NH_GATEWAY_V2_INSTANCE;
// Count of NH HTTP requests made by this execution (token, 401 retry and quote calls).
// Read only as a before/after difference by the public futures cache meter.
let NH_HTTP_FETCHES_=0;
function nhGatewayV2_(){
  if(!NH_GATEWAY_V2_INSTANCE)NH_GATEWAY_V2_INSTANCE=createNhGatewayV2_({
    fetch:(url,options)=>{NH_HTTP_FETCHES_++;return UrlFetchApp.fetch(url,options)},
    properties:()=>PropertiesService.getScriptProperties(),now:()=>Date.now(),sleep:ms=>Utilities.sleep(ms),
    withLock:fn=>{const lock=LockService.getScriptLock();lock.waitLock(15000);try{return fn()}finally{lock.releaseLock()}}
  });
  return NH_GATEWAY_V2_INSTANCE;
}
function nhRequest_(origin,path,method,purpose,data){return nhGatewayV2_().request(origin,path,method,purpose,data)}
function nhHeader_(headers, name) {
  const lower = name.toLowerCase();
  for (const k in headers) if (k.toLowerCase() === lower) return headers[k];
  return '';
}

// 접근토큰: 24시간 유효. 스크립트 속성에 만료시각과 함께 캐시해 재사용한다(재발급은 보안 알림을 유발).
// Only locally defined codes and validated HTTP statuses may cross diagnostic boundaries.
const NH_DIAGNOSTIC_CODES=['NH_OK','NH_TOKEN','NH_CONFIG','NH_NETWORK','NH_JSON','NH_HTTP','NH_RSP','NH_PATH','NH_REFERENCE_UNAVAILABLE','NH_REFERENCE_INVALID','NH_IDENTITY_UNVERIFIED','NH_IDENTITY_AMBIGUOUS','NH_CURRENCY_MISMATCH','NH_SYMBOL_MISMATCH','NH_NO_BLOCK','NH_NO_PRICE','NH_CONTRACT','NH_CONTRACT_CODE','NH_CONTRACT_NAME','NH_CONTRACT_EXPIRY','NH_OBSERVATION','NH_STALE','NH_UNSUPPORTED','NH_UPSTREAM','NH_SPEC_OK','NH_SPEC_FAILED','NH_ACCOUNTS_OK','NH_DOMESTIC_OK','NH_OVERSEAS_OK','NH_FUTURE_OK'];
function nhSafeDiagnostic_(error) {
  const code=error&&NH_DIAGNOSTIC_CODES.indexOf(error.safeCode)>=0?error.safeCode:'NH_UPSTREAM';
  const http=error&&Number.isInteger(error.safeHttp)&&error.safeHttp>=100&&error.safeHttp<=599?error.safeHttp:null;
  return {code:code,http:http};
}
function nhFailure_(code,http) {
  const safe=nhSafeDiagnostic_({safeCode:code,safeHttp:http});
  const error=new Error(safe.code+(safe.http?' / HTTP '+safe.http:''));
  error.safeCode=safe.code;error.safeHttp=safe.http;return error;
}
function nhSafeErrorText_(error){const d=nhSafeDiagnostic_(error);return d.code+(d.http?' / HTTP '+d.http:'')}
function nhLog_(code,http){Logger.log('NH_DIAGNOSTIC / '+nhSafeErrorText_({safeCode:code,safeHttp:http}))}
function nhRspCode_(value){return ['0','0000','00000','00166','00218','PARSE'].indexOf(value)>=0?value:value?'UNRECOGNIZED':null}
function nhAssertResponse_(r){
  if(!r||r.http!==200)throw nhFailure_('NH_HTTP',r&&r.http);
  const b=r.body;if(!b||typeof b!=='object'||Array.isArray(b)||b.rsp_cd==='PARSE')throw nhFailure_('NH_JSON',r.http);
  const code=String(b.rsp_cd||'');if(code&&!/^0+$/.test(code)&&code!=='00166'&&code!=='00218')throw nhFailure_('NH_RSP',r.http);
}
function nhToken_(force,rejectedBearer) {
  try{return nhLoadToken_(force,rejectedBearer)}catch(error){const d=nhSafeDiagnostic_(error);throw nhFailure_(d.code==='NH_UPSTREAM'?'NH_TOKEN':d.code,d.http)}
}
function nhLoadToken_(force,rejectedBearer){return nhGatewayV2_().token(force,rejectedBearer)}
function nhReadCall_(path,input,opt){return nhGatewayV2_().read(path,input,opt,(force,rejectedBearer)=>nhToken_(force,rejectedBearer))}
function nhCall_(path,input,opt){try{return nhReadCall_(path,input,opt)}catch(error){const d=nhSafeDiagnostic_(error);throw nhFailure_(d.code==='NH_UPSTREAM'?'NH_NETWORK':d.code,d.http)}}

// ---------- 진단 함수 (편집기에서 선택해 ▶ 실행, 실행 로그 확인) ----------

// 1) 토큰 발급 확인 (토큰 값은 출력하지 않음)
function nhTestToken() {
  try{nhToken_(false);nhLog_('NH_OK')}catch(error){const d=nhSafeDiagnostic_(error);nhLog_(d.code,d.http)}
}

// 2) 계좌 목록 호출 상태만 확인 (식별값·수량·원문 메시지 출력 금지)
function nhTestAccounts() {
  try{const r=nhCall_('/n2/acctinfo',{});nhAssertResponse_(r);nhLog_('NH_ACCOUNTS_OK',r.http)}catch(error){const d=nhSafeDiagnostic_(error);nhLog_(d.code,d.http)}
}

// 3) 선물 시세(주간) 호출 형식 탐색: 코스피200(대조군)과 코스닥150 월물 코드 후보를 하나씩 시험한다.
//    결과에는 안전한 상태 코드만 남긴다.
function nhProbeFutQuote() {
  const candidates = [
    ['코스피200 대조', 'KR4A016C0004'],
    ['코스피200 대조', 'A016C000'],
    ['코스닥150 후보', 'KR4A066C0003'],
    ['코스닥150 후보', 'A066C000']
  ];
  candidates.forEach(function (c) {
    try{const r=nhCall_('/krfuture/quote/v1/day',{iem_cd:c[1]});nhAssertResponse_(r);nhLog_('NH_FUTURE_OK',r.http)}catch(error){const d=nhSafeDiagnostic_(error);nhLog_(d.code,d.http)}
  });
}

// ---------- 명세 확인용 (공개 명세만 읽음: 키·토큰·계좌 정보 없이 실행됨) ----------

// 명세 파일 내려받기: 일시적 오류가 나면 잠시 쉬었다가 최대 4번까지 다시 시도
function nhFetchSpec_(g) {
  const path='/openapi-docs/'+g+'/openapi.json';
  nhGatewayV2_().validate('https://www.nhplug.com',path,'get','spec');
  for (let i = 1; i <= 4; i++) {
    try {
      const res = nhRequest_('https://www.nhplug.com',path,'get','spec');
      return JSON.parse(res.getContentText());
    } catch (e) {
      nhLog_('NH_SPEC_FAILED');
      if(e&&e.safeCode==='NH_HTTP'&&e.safeHttp>=300&&e.safeHttp<400)return null;
      if (i < 4) Utilities.sleep(2500 * i);
    }
  }
  return null;
}

// groups = { 그룹명: [경로 정규식, ...] } — 그룹별로 시세·조회 경로 목록을 찍고,
// 원문 명세 대신 로드 상태만 기록한다.
function nhDumpGroups_(groups) {
  Object.keys(groups).forEach(function (g) {
    const spec = nhFetchSpec_(g);
    if (!spec) return;
    // The specification is upstream content too: never dump descriptions or field names.
    nhLog_('NH_SPEC_OK');
  });
}

// 4) 1차 명세 요약 (이미 실행해 로그를 받았습니다)
function nhDumpSpec() {
  nhDumpGroups_({
    krfuture: [/\/krfuture\/quote\/v1\/(day|daily)$/],
    krstock:  [/\/krstock\/quote\/v1\/currentPrice$/, /\/krstock\/inquiry\/v1\/balance$/],
    gbstock:  [/\/gbstock\/quote\/v1\/[^/]*(current|price)[^/]*$/i, /\/gbstock\/inquiry\/v1\/balance$/]
  });
}

// 5) 2차 명세 요약: 지수·환율·해외선물·시장 수급을 NH로 받을 수 있는지 확인
//    - krstock period / currentInvestor : 국내 지수나 시장 수급이 들어 있는지
//    - gbstock symbolIndexFxPeriod / period : 해외 지수·환율이 들어 있는지
//    - gbfuture 현재가 : 나스닥·S&P·유가 선물 등을 받을 수 있는지
function nhDumpSpec2() {
  nhDumpGroups_({
    krstock:  [/\/krstock\/quote\/v1\/(period|currentInvestor)$/],
    gbstock:  [/\/gbstock\/quote\/v1\/(symbolIndexFxPeriod|period)$/],
    gbfuture: [/\/gbfuture\/quote\/v1\/[^/]*(current|price)[^/]*$/i]
  });
}

// ---------- 대시보드용: 선물 시세 (5단계) ----------

// 한국 시간 기준 현재 시각
function nhKstNow_() {
  const p = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-M-d-H-m').split('-').map(Number);
  return { y: p[0], m: p[1], d: p[2], hh: p[3], mm: p[4] };
}

// 매월 둘째 목요일(선물 최종거래일)의 날짜
function nhSecondThursday_(y, m) {
  const dow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();   // 0=일요일
  return 1 + ((4 - dow + 7) % 7) + 7;
}

// 가장 가까운 분기월(3·6·9·12) 선물 코드. 상품 앞부분 A01=코스피200, A06=코스닥150.
// 형식: 앞부분 + 연도 끝 한 자리 + 월(1~9, A=10, B=11, C=12) + 000  예) 2026년 12월물 → A066C000
// 최종거래일 15:45 이후에는 다음 분기월로 넘어간다.
function nhFutCode_(prefix, now) {
  const n = now || nhKstNow_();
  const QM = [3, 6, 9, 12];
  for (let add = 0; add < 3; add++) {
    const y = n.y + add;
    for (let i = 0; i < QM.length; i++) {
      const m = QM[i], ed = nhSecondThursday_(y, m);
      const valid = y > n.y || m > n.m || (m === n.m && (n.d < ed || (n.d === ed && n.hh * 60 + n.mm < 945)));
      if (valid) return prefix + (y % 10) + '123456789ABC'.charAt(m - 1) + '000';
    }
  }
  throw nhFailure_('NH_CONTRACT');
}

function nhNum_(v) {
  const n = parseFloat(String(v == null ? '' : v).replace(/[,+\s]/g, ''));
  return isFinite(n) ? n : null;
}

// 선물 시세 응답 → {p 현재가, prev 전일 기준, basis 베이시스, t 시각, name, code, dir 등락 판정 근거}
// 공식 부호 1·2·6·7 상승 / 4·5·8·9 하락 / 0·3 보합.
// 부호가 없으면 음수 등락폭 또는 기준가와 비교하며 근거가 없으면 미확인 처리한다.
function nhFutNorm_(o0, o1) {
  const p = nhNum_(o0.prpr);
  if (p == null || p <= 0) return null;
  const vr = nhNum_(o0.vrss), sd = nhNum_(o0.sdpr);
  const sg = String(o0.sign == null ? '' : o0.sign).trim();
  let dir = 0, how = '';
  if (/^(4|5|8|9|-|▼|하락|하한)$/.test(sg)) { dir = -1; how = 'sign'; }
  else if (/^(1|2|6|7|\+|▲|상승|상한)$/.test(sg)) { dir = 1; how = 'sign'; }
  else if (sg === '3' || sg === '0' || /보합/.test(sg)) { dir = 0; how = 'sign'; }
  else if (vr != null && vr < 0) { dir = -1; how = 'vrss'; }
  else if (sd != null && sd > 0 && Math.abs(p - sd) > 1e-9) { dir = p > sd ? 1 : -1; how = 'sdpr'; }
  else if(vr===0){dir=0;how='vrss'}else return null;
  let prev;
  if (vr != null) prev = (vr === 0) ? p : p - dir * Math.abs(vr);
  else if (sd != null && sd > 0) prev = sd;
  else return null;
  const unas = o1 ? nhNum_(o1.unas_prpr) : null;
  const basis = unas != null ? p - unas : nhNum_(o0.mrkt_basis);
  return { p: p, prev: prev, basis: basis, t: String(o0.bsop_hour || ''), name: String(o0.iem_nm || ''), code: String(o0.iem_cd || '').trim(), dir: how };
}

// The day quote exposes only a clock, not the observation date. Verify A06
// against the same contract's last dated trade; never use the fetch date as a trade date.
function nhFutObserved_(requestCode,quote) {
  const r=nhCall_('/krfuture/quote/v1/dayPeriod',{iem_cd:requestCode,mrkt_div_cls_code:'F',array_cnt:'0001',maxavg:'000',gubun:'7',xtick:'001',today_cls_code:'0',out1_scale_change:'0',out2_scale_change:'0'});
  if(r.http!==200)throw nhFailure_('NH_HTTP',r.http);
  const h=r.body&&r.body.Output_0,rows=r.body&&r.body.Output_1;
  if(!h||h.iem_cd!==requestCode||!Array.isArray(rows)||rows.length!==1)throw nhFailure_('NH_OBSERVATION');
  const row=rows[0],day=String(row.bsop_date||''),time=String(row.bsop_time||'');
  if(!/^\d{8}$/.test(day)||!/^\d{6}$/.test(time))throw nhFailure_('NH_OBSERVATION');
  const y=Number(day.slice(0,4)),m=Number(day.slice(4,6)),d=Number(day.slice(6,8)),hh=Number(time.slice(0,2)),mm=Number(time.slice(2,4)),ss=Number(time.slice(4,6));
  const date=new Date(Date.UTC(y,m-1,d)),at=Date.UTC(y,m-1,d,hh-9,mm,ss);
  if(date.toISOString().slice(0,10).replace(/-/g,'')!==day||hh>23||mm>59||ss>59||!isFinite(at)||at>Date.now()+300000)throw nhFailure_('NH_OBSERVATION');
  if(Date.now()-at>4*86400000)throw nhFailure_('NH_STALE');
  const trade=nhFutNorm_({prpr:h.prpr,vrss:h.prdy_vrss,sign:h.prdy_vrss_sign}, {unas_prpr:h.unas_prpr});
  if(!trade||nhNum_(row.prpr)!==trade.p||Math.abs(trade.prev-quote.prev)>0.011)throw nhFailure_('NH_OBSERVATION');
  quote.p=trade.p;quote.prev=trade.prev;quote.basis=trade.basis;quote.volume=nhNum_(h.acml_vol);quote.turnover=nhNum_(h.acml_tr_pbmn);
  return at;
}

// ---------- Public futures shared cache (phase 1, approved 2026-12-11; revised after GPT review) ----------
// Holds only the public A01/A06 quote. Never account, holding, user or token data.
// Two entries per contract code: a short-lived entry for every session state and a
// separate post-close entry. There is no official settlement source here, so the post-close
// entry is a *verified observation* only (officialClose:false): an A06 quote whose verified
// trade time lies inside the session that just ended, read at least two minutes after that
// session closed. Every read, including the fallback after an NH failure and every wait for
// a concurrent read, re-validates contract code, request code, expiry, session and observation.
const NH_FUT_CACHE_V3={LIVE_OBSERVED_SECONDS:12,LIVE_UNOBSERVED_SECONDS:10,IDLE_SECONDS:60,UNCONFIRMED_SECONDS:60,
  CLOSE_REVALIDATE_MS:1800000,CLOSE_RETRY_MS:120000,CLOSE_MAX_SECONDS:21600,CLOSE_GRACE_MS:120000,IDLE_AFTER_OPEN_MS:600000,
  FLIGHT_SECONDS:8,FLIGHT_WAIT_MS:3000,FLIGHT_POLL_MS:250,STATS_SECONDS:21600};
// KST sessions: regular 08:45-15:45 and night 18:00-06:00, both starting on weekdays.
// There is no exchange holiday calendar; holidays surface as sessions without trades.
function nhFutSessions_(ms){
  const k=new Date(ms+9*3600000),list=[];
  for(let off=-4;off<=4;off++){
    const base=Date.UTC(k.getUTCFullYear(),k.getUTCMonth(),k.getUTCDate()+off)-9*3600000,day=new Date(base+9*3600000),dow=day.getUTCDay();
    if(dow<1||dow>5)continue;
    const ymd=day.toISOString().slice(0,10).replace(/-/g,'');
    list.push({kind:'DAY',id:'D'+ymd,startAt:base+525*60000,endAt:base+945*60000});
    list.push({kind:'NIGHT',id:'N'+ymd,startAt:base+1080*60000,endAt:base+1800*60000});
  }
  return list;
}
function nhFutSession_(ms){
  const list=nhFutSessions_(ms),current=list.filter(x=>x.startAt<=ms&&ms<x.endAt)[0];
  if(current)return current;
  const prev=list.filter(x=>x.endAt<=ms).sort((a,b)=>b.endAt-a.endAt)[0]||null;
  const next=list.filter(x=>x.startAt>ms).sort((a,b)=>a.startAt-b.startAt)[0];
  return {kind:'CLOSED',id:'C'+next.startAt,startAt:prev?prev.endAt:null,endAt:next.startAt,prev:prev};
}
function createNhFutureCacheV3_(deps){
  const C=NH_FUT_CACHE_V3;
  const safe=(fn,fallback)=>{try{return fn()}catch(e){return fallback}};
  const today=ms=>new Date(ms+9*3600000).toISOString().slice(0,10).replace(/-/g,'');
  const observed=q=>q&&Number.isSafeInteger(q.observedAt)&&q.observedAt>0?q.observedAt:null;
  const cap=(seconds,session,now)=>Math.max(1,Math.min(seconds,Math.floor((session.endAt-now)/1000)));
  // Reuse class of a freshly read quote. fetchStartedAt, not the finish time, decides a close observation.
  function classify(q,session,fetchStartedAt,now){
    const obs=observed(q);
    if(session.kind!=='CLOSED'){
      if(obs!==null&&obs>=session.startAt)return {cls:'LIVE_OBSERVED',ttl:cap(C.LIVE_OBSERVED_SECONDS,session,now)};
      if(obs!==null&&now-session.startAt>C.IDLE_AFTER_OPEN_MS)return {cls:'LIVE_IDLE',ttl:cap(C.IDLE_SECONDS,session,now)};
      return {cls:'LIVE_UNOBSERVED',ttl:cap(C.LIVE_UNOBSERVED_SECONDS,session,now)};
    }
    const prev=session.prev;
    if(obs!==null&&prev&&obs>=prev.startAt&&obs<=prev.endAt&&fetchStartedAt>=prev.endAt+C.CLOSE_GRACE_MS)
      return {cls:'CLOSED_VERIFIED_OBSERVATION',closeObserved:true,closes:prev.id,ttl:cap(C.CLOSE_MAX_SECONDS,session,now)};
    return {cls:'CLOSED_UNCONFIRMED',ttl:cap(C.UNCONFIRMED_SECONDS,session,now)};
  }
  function valid(entry,code,session,now,closeObs){
    const q=entry&&entry.q,obs=observed(q);
    if(!(q&&entry.v===4&&entry.code===code&&q.code===code&&q.requestCode==='K'+code&&q.contractVerified===true&&
      entry.session===session.id&&entry.expiry===q.expiry&&/^\d{8}$/.test(q.expiry)&&q.expiry>=today(now)&&
      Number.isSafeInteger(entry.cachedAt)&&entry.cachedAt<=now+5000&&now<entry.until&&
      (q.observedAt==null||obs!==null&&obs<=entry.cachedAt+300000)))return false;
    if(!closeObs)return entry.closeObserved!==true;
    const prev=session.prev;
    return entry.closeObserved===true&&session.kind==='CLOSED'&&!!prev&&entry.closes===prev.id&&obs!==null&&obs>=prev.startAt&&obs<=prev.endAt&&
      Number.isSafeInteger(entry.revalidateAt);
  }
  function load(cache,key,code,session,now,closeObs){
    if(!cache)return null;
    const raw=safe(()=>cache.get(key),null);if(typeof raw!=='string'||!raw)return null;
    const entry=safe(()=>JSON.parse(raw),null);return valid(entry,code,session,now,closeObs)?entry:null;
  }
  function out(entry,state,now){
    // officialClose is always false: no official settlement source is read here.
    return Object.assign({},entry.q,{sharedCache:{state:state,ageMs:Math.max(0,now-entry.cachedAt),cls:entry.cls,
      verifiedPostClose:entry.closeObserved===true,officialClose:false}});
  }
  // Meter, written on the source path only (hits stay one cache read). Not atomic, so every
  // field is a lower bound ("at least"). read<P> = logical quote reads; http<P> = actual NH
  // HTTP requests made during them (credential renewal, 401 retry and the A06 observation call included).
  function count(cache,now,fields){
    if(!cache)return;
    safe(()=>{
      const key='nhq_stats_v4_'+new Date(now+9*3600000).toISOString().slice(0,13).replace(/[-T]/g,'');
      const v=safe(()=>JSON.parse(cache.get(key)||'{}'),{})||{};
      Object.keys(fields).forEach(f=>{if(fields[f])v[f]=(Number(v[f])||0)+fields[f]});
      cache.put(key,JSON.stringify(v),C.STATS_SECONDS);
    });
  }
  function fetchOnce(cache,prefix,code,fresh){
    const startedAt=deps.now(),startSession=nhFutSession_(startedAt),h0=safe(()=>deps.httpCount(),null);
    let q;
    try{q=fresh(prefix,code)}
    finally{
      const h1=safe(()=>deps.httpCount(),null);
      count(cache,deps.now(),{['read'+prefix]:1,['http'+prefix]:Number.isSafeInteger(h0)&&Number.isSafeInteger(h1)&&h1>=h0?h1-h0:0});
    }
    const now=deps.now();
    return {q:q,startedAt:startedAt,startSession:startSession,session:nhFutSession_(now),now:now,codeNow:deps.code(prefix)};
  }
  function persist(cache,key,entry,now){
    if(cache)safe(()=>cache.put(key,JSON.stringify(entry),Math.max(1,Math.floor((entry.until-now)/1000))));
  }
  function read(prefix,fresh){
    const cache=safe(()=>deps.cache(),null);
    const keys=c=>({short:'nhq_shared_v4_'+c,close:'nhq_closeobs_v4_'+c,flight:'nhq_flight_v4_'+c});
    const flying=k=>!!(cache&&safe(()=>cache.get(k.flight),null));
    let code=deps.code(prefix),k=keys(code),now=deps.now(),session=nhFutSession_(now);
    // 1. A verified post-close observation of the session that just ended is reused first.
    let close=session.kind==='CLOSED'?load(cache,k.close,code,session,now,true):null;
    if(close&&(now<close.revalidateAt||flying(k)))return out(close,'CLOSE_OBSERVED',now);
    if(!close){
      const hit=load(cache,k.short,code,session,now,false);if(hit)return out(hit,'HIT',now);
      // 2. Single flight: wait briefly for another execution that is already reading. Each poll
      // re-checks the current contract, session and entry lifetime.
      if(flying(k)){
        let done=false;
        for(let waited=0;waited<C.FLIGHT_WAIT_MS;waited+=C.FLIGHT_POLL_MS){
          safe(()=>deps.sleep(C.FLIGHT_POLL_MS));now=deps.now();session=nhFutSession_(now);
          const current=deps.code(prefix);
          if(current!==code){count(cache,now,{rolledWait:1});code=current;k=keys(code);done=true;break}
          const got=(session.kind==='CLOSED'?load(cache,k.close,code,session,now,true):null)||load(cache,k.short,code,session,now,false);
          if(got){count(cache,now,{shared:1});return out(got,'SHARED',now)}
          if(!flying(k)){done=true;break}
        }
        if(!done)count(cache,deps.now(),{waitTimeout:1});
      }
    }
    // 3. Upstream read. The marker is advisory only (CacheService has no compare-and-set).
    if(cache)safe(()=>cache.put(k.flight,'1',C.FLIGHT_SECONDS));
    let r;
    try{
      r=fetchOnce(cache,prefix,code,fresh);
      if(r.codeNow!==code){
        // The month rolled during the read: the old contract's result is discarded, never returned.
        count(cache,r.now,{rolled:1});
        if(cache)safe(()=>cache.remove(k.flight));
        code=r.codeNow;k=keys(code);if(cache)safe(()=>cache.put(k.flight,'1',C.FLIGHT_SECONDS));
        r=fetchOnce(cache,prefix,code,fresh);
        if(r.codeNow!==code)throw nhFailure_('NH_CONTRACT');
      }
      if(!r.q||r.q.code!==code||r.q.requestCode!=='K'+code)throw nhFailure_('NH_CONTRACT_CODE');
    }catch(e){
      if(cache)safe(()=>cache.remove(k.flight));
      const n=deps.now();count(cache,n,{error:1});
      if(close){
        // Re-validate the earlier observation against the clock and contract as they are now.
        const s=nhFutSession_(n);
        if(deps.code(prefix)===close.code&&valid(close,close.code,s,n,true)){
          // Limited retry interval: the next requests reuse it instead of calling NH each time.
          close.revalidateAt=Math.min(close.until,n+C.CLOSE_RETRY_MS);
          persist(cache,keys(close.code).close,close,n);
          count(cache,n,{closeOnError:1});
          return out(close,'CLOSE_OBSERVED',n);
        }
        count(cache,n,{closeRejectedOnError:1});
      }
      throw e;
    }
    if(cache)safe(()=>cache.remove(k.flight));
    now=r.now;session=r.session;
    const c=classify(r.q,session,r.startedAt,now);
    const entry={v:4,q:r.q,code:code,expiry:r.q.expiry,session:session.id,cls:c.cls,closeObserved:c.closeObserved===true,closes:c.closes||null,
      cachedAt:now,until:now+c.ttl*1000,revalidateAt:c.closeObserved?now+C.CLOSE_REVALIDATE_MS:null};
    // A session boundary crossed during the read: answer once, never share, never a close.
    if(r.startSession.id!==session.id){
      count(cache,now,{sessionChanged:1});
      return out(Object.assign({},entry,{closeObserved:false,cls:'UNCACHED_SESSION_CHANGE'}),'MISS',now);
    }
    if(!valid(entry,code,session,now,entry.closeObserved)){count(cache,now,{rejected:1});return out(Object.assign({},entry,{closeObserved:false}),'MISS',now)}
    if(close&&close.code===code&&!entry.closeObserved&&valid(close,code,session,now,true)){
      // Revalidation produced no verified observation: keep serving the verified one.
      close.revalidateAt=Math.min(close.until,now+C.CLOSE_REVALIDATE_MS);persist(cache,k.close,close,now);
      count(cache,now,{closeKept:1});return out(close,'CLOSE_OBSERVED',now);
    }
    if(cache){
      const other=load(cache,entry.closeObserved?k.close:k.short,code,session,now,entry.closeObserved);
      if(other&&other.cachedAt>=r.startedAt)count(cache,now,{duplicate:1});
      if(close&&entry.closeObserved&&(close.q.p!==entry.q.p||close.q.observedAt!==entry.q.observedAt))count(cache,now,{corrected:1});
      safe(()=>cache.put(entry.closeObserved?k.close:k.short,JSON.stringify(entry),c.ttl));
    }
    return out(entry,'MISS',now);
  }
  return {read:read,session:nhFutSession_,classify:classify};
}
// 선물 1종목 조회: 공개 시세만 세션·월물별 공유 캐시를 거친다.
function nhFutQuote_(prefix) {
  if(!/^(A01|A06)$/.test(prefix))throw nhFailure_('NH_UNSUPPORTED');
  return createNhFutureCacheV3_({code:p=>nhFutCode_(p),cache:()=>CacheService.getScriptCache(),now:()=>Date.now(),
    sleep:ms=>Utilities.sleep(ms),httpCount:()=>NH_HTTP_FETCHES_}).read(prefix,nhFutQuoteFresh_);
}
// Editor-only meter for live call-count checks: lower-bound counts per KST hour, no identities.
// readA01/readA06 = logical source reads, httpA01/httpA06 = actual NH HTTP requests.
function nhFutCacheStats(){
  const cache=CacheService.getScriptCache(),now=Date.now(),rows=[];
  for(let h=0;h<6;h++){
    const key='nhq_stats_v4_'+new Date(now-h*3600000+9*3600000).toISOString().slice(0,13).replace(/[-T]/g,'');
    const raw=cache.get(key);if(raw)rows.push(key.slice(13)+' '+raw.replace(/[^\w{}:,"]/g,''));
  }
  Logger.log('NH_FUT_CACHE_STATS / '+(rows.join(' | ')||'none'));
}
// Contract name check. A06 and the long A01 form are unchanged. NH names the KOSPI200 front
// contract in a short form, e.g. '선물 2703월(kp)' (confirmed by nhFutDiag on TEST GAS,
// 2026-12-11): it is accepted for A01 only when its YYMM equals the verified expiry's YYMM.
// The product code (A01, returned code equal) and the expiry/month checks still apply.
function nhFutNameOk_(prefix,name,expiry){
  if(prefix==='A06')return /코스닥150|KOSDAQ150/i.test(name);
  if(/코스피200|KOSPI200/i.test(name))return true;
  const m=/^선물(\d{4})월(?:kp|\(kp\)|\[kp\])$/i.exec(name);
  return !!m&&/^\d{8}$/.test(expiry)&&m[1]===expiry.slice(2,6);
}
function nhFutQuoteFresh_(prefix,expectedCode) {
  if(!/^(A01|A06)$/.test(prefix))throw nhFailure_('NH_UNSUPPORTED');
  if(expectedCode!=null&&!new RegExp('^'+prefix+'[0-9][1-9ABC]000$').test(String(expectedCode)))throw nhFailure_('NH_CONTRACT_CODE');
  const code = expectedCode==null?nhFutCode_(prefix):String(expectedCode);
  // Official N2 PLUG day spec: 9-character request (e.g. KA0169000),
  // 8-character Output_0.iem_cd. Never mix provider code systems.
  const requestCode='K'+code;
  const r = nhCall_('/krfuture/quote/v1/day', { iem_cd: requestCode });
  const o0 = r.body && r.body.Output_0;
  if (r.http !== 200 || !o0 || typeof o0 !== 'object' || o0.prpr == null) {
    throw nhFailure_('NH_HTTP',r.http);
  }
  const nd = nhFutNorm_(o0, r.body.Output_1);
  if (!nd) { nhFutNoPriceDiag_(code,o0,r.body.Output_1); throw nhFailure_('NH_NO_PRICE'); }
  const name=String(o0.iem_nm||'').replace(/\s/g,''),expiry=String(o0.last_tr_date||'').trim();
  const nameOk=nhFutNameOk_(prefix,name,expiry);
  // The contract month must agree with the code: year digit at [3], month 1-9/A/B/C at [4].
  const monthOk=/^\d{8}$/.test(expiry)&&expiry.charAt(3)===code.charAt(3)&&'123456789ABC'.charAt(Number(expiry.slice(4,6))-1)===code.charAt(4);
  nhFutDiagRecord_(code,{codeOk:nd.code===code,nameOk:nameOk,monthOk:monthOk,expiry:/^\d{8}$/.test(expiry)?expiry:'',name:name,returnedCode:nd.code});
  if(nd.code!==code)throw nhFailure_('NH_CONTRACT_CODE');
  if(!nameOk)throw nhFailure_('NH_CONTRACT_NAME');
  if(!/^\d{8}$/.test(expiry))throw nhFailure_('NH_CONTRACT_EXPIRY');
  const expiryDate=new Date(Date.UTC(Number(expiry.slice(0,4)),Number(expiry.slice(4,6))-1,Number(expiry.slice(6,8))));
  if(expiryDate.toISOString().slice(0,10).replace(/-/g,'')!==expiry||expiry<Utilities.formatDate(new Date(),'Asia/Seoul','yyyyMMdd'))throw nhFailure_('NH_CONTRACT_EXPIRY');
  if(!monthOk)throw nhFailure_('NH_CONTRACT_EXPIRY');
  nd.expiry=expiry;nd.requestCode=requestCode;nd.product=prefix==='A06'?'KOSDAQ150_FUTURE':'KOSPI200_FUTURE';nd.contractVerified=true;nd.observedAt=null;nd.observationKind=null;nd.marketState='UNVERIFIED';nd.delayStatus='UNVERIFIED';nd.volume=nhNum_(o0.acml_vol);nd.turnover=nhNum_(o0.acml_tr_pbmn);if(prefix==='A06'){nd.observedAt=nhFutObserved_(requestCode,nd);nd.observationKind='trade'}nd.receivedAt=new Date().toISOString();
  return nd;
}

// Contract-identity diagnostic for public index futures (no account, token or user data).
// The instrument name is reduced to Hangul/Latin/digits and 32 chars; codes are public product codes.
function nhFutDiagRecord_(code,d){
  try{
    const clean=v=>String(v==null?'':v).replace(/[^가-힣A-Za-z0-9]/g,'').slice(0,32);
    CacheService.getScriptCache().put('nhq_diag_v1_'+clean(code).slice(0,8),JSON.stringify({at:new Date().toISOString(),code:clean(code).slice(0,8),returnedCode:clean(d.returnedCode).slice(0,8),
      codeOk:!!d.codeOk,nameOk:!!d.nameOk,monthOk:!!d.monthOk,expiry:clean(d.expiry).slice(0,8),name:clean(d.name)}),21600);
  }catch(e){}
}
// TEST diagnostics for NH_NO_PRICE: only field presence and value class (never a value, the
// response text, account data or credentials). Classes: absent, null, empty, pos, zero, neg, text.
function nhFutFieldClass_(o,k){
  if(!o||typeof o!=='object'||!Object.prototype.hasOwnProperty.call(o,k))return 'absent';
  const v=o[k];if(v==null)return 'null';
  const t=typeof v,s=String(v).trim();if(!s)return t.charAt(0)+':empty';
  const n=nhNum_(v);if(n==null)return t.charAt(0)+':text'+Math.min(s.length,99);
  return t.charAt(0)+':'+(n>0?'pos':n<0?'neg':'zero');
}
function nhFutNoPriceDiag_(code,o0,o1){
  try{
    const c=String(code||'').replace(/[^A-Z0-9]/g,'').slice(0,8),f={};
    ['prpr','vrss','sign','sdpr','mrkt_basis','bsop_hour','last_tr_date','iem_cd'].forEach(k=>{f[k]=nhFutFieldClass_(o0,k)});
    const sg=o0&&o0.sign!=null?String(o0.sign).trim():'';
    f.signKnown=/^(0|1|2|3|4|5|6|7|8|9|\+|-|▼|▲|하락|하한|상승|상한|보합)$/.test(sg);
    f.o1=o1&&typeof o1==='object'?'object':o1==null?'absent':'other';f.o1unas=nhFutFieldClass_(o1,'unas_prpr');
    f.codeOk=!!o0&&String(o0.iem_cd||'').trim()===c;f.fields=o0&&typeof o0==='object'?Object.keys(o0).length:0;
    CacheService.getScriptCache().put('nhq_nop_v1_'+c,JSON.stringify({at:new Date().toISOString(),code:c,f:f}),21600);
  }catch(e){}
}
function nhFutDiag(){
  const cache=CacheService.getScriptCache(),rows=[];
  ['A01','A06'].forEach(p=>{const code=nhFutCode_(p),raw=cache.get('nhq_diag_v1_'+code),nop=cache.get('nhq_nop_v1_'+code);rows.push(code+' '+(raw||'none')+' noPrice='+(nop||'none'))});
  Logger.log('NH_FUT_DIAG / '+rows.join(' | '));
}

// 대시보드 요청 처리: 로그인한 사용자만. items = [{k:'k3', t:'fut', c:'A01'}, ...]
function handleNhQuotes(token, items) {
  if (!sessionUser_(token)) return jsonResponse({ success: false, message: '로그인이 필요합니다. 다시 로그인하세요.' });
  if (!Array.isArray(items) || !items.length || items.length > 40) {
    return jsonResponse({ success: false, message: '요청 형식 오류' });
  }
  const data = {}, errors = {};
  items.forEach(function (it) {
    const k = String((it && it.k) || '').slice(0, 24);
    if (!k) return;
    try {
      if (it.t === 'fut' && /^A0[0-9]$/.test(String(it.c))) data[k] = nhFutQuote_(String(it.c));
      else throw nhFailure_('NH_UNSUPPORTED');
    } catch (e) {
      errors[k] = nhSafeErrorText_(e);
    }
  });
  return jsonResponse({ success: true, data: data, errors: errors });
}

// 편집기 시험은 조회 성공/실패 코드만 기록한다.
function nhTestFutures() {
  ['A01', 'A06'].forEach(function (pf) {
    try {
      const q = nhFutQuote_(pf);
      nhLog_('NH_FUTURE_OK');
    } catch (e) {const d=nhSafeDiagnostic_(e);nhLog_(d.code,d.http)}
  });
}

// ---------- 일반계좌 잔고 조회 전용 (ISA·연금저축·IRP 및 모의계좌 제외) ----------
// 계좌번호는 서버 안에서만 사용하고 브라우저에는 끝 4자리만 전달한다.
function nhReadPaged_(path,input,maxPages){return nhAccountServiceV2_().page(path,input,maxPages)}
function nhAccountBalance_(acctNo,acctType){return nhAccountServiceV2_().balance(acctNo)}

function handleNhAccounts(token) {
  if (!sessionUser_(token)) return jsonResponse({ success: false, message: '로그인이 필요합니다. 다시 로그인하세요.' });
  try {
    const r = nhCall_('/n2/acctinfo', {});
    nhAssertResponse_(r);
    const all = Array.isArray(r.body && r.body.Output_0) ? r.body.Output_0 : [];
    // acct_type 01/02만 운영 일반계좌. 03 모의투자는 이번 화면에서 제외.
    const seen = {};
    const accounts = all.filter(function (a) {
      const no = String(a.acct_no || ''), type = String(a.acct_type || '');
      if (!no || !/^(01|02)$/.test(type) || seen[no]) return false;
      seen[no] = true; return true;
    }).map(function (a) {
      const no = String(a.acct_no);
      const data = nhAccountBalance_(no, String(a.acct_type));
      const accountKey=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,token+'|'+no).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
      return {accountKey:accountKey,acctType:String(a.acct_type),domestic:data.domestic,
        overseas: data.overseas, errors: data.errors };
    });
    return jsonResponse({ success: true,gatewayVersion:2,capabilities:nhAccountCapabilitiesV2_(),accounts: accounts, excludedMockCount: all.filter(function (a) { return String(a.acct_type) === '03'; }).length,
      updatedAt: Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss') });
  } catch (e) {
    return jsonResponse({success:false,code:nhSafeDiagnostic_(e).code,message:nhSafeErrorText_(e)});
  }
}

// 편집기 진단: 계좌 식별값(끝자리 포함), 종목, 금액, 원문 오류를 기록하지 않는다.
function nhTestAccountBalances() {
  try{
  const r = nhCall_('/n2/acctinfo', {});
  nhAssertResponse_(r);
  const all = Array.isArray(r.body && r.body.Output_0) ? r.body.Output_0 : [];
  all.filter(function (a) { return /^(01|02)$/.test(String(a.acct_type)); }).forEach(function (a) {
    const x = nhAccountBalance_(String(a.acct_no), String(a.acct_type));
    nhLog_(x.domestic?'NH_DOMESTIC_OK':'NH_UPSTREAM');nhLog_(x.overseas?'NH_OVERSEAS_OK':'NH_UPSTREAM');
  });
  }catch(error){const d=nhSafeDiagnostic_(error);nhLog_(d.code,d.http)}
}


// ---------- 외부계좌 종목의 NH PLUG 국내주식/ETF 현재가 조회 전용 ----------
// 공식 currentPrice 명세의 현재가는 stck_prpr. 기존 응답 필드도 양수인 경우에만 호환한다.
function nhExternalPrice_(o) {
  const fields=['stck_prpr','now_pr','cur_pr','prpr','trd_pr'];
  for(let i=0;i<fields.length;i++) {
    const text=String(o[fields[i]]==null?'':o[fields[i]]).replace(/[,\s]/g,'');
    if(!/^\+?\d+(?:\.\d+)?$/.test(text))continue;
    const n=Number(text);if(isFinite(n)&&n>0)return n;
  }
  return null;
}
// 대시보드 조회처 후보용: 전일대비(부호 반영)·등락률·거래대금. 읽을 수 없으면 넣지 않는다.
function nhExternalChange_(o) {
  const num=function(v){const t=String(v==null?'':v).replace(/[,\s]/g,'');return /^[+-]?\d+(?:\.\d+)?$/.test(t)?Number(t):null};
  const sign=String(o.prdy_vrss_sign==null?'':o.prdy_vrss_sign).trim(),down=sign==='4'||sign==='5',flat=sign==='3';
  const diff=num(o.prdy_vrss),rate=num(o.prdy_ctrt),value=num(o.acml_tr_pbmn),out={};
  if(diff!=null&&(flat||down||/^[12]$/.test(sign)))out.diff=flat?0:down?-Math.abs(diff):Math.abs(diff);
  if(rate!=null&&out.diff!=null)out.rate=flat?0:down?-Math.abs(rate):Math.abs(rate);
  if(value!=null&&value>=0)out.value=value;
  return out;
}
function handleNhExternalQuotes(token, codes) {
  if(!sessionUser_(token))return jsonResponse({success:false,code:'AUTH_REQUIRED',layer:'gas',message:'로그인이 필요합니다.'});
  if(!Array.isArray(codes)||!codes.length||codes.length>40)return jsonResponse({success:false,code:'INVALID_CODES',layer:'gas',message:'종목코드는 1~40개까지 요청할 수 있습니다.'});
  const prices=Object.create(null),errors=Object.create(null),diagnostics=Object.create(null),seen=Object.create(null);
  codes.forEach(function(raw,index){
    const code=String(raw==null?'':raw).trim();
    const diagnosticKey=/^[A-Z0-9]{6}$/.test(code)?code:'invalid_'+(index+1);
    function reject(reason,layer,http,rsp,fields){
      http=Number.isInteger(http)&&http>=100&&http<=599?http:null;
      const diagnostic={layer:layer,code:reason,http:http==null?null:http,rspCode:rsp||null,fields:fields||[]};
      diagnostics[diagnosticKey]=diagnostic;
      errors[diagnosticKey]=layer+' / '+reason+(http?' / HTTP '+http:'')+(rsp?' / rsp_cd '+rsp:'');
    }
    if(!/^[A-Z0-9]{6}$/.test(code)){reject('INVALID_SYMBOL','gas');return}
    if(seen[code])return;seen[code]=true;
    try{
      const r=nhCall_('/krstock/quote/v1/currentPrice',{market_cd:'UNT',iem_cd:code});
      const body=r.body||{},block=body.Output_0;
      const o=Array.isArray(block)?(block.find(x=>x&&String(x.iem_cd||'').trim()===code)||block[0]||{}):(block||{});
      const fields=Object.keys(o).filter(k=>['stck_prpr','now_pr','cur_pr','prpr','trd_pr','iem_cd','iem_nm'].indexOf(k)>=0);
      const rawRsp=String(body.rsp_cd==null?'':body.rsp_cd).trim();
      const rsp=nhRspCode_(rawRsp);
      if(r.http!==200){reject('NH_HTTP','nh',r.http,rsp,fields);return}
      if(rsp==='PARSE'){reject('GAS_UPSTREAM_JSON','gas',r.http,rsp,fields);return}
      if(rsp&&!/^0+$/.test(rsp)&&rsp!=='00166'){reject('NH_RSP','nh',r.http,rsp,fields);return}
      if(!block||Array.isArray(block)&&!block.length){reject('NH_NO_BLOCK','nh',r.http,rsp,fields);return}
      if(o.iem_cd&&String(o.iem_cd).trim()!==code){reject('NH_SYMBOL_MISMATCH','nh',r.http,rsp,fields);return}
      const price=nhExternalPrice_(o);
      if(price==null){reject('NH_NO_PRICE','nh',r.http,rsp,fields);return}
      prices[code]=Object.assign({price:price,name:String(o.iem_nm||''),updatedAt:Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM-dd HH:mm:ss')},nhExternalChange_(o));
    }catch(error){
      // Upstream exceptions can contain URLs with credentials. Classify; never echo them.
      const tokenFailure=/토큰|TOKEN|APP_KEY|APP_SECRET|oauth/i.test(String(error&&error.message||''));
      reject(tokenFailure?'GAS_TOKEN':'GAS_UPSTREAM','gas');
    }
  });
  return jsonResponse({success:true,prices:prices,errors:errors,diagnostics:diagnostics,updatedAt:Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM-dd HH:mm:ss')});
}

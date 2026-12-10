// ===== Nhplug.gs : NH투자증권(나무) PLUG 오픈API — 시세·계좌 "조회 전용" =====
// 스크립트 속성(프로젝트 설정 > 스크립트 속성)에 아래 두 개를 직접 입력하세요. 코드·채팅에 적지 마세요.
//   NHPLUG_APP_KEY, NHPLUG_APP_SECRET
// 이 파일의 함수는 편집기에서 직접 실행하는 진단용입니다. doGet/doPost에 연결하기 전까지
// /exec 주소로는 호출되지 않습니다(계좌 정보 노출 방지).

// Thin UI compatibility adapters. All outbound NH traffic lives in NhGatewayV2.gs.
let NH_GATEWAY_V2_INSTANCE;
function nhGatewayV2_(){
  if(!NH_GATEWAY_V2_INSTANCE)NH_GATEWAY_V2_INSTANCE=createNhGatewayV2_({
    fetch:(url,options)=>UrlFetchApp.fetch(url,options),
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

// ---------- Public futures shared cache (phase 1, approved 2026-12-11) ----------
// Holds only the public A01/A06 quote. Never account, holding, user or token data.
// The key is the contract code; each entry also carries the KST session, expiry and
// observation, and is re-validated on every read so an old quote is never served as live.
const NH_FUT_CACHE_V2={LIVE_SECONDS:12,IDLE_SECONDS:60,FINAL_SECONDS:1800,FLIGHT_SECONDS:8,FLIGHT_WAIT_MS:3000,FLIGHT_POLL_MS:250};
// KST sessions: regular 08:45-15:45 on weekdays, night 18:00-06:00 (weekday start).
// Exchange holidays have no calendar here; an A06 quote with no trade in the open
// session is treated as idle (holiday or halt) and kept 60 s, never as a final close.
function nhFutSession_(ms){
  const k=new Date(ms+9*3600000),dow=k.getUTCDay(),min=k.getUTCHours()*60+k.getUTCMinutes();
  const at=(off,minutes)=>Date.UTC(k.getUTCFullYear(),k.getUTCMonth(),k.getUTCDate()+off,0,minutes)-9*3600000;
  const ymd=t=>new Date(t+9*3600000).toISOString().slice(0,10).replace(/-/g,''),weekday=d=>d>=1&&d<=5;
  if(weekday(dow)&&min>=525&&min<945)return {kind:'DAY',id:'D'+ymd(at(0,0)),startAt:at(0,525),endAt:at(0,945)};
  if(weekday(dow)&&min>=1080)return {kind:'NIGHT',id:'N'+ymd(at(0,0)),startAt:at(0,1080),endAt:at(1,360)};
  if(weekday((dow+6)%7)&&min<360)return {kind:'NIGHT',id:'N'+ymd(at(-1,0)),startAt:at(-1,1080),endAt:at(0,360)};
  for(let off=0;off<5;off++){
    const d=(dow+off)%7;if(!weekday(d))continue;
    for(const m of [525,1080]){const open=at(off,m);if(open>ms)return {kind:'CLOSED',id:'C'+open,startAt:null,endAt:open}}
  }
  return {kind:'CLOSED',id:'C?',startAt:null,endAt:ms+NH_FUT_CACHE_V2.FINAL_SECONDS*1000};
}
function createNhFutureCacheV2_(deps){
  const C=NH_FUT_CACHE_V2;
  const safe=(fn,fallback)=>{try{return fn()}catch(e){return fallback}};
  const today=ms=>new Date(ms+9*3600000).toISOString().slice(0,10).replace(/-/g,'');
  function ttlSeconds(session,q,now){
    if(session.kind==='CLOSED')return Math.max(1,Math.min(C.FINAL_SECONDS,Math.floor((session.endAt-now)/1000)));
    const idle=Number.isSafeInteger(q.observedAt)&&q.observedAt<session.startAt&&now-session.startAt>600000;
    return Math.max(1,Math.min(idle?C.IDLE_SECONDS:C.LIVE_SECONDS,Math.floor((session.endAt-now)/1000)));
  }
  function valid(entry,code,session,now){
    const q=entry&&entry.q;
    return !!(q&&entry.v===2&&entry.code===code&&q.code===code&&q.requestCode==='K'+code&&q.contractVerified===true&&
      entry.session===session.id&&entry.expiry===q.expiry&&/^\d{8}$/.test(q.expiry)&&q.expiry>=today(now)&&
      Number.isSafeInteger(entry.cachedAt)&&entry.cachedAt<=now+5000&&now<entry.until&&
      (q.observedAt==null||Number.isSafeInteger(q.observedAt)&&q.observedAt<=entry.cachedAt+300000));
  }
  function load(cache,key,code,session,now){
    if(!cache)return null;
    const raw=safe(()=>cache.get(key),null);if(typeof raw!=='string'||!raw)return null;
    const entry=safe(()=>JSON.parse(raw),null);return valid(entry,code,session,now)?entry:null;
  }
  function out(entry,state,now){
    return Object.assign({},entry.q,{sharedCache:{state:state,ageMs:Math.max(0,now-entry.cachedAt),session:entry.kind,final:entry.kind==='CLOSED'}});
  }
  function read(prefix,fetchFresh){
    const code=deps.code(prefix),key='nhq_shared_v2_'+code,flight='nhq_flight_v2_'+code;
    const cache=safe(()=>deps.cache(),null);
    let now=deps.now(),session=nhFutSession_(now),hit=load(cache,key,code,session,now);
    if(hit)return out(hit,'HIT',now);
    // Single flight: a request that finds another one fetching waits briefly for its result.
    if(cache&&safe(()=>cache.get(flight),null)){
      for(let waited=0;waited<C.FLIGHT_WAIT_MS;waited+=C.FLIGHT_POLL_MS){
        safe(()=>deps.sleep(C.FLIGHT_POLL_MS));now=deps.now();session=nhFutSession_(now);
        hit=load(cache,key,code,session,now);if(hit)return out(hit,'SHARED',now);
        if(!safe(()=>cache.get(flight),null))break;
      }
    }
    if(cache)safe(()=>cache.put(flight,'1',C.FLIGHT_SECONDS));
    let q;
    try{q=fetchFresh(prefix)}finally{if(cache)safe(()=>cache.remove(flight))}
    now=deps.now();session=nhFutSession_(now);
    const ttl=ttlSeconds(session,q,now);
    const entry={v:2,q:q,code:code,expiry:q.expiry,session:session.id,kind:session.kind,cachedAt:now,until:now+ttl*1000};
    // A contract that rolled or failed validation while fetching is returned once but never shared.
    if(cache&&valid(entry,code,session,now)&&deps.code(prefix)===code)safe(()=>cache.put(key,JSON.stringify(entry),ttl));
    return out(entry,'MISS',now);
  }
  return {read:read,session:nhFutSession_,ttlSeconds:ttlSeconds};
}
// 선물 1종목 조회: 공개 시세만 세션·월물별 공유 캐시를 거친다.
function nhFutQuote_(prefix) {
  if(!/^(A01|A06)$/.test(prefix))throw nhFailure_('NH_UNSUPPORTED');
  return createNhFutureCacheV2_({code:p=>nhFutCode_(p),cache:()=>CacheService.getScriptCache(),now:()=>Date.now(),
    sleep:ms=>Utilities.sleep(ms)}).read(prefix,nhFutQuoteFresh_);
}
function nhFutQuoteFresh_(prefix) {
  if(!/^(A01|A06)$/.test(prefix))throw nhFailure_('NH_UNSUPPORTED');
  const code = nhFutCode_(prefix);
  // Official N2 PLUG day spec: 9-character request (e.g. KA0169000),
  // 8-character Output_0.iem_cd. Never mix provider code systems.
  const requestCode='K'+code;
  const r = nhCall_('/krfuture/quote/v1/day', { iem_cd: requestCode });
  const o0 = r.body && r.body.Output_0;
  if (r.http !== 200 || !o0 || typeof o0 !== 'object' || o0.prpr == null) {
    throw nhFailure_('NH_HTTP',r.http);
  }
  const nd = nhFutNorm_(o0, r.body.Output_1);
  if (!nd) throw nhFailure_('NH_NO_PRICE');
  const name=String(o0.iem_nm||'').replace(/\s/g,''),expiry=String(o0.last_tr_date||'').trim();
  if(nd.code!==code)throw nhFailure_('NH_CONTRACT_CODE');
  if(!(prefix==='A06'?/코스닥150|KOSDAQ150/i:/코스피200|KOSPI200/i).test(name))throw nhFailure_('NH_CONTRACT_NAME');
  if(!/^\d{8}$/.test(expiry))throw nhFailure_('NH_CONTRACT_EXPIRY');
  const expiryDate=new Date(Date.UTC(Number(expiry.slice(0,4)),Number(expiry.slice(4,6))-1,Number(expiry.slice(6,8))));
  if(expiryDate.toISOString().slice(0,10).replace(/-/g,'')!==expiry||expiry<Utilities.formatDate(new Date(),'Asia/Seoul','yyyyMMdd'))throw nhFailure_('NH_CONTRACT_EXPIRY');
  nd.expiry=expiry;nd.requestCode=requestCode;nd.product=prefix==='A06'?'KOSDAQ150_FUTURE':'KOSPI200_FUTURE';nd.contractVerified=true;nd.observedAt=null;nd.observationKind=null;nd.marketState='UNVERIFIED';nd.delayStatus='UNVERIFIED';nd.volume=nhNum_(o0.acml_vol);nd.turnover=nhNum_(o0.acml_tr_pbmn);if(prefix==='A06'){nd.observedAt=nhFutObserved_(requestCode,nd);nd.observationKind='trade'}nd.receivedAt=new Date().toISOString();
  return nd;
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
      prices[code]={price:price,name:String(o.iem_nm||''),updatedAt:Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM-dd HH:mm:ss')};
    }catch(error){
      // Upstream exceptions can contain URLs with credentials. Classify; never echo them.
      const tokenFailure=/토큰|TOKEN|APP_KEY|APP_SECRET|oauth/i.test(String(error&&error.message||''));
      reject(tokenFailure?'GAS_TOKEN':'GAS_UPSTREAM','gas');
    }
  });
  return jsonResponse({success:true,prices:prices,errors:errors,diagnostics:diagnostics,updatedAt:Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM-dd HH:mm:ss')});
}

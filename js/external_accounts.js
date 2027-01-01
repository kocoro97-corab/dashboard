/* ===== 외부계좌 통합: ISA / 연금저축 / IRP =====
 * 이미지 OCR은 브라우저 Tesseract.js에서 수행. OCR 값은 사용자가 확인·수정한 뒤 GAS 시트에 저장.
 * NH PLUG는 국내주식/ETF 현재가 조회만 사용. 주문 경로/기능 없음.
 */
let EXT_ASSETS=[];
let EXT_PRICES={};
let EXT_AUTO_TIMER=null,EXT_AUTO_EPOCH=0,EXT_AUTO_RUN=null;
let EXT_PRICE_BUSY=false;
let EXT_PRICE_PENDING=false;
let EXT_RUN_ID=0;
let EXT_MASTER=null,EXT_MASTER_ERROR='',EXT_MASTER_RECEIVED_AT=0,EXT_MASTER_SOURCE_AT=0,EXT_MASTER_PENDING=null;
let EXT_SAVED_REV=null,EXT_SAVED_ROWS=[],EXT_UNDO=[],EXT_HISTORY=[];
let EXT_DRAFT_VERSION=0,EXT_LOAD_RUN=0;
function extRows(rows){return rows.map(x=>{const row={accountType:x.accountType,code:String(x.code||''),name:String(x.name||''),quantity:ExternalCore.number(x.quantity),avgPrice:ExternalCore.number(x.avgPrice),source:x.source||'manual'};if(x.accountId)row.accountId=x.accountId;return row})}
function extCheckpoint(){EXT_DRAFT_VERSION++;EXT_UNDO.push(extRows(EXT_ASSETS));if(EXT_UNDO.length>10)EXT_UNDO.shift();extStoreControls()}
function undoExternalChange(){if(!EXT_UNDO.length)return;EXT_DRAFT_VERSION++;EXT_ASSETS=EXT_UNDO.pop();renderExternalAssets();showExternalSaveButton()}
async function loadExternalMaster(){
  const now=Date.now();
  // Share a verified static KRX catalog with repeated account, news and sector
  // views. Source freshness still expires at 30 days; never reuse failed data.
  if(EXT_MASTER&&EXT_MASTER_SOURCE_AT>0&&now-EXT_MASTER_SOURCE_AT<30*86400000&&
    EXT_MASTER_RECEIVED_AT>0&&now-EXT_MASTER_RECEIVED_AT<10*60000)return;
  if(EXT_MASTER_PENDING)return EXT_MASTER_PENDING;
  const pending=(async()=>{
    try{
      const response=await fetch('data/krx-instruments.json',{cache:'no-cache'});if(!response.ok)throw Error('마스터 HTTP '+response.status);
      const document=await response.json(),date=Date.parse(document.source&&document.source.fetchedAt);
      if(!Number.isFinite(date)||Date.now()-date>30*86400000||date>Date.now()+86400000)throw Error('종목 마스터 갱신 필요');
      EXT_MASTER=ExternalCore.master(document);EXT_MASTER_ERROR='';
      EXT_MASTER_RECEIVED_AT=Date.now();EXT_MASTER_SOURCE_AT=date;
      const el=$('externalMasterStatus');if(el)el.textContent=document.source.provider+' · 기준 '+new Date(date).toLocaleDateString('ko-KR')+' · '+document.instruments.length+'종목';
    }catch(error){
      EXT_MASTER=null;EXT_MASTER_RECEIVED_AT=0;EXT_MASTER_SOURCE_AT=0;
      EXT_MASTER_ERROR=SafeDiagnostics.message(error);
      const el=$('externalMasterStatus');if(el)el.textContent='마스터 확인 실패 · '+SafeDiagnostics.message(error)+' · 코드 추측 안 함';
    }
  })();
  EXT_MASTER_PENDING=pending;
  try{return await pending}finally{if(EXT_MASTER_PENDING===pending)EXT_MASTER_PENDING=null}
}
function extStoreControls(){const undo=$('externalUndoBtn');if(undo)undo.disabled=!EXT_UNDO.length}
function extImport(rows){
  if(window.ExternalAccountUI)rows=ExternalAccountUI.attach(rows);
  const plan=ExternalCore.merge(extRows(EXT_ASSETS),extRows(rows));
  if(!plan.changes.length){$('externalOcrProgress').textContent='동일 종목·수량은 중복 추가하지 않았습니다.';return false}
  const changes=plan.conflicts.map(x=>x.before.name+': '+x.before.quantity+' / '+x.before.avgPrice+' → '+x.after.quantity+' / '+x.after.avgPrice).join('\n');
  if(!window.confirm('임시 목록 반영: 추가 '+plan.changes.filter(x=>x.kind==='add').length+'개, 기존 값 변경 '+plan.conflicts.length+'개, 동일 중복 제외 '+plan.duplicates.length+'개\n'+changes+'\n기존 값 변경을 확인했습니까? 실제 저장은 별도 확인합니다.'))return false;
  extCheckpoint();EXT_ASSETS=plan.rows;return true;
}
// 통합 등록 화면용: 확인 창 없이 임시 목록에 합치고 결과(추가·변경·같은 값)를 돌려준다. 저장은 화면의 저장 버튼이 한다.
function extImportQuiet(rows){
  if(window.ExternalAccountUI)rows=ExternalAccountUI.attach(rows);
  const plan=ExternalCore.merge(extRows(EXT_ASSETS),extRows(rows));
  const result={added:plan.changes.filter(x=>x.kind==='add').length,changed:plan.conflicts.length,same:plan.duplicates.length,keys:plan.changes.map(x=>ExternalCore.key(x.after||x.row||x))};
  if(!plan.changes.length)return result;
  extCheckpoint();EXT_ASSETS=plan.rows;extResolveCodes();return result;
}
function applyExternalMatchedCodes(){
  extResolveCodes();const changes=EXT_ASSETS.filter(x=>x.match&&['proposal','conflict'].includes(x.match.status));
  if(!changes.length)return;
  if(!window.confirm(changes.map(x=>x.name+': '+(x.code||'빈 코드')+' → '+x.match.proposedCode).join('\n')+'\n검증된 마스터 값을 임시 목록에 적용할까요?'))return;
  extCheckpoint();changes.forEach(x=>{x.code=x.match.proposedCode;x.name=x.match.canonicalName});renderExternalAssets();showExternalSaveButton();
}
const EXT_NH_QUOTE_TTL_MS=30000,EXT_QUOTE_CACHE=new Map();
let EXT_QUOTE_SCOPE=null;
const extQuoteEndpoint=()=>window.MYINVEST_TRANSPORT_CONFIG?.endpoint??MYP();
function clearExtQuoteCache(){EXT_QUOTE_CACHE.clear();EXT_QUOTE_SCOPE=null;EXT_SNAPSHOT_RECEIPT=null;EXT_LAST_MARKUP=new WeakMap()}
function extQuoteScope(){
 const token=LS('invest_session_token'),endpoint=extQuoteEndpoint();
 if(!token){clearExtQuoteCache();return null}
 if(!EXT_QUOTE_SCOPE||EXT_QUOTE_SCOPE.token!==token||EXT_QUOTE_SCOPE.endpoint!==endpoint){
  clearExtQuoteCache();EXT_QUOTE_SCOPE={token,endpoint,tag:Object.freeze({}),pending:new Map(),tail:Promise.resolve()};
 }
 return EXT_QUOTE_SCOPE;
}
// 화면 표시·재진입 판단용 유지 시간: 로그인 세션 안에서 받은 값은 메뉴를 옮겨도 그대로 보여 주고,
// 정해진 주기(국내 장중 5분, 장 밖 12시간)가 지나야 다시 묻는다. 30초 기준은 NH 잔고 재사용·묶음 합치기에만 쓴다.
function extQuoteShown(at,now=Date.now()){
 let open=false;try{open=window.MYInvestHoldingQuotesV1?.krOpen?.(now)===true}catch{}
 return Number.isSafeInteger(at)&&at>0&&now>=at&&now-at<(open?300000:12*3600000);
}
// 미국 정규장(뉴욕 시각 평일 9:30~16:00)인지. 휴장일은 따로 보지 않는다(그날은 5분 기준이 적용될 뿐).
function extUsOpen(now=Date.now()){
 try{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
  const m=Number(p.hour)*60+Number(p.minute);return !['Sat','Sun'].includes(p.weekday)&&m>=570&&m<960}catch{return false}
}
// 해외 종목의 조회(수신) 시각 기준 현재가: 미국 장중엔 5분, 그 밖엔 12시간.
// 국내 장중 5분 기준을 해외 종목에 쓰면 미국 장이 닫혀 값이 안 바뀌는데도 5분 뒤 '시세 미확인'이 된다.
function extQuoteShownOverseas(at,now=Date.now()){return Number.isSafeInteger(at)&&at>0&&now>=at&&now-at<(extUsOpen(now)?300000:12*3600000)}
function extQuoteFresh(at,now=Date.now()){return Number.isSafeInteger(at)&&at>0&&now>=at&&now-at<EXT_NH_QUOTE_TTL_MS}
function cachedAccountDomesticQuote(code,lane,fresh){
 const cached=EXT_QUOTE_CACHE.get(code),nh=fresh[code];
 if(cached&&extQuoteFresh(cached.receivedMs)&&(!nh||cached.receivedMs>=nh.receivedMs))return {entry:cached,kind:'cache'};
 if(nh)return {entry:{...nh,lane:lane.tag},kind:'balance'};
 // 다른 화면(관심 종목·산업·테마·TOP20)이 30초 안에 받은 같은 종목 현재가가 있으면 다시 묻지 않고 그 값을 쓴다.
 const hub=extHubQuote(code);if(hub&&extQuoteFresh(hub.receivedMs))return {entry:{...hub,lane:lane.tag},kind:'shared'};
 return null;
}
// 공용 현재가(한 종목 = 한 값). 실시간 출처(네이버·다음·NH·서버 5분 기록)만 계좌 평가에 쓴다.
function extHubQuote(code){
 const hub=window.MYInvestQuoteHubV1,v=hub?.read?.(code);
 // 원천 관측 시각이 있는 값만 쓴다(시각 없는 목록 값이 '방금 받은 값'으로 계좌 평가에 들어가지 않게). 신선도는 관측 시각 기준.
 if(!v||!['N','D','H','W','S'].includes(v.source)||!Number.isFinite(v.observedAt))return null;
 return {price:v.price,updatedAt:null,observedAt:new Date(v.observedAt).toISOString(),source:v.label,receivedMs:v.observedAt,shared:true};
}
// NH 현재가 응답의 전일대비로 구한 전일 종가(오늘 등락률용). 답에 시세 시각이 없으므로, 오늘 장이 열린 뒤에 받은 값만 오늘 것으로 본다.
// 휴장일 목록에 없는 해에는 서버 5분 기록이 오늘 것일 때만 장이 열린 날로 본다.
// 거래대금이 0(거래정지 등)이거나 전일대비가 없으면 모름(null)으로 둔다.
function extQuotePrev(quote,price,now=Date.now()){
 if(typeof quote?.diff!=='number'||!Number.isFinite(quote.diff)||quote.value===0)return null;
 const k=new Date(now+9*3600000),day=k.toISOString().slice(0,10),w=k.getUTCDay();
 if(quote.observedAt==null){
  // 새해 첫 거래일은 10시에 연다.
  if(w===0||w===6||k.getUTCHours()<(day==='2027-01-04'?10:9))return null;
  const cal=window.MYInvestKoreanHolidays,year=k.getUTCFullYear();
  if(cal?.coverage?.includes(year)?cal.list(year).some(x=>x.category==='closeKRX'&&x.date===day):window.MYInvestHoldingQuotesV1?.shared?.lastDay?.()!==day)return null;
 }
 const prev=price-quote.diff;return prev>0&&Math.abs(price/prev-1)<0.5?prev:null;
}
// One session-scoped domestic quote lane for NH and external tabs. Only callers
// with confirmed KRX codes may enter. Join per code, even across uneven batches.
async function readAccountDomesticQuotes(codes,lane,wanted=()=>true){
 if(!lane||extQuoteScope()!==lane)return new Map();
 const jobs=[],fresh=extNHPrices(),missing=[];
 for(const code of new Set(codes)){
  if(!/^[A-Z0-9]{6}$/.test(code))continue;
  const known=cachedAccountDomesticQuote(code,lane,fresh);
  if(known){jobs.push(Promise.resolve([code,known]));continue}
  if(!lane.pending.has(code)){
   let finish;const job=new Promise(resolve=>{finish=resolve});
   lane.pending.set(code,{job,interested:new Set()});missing.push({code,finish,job});
  }
  const pending=lane.pending.get(code);pending.interested.add(wanted);jobs.push(pending.job);
 }
 for(let i=0;i<missing.length;i+=40){
  const batch=missing.slice(i,i+40);
  lane.tail=lane.tail.then(async()=>{
   let response=null,failed=null;
   const interested=code=>[...(lane.pending.get(code)?.interested||[])].some(test=>test());
   const requested=batch.filter(x=>interested(x.code)).map(x=>x.code);
   try{if(requested.length&&extQuoteScope()===lane)response=await extPost('nhExternalQuotes',{codes:requested})}
   catch(error){failed=error.diagnostic||{layer:'frontend',code:'UNEXPECTED'}}
   const active=extQuoteScope()===lane;
   for(const {code,finish,job} of batch){
    let result={diagnostic:failed||response?.diagnostics?.[code]||{layer:'gas',code:'MISSING_QUOTE'}};
    if(active&&interested(code)){
     const quote=response?.prices?.[code],price=extPositivePrice(quote?.price);
     const observed=quote?.observedAt==null?null:Date.parse(quote.observedAt);
     if(price!==null&&(!quote?.currency||quote.currency==='KRW')&&!response?.errors?.[code]&&
        (observed===null||extQuoteFresh(observed))){
      const entry={price,updatedAt:quote.updatedAt??null,observedAt:quote.observedAt??null,
       source:'NH 현재가',receivedMs:observed??Date.now(),lane:lane.tag};
      for(const [key,value] of EXT_QUOTE_CACHE)if(!extQuoteFresh(value.receivedMs))EXT_QUOTE_CACHE.delete(key);
      if(EXT_QUOTE_CACHE.size>=512&&!EXT_QUOTE_CACHE.has(code))EXT_QUOTE_CACHE.delete(EXT_QUOTE_CACHE.keys().next().value);
      EXT_QUOTE_CACHE.set(code,entry);result={entry,kind:'request'};
      try{window.MYInvestQuoteHubV1?.offer?.(code,{price,prev:extQuotePrev(quote,price),observedAt:quote.observedAt??null,source:'H'})}catch{}
     }
    }
    if(lane.pending.get(code)?.job===job)lane.pending.delete(code);
    finish([code,result]);
   }
  });
 }
 return new Map(await Promise.all(jobs));
}
function extValuationPrices(){
 const result={},scope=extQuoteScope();
 if(!scope)return result;
 for(const [code,quote] of Object.entries(EXT_PRICES)){
  // Managed observations always bind reception and quote scope. Legacy
  // read-only snapshot adapters may not supply the new metadata.
  if(!quote.lane||(quote.lane===scope.tag&&extQuoteShown(quote.receivedMs)))result[code]=quote;
 }
 // 같은 종목을 다른 화면이 더 새로 받았으면 그 값으로 평가한다(화면마다 현재가가 달라지지 않게).
 // 표시 유지 시간(장중 5분·장 밖 12시간) 기준: 30초 기준이면 1분 뒤 다시 계산할 때 옛 값으로 되돌아간다.
 for(const [code,quote] of Object.entries(result)){const hub=extHubQuote(code);if(hub&&extQuoteShown(hub.receivedMs)&&hub.receivedMs>(Number(quote.receivedMs)||0)&&hub.price!==quote.price)result[code]={...hub,name:quote.name,lane:scope.tag}}
 // 서버 우선: NH 현재가가 없는 종목은 서버 저장본(장중 5분 기록·KRX 종가)으로, 출처·기준 시각과 함께.
 try{const server=window.MYInvestHoldingQuotesV1?.shared?.prices?.()||{};for(const [code,quote] of Object.entries(server))if(!result[code])result[code]=quote}catch{}
 // 업로드 계좌(ISA·연금 등) 종목 중 아직 현재가가 없는 것은 다른 화면이 받은 공용 현재가로 채운다(조회 없음).
 try{if(typeof EXT_ASSETS!=='undefined'&&Array.isArray(EXT_ASSETS))for(const x of EXT_ASSETS){const code=String(x?.code||'').trim();if(!/^[A-Z0-9]{6}$/.test(code)||result[code])continue;const hub=extHubQuote(code);if(hub&&extQuoteShown(hub.receivedMs))result[code]={...hub,name:x.name,lane:scope.tag}}}catch{}
 // NH 일반계좌에만 있는 종목도 다른 화면이 받은 공용 현재가(관측 시각 있는 값)가 더 새로우면 그 값을 쓴다.
 try{if(typeof NH_ACCOUNTS!=='undefined'&&Array.isArray(NH_ACCOUNTS))for(const a of NH_ACCOUNTS)for(const h of (a?.domestic?.holdings||[])){const code=String(h?.code||'').trim();if(!/^[A-Z0-9]{6}$/.test(code))continue;const hub=extHubQuote(code);if(hub&&extQuoteShown(hub.receivedMs)&&hub.receivedMs>(Number(result[code]?.receivedMs)||0))result[code]={...hub,name:result[code]?.name??h.name,lane:scope.tag}}}catch{}
 return result;
}
function extPositivePrice(v){
  const text=String(v==null?'':v).replace(/[,\s]/g,'');
  if(!/^\+?\d+(?:\.\d+)?$/.test(text))return null;
  const n=Number(text);return Number.isFinite(n)&&n>0?n:null;
}
function extNHPrices(){
  const prices={};
  if(typeof NH_ACCOUNT_SESSION==='undefined'||NH_ACCOUNT_SESSION!==LS('invest_session_token'))return prices;
  if(typeof NH_ACCOUNT_FETCHED_AT==='undefined'||!extQuoteFresh(NH_ACCOUNT_FETCHED_AT))return prices;
  if(typeof NH_ACCOUNTS==='undefined'||!Array.isArray(NH_ACCOUNTS))return prices;
  const conflicts=new Set();
  NH_ACCOUNTS.forEach(a=>((a.domestic&&!a.domestic.stale&&!a.domestic.partial&&a.domestic.holdings)||[]).forEach(h=>{
    const code=String(h.code||'').trim(),price=extPositivePrice(h.currentPrice);
    if(!/^[A-Z0-9]{6}$/.test(code)||price==null||h.currency&&h.currency!=='KRW')return;
    const observed=h.observedAt==null?null:Date.parse(h.observedAt);
    if(observed!==null&&!extQuoteFresh(observed))return;
    const receivedMs=observed??NH_ACCOUNT_FETCHED_AT,existing=prices[code];
    if(conflicts.has(code)||existing?.receivedMs>receivedMs)return;
    if(existing?.receivedMs===receivedMs&&existing.price!==price){conflicts.add(code);delete prices[code];return}
    prices[code]={price,name:h.name,source:'NH 일반계좌',updatedAt:NH_ACCOUNT_UPDATED,
     observedAt:h.observedAt??null,receivedMs};
  }));
  // 계좌 간 값이 어긋난 종목은 빼고, 확인된 값만 공용 현재가에 내놓는다.
  for(const [code,p] of Object.entries(prices)){if(conflicts.has(code)||p.source!=='NH 일반계좌')continue;try{window.MYInvestQuoteHubV1?.offer?.(code,{price:p.price,observedAt:p.observedAt,receivedAt:NH_ACCOUNT_FETCHED_AT,source:'H'})}catch{}}
  return prices;
}
const EXT_TYPES={ISA:'ISA',PENSION:'연금저축',IRP:'IRP',GENERAL:'일반(외부 입력)'};
const extNum=v=>{if(v==null)return 0;const n=Number(String(v).replace(/[^0-9.-]/g,''));return Number.isFinite(n)?n:0};
const extFmt=v=>Number(v||0).toLocaleString('ko-KR',{maximumFractionDigits:2});
const extEsc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function extPost(action,extra={}){
  if(action==='saveExternalHoldings'&&window.ExternalAccountUI){if(ExternalAccountUI.capable())extra={...extra,externalAccountsVersion:1};else if((extra.holdings||[]).some(x=>x.accountId||x.accountType==='GENERAL'))throw Error('STORE_CLIENT_UPGRADE_REQUIRED')}

  // 휴장일(주말 포함)에는 시세·순위를 묻지 않고 직전 마감 자료를 돌려준다(market-rest-v1.js).
  const rest=window.MYInvestMarketRestV1?.shared;if(rest?.waiting(rest.action.market(action)))await rest.ready;
  const token=LS('invest_session_token');if(!token)throw new Error('로그인이 필요합니다.');
  const closed=rest?.action.take(action,extra);if(closed)return closed;
  function failure(message,diagnostic){const error=new Error(message);error.diagnostic=diagnostic;return error}
  let response;
  try{response=await (typeof post==='function'?post({action,token,...extra}):fetch(MYP(),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,token,...extra})}))}
  catch(error){if(error.code==='RELAY_WRITE_OUTCOME_UNKNOWN')throw error;throw failure('프런트엔드 연결 실패',{layer:'frontend',code:'FRONTEND_NETWORK'})}
  if(response.ok===false){
    // A lost mutation response does not prove the write failed. Do not retry it.
    let rejected;try{rejected=JSON.parse(await response.text())}catch(error){}
    if(rejected&&rejected.layer==='relay'){
      const diagnostic=SafeDiagnostics.diagnostic({...rejected,http:response.status});
      throw failure(SafeDiagnostics.message({diagnostic}),diagnostic);
    }
    throw failure('GAS HTTP '+response.status,{layer:'gas',code:'GAS_HTTP',http:response.status});
  }
  let data;try{data=JSON.parse(await response.text())}catch(error){throw failure('GAS JSON 응답 아님 — 배포 주소·접근권한 확인',{layer:'gas',code:'GAS_NON_JSON',http:response.status})}
  if(token!==LS('invest_session_token')){const error=new Error('세션이 변경됐습니다.');error.name='StaleSession';throw error}
  if(!data||data.success!==true){const diagnostic=SafeDiagnostics.diagnostic({...data,http:response.status});throw failure(SafeDiagnostics.message(data),diagnostic)}
  rest?.action.put(action,extra,data);return data;
}
// Same-tab account snapshots only. Never persists, and never extends the
// independent 30-second quote validity or the caller's explicit refresh.
const EXT_SNAPSHOT_TTL_MS=5*60000;
let EXT_SNAPSHOT_RECEIPT=null;
function externalAssetsCurrent(){
  const lane=extQuoteScope(),receipt=EXT_SNAPSHOT_RECEIPT,now=Date.now();
  return !!lane&&receipt?.lane===lane.tag&&now>=receipt.at&&now-receipt.at<EXT_SNAPSHOT_TTL_MS;
}
async function loadExternalAssets({prices=true}={}){
  const st=$('externalStatus'),loadRun=++EXT_LOAD_RUN,draftVersion=EXT_DRAFT_VERSION,lane=extQuoteScope(),oldSavedRevision=EXT_SAVED_REV;
  const current=()=>!!lane&&loadRun===EXT_LOAD_RUN&&extQuoteScope()===lane;
  const canPublish=()=>current()&&EXT_SAVED_REV===oldSavedRevision;
  EXT_SNAPSHOT_RECEIPT=null;
  try{
    await loadExternalMaster();
    if(!current())return false;
    const data=await extPost('externalHoldings');if(!canPublish())return false;
    if(!Array.isArray(data.holdings)||data.partial===true)throw Error('EXTERNAL_HOLDINGS_CONTRACT');
    const catalogReady=window.ExternalAccountUI?await ExternalAccountUI.observe(data,canPublish):true;
    if(!canPublish())return false;
    EXT_SAVED_ROWS=extRows(data.holdings);EXT_SAVED_REV=data.storeVersion===2?data.revision:null;EXT_HISTORY=[];
    if(draftVersion===EXT_DRAFT_VERSION){EXT_ASSETS=extRows(EXT_SAVED_ROWS);EXT_UNDO=[]}
    if(catalogReady===true)EXT_SNAPSHOT_RECEIPT={lane:lane.tag,at:Date.now()};
    renderExternalAssets();extStoreControls();
    // 업로드 계좌 종목은 잔고 응답에 현재가가 없으므로, 서버 저장본(장중 5분 기록·KRX 종가, 외부 조회 없음)을 바로 채워 먼저 보여 준다.
    if(EXT_ASSETS.length){try{window.MYInvestHoldingQuotesV1?.shared?.fill?.()}catch{}}
    const cfg=LS('invest_external_settings')||{auto:false,minutes:10};$('externalDriveFolder').value=LS('invest_external_drive_folder')||'';$('externalAutoRefresh').checked=!!cfg.auto;$('externalAutoMinutes').value=String(cfg.minutes||10);applyExternalAutoRefresh();
    if(EXT_ASSETS.length){if(prices)await refreshExternalPrices(true)}else if(st)st.textContent='외부계좌 종목 없음 · 이미지 업로드 또는 직접 입력으로 등록하세요.';
    if(!current())return false;
    if(draftVersion!==EXT_DRAFT_VERSION&&st)st.textContent+=' · 불러오기 중 편집한 임시 목록을 보존했습니다. 저장 전 전체 비교가 필요합니다.';
    if(!EXT_SAVED_REV&&st)st.textContent+=' · 저장/복구용 GAS v2 승인 배포가 필요합니다.';
    return true;
  }catch(error){if(current()&&error.name!=='StaleSession'&&st)st.textContent='외부계좌 자료 조회 실패 · '+SafeDiagnostics.message(error);return false}
}

function saveExternalSettings(){LS('invest_external_drive_folder',$('externalDriveFolder').value.trim());const cfg={auto:$('externalAutoRefresh').checked,minutes:Number($('externalAutoMinutes').value)||10};LS('invest_external_settings',cfg);stopExternalAutoRefresh();applyExternalAutoRefresh();$('externalStatus').textContent=cfg.auto?'자동갱신 사용 · '+cfg.minutes+'분 간격':'자동갱신 꺼짐 · 접속 및 수동 새로고침';}
function stopExternalAutoRefresh(){
  if(EXT_AUTO_TIMER!==null)clearInterval(EXT_AUTO_TIMER);
  EXT_AUTO_TIMER=null;EXT_AUTO_EPOCH++;
  if(EXT_AUTO_RUN!==null&&EXT_AUTO_RUN===EXT_RUN_ID){EXT_RUN_ID++;EXT_PRICE_BUSY=false;EXT_PRICE_PENDING=false}
  EXT_AUTO_RUN=null;
}
function applyExternalAutoRefresh(){
  const cfg=LS('invest_external_settings')||{},lane=extQuoteScope();
  if(!cfg.auto||!lane||document.hidden||window.MYINVEST_TRANSPORT_CONFIG?.devSession===true&&window.MYINVEST_TRANSPORT_CONFIG.accountReads!==true){stopExternalAutoRefresh();return}
  if(EXT_AUTO_TIMER!==null)return;
  const epoch=EXT_AUTO_EPOCH;
  const allowed=()=>epoch===EXT_AUTO_EPOCH&&extQuoteScope()===lane&&!document.hidden&&(typeof sessionLeftMs!=='function'||sessionLeftMs()>0);
  EXT_AUTO_TIMER=setInterval(()=>{if(allowed())void refreshExternalPrices(true,{automatic:allowed})},Math.max(5,Number(cfg.minutes)||10)*60000);
}
async function ocrImage(file,opts={}){
  // 글자 인식 엔진은 사용자가 인식을 시작할 때만, 같은 출처(vendor/ocr)에서 불러온다(외부 CDN 없음).
  // 작업자는 js/ocr-engine-v1.js가 한 번 만들어 다시 쓴다.
  const Engine=window.MYInvestOcrEngineV1;
  if(!Engine)throw new Error('글자 인식 모듈을 불러오지 못했습니다.');
  await Engine.ready();
  const say=text=>{const el=$('externalOcrProgress');if(el)el.textContent=text;if(typeof opts.progress==='function')opts.progress(text)};
  const inputType=()=>opts.type||(window.ExternalAccountUI?ExternalAccountUI.inputType():$('externalAccountType').value==='BROKER'?'GENERAL':$('externalAccountType').value);
  const firstPass=opts.firstPass||await Engine.recognize(file,{progress:p=>say('이미지 인식 중 '+Math.round(p*100)+'%')});
  const result={data:firstPass};
  let data=result.data||{text:''};
  // 카드형(NH 퇴직연금 등)은 머리글이 없으므로 카드 방식으로 먼저 본다. 카드로 읽히면 확대 재인식은 하지 않는다.
  let parsed=ExternalCore.parseAny(data,inputType(),EXT_MASTER),layoutRetry='NOT_RUN',layoutRetryChecks=null,recognitionSource=file;
  if(!parsed.layoutVerified&&Engine.reusable()){
    // One bounded alternate segmentation on the SAME image. Never infer a
    // missing header from another file, saved holdings, names or numeric values.
    layoutRetry='FAIL';
    say('머리글 재확인 · 같은 이미지를 확대 분석 중...');
    try{
      const source=await createImageBitmap(file);let enlarged,region=null;
      try{
        const hint=parsed.headerRetryRegion;
        if(hint)region={x0:Math.max(0,Math.floor(hint.x0)),x1:Math.min(source.width,Math.ceil(hint.x1)),y0:Math.max(0,Math.floor(hint.y0)),y1:Math.min(source.height,Math.ceil(hint.y1))};
        const width=region?region.x1-region.x0:source.width,height=region?region.y1-region.y0:source.height;
        if(width<=0||height<=0)throw new Error('OCR_IMAGE_LIMIT');
        const scale=Math.min(2,Math.sqrt(12000000/(width*height)));
        if(scale<1)throw new Error('OCR_IMAGE_LIMIT');
        enlarged=document.createElement('canvas');enlarged.width=Math.floor(width*scale);enlarged.height=Math.floor(height*scale);
        const ctx=enlarged.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,enlarged.width,enlarged.height);
        ctx.drawImage(source,region?region.x0:0,region?region.y0:0,width,height,0,0,enlarged.width,enlarged.height);
      }finally{source.close()}
      const alternate={data:await Engine.recognize(enlarged,{params:{tessedit_pageseg_mode:region?'7':'6'}})};
      const candidate=region?ExternalCore.replaceHeaderRegion(data,alternate.data||{},region,enlarged.width/(region.x1-region.x0)):alternate.data||{text:''};
      const check=ExternalCore.parseAny(candidate,inputType(),EXT_MASTER);
      layoutRetryChecks=check.headerChecks;
      if(check.layoutVerified){data=candidate;parsed=check;layoutRetry='PASS';recognitionSource=region?file:enlarged}
    }catch(error){/* Keep original evidence and fail closed if retry is unavailable. */}
  }
  const regions=parsed.regions||[];
  const nameChecks={candidates:regions.length,prefixAttempts:0,suffixAttempts:0,verified:0};
  if(!regions.length||!EXT_MASTER||!Engine.reusable())return {...data,layoutRetry,layoutRetryChecks,nameChecks};
  const bitmap=await createImageBitmap(recognitionSource);
  try{
    const crops=regions.slice(0,12).map(region=>{
      const canvas=document.createElement('canvas'),scale=2;
      const width=Math.min(bitmap.width,region.x1)-region.x0,height=Math.min(bitmap.height,region.y1)-region.y0;
      canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,region.x0,region.y0,width,height,0,0,canvas.width,canvas.height);
      return canvas;
    });
    const readings={prefix:[],suffix:[]};
    for(const language of ['kor','eng']){
      await Engine.run(language,async worker=>{readings[language]=[];
        for(let i=0;i<crops.length;i++){
          const canvas=crops[i],reading=await worker.recognize(canvas.toDataURL());readings[language].push(reading.data);
          if(language==='kor'&&!ExternalCore.refinedName(reading.data,undefined,EXT_MASTER)){
            const region=ExternalCore.mixedPrefixRegion(reading.data);
            if(region&&region.x1<canvas.width){
              nameChecks.suffixAttempts++;
              const suffix=document.createElement('canvas');suffix.width=canvas.width-region.x1;suffix.height=canvas.height;
              suffix.getContext('2d').drawImage(canvas,region.x1,0,suffix.width,suffix.height,0,0,suffix.width,suffix.height);
              try{readings.suffix[i]=ExternalCore.offsetReading((await worker.recognize(suffix.toDataURL())).data,region.x1,0)}
              catch(error){/* Keep the full-name evidence if this optional read fails. */}
            }
          }
          if(language==='eng'&&!ExternalCore.refinedName(readings.kor[i],reading.data,EXT_MASTER,undefined,readings.suffix[i])){
            // Read the actual Latin pixels separately; never complete a prefix
            // from a likely stock name. The Korean worker supplies the boundary.
            const region=ExternalCore.mixedPrefixRegion(readings.kor[i]);
            if(region&&region.x1<canvas.width){
              nameChecks.prefixAttempts++;
              const prefix=document.createElement('canvas');prefix.width=region.x1;prefix.height=canvas.height;
              prefix.getContext('2d').drawImage(canvas,0,0,prefix.width,prefix.height,0,0,prefix.width,prefix.height);
              await worker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&.-'});
              try{readings.prefix[i]=(await worker.recognize(prefix.toDataURL())).data}
              catch(error){/* An optional prefix failure cannot erase a full-crop reading. */}
              finally{await worker.setParameters({tessedit_char_whitelist:''})}
            }
          }
        }
      },{params:{tessedit_pageseg_mode:'7'}});
    }
    regions.slice(0,12).forEach((region,i)=>{const name=ExternalCore.refinedName(readings.kor[i],readings.eng[i],EXT_MASTER,readings.prefix[i],readings.suffix[i]);if(name){data=ExternalCore.replaceName(data,region,name);nameChecks.verified++}});
  }catch(error){
    // Optional refinement must preserve the original candidates for user review.
  }finally{bitmap.close()}
  return {...data,layoutRetry,layoutRetryChecks,nameChecks};
}
// No guessed names, hardcoded symbol mappings, or destructive saved-row normalization.
function extNormalizeOcrName(v){return String(v||'').trim()}
function extIsRealHolding(x){return !!x&&!!String(x.name||'').trim()}
function extResolveCodes(){
  const counts=new Map();EXT_ASSETS.forEach(x=>{x.match=Object.prototype.hasOwnProperty.call(EXT_TYPES,x.accountType)?ExternalCore.match(x,EXT_MASTER):{status:'invalid',code:null,reason:'계좌 구분 확인 필요'};const key=ExternalCore.key(x);counts.set(key,(counts.get(key)||0)+1)});
  EXT_ASSETS.forEach(x=>{if(counts.get(ExternalCore.key(x))>1)x.match={status:'duplicate',code:null,reason:'같은 계좌 중복 — 확인 필요'}});return false;
}
function suggestExternalNames(query){
  const list=$('externalMasterNames');if(!list)return;list.replaceChildren();if(!EXT_MASTER||!String(query).trim())return;
  const key=ExternalCore.norm(query);[...EXT_MASTER.byCode.values()].filter(x=>ExternalCore.norm(x.name).includes(key)||x.code.startsWith(key)).slice(0,20).forEach(x=>{const option=document.createElement('option');option.value=x.name;option.label=x.code+' · '+x.market+' · '+x.type;list.appendChild(option)});
}
function extSyncWithNH({refreshPrices=true}={}){extResolveCodes();renderExternalAssets();if(!refreshPrices)return;if(EXT_PRICE_BUSY){EXT_PRICE_PENDING=true;return}if(EXT_ASSETS.some(x=>x.match.status==='matched'))refreshExternalPrices(true)}
// 예전 업로드 경로에는 숫자 확인표가 없다. 카드형 캡처에서 숫자가 서로 맞지 않는 카드는 넣지 않고 '등록' 화면으로 안내한다.
function extLegacyCards(result){
  if(result?.layout!=='card')return result;
  const keep=[],cards=result.cards||[];let held=0;
  result.holdings.forEach((h,i)=>{if(cards[i]?.status==='ok')keep.push(h);else held++});
  return {...result,holdings:keep,warnings:[...(result.warnings||[]),...(held?['숫자가 서로 맞는지 확인이 필요한 카드 '+held+'개는 넣지 않았어요. 계좌관리의 등록 화면에서 올리면 확인표로 고칠 수 있어요.']:[])]};
}
function parseExternalOcr(data,accountType){const type=window.ExternalAccountUI?ExternalAccountUI.inputType():accountType==='BROKER'?'GENERAL':accountType;const result=extLegacyCards(ExternalCore.parseAny(data,type,EXT_MASTER));window.EXT_OCR_WARNINGS=result.warnings;return window.ExternalAccountUI?ExternalAccountUI.attach(result.holdings):result.holdings}
function showOcrReview(texts,summaries=[]){
  let el=$('externalOcrReview');if(!el){el=document.createElement('div');el.id='externalOcrReview';$('externalOcrProgress').after(el)}
  el.innerHTML='<details><summary style="cursor:pointer;margin:8px 0">OCR 원문 보기</summary><div class="mini" style="margin:8px 0">종목명·수량·평균매입가를 확인하세요. 코드가 빈 종목은 직접 입력할 수 있습니다.</div><textarea id="externalOcrRaw" rows="7" style="width:100%;box-sizing:border-box" readonly></textarea></details>';
  $('externalOcrRaw').value=texts.join('\n\n----- 이미지 구분 -----\n\n').slice(0,18000);
  if(window.DevelopmentOCR&&summaries.length){const p=document.createElement('p');p.id='externalOcrDiagnostics';p.className='mini';p.textContent=summaries.join(' / ');el.prepend(p)}
}

async function processExternalUploads(){
  const session=LS('invest_session_token');
  const files=Array.from(($('externalImageFiles').files||[]));if(!files.length){alert('캡처 이미지를 선택하세요.');return}
  if(window.DevelopmentOCR&&(files.length>5||files.some(f=>f.size>10*1024*1024))){alert('개발 OCR은 한 번에 이미지 5개, 파일당 10MB 이하만 처리합니다.');return}
  if(files.some(f=>!/^image\//.test(f.type))){alert('이미지 파일만 업로드할 수 있습니다.');return}
  const btn=$('externalUploadBtn');btn.disabled=true;let all=[],texts=[],summaries=[];
  try{
    for(let i=0;i<files.length;i++){
      $('externalOcrProgress').textContent=(i+1)+'/'+files.length+' 이미지 분석 중...';
      const data=await ocrImage(files[i]);if(session!==LS('invest_session_token'))return;
      texts.push(data.text||'');
      const parsed=extLegacyCards(ExternalCore.parseAny(data,window.ExternalAccountUI?ExternalAccountUI.inputType():$('externalAccountType').value==='BROKER'?'GENERAL':$('externalAccountType').value,EXT_MASTER));
      window.EXT_OCR_WARNINGS=parsed.warnings;all=all.concat(parsed.holdings);
      const checks=data.layoutRetryChecks||parsed.headerChecks;
      const labels=checks?Object.entries({name:'종목명',quantity:'수량',avgPrice:'매입가'})
        .map(([key,label])=>label+(checks[key]?' 확인':' 미확인')).join(' · '):'';
      summaries.push((i+1)+'번 이미지: 머리글 '+(parsed.layoutVerified?'확인':'미확인')+' · 후보 '+parsed.holdings.length+'개'
        +(data.layoutRetry==='NOT_RUN'?'':' · 재인식 '+(data.layoutRetry==='PASS'?'머리글 확인':'실패'))
        +(!parsed.layoutVerified?' · '+labels:'')
        +(data.nameChecks&&data.nameChecks.candidates?' · 이름 보정 '+data.nameChecks.verified+'/'+data.nameChecks.candidates+' · 영문 영역 재인식 '+data.nameChecks.prefixAttempts+'회 · 한글 영역 재인식 '+data.nameChecks.suffixAttempts+'회':''));
    }
    showOcrReview(texts,summaries);if((window.EXT_OCR_WARNINGS||[]).length)$('externalOcrProgress').textContent=window.EXT_OCR_WARNINGS.join(' · ');if(!all.length){$('externalOcrProgress').textContent=(window.EXT_OCR_WARNINGS||[]).join(' · ')||'종목을 인식하지 못했습니다. 머리글과 동일 행의 수량·평균매입가를 확인하세요.';return}
    if(!extImport(all))return;extResolveCodes();renderExternalAssets();$('externalOcrProgress').textContent=window.DevelopmentOCR?(window.MYINVEST_TRANSPORT_CONFIG?.externalStore===true?'인식 후보 '+all.length+'개 · 종목·수량·평균매입가를 검토한 뒤 저장하세요.':'인식 후보 '+all.length+'개 · 수량·평균매입가를 확인하세요. 임시 목록만 사용하며 저장·Drive는 차단됩니다.'):'인식 후보 '+all.length+'개 · 수량·평균매입가를 확인·수정하고 [인식자료 저장]을 누르세요. 종목코드는 비워도 저장됩니다.'+(window.EXT_OCR_WARNINGS||[]).join(' · ');showExternalSaveButton();
  }catch(e){$('externalOcrProgress').textContent='이미지 인식 실패 · '+SafeDiagnostics.message(e)}finally{btn.disabled=false}
}
function mergeExternalRows(base,add){return ExternalCore.merge(base,add).rows}
function addExternalManual(){
  const row={accountType:window.ExternalAccountUI?ExternalAccountUI.inputType():$('externalAccountType').value==='BROKER'?'GENERAL':$('externalAccountType').value,code:$('externalManualCode').value.trim(),name:$('externalManualName').value.trim(),quantity:ExternalCore.number($('externalManualQty').value),avgPrice:ExternalCore.number($('externalManualAvg').value),source:'manual'};
  try{ExternalCore.validate([row]);if(!extImport([row]))return;renderExternalAssets();showExternalSaveButton();['externalManualCode','externalManualName','externalManualQty','externalManualAvg'].forEach(id=>$(id).value='')}catch(error){alert(SafeDiagnostics.message(error))}
}
function showExternalSaveButton(){let b=$('externalSaveBtn');if(!b){b=document.createElement('button');b.id='externalSaveBtn';b.textContent='인식자료 저장';b.onclick=saveExternalAssets;($('externalOpenImport')||$('externalOcrProgress')).after(b)}b.style.display='inline-block'}
async function importExternalDriveImages(){
  const session=LS('invest_session_token');
  const folderId=$('externalDriveFolder').value.trim();if(!folderId){alert('Google Drive 폴더 ID를 입력하세요.');return}LS('invest_external_drive_folder',folderId);
  $('externalOcrProgress').textContent='Google Drive 폴더에서 이미지 목록을 불러오는 중...';
  try{const j=await extPost('externalDriveImages',{folderId});if(!j.images||!j.images.length)throw new Error('폴더에 이미지 파일이 없습니다.');let all=[],texts=[];
    for(let i=0;i<j.images.length;i++){const im=j.images[i];$('externalOcrProgress').textContent='Drive 이미지 OCR '+(i+1)+'/'+j.images.length+' · '+im.name;const blob=await fetch('data:'+im.mimeType+';base64,'+im.base64).then(r=>r.blob());const f=new File([blob],im.name,{type:im.mimeType});const data=await ocrImage(f);if(session!==LS('invest_session_token'))return;texts.push(data.text||'');all=all.concat(parseExternalOcr(data,$('externalAccountType').value));}
    showOcrReview(texts);if((window.EXT_OCR_WARNINGS||[]).length)$('externalOcrProgress').textContent=window.EXT_OCR_WARNINGS.join(' · ');if(!all.length)throw new Error('종목을 인식하지 못했습니다. 아래 OCR 원문을 보고 직접 등록하세요.');if(!extImport(all))return;extResolveCodes();renderExternalAssets();$('externalOcrProgress').textContent='Drive 이미지 '+j.images.length+'개 · 인식 후보 '+all.length+'개. 수량·평단가를 확인하고 저장하세요.';showExternalSaveButton();
  }catch(e){$('externalOcrProgress').textContent='Drive 가져오기 실패 · '+SafeDiagnostics.message(e)}
}
let EXT_LAST_MARKUP=new WeakMap();
function setExternalMarkup(el,html){
  const prior=EXT_LAST_MARKUP.get(el);
  if(prior?.html===html&&prior.first===el.firstChild&&prior.last===el.lastChild)return;
  el.innerHTML=html;EXT_LAST_MARKUP.set(el,{html,first:el.firstChild,last:el.lastChild});
}
function renderExternalAssets(){
  if(window.ExternalAccountUI)ExternalAccountUI.render();
  extResolveCodes();
  const tb=$('externalAssetRows'),cards=$('externalSummaryCards');if(!tb||!cards)return;
  if(!EXT_ASSETS.length){setExternalMarkup(tb,'<tr><td colspan="9" style="text-align:center">등록된 외부계좌 종목이 없습니다.</td></tr>');setExternalMarkup(cards,'');extStoreControls();return}
  const viewPrices=extValuationPrices(),quoteScope=extQuoteScope();
  const totals={ISA:{eval:0,cost:0,count:0,priced:0},PENSION:{eval:0,cost:0,count:0,priced:0},IRP:{eval:0,cost:0,count:0,priced:0},GENERAL:{eval:0,cost:0,count:0,priced:0}};
  setExternalMarkup(tb,EXT_ASSETS.map((x,i)=>{const q=ExternalCore.number(x.quantity),a=ExternalCore.number(x.avgPrice),raw=x.match.status==='matched'&&viewPrices[x.code]?viewPrices[x.code].price:null,p=extPositivePrice(raw),evalAmt=p==null||q==null?null:p*q,cost=q==null||a==null?null:q*a,pl=evalAmt==null||cost==null?null:evalAmt-cost,returnRate=pl!=null&&cost>0?pl/cost*100:null;const t=Object.prototype.hasOwnProperty.call(totals,x.accountType)?totals[x.accountType]:null;if(t&&evalAmt!=null&&cost!=null){t.eval+=evalAmt;t.cost+=cost;t.priced++}if(t)t.count++;
    const prior=quoteScope&&x.match.status==='matched'?EXT_QUOTE_CACHE.get(x.code):null;
    const priceLabel=p===null?'<span class="external-pending">시세 미확인</span>'+
     (prior?'<div class="mini">이전 시세 '+extFmt(prior.price)+'원 · 합계 제외</div>':''):extFmt(p);
    return `<tr><td>${window.ExternalAccountUI?ExternalAccountUI.accountControl(x,i):Object.prototype.hasOwnProperty.call(EXT_TYPES,x.accountType)?EXT_TYPES[x.accountType]:extEsc(x.accountType)}</td><td><input class="external-edit" style="min-width:100px" value="${extEsc(x.name)}" list="externalMasterNames" oninput="suggestExternalNames(this.value)" onchange="editExternalText(${i},'name',this.value)"></td><td><input class="external-edit" style="width:92px" maxlength="20" value="${extEsc(x.code)}" placeholder="코드 확인" onchange="editExternalText(${i},'code',this.value)"><div class="mini">${extEsc(x.match.reason)}</div></td><td><input class="external-edit" type="number" min="0" step="any" value="${q==null?'':q}" onchange="editExternal(${i},'quantity',this.value)"></td><td><input class="external-edit" type="number" min="0" step="any" value="${a==null?'':a}" onchange="editExternal(${i},'avgPrice',this.value)"></td><td>${priceLabel}</td><td>${evalAmt==null?'—':extFmt(evalAmt)}</td><td class="${pl==null?'neutral':pl>=0?'up':'down'}">${pl==null?'—':extFmt(pl)}<div class="mini">수익률 ${returnRate==null?'—':extFmt(returnRate)+'%'}</div></td><td><button onclick="removeExternal(${i})">삭제</button></td></tr>`;
  }).join(''));
  let html=Object.keys(totals).map(k=>{const t=totals[k],pl=t.eval-t.cost;return `<div class="card"><div class="cl"><b>${EXT_TYPES[k]}</b><span>${t.count}종목 · 시세 ${t.priced}/${t.count}</span></div><div class="value">${t.priced?extFmt(t.eval):'—'}<span class="mini">원 평가금액</span></div><div class="change ${pl>=0?'up':'down'}">평가손익 ${t.priced?extFmt(pl)+'원':'시세 미확인'}</div>${t.priced<t.count?'<div class="mini">부분 합계 · 미조회 종목 제외</div>':''}</div>`}).join('');
  const nh={eval:0,profit:0,count:0,incomplete:false,priced:0};
  (typeof NH_ACCOUNTS!=='undefined'&&Array.isArray(NH_ACCOUNTS)?NH_ACCOUNTS:[]).forEach(a=>['domestic','overseas'].forEach(k=>{
    const d=a[k];if(!d){nh.incomplete=true;return}const sm=d.summary||{},hs=d.holdings||[];
    const sum=key=>{const values=hs.map(h=>ExternalCore.number(h[key]));return values.some(v=>v===null)?null:values.reduce((v,n)=>v+n,0)};
    const evaluation=ExternalCore.number(sm.evalAmount)??sum('evalAmount'),profit=ExternalCore.number(sm.profit)??sum('profit');
    nh.count+=hs.length;
    if(d.stale||d.partial||evaluation===null||profit===null){nh.incomplete=true;return}
    nh.eval+=evaluation;nh.profit+=profit;nh.priced+=hs.length;
  }));
  const extEval=Object.values(totals).reduce((v,t)=>v+t.eval,0),extProfit=Object.values(totals).reduce((v,t)=>v+t.eval-t.cost,0),extCount=EXT_ASSETS.length,extPriced=Object.values(totals).reduce((v,t)=>v+t.priced,0);
  const allEval=nh.eval+extEval,allProfit=nh.profit+extProfit;const incomplete=extPriced<extCount||nh.incomplete;
  html=`<div class="card"><div class="cl"><b>NH 일반계좌</b><span>${nh.count}종목</span></div><div class="value">${(typeof NH_ACCOUNT_UPDATED!=='undefined'&&NH_ACCOUNT_UPDATED)&&!nh.incomplete?extFmt(nh.eval):'—'}<span class="mini">원 평가금액</span></div><div class="change ${nh.profit>=0?'up':'down'}">평가손익 ${nh.incomplete?'미확인':extFmt(nh.profit)+'원'}</div></div>`+html+`<div class="card" style="border-color:var(--blue)"><div class="cl"><b>전체 통합 합계</b><span>NH + 외부계좌</span></div><div class="value">${(nh.priced||extPriced)?extFmt(allEval):'—'}<span class="mini">원 평가금액</span></div><div class="change ${allProfit>=0?'up':'down'}">평가손익 ${(nh.priced||extPriced)?extFmt(allProfit)+'원':'시세 미확인'}</div><div class="mini">${incomplete?'부분 합계 · 미조회 종목 제외 · ':''}외부계좌 시세 확인 ${extPriced}/${extCount}종목</div></div>`;
  setExternalMarkup(cards,html);extStoreControls();
}
function editExternalText(i,k,v){if(!EXT_ASSETS[i])return;extCheckpoint();EXT_ASSETS[i][k]=String(v).trim();EXT_ASSETS[i].needsReview=false;showExternalSaveButton();renderExternalAssets()}
function editExternal(i,k,v){if(!EXT_ASSETS[i])return;extCheckpoint();EXT_ASSETS[i][k]=ExternalCore.number(v);showExternalSaveButton();renderExternalAssets()}
function removeExternal(i){extCheckpoint();EXT_ASSETS.splice(i,1);renderExternalAssets();showExternalSaveButton()}
function extReviewSave(rows){
  const remaining=EXT_SAVED_ROWS.map(x=>({...x})),changes=[];
  rows.forEach(after=>{const i=remaining.findIndex(before=>ExternalCore.key(before)===ExternalCore.key(after));const before=i<0?null:remaining.splice(i,1)[0];if(!before||ExternalCore.comparable(before)!==ExternalCore.comparable(after))changes.push({before,after})});
  const describe=x=>x.accountType+' '+x.name+' ['+(x.code||'코드 미확인')+'] · 수량 '+x.quantity+' / 평균매입가 '+x.avgPrice;
  const details=changes.map(x=>(x.before?describe(x.before)+' → ':'추가: ')+describe(x.after)).concat(remaining.map(x=>'삭제: '+describe(x))).join('\n');
  return window.confirm('저장된 자료 교체: 추가/변경 '+changes.length+'개, 삭제 '+remaining.length+'개\n'+details+'\n교체 전 자료를 복구 기록에 남기고 저장할까요?');
}
// options.reviewed: 통합 등록 화면이 바뀌는 내용을 화면에 보여 준 뒤 부르는 경우(확인 창 생략). 성공하면 true.
async function saveExternalAssets(options){
  const reviewed=!!options&&options.reviewed===true;
  try{
    const rows=extRows(EXT_ASSETS);ExternalCore.validate(rows);
    if(!EXT_SAVED_REV)throw Error('저장/복구용 GAS v2가 필요합니다. 승인 배포 전에는 기존 자료를 교체하지 않습니다.');
    if(!reviewed&&!extReviewSave(rows))return false;
    const version=EXT_DRAFT_VERSION;
    const data=await extPost('saveExternalHoldings',{holdings:rows,expectedRevision:EXT_SAVED_REV,confirmReplace:true});
    EXT_SAVED_REV=data.revision;EXT_SAVED_ROWS=extRows(rows);if(version===EXT_DRAFT_VERSION)EXT_UNDO=[];extStoreControls();
    $('externalStatus').textContent='저장 완료 · '+data.count+'종목 · 이전 자료는 저장 복구에서 복원 가능';const button=$('externalSaveBtn');if(button)button.style.display=version===EXT_DRAFT_VERSION?'none':'inline-block';if(version!==EXT_DRAFT_VERSION)$('externalStatus').textContent+=' · 요청 중 편집한 값은 아직 미저장입니다.';
    return true;
  }catch(error){if(error.name!=='StaleSession')$('externalStatus').textContent='저장 실패 · '+SafeDiagnostics.message(error);if(reviewed)throw error;return false}
}
async function showExternalHistory(){
  try{
    const data=await extPost('externalHistory');EXT_HISTORY=data.history||[];const el=$('externalHistory');if(!el)return;
    el.replaceChildren();
    EXT_HISTORY.forEach(item=>{
      const card=document.createElement('div');card.className='mini';
      const title=document.createElement('p');title.textContent=item.createdAt+' · '+item.holdings.length+'종목 · '+item.reason;
      const details=document.createElement('pre');details.textContent=item.holdings.map(x=>x.accountType+' '+x.name+' / 수량 '+x.quantity+' / 평균매입가 '+x.avgPrice).join('\n');
      const button=document.createElement('button');button.textContent='이 내역으로 복원';button.addEventListener('click',()=>restoreExternalSnapshot(item.snapshotId));
      card.append(title,details,button);el.appendChild(card);
    });if(!EXT_HISTORY.length)el.textContent='저장된 복구 기록이 없습니다.';
  }catch(error){if(error.name!=='StaleSession')$('externalStatus').textContent='복구 기록 조회 실패 · '+SafeDiagnostics.message(error)}
}
async function restoreExternalSnapshot(snapshotId){
  const item=EXT_HISTORY.find(x=>x.snapshotId===snapshotId);if(!item)return;
  if(!EXT_SAVED_REV||!window.confirm(item.createdAt+'의 '+item.holdings.length+'종목으로 복원할까요? 임시 편집값도 바뀝니다. 현재 저장 자료는 새 복구 기록으로 보존합니다.'))return;
  try{await extPost('restoreExternalHoldings',{snapshotId,expectedRevision:EXT_SAVED_REV,confirmReplace:true});await loadExternalAssets();$('externalStatus').textContent='복원 완료 · 복원 전 자료도 복구 기록에 보존했습니다.'}catch(error){if(error.name!=='StaleSession')$('externalStatus').textContent='복원 실패 · '+SafeDiagnostics.message(error)}
}

// Re-entering accounts may reuse a valid holdings receipt even after its
// quote observations expire. Refresh the quote lane independently.
async function refreshExternalPricesIfNeeded(current=()=>true){
  if(!current()||!extQuoteScope()||EXT_PRICE_BUSY)return false;
  const codes=[...new Set(EXT_ASSETS.filter(x=>x.match?.status==='matched').map(x=>x.match.code).filter(code=>/^[A-Z0-9]{6}$/.test(code)))];
  const prices=extValuationPrices();
  if(!codes.some(code=>!Number.isFinite(prices[code]?.price)||prices[code].price<=0))return false;
  await refreshExternalPrices(true,{automatic:current});
  return current();
}
async function refreshExternalPrices(silent,{automatic=null}={}){
  if(automatic&&!automatic())return;
  extResolveCodes();if(EXT_PRICE_BUSY)return;EXT_PRICE_BUSY=true;
  const st=$('externalStatus'),run=++EXT_RUN_ID,lane=extQuoteScope();
  const wanted=()=>run===EXT_RUN_ID&&extQuoteScope()===lane&&(!automatic||automatic());
  if(automatic)EXT_AUTO_RUN=run;
  const errorsByCode={},diagnosticsByCode={},nextPrices={};
  try{
    if(!automatic){window.EXT_LAST_QUOTE_ERRORS=errorsByCode;window.EXT_LAST_QUOTE_DIAGNOSTICS=diagnosticsByCode;renderExternalDiagnostics()}
    if(!EXT_ASSETS.length){renderExternalAssets();if(!silent&&st)st.textContent='조회할 외부계좌 종목이 없습니다.';return}
    const codes=[...new Set(EXT_ASSETS.filter(x=>x.match.status==='matched').map(x=>x.match.code))];
    if(!lane){EXT_PRICES={};renderExternalAssets();return}
    const fresh=extNHPrices();
    for(const code of codes){
      const known=cachedAccountDomesticQuote(code,lane,fresh);
      if(known)nextPrices[code]=known.entry;
    }
    if(!automatic){EXT_PRICES=nextPrices;renderExternalAssets()}
    if(!codes.length){if(st)st.textContent='마스터에서 확인된 코드가 없습니다. 확인 필요 종목은 현재가·합계에서 제외합니다.';return}
    if(st&&!automatic)st.textContent='NH 국내주식·ETF 현재가 조회 중...';
    const resolved=await readAccountDomesticQuotes(codes,lane,wanted);
    if(!wanted())return;
    let reused=0,quoteReused=0,pending=0;
    for(const [code,result] of resolved){
      if(result.entry&&extQuoteFresh(result.entry.receivedMs)){
        nextPrices[code]=result.entry;
        if(result.kind==='balance')reused++;
        else if(result.kind==='cache')quoteReused++;
        else pending++;
      }else{
        pending++;
        const diagnostic=SafeDiagnostics.diagnostic(result.diagnostic||{layer:'gas',code:'MISSING_QUOTE'});
        errorsByCode[code]=SafeDiagnostics.text(diagnostic);diagnosticsByCode[code]=diagnostic;
      }
    }
    EXT_PRICES=nextPrices;window.EXT_LAST_QUOTE_ERRORS=errorsByCode;window.EXT_LAST_QUOTE_DIAGNOSTICS=diagnosticsByCode;
    renderExternalAssets();renderExternalDiagnostics();
    const got=codes.filter(code=>EXT_PRICES[code]).length,errors=Object.keys(window.EXT_LAST_QUOTE_ERRORS).length;
    const missing=EXT_ASSETS.filter(x=>x.match.status!=='matched').length;
    if(st)st.textContent='현재가 확인 '+got+'/'+codes.length+'종목 · NH 일반계좌 재사용 '+reused+'종목'+
      (reused?' (30초 미만)':'')+(quoteReused?' · 기존 현재가 재사용 '+quoteReused+'종목':'')+
      (pending?' · 시세 조회 '+(got-reused-quoteReused)+'종목':'')+
      (missing?' · 코드 미확인 '+missing+'행':'')+
      (errors?' · 조회 실패 '+errors+'종목 · '+String(Object.values(window.EXT_LAST_QUOTE_ERRORS)[0]).slice(0,160):'')+
      ' · '+new Date().toLocaleString('ko-KR');
  }catch(e){if(st&&wanted())st.textContent='현재가 조회 실패 · '+SafeDiagnostics.message(e)}
  finally{
    if(run!==EXT_RUN_ID)return;
    EXT_PRICE_BUSY=false;if(EXT_AUTO_RUN===run)EXT_AUTO_RUN=null;
    try{window.MYInvestHoldingQuotesV1?.shared?.fill?.()}catch{}
    if(EXT_PRICE_PENDING){EXT_PRICE_PENDING=false;refreshExternalPrices(true)}
  }
}

function renderExternalDiagnostics(){
  const el=$('externalQuoteDiagnostics');if(!el)return;el.replaceChildren();
  Object.entries(window.EXT_LAST_QUOTE_DIAGNOSTICS||{}).forEach(([code,value])=>{const line=document.createElement('div');line.textContent=(/^[A-Z0-9]{6}$/.test(code)?code:'INVALID_SYMBOL')+' · '+SafeDiagnostics.text(value);el.appendChild(line)});
}
// 다른 화면(관심 종목·산업·테마·TOP20 등)이 보유 종목의 새 현재가를 받으면 계좌 목록을 바로 다시 그린다.
// 조회는 하지 않고(이미 받은 값만 씀), 계좌 화면이 보일 때만, 1.5초 안의 변경은 한 번에, 입력 중이면 끝난 뒤에 그린다.
(function(){
  if(typeof window!=='object'||!window||typeof window.addEventListener!=='function'||typeof document!=='object'||!document)return;
  let timer=0;
  const visible=()=>{const tb=document.getElementById('externalAssetRows');return !!tb&&!document.hidden&&tb.getClientRects().length>0};
  const editing=()=>{const tb=document.getElementById('externalAssetRows'),a=document.activeElement;return !!tb&&!!a&&a!==document.body&&tb.contains(a)&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)};
  function later(){if(timer)return;timer=setTimeout(()=>{timer=0;if(!visible())return;if(editing()){later();return}try{renderExternalAssets()}catch{}},1500)}
  window.addEventListener('myinvest:quote-hub',e=>{
    if(!EXT_ASSETS.length||!visible())return;
    const keys=e?.detail?.keys;
    if(Array.isArray(keys)){const held=new Set(EXT_ASSETS.map(x=>x?.code).filter(Boolean));if(!keys.some(k=>held.has(k)))return}
    later();
  });
})();

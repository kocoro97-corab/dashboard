/* MY INVEST V2 — 보유 종목 현재가를 서버 저장본으로 채우기(서버 우선 구조).
 * 계좌 화면이 NH 현재가를 못 받았거나(미연결·실패) 아직 안 받은 국내 보유 종목만 대상.
 *  - 서버가 5분마다 모은 장중 기록(krxDayTop, 외부 조회 없음)의 마지막 값. 장이 끝난 뒤에도 그날 값은 여기에만 있다
 *    (KRX 일별 종가는 다음 영업일 아침에 나온다).
 *  - 같은 날이거나 더 새로운 KRX 전 종목 일별 종가(krxStockDaily, 외부 조회 없음)가 있으면 그것.
 *  - 오늘 등락률(rate): 위 두 저장본에 든 값과 그 거래일. 거래가 없던 날(거래정지 등)은 0%가 아니라 모름.
 *  - 미국 보유 종목은 현재가에 등락률이 없어, 기존 미국 시세 경로(fillQuotes)로 종목코드만 물어 공용 현재가를 채운다.
 * 값마다 출처와 기준 시각을 붙인다. 보유 종목 코드는 서버의 5분 수집 대상(관심 종목)에 함께 올린다(코드만).
 * 수량·평단 같은 계좌 자료는 서버로 보내지 않는다.
 */
(function(root){
'use strict';
const CODE=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z]{1,5}$/,INTRA_TTL=10*60000,CLOSE_TTL=20*3600000,REFRESH_OPEN=5*60000,REFRESH_CLOSED=3600000,US_RETRY=2,US_SOON=1500,US_LATER=5000,US_LATER_FOR=2*60000,INTRA_KEEP=7*86400000,MAX=50,US_MAX=20;
const kst=t=>new Date(t+9*3600000);
// 쉬는 날(주말·휴장일)인지. 달력 모듈이 없으면 요일만 본다.
const resting=(market,at)=>root.MYInvestMarketRestV1?.off?.(market,at)===true;
function krOpen(at){if(resting('KR',at))return false;const k=kst(at),w=k.getUTCDay(),m=k.getUTCHours()*60+k.getUTCMinutes();return w>0&&w<6&&m>=540&&m<=935}
const dayOf=t=>kst(t).toISOString().slice(0,10);
// 저장본이 바뀌는 구간. 구간이 바뀌면 기다리지 않고 다시 읽는다(08시: 전날 종가 공개, 15:40: 그날 마지막 5분 기록).
function phase(at){const k=kst(at),w=k.getUTCDay(),m=k.getUTCHours()*60+k.getUTCMinutes();return dayOf(at)+(w===0||w===6||resting('KR',at)?'휴일':m<480?'새벽':m<540?'개장 전':m<940?'장중':'마감')}
function usPhase(at){
 try{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));
  const m=Number(p.hour)*60+Number(p.minute),off=['Sat','Sun'].includes(p.weekday)||resting('US',at);return {open:!off&&m>=570&&m<965,key:p.month+p.day+(off?'휴일':m<570?'개장 전':m<965?'장중':'마감')}}catch{return {open:false,key:''}}
}
const num=v=>typeof v==='number'&&Number.isFinite(v);
// 계좌 화면의 국내 보유 종목 코드(외부계좌 확인된 코드 + NH 국내 보유).
function codes(){
 const out=new Set();
 try{for(const x of (typeof EXT_ASSETS!=='undefined'?EXT_ASSETS:[])||[])if(x?.match?.status==='matched'&&CODE.test(String(x.match.code||x.code||'')))out.add(String(x.match.code||x.code))}catch{}
 try{for(const a of (typeof NH_ACCOUNTS!=='undefined'?NH_ACCOUNTS:[])||[])for(const h of a?.domestic?.holdings||[])if(CODE.test(String(h?.code||'')))out.add(String(h.code))}catch{}
 return [...out].sort().slice(0,MAX);
}
// 서버 응답 → 가격 표(순수). 장중 기록이 있으면 그것, 없으면 종가.
function merge(day,close,at){
 const out={};
 if(close?.ok&&Array.isArray(close.rows))for(const r of close.rows)if(CODE.test(r?.code||'')&&r.close>0)
  out[r.code]={price:r.close,observedAt:close.tradingDay+'T15:30:00+09:00',updatedAt:null,source:'KRX 종가 '+close.tradingDay.slice(5).replace('-','/'),receivedMs:at,ttl:CLOSE_TTL,kind:'close',day:close.tradingDay,idle:r.volume===0,rate:num(r.rate)&&r.volume!==0?r.rate:null};
 const F=day?.fields;
 if(Array.isArray(F)&&Array.isArray(day.rows)&&typeof day.day==='string'){
  const i={code:F.indexOf('code'),price:F.indexOf('price'),t:F.indexOf('t'),rate:F.indexOf('rate'),value:F.indexOf('value')};
  for(const r of day.rows){const code=r?.[i.code],p=r?.[i.price],t=String(r?.[i.t]||'');
   if(!CODE.test(code||'')||!(p>0)||!/^\d{4}$/.test(t))continue;
   const idle=i.value>=0&&r[i.value]===0;// 그날 거래가 한 번도 없음(거래정지 등)
   out[code]={price:p,observedAt:day.day+'T'+t.slice(0,2)+':'+t.slice(2)+':00+09:00',updatedAt:null,source:'서버 5분 '+t.slice(0,2)+':'+t.slice(2),receivedMs:at,ttl:INTRA_TTL,kind:'intraday',day:day.day,idle,rate:!idle&&i.rate>=0&&num(r[i.rate])?r[i.rate]:null}}
 }
 return out;
}
function create({post,now=()=>Date.now(),daily=()=>root.MYInvestKrxStockDailyV1?.shared,usFill=codes=>typeof fillQuotes==='function'?fillQuotes(codes,null):null,delay=(fn,ms)=>setTimeout(fn,ms)}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let intra={},closes={},busy=false,lastSig='',lastPhase='',retryAt=0,usCodes=[],usBusy=false,usAt=0,usSig='',usKey='',usRetry=0,usAsked=new Set(),started=false,usTimer=false,usUntil=0;
 // 가장 새로운 거래일의 저장본. 같은 날이면 확정 종가를 쓴다.
 function newest(code){
  const a=intra[code],b=closes[code];
  return a&&now()-Date.parse(a.observedAt)<INTRA_KEEP&&!(b&&b.day>=a.day)?a:b||null;
 }
 function prices(){
  const t=now(),today=dayOf(t),open=krOpen(t),out={};
  for(const code of new Set([...Object.keys(closes),...Object.keys(intra)])){
   const e=newest(code);if(!e)continue;
   if(e.kind==='close'){if(t-e.receivedMs<e.ttl)out[code]=e;continue}
   // 장중에는 10분 안에 받은 기록만 현재가로 쓴다(그 사이 전날 종가로 되돌리지도 않는다). 장 밖에서는 그날의 마지막 값이 가장 새 값이다.
   if(open&&e.day===today&&t-e.receivedMs>=INTRA_TTL)continue;
   out[code]=e.day===today?e:{...e,source:'서버 5분 '+e.day.slice(5).replace('-','/')+' '+e.observedAt.slice(11,16)};
  }
  return out;
 }
 // 저장본에 든 등락률과 그 거래일(없으면 null). idle: 그날 거래가 없어 등락률을 모름.
 function rate(code){const e=newest(code);return e?{rate:e.rate,idle:e.idle===true,day:e.day,at:Date.parse(e.observedAt),source:e.kind==='close'?e.source:'서버 5분 기록 '+e.day.slice(5).replace('-','/')+' '+e.observedAt.slice(11,16)}:null}
 // 서버 5분 기록이 있는 가장 최근 거래일(그날 장이 열렸다는 증거).
 const lastDay=()=>Object.values(intra).reduce((d,e)=>e.day>d?e.day:d,'')||null;
 // 미국 보유 종목코드(계좌 화면이 그린 것). 장중 5분, 그 밖에는 구간이 바뀔 때 한 번만 묻고(등락률이 빈 종목이 남으면 5분 간격으로 두 번까지 더), 다른 읽기가 있으면 다음 차례로 미룬다.
 // 새 종목이 들어오면 1분 주기를 기다리지 않고 곧 묻는다(화면이 그려진 뒤에야 미국 종목을 알 수 있어, 화면을 연 순간의 조회에는 빠진다).
 function holdUs(list){const before=usCodes.join(',');usCodes=[...new Set((list||[]).filter(c=>typeof c==='string'&&US.test(c)))].sort().slice(0,US_MAX);if(usCodes.length&&usCodes.join(',')!==before){askUs(US_SOON);try{root.MYInvestStockStoreV1?.shared?.syncUs?.()?.catch?.(()=>{})}catch{}}return usCodes.length}
 // 곧 묻기. 다른 읽기가 있어 미뤄지면 5초마다 다시 보고, 2분이 지나면 1분 주기에 맡긴다.
 function askUs(ms){if(!started)return;usUntil=now()+US_LATER_FOR;soonUs(ms)}
 function soonUs(ms){
  if(usTimer)return;usTimer=true;
  delay(()=>{usTimer=false;if(!/^#\/accounts/.test(String(root.location?.hash||'')))return;
   void fillUs().then(r=>{if(['later','cut'].includes(r.status)&&now()<usUntil)soonUs(US_LATER)})},ms);
 }
 const usLacks=c=>{const hub=root.MYInvestQuoteHubV1;try{return !(hub.fresh(c,REFRESH_OPEN)&&usKnown(c))}catch{return true}};
 function usKnown(c){try{return num(root.MYInvestQuoteHubV1.read(c)?.rate)}catch{return false}}
 // 조회를 시작한 화면. 도중에 메뉴를 옮기면 공용 시세 읽기가 스스로 그만둔다.
 const usScope=()=>{let g=null;try{g=root.DashboardTransport.readState?.()?.generation??null}catch{}return String(root.location?.hash||'')+'|'+g};
 // 등락률이 아직 없는 미국 종목의 조회 상태: off(이 연결에서는 안 받음) · none(대상 아님) · wait(차례 기다림) · busy(받는 중) · failed(물었지만 못 받음, 곧 다시 물음) · rest(못 받았고 다음 미국 장까지 다시 묻지 않음).
 function usState(code){
  if(root.DashboardTransport?.isRelay?.()!==true)return 'off';
  if(!usCodes.includes(code))return US.test(code)&&usCodes.length<US_MAX?'wait':'none';
  if(usBusy)return 'busy';if(!usAsked.has(code))return 'wait';
  const p=usPhase(now());return !p.open&&!usRetry&&p.key===usKey?'rest':'failed';
 }
 async function fillUs(){
  if(usBusy)return {status:'later'};
  if(!usCodes.length||root.DashboardTransport?.isRelay?.()!==true||root.document?.hidden===true)return {status:'skipped'};
  const t=now(),p=usPhase(t),sig=usCodes.join(',');
  const same=sig===usSig&&p.key===usKey;
  if(same&&(t-usAt<REFRESH_OPEN||!p.open&&!usRetry))return {status:'fresh'};
  const live=root.MYInvestLiveRefreshV1;let state=null;try{state=root.DashboardTransport.readState?.()}catch{}
  if(live?.transportIdle&&!live.transportIdle(state))return {status:'later'};
  // 다른 화면이 방금 받은 종목은 다시 묻지 않는다.
  const want=usCodes.filter(usLacks),left=same&&usRetry?usRetry-1:US_RETRY,scope=usScope();
  let status='ok';usBusy=true;usAt=t;usSig=sig;usKey=p.key;
  try{if(want.length){const job=usFill(want);if(!job)status='skipped';else await job}}
  catch{status='failed'}
  usBusy=false;usRetry=want.some(c=>!usKnown(c))?left:0;
  if(status==='skipped'){usSig='';return {status}}
  // 받는 도중 메뉴를 옮겨 끊긴 것은 물은 것으로 치지 않고, 5분을 기다리지 않고 다시 묻는다.
  if(scope!==usScope()&&want.some(usLacks)){usSig='';status='cut'}
  else for(const c of want)usAsked.add(c);
  if(want.length)root.dispatchEvent?.(new CustomEvent('myinvest:holding-quotes',{detail:{count:want.length,market:'US'}}));
  return {status,count:want.length};
 }
 // 빠진 종목만 서버에서 채운다. force가 아니면 장중 5분, 장 밖엔 한 시간 또는 종목 구성·구간이 바뀔 때.
 async function fill({force=false,missing}={}){
  const fn=send(),list=(missing||codes()).filter(c=>CODE.test(c)).slice(0,MAX);
  // 서버 저장본은 개발 중계에만 있다. 중계가 아닌 연결(GAS 직접)에는 묻지 않는다.
  if(busy||!list.length||typeof fn!=='function'||root.DashboardTransport?.isRelay?.()!==true)return {status:'skipped'};
  const t=now(),sig=list.join(','),step=phase(t);
  if(!force&&sig===lastSig&&step===lastPhase&&t<retryAt)return {status:'fresh'};
  busy=true;lastSig=sig;lastPhase=step;retryAt=t+(krOpen(t)?REFRESH_OPEN:REFRESH_CLOSED);
  // 바뀐 경우에만 서버로 가는 관심 종목 동기화에 보유 코드가 함께 실린다.
  try{root.MYInvestStockStoreV1?.shared?.syncWatch?.()?.catch?.(()=>{})}catch{}
  try{
   const reader=daily();
   const [dayRes,closeRes]=await Promise.allSettled([fn('krxDayTop',{codes:list}),
    reader?.load?reader.load({codes:list}):fn('krxStockDaily',{codes:list}).then(d=>({ok:d?.success!==false,tradingDay:d?.tradingDay,rows:(d?.rows||[]).map(r=>({code:r[0],close:r[3],rate:r[5],volume:r[9]}))}))]);
   const at=now(),ticks=merge(dayRes.status==='fulfilled'?dayRes.value:null,null,at),done=merge(null,closeRes.status==='fulfilled'?closeRes.value:null,at),next={...done,...ticks};
   intra={...intra,...ticks};closes={...closes,...done};
   // 둘 중 하나라도 못 받았으면(혼잡 등) 1분 뒤 다시 묻는다.
   if(dayRes.status==='rejected'||closeRes.status==='rejected'||closeRes.value?.ok===false)retryAt=Math.min(retryAt,at+60000);
   // 서버 5분 기록은 공용 현재가에도 내놓는다(더 새로운 값이 있으면 공용 쪽이 그대로 둔다). 종가는 현재가로 섞지 않는다.
   const hub=root.MYInvestQuoteHubV1;
   if(hub?.offer)for(const [code,e] of Object.entries(next))if(e.kind==='intraday'&&e.day===dayOf(at)){try{hub.offer(code,{price:e.price,rate:e.rate,observedAt:e.observedAt,receivedAt:e.receivedMs,source:'S'})}catch{}}
   const n=Object.keys(next).length;
   if(n){try{if(typeof renderExternalAssets==='function')renderExternalAssets()}catch{}
    root.dispatchEvent?.(new CustomEvent('myinvest:holding-quotes',{detail:{count:n}}))}
   return {status:'ok',count:n};
  }catch{return {status:'failed'}}
  finally{busy=false}
 }
 function start(){
  started=true;
  root.addEventListener?.('myinvest:page-refreshed',e=>{const p=e?.detail?.page;if(['accounts','home'].includes(p))void fill();if(p==='accounts')askUs(0)});
  setInterval(()=>{const h=String(root.location?.hash||'');if(root.document?.hidden===true)return;if(/#\/(accounts|home)?/.test(h))void fill();if(/^#\/accounts/.test(h))void fillUs()},60000);
 }
 return {fill,prices,rate,lastDay,holdUs,fillUs,usState,usCodes:()=>usCodes.slice(),codes,start};
}
const api={create,merge,codes,krOpen,phase,usPhase};
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestHoldingQuotesV1=api;if(root.document&&!root.__MYINVEST_TEST_NO_AUTOSTART){const inst=create();api.shared=inst;inst.start()}}
})(globalThis);

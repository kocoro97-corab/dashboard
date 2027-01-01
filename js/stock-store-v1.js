(function(root){
'use strict';
/* 주도주 기준 종목 저장(개발 중계 D1) 화면 쪽 연결.
 * - leaders(): 전 종목 일봉으로 미리 계산된 20·60일·52주 신고가·장대양봉·20일 평균 거래대금(krxLeaders, 10분 보관)
 * - intraday(codes): 장중 5분 흐름(krxIntraday, 2분 보관). 서버 예약 수집이 쌓는다.
 * - syncWatch(): 관심 종목(myinvest_sector_watch_v2의 국내 종목, 최대 50)을 장중 수집 대상으로 보낸다(바뀐 경우만).
 * - syncUs(): 관심·보유 미국 종목의 코드를 서버가 일봉을 저장해 둘 대상으로 보낸다(usWatch, 일주일에 한 번).
 * - saveThemes(top): 산업·테마 결과의 그날 요약을 30분에 한 번 저장(krxThemeSave).
 * - pinTrades(rows): 원장에 저장한 국내 매매의 (매매일, 종목) 장중 기록을 1년 보관하도록 고정.
 * - review(): 주도주·대장주 선정 기록과 마감 채점, 그날 장 결과(leaderReview, 10분 보관. 지난 쪽은 1시간).
 * 공개 종목 코드·시세만 보낸다. 계좌번호·수량·금액은 보내지 않는다. */
const CODE=/^[0-9][0-9A-Z]{5}$/,WATCH_KEY='myinvest_sector_watch_v2',SYNC_KEY='myinvest_stock_store_watch_v1',US_CODE=/^[A-Z]{1,5}(?:[.-][A-Z])?$/,US_KEY='myinvest_stock_store_us_v1',US_MAX=60,US_AGAIN=7*86400000,US_REST=10*60000,US_OTHER=60*60000;
const LEADER_TTL=10*60000,INTRADAY_TTL=2*60000,FAIL_TTL=20000,THEME_GAP=30*60000,THEME_WAIT=5*60000,REVIEW_TTL=10*60000,REVIEW_OLD=60*60000,KST=9*3600000;
const kstDay=t=>new Date(t+KST).toISOString().slice(0,10);
function create({post,now=()=>Date.now(),storage=()=>{try{return root.localStorage}catch{return null}}}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let leaderHit=null,leaderJob=null,themeAt=0,usRest=0,usJob=null;const intra=new Map(),notes=new Map();
 async function call(action,body){const fn=send();if(typeof fn!=='function')throw Object.assign(Error('NO_TRANSPORT'),{code:'NO_TRANSPORT'});return fn(action,body)}
 // 코드 → {new20,new60,new52,big,value20,days,high20,high60,h250}. 실패하면 빈 Map(화면은 배지 없이 동작).
 // h250: 저장된 일봉(최대 250거래일, 기준일 포함) 안의 최고가. 없으면 null.
 // new52는 true | false | null(일봉이 모자라 판정 안 함). has52: 서버가 52주 값을 주는지(중계가 예전 것이면 false).
 async function leaders({force=false}={}){
  if(!force&&leaderHit&&now()-leaderHit.at<(leaderHit.value.ok?LEADER_TTL:FAIL_TTL))return leaderHit.value;
  if(leaderJob)return leaderJob;
  leaderJob=(async()=>{
   let value={ok:false,map:new Map(),storedDays:0,day:null,has52:false};
   try{const d=await call('krxLeaders',{minValue:0,top:300});
    const f=d?.fields,idx=n=>Array.isArray(f)?f.indexOf(n):-1;
    if(d?.success===true&&Array.isArray(d.rows)&&idx('code')===0){
     const map=new Map();for(const r of d.rows)if(Array.isArray(r)&&CODE.test(r[0]))map.set(r[0],{new20:r[idx('new20')]===true,new60:r[idx('new60')]===true,big:r[idx('big')]===true,new52:typeof r[idx('new52')]==='boolean'?r[idx('new52')]:null,
      value20:Number.isFinite(r[idx('value20')])?r[idx('value20')]:null,days:Number.isSafeInteger(r[idx('days')])?r[idx('days')]:0,high20:r[idx('high20')]??null,high60:r[idx('high60')]??null,h250:r[idx('h250')]>0?r[idx('h250')]:null});
     value={ok:true,map,storedDays:Number.isSafeInteger(d.storedDays)?d.storedDays:0,day:typeof d.tradingDay==='string'?d.tradingDay:null,has52:idx('new52')>=0};
    }
   }catch{}
   leaderHit={at:now(),value};return value;
  })().finally(()=>{leaderJob=null});
  return leaderJob;
 }
 // 오늘(또는 가장 최근 수집일) 5분 흐름. {day, series:{code:[[t,price,rate,value,volume],...]}}
 async function intraday(codes){
  const list=[...new Set((codes||[]).filter(c=>CODE.test(c)))].slice(0,20);if(!list.length)return {ok:false,series:{}};
  const key=list.slice().sort().join(','),hit=intra.get(key);if(hit&&now()-hit.at<(hit.value.ok?INTRADAY_TTL:FAIL_TTL))return hit.value;
  let value={ok:false,series:{}};
  try{const d=await call('krxIntraday',{codes:list});if(d?.success===true&&d.series&&typeof d.series==='object')value={ok:true,day:d.day,series:d.series}}catch{}
  intra.set(key,{at:now(),value});if(intra.size>30)intra.delete(intra.keys().next().value);return value;
 }
 async function syncWatch(){
  void syncUs().catch(()=>{});
  const s=storage();let list=[];
  try{const a=JSON.parse(s?.getItem(WATCH_KEY)||'[]');if(Array.isArray(a))list=a.filter(x=>typeof x==='string'&&CODE.test(x))}catch{}
  // 보유 종목 코드도 서버 5분 수집 대상에 올린다(코드만, 보유 종목 우선).
  try{const held=root.MYInvestHoldingQuotesV1?.codes?.()||[];list=[...new Set([...held.filter(x=>CODE.test(x)),...list])].slice(0,50).sort()}catch{list=[...new Set(list)].sort().slice(0,50)}
  const sig=list.join(',');try{if(s?.getItem(SYNC_KEY)===sig)return {ok:true,skipped:true}}catch{}
  try{const d=await call('krxWatch',{codes:list});if(d?.success===true){try{s?.setItem(SYNC_KEY,sig)}catch{}return {ok:true,count:list.length}}}catch{}
  return {ok:false};
 }
 // 미국 관심·보유 종목의 코드만 보낸다(수량·금액·계좌 없음). 서버는 30일 동안 그 종목의 일봉을 저장해 둔다.
 // 보유 목록은 계좌 화면을 연 뒤에만 알 수 있으므로, 이번 주에 아직 안 보낸 코드가 있을 때만 보낸다. 거절되거나 실패하면 10분 쉰다.
 // 답의 count는 서버 표에 실제로 들어간 개수다. 모자라면(표가 참) 보낸 것으로 적지 않고 나중에 다시 보낸다. 주인이 아닌 계정이면 한 시간 쉰다.
 async function syncUs(){
  if(usJob)return usJob;
  // 저장본은 중계에만 있다. 중계가 아닌 연결(GAS 직접)에는 코드를 보내지 않는다.
  if(root.DashboardTransport?.isRelay?.()!==true)return {ok:false,skipped:true};
  const s=storage(),t=now();let list=[],sent={};if(t<usRest)return {ok:false,skipped:true};
  try{list=(root.MYInvestHoldingQuotesV1?.shared?.usCodes?.()||[]).slice()}catch{}
  try{const a=JSON.parse(s?.getItem(WATCH_KEY)||'[]');if(Array.isArray(a))list.push(...a)}catch{}
  list=[...new Set(list.filter(x=>typeof x==='string'&&US_CODE.test(x)).map(x=>x.replace('.','-')))].slice(0,US_MAX);
  try{const v=JSON.parse(s?.getItem(US_KEY)||'null');if(v&&typeof v==='object')for(const [k,at] of Object.entries(v))if(US_CODE.test(k)&&at<=t&&t-at<US_AGAIN)sent[k]=at}catch{}
  const fresh=list.filter(c=>!Object.hasOwn(sent,c));if(!fresh.length)return {ok:true,skipped:true};
  usJob=(async()=>{
   try{const d=await call('usWatch',{codes:fresh});if(d?.reason==='OWNER_ONLY'){usRest=now()+US_OTHER;return {ok:false}}if(d?.success===true&&d.count>=fresh.length){for(const c of fresh)sent[c]=t;try{s?.setItem(US_KEY,JSON.stringify(sent))}catch{usRest=t+US_REST}return {ok:true,count:fresh.length}}}catch{}
   usRest=now()+US_REST;return {ok:false};
  })().finally(()=>{usJob=null});
  return usJob;
 }
 // 평일 휴장일과 장이 열리기 전에 받은 것은 직전 거래일 값이므로 오늘 날짜로 저장하지 않는다(늦게 여는 날은 그 시각부터).
 // at: 목록을 받기 시작한 시각. 개장 직후에는 원천이 아직 앞 값을 줄 수 있어 5분을 더 기다린다.
 // 테마 요약: no·이름·등락률·거래대금 합계(네이버 원천 단위)·대장주(거래대금 1위).
 async function saveThemes(top,{at=now()}={}){
  const t=now(),k=new Date(t+KST),w=k.getUTCDay(),today=kstDay(t);
  const opened=Date.parse(today+'T00:00:00+09:00')+(root.MyInvestKrxSavedClosePanel?.openMinute?.(today)??540)*60000+THEME_WAIT;
  if(w===0||w===6||root.MYInvestMarketRestV1?.off?.('KR',t)===true||!(at>=opened)||t-themeAt<THEME_GAP||!Array.isArray(top)||!top.length)return {ok:false,skipped:true};
  const themes=[];
  for(const x of top.slice(0,300)){
   const no=String(x?.no??'');if(!/^[0-9A-Za-z_-]{1,20}$/.test(no)||typeof x.name!=='string'||!x.name)continue;
   const rows=Array.isArray(x.rows)?x.rows.filter(r=>CODE.test(r?.code||'')):[];if(!rows.length)continue;
   const lead=rows.reduce((a,b)=>(b.val||0)>(a.val||0)?b:a,rows[0]);
   themes.push({no,name:x.name.slice(0,60),rate:Number.isFinite(x.rate)?x.rate:null,value:Math.max(0,Math.round(Number(x.val)||0)),
    leader:lead.code,leaderName:typeof lead.name==='string'?lead.name.slice(0,40):null,leaderValue:Number.isFinite(lead.val)?Math.max(0,Math.round(lead.val)):null,members:Math.min(500,rows.length)});
  }
  if(!themes.length)return {ok:false};
  themeAt=t;
  try{const d=await call('krxThemeSave',{day:today,themes});return {ok:d?.success===true,saved:d?.saved}}catch{themeAt=0;return {ok:false}}
 }
 // 원장 저장 행 → 최근 20일 안의 국내 매매만 (날짜, 종목) 고정.
 async function pinTrades(rows){
  const cut=kstDay(now()-30*86400000),byDay=new Map();
  for(const r of Array.isArray(rows)?rows:[]){const m=/^KR:([0-9][0-9A-Z]{5})$/.exec(r?.listingId||'');if(!m||!Number.isSafeInteger(r.at))continue;const d=kstDay(r.at);if(d<cut)continue;
   const set=byDay.get(d)||new Set();set.add(m[1]);byDay.set(d,set)}
  let pinned=0;
  for(const [day,set] of byDay){const codes=[...set];for(let i=0;i<codes.length;i+=20){try{const d=await call('krxIntradayPin',{day,codes:codes.slice(i,i+20)});if(d?.success===true)pinned+=Math.min(20,codes.length-i)}catch{}}}
  return {ok:true,pinned};
 }
 // 복기 기록 한 쪽. 실패하면 던진다(화면이 '못 읽음'과 '기록 없음'을 가를 수 있게).
 function review({market='KR',days=10,before=null,results=false,force=false}={}){
  const key=[market,days,before,results].join('|'),hit=notes.get(key),t=now();if(hit&&(hit.job||!force&&t-hit.at<(before?REVIEW_OLD:REVIEW_TTL)))return hit.job||Promise.resolve(hit.value);
  const e={at:t,job:null,value:null};notes.set(key,e);if(notes.size>40)notes.delete(notes.keys().next().value);
  e.job=(async()=>{const d=await call('leaderReview',{market,days,...(before?{before}:{}),...(results?{results:true}:{})});
   if(d?.success!==true||d.market!==market||!Array.isArray(results?d.results:d.picks))throw Object.assign(Error('REVIEW_FORMAT'),{code:'REVIEW_FORMAT'});e.value=d;e.at=now();return d})();
  e.job.then(()=>{e.job=null},()=>{if(notes.get(key)===e)notes.delete(key)});return e.job;
 }
 return Object.freeze({leaders,intraday,review,syncWatch,syncUs,saveThemes,pinTrades});
}
const api={create};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestStockStoreV1=Object.freeze({...api,shared:create()});
})(globalThis);

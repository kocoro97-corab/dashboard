/* MY INVEST V2 — 보유 종목 현재가를 서버 저장본으로 채우기(서버 우선 구조).
 * 계좌 화면이 NH 현재가를 못 받았거나(미연결·실패) 아직 안 받은 국내 보유 종목만 대상.
 *  - 국내 정규장: 서버가 5분마다 모은 장중 기록(krxDayTop, 외부 조회 없음)의 마지막 값.
 *  - 그 밖·기록 없음: 서버에 저장된 KRX 전 종목 일별 종가(krxStockDaily, 외부 조회 없음).
 * 값마다 출처와 기준 시각을 붙인다. 보유 종목 코드는 서버의 5분 수집 대상(관심 종목)에 함께 올린다(코드만).
 * 수량·평단 같은 계좌 자료는 서버로 보내지 않는다.
 */
(function(root){
'use strict';
const CODE=/^[0-9][0-9A-Z]{5}$/,INTRA_TTL=10*60000,CLOSE_TTL=20*3600000,REFRESH_OPEN=5*60000,MAX=50;
const kst=t=>new Date(t+9*3600000);
function krOpen(at){const k=kst(at),w=k.getUTCDay(),m=k.getUTCHours()*60+k.getUTCMinutes();return w>0&&w<6&&m>=540&&m<=935}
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
  out[r.code]={price:r.close,observedAt:close.tradingDay+'T15:30:00+09:00',updatedAt:null,source:'KRX 종가 '+close.tradingDay.slice(5).replace('-','/'),receivedMs:at,ttl:CLOSE_TTL,kind:'close'};
 const F=day?.fields;
 if(Array.isArray(F)&&Array.isArray(day.rows)&&typeof day.day==='string'){
  const i={code:F.indexOf('code'),price:F.indexOf('price'),t:F.indexOf('t'),rate:F.indexOf('rate')};
  for(const r of day.rows){const code=r?.[i.code],p=r?.[i.price],t=String(r?.[i.t]||'');
   if(!CODE.test(code||'')||!(p>0)||!/^\d{4}$/.test(t))continue;
   out[code]={price:p,observedAt:day.day+'T'+t.slice(0,2)+':'+t.slice(2)+':00+09:00',updatedAt:null,source:'서버 5분 '+t.slice(0,2)+':'+t.slice(2),receivedMs:at,ttl:INTRA_TTL,kind:'intraday',rate:i.rate>=0&&Number.isFinite(r[i.rate])?r[i.rate]:null}}
 }
 return out;
}
function create({post,now=()=>Date.now(),daily=()=>root.MYInvestKrxStockDailyV1?.shared}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let table={},busy=false,lastAt=0,lastSig='';
 function prices(){
  const t=now(),out={};
  for(const [code,e] of Object.entries(table))if(t-e.receivedMs<e.ttl)out[code]=e;
  return out;
 }
 // 빠진 종목만 서버에서 채운다. force가 아니면 장중 5분, 장 밖엔 종목 구성이 바뀔 때만.
 async function fill({force=false,missing}={}){
  const fn=send(),list=(missing||codes()).filter(c=>CODE.test(c)).slice(0,MAX);
  // 서버 저장본은 개발 중계에만 있다. 중계가 아닌 연결(GAS 직접)에는 묻지 않는다.
  if(busy||!list.length||typeof fn!=='function'||root.DashboardTransport?.isRelay?.()!==true)return {status:'skipped'};
  const t=now(),sig=list.join(','),open=krOpen(t);
  if(!force&&sig===lastSig&&t-lastAt<(open?REFRESH_OPEN:CLOSE_TTL))return {status:'fresh'};
  busy=true;lastAt=t;lastSig=sig;
  // 바뀐 경우에만 서버로 가는 관심 종목 동기화에 보유 코드가 함께 실린다.
  try{root.MYInvestStockStoreV1?.shared?.syncWatch?.()?.catch?.(()=>{})}catch{}
  try{
   const reader=daily();
   const [dayRes,closeRes]=await Promise.allSettled([open?fn('krxDayTop',{codes:list}):Promise.resolve(null),
    reader?.load?reader.load({codes:list}):fn('krxStockDaily',{codes:list}).then(d=>({ok:d?.success!==false,tradingDay:d?.tradingDay,rows:(d?.rows||[]).map(r=>({code:r[0],close:r[3]}))}))]);
   const next=merge(dayRes.status==='fulfilled'?dayRes.value:null,closeRes.status==='fulfilled'?closeRes.value:null,now());
   table={...table,...next};
   // 서버 5분 기록은 공용 현재가에도 내놓는다(더 새로운 값이 있으면 공용 쪽이 그대로 둔다). 종가는 현재가로 섞지 않는다.
   const hub=root.MYInvestQuoteHubV1;
   if(hub?.offer)for(const [code,e] of Object.entries(next))if(e.kind==='intraday'){try{hub.offer(code,{price:e.price,rate:Number.isFinite(e.rate)?e.rate:null,observedAt:e.observedAt,receivedAt:e.receivedMs,source:'S'})}catch{}}
   const n=Object.keys(next).length;
   if(n){try{if(typeof renderExternalAssets==='function')renderExternalAssets()}catch{}
    root.dispatchEvent?.(new CustomEvent('myinvest:holding-quotes',{detail:{count:n}}))}
   return {status:'ok',count:n};
  }catch{return {status:'failed'}}
  finally{busy=false}
 }
 function start(){
  root.addEventListener?.('myinvest:page-refreshed',e=>{if(['accounts','home'].includes(e?.detail?.page))void fill()});
  setInterval(()=>{const h=String(root.location?.hash||'');if(krOpen(now())&&/#\/(accounts|home)?/.test(h)&&root.document?.hidden!==true)void fill()},60000);
 }
 return {fill,prices,codes,start};
}
const api={create,merge,codes,krOpen};
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestHoldingQuotesV1=api;if(root.document&&!root.__MYINVEST_TEST_NO_AUTOSTART){const inst=create();api.shared=inst;inst.start()}}
})(globalThis);

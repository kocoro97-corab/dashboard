/* MY INVEST V2 — 휴장일에는 시세를 묻지 않는다(한국·미국을 따로 본다).
 * 달력(한국: KRX 일정표, 미국: NYSE 달력)으로 오늘이 쉬는 날(주말·휴장일)인지 알고, 쉬는 날에는 직전 거래일의 마감 자료를
 * 한 번만 받아 두었다가 다음 거래일까지 그것만 돌려준다. '다시 조회'를 눌러도 같다(쉬는 날에는 바뀔 값이 없다).
 *  - 확정: 답에 적힌 날짜가 직전 거래일이거나(날짜가 없는 답은 쉬는 날에 받은 것) → 다음 거래일까지 다시 묻지 않는다.
 *  - 잠정: 답의 날짜가 더 옛날이면(일봉이 아직 안 올라온 아침, 거래가 멈춘 종목) 오전에는 한 시간에 한 번, 낮 12시 뒤에 받은 것은 다음 날 한 번만 더 묻는다.
 *    서버가 일봉으로 만드는 순위·지표는 쉬는 날 오후에도 채워지므로, 직전 거래일 자료가 올 때까지 한 시간에 한 번 묻는다.
 *  - 오늘 날짜의 값이 오면 달력이 틀린 것이므로 그날은 평소처럼 묻는다.
 *  - 실패한 답·일부만 온 답·서버가 대신 준 지난 값은 보관하지 않는다.
 * 거래일에는 아무것도 바꾸지 않는다. 환율·해외 선물·금리·뉴스·계좌는 다루지 않는다(국내 지수 선물은 한국 휴장일에 함께 쉰다).
 * 종목 코드를 담아 보낸 요청의 답은 이 탭의 기억에만 두고, 코드 없는 공개 시세만 이 기기에 남긴다.
 * 로그아웃하면(로그인 시간이 끝난 때도 같다) 정해진 공개 지수의 시세·차트만 남기고 모두 지운다. 지수 주소는 누구에게나 같아
 * 보유·관심 종목을 드러내지 않는다. 남긴 지수 자료도 로그인해야 화면에 쓰인다.
 */
(function(root){
'use strict';
const HOUR=3600000,DAY=24*HOUR,ZONE={KR:'Asia/Seoul',US:'America/New_York'},EVENING=1200,NOON=720,NIGHT_END=370;
const MAX_ENTRIES=400,MAX_BYTES=12e6,MAX_ONE=600000,DB='myinvest-v2-market-rest-v1',STORE='closed-day',WAIT_MS=1500;
// 중계가 일봉을 채운 뒤에 바뀌는 답(5분 기록은 쉬는 날에 쌓이지 않으므로 뺀다).
const FILLED_LATER=/^krx(?!Intraday)/;
const KR_CODE=/^[0-9][0-9A-Z]{5}$/,DATE=/^\d{4}-\d\d-\d\d$/,formats={};
// ---- 달력 ----
function clock(market,at){
 const f=formats[market]??=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE[market],year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const p=Object.fromEntries(f.formatToParts(at).map(x=>[x.type,x.value]));
 return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};
}
const shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const weekend=day=>new Date(day+'T00:00:00Z').getUTCDay()%6===0;
// 쉬는 날인지. 달력에 없는 해의 평일은 여는 날로 본다(평소처럼 묻는다).
function closedDay(market,day){
 if(weekend(day))return true;
 try{return market==='KR'?root.MyInvestKrxSavedClosePanel?.dayStatus?.(day)==='closed':root.MYInvestUsTopV1?.closing?.(day)?.close===0}catch{return false}
}
const wrong={};// 달력은 쉬는 날이라는데 그날 값이 온 날
const off=(market,at=Date.now())=>{if(!ZONE[market])return false;const day=clock(market,at).day;return wrong[market]!==day&&closedDay(market,day)};
function lastDay(market,at=Date.now()){let day=shift(clock(market,at).day,-1);for(let i=0;i<20&&closedDay(market,day);i++)day=shift(day,-1);return day}
// 정규장 시간인지(휴장일·늦은 개장·조기 폐장 반영).
function open(market,at=Date.now()){
 if(off(market,at))return false;const n=clock(market,at);if(weekend(n.day))return false;
 if(market==='KR')return n.minute>=(root.MyInvestKrxSavedClosePanel?.openMinute?.(n.day)??540)&&n.minute<930;
 return n.minute>=570&&n.minute<(root.MYInvestUsTopV1?.closing?.(n.day)?.close??960);
}
// 지금 받은 답이 어느 거래일의 마감 자료인지. 쉬는 날이거나, 내일이 쉬는 날인 거래일의 20시 뒤일 때만 있다.
function closeDay(market,at){
 if(off(market,at))return lastDay(market,at);
 const n=clock(market,at);return n.minute>=EVENING&&!closedDay(market,n.day)&&closedDay(market,shift(n.day,1))?n.day:null;
}
// ---- 어떤 요청인지 ----
const US_INDEX=new Set(['^GSPC','^IXIC','^DJI','^SOX','^NDX','^RUT','^VIX','^TNX','^IRX']),KR_INDEX=new Set(['^KS11','^KQ11']);
// 네이버 지수 일봉(종목 화면 상세 차트 '일', 시장추세 예비 조회). 두 쪽을 함께 받아 잇는다.
const KR_INDEX_DAILY=/^https:\/\/m\.stock\.naver\.com\/api\/index\/(KOSPI|KOSDAQ)\/price\?pageSize=60&page=[12]$/,secondPage=key=>key.endsWith('&page=2')&&KR_INDEX_DAILY.test(key.slice(4));
// 공개 시세 주소 → 'KR' | 'US' | null(환율·선물·금리·뉴스처럼 따로 도는 것).
function urlMarket(url){
 let u;try{u=new URL(url)}catch{return null}
 if(u.protocol!=='https:')return null;const h=u.hostname,p=u.pathname;
 if(/^query[12]\.finance\.yahoo\.com$/.test(h)){
  const m=/^\/v8\/finance\/chart\/([^/]+)$/.exec(p);if(!m)return null;let s;try{s=decodeURIComponent(m[1]).toUpperCase()}catch{return null}
  return KR_INDEX.has(s)||/^[0-9][0-9A-Z]{5}\.K[SQ]$/.test(s)?'KR':US_INDEX.has(s)||/^[A-Z]{1,5}([.-][A-Z]{1,2})?$/.test(s)?'US':null;
 }
 if(h==='polling.finance.naver.com')return /^\/api\/realtime\/domestic\/(index|stock)\//.test(p)?'KR':null;
 if(h==='m.stock.naver.com')return /^\/api\/stocks\/(theme|industry)(\/|$)/.test(p)||KR_INDEX_DAILY.test(url)?'KR':null;
 if(h==='stock.naver.com')return /^\/api\/domestic\/market\/theme(\/|$)/.test(p)||p==='/api/securityFe/api/index/KOSPI/integration'?'KR':p==='/api/polling/worldstock/index'?'US':null;
 if(h==='finance.daum.net')return /^\/api\/(quotes|charts)\/A[0-9][0-9A-Z]{5}(\/|$)/.test(p)?'KR':null;
 if(h==='api.stock.naver.com')return /^\/(stock|etf|chart\/foreign\/item)\//.test(p)?'US':null;
 return null;
}
// 변동성 지수와 금리는 주식시장이 쉬는 평일에도 움직일 수 있어(성금요일 채권시장 등) 주말에만 묻지 않는다.
const OWN=/\/chart\/(%5E|\^)(VIX|TNX|IRX)(\?|$)/i;
// 이 지수에 오늘 날짜가 적혀 오면 달력이 틀린 것으로 본다.
const PROOF=/\/chart\/(%5E|\^)(KS11|KQ11|GSPC|IXIC|DJI)(\?|$)|\/realtime\/domestic\/index\//i;
// 로그아웃해도 기기에 남기는 주소: 정해진 지수의 시세·차트뿐이다. 모양이 조금이라도 다르면 지운다.
const NAVER_WORLD=new Set(['.INX','.IXIC','.DJI','.SOX','.VIX']),SPAN=/^\?interval=(1d|1wk|1mo)&range=(1d|3mo|1y|2y|5y|10y|max)$/;
function indexUrl(url){
 let u;try{u=new URL(url)}catch{return false}
 if(u.href!==url||u.username||u.password||u.port||u.hash||!urlMarket(url))return false;const h=u.hostname,p=u.pathname;
 if(h==='query1.finance.yahoo.com'){let s;try{s=decodeURIComponent(p.slice(p.lastIndexOf('/')+1))}catch{return false}return (KR_INDEX.has(s)||US_INDEX.has(s))&&SPAN.test(u.search)}
 if(h==='polling.finance.naver.com')return /^\/api\/realtime\/domestic\/index\/(KOSPI|KOSDAQ)$/.test(p)&&!u.search;
 if(h==='m.stock.naver.com')return KR_INDEX_DAILY.test(url);
 if(h!=='stock.naver.com'||p!=='/api/polling/worldstock/index')return false;
 const m=/^\?reutersCodes=([.A-Z,]+)$/.exec(u.search);return !!m&&m[1].split(',').every(c=>NAVER_WORLD.has(c));
}
const stays=key=>typeof key==='string'&&key.startsWith('url|')&&indexUrl(key.slice(4));
// ---- 화면에 적을 마감 날짜 ----
const quoteMarket=id=>KR_INDEX.has(id)||id==='k3'||id==='k4'?'KR':US_INDEX.has(id)?'US':null;
// 이 지수·국내 지수 선물이 지금 쉬는 시장의 것인지. 변동성 지수와 금리는 주말에만 쉰다.
function resting(id,at=Date.now()){const m=quoteMarket(id);return !!m&&off(m,at)&&(!OWN.test('/chart/'+id)||weekend(clock(m,at).day))}
// 그 거래일의 마감 값이 적히는 시각(분) [부터, 앞까지]. 금리 지수의 마지막 값은 마감 직전(15:59)으로 적힌다.
// 국내 지수 선물의 정규장은 15:45에 끝나고, 18:00부터는 밤 거래 값이라 마감이 아니다.
function closeSpan(id,day){
 if(id==='k3'||id==='k4')return [945,1080];if(quoteMarket(id)==='KR')return [930,1440];
 return [(root.MYInvestUsTopV1?.closing?.(day)?.close||960)-(id==='^TNX'||id==='^IRX'?2:0),1440];
}
// 직전 거래일 정규장이 끝난 뒤에 적힌 값이면 그 거래일(YYYY-MM-DD), 아니면 null. 날짜를 모르거나 장중 값이면 마감이라 하지 않는다.
function closeSeen(id,observedAt,at){
 if(!Number.isFinite(observedAt)||observedAt<=0||observedAt>at)return null;
 const m=quoteMarket(id),last=lastDay(m,at),c=clock(m,observedAt);if(c.day!==last)return null;
 const [from,until]=closeSpan(id,last);return c.minute>=from&&c.minute<until?last:null;
}
// 쉬는 시장의 직전 거래일 마감 값이면 그 거래일, 아니면 null.
const closeOf=(id,observedAt,at=Date.now())=>resting(id,at)?closeSeen(id,observedAt,at):null;
// 이 지수의 정규장이 오늘 아직 열리지 않았는지(거래일의 개장 전). 국내 지수 선물은 주식보다 15분 먼저 연다.
function beforeOpen(id,at){
 const m=quoteMarket(id);if(!m||off(m,at))return false;const n=clock(m,at);
 return n.minute<(m==='KR'?(root.MyInvestKrxSavedClosePanel?.openMinute?.(n.day)??540)-(id==='k3'||id==='k4'?15:0):570);
}
// 가장 최근 마감 값인지: 직전 거래일 마감 값이고 그 뒤로 정규장이 열리지 않았으면(쉬는 날이거나 개장 전) 그 거래일, 아니면 null.
// 연휴가 길면 날 수로는 오래돼 보여도 이보다 새로운 값이 없다.
const latestClose=(id,observedAt,at=Date.now())=>resting(id,at)||beforeOpen(id,at)?closeSeen(id,observedAt,at):null;
// 미국 지수의 시세 한 건은 20시 전에 받았어도, 원천 시각이 그날 마감 뒤이고 마감 45분 뒤(늦게 오는 시세까지 반영된 때)에 받았으면 그날 마감 자료다.
// 중계의 예약 저장은 토요일 07시(뉴욕 금요일 저녁)에 멈춰, 보통 주말의 저장본이 모두 이렇다. 다음 날이 쉬는 날이 아니면 null.
const QUOTE=/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/([^/?]+)\?interval=1d&range=1d$/,LATE=45;
function earlyClose(url,text,at){
 try{
  const id=decodeURIComponent(QUOTE.exec(url)?.[1]??'');if(!US_INDEX.has(id))return null;
  const got=clock('US',at);if(closedDay('US',got.day)||!closedDay('US',shift(got.day,1)))return null;
  const seen=JSON.parse(text)?.chart?.result?.[0]?.meta?.regularMarketTime*1000;if(!Number.isFinite(seen)||seen>at)return null;
  const [from]=closeSpan(id,got.day),o=clock('US',seen);return o.day===got.day&&o.minute>=from&&got.minute>=from+LATE?got.day:null;
 }catch{return null}
}
// 일봉이 가장 최근에 끝난 거래일의 것인지: 직전 거래일의 봉을 그날 마감 뒤에 받았고, 그 뒤로 정규장이 열리지 않았을 때만 true.
// 일봉에는 마감이 아니라 그날 개장 시각(또는 0시)이 적히므로 날짜로 본다. 장중에 받은 봉은 그날 종가가 아니라서 받은 시각도 본다.
function latestBar(market,barAt,receivedAt,at=Date.now()){
 if(!ZONE[market]||![barAt,receivedAt].every(t=>Number.isFinite(t)&&t>0&&t<=at))return false;
 const id=market==='KR'?'^KS11':'^GSPC';if(!off(market,at)&&!beforeOpen(id,at))return false;
 const last=lastDay(market,at),got=clock(market,receivedAt);
 return clock(market,barAt).day===last&&(got.day>last||got.day===last&&got.minute>=closeSpan(id,last)[0]);
}
// 이 시각의 거래일 뒤로 국내 지수 선물의 낮 장이 아직 열리지 않았는지(쉬는 날이거나 개장 전이고, 직전 거래일의 것). 선물은 주식보다 15분 먼저 연다.
function unopenedSince(seen,at=Date.now()){
 if(!Number.isFinite(seen)||seen<=0||seen>at)return false;const n=clock('KR',at);
 if(!off('KR',at)&&n.minute>=(root.MyInvestKrxSavedClosePanel?.openMinute?.(n.day)??540)-15)return false;
 return clock('KR',seen).day>=lastDay('KR',at);
}
// 봉이 적힌 날(그 시장 시각).
const barDay=(id,t)=>{const m=quoteMarket(id);return m&&Number.isFinite(t)?clock(m,t).day:null};
// 쉬는 시장의 직전 거래일. 거래일이면 null.
const restSince=(market,at=Date.now())=>off(market,at)?lastDay(market,at):null;
// 서버 저장본·시세 읽기(쓰기·계좌·알림은 없음).
const ACTIONS=Object.freeze({krxDayTop:'KR',krxIntradayTop:'KR',krxIntraday:'KR',krxStockDaily:'KR',krxStockSeries:'KR',krxPeriodTop:'KR',krxEtfTop:'KR',krxLeaders:'KR',krxLeaderChange:'KR',nhExternalQuotes:'KR',nhQuotes:'KR',
 usTop:'US',nhUsQuotes:'US',nhUsDaily:'US'});
function actionKey(action,extra){
 const e={...extra};if(Array.isArray(e.codes))e.codes=[...e.codes].sort();
 return action+'|'+JSON.stringify(Object.keys(e).sort().map(k=>[k,e[k]]));
}
// ---- 답에 적힌 거래일 ---- {ok:보관해도 되는 답인지, day:날짜(없으면 null), done:묻는 날을 정한 요청이라 늦은 날짜가 아님}
const newest=days=>days.reduce((a,d)=>DATE.test(d||'')&&(!a||d>a)?d:a,null);
function textDay(text,market){
 const days=[];
 for(const m of text.matchAll(/"regularMarketTime":(\d{9,11})\b/g))days.push(clock(market,Number(m[1])*1000).day);
 for(const m of text.matchAll(/"localTradedAt":"(\d{4}-\d\d-\d\d)/g))days.push(m[1]);
 return newest(days);
}
const filled=v=>Array.isArray(v)?v.length>0:!!v&&typeof v==='object'&&Object.keys(v).length>0;
function answerDay(action,extra,d,at=Date.now()){
 const no={ok:false,day:null};if(!d||d.success!==true||d.stale)return no;
 const asked=extra?.day||extra?.tradingDay||null,all=map=>(extra?.codes||[]).every(c=>map?.[c]!=null),clean=!filled(d.errors);
 if(action==='usTop')return {ok:d.status==='ok'&&filled(d.rows),day:newest((d.rows||[]).map(x=>Number.isFinite(x?.at)?clock('US',x.at).day:null))};
 if(action==='nhUsQuotes')return {ok:clean&&filled(d.prices)&&all(d.prices),day:newest(Object.values(d.prices||{}).map(x=>{const t=typeof x?.observedAt==='string'?Date.parse(x.observedAt):x?.observedAt;return Number.isFinite(t)?clock('US',t).day:null}))};
 if(action==='nhUsDaily')return {ok:clean&&filled(d.series)&&all(d.series),day:null};
 // 받은 시각이 적힌 현재가는 화면이 30초만 믿으므로 보관해도 쓸 수 없다.
 if(action==='nhExternalQuotes')return {ok:clean&&filled(d.prices)&&all(d.prices)&&Object.values(d.prices).every(x=>x?.observedAt==null),day:null};
 // 국내 지수 선물: 밤 거래가 새벽 6시까지 이어지므로 새벽 값은 앞 거래일 것으로 보고, 밤 거래가 끝난 쉬는 날에만 보관한다.
 if(action==='nhQuotes'){const want=(extra?.items||[]).map(x=>x?.k);return {ok:clean&&want.length>0&&want.every(k=>d.data?.[k]!=null&&(k!=='k4'||Number.isFinite(d.data[k].observedAt)))&&off('KR',at)&&clock('KR',at).minute>=NIGHT_END,day:newest(want.map(k=>{const t=d.data?.[k]?.observedAt;return Number.isFinite(t)?clock('KR',t-6*HOUR).day:null}))}}
 if(action==='krxStockSeries')return {ok:filled(d.series),day:newest([d.to,...Object.values(d.series||{}).map(l=>Array.isArray(l)?String(l.at(-1)?.[0]||''):null)])};
 const day=d.tradingDay||d.day||null,body=action==='krxIntraday'?d.series:action==='krxLeaderChange'?d.items:d.rows;
 // 기준으로 거른 순위는 맞는 종목이 하나도 없는 것도 답이다.
 return {ok:(['krxPeriodTop','krxEtfTop'].includes(action)?Array.isArray(body):filled(body))&&DATE.test(day||''),day,done:!!asked&&asked===day};
}
// ---- 이 기기에 남기기(코드 없는 공개 시세만) ----
function disk(idb){
 const run=(mode,work)=>new Promise(resolve=>{
  let out=null,db=null,over=false;const end=()=>{if(over)return;over=true;clearTimeout(timer);try{db?.close()}catch{}resolve(out)},timer=setTimeout(end,WAIT_MS);
  try{const req=idb.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:'key'});req.onerror=req.onblocked=end;
   req.onsuccess=()=>{db=req.result;if(over){db.close();return}try{db.onversionchange=()=>db.close();const tx=db.transaction(STORE,mode);tx.oncomplete=end;tx.onerror=tx.onabort=end;work(tx.objectStore(STORE),v=>{out=v})}catch{end()}};
  }catch{end()}
 });
 return {all:()=>run('readonly',(s,set)=>{const r=s.getAll();r.onsuccess=()=>set(r.result)}),put:e=>run('readwrite',s=>s.put(e)),drop:keys=>run('readwrite',s=>keys.forEach(k=>s.delete(k))),clear:()=>run('readwrite',s=>s.clear()),
  // 남길 것만 두고 지운다. 목록을 못 읽으면 모두 지운다.
  prune:ok=>run('readwrite',s=>{const r=s.getAllKeys();r.onerror=e=>{e.preventDefault();s.clear()};r.onsuccess=()=>{for(const k of r.result)if(!ok(k))s.delete(k)}})};
}
function create({now=()=>Date.now(),store=(()=>{try{return root.indexedDB?disk(root.indexedDB):null}catch{return null}})()}={}){
 const held=new Map(),stats={hits:0,stored:0};let bytes=0,loaded=!store,era=0;
 const remove=key=>{const e=held.get(key);if(e){bytes-=e.text.length;held.delete(key)}};
 const live=(e,t)=>{
  if(!off(e.market,t)||e.last!==lastDay(e.market,t)||t<e.at)return false;if(e.final)return true;
  // 지수 일봉의 둘째 쪽은 옛 날짜만 담으므로 첫 쪽을 따른다. 첫 쪽을 나중에 다시 받았으면 잇는 자리가 어긋나 함께 다시 받는다.
  if(secondPage(e.key)){const one=held.get(e.key.slice(0,-1)+'1');return !!one&&one.at<=e.at+60000&&live(one,t)}
  const a=clock(e.market,e.at),n=clock(e.market,t);return closedDay(e.market,a.day)&&a.minute>=NOON&&!FILLED_LATER.test(e.key)?a.day===n.day:t-e.at<HOUR;
 };
 const ready=loaded?Promise.resolve():(async()=>{const mine=era;
  try{const t=now(),gone=[];
   for(const e of await store.all()||[]){
    const sound=ZONE[e?.market]&&typeof e.key==='string'&&typeof e.text==='string'&&e.text.length<=MAX_ONE&&Number.isSafeInteger(e.at)&&DATE.test(e.last||'');
    const keep=sound&&t>=e.at&&(off(e.market,t)?e.last===lastDay(e.market,t):e.last===clock(e.market,t).day);
    if(!keep||held.size>=MAX_ENTRIES||bytes+e.text.length>MAX_BYTES)gone.push(e?.key);else if((mine===era||stays(e.key))&&!held.has(e.key)){held.set(e.key,e);bytes+=e.text.length}
   }
   if(gone.length)void store.drop(gone.filter(k=>typeof k==='string'));
  }catch{}loaded=true})();
 function take(key,market){
  const e=held.get(key);if(!e||e.market!==market||!live(e,now()))return null;stats.hits++;return {text:e.text,at:e.at,final:e.final};
 }
 function put(key,market,text,{at=now(),day=null,done=false,keep=false,proof=false,close=null}={}){
  const t=now();if(typeof text!=='string'||!text||text.length>MAX_ONE||!Number.isSafeInteger(at)||at>t)return false;
  const last=closeDay(market,at)??close;if(!last)return false;
  if(day&&day>last){if(proof&&day===clock(market,t).day)wrong[market]=day;return false}
  const e={key,market,text,at,last,keep,final:!day||done||day===last};
  // 거래일 저녁에 받은 날짜 없는 답은 마감 자료인지 알 수 없어 쉬는 날에 한 번 더 확인한다.
  if(!day&&!off(market,at))e.final=false;
  const old=held.get(key);if(old&&old.last===last&&(old.final&&!e.final||old.at>at))return false;
  remove(key);held.set(key,e);bytes+=text.length;stats.stored++;
  const gone=[];while(held.size>MAX_ENTRIES||bytes>MAX_BYTES){const k=held.keys().next().value;if(held.get(k).keep)gone.push(k);remove(k)}
  if(store){if(keep)void store.put(e);if(gone.length)void store.drop(gone)}
  return true;
 }
 // 화면이 아직 저장본을 읽는 중인지(쉬는 날에만 기다린다).
 const waiting=market=>!!market&&!loaded&&off(market,now());
 const marketOf=url=>{const m=urlMarket(url);return m&&OWN.test(url)&&!weekend(clock(m,now()).day)?null:m};
 const api={ready,take,put,waiting,
  url:{market:marketOf,held:url=>{const m=marketOf(url),e=m&&held.get('url|'+url);return !!e&&live(e,now())},
   take:url=>{const m=marketOf(url);return m?take('url|'+url,m):null},
   put:(url,text,at=now())=>{
    // 변동성 지수·금리의 금요일 마감 자료는 금요일 저녁에 받았어도 주말에 쓰도록 남긴다.
    const close=earlyClose(url,text,at),m=marketOf(url)??(close&&weekend(shift(close,1))?'US':null);
    return m?put('url|'+url,m,text,{at,day:textDay(text,m),keep:true,proof:PROOF.test(url),close}):false}},
  action:{market:name=>Object.hasOwn(ACTIONS,name)?ACTIONS[name]:null,
   take:(name,extra)=>api.action.peek(name,extra)?.data??null,
   // 받은 시각까지 함께 준다(화면이 지금 받은 것처럼 적지 않게).
   peek:(name,extra)=>{const m=api.action.market(name),e=m&&take(actionKey(name,extra),m);if(!e)return null;try{return {data:JSON.parse(e.text),at:e.at}}catch{return null}},
   put:(name,extra,data)=>{const m=api.action.market(name);if(!m||!closeDay(m,now()))return false;const a=answerDay(name,extra,data,now());if(!a.ok)return false;
    return put(actionKey(name,extra),m,JSON.stringify(data),{day:a.day,done:a.done===true,keep:!extra?.codes,proof:m==='KR'&&!['nhExternalQuotes','nhQuotes'].includes(name)})}},
  // 접속이 바뀌면 종목 코드를 담은 답을 버리고, 로그아웃하면 공개 지수 자료만 남기고 기기에 둔 것까지 모두 지운다.
  clear:({disk:all=false}={})=>{if(all)era++;for(const [k,e] of [...held])if(all?!stays(k):!e.keep)remove(k);return all&&store?store.prune(stays):Promise.resolve()},
  state:()=>({...stats,held:held.size,bytes,loaded})};
 return Object.freeze(api);
}
const api={off,open,lastDay,closeDay,resting,closeOf,latestClose,latestBar,unopenedSince,barDay,restSince,indexUrl,urlMarket,actionKey,answerDay,textDay,create};
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestMarketRestV1=api;if(!root.__MYINVEST_TEST_NO_AUTOSTART)api.shared=create()}
})(globalThis);

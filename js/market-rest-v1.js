/* MY INVEST V2 — 휴장일에는 시세를 묻지 않는다(한국·미국을 따로 본다).
 * 달력(한국: KRX 일정표, 미국: NYSE 달력)으로 오늘이 쉬는 날(주말·휴장일)인지 알고, 쉬는 날에는 직전 거래일의 마감 자료를
 * 한 번만 받아 두었다가 다음 거래일까지 그것만 돌려준다. '다시 조회'를 눌러도 같다(쉬는 날에는 바뀔 값이 없다).
 *  - 확정: 답에 적힌 날짜가 직전 거래일이거나(날짜가 없는 답은 쉬는 날에 받은 것) → 다음 거래일까지 다시 묻지 않는다.
 *  - 잠정: 답의 날짜가 더 옛날이면(일봉이 아직 안 올라온 아침, 거래가 멈춘 종목) 오전에는 한 시간에 한 번, 낮 12시 뒤에 받은 것은 다음 날 한 번만 더 묻는다.
 *    서버가 일봉으로 만드는 순위·지표는 쉬는 날 오후에도 채워지므로, 직전 거래일 자료가 올 때까지 한 시간에 한 번 묻는다.
 *  - 오늘 날짜의 값이 오면 달력이 틀린 것이므로 그날은 평소처럼 묻는다.
 *  - 실패한 답·일부만 온 답·서버가 대신 준 지난 값은 보관하지 않는다.
 * 거래일에는 아무것도 바꾸지 않는다. 환율·해외 선물·금리·뉴스·계좌는 다루지 않는다(국내 지수 선물은 한국 휴장일에 함께 쉰다).
 * 종목 코드를 담아 보낸 요청의 답은 이 탭의 기억에만 두고, 코드 없는 공개 시세만 이 기기에 남긴다(로그아웃하면 지운다).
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
// 공개 시세 주소 → 'KR' | 'US' | null(환율·선물·금리·뉴스처럼 따로 도는 것).
function urlMarket(url){
 let u;try{u=new URL(url)}catch{return null}
 if(u.protocol!=='https:')return null;const h=u.hostname,p=u.pathname;
 if(/^query[12]\.finance\.yahoo\.com$/.test(h)){
  const m=/^\/v8\/finance\/chart\/([^/]+)$/.exec(p);if(!m)return null;let s;try{s=decodeURIComponent(m[1]).toUpperCase()}catch{return null}
  return KR_INDEX.has(s)||/^[0-9][0-9A-Z]{5}\.K[SQ]$/.test(s)?'KR':US_INDEX.has(s)||/^[A-Z]{1,5}([.-][A-Z]{1,2})?$/.test(s)?'US':null;
 }
 if(h==='polling.finance.naver.com')return /^\/api\/realtime\/domestic\/(index|stock)\//.test(p)?'KR':null;
 if(h==='m.stock.naver.com')return /^\/api\/stocks\/(theme|industry)(\/|$)/.test(p)?'KR':null;
 if(h==='stock.naver.com')return /^\/api\/domestic\/market\/theme(\/|$)/.test(p)||p==='/api/securityFe/api/index/KOSPI/integration'?'KR':p==='/api/polling/worldstock/index'?'US':null;
 if(h==='finance.daum.net')return /^\/api\/(quotes|charts)\/A[0-9][0-9A-Z]{5}(\/|$)/.test(p)?'KR':null;
 if(h==='api.stock.naver.com')return /^\/(stock|etf|chart\/foreign\/item)\//.test(p)?'US':null;
 return null;
}
// 변동성 지수와 금리는 주식시장이 쉬는 평일에도 움직일 수 있어(성금요일 채권시장 등) 주말에만 묻지 않는다.
const OWN=/\/chart\/(%5E|\^)(VIX|TNX|IRX)(\?|$)/i;
// 이 지수에 오늘 날짜가 적혀 오면 달력이 틀린 것으로 본다.
const PROOF=/\/chart\/(%5E|\^)(KS11|KQ11|GSPC|IXIC|DJI)(\?|$)|\/realtime\/domestic\/index\//i;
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
 return {all:()=>run('readonly',(s,set)=>{const r=s.getAll();r.onsuccess=()=>set(r.result)}),put:e=>run('readwrite',s=>s.put(e)),drop:keys=>run('readwrite',s=>keys.forEach(k=>s.delete(k))),clear:()=>run('readwrite',s=>s.clear())};
}
function create({now=()=>Date.now(),store=(()=>{try{return root.indexedDB?disk(root.indexedDB):null}catch{return null}})()}={}){
 const held=new Map(),stats={hits:0,stored:0};let bytes=0,loaded=!store,era=0;
 const remove=key=>{const e=held.get(key);if(e){bytes-=e.text.length;held.delete(key)}};
 const live=(e,t)=>{
  if(!off(e.market,t)||e.last!==lastDay(e.market,t)||t<e.at)return false;if(e.final)return true;
  const a=clock(e.market,e.at),n=clock(e.market,t);return closedDay(e.market,a.day)&&a.minute>=NOON&&!FILLED_LATER.test(e.key)?a.day===n.day:t-e.at<HOUR;
 };
 const ready=loaded?Promise.resolve():(async()=>{const mine=era;
  try{const t=now(),gone=[];
   for(const e of await store.all()||[]){
    const sound=ZONE[e?.market]&&typeof e.key==='string'&&typeof e.text==='string'&&e.text.length<=MAX_ONE&&Number.isSafeInteger(e.at)&&DATE.test(e.last||'');
    const keep=sound&&t>=e.at&&(off(e.market,t)?e.last===lastDay(e.market,t):e.last===clock(e.market,t).day);
    if(!keep||held.size>=MAX_ENTRIES||bytes+e.text.length>MAX_BYTES)gone.push(e?.key);else if(mine===era&&!held.has(e.key)){held.set(e.key,e);bytes+=e.text.length}
   }
   if(gone.length)void store.drop(gone.filter(k=>typeof k==='string'));
  }catch{}loaded=true})();
 function take(key,market){
  const e=held.get(key);if(!e||e.market!==market||!live(e,now()))return null;stats.hits++;return {text:e.text,at:e.at,final:e.final};
 }
 function put(key,market,text,{at=now(),day=null,done=false,keep=false,proof=false}={}){
  const t=now();if(typeof text!=='string'||!text||text.length>MAX_ONE||!Number.isSafeInteger(at)||at>t)return false;
  const last=closeDay(market,at);if(!last)return false;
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
   put:(url,text,at)=>{const m=marketOf(url);return m?put('url|'+url,m,text,{at,day:textDay(text,m),keep:true,proof:PROOF.test(url)}):false}},
  action:{market:name=>Object.hasOwn(ACTIONS,name)?ACTIONS[name]:null,
   take:(name,extra)=>{const m=api.action.market(name),e=m&&take(actionKey(name,extra),m);if(!e)return null;try{return JSON.parse(e.text)}catch{return null}},
   put:(name,extra,data)=>{const m=api.action.market(name);if(!m||!closeDay(m,now()))return false;const a=answerDay(name,extra,data,now());if(!a.ok)return false;
    return put(actionKey(name,extra),m,JSON.stringify(data),{day:a.day,done:a.done===true,keep:!extra?.codes,proof:m==='KR'&&!['nhExternalQuotes','nhQuotes'].includes(name)})}},
  // 접속이 바뀌면 종목 코드를 담은 답을 버리고, 로그아웃하면 기기에 남긴 것까지 모두 지운다.
  clear:({disk:all=false}={})=>{if(all)era++;for(const [k,e] of [...held])if(all||!e.keep)remove(k);return all&&store?store.clear():Promise.resolve()},
  state:()=>({...stats,held:held.size,bytes,loaded})};
 return Object.freeze(api);
}
const api={off,open,lastDay,closeDay,urlMarket,actionKey,answerDay,textDay,create};
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestMarketRestV1=api;if(!root.__MYINVEST_TEST_NO_AUTOSTART)api.shared=create()}
})(globalThis);

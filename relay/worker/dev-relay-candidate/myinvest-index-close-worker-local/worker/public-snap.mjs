// 공개 시세 서버 저장본(서버 우선 구조).
// - 예약 실행이 5분마다 기본 지수·환율·선물(Yahoo 1일 시세)을 받아 D1에 저장한다.
// - 화면의 공개 읽기는 60초 안의 저장본이 있으면 외부 조회 없이 그것을 쓰고, 외부가 실패(502 등)하면
//   12시간 안의 저장본을 대신 돌려준다(응답 본문 안의 관측 시각이 그대로라 화면이 기준 시각을 보인다).
// - 화면은 publicSnapshot 한 번으로 저장본 묶음을 받아 첫 화면을 바로 그린다.
// - 쉬는 시장(주말·휴장일)의 지수는 마감 자료가 한 번 저장돼 있으면 다시 묻지 않고, 그 저장본은 다음 거래일까지 쓴다.
//   환율·해외 선물은 늘 묻고, 변동성 지수와 금리는 주말에만 쉰다(화면 js/market-rest-v1.js와 같은 기준). 달력에 없는 평일은 여는 날로 본다.
// - 국내 지수 선물(NH)의 낮 장 마지막 값은 아래 createFutureClose가 같은 표에 두 행으로 남긴다.
// 공개 시세 본문만 다루며 계좌·토큰은 저장하지 않는다.
import {krxHoliday,krxOpenMinute} from '../krx-schedule-2027.mjs';
import {usAfterClose,usTradingDay} from './us-top.mjs';
const YAHOO='https://query1.finance.yahoo.com/v8/finance/chart/';
export const WARM_SYMBOLS=Object.freeze(['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','^NDX','^RUT','KRW=X','DX-Y.NYB','^TNX','^IRX','GC=F','CL=F','NQ=F','ES=F','YM=F']);
export const quoteUrl=s=>YAHOO+encodeURIComponent(s)+'?interval=1d&range=1d';
const KEY=/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/[A-Za-z0-9%^=.-]{1,40}\?interval=1d&range=1d$/;
const MAX_BODY=48*1024,FRESH_MS=60000,STALE_MS=12*3600000,WRITE_GAP=55000,SNAP_MAX=40,CONC=6;
const SCHEMA='CREATE TABLE IF NOT EXISTS pub_snap_v1 (url TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)';
// 저장 대상: Yahoo 1일 시세(지수·환율·선물·종목 현재가). 작은 본문만.
export const snapKey=url=>typeof url==='string'&&KEY.test(url);
// 예약 실행 시간대: 국내·미국·선물 시장이 열릴 수 있는 시간(KST 월 06:00 ~ 토 07:00).
export function warmWindow(at){
 const k=new Date(at+9*3600000),w=k.getUTCDay(),h=k.getUTCHours();
 if(w===0)return false;if(w===6)return h<7;if(w===1)return h>=6;return true;
}
// ---- 쉬는 시장 ----
const DAY=86400000,EVENING=1200,ZONE={KR:'Asia/Seoul',US:'America/New_York'},formats={};
const KR_INDEX=['^KS11','^KQ11'],US_INDEX=['^GSPC','^IXIC','^DJI','^SOX','^NDX','^RUT'],US_OWN=['^VIX','^TNX','^IRX'];
const REST=new Map([...KR_INDEX.map(s=>[s,['KR',false]]),...US_INDEX.map(s=>[s,['US',false]]),...US_OWN.map(s=>[s,['US',true]])].map(([s,v])=>[quoteUrl(s),v]));
function clock(market,at){
 const f=formats[market]??=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE[market],year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const p=Object.fromEntries(f.formatToParts(at).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};
}
const weekend=day=>new Date(day+'T00:00:00Z').getUTCDay()%6===0;
const trading=(market,day)=>market==='KR'?!weekend(day)&&!krxHoliday(day):usTradingDay(day);
// at에 이 지수의 시장이 쉬면 그 시장의 직전 거래일, 아니면(거래일이거나 늘 묻는 것) null. 변동성 지수와 금리는 평일이면 모두 도는 날로 센다.
export function restingSince(url,at){
 const r=REST.get(url);if(!r)return null;
 try{const [market,own]=r,open=day=>own?!weekend(day):trading(market,day),today=clock(market,at).day;if(open(today))return null;
  for(let i=1;i<=20;i++){const d=new Date(Date.parse(today+'T00:00:00Z')-i*DAY).toISOString().slice(0,10);if(open(d))return d}
 }catch{}return null;
}
// 저장본이 직전 거래일의 마감 자료인지(그날 20시 뒤나 쉬는 날에 받은 것).
// 본문을 함께 주면 20시 전에 받은 미국 지수도 본문의 원천 시각으로 가린다(예약 저장은 토 07시, 뉴욕 금요일 저녁에 멈춘다).
export function closingCopy(url,copyAt,at,body=null){
 const last=restingSince(url,at);if(!last||!(copyAt<=at))return false;
 const [market,own]=REST.get(url),c=clock(market,copyAt);if(c.day>last||c.day===last&&c.minute>=EVENING)return true;
 return market==='US'&&body!==null&&lateQuote(url,own,body,copyAt,last);
}
// 원천 시각이 그날 정규장 마감 뒤이고 마감 45분 뒤에 받은 것인지(화면 js/market-rest-v1.js earlyClose와 같은 기준). 금리의 마지막 값은 마감 직전(15:59)으로 적힌다.
const LATE=45,RATE=new Set(['^TNX','^IRX'].map(quoteUrl));
function lateQuote(url,own,body,copyAt,last){
 try{
  const seen=JSON.parse(body)?.chart?.result?.[0]?.meta?.regularMarketTime*1000;if(!Number.isFinite(seen)||seen>copyAt)return false;
  const got=usAfterClose(copyAt),o=usAfterClose(seen+(own&&RATE.has(url)?2*60000:0));
  return got.day===last&&got.after!==null&&got.after>=LATE&&o.day===last&&o.after!==null;
 }catch{return false}
}
export function createPublicSnap({db,now=Date.now}={}){
 if(typeof db?.prepare!=='function')throw TypeError('PUBLIC_SNAP_CONFIG');
 let ready=null;
 const ensure=()=>ready??=db.prepare(SCHEMA).run().catch(e=>{ready=null;throw e});
 async function get(url){if(!snapKey(url))return null;await ensure();const r=await db.prepare('SELECT body,at FROM pub_snap_v1 WHERE url=?').bind(url).first();return r&&typeof r.body==='string'?{body:r.body,at:r.at}:null}
 // 같은 주소는 55초에 한 번만 쓴다(쓰기 한도 보호).
 async function put(url,body){
  if(!snapKey(url)||typeof body!=='string'||!body||body.length>MAX_BODY)return false;
  await ensure();const t=now();
  const r=await db.prepare('INSERT INTO pub_snap_v1 (url,body,at) VALUES (?,?,?) ON CONFLICT(url) DO UPDATE SET body=excluded.body,at=excluded.at WHERE pub_snap_v1.at<?').bind(url,body,t,t-WRITE_GAP).run();
  return (r?.meta?.changes??1)>0;
 }
 const usable=(url,e,t)=>t-e.at>=0&&(t-e.at<STALE_MS||closingCopy(url,e.at,t,e.body));
 async function fresh(url){const e=await get(url).catch(()=>null);return e&&now()-e.at>=0&&now()-e.at<FRESH_MS?e:null}
 async function fallback(url){const e=await get(url).catch(()=>null);return e&&usable(url,e,now())?e:null}
 // 화면 첫 그리기용 묶음: 요청한 주소 중 저장본이 있는 것만(외부 조회 없음).
 async function snapshot(urls){
  if(!Array.isArray(urls)||urls.length<1||urls.length>SNAP_MAX||new Set(urls).size!==urls.length||!urls.every(snapKey))return {status:'invalid'};
  await ensure();
  const t=now(),marks=urls.map(()=>'?').join(','),since=urls.some(u=>restingSince(u,t))?0:t-STALE_MS;
  const r=await db.prepare('SELECT url,body,at FROM pub_snap_v1 WHERE url IN ('+marks+') AND at>?').bind(...urls,since).all();
  return {status:'ok',items:(r?.results||[]).filter(x=>x.at>t-STALE_MS||closingCopy(x.url,x.at,t,x.body)).map(x=>({url:x.url,text:x.body,at:x.at}))};
 }
 // 예약 실행: 기본 목록을 받아 저장. 1분 안에 이미 받은 것은 건너뛴다.
 async function warm(fetchImpl,at=now()){
  if(!warmWindow(at))return {status:'closed'};
  await ensure();
  const have=await db.prepare('SELECT url FROM pub_snap_v1 WHERE at>?').bind(at-WRITE_GAP).all();
  const skip=new Set((have?.results||[]).map(x=>x.url));
  // 쉬는 시장은 마감 자료가 있으면 묻지 않는다(없으면 한 번 받는다).
  const rest=WARM_SYMBOLS.map(quoteUrl).filter(u=>!skip.has(u)&&restingSince(u,at)),done=new Set();
  if(rest.length)try{const r=await db.prepare('SELECT url,at FROM pub_snap_v1 WHERE url IN ('+rest.map(()=>'?').join(',')+')').bind(...rest).all();for(const x of r?.results||[])if(closingCopy(x.url,x.at,at))done.add(x.url)}catch{}
  const todo=WARM_SYMBOLS.map(quoteUrl).filter(u=>!skip.has(u)&&!done.has(u));
  let ok=0,failed=0,i=0;
  await Promise.all(Array.from({length:Math.min(CONC,todo.length)},async()=>{
   while(i<todo.length){const url=todo[i++];
    try{const r=await fetchImpl(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json','User-Agent':'Mozilla/5.0',Referer:'https://finance.yahoo.com/'}});
     const text=r.status===200?await r.text():'';
     if(text&&text.length<=MAX_BODY&&text.includes('"chart"')&&await put(url,text))ok++;else failed++;
    }catch{failed++}}
  }));
  return {status:'ok',ok,failed,skipped:skip.size,...(done.size?{resting:done.size}:{})};
 }
 return {get,put,fresh,fallback,snapshot,warm};
}

// ---- 국내 지수 선물(NH A01·A06)의 낮 장 마지막 값 ----
// 휴장일에 화면이 열릴 때마다 NH에 묻지 않도록, 화면이 물어 온 답이 지나갈 때 낮 장의 마지막 값을 남겼다가 다음 개장 전까지 쓴다(새 외부 조회 없음).
// - 남기는 때: 내일이 쉬는 거래일의 15:50~18:00, 또는 쉬는 날(밤 거래가 끝난 06:10 뒤). 쉬는 첫날 새벽 06:10까지는 밤 거래가 이어지므로 저장본을 쓰지 않고 그대로 묻는다. 한 휴장 동안 종목마다 한 번만 쓴다.
// - 밤 거래 값은 남기지 않는다. k4는 거래 시각으로 가리고, k3은 거래 날짜가 오지 않으므로 같은 답의 k4가 낮 장 값일 때만 남긴다(k3에 적힌 시:분이 낮 장이 아니면 역시 버린다).
// - 공개 시세 칸만 골라 담는다. 키가 Yahoo 주소가 아니라서 공개 읽기·묶음·예약 저장에는 걸리지 않는다.
const FUTURES={k3:['A01','코스피200 선물'],k4:['A06','코스닥150 선물']},futureKey=k=>'nh-future-close:'+k;
const DAY_OPEN=525,DAY_SETTLED=950,NIGHT_OPEN=1080,NIGHT_END=370;
const shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const krOpen=day=>trading('KR',day);
function lastKr(day){for(let i=1;i<=20;i++){const d=shift(day,-i);if(krOpen(d))return d}return null}
const beforeOpen=n=>!krOpen(n.day)||n.minute<krxOpenMinute(n.day)-15;
const num=v=>Number.isFinite(v)?v:null,daytime=m=>m>=DAY_OPEN&&m<NIGHT_OPEN;
// 그 거래일 낮 장의 값으로 볼 수 있으면 공개 칸만 담은 새 객체, 아니면 null. 만기일 저녁의 옛 종목과 만기가 지난 종목도 버린다.
function futureRow(k,q,day,at){
 const [prefix,name]=FUTURES[k]||[];if(!prefix||!q||typeof q!=='object')return null;
 const x=String(q.expiry||''),c=String(q.code||'');
 if(q.contractVerified!==true||!/^\d{8}$/.test(x)||x<=day.replace(/-/g,'')||x<clock('KR',at).day.replace(/-/g,''))return null;
 if(!new RegExp('^'+prefix+'[0-9][1-9ABC]000$').test(c)||c[3]!==x[3]||c[4]!=='123456789ABC'[Number(x.slice(4,6))-1])return null;
 if(!(num(q.p)>0)||!(num(q.prev)>0))return null;
 const seen=num(q.observedAt),t=/^[0-9:]{6,8}$/.test(q.t||'')?q.t:'';
 if(seen!==null){const o=clock('KR',seen);if(o.day!==day||!daytime(o.minute))return null}
 else{if(k==='k4')return null;const d=t.replace(/:/g,'');if(d.length===6&&!daytime(Number(d.slice(0,2))*60+Number(d.slice(2,4))))return null}
 return {p:q.p,prev:q.prev,basis:num(q.basis),code:c,name,t,expiry:x,contractVerified:true,observedAt:seen,observationKind:seen?'trade':null,marketState:'UNVERIFIED',delayStatus:'UNVERIFIED',volume:num(q.volume),turnover:num(q.turnover)};
}
export function createFutureClose({db,now=Date.now}={}){
 if(typeof db?.prepare!=='function')throw TypeError('FUTURE_CLOSE_CONFIG');
 const names=ks=>[...new Set(ks)].filter(k=>Object.hasOwn(FUTURES,k));
 // 저장본은 답을 늦추지 않는다: 1.5초 안에 못 읽거나 표가 없으면 없는 것으로 친다.
 async function load(ks,day,t){
  const out={},keys=names(ks).map(futureKey);if(!keys.length)return out;let timer;
  const read=Promise.resolve().then(()=>db.prepare('SELECT url,body,at FROM pub_snap_v1 WHERE url IN ('+keys.map(()=>'?').join(',')+')').bind(...keys).all());
  const r=await Promise.race([read,new Promise(r=>{timer=setTimeout(r,1500)})]).catch(()=>null).finally(()=>clearTimeout(timer));
  for(const x of r?.results||[])try{
   const k=x.url.slice(futureKey('').length),v=JSON.parse(x.body),q=v?.day===day&&Number.isSafeInteger(x.at)&&x.at>0&&x.at<=t?futureRow(k,v.q,day,t):null;
   if(q)out[k]={...q,receivedAt:new Date(x.at).toISOString(),savedAt:x.at};
  }catch{}
  return out;
 }
 // 거래일 바로 다음 쉬는 날(토요일, 휴장 첫날)의 새벽: 전날 밤 거래가 아직 끝나지 않았다.
 const nightTail=n=>n.minute<NIGHT_END&&!krOpen(n.day)&&krOpen(shift(n.day,-1));
 const resting=(t=now())=>{const n=clock('KR',t);return !krOpen(n.day)&&!nightTail(n)};
 // 쉬는 날과, 쉬는 날 바로 다음 거래일의 개장 전에만 저장본이 있다.
 async function read(ks){
  const t=now(),n=clock('KR',t);if(!beforeOpen(n)||nightTail(n)||krOpen(n.day)&&krOpen(shift(n.day,-1)))return {};
  const day=lastKr(n.day);return day?load(ks,day,t):{};
 }
 function saveDay(t){
  const n=clock('KR',t);if(!krOpen(n.day))return n.minute>=NIGHT_END?lastKr(n.day):null;
  return n.minute>=DAY_SETTLED&&n.minute<NIGHT_OPEN&&!krOpen(shift(n.day,1))?n.day:null;
 }
 // 지나가는 답에서 남길 것만 쓴다. 실패해도 답에는 영향이 없고, 이미 쓸 만한 저장본이 있으면 그대로 둔다.
 async function save(data){
  try{
   const t=now(),day=saveDay(t);if(!day)return 0;
   const rows={};for(const k of ['k4','k3']){const q=futureRow(k,data?.[k],day,t);if(q&&(k==='k4'||rows.k4))rows[k]=q}
   const have=await load(Object.keys(rows),day,t),need=Object.entries(rows).filter(([k])=>!have[k]);let n=0;
   if(need.length)await db.prepare(SCHEMA).run();
   for(const [k,q] of need){await db.prepare('INSERT INTO pub_snap_v1 (url,body,at) VALUES (?,?,?) ON CONFLICT(url) DO UPDATE SET body=excluded.body,at=excluded.at').bind(futureKey(k),JSON.stringify({day,q}),t).run();n++}
   return n;
  }catch{return 0}
 }
 return Object.freeze({resting,read,save});
}

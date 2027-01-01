// 공개 시세 서버 저장본(서버 우선 구조).
// - 예약 실행이 5분마다 기본 지수·환율·선물(Yahoo 1일 시세)을 받아 D1에 저장한다.
// - 화면의 공개 읽기는 60초 안의 저장본이 있으면 외부 조회 없이 그것을 쓰고, 외부가 실패(502 등)하면
//   12시간 안의 저장본을 대신 돌려준다(응답 본문 안의 관측 시각이 그대로라 화면이 기준 시각을 보인다).
// - 화면은 publicSnapshot 한 번으로 저장본 묶음을 받아 첫 화면을 바로 그린다.
// - 쉬는 시장(주말·휴장일)의 지수는 마감 자료가 한 번 저장돼 있으면 다시 묻지 않고, 그 저장본은 다음 거래일까지 쓴다.
//   환율·해외 선물은 늘 묻고, 변동성 지수와 금리는 주말에만 쉰다(화면 js/market-rest-v1.js와 같은 기준). 달력에 없는 평일은 여는 날로 본다.
// 공개 시세 본문만 다루며 계좌·토큰은 저장하지 않는다.
import {krxHoliday} from '../krx-schedule-2027.mjs';
import {usTradingDay} from './us-top.mjs';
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
export function closingCopy(url,copyAt,at){
 const last=restingSince(url,at);if(!last||!(copyAt<=at))return false;
 const c=clock(REST.get(url)[0],copyAt);return c.day>last||c.day===last&&c.minute>=EVENING;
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
 const usable=(url,at,t)=>t-at>=0&&(t-at<STALE_MS||closingCopy(url,at,t));
 async function fresh(url){const e=await get(url).catch(()=>null);return e&&now()-e.at>=0&&now()-e.at<FRESH_MS?e:null}
 async function fallback(url){const e=await get(url).catch(()=>null);return e&&usable(url,e.at,now())?e:null}
 // 화면 첫 그리기용 묶음: 요청한 주소 중 저장본이 있는 것만(외부 조회 없음).
 async function snapshot(urls){
  if(!Array.isArray(urls)||urls.length<1||urls.length>SNAP_MAX||new Set(urls).size!==urls.length||!urls.every(snapKey))return {status:'invalid'};
  await ensure();
  const t=now(),marks=urls.map(()=>'?').join(','),since=urls.some(u=>restingSince(u,t))?0:t-STALE_MS;
  const r=await db.prepare('SELECT url,body,at FROM pub_snap_v1 WHERE url IN ('+marks+') AND at>?').bind(...urls,since).all();
  return {status:'ok',items:(r?.results||[]).filter(x=>x.at>t-STALE_MS||closingCopy(x.url,x.at,t)).map(x=>({url:x.url,text:x.body,at:x.at}))};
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

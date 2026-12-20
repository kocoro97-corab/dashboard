// KRX 전 종목 일별 시세 (유가증권 stk_bydd_trd · 코스닥 ksq_bydd_trd).
// Invoke only after the existing development session authorization. One KRX
// call per venue per trading day: the compact result is kept in D1 and every
// later request reads it back. No intraday values, no account data.
const ORIGIN='https://data-dbg.krx.co.kr';
export const KRX_STOCK_SERIES=Object.freeze({KOSPI:'stk_bydd_trd',KOSDAQ:'ksq_bydd_trd'});
const VENUES=Object.keys(KRX_STOCK_SERIES);
const MAX_BODY=4*1024*1024,MAX_ROWS=6000,MIN_ROWS=300,DAILY_CALL_CAP=72,LOOKBACK=6,TOP_MAX=300,CODES_MAX=100;
const KST=9*3600000,DAY=86400000;
const isDay=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const kstDay=t=>new Date(t+KST).toISOString().slice(0,10);
const weekday=s=>{const d=new Date(s+'T00:00:00Z').getUTCDay();return d>0&&d<6};
const prevDay=s=>new Date(Date.parse(s+'T00:00:00Z')-DAY).toISOString().slice(0,10);
const int=s=>{if(typeof s!=='string')return null;const t=s.replaceAll(',','');if(!/^-?\d{1,16}$/.test(t))return null;const n=Number(t);return Number.isSafeInteger(n)?n:null};
const dec=s=>{if(typeof s!=='string')return null;const t=s.replaceAll(',','');if(!/^-?\d{1,6}(?:\.\d{1,4})?$/.test(t))return null;const n=Number(t);return Number.isFinite(n)?n:null};

// 자료가 나왔을 수 있는 최신 영업일: KRX는 거래일 자료를 다음 날 아침 08:00(KST)부터 내준다.
// 주말에도 금요일 자료를 받을 수 있다(2026-12-20 일요일 09:00에 12-18 ETF 일별 저장 확인).
// 예전에는 "다음 영업일 08:00"으로 계산해 토·일·월 오전에 최신 후보(금요일)가 아직 공개 전으로 막혀
// 과거 채우기가 그 날에서 멈췄다(2026-12-20 일요일 채우기 0건).
export function krxLatestCandidate(at){
 let d=prevDay(kstDay(at));
 if(new Date(at+KST).getUTCHours()<8)d=prevDay(d);
 while(!weekday(d))d=prevDay(d);
 return d;
}
const nextDay=s=>new Date(Date.parse(s+'T00:00:00Z')+DAY).toISOString().slice(0,10);
// 받아 볼 수 있는 시각: 다음 날 08:00 KST. 빈 응답을 휴장일로 확정하는 시각은 더 보수적으로 다음 영업일 10:00.
export function krxAvailableAt(day){return Date.parse(nextDay(day)+'T08:00:00+09:00')}
function publishAt(day,hour=8){let next=nextDay(day);while(!weekday(next))next=nextDay(next);return Date.parse(next+'T'+String(hour).padStart(2,'0')+':00:00+09:00')}
function publishable(day,at){return isDay(day)&&weekday(day)&&day>='2010-01-04'&&at>=krxAvailableAt(day)}

// Compact row: [code,name,venue,close,diff,rate,open,high,low,volume,value,marketCap]
export function compactKrxRows(payload,venue,basDd){
 const input=payload?.OutBlock_1;
 if(!Array.isArray(input)||input.length>MAX_ROWS)return null;
 if(!input.length)return [];
 const out=[],seen=new Set();let bad=0;
 for(const r of input){
  const code=typeof r?.ISU_CD==='string'?r.ISU_CD.trim():'',name=typeof r?.ISU_NM==='string'?r.ISU_NM.trim().slice(0,40):'';
  const close=int(r?.TDD_CLSPRC),diff=int(r?.CMPPREVDD_PRC),rate=dec(r?.FLUC_RT),open=int(r?.TDD_OPNPRC),high=int(r?.TDD_HGPRC),low=int(r?.TDD_LWPRC),
   vol=int(r?.ACC_TRDVOL),val=int(r?.ACC_TRDVAL),cap=int(r?.MKTCAP);
  if(r?.BAS_DD!==basDd||!/^[0-9][0-9A-Z]{5}$/.test(code)||!name||seen.has(code)||close===null||close<=0||diff===null||rate===null||rate<-100||rate>1000||
   [open,high,low,vol,val,cap].some(v=>v===null||v<0)){bad++;continue}
  seen.add(code);out.push([code,name,venue,close,diff,rate,open,high,low,vol,val,cap]);
 }
 // A mostly malformed answer is a format change, not data.
 return bad>Math.max(10,input.length*0.05)?null:out;
}

async function readBody(response){
 const reader=response.body?.getReader();if(!reader)throw Error('KRX_NO_BODY');
 const chunks=[];let total=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;if((total+=value.byteLength)>MAX_BODY)throw Error('KRX_BODY_TOO_LARGE');chunks.push(value)}}
 catch(e){void reader.cancel().catch(()=>{});throw e}finally{reader.releaseLock()}
 const bytes=new Uint8Array(total);for(let i=0,at=0;i<chunks.length;at+=chunks[i++].length)bytes.set(chunks[i],at);
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}

const SCHEMA=['CREATE TABLE IF NOT EXISTS krx_stock_daily_v1 (day TEXT NOT NULL, venue TEXT NOT NULL, rows TEXT NOT NULL, count INTEGER NOT NULL, stored_at INTEGER NOT NULL, PRIMARY KEY(day, venue))',
 'CREATE TABLE IF NOT EXISTS krx_stock_daily_meter_v1 (day TEXT PRIMARY KEY, calls INTEGER NOT NULL)'];

// onDay(day): 하루치를 읽거나 새로 받은 뒤 알림(일봉 보관 모듈이 막대로 옮길 때 사용).
// 하루 KRX 호출 상한 72 = 화면 요청 + 과거 일봉 채우기(하루 약 10일 × 2시장, 휴장 확인 포함).
// 상한에 닿으면 계량기 행도 더 쓰지 않는다(WHERE calls<?), D1 쓰기 한도를 아끼기 위해.
export function createKrxStockDailyRead({db,readKey,authorizeSession,fetchImpl=globalThis.fetch,now=Date.now,timeoutMs=10000,onDay}={}){
 if(typeof db?.prepare!=='function'||typeof readKey!=='function'||typeof authorizeSession!=='function'||typeof fetchImpl!=='function')
  throw TypeError('KRX_STOCK_DAILY_CONFIG');
 let ready=null;const flights=new Map();
 const ensure=()=>ready??=db.batch(SCHEMA.map(s=>db.prepare(s))).catch(e=>{ready=null;throw e});
 async function stored(day){
  await ensure();
  const r=await db.prepare('SELECT venue,rows,count,stored_at FROM krx_stock_daily_v1 WHERE day=?').bind(day).all();
  const out={};for(const x of r?.results||[])if(x?.venue==='NONE')out.NONE=true;else if(VENUES.includes(x?.venue)&&typeof x.rows==='string'){try{const rows=JSON.parse(x.rows);if(Array.isArray(rows))out[x.venue]={rows,storedAt:x.stored_at}}catch{}}
  return out;
 }
 async function meter(at){
  // 상한에 닿은 뒤에는 쓰지 않는다(예약 실행마다 쓰기 1행 낭비 방지): 조건이 거짓이면 행이 돌아오지 않는다.
  const r=await db.prepare('INSERT INTO krx_stock_daily_meter_v1 (day,calls) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls<? RETURNING calls').bind(kstDay(at),DAILY_CALL_CAP).first();
  return Number.isSafeInteger(r?.calls)&&r.calls<=DAILY_CALL_CAP;
 }
 async function fetchVenue(venue,day,key,signal){
  const url=new URL('/svc/apis/sto/'+KRX_STOCK_SERIES[venue],ORIGIN),basDd=day.replaceAll('-','');url.searchParams.set('basDd',basDd);
  const deadline=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,deadline]):deadline;
  let response;
  try{
   response=await fetchImpl(url,{method:'GET',redirect:'manual',cache:'no-store',signal:combined,headers:{AUTH_KEY:key,Accept:'application/json'}});
   // KRX 키 거부(이용 신청 안 된 API 등)는 사용자 세션 거부와 다르다.
   if(response.status===401||response.status===403)return {status:'key-denied'};
   if(response.status===429)return {status:'rate-limited'};
   if(response.status!==200||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??''))return {status:'upstream',http:response.status};
   const rows=compactKrxRows(await readBody(response),venue,basDd);
   return rows===null?{status:'invalid'}:{status:'ok',rows};
  }catch(e){return {status:deadline.aborted?'timeout':'upstream'}}
  finally{if(response?.body&&!response.bodyUsed)void response.body.cancel().catch(()=>{})}
 }
 // Fetch one day from KRX (both venues) and keep it. Empty day = holiday / not published.
 async function load(day,signal){
  const have=await stored(day);
  if(VENUES.every(v=>have[v]))return {status:'ok',have};
  if(have.NONE)return {status:'empty'};
  if(flights.has(day))return flights.get(day);
  const job=(async()=>{
   const at=now();
   if(!publishable(day,at))return {status:'not-published'};
   let key;try{key=await readKey()}catch{}
   if(typeof key!=='string'||!/^[!-~]{1,256}$/.test(key))return {status:'unconfigured'};
   const got={...have};
   for(const venue of VENUES.filter(v=>!have[v])){
    if(!await meter(at))return {status:'budget'};
    const r=await fetchVenue(venue,day,key,signal);
    if(r.status!=='ok')return r;
    if(!r.rows.length){
     // 휴장일: 다음 영업일 오전 10시가 지나도 비어 있으면 확정으로 보고 기록해 다시 묻지 않는다.
     if(now()>=publishAt(day,10))await db.prepare("INSERT OR IGNORE INTO krx_stock_daily_v1 (day,venue,rows,count,stored_at) VALUES (?,'NONE','[]',0,?)").bind(day,now()).run();
     return {status:'empty'};
    }
    if(r.rows.length<MIN_ROWS&&venue==='KOSPI')return {status:'invalid'};
    const t=now();
    await db.prepare('INSERT OR IGNORE INTO krx_stock_daily_v1 (day,venue,rows,count,stored_at) VALUES (?,?,?,?,?)').bind(day,venue,JSON.stringify(r.rows),r.rows.length,t).run();
    got[venue]={rows:r.rows,storedAt:t};
   }
   return {status:'ok',have:got};
  })().finally(()=>flights.delete(day));
  flights.set(day,job);return job;
 }
 const handler=async (session,{tradingDay,top,codes,sort}={},signal)=>{
  const at=now();
  const n=top===undefined?100:top,list=codes===undefined?null:codes,order=sort===undefined?'value':sort;
  if(!Number.isSafeInteger(at)||(tradingDay!==undefined&&(!isDay(tradingDay)||tradingDay>kstDay(at)))||!Number.isSafeInteger(n)||n<1||n>TOP_MAX||
   (list!==null&&(!Array.isArray(list)||list.length<1||list.length>CODES_MAX||list.some(c=>typeof c!=='string'||!/^[0-9][0-9A-Z]{5}$/.test(c))))||
   !['value','rate','marketCap'].includes(order))
   return {status:'invalid'};
  if(await authorizeSession(session)!==true)return {status:'denied'};
  // Explicit day: that day only. Otherwise walk back from the latest publishable weekday over holidays.
  let day=tradingDay??krxLatestCandidate(at),result=null,tried=0;
  for(;tried<(tradingDay?1:LOOKBACK);tried++){
   if(!weekday(day)){day=prevDay(day);tried--;continue}
   result=await load(day,signal);
   if(result.status!=='empty'&&result.status!=='not-published')break;
   day=prevDay(day);
  }
  if(result?.status!=='ok')return {status:result?.status||'empty',tradingDay:tradingDay??null};
  if(typeof onDay==='function')try{onDay(day)}catch{}
  const rows=VENUES.flatMap(v=>result.have[v]?.rows||[]);
  const idx={value:10,rate:5,marketCap:11}[order];
  const picked=list?rows.filter(r=>list.includes(r[0])):[...rows].sort((a,b)=>b[idx]-a[idx]).slice(0,n);
  return {status:'ok',tradingDay:day,source:'KRX',fields:['code','name','venue','close','diff','rate','open','high','low','volume','value','marketCap'],
   counts:Object.fromEntries(VENUES.map(v=>[v,result.have[v]?.rows.length||0])),storedAt:Math.max(...VENUES.map(v=>result.have[v]?.storedAt||0)),rows:picked};
 };
 // 과거 일봉 채우기용: 세션 확인 뒤 호출자만 쓴다(하루치 받기·저장, 상한 공유).
 handler.loadDay=(day,signal)=>isDay(day)?load(day,signal):Promise.resolve({status:'invalid'});
 return handler;
}

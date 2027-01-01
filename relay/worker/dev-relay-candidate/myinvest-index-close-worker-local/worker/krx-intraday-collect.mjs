// 주도주 후보 장중 5분 흐름 수집(개발 중계 예약 실행 */5에 붙는다).
// 대상: 전 영업일 거래대금 상위 100(krx_stat_v1) + 관심 종목(최대 50) + 오늘 기록 고정 종목. 국내 장중(평일 09:00~15:35 KST)만.
// 보관: 최근 20영업일. 내 매매일로 고정한 (날짜, 종목)은 1년. 공개 시세만 다루며 계좌 자료는 없다.
import {LEADER_RULE} from './review-rule.mjs';
import {krxHoliday} from '../krx-schedule-2027.mjs';
const NAVER='https://polling.finance.naver.com/api/realtime/domestic/stock/';
const CODE=/^[0-9][0-9A-Z]{5}$/;
const TOP=100,WATCH_MAX=50,BATCH=20,CONC=4,KEEP_DAYS=20,PIN_DAYS=366,ROWS_PER_STMT=12,SERIES_MAX=20;
const KST=9*3600000;
const isDay=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s);
const SCHEMA=[
 'CREATE TABLE IF NOT EXISTS krx_tick_v1 (day TEXT NOT NULL, code TEXT NOT NULL, t TEXT NOT NULL, price INTEGER NOT NULL, rate REAL, value INTEGER, volume INTEGER, PRIMARY KEY(day, code, t)) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS krx_tick_day_v1 (day TEXT PRIMARY KEY, ticks INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_watch_v1 (code TEXT PRIMARY KEY, added_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_pin_v1 (day TEXT NOT NULL, code TEXT NOT NULL, PRIMARY KEY(day, code)) WITHOUT ROWID',
 // 하루 요약 한 줄: 종목별 마지막 슬롯 값과 오늘 최고가. 순위·단타 재료 읽기가 5분 기록 전체를 훑지 않게(D1 읽기 한도 보호).
 'CREATE TABLE IF NOT EXISTS krx_tick_sum_v1 (day TEXT PRIMARY KEY, t TEXT NOT NULL, last TEXT NOT NULL)'];
const num=v=>{if(v==null)return null;const n=parseFloat(String(v).replace(/[,+\s]/g,''));return Number.isFinite(n)?n:null};
function signed(o,v){if(v==null)return null;const c=o?.compareToPreviousPrice||o?.fluctuationsType||{},cd=String(c.code||''),tx=String(c.name||'')+String(c.text||'');
 return cd==='4'||cd==='5'||/FALL|하락|하한/.test(tx)?-Math.abs(v):cd==='1'||cd==='2'||/RIS|상승|상한/.test(tx)?Math.abs(v):v}
// 장중 슬롯: KST 평일 09:00~15:35, 5분 단위 HHMM. 그 밖이면 null.
export function intradaySlot(at){
 const k=new Date(at+KST),w=k.getUTCDay(),m=k.getUTCHours()*60+k.getUTCMinutes();
 if(w===0||w===6||m<540||m>935)return null;
 const s=m-m%5;return {day:k.toISOString().slice(0,10),t:String(Math.floor(s/60)).padStart(2,'0')+String(s%60).padStart(2,'0')};
}
// 네이버 종목 응답 한 건 → [code, price, rate, value(원), volume, 오늘 고가]. 거래대금은 원 단위 값(Raw)이 있으면 쓰고, 없으면 백만원 단위로 본다.
export function parseNaverStock(o,day){
 const code=String(o?.itemCode??o?.stockCode??o?.symbolCode??'');if(!CODE.test(code))return null;
 const price=num(o.closePrice);if(!(price>0)||!Number.isSafeInteger(price))return null;
 if(typeof o.localTradedAt==='string'&&o.localTradedAt.slice(0,10)!==day)return null;   // 휴장일·지난 시세는 기록하지 않음
 const rate=signed(o,num(o.fluctuationsRatio)),raw=num(o.accumulatedTradingValueRaw),mil=num(o.accumulatedTradingValue);
 const value=raw!=null?Math.round(raw):mil!=null?Math.round(mil*1e6):null,volume=num(o.accumulatedTradingVolumeRaw??o.accumulatedTradingVolume);
 const high=num(o.highPrice);return [code,price,rate,Number.isSafeInteger(value)?value:null,Number.isSafeInteger(volume)?volume:null,Number.isSafeInteger(high)&&high>=price&&high<=price*2?high:null];
}
// 네이버에 실제로 닿는지 작은 조회 한 번으로 본다(값은 쓰지 않는다). 휴장 중에도 미리 알 수 있게 예약 실행 객체가 하루 몇 번만 부른다.
export async function probeNaver({fetchImpl=globalThis.fetch,timeoutMs=8000}={}){
 let http=null;
 try{const r=await fetchImpl(NAVER+'005930',{method:'GET',redirect:'manual',signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json'}});http=r.status;
  if(http===200&&Array.isArray((await r.json())?.datas))return {status:'ok',http};
 }catch{}
 return {status:'blocked',http};
}
// 요약 병합(순수): last = {code:[price,rate,value,volume,t,hi]}. 같은 슬롯을 다시 넣어도 결과가 같다.
// hi는 원천이 준 오늘 고가(5분 사이에 찍고 내려온 값까지 들어감). 원천에 없으면 5분마다 본 값 중 최고.
export function mergeSummary(last,rows,t){
 const out={...(last&&typeof last==='object'?last:{})};
 for(const r of rows){const [code,price,rate,value,volume,high]=r;if(!CODE.test(code||'')||!(price>0))continue;const p=out[code];
  if(p&&p[4]>t){out[code]=[p[0],p[1],p[2],p[3],p[4],Math.max(p[5]||0,price,high||0)];continue}
  out[code]=[price,rate??null,value??null,volume??null,t,Math.max(p?.[5]||0,price,high||0)]}
 return out;
}
// 오늘을 뺀 앞선 19거래일 최고가(오늘 고가와 합치면 20일 고점). 하루 동안 바뀌지 않으므로 종목마다 하루 한 번만 읽는다(종목당 색인·표 약 38행).
// 앞 거래일 일봉이 아직 안 들어왔으면 그날 5분 기록의 고가로 메운다. 19일을 다 채우지 못한 종목(새 상장·거래 공백)은 넣지 않는다('모름').
const PRIOR=19,priorMemo=new WeakMap();
export async function priorHighs(db,codes,day){
 let m=priorMemo.get(db);if(!m||m.day!==day){m={day,map:new Map()};priorMemo.set(db,m)}
 const pick=()=>new Map(codes.filter(c=>m.map.has(c)).map(c=>[c,m.map.get(c)])),need=[...new Set(codes)].filter(c=>CODE.test(c)&&!m.map.has(c));if(!need.length)return pick();
 const [b,k]=await db.batch([db.prepare('SELECT day FROM krx_bar_day_v1 WHERE day<? ORDER BY day DESC LIMIT ?').bind(day,PRIOR),db.prepare('SELECT day FROM krx_tick_day_v1 WHERE day<? ORDER BY day DESC LIMIT 2').bind(day)]);
 const days=(b?.results||[]).map(x=>x.day),seen=(k?.results||[]).map(x=>x.day);if(!days.length||seen[1]>days[0])return pick();
 const gap=seen[0]>days[0]?seen[0]:null,n=gap?PRIOR-1:PRIOR,from=days[n-1];if(!from)return pick();
 let sum=null;if(gap){try{sum=JSON.parse((await db.prepare('SELECT last FROM krx_tick_sum_v1 WHERE day=?').bind(gap).first())?.last||'null')}catch{}if(!sum)return pick()}
 for(let i=0;i<need.length;i+=90){const part=need.slice(i,i+90);
  const r=await db.prepare(`SELECT code,MAX(high) AS h,COUNT(*) AS n FROM krx_bar_v1 WHERE code IN (${part.map(()=>'?').join(',')}) AND day>=? AND day<? GROUP BY code`).bind(...part,from,day).all();
  for(const x of r?.results||[])if(x.n===n&&x.h>0&&(!gap||sum[x.code]?.[5]>0))m.map.set(x.code,gap?Math.max(x.h,sum[x.code][5]):x.h)}
 return pick();
}
export function createIntradayCollector({db,fetchImpl=globalThis.fetch,now=Date.now,timeoutMs=8000}={}){
 if(typeof db?.prepare!=='function'||typeof db?.batch!=='function'||typeof fetchImpl!=='function')throw TypeError('KRX_INTRADAY_CONFIG');
 let ready=null;
 const ensure=()=>ready??=db.batch(SCHEMA.map(s=>db.prepare(s))).catch(e=>{ready=null;throw e});
 async function candidates(day){
  await ensure();const out=new Set();
  try{const r=await db.prepare('SELECT code FROM krx_stat_v1 ORDER BY value DESC LIMIT ?').bind(TOP).all();for(const x of r?.results||[])if(CODE.test(x.code))out.add(x.code)}catch{}
  // 알림 규칙 종목(관심·보유 중 사용자가 기준을 정한 것)도 수집한다.
  try{const r=await db.prepare("SELECT value FROM alert_cfg_v1 WHERE key='rules'").first();for(const x of JSON.parse(r?.value||'[]'))if(CODE.test(x?.code||''))out.add(x.code)}catch{}
  for(const q of ['SELECT code FROM krx_watch_v1','SELECT code FROM krx_pin_v1 WHERE day=?']){const st=db.prepare(q);const r=await (q.includes('?')?st.bind(day):st).all();for(const x of r?.results||[])if(CODE.test(x.code))out.add(x.code)}
  return [...out];
 }
 // net: 정상 답이 하나라도 왔는지와 마지막 오류 번호. 접속이 막힌 것과 오늘 체결이 없는 것을 가린다.
 async function fetchBatch(codes,day,signal,net){
  const deadline=AbortSignal.timeout(timeoutMs),s=signal?AbortSignal.any([signal,deadline]):deadline;
  try{const r=await fetchImpl(NAVER+codes.join(','),{method:'GET',redirect:'manual',signal:s,headers:{Accept:'application/json'}});
   if(r.status!==200){net.http=r.status;return []}const j=await r.json();if(!Array.isArray(j?.datas))return [];const list=j.datas;net.reached=true;
   return list.map(o=>parseNaverStock(o,day)).filter(x=>x&&codes.includes(x[0]));
  }catch{return []}
 }
 // 예약 실행 한 번: 장중이면 후보를 받아 5분 슬롯에 기록.
 async function collect(at=now(),signal){
  const slot=intradaySlot(at);if(!slot)return {status:'closed'};
  // 평일 휴장일에는 대상도 시세도 읽지 않는다(바뀔 값이 없음). 달력에 없는 날은 평소처럼 묻고, 응답의 날짜로 거른다.
  if(krxHoliday(slot.day))return {status:'holiday',...slot};
  const list=await candidates(slot.day);if(!list.length)return {status:'no-candidates'};
  const groups=[];for(let i=0;i<list.length;i+=BATCH)groups.push(list.slice(i,i+BATCH));
  const rows=[],net={reached:false,http:null};let gi=0;
  await Promise.all(Array.from({length:Math.min(CONC,groups.length)},async()=>{while(gi<groups.length){const g=groups[gi++];rows.push(...await fetchBatch(g,slot.day,signal,net))}}));
  if(!rows.length)return net.reached?{status:'empty',...slot}:{status:'blocked',...slot,http:net.http};
  const st=[];
  for(let i=0;i<rows.length;i+=ROWS_PER_STMT){const part=rows.slice(i,i+ROWS_PER_STMT);
   st.push(db.prepare('INSERT OR IGNORE INTO krx_tick_v1 (day,code,t,price,rate,value,volume) VALUES '+part.map(()=>'(?,?,?,?,?,?,?)').join(',')).bind(...part.flatMap(r=>[slot.day,r[0],slot.t,r[1],r[2],r[3],r[4]])))}
  st.push(db.prepare('INSERT INTO krx_tick_day_v1 (day,ticks) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET ticks=ticks+1').bind(slot.day));
  // 요약 한 줄 갱신: 읽기 1행·쓰기 1행. 요약이 없던 날(배포 직후)은 오늘 기록으로 한 번 만든다.
  let prev=null;try{prev=await summaryRow(slot.day)}catch{}
  const base=prev?prev.last:await rebuild(slot.day).catch(()=>({}));
  const merged=mergeSummary(base,rows,slot.t),tMax=Object.values(merged).reduce((m,x)=>x[4]>m?x[4]:m,slot.t);
  st.push(db.prepare('INSERT INTO krx_tick_sum_v1 (day,t,last) VALUES (?,?,?) ON CONFLICT(day) DO UPDATE SET t=excluded.t,last=excluded.last').bind(slot.day,tMax,JSON.stringify(merged)));
  await db.batch(st);
  if(slot.t==='0900')await prune();
  return {status:'ok',...slot,count:rows.length};
 }
 async function summaryRow(day){
  await ensure();
  const r=day?await db.prepare('SELECT day,t,last FROM krx_tick_sum_v1 WHERE day=?').bind(day).first():await db.prepare('SELECT day,t,last FROM krx_tick_sum_v1 ORDER BY day DESC LIMIT 1').first();
  if(!r)return null;let last={};try{last=JSON.parse(r.last)||{}}catch{}
  return {day:r.day,t:r.t,last};
 }
 // 요약이 없는 날 한 번만: 그날 5분 기록에서 마지막 값·최고가를 만든다(배포 직후 첫 실행용).
 async function rebuild(day){
  const r=await db.prepare(`SELECT k.code,k.price,k.rate,k.value,k.volume,h.hi,h.t FROM krx_tick_v1 k JOIN (SELECT code,MAX(price) AS hi,MAX(t) AS t FROM krx_tick_v1 WHERE day=?1 GROUP BY code) h ON h.code=k.code AND h.t=k.t WHERE k.day=?1`).bind(day).all();
  const out={};for(const x of r?.results||[])if(CODE.test(x.code))out[x.code]=[x.price,x.rate,x.value,x.volume,x.t,x.hi];return out;
 }
 // 가장 최근 기록일의 요약. 요약이 그날 것이 아니면 한 번 만들어 저장한다.
 async function latestSummary(){
  await ensure();
  const d=(await db.prepare('SELECT day FROM krx_tick_day_v1 ORDER BY day DESC LIMIT 1').first())?.day;if(!d)return null;
  const s=await summaryRow(d);if(s)return s;
  const last=await rebuild(d),t=Object.values(last).reduce((m,x)=>x[4]>m?x[4]:m,'');if(!t)return null;
  try{await db.prepare('INSERT INTO krx_tick_sum_v1 (day,t,last) VALUES (?,?,?) ON CONFLICT(day) DO NOTHING').bind(d,t,JSON.stringify(last)).run()}catch{}
  return {day:d,t,last};
 }
 // 20영업일 밖 기록 정리(고정한 매매일 기록은 1년 보관).
 async function prune(){
  await ensure();
  const r=await db.prepare('SELECT day FROM krx_tick_day_v1 ORDER BY day DESC LIMIT 1 OFFSET ?').bind(KEEP_DAYS-1).first();
  const pinCut=new Date(now()-PIN_DAYS*86400000+KST).toISOString().slice(0,10);
  const st=[db.prepare('DELETE FROM krx_pin_v1 WHERE day<?').bind(pinCut),db.prepare('DELETE FROM krx_tick_v1 WHERE day<? AND NOT EXISTS (SELECT 1 FROM krx_pin_v1 p WHERE p.day=krx_tick_v1.day AND p.code=krx_tick_v1.code)').bind(pinCut)];
  if(r?.day)st.push(db.prepare('DELETE FROM krx_tick_v1 WHERE day<? AND NOT EXISTS (SELECT 1 FROM krx_pin_v1 p WHERE p.day=krx_tick_v1.day AND p.code=krx_tick_v1.code)').bind(r.day),db.prepare('DELETE FROM krx_tick_day_v1 WHERE day<? AND day NOT IN (SELECT day FROM krx_pin_v1)').bind(r.day));
  await db.batch(st);
 }
 const okCodes=(c,max)=>Array.isArray(c)&&c.length>=1&&c.length<=max&&c.every(x=>typeof x==='string'&&CODE.test(x))&&new Set(c).size===c.length;
 // 관심 종목: codes가 있으면 통째로 바꾼다(최대 50), 없으면 읽기만.
 async function watch(codes){
  await ensure();
  if(codes!==undefined){
   if(!(Array.isArray(codes)&&codes.length<=WATCH_MAX&&(codes.length===0||okCodes(codes,WATCH_MAX))))return {status:'invalid'};
   const t=now();await db.batch([db.prepare('DELETE FROM krx_watch_v1'),...codes.map(c=>db.prepare('INSERT INTO krx_watch_v1 (code,added_at) VALUES (?,?)').bind(c,t))]);
  }
  const r=await db.prepare('SELECT code FROM krx_watch_v1 ORDER BY code').all();return {status:'ok',codes:(r?.results||[]).map(x=>x.code)};
 }
 // 내 매매일 고정: 그날 그 종목 기록을 1년 보관하고, 오늘이면 수집 대상에도 넣는다.
 async function pin(day,codes){
  if(!isDay(day)||!okCodes(codes,SERIES_MAX))return {status:'invalid'};
  await ensure();await db.batch(codes.map(c=>db.prepare('INSERT OR IGNORE INTO krx_pin_v1 (day,code) VALUES (?,?)').bind(day,c)));return {status:'ok'};
 }
 async function series(codes,day){
  if(!okCodes(codes,SERIES_MAX)||(day!==undefined&&!isDay(day)))return {status:'invalid'};
  await ensure();
  const d=day??(await db.prepare('SELECT day FROM krx_tick_day_v1 ORDER BY day DESC LIMIT 1').first())?.day;
  if(!d)return {status:'empty'};
  const r=await db.prepare(`SELECT code,t,price,rate,value,volume FROM krx_tick_v1 WHERE day=? AND code IN (${codes.map(()=>'?').join(',')}) ORDER BY code,t`).bind(d,...codes).all();
  const out={};for(const x of r?.results||[])(out[x.code]??=[]).push([x.t,x.price,x.rate,x.value,x.volume]);
  return {status:'ok',day:d,fields:['t','price','rate','value','volume'],series:out};
 }
 // 장중 거래대금 순위: 가장 최근 기록일의 마지막 5분 슬롯을 거래대금 순으로(시장주도 TOP20 장중 기준).
 // 읽기 전용. 대상은 수집 후보(전 영업일 거래대금 상위 100 + 관심 + 고정)뿐이라 전체 시장 순위는 아니다.
 async function top(n=100){
  const limit=Number.isInteger(n)&&n>=1&&n<=TOP+WATCH_MAX?n:null;if(limit===null)return {status:'invalid'};
  const sum=await latestSummary();if(!sum)return {status:'empty'};
  const rows=Object.entries(sum.last).filter(([c,x])=>CODE.test(c)&&x[4]===sum.t).map(([c,x])=>[c,x[0],x[1],x[2],x[3]])
   .sort((a,b)=>(b[3]??-1)-(a[3]??-1)).slice(0,limit);
  return rows.length?{status:'ok',day:sum.day,t:sum.t,fields:['code','price','rate','value','volume'],rows}:{status:'empty'};
 }
 // 단타 후보 재료: 오늘 마지막 슬롯의 가격·거래대금 + 오늘 고가 + 20일 평균 거래대금 등 일봉 지표(krx_stat2_v1).
 // lead: 주도주 판정용. 등락률·거래대금 기준을 넘은 종목과 extra 종목에 앞선 19거래일 최고가(h19)를 붙인다.
 // extra: 화면이 가진 오늘 테마 구성종목 코드(최대 100) — 5분 기록이 없어도 일봉 지표만 돌려준다. 판정은 화면이 한다.
 async function dayTop(extra=[],{lead=false}={}){
  if(typeof lead!=='boolean'||!Array.isArray(extra)||extra.length>100||(extra.length&&!okCodes(extra,100)))return {status:'invalid'};
  await ensure();
  const sum=await latestSummary(),d=sum?.day||null;
  const ticks=sum?Object.entries(sum.last).filter(([c])=>CODE.test(c)).map(([code,x])=>({code,price:x[0],rate:x[1],value:x[2],hi:x[5],t:x[4]})):[];
  const codes=[...new Set([...ticks.map(x=>x.code),...extra])].filter(c=>CODE.test(c));
  const stat=new Map();
  for(let i=0;i<codes.length;i+=90){const part=codes.slice(i,i+90);
   try{const r=await db.prepare(`SELECT code,name,venue,mcap,v20,h20p,close,ma5,ma20 FROM krx_stat2_v1 WHERE code IN (${part.map(()=>'?').join(',')})`).bind(...part).all();for(const x of r?.results||[])stat.set(x.code,x)}catch{}}
  const F=['code','name','venue','price','rate','value','hi','t','v20','h20p','mcap','prevClose','ma5','ma20',...(lead?['h19']:[])];
  const byTick=new Map(ticks.map(x=>[x.code,x]));
  // ETF는 일봉 지표 표에 없어 여기서 빠진다.
  let prior=new Map();if(lead&&d)prior=await priorHighs(db,codes.filter(c=>{const k=byTick.get(c);return stat.has(c)&&(k?k.rate>=LEADER_RULE.gate.rate&&k.value>=LEADER_RULE.gate.KR:true)}),d).catch(()=>new Map());
  const rows=codes.map(c=>{const k=byTick.get(c),s=stat.get(c);return [c,s?.name??null,s?.venue??null,k?.price??null,k?.rate??null,k?.value??null,k?.hi??null,k?.t??null,s?.v20??null,s?.h20p??null,s?.mcap??null,s?.close??null,s?.ma5??null,s?.ma20??null,...(lead?[prior.get(c)??null]:[])]});
  return {status:rows.length?'ok':'empty',day:d||null,fields:F,rows};
 }
 return Object.freeze({collect,prune,watch,pin,series,candidates,top,dayTop});
}

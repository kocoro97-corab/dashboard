// 미국 종목 일봉(확정 1년치)의 서버 저장본.
// - D1 표 us_daily_v1에 종목마다 한 행: 1년치와 3개월치 본문(Yahoo 차트 답과 같은 모양, 수정 종가만 뺌).
// - 정규장이 끝나고 45분 뒤부터 예약 실행이 5분마다 몇 종목씩 받는다(종목마다 하루 한 번). 별도 이름 객체에서 돈다.
// - 공개 읽기는 정규장이 닫혀 있을 때 그날 것까지 든 저장본이 있으면 외부 조회 없이 그것을 쓴다.
//   장중에는 지금처럼 Yahoo에 묻고, 실패하면 마지막 확정 일봉을 지난 값(stale)이라고 알려 준다.
// - 대상: 화면이 보낸 미국 보유·관심 종목의 코드와, 미국 공개 목록의 거래대금 상위 주식(주도주 후보).
//   코드만 둔다. 수량·금액·계좌·누가 보냈는지는 받지도 저장하지도 않는다.
import {usAfterClose,usSession,usTradingDay} from './us-top.mjs';
const DAY=86400000,ZONE='America/New_York';
export const US_DAILY=Object.freeze({OBJECT:'us-daily-v1',KEY:'us-daily-v1',SETTLE:45,ROWS_MAX:300,WATCH_MAX:60,WATCH_MS:30*DAY,PICKS:60,PICK_MS:4*DAY,PICK_CAP:2e9,SKEW_MS:60000,
 PER_RUN:12,CONC:4,TRIES:3,REST_MS:30*60000,RECHECK_MS:60*60000,STALE_MS:10*DAY,BODY_MAX:256*1024,READ_MS:1500});
const SCHEMA='CREATE TABLE IF NOT EXISTS us_daily_v1 (code TEXT PRIMARY KEY, until INTEGER NOT NULL, day TEXT, at INTEGER, y1 TEXT, m3 TEXT)';
const SYMBOL=/^[A-Z]{1,5}(?:-[A-Z])?$/;
const URL_KEY=/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/([A-Z]{1,5}(?:-[A-Z])?)\?interval=1d&range=(1y|3mo)$/;
export const usDailyUrl=code=>'https://query1.finance.yahoo.com/v8/finance/chart/'+code+'?interval=1d&range=1y';
export const usDailyKey=url=>{const m=typeof url==='string'?URL_KEY.exec(url):null;return m?{code:m[1],column:m[2]==='1y'?'y1':'m3'}:null};
// 지금 확정돼 있어야 할 마지막 미국 거래일(마감 45분 뒤부터 그날).
export function usSettledDay(at){
 const c=usAfterClose(at);if(c.after!==null&&c.after>=US_DAILY.SETTLE)return c.day;
 for(let i=1;i<=20;i++){const d=new Date(Date.parse(c.day+'T00:00:00Z')-i*DAY).toISOString().slice(0,10);if(usTradingDay(d))return d}
 return null;
}
// 새 거래가 정규장 일봉을 바꾸지 않는 때: 정규장이 닫혀 있고 마감 뒤 45분이 지났을 때.
export const usQuiet=at=>{const c=usAfterClose(at);return usSession(at)!=='open'&&!(c.after!==null&&c.after<US_DAILY.SETTLE)};
let zone=null;
const nyDay=ms=>(zone??=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'})).format(ms);
const tidy=v=>typeof v==='number'&&Number.isFinite(v)?Number(v.toPrecision(8)):null;
// Yahoo 1년치 답 → 저장할 두 본문. 종목·통화·시간대가 다르거나, 마지막 봉이 기다리는 거래일이 아니거나, 마감 값이 아니면 null.
export function slimUsDaily(text,code,day){
 let j;try{j=JSON.parse(text)}catch{return null}
 const x=j?.chart?.result?.[0],m=x?.meta,q=x?.indicators?.quote?.[0],ts=x?.timestamp;
 if(!m||m.symbol!==code||m.currency!=='USD'||m.exchangeTimezoneName!==ZONE||!Array.isArray(ts)||ts.length<1||ts.length>300)return null;
 if(!['open','high','low','close','volume'].every(k=>Array.isArray(q?.[k])&&q[k].length===ts.length)||!ts.every((t,i)=>Number.isSafeInteger(t)&&(!i||t>ts[i-1])))return null;
 const n=ts.length-1,seen=usAfterClose(m.regularMarketTime*1000);
 // 마지막 거래 시각은 마감 직전으로 적히기도 한다(체결이 드문 종목은 더 이르다). 그날 것이면 마감 45분 뒤에 받았으므로 확정 값이다.
 if(nyDay(ts[n]*1000)!==day||seen.day!==day||!(q.close[n]>0))return null;
 const cols={open:q.open.map(tidy),high:q.high.map(tidy),low:q.low.map(tidy),close:q.close.map(tidy),volume:q.volume.map(v=>Number.isSafeInteger(v)&&v>=0?v:null)};
 const pack=(from,range,prev)=>JSON.stringify({chart:{result:[{meta:{...m,range,...(prev>0?{chartPreviousClose:prev}:{})},timestamp:ts.slice(from),indicators:{quote:[Object.fromEntries(Object.entries(cols).map(([k,v])=>[k,v.slice(from)]))]}}],error:null}});
 const cut=new Date(day+'T00:00:00Z');cut.setUTCMonth(cut.getUTCMonth()-3);
 const from=Math.max(0,ts.findIndex(t=>t*1000>=cut.getTime()));
 return {y1:pack(0,'1y',null),m3:pack(from,'3mo',from?cols.close[from-1]:m.chartPreviousClose)};
}
export function createUsDaily({db,now=Date.now}={}){
 if(typeof db?.prepare!=='function')throw TypeError('US_DAILY_CONFIG');
 // 저장본은 답을 늦추지 않는다: 1.5초 안에 못 읽거나 표가 없으면 없는 것으로 친다.
 async function load(k,t){
  let timer;
  const read=Promise.resolve().then(()=>db.prepare('SELECT day,at,'+k.column+' AS body FROM us_daily_v1 WHERE code=?').bind(k.code).first());
  const r=await Promise.race([read,new Promise(r=>{timer=setTimeout(r,US_DAILY.READ_MS)})]).catch(()=>null).finally(()=>clearTimeout(timer));
  return r&&typeof r.body==='string'&&r.at<=t?r:null;
 }
 async function fresh(url){
  const k=usDailyKey(url),t=now();if(!k||!usQuiet(t))return null;
  const r=await load(k,t);return r&&r.day===usSettledDay(t)?{body:r.body,at:r.at}:null;
 }
 async function fallback(url){
  const k=usDailyKey(url),t=now();if(!k)return null;
  const r=await load(k,t);return r&&t-r.at<US_DAILY.STALE_MS?{body:r.body,at:r.at}:null;
 }
 // 저장할 종목을 올린다. 기한이 하루 넘게 늘 때만 쓰고, 표가 찼으면 새 종목은 받지 않는다(이미 있는 것의 기한만 늘린다).
 // count는 보낸 것 가운데 표에 실제로 있는 개수다(표가 차서 못 들어간 것은 세지 않는다).
 async function want(codes,ms){
  if(!Array.isArray(codes)||codes.length>US_DAILY.WATCH_MAX||!codes.every(c=>typeof c==='string'&&SYMBOL.test(c)))return {status:'invalid'};
  const list=[...new Set(codes)];if(!list.length)return {status:'ok',count:0};
  const put=()=>db.prepare('INSERT INTO us_daily_v1 (code,until) SELECT value,?2 FROM json_each(?1) WHERE (SELECT COUNT(*) FROM us_daily_v1)<?3 OR value IN (SELECT code FROM us_daily_v1) ON CONFLICT(code) DO UPDATE SET until=excluded.until WHERE us_daily_v1.until<excluded.until-86400000').bind(JSON.stringify(list),now()+ms,US_DAILY.ROWS_MAX).run();
  try{await put()}catch{await db.prepare(SCHEMA).run();await put()}
  const r=await db.prepare('SELECT COUNT(*) AS n FROM us_daily_v1 WHERE code IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(list)).first();
  return {status:'ok',count:Number(r?.n)||0};
 }
 const watch=codes=>want(codes,US_DAILY.WATCH_MS);
 // 기한이 지났거나 상한을 넘은 종목을 지운다(기한이 많이 남은 것부터 남긴다).
 const prune=()=>db.prepare('DELETE FROM us_daily_v1 WHERE until<?1 OR code NOT IN (SELECT code FROM us_daily_v1 ORDER BY until DESC,code LIMIT ?2)').bind(now(),US_DAILY.ROWS_MAX).run();
 async function missing(day,skip){
  const r=await db.prepare('SELECT code FROM us_daily_v1 WHERE until>?1 AND (day IS NULL OR day<?2) ORDER BY until DESC,code LIMIT ?3').bind(now(),day,US_DAILY.PER_RUN+skip.size).all();
  return (r?.results||[]).map(x=>x.code).filter(c=>!skip.has(c)).slice(0,US_DAILY.PER_RUN);
 }
 const save=rows=>rows.length?db.batch(rows.map(x=>db.prepare('UPDATE us_daily_v1 SET day=?2,at=?3,y1=?4,m3=?5 WHERE code=?1').bind(x.code,x.day,now(),x.y1,x.m3))):null;
 return Object.freeze({fresh,fallback,want,watch,prune,missing,save});
}
// 미국 공개 목록의 저장본에서 일봉이 필요한 주도주 후보: 주식만, 시가총액 20억 달러 이상(모르면 둔다), 거래대금 큰 순.
// 목록의 시각은 다른 객체가 적으므로 시계가 조금 앞설 수 있다: 1분까지는 지금 것으로 본다.
export function usDailyPicks(last,at){
 if(!Array.isArray(last?.rows)||!(at-last.at>=-US_DAILY.SKEW_MS&&at-last.at<US_DAILY.PICK_MS))return [];
 return [...new Set(last.rows.filter(x=>x?.t==='EQ'&&(x.mc==null||x.mc>=US_DAILY.PICK_CAP)&&x.p>0&&x.v>0).sort((a,b)=>b.p*b.v-a.p*a.v).map(x=>String(x.s).replace('.','-')).filter(c=>SYMBOL.test(c)))].slice(0,US_DAILY.PICKS);
}
const noTable=e=>/no such table/i.test(String(e?.message||e));
// 예약 실행 한 번(별도 이름 객체 안). 할 일이 없으면 객체 저장소 한 칸만 보고 끝난다.
// D1에 쓰거나 읽지 못하면(하루 한도 등) 30분 쉰다. 쉬는 표시는 D1이 아니라 객체 저장소에 적으므로 D1이 막혀 있어도 남는다.
export async function usDailyOp({storage,env,fetchImpl=globalThis.fetch,now=Date.now,usTop}={}){
 const t=now();if(!usQuiet(t))return {status:'open'};
 const day=usSettledDay(t);if(!day)return {status:'held'};
 const old=await storage.get(US_DAILY.KEY),s=old?.day===day?old:{day,tries:{},restAt:0,doneAt:0,seedAt:0,askAt:0,saved:0};
 if(s.restAt>t)return {status:'rest',day};if(s.doneAt&&t-s.doneAt<US_DAILY.RECHECK_MS)return {status:'done',day};
 const store=createUsDaily({db:env.MARKET_D1,now}),keep=()=>storage.put(US_DAILY.KEY,s);
 const unsaved=async()=>{s.restAt=t+US_DAILY.REST_MS;await keep();return {status:'unsaved',day,saved:0}};
 // 거래일마다 한 번 주도주 후보를 올리고 기한이 지난 종목을 지운다. 목록을 못 받았으면 한 시간 뒤에 다시.
 if(!s.seedAt&&t-s.askAt>=US_DAILY.RECHECK_MS){
  s.askAt=t;let last=null;try{last=await usTop()}catch{}
  const picks=usDailyPicks(last,now());// 방금 받은 목록은 실행을 시작한 시각(t)보다 늦다
  // 못 올렸으면 쉬고 나서 한 시간을 기다리지 않고 다시 올린다.
  try{await store.want(picks,US_DAILY.PICK_MS);await store.prune()}catch(e){
   // 표가 아직 없으면(보낸 종목도 후보도 없음) 할 일도 없다.
   if(!picks.length&&noTable(e)){s.doneAt=t;await keep();return {status:'done',day,saved:s.saved}}
   s.askAt=0;return unsaved();
  }
  if(picks.length)s.seedAt=t;
 }
 let list;try{list=await store.missing(day,new Set(Object.keys(s.tries).filter(c=>s.tries[c]>=US_DAILY.TRIES)))}catch{return unsaved()}
 if(!list.length){s.doneAt=t;await keep();return {status:'done',day,saved:s.saved}}
 const good=[],bad=[];let reached=0,i=0;
 await Promise.all(Array.from({length:Math.min(US_DAILY.CONC,list.length)},async()=>{
  while(i<list.length){const code=list[i++];
   try{
    const r=await fetchImpl(usDailyUrl(code),{method:'GET',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json','User-Agent':'Mozilla/5.0',Referer:'https://finance.yahoo.com/'}});
    if(r.status===200||r.status===404)reached++;
    const text=r.status===200?await r.text():'',v=text&&text.length<=US_DAILY.BODY_MAX?slimUsDaily(text,code,day):null;
    if(v)good.push({code,day,...v});else bad.push(code);
   }catch{bad.push(code)}}
 }));
 s.doneAt=0;let kept=true;try{await store.save(good);s.saved+=good.length}catch{kept=false}
 // 원천이 통째로 막혔으면 종목 탓으로 세지 않고 30분 쉰다.
 if(reached)for(const c of bad)s.tries[c]=(s.tries[c]||0)+1;else s.restAt=t+US_DAILY.REST_MS;
 if(!kept)return unsaved();
 await keep();
 return {status:reached?'ok':'blocked',day,saved:good.length,failed:bad.length};
}
// 예약 실행이 별도 이름 객체를 부른다. 객체가 옛 버전이거나 답이 없으면 상태 이름만 남긴다.
export async function runUsDaily(event,env){
 if(env?.MYINVEST_KRX_DISPLAY_ENABLED!=='true'||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event?.scheduledTime)||typeof env.GATE?.idFromName!=='function'||typeof env.MARKET_D1?.prepare!=='function')return {status:'held'};
 try{
  const r=await env.GATE.get(env.GATE.idFromName(US_DAILY.OBJECT),{locationHint:'apac'}).fetch('https://gate/us-daily',{method:'POST',body:'{"op":"run"}',signal:AbortSignal.timeout(60000)});
  const v=r.ok?await r.json():null;return v&&typeof v.status==='string'?v:{status:'failed'};
 }catch(e){return {status:e?.name==='TimeoutError'?'timeout':'failed'}}
}

// KRX 전 종목 일봉 보관(최근 250영업일)과 주도주 지표 미리 계산. krx-stock-daily-read.mjs와 같은 D1을 쓴다.
// 무료 Worker는 요청당 처리 시간이 짧으므로 하루치가 들어올 때 지표를 한 번 계산해 두고,
// 화면 요청은 계산된 표(krx_stat_v1)만 읽는다. 시세 외 계좌 자료는 다루지 않는다.
const KEEP_DAYS=250,STAT_DAYS=60,SERIES_CODES_MAX=20,LIST_MAX=300;
const BAR_SOURCES=['Y','NH','N','D'],BAR_ITEMS_MAX=20,BAR_ROWS_MAX=2000,BAR_DAILY_CAP=12000,BAR_KEEP_DAYS=400,PREVIEW_MAX=9000;
const PREVIEW_KEY=/^sector-preview:v1:\["(?:KR|US)","(?:industry|theme)","(?:1d|5d|20d|60d)"\]$/;
const kstNow=t=>new Date(t+9*3600000),kstDay=t=>kstNow(t).toISOString().slice(0,10);
const dayShift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const price=v=>v===null||Number.isSafeInteger(v)&&v>0&&v<=1e9;
const isDay=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s);
const CODE=/^[0-9][0-9A-Z]{5}$/;
const SCHEMA=[
 'CREATE TABLE IF NOT EXISTS krx_bar_v1 (day TEXT NOT NULL, code TEXT NOT NULL, open INTEGER NOT NULL, high INTEGER NOT NULL, low INTEGER NOT NULL, close INTEGER NOT NULL, rate REAL NOT NULL, value INTEGER NOT NULL, PRIMARY KEY(day, code)) WITHOUT ROWID',
 'CREATE INDEX IF NOT EXISTS krx_bar_code_v1 ON krx_bar_v1 (code, day)',
 'CREATE TABLE IF NOT EXISTS krx_bar_day_v1 (day TEXT PRIMARY KEY, count INTEGER NOT NULL, stored_at INTEGER NOT NULL)',
 // 테마 일별: 화면(산업·테마)이 보낸 그날 요약. 같은 날 다시 보내면 최신 값으로 바꾼다.
 'CREATE TABLE IF NOT EXISTS krx_theme_v1 (day TEXT NOT NULL, no TEXT NOT NULL, name TEXT NOT NULL, rate REAL, value INTEGER NOT NULL, leader TEXT, leader_name TEXT, leader_value INTEGER, members INTEGER NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY(day, no)) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS krx_hist_meter_v1 (day TEXT PRIMARY KEY, n INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_name_v1 (code TEXT PRIMARY KEY, name TEXT NOT NULL, venue TEXT NOT NULL)',
 // 지표: 최신 영업일 기준. new20/new60 = 오늘 고가가 최근 20/60영업일 최고가, big = 등락률 10% 이상.
 // 조회처 일봉(Yahoo·NH·네이버·다음): 화면이 검증해 보낸 확정 종가. 같은 날은 먼저 들어온 값을 둔다. KRX 일봉(krx_bar_v1)이 있으면 그것이 우선.
 'CREATE TABLE IF NOT EXISTS daily_bar_v1 (code TEXT NOT NULL, day TEXT NOT NULL, open INTEGER, high INTEGER, low INTEGER, close INTEGER NOT NULL, value INTEGER, src TEXT NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY(code, day)) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS daily_bar_meter_v1 (day TEXT PRIMARY KEY, n INTEGER NOT NULL)',
 // 산업·테마 기간 분석 미리보기(화면이 만든 8KiB 이하 서명 묶음). 더 최근 것만 덮어쓴다.
 'CREATE TABLE IF NOT EXISTS sector_preview_v1 (key TEXT PRIMARY KEY, wire TEXT NOT NULL, received INTEGER NOT NULL, saved_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_stat_v1 (code TEXT PRIMARY KEY, day TEXT NOT NULL, close INTEGER NOT NULL, rate REAL NOT NULL, value INTEGER NOT NULL, high20 INTEGER, high60 INTEGER, value20 INTEGER, days INTEGER NOT NULL, new20 INTEGER NOT NULL, new60 INTEGER NOT NULL, big INTEGER NOT NULL)'];

export function createKrxStockHistory({db,now=Date.now}={}){
 if(typeof db?.prepare!=='function'||typeof db?.batch!=='function')throw TypeError('KRX_HISTORY_CONFIG');
 let ready=null;
 const ensure=()=>ready??=db.batch(SCHEMA.map(s=>db.prepare(s))).catch(e=>{ready=null;throw e});
 async function days(limit=KEEP_DAYS){await ensure();const r=await db.prepare('SELECT day FROM krx_bar_day_v1 ORDER BY day DESC LIMIT ?').bind(limit).all();return (r?.results||[]).map(x=>x.day)}
 async function has(day){await ensure();return !!await db.prepare('SELECT 1 AS ok FROM krx_bar_day_v1 WHERE day=?').bind(day).first()}
 // 최신 영업일 기준 지표 재계산. 최근 60영업일 막대만 읽는다.
 async function recompute(){
  const list=await days(STAT_DAYS);if(!list.length)return {status:'empty'};
  const latest=list[0],d20=list[Math.min(19,list.length-1)],d60=list[list.length-1];
  await db.batch([db.prepare('DELETE FROM krx_stat_v1'),
   db.prepare(`INSERT INTO krx_stat_v1 (code,day,close,rate,value,high20,high60,value20,days,new20,new60,big)
    SELECT t.code,t.day,t.close,t.rate,t.value,a.h20,a.h60,a.v20,a.n,CASE WHEN a.n>=20 AND t.high>=a.h20 THEN 1 ELSE 0 END,CASE WHEN a.n>=60 AND t.high>=a.h60 THEN 1 ELSE 0 END,CASE WHEN t.rate>=10 THEN 1 ELSE 0 END
    FROM krx_bar_v1 t JOIN (SELECT code,MAX(CASE WHEN day>=?1 THEN high END) AS h20,MAX(high) AS h60,CAST(AVG(CASE WHEN day>=?1 THEN value END) AS INTEGER) AS v20,COUNT(*) AS n
     FROM krx_bar_v1 WHERE day>=?2 AND day<=?3 GROUP BY code) a ON a.code=t.code WHERE t.day=?3`).bind(d20,d60,latest)]);
  return {status:'ok',day:latest};
 }
 // 하루치 막대 저장: krxStockDaily가 이미 저장한 압축 행(krx_stock_daily_v1.rows, 검증 완료)을
 // D1 안에서 json_each로 풀어 넣는다. Worker는 행을 읽거나 만들지 않아 처리 시간이 거의 들지 않는다.
 // 압축 행: [code,name,venue,close,diff,rate,open,high,low,volume,value,marketCap]
 async function ingest(day,{refresh=true}={}){
  if(!isDay(day))return {status:'invalid'};
  await ensure();
  const src="FROM krx_stock_daily_v1 d, json_each(d.rows) j WHERE d.day=?1 AND d.venue IN ('KOSPI','KOSDAQ')";
  await db.batch([
   db.prepare(`INSERT OR REPLACE INTO krx_bar_v1 (day,code,open,high,low,close,rate,value) SELECT d.day,json_extract(j.value,'$[0]'),json_extract(j.value,'$[6]'),json_extract(j.value,'$[7]'),json_extract(j.value,'$[8]'),json_extract(j.value,'$[3]'),json_extract(j.value,'$[5]'),json_extract(j.value,'$[10]') ${src}`).bind(day),
   db.prepare(`INSERT INTO krx_name_v1 (code,name,venue) SELECT json_extract(j.value,'$[0]'),json_extract(j.value,'$[1]'),json_extract(j.value,'$[2]') ${src} ON CONFLICT(code) DO UPDATE SET name=excluded.name,venue=excluded.venue WHERE name<>excluded.name OR venue<>excluded.venue`).bind(day)]);
  const c=await db.prepare('SELECT COUNT(*) AS n FROM krx_bar_v1 WHERE day=?').bind(day).first();
  const count=Number(c?.n)||0;if(!count)return {status:'empty'};
  const fresh=!await has(day);
  await db.prepare('INSERT OR REPLACE INTO krx_bar_day_v1 (day,count,stored_at) VALUES (?,?,?)').bind(day,count,now()).run();
  // 보관 기간 밖 막대 정리(250영업일).
  const keep=await days(KEEP_DAYS+1);
  if(keep.length>KEEP_DAYS){const cut=keep[KEEP_DAYS-1];await db.batch([db.prepare('DELETE FROM krx_bar_v1 WHERE day<?').bind(cut),db.prepare('DELETE FROM krx_bar_day_v1 WHERE day<?').bind(cut)])}
  const latest=(await days(1))[0];
  if(refresh&&day===latest)await recompute();
  return {status:'ok',day,count,fresh};
 }
 async function hasDay(day){return isDay(day)&&has(day)}
 // 과거 채우기 하루 한도(UTC 날짜 기준, D1 쓰기 한도 10만 행 보호): 하루치 약 5,400행 × 10일.
 async function takeBackfill(cap=10){await ensure();const r=await db.prepare('INSERT INTO krx_hist_meter_v1 (day,n) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET n=n+1 RETURNING n').bind(new Date(now()).toISOString().slice(0,10)).first();return Number.isSafeInteger(r?.n)&&r.n<=cap}
 // 주도주 후보 목록: 거래대금·신고가·장대양봉 조건으로 계산된 표만 읽는다.
 async function leaders({minValue=100000000000,filter='all',top=100}={}){
  if(!Number.isSafeInteger(minValue)||minValue<0||!['all','new20','new60','big'].includes(filter)||!Number.isSafeInteger(top)||top<1||top>LIST_MAX)return {status:'invalid'};
  await ensure();
  const where=filter==='all'?'':` AND s.${filter}=1`;
  const r=await db.prepare(`SELECT s.code,n.name,n.venue,s.day,s.close,s.rate,s.value,s.high20,s.high60,s.value20,s.days,s.new20,s.new60,s.big
   FROM krx_stat_v1 s LEFT JOIN krx_name_v1 n ON n.code=s.code WHERE s.value>=?${where} ORDER BY s.value DESC LIMIT ?`).bind(minValue,top).all();
  const rows=r?.results||[];const all=await days(KEEP_DAYS);
  return {status:'ok',day:rows[0]?.day||all[0]||null,storedDays:all.length,fields:['code','name','venue','close','rate','value','high20','high60','value20','days','new20','new60','big'],
   rows:rows.map(x=>[x.code,x.name||'',x.venue||'',x.close,x.rate,x.value,x.high20,x.high60,x.value20,x.days,!!x.new20,!!x.new60,!!x.big])};
 }
 // 종목별 일봉(최대 20종목, 최대 250일).
 async function series(codes,{days:n=120}={}){
  if(!Array.isArray(codes)||!codes.length||codes.length>SERIES_CODES_MAX||codes.some(c=>typeof c!=='string'||!CODE.test(c))||!Number.isSafeInteger(n)||n<1||n>KEEP_DAYS)return {status:'invalid'};
  const list=await days(n);
  // KRX 영업일 목록이 n일에 못 미치면(승인 전·채우는 중) 달력 기준으로 넉넉히 자른다.
  const cut=dayShift(kstDay(now()),-Math.ceil(n*7/5)-10),from=list.length>=n?list[list.length-1]:cut;
  const marks=codes.map(()=>'?').join(',');
  const [k,e]=await db.batch([
   db.prepare(`SELECT code,day,open,high,low,close,rate,value FROM krx_bar_v1 WHERE code IN (${marks}) AND day>=? ORDER BY code,day`).bind(...codes,from),
   db.prepare(`SELECT code,day,open,high,low,close,value,src FROM daily_bar_v1 WHERE code IN (${marks}) AND day>=? ORDER BY code,day`).bind(...codes,from)]);
  const by={};
  for(const x of e?.results||[])(by[x.code]??=new Map()).set(x.day,[x.day,x.open,x.high,x.low,x.close,null,x.value,x.src]);
  for(const x of k?.results||[])(by[x.code]??=new Map()).set(x.day,[x.day,x.open,x.high,x.low,x.close,x.rate,x.value,'KRX']);
  const out={};for(const [code,m] of Object.entries(by))out[code]=[...m.values()].sort((a,b)=>a[0]<b[0]?-1:1).slice(-n);
  if(!list.length&&!Object.keys(out).length)return {status:'empty'};
  return {status:'ok',from,to:list[0]||null,fields:['day','open','high','low','close','rate','value','src'],series:out};
 }
 // 조회처 일봉 저장: [{code,src,bars:[[day,open,high,low,close,value]]}]. 확정된 날(KST 16시 이후 당일 포함)만, 평일만, 하루 저장 상한.
 async function saveBars(items){
  const t=now(),today=kstDay(t),afterClose=kstNow(t).getUTCHours()>=16,oldest=dayShift(today,-BAR_KEEP_DAYS);
  const dayOk=d=>isDay(d)&&d>=oldest&&(d<today||d===today&&afterClose)&&(w=>w>0&&w<6)(new Date(d+'T00:00:00Z').getUTCDay());
  const barOk=b=>Array.isArray(b)&&b.length===6&&dayOk(b[0])&&price(b[4])&&b[4]!==null&&[b[1],b[2],b[3]].every(price)&&(b[5]===null||Number.isSafeInteger(b[5])&&b[5]>=0)&&
   (b[2]===null||b[2]>=b[4]&&(b[1]===null||b[2]>=b[1]))&&(b[3]===null||b[3]<=b[4]&&(b[1]===null||b[3]<=b[1]));
  if(!Array.isArray(items)||!items.length||items.length>BAR_ITEMS_MAX||new Set(items.map(x=>x?.code)).size!==items.length)return {status:'invalid'};
  let total=0;
  for(const x of items){
   if(!x||typeof x!=='object'||!CODE.test(x.code||'')||!BAR_SOURCES.includes(x.src)||!Array.isArray(x.bars)||!x.bars.length||!x.bars.every(barOk)||new Set(x.bars.map(b=>b[0])).size!==x.bars.length)return {status:'invalid'};
   total+=x.bars.length;
  }
  if(total>BAR_ROWS_MAX)return {status:'invalid'};
  await ensure();
  const m=await db.prepare('INSERT INTO daily_bar_meter_v1 (day,n) VALUES (?,?) ON CONFLICT(day) DO UPDATE SET n=n+excluded.n RETURNING n').bind(today,total).first();
  if(!m||m.n>BAR_DAILY_CAP)return {status:'budget'};
  const rows=items.flatMap(x=>x.bars.map(b=>[x.code,b[0],b[1],b[2],b[3],b[4],b[5],x.src,t])),st=[];
  for(let i=0;i<rows.length;i+=10){const part=rows.slice(i,i+10);
   st.push(db.prepare('INSERT INTO daily_bar_v1 (code,day,open,high,low,close,value,src,saved_at) VALUES '+part.map(()=>'(?,?,?,?,?,?,?,?,?)').join(',')+' ON CONFLICT(code,day) DO NOTHING').bind(...part.flat()))}
  // 하루 첫 저장 때 오래된 일봉·계량 기록 정리.
  if(m.n===total)st.push(db.prepare('DELETE FROM daily_bar_v1 WHERE day<?').bind(oldest),db.prepare('DELETE FROM daily_bar_meter_v1 WHERE day<?').bind(dayShift(today,-30)));
  await db.batch(st);return {status:'ok',saved:total};
 }
 async function savePreview(key,wire,received){
  const t=now();
  if(typeof key!=='string'||!PREVIEW_KEY.test(key)||typeof wire!=='string'||!wire.length||wire.length>PREVIEW_MAX||!Number.isSafeInteger(received)||received<=0||received>t+300000)return {status:'invalid'};
  try{const w=JSON.parse(wire);if(typeof w?.body!=='string'||!/^[a-f0-9]{64}$/.test(w?.hash||''))return {status:'invalid'}}catch{return {status:'invalid'}}
  await ensure();
  await db.prepare('INSERT INTO sector_preview_v1 (key,wire,received,saved_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET wire=excluded.wire,received=excluded.received,saved_at=excluded.saved_at WHERE excluded.received>sector_preview_v1.received').bind(key,wire,received,t).run();
  return {status:'ok'};
 }
 async function readPreview(key){
  if(typeof key!=='string'||!PREVIEW_KEY.test(key))return {status:'invalid'};
  await ensure();const r=await db.prepare('SELECT wire,received FROM sector_preview_v1 WHERE key=?').bind(key).first();
  return {status:'ok',wire:r?.wire||null,received:r?.received||null};
 }
 // 과거 채우기 대상: 최신 영업일부터 거꾸로 아직 없는 날(주말 제외). 최근 60일 먼저.
 async function missing(latest,{limit=1}={}){
  if(!isDay(latest))return [];
  const have=new Set(await days(KEEP_DAYS)),out=[];
  // 휴장일(krxStockDaily가 'NONE'으로 기록한 날)은 건너뛴다.
  try{const r=await db.prepare("SELECT day FROM krx_stock_daily_v1 WHERE venue='NONE'").all();for(const x of r?.results||[])have.add(x.day)}catch{}let d=latest,seen=0;
  while(out.length<limit&&seen<KEEP_DAYS*2){
   const w=new Date(d+'T00:00:00Z').getUTCDay();
   if(w>0&&w<6){seen++;if(!have.has(d))out.push(d);if(seen>=KEEP_DAYS)break}
   d=new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  }
  return out;
 }
 // 테마 요약 저장: [{no,name,rate,value,leader,leaderName,leaderValue,members}] 최대 300개, 오늘(KST) 것만.
 async function saveThemes(day,themes){
  const today=new Date(now()+9*3600000).toISOString().slice(0,10);
  const ok=t=>t&&typeof t==='object'&&typeof t.no==='string'&&/^[0-9A-Za-z_-]{1,20}$/.test(t.no)&&typeof t.name==='string'&&t.name.length>=1&&t.name.length<=60&&
   Number.isSafeInteger(t.value)&&t.value>=0&&(t.rate===null||Number.isFinite(t.rate)&&Math.abs(t.rate)<=1000)&&Number.isSafeInteger(t.members)&&t.members>=1&&t.members<=500&&
   (t.leader===null||typeof t.leader==='string'&&CODE.test(t.leader))&&(t.leaderName===null||typeof t.leaderName==='string'&&t.leaderName.length<=40)&&(t.leaderValue===null||Number.isSafeInteger(t.leaderValue)&&t.leaderValue>=0);
  if(day!==today||!Array.isArray(themes)||themes.length<1||themes.length>300||!themes.every(ok)||new Set(themes.map(t=>t.no)).size!==themes.length)return {status:'invalid'};
  await ensure();const t0=now(),st=[];
  for(let i=0;i<themes.length;i+=9){const part=themes.slice(i,i+9);
   st.push(db.prepare('INSERT OR REPLACE INTO krx_theme_v1 (day,no,name,rate,value,leader,leader_name,leader_value,members,saved_at) VALUES '+part.map(()=>'(?,?,?,?,?,?,?,?,?,?)').join(','))
    .bind(...part.flatMap(t=>[day,t.no,t.name,t.rate,t.value,t.leader,t.leaderName,t.leaderValue,t.members,t0])))}
  // 250일 넘은 테마 기록 정리.
  const cut=new Date(now()+9*3600000-365*86400000).toISOString().slice(0,10);st.push(db.prepare('DELETE FROM krx_theme_v1 WHERE day<?').bind(cut));
  await db.batch(st);return {status:'ok',saved:themes.length};
 }
 // 테마 추이: 최근 n일, 날짜별 거래대금 상위 테마(최대 30) 또는 특정 테마 하나.
 async function themes({days:n=20,no,top=30}={}){
  if(!Number.isSafeInteger(n)||n<1||n>KEEP_DAYS||!Number.isSafeInteger(top)||top<1||top>100||(no!==undefined&&(typeof no!=='string'||!/^[0-9A-Za-z_-]{1,20}$/.test(no))))return {status:'invalid'};
  await ensure();
  const d=await db.prepare('SELECT DISTINCT day FROM krx_theme_v1 ORDER BY day DESC LIMIT ?').bind(n).all();const list=(d?.results||[]).map(x=>x.day);
  if(!list.length)return {status:'ok',days:[],rows:[]};
  const r=no!==undefined?await db.prepare('SELECT * FROM krx_theme_v1 WHERE no=? AND day>=? ORDER BY day').bind(no,list.at(-1)).all()
   :await db.prepare('SELECT * FROM (SELECT *,ROW_NUMBER() OVER (PARTITION BY day ORDER BY value DESC) AS rk FROM krx_theme_v1 WHERE day>=?) WHERE rk<=? ORDER BY day,value DESC').bind(list.at(-1),top).all();
  return {status:'ok',days:list.reverse(),fields:['day','no','name','rate','value','leader','leaderName','leaderValue','members'],
   rows:(r?.results||[]).map(x=>[x.day,x.no,x.name,x.rate,x.value,x.leader,x.leader_name,x.leader_value,x.members])};
 }
 return Object.freeze({ingest,recompute,leaders,series,missing,days,hasDay,takeBackfill,saveThemes,themes,saveBars,savePreview,readPreview});
}

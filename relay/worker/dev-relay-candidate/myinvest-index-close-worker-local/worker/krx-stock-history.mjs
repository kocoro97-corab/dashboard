// KRX 전 종목 일봉 보관(최근 250영업일)과 주도주 지표 미리 계산. krx-stock-daily-read.mjs와 같은 D1을 쓴다.
// 무료 Worker는 요청당 처리 시간이 짧으므로 하루치가 들어올 때 지표를 한 번 계산해 두고,
// 화면 요청은 계산된 표(krx_stat_v1)만 읽는다. 시세 외 계좌 자료는 다루지 않는다.
const KEEP_DAYS=250,STAT_DAYS=60,SERIES_CODES_MAX=20,LIST_MAX=300,YEAR_GAP=5;
// 과거 채우기 하루 쓰기 한도(UTC 날짜 = KST 09:00 기준, D1 기록 행 수). D1 무료 쓰기는 하루 10만 행이고,
// 색인이 있는 표는 한 행에 2행으로 센다(표 1 + 색인 krx_bar_code_v1 1). 예전에는 막대 행 수만 세어(한도 4.8만)
// 실제로는 하루 약 10만 행을 써서 밤마다 쓰기 한도가 바닥나 알림 설정·공개 시세 저장본·ETF 저장이 다음 날 09시까지 실패했다.
// 다른 작업 몫(하루 약 4.5만 행): 장중 5분 기록 약 1만 + 지난 기록 정리 약 1만, 최신일 지표 재계산 약 2만, 공개 시세 저장본 약 5천.
// 2026-12-21 사용자 결정: 다른 저장이 저녁~다음 날 09시까지 실패해도 과거 채우기를 가장 빨리 끝낸다(한도를 넘긴 쓰기는 거절되므로
// 10만 행 안에서 채우기가 거의 다 쓰게 한다). 1년치(250일)가 다 차면 채우기가 멈추고 다른 저장도 정상으로 돌아온다.
const BACKFILL_ROW_CAP=90000,WRITES_PER_BAR=2,PERIOD_TOP_MAX=60;
const BAR_SOURCES=['Y','NH','N','D'],BAR_ITEMS_MAX=20,BAR_ROWS_MAX=2000,BAR_DAILY_CAP=12000,BAR_KEEP_DAYS=400,PREVIEW_MAX=9000;
const RUN_WRITE_GAP=1800000,LEAD_TOP=20,LEAD_KEEP=10,LEAD_STEADY=2,STAT_TRIES=2,STAT_RETRY_MS=3600000;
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
 'CREATE TABLE IF NOT EXISTS krx_run_v1 (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL, ok_at INTEGER)',
 'CREATE TABLE IF NOT EXISTS krx_name_v1 (code TEXT PRIMARY KEY, name TEXT NOT NULL, venue TEXT NOT NULL)',
 // 지표: 최신 영업일 기준. new20/new60 = 오늘 고가가 최근 20/60영업일 최고가, big = 등락률 10% 이상.
 // 조회처 일봉(Yahoo·NH·네이버·다음): 화면이 검증해 보낸 확정 종가. 같은 날은 먼저 들어온 값을 둔다. KRX 일봉(krx_bar_v1)이 있으면 그것이 우선.
 'CREATE TABLE IF NOT EXISTS daily_bar_v1 (code TEXT NOT NULL, day TEXT NOT NULL, open INTEGER, high INTEGER, low INTEGER, close INTEGER NOT NULL, value INTEGER, src TEXT NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY(code, day)) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS daily_bar_meter_v1 (day TEXT PRIMARY KEY, n INTEGER NOT NULL)',
 // 산업·테마 기간 분석 미리보기(화면이 만든 8KiB 이하 서명 묶음). 더 최근 것만 덮어쓴다.
 'CREATE TABLE IF NOT EXISTS sector_preview_v1 (key TEXT PRIMARY KEY, wire TEXT NOT NULL, received INTEGER NOT NULL, saved_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_stat2_v1 (code TEXT PRIMARY KEY, day TEXT NOT NULL, name TEXT, venue TEXT, close INTEGER NOT NULL, rate REAL, value INTEGER, high INTEGER, mcap INTEGER, ma5 REAL, ma20 REAL, ma60 REAL, ma120 REAL, c5 INTEGER, c20 INTEGER, c60 INTEGER, h20p INTEGER, h60p INTEGER, h250 INTEGER, l250 INTEGER, v20 REAL, v5 REAL, v5p REAL, upv20 INTEGER, dnv20 INTEGER, n INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_stat_meta_v1 (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
 // 기간별 주도주 상위 20(기본 기준)의 하루 기록. 전날과 견줘 새로 든·빠진 종목을 보여 줄 때만 쓴다(하루 3행, 10일 보관).
 'CREATE TABLE IF NOT EXISTS krx_lead_v1 (day TEXT NOT NULL, period TEXT NOT NULL, days INTEGER NOT NULL, rows TEXT NOT NULL, PRIMARY KEY(day, period)) WITHOUT ROWID',
 // 시가총액(최신 공개일): 기간 지표 계산이 종목마다 JSON 전체를 다시 훑지 않게 코드 기본키 표로 둔다(D1 읽기 한도 보호).
 'CREATE TABLE IF NOT EXISTS krx_mcap_v1 (code TEXT PRIMARY KEY, day TEXT NOT NULL, mcap INTEGER)',
 'CREATE TABLE IF NOT EXISTS krx_stat_v1 (code TEXT PRIMARY KEY, day TEXT NOT NULL, close INTEGER NOT NULL, rate REAL NOT NULL, value INTEGER NOT NULL, high20 INTEGER, high60 INTEGER, value20 INTEGER, days INTEGER NOT NULL, new20 INTEGER NOT NULL, new60 INTEGER NOT NULL, big INTEGER NOT NULL)'];

// 기간별 후보 SQL(화면 조회와 하루 기록이 같은 식을 쓴다). 값은 ?1~?8로만 묶는다.
function periodSql(P){
 const base=`FROM krx_stat2_v1 WHERE substr(code,6,1)='0' AND COALESCE(name,'') NOT LIKE '%스팩%' AND value>0 AND COALESCE(mcap,0)>=?1 AND COALESCE(v20,0)>=?2`;
 const cond={'5d':'n>=10 AND c5>0 AND close>ma5 AND v5>v5p AND close>=h20p*(1-?3)',
  '20d':'n>=61 AND c20>0 AND ma20>ma60 AND close>=h60p*(1-?3) AND upv20>dnv20',
  '60d':'n>=121 AND c60>0 AND ma20>ma60 AND ma60>ma120 AND close>=h250*?4 AND close>=l250*?5'}[P];
 const ret={'5d':'close*1.0/c5-1','20d':'close*1.0/c20-1','60d':'close*1.0/c60-1'}[P];
 // 상대강도: 같은 조건(보통주·시총·거래대금)의 전체 종목 안에서 기간 수익률 백분위와 평균(mret)을 함께 낸다.
 const past={'5d':'c5','20d':'c20','60d':'c60'}[P];
 return `SELECT * FROM (SELECT *,${ret} AS ret,CUME_DIST() OVER (ORDER BY ${ret}) AS pr,AVG(${ret}) OVER () AS mret ${base} AND ${past}>0) WHERE ${cond} AND (?7<>'60d' OR pr>1-?6-1e-9) ORDER BY ret DESC LIMIT ?8`;
}
// 기간별 지표 SQL. 읽기를 줄이려고 종목마다 순번(ROW_NUMBER)을 매기지 않고 날짜로 묶는다(순번을 매기면 60만 행 넘게 여러 번 다시 읽힌다).
// 거래일 목록의 k번째 날보다 뒤인 막대가 꼭 k개(모자라면 있는 만큼)이면 '날짜로 나눈 것'과 '순번으로 나눈 것'이 같다. 그런 종목만 fast로 넣고,
// 중간에 빠진 날이 있는 종목은 gaps가 예전 방식(순번)으로 따로 계산하므로 결과는 예전과 같다.
const STAT2_STEPS=Object.freeze([5,6,10,20,21,60,61,120]);
export function stat2Sql(){
 const insert=(inner,where)=>`INSERT INTO krx_stat2_v1 (code,day,name,venue,close,rate,value,high,mcap,ma5,ma20,ma60,ma120,c5,c20,c60,h20p,h60p,h250,l250,v20,v5,v5p,upv20,dnv20,n)
    SELECT a.code,?2,nm.name,nm.venue,a.close,a.rate,a.value,a.high,m.mcap,a.ma5,a.ma20,a.ma60,a.ma120,a.c5,a.c20,a.c60,a.h20p,a.h60p,a.h250,a.l250,a.v20,a.v5,a.v5p,a.upv20,a.dnv20,a.n FROM (${inner}) a
    LEFT JOIN krx_name_v1 nm ON nm.code=a.code
    LEFT JOIN krx_mcap_v1 m ON m.code=a.code
    WHERE ${where}`;
 // top(k): 최근 k개 안. nth(k): k번째. span(a,b): a번째부터 b번째까지.
 const cols=({one,top,nth,span})=>`code,MAX(CASE WHEN ${one} THEN day END) AS d1,MAX(CASE WHEN ${one} THEN close END) AS close,MAX(CASE WHEN ${one} THEN rate END) AS rate,MAX(CASE WHEN ${one} THEN value END) AS value,MAX(CASE WHEN ${one} THEN high END) AS high,
      AVG(CASE WHEN ${top(5)} THEN close END) AS ma5,AVG(CASE WHEN ${top(20)} THEN close END) AS ma20,AVG(CASE WHEN ${top(60)} THEN close END) AS ma60,AVG(CASE WHEN ${top(120)} THEN close END) AS ma120,
      MAX(CASE WHEN ${nth(6)} THEN close END) AS c5,MAX(CASE WHEN ${nth(21)} THEN close END) AS c20,MAX(CASE WHEN ${nth(61)} THEN close END) AS c60,
      MAX(CASE WHEN ${span(2,21)} THEN high END) AS h20p,MAX(CASE WHEN ${span(2,61)} THEN high END) AS h60p,MAX(high) AS h250,MIN(CASE WHEN low>0 THEN low END) AS l250,
      AVG(CASE WHEN ${span(2,21)} THEN value END) AS v20,AVG(CASE WHEN ${top(5)} THEN value END) AS v5,AVG(CASE WHEN ${span(6,10)} THEN value END) AS v5p,
      SUM(CASE WHEN ${top(20)} AND rate>0 THEN value ELSE 0 END) AS upv20,SUM(CASE WHEN ${top(20)} AND rate<0 THEN value ELSE 0 END) AS dnv20,COUNT(*) AS n`;
 const d=k=>'?'+(3+STAT2_STEPS.indexOf(k)),top=k=>'day>='+d(k),before=k=>k===2?'day<?2':'day<'+d(k-1);
 const byDay={one:'day=?2',top,nth:k=>`${top(k)} AND ${before(k)}`,span:(a,b)=>`${top(b)} AND ${before(a)}`};
 const byRank={one:'rn=1',top:k=>'rn<='+k,nth:k=>'rn='+k,span:(a,b)=>`rn BETWEEN ${a} AND ${b}`};
 return {
  fast:insert(`SELECT ${cols(byDay)},${STAT2_STEPS.map(k=>`SUM(${top(k)})=MIN(COUNT(*),${k})`).join(' AND ')} AS even FROM krx_bar_v1 WHERE day>=?1 AND day<=?2 GROUP BY +code`,'a.d1=?2 AND a.even'),
  gaps:insert(`SELECT ${cols(byRank)} FROM (SELECT code,day,high,low,close,rate,value,ROW_NUMBER() OVER (PARTITION BY code ORDER BY day DESC) AS rn FROM krx_bar_v1 INDEXED BY krx_bar_code_v1
     WHERE code IN (SELECT b.code FROM krx_bar_v1 b WHERE b.day=?2 AND NOT EXISTS (SELECT 1 FROM krx_stat2_v1 x WHERE x.code=b.code)) AND day>=?1 AND day<=?2) GROUP BY code`,'a.d1=?2')};
}
const PERIOD_DEFAULT=Object.freeze({minCap:1e11,minValue:5e9,near:0.03,hiPct:0.85,loPct:1.3,rsPct:0.2});
// 같은 기준일·같은 조건의 목록은 Worker 메모리에 10분 재사용한다(일봉 지표는 하루 1~2번만 바뀜, D1 읽기 한도 보호).
const MEMO=new Map(),MEMO_MS=600000,MEMO_MAX=40;
function memo(key,at,make){
 const hit=MEMO.get(key);if(hit&&at-hit.at<MEMO_MS)return hit.value;
 return make().then(v=>{if(v?.status==='ok'){if(MEMO.size>=MEMO_MAX)MEMO.delete(MEMO.keys().next().value);MEMO.set(key,{at,value:v})}return v});
}
export function clearHistoryMemo(){MEMO.clear()}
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
  await recompute2();
  return {status:'ok',day:latest};
 }
 // 기간별 주도주 지표(최근 250영업일): 이동평균·기간 수익률·이전 고점·52주 고저·거래대금 흐름·시가총액.
 // D1 안에서 한 번에 계산하고(거래일마다 한 번), 화면 요청은 이 표만 읽는다. 문장은 stat2Sql에 있다.
 async function recompute2(){
  const list=await days(KEEP_DAYS);if(!list.length)return {status:'empty'};
  const latest=list[0],from=list[list.length-1],S=stat2Sql(),at=STAT2_STEPS.map(k=>list[k-1]||from);
  await db.batch([db.prepare(`INSERT INTO krx_mcap_v1 (code,day,mcap) SELECT json_extract(j.value,'$[0]'),d.day,json_extract(j.value,'$[11]') FROM krx_stock_daily_v1 d, json_each(d.rows) j WHERE d.day=?1 AND d.venue IN ('KOSPI','KOSDAQ') AND json_extract(j.value,'$[0]') IS NOT NULL
    ON CONFLICT(code) DO UPDATE SET day=excluded.day,mcap=excluded.mcap WHERE krx_mcap_v1.day<excluded.day`).bind(latest),
   db.prepare('DELETE FROM krx_stat2_v1'),
   db.prepare(S.fast).bind(from,latest,...at),
   db.prepare(S.gaps).bind(from,latest),
   db.prepare("INSERT INTO krx_stat_meta_v1 (key,value) VALUES ('stat2',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({day:latest,days:list.length}))]);
  MEMO.clear();
  await saveLead(latest,list.length);
  return {status:'ok',day:latest,days:list.length};
 }
 // 지표가 보관한 일봉보다 뒤처졌으면 다시 계산한다. 무거운 계산이므로
 // ① 먼저 시도 기록을 적는다: 하루 쓰기 한도에 막혔으면 여기서 멈춰 큰 읽기를 하지 않는다(다음 한도가 열리는 09:00 KST 뒤에 다시).
 // ② 실패해도 1시간을 쉬고, 같은 날(UTC, 09:00 KST에 바뀜) 두 번까지만 한다.
 // force: 새 일봉을 막 넣은 때(늘 계산). newDayOnly: 장중에는 새 거래일이 빠진 때만.
 async function refreshStats({force=false,newDayOnly=false}={}){
  const [latest]=await days(1);if(!latest)return {status:'empty'};
  const meta=await stat2Meta(),newDay=!meta||meta.day!==latest;
  if(!force&&!newDay&&newDayOnly)return {status:'fresh'};
  const count=(await days(KEEP_DAYS)).length;if(!force&&!newDay&&meta.days>=count)return {status:'fresh'};
  const at=now(),key=latest+'|'+count+'|'+new Date(at).toISOString().slice(0,10)+'|',last=await runGet('stat2'),n=last?.v?.startsWith(key)?Number(last.v.slice(key.length))||0:0;
  if(!force&&n&&(n>=STAT_TRIES||at-last.at<STAT_RETRY_MS))return {status:'resting'};
  await runSet('stat2',key+(n+1),at);
  return force||newDay?recompute():recompute2();
 }
 // 오늘 자 기간별 상위 목록 남기기. 실패해도 지표 계산은 그대로 둔다(다음 계산 때 다시 남긴다).
 async function saveLead(day,count){
  // 조회 횟수를 아끼려고 D1 안에서 고르고 바로 적는다(4문장 한 묶음).
  const D=PERIOD_DEFAULT;
  try{
   await db.batch([...['5d','20d','60d'].map(p=>db.prepare(`INSERT OR REPLACE INTO krx_lead_v1 (day,period,days,rows) SELECT ?9,?7,?10,json_group_array(json_array(code,substr(COALESCE(name,''),1,30))) FROM (${periodSql(p)})`)
     .bind(D.minCap,D.minValue,D.near,D.hiPct,D.loPct,D.rsPct,p,LEAD_TOP,day,count)),
    db.prepare('DELETE FROM krx_lead_v1 WHERE day<(SELECT MIN(day) FROM (SELECT DISTINCT day FROM krx_lead_v1 ORDER BY day DESC LIMIT ?))').bind(LEAD_KEEP)]);
  }catch{}
 }
 // 가장 최근 하루와 그 앞 기록의 차이. 앞 기록이 없으면 prev:null.
 // steady=false: 두 날의 보관 일수가 크게 달라(과거 자료를 채우는 중) 시장 변화가 아닌 이유로도 바뀔 수 있음.
 async function leaderChange(){
  await ensure();
  const r=await db.prepare('SELECT day,period,days,rows FROM krx_lead_v1 WHERE day IN (SELECT DISTINCT day FROM krx_lead_v1 ORDER BY day DESC LIMIT 2) ORDER BY day DESC').all();
  const all=(r?.results||[]).map(x=>{let rows=[];try{rows=JSON.parse(x.rows)}catch{}return {...x,rows:Array.isArray(rows)?rows:[]}}),day=all[0]?.day||null;
  const items=['5d','20d','60d'].flatMap(p=>{
   const now=all.find(x=>x.period===p&&x.day===day),old=all.find(x=>x.period===p&&x.day!==day);if(!now)return [];
   const a=new Set(now.rows.map(x=>x[0])),b=new Set((old?.rows||[]).map(x=>x[0]));
   return [{period:p,prev:old?.day||null,count:now.rows.length,steady:!!old&&Math.abs(now.days-old.days)<=LEAD_STEADY,in:old?now.rows.filter(x=>!b.has(x[0])):[],out:old?old.rows.filter(x=>!a.has(x[0])):[]}];
  });
  return {status:'ok',day,items};
 }
 async function stat2Meta(){await ensure();try{const r=await db.prepare("SELECT value FROM krx_stat_meta_v1 WHERE key='stat2'").first();return r?.value?JSON.parse(r.value):null}catch{return null}}
 // 과거 채우기 진행 상황(화면 표시용).
 async function backfillStatus(){
  await ensure();const all=await days(KEEP_DAYS);
  const m=await db.prepare('SELECT n FROM krx_hist_meter_v1 WHERE day=?').bind(new Date(now()).toISOString().slice(0,10)).first();
  return {status:'ok',storedDays:all.length,keepDays:KEEP_DAYS,latest:all[0]||null,oldest:all.at(-1)||null,todayRows:Number(m?.n)||0,rowCap:BACKFILL_ROW_CAP,rowUnit:'d1-writes',stat:await stat2Meta()};
 }
 // 기간별 후보(5d·20d·60d). 기준 숫자는 화면에서 바꾸되 범위를 검사하고 SQL에는 값만 묶는다.
 // 공통: 보통주만(코드 끝자리 0), 스팩 제외, 거래 없는 종목(거래정지) 제외, 시총·20일 평균 거래대금 하한.
 async function period(o={}){
  const P=o.period,num=(v,lo,hi,d)=>v===undefined?d:(typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi?v:NaN);
  const D=PERIOD_DEFAULT,minCap=num(o.minCap,0,1e15,D.minCap),minValue=num(o.minValue,0,1e14,D.minValue),near=num(o.near,0,0.5,D.near),hiPct=num(o.hiPct,0.5,1,D.hiPct),loPct=num(o.loPct,1,5,D.loPct),rsPct=num(o.rsPct,0.01,1,D.rsPct),top=num(o.top,1,PERIOD_TOP_MAX,30);
  if(!['5d','20d','60d'].includes(P)||[minCap,minValue,near,hiPct,loPct,rsPct,top].some(Number.isNaN)||!Number.isInteger(top))return {status:'invalid'};
  await ensure();
  const m0=await stat2Meta();
  return memo('p|'+(m0?.day||'')+'|'+(m0?.days||0)+'|'+[P,minCap,minValue,near,hiPct,loPct,rsPct,top].join(','),now(),async()=>{
  const r=await db.prepare(periodSql(P))
   .bind(minCap,minValue,near,hiPct,loPct,rsPct,P,top).all();
  const rows=r?.results||[];const meta=await stat2Meta();
  const F=['code','name','venue','close','rate','value','mcap','ret','mret','pr','ma5','ma20','ma60','ma120','h20p','h60p','h250','l250','v20','v5','v5p','upv20','dnv20','n'];
  return {status:rows.length||meta?'ok':'empty',day:meta?.day||null,days:meta?.days||0,fields:F,rows:rows.map(x=>F.map(k=>x[k]??null))};
  });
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
  // 지표 계산이 실패해도 일봉은 저장된 것이다. 다시 하기는 예약 실행의 refreshStats가 쉬어 가며 맡는다.
  if(refresh&&day===latest)try{await refreshStats({force:true})}catch{return {status:'ok',day,count,fresh,stat:'failed'}}
  return {status:'ok',day,count,fresh};
 }
 async function hasDay(day){return isDay(day)&&has(day)}
 // 과거 채우기 하루 한도(UTC 날짜 기준, D1 쓰기 한도 10만 행 보호): 하루치 약 5,400행 × 10일.
 // 행 수 기준: 오늘(UTC) 채운 행이 한도 미만이면 하루치를 더 받는다. 받은 뒤 chargeBackfill로 실제 행 수를 더한다.
 async function takeBackfill(cap=BACKFILL_ROW_CAP){await ensure();const r=await db.prepare('SELECT n FROM krx_hist_meter_v1 WHERE day=?').bind(new Date(now()).toISOString().slice(0,10)).first();return (Number(r?.n)||0)<cap}
 async function chargeBackfill(rows){if(!Number.isSafeInteger(rows)||rows<0)return;await db.prepare('INSERT INTO krx_hist_meter_v1 (day,n) VALUES (?,?) ON CONFLICT(day) DO UPDATE SET n=n+excluded.n').bind(new Date(now()).toISOString().slice(0,10),rows*WRITES_PER_BAR).run()}
 // 예약 실행 기록(진단 화면 '서버 자동 수집' 표시용). 상태가 바뀌었거나 30분이 지났을 때만 쓴다(하루 수십 행).
 async function runGet(k){await ensure();return await db.prepare('SELECT k,v,at,ok_at FROM krx_run_v1 WHERE k=?').bind(k).first()}
 async function runSet(k,v,at,ok=false){
  if(typeof k!=='string'||typeof v!=='string'||v.length>400||!Number.isSafeInteger(at))return;
  await ensure();
  await db.prepare(`INSERT INTO krx_run_v1 (k,v,at,ok_at) VALUES (?1,?2,?3,?4) ON CONFLICT(k) DO UPDATE SET v=excluded.v,at=excluded.at,ok_at=COALESCE(excluded.ok_at,krx_run_v1.ok_at)
   WHERE excluded.v<>krx_run_v1.v OR excluded.at-krx_run_v1.at>=?5 OR (excluded.ok_at IS NOT NULL AND krx_run_v1.ok_at IS NULL)`).bind(k,v,at,ok?at:null,k==='pending'||k==='stat2'?0:RUN_WRITE_GAP).run();
 }
 async function runs(){await ensure();const r=await db.prepare('SELECT k,v,at,ok_at FROM krx_run_v1').all();return r?.results||[]}
 // 주도주 후보 목록: 거래대금·신고가·장대양봉 조건으로 계산된 표만 읽는다. 먼저 순위로 자른 뒤 이름·최고가를 붙여 읽는 행을 줄인다.
 // new52: 보관한 일봉(최대 250영업일) 전체의 최고가를 그날 고가가 만들었는지. 보관한 날이 60일 이하이거나, 일봉이 YEAR_GAP일 넘게 모자란 종목(새로 상장 등)은 null(판정 안 함).
 async function leaders({minValue=100000000000,filter='all',top=100}={}){
  if(!Number.isSafeInteger(minValue)||minValue<0||!['all','new20','new60','big'].includes(filter)||!Number.isSafeInteger(top)||top<1||top>LIST_MAX)return {status:'invalid'};
  await ensure();
  const d0=(await days(1))[0]||'';
  return memo('l|'+d0+'|'+minValue+'|'+filter+'|'+top,now(),async()=>{
  const where=filter==='all'?'':` AND s.${filter}=1`;
  const r=await db.prepare(`SELECT s.code,n.name,n.venue,s.day,s.close,s.rate,s.value,s.high20,s.high60,s.value20,s.days,s.new20,s.new60,s.big,y.high AS yhigh,y.h250,y.n AS n250
   FROM (SELECT * FROM krx_stat_v1 s WHERE s.value>=?${where} ORDER BY s.value DESC LIMIT ?) s LEFT JOIN krx_name_v1 n ON n.code=s.code LEFT JOIN krx_stat2_v1 y ON y.code=s.code AND y.day=s.day ORDER BY s.value DESC`).bind(minValue,top).all();
  const rows=r?.results||[];const all=await days(KEEP_DAYS);
  return {status:'ok',day:rows[0]?.day||all[0]||null,storedDays:all.length,fields:['code','name','venue','close','rate','value','high20','high60','value20','days','new20','new60','big','h250','n250','new52'],
   rows:rows.map(x=>[x.code,x.name||'',x.venue||'',x.close,x.rate,x.value,x.high20,x.high60,x.value20,x.days,!!x.new20,!!x.new60,!!x.big,x.h250??null,x.n250??null,all.length>STAT_DAYS&&x.h250>0&&x.n250>=all.length-YEAR_GAP?x.yhigh>=x.h250:null])};
  });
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
 return Object.freeze({ingest,recompute,recompute2,refreshStats,stat2Meta,backfillStatus,period,leaderChange,leaders,series,missing,days,hasDay,takeBackfill,chargeBackfill,runGet,runSet,runs,saveThemes,themes,saveBars,savePreview,readPreview});
}

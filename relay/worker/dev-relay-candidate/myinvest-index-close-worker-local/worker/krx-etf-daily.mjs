// KRX ETF 일별매매정보 (etp/etf_bydd_trd): 종가·NAV·순자산·거래대금.
// 하루치 전체를 D1 한 줄로 보관하고(쓰기 1행/일), 화면은 저장본만 읽는다.
// 키가 이 API에 이용신청되지 않았으면(401·403) 6시간 동안 다시 묻지 않는다.
// 보관 250영업일(52주 고저·60일 비교용). 하루치 약 85KB, 250일 약 21MB.
// 휴장일: 주식 일별이 이미 휴장('NONE')으로 확정한 날은 KRX를 부르지 않고 빈 날(count 0)로 남긴다.
// 2026-12-16~21: 10-09(한글날) ETF 응답이 계속 실패해 그 날에서 멈춰 50일에 머물렀다.
// 같은 날이 서로 다른 1시간마다 FAIL_SKIP번 실패하면(최신 후보일 제외) 받지 못한 날(count -1)로 표시하고 더 앞 날로 넘어간다.
const ORIGIN='https://data-dbg.krx.co.kr',PATH='/svc/apis/etp/etf_bydd_trd';
const MAX_BODY=3*1024*1024,MAX_ROWS=3000,MIN_ROWS=100,CALL_CAP=24,KEEP=250,DENY_MS=6*3600000,FAIL_SKIP=6;
const KST=9*3600000,DAY=86400000;
const PERIOD_DAYS={'1d':1,'5d':5,'20d':20,'60d':60};
const BENCH='069500';
// KRX가 하루치 순자산을 통째로 0으로 준 날이 있다(2026-12-18, 12-24). 그런 날은 0이 아니라 '모름'으로 보고 앞 영업일 값을 쓴다.
const NET_LOOKBACK=5;
const netMissing=rows=>rows.length>0&&rows.filter(r=>!(r[6]>0)).length>rows.length/2;
const isDay=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const kstDay=t=>new Date(t+KST).toISOString().slice(0,10);
const weekday=s=>{const d=new Date(s+'T00:00:00Z').getUTCDay();return d>0&&d<6};
const prevDay=s=>new Date(Date.parse(s+'T00:00:00Z')-DAY).toISOString().slice(0,10);
const nextDay=s=>new Date(Date.parse(s+'T00:00:00Z')+DAY).toISOString().slice(0,10);
// 빈 응답을 휴장일로 확정하는 시각: 다음 영업일 10:00 KST(주말에 금요일이 빈 채로 나오면 아직 기다린다).
function confirmEmptyAt(day){let n=nextDay(day);while(!weekday(n))n=nextDay(n);return Date.parse(n+'T10:00:00+09:00')}
// 아직 안 나온 최신 후보일은 2시간마다만 다시 묻고, 그 사이에는 더 앞 날을 채운다.
const PENDING_MS=2*3600000,FAIL_GAP=3600000,RETRY_SKIPPED_MS=7*86400000;
const int=s=>{if(typeof s!=='string')return null;const t=s.replaceAll(',','');if(!/^-?\d{1,16}$/.test(t))return null;const n=Number(t);return Number.isSafeInteger(n)?n:null};
const dec=s=>{if(typeof s!=='string')return null;const t=s.replaceAll(',','');if(!/^-?\d{1,9}(?:\.\d{1,4})?$/.test(t))return null;const n=Number(t);return Number.isFinite(n)?n:null};

// 레버리지·인버스는 이름으로 구분한다(KRX 일별 자료에 따로 표시가 없다).
export function etfKind(name){
 const s=String(name||'');
 if(/인버스|inverse/i.test(s))return /2X|레버리지/i.test(s)?'inv2':'inv';
 if(/레버리지|2X|leverage/i.test(s))return 'lev';
 return '';
}

// 압축 행: [code,name,close,rate,nav,value,netAsset]
export function compactEtfRows(payload,basDd){
 const input=payload?.OutBlock_1;
 if(!Array.isArray(input)||input.length>MAX_ROWS)return null;
 if(!input.length)return [];
 const out=[],seen=new Set();let bad=0;
 for(const r of input){
  const code=typeof r?.ISU_CD==='string'?r.ISU_CD.trim():'',name=typeof r?.ISU_NM==='string'?r.ISU_NM.trim().slice(0,50):'';
  const close=int(r?.TDD_CLSPRC),rate=dec(r?.FLUC_RT),nav=dec(r?.NAV),val=int(r?.ACC_TRDVAL),net=int(r?.INVSTASST_NETASST_TOTAMT);
  if(r?.BAS_DD!==basDd||!/^[0-9][0-9A-Z]{5}$/.test(code)||!name||seen.has(code)||close===null||close<=0||rate===null||
   nav===null||nav<0||val===null||val<0||net===null||net<0){bad++;continue}
  seen.add(code);out.push([code,name,close,rate,nav,val,net]);
 }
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

const SCHEMA=['CREATE TABLE IF NOT EXISTS krx_etf_daily_v1 (day TEXT PRIMARY KEY, rows TEXT NOT NULL, count INTEGER NOT NULL, stored_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_etf_meter_v1 (day TEXT PRIMARY KEY, calls INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS krx_etf_state_v1 (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL)'];

export function createKrxEtfDaily({db,fetchImpl=globalThis.fetch,now=Date.now,timeoutMs=10000}={}){
 if(typeof db?.prepare!=='function')throw TypeError('KRX_ETF_CONFIG');
 let ready=null;
 const ensure=()=>ready??=db.batch(SCHEMA.map(s=>db.prepare(s))).catch(e=>{ready=null;throw e});
 async function days(){await ensure();const r=await db.prepare('SELECT day,count FROM krx_etf_daily_v1 ORDER BY day DESC LIMIT ?').bind(KEEP+10).all();return r?.results||[]}
 async function state(){await ensure();return await db.prepare("SELECT v,at FROM krx_etf_state_v1 WHERE k='key'").first()}
 async function setState(v){await db.prepare("INSERT INTO krx_etf_state_v1 (k,v,at) VALUES ('key',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,at=excluded.at").bind(v,now()).run()}
 async function meter(){
  // 상한에 닿은 뒤에는 쓰지 않는다(조건이 거짓이면 행이 돌아오지 않는다).
  const r=await db.prepare('INSERT INTO krx_etf_meter_v1 (day,calls) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls<? RETURNING calls').bind(kstDay(now()),CALL_CAP).first();
  return Number.isSafeInteger(r?.calls)&&r.calls<=CALL_CAP;
 }
 async function fetchDay(day,key){
  const url=new URL(PATH,ORIGIN),basDd=day.replaceAll('-','');url.searchParams.set('basDd',basDd);
  let response;
  try{
   response=await fetchImpl(url,{method:'GET',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(timeoutMs),headers:{AUTH_KEY:key,Accept:'application/json'}});
   if(response.status===401||response.status===403)return {status:'key-denied'};
   if(response.status===429)return {status:'rate-limited'};
   if(response.status!==200||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??''))return {status:'upstream'};
   const rows=compactEtfRows(await readBody(response),basDd);
   return rows===null?{status:'invalid'}:{status:'ok',rows};
  }catch{return {status:'upstream'}}
  finally{if(response?.body&&!response.bodyUsed)void response.body.cancel().catch(()=>{})}
 }
 async function stockHoliday(day){try{return !!await db.prepare("SELECT 1 AS ok FROM krx_stock_daily_v1 WHERE day=? AND venue='NONE'").bind(day).first()}catch{return false}}
 // 실패는 1시간에 한 번만 센다: KRX가 잠깐 멈춘 동안 여러 날이 한꺼번에 '받지 못한 날'이 되지 않도록.
 async function failed(day){
  const r=await db.prepare("INSERT INTO krx_etf_state_v1 (k,v,at) VALUES (?,'1',?) ON CONFLICT(k) DO UPDATE SET v=CAST(CAST(v AS INTEGER)+1 AS TEXT),at=excluded.at WHERE excluded.at-at>=? RETURNING v").bind('fail:'+day,now(),FAIL_GAP).first();
  return Number(r?.v)||0;
 }
 const setPending=day=>db.prepare("INSERT INTO krx_etf_state_v1 (k,v,at) VALUES ('pending',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,at=excluded.at").bind(day,now()).run();
 // 예약 실행이 한 번에 하루치만 채운다. latest = 공개된 최신 영업일 후보.
 async function backfillOne(key,latest){
  if(typeof key!=='string'||!/^[!-~]{1,256}$/.test(key)||!isDay(latest))return {status:'held'};
  const st=await state();
  if(st?.v==='denied'&&now()-st.at<DENY_MS)return {status:'key-denied'};
  // 받지 못한 날(count -1)은 7일 뒤 한 번 더 시도한다(KRX가 며칠 멈춘 동안 실제 거래일이 영구히 빠지지 않도록).
  await db.prepare('DELETE FROM krx_etf_daily_v1 WHERE count<0 AND stored_at<?').bind(now()-RETRY_SKIPPED_MS).run();
  const have=new Set((await days()).map(r=>r.day));
  const pend=await db.prepare("SELECT v,at FROM krx_etf_state_v1 WHERE k='pending'").first();
  const waiting=pend?.v===latest&&now()-pend.at<PENDING_MS;
  // 방금(1시간 안) 실패한 날은 건너뛰고 앞 날을 먼저 채운다(실패한 날 하나가 하루 호출을 다 쓰지 않도록).
  const recent=new Set(((await db.prepare("SELECT k FROM krx_etf_state_v1 WHERE k LIKE 'fail:%' AND at>?").bind(now()-FAIL_GAP).all())?.results||[]).map(r=>r.k.slice(5)));
  let day=latest,n=0;
  // 최근 KEEP 영업일 안에서 비어 있는 가장 최근 날(휴장일은 count 0 줄로 남아 건너뛴다).
  while(n<KEEP){
   if(!weekday(day)){day=prevDay(day);continue}
   if(!have.has(day)&&!(waiting&&day===latest)&&!(day!==latest&&recent.has(day)))break;
   n++;day=prevDay(day);
  }
  if(n>=KEEP)return {status:'complete'};
  const put=async(count,rows='[]')=>{await db.prepare('INSERT OR IGNORE INTO krx_etf_daily_v1 (day,rows,count,stored_at) VALUES (?,?,?,?)').bind(day,rows,count,now()).run();
   if(count>=0)await db.prepare('DELETE FROM krx_etf_state_v1 WHERE k=?').bind('fail:'+day).run()};
  if(day!==latest&&await stockHoliday(day)){await put(0);return {status:'holiday',day}}
  if(!await meter())return {status:'budget'};
  const r=await fetchDay(day,key);
  if(r.status==='key-denied'){await setState('denied');return r}
  if(r.status!=='ok'){
   // 최신일이 실패하면 2시간 동안 앞 날을 먼저 채운다(최신일 하나에 하루 호출을 다 쓰지 않도록).
   if(day===latest){await setPending(day);return {...r,day}}
   if(r.status!=='rate-limited'&&await failed(day)>=FAIL_SKIP){await put(-1);return {...r,status:'skipped',reason:r.status,day}}
   return {...r,day};
  }
  if(st?.v!=='ok')await setState('ok');
  if(!r.rows.length){
   // 다음 영업일 10시 전이면 아직 안 나온 것일 수 있어 기록하지 않는다. 그 뒤에도 비어 있으면 휴장일로 기록.
   if(now()<confirmEmptyAt(day)){
    if(day===latest)await setPending(day);
    return {status:'empty',day};
   }
  }else if(r.rows.length<MIN_ROWS)return {status:'invalid',day};
  await put(r.rows.length,JSON.stringify(r.rows));
  // 오래된 날은 지운다(보관 KEEP+10일).
  await db.prepare('DELETE FROM krx_etf_daily_v1 WHERE day NOT IN (SELECT day FROM krx_etf_daily_v1 ORDER BY day DESC LIMIT ?)').bind(KEEP+10).run();
  return {status:'backfill',day,count:r.rows.length};
 }
 async function rowsOf(day){
  const r=await db.prepare('SELECT rows FROM krx_etf_daily_v1 WHERE day=?').bind(day).first();
  try{const v=JSON.parse(r?.rows||'[]');return Array.isArray(v)?v:[]}catch{return []}
 }
 // 기간 순위: 기간 수익률·거래대금·KODEX 200 대비 초과수익·순자산 증가. 순자산·괴리율로 거른다.
 async function top({period='5d',minNet=5e10,maxGap=1,top=30,sort='ret'}={}){
  if(!(period in PERIOD_DAYS)||!Number.isFinite(minNet)||minNet<0||minNet>1e14||!Number.isFinite(maxGap)||maxGap<0||maxGap>20||
   !Number.isSafeInteger(top)||top<1||top>60||!['ret','value','excess','netGrowth'].includes(sort))return {status:'invalid'};
  const st=await state();
  const list=(await days()).filter(r=>r.count>0).map(r=>r.day);
  if(!list.length)return {status:'empty',key:st?.v==='denied'?'denied':'unknown'};
  const span=PERIOD_DAYS[period],day=list[0],base=list[Math.min(span,list.length-1)];
  const seen=new Map(),rowsAt=async d=>{if(!seen.has(d))seen.set(d,await rowsOf(d));return seen.get(d)};
  const now_=await rowsAt(day),then=span<list.length?new Map((await rowsAt(base)).map(r=>[r[0],r])):null;
  // 순자산이 온 가장 가까운 날(그날 → 앞으로 최대 5영업일). 못 찾으면 null.
  const netsFrom=async at=>{for(let i=at;i<Math.min(list.length,at+NET_LOOKBACK+1);i++){const rows=await rowsAt(list[i]);if(rows.length&&!netMissing(rows))return {at:i,day:list[i],map:new Map(rows.map(r=>[r[0],r[6]]))}}return null};
  const nets=await netsFrom(0),netsThen=then?await netsFrom(span):null,grows=!!nets&&!!netsThen&&nets.at<netsThen.at;
  const ret=(r)=>{if(span===1)return r[3];const b=then?.get(r[0]);return b&&b[2]>0?(r[2]/b[2]-1)*100:null};
  const bench=now_.find(r=>r[0]===BENCH),bRet=bench?ret(bench):null;
  const rows=[];
  for(const r of now_){
   const [code,name,close,rate,nav,value]=r,net=nets?.map.get(code)||null,gap=nav>0?(close/nav-1)*100:null;
   if((net??0)<minNet||gap===null||Math.abs(gap)>maxGap||value<=0)continue;
   const p=ret(r),before=grows?netsThen.map.get(code):null;
   rows.push({code,name,kind:etfKind(name),close,rate,nav,gap:+gap.toFixed(2),value,net,ret:p===null?null:+p.toFixed(2),
    excess:p===null||bRet===null?null:+(p-bRet).toFixed(2),netGrowth:net&&before>0?+((net/before-1)*100).toFixed(2):null});
  }
  const k=sort;rows.sort((a,b)=>(b[k]??-1e18)-(a[k]??-1e18));
  return {status:'ok',day,base:span<list.length?base:null,netDay:nets?.day??null,netBase:grows?netsThen.day:null,days:list.length,bench:bRet===null?null:+bRet.toFixed(2),rows:rows.slice(0,top)};
 }
 async function status(){const st=await state(),list=await days(),got=list.filter(r=>r.count>0);
  return {status:'ok',days:got.length,keepDays:KEEP,latest:got[0]?.day||null,oldest:got.at(-1)?.day||null,skipped:list.filter(r=>r.count<0).map(r=>r.day),key:st?.v||'unknown',keyAt:st?.at||null}}
 return {backfillOne,top,status,days};
}

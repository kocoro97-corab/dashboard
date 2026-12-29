// 미국 시장주도 TOP20 재료: Yahoo 무료 '미리 만든 목록'(거래 활발 상위·상승 상위)을 받아 필요한 칸만 남긴다.
// - 키 없음. 공식 API가 아니어서 막히거나 형식이 바뀔 수 있다 → 형식 검사에 걸리면 저장본(최대 STALE_MS)으로, 그것도 없으면 실패 사유만 알린다.
// - 호출 줄이기: 결과는 중계 문지기(Durable Object) 저장소 한 칸에 둔다. 미국 정규장에는 FRESH_OPEN, 그 밖에는 FRESH_CLOSED 동안 다시 받지 않는다.
//   동시에 여러 요청이 와도 한 번만 받는다(claim 잠금). D1은 쓰지 않는다(일봉 채우기 쓰기 한도와 분리).
// - 예비 원천: Yahoo 두 목록이 모두 실패하면 네이버 해외 순위(시가총액 상위·상승 상위, NASDAQ·NYSE)를 받는다. 두 원천의 행은 섞지 않고 저장본에 원천(src)을 남긴다.
//   네이버 주소·형식은 공식 문서가 없어 실제 응답으로 확인되지 않았다 → 검사에 걸리면 행을 버리고 기존처럼 저장본으로 돌아간다.
export const US_TOP=Object.freeze({LISTS:Object.freeze(['most_actives','day_gainers']),COUNT:50,FRESH_OPEN:5*60000,FRESH_CLOSED:60*60000,STALE_MS:36*3600000,LOCK_MS:25000,FAIL_BACKOFF_MS:10*60000,BYTES_MAX:3*1024*1024,KEY:'us-top-v1',ROWS_MAX:120});
export const usTopUrl=list=>'https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?formatted=false&scrIds='+list+'&count='+US_TOP.COUNT+'&lang=en-US&region=US';
export const US_TOP_NAVER=Object.freeze(['NASDAQ/marketValue','NYSE/marketValue','NASDAQ/up','NYSE/up']);
export const usTopNaverUrl=list=>'https://api.stock.naver.com/stock/exchange/'+list+'?page=1&pageSize=30';
const SYMBOL=/^[A-Z][A-Z0-9.\-]{0,9}$/,fin=v=>typeof v==='number'&&Number.isFinite(v);
const clean=(s,max=60)=>typeof s==='string'?s.replace(/[\u0000-\u001f<>]/g,' ').trim().slice(0,max):'';
// NYSE 휴장일과 조기 폐장일(13시). 화면의 js/calendar-market-holidays.js와 같은 값이며 시험이 두 목록을 견준다. 2029년부터는 평일을 모두 여는 날로 본다.
const US_CLOSED=new Set(['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
 '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24',
 '2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19','2028-07-04','2028-09-04','2028-11-23','2028-12-25']);
const US_EARLY=new Set(['2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24']);
// 뉴욕 시각으로 정규장(09:30~16:00, 조기 폐장일은 13:00) 여부.
export function usSession(now=Date.now()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 const m=Number(parts.hour)*60+Number(parts.minute),wd=parts.weekday,day=parts.year+'-'+parts.month+'-'+parts.day,close=US_EARLY.has(day)?780:960;
 if(wd==='Sat'||wd==='Sun'||US_CLOSED.has(day))return 'closed';
 return m>=570&&m<close?'open':m>=240&&m<570?'pre':m>=close&&m<close+240?'post':'closed';
}
// 뉴욕 날짜와 오늘 정규장 마감 뒤 지난 분(장이 없는 날이거나 아직 마감 전이면 null).
export function usAfterClose(now=Date.now()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const day=p.year+'-'+p.month+'-'+p.day,m=Number(p.hour)*60+Number(p.minute)-(US_EARLY.has(day)?780:960);
 return {day,after:usTradingDay(day)&&m>=0?m:null};
}
export function usTradingDay(day){const w=new Date(day+'T00:00:00Z').getUTCDay();return w>0&&w<6&&!US_CLOSED.has(day)}
// day 뒤로 n번째까지의 거래일.
export function usNextDays(day,n){const out=[];for(let d=Date.parse(day+'T00:00:00Z')+86400000;out.length<n;d+=86400000){const x=new Date(d).toISOString().slice(0,10);if(usTradingDay(x))out.push(x)}return out}
// Yahoo 응답 → 작은 행 목록. 형식이 다르면 null(저장본으로 돌아가게).
export function slimScreener(text){
 let j;try{j=JSON.parse(text)}catch{return null}
 const quotes=j?.finance?.result?.[0]?.quotes;
 if(!Array.isArray(quotes))return null;
 const rows=[];
 for(const q of quotes){
  if(!q||typeof q!=='object'||!SYMBOL.test(q.symbol||'')||!['EQUITY','ETF'].includes(q.quoteType))continue;
  const p=q.regularMarketPrice,c=q.regularMarketChangePercent,v=q.regularMarketVolume;
  if(!fin(p)||p<=0||!fin(c)||Math.abs(c)>1000||!fin(v)||v<0)continue;
  rows.push({s:q.symbol,n:clean(q.shortName||q.longName||q.displayName)||q.symbol,p,c:Math.round(c*100)/100,v,mc:fin(q.marketCap)&&q.marketCap>0?q.marketCap:null,
   av:fin(q.averageDailyVolume3Month)&&q.averageDailyVolume3Month>0?q.averageDailyVolume3Month:null,ex:clean(q.fullExchangeName||q.exchange,20),t:q.quoteType==='ETF'?'ETF':'EQ',
   at:fin(q.regularMarketTime)?q.regularMarketTime*1000:null});
 }
 // 행이 하나도 없으면 형식 변경으로 본다.
 return rows.length?rows:null;
}
// 네이버 순위 응답 → 같은 모양의 행. 국가(USA)·통화·종목코드·값이 하나라도 이상하면 그 행을 버린다.
// 거래량을 모르면 버린다(거래대금 순위를 0으로 꾸미지 않음). 시가총액·평균 거래량은 단위가 확인되지 않아 비운다.
const num=v=>{if(typeof v==='number')return Number.isFinite(v)?v:null;if(typeof v!=='string'||!/^[+-]?[0-9][0-9,]*(?:\.[0-9]+)?$/.test(v.trim()))return null;return Number(v.replace(/,/g,''))};
export function slimNaverRank(text,now=Date.now()){
 let j;try{j=JSON.parse(text)}catch{return null}
 const list=Array.isArray(j?.stocks)?j.stocks:null;if(!list)return null;
 const rows=[];
 for(const q of list){
  const s=typeof q?.symbolCode==='string'?q.symbolCode:'',ex=q?.stockExchangeType;
  if(!SYMBOL.test(s)||ex?.nationCode!=='USA'||q.currencyType?.code!=null&&q.currencyType.code!=='USD')continue;
  const p=num(q.closePrice),v=num(q.accumulatedTradingVolume);let c=num(q.fluctuationsRatio);
  if(p===null||p<=0||v===null||v<0||c===null||Math.abs(c)>1000)continue;
  if(['4','5'].includes(String(q.compareToPreviousPrice?.code??'')))c=-Math.abs(c);
  const t=typeof q.localTradedAt==='string'&&/(?:Z|[+-]\d{2}:?\d{2})$/.test(q.localTradedAt)?Date.parse(q.localTradedAt):NaN;
  rows.push({s,n:clean(q.stockName||q.stockNameEng)||s,p,c:Math.round(c*100)/100,v,mc:null,av:null,ex:clean(ex.name||'',20),t:/etf/i.test(String(q.stockEndType||''))?'ETF':'EQ',at:Number.isFinite(t)&&t<=now+300000?t:null});
 }
 return rows.length?rows:null;
}
// 문지기 저장소 연산(단일 실행이라 순서가 보장된다). op: get | claim | put | release.
// 받기에 실패하면 실패 시각·사유를 남기고 FAIL_BACKOFF_MS 동안은 원천을 다시 부르지 않는다(429 등이 심해지지 않게).
export async function usTopGateOp(storage,input,now=Date.now()){
 const s=await storage.get(US_TOP.KEY)||{last:null,running:0};
 const fresh=()=>{const l=s.last;if(!l)return false;
  // 장중에 받은 목록은 장이 끝나면 새것으로 보지 않는다(마감 값으로 한 번 다시 받음).
  if(usSession(now)!=='open'&&usSession(l.at)==='open')return false;
  const ttl=usSession(now)==='open'?US_TOP.FRESH_OPEN:US_TOP.FRESH_CLOSED;return now-l.at>=0&&now-l.at<ttl};
 if(input?.op==='get')return {ok:true,last:s.last,fresh:fresh()};
 if(input?.op==='claim'){
  if(fresh())return {ok:false,reason:'CACHED',last:s.last};
  if(s.fail&&now-s.fail.at>=0&&now-s.fail.at<US_TOP.FAIL_BACKOFF_MS)return {ok:false,reason:'BACKOFF',last:s.last,fail:s.fail.reason};
  if(s.running>now)return {ok:false,reason:'RUNNING',last:s.last};
  s.running=now+US_TOP.LOCK_MS;await storage.put(US_TOP.KEY,s);
  // Yahoo가 방금 실패해 네이버로 채웠다면 10분 동안은 Yahoo를 다시 부르지 않는다.
  return {ok:true,last:s.last,...(s.yahooFailAt&&now-s.yahooFailAt>=0&&now-s.yahooFailAt<US_TOP.FAIL_BACKOFF_MS?{restYahoo:true}:{})};
 }
 if(input?.op==='put'){
  const v=input.value;
  if(!v||!Array.isArray(v.rows)||!v.rows.length||v.rows.length>US_TOP.ROWS_MAX||JSON.stringify(v.rows).length>60e3)return {ok:false,reason:'INVALID'};
  s.last={at:now,rows:v.rows,lists:Array.isArray(v.lists)?v.lists.slice(0,4):[],src:v.src==='N'?'N':'Y'};s.running=0;s.fail=null;
  if(v.src!=='N')s.yahooFailAt=null;else if(v.yahooFailed===true)s.yahooFailAt=now;await storage.put(US_TOP.KEY,s);return {ok:true,last:s.last};
 }
 if(input?.op==='release'){s.running=0;const r=typeof input.fail==='string'?input.fail.slice(0,20):null;if(r)s.fail={at:now,reason:r};await storage.put(US_TOP.KEY,s);return {ok:true}}
 return {ok:false,reason:'INVALID'};
}
// 두 목록을 받아 종목 하나로 합친다(같은 종목은 한 번). 한 목록만 받아도 쓴다.
export function createUsTop({gateOp,fetchImpl=fetch,now=Date.now,deadline=Infinity}){
 async function pull(list,naver=false){
  const left=Math.max(1000,Math.min(naver?7000:12000,deadline-now()));
  const r=await fetchImpl(naver?usTopNaverUrl(list):usTopUrl(list),{method:'GET',headers:{Accept:'application/json','User-Agent':'Mozilla/5.0',Referer:naver?'https://stock.naver.com/':'https://finance.yahoo.com/'},redirect:'manual',signal:AbortSignal.timeout(left)});
  if(r.status!==200)return {list,rows:null,reason:'HTTP_'+r.status};
  // 크기: 먼저 Content-Length로 거르고, 없거나 틀릴 수 있어 읽은 뒤에도 한 번 더 본다.
  const declared=Number(r.headers?.get?.('content-length'));if(Number.isFinite(declared)&&declared>US_TOP.BYTES_MAX){try{await r.body?.cancel?.()}catch{}return {list,rows:null,reason:'TOO_LARGE'}}
  const text=await r.text();if(text.length>US_TOP.BYTES_MAX)return {list,rows:null,reason:'TOO_LARGE'};
  const rows=naver?slimNaverRank(text,now()):slimScreener(text);return {list,rows,reason:rows?null:'FORMAT'};
 }
 const answer=(last,extra={})=>({status:'ok',at:last.at,session:usSession(now()),lists:last.lists,src:last.src==='N'?'N':'Y',rows:last.rows,...extra});
 async function read(){
  const c=await gateOp({op:'claim'});
  if(!c.ok){
   const why=c.reason==='BACKOFF'?c.fail||'FORMAT':null;
   if(c.last&&now()-c.last.at<US_TOP.STALE_MS)return answer(c.last,{cached:true,stale:c.reason!=='CACHED',...(why?{reason:why}:{})});
   return {status:'failed',reason:why||(c.reason==='RUNNING'?'BUSY':'EMPTY')};
  }
  const many=(lists,naver)=>Promise.all(lists.map(l=>pull(l,naver).catch(()=>({list:l,rows:null,reason:'NETWORK'}))));
  let got=c.restYahoo?[]:await many(US_TOP.LISTS,false),src='Y',ok=got.filter(g=>g.rows);
  const yahooReason=got.map(g=>g.reason).find(Boolean)||null;
  // Yahoo 목록이 하나도 없을 때만 네이버로 바꾼다(한 목록 안에 두 원천을 섞지 않음).
  if(!ok.length){const backup=await many(US_TOP_NAVER,true);if(backup.some(g=>g.rows)){got=backup;src='N';ok=got.filter(g=>g.rows)}}
  const seen=new Set(),rows=[];
  for(const g of ok)for(const x of g.rows)if(!seen.has(x.s)){seen.add(x.s);rows.push(x)}
  if(rows.length){
   const put=await gateOp({op:'put',value:{rows:rows.slice(0,US_TOP.ROWS_MAX),lists:ok.map(g=>g.list),src,...(src==='N'&&!c.restYahoo?{yahooFailed:true}:{})}}).catch(()=>null);
   if(put?.ok)return answer(put.last,{cached:false});
  }
  const reason=rows.length?'STORE':yahooReason||got.map(g=>g.reason).find(Boolean)||'FORMAT';
  await gateOp({op:'release',fail:reason}).catch(()=>null);
  if(c.last&&now()-c.last.at<US_TOP.STALE_MS)return answer(c.last,{cached:true,stale:true,reason});
  return {status:'failed',reason};
 }
 return {read};
}

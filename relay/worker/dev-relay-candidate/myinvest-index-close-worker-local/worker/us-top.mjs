// 미국 시장주도 TOP20 재료: Yahoo 무료 '미리 만든 목록'(거래 활발 상위·상승 상위)을 받아 필요한 칸만 남긴다.
// - 키 없음. 공식 API가 아니어서 막히거나 형식이 바뀔 수 있다 → 형식 검사에 걸리면 저장본(최대 STALE_MS)으로, 그것도 없으면 실패 사유만 알린다.
// - 호출 줄이기: 결과는 중계 문지기(Durable Object) 저장소 한 칸에 둔다. 미국 정규장에는 FRESH_OPEN, 그 밖에는 FRESH_CLOSED 동안 다시 받지 않는다.
//   동시에 여러 요청이 와도 한 번만 받는다(claim 잠금). D1은 쓰지 않는다(일봉 채우기 쓰기 한도와 분리).
// - 대체 원천 후보(미구현, 메모): Nasdaq 공개 스크리너(api.nasdaq.com/api/screener/stocks), 네이버 해외 순위(api.stock.naver.com/stock/exchange/{거래소}/...).
export const US_TOP=Object.freeze({LISTS:Object.freeze(['most_actives','day_gainers']),COUNT:50,FRESH_OPEN:5*60000,FRESH_CLOSED:60*60000,STALE_MS:36*3600000,LOCK_MS:25000,FAIL_BACKOFF_MS:10*60000,BYTES_MAX:3*1024*1024,KEY:'us-top-v1',ROWS_MAX:120});
export const usTopUrl=list=>'https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?formatted=false&scrIds='+list+'&count='+US_TOP.COUNT+'&lang=en-US&region=US';
const SYMBOL=/^[A-Z][A-Z0-9.\-]{0,9}$/,fin=v=>typeof v==='number'&&Number.isFinite(v);
const clean=(s,max=60)=>typeof s==='string'?s.replace(/[\u0000-\u001f<>]/g,' ').trim().slice(0,max):'';
// 뉴욕 시각으로 정규장(평일 09:30~16:00) 여부. 미국 공휴일은 모른다(그날은 저장본이 오래 남을 뿐).
export function usSession(now=Date.now()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 const m=Number(parts.hour)*60+Number(parts.minute),wd=parts.weekday;
 if(wd==='Sat'||wd==='Sun')return 'closed';
 return m>=570&&m<960?'open':m>=240&&m<570?'pre':m>=960&&m<1200?'post':'closed';
}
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
// 문지기 저장소 연산(단일 실행이라 순서가 보장된다). op: get | claim | put | release.
// 받기에 실패하면 실패 시각·사유를 남기고 FAIL_BACKOFF_MS 동안은 원천을 다시 부르지 않는다(429 등이 심해지지 않게).
export async function usTopGateOp(storage,input,now=Date.now()){
 const s=await storage.get(US_TOP.KEY)||{last:null,running:0};
 const fresh=()=>{const l=s.last;if(!l)return false;const ttl=usSession(now)==='open'?US_TOP.FRESH_OPEN:US_TOP.FRESH_CLOSED;return now-l.at>=0&&now-l.at<ttl};
 if(input?.op==='get')return {ok:true,last:s.last,fresh:fresh()};
 if(input?.op==='claim'){
  if(fresh())return {ok:false,reason:'CACHED',last:s.last};
  if(s.fail&&now-s.fail.at>=0&&now-s.fail.at<US_TOP.FAIL_BACKOFF_MS)return {ok:false,reason:'BACKOFF',last:s.last,fail:s.fail.reason};
  if(s.running>now)return {ok:false,reason:'RUNNING',last:s.last};
  s.running=now+US_TOP.LOCK_MS;await storage.put(US_TOP.KEY,s);return {ok:true,last:s.last};
 }
 if(input?.op==='put'){
  const v=input.value;
  if(!v||!Array.isArray(v.rows)||!v.rows.length||v.rows.length>US_TOP.ROWS_MAX||JSON.stringify(v.rows).length>60e3)return {ok:false,reason:'INVALID'};
  s.last={at:now,rows:v.rows,lists:Array.isArray(v.lists)?v.lists.slice(0,4):[]};s.running=0;s.fail=null;await storage.put(US_TOP.KEY,s);return {ok:true,last:s.last};
 }
 if(input?.op==='release'){s.running=0;const r=typeof input.fail==='string'?input.fail.slice(0,20):null;if(r)s.fail={at:now,reason:r};await storage.put(US_TOP.KEY,s);return {ok:true}}
 return {ok:false,reason:'INVALID'};
}
// 두 목록을 받아 종목 하나로 합친다(같은 종목은 한 번). 한 목록만 받아도 쓴다.
export function createUsTop({gateOp,fetchImpl=fetch,now=Date.now,deadline=Infinity}){
 async function pull(list){
  const left=Math.max(1000,Math.min(12000,deadline-now()));
  const r=await fetchImpl(usTopUrl(list),{method:'GET',headers:{Accept:'application/json','User-Agent':'Mozilla/5.0',Referer:'https://finance.yahoo.com/'},redirect:'manual',signal:AbortSignal.timeout(left)});
  if(r.status!==200)return {list,rows:null,reason:'HTTP_'+r.status};
  // 크기: 먼저 Content-Length로 거르고, 없거나 틀릴 수 있어 읽은 뒤에도 한 번 더 본다.
  const declared=Number(r.headers?.get?.('content-length'));if(Number.isFinite(declared)&&declared>US_TOP.BYTES_MAX){try{await r.body?.cancel?.()}catch{}return {list,rows:null,reason:'TOO_LARGE'}}
  const text=await r.text();if(text.length>US_TOP.BYTES_MAX)return {list,rows:null,reason:'TOO_LARGE'};
  const rows=slimScreener(text);return {list,rows,reason:rows?null:'FORMAT'};
 }
 const answer=(last,extra={})=>({status:'ok',at:last.at,session:usSession(now()),lists:last.lists,rows:last.rows,...extra});
 async function read(){
  const c=await gateOp({op:'claim'});
  if(!c.ok){
   const why=c.reason==='BACKOFF'?c.fail||'FORMAT':null;
   if(c.last&&now()-c.last.at<US_TOP.STALE_MS)return answer(c.last,{cached:true,stale:c.reason!=='CACHED',...(why?{reason:why}:{})});
   return {status:'failed',reason:why||(c.reason==='RUNNING'?'BUSY':'EMPTY')};
  }
  let got=[];
  try{got=await Promise.all(US_TOP.LISTS.map(l=>pull(l).catch(()=>({list:l,rows:null,reason:'NETWORK'}))))}catch{got=[]}
  const ok=got.filter(g=>g.rows),seen=new Set(),rows=[];
  for(const g of ok)for(const x of g.rows)if(!seen.has(x.s)){seen.add(x.s);rows.push(x)}
  if(rows.length){
   const put=await gateOp({op:'put',value:{rows:rows.slice(0,US_TOP.ROWS_MAX),lists:ok.map(g=>g.list)}}).catch(()=>null);
   if(put?.ok)return answer(put.last,{cached:false});
  }
  const reason=got.map(g=>g.reason).find(Boolean)||(rows.length?'STORE':'FORMAT');
  await gateOp({op:'release',fail:reason}).catch(()=>null);
  if(c.last&&now()-c.last.at<US_TOP.STALE_MS)return answer(c.last,{cached:true,stale:true,reason});
  return {status:'failed',reason};
 }
 return {read};
}

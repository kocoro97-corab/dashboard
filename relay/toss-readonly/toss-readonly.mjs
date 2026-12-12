// 토스증권 Open API 조회 전용 어댑터 (명세 v1.2.32, /mnt/project-files/toss-api).
// 고정 IP 중계에서만 동작한다(토스는 허용 IP 외 요청을 403으로 거부).
// 주문·정정·취소·조건주문 경로는 이 모듈에서 호출할 방법이 없다: GET 허용 목록만 있다.
const ORIGIN='https://openapi.tossinvest.com';
const SYM=/^[0-9][0-9A-Z]{5}$/;                    // 국내 종목 심볼
const INDICATORS=new Set(['KOSPI','KOSDAQ','KR_BOND_2Y','KR_BOND_3Y','KR_BOND_5Y','KR_BOND_10Y','KR_BOND_20Y','KR_BOND_30Y']);
const RANK_TYPES=new Set(['MARKET_TRADING_AMOUNT','MARKET_TRADING_VOLUME','TOP_GAINERS','TOP_LOSERS']);
const DURATIONS=new Set(['realtime','1d','1w','1mo','3mo','6mo','1y']);
// 읽기 전용 GET 경로 허용 목록. 여기 없는 경로(POST /orders 등)는 TOSS_PATH_DENIED.
const READ_PATHS=[/^\/api\/v1\/prices$/,/^\/api\/v1\/candles$/,/^\/api\/v1\/market-indicators\/prices$/,
 /^\/api\/v1\/market-indicators\/(?:KOSPI|KOSDAQ|KR_BOND_(?:2|3|5|10|20|30)Y)\/candles$/,/^\/api\/v1\/rankings$/,
 /^\/api\/v1\/accounts$/,/^\/api\/v1\/holdings$/,/^\/api\/v1\/transactions$/];
const ACCOUNT_PATHS=new Set(['/api/v1/holdings','/api/v1/transactions']);
// 호출 한도 그룹별 최소 간격(명세 기준 초당 한도보다 넉넉하게).
const GROUP_GAP={market:80,chart:120,account:1100,asset:250};
const groupOf=p=>p==='/api/v1/accounts'?'account':ACCOUNT_PATHS.has(p)?'asset':/candles$/.test(p)?'chart':'market';
const num=v=>{if(typeof v!=='string'&&typeof v!=='number')return null;const n=Number(v);return Number.isFinite(n)?n:null};
const kstDay=t=>new Date(t+9*3600000).toISOString().slice(0,10);
const err=(code,extra={})=>Object.assign(new Error(code),{code,...extra});

export function createTossReader({clientId,clientSecret,fetchImpl=globalThis.fetch,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs=8000}={}){
 if(typeof clientId!=='string'||!clientId||typeof clientSecret!=='string'||!clientSecret||typeof fetchImpl!=='function')throw TypeError('TOSS_CONFIG');
 let token=null,tokenUntil=0,tokenJob=null;const last={},prevCache=new Map();
 async function getToken(){
  if(token&&now()<tokenUntil-300000)return token;
  if(tokenJob)return tokenJob;
  tokenJob=(async()=>{
   const body=new URLSearchParams({grant_type:'client_credentials',client_id:clientId,client_secret:clientSecret});
   const r=await fetchImpl(ORIGIN+'/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body,signal:AbortSignal.timeout(timeoutMs)});
   if(r.status===403)throw err('TOSS_IP_NOT_ALLOWED',{http:403});
   if(r.status===401||r.status===400)throw err('TOSS_CLIENT_REJECTED',{http:r.status});
   if(!r.ok)throw err('TOSS_UPSTREAM',{http:r.status});
   const j=await r.json();
   if(typeof j?.access_token!=='string'||!Number.isFinite(j.expires_in))throw err('TOSS_FORMAT');
   token=j.access_token;tokenUntil=now()+j.expires_in*1000;return token;
  })().finally(()=>{tokenJob=null});
  return tokenJob;
 }
 async function get(path,query={},{account}={}){
  if(!READ_PATHS.some(re=>re.test(path)))throw err('TOSS_PATH_DENIED');
  if(ACCOUNT_PATHS.has(path)&&!Number.isSafeInteger(account))throw err('TOSS_ACCOUNT_REQUIRED');
  const g=groupOf(path),wait=(last[g]||0)+GROUP_GAP[g]-now();if(wait>0)await sleep(wait);last[g]=now();
  const url=new URL(path,ORIGIN);for(const [k,v] of Object.entries(query))if(v!==undefined&&v!==null)url.searchParams.set(k,String(v));
  const headers={Authorization:'Bearer '+await getToken(),Accept:'application/json',...(ACCOUNT_PATHS.has(path)?{'X-Tossinvest-Account':String(account)}:{})};
  const r=await fetchImpl(url,{method:'GET',headers,redirect:'manual',signal:AbortSignal.timeout(timeoutMs)});
  if(r.status===401){token=null;throw err('TOSS_TOKEN_EXPIRED',{http:401})}
  if(r.status===403)throw err('TOSS_IP_NOT_ALLOWED',{http:403});
  if(r.status===429)throw err('TOSS_RATE_LIMITED',{http:429,retryAfter:num(r.headers.get('retry-after'))});
  if(!r.ok)throw err('TOSS_UPSTREAM',{http:r.status});
  const j=await r.json();if(!j||!('result' in j))throw err('TOSS_FORMAT');
  return j.result;
 }
 // 전일 종가: 일봉 2개 중 오늘이 아닌 가장 최근 봉의 종가. 날짜별로 기억한다.
 async function prevClose(kind,symbol,day){
  const key=kind+':'+symbol;const hit=prevCache.get(key);if(hit?.day===day)return hit.prev;
  const path=kind==='index'?'/api/v1/market-indicators/'+symbol+'/candles':'/api/v1/candles';
  const res=await get(path,kind==='index'?{interval:'1d',count:3}:{symbol,interval:'1d',count:3,adjusted:false});
  const c=(res?.candles||[]).find(x=>typeof x?.timestamp==='string'&&kstDay(Date.parse(x.timestamp))<day&&num(x.closePrice)>0);
  const prev=c?num(c.closePrice):null;if(prevCache.size>2000)prevCache.clear();prevCache.set(key,{day,prev});return prev;
 }
 // 국내 종목 현재가 + 전일 종가. 전일 종가를 못 구한 종목은 빼고 돌려준다.
 async function quotes(symbols){
  const list=[...new Set(symbols)].filter(s=>SYM.test(s)).slice(0,200);if(!list.length)return [];
  const rows=await get('/api/v1/prices',{symbols:list.join(',')}),day=kstDay(now()),out=[];
  for(const r of Array.isArray(rows)?rows:[]){
   const p=num(r?.lastPrice);if(!list.includes(r?.symbol)||!(p>0)||r.currency!=='KRW')continue;
   let prev=null;try{prev=await prevClose('stock',r.symbol,day)}catch(e){if(e.code==='TOSS_IP_NOT_ALLOWED')throw e}
   if(prev>0)out.push({symbol:r.symbol,p,prev,observedAt:Date.parse(r.timestamp)||null});
  }
  return out;
 }
 async function indices(symbols=['KOSPI','KOSDAQ']){
  const list=symbols.filter(s=>INDICATORS.has(s));if(!list.length)return [];
  const rows=await get('/api/v1/market-indicators/prices',{symbols:list.join(',')}),day=kstDay(now()),out=[];
  for(const r of Array.isArray(rows)?rows:[]){
   const p=num(r?.lastPrice);if(!list.includes(r?.symbol)||!(p>0))continue;
   let prev=null;try{prev=await prevClose('index',r.symbol,day)}catch(e){if(e.code==='TOSS_IP_NOT_ALLOWED')throw e}
   out.push({symbol:r.symbol,p,prev:prev>0?prev:null,observedAt:Date.parse(r.timestamp)||null});
  }
  return out;
 }
 async function rankings({type='MARKET_TRADING_AMOUNT',duration='realtime',count=100,excludeInvestmentCaution=false}={}){
  if(!RANK_TYPES.has(type)||!DURATIONS.has(duration)||!Number.isSafeInteger(count)||count<1||count>100)throw err('TOSS_BAD_REQUEST');
  const res=await get('/api/v1/rankings',{type,marketCountry:'KR',duration,count,excludeInvestmentCaution});
  return {rankedAt:typeof res?.rankedAt==='string'?res.rankedAt:null,rows:(res?.rankings||[]).filter(r=>SYM.test(r?.symbol||'')).map(r=>({rank:r.rank,symbol:r.symbol,
   price:num(r.price?.lastPrice),base:num(r.price?.basePrice),rate:num(r.price?.changeRate)===null?null:num(r.price.changeRate)*100,volume:num(r.tradingVolume),value:num(r.tradingAmount)}))};
 }
 // 계좌: 계좌번호는 돌려주지 않는다(끝 4자리만). accountSeq는 이후 조회 키.
 async function accounts(){const rows=await get('/api/v1/accounts');return (Array.isArray(rows)?rows:[]).filter(a=>Number.isSafeInteger(a?.accountSeq)).map(a=>({accountSeq:a.accountSeq,tail:String(a.accountNo||'').slice(-4),type:a.accountType}))}
 async function holdings(account){const r=await get('/api/v1/holdings',{},{account});return (r?.items||[]).map(x=>({symbol:x.symbol,name:x.name,market:x.marketCountry,currency:x.currency,quantity:num(x.quantity),price:num(x.lastPrice),avg:num(x.averagePurchasePrice)}))}
 async function transactions(account,{from,to,cursor,limit=100}={}){
  const day=/^\d{4}-\d\d-\d\d$/;if((from&&!day.test(from))||(to&&!day.test(to))||!Number.isSafeInteger(limit)||limit<1||limit>100)throw err('TOSS_BAD_REQUEST');
  const r=await get('/api/v1/transactions',{transactionTypes:'BUY,SELL',from,to,cursor,limit},{account});
  return {rows:(r?.transactions||[]).filter(t=>!t.isCancellation).map(t=>({type:t.transactionType,symbol:t.symbol,market:t.marketCountry,currency:t.currency,quantity:num(t.quantity),price:num(t.filledPrice),
   amount:num(t.amount),commission:num(t.commission),tax:num(t.tax),settlementDate:t.settlementDate,settled:t.settled===true,at:t.transactionTime||null})),nextCursor:r?.hasNext?r.nextCursor:null};
 }
 return Object.freeze({quotes,indices,rankings,accounts,holdings,transactions,_get:get});
}
export const TOSS_READ_PATHS=READ_PATHS;

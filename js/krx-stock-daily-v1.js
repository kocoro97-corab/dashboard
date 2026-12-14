(function(root){
'use strict';
/* KRX 전 종목 일별 시세(전 영업일 확정치) 읽기. 중계의 krxStockDaily 액션만 부르고
 * 결과는 이 탭 메모리에 10분 보관한다. 조회 결과는 조회처 관리자(krDaily·KRX)에 기록한다. */
const TTL=10*60000,FIELDS=['code','name','venue','close','diff','rate','open','high','low','volume','value','marketCap'];
const MESSAGES=Object.freeze({KRX_UNCONFIGURED:'중계에 KRX 인증키가 설정되지 않았습니다.',KRX_KEY_DENIED:'KRX가 인증키를 거부했습니다. KRX OpenAPI에서 유가증권·코스닥 일별매매정보 이용 신청을 확인하세요.',KRX_BUDGET:'오늘 KRX 호출 한도에 도달했습니다.',KRX_NOT_PUBLISHED:'KRX가 아직 해당일 자료를 공개하지 않았습니다(다음 영업일 오전 8시 이후).',
 KRX_EMPTY:'해당일 KRX 자료가 없습니다(휴장일).',KRX_RATE_LIMITED:'KRX 호출 제한 중입니다. 잠시 후 다시 시도하세요.',KRX_TIMEOUT:'KRX 응답 시간 초과',KRX_UPSTREAM:'KRX 응답 오류(인증키의 API 이용 신청 상태를 확인하세요).',
 RELAY_SCOPE_BLOCKED:'개발 중계에 KRX 일별 시세가 아직 배포되지 않았습니다.',AUTH_REQUIRED:'로그인이 필요합니다.'});
const num=v=>typeof v==='number'&&Number.isFinite(v);
function toRows(data){
 const f=data?.fields;if(!Array.isArray(f)||f.length!==FIELDS.length||f.some((x,i)=>x!==FIELDS[i])||!Array.isArray(data.rows))return null;
 const out=[];
 for(const r of data.rows){
  if(!Array.isArray(r)||r.length!==FIELDS.length||typeof r[0]!=='string'||!/^[0-9][0-9A-Z]{5}$/.test(r[0])||typeof r[1]!=='string'||!['KOSPI','KOSDAQ'].includes(r[2])||!r.slice(3).every(num))continue;
  out.push({code:r[0],name:r[1].slice(0,40),venue:r[2],close:r[3],diff:r[4],rate:r[5],open:r[6],high:r[7],low:r[8],volume:r[9],value:r[10],marketCap:r[11]});
 }
 return out;
}
function create({post,now=()=>Date.now(),sources}={}){
 const cache=new Map(),flights=new Map();
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 const manager=()=>sources||root.MYInvestSourceManagerV1?.shared||null;
 async function load({tradingDay,top=100,codes,sort='value',force=false}={}){
  const query={...(tradingDay?{tradingDay}:{}),...(codes?{codes:[...codes]}:{top}),...(sort!=='value'?{sort}:{})};
  const key=JSON.stringify(query),hit=cache.get(key);
  if(!force&&hit&&now()-hit.at<TTL)return hit.value;
  if(flights.has(key))return flights.get(key);
  const fn=send();if(typeof fn!=='function')return {ok:false,code:'NO_TRANSPORT',message:'서버 연결 모듈이 없습니다.'};
  const job=(async()=>{
   const t0=now();let value;
   try{
    const data=await fn('krxStockDaily',query),rows=toRows(data);
    if(!rows||typeof data.tradingDay!=='string')throw Object.assign(Error('형식'),{diagnostic:{code:'KRX_FORMAT'}});
    value={ok:true,tradingDay:data.tradingDay,counts:data.counts&&typeof data.counts==='object'?data.counts:{},storedAt:num(data.storedAt)?data.storedAt:null,rows,receivedAt:now()};
    try{manager()?.record('krDaily','KRX',{ok:rows.length>0,ms:now()-t0,reason:rows.length?undefined:'empty'})}catch{}
    cache.set(key,{at:now(),value});
   }catch(error){
    const code=String(error?.diagnostic?.code||error?.code||'');
    const busy=/RELAY_BUSY|RELAY_RATE|READ_COOLDOWN|AUTH_REQUIRED|RELAY_SCOPE_BLOCKED|KRX_UNCONFIGURED|KRX_KEY_DENIED|KRX_BUDGET|KRX_NOT_PUBLISHED|KRX_EMPTY/.test(code);
    try{manager()?.record('krDaily','KRX',{ok:false,ms:now()-t0,reason:busy?'busy':/TIMEOUT/.test(code)?'timeout':code==='KRX_FORMAT'?'format':'network'})}catch{}
    value={ok:false,code:code||'KRX_FAILED',message:MESSAGES[code]||'KRX 일별 시세 조회 실패'+(code?' ('+code+')':'')};
   }
   return value;
  })().finally(()=>flights.delete(key));
  flights.set(key,job);return job;
 }
 // 장중 거래대금 순위(서버가 5분마다 쌓는 기록의 마지막 슬롯). 화면마다 원천을 새로 부르지 않고 서버 기록만 읽는다.
 // 같은 슬롯은 4분 동안 다시 묻지 않는다.
 let intra=null,intraFlight=null;
 async function loadIntradayTop({force=false}={}){
  if(!force&&intra&&now()-intra.at<55000)return intra.value;
  if(intraFlight)return intraFlight;
  const fn=send();if(typeof fn!=='function')return {ok:false,code:'NO_TRANSPORT',message:'서버 연결 모듈이 없습니다.'};
  intraFlight=(async()=>{
   let value;
   try{
    const d=await fn('krxIntradayTop',{top:100}),f=d?.fields;
    if(!Array.isArray(f)||f.join()!=='code,price,rate,value,volume'||!Array.isArray(d.rows)||!/^\d{4}-\d\d-\d\d$/.test(d.day||'')||!/^\d{4}$/.test(d.t||''))throw Object.assign(Error('형식'),{diagnostic:{code:'KRX_FORMAT'}});
    const rows=d.rows.filter(r=>Array.isArray(r)&&typeof r[0]==='string'&&/^[0-9][0-9A-Z]{5}$/.test(r[0])&&num(r[1])&&num(r[2])&&num(r[3])).map(r=>({code:r[0],price:r[1],rate:r[2],value:r[3],volume:num(r[4])?r[4]:null}));
    const at=d.day+'T'+d.t.slice(0,2)+':'+d.t.slice(2)+':00+09:00';for(const r of rows)r.observedAt=at;
    value={ok:true,day:d.day,t:d.t,rows,receivedAt:now()};
    // 서버 5분 기록 값도 공용 현재가 보관소에 내놓는다(더 새로운 값만 반영된다).
    try{const hub=root.MYInvestQuoteHubV1;if(hub?.offer)for(const r of rows)hub.offer(r.code,{price:r.price,rate:r.rate,observedAt:at,receivedAt:value.receivedAt,source:'S'})}catch{}
   }catch(error){const code=String(error?.diagnostic?.code||error?.code||'');value={ok:false,code:code||'KRX_FAILED',message:code==='KRX_EMPTY'?'오늘 장중 기록이 아직 없습니다.':code==='RELAY_SCOPE_BLOCKED'||code==='RELAY_BAD_REQUEST'?'개발 중계에 장중 순위가 아직 배포되지 않았습니다.':'장중 순위 조회 실패'+(code?' ('+code+')':'')}}
   intra={at:now(),value};return value;
  })().finally(()=>{intraFlight=null});
  return intraFlight;
 }
 return Object.freeze({load,loadIntradayTop,clear:()=>{cache.clear();intra=null}});
}
const api={create,toRows,FIELDS,MESSAGES};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestKrxStockDailyV1=Object.freeze({...api,shared:create()});
})(globalThis);

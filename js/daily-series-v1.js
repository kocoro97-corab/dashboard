/* 종목별 일봉(서버 D1 krxStockSeries) 공용 읽기와 기간 지표.
 * 같은 종목의 일봉을 화면마다 따로 묻지 않도록 한 곳에서 묶어 읽고(25ms 안의 요청은 20종목씩 한 번에),
 * 이 탭 메모리에 10분(마지막 날까지 다 받은 것은 다음 하루치가 나오는 아침 8시까지) 보관한다. 더 긴 기간을 이미 받았으면 짧은 기간 요청은 그 끝부분을 그대로 쓴다.
 * 5·20·60일 등락률, 평균, 52주 고저는 periods()로 같은 계산을 한 번만 해서 모든 화면이 함께 쓴다.
 * 공개 종목 코드만 보낸다. 계좌 자료는 다루지 않는다. 저장하지 않는다(메모리만). */
(function(root){
'use strict';
const CODE=/^[0-9][0-9A-Z]{5}$/,DAY=/^\d{4}-\d{2}-\d{2}$/,TTL=10*60000,BATCH_MS=25,BATCH=20,MAX_DAYS=260,MAX_CODES=400;
function create({post,now=()=>Date.now(),wait=(fn,ms)=>setTimeout(fn,ms)}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 const cache=new Map(),queue=new Map(),stats={requests:0,codes:0,hits:0,puts:0};let timer=0,off=false;
 // 받을 수 있는 마지막 날까지 이미 받은 일봉은 다음 날 아침 하루치가 더해질 때까지 그대로 쓴다(서버 읽기를 줄임).
 const live=e=>now()-e.at<TTL||Array.isArray(e.list)&&e.list.length>0&&now()<(root.MYInvestDataFreshnessPolicyV1?.savedSeriesUntil?.(String(e.server),e.at)??0);
 const valid=(e,days)=>e&&live(e)&&(e.list===null||e.days>=days);
 function tail(list,days){return Array.isArray(list)?(list.length>days?list.slice(-days):list):null}
 async function flush(){
  timer=0;const batch=[...queue.entries()];queue.clear();const fn=send();
  for(let i=0;i<batch.length;i+=BATCH){
   const part=batch.slice(i,i+BATCH),days=Math.min(MAX_DAYS,Math.max(...part.map(([,x])=>x.days)));
   void (async()=>{let d=null;
    try{if(typeof fn==='function'&&!off){stats.requests++;stats.codes+=part.length;d=await fn('krxStockSeries',{codes:part.map(([c])=>c),days})}}
    catch(e){if(/SCOPE_BLOCKED|BAD_REQUEST|UNKNOWN_ACTION/.test(String(e?.diagnostic?.code||e?.code||e?.message||'')))off=true}
    for(const [code,x] of part){
     const list=d?.success===true&&Array.isArray(d.series?.[code])&&d.series[code].length?d.series[code]:null;
     // 실패(응답 없음)는 보관하지 않아 다음에 다시 묻는다. 빈 결과는 짧게 보관한다.
     if(d)cache.set(code,{at:now(),days,list,server:list?.at(-1)?.[0]});
     if(cache.size>MAX_CODES)cache.delete(cache.keys().next().value);
     for(const r of x.waiters)r.resolve(tail(list,r.days));
    }
   })();
  }
 }
 // 한 종목 일봉(오래된 것 → 최근). 없으면 null.
 function get(code,{days=130,force=false}={}){
  if(!CODE.test(String(code||''))||off)return Promise.resolve(null);
  days=Math.max(1,Math.min(MAX_DAYS,days|0||130));
  const hit=cache.get(code);if(!force&&valid(hit,days)){stats.hits++;return Promise.resolve(tail(hit.list,days))}
  let q=queue.get(code);if(!q){q={days,waiters:[]};queue.set(code,q)}q.days=Math.max(q.days,days);
  const p=new Promise(resolve=>q.waiters.push({resolve,days}));
  if(!timer)timer=wait(flush,BATCH_MS)||1;
  return p;
 }
 // 다른 경로(네이버·다음·Yahoo 등)로 받은 확정 일봉을 넣어 둔다. 이미 있는 날(서버 저장본, 시가·고가 포함)은 그대로 두고
 // 없는 날만 더한다. 그래서 같은 종목을 다른 화면이 다시 열면 서버·외부에 다시 묻지 않는다. rows: [[day,o,h,l,c,...]]
 function put(code,rows){
  if(!CODE.test(String(code||''))||!Array.isArray(rows))return 0;
  const ok=rows.filter(r=>Array.isArray(r)&&DAY.test(String(r[0]))&&Number.isFinite(Number(r[4]))&&Number(r[4])>0);if(!ok.length)return 0;
  // 서버에 먼저 물어본 종목에만 더한다(서버의 시가·고가·저가 일봉을 종가만 있는 값으로 가로막지 않게).
  const hit=cache.get(code);if(!hit||!live(hit))return 0;
  const have=new Map((Array.isArray(hit.list)?hit.list:[]).map(r=>[String(r[0]),r]));let added=0;
  for(const r of ok){const d=String(r[0]);if(!have.has(d)){have.set(d,r.slice(0,8));added++}}
  if(!added)return 0;
  const list=[...have.values()].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0).slice(-MAX_DAYS);
  // 보관 시간은 늘리지 않는다(서버가 준 마지막 날과 원래 받은 때로 정한다).
  cache.delete(code);cache.set(code,{at:hit.at,days:Math.max(hit.days||0,list.length),list,server:hit.server});stats.puts++;
  if(cache.size>MAX_CODES)cache.delete(cache.keys().next().value);
  return added;
 }
 function clear(){cache.clear()}
 return Object.freeze({get,put,clear,stats:()=>({...stats,cached:cache.size,off}),periods});
}
// 기간 지표(순수 계산). bars: [[day,open,high,low,close,...]] 오래된 것 → 최근.
function periods(bars){
 const rows=(Array.isArray(bars)?bars:[]).filter(b=>Array.isArray(b)&&Number.isFinite(Number(b[4]))&&Number(b[4])>0);
 if(!rows.length)return null;
 const close=rows.map(b=>Number(b[4])),last=close.at(-1),n=close.length;
 const chg=k=>n>k?(last/close[n-1-k]-1)*100:null;
 const avg=k=>n>=k?close.slice(-k).reduce((a,b)=>a+b,0)/k:null;
 const year=rows.slice(-250),hi=year.map(b=>Number.isFinite(Number(b[2]))&&Number(b[2])>0?Number(b[2]):Number(b[4])),lo=year.map(b=>Number.isFinite(Number(b[3]))&&Number(b[3])>0?Number(b[3]):Number(b[4]));
 const full=n>=240;
 return {day:String(rows.at(-1)[0]),last,bars:n,chg5:chg(5),chg20:chg(20),chg60:chg(60),avg5:avg(5),avg20:avg(20),avg60:avg(60),
  hi52:full?Math.max(...hi):null,lo52:full?Math.min(...lo):null};
}
const api={create,periods};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestDailySeriesV1=Object.freeze({...api,shared:create()});
})(globalThis);

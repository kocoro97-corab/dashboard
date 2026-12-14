/* 종목별 일봉(서버 D1 krxStockSeries) 공용 읽기와 기간 지표.
 * 같은 종목의 일봉을 화면마다 따로 묻지 않도록 한 곳에서 묶어 읽고(25ms 안의 요청은 20종목씩 한 번에),
 * 이 탭 메모리에 10분 보관한다. 더 긴 기간을 이미 받았으면 짧은 기간 요청은 그 끝부분을 그대로 쓴다.
 * 5·20·60일 등락률, 평균, 52주 고저는 periods()로 같은 계산을 한 번만 해서 모든 화면이 함께 쓴다.
 * 공개 종목 코드만 보낸다. 계좌 자료는 다루지 않는다. 저장하지 않는다(메모리만). */
(function(root){
'use strict';
const CODE=/^[0-9][0-9A-Z]{5}$/,TTL=10*60000,BATCH_MS=25,BATCH=20,MAX_DAYS=260,MAX_CODES=400;
function create({post,now=()=>Date.now(),wait=(fn,ms)=>setTimeout(fn,ms)}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 const cache=new Map(),queue=new Map(),stats={requests:0,codes:0,hits:0};let timer=0,off=false;
 const valid=(e,days)=>e&&now()-e.at<TTL&&(e.list===null||e.days>=days);
 function tail(list,days){return Array.isArray(list)?(list.length>days?list.slice(-days):list):null}
 async function flush(){
  timer=0;const batch=[...queue.entries()];queue.clear();const fn=send();
  for(let i=0;i<batch.length;i+=BATCH){
   const part=batch.slice(i,i+BATCH),days=Math.min(MAX_DAYS,Math.max(...part.map(([,x])=>x.days)));
   void (async()=>{let d=null;
    try{if(typeof fn==='function'&&!off){stats.requests++;stats.codes+=part.length;d=await fn('krxStockSeries',{codes:part.map(([c])=>c),days})}}
    catch(e){if(/SCOPE_BLOCKED|BAD_REQUEST|AUTH|UNKNOWN_ACTION/.test(String(e?.diagnostic?.code||e?.code||e?.message||'')))off=true}
    for(const [code,x] of part){
     const list=d?.success===true&&Array.isArray(d.series?.[code])&&d.series[code].length?d.series[code]:null;
     // 실패(응답 없음)는 보관하지 않아 다음에 다시 묻는다. 빈 결과는 짧게 보관한다.
     if(d)cache.set(code,{at:now(),days,list});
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
 function clear(){cache.clear()}
 return Object.freeze({get,clear,stats:()=>({...stats,cached:cache.size,off}),periods});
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

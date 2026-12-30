// 복기: 주도주·대장주 선정 기록과 마감 뒤 채점(예약 실행 */5에 붙는다). 공개 시세만 다루며 계좌 자료는 없다.
// - 기록과 채점은 넣기만 한다. 한 번 들어간 줄은 고치거나 지울 수 없게 표에 잠금(트리거)을 건다.
// - 한 번 실행에 한 가지 일만 한다(무료 CPU·조회 한도 보호). 하루 쓰기는 표 줄 기준 10여 건이다.
// - 선정 기준(review-rule.mjs)의 값이 비어 있으면 새 기록을 만들지 않는다. 이미 있는 기록의 채점은 이어 간다.
import {LEADER_RULE,ruleReady,features,judgeLeader,orderLeaders,topOfThemes} from './review-rule.mjs';
import {usAfterClose,usNextDays,usTradingDay} from './us-top.mjs';
import {priorHighs} from './krx-intraday-collect.mjs';
export const REVIEW=Object.freeze({KR_MAX:20,US_MAX:20,THEMES:6,THEME_PAGES:4,PIN_MAX:20,STAT:90,US_WAIT:15,US_UNTIL_KST:530,US_LAST_KST:515,CHARTS:4,REST:1800000,GIVE_UP_DAYS:12,LOOK_BACK:45,CONC:4,DAYS_MAX:20,TIMEOUT:7000});
// 장 시간이 평소(09:00~15:30)와 다른 날: 새해 첫 거래일(10시 개장)과 수능일(10시~16시 30분). '10시'와 '15시 35분' 값의 뜻이 달라져 틀린 기록이 남으므로 건너뛴다.
// 달력을 새해로 넓힐 때 함께 넣는다(늦게 여는 날은 krx-schedule-2027.mjs와 시험에서 견준다).
export const ODD_HOURS=Object.freeze({'2027-01-04':Object.freeze({open:600,close:930}),'2027-11-18':Object.freeze({open:600,close:990})});
const lateClose=day=>(ODD_HOURS[day]?.close??930)!==930;
// 매입·매도 규칙(leader-radar-v1.js의 원칙과 같은 값): 최근 고점에서 3·6·9% 눌림에 셋으로 나눠 매입, 평단 +3%에 절반 익절, 평단 −5%에 손절.
export const PLAN=Object.freeze({pull:Object.freeze([3,6,9]),take:3,stop:5});
export const PICK_FIELDS=Object.freeze(['code','name','price','rate','value','mult','gap20','new60','gapDay','hit','unknown','kind','themes']);
export const GRADE_FIELDS=Object.freeze({
 d0:Object.freeze(['code','close','high','highAt','low','lowAt','ruled','fills','avg','pullClose','pullRuled']),
 d1:Object.freeze(['code','open','high','low','close']),d5:Object.freeze(['code','open','high','low','close'])});
const CODE=/^[0-9][0-9A-Z]{5}$/,SYMBOL=/^[A-Z][A-Z0-9.\-]{0,9}$/,KST=9*3600000,DAY=86400000;
const isDay=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s),r2=v=>v===null||!Number.isFinite(v)?null:Math.round(v*100)/100;
const num=v=>{if(v==null)return null;const n=parseFloat(String(v).replace(/[,+\s]/g,''));return Number.isFinite(n)?n:null};
const clean=(s,max)=>typeof s==='string'?s.replace(/[\u0000-\u001f<>]/g,' ').trim().slice(0,max):'';
const lock=(t,key)=>[`CREATE TRIGGER IF NOT EXISTS ${t}_i BEFORE INSERT ON ${t} WHEN EXISTS (SELECT 1 FROM ${t} WHERE ${key.map(k=>k+'=NEW.'+k).join(' AND ')}) BEGIN SELECT RAISE(IGNORE); END`,
 `CREATE TRIGGER IF NOT EXISTS ${t}_u BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'REVIEW_LOCKED'); END`,`CREATE TRIGGER IF NOT EXISTS ${t}_d BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'REVIEW_LOCKED'); END`];
const SCHEMA=['CREATE TABLE IF NOT EXISTS review_pick_v1 (market TEXT NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL, rule TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(market, day, slot)) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS review_grade_v1 (market TEXT NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL, step TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(market, day, slot, step)) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS review_day_v1 (day TEXT NOT NULL PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL) WITHOUT ROWID',...lock('review_day_v1',['day']),
 ...lock('review_pick_v1',['market','day','slot']),...lock('review_grade_v1',['market','day','slot','step']),
 // 미국 차트를 나눠 받는 동안의 중간 결과(잠그지 않음, 다 받으면 지운다).
 'CREATE TABLE IF NOT EXISTS review_work_v1 (k TEXT NOT NULL PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL) WITHOUT ROWID'];
const noTable=e=>/no such table/i.test(String(e?.message)+String(e?.cause?.message??''));

// ── 순수 계산 ──
// 고른 뒤의 하루: ticks=[[HHMM,가격],…] 오름차순, t0=고른 때, p0=고른 값. 5분마다 본 값이라 그 사이의 오르내림은 모른다. 수수료·세금은 빠져 있다.
export function dayPlan(ticks,t0,p0,plan=PLAN){
 const after=ticks.filter(x=>x[0]>t0&&x[1]>0),last=after.at(-1);
 if(!(p0>0)||!last||last[0]<'1530')return null;
 const pct=(v,base)=>(v/base-1)*100;let hi=[t0,p0],lo=[t0,p0];
 for(const x of after){if(x[1]>hi[1])hi=x;if(x[1]<lo[1])lo=x}
 // 평단에서 절반 익절·손절을 따라가며 끝 수익률을 낸다. 끝 수익률은 마지막 값에서 산 것까지 넣은 평단으로 셈한다. 손절은 그때 본 값(기준보다 더 낮을 수 있음)으로 친다.
 const walk=(from,avgAt)=>{let half=null;
  for(const [t,p] of after){if(t<=from)continue;const avg=avgAt(t);
   if(p<=avg*(1-plan.stop/100)){const out=pct(p,avg);return half===null?out:(half+out)/2}
   if(half===null&&p>=avg*(1+plan.take/100))half=plan.take;}
  const end=pct(last[1],avgAt('9999'));return half===null?end:(half+end)/2;};
 // 눌림(leader-radar의 '최근 고점에서 3·6·9%'와 같은 뜻이라 고른 값이 아니라 그날 고점이 기준): 고른 뒤 처음 살 때까지는 그날 고점을 따라가고, 첫 매입 뒤에는 그 고점을 기준으로 둔다. 익절·손절이 나온 뒤에는 더 사지 않는다.
 let top=Math.max(p0,...ticks.filter(x=>x[0]<=t0).map(x=>x[1]));const buys=[];let base=null,done=false;
 for(const [t,p] of after){
  if(base===null)top=Math.max(top,p);
  if(buys.length&&!done){const avg=buys.reduce((a,x)=>a+x[1],0)/buys.length;if(p<=avg*(1-plan.stop/100)||p>=avg*(1+plan.take/100))done=true}
  if(done)break;
  while(buys.length<plan.pull.length&&p<=top*(1-plan.pull[buys.length]/100)){base=top;buys.push([t,top*(1-plan.pull[buys.length]/100)])}
 }
 const avgAt=t=>{const b=buys.filter(x=>x[0]<t||x===buys[0]);return b.reduce((a,x)=>a+x[1],0)/b.length};
 const avg=buys.length?buys.reduce((a,x)=>a+x[1],0)/buys.length:null;
 return [pct(last[1],p0),pct(hi[1],p0),hi[0],pct(lo[1],p0),lo[0],walk(t0,()=>p0),buys.length,avg===null?null:pct(avg,p0),avg===null?null:pct(last[1],avg),avg===null?null:walk(buys[0][0],avgAt)]
  .map(v=>typeof v==='number'?r2(v):v);
}
// 다음 날·5거래일 뒤: bars=[{open,high,low,close,prev}] 날짜순(prev=그날 등락률로 되짚은 앞 종가라 액면분할에도 맞음). 고른 날 종가를 0%로 본다.
export function laterDays(bars){
 let idx=1,open=null,hi=null,lo=null;
 for(const b of bars){if(!b||!(b.prev>0)||!(b.close>0))continue;const k=idx/b.prev,up=v=>v>0?v*k:null,o=up(b.open),h=up(b.high),l=up(b.low);
  if(open===null)open=o;if(h!==null)hi=hi===null?h:Math.max(hi,h);if(l!==null)lo=lo===null?l:Math.min(lo,l);idx=b.close*k}
 if(hi===null&&idx===1)return [null,null,null,null];
 return [open,hi,lo,idx].map(v=>v===null?null:r2((v-1)*100));
}
export function parseThemeList(j){
 return (Array.isArray(j?.groups)?j.groups:[]).map(g=>({no:String(g?.no??''),name:clean(g?.name,40),rate:num(g?.changeRate)})).filter(t=>/^\d{1,6}$/.test(t.no)&&t.name&&t.rate>0).sort((a,b)=>b.rate-a.rate);
}
// 그날 결과용: 테마 전체의 [이름, 등락률]. 내린 테마도 남긴다.
export function parseThemeRates(j){
 return (Array.isArray(j?.groups)?j.groups:[]).map(g=>[clean(g?.name,40),r2(num(g?.changeRate))]).filter(t=>t[0]&&t[1]!==null&&Math.abs(t[1])<=30);
}
// 지수 한 건: 그날 값만 받는다.
export function parseIndexRate(j,day){
 const o=(Array.isArray(j?.datas)?j.datas:[])[0];if(!o||typeof o.localTradedAt!=='string'||o.localTradedAt.slice(0,10)!==day)return null;
 const rate=num(o.fluctuationsRatio);if(rate===null||Math.abs(rate)>30)return null;return r2(['4','5'].includes(String(o.compareToPreviousPrice?.code??''))?-Math.abs(rate):rate);
}
export function parseThemeStocks(j){
 const out=[];for(const o of Array.isArray(j?.stocks)?j.stocks:[]){const code=String(o?.itemCode??o?.stockCode??''),rate=num(o?.fluctuationsRatio);if(!CODE.test(code)||rate===null)continue;
  const c=String(o.compareToPreviousPrice?.code??'');out.push({code,rate:c==='4'||c==='5'?-Math.abs(rate):rate})}
 return out;
}
// 실시간 조회 한 건(5분 기록 밖 종목): 값·거래대금·오늘 고가.
export function parseLive(o,day){
 const code=String(o?.itemCode??'');if(!CODE.test(code)||typeof o.localTradedAt==='string'&&o.localTradedAt.slice(0,10)!==day)return null;
 const price=num(o.closePrice),raw=num(o.accumulatedTradingValueRaw),mil=num(o.accumulatedTradingValue);let rate=num(o.fluctuationsRatio);if(!(price>0)||rate===null)return null;
 if(['4','5'].includes(String(o.compareToPreviousPrice?.code??'')))rate=-Math.abs(rate);
 return {code,price,rate,value:raw??(mil===null?null:mil*1e6),high:num(o.highPrice)};
}
// Yahoo 일봉 → 뉴욕 날짜별 {open,high,low,close,volume}.
export function parseYahooBars(j){
 const r=j?.chart?.result?.[0],q=r?.indicators?.quote?.[0],t=r?.timestamp;if(!Array.isArray(t)||!q)return null;
 const f=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}),m=new Map();
 t.forEach((s,i)=>{const close=q.close?.[i];if(close>0)m.set(f.format(new Date(s*1000)),{open:q.open?.[i]??null,high:q.high?.[i]??null,low:q.low?.[i]??null,close,volume:q.volume?.[i]??null})});
 return m.size?m:null;
}
const packPick=x=>[x.code,x.name,x.price,r2(x.f.rate),x.f.value===null?null:Math.round(x.f.value),x.f.mult,r2(x.f.gap20),x.f.new60===null?null:x.f.new60?1:0,r2(x.f.gapDay),x.hit.join(','),x.unknown.join(','),x.kind,x.themes];
// 후보 → 기록 본문. rows: [{code,name,price,rate,value,base,h19,h60,high}], themes: null이면 테마를 못 받은 것(대장주를 정하지 못함).
export function buildPicks({rows,market,themes=null,max,rule=LEADER_RULE}){
 const pass=[];
 for(const x of rows){const f=features(x),s=judgeLeader(f,market,rule);if(s)pass.push({...x,f,rate:f.rate,value:f.value,...s})}
 const list=orderLeaders(pass).slice(0,max),tops=themes?topOfThemes(list.filter(x=>x.leader),themes,rule):new Map();
 for(const x of list){x.kind=tops.has(x.code)?2:x.leader?1:0;const in_=themes?themes.filter(t=>t.codes.includes(x.code)).map(t=>t.name):[],own=tops.get(x.code);x.themes=(own?[own,...in_.filter(n=>n!==own)]:in_).slice(0,3)}
 return {list,passed:pass.length};
}

export function createReview({db,fetchImpl=globalThis.fetch,now=Date.now,rule=LEADER_RULE,usRead=null}={}){
 if(typeof db?.prepare!=='function'||typeof db?.batch!=='function')throw TypeError('REVIEW_CONFIG');
 let ready=null;const ensure=()=>ready??=db.batch(SCHEMA.map(s=>db.prepare(s))).catch(e=>{ready=null;throw e});
 const ruled=ruleReady(rule);
 const json=async(url,headers={})=>{const r=await fetchImpl(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(REVIEW.TIMEOUT),headers:{Accept:'application/json',...headers}});if(r.status!==200)throw Error('HTTP_'+r.status);return r.json()};
 const each=async(list,fn)=>{let i=0;const out=Array(list.length).fill(null);await Promise.all(Array.from({length:Math.min(REVIEW.CONC,list.length)},async()=>{while(i<list.length){const n=i++;try{out[n]=await fn(list[n])}catch{}}}));return out};
 const has=async(market,day,slot)=>!!await db.prepare('SELECT 1 AS ok FROM review_pick_v1 WHERE market=? AND day=? AND slot=?').bind(market,day,slot).first();
 const workOf=async k=>{try{const r=await db.prepare('SELECT body FROM review_work_v1 WHERE k=?').bind(k).first();return r?JSON.parse(r.body):null}catch(e){if(noTable(e)||e instanceof SyntaxError)return null;throw e}};
 const setWork=(k,v,at)=>db.prepare('INSERT INTO review_work_v1 (k,at,body) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET at=excluded.at,body=excluded.body').bind(k,at,JSON.stringify(v));
 const endWork=k=>db.prepare('DELETE FROM review_work_v1 WHERE k=?').bind(k);
 const save=(market,day,slot,body,at)=>db.prepare('INSERT OR IGNORE INTO review_pick_v1 (market,day,slot,rule,at,body) VALUES (?,?,?,?,?,?)').bind(market,day,slot,rule.version,at,JSON.stringify(body));
 async function readThemes(){
  let top;try{top=parseThemeList(await json('https://m.stock.naver.com/api/stocks/theme?page=1&pageSize=100')).slice(0,REVIEW.THEMES)}catch{return null}
  const got=await each(top,async t=>({...t,rows:parseThemeStocks(await json('https://m.stock.naver.com/api/stocks/theme/'+t.no+'?page=1&pageSize=100'))}));
  const ok=got.filter(t=>t?.rows.length).map(t=>({name:t.name,rate:t.rate,codes:t.rows.map(x=>x.code),up:t.rows.filter(x=>x.rate>0).length,count:t.rows.length,rows:t.rows}));
  return ok.length?ok:null;
 }
 // 한국: 5분 기록 요약 + 오늘 오르는 테마의 종목(전날 거래대금 100위 밖에서 뜬 종목을 놓치지 않게).
 async function recordKr(slot,day,{t=null,last=false,at}={}){
  await ensure();if(await has('KR',day,slot))return 'done';
  const s=await db.prepare('SELECT t,last FROM krx_tick_sum_v1 WHERE day=?').bind(day).first();if(!s||(t?s.t!==t:s.t<'1530'))return 'no-ticks';
  const sum=JSON.parse(s.last),themes=await readThemes();if(!themes&&!last)return 'retry';
  const base=new Map();for(const [code,x] of Object.entries(sum))if(CODE.test(code)&&x[4]===s.t)base.set(code,{code,price:x[0],rate:x[1],value:x[2],high:x[5]});
  const all=[...base.values()].filter(x=>x.rate!==null),up=all.length?r2(all.filter(x=>x.rate>0).length/all.length*100):null;
  // 5분 기록에 없는 테마 종목은 등락률 기준을 넘은 것만 한 번 조회해 값·거래대금·오늘 고가를 받는다.
  const out=[...new Map((themes||[]).flatMap(x=>x.rows).filter(x=>!base.has(x.code)&&x.rate>=rule.gate.rate).map(x=>[x.code,x])).values()].sort((a,b)=>b.rate-a.rate).slice(0,20).map(x=>x.code);
  if(out.length)try{const j=await json('https://polling.finance.naver.com/api/realtime/domestic/stock/'+out.join(','));for(const o of j?.datas||[]){const x=parseLive(o,day);if(x&&out.includes(x.code))base.set(x.code,x)}}catch{}
  const codes=[...base.values()].filter(x=>x.rate>=rule.gate.rate&&x.value>=rule.gate.KR).map(x=>x.code),stat=new Map();
  for(let i=0;i<codes.length;i+=REVIEW.STAT){const part=codes.slice(i,i+REVIEW.STAT);
   const r=await db.prepare(`SELECT code,day,name,high,h60p,v20,n FROM krx_stat2_v1 WHERE code IN (${part.map(()=>'?').join(',')})`).bind(...part).all();for(const x of r?.results||[])stat.set(x.code,x)}
  // ETF는 일봉 지표 표에 없어 빠진다. 60일 고점(참고값)은 지표의 마지막 날 고가까지 넣어 '오늘을 뺀' 최고가로 만든다.
  const h19=await priorHighs(db,codes.filter(c=>stat.has(c)),day);
  const rows=codes.filter(c=>stat.has(c)).map(c=>{const x=base.get(c),k=stat.get(c),h60=k.h60p>0&&k.n>60?(k.day<day?Math.max(k.h60p,k.high||0):k.h60p):null;return {...x,name:clean(k.name,30)||c,base:k.v20,h19:h19.get(c)??null,h60}});
  const {list,passed}=buildPicks({rows,market:'KR',themes,max:REVIEW.KR_MAX,rule}),keep=list.filter(x=>x.kind>0||!sum[x.code]).slice(0,REVIEW.PIN_MAX);
  await db.batch([save('KR',day,slot,{t:s.t,up,names:all.length,passed,themes:themes?themes.map(x=>[x.name,x.rate,x.up,x.count]):null,picks:list.map(packPick)},at),
   ...keep.map(x=>db.prepare('INSERT OR IGNORE INTO krx_pin_v1 (day,code) VALUES (?,?)').bind(day,x.code))]);
  return 'picked:'+list.filter(x=>x.kind>0).length;
 }
 // 그날 장 결과(뉴스 전망을 채점할 때 견줄 값): 코스피·코스닥 등락률, 오른 종목 비율, 테마 전체 등락률. 선정 기준과 상관없이 하루 한 줄.
 async function recordDay(day,at){
  await ensure();if(await db.prepare('SELECT 1 AS ok FROM review_day_v1 WHERE day=?').bind(day).first())return 'done';
  const s=await db.prepare('SELECT t,last FROM krx_tick_sum_v1 WHERE day=?').bind(day).first();if(!s||s.t<'1530')return 'no-ticks';
  const [KOSPI,KOSDAQ]=await each(['KOSPI','KOSDAQ'],async n=>parseIndexRate(await json('https://polling.finance.naver.com/api/realtime/domestic/index/'+n),day));
  if(KOSPI===null||KOSDAQ===null)return 'retry';
  const themes=[];try{for(let page=1;page<=REVIEW.THEME_PAGES;page++){const got=parseThemeRates(await json('https://m.stock.naver.com/api/stocks/theme?page='+page+'&pageSize=100'));themes.push(...got);if(got.length<90)break}}catch{return 'retry'}
  if(!themes.length)return 'retry';
  const all=Object.values(JSON.parse(s.last)).filter(x=>x[4]===s.t&&x[1]!==null),up=all.length?r2(all.filter(x=>x[1]>0).length/all.length*100):null;
  await db.prepare('INSERT OR IGNORE INTO review_day_v1 (day,at,body) VALUES (?,?,?)').bind(day,at,JSON.stringify({up,names:all.length,index:{KOSPI,KOSDAQ},themes:[...new Map(themes).entries()]})).run();return 'saved';
 }
 const yahoo=async(symbol,range)=>parseYahooBars(await json('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?range='+range+'&interval=1d&includePrePost=false',{'User-Agent':'Mozilla/5.0'}));
 // 차트는 한 번 실행에 CHARTS개만 풀고(무료 CPU 한도) 필요한 값만 w.got에 모은다. 못 받은 것은 뒤로 돌리고, 하나도 못 받았으면 REST만큼 쉰다.
 async function chartStep(w,range,at,pickup){
  const part=w.left.slice(0,REVIEW.CHARTS),got=await each(part,async s=>pickup(s,await yahoo(s,range))),miss=part.filter((_,i)=>!got[i]);
  part.forEach((s,i)=>{if(got[i])w.got[s]=got[i]});w.left=[...w.left.slice(part.length),...miss];w.next=miss.length&&miss.length===part.length?at+REVIEW.REST:0;
 }
 const usHigh=(old,n)=>old.length>=n?Math.max(...old.slice(-n).map(b=>b.high??b.close)):null;
 function usStats(m,day){
  const old=[...m].filter(([d])=>d<day).sort((a,b)=>a[0]<b[0]?-1:1).map(e=>e[1]),v20=old.slice(-20).filter(b=>b.volume>0);
  return {h19:usHigh(old,19),h60:usHigh(old,60),high:m.get(day)?.high??null,base:v20.length===20?v20.reduce((a,b)=>a+b.close*b.volume,0)/20:null};
 }
 // 미국: 정규장 마감 값으로 하루 한 번. 첫 실행은 목록만, 다음 실행부터 차트를 나눠 받고 다 모이면 남긴다. 5분 기록이 없어 장중 규칙은 비교하지 않는다.
 // last: 오늘 마지막 기회. 하나라도 받았으면 못 받은 종목은 '모름'으로 두고 남긴다.
 async function recordUs(day,at,{last=false}={}){
  await ensure();if(await has('US',day,'close'))return 'done';if(typeof usRead!=='function')return 'no-source';
  const w=await workOf('US-pick');if(w&&w.day===day&&w.rule===rule.version){
   if(!(last&&Object.keys(w.got).length)){if(w.next>at)return 'rest';await chartStep(w,'6mo',at,(s,m)=>m&&usStats(m,day))}
   if(w.left.length&&!(last&&Object.keys(w.got).length)){await setWork('US-pick',w,at).run();return w.next?'rest':'charts:'+Object.keys(w.got).length}
   return finishUs(day,w,at);
  }
  const v=await usRead();if(v?.status!=='ok'||!Array.isArray(v.rows)||usAfterClose(v.at).day!==day||!(usAfterClose(v.at).after>=5))return 'wait';
  const all=v.rows.filter(x=>x.t!=='ETF'&&SYMBOL.test(x.s)&&(!x.at||usAfterClose(x.at).day===day)).map(x=>({code:x.s,name:clean(x.n,40)||x.s,price:x.p,rate:x.c,value:x.p*x.v}));
  if(!all.length)return 'wait';
  const pass=orderLeaders(all.filter(x=>x.rate>=rule.gate.rate&&x.value>=rule.gate.US)),look=pass.slice(0,REVIEW.US_MAX).map(({code,name,price,rate,value})=>({code,name,price,rate,value}));
  const fresh={day,rule:rule.version,src:v.src||'Y',names:all.length,passed:pass.length,rows:look,left:look.map(x=>x.code),got:{},next:0};
  if(!look.length)return finishUs(day,fresh,at);
  await setWork('US-pick',fresh,at).run();return 'list:'+look.length;
 }
 async function finishUs(day,w,at){
  const none={h19:null,h60:null,high:null,base:null},{list}=buildPicks({rows:w.rows.map(x=>({...x,...(w.got[x.code]||none)})),market:'US',max:REVIEW.US_MAX,rule});
  await db.batch([save('US',day,'close',{t:'close',src:w.src,names:w.names,passed:w.passed,themes:null,picks:list.map(packPick)},at),endWork('US-pick')]);
  return 'picked:'+list.filter(x=>x.kind>0).length;
 }
 // ── 채점 ──
 async function open(market,today){
  await ensure();const from=new Date(Date.parse(today+'T00:00:00Z')-REVIEW.LOOK_BACK*DAY).toISOString().slice(0,10);
  const [p,g]=await db.batch([db.prepare('SELECT day,slot FROM review_pick_v1 WHERE market=? AND day>=? ORDER BY day').bind(market,from),db.prepare('SELECT day,slot,step FROM review_grade_v1 WHERE market=? AND day>=?').bind(market,from)]);
  const got=new Set((g?.results||[]).map(x=>x.day+x.slot+x.step));
  return (p?.results||[]).flatMap(x=>(x.slot==='10'?['d0','d1','d5']:['d1','d5']).filter(s=>!got.has(x.day+x.slot+s)).map(step=>({...x,step})));
 }
 const picksOf=async(market,x)=>{const r=await db.prepare('SELECT body FROM review_pick_v1 WHERE market=? AND day=? AND slot=?').bind(market,x.day,x.slot).first();const b=JSON.parse(r.body);return {t:b.t,picks:b.picks.map(p=>({code:p[0],price:p[2]}))}};
 const saveGrade=(market,x,rows,extra,at)=>db.prepare('INSERT OR IGNORE INTO review_grade_v1 (market,day,slot,step,at,body) VALUES (?,?,?,?,?,?)').bind(market,x.day,x.slot,x.step,at,JSON.stringify({...extra,rows}));
 async function gradeKr(today,closed,at){
  const todo=await open('KR',today);if(!todo.length)return 'none';
  const first=todo.find(x=>x.step==='d0'&&(x.day<today||closed));
  if(first){
   const {t,picks}=await picksOf('KR',first),codes=picks.map(p=>p.code),by={};
   if(codes.length){const r=await db.prepare(`SELECT code,t,price FROM krx_tick_v1 WHERE day=? AND code IN (${codes.map(()=>'?').join(',')}) ORDER BY code,t`).bind(first.day,...codes).all();for(const x of r?.results||[])(by[x.code]??=[]).push([x.t,x.price])}
   await saveGrade('KR',first,picks.map(p=>[p.code,...(dayPlan(by[p.code]||[],t,p.price)||Array(GRADE_FIELDS.d0.length-1).fill(null))]),{},at).run();return 'd0:'+first.day;
  }
  // 거래일은 5분 기록이 있는 날과 일봉이 있는 날을 합쳐 센다. 그 사이에 일봉이 아직 없는 날이 있으면 기다린다(하루를 건너뛰어 세지 않게).
  const min=todo[0].day,[a,b]=await db.batch([db.prepare('SELECT day FROM krx_tick_day_v1 WHERE day>? ORDER BY day').bind(min),db.prepare('SELECT day FROM krx_bar_day_v1 WHERE day>? ORDER BY day').bind(min)]);
  const bars=new Set((b?.results||[]).map(x=>x.day)),days=[...new Set([...(a?.results||[]).map(x=>x.day),...bars])].sort();
  for(const x of todo.filter(x=>x.step!=='d0')){
   const n=x.step==='d1'?1:5,next=days.filter(d=>d>x.day).slice(0,n);if(next.length<n||!next.every(d=>bars.has(d)))continue;
   const {picks}=await picksOf('KR',x),codes=picks.map(p=>p.code),by=new Map();
   if(codes.length){const r=await db.prepare(`SELECT day,code,open,high,low,close,rate FROM krx_bar_v1 WHERE day IN (${next.map(()=>'?').join(',')}) AND code IN (${codes.map(()=>'?').join(',')})`).bind(...next,...codes).all();for(const k of r?.results||[])by.set(k.day+k.code,k)}
   await saveGrade('KR',x,codes.map(c=>[c,...laterDays(next.map(d=>{const k=by.get(d+c);return k?{open:k.open,high:k.high,low:k.low,close:k.close,prev:k.close/(1+k.rate/100)}:null}))]),{to:next.at(-1)},at).run();return x.step+':'+x.day;
  }
  return 'wait';
 }
 async function gradeUs(done,at){
  const todo=await open('US',done);
  for(const x of todo){
   const next=usNextDays(x.day,x.step==='d1'?1:5);if(next.at(-1)>done)continue;
   const {picks}=await picksOf('US',x),id=x.day+x.slot+x.step,old=await workOf('US-grade'),w=old?.id===id?old:{id,left:picks.map(p=>p.code),got:{},next:0};
   if(w.next>at)return 'rest';const late=Date.parse(done+'T00:00:00Z')-Date.parse(next.at(-1)+'T00:00:00Z')>=REVIEW.GIVE_UP_DAYS*DAY;
   if(w.left.length)await chartStep(w,'3mo',at,(s,m)=>{const seq=[x.day,...next].map(d=>m?.get(d)||null);if(!seq[0]||!seq.at(-1))return null;let prev=seq[0].close;return laterDays(seq.slice(1).map(b=>{if(!b)return null;const y={...b,prev};prev=b.close;return y}))});
   if(w.left.length&&!(late&&w.next)){await setWork('US-grade',w,at).run();return w.next?'retry':'part:'+Object.keys(w.got).length}
   await db.batch([saveGrade('US',x,picks.map(p=>[p.code,...(w.got[p.code]||[null,null,null,null])]),{to:next.at(-1)},at),endWork('US-grade')]);return x.step+':'+x.day;
  }
  return 'none';
 }
 // ── 예약 실행 한 번 ── 장중에는 5분 기록이 끝난 뒤에, 그 밖에는 30분에 한 번만 본다.
 async function inMarket(slot,at=now()){
  if(!ruled)return 'no-rule';
  if(slot.t<'1500'?ODD_HOURS[slot.day]:lateClose(slot.day))return slot.t>='1000'&&slot.t<='1020'||slot.t==='1535'?'odd-hours':null;
  if(slot.t>='1000'&&slot.t<='1020')return recordKr('10',slot.day,{t:slot.t,last:slot.t==='1020',at});
  if(slot.t==='1535')return recordKr('close',slot.day,{t:slot.t,at});
  return null;
 }
 async function offMarket(at=now()){
  const k=new Date(at+KST),m=k.getUTCHours()*60+k.getUTCMinutes(),day=k.toISOString().slice(0,10),us=usAfterClose(at),kr=m%30>=10&&m%30<15&&(m>=480&&m<540||m>=940);
  // 미국 마감 뒤(한국 시간 새벽~아침 장 전): 기록을 먼저, 끝났으면 채점. 한국 채점 차례와는 겹치지 않게 한다.
  if(m<REVIEW.US_UNTIL_KST&&!kr){
   if(us.after!==null&&us.after>=REVIEW.US_WAIT){if(ruled){const r=await recordUs(us.day,at,{last:m>=REVIEW.US_LAST_KST});if(r!=='done')return 'us-'+r}if(m%30<5||await workOf('US-grade'))return 'us-'+await gradeUs(us.day,at)}
   else if(us.after===null&&usTradingDay(us.day)===false&&k.getUTCHours()===7&&(m%30<5||await workOf('US-grade'))){let d=us.day;do d=new Date(Date.parse(d+'T00:00:00Z')-DAY).toISOString().slice(0,10);while(!usTradingDay(d));return 'us-'+await gradeUs(d,at)}
   return null;
  }
  if(!kr&&!(m%30>=10&&m%30<15&&m>=540))return null;
  const closed=m>=940,week=k.getUTCDay()>0&&k.getUTCDay()<6&&!lateClose(day);
  if(ruled&&closed&&week){const r=await recordKr('close',day,{last:true,at});if(r.startsWith('picked'))return 'kr-'+r}
  if(closed&&week&&await recordDay(day,at)==='saved')return 'kr-day';
  return 'kr-'+await gradeKr(day,closed,at);
 }
 // ── 읽기 ── 최근 기록일 days일(before가 있으면 그 앞). 본문은 글자 그대로 넘기고 화면이 푼다. 표를 만들지 않으며, 아직 표가 없으면 기록 없음이다.
 const rowsOf=async q=>{try{return (await q.all())?.results||[]}catch(e){if(noTable(e))return [];throw e}};
 async function read({market='KR',days=5,before,results}={}){
  if(!['KR','US'].includes(market)||!Number.isInteger(days)||days<1||days>REVIEW.DAYS_MAX||before!==undefined&&!isDay(before)||results!==undefined&&(results!==true||market!=='KR'))return {status:'invalid'};
  const end=before??'9999-12-31';
  if(results){
   const r=await rowsOf(db.prepare('SELECT day,at,body FROM review_day_v1 WHERE day<? ORDER BY day DESC LIMIT ?').bind(end,days)),today=new Date(now()+KST).toISOString().slice(0,10);
   // 5분 기록은 있는데 장 결과가 없는 지난 날: 그날 자정까지 못 받아 다시 채울 수 없다(지나간 테마 등락률은 받을 곳이 없음).
   const missing=r.length?await rowsOf(db.prepare('SELECT day FROM krx_tick_day_v1 t WHERE day>? AND day<? AND day<? AND NOT EXISTS (SELECT 1 FROM review_day_v1 r WHERE r.day=t.day) ORDER BY day DESC').bind(r.at(-1).day,end,today)):[];
   return {status:'ok',market,results:r.map(x=>[x.day,x.at,x.body]),missing:missing.map(x=>x.day)};
  }
  const list=(await rowsOf(db.prepare('SELECT DISTINCT day FROM review_pick_v1 WHERE market=? AND day<? ORDER BY day DESC LIMIT ?').bind(market,end,days))).map(x=>x.day);
  const out={status:'ok',market,rule:ruled?rule.version:null,days:list,more:false,pickFields:PICK_FIELDS,gradeFields:GRADE_FIELDS,picks:[],grades:[]};
  if(!list.length)return out;
  const [p,g,o]=await db.batch([db.prepare('SELECT day,slot,rule,at,body FROM review_pick_v1 WHERE market=? AND day>=? AND day<=? ORDER BY day,slot').bind(market,list.at(-1),list[0]),
   db.prepare('SELECT day,slot,step,at,body FROM review_grade_v1 WHERE market=? AND day>=? AND day<=? ORDER BY day,slot,step').bind(market,list.at(-1),list[0]),
   db.prepare('SELECT day FROM review_pick_v1 WHERE market=? AND day<? LIMIT 1').bind(market,list.at(-1))]);
  out.more=!!o?.results?.length;out.picks=(p?.results||[]).map(x=>[x.day,x.slot,x.rule,x.at,x.body]);out.grades=(g?.results||[]).map(x=>[x.day,x.slot,x.step,x.at,x.body]);return out;
 }
 return Object.freeze({inMarket,offMarket,read,recordKr,recordDay,recordUs,gradeKr,gradeUs});
}

/* MY INVEST V2 — 오늘의 주도주 고르기(홈·TOP20·투자 전략이 같이 쓴다). 조건은 leader-rule-v1.js 한 곳에만 있다.
 * 한국: 서버가 5분마다 모아 둔 하루 기록(krxDayTop, 외부 조회 없음)과 이미 받은 오늘 테마로 고른다.
 * 미국: 이미 받은 미국 목록(us-top-v1) 안에서 등락률·거래대금을 넘은 종목만 일봉을 받아 오늘 고가와 20일 고점을 본다.
 * 모르는 값은 넘은 것으로 치지 않는다. 결과는 이 화면의 기억에만 두고 브라우저에 저장하지 않는다. 매수 신호가 아니다.
 */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const ruleApi=()=>root.MYInvestLeaderRuleV1||(node?require('./leader-rule-v1.js'):null);
const usApi=()=>root.MYInvestUsTopV1||(node?require('./us-top-v1.js'):null);
const radarApi=()=>root.MYInvestLeaderRadarV1||(node?require('./leader-radar-v1.js'):null);
const KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z]{1,5}(?:[.-][A-Z])?$/,fin=v=>typeof v==='number'&&Number.isFinite(v),KST=9*3600000;
// 매매 제안(스윙)이 '최근 주도주'로 함께 보는 거래일 수. 이 규칙을 빼려면 여기만 0으로 바꾼다(판정과 설명 글이 함께 바뀐다).
const RECENT_DAYS=5;
// 같은 목록 안에서 이만큼(분) 넘게 뒤처진 종목은 주도주로 고르지 않는다.
const BEHIND_MIN=15;
const HOLD=5*60000,REST=60*60000,FAIL=60000,THEMES=6,BATCH=6,US_MAX=40;
const pct=(n,d=1)=>fin(n)?(n>0?'+':'')+n.toFixed(d)+'%':'모름';
const eok=w=>w>=1e12?(w/1e12).toFixed(2)+'조 원':Math.round(w/1e8).toLocaleString('ko-KR')+'억 원';
const usd=w=>w>=1e9?(w/1e8).toFixed(1).replace(/\.0$/,'')+'억 달러':Math.round(w/1e4).toLocaleString('ko-KR')+'만 달러';

// 조건 네 가지를 화면 글로(순수). ok: true 충족, false 못 미침, null 모름.
function conditions(f,market){
 const {LEADER_RULE:R}=ruleApi(),e=1e-9,own=market==='US';
 const at=(v,ok)=>v===null?null:ok;
 return [
  {key:'rate',label:'등락률 '+R.gate.rate+'% 이상',ok:at(f.rate,f.rate>=R.gate.rate),text:pct(f.rate)},
  {key:'value',label:own?'거래대금 10억 달러 이상':'거래대금 1천억 원 이상',ok:at(f.value,f.value>=R.gate[market]),text:f.value===null?'모름':own?usd(f.value):eok(f.value)},
  {key:'gapDay',label:'오늘 고가의 '+R.near.gapDay+'% 안',ok:at(f.gapDay,f.gapDay>=-R.near.gapDay-e),text:f.gapDay===null?'모름':f.gapDay>=-0.05?'오늘 고가':'고가보다 '+pct(f.gapDay)},
  {key:'gap20',label:'20일 고점의 '+R.near.gap20+'% 안',ok:at(f.gap20,f.gap20>=-R.near.gap20-e),text:f.gap20===null?'모름':f.gap20>=-0.05?'20일 고점':'고점보다 '+pct(f.gap20)}
 ];
}
// 한 종목 판정(순수). 화면마다 따로 판정하지 않고 모두 이것을 쓴다.
function judge(raw,market){
 const A=ruleApi(),f=A.features(raw),hit=A.judgeLeader(f,market),conds=conditions(f,market);
 return {f,conds,pass:!!hit,leader:hit?.leader===true,unknown:conds.filter(c=>c.ok===null).map(c=>c.key),met:conds.filter(c=>c.ok).length};
}
// 확정 일봉(오래된 날 → 최근 날, {o,h,l,c,v})만 있는 종목: 마지막 봉을 '오늘'로 본다. 거래대금은 종가 × 거래량 추정.
function judgeBars(bars,market){
 if(!Array.isArray(bars)||bars.length<21)return null;
 const last=bars.at(-1),prev=bars.at(-2),before=bars.slice(-20,-1).map(b=>b.h);
 return judge({price:last.c,rate:prev.c>0?(last.c/prev.c-1)*100:null,value:last.v>0?last.c*last.v:null,h19:before.every(x=>x>0)?Math.max(...before):null,high:last.h},market);
}
// 오늘 테마 → 대장주를 정할 재료(순수). 많이 오른 테마부터 6개만(선정 기록과 같다).
function themeList(themes){
 return (Array.isArray(themes)?themes:[]).filter(t=>t&&fin(t.rate)&&Array.isArray(t.rows)).slice().sort((a,b)=>b.rate-a.rate).slice(0,THEMES).map(t=>{
  const rows=t.rows.filter(r=>KR.test(String(r?.code||''))&&fin(r.rate));
  return {name:String(t.name||''),rate:t.rate,codes:rows.map(r=>String(r.code)),up:rows.filter(r=>r.rate>0).length,count:rows.length}});
}
const finish=(rows,market,themes)=>{
 const A=ruleApi(),list=A.orderLeaders(rows),lead=list.filter(x=>x.leader),tops=themes?A.topOfThemes(lead,themes):new Map();
 for(const x of list){const in_=(themes||[]).filter(t=>t.codes.includes(x.code)).map(t=>t.name),own=tops.get(x.code);x.top=own||'';x.themes=own?[own,...in_.filter(n=>n!==own)]:in_}
 // 같은 회사(미국의 A주·C주)는 순위가 앞선 것만.
 const only=radarApi()?.uniqueStocks?.(lead).map(r=>r.x)??lead;only.forEach((x,i)=>{x.rank=i+1});
 return {list,leaders:only};
};
const minuteOf=t=>{const s=String(t??'');return /^\d{4}$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(2)):null};
// 하루 기록 + 테마 → 한국 결과(순수). 이름이 없는 줄은 ETF라 뺀다. 종목마다 자기 기록 시각(t)을 지니고, 목록의 t는 가장 늦은 시각이다.
function krResult(d,themes){
 const F=Array.isArray(d?.fields)?d.fields:[],rows=(Array.isArray(d?.rows)?d.rows:[]).map(r=>Object.fromEntries(F.map((k,i)=>[k,r[i]]))).filter(x=>KR.test(String(x.code||''))&&x.name);
 const T=themeList(themes),seen=[],missing=rows.filter(x=>!fin(x.price)).length;let t='';
 for(const x of rows){if(!fin(x.price))continue;if(minuteOf(x.t)!==null&&String(x.t)>t)t=String(x.t);
  const j=judge({price:x.price,rate:x.rate,value:x.value,base:x.v20,h19:x.h19,high:x.hi},'KR');seen.push({code:x.code,name:x.name,market:'KR',price:x.price,rate:x.rate,value:x.value,high:x.hi,h19:x.h19,t:minuteOf(x.t)===null?'':String(x.t),...j})}
 const end=minuteOf(t);let behind=0;
 for(const x of seen){x.behind=end!==null&&(minuteOf(x.t)===null||end-minuteOf(x.t)>BEHIND_MIN);if(x.behind&&x.pass)behind++}
 const {list,leaders}=finish(seen.filter(x=>x.pass&&!x.behind),'KR',T);
 return {market:'KR',day:String(d?.day||''),t,list,leaders,all:new Map([...seen,...list].map(x=>[x.code,x])),passed:list.length,unknown:list.filter(x=>x.unknown.length).length,missing,behind,left:0,themed:T.length>0};
}
// 미국 목록이 어느 정규장 값인지. 행에 시각이 없는 예비 목록은 받은 시각과 달력으로 정한다.
function usDay(v){
 const A=usApi(),own=A.tradeDay(v);if(own)return own;if(!fin(v?.at))return null;
 const n=A.nyTime(v.at),d=new Date(n.day+'T00:00:00Z'),iso=()=>d.toISOString().slice(0,10);
 if(n.m<570||!A.closing(n.day).close)do d.setUTCDate(d.getUTCDate()-1);while(!A.closing(iso()).close);
 return iso();
}
const chartUrl=code=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(code.replace('.','-'))+'?interval=1d&range=3mo';
// 공개 시세 답 → {at, day, px, high, bars}. 종목·통화·시간대가 다르거나 형식이 바뀌면 null.
function parseChart(text,code,t){
 let j;try{j=JSON.parse(text)}catch{return null}
 const x=j?.chart?.result?.[0],m=x?.meta,q=x?.indicators?.quote?.[0];
 if(!q||!Array.isArray(x.timestamp)||String(m?.symbol||'').toUpperCase()!==code.replace('.','-')||m.currency!=='USD'||m.exchangeTimezoneName!=='America/New_York')return null;
 const bars=[];x.timestamp.forEach((s,i)=>{const h=q.high?.[i];if(fin(s)&&h>0)bars.push([new Date(s*1000).toISOString().slice(0,10),h])});
 return {at:t,day:fin(m.regularMarketTime)?usApi().nyTime(m.regularMarketTime*1000).day:null,px:m.regularMarketPrice>0?m.regularMarketPrice:null,high:m.regularMarketDayHigh>0?m.regularMarketDayHigh:null,bars};
}
// 그 거래일의 오늘 고가와 앞선 19거래일 최고가. 날짜가 맞지 않으면 모름(null).
function usHighs(e,day){
 if(!e||!day)return {price:null,high:null,h19:null};
 const own=e.bars.filter(b=>b[0]===day).map(b=>b[1]),same=e.day===day,before=[...new Map(e.bars.filter(b=>b[0]<day)).values()].slice(-19);
 return {price:same?e.px:null,high:same&&e.high?e.high:own.length?Math.max(...own):null,h19:before.length===19?Math.max(...before):null};
}
function usPool(v,day){
 const A=ruleApi(),R=A.LEADER_RULE.gate,near=usApi().nyTime;
 return A.orderLeaders(v.rows.filter(x=>!x.etf&&US.test(x.code)&&x.rate>=R.rate&&x.usd>=R.US&&!(x.at&&day&&near(x.at).day!==day)).map(x=>({code:x.code,name:x.name,market:'US',price:x.price,rate:x.rate,value:x.usd,leader:false})));
}
const whyText=c=>c==='NOT_RELAY'?'주도주는 개발 중계로 연결했을 때만 볼 수 있어요.':/AUTH|로그인/.test(c)?'로그인 후 표시돼요.':/SCOPE_BLOCKED|BAD_REQUEST/.test(c)?'서버에 새 주도주 기준이 아직 올라가지 않았어요.':/EMPTY/.test(c)?'오늘 5분 기록이 아직 없어요.':/BUSY|RATE_LIMIT|COOLDOWN/.test(c)?'서버가 붐벼 받지 못했어요. 잠시 뒤 다시 확인해요.':'받지 못했어요. 잠시 뒤 다시 확인해요.';
function create({post,read,top,now=()=>Date.now()}={}){
 const held={KR:null,US:null},busy={KR:null,US:null},charts=new Map();
 const krOpen=()=>{if(root.MYInvestMarketRestV1?.off?.('KR',now()))return false;const d=new Date(now()+KST),m=d.getUTCHours()*60+d.getUTCMinutes(),w=d.getUTCDay();return w>0&&w<6&&m>=535&&m<950};
 const keep=(market,value,key)=>{held[market]={at:now(),key,value:Object.freeze({...value,received:now()})};return held[market].value};
 // 테마만 새로 왔으면 받아 둔 하루 기록으로 다시 고르기만 한다(서버에 묻지 않는다).
 const again=(h,themes,key)=>{const {received,note,failed}=h.value;h.key=key;h.value=Object.freeze({ok:true,...krResult(h.raw,themes),received,...(failed?{note,failed}:{})});return h.value};
 // 실패하면 앞서 받은 결과를 까닭과 함께 그대로 둔다(기준 시각이 함께 보인다).
 const lose=(market,code,key)=>{const {value:old,raw,asked}=held[market]||{};const v=keep(market,old?.ok?{...old,note:whyText(code),failed:true}:{ok:false,market,msg:whyText(code),failed:true},key);Object.assign(held[market],{raw,asked});return v};
 function codesOf(themes){const R=ruleApi().LEADER_RULE.gate,won=radarApi()?.amountWon;
  return [...new Set((Array.isArray(themes)?themes:[]).flatMap(t=>t?.rows||[]).filter(r=>KR.test(String(r?.code||''))&&r.rate>=R.rate&&won?.(r)>=R.KR).map(r=>String(r.code)))].slice(0,100).sort()}
 async function kr({themes=[],force=false}={}){
  const h=held.KR,codes=codesOf(themes),key=themeList(themes).map(t=>t.name+t.rate).join('|')+'/'+codes.length;
  // 처음에 테마 없이 받았다면, 테마가 온 뒤 테마 종목까지 한 번 더 묻는다.
  if(h&&!force&&now()-h.at<(h.value.failed?FAIL:krOpen()?HOLD:REST)&&(h.value.failed||h.asked||!codes.length))return !h.raw||key==='/0'||key===h.key?h.value:again(h,themes,key);
  if(busy.KR)return busy.KR;
  // krxDayTop은 중계에만 있다. 직접 연결(GAS)이면 답할 곳이 없으므로 요청하지 않는다(us-top-v1과 같은 규칙).
  let direct=false;if(!post)try{direct=root.DashboardTransport?.isRelay?.()===false}catch{}
  if(direct)return lose('KR','NOT_RELAY',key);
  busy.KR=(async()=>{const fn=post||(typeof extPost==='function'?extPost:root.extPost);
   try{if(typeof fn!=='function')throw Object.assign(Error('NO_TRANSPORT'),{code:'NO_TRANSPORT'});
    const d=await fn('krxDayTop',{...(codes.length?{codes}:{}),lead:true});
    if(!Array.isArray(d?.fields)||!d.day)return lose('KR',d?.code||d?.error||'EMPTY',key);
    const v=keep('KR',{ok:true,...krResult(d,themes)},key);Object.assign(held.KR,{raw:{day:d.day,fields:d.fields,rows:d.rows},asked:codes.length>0});return v;
   }catch(e){return lose('KR',String(e?.diagnostic?.code||e?.code||e?.message||''),key)}finally{busy.KR=null}})();
  return busy.KR;
 }
 const doneFor=(e,day,live)=>e&&(e.bad?now()-e.at<HOLD:now()-e.at<HOLD||!live&&e.day===day&&usApi().nyTime(e.at).day!==day||!live&&e.day===day&&usApi().nyTime(e.at).m>=usApi().closing(day).close+15);
 // need: 이만큼 찾으면 멈춘다(홈 3, TOP20 20). '종합' 순서대로 확인하므로 앞의 결과는 더 많이 찾아도 바뀌지 않는다.
 async function us({need=3,force=false}={}){
  while(busy.US){const v=await busy.US;if(!force&&(v.failed||!v.ok||v.leaders.length>=need||!v.left))return v;force=false}
  const h=held.US;if(h&&!force&&now()-h.at<(h.value.failed?FAIL:HOLD)&&(!h.value.ok||h.value.failed||h.value.leaders.length>=need||!h.value.left))return h.value;
  busy.US=(async()=>{
   try{
    const v=await (top||usApi().shared).load({force});if(!v?.ok)return held.US?.value?.ok?lose('US','NETWORK',''):keep('US',{ok:false,market:'US',msg:v?.message||'미국 목록을 받지 못했어요.',failed:true},'');
    const day=usDay(v),live=usApi().marketState(v,now()).live,pool=usPool(v,day),limit=Math.min(pool.length,US_MAX),fn=read||(typeof getTxt==='function'?getTxt:root.getTxt);
    let i=0,code='',found=0;const seen=[];
    while(i<limit&&found<need){
     const part=pool.slice(i,i+BATCH),ask=part.filter(x=>!doneFor(charts.get(x.code),day,live));let stop='';
     if(ask.length&&typeof fn!=='function'){code='NO_TRANSPORT';break}
     const got=await Promise.all(ask.map(async x=>{try{return parseChart(await fn(chartUrl(x.code),{onReadError:e=>{stop=e?.code||stop}}),x.code,now())}catch{return null}}));
     const halt=/RATE_LIMIT|BUSY|COOLDOWN|AUTH|DENIED|CLOSED/.test(stop)||ask.length>1&&got.every(e=>!e);
     got.forEach((e,k)=>{if(e)charts.set(ask[k].code,e);else if(!halt)charts.set(ask[k].code,{bad:true,at:now(),bars:[],day:null,px:null,high:null})});
     while(charts.size>200)charts.delete(charts.keys().next().value);
     if(halt){code=stop||'NETWORK';break}
     for(const x of part){const g=usHighs(charts.get(x.code),day),j=judge({price:g.price??x.price,rate:x.rate,value:x.value,h19:g.h19,high:g.high},'US');seen.push({...x,high:g.high,h19:g.h19,...j});if(j.leader)found++}
     i+=part.length;
    }
    // 확인한 만큼은 '종합' 순 그대로 두고, 확인하지 못한 종목 수를 함께 알린다.
    const lead=seen.filter(x=>x.leader),only=radarApi()?.uniqueStocks?.(lead).map(r=>r.x)??lead;only.forEach((x,k)=>{x.rank=k+1;x.top='';x.themes=[]});
    const list=[...lead,...seen.filter(x=>!x.leader)];
    return keep('US',{ok:true,market:'US',day:day||'',listAt:v.at,from:{at:v.at,rows:[{at:v.rows.reduce((a,x)=>x.at>a?x.at:a,0)||null}]},stale:!!v.stale,state:usApi().marketState(v,now()).text,live,list,leaders:only,all:new Map(seen.map(x=>[x.code,x])),passed:pool.length,unknown:seen.filter(x=>x.unknown.length).length,missing:0,left:limit-i,themed:false,...(code?{failed:true,note:whyText(code)}:{})},'');
   }catch(e){return lose('US',String(e?.code||e?.message||''),'')}finally{busy.US=null}})();
  return busy.US;
 }
 const peek=market=>held[market]?.value||null;
 return {kr,us,peek,find:(market,code)=>peek(market)?.all?.get(code)||null};
}
// 미국 장 상태는 고른 때의 것을 들고 있지 않고, 묻는 때의 시각으로 다시 본다(장이 끝나면 '정규장'이 아니다).
const usNow=(v,t)=>v.from?usApi().marketState(v.from,t):{live:!!v.live,text:v.state||''};
// 언제 값인지 한 줄. 오늘이 아니거나 오래되면 그대로 드러낸다.
function basisText(v,t=Date.now()){
 if(!v?.ok)return '';
 if(v.market==='US')return (v.stale?'지난 목록 · ':'')+usNow(v,t).text+(v.day?' · '+v.day.slice(5).replace('-','/')+' 미국장':'')+' 기준';
 const today=new Date(t+KST).toISOString().slice(0,10),clock=/^\d{4}$/.test(v.t)?v.t.slice(0,2)+':'+v.t.slice(2):'';
 return (v.day===today?'오늘':v.day.slice(5).replace('-','/'))+(clock?' '+clock:'')+' 5분 기록 기준'+(v.day===today?'':'(지난 거래일 값)');
}
// 오늘 값이 아니거나, 장중인데 15분 넘게 묵은 값인지. 화면에 기준 시각을 드러낼지 정한다.
function late(v,t=Date.now()){
 if(!v?.ok)return false;const k=new Date(t+KST),m=k.getUTCHours()*60+k.getUTCMinutes();
 if(v.market==='US')return !!v.stale||!usNow(v,t).live;
 if(v.day!==k.toISOString().slice(0,10)||!/^\d{4}$/.test(v.t))return true;
 return Math.min(m,930)-(Number(v.t.slice(0,2))*60+Number(v.t.slice(2)))>15;
}
// 하나도 없거나 덜 확인했을 때의 설명.
function countText(v){
 if(!v?.ok)return v?.msg||'';
 const out=[];
 if(!v.leaders.length)out.push(v.passed?'등락률과 거래대금을 넘은 '+v.passed+'종목 가운데 네 조건을 모두 채운 종목이 없어요.':'등락률과 거래대금을 넘은 종목이 없어요.');
 if(v.unknown)out.push('고가를 몰라 뺀 종목 '+v.unknown+'개.');
 if(v.behind)out.push('기록이 '+BEHIND_MIN+'분 넘게 늦어 뺀 종목 '+v.behind+'개.');
 if(v.missing)out.push('5분 기록에 없어 못 본 종목 '+v.missing+'개.');
 if(v.left&&v.failed)out.push('아직 확인하지 못한 종목 '+v.left+'개.');
 if(v.note)out.push(v.note);
 return out.join(' ');
}
const METHOD=Object.freeze([
 '주도주: 등락률 2% 이상, 거래대금 1천억 원 이상(미국은 10억 달러), 현재가가 오늘 고가의 3% 안, 현재가가 20일 고점의 3% 안. 네 조건을 모두 채운 종목입니다. ETF는 뺍니다.',
 '순서: 등락률과 거래대금을 넘은 종목 안에서 두 순위를 평균한 \'종합\' 순입니다.',
 '대장주: 관련주도 절반 넘게 오르는 테마(많이 오른 6개)에서 거래대금이 가장 큰 주도주입니다. 테마 자료가 있는 한국만 표시합니다.',
 ...(RECENT_DAYS>0?['투자 전략의 매매 제안은 여기에 없는 종목도 봅니다: 오늘 고점에서 밀린 종목과, 스윙은 최근 '+RECENT_DAYS+'거래일 안에 네 조건을 채웠던 종목. 제목에 따로 적습니다.']:['투자 전략의 매매 제안은 오늘 고점에서 밀린 종목도 함께 봅니다. 제목에 따로 적습니다.']),
 '이 조합의 성적은 아직 재 보지 않았습니다. 고가를 모르는 종목은 넣지 않습니다.'
]);
const shared=create();
const api=Object.freeze({METHOD,RECENT_DAYS,conditions,judge,judgeBars,themeList,krResult,usDay,parseChart,usHighs,usPool,basisText,late,countText,create,shared});
if(node)module.exports=api;else root.MYInvestLeaderPickV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);

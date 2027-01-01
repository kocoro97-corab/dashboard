/* MY INVEST V2 — 매매 제안 카드(투자 전략·종목 분석이 같이 쓴다).
 * 이미 받은 자료만 모아 계산한다: 주도주 판정(leader-pick-v1), 매수·손절·매도 가격(leader-radar-v1의 plan), 받아 둔 시세(quote-hub-v1).
 * 새 조회도 저장도 하지 않는다. 장중 값이 없거나 15분 넘게 묵었으면 '마감 기준'·'지난 값'으로 드러내고 지금 살 자리처럼 적지 않는다.
 * 규칙으로 계산한 제안이며 수익이 검증된 기준이 아니다.
 */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const pickApi=()=>root.MYInvestLeaderPickV1||(node?require('./leader-pick-v1.js'):null);
const ruleApi=()=>root.MYInvestLeaderRuleV1||(node?require('./leader-rule-v1.js'):null);
const radarApi=()=>root.MYInvestLeaderRadarV1||(node?require('./leader-radar-v1.js'):null);
const usApi=()=>root.MYInvestUsTopV1||(node?require('./us-top-v1.js'):null);
const KR=/^[0-9][0-9A-Z]{5}$/,KST=9*3600000,fin=v=>typeof v==='number'&&Number.isFinite(v);
// 오늘 저가를 본 시각이 LIVE_MS보다 늦으면 어디까지 본 값인지 기준 줄에 적고, LOW_LATE_MS보다 늦으면 모른다고 알린다.
// 국내 일봉은 20분쯤 늦게 오는 원천이 있고 5분마다 다시 받으므로, 정상으로 늦은 자료에 경고가 늘 붙지 않게 30분으로 둔다.
// 다만 가격이 손절가 위 NEAR_STOP% 안이면 그 사이 이미 깼을 수 있으므로 LIVE_MS부터 바로 알린다.
const LIVE_MS=15*60000,LOW_LATE_MS=30*60000,NEAR_STOP=1;
const kday=t=>new Date(t+KST).toISOString().slice(0,10),kmin=t=>{const d=new Date(t+KST);return d.getUTCHours()*60+d.getUTCMinutes()};
const hm=m=>{const x=((Math.round(m)%1440)+1440)%1440;return String(Math.floor(x/60)).padStart(2,'0')+':'+String(x%60).padStart(2,'0')};
const md=d=>typeof d==='string'&&d.length>=10?d.slice(5,10).replace('-','/'):'';
const kstText=(t,now)=>(kday(t)===kday(now)?'':md(kday(t))+' ')+hm(kmin(t));

// 장 시간(순수). 판단 시작·마감 전 정리 시각은 한국 시각 글자로 준다. 휴장·시간 밖이면 open:false.
function clock(market,now){
 if(market==='US'){
  const A=usApi();if(!A)return {open:false,known:false,early:false,late:false,day:null,end:null};
  const n=A.nyTime(now),c=A.closing(n.day).close,close=c||960,at=m=>hm(kmin(now)+m-n.m);
  return {open:c>0&&n.m>=570&&n.m<c,known:true,day:n.day,end:now+(close-n.m)*60000,early:n.m<620,late:n.m>=close-60,from:at(620),to:at(630),done:at(close-10),note:'한국 시각'};
 }
 const m=kmin(now),day=kday(now),w=new Date(now+KST).getUTCDay(),state=root.MyInvestKrxSavedClosePanel?.sessionState?.(now);
 // 1월 첫 거래일처럼 늦게 여는 날은 여는 시각에서 50분 뒤부터 10분 동안 판단한다. 닫는 시각은 그대로다.
 const start=root.MyInvestKrxSavedClosePanel?.openMinute?.(day)??540,open=state==='regular'||state==='closed'?state==='regular':w>0&&w<6&&m>=start&&m<930;
 return {open,known:state==='regular'||state==='closed',day,end:Date.parse(day+'T15:30:00+09:00'),early:m<start+50,late:m>=870,from:hm(start+50),to:hm(start+60),done:'15:20',note:''};
}
const fundType=symbol=>{
 try{if(KR.test(symbol)){const m=typeof EXT_MASTER!=='undefined'?EXT_MASTER:root.EXT_MASTER;return m?.byCode?.get?.(symbol)?.type==='ETF'}
  return root.InstrumentNames?.lookup?.(symbol)?.type==='ETF'}catch{return false}
};
// 같은 봉 자료로 '최근에 주도주였는지'를 본다(마감된 봉만, 새 조회 없음).
function lastLeader(bars,market,dates,skip,n){
 const P=pickApi();
 for(let i=bars.length-skip,k=0;i>=21&&k<n;i--,k++)if(P.judgeBars(bars.slice(0,i),market)?.leader)return {day:dates?.length===bars.length?dates[i-1]:null};
 return null;
}
// 계좌 여러 곳에 있으면 수량으로 평균한 평단('오늘 볼 것'과 같은 방법).
function ownedOf(holdings,currency){
 const rows=(Array.isArray(holdings)?holdings:[]).filter(h=>h&&fin(h.quantity)&&h.quantity>0&&fin(h.avgPrice)&&h.avgPrice>0&&(!h.currency||h.currency===currency));
 const q=rows.reduce((a,h)=>a+h.quantity,0);if(!q)return null;
 const avg=rows.reduce((a,h)=>a+h.quantity*h.avgPrice,0)/q;return {avg,stop:radarApi().holdStop(avg,currency)};
}
const none=(why,extra={})=>({state:'none',title:'제안을 만들 자료가 없어요',why:[why],conds:[],plan:null,owned:null,live:false,...extra});

/* 한 종목의 제안(순수에 가깝다: 이미 메모리에 있는 값만 읽는다).
 * state: wait 눌림 기다림 / zone 매수 구간 / closed 새로 사지 않을 시간 / out 제외 / hold 판단 보류 / none 자료 없음 */
function build({symbol,analysis,mode='swing',now=Date.now(),holdings=[]}={}){
 const L=radarApi(),P=pickApi(),bars=analysis?.bars,market=KR.test(String(symbol||''))?'KR':'US',day=mode==='day';
 if(!L?.plan||!P)return none('계산 기능을 아직 불러오지 못했어요.');
 if(!Array.isArray(bars)||bars.length<21)return none('일봉이 21개보다 적어 고점과 저점을 정할 수 없어요.');
 const currency=analysis.currency||(market==='KR'?'KRW':'USD'),proof=analysis.sessionProof,dates=proof?.status==='ready'&&Array.isArray(proof.dates)?proof.dates:null;
 const last=bars.at(-1),barDay=dates?.at(-1)||(fin(last.t)?market==='US'?usApi()?.nyTime(last.t).day??kday(last.t):kday(last.t):null),forming=!!dates&&(proof.openDates||[]).includes(barDay);
 const time=clock(market,now),v=P.shared.peek(market),LAST=market==='US'?0:Date.parse(barDay+'T15:30:00+09:00');
 let row=v?.ok&&v.day&&(!barDay||v.day>=barDay)?v.all.get(symbol)||null:null;
 // 판정에 쓴 값의 시각(목록 전체의 시각이 아니라 그 종목의 기록 시각). 홈·TOP20이 본 값이 있으면 그것을 쓴다(화면마다 판정이 갈리지 않게).
 let rowAt=row?market==='US'?(row.at||v.listAt||null):/^\d{4}$/.test(row.t||'')?Date.parse(v.day+'T'+row.t.slice(0,2)+':'+row.t.slice(2)+':00+09:00'):null:null;
 // 다만 같은 날 일봉이 15분 넘게 더 새로우면(오전에 받아 둔 목록 등) 일봉으로 판정한다. 기준 시각이 함께 보인다.
 const rowMin=row&&market==='US'&&fin(rowAt)?usApi().nyTime(rowAt):null;
 const newer=row&&v.day===barDay&&fin(rowAt)&&(forming?fin(analysis.observedAt)&&analysis.observedAt-rowAt>LIVE_MS:market==='US'?rowMin.day===barDay&&rowMin.m<(usApi().closing(barDay).close||960)-15:LAST-rowAt>LIVE_MS);
 if(newer){row=null;rowAt=null}
 let verdict=row||P.judgeBars(bars,market);const base=row?v.day:barDay;
 let price=row?row.price:last.c,at=row?rowAt:forming?analysis.observedAt:null,from=row?market==='US'?'미국 목록':'5분 기록':'일봉';
 const seenAt=at,seenFrom=from;let condNote='';
 let high=row?Math.max(row.high||0,v.day===barDay?last.h:0):last.h;
 // 장중이면 더 새로 받은 시세를 쓴다. 원천 시각이 없는 값은 언제 것인지 모르므로 쓰지 않는다.
 const q=time.open?root.MYInvestQuoteHubV1?.read?.(symbol):null,qAt=q&&fin(q.observedAt)&&q.observedAt<=now+60000?q.observedAt:null;
 const dayOf=t=>market==='US'?usApi().nyTime(t).day:kday(t);
 if(qAt&&qAt>(at||0)&&dayOf(qAt)===time.day){price=q.price;at=qAt;from=q.sourceName||'시세';
  if(base===time.day){
   high=Math.max(high||0,q.price);
   // 조건도 새 가격으로 다시 본다(전일 종가는 앞선 값의 가격과 등락률에서). 거래대금은 앞선 값 그대로이므로 시각을 함께 적는다.
   const prev=bars.at(-2)?.c,ref=row?fin(row.rate)&&row.rate>-100?row.price/(1+row.rate/100):null:prev;
   const h19=row?row.h19:Math.max(...bars.slice(-20,-1).map(b=>b.h));
   if(verdict&&ref>0)verdict=P.judge({price:q.price,rate:(q.price/ref-1)*100,value:verdict.f?.value??null,h19,high},market);
   condNote='조건의 거래대금은 '+(fin(seenAt)?kstText(seenAt,now)+' ':'')+seenFrom+' 값이에요.';
  }else condNote='조건은 '+(md(base)?md(base)+' ':'')+'값이에요.';
 }
 const live=time.open&&fin(at)&&dayOf(at)===time.day&&now-at<=LIVE_MS&&now-at>=-60000;
 // 단타는 그날 고점에서 눌림을 센다. 오늘 고가를 모르면 마지막으로 아는 날의 고가라고 밝힌다.
 const highToday=base===time.day&&time.open;
 const planOf=part=>L.plan({bars,metrics:analysis.metrics||{},currency,mode:day?'day':'swing',dayHigh:high||null,forming:part});
 let p=planOf(forming);if(!p)return none('일봉이 모자라 고점과 저점을 정할 수 없어요.');
 // 오늘 손절가를 한 번 깼는지. 오늘 봉이 있을 때만 알 수 있고, 마감한 날 저녁에도 그날의 손절가(앞선 봉 기준)로 본다.
 // 고점이 오늘 새로 났으면 저가가 그 앞인지 뒤인지 모르므로, 고점과 상관없는 10봉 저점을 깬 것만 깼다고 한다.
 // 전날 장중에 받아 둔 봉(마감 전 상태로 남은 것)은 오늘 봉이 아니므로 여기 쓰지 않는다.
 const today=barDay===time.day?planOf(true):null;let broke=false,maybe=false;
 if(today?.pullback.steps.length){
  const t=today.pullback,before=Math.max(...bars.slice(-20,-1).map(b=>b.h)),newHigh=day||t.base>before,low=Math.min(last.l,base===time.day?price:last.l);
  broke=low<=(newHigh?t.boxLow:t.stop);maybe=!broke&&low<=t.stop;if(broke)p=today;
 }
 const pull=p.pullback,owned=ownedOf(holdings,currency),conds=verdict?.conds||[],bad=conds.filter(c=>c.ok===false),blank=conds.filter(c=>c.ok===null);
 const basis=live?'지금 값 · '+kstText(at,now)+' '+from:fin(at)||row||forming?(fin(at)?kstText(at,now)+' '+from:md(base)+' '+from)+(time.open?' · 오래된 값':' · 마감 기준'):(md(base)?md(base)+' ':'')+'마감 기준 일봉';
 const out={symbol,market,currency,mode:day?'day':'swing',price,at,live,open:time.open,time,basis,conds,condNote,met:conds.filter(c=>c.ok).length,leader:verdict?.leader===true,row,plan:pull,rules:L.RULES,owned,highToday,why:[],full:p};
 const done=(state,title,...why)=>({...out,state,title,why:why.filter(Boolean)});
 if(fundType(symbol))return done('out','제외 · ETF예요','주도주 기준은 주식에만 써요.');
 // 단타는 오늘 값으로만 고른다. 장중에 오늘 기록이 없으면 지난 거래일 판정으로 권하지 않는다.
 if(day&&time.open&&base!==time.day)return done('hold','판단 보류 · 오늘 값을 아직 못 받았어요','단타는 오늘 등락률과 고가로 정해요. 아래는 '+(md(base)||'지난 거래일')+' 값으로 본 조건이에요.');
 // 권하는 까닭: now 지금 네 조건 / pulled 오늘 고점에서 밀림 / recent 최근 주도주(스윙만, 날 수는 leader-pick-v1의 RECENT_DAYS).
 // 장중인데 판정이 지난 거래일 값이면 '지금 채웠다'고 하지 않고 최근 주도주로 본다.
 const stale=time.open&&base!==time.day,R0=P.RECENT_DAYS;
 const f=verdict?.f,R=ruleApi()?.LEADER_RULE,ok=k=>conds.find(c=>c.key===k)?.ok===true,now4=out.leader&&!stale;
 const pulled=!now4&&!stale&&R&&f&&ok('rate')&&ok('value')&&fin(f.gapDay)&&fin(f.gap20)&&(1+f.gap20/100)/(1+f.gapDay/100)>=1-R.near.gap20/100-1e-9;
 // 오늘 값이 없으면 base가 이미 최근 거래일의 첫날이므로 그 앞은 하루 적게 본다(장 시작 직후에 6일로 넓어지지 않게).
 // 마감 전 상태로 남은 전날 봉은 판정에서 빼지만 그날도 최근 거래일의 하루이므로, 그 몫만큼 하루 적게 본다.
 const back=R0-(stale?1:0)-(forming&&base!==barDay?1:0);
 const recent=now4||pulled||day||!(R0>0)?null:out.leader?{day:base}:lastLeader(bars,market,dates,base===barDay||forming?1:0,back);
 out.qualified=now4?'now':pulled?'pulled':recent?'recent':null;
 const how=now4?'주도주 조건 네 가지를 모두 채웠어요.':pulled?'오늘 고점에서 눌리고 있어요. 고점 때 거래대금은 몰라 거래대금은 지금 값으로 봤어요.':recent?(recent.day?md(recent.day)+'에':'최근 '+R0+'거래일 안에')+' 주도주 조건을 채웠던 종목이에요.':'';
 if(!out.qualified){
  if(out.leader)return done('hold','판단 보류 · 오늘 값을 아직 못 받았어요',(md(base)||'지난 거래일')+'에는 네 조건을 채웠지만 오늘은 아직 몰라요.');
  if(!bad.length&&(blank.length||!conds.length))return done('hold','판단 보류 · '+(blank.length?blank.map(c=>c.label.replace(/ (이상|안)$/,'')).join(', ')+' 값을 몰라요':'판정 자료가 없어요'),'모르는 조건은 채운 것으로 치지 않아요.');
  return done('out','제외 · 주도주 조건을 못 채웠어요',bad.map(c=>c.label+'에 못 미침('+c.text+')').join(' · '),day||!(R0>0)?'':'최근 '+R0+'거래일에도 네 조건을 모두 채운 날이 없어요.');
 }
 if(!pull.steps.length)return done('out','제외 · 살 단계가 없어요',how,'박스 하단(마감된 최근 '+L.RULES.boxBars+'봉 저점)이 첫 매수 가격보다 높아요.');
 if(price<=pull.stop)return done('out','제외 · 이미 손절가 아래예요',how,'가격이 손절가까지 내려와 새로 사지 않아요.');
 if(broke)return done('out','제외 · 오늘 손절가를 한 번 깼어요',how,'다시 올라왔어도 오늘은 새로 사지 않아요.');
 const reached=pull.steps.filter(s=>price<=s.price).length,n=reached?pull.steps[reached-1].n:0;out.reached=reached;
 if(live&&day&&time.early)return done('closed','판단 시간 전 · '+time.from+'부터 봐요',how,'장 초반 흔들림이 지난 뒤 정해요.');
 if(live&&day&&time.late)return done('closed','오늘은 새로 사지 않을 시간이에요',how,'가진 물량은 '+time.done+' 전에 정리해요.');
 // '조건 충족'은 지금 네 조건을 채운 종목에만 쓴다.
 const head={now:'조건 충족',pulled:'오늘 고점에서 눌림',recent:'최근 주도주'}[out.qualified],zone={now:n+'차 매수 구간',pulled:n+'차 구간',recent:'눌림 '+n+'차 구간'}[out.qualified],wait=head+(pulled?' · 매수 가격 기다림':' · 눌림 기다림');
 // 오늘 저가를 어디까지 봤는지. 장중에는 지금, 장이 끝난 뒤에는 마감 시각과 견준다(저녁에 오전 봉이 남은 경우). 마감이 확인된 봉은 끝까지 본 것이다.
 const seenLow=today&&fin(analysis.observedAt)&&dayOf(analysis.observedAt)===time.day?analysis.observedAt:null,whole=!!today&&!!dates&&!forming;
 const gap=whole?0:seenLow===null?Infinity:Math.min(now,time.end)-seenLow,traded=live||base===time.day;
 const lateMs=price<=pull.stop*(1+NEAR_STOP/100)?LIVE_MS:LOW_LATE_MS;
 if(reached&&traded&&!maybe&&gap>LIVE_MS&&gap<=lateMs)out.basis+=' · 오늘 저가는 '+kstText(seenLow,now)+'까지 본 값';
 const low=!reached?'':maybe?'오늘 저가가 손절가보다 낮았는데 고점 앞인지 뒤인지는 몰라요.':traded&&gap>lateMs?(seenLow===null?'오늘 저가는':kstText(seenLow,now)+' 뒤 저가는')+' 아직 몰라요. 손절가를 이미 깼는지 확인하세요.':'';
 if(live)return reached?done('zone',head+' · '+zone,how,low):done('wait',wait,how);
 return done(reached?'zone':'wait',reached?head+' · 다음 장에서 다시 확인':wait,how,low,(time.open?'받아 둔 값이 오래됐어요. ':'')+(reached?'마지막으로 받은 가격이 '+n+'차 매수 가격 아래예요. ':'')+(day?'그날 고점이 정해지면 가격이 바뀌어요.':'새 시세를 받으면 다시 계산해요.'));
}

const CSS='.tri{margin:8px 0;padding:10px 12px;border:1px solid #52637c;border-radius:10px;background:#141f33;color:#e7eef9;font-size:14px;line-height:1.45}.tri h3{margin:0;font-size:16px}.tri p{margin:3px 0;overflow-wrap:anywhere}.tri-wait,.tri-zone{border-color:#4f9a86}.tri-out,.tri-none{border-color:#5b6473}.tri-sub,.tri-foot{color:#b6c5d9;font-size:12px}.tri-conds{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0;padding:0;list-style:none}.tri-conds li{padding:1px 7px;border-radius:999px;background:#1d2a42;font-size:12px}.tri-conds .ok{color:#8fd19e}.tri-conds .no{color:#ffb0ae}.tri-rows{display:grid;grid-template-columns:44px minmax(0,1fr);gap:4px 8px;margin:6px 0}.tri-rows dt{color:#b6c5d9;font-weight:650}.tri-rows dd{margin:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.tri-rows dd small{display:block;color:#b6c5d9;font-size:12px}.tri summary{min-height:32px;padding:5px 0;cursor:pointer;font-size:13px}.tri button{min-height:36px;padding:5px 12px;border:1px solid #465775;border-radius:7px;background:#172238;color:#e7eef9;cursor:pointer}';
// 조건 한 칸을 짧게(순수): '✓ 거래대금 1,234억 원', '✗ 20일 고점보다 -4.0%'
function chip(c){
 const name={rate:'등락률',value:'거래대금',gapDay:'오늘 고가',gap20:'20일 고점'}[c.key]||c.label,near=c.key==='gapDay'||c.key==='gap20';
 return (c.ok===true?'✓ ':c.ok===false?'✗ ':'? ')+(!near||c.ok===null?name+' '+c.text:c.text===name?name:name.split(' ')[0]+' '+c.text);
}
// 가격 줄(순수): [이름, 값, 설명]
function lines(idea){
 const p=idea.plan,R=idea.rules,money=v=>radarApi().money(v,idea.currency),day=idea.mode==='day',s=p?.steps||[],out=[];
 if(s.length){
  const t=idea.time;
  out.push(['매수',s.map(x=>x.n+'차 '+money(x.price)).join(' · '),(day?(idea.highToday?'오늘':'마지막 거래일')+' 고점 ':'최근 20봉 고점 ')+money(p.base)+'에서 '+s.map(x=>-x.pct).join('·')+'% 눌릴 때 나눠 사기'+(day&&t?.from?' · '+t.from+'~'+t.to+(t.note?'('+t.note+')':'')+' 판단':'')]);
  out.push(['손절',money(p.stop),(p.stopBy==='box'?'마감된 최근 '+R.boxBars+'봉 저점':'산 값 평균 −'+R.stopLoss+'%')+'에 먼저 닿아요'+(s.length>1&&s[0].stop!==p.stop?' · 1차만 샀다면 '+money(s[0].stop):'')]);
  // 절반 파는 값은 어디까지 샀는지에 따라 다르다. 고점과 같은 값이면(저가주의 호가 내림) 한 번에 판다고 합쳐 적는다.
  const half=radarApi().halves(p),top=(day?'그날 고점 ':'전고점 ')+money(p.target),upto=x=>x.n+'차'+(x.n===s[0].n?'만':'까지')+' 샀다면 ';
  const sell=half.every(x=>x.same)?top+'에 모두':(half.length>1?'+'+R.takeHalf+'%에 절반: '+half.map(x=>upto(x)+(x.same?'고점에 모두':money(x.price))).join(' · '):'+'+R.takeHalf+'%인 '+money(half[0].price)+'에 절반')+' · 나머지는 '+top;
  out.push(['매도',sell,day?'남으면 '+(t?.done||'장 마감')+' 전에 모두 정리해요.':p.candle?'장대양봉 시가 '+money(p.candle.open)+' 아래로 마감하면 정리해요.':'손절가 아래로 내려오면 모두 정리해요.']);
  out.push(['비중','한 종목 '+Math.round(R.maxWeight*100)+'%까지 · 함께 '+R.maxNames+'종목까지',s.length>1?'한 번에 '+(Math.round(R.maxWeight*1000/s.length)/10)+'%씩 나눠요.':'한 번만 사요.']);
 }
 return out;
}
function render(doc,idea,{onUse=null}={}){
 const el=(t,x,c)=>{const e=doc.createElement(t);if(x!==undefined&&x!==null)e.textContent=x;if(c)e.className=c;return e};
 const box=el('section',null,'tri tri-'+idea.state);box.dataset.module='trade-idea-v1';box.dataset.state=idea.state;
 box.append(el('style',CSS),el('h3',idea.title));
 if(idea.why.length)box.append(el('p',idea.why.join(' ')));
 if(idea.conds.length){const ul=el('ul',null,'tri-conds');for(const c of idea.conds){const li=el('li',chip(c),c.ok===true?'ok':c.ok===false?'no':null);li.title=c.label;ul.append(li)}box.append(ul);if(idea.condNote)box.append(el('p',idea.condNote,'tri-sub'))}
 const money=v=>radarApi().money(v,idea.currency),dl=el('dl',null,'tri-rows'),put=([k,v,s])=>{const dd=el('dd',v);if(s)dd.append(el('small',s));dl.append(el('dt',k),dd)};
 const rows=lines(idea),active=['wait','zone','closed'].includes(idea.state);
 if(idea.owned)put(['보유','손절 '+money(idea.owned.stop),'평단 '+money(idea.owned.avg)+'의 −'+idea.rules.stopLoss+'%'+(fin(idea.price)&&idea.price<=idea.owned.stop?' · 가격이 이미 손절가 아래예요.':'')+' · 알림에 넣은 손절가와는 따로 계산해요.']);
 if(active)rows.forEach(put);
 if(dl.children.length)box.append(dl);
 if(!active&&rows.length){const d=el('details'),rest=el('dl',null,'tri-rows');for(const [k,v,s] of rows){const dd=el('dd',v);if(s)dd.append(el('small',s));rest.append(el('dt',k),dd)}d.append(el('summary','조건을 채우면 볼 가격(참고)'),rest);box.append(d)}
 if(active&&onUse&&idea.plan.steps.length){const b=el('button','이 값으로 수량 계산');b.type='button';b.addEventListener('click',()=>onUse(idea));box.append(b)}
 if(idea.plan)box.append(el('p',(fin(idea.price)?money(idea.price)+' · ':'')+idea.basis+' · 규칙으로 계산한 제안이며 수익이 검증된 것은 아니에요.','tri-foot'));
 return box;
}
// 화면에 붙여 두는 카드. 이미 받은 값이 바뀌거나 시간이 지나면(1분마다) 다시 계산만 한다. 조회하지 않는다.
// input(): build에 줄 값, 또는 {note:'…'}(기다림·까닭 글), 없으면 null(카드를 비움).
function panel(doc,{input,onUse=null}){
 const element=doc.createElement('div');let key=null,idea=null,symbol=null,alive=true,timer=null;
 function update(){
  if(!alive)return null;
  let x=null;try{x=input()}catch{x=null}
  symbol=x?.symbol||null;idea=!x||x.note?null:build(x);
  const next=x?.note?'note:'+x.note:idea?keyOf(idea):'';if(next===key)return idea;
  const open=element.children[0]?.querySelector?.('details')?.open===true;key=next;
  if(!next)element.replaceChildren();else{const card=render(doc,idea||{state:'none',title:'매매 제안',why:[x.note],conds:[],plan:null,owned:null},{onUse:onUse&&idea?()=>{const now=update();if(now&&['wait','zone','closed'].includes(now.state)&&now.plan.steps.length)onUse(values(now))}:null});element.replaceChildren(card);if(open){const d=card.querySelector?.('details');if(d)d.open=true}}
  return idea;
 }
 const off=root.MYInvestQuoteHubV1?.subscribe?.((_,keys)=>{if(symbol&&(!keys||keys.includes(symbol)))update()});
 if(typeof root.setInterval==='function'){timer=root.setInterval(update,60000);timer?.unref?.()}
 return {element,update,idea:()=>idea,destroy(){alive=false;off?.();if(timer!==null)root.clearInterval?.(timer);element.replaceChildren()}};
}
// 수량 계산기에 넣을 값: 다 샀을 때의 평균 매수가, 손절가, 전고점.
const values=idea=>({entry:radarApi().round(idea.plan.avg,idea.currency),stop:idea.plan.stop,target:idea.plan.target});
// 다시 그릴지 정하는 열쇠.
const keyOf=idea=>JSON.stringify([idea.symbol,idea.mode,idea.state,idea.title,idea.why,idea.conds,idea.condNote,idea.plan,idea.owned,idea.basis,idea.price]);

/* 어디서 골랐는지 한 줄. selection.from(처음 고른 화면)과 selection.pick(그때의 주도주 판정)만 읽는다. */
const FROM=Object.freeze({home:'홈',top20:'TOP20',industry:'산업·테마',theme:'산업·테마',candidate:'오늘의 후보',holding:'보유 종목',news:'뉴스',search:'직접 검색'});
function origin(selection){
 if(!selection)return '';
 const k=selection.pick,where=FROM[selection.from]||'',out=[];
 if(where)out.push(where+'에서 고름');
 if(k?.rank)out.push('주도주 '+k.rank+'번째');else if(k?.leader)out.push('주도주');
 if(k?.top)out.push(k.top+' 대장주');else if(selection.theme)out.push(selection.theme+' 테마');else if(selection.industry)out.push(selection.industry);
 if(k?.conds){const n=[...k.conds].filter(c=>c==='y').length,u=[...k.conds].filter(c=>c==='?').length;out.push('조건 4개 중 '+n+'개 충족'+(u?'(모름 '+u+')':''))}
 if(k?.day)out.push(md(k.day)+(k.t?' '+k.t.slice(0,2)+':'+k.t.slice(2):'')+' 값');
 return out.join(' · ');
}
// 주도주 판정을 선택 정보에 실을 만큼만 줄인다(이미 받은 결과에서만, 새 조회 없음).
function pickOf(symbol){
 const market=KR.test(String(symbol||''))?'KR':'US',S=pickApi()?.shared,v=S?.peek?.(market),x=v?.ok?S.find(market,symbol):null;if(!x)return null;
 return {rank:fin(x.rank)?x.rank:null,leader:x.leader===true&&!x.behind,top:x.top||'',conds:x.conds.map(c=>c.ok===true?'y':c.ok===false?'n':'?').join(''),day:v.day||null,t:market==='KR'&&/^\d{4}$/.test(x.t||'')?x.t:null};
}
// 화면의 '선정·분석 방식' 안내에 들어갈 글. 값은 계산에 쓰는 것을 그대로 읽는다.
function method(){
 const R=radarApi().RULES,n=pickApi().RECENT_DAYS,pull=R.pullback.join('·');
 return [
  '조건 충족: 지금 주도주 네 조건(TOP20의 주도주와 같음)을 모두 채운 종목이에요.',
  '오늘 고점에서 눌림: 등락률과 거래대금은 넘었고, 오늘 고점이 20일 고점의 3% 안까지 갔다가 내려온 종목이에요. 고점 때의 거래대금은 몰라 지금 값으로 봐요.',
  ...(n>0?['최근 주도주: 스윙에서만 봐요. 지금은 네 조건을 못 채웠지만 최근 '+n+'거래일 안에 모두 채운 날이 있는 종목이에요.']:[]),
  '매수: 단타는 그날 고점, 스윙은 최근 20봉 고점보다 '+pull+'% 내려온 값에서 나눠 사요.',
  '손절: 마감된 최근 '+R.boxBars+'봉 저점과 산 값 평균 −'+R.stopLoss+'% 가운데 먼저 닿는 값이에요. 오늘 저가가 내려가도 바뀌지 않고, 오늘 한 번 깼으면 그날은 새로 사지 않아요.',
  '매도: 산 값 평균보다 +'+R.takeHalf+'%에서 절반, 고점에서 나머지예요. 어디까지 샀는지에 따라 값이 달라요.',
  '이 규칙의 성적은 아직 재 보지 않았어요.'];
}
const api=Object.freeze({get METHOD(){return method()},FROM,clock,build,render,panel,lines,values,keyOf,origin,pickOf});
if(node)module.exports=api;else root.MYInvestTradeIdeaV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);

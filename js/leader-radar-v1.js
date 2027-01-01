/* Leader-stock (주도주) trading aids: theme leader radar, trading-value flow,
 * rule-based trading plan, KST intraday session band and portfolio rule check.
 * Rules follow the user's chosen style (leader-only short-term/swing trading):
 * leaders by trading value, 1,000억+ turnover, 10%+ long candle, 20/60-bar highs,
 * pullback splits −3/−6/−9% from the recent high, box-bottom stop, max 3 names
 * and 30% per name, decide around 09:50~10:00, day trades closed by the close.
 * Inputs are already-received public theme rows, daily bars and the in-memory
 * account snapshot. No requests, no storage, no orders. References, not instructions. */
(function(root){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const RULES=Object.freeze({turnover:1e11,strongTurnover:2e11,closingBet:5e10,longCandle:10,limitUp:29,
 pullback:[3,6,9],swingUp:[3,5,7],swingDown:[4,8,12],maxNames:3,maxWeight:0.3,boxBars:10,stopLoss:5,takeHalf:3,candleBars:5});

// Naver theme rows report trading value either in KRW or in millions of KRW.
// Decide per row from price × volume; unknown when it cannot be shown.
function amountWon(r){
 if(!r||!finite(r.val)||r.val<0)return null;
 if(!finite(r.price)||!finite(r.vol)||r.price<=0||r.vol<=0)return null;
 const ratio=r.val/(r.price*r.vol);
 if(ratio>0.2e-6&&ratio<5e-6)return r.val*1e6;
 if(ratio>0.2&&ratio<5)return r.val;
 return null;
}
const rowsOf=t=>(Array.isArray(t?.rows)&&t.rows.length?t.rows:Array.isArray(t?.top)?t.top:[])
 .filter(r=>r&&/^[0-9][0-9A-Z]{5}$/.test(String(r.code))&&finite(r.rate));

function checks(r,won){
 return [
  {key:'turnover',label:'거래대금 1천억↑',ok:won===null?null:won>=RULES.turnover},
  {key:'candle',label:'장대양봉 +10%↑',ok:r.rate>=RULES.longCandle},
  {key:'limit',label:'상한가권',ok:r.rate>=RULES.limitUp}
 ];
}

function leaders(themes){
 const out=[];
 for(const t of Array.isArray(themes)?themes:[]){
  const rows=rowsOf(t).map(r=>({code:String(r.code),name:String(r.name||r.code),rate:r.rate,val:finite(r.val)?r.val:null,won:amountWon(r)}));
  if(!rows.length)continue;
  const byVal=rows.slice().sort((a,b)=>(b.won??b.val??-1)-(a.won??a.val??-1)||b.rate-a.rate);
  const byRate=rows.slice().sort((a,b)=>b.rate-a.rate);
  const leader=byVal[0],second=byVal[1]||null,rateLeader=byRate[0];
  const c=checks(leader,leader.won);
  out.push({theme:String(t.name||''),themeRate:finite(t.rate)?t.rate:null,score:finite(t.sc)?t.sc:null,
   leader:{...leader,checks:c,passed:c.filter(x=>x.ok===true).length,alsoRateTop:rateLeader.code===leader.code},
   second,rateLeader:rateLeader.code===leader.code?null:rateLeader,count:rows.length});
 }
 return out;
}

// Trading value by theme (money flow), compared with the rate order.
function flow(themes){
 const list=(Array.isArray(themes)?themes:[]).map(t=>{
  const rows=rowsOf(t),wons=rows.map(amountWon),known=wons.filter(finite);
  const won=known.length===rows.length&&rows.length?known.reduce((a,b)=>a+b,0):null;
  const raw=rows.reduce((a,r)=>a+(finite(r.val)?r.val:0),0);
  return {theme:String(t.name||''),rate:finite(t.rate)?t.rate:null,won,raw};
 }).filter(x=>x.theme&&x.raw>0);
 const total=list.reduce((a,x)=>a+x.raw,0);
 const rateRank=new Map(list.slice().sort((a,b)=>(b.rate??-1e9)-(a.rate??-1e9)).map((x,i)=>[x.theme,i+1]));
 return list.sort((a,b)=>b.raw-a.raw).map((x,i)=>({...x,share:total>0?x.raw/total:null,rank:i+1,rateRank:rateRank.get(x.theme)}));
}

function tick(price){
 return price<2000?1:price<5000?5:price<20000?10:price<50000?50:price<200000?100:price<500000?500:1000;
}
function round(price,currency){
 if(!finite(price)||price<=0)return null;
 if(currency==='KRW'){const t=tick(price);return Math.floor(price/t)*t}
 return Math.round(price*100)/100;
}

// 눌림 분할과 손절(순수). 투자 전략과 종목 분석이 같은 값을 쓰도록 여기서만 계산한다.
// 손절은 박스 하단(최근 10봉 저점)과 산 값 평균 −5% 가운데 더 높은 값, 곧 내려올 때 먼저 닿는 값이다.
// 손절보다 낮거나 같은 매수 단계는 살 일이 없으므로 뺀다. 단계마다 그때까지 산 평균으로 본 손절(stop)과 +3% 절반 가격(takeHalf)도 함께 준다.
// exitAt: 스윙에서 정리 기준이 되는 장대양봉 시가. 그 값 이하인 단계는 사자마자 정리할 자리라 뺀다.
function split(base,boxLow,currency,exitAt=null){
 const mean=a=>a.reduce((x,s)=>x+s.price,0)/a.length,box=finite(boxLow)&&boxLow>0?boxLow:0;
 const half=a=>round(mean(a)*(1+RULES.takeHalf/100),currency);
 const cut=a=>{const cap=mean(a)*(1-RULES.stopLoss/100);return {stop:round(Math.max(box,cap),currency),by:box>cap?'box':'avg'}};
 let steps=RULES.pullback.map((p,i)=>({n:i+1,pct:-p,price:round(base*(1-p/100),currency)})).filter(s=>s.price===null||!(finite(exitAt)&&s.price<=exitAt));
 for(;;){
  if(!steps.length||steps.some(s=>s.price===null))return {steps:[],avg:null,stop:round(box,currency),stopBy:'box',takeHalf:null};
  const now=cut(steps),keep=steps.filter(s=>s.price>now.stop);
  if(keep.length===steps.length){const avg=mean(steps);return {steps:steps.map((s,i)=>({...s,stop:cut(steps.slice(0,i+1)).stop,takeHalf:half(steps.slice(0,i+1))})),avg,stop:now.stop,stopBy:now.by,takeHalf:half(steps)}}
  steps=keep;
 }
}
// 보유 종목 손절: 평단 −5%('오늘 볼 것'과 같은 기준).
const holdStop=(avg,currency)=>finite(avg)&&avg>0?round(avg*(1-RULES.stopLoss/100),currency):null;

// Rule-based plan from validated daily bars (oldest first, {o,h,l,c,v}).
// dayHigh: 이미 받아 둔 더 새로운 그날 고가(없으면 마지막 봉의 고가). 단타는 그날 고점, 스윙은 최근 20봉 고점에서 눌림을 센다.
// forming: 마지막 봉이 아직 진행 중. 손절에 쓰는 10봉 저점과 장대양봉은 마감된 봉으로만 본다(오늘 저가를 따라 손절가가 내려가지 않게).
// 기준 고점에는 진행 중인 봉도 넣는다: 고점은 오르기만 하므로 손절가를 낮추는 일이 없고, 새 고점이 나면 거기서 다시 눌림을 센다.
function plan({bars,metrics={},currency='KRW',mode='swing',dayHigh=null,forming=false}={}){
 if(!Array.isArray(bars)||bars.length<21)return null;
 const last=bars.at(-1),prev=bars.at(-2),close=last?.c;
 if(!finite(close)||close<=0)return null;
 const prior=n=>bars.slice(-n-1,-1),maxH=a=>a.length?Math.max(...a.map(b=>b.h)):null,minL=a=>a.length?Math.min(...a.map(b=>b.l)):null;
 const high20=maxH(prior(20)),high60=bars.length>=61?maxH(prior(60)):null,high250=maxH(bars.slice(-250));
 const freshHigh=finite(dayHigh)&&dayHigh>0?dayHigh:0,recentHigh=Math.max(maxH(bars.slice(-20)),freshHigh),closed=forming?bars.slice(0,-1):bars,boxLow=minL(closed.slice(-RULES.boxBars));
 const ma20=finite(metrics.ma20)?metrics.ma20:bars.slice(-20).reduce((a,b)=>a+b.c,0)/20;
 const change=finite(prev?.c)&&prev.c>0?(close/prev.c-1)*100:null;
 const won=currency==='KRW'&&finite(last.v)&&last.v>0?close*last.v:null;
 const longCandle=change!==null&&change>=RULES.longCandle&&close>last.o;
 const flags=[
  {key:'high20',label:'20봉 신고가',ok:high20===null?null:close>high20},
  {key:'high60',label:'60일 신고가',ok:high60===null?null:close>high60},
  {key:'candle',label:'장대양봉 +10%↑',ok:change===null?null:longCandle},
  {key:'turnover',label:'거래대금 1천억↑',ok:won===null?null:won>=RULES.turnover},
  {key:'trend',label:'20일선 위',ok:close>ma20}
 ];
 const uptrend=close>ma20;
 const base=mode==='day'?freshHigh||last.h:recentHigh;
 // 최근 5봉 안의 장대양봉 가운데 가장 가까운 것. 스윙은 그 시가를 내주면 정리한다.
 let candle=null;for(let i=closed.length-1;i>Math.max(0,closed.length-1-RULES.candleBars)&&!candle;i--){const b=closed[i],p=closed[i-1];if(p.c>0&&(b.c/p.c-1)*100>=RULES.longCandle&&b.c>b.o)candle={open:round(b.o,currency),t:b.t??null}}
 // 시가가 첫 매수 가격보다 높으면(갭 상승) 이 규칙으로는 살 자리가 없으므로 쓰지 않는다.
 if(mode==='day'||candle&&candle.open>=base*(1-RULES.pullback[0]/100))candle=null;
 const pull=split(base,boxLow,currency,candle?.open??null);
 const swingSteps=(uptrend?RULES.swingUp:RULES.swingDown).map(p=>({pct:-p,price:round(close*(1-p/100),currency)}));
 const swingAvg=swingSteps.reduce((a,s)=>a+s.price,0)/swingSteps.length;
 return {
  close,currency,mode,change,won,flags,passed:flags.filter(f=>f.ok===true).length,
  recentHigh,high20,high60,from52:high250>0?(close/high250-1)*100:null,ma20,uptrend,
  pullback:{base,boxLow,...pull,target:round(base,currency),candle,stopFromClose:pull.stop?(pull.stop/close-1)*100:null},
  swing:{steps:swingSteps,trend:uptrend?'상승 추세 간격':'하락 추세 간격',takeHalf:round(swingAvg*1.03,currency),candleOpen:longCandle?round(last.o,currency):null},
  closingBet:{ok:longCandle&&won!==null&&won>=RULES.closingBet&&high20!==null&&close>high20,needs:'장대양봉 돌파 · 거래대금 500억↑'},
  sizing:{maxNames:RULES.maxNames,maxWeight:RULES.maxWeight}
 };
}

// KST intraday phases for the Korean market. Holidays and late opens come from krx-saved-close-panel; outside its schedule a weekday counts as a trading day.
const PHASES=Object.freeze([
 {from:0,to:480,key:'pre',label:'장 전',tip:'전일 주도 테마·대장주 점검, 뉴스는 가격 반응을 보고 판단'},
 {from:480,to:540,key:'auction',label:'동시호가',tip:'예상 체결가로 갭 확인 · 아직 매매 판단 전'},
 {from:540,to:590,key:'watch',label:'관망',tip:'장 초반 급등 추격 금지 · 갭 상승 종목은 약 1시간 유지 여부 확인'},
 {from:590,to:600,key:'decide',label:'판단',tip:'09:50~10:00 거래대금이 몰리는 테마·대장주 확인 후 판단'},
 {from:600,to:870,key:'trend',label:'추세 확인',tip:'고점 부근 버팀·거래대금 지속 여부 확인 · 눌림 분할 구간 관찰'},
 {from:870,to:920,key:'close',label:'종가 정리',tip:'단타 물량은 종가 전에 정리 · 종가베팅은 장대양봉 돌파·거래대금 500억↑만'},
 {from:920,to:930,key:'closeAuction',label:'종가 동시호가',tip:'종가 결정 구간'},
 {from:930,to:1440,key:'after',label:'장 마감',tip:'오늘 대장주·거래대금 상위 복기, 내일 관심 종목 정리'}
]);
// 늦게 여는 날(1월 첫 거래일 10시)은 장 초반 시간대를 그만큼 미룬다. 닫는 시각은 그대로다.
const phasesOf=late=>late?PHASES.map((p,i)=>i===0?{...p,to:p.to+late}:i<4?{...p,from:p.from+late,to:p.to+late,tip:p.tip.replace('09:50~10:00',clockText(590+late)+'~'+clockText(600+late))}:i===4?{...p,from:p.from+late}:p):PHASES;
const clockText=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
function session(now=Date.now()){
 const d=new Date(now+9*3600000),day=d.getUTCDay(),minute=d.getUTCHours()*60+d.getUTCMinutes();
 const cal=root.MyInvestKrxSavedClosePanel,date=d.toISOString().slice(0,10),weekend=day===0||day===6,holiday=!weekend&&cal?.dayStatus?.(date)==='closed',open=cal?.openMinute?.(date)??540,list=phasesOf(open-540);
 const index=weekend||holiday?-1:list.findIndex(p=>minute>=p.from&&minute<p.to);
 const hhmm=String(d.getUTCHours()).padStart(2,'0')+':'+String(d.getUTCMinutes()).padStart(2,'0');
 return {time:hhmm,weekend,holiday,index,phase:holiday?{key:'closed',label:'휴장일',tip:'오늘은 한국 증시가 쉬어요 · 지난 거래일 대장주 복기와 다음 거래일 관심 종목 정리'}:weekend?{key:'closed',label:'휴장(주말)',tip:'주간 주도 테마 복기와 다음 주 관심 종목 정리'}:list[index],phases:list,
  progress:minute<open?0:minute>=930?1:(minute-open)/(930-open)};
}

// Portfolio check against the leader rules. Holdings come from portfolio-risk model rows.
function portfolioRules(holdings,leaderCodes){
 const rows=Array.isArray(holdings)?holdings:[];
 const codes=leaderCodes instanceof Set?leaderCodes:new Set(leaderCodes||[]);
 const over=rows.filter(r=>finite(r.weight)&&r.weight>RULES.maxWeight);
 const domestic=rows.filter(r=>r.market==='domestic'&&r.code);
 const known=codes.size>0;
 const leadersHeld=known?domestic.filter(r=>codes.has(String(r.code))):[];
 const nonLeaders=known?domestic.filter(r=>!codes.has(String(r.code))):[];
 return {
  count:rows.length,maxNames:RULES.maxNames,tooMany:rows.length>RULES.maxNames,
  over:over.map(r=>({label:r.label,weight:r.weight})),maxWeight:RULES.maxWeight,
  leaderKnown:known,leadersHeld:leadersHeld.map(r=>r.label),
  nonLeaders:nonLeaders.map(r=>({label:r.label,weight:r.weight})).sort((a,b)=>(b.weight||0)-(a.weight||0))
 };
}

// ---- rendering ----
const CSS='.ldr{border:1px solid #344158;border-radius:9px;background:#131d30;padding:8px 10px;margin:6px 0;color:#e7eef9}.ldr h3{margin:0 0 4px;font-size:14px}.ldr-retry{min-height:36px;margin:4px 0 8px;padding:4px 12px;font-size:12px}.ldr-market{display:flex;gap:6px;justify-content:flex-end;margin:6px 0 0}.ldr-market button{min-height:36px;padding:3px 12px;font-size:12px}.ldr-market button[aria-pressed=true]{background:var(--accent,#2563eb);color:#fff}.ldr-usbox{container:ldrus/inline-size;padding:6px 10px}.ldr-ushead{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:center;justify-content:space-between}.ldr-ushead h3,.ldr-ushead .ldr-note{margin:0}.ldr-ushead .ldr-market{margin:0 0 0 auto}.ldr-uslists{display:grid;grid-template-columns:minmax(0,1fr);gap:6px 14px;margin-top:4px}@container ldrus (min-width:520px){.ldr-uslists{grid-template-columns:repeat(2,minmax(0,1fr))}}.ldr-uslist{container:ldrcol/inline-size;min-width:0}.ldr-uslist h4{margin:0;padding:2px 0;font-size:12px;color:#9fb1c9;border-bottom:1px solid #2c3a52}.ldr-uslist ol{list-style:none;margin:0;padding:0}.ldr-uslist li{border-bottom:1px solid #22304a}.ldr-uslist li:last-child{border-bottom:0}.ldr-uslist button{all:unset;box-sizing:border-box;display:grid;grid-template-columns:16px minmax(0,1fr) auto minmax(62px,auto) minmax(54px,auto);gap:0 6px;align-items:center;width:100%;min-height:34px;font-size:13px;cursor:pointer;white-space:nowrap;font-variant-numeric:tabular-nums}.ldr-uslist button:hover{background:#1b2740}.ldr-uslist button:focus-visible{outline:2px solid #72b5ff;outline-offset:-2px}.ldr-usrank,.ldr-usval,.ldr-usmore{color:#9fb1c9;font-size:12px}.ldr-usname{font-weight:700;overflow:hidden;text-overflow:ellipsis}.ldr-usrate,.ldr-usval{text-align:right}.ldr-usrate{grid-column:4;font-weight:700}.ldr-usval{grid-column:5}.ldr-usmore,.ldr-usmore small{display:none}.ldr-usmore small{margin-left:6px;color:#7d8899}@container ldrcol (min-width:310px){.ldr-usmore{display:inline}}@container ldrcol (min-width:400px){.ldr-usmore small{display:inline}}.ldr-part{color:#e7bd70}.ldr-note{font-size:11px;color:#9fb1c9;margin:3px 0}'+
'.ldr-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:10px;align-items:start}@media(max-width:860px){.ldr-grid{grid-template-columns:1fr}}'+
'.ldr-table{width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed}.ldr-table th,.ldr-table td{padding:4px 5px;border-bottom:1px solid #2c3a52;text-align:left;vertical-align:top;overflow-wrap:anywhere}.ldr-table th{color:#9fb1c9;font-weight:600}'+
'.ldr-table button{all:unset;cursor:pointer;color:#e7eef9;font-weight:700;border-bottom:1px dotted #72b5ff}.ldr-table button:focus-visible{outline:2px solid #72b5ff}.ldr-table small{display:block;color:#9fb1c9;font-size:11px;white-space:normal;overflow-wrap:anywhere}.ldr-table td{min-width:0}.ldr-table .ldr-badge{white-space:normal;overflow-wrap:anywhere}.ldr-table button{overflow-wrap:anywhere;white-space:normal}'+
'.ldr-up{color:#ff8a8a}.ldr-down{color:#8ab8ff}.ldr-badges{display:flex;flex-wrap:wrap;gap:3px;margin-top:2px}.ldr-badge{font-size:10.5px;padding:1px 6px;border-radius:999px;background:#243149;color:#9fb1c9;white-space:nowrap}.ldr-badge.ok{background:#16462e;color:#9ff0c2}.ldr-badge.no{background:#2a2f3b;color:#7d8899;text-decoration:line-through}.ldr-badge.na{background:#2a2f3b;color:#9fb1c9}'+
'.ldr-flow{display:grid;grid-template-columns:minmax(0,1fr) minmax(60px,1.2fr) auto;gap:4px 8px;align-items:center;font-size:12px}.ldr-flow span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ldr-flow i{display:block;height:10px;border-radius:5px;background:#e0a03c}.ldr-flow em{font-style:normal;color:#9fb1c9;white-space:nowrap;font-variant-numeric:tabular-nums}.ldr-flow .ldr-bar{background:#1b2740;border-radius:5px;overflow:hidden}'+
'.ldr-plan{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:8px;margin-top:6px}.ldr-box{border:1px solid #2c3a52;border-radius:8px;padding:7px 9px;min-width:0}.ldr-box h4{margin:0 0 4px;font-size:13px}.ldr-steps{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:12px;font-variant-numeric:tabular-nums}.ldr-steps b{text-align:right}'+
'.ldr-session{display:flex;align-items:stretch;gap:2px;margin:0;border-radius:8px;overflow:hidden;font-size:11px}.ldr-session span{flex:1 1 0;min-width:0;padding:4px 6px;background:#1b2740;color:#9fb1c9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}.ldr-session span.now{background:#264365;color:#fff;font-weight:700;box-shadow:inset 0 -3px 0 #72b5ff}.ldr-session span.decide.now{background:#5a4214;box-shadow:inset 0 -3px 0 #ffcf6b}.ldr-session-tip{font-size:12px;margin:3px 0 0;color:#c9d6e8}.ldr-session-tip b{color:#fff;margin-right:6px}'+
'.ldr-gap{margin-top:10px!important}.ldr-rank{margin:0;padding-left:20px;font-size:12px;display:grid;gap:3px}.ldr-rank li{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) auto;gap:8px;align-items:baseline}.ldr-rank button{all:unset;cursor:pointer;font-weight:700;border-bottom:1px dotted #72b5ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ldr-rank span{color:#9fb1c9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ldr-rank em{font-style:normal;color:#c9d6e8;font-variant-numeric:tabular-nums;white-space:nowrap}.ldr-rules{margin:0;padding-left:18px;font-size:12px;color:#c9d6e8;display:grid;gap:2px}'+
'.ldr-home{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;font-size:12px;border:1px solid #35445c;border-radius:8px;background:#131d30;padding:5px 9px}.ldr-home-part{display:flex;flex-wrap:wrap;gap:4px;align-items:center;min-width:0}.ldr-home-part>b{color:#9fb1c9;font-weight:600;margin-right:2px}.ldr-home-pick,.ldr-home-light{border:1px solid #35445c;background:#172238;color:#e7eef9;border-radius:999px;padding:2px 8px;font-size:12px;cursor:pointer;white-space:nowrap}.ldr-home-pick span{margin-left:2px}.ldr-home-pick .ldr-home-top{margin-left:5px;padding:0 5px;border-radius:999px;border:1px solid #b88935;color:#ffd37a;font-size:11px}.ldr-home-light::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#7d8899;margin-right:5px;vertical-align:0}.ldr-home-light.good::before{background:#2fbf71}.ldr-home-light.warn::before{background:#e0a03c}.ldr-home-light.bad::before{background:#e05a57}.ldr-home-muted{color:#9fb1c9}.ldr-home-val{font-weight:700}'+
'@media(max-width:600px){.ldr-session span:not(.now){font-size:0;padding:4px 2px}}';

const make=doc=>(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const pct=v=>finite(v)?(v>0?'+':'')+v.toFixed(2)+'%':'미확인';
const eok=w=>finite(w)?(w>=1e12?(w/1e12).toFixed(1)+'조':Math.round(w/1e8).toLocaleString('ko-KR')+'억'):'단위 미확인';
const money=(v,c)=>finite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:c==='KRW'?0:2})+(c==='KRW'?'원':' '+c):'미확인';
function badge(el,f){const b=el('span','ldr-badge '+(f.ok===true?'ok':f.ok===false?'no':'na'),f.label+(f.ok===null?' ?':''));b.title=f.ok===true?'충족':f.ok===false?'미충족':'자료 부족으로 확인 불가';return b}
function style(doc,host){if(!doc.getElementById?.('ldr-style')){const s=doc.createElement('style');s.id='ldr-style';s.textContent=CSS;(doc.head||host).append(s)}}

// partial: 일부 테마만 받은 경우 '받은 수/전체 수'. reason: 목록이 비었거나 일부일 때의 까닭. onRetry: '다시 받기' 단추(없으면 숨김).
function renderRadar(host,{themes,at=null,held=new Set(),onPick,partial='',reason='',onRetry=null}={}){
 const doc=host?.ownerDocument||root.document;if(!doc||!host)return null;
 style(doc,host);const el=make(doc);
 const list=leaders(themes),flows=flow(themes);
 const wrap=el('section','ldr');wrap.dataset.module='leader-radar-v1';
 const when=at?new Date(at).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false})+' KST':'수신 시각 미확인';
 const retry=()=>{if(!onRetry)return [];const b=el('button','ldr-retry','다시 받기');b.type='button';b.setAttribute('aria-label','주도 테마 다시 받기');b.addEventListener('click',()=>onRetry());return [b]};
 if(!list.length){const p=el('p','ldr-note',reason||(themes?.length?'받은 테마에 등락률이 확인된 종목이 없어요.':'주도 테마 구성종목 수신 대기 · 홈 또는 산업·테마 조회 후 표시됩니다.'));p.setAttribute('role','status');wrap.append(el('h3',null,'주도주 레이더'),p,...retry());host.replaceChildren(wrap);return wrap}
 if(partial)wrap.append(el('p','ldr-note ldr-part','테마 '+partial+'개만 받아 만든 목록이에요. 빠진 테마가 있어 순위는 확정이 아니에요.'+(reason?' '+reason:'')),...retry());
 const grid=el('div','ldr-grid'),left=el('div'),right=el('div');
 left.append(el('h3',null,'주도주 레이더 · 테마별 대장주와 2등주'));
 const table=el('table','ldr-table'),head=el('tr');
 for(const [h,w] of [['테마','27%'],['대장주 · 거래대금 1위','45%'],['2등주','28%']]){const th=el('th',null,h);th.style.width=w;head.append(th)}
 table.append(head);
 const pick=(r,theme)=>{const b=el('button',null,(held.has(r.code)?'◆ ':'')+r.name);b.type='button';b.title=r.name+' ('+r.code+') · '+theme+' · 눌러서 종목 분석과 매매 계획 보기';b.addEventListener('click',()=>onPick?.(r,theme));return b};
 for(const t of list){
  const tr=el('tr'),a=el('td'),b=el('td'),c=el('td');
  a.append(el('b',null,t.theme),el('small',null,'테마 '+pct(t.themeRate)+(t.score!==null?' · 강도 '+t.score:'')));
  const L=t.leader;b.append(pick(L,t.theme),el('small',L.rate>=0?'ldr-up':'ldr-down',pct(L.rate)+' · '+eok(L.won)));
  const bs=el('div','ldr-badges');for(const f of L.checks)if(f.key!=='limit'||f.ok)bs.append(badge(el,f));
  if(!L.alsoRateTop&&t.rateLeader)bs.append(el('span','ldr-badge na','상승률 1위 '+t.rateLeader.name));
  b.append(bs);
  if(t.second){c.append(pick(t.second,t.theme),el('small',t.second.rate>=0?'ldr-up':'ldr-down',pct(t.second.rate)+' · '+eok(t.second.won)))}else c.append(el('small',null,'없음'));
  tr.append(a,b,c);table.append(tr);
 }
 left.append(table,el('p','ldr-note','대장주 = 테마 안 거래대금 1위. 2등주는 대장주를 따라가는 종목으로 원칙상 매매 대상에서 뺍니다. 신고가 여부는 종목을 누르면 일봉으로 확인합니다. ◆ 보유. 매수 신호가 아닙니다.'));
 right.append(el('h3',null,'거래대금 쏠림 · 돈이 몰리는 테마'));
 const g=el('div','ldr-flow'),peak=Math.max(...flows.map(x=>x.share||0),0.0001);
 for(const x of flows){const bar=el('div','ldr-bar'),fill=el('i');fill.style.width=Math.max(3,(x.share||0)/peak*100).toFixed(1)+'%';bar.append(fill);
  const name=el('span',null,x.rank+'. '+x.theme);name.title=x.theme+' · 상승률 순위 '+x.rateRank+'위';
  g.append(name,bar,el('em',null,(x.share===null?'':(x.share*100).toFixed(0)+'%')+(x.won!==null?' · '+eok(x.won):'')+(x.rateRank!==x.rank?' · 상승률 '+x.rateRank+'위':'')))}
 right.append(g,el('p','ldr-note','주도 테마 '+flows.length+'개 안의 거래대금 비중 순서입니다. 상승률 순위와 다르면 돈이 실제로 몰리는 쪽을 먼저 보세요. 네이버 · '+when+' · 실시간 아님.'));
 const order=byRule(list).slice(0,5);
 right.append(el('h3','ldr-gap','대장주 우선순위 · 원칙 충족 순'));
 const ol=el('ol','ldr-rank');
 for(const t of order){const li=el('li');li.append(pick(t.leader,t.theme),themeNames(el,t),el('em',null,t.leader.passed+'/'+t.leader.checks.length+' · '+pct(t.leader.rate)));ol.append(li)}
 right.append(ol);
 const rules=el('ul','ldr-rules');
 for(const line of ['대장주만 매매 · 2등주·소외주는 제외','거래대금 1천억↑(강세장 2~3천억) 확인','장대양봉·20봉/60일 신고가 동반이면 우선','09:50~10:00 판단 · 갭 상승은 1시간 관찰','뉴스는 가격·거래대금 반응을 보고 판단'])rules.append(el('li',null,line));
 right.append(el('h3','ldr-gap','오늘 점검할 원칙'),rules);
 grid.append(left,right);wrap.append(grid);host.replaceChildren(wrap);return wrap;
}

// 레이더 시장 단추 둘: '자동'(한국 시간 07~21시 한국, 그 밖 미국)과 누를 때마다 바뀌는 한국/미국. 시장주도 TOP20과 같은 모양이다.
function marketButtons(host,{setting='AUTO',market='KR',onChoose}={}){
 const doc=host?.ownerDocument||root.document;if(!doc||!host)return null;
 style(doc,host);const el=make(doc),now=market==='US'?'미국':'한국',other=market==='US'?'한국':'미국';
 const auto=el('button',null,'자동'),swap=el('button',null,now+' ⇄');
 auto.type=swap.type='button';auto.title='한국 시간 07~21시는 한국, 그 밖은 미국';
 auto.setAttribute('aria-pressed',String(setting==='AUTO'));swap.setAttribute('aria-pressed',String(setting!=='AUTO'));
 swap.setAttribute('aria-label','지금 '+now+' 목록, 누르면 '+other+'으로 바꾸기');
 auto.addEventListener('click',()=>onChoose?.('AUTO'));swap.addEventListener('click',()=>onChoose?.(market==='US'?'KR':'US'));
 host.className='ldr-market';host.setAttribute('role','group');host.setAttribute('aria-label','레이더 시장');host.replaceChildren(auto,swap);return host;
}

// 미국 레이더: 중계의 공개 목록(us-top-v1) 안에서 거래대금 상위와 급등 상위를 나란히. 미국은 테마 자료가 없어 테마별 대장주·2등주를 나누지 않는다.
// 한 종목 한 줄. 칸이 넓으면(약 520px부터, 펼친 폰) 거래대금 | 급등을 좌우로, 좁으면(접은 폰) 거래대금 위 급등 아래로 놓는다.
// 등락률과 거래대금은 자르지 않고, 모자란 자리는 종목 이름을 줄여 맞춘다. 거래량 배수와 종목 코드는 칸이 넓을 때만 보인다(누르면 뜨는 설명에는 늘 있음).
// lead: 제목 줄 오른쪽에 함께 둘 시장 단추 묶음. note: 새로 받지 못해 앞서 받은 목록을 보일 때의 까닭.
const US_ROWS=8;
const usName=n=>String(n).replace(/,?\s+(?:Inc|Incorporated|Corp|Corporation|Company|Co|Ltd|Limited|PLC|plc|N\.?V|S\.?A)\.?$/,'')||String(n);
function renderUsRadar(host,{us,value=null,loading=false,held=new Set(),note='',now=Date.now(),lead=null,onPick,onRetry=null}={}){
 const doc=host?.ownerDocument||root.document;if(!doc||!host||!us)return null;
 style(doc,host);const el=make(doc),wrap=el('section','ldr ldr-usbox');wrap.dataset.module='leader-radar-us-v1';
 const retry=()=>{if(!onRetry)return [];const b=el('button','ldr-retry','다시 받기');b.type='button';b.setAttribute('aria-label','미국 목록 다시 받기');b.addEventListener('click',()=>onRetry());return [b]};
 const head=el('div','ldr-ushead'),name=el('div');name.append(el('h3',null,'주도주 레이더 · 미국'));head.append(name,...(lead?[lead]:[]));wrap.append(head);
 if(!value?.ok||!value.rows.length){const p=el('p','ldr-note',note||(loading||!value?'미국 목록을 받는 중이에요.':value.ok?'받은 미국 목록이 비어 있어요.':value.message||'미국 목록을 받지 못했어요.'));p.setAttribute('role','status');wrap.append(p,...retry());host.replaceChildren(wrap);return wrap}
 const when=value.at?new Date(value.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' KST':'시각 미확인';
 const sess=us.marketState?.(value,now)?.text||'';
 name.append(el('p','ldr-note',(value.stale?'지난 목록 · ':'')+(sess?sess+' · ':'')+when+' 기준'));
 if(note)wrap.append(el('p','ldr-note ldr-part',note),...retry());
 const grid=el('div','ldr-uslists');
 const list=(title,rows,empty)=>{
  const box=el('div','ldr-uslist');box.append(el('h4',null,title));grid.append(box);if(!rows.length){box.append(el('p','ldr-note',empty));return}
  const ol=el('ol');
  rows.forEach((x,i)=>{const li=el('li'),b=el('button'),hot=finite(x.ratio)&&x.ratio>=2?x.ratio.toFixed(1)+'배':'',mine=held.has(x.code);b.type='button';
   b.title=x.name+' ('+x.code+')'+(mine?' · 보유':'')+(hot?' · 거래량 평소의 '+hot:'')+' · 눌러서 종목 분석과 매매 계획 보기';
   b.setAttribute('aria-label',(i+1)+'위 '+x.name+' '+x.code+(mine?', 보유':'')+', 등락률 '+pct(x.rate)+', 거래대금 '+us.usd(x.usd)+(hot?', 거래량 평소의 '+hot:''));
   b.addEventListener('click',()=>onPick?.(x));
   const n=el('span','ldr-usname',(mine?'◆ ':'')+usName(x.name)),more=el('span','ldr-usmore',hot);more.append(el('small',null,x.code));
   b.append(el('span','ldr-usrank',String(i+1)),n,more,el('span','ldr-usrate '+(x.rate>0?'ldr-up':x.rate<0?'ldr-down':''),pct(x.rate)),el('span','ldr-usval',us.usd(x.usd)));
   li.append(b);ol.append(li)});
  box.append(ol);
 };
 list('거래대금 상위',us.rank(value.rows,{metric:'turnover',filter:'stock'}).slice(0,US_ROWS),'목록에 주식이 없어요.');
 list('급등 상위',us.rank(value.rows.filter(x=>x.rate>0),{metric:'rate',filter:'stock'}).slice(0,US_ROWS),'오른 종목이 없어요.');
 wrap.append(grid,el('p','ldr-note',us.sourceText(value)+' '+value.rows.length+'종목 안의 순위예요. 미국 전체 순위가 아니고 ETF는 뺐어요. ◆ 보유, 배수는 평소 대비 거래량. 매수 신호가 아닙니다.'));
 host.replaceChildren(wrap);return wrap;
}

// +3% 절반 가격(순수): 1차만 샀을 때와 다 샀을 때가 다르므로 나눠 준다. 매도 목표와 같은 값이면 빼서 한 줄로 합친다.
function halves(pull){
 const s=pull?.steps||[],at=x=>({n:x.n,price:x.takeHalf,same:x.takeHalf>=pull.target});
 return s.length>1?[at(s[0]),at(s.at(-1))]:s.length?[at(s[0])]:[];
}
const halfRows=(pull,c)=>halves(pull).filter(x=>!x.same).map((x,i,a)=>['절반 익절 (+'+RULES.takeHalf+'%)'+(pull.steps.length>1?' · '+x.n+'차'+(x.n===pull.steps[0].n?'만':'까지')+' 샀다면':''),money(x.price,c)]);
function renderPlan(doc,p){
 if(!doc||!p)return null;const el=make(doc);
 const wrapStyle=()=>style(doc,wrap);
 const wrap=el('section','ldr');wrap.dataset.module='leader-plan-v1';
 const head=el('h3',null,'주도주 매매 계획 · '+(p.mode==='day'?'단타':'스윙')+' · 참고 신호 '+p.passed+'/'+p.flags.length);
 const bs=el('div','ldr-badges');for(const f of p.flags)bs.append(badge(el,f));
 wrapStyle();wrap.append(head,bs);
 const grid=el('div','ldr-plan'),c=p.currency;
 const box=(title,rows,notes)=>{const b=el('div','ldr-box');b.append(el('h4',null,title));const s=el('div','ldr-steps');for(const [k,v] of rows)s.append(el('span',null,k),el('b',null,v));b.append(s);for(const n of notes||[])b.append(el('p','ldr-note',n));grid.append(b)};
 box('눌림 분할 · '+(p.mode==='day'?'그날':'최근 20봉')+' 고점 '+money(p.pullback.base,c)+' 기준',[...p.pullback.steps.map(s=>[s.n+'차 '+s.pct+'%',money(s.price,c)]),['손절 · '+(p.pullback.stopBy==='box'?'박스 하단':'평균가 −'+RULES.stopLoss+'%'),money(p.pullback.stop,c)],...halfRows(p.pullback,c),['매도 목표 · '+(p.mode==='day'?'그날 고점':'전고점'),money(p.pullback.target,c)]],[p.pullback.steps.length?'손절은 마감된 최근 '+RULES.boxBars+'봉 저점(박스 하단)과 산 값 평균 −'+RULES.stopLoss+'% 가운데 먼저 닿는 값입니다.':'최근 '+RULES.boxBars+'봉 저점이 첫 매수 가격보다 높아 살 단계가 없습니다.']);
 if(p.mode!=='day')box('종가에서 나눠 살 때(참고) · 종가 '+money(p.close,c)+' · '+p.swing.trend,[...p.swing.steps.map((s,i)=>[(i+1)+'차 '+s.pct+'%',money(s.price,c)]),['절반 익절 (+3%)',money(p.swing.takeHalf,c)],['전량 정리',p.swing.candleOpen?'장대양봉 시가 '+money(p.swing.candleOpen,c)+' 이탈':'장대양봉 아님 · 위 손절가 기준']],['3차까지 모두 체결될 때의 평균가 기준 +3%입니다. 2~3일에서 1주일 보유를 전제로 합니다.']);
 const day=p.mode==='day';
 box(day?'단타 원칙':'비중·시간 원칙',[['최대 종목 수',p.sizing.maxNames+'종목'],['종목당 비중',Math.round(p.sizing.maxWeight*100)+'% 이하'],['종가베팅 조건',p.closingBet.ok?'충족':'미충족'],['52주 고점 대비',pct(p.from52)]],
  day?['09:50~10:00에 판단하고 장 초반 급등은 추격하지 않습니다.','갭 상승 종목은 약 1시간 유지 여부를 봅니다.','단타 물량은 당일 종가 전에 정리합니다.']:['종가베팅: '+p.closingBet.needs+'.','대장주가 아니면(2등주·소외주) 원칙상 제외합니다.']);
 wrap.append(grid,el('p','ldr-note','『빅 트레이더의 주도주 매매법』과 홍인기 원칙을 일봉에 적용한 규칙 계산값입니다. 호가 단위로 내림했습니다. 분봉·호가·수급은 확인하지 않았고 매수·매도 지시가 아닙니다.'));
 return wrap;
}

function renderSession(host,now=Date.now()){
 const doc=host?.ownerDocument||root.document;if(!doc||!host)return null;
 style(doc,host);const el=make(doc),s=session(now);
 const key=s.phase.key+'|'+s.phase.label;if(host.dataset.ldrKey===key)return host;host.dataset.ldrKey=key;
 const band=el('div','ldr-session');band.setAttribute('role','img');band.setAttribute('aria-label','한국장 시간대 · 현재 '+s.phase.label);
 for(const [i,p] of s.phases.slice(1,7).entries()){const span=el('span',p.key+(s.index===i+1?' now':''),p.label);span.title=p.tip;band.append(span)}
 const tip=el('p','ldr-session-tip');tip.append(el('b',null,'지금 · '+s.phase.label),doc.createTextNode(s.phase.tip));
 host.replaceChildren(band,tip);return host;
}

function rulesBox(doc,holdings,leaderCodes){
 if(!doc)return null;const el=make(doc),r=portfolioRules(holdings,leaderCodes);
 const box=el('section','prk-box');box.dataset.module='leader-rules-v1';box.append(el('h3',null,'주도주 원칙 점검'));
 const kv=el('div','prk-kv');
 const item=(label,value,bad)=>{const d=el('div',null,label),b=el('b',null,value);if(bad)b.style.color='#ffb0ae';d.append(b);kv.append(d)};
 item('보유 종목 수',r.count+' / 최대 '+r.maxNames,r.tooMany);
 item(Math.round(r.maxWeight*100)+'% 초과 종목',r.over.length+'종목',r.over.length>0);
 item('오늘 대장주 보유',r.leaderKnown?r.leadersHeld.length+'종목':'테마 미수신',false);
 item('대장주 아닌 국내 종목',r.leaderKnown?r.nonLeaders.length+'종목':'확인 불가',r.leaderKnown&&r.nonLeaders.length>0);
 box.append(kv);
 if(r.over.length)box.append(el('p','prk-note','비중 초과: '+r.over.map(x=>x.label+' '+(x.weight*100).toFixed(0)+'%').join(', ')));
 if(r.leaderKnown&&r.nonLeaders.length)box.append(el('p','prk-note','오늘 주도 테마 대장주가 아닌 종목: '+r.nonLeaders.slice(0,6).map(x=>x.label).join(', ')+(r.nonLeaders.length>6?' 외 '+(r.nonLeaders.length-6)+'종목':'')));
 box.append(el('p','prk-note','스윙은 최대 '+r.maxNames+'종목, 종목당 원금 '+Math.round(r.maxWeight*100)+'% 이하가 원칙입니다. 대장주 판정은 오늘 주도 테마의 거래대금 1위 기준이며 장기 보유 종목에는 맞지 않을 수 있습니다.'));
 return box;
}

// 홈 대장주에서 같은 종목은 한 번만(순수): 종목코드가 같거나, 이름이 같은 회사(미국의 A주·C주)이면 순위가 앞선 것만 남기고 나머지는 그 종목의 dup에 모은다.
const company=s=>String(s||'').toLowerCase().replace(/\b(class|cl)\.?\s*[a-c]\b|클래스\s*[a-c]|[,.()]/g,' ').replace(/\s+/g,' ').trim();
function uniqueStocks(list,of=x=>x){
 const out=[],seen=new Map();
 for(const x of list){const s=of(x),keys=['c:'+String(s.code||''),'n:'+company(s.name)].filter(k=>k.length>2),had=keys.map(k=>seen.get(k)).find(Boolean);
  if(had){had.dup.push(x);continue}const row={x,dup:[]};out.push(row);for(const k of keys)seen.set(k,row)}
 return out;
}
// 원칙을 많이 채운 순, 같으면 거래대금 순. 한 종목이 여러 테마의 1등이면 한 줄로 합치고 테마 이름을 all에 모은다.
const byRule=list=>uniqueStocks(list.slice().sort((a,b)=>b.leader.passed-a.leader.passed||(b.leader.won??b.leader.val??0)-(a.leader.won??a.leader.val??0)),t=>t.leader).map(r=>({...r.x,all:[r.x,...r.dup].map(t=>t.theme)}));
function themeNames(el,t){const s=el('span',null,t.theme+(t.all.length>1?' 외 '+(t.all.length-1):''));if(t.all.length>1)s.title=t.all.join(', ');return s}
// Home one-line summary: top leaders, money-flow theme and market trend lights.
// us: 미국 시간대이면 {api:MYInvestUsTopV1, value:마지막 응답}. 둘째 칸은 급등 1위.
// lead: {api:주도주 고르기 모듈, value:결과, loading}. 오늘의 주도주는 TOP20·투자 전략과 같은 기준(leader-pick-v1)의 앞 세 종목이다.
// themeState: 테마가 없을 때의 까닭(loading|failed|partial|none|login). 이유를 모르면 '—'.
const THEME_WHY={loading:'테마 불러오는 중',failed:'테마 자료를 못 받았어요',partial:'테마를 일부만 받아 아직 못 정했어요',none:'지금 오르는 테마가 없어요',login:'로그인하면 보여요'};
function renderHomeSummary(host,{themes,themeState=null,trend=[],us=null,lead=null,onPick,onOpen,onUs}={}){
 const doc=host?.ownerDocument||root.document;if(!doc||!host)return null;
 style(doc,host);const el=make(doc);
 const wrap=el('div','ldr-home');wrap.dataset.module='leader-home-v1';
 const part=(title)=>{const p=el('div','ldr-home-part');p.append(el('b',null,title));wrap.append(p);return p};
 const a=part(us?'오늘의 주도주 · 미국':'오늘의 주도주'),L=lead?.value,picks=L?.ok?L.leaders.slice(0,3):[],basis=lead?.api?.basisText?.(L)||'';
 for(const x of picks){
  const b=el('button','ldr-home-pick');b.type='button';b.append(doc.createTextNode(x.name.slice(0,18)+' '),el('span',x.rate>=0?'ldr-up':'ldr-down',pct(x.rate)));if(x.top)b.append(el('span','ldr-home-top','대장주'));
  b.title=(x.top?x.themes.join(', ')+' 대장주 · ':'')+'주도주 '+x.rank+'번째 · 거래대금 '+(us?us.api.usd(x.value):eok(x.value))+' · '+basis+' · 눌러서 차트 미리보기';b.addEventListener('click',()=>onPick?.(x,x.themes[0]||''));a.append(b)}
 if(!picks.length){const s=el('span','ldr-home-muted',L?.ok?(L.passed&&(L.unknown||L.left)?'네 조건을 모두 확인한 종목이 아직 없어요':'네 조건을 모두 채운 종목이 없어요'):lead?.loading||!L?'주도주 고르는 중':L.msg||'주도주를 고르지 못했어요');s.title=lead?.api?.countText?.(L)||'';a.append(s)}
 else if(basis){a.title=basis+(L.note?' · '+L.note:'');if(L.note||lead.api.late?.(L))a.append(el('span','ldr-home-muted',basis))}
 if(us){
  const v=us.value,rows=v?.ok?v.rows:[];
  const f=part('급등 1위 · 미국'),hot=rows.length?us.api.rank(rows,{metric:'rate',filter:'stock'})[0]:null;
  if(hot){const b=el('button','ldr-home-light');b.type='button';b.textContent=hot.name.slice(0,18)+' '+pct(hot.rate);b.title='Yahoo 공개 목록(거래 활발·상승 상위) 안 등락률 1위 · 눌러서 미국 TOP20';b.addEventListener('click',()=>onUs?.());f.append(b)}else f.append(el('span','ldr-home-muted','—'));
 }else{
 const money=flow(themes)[0]||null;
 const f=part('돈 몰리는 테마');
 if(money){const s=el('span','ldr-home-val',money.theme+' '+(money.share===null?'':(money.share*100).toFixed(0)+'%'));s.title='주도 테마 안 거래대금 비중 1위 · 상승률 '+money.rateRank+'위';f.append(s)}else f.append(el('span','ldr-home-muted',themes?.length?'테마 거래대금 값이 없어요':Object.hasOwn(THEME_WHY,themeState)?THEME_WHY[themeState]:'—'));
 }
 const m=part('시장 추세');
 if(trend.length)for(const x of trend.slice(0,4)){const t=tone(x),c=el('button','ldr-home-light '+(t.cls||''));c.type='button';c.textContent=x.name.replace('필라델피아 ','');c.title=x.name+' · '+t.text+' · 눌러서 시장 화면';c.addEventListener('click',()=>onOpen?.());m.append(c)}
 else{const c=el('button','ldr-home-light');c.type='button';c.textContent='시장 화면에서 확인';c.addEventListener('click',()=>onOpen?.());m.append(c)}
 host.replaceChildren(wrap);return wrap;
}
function tone(x){return root.MYInvestMarketTrendV1?.tone?.(x)??{cls:'',text:''}}
const api=Object.freeze({renderHomeSummary,uniqueStocks,RULES,PHASES,amountWon,leaders,flow,plan,session,portfolioRules,split,halves,holdStop,money,renderRadar,renderUsRadar,marketButtons,renderPlan,renderSession,rulesBox,tick,round});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestLeaderRadarV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);

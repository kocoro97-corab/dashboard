(function(root){
'use strict';
const CURRENCIES=Object.freeze({KRW:'원화 (KRW)',USD:'달러 (USD)'});
const PERIODS=Object.freeze({range:'선택 기간',week:'주간',month:'월간'});
const DIMENSIONS=Object.freeze({all:'전체',regime:'시장 국면',overall:'전체',total:'전체',strategy:'전략',style:'투자 방식',market:'시장',industry:'산업',theme:'테마',scope:'투자 구분',weekday:'요일',holding:'보유',currency:'통화'});
const CATEGORY=Object.freeze({day:'단타',swing:'스윙',long:'중장기','risk-on':'위험선호',neutral:'중립','risk-off':'위험회피',unknown:'미확인'});
const REVIEW_PRIORITY=Object.freeze({'risk-review':'위험 대응 우선','holding-review':'보유 조건 점검','positive-history':'과거 양의 순손익 · 우선 검토','preferred-unverified':'선호 전략 · 성과 근거 부족','insufficient-history':'성과 근거 부족 · 판단 보류','watch-only':'관망','nonpositive-history':'과거 순손익 0 이하 · 주의'});
function reviewPriority(x,historyN,historyReturn){
 const p=x.reviewPriority;if(p==null)return null;
 const expected=['reduce-review','exit-review'].includes(x.action)?['risk-review']:x.action==='hold-review'?['holding-review']:x.action==='watch'?['watch-only']:historyN===null?[x.preferenceMatch===true?'preferred-unverified':'insufficient-history']:historyReturn===0?['positive-history','nonpositive-history']:historyReturn>0?['positive-history']:['nonpositive-history'];
 // A positive exact ratio can round to zero bps; do not infer sign from rounded display.
 if(!own(REVIEW_PRIORITY,p)||!expected.includes(p))throw Error('COACH_REVIEW_PRIORITY');return p;
}
const PAGE_SIZE=24;
const MESSAGES=Object.freeze({unavailable:'연결된 코칭 집계 자료가 없습니다. 임의 수치를 대신 표시하지 않습니다.',loading:'코칭 집계를 준비하고 있습니다.',error:'코칭 자료를 확인하지 못했습니다. 이전 자료는 표시하지 않습니다.',stale:'코칭 자료 표시 기간이 지났습니다. 이전 자료는 표시하지 않습니다.',auth:'현재 로그인 세션을 확인할 수 없습니다.',suspended:'화면을 다시 열면 현재 세션의 자료를 확인합니다.'});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const list=(v,limit)=>{if(!Array.isArray(v)||v.length>limit)throw Error('COACH_LIST');return v;};
const text=(v,{max=400,empty=false}={})=>{if(typeof v!=='string'||v.length>max||!empty&&!v.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v))throw Error('COACH_TEXT');return v;};
const optional=(v,fn)=>v==null?null:fn(v);
const number=(v,min,max)=>{if(!Number.isFinite(v)||v<min||v>max)throw Error('COACH_NUMBER');return v;};
const time=v=>{if(!Number.isSafeInteger(v)||v<0||v>253402300799999)throw Error('COACH_TIME');return v;};
const count=v=>{if(!Number.isSafeInteger(v)||v<0)throw Error('COACH_COUNT');return v;};
const minor=v=>{if(!Number.isSafeInteger(v))throw Error('COACH_MONEY');return v;};
const currency=v=>{if(typeof v!=='string'||!own(CURRENCIES,v))throw Error('COACH_CURRENCY');return v;};
const date=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('COACH_DATE');
 const t=Date.parse(v),iso=Number.isFinite(t)?new Date(t).toISOString():'';
 if(iso.slice(0,10)!==v)throw Error('COACH_DATE');return v;
};
const share=v=>number(v,0,1);
const returns=v=>number(v,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER);
function sized(q,cost,loss,entryHigh,stop){
 if(q===null&&cost==null&&loss==null)return {quantity:null,plannedCostMinor:null,modeledLossMinor:null,sizeStatus:null};
 const suppress=sizeStatus=>({quantity:null,plannedCostMinor:null,modeledLossMinor:null,sizeStatus});
 // Amounts are exact minor units. The high end of the range is the
 // conservative entry reference; expenses and adverse slippage only add risk.
 if(q===null||!Number.isSafeInteger(cost)||!Number.isSafeInteger(loss)||cost<0||loss<0)return suppress('invalid');
 const n=BigInt(q),paid=BigInt(cost),risk=BigInt(loss);
 if(n===0n?paid!==0n||risk!==0n:
    paid<n*BigInt(entryHigh)||risk<paid-n*BigInt(stop)||risk>paid||paid%n!==0n||risk%n!==0n)return suppress('invalid');
 return {quantity:q,plannedCostMinor:cost,modeledLossMinor:loss,sizeStatus:null};
}
function snapshot(v,now){
 if(v==null)return {phase:'unavailable'};
 try{
  if(v.schemaVersion!==1||!['ready','unavailable','loading','error'].includes(v.status))return {phase:'error'};
  if(v.status!=='ready')return {phase:v.status};
  if(!['actual','synthetic'].includes(v.source)||time(v.asOf)>now||time(v.expiresAt)<=v.asOf)return {phase:'error'};
  if(v.expiresAt<=now)return {phase:'stale'};
  const r=v.report;
  let statCount=0;
  const periods=list(r.periods,180).map(p=>{
   if(typeof p.kind!=='string'||!own(PERIODS,p.kind))throw Error('COACH_PERIOD');
   const from=date(p.from),to=date(p.to);
   if(from>to)throw Error('COACH_RANGE');
   const stats=list(p.stats,50000);statCount+=stats.length;
   if(statCount>150000)throw Error('COACH_TOTAL_STATS');
   return {kind:p.kind,label:text(p.label),from,to,stats:stats.map(s=>{
    const n=count(s.n),wins=count(s.wins);
    if(wins>n)throw Error('COACH_COUNTS');
    const winRate=optional(s.winRate,share);
    if(winRate!==null&&(!n||Math.abs(winRate-wins/n)>1e-8))throw Error('COACH_RATE');
    return {dimension:text(s.dimension),key:text(s.key),currency:currency(s.currency),n,wins,winRate,
     weightedReturn:optional(s.weightedReturn,returns),payoff:optional(s.payoff,x=>number(x,0,Number.MAX_SAFE_INTEGER)),netMinor:optional(s.netMinor,minor)};
   })};
  });
  const habits=list(r.habits,50).map(h=>{
   const eligible=count(h.eligible),observed=count(h.observed),unknown=count(h.unknown);
   if(observed>eligible)throw Error('COACH_HABIT');
   return {id:text(h.id),label:text(h.label),observed,eligible,unknown,interpretation:text(h.interpretation,{empty:true})};
  });
  const holdings=list(r.holdings,200).map(h=>({listingId:text(h.listingId,{max:96}),label:text(h.label),currency:currency(h.currency),
   weight:optional(h.weight,share),industry:optional(h.industry,text),industryWeight:optional(h.industryWeight,share),
   theme:optional(h.theme,text),historyN:optional(h.historyN,count),historyReturn:optional(h.historyReturn,returns),
   conditions:list(h.conditions,20).map(c=>({label:text(c.label),text:text(c.text)})),
   evidence:list(h.evidence,20).map(e=>{
    const asOf=time(e.asOf);if(asOf>v.asOf)throw Error('COACH_EVIDENCE_FUTURE');
    return {kind:text(e.kind),asOf,ref:text(e.ref,{max:128})};
   })}));
  const comparisons=list(r.comparisons,100).map(c=>{
   const actualN=count(c.actualN),modelN=count(c.modelN),matchedN=count(c.matchedN);
   if(matchedN>Math.min(actualN,modelN))throw Error('COACH_MATCH');
   let actualMean=optional(c.actualMean,returns),modelMean=optional(c.modelMean,returns);
   let delta=optional(c.delta,returns);
   // The report needs enough pairs and both complete cohorts before comparing.
   if(matchedN<3||actualN!==matchedN||modelN!==matchedN||actualMean===null||modelMean===null||
     delta===null||Math.abs(delta-(actualMean-modelMean))>1e-10*Math.max(1,Math.abs(delta))){
    actualMean=modelMean=delta=null;
   }
   return {label:text(c.label),currency:currency(c.currency),actualN,modelN,matchedN,actualMean,modelMean,delta,reason:optional(c.reason,x=>text(x,{empty:true}))};
  });
  const fillSummary=list(r.fillSummary??[],2).map(x=>{
   const sellFills=count(x.sellFills),wins=count(x.wins),losses=count(x.losses),flat=count(x.flat);
   if(wins+losses+flat!==sellFills)throw Error('COACH_FILL_COUNTS');
   return {currency:currency(x.currency),sellFills,wins,losses,flat,netMinor:minor(x.netMinor),matchedCostMinor:count(x.matchedCostMinor)};
  });
  if(new Set(fillSummary.map(x=>x.currency)).size!==fillSummary.length)throw Error('COACH_FILL_DUPLICATE');
  const plans=list(r.plans??[],100).map(x=>{
   const entryLowMinor=minor(x.entryLowMinor),entryHighMinor=minor(x.entryHighMinor),stopMinor=minor(x.stopMinor),targetMinor=minor(x.targetMinor);
   if(!(0<stopMinor&&stopMinor<entryLowMinor&&entryLowMinor<=entryHighMinor&&entryHighMinor<targetMinor)||!['new','holding'].includes(x.scope)||!['DAY','SWING'].includes(x.horizon)||!(x.scope==='new'?['watch','entry-review']:['hold-review','add-review','reduce-review','exit-review']).includes(x.action)||time(x.observedAt)>v.asOf||time(x.validUntil)<v.expiresAt||x.validUntil<=now)throw Error('COACH_PLAN');
   const quantity=optional(x.quantity,count);
   if(quantity!==null&&!['entry-review','add-review'].includes(x.action))throw Error('COACH_PLAN_SIZE');
   const figures=sized(quantity,x.plannedCostMinor,x.modeledLossMinor,entryHighMinor,stopMinor);
   const historyN=optional(x.historyN,count),historyReturn=optional(x.historyReturn,returns);
   if((historyN===null)!==(historyReturn===null)||historyN!==null&&historyN<2||x.preferenceMatch!=null&&typeof x.preferenceMatch!=='boolean')throw Error('COACH_PLAN_HISTORY');
   return {listingId:text(x.listingId,{max:96}),currency:currency(x.currency),scope:x.scope,horizon:x.horizon,strategy:text(x.strategy),marketRegime:text(x.marketRegime),action:x.action,entryLowMinor,entryHighMinor,stopMinor,targetMinor,condition:text(x.condition),invalidation:text(x.invalidation),reason:text(x.reason),preferenceMatch:x.preferenceMatch??null,historyN,historyReturn,reviewPriority:reviewPriority(x,historyN,historyReturn),...figures};
  });
  // Independent ceilings are not a shared budget, even when only one of
  // several add/entry plans has a positive amount in the incoming snapshot.
  const additions=plans.filter(p=>p.action==='entry-review'||p.action==='add-review');
  const funded=additions.filter(p=>p.quantity>0);
  const shared=r.allocationBasis==='shared-conditional'&&new Set(funded.map(p=>JSON.stringify([p.currency,p.listingId]))).size===funded.length;
  if(!shared&&additions.length>1&&funded.length)for(const p of additions)
   Object.assign(p,{quantity:null,plannedCostMinor:null,modeledLossMinor:null,sizeStatus:'unreserved'});
  return {phase:'ready',source:v.source,asOf:v.asOf,expiresAt:v.expiresAt,
   report:{periods,habits,holdings,comparisons,fillSummary,plans,...(shared?{allocationBasis:'shared-conditional'}:{}),warnings:list(r.warnings,80).map(w=>text(w))}};
 }catch{return {phase:'error'}}
}
const percent=new Intl.NumberFormat('ko-KR',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
const decimal=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
const dateTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
const money=Object.freeze({KRW:new Intl.NumberFormat('ko-KR',{style:'currency',currency:'KRW'}),USD:new Intl.NumberFormat('ko-KR',{style:'currency',currency:'USD',currencyDisplay:'code'})});
const fmt=(v,f)=>v==null?'미확인':f(v);
const pct=v=>fmt(v,percent.format);
const num=v=>fmt(v,decimal.format);
const amount=(n,ccy)=>fmt(n,x=>{
 if(ccy!=='USD')return money[ccy].format(x);
 const minor=BigInt(x),abs=minor<0n?-minor:minor,whole=abs/100n,frac=String(abs%100n).padStart(2,'0');
 const signed=minor<0n?(whole===0n?-0:-whole):whole;
 return money.USD.formatToParts(signed).map(p=>p.type==='fraction'?frac:p.value).join('');
});
const stamp=t=>dateTime.format(t)+' KST';
const el=(tag,t,cls)=>{const n=root.document.createElement(tag);if(t!=null)n.textContent=t;if(cls)n.className=cls;return n;};
const note=t=>el('p',t,'icv1-muted');
function section(title){const s=el('section',null,'icv1-panel');s.append(el('h2',title));return s;}
function pair(host,label,value){const d=el('div');d.append(el('dt',label),el('dd',value));host.append(d)}
function rows(host,values,make){const ul=el('ul',null,'icv1-grid');for(const v of values){const item=el('li',null,'icv1-card');make(item,v);ul.append(item)}host.append(ul);}
function groups(host,values,filter,draw,empty,key,pages,update){
 const show=Object.keys(CURRENCIES).filter(c=>!filter||c===filter);
 let found=false;
 for(const c of show){
  const subset=values.filter(x=>x.currency===c);
  if(!subset.length)continue;
  found=true;const g=el('section',null,'icv1-currency');g.append(el('h3',CURRENCIES[c]));
  const id=key+':'+c,total=Math.ceil(subset.length/PAGE_SIZE),page=Math.min(pages.get(id)??0,total-1);
  rows(g,subset.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE),draw);
  if(total>1){
   const nav=el('div',null,'icv1-paging');
   const prev=el('button','이전'),next=el('button','다음');prev.type=next.type='button';
   prev.disabled=page===0;next.disabled=page+1>=total;
   for(const [button,at] of [[prev,page-1],[next,page+1]])button.addEventListener('click',()=>{
    if(!button.disabled){update(id,at);root.document.getElementById?.('coach-filter-status')?.focus?.({preventScroll:true})}
   });
   nav.append(prev,el('span',num(page+1)+' / '+num(total)+'페이지'),next);g.append(nav);
  }
  host.append(g);
 }
 if(!found)host.append(note(empty));
}
function selectField(parent,label,key){
 const l=el('label'),s=el('select');s.name=key;l.append(el('span',label),s);parent.append(l);return s;
}
function options(select,values){
 const prior=select.value;
 select.replaceChildren();
 for(const [val,label] of values){const o=el('option',label);o.value=val;select.append(o)}
 select.value=values.some(([val])=>val===prior)?prior:values[0]?.[0]||'';
}
function create(){
 let view=null,ctx=null,phase='unmounted',state=null,notice=null,controls=null,periodKind=null,period=null,ccy=null,body=null;
 let timer=null,provider=null,unsubscribe=null,reading=false,pageDormant=false;
 const pages=new Map();
 const changePage=(id,i)=>{pages.set(id,i);refresh()};
 const isAuth=()=>ctx?.authenticated?.()===true;
 function hide(){
  if(!view)return;
  pageDormant=true;bind(null);clear('suspended');
 }
 function wake(){
  if(!view||!pageDormant||root.document.hidden===true)return;
  pageDormant=false;refresh();
 }
 function visibility(){if(root.document.hidden===true)hide();else wake();}
 function sessionChanged(event){
  if(event.key===null||event.key==='invest_session_token'||event.key==='myinvest_v2_dev:invest_session_token')refresh();
 }
 function lifecycle(add){
  const method=add?'addEventListener':'removeEventListener';
  root[method]?.('pagehide',hide);
  root[method]?.('pageshow',wake);
  root[method]?.('storage',sessionChanged);
  root.document[method]?.('visibilitychange',visibility);
 }
 function cancel(){if(timer!==null)root.clearTimeout(timer);timer=null;}
 function clear(next){
  cancel();pages.clear();state=null;phase=next;
  controls.disabled=true;options(period,[]);body.replaceChildren();notice.textContent=MESSAGES[next];
 }
 function bind(source){
  if(source===provider)return;
  try{unsubscribe?.()}catch{}unsubscribe=null;provider=source;
  if(typeof source?.subscribe==='function'){
   const remove=source.subscribe(()=>{if(view&&source===provider&&!reading)refresh()});
   if(typeof remove==='function')unsubscribe=remove;
  }
 }
 function arm(){
  cancel();if(!state)return;
  timer=root.setTimeout(()=>{
   timer=null;if(!view||!state)return;
   if(state.expiresAt<=Date.now()){clear('stale');return;}
   refresh();
  },Math.max(1,Math.min(2147483647,state.expiresAt-Date.now())));
 }
 function render(){
  const {report,source,asOf}=state;
  controls.disabled=false;
  notice.textContent=(source==='actual'?'실제 기록 기반 집계':'합성 검증용 자료 · 실제 투자 성과 아님')+' · 기준 '+stamp(asOf);
  const visiblePeriods=report.periods.filter(p=>p.kind===periodKind.value);
  options(period,visiblePeriods.map((p,i)=>[String(i),p.label+' ('+p.from+' ~ '+p.to+')']));
  period.disabled=visiblePeriods.length===0;
  const selected=visiblePeriods[Number(period.value)],filter=ccy.value;
  body.replaceChildren();
  // Pattern dashboard per currency from the same validated period stats (no new read).
  const patterns=root.MYInvestCoachPatternV1;
  if(selected&&patterns)for(const c of Object.keys(CURRENCIES).filter(c=>!filter||c===filter)){const m=patterns.model(selected.stats,c);if(m.groups.length||filter===c)body.append(patterns.render(root.document,m))}
  const stats=section('기간별 매매 집계');
  if(selected){
   stats.append(note(selected.label+' · '+selected.from+' ~ '+selected.to));
   groups(stats,selected.stats,filter,(card,x)=>{
    card.append(el('strong',(own(DIMENSIONS,x.dimension)?DIMENSIONS[x.dimension]:x.dimension)+' · '+((x.dimension==='regime'||x.dimension==='style'||x.key==='unknown')&&own(CATEGORY,x.key)?CATEGORY[x.key]:x.key)));
    const d=el('dl');pair(d,'전체 / 이익',num(x.n)+' / '+num(x.wins));pair(d,'승률',pct(x.winRate));
    pair(d,'가중 수익률',pct(x.weightedReturn));pair(d,'손익비',num(x.payoff));pair(d,'순손익',amount(x.netMinor,x.currency));
    card.append(d);
   },'선택한 통화의 유효 집계가 없습니다.','stats',pages,changePage);
  }else stats.append(note('이 구간에 집계된 기간이 없습니다.'));
  stats.append(note('원화와 달러 손익은 합산하지 않습니다. 미확인은 0으로 계산하지 않습니다.'));
  body.append(stats);
  if(report.fillSummary.length){
   const fills=section('매도 체결 기준 실현손익 (FIFO)');
   groups(fills,report.fillSummary,filter,(card,x)=>{const d=el('dl');pair(d,'매도 체결 건수',num(x.sellFills));pair(d,'이익 / 손실 / 보합',[x.wins,x.losses,x.flat].map(num).join(' / '));pair(d,'실현 순손익',amount(x.netMinor,x.currency));pair(d,'매칭 원가',amount(x.matchedCostMinor,x.currency));card.append(d);},'자료 없음','fills',pages,changePage);
   fills.append(note('미종료 포지션의 부분매도도 포함합니다. 종료 포지션 승률 및 증권사 공식 손익과 별개입니다. 전체 조회기간 기준입니다.'));body.append(fills);
  }
  for(const [scope,label] of [['new','신규 투자 조건부 매매계획'],['holding','보유종목 조건부 대응계획']]){
   const plans=section(label);
   groups(plans,report.plans.filter(x=>x.scope===scope),filter,(card,x)=>{
    card.append(el('strong',x.listingId),note((x.horizon==='DAY'?'단타':'스윙')+' · '+x.strategy+' · '+x.marketRegime));
    const d=el('dl');pair(d,'검토 우선구분',x.reviewPriority===null?'미분류':REVIEW_PRIORITY[x.reviewPriority]);pair(d,'검토 방향',({'watch':'관망','entry-review':'진입 검토','hold-review':'보유 검토','add-review':'추가매수 검토','reduce-review':'비중축소 검토','exit-review':'청산 검토'})[x.action]);
    pair(d,'진입 기준 범위',amount(x.entryLowMinor,x.currency)+' ~ '+amount(x.entryHighMinor,x.currency));pair(d,'목표 검토가',amount(x.targetMinor,x.currency));pair(d,'손절 검토가',amount(x.stopMinor,x.currency));
    pair(d,'선호 전략 일치',x.preferenceMatch===null?'미확인':x.preferenceMatch?'일치':'불일치');pair(d,'유사 매도 표본 / 원가가중 수익률',num(x.historyN)+' / '+pct(x.historyReturn));pair(d,'조건부 최대 추가 수량',num(x.quantity));pair(d,'모형상 투자금액',amount(x.plannedCostMinor,x.currency));pair(d,'모형상 손절 손실',amount(x.modeledLossMinor,x.currency));card.append(d,note('조건: '+x.condition),note('무효화: '+x.invalidation),note('근거: '+x.reason));
    if(x.sizeStatus==='invalid')card.append(note('수량 및 손실 계산의 일관성을 확인하지 못했습니다.'));
    if(x.sizeStatus==='unreserved')card.append(note('여러 후보의 공동 위험 한도를 확인하지 못해 수량과 금액을 표시하지 않습니다.'));
   },'검증된 계획이 없습니다.','plans:'+scope,pages,changePage);
   plans.append(note('현 시점 조건부 검토안이며 최적 수익 또는 최대 손실을 보장하지 않습니다. 동일 통화·투자기간·시장 국면·투자 구분 안에서만 과거 성과 기준으로 검토 순서를 정합니다. 선호 일치만으로 우수성을 판단하지 않으며 종목 간 미래 수익률 순위가 아닙니다. 여러 후보의 개별 수량 상한은 합산해 주문할 수 없습니다.'));body.append(plans);
  }
  const habits=section('거래 습관 점검');
  if(report.habits.length)rows(habits,report.habits,(card,h)=>{
   card.append(el('strong',h.label));const d=el('dl');
   pair(d,'관찰 / 판정 가능',num(h.observed)+' / '+num(h.eligible));pair(d,'판정 불가',num(h.unknown));card.append(d);
   if(h.interpretation)card.append(note(h.interpretation));
  });
  else habits.append(note('판정 가능한 습관 자료가 없습니다.'));
  habits.append(note('습관 점검은 원래 조회 전체 범위 기준이며, 위 기간·통화 선택으로 바뀌지 않습니다. 관찰된 패턴은 거래 결과의 원인을 증명하지 않습니다.'));body.append(habits);
  const holdings=section('보유종목 집중도와 조건 점검');
  groups(holdings,report.holdings,filter,(card,h)=>{
   card.append(el('strong',h.label),note(h.listingId));
   const d=el('dl');
   pair(d,'종목 비중',pct(h.weight));pair(d,'산업',h.industry==='unknown'?'미확인':h.industry??'미확인');pair(d,'산업 비중',pct(h.industryWeight));
   pair(d,'테마',h.theme==='unknown'?'미확인':h.theme??'미확인');pair(d,'과거 표본 수',num(h.historyN));pair(d,'과거 수익률',pct(h.historyReturn));
   card.append(d);
   if(h.conditions.length){
    const u=el('ul',null,'icv1-detail');for(const c of h.conditions){const li=el('li');li.append(el('strong',c.label),el('p',c.text));u.append(li)}card.append(u);
   }
   if(h.evidence.length){
    const d2=el('details');d2.append(el('summary','판단에 사용한 자료'));
    const u=el('ul',null,'icv1-detail');for(const x of h.evidence)u.append(el('li',x.kind+' · '+stamp(x.asOf)+' · '+x.ref));d2.append(u);card.append(d2);
   }
  },'선택한 통화의 보유 분석 자료가 없습니다.','holdings',pages,changePage);
  holdings.append(note('기준시점 보유 분석이며 위 거래 기간 선택과 별개입니다. 비중은 각 통화 안에서만 표시합니다. 조건은 점검용이며 매수·매도 지시가 아닙니다.'));body.append(holdings);
  const comparisons=section('실제 기록과 모형 결과 비교');
  groups(comparisons,report.comparisons,filter,(card,c)=>{
   card.append(el('strong',c.label));const d=el('dl');
   pair(d,'실제 / 모형 / 매칭 표본',[c.actualN,c.modelN,c.matchedN].map(num).join(' / '));
   pair(d,'실제 평균',pct(c.actualMean));pair(d,'모형 평균',pct(c.modelMean));pair(d,'수익률 차이',fmt(c.delta,x=>decimal.format(x*100)+'%p'));
   card.append(d);if(c.reason)card.append(note(c.reason));
  },'선택한 통화의 비교 자료가 없습니다.','comparisons',pages,changePage);
  comparisons.append(note('원래 조회 전체 범위의 매칭 결과이며 위 거래 기간 선택과 별개입니다. 모형 결과나 과거 수익률은 미래 성과를 보장하지 않습니다.'));body.append(comparisons);
  const warnings=section('자료 범위와 유의사항');
  if(report.warnings.length){const u=el('ul',null,'icv1-detail');for(const w of report.warnings)u.append(el('li',w));warnings.append(u);}
  else warnings.append(note('추가 유의사항이 전달되지 않았습니다.'));
  body.append(warnings);
 }
 function refresh(){
  if(!view||reading)return {dataState:'unavailable'};
  if(pageDormant||root.document.hidden===true){hide();return {dataState:'unavailable'};}
  let validSession=false;try{validSession=isAuth()}catch{}
  if(!validSession){bind(null);clear('auth');return {dataState:'unavailable'};}
  const timing=root.MYInvestWebPerformance?.reportStart?.('coach','local-snapshot');
  let result='unavailable';
  reading=true;
  try{
   const source=root.MYInvestCoachSourceV1??null;bind(source);
   const previous=state,raw=source?.getSnapshot?.();
   const next=snapshot(raw,Date.now());
   if(next.phase!=='ready'){clear(previous&&previous.expiresAt<=Date.now()&&next.phase==='unavailable'?'stale':next.phase);result=next.phase==='error'?'failed':'unavailable';return {dataState:'unavailable'};}
   timing?.mark('savedSnapshotMs');
   state=next;phase='ready';timing?.mark('analysisCompleteMs');render();timing?.mark('firstDisplayMs');arm();
   result='ready';return {dataState:'ready'};
  }catch{clear('error');result='failed';return {dataState:'unavailable'};}
  finally{reading=false;timing?.mark('finalDomMs');timing?.end(result);}
 }
 return {
  mount(container,context){
   ctx=context;phase='mounted';pageDormant=false;view=el('section',null,'icv1');view.dataset.investCoach='v1';
   const back=el('a','투자 전략으로 돌아가기');back.href='#/strategy';
   // 메뉴 이름·성격 설명은 상단 메뉴와 겹치므로 두지 않는다.
   const intro=el('section',null,'icv1-panel');intro.setAttribute('aria-label','투자코치 보기 조건');
   notice=el('p','코칭 화면 준비 중');notice.id='coach-filter-status';notice.tabIndex=-1;notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');intro.append(notice);
   controls=el('fieldset',null,'icv1-filters');controls.disabled=true;controls.append(el('legend','보기 조건'));
   periodKind=selectField(controls,'기간 구분','kind');period=selectField(controls,'기간','period');
   ccy=selectField(controls,'통화','currency');
   options(periodKind,Object.entries({range:PERIODS.range,week:PERIODS.week,month:PERIODS.month}));
   options(ccy,[['','모든 통화 · 별도 표시'],...Object.entries(CURRENCIES)]);
   for(const control of [periodKind,period,ccy])control.addEventListener('change',()=>{pages.clear();refresh()});
   intro.append(controls);body=el('div',null,'icv1-content');view.append(back,intro);if(root.MYInvestTradeBehaviorV1)view.append(root.MYInvestTradeBehaviorV1.panel(root.document,context));view.append(body);container.replaceChildren(view);lifecycle(true);
  },
  refresh,resume:refresh,
  unmount(){lifecycle(false);cancel();pages.clear();bind(null);pageDormant=false;view?.remove();view=ctx=state=notice=controls=periodKind=period=ccy=body=null;phase='unmounted'},
  getStatus:()=>({status:phase})
 };
}
const api=Object.freeze({create,snapshot});
if(typeof module==='object'&&module.exports)module.exports=api;
else {
 const entry=root.document.currentScript;
 const integrity=entry?.dataset?.reviewIntegrity;
 let reviewUrl=null,reviewAsset=null;
 const REVIEW_ASSET_TIMEOUT_MS=8000;
 if(/^sha256-[A-Za-z0-9+/]{43}=$/.test(integrity||'')){
  const source=new URL(entry.src);
  const revision=source.searchParams.get('dev');
  if(source.origin===root.location.origin&&/^[0-9a-f]{12}$/.test(revision||'')){
   reviewUrl=new URL('investment-review-panel-v1.js?v=2-holding&dev='+revision,source).href;
  }
 }
 function loadReview(){
  if(root.MYInvestReviewPanelV1)return Promise.resolve(true);
  if(!reviewUrl)return Promise.resolve(false);
  if(reviewAsset)return reviewAsset;
  reviewAsset=new Promise(resolve=>{
   const script=root.document.createElement('script');
   script.src=reviewUrl;script.integrity=integrity;script.crossOrigin='anonymous';
   let done=false;
   const timer=root.setTimeout(()=>finish(false),REVIEW_ASSET_TIMEOUT_MS);
   const finish=ok=>{
    if(done)return;
    done=true;root.clearTimeout(timer);
    script.onload=null;script.onerror=null;script.remove();
    resolve(ok&&typeof root.MYInvestReviewPanelV1?.mount==='function');
   };
   script.onload=()=>finish(true);script.onerror=()=>finish(false);
   try{root.document.head.appendChild(script);}catch{finish(false);}
  }).catch(()=>false).then(ok=>{if(!ok)reviewAsset=null;return ok;});
  return reviewAsset;
 }
 root.DashboardPages.register('coach',()=>{const legacy=create();let panel=null,ctx=null,host=null,scope=null,active=false,dormant=false,reviewTiming=null,reviewTarget=null,loadEpoch=0,pendingAttach=null,initialView='overview',notes=null;
 // 맨 위 칸 고르기: 매매 습관(지금까지의 화면) | 복기. 복기 모듈이 없으면 예전 화면 그대로다.
 function frame(container){
  const N=root.MYInvestReviewNotesV1;if(typeof N?.mount!=='function')return container;
  const d=container.ownerDocument,nav=d.createElement('nav'),inner=d.createElement('div'),style=d.createElement('style');style.textContent=N.NAV_CSS||'';nav.className='rvn-nav';nav.setAttribute('aria-label','투자코치 칸');
  for(const [href,text,on] of [['#/coach','매매 습관',initialView!=='review'],['#/coach/review','복기',initialView==='review']]){const a=d.createElement('a');a.href=href;a.textContent=text;if(on)a.setAttribute('aria-current','page');nav.append(a)}
  container.replaceChildren(style,nav,inner);return inner;
 }
 const current=()=>{try{return active&&!dormant&&root.document.hidden!==true&&ctx?.authenticated?.()===true&&root.MYInvestReviewHostV1===host&&host?.enabled===true&&host.currentScope()===scope}catch{return false}};
 const cancelAttach=()=>{loadEpoch++;pendingAttach?.cancel();};
 const hide=()=>{dormant=true;cancelAttach();reviewTiming?.end('cancelled');reviewTiming=null;panel?.invalidate();};const wake=()=>{if(root.document.hidden!==true)dormant=false;};
 const visibility=()=>{if(root.document.hidden===true)hide();else wake();};
 const storage=event=>{if(event.key===null||event.key==='invest_session_token'||event.key==='myinvest_v2_dev:invest_session_token'){cancelAttach();panel?.invalidate();}};
 const developmentSession=()=>{if(!current()){cancelAttach();panel?.invalidate();}};
 const lifecycle=add=>{const method=add?'addEventListener':'removeEventListener';root[method]?.('pagehide',hide);root[method]?.('pageshow',wake);root[method]?.('storage',storage);root[method]?.('myinvest:development-session',developmentSession);root.document[method]?.('visibilitychange',visibility);};
 function attachReview(){
  if(!reviewTarget||!current()||!root.MYInvestReviewPanelV1)return false;
  if(panel)return true;
  const node=reviewTarget.ownerDocument.createElement('div');
  panel=root.MYInvestReviewPanelV1.mount(node,{initialView,isCurrent:current,readSaved:async options=>{if(!current())return null;const v=await host.readSaved(options);if(current()&&v)reviewTiming?.mark('savedSnapshotMs');return current()?v:null;},subscribeInvalidation:fn=>host.subscribeInvalidation(fn)});
  reviewTarget.replaceChildren(node);
  return true;
 }
 return {setRoute(route){initialView=route?.tab||'overview'},mount(container,context){container=frame(container);
  if(initialView==='review'&&root.MYInvestReviewNotesV1){notes=root.MYInvestReviewNotesV1.mount(container,context);return}
  ctx=context;host=root.MYInvestReviewHostV1;active=true;
  try{if(ctx.authenticated()===true&&host?.enabled===true&&typeof host.currentScope==='function'&&typeof host.readSaved==='function'&&typeof host.subscribeInvalidation==='function'&&(reviewUrl||root.MYInvestReviewPanelV1)){
    dormant=root.document.hidden===true;scope=host.currentScope();
    if(typeof scope==='string'&&scope.length>0&&scope.length<=256){
     reviewTarget=container;const message=container.ownerDocument.createElement('p');message.setAttribute?.('role','status');message.textContent='투자코치 저장 화면 준비 중';container.replaceChildren(message);
     attachReview();lifecycle(true);return;
    }
   }}catch{panel?.unmount();panel=null;reviewTarget=null;}
  legacy.mount(container,context);
 },refresh(context,force=false){
 if(notes)return notes.refresh(force);
 if(!panel){
  if(!reviewTarget)return legacy.refresh();
  if(!current())return {dataState:'unavailable'};
  const epoch=loadEpoch;
  if(pendingAttach?.epoch===epoch)return pendingAttach.promise;
  let cancel;const cancelled=new Promise(resolve=>{cancel=()=>resolve(false);});
  const request={epoch,promise:null,cancel};pendingAttach=request;
  request.promise=Promise.race([loadReview(),cancelled]).then(ok=>{
   if(epoch!==loadEpoch||!current())return {dataState:'unavailable'};
   try{if(ok&&attachReview())return this.refresh(context,force);}catch{/* Keep the private view closed. */}
   if(reviewTarget?.firstChild)reviewTarget.firstChild.textContent='투자코치 저장 화면을 불러오지 못했습니다. 다시 조회해 주세요.';
   return {dataState:'unavailable'};
  }).finally(()=>{if(pendingAttach===request)pendingAttach=null;});
  return request.promise;
 }
if(!current()){panel.invalidate();return {dataState:'unavailable'}}const requestedPanel=panel;reviewTiming?.end('cancelled');
 const metric=root.MYInvestWebPerformance?.reportStart?.('coach','saved-review');reviewTiming=metric;
 if(requestedPanel.isReady())metric?.mark('firstDisplayMs');
 let pending;try{pending=force?requestedPanel.refresh():requestedPanel.refreshIfNeeded();}
 catch(error){metric?.end('failed');if(reviewTiming===metric)reviewTiming=null;throw error;}
 return Promise.resolve(pending).then(()=>{
  if(panel!==requestedPanel||!current()){metric?.end('cancelled');return {dataState:'unavailable'}}
  const ready=requestedPanel.isReady();if(ready)metric?.mark('firstDisplayMs');
  metric?.mark('finalDomMs');metric?.end(ready?'ready':'unavailable');
  return {dataState:ready?'ready':'unavailable'};
 }).catch(error=>{metric?.end(current()?'failed':'cancelled');throw error;}).finally(()=>{if(reviewTiming===metric)reviewTiming=null});},resume(){if(notes)return notes.resume();if(!panel)return reviewTarget?{dataState:'unavailable'}:legacy.resume();if(!current()){panel.invalidate();return {dataState:'unavailable'}}// Resume checks cached validity only; never forces an extra read.
 return {dataState:panel.isReady()?'ready':'unavailable'};},unmount(){if(notes){notes.destroy();notes=null;return}active=false;cancelAttach();reviewTiming?.end('cancelled');reviewTiming=null;if(reviewTarget){lifecycle(false);panel?.unmount();panel=null;reviewTarget.replaceChildren();reviewTarget=null;}else legacy.unmount();ctx=host=scope=null;},getStatus(){return notes?{status:'ready'}:panel?{status:panel.isReady()?'ready':'unavailable'}:reviewTarget?{status:'unavailable'}:legacy.getStatus()}};
});
}
})(globalThis);

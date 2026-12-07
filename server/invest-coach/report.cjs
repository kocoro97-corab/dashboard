'use strict';
// Read-only coaching analytics. Consumes independently authorized summaries;
// never collects trades, matches lots, persists user data or executes orders.
const {verifyInput,verifyHoldings}=require('./verify-input.cjs');
const DAY=86400000;
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
const day=t=>fmt.format(t);
const fraction=(net,cost)=>net/cost;
const month=s=>s.slice(0,7);
function week(s){const d=new Date(s+'T00:00:00Z');return new Date(+d-(d.getUTCDay()+6)%7*DAY).toISOString().slice(0,10);}
const rules=Object.freeze({version:'coach-review-v1',rapid:.05,nearHigh:.01,runUp:.05,giveback:.5,longDelayMs:DAY,frequencyMin:4,frequencyRatio:2,postLossPairs:3,minHistory:3,minModel:3,quoteMaxMs:30*60000,contextMaxMs:24*3600000,displayMaxMs:30000});
const ready=(e,asOf)=>e&&e.availableAt<=asOf;
function group(rows,dimension,key,currency){
 let cost=0n,net=0n,gain=0n,loss=0n,wins=0,losses=0;
 for(const r of rows){
  const n=BigInt(r.netMinor);cost+=BigInt(r.costMinor);net+=n;
  if(n>0n){wins++;gain+=n}else if(n<0n){losses++;loss-=n}
 }
 return {dimension,key,currency,n:rows.length,wins,winRate:rows.length?wins/rows.length:null,
  weightedReturn:cost>0n?Number(net)/Number(cost):null,
  payoff:wins&&losses?(Number(gain)/wins)/(Number(loss)/losses):null,
  netMinor:net>=BigInt(Number.MIN_SAFE_INTEGER)&&net<=BigInt(Number.MAX_SAFE_INTEGER)?Number(net):null};
}
function partitions(rows){
 const map=new Map();
 for(const r of rows)for(const [d,k] of [['all','전체'],['style',r.decision?.style??'unknown'],['regime',r.decision?.regime??'unknown'],['industry',r.decision?.industry??'unknown'],['theme',r.decision?.theme??'unknown']]){
  const id=JSON.stringify([d,k,r.currency]);if(!map.has(id))map.set(id,{d,k,cc:r.currency,rows:[]});map.get(id).rows.push(r);
 }
 return Array.from(map.values(),x=>group(x.rows,x.d,x.k,x.cc)).sort((a,b)=>(a.dimension!=='all')-(b.dimension!=='all')||a.dimension.localeCompare(b.dimension)||a.currency.localeCompare(b.currency)||a.key.localeCompare(b.key));
}
function periods(rows,{from,to}){
 const out=[{kind:'range',label:'조회 기간',from:day(from),to:day(to),stats:partitions(rows)}];
 for(const [kind,key,cap] of [['week',week,12],['month',month,12]]){
  const m=new Map();for(const r of rows){const dt=day(r.closeAt),id=key(dt);if(!m.has(id))m.set(id,[]);m.get(id).push(r);}
  const keys=[...m.keys()].sort().reverse().slice(0,cap);
  for(const id of keys){
   const subset=m.get(id),dt=new Date((kind==='week'?id:id+'-01')+'T00:00:00Z');
   const start=dt.toISOString().slice(0,10),end=kind==='week'?new Date(+dt+6*DAY).toISOString().slice(0,10):new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,0)).toISOString().slice(0,10);
   out.push({kind,label:kind==='week'?id+' 주':id,from:start<day(from)?day(from):start,to:end>day(to)?day(to):end,stats:partitions(subset)});
  }
 }
 return out;
}
function signal(rows,id,label,eligible,test,interpretation){
 let n=0,k=0;
 for(const r of rows){if(eligible(r)){n++;if(test(r))k++}}
 return {id,label,observed:k,eligible:n,unknown:rows.length-n,interpretation};
}
function habits(rows,coverage){
 const r=rules,entry=x=>x.review?.entry,review=x=>x.review??{},exit=x=>review(x).exit;
 const result=[
  signal(rows,'chase','상승 구간·고점 부근 진입',x=>!!entry(x),x=>{const e=entry(x);return e.price/e.priorClose-1>=r.rapid&&e.price/e.sessionHighSoFar>=1-r.nearHigh},'진입 전 관측된 기준가 대비 +5% 이상, 당시 고가와 1% 이내인 거래. 의도나 잘못으로 단정하지 않습니다.'),
  signal(rows,'rapid','급등 구간 매수 관찰',x=>!!entry(x),x=>entry(x).price/entry(x).priorClose-1>=r.rapid,'당시 확인된 기준가 대비 +5% 이상에서 진입한 거래입니다. 종가나 사후 최고가는 사용하지 않습니다.'),
  signal(rows,'stop','사전 손절선 이탈 후 지연 의심',x=>!!review(x).stop,x=>x.closeAt-review(x).stop.breachAt>=r.longDelayMs,'기록된 손절 계획이 먼저 있고, 이탈 이후 종료까지 24시간 이상인 경우입니다. 거래 가능 시간·주문 실패 여부는 별도 확인이 필요합니다.'),
  signal(rows,'early','익절 후 추가 상승 관찰',x=>exit(x)?.followupReturn!=null&&exit(x)?.followupAsOf===x.closeAt+DAY,x=>x.netMinor>0&&exit(x).followupReturn>=r.runUp,'종료 24시간 후 관측 가능한 가격이 종료가보다 5% 이상 오른 경우입니다. 이후 정보는 사후 복기에만 쓰며, 조기 익절이 잘못이었다는 뜻은 아닙니다.'),
  signal(rows,'giveback','보유 중 관측 수익 반납',x=>!!exit(x),x=>{const e=exit(x);return e.peakWhileHeld>=r.runUp&&e.returnAtExit<=e.peakWhileHeld*(1-r.giveback)},'보유 중 관측 수익률이 5% 이상이었고 종료 시 그 절반 이상을 반납한 관측치입니다. 최고가 체결을 가정하지 않습니다.'),
  signal(rows,'adds','평가손실 구간 반복 추가매수',x=>review(x).addsComplete===true,x=>new Set(review(x).adds.filter(y=>y.unrealizedReturnBefore<0).map(y=>y.at)).size>=2,'시각이 서로 다른 평가손실 중 추가매수 2회 이상. 적정성이나 동기는 판단하지 않습니다.')
 ];
 // Compare distinct position openings, never fills, in equal KST calendar weeks.
 // First/new partial weeks are excluded. Same-clock opens collapse (conservative).
 const opens=[...new Set(rows.map(x=>x.openAt).filter(t=>t>=coverage.from&&t<=coverage.to))].sort((a,b)=>a-b);
 const kstShift=9*3600000, phase=Date.UTC(1970,0,5)-kstShift,width=7*DAY;
 const end=Math.floor((coverage.to+1-phase)/width)*width+phase;
 const windows=Array.from({length:9},(_,i)=>end-(9-i)*width).filter(t=>t>=coverage.from);
 const counts=windows.map(t=>opens.filter(x=>x>=t&&x<t+width).length);
 const baseline=counts.slice(0,-1).sort((a,b)=>a-b);
 const mid=baseline.length?(baseline[Math.floor((baseline.length-1)/2)]+baseline[Math.ceil((baseline.length-1)/2)])/2:null;
 const has=baseline.length>=4,latest=counts.at(-1);
 result.push({id:'frequency',label:'최근 주간 진입 빈도 증가',observed:has&&latest>=r.frequencyMin&&latest>=Math.max(1,mid*r.frequencyRatio)?1:0,eligible:has?1:0,unknown:has?0:1,interpretation:'비교 가능한 최근 완료 1주와 직전 완료 주(최소 4주)의 종료된 포지션 진입 시점만 비교합니다. 미종료 포지션과 분할 체결은 제외되므로 전체 거래 건수가 아닙니다.'});
 const losses=rows.filter(x=>x.netMinor<0).map(x=>x.closeAt).sort((a,b)=>a-b);
 const pairs=[...new Set(losses)].filter(t=>t-DAY>=coverage.from&&t+DAY<=coverage.to);
 const selected=[];for(const t of pairs)if(!selected.length||t-selected.at(-1)>=2*DAY)selected.push(t);
 const rose=selected.filter(t=>opens.filter(x=>x>t&&x<=t+DAY).length>opens.filter(x=>x>=t-DAY&&x<t).length).length;
 result.push({id:'post-loss',label:'종료 손실 이후 24시간 진입 빈도 변화',observed:selected.length>=r.postLossPairs?rose:0,eligible:selected.length>=r.postLossPairs?selected.length:0,unknown:rows.filter(x=>x.netMinor<0).length-(selected.length>=r.postLossPairs?selected.length:0),interpretation:'손실 종료 전후 각 24시간, 서로 겹치지 않는 창을 비교합니다. 최소 3건 필요. 요일·시장 개장 차이는 통제하지 못하며 심리·인과를 뜻하지 않습니다.'});
 return result;
}
// Shared existing healthy-zone predicate; price here is an observed reference,
// never an executable entry or exit price.
function healthyHoldingZone(c){return c.trend==='up'&&c.regime==='risk-on'&&c.referencePrice>c.support&&c.referencePrice<c.resistance;}
// Return the original quote/context expiry, not an extended lease. Caller must
// independently attest inventory, quote, context, and the exact generated plan.
function holdingAddWindows(holdings,coverage,asOf,now){
 const windows=new Map();
 try{
  if(coverage?.complete!==true||!Number.isSafeInteger(coverage.asOf)||coverage.asOf<=0||coverage.asOf>asOf||!Number.isSafeInteger(now)||now<asOf)return windows;
  for(const h of verifyHoldings(holdings,asOf)){
   const c=h.context;
   if(h.quoteAt>coverage.asOf||!c||!ready(c,asOf)||![c.support,c.resistance,c.referencePrice].every(x=>Number.isFinite(x)&&x>0)||!healthyHoldingZone(c))continue;
   const end=Math.min(coverage.asOf+rules.quoteMaxMs,h.quoteAt+rules.quoteMaxMs,c.availableAt+rules.contextMaxMs);
   if(Number.isSafeInteger(end)&&end>now)windows.set(JSON.stringify([h.listingId,h.currency]),end);
  }
  return windows;
 }catch{return new Map();}
}
function holdingReport(rows,holdings,coverage,asOf){
 if(!coverage?.complete||!Number.isFinite(coverage.asOf)||asOf-coverage.asOf>rules.quoteMaxMs)return [];
 const totals=new Map(),industryTotals=new Map();
 const valid=holdings.filter(h=>Number.isSafeInteger(h.valueMinor)&&h.valueMinor>=0&&h.quoteAt<=coverage.asOf&&asOf-h.quoteAt<=rules.quoteMaxMs);
 for(const h of valid){totals.set(h.currency,(totals.get(h.currency)??0n)+BigInt(h.valueMinor));const c=h.context;if(!c||!ready(c,asOf)||asOf-c.availableAt>rules.contextMaxMs)continue;const k=JSON.stringify([h.currency,c.industry]);industryTotals.set(k,(industryTotals.get(k)??0n)+BigInt(h.valueMinor));}
 const complete=valid.length===holdings.length;
 const industryComplete=complete&&valid.every(h=>h.context&&ready(h.context,asOf)&&asOf-h.context.availableAt<=rules.contextMaxMs&&h.context.industry!=='unknown');
 return holdings.slice(0,100).map(h=>{
  const c=h.context,quote=valid.includes(h),fresh=quote&&ready(c,asOf)&&asOf-c.availableAt<=rules.contextMaxMs,
   total=totals.get(h.currency)??0n,industry=fresh?c.industry:'unknown',theme=fresh?c.theme:'unknown';
  const similar=rows.filter(x=>x.currency===h.currency&&(x.listingId===h.listingId||(fresh&&industry!=='unknown'&&x.decision?.industry===industry&&theme!=='unknown'&&x.decision?.theme===theme)));
  const enough=similar.length>=rules.minHistory,
   zone=fresh&&Number.isFinite(c.support)&&Number.isFinite(c.resistance)&&Number.isFinite(c.referencePrice)&&c.support>0&&c.resistance>c.support&&c.referencePrice>0,
   conditions=[];
  if(zone){
   const breached=c.referencePrice<=c.support,weak=c.trend==='down'||c.regime==='risk-off',healthy=healthyHoldingZone(c);
   conditions.push({label:'추가매수 검토 조건',text:breached||weak?'지지 기준 이탈 또는 추세·시장 위험으로 추가매수 검토 보류.':healthy?'상승 추세와 지지 기준 유지 관측. 별도 위험예산·집중도 한도와 최신 시세 확인 후에만 추가매수를 검토합니다.':'상승 추세·시장 위험·가격 위치가 모두 확인될 때까지 추가매수 검토 보류.'},
    {label:'보유 검토 조건',text:breached?'참고가가 지지 기준 이하입니다. 기존 보유 근거를 즉시 재검토합니다.':weak?'추세 또는 시장 위험 악화 관측. 기존 보유 근거 및 위험한도를 재검토합니다.':'사전에 정한 위험 한도와 산업·종목 판단이 유효한지 확인합니다. 조건 충족은 매수·보유 지시가 아닙니다.'},
    {label:'비중축소·손절 재검토',text:breached?'지지 기준 '+c.support+' 이하 관측: 사전 손절·청산 계획 재검토. 실제 체결가나 주문 지시 아님.':weak?'추세 또는 시장 위험 악화 관측: 비중축소 검토 및 지지 기준 '+c.support+' 이탈 여부 확인.':'지지 기준 '+c.support+' 이탈, 산업 약화, 집중도 한도 초과 중 하나가 확인되면 사전 대응계획을 다시 검토합니다. 근거가 정정·만료되면 이 판단은 무효입니다.'},
    {label:'현재 분석 기준',text:'참고가 '+c.referencePrice+' / 저항 '+c.resistance+' · 추세 '+({up:'상승',flat:'횡보',down:'하락'}[c.trend]??'미확인')+' · 국면 '+({'risk-on':'위험선호',neutral:'중립','risk-off':'위험회피'}[c.regime]??'미확인')+' · 주문·목표 수익률 아님'});
  }else conditions.push({label:'검토 보류',text:'최신 시세와 검증된 기술 기준이 모두 확인되지 않아 대응 조건을 표시하지 않습니다.'});
  return {listingId:h.listingId,label:h.label,currency:h.currency,weight:complete&&quote&&total>0n?Number(BigInt(h.valueMinor))/Number(total):null,industry,theme,
   industryWeight:industryComplete&&industry!=='unknown'&&total>0n?Number(industryTotals.get(JSON.stringify([h.currency,industry]))??0n)/Number(total):null,
   historyN:similar.length,historyReturn:enough?group(similar,'history','유사',h.currency).weightedReturn:null,conditions,
   evidence:[...(quote?[{kind:'보유 시세',asOf:h.quoteAt,ref:'authorized-holding-quote'}]:[]),...(fresh?[{kind:'산업·테마·기술자료',asOf:c.availableAt,ref:'existing-market-analysis'}]:[])]};
 });
}
function comparisons(rows,models,registry,asOf){
 const out=[];
 for(const currency of ['KRW','USD']){
  const a=rows.filter(r=>r.currency===currency&&r.comparison),m=models.filter(r=>r.currency===currency);
  const expected=registry?.entries.filter(e=>e.currency===currency)??[];
  if(!a.length&&!m.length&&!expected.length)continue;
  const aa=new Map(a.map(r=>[r.comparison.opportunityId,r]));const pairs=[];
  const unique=new Set(a.map(r=>r.comparison.opportunityId)).size===a.length&&new Set(m.map(r=>r.opportunityId)).size===m.length;
  if(unique)for(const r of m){
   const x=aa.get(r.opportunityId),p=x?.comparison;
   if(x&&r.listingId===x.listingId&&r.preRegistered&&r.knownAt<=x.openAt&&r.readyAt>=x.openAt&&r.readyAt<=asOf&&p.registeredAt<=x.openAt&&p.comparisonKey===r.comparisonKey&&p.costBasis===r.costBasis)pairs.push([x,r]);
  }
  const universe=new Set(pairs.map(([x])=>x.listingId)).size,days=new Set(pairs.map(([x])=>day(x.openAt))).size,policy=new Set(pairs.map(([x])=>JSON.stringify([x.comparison.comparisonKey,x.comparison.costBasis]))).size;
  const expectedIds=new Set(expected.map(x=>x.opportunityId));
  const registryMatches=!!registry&&expected.length===pairs.length&&pairs.every(([x])=>registry.registeredAt<=x.openAt&&expectedIds.has(x.comparison.opportunityId));
  const ok=unique&&registryMatches&&pairs.length>=rules.minModel&&pairs.length===a.length&&pairs.length===m.length&&universe>=2&&days>=2&&policy===1;
  const avg=(i,f)=>ok?pairs.reduce((sum,p)=>sum+f(p[i]),0)/pairs.length:null;
  const x=avg(0,r=>fraction(r.netMinor,r.costMinor)),y=avg(1,r=>r.netReturn);
  out.push({label:'실제 종료 거래와 AI 모의전략',currency,actualN:a.length,modelN:m.length,matchedN:pairs.length,actualMean:x,modelMean:y,delta:ok?x-y:null,
   reason:ok?'동일 사전 등록 기회·비용 기준, 거래별 평균 차이. 우월성·실체결 증거가 아닙니다.':'사전 등록 전체 비교 명부, 기회·비용·기간 일치 또는 최소 표본(3건, 2종목·2일) 미충족으로 차이를 표시하지 않습니다.'});
 }
 return out;
}
const empty=()=>({schemaVersion:1,status:'unavailable'});
function createCoachPublisher({authenticate,authorize,readSummary,attest,now=Date.now}={}){
 if([authenticate,authorize,readSummary,attest,now].some(f=>typeof f!=='function'))throw Error('COACH_CONFIG');
 return async session=>{
  try{
   const begin=now();
   const owner=await authenticate(session);
   if(typeof owner!=='string'||!owner||owner.length>256||await authorize(owner,session)!==true)return empty();
   const data=verifyInput(structuredClone(await readSummary(owner,begin)),{now:begin});
   if(await attest(owner,structuredClone(data),begin)!==true)return empty();
   const rows=data.episodes,report={periods:periods(rows,data.coverage),habits:habits(rows,data.coverage),
    holdings:holdingReport(rows,data.holdings,data.holdingCoverage,data.asOf),comparisons:comparisons(rows,data.models,data.comparisonCoverage,data.asOf),
    warnings:['거래습관은 종료 거래에서 관측한 패턴이며 매매 의도·심리·인과를 판단하지 않습니다.','통화별 수치이며 환산 수익률과 총계좌 수익률이 아닙니다. 개별 거래 신고 및 비공개 내역은 표시하지 않습니다.','보유 대응 조건은 규칙 기반 검토이며 신규 전략과 분리합니다. 자동주문 및 매매 추천이 아닙니다.','주·월 보고서는 자료 범위와 종료 거래 기준이며 빈 기간은 표기하지 않습니다.','비중은 같은 통화에서 검증된 보유종목 평가금액 기준이며 현금이나 다른 통화는 합산하지 않습니다.',...(data.holdings.length>100?['보유 상세는 최대 100개 표시하며 비중 분모는 전체 검증 보유자료 기준입니다.']:[])]};
   const end=now();
   if(!Number.isSafeInteger(end)||end<begin||end>=data.expiresAt||end>=begin+rules.displayMaxMs||
       await authenticate(session)!==owner||await authorize(owner,session)!==true)return empty();
   const quoteExpiry=report.holdings.flatMap(h=>h.evidence.map(e=>e.asOf+(e.ref==='authorized-holding-quote'?rules.quoteMaxMs:rules.contextMaxMs)));
   if(report.holdings.length)quoteExpiry.push(data.holdingCoverage.asOf+rules.quoteMaxMs);
   const done=now(),expiresAt=Math.min(data.expiresAt,begin+rules.displayMaxMs,...quoteExpiry);
   if(!Number.isSafeInteger(done)||done<end||expiresAt<=done)return empty();
   return {schemaVersion:1,status:'ready',source:data.source,asOf:data.asOf,expiresAt,report};
  }catch{return empty();}
 };
}
// Reuse holding conditions without calculating or inventing a trade episode history.
// Caller must independently attest the complete owned inventory and quote/context.
function buildHoldingReview({holdings,coverage,asOf,validUntil,now=Date.now}={}){
 try{
  const t=now();if(!Number.isSafeInteger(t)||!Number.isSafeInteger(asOf)||asOf<=0||asOf>t||!Number.isSafeInteger(validUntil)||validUntil<=t||coverage?.complete!==true||!Number.isSafeInteger(coverage.asOf)||coverage.asOf<=0||coverage.asOf>asOf||t>=coverage.asOf+rules.quoteMaxMs)return null;
  const rows=verifyHoldings(holdings,asOf),review=holdingReport([],rows,coverage,asOf);
  const expiry=Math.min(validUntil,t+rules.displayMaxMs,coverage.asOf+rules.quoteMaxMs,...review.flatMap(h=>h.evidence.map(e=>e.asOf+(e.ref==='authorized-holding-quote'?rules.quoteMaxMs:rules.contextMaxMs))));
  if(expiry<=now())return null;
  return {asOf,expiresAt:expiry,total:rows.length,items:review.map(h=>({listingId:h.listingId,currency:h.currency,conditions:h.conditions}))};
 }catch{return null;}
}
module.exports=Object.freeze({createCoachPublisher,rules,buildHoldingReview,holdingAddWindows});

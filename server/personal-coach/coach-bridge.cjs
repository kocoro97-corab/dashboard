'use strict';
// Local host-only bridge. No HTTP route, provider calls, or order capability.
const {createHash}=require('node:crypto');
const {evaluateFifo}=require('./fifo-performance.cjs');
const {evaluateAccountFifo}=require('./account-performance.cjs');
const {buildPlans}=require('./coach-advice.cjs');
const {prepareSharedRisk,allocateSharedRisk}=require('./shared-risk-budget.cjs');
const {createCoachPublisher,rules}=require('../invest-coach/report.cjs');
const {verifyInput}=require('../invest-coach/verify-input.cjs');
const {buildPersonalEvidence,compareDeclaredPreference,sizeLongCandidate}=require('./advice-contract.cjs');
const {createStrategyComparison}=require('./strategy-comparison.cjs');
const compare=createStrategyComparison({daily:require('../strategy-review/strategy-review.cjs'),intraday:require('../strategy-review/intraday-review.cjs'),cohort:require('../strategy-review/cohort-review.cjs')});
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const requireThat=(x,msg)=>{if(!x)throw Error(msg);};
const safe=n=>{requireThat(n>=0n&&n<=BigInt(Number.MAX_SAFE_INTEGER),'MONEY_RANGE');return Number(n);};
const signed=n=>{requireThat(n>=BigInt(Number.MIN_SAFE_INTEGER)&&n<=BigInt(Number.MAX_SAFE_INTEGER),'MONEY_RANGE');return Number(n);};
const key=f=>JSON.stringify([f.listingId,f.currency]);
const empty=()=>({schemaVersion:1,status:'unavailable'});
// Construct completed episodes from proven flat opening; the bridge separately
// exposes fill-level totals when the episode cohort is incomplete.
function completeEpisodes(history,{allowPartial=false}={}){return episodesFromAnalysis(history,evaluateFifo(history),allowPartial);}
function episodesFromAnalysis(history,analysis,allowPartial){requireThat(analysis.status==='calculated'&&history.openingFlat===true,'HISTORY_UNSUPPORTED');
 const books=new Map(),episodes=[];let idx=0;
 for(const f of history.fills){
  const k=key(f);let b=books.get(k);
  if(f.side==='BUY'){
   if(!b){b={listingId:f.listingId,currency:f.currency,openAt:f.at,qty:0n,cost:0n,proceeds:0n,fees:0n,net:0n,indices:[],fillIds:[]};books.set(k,b);}
   b.qty+=BigInt(f.quantity);b.fillIds.push(f.id);continue;
  }
  const r=analysis.closed[idx];requireThat(b&&r&&r.listingId===f.listingId&&r.currency===f.currency&&r.closedAt===f.at&&r.quantity===f.quantity,'CLOSE_MISMATCH');
  b.qty-=BigInt(f.quantity);requireThat(b.qty>=0n,'QUANTITY');b.cost+=BigInt(r.matchedCostMinor);b.proceeds+=BigInt(f.grossMinor);b.fees+=BigInt(f.feeMinor)+BigInt(f.taxMinor);b.net+=BigInt(r.netPnlMinor);b.indices.push(idx++);b.fillIds.push(f.id);
  if(b.qty===0n){requireThat(b.openAt<f.at,'AMBIGUOUS_CLOCK');requireThat(b.proceeds-b.cost-b.fees===b.net,'NET_MISMATCH');episodes.push({id:digest([k,b.fillIds]),listingId:b.listingId,currency:b.currency,openAt:b.openAt,closeAt:f.at,costMinor:safe(b.cost),proceedsMinor:safe(b.proceeds),feesMinor:safe(b.fees),netMinor:signed(b.net),indices:b.indices});books.delete(k);}
 }
 requireThat(idx===analysis.closed.length,'CLOSE_MISMATCH');
 const partial=[...books.values()].some(b=>b.indices.length);
 requireThat(allowPartial||!partial,'OPEN_PARTIAL_REALIZATION');
 return {analysis,episodes,partial};
}
// All facts originate from host-owned callbacks, never browser request bodies.
// Independent attestation binds source completeness, metadata and exact ledger revision.
function createCoachBridge({ledger,authenticate,resolveAccount,authorize,readFacts,attest,readOpening,attestOpening,attestAdvice,fifoCache,now=Date.now}={}){
 requireThat(typeof ledger?.readForAnalysis==='function'&&[authenticate,resolveAccount,authorize,readFacts,attest,now].every(f=>typeof f==='function'),'BRIDGE_CONFIG');
 return async function publish(session,pin){
  try{
   const begin=now(),owner=await authenticate(session);
   if(typeof owner!=='string'||!owner||pin&&pin.scope?.owner!==owner)return empty();
   const account=await resolveAccount(owner,session);
   if(typeof account!=='string'||!account||pin&&pin.scope?.account!==account)return empty();
   const allowed=async()=>await authenticate(session)===owner&&await resolveAccount(owner,session)===account&&await authorize(owner,account,session)===true&&(!pin||await pin.isCurrent()===true);
   if(!await allowed())return empty();
   const history=structuredClone(await ledger.readForAnalysis(owner,account));
   const revision=digest(history);
   if(pin&&pin.revision!==revision)return empty();
   const opening=history.openingFlat===true?null:typeof readOpening==='function'?structuredClone(await readOpening(owner,account,{revision,start:history.start})):null;
   let analysis,episodes,partial;
   if(history.openingFlat===true){
    const cached=typeof fifoCache==='function'?await fifoCache(owner,account,history):null;
    ({analysis,episodes,partial}=cached?episodesFromAnalysis(history,cached.analysis,true):completeEpisodes(history,{allowPartial:true}));
   }
   else{
    requireThat(opening&&typeof attestOpening==='function','OPENING_UNVERIFIED');
    analysis=await evaluateAccountFifo({owner,account,history,opening,authorize:allowed,attestOpening});
    requireThat(analysis.status==='calculated','OPENING_UNVERIFIED');episodes=[];partial=true;
   }
   // Incomplete position episodes cannot support whole-history habit/comparison claims.
   if(partial)episodes=[];
   const fillSummary=analysis.byCurrency.map(x=>({currency:x.currency,sellFills:x.sellFills,wins:x.wins,losses:x.losses,flat:x.flat,netMinor:signed(BigInt(x.netPnl)),matchedCostMinor:safe(BigInt(x.matchedCost))}));
   const facts=structuredClone(await readFacts(owner,account,{revision,history:structuredClone(history),episodes:structuredClone(episodes),analysis:structuredClone(analysis),asOf:begin}));
   requireThat(facts?.revision===revision&&['actual','synthetic'].includes(facts.source)&&facts.asOf===begin&&Number.isSafeInteger(facts.expiresAt)&&facts.expiresAt>begin&&history.end<=begin,'FACTS_CLOCK_OR_REVISION');
   // Metadata is optional; no post-hoc inferred style or trade intention.
   requireThat(Array.isArray(facts.metadata)&&facts.metadata.length===episodes.length,'METADATA_COVERAGE');
   const map=new Map(facts.metadata.map(m=>[m.id,m]));requireThat(map.size===episodes.length,'METADATA_DUPLICATE');
   const rows=episodes.map(e=>{const m=map.get(e.id);requireThat(m,'METADATA_ID');const {indices,...core}=e;return {...core,revision,decision:m.decision,review:m.review,comparison:m.comparison};});
   // Holding coverage must match open positions and quantities for this account.
   const holdings=facts.holdings||[],open=new Map(analysis.open.map(h=>[key(h),h.quantity]));
   const covered=facts.holdingCoverage?.complete===true&&Array.isArray(holdings)&&holdings.length===open.size&&new Set(holdings.map(key)).size===open.size&&holdings.every(h=>open.get(key(h))===h.quantity&&open.has(key(h)));
   const input={schemaVersion:1,source:facts.source,asOf:begin,expiresAt:facts.expiresAt,coverage:{complete:true,from:history.start,to:history.end-1,tradeRevision:revision,manifestCount:rows.length},holdingCoverage:{complete:covered,asOf:covered?facts.holdingCoverage.asOf:begin},episodes:rows,holdings:covered?holdings:[],models:partial?undefined:facts.models,comparisonCoverage:partial?undefined:facts.comparisonCoverage};
   const normalized=verifyInput(input,{now:begin});
   if(await attest(owner,account,{revision,history:structuredClone(history),facts:structuredClone(facts),opening:structuredClone(opening),normalized:structuredClone(normalized)})!==true||!await allowed())return empty();
   // Recheck canonical source, including a conflict inserted while reading facts.
   if(digest(await ledger.readForAnalysis(owner,account))!==revision||!await allowed())return empty();
   const publishReport=createCoachPublisher({authenticate:async()=>await allowed()?owner:null,authorize:async()=>allowed(),readSummary:async()=>input,attest:async(o,n)=>o===owner&&digest(n)===digest(normalized)&&await allowed(),now});
   const result=await publishReport(session);
   if(result.status!=='ready'||!await allowed()||digest(await ledger.readForAnalysis(owner,account))!==revision||!await allowed()||now()>=result.expiresAt)return empty();
   // Account membership/ownership must describe the current publication, not just the old
   // FIFO range. Without a fresh complete inventory, 'new' cannot safely mean not held.
   const hasPlans=Array.isArray(facts.plans)&&facts.plans.length>0;
   const holdingExpiresAt=covered?facts.holdingCoverage.asOf+rules.quoteMaxMs:null;
   const currentHoldings=covered&&Number.isSafeInteger(holdingExpiresAt)&&now()<holdingExpiresAt;
   if(hasPlans){
    requireThat(facts.plans.length<=100,'PLAN_SCOPE');
    for(const plan of facts.plans){
     requireThat(plan&&typeof plan==='object','PLAN_INVALID');
     // An observed holding is never a new buy, even when full coverage is missing.
     requireThat(plan.scope!=='new'||!open.has(key(plan)),'PLAN_HOLDING_SCOPE');
    }
   }
   if(hasPlans&&currentHoldings){requireThat(typeof attestAdvice==='function'&&await attestAdvice(owner,account,{revision,plans:structuredClone(facts.plans),preferences:structuredClone(facts.preferences),personalEvidence:structuredClone(facts.personalEvidence),analysis:structuredClone(analysis),asOf:begin,...(facts.sharedRisk!==undefined?{sharedRisk:structuredClone(facts.sharedRisk)}:{}),...(facts.automaticPlanRef?{automaticPlanRef:facts.automaticPlanRef}:{})})===true,'ADVICE_UNVERIFIED');}
   const shared=hasPlans&&currentHoldings&&facts.sharedRisk!==undefined?prepareSharedRisk(facts.plans,facts.sharedRisk,{revision,asOf:begin,now:now()}):null;
   const sourcePlans=shared?shared.prepared:facts.sharedRisk!==undefined&&Array.isArray(facts.plans)?facts.plans.map(p=>({...p,risk:undefined})):facts.plans;
   const plans=await buildPlans({owner,account,analysis,plans:hasPlans&&!currentHoldings?undefined:sourcePlans,evidence:facts.personalEvidence,preferences:facts.preferences,holdings:covered?holdings:[],heldPositions:analysis.open,authorize:allowed,attest:async()=>allowed(),now,asOf:begin,expiresAt:facts.expiresAt});
   if(!await allowed())return empty();
   if(opening&&digest(await readOpening(owner,account,{revision,start:history.start}))!==digest(opening))return empty();
   if(!await allowed()||digest(await ledger.readForAnalysis(owner,account))!==revision||!await allowed())return empty();
   const done=now();
   if(!Number.isSafeInteger(done)||done<begin)return empty();
   let viablePlans=currentHoldings&&done<holdingExpiresAt?plans:[];
   const allocated=shared&&done<shared.validUntil&&viablePlans.length?allocateSharedRisk(viablePlans,shared):null;
   if(allocated){viablePlans=allocated;result.report.allocationBasis='shared-conditional';result.expiresAt=Math.min(result.expiresAt,shared.validUntil);result.report.warnings.push('검증된 공용 잔여 예산과 지정된 검토 순서에 따른 조건부 수량입니다. 실제 주문이나 예산 예약이 아닙니다.');}
   else if(facts.sharedRisk!==undefined){for(const p of viablePlans){p.quantity=null;p.plannedCostMinor=null;p.modeledLossMinor=null;}result.report.warnings.push('공용 위험예산 증빙이 부족하거나 만료되어 수량을 표시하지 않습니다.');}
   result.expiresAt=Math.min(result.expiresAt,...viablePlans.map(p=>p.validUntil),viablePlans.length?holdingExpiresAt:Infinity);
   if(done>=result.expiresAt)return empty();
   // Results are independent ceilings, not a basket. If more than one plan can add
   // exposure, no shared allocation is attested, so show the plans without amounts.
   const addPlans=viablePlans.filter(p=>p.action==='entry-review'||p.action==='add-review');
   if(!allocated&&addPlans.length>1&&addPlans.some(p=>p.quantity>0)){
    for(const p of addPlans){p.quantity=null;p.plannedCostMinor=null;p.modeledLossMinor=null;}
    result.report.warnings.push('복수의 진입·추가매수 검토안에 대한 공용 자금·위험 배분이 검증되지 않아 수량과 금액은 표시하지 않습니다.');
   }
   if(hasPlans&&!viablePlans.length)result.report.warnings.push('전체 보유현황의 최신성이 확인되지 않아 신규·보유 매매계획을 표시하지 않습니다.');
   result.report.fillSummary=fillSummary;result.report.plans=viablePlans;
   if(partial){result.report.periods=[];result.report.habits=[];result.report.comparisons=[];result.report.warnings.push('기초잔고 또는 미종료 포지션의 부분매도로 인해 종료 포지션 집계·습관·모의 비교는 보류합니다. 매도 체결 기준 실현손익은 별도로 표시합니다.');}
   result.report.warnings.push('FIFO 분석용 순손익입니다. 매도 체결 집계와 완전 종료 포지션 집계의 분모는 다릅니다. 원가는 매수비용 포함, 별도 비용은 매도비용입니다. NH 공식 실현손익 및 전체 계좌 수익률이 아닙니다.');
   return result;
  }catch{return empty();}
 };
}
// Keep actual-fill preference, risk ceilings and corrected V6 comparisons callable
// by the authorized host. They have their own independent evidence gates; do not
// expose raw inputs to the browser or treat their outputs as execution instructions.
module.exports=Object.freeze({completeEpisodes,episodesFromAnalysis,createCoachBridge,buildPersonalEvidence,compareDeclaredPreference,sizeLongCandidate,compareStrategy:compare});

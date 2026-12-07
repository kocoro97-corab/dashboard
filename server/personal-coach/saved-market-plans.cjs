'use strict';
// Host-only, read-only adapter. No market requests, order paths or private cache.
const {createHash}=require('node:crypto');
const {createStrategyPreparation}=require('../market-strategy-preparation-v1.cjs');
const {analyzeReference}=require('../../js/work-trading-strategy.js');
const {validDailyBars,pullbackReference,intradayReference}=require('./market-plan-references.cjs');
const {listingCurrencyCompatible}=require('./trade-ledger.cjs');
const {rules,holdingAddWindows}=require('../invest-coach/report.cjs');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(x);
const key=x=>JSON.stringify([x.listingId,x.currency]);
const check=(x,m)=>{if(!x)throw Error(m);};
const empty=reason=>({status:'unavailable',reason,plans:[]});
// Price levels are model references only; no artificial capital is introduced.
// A proven fixed tick grid over all three price levels is required. Round stop
// down and target down; suppress the plan if rounding worsens reward/risk.
function levels(p,currency,step,mode){
 const scale=currency==='USD'?100:1;
 if(!Number.isSafeInteger(step)||step<=0)return null;
 const raw=p.entry*scale,entry=Math.round(raw);
 if(!Number.isSafeInteger(entry)||Math.abs(raw-entry)>1e-7||entry%step)return null;
 const stop=Math.floor(p.stop*scale/step)*step,target=Math.floor(p.target*scale/step)*step;
 if(![entry,stop,target].every(x=>Number.isSafeInteger(x)&&x>0&&x<1e15)||!(stop<entry&&entry<target)||
   (mode==='day'?2n*BigInt(target-entry)<3n*BigInt(entry-stop):BigInt(target-entry)<2n*BigInt(entry-stop)))return null;
 return {entryLowMinor:String(entry),entryHighMinor:String(entry),stopMinor:String(stop),targetMinor:String(target)};
}
function createSavedMarketPlans({storage,loadSavedBatch,authenticateEvidence,attestBars,authorize,enableHoldingAddReview=false,now=Date.now}={}){
 check(storage&&[loadSavedBatch,authenticateEvidence,attestBars,authorize,now].every(f=>typeof f==='function'),'AUTO_PLAN_CONFIG');
 const prep=createStrategyPreparation(storage);
 return async function generate({owner,account,analysis,facts,asOf,revision}){
  try{
   const allowed=async()=>await authorize(owner,account)===true;
   const current=()=>stamp(now())&&now()>=asOf&&now()<facts.expiresAt;
   if(!stamp(asOf)||!token(revision)||facts.revision!==revision||facts.asOf!==asOf||!stamp(facts.expiresAt)||!current()||!await allowed())return empty('SCOPE');
   const open=analysis?.open,hold=facts.holdings,coverage=facts.holdingCoverage;
   if(analysis?.status!=='calculated'||!Array.isArray(open)||!Array.isArray(hold)||coverage?.complete!==true||!stamp(coverage.asOf)||coverage.asOf>asOf||now()>=coverage.asOf+rules.quoteMaxMs||open.length!==hold.length)return empty('INVENTORY');
   const owned=new Map(open.map(x=>[key(x),x.quantity]));
   if(owned.size!==open.length||new Set(hold.map(key)).size!==hold.length||!hold.every(h=>owned.has(key(h))&&owned.get(key(h))===h.quantity))return empty('INVENTORY');
   const addWindows=enableHoldingAddReview===true?holdingAddWindows(hold,coverage,asOf,now()):new Map();
   // Public loader never receives owner/account, portfolio or requested sizes.
   const batch=structuredClone(await loadSavedBatch({asOf}));
   if(!batch||!token(batch.revision)||!stamp(batch.availableAt)||batch.availableAt>asOf||!stamp(batch.validUntil)||batch.validUntil<=now()||!Array.isArray(batch.items)||batch.items.length>100)return empty('MARKET_BATCH');
   const batchRef=hash(batch),plans=[],seen=new Set(),recheck=[];
   for(const x of batch.items){
    if(!current()||!await allowed())return empty('SCOPE');
    // Daily archive is the authenticated baseline; day plans require a separate current session packet.
    const {listingId,currency,job,selection,query,input,bars,marketRegime,observedAt,availableAt,validUntil,priceStepMinor,proofRef}=x??{};
    if(!token(listingId)||listingId.split(':').length!==3||!listingCurrencyCompatible(listingId,currency)||!['KRW','USD'].includes(currency)||!job||!['swing','day'].includes(query?.mode)||job.phase!=='REGULAR_CLOSE'||listingId.split(':')[0]!==job.market||listingId.split(':')[1]!==selection?.venue||listingId.split(':')[2]!==query.symbol||!token(marketRegime)||marketRegime==='UNKNOWN'||!token(proofRef)||!stamp(observedAt)||!stamp(availableAt)||!stamp(validUntil)||observedAt!==job.target||observedAt>availableAt||availableAt>asOf||input?.checkedAt<availableAt||input?.checkedAt>asOf||validUntil<=now()||selection.basis!=='unadjusted'||!Array.isArray(bars)||bars.length<31||bars.length>370)continue;
    const k=key(x),itemKey=JSON.stringify([k,query.mode]);if(seen.has(itemKey))return empty('DUPLICATE');seen.add(itemKey);
    if(!validDailyBars(bars,job.market,job.day,observedAt)||bars.at(-1).c!==input?.stock?.references?.lastClose)continue;
    const candidates=input?.stock?.setup?.candidates;
    if(!Array.isArray(candidates)||!candidates.some(c=>query.mode==='day'?c.type==='breakout_volume':['breakout_swing','pullback_ma20'].includes(c.type)))continue;
    try{
     // Separate authority binds original bars, exchange session, calendar, listing,
     // tick grid, risk-regime taxonomy, revision and point-in-time validity.
     if(await attestBars(structuredClone(x))!==true)continue;
     const authenticate=async evidence=>{const r=evidence.rawRow,b=bars.at(-1);return r?.currency===currency&&r.open===b.o&&r.high===b.h&&r.low===b.l&&r.close===b.c&&r.volume===b.volume&&await authenticateEvidence(evidence)===true;};
     const read=()=>prep.readVerifiedCandidate(job,selection,query,input,{authenticate});
     const verified=await read();
     if(verified?.view?.status!=='observed'||verified.view.blocking.length||verified.view.action!=='review-only'||input.regime.direction.state==='down'||input.stock.setup.trend!=='up'||input.sector.rotation.relative5dPp<=0||input.sector.rotation.relative20dPp<=0||input.stock.relative.period5.relativePp<=0)continue;
     const options=[];
     if(query.mode==='day'){
      const intraday=intradayReference(x,asOf,now());
      if(intraday)options.push({...intraday,strategy:'BREAKOUT',horizon:'DAY',label:'정규장 확정 분봉 돌파'});
     }else{
      if(bars.at(-1).volume<=0||bars.at(-1).turnover<=0)continue;
      const model=analyzeReference({mode:'swing',interval:'1d',bars});
      if(candidates.some(c=>c.type==='breakout_swing')&&model.status==='ok'&&model.signal==='breakout_candidate'&&model.plan)options.push({plan:model.plan,strategy:'BREAKOUT',horizon:'SWING',label:'정규장 확정 일봉 돌파',observedAt,expiry:validUntil});
      const pullback=candidates.some(c=>c.type==='pullback_ma20')?pullbackReference(bars):null;
      if(pullback)options.push({plan:pullback,strategy:'PULLBACK',horizon:'SWING',label:'20일선 눌림목·기존 저항선',observedAt,expiry:validUntil});
     }
     const held=owned.has(k);
     for(const opt of options){
      const price=levels(opt.plan,currency,priceStepMinor,query.mode);if(!price)continue;
      // Opt-in only. A healthy existing holding does not grant any risk budget.
      // Composition and publication still verify candidate, market, exact plan and budget.
      const window=addWindows.get(k);
      const addUntil=held&&window>now()?window:null;
      const expiry=Math.min(opt.expiry,validUntil,batch.validUntil,facts.expiresAt,coverage.asOf+rules.quoteMaxMs,addUntil??Infinity);
      if(expiry<=now())continue;
      recheck.push(async()=>await attestBars(structuredClone(x))===true&&hash(await read())===hash(verified));
      plans.push({listingId,currency,scope:held?'holding':'new',horizon:opt.horizon,strategy:opt.strategy,marketRegime,action:held?(addUntil?'add-review':'hold-review'):'entry-review',observedAt:opt.observedAt,validUntil:expiry,...price,condition:held?opt.label+(addUntil?' 및 기존 보유 상승·지지 조건 유지; 최신 시세와 공통 위험예산 확인 후 조건부 추가매수 검토':' 조건 유지 및 가용 위험한도 확인; 추가매수 별도 검토'):opt.label+' 이후 최신 시세·거래량 및 참조가격 확인',invalidation:'참조 손절가격 이탈 또는 시장·산업 근거 변경 시 재검토',reason:opt.label+' 산식·시장 및 산업 상대강도 검증; 모형상 가격 참조값'});
     }
     if(plans.length>100)return empty('PLAN_LIMIT');
    }catch{continue;}
   }
   // Local re-read detects correction/replacement; caller must also re-attest
   // at publication boundary. No owner-scoped data is returned to public loader.
   if(!current()||!await allowed()||hash(await loadSavedBatch({asOf}))!==batchRef||!current()||!await allowed())return empty('CHANGED');
   for(const verify of recheck)if(!await verify())return empty('CHANGED');
   if(!current()||!await allowed()||!current())return empty('SCOPE');
   if(plans.some(p=>p.validUntil<=now()))return empty('EXPIRED');
   return {status:'ready',batchRef,plans};
  }catch{return empty('EVIDENCE');}
 };
}
// Compose with existing createCoachBridge.readFacts. Existing attest + attestAdvice
// remain mandatory and must independently bind generated plan evidence at publish.
function createAutomaticFactsReader({readFacts,generate}){
 check([readFacts,generate].every(f=>typeof f==='function'),'AUTO_FACTS_CONFIG');
 return async (owner,account,context)=>{
  const facts=structuredClone(await readFacts(owner,account,context));
  if(!facts||facts.plans!=null) return facts; // do not overwrite explicit host plans
  const r=await generate({owner,account,analysis:context.analysis,facts,asOf:context.asOf,revision:context.revision});
  return {...facts,plans:r.status==='ready'?r.plans:[],...(r.status==='ready'&&r.plans.length?{automaticPlanRef:r.batchRef}:{})};
 };
}
module.exports=Object.freeze({createSavedMarketPlans,createAutomaticFactsReader});

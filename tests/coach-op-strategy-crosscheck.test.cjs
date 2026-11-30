'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {intradayReference,validDailyBars}=require('../server/personal-coach/market-plan-references.cjs');
const {prepareSharedRisk,allocateSharedRisk}=require('../server/personal-coach/shared-risk-budget.cjs');
const {buildPlans}=require('../server/personal-coach/coach-advice.cjs');
const {rankReviewPlans}=require('../server/personal-coach/review-priority.cjs');
const yes=async()=>true;
const id='KR:KRX:000001',day='2026-11-30',stamp=s=>Date.parse(s);
const open=stamp(day+'T09:00:00+09:00'),close=stamp(day+'T15:30:00+09:00');
const prior=stamp('2026-11-27T15:30:00+09:00');
function intr(minutes){
 const step=60000*minutes,obs=open+21*step;
 const p={interval:minutes+'m',market:'KR',listingId:id,currency:'KRW',session:'regular',day,priorTradingDay:'2026-11-27',
 openAt:open,closeAt:close,observedAt:obs,availableAt:obs,validUntil:obs+step,contextAt:obs,
 context:{risk:'low',direction:'up',sectorStrong:true,eventsClear:true,coverageComplete:true,marketRegime:'RISK_ON'},
 bars:Array.from({length:21},(_,i)=>({t:open+(i+1)*step,c:100+i*2,o:98+i*2,h:101+i*2,l:97+i*2,volume:i===20?2000:1000,turnover:i===20?200000:100000,closed:true}))};
 return {listingId:id,currency:'KRW',marketRegime:'RISK_ON',job:{day:'2026-11-27',target:prior,market:'KR'},intraday:p};
}
for(const n of [1,5])test('intraday '+n+'m checks both cutoffs and positive final volume/turnover without rejecting real breakout',()=>{
 const x=intr(n),p=x.intraday,t=p.observedAt;a.ok(intradayReference(x,t,t));
 p.bars.at(-1).turnover=0;a.equal(intradayReference(x,t,t),null);
 p.bars.at(-1).turnover=200000;p.availableAt=p.contextAt=t+1;
 a.equal(intradayReference(x,t+1,t),null);
 p.availableAt=p.contextAt=t;p.closeAt++;
 a.equal(intradayReference(x,t,t),null);
});
test('daily source cannot replay the same local session with different timestamps',()=>{
 const b=(t,c)=>({t,o:c-1,h:c+1,l:c-2,c,volume:1000,turnover:100000,closed:true});
 const bars=[b(prior,100),b(close,101)];a.equal(validDailyBars(bars,'KR',day,close),true);
 a.equal(validDailyBars([...bars.slice(0,-1),b(close-60000,99),bars.at(-1)],'KR',day,close),false);
 a.equal(validDailyBars(bars,'KR','2026-11-29',close),false);
 const utc=[b(stamp('2026-11-27T18:00:00Z'),100),b(stamp('2026-11-30T21:00:00Z'),101)];
 a.equal(validDailyBars(utc,'US',day,utc.at(-1).t),true);
});
const t=1000;
function plan(extra={}){return {listingId:id,currency:'KRW',scope:'new',horizon:'SWING',strategy:'BREAKOUT',marketRegime:'RISK_ON',action:'entry-review',observedAt:t-10,validUntil:t+200,entryLowMinor:'95',entryHighMinor:'100',stopMinor:'80',targetMinor:'140',condition:'synthetic condition',invalidation:'synthetic invalidation',reason:'synthetic proof',...extra};}
function risk(){return {listingId:id,currency:'KRW',observedAt:t-10,validUntil:t+200,entryHighMinor:'100',stopMinor:'80',entryCostPerShareMinor:'1',exitCostPerShareMinor:'1',adverseExitSlippageMinor:'1',cashMinor:'10000',lossBudgetMinor:'230',listingHeadroomMinor:'10000',sectorHeadroomMinor:'10000',policyId:'risk-policy'};}
function analysis(net){
 const closed=[50,70].map(closedAt=>({listingId:id,currency:'KRW',closedAt,quantity:1,matchedCostMinor:'100',netProceedsMinor:String(100+net),netPnlMinor:String(net)}));
 return {status:'calculated',basis:'FIFO_ANALYTICAL_NOT_BROKER',start:10,end:100,closed,byCurrency:[{currency:'KRW',sellFills:2,matchedCost:'200',netPnl:String(net*2)}]};
}
function evidence(){
 return {labels:[50,70].map((c,i)=>({index:i,strategy:'BREAKOUT',horizon:'SWING',marketRegime:'RISK_ON',sessionId:'s'+i,classificationAt:c-5,entryAt:c-4})),policy:{policyId:'test',minClosedFills:2,minSessions:2},observedAt:t-10,validUntil:t+200,proofRef:'evidence'};
}
async function plans(net,p=plan({risk:risk()}),heldPositions=[],holdings=[]){
 return buildPlans({owner:'test-owner',account:'test-account',analysis:analysis(net),plans:[p],evidence:evidence(),
  holdings,heldPositions,authorize:yes,attest:yes,now:()=>t,asOf:t,expiresAt:t+200});
}
test('single entry and held-add with nonpositive evidence cannot display size; positive evidence still gives only an exact risk ceiling',async()=>{
 for(const net of [-1,0]){const [p]=await plans(net);a.equal(p.reviewPriority,'nonpositive-history');a.equal(p.quantity,null);}
 const held=[{listingId:id,currency:'KRW',quantity:1}];
 const [h]=await plans(-1,plan({scope:'holding',action:'add-review',risk:risk()}),held,held);
 a.equal(h.quantity,null);
 const [p]=await plans(1);a.equal(p.quantity,10);a.equal(p.plannedCostMinor,1010);a.equal(p.modeledLossMinor,230);
});
test('known holding may not be reclassified as new; reduce review never assigns quantity',async()=>{
 const held=[{listingId:id,currency:'KRW',quantity:1}];
 await a.rejects(plans(10,plan(),held,held),/HOLDING_SCOPE/);
 const [p]=await plans(10,plan({scope:'holding',action:'reduce-review',risk:risk()}),held,held);a.equal(p.reviewPriority,'risk-review');a.equal(p.quantity,null);
});
const revision='rev';
const envelope=()=>({revision,observedAt:t-20,validUntil:t+500,policyId:'p',proofRef:'f',currencies:[{currency:'KRW',cashMinor:'10000',lossBudgetMinor:'230'}],listings:[{listingId:id,currency:'KRW',sector:'sector',headroomMinor:'5000'}],sectors:[{currency:'KRW',sector:'sector',headroomMinor:'5000'}],candidates:[{listingId:id,currency:'KRW',scope:'new',horizon:'SWING',strategy:'BREAKOUT',entryCostPerShareMinor:'1',exitCostPerShareMinor:'1',adverseExitSlippageMinor:'1'}]});
const options={revision,asOf:t,now:t};
const normal=p=>({...p,entryHighMinor:Number(p.entryHighMinor),stopMinor:Number(p.stopMinor),quantity:10,reviewPriority:'positive-history'});
test('budget attests one exact action, price pair and bound, not just persistent candidate key',()=>{
 const p=plan(),b=prepareSharedRisk([p],envelope(),options);a.ok(b);
 const n=normal(p);a.equal(allocateSharedRisk([n],b)[0].modeledLossMinor,230);
 for(const patch of [{entryHighMinor:81},{stopMinor:95},{validUntil:p.validUntil+1}]){
  a.equal(allocateSharedRisk([{...n,...patch}],b),null);
 }
 a.equal(allocateSharedRisk([n,n],b),null);
});
test('invalid allocator clocks fail closed rather than exposing unattested ceiling',()=>{
 const p=plan();a.equal(prepareSharedRisk([p],envelope(),{...options,now:NaN}),null);
 a.equal(prepareSharedRisk([p],envelope(),{...options,asOf:t+1}),null);
});
test('exact positive rank and cohorts remain separate under near-equal historical ratios',()=>{
 function row(name,net,cost,horizon='SWING'){return {plan:{...plan(),strategy:name,horizon},group:{netPnlMinor:net,matchedCostMinor:cost}};}
 const r=rankReviewPlans([row('lower','999999999999999999','1000000000000000000'),row('day','3','1','DAY'),row('higher','1000000000000000000','1000000000000000000')]);
 a.deepEqual(r.map(p=>p.strategy),['higher','day','lower']);
});

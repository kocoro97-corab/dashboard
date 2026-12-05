'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {createInvestmentEvidenceComposition}=require('../analysis/investment-evidence-composition-v1.mjs');
const day='2026-12-01',cutoff=Date.parse(day+'T21:00:00Z'),t=cutoff+60000;
const dates=[];for(let d=Date.parse(day);dates.length<21;d-=86400000){const v=new Date(d);if(v.getUTCDay()!==0&&v.getUTCDay()!==6)dates.unshift(v.toISOString().slice(0,10));}
const id=x=>'US:NYSE:'+x;
const scope={market:'US',day,cutoff,period:5,venue:'US_VENUE',source:'approved',basis:'unadjusted',universe:'sample',methodVersion:'v1',session:'regular',benchmark:'SPY',groupIds:['G']};
const view={status:'observed',label:'검토',blocking:[],reasons:[],conditions:[],action:'review-only'};
function fixture(){
 const q=x=>({id:x,market:'US',unit:'points',kind:'index',source:'approved',rightsRef:'R1',revision:'r1',basis:'INDEX:'+x,observedAt:cutoff,receivedAt:t,validUntil:t+120000,freshUntil:t+120000,value:120,previous:119,previousVerified:true,previousDay:dates.at(-2),day,session:'REGULAR_CLOSE',final:true,previousBasis:'INDEX:'+x});
 const quotes={'^GSPC':q('^GSPC'),'^IXIC':q('^IXIC')},histories={};for(const [x,r] of Object.entries(quotes))histories[x]={id:x,market:'US',basis:r.basis,source:r.source,rightsRef:r.rightsRef,revision:'r1',validUntil:r.validUntil,bars:dates.map((date,i)=>({date,close:100+i,final:true}))};
 const market={schedule:{market:'US',day,previousDay:dates.at(-2),session:'REGULAR_CLOSE',openAt:Date.parse(day+'T14:30:00Z'),closeAt:cutoff,calendarRevision:'c1',historyDays:dates},quotes,histories,macro:{},eventRisk:{incomplete:false,hasConfirmedCritical:false}};
 const base={market:'US',currency:'USD',basis:scope.basis,session:'REGULAR_CLOSE',source:scope.source,rightsRef:'R1',revision:'r1',validUntil:t+110000};
 const bars=dates.map((date,i)=>({date,close:100+i,final:true,closeAt:Date.parse(date+'T21:00:00Z')}));
 const sector={schedule:{market:'US',day,cutoff,session:'REGULAR_CLOSE',calendarRevision:'c1',days:dates},basis:scope.basis,benchmarkSymbol:'SPY',benchmark:{...base,symbol:'SPY',bars},candidates:[{...base,id:'G',name:'Group',type:'industry',bars:structuredClone(bars),membership:{day,groupId:'G',revision:'m1',validUntil:t+100000,symbols:['A','B','C'],fullUniverse:true},members:['A','B','C'].map((symbol,i)=>({...base,symbol,day,observedAt:cutoff,final:true,changePct:i-1,turnover:100,turnoverCurrency:'USD'}))}]};
 const w=(change,relative)=>({change,relative,asof:cutoff});
 const catalog={verified:true,market:'US',venue:scope.venue,universe:scope.universe,revision:'cat1',validUntil:t+600000,rows:['A','B','C'].map(symbol=>({listingId:id(symbol),market:'US',symbol,groups:['G'],name:symbol}))};
 const candidate={scope:structuredClone(scope),catalog,sector:{expectedDay:day,cutoff,checkedAt:t-1000,stocks:[['A',8,7],['B',2,1],['C',-1,-2]].map(([symbol,ch,rel])=>({symbol,metrics:{windows:{5:w(ch,rel)}}})),groups:[{id:'G',status:'ready',metrics:{windows:{5:w(3,2)}}}],membership:[{id:'G',members:['A','B','C']}]},discovery:{status:'saved-reference',market:'US',expectedDay:day,cutoff,period:5,expiresAt:t+300000,coverage:{partial:false},items:[{listingId:id('A'),symbol:'A',market:'US',leaderGroups:[{id:'G',period:5,change:8,relative:7,groupRelative:2,asof:cutoff}],issues:[],action:'review-only'},{listingId:id('B'),symbol:'B',market:'US',leaderGroups:[{id:'G',period:5,change:2,relative:1,groupRelative:2,asof:cutoff}],issues:[],action:'review-only'},{listingId:id('C'),symbol:'C',market:'US',leaderGroups:[],issues:[{id:'news1',updatedAt:t-1000}],action:'review-only'}]}};
 const strategyInput={sector:Object.fromEntries(['market','venue','source','basis','methodVersion','universe','session','cutoff'].map(k=>[k,scope[k]])),catalog,groupScopes:[{id:'G',dataScope:'us_theme_sample'}],targets:[],period:5};strategyInput.sector.expectedDay=day;
 return {market,sector,candidate,strategyInput};
}
function setup(opts={}){let clock=t,rev='r1';const b=fixture(),counts={load:0,fence:0,market:0,sector:0,readSaved:0,tick:0},proofs=[];
 opts.mutate?.(b);const result={status:'saved-reference',market:'US',day,period:5,cutoff,expiresAt:t+90000,partial:false,runs:0,items:['A','B','C'].map(symbol=>({listingId:id(symbol),symbol,market:'US',strategies:{day:{status:'ready',view:structuredClone(view)},swing:{status:'ready',view:structuredClone(view)}}}))};opts.strategyMutate?.(result);
 const api=createInvestmentEvidenceComposition({now:()=>clock,loadSavedBundle:async()=>{counts.load++;return b},readRevision:async()=>{counts.fence++;return opts.badFence?null:{revision:rev,validUntil:t+180000}},verify:async r=>{proofs.push(r.kind);if(opts.changeAt===r.kind)rev='r2';if(opts.expireAt===r.kind)clock=t+180000;if(opts.abortAt===r.kind)opts.controller.abort();return opts.deny!==r.kind;},marketAssess:x=>{counts.market++;return {region:x.region,status:opts.marketStatus??'descriptive',execution:{day:'context-only',swing:opts.swingMode??'context-only'},risk:{level:'reference-low'}}},sectorAssess:x=>{counts.sector++;return {market:x.market,status:'descriptive'}},leaderClass:()=> 'existing-rule-fixture',strategy:{readSaved:async()=>{counts.readSaved++;return result},tick:async()=>{counts.tick++;throw Error('write forbidden')}}});return {api,counts,proofs,b};}
const run=(o={})=>setup(o).api.read(scope,{signal:o.controller?.signal});

module.exports={setup,scope,t,cutoff,id};

'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {evaluateFifo}=require('../server/personal-coach/fifo-performance.cjs');
const {evaluateAccountFifo,compareBrokerPnl}=require('../server/personal-coach/account-performance.cjs');
const {createTradeLedger}=require('../server/personal-coach/trade-ledger.cjs');
const KR='KR:KRX:000001',US='US:XNAS:ABC',yes=async()=>true;
const fill=(n,side,quantity,grossMinor,extras={})=>({id:'synth-'+n,listingId:KR,currency:'KRW',side,at:110+n,sequence:0,quantity,grossMinor:String(grossMinor),feeMinor:'0',taxMinor:'0',...extras});
const history=(fills,extra={})=>({status:'available',openingFlat:true,start:100,end:300,fills,...extra});
const window=(fills,extra={})=>({start:100,end:300,proofRef:'test-proof',openingFlat:true,fills,...extra});
const scope={owner:'synthetic-owner',account:'synthetic-scope',authorize:yes};
function storage(){
 const rows=new Map();
 const api={onGet:()=>{},async transaction(fn){const staged=new Map(rows);const r=await fn({get:async k=>{api.onGet(k);return staged.get(k)},put:async(k,v)=>{staged.set(k,structuredClone(v));}});rows.clear();for(const [k,v] of staged)rows.set(k,v);return r;}};
 return api;
}
function ledger(store,auth=yes){return createTradeLedger({storage:store,authorize:auth,attestWindow:yes,authorizeAnalysis:yes,now:()=>500});}
const read=l=>l.readForAnalysis(scope.owner,scope.account), ingest=(l,w)=>l.ingest(scope.owner,scope.account,w);
test('all 1..13 share lots conserve allocation under successive partial closes and final residual',()=>{
 for(let q=1;q<=13;q++)for(let gross=1;gross<=75;gross+=2){
  const buy=fill(1,'BUY',q,gross,{feeMinor:'3',taxMinor:'2'}),sells=Array.from({length:q},(_,i)=>fill(i+2,'SELL',1,12,{feeMinor:'1',taxMinor:'2'}));
  const total=BigInt(gross+5),cum=Array.from({length:q+1},(_,i)=>BigInt(i)*total/BigInt(q));
  for(const n of new Set([1,Math.max(1,q-1),q])){
   const r=evaluateFifo(history([buy,...sells.slice(0,n)]));a.equal(r.status,'calculated');
   a.equal(r.byCurrency[0].netPnl,String(9n*BigInt(n)-cum[n]));
   a.equal(r.byCurrency[0].matchedCost,String(cum[n]));
   a.deepEqual(r.closed.map(c=>c.matchedCostMinor),Array.from({length:n},(_,i)=>String(cum[i+1]-cum[i])));
   if(n<q)a.deepEqual(r.open,[{listingId:KR,currency:'KRW',quantity:q-n,costMinor:String(total-cum[n])}]);
   else a.deepEqual(r.open,[]);
  }
 }
});
test('sale crossing three opening/in-window lots applies each basis including buy charges and preserves residual',async()=>{
 const opening={asOf:100,proofRef:'test-opening',lots:[
  {lotId:'a',listingId:KR,currency:'KRW',quantity:2,costMinor:'101',acquiredAt:70},
  {lotId:'b',listingId:KR,currency:'KRW',quantity:3,costMinor:'152',acquiredAt:80}]};
 const h=history([fill(2,'BUY',3,151,{feeMinor:'1',taxMinor:'1'}),fill(3,'SELL',6,321,{feeMinor:'2',taxMinor:'3'})],{openingFlat:false});
 const r=await evaluateAccountFifo({...scope,history:h,opening,attestOpening:yes});
 a.equal(r.status,'calculated');a.equal(r.closed[0].matchedCostMinor,'304');a.equal(r.closed[0].netProceedsMinor,'316');a.equal(r.closed[0].netPnlMinor,'12');a.equal(r.closed[0].weightedHoldingMs,String((113-70)*2+(113-80)*3+(113-112)));a.equal(r.open[0].costMinor,'102');
});
test('one sell spanning lots counts one sell fill, while separate currencies never net',()=>{
 const r=evaluateFifo(history([fill(1,'BUY',1,100),fill(2,'BUY',1,100),fill(3,'SELL',2,300),fill(4,'BUY',1,400,{listingId:US,currency:'USD'}),fill(5,'SELL',1,200,{listingId:US,currency:'USD'})]));
 a.deepEqual(r.byCurrency.map(r=>[r.currency,r.sellFills,r.netPnl]),[['KRW',1,'100'],['USD',1,'-200']]);a.equal(r.netPnl,undefined);
});
test('unsafe accumulated quantity is unavailable without affecting exact large minor units',()=>{
 const big=Number.MAX_SAFE_INTEGER,r=evaluateFifo(history([fill(1,'BUY',big,100),fill(2,'BUY',1,20)]));
 a.equal(r.reason,'QUANTITY_OVERFLOW');
 const gross='99999999999999999999';a.equal(evaluateFifo(history([fill(1,'BUY',1,gross),fill(2,'SELL',1,gross,{feeMinor:'1'})])).closed[0].netPnlMinor,'-1');
});
test('sparse malformed history fails closed and an invalid date range is not zero history',()=>{
 a.equal(evaluateFifo(history(new Array(1))).reason,'INVALID_FILL');
 a.equal(evaluateFifo(history([],{start:-1})).reason,'INVALID_HISTORY');
});
test('a contradictory market/currency buy or opening cannot be used to create a locally consistent position',async()=>{
 a.equal(evaluateFifo(history([fill(1,'BUY',1,100,{currency:'USD'})])).reason,'LISTING_CURRENCY_MISMATCH');
 const opening={asOf:100,proofRef:'test-opening',lots:[{lotId:'a',listingId:KR,currency:'USD',quantity:2,costMinor:'101',acquiredAt:70}]};
 const result=await evaluateAccountFifo({...scope,history:history([],{openingFlat:false}),opening,attestOpening:yes});
 a.equal(result.reason,'OPENING_INVALID');
 const l=ledger(storage());await a.rejects(ingest(l,window([fill(1,'BUY',1,100,{currency:'USD'})])),/COACH_WINDOW_CURRENCY/);a.equal((await read(l)).reason,'NO_HISTORY');
});
test('a comparison with malformed analysis row fails closed instead of throwing or reporting a match',async()=>{
 const statement={start:100,end:300,proofRef:'test-broker',basis:'FIFO_NET_SAME_SCOPE',byCurrency:[{currency:'KRW',netPnlMinor:'0'}]};
 const r=await compareBrokerPnl({...scope,analysis:{...statement,status:'calculated',basis:'FIFO_ANALYTICAL_NOT_BROKER',byCurrency:[null]},statement,attestStatement:yes});
 a.equal(r.reason,'INCOMPARABLE');
});
test('same market currency remains attached to each opaque legacy identifier within history',()=>{
 const x={listingId:'synthetic-opaque'};
 const r=evaluateFifo(history([fill(1,'BUY',1,100,x),fill(2,'BUY',1,100,{...x,currency:'USD'})]));
 a.equal(r.reason,'LISTING_CURRENCY_MISMATCH');
});
test('same window replay idempotent; correction held, never applied silently',async()=>{
 const l=ledger(storage()),base=window([fill(1,'BUY',1,100),fill(2,'SELL',1,120)]);
 a.equal((await ingest(l,base)).status,'stored');a.equal((await ingest(l,base)).status,'reused');
 const changed={...base,fills:[base.fills[0],{...base.fills[1],feeMinor:'1'}]};
 a.equal((await ingest(l,changed)).reason,'WINDOW_CHANGED');a.equal((await read(l)).reason,'CONFLICT');
});
test('authorization withdrawn after lookup never returns empty protected status',async()=>{
 const store=storage();let allowed=true;store.onGet=()=>{allowed=false};
 const l=ledger(store,async()=>allowed);
 await a.rejects(read(l),/COACH_DENIED/);
});
test('authorization withdrawn after lookup never writes correction or blocks retained history',async()=>{
 const store=storage();let allowed=true;const l=ledger(store,async()=>allowed),base=window([fill(1,'BUY',1,100)]);
 await ingest(l,base);store.onGet=()=>{allowed=false};
 await a.rejects(ingest(l,{...base,fills:[fill(1,'BUY',1,101)]}),/COACH_DENIED/);
 allowed=true;store.onGet=()=>{};a.equal((await read(l)).fills[0].grossMinor,'100');
});

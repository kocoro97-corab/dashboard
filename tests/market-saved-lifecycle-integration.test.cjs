'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const code=name=>fs.readFileSync(require('node:path').join(__dirname,'..','js',name+'.js'),'utf8');
const flush=()=>new Promise(r=>setImmediate(r));
class Element extends EventTarget {
 constructor(tag){super();this.tagName=tag;this.children=[];this.textContent='';this.isConnected=true;this.value='';}
 get textContent(){return this.label}
 set textContent(value){this.label=String(value);this.children=[]}
 setAttribute(){}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.textContent='';this.children=nodes;}
 remove(){this.isConnected=false}
 click(){this.dispatchEvent(new Event('click'))}
}
const text=e=>e.textContent+e.children.map(text).join(' ');
function fixture(wall=Date.parse('2026-12-07T08:39:00+09:00')){
 let elapsed=0,token='a'.repeat(64),verified=true,count=0,timerId=0;
 const requests=[],events=new EventTarget(),doc=new EventTarget(),timers=new Map();
 Object.assign(doc,{hidden:false,visibilityState:'visible',createElement:t=>new Element(t)});
 const context=vm.createContext({
  document:doc,Event,URL,AbortController,location:new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/home'),
  LS:()=>token,sessionLeftMs:()=>verified?60000:0,DevelopmentSession:{getStatus:()=>({state:verified?'VERIFIED':'EXPIRED'})},
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',devSession:true,persistentRelay:true,endpoint:'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'},
  MYINVEST_PERSISTENT_RELAY:{profile:'isolated',endpoint:'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'},
  performance:{now:()=>elapsed},Date:class extends Date{static now(){return wall+elapsed}},
  AppRouter:{validHash:()=>true},addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),
  dispatchEvent:events.dispatchEvent.bind(events),setTimeout:(f,ms)=>{timers.set(++timerId,{f,ms});return timerId},clearTimeout:id=>timers.delete(id),
  Q:{'^KS11':{p:1111}},fetch:(_url,options)=>new Promise(resolve=>{count++;requests.push({resolve,body:JSON.parse(options.body)});})
 });
 for(const s of ['kr-completed-session-calendar-v1','web-performance-metrics','transport','krx-saved-close-panel'])vm.runInContext(code(s),context);
 function open(route){
  context.location.hash='#/'+route;const root=new Element('main'),close=context.MyInvestKrxSavedClosePanel.mount(root);
  const [panel]=root.children;
  return {close,panel,button:panel.children[2],get value(){return panel.children[1].children[0].value},get text(){return text(panel.children[3])}};
 }
 function response(storage=['stored','stored']){
  return new Response(JSON.stringify({success:true,items:['^KS11','^KQ11'].map((indexId,i)=>({
    indexId,status:storage[i],market:'KR',tradingDay:'2026-12-04',session:'REGULAR_CLOSE',unit:'INDEX_POINTS',provider:'KRX',revision:1,
    closeAt:Date.parse('2026-12-04T15:30:00+09:00'),closeValue:i===0?'1234.50':'678.90'
  }))}),{status:200});
 }
 return {open,response,context,timers,requests,get count(){return count},advance:n=>{elapsed+=n},
  rotate:()=>{token='b'.repeat(64);events.dispatchEvent(new Event('myinvest:development-session'))},
  logout:()=>{verified=false;events.dispatchEvent(new Event('myinvest:development-session'))}};
}
test('home-to-market official values reuse a real panel cache without refreshing intraday prices or creating a wire read',async()=>{
 const f=fixture();const h=f.open('home');assert.equal(h.value,'2026-12-04');
 h.button.click();await flush();assert.equal(f.count,1);
 assert.equal(f.requests[0].body.action,'krxSavedClose');assert.equal(f.requests[0].body.tradingDay,'2026-12-04');
 f.advance(120);f.requests[0].resolve(f.response());await flush();assert.match(h.text,/1,234\.5/);assert.match(h.text,/678\.9/);
 assert.equal(f.context.Q['^KS11'].p,1111,'official close never overwrites live quotes');
 h.close();const m=f.open('market');assert.match(m.text,/1,234\.5/);
 m.button.click();await flush();assert.equal(f.count,1);
 const metrics=JSON.parse(JSON.stringify(f.context.MYInvestWebPerformance.snapshot()));
 assert.deepEqual(metrics.samples.map(x=>[x.phase,x.result,!!x.cacheHit]),[['saved_lookup','ready',false],['saved_lookup','ready',true]]);
 assert.equal(metrics.marketReads.length,1);assert.equal(metrics.marketReads[0].physicalMs,120);
 assert.doesNotMatch(JSON.stringify(metrics),/2026-12-04|1234|a{64}/);
 f.advance(60001);m.button.click();await flush();assert.equal(f.count,2,'receipt is not extended by reuse');
 f.logout();f.requests[1].resolve(f.response());await flush();assert.doesNotMatch(m.text,/1,234\.5/);m.close();assert.equal(f.timers.size,0);
});
test('rotating the authorized session revokes a prior official receipt and does not admit the old result',async()=>{
 const f=fixture(),h=f.open('home');h.button.click();await flush();f.rotate();f.requests[0].resolve(f.response());await flush();
 assert.doesNotMatch(h.text,/1,234\.5/);h.button.click();await flush();assert.equal(f.count,2);
 f.requests[1].resolve(f.response(['missing','missing']));await flush();assert.match(h.text,/서버 저장자료 미반환/);
 const rows=JSON.parse(JSON.stringify(f.context.MYInvestWebPerformance.snapshot())).samples;
 assert.deepEqual(rows.map(x=>x.result),['cancelled','missing']);
 h.close();assert.equal(f.timers.size,0);
});

const savedEp='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/market-saved-v1';
function savedFixture(){
 const f=fixture(),c=f.context;
 c.MYINVEST_MARKET_SAVED_CONFIG={enabled:true,endpoint:savedEp};
 c.window=c;
 vm.runInContext(code('market-saved-panel-v1'),c);
 const wire=[];
 c.fetch=(url,options)=>new Promise(resolve=>wire.push({url,options,resolve}));
 return {f,c,wire,query:()=>({action:'marketSavedV1',token:c.LS(),dataset:'indices',market:'KR'})};
}
test('market saved panel uses common queue and the existing strictly pinned JSON contract',async()=>{
 const {c,wire}=savedFixture(),host=new Element('section');
 const panel=c.MYInvestMarketSavedPanelV1.mount(host,'home');
 await flush();assert.equal(c.DashboardTransport.readState().active,1);assert.equal(wire.length,1);
 const w=wire[0];assert.equal(w.url,savedEp);
 assert.deepEqual({...w.options.headers},{'Content-Type':'application/json'});
 assert.deepEqual(JSON.parse(w.options.body),{action:'marketSavedV1',token:c.LS(),dataset:'indices',market:'KR'});
 assert.equal(w.options.referrerPolicy,'no-referrer');assert.equal(w.options.credentials,'omit');
 w.resolve(new Response(JSON.stringify({success:true,canonical:false,dataset:'indices',market:'KR',status:'not-ready'})));
 await flush();await flush();assert.equal(c.DashboardTransport.readState().active,0);assert.match(text(host),/준비되지 않음/);
 panel.destroy();
});
test('saved read shares physical slots and navigation waits for cancelled reads to settle',async()=>{
 const {c,wire,query}=savedFixture();const ctrl=new AbortController();
 const a=c.DashboardTransport.post(query(),{signal:ctrl.signal}).catch(e=>e.code);
 const b=c.DashboardTransport.post({action:'krxSavedClose',token:c.LS()});
 const p=c.DashboardTransport.post(query());
 await flush();assert.equal(wire.length,2);assert.equal(c.DashboardTransport.readState().queued,1);
 ctrl.abort();assert.equal(await a,'READ_CANCELLED');await flush();
 assert.equal(wire.length,2);assert.equal(c.DashboardTransport.readState().active,2);
 wire[0].resolve(new Response('{}'));await flush();await flush();assert.equal(wire.length,3);
 wire[1].resolve(new Response('{}'));wire[2].resolve(new Response('{}'));await Promise.all([b,p]);
});
test('saved read rejects changed endpoint, wrong scope or unverified session before any physical call',()=>{
 const {c,f,wire,query}=savedFixture();
 assert.throws(()=>c.DashboardTransport.post({...query(),url:'https://other.example/'}),/SAVED_READ_UNAVAILABLE/);
 assert.throws(()=>c.DashboardTransport.post({...query(),token:'b'.repeat(64)}),/SAVED_READ_UNAVAILABLE/);
 c.MYINVEST_MARKET_SAVED_CONFIG.endpoint='https://other.example/api/market-saved-v1';
 assert.throws(()=>c.DashboardTransport.post(query()),/SAVED_READ_UNAVAILABLE/);
 c.MYINVEST_MARKET_SAVED_CONFIG.endpoint=savedEp;f.logout();
 assert.throws(()=>c.DashboardTransport.post(query()),/SAVED_READ_UNAVAILABLE/);
 assert.equal(wire.length,0);
});

test('home-to-market navigation joins a pending KR index request without keeping the old view alive',async()=>{
 const {c,wire,query}=savedFixture();c.MYINVEST_TRANSPORT_CONFIG.publicMarket=true;
 const abortHome=new AbortController();
 const old=c.DashboardTransport.savedIndicesRead(query(),{signal:abortHome.signal}).catch(e=>e.code);
 await flush();assert.equal(wire.length,1);
 c.DashboardTransport.cancelReads({keepSharedPublic:true});
 c.location.hash='#/market';abortHome.abort();
 assert.equal(await old,'READ_CANCELLED');
 const market=c.DashboardTransport.savedIndicesRead(query());
 await flush();assert.equal(wire.length,1);
 wire[0].resolve(new Response(JSON.stringify({success:true,canonical:false,dataset:'indices',market:'KR',status:'not-ready'})));
 assert.equal((await (await market).json()).status,'not-ready');
 await flush();assert.equal(c.DashboardTransport.readState().sharedJoins,1);
});
test('separate routes cannot consume saved KR work after session rotates or fabricate an eligible scope',async()=>{
 const {c,wire,query,f}=savedFixture();c.MYINVEST_TRANSPORT_CONFIG.publicMarket=true;
 assert.throws(()=>c.DashboardTransport.savedIndicesRead({...query(),market:'US'}),/SAVED_READ_UNAVAILABLE/);
 c.location.hash='#/accounts';assert.throws(()=>c.DashboardTransport.savedIndicesRead(query()),/SAVED_READ_UNAVAILABLE/);
 c.location.hash='#/home';
 const old=c.DashboardTransport.savedIndicesRead(query()).catch(e=>e.code);
 await flush();assert.equal(wire.length,1);
 f.rotate();c.DashboardTransport.cancelReads({keepSharedPublic:true});
 c.location.hash='#/market';
 const next=c.DashboardTransport.savedIndicesRead(query());await flush();
 assert.equal(wire.length,2);
 wire[0].resolve(new Response('{"old":true}'));wire[1].resolve(new Response('{"new":true}'));
 assert.equal(await old,'READ_CANCELLED');
 assert.deepEqual(await (await next).json(),{new:true});
});

test('hiding and returning does not rejoin an older saved index request',async()=>{
 const {c,wire,query}=savedFixture();c.MYINVEST_TRANSPORT_CONFIG.publicMarket=true;
 const old=c.DashboardTransport.savedIndicesRead(query()).catch(e=>e.code);
 await flush();
 c.document.hidden=true;c.document.dispatchEvent(new Event('visibilitychange'));
 c.document.hidden=false;
 assert.equal(await old,'READ_CANCELLED');
 const next=c.DashboardTransport.savedIndicesRead(query());await flush();
 assert.equal(wire.length,2);
 wire[0].resolve(new Response('{"old":true}'));wire[1].resolve(new Response('{"new":true}'));
 assert.deepEqual(await (await next).json(),{new:true});
});

test('KRX diagnostics reuses one authenticated reply and excludes prices, token and write attribution',async()=>{
 const f=fixture(),p=f.context.MyInvestKrxSavedClosePanel;
 assert.equal(p.evidence(),null);
 const home=f.open('home');home.button.click();await flush();
 f.requests[0].resolve(f.response(['stored','missing']));await flush();
 home.close();f.context.location.hash='#/diagnostics';
 const e=JSON.parse(JSON.stringify(p.evidence()));
 assert.deepEqual(e.items,[{indexId:'^KS11',status:'stored',revision:1,responseStatus:'stored',reason:'DISPLAY_ACCEPTED'},{indexId:'^KQ11',status:'missing',revision:null,responseStatus:'missing',reason:'SERVER_MISSING_UNRESOLVED'}]);
 assert.equal(e.tradingDay,'2026-12-04');assert.equal(e.cron,null);assert.equal(e.d1Write,null);
 assert.doesNotMatch(JSON.stringify(e),/1234|678\.90|a{64}|closeValue/);
 e.items[0].revision=0;assert.equal(p.evidence().items[0].revision,1);
 assert.equal(f.count,1,'diagnostic reads no new network or upstream calls');
 f.advance(300000);assert.equal(p.evidence(),null);
});
test('KRX diagnostics never accepts a late reply, and hides completed evidence on session rotation',async()=>{
 const f=fixture(),p=f.context.MyInvestKrxSavedClosePanel,h=f.open('home');
 h.button.click();await flush();f.requests[0].resolve(f.response());await flush();
 assert.ok(p.evidence());f.rotate();assert.equal(p.evidence(),null);
 h.button.click();await flush();f.logout();
 f.requests[1].resolve(f.response());await flush();assert.equal(p.evidence(),null);
 h.close();
});
test('invalid KRX payload does not create a diagnostics receipt',async()=>{
 const f=fixture(),h=f.open('home');h.button.click();await flush();
 const r=await f.response().json();r.items[0].revision=0;
 f.requests[0].resolve(new Response(JSON.stringify(r)));await flush();
 assert.equal(f.context.MyInvestKrxSavedClosePanel.evidence(),null);h.close();
});

test('official close of the same day joins on Home to Market, while the old view cancels',async()=>{
 const {c,wire}=savedFixture();c.MYINVEST_TRANSPORT_CONFIG.publicMarket=true;
 const q={action:'krxSavedClose',token:c.LS(),tradingDay:'2026-12-07',indexIds:['^KS11','^KQ11']};
 const ctrl=new AbortController(),old=c.DashboardTransport.krxCloseRead(q,{signal:ctrl.signal}).catch(e=>e.code);
 await flush();assert.equal(wire.length,1);
 c.DashboardTransport.cancelReads({keepSharedPublic:true,destinationPage:'market'});
 c.location.hash='#/market';ctrl.abort();assert.equal(await old,'READ_CANCELLED');
 const next=c.DashboardTransport.krxCloseRead(q);
 await flush();assert.equal(wire.length,1);assert.equal(c.DashboardTransport.readState().sharedJoins,1);
 wire[0].resolve(new Response('{"success":true}'));assert.equal((await (await next).json()).success,true);
 c.location.hash='#/settings';assert.throws(()=>c.DashboardTransport.krxCloseRead(q),/SAVED_READ_UNAVAILABLE/);
});

for(const [reconcileOnly,receiptOk] of [[true,true],[false,true],[false,false]])
test('Ordinary candidate: local writer, authenticated read and screen reuse; replay='+reconcileOnly+', receipt ack='+receiptOk,async t=>{
 const {DatabaseSync}=require('node:sqlite');
 const {createHash}=require('node:crypto');
 const {createIndexOrdinaryPlan}=require('../relay/worker/market-index-ordinary-plan.cjs');
 const {createHandler}=await import('../relay/worker/market-saved-review-worker.mjs');
 const {snapshotKey}=require('../server/routed-macro-collection-v1.cjs');
 const {correlateIndexReadback}=require('../server/market-index-readback-evidence-v1.cjs');
 const n=Date.now(),f=fixture(n),c=f.context,db=new DatabaseSync(':memory:');
 const previous={verified:true,sessionId:'previous',tradingDay:'2026-12-04',start:n-180000,end:n-120000};
 const targets=['KOSPI','KOSDAQ'].map(name=>({market:'KR',kind:'index',venue:'KRX',listing:'KRX:'+name,currency:'KRW',basis:'INDEX:price',session:'regular',
  sessionId:'current',tradingDay:'2026-12-07',verified:true,start:n+60000,end:n+180000,validUntil:n+240000,scheduleObservedAt:n-1000,priorSession:previous}));
 const provider='source-fixture',observedAt=previous.end-1000;
 db.exec('CREATE TABLE public_market_index_observations_v1(snapshot_key TEXT PRIMARY KEY,payload TEXT,sha256 TEXT)');
 t.after(()=>db.close());
 const keys=[],calls=[],auth=[],leases=[],writeKeys=[],expectedRows=new Map(),writerByKey=new Map(),rowsRead=new Map();
 const writeAt=previous.end-50;
 const writeDb={prepare(sql){return {bind(...args){return {
  async first(){return db.prepare(sql.replace('?1','?')).get(...args)??null;},
  async run(){
   assert.match(sql,/^INSERT /);
   writeKeys.push(args[0]);
   const q=sql.replaceAll(/\?\d+/g,'?');
   return {success:true,meta:{changes:db.prepare(q).run(...args).changes}};
  }
 };}};}};
 assert.equal(db.prepare('SELECT count(*) AS n FROM public_market_index_observations_v1').get().n,0);
 for(const [i,cfg] of targets.entries()){
  const target={...cfg,sessionId:previous.sessionId,tradingDay:previous.tradingDay,start:previous.start,
   end:previous.end,scheduleObservedAt:previous.start-1};
  const receivedAt=reconcileOnly?observedAt+1:writeAt+1;
  const committed={...target,provider,price:2000+i,observedAt,receivedAt,storedAt:receivedAt+1};
  let receipt,collectorStore=reconcileOnly?committed:null,physical=0,clock=writeAt;
  const getPlan=createIndexOrdinaryPlan({mode:'bounded-existing-dev',now:()=>clock,
   selectApprovedInput:async({scheduledAt})=>{
    assert.equal(scheduledAt,writeAt-1);
    return {market:'KR',group:'index',targets:[target],authorized:true,operating:true,needsUpdate:true,reconcileOnly};
   },
   makePorts:async()=>({runId:'local-scheduled-'+i,
    authorize:async identity=>({identity,storageAllowed:true,displayAllowed:true,validUntil:n+25000}),
    reserveExistingWrite:async()=>true,
    admitExistingProviderRequest:async()=>true,verifyExistingProviderAuthority:async()=>true,
    async collectOnce({targets},{beforePhysical,signal}){
     assert.equal(reconcileOnly,false,'storage replay must not call provider');
     const [entry]=targets;
     assert.equal(await beforePhysical(provider,[{...entry,operation:'publicQuote'}],{signal}),true);
     physical++; clock+=10; collectorStore=committed;
     return {collection:{results:[{kind:'index',listing:target.listing,status:'published'}]},
      providerMeterVerified:true,physicalProviderCalls:physical};
    },
    readCommitted:async key=>{assert.equal(key,snapshotKey(target));assert.ok(collectorStore);return collectorStore;},
    recordReceipt:async r=>{receipt=r;if(!receiptOk)throw Error('fixture receipt persistence failure');return true;}})
  });
  const [lane]=await getPlan({now:writeAt,scheduledAt:writeAt-1,db:writeDb});
  const state=await lane.run({db:writeDb,usage:{fixture:true},usageBasis:'account-headroom',validUntil:n+25000,signal:new AbortController().signal});
  assert.equal(state.receiptRecorded,receiptOk);
  assert.equal(state.status,receiptOk?'saved':'partial');
  if(receiptOk){
   assert.equal(state.evidence.runId,'local-scheduled-'+i);assert.equal(state.evidence.scheduledAt,writeAt-1);
   assert.equal(state.evidence.sha256,receipt.items[0].sha256);assert.equal(state.evidence.sourceCollected,!reconcileOnly);
  }else{
   assert.equal(state.writeConfirmed,true);
   assert.equal(state.evidence,undefined,'an unrecorded run is not eligible for cadence evidence');
  }
  assert.equal(receipt.items[0].confirmedWrites,1);
  assert.equal(receipt.authenticatedReadback,'NOT_RUN');
  assert.equal(receipt.physicalProviderCalls,reconcileOnly?0:1);
  assert.equal(physical,reconcileOnly?0:1,'no retry even if receipt recording fails');
  const key=snapshotKey(target),row=db.prepare('SELECT payload,sha256 FROM public_market_index_observations_v1 WHERE snapshot_key = ?').get(key);
  assert.equal(createHash('sha256').update(row.payload).digest('hex'),receipt.items[0].sha256);
  assert.equal(JSON.parse(row.payload).price,committed.price);
  expectedRows.set(key,committed.price);
  writerByKey.set(key,{writer:state,target});
 }
 assert.deepEqual(writeKeys,targets.map(snapshotKey));
 const metadata={freshTestEnvironment:true,testEnvironment:'nh-staging',scriptHash:'a'.repeat(64),sheetHash:'b'.repeat(64),sourceDigest:'c'.repeat(64),gatewayVersion:2,storeEngine:'account-store-v2'};
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:'https://script.google.com/macros/s/SYNTHETIC_ISOLATED/exec',
  MYINVEST_PUBLIC_HOST:new URL(savedEp).hostname,MYINVEST_EXPECTED_METADATA:JSON.stringify(metadata),
  MYINVEST_PUBLIC_MARKET:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_SAVED_INDEX_READ:'true',
  MYINVEST_SAVED_INDEX_SCOPE:JSON.stringify({targets,validUntil:n+240000,displayGrants:targets.map(t=>({listing:t.listing,market:'KR',provider,validUntil:n+25000,rightsRef:'fixture',displayAllowed:true}))}),
  MARKET_D1:{prepare(sql){assert.match(sql,/^SELECT /);return {bind(k){return {async first(){keys.push(k);const row=db.prepare(sql.replace('?1','?')).get(k)??null;if(row)rowsRead.set(k,{key:k,...row});return row;}}}}}},
  GATE:{idFromName:k=>k,get:()=>({async fetch(url){const action=new URL(url).pathname;leases.push(action);return Response.json(action==='/acquire'?{lease:'fixture'}:{})}})}};
 const handler=createHandler({fetcher:async()=>assert.fail('unexpected network provider request'),
  gatewayFactory:()=>({verify:async()=>({...metadata,success:true}),post:async p=>{auth.push(p.action);assert.equal(p.token,c.LS());return {success:true,mustChangePassword:false};}})});
 c.MYINVEST_TRANSPORT_CONFIG.publicMarket=true;
 c.MYINVEST_MARKET_SAVED_CONFIG={enabled:true,profile:'krx-saved-index-only',endpoint:savedEp,
  nativeIndexReuse:{enabled:true,providers:{[provider]:'N'},targets:Object.fromEntries(['^KS11','^KQ11'].map((symbol,i)=>[symbol,targets[i]]))}};
 c.window=c;vm.runInContext(code('market-saved-panel-v1'),c);
 let inFlight;
 c.fetch=(url,options)=>{
  assert.equal(url,savedEp);calls.push(JSON.parse(options.body).action);
  return inFlight=handler(new Request(url,{...options,headers:{...options.headers,Origin:'https://kocoro97-corab.github.io','CF-Connecting-IP':'192.0.2.5'}}),env);
 };
 const api=c.MYInvestMarketSavedPanelV1,homeHost=new Element('section');
 const h=api.mount(homeHost,'home');
 await flush();assert.ok(inFlight);const firstResponse=await inFlight;assert.equal(firstResponse.status,200);
 const firstView=await firstResponse.clone().json();await flush();
 for(const [key,{writer,target}] of writerByKey){
  const base={writer,target,httpStatus:firstResponse.status,view:firstView,snapshot:rowsRead.get(key),at:n};
  const check=(change={})=>correlateIndexReadback({...base,...change});
  assert.deepEqual(check(),{status:receiptOk?'MATCHED':'WRITER_RECEIPT_UNVERIFIED'});
  assert.deepEqual(check({httpStatus:403}),{status:'AUTH_DENIED'});
  if(!receiptOk)continue;
  assert.deepEqual(check({target:{...target,tradingDay:'2026-12-03'}}),{status:'SCOPE_UNVERIFIED'});
  assert.deepEqual(check({snapshot:{...base.snapshot,sha256:'0'.repeat(64)}}),{status:'INTEGRITY_UNVERIFIED'});
  const row=JSON.parse(base.snapshot.payload);row.price++;
  const payload=JSON.stringify(row),sha256=createHash('sha256').update(payload).digest('hex');
  const replacement={...firstView,data:{...firstView.data,items:firstView.data.items.map(item=>
   item.target.listing===target.listing?{...item,data:{...item.data,price:row.price}}:item)}};
  assert.deepEqual(check({snapshot:{key,payload,sha256},view:replacement}),{status:'DIFFERENT_REVISION'});
  assert.deepEqual(check({view:replacement}),{status:'DISPLAY_UNVERIFIED'});
 }
 assert.match(text(homeHost),/2000.*직전 저장 참고값/);assert.match(text(homeHost),/2001.*직전 저장 참고값/);
 assert.equal(api.priorIndexForDisplay('^KS11')?.price,2000);
 assert.equal(api.priorIndexForDisplay('^KQ11')?.price,2001);
 assert.equal(api.useNativeIndex('^KS11',()=>assert.fail('previous close is not a live price')),false);
 assert.equal(c.Q['^KS11'].p,1111);
 h.destroy();
 c.location.hash='#/market';
 const marketHost=new Element('section'),m=api.mount(marketHost,'market');await flush();
 assert.match(text(marketHost),/2000.*직전 저장 참고값/);
 assert.equal(api.priorIndexForDisplay('^KQ11')?.price,2001);
 assert.deepEqual(calls,['marketSavedV1']);
 assert.deepEqual(keys.toSorted(),targets.map(snapshotKey).toSorted());
 assert.deepEqual(auth,['sessionInfo','sessionInfo']);
 assert.deepEqual(leases,['/acquire','/release']);
 f.logout();
 assert.equal(api.priorIndexForDisplay('^KQ11'),null);
 assert.doesNotMatch(text(marketHost),/2000|2001/);
 m.destroy();
 // A cold page uses a fresh VM/session object and cannot reuse first-page memory.
 const cold=fixture(n),cc=cold.context;
 cc.MYINVEST_TRANSPORT_CONFIG.publicMarket=true;
 cc.MYINVEST_MARKET_SAVED_CONFIG=JSON.parse(JSON.stringify(c.MYINVEST_MARKET_SAVED_CONFIG));
 cc.window=cc;
 vm.runInContext(code('market-saved-panel-v1'),cc);
 cc.fetch=c.fetch;
 const coldRoot=new Element('section');
 const cm=cc.MYInvestMarketSavedPanelV1.mount(coldRoot,'home');
 await flush();assert.equal((await inFlight).status,200);await flush();
 assert.equal(cc.MYInvestMarketSavedPanelV1.priorIndexForDisplay('^KS11').price,expectedRows.get(snapshotKey(targets[0])));
 assert.equal(cc.MYInvestMarketSavedPanelV1.priorIndexForDisplay('^KQ11').price,expectedRows.get(snapshotKey(targets[1])));
 assert.deepEqual(calls,['marketSavedV1','marketSavedV1']);
 assert.deepEqual(keys.toSorted(),[...targets,...targets].map(snapshotKey).toSorted());
 assert.deepEqual(auth,['sessionInfo','sessionInfo','sessionInfo','sessionInfo']);
 assert.equal(writeKeys.length,2,'page reads do not mutate the stored rows');
 cm.destroy();
});

test('cold authenticated KRX read yields only a latest completed day proof on preopen or holidays',async()=>{
 for(const [wall,day,valid] of [
  ['2026-12-07T08:39:00+09:00','2026-12-04',true],
  ['2026-12-05T12:00:00+09:00','2026-12-03',false],
  ['2026-12-12T12:00:00+09:00','2026-12-10',false], // Dec 11 completed but not yet published
  ['2026-12-25T12:00:00+09:00','2026-12-23',false],
  ['2026-12-07T16:00:00+09:00','2026-12-04',false]
 ]){
  const f=fixture(Date.parse(wall)),panel=f.context.MyInvestKrxSavedClosePanel;
  const h=f.open('home');let done=false;const doneRead=panel.pendingFinalRead().then(()=>{done=true;});
  await flush();
  if(!f.requests.length){assert.equal(day,'');assert.equal(panel.finalReuseProof('^KS11'),null);h.close();continue;}
  assert.equal(f.requests.length,1);
  assert.equal(f.requests[0].body.tradingDay,day);
  assert.equal(done,!valid);
  assert.equal(panel.finalReuseProof('^KS11'),null);
  const row=await f.response(['stored','missing']).json();
  Object.assign(row.items[0],{integrityVerified:true,sourceContentHash:'f'.repeat(64),displayUntil:f.context.Date.now()+15000});row.items[0].tradingDay=day;row.items[0].closeAt=Date.parse(day+'T15:30:00+09:00');
  f.requests[0].resolve(Response.json(row));await doneRead;await flush();
  assert.equal(!!panel.finalReuseProof('^KS11'),valid,wall);
  assert.equal(panel.finalReuseProof('^KQ11'),null);
  f.rotate();assert.equal(panel.finalReuseProof('^KS11'),null);
  h.close();
 }
});

test('legacy close without integrity proof remains display-only; lease recheck admits only the new verified revision',async()=>{
 const f=fixture(Date.parse('2026-12-07T08:39:00+09:00')),api=f.context.MyInvestKrxSavedClosePanel;
 const h=f.open('home');await flush();f.requests[0].resolve(f.response());await flush();
 assert.match(h.text,/1,234\.5/);
 assert.equal(api.finalReuseProof('^KS11'),null);
 f.advance(60001);h.close.refresh();await flush();
 assert.equal(f.count,2);
 const updated=await f.response().json();
 Object.assign(updated.items[0],{revision:2,integrityVerified:true,sourceContentHash:'f'.repeat(64),displayUntil:f.context.Date.now()+1234,closeValue:'1235.50'});
 f.requests[1].resolve(Response.json(updated));await flush();
 assert.equal(api.finalReuseProof('^KS11').revision,2);
 assert.match(h.text,/1,235\.5/);
 assert.equal(api.finalReuseProof('^KS11').until,f.context.Date.now()+1234);
 f.advance(1234);h.close.refresh();
 assert.equal(api.finalReuseProof('^KS11'),null);
 assert.equal(api.latestDatedCloseForDisplay('^KS11'),null);
 h.close();
});

test('partial close lease cannot exceed server rights and a response expiring in transit cannot display',async()=>{
 for(const delayed of [false,true]){
  const f=fixture(Date.parse('2026-12-07T08:39:00+09:00')),api=f.context.MyInvestKrxSavedClosePanel;
  const h=f.open('home');await flush();
  const body=await f.response(['stored','missing']).json();
  const deadline=f.context.Date.now()+1200;
  Object.assign(body.items[0],{integrityVerified:true,sourceContentHash:'a'.repeat(64),displayUntil:deadline});
  if(delayed)f.advance(1200);
  f.requests[0].resolve(Response.json(body));await flush();
  if(delayed){
   assert.equal(api.finalReuseProof('^KS11'),null);
   assert.doesNotMatch(h.text,/1,234\.5/);
  }else{
   assert.equal(api.finalReuseProof('^KS11').until,deadline);
   f.advance(1200);
   for(const timer of f.timers.values())if(timer.ms===1200)timer.f();
   assert.doesNotMatch(h.text,/1,234\.5/);
   assert.equal(api.finalReuseProof('^KS11'),null);
  }
  h.close();
 }
});

test('permission expiry is per index and repaints cards even while a historical date is selected',async()=>{
 const f=fixture(Date.parse('2026-12-07T08:39:00+09:00')),api=f.context.MyInvestKrxSavedClosePanel;
 const events=[];const h=f.open('home');
 f.context.addEventListener('myinvest:krx-close-reference',()=>events.push([
  api.latestDatedCloseForDisplay('^KS11')?.price??null,api.latestDatedCloseForDisplay('^KQ11')?.price??null]));
 await flush();
 const body=await f.response().json(),n=f.context.Date.now();
 for(const [i,item] of body.items.entries())Object.assign(item,{integrityVerified:true,sourceContentHash:'a'.repeat(64),displayUntil:n+(i===0?1234:80000)});
 f.requests[0].resolve(Response.json(body));await flush();
 assert.equal(api.finalReuseProof('^KS11').until,n+1234);
 assert.equal(api.finalReuseProof('^KQ11').until,n+60000);
 assert.deepEqual(events.at(-1),[1234.5,678.9]);
 const date=h.panel.children[1].children[0];
 date.value='2026-12-03';date.dispatchEvent(new Event('change'));
 f.advance(1234);
 for(const timer of [...f.timers.values()])if(timer.ms===1234)timer.f();
 await flush();
 assert.deepEqual(events.at(-1),[null,678.9]);
 assert.equal(api.finalReuseProof('^KS11'),null);
 assert.equal(api.finalReuseProof('^KQ11').until,n+60000);
 assert.equal(f.count,1,'permission expiry must not make a new call');
 f.logout();h.close();
});

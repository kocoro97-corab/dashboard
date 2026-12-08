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
function fixture(){
 const wall=Date.parse('2026-12-07T08:39:00+09:00');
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
  return {close,button:panel.children[2],get value(){return panel.children[1].children[0].value},get text(){return text(panel.children[3])}};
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
 f.requests[1].resolve(f.response(['missing','missing']));await flush();assert.match(h.text,/저장자료 없음/);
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
 assert.deepEqual(e.items,[{indexId:'^KS11',status:'stored',revision:1},{indexId:'^KQ11',status:'missing',revision:null}]);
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

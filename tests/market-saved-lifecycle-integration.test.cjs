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

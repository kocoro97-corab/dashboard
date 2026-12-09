'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {webcrypto,createHash}=require('node:crypto');
function setup(now=Date.parse('2026-12-04T01:00:00Z')){
 class Element{constructor(){this.children=[];this.textContent='';this.ownerDocument=doc}append(...n){this.children.push(...n)}replaceChildren(...n){this.children=n}setAttribute(){}addEventListener(){}}
 const doc={createElement:()=>new Element()},timers=new Map(),listeners={};let timer=0,token='a'.repeat(64),calls=0,deny=false,wrongHash=false,reportDate='2026-12-04';
 const text='Synthetic 원문\n',hash=createHash('sha256').update(text).digest('hex');
 class Clock extends Date{static now(){return now}}
 const root={Date:Clock,Intl,TextEncoder,Uint8Array,AbortController,crypto:webcrypto,document:doc,performance:{now:()=>now},LS:()=>token,sessionLeftMs:()=>3600000,
 setTimeout:(f,ms)=>{timers.set(++timer,{f,ms,due:now+ms});return timer},clearTimeout:id=>timers.delete(id),addEventListener:(name,f)=>{listeners[name]=f},
 MYINVEST_TRANSPORT_CONFIG:{mode:'relay',devSession:true,privateBriefings:true},MYInvestPrivateBriefingViewer:{render:()=>new Element()},
 DashboardTransport:{isRelay:()=>true,post:async()=>{calls++;return {ok:true,json:async()=>deny?{success:false,code:'PRIVATE_BRIEFING_FORBIDDEN'}:{success:true,schemaVersion:1,private:true,cacheable:false,dates:[reportDate],report:{date:reportDate,content:text,contentSha256:wrongHash?'0'.repeat(64):hash,savedAt:now-1000,origin:'scheduled-task-archive-unverified',format:'verbatim-text'}}}}}};
 vm.runInNewContext(fs.readFileSync('js/private-original-briefing.js','utf8'),root);
 const api=root.MYInvestPrivateOriginalBriefing;
 function tick(ms){
  const end=now+ms;
  for(let bound=0;bound<30;bound++){
   const next=[...timers].sort((a,b)=>a[1].due-b[1].due)[0];
   if(!next||next[1].due>end){now=end;return;}
   const [id,job]=next;timers.delete(id);now=Math.max(now,job.due);job.f();
  }
  throw Error('UNEXPECTED_TIMER_LOOP');
 }
 return {root,api,mount:()=>api.mount(new Element()),calls:()=>calls,advance:ms=>{now+=ms},tick,token:x=>{token=x},deny:()=>{deny=true},badHash:()=>{wrongHash=true},publish:date=>{reportDate=date},fire:(name,event={})=>listeners[name]?.(event),timers};
}
test('route remounts and selected date share the verified original; explicit refresh fetches',async()=>{
 const f=setup();let panel=f.mount();await panel.refreshIfNeeded();assert.equal(f.calls(),1);panel.destroy();panel=f.mount();assert.equal((await panel.refreshIfNeeded()).reused,true);await panel.refreshIfNeeded('2026-12-04');assert.equal(f.calls(),1);await panel.refresh();assert.equal(f.calls(),2);f.api.clearSessionCache();assert.equal(f.timers.size,0);
});
test('reuse expires in five minutes; local display expiry never requests an original',async()=>{
 const f=setup(),p=f.mount();await p.refreshIfNeeded();
 f.tick(299999);assert.equal((await p.refreshIfNeeded()).reused,true);
 f.tick(1);assert.equal(f.calls(),1,'freshness timer must not perform a request');
 assert.equal((await p.refreshIfNeeded()).reused,undefined);assert.equal(f.calls(),2);
 f.tick(3600000);assert.equal(f.calls(),2,'display expiry must not perform a request');
 assert.equal(p.status().ready,false);assert.equal(f.timers.size,0);
 await p.refresh();assert.equal(f.calls(),3);f.api.clearSessionCache();
});
test('07:00 KST refreshes the latest alias on use without polling or losing the dated original',async()=>{
 const f=setup(Date.parse('2026-12-04T21:59:59Z')),p=f.mount();
 await p.refreshIfNeeded();assert.equal(f.calls(),1);
 f.tick(1000);f.publish('2026-12-05');
 assert.equal(f.calls(),1);
 assert.equal((await p.refreshIfNeeded('2026-12-04')).reused,true);assert.equal(f.calls(),1);
 assert.equal((await p.refreshIfNeeded()).code,'OK');assert.equal(f.calls(),2);
 assert.equal((await p.refreshIfNeeded()).reused,true);assert.equal(f.calls(),2);
 f.tick(300000);assert.equal(f.calls(),2,'display freshness must not poll at publication');
 f.api.clearSessionCache();assert.equal(f.timers.size,0);
});
test('token, endpoint configuration and transport changes never reuse prior originals',async()=>{
 const f=setup(),p=f.mount();await p.refreshIfNeeded();f.token('b'.repeat(64));await p.refreshIfNeeded();assert.equal(f.calls(),2);f.root.MYINVEST_TRANSPORT_CONFIG={...f.root.MYINVEST_TRANSPORT_CONFIG};await p.refreshIfNeeded();assert.equal(f.calls(),3);f.root.DashboardTransport={...f.root.DashboardTransport};await p.refreshIfNeeded();assert.equal(f.calls(),4);f.root.MYINVEST_TRANSPORT_CONFIG.endpoint='synthetic-other';await p.refreshIfNeeded();assert.equal(f.calls(),5);f.api.clearSessionCache();
});
test('logout signal and pagehide discard originals while verified same-session pulse retains them',async()=>{
 const f=setup(),p=f.mount();await p.refreshIfNeeded();f.root.DevelopmentSession={getStatus:()=>({state:'VERIFIED'})};f.fire('myinvest:development-session');assert.equal((await p.refreshIfNeeded()).reused,true);f.fire('storage',{key:'unrelated-preference'});assert.equal((await p.refreshIfNeeded()).reused,true);f.root.DevelopmentSession={getStatus:()=>({state:'RETRYING'})};f.fire('myinvest:development-session');assert.equal((await p.refreshIfNeeded()).reused,true);f.root.DevelopmentSession={getStatus:()=>({state:'SIGNED_OUT'})};f.fire('myinvest:development-session');await p.refreshIfNeeded();assert.equal(f.calls(),2);f.fire('pagehide');await p.refreshIfNeeded();assert.equal(f.calls(),3);f.api.clearSessionCache();
});
test('permission denial and invalid hash are never cached or replaced by a prior success',async()=>{
 const f=setup(),p=f.mount();await p.refreshIfNeeded();f.deny();assert.equal((await p.refresh()).code,'PRIVATE_BRIEFING_FORBIDDEN');assert.equal((await p.refreshIfNeeded()).ok,false);assert.equal(f.calls(),3);assert.equal(p.status().ready,false);f.api.clearSessionCache();
 const g=setup(),q=g.mount();g.badHash();await q.refreshIfNeeded();await q.refreshIfNeeded();assert.equal(g.calls(),2);assert.equal(q.status().ready,false);g.api.clearSessionCache();
});

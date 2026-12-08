const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const code=require('node:fs').readFileSync('js/krx-saved-close-panel.js','utf8');
const events=()=>({hooks:new Map(),addEventListener(e,f){if(!this.hooks.has(e))this.hooks.set(e,new Set());this.hooks.get(e).add(f)},removeEventListener(e,f){this.hooks.get(e)?.delete(f)},emit(e){for(const f of this.hooks.get(e)??[])f()}});
function el(tag){return {...events(),tag,isConnected:true,_text:'',get textContent(){return this._text+this.children.map(x=>x.textContent).join('')},set textContent(v){this._text=v;this.children=[]},children:[],setAttribute(){},append(...v){this.children.push(...v)},replaceChildren(...v){this._text='';this.children=v},remove(){this.isConnected=false}}}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup({missing=false,defer=false}={}){
 let at=Date.parse('2026-12-07T21:30:00+09:00'),status='VERIFYING',session='a'.repeat(64),resolve;
 const calls=[],document=Object.assign(events(),{createElement:el,hidden:false,visibilityState:'visible'});
 class Clock extends Date{static now(){return at}}
 const base=events();
 const scope={...base,document,Date:Clock,AbortController,setTimeout,clearTimeout,
  location:{origin:'https://kocoro97-corab.github.io',pathname:'/dashboard-v2-dev/',hash:'#/home',search:''},
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',devSession:true,persistentRelay:true,endpoint:'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'},
  DevelopmentSession:{getStatus:()=>({state:status})},LS:()=>session,
  MYInvestKrCompletedSessionCalendarV1:{lastOfficialPublication:({now})=>({tradingDay:now>=Date.parse('2026-12-08T08:00:00+09:00')?'2026-12-07':'2026-12-04'})},
  DashboardTransport:{async post(payload,options){calls.push({payload,options});if(defer)await new Promise(r=>resolve=r);
   return {ok:true,json:async()=>({success:true,items:payload.indexIds.map((indexId,i)=>missing?{indexId,status:'missing'}:{indexId,status:'stored',market:'KR',tradingDay:payload.tradingDay,session:'REGULAR_CLOSE',provider:'KRX',unit:'INDEX_POINTS',revision:1,closeAt:Date.parse(payload.tradingDay+'T15:30:00+09:00'),closeValue:i?'711.39':'5241.55'})})};
  }}
 };
 vm.runInNewContext(code,scope);
 return {calls,scope,finish:()=>resolve(),verify(){status='VERIFIED';scope.emit('myinvest:development-session')},setTime(s){at=Date.parse(s);scope.emit('focus')},
 logout(){session=null;status='EXPIRED';scope.emit('myinvest:development-session')},
 mount(){const container=el('main'),close=scope.MyInvestKrxSavedClosePanel.mount(container),[panel]=container.children;return {panel,close,input:panel.children[1].children[0],read:panel.children[2],output:panel.children[3]}}};
}
test('verified session automatically shows current published close and reuses it across menus',async()=>{
 const f=setup();const home=f.mount();await tick();assert.equal(f.calls.length,0);
 f.verify();await tick();assert.equal(f.calls.length,1);assert.equal(f.calls[0].payload.tradingDay,'2026-12-04');assert.equal(home.panel.open,true);
 assert.match(home.output.children[0].textContent,/5,241.55.*KRX 마감/);
 home.close();f.scope.location.hash='#/market';const market=f.mount();await tick();assert.equal(f.calls.length,1);assert.match(market.output.children[1].textContent,/711.39/);market.close();
});
test('one missing response does not cause background retries; manual lookup remains available',async()=>{
 const f=setup({missing:true});f.verify();let v=f.mount();await tick();assert.equal(f.calls.length,1);v.close();v=f.mount();await tick();assert.equal(f.calls.length,1);v.read.emit('click');await tick();assert.equal(f.calls.length,2);v.close();
});
test('new publication triggers one automatic lookup; explicit historical date remains selected',async()=>{
 const f=setup();f.verify();const v=f.mount();await tick();
 f.setTime('2026-12-08T08:00:00+09:00');await tick();assert.equal(f.calls.length,2);assert.equal(f.calls[1].payload.tradingDay,'2026-12-07');
 v.input.value='2026-12-03';v.input.emit('change');f.scope.emit('focus');await tick();assert.equal(f.calls.length,2);assert.equal(v.input.value,'2026-12-03');v.close();
});
test('late automatic reply after logout is discarded',async()=>{
 const f=setup({defer:true});f.verify();const v=f.mount();await tick();assert.equal(f.calls.length,1);f.logout();f.finish();await tick();
 assert.equal(f.calls[0].options.signal.aborted,true);assert.equal(f.scope.MyInvestKrxSavedClosePanel.evidence(),null);v.close();
});
test('reentry after completed cache TTL should display recent official close',async()=>{
 const f=setup();f.verify();let v=f.mount();await tick();assert.equal(f.calls.length,1);v.close();
 f.setTime('2026-12-07T21:32:00+09:00');v=f.mount();await tick();try{assert.match(v.output.children[0]?.textContent||'',/5,241.55/)}finally{v.close()}
});
test('return from hidden tab should restore valid official display',async()=>{
 const f=setup();f.verify();const v=f.mount();await tick();f.scope.document.hidden=true;f.scope.document.visibilityState='hidden';f.scope.document.emit('visibilitychange');
 f.scope.document.hidden=false;f.scope.document.visibilityState='visible';f.scope.document.emit('visibilitychange');await tick();try{assert.match(v.output.children[0]?.textContent||'',/5,241.55/)}finally{v.close()}
});
test('return to latest after manually selecting historical date should restore display',async()=>{
 const f=setup();f.verify();const v=f.mount();await tick();v.input.value='2026-12-03';v.input.emit('change');v.panel.children[4].emit('click');await tick();try{assert.match(v.output.children[0]?.textContent||'',/5,241.55/)}finally{v.close()}
});

test('official index card keeps its dated close after the recheck lease, not after trading day rollover',async()=>{
 const f=setup();f.verify();let v=f.mount();await tick();v.close();
 const price=()=>f.scope.MyInvestKrxSavedClosePanel.latestDatedCloseForDisplay('^KS11');
 f.setTime('2026-12-07T21:32:00+09:00');assert.equal(price().tradingDay,'2026-12-04');assert.equal(f.calls.length,1);
 f.setTime('2026-12-08T08:00:00+09:00');assert.equal(price(),null);
 v=f.mount();await tick();assert.equal(f.calls.length,2);assert.equal(price().tradingDay,'2026-12-07');
 f.logout();assert.equal(price(),null);v.close();
});
test('official index card is cleared on tab concealment and waits for authenticated read',async()=>{
 const f=setup();f.verify();const v=f.mount();await tick();
 const price=()=>f.scope.MyInvestKrxSavedClosePanel.latestDatedCloseForDisplay('^KS11');
 assert.ok(price());f.scope.document.hidden=true;f.scope.document.emit('visibilitychange');assert.equal(price(),null);
 f.scope.document.hidden=false;f.scope.document.emit('visibilitychange');assert.equal(price(),null);
 await tick();assert.equal(price().tradingDay,'2026-12-04');v.close();
});

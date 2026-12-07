const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const code=require('node:fs').readFileSync('js/krx-saved-close-panel.js','utf8');
const events=()=>({hooks:new Map(),addEventListener(e,f){if(!this.hooks.has(e))this.hooks.set(e,new Set());this.hooks.get(e).add(f)},removeEventListener(e,f){this.hooks.get(e)?.delete(f)},emit(e){for(const f of this.hooks.get(e)??[])f()}});
function el(tag){return {...events(),tag,isConnected:true,textContent:'',children:[],setAttribute(){},append(...v){this.children.push(...v)},replaceChildren(...v){this.children=v},remove(){this.isConnected=false}}}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup({missing=false,defer=false,failures=[]}={}){
 let at=Date.parse('2026-12-07T21:30:00+09:00'),status='VERIFYING',session='a'.repeat(64),resolve;
 const calls=[],document=Object.assign(events(),{createElement:el,hidden:false,visibilityState:'visible'});
 class Clock extends Date{static now(){return at}}
 const base=events();
 const scope={...base,document,Date:Clock,AbortController,setTimeout,clearTimeout,
  location:{origin:'https://kocoro97-corab.github.io',pathname:'/dashboard-v2-dev/',hash:'#/home',search:''},
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',devSession:true,persistentRelay:true,endpoint:'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'},
  DevelopmentSession:{getStatus:()=>({state:status})},LS:()=>session,
  MYInvestKrCompletedSessionCalendarV1:{lastOfficialPublication:({now})=>({tradingDay:now>=Date.parse('2026-12-08T08:00:00+09:00')?'2026-12-07':'2026-12-04'})},
  DashboardTransport:{async post(payload,options){calls.push({payload,options});const trouble=failures[calls.length-1];if(trouble==='failed')throw Error('fixture failed');if(defer)await new Promise(r=>resolve=r);
   return {ok:true,json:async()=>({success:true,items:payload.indexIds.map((indexId,i)=>missing||trouble==='missing'||trouble==='partial'&&i===1?{indexId,status:'missing'}:{indexId,status:'stored',market:'KR',tradingDay:payload.tradingDay,session:'REGULAR_CLOSE',provider:'KRX',unit:'INDEX_POINTS',revision:1,closeAt:Date.parse(payload.tradingDay+'T15:30:00+09:00'),closeValue:i?'711.39':'5241.55'})})};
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

test('missing storage is rechecked after a bounded delay, then successful data is reused',async()=>{
 const f=setup({failures:['missing']});f.verify();let v=f.mount();await tick();assert.equal(f.calls.length,1);v.close();
 f.setTime('2026-12-07T21:30:59+09:00');v=f.mount();await tick();assert.equal(f.calls.length,1);v.close();
 f.setTime('2026-12-07T21:31:00+09:00');v=f.mount();await tick();assert.equal(f.calls.length,2);
 assert.match(v.output.children[0].textContent,/5,241.55/);
 f.scope.emit('focus');await tick();assert.equal(f.calls.length,2);v.close();
});
test('failed lookup is retried on return, not immediately, and stops at three automatic failures',async()=>{
 const f=setup({failures:['failed','failed','failed']});f.verify();const v=f.mount();await tick();
 const move=s=>{f.scope.document.hidden=true;f.scope.document.visibilityState='hidden';f.scope.document.emit('visibilitychange');
 f.setTime(s);f.scope.document.hidden=false;f.scope.document.visibilityState='visible';f.scope.document.emit('visibilitychange')};
 move('2026-12-07T21:31:59+09:00');await tick();assert.equal(f.calls.length,1);
 move('2026-12-07T21:32:00+09:00');await tick();assert.equal(f.calls.length,2);
 move('2026-12-07T21:34:00+09:00');await tick();assert.equal(f.calls.length,3);
 move('2026-12-07T22:00:00+09:00');await tick();assert.equal(f.calls.length,3);
 v.read.emit('click');await tick();assert.equal(f.calls.length,4);v.close();
});
test('partial success preserves available data while applying missing-row retry limits',async()=>{
 const f=setup({failures:['partial']});f.verify();let v=f.mount();await tick();
 assert.match(v.output.children[0].textContent,/5,241.55/);v.close();
 f.setTime('2026-12-07T21:30:48+09:00');v=f.mount();await tick();assert.equal(f.calls.length,1);v.close();
 f.setTime('2026-12-07T21:31:00+09:00');v=f.mount();await tick();assert.equal(f.calls.length,2);v.close();
});

test('native cards may read only the latest same-session KRX snapshot, without starting any requests',async()=>{
 const f=setup();let v=f.mount();
 const api=f.scope.MyInvestKrxSavedClosePanel;
 assert.equal(api.latestCloseForDisplay('^KS11'),null);
 f.verify();await tick();
 const value=api.latestCloseForDisplay('^KS11');
 assert.equal(value.price,5241.55);
 assert.equal(value.tradingDay,'2026-12-04');
 assert.equal(value.source,'KRX 공식 마감값');
 value.price=1;assert.equal(api.latestCloseForDisplay('^KS11').price,5241.55);
 assert.equal(api.latestCloseForDisplay('^GSPC'),null);
 assert.equal(f.calls.length,1);
 v.input.value='2026-12-03';v.input.emit('change');v.read.emit('click');await tick();
 assert.equal(f.calls.length,2);
 assert.equal(api.latestCloseForDisplay('^KS11'),null,'manual historical browse cannot change native headline');
 f.logout();assert.equal(api.latestCloseForDisplay('^KS11'),null);v.close();
});
test('native close view respects original lease and clears during hide or expiry',async()=>{
 const f=setup();f.verify();const v=f.mount();await tick();
 const api=f.scope.MyInvestKrxSavedClosePanel;
 assert.ok(api.latestCloseForDisplay('^KQ11'));
 f.setTime('2026-12-07T21:31:00+09:00');
 assert.equal(api.latestCloseForDisplay('^KQ11'),null);assert.equal(f.calls.length,1);
 v.read.emit('click');await tick();assert.ok(api.latestCloseForDisplay('^KQ11'));
 f.scope.document.hidden=true;f.scope.document.visibilityState='hidden';
 f.scope.document.emit('visibilitychange');assert.equal(api.latestCloseForDisplay('^KQ11'),null);v.close();
});

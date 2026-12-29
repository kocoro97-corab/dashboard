'use strict';const test=require('node:test'),assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto');const {createController,validate}=require('../../js/briefing-browser-v2.js');const date='2026-12-09',now=()=>Date.parse('2026-12-09T07:00:00Z'),content='시험\n원문 😀',hash=createHash('sha256').update(content).digest('hex');const regular={id:'regular:'+date,date,kind:'regular',generatedAt:null,status:'VERIFIED',savedAt:'2026-12-09T00:30:00Z',utf8Bytes:Buffer.byteLength(content),sha256:hash,partCount:1},extra={...regular,id:'12345678-1234-1234-1234-123456789abc',kind:'intraday',generatedAt:'2026-12-09T04:00:00Z',savedAt:'2026-12-09T04:05:00Z'};const response=(id=extra.id)=>({success:true,schemaVersion:2,private:true,cacheable:false,records:[extra,regular],latestId:extra.id,report:{...(id===regular.id?regular:extra),content,format:'verbatim-text',origin:'scheduled-task-archive-unverified'}});const setup=(request=async q=>response(q.id),opts={})=>{let scope='session-a';const c=createController({scope:()=>scope,request,crypto:webcrypto,TextEncoder,now,...opts});return {c,change:s=>scope=s}};
test('latest is intraday, regular selectable, explicit refresh calls origin',async()=>{let calls=0;const {c}=setup(async q=>{calls++;return response(q.id)});assert.equal((await c.refresh()).ok,true);assert.equal(c.snapshot().report.id,extra.id);assert.equal((await c.refresh(regular.id)).ok,true);assert.equal(c.snapshot().report.id,regular.id);await c.refresh();assert.equal(calls,3);});
for(const [name,mutate] of [['duplicate',r=>r.records.push(extra)],['unordered',r=>r.records.reverse()],['wrong report',r=>r.report={...r.report,...regular}],['bad SHA',r=>r.report.content='tampered'],['public response',r=>r.private=false],['cacheable response',r=>r.cacheable=true],['pending',r=>r.records[0]={...extra,status:'PENDING'}],['missing body',r=>r.report=null],['wrong schema',r=>r.schemaVersion=1]])test(name,async()=>{const {c}=setup(async()=>{const r=response();mutate(r);return r});assert.equal((await c.refresh()).ok,false);assert.equal(c.snapshot().report,null);});
test('session changed after response starts',async()=>{let resolve;const {c,change}=setup(()=>new Promise(r=>resolve=r));const p=c.refresh();change('session-b');resolve(response());assert.equal((await p).ok,false);assert.equal(c.snapshot().report,null)});
test('logout clears verified content',async()=>{const {c,change}=setup();await c.refresh();change(null);assert.equal(c.snapshot().report,null)});
test('newer selection supersedes old request',async()=>{let res;let n=0;const {c}=setup(()=>++n===1?new Promise(r=>res=r):Promise.resolve(response()));const p=c.refresh();await c.refresh();res(response());assert.equal((await p).ok,false);assert.equal(c.snapshot().report.id,extra.id)});
test('timeout bounded even if transport ignores signal',async()=>{const {c}=setup(()=>new Promise(()=>{}),{deadlineMs:10});assert.equal((await c.refresh()).ok,false);assert.equal(c.snapshot().loading,false)});
test('destroy clears data and rejects late response',async()=>{let res;const {c}=setup(()=>new Promise(r=>res=r));const p=c.refresh();c.destroy();res(response());assert.equal((await p).ok,false);assert.equal(c.snapshot().report,null)});
test('list has no body',()=>{const r=response();r.report=null;assert.equal(validate(r,'list',undefined,now()).report,null)});
const {createReader}=require('./briefing-read-adapter.cjs'),contract=require('./briefing-multi-contract.cjs');
test('end-to-end mock storage through real reader and browser digest',async()=>{const r=[date,'VERIFIED',regular.savedAt,...contract.encodeBody(content)],e=[extra.id,date,extra.kind,extra.generatedAt,'VERIFIED',extra.savedAt,...contract.encodeBody(content+' 추가')];let bodyReads=0;const reader=createReader({authorize:async()=>'session-a',readMetadata:async()=>({regularHeader:contract.REGULAR_HEADER,extraHeader:contract.EXTRA_HEADER,regular:[r.slice(0,6)],extra:[e.slice(0,9)]}),readSelected:async({kind})=>{bodyReads++;return kind==='regular'?r:e},now});const {c}=setup(q=>reader(q));assert.equal((await c.refresh()).ok,true);assert.equal(c.snapshot().report.content,content+' 추가');assert.equal((await c.refresh(regular.id)).ok,true);assert.equal(c.snapshot().report.content,content);assert.equal(bodyReads,2);});
const {createSessionCache}=require('../../js/briefing-browser-v2.js');
function cacheFixture(){let t=now(),scope='session-a',calls=0,fail=null;const clock=()=>t,cache=createSessionCache({now:clock});return {cache,advance:ms=>t+=ms,change:s=>scope=s,count:()=>calls,fail:(code='READ_FAILED')=>fail=code,make:()=>createController({scope:()=>scope,request:async q=>{calls++;if(fail)throw Object.assign(Error(fail),{code:fail});return response(q.id)},crypto:webcrypto,TextEncoder,now:clock,cache})};}
test('menu remount uses verified latest without origin read',async()=>{const f=cacheFixture(),a=f.make();await a.refresh();a.destroy();const b=f.make();assert.deepEqual(await b.refreshIfNeeded(),{ok:true,reused:true});assert.equal(f.count(),1);assert.equal(b.snapshot().report.id,extra.id)});
test('manual refresh always requests origin',async()=>{const f=cacheFixture(),a=f.make();await a.refresh();await a.refreshIfNeeded();await a.refresh();assert.equal(f.count(),2)});
const MIN=60000;
test('로그인 동안은 메뉴에 돌아오면 조회 없이 바로 보이고, 30분이 지났으면 보이는 채로 뒤에서 한 번만 확인한다',async()=>{
 const f=cacheFixture(),a=f.make();await a.refresh();a.destroy();
 f.advance(29*MIN);const b=f.make();assert.deepEqual(await b.refreshIfNeeded(),{ok:true,reused:true});assert.equal(f.count(),1);b.destroy();
 f.advance(MIN);const c=f.make(),p=c.refreshIfNeeded();
 let v=c.snapshot();assert.equal(v.report.content,content,'묻는 동안에도 보인다');assert.equal(v.loading,false,'날짜·시간 버튼을 막지 않는다');assert.equal(v.checking,true);
 assert.deepEqual(await p,{ok:true,reused:true,checked:true});assert.equal(f.count(),2);v=c.snapshot();assert.equal(v.checking,false);assert.equal(v.fresh,true);c.destroy();
 await f.make().refreshIfNeeded();assert.equal(f.count(),2,'확인한 뒤로 다시 30분');
});
test('아침 7시(KST)를 넘기면 30분이 안 됐어도 뒤에서 한 번 확인한다',async()=>{
 const f=cacheFixture();f.advance(14*60*MIN+50*MIN);const a=f.make();await a.refresh();a.destroy(); // 06:50 KST
 f.advance(9*MIN);await f.make().refreshIfNeeded();assert.equal(f.count(),1);
 f.advance(MIN);const c=f.make(),p=c.refreshIfNeeded();assert.equal(c.snapshot().report.content,content);await p;assert.equal(f.count(),2);
});
test('뒤에서 확인하다 막히면 보던 원문과 마지막 확인 시각을 두고, 10분 동안은 메뉴를 열어도 다시 묻지 않는다',async()=>{
 const f=cacheFixture(),a=f.make();await a.refresh();const at=a.snapshot().checkedAt;a.destroy();f.advance(31*MIN);f.fail('RELAY_BUSY');
 const b=f.make();assert.equal((await b.refreshIfNeeded()).retained,true);let v=b.snapshot();
 assert.equal(v.report.content,content);assert.equal(v.error,'RELAY_BUSY');assert.equal(v.checkedAt,at);assert.equal(v.fresh,false);assert.equal(f.count(),2);b.destroy();
 f.advance(9*MIN);const c=f.make();await c.refreshIfNeeded();v=c.snapshot();assert.equal(f.count(),2);assert.equal(v.report.content,content);assert.equal(v.error,'RELAY_BUSY','실패했다는 안내가 남는다');assert.equal(v.checkedAt,at);c.destroy();
 f.advance(MIN);f.fail(null);const d=f.make();await d.refreshIfNeeded();assert.equal(f.count(),3);assert.equal(d.snapshot().error,null);
});
test('답이 오기 전에 메뉴를 떠나기를 되풀이해도 1분에 한 번만 묻고, 같은 것을 동시에 두 번 묻지 않는다',async()=>{
 const f=cacheFixture(),a=f.make();await a.refresh();a.destroy();f.advance(31*MIN);
 for(let i=0;i<4;i++){const x=f.make();void x.refreshIfNeeded();x.destroy();}
 assert.equal(f.count(),2);f.advance(MIN);const y=f.make(),one=y.refreshIfNeeded(),two=y.refreshIfNeeded();await Promise.all([one,two]);assert.equal(f.count(),3);assert.equal(y.snapshot().report.content,content);
 const g=cacheFixture(),z=g.make();await Promise.all([z.refreshIfNeeded(),z.refreshIfNeeded()]);assert.equal(g.count(),1,'첫 조회도 끊고 다시 묻지 않는다');
});
test('권한이 거절되거나 원문이 바뀌면 보관본을 버린다',async()=>{
 for(const code of ['AUTH_REQUIRED','PRIVATE_BRIEFING_FORBIDDEN','PRIVATE_BRIEFING_INTEGRITY_FAILED']){
  const f=cacheFixture(),a=f.make();await a.refresh();f.cache.aside('session-a').ai={x:1};a.destroy();f.advance(31*MIN);f.fail(code);const b=f.make();
  assert.equal((await b.refreshIfNeeded()).ok,false,code);assert.equal(b.snapshot().report,null);assert.equal(f.cache.get('session-a'),null);assert.equal(f.cache.aside('session-a').ai,undefined,'AI 뉴스 보관본도 함께');}
 // 서버 목록에서 글이 바뀌거나 빠지면 그 보관본은 쓰지 않는다
 const cache=createSessionCache({now}),v={records:[extra,regular],latestId:extra.id};
 cache.commit('s',cache.begin('s'),{...v,report:{...regular,content}});cache.commit('s',cache.begin('s'),{...v,report:{...extra,content}});assert.equal(cache.get('s',regular.id).report.content,content);
 cache.commit('s',cache.begin('s'),{...v,records:[extra,{...regular,sha256:'0'.repeat(64)}],report:{...extra,content}});assert.equal(cache.get('s',regular.id),null);
 cache.commit('s',cache.begin('s'),{...v,records:[extra],report:{...extra,content}});assert.equal(cache.get('s',regular.id),null);assert.ok(cache.get('s'));
});
test('보관은 메모리에만, 원문은 12건까지',()=>{
 const src=require('node:fs').readFileSync(require.resolve('../../js/briefing-browser-v2.js'),'utf8')+require('node:fs').readFileSync(require.resolve('../../js/ai-market-brief-v1.js'),'utf8');assert.doesNotMatch(src,/localStorage|sessionStorage|indexedDB|caches\./);
 const cache=createSessionCache({now}),ids=Array.from({length:14},(_,i)=>'12345678-1234-1234-1234-1234567890'+(10+i)),records=ids.map(id=>({...extra,id}));
 for(const r of records)cache.commit('s',cache.begin('s'),{records,latestId:ids[0],report:{...r,content}});
 assert.deepEqual(ids.filter(id=>cache.get('s',id)),ids.slice(2));
});
test('logout then new mount cannot reuse cache',async()=>{const f=cacheFixture(),a=f.make();await a.refresh();a.invalidate();a.destroy();const b=f.make();await b.refreshIfNeeded();assert.equal(f.count(),2)});
test('new authorization scope requires new read',async()=>{const f=cacheFixture(),a=f.make();await a.refresh();a.destroy();f.change('session-b');await f.make().refreshIfNeeded();assert.equal(f.count(),2)});
test('지난 원문을 보다가 돌아와도 최신 원문이 바로 나오고, 읽은 원문은 다시 묻지 않는다',async()=>{const f=cacheFixture(),a=f.make();await a.refresh();await a.refresh(regular.id);a.destroy();const b=f.make();await b.refreshIfNeeded();assert.equal(f.count(),2);assert.equal(b.snapshot().report.id,extra.id);assert.equal((await b.refreshIfNeeded(regular.id)).reused,true);assert.equal(b.snapshot().report.id,regular.id);assert.equal(f.count(),2)});
test('failed manual refresh invalidates cache',async()=>{const f=cacheFixture(),a=f.make();await a.refresh();f.fail();await a.refresh();a.destroy();const b=f.make();assert.equal((await b.refreshIfNeeded()).ok,false);assert.equal(f.count(),3);assert.equal(b.snapshot().report,null)});
test('clock rollback invalidates verified cache',async()=>{const f=cacheFixture(),a=f.make();await a.refresh();a.destroy();f.advance(-1000);await f.make().refreshIfNeeded();assert.equal(f.count(),2)});
test('old in-flight response cannot replace newer shared cache entry',async()=>{let resolve;const cache=createSessionCache({now});const opts={scope:()=> 'session-a',crypto:webcrypto,TextEncoder,now,cache};const a=createController({...opts,request:()=>new Promise(r=>resolve=r)}),b=createController({...opts,request:async()=>response()});const p=a.refresh();await b.refresh();const old=response();old.report.content='old';old.report.sha256=createHash('sha256').update('old').digest('hex');old.report.utf8Bytes=3;old.records[0]={...old.records[0],sha256:old.report.sha256,utf8Bytes:3};resolve(old);await p;const c=createController({...opts,request:async()=>{throw Error('unexpected')}});assert.equal((await c.refreshIfNeeded()).reused,true);assert.equal(c.snapshot().report.content,content)});

test('same-session transient refresh retains visible verified content, auth denial clears it',async()=>{
 let mode='success';
 const {c}=setup(async()=>{if(mode==='success')return response();throw Object.assign(Error(mode),{code:mode});});
 assert.equal((await c.refresh()).ok,true);
 mode='RELAY_BUSY';const p=c.refresh();assert.equal(c.snapshot().report.content,content);await p;
 assert.equal(c.snapshot().report.content,content);
 assert.equal(c.snapshot().error,'RELAY_BUSY');
 mode='AUTH_REQUIRED';await c.refresh();
 assert.equal(c.snapshot().report,null);
});

function uiClock(){
 let at=now(),n=0;const tasks=new Map();
 return {now:()=>at,setTimer:(fn,ms)=>{const id=++n;tasks.set(id,{fn,at:at+ms});return id},clearTimer:id=>tasks.delete(id),
  shift:ms=>{at+=ms;for(const [id,x] of [...tasks])if(x.at<=at&&tasks.delete(id))x.fn();},tasks};
}
test('v2: 마지막 확인은 30분까지 최신으로 보고, 표시는 로그인이 끝날 때까지',async()=>{
 const clock=uiClock(),cache=createSessionCache({now:clock.now});let calls=0,last;const end=clock.now()+8*3600000;
 const ports={sessionLeftMs:()=>end-clock.now(),scope:()=> 'session-a',request:async q=>{calls++;return response(q.id)},crypto:webcrypto,TextEncoder,cache,...clock,onChange:s=>last=s};
 const a=createController(ports);await a.refresh();const verified=a.snapshot().lastVerifiedAt;a.destroy();
 clock.shift(240000);const b=createController(ports);assert.equal((await b.refreshIfNeeded()).reused,true);
 assert.equal(b.snapshot().lastVerifiedAt,verified);assert.equal(b.snapshot().displayUntil,end);
 clock.shift(1560000);assert.equal(last.fresh,false);assert.equal(last.displayed,true);
 clock.shift(3660000);assert.equal(last.report.content,content);assert.equal(last.error,null);assert.equal(calls,1,'시간이 지났다고 저절로 묻지 않는다');
 assert.equal((await b.refresh(regular.id)).ok,true);assert.equal(last.report.id,regular.id);
 assert.equal(last.lastVerifiedAt,clock.now());assert.equal(last.displayUntil,end);
 clock.shift(end-clock.now());assert.equal(last.report,null);assert.equal(last.error,'SESSION_CHANGED');assert.equal(cache.get('session-a'),null,'로그인이 끝나면 보관본도 지운다');
 b.destroy();
});
test('v2: 켜 둔 화면의 재확인이 한 번 잠깐 실패해도 10분 뒤 다시 확인하고, 성공하면 30분 간격으로 돌아간다',async()=>{
 const clock=uiClock(),cache=createSessionCache({now:clock.now}),asked=[],start=clock.now();let fail=false,last,seen=true;
 const c=createController({scope:()=>'session-a',request:async q=>{asked.push((clock.now()-start)/60000);if(fail)throw Object.assign(Error('x'),{code:'RELAY_BUSY'});return response(q.id)},crypto:webcrypto,TextEncoder,cache,...clock,onChange:s=>last=s,onStale:()=>{if(seen)void c.recheck()}});
 await c.refresh();const wait=async(n,step=5)=>{for(let i=0;i<n;i+=step){clock.shift(step*60000);while(last.checking||last.loading)await new Promise(r=>setImmediate(r))}};
 fail=true;await wait(30);assert.deepEqual(asked,[0,30]);assert.equal(last.error,'RELAY_BUSY');assert.equal(last.report.content,content);
 await wait(10);assert.deepEqual(asked,[0,30,40],'10분 쉬고 다시');fail=false;await wait(10);assert.deepEqual(asked,[0,30,40,50]);assert.equal(last.error,null);
 await wait(30);assert.deepEqual(asked,[0,30,40,50,80]);
 fail=true;await wait(30);seen=false;const n=asked.length;await wait(60);assert.equal(asked.length,n,'가려진 동안에는 묻지 않음');c.destroy?.();
});
test('v2: shorter authorization deadline clears an unattended mount',async()=>{
 const clock=uiClock(),end=clock.now()+120000;let dom;
 const {c}=setup(undefined,{...clock,sessionLeftMs:()=>end-clock.now(),onChange:s=>dom=s});
 await c.refresh();assert.equal(dom.displayUntil,end);
 clock.shift(120000);assert.equal(dom.report,null);assert.equal(dom.error,'SESSION_CHANGED');
 assert.equal(dom.lastVerifiedAt,null);
});
test('v2 exact host keeps previous verified DOM only for confirmed transient exceptions and never on invalid payload',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const el=tag=>({tag,textContent:'',children:[],append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(){},addEventListener(){},removeEventListener(){}});
 const doc={createElement:tag=>Object.assign(el(tag),{ownerDocument:doc}),addEventListener(){},removeEventListener(){}};const root=el('host');root.ownerDocument=doc;
 let posts=0,session='a'.repeat(64),left=9e9,failure=null,rendered=0,released=0,dropped=0,late=null;const events=new Map();
 const ctx=vm.createContext({
  Date:class extends Date{static now(){return now()}}, crypto:webcrypto,TextEncoder,setTimeout,clearTimeout,AbortController,addEventListener(name,fn){events.set(name,fn)},removeEventListener(name){events.delete(name)},
  LS:key=>key==='invest_is_admin'?'true':key==='invest_session_token'?session:null,sessionLeftMs:()=>left,MYINVEST_TRANSPORT_CONFIG:{privateBriefingsV2:true},MYInvestPrivateOriginalBriefing:{available:()=>true,clearSessionCache(){dropped++},releaseMemory(){released++}},
  MYInvestPrivateBriefingViewer:{render:(_d,body)=>{rendered++;return {...el('verified'),textContent:body}}},
  DashboardTransport:{post:async(payload,opts)=>{
   posts++;assert.equal(payload.action,'privateMorningBriefing');assert.equal(payload.schemaVersion,2);assert.equal(opts.waitForCooldown,false);
   if(failure==='late')return new Promise(resolve=>{late=resolve});
   if(failure==='network')throw new TypeError('canary');
   if(failure==='bad-json')return {status:200,ok:true,json:async()=>{throw new SyntaxError('canary')}};
   if(failure==='forbidden')return {status:403,ok:false,json:async()=>({code:'RELAY_BUSY'})};
   if(failure==='ambiguous')return {status:503,ok:false,json:async()=>({code:'PRIVATE_BRIEFING_READ_FAILED'})};
   return {status:200,ok:true,json:async()=>response(payload.id)};
  }}
 });
 for(const path of ['../../js/briefing-browser-v2.js','../../js/briefing-host-v2.js'])vm.runInContext(fs.readFileSync(require.resolve(path),'utf8'),ctx);
 const m=ctx.MYInvestPrivateBriefingHost.mount(root);
 const panel=()=>root.children[0].children[0];
 assert.equal((await m.refresh()).ok,true);
 failure='network';const transient=await m.refresh();assert.equal(transient.code,'RELAY_UPSTREAM_NETWORK');assert.equal(transient.retained,true);
 assert.equal(rendered,1,'visual is reused');assert.equal(panel().children.at(-1).children[0].textContent,content);
 assert.match(panel().children[4].textContent,/시장 관측 시각 미확인.*저장 기록.*최근 원문 대조.*로그인 동안만 보관/);
 for(const [name,code] of [['bad-json','INVALID_RESPONSE'],['forbidden','AUTH_REQUIRED'],['ambiguous','PRIVATE_BRIEFING_READ_FAILED']]){
  failure=null;await m.refresh();failure=name;
  assert.equal((await m.refresh()).code,code);
  assert.equal(panel().children.at(-1).children.length,0);assert.equal(panel().children[4].textContent,'');
 }
 failure=null;await m.refresh();
 failure='late';const pending=m.refresh();assert.equal(typeof late,'function');
 const priorDropped=dropped;events.get('pagehide')();
 assert.equal(released,1);assert.equal(dropped,priorDropped);
 assert.equal(panel().children.at(-1).children.length,0);assert.equal(panel().children[4].textContent,'');
 late({status:200,ok:true,json:async()=>response()});await pending;
 assert.equal(panel().children.at(-1).children.length,0);
 failure=null;assert.equal((await m.refreshIfNeeded()).ok,true);
 assert.equal(panel().children.at(-1).children[0].textContent,content);
 m.destroy();
 // 다시 열기는 조회 0번, 로그아웃·다른 로그인·주인 아님이면 보관본을 쓰지 않는다
 const open=async()=>{const n=posts,x=ctx.MYInvestPrivateBriefingHost.mount(root),r=await x.refreshIfNeeded(),t=panel()?.children.at(-1)?.children[0]?.textContent;x.destroy();return [posts-n,r?.ok,t]};
 assert.deepEqual(await open(),[0,true,content]);
 events.get('storage')({key:'invest_session_token'});assert.deepEqual(await open(),[1,true,content]);assert.deepEqual(await open(),[0,true,content]);
 ctx.DevelopmentSession={getStatus:()=>({state:'SIGNED_OUT'})};events.get('myinvest:development-session')();assert.deepEqual(await open(),[1,true,content]);
 session='b'.repeat(64);assert.deepEqual(await open(),[1,true,content]);assert.deepEqual(await open(),[0,true,content]);
 left=0;assert.deepEqual((await open()).slice(0,2),[0,false]);left=9e9;assert.deepEqual(await open(),[1,true,content],'로그인이 끝났던 적이 있으면 새로 묻는다');
});

test('AI 생성 덧붙임: 버튼은 날짜·시간 줄에, 요약은 원문 자리에 글자로, 날짜·시간·새로고침을 누르면 원문으로 돌아간다',async()=>{
 const {mount}=require('../../js/briefing-browser-v2.js');
 const el=tag=>({tag,textContent:'',children:[],hidden:false,disabled:false,listeners:{},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(){},addEventListener(t,f){this.listeners[t]=f},removeEventListener(){}});
 const doc={createElement:tag=>Object.assign(el(tag),{ownerDocument:doc}),addEventListener(){},removeEventListener(){},head:null};const host=el('host');host.ownerDocument=doc;
 let slots=null,destroyed=0,rendered=0;
 const m=mount(host,{scope:()=>'session-a',request:async q=>response(q.id),crypto:webcrypto,TextEncoder,now},{renderOriginal:(_d,body)=>{rendered++;return Object.assign(el('verified'),{textContent:body})},
  addon:s=>{slots=s;s.bar.append(Object.assign(el('button'),{textContent:'AI 생성'}));return {destroy(){destroyed++}}}});
 await m.refresh();
 const panel=host.children[0],[title,row,under,status,meta,body]=panel.children,[refresh,list]=row.children;
 const bar=list.children[0];assert.equal(bar.children.at(-1).textContent,'AI 생성','날짜·시간 버튼 다음');assert.equal(under,slots.under,'안내는 버튼 줄 아래 따로 있는 줄');assert.equal(row.children.length,2);assert.equal(refresh.textContent,'↻ 최신');
 assert.equal(body.children[0].textContent,content);assert.equal(rendered,1);
 slots.show({meta:'AI 요약(Gemini) · 생성 12/9 16:00',text:'지금 장 한 줄\n<b>x</b>',label:'AI 16:00'});
 assert.equal(body.children[0].textContent,'지금 장 한 줄\n<b>x</b>','글자 그대로');assert.equal(meta.textContent,'AI 요약(Gemini) · 생성 12/9 16:00');
 assert.match(status.textContent,/AI 요약 표시 중/);assert.match(bar.children[1].children[0].textContent,/AI 16:00/);
 await m.observeTime?.();assert.equal(body.children[0].textContent,'지금 장 한 줄\n<b>x</b>','저절로 원문으로 바뀌지 않는다');
 refresh.listeners.click();await new Promise(r=>setTimeout(r,0));await new Promise(r=>setTimeout(r,0));
 assert.equal(body.children[0].textContent,content,'새로고침이면 원문으로');assert.equal(rendered,2);assert.doesNotMatch(status.textContent,/AI 요약 표시 중/);
 m.destroy();assert.equal(destroyed,1);
});

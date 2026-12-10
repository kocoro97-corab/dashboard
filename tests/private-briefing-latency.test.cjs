'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const original=fs.readFileSync('js/private-original-briefing.js','utf8'),transport=fs.readFileSync('js/transport.js','utf8');
const token='a'.repeat(64),day='2026-11-26',day2='2026-11-25';
const receipt=(date=day,text='SYNTHETIC 원문')=>({success:true,schemaVersion:1,private:true,cacheable:false,dates:[day,day2],report:{date,content:text,contentSha256:crypto.createHash('sha256').update(text).digest('hex'),origin:'scheduled-task-archive-unverified',format:'verbatim-text',savedAt:Date.parse('2026-11-26T00:00:00Z')}});
function viewFixture(){
 let session=token,now=0,serial=0,wall=Date.parse('2026-12-01T00:00:00Z');const timers=new Map(),calls=[];
 const d={createElement:tag=>({tag,children:[],attrs:{},textContent:'',append(...n){this.children.push(...n)},replaceChildren(...n){this.children=n},setAttribute(k,v){this.attrs[k]=v},addEventListener(){}})};
 const host=d.createElement('div');host.ownerDocument=d;
 const ctx=vm.createContext({Date:class extends Date{static now(){return wall}},Intl,TextEncoder,AbortController,crypto:crypto.webcrypto,performance:{now:()=>now},LS:()=>session,
 MYINVEST_TRANSPORT_CONFIG:{mode:'relay',devSession:true,privateBriefings:true},DashboardTransport:{isRelay:()=>true,post:(input,options)=>new Promise((resolve,reject)=>calls.push({input,options,resolve,reject}))},
 MYInvestPrivateBriefingViewer:{render:(_d,text)=>({textContent:text})},setTimeout:(fn,ms)=>{timers.set(++serial,{fn,at:now+ms});return serial},clearTimeout:id=>timers.delete(id)});
 vm.runInContext(original,ctx);const view=ctx.MYInvestPrivateOriginalBriefing.mount(host);
 const find=(className,n=host)=>n.className===className||n.tag===className?n:n.children?.map(c=>find(className,c)).find(Boolean);
 const tick=ms=>{now+=ms;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn()}};
 const reply=(call,value)=>call.resolve({ok:true,json:async()=>value});
 return {view,host,calls,ctx,tick,timers,reply,find,setToken:v=>session=v,setWall:v=>wall=Date.parse(v)};
}
test('same session and date share one in-flight request; successful receipt remains exact',async()=>{
 const f=viewFixture(),a=f.view.refresh(),b=f.view.refresh();assert.equal(a,b);assert.equal(f.calls.length,1);assert.equal(f.calls[0].options.waitForCooldown,false);assert.equal(f.view.status().loading,true);assert.match(f.find('mipr1-status').textContent,/25초/);f.tick(1420);f.reply(f.calls[0],receipt());assert.equal((await a).code,'OK');assert.equal(f.view.status().ready,true);assert.equal(f.view.status().latest,true);assert.equal(f.view.status().lastReadMs,1420);assert.match(f.find('mipr1-meta').textContent,/SHA-256 대조 완료/);assert.equal(f.find('mipr1-reader').children[0].textContent,receipt().report.content);assert.equal(f.timers.size,1,'display-only expiry timer does not start network');
});
test('unresolved queued/network request settles at 25 seconds and late response cannot display',async()=>{
 const f=viewFixture(),a=f.view.refresh();f.tick(24999);assert.equal(f.view.status().loading,true);f.tick(1);assert.equal((await a).code,'PRIVATE_BRIEFING_TIMEOUT');assert.equal(f.calls[0].options.signal.aborted,true);assert.equal(f.view.status().loading,false);assert.equal(f.view.status().ready,false);assert.match(f.find('mipr1-status').textContent,/25초/);f.reply(f.calls[0],receipt());await Promise.resolve();await Promise.resolve();assert.equal(f.find('mipr1-reader').hidden,true);assert.equal(f.timers.size,0);
});
test('body read has the same overall deadline',async()=>{const f=viewFixture(),a=f.view.refresh();let finish;f.calls[0].resolve({ok:true,json:()=>new Promise(r=>finish=r)});await Promise.resolve();await Promise.resolve();f.tick(25000);assert.equal((await a).code,'PRIVATE_BRIEFING_TIMEOUT');finish?.(receipt());await Promise.resolve();assert.equal(f.view.status().ready,false)});
test('changing date cancels previous consumer and suppresses stale response',async()=>{const f=viewFixture(),a=f.view.refresh(day),b=f.view.refresh(day2);assert.equal(await a,null);assert.equal(f.calls[0].options.signal.aborted,true);f.reply(f.calls[1],receipt(day2,'SECOND'));assert.equal((await b).code,'OK');f.reply(f.calls[0],receipt(day,'FIRST'));await Promise.resolve();assert.equal(f.find('mipr1-reader').children[0].textContent,'SECOND');assert.equal(f.view.status().latest,false)});
test('known relay cooldown stops without automatic retry; allowlisted error only',async()=>{const f=viewFixture(),a=f.view.refresh();f.calls[0].reject(Object.assign(Error('PRIVATE BODY'),{code:'READ_COOLDOWN'}));assert.equal((await a).code,'READ_COOLDOWN');assert.equal(f.calls.length,1);assert.match(f.find('mipr1-status').textContent,/자동 재시도하지/);assert.doesNotMatch(f.find('mipr1-status').textContent,/PRIVATE BODY/)});
test('session change while pending and destroy never reveal old private response',async()=>{const f=viewFixture(),a=f.view.refresh();f.setToken('b'.repeat(64));f.reply(f.calls[0],receipt());assert.equal((await a).code,'SESSION_CHANGED');assert.equal(f.view.status().ready,false);const b=f.view.refresh();f.view.destroy();assert.equal(await b,null);assert.equal(f.calls[1].options.signal.aborted,true);assert.equal(f.host.children.length,0);assert.equal(f.timers.size,0)});
test('hash failure remains fail-closed',async()=>{const f=viewFixture(),a=f.view.refresh(),r=receipt();r.report.contentSha256='0'.repeat(64);f.reply(f.calls[0],r);assert.equal((await a).code,'PRIVATE_BRIEFING_INTEGRITY_FAILED');assert.equal(f.find('mipr1-reader').hidden,true)});
function relayFixture(){
 const primary='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',reader='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api';let id=0;const timers=new Map(),calls=[];
 const ctx=vm.createContext({URL,Response,AbortController,Event,dispatchEvent(){},performance:{now:()=>0},location:new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/news'),AppRouter:{validHash:()=>true},LS:()=>token,MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint:primary,persistentRelay:true,devSession:true,privateBriefings:true},MYINVEST_PERSISTENT_RELAY:{endpoint:primary},MYINVEST_PRIVATE_BRIEFING_RELAY:{profile:'isolated-private-original',endpoint:reader},setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id},clearTimeout:id=>timers.delete(id),fetch:(url,options)=>new Promise(resolve=>calls.push({url,body:JSON.parse(options.body),resolve,options}))});
 vm.runInContext(transport,ctx);const api=ctx.DashboardTransport;const post=(action,options={})=>api.post({action,token,...(action==='publicFetch'?{url:'https://example.invalid'}:{})},options);const reply=(call,status=200,body={success:true})=>call.resolve(new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Retry-After':'60'}}));return {api,post,calls,reply,reader};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('visible private request receives next available lease but never exceeds shared budget',async()=>{const f=relayFixture(),a=f.post('publicFetch'),b=f.post('publicFetch'),c=f.post('publicFetch'),d=f.post('privateMorningBriefing',{waitForCooldown:false});await settle();assert.equal(f.calls.length,2);assert.equal(f.api.readState().queued,2);f.reply(f.calls[0]);await a;await settle();assert.equal(f.calls[2].url,f.reader);assert.equal(f.api.readState().active,2);f.reply(f.calls[2]);await d;await settle();assert.equal(f.calls[3].body.action,'publicFetch');f.reply(f.calls[1]);f.reply(f.calls[3]);await Promise.all([b,c]);await settle();assert.equal(f.api.readState().active,0)});
test('cancelled in-flight private lease drains before next private lease; other reads can proceed',async()=>{const f=relayFixture(),c=new AbortController(),a=f.post('privateMorningBriefing',{signal:c.signal,waitForCooldown:false});await settle();c.abort();await assert.rejects(a,{code:'READ_CANCELLED'});const b=f.post('privateMorningBriefing',{waitForCooldown:false}),p=f.post('publicFetch');await settle();assert.equal(f.calls.length,2);assert.equal(f.calls[1].body.action,'publicFetch');assert.equal(f.api.readState().queued,1);f.reply(f.calls[1]);await p;await settle();assert.equal(f.calls.length,2);assert.equal(f.api.readState().active,1);f.reply(f.calls[0]);await settle();assert.equal(f.calls[2].body.action,'privateMorningBriefing');f.reply(f.calls[2]);await b});
test('private UI honors known quota Retry-After and sends no physical request during it',async()=>{const f=relayFixture(),a=f.post('publicFetch');await settle();f.reply(f.calls[0],429,{success:false,code:'RELAY_RATE_LIMIT'});await a;await settle();const paused=f.api.readState().pausedMs;assert.ok(paused>=60000);await assert.rejects(f.post('privateMorningBriefing',{waitForCooldown:false}),{code:'READ_COOLDOWN'});assert.equal(f.calls.length,1);assert.equal(f.api.readState().pausedMs,paused)});

test('existing latest read checks after 07:00 KST and bounds misses without polling',async()=>{
 const f=viewFixture();f.setWall('2026-11-27T21:59:59Z'); // 06:59:59 KST on Nov 28, before its publish slot
 const old=receipt(day,'OLDER');
 const first=f.view.refreshIfNeeded();f.reply(f.calls[0],old);assert.equal((await first).code,'OK');
 assert.equal((await f.view.refreshIfNeeded()).reused,true);
 f.setWall('2026-11-27T22:00:00Z');
 const next=f.view.refreshIfNeeded();assert.equal(f.calls.length,2);f.reply(f.calls[1],old);await next;
 assert.equal((await f.view.refreshIfNeeded()).reused,true);
 assert.equal((await f.view.refreshIfNeeded(day)).reused,true);
 assert.equal(f.timers.size,1,'only display timing remains');
 f.setWall('2026-11-27T22:05:01Z');
 const next2=f.view.refreshIfNeeded();assert.equal(f.calls.length,3);
 const today=receipt('2026-11-28','NEW');today.dates=['2026-11-28',day,day2];
 f.reply(f.calls[2],today);assert.equal((await next2).code,'OK');
 assert.equal(f.find('mipr1-reader').children[0].textContent,'NEW');
 assert.equal((await f.view.refreshIfNeeded()).reused,true);
 assert.equal(f.calls.length,3);
});

test('latest score uses verified date rather than newest legacy option; one response supplies the dropdown',async()=>{
 const f=viewFixture(),initial=f.view.refreshIfNeeded(),r=receipt(day,'VERIFIED');
 r.dates=['2026-11-27',day,day2];r.latestVerifiedDate=day;
 f.reply(f.calls[0],r);assert.equal((await initial).ok,true);
 assert.equal(f.view.status().latest,true);
 assert.deepEqual(f.find('mipr1-controls').children[1].children.map(o=>o.value),r.dates);
 assert.match(f.find('mipr1-status').textContent,/브리핑 날짜 2026-11-26/);
 assert.equal((await f.view.refreshIfNeeded()).reused,true);assert.equal(f.calls.length,1);
});
test('latest refresh replaces a same-day body and its saved time, also on direct date reuse',async()=>{
 const f=viewFixture(),initial=f.view.refreshIfNeeded();f.reply(f.calls[0],receipt(day,'FIRST'));await initial;
 const update=f.view.refresh();const latest=receipt(day,'CORRECTED');latest.report.savedAt+=3600000;
 f.reply(f.calls[1],latest);assert.equal((await update).ok,true);
 assert.match(f.find('mipr1-meta').textContent,/10:00:00/);
 assert.equal((await f.view.refreshIfNeeded(day)).reused,true);
 assert.equal(f.find('mipr1-reader').children[0].textContent,'CORRECTED');assert.equal(f.calls.length,2);
});
test('expired historical body revalidates on selection and replaces it without a full archive scan by the client',async()=>{
 const f=viewFixture(),first=f.view.refreshIfNeeded(day2);f.reply(f.calls[0],receipt(day2,'OLD'));await first;
 f.setWall('2026-12-01T00:05:01Z');
 const next=f.view.refreshIfNeeded(day2);assert.equal(f.calls.length,2);
 assert.equal(f.calls[1].input.mode,'date');assert.equal(f.calls[1].input.date,day2);
 f.reply(f.calls[1],receipt(day2,'REVISED'));await next;
 assert.equal(f.find('mipr1-reader').children[0].textContent,'REVISED');
});
test('without a VERIFIED default keep stored legacy date selectable and do not refetch on immediate rerender',async()=>{
 const f=viewFixture(),first=f.view.refreshIfNeeded(),r=receipt();delete r.report;r.latestVerifiedDate=null;
 f.reply(f.calls[0],r);assert.equal((await first).code,'PRIVATE_BRIEFING_NOT_FOUND');
 assert.equal(f.find('mipr1-reader').hidden,true);
 assert.deepEqual(f.find('mipr1-controls').children[1].children.map(o=>o.value),['',day,day2]);
 assert.equal((await f.view.refreshIfNeeded()).reused,true);assert.equal(f.calls.length,1);
});

function setupVerified(){const f=viewFixture();const first=f.view.refreshIfNeeded();f.reply(f.calls[0],receipt(day,'VERIFIED OLD ORIGINAL'));return first.then(()=>f)}
test('latest refresh stays visible while pending, then only digest-verified original replaces the same visual nodes',async()=>{
 const f=await setupVerified(),oldNode=f.find('mipr1-reader').children[0],pre=f.find('pre'),metadata=f.find('mipr1-meta').textContent;
 const p=f.view.refresh();
 assert.equal(pre.textContent,'VERIFIED OLD ORIGINAL');assert.equal(f.find('mipr1-reader').children[0],oldNode);
 assert.match(f.find('mipr1-status').textContent,/최신 저장본 확인 중 .*기존 검증 원문 유지/);
 assert.equal(f.find('mipr1-meta').textContent,metadata.split(' · 최근 조회')[0]);assert.equal(f.view.status().latest,false);assert.equal(f.view.status().ready,false);
 f.reply(f.calls[1],receipt(day,'VERIFIED CORRECTION'));assert.equal((await p).ok,true);
 assert.notEqual(f.find('mipr1-reader').children[0],oldNode);assert.equal(pre.textContent,'VERIFIED CORRECTION');
 assert.equal(f.calls.length,2);
});
test('known relay congestion retains one same-session display without pretending a successful latest read or retrying',async()=>{
 const f=await setupVerified(),oldNode=f.find('mipr1-reader').children[0],p=f.view.refresh();
 f.calls[1].resolve({status:503,ok:false,json:async()=>({success:false,code:'RELAY_BUSY'})});
 const got=await p;assert.deepEqual([got.ok,got.code,got.retained],[false,'RELAY_BUSY',true]);
 assert.equal(f.find('mipr1-reader').children[0],oldNode);assert.equal(f.view.status().ready,false);assert.equal(f.view.status().latest,false);
 assert.match(f.find('mipr1-status').textContent,/최신 조회 지연 또는 실패.*RELAY_BUSY/);
 assert.doesNotMatch(f.find('mipr1-status').textContent,/오늘 검증 저장본 없음/);
 assert.equal(f.calls.length,2);assert.equal(f.timers.size,1);
 f.setWall('2026-12-01T01:00:00Z');f.tick(3600000);assert.equal(f.find('pre').textContent,'');assert.equal(f.timers.size,0);
});
test('latest 25 second timeout retains verified display and ignores a late newer response',async()=>{
 const f=await setupVerified(),p=f.view.refresh();
 f.tick(25000);assert.equal((await p).retained,true);assert.equal(f.calls[1].options.signal.aborted,true);
 f.reply(f.calls[1],receipt(day,'TOO LATE'));await Promise.resolve();await Promise.resolve();
 assert.equal(f.find('pre').textContent,'VERIFIED OLD ORIGINAL');assert.equal(f.calls.length,2);
});
test('auth status takes precedence over contradictory transient body; integrity and no-record replies erase private display',async()=>{
 for(const scenario of ['401','403','hash','archive-unavailable','malformed','no-verified']){
  const f=await setupVerified(),p=f.view.refresh();
  if(scenario==='401'||scenario==='403')f.calls[1].resolve({status:Number(scenario),ok:false,json:async()=>({code:'RELAY_BUSY'})});
  else if(scenario==='hash'){const r=receipt(day,'CANNOT AUTHENTICATE');r.report.contentSha256='f'.repeat(64);f.reply(f.calls[1],r)}
  else if(scenario==='archive-unavailable')f.calls[1].resolve({status:503,ok:false,json:async()=>({code:'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE'})});
  else if(scenario==='malformed')f.calls[1].resolve({status:200,ok:true,json:async()=>{throw new SyntaxError('never expose this')}});
  else f.reply(f.calls[1],{...receipt(),latestVerifiedDate:null,report:null});
  const got=await p;assert.equal(got.ok,false,scenario);assert.equal(got.retained,undefined,scenario);
  assert.equal(f.find('pre').textContent,'',scenario);assert.equal(f.find('mipr1-reader').hidden,true,scenario);
 }
});
test('historical date selection is not a retained latest action, and changed session clears a retained original',async()=>{
 const f=await setupVerified(),h=f.view.refresh(day2);assert.equal(f.find('pre').textContent,'');
 f.reply(f.calls[1],receipt(day2,'HISTORICAL'));assert.equal((await h).ok,true);
 const p=f.view.refresh();assert.equal(f.find('pre').textContent,'');
 f.setToken('b'.repeat(64));assert.equal(f.view.status().ready,false);
 assert.equal(f.find('pre').textContent,'');assert.equal(await p,null);
});
test('report day, archive time, unknown generation, and local verified observation remain distinct after transient failure',async()=>{
 const f=await setupVerified();const saved=f.find('mipr1-meta').textContent;
 assert.match(f.find('mipr1-status').textContent,/브리핑 날짜 2026-11-26/);
 assert.match(saved,/보관함 기록 시각 .*2026.*11.*26.*KST.*생성 시각 미확인.*시장 관측 시각 미확인.*이번 브라우저 원문 대조 .*2026.*12.*1.*KST/);
 f.setWall('2026-12-01T00:04:59Z');const p=f.view.refresh();
 f.calls[1].reject(new TypeError('SECRET'));
 assert.equal((await p).code,'RELAY_UPSTREAM_NETWORK');
 assert.ok(f.find('mipr1-meta').textContent.startsWith(saved));assert.doesNotMatch(f.find('mipr1-status').textContent,/SECRET/);
});

test('5m freshness and cache expire independently of display; at 66m the unattended original is gone with no fetch',async()=>{
 const f=await setupVerified(),v=f.view.status(),at=Date.parse('2026-12-01T00:00:00Z');
 assert.equal(v.lastVerifiedAt,at);assert.equal(v.displayUntil,at+3600000);assert.equal(v.fresh,true);
 f.setWall('2026-12-01T00:05:00Z');f.tick(300000);
 const stale=f.view.status();
 assert.equal(stale.fresh,false);assert.equal(stale.latest,false);assert.equal(stale.displayed,true);
 assert.equal(stale.lastVerifiedAt,at);assert.match(f.find('mipr1-status').textContent,/최신 확인 아님/);
 f.setWall('2026-12-01T01:06:00Z');f.tick(3660000);
 assert.equal(f.find('pre').textContent,'');assert.equal(f.view.status().displayUntil,null);
 assert.equal(f.view.status().lastVerifiedAt,at);assert.equal(f.calls.length,1);assert.equal(f.timers.size,0);
});
test('display retained at 59m during transient latest failure expires at old deadline, independent of request completion',async()=>{
 const f=await setupVerified(),d=f.view.status().displayUntil;
 f.setWall('2026-12-01T00:59:00Z');f.tick(3540000);
 const req=f.view.refreshIfNeeded();assert.equal(f.calls.length,2);assert.equal(f.find('pre').textContent,'VERIFIED OLD ORIGINAL');
 f.calls[1].resolve({status:503,ok:false,json:async()=>({code:'RELAY_BUSY'})});
 assert.equal((await req).retained,true);assert.equal(f.view.status().displayUntil,d);
 f.setWall('2026-12-01T01:00:00Z');f.tick(60000);
 assert.equal(f.find('pre').textContent,'');assert.equal(f.calls.length,2);
});
test('explicit successful historical read gets a new time-bounded display even after old display expiration',async()=>{
 const f=await setupVerified();f.setWall('2026-12-01T01:06:00Z');f.tick(3960000);
 assert.equal(f.find('pre').textContent,'');
 const req=f.view.refresh(day2);assert.equal(f.calls[1].input.mode,'date');
 f.reply(f.calls[1],receipt(day2,'OLD ARCHIVE, NEWLY VERIFIED'));assert.equal((await req).ok,true);
 assert.equal(f.find('pre').textContent,'OLD ARCHIVE, NEWLY VERIFIED');
 assert.equal(f.view.status().lastVerifiedAt,Date.parse('2026-12-01T01:06:00Z'));
 assert.equal(f.view.status().displayUntil,Date.parse('2026-12-01T02:06:00Z'));
 assert.equal(f.view.status().latest,false);
});
test('shorter session authorization ends unattended display before the absolute archive display cap',async()=>{
 const f=viewFixture(),until=Date.parse('2026-12-01T00:02:00Z');
 f.ctx.sessionLeftMs=()=>until-f.ctx.Date.now();
 const req=f.view.refreshIfNeeded();f.reply(f.calls[0],receipt());await req;
 assert.equal(f.view.status().displayed,true);
 f.setWall('2026-12-01T00:02:00Z');f.tick(120000);
 assert.equal(f.view.status().displayed,false);assert.equal(f.view.status().lastVerifiedAt,null);
 assert.equal(f.find('pre').textContent,'');assert.equal(f.calls.length,1);
});

test('provisional login wait is bounded, coalesced and never calls archive before verification',async()=>{
 const f=viewFixture();f.ctx.MYINVEST_SESSION_PROVISIONAL=true;f.ctx.DevelopmentSession={getStatus:()=>({state:'RETRYING'})};
 const a=f.view.refresh(),b=f.view.refresh();
 assert.equal(a,b);assert.equal(f.calls.length,0);assert.equal(f.timers.size,1);
 assert.equal(f.view.status().loading,true);assert.match(f.find('mipr1-status').textContent,/로그인 확인 대기/);
 f.tick(29999);assert.equal(f.calls.length,0);
 f.tick(1);assert.equal((await a).code,'PRIVATE_BRIEFING_SESSION_TIMEOUT');
 assert.equal(f.view.status().loading,false);assert.equal(f.timers.size,0);assert.equal(f.calls.length,0);
 assert.match(f.find('mipr1-status').textContent,/30초/);
 f.ctx.MYINVEST_SESSION_PROVISIONAL=false;const next=f.view.refresh();assert.equal(f.calls.length,1);
 f.reply(f.calls[0],receipt());assert.equal((await next).ok,true);
 f.view.destroy();
});
test('destroy cancels provisional wait without archive fetch or orphan timer',async()=>{
 const f=viewFixture();f.ctx.MYINVEST_SESSION_PROVISIONAL=true;f.ctx.DevelopmentSession={getStatus:()=>({state:'RETRYING'})};
 const a=f.view.refresh();f.view.destroy();
 assert.equal(await a,null);assert.equal(f.timers.size,0);assert.equal(f.calls.length,0);
});
test('changed session during provisional wait cannot initiate archive request',async()=>{
 const f=viewFixture();f.ctx.MYINVEST_SESSION_PROVISIONAL=true;f.ctx.DevelopmentSession={getStatus:()=>({state:'RETRYING'})};
 const a=f.view.refresh();f.setToken('b'.repeat(64));f.tick(30000);
 assert.equal((await a).code,'SESSION_CHANGED');assert.equal(f.calls.length,0);assert.equal(f.timers.size,0);
 f.view.destroy();
});

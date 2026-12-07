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
 const find=(className,n=host)=>n.className===className?n:n.children?.map(c=>find(className,c)).find(Boolean);
 const tick=ms=>{now+=ms;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn()}};
 const reply=(call,value)=>call.resolve({ok:true,json:async()=>value});
 return {view,host,calls,ctx,tick,timers,reply,find,setToken:v=>session=v,setWall:v=>wall=Date.parse(v)};
}
test('same session and date share one in-flight request; successful receipt remains exact',async()=>{
 const f=viewFixture(),a=f.view.refresh(),b=f.view.refresh();assert.equal(a,b);assert.equal(f.calls.length,1);assert.equal(f.calls[0].options.waitForCooldown,false);assert.equal(f.view.status().loading,true);assert.match(f.find('mipr1-status').textContent,/25초/);f.tick(1420);f.reply(f.calls[0],receipt());assert.equal((await a).code,'OK');assert.equal(f.view.status().ready,true);assert.equal(f.view.status().latest,true);assert.equal(f.view.status().lastReadMs,1420);assert.match(f.find('mipr1-meta').textContent,/SHA-256 대조 완료/);assert.equal(f.find('mipr1-reader').children[0].textContent,receipt().report.content);assert.equal(f.timers.size,0,'completed reads retain no expiry timer');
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
 assert.equal(f.timers.size,0);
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

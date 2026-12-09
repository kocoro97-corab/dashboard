'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {build,publicQuotes,publicBackground}=require('../js/page-diagnostics.js');
const {create}=require('../js/development-diagnostics.js');
const fs=require('node:fs'),vm=require('node:vm');
const now=1796600000000;
const input=(x={})=>({snapshot:{authenticated:true,pages:[],checks:[],issues:[]},now,...x});
const group=(r,id)=>r.groups.find(g=>g.id===id);
test('all eight groups unknown by default; no false pass from no errors',()=>{const r=build(input());assert.equal(r.groups.length,8);assert.ok(r.groups.every(g=>g.status==='NOT_OBSERVED'));assert.equal(r.networkCalls,0);});
test('route ready is only partial observation; coach and performance remain explicit',()=>{const r=build(input({snapshot:{authenticated:true,pages:[{page:'strategy',status:'ready'}]}}));assert.equal(group(r,'strategy').status,'OBSERVED_PARTIAL');assert.equal(group(r,'strategy').pages.find(x=>x.page==='coach').status,'NOT_CONNECTED');assert.ok(group(r,'strategy').unverified.length);});
test('group latest per page does not hide earlier error in other page',()=>{const r=build(input({routes:{samples:[{page:'home',phase:'refresh',result:'failed'},{page:'market',phase:'navigation',result:'ready'}]}}));assert.equal(group(r,'market').status,'REVIEW');});
test('success on same page supersedes old failure but not active hub issue',()=>{const routes={samples:[{page:'home',phase:'refresh',result:'failed'},{page:'home',phase:'refresh',result:'ready'}]};assert.equal(group(build(input({routes})),'market').status,'OBSERVED_PARTIAL');assert.equal(group(build(input({routes,snapshot:{authenticated:true,issues:[{page:'home',layer:'nh',active:true}]}})),'market').status,'REVIEW');});
test('failure in saved KRX lookup is visible separately from route success',()=>{const r=build(input({routes:{samples:[{page:'home',phase:'saved_lookup',result:'missing'},{page:'home',phase:'navigation',result:'ready'}]}}));assert.equal(group(r,'storage').status,'REVIEW');assert.equal(r.performance.savedLookups.missing,1);});
test('real hub evidence, error buckets and recovery',()=>{let token='TEST';const h=create({token:()=>token,now:()=>now});h.pageResult('home','ready');h.readIssue({diagnosticSlot:1,page:'home',scope:'public',layer:'nh',code:'NH_NO_PRICE'});h.readIssue({diagnosticSlot:2,page:'market',scope:'public',layer:'nh',code:'NH_NO_PRICE'});let r=build(input({snapshot:h.snapshot()}));assert.equal(group(r,'market').activeIssueIndexes.length,2);assert.deepEqual(r.issueBuckets[0].pages,['home','market']);h.syncReads([]);r=build(input({snapshot:h.snapshot()}));assert.equal(group(r,'market').recoveredRecords,2);assert.equal(r.issueBuckets.length,0);token='OTHER';r=build(input({snapshot:h.snapshot()}));assert.equal(group(r,'market').recoveredRecords,0);});
test('pending, blocked, partial, unconnected remain distinct',()=>{for(const [s,want] of [['RUNNING','IN_PROGRESS'],['BLOCKED','REVIEW'],['PARTIAL','REVIEW'],['NOT_CONNECTED','NOT_OBSERVED'],['PASS','OBSERVED_PARTIAL']]){const r=build(input({snapshot:{authenticated:true,checks:[{id:'aapl5m',status:s}]}}));assert.equal(group(r,'market').status,want);}});
test('quote data fixed whitelist, age, source, contract and missing',()=>{const rows=publicQuotes({quotes:{k3:{p:100,observedAt:now-500,contractVerified:true},k4:{p:200,refreshFailed:true},'^GSPC':{p:2},TICK:{p:-10},PRIVATE:{p:123}},received:{k3:now-1000,'^GSPC':now-61000,TICK:now-50},sources:{k3:'H',k4:'PRIVATE_CANARY'},ttl:()=>60000,now});assert.equal(rows.find(x=>x.id==='k3').status,'RECEIPT_VALID');assert.equal(rows.find(x=>x.id==='k3').contractVerified,true);assert.equal(rows.find(x=>x.id==='k4').status,'REFRESH_FAILED');assert.equal(rows.find(x=>x.id==='^GSPC').status,'RECEIPT_EXPIRED');assert.equal(rows.find(x=>x.id==='TICK').status,'RECEIPT_VALID');assert.equal(rows.find(x=>x.id==='^KQ11').status,'NO_MEMORY_VALUE');assert.ok(!JSON.stringify(rows).includes('PRIVATE'));assert.equal(group(build(input({publicRows:rows})),'market').status,'REVIEW');});
test('unavailable memory distinct from missing symbol',()=>assert.deepEqual(publicQuotes({quotes:null,now}),[]));
test('performance lane counts distinguish HTTP, transport, cancel and no physical measurement',()=>{const r=build(input({routes:{marketReads:[{kind:'public_read',outcome:'response',queueMs:10,physicalMs:30},{kind:'public_read',outcome:'cancelled',cancelReason:'route_change',queueMs:70,physicalMs:null},{kind:'public_read',outcome:'deferred',queueMs:0,physicalMs:null},{kind:'nh_quote',outcome:'http_error',queueMs:2,physicalMs:12},{kind:'krx_saved_close',outcome:'transport_error',queueMs:3,physicalMs:40}],samples:[{phase:'saved_lookup',result:'ready',cacheHit:true}]},data:[{view:'sectors',status:'ready'}]}));assert.deepEqual(r.performance.lanes[0],{kind:'public_read',count:3,response:1,httpError:0,transportError:0,cancelled:1,deferred:1,cancelReasons:{consumer_abort:0,route_change:1,scope_invalidated:0,unclassified:0},maxQueueMs:70,maxPhysicalMs:30});assert.equal(r.performance.savedLookups.cacheHits,1);assert.equal(r.performance.analysisSamples,1);});
test('no auth no previous session evidence even if supplied',()=>{const r=build(input({snapshot:{authenticated:false,issues:[{active:true,page:'home'}]},routes:{samples:[{phase:'saved_lookup',result:'ready'}]},publicRows:[{id:'k3'}],data:[{view:'strategy'}],relay:{active:5}}));assert.ok(r.groups.every(g=>g.status==='NOT_OBSERVED'));assert.equal(r.publicQuotes.length,0);assert.equal(r.performance.analysisSamples,0);assert.equal(r.performance.relayActive,null);});
test('untrusted strings and raw objects never projected',()=>{const canary='PRIVATE_SECRET_123';const r=build(input({version:canary,snapshot:{authenticated:true,pages:[{page:canary,status:canary}],issues:[{active:true,page:canary,layer:canary,scope:canary,code:canary}]},publicRows:[{id:'k3',source:canary,status:canary,observedAt:canary,raw:canary}],routes:{marketReads:[{kind:canary,raw:canary}]},relay:{active:canary}}));assert.ok(!JSON.stringify(r).includes(canary));assert.equal(r.version,null);});
test('browser registration and passive draw/copy path, no fetch',async()=>{let factory,clipboard,network=0;const make=(tag,text)=>({tag,textContent:text,children:[],dataset:{},style:{},append(...xs){this.children.push(...xs)},replaceChildren(...xs){this.children=xs},setAttribute(){},addEventListener(){},removeEventListener(){},remove(){},select(){}});const h=create({token:()=> 'TEST',now:()=>now});h.pageResult('home','ready');const root={document:{currentScript:{src:'https://example.test/js/page-diagnostics.js?v=1&dev=abcdef123456'}},DevelopmentDiagnostics:h,DevelopmentSession:{getStatus:()=>({state:'VERIFIED'})},MYInvestWebPerformance:{snapshot:()=>({samples:[]}),dataSnapshot:()=>[{view:'strategy',status:'ready'}]},DashboardTransport:{readState:()=>({active:0,queued:0})},addEventListener(){},removeEventListener(){},fetch(){network++;throw Error('not allowed')}};const context={window:root,globalThis:root,AppRouter:{routes:['diagnostics']},DashboardPages:{node:make,button:(t,fn)=>({...make('button',t),fn}),register:(n,f)=>{factory=f}},navigator:{clipboard:{writeText:async x=>{clipboard=JSON.parse(x)}}},URL,Date,Q:{k3:{p:5}},QT:{},SRC:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../js/page-diagnostics.js'),'utf8'),context);const page=factory(),host=make('main');page.mount(host);function find(n,t){if(n.textContent===t)return n;for(const c of n.children||[]){const x=find(c,t);if(x)return x}};assert.ok(find(host,'기능군별 종합 진단 · 실제 관측 기반'));await find(host,'전체 결과 복사').fn();assert.equal(clipboard.integrated.version,'abcdef123456');assert.equal(clipboard.performance.data.length,1);assert.equal(clipboard.integrated.groups.length,8);assert.equal(clipboard.comparison.relay.uniqueWireRequests.status,'NOT_OBSERVED');assert.equal(network,0);page.unmount();});

test('latest real meter feeds KRX lookup, request and analysis records without network',()=>{const meter=require('../js/web-performance-metrics.js');meter.clear();const n=meter.begin('home','saved_lookup');const m=meter.marketRead('home','krx_saved_close',n);m.dispatch();m.finish('response');meter.finish(n,'ready',{cacheHit:true});const a=meter.dataStart('strategy','KR','swing',{period:20});a.first();a.complete();a.finalDom();a.end('ready');const r=build(input({routes:meter.snapshot(),data:meter.dataSnapshot()}));assert.equal(r.performance.lanes.find(x=>x.kind==='krx_saved_close').response,1);assert.equal(r.performance.savedLookups.cacheHits,1);assert.equal(group(r,'storage').status,'OBSERVED_PARTIAL');assert.equal(group(r,'strategy').analysisSamples,1);meter.clear();});

test('public background counters classify retry and rate limits without leaking scope or inventing requests',()=>{
 const x=publicBackground({started:4,reused:1,rateLimited:1,followups:2,credentials:'DO_NOT_COPY',queued:'5',failed:-1},true);
 assert.equal(x.started,4);assert.equal(x.reused,1);assert.equal(x.rateLimited,1);assert.equal(x.followups,2);
 assert.equal(x.failed,null);assert.equal(x.completed,null);assert.ok(!JSON.stringify(x).includes('DO_NOT_COPY'));
 assert.equal(publicBackground(x,false),null);assert.equal(publicBackground(null,true),null);
 assert.equal(publicBackground({irrelevant:5},true),null);
});

test('transport stage is allowlisted and clears on session change',()=>{
 let token='one';const h=create({token:()=>token,now:()=>now});
 h.note({source:'transport',layer:'browser',context:'public/relay-body-interrupted',http:200,code:'FRONTEND_NETWORK',raw:'PRIVATE_CANARY'});
 h.note({source:'transport',layer:'browser',context:'PRIVATE_CANARY',code:'FRONTEND_NETWORK'});
 let d=h.snapshot();assert.equal(d.issues[0].context,'public/relay-body-interrupted');assert.equal(d.issues[1].context,null);
 assert.ok(!JSON.stringify(d).includes('PRIVATE_CANARY'));
 token='two';assert.equal(h.snapshot().issues.length,0);
});

test('comparison uses observed stages, not join counts or invented network/storage totals',()=>{
 const {comparison}=require('../js/page-diagnostics.js'),canary='ACCOUNT_TOKEN_CANARY';
 const args={authenticated:true,verified:true,now,routes:{samples:[
  {page:'home',phase:'navigation',result:'ready',elapsedMs:30},{page:'home',phase:'navigation',result:'ready',elapsedMs:10},
  {page:'home',phase:'navigation',result:'partial',elapsedMs:100},{page:'home',phase:'mount',result:'ready',elapsedMs:4},
  {page:'accounts',phase:'navigation',result:'ready',elapsedMs:20,raw:canary}],
  marketReads:[{page:'home',kind:'public_read',outcome:'response',physicalMs:9,raw:canary},
   {page:'home',kind:'public_read',outcome:'cancelled',physicalMs:null},
   {page:'market',kind:'nh_quote',outcome:'deferred',physicalMs:null}]},relay:{sharedJoins:7},
  data:[{view:'strategy',analysisId:3,period:20}, {view:'strategy',analysisId:3,period:20,analysisCompleteMs:2,finalDomMs:3},
   {view:'strategy',analysisId:4,period:20},{view:'accounts',analysisId:1,period:20,raw:canary}],
  collection:{scope:'TRUSTED_HOST_EXISTING_EVIDENCE',observedAt:now,analysis:{sampledAt:now-1,groupRuns:0,stockRuns:2,raw:canary},d1Persistence:{raw:canary,count:100}}};
 const c=comparison(args),home=c.screen.find(x=>x.page==='home');
 assert.equal(home.phases.mount.value.readyMedianMs,4);assert.equal(home.phases.navigation.value.readyMedianMs,10);
 assert.equal(home.phases.navigation.value.statuses.partial,1);assert.equal(home.phases.refresh.status,'NOT_OBSERVED');
 assert.equal(c.relay.physicalByLane.public_read.value,1);assert.equal(c.relay.physicalByLane.nh_quote.value,0);
 assert.equal(c.relay.physicalByLane.krx_saved_close.status,'NOT_OBSERVED');assert.equal(c.relay.joinEvents.value,7);
 assert.equal(c.relay.uniqueWireRequests.value,null);assert.equal(c.relay.providerCalls.value,null);
 assert.deepEqual(c.analysis.strategy.value,{attempted:2,analysisCompleted:1,finalDomObserved:1});
 assert.equal(c.host.pipeline.value.groupRuns,0);assert.equal(c.host.pipeline.value.strategyRuns,null);
 assert.equal(c.host.d1Metadata.status,'NOT_OBSERVED');assert.doesNotMatch(JSON.stringify(c),new RegExp(canary));
 const denied=comparison({...args,verified:false});assert.equal(denied.relay.joinEvents.value,null);
 assert.equal(denied.host.pipeline.value,null);assert.ok(denied.screen.every(r=>Object.values(r.phases).every(p=>p.value===null)));
});

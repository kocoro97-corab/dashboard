const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {create}=require('../js/development-diagnostics.js');
const source=fs.readFileSync('js/transport.js','utf8');
const primary='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',reader='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api',canary='PRIVATE_BRIEFING_CANARY';
function fixture(fetcher){
 let token='a'.repeat(64),calls=0;
 const hub=create({token:()=>token,now:()=>1800000000000});
 const c=vm.createContext({URL,TextDecoder,AbortController,setTimeout,clearTimeout,location:new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/news'),AppRouter:{validHash:()=>true},
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint:primary,devSession:true,persistentRelay:true,privateBriefings:true},
  MYINVEST_PERSISTENT_RELAY:{endpoint:primary},MYINVEST_PRIVATE_BRIEFING_RELAY:{profile:'isolated-private-original',endpoint:reader},
  LS:()=>token,DevelopmentDiagnostics:hub,fetch:(url,opt)=>{calls++;assert.equal(url,reader);assert.equal(opt.redirect,'error');assert.equal(opt.credentials,'omit');return fetcher(url,opt);}});
 vm.runInContext(source,c);
 return {hub,read:(mode='latest',options)=>c.DashboardTransport.post({action:'privateMorningBriefing',token,mode,...(mode==='date'?{date:'2026-12-07'}:{})},options),logout:()=>{token=null;},count:()=>calls};
}
function json(x,status=200){return new Response(JSON.stringify({...x,raw:canary}),{status,headers:{'Content-Type':'application/json'}});}
for(const [label,net,stage,archiveStage,archiveHttp] of [
 ['non-JSON 403',()=>new Response(canary,{status:403,headers:{'Content-Type':'text/plain'}}),'HTTP_403_NON_JSON_LAYER_UNCONFIRMED',null,null],
 ['owner auth',()=>json({success:false,code:'PRIVATE_BRIEFING_FORBIDDEN',layer:'gas'}),'OWNER_SESSION_OR_ENTITLEMENT',null,null],
 ['Worker relay',()=>json({success:false,code:'RELAY_SCOPE_BLOCKED',layer:'relay'},403),'WORKER_RELAY_REPORTED',null,null],
 ['GAS gateway',()=>json({success:false,code:'RELAY_GAS_ACCESS_REQUIRED',layer:'relay'},502),'GAS_GATEWAY_REPORTED',null,null],
 ['Sheets index',()=>json({success:false,code:'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE',layer:'gas',archiveDiagnostic:{stage:'SHEETS_INDEX',http:403,opaque:canary}}),'SHEETS_REPORTED','SHEETS_INDEX',403],
 ['Sheets body',()=>json({success:false,code:'PRIVATE_BRIEFING_READ_FAILED',layer:'gas',archiveDiagnostic:{stage:'SHEETS_BODY',http:502}}),'SHEETS_REPORTED','SHEETS_BODY',502],
 ['unknown legacy archive',()=>json({success:false,code:'PRIVATE_BRIEFING_READ_FAILED',layer:'gas'}),'ARCHIVE_STAGE_UNCONFIRMED',null,null],
 ['untrusted stage',()=>json({success:false,code:canary,layer:'gas',archiveDiagnostic:{stage:'SHEETS_BODY',http:403}}),'READ_LAYER_UNCONFIRMED',null,null],
 ['normal read response only',()=>json({success:true,report:{content:canary}}),'OWNER_READ_RESPONSE_OK',null,null],
]){
 test(label+' produces redacted same-session evidence with one unchanged read',async()=>{
  const f=fixture(async()=>net());const response=await f.read('date');
  assert.match(await response.text(),new RegExp(canary));assert.equal(f.count(),1);
  const snap=f.hub.snapshot(),row=snap.privateBriefingReads[0];
  assert.equal(row.operation,'date');assert.equal(row.stage,stage);assert.equal(row.archiveStage,archiveStage);assert.equal(row.archiveHttp,archiveHttp);
  assert.doesNotMatch(JSON.stringify(snap),new RegExp(canary+'|2026-12-07|'+ 'a'.repeat(64)));
  f.logout();assert.equal(f.hub.snapshot().privateBriefingReads,undefined);
 });
}
test('CORS/network rejection without exposed HTTP stays unconfirmed; no retry',async()=>{
 const f=fixture(async()=>{throw new TypeError(canary);});await assert.rejects(f.read());
 const row=f.hub.snapshot().privateBriefingReads[0];assert.equal(row.stage,'BROWSER_BOUNDARY_UNCONFIRMED');assert.equal(row.http,null);assert.equal(f.count(),1);
});
test('late owner response cannot appear after logout',async()=>{
 let release;const f=fixture(()=>new Promise(resolve=>{release=resolve}));
 const p=f.read(),result=assert.rejects(p);await new Promise(r=>setImmediate(r));f.logout();release(json({success:true}));await result;
 assert.equal(f.hub.snapshot().privateBriefingReads,undefined);assert.equal(f.count(),1);
});
